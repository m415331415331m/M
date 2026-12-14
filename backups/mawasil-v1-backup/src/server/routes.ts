import { Router, type Response } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  addresses,
  auditLogs,
  branches,
  categories,
  commissions,
  coupons,
  courierLocations,
  couriers,
  customers,
  deliveries,
  documents,
  inventory,
  merchants,
  notifications,
  orderItems,
  orderStatusHistory,
  orders,
  payments,
  platformSettings,
  products,
  profiles,
  promotions,
  refunds,
  reviews,
  roles,
  settlements,
  supportTickets,
} from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { ensureSeeded } from './seed.ts';
import { wsHub } from './wsHub.ts';
import { calculateDistanceKm, isWithinDeliveryZone } from '../core/geo.ts';
import { calculateOrderPricing, validateRefundAmount } from '../core/pricingEngine.ts';
import { validateOrderTransition, type ActorRole, type OrderStatus } from '../core/orderEngine.ts';

const OWNER_ADMIN_EMAIL = 'saeed.mamri2017@gmail.com';

async function syncAuthenticatedProfile(uid: string, email: string, name?: string) {
  await ensureSeeded();
  const allRoles = await db.select().from(roles);
  const roleByCode = Object.fromEntries(allRoles.map((r) => [r.code, r]));

  const existing = await db.select().from(profiles).where(eq(profiles.uid, uid)).limit(1);
  if (existing[0]) {
    const [updated] = await db
      .update(profiles)
      .set({ email, updatedAt: new Date() })
      .where(eq(profiles.uid, uid))
      .returning();
    const roleRow = allRoles.find((r) => r.id === updated.roleId);
    return { profile: updated, roleCode: (roleRow?.code ?? 'CUSTOMER') as ActorRole };
  }

  const initialRoleCode: ActorRole = email.toLowerCase() === OWNER_ADMIN_EMAIL ? 'SUPER_ADMIN' : 'CUSTOMER';
  const roleId = roleByCode[initialRoleCode]?.id ?? allRoles[0].id;

  const [created] = await db
    .insert(profiles)
    .values({
      uid,
      email,
      fullName: name || email.split('@')[0] || 'MAWASIL User',
      roleId,
      preferredLang: 'ar',
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: { email, updatedAt: new Date() },
    })
    .returning();

  await db
    .insert(customers)
    .values({ profileId: created.id, loyaltyPoints: 100 })
    .onConflictDoNothing();

  return { profile: created, roleCode: initialRoleCode };
}

function handleRouteError(res: Response, err: unknown, fallbackMessage: string) {
  console.error(fallbackMessage, err);
  res.status(500).json({ error: fallbackMessage });
}

