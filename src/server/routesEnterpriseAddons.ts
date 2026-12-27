import express from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  categories,
  commissions,
  coupons,
  customers,
  deliveryZones,
  documents,
  drivers,
  merchants,
  notifications,
  orderItems,
  orders,
  payments,
  platformSettings,
  products,
  promotions,
  reviews,
  roles,
  settlements,
  staffActivityLogs,
  statusHistory,
  stores,
  storeStaff,
  supportTickets,
  uploads,
  users,
  wallets,
  walletTransactions,
} from '../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest, type AuthenticatedUser } from '../middleware/auth.ts';
import { validateOrderTransition, type OrderStatus } from '../core/orderEngine.ts';
import { getLatestGithubReleaseMeta, mergeAppVersionsWithRelease } from './githubReleases.ts';
import { dispatchFcmPushToUsers } from './externalProviders.ts';
import {
  dispatchDomainNotification,
  resolveAdminRecipients,
  resolveOrderPartyRecipients,
} from './notificationEngine.ts';
import { wsHub } from './wsHub.ts';
import { isSafeRedirectUrl } from '../core/securityValidators.ts';
import { remediateStoreCatalogIntegrity } from './catalogIntegrityService.ts';

function csvEscape(val: unknown): string {
  let str = String(val ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function isSafeDocumentUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (trimmed.startsWith('/api/uploads/')) return !trimmed.includes('..');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function ensureWalletForUser(userId: number, currencyCode = 'YER') {
  const [existing] = await db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(wallets)
    .values({ userId, currencyCode, balance: '0.00' })
    .onConflictDoNothing({ target: wallets.userId })
    .returning();
  if (created) return created;
  const [refetched] = await db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);
  return refetched;
}

async function resolveMerchantStores(user: AuthenticatedUser, requestedStoreId?: number | null) {
  const ownedMerchants = await db.select().from(merchants).where(eq(merchants.ownerUserId, user.id));
  const ownedStores =
    ownedMerchants.length > 0
      ? await db.select().from(stores).where(inArray(stores.merchantId, ownedMerchants.map((m) => m.id)))
      : [];
  const staffLinks = await db
    .select()
    .from(storeStaff)
    .where(and(eq(storeStaff.userId, user.id), eq(storeStaff.isActive, true)));
  const staffStores =
    staffLinks.length > 0
      ? await db.select().from(stores).where(inArray(stores.id, staffLinks.map((s) => s.storeId)))
      : [];

  const allStores = [...ownedStores];
  for (const s of staffStores) {
    if (!allStores.some((x) => x.id === s.id)) allStores.push(s);
  }

  const resolveMerchantFor = async (targetStore: typeof stores.$inferSelect | null | undefined) => {
    const owned = ownedMerchants.find((m) => !targetStore?.merchantId || m.id === targetStore.merchantId);
    if (owned) return owned;
    if (targetStore?.merchantId) {
      const [mRow] = await db.select().from(merchants).where(eq(merchants.id, targetStore.merchantId)).limit(1);
      if (mRow) return mRow;
    }
    return ownedMerchants[0] ?? null;
  };

  if (requestedStoreId) {
    if (user.roleCode === 'ADMIN' || user.roleCode === 'SUPER_ADMIN') {
      const [s] = await db.select().from(stores).where(eq(stores.id, requestedStoreId)).limit(1);
      return {
        forbidden: false,
        store: s ?? null,
        stores: s ? [s] : [],
        merchant: await resolveMerchantFor(s ?? null),
      };
    }
    const matched = allStores.find((s) => s.id === requestedStoreId);
    if (!matched) {
      return { forbidden: true, store: null, stores: allStores, merchant: ownedMerchants[0] ?? null };
    }
    return {
      forbidden: false,
      store: matched,
      stores: allStores,
      merchant: await resolveMerchantFor(matched),
    };
  }

  const defaultStore = allStores[0] ?? null;
  return {
    forbidden: false,
    store: defaultStore,
    stores: allStores,
    merchant: await resolveMerchantFor(defaultStore),
  };
}

export function registerEnterpriseAddonRoutes(router: express.Router) {
  // 1. PUBLIC SITE CONFIG, SEARCH & PRODUCT DETAILS
  router.get('/public/site-config', async (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const [rows, liveRelease] = await Promise.all([
      db
        .select()
        .from(platformSettings)
        .where(inArray(platformSettings.key, ['delivery_defaults', 'company_profile', 'maintenance_mode', 'app_versions'])),
      getLatestGithubReleaseMeta({ forceRefresh }),
    ]);

    const map = Object.fromEntries(rows.map((r) => [r.key, r.valueJson]));
    res.json({
      deliveryDefaults: map['delivery_defaults'] ?? {
        countryCode: 'YE',
        countryNameAr: 'اليمن',
        countryNameEn: 'Yemen',
        defaultCity: 'صنعاء',
        defaultLat: 15.3694,
        defaultLng: 44.191,
        currencyCode: 'YER',
        currencySymbolAr: 'ر.ي',
        currencySymbolEn: 'YER',
        currencyDecimals: 0,
        phonePrefix: '+967',
        timezone: 'Asia/Aden',
        baseDeliveryFee: 1000,
        extraPerKmFee: 300,
        acceptedPaymentMethods: ['COD', 'WALLET'],
      },
      companyProfile: map['company_profile'] ?? {},
      maintenanceMode: map['maintenance_mode'] ?? { enabled: false },
      appVersions: mergeAppVersionsWithRelease(map['app_versions'] as Record<string, any> | undefined, liveRelease),
    });
  });

  router.get('/public/releases/latest', async (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const [rows, liveRelease] = await Promise.all([
      db.select().from(platformSettings).where(eq(platformSettings.key, 'app_versions')).limit(1),
      getLatestGithubReleaseMeta({ forceRefresh }),
    ]);
    res.json({
      appVersions: mergeAppVersionsWithRelease(rows[0]?.valueJson as Record<string, any> | undefined, liveRelease),
    });
  });

  const redirectOrUnavailable = (
    res: express.Response,
    targetUrl: unknown,
    available: boolean,
    labelAr: string,
    labelEn: string,
    releaseTag?: string,
  ) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const safeUrl = typeof targetUrl === 'string' ? targetUrl.trim() : '';
    if (!available || !safeUrl || !isSafeRedirectUrl(safeUrl)) {
      res.status(404).json({
        error: `${labelEn} is not attached to the latest release${releaseTag ? ` (${releaseTag})` : ''}.`,
        errorAr: `${labelAr} غير مرفق حالياً في أحدث إصدار${releaseTag ? ` (${releaseTag})` : ''}.`,
        releaseTag: releaseTag || null,
        available: false,
      });
      return;
    }
    res.redirect(302, safeUrl);
  };

  router.get('/downloads/customer/android/latest', async (_req, res) => {
    const liveRelease = await getLatestGithubReleaseMeta({ forceRefresh: true });
    const merged = mergeAppVersionsWithRelease(undefined, liveRelease);
    redirectOrUnavailable(
      res,
      merged.customerAndroid.downloadUrl,
      merged.customerAndroid.available !== false,
      'تطبيق العميل للأندرويد (APK)',
      'Customer Android APK',
      merged.latestTag,
    );
  });

  router.get('/downloads/customer/android/aab/latest', async (_req, res) => {
    const liveRelease = await getLatestGithubReleaseMeta({ forceRefresh: true });
    const merged = mergeAppVersionsWithRelease(undefined, liveRelease);
    redirectOrUnavailable(
      res,
      merged.customerAndroid.aabUrl,
      Boolean(merged.customerAndroid.aabUrl),
      'حزمة تطبيق العميل لمتجر Google Play (AAB)',
      'Customer Android AAB Bundle',
      merged.latestTag,
    );
  });

  router.get('/downloads/customer/ios/latest', async (_req, res) => {
    const liveRelease = await getLatestGithubReleaseMeta({ forceRefresh: true });
    const merged = mergeAppVersionsWithRelease(undefined, liveRelease);
    redirectOrUnavailable(
      res,
      merged.customerIos.downloadUrl,
      merged.customerIos.available !== false,
      'تطبيق العميل للآيفون (iOS IPA)',
      'Customer Apple iOS IPA',
      merged.latestTag,
    );
  });

  router.get('/downloads/driver/android/latest', async (_req, res) => {
    const liveRelease = await getLatestGithubReleaseMeta({ forceRefresh: true });
    const merged = mergeAppVersionsWithRelease(undefined, liveRelease);
    redirectOrUnavailable(
      res,
      merged.driverAndroid.downloadUrl,
      merged.driverAndroid.available !== false,
      'تطبيق المندوب للأندرويد (APK)',
      'Driver Android APK',
      merged.latestTag,
    );
  });

  router.get('/downloads/driver/android/aab/latest', async (_req, res) => {
    const liveRelease = await getLatestGithubReleaseMeta({ forceRefresh: true });
    const merged = mergeAppVersionsWithRelease(undefined, liveRelease);
    redirectOrUnavailable(
      res,
      merged.driverAndroid.aabUrl,
      Boolean(merged.driverAndroid.aabUrl),
      'حزمة تطبيق المندوب لمتجر Google Play (AAB)',
      'Driver Android AAB Bundle',
      merged.latestTag,
    );
  });

  router.get('/downloads/driver/ios/latest', async (_req, res) => {
    const liveRelease = await getLatestGithubReleaseMeta({ forceRefresh: true });
    const merged = mergeAppVersionsWithRelease(undefined, liveRelease);
    redirectOrUnavailable(
      res,
      merged.driverIos.downloadUrl,
      merged.driverIos.available !== false,
      'تطبيق المندوب للآيفون (iOS IPA)',
      'Driver Apple iOS IPA',
      merged.latestTag,
    );
  });

  router.get('/downloads/android/latest', async (_req, res) => {
    const liveRelease = await getLatestGithubReleaseMeta({ forceRefresh: true });
    const merged = mergeAppVersionsWithRelease(undefined, liveRelease);
    redirectOrUnavailable(
      res,
      merged.customerAndroid.downloadUrl,
      merged.customerAndroid.available !== false,
      'تطبيق العميل للأندرويد (APK)',
      'Customer Android APK',
      merged.latestTag,
    );
  });

  router.get('/downloads/ios/latest', async (_req, res) => {
    const liveRelease = await getLatestGithubReleaseMeta({ forceRefresh: true });
    const merged = mergeAppVersionsWithRelease(undefined, liveRelease);
    redirectOrUnavailable(
      res,
      merged.customerIos.downloadUrl,
      merged.customerIos.available !== false,
      'تطبيق العميل للآيفون (iOS IPA)',
      'Customer Apple iOS IPA',
      merged.latestTag,
    );
  });

  router.get('/downloads/windows/latest', async (_req, res) => {
    const liveRelease = await getLatestGithubReleaseMeta({ forceRefresh: true });
    const merged = mergeAppVersionsWithRelease(undefined, liveRelease);
    redirectOrUnavailable(
      res,
      merged.desktopWindows.downloadUrl,
      merged.desktopWindows.available !== false,
      'برنامج ويندوز الإداري (EXE)',
      'Windows Desktop Installer (EXE)',
      merged.latestTag,
    );
  });

  router.get('/public/offers', async (_req, res) => {
    const [activePromos, activeCoupons] = await Promise.all([
      db.select().from(promotions).where(eq(promotions.isActive, true)).orderBy(desc(promotions.id)),
      db.select().from(coupons).where(eq(coupons.isActive, true)).orderBy(desc(coupons.id)),
    ]);
    const now = Date.now();
    res.json({
      promotions: activePromos,
      coupons: activeCoupons.filter((c) => !c.expiresAt || c.expiresAt.getTime() > now),
    });
  });

  router.post('/public/contact', async (req, res) => {
    const body = req.body as {
      contactName?: string;
      contactEmail?: string;
      subject?: string;
      message?: string;
      category?: string;
    };
    const contactName = String(body.contactName || '').trim();
    const contactEmail = String(body.contactEmail || '').trim().toLowerCase();
    const subject = String(body.subject || '').trim();
    const message = String(body.message || '').trim();

    if (!contactName || !contactEmail.includes('@') || !subject || !message) {
      res.status(400).json({
        error: 'Name, valid email, subject, and message are required',
        errorAr: 'يرجى تعبئة الاسم والبريد الإلكتروني الصحيح والموضوع والرسالة',
      });
      return;
    }

    const prefix = body.category ? `[${String(body.category).toUpperCase().slice(0, 24)}] ` : '';
    const [ticket] = await db
      .insert(supportTickets)
      .values({
        userId: null,
        contactName: contactName.slice(0, 120),
        contactEmail: contactEmail.slice(0, 160),
        subject: `${prefix}${subject}`.slice(0, 200),
        message: message.slice(0, 2000),
        priority: 'NORMAL',
        status: 'OPEN',
      })
      .returning();

    const admins = await resolveAdminRecipients();
    if (admins.length > 0) {
      await dispatchDomainNotification({
        eventType: 'SUPPORT_TICKET_CREATED',
        recipients: admins,
        titleAr: `رسالة تواصل جديدة: ${subject.slice(0, 60)}`,
        titleEn: `New Contact Ticket: ${subject.slice(0, 60)}`,
        bodyAr: `من ${contactName} (${contactEmail})`,
        bodyEn: `From ${contactName} (${contactEmail})`,
        entityType: 'SUPPORT',
        entityId: ticket.id,
        targetRoute: '/support',
        idempotencyKey: `SUPPORT_TICKET_CREATED:${ticket.id}`,
        actorRole: 'GUEST',
      }).catch(() => {});
    }

    res.status(201).json({ ticket });
  });

  router.get('/public/products/:id', async (req, res) => {
    const productId = Number(req.params.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      res.status(400).json({ error: 'Invalid product ID' });
      return;
    }

    const [product] = await db.select().from(products).where(eq(products.id, productId)).limit(1);
    if (!product || !product.storeId) {
      res.status(404).json({ error: 'Product not found', errorAr: 'المنتج غير موجود' });
      return;
    }

    const [storeRow] = await db
      .select({ store: stores, merchantStatus: merchants.verificationStatus, merchantOpen: merchants.isOpen })
      .from(stores)
      .innerJoin(merchants, eq(stores.merchantId, merchants.id))
      .where(eq(stores.id, product.storeId))
      .limit(1);

    if (!storeRow || storeRow.merchantStatus !== 'APPROVED') {
      res.status(404).json({ error: 'Product store is unavailable', errorAr: 'المتجر غير متاح' });
      return;
    }

    const [cat] = await db.select().from(categories).where(eq(categories.id, product.categoryId)).limit(1);
    const related = await db
      .select()
      .from(products)
      .where(and(eq(products.storeId, storeRow.store.id), eq(products.isAvailable, true)))
      .limit(16);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      product,
      category: cat ?? null,
      store: {
        ...storeRow.store,
        isOpen: storeRow.store.isOpen && storeRow.merchantOpen && !storeRow.store.isTemporarilyClosed,
      },
      relatedProducts: related.filter((p) => p.id !== product.id && Number(p.stockQty ?? 0) > 0).slice(0, 8),
    });
  });

  router.get('/public/search', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const q = String(req.query.q || '').trim().toLowerCase();
    const city = String(req.query.city || '').trim();
    const typeFilter = String(req.query.type || '').trim();
    const openNow = req.query.openNow === 'true';
    const sort = String(req.query.sort || 'rating');

    const storeRows = await db
      .select({ store: stores, merchantStatus: merchants.verificationStatus, merchantOpen: merchants.isOpen })
      .from(stores)
      .innerJoin(merchants, eq(stores.merchantId, merchants.id));

    const approvedStores = storeRows
      .filter((r) => r.merchantStatus === 'APPROVED')
      .map((r) => ({
        ...r.store,
        isOpen: r.store.isOpen && r.merchantOpen && !r.store.isTemporarilyClosed,
      }))
      .filter((s) => !city || s.city === city)
      .filter((s) => !typeFilter || typeFilter === 'all' || s.type === typeFilter)
      .filter((s) => !openNow || s.isOpen)
      .filter((s) => {
        if (!q) return true;
        return (
          s.nameAr.toLowerCase().includes(q) ||
          s.nameEn.toLowerCase().includes(q) ||
          s.descriptionAr.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q)
        );
      });

    approvedStores.sort((a, b) => {
      if (sort === 'deliveryFee') return Number(a.deliveryFee) - Number(b.deliveryFee);
      if (sort === 'prepTime') return a.prepTimeMins - b.prepTimeMins;
      if (sort === 'minOrder') return Number(a.minOrderAmount) - Number(b.minOrderAmount);
      return Number(b.ratingAvg) - Number(a.ratingAvg);
    });

    const approvedStoreIds = storeRows
      .filter((r) => r.merchantStatus === 'APPROVED')
      .map((r) => r.store.id);

    let matchedProducts: Array<typeof products.$inferSelect & { storeNameAr: string; storeNameEn: string; storeSlug: string }> = [];
    if (approvedStoreIds.length > 0 && q) {
      const prodRows = await db
        .select({
          product: products,
          storeNameAr: stores.nameAr,
          storeNameEn: stores.nameEn,
          storeSlug: stores.slug,
        })
        .from(products)
        .innerJoin(stores, eq(products.storeId, stores.id))
        .where(inArray(products.storeId, approvedStoreIds));

      matchedProducts = prodRows
        .filter(
          (r) =>
            r.product.isAvailable &&
            Number(r.product.stockQty ?? 0) > 0 &&
            (r.product.nameAr.toLowerCase().includes(q) ||
              r.product.nameEn.toLowerCase().includes(q) ||
              r.product.descriptionAr.toLowerCase().includes(q)),
        )
        .map((r) => ({
          ...r.product,
          storeNameAr: r.storeNameAr,
          storeNameEn: r.storeNameEn,
          storeSlug: r.storeSlug,
        }))
        .slice(0, 40);
    }

    res.json({ stores: approvedStores, products: matchedProducts });
  });

  // 2. CUSTOMER WALLET & LOYALTY LEDGER
  router.get('/customer/wallet', requireAuth, async (req: AuthRequest, res) => {
    const wallet = await ensureWalletForUser(req.authUser!.id);
    const txList = await db
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.walletId, wallet.id))
      .orderBy(desc(walletTransactions.createdAt))
      .limit(50);

    const [cust] = await db.select().from(customers).where(eq(customers.userId, req.authUser!.id)).limit(1);
    res.json({
      wallet,
      transactions: txList,
      loyaltyPoints: cust?.loyaltyPoints ?? 0,
    });
  });

  router.get('/customer/loyalty', requireAuth, async (req: AuthRequest, res) => {
    const [cust] = await db.select().from(customers).where(eq(customers.userId, req.authUser!.id)).limit(1);
    const points = cust?.loyaltyPoints ?? 0;
    const tier = points >= 500 ? 'PLATINUM' : points >= 200 ? 'GOLD' : points >= 50 ? 'SILVER' : 'BRONZE';
    const nextTierAt = tier === 'BRONZE' ? 50 : tier === 'SILVER' ? 200 : tier === 'GOLD' ? 500 : null;
    const deliveredOrders = cust
      ? await db
          .select({
            id: orders.id,
            orderNumber: orders.orderNumber,
            totalAmount: orders.totalAmount,
            updatedAt: orders.updatedAt,
            createdAt: orders.createdAt,
          })
          .from(orders)
          .where(and(eq(orders.customerId, cust.id), eq(orders.status, 'DELIVERED')))
          .orderBy(desc(orders.updatedAt))
          .limit(20)
      : [];

    res.json({
      loyaltyPoints: points,
      tier,
      nextTierAt,
      pointsToNextTier: nextTierAt ? Math.max(0, nextTierAt - points) : 0,
      pointsPerDeliveredOrder: 10,
      history: deliveredOrders.map((o) => ({
        orderId: o.id,
        orderNumber: o.orderNumber,
        pointsEarned: 10,
        orderTotal: Number(o.totalAmount),
        earnedAt: o.updatedAt ?? o.createdAt,
      })),
    });
  });

  // 3. MERCHANT EXTENDED PORTAL (KDS, Branches, Documents, Staff Permissions, Activity, Finance CSV)
  const merchantGuard = [requireAuth, requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN')] as const;

  router.get('/merchant/kds', ...merchantGuard, async (req: AuthRequest, res) => {
    const requestedStoreId = req.query.storeId ? Number(req.query.storeId) : null;
    const scope = await resolveMerchantStores(req.authUser!, requestedStoreId);
    if (scope.forbidden) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (!scope.store) {
      res.json({ orders: [] });
      return;
    }

    const activeQueue = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.storeId, scope.store.id),
          inArray(orders.status, ['PENDING', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP']),
        ),
      )
      .orderBy(orders.createdAt);

    const orderIds = activeQueue.map((o) => o.id);
    const items = orderIds.length > 0 ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)) : [];
    const nowMs = Date.now();

    res.json({
      store: scope.store,
      orders: activeQueue.map((o) => {
        const elapsedSeconds = Math.max(0, Math.round((nowMs - o.createdAt.getTime()) / 1000));
        const slaSeconds = (o.prepMinutes ?? scope.store!.prepTimeMins) * 60;
        return {
          ...o,
          items: items.filter((it) => it.orderId === o.id),
          elapsedSeconds,
          isLate: o.status !== 'READY_FOR_PICKUP' && elapsedSeconds > slaSeconds,
        };
      }),
    });
  });

  router.get('/merchant/documents', ...merchantGuard, async (req: AuthRequest, res) => {
    const scope = await resolveMerchantStores(req.authUser!);
    if (!scope.merchant) {
      res.json({ documents: [] });
      return;
    }
    const list = await db
      .select()
      .from(documents)
      .where(and(eq(documents.entityType, 'MERCHANT'), eq(documents.entityId, scope.merchant.id)))
      .orderBy(desc(documents.createdAt));
    res.json({ documents: list });
  });

  router.post('/merchant/documents', ...merchantGuard, async (req: AuthRequest, res) => {
    const scope = await resolveMerchantStores(req.authUser!);
    if (!scope.merchant) {
      res.status(404).json({ error: 'Merchant profile not found' });
      return;
    }
    const body = req.body as { docType?: string; fileUrl?: string };
    if (!body.docType?.trim() || !body.fileUrl?.trim()) {
      res.status(400).json({ error: 'docType and fileUrl are required' });
      return;
    }
    if (!isSafeDocumentUrl(body.fileUrl)) {
      res.status(400).json({
        error: 'Invalid document URL. Only http(s) or /api/uploads/ URLs are allowed.',
        errorAr: 'رابط الوثيقة غير صالح. يُسمح فقط بروابط http/https أو الملفات المرفوعة عبر النظام.',
      });
      return;
    }
    const [created] = await db
      .insert(documents)
      .values({
        ownerUserId: req.authUser!.id,
        entityType: 'MERCHANT',
        entityId: scope.merchant.id,
        docType: body.docType.trim().toUpperCase(),
        fileUrl: body.fileUrl.trim(),
        status: 'PENDING',
      })
      .returning();

    const adminRecipients = await resolveAdminRecipients().catch(() => []);
    if (adminRecipients.length > 0) {
      await dispatchDomainNotification({
        eventType: 'KYC_DOCUMENT_STATUS',
        recipients: adminRecipients,
        titleAr: `مستند توثيق متجر جديد: ${scope.merchant.nameAr}`,
        titleEn: `New Merchant KYC Document: ${scope.merchant.nameEn}`,
        bodyAr: `قام المتجر برفع مستند (${created.docType}) للمراجعة والاعتماد.`,
        bodyEn: `Merchant uploaded (${created.docType}) for review.`,
        entityType: 'KYC',
        entityId: created.id,
        targetRoute: '/documents',
        idempotencyKey: `KYC_DOC_SUBMIT:${created.id}`,
        actorRole: req.authUser!.roleCode,
      }).catch(() => {});
    }
    wsHub.broadcast(
      'kyc:updated',
      { documentId: created.id, entityType: 'MERCHANT', entityId: scope.merchant.id, status: 'PENDING', action: 'CREATED' },
      {},
    );

    res.status(201).json({ document: created });
  });

  router.get('/merchant/activity', ...merchantGuard, async (req: AuthRequest, res) => {
    const scope = await resolveMerchantStores(req.authUser!, req.query.storeId ? Number(req.query.storeId) : null);
    if (scope.forbidden || !scope.store) {
      res.json({ logs: [] });
      return;
    }
    const logs = await db
      .select({ log: staffActivityLogs, userName: users.fullName, userEmail: users.email })
      .from(staffActivityLogs)
      .innerJoin(users, eq(staffActivityLogs.userId, users.id))
      .where(eq(staffActivityLogs.storeId, scope.store.id))
      .orderBy(desc(staffActivityLogs.createdAt))
      .limit(100);

    res.json({ logs: logs.map((l) => ({ ...l.log, userName: l.userName, userEmail: l.userEmail })) });
  });

  router.patch('/merchant/staff/:id', requireAuth, requireRole('MERCHANT', 'ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const staffId = Number(req.params.id);
    if (!Number.isInteger(staffId) || staffId <= 0) {
      res.status(400).json({ error: 'Invalid staff ID' });
      return;
    }
    const [staffRow] = await db.select().from(storeStaff).where(eq(storeStaff.id, staffId)).limit(1);
    if (!staffRow) {
      res.status(404).json({ error: 'Staff record not found' });
      return;
    }
    const scope = await resolveMerchantStores(req.authUser!, staffRow.storeId);
    if (scope.forbidden) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const body = req.body as { staffRole?: string; permissionsJson?: string[]; isActive?: boolean };
    const patch: Partial<typeof storeStaff.$inferInsert> = {};
    if (body.staffRole?.trim()) patch.staffRole = body.staffRole.trim().toUpperCase();
    if (Array.isArray(body.permissionsJson)) patch.permissionsJson = body.permissionsJson.map(String);
    if (typeof body.isActive === 'boolean') patch.isActive = body.isActive;

    const [updated] = await db.update(storeStaff).set(patch).where(eq(storeStaff.id, staffId)).returning();
    await db.insert(staffActivityLogs).values({
      storeId: staffRow.storeId,
      userId: req.authUser!.id,
      action: 'STAFF_UPDATED',
      detailsJson: { staffId, ...patch },
    });
    res.json({ staff: updated });
  });

  router.get('/merchant/finance', ...merchantGuard, async (req: AuthRequest, res) => {
    const scope = await resolveMerchantStores(req.authUser!, req.query.storeId ? Number(req.query.storeId) : null);
    if (scope.forbidden || !scope.store) {
      res.json({ orders: [], settlements: [], commissions: [], availableBalance: 0 });
      return;
    }
    const [storeOrders, storeSettlements, deliveredAgg] = await Promise.all([
      db.select().from(orders).where(eq(orders.storeId, scope.store.id)).orderBy(desc(orders.createdAt)).limit(300),
      scope.merchant
        ? db.select().from(settlements).where(eq(settlements.merchantId, scope.merchant.id)).orderBy(desc(settlements.createdAt))
        : Promise.resolve([]),
      scope.merchant
        ? db
            .select({
              totalNet: sql<string>`COALESCE(SUM(${orders.merchantNetAmount}), 0)`,
            })
            .from(orders)
            .where(and(eq(orders.merchantId, scope.merchant.id), eq(orders.status, 'DELIVERED')))
        : Promise.resolve([{ totalNet: '0' }]),
    ]);

    const totalNet = Number(deliveredAgg[0]?.totalNet ?? 0);
    const claimedOrPaid = storeSettlements
      .filter((s) => s.status === 'PENDING' || s.status === 'PAID')
      .reduce((sum, s) => sum + Number(s.netPayout || 0), 0);
    const availableBalance = Math.max(0, Number((totalNet - claimedOrPaid).toFixed(2)));

    if (req.query.format === 'csv') {
      const headers = ['OrderNumber', 'Date', 'Status', 'PaymentMethod', 'Currency', 'Subtotal', 'Commission', 'MerchantNet', 'Total'];
      const rows = storeOrders.map((o) =>
        [o.orderNumber, o.createdAt.toISOString(), o.status, o.paymentMethod, o.currencyCode, o.subtotal, o.commissionAmount, o.merchantNetAmount, o.totalAmount]
          .map(csvEscape)
          .join(','),
      );
      const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="wesal-merchant-ledger-${scope.store.id}.csv"`);
      res.send(csv);
      return;
    }

    res.json({ orders: storeOrders, settlements: storeSettlements, availableBalance });
  });

  router.post('/merchant/payout-request', ...merchantGuard, async (req: AuthRequest, res) => {
    const scope = await resolveMerchantStores(req.authUser!, req.body?.storeId ? Number(req.body.storeId) : null);
    if (scope.forbidden || !scope.merchant || !scope.store) {
      res.status(404).json({ error: 'Merchant profile not found', errorAr: 'ملف المتجر غير موجود' });
      return;
    }
    const body = req.body as { amount?: number; method?: string; accountInfo?: string };
    const amount = Number(body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Valid positive payout amount is required', errorAr: 'يرجى إدخال مبلغ سحب صحيح' });
      return;
    }
    const method = String(body?.method || 'BANK_TRANSFER').trim().slice(0, 60);
    const accountInfo = String(body?.accountInfo || '').trim().slice(0, 120);

    const txResult = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM merchants WHERE id = ${scope.merchant!.id} FOR UPDATE`);
      const [deliveredAgg] = await tx
        .select({ totalNet: sql<string>`COALESCE(SUM(${orders.merchantNetAmount}), 0)` })
        .from(orders)
        .where(and(eq(orders.merchantId, scope.merchant!.id), eq(orders.status, 'DELIVERED')));
      const existingSettlements = await tx
        .select({ netPayout: settlements.netPayout, status: settlements.status })
        .from(settlements)
        .where(and(eq(settlements.merchantId, scope.merchant!.id), eq(settlements.entityType, 'MERCHANT')));
      const totalNet = Number(deliveredAgg?.totalNet ?? 0);
      const claimedOrPaid = existingSettlements
        .filter((s) => s.status === 'PENDING' || s.status === 'PAID')
        .reduce((sum, s) => sum + Number(s.netPayout || 0), 0);
      const available = Math.max(0, Number((totalNet - claimedOrPaid).toFixed(2)));
      if (amount > available) {
        return { error: 'INSUFFICIENT' as const, available };
      }

      const [created] = await tx
        .insert(settlements)
        .values({
          merchantId: scope.merchant!.id,
          entityType: 'MERCHANT',
          entityId: scope.merchant!.id,
          periodStart: new Date(Date.now() - 7 * 86400000),
          periodEnd: new Date(),
          totalGross: amount.toFixed(2),
          totalCommission: '0.00',
          netPayout: amount.toFixed(2),
          status: 'PENDING',
        })
        .returning();

      await tx.insert(auditLogs).values({
        actorUserId: req.authUser!.id,
        action: 'MERCHANT_PAYOUT_REQUESTED',
        entityType: 'SETTLEMENT',
        entityId: String(created.id),
        metadataJson: { merchantId: scope.merchant!.id, storeId: scope.store!.id, amount, method, accountInfo },
        ipAddress: req.ip ?? '',
      });

      return { error: null, created, availableAfter: Number((available - amount).toFixed(2)) };
    });

    if (txResult.error === 'INSUFFICIENT') {
      res.status(400).json({
        error: `Requested amount exceeds available net balance (${txResult.available})`,
        errorAr: `المبلغ المطلوب يتجاوز صافي المستحقات المتاح للسحب (${txResult.available})`,
        availableBalance: txResult.available,
      });
      return;
    }

    const adminRecipients = await resolveAdminRecipients();
    if (adminRecipients.length > 0) {
      await dispatchDomainNotification({
        eventType: 'PAYOUT_REQUESTED',
        recipients: adminRecipients,
        titleAr: `طلب تسوية جديد من المتجر: ${scope.merchant.nameAr}`,
        titleEn: `New Merchant Payout Request: ${scope.merchant.nameEn}`,
        bodyAr: `طلب تحويل مستحقات بمبلغ ${amount.toFixed(0)} عبر ${method}`,
        bodyEn: `Merchant payout request for ${amount.toFixed(0)} via ${method}`,
        entityType: 'FINANCE',
        entityId: txResult.created.id,
        targetRoute: '/finance',
        idempotencyKey: `MERCHANT_PAYOUT_REQUESTED:${txResult.created.id}`,
        actorRole: req.authUser!.roleCode,
      }).catch(() => {});
    }

    wsHub.broadcast(
      'settlement:requested',
      { settlementId: txResult.created.id, entityType: 'MERCHANT', entityId: scope.merchant.id, amount },
      { userIds: adminRecipients.map((u) => u.userId) },
    );

    res.status(201).json({
      settlement: txResult.created,
      availableBalance: txResult.availableAfter,
    });
  });

  // 4. DRIVER EXTENDED PORTAL (KYC Documents, Offline Batch GPS, Wallet, Ratings)
  const driverGuard = [requireAuth, requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN')] as const;

  router.get('/driver/documents', ...driverGuard, async (req: AuthRequest, res) => {
    const [drv] = await db.select().from(drivers).where(eq(drivers.userId, req.authUser!.id)).limit(1);
    if (!drv) {
      res.json({ documents: [] });
      return;
    }
    const list = await db
      .select()
      .from(documents)
      .where(and(eq(documents.entityType, 'DRIVER'), eq(documents.entityId, drv.id)))
      .orderBy(desc(documents.createdAt));
    res.json({ documents: list });
  });

  router.post('/driver/documents', ...driverGuard, async (req: AuthRequest, res) => {
    const [drv] = await db.select().from(drivers).where(eq(drivers.userId, req.authUser!.id)).limit(1);
    if (!drv) {
      res.status(404).json({ error: 'Driver profile not found' });
      return;
    }
    const body = req.body as { docType?: string; fileUrl?: string };
    if (!body.docType?.trim() || !body.fileUrl?.trim()) {
      res.status(400).json({ error: 'docType and fileUrl are required' });
      return;
    }
    if (!isSafeDocumentUrl(body.fileUrl)) {
      res.status(400).json({
        error: 'Invalid document URL. Only http(s) or /api/uploads/ URLs are allowed.',
        errorAr: 'رابط الوثيقة غير صالح. يُسمح فقط بروابط http/https أو الملفات المرفوعة عبر النظام.',
      });
      return;
    }
    const [created] = await db
      .insert(documents)
      .values({
        ownerUserId: req.authUser!.id,
        entityType: 'DRIVER',
        entityId: drv.id,
        docType: body.docType.trim().toUpperCase(),
        fileUrl: body.fileUrl.trim(),
        status: 'PENDING',
      })
      .returning();

    const adminRecipients = await resolveAdminRecipients().catch(() => []);
    if (adminRecipients.length > 0) {
      await dispatchDomainNotification({
        eventType: 'KYC_DOCUMENT_STATUS',
        recipients: adminRecipients,
        titleAr: `مستند توثيق مندوب جديد: ${req.authUser!.fullName}`,
        titleEn: `New Driver KYC Document: ${req.authUser!.fullName}`,
        bodyAr: `قام المندوب برفع مستند (${created.docType}) للمراجعة.`,
        bodyEn: `Driver uploaded (${created.docType}) for review.`,
        entityType: 'KYC',
        entityId: created.id,
        targetRoute: '/documents',
        idempotencyKey: `KYC_DOC_SUBMIT:${created.id}`,
        actorRole: req.authUser!.roleCode,
      }).catch(() => {});
    }
    wsHub.broadcast(
      'kyc:updated',
      {
        documentId: created.id,
        entityType: 'DRIVER',
        entityId: drv.id,
        status: 'PENDING',
        action: 'CREATED',
        nameAr: req.authUser!.fullName,
      },
      {},
    );

    res.status(201).json({ document: created });
  });

  router.get('/driver/wallet', ...driverGuard, async (req: AuthRequest, res) => {
    const [drv] = await db.select().from(drivers).where(eq(drivers.userId, req.authUser!.id)).limit(1);
    if (!drv) {
      res.status(404).json({ error: 'Driver not found' });
      return;
    }
    const wallet = await ensureWalletForUser(req.authUser!.id);
    const [txList, drvSettlements, drvReviews] = await Promise.all([
      db.select().from(walletTransactions).where(eq(walletTransactions.walletId, wallet.id)).orderBy(desc(walletTransactions.createdAt)).limit(60),
      db
        .select()
        .from(settlements)
        .where(and(eq(settlements.entityType, 'DRIVER'), eq(settlements.entityId, drv.id)))
        .orderBy(desc(settlements.createdAt)),
      db.select().from(reviews).where(eq(reviews.driverId, drv.id)).orderBy(desc(reviews.createdAt)).limit(30),
    ]);

    res.json({ wallet, transactions: txList, settlements: drvSettlements, reviews: drvReviews });
  });

  router.post('/driver/payout-request', ...driverGuard, async (req: AuthRequest, res) => {
    const [drv] = await db.select().from(drivers).where(eq(drivers.userId, req.authUser!.id)).limit(1);
    if (!drv) {
      res.status(404).json({ error: 'Driver profile not found', errorAr: 'ملف المندوب غير موجود' });
      return;
    }
    const body = req.body as { amount?: number; method?: string; accountInfo?: string };
    const amount = Number(body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Valid positive payout amount is required', errorAr: 'يرجى إدخال مبلغ سحب صحيح' });
      return;
    }
    const method = String(body?.method || 'BANK_TRANSFER').trim().slice(0, 60);
    const accountInfo = String(body?.accountInfo || '').trim().slice(0, 120);

    const wallet = await ensureWalletForUser(req.authUser!.id);
    const txResult = await db.transaction(async (tx) => {
      const locked = await tx.execute(sql`SELECT id, balance FROM wallets WHERE id = ${wallet.id} FOR UPDATE`);
      const lockedRow = locked.rows?.[0] as { id?: number; balance?: string } | undefined;
      const pendingRows = await tx
        .select({ netPayout: settlements.netPayout })
        .from(settlements)
        .where(
          and(
            eq(settlements.entityType, 'DRIVER'),
            eq(settlements.entityId, drv.id),
            eq(settlements.status, 'PENDING'),
          ),
        );
      const pendingSum = pendingRows.reduce((s, r) => s + Number(r.netPayout || 0), 0);
      const balance = Number(lockedRow?.balance ?? wallet.balance ?? 0);
      const available = Math.max(0, Number((balance - pendingSum).toFixed(2)));
      if (amount > available) {
        return { error: 'INSUFFICIENT' as const, available, balance, pendingSum };
      }

      const [created] = await tx
        .insert(settlements)
        .values({
          merchantId: null,
          entityType: 'DRIVER',
          entityId: drv.id,
          periodStart: new Date(Date.now() - 7 * 86400000),
          periodEnd: new Date(),
          totalGross: amount.toFixed(2),
          totalCommission: '0.00',
          netPayout: amount.toFixed(2),
          status: 'PENDING',
        })
        .returning();

      await tx.insert(auditLogs).values({
        actorUserId: req.authUser!.id,
        action: 'DRIVER_PAYOUT_REQUESTED',
        entityType: 'SETTLEMENT',
        entityId: String(created.id),
        metadataJson: { driverId: drv.id, amount, method, accountInfo },
        ipAddress: req.ip ?? '',
      });

      return { error: null, created, availableAfter: Number((available - amount).toFixed(2)) };
    });

    if (txResult.error === 'INSUFFICIENT') {
      res.status(400).json({
        error: `Requested amount exceeds available withdrawable balance (${txResult.available})`,
        errorAr: `المبلغ المطلوب يتجاوز الرصيد القابل للسحب (${txResult.available}) بعد خصم الطلبات المعلقة`,
        availableBalance: txResult.available,
      });
      return;
    }

    const adminRecipients = await resolveAdminRecipients();
    if (adminRecipients.length > 0) {
      await dispatchDomainNotification({
        eventType: 'PAYOUT_REQUESTED',
        recipients: adminRecipients,
        titleAr: `طلب سحب أرباح جديد من المندوب #${drv.id}`,
        titleEn: `New Driver Payout Request #${drv.id}`,
        bodyAr: `طلب سحب بمبلغ ${amount.toFixed(0)} عبر ${method}`,
        bodyEn: `Payout request for ${amount.toFixed(0)} via ${method}`,
        entityType: 'FINANCE',
        entityId: txResult.created.id,
        targetRoute: '/finance',
        idempotencyKey: `PAYOUT_REQUESTED:${txResult.created.id}`,
        actorRole: 'DRIVER',
      });
    }

    wsHub.broadcast(
      'settlement:requested',
      { settlementId: txResult.created.id, entityType: 'DRIVER', entityId: drv.id, amount },
      { userIds: adminRecipients.map((u) => u.userId) },
    );

    res.status(201).json({
      settlement: txResult.created,
      availableBalance: txResult.availableAfter,
    });
  });

  // 5. ADMIN EXTENDED PORTAL (Live Ops, Customers, Docs Review, Ticket Replies, Overrides, CSV Exports, Wallets)
  const adminGuard = [requireAuth, requireRole('ADMIN', 'SUPER_ADMIN')] as const;

  router.get('/admin/live-ops', ...adminGuard, async (_req, res) => {
    const [activeOrders, approvedDriverRows, approvedStores, zones] = await Promise.all([
      db
        .select()
        .from(orders)
        .where(inArray(orders.status, ['PENDING', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY']))
        .orderBy(desc(orders.createdAt)),
      db
        .select({
          driver: drivers,
          fullName: users.fullName,
          phone: users.phone,
        })
        .from(drivers)
        .innerJoin(users, eq(drivers.userId, users.id))
        .where(eq(drivers.verificationStatus, 'APPROVED')),
      db.select().from(stores),
      db.select().from(deliveryZones).where(eq(deliveryZones.isActive, true)),
    ]);

    const livePresence = wsHub.getPresenceSummary();
    const nowMs = Date.now();
    const mappedApprovedDrivers = approvedDriverRows.map((d) => {
      const hasCoords = d.driver.currentLat !== null && d.driver.currentLng !== null;
      const lastLocMs = d.driver.lastLocationAt ? new Date(d.driver.lastLocationAt).getTime() : null;
      const locationAgeMinutes = lastLocMs !== null && Number.isFinite(lastLocMs) ? Math.max(0, Math.round((nowMs - lastLocMs) / 60000)) : null;
      const gpsFresh = Boolean(hasCoords && locationAgeMinutes !== null && locationAgeMinutes <= 15);
      const locationStatus = !hasCoords ? 'UNAVAILABLE' : gpsFresh ? 'LIVE' : 'STALE';
      return {
        ...d.driver,
        fullName: d.fullName,
        phone: d.phone,
        wsConnected: livePresence.connectedDriverIds.includes(d.driver.id),
        locationAgeMinutes,
        gpsFresh,
        locationStatus,
      };
    });

    res.json({
      activeOrders,
      onlineDrivers: mappedApprovedDrivers.filter((d) => d.isOnline),
      approvedDrivers: mappedApprovedDrivers,
      stores: approvedStores,
      zones,
      livePresence,
    });
  });

  router.get('/admin/customers', ...adminGuard, async (_req, res) => {
    // Auto-backfill missing customers rows for any real CUSTOMER-role users
    const custRoleUsers = await db
      .select({ userId: users.id })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(roles.code, 'CUSTOMER'));
    if (custRoleUsers.length > 0) {
      const existingCustRows = await db.select({ userId: customers.userId }).from(customers);
      const existingCustIds = new Set(
        existingCustRows.map((c) => c.userId).filter((v): v is number => typeof v === 'number'),
      );
      const missing = custRoleUsers.filter((u) => !existingCustIds.has(u.userId));
      for (const u of missing) {
        await db.insert(customers).values({ userId: u.userId, loyaltyPoints: 0 }).catch(() => {});
      }
    }

    const rows = await db
      .select({
        customer: customers,
        user: {
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          isActive: users.isActive,
          createdAt: users.createdAt,
        },
      })
      .from(customers)
      .innerJoin(users, eq(customers.userId, users.id))
      .orderBy(desc(customers.id));

    const orderAgg = await db
      .select({
        customerId: orders.customerId,
        ordersCount: sql<number>`count(*)::int`,
        totalSpent: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
      })
      .from(orders)
      .groupBy(orders.customerId);

    const aggMap = Object.fromEntries(orderAgg.map((a) => [a.customerId, a]));
    const livePresence = wsHub.getPresenceSummary();
    const connectedSet = new Set(livePresence.connectedUserIds);

    res.json({
      customers: rows.map((r) => ({
        ...r.customer,
        ...r.user,
        ordersCount: aggMap[r.customer.id]?.ordersCount ?? 0,
        totalSpent: Number(aggMap[r.customer.id]?.totalSpent ?? 0),
        wsConnected: connectedSet.has(r.user.id),
        lastSeenAt: wsHub.getLastSeenAt(r.user.id),
      })),
      livePresence,
    });
  });

  router.get('/admin/documents', ...adminGuard, async (_req, res) => {
    const docs = await db
      .select({
        doc: documents,
        ownerName: users.fullName,
        ownerEmail: users.email,
        ownerPhone: users.phone,
      })
      .from(documents)
      .leftJoin(users, eq(documents.ownerUserId, users.id))
      .orderBy(desc(documents.createdAt))
      .limit(150);

    const merchantIds = Array.from(
      new Set(docs.filter((d) => d.doc.entityType === 'MERCHANT' && d.doc.entityId).map((d) => d.doc.entityId)),
    );
    const driverIds = Array.from(
      new Set(docs.filter((d) => d.doc.entityType === 'DRIVER' && d.doc.entityId).map((d) => d.doc.entityId)),
    );
    const uploadFilenames = Array.from(
      new Set(
        docs
          .map((d) => String(d.doc.fileUrl || '').trim())
          .filter((u) => u.startsWith('/api/uploads/'))
          .map((u) => u.slice('/api/uploads/'.length).split('?')[0]),
      ),
    );

    const [merchantRows, driverRows, uploadRows] = await Promise.all([
      merchantIds.length > 0 ? db.select().from(merchants).where(inArray(merchants.id, merchantIds)) : Promise.resolve([]),
      driverIds.length > 0
        ? db
            .select({ driver: drivers, fullName: users.fullName })
            .from(drivers)
            .innerJoin(users, eq(drivers.userId, users.id))
            .where(inArray(drivers.id, driverIds))
        : Promise.resolve([]),
      uploadFilenames.length > 0
        ? db.select({ filename: uploads.filename, mimeType: uploads.mimeType }).from(uploads).where(inArray(uploads.filename, uploadFilenames))
        : Promise.resolve([]),
    ]);

    const merchantMap = new Map(merchantRows.map((m) => [m.id, m]));
    const driverMap = new Map(driverRows.map((d) => [d.driver.id, d]));
    const uploadMimeMap = new Map(uploadRows.map((u) => [u.filename, u.mimeType]));

    res.json({
      documents: docs.map((d) => {
        const m = d.doc.entityType === 'MERCHANT' ? merchantMap.get(d.doc.entityId) : undefined;
        const drv = d.doc.entityType === 'DRIVER' ? driverMap.get(d.doc.entityId) : undefined;
        const url = String(d.doc.fileUrl || '').trim();
        const filename = url.startsWith('/api/uploads/') ? url.slice('/api/uploads/'.length).split('?')[0] : '';
        return {
          ...d.doc,
          ownerName: d.ownerName ?? '',
          ownerEmail: d.ownerEmail ?? '',
          ownerPhone: d.ownerPhone ?? '',
          entityNameAr: m?.nameAr ?? drv?.fullName ?? '',
          entityNameEn: m?.nameEn ?? drv?.fullName ?? '',
          crNumber: m?.crNumber ?? drv?.driver.nationalId ?? '',
          mimeType: filename ? uploadMimeMap.get(filename) ?? null : null,
        };
      }),
    });
  });

  router.post('/admin/documents/:id/review', ...adminGuard, async (req: AuthRequest, res) => {
    const docId = Number(req.params.id);
    if (!Number.isInteger(docId) || docId <= 0) {
      res.status(400).json({ error: 'Invalid document ID', errorAr: 'معرف المستند غير صالح' });
      return;
    }
    const body = req.body as { status?: string; note?: string; autoApproveEntity?: boolean };
    const rawStatus = String(body?.status || 'APPROVED').toUpperCase();
    const status = rawStatus === 'REJECTED' ? 'REJECTED' : rawStatus === 'NEEDS_INFO' ? 'NEEDS_INFO' : 'APPROVED';
    const reviewNote = String(body?.note || '').trim().slice(0, 400);
    const now = new Date();

    const [updated] = await db
      .update(documents)
      .set({
        status,
        reviewNote,
        reviewedAt: now,
        reviewedByUserId: req.authUser!.id,
      })
      .where(eq(documents.id, docId))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Document not found', errorAr: 'المستند غير موجود' });
      return;
    }

    let entityUpdated = false;
    let updatedDriverMeta: { userId: number | null; driverId: number; status: string; isOnline: boolean } | null = null;
    if (updated.entityType === 'MERCHANT' && updated.entityId) {
      if (status === 'APPROVED' && body.autoApproveEntity !== false) {
        const siblingDocs = await db
          .select()
          .from(documents)
          .where(and(eq(documents.entityType, 'MERCHANT'), eq(documents.entityId, updated.entityId)));
        const hasPendingOrRejected = siblingDocs.some((d) => d.id !== updated.id && d.status !== 'APPROVED');
        if (!hasPendingOrRejected) {
          const [approvedMerchant] = await db
            .update(merchants)
            .set({ verificationStatus: 'APPROVED', isOpen: true })
            .where(eq(merchants.id, updated.entityId))
            .returning();
          const activatedStores = await db
            .update(stores)
            .set({ isOpen: true, isTemporarilyClosed: false, closureReason: '' })
            .where(eq(stores.merchantId, updated.entityId))
            .returning();
          await remediateStoreCatalogIntegrity({
            merchantId: updated.entityId,
            actorUserId: req.authUser!.id,
            ipAddress: req.ip ?? '',
            reason: 'DOCUMENT_APPROVAL_AUTO_VERIFY',
            ensureOpenFlags: true,
          }).catch(() => {});
          entityUpdated = true;
          wsHub.broadcast(
            'catalog:updated',
            {
              merchantId: updated.entityId,
              storeIds: activatedStores.map((s) => s.id),
              status: 'APPROVED',
              storeNameAr: approvedMerchant?.nameAr,
              storeNameEn: approvedMerchant?.nameEn,
            },
            { publicEvent: true },
          );
        }
      } else if (status === 'REJECTED' || status === 'NEEDS_INFO') {
        await db
          .update(merchants)
          .set({ verificationStatus: status === 'REJECTED' ? 'REJECTED' : 'PENDING' })
          .where(eq(merchants.id, updated.entityId));
        entityUpdated = true;
      }
    } else if (updated.entityType === 'DRIVER' && updated.entityId) {
      if (status === 'APPROVED' && body.autoApproveEntity !== false) {
        const siblingDocs = await db
          .select()
          .from(documents)
          .where(and(eq(documents.entityType, 'DRIVER'), eq(documents.entityId, updated.entityId)));
        const hasPendingOrRejected = siblingDocs.some((d) => d.id !== updated.id && d.status !== 'APPROVED');
        if (!hasPendingOrRejected) {
          const [drvApproved] = await db
            .update(drivers)
            .set({ verificationStatus: 'APPROVED' })
            .where(eq(drivers.id, updated.entityId))
            .returning();
          if (drvApproved) {
            if (drvApproved.userId) {
              await Promise.all([
                db.update(users).set({ isActive: true, updatedAt: new Date() }).where(eq(users.id, drvApproved.userId)),
                ensureWalletForUser(drvApproved.userId).catch(() => null),
              ]);
            }
            entityUpdated = true;
            updatedDriverMeta = {
              userId: drvApproved.userId ?? null,
              driverId: drvApproved.id,
              status: 'APPROVED',
              isOnline: Boolean(drvApproved.isOnline),
            };
          }
        }
      } else if (status === 'REJECTED' || status === 'NEEDS_INFO') {
        const nextDrvStatus = status === 'REJECTED' ? 'REJECTED' : 'NEEDS_MORE_INFO';
        const [drvRejected] = await db
          .update(drivers)
          .set({ verificationStatus: nextDrvStatus, isOnline: false })
          .where(eq(drivers.id, updated.entityId))
          .returning();
        if (drvRejected) {
          entityUpdated = true;
          updatedDriverMeta = {
            userId: drvRejected.userId ?? null,
            driverId: drvRejected.id,
            status: nextDrvStatus,
            isOnline: false,
          };
        }
      }
    }

    if (updated.ownerUserId) {
      await dispatchDomainNotification({
        eventType: 'KYC_DOCUMENT_STATUS',
        recipients: [{ userId: updated.ownerUserId }],
        titleAr:
          status === 'APPROVED'
            ? `تم اعتماد المستند: ${updated.docType}`
            : status === 'NEEDS_INFO'
              ? `مطلوب استكمال المستند: ${updated.docType}`
              : `تم رفض المستند: ${updated.docType}`,
        titleEn:
          status === 'APPROVED'
            ? `Document Approved: ${updated.docType}`
            : status === 'NEEDS_INFO'
              ? `Document Update Needed: ${updated.docType}`
              : `Document Rejected: ${updated.docType}`,
        bodyAr:
          reviewNote ||
          (status === 'APPROVED'
            ? 'تمت مراجعة واعتماد مستندك بنجاح في منظومة وِصَال.'
            : status === 'NEEDS_INFO'
              ? 'يرجى إعادة رفع نسخة أوضح من المستند المطلوب.'
              : 'لم يتم قبول المستند، يرجى إعادة رفعه.'),
        bodyEn:
          reviewNote ||
          (status === 'APPROVED'
            ? 'Your KYC document has been approved on WESAL.'
            : 'Please re-upload the requested KYC document.'),
        entityType: 'KYC',
        entityId: docId,
        targetRoute: '/documents',
        idempotencyKey: `KYC_DOC:${docId}:${status}:${Date.now()}`,
        actorRole: req.authUser!.roleCode,
      });
    }

    if (updatedDriverMeta?.userId) {
      await dispatchDomainNotification({
        eventType: 'DRIVER_VERIFICATION_STATUS',
        recipients: [{ userId: updatedDriverMeta.userId, roleCode: 'DRIVER' }],
        titleAr:
          updatedDriverMeta.status === 'APPROVED'
            ? 'تم اعتماد حسابك كمندوب بنجاح!'
            : `تحديث حالة اعتماد المندوب: ${updatedDriverMeta.status}`,
        titleEn:
          updatedDriverMeta.status === 'APPROVED'
            ? 'Courier Account Approved!'
            : `Courier Account Status: ${updatedDriverMeta.status}`,
        bodyAr:
          updatedDriverMeta.status === 'APPROVED'
            ? 'تم اعتماد جميع وثائقك! يمكنك الآن الاتصال واستقبال طلبات التوصيل.'
            : reviewNote
              ? `تم تحديث حالة حسابك إلى (${updatedDriverMeta.status}) — السبب: ${reviewNote}`
              : `تم تحديث حالة حسابك إلى (${updatedDriverMeta.status})، يرجى مراجعة وثائقك.`,
        bodyEn:
          updatedDriverMeta.status === 'APPROVED'
            ? 'All your KYC documents are approved. You can now go online and accept deliveries.'
            : reviewNote || `Courier verification status changed to ${updatedDriverMeta.status}.`,
        entityType: 'KYC',
        entityId: updatedDriverMeta.driverId,
        targetRoute: '/documents',
        idempotencyKey: `DRV_AUTO_VERIFY:${updatedDriverMeta.driverId}:${updatedDriverMeta.status}:${Date.now()}`,
        actorRole: req.authUser!.roleCode,
      }).catch(() => {});
    }

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: `DOCUMENT_${status}`,
      entityType: 'DOCUMENT',
      entityId: String(docId),
      metadataJson: { status, reviewNote, entityType: updated.entityType, entityId: updated.entityId, entityUpdated },
      ipAddress: req.ip ?? '',
    });

    const targetUserIds = [
      ...(updated.ownerUserId ? [updated.ownerUserId] : []),
      ...(updatedDriverMeta?.userId && updatedDriverMeta.userId !== updated.ownerUserId ? [updatedDriverMeta.userId] : []),
    ];
    wsHub.broadcast(
      'kyc:updated',
      {
        documentId: docId,
        entityType: updated.entityType,
        entityId: updated.entityId,
        status,
        driverStatus: updatedDriverMeta?.status,
        entityUpdated,
      },
      {
        userIds: targetUserIds,
        ...(updated.entityType === 'DRIVER' && updated.entityId ? { driverId: updated.entityId } : {}),
      },
    );
    if (updatedDriverMeta?.userId) {
      wsHub.broadcast(
        'user:updated',
        {
          userId: updatedDriverMeta.userId,
          driverId: updatedDriverMeta.driverId,
          verificationStatus: updatedDriverMeta.status,
          reason: reviewNote,
          isOnline: updatedDriverMeta.isOnline,
        },
        { userIds: [updatedDriverMeta.userId], driverId: updatedDriverMeta.driverId },
      );
      wsHub.schedulePresenceBroadcast();
    }
    res.json({ document: updated, entityUpdated, driverStatus: updatedDriverMeta?.status ?? null });
  });

  router.post('/admin/tickets/:id/reply', ...adminGuard, async (req: AuthRequest, res) => {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      res.status(400).json({ error: 'Invalid ticket ID' });
      return;
    }
    const body = req.body as { reply?: string; status?: string; priority?: string };
    if (!body.reply?.trim()) {
      res.status(400).json({ error: 'Reply message is required', errorAr: 'نص الرد مطلوب' });
      return;
    }

    const patch: Partial<typeof supportTickets.$inferInsert> = {
      adminReply: body.reply.trim(),
      repliedAt: new Date(),
      repliedByUserId: req.authUser!.id,
      status: String(body.status || 'RESOLVED').toUpperCase(),
    };
    if (body.priority) patch.priority = String(body.priority).toUpperCase();

    const [updated] = await db
      .update(supportTickets)
      .set(patch)
      .where(eq(supportTickets.id, ticketId))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Support ticket not found', errorAr: 'تذكرة الدعم غير موجودة' });
      return;
    }

    if (updated?.userId) {
      await dispatchDomainNotification({
        eventType: 'SUPPORT_TICKET_REPLIED',
        recipients: [{ userId: updated.userId }],
        titleAr: `رد على تذكرة الدعم #${updated.id}`,
        titleEn: `Reply to Support Ticket #${updated.id}`,
        bodyAr: body.reply.trim(),
        bodyEn: body.reply.trim(),
        entityType: 'SUPPORT',
        entityId: updated.id,
        targetRoute: '/support',
        idempotencyKey: `TICKET_REPLY:${updated.id}:${updated.repliedAt?.getTime() ?? Date.now()}`,
        actorRole: req.authUser!.roleCode,
      });
    }

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'TICKET_REPLIED',
      entityType: 'TICKET',
      entityId: String(ticketId),
      metadataJson: { status: patch.status },
      ipAddress: req.ip ?? '',
    });

    res.json({ ticket: updated });
  });

  router.post('/admin/orders/:id/override-status', ...adminGuard, async (req: AuthRequest, res) => {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID' });
      return;
    }
    const body = req.body as { status?: string; reason?: string };
    const targetStatus = String(body.status || '').toUpperCase() as OrderStatus;
    const reason = String(body.reason || 'Administrative operational intervention').trim();

    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const check = validateOrderTransition(order.status as OrderStatus, targetStatus, req.authUser!.roleCode);
    if (!check.valid && targetStatus !== 'CANCELLED') {
      res.status(400).json({ error: check.messageEn, errorAr: check.messageAr });
      return;
    }

    let refundWalletEvent: { userId: number; walletId: number; balance: string; delta: number } | null = null;
    const [updated] = await db.transaction(async (tx) => {
      const cancellingFromActive =
        (targetStatus === 'CANCELLED' || targetStatus === 'REJECTED' || targetStatus === 'FAILED') &&
        !['CANCELLED', 'REJECTED', 'DELIVERED', 'FAILED', 'REFUND_PENDING', 'REFUNDED'].includes(order.status);
      const shouldRefundWallet =
        (cancellingFromActive || targetStatus === 'REFUNDED') &&
        order.paymentMethod === 'WALLET' &&
        order.paymentStatus === 'PAID';

      const rows = await tx
        .update(orders)
        .set({
          status: targetStatus,
          paymentStatus: shouldRefundWallet ? 'REFUNDED' : order.paymentStatus,
          rejectionReason: reason,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, orderId))
        .returning();

      if (cancellingFromActive) {
        const itemsToRestore = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
        for (const item of itemsToRestore) {
          if (item.productId) {
            await tx
              .update(products)
              .set({ stockQty: sql`${products.stockQty} + ${item.quantity}` })
              .where(eq(products.id, item.productId));
          }
        }
      }

      if (shouldRefundWallet) {
        const [cust] = await tx.select().from(customers).where(eq(customers.id, order.customerId)).limit(1);
        if (cust?.userId) {
          const custWallet = await ensureWalletForUser(cust.userId, order.currencyCode);
          const refundAmt = Number(order.totalAmount || 0);
          if (refundAmt > 0) {
            const [existingRefundTx] = await tx
              .select({ id: walletTransactions.id })
              .from(walletTransactions)
              .where(
                and(
                  eq(walletTransactions.walletId, custWallet.id),
                  eq(walletTransactions.type, 'CREDIT'),
                  eq(walletTransactions.referenceType, 'ADMIN_OVERRIDE_REFUND'),
                  eq(walletTransactions.referenceId, order.orderNumber),
                ),
              )
              .limit(1);
            if (!existingRefundTx) {
              const locked = await tx.execute(sql`SELECT id, balance FROM wallets WHERE id = ${custWallet.id} FOR UPDATE`);
              const lockedRow = locked.rows?.[0] as { id?: number; balance?: string } | undefined;
              const curBal = Number(lockedRow?.balance ?? custWallet.balance);
              const nextBal = Number((curBal + refundAmt).toFixed(2)).toFixed(2);
              await tx
                .update(wallets)
                .set({ balance: nextBal, updatedAt: new Date() })
                .where(eq(wallets.id, custWallet.id));

              await tx.insert(walletTransactions).values({
                walletId: custWallet.id,
                type: 'CREDIT',
                amount: refundAmt.toFixed(2),
                referenceType: 'ADMIN_OVERRIDE_REFUND',
                referenceId: order.orderNumber,
                note: `استرداد تلقائي لرصيد المحفظة عند تحديث الطلب إدارياً إلى ${targetStatus} (${order.orderNumber})`,
              });
              refundWalletEvent = { userId: cust.userId, walletId: custWallet.id, balance: nextBal, delta: refundAmt };
            }
          }
          await tx.update(payments).set({ status: 'REFUNDED' }).where(eq(payments.orderId, orderId));
        }
      }

      await tx.insert(statusHistory).values({
        orderId,
        fromStatus: order.status,
        toStatus: targetStatus,
        changedByUserId: req.authUser!.id,
        changedByRole: req.authUser!.roleCode,
        note: reason,
      });

      return rows;
    });

    const parties = await resolveOrderPartyRecipients(order);
    const recipients = [
      ...(parties.customer ? [parties.customer] : []),
      ...(parties.driver ? [parties.driver] : []),
      ...parties.merchantStaff,
    ];
    if (recipients.length > 0) {
      const overrideEvent =
        targetStatus === 'CANCELLED'
          ? 'ORDER_CANCELLED'
          : targetStatus === 'REJECTED'
            ? 'ORDER_REJECTED'
            : targetStatus === 'FAILED'
              ? 'ORDER_DELIVERY_FAILED'
              : 'ORDER_PREPARING';
      await dispatchDomainNotification({
        eventType: overrideEvent,
        recipients,
        titleAr: `تحديث إداري للطلب #${order.orderNumber}`,
        titleEn: `Admin Order Update #${order.orderNumber}`,
        bodyAr: `تم تحديث حالة الطلب إدارياً إلى ${targetStatus}: ${reason}`,
        bodyEn: `Order status administratively updated to ${targetStatus}: ${reason}`,
        entityType: 'ORDER',
        entityId: orderId,
        targetRoute: `/orders/${orderId}`,
        idempotencyKey: `ADMIN_OVERRIDE:${orderId}:${targetStatus}`,
        actorRole: req.authUser!.roleCode,
      }).catch(() => {});
    }

    wsHub.broadcast(
      'order:status_changed',
      { orderId, orderNumber: order.orderNumber, storeId: order.storeId, status: targetStatus },
      {
        storeId: order.storeId,
        driverId: order.driverId,
        userIds: parties.customer?.userId ? [parties.customer.userId] : [],
      },
    );

    if (refundWalletEvent) {
      const evt = refundWalletEvent as { userId: number; walletId: number; balance: string; delta: number };
      wsHub.broadcast(
        'wallet:updated',
        { userId: evt.userId, walletId: evt.walletId, balance: evt.balance, delta: evt.delta, reason: 'ADMIN_OVERRIDE_REFUND' },
        { userIds: [evt.userId] },
      );
    }

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'ORDER_ADMIN_OVERRIDE',
      entityType: 'ORDER',
      entityId: String(orderId),
      metadataJson: { from: order.status, to: targetStatus, reason },
      ipAddress: req.ip ?? '',
    });

    res.json({ order: updated });
  });

  router.post('/admin/wallets/credit', ...adminGuard, async (req: AuthRequest, res) => {
    const body = req.body as { userId?: number; amount?: number; note?: string };
    const userId = Number(body.userId);
    const amount = Number(body.amount);
    if (!Number.isInteger(userId) || userId <= 0 || !Number.isFinite(amount) || amount === 0) {
      res.status(400).json({ error: 'Valid userId and non-zero amount required' });
      return;
    }

    const wallet = await ensureWalletForUser(userId);
    const txResult = await db.transaction(async (tx) => {
      const locked = await tx.execute(sql`SELECT id, balance FROM wallets WHERE id = ${wallet.id} FOR UPDATE`);
      const lockedRow = locked.rows?.[0] as { id?: number; balance?: string } | undefined;
      const curBal = Number(lockedRow?.balance ?? wallet.balance ?? 0);
      const nextBal = Number((curBal + amount).toFixed(2));
      if (amount < 0 && nextBal < 0) {
        return { error: 'INSUFFICIENT_BALANCE' as const, currentBalance: curBal };
      }
      const [updated] = await tx
        .update(wallets)
        .set({ balance: nextBal.toFixed(2), updatedAt: new Date() })
        .where(eq(wallets.id, wallet.id))
        .returning();

      await tx.insert(walletTransactions).values({
        walletId: wallet.id,
        type: amount >= 0 ? 'CREDIT' : 'DEBIT',
        amount: Math.abs(amount).toFixed(2),
        referenceType: 'ADMIN_ADJUSTMENT',
        referenceId: String(req.authUser!.id),
        note: String(body.note || 'Admin wallet adjustment').trim(),
      });
      return { error: null, updated };
    });

    if (txResult.error === 'INSUFFICIENT_BALANCE') {
      res.status(409).json({
        error: `Insufficient wallet balance (${txResult.currentBalance.toFixed(2)})`,
        errorAr: `رصيد المحفظة الحالي (${txResult.currentBalance.toFixed(2)}) لا يكفي لتنفيذ الخصم`,
        currentBalance: txResult.currentBalance,
      });
      return;
    }

    const updated = txResult.updated;

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'WALLET_ADJUSTED',
      entityType: 'WALLET',
      entityId: String(wallet.id),
      metadataJson: { userId, amount, balanceAfter: updated.balance, note: body.note ?? '' },
      ipAddress: req.ip ?? '',
    });

    await dispatchDomainNotification({
      eventType: amount >= 0 ? 'WALLET_CREDITED' : 'WALLET_DEBITED',
      recipients: [{ userId }],
      titleAr: amount >= 0 ? `تم شحن محفظتك بمبلغ ${amount.toFixed(0)}` : `تم خصم مبلغ ${Math.abs(amount).toFixed(0)} من محفظتك`,
      titleEn: amount >= 0 ? `Wallet Credited: ${amount.toFixed(0)}` : `Wallet Debited: ${Math.abs(amount).toFixed(0)}`,
      bodyAr: String(body.note || (amount >= 0 ? 'إيداع رصيد في محفظة وِصَال.' : 'تعديل رصيد من الإدارة.')),
      bodyEn: String(body.note || (amount >= 0 ? 'Balance credited to your WESAL wallet.' : 'Wallet balance adjustment.')),
      entityType: 'WALLET',
      entityId: wallet.id,
      targetRoute: '/wallet',
      idempotencyKey: `WALLET_ADJ:${wallet.id}:${Date.now()}`,
      actorRole: req.authUser!.roleCode,
    }).catch(() => {});

    wsHub.broadcast(
      'wallet:updated',
      { userId, walletId: wallet.id, balance: updated.balance, delta: amount, reason: 'ADMIN_ADJUSTMENT' },
      { userIds: [userId] },
    );

    res.json({ wallet: updated });
  });

  router.patch('/admin/finance/settlements/:id', ...adminGuard, async (req: AuthRequest, res) => {
    const settlementId = Number(req.params.id);
    if (!Number.isInteger(settlementId) || settlementId <= 0) {
      res.status(400).json({ error: 'Invalid settlement ID', errorAr: 'معرف التسوية غير صالح' });
      return;
    }
    const body = req.body as { status?: string; note?: string };
    const nextStatus = String(body?.status || '').toUpperCase();
    if (nextStatus !== 'PAID' && nextStatus !== 'REJECTED') {
      res.status(400).json({ error: 'status must be PAID or REJECTED', errorAr: 'الحالة يجب أن تكون PAID أو REJECTED' });
      return;
    }
    const note = String(body?.note || '').trim().slice(0, 300);

    const txResult = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(settlements).where(eq(settlements.id, settlementId)).limit(1);
      if (!existing) {
        return { kind: 'NOT_FOUND' as const };
      }
      if (existing.status !== 'PENDING') {
        return { kind: 'ALREADY_PROCESSED' as const, existing };
      }

      const [updated] = await tx
        .update(settlements)
        .set({
          status: nextStatus,
          paidAt: nextStatus === 'PAID' ? new Date() : null,
        })
        .where(and(eq(settlements.id, settlementId), eq(settlements.status, 'PENDING')))
        .returning();

      if (!updated) {
        return { kind: 'ALREADY_PROCESSED' as const, existing };
      }

      let targetUserId: number | null = null;
      let walletEvent: { userId: number; walletId: number; balance: string; delta: number } | null = null;
      if (existing.entityType === 'DRIVER' && existing.entityId) {
        const [drv] = await tx.select().from(drivers).where(eq(drivers.id, existing.entityId)).limit(1);
        targetUserId = drv?.userId ?? null;
        if (nextStatus === 'PAID' && drv?.userId) {
          const drvWallet = await ensureWalletForUser(drv.userId);
          const locked = await tx.execute(sql`SELECT id, balance FROM wallets WHERE id = ${drvWallet.id} FOR UPDATE`);
          const lockedRow = locked.rows?.[0] as { id?: number; balance?: string } | undefined;
          const payoutAmt = Number(existing.netPayout || 0);
          const curBal = Number(lockedRow?.balance ?? drvWallet.balance ?? 0);
          if (curBal < payoutAmt) {
            return { kind: 'INSUFFICIENT_BALANCE' as const, currentBalance: curBal, payoutAmt };
          }
          const nextBal = Number((curBal - payoutAmt).toFixed(2));
          await tx
            .update(wallets)
            .set({ balance: nextBal.toFixed(2), updatedAt: new Date() })
            .where(eq(wallets.id, drvWallet.id));
          await tx.insert(walletTransactions).values({
            walletId: drvWallet.id,
            type: 'SETTLEMENT',
            amount: payoutAmt.toFixed(2),
            referenceType: 'SETTLEMENT',
            referenceId: String(settlementId),
            note: note || `صرف تسوية أرباح المندوب رقم #${settlementId}`,
          });
          walletEvent = { userId: drv.userId, walletId: drvWallet.id, balance: nextBal.toFixed(2), delta: -payoutAmt };
        }
      } else if (existing.entityType === 'MERCHANT' && existing.entityId) {
        const [m] = await tx.select().from(merchants).where(eq(merchants.id, existing.entityId)).limit(1);
        targetUserId = m?.ownerUserId ?? null;
      }

      await tx.insert(auditLogs).values({
        actorUserId: req.authUser!.id,
        action: `SETTLEMENT_${nextStatus}`,
        entityType: 'SETTLEMENT',
        entityId: String(settlementId),
        metadataJson: { entityType: existing.entityType, entityId: existing.entityId, netPayout: existing.netPayout, note },
        ipAddress: req.ip ?? '',
      });

      return { kind: 'OK' as const, updated, targetUserId, walletEvent };
    });

    if (txResult.kind === 'NOT_FOUND') {
      res.status(404).json({ error: 'Settlement not found', errorAr: 'التسوية غير موجودة' });
      return;
    }
    if (txResult.kind === 'ALREADY_PROCESSED') {
      res.status(400).json({ error: 'Settlement is already processed', errorAr: 'تمت معالجة طلب التسوية مسبقاً' });
      return;
    }
    if (txResult.kind === 'INSUFFICIENT_BALANCE') {
      res.status(409).json({
        error: `Driver wallet balance (${txResult.currentBalance.toFixed(2)}) is insufficient for payout (${txResult.payoutAmt.toFixed(2)})`,
        errorAr: `رصيد محفظة المندوب (${txResult.currentBalance.toFixed(2)}) لا يكفي لصرف التسوية (${txResult.payoutAmt.toFixed(2)})`,
        currentBalance: txResult.currentBalance,
      });
      return;
    }

    if (txResult.targetUserId) {
      await dispatchDomainNotification({
        eventType: 'PAYOUT_STATUS_CHANGED',
        recipients: [{ userId: txResult.targetUserId }],
        titleAr: nextStatus === 'PAID' ? `تم اعتماد وصرف التسوية #${settlementId}` : `تم رفض طلب التسوية #${settlementId}`,
        titleEn: nextStatus === 'PAID' ? `Payout Settlement #${settlementId} Paid` : `Payout Request #${settlementId} Rejected`,
        bodyAr:
          note ||
          (nextStatus === 'PAID'
            ? `تم صرف مبلغ ${txResult.updated.netPayout} بنجاح من محفظتك.`
            : `تعذر اعتماد طلب السحب رقم #${settlementId}.`),
        bodyEn:
          note ||
          (nextStatus === 'PAID'
            ? `Payout of ${txResult.updated.netPayout} has been settled.`
            : `Settlement request #${settlementId} was declined.`),
        entityType: 'FINANCE',
        entityId: settlementId,
        targetRoute: '/wallet',
        idempotencyKey: `SETTLEMENT:${settlementId}:${nextStatus}`,
        actorRole: req.authUser!.roleCode,
      });

      wsHub.broadcast(
        'settlement:updated',
        { settlementId, status: nextStatus, entityType: txResult.updated.entityType, entityId: txResult.updated.entityId },
        {
          userIds: [txResult.targetUserId],
          driverId: txResult.updated.entityType === 'DRIVER' ? txResult.updated.entityId ?? undefined : undefined,
        },
      );
    }

    if (txResult.walletEvent) {
      wsHub.broadcast(
        'wallet:updated',
        {
          userId: txResult.walletEvent.userId,
          walletId: txResult.walletEvent.walletId,
          balance: txResult.walletEvent.balance,
          delta: txResult.walletEvent.delta,
          reason: 'SETTLEMENT_PAID',
        },
        { userIds: [txResult.walletEvent.userId] },
      );
    }

    res.json({ settlement: txResult.updated });
  });

  router.patch('/admin/zones/:id', ...adminGuard, async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid zone ID' });
      return;
    }
    const body = req.body as Partial<typeof deliveryZones.$inferInsert>;
    const patch: Partial<typeof deliveryZones.$inferInsert> = {};
    if (body.nameAr) patch.nameAr = String(body.nameAr).trim();
    if (body.nameEn) patch.nameEn = String(body.nameEn).trim();
    if (body.country) patch.country = String(body.country).trim();
    if (body.city) patch.city = String(body.city).trim();
    if (body.currencyCode) patch.currencyCode = String(body.currencyCode).trim().toUpperCase();
    if (typeof body.isActive === 'boolean') patch.isActive = body.isActive;
    if (body.baseFee !== undefined && Number.isFinite(Number(body.baseFee))) {
      patch.baseFee = Number(body.baseFee).toFixed(2);
    }
    if (body.perKmFee !== undefined && Number.isFinite(Number(body.perKmFee))) {
      patch.perKmFee = Number(body.perKmFee).toFixed(2);
    }
    if (body.radiusKm !== undefined && Number.isFinite(Number(body.radiusKm))) {
      patch.radiusKm = Math.max(1, Number(body.radiusKm));
    }

    const [updated] = await db.update(deliveryZones).set(patch).where(eq(deliveryZones.id, id)).returning();
    if (!updated) {
      res.status(404).json({ error: 'Zone not found', errorAr: 'المنطقة غير موجودة' });
      return;
    }
    res.json({ zone: updated });
  });

  router.delete('/admin/zones/:id', ...adminGuard, async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid zone ID' });
      return;
    }
    const [deleted] = await db
      .delete(deliveryZones)
      .where(eq(deliveryZones.id, id))
      .returning({ id: deliveryZones.id });
    if (!deleted) {
      res.status(404).json({ error: 'Zone not found', errorAr: 'المنطقة غير موجودة' });
      return;
    }
    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'DELIVERY_ZONE_DELETED',
      entityType: 'ZONE',
      entityId: String(id),
      metadataJson: {},
      ipAddress: req.ip ?? '',
    });
    res.json({ ok: true, id: deleted.id });
  });

  router.get('/admin/reports/export', ...adminGuard, async (_req, res) => {
    const allOrders = await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(1000);
    const headers = [
      'OrderNumber',
      'CreatedAt',
      'Status',
      'PaymentMethod',
      'PaymentStatus',
      'Currency',
      'Subtotal',
      'DeliveryFee',
      'Discount',
      'TotalAmount',
      'Commission',
      'MerchantNet',
      'DriverEarning',
      'DeliveryAddress',
    ];
    const rows = allOrders.map((o) =>
      [
        o.orderNumber,
        o.createdAt.toISOString(),
        o.status,
        o.paymentMethod,
        o.paymentStatus,
        o.currencyCode,
        o.subtotal,
        o.deliveryFee,
        o.discountAmount,
        o.totalAmount,
        o.commissionAmount,
        o.merchantNetAmount,
        o.driverEarning,
        o.deliveryAddressText,
      ]
        .map(csvEscape)
        .join(','),
    );
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="wesal-operations-report.csv"');
    res.send(csv);
  });

  // Real Admin-Approved Compensation Claims Queue (backed by support_tickets category = COMPENSATION_CLAIM)
  router.get('/admin/compensation-claims', ...adminGuard, async (_req, res) => {
    const rows = await db
      .select({
        ticket: supportTickets,
        userFullName: users.fullName,
        userEmail: users.email,
        userPhone: users.phone,
        orderNumber: orders.orderNumber,
        orderStatus: orders.status,
        orderTotal: orders.totalAmount,
        orderCurrency: orders.currencyCode,
      })
      .from(supportTickets)
      .leftJoin(users, eq(supportTickets.userId, users.id))
      .leftJoin(orders, eq(supportTickets.orderId, orders.id))
      .where(eq(supportTickets.category, 'COMPENSATION_CLAIM'))
      .orderBy(desc(supportTickets.createdAt));

    const claims = rows.map((r) => {
      let meta: {
        orderNumber?: string;
        currencyCode?: string;
        lateMinutes?: number;
        requestedAmount?: number;
        reason?: string;
      } = {};
      try {
        const parsed = JSON.parse(r.ticket.message);
        if (parsed && typeof parsed === 'object') meta = parsed;
      } catch {
        meta = { reason: r.ticket.message };
      }
      const status =
        r.ticket.status === 'APPROVED'
          ? 'APPROVED'
          : r.ticket.status === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING';
      return {
        id: r.ticket.id,
        orderId: r.ticket.orderId,
        orderNumber: r.orderNumber || meta.orderNumber || '',
        orderStatus: r.orderStatus || '',
        orderTotal: Number(r.orderTotal || 0),
        customerUserId: r.ticket.userId,
        customerName: r.userFullName || r.ticket.contactName || '',
        customerEmail: r.userEmail || r.ticket.contactEmail || '',
        customerPhone: r.userPhone || '',
        currencyCode: r.orderCurrency || meta.currencyCode || 'YER',
        lateMinutes: Number(meta.lateMinutes || 0),
        requestedAmount: Number(meta.requestedAmount || 0),
        reason: String(meta.reason || r.ticket.message || ''),
        status,
        adminNote: r.ticket.adminReply || '',
        repliedAt: r.ticket.repliedAt,
        createdAt: r.ticket.createdAt,
      };
    });

    res.json({ claims });
  });

  router.patch('/admin/compensation-claims/:id', ...adminGuard, async (req: AuthRequest, res) => {
    const claimId = Number(req.params.id);
    if (!Number.isInteger(claimId) || claimId <= 0) {
      res.status(400).json({ error: 'Invalid claim ID', errorAr: 'معرّف طلب التعويض غير صالح' });
      return;
    }
    const body = (req.body || {}) as { status?: string; adminNote?: string; approvedAmount?: number };
    const nextStatus = String(body.status || '').toUpperCase();
    if (nextStatus !== 'APPROVED' && nextStatus !== 'REJECTED') {
      res.status(400).json({ error: 'status must be APPROVED or REJECTED', errorAr: 'القرار يجب أن يكون APPROVED أو REJECTED' });
      return;
    }
    const adminNote = String(body.adminNote || '').trim().slice(0, 400);

    const txResult = await db.transaction(async (tx) => {
      const lockedClaim = await tx.execute(
        sql`SELECT id, user_id, order_id, category, message, status FROM support_tickets WHERE id = ${claimId} FOR UPDATE`,
      );
      const claimRow = lockedClaim.rows?.[0] as
        | { id: number; user_id: number | null; order_id: number | null; category: string; message: string; status: string }
        | undefined;
      if (!claimRow || claimRow.category !== 'COMPENSATION_CLAIM') {
        return { kind: 'NOT_FOUND' as const };
      }
      if (claimRow.status !== 'OPEN') {
        return { kind: 'ALREADY_PROCESSED' as const, status: claimRow.status };
      }

      let meta: { orderNumber?: string; currencyCode?: string; lateMinutes?: number; requestedAmount?: number } = {};
      try {
        const parsed = JSON.parse(claimRow.message);
        if (parsed && typeof parsed === 'object') meta = parsed;
      } catch {
        // ignore
      }

      const requestedAmount = Number(meta.requestedAmount || 0);
      const overrideAmt = Number(body.approvedAmount);
      const finalAmount =
        nextStatus === 'APPROVED'
          ? Number.isFinite(overrideAmt) && overrideAmt > 0
            ? Math.min(overrideAmt, Math.max(requestedAmount * 2, 50000))
            : requestedAmount
          : 0;

      if (nextStatus === 'APPROVED' && finalAmount <= 0) {
        return { kind: 'INVALID_AMOUNT' as const };
      }

      await tx
        .update(supportTickets)
        .set({
          status: nextStatus,
          adminReply:
            adminNote ||
            (nextStatus === 'APPROVED'
              ? `تم اعتماد وصرف تعويض بقيمة ${finalAmount.toFixed(0)} ${meta.currencyCode || 'YER'} في محفظة العميل.`
              : 'تم رفض طلب التعويض بعد مراجعة الإدارة.'),
          repliedAt: new Date(),
          repliedByUserId: req.authUser!.id,
        })
        .where(eq(supportTickets.id, claimId));

      let walletEvent: { userId: number; walletId: number; balance: string; delta: number } | null = null;
      if (nextStatus === 'APPROVED' && claimRow.user_id) {
        const custWallet = await ensureWalletForUser(claimRow.user_id, meta.currencyCode || 'YER');
        const orderRef = meta.orderNumber || `CLAIM-${claimId}`;
        const [existingCredit] = await tx
          .select({ id: walletTransactions.id })
          .from(walletTransactions)
          .where(
            and(
              eq(walletTransactions.walletId, custWallet.id),
              eq(walletTransactions.referenceType, 'LATE_GUARANTEE'),
              eq(walletTransactions.referenceId, orderRef),
            ),
          )
          .limit(1);
        if (!existingCredit) {
          const lockedW = await tx.execute(sql`SELECT id, balance FROM wallets WHERE id = ${custWallet.id} FOR UPDATE`);
          const wRow = lockedW.rows?.[0] as { id?: number; balance?: string } | undefined;
          const curBal = Number(wRow?.balance ?? custWallet.balance ?? 0);
          const nextBal = Number((curBal + finalAmount).toFixed(2)).toFixed(2);
          await tx
            .update(wallets)
            .set({ balance: nextBal, updatedAt: new Date() })
            .where(eq(wallets.id, custWallet.id));
          await tx.insert(walletTransactions).values({
            walletId: custWallet.id,
            type: 'CREDIT',
            amount: finalAmount.toFixed(2),
            referenceType: 'LATE_GUARANTEE',
            referenceId: orderRef,
            note: adminNote || `تعويض ضمان الموعد المعتمد من الإدارة للطلب #${orderRef}`,
          });
          walletEvent = { userId: claimRow.user_id, walletId: custWallet.id, balance: nextBal, delta: finalAmount };
        }
      }

      await tx.insert(auditLogs).values({
        actorUserId: req.authUser!.id,
        action: `COMPENSATION_CLAIM_${nextStatus}`,
        entityType: 'TICKET',
        entityId: String(claimId),
        metadataJson: {
          orderId: claimRow.order_id,
          orderNumber: meta.orderNumber ?? '',
          approvedAmount: finalAmount,
          adminNote,
        },
        ipAddress: req.ip ?? '',
      });

      return {
        kind: 'OK' as const,
        customerUserId: claimRow.user_id,
        orderId: claimRow.order_id,
        orderNumber: meta.orderNumber || '',
        currencyCode: meta.currencyCode || 'YER',
        finalAmount,
        walletEvent,
      };
    });

    if (txResult.kind === 'NOT_FOUND') {
      res.status(404).json({ error: 'Compensation claim not found', errorAr: 'طلب التعويض غير موجود' });
      return;
    }
    if (txResult.kind === 'ALREADY_PROCESSED') {
      res.status(409).json({ error: 'Compensation claim was already processed', errorAr: 'تمت معالجة طلب التعويض مسبقاً' });
      return;
    }
    if (txResult.kind === 'INVALID_AMOUNT') {
      res.status(400).json({ error: 'Approved compensation amount must be positive', errorAr: 'يجب أن يكون مبلغ التعويض المعتمد أكبر من صفر' });
      return;
    }

    if (txResult.customerUserId) {
      await dispatchDomainNotification({
        eventType: nextStatus === 'APPROVED' ? 'WALLET_CREDITED' : 'SUPPORT_TICKET_REPLIED',
        recipients: [{ userId: txResult.customerUserId }],
        titleAr:
          nextStatus === 'APPROVED'
            ? `تم اعتماد وصرف تعويض الطلب ${txResult.orderNumber}`
            : `تم رفض طلب التعويض للطلب ${txResult.orderNumber}`,
        titleEn:
          nextStatus === 'APPROVED'
            ? `Compensation Approved — ${txResult.orderNumber}`
            : `Compensation Declined — ${txResult.orderNumber}`,
        bodyAr:
          nextStatus === 'APPROVED'
            ? `اعتمدت الإدارة تعويضك بمبلغ ${txResult.finalAmount.toFixed(0)} ${txResult.currencyCode} وتم إيداعه في محفظتك فوراً.`
            : adminNote || `تعذر اعتماد طلب التعويض للطلب ${txResult.orderNumber} بعد مراجعة الإدارة.`,
        bodyEn:
          nextStatus === 'APPROVED'
            ? `Admin approved ${txResult.finalAmount.toFixed(0)} ${txResult.currencyCode} compensation — credited to your wallet.`
            : adminNote || `Your compensation claim for ${txResult.orderNumber} was declined.`,
        entityType: 'WALLET',
        entityId: claimId,
        targetRoute: '/wallet',
        idempotencyKey: `COMPENSATION_DECISION:${claimId}:${nextStatus}`,
        actorRole: req.authUser!.roleCode,
      }).catch(() => {});

      wsHub.broadcast(
        'compensation:updated',
        {
          claimId,
          orderId: txResult.orderId,
          orderNumber: txResult.orderNumber,
          status: nextStatus,
          amount: txResult.finalAmount,
        },
        { userIds: [txResult.customerUserId] },
      );
    }

    if (txResult.walletEvent) {
      wsHub.broadcast(
        'wallet:updated',
        {
          userId: txResult.walletEvent.userId,
          walletId: txResult.walletEvent.walletId,
          balance: txResult.walletEvent.balance,
          delta: txResult.walletEvent.delta,
          reason: 'LATE_GUARANTEE',
        },
        { userIds: [txResult.walletEvent.userId] },
      );
    }

    res.json({ ok: true, status: nextStatus, approvedAmount: txResult.finalAmount });
  });
}
