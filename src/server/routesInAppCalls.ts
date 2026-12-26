import { eq } from 'drizzle-orm';
import type { Router } from 'express';
import { db } from '../db/index.ts';
import { auditLogs, customers, drivers, merchants, orders, roles, stores, users } from '../db/schema.ts';
import type { ActorRole } from '../core/orderEngine.ts';
import { requireAuth, type AuthRequest, type AuthenticatedUser } from '../middleware/auth.ts';
import { canUserAccessOrder } from './routesUploadsAndAuthExtra.ts';
import { dispatchDomainNotification } from './notificationEngine.ts';
import { wsHub, type WsBroadcastEvent } from './wsHub.ts';

export interface ResolvedCallParticipant {
  userId: number;
  name: string;
  roleCode: string;
  labelAr: string;
  labelEn: string;
  online: boolean;
}

const ALLOWED_CALL_EVENTS = new Set<WsBroadcastEvent['event']>([
  'call:invite',
  'call:accept',
  'call:reject',
  'call:offer',
  'call:answer',
  'call:ice',
  'call:end',
  'call:busy',
  'call:toggle_media',
]);

interface ActiveCallSession {
  orderId: number;
  mode: 'audio' | 'video';
  startedAtMs: number;
  acceptedAtMs?: number;
  callerUserId: number;
  calleeUserId: number;
}
const activeCallSessions = new Map<string, ActiveCallSession>();

export async function resolveOrderCallParticipants(
  order: typeof orders.$inferSelect,
  excludeUserId?: number,
): Promise<ResolvedCallParticipant[]> {
  const result: ResolvedCallParticipant[] = [];
  const seen = new Set<number>();

  const push = (userId: number | null | undefined, name: string, roleCode: string, labelAr: string, labelEn: string) => {
    if (!userId || userId === excludeUserId || seen.has(userId)) return;
    seen.add(userId);
    result.push({
      userId,
      name: name || labelEn,
      roleCode,
      labelAr,
      labelEn,
      online: wsHub.isUserConnected(userId),
    });
  };

  const [cust] = await db
    .select({ userId: customers.userId })
    .from(customers)
    .where(eq(customers.id, order.customerId))
    .limit(1);
  if (cust?.userId) {
    const [cu] = await db
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, cust.userId))
      .limit(1);
    push(cust.userId, cu?.fullName || 'العميل', 'CUSTOMER', 'العميل', 'Customer');
  }

  if (order.driverId) {
    const [drv] = await db
      .select({ userId: drivers.userId })
      .from(drivers)
      .where(eq(drivers.id, order.driverId))
      .limit(1);
    if (drv?.userId) {
      const [du] = await db
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, drv.userId))
        .limit(1);
      push(drv.userId, du?.fullName || 'المندوب', 'DRIVER', 'المندوب', 'Courier');
    }
  }

  if (order.storeId) {
    const [st] = await db
      .select({ merchantId: stores.merchantId, nameAr: stores.nameAr, nameEn: stores.nameEn })
      .from(stores)
      .where(eq(stores.id, order.storeId))
      .limit(1);
    if (st?.merchantId) {
      const [m] = await db
        .select({ ownerUserId: merchants.ownerUserId })
        .from(merchants)
        .where(eq(merchants.id, st.merchantId))
        .limit(1);
      if (m?.ownerUserId) {
        push(m.ownerUserId, st.nameAr || st.nameEn || 'المتجر', 'MERCHANT', 'المتجر', 'Store');
      }
    }
  }

  return result;
}