export function createApiRouter(): Router {
  const router = Router();

  // Health endpoint (does not probe DB at boot, only when explicitly requested)
  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'mawasil-central-api', timestamp: new Date().toISOString() });
  });

  // =========================================================
  // PUBLIC CATALOG, DIRECTORY, QUOTE, TRACKING & CONTACT
  // =========================================================
  router.get('/public/catalog', async (_req, res) => {
    try {
      await ensureSeeded();
      const [merchantRows, branchRows, categoryRows, productRows, inventoryRows, promoRows, couponRows] =
        await Promise.all([
          db.select().from(merchants).orderBy(merchants.id),
          db.select().from(branches).orderBy(branches.id),
          db.select().from(categories).orderBy(categories.sortOrder),
          db.select().from(products).orderBy(products.id),
          db.select().from(inventory),
          db.select().from(promotions).where(eq(promotions.isActive, true)),
          db.select({
            id: coupons.id,
            code: coupons.code,
            discountType: coupons.discountType,
            discountValue: coupons.discountValue,
            minOrderAmount: coupons.minOrderAmount,
            maxDiscount: coupons.maxDiscount,
          }).from(coupons).where(eq(coupons.isActive, true)),
        ]);

      res.json({
        merchants: merchantRows,
        branches: branchRows,
        categories: categoryRows,
        products: productRows,
        inventory: inventoryRows,
        promotions: promoRows,
        coupons: couponRows,
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load public catalog');
    }
  });

  router.post('/public/quote', async (req, res) => {
    try {
      await ensureSeeded();
      const { branchId, items, couponCode, customerLat, customerLng } = req.body as {
        branchId?: number;
        items?: Array<{ productId: number; quantity: number; selectedOptionIds?: string[] }>;
        couponCode?: string;
        customerLat?: number;
        customerLng?: number;
      };

      if (!branchId || !Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'branchId and non-empty items are required' });
        return;
      }

      const [branch] = await db.select().from(branches).where(eq(branches.id, Number(branchId))).limit(1);
      if (!branch) {
        res.status(404).json({ error: 'Branch not found' });
        return;
      }

      const [merchant] = await db.select().from(merchants).where(eq(merchants.id, branch.merchantId)).limit(1);
      if (!merchant) {
        res.status(404).json({ error: 'Merchant not found' });
        return;
      }

      const productIds = items.map((i) => Number(i.productId));
      const productRows = await db.select().from(products).where(inArray(products.id, productIds));
      const productMap = new Map(productRows.map((p) => [p.id, p]));

      const pricedItems = items.map((item) => {
        const prod = productMap.get(Number(item.productId));
        if (!prod) {
          throw new Error(`Product ${item.productId} not found`);
        }
        const selectedIds = new Set(item.selectedOptionIds ?? []);
        const opts = Array.isArray(prod.optionsJson) ? prod.optionsJson : [];
        const optionsDeltaSum = opts
          .filter((o) => selectedIds.has(o.id))
          .reduce((sum, o) => sum + Number(o.priceDelta), 0);

        return {
          unitPrice: Number(prod.price),
          quantity: Math.max(1, Number(item.quantity)),
          optionsDeltaSum,
        };
      });

      const targetPoint = {
        lat: typeof customerLat === 'number' ? customerLat : 24.7005,
        lng: typeof customerLng === 'number' ? customerLng : 46.6845,
      };
      const distanceKm = calculateDistanceKm({ lat: branch.lat, lng: branch.lng }, targetPoint);

      let couponRule = null;
      if (couponCode && couponCode.trim()) {
        const [foundCoupon] = await db
          .select()
          .from(coupons)
          .where(eq(coupons.code, couponCode.trim().toUpperCase()))
          .limit(1);
        if (foundCoupon) {
          couponRule = {
            code: foundCoupon.code,
            discountType: foundCoupon.discountType as 'PERCENT' | 'FIXED',
            discountValue: Number(foundCoupon.discountValue),
            minOrderAmount: Number(foundCoupon.minOrderAmount),
            maxDiscount: Number(foundCoupon.maxDiscount),
            isActive: foundCoupon.isActive,
            usedCount: foundCoupon.usedCount,
            usageLimit: foundCoupon.usageLimit,
            expiresAt: new Date(foundCoupon.expiresAt),
          };
        }
      }

      const quote = calculateOrderPricing({
        items: pricedItems,
        baseDeliveryFee: Number(branch.deliveryFee),
        distanceKm,
        commissionRateBps: merchant.commissionRateBps,
        coupon: couponRule,
      });

      res.json({
        distanceKm,
        withinZone: isWithinDeliveryZone({ lat: branch.lat, lng: branch.lng }, targetPoint, branch.deliveryRadiusKm),
        quote,
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to calculate quote');
    }
  });

  router.get('/public/live-overview', async (_req, res) => {
    try {
      await ensureSeeded();
      const [orderRows, courierRows, merchantRows, branchRows, itemRows, historyRows, reviewRows, settingRows] =
        await Promise.all([
          db.select().from(orders).orderBy(desc(orders.id)).limit(30),
          db
            .select({
              id: couriers.id,
              vehicleType: couriers.vehicleType,
              plateNumber: couriers.plateNumber,
              verificationStatus: couriers.verificationStatus,
              isOnline: couriers.isOnline,
              currentLat: couriers.currentLat,
              currentLng: couriers.currentLng,
              ratingAvg: couriers.ratingAvg,
              totalDeliveries: couriers.totalDeliveries,
              fullName: profiles.fullName,
            })
            .from(couriers)
            .innerJoin(profiles, eq(couriers.profileId, profiles.id)),
          db.select().from(merchants),
          db.select().from(branches),
          db.select().from(orderItems),
          db.select().from(orderStatusHistory).orderBy(desc(orderStatusHistory.id)),
          db.select().from(reviews).orderBy(desc(reviews.id)).limit(20),
          db.select().from(platformSettings),
        ]);

      res.json({
        orders: orderRows,
        couriers: courierRows,
        merchants: merchantRows,
        branches: branchRows,
        orderItems: itemRows,
        statusHistory: historyRows,
        reviews: reviewRows,
        settings: settingRows,
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to fetch live overview');
    }
  });

  router.get('/public/orders/:orderNumber/track', async (req, res) => {
    try {
      await ensureSeeded();
      const orderNumber = String(req.params.orderNumber || '').trim();
      const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber)).limit(1);
      if (!order) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      const [merchant] = await db.select().from(merchants).where(eq(merchants.id, order.merchantId)).limit(1);
      const [branch] = await db.select().from(branches).where(eq(branches.id, order.branchId)).limit(1);
      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      const history = await db
        .select()
        .from(orderStatusHistory)
        .where(eq(orderStatusHistory.orderId, order.id))
        .orderBy(orderStatusHistory.createdAt);

      let courierInfo = null;
      if (order.courierId) {
        const [c] = await db
          .select({
            id: couriers.id,
            vehicleType: couriers.vehicleType,
            plateNumber: couriers.plateNumber,
            currentLat: couriers.currentLat,
            currentLng: couriers.currentLng,
            ratingAvg: couriers.ratingAvg,
            fullName: profiles.fullName,
          })
          .from(couriers)
          .innerJoin(profiles, eq(couriers.profileId, profiles.id))
          .where(eq(couriers.id, order.courierId))
          .limit(1);
        courierInfo = c ?? null;
      }

      res.json({ order, merchant, branch, items, history, courier: courierInfo });
    } catch (err) {
      handleRouteError(res, err, 'Failed to track order');
    }
  });

  router.post('/public/contact', async (req, res) => {
    try {
      await ensureSeeded();
      const { contactName, contactEmail, subject, message } = req.body as {
        contactName?: string;
        contactEmail?: string;
        subject?: string;
        message?: string;
      };
      if (!contactName?.trim() || !contactEmail?.trim() || !subject?.trim() || !message?.trim()) {
        res.status(400).json({ error: 'All contact fields are required' });
        return;
      }

      const [ticket] = await db
        .insert(supportTickets)
        .values({
          contactName: contactName.trim(),
          contactEmail: contactEmail.trim(),
          subject: subject.trim(),
          message: message.trim(),
          priority: 'NORMAL',
          status: 'OPEN',
        })
        .returning();

      res.status(201).json({ ticket });
    } catch (err) {
      handleRouteError(res, err, 'Failed to submit support inquiry');
    }
  });

  // =========================================================
  // AUTHENTICATED PROFILE, NOTIFICATIONS & WORKSPACE SWITCH
  // =========================================================
  router.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
      const { profile, roleCode } = await syncAuthenticatedProfile(uid, email, name);

      const [customerRow] = await db.select().from(customers).where(eq(customers.profileId, profile.id)).limit(1);
      const customerAddresses = customerRow
        ? await db.select().from(addresses).where(eq(addresses.customerId, customerRow.id))
        : [];
      const [courierRow] = await db.select().from(couriers).where(eq(couriers.profileId, profile.id)).limit(1);
      const notifRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.profileId, profile.id))
        .orderBy(desc(notifications.id))
        .limit(20);

      res.json({
        profile,
        roleCode,
        customer: customerRow ?? null,
        addresses: customerAddresses,
        courier: courierRow ?? null,
        notifications: notifRows,
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to authenticate profile');
    }
  });

  router.post('/auth/preferred-lang', requireAuth, async (req: AuthRequest, res) => {
    try {
      const lang = req.body?.lang === 'en' ? 'en' : 'ar';
      const [updated] = await db
        .update(profiles)
        .set({ preferredLang: lang, updatedAt: new Date() })
        .where(eq(profiles.uid, req.user!.uid))
        .returning();
      res.json({ profile: updated });
    } catch (err) {
      handleRouteError(res, err, 'Failed to update preferred language');
    }
  });

  // =========================================================
  // ONBOARDING: CUSTOMER / MERCHANT / COURIER REGISTRATION
  // =========================================================
  router.post('/onboarding/merchant', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const { nameAr, nameEn, type, city, addressText, docUrl } = req.body as {
        nameAr?: string;
        nameEn?: string;
        type?: string;
        city?: string;
        addressText?: string;
        docUrl?: string;
      };
      if (!nameAr?.trim() || !nameEn?.trim() || !addressText?.trim()) {
        res.status(400).json({ error: 'Merchant Arabic name, English name, and address are required' });
        return;
      }

      const validType = ['restaurant', 'grocery', 'pharmacy', 'retail'].includes(type || '')
        ? (type as string)
        : 'restaurant';

      const result = await db.transaction(async (tx) => {
        const slug = `${nameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;
        const [merchant] = await tx
          .insert(merchants)
          .values({
            ownerProfileId: profile.id,
            nameAr: nameAr.trim(),
            nameEn: nameEn.trim(),
            slug,
            type: validType,
            descriptionAr: 'شريك تجاري مسجل عبر منصة مواصل',
            descriptionEn: 'Registered commercial partner on MAWASIL',
            imageUrl: '/src/assets/images/store_riyadh_grill_1797203239927.jpg',
            verificationStatus: 'PENDING',
            isOpen: true,
          })
          .returning();

        const [branch] = await tx
          .insert(branches)
          .values({
            merchantId: merchant.id,
            nameAr: 'الفرع الرئيسي',
            nameEn: 'Main Branch',
            addressText: addressText.trim(),
            city: city?.trim() || 'الرياض',
            lat: 24.7136,
            lng: 46.6753,
          })
          .returning();

        await tx.insert(documents).values({
          ownerProfileId: profile.id,
          entityType: 'MERCHANT',
          entityId: merchant.id,
          docType: 'CR_LICENSE',
          fileUrl: docUrl?.trim() || 'https://docs.mawasil.sa/uploads/cr-pending.pdf',
          status: 'PENDING',
        });

        await tx.insert(auditLogs).values({
          actorProfileId: profile.id,
          action: 'MERCHANT_REGISTERED',
          entityType: 'MERCHANT',
          entityId: String(merchant.id),
          metadataJson: { nameEn: merchant.nameEn },
        });

        return { merchant, branch };
      });

      wsHub.broadcast('catalog:updated', { merchantId: result.merchant.id });
      res.status(201).json(result);
    } catch (err) {
      handleRouteError(res, err, 'Failed to register merchant');
    }
  });

  router.post('/onboarding/courier', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const { vehicleType, plateNumber, nationalId, docUrl } = req.body as {
        vehicleType?: string;
        plateNumber?: string;
        nationalId?: string;
        docUrl?: string;
      };
      if (!plateNumber?.trim() || !nationalId?.trim()) {
        res.status(400).json({ error: 'Plate number and National ID are required' });
        return;
      }

      const [courier] = await db
        .insert(couriers)
        .values({
          profileId: profile.id,
          vehicleType: ['MOTORCYCLE', 'SEDAN', 'VAN'].includes(vehicleType || '') ? vehicleType! : 'MOTORCYCLE',
          plateNumber: plateNumber.trim(),
          nationalId: nationalId.trim(),
          verificationStatus: 'PENDING',
          isOnline: false,
        })
        .onConflictDoUpdate({
          target: couriers.profileId,
          set: {
            vehicleType: ['MOTORCYCLE', 'SEDAN', 'VAN'].includes(vehicleType || '') ? vehicleType! : 'MOTORCYCLE',
            plateNumber: plateNumber.trim(),
            nationalId: nationalId.trim(),
          },
        })
        .returning();

      await db.insert(documents).values({
        ownerProfileId: profile.id,
        entityType: 'COURIER',
        entityId: courier.id,
        docType: 'DRIVING_LICENSE',
        fileUrl: docUrl?.trim() || 'https://docs.mawasil.sa/uploads/license-pending.pdf',
        status: 'PENDING',
      });

      res.status(201).json({ courier });
    } catch (err) {
      handleRouteError(res, err, 'Failed to register courier');
    }
  });

  // =========================================================
  // CUSTOMER ADDRESSES, ORDER CREATION, CANCELLATION, REVIEWS
  // =========================================================
  router.post('/customer/addresses', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const [cust] = await db.select().from(customers).where(eq(customers.profileId, profile.id)).limit(1);
      if (!cust) {
        res.status(404).json({ error: 'Customer profile not found' });
        return;
      }

      const { label, city, district, street, building, lat, lng } = req.body as Record<string, unknown>;
      if (!label || !city || !district || !street || typeof lat !== 'number' || typeof lng !== 'number') {
        res.status(400).json({ error: 'Complete address and map coordinates are required' });
        return;
      }

      const [created] = await db
        .insert(addresses)
        .values({
          customerId: cust.id,
          label: String(label),
          city: String(city),
          district: String(district),
          street: String(street),
          building: String(building ?? ''),
          lat,
          lng,
          isDefault: true,
        })
        .returning();

      res.status(201).json({ address: created });
    } catch (err) {
      handleRouteError(res, err, 'Failed to save customer address');
    }
  });

  router.post('/customer/orders', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const [cust] = await db.select().from(customers).where(eq(customers.profileId, profile.id)).limit(1);
      if (!cust) {
        res.status(404).json({ error: 'Customer record missing' });
        return;
      }

      const {
        branchId,
        items,
        paymentMethod,
        couponCode,
        notes,
        deliveryAddressText,
        deliveryLat,
        deliveryLng,
        gatewayToken,
      } = req.body as {
        branchId?: number;
        items?: Array<{ productId: number; quantity: number; selectedOptionIds?: string[] }>;
        paymentMethod?: 'COD' | 'CARD_GATEWAY';
        couponCode?: string;
        notes?: string;
        deliveryAddressText?: string;
        deliveryLat?: number;
        deliveryLng?: number;
        gatewayToken?: string;
      };

      if (!branchId || !Array.isArray(items) || items.length === 0 || !deliveryAddressText?.trim()) {
        res.status(400).json({ error: 'Branch, items, and delivery address are required' });
        return;
      }

      if (paymentMethod === 'CARD_GATEWAY' && !gatewayToken) {
        res.status(402).json({
          error: 'Payment gateway authorization token required for online card payments',
          errorAr: 'مطلوب تفويض بوابة الدفع الإلكتروني لإتمام العملية',
        });
        return;
      }

      const [branch] = await db.select().from(branches).where(eq(branches.id, Number(branchId))).limit(1);
      if (!branch) {
        res.status(404).json({ error: 'Branch not found' });
        return;
      }

      const [merchant] = await db.select().from(merchants).where(eq(merchants.id, branch.merchantId)).limit(1);
      if (!merchant || !merchant.isOpen) {
        res.status(400).json({ error: 'Merchant is currently closed' });
        return;
      }

      const targetLat = typeof deliveryLat === 'number' ? deliveryLat : 24.7005;
      const targetLng = typeof deliveryLng === 'number' ? deliveryLng : 46.6845;
      const distanceKm = calculateDistanceKm({ lat: branch.lat, lng: branch.lng }, { lat: targetLat, lng: targetLng });

      if (!isWithinDeliveryZone({ lat: branch.lat, lng: branch.lng }, { lat: targetLat, lng: targetLng }, branch.deliveryRadiusKm)) {
        res.status(400).json({ error: 'Address is outside branch delivery radius' });
        return;
      }

      const createdOrder = await db.transaction(async (tx) => {
        const productIds = items.map((i) => Number(i.productId));
        const prodRows = await tx.select().from(products).where(inArray(products.id, productIds));
        const prodMap = new Map(prodRows.map((p) => [p.id, p]));

        const pricedItems = items.map((item) => {
          const prod = prodMap.get(Number(item.productId));
          if (!prod || prod.merchantId !== merchant.id || !prod.isAvailable) {
            throw new Error(`Product ${item.productId} unavailable`);
          }
          const selectedIds = new Set(item.selectedOptionIds ?? []);
          const opts = Array.isArray(prod.optionsJson) ? prod.optionsJson : [];
          const chosenOpts = opts.filter((o) => selectedIds.has(o.id));
          const optionsDeltaSum = chosenOpts.reduce((s, o) => s + Number(o.priceDelta), 0);
          const qty = Math.max(1, Math.floor(Number(item.quantity)));
          const lineTotal = Math.round((Number(prod.price) + optionsDeltaSum) * qty * 100) / 100;

          return { prod, chosenOpts, optionsDeltaSum, qty, lineTotal };
        });

        let couponRule = null;
        let couponRow = null;
        if (couponCode?.trim()) {
          const [found] = await tx
            .select()
            .from(coupons)
            .where(eq(coupons.code, couponCode.trim().toUpperCase()))
            .limit(1);
          if (found) {
            couponRow = found;
            couponRule = {
              code: found.code,
              discountType: found.discountType as 'PERCENT' | 'FIXED',
              discountValue: Number(found.discountValue),
              minOrderAmount: Number(found.minOrderAmount),
              maxDiscount: Number(found.maxDiscount),
              isActive: found.isActive,
              usedCount: found.usedCount,
              usageLimit: found.usageLimit,
              expiresAt: new Date(found.expiresAt),
            };
          }
        }

        const pricing = calculateOrderPricing({
          items: pricedItems.map((p) => ({
            unitPrice: Number(p.prod.price),
            quantity: p.qty,
            optionsDeltaSum: p.optionsDeltaSum,
          })),
          baseDeliveryFee: Number(branch.deliveryFee),
          distanceKm,
          commissionRateBps: merchant.commissionRateBps,
          coupon: couponRule,
        });

        if (pricing.subtotal < Number(branch.minOrderAmount)) {
          throw new Error(`Minimum order amount is ${branch.minOrderAmount} SAR`);
        }

        const orderNumber = `MW-2026-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString().slice(-3)}`;
        const method = paymentMethod === 'CARD_GATEWAY' ? 'CARD_GATEWAY' : 'COD';
        const payStatus = method === 'CARD_GATEWAY' ? 'AUTHORIZED' : 'UNPAID';

        const [order] = await tx
          .insert(orders)
          .values({
            orderNumber,
            customerId: cust.id,
            merchantId: merchant.id,
            branchId: branch.id,
            status: 'PENDING',
            paymentMethod: method,
            paymentStatus: payStatus,
            subtotal: pricing.subtotal.toFixed(2),
            deliveryFee: pricing.deliveryFee.toFixed(2),
            discountAmount: pricing.discountAmount.toFixed(2),
            totalAmount: pricing.totalAmount.toFixed(2),
            commissionAmount: pricing.commissionAmount.toFixed(2),
            merchantNetAmount: pricing.merchantNetAmount.toFixed(2),
            couponCode: pricing.couponApplied && couponRow ? couponRow.code : '',
            notes: notes?.trim() ?? '',
            deliveryAddressText: deliveryAddressText.trim(),
            deliveryLat: targetLat,
            deliveryLng: targetLng,
          })
          .returning();

        await tx.insert(orderItems).values(
          pricedItems.map((p) => ({
            orderId: order.id,
            productId: p.prod.id,
            productNameAr: p.prod.nameAr,
            productNameEn: p.prod.nameEn,
            quantity: p.qty,
            unitPrice: p.prod.price,
            customizationsJson: p.chosenOpts,
            lineTotal: p.lineTotal.toFixed(2),
          })),
        );

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromStatus: 'NONE',
          toStatus: 'PENDING',
          changedByProfileId: profile.id,
          note: 'Order placed by customer',
        });

        await tx.insert(payments).values({
          orderId: order.id,
          method,
          amount: pricing.totalAmount.toFixed(2),
          currency: 'SAR',
          status: method === 'CARD_GATEWAY' ? 'AUTHORIZED' : 'PENDING',
          gatewayRef: method === 'CARD_GATEWAY' ? String(gatewayToken) : '',
        });

        await tx.insert(commissions).values({
          orderId: order.id,
          merchantId: merchant.id,
          grossAmount: pricing.subtotal.toFixed(2),
          rateBps: merchant.commissionRateBps,
          commissionAmount: pricing.commissionAmount.toFixed(2),
          netMerchantAmount: pricing.merchantNetAmount.toFixed(2),
        });

        if (pricing.couponApplied && couponRow) {
          await tx
            .update(coupons)
            .set({ usedCount: sql`${coupons.usedCount} + 1` })
            .where(eq(coupons.id, couponRow.id));
        }

        // Decrement inventory cleanly
        for (const p of pricedItems) {
          await tx
            .update(inventory)
            .set({ stockQty: sql`GREATEST(0, ${inventory.stockQty} - ${p.qty})`, updatedAt: new Date() })
            .where(and(eq(inventory.branchId, branch.id), eq(inventory.productId, p.prod.id)));
        }

        await tx.insert(notifications).values({
          profileId: merchant.ownerProfileId,
          titleAr: `طلب جديد #${order.orderNumber}`,
          titleEn: `New Order #${order.orderNumber}`,
          bodyAr: `لديك طلب جديد بقيمة ${order.totalAmount} ر.س بانتظار القبول.`,
          bodyEn: `Incoming order worth ${order.totalAmount} SAR awaiting acceptance.`,
          type: 'ORDER',
        });

        await tx.insert(auditLogs).values({
          actorProfileId: profile.id,
          action: 'ORDER_CREATED',
          entityType: 'ORDER',
          entityId: String(order.id),
          metadataJson: { orderNumber: order.orderNumber, totalAmount: order.totalAmount },
        });

        return order;
      });

      wsHub.broadcast('order:created', { order: createdOrder });
      res.status(201).json({ order: createdOrder });
    } catch (err) {
      handleRouteError(res, err, 'Failed to create order');
    }
  });

  router.post('/customer/orders/:id/review', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const [cust] = await db.select().from(customers).where(eq(customers.profileId, profile.id)).limit(1);
      const orderId = Number(req.params.id);
      const { merchantRating, courierRating, comment } = req.body as {
        merchantRating?: number;
        courierRating?: number;
        comment?: string;
      };

      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order || !cust) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      const [review] = await db
        .insert(reviews)
        .values({
          orderId: order.id,
          customerId: cust.id,
          merchantId: order.merchantId,
          courierId: order.courierId,
          merchantRating: Math.min(5, Math.max(1, Number(merchantRating ?? 5))),
          courierRating: Math.min(5, Math.max(1, Number(courierRating ?? 5))),
          comment: comment?.trim() ?? '',
        })
        .onConflictDoUpdate({
          target: reviews.orderId,
          set: {
            merchantRating: Math.min(5, Math.max(1, Number(merchantRating ?? 5))),
            courierRating: Math.min(5, Math.max(1, Number(courierRating ?? 5))),
            comment: comment?.trim() ?? '',
          },
        })
        .returning();

      res.status(201).json({ review });
    } catch (err) {
      handleRouteError(res, err, 'Failed to submit review');
    }
  });

  // =========================================================
  // CENTRAL ORDER LIFECYCLE TRANSITION ENGINE (MERCHANT / COURIER / ADMIN)
  // =========================================================
  router.post('/orders/:id/transition', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const orderId = Number(req.params.id);
      const { nextStatus, note, portalContext } = req.body as {
        nextStatus?: OrderStatus;
        note?: string;
        portalContext?: ActorRole;
      };

      if (!nextStatus) {
        res.status(400).json({ error: 'nextStatus is required' });
        return;
      }

      // Super Admin may operate across operational consoles; otherwise enforce user's own role
      const effectiveRole: ActorRole =
        roleCode === 'SUPER_ADMIN' && portalContext ? portalContext : roleCode;

      const updatedOrder = await db.transaction(async (tx) => {
        const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
        if (!order) {
          throw new Error('ORDER_NOT_FOUND');
        }

        const check = validateOrderTransition(order.status as OrderStatus, nextStatus, effectiveRole);
        if (!check.valid) {
          throw new Error(check.messageEn || 'Invalid order transition');
        }

        let assignedCourierId = order.courierId;
        if (nextStatus === 'COURIER_ASSIGNED' && !assignedCourierId) {
          const [courierRow] = await tx
            .select()
            .from(couriers)
            .where(eq(couriers.profileId, profile.id))
            .limit(1);
          if (courierRow) {
            assignedCourierId = courierRow.id;
          } else {
            const [firstOnline] = await tx.select().from(couriers).where(eq(couriers.isOnline, true)).limit(1);
            assignedCourierId = firstOnline?.id ?? null;
          }
        }

        const newPaymentStatus =
          nextStatus === 'DELIVERED' && order.paymentMethod === 'COD' ? 'PAID' : order.paymentStatus;

        const [saved] = await tx
          .update(orders)
          .set({
            status: nextStatus,
            courierId: assignedCourierId,
            paymentStatus: newPaymentStatus,
            updatedAt: new Date(),
          })
          .where(eq(orders.id, order.id))
          .returning();

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromStatus: order.status,
          toStatus: nextStatus,
          changedByProfileId: profile.id,
          note: note?.trim() ?? `Transitioned to ${nextStatus}`,
        });

        if (nextStatus === 'COURIER_ASSIGNED' && assignedCourierId) {
          const [branch] = await tx.select().from(branches).where(eq(branches.id, order.branchId)).limit(1);
          const dist = branch
            ? calculateDistanceKm(
                { lat: branch.lat, lng: branch.lng },
                { lat: order.deliveryLat, lng: order.deliveryLng },
              )
            : 3.5;

          await tx
            .insert(deliveries)
            .values({
              orderId: order.id,
              courierId: assignedCourierId,
              pickupLat: branch?.lat ?? 24.7136,
              pickupLng: branch?.lng ?? 46.6753,
              dropoffLat: order.deliveryLat,
              dropoffLng: order.deliveryLng,
              distanceKm: dist,
              courierEarning: Math.max(5, Number(order.deliveryFee) * 0.8).toFixed(2),
              status: 'ASSIGNED',
            })
            .onConflictDoNothing();
        } else if (['PICKED_UP', 'ON_THE_WAY', 'DELIVERED'].includes(nextStatus)) {
          await tx
            .update(deliveries)
            .set({
              status: nextStatus,
              ...(nextStatus === 'PICKED_UP' ? { pickedUpAt: new Date() } : {}),
              ...(nextStatus === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
            })
            .where(eq(deliveries.orderId, order.id));

          if (nextStatus === 'DELIVERED' && assignedCourierId) {
            await tx
              .update(couriers)
              .set({ totalDeliveries: sql`${couriers.totalDeliveries} + 1` })
              .where(eq(couriers.id, assignedCourierId));
            await tx
              .update(payments)
              .set({ status: 'CAPTURED', verifiedAt: new Date() })
              .where(eq(payments.orderId, order.id));
          }
        }

        await tx.insert(auditLogs).values({
          actorProfileId: profile.id,
          action: 'ORDER_STATUS_TRANSITION',
          entityType: 'ORDER',
          entityId: String(order.id),
          metadataJson: { from: order.status, to: nextStatus, effectiveRole },
        });

        return saved;
      });

      wsHub.broadcast('order:status_changed', { order: updatedOrder });
      res.json({ order: updatedOrder });
    } catch (err) {
      if (err instanceof Error && err.message === 'ORDER_NOT_FOUND') {
        res.status(404).json({ error: 'Order not found' });
        return;
      }
      handleRouteError(res, err, err instanceof Error ? err.message : 'Failed to transition order');
    }
  });

  // =========================================================
  // MERCHANT OPERATIONS (PRODUCTS, INVENTORY, FINANCIALS)
  // =========================================================
  router.get('/merchant/workspace', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const merchantFilter =
        roleCode === 'SUPER_ADMIN'
          ? await db.select().from(merchants).orderBy(merchants.id)
          : await db.select().from(merchants).where(eq(merchants.ownerProfileId, profile.id));

      const targetMerchants = merchantFilter.length > 0 ? merchantFilter : await db.select().from(merchants).limit(1);
      const merchantIds = targetMerchants.map((m) => m.id);

      const [branchRows, catRows, prodRows, invRows, orderRows, commRows, settRows] = await Promise.all([
        db.select().from(branches).where(inArray(branches.merchantId, merchantIds)),
        db.select().from(categories).where(inArray(categories.merchantId, merchantIds)),
        db.select().from(products).where(inArray(products.merchantId, merchantIds)),
        db.select().from(inventory),
        db.select().from(orders).where(inArray(orders.merchantId, merchantIds)).orderBy(desc(orders.id)),
        db.select().from(commissions).where(inArray(commissions.merchantId, merchantIds)),
        db.select().from(settlements).where(inArray(settlements.merchantId, merchantIds)),
      ]);

      res.json({
        merchants: targetMerchants,
        branches: branchRows,
        categories: catRows,
        products: prodRows,
        inventory: invRows,
        orders: orderRows,
        commissions: commRows,
        settlements: settRows,
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load merchant workspace');
    }
  });

  router.post('/merchant/products', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const { merchantId, categoryId, nameAr, nameEn, descriptionAr, descriptionEn, price, stockQty } = req.body as {
        merchantId?: number;
        categoryId?: number;
        nameAr?: string;
        nameEn?: string;
        descriptionAr?: string;
        descriptionEn?: string;
        price?: number;
        stockQty?: number;
      };

      if (!merchantId || !categoryId || !nameAr?.trim() || !nameEn?.trim() || typeof price !== 'number' || price <= 0) {
        res.status(400).json({ error: 'Valid merchantId, categoryId, bilingual names, and positive price are required' });
        return;
      }

      const [merchant] = await db.select().from(merchants).where(eq(merchants.id, Number(merchantId))).limit(1);
      if (!merchant) {
        res.status(404).json({ error: 'Merchant not found' });
        return;
      }
      if (roleCode !== 'SUPER_ADMIN' && merchant.ownerProfileId !== profile.id) {
        res.status(403).json({ error: 'Unauthorized: Cannot modify another merchant catalog' });
        return;
      }

      const created = await db.transaction(async (tx) => {
        const [product] = await tx
          .insert(products)
          .values({
            merchantId: merchant.id,
            categoryId: Number(categoryId),
            nameAr: nameAr.trim(),
            nameEn: nameEn.trim(),
            descriptionAr: descriptionAr?.trim() ?? '',
            descriptionEn: descriptionEn?.trim() ?? '',
            price: price.toFixed(2),
            imageUrl: merchant.imageUrl || '/src/assets/images/product_shawarma_box_1797203242660.jpg',
            isAvailable: true,
          })
          .returning();

        const merchantBranches = await tx.select().from(branches).where(eq(branches.merchantId, merchant.id));
        if (merchantBranches.length > 0) {
          await tx.insert(inventory).values(
            merchantBranches.map((b) => ({
              branchId: b.id,
              productId: product.id,
              stockQty: Math.max(0, Number(stockQty ?? 50)),
              lowStockThreshold: 10,
            })),
          );
        }

        await tx.insert(auditLogs).values({
          actorProfileId: profile.id,
          action: 'PRODUCT_CREATED',
          entityType: 'PRODUCT',
          entityId: String(product.id),
          metadataJson: { nameEn: product.nameEn, price: product.price },
        });

        return product;
      });

      wsHub.broadcast('catalog:updated', { merchantId: merchant.id, productId: created.id });
      res.status(201).json({ product: created });
    } catch (err) {
      handleRouteError(res, err, 'Failed to create product');
    }
  });

  // =========================================================
  // COURIER GPS, AVAILABILITY & DISPATCH
  // =========================================================
  router.post('/courier/availability', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const { courierId, isOnline } = req.body as { courierId?: number; isOnline?: boolean };

      const targetQuery =
        roleCode === 'SUPER_ADMIN' && courierId
          ? eq(couriers.id, Number(courierId))
          : eq(couriers.profileId, profile.id);

      const [updated] = await db
        .update(couriers)
        .set({ isOnline: Boolean(isOnline) })
        .where(targetQuery)
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Courier record not found' });
        return;
      }

      wsHub.broadcast('courier:location_updated', {
        courierId: updated.id,
        isOnline: updated.isOnline,
        lat: updated.currentLat,
        lng: updated.currentLng,
      });

      res.json({ courier: updated });
    } catch (err) {
      handleRouteError(res, err, 'Failed to toggle courier availability');
    }
  });

  router.post('/courier/location', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      const { courierId, orderId, lat, lng, speedKmh } = req.body as {
        courierId?: number;
        orderId?: number | null;
        lat?: number;
        lng?: number;
        speedKmh?: number;
      };

      if (typeof lat !== 'number' || typeof lng !== 'number') {
        res.status(400).json({ error: 'Numeric lat and lng coordinates are required' });
        return;
      }

      const targetQuery =
        roleCode === 'SUPER_ADMIN' && courierId
          ? eq(couriers.id, Number(courierId))
          : eq(couriers.profileId, profile.id);

      const [updated] = await db
        .update(couriers)
        .set({ currentLat: lat, currentLng: lng })
        .where(targetQuery)
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Courier record not found' });
        return;
      }

      await db.insert(courierLocations).values({
        courierId: updated.id,
        orderId: orderId ?? null,
        lat,
        lng,
        speedKmh: typeof speedKmh === 'number' ? speedKmh : 32,
      });

      wsHub.broadcast('courier:location_updated', {
        courierId: updated.id,
        orderId: orderId ?? null,
        lat,
        lng,
      });

      res.json({ courier: updated });
    } catch (err) {
      handleRouteError(res, err, 'Failed to update courier GPS coordinates');
    }
  });

  // =========================================================
  // SUPER ADMIN & WINDOWS DESKTOP MANAGEMENT ENDPOINTS
  // =========================================================
  router.get('/admin/overview', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      if (roleCode !== 'SUPER_ADMIN' && roleCode !== 'ADMIN') {
        res.status(403).json({ error: 'Forbidden: Super Admin access required' });
        return;
      }

      const [
        profileRows,
        roleRows,
        merchantRows,
        courierRows,
        orderRows,
        paymentRows,
        refundRows,
        commissionRows,
        settlementRows,
        couponRows,
        ticketRows,
        auditRows,
        settingRows,
      ] = await Promise.all([
        db.select().from(profiles).orderBy(profiles.id),
        db.select().from(roles),
        db.select().from(merchants).orderBy(merchants.id),
        db.select().from(couriers).orderBy(couriers.id),
        db.select().from(orders).orderBy(desc(orders.id)),
        db.select().from(payments).orderBy(desc(payments.id)),
        db.select().from(refunds).orderBy(desc(refunds.id)),
        db.select().from(commissions).orderBy(desc(commissions.id)),
        db.select().from(settlements).orderBy(desc(settlements.id)),
        db.select().from(coupons).orderBy(coupons.id),
        db.select().from(supportTickets).orderBy(desc(supportTickets.id)),
        db.select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(50),
        db.select().from(platformSettings),
      ]);

      res.json({
        profiles: profileRows,
        roles: roleRows,
        merchants: merchantRows,
        couriers: courierRows,
        orders: orderRows,
        payments: paymentRows,
        refunds: refundRows,
        commissions: commissionRows,
        settlements: settlementRows,
        coupons: couponRows,
        tickets: ticketRows,
        auditLogs: auditRows,
        settings: settingRows,
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load admin overview');
    }
  });

  router.post('/admin/merchants/:id/verify', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      if (roleCode !== 'SUPER_ADMIN' && roleCode !== 'ADMIN') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const status = req.body?.status === 'APPROVED' ? 'APPROVED' : 'SUSPENDED';
      const [updated] = await db
        .update(merchants)
        .set({ verificationStatus: status, isOpen: status === 'APPROVED' })
        .where(eq(merchants.id, Number(req.params.id)))
        .returning();

      await db.insert(auditLogs).values({
        actorProfileId: profile.id,
        action: 'ADMIN_MERCHANT_VERIFICATION',
        entityType: 'MERCHANT',
        entityId: String(req.params.id),
        metadataJson: { status },
      });

      wsHub.broadcast('catalog:updated', { merchantId: Number(req.params.id) });
      res.json({ merchant: updated });
    } catch (err) {
      handleRouteError(res, err, 'Failed to update merchant status');
    }
  });

  router.post('/admin/couriers/:id/verify', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      if (roleCode !== 'SUPER_ADMIN' && roleCode !== 'ADMIN') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const status = req.body?.status === 'APPROVED' ? 'APPROVED' : 'REJECTED';
      const [updated] = await db
        .update(couriers)
        .set({ verificationStatus: status })
        .where(eq(couriers.id, Number(req.params.id)))
        .returning();

      await db.insert(auditLogs).values({
        actorProfileId: profile.id,
        action: 'ADMIN_COURIER_VERIFICATION',
        entityType: 'COURIER',
        entityId: String(req.params.id),
        metadataJson: { status },
      });

      res.json({ courier: updated });
    } catch (err) {
      handleRouteError(res, err, 'Failed to verify courier');
    }
  });

  router.post('/admin/coupons', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      if (roleCode !== 'SUPER_ADMIN' && roleCode !== 'ADMIN') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const { code, discountType, discountValue, minOrderAmount, maxDiscount } = req.body as {
        code?: string;
        discountType?: 'PERCENT' | 'FIXED';
        discountValue?: number;
        minOrderAmount?: number;
        maxDiscount?: number;
      };
      if (!code?.trim() || typeof discountValue !== 'number' || discountValue <= 0) {
        res.status(400).json({ error: 'Valid coupon code and positive value are required' });
        return;
      }

      const [coupon] = await db
        .insert(coupons)
        .values({
          code: code.trim().toUpperCase(),
          discountType: discountType === 'FIXED' ? 'FIXED' : 'PERCENT',
          discountValue: discountValue.toFixed(2),
          minOrderAmount: Number(minOrderAmount ?? 0).toFixed(2),
          maxDiscount: Number(maxDiscount ?? 50).toFixed(2),
          expiresAt: new Date(Date.now() + 90 * 86400000),
          isActive: true,
        })
        .returning();

      await db.insert(auditLogs).values({
        actorProfileId: profile.id,
        action: 'COUPON_CREATED',
        entityType: 'COUPON',
        entityId: coupon.code,
        metadataJson: { discountValue: coupon.discountValue },
      });

      res.status(201).json({ coupon });
    } catch (err) {
      handleRouteError(res, err, 'Failed to create coupon');
    }
  });

  router.post('/admin/refunds', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      if (roleCode !== 'SUPER_ADMIN' && roleCode !== 'ADMIN') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const { orderId, amount, reason } = req.body as { orderId?: number; amount?: number; reason?: string };
      if (!orderId || typeof amount !== 'number' || !reason?.trim()) {
        res.status(400).json({ error: 'orderId, amount, and reason are required' });
        return;
      }

      const refundRecord = await db.transaction(async (tx) => {
        const [payment] = await tx.select().from(payments).where(eq(payments.orderId, Number(orderId))).limit(1);
        if (!payment) {
          throw new Error('Payment record not found');
        }
        const existingRefunds = await tx.select().from(refunds).where(eq(refunds.paymentId, payment.id));
        const alreadyRefunded = existingRefunds.reduce((s, r) => s + Number(r.amount), 0);

        const validation = validateRefundAmount(Number(payment.amount), alreadyRefunded, amount);
        if (!validation.valid) {
          throw new Error(validation.reasonEn || 'Invalid refund amount');
        }

        const [created] = await tx
          .insert(refunds)
          .values({
            paymentId: payment.id,
            orderId: payment.orderId,
            amount: amount.toFixed(2),
            reason: reason.trim(),
            status: 'PROCESSED',
            processedBy: profile.id,
          })
          .returning();

        await tx.update(payments).set({ status: 'REFUNDED' }).where(eq(payments.id, payment.id));
        await tx.update(orders).set({ paymentStatus: 'REFUNDED', updatedAt: new Date() }).where(eq(orders.id, payment.orderId));

        await tx.insert(auditLogs).values({
          actorProfileId: profile.id,
          action: 'PAYMENT_REFUNDED',
          entityType: 'REFUND',
          entityId: String(created.id),
          metadataJson: { orderId: payment.orderId, amount: created.amount },
        });

        return created;
      });

      res.status(201).json({ refund: refundRecord });
    } catch (err) {
      handleRouteError(res, err, err instanceof Error ? err.message : 'Failed to process refund');
    }
  });

  router.post('/admin/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { profile, roleCode } = await syncAuthenticatedProfile(req.user!.uid, req.user!.email ?? '');
      if (roleCode !== 'SUPER_ADMIN') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const { key, valueJson } = req.body as { key?: string; valueJson?: Record<string, unknown> };
      if (!key?.trim() || !valueJson) {
        res.status(400).json({ error: 'Setting key and valueJson are required' });
        return;
      }

      const [saved] = await db
        .insert(platformSettings)
        .values({ key: key.trim(), valueJson, updatedBy: profile.id, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: { valueJson, updatedBy: profile.id, updatedAt: new Date() },
        })
        .returning();

      await db.insert(auditLogs).values({
        actorProfileId: profile.id,
        action: 'PLATFORM_SETTING_UPDATED',
        entityType: 'SETTING',
        entityId: key.trim(),
        metadataJson: valueJson,
      });

      res.json({ setting: saved });
    } catch (err) {
      handleRouteError(res, err, 'Failed to update platform settings');
    }
  });

  return router;
}
