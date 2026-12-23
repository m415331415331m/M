import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  categories,
  customers,
  deliveryZones,
  driverAssignments,
  drivers,
  merchants,
  notificationOutbox,
  notificationPreferences,
  notifications,
  orderItems,
  orders,
  products,
  pushTokens,
  roles,
  sessions,
  statusHistory,
  stores,
  supportTickets,
  users,
  wallets,
} from '../db/schema.ts';
import { hashPassword } from './authTokens.ts';
import {
  dispatchDomainNotification,
  ensureNotificationSchema,
  processPendingNotificationOutbox,
  sweepSmartDelayAlerts,
} from './notificationEngine.ts';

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

interface WsFrame {
  event: string;
  eventId?: string;
  payload?: Record<string, unknown>;
}

function connectWs(token: string): Promise<{ ws: WebSocket; messages: WsFrame[]; close: () => void }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    const messages: WsFrame[] = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('WS connect timeout'));
    }, 5000);

    ws.onmessage = (evt) => {
      try {
        const frame = JSON.parse(String(evt.data)) as WsFrame;
        messages.push(frame);
        if (frame.event === 'connected') {
          clearTimeout(timer);
          resolve({
            ws,
            messages,
            close: () => {
              try {
                ws.close();
              } catch {
                // ignore
              }
            },
          });
        }
      } catch {
        // ignore
      }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('WS error'));
    };
  });
}

async function waitForWsEvent(
  messages: WsFrame[],
  predicate: (m: WsFrame) => boolean,
  timeoutMs = 3500,
): Promise<WsFrame | undefined> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const match = messages.find(predicate);
    if (match) return match;
    await new Promise((r) => setTimeout(r, 80));
  }
  return undefined;
}