async function authorizeAndRelaySignal(
  sender: { userId: number; roleCode: string; fullName?: string },
  input: {
    event?: unknown;
    callId?: unknown;
    orderId?: unknown;
    targetUserId?: unknown;
    mode?: unknown;
    data?: unknown;
  },
): Promise<{ ok: boolean; status: number; delivered?: boolean; durationSec?: number; error?: string; errorAr?: string }> {
  const event = String(input.event || '') as WsBroadcastEvent['event'];
  if (!ALLOWED_CALL_EVENTS.has(event)) {
    return { ok: false, status: 400, error: 'Unsupported call signal event', errorAr: 'نوع إشارة الاتصال غير مدعوم' };
  }

  const callId = String(input.callId || '').trim().slice(0, 80);
  const orderId = Number(input.orderId);
  const targetUserId = Number(input.targetUserId);

  if (!callId || !Number.isInteger(orderId) || orderId <= 0 || !Number.isInteger(targetUserId) || targetUserId <= 0) {
    return { ok: false, status: 400, error: 'Missing callId, orderId, or targetUserId', errorAr: 'بيانات الاتصال غير مكتملة' };
  }
  if (targetUserId === sender.userId) {
    return { ok: false, status: 400, error: 'Cannot call yourself', errorAr: 'لا يمكن الاتصال بنفس الحساب' };
  }

  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) {
    return { ok: false, status: 404, error: 'Order not found', errorAr: 'الطلب غير موجود' };
  }

  const [senderUser] = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      fullName: users.fullName,
      phone: users.phone,
      avatarUrl: users.avatarUrl,
      roleId: users.roleId,
      roleCode: roles.code,
      preferredLang: users.preferredLang,
      isActive: users.isActive,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, sender.userId))
    .limit(1);
  if (!senderUser || !senderUser.isActive) {
    return { ok: false, status: 401, error: 'Unauthorized', errorAr: 'الحساب غير مصرح له' };
  }

  const normalizedSenderRole: ActorRole = (senderUser.roleCode === 'COURIER' ? 'DRIVER' : senderUser.roleCode) as ActorRole;
  const authShape: AuthenticatedUser = {
    id: senderUser.id,
    uid: senderUser.uid,
    email: senderUser.email,
    fullName: senderUser.fullName,
    phone: senderUser.phone ?? '',
    avatarUrl: senderUser.avatarUrl ?? '',
    roleId: senderUser.roleId,
    roleCode: normalizedSenderRole,
    preferredLang: senderUser.preferredLang,
    isActive: senderUser.isActive,
  };
  const senderAllowed = await canUserAccessOrder(authShape, order);
  if (!senderAllowed) {
    return { ok: false, status: 403, error: 'Forbidden: Not an authorized order participant', errorAr: 'غير مخوّل لإجراء اتصال ضمن هذا الطلب' };
  }

  // Strictly validate targetUserId belongs to the same order (or is an active ADMIN/SUPER_ADMIN handling the order)
  const [targetUser] = await db
    .select({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      isActive: users.isActive,
      roleCode: roles.code,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, targetUserId))
    .limit(1);
  if (!targetUser || !targetUser.isActive) {
    return { ok: false, status: 404, error: 'Target participant not found', errorAr: 'الطرف الآخر غير موجود' };
  }

  const participants = await resolveOrderCallParticipants(order);
  const targetIsParticipant = participants.some((p) => p.userId === targetUserId);
  const targetIsOpsAdmin = targetUser.roleCode === 'ADMIN' || targetUser.roleCode === 'SUPER_ADMIN';
  if (!targetIsParticipant && !targetIsOpsAdmin) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: Target user is not linked to this order',
      errorAr: 'لا يمكن الاتصال بمستخدم غير مرتبط بهذا الطلب',
    };
  }

  const mode = input.mode === 'video' ? 'video' : 'audio';
  const safePayload: Record<string, unknown> = {
    callId,
    orderId: order.id,
    orderNumber: order.orderNumber,
    mode,
    fromUserId: senderUser.id,
    fromName: senderUser.fullName,
    fromRole: normalizedSenderRole,
    targetUserId,
    sentAt: new Date().toISOString(),
  };

  if (input.data && typeof input.data === 'object') {
    safePayload.data = input.data;
  }

  const delivered = wsHub.sendToUser(targetUserId, event, safePayload);
  if (event === 'call:invite') {
    activeCallSessions.set(callId, {
      orderId: order.id,
      mode,
      startedAtMs: Date.now(),
      callerUserId: senderUser.id,
      calleeUserId: targetUserId,
    });
    await dispatchDomainNotification({
      eventType: delivered ? 'CALL_INCOMING' : 'CALL_MISSED',
      recipients: [{ userId: targetUserId }],
      titleAr: delivered ? `مكالمة واردة للطلب #${order.orderNumber}` : `مكالمة فائتة للطلب #${order.orderNumber}`,
      titleEn: delivered ? `Incoming Call — Order #${order.orderNumber}` : `Missed Call — Order #${order.orderNumber}`,
      bodyAr: delivered
        ? `يتصل بك ${senderUser.fullName} الآن (${mode === 'video' ? 'فيديو' : 'صوت'}) داخل التطبيق.`
        : `حاول ${senderUser.fullName} الاتصال بك بخصوص الطلب #${order.orderNumber}.`,
      bodyEn: delivered
        ? `${senderUser.fullName} is calling (${mode}) in WESAL.`
        : `${senderUser.fullName} tried to call you about order #${order.orderNumber}.`,
      entityType: 'CALL',
      entityId: order.id,
      targetRoute: `/orders/${order.id}`,
      idempotencyKey: `${delivered ? 'CALL_IN' : 'CALL_MISS'}:${callId}`,
      actorRole: normalizedSenderRole,
      skipWs: delivered,
    }).catch(() => {});
  } else if (event === 'call:accept') {
    const existing = activeCallSessions.get(callId);
    if (existing) {
      existing.acceptedAtMs = Date.now();
    } else {
      activeCallSessions.set(callId, {
        orderId: order.id,
        mode,
        startedAtMs: Date.now(),
        acceptedAtMs: Date.now(),
        callerUserId: targetUserId,
        calleeUserId: senderUser.id,
      });
    }
  } else if (event === 'call:end' || event === 'call:reject') {
    const existing = activeCallSessions.get(callId);
    activeCallSessions.delete(callId);
    const nowMs = Date.now();
    const durationSec = existing?.acceptedAtMs ? Math.max(0, Math.round((nowMs - existing.acceptedAtMs) / 1000)) : 0;
    const outcome = event === 'call:reject' ? 'REJECTED' : existing?.acceptedAtMs ? 'COMPLETED' : 'CANCELLED_OR_MISSED';
    await db
      .insert(auditLogs)
      .values({
        actorUserId: senderUser.id,
        action: event === 'call:reject' ? 'IN_APP_CALL_REJECTED' : 'IN_APP_CALL_ENDED',
        entityType: 'CALL',
        entityId: String(order.id),
        metadataJson: {
          callId,
          orderId: order.id,
          orderNumber: order.orderNumber,
          mode,
          outcome,
          durationSec,
          callerUserId: existing?.callerUserId ?? senderUser.id,
          calleeUserId: existing?.calleeUserId ?? targetUserId,
        },
        ipAddress: '',
      })
      .catch(() => {});
    return { ok: true, status: 200, delivered, durationSec };
  }
  return { ok: true, status: 200, delivered };
}

