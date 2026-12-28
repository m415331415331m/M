import crypto from 'node:crypto';
import express from 'express';
import { and, desc, eq, gt, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  addresses,
  auditLogs,
  categories,
  commissions,
  coupons,
  customers,
  deliveryZones,
  documents,
  driverAssignments,
  driverLocations,
  drivers,
  favorites,
  loginAttempts,
  merchants,
  notifications,
  orderItems,
  orderMessages,
  orders,
  payments,
  platformSettings,
  products,
  promotions,
  refunds,
  reviews,
  roles,
  sessions,
  settlements,
  staffActivityLogs,
  statusHistory,
  stores,
  storeStaff,
  supportTickets,
  systemErrors,
  uploads,
  users,
  wallets,
  walletTransactions,
} from '../db/schema.ts';
import {
  optionalAuth,
  requireAuth,
  requireRole,
  type AuthRequest,
  type AuthenticatedUser,
} from '../middleware/auth.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  clearSessionCookie,
  hashPassword,
  isExpectedPortalAllowed,
  PORTAL_ROLE_MISMATCH_RESPONSE,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from './authTokens.ts';
import { ensureSeeded } from './seed.ts';
import { wsHub } from './wsHub.ts';
import { calculateDistanceKm } from '../core/geo.ts';
import {
  extractPhoneDigitsVariants,
  isDuplicateStoreNameInCity,
  isValidPhoneInput,
  normalizeDigits,
  normalizePhone,
} from '../core/identity.ts';
import { validateOrderTransition, type OrderStatus } from '../core/orderEngine.ts';
import { groupDriverDocuments, groupMerchantDocuments } from '../core/verificationWorkflow.ts';
import { resolveRuntimeEnvironment } from '../core/runtimeEnv.ts';
import {
  calculateOrderPricing,
  computeDriverDailyMission,
  computeOnTimeGuarantee,
  validateRefundAmount,
} from '../core/pricingEngine.ts';
import {
  clearScheduledDispatchRetries,
  dispatchOrderToNextDriver,
  dispatchWaitingOrdersForZone,
  getDispatchConfig,
  getDispatchOverview,
  getDriverLatestOffers,
  setDispatchConfig,
  sweepExpiredOffersAndCascade,
} from './dispatchService.ts';
import { registerSysAdminRoutes } from './routesSysAdmin.ts';
import { registerUploadsAndExtraAuthRoutes, canUserAccessOrder } from './routesUploadsAndAuthExtra.ts';
import { ensureWalletForUser, registerEnterpriseAddonRoutes } from './routesEnterpriseAddons.ts';
import { registerInAppCallRoutes, type ResolvedCallParticipant } from './routesInAppCalls.ts';
import {
  getLastAutoIntegritySweepSummary,
  inspectStoreDependencies,
  remediateStoreCatalogIntegrity,
  replaceEmptyStoreWithVerifiedCatalog,
  runAutomaticPlatformIntegritySweep,
} from './catalogIntegrityService.ts';
import {
  buildStoreSlugLookupCandidates,
  getDefaultCategoryNameByStoreType,
  getDefaultStoreTypeAsset,
  validateVerifiedStoreCatalogPayload,
} from '../core/catalogIntegrity.ts';
import { dispatchFcmPushToUsers } from './externalProviders.ts';
import {
  dispatchDomainNotification,
  getNotificationsHealthStats,
  getUserNotificationPreferences,
  markAllNotificationsReadSynced,
  markNotificationReadSynced,
  notifySystemErrorToAdmins,
  resolveAdminRecipients,
  resolveOrderPartyRecipients,
  resolveStoreRecipients,
  upsertUserNotificationPreferences,
} from './notificationEngine.ts';
import type { NotificationCategory, NotificationEventType } from '../core/notificationRules.ts';

