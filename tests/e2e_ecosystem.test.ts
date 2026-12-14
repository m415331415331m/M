import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { inArray, eq } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import {
  addresses,
  auditLogs,
  categories,
  commissions,
  customers,
  driverAssignments,
  driverLocations,
  drivers,
  merchants,
  notifications,
  orderItems,
  orders,
  payments,
  products,
  reviews,
  roles,
  statusHistory,
  stores,
  users,
} from '../src/db/schema.ts';
import { hashPassword } from '../src/server/authTokens.ts';

const BASE_URL = 'http://localhost:3000';
const WS_URL = 'ws://localhost:3000/ws';

async function api<T>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;

  const res = await fetch(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

test('MAWASIL v2 10-point live end-to-end ecosystem integration', async () => {
  const suffix = Date.now().toString(36);
  const createdUserIds: number[] = [];
  const createdMerchantIds: number[] = [];
  const createdStoreIds: number[] = [];
  const createdDriverIds: number[] = [];
  const createdOrderIds: number[] = [];
  const createdCustomerIds: number[] = [];

  const wsEvents: Array<{ event: string; payload: Record<string, unknown> }> = [];
  let ws: WebSocket | null = null;

  try {
    // Connect real WebSocket client
    ws = new WebSocket(WS_URL);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket connect timeout')), 5000);
      ws!.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws!.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    ws.addEventListener('message', (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as { event: string; payload: Record<string, unknown> };
        wsEvents.push(parsed);
      } catch {
        // ignore non-json
      }
    });

    // 1. Health & Public Storefront & Admin Bootstrap Check
    const health = await api<{ status: string; database: string }>('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.database, 'connected');

    const boot = await api<{ needsClaim: boolean; defaultAdminEmail: string }>('/api/auth/admin/bootstrap-status');
    assert.equal(boot.status, 200);
    assert.equal(boot.data.defaultAdminEmail, 'saeed.mamri2017@gmail.com');

    // Create temporary E2E Admin user in PostgreSQL (keeps real SUPER_ADMIN first-run bootstrap untouched)
    const [adminRole] = await db.select().from(roles).where(eq(roles.code, 'ADMIN')).limit(1);
    assert.ok(adminRole, 'ADMIN role must exist');
    const e2eAdminEmail = `e2e-admin-${suffix}@mawasil.test`;
    const e2eAdminPass = `Adm1n!${suffix}`;
    const [e2eAdminUser] = await db
      .insert(users)
      .values({
        email: e2eAdminEmail,
        passwordHash: await hashPassword(e2eAdminPass),
        fullName: 'E2E Test Admin',
        roleId: adminRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(e2eAdminUser.id);

    const adminLogin = await api<{ token: string; user: { roleCode: string } }>('/api/auth/login', {
      method: 'POST',
      body: { email: e2eAdminEmail, password: e2eAdminPass, expectedPortal: 'ADMIN' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;

    // 2. Customer Registration & Address Persistence
    const custEmail = `e2e-cust-${suffix}@mawasil.test`;
    const custReg = await api<{ token: string; user: { id: number; roleCode: string } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: custEmail,
        password: 'Password123!',
        fullName: 'عميل اختبار مواصل',
        phone: '0551112233',
        role: 'CUSTOMER',
      },
    });
    assert.equal(custReg.status, 201);
    assert.equal(custReg.data.user.roleCode, 'CUSTOMER');
    createdUserIds.push(custReg.data.user.id);
    const custToken = custReg.data.token;

    const [custRow] = await db.select().from(customers).where(eq(customers.userId, custReg.data.user.id)).limit(1);
    if (custRow) createdCustomerIds.push(custRow.id);

    const addrRes = await api<{ address: { id: number; district: string } }>('/api/customer/addresses', {
      method: 'POST',
      token: custToken,
      body: {
        label: 'المنزل',
        city: 'الرياض',
        district: 'العليا',
        street: 'طريق التحلية',
        lat: 24.7145,
        lng: 46.6762,
        isDefault: true,
      },
    });
    assert.equal(addrRes.status, 201);
    const addressId = addrRes.data.address.id;

    // 3. Merchant A & Merchant B Registration + Admin Approval + Product Catalog
    const merchAReg = await api<{
      token: string;
      user: { id: number };
      merchant: { id: number; verificationStatus: string };
      store: { id: number; slug: string };
    }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `e2e-merch-a-${suffix}@mawasil.test`,
        password: 'Password123!',
        fullName: 'تاجر أ',
        role: 'MERCHANT',
        storeNameAr: `مطعم اختبار أ ${suffix}`,
        storeNameEn: `Test Kitchen A ${suffix}`,
        storeType: 'restaurant',
        addressText: 'الرياض - حي العليا',
        lat: 24.7136,
        lng: 46.6753,
      },
    });
    assert.equal(merchAReg.status, 201);
    assert.equal(merchAReg.data.merchant.verificationStatus, 'PENDING');
    createdUserIds.push(merchAReg.data.user.id);
    createdMerchantIds.push(merchAReg.data.merchant.id);
    createdStoreIds.push(merchAReg.data.store.id);
    const merchAToken = merchAReg.data.token;

    // Pending merchant store MUST NOT appear in public storefront yet
    const publicBeforeApprove = await api<{ stores: Array<{ id: number }> }>('/api/public/stores');
    assert.equal(publicBeforeApprove.data.stores.some((s) => s.id === merchAReg.data.store.id), false);

    // Merchant B for cross-tenant isolation testing
    const merchBReg = await api<{
      token: string;
      user: { id: number };
      merchant: { id: number };
      store: { id: number };
    }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `e2e-merch-b-${suffix}@mawasil.test`,
        password: 'Password123!',
        fullName: 'تاجر ب',
        role: 'MERCHANT',
        storeNameAr: `متجر ب ${suffix}`,
        storeNameEn: `Store B ${suffix}`,
        addressText: 'الرياض - الملقا',
      },
    });
    assert.equal(merchBReg.status, 201);
    createdUserIds.push(merchBReg.data.user.id);
    createdMerchantIds.push(merchBReg.data.merchant.id);
    createdStoreIds.push(merchBReg.data.store.id);
    const merchBToken = merchBReg.data.token;

    // Admin approves Merchant A
    const verifyMerchA = await api<{ merchant: { verificationStatus: string } }>(
      `/api/admin/merchants/${merchAReg.data.merchant.id}/verify`,
      { method: 'POST', token: adminToken, body: { status: 'APPROVED' } },
    );
    assert.equal(verifyMerchA.status, 200);
    assert.equal(verifyMerchA.data.merchant.verificationStatus, 'APPROVED');

    // Merchant A creates a product
    const prodRes = await api<{ product: { id: number; nameAr: string; price: string } }>('/api/merchant/products', {
      method: 'POST',
      token: merchAToken,
      body: {
        storeId: merchAReg.data.store.id,
        nameAr: 'وجبة شاورما ذهبية',
        nameEn: 'Gold Shawarma Meal',
        price: 45,
        stockQty: 25,
      },
    });
    assert.equal(prodRes.status, 201);
    const productAId = prodRes.data.product.id;

    // Verify Merchant A store and product are now visible publicly
    const storeDetail = await api<{ store: { id: number }; products: Array<{ id: number }> }>(
      `/api/public/stores/${encodeURIComponent(merchAReg.data.store.slug)}`,
    );
    assert.equal(storeDetail.status, 200);
    assert.equal(storeDetail.data.products.some((p) => p.id === productAId), true);

    // 4. Register Driver A (closer) & Driver B (farther), enforce verification gate, go online + send real GPS
    const drvAReg = await api<{ token: string; user: { id: number }; driver: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `e2e-drv-a-${suffix}@mawasil.test`,
        password: 'Password123!',
        fullName: 'مندوب أ',
        role: 'DRIVER',
        vehicleType: 'MOTORCYCLE',
        plateNumber: 'KSA-111',
      },
    });
    assert.equal(drvAReg.status, 201);
    createdUserIds.push(drvAReg.data.user.id);
    createdDriverIds.push(drvAReg.data.driver.id);
    const drvAToken = drvAReg.data.token;

    // Unverified driver cannot go online
    const blockedOnline = await api('/api/driver/availability', {
      method: 'POST',
      token: drvAToken,
      body: { isOnline: true },
    });
    assert.equal(blockedOnline.status, 403);

    const drvBReg = await api<{ token: string; user: { id: number }; driver: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `e2e-drv-b-${suffix}@mawasil.test`,
        password: 'Password123!',
        fullName: 'مندوب ب',
        role: 'DRIVER',
        vehicleType: 'CAR',
        plateNumber: 'KSA-222',
      },
    });
    assert.equal(drvBReg.status, 201);
    createdUserIds.push(drvBReg.data.user.id);
    createdDriverIds.push(drvBReg.data.driver.id);
    const drvBToken = drvBReg.data.token;

    // Admin approves both drivers
    assert.equal(
      (await api(`/api/admin/drivers/${drvAReg.data.driver.id}/verify`, { method: 'POST', token: adminToken, body: { status: 'APPROVED' } })).status,
      200,
    );
    assert.equal(
      (await api(`/api/admin/drivers/${drvBReg.data.driver.id}/verify`, { method: 'POST', token: adminToken, body: { status: 'APPROVED' } })).status,
      200,
    );

    // Both drivers go online and transmit real GPS pings (Driver A ~0.2km away, Driver B ~3.5km away)
    assert.equal((await api('/api/driver/availability', { method: 'POST', token: drvAToken, body: { isOnline: true } })).status, 200);
    assert.equal((await api('/api/driver/availability', { method: 'POST', token: drvBToken, body: { isOnline: true } })).status, 200);
    assert.equal((await api('/api/driver/location', { method: 'POST', token: drvAToken, body: { lat: 24.7140, lng: 46.6758 } })).status, 200);
    assert.equal((await api('/api/driver/location', { method: 'POST', token: drvBToken, body: { lat: 24.7410, lng: 46.6910 } })).status, 200);

    // 5 & 6. Customer places COD order with MAWASIL20 coupon -> verify DB calculations
    const orderRes = await api<{ order: { id: number; orderNumber: string; totalAmount: string; discountAmount: string; status: string } }>(
      '/api/customer/orders',
      {
        method: 'POST',
        token: custToken,
        body: {
          storeId: merchAReg.data.store.id,
          addressId,
          paymentMethod: 'COD',
          couponCode: 'MAWASIL20',
          items: [{ productId: productAId, quantity: 2 }], // 2 * 45 = 90 SAR -> 20% = 18 SAR discount
        },
      },
    );
    assert.equal(orderRes.status, 201);
    const orderId = orderRes.data.order.id;
    createdOrderIds.push(orderId);
    assert.equal(orderRes.data.order.status, 'PENDING');
    assert.equal(Number(orderRes.data.order.discountAmount), 18);

    // 7. Merchant A accepts -> preparing -> ready (auto-dispatch triggers!)
    assert.equal((await api(`/api/merchant/orders/${orderId}/accept`, { method: 'POST', token: merchAToken, body: { prepMinutes: 15 } })).status, 200);
    assert.equal((await api(`/api/merchant/orders/${orderId}/preparing`, { method: 'POST', token: merchAToken })).status, 200);
    const readyRes = await api<{ order: { status: string }; dispatchOffer: { id: number; driverId: number } | null }>(
      `/api/merchant/orders/${orderId}/ready`,
      { method: 'POST', token: merchAToken },
    );
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.data.order.status, 'READY_FOR_PICKUP');
    assert.ok(readyRes.data.dispatchOffer, 'Dispatch engine should offer order to nearest online driver');

    // Closest driver (Driver A) must have received the offer
    const drvAOffers = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', { token: drvAToken });
    const offerA = drvAOffers.data.offers.find((o) => o.orderId === orderId);
    assert.ok(offerA, 'Driver A should see the delivery offer');

    // 8. Driver A rejects offer -> Dispatch engine reassigns to Driver B!
    const rejectRes = await api<{ ok: boolean; reassignedOffer: { id: number; driverId: number } | null }>(
      `/api/driver/offers/${offerA.id}/reject`,
      { method: 'POST', token: drvAToken },
    );
    assert.equal(rejectRes.status, 200);
    assert.ok(rejectRes.data.reassignedOffer, 'Order should automatically reassign to next available driver');

    const drvBOffers = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', { token: drvBToken });
    const offerB = drvBOffers.data.offers.find((o) => o.orderId === orderId);
    assert.ok(offerB, 'Driver B should receive reassigned delivery offer');

    // 9. Driver B accepts -> updates real GPS -> PICKED_UP -> ON_THE_WAY -> DELIVERED -> Customer review -> Earnings & Dashboard
    assert.equal((await api(`/api/driver/offers/${offerB.id}/accept`, { method: 'POST', token: drvBToken })).status, 200);
    assert.equal(
      (await api('/api/driver/location', { method: 'POST', token: drvBToken, body: { lat: 24.7155, lng: 46.6760, orderId } })).status,
      200,
    );
    assert.equal((await api(`/api/driver/orders/${orderId}/status`, { method: 'POST', token: drvBToken, body: { status: 'PICKED_UP' } })).status, 200);
    assert.equal((await api(`/api/driver/orders/${orderId}/status`, { method: 'POST', token: drvBToken, body: { status: 'ON_THE_WAY' } })).status, 200);
    assert.equal((await api(`/api/driver/orders/${orderId}/status`, { method: 'POST', token: drvBToken, body: { status: 'DELIVERED' } })).status, 200);

    // Cross-portal state sync: Customer view sees DELIVERED, real driver GPS, and full history
    const custOrderDetail = await api<{
      order: { status: string; paymentStatus: string };
      driver: { currentLat: number | null; currentLng: number | null } | null;
      history: Array<{ toStatus: string }>;
    }>(`/api/customer/orders/${orderId}`, { token: custToken });
    assert.equal(custOrderDetail.status, 200);
    assert.equal(custOrderDetail.data.order.status, 'DELIVERED');
    assert.equal(custOrderDetail.data.order.paymentStatus, 'PAID');
    assert.equal(custOrderDetail.data.driver?.currentLat, 24.7155);
    assert.ok(custOrderDetail.data.history.some((h) => h.toStatus === 'DELIVERED'));

    // Driver earnings reflect completed COD delivery
    const earnRes = await api<{ totalDeliveries: number; totalEarnings: number; codCollected: number }>('/api/driver/earnings', { token: drvBToken });
    assert.equal(earnRes.status, 200);
    assert.equal(earnRes.data.totalDeliveries, 1);
    assert.ok(earnRes.data.totalEarnings > 0);
    assert.ok(earnRes.data.codCollected > 0);

    // Customer submits review
    const reviewRes = await api('/api/customer/orders/' + orderId + '/review', {
      method: 'POST',
      token: custToken,
      body: { merchantRating: 5, courierRating: 5, comment: 'خدمة ممتازة' },
    });
    assert.equal(reviewRes.status, 201);

    // Admin dashboard sees live KPIs and audit trail
    const dashRes = await api<{ kpis: { totalOrders: number }; auditLogs: Array<{ action: string }> }>('/api/admin/dashboard', { token: adminToken });
    assert.equal(dashRes.status, 200);
    assert.ok(dashRes.data.kpis.totalOrders >= 1);
    assert.ok(dashRes.data.auditLogs.length >= 1);

    // Confirm WebSocket received real broadcast events
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(wsEvents.some((e) => e.event === 'order:created' && e.payload.orderId === orderId), 'WS should broadcast order:created');
    assert.ok(wsEvents.some((e) => e.event === 'order:status_changed' && e.payload.orderId === orderId), 'WS should broadcast order:status_changed');
    assert.ok(wsEvents.some((e) => e.event === 'driver:location_updated' && e.payload.orderId === orderId), 'WS should broadcast driver:location_updated');

    // 10. Strict RBAC & Cross-Tenant Negative Checks
    assert.equal((await api('/api/customer/orders')).status, 401);
    assert.equal((await api('/api/admin/dashboard')).status, 401);
    assert.equal((await api('/api/admin/dashboard', { token: custToken })).status, 403);
    assert.equal((await api('/api/merchant/orders', { token: custToken })).status, 403);
    assert.equal((await api('/api/driver/availability', { method: 'POST', token: custToken, body: { isOnline: true } })).status, 403);
    assert.equal(
      (await api(`/api/merchant/products/${productAId}`, { method: 'PATCH', token: merchBToken, body: { price: 1 } })).status,
      403,
    );
    assert.equal(
      (await api(`/api/merchant/orders/${orderId}/accept`, { method: 'POST', token: merchBToken })).status,
      403,
    );
    assert.equal(
      (await api('/api/auth/register', {
        method: 'POST',
        body: { email: `hack-${suffix}@mawasil.test`, password: 'Password123!', fullName: 'Hacker', role: 'ADMIN' },
      })).status,
      403,
    );
  } finally {
    ws?.close();
    // Clean up ephemeral E2E test records so live PostgreSQL remains clean for the user
    if (createdOrderIds.length > 0) {
      await db.delete(reviews).where(inArray(reviews.orderId, createdOrderIds));
      await db.delete(driverAssignments).where(inArray(driverAssignments.orderId, createdOrderIds));
      await db.delete(driverLocations).where(inArray(driverLocations.orderId, createdOrderIds));
      await db.delete(statusHistory).where(inArray(statusHistory.orderId, createdOrderIds));
      await db.delete(payments).where(inArray(payments.orderId, createdOrderIds));
      await db.delete(commissions).where(inArray(commissions.orderId, createdOrderIds));
      await db.delete(orderItems).where(inArray(orderItems.orderId, createdOrderIds));
      await db.delete(orders).where(inArray(orders.id, createdOrderIds));
    }
    if (createdDriverIds.length > 0) {
      await db.delete(driverLocations).where(inArray(driverLocations.driverId, createdDriverIds));
      await db.delete(drivers).where(inArray(drivers.id, createdDriverIds));
    }
    if (createdStoreIds.length > 0) {
      await db.delete(products).where(inArray(products.storeId, createdStoreIds));
      await db.delete(categories).where(inArray(categories.storeId, createdStoreIds));
      await db.delete(stores).where(inArray(stores.id, createdStoreIds));
    }
    if (createdMerchantIds.length > 0) {
      await db.delete(merchants).where(inArray(merchants.id, createdMerchantIds));
    }
    if (createdCustomerIds.length > 0) {
      await db.delete(addresses).where(inArray(addresses.customerId, createdCustomerIds));
      await db.delete(customers).where(inArray(customers.id, createdCustomerIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await createPool().end();
  }
});