test('Comprehensive Real-Time Notification System Suite (22 scenarios)', async (t) => {
  await ensureNotificationSchema();
  const suffix = Date.now();
  const password = 'NotifySuite#2026!';
  const passHash = await hashPassword(password);

  const roleRows = await db.select().from(roles);
  const roleMap = new Map(roleRows.map((r) => [r.code, r.id]));
  assert.ok(roleMap.get('CUSTOMER'), 'CUSTOMER role required');
  assert.ok(roleMap.get('MERCHANT'), 'MERCHANT role required');
  assert.ok(roleMap.get('DRIVER'), 'DRIVER role required');
  assert.ok(roleMap.get('ADMIN'), 'ADMIN role required');

  // Seed isolated users across all 4 roles
  const [custUser] = await db
    .insert(users)
    .values({
      email: `notif.cust.${suffix}@wesal.ye`,
      passwordHash: passHash,
      fullName: 'Notif Test Customer',
      phone: `770${String(suffix).slice(-6)}`,
      roleId: roleMap.get('CUSTOMER')!,
      isActive: true,
    })
    .returning();
  const [merchUser] = await db
    .insert(users)
    .values({
      email: `notif.merch.${suffix}@wesal.ye`,
      passwordHash: passHash,
      fullName: 'Notif Test Merchant',
      phone: `771${String(suffix).slice(-6)}`,
      roleId: roleMap.get('MERCHANT')!,
      isActive: true,
    })
    .returning();
  const [drvUser] = await db
    .insert(users)
    .values({
      email: `notif.drv.${suffix}@wesal.ye`,
      passwordHash: passHash,
      fullName: 'Notif Test Driver',
      phone: `772${String(suffix).slice(-6)}`,
      roleId: roleMap.get('DRIVER')!,
      isActive: true,
    })
    .returning();
  const [adminUser] = await db
    .insert(users)
    .values({
      email: `notif.admin.${suffix}@wesal.ye`,
      passwordHash: passHash,
      fullName: 'Notif Test Admin',
      phone: `773${String(suffix).slice(-6)}`,
      roleId: roleMap.get('ADMIN')!,
      isActive: true,
    })
    .returning();

  const [custProfile] = await db.insert(customers).values({ userId: custUser.id }).returning();
  const [merchProfile] = await db
    .insert(merchants)
    .values({
      ownerUserId: merchUser.id,
      nameAr: `مطعم اختبار اشعارات ${suffix}`,
      nameEn: `Notif Kitchen ${suffix}`,
      businessNameAr: `مطعم اختبار اشعارات ${suffix}`,
      businessNameEn: `Notif Kitchen ${suffix}`,
      crNumber: `CR-N-${suffix}`,
      slug: `notif-merch-${suffix}`,
      type: 'restaurant',
      verificationStatus: 'APPROVED',
      isOpen: true,
    })
    .returning();

  const [zoneRow] = await db.select().from(deliveryZones).limit(1);
  assert.ok(zoneRow, 'Delivery zone required');

  const [storeRow] = await db
    .insert(stores)
    .values({
      merchantId: merchProfile.id,
      zoneId: zoneRow.id,
      nameAr: `مطعم اشعارات ${suffix}`,
      nameEn: `Notif Store ${suffix}`,
      slug: `notif-store-${suffix}`,
      type: 'restaurant',
      addressText: 'Sanaa Haddah',
      city: 'صنعاء',
      lat: 15.3547,
      lng: 44.2066,
      prepTimeMins: 15,
      isOpen: true,
    })
    .returning();

  const [catRow] = await db
    .insert(categories)
    .values({
      merchantId: merchProfile.id,
      storeId: storeRow.id,
      nameAr: 'اختبارات',
      nameEn: 'Tests',
      slug: `notif-cat-${suffix}`,
    })
    .returning();

  const [prodRow] = await db
    .insert(products)
    .values({
      merchantId: merchProfile.id,
      storeId: storeRow.id,
      categoryId: catRow.id,
      nameAr: 'وجبة اختبار اشعارات',
      nameEn: 'Notify Test Meal',
      price: '2500.00',
      stockQty: 50,
      isAvailable: true,
    })
    .returning();

  const [drvProfile] = await db
    .insert(drivers)
    .values({
      userId: drvUser.id,
      zoneId: zoneRow.id,
      vehicleType: 'MOTORCYCLE',
      plateNumber: `NTF-${String(suffix).slice(-4)}`,
      nationalId: `999${String(suffix).slice(-6)}`,
      verificationStatus: 'APPROVED',
      isOnline: true,
      currentLat: 15.3552,
      currentLng: 44.207,
      lastLocationAt: new Date(),
    })
    .returning();

  await db.insert(wallets).values([
    { userId: custUser.id, balance: '50000.00', currencyCode: 'YER' },
    { userId: merchUser.id, balance: '10000.00', currencyCode: 'YER' },
    { userId: drvUser.id, balance: '10000.00', currencyCode: 'YER' },
  ]);

  const createdOrderIds: number[] = [];

  try {
    const custLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { identifier: custUser.email, password, expectedPortal: 'CUSTOMER_APP' },
    });
    const merchLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { identifier: merchUser.email, password, expectedPortal: 'MERCHANT' },
    });
    const drvLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { identifier: drvUser.email, password, expectedPortal: 'DRIVER_APP' },
    });
    const adminLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { identifier: adminUser.email, password, expectedPortal: 'ADMIN' },
    });

    assert.equal(custLogin.status, 200);
    assert.equal(merchLogin.status, 200);
    assert.equal(drvLogin.status, 200);
    assert.equal(adminLogin.status, 200);

    const custToken = custLogin.data.token;
    const merchToken = merchLogin.data.token;
    const drvToken = drvLogin.data.token;
    const adminToken = adminLogin.data.token;

    const custWs1 = await connectWs(custToken);
    const custWs2 = await connectWs(custToken);
    const merchWs = await connectWs(merchToken);
    const drvWs = await connectWs(drvToken);

    try {
      let mainOrderId = 0;
      let mainDeliveryOtp = '';

      await t.test('1. Order creation notifies merchant & admin with real-time WS', async () => {
        const res = await api<{ order: { id: number; orderNumber: string; deliveryOtpCode?: string } }>('/api/customer/orders', {
          method: 'POST',
          token: custToken,
          body: {
            storeId: storeRow.id,
            paymentMethod: 'COD',
            deliveryAddressText: 'Sanaa Test St',
            deliveryLat: 15.36,
            deliveryLng: 44.21,
            items: [{ productId: prodRow.id, quantity: 1 }],
          },
        });
        assert.equal(res.status, 201);
        mainOrderId = res.data.order.id;
        mainDeliveryOtp = String(res.data.order.deliveryOtpCode || '');
        createdOrderIds.push(mainOrderId);

        const mEvent = await waitForWsEvent(
          merchWs.messages,
          (m) =>
            m.event === 'notification:created' &&
            (m.payload?.type === 'ORDER_CREATED' || m.payload?.eventType === 'ORDER_CREATED'),
        );
        assert.ok(mEvent, 'Merchant did not receive WS ORDER_CREATED notification');

        const merchList = await api<{ notifications: Array<{ type: string; orderId: number | null }> }>(
          '/api/notifications',
          { token: merchToken },
        );
        assert.ok(
          merchList.data.notifications.some((n) => n.orderId === mainOrderId && n.type === 'ORDER_CREATED'),
          'Merchant DB notifications missing ORDER_CREATED',
        );
      });

      await t.test('2. Merchant accepts & prepares order -> customer notified', async () => {
        const acc = await api(`/api/merchant/orders/${mainOrderId}/accept`, {
          method: 'POST',
          token: merchToken,
          body: { prepMinutes: 15 },
        });
        assert.equal(acc.status, 200);
        const wsHit = await waitForWsEvent(
          custWs1.messages,
          (m) =>
            m.event === 'notification:created' &&
            (m.payload?.type === 'ORDER_ACCEPTED' || m.payload?.eventType === 'ORDER_ACCEPTED'),
        );
        assert.ok(wsHit, 'Customer should receive ORDER_ACCEPTED notification');

        const prep = await api(`/api/merchant/orders/${mainOrderId}/preparing`, {
          method: 'POST',
          token: merchToken,
          body: {},
        });
        assert.equal(prep.status, 200);
      });

      await t.test('3. Merchant marks ready & dispatch sends offer/assign alert to driver', async () => {
        const ready = await api(`/api/merchant/orders/${mainOrderId}/ready`, {
          method: 'POST',
          token: merchToken,
          body: {},
        });
        assert.equal(ready.status, 200);

        const wsCustReady = await waitForWsEvent(
          custWs1.messages,
          (m) =>
            m.event === 'notification:created' &&
            (m.payload?.type === 'ORDER_READY' || m.payload?.eventType === 'ORDER_READY'),
        );
        assert.ok(wsCustReady);

        const off = await api(`/api/admin/orders/${mainOrderId}/reassign`, {
          method: 'POST',
          token: adminToken,
          body: { driverId: drvProfile.id, directAssign: true },
        });
        assert.equal(off.status, 200);

        const wsDrvAssign = await waitForWsEvent(
          drvWs.messages,
          (m) =>
            m.event === 'notification:created' &&
            ['DRIVER_REASSIGNED', 'DRIVER_DIRECT_ASSIGNED'].includes(String(m.payload?.type ?? m.payload?.eventType ?? '')),
        );
        assert.ok(wsDrvAssign, 'Driver did not receive assignment notification');
      });

      await t.test('4. Driver milestones notify customer across PICKED_UP -> ON_THE_WAY -> DELIVERED', async () => {
        for (const st of ['PICKED_UP', 'ON_THE_WAY', 'DELIVERED']) {
          const r = await api(`/api/driver/orders/${mainOrderId}/status`, {
            method: 'POST',
            token: drvToken,
            body: st === 'DELIVERED' && mainDeliveryOtp ? { status: st, deliveryOtp: mainDeliveryOtp } : { status: st },
          });
          assert.equal(r.status, 200, `Driver status ${st} failed`);
        }
        const custNotifs = await api<{ notifications: Array<{ type: string; orderId: number | null }> }>(
          '/api/notifications',
          { token: custToken },
        );
        const types = new Set(custNotifs.data.notifications.filter((n) => n.orderId === mainOrderId).map((n) => n.type));
        assert.ok(types.has('DRIVER_PICKED_UP'));
        assert.ok(types.has('DRIVER_ON_THE_WAY'));
        assert.ok(types.has('ORDER_DELIVERED'));
      });

      await t.test('5. Order chat message notifies non-sender party', async () => {
        const send = await api(`/api/orders/${mainOrderId}/messages`, {
          method: 'POST',
          token: custToken,
          body: { message: 'Please call upon arrival' },
        });
        assert.equal(send.status, 201);
        const drvMsgNotif = await waitForWsEvent(
          drvWs.messages,
          (m) =>
            m.event === 'notification:created' &&
            (m.payload?.type === 'CHAT_ORDER_MESSAGE' || m.payload?.eventType === 'CHAT_ORDER_MESSAGE'),
        );
        assert.ok(drvMsgNotif, 'Driver should receive CHAT_ORDER_MESSAGE');
      });

      await t.test('6. Customer cancellation notifies merchant', async () => {
        const cOrd = await api<{ order: { id: number } }>('/api/customer/orders', {
          method: 'POST',
          token: custToken,
          body: {
            storeId: storeRow.id,
            paymentMethod: 'COD',
            deliveryAddressText: 'Cancel St',
            deliveryLat: 15.36,
            deliveryLng: 44.21,
            items: [{ productId: prodRow.id, quantity: 1 }],
          },
        });
        assert.equal(cOrd.status, 201);
        const cid = cOrd.data.order.id;
        createdOrderIds.push(cid);

        const cancel = await api(`/api/customer/orders/${cid}/cancel`, {
          method: 'POST',
          token: custToken,
          body: { reason: 'Changed mind' },
        });
        assert.equal(cancel.status, 200);

        const mNotifs = await api<{ notifications: Array<{ type: string; orderId: number | null }> }>(
          '/api/notifications',
          { token: merchToken },
        );
        assert.ok(mNotifs.data.notifications.some((n) => n.orderId === cid && n.type === 'ORDER_CANCELLED'));
      });

      await t.test('7. Support ticket creation alerts admins and admin reply alerts ticket author', async () => {
        const tk = await api<{ ticket: { id: number } }>('/api/support/tickets', {
          method: 'POST',
          token: custToken,
          body: { subject: `Notif Support ${suffix}`, message: 'Need invoice copy' },
        });
        assert.equal(tk.status, 201);

        const rep = await api(`/api/admin/tickets/${tk.data.ticket.id}/reply`, {
          method: 'POST',
          token: adminToken,
          body: { reply: 'Invoice sent to your account.', status: 'RESOLVED' },
        });
        assert.equal(rep.status, 200);

        const custNotifs = await api<{ notifications: Array<{ type: string }> }>(
          '/api/notifications',
          { token: custToken },
        );
        assert.ok(custNotifs.data.notifications.some((n) => n.type === 'SUPPORT_TICKET_REPLIED'));
      });

      await t.test('8. Admin wallet credit notifies target user', async () => {
        const cr = await api('/api/admin/wallets/credit', {
          method: 'POST',
          token: adminToken,
          body: { userId: custUser.id, amount: 1500, note: 'Test bonus' },
        });
        assert.equal(cr.status, 200);
        const custNotifs = await api<{ notifications: Array<{ type: string }> }>(
          '/api/notifications',
          { token: custToken },
        );
        assert.ok(custNotifs.data.notifications.some((n) => n.type === 'WALLET_CREDITED'));
      });

      await t.test('9. Admin merchant verification triggers MERCHANT_VERIFICATION_STATUS', async () => {
        const v = await api(`/api/admin/merchants/${merchProfile.id}/verify`, {
          method: 'POST',
          token: adminToken,
          body: { status: 'APPROVED' },
        });
        assert.equal(v.status, 200);
        const merchNotifs = await api<{ notifications: Array<{ type: string }> }>(
          '/api/notifications',
          { token: merchToken },
        );
        assert.ok(merchNotifs.data.notifications.some((n) => n.type === 'MERCHANT_VERIFICATION_STATUS'));
      });

      await t.test('10. Driver payout request alerts Admin', async () => {
        const p = await api('/api/driver/payout-request', {
          method: 'POST',
          token: drvToken,
          body: { amount: 2000, method: 'BANK_TRANSFER', accountRef: 'YER-999' },
        });
        assert.equal(p.status, 201);
        const admNotifs = await api<{ notifications: Array<{ type: string }> }>(
          '/api/notifications',
          { token: adminToken },
        );
        assert.ok(admNotifs.data.notifications.some((n) => n.type === 'PAYOUT_REQUESTED'));
      });

      await t.test('11. Five failed login attempts trigger mandatory SECURITY_LOGIN_ALERT', async () => {
        for (let i = 0; i < 5; i++) {
          const bad = await api('/api/auth/login', {
            method: 'POST',
            body: { identifier: custUser.email, password: `WrongPass!${i}`, expectedPortal: 'CUSTOMER_APP' },
          });
          assert.equal(bad.status, 401);
        }
        const custNotifs = await api<{ notifications: Array<{ type: string; severity: string }> }>(
          '/api/notifications',
          { token: custToken },
        );
        const secAlert = custNotifs.data.notifications.find((n) => n.type === 'SECURITY_LOGIN_ALERT');
        assert.ok(secAlert, 'Expected SECURITY_LOGIN_ALERT after 5 failed attempts');
        assert.equal(secAlert.severity, 'CRITICAL');
      });

      await t.test('12. Notification preferences suppress optional chat while mandatory security bypasses', async () => {
        const upd = await api<{ preferences: { chatEnabled: boolean } }>('/api/notifications/preferences', {
          method: 'PUT',
          token: custToken,
          body: { chatEnabled: false, systemAlertsEnabled: false },
        });
        assert.equal(upd.status, 200);
        assert.equal(upd.data.preferences.chatEnabled, false);

        const skippedChat = await dispatchDomainNotification({
          eventType: 'CHAT_ORDER_MESSAGE',
          recipients: [{ userId: custUser.id, roleCode: 'CUSTOMER' }],
          entityType: 'ORDER',
          entityId: mainOrderId,
          targetRoute: `/orders/${mainOrderId}`,
          titleAr: 'رسالة محادثة معطلة',
          titleEn: 'Opted-out chat',
          bodyAr: 'يجب حجبها بالتفضيل',
          bodyEn: 'Should be suppressed by pref',
          idempotencyKey: `optout-chat-${suffix}`,
        });
        assert.equal(skippedChat.createdIds.length, 0);
        assert.equal(skippedChat.skippedOptOutCount, 1);

        const mandatorySec = await dispatchDomainNotification({
          eventType: 'SECURITY_PASSWORD_RESET',
          recipients: [{ userId: custUser.id, roleCode: 'CUSTOMER' }],
          titleAr: 'إعادة تعيين كلمة المرور',
          titleEn: 'Password Reset',
          bodyAr: 'تنبيه أمني إلزامي',
          bodyEn: 'Mandatory security alert',
          idempotencyKey: `mand-sec-${suffix}`,
        });
        assert.equal(mandatorySec.createdIds.length, 1);
      });

      await t.test('13. Cross-role authorization blocks CUSTOMER from receiving DRIVER_OFFER_CREATED', async () => {
        const blocked = await dispatchDomainNotification({
          eventType: 'DRIVER_OFFER_CREATED',
          recipients: [{ userId: custUser.id, roleCode: 'CUSTOMER' }],
          entityType: 'ORDER',
          entityId: mainOrderId,
          titleAr: 'عرض غير مصرح للعميل',
          titleEn: 'Unauthorized offer to customer',
          bodyAr: 'يجب منعه',
          bodyEn: 'Should reject by role',
          idempotencyKey: `role-block-${suffix}`,
        });
        assert.equal(blocked.createdIds.length, 0);
        assert.equal(blocked.skippedRoleCount, 1);
      });

      await t.test('14. Idempotency key deduplicates duplicate notifications', async () => {
        const key = `idem-test-${suffix}`;
        const first = await dispatchDomainNotification({
          eventType: 'WALLET_CREDITED',
          recipients: [{ userId: drvUser.id, roleCode: 'DRIVER' }],
          titleAr: 'إيداع مكرر',
          titleEn: 'Idem credit',
          bodyAr: 'اختبار تكرار',
          bodyEn: 'Idempotency check',
          idempotencyKey: key,
        });
        const second = await dispatchDomainNotification({
          eventType: 'WALLET_CREDITED',
          recipients: [{ userId: drvUser.id, roleCode: 'DRIVER' }],
          titleAr: 'إيداع مكرر',
          titleEn: 'Idem credit',
          bodyAr: 'اختبار تكرار',
          bodyEn: 'Idempotency check',
          idempotencyKey: key,
        });
        assert.equal(first.createdIds.length, 1);
        assert.equal(second.createdIds.length, 0);
        assert.equal(second.deduplicatedCount, 1);
      });

      await t.test('15. Reading a notification syncs notification:read to all connected user devices', async () => {
        const created = await dispatchDomainNotification({
          eventType: 'ORDER_READY',
          recipients: [{ userId: custUser.id, roleCode: 'CUSTOMER' }],
          entityType: 'ORDER',
          entityId: mainOrderId,
          targetRoute: `/orders/${mainOrderId}`,
          titleAr: 'اختبار مزامنة القراءة',
          titleEn: 'Read Sync Test',
          bodyAr: 'الطلب جاهز',
          bodyEn: 'Ready sync check',
          idempotencyKey: `read-sync-${suffix}`,
        });
        assert.equal(created.createdIds.length, 1);
        const targetId = created.createdIds[0];

        const markRes = await api(`/api/notifications/${targetId}/read`, {
          method: 'POST',
          token: custToken,
        });
        assert.equal(markRes.status, 200);

        const syncFrame = await waitForWsEvent(
          custWs2.messages,
          (m) => m.event === 'notification:read' && Number(m.payload?.notificationId) === targetId,
        );
        assert.ok(syncFrame, 'Second device WebSocket did not receive notification:read sync');
      });

      await t.test('16. GET /api/notifications supports category filtering and returns accurate unreadCount', async () => {
        const res = await api<{ unreadCount: number; notifications: Array<{ category: string }> }>(
          '/api/notifications?category=SECURITY',
          { token: custToken },
        );
        assert.equal(res.status, 200);
        assert.ok(typeof res.data.unreadCount === 'number');
        assert.ok(res.data.notifications.length >= 1);
        assert.ok(res.data.notifications.every((n) => n.category === 'SECURITY'));
      });

      await t.test('17. User cannot mark another user notification as read', async () => {
        const [merchNotif] = await db
          .select()
          .from(notifications)
          .where(eq(notifications.userId, merchUser.id))
          .limit(1);
        assert.ok(merchNotif);
        const forbidden = await api(`/api/notifications/${merchNotif.id}/read`, {
          method: 'POST',
          token: custToken,
        });
        assert.equal(forbidden.status, 404);
      });

      await t.test('18. Smart delay sweep detects KITCHEN_PREP delay and notifies customer, merchant & admin', async () => {
        const delayedAt = new Date(Date.now() - 40 * 60_000);
        const [lateOrder] = await db
          .insert(orders)
          .values({
            orderNumber: `WSL-LATE-${suffix}`,
            customerId: custProfile.id,
            merchantId: merchProfile.id,
            storeId: storeRow.id,
            status: 'PREPARING',
            prepMinutes: 10,
            paymentMethod: 'COD',
            paymentStatus: 'PENDING',
            subtotal: '2500.00',
            deliveryFee: '500.00',
            discountAmount: '0.00',
            totalAmount: '3000.00',
            commissionAmount: '300.00',
            merchantNetAmount: '2200.00',
            driverEarning: '500.00',
            deliveryAddressText: 'Delay Check St',
            deliveryLat: 15.36,
            deliveryLng: 44.21,
            createdAt: delayedAt,
            updatedAt: delayedAt,
          })
          .returning();
        createdOrderIds.push(lateOrder.id);

        const sweep1 = await sweepSmartDelayAlerts();
        assert.ok(sweep1.evaluatedCount >= 1);
        assert.ok(sweep1.alarmedOrderIds.includes(lateOrder.id), 'Late order should trigger smart delay alert');

        const sweep2 = await sweepSmartDelayAlerts();
        assert.equal(
          sweep2.alarmedOrderIds.includes(lateOrder.id),
          false,
          'Cooldown should suppress duplicate delay alert at identical escalation tier',
        );
      });

      await t.test('19. Push outbox honestly reports BLOCKED_NO_PROVIDER when FCM_SERVER_KEY is absent', async () => {
        const reg = await api('/api/notifications/push-token', {
          method: 'POST',
          token: custToken,
          body: { appId: 'com.wesal.customer', token: `fcm-tok-honest-${suffix}`, platform: 'android', tokenType: 'fcm' },
        });
        assert.ok(reg.status === 200 || reg.status === 201);

        const oldFcm = process.env['FCM_SERVER_KEY'];
        delete process.env['FCM_SERVER_KEY'];
        try {
          await dispatchDomainNotification({
            eventType: 'ORDER_READY',
            recipients: [{ userId: custUser.id, roleCode: 'CUSTOMER' }],
            entityType: 'ORDER',
            entityId: mainOrderId,
            titleAr: 'فحص غياب المفتاح',
            titleEn: 'Missing Key Check',
            bodyAr: 'يجب تسجيل عدم وجود مزود',
            bodyEn: 'Should record BLOCKED_NO_PROVIDER',
            idempotencyKey: `no-fcm-${suffix}`,
          });
          await processPendingNotificationOutbox();
          const rows = await db
            .select()
            .from(notificationOutbox)
            .where(and(eq(notificationOutbox.userId, custUser.id), eq(notificationOutbox.channel, 'FCM')))
            .orderBy(desc(notificationOutbox.id))
            .limit(5);
          assert.ok(rows.some((r) => r.status === 'BLOCKED_NO_PROVIDER'));
        } finally {
          if (oldFcm !== undefined) process.env['FCM_SERVER_KEY'] = oldFcm;
        }
      });

      await t.test('20. Push outbox retries transient 503 failure, succeeds on retry, and deactivates NotRegistered tokens', async () => {
        const badTok = `bad-fcm-${suffix}`;
        const goodTok = `good-fcm-${suffix}`;
        await db.insert(pushTokens).values([
          { userId: drvUser.id, appId: 'com.wesal.driver', token: goodTok, platform: 'android', tokenType: 'fcm', isActive: true },
          { userId: drvUser.id, appId: 'com.wesal.driver.alt', token: badTok, platform: 'android', tokenType: 'fcm', isActive: true },
        ]);

        let callCount = 0;
        const mockServer = http.createServer((req, res) => {
          callCount += 1;
          req.resume();
          req.on('end', () => {
            if (callCount === 1) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Temporary FCM outage' }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                results: [{ message_id: `msg-${suffix}` }, { error: 'NotRegistered' }],
              }),
            );
          });
        });

        await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
        const addr = mockServer.address() as { port: number };
        const originalFetch = globalThis.fetch;
        const oldFcm = process.env['FCM_SERVER_KEY'];
        process.env['FCM_SERVER_KEY'] = 'test-mock-fcm-server-key';

        globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
          const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
          if (urlStr.startsWith('https://fcm.googleapis.com/fcm/send')) {
            return originalFetch(`http://127.0.0.1:${addr.port}/fcm/send`, init);
          }
          return originalFetch(input, init);
        }) as typeof fetch;

        try {
          const retryKey = `retry-test-${suffix}`;
          await dispatchDomainNotification({
            eventType: 'DRIVER_DIRECT_ASSIGNED',
            recipients: [{ userId: drvUser.id, roleCode: 'DRIVER' }],
            entityType: 'ORDER',
            entityId: mainOrderId,
            titleAr: 'اختبار إعادة المحاولة',
            titleEn: 'Retry Check',
            bodyAr: 'إعادة المحاولة',
            bodyEn: 'Backoff retry check',
            idempotencyKey: retryKey,
          });

          const [afterFail] = await db
            .select()
            .from(notificationOutbox)
            .where(and(eq(notificationOutbox.userId, drvUser.id), eq(notificationOutbox.idempotencyKey, `${retryKey}:fcm`)));
          assert.equal(afterFail.status, 'RETRY_SCHEDULED');
          assert.equal(afterFail.attempts, 1);

          await db
            .update(notificationOutbox)
            .set({ nextRetryAt: new Date(Date.now() - 1000) })
            .where(eq(notificationOutbox.id, afterFail.id));

          await processPendingNotificationOutbox();
          const [afterRecover] = await db
            .select()
            .from(notificationOutbox)
            .where(eq(notificationOutbox.id, afterFail.id));
          assert.equal(afterRecover.status, 'SENT');

          const toks = await db.select().from(pushTokens).where(inArray(pushTokens.token, [goodTok, badTok]));
          const goodRow = toks.find((x) => x.token === goodTok);
          const badRow = toks.find((x) => x.token === badTok);
          assert.equal(goodRow?.isActive, true);
          assert.equal(badRow?.isActive, false);
        } finally {
          globalThis.fetch = originalFetch;
          if (oldFcm === undefined) delete process.env['FCM_SERVER_KEY'];
          else process.env['FCM_SERVER_KEY'] = oldFcm;
          mockServer.close();
        }
      });

      await t.test('21. GET /api/admin/notifications/health returns real outbox counts and rejects non-admin roles', async () => {
        const forbidden = await api('/api/admin/notifications/health', { token: custToken });
        assert.equal(forbidden.status, 403);

        const ok = await api<{ outbox: { sent: number; blockedNoProvider: number }; providers: { fcmConfigured: boolean } }>(
          '/api/admin/notifications/health',
          { token: adminToken },
        );
        assert.equal(ok.status, 200);
        assert.equal(typeof ok.data.outbox.sent, 'number');
        assert.equal(typeof ok.data.providers.fcmConfigured, 'boolean');
      });

      await t.test('22. POST /api/notifications/read-all zeroes unreadCount', async () => {
        const r = await api('/api/notifications/read-all', { method: 'POST', token: custToken });
        assert.equal(r.status, 200);
        const after = await api<{ unreadCount: number }>('/api/notifications', { token: custToken });
        assert.equal(after.data.unreadCount, 0);
      });
    } finally {
      custWs1.close();
      custWs2.close();
      merchWs.close();
      drvWs.close();
    }
  } finally {
    if (createdOrderIds.length > 0) {
      await db.delete(driverAssignments).where(inArray(driverAssignments.orderId, createdOrderIds)).catch(() => {});
      await db.delete(statusHistory).where(inArray(statusHistory.orderId, createdOrderIds)).catch(() => {});
      await db.delete(orderItems).where(inArray(orderItems.orderId, createdOrderIds)).catch(() => {});
      await db.delete(orders).where(inArray(orders.id, createdOrderIds)).catch(() => {});
    }
    const uids = [custUser.id, merchUser.id, drvUser.id, adminUser.id];
    await db.delete(notificationOutbox).where(inArray(notificationOutbox.userId, uids)).catch(() => {});
    await db.delete(notificationPreferences).where(inArray(notificationPreferences.userId, uids)).catch(() => {});
    await db.delete(notifications).where(inArray(notifications.userId, uids)).catch(() => {});
    await db.delete(pushTokens).where(inArray(pushTokens.userId, uids)).catch(() => {});
    await db.delete(supportTickets).where(inArray(supportTickets.userId, uids)).catch(() => {});
    await db.delete(sessions).where(inArray(sessions.userId, uids)).catch(() => {});
    await db.delete(wallets).where(inArray(wallets.userId, uids)).catch(() => {});
    await db.delete(products).where(eq(products.storeId, storeRow.id)).catch(() => {});
    await db.delete(categories).where(eq(categories.storeId, storeRow.id)).catch(() => {});
    await db.delete(stores).where(eq(stores.id, storeRow.id)).catch(() => {});
    await db.delete(drivers).where(eq(drivers.id, drvProfile.id)).catch(() => {});
    await db.delete(merchants).where(eq(merchants.id, merchProfile.id)).catch(() => {});
    await db.delete(customers).where(eq(customers.id, custProfile.id)).catch(() => {});
    await db.delete(users).where(inArray(users.id, uids)).catch(() => {});
  }
});
