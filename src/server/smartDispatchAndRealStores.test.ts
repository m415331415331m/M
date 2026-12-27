import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { createPool, db } from '../db/index.ts';
import {
  auditLogs,
  categories,
  customers,
  deliveryZones,
  driverAssignments,
  driverLocations,
  drivers,
  merchants,
  notifications,
  orderItems,
  orders,
  payments,
  platformSettings,
  products,
  refunds,
  reviews,
  roles,
  sessions,
  statusHistory,
  storeStaff,
  stores,
  users,
  wallets,
  walletTransactions,
} from '../db/schema.ts';
import { hashPassword } from './authTokens.ts';

const BASE_URL = 'http://localhost:3000';
const WS_URL = 'ws://localhost:3000/ws';

async function api<T>(
  routePath: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  const res = await fetch(`${BASE_URL}${routePath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data = {} as T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    // ignore non-JSON
  }
  return { status: res.status, data };
}

interface WsMsg {
  event: string;
  eventId?: string;
  seq?: number;
  payload?: Record<string, unknown>;
}

function connectWs(token: string): Promise<{ ws: WebSocket; messages: WsMsg[]; close: () => void }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    const messages: WsMsg[] = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('WebSocket connect timeout'));
    }, 5000);

    ws.addEventListener('message', (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as WsMsg;
        messages.push(parsed);
        if (parsed.event === 'connected') {
          clearTimeout(timer);
          resolve({ ws, messages, close: () => ws.close() });
        }
      } catch {
        // ignore
      }
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('WebSocket connection error'));
    });
  });
}

async function waitForEvent(
  messages: WsMsg[],
  predicate: (m: WsMsg) => boolean,
  timeoutMs = 6000,
): Promise<WsMsg> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const hit = messages.find(predicate);
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for WS event after ${timeoutMs}ms`);
}