function parsePositiveId(raw: string | undefined): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function extractOrderMeta(notesRaw?: string | null): {
  cleanNotes: string;
  tipAmount: number;
  scheduledSlot: string | null;
} {
  const raw = String(notesRaw || '');
  let tipAmount = 0;
  let scheduledSlot: string | null = null;
  const cleaned = raw
    .replace(/\[TIP:(\d+(?:\.\d+)?)\]/gi, (_, val) => {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) tipAmount = n;
      return '';
    })
    .replace(/\[SCHEDULED:([^\]]+)\]/gi, (_, val) => {
      scheduledSlot = String(val || '').trim() || null;
      return '';
    })
    .replace(/\s*\|\s*\|\s*/g, ' | ')
    .replace(/^[\s|]+|[\s|]+$/g, '')
    .trim();
  return { cleanNotes: cleaned, tipAmount, scheduledSlot };
}

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'store'}-${Date.now().toString(36).slice(-4)}`;
}

async function ensureCustomerRow(user: AuthenticatedUser) {
  const existing = await db
    .select()
    .from(customers)
    .where(eq(customers.userId, user.id))
    .limit(1);
  if (existing[0]) return existing[0];
  const [created] = await db
    .insert(customers)
    .values({ userId: user.id, loyaltyPoints: 0 })
    .returning();
  return created;
}

async function resolveMerchantScope(user: AuthenticatedUser, requestedStoreId?: number | null) {
  const ownedMerchants = await db
    .select()
    .from(merchants)
    .where(eq(merchants.ownerUserId, user.id));

  const ownedStores =
    ownedMerchants.length > 0
      ? await db
          .select()
          .from(stores)
          .where(inArray(stores.merchantId, ownedMerchants.map((m) => m.id)))
      : [];

  const staffLinks = await db
    .select()
    .from(storeStaff)
    .where(and(eq(storeStaff.userId, user.id), eq(storeStaff.isActive, true)));

  const staffStores =
    staffLinks.length > 0
      ? await db
          .select()
          .from(stores)
          .where(inArray(stores.id, staffLinks.map((s) => s.storeId)))
      : [];

  const allAllowedStores = [...ownedStores];
  for (const ss of staffStores) {
    if (!allAllowedStores.some((s) => s.id === ss.id)) {
      allAllowedStores.push(ss);
    }
  }

  if (requestedStoreId) {
    if (user.roleCode === 'ADMIN' || user.roleCode === 'SUPER_ADMIN') {
      const [adminStore] = await db.select().from(stores).where(eq(stores.id, requestedStoreId)).limit(1);
      if (!adminStore) return { forbidden: false, store: null, merchant: null, stores: allAllowedStores };
      const [m] = await db.select().from(merchants).where(eq(merchants.id, adminStore.merchantId)).limit(1);
      return { forbidden: false, store: adminStore, merchant: m ?? null, stores: [adminStore] };
    }
    const matched = allAllowedStores.find((s) => s.id === requestedStoreId);
    if (!matched) {
      return { forbidden: true, store: null, merchant: null, stores: allAllowedStores };
    }
    const [m] = await db.select().from(merchants).where(eq(merchants.id, matched.merchantId)).limit(1);
    return { forbidden: false, store: matched, merchant: m ?? null, stores: allAllowedStores };
  }

  const defaultStore = allAllowedStores[0] ?? null;
  const defaultMerchant =
    ownedMerchants[0] ??
    (defaultStore
      ? (await db.select().from(merchants).where(eq(merchants.id, defaultStore.merchantId)).limit(1))[0] ?? null
      : null);

  return {
    forbidden: false,
    store: defaultStore,
    merchant: defaultMerchant,
    stores: allAllowedStores,
  };
}

async function getPlatformDeliveryDefaults() {
  const [row] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'delivery_defaults'))
    .limit(1);
  const v = (row?.valueJson ?? {}) as Record<string, unknown>;
  return {
    countryNameAr: String(v.countryNameAr || 'اليمن'),
    defaultCity: String(v.defaultCity || 'صنعاء'),
    defaultLat: Number(v.defaultLat ?? 15.3694),
    defaultLng: Number(v.defaultLng ?? 44.191),
    currencyCode: String(v.currencyCode || 'YER').toUpperCase(),
    currencySymbolAr: String(v.currencySymbolAr || 'ر.ي'),
    baseDeliveryFee: Number(v.baseDeliveryFee ?? 1000),
    extraPerKmFee: Number(v.extraPerKmFee ?? 300),
    minDriverEarning: Number(v.minDriverEarning ?? 500),
    defaultCommissionBps: Number(v.defaultCommissionBps ?? 1500),
    deliveryOtpRequired: Boolean(v.deliveryOtpRequired),
  };
}

async function persistSessionRecord(
  userId: number,
  jti: string,
  expiresAt: Date,
  portal: string,
  req: express.Request,
) {
  await db.insert(sessions).values({
    userId,
    tokenJti: jti,
    portal: portal || 'WEB',
    ipAddress: req.ip ?? '',
    userAgent: String(req.headers['user-agent'] || '').slice(0, 220),
    expiresAt,
  });
}

async function logAudit(
  actorUserId: number | null,
  action: string,
  entityType: string,
  entityId: string | number,
  metadataJson: Record<string, unknown>,
  ipAddress: string,
) {
  await db.insert(auditLogs).values({
    actorUserId,
    action,
    entityType,
    entityId: String(entityId),
    metadataJson,
    ipAddress,
  });
}

export function createApiRouter() {
  const router = express.Router();

  // Express 4 does not catch rejected promises in async route handlers; wrap once to forward cleanly to global error handler.
  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const orig = (router[method] as any).bind(router);
    (router as any)[method] = (routePath: unknown, ...handlers: unknown[]) => {
      const wrapped = handlers.map((h) => {
        if (typeof h !== 'function' || h.length === 4) return h;
        return function wrappedHandler(req: express.Request, res: express.Response, next: express.NextFunction) {
          try {
            const ret = (h as (...args: unknown[]) => unknown)(req, res, next);
            if (ret && typeof (ret as Promise<unknown>).catch === 'function') {
              (ret as Promise<unknown>).catch(next);
            }
          } catch (err) {
            next(err);
          }
        };
      });
      return orig(routePath, ...wrapped);
    };
  }

  router.use(async (_req, _res, next) => {
    try {
      await ensureSeeded();
      next();
    } catch (err) {
      next(err);
    }
  });

  // Maintenance mode guard on customer checkout when enabled by System Admin
  router.use('/customer/orders', async (req, res, next) => {
    if (req.method === 'GET') {
      next();
      return;
    }
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, 'maintenance_mode')).limit(1);
    const val = (row?.valueJson ?? {}) as { enabled?: boolean; messageAr?: string; messageEn?: string };
    if (val.enabled) {
      res.status(503).json({
        maintenance: true,
        error: val.messageEn || 'Platform is currently under maintenance',
        errorAr: val.messageAr || 'المنصة في وضع الصيانة حالياً',
      });
      return;
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // 1. HEALTH & SYSTEM
  // ---------------------------------------------------------------------------
  router.get('/health', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.json({
        status: 'ok',
        environment: resolveRuntimeEnvironment(),
        service: 'wesal-central-api',
        brand: 'وِصَال | WESAL',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ status: 'error', error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. CENTRAL AUTHENTICATION (Email/Password + Admin Claim + Firebase OAuth)
  // ---------------------------------------------------------------------------
  router.get('/auth/admin/bootstrap-status', async (_req, res) => {
    const superAdmins = await db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(roles.code, 'SUPER_ADMIN'));

    const hasClaimedAdmin = superAdmins.some((a) => Boolean(a.passwordHash));
    const hasEnvPasscode = Boolean(process.env['ADMIN_BOOT_PASSCODE']?.trim());
    res.json({
      needsClaim: !hasClaimedAdmin && !hasEnvPasscode,
      hasEnvPasscode,
      defaultAdminEmail: superAdmins[0]?.email ?? 'saeed.mamri2017@gmail.com',
    });
  });

  router.post('/auth/admin/claim', async (req, res) => {
    const body = req.body as { email?: string; password?: string; fullName?: string };
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.fullName || 'المدير العام').trim();

    if (!email || password.length < 8) {
      res.status(400).json({
        error: 'Valid email and password (min 8 chars) are required',
        errorAr: 'يرجى إدخال بريد إلكتروني صحيح وكلمة مرور من 8 أحرف على الأقل',
      });
      return;
    }

    const [superAdminRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.code, 'SUPER_ADMIN'))
      .limit(1);
    if (!superAdminRole) {
      res.status(500).json({ error: 'SUPER_ADMIN role not initialized' });
      return;
    }

    const existingAdmins = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.roleId, superAdminRole.id));

    if (existingAdmins.some((a) => Boolean(a.passwordHash)) || process.env['ADMIN_BOOT_PASSCODE']?.trim()) {
      res.status(409).json({
        error: 'Admin bootstrap already claimed',
        errorAr: 'تم إعداد حساب الإدارة مسبقاً، يرجى تسجيل الدخول',
      });
      return;
    }

    const pwHash = await hashPassword(password);
    const [existingByEmail] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    const claimedUser = existingByEmail
      ? (
          await db
            .update(users)
            .set({
              passwordHash: pwHash,
              roleId: superAdminRole.id,
              fullName: existingByEmail.fullName || fullName,
              updatedAt: new Date(),
            })
            .where(eq(users.id, existingByEmail.id))
            .returning()
        )[0]
      : (
          await db
            .insert(users)
            .values({
              email,
              passwordHash: pwHash,
              fullName,
              roleId: superAdminRole.id,
              preferredLang: 'ar',
              isActive: true,
            })
            .returning()
        )[0];

    const signed = signSessionToken({
      userId: claimedUser.id,
      email: claimedUser.email,
      roleCode: 'SUPER_ADMIN',
    });
    await persistSessionRecord(claimedUser.id, signed.jti, signed.expiresAt, 'ADMIN', req);
    setSessionCookie(res, signed.token);
    await logAudit(claimedUser.id, 'ADMIN_BOOTSTRAP_CLAIMED', 'USER', claimedUser.id, { email }, req.ip ?? '');

    res.status(201).json({
      token: signed.token,
      user: {
        id: claimedUser.id,
        email: claimedUser.email,
        fullName: claimedUser.fullName,
        phone: claimedUser.phone ?? '',
        roleCode: 'SUPER_ADMIN',
        preferredLang: claimedUser.preferredLang,
      },
    });
  });

  router.post('/auth/register', async (req, res) => {
    const body = req.body as {
      email?: string;
      password?: string;
      fullName?: string;
      phone?: string;
      role?: string;
      preferredLang?: string;
      storeNameAr?: string;
      storeNameEn?: string;
      storeType?: string;
      crNumber?: string;
      crDocUrl?: string;
      addressText?: string;
      city?: string;
      lat?: number;
      lng?: number;
      vehicleType?: string;
      plateNumber?: string;
      nationalId?: string;
      zoneId?: number;
    };

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.fullName || '').trim();
    const rawPhone = String(body.phone || '').trim();
    const phone = rawPhone ? normalizePhone(rawPhone) : '';
    const requestedRole = String(body.role || 'CUSTOMER').toUpperCase();
    const preferredLang = body.preferredLang === 'en' ? 'en' : 'ar';

    if (!email || !email.includes('@') || password.length < 6 || !fullName) {
      res.status(400).json({
        error: 'Full name, valid email, and password (min 6 chars) are required',
        errorAr: 'يرجى إدخال الاسم والبريد الإلكتروني وكلمة مرور من 6 أحرف على الأقل',
      });
      return;
    }

    if (rawPhone && !isValidPhoneInput(rawPhone)) {
      res.status(400).json({
        error: 'Please enter a valid phone number',
        errorAr: 'يرجى إدخال رقم جوال صحيح',
      });
      return;
    }

    // Security: never allow public self-registration as ADMIN or SUPER_ADMIN
    const allowedSelfRoles = ['CUSTOMER', 'MERCHANT', 'DRIVER'] as const;
    if (!allowedSelfRoles.includes(requestedRole as (typeof allowedSelfRoles)[number])) {
      res.status(403).json({
        error: 'Self-registration is restricted to CUSTOMER, MERCHANT, or DRIVER',
        errorAr: 'التسجيل الذاتي متاح فقط لحسابات العميل أو التاجر أو المندوب',
      });
      return;
    }

    const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing) {
      res.status(409).json({
        error: 'Email already registered',
        errorAr: 'هذا البريد الإلكتروني مسجل مسبقاً',
      });
      return;
    }

    if (phone) {
      const { rawDigits, localDigits } = extractPhoneDigitsVariants(rawPhone);
      if (localDigits.length >= 7) {
        const phoneOwners = await db
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.isActive, true),
              sql`(
                regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g') = ${rawDigits}
                OR regexp_replace(regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g'), '^(00967|967|0)', '') = ${localDigits}
              )`,
            ),
          )
          .limit(1);
        if (phoneOwners.length > 0) {
          res.status(409).json({
            error: 'Phone number already registered',
            errorAr: 'رقم الجوال مسجل مسبقاً بحساب آخر، يرجى تسجيل الدخول أو استخدام رقم آخر',
          });
          return;
        }
      }
    }

    const defaults = await getPlatformDeliveryDefaults();

    if (requestedRole === 'MERCHANT') {
      const sNameAr = String(body.storeNameAr || fullName).trim();
      const sNameEn = String(body.storeNameEn || sNameAr).trim();
      const sCity = String(body.city || defaults.defaultCity).trim();
      const crTrimmed = String(body.crNumber || '').trim();
      if (crTrimmed) {
        const [dupCr] = await db.select({ id: merchants.id }).from(merchants).where(eq(merchants.crNumber, crTrimmed)).limit(1);
        if (dupCr) {
          res.status(409).json({
            error: 'Commercial registration number already registered',
            errorAr: 'رقم السجل التجاري مسجل مسبقاً في المنظومة',
          });
          return;
        }
      }
      const existingStores = await db
        .select({ nameAr: stores.nameAr, nameEn: stores.nameEn, city: stores.city })
        .from(stores);
      if (isDuplicateStoreNameInCity(sNameAr, sNameEn, sCity, existingStores)) {
        res.status(409).json({
          error: 'A store with this name already exists in the selected city',
          errorAr: 'يوجد متجر مسجل بنفس الاسم في هذه المدينة مسبقاً',
        });
        return;
      }
    }

    const [roleRow] = await db.select().from(roles).where(eq(roles.code, requestedRole)).limit(1);
    if (!roleRow) {
      res.status(500).json({ error: 'Role configuration missing' });
      return;
    }

    const pwHash = await hashPassword(password);

    const createdResult = await db.transaction(async (tx) => {
      const [newUser] = await tx
        .insert(users)
        .values({
          email,
          passwordHash: pwHash,
          fullName,
          phone,
          roleId: roleRow.id,
          preferredLang,
          isActive: true,
        })
        .returning();

      let merchant = null;
      let store = null;
      let driver = null;

      if (requestedRole === 'CUSTOMER') {
        await tx.insert(customers).values({ userId: newUser.id, loyaltyPoints: 0 });
        await tx.insert(wallets).values({ userId: newUser.id, currencyCode: defaults.currencyCode, balance: '0.00' });
      } else if (requestedRole === 'MERCHANT') {
        const sNameAr = String(body.storeNameAr || fullName).trim();
        const sNameEn = String(body.storeNameEn || sNameAr).trim();
        const sType = ['restaurant', 'grocery', 'pharmacy', 'retail'].includes(String(body.storeType))
          ? String(body.storeType)
          : 'restaurant';
        const slug = slugify(sNameEn);
        const [defaultZone] = await tx.select().from(deliveryZones).limit(1);

        [merchant] = await tx
          .insert(merchants)
          .values({
            ownerUserId: newUser.id,
            nameAr: sNameAr,
            nameEn: sNameEn,
            businessNameAr: sNameAr,
            businessNameEn: sNameEn,
            crNumber: String(body.crNumber || '').trim(),
            slug,
            type: sType,
            verificationStatus: 'PENDING',
            commissionRateBps: defaults.defaultCommissionBps,
            isOpen: true,
          })
          .returning();

        [store] = await tx
          .insert(stores)
          .values({
            merchantId: merchant.id,
            zoneId: body.zoneId ?? defaultZone?.id ?? null,
            nameAr: sNameAr,
            nameEn: sNameEn,
            slug,
            type: sType,
            addressText: String(body.addressText || defaults.defaultCity).trim(),
            country: defaults.countryNameAr,
            city: String(body.city || defaults.defaultCity).trim(),
            currencyCode: defaults.currencyCode,
            lat:
              Number.isFinite(Number(body.lat)) && Number(body.lat) >= -90 && Number(body.lat) <= 90
                ? Number(Number(body.lat).toFixed(6))
                : defaults.defaultLat,
            lng:
              Number.isFinite(Number(body.lng)) && Number(body.lng) >= -180 && Number(body.lng) <= 180
                ? Number(Number(body.lng).toFixed(6))
                : defaults.defaultLng,
            deliveryRadiusKm: 18,
            deliveryFee: defaults.baseDeliveryFee.toFixed(2),
            minOrderAmount: (defaults.currencyCode === 'YER' ? 1500 : 15).toFixed(2),
            prepTimeMins: 20,
            isOpen: true,
          })
          .returning();

        const rawCrDocUrl = String(body.crDocUrl || '').trim();
        const isSafeCrDoc =
          rawCrDocUrl.startsWith('/api/uploads/') || /^https?:\/\/.+/.test(rawCrDocUrl);
        if (isSafeCrDoc && !rawCrDocUrl.includes('..')) {
          await tx.insert(documents).values({
            ownerUserId: newUser.id,
            entityType: 'MERCHANT',
            entityId: merchant.id,
            docType: 'COMMERCIAL_REGISTRY',
            fileUrl: rawCrDocUrl.slice(0, 1000),
            status: 'PENDING',
          });
        }
      } else if (requestedRole === 'DRIVER') {
        const [defaultZone] = await tx.select().from(deliveryZones).limit(1);
        [driver] = await tx
          .insert(drivers)
          .values({
            userId: newUser.id,
            zoneId: body.zoneId ?? defaultZone?.id ?? null,
            vehicleType: String(body.vehicleType || 'MOTORCYCLE').toUpperCase(),
            plateNumber: String(body.plateNumber || '').trim(),
            nationalId: String(body.nationalId || '').trim(),
            verificationStatus: 'PENDING',
            isOnline: false,
          })
          .returning();
        await tx.insert(wallets).values({ userId: newUser.id, currencyCode: defaults.currencyCode, balance: '0.00' });
        const driverDocInputs = [
          { docType: 'NATIONAL_ID', rawUrl: String((body as { nationalIdDocUrl?: string }).nationalIdDocUrl || '').trim() },
          { docType: 'DRIVER_LICENSE', rawUrl: String((body as { licenseDocUrl?: string }).licenseDocUrl || '').trim() },
          { docType: 'VEHICLE_REG', rawUrl: String((body as { vehicleDocUrl?: string }).vehicleDocUrl || '').trim() },
        ];
        for (const item of driverDocInputs) {
          const isSafeDoc = item.rawUrl.startsWith('/api/uploads/') || /^https?:\/\/.+/.test(item.rawUrl);
          if (isSafeDoc && !item.rawUrl.includes('..')) {
            await tx.insert(documents).values({
              ownerUserId: newUser.id,
              entityType: 'DRIVER',
              entityId: driver.id,
              docType: item.docType,
              fileUrl: item.rawUrl.slice(0, 1000),
              status: 'PENDING',
            });
          }
        }
      }

      return { newUser, merchant, store, driver };
    });

    const rememberMe = (req.body as { rememberMe?: boolean }).rememberMe !== false;
    const ttlSeconds = rememberMe ? 30 * 86400 : 12 * 3600;
    const signed = signSessionToken({
      userId: createdResult.newUser.id,
      email: createdResult.newUser.email,
      roleCode: requestedRole,
    }, ttlSeconds);
    await persistSessionRecord(createdResult.newUser.id, signed.jti, signed.expiresAt, requestedRole, req);
    setSessionCookie(res, signed.token);

    await logAudit(
      createdResult.newUser.id,
      'USER_REGISTERED',
      'USER',
      createdResult.newUser.id,
      { role: requestedRole, email },
      req.ip ?? '',
    );

    if (requestedRole === 'MERCHANT' && createdResult.merchant) {
      const adminRecipients = await resolveAdminRecipients().catch(() => []);
      if (adminRecipients.length > 0) {
        await dispatchDomainNotification({
          eventType: 'MERCHANT_VERIFICATION_STATUS',
          recipients: adminRecipients,
          titleAr: `طلب اعتماد متجر جديد: ${createdResult.merchant.nameAr}`,
          titleEn: `New Merchant Application: ${createdResult.merchant.nameEn}`,
          bodyAr: `تقدّم ${fullName} بطلب تسجيل متجر "${createdResult.merchant.nameAr}" (السجل التجاري: ${createdResult.merchant.crNumber || 'غير محدد'}) بانتظار المراجعة والاعتماد.`,
          bodyEn: `${fullName} applied to register store "${createdResult.merchant.nameEn}" awaiting review.`,
          entityType: 'KYC',
          entityId: createdResult.merchant.id,
          targetRoute: '/merchants',
          idempotencyKey: `MERCH_REG:${createdResult.merchant.id}:${Date.now()}`,
          actorRole: 'MERCHANT',
        }).catch(() => {});
      }
      wsHub.broadcast(
        'kyc:updated',
        {
          entityType: 'MERCHANT',
          entityId: createdResult.merchant.id,
          status: 'PENDING',
          action: 'CREATED',
          nameAr: createdResult.merchant.nameAr,
        },
        {},
      );
    } else if (requestedRole === 'DRIVER' && createdResult.driver) {
      const adminRecipients = await resolveAdminRecipients().catch(() => []);
      if (adminRecipients.length > 0) {
        await dispatchDomainNotification({
          eventType: 'DRIVER_VERIFICATION_STATUS',
          recipients: adminRecipients,
          titleAr: `طلب اعتماد مندوب جديد: ${fullName}`,
          titleEn: `New Driver Application: ${fullName}`,
          bodyAr: `سجّل المندوب "${fullName}" (${createdResult.driver.vehicleType} - ${createdResult.driver.plateNumber || 'بدون لوحة'}) بانتظار المراجعة والتوثيق.`,
          bodyEn: `Driver "${fullName}" registered and is awaiting KYC verification.`,
          entityType: 'KYC',
          entityId: createdResult.driver.id,
          targetRoute: '/drivers',
          idempotencyKey: `DRV_REG:${createdResult.driver.id}:${Date.now()}`,
          actorRole: 'DRIVER',
        }).catch(() => {});
      }
      wsHub.broadcast(
        'kyc:updated',
        {
          entityType: 'DRIVER',
          entityId: createdResult.driver.id,
          status: 'PENDING',
          action: 'CREATED',
          nameAr: fullName,
        },
        {},
      );
    } else {
      wsHub.broadcast(
        'user:registered',
        {
          role: requestedRole,
          userId: createdResult.newUser.id,
          fullName,
          email,
          phone,
        },
        {},
      );
    }

    wsHub.recordUserActivity(createdResult.newUser.id);
    wsHub.schedulePresenceBroadcast();

    if (requestedRole !== 'CUSTOMER') {
      wsHub.broadcast(
        'user:registered',
        {
          role: requestedRole,
          userId: createdResult.newUser.id,
          fullName,
          email,
          phone,
        },
        {},
      );
    }

    res.status(201).json({
      token: signed.token,
      user: {
        id: createdResult.newUser.id,
        email: createdResult.newUser.email,
        fullName: createdResult.newUser.fullName,
        phone: createdResult.newUser.phone ?? '',
        roleCode: requestedRole,
        preferredLang: createdResult.newUser.preferredLang,
        avatarUrl: createdResult.newUser.avatarUrl ?? '',
      },
      merchant: createdResult.merchant,
      store: createdResult.store,
      driver: createdResult.driver,
    });
  });

  router.post('/auth/login', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        email?: unknown;
        identifier?: unknown;
        phone?: unknown;
        password?: unknown;
        expectedPortal?: unknown;
        rememberMe?: unknown;
      };
      const rawIdentifier = String(body.email || body.identifier || body.phone || '').trim();
      const identifierLower = rawIdentifier.toLowerCase();
      const password = typeof body.password === 'string' ? body.password : String(body.password ?? '');
      const expectedPortal = typeof body.expectedPortal === 'string' ? body.expectedPortal.trim().toUpperCase() : undefined;
      const ipAddress = String(req.ip || '').slice(0, 120);

      if (!rawIdentifier || !password) {
        res.status(400).json({
          error: 'Email or phone and password are required',
          errorAr: 'يرجى إدخال البريد الإلكتروني أو رقم الجوال وكلمة المرور',
        });
        return;
      }

      // Per-(identifier + IP) consecutive failure guard: failing on Account A never blocks Account B,
      // and a successful login resets the failure window immediately.
      try {
        const [lastSuccess] = await db
          .select({ createdAt: loginAttempts.createdAt })
          .from(loginAttempts)
          .where(
            and(
              eq(loginAttempts.email, identifierLower),
              eq(loginAttempts.ipAddress, ipAddress),
              eq(loginAttempts.success, true),
              sql`${loginAttempts.createdAt} > now() - interval '15 minutes'`,
            ),
          )
          .orderBy(desc(loginAttempts.createdAt))
          .limit(1);

        const failureConds = [
          eq(loginAttempts.email, identifierLower),
          eq(loginAttempts.ipAddress, ipAddress),
          eq(loginAttempts.success, false),
          sql`${loginAttempts.createdAt} > now() - interval '15 minutes'`,
        ];
        if (lastSuccess?.createdAt) {
          failureConds.push(gt(loginAttempts.createdAt, lastSuccess.createdAt));
        }

        const recentFailures = await db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(loginAttempts)
          .where(and(...failureConds));
        if ((recentFailures[0]?.cnt ?? 0) >= 15) {
          res.status(429).json({
            error: 'Too many consecutive failed login attempts for this account. Please wait a few minutes and try again.',
            errorAr: 'محاولات دخول فاشلة متتالية كثيرة لهذا الحساب. يرجى الانتظار بضع دقائق ثم المحاولة مجدداً.',
          });
          return;
        }
      } catch (throttleErr) {
        console.error('Login throttle check skipped:', throttleErr);
      }

      const isEmailInput = identifierLower.includes('@');
      const normalizedIdentifier = isEmailInput ? identifierLower : normalizeDigits(rawIdentifier);
      const { rawDigits, localDigits: localPhoneDigits } = extractPhoneDigitsVariants(normalizedIdentifier);
      const rows = await db
        .select({
          user: users,
          roleCode: roles.code,
        })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(
          isEmailInput
            ? eq(users.email, identifierLower)
            : localPhoneDigits.length >= 7
              ? sql`(
                  ${users.email} = ${identifierLower}
                  OR regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g') = ${rawDigits}
                  OR regexp_replace(regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g'), '^(00967|967|0)', '') = ${localPhoneDigits}
                )`
              : eq(users.email, identifierLower),
        )
        .limit(10);

      const activeRows = rows.filter((r) => r.user.isActive);
      if (activeRows.length === 0) {
        await db
          .insert(loginAttempts)
          .values({ email: identifierLower, ipAddress, success: false, reason: 'USER_NOT_FOUND_OR_INACTIVE' })
          .catch(() => {});
        res.status(401).json({
          error: 'Invalid credentials or inactive account',
          errorAr: 'بيانات الدخول غير صحيحة أو الحساب موقوف',
        });
        return;
      }

      const envAdminPasscode = process.env['ADMIN_BOOT_PASSCODE']?.trim();
      const verifiedMatches: Array<{ user: typeof users.$inferSelect; roleCode: string }> = [];
      for (const candidate of activeRows) {
        const cRoleCode = candidate.roleCode === 'COURIER' ? 'DRIVER' : candidate.roleCode;
        let ok = false;
        if (candidate.user.passwordHash) {
          ok = await verifyPassword(password, candidate.user.passwordHash);
        }
        if (!ok && (cRoleCode === 'SUPER_ADMIN' || cRoleCode === 'ADMIN') && envAdminPasscode) {
          ok = password === envAdminPasscode;
        }
        if (ok) {
          verifiedMatches.push({ user: candidate.user, roleCode: cRoleCode });
        }
      }

      if (verifiedMatches.length === 0) {
        const firstUserId = activeRows[0]?.user.id;
        await db
          .insert(loginAttempts)
          .values({ email: identifierLower, ipAddress, success: false, reason: 'INVALID_PASSWORD' })
          .catch(() => {});

        if (activeRows.length === 1 && firstUserId) {
          try {
            const [lastSuccessForAlert] = await db
              .select({ createdAt: loginAttempts.createdAt })
              .from(loginAttempts)
              .where(
                and(
                  eq(loginAttempts.email, identifierLower),
                  eq(loginAttempts.success, true),
                  sql`${loginAttempts.createdAt} > now() - interval '15 minutes'`,
                ),
              )
              .orderBy(desc(loginAttempts.createdAt))
              .limit(1);

            const alertConds = [
              eq(loginAttempts.email, identifierLower),
              eq(loginAttempts.success, false),
              sql`${loginAttempts.createdAt} > now() - interval '15 minutes'`,
            ];
            if (lastSuccessForAlert?.createdAt) {
              alertConds.push(gt(loginAttempts.createdAt, lastSuccessForAlert.createdAt));
            }
            const [failCountRow] = await db
              .select({ cnt: sql<number>`count(*)::int` })
              .from(loginAttempts)
              .where(and(...alertConds));

            if ((failCountRow?.cnt ?? 0) >= 5) {
              await dispatchDomainNotification({
                eventType: 'SECURITY_LOGIN_ALERT',
                recipients: [{ userId: firstUserId }],
                titleAr: 'تنبيه أمني: محاولات دخول فاشلة متكررة',
                titleEn: 'Security Alert: Repeated Failed Sign-In Attempts',
                bodyAr: `رصد النظام ${failCountRow?.cnt ?? 5} محاولات دخول فاشلة لحسابك خلال آخر 15 دقيقة من العنوان ${ipAddress || 'غير معروف'}.`,
                bodyEn: `Detected ${failCountRow?.cnt ?? 5} failed sign-in attempts on your account in the last 15 minutes.`,
                entityType: 'SECURITY',
                entityId: firstUserId,
                targetRoute: '/security',
                idempotencyKey: `SEC_LOGIN_FAIL:${firstUserId}:${Math.floor(Date.now() / (15 * 60_000))}`,
                actorRole: 'SYSTEM',
              });
            }
          } catch {
            // Do not mask 401 response if alert dispatch fails
          }
        }

        res.status(401).json({
          error: 'Invalid credentials or inactive account',
          errorAr: 'بيانات الدخول غير صحيحة أو الحساب موقوف',
        });
        return;
      }

      if (verifiedMatches.length > 1) {
        await db
          .insert(loginAttempts)
          .values({ email: identifierLower, ipAddress, success: false, reason: 'AMBIGUOUS_PHONE_LOGIN' })
          .catch(() => {});
        res.status(409).json({
          error: 'This phone number matches multiple legacy accounts. Please sign in with your email address.',
          errorAr: 'رقم الجوال مرتبط بأكثر من حساب قديم؛ يرجى تسجيل الدخول بالبريد الإلكتروني لتحديد حسابك بدقة.',
        });
        return;
      }

      const record = verifiedMatches[0];
      const roleCode = record.roleCode;

      // Portal isolation check runs strictly AFTER password verification and never reveals the account's actual role
      if (!isExpectedPortalAllowed(expectedPortal, roleCode)) {
        await db
          .insert(loginAttempts)
          .values({ email: identifierLower, ipAddress, success: false, reason: 'PORTAL_MISMATCH' })
          .catch(() => {});
        res.status(403).json(PORTAL_ROLE_MISMATCH_RESPONSE);
        return;
      }

      const rememberMe = body.rememberMe !== false;
      const ttlSeconds = rememberMe ? 30 * 86400 : 12 * 3600;
      const signed = signSessionToken(
        {
          userId: record.user.id,
          email: record.user.email,
          roleCode,
        },
        ttlSeconds,
      );
      await Promise.all([
        persistSessionRecord(record.user.id, signed.jti, signed.expiresAt, expectedPortal || roleCode, req),
        db
          .insert(loginAttempts)
          .values({ email: identifierLower, ipAddress, success: true, reason: 'OK' })
          .catch(() => {}),
      ]);
      setSessionCookie(res, signed.token);
      wsHub.recordUserActivity(record.user.id);
      wsHub.broadcast(
        'user:logged_in',
        {
          userId: record.user.id,
          fullName: record.user.fullName,
          email: record.user.email,
          phone: record.user.phone ?? '',
          roleCode,
          portal: expectedPortal || roleCode,
        },
        {},
      );
      wsHub.schedulePresenceBroadcast();

      res.json({
        token: signed.token,
        user: {
          id: record.user.id,
          email: record.user.email,
          fullName: record.user.fullName,
          phone: record.user.phone ?? '',
          roleCode,
          preferredLang: record.user.preferredLang,
          avatarUrl: record.user.avatarUrl ?? '',
        },
      });
    } catch (err) {
      console.error('Login handler error:', err);
      res.status(500).json({
        error: 'Unable to complete sign in right now. Please try again.',
        errorAr: 'تعذر إتمام تسجيل الدخول حالياً، يرجى المحاولة مرة أخرى.',
      });
    }
  });

  router.post('/auth/firebase', async (req, res) => {
    const authHeader = req.headers.authorization;
    const bodyToken = (req.body as { idToken?: string })?.idToken;
    const idToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : bodyToken?.trim();

    if (!idToken) {
      res.status(401).json({ error: 'Firebase ID token is required' });
      return;
    }

    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      const email = (decoded.email || '').trim().toLowerCase();

      let [existing] = await db
        .select({ user: users, roleCode: roles.code })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.uid, decoded.uid))
        .limit(1);

      if (!existing && email) {
        [existing] = await db
          .select({ user: users, roleCode: roles.code })
          .from(users)
          .innerJoin(roles, eq(users.roleId, roles.id))
          .where(eq(users.email, email))
          .limit(1);
      }

      let userRecord = existing?.user;
      let roleCode = existing?.roleCode === 'COURIER' ? 'DRIVER' : existing?.roleCode;

      if (!userRecord) {
        if (!email) {
          res.status(400).json({ error: 'Verified account must have an email', errorAr: 'يجب أن يحتوي الحساب على بريد إلكتروني موثق' });
          return;
        }
        const targetRoleCode = email === 'saeed.mamri2017@gmail.com' ? 'SUPER_ADMIN' : 'CUSTOMER';
        const [roleRow] = await db.select().from(roles).where(eq(roles.code, targetRoleCode)).limit(1);
        const defaults = await getPlatformDeliveryDefaults();
        const rawFbPhone = String(decoded.phone_number || '').trim();
        let safePhone = rawFbPhone ? normalizePhone(rawFbPhone) : '';
        if (safePhone) {
          const { localDigits } = extractPhoneDigitsVariants(safePhone);
          if (localDigits.length >= 7) {
            const owners = await db
              .select({ id: users.id })
              .from(users)
              .where(
                and(
                  eq(users.isActive, true),
                  sql`regexp_replace(regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g'), '^(00967|967|0)', '') = ${localDigits}`,
                ),
              )
              .limit(1);
            if (owners.length > 0) safePhone = '';
          }
        }

        const inserted = await db.transaction(async (tx) => {
          const [createdUser] = await tx
            .insert(users)
            .values({
              uid: decoded.uid,
              email,
              fullName: decoded.name || email.split('@')[0] || 'مستخدم وِصَال',
              phone: safePhone,
              roleId: roleRow.id,
              preferredLang: 'ar',
              avatarUrl: decoded.picture || '',
              isActive: true,
            })
            .returning();
          if (targetRoleCode === 'CUSTOMER') {
            await tx.insert(customers).values({ userId: createdUser.id, loyaltyPoints: 0 });
            await tx.insert(wallets).values({ userId: createdUser.id, currencyCode: defaults.currencyCode, balance: '0.00' });
          }
          return createdUser;
        });

        userRecord = inserted;
        roleCode = targetRoleCode;
      } else {
        if (!userRecord.isActive) {
          res.status(401).json({ error: 'Account is suspended', errorAr: 'الحساب موقوف' });
          return;
        }
        if (!userRecord.uid) {
          await db.update(users).set({ uid: decoded.uid }).where(eq(users.id, userRecord.id));
        }
      }

      const expectedPortalRaw = (req.body as { expectedPortal?: unknown })?.expectedPortal;
      const expectedPortal = typeof expectedPortalRaw === 'string' ? expectedPortalRaw.trim().toUpperCase() : undefined;
      if (!isExpectedPortalAllowed(expectedPortal, roleCode || 'CUSTOMER')) {
        res.status(403).json(PORTAL_ROLE_MISMATCH_RESPONSE);
        return;
      }

      const signed = signSessionToken({
        userId: userRecord.id,
        email: userRecord.email,
        roleCode: roleCode || 'CUSTOMER',
      });
      await persistSessionRecord(userRecord.id, signed.jti, signed.expiresAt, 'FIREBASE', req);
      setSessionCookie(res, signed.token);
      wsHub.recordUserActivity(userRecord.id);
      wsHub.broadcast(
        'user:logged_in',
        {
          userId: userRecord.id,
          fullName: userRecord.fullName,
          email: userRecord.email,
          phone: userRecord.phone ?? '',
          roleCode: roleCode || 'CUSTOMER',
          portal: expectedPortal || 'FIREBASE',
        },
        {},
      );
      wsHub.schedulePresenceBroadcast();

      res.json({
        token: signed.token,
        user: {
          id: userRecord.id,
          email: userRecord.email,
          fullName: userRecord.fullName,
          phone: userRecord.phone ?? '',
          roleCode: roleCode || 'CUSTOMER',
          preferredLang: userRecord.preferredLang,
          avatarUrl: userRecord.avatarUrl ?? '',
        },
      });
    } catch (err) {
      console.error('Firebase token verification error:', err);
      res.status(401).json({ error: 'Invalid Firebase token' });
    }
  });

  router.post('/auth/logout', optionalAuth, async (req: AuthRequest, res) => {
    if (req.authJti) {
      await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.tokenJti, req.authJti));
    }
    if (req.authUser?.id) {
      wsHub.recordUserActivity(req.authUser.id);
      wsHub.schedulePresenceBroadcast();
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  async function buildAuthProfile(authUser: AuthenticatedUser) {
    let customer = null;
    let customerAddresses: Array<typeof addresses.$inferSelect> = [];
    let merchant = null;
    let merchantStores: Array<typeof stores.$inferSelect> = [];
    let driver = null;

    if (authUser.roleCode === 'CUSTOMER') {
      customer = await ensureCustomerRow(authUser);
      customerAddresses = await db
        .select()
        .from(addresses)
        .where(eq(addresses.customerId, customer.id))
        .orderBy(desc(addresses.isDefault), desc(addresses.id));
    } else if (authUser.roleCode === 'MERCHANT' || authUser.roleCode === 'MERCHANT_STAFF') {
      const scope = await resolveMerchantScope(authUser);
      merchant = scope.merchant;
      merchantStores = scope.stores;
    } else if (authUser.roleCode === 'DRIVER') {
      const [drv] = await db.select().from(drivers).where(eq(drivers.userId, authUser.id)).limit(1);
      driver = drv ?? null;
    }

    const [unreadNotifs, walletRow] = await Promise.all([
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(eq(notifications.userId, authUser.id), eq(notifications.isRead, false))),
      authUser.roleCode === 'CUSTOMER' || authUser.roleCode === 'DRIVER'
        ? ensureWalletForUser(authUser.id)
        : db
            .select()
            .from(wallets)
            .where(eq(wallets.userId, authUser.id))
            .limit(1)
            .then((rows) => rows[0] ?? null),
    ]);

    return {
      authenticated: true,
      user: authUser,
      customer,
      addresses: customerAddresses,
      merchant,
      stores: merchantStores,
      driver,
      wallet: walletRow,
      unreadNotifications: unreadNotifs[0]?.cnt ?? 0,
    };
  }

  router.get('/auth/session', optionalAuth, async (req: AuthRequest, res) => {
    if (!req.authUser) {
      res.json({ authenticated: false, user: null, addresses: [] });
      return;
    }
    res.json(await buildAuthProfile(req.authUser));
  });

  router.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
    res.json(await buildAuthProfile(req.authUser!));
  });

  router.patch('/auth/profile', requireAuth, async (req: AuthRequest, res) => {
    const authUser = req.authUser!;
    const body = req.body as { fullName?: string; phone?: string; preferredLang?: string; avatarUrl?: string };
    const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (body.fullName && body.fullName.trim()) updates.fullName = body.fullName.trim().slice(0, 120);
    if (typeof body.phone === 'string') {
      const rawPhone = body.phone.trim();
      if (!rawPhone) {
        updates.phone = '';
      } else {
        if (!isValidPhoneInput(rawPhone)) {
          res.status(400).json({ error: 'Please enter a valid phone number', errorAr: 'يرجى إدخال رقم جوال صحيح' });
          return;
        }
        const normalizedPhone = normalizePhone(rawPhone);
        const { rawDigits, localDigits } = extractPhoneDigitsVariants(normalizedPhone);
        if (localDigits.length >= 7) {
          const owners = await db
            .select({ id: users.id })
            .from(users)
            .where(
              and(
                eq(users.isActive, true),
                ne(users.id, authUser.id),
                sql`(
                  regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g') = ${rawDigits}
                  OR regexp_replace(regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g'), '^(00967|967|0)', '') = ${localDigits}
                )`,
              ),
            )
            .limit(1);
          if (owners.length > 0) {
            res.status(409).json({
              error: 'Phone number is already used by another account',
              errorAr: 'رقم الجوال مستخدم بالفعل في حساب آخر',
            });
            return;
          }
        }
        updates.phone = normalizedPhone;
      }
    }
    if (typeof body.avatarUrl === 'string') {
      const trimmedAvatar = body.avatarUrl.trim();
      if (!trimmedAvatar) {
        updates.avatarUrl = '';
      } else if (
        trimmedAvatar.length <= 500 &&
        (trimmedAvatar.startsWith('/api/uploads/') || /^https?:\/\/[^\s]+$/i.test(trimmedAvatar))
      ) {
        updates.avatarUrl = trimmedAvatar;
      } else {
        res.status(400).json({
          error: 'Invalid avatar URL. Upload an image or provide a valid http(s) URL.',
          errorAr: 'رابط الصورة غير صالح. ارفع صورة أو أدخل رابطاً صحيحاً.',
        });
        return;
      }
    }
    if (body.preferredLang === 'ar' || body.preferredLang === 'en') updates.preferredLang = body.preferredLang;

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, authUser.id))
      .returning();

    const userPayload = {
      id: updated.id,
      email: updated.email,
      fullName: updated.fullName,
      phone: updated.phone ?? '',
      roleCode: authUser.roleCode,
      preferredLang: updated.preferredLang,
      avatarUrl: updated.avatarUrl ?? '',
    };

    wsHub.broadcast(
      'user:updated',
      {
        userId: updated.id,
        fullName: updated.fullName,
        phone: updated.phone ?? '',
        preferredLang: updated.preferredLang,
        avatarUrl: updated.avatarUrl ?? '',
        isActive: updated.isActive,
      },
      { userIds: [updated.id] },
    );

    res.json({ user: userPayload });
  });

  // ---------------------------------------------------------------------------
  // 3. PUBLIC CUSTOMER STOREFRONT DISCOVERY
  // ---------------------------------------------------------------------------
  router.get('/public/zones', async (_req, res) => {
    const zones = await db
      .select()
      .from(deliveryZones)
      .where(eq(deliveryZones.isActive, true))
      .orderBy(deliveryZones.id);
    res.json({ zones });
  });

  router.get('/public/promotions', async (_req, res) => {
    const activePromos = await db
      .select()
      .from(promotions)
      .where(eq(promotions.isActive, true))
      .orderBy(desc(promotions.id));
    res.json({ promotions: activePromos });
  });

  router.get('/public/stores', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const typeFilter = String(req.query.type || '').trim();
    const search = String(req.query.search || req.query.q || '').trim().toLowerCase();
    const zoneIdFilter = req.query.zoneId ? Number(req.query.zoneId) : null;

    const [rows, activeCounts, productAgg, searchableProducts] = await Promise.all([
      db
        .select({
          store: stores,
          merchantStatus: merchants.verificationStatus,
          merchantOpen: merchants.isOpen,
        })
        .from(stores)
        .innerJoin(merchants, eq(stores.merchantId, merchants.id))
        .orderBy(desc(stores.isOpen), stores.id),
      db
        .select({
          storeId: orders.storeId,
          cnt: sql<number>`count(*)::int`,
        })
        .from(orders)
        .where(inArray(orders.status, ['PENDING', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP']))
        .groupBy(orders.storeId),
      db
        .select({
          storeId: products.storeId,
          cnt: sql<number>`count(*)::int`,
          availCnt: sql<number>`count(*) filter (where ${products.isAvailable} = true and ${products.stockQty} > 0)::int`,
        })
        .from(products)
        .groupBy(products.storeId),
      search
        ? db
            .select({
              storeId: products.storeId,
              nameAr: products.nameAr,
              nameEn: products.nameEn,
            })
            .from(products)
        : Promise.resolve([] as Array<{ storeId: number; nameAr: string; nameEn: string }>),
    ]);

    const activeCountMap = new Map<number, number>();
    for (const row of activeCounts) {
      if (row.storeId) activeCountMap.set(row.storeId, row.cnt);
    }
    const productCountMap = new Map<number, number>();
    const availProductCountMap = new Map<number, number>();
    for (const row of productAgg) {
      if (row.storeId) {
        productCountMap.set(row.storeId, row.cnt);
        availProductCountMap.set(row.storeId, row.availCnt);
      }
    }

    const storeIdsMatchingProduct = new Set<number>();
    if (search) {
      for (const p of searchableProducts) {
        if (p.storeId && (p.nameAr.toLowerCase().includes(search) || p.nameEn.toLowerCase().includes(search))) {
          storeIdsMatchingProduct.add(p.storeId);
        }
      }
    }

    const filtered = rows
      .filter((r) => r.merchantStatus === 'APPROVED')
      .filter((r) => !typeFilter || typeFilter === 'all' || r.store.type === typeFilter)
      .filter((r) => !zoneIdFilter || r.store.zoneId === zoneIdFilter)
      .filter((r) => {
        if (!search) return true;
        return (
          r.store.nameAr.toLowerCase().includes(search) ||
          r.store.nameEn.toLowerCase().includes(search) ||
          r.store.descriptionAr.toLowerCase().includes(search) ||
          r.store.descriptionEn.toLowerCase().includes(search) ||
          storeIdsMatchingProduct.has(r.store.id)
        );
      })
      .map((r) => {
        const activeOrdersCount = activeCountMap.get(r.store.id) ?? 0;
        const productsCount = productCountMap.get(r.store.id) ?? 0;
        const availableProductsCount = availProductCountMap.get(r.store.id) ?? 0;
        const busynessStatus = activeOrdersCount >= 8 ? 'PEAK' : activeOrdersCount >= 4 ? 'BUSY' : 'NORMAL';
        const estimatedTotalMins = Math.max(15, Number(r.store.prepTimeMins || 20) + 15 + activeOrdersCount * 3);
        return {
          ...r.store,
          isOpen: r.store.isOpen && r.merchantOpen && !r.store.isTemporarilyClosed,
          productsCount,
          availableProductsCount,
          activeOrdersCount,
          busynessStatus,
          estimatedTotalMins,
        };
      });

    res.json({ stores: filtered });
  });

  router.get('/public/stores/:slug', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const slugOrId = String(req.params.slug || '').trim();
    const numericId = /^\d+$/.test(slugOrId) ? Number(slugOrId) : null;
    const slugCandidates = numericId ? [] : buildStoreSlugLookupCandidates(slugOrId);
    const rows = await db
      .select({
        store: stores,
        merchantStatus: merchants.verificationStatus,
        merchantOpen: merchants.isOpen,
      })
      .from(stores)
      .innerJoin(merchants, eq(stores.merchantId, merchants.id))
      .where(
        numericId
          ? eq(stores.id, numericId)
          : slugCandidates.length > 1
            ? inArray(stores.slug, slugCandidates)
            : eq(stores.slug, slugOrId),
      )
      .limit(1);

    const found = rows[0];
    if (!found || found.merchantStatus !== 'APPROVED') {
      res.status(404).json({ error: 'Store not found', errorAr: 'المتجر غير موجود' });
      return;
    }

    const [storeCategories, storeProducts, storeReviews, activeOrderCountRows] = await Promise.all([
      db
        .select()
        .from(categories)
        .where(and(eq(categories.storeId, found.store.id), eq(categories.isActive, true)))
        .orderBy(categories.sortOrder, categories.id),
      db
        .select()
        .from(products)
        .where(eq(products.storeId, found.store.id))
        .orderBy(products.id),
      db
        .select()
        .from(reviews)
        .where(eq(reviews.storeId, found.store.id))
        .orderBy(desc(reviews.createdAt))
        .limit(15),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(orders)
        .where(
          and(
            eq(orders.storeId, found.store.id),
            inArray(orders.status, ['PENDING', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP']),
          ),
        ),
    ]);

    const activeOrdersCount = activeOrderCountRows[0]?.cnt ?? 0;
    const productsCount = storeProducts.length;
    const availableProductsCount = storeProducts.filter((p) => p.isAvailable && Number(p.stockQty) > 0).length;
    const busynessStatus = activeOrdersCount >= 8 ? 'PEAK' : activeOrdersCount >= 4 ? 'BUSY' : 'NORMAL';
    const estimatedTotalMins = Math.max(15, Number(found.store.prepTimeMins || 20) + 15 + activeOrdersCount * 3);

    res.json({
      store: {
        ...found.store,
        isOpen: found.store.isOpen && found.merchantOpen && !found.store.isTemporarilyClosed,
        productsCount,
        availableProductsCount,
        activeOrdersCount,
        busynessStatus,
        estimatedTotalMins,
      },
      categories: storeCategories,
      products: storeProducts,
      reviews: storeReviews,
    });
  });

  router.post('/public/quote', async (req, res) => {
    const body = req.body as {
      storeId?: number;
      items?: Array<{ productId: number; quantity: number; selectedOptionIds?: string[] }>;
      couponCode?: string;
      deliveryLat?: number;
      deliveryLng?: number;
      tipAmount?: number;
    };

    if (!body.storeId || !Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ error: 'storeId and items are required' });
      return;
    }

    const [store] = await db.select().from(stores).where(eq(stores.id, body.storeId)).limit(1);
    if (!store) {
      res.status(404).json({ error: 'Store not found' });
      return;
    }
    const [merchant] = await db.select().from(merchants).where(eq(merchants.id, store.merchantId)).limit(1);
    if (!merchant || merchant.verificationStatus !== 'APPROVED' || !store.isOpen || !merchant.isOpen || store.isTemporarilyClosed) {
      res.status(400).json({ error: 'Store is currently closed or unavailable', errorAr: 'المتجر مغلق حالياً أو غير متاح' });
      return;
    }

    const productIds = body.items.map((i) => Number(i.productId)).filter((id) => Number.isInteger(id) && id > 0);
    if (productIds.length === 0) {
      res.status(400).json({ error: 'Valid items are required' });
      return;
    }

    const dbProducts = await db
      .select()
      .from(products)
      .where(and(eq(products.storeId, store.id), inArray(products.id, productIds)));

    const pricedItems: Array<{ unitPrice: number; quantity: number; optionsDeltaSum: number }> = [];
    for (const item of body.items) {
      const prod = dbProducts.find((p) => p.id === item.productId);
      const qty = Math.max(1, Math.min(50, Math.floor(Number(item.quantity) || 1)));
      if (!prod || !prod.isAvailable || prod.stockQty < qty) {
        res.status(400).json({
          error: `Product ${item.productId} is unavailable or out of stock`,
          errorAr: prod ? `المنتج "${prod.nameAr}" غير متوفر أو نفد مخزونه` : 'أحد المنتجات غير متوفر حالياً',
        });
        return;
      }
      const opts = (prod.optionsJson ?? []).filter((o) => (item.selectedOptionIds ?? []).includes(o.id));
      const optDelta = opts.reduce((s, o) => s + Number(o.priceDelta || 0), 0);
      pricedItems.push({ unitPrice: Number(prod.price), quantity: qty, optionsDeltaSum: optDelta });
    }

    let distanceKm = 2.5;
    if (typeof body.deliveryLat === 'number' && typeof body.deliveryLng === 'number') {
      distanceKm = calculateDistanceKm(
        { lat: store.lat, lng: store.lng },
        { lat: body.deliveryLat, lng: body.deliveryLng },
      );
    }

    let couponRule = null;
    if (body.couponCode?.trim()) {
      const [foundCoupon] = await db
        .select()
        .from(coupons)
        .where(eq(coupons.code, body.couponCode.trim().toUpperCase()))
        .limit(1);
      if (foundCoupon && (!foundCoupon.storeId || foundCoupon.storeId === store.id)) {
        couponRule = {
          code: foundCoupon.code,
          discountType: foundCoupon.discountType as 'PERCENT' | 'FIXED',
          discountValue: Number(foundCoupon.discountValue),
          minOrderAmount: Number(foundCoupon.minOrderAmount),
          maxDiscount: Number(foundCoupon.maxDiscount),
          isActive: foundCoupon.isActive,
          expiresAt: foundCoupon.expiresAt,
          usedCount: foundCoupon.usedCount,
          usageLimit: foundCoupon.usageLimit,
        };
      }
    }

    const defaults = await getPlatformDeliveryDefaults();
    const currencyCode = store.currencyCode || defaults.currencyCode;
    const tipAmount = Number.isFinite(Number(body.tipAmount)) ? Math.max(0, Math.min(20000, Number(body.tipAmount))) : 0;
    const pricing = calculateOrderPricing({
      currencyCode,
      items: pricedItems,
      baseDeliveryFee: Number(store.deliveryFee),
      distanceKm,
      extraPerKmFee: defaults.extraPerKmFee,
      minDriverEarning: defaults.minDriverEarning,
      tipAmount,
      commissionRateBps: merchant?.commissionRateBps ?? defaults.defaultCommissionBps,
      coupon: couponRule,
    });

    if (body.couponCode?.trim() && !couponRule && !pricing.couponError) {
      pricing.couponError = 'كود الخصم غير موجود أو لا ينطبق على هذا المتجر';
      pricing.couponMessageAr = pricing.couponError;
      pricing.couponMessageEn = 'Coupon code not found or inapplicable to this store';
    }

    const promisedMinutes = Math.max(30, Math.min(180, (store.prepTimeMins || 20) + Math.round(distanceKm * 3) + 10));

    res.json({
      distanceKm,
      currencyCode,
      promisedMinutes,
      pricing,
    });
  });

  // ---------------------------------------------------------------------------
  // 4. CUSTOMER ROUTES
  // ---------------------------------------------------------------------------
  router.get('/customer/addresses', requireAuth, async (req: AuthRequest, res) => {
    const customer = await ensureCustomerRow(req.authUser!);
    const list = await db
      .select()
      .from(addresses)
      .where(eq(addresses.customerId, customer.id))
      .orderBy(desc(addresses.isDefault), desc(addresses.id));
    res.json({ addresses: list });
  });

  router.post('/customer/addresses', requireAuth, async (req: AuthRequest, res) => {
    const customer = await ensureCustomerRow(req.authUser!);
    const body = req.body as {
      label?: string;
      city?: string;
      district?: string;
      street?: string;
      building?: string;
      lat?: number;
      lng?: number;
      isDefault?: boolean;
    };

    if (!body.label?.trim() || !body.district?.trim() || !body.street?.trim()) {
      res.status(400).json({ error: 'Label, district, and street are required', errorAr: 'الاسم والحي والشارع مطلوبة' });
      return;
    }

    const lat = Number(body.lat);
    const lng = Number(body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid coordinates required', errorAr: 'يرجى تحديد الموقع على الخريطة' });
      return;
    }

    if (body.isDefault) {
      await db.update(addresses).set({ isDefault: false }).where(eq(addresses.customerId, customer.id));
    }

    const defaults = await getPlatformDeliveryDefaults();
    const [created] = await db
      .insert(addresses)
      .values({
        customerId: customer.id,
        label: body.label.trim(),
        city: (body.city || defaults.defaultCity).trim(),
        district: body.district.trim(),
        street: body.street.trim(),
        building: (body.building || '').trim(),
        lat,
        lng,
        isDefault: Boolean(body.isDefault),
      })
      .returning();

    res.status(201).json({ address: created });
  });

  router.patch('/customer/addresses/:id', requireAuth, async (req: AuthRequest, res) => {
    const addrId = parsePositiveId(req.params.id);
    if (!addrId) {
      res.status(400).json({ error: 'Invalid address ID' });
      return;
    }
    const customer = await ensureCustomerRow(req.authUser!);
    const body = req.body as {
      label?: string;
      city?: string;
      district?: string;
      street?: string;
      building?: string;
      lat?: number;
      lng?: number;
      isDefault?: boolean;
    };

    const patch: Partial<typeof addresses.$inferInsert> = {};
    if (body.label?.trim()) patch.label = body.label.trim();
    if (body.city?.trim()) patch.city = body.city.trim();
    if (body.district?.trim()) patch.district = body.district.trim();
    if (body.street?.trim()) patch.street = body.street.trim();
    if (typeof body.building === 'string') patch.building = body.building.trim();
    if (Number.isFinite(Number(body.lat)) && Number.isFinite(Number(body.lng))) {
      patch.lat = Number(body.lat);
      patch.lng = Number(body.lng);
    }
    if (typeof body.isDefault === 'boolean') {
      if (body.isDefault) {
        await db.update(addresses).set({ isDefault: false }).where(eq(addresses.customerId, customer.id));
      }
      patch.isDefault = body.isDefault;
    }

    const [updated] = await db
      .update(addresses)
      .set(patch)
      .where(and(eq(addresses.id, addrId), eq(addresses.customerId, customer.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Address not found', errorAr: 'العنوان غير موجود' });
      return;
    }
    res.json({ address: updated });
  });

  router.delete('/customer/addresses/:id', requireAuth, async (req: AuthRequest, res) => {
    const addrId = parsePositiveId(req.params.id);
    if (!addrId) {
      res.status(400).json({ error: 'Invalid address ID' });
      return;
    }
    const customer = await ensureCustomerRow(req.authUser!);
    const [deleted] = await db
      .delete(addresses)
      .where(and(eq(addresses.id, addrId), eq(addresses.customerId, customer.id)))
      .returning({ id: addresses.id });
    if (!deleted) {
      res.status(404).json({ error: 'Address not found', errorAr: 'العنوان غير موجود' });
      return;
    }
    res.json({ ok: true, id: deleted.id });
  });

  router.get('/customer/favorites', requireAuth, async (req: AuthRequest, res) => {
    const customer = await ensureCustomerRow(req.authUser!);
    const favRows = await db
      .select({
        favorite: favorites,
        store: stores,
      })
      .from(favorites)
      .innerJoin(stores, eq(favorites.storeId, stores.id))
      .where(eq(favorites.customerId, customer.id))
      .orderBy(desc(favorites.createdAt));

    res.json({
      favorites: favRows.map((r) => ({ ...r.store, favoriteId: r.favorite.id })),
    });
  });

  router.post('/customer/favorites/:storeId', requireAuth, async (req: AuthRequest, res) => {
    const storeId = parsePositiveId(req.params.storeId);
    if (!storeId) {
      res.status(400).json({ error: 'Invalid store ID' });
      return;
    }
    const customer = await ensureCustomerRow(req.authUser!);
    const existing = await db
      .select()
      .from(favorites)
      .where(and(eq(favorites.customerId, customer.id), eq(favorites.storeId, storeId)))
      .limit(1);

    if (existing[0]) {
      await db.delete(favorites).where(eq(favorites.id, existing[0].id));
      res.json({ isFavorite: false });
      return;
    }

    await db.insert(favorites).values({ customerId: customer.id, storeId });
    res.json({ isFavorite: true });
  });

  router.get('/customer/orders', requireAuth, async (req: AuthRequest, res) => {
    const customer = await ensureCustomerRow(req.authUser!);
    const customerOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.customerId, customer.id))
      .orderBy(desc(orders.createdAt));

    if (customerOrders.length === 0) {
      res.json({ orders: [] });
      return;
    }

    const orderIds = customerOrders.map((o) => o.id);
    const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds));
    const historyRows = await db
      .select()
      .from(statusHistory)
      .where(inArray(statusHistory.orderId, orderIds))
      .orderBy(statusHistory.createdAt);
    const storeIds = [...new Set(customerOrders.map((o) => o.storeId).filter(Boolean) as number[])];
    const storeRows = storeIds.length > 0 ? await db.select().from(stores).where(inArray(stores.id, storeIds)) : [];
    const merchantIds = [...new Set(storeRows.map((s) => s.merchantId))];
    const merchantRows =
      merchantIds.length > 0 ? await db.select().from(merchants).where(inArray(merchants.id, merchantIds)) : [];
    const ownerUserIds = [...new Set(merchantRows.map((m) => m.ownerUserId).filter(Boolean) as number[])];
    const ownerUsers =
      ownerUserIds.length > 0
        ? await db.select({ id: users.id, phone: users.phone }).from(users).where(inArray(users.id, ownerUserIds))
        : [];
    const driverIds = [...new Set(customerOrders.map((o) => o.driverId).filter(Boolean) as number[])];
    const driverRows = driverIds.length > 0
      ? await db
          .select({
            driver: drivers,
            userFullName: users.fullName,
            userPhone: users.phone,
          })
          .from(drivers)
          .innerJoin(users, eq(drivers.userId, users.id))
          .where(inArray(drivers.id, driverIds))
      : [];

    const custWallet = await ensureWalletForUser(req.authUser!.id);
    const [guaranteeTxs, claimRows] = await Promise.all([
      db
        .select({ referenceId: walletTransactions.referenceId })
        .from(walletTransactions)
        .where(and(eq(walletTransactions.walletId, custWallet.id), eq(walletTransactions.referenceType, 'LATE_GUARANTEE'))),
      db
        .select({
          id: supportTickets.id,
          orderId: supportTickets.orderId,
          status: supportTickets.status,
          adminReply: supportTickets.adminReply,
        })
        .from(supportTickets)
        .where(and(eq(supportTickets.userId, req.authUser!.id), eq(supportTickets.category, 'COMPENSATION_CLAIM'))),
    ]);
    const claimedSet = new Set(guaranteeTxs.map((g) => g.referenceId));
    const claimByOrderId = new Map<number, { id: number; status: string; adminReply: string }>();
    for (const c of claimRows) {
      if (c.orderId) claimByOrderId.set(c.orderId, { id: c.id, status: c.status, adminReply: c.adminReply ?? '' });
    }

    const enriched = customerOrders.map((order) => {
      const store = storeRows.find((s) => s.id === order.storeId) ?? null;
      const merch = store ? merchantRows.find((m) => m.id === store.merchantId) : null;
      const merchOwner = merch?.ownerUserId ? ownerUsers.find((u) => u.id === merch.ownerUserId) : null;
      const drv = driverRows.find((d) => d.driver.id === order.driverId) ?? null;
      const meta = extractOrderMeta(order.notes);
      const distKm = store
        ? calculateDistanceKm({ lat: store.lat, lng: store.lng }, { lat: order.deliveryLat, lng: order.deliveryLng })
        : 3;
      const guarantee = computeOnTimeGuarantee({
        createdAt: order.createdAt,
        prepMinutes: order.prepMinutes,
        storePrepTimeMins: store?.prepTimeMins,
        distanceKm: distKm,
        status: order.status,
        updatedAt: order.updatedAt,
        currencyCode: order.currencyCode,
      });
      const claim = claimByOrderId.get(order.id);
      const isPaid = claimedSet.has(order.orderNumber) || claim?.status === 'APPROVED';
      const claimStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' = isPaid
        ? 'APPROVED'
        : claim?.status === 'REJECTED'
          ? 'REJECTED'
          : claim?.status === 'OPEN'
            ? 'PENDING'
            : 'NONE';

      return {
        ...order,
        notes: meta.cleanNotes || order.notes,
        tipAmount: meta.tipAmount,
        scheduledSlot: meta.scheduledSlot,
        onTimeGuarantee: {
          ...guarantee,
          claimed: isPaid,
          claimStatus,
          claimId: claim?.id ?? null,
          adminNote: claim?.adminReply ?? '',
        },
        items: items.filter((it) => it.orderId === order.id),
        history: historyRows.filter((h) => h.orderId === order.id),
        store: store
          ? {
              id: store.id,
              nameAr: store.nameAr,
              nameEn: store.nameEn,
              slug: store.slug,
              addressText: store.addressText,
              phone: merchOwner?.phone ?? '',
              lat: store.lat,
              lng: store.lng,
              imageUrl: store.imageUrl,
            }
          : null,
        driver: drv
          ? {
              id: drv.driver.id,
              fullName: drv.userFullName,
              phone: drv.userPhone,
              vehicleType: drv.driver.vehicleType,
              plateNumber: drv.driver.plateNumber,
              currentLat: drv.driver.currentLat,
              currentLng: drv.driver.currentLng,
              lastLocationAt: drv.driver.lastLocationAt,
            }
          : null,
      };
    });

    res.json({ orders: enriched });
  });

  router.get('/customer/orders/:id', requireAuth, async (req: AuthRequest, res) => {
    const orderId = parsePositiveId(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: 'Invalid order ID' });
      return;
    }

    const customer = await ensureCustomerRow(req.authUser!);
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    if (order.customerId !== customer.id && req.authUser!.roleCode !== 'ADMIN' && req.authUser!.roleCode !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    const history = await db
      .select()
      .from(statusHistory)
      .where(eq(statusHistory.orderId, order.id))
      .orderBy(statusHistory.createdAt);

    const [store] = order.storeId
      ? await db.select().from(stores).where(eq(stores.id, order.storeId)).limit(1)
      : [null];
    let storePhone = '';
    if (store?.merchantId) {
      const [merch] = await db.select().from(merchants).where(eq(merchants.id, store.merchantId)).limit(1);
      if (merch?.ownerUserId) {
        const [merchOwner] = await db.select({ phone: users.phone }).from(users).where(eq(users.id, merch.ownerUserId)).limit(1);
        storePhone = merchOwner?.phone ?? '';
      }
    }

    let driverInfo = null;
    if (order.driverId) {
      const [drv] = await db
        .select({
          driver: drivers,
          fullName: users.fullName,
          phone: users.phone,
        })
        .from(drivers)
        .innerJoin(users, eq(drivers.userId, users.id))
        .where(eq(drivers.id, order.driverId))
        .limit(1);

      if (drv) {
        driverInfo = {
          id: drv.driver.id,
          fullName: drv.fullName,
          phone: drv.phone,
          vehicleType: drv.driver.vehicleType,
          plateNumber: drv.driver.plateNumber,
          // Strictly return real GPS only when non-null
          currentLat: drv.driver.currentLat,
          currentLng: drv.driver.currentLng,
          lastLocationAt: drv.driver.lastLocationAt,
        };
      }
    }

    const [existingReview] = await db.select().from(reviews).where(eq(reviews.orderId, order.id)).limit(1);
    const meta = extractOrderMeta(order.notes);
    const distKm = store
      ? calculateDistanceKm({ lat: store.lat, lng: store.lng }, { lat: order.deliveryLat, lng: order.deliveryLng })
      : 3;
    const guarantee = computeOnTimeGuarantee({
      createdAt: order.createdAt,
      prepMinutes: order.prepMinutes,
      storePrepTimeMins: store?.prepTimeMins,
      distanceKm: distKm,
      status: order.status,
      updatedAt: order.updatedAt,
      currencyCode: order.currencyCode,
    });
    const custWallet = await ensureWalletForUser(req.authUser!.id);
    const [[claimedRow], [claimRow]] = await Promise.all([
      db
        .select({ id: walletTransactions.id })
        .from(walletTransactions)
        .where(
          and(
            eq(walletTransactions.walletId, custWallet.id),
            eq(walletTransactions.referenceType, 'LATE_GUARANTEE'),
            eq(walletTransactions.referenceId, order.orderNumber),
          ),
        )
        .limit(1),
      db
        .select({
          id: supportTickets.id,
          status: supportTickets.status,
          adminReply: supportTickets.adminReply,
        })
        .from(supportTickets)
        .where(
          and(
            eq(supportTickets.orderId, order.id),
            eq(supportTickets.userId, req.authUser!.id),
            eq(supportTickets.category, 'COMPENSATION_CLAIM'),
          ),
        )
        .limit(1),
    ]);
    const isPaid = Boolean(claimedRow) || claimRow?.status === 'APPROVED';
    const claimStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' = isPaid
      ? 'APPROVED'
      : claimRow?.status === 'REJECTED'
        ? 'REJECTED'
        : claimRow?.status === 'OPEN'
          ? 'PENDING'
          : 'NONE';

    res.json({
      order: {
        ...order,
        notes: meta.cleanNotes || order.notes,
        tipAmount: meta.tipAmount,
        scheduledSlot: meta.scheduledSlot,
        onTimeGuarantee: {
          ...guarantee,
          claimed: isPaid,
          claimStatus,
          claimId: claimRow?.id ?? null,
          adminNote: claimRow?.adminReply ?? '',
        },
      },
      items,
      history,
      store: store ? { ...store, phone: storePhone } : null,
      driver: driverInfo,
      review: existingReview ?? null,
    });
  });

  router.post('/customer/orders', requireAuth, async (req: AuthRequest, res) => {
    const authUser = req.authUser!;
    const customer = await ensureCustomerRow(authUser);

    const body = req.body as {
      storeId?: number;
      addressId?: number;
      deliveryAddressText?: string;
      deliveryLat?: number;
      deliveryLng?: number;
      address?: { city?: string; district?: string; street?: string; building?: string; lat?: number; lng?: number };
      paymentMethod?: string;
      couponCode?: string;
      tipAmount?: number;
      scheduledSlot?: string;
      notes?: string;
      idempotencyKey?: string;
      items?: Array<{ productId: number; quantity: number; selectedOptionIds?: string[] }>;
    };

    const idempotencyKey = String(
      body.idempotencyKey || req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || '',
    )
      .trim()
      .slice(0, 120);
    if (idempotencyKey) {
      const [existingOrder] = await db
        .select()
        .from(orders)
        .where(and(eq(orders.customerId, customer.id), eq(orders.idempotencyKey, idempotencyKey)))
        .limit(1);
      if (existingOrder) {
        res.status(200).json({ order: existingOrder, deduplicated: true });
        return;
      }
    }

    if (!body.storeId || !Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ error: 'Store and at least one item are required', errorAr: 'يجب اختيار المتجر ومنتج واحد على الأقل' });
      return;
    }

    const [store] = await db.select().from(stores).where(eq(stores.id, Number(body.storeId))).limit(1);
    if (!store) {
      res.status(404).json({ error: 'Store not found', errorAr: 'المتجر غير موجود' });
      return;
    }
    const [merchant] = await db.select().from(merchants).where(eq(merchants.id, store.merchantId)).limit(1);
    if (!merchant || merchant.verificationStatus !== 'APPROVED' || !store.isOpen || !merchant.isOpen || store.isTemporarilyClosed) {
      res.status(400).json({ error: 'Store is currently closed or unavailable', errorAr: 'المتجر مغلق حالياً أو غير متاح' });
      return;
    }

    let deliveryAddressText = String(body.deliveryAddressText || '').trim();
    let deliveryLat = Number(body.deliveryLat);
    let deliveryLng = Number(body.deliveryLng);
    let resolvedAddressId: number | null = null;

    if (!deliveryAddressText && body.address && typeof body.address === 'object') {
      deliveryAddressText = [body.address.city, body.address.district, body.address.street, body.address.building]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .join(' - ');
      if (!Number.isFinite(deliveryLat) && Number.isFinite(Number(body.address.lat))) {
        deliveryLat = Number(body.address.lat);
      }
      if (!Number.isFinite(deliveryLng) && Number.isFinite(Number(body.address.lng))) {
        deliveryLng = Number(body.address.lng);
      }
    }

    if (body.addressId) {
      const [addr] = await db
        .select()
        .from(addresses)
        .where(and(eq(addresses.id, Number(body.addressId)), eq(addresses.customerId, customer.id)))
        .limit(1);
      if (!addr) {
        res.status(404).json({ error: 'Selected address not found' });
        return;
      }
      resolvedAddressId = addr.id;
      deliveryAddressText = `${addr.city} - ${addr.district} - ${addr.street} ${addr.building || ''}`.trim();
      deliveryLat = addr.lat;
      deliveryLng = addr.lng;
    }

    if (!deliveryAddressText || !Number.isFinite(deliveryLat) || !Number.isFinite(deliveryLng)) {
      res.status(400).json({
        error: 'Delivery address and coordinates are required',
        errorAr: 'يرجى تحديد عنوان التوصيل والإحداثيات',
      });
      return;
    }

    const productIds = body.items.map((i) => Number(i.productId)).filter((id) => Number.isInteger(id) && id > 0);
    const dbProducts = await db
      .select()
      .from(products)
      .where(and(eq(products.storeId, store.id), inArray(products.id, productIds)));

    const orderItemInputs: Array<{
      productId: number;
      productNameAr: string;
      productNameEn: string;
      quantity: number;
      unitPrice: string;
      customizationsJson: Array<{ id: string; nameAr: string; nameEn: string; priceDelta: number }>;
      lineTotal: string;
    }> = [];

    let subtotal = 0;
    const pricedItems: Array<{ unitPrice: number; quantity: number; optionsDeltaSum: number }> = [];
    for (const reqItem of body.items) {
      const prod = dbProducts.find((p) => p.id === reqItem.productId);
      if (!prod || !prod.isAvailable) {
        res.status(400).json({ error: `Product ${reqItem.productId} is unavailable in this store` });
        return;
      }
      const qty = Math.max(1, Math.min(50, Math.floor(Number(reqItem.quantity) || 1)));
      if (prod.stockQty < qty) {
        res.status(400).json({
          error: `Insufficient stock for ${prod.nameEn}`,
          errorAr: `الكمية المطلوبة غير متوفرة للمنتج: ${prod.nameAr}`,
        });
        return;
      }

      const selectedOpts = (prod.optionsJson ?? []).filter((o) => (reqItem.selectedOptionIds ?? []).includes(o.id));
      const optDeltaSum = selectedOpts.reduce((sum, o) => sum + Number(o.priceDelta || 0), 0);
      const unitPriceNum = Number(prod.price) + optDeltaSum;
      const lineTotalNum = unitPriceNum * qty;
      subtotal += lineTotalNum;
      pricedItems.push({ unitPrice: Number(prod.price), quantity: qty, optionsDeltaSum: optDeltaSum });

      orderItemInputs.push({
        productId: prod.id,
        productNameAr: prod.nameAr,
        productNameEn: prod.nameEn,
        quantity: qty,
        unitPrice: unitPriceNum.toFixed(2),
        customizationsJson: selectedOpts,
        lineTotal: lineTotalNum.toFixed(2),
      });
    }

    const defaults = await getPlatformDeliveryDefaults();
    const currencyCode = store.currencyCode || defaults.currencyCode;
    const symAr = currencyCode === 'YER' ? 'ر.ي' : currencyCode;

    if (subtotal < Number(store.minOrderAmount)) {
      res.status(400).json({
        error: `Minimum order is ${store.minOrderAmount} ${currencyCode}`,
        errorAr: `الحد الأدنى للطلب من هذا المتجر هو ${store.minOrderAmount} ${symAr}`,
      });
      return;
    }

    const distanceKm = calculateDistanceKm(
      { lat: store.lat, lng: store.lng },
      { lat: deliveryLat, lng: deliveryLng },
    );

    let couponIdToIncrement: number | null = null;
    let couponRule = null;
    const cleanCode = String(body.couponCode || '').trim().toUpperCase();
    if (cleanCode) {
      const [foundCoupon] = await db.select().from(coupons).where(eq(coupons.code, cleanCode)).limit(1);
      if (foundCoupon && (!foundCoupon.storeId || foundCoupon.storeId === store.id)) {
        couponIdToIncrement = foundCoupon.id;
        couponRule = {
          code: foundCoupon.code,
          discountType: foundCoupon.discountType as 'PERCENT' | 'FIXED',
          discountValue: Number(foundCoupon.discountValue),
          minOrderAmount: Number(foundCoupon.minOrderAmount),
          maxDiscount: Number(foundCoupon.maxDiscount),
          isActive: foundCoupon.isActive,
          expiresAt: foundCoupon.expiresAt,
          usedCount: foundCoupon.usedCount,
          usageLimit: foundCoupon.usageLimit,
        };
      }
    }

    const tipAmount = Number.isFinite(Number(body.tipAmount)) ? Math.max(0, Math.min(20000, Number(body.tipAmount))) : 0;
    const scheduledSlot = String(body.scheduledSlot || '').trim().slice(0, 60);
    const pricing = calculateOrderPricing({
      currencyCode,
      items: pricedItems,
      baseDeliveryFee: Number(store.deliveryFee),
      distanceKm,
      extraPerKmFee: defaults.extraPerKmFee,
      minDriverEarning: defaults.minDriverEarning,
      tipAmount,
      commissionRateBps: merchant.commissionRateBps,
      coupon: couponRule,
    });

    const requestedMethod = String(body.paymentMethod || 'COD').toUpperCase();
    const paymentMethod = ['COD', 'WALLET', 'CARD'].includes(requestedMethod) ? requestedMethod : 'COD';
    const orderNumber = `MW-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 899999)}`;
    const deliveryOtpCode = defaults.deliveryOtpRequired ? String(crypto.randomInt(1000, 9999)) : '';
    const noteParts = [
      String(body.notes || '').trim(),
      tipAmount > 0 ? `[TIP:${tipAmount}]` : '',
      scheduledSlot && scheduledSlot !== 'NOW' ? `[SCHEDULED:${scheduledSlot}]` : '',
    ].filter(Boolean);
    const persistedNotes = noteParts.join(' | ');

    if (paymentMethod === 'WALLET') {
      const custWallet = await ensureWalletForUser(authUser.id, currencyCode);
      if (Number(custWallet.balance) < pricing.totalAmount) {
        res.status(400).json({
          error: 'Insufficient wallet balance',
          errorAr: 'رصيد المحفظة غير كافٍ لإتمام هذا الطلب',
        });
        return;
      }
    }

    let orderWalletEvent: { userId: number; walletId: number; balance: string; delta: number } | null = null;
    let txResult: { order: typeof orders.$inferSelect; deduplicated: boolean };
    try {
      txResult = await db.transaction(async (tx) => {
        if (idempotencyKey) {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext(${`order_idem:${customer.id}:${idempotencyKey}`}))`,
          );
          const [dupOrder] = await tx
            .select()
            .from(orders)
            .where(and(eq(orders.customerId, customer.id), eq(orders.idempotencyKey, idempotencyKey)))
            .limit(1);
          if (dupOrder) {
            return { order: dupOrder, deduplicated: true };
          }
        }
        if (paymentMethod === 'WALLET') {
          const locked = await tx.execute(sql`SELECT id, balance FROM wallets WHERE user_id = ${authUser.id} FOR UPDATE`);
          const wRow = locked.rows?.[0] as { id: number; balance: string } | undefined;
          const currentBal = Number(wRow?.balance ?? 0);
          if (!wRow || currentBal < pricing.totalAmount) {
            throw new Error('INSUFFICIENT_WALLET');
          }
          const nextBal = Number((currentBal - pricing.totalAmount).toFixed(2)).toFixed(2);
          await tx
            .update(wallets)
            .set({ balance: nextBal, updatedAt: new Date() })
            .where(eq(wallets.id, wRow.id));

          await tx.insert(walletTransactions).values({
            walletId: wRow.id,
            type: 'DEBIT',
            amount: pricing.totalAmount.toFixed(2),
            referenceType: 'ORDER',
            referenceId: orderNumber,
            note: `دفع طلب رقم ${orderNumber}`,
          });
          orderWalletEvent = { userId: authUser.id, walletId: wRow.id, balance: nextBal, delta: -pricing.totalAmount };
        }

        // Atomic conditional stock decrement per item inside transaction to prevent overselling under concurrent requests
        for (const item of orderItemInputs) {
          const [decremented] = await tx
            .update(products)
            .set({ stockQty: sql`${products.stockQty} - ${item.quantity}` })
            .where(
              and(
                eq(products.id, item.productId),
                eq(products.storeId, store.id),
                eq(products.isAvailable, true),
                sql`${products.stockQty} >= ${item.quantity}`,
              ),
            )
            .returning({ id: products.id, stockQty: products.stockQty });
          if (!decremented) {
            throw new Error(`OUT_OF_STOCK:${item.productNameAr}`);
          }
        }

        const [insertedOrder] = await tx
          .insert(orders)
          .values({
            orderNumber,
            idempotencyKey,
            customerId: customer.id,
            merchantId: merchant.id,
            storeId: store.id,
            addressId: resolvedAddressId,
            status: 'PENDING',
            paymentMethod,
            paymentStatus: paymentMethod === 'WALLET' ? 'PAID' : 'UNPAID',
            currencyCode,
            subtotal: pricing.subtotal.toFixed(2),
            deliveryFee: pricing.deliveryFee.toFixed(2),
            discountAmount: pricing.discountAmount.toFixed(2),
            totalAmount: pricing.totalAmount.toFixed(2),
            commissionAmount: pricing.commissionAmount.toFixed(2),
            merchantNetAmount: pricing.merchantNetAmount.toFixed(2),
            driverEarning: pricing.courierEarning.toFixed(2),
            couponCode: pricing.couponApplied && couponRule ? couponRule.code : '',
            notes: persistedNotes,
            deliveryAddressText,
            deliveryLat,
            deliveryLng,
            deliveryOtpCode,
          })
          .returning();

        await tx.insert(orderItems).values(
          orderItemInputs.map((item) => ({
            orderId: insertedOrder.id,
            ...item,
          })),
        );

        if (couponIdToIncrement && pricing.couponApplied) {
          await tx
            .update(coupons)
            .set({ usedCount: sql`${coupons.usedCount} + 1` })
            .where(eq(coupons.id, couponIdToIncrement));
        }

        await tx.insert(statusHistory).values({
          orderId: insertedOrder.id,
          fromStatus: 'NONE',
          toStatus: 'PENDING',
          changedByUserId: authUser.id,
          changedByRole: authUser.roleCode,
          note: 'Order submitted by customer',
        });

        await tx.insert(payments).values({
          orderId: insertedOrder.id,
          method: paymentMethod,
          amount: pricing.totalAmount.toFixed(2),
          currency: currencyCode,
          status: paymentMethod === 'WALLET' ? 'CAPTURED' : 'PENDING',
          verifiedAt: paymentMethod === 'WALLET' ? new Date() : null,
        });

        await tx.insert(commissions).values({
          orderId: insertedOrder.id,
          merchantId: merchant.id,
          grossAmount: pricing.subtotal.toFixed(2),
          rateBps: merchant.commissionRateBps,
          commissionAmount: pricing.commissionAmount.toFixed(2),
          netMerchantAmount: pricing.merchantNetAmount.toFixed(2),
        });

        return { order: insertedOrder, deduplicated: false };
      });
    } catch (txErr) {
      const msg = txErr instanceof Error ? txErr.message : '';
      if (msg === 'INSUFFICIENT_WALLET') {
        res.status(400).json({
          error: 'Insufficient wallet balance',
          errorAr: 'رصيد المحفظة غير كافٍ لإتمام هذا الطلب',
        });
        return;
      }
      if (msg.startsWith('OUT_OF_STOCK:')) {
        const prodTitle = msg.slice('OUT_OF_STOCK:'.length);
        res.status(400).json({
          error: `Product out of stock or unavailable: ${prodTitle}`,
          errorAr: `الكمية المطلوبة غير متوفرة حالياً للمنتج: ${prodTitle}`,
        });
        return;
      }
      throw txErr;
    }

    if (txResult.deduplicated) {
      res.status(200).json({ order: txResult.order, deduplicated: true });
      return;
    }
    const createdOrder = txResult.order;

    wsHub.broadcast(
      'order:created',
      {
        orderId: createdOrder.id,
        orderNumber: createdOrder.orderNumber,
        storeId: store.id,
        merchantId: merchant.id,
        status: createdOrder.status,
        totalAmount: createdOrder.totalAmount,
      },
      { storeId: store.id, userIds: [authUser.id] },
    );

    if (orderWalletEvent) {
      const evt = orderWalletEvent as { userId: number; walletId: number; balance: string; delta: number };
      wsHub.broadcast(
        'wallet:updated',
        { userId: evt.userId, walletId: evt.walletId, balance: evt.balance, delta: evt.delta, reason: 'ORDER_PAYMENT' },
        { userIds: [evt.userId] },
      );
    }

    const [storeStaffRecipients, adminRecipients] = await Promise.all([
      resolveStoreRecipients(store.id),
      resolveAdminRecipients(),
    ]);
    const orderCreatedRecipients = [...storeStaffRecipients, ...adminRecipients];
    if (orderCreatedRecipients.length > 0) {
      await dispatchDomainNotification({
        eventType: 'ORDER_CREATED',
        recipients: orderCreatedRecipients,
        titleAr: `طلب جديد #${createdOrder.orderNumber}`,
        titleEn: `New Order #${createdOrder.orderNumber}`,
        bodyAr: `لديك طلب جديد بقيمة ${pricing.totalAmount.toFixed(0)} ${symAr} من ${store.nameAr} بانتظار المراجعة.`,
        bodyEn: `New order worth ${pricing.totalAmount.toFixed(0)} ${currencyCode} at ${store.nameEn} awaiting acceptance.`,
        entityType: 'ORDER',
        entityId: createdOrder.id,
        targetRoute: `/orders/${createdOrder.id}`,
        idempotencyKey: `ORDER_CREATED:${createdOrder.id}`,
        actorRole: 'CUSTOMER',
        metadataJson: { orderId: createdOrder.id, orderNumber: createdOrder.orderNumber, storeId: store.id },
      }).catch(() => {});
    }

    res.status(201).json({ order: createdOrder, pricing });
  });

  router.post('/customer/orders/:id/reorder', requireAuth, async (req: AuthRequest, res) => {
    const orderId = parsePositiveId(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: 'Invalid order ID', errorAr: 'رقم الطلب غير صالح' });
      return;
    }
    const customer = await ensureCustomerRow(req.authUser!);
    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.customerId, customer.id)))
      .limit(1);

    if (!order || !order.storeId) {
      res.status(404).json({ error: 'Order not found', errorAr: 'الطلب غير موجود' });
      return;
    }

    const [store] = await db.select().from(stores).where(eq(stores.id, order.storeId)).limit(1);
    const [merch] = store ? await db.select().from(merchants).where(eq(merchants.id, store.merchantId)).limit(1) : [null];
    const prevItems = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    const currentProducts = await db
      .select()
      .from(products)
      .where(eq(products.storeId, order.storeId));

    const priceChanges: Array<{
      productId: number;
      nameAr: string;
      nameEn: string;
      previousUnitPrice: number;
      currentUnitPrice: number;
      quantity: number;
    }> = [];
    const unavailableItems: Array<{
      productId: number;
      nameAr: string;
      nameEn: string;
      reason: 'OUT_OF_STOCK' | 'UNAVAILABLE' | 'PARTIAL_STOCK';
      availableQty: number;
      requestedQty: number;
    }> = [];

    const cartItems = prevItems
      .map((pi) => {
        const prod = currentProducts.find((p) => p.id === pi.productId);
        if (!prod || !prod.isAvailable) {
          unavailableItems.push({
            productId: pi.productId,
            nameAr: pi.productNameAr,
            nameEn: pi.productNameEn,
            reason: 'UNAVAILABLE',
            availableQty: 0,
            requestedQty: pi.quantity,
          });
          return null;
        }
        if (prod.stockQty <= 0) {
          unavailableItems.push({
            productId: pi.productId,
            nameAr: pi.productNameAr,
            nameEn: pi.productNameEn,
            reason: 'OUT_OF_STOCK',
            availableQty: 0,
            requestedQty: pi.quantity,
          });
          return null;
        }

        const selectedOptionIds = (pi.customizationsJson ?? []).map((o) => o.id);
        const liveOptDelta = (prod.optionsJson ?? [])
          .filter((o) => selectedOptionIds.includes(o.id))
          .reduce((s, o) => s + Number(o.priceDelta || 0), 0);
        const currentUnitPrice = Number((Number(prod.price) + liveOptDelta).toFixed(2));
        const previousUnitPrice = Number(Number(pi.unitPrice).toFixed(2));

        if (Math.abs(currentUnitPrice - previousUnitPrice) > 0.01) {
          priceChanges.push({
            productId: prod.id,
            nameAr: prod.nameAr,
            nameEn: prod.nameEn,
            previousUnitPrice,
            currentUnitPrice,
            quantity: Math.min(pi.quantity, prod.stockQty),
          });
        }

        if (prod.stockQty < pi.quantity) {
          unavailableItems.push({
            productId: prod.id,
            nameAr: prod.nameAr,
            nameEn: prod.nameEn,
            reason: 'PARTIAL_STOCK',
            availableQty: prod.stockQty,
            requestedQty: pi.quantity,
          });
        }

        return {
          product: prod,
          quantity: Math.min(pi.quantity, prod.stockQty),
          selectedOptionIds,
        };
      })
      .filter(Boolean);

    const storeOpen = Boolean(
      store && store.isOpen && !store.isTemporarilyClosed && merch?.verificationStatus === 'APPROVED' && merch.isOpen,
    );

    res.json({
      store,
      storeOpen,
      cartItems,
      priceChanges,
      unavailableItems,
      hasWarnings: priceChanges.length > 0 || unavailableItems.length > 0 || !storeOpen,
    });
  });

  router.post('/customer/orders/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
    const orderId = parsePositiveId(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: 'Invalid order ID' });
      return;
    }
    const authUser = req.authUser!;
    const customer = await ensureCustomerRow(authUser);
    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.customerId, customer.id)))
      .limit(1);

    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const check = validateOrderTransition(order.status as OrderStatus, 'CANCELLED', 'CUSTOMER');
    if (!check.valid) {
      res.status(400).json({ error: check.messageEn, errorAr: check.messageAr });
      return;
    }

    let cancelWalletEvent: { userId: number; walletId: number; balance: string; delta: number } | null = null;
    const [updated] = await db.transaction(async (tx) => {
      const nextPaymentStatus =
        order.paymentMethod === 'WALLET' && order.paymentStatus === 'PAID'
          ? 'REFUNDED'
          : order.paymentStatus;

      const resOrder = await tx
        .update(orders)
        .set({ status: 'CANCELLED', paymentStatus: nextPaymentStatus, updatedAt: new Date() })
        .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
        .returning();

      if (resOrder.length === 0) {
        return resOrder;
      }

      const cancelledItems = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      for (const item of cancelledItems) {
        if (item.productId) {
          await tx
            .update(products)
            .set({ stockQty: sql`${products.stockQty} + ${item.quantity}` })
            .where(eq(products.id, item.productId));
        }
      }

      if (order.paymentMethod === 'WALLET' && order.paymentStatus === 'PAID') {
        const custWallet = await ensureWalletForUser(authUser.id, order.currencyCode);
        const refundAmt = Number(order.totalAmount || 0);
        if (refundAmt > 0) {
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
            referenceType: 'ORDER_CANCEL_REFUND',
            referenceId: order.orderNumber,
            note: `استرداد تلقائي لرصيد المحفظة عند إلغاء الطلب ${order.orderNumber}`,
          });
          cancelWalletEvent = { userId: authUser.id, walletId: custWallet.id, balance: nextBal, delta: refundAmt };
        }
        await tx.update(payments).set({ status: 'REFUNDED' }).where(eq(payments.orderId, order.id));
      }

      await tx.insert(statusHistory).values({
        orderId: order.id,
        fromStatus: order.status,
        toStatus: 'CANCELLED',
        changedByUserId: authUser.id,
        changedByRole: 'CUSTOMER',
        note: 'Cancelled by customer',
      });

      return resOrder;
    });

    if (!updated) {
      res.status(409).json({
        error: 'Order status changed concurrently; please refresh.',
        errorAr: 'تغيّرت حالة الطلب لحظياً أثناء الإلغاء، يرجى تحديث الصفحة.',
      });
      return;
    }

    const parties = await resolveOrderPartyRecipients(order);
    const cancelRecipients = [
      ...parties.merchantStaff,
      ...(parties.driver ? [parties.driver] : []),
      ...(parties.customer ? [parties.customer] : []),
    ];
    if (cancelRecipients.length > 0) {
      await dispatchDomainNotification({
        eventType: 'ORDER_CANCELLED',
        recipients: cancelRecipients,
        titleAr: `تم إلغاء الطلب #${order.orderNumber}`,
        titleEn: `Order Cancelled #${order.orderNumber}`,
        bodyAr: `قام العميل بإلغاء الطلب #${order.orderNumber}.`,
        bodyEn: `Order #${order.orderNumber} was cancelled by the customer.`,
        entityType: 'ORDER',
        entityId: order.id,
        targetRoute: `/orders/${order.id}`,
        idempotencyKey: `ORDER_CANCELLED:${order.id}`,
        actorRole: 'CUSTOMER',
      }).catch((err) => {
        console.warn('[cancelOrder] notification dispatch failed:', err);
      });
    }

    wsHub.broadcast(
      'order:status_changed',
      {
        orderId: order.id,
        orderNumber: order.orderNumber,
        storeId: order.storeId,
        status: 'CANCELLED',
      },
      { storeId: order.storeId, driverId: order.driverId ?? undefined, userIds: [authUser.id] },
    );

    if (cancelWalletEvent) {
      const evt = cancelWalletEvent as { userId: number; walletId: number; balance: string; delta: number };
      wsHub.broadcast(
        'wallet:updated',
        { userId: evt.userId, walletId: evt.walletId, balance: evt.balance, delta: evt.delta, reason: 'ORDER_CANCEL_REFUND' },
        { userIds: [evt.userId] },
      );
    }

    res.json({ order: updated });
  });

  // Keeta On-Time Guarantee Compensation Claim (Idempotent Wallet Credit when SLA exceeded >= 5m)
  router.post('/customer/orders/:id/guarantee-claim', requireAuth, async (req: AuthRequest, res) => {
    const orderId = parsePositiveId(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: 'Invalid order ID' });
      return;
    }
    const authUser = req.authUser!;
    const customer = await ensureCustomerRow(authUser);
    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.customerId, customer.id)))
      .limit(1);

    if (!order) {
      res.status(404).json({ error: 'Order not found', errorAr: 'الطلب غير موجود' });
      return;
    }

    const [store] = order.storeId
      ? await db.select().from(stores).where(eq(stores.id, order.storeId)).limit(1)
      : [null];
    const distKm = store
      ? calculateDistanceKm({ lat: store.lat, lng: store.lng }, { lat: order.deliveryLat, lng: order.deliveryLng })
      : 3;

    const guarantee = computeOnTimeGuarantee({
      createdAt: order.createdAt,
      prepMinutes: order.prepMinutes,
      storePrepTimeMins: store?.prepTimeMins,
      distanceKm: distKm,
      status: order.status,
      updatedAt: order.updatedAt,
      currencyCode: order.currencyCode,
    });

    if (!guarantee.guaranteeEligible) {
      res.status(400).json({
        error: 'Order is currently within its On-Time Guarantee window',
        errorAr: 'الطلب لا يزال ضمن وقت ضمان الوصول المحدد',
      });
      return;
    }

    const reason = String((req.body as { reason?: string } | undefined)?.reason || '').trim().slice(0, 400);
    const custWallet = await ensureWalletForUser(authUser.id, order.currencyCode);
    const [existingTx] = await db
      .select({ id: walletTransactions.id })
      .from(walletTransactions)
      .where(
        and(
          eq(walletTransactions.walletId, custWallet.id),
          eq(walletTransactions.referenceType, 'LATE_GUARANTEE'),
          eq(walletTransactions.referenceId, order.orderNumber),
        ),
      )
      .limit(1);
    if (existingTx) {
      res.status(409).json({
        error: 'Guarantee compensation already approved and credited for this order',
        errorAr: 'تم اعتماد وصرف تعويض ضمان الموعد لهذا الطلب مسبقاً',
      });
      return;
    }

    const [existingClaim] = await db
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.orderId, order.id), eq(supportTickets.category, 'COMPENSATION_CLAIM')))
      .limit(1);
    if (existingClaim) {
      res.status(409).json({
        error:
          existingClaim.status === 'OPEN'
            ? 'A compensation claim for this order is already pending admin review'
            : existingClaim.status === 'APPROVED'
              ? 'Compensation claim has already been approved'
              : 'Compensation claim for this order was already reviewed',
        errorAr:
          existingClaim.status === 'OPEN'
            ? 'لديك طلب تعويض قيد المراجعة حالياً لدى الإدارة لهذا الطلب'
            : existingClaim.status === 'APPROVED'
              ? 'تم اعتماد وصرف طلب التعويض لهذا الطلب مسبقاً'
              : 'تمت مراجعة طلب التعويض لهذا الطلب مسبقاً',
        claimStatus: existingClaim.status,
      });
      return;
    }

    const claimMeta = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      currencyCode: order.currencyCode,
      lateMinutes: guarantee.lateMinutes,
      requestedAmount: guarantee.compensationAmount,
      reason: reason || `تأخر التوصيل بمقدار ${guarantee.lateMinutes} دقيقة عن الوقت الموعود`,
    };

    const [claim] = await db
      .insert(supportTickets)
      .values({
        userId: authUser.id,
        contactName: authUser.fullName,
        contactEmail: authUser.email,
        orderId: order.id,
        category: 'COMPENSATION_CLAIM',
        subject: `طلب تعويض ضمان الموعد — ${order.orderNumber}`,
        message: JSON.stringify(claimMeta),
        priority: 'HIGH',
        status: 'OPEN',
      })
      .returning();

    const adminRecipients = await resolveAdminRecipients();
    if (adminRecipients.length > 0) {
      await dispatchDomainNotification({
        eventType: 'SUPPORT_TICKET_CREATED',
        recipients: adminRecipients,
        titleAr: `طلب تعويض جديد — ${order.orderNumber}`,
        titleEn: `New Compensation Claim — ${order.orderNumber}`,
        bodyAr: `طلب العميل ${authUser.fullName} تعويض تأخر بقيمة ${guarantee.compensationAmount} ${order.currencyCode} (${guarantee.lateMinutes} د تأخر) بانتظار قرار الإدارة.`,
        bodyEn: `${authUser.fullName} requested ${guarantee.compensationAmount} ${order.currencyCode} late-delivery compensation (${guarantee.lateMinutes}m late) awaiting admin review.`,
        entityType: 'TICKET',
        entityId: claim.id,
        targetRoute: '/compensations',
        idempotencyKey: `COMPENSATION_CLAIM:${claim.id}`,
        actorRole: 'CUSTOMER',
      }).catch(() => {});
    }

    wsHub.broadcast(
      'compensation:updated',
      { claimId: claim.id, orderId: order.id, orderNumber: order.orderNumber, status: 'PENDING', amount: guarantee.compensationAmount },
      { userIds: [authUser.id, ...adminRecipients.map((a) => a.userId)] },
    );

    await logAudit(
      authUser.id,
      'COMPENSATION_CLAIM_SUBMITTED',
      'ORDER',
      order.id,
      { claimId: claim.id, orderNumber: order.orderNumber, requestedAmount: guarantee.compensationAmount, lateMinutes: guarantee.lateMinutes },
      req.ip ?? '',
    );

    res.status(201).json({
      ok: true,
      status: 'PENDING',
      claimId: claim.id,
      compensationAmount: guarantee.compensationAmount,
      messageAr: 'تم رفع طلب التعويض إلى الإدارة بنجاح للمراجعة والاعتماد. سيتم إيداع المبلغ في محفظتك فور موافقة المسؤول.',
      messageEn: 'Compensation claim submitted for admin review. Funds will be credited only after approval.',
    });
  });

  router.post('/customer/orders/:id/review', requireAuth, async (req: AuthRequest, res) => {
    const orderId = parsePositiveId(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: 'Invalid order ID' });
      return;
    }
    const customer = await ensureCustomerRow(req.authUser!);
    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.customerId, customer.id)))
      .limit(1);

    if (!order || order.status !== 'DELIVERED') {
      res.status(400).json({ error: 'Only delivered orders can be reviewed', errorAr: 'يمكن تقييم الطلبات المكتملة فقط' });
      return;
    }

    const body = req.body as { merchantRating?: number; courierRating?: number; comment?: string };
    const rawM = Number(body.merchantRating ?? 5);
    const rawD = Number(body.courierRating ?? 5);
    if (
      !Number.isFinite(rawM) || rawM < 1 || rawM > 5 ||
      !Number.isFinite(rawD) || rawD < 1 || rawD > 5
    ) {
      res.status(400).json({
        error: 'Ratings must be numbers between 1 and 5',
        errorAr: 'يجب أن تكون التقييمات أرقاماً بين 1 و 5',
      });
      return;
    }
    const mRating = Math.round(rawM);
    const dRating = Math.round(rawD);

    const [existing] = await db.select().from(reviews).where(eq(reviews.orderId, order.id)).limit(1);
    if (existing) {
      res.status(409).json({ error: 'Order already reviewed', errorAr: 'تم تقييم هذا الطلب مسبقاً' });
      return;
    }

    const [created] = await db
      .insert(reviews)
      .values({
        orderId: order.id,
        customerId: customer.id,
        merchantId: order.merchantId,
        storeId: order.storeId,
        driverId: order.driverId,
        merchantRating: mRating,
        courierRating: dRating,
        comment: String(body.comment || '').trim(),
      })
      .returning();

    if (order.storeId) {
      const storeAvgRows = await db
        .select({ avg: sql<string>`round(avg(merchant_rating), 2)::text` })
        .from(reviews)
        .where(eq(reviews.storeId, order.storeId));
      if (storeAvgRows[0]?.avg) {
        await db.update(stores).set({ ratingAvg: storeAvgRows[0].avg }).where(eq(stores.id, order.storeId));
      }
    }

    if (order.driverId) {
      const drvAvgRows = await db
        .select({ avg: sql<string>`round(avg(courier_rating), 2)::text` })
        .from(reviews)
        .where(eq(reviews.driverId, order.driverId));
      if (drvAvgRows[0]?.avg) {
        await db.update(drivers).set({ ratingAvg: drvAvgRows[0].avg }).where(eq(drivers.id, order.driverId));
      }
    }

    res.status(201).json({ review: created });
  });

  // ---------------------------------------------------------------------------
  // 5. NOTIFICATIONS & SUPPORT (Shared Authenticated)
  // ---------------------------------------------------------------------------
  router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
    const categoryFilter = String(req.query.category || '').trim().toUpperCase();
    const limitParam = Math.max(10, Math.min(100, Number(req.query.limit) || 60));

    const whereConditions = [eq(notifications.userId, req.authUser!.id)];
    if (categoryFilter && categoryFilter !== 'ALL') {
      whereConditions.push(eq(notifications.category, categoryFilter as NotificationCategory));
    }

    const [list, unreadRow] = await Promise.all([
      db
        .select()
        .from(notifications)
        .where(and(...whereConditions))
        .orderBy(desc(notifications.createdAt))
        .limit(limitParam),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(eq(notifications.userId, req.authUser!.id), eq(notifications.isRead, false))),
    ]);

    const orderNumRegex = /(?:WS|MW)-[A-Z0-9-]+/gi;
    const candidateNums = new Set<string>();
    const directOrderIds = new Set<number>();
    for (const n of list) {
      if (n.entityType === 'ORDER' && n.entityId) directOrderIds.add(n.entityId);
      const hay = `${n.titleEn} ${n.bodyEn} ${n.titleAr} ${n.bodyAr}`;
      const matches = hay.match(orderNumRegex);
      if (matches) {
        for (const m of matches) candidateNums.add(m.toUpperCase());
      }
    }

    const orderByNum = new Map<string, { orderId: number; orderNumber: string; callParticipants: ResolvedCallParticipant[] }>();
    const orderById = new Map<number, { orderId: number; orderNumber: string; callParticipants: ResolvedCallParticipant[] }>();

    if (candidateNums.size > 0 || directOrderIds.size > 0) {
      const matchedOrders =
        candidateNums.size > 0 && directOrderIds.size > 0
          ? await db
              .select()
              .from(orders)
              .where(sql`${inArray(orders.orderNumber, Array.from(candidateNums))} OR ${inArray(orders.id, Array.from(directOrderIds))}`)
          : candidateNums.size > 0
            ? await db.select().from(orders).where(inArray(orders.orderNumber, Array.from(candidateNums)))
            : await db.select().from(orders).where(inArray(orders.id, Array.from(directOrderIds)));

      if (matchedOrders.length > 0) {
        const custIds = Array.from(new Set(matchedOrders.map((o) => o.customerId).filter((id): id is number => Boolean(id))));
        const drvIds = Array.from(new Set(matchedOrders.map((o) => o.driverId).filter((id): id is number => Boolean(id))));
        const merchIds = Array.from(new Set(matchedOrders.map((o) => o.merchantId).filter((id): id is number => Boolean(id))));
        const strIds = Array.from(new Set(matchedOrders.map((o) => o.storeId).filter((id): id is number => Boolean(id))));

        const [custRows, drvRows, merchRows, staffRows] = await Promise.all([
          custIds.length > 0 ? db.select().from(customers).where(inArray(customers.id, custIds)) : Promise.resolve([]),
          drvIds.length > 0 ? db.select().from(drivers).where(inArray(drivers.id, drvIds)) : Promise.resolve([]),
          merchIds.length > 0 ? db.select().from(merchants).where(inArray(merchants.id, merchIds)) : Promise.resolve([]),
          strIds.length > 0
            ? db
                .select()
                .from(storeStaff)
                .where(and(inArray(storeStaff.storeId, strIds), eq(storeStaff.isActive, true)))
            : Promise.resolve([]),
        ]);

        const participantUserIds: number[] = Array.from(
          new Set(
            [
              ...custRows.map((c) => c.userId),
              ...drvRows.map((d) => d.userId),
              ...merchRows.map((m) => m.ownerUserId),
              ...staffRows.map((s) => s.userId),
            ].filter((id): id is number => typeof id === 'number' && id > 0),
          ),
        );
        const participantUsers =
          participantUserIds.length > 0
            ? await db.select({ id: users.id, fullName: users.fullName, isActive: users.isActive }).from(users).where(inArray(users.id, participantUserIds))
            : [];

        const custMap = new Map(custRows.map((c) => [c.id, c]));
        const drvMap = new Map(drvRows.map((d) => [d.id, d]));
        const merchMap = new Map(merchRows.map((m) => [m.id, m]));
        const userMap = new Map(participantUsers.map((u) => [u.id, u]));
        const staffByStore = new Map<number, number[]>();
        for (const s of staffRows) {
          const arr = staffByStore.get(s.storeId) ?? [];
          arr.push(s.userId);
          staffByStore.set(s.storeId, arr);
        }

        const callerRole = req.authUser!.roleCode;
        const callerId = req.authUser!.id;
        for (const ord of matchedOrders) {
          const cust = ord.customerId ? custMap.get(ord.customerId) : undefined;
          const drv = ord.driverId ? drvMap.get(ord.driverId) : undefined;
          const merch = ord.merchantId ? merchMap.get(ord.merchantId) : undefined;
          const storeStaffIds = ord.storeId ? staffByStore.get(ord.storeId) ?? [] : [];

          let allowed = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';
          if (!allowed && callerRole === 'CUSTOMER') allowed = Boolean(cust && cust.userId === callerId);
          else if (!allowed && callerRole === 'DRIVER') allowed = Boolean(drv && drv.userId === callerId);
          else if (!allowed && (callerRole === 'MERCHANT' || callerRole === 'MERCHANT_STAFF')) {
            allowed = Boolean((merch && merch.ownerUserId === callerId) || storeStaffIds.includes(callerId));
          }
          if (!allowed) continue;

          const callParticipants: ResolvedCallParticipant[] = [];
          const seenUids = new Set<number>();
          const pushParticipant = (
            uid: number | null | undefined,
            roleCode: string,
            fallbackName: string,
            labelAr: string,
            labelEn: string,
          ) => {
            if (!uid || uid === callerId || seenUids.has(uid)) return;
            const uRow = userMap.get(uid);
            if (uRow && !uRow.isActive) return;
            seenUids.add(uid);
            callParticipants.push({
              userId: uid,
              roleCode,
              name: uRow?.fullName || fallbackName,
              labelAr,
              labelEn,
              online: wsHub.isUserConnected(uid),
            });
          };
          if (cust) pushParticipant(cust.userId, 'CUSTOMER', 'العميل', 'العميل', 'Customer');
          if (drv) pushParticipant(drv.userId, 'DRIVER', 'المندوب', 'المندوب', 'Courier');
          if (merch?.ownerUserId) pushParticipant(merch.ownerUserId, 'MERCHANT', merch.nameAr || merch.nameEn || 'المتجر', 'المتجر', 'Store');
          for (const stUid of storeStaffIds) pushParticipant(stUid, 'MERCHANT_STAFF', merch?.nameAr || 'طاقم المتجر', 'طاقم المتجر', 'Store Staff');

          const info = { orderId: ord.id, orderNumber: ord.orderNumber, callParticipants };
          orderByNum.set(ord.orderNumber.toUpperCase(), info);
          orderById.set(ord.id, info);
        }
      }
    }

    const enriched = list.map((n) => {
      const hay = `${n.titleEn} ${n.bodyEn} ${n.titleAr} ${n.bodyAr}`;
      const match = hay.match(orderNumRegex)?.[0]?.toUpperCase();
      const linked = (n.entityType === 'ORDER' && n.entityId ? orderById.get(n.entityId) : undefined) ?? (match ? orderByNum.get(match) : undefined);
      return {
        ...n,
        orderId: linked?.orderId ?? (n.entityType === 'ORDER' ? n.entityId : null),
        orderNumber: linked?.orderNumber ?? null,
        callParticipants: linked?.callParticipants ?? [],
      };
    });

    res.json({ notifications: enriched, unreadCount: unreadRow[0]?.cnt ?? 0 });
  });

  router.get('/notifications/preferences', requireAuth, async (req: AuthRequest, res) => {
    const preferences = await getUserNotificationPreferences(req.authUser!.id);
    res.json({ preferences });
  });

  router.put('/notifications/preferences', requireAuth, async (req: AuthRequest, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const patch: Record<string, boolean> = {};
    for (const k of [
      'ordersEnabled',
      'delaysEnabled',
      'chatEnabled',
      'promotionsEnabled',
      'walletEnabled',
      'supportEnabled',
      'systemAlertsEnabled',
      'soundEnabled',
      'pushEnabled',
    ]) {
      if (typeof body[k] === 'boolean') patch[k] = body[k] as boolean;
    }
    const preferences = await upsertUserNotificationPreferences(req.authUser!.id, patch);
    res.json({ preferences });
  });

  router.get('/admin/notifications/health', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
    const stats = await getNotificationsHealthStats();
    res.json(stats);
  });

  router.post('/admin/notifications/broadcast', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const body = (req.body || {}) as {
      titleAr?: string;
      titleEn?: string;
      bodyAr?: string;
      bodyEn?: string;
      eventType?: string;
      roleFilter?: string;
    };
    const titleAr = String(body.titleAr || '').trim();
    const bodyAr = String(body.bodyAr || '').trim();
    if (!titleAr || !bodyAr) {
      res.status(400).json({ error: 'titleAr and bodyAr are required', errorAr: 'العنوان والمحتوى مطلوبان' });
      return;
    }
    const eventType: NotificationEventType =
      body.eventType === 'PROMO_OFFER_ANNOUNCED' ? 'PROMO_OFFER_ANNOUNCED' : 'SYSTEM_BROADCAST';

    const userRows = await db
      .select({ userId: users.id, roleCode: roles.code })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.isActive, true));

    const roleFilter = String(body.roleFilter || 'ALL').trim().toUpperCase();
    const recipients = userRows
      .filter((u) => roleFilter === 'ALL' || u.roleCode === roleFilter)
      .map((u) => ({ userId: u.userId, roleCode: u.roleCode }));

    const result = await dispatchDomainNotification({
      eventType,
      recipients,
      titleAr,
      titleEn: String(body.titleEn || titleAr).trim(),
      bodyAr,
      bodyEn: String(body.bodyEn || bodyAr).trim(),
      entityType: eventType === 'PROMO_OFFER_ANNOUNCED' ? 'PROMOTION' : 'SYSTEM',
      targetRoute: eventType === 'PROMO_OFFER_ANNOUNCED' ? '/offers' : '/notifications',
      idempotencyKey: `BROADCAST:${Date.now()}`,
      actorRole: req.authUser!.roleCode,
    });

    res.status(201).json({ ok: true, result });
  });

  router.post('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid notification ID' });
      return;
    }
    const updated = await markNotificationReadSynced(req.authUser!.id, id);
    if (!updated) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/notifications/:id/reply', requireAuth, async (req: AuthRequest, res) => {
    const id = parsePositiveId(req.params.id);
    const message = String((req.body as { message?: string })?.message || '').trim();
    if (!id || !message) {
      res.status(400).json({ error: 'Notification ID and non-empty reply message are required' });
      return;
    }
    const [notif] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.authUser!.id)))
      .limit(1);
    if (!notif) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }

    await markNotificationReadSynced(req.authUser!.id, id);

    const hay = `${notif.titleEn} ${notif.bodyEn} ${notif.titleAr} ${notif.bodyAr}`;
    const orderNum = hay.match(/(?:WS|MW)-[A-Z0-9-]+/i)?.[0]?.toUpperCase();
    const orderMatch = notif.entityType === 'ORDER' && notif.entityId
      ? (await db.select().from(orders).where(eq(orders.id, notif.entityId)).limit(1))[0]
      : orderNum
        ? (await db.select().from(orders).where(eq(orders.orderNumber, orderNum)).limit(1))[0]
        : undefined;

    if (orderMatch && (await canUserAccessOrder(req.authUser!, orderMatch))) {
      const [createdMsg] = await db
        .insert(orderMessages)
        .values({
          orderId: orderMatch.id,
          senderUserId: req.authUser!.id,
          senderName: req.authUser!.fullName,
          senderRole: req.authUser!.roleCode,
          message: message.slice(0, 1000),
        })
        .returning();

      const parties = await resolveOrderPartyRecipients(orderMatch);
      const chatRecipients = [
        ...(parties.customer && parties.customer.userId !== req.authUser!.id ? [parties.customer] : []),
        ...(parties.driver && parties.driver.userId !== req.authUser!.id ? [parties.driver] : []),
        ...parties.merchantStaff.filter((m) => m.userId !== req.authUser!.id),
      ];

      if (chatRecipients.length > 0) {
        await dispatchDomainNotification({
          eventType: 'CHAT_ORDER_MESSAGE',
          recipients: chatRecipients,
          titleAr: `رد جديد على الطلب ${orderMatch.orderNumber}`,
          titleEn: `New reply on order ${orderMatch.orderNumber}`,
          bodyAr: `${req.authUser!.fullName}: ${message.slice(0, 180)}`,
          bodyEn: `${req.authUser!.fullName}: ${message.slice(0, 180)}`,
          entityType: 'ORDER',
          entityId: orderMatch.id,
          targetRoute: `/orders/${orderMatch.id}`,
          idempotencyKey: `NOTIF_CHAT_REPLY:${createdMsg.id}`,
          actorRole: req.authUser!.roleCode,
        });
      }

      wsHub.broadcast(
        'order:message_created',
        { orderId: orderMatch.id, orderNumber: orderMatch.orderNumber, message: createdMsg },
        { storeId: orderMatch.storeId, driverId: orderMatch.driverId, userIds: chatRecipients.map((r) => r.userId) },
      );

      res.status(201).json({ ok: true, mode: 'order_message', orderId: orderMatch.id, orderNumber: orderMatch.orderNumber, message: createdMsg });
      return;
    }

    const [ticket] = await db
      .insert(supportTickets)
      .values({
        userId: req.authUser!.id,
        contactName: req.authUser!.fullName,
        contactEmail: req.authUser!.email,
        subject: `رد على: ${notif.titleAr}`.slice(0, 180),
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
        titleAr: `رد دعم جديد #${ticket.id}`,
        titleEn: `New Support Reply #${ticket.id}`,
        bodyAr: `${req.authUser!.fullName}: ${message.slice(0, 140)}`,
        bodyEn: `${req.authUser!.fullName}: ${message.slice(0, 140)}`,
        entityType: 'SUPPORT',
        entityId: ticket.id,
        targetRoute: '/support',
        idempotencyKey: `TICKET_REPLY_CREATED:${ticket.id}`,
        actorRole: req.authUser!.roleCode,
      }).catch(() => {});
    }

    res.status(201).json({ ok: true, mode: 'support_ticket', ticket });
  });

  router.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    const updatedCount = await markAllNotificationsReadSynced(req.authUser!.id);
    res.json({ ok: true, updatedCount });
  });

  router.get('/support/tickets', requireAuth, async (req: AuthRequest, res) => {
    const list = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.userId, req.authUser!.id))
      .orderBy(desc(supportTickets.createdAt));
    res.json({ tickets: list });
  });

  const ALLOWED_TICKET_CATEGORIES = new Set([
    'GENERAL',
    'DELAY',
    'MISSING_ITEM',
    'REFUND',
    'ADDRESS',
    'ORDER_ISSUE',
    'FLEET',
    'WALLET',
  ]);

  router.post('/support/tickets', requireAuth, async (req: AuthRequest, res) => {
    const authUser = req.authUser!;
    const body = (req.body || {}) as {
      subject?: unknown;
      message?: unknown;
      orderId?: unknown;
      priority?: unknown;
      category?: unknown;
      photoUrl?: unknown;
    };
    const subject = String(body.subject ?? '').trim();
    const rawMessage = String(body.message ?? '').trim();
    if (!subject || !rawMessage) {
      res.status(400).json({ error: 'Subject and message are required', errorAr: 'عنوان التذكرة وتفاصيل المشكلة مطلوبان' });
      return;
    }
    if (subject.length > 160 || rawMessage.length > 3000) {
      res.status(400).json({
        error: 'Subject (max 160 chars) or message (max 3000 chars) is too long',
        errorAr: 'عنوان التذكرة (حد أقصى 160 حرفاً) أو الوصف (حد أقصى 3000 حرف) أطول من المسموح',
      });
      return;
    }

    const rawPhotoUrl = typeof body.photoUrl === 'string' ? body.photoUrl.trim() : '';
    const safePhotoUrl =
      rawPhotoUrl &&
      !rawPhotoUrl.includes('..') &&
      (rawPhotoUrl.startsWith('/api/uploads/') || /^https?:\/\/.+/.test(rawPhotoUrl))
        ? rawPhotoUrl.slice(0, 600)
        : '';
    const message = safePhotoUrl ? `${rawMessage}\n[صورة مرفقة]: ${safePhotoUrl}` : rawMessage;

    let linkedOrderId: number | null = null;
    if (body.orderId !== undefined && body.orderId !== null && body.orderId !== '') {
      const parsedOrderId = Number(body.orderId);
      if (!Number.isInteger(parsedOrderId) || parsedOrderId <= 0) {
        res.status(400).json({ error: 'Invalid orderId', errorAr: 'رقم الطلب غير صالح' });
        return;
      }
      const [ord] = await db.select().from(orders).where(eq(orders.id, parsedOrderId)).limit(1);
      if (!ord) {
        res.status(404).json({ error: 'Order not found', errorAr: 'الطلب المرتبط غير موجود' });
        return;
      }
      const allowed = await canUserAccessOrder(authUser, ord);
      if (!allowed) {
        res.status(403).json({
          error: 'Forbidden: You cannot link a ticket to another user order',
          errorAr: 'لا يمكن ربط التذكرة بطلب لا يخص حسابك',
        });
        return;
      }
      linkedOrderId = ord.id;
    }

    const rawCategory = String(body.category ?? 'GENERAL').trim().toUpperCase();
    const category = ALLOWED_TICKET_CATEGORIES.has(rawCategory) ? rawCategory : 'GENERAL';

    const [ticket] = await db
      .insert(supportTickets)
      .values({
        userId: authUser.id,
        contactName: authUser.fullName,
        contactEmail: authUser.email,
        orderId: linkedOrderId,
        category,
        subject,
        message,
        priority: body.priority === 'HIGH' ? 'HIGH' : 'NORMAL',
        status: 'OPEN',
      })
      .returning();

    const admins = await resolveAdminRecipients();
    if (admins.length > 0) {
      await dispatchDomainNotification({
        eventType: 'SUPPORT_TICKET_CREATED',
        recipients: admins,
        titleAr: `تذكرة دعم فني جديدة #${ticket.id}`,
        titleEn: `New Support Ticket #${ticket.id}`,
        bodyAr: `${authUser.fullName}: ${subject}`,
        bodyEn: `${authUser.fullName}: ${subject}`,
        entityType: 'SUPPORT',
        entityId: ticket.id,
        targetRoute: '/support',
        idempotencyKey: `SUPPORT_TICKET:${ticket.id}`,
        actorRole: authUser.roleCode,
      }).catch(() => {});
    }
    wsHub.broadcast(
      'ticket:created',
      { ticketId: ticket.id, orderId: linkedOrderId, category, subject, photoUrl: safePhotoUrl || null },
      {},
    );
    res.status(201).json({ ticket: { ...ticket, photoUrl: safePhotoUrl || null } });
  });

  // ---------------------------------------------------------------------------
  // 6. MERCHANT PORTAL ROUTES (Strict Tenant Isolation)
  // ---------------------------------------------------------------------------
  router.get(
    '/merchant/my-store',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const requestedStoreId = req.query.storeId ? Number(req.query.storeId) : null;
      const scope = await resolveMerchantScope(req.authUser!, requestedStoreId);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden: Store belongs to another merchant', errorAr: 'محظور: هذا المتجر لا يتبع حسابك' });
        return;
      }

      if (!scope.store || !scope.merchant) {
        res.json({ merchant: scope.merchant, store: null, stores: [], categories: [], products: [], coupons: [], staff: [], stats: null });
        return;
      }

      const [storeCategories, storeProducts, storeCoupons, staffRows, storeOrders] = await Promise.all([
        db.select().from(categories).where(eq(categories.storeId, scope.store.id)).orderBy(categories.sortOrder, categories.id),
        db.select().from(products).where(eq(products.storeId, scope.store.id)).orderBy(products.id),
        db.select().from(coupons).where(eq(coupons.storeId, scope.store.id)).orderBy(desc(coupons.id)),
        db
          .select({
            staff: storeStaff,
            fullName: users.fullName,
            email: users.email,
          })
          .from(storeStaff)
          .innerJoin(users, eq(storeStaff.userId, users.id))
          .where(eq(storeStaff.storeId, scope.store.id)),
        db.select().from(orders).where(eq(orders.storeId, scope.store.id)),
      ]);

      const delivered = storeOrders.filter((o) => o.status === 'DELIVERED');
      const grossSales = delivered.reduce((s, o) => s + Number(o.subtotal), 0);
      const totalCommission = delivered.reduce((s, o) => s + Number(o.commissionAmount), 0);
      const netEarnings = delivered.reduce((s, o) => s + Number(o.merchantNetAmount), 0);

      res.json({
        merchant: scope.merchant,
        store: scope.store,
        stores: scope.stores,
        categories: storeCategories,
        products: storeProducts,
        coupons: storeCoupons,
        staff: staffRows.map((r) => ({ ...r.staff, fullName: r.fullName, email: r.email })),
        stats: {
          totalOrders: storeOrders.length,
          pendingOrders: storeOrders.filter((o) => o.status === 'PENDING').length,
          activeOrders: storeOrders.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status)).length,
          deliveredOrders: delivered.length,
          grossSales: Number(grossSales.toFixed(2)),
          totalCommission: Number(totalCommission.toFixed(2)),
          netEarnings: Number(netEarnings.toFixed(2)),
        },
      });
    },
  );

  router.post(
    '/merchant/stores',
    requireAuth,
    requireRole('MERCHANT', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const authUser = req.authUser!;
      const body = req.body as {
        nameAr?: string;
        nameEn?: string;
        type?: string;
        descriptionAr?: string;
        descriptionEn?: string;
        addressText?: string;
        city?: string;
        lat?: number;
        lng?: number;
        workingHours?: string;
        deliveryRadiusKm?: number;
        deliveryFee?: number;
        minOrderAmount?: number;
        prepTimeMins?: number;
        zoneId?: number;
        imageUrl?: string;
      };

      if (!body.nameAr?.trim() || !body.addressText?.trim()) {
        res.status(400).json({ error: 'Store Arabic name and address are required', errorAr: 'اسم المتجر والعنوان مطلوبان' });
        return;
      }

      const [existingMerchant] = await db
        .select()
        .from(merchants)
        .where(eq(merchants.ownerUserId, authUser.id))
        .limit(1);

      if (
        existingMerchant &&
        authUser.roleCode !== 'ADMIN' &&
        authUser.roleCode !== 'SUPER_ADMIN' &&
        existingMerchant.verificationStatus !== 'APPROVED'
      ) {
        const existingOwnedStores = await db
          .select({ id: stores.id, nameAr: stores.nameAr })
          .from(stores)
          .where(eq(stores.merchantId, existingMerchant.id))
          .limit(1);
        if (existingOwnedStores.length > 0) {
          res.status(409).json({
            errorCode: 'STORE_ALREADY_EXISTS_PENDING',
            error: 'Your merchant account already has a store awaiting verification. Do not create a duplicate store.',
            errorAr: 'يوجد متجر مسجل بالفعل على حسابك بانتظار الاعتماد؛ لا يمكن إنشاء متجر مكرر قبل اعتماد المتجر الحالي.',
            existingStoreId: existingOwnedStores[0].id,
          });
          return;
        }
      }

      const sNameAr = body.nameAr.trim();
      const sNameEn = (body.nameEn || sNameAr).trim();
      const sType = ['restaurant', 'grocery', 'pharmacy', 'retail'].includes(String(body.type))
        ? String(body.type)
        : 'restaurant';
      const slug = slugify(sNameEn);
      const [defaultZone] = await db.select().from(deliveryZones).limit(1);
      const defaults = await getPlatformDeliveryDefaults();
      const sCity = String(body.city || defaults.defaultCity).trim();

      const existingStores = await db
        .select({ nameAr: stores.nameAr, nameEn: stores.nameEn, city: stores.city })
        .from(stores);
      if (isDuplicateStoreNameInCity(sNameAr, sNameEn, sCity, existingStores)) {
        res.status(409).json({
          error: 'A store with this name already exists in this city',
          errorAr: 'يوجد متجر مسجل بنفس الاسم في هذه المدينة مسبقاً',
        });
        return;
      }

      const result = await db.transaction(async (tx) => {
        let merchant = existingMerchant;
        if (!merchant) {
          [merchant] = await tx
            .insert(merchants)
            .values({
              ownerUserId: authUser.id,
              nameAr: sNameAr,
              nameEn: sNameEn,
              businessNameAr: sNameAr,
              businessNameEn: sNameEn,
              slug,
              type: sType,
              descriptionAr: String(body.descriptionAr || '').trim(),
              descriptionEn: String(body.descriptionEn || '').trim(),
              imageUrl: String(body.imageUrl || ''),
              verificationStatus: 'PENDING',
              commissionRateBps: defaults.defaultCommissionBps,
              isOpen: true,
            })
            .returning();
        }

        const [createdStore] = await tx
          .insert(stores)
          .values({
            merchantId: merchant.id,
            zoneId: body.zoneId ?? defaultZone?.id ?? null,
            nameAr: sNameAr,
            nameEn: sNameEn,
            slug,
            type: sType,
            descriptionAr: String(body.descriptionAr || '').trim(),
            descriptionEn: String(body.descriptionEn || '').trim(),
            imageUrl: String(body.imageUrl || ''),
            addressText: body.addressText!.trim(),
            country: defaults.countryNameAr,
            city: String(body.city || defaults.defaultCity).trim(),
            currencyCode: defaults.currencyCode,
            lat:
              Number.isFinite(Number(body.lat)) && Number(body.lat) >= -90 && Number(body.lat) <= 90
                ? Number(Number(body.lat).toFixed(6))
                : defaults.defaultLat,
            lng:
              Number.isFinite(Number(body.lng)) && Number(body.lng) >= -180 && Number(body.lng) <= 180
                ? Number(Number(body.lng).toFixed(6))
                : defaults.defaultLng,
            workingHours: String(body.workingHours || '08:00 - 23:59').trim(),
            deliveryRadiusKm: Number(body.deliveryRadiusKm) || 18,
            deliveryFee: (Number(body.deliveryFee) || defaults.baseDeliveryFee).toFixed(2),
            minOrderAmount: (Number(body.minOrderAmount) || (defaults.currencyCode === 'YER' ? 1500 : 15)).toFixed(2),
            prepTimeMins: Number(body.prepTimeMins) || 20,
            isOpen: true,
          })
          .returning();

        return { merchant, store: createdStore };
      });

      if (result.merchant.verificationStatus === 'APPROVED') {
        wsHub.broadcast(
          'catalog:updated',
          {
            merchantId: result.merchant.id,
            storeId: result.store.id,
            status: 'APPROVED',
            storeNameAr: result.store.nameAr,
            storeNameEn: result.store.nameEn,
          },
          { publicEvent: true },
        );
      } else {
        const adminRecipients = await resolveAdminRecipients().catch(() => []);
        if (adminRecipients.length > 0) {
          await dispatchDomainNotification({
            eventType: 'MERCHANT_VERIFICATION_STATUS',
            recipients: adminRecipients,
            titleAr: `فرع/متجر بانتظار الاعتماد: ${result.store.nameAr}`,
            titleEn: `Store Pending Verification: ${result.store.nameEn}`,
            bodyAr: `أضاف التاجر فرعاً جديداً (${result.store.nameAr}) بانتظار الاعتماد.`,
            bodyEn: `Merchant submitted store ${result.store.nameEn} for verification.`,
            entityType: 'KYC',
            entityId: result.merchant.id,
            targetRoute: '/merchants',
            idempotencyKey: `MERCH_STORE_REG:${result.store.id}:${Date.now()}`,
            actorRole: authUser.roleCode,
          }).catch(() => {});
        }
        wsHub.broadcast('kyc:updated', { entityType: 'MERCHANT', entityId: result.merchant.id, status: result.merchant.verificationStatus }, {});
      }
      res.status(201).json(result);
    },
  );

  router.patch(
    '/merchant/store',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const body = req.body as {
        storeId?: number;
        nameAr?: string;
        nameEn?: string;
        descriptionAr?: string;
        descriptionEn?: string;
        addressText?: string;
        city?: string;
        district?: string;
        lat?: number;
        lng?: number;
        workingHours?: string;
        holidayDatesJson?: string[];
        isTemporarilyClosed?: boolean;
        closureReason?: string;
        acceptedPaymentMethodsJson?: string[];
        imageUrl?: string;
        logoUrl?: string;
        deliveryRadiusKm?: number;
        deliveryFee?: number;
        minOrderAmount?: number;
        prepTimeMins?: number;
        isOpen?: boolean;
        zoneId?: number;
      };

      const scope = await resolveMerchantScope(req.authUser!, body.storeId ?? null);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden: Store belongs to another merchant' });
        return;
      }
      if (!scope.store) {
        res.status(404).json({ error: 'Store not found' });
        return;
      }

      const updates: Partial<typeof stores.$inferInsert> = {};
      if (body.nameAr?.trim()) updates.nameAr = body.nameAr.trim();
      if (body.nameEn?.trim()) updates.nameEn = body.nameEn.trim();
      if (typeof body.descriptionAr === 'string') updates.descriptionAr = body.descriptionAr.trim();
      if (typeof body.descriptionEn === 'string') updates.descriptionEn = body.descriptionEn.trim();
      if (body.addressText?.trim()) updates.addressText = body.addressText.trim();
      if (body.city?.trim()) updates.city = body.city.trim();
      if (typeof body.district === 'string') updates.district = body.district.trim();
      if (Number.isFinite(Number(body.lat)) && Number(body.lat) >= -90 && Number(body.lat) <= 90) {
        updates.lat = Number(Number(body.lat).toFixed(6));
      }
      if (Number.isFinite(Number(body.lng)) && Number(body.lng) >= -180 && Number(body.lng) <= 180) {
        updates.lng = Number(Number(body.lng).toFixed(6));
      }
      if (body.workingHours?.trim()) updates.workingHours = body.workingHours.trim();
      if (Array.isArray(body.holidayDatesJson)) updates.holidayDatesJson = body.holidayDatesJson.map(String);
      if (typeof body.isTemporarilyClosed === 'boolean') updates.isTemporarilyClosed = body.isTemporarilyClosed;
      if (typeof body.closureReason === 'string') updates.closureReason = body.closureReason.trim();
      if (Array.isArray(body.acceptedPaymentMethodsJson)) updates.acceptedPaymentMethodsJson = body.acceptedPaymentMethodsJson.map(String);
      if (typeof body.imageUrl === 'string') updates.imageUrl = body.imageUrl.trim();
      if (typeof body.logoUrl === 'string') updates.logoUrl = body.logoUrl.trim();
      if (Number.isFinite(Number(body.deliveryRadiusKm))) updates.deliveryRadiusKm = Number(body.deliveryRadiusKm);
      if (Number.isFinite(Number(body.deliveryFee))) updates.deliveryFee = Number(body.deliveryFee).toFixed(2);
      if (Number.isFinite(Number(body.minOrderAmount))) updates.minOrderAmount = Number(body.minOrderAmount).toFixed(2);
      if (Number.isFinite(Number(body.prepTimeMins))) updates.prepTimeMins = Math.max(5, Math.round(Number(body.prepTimeMins)));
      if (typeof body.isOpen === 'boolean') updates.isOpen = body.isOpen;
      if (body.zoneId) updates.zoneId = Number(body.zoneId);

      const [updated] = await db
        .update(stores)
        .set(updates)
        .where(eq(stores.id, scope.store.id))
        .returning();

      await db.insert(staffActivityLogs).values({
        storeId: scope.store.id,
        userId: req.authUser!.id,
        action: 'STORE_SETTINGS_UPDATED',
        detailsJson: updates as Record<string, unknown>,
      });

      if (typeof body.isOpen === 'boolean' || typeof body.isTemporarilyClosed === 'boolean') {
        const [storeStaffRecipients, adminRecipients] = await Promise.all([
          resolveStoreRecipients(updated.id),
          resolveAdminRecipients(),
        ]);
        const isClosed = !updated.isOpen || updated.isTemporarilyClosed;
        await dispatchDomainNotification({
          eventType: 'STORE_AVAILABILITY_ALERT',
          recipients: [...storeStaffRecipients, ...adminRecipients],
          titleAr: isClosed ? `إغلاق مؤقت للمتجر: ${updated.nameAr}` : `عودة فتح المتجر: ${updated.nameAr}`,
          titleEn: isClosed ? `Store Closed: ${updated.nameEn}` : `Store Opened: ${updated.nameEn}`,
          bodyAr: isClosed
            ? `أصبح المتجر ${updated.nameAr} غير متاح للطلبات حالياً.${updated.closureReason ? ` (${updated.closureReason})` : ''}`
            : `أصبح المتجر ${updated.nameAr} متاحاً لاستقبال الطلبات.`,
          bodyEn: isClosed ? `Store ${updated.nameEn} is currently closed for orders.` : `Store ${updated.nameEn} is now open for orders.`,
          entityType: 'STORE',
          entityId: updated.id,
          targetRoute: '/merchant/store',
          idempotencyKey: `STORE_AVAIL:${updated.id}:${isClosed ? 'CLOSED' : 'OPEN'}:${Math.floor(Date.now() / 60_000)}`,
          actorRole: req.authUser!.roleCode,
        }).catch(() => {});
      }

      wsHub.broadcast('catalog:updated', { storeId: updated.id, storeSlug: updated.slug }, { publicEvent: true });
      res.json({ store: updated });
    },
  );

  router.post(
    '/merchant/categories',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const body = req.body as { storeId?: number; nameAr?: string; nameEn?: string; sortOrder?: number };
      const scope = await resolveMerchantScope(req.authUser!, body.storeId ?? null);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (!scope.store || !body.nameAr?.trim()) {
        res.status(400).json({ error: 'Valid store and category name required' });
        return;
      }
      const existingCats = await db
        .select({ id: categories.id, nameAr: categories.nameAr, nameEn: categories.nameEn })
        .from(categories)
        .where(eq(categories.storeId, scope.store.id));
      const trimmedNameAr = body.nameAr.trim();
      if (existingCats.some((c) => c.nameAr.trim().toLowerCase() === trimmedNameAr.toLowerCase())) {
        res.status(409).json({
          errorCode: 'CATEGORY_ALREADY_EXISTS',
          error: 'A category with this name already exists in your store',
          errorAr: 'يوجد تصنيف بهذا الاسم بالفعل في متجرك',
        });
        return;
      }
      const [created] = await db
        .insert(categories)
        .values({
          merchantId: scope.store.merchantId,
          storeId: scope.store.id,
          nameAr: trimmedNameAr,
          nameEn: (body.nameEn || trimmedNameAr).trim(),
          slug: slugify(body.nameEn || trimmedNameAr),
          sortOrder: Number(body.sortOrder) || 0,
        })
        .returning();
      if (scope.merchant?.verificationStatus === 'APPROVED') {
        wsHub.broadcast('catalog:updated', { storeId: scope.store.id, storeSlug: scope.store.slug }, { publicEvent: true });
      }
      res.status(201).json({ category: created });
    },
  );

  router.patch(
    '/merchant/categories/:id',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const categoryId = parsePositiveId(req.params.id);
      if (!categoryId) {
        res.status(400).json({ error: 'Invalid category ID', errorAr: 'معرّف التصنيف غير صالح' });
        return;
      }
      const [existing] = await db.select().from(categories).where(eq(categories.id, categoryId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Category not found', errorAr: 'التصنيف غير موجود' });
        return;
      }
      const scope = await resolveMerchantScope(req.authUser!, existing.storeId);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden', errorAr: 'محظور: هذا التصنيف يتبع متجراً آخر' });
        return;
      }
      const body = req.body as { nameAr?: string; nameEn?: string; sortOrder?: number; isActive?: boolean };
      const updates: Partial<typeof categories.$inferInsert> = {};
      if (typeof body.nameAr === 'string' && body.nameAr.trim()) updates.nameAr = body.nameAr.trim();
      if (typeof body.nameEn === 'string' && body.nameEn.trim()) updates.nameEn = body.nameEn.trim();
      if (body.sortOrder !== undefined && Number.isFinite(Number(body.sortOrder))) {
        updates.sortOrder = Math.max(0, Math.round(Number(body.sortOrder)));
      }
      if (typeof body.isActive === 'boolean') updates.isActive = body.isActive;
      if (Object.keys(updates).length === 0) {
        res.status(400).json({ error: 'No valid category updates provided', errorAr: 'لم يتم إرسال أي تعديل صالح' });
        return;
      }
      const [updated] = await db.update(categories).set(updates).where(eq(categories.id, categoryId)).returning();
      if (scope.merchant?.verificationStatus === 'APPROVED') {
        wsHub.broadcast(
          'catalog:updated',
          { storeId: updated.storeId, storeSlug: scope.store?.slug, categoryId: updated.id },
          { publicEvent: true },
        );
      }
      res.json({ category: updated });
    },
  );

  router.delete(
    '/merchant/categories/:id',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const categoryId = parsePositiveId(req.params.id);
      if (!categoryId) {
        res.status(400).json({ error: 'Invalid category ID', errorAr: 'معرّف التصنيف غير صالح' });
        return;
      }
      const [existing] = await db.select().from(categories).where(eq(categories.id, categoryId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Category not found', errorAr: 'التصنيف غير موجود' });
        return;
      }
      const scope = await resolveMerchantScope(req.authUser!, existing.storeId);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden', errorAr: 'محظور: هذا التصنيف يتبع متجراً آخر' });
        return;
      }
      const [linked] = await db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(products)
        .where(eq(products.categoryId, categoryId));
      if ((linked?.cnt ?? 0) > 0) {
        res.status(409).json({
          errorCode: 'CATEGORY_HAS_PRODUCTS',
          error: 'Cannot delete a category that still contains products; move products or deactivate the category instead.',
          errorAr: 'لا يمكن حذف تصنيف يحتوي على منتجات؛ انقل المنتجات أو أوقف تفعيل التصنيف بدلاً من الحذف.',
        });
        return;
      }
      await db.delete(categories).where(eq(categories.id, categoryId));
      if (scope.merchant?.verificationStatus === 'APPROVED') {
        wsHub.broadcast(
          'catalog:updated',
          { storeId: existing.storeId, storeSlug: scope.store?.slug, categoryId: existing.id, deleted: true },
          { publicEvent: true },
        );
      }
      res.json({ ok: true });
    },
  );

  router.post(
    '/merchant/products',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const body = req.body as {
        storeId?: number;
        categoryId?: number;
        nameAr?: string;
        nameEn?: string;
        descriptionAr?: string;
        descriptionEn?: string;
        ingredientsAr?: string;
        ingredientsEn?: string;
        allergens?: string;
        price?: number;
        compareAtPrice?: number | null;
        optionsJson?: Array<{ id: string; nameAr: string; nameEn: string; priceDelta: number; groupAr?: string; groupEn?: string; required?: boolean }>;
        availableFrom?: string;
        availableTo?: string;
        sortOrder?: number;
        stockQty?: number;
        imageUrl?: string;
        isAvailable?: boolean;
      };

      const scope = await resolveMerchantScope(req.authUser!, body.storeId ?? null);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden: Cannot add products to another store' });
        return;
      }
      if (!scope.store || !body.nameAr?.trim() || !(Number(body.price) > 0)) {
        res.status(400).json({ error: 'Store, product name, and positive price are required', errorAr: 'اسم المنتج والسعر الموجب مطلوبان' });
        return;
      }

      let targetCategoryId = body.categoryId ? Number(body.categoryId) : 0;
      if (targetCategoryId) {
        const [ownedCat] = await db
          .select({ id: categories.id })
          .from(categories)
          .where(and(eq(categories.id, targetCategoryId), eq(categories.storeId, scope.store.id)))
          .limit(1);
        if (!ownedCat) {
          targetCategoryId = 0;
        }
      }
      if (!targetCategoryId) {
        const [firstCat] = await db
          .select()
          .from(categories)
          .where(eq(categories.storeId, scope.store.id))
          .limit(1);
        if (firstCat) {
          targetCategoryId = firstCat.id;
        } else {
          const defaultCat = getDefaultCategoryNameByStoreType(scope.store.type);
          const [autoCat] = await db
            .insert(categories)
            .values({
              merchantId: scope.store.merchantId,
              storeId: scope.store.id,
              nameAr: defaultCat.nameAr,
              nameEn: defaultCat.nameEn,
              slug: slugify('main-menu'),
              sortOrder: 1,
            })
            .returning();
          targetCategoryId = autoCat.id;
        }
      }

      const [created] = await db
        .insert(products)
        .values({
          merchantId: scope.store.merchantId,
          storeId: scope.store.id,
          categoryId: targetCategoryId,
          nameAr: body.nameAr.trim(),
          nameEn: (body.nameEn || body.nameAr).trim(),
          descriptionAr: String(body.descriptionAr || '').trim(),
          descriptionEn: String(body.descriptionEn || '').trim(),
          ingredientsAr: String(body.ingredientsAr || '').trim(),
          ingredientsEn: String(body.ingredientsEn || '').trim(),
          allergens: String(body.allergens || '').trim(),
          price: Number(body.price).toFixed(2),
          compareAtPrice: Number(body.compareAtPrice) > 0 ? Number(body.compareAtPrice).toFixed(2) : null,
          optionsJson: Array.isArray(body.optionsJson) ? body.optionsJson : [],
          availableFrom: String(body.availableFrom || '').trim(),
          availableTo: String(body.availableTo || '').trim(),
          sortOrder: Number(body.sortOrder) || 0,
          stockQty: Math.max(0, Math.round(Number(body.stockQty ?? 50))),
          imageUrl: String(body.imageUrl || scope.store.imageUrl || getDefaultStoreTypeAsset(scope.store.type)),
          isAvailable: body.isAvailable !== false,
        })
        .returning();

      await db.insert(staffActivityLogs).values({
        storeId: scope.store.id,
        userId: req.authUser!.id,
        action: 'PRODUCT_CREATED',
        detailsJson: { productId: created.id, nameAr: created.nameAr },
      });

      await remediateStoreCatalogIntegrity({
        storeId: scope.store.id,
        actorUserId: req.authUser!.id,
        ipAddress: req.ip ?? '',
        reason: 'MERCHANT_PRODUCT_CREATED',
      }).catch(() => {});

      if (scope.merchant?.verificationStatus === 'APPROVED') {
        wsHub.broadcast(
          'catalog:updated',
          { storeId: scope.store.id, storeSlug: scope.store.slug, productId: created.id },
          { publicEvent: true },
        );
      }
      res.status(201).json({ product: created });
    },
  );

  router.patch(
    '/merchant/products/:id',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const productId = parsePositiveId(req.params.id);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }

      const [existing] = await db.select().from(products).where(eq(products.id, productId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      const scope = await resolveMerchantScope(req.authUser!, existing.storeId);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden: Product belongs to another merchant' });
        return;
      }

      const body = req.body as {
        categoryId?: number;
        nameAr?: string;
        nameEn?: string;
        descriptionAr?: string;
        descriptionEn?: string;
        ingredientsAr?: string;
        ingredientsEn?: string;
        allergens?: string;
        price?: number;
        compareAtPrice?: number | null;
        optionsJson?: Array<{ id: string; nameAr: string; nameEn: string; priceDelta: number; groupAr?: string; groupEn?: string; required?: boolean }>;
        imageUrl?: string;
        sortOrder?: number;
        stockQty?: number;
        isAvailable?: boolean;
      };

      const updates: Partial<typeof products.$inferInsert> = {};
      if (body.categoryId !== undefined && Number(body.categoryId) > 0 && existing.storeId != null) {
        const [ownedCat] = await db
          .select({ id: categories.id })
          .from(categories)
          .where(and(eq(categories.id, Number(body.categoryId)), eq(categories.storeId, existing.storeId)))
          .limit(1);
        if (ownedCat) updates.categoryId = ownedCat.id;
      }
      if (body.nameAr?.trim()) updates.nameAr = body.nameAr.trim();
      if (body.nameEn?.trim()) updates.nameEn = body.nameEn.trim();
      if (typeof body.descriptionAr === 'string') updates.descriptionAr = body.descriptionAr.trim();
      if (typeof body.descriptionEn === 'string') updates.descriptionEn = body.descriptionEn.trim();
      if (typeof body.ingredientsAr === 'string') updates.ingredientsAr = body.ingredientsAr.trim();
      if (typeof body.ingredientsEn === 'string') updates.ingredientsEn = body.ingredientsEn.trim();
      if (typeof body.allergens === 'string') updates.allergens = body.allergens.trim();
      if (body.price !== undefined) {
        const nextPrice = Number(body.price);
        if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
          res.status(400).json({ error: 'Price must be a positive number', errorAr: 'يجب أن يكون السعر رقماً موجباً أكبر من صفر' });
          return;
        }
        updates.price = nextPrice.toFixed(2);
      }
      if (body.compareAtPrice !== undefined) {
        updates.compareAtPrice = Number(body.compareAtPrice) > 0 ? Number(body.compareAtPrice).toFixed(2) : null;
      }
      if (Array.isArray(body.optionsJson)) updates.optionsJson = body.optionsJson;
      if (typeof body.imageUrl === 'string') updates.imageUrl = body.imageUrl.trim();
      if (Number.isFinite(Number(body.sortOrder))) updates.sortOrder = Number(body.sortOrder);
      if (Number.isFinite(Number(body.stockQty))) updates.stockQty = Math.max(0, Math.round(Number(body.stockQty)));
      if (typeof body.isAvailable === 'boolean') updates.isAvailable = body.isAvailable;

      const [updated] = await db.update(products).set(updates).where(eq(products.id, productId)).returning();
      if (updated.stockQty <= 0 || !updated.isAvailable) {
        const recipients = await resolveStoreRecipients(updated.storeId);
        if (recipients.length > 0) {
          await dispatchDomainNotification({
            eventType: 'STORE_PRODUCT_ALERT',
            recipients,
            titleAr: `تنبيه مخزون المنتج: ${updated.nameAr}`,
            titleEn: `Product Stock Alert: ${updated.nameEn}`,
            bodyAr: updated.stockQty <= 0 ? `نفد مخزون المنتج ${updated.nameAr} بالكامل.` : `تم تعطيل توفر المنتج ${updated.nameAr}.`,
            bodyEn: updated.stockQty <= 0 ? `${updated.nameEn} is out of stock.` : `${updated.nameEn} marked unavailable.`,
            entityType: 'PRODUCT',
            entityId: updated.id,
            targetRoute: '/merchant/catalog',
            idempotencyKey: `PROD_ALERT:${updated.id}:${updated.stockQty}:${updated.isAvailable}`,
            actorRole: req.authUser!.roleCode,
          }).catch(() => {});
        }
      }
      if (updated.storeId) {
        await remediateStoreCatalogIntegrity({
          storeId: updated.storeId,
          actorUserId: req.authUser!.id,
          ipAddress: req.ip ?? '',
          reason: 'MERCHANT_PRODUCT_UPDATED',
        }).catch(() => {});
      }

      if (scope.merchant?.verificationStatus === 'APPROVED') {
        wsHub.broadcast(
          'catalog:updated',
          { storeId: updated.storeId, storeSlug: scope.store?.slug, productId: updated.id },
          { publicEvent: true },
        );
      }
      res.json({ product: updated });
    },
  );

  router.post(
    '/merchant/products/:id/one-time-discount',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const productId = parsePositiveId(req.params.id);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID', errorAr: 'معرف المنتج غير صالح' });
        return;
      }
      const rawPct = Number((req.body as { discountPercent?: number })?.discountPercent);
      if (!Number.isFinite(rawPct) || rawPct < 1 || rawPct > 80) {
        res.status(400).json({
          error: 'One-time discount percent must be between 1 and 80',
          errorAr: 'يجب أن تتراوح نسبة الخصم الاستثنائي بين 1% و 80%',
        });
        return;
      }
      const discountPercent = Math.round(rawPct);

      const [existing] = await db.select().from(products).where(eq(products.id, productId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Product not found', errorAr: 'المنتج غير موجود' });
        return;
      }

      const scope = await resolveMerchantScope(req.authUser!, existing.storeId);
      if (scope.forbidden) {
        res.status(403).json({
          error: 'Forbidden: Product belongs to another merchant',
          errorAr: 'محظور: هذا المنتج يتبع متجراً آخر',
        });
        return;
      }

      if (existing.oneTimeDiscountLocked) {
        res.status(409).json({
          errorCode: 'ONE_TIME_DISCOUNT_ALREADY_LOCKED',
          error: 'One-time exceptional discount has already been approved and executed for this product',
          errorAr: 'تم اعتماد وتنفيذ الخصم الاستثنائي لمرة واحدة لهذا المنتج مسبقاً ولا يمكن إعادة تنفيذه',
        });
        return;
      }

      const originalPrice = Number(existing.compareAtPrice) > Number(existing.price)
        ? Number(existing.compareAtPrice)
        : Number(existing.price);
      const discountedPrice = Math.max(1, Number((originalPrice * (1 - discountPercent / 100)).toFixed(2)));
      const now = new Date();

      const updatedRows = await db
        .update(products)
        .set({
          compareAtPrice: originalPrice.toFixed(2),
          price: discountedPrice.toFixed(2),
          oneTimeDiscountPercent: discountPercent,
          oneTimeDiscountLocked: true,
          oneTimeDiscountApprovedBy: req.authUser!.id,
          oneTimeDiscountApprovedAt: now,
        })
        .where(and(eq(products.id, productId), eq(products.oneTimeDiscountLocked, false)))
        .returning();

      const updated = updatedRows[0];
      if (!updated) {
        res.status(409).json({
          errorCode: 'ONE_TIME_DISCOUNT_ALREADY_LOCKED',
          error: 'One-time exceptional discount was already locked concurrently',
          errorAr: 'تم قفل الخصم الاستثنائي لهذا المنتج مسبقاً',
        });
        return;
      }

      if (scope.store) {
        await db.insert(staffActivityLogs).values({
          storeId: scope.store.id,
          userId: req.authUser!.id,
          action: 'ONE_TIME_DISCOUNT_APPROVED',
          detailsJson: {
            productId: updated.id,
            discountPercent,
            originalPrice,
            discountedPrice,
          },
        });
      }

      if (scope.merchant?.verificationStatus === 'APPROVED') {
        wsHub.broadcast('catalog:updated', { storeId: updated.storeId, storeSlug: scope.store?.slug, productId: updated.id }, { publicEvent: true });
      }
      res.json({ product: updated });
    },
  );

  router.delete(
    '/merchant/products/:id',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const productId = parsePositiveId(req.params.id);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      const [existing] = await db.select().from(products).where(eq(products.id, productId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }
      const scope = await resolveMerchantScope(req.authUser!, existing.storeId);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      try {
        await db.delete(products).where(eq(products.id, productId));
      } catch (err: any) {
        if (err?.code === '23503' || err?.cause?.code === '23503') {
          res.status(409).json({
            error: 'Cannot delete a product that is linked to existing orders; mark it unavailable instead.',
            errorCode: 'PRODUCT_HAS_ORDERS',
            errorAr: 'لا يمكن حذف منتج مرتبط بطلبات سابقة؛ يمكنك إيقاف توفره بدلاً من الحذف للحفاظ على سجل الطلبات.',
          });
          return;
        }
        throw err;
      }
      if (scope.merchant?.verificationStatus === 'APPROVED') {
        wsHub.broadcast(
          'catalog:updated',
          { storeId: existing.storeId, storeSlug: scope.store?.slug, productId: existing.id, deleted: true },
          { publicEvent: true },
        );
      }
      res.json({ ok: true });
    },
  );

  router.get(
    '/merchant/orders',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const requestedStoreId = req.query.storeId ? Number(req.query.storeId) : null;
      const scope = await resolveMerchantScope(req.authUser!, requestedStoreId);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (!scope.store) {
        res.json({ orders: [] });
        return;
      }

      const storeOrders = await db
        .select()
        .from(orders)
        .where(eq(orders.storeId, scope.store.id))
        .orderBy(desc(orders.createdAt));

      const orderIds = storeOrders.map((o) => o.id);
      const items = orderIds.length > 0 ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)) : [];

      res.json({
        orders: storeOrders.map((o) => ({
          ...o,
          items: items.filter((it) => it.orderId === o.id),
        })),
      });
    },
  );

  async function transitionMerchantOrder(
    req: AuthRequest,
    res: express.Response,
    targetStatus: OrderStatus,
    options: { prepMinutes?: number; rejectionReason?: string; note: string; autoDispatch?: boolean },
  ) {
    const orderId = parsePositiveId(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: 'Invalid order ID' });
      return;
    }

    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const scope = await resolveMerchantScope(req.authUser!, order.storeId);
    if (scope.forbidden) {
      res.status(403).json({ error: 'Forbidden: Order belongs to another store', errorAr: 'محظور: هذا الطلب لا يتبع متجرك' });
      return;
    }

    const check = validateOrderTransition(order.status as OrderStatus, targetStatus, req.authUser!.roleCode);
    if (!check.valid) {
      res.status(400).json({ error: check.messageEn, errorAr: check.messageAr });
      return;
    }

    let rejectWalletEvent: { userId: number; walletId: number; balance: string; delta: number } | null = null;
    const [updated] = await db.transaction(async (tx) => {
      const shouldRefundWallet =
        targetStatus === 'REJECTED' &&
        order.paymentMethod === 'WALLET' &&
        order.paymentStatus === 'PAID';

      const patch: Partial<typeof orders.$inferInsert> = {
        status: targetStatus,
        paymentStatus: shouldRefundWallet ? 'REFUNDED' : order.paymentStatus,
        updatedAt: new Date(),
      };
      if (options.prepMinutes) patch.prepMinutes = options.prepMinutes;
      if (options.rejectionReason) patch.rejectionReason = options.rejectionReason;

      const updatedRows = await tx
        .update(orders)
        .set(patch)
        .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
        .returning();

      if (updatedRows.length === 0) {
        return updatedRows;
      }

      if (targetStatus === 'REJECTED' && !['REJECTED', 'CANCELLED', 'DELIVERED'].includes(order.status)) {
        const rejItems = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
        for (const item of rejItems) {
          if (item.productId) {
            await tx
              .update(products)
              .set({ stockQty: sql`${products.stockQty} + ${item.quantity}` })
              .where(eq(products.id, item.productId));
          }
        }
      }

      const [cust] = await tx.select().from(customers).where(eq(customers.id, order.customerId)).limit(1);
      if (shouldRefundWallet && cust?.userId) {
        const custWallet = await ensureWalletForUser(cust.userId, order.currencyCode);
        const refundAmt = Number(order.totalAmount || 0);
        if (refundAmt > 0) {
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
            referenceType: 'ORDER_REJECT_REFUND',
            referenceId: order.orderNumber,
            note: `استرداد تلقائي لرصيد المحفظة عند رفض الطلب ${order.orderNumber}`,
          });
          rejectWalletEvent = { userId: cust.userId, walletId: custWallet.id, balance: nextBal, delta: refundAmt };
        }
        await tx.update(payments).set({ status: 'REFUNDED' }).where(eq(payments.orderId, order.id));
      }

      await tx.insert(statusHistory).values({
        orderId: order.id,
        fromStatus: order.status,
        toStatus: targetStatus,
        changedByUserId: req.authUser!.id,
        changedByRole: req.authUser!.roleCode,
        note: options.note,
      });

      return updatedRows;
    });

    if (!updated) {
      res.status(409).json({
        error: 'Order status changed concurrently; please refresh.',
        errorAr: 'تغيّرت حالة الطلب لحظياً أثناء التحديث، يرجى إعادة التحميل.',
      });
      return;
    }

    if (rejectWalletEvent) {
      const evt = rejectWalletEvent as { userId: number; walletId: number; balance: string; delta: number };
      wsHub.broadcast(
        'wallet:updated',
        { userId: evt.userId, walletId: evt.walletId, balance: evt.balance, delta: evt.delta, reason: 'ORDER_REJECT_REFUND' },
        { userIds: [evt.userId] },
      );
    }

    let dispatchOffer = null;
    if (options.autoDispatch) {
      dispatchOffer = await dispatchOrderToNextDriver(order.id);
    }

    const [parties, adminRecipients] = await Promise.all([
      resolveOrderPartyRecipients(updated),
      resolveAdminRecipients(),
    ]);
    const statusEvent: NotificationEventType =
      targetStatus === 'ACCEPTED'
        ? 'ORDER_ACCEPTED'
        : targetStatus === 'PREPARING'
          ? 'ORDER_PREPARING'
          : targetStatus === 'READY_FOR_PICKUP'
            ? 'ORDER_READY'
            : targetStatus === 'REJECTED'
              ? 'ORDER_REJECTED'
              : 'ORDER_ACCEPTED';

    const notifRecipients = [
      ...(parties.customer ? [parties.customer] : []),
      ...(targetStatus === 'ACCEPTED' || targetStatus === 'READY_FOR_PICKUP' || targetStatus === 'REJECTED' ? adminRecipients : []),
    ];

    if (notifRecipients.length > 0) {
      await dispatchDomainNotification({
        eventType: statusEvent,
        recipients: notifRecipients,
        titleAr: `تحديث الطلب #${updated.orderNumber}`,
        titleEn: `Order Update #${updated.orderNumber}`,
        bodyAr: options.note,
        bodyEn: options.note,
        entityType: 'ORDER',
        entityId: updated.id,
        targetRoute: `/orders/${updated.id}`,
        idempotencyKey: `ORDER_STATUS:${updated.id}:${targetStatus}`,
        actorRole: req.authUser!.roleCode,
      }).catch((err) => {
        console.warn('[transitionMerchantOrder] notification dispatch failed:', err);
      });
    }

    wsHub.broadcast(
      'order:status_changed',
      {
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        storeId: updated.storeId,
        status: updated.status,
      },
      {
        storeId: updated.storeId,
        driverId: updated.driverId ?? undefined,
        userIds: parties.customer?.userId ? [parties.customer.userId] : [],
      },
    );

    res.json({ order: updated, dispatchOffer });
  }

  router.post(
    '/merchant/orders/:id/accept',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const prepMinutes = Math.max(5, Math.min(120, Math.round(Number((req.body as { prepMinutes?: number })?.prepMinutes) || 20)));
      await transitionMerchantOrder(req, res, 'ACCEPTED', {
        prepMinutes,
        note: `تم قبول الطلب ووقت التحضير المقدر ${prepMinutes} دقيقة`,
      });
    },
  );

  router.post(
    '/merchant/orders/:id/reject',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const reason = String((req.body as { reason?: string })?.reason || 'اعتذر المتجر عن تنفيذ الطلب حالياً').trim();
      await transitionMerchantOrder(req, res, 'REJECTED', {
        rejectionReason: reason,
        note: `تم رفض الطلب: ${reason}`,
      });
    },
  );

  router.post(
    '/merchant/orders/:id/preparing',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      await transitionMerchantOrder(req, res, 'PREPARING', {
        note: 'بدأ المتجر في تحضير طلبك',
      });
    },
  );

  router.post(
    '/merchant/orders/:id/ready',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const cfg = await getDispatchConfig();
      await transitionMerchantOrder(req, res, 'READY_FOR_PICKUP', {
        note:
          cfg.mode === 'AUTO'
            ? 'الطلب جاهز وتم تفعيل التوجيه الذكي لأقرب مندوب متاح'
            : 'الطلب جاهز وبانتظار التوجيه اليدوي من مركز العمليات',
        autoDispatch: true,
      });
    },
  );

  router.get(
    '/merchant/coupons',
    requireAuth,
    requireRole('MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const scope = await resolveMerchantScope(req.authUser!, req.query.storeId ? Number(req.query.storeId) : null);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (!scope.store) {
        res.json({ coupons: [] });
        return;
      }
      const list = await db.select().from(coupons).where(eq(coupons.storeId, scope.store.id)).orderBy(desc(coupons.id));
      res.json({ coupons: list });
    },
  );

  router.post(
    '/merchant/coupons',
    requireAuth,
    requireRole('MERCHANT', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const body = req.body as {
        storeId?: number;
        code?: string;
        discountType?: string;
        discountValue?: number;
        minOrderAmount?: number;
        maxDiscount?: number;
        usageLimit?: number;
        expiresAt?: string;
      };
      const scope = await resolveMerchantScope(req.authUser!, body.storeId ?? null);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const discountType = body.discountType === 'FIXED' ? 'FIXED' : 'PERCENT';
      const discountValue = Number(body.discountValue);
      if (!scope.store || !body.code?.trim() || !Number.isFinite(discountValue) || discountValue <= 0) {
        res.status(400).json({ error: 'Valid code and discount value required', errorAr: 'يرجى إدخال كود خصم وقيمة صحيحة' });
        return;
      }
      if (discountType === 'PERCENT' && discountValue > 100) {
        res.status(400).json({ error: 'Percentage discount cannot exceed 100%', errorAr: 'نسبة الخصم لا يمكن أن تتجاوز 100%' });
        return;
      }

      const defaults = await getPlatformDeliveryDefaults();
      const defaultMaxDiscount = defaults.currencyCode === 'YER' ? 5000 : 50;

      try {
        const [created] = await db
          .insert(coupons)
          .values({
            storeId: scope.store.id,
            code: body.code.trim().toUpperCase(),
            discountType,
            discountValue: discountValue.toFixed(2),
            minOrderAmount: Math.max(0, Number(body.minOrderAmount) || 0).toFixed(2),
            maxDiscount: Math.max(0, Number(body.maxDiscount) || defaultMaxDiscount).toFixed(2),
            usageLimit: Math.max(1, Number(body.usageLimit) || 100),
            expiresAt: body.expiresAt ? new Date(body.expiresAt) : new Date(Date.now() + 90 * 86400000),
            isActive: true,
          })
          .returning();
        res.status(201).json({ coupon: created });
      } catch (err: any) {
        if (err?.code === '23505' || err?.cause?.code === '23505') {
          res.status(409).json({
            error: 'Coupon code already exists',
            errorCode: 'COUPON_CODE_EXISTS',
            errorAr: 'كود الخصم مستخدم مسبقاً، يرجى اختيار كود آخر.',
          });
          return;
        }
        throw err;
      }
    },
  );

  router.post(
    '/merchant/staff',
    requireAuth,
    requireRole('MERCHANT', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const body = req.body as { storeId?: number; email?: string; fullName?: string; password?: string; staffRole?: string };
      const scope = await resolveMerchantScope(req.authUser!, body.storeId ?? null);
      if (scope.forbidden) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (!scope.store || !body.email?.trim() || !body.fullName?.trim() || !body.password || body.password.length < 6) {
        res.status(400).json({ error: 'Email, full name, and password (min 6 chars) are required' });
        return;
      }

      const [staffRoleRow] = await db.select().from(roles).where(eq(roles.code, 'MERCHANT_STAFF')).limit(1);
      const email = body.email.trim().toLowerCase();
      const [existingUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existingUser) {
        res.status(409).json({ error: 'Email already in use' });
        return;
      }

      const pwHash = await hashPassword(body.password);
      const [newUser] = await db
        .insert(users)
        .values({
          email,
          passwordHash: pwHash,
          fullName: body.fullName.trim(),
          roleId: staffRoleRow.id,
          preferredLang: 'ar',
          isActive: true,
        })
        .returning();

      const [member] = await db
        .insert(storeStaff)
        .values({
          storeId: scope.store.id,
          userId: newUser.id,
          staffRole: String(body.staffRole || 'CASHIER').toUpperCase(),
          permissionsJson: ['orders.manage'],
          isActive: true,
        })
        .returning();

      res.status(201).json({ staff: { ...member, fullName: newUser.fullName, email: newUser.email } });
    },
  );

  // ---------------------------------------------------------------------------
  // 7. DRIVER APP ROUTES (WESAL DRIVER)
  // ---------------------------------------------------------------------------
  async function getOrRequireDriver(req: AuthRequest, res: express.Response) {
    const [existing] = await db
      .select()
      .from(drivers)
      .where(eq(drivers.userId, req.authUser!.id))
      .limit(1);
    if (existing) return existing;

    // Auto-provision PENDING driver profile if a user has DRIVER/COURIER role without a row yet
    const authRoleCode = String(req.authUser!.roleCode || '').toUpperCase();
    if (authRoleCode === 'DRIVER' || authRoleCode === 'COURIER') {
      const [defaultZone] = await db.select().from(deliveryZones).limit(1);
      const defaults = await getPlatformDeliveryDefaults();
      const [created] = await db
        .insert(drivers)
        .values({
          userId: req.authUser!.id,
          zoneId: defaultZone?.id ?? null,
          vehicleType: 'MOTORCYCLE',
          plateNumber: '',
          nationalId: '',
          verificationStatus: 'PENDING',
          isOnline: false,
        })
        .returning();
      const [existingWallet] = await db.select().from(wallets).where(eq(wallets.userId, req.authUser!.id)).limit(1);
      if (!existingWallet) {
        await db.insert(wallets).values({
          userId: req.authUser!.id,
          currencyCode: defaults.currencyCode,
          balance: '0.00',
        }).catch(() => {});
      }
      wsHub.broadcast(
        'kyc:updated',
        { entityType: 'DRIVER', entityId: created.id, status: 'PENDING', action: 'CREATED', nameAr: req.authUser!.fullName },
        {},
      );
      return created;
    }

    res.status(404).json({ error: 'Driver profile not found', errorAr: 'ملف المندوب غير موجود' });
    return null;
  }

  router.get(
    '/driver/profile',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;

      const activeOrders = await db
        .select()
        .from(orders)
        .where(and(eq(orders.driverId, drv.id), inArray(orders.status, ['COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'])))
        .orderBy(desc(orders.updatedAt));

      const historyOrders = await db
        .select()
        .from(orders)
        .where(and(eq(orders.driverId, drv.id), eq(orders.status, 'DELIVERED')))
        .orderBy(desc(orders.updatedAt))
        .limit(30);

      const allOrderList = [...activeOrders, ...historyOrders];
      const allOrderIds = allOrderList.map((o) => o.id);
      const storeIds = [...new Set(allOrderList.map((o) => o.storeId).filter(Boolean) as number[])];
      const customerIds = [...new Set(allOrderList.map((o) => o.customerId))];

      const [storeRows, orderItemsRows, customerRows] = await Promise.all([
        storeIds.length > 0 ? db.select().from(stores).where(inArray(stores.id, storeIds)) : Promise.resolve([]),
        allOrderIds.length > 0 ? db.select().from(orderItems).where(inArray(orderItems.orderId, allOrderIds)) : Promise.resolve([]),
        customerIds.length > 0
          ? db
              .select({ customerId: customers.id, fullName: users.fullName, phone: users.phone })
              .from(customers)
              .innerJoin(users, eq(customers.userId, users.id))
              .where(inArray(customers.id, customerIds))
          : Promise.resolve([]),
      ]);

      const merchantIds = [...new Set(storeRows.map((s) => s.merchantId))];
      const merchantRows =
        merchantIds.length > 0 ? await db.select().from(merchants).where(inArray(merchants.id, merchantIds)) : [];
      const ownerUserIds = [...new Set(merchantRows.map((m) => m.ownerUserId).filter(Boolean) as number[])];
      const ownerUsers =
        ownerUserIds.length > 0
          ? await db.select({ id: users.id, phone: users.phone }).from(users).where(inArray(users.id, ownerUserIds))
          : [];

      const enrich = (list: typeof activeOrders) =>
        list.map((o) => {
          const s = storeRows.find((st) => st.id === o.storeId);
          const merch = s ? merchantRows.find((m) => m.id === s.merchantId) : null;
          const merchOwner = merch?.ownerUserId ? ownerUsers.find((u) => u.id === merch.ownerUserId) : null;
          const cust = customerRows.find((c) => c.customerId === o.customerId) ?? null;
          const items = orderItemsRows.filter((it) => it.orderId === o.id);
          const meta = extractOrderMeta(o.notes);
          const tripDistanceKm = s
            ? Number(calculateDistanceKm({ lat: s.lat, lng: s.lng }, { lat: o.deliveryLat, lng: o.deliveryLng }).toFixed(2))
            : null;
          const onTimeGuarantee = computeOnTimeGuarantee({
            createdAt: o.createdAt,
            prepMinutes: o.prepMinutes,
            storePrepTimeMins: s?.prepTimeMins,
            distanceKm: tripDistanceKm ?? 3,
            status: o.status,
            updatedAt: o.updatedAt,
            currencyCode: o.currencyCode,
          });
          return {
            ...o,
            notes: meta.cleanNotes || o.notes,
            tipAmount: meta.tipAmount,
            scheduledSlot: meta.scheduledSlot,
            tripDistanceKm,
            onTimeGuarantee,
            items,
            customer: cust ? { fullName: cust.fullName, phone: cust.phone } : null,
            store: s
              ? {
                  id: s.id,
                  nameAr: s.nameAr,
                  nameEn: s.nameEn,
                  addressText: s.addressText,
                  phone: merchOwner?.phone ?? '',
                  lat: s.lat,
                  lng: s.lng,
                }
              : null,
          };
        });

      res.json({
        driver: drv,
        user: req.authUser,
        activeOrders: enrich(activeOrders),
        historyOrders: enrich(historyOrders),
      });
    },
  );

  router.post(
    '/driver/availability',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;
      if (drv.verificationStatus !== 'APPROVED') {
        res.status(403).json({
          error: 'Account pending admin verification before going online',
          errorAr: 'حسابك قيد التحقق من الإدارة ولا يمكنك استقبال الطلبات قبل الاعتماد',
        });
        return;
      }
      const body = req.body as { isOnline?: boolean; lat?: number; lng?: number; accuracyMeters?: number };
      const isOnline = Boolean(body?.isOnline);
      const patch: Partial<typeof drivers.$inferInsert> = { isOnline };
      const lat = Number(body?.lat);
      const lng = Number(body?.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        patch.currentLat = lat;
        patch.currentLng = lng;
        patch.lastLocationAt = new Date();
      }
      const [updated] = await db
        .update(drivers)
        .set(patch)
        .where(eq(drivers.id, drv.id))
        .returning();

      if (isOnline && updated.currentLat !== null && updated.currentLng !== null) {
        void dispatchWaitingOrdersForZone(updated.zoneId).catch(() => {});
      }
      res.json({ driver: updated });
    },
  );

  router.post(
    '/driver/location',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;

      const body = req.body as { lat?: number; lng?: number; heading?: number; speedKmh?: number; accuracyMeters?: number; orderId?: number };
      const lat = Number(body.lat);
      const lng = Number(body.lng);

      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        res.status(400).json({ error: 'Valid GPS latitude and longitude are required' });
        return;
      }

      const accuracyMeters = Number.isFinite(Number(body.accuracyMeters)) ? Math.round(Number(body.accuracyMeters)) : null;
      const now = new Date();
      const [updated] = await db
        .update(drivers)
        .set({ currentLat: lat, currentLng: lng, lastLocationAt: now })
        .where(eq(drivers.id, drv.id))
        .returning();

      await db.insert(driverLocations).values({
        driverId: drv.id,
        orderId: body.orderId ? Number(body.orderId) : null,
        lat,
        lng,
        heading: Number(body.heading) || 0,
        speedKmh: Number(body.speedKmh) || 0,
      });

      await wsHub.broadcastDriverLocation(drv.id, {
        driverId: drv.id,
        orderId: body.orderId ?? null,
        lat,
        lng,
        accuracyMeters,
        recordedAt: now.toISOString(),
      });

      if (updated.isOnline && updated.verificationStatus === 'APPROVED') {
        void dispatchWaitingOrdersForZone(updated.zoneId).catch(() => {});
      }

      const activeOnWay = await db
        .select()
        .from(orders)
        .where(and(eq(orders.driverId, drv.id), eq(orders.status, 'ON_THE_WAY')))
        .limit(3);
      for (const ord of activeOnWay) {
        const distKm = calculateDistanceKm({ lat, lng }, { lat: ord.deliveryLat, lng: ord.deliveryLng });
        if (distKm <= 0.4) {
          const [cust] = await db.select({ userId: customers.userId }).from(customers).where(eq(customers.id, ord.customerId)).limit(1);
          if (cust?.userId) {
            await dispatchDomainNotification({
              eventType: 'DRIVER_NEARBY',
              recipients: [{ userId: cust.userId, roleCode: 'CUSTOMER' }],
              titleAr: `المندوب قريب من موقعك — #${ord.orderNumber}`,
              titleEn: `Courier Approaching — #${ord.orderNumber}`,
              bodyAr: `اقترب المندوب من عنوان التسليم (${Math.round(distKm * 1000)} متر تقريباً).`,
              bodyEn: `Your courier is about ${Math.round(distKm * 1000)}m away from your dropoff location.`,
              entityType: 'ORDER',
              entityId: ord.id,
              targetRoute: `/orders/${ord.id}`,
              idempotencyKey: `DRIVER_NEARBY:${ord.id}`,
              actorRole: 'DRIVER',
            }).catch(() => {});
          }
        }
      }

      res.json({ driver: updated, accuracyMeters });
    },
  );

  // Batch GPS flush endpoint for Driver offline queue sync
  router.post(
    '/driver/location/batch',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;

      const points = (req.body as { points?: Array<{ lat: number; lng: number; heading?: number; speedKmh?: number; orderId?: number; recordedAt?: string }> })?.points;
      if (!Array.isArray(points) || points.length === 0) {
        res.status(400).json({ error: 'points array is required' });
        return;
      }

      const validPoints = points
        .filter((p) => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)))
        .slice(-50);

      if (validPoints.length === 0) {
        res.status(400).json({ error: 'No valid GPS points' });
        return;
      }

      await db.insert(driverLocations).values(
        validPoints.map((p) => ({
          driverId: drv.id,
          orderId: p.orderId ? Number(p.orderId) : null,
          lat: Number(p.lat),
          lng: Number(p.lng),
          heading: Number(p.heading) || 0,
          speedKmh: Number(p.speedKmh) || 0,
          recordedAt: p.recordedAt ? new Date(p.recordedAt) : new Date(),
        })),
      );

      const latest = validPoints[validPoints.length - 1];
      const now = new Date();
      const [updated] = await db
        .update(drivers)
        .set({ currentLat: Number(latest.lat), currentLng: Number(latest.lng), lastLocationAt: now })
        .where(eq(drivers.id, drv.id))
        .returning();

      await wsHub.broadcastDriverLocation(drv.id, {
        driverId: drv.id,
        orderId: latest.orderId ?? null,
        lat: Number(latest.lat),
        lng: Number(latest.lng),
        recordedAt: now.toISOString(),
      });

      res.json({ synced: validPoints.length, driver: updated });
    },
  );

  router.get(
    '/driver/offers',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;
      if (drv.verificationStatus !== 'APPROVED') {
        res.status(403).json({
          error: 'Driver account is pending KYC approval',
          errorAr: 'حساب المندوب بانتظار المراجعة والاعتماد',
        });
        return;
      }

      const offers = await getDriverLatestOffers(drv.id);
      if (offers.length === 0) {
        res.json({ offers: [] });
        return;
      }

      const orderIds = offers.map((o) => o.orderId);
      const offerOrders = await db.select().from(orders).where(inArray(orders.id, orderIds));
      const storeIds = [...new Set(offerOrders.map((o) => o.storeId).filter(Boolean) as number[])];
      const [storeRows, offerItems] = await Promise.all([
        storeIds.length > 0 ? db.select().from(stores).where(inArray(stores.id, storeIds)) : Promise.resolve([]),
        db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
      ]);

      const nowMs = Date.now();
      res.json({
        offers: offers.map((of) => {
          const order = offerOrders.find((o) => o.id === of.orderId);
          const store = order?.storeId ? storeRows.find((s) => s.id === order.storeId) : null;
          const items = offerItems.filter((it) => it.orderId === of.orderId);
          const itemsCount = items.reduce((sum, it) => sum + Number(it.quantity || 1), 0);
          const tripDistanceKm =
            store && order
              ? Number(calculateDistanceKm({ lat: store.lat, lng: store.lng }, { lat: order.deliveryLat, lng: order.deliveryLng }).toFixed(2))
              : null;
          const meta = extractOrderMeta(order?.notes);
          return {
            ...of,
            pickupDistanceKm: Number(Number(of.distanceKm || 0).toFixed(2)),
            tripDistanceKm,
            itemsCount,
            tipAmount: meta.tipAmount,
            scheduledSlot: meta.scheduledSlot,
            secondsRemaining: Math.max(0, Math.round((of.expiresAt.getTime() - nowMs) / 1000)),
            order: order ? { ...order, notes: meta.cleanNotes || order.notes, tipAmount: meta.tipAmount, scheduledSlot: meta.scheduledSlot } : undefined,
            store,
          };
        }),
      });
    },
  );

  router.post(
    '/driver/offers/:id/accept',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const assignmentId = parsePositiveId(req.params.id);
      if (!assignmentId) {
        res.status(400).json({ error: 'Invalid offer ID' });
        return;
      }
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;
      if (drv.verificationStatus !== 'APPROVED') {
        res.status(403).json({ error: 'Driver not verified' });
        return;
      }

      const result = await db.transaction(async (tx) => {
        const now = new Date();
        // 1. Read offer without taking row locks first to establish canonical lock ordering (orders -> driver_assignments)
        const [offerRow] = await tx
          .select()
          .from(driverAssignments)
          .where(
            and(
              eq(driverAssignments.id, assignmentId),
              eq(driverAssignments.driverId, drv.id),
              eq(driverAssignments.status, 'OFFERED'),
              sql`${driverAssignments.expiresAt} > ${now}`,
            ),
          )
          .limit(1);

        if (!offerRow) {
          return { error: 'Offer is expired or no longer available', status: 409 as const };
        }

        // 2. Atomically bind driver to order ONLY while status is READY_FOR_PICKUP and driverId IS NULL
        const [updatedOrder] = await tx
          .update(orders)
          .set({
            driverId: drv.id,
            status: 'COURIER_ASSIGNED',
            updatedAt: now,
          })
          .where(
            and(
              eq(orders.id, offerRow.orderId),
              eq(orders.status, 'READY_FOR_PICKUP'),
              isNull(orders.driverId),
            ),
          )
          .returning();

        if (!updatedOrder) {
          return { error: 'Order already claimed by another driver', status: 409 as const };
        }

        // 3. Mark winning offer ACCEPTED while still OFFERED
        const [claimedOffer] = await tx
          .update(driverAssignments)
          .set({ status: 'ACCEPTED', respondedAt: now })
          .where(
            and(
              eq(driverAssignments.id, assignmentId),
              eq(driverAssignments.driverId, drv.id),
              eq(driverAssignments.status, 'OFFERED'),
            ),
          )
          .returning();

        if (!claimedOffer) {
          throw new Error('ORDER_ALREADY_CLAIMED');
        }

        // 3. Cancel any competing sibling OFFERED offers on the same order
        const cancelledSiblings = await tx
          .update(driverAssignments)
          .set({ status: 'EXPIRED', respondedAt: now })
          .where(
            and(
              eq(driverAssignments.orderId, updatedOrder.id),
              ne(driverAssignments.id, claimedOffer.id),
              eq(driverAssignments.status, 'OFFERED'),
            ),
          )
          .returning({ id: driverAssignments.id, driverId: driverAssignments.driverId });

        await tx.insert(statusHistory).values({
          orderId: updatedOrder.id,
          fromStatus: 'READY_FOR_PICKUP',
          toStatus: 'COURIER_ASSIGNED',
          changedByUserId: req.authUser!.id,
          changedByRole: 'DRIVER',
          note: `تم قبول مهمة التوصيل من المندوب ${req.authUser!.fullName}`,
        });

        return { order: updatedOrder, cancelledSiblings };
      }).catch((err: Error) => {
        if (err.message === 'ORDER_ALREADY_CLAIMED') {
          return { error: 'Order already claimed by another driver', status: 409 as const };
        }
        throw err;
      });

      if ('error' in result || !result.order) {
        res.status(result.status ?? 409).json({
          error: result.error ?? 'Order claim failed',
          errorAr: 'عذراً، تم قبول هذا الطلب من مندوب آخر أو انتهت صلاحية العرض.',
        });
        return;
      }

      const parties = await resolveOrderPartyRecipients(result.order);
      const notifyRecipients = [
        ...(parties.customer ? [parties.customer] : []),
        ...parties.merchantStaff,
      ];
      if (notifyRecipients.length > 0) {
        await dispatchDomainNotification({
          eventType: 'DRIVER_DIRECT_ASSIGNED',
          recipients: notifyRecipients,
          titleAr: `تم تعيين المندوب للطلب #${result.order.orderNumber}`,
          titleEn: `Driver Assigned — #${result.order.orderNumber}`,
          bodyAr: `المندوب ${req.authUser!.fullName} في طريقه لاستلام طلبك ${result.order.orderNumber}.`,
          bodyEn: `Driver ${req.authUser!.fullName} is heading to pick up order ${result.order.orderNumber}.`,
          entityType: 'ORDER',
          entityId: result.order.id,
          targetRoute: `/orders/${result.order.id}`,
          idempotencyKey: `DRIVER_ASSIGNED:${result.order.id}:${drv.id}`,
          actorRole: 'DRIVER',
        }).catch(() => {});
      }
      wsHub.broadcast(
        'order:status_changed',
        {
          orderId: result.order.id,
          orderNumber: result.order.orderNumber,
          storeId: result.order.storeId,
          status: result.order.status,
          driverId: drv.id,
        },
        {
          storeId: result.order.storeId,
          driverId: drv.id,
          userIds: parties.customer?.userId ? [parties.customer.userId] : [],
        },
      );
      if (Array.isArray(result.cancelledSiblings)) {
        for (const sib of result.cancelledSiblings) {
          wsHub.broadcast(
            'driver:offer_expired',
            { assignmentId: sib.id, orderId: result.order.id, driverId: sib.driverId },
            { driverId: sib.driverId },
          );
        }
      }

      clearScheduledDispatchRetries(result.order.id);
      res.json({ order: result.order });
    },
  );

  router.post(
    '/driver/offers/:id/reject',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const assignmentId = parsePositiveId(req.params.id);
      if (!assignmentId) {
        res.status(400).json({ error: 'Invalid offer ID' });
        return;
      }
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;

      const reason = String((req.body as { reason?: string })?.reason || '').trim().slice(0, 240);

      const [offer] = await db
        .select()
        .from(driverAssignments)
        .where(and(eq(driverAssignments.id, assignmentId), eq(driverAssignments.driverId, drv.id)))
        .limit(1);

      if (!offer || offer.status !== 'OFFERED') {
        res.status(404).json({ error: 'Active offer not found' });
        return;
      }

      await db
        .update(driverAssignments)
        .set({ status: 'REJECTED', respondedAt: new Date() })
        .where(eq(driverAssignments.id, offer.id));

      await logAudit(
        req.authUser!.id,
        'OFFER_REJECTED',
        'DRIVER_ASSIGNMENT',
        offer.id,
        { orderId: offer.orderId, driverId: drv.id, reason: reason || 'NO_REASON' },
        req.ip ?? '',
      );

      const nextOffer = await dispatchOrderToNextDriver(offer.orderId);
      res.json({ ok: true, reassignedOffer: nextOffer });
    },
  );

  router.post(
    '/driver/orders/:id/milestone',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const orderId = parsePositiveId(req.params.id);
      if (!orderId) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;

      const body = req.body as { milestone?: string; note?: string };
      const milestone = String(body.milestone || '').toUpperCase();
      if (milestone !== 'ARRIVED_AT_STORE' && milestone !== 'ARRIVED_AT_CUSTOMER') {
        res.status(400).json({ error: 'Invalid milestone (expected ARRIVED_AT_STORE or ARRIVED_AT_CUSTOMER)' });
        return;
      }

      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order || order.driverId !== drv.id) {
        res.status(403).json({ error: 'Forbidden: Order is not assigned to you' });
        return;
      }

      const noteText =
        body.note?.trim() ||
        (milestone === 'ARRIVED_AT_STORE'
          ? 'وصل المندوب إلى موقع المتجر لاستلام الطلب'
          : 'وصل المندوب إلى موقع العميل للتسليم');

      await db.insert(statusHistory).values({
        orderId: order.id,
        fromStatus: order.status,
        toStatus: milestone,
        changedByUserId: req.authUser!.id,
        changedByRole: 'DRIVER',
        note: noteText,
      });

      const [cust] = await db.select().from(customers).where(eq(customers.id, order.customerId)).limit(1);
      if (cust?.userId) {
        await dispatchDomainNotification({
          eventType: milestone === 'ARRIVED_AT_CUSTOMER' ? 'DRIVER_NEARBY' : 'DRIVER_PICKED_UP',
          recipients: [{ userId: cust.userId, roleCode: 'CUSTOMER' }],
          titleAr: milestone === 'ARRIVED_AT_CUSTOMER' ? `المندوب وصل لموقعك — ${order.orderNumber}` : `المندوب وصل للمتجر — ${order.orderNumber}`,
          titleEn: milestone === 'ARRIVED_AT_CUSTOMER' ? `Courier Arrived — ${order.orderNumber}` : `Courier at Store — ${order.orderNumber}`,
          bodyAr: noteText,
          bodyEn: milestone === 'ARRIVED_AT_CUSTOMER' ? 'Your courier has arrived at your dropoff location.' : 'Your courier arrived at the store for pickup.',
          entityType: 'ORDER',
          entityId: order.id,
          targetRoute: `/orders/${order.id}`,
          idempotencyKey: `MILESTONE:${order.id}:${milestone}`,
          actorRole: 'DRIVER',
        });
      }

      wsHub.broadcast(
        'order:milestone',
        { orderId: order.id, orderNumber: order.orderNumber, milestone, storeId: order.storeId, driverId: drv.id },
        { storeId: order.storeId, driverId: drv.id, userIds: cust?.userId ? [cust.userId] : [] },
      );

      res.json({ ok: true, milestone });
    },
  );

  router.post(
    '/driver/orders/:id/status',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const orderId = parsePositiveId(req.params.id);
      if (!orderId) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;

      const body = req.body as {
        status?: string;
        deliveryOtp?: string;
        proofOfDeliveryUrl?: string;
        proofNote?: string;
      };
      const targetStatus = String(body.status || '').toUpperCase() as OrderStatus;
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order || order.driverId !== drv.id) {
        res.status(403).json({ error: 'Forbidden: Order is not assigned to you' });
        return;
      }

      const check = validateOrderTransition(order.status as OrderStatus, targetStatus, 'DRIVER');
      if (!check.valid) {
        res.status(400).json({ error: check.messageEn, errorAr: check.messageAr });
        return;
      }

      if (targetStatus === 'DELIVERED' && order.deliveryOtpCode) {
        if (String(body.deliveryOtp || '').trim() !== order.deliveryOtpCode) {
          res.status(400).json({
            error: 'Invalid delivery verification OTP',
            errorAr: 'رمز تأكيد التسليم غير صحيح',
          });
          return;
        }
      }

      const drvWallet = await ensureWalletForUser(req.authUser!.id, order.currencyCode);

      let driverEarningEvent: { userId: number; walletId: number; balance: string; delta: number } | null = null;
      const txResult = await db.transaction(async (tx) => {
        const patch: Partial<typeof orders.$inferInsert> = {
          status: targetStatus,
          paymentStatus: targetStatus === 'DELIVERED' ? 'PAID' : order.paymentStatus,
          updatedAt: new Date(),
        };
        if (body.proofOfDeliveryUrl?.trim()) patch.proofOfDeliveryUrl = body.proofOfDeliveryUrl.trim();
        if (body.proofNote?.trim()) patch.proofNote = body.proofNote.trim();
        if (targetStatus === 'DELIVERED' && order.deliveryOtpCode) {
          patch.deliveryOtpVerified = true;
        }

        // Atomic status guard prevents concurrent double-completion / double-earning
        const rows = await tx
          .update(orders)
          .set(patch)
          .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
          .returning();

        if (!rows[0]) {
          return { conflict: true as const };
        }

        if (targetStatus === 'DELIVERED') {
          await tx
            .update(payments)
            .set({ status: 'CAPTURED', verifiedAt: new Date() })
            .where(eq(payments.orderId, order.id));
          await tx
            .update(drivers)
            .set({ totalDeliveries: sql`${drivers.totalDeliveries} + 1` })
            .where(eq(drivers.id, drv.id));

          // Accrue loyalty points to customer
          await tx
            .update(customers)
            .set({ loyaltyPoints: sql`${customers.loyaltyPoints} + 10` })
            .where(eq(customers.id, order.customerId));

          // Idempotent earning credit guard (prevents crediting driver wallet twice for the same order)
          const existingEarning = await tx
            .select({ id: walletTransactions.id })
            .from(walletTransactions)
            .where(
              and(
                eq(walletTransactions.walletId, drvWallet.id),
                eq(walletTransactions.type, 'EARNING'),
                eq(walletTransactions.referenceType, 'ORDER'),
                eq(walletTransactions.referenceId, order.orderNumber),
              ),
            )
            .limit(1);

          const earning = Number(order.driverEarning || 0);
          if (earning > 0 && !existingEarning[0]) {
            const locked = await tx.execute(sql`SELECT id, balance FROM wallets WHERE id = ${drvWallet.id} FOR UPDATE`);
            const lockedRow = locked.rows?.[0] as { id?: number; balance?: string } | undefined;
            const curBalance = Number(lockedRow?.balance ?? drvWallet.balance);
            const nextBal = Number((curBalance + earning).toFixed(2)).toFixed(2);
            await tx
              .update(wallets)
              .set({ balance: nextBal, updatedAt: new Date() })
              .where(eq(wallets.id, drvWallet.id));
            await tx.insert(walletTransactions).values({
              walletId: drvWallet.id,
              type: 'EARNING',
              amount: earning.toFixed(2),
              referenceType: 'ORDER',
              referenceId: order.orderNumber,
              note: `مستحقات توصيل طلب ${order.orderNumber}`,
            });
            driverEarningEvent = { userId: req.authUser!.id, walletId: drvWallet.id, balance: nextBal, delta: earning };
          }
          if (order.paymentMethod === 'COD') {
            const existingCod = await tx
              .select({ id: walletTransactions.id })
              .from(walletTransactions)
              .where(
                and(
                  eq(walletTransactions.walletId, drvWallet.id),
                  eq(walletTransactions.type, 'CASH_COLLECTED'),
                  eq(walletTransactions.referenceType, 'ORDER'),
                  eq(walletTransactions.referenceId, order.orderNumber),
                ),
              )
              .limit(1);
            if (!existingCod[0]) {
              await tx.insert(walletTransactions).values({
                walletId: drvWallet.id,
                type: 'CASH_COLLECTED',
                amount: Number(order.totalAmount).toFixed(2),
                referenceType: 'ORDER',
                referenceId: order.orderNumber,
                note: `تحصيل نقدي عند الاستلام للطلب ${order.orderNumber}`,
              });
            }
          }
        }

        await tx.insert(statusHistory).values({
          orderId: order.id,
          fromStatus: order.status,
          toStatus: targetStatus,
          changedByUserId: req.authUser!.id,
          changedByRole: 'DRIVER',
          note: body.proofNote?.trim() || `تم تحديث حالة التوصيل إلى ${targetStatus}`,
        });

        return { conflict: false as const, order: rows[0] };
      });

      if (txResult.conflict || !txResult.order) {
        res.status(409).json({
          error: 'Order status was already updated concurrently',
          errorAr: 'تم تحديث حالة الطلب مسبقاً',
        });
        return;
      }

      const updated = txResult.order;
      const [parties, adminRecipients] = await Promise.all([
        resolveOrderPartyRecipients(updated),
        resolveAdminRecipients(),
      ]);
      const statusEvent: NotificationEventType =
        updated.status === 'PICKED_UP'
          ? 'DRIVER_PICKED_UP'
          : updated.status === 'ON_THE_WAY'
            ? 'DRIVER_ON_THE_WAY'
            : updated.status === 'DELIVERED'
              ? 'ORDER_DELIVERED'
              : 'ORDER_DELIVERY_FAILED';

      const statusRecipients = [
        ...(parties.customer ? [parties.customer] : []),
        ...parties.merchantStaff,
        ...(parties.driver ? [parties.driver] : []),
        ...(updated.status === 'DELIVERED' || updated.status === 'FAILED' ? adminRecipients : []),
      ];

      if (statusRecipients.length > 0) {
        await dispatchDomainNotification({
          eventType: statusEvent,
          recipients: statusRecipients,
          titleAr: `تحديث حالة التوصيل — ${updated.orderNumber}`,
          titleEn: `Delivery Update — ${updated.orderNumber}`,
          bodyAr:
            updated.status === 'DELIVERED'
              ? `تم تسليم الطلب #${updated.orderNumber} بنجاح!`
              : updated.status === 'ON_THE_WAY'
                ? `المندوب في الطريق إليك بالطلب #${updated.orderNumber}.`
                : `أصبحت حالة طلبك الآن: ${updated.status}`,
          bodyEn:
            updated.status === 'DELIVERED'
              ? `Order #${updated.orderNumber} has been delivered!`
              : `Your order status is now: ${updated.status}`,
          entityType: 'ORDER',
          entityId: updated.id,
          targetRoute: `/orders/${updated.id}`,
          idempotencyKey: `DRV_STATUS:${updated.id}:${updated.status}`,
          actorRole: 'DRIVER',
        });
      }

      wsHub.broadcast(
        'order:status_changed',
        {
          orderId: updated.id,
          orderNumber: updated.orderNumber,
          storeId: updated.storeId,
          status: updated.status,
          driverId: drv.id,
        },
        {
          storeId: updated.storeId,
          driverId: drv.id,
          userIds: parties.customer?.userId ? [parties.customer.userId] : [],
        },
      );

      if (driverEarningEvent) {
        const evt = driverEarningEvent as { userId: number; walletId: number; balance: string; delta: number };
        wsHub.broadcast(
          'wallet:updated',
          { userId: evt.userId, walletId: evt.walletId, balance: evt.balance, delta: evt.delta, reason: 'DELIVERY_EARNING' },
          { userIds: [evt.userId], driverId: drv.id },
        );
      }

      res.json({ order: updated });
    },
  );

  // Real-time Traffic Congestion / Kitchen Delay Alert & ETA update
  router.post(
    '/orders/:id/delay-alert',
    requireAuth,
    requireRole('DRIVER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const orderId = parsePositiveId(req.params.id);
      if (!orderId) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }

      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) {
        res.status(404).json({ error: 'Order not found', errorAr: 'الطلب غير موجود' });
        return;
      }

      const allowed = await canUserAccessOrder(req.authUser!, order);
      if (!allowed) {
        res.status(403).json({ error: 'Forbidden: Not an order participant' });
        return;
      }

      if (['DELIVERED', 'CANCELLED', 'REJECTED', 'REFUNDED'].includes(order.status)) {
        res.status(400).json({ error: 'Order already closed', errorAr: 'لا يمكن إرسال تنبيه تأخير لطلب منتهي' });
        return;
      }

      const body = req.body as {
        kind?: 'TRAFFIC_CONGESTION' | 'KITCHEN_CONGESTION' | 'WEATHER_DELAY' | 'STORE_CLOSED' | 'ORDER_ISSUE';
        extraMinutes?: number;
        note?: string;
        photoUrl?: string;
      };
      const kind =
        body.kind === 'KITCHEN_CONGESTION' ||
        body.kind === 'WEATHER_DELAY' ||
        body.kind === 'STORE_CLOSED' ||
        body.kind === 'ORDER_ISSUE'
          ? body.kind
          : 'TRAFFIC_CONGESTION';
      const extraMinutes = Math.max(5, Math.min(60, Math.round(Number(body.extraMinutes) || 10)));
      const note = String(body.note || '').trim().slice(0, 300);
      const rawPhotoUrl = typeof body.photoUrl === 'string' ? body.photoUrl.trim() : '';
      const safePhotoUrl =
        rawPhotoUrl &&
        !rawPhotoUrl.includes('..') &&
        (rawPhotoUrl.startsWith('/api/uploads/') || /^https?:\/\/.+/.test(rawPhotoUrl))
          ? rawPhotoUrl.slice(0, 600)
          : '';

      const [store] = order.storeId
        ? await db.select().from(stores).where(eq(stores.id, order.storeId)).limit(1)
        : [null];

      const currentPrep = Number(order.prepMinutes ?? store?.prepTimeMins ?? 20);
      const nextPrep = Math.min(180, currentPrep + extraMinutes);

      const [updatedOrder] = await db
        .update(orders)
        .set({ prepMinutes: nextPrep, updatedAt: new Date() })
        .where(eq(orders.id, order.id))
        .returning();

      const kindAr =
        kind === 'KITCHEN_CONGESTION'
          ? 'ضغط في تحضير المطعم/المتجر'
          : kind === 'WEATHER_DELAY'
            ? 'ظروف طقس غير مستقرة'
            : kind === 'STORE_CLOSED'
              ? 'المتجر مغلق أو لا يستجيب'
              : kind === 'ORDER_ISSUE'
                ? 'مشكلة ميدانية في الطلب'
                : 'ازدحام مروري في الطريق';
      const kindEn =
        kind === 'KITCHEN_CONGESTION'
          ? 'Kitchen prep rush'
          : kind === 'WEATHER_DELAY'
            ? 'Weather delay'
            : kind === 'STORE_CLOSED'
              ? 'Store closed or unresponsive'
              : kind === 'ORDER_ISSUE'
                ? 'Field order issue'
                : 'Traffic congestion on route';

      const reasonParts = [note ? `${kindAr} (+${extraMinutes}د): ${note}` : `${kindAr} (+${extraMinutes}د)`];
      if (safePhotoUrl) reasonParts.push(`[صورة مرفقة]: ${safePhotoUrl}`);
      const reasonSummary = reasonParts.join('\n');

      await db.insert(statusHistory).values({
        orderId: order.id,
        fromStatus: order.status,
        toStatus: order.status,
        changedByUserId: req.authUser!.id,
        changedByRole: req.authUser!.roleCode,
        note: reasonSummary,
      });

      // Also persist photo-backed or field-issue delay alerts into Admin Support Tickets queue
      if (safePhotoUrl || kind === 'STORE_CLOSED' || kind === 'ORDER_ISSUE') {
        await db
          .insert(supportTickets)
          .values({
            userId: req.authUser!.id,
            contactName: req.authUser!.fullName,
            contactEmail: req.authUser!.email,
            orderId: order.id,
            category: 'ORDER_ISSUE',
            subject: `${kindAr} — #${order.orderNumber}`,
            message: reasonSummary,
            priority: 'HIGH',
            status: 'OPEN',
          })
          .catch(() => {});
      }

      const userIds: number[] = [];
      const [cust] = await db.select().from(customers).where(eq(customers.id, order.customerId)).limit(1);
      if (cust?.userId) userIds.push(cust.userId);
      if (order.driverId && req.authUser!.roleCode !== 'DRIVER') {
        const [drv] = await db.select().from(drivers).where(eq(drivers.id, order.driverId)).limit(1);
        if (drv?.userId) userIds.push(drv.userId);
      }
      const adminRecipients = await resolveAdminRecipients().catch(() => []);
      for (const a of adminRecipients) userIds.push(a.userId);

      const titleAr = `تنبيه تأخير مباشر — #${order.orderNumber}`;
      const titleEn = `Live Delay Alert — #${order.orderNumber}`;
      const bodyAr = `تم رصد ${kindAr}؛ الوقت الإضافي المتوقع ~${extraMinutes} دقيقة.${note ? ` (${note})` : ''}${safePhotoUrl ? ' · مع صورة مرفقة' : ''}`;
      const bodyEn = `${kindEn} reported; estimated +${extraMinutes} mins.${note ? ` (${note})` : ''}${safePhotoUrl ? ' · photo attached' : ''}`;

      if (userIds.length > 0) {
        const uniq = [...new Set(userIds)];
        await db.insert(notifications).values(
          uniq.map((uid) => ({
            userId: uid,
            titleAr,
            titleEn,
            bodyAr,
            bodyEn,
            type: 'DELAY_ALERT',
          })),
        );
        void dispatchFcmPushToUsers({
          userIds: uniq,
          title: titleAr,
          body: bodyAr,
          data: {
            type: 'DELAY_ALERT',
            orderId: order.id,
            kind,
            ...(safePhotoUrl ? { photoUrl: safePhotoUrl } : {}),
          },
        }).catch(() => {});
      }

      wsHub.broadcast(
        'order:delay_alert',
        {
          orderId: order.id,
          orderNumber: order.orderNumber,
          kind,
          extraMinutes,
          note,
          photoUrl: safePhotoUrl || null,
          titleAr,
          titleEn,
          bodyAr,
          bodyEn,
          reportedByRole: req.authUser!.roleCode,
          reportedByName: req.authUser!.fullName,
          prepMinutes: nextPrep,
        },
        { userIds: [...new Set(userIds)], storeId: order.storeId, driverId: order.driverId },
      );

      await logAudit(
        req.authUser!.id,
        'ORDER_DELAY_ALERT',
        'ORDER',
        order.id,
        { kind, extraMinutes, note, photoUrl: safePhotoUrl || null },
        req.ip ?? '',
      );

      res.json({ ok: true, order: updatedOrder, kind, extraMinutes, photoUrl: safePhotoUrl || null });
    },
  );

  router.get(
    '/driver/earnings',
    requireAuth,
    requireRole('DRIVER', 'ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const drv = await getOrRequireDriver(req, res);
      if (!drv) return;

      const [delivered, cancelledRows, drvSettlements] = await Promise.all([
        db
          .select()
          .from(orders)
          .where(and(eq(orders.driverId, drv.id), eq(orders.status, 'DELIVERED')))
          .orderBy(desc(orders.updatedAt)),
        db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(orders)
          .where(and(eq(orders.driverId, drv.id), eq(orders.status, 'CANCELLED'))),
        db
          .select()
          .from(settlements)
          .where(and(eq(settlements.entityType, 'DRIVER'), eq(settlements.entityId, drv.id))),
      ]);

      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const startOfWeek = startOfDay - 6 * 86400000;
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

      let todayDeliveries = 0;
      let todayEarnings = 0;
      let weekEarnings = 0;
      let monthEarnings = 0;
      let totalEarnings = 0;
      let codCollected = 0;
      let codCollectedToday = 0;
      let durationSumMins = 0;
      let durationCount = 0;

      for (const o of delivered) {
        const earn = Number(o.driverEarning || 0);
        const ts = o.updatedAt.getTime();
        totalEarnings += earn;
        if (ts >= startOfDay) {
          todayDeliveries += 1;
          todayEarnings += earn;
          if (o.paymentMethod === 'COD') codCollectedToday += Number(o.totalAmount || 0);
        }
        if (ts >= startOfWeek) weekEarnings += earn;
        if (ts >= startOfMonth) monthEarnings += earn;
        if (o.paymentMethod === 'COD') codCollected += Number(o.totalAmount || 0);
        const mins = Math.max(1, Math.round((ts - o.createdAt.getTime()) / 60000));
        if (Number.isFinite(mins)) {
          durationSumMins += mins;
          durationCount += 1;
        }
      }

      const settledAmount = drvSettlements
        .filter((s) => s.status === 'PAID')
        .reduce((acc, s) => acc + Number(s.netPayout || 0), 0);
      const pendingSettlementAmount = drvSettlements
        .filter((s) => s.status === 'PENDING')
        .reduce((acc, s) => acc + Number(s.netPayout || 0), 0);

      const defaults = await getPlatformDeliveryDefaults();
      const dailyMission = computeDriverDailyMission(todayDeliveries, defaults.currencyCode);

      res.json({
        totalDeliveries: drv.totalDeliveries,
        todayDeliveries,
        cancelledCount: cancelledRows[0]?.cnt ?? 0,
        avgDeliveryMinutes: durationCount > 0 ? Math.round(durationSumMins / durationCount) : 0,
        todayEarnings: Number(todayEarnings.toFixed(2)),
        weekEarnings: Number(weekEarnings.toFixed(2)),
        monthEarnings: Number(monthEarnings.toFixed(2)),
        totalEarnings: Number(totalEarnings.toFixed(2)),
        codCollected: Number(codCollected.toFixed(2)),
        codCollectedToday: Number(codCollectedToday.toFixed(2)),
        settledAmount: Number(settledAmount.toFixed(2)),
        pendingSettlementAmount: Number(pendingSettlementAmount.toFixed(2)),
        dailyMission,
        deliveries: delivered,
      });
    },
  );

  // ---------------------------------------------------------------------------
  // 8. ADMIN & DESKTOP CONSOLE ROUTES (SUPER_ADMIN / ADMIN ONLY)
  // ---------------------------------------------------------------------------
  router.get(
    '/admin/dashboard',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (_req, res) => {
      // Backfill missing driver profile rows for any real user whose role is DRIVER/COURIER
      const driverRoleUsers = await db
        .select({ userId: users.id, roleCode: roles.code })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(inArray(roles.code, ['DRIVER', 'COURIER']));
      if (driverRoleUsers.length > 0) {
        const existingDrvUserRows = await db.select({ userId: drivers.userId }).from(drivers);
        const existingDrvUserIds = new Set(existingDrvUserRows.map((d) => d.userId));
        const missing = driverRoleUsers.filter((u) => !existingDrvUserIds.has(u.userId));
        if (missing.length > 0) {
          const [defaultZone] = await db.select().from(deliveryZones).limit(1);
          for (const u of missing) {
            await db.insert(drivers).values({
              userId: u.userId,
              zoneId: defaultZone?.id ?? null,
              vehicleType: 'MOTORCYCLE',
              plateNumber: '',
              nationalId: '',
              verificationStatus: 'PENDING',
              isOnline: false,
            }).catch(() => {});
          }
        }
      }

      const [orderStatsRows, allOrders, allStores, allMerchants, allDrivers, allZones, recentLogs, recentDocs, productAgg] = await Promise.all([
        db
          .select({
            totalOrders: sql<number>`count(*)::int`,
            activeOrders: sql<number>`count(*) filter (where ${orders.status} not in ('DELIVERED', 'CANCELLED', 'REJECTED'))::int`,
            deliveredOrders: sql<number>`count(*) filter (where ${orders.status} = 'DELIVERED')::int`,
            totalRevenue: sql<string>`coalesce(sum(case when ${orders.status} = 'DELIVERED' then ${orders.totalAmount} else 0 end), 0)`,
            totalCommission: sql<string>`coalesce(sum(case when ${orders.status} = 'DELIVERED' then ${orders.commissionAmount} else 0 end), 0)`,
          })
          .from(orders),
        db.select().from(orders).orderBy(desc(orders.createdAt)).limit(50),
        db.select().from(stores),
        db.select().from(merchants).orderBy(desc(merchants.id)),
        db
          .select({
            driver: drivers,
            fullName: users.fullName,
            email: users.email,
            phone: users.phone,
            userIsActive: users.isActive,
            userCreatedAt: users.createdAt,
          })
          .from(drivers)
          .innerJoin(users, eq(drivers.userId, users.id))
          .orderBy(desc(drivers.id)),
        db.select().from(deliveryZones).orderBy(deliveryZones.id),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(25),
        db.select().from(documents).orderBy(desc(documents.createdAt)).limit(500),
        db
          .select({
            storeId: products.storeId,
            cnt: sql<number>`count(*)::int`,
          })
          .from(products)
          .groupBy(products.storeId),
      ]);

      const uploadFilenames = Array.from(
        new Set(
          recentDocs
            .map((d) => String(d.fileUrl || '').trim())
            .filter((u) => u.startsWith('/api/uploads/'))
            .map((u) => u.slice('/api/uploads/'.length).split('?')[0]),
        ),
      );
      const uploadRows =
        uploadFilenames.length > 0
          ? await db
              .select({ filename: uploads.filename, mimeType: uploads.mimeType })
              .from(uploads)
              .where(inArray(uploads.filename, uploadFilenames))
          : [];
      const uploadMimeMap = new Map(uploadRows.map((u) => [u.filename, u.mimeType]));
      const docsWithMime = recentDocs.map((d) => {
        const rawUrl = String(d.fileUrl || '').trim();
        const fname = rawUrl.startsWith('/api/uploads/') ? rawUrl.slice('/api/uploads/'.length).split('?')[0] : '';
        return {
          ...d,
          mimeType: fname ? uploadMimeMap.get(fname) ?? null : null,
        };
      });
      const zoneMap = new Map(allZones.map((z) => [z.id, z]));

      const ownerUserIds = Array.from(
        new Set(
          allMerchants
            .map((m) => m.ownerUserId)
            .filter((id): id is number => id != null && Number.isInteger(id) && id > 0),
        ),
      );
      const ownerRows =
        ownerUserIds.length > 0
          ? await db
              .select({ id: users.id, fullName: users.fullName, email: users.email, phone: users.phone })
              .from(users)
              .where(inArray(users.id, ownerUserIds))
          : [];
      const ownerMap = new Map(ownerRows.map((u) => [u.id, u]));
      const productCountMap = new Map(productAgg.map((p) => [p.storeId, p.cnt]));

      const enrichedMerchants = allMerchants.map((m) => {
        const owner = m.ownerUserId ? ownerMap.get(m.ownerUserId) : undefined;
        const mStores = allStores.filter((s) => s.merchantId === m.id);
        const mDocs = groupMerchantDocuments(docsWithMime, m.id, m.ownerUserId);
        const productsCount = mStores.reduce((sum, st) => sum + (productCountMap.get(st.id) ?? 0), 0);
        return {
          ...m,
          ownerName: owner?.fullName ?? '',
          ownerEmail: owner?.email ?? '',
          ownerPhone: owner?.phone ?? '',
          stores: mStores.map((st) => ({
            id: st.id,
            nameAr: st.nameAr,
            nameEn: st.nameEn,
            slug: st.slug,
            type: st.type,
            city: st.city,
            district: st.district,
            addressText: st.addressText,
            isOpen: st.isOpen,
            isTemporarilyClosed: st.isTemporarilyClosed,
          })),
          productsCount,
          documents: mDocs,
        };
      });

      const orderStats = orderStatsRows[0] ?? {
        totalOrders: 0,
        activeOrders: 0,
        deliveredOrders: 0,
        totalRevenue: '0',
        totalCommission: '0',
      };
      const totalRevenue = Number(orderStats.totalRevenue || 0);
      const totalCommission = Number(orderStats.totalCommission || 0);

      const livePresence = wsHub.getPresenceSummary();
      res.json({
        kpis: {
          totalOrders: orderStats.totalOrders,
          activeOrders: orderStats.activeOrders,
          deliveredOrders: orderStats.deliveredOrders,
          totalRevenue: Number(totalRevenue.toFixed(2)),
          totalCommission: Number(totalCommission.toFixed(2)),
          totalStores: allStores.length,
          pendingMerchants: allMerchants.filter((m) => m.verificationStatus === 'PENDING').length,
          totalDrivers: allDrivers.length,
          onlineDrivers: allDrivers.filter((d) => d.driver.isOnline).length,
          connectedDrivers: livePresence.drivers,
          connectedUsers: livePresence.uniqueUsers,
          pendingDrivers: allDrivers.filter((d) => d.driver.verificationStatus === 'PENDING').length,
        },
        livePresence,
        orders: allOrders.slice(0, 50),
        stores: allStores,
        merchants: enrichedMerchants,
        drivers: allDrivers.map((d) => {
          const zone = d.driver.zoneId ? zoneMap.get(d.driver.zoneId) : undefined;
          const driverDocs = groupDriverDocuments(docsWithMime, d.driver.id, d.driver.userId).map((doc) => ({
            ...doc,
            ownerName: d.fullName,
            ownerEmail: d.email,
            ownerPhone: d.phone,
            entityNameAr: d.fullName,
            entityNameEn: d.fullName,
            crNumber: d.driver.nationalId || d.driver.plateNumber || '',
          }));
          return {
            ...d.driver,
            fullName: d.fullName,
            email: d.email,
            phone: d.phone,
            userIsActive: d.userIsActive,
            userCreatedAt: d.userCreatedAt,
            zoneNameAr: zone?.nameAr ?? '',
            zoneCity: zone?.city ?? '',
            wsConnected: livePresence.connectedDriverIds.includes(d.driver.id),
            lastSeenAt: wsHub.getLastSeenAt(d.driver.userId),
            documents: driverDocs,
          };
        }),
        zones: allZones,
        documents: docsWithMime,
        auditLogs: recentLogs,
      });
    },
  );

  router.get(
    '/admin/stores/:storeId/catalog',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const storeId = parsePositiveId(req.params.storeId);
      if (!storeId) {
        res.status(400).json({ error: 'Invalid store ID', errorAr: 'معرف المتجر غير صالح' });
        return;
      }
      const [storeRow] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
      if (!storeRow) {
        res.status(404).json({ error: 'Store not found', errorAr: 'المتجر غير موجود' });
        return;
      }
      const [merchantRows, storeCategories, storeProducts, orderCountRows] = await Promise.all([
        db.select().from(merchants).where(eq(merchants.id, storeRow.merchantId)).limit(1),
        db.select().from(categories).where(eq(categories.storeId, storeId)).orderBy(categories.sortOrder, categories.id),
        db.select().from(products).where(eq(products.storeId, storeId)).orderBy(products.id),
        db.select({ cnt: sql<number>`count(*)::int` }).from(orders).where(eq(orders.storeId, storeId)),
      ]);
      res.json({
        store: storeRow,
        merchant: merchantRows[0] ?? null,
        categories: storeCategories,
        products: storeProducts,
        ordersCount: orderCountRows[0]?.cnt ?? 0,
      });
    },
  );

  router.get('/admin/users', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        phone: users.phone,
        isActive: users.isActive,
        preferredLang: users.preferredLang,
        createdAt: users.createdAt,
        roleCode: roles.code,
        roleNameAr: roles.nameAr,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(desc(users.id));
    const livePresence = wsHub.getPresenceSummary();
    const connectedSet = new Set(livePresence.connectedUserIds);
    res.json({
      users: rows.map((u) => ({
        ...u,
        wsConnected: connectedSet.has(u.id),
        lastSeenAt: wsHub.getLastSeenAt(u.id),
      })),
      livePresence,
    });
  });

  router.patch('/admin/users/:id', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const targetId = parsePositiveId(req.params.id);
    if (!targetId) {
      res.status(400).json({ error: 'Invalid user ID' });
      return;
    }

    const [targetRow] = await db
      .select({ id: users.id, roleCode: roles.code, isActive: users.isActive })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.id, targetId))
      .limit(1);

    if (!targetRow) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const body = req.body as { isActive?: boolean; roleCode?: string };
    const isActorSuperAdmin = req.authUser!.roleCode === 'SUPER_ADMIN';

    if (targetRow.roleCode === 'SUPER_ADMIN' && !isActorSuperAdmin) {
      res.status(403).json({ error: 'Only SUPER_ADMIN may modify a SUPER_ADMIN account' });
      return;
    }
    if (body.isActive === false && targetId === req.authUser!.id) {
      res.status(400).json({ error: 'Cannot deactivate your own account', errorAr: 'لا يمكنك تعطيل حسابك النشط' });
      return;
    }

    const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (typeof body.isActive === 'boolean') updates.isActive = body.isActive;
    if (body.roleCode) {
      const normalizedRole = body.roleCode.trim().toUpperCase();
      if (normalizedRole === 'SUPER_ADMIN' && !isActorSuperAdmin) {
        res.status(403).json({ error: 'Only SUPER_ADMIN may assign SUPER_ADMIN role' });
        return;
      }
      const [r] = await db.select().from(roles).where(eq(roles.code, normalizedRole)).limit(1);
      if (!r) {
        res.status(400).json({ error: `Unknown roleCode: ${normalizedRole}` });
        return;
      }
      updates.roleId = r.id;
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, targetId))
      .returning({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        phone: users.phone,
        roleId: users.roleId,
        isActive: users.isActive,
        preferredLang: users.preferredLang,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      });

    if (body.isActive === false) {
      await db.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.userId, targetId), isNull(sessions.revokedAt)));
      await db.update(drivers).set({ isOnline: false }).where(eq(drivers.userId, targetId)).catch(() => {});
      wsHub.disconnectUser(targetId, 'Account suspended by administrator');
    }

    if (body.roleCode) {
      const normalizedRole = body.roleCode.trim().toUpperCase();
      const defaults = await getPlatformDeliveryDefaults();
      if (normalizedRole === 'DRIVER' || normalizedRole === 'COURIER') {
        const [existingDrv] = await db.select().from(drivers).where(eq(drivers.userId, targetId)).limit(1);
        if (!existingDrv) {
          const [defaultZone] = await db.select().from(deliveryZones).limit(1);
          await db.insert(drivers).values({
            userId: targetId,
            zoneId: defaultZone?.id ?? null,
            vehicleType: 'MOTORCYCLE',
            plateNumber: '',
            nationalId: '',
            verificationStatus: 'PENDING',
            isOnline: false,
          }).catch(() => {});
        }
        const [existingWal] = await db.select().from(wallets).where(eq(wallets.userId, targetId)).limit(1);
        if (!existingWal) {
          await db.insert(wallets).values({ userId: targetId, currencyCode: defaults.currencyCode, balance: '0.00' }).catch(() => {});
        }
      } else if (normalizedRole === 'CUSTOMER') {
        const [existingCust] = await db.select().from(customers).where(eq(customers.userId, targetId)).limit(1);
        if (!existingCust) {
          await db.insert(customers).values({ userId: targetId, loyaltyPoints: 0 }).catch(() => {});
        }
        const [existingWal] = await db.select().from(wallets).where(eq(wallets.userId, targetId)).limit(1);
        if (!existingWal) {
          await db.insert(wallets).values({ userId: targetId, currencyCode: defaults.currencyCode, balance: '0.00' }).catch(() => {});
        }
      }
    }

    wsHub.broadcast('user:updated', { userId: targetId, isActive: updated?.isActive, roleCode: body.roleCode?.toUpperCase() }, {});
    wsHub.schedulePresenceBroadcast();
    await logAudit(req.authUser!.id, 'USER_UPDATED_BY_ADMIN', 'USER', targetId, updates, req.ip ?? '');
    res.json({ user: updated });
  });

  router.get('/admin/zones', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
    const list = await db.select().from(deliveryZones).orderBy(deliveryZones.id);
    res.json({ zones: list });
  });

  router.post('/admin/zones', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const body = req.body as {
      nameAr?: string;
      nameEn?: string;
      country?: string;
      city?: string;
      district?: string;
      currencyCode?: string;
      centerLat?: number;
      centerLng?: number;
      radiusKm?: number;
      baseFee?: number;
      perKmFee?: number;
    };
    if (!body.nameAr?.trim() || !Number.isFinite(Number(body.centerLat)) || !Number.isFinite(Number(body.centerLng))) {
      res.status(400).json({ error: 'Zone name and coordinates are required' });
      return;
    }
    const defaults = await getPlatformDeliveryDefaults();
    const [created] = await db
      .insert(deliveryZones)
      .values({
        nameAr: body.nameAr.trim(),
        nameEn: (body.nameEn || body.nameAr).trim(),
        country: (body.country || defaults.countryNameAr).trim(),
        city: (body.city || defaults.defaultCity).trim(),
        district: (body.district || '').trim(),
        currencyCode: (body.currencyCode || defaults.currencyCode).trim().toUpperCase(),
        centerLat: Number(body.centerLat),
        centerLng: Number(body.centerLng),
        radiusKm: Number(body.radiusKm) || 18,
        baseFee: (Number(body.baseFee) || defaults.baseDeliveryFee).toFixed(2),
        perKmFee: (Number(body.perKmFee) || defaults.extraPerKmFee).toFixed(2),
        isActive: true,
      })
      .returning();

    await logAudit(req.authUser!.id, 'DELIVERY_ZONE_CREATED', 'ZONE', created.id, { nameAr: created.nameAr }, req.ip ?? '');
    res.status(201).json({ zone: created });
  });

  router.post(
    '/admin/merchants/:id/verify',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const merchantId = parsePositiveId(req.params.id);
      if (!merchantId) {
        res.status(400).json({ error: 'Invalid merchant ID' });
        return;
      }
      const body = (req.body || {}) as { status?: string; note?: string; approveDocuments?: boolean };
      const status = body.status === 'REJECTED' ? 'REJECTED' : 'APPROVED';
      const reviewNote = String(body.note || '').trim().slice(0, 400);

      const [updated] = await db
        .update(merchants)
        .set({
          verificationStatus: status,
          ...(status === 'APPROVED' ? { isOpen: true } : { isOpen: false }),
        })
        .where(eq(merchants.id, merchantId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Merchant not found', errorAr: 'المتجر غير موجود' });
        return;
      }

      let updatedStores = await db.select().from(stores).where(eq(stores.merchantId, merchantId));
      let approvedDocsCount = 0;

      if (status === 'APPROVED') {
        updatedStores = await db
          .update(stores)
          .set({ isOpen: true, isTemporarilyClosed: false, closureReason: '' })
          .where(eq(stores.merchantId, merchantId))
          .returning();

        if (body.approveDocuments !== false) {
          const approvedDocs = await db
            .update(documents)
            .set({
              status: 'APPROVED',
              reviewedAt: new Date(),
              reviewedByUserId: req.authUser!.id,
              ...(reviewNote ? { reviewNote } : {}),
            })
            .where(
              and(
                eq(documents.entityType, 'MERCHANT'),
                eq(documents.entityId, merchantId),
                eq(documents.status, 'PENDING'),
              ),
            )
            .returning();
          approvedDocsCount = approvedDocs.length;
        }
      }

      let remediationReports: Awaited<ReturnType<typeof remediateStoreCatalogIntegrity>> = [];
      if (status === 'APPROVED') {
        remediationReports = await remediateStoreCatalogIntegrity({
          merchantId,
          actorUserId: req.authUser!.id,
          ipAddress: req.ip ?? '',
          reason: 'MERCHANT_VERIFICATION_APPROVED',
          ensureOpenFlags: true,
        }).catch(() => []);
        updatedStores = await db.select().from(stores).where(eq(stores.merchantId, merchantId));
      }

      if (updated.ownerUserId) {
        await dispatchDomainNotification({
          eventType: 'MERCHANT_VERIFICATION_STATUS',
          recipients: [{ userId: updated.ownerUserId, roleCode: 'MERCHANT' }],
          titleAr: `تحديث اعتماد المتجر: ${status === 'APPROVED' ? 'مقبول' : 'مرفوض'}`,
          titleEn: `Merchant Verification Status: ${status}`,
          bodyAr:
            reviewNote ||
            (status === 'APPROVED'
              ? 'تم اعتماد متجرك في وِصَال بنجاح وأصبح متاحاً لاستقبال الطلبات فوراً.'
              : 'تم رفض طلب اعتماد المتجر، يرجى مراجعة المستندات وإعادة الإرسال.'),
          bodyEn:
            reviewNote ||
            (status === 'APPROVED'
              ? 'Your store has been approved on WESAL and is now live for orders.'
              : 'Your store verification was rejected. Please review KYC documents.'),
          entityType: 'KYC',
          entityId: merchantId,
          targetRoute: '/documents',
          idempotencyKey: `MERCH_VERIFY:${merchantId}:${status}:${Date.now()}`,
          actorRole: req.authUser!.roleCode,
        });
      }

      await logAudit(
        req.authUser!.id,
        `MERCHANT_${status}`,
        'MERCHANT',
        merchantId,
        {
          status,
          reviewNote,
          approvedDocsCount,
          storeCount: updatedStores.length,
          remediatedCount: remediationReports.filter((r) => r.remediated).length,
        },
        req.ip ?? '',
      );

      wsHub.broadcast(
        'catalog:updated',
        {
          merchantId,
          storeIds: updatedStores.map((s) => s.id),
          status,
          storeNameAr: updated.nameAr,
          storeNameEn: updated.nameEn,
        },
        { publicEvent: true },
      );
      wsHub.broadcast(
        'kyc:updated',
        { entityType: 'MERCHANT', entityId: merchantId, status },
        { userIds: updated.ownerUserId ? [updated.ownerUserId] : [] },
      );
      res.json({ merchant: updated, stores: updatedStores, approvedDocsCount, remediation: remediationReports });
    },
  );

  router.get(
    '/admin/merchants/:id/ownership-audit',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const merchantId = parsePositiveId(req.params.id);
      if (!merchantId) {
        res.status(400).json({ error: 'Invalid merchant ID', errorAr: 'معرّف التاجر غير صالح' });
        return;
      }
      const [merchant] = await db.select().from(merchants).where(eq(merchants.id, merchantId)).limit(1);
      if (!merchant) {
        res.status(404).json({ error: 'Merchant not found', errorAr: 'التاجر غير موجود' });
        return;
      }
      const [ownerRows, merchantStores, merchantDocs] = await Promise.all([
        merchant.ownerUserId
          ? db
              .select({
                id: users.id,
                email: users.email,
                fullName: users.fullName,
                phone: users.phone,
                isActive: users.isActive,
                roleCode: roles.code,
              })
              .from(users)
              .innerJoin(roles, eq(users.roleId, roles.id))
              .where(eq(users.id, merchant.ownerUserId))
              .limit(1)
          : Promise.resolve([]),
        db.select().from(stores).where(eq(stores.merchantId, merchantId)),
        db.select({ id: documents.id, status: documents.status, docType: documents.docType }).from(documents).where(and(eq(documents.entityType, 'MERCHANT'), eq(documents.entityId, merchantId))),
      ]);

      const owner = ownerRows[0] ?? null;
      const storeIds = merchantStores.map((s) => s.id);
      const [catCounts, prodCounts, ordCounts] =
        storeIds.length > 0
          ? await Promise.all([
              db.select({ storeId: categories.storeId, cnt: sql<number>`count(*)::int` }).from(categories).where(inArray(categories.storeId, storeIds)).groupBy(categories.storeId),
              db.select({ storeId: products.storeId, cnt: sql<number>`count(*)::int` }).from(products).where(inArray(products.storeId, storeIds)).groupBy(products.storeId),
              db.select({ storeId: orders.storeId, cnt: sql<number>`count(*)::int` }).from(orders).where(inArray(orders.storeId, storeIds)).groupBy(orders.storeId),
            ])
          : [[], [], []];

      const conflictFlags: string[] = [];
      if (!owner) conflictFlags.push('OWNER_MISSING');
      else {
        if (!owner.isActive) conflictFlags.push('OWNER_INACTIVE');
        if (!['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(owner.roleCode)) {
          conflictFlags.push('OWNER_ROLE_MISMATCH');
        }
        if (owner.phone) {
          const { rawDigits, localDigits } = extractPhoneDigitsVariants(owner.phone);
          if (localDigits.length >= 7) {
            const sharedPhoneUsers = await db
              .select({ id: users.id })
              .from(users)
              .where(
                sql`(
                  regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g') = ${rawDigits}
                  OR regexp_replace(regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g'), '^(00967|967|0)', '') = ${localDigits}
                )`,
              );
            if (sharedPhoneUsers.length > 1) conflictFlags.push('SHARED_PHONE_ACROSS_USERS');
          }
        }
      }
      if (merchant.crNumber?.trim()) {
        const dupCr = await db
          .select({ id: merchants.id })
          .from(merchants)
          .where(and(eq(merchants.crNumber, merchant.crNumber.trim()), sql`${merchants.id} <> ${merchantId}`));
        if (dupCr.length > 0) conflictFlags.push('DUPLICATE_CR_NUMBER');
      }
      if (merchantStores.length === 0) conflictFlags.push('NO_STORES');
      const totalProducts = prodCounts.reduce((acc, r) => acc + r.cnt, 0);
      if (merchant.verificationStatus === 'APPROVED' && merchantStores.length > 0 && totalProducts === 0) {
        conflictFlags.push('EMPTY_APPROVED_STORE');
      }

      res.json({
        merchant: {
          id: merchant.id,
          nameAr: merchant.nameAr,
          nameEn: merchant.nameEn,
          crNumber: merchant.crNumber,
          verificationStatus: merchant.verificationStatus,
          isOpen: merchant.isOpen,
          ownerUserId: merchant.ownerUserId,
        },
        owner,
        stores: merchantStores.map((st) => ({
          id: st.id,
          nameAr: st.nameAr,
          slug: st.slug,
          city: st.city,
          isOpen: st.isOpen,
          isTemporarilyClosed: st.isTemporarilyClosed,
          categoriesCount: catCounts.find((c) => c.storeId === st.id)?.cnt ?? 0,
          productsCount: prodCounts.find((p) => p.storeId === st.id)?.cnt ?? 0,
          ordersCount: ordCounts.find((o) => o.storeId === st.id)?.cnt ?? 0,
        })),
        documentsCount: merchantDocs.length,
        conflictFlags,
      });
    },
  );

  router.post(
    '/admin/merchants/:id/link-owner',
    requireAuth,
    requireRole('SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const merchantId = parsePositiveId(req.params.id);
      if (!merchantId) {
        res.status(400).json({ error: 'Invalid merchant ID', errorAr: 'معرّف التاجر غير صالح' });
        return;
      }
      const body = (req.body || {}) as { ownerEmail?: string; reason?: string };
      const ownerEmail = String(body.ownerEmail || '').trim().toLowerCase();
      const reason = String(body.reason || '').trim().slice(0, 400);
      if (!ownerEmail || !ownerEmail.includes('@') || reason.length < 5) {
        res.status(400).json({
          error: 'Exact verified ownerEmail and audit reason (min 5 chars) are required. Phone-based linking is prohibited.',
          errorAr: 'يجب إدخال البريد الإلكتروني الدقيق لمالك الحساب وسبب التعديل (5 أحرف على الأقل)؛ يُحظر الربط برقم الهاتف.',
        });
        return;
      }

      const [merchant] = await db.select().from(merchants).where(eq(merchants.id, merchantId)).limit(1);
      if (!merchant) {
        res.status(404).json({ error: 'Merchant not found', errorAr: 'التاجر غير موجود' });
        return;
      }
      const [targetUserRow] = await db
        .select({ user: users, roleCode: roles.code })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.email, ownerEmail))
        .limit(1);
      if (!targetUserRow || !targetUserRow.user.isActive) {
        res.status(404).json({ error: 'Target active user account not found', errorAr: 'حساب المالك غير موجود أو موقوف' });
        return;
      }
      if (!['MERCHANT', 'MERCHANT_STAFF'].includes(targetUserRow.roleCode)) {
        res.status(400).json({
          error: 'Target user must have MERCHANT role',
          errorAr: 'يجب أن يكون الحساب الهدف من نوع تاجر (MERCHANT)',
        });
        return;
      }
      const otherMerchants = await db
        .select({ id: merchants.id, nameAr: merchants.nameAr })
        .from(merchants)
        .where(and(eq(merchants.ownerUserId, targetUserRow.user.id), sql`${merchants.id} <> ${merchantId}`));
      if (otherMerchants.length > 0) {
        res.status(409).json({
          errorCode: 'USER_ALREADY_OWNS_MERCHANT',
          error: `This email already owns another merchant (#${otherMerchants[0].id}). Accounts are never merged automatically.`,
          errorAr: `هذا البريد مرتبط بتاجر آخر (#${otherMerchants[0].id})؛ يُحظر دمج حسابين تلقائياً.`,
        });
        return;
      }

      const prevOwnerUserId = merchant.ownerUserId;
      const [updated] = await db
        .update(merchants)
        .set({ ownerUserId: targetUserRow.user.id })
        .where(eq(merchants.id, merchantId))
        .returning();

      await logAudit(
        req.authUser!.id,
        'MERCHANT_OWNER_RELINKED',
        'MERCHANT',
        merchantId,
        { prevOwnerUserId, nextOwnerUserId: targetUserRow.user.id, ownerEmail, reason },
        req.ip ?? '',
      );

      wsHub.sendToUser(targetUserRow.user.id, 'kyc:updated', {
        entityType: 'MERCHANT',
        entityId: merchantId,
        status: updated.verificationStatus,
      });
      wsHub.sendToUser(targetUserRow.user.id, 'user:updated', {
        userId: targetUserRow.user.id,
        merchantId,
      });
      res.json({ merchant: updated, prevOwnerUserId, nextOwnerUserId: targetUserRow.user.id });
    },
  );

  router.post(
    '/admin/drivers/:id/verify',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const driverId = parsePositiveId(req.params.id);
      if (!driverId) {
        res.status(400).json({ error: 'Invalid driver ID' });
        return;
      }
      const body = (req.body as { status?: string; reason?: string }) || {};
      const rawStatus = String(body.status || 'APPROVED').toUpperCase();
      const reason = String(body.reason || '').trim().slice(0, 400);
      const allowedStatuses = ['APPROVED', 'REJECTED', 'NEEDS_MORE_INFO', 'SUSPENDED', 'PENDING'] as const;
      const status = allowedStatuses.includes(rawStatus as (typeof allowedStatuses)[number]) ? rawStatus : 'APPROVED';

      const [updated] = await db
        .update(drivers)
        .set({
          verificationStatus: status,
          ...(status !== 'APPROVED' ? { isOnline: false } : {}),
        })
        .where(eq(drivers.id, driverId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Driver not found', errorAr: 'المندوب غير موجود' });
        return;
      }

      let approvedDocsCount = 0;
      if (status === 'APPROVED') {
        const [approvedDocs] = await Promise.all([
          db
            .update(documents)
            .set({
              status: 'APPROVED',
              reviewedAt: new Date(),
              reviewedByUserId: req.authUser!.id,
            })
            .where(
              and(
                eq(documents.entityType, 'DRIVER'),
                eq(documents.entityId, driverId),
                eq(documents.status, 'PENDING'),
              ),
            )
            .returning(),
          updated.userId
            ? db.update(users).set({ isActive: true, updatedAt: new Date() }).where(eq(users.id, updated.userId))
            : Promise.resolve(),
          updated.userId ? ensureWalletForUser(updated.userId).catch(() => null) : Promise.resolve(null),
        ]);
        approvedDocsCount = approvedDocs.length;
      }

      if (updated.userId) {
        await dispatchDomainNotification({
          eventType: 'DRIVER_VERIFICATION_STATUS',
          recipients: [{ userId: updated.userId, roleCode: 'DRIVER' }],
          titleAr: `تحديث حالة اعتماد المندوب: ${status === 'APPROVED' ? 'مقبول' : status}`,
          titleEn: `Courier Account Status: ${status}`,
          bodyAr:
            status === 'APPROVED'
              ? 'تم اعتماد حسابك كمندوب بنجاح! يمكنك الآن الاتصال واستقبال طلبات التوصيل.'
              : reason
                ? `تم تحديث حالة حسابك إلى (${status}) — السبب: ${reason}`
                : `تم تحديث حالة حسابك إلى (${status})، يرجى مراجعة صفحة التوثيق.`,
          bodyEn:
            status === 'APPROVED'
              ? 'Your courier account is approved. You can now go online and accept delivery tasks.'
              : reason
                ? `Your courier account status is now (${status}) — Reason: ${reason}`
                : `Your courier account status is now (${status}). Please review KYC requirements.`,
          entityType: 'KYC',
          entityId: driverId,
          targetRoute: '/documents',
          idempotencyKey: `DRV_VERIFY:${driverId}:${status}:${Date.now()}`,
          actorRole: req.authUser!.roleCode,
        });
      }

      wsHub.broadcast(
        'kyc:updated',
        { entityType: 'DRIVER', entityId: driverId, status, reason, entityUpdated: true, approvedDocsCount },
        { userIds: updated.userId ? [updated.userId] : [], driverId },
      );
      if (updated.userId) {
        wsHub.broadcast(
          'user:updated',
          { userId: updated.userId, driverId, verificationStatus: status, reason, isOnline: updated.isOnline },
          { userIds: [updated.userId], driverId },
        );
      }
      wsHub.schedulePresenceBroadcast();

      await logAudit(req.authUser!.id, `DRIVER_${status}`, 'DRIVER', driverId, { status, reason, approvedDocsCount }, req.ip ?? '');
      res.json({ driver: updated, approvedDocsCount, reason });
    },
  );

  router.post(
    '/admin/orders/:id/reassign',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const orderId = parsePositiveId(req.params.id);
      if (!orderId) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }
      const body = req.body as { driverId?: number; directAssign?: boolean };
      const driverId = body?.driverId ? Number(body.driverId) : undefined;
      const directAssign = Boolean(body?.directAssign && driverId);
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      const offer = await dispatchOrderToNextDriver(orderId, driverId, {
        force: true,
        directAssign,
        initiatedByUserId: req.authUser!.id,
        initiatedByRole: req.authUser!.roleCode,
      });

      const parties = await resolveOrderPartyRecipients({ ...order, driverId: driverId ?? order.driverId });
      const reassignRecipients = [
        ...(parties.customer ? [parties.customer] : []),
        ...(parties.driver ? [parties.driver] : []),
        ...parties.merchantStaff,
      ];
      if (reassignRecipients.length > 0) {
        await dispatchDomainNotification({
          eventType: 'DRIVER_REASSIGNED',
          recipients: reassignRecipients,
          titleAr: `إعادة توجيه المندوب للطلب #${order.orderNumber}`,
          titleEn: `Courier Reassigned — #${order.orderNumber}`,
          bodyAr: `قامت الإدارة بتحديث توجيه المندوب للطلب #${order.orderNumber}.`,
          bodyEn: `Operations updated driver dispatch for order #${order.orderNumber}.`,
          entityType: 'ORDER',
          entityId: orderId,
          targetRoute: `/orders/${orderId}`,
          idempotencyKey: `REASSIGN:${orderId}:${driverId ?? 'AUTO'}:${Date.now()}`,
          actorRole: req.authUser!.roleCode,
        }).catch(() => {});
      }

      await logAudit(
        req.authUser!.id,
        'ORDER_DISPATCH_REASSIGNED',
        'ORDER',
        orderId,
        { driverId: driverId ?? null, directAssign, offerId: offer?.id ?? null },
        req.ip ?? '',
      );
      wsHub.broadcast('order:reassigned', { orderId, driverId: driverId ?? null, offerId: offer?.id ?? null, directAssign });
      res.json({ offer, directAssign });
    },
  );

  router.get(
    '/admin/dispatch/overview',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      const focusOrderId = req.query.orderId ? Number(req.query.orderId) : undefined;
      const overview = await getDispatchOverview(
        focusOrderId && Number.isInteger(focusOrderId) ? focusOrderId : undefined,
      );
      res.json(overview);
    },
  );

  router.post(
    '/admin/dispatch/mode',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const body = req.body as {
        mode?: string;
        driverOfferTimeoutSec?: number;
        maxLocationAgeMins?: number;
        retryCooldownSec?: number;
        maxAutoRetries?: number;
      };
      if (body.mode !== undefined && body.mode !== 'AUTO' && body.mode !== 'MANUAL') {
        res.status(400).json({ error: 'mode must be AUTO or MANUAL' });
        return;
      }
      const config = await setDispatchConfig(
        {
          mode: body.mode as 'AUTO' | 'MANUAL' | undefined,
          driverOfferTimeoutSec: body.driverOfferTimeoutSec,
          maxLocationAgeMins: body.maxLocationAgeMins,
          retryCooldownSec: body.retryCooldownSec,
          maxAutoRetries: body.maxAutoRetries,
        },
        req.authUser!.id,
        req.ip ?? '',
      );
      res.json({ config });
    },
  );

  router.post(
    '/admin/dispatch/orders/:id/trigger',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const orderId = parsePositiveId(req.params.id);
      if (!orderId) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }
      const body = req.body as { driverId?: number; directAssign?: boolean };
      const driverId = body?.driverId ? Number(body.driverId) : undefined;
      const offer = await dispatchOrderToNextDriver(orderId, driverId, {
        force: true,
        directAssign: Boolean(body?.directAssign && driverId),
        initiatedByUserId: req.authUser!.id,
        initiatedByRole: req.authUser!.roleCode,
      });
      res.json({
        dispatched: Boolean(offer),
        offer,
      });
    },
  );

  router.post(
    '/admin/dispatch/sweep-expired',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (_req, res) => {
      const result = await sweepExpiredOffersAndCascade();
      res.json(result);
    },
  );

  router.get('/admin/finance', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
    const [allPayments, allCommissions, allSettlements, allRefunds] = await Promise.all([
      db.select().from(payments).orderBy(desc(payments.createdAt)).limit(50),
      db.select().from(commissions).orderBy(desc(commissions.createdAt)).limit(50),
      db.select().from(settlements).orderBy(desc(settlements.createdAt)).limit(50),
      db.select().from(refunds).orderBy(desc(refunds.createdAt)).limit(50),
    ]);
    res.json({ payments: allPayments, commissions: allCommissions, settlements: allSettlements, refunds: allRefunds });
  });

  router.post('/admin/finance/settlements', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const body = req.body as {
      entityType?: string;
      entityId?: number;
      merchantId?: number;
      driverId?: number;
      totalGross?: number;
      totalCommission?: number;
    };
    const entityType = body.entityType === 'DRIVER' || body.driverId ? 'DRIVER' : 'MERCHANT';
    const entityId = Number(entityType === 'DRIVER' ? body.driverId || body.entityId : body.merchantId || body.entityId);
    if (!entityId) {
      res.status(400).json({ error: 'merchantId or driverId is required' });
      return;
    }
    const gross = Number(body.totalGross || 0);
    const comm = Number(body.totalCommission || 0);
    const net = Math.max(0, gross - comm);

    const [created] = await db
      .insert(settlements)
      .values({
        merchantId: entityType === 'MERCHANT' ? entityId : null,
        entityType,
        entityId,
        periodStart: new Date(Date.now() - 7 * 86400000),
        periodEnd: new Date(),
        totalGross: gross.toFixed(2),
        totalCommission: comm.toFixed(2),
        netPayout: net.toFixed(2),
        status: 'PAID',
        paidAt: new Date(),
      })
      .returning();

    await logAudit(req.authUser!.id, 'SETTLEMENT_PAID', 'SETTLEMENT', created.id, { entityType, entityId, netPayout: created.netPayout }, req.ip ?? '');
    res.status(201).json({ settlement: created });
  });

  router.post('/admin/finance/refunds', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const body = req.body as { orderId?: number; amount?: number; reason?: string };
    const orderId = Number(body.orderId);
    const amount = Number(body.amount);
    if (!orderId || !body.reason?.trim()) {
      res.status(400).json({ error: 'orderId and reason are required' });
      return;
    }

    const [payment] = await db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1);
    if (!payment) {
      res.status(404).json({ error: 'Payment record not found' });
      return;
    }

    const [agg] = await db
      .select({ total: sql<string>`coalesce(sum(${refunds.amount}), 0)::text` })
      .from(refunds)
      .where(and(eq(refunds.orderId, orderId), eq(refunds.status, 'PROCESSED')));
    const alreadyRefunded = Number(agg?.total ?? 0);

    const valid = validateRefundAmount(Number(payment.amount), alreadyRefunded, amount, payment.currency || 'YER');
    if (!valid.valid) {
      res.status(400).json({ error: valid.reasonEn, errorAr: valid.reasonAr });
      return;
    }

    const [refund] = await db.transaction(async (tx) => {
      const rows = await tx
        .insert(refunds)
        .values({
          paymentId: payment.id,
          orderId,
          amount: amount.toFixed(2),
          reason: body.reason!.trim(),
          status: 'PROCESSED',
          processedByUserId: req.authUser!.id,
        })
        .returning();

      if (alreadyRefunded + amount >= Number(payment.amount)) {
        await tx.update(payments).set({ status: 'REFUNDED' }).where(eq(payments.id, payment.id));
        await tx.update(orders).set({ paymentStatus: 'REFUNDED', updatedAt: new Date() }).where(eq(orders.id, orderId));
      }
      return rows;
    });

    await logAudit(req.authUser!.id, 'REFUND_PROCESSED', 'REFUND', refund.id, { orderId, amount }, req.ip ?? '');
    res.status(201).json({ refund });
  });

  router.get('/admin/coupons', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
    const list = await db.select().from(coupons).orderBy(desc(coupons.id));
    res.json({ coupons: list });
  });

  router.post('/admin/coupons', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const body = req.body as {
      code?: string;
      discountType?: string;
      discountValue?: number;
      minOrderAmount?: number;
      maxDiscount?: number;
      usageLimit?: number;
    };
    const discountType = body.discountType === 'FIXED' ? 'FIXED' : 'PERCENT';
    const discountValue = Number(body.discountValue);
    if (!body.code?.trim() || !Number.isFinite(discountValue) || discountValue <= 0) {
      res.status(400).json({ error: 'Valid code and discount value required', errorAr: 'يرجى إدخال كود خصم وقيمة صحيحة' });
      return;
    }
    if (discountType === 'PERCENT' && discountValue > 100) {
      res.status(400).json({ error: 'Percentage discount cannot exceed 100%', errorAr: 'نسبة الخصم لا يمكن أن تتجاوز 100%' });
      return;
    }
    const defaults = await getPlatformDeliveryDefaults();
    const defaultMaxDiscount = defaults.currencyCode === 'YER' ? 5000 : 50;
    try {
      const [created] = await db
        .insert(coupons)
        .values({
          code: body.code.trim().toUpperCase(),
          discountType,
          discountValue: discountValue.toFixed(2),
          minOrderAmount: Math.max(0, Number(body.minOrderAmount) || 0).toFixed(2),
          maxDiscount: Math.max(0, Number(body.maxDiscount) || defaultMaxDiscount).toFixed(2),
          usageLimit: Math.max(1, Number(body.usageLimit) || 500),
          expiresAt: new Date(Date.now() + 365 * 86400000),
          isActive: true,
        })
        .returning();
      await logAudit(req.authUser!.id, 'COUPON_CREATED', 'COUPON', created.id, { code: created.code }, req.ip ?? '');
      res.status(201).json({ coupon: created });
    } catch (err: any) {
      if (err?.code === '23505' || err?.cause?.code === '23505') {
        res.status(409).json({
          error: 'Coupon code already exists',
          errorCode: 'COUPON_CODE_EXISTS',
          errorAr: 'كود الخصم مستخدم مسبقاً، يرجى اختيار كود آخر.',
        });
        return;
      }
      throw err;
    }
  });

  router.get('/admin/tickets', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
    const list = await db
      .select()
      .from(supportTickets)
      .where(sql`${supportTickets.category} <> 'COMPENSATION_CLAIM'`)
      .orderBy(desc(supportTickets.createdAt));
    res.json({
      tickets: list.map((tk) => {
        const match = String(tk.message || '').match(/\[صورة مرفقة\]:\s*(\/api\/uploads\/[^\s]+|https?:\/\/[^\s]+)/);
        const photoUrl = match?.[1] && !match[1].includes('..') ? match[1] : null;
        return { ...tk, photoUrl };
      }),
    });
  });

  router.patch('/admin/tickets/:id', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const ticketId = parsePositiveId(req.params.id);
    if (!ticketId) {
      res.status(400).json({ error: 'Invalid ticket ID' });
      return;
    }
    const status = String((req.body as { status?: string })?.status || 'RESOLVED').toUpperCase();
    const [updated] = await db
      .update(supportTickets)
      .set({ status })
      .where(eq(supportTickets.id, ticketId))
      .returning();
    await logAudit(req.authUser!.id, 'TICKET_UPDATED', 'TICKET', ticketId, { status }, req.ip ?? '');
    res.json({ ticket: updated });
  });

  router.get('/admin/settings', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
    const rows = await db.select().from(platformSettings);
    res.json({ settings: rows });
  });

  router.post('/admin/settings', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const body = req.body as { key?: string; valueJson?: Record<string, unknown> };
    if (!body.key?.trim() || !body.valueJson) {
      res.status(400).json({ error: 'key and valueJson are required' });
      return;
    }
    const [saved] = await db
      .insert(platformSettings)
      .values({
        key: body.key.trim(),
        valueJson: body.valueJson,
        updatedByUserId: req.authUser!.id,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          valueJson: body.valueJson,
          updatedByUserId: req.authUser!.id,
          updatedAt: new Date(),
        },
      })
      .returning();

    await logAudit(req.authUser!.id, 'SETTING_UPDATED', 'SETTING', saved.key, body.valueJson, req.ip ?? '');
    res.json({ setting: saved });
  });

  router.put('/admin/settings', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
    const body = req.body as {
      deliveryDefaults?: Record<string, unknown>;
      companyProfile?: Record<string, unknown>;
    };

    const updatedKeys: string[] = [];
    for (const [settingKey, patch] of [
      ['delivery_defaults', body.deliveryDefaults],
      ['company_profile', body.companyProfile],
    ] as const) {
      if (!patch || typeof patch !== 'object') continue;
      const [existing] = await db.select().from(platformSettings).where(eq(platformSettings.key, settingKey)).limit(1);
      const merged = { ...((existing?.valueJson as Record<string, unknown>) ?? {}), ...patch };
      await db
        .insert(platformSettings)
        .values({
          key: settingKey,
          valueJson: merged,
          updatedByUserId: req.authUser!.id,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: { valueJson: merged, updatedByUserId: req.authUser!.id, updatedAt: new Date() },
        });
      updatedKeys.push(settingKey);
    }

    await logAudit(req.authUser!.id, 'PLATFORM_SETTINGS_SAVED', 'SETTING', updatedKeys.join(','), body, req.ip ?? '');
    res.json({ ok: true, updatedKeys });
  });

  router.get('/admin/audit-logs', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
    const logs = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
    res.json({ logs });
  });

  router.get(
    '/admin/stores/:id/integrity',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      const storeId = parsePositiveId(req.params.id);
      if (!storeId) {
        res.status(400).json({ error: 'Invalid store ID', errorAr: 'معرّف المتجر غير صالح' });
        return;
      }
      const inspection = await inspectStoreDependencies(storeId);
      if (!inspection.store) {
        res.status(404).json({ error: 'Store not found', errorAr: 'المتجر غير موجود' });
        return;
      }
      res.json(inspection);
    },
  );

  router.post(
    '/admin/catalog/remediate',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const body = (req.body || {}) as { storeId?: number; merchantId?: number };
      const storeId = body.storeId ? Number(body.storeId) : undefined;
      const merchantId = body.merchantId ? Number(body.merchantId) : undefined;

      let platformSweep = getLastAutoIntegritySweepSummary();
      if (!storeId && !merchantId) {
        platformSweep = await runAutomaticPlatformIntegritySweep({
          actorUserId: req.authUser!.id,
          ipAddress: req.ip ?? '',
          reason: 'ADMIN_MANUAL_TRIGGER',
        });
      }

      const reports = await remediateStoreCatalogIntegrity({
        storeId,
        merchantId,
        actorUserId: req.authUser!.id,
        ipAddress: req.ip ?? '',
        reason: 'ADMIN_MANUAL_TRIGGER',
      });
      res.json({
        ok: true,
        storesChecked: reports.length,
        remediatedCount: reports.filter((r) => r.remediated).length,
        reports,
        platformSweep,
      });
    },
  );

  router.post(
    '/admin/stores/:id/replace-with-catalog',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const targetStoreId = parsePositiveId(req.params.id);
      if (!targetStoreId) {
        res.status(400).json({ error: 'Invalid target store ID', errorAr: 'معرّف المتجر المستهدف غير صالح' });
        return;
      }
      const body = (req.body || {}) as {
        mode?: 'FILL_TARGET_IN_PLACE' | 'ARCHIVE_OR_DELETE_EMPTY_AND_ACTIVATE';
        catalog?: unknown;
      };
      const validation = validateVerifiedStoreCatalogPayload(body.catalog);
      if (!validation.valid || !validation.payload) {
        res.status(400).json({
          error: validation.error || 'Invalid catalog payload',
          errorAr: validation.error || 'بيانات الكتالوج المعتمدة غير صالحة',
        });
        return;
      }
      try {
        const mode =
          body.mode === 'ARCHIVE_OR_DELETE_EMPTY_AND_ACTIVATE'
            ? 'ARCHIVE_OR_DELETE_EMPTY_AND_ACTIVATE'
            : 'FILL_TARGET_IN_PLACE';
        const outcome = await replaceEmptyStoreWithVerifiedCatalog({
          targetStoreId,
          catalog: validation.payload,
          mode,
          actorUserId: req.authUser!.id,
          ipAddress: req.ip ?? '',
        });
        res.json(outcome);
      } catch (err) {
        const message = (err as Error).message || 'Failed to replace empty store';
        res.status(message.includes('not found') ? 404 : 409).json({
          error: message,
          errorAr: message,
        });
      }
    },
  );

  // Register modular enterprise routers
  registerUploadsAndExtraAuthRoutes(router);
  registerEnterpriseAddonRoutes(router);
  registerInAppCallRoutes(router);
  registerSysAdminRoutes(router);

  // Explicit JSON 404 handler so unmatched /api/* paths never fall through to SPA HTML
  router.use((req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
      errorAr: 'مسار الواجهة البرمجية المطلوب غير موجود',
    });
  });

  // Express error logger into system_errors table
  router.use(async (err: Error, req: AuthRequest, res: express.Response, _next: express.NextFunction) => {
    console.error('API Error:', err);
    try {
      await db.insert(systemErrors).values({
        route: req.originalUrl.slice(0, 250),
        method: req.method,
        statusCode: 500,
        message: String(err.message || 'Internal server error').slice(0, 500),
        userId: req.authUser?.id ?? null,
      });
      void notifySystemErrorToAdmins({
        route: req.originalUrl.slice(0, 250),
        method: req.method,
        statusCode: 500,
        message: String(err.message || 'Internal server error').slice(0, 500),
      }).catch(() => {});
    } catch {
      // ignore error logging failure
    }
    res.status(500).json({ error: 'Internal server error', errorAr: 'حدث خطأ غير متوقع في الخادم' });
  });

  return router;
}
