import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq, inArray } from 'drizzle-orm';
import { createPool, db } from '../db/index.ts';
import {
  auditLogs,
  categories,
  customers,
  documents,
  driverAssignments,
  driverLocations,
  drivers,
  merchants,
  notifications,
  orderItems,
  orders,
  payments,
  products,
  refunds,
  reviews,
  roles,
  sessions,
  staffActivityLogs,
  statusHistory,
  storeStaff,
  stores,
  users,
  wallets,
  walletTransactions,
} from '../db/schema.ts';
import { buildStoreSlugLookupCandidates } from '../core/catalogIntegrity.ts';
import { buildAdminPendingQueueSummary, sortDriversForReview } from '../core/verificationWorkflow.ts';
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
  payload?: Record<string, unknown>;
}

function connectWs(token?: string): Promise<{ ws: WebSocket; messages: WsMsg[]; close: () => void }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(token ? `${WS_URL}?token=${encodeURIComponent(token)}` : WS_URL);
    const messages: WsMsg[] = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('WebSocket connect timeout'));
    }, 6000);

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
      reject(new Error('WebSocket error'));
    });
  });
}

async function waitForEvent(
  messages: WsMsg[],
  predicate: (m: WsMsg) => boolean,
  timeoutMs = 7000,
): Promise<WsMsg> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const hit = messages.find(predicate);
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for WS event after ${timeoutMs}ms`);
}

test('buildStoreSlugLookupCandidates decodes encoded/double-encoded and NFC-normalized Arabic slugs', () => {
  const rawSlug = 'مطعم-ريماس-0twq';
  const onceEncoded = encodeURIComponent(rawSlug);
  const twiceEncoded = encodeURIComponent(onceEncoded);

  assert.ok(buildStoreSlugLookupCandidates(rawSlug).includes(rawSlug));
  assert.ok(buildStoreSlugLookupCandidates(onceEncoded).includes(rawSlug));
  assert.ok(buildStoreSlugLookupCandidates(twiceEncoded).includes(rawSlug));
  assert.ok(buildStoreSlugLookupCandidates(`  ${onceEncoded}  `).includes(rawSlug));
});

test('sortDriversForReview & buildAdminPendingQueueSummary prioritize PENDING and NEEDS_MORE_INFO queues accurately', () => {
  const sorted = sortDriversForReview([
    { id: 10, verificationStatus: 'APPROVED' },
    { id: 11, verificationStatus: 'REJECTED' },
    { id: 12, verificationStatus: 'PENDING' },
    { id: 13, verificationStatus: 'NEEDS_MORE_INFO' },
    { id: 14, verificationStatus: 'PENDING' },
  ]);
  assert.deepEqual(
    sorted.map((d) => d.id),
    [14, 12, 13, 10, 11],
  );

  const summary = buildAdminPendingQueueSummary({
    merchants: [{ verificationStatus: 'PENDING' }, { verificationStatus: 'APPROVED' }],
    drivers: [{ verificationStatus: 'PENDING' }, { verificationStatus: 'NEEDS_MORE_INFO' }, { verificationStatus: 'APPROVED' }],
    documents: [{ status: 'PENDING' }, { status: 'APPROVED' }],
  });
  assert.deepEqual(summary, {
    pendingMerchants: 1,
    pendingDrivers: 2,
    pendingDocs: 1,
    totalPendingActions: 4,
  });
});

test('E2E: Store + Meal instant approval visibility parity & Driver signup -> Admin queue -> Approval unlock -> Real Delivery', async () => {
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
  const createdDocumentIds: number[] = [];

  let adminWs: { close: () => void; messages: WsMsg[] } | null = null;
  let guestWs: { close: () => void; messages: WsMsg[] } | null = null;
  let driverWs: { close: () => void; messages: WsMsg[] } | null = null;

  try {
    // 1. Seed a real temporary ADMIN account directly in DB for isolated verification
    const [adminRole] = await db.select().from(roles).where(eq(roles.code, 'ADMIN')).limit(1);
    assert.ok(adminRole, 'ADMIN role must exist');
    const adminEmail = `test-admin-flow-${suffix}@wesal-verify.local`;
    const adminPass = `AdmPass#${suffix}!`;
    const [adminUser] = await db
      .insert(users)
      .values({
        email: adminEmail,
        fullName: `مدير اختبار ${suffix}`,
        phone: `+9677709${Math.floor(1000 + Math.random() * 8999)}`,
        passwordHash: await hashPassword(adminPass),
        roleId: adminRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(adminUser.id);

    const adminLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { identifier: adminEmail, password: adminPass, expectedPortal: 'ADMIN' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;

    adminWs = await connectWs(adminToken);
    guestWs = await connectWs();

    // 2. Register Merchant + Arabic Store + Meal -> Hidden before approval -> Instant live visibility after Admin approval
    const merchEmail = `test-merch-${suffix}@wesal-verify.local`;
    const merchPass = `MerPass#${suffix}!`;
    const merchReg = await api<{
      token: string;
      user: { id: number };
      merchant: { id: number; verificationStatus: string };
      store: { id: number; slug: string; nameAr: string };
    }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: merchEmail,
        password: merchPass,
        fullName: `صاحب مطعم ${suffix}`,
        phone: `+9677718${Math.floor(1000 + Math.random() * 8999)}`,
        role: 'MERCHANT',
        storeNameAr: `مطعم الأصالة ${suffix}`,
        storeNameEn: `Asalah Kitchen ${suffix}`,
        storeType: 'restaurant',
        crNumber: `CR-${suffix}`,
        city: 'صنعاء',
        addressText: 'شارع حدة - صنعاء',
        lat: 15.3547,
        lng: 44.1912,
      },
    });
    assert.equal(merchReg.status, 201);
    createdUserIds.push(merchReg.data.user.id);
    createdMerchantIds.push(merchReg.data.merchant.id);
    createdStoreIds.push(merchReg.data.store.id);
    const merchToken = merchReg.data.token;
    const storeSlug = merchReg.data.store.slug;
    const storeId = merchReg.data.store.id;

    // Create category + 1 available meal + 1 out-of-stock meal
    const catRes = await api<{ category: { id: number } }>('/api/merchant/categories', {
      method: 'POST',
      token: merchToken,
      body: { storeId, nameAr: 'الأطباق الرئيسية', nameEn: 'Main Dishes' },
    });
    assert.equal(catRes.status, 201);
    createdCategoryIds.push(catRes.data.category.id);

    const meal1Res = await api<{ product: { id: number; nameAr: string } }>('/api/merchant/products', {
      method: 'POST',
      token: merchToken,
      body: {
        storeId,
        categoryId: catRes.data.category.id,
        nameAr: `مندي دجاج ${suffix}`,
        nameEn: `Chicken Mandi ${suffix}`,
        descriptionAr: 'وجبة طازجة',
        descriptionEn: 'Fresh dish',
        price: 2500,
        stockQty: 15,
        isAvailable: true,
      },
    });
    assert.equal(meal1Res.status, 201);
    createdProductIds.push(meal1Res.data.product.id);

    const meal2Res = await api<{ product: { id: number } }>('/api/merchant/products', {
      method: 'POST',
      token: merchToken,
      body: {
        storeId,
        categoryId: catRes.data.category.id,
        nameAr: `عصيدة ${suffix}`,
        nameEn: `Aseed ${suffix}`,
        price: 1200,
        stockQty: 0,
        isAvailable: false,
      },
    });
    assert.equal(meal2Res.status, 201);
    createdProductIds.push(meal2Res.data.product.id);

    // Must NOT appear publicly or broadcast catalog:updated while PENDING
    const pendingBroadcasts = guestWs.messages.filter(
      (m) =>
        m.event === 'catalog:updated' &&
        (Number(m.payload?.merchantId) === merchReg.data.merchant.id || Number(m.payload?.storeId) === storeId),
    );
    assert.equal(pendingBroadcasts.length, 0, 'PENDING merchant product edits must not emit public catalog:updated');
    const pubBefore = await api<{ stores: Array<{ id: number }> }>('/api/public/stores');
    assert.equal(pubBefore.data.stores.some((s) => s.id === storeId), false);
    const detailBefore = await api(`/api/public/stores/${encodeURIComponent(storeSlug)}`);
    assert.equal(detailBefore.status, 404);

    // Admin approves merchant -> WS catalog:updated fires -> Store & meals live immediately across slug variants
    const verifyMerch = await api<{ merchant: { verificationStatus: string } }>(
      `/api/admin/merchants/${merchReg.data.merchant.id}/verify`,
      { method: 'POST', token: adminToken, body: { status: 'APPROVED' } },
    );
    assert.equal(verifyMerch.status, 200);
    assert.equal(verifyMerch.data.merchant.verificationStatus, 'APPROVED');

    await waitForEvent(guestWs.messages, (m) => m.event === 'catalog:updated' && Number(m.payload?.merchantId) === merchReg.data.merchant.id);

    // Adding a product after approval MUST immediately broadcast catalog:updated and appear publicly without manual copy/paste
    const meal3Res = await api<{ product: { id: number; nameAr: string } }>('/api/merchant/products', {
      method: 'POST',
      token: merchToken,
      body: {
        storeId,
        nameAr: `سلته طازجة ${suffix}`,
        nameEn: `Fresh Saltah ${suffix}`,
        price: 1800,
        stockQty: 20,
        isAvailable: true,
      },
    });
    assert.equal(meal3Res.status, 201);
    createdProductIds.push(meal3Res.data.product.id);
    await waitForEvent(
      guestWs.messages,
      (m) =>
        m.event === 'catalog:updated' &&
        Number(m.payload?.storeId) === storeId &&
        Number(m.payload?.productId) === meal3Res.data.product.id,
    );

    const pubAfter = await api<{ stores: Array<{ id: number; productsCount: number; availableProductsCount: number }> }>('/api/public/stores');
    const liveStore = pubAfter.data.stores.find((s) => s.id === storeId);
    assert.ok(liveStore, 'Approved store must immediately appear in /api/public/stores');
    assert.equal(liveStore.productsCount, 3);
    assert.equal(liveStore.availableProductsCount, 2);

    // Both single-encoded and double-encoded Arabic slug must resolve identically with all menu items
    const detailOnce = await api<{
      store: {
        id: number;
        productsCount?: number;
        availableProductsCount?: number;
        estimatedTotalMins?: number;
        busynessStatus?: string;
      };
      products: Array<{ id: number }>;
    }>(
      `/api/public/stores/${encodeURIComponent(storeSlug)}`,
    );
    assert.equal(detailOnce.status, 200);
    assert.equal(detailOnce.data.store.id, storeId);
    assert.equal(detailOnce.data.store.productsCount, 3);
    assert.equal(detailOnce.data.store.availableProductsCount, 2);
    assert.ok(Number(detailOnce.data.store.estimatedTotalMins) >= 15);
    assert.ok(['NORMAL', 'BUSY', 'PEAK'].includes(String(detailOnce.data.store.busynessStatus)));
    assert.equal(detailOnce.data.products.length, 3);

    const detailDouble = await api<{ store: { id: number }; products: Array<{ id: number }> }>(
      `/api/public/stores/${encodeURIComponent(encodeURIComponent(storeSlug))}`,
    );
    assert.equal(detailDouble.status, 200);
    assert.equal(detailDouble.data.store.id, storeId);

    // 2b. Verify merchant can naturally delete/cancel a meal inside their own restaurant and storefront updates live
    const delMeal3 = await api<{ ok: boolean }>(`/api/merchant/products/${meal3Res.data.product.id}`, {
      method: 'DELETE',
      token: merchToken,
    });
    assert.equal(delMeal3.status, 200);
    assert.equal(delMeal3.data.ok, true);
    await waitForEvent(
      guestWs.messages,
      (m) =>
        m.event === 'catalog:updated' &&
        Number(m.payload?.storeId) === storeId &&
        Number(m.payload?.productId) === meal3Res.data.product.id &&
        m.payload?.deleted === true,
    );

    const detailAfterDelete = await api<{ store: { productsCount: number; availableProductsCount: number }; products: Array<{ id: number }> }>(
      `/api/public/stores/${encodeURIComponent(storeSlug)}`,
    );
    assert.equal(detailAfterDelete.status, 200);
    assert.equal(detailAfterDelete.data.store.productsCount, 2);
    assert.equal(detailAfterDelete.data.store.availableProductsCount, 1);
    assert.equal(detailAfterDelete.data.products.some((p) => p.id === meal3Res.data.product.id), false);
    const meal3Idx = createdProductIds.indexOf(meal3Res.data.product.id);
    if (meal3Idx >= 0) createdProductIds.splice(meal3Idx, 1);

    // Confirm copy-from-store endpoint is removed (no manual copy flow left)
    const removedCopyRes = await api(`/api/admin/stores/${storeId}/copy-from-store`, {
      method: 'POST',
      token: adminToken,
      body: { sourceStoreId: storeId },
    });
    assert.equal(removedCopyRes.status, 404, 'copy-from-store endpoint must not exist');

    // 3. Register a new DRIVER -> Verify immediate visibility in Admin queue + notification + blocked until approved -> Admin approves -> Real delivery lifecycle
    const drvEmail = `test-drv-${suffix}@wesal-verify.local`;
    const drvPass = `DrvPass#${suffix}!`;
    const drvReg = await api<{
      token: string;
      user: { id: number; fullName: string };
      driver: { id: number; verificationStatus: string };
    }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: drvEmail,
        password: drvPass,
        fullName: `كابتن اختبار ${suffix}`,
        phone: `+9677727${Math.floor(1000 + Math.random() * 8999)}`,
        role: 'DRIVER',
        vehicleType: 'MOTORCYCLE',
        plateNumber: `YEM-${suffix.slice(-4)}`,
        nationalId: `NID-${suffix}`,
      },
    });
    assert.equal(drvReg.status, 201);
    createdUserIds.push(drvReg.data.user.id);
    createdDriverIds.push(drvReg.data.driver.id);
    const drvToken = drvReg.data.token;
    const drvId = drvReg.data.driver.id;

    // Upload a KYC doc from driver app endpoint
    const uploadRes = await api<{ fileUrl: string }>('/api/uploads', {
      method: 'POST',
      token: drvToken,
      body: {
        filename: `nid-${suffix}.png`,
        dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+f9EAAAAASUVORK5CYII=',
        entityType: 'DRIVER',
      },
    });
    assert.equal(uploadRes.status, 201);

    const docRes = await api<{ document: { id: number } }>('/api/driver/documents', {
      method: 'POST',
      token: drvToken,
      body: { docType: 'NATIONAL_ID', fileUrl: uploadRes.data.fileUrl },
    });
    assert.equal(docRes.status, 201);
    createdDocumentIds.push(docRes.data.document.id);

    // Admin WS receives real-time kyc:updated for DRIVER & Admin Dashboard lists the PENDING driver & notification points to /drivers
    await waitForEvent(
      adminWs.messages,
      (m) => m.event === 'kyc:updated' && m.payload?.entityType === 'DRIVER' && Number(m.payload?.entityId) === drvId,
    );

    const adminDashBefore = await api<{
      kpis: { pendingDrivers: number };
      drivers: Array<{
        id: number;
        verificationStatus: string;
        userIsActive?: boolean;
        userCreatedAt?: string | null;
        documents?: Array<{ id: number; ownerName?: string; mimeType?: string }>;
      }>;
    }>('/api/admin/dashboard', { token: adminToken });
    assert.equal(adminDashBefore.status, 200);
    assert.ok(adminDashBefore.data.kpis.pendingDrivers >= 1);
    const pendingDriverRow = adminDashBefore.data.drivers.find((d) => d.id === drvId);
    assert.ok(pendingDriverRow, 'New driver must immediately appear in Admin dashboard');
    assert.equal(pendingDriverRow.verificationStatus, 'PENDING');
    assert.equal(pendingDriverRow.userIsActive, true, 'Driver row must include real account active status');
    assert.ok(pendingDriverRow.userCreatedAt, 'Driver row must include registration timestamp');
    assert.ok((pendingDriverRow.documents?.length ?? 0) >= 1, 'Uploaded driver KYC document must be attached');
    assert.ok(pendingDriverRow.documents?.[0]?.ownerName, 'Attached driver document must include applicant name');

    const adminNotifs = await api<{ notifications: Array<{ targetRoute?: string; entityId?: number }> }>(
      '/api/notifications',
      { token: adminToken },
    );
    assert.ok(
      adminNotifs.data.notifications.some((n) => n.targetRoute === '/drivers' && n.entityId === drvId),
      'Admin must receive notification with targetRoute /drivers for new driver application',
    );

    // Before approval: Driver CANNOT go online
    const blockedOnline = await api('/api/driver/availability', {
      method: 'POST',
      token: drvToken,
      body: { isOnline: true, lat: 15.355, lng: 44.192 },
    });
    assert.equal(blockedOnline.status, 403);

    // Connect Driver WebSocket and have Admin approve the driver
    driverWs = await connectWs(drvToken);
    const verifyDrv = await api<{ driver: { verificationStatus: string }; approvedDocsCount: number }>(
      `/api/admin/drivers/${drvId}/verify`,
      { method: 'POST', token: adminToken, body: { status: 'APPROVED' } },
    );
    assert.equal(verifyDrv.status, 200);
    assert.equal(verifyDrv.data.driver.verificationStatus, 'APPROVED');

    // Driver gets real-time unlock signal + unlocked profile + goes online with real GPS
    await waitForEvent(
      driverWs.messages,
      (m) => m.event === 'kyc:updated' && m.payload?.entityType === 'DRIVER' && m.payload?.status === 'APPROVED',
    );
    const drvProfAfter = await api<{ driver: { verificationStatus: string } }>('/api/driver/profile', { token: drvToken });
    assert.equal(drvProfAfter.status, 200);
    assert.equal(drvProfAfter.data.driver.verificationStatus, 'APPROVED');

    const goOnline = await api<{ driver: { isOnline: boolean } }>('/api/driver/availability', {
      method: 'POST',
      token: drvToken,
      body: { isOnline: true, lat: 15.3551, lng: 44.1915 },
    });
    assert.equal(goOnline.status, 200);
    assert.equal(goOnline.data.driver.isOnline, true);

    const gpsRes = await api<{ driver: { currentLat: number } }>('/api/driver/location', {
      method: 'POST',
      token: drvToken,
      body: { lat: 15.3552, lng: 44.1916, accuracyMeters: 12 },
    });
    assert.equal(gpsRes.status, 200);

    // 4. Customer orders from newly approved store -> Merchant prepares -> Dispatched to our Driver -> Full delivery lifecycle
    const custEmail = `test-cust-${suffix}@wesal-verify.local`;
    const custPass = `CustPass#${suffix}!`;
    const custReg = await api<{ token: string; user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: custEmail,
        password: custPass,
        fullName: `عميل اختبار ${suffix}`,
        phone: `+9677736${Math.floor(1000 + Math.random() * 8999)}`,
        role: 'CUSTOMER',
      },
    });
    assert.equal(custReg.status, 201);
    createdUserIds.push(custReg.data.user.id);
    const custToken = custReg.data.token;

    const [custRow] = await db.select().from(customers).where(eq(customers.userId, custReg.data.user.id)).limit(1);
    if (custRow) createdCustomerIds.push(custRow.id);

    const ordRes = await api<{ order: { id: number; orderNumber: string; deliveryOtpCode?: string } }>(
      '/api/customer/orders',
      {
        method: 'POST',
        token: custToken,
        body: {
          storeId,
          deliveryAddressText: 'شارع الزبيري - صنعاء',
          deliveryLat: 15.357,
          deliveryLng: 44.194,
          paymentMethod: 'COD',
          items: [{ productId: meal1Res.data.product.id, quantity: 1 }],
        },
      },
    );
    assert.equal(ordRes.status, 201);
    const orderId = ordRes.data.order.id;
    createdOrderIds.push(orderId);
    const otpCode = ordRes.data.order.deliveryOtpCode || '';

    for (const action of ['accept', 'preparing', 'ready'] as const) {
      const stRes = await api(`/api/merchant/orders/${orderId}/${action}`, {
        method: 'POST',
        token: merchToken,
      });
      assert.equal(stRes.status, 200);
    }

    // Wait briefly for auto-dispatch or check driver offers (fallback: direct dispatch via admin if other drivers outrank)
    let myOfferId: number | null = null;
    for (let i = 0; i < 15; i += 1) {
      const offRes = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', { token: drvToken });
      const foundOffer = offRes.data.offers?.find((o) => o.orderId === orderId);
      if (foundOffer) {
        myOfferId = foundOffer.id;
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!myOfferId) {
      const assignRes = await api<{ offer?: { id: number }; reassigned?: boolean }>(
        `/api/admin/orders/${orderId}/reassign`,
        { method: 'POST', token: adminToken, body: { driverId: drvId, directAssign: false } },
      );
      assert.equal(assignRes.status, 200);
      const offRes = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', { token: drvToken });
      myOfferId = offRes.data.offers?.find((o) => o.orderId === orderId)?.id ?? null;
    }
    assert.ok(myOfferId, 'Approved online driver must receive the delivery offer');

    const acceptRes = await api(`/api/driver/offers/${myOfferId}/accept`, {
      method: 'POST',
      token: drvToken,
    });
    assert.equal(acceptRes.status, 200);

    const m1 = await api(`/api/driver/orders/${orderId}/milestone`, {
      method: 'POST',
      token: drvToken,
      body: { milestone: 'ARRIVED_AT_STORE' },
    });
    assert.equal(m1.status, 200);

    const stPick = await api(`/api/driver/orders/${orderId}/status`, {
      method: 'POST',
      token: drvToken,
      body: { status: 'PICKED_UP' },
    });
    assert.equal(stPick.status, 200);

    const stWay = await api(`/api/driver/orders/${orderId}/status`, {
      method: 'POST',
      token: drvToken,
      body: { status: 'ON_THE_WAY' },
    });
    assert.equal(stWay.status, 200);

    const stDeliv = await api(`/api/driver/orders/${orderId}/status`, {
      method: 'POST',
      token: drvToken,
      body: otpCode ? { status: 'DELIVERED', deliveryOtp: otpCode } : { status: 'DELIVERED' },
    });
    assert.equal(stDeliv.status, 200);

    const earnRes = await api<{ totalDeliveries: number; totalEarnings: number }>('/api/driver/earnings', { token: drvToken });
    assert.equal(earnRes.status, 200);
    assert.equal(earnRes.data.totalDeliveries, 1);
    assert.ok(earnRes.data.totalEarnings > 0);
  } finally {
    adminWs?.close();
    guestWs?.close();
    driverWs?.close();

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
    if (createdDocumentIds.length > 0) {
      await db.delete(documents).where(inArray(documents.id, createdDocumentIds));
    }
    if (createdDriverIds.length > 0) {
      await db.delete(documents).where(and(eq(documents.entityType, 'DRIVER'), inArray(documents.entityId, createdDriverIds)));
      await db.delete(driverLocations).where(inArray(driverLocations.driverId, createdDriverIds));
      await db.delete(driverAssignments).where(inArray(driverAssignments.driverId, createdDriverIds));
      await db.delete(drivers).where(inArray(drivers.id, createdDriverIds));
    }
    if (createdStoreStaffIds.length > 0) {
      await db.delete(storeStaff).where(inArray(storeStaff.id, createdStoreStaffIds));
    }
    if (createdStoreIds.length > 0) {
      await db.delete(staffActivityLogs).where(inArray(staffActivityLogs.storeId, createdStoreIds));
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
    if (createdCustomerIds.length > 0) {
      await db.delete(customers).where(inArray(customers.id, createdCustomerIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(statusHistory).where(inArray(statusHistory.changedByUserId, createdUserIds));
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