export function registerInAppCallRoutes(router: Router): void {
  // Real-time low-latency WebSocket relay for WebRTC SDP/ICE frames
  wsHub.setCallSignalHandler(async (sender, frame) => {
    const result = await authorizeAndRelaySignal(sender, {
      event: frame.event,
      callId: frame.callId,
      orderId: frame.orderId,
      targetUserId: frame.targetUserId,
      mode: frame.mode,
      data: frame.data,
    });
    if (!result.ok || (frame.event === 'call:invite' && !result.delivered)) {
      wsHub.sendToUser(sender.userId, 'call:end', {
        callId: String(frame.callId || ''),
        orderId: Number(frame.orderId) || null,
        reason: result.ok ? 'peer_offline' : 'signal_rejected',
        messageAr: result.ok
          ? 'الطرف الآخر غير متصل داخل التطبيق حالياً. يمكنك إرسال رسالة داخلية وسيتلقاها فوراً عند الاتصال.'
          : result.errorAr || 'تعذر إجراء الاتصال',
        messageEn: result.ok
          ? 'The other participant is currently offline inside the app. Send an in-app message instead.'
          : result.error || 'Call could not be established',
      });
    }
  });

  // Authorized order call participants (NO raw phone numbers exposed!)
  router.get('/orders/:id/call-participants', requireAuth, async (req: AuthRequest, res) => {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID', errorAr: 'رقم الطلب غير صالح' });
      return;
    }
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found', errorAr: 'الطلب غير موجود' });
      return;
    }
    const allowed = await canUserAccessOrder(req.authUser!, order);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden', errorAr: 'غير مصرح لك بالوصول لهذا الطلب' });
      return;
    }
    const participants = await resolveOrderCallParticipants(order, req.authUser!.id);
    res.json({
      orderId: order.id,
      orderNumber: order.orderNumber,
      participants,
    });
  });

  // HTTP fallback signaling endpoint (uses the exact same strict participant RBAC check)
  router.post('/calls/signal', requireAuth, async (req: AuthRequest, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const result = await authorizeAndRelaySignal(
      {
        userId: req.authUser!.id,
        roleCode: req.authUser!.roleCode,
        fullName: req.authUser!.fullName,
      },
      {
        event: body.event,
        callId: body.callId,
        orderId: body.orderId,
        targetUserId: body.targetUserId,
        mode: body.mode,
        data: body.data,
      },
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error, errorAr: result.errorAr });
      return;
    }
    res.json({ ok: true, delivered: Boolean(result.delivered), ...(result.durationSec !== undefined ? { durationSec: result.durationSec } : {}) });
  });

  // Real ICE configuration endpoint: uses Google STUN servers plus optional TURN relay from server env vars (no hardcoded secrets)
  router.get('/calls/ice-config', requireAuth, (_req: AuthRequest, res) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];
    const turnUrl = String(process.env.TURN_URL || '').trim();
    const turnUsername = String(process.env.TURN_USERNAME || '').trim();
    const turnCredential = String(process.env.TURN_CREDENTIAL || '').trim();
    if (turnUrl) {
      const entry: { urls: string; username?: string; credential?: string } = { urls: turnUrl };
      if (turnUsername) entry.username = turnUsername;
      if (turnCredential) entry.credential = turnCredential;
      iceServers.push(entry);
    }
    res.json({ iceServers, turnConfigured: Boolean(turnUrl) });
  });
}
