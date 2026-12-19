import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, inArray } from 'drizzle-orm';
import { createPool, db } from '../db/index.ts';
import {
  auditLogs,
  customers,
  driverAssignments,
  drivers,
  notifications,
  orderItems,
  orders,
  payments,
  roles,
  sessions,
  statusHistory,
  stores,
  users,
  wallets,
  products,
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
    // ignore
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
  timeoutMs = 5000,
): Promise<WsMsg> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const hit = messages.find(predicate);
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for WS event after ${timeoutMs}ms`);
}

test('Real-time WebSocket heartbeat/resync, scoped isolation, idempotent checkout & competing driver race', async () => {
  const suffix = Date.now().toString(36);
  const createdUserIds: number[] = [];
  const createdDriverIds: number[] = [];
  const createdCustomerIds: number[] = [];
  const createdOrderIds: number[] = [];

  let wsCustA: { ws: WebSocket; messages: WsMsg[]; close: () => void } | null = null;
  let wsCustB: { ws: WebSocket; messages: WsMsg[]; close: () => void } | null = null;
  let wsDrv1: { ws: WebSocket; messages: WsMsg[]; close: () => void } | null = null;
  let wsDrv2: { ws: WebSocket; messages: WsMsg[]; close: () => void } | null = null;

  try {
    // Seed temporary Super Admin + Store + Product reference
    const [adminRole] = await db.select().from(roles).where(eq(roles.code, 'SUPER_ADMIN')).limit(1);
    const [drvRole] = await db.select().from(roles).where(eq(roles.code, 'DRIVER')).limit(1);
    assert.ok(adminRole && drvRole);

    const adminEmail = `rt-admin-${suffix}@wesal-test.ye`;
    const pwHash = await hashPassword('WesalRtPass#99');
    const [adminUser] = await db
      .insert(users)
      .values({
        email: adminEmail,
        passwordHash: pwHash,
        fullName: `RT Admin ${suffix}`,
        roleId: adminRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(adminUser.id);

    const adminLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: adminEmail, password: 'WesalRtPass#99' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;

    // Register 2 Customers via public route
    const custARes = await api<{ token: string; user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `cust-a-${suffix}@wesal-test.ye`,
        password: 'CustomerPass#123',
        fullName: 'Customer Alpha',
        role: 'CUSTOMER',
      },
    });
    assert.equal(custARes.status, 201);
    createdUserIds.push(custARes.data.user.id);

    const custBRes = await api<{ token: string; user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `cust-b-${suffix}@wesal-test.ye`,
        password: 'CustomerPass#123',
        fullName: 'Customer Beta',
        role: 'CUSTOMER',
      },
    });
    assert.equal(custBRes.status, 201);
    createdUserIds.push(custBRes.data.user.id);

    const custRows = await db
      .select()
      .from(customers)
      .where(inArray(customers.userId, [custARes.data.user.id, custBRes.data.user.id]));
    createdCustomerIds.push(...custRows.map((c) => c.id));

    // Create 2 Verified Approved Online Drivers
    const drvTokens: string[] = [];
    const drvIds: number[] = [];
    for (let i = 1; i <= 2; i += 1) {
      const drvRes = await api<{ token: string; user: { id: number }; driver: { id: number } }>('/api/auth/register', {
        method: 'POST',
        body: {
          email: `drv-${i}-${suffix}@wesal-test.ye`,
          password: 'DriverPass#123',
          fullName: `Driver Compete ${i}`,
          role: 'DRIVER',
          plateNumber: `YEM-${suffix}-${i}`,
          nationalId: `ID-${suffix}-${i}`,
        },
      });
      assert.equal(drvRes.status, 201);
      createdUserIds.push(drvRes.data.user.id);
      createdDriverIds.push(drvRes.data.driver.id);
      drvIds.push(drvRes.data.driver.id);
      drvTokens.push(drvRes.data.token);

      await db
        .update(drivers)
        .set({ verificationStatus: 'APPROVED', isOnline: true, currentLat: 15.3547, currentLng: 44.2067 })
        .where(eq(drivers.id, drvRes.data.driver.id));
    }

    // Connect 4 WebSocket clients (Cust A, Cust B, Drv 1, Drv 2)
    wsCustA = await connectWs(custARes.data.token);
    wsCustB = await connectWs(custBRes.data.token);
    wsDrv1 = await connectWs(drvTokens[0]);
    wsDrv2 = await connectWs(drvTokens[1]);

    // 1. Test client-initiated heartbeat ping/pong & resync control frames
    wsCustA.ws.send(JSON.stringify({ type: 'ping' }));
    const pongMsg = await waitForEvent(wsCustA.messages, (m) => m.event === 'pong');
    assert.equal(typeof pongMsg.seq, 'number');

    wsCustA.ws.send(JSON.stringify({ type: 'resync' }));
    const resyncAck = await waitForEvent(wsCustA.messages, (m) => m.event === 'resync:ack');
    assert.equal(typeof resyncAck.seq, 'number');

    // Find an active seeded store & available product
    const storesRes = await api<{ stores: Array<{ id: number; slug: string; lat: number; lng: number }> }>('/api/public/stores');
    assert.equal(storesRes.status, 200);
    const store = storesRes.data.stores[0];
    assert.ok(store);

    const detailRes = await api<{ products: Array<{ id: number; isAvailable: boolean }> }>(`/api/public/stores/${store.slug}`);
    const prod = detailRes.data.products.find((p) => p.isAvailable);
    assert.ok(prod);

    // 2. Test idempotencyKey deduplication on checkout
    const idemKey = `idem-${suffix}`;
    const orderPayload = {
      storeId: store.id,
      deliveryAddressText: 'صنعاء — شارع حدة',
      deliveryLat: store.lat + 0.005,
      deliveryLng: store.lng + 0.005,
      paymentMethod: 'COD',
      idempotencyKey: idemKey,
      items: [{ productId: prod.id, quantity: 2 }],
    };

    const firstOrderRes = await api<{ order: { id: number; orderNumber: string } }>('/api/customer/orders', {
      method: 'POST',
      token: custARes.data.token,
      body: orderPayload,
    });
    assert.equal(firstOrderRes.status, 201);
    const orderId = firstOrderRes.data.order.id;
    createdOrderIds.push(orderId);

    const dupOrderRes = await api<{ order: { id: number }; deduplicated?: boolean }>('/api/customer/orders', {
      method: 'POST',
      token: custARes.data.token,
      body: orderPayload,
    });
    assert.equal(dupOrderRes.status, 200);
    assert.equal(dupOrderRes.data.deduplicated, true);
    assert.equal(dupOrderRes.data.order.id, orderId);

    // Verify scoped WebSocket: Cust A received order:created with seq + eventId; Cust B did NOT
    const createdEvent = await waitForEvent(
      wsCustA.messages,
      (m) => m.event === 'order:created' && m.payload?.orderId === orderId,
    );
    assert.ok(createdEvent.eventId);
    assert.equal(typeof createdEvent.seq, 'number');

    await new Promise((r) => setTimeout(r, 200));
    const leakedToB = wsCustB.messages.some(
      (m) => (m.event === 'order:created' || m.event === 'order:status_changed') && m.payload?.orderId === orderId,
    );
    assert.equal(leakedToB, false, 'Customer B must NEVER receive Customer A private order events');

    // 3. Advance order cleanly to READY_FOR_PICKUP using Admin privilege
    for (const nextStatus of ['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP']) {
      const ovRes = await api<{ order: { status: string } }>(`/api/admin/orders/${orderId}/override-status`, {
        method: 'POST',
        token: adminToken,
        body: { status: nextStatus, reason: `Concurrency test setup -> ${nextStatus}` },
      });
      assert.equal(ovRes.status, 200);
      assert.equal(ovRes.data.order.status, nextStatus);
    }

    // Verify monotonic sequence numbers on Cust A WS messages
    await waitForEvent(
      wsCustA.messages,
      (m) => m.event === 'order:status_changed' && m.payload?.orderId === orderId && m.payload?.status === 'READY_FOR_PICKUP',
    );
    const broadcastSeqs = wsCustA.messages
      .filter((m) => Boolean(m.eventId) && typeof m.seq === 'number')
      .map((m) => m.seq as number);
    for (let i = 1; i < broadcastSeqs.length; i += 1) {
      assert.ok(broadcastSeqs[i] > broadcastSeqs[i - 1], 'WS broadcast sequence numbers must be strictly monotonic');
    }

    // 4. Create 2 competing OFFERED assignments for Driver 1 and Driver 2 on this READY_FOR_PICKUP order
    const futureExpiry = new Date(Date.now() + 120_000);
    const insertedOffers = await db
      .insert(driverAssignments)
      .values([
        { orderId, driverId: drvIds[0], status: 'OFFERED', distanceKm: 1.4, expiresAt: futureExpiry },
        { orderId, driverId: drvIds[1], status: 'OFFERED', distanceKm: 1.8, expiresAt: futureExpiry },
      ])
      .returning();
    assert.equal(insertedOffers.length, 2);

    // Execute simultaneous accept race with Promise.all
    const [accept1, accept2] = await Promise.all([
      api<{ order?: { id: number; status: string; driverId: number }; error?: string }>(
        `/api/driver/offers/${insertedOffers[0].id}/accept`,
        { method: 'POST', token: drvTokens[0] },
      ),
      api<{ order?: { id: number; status: string; driverId: number }; error?: string }>(
        `/api/driver/offers/${insertedOffers[1].id}/accept`,
        { method: 'POST', token: drvTokens[1] },
      ),
    ]);

    const statuses = [accept1.status, accept2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409], `Exactly one driver must win (200) and one lose (409), got ${statuses.join(',')}`);

    const winnerIdx = accept1.status === 200 ? 0 : 1;
    const loserIdx = winnerIdx === 0 ? 1 : 0;
    const winningOrder = winnerIdx === 0 ? accept1.data.order : accept2.data.order;
    assert.equal(winningOrder?.status, 'COURIER_ASSIGNED');
    assert.equal(winningOrder?.driverId, drvIds[winnerIdx]);

    // Check DB assignment states: winner ACCEPTED, loser EXPIRED
    const dbOffers = await db.select().from(driverAssignments).where(eq(driverAssignments.orderId, orderId));
    const winnerOffer = dbOffers.find((o) => o.driverId === drvIds[winnerIdx]);
    const loserOffer = dbOffers.find((o) => o.driverId === drvIds[loserIdx]);
    assert.equal(winnerOffer?.status, 'ACCEPTED');
    assert.equal(loserOffer?.status, 'EXPIRED', 'Competing sibling offer MUST automatically transition to EXPIRED');

    // Losing driver MUST receive driver:offer_expired WebSocket event
    const loserWs = loserIdx === 0 ? wsDrv1 : wsDrv2;
    const expiredEvt = await waitForEvent(
      loserWs.messages,
      (m) => m.event === 'driver:offer_expired' && m.payload?.orderId === orderId,
    );
    assert.equal(expiredEvt.payload?.assignmentId, loserOffer?.id);

    // 5. Verify FAILED -> REFUND_PENDING -> REFUNDED full exception path via override-status
    const failedRes = await api<{ order: { status: string } }>(`/api/admin/orders/${orderId}/override-status`, {
      method: 'POST',
      token: adminToken,
      body: { status: 'FAILED', reason: 'Customer unreachable for test' },
    });
    assert.equal(failedRes.status, 200);
    assert.equal(failedRes.data.order.status, 'FAILED');

    const refPendRes = await api<{ order: { status: string } }>(`/api/admin/orders/${orderId}/override-status`, {
      method: 'POST',
      token: adminToken,
      body: { status: 'REFUND_PENDING', reason: 'Initiating refund workflow' },
    });
    assert.equal(refPendRes.status, 200);
    assert.equal(refPendRes.data.order.status, 'REFUND_PENDING');

    const refundedRes = await api<{ order: { status: string; paymentStatus: string } }>(`/api/admin/orders/${orderId}/override-status`, {
      method: 'POST',
      token: adminToken,
      body: { status: 'REFUNDED', reason: 'Refund settled' },
    });
    assert.equal(refundedRes.status, 200);
    assert.equal(refundedRes.data.order.status, 'REFUNDED');
    assert.equal(refundedRes.data.order.paymentStatus, 'UNPAID');
  } finally {
    wsCustA?.close();
    wsCustB?.close();
    wsDrv1?.close();
    wsDrv2?.close();

    if (createdOrderIds.length > 0) {
      await db.delete(driverAssignments).where(inArray(driverAssignments.orderId, createdOrderIds));
      await db.delete(statusHistory).where(inArray(statusHistory.orderId, createdOrderIds));
      await db.delete(payments).where(inArray(payments.orderId, createdOrderIds));
      await db.delete(orderItems).where(inArray(orderItems.orderId, createdOrderIds));
      await db.delete(orders).where(inArray(orders.id, createdOrderIds));
    }
    if (createdDriverIds.length > 0) {
      await db.delete(drivers).where(inArray(drivers.id, createdDriverIds));
    }
    if (createdCustomerIds.length > 0) {
      await db.delete(customers).where(inArray(customers.id, createdCustomerIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
      await db.delete(wallets).where(inArray(wallets.userId, createdUserIds));
      await db.delete(sessions).where(inArray(sessions.userId, createdUserIds));
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await createPool().end().catch(() => {});
  }
});