test('Real registered restaurants, smart AUTO/MANUAL dispatch, GPS freshness, driver offer hygiene & E2E verification', async () => {
  const suffix = Date.now().toString(36);
  const createdUserIds: number[] = [];
  const createdDriverIds: number[] = [];
  const createdCustomerIds: number[] = [];
  const createdOrderIds: number[] = [];
  const createdStoreStaffIds: number[] = [];
  const createdProductIds: number[] = [];
  const createdCategoryIds: number[] = [];
  const createdStoreIds: number[] = [];
  const createdMerchantIds: number[] = [];
  const createdZoneIds: number[] = [];

  let adminToken = '';
  let originalSanaaRating: string | null = null;
  let originalAdenRating: string | null = null;
  let sanaaStoreId = 0;
  let adenStoreId = 0;

  let wsAdmin: { ws: WebSocket; messages: WsMsg[]; close: () => void } | null = null;
  let wsCust: { ws: WebSocket; messages: WsMsg[]; close: () => void } | null = null;
  let wsDrvClose: { ws: WebSocket; messages: WsMsg[]; close: () => void } | null = null;
  let wsDrvFar: { ws: WebSocket; messages: WsMsg[]; close: () => void } | null = null;

  try {
    // -------------------------------------------------------------------------
    // 1. SEED ISOLATED APPROVED STORES & PUBLIC API DISCOVERY VERIFICATION
    // -------------------------------------------------------------------------
    const [sanaaZone] = await db
      .insert(deliveryZones)
      .values({
        nameAr: `نطاق اختبار صنعاء ${suffix}`,
        nameEn: `Sanaa Test Zone ${suffix}`,
        country: 'اليمن',
        city: 'صنعاء',
        currencyCode: 'YER',
        centerLat: 15.3694,
        centerLng: 44.191,
        radiusKm: 18,
        baseFee: '1000.00',
        perKmFee: '300.00',
        isActive: true,
      })
      .returning();
    createdZoneIds.push(sanaaZone.id);

    const [adenZone] = await db
      .insert(deliveryZones)
      .values({
        nameAr: `نطاق اختبار عدن ${suffix}`,
        nameEn: `Aden Test Zone ${suffix}`,
        country: 'اليمن',
        city: 'عدن',
        currencyCode: 'YER',
        centerLat: 12.7855,
        centerLng: 45.0187,
        radiusKm: 18,
        baseFee: '1000.00',
        perKmFee: '300.00',
        isActive: true,
      })
      .returning();
    createdZoneIds.push(adenZone.id);

    const [sanaaMerchant] = await db
      .insert(merchants)
      .values({
        nameAr: `تاجر اختبار صنعاء ${suffix}`,
        nameEn: `Sanaa Dispatch Merchant ${suffix}`,
        slug: `sanaa-dispatch-merchant-${suffix}`,
        type: 'restaurant',
        verificationStatus: 'APPROVED',
        isOpen: true,
      })
      .returning();
    createdMerchantIds.push(sanaaMerchant.id);

    const [adenMerchant] = await db
      .insert(merchants)
      .values({
        nameAr: `تاجر اختبار عدن ${suffix}`,
        nameEn: `Aden Dispatch Merchant ${suffix}`,
        slug: `aden-dispatch-merchant-${suffix}`,
        type: 'restaurant',
        verificationStatus: 'APPROVED',
        isOpen: true,
      })
      .returning();
    createdMerchantIds.push(adenMerchant.id);

    const [sanaaDbStore] = await db
      .insert(stores)
      .values({
        merchantId: sanaaMerchant.id,
        zoneId: sanaaZone.id,
        nameAr: `مطعم اختبار صنعاء ${suffix}`,
        nameEn: `Sanaa Test Kitchen ${suffix}`,
        slug: `sanaa-dispatch-store-${suffix}`,
        type: 'restaurant',
        imageUrl: 'https://images.wesal.local/test-sanaa.jpg',
        addressText: 'صنعاء — شارع حدة',
        country: 'اليمن',
        city: 'صنعاء',
        currencyCode: 'YER',
        lat: 15.3694,
        lng: 44.191,
        isOpen: true,
      })
      .returning();
    createdStoreIds.push(sanaaDbStore.id);

    const [adenDbStore] = await db
      .insert(stores)
      .values({
        merchantId: adenMerchant.id,
        zoneId: adenZone.id,
        nameAr: `مطعم اختبار عدن ${suffix}`,
        nameEn: `Aden Test Seafood ${suffix}`,
        slug: `aden-dispatch-store-${suffix}`,
        type: 'restaurant',
        imageUrl: 'https://images.wesal.local/test-aden.jpg',
        addressText: 'عدن — المعلا',
        country: 'اليمن',
        city: 'عدن',
        currencyCode: 'YER',
        lat: 12.7855,
        lng: 45.0187,
        isOpen: true,
      })
      .returning();
    createdStoreIds.push(adenDbStore.id);

    const [sanaaCat] = await db
      .insert(categories)
      .values({
        merchantId: sanaaMerchant.id,
        storeId: sanaaDbStore.id,
        nameAr: 'وجبات رئيسية',
        nameEn: 'Main Meals',
        slug: `sanaa-cat-${suffix}`,
      })
      .returning();
    createdCategoryIds.push(sanaaCat.id);

    const [adenCat] = await db
      .insert(categories)
      .values({
        merchantId: adenMerchant.id,
        storeId: adenDbStore.id,
        nameAr: 'مأكولات بحرية',
        nameEn: 'Seafood',
        slug: `aden-cat-${suffix}`,
      })
      .returning();
    createdCategoryIds.push(adenCat.id);

    const [sanaaDbProd] = await db
      .insert(products)
      .values({
        merchantId: sanaaMerchant.id,
        storeId: sanaaDbStore.id,
        categoryId: sanaaCat.id,
        nameAr: 'مندي لحم اختياري',
        nameEn: 'Test Mandi Lamb',
        price: '3500.00',
        stockQty: 40,
        isAvailable: true,
      })
      .returning();
    createdProductIds.push(sanaaDbProd.id);

    const [adenDbProd] = await db
      .insert(products)
      .values({
        merchantId: adenMerchant.id,
        storeId: adenDbStore.id,
        categoryId: adenCat.id,
        nameAr: 'سمك مشوي عدني',
        nameEn: 'Aden Grilled Fish',
        price: '4200.00',
        stockQty: 40,
        isAvailable: true,
      })
      .returning();
    createdProductIds.push(adenDbProd.id);

    const publicStoresRes = await api<{
      stores: Array<{ id: number; slug: string; nameAr: string; nameEn: string; zoneId: number | null; lat: number; lng: number }>;
    }>('/api/public/stores');
    assert.equal(publicStoresRes.status, 200);
    const storesList = publicStoresRes.data.stores;
    assert.ok(storesList.length >= 2, 'Expected registered stores from PostgreSQL via /api/public/stores');

    const sanaaStore = storesList.find((s) => s.slug === sanaaDbStore.slug);
    const adenStore = storesList.find((s) => s.slug === adenDbStore.slug);
    assert.ok(sanaaStore, 'Expected isolated Sanaa test store via /api/public/stores');
    assert.ok(adenStore, 'Expected isolated Aden test store via /api/public/stores');
    sanaaStoreId = sanaaStore.id;
    adenStoreId = adenStore.id;

    const [sanaaRow] = await db.select().from(stores).where(eq(stores.id, sanaaStore.id)).limit(1);
    const [adenRow] = await db.select().from(stores).where(eq(stores.id, adenStore.id)).limit(1);
    originalSanaaRating = sanaaRow?.ratingAvg ?? null;
    originalAdenRating = adenRow?.ratingAvg ?? null;

    const sanaaDetail = await api<{
      store: { id: number; slug: string };
      products: Array<{ id: number; isAvailable: boolean; price: string }>;
    }>(`/api/public/stores/${sanaaStore.slug}`);
    assert.equal(sanaaDetail.status, 200);
    const sanaaProduct = sanaaDetail.data.products.find((p) => p.isAvailable);
    assert.ok(sanaaProduct, 'Expected available product on Sanaa test store');

    const adenDetail = await api<{
      store: { id: number; slug: string };
      products: Array<{ id: number; isAvailable: boolean; price: string }>;
    }>(`/api/public/stores/${adenStore.slug}`);
    assert.equal(adenDetail.status, 200);
    const adenProduct = adenDetail.data.products.find((p) => p.isAvailable);
    assert.ok(adenProduct, 'Expected available product on Aden test store');

    // Quote check on real store
    const quoteRes = await api<{ distanceKm: number; pricing: { subtotal: number; deliveryFee: number; totalAmount: number } }>(
      '/api/public/quote',
      {
        method: 'POST',
        body: {
          storeId: adenStore.id,
          deliveryLat: adenStore.lat + 0.01,
          deliveryLng: adenStore.lng + 0.01,
          items: [{ productId: adenProduct.id, quantity: 1 }],
        },
      },
    );
    assert.equal(quoteRes.status, 200);
    assert.ok(quoteRes.data.pricing.totalAmount > 0);

    // -------------------------------------------------------------------------
    // 2. SEED ISOLATED USERS: SUPER_ADMIN, MERCHANT STAFF (Aden & Sanaa), CUSTOMER, 5 DRIVERS
    // -------------------------------------------------------------------------
    const [adminRole] = await db.select().from(roles).where(eq(roles.code, 'SUPER_ADMIN')).limit(1);
    const [staffRole] = await db.select().from(roles).where(eq(roles.code, 'MERCHANT_STAFF')).limit(1);
    assert.ok(adminRole && staffRole);

    const pwHash = await hashPassword('WesalTestPass#99');
    const [adminUser] = await db
      .insert(users)
      .values({
        email: `dispatch-admin-${suffix}@wesal-test.ye`,
        passwordHash: pwHash,
        fullName: `Dispatch Admin ${suffix}`,
        roleId: adminRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(adminUser.id);

    const adminLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: adminUser.email, password: 'WesalTestPass#99' },
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.data.token;

    // Ensure AUTO mode at start
    const modeInitRes = await api<{ config: { mode: string } }>('/api/admin/dispatch/mode', {
      method: 'POST',
      token: adminToken,
      body: { mode: 'AUTO', driverOfferTimeoutSec: 60, maxLocationAgeMins: 15, retryCooldownSec: 10, maxAutoRetries: 2 },
    });
    assert.equal(modeInitRes.status, 200);
    assert.equal(modeInitRes.data.config.mode, 'AUTO');

    // Merchant staff scoped strictly to Aden store & Sanaa store
    const [adenMerchantUser] = await db
      .insert(users)
      .values({
        email: `aden-staff-${suffix}@wesal-test.ye`,
        passwordHash: pwHash,
        fullName: `Aden Store Staff ${suffix}`,
        roleId: staffRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(adenMerchantUser.id);
    const [adenStaffRow] = await db
      .insert(storeStaff)
      .values({ storeId: adenStore.id, userId: adenMerchantUser.id, staffRole: 'MANAGER', isActive: true })
      .returning();
    createdStoreStaffIds.push(adenStaffRow.id);

    const adenStaffLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: adenMerchantUser.email, password: 'WesalTestPass#99' },
    });
    assert.equal(adenStaffLogin.status, 200);
    const adenStaffToken = adenStaffLogin.data.token;

    const [sanaaMerchantUser] = await db
      .insert(users)
      .values({
        email: `sanaa-staff-${suffix}@wesal-test.ye`,
        passwordHash: pwHash,
        fullName: `Sanaa Store Staff ${suffix}`,
        roleId: staffRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(sanaaMerchantUser.id);
    const [sanaaStaffRow] = await db
      .insert(storeStaff)
      .values({ storeId: sanaaStore.id, userId: sanaaMerchantUser.id, staffRole: 'MANAGER', isActive: true })
      .returning();
    createdStoreStaffIds.push(sanaaStaffRow.id);

    const sanaaStaffLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: sanaaMerchantUser.email, password: 'WesalTestPass#99' },
    });
    assert.equal(sanaaStaffLogin.status, 200);
    const sanaaStaffToken = sanaaStaffLogin.data.token;

    // Customer + Fund Customer Wallet for Wallet Payment + Refund test
    const custReg = await api<{ token: string; user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `cust-dispatch-${suffix}@wesal-test.ye`,
        password: 'CustomerPass#123',
        fullName: `Real Customer ${suffix}`,
        role: 'CUSTOMER',
      },
    });
    assert.equal(custReg.status, 201);
    createdUserIds.push(custReg.data.user.id);
    const custToken = custReg.data.token;

    const [custRow] = await db.select().from(customers).where(eq(customers.userId, custReg.data.user.id)).limit(1);
    assert.ok(custRow);
    createdCustomerIds.push(custRow.id);

    await db.update(wallets).set({ balance: '100000.00' }).where(eq(wallets.userId, custReg.data.user.id));

    // Create 5 Drivers in Aden zone:
    // 1) drvClose (APPROVED, online, fresh GPS ~100m away) -> SHOULD BE CHOSEN FIRST
    // 2) drvFar (APPROVED, online, fresh GPS ~1.5km away) -> BACKUP AFTER REJECT/EXPIRE
    // 3) drvStaleGps (APPROVED, online, GPS 45 min old) -> EXCLUDED (STALE_GPS)
    // 4) drvOffline (APPROVED, offline, fresh GPS) -> EXCLUDED (OFFLINE)
    // 5) drvPending (PENDING KYC) -> EXCLUDED (NOT_VERIFIED)
    const createDriver = async (tag: string, vehicleType: string) => {
      const reg = await api<{ token: string; user: { id: number }; driver: { id: number } }>('/api/auth/register', {
        method: 'POST',
        body: {
          email: `drv-${tag}-${suffix}@wesal-test.ye`,
          password: 'DriverPass#123',
          fullName: `Driver ${tag} ${suffix}`,
          role: 'DRIVER',
          vehicleType,
          plateNumber: `ADN-${tag}-${suffix}`,
          nationalId: `NID-${tag}-${suffix}`,
        },
      });
      assert.equal(reg.status, 201);
      createdUserIds.push(reg.data.user.id);
      createdDriverIds.push(reg.data.driver.id);
      return { token: reg.data.token, userId: reg.data.user.id, driverId: reg.data.driver.id };
    };

    const drvClose = await createDriver('close', 'MOTORCYCLE');
    const drvFar = await createDriver('far', 'CAR');
    const drvStaleGps = await createDriver('stale', 'MOTORCYCLE');
    const drvOffline = await createDriver('offline', 'MOTORCYCLE');
    const drvPending = await createDriver('pending', 'MOTORCYCLE');

    await db
      .update(drivers)
      .set({ verificationStatus: 'APPROVED', isOnline: true, zoneId: adenStore.zoneId })
      .where(inArray(drivers.id, [drvClose.driverId, drvFar.driverId, drvStaleGps.driverId]));

    await db
      .update(drivers)
      .set({ verificationStatus: 'APPROVED', isOnline: false, zoneId: adenStore.zoneId })
      .where(eq(drivers.id, drvOffline.driverId));

    await db
      .update(drivers)
      .set({ zoneId: adenStore.zoneId })
      .where(eq(drivers.id, drvPending.driverId));

    // Fresh GPS via HTTP endpoints (+ offline batch sync test for drvFar)
    const locCloseRes = await api('/api/driver/location', {
      method: 'POST',
      token: drvClose.token,
      body: { lat: adenStore.lat + 0.0008, lng: adenStore.lng + 0.0008, speedKmh: 28 },
    });
    assert.equal(locCloseRes.status, 200);

    const locFarBatchRes = await api<{ synced: number }>('/api/driver/location/batch', {
      method: 'POST',
      token: drvFar.token,
      body: {
        points: [
          { lat: adenStore.lat + 0.015, lng: adenStore.lng + 0.015, speedKmh: 35 },
          { lat: adenStore.lat + 0.012, lng: adenStore.lng + 0.012, speedKmh: 38 },
        ],
      },
    });
    assert.equal(locFarBatchRes.status, 200);
    assert.equal(locFarBatchRes.data.synced, 2);

    // Offline driver fresh GPS & Stale driver 45-min-old GPS
    await db
      .update(drivers)
      .set({ currentLat: adenStore.lat + 0.0002, currentLng: adenStore.lng + 0.0002, lastLocationAt: new Date() })
      .where(eq(drivers.id, drvOffline.driverId));

    await db
      .update(drivers)
      .set({
        currentLat: adenStore.lat + 0.0001, // even closer, MUST BE EXCLUDED due to stale GPS!
        currentLng: adenStore.lng + 0.0001,
        lastLocationAt: new Date(Date.now() - 45 * 60 * 1000),
      })
      .where(eq(drivers.id, drvStaleGps.driverId));

    // -------------------------------------------------------------------------
    // 3. CONNECT WEBSOCKETS + RBAC ISOLATION TESTS
    // -------------------------------------------------------------------------
    wsAdmin = await connectWs(adminToken);
    wsCust = await connectWs(custToken);
    wsDrvClose = await connectWs(drvClose.token);
    wsDrvFar = await connectWs(drvFar.token);

    // RBAC Check: Customer cannot read dispatch overview or change mode
    const custAdminOverview = await api('/api/admin/dispatch/overview', { token: custToken });
    assert.equal(custAdminOverview.status, 403);
    const custChangeMode = await api('/api/admin/dispatch/mode', {
      method: 'POST',
      token: custToken,
      body: { mode: 'MANUAL' },
    });
    assert.equal(custChangeMode.status, 403);

    // Unapproved driver cannot read offers or go online
    const pendingOffers = await api('/api/driver/offers', { token: drvPending.token });
    assert.equal(pendingOffers.status, 403);

    // -------------------------------------------------------------------------
    // 4. ORDER #1 (REAL ADEN STORE) -> SMART AUTO PICK CLOSEST + REJECT CASCADE + STALE GPS EXCLUSION + FULL LIFECYCLE
    // -------------------------------------------------------------------------
    const idem1 = `aden-order-${suffix}`;
    const order1Create = await api<{ order: { id: number; orderNumber: string; deliveryOtpCode?: string } }>(
      '/api/customer/orders',
      {
        method: 'POST',
        token: custToken,
        body: {
          storeId: adenStore.id,
          deliveryAddressText: 'عدن — المعلا الشارع الرئيسي',
          deliveryLat: adenStore.lat + 0.01,
          deliveryLng: adenStore.lng + 0.01,
          paymentMethod: 'COD',
          idempotencyKey: idem1,
          items: [{ productId: adenProduct.id, quantity: 1 }],
        },
      },
    );
    assert.equal(order1Create.status, 201);
    const order1Id = order1Create.data.order.id;
    createdOrderIds.push(order1Id);

    // Idempotency duplicate retry returns 200 deduplicated
    const order1Dup = await api<{ order: { id: number }; deduplicated?: boolean }>('/api/customer/orders', {
      method: 'POST',
      token: custToken,
      body: {
        storeId: adenStore.id,
        deliveryAddressText: 'عدن — المعلا الشارع الرئيسي',
        deliveryLat: adenStore.lat + 0.01,
        deliveryLng: adenStore.lng + 0.01,
        paymentMethod: 'COD',
        idempotencyKey: idem1,
        items: [{ productId: adenProduct.id, quantity: 1 }],
      },
    });
    assert.equal(order1Dup.status, 200);
    assert.equal(order1Dup.data.deduplicated, true);
    assert.equal(order1Dup.data.order.id, order1Id);

    // Tenant isolation: Sanaa merchant staff CANNOT accept Aden store order (must return 403)
    const crossTenantAccept = await api(`/api/merchant/orders/${order1Id}/accept`, {
      method: 'POST',
      token: sanaaStaffToken,
      body: { prepMinutes: 15 },
    });
    assert.equal(crossTenantAccept.status, 403);

    // Aden merchant progresses PENDING -> ACCEPTED -> PREPARING -> READY_FOR_PICKUP
    assert.equal(
      (await api(`/api/merchant/orders/${order1Id}/accept`, { method: 'POST', token: adenStaffToken, body: { prepMinutes: 15 } })).status,
      200,
    );
    assert.equal(
      (await api(`/api/merchant/orders/${order1Id}/preparing`, { method: 'POST', token: adenStaffToken })).status,
      200,
    );
    const readyRes1 = await api<{ order: { status: string }; dispatchOffer: { id: number; driverId: number } | null }>(
      `/api/merchant/orders/${order1Id}/ready`,
      { method: 'POST', token: adenStaffToken },
    );
    assert.equal(readyRes1.status, 200);
    assert.equal(readyRes1.data.order.status, 'READY_FOR_PICKUP');
    assert.ok(readyRes1.data.dispatchOffer, 'Expected automatic dispatch offer');
    // Must pick drvClose (not stale GPS driver even though stale driver is 0.0001 deg closer!)
    assert.equal(readyRes1.data.dispatchOffer!.driverId, drvClose.driverId);

    // Verify stale GPS driver and offline driver got zero offers
    const staleOffers = await api<{ offers: unknown[] }>('/api/driver/offers', { token: drvStaleGps.token });
    assert.equal(staleOffers.status, 200);
    assert.equal(staleOffers.data.offers.length, 0);

    // Verify dispatch overview telemetry reports exclusion reasons accurately
    const overview1 = await api<{
      config: { mode: string };
      driversPool: Array<{
        id: number;
        gpsFresh: boolean;
        focusEvaluation: { eligible: boolean; reasonCode: string | null } | null;
      }>;
    }>(`/api/admin/dispatch/overview?orderId=${order1Id}`, { token: adminToken });
    assert.equal(overview1.status, 200);
    const staleDiag = overview1.data.driversPool.find((d) => d.id === drvStaleGps.driverId);
    assert.ok(staleDiag && staleDiag.gpsFresh === false && staleDiag.focusEvaluation?.eligible === false && staleDiag.focusEvaluation?.reasonCode === 'STALE_GPS');
    const offlineDiag = overview1.data.driversPool.find((d) => d.id === drvOffline.driverId);
    assert.ok(offlineDiag && offlineDiag.focusEvaluation?.eligible === false && offlineDiag.focusEvaluation?.reasonCode === 'OFFLINE');
    const pendingDiag = overview1.data.driversPool.find((d) => d.id === drvPending.driverId);
    assert.ok(pendingDiag && pendingDiag.focusEvaluation?.eligible === false && pendingDiag.focusEvaluation?.reasonCode === 'NOT_VERIFIED');

    // drvClose sees offer -> rejects -> automatically cascades to drvFar!
    const closeOffersBefore = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', {
      token: drvClose.token,
    });
    assert.equal(closeOffersBefore.status, 200);
    const closeOffer = closeOffersBefore.data.offers.find((o) => o.orderId === order1Id);
    assert.ok(closeOffer);

    const rejectRes = await api<{ ok: boolean; reassignedOffer: { id: number; driverId: number } | null }>(
      `/api/driver/offers/${closeOffer.id}/reject`,
      { method: 'POST', token: drvClose.token, body: { reason: 'Traffic congestion' } },
    );
    assert.equal(rejectRes.status, 200);
    assert.ok(rejectRes.data.reassignedOffer);
    assert.equal(rejectRes.data.reassignedOffer!.driverId, drvFar.driverId);

    // Rejected offer is GONE from drvClose offers
    const closeOffersAfterReject = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', {
      token: drvClose.token,
    });
    assert.equal(closeOffersAfterReject.data.offers.some((o) => o.orderId === order1Id), false);

    // WS event arrived at drvFar
    await waitForEvent(
      wsDrvFar.messages,
      (m) => m.event === 'driver:offer_created' && Number(m.payload?.orderId) === order1Id,
    );

    // Concurrent race check: drvFar & stale/unauthorized drvClose try accepting; only drvFar succeeds
    const farOffers = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', {
      token: drvFar.token,
    });
    const farOffer = farOffers.data.offers.find((o) => o.orderId === order1Id);
    assert.ok(farOffer);

    const [acceptFar, acceptWrongDrv] = await Promise.all([
      api<{ order: { id: number; status: string; deliveryOtpCode?: string } }>(`/api/driver/offers/${farOffer.id}/accept`, {
        method: 'POST',
        token: drvFar.token,
      }),
      api(`/api/driver/offers/${farOffer.id}/accept`, {
        method: 'POST',
        token: drvClose.token,
      }),
    ]);
    assert.equal(acceptFar.status, 200);
    assert.equal(acceptFar.data.order.status, 'COURIER_ASSIGNED');
    assert.equal(acceptWrongDrv.status, 409);

    // Accepted offer MUST immediately disappear from /api/driver/offers AND stay absent after WS resync!
    const farOffersAfterAccept = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', {
      token: drvFar.token,
    });
    assert.equal(farOffersAfterAccept.data.offers.some((o) => o.orderId === order1Id), false);

    wsDrvFar.ws.send(JSON.stringify({ type: 'resync' }));
    await waitForEvent(wsDrvFar.messages, (m) => m.event === 'resync:ack');
    const farOffersAfterResync = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', {
      token: drvFar.token,
    });
    assert.equal(farOffersAfterResync.data.offers.some((o) => o.orderId === order1Id), false);

    // Complete pickup -> on the way -> delivered (with deliveryOtpCode) -> customer tracking & review!
    assert.equal(
      (await api(`/api/driver/orders/${order1Id}/milestone`, { method: 'POST', token: drvFar.token, body: { milestone: 'ARRIVED_AT_STORE' } })).status,
      200,
    );
    assert.equal(
      (await api(`/api/driver/orders/${order1Id}/status`, { method: 'POST', token: drvFar.token, body: { status: 'PICKED_UP' } })).status,
      200,
    );
    assert.equal(
      (await api(`/api/driver/orders/${order1Id}/status`, { method: 'POST', token: drvFar.token, body: { status: 'ON_THE_WAY' } })).status,
      200,
    );

    const trackBeforeDeliver = await api<{ order: { status: string; deliveryOtpCode?: string } }>(
      `/api/customer/orders/${order1Id}`,
      { token: custToken },
    );
    assert.equal(trackBeforeDeliver.status, 200);
    assert.equal(trackBeforeDeliver.data.order.status, 'ON_THE_WAY');

    const deliveredRes = await api<{ order: { status: string; paymentStatus: string } }>(
      `/api/driver/orders/${order1Id}/status`,
      {
        method: 'POST',
        token: drvFar.token,
        body: {
          status: 'DELIVERED',
          deliveryOtp: trackBeforeDeliver.data.order.deliveryOtpCode || undefined,
          proofNote: 'تم التسليم بنجاح للعميل في عدن',
        },
      },
    );
    assert.equal(deliveredRes.status, 200);
    assert.equal(deliveredRes.data.order.status, 'DELIVERED');
    assert.equal(deliveredRes.data.order.paymentStatus, 'PAID');

    const reviewRes = await api(`/api/customer/orders/${order1Id}/review`, {
      method: 'POST',
      token: custToken,
      body: { merchantRating: 5, courierRating: 5, comment: 'خدمة ممتازة وتوصيل سريع' },
    });
    assert.equal(reviewRes.status, 201);

    // -------------------------------------------------------------------------
    // 5. EXPIRY SWEEP CASCADE + NO ELIGIBLE DRIVER ESCALATION + MANUAL MODE OVERRIDE
    // -------------------------------------------------------------------------
    const order2Create = await api<{ order: { id: number; orderNumber: string } }>('/api/customer/orders', {
      method: 'POST',
      token: custToken,
      body: {
        storeId: adenStore.id,
        deliveryAddressText: 'عدن — كريتر',
        deliveryLat: adenStore.lat + 0.004,
        deliveryLng: adenStore.lng + 0.004,
        paymentMethod: 'WALLET',
        idempotencyKey: `aden-order2-${suffix}`,
        items: [{ productId: adenProduct.id, quantity: 1 }],
      },
    });
    assert.equal(order2Create.status, 201);
    const order2Id = order2Create.data.order.id;
    createdOrderIds.push(order2Id);

    await api(`/api/merchant/orders/${order2Id}/accept`, { method: 'POST', token: adenStaffToken, body: { prepMinutes: 10 } });
    await api(`/api/merchant/orders/${order2Id}/preparing`, { method: 'POST', token: adenStaffToken });
    const ready2 = await api<{ dispatchOffer: { id: number; driverId: number } | null }>(
      `/api/merchant/orders/${order2Id}/ready`,
      { method: 'POST', token: adenStaffToken },
    );
    assert.equal(ready2.status, 200);
    assert.ok(ready2.data.dispatchOffer);
    const firstOfferId2 = ready2.data.dispatchOffer!.id;
    const firstDriverId2 = ready2.data.dispatchOffer!.driverId;

    // Backdate offer expiresAt -> call sweep-expired -> must expire & cascade to the other online Aden driver
    await db
      .update(driverAssignments)
      .set({ expiresAt: new Date(Date.now() - 120000) })
      .where(eq(driverAssignments.id, firstOfferId2));

    const sweepRes = await api<{ expiredOrderIds: number[]; cascadedCount: number }>('/api/admin/dispatch/sweep-expired', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(sweepRes.status, 200);
    assert.ok(sweepRes.data.expiredOrderIds.includes(order2Id));
    assert.ok(sweepRes.data.cascadedCount >= 1);

    const expectedSecondDrv = firstDriverId2 === drvClose.driverId ? drvFar.driverId : drvClose.driverId;
    const secondDrvToken = expectedSecondDrv === drvClose.driverId ? drvClose.token : drvFar.token;
    const secondDrvOffers = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', {
      token: secondDrvToken,
    });
    assert.equal(secondDrvOffers.data.offers.some((o) => o.orderId === order2Id), true);

    // Partial refund validation on WALLET payment (over-refund 400, valid partial refund 201)
    const [order2Payment] = await db.select().from(payments).where(eq(payments.orderId, order2Id)).limit(1);
    assert.ok(order2Payment);
    const badRefund = await api('/api/admin/finance/refunds', {
      method: 'POST',
      token: adminToken,
      body: { orderId: order2Id, amount: Number(order2Payment.amount) + 1000, reason: 'Over refund test' },
    });
    assert.equal(badRefund.status, 400);

    const partialRefundAmt = Math.max(1, Math.round(Number(order2Payment.amount) / 4));
    const goodRefund = await api('/api/admin/finance/refunds', {
      method: 'POST',
      token: adminToken,
      body: { orderId: order2Id, amount: partialRefundAmt, reason: 'Partial compensation' },
    });
    assert.equal(goodRefund.status, 201);

    // Now test MANUAL MODE switch + Zero conflict with AUTO mode!
    const switchManual = await api<{ config: { mode: string } }>('/api/admin/dispatch/mode', {
      method: 'POST',
      token: adminToken,
      body: { mode: 'MANUAL' },
    });
    assert.equal(switchManual.status, 200);
    assert.equal(switchManual.data.config.mode, 'MANUAL');

    await waitForEvent(wsAdmin.messages, (m) => m.event === 'dispatch:mode_changed' && m.payload?.mode === 'MANUAL');

    const order3Create = await api<{ order: { id: number; orderNumber: string } }>('/api/customer/orders', {
      method: 'POST',
      token: custToken,
      body: {
        storeId: adenStore.id,
        deliveryAddressText: 'عدن — خور مكسر',
        deliveryLat: adenStore.lat + 0.006,
        deliveryLng: adenStore.lng + 0.006,
        paymentMethod: 'COD',
        idempotencyKey: `aden-order3-${suffix}`,
        items: [{ productId: adenProduct.id, quantity: 1 }],
      },
    });
    assert.equal(order3Create.status, 201);
    const order3Id = order3Create.data.order.id;
    createdOrderIds.push(order3Id);

    await api(`/api/merchant/orders/${order3Id}/accept`, { method: 'POST', token: adenStaffToken, body: { prepMinutes: 12 } });
    await api(`/api/merchant/orders/${order3Id}/preparing`, { method: 'POST', token: adenStaffToken });
    const ready3Manual = await api<{ order: { status: string }; dispatchOffer: unknown | null }>(
      `/api/merchant/orders/${order3Id}/ready`,
      { method: 'POST', token: adenStaffToken },
    );
    assert.equal(ready3Manual.status, 200);
    assert.equal(ready3Manual.data.dispatchOffer, null, 'MANUAL mode must NOT dispatch automatically');

    const manualOverview = await api<{ queues: { waiting: Array<{ id: number }> } }>('/api/admin/dispatch/overview', {
      token: adminToken,
    });
    assert.equal(manualOverview.data.queues.waiting.some((q) => q.id === order3Id), true);

    // Admin directly assigns order #3 to drvClose in MANUAL mode
    const directAssignRes = await api<{ dispatched: boolean; offer: { id: number; status: string; driverId: number } }>(
      `/api/admin/dispatch/orders/${order3Id}/trigger`,
      {
        method: 'POST',
        token: adminToken,
        body: { driverId: drvClose.driverId, directAssign: true },
      },
    );
    assert.equal(directAssignRes.status, 200);
    assert.equal(directAssignRes.data.dispatched, true);
    assert.equal(directAssignRes.data.offer.driverId, drvClose.driverId);

    // Switch back to AUTO + test NO ELIGIBLE DRIVER alert on real Sanaa store with drivers offline
    await api('/api/admin/dispatch/mode', { method: 'POST', token: adminToken, body: { mode: 'AUTO' } });
    await db.update(drivers).set({ isOnline: false }).where(inArray(drivers.id, [drvClose.driverId, drvFar.driverId, drvStaleGps.driverId]));

    // Temporarily place order #4 at Sanaa (drivers 20 & 21 in Sanaa have stale GPS > 15 mins so they are excluded!)
    const order4Create = await api<{ order: { id: number; orderNumber: string } }>('/api/customer/orders', {
      method: 'POST',
      token: custToken,
      body: {
        storeId: sanaaStore.id,
        deliveryAddressText: 'صنعاء — شارع حدة',
        deliveryLat: sanaaStore.lat + 0.005,
        deliveryLng: sanaaStore.lng + 0.005,
        paymentMethod: 'WALLET',
        idempotencyKey: `sanaa-order4-${suffix}`,
        items: [{ productId: sanaaProduct.id, quantity: 1 }],
      },
    });
    assert.equal(order4Create.status, 201);
    const order4Id = order4Create.data.order.id;
    createdOrderIds.push(order4Id);

    await api(`/api/merchant/orders/${order4Id}/accept`, { method: 'POST', token: sanaaStaffToken, body: { prepMinutes: 10 } });
    await api(`/api/merchant/orders/${order4Id}/preparing`, { method: 'POST', token: sanaaStaffToken });
    const ready4NoDriver = await api<{ dispatchOffer: unknown | null }>(`/api/merchant/orders/${order4Id}/ready`, {
      method: 'POST',
      token: sanaaStaffToken,
    });
    assert.equal(ready4NoDriver.status, 200);
    assert.equal(ready4NoDriver.data.dispatchOffer, null);

    // Verify Admin escalation WS event + audit log DISPATCH_NO_ELIGIBLE_DRIVER + Admin notification
    await waitForEvent(
      wsAdmin.messages,
      (m) => m.event === 'dispatch:needs_attention' && Number(m.payload?.orderId) === order4Id,
    );
    const noDrvLogs = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, 'ORDER'), eq(auditLogs.entityId, String(order4Id))))
      .orderBy(desc(auditLogs.id));
    assert.equal(noDrvLogs.some((l) => l.action === 'DISPATCH_NO_ELIGIBLE_DRIVER'), true);

    // Also test customer cancellation + wallet refund on fresh pending order #5 at Sanaa
    const order5Create = await api<{ order: { id: number } }>('/api/customer/orders', {
      method: 'POST',
      token: custToken,
      body: {
        storeId: sanaaStore.id,
        deliveryAddressText: 'صنعاء — التحرير',
        deliveryLat: sanaaStore.lat + 0.004,
        deliveryLng: sanaaStore.lng + 0.004,
        paymentMethod: 'WALLET',
        idempotencyKey: `sanaa-order5-${suffix}`,
        items: [{ productId: sanaaProduct.id, quantity: 1 }],
      },
    });
    assert.equal(order5Create.status, 201);
    createdOrderIds.push(order5Create.data.order.id);
    const cancelRes = await api<{ order: { status: string; paymentStatus: string } }>(
      `/api/customer/orders/${order5Create.data.order.id}/cancel`,
      { method: 'POST', token: custToken, body: { reason: 'Customer changed mind' } },
    );
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.order.status, 'CANCELLED');
  } finally {
    wsAdmin?.close();
    wsCust?.close();
    wsDrvClose?.close();
    wsDrvFar?.close();

    // Restore AUTO dispatch config defaults cleanly
    if (adminToken) {
      await api('/api/admin/dispatch/mode', {
        method: 'POST',
        token: adminToken,
        body: { mode: 'AUTO', driverOfferTimeoutSec: 90, maxLocationAgeMins: 15, retryCooldownSec: 20, maxAutoRetries: 3 },
      }).catch(() => {});
    }

    if (sanaaStoreId && originalSanaaRating !== null) {
      await db.update(stores).set({ ratingAvg: originalSanaaRating }).where(eq(stores.id, sanaaStoreId));
    }
    if (adenStoreId && originalAdenRating !== null) {
      await db.update(stores).set({ ratingAvg: originalAdenRating }).where(eq(stores.id, adenStoreId));
    }

    if (createdOrderIds.length > 0) {
      await db.delete(reviews).where(inArray(reviews.orderId, createdOrderIds));
      await db.delete(refunds).where(inArray(refunds.orderId, createdOrderIds));
      await db.delete(driverLocations).where(inArray(driverLocations.orderId, createdOrderIds));
      await db.delete(driverAssignments).where(inArray(driverAssignments.orderId, createdOrderIds));
      await db.delete(statusHistory).where(inArray(statusHistory.orderId, createdOrderIds));
      await db.delete(payments).where(inArray(payments.orderId, createdOrderIds));
      await db.delete(orderItems).where(inArray(orderItems.orderId, createdOrderIds));
      await db.delete(orders).where(inArray(orders.id, createdOrderIds));
    }
    if (createdDriverIds.length > 0) {
      await db.delete(driverLocations).where(inArray(driverLocations.driverId, createdDriverIds));
      await db.delete(driverAssignments).where(inArray(driverAssignments.driverId, createdDriverIds));
      await db.delete(drivers).where(inArray(drivers.id, createdDriverIds));
    }
    if (createdStoreStaffIds.length > 0) {
      await db.delete(storeStaff).where(inArray(storeStaff.id, createdStoreStaffIds));
    }
    if (createdProductIds.length > 0) {
      await db.delete(products).where(inArray(products.id, createdProductIds));
    }
    if (createdCategoryIds.length > 0) {
      await db.delete(categories).where(inArray(categories.id, createdCategoryIds));
    }
    if (createdStoreIds.length > 0) {
      await db.delete(stores).where(inArray(stores.id, createdStoreIds));
    }
    if (createdMerchantIds.length > 0) {
      await db.delete(merchants).where(inArray(merchants.id, createdMerchantIds));
    }
    if (createdZoneIds.length > 0) {
      await db.delete(deliveryZones).where(inArray(deliveryZones.id, createdZoneIds));
    }
    if (createdCustomerIds.length > 0) {
      await db.delete(customers).where(inArray(customers.id, createdCustomerIds));
    }
    if (createdUserIds.length > 0) {
      await db
        .update(platformSettings)
        .set({ updatedByUserId: null })
        .where(inArray(platformSettings.updatedByUserId, createdUserIds));
      await db.delete(statusHistory).where(inArray(statusHistory.changedByUserId, createdUserIds));
      await db.delete(refunds).where(inArray(refunds.processedByUserId, createdUserIds));
      const wRows = await db.select({ id: wallets.id }).from(wallets).where(inArray(wallets.userId, createdUserIds));
      if (wRows.length > 0) {
        await db.delete(walletTransactions).where(inArray(walletTransactions.walletId, wRows.map((w) => w.id)));
      }
      await db.delete(wallets).where(inArray(wallets.userId, createdUserIds));
      await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(sessions).where(inArray(sessions.userId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await createPool().end();
  }
});
