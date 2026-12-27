import { and, desc, eq, gt, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  customers,
  driverAssignments,
  drivers,
  notifications,
  orders,
  platformSettings,
  roles,
  scheduledJobs,
  statusHistory,
  stores,
  users,
} from '../db/schema.ts';
import {
  computeLocationAgeMinutes,
  estimatePickupEtaMinutes,
  evaluateDispatchCandidates,
  shouldWarnSlowDriverOffer,
} from '../core/dispatchEngine.ts';
import { computeOnTimeGuarantee } from '../core/pricingEngine.ts';
import { calculateDistanceKm } from '../core/geo.ts';
import { dispatchFcmPushToUsers } from './externalProviders.ts';
import { dispatchDomainNotification, resolveAdminRecipients } from './notificationEngine.ts';
import { wsHub } from './wsHub.ts';

export type DispatchMode = 'AUTO' | 'MANUAL';

export interface DispatchConfig {
  mode: DispatchMode;
  driverOfferTimeoutSec: number;
  maxLocationAgeMins: number;
  retryCooldownSec: number;
  maxAutoRetries: number;
}

const DEFAULT_DISPATCH_CONFIG: DispatchConfig = {
  mode: 'AUTO',
  driverOfferTimeoutSec: 90,
  maxLocationAgeMins: 15,
  retryCooldownSec: 20,
  maxAutoRetries: 3,
};

const pendingRetryTimers = new Map<number, NodeJS.Timeout>();
const retryAttemptsByOrder = new Map<number, number>();
const lastNoDriverAlertAt = new Map<number, number>();
const lastDelayAlarmAt = new Map<number, number>();
const warnedSlowOfferIds = new Set<number>();

export function clearScheduledDispatchRetries(orderId: number): void {
  const existing = pendingRetryTimers.get(orderId);
  if (existing) {
    clearTimeout(existing);
    pendingRetryTimers.delete(orderId);
  }
  retryAttemptsByOrder.delete(orderId);
}

export async function getDispatchConfig(): Promise<DispatchConfig> {
  const [dispatchRow, deliveryRow] = await Promise.all([
    db.select().from(platformSettings).where(eq(platformSettings.key, 'dispatch_config')).limit(1),
    db.select().from(platformSettings).where(eq(platformSettings.key, 'delivery_defaults')).limit(1),
  ]);

  const saved = (dispatchRow[0]?.valueJson ?? {}) as Partial<DispatchConfig>;
  const legacyTimeout = (deliveryRow[0]?.valueJson as { driverOfferTimeoutSec?: number } | undefined)
    ?.driverOfferTimeoutSec;

  const mode: DispatchMode = saved.mode === 'MANUAL' ? 'MANUAL' : 'AUTO';
  const driverOfferTimeoutSec = Math.max(
    15,
    Math.min(600, Number(saved.driverOfferTimeoutSec ?? legacyTimeout ?? DEFAULT_DISPATCH_CONFIG.driverOfferTimeoutSec)),
  );
  const maxLocationAgeMins = Math.max(
    1,
    Math.min(1440, Number(saved.maxLocationAgeMins ?? DEFAULT_DISPATCH_CONFIG.maxLocationAgeMins)),
  );
  const retryCooldownSec = Math.max(
    5,
    Math.min(300, Number(saved.retryCooldownSec ?? DEFAULT_DISPATCH_CONFIG.retryCooldownSec)),
  );
  const maxAutoRetries = Math.max(
    0,
    Math.min(10, Number(saved.maxAutoRetries ?? DEFAULT_DISPATCH_CONFIG.maxAutoRetries)),
  );

  return {
    mode,
    driverOfferTimeoutSec,
    maxLocationAgeMins,
    retryCooldownSec,
    maxAutoRetries,
  };
}

export async function setDispatchConfig(
  patch: Partial<DispatchConfig>,
  actorUserId?: number,
  ipAddress = '',
): Promise<DispatchConfig> {
  const current = await getDispatchConfig();
  const next: DispatchConfig = {
    mode: patch.mode === 'MANUAL' ? 'MANUAL' : patch.mode === 'AUTO' ? 'AUTO' : current.mode,
    driverOfferTimeoutSec: patch.driverOfferTimeoutSec
      ? Math.max(15, Math.min(600, Math.round(Number(patch.driverOfferTimeoutSec))))
      : current.driverOfferTimeoutSec,
    maxLocationAgeMins: patch.maxLocationAgeMins
      ? Math.max(1, Math.min(1440, Math.round(Number(patch.maxLocationAgeMins))))
      : current.maxLocationAgeMins,
    retryCooldownSec: patch.retryCooldownSec
      ? Math.max(5, Math.min(300, Math.round(Number(patch.retryCooldownSec))))
      : current.retryCooldownSec,
    maxAutoRetries:
      patch.maxAutoRetries !== undefined
        ? Math.max(0, Math.min(10, Math.round(Number(patch.maxAutoRetries))))
        : current.maxAutoRetries,
  };

  await db
    .insert(platformSettings)
    .values({
      key: 'dispatch_config',
      valueJson: next as unknown as Record<string, unknown>,
      updatedByUserId: actorUserId ?? null,
    })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: {
        valueJson: next as unknown as Record<string, unknown>,
        updatedByUserId: actorUserId ?? null,
        updatedAt: new Date(),
      },
    });

  if (next.mode === 'MANUAL') {
    for (const orderId of [...pendingRetryTimers.keys()]) {
      clearScheduledDispatchRetries(orderId);
    }
  }

  await db.insert(auditLogs).values({
    actorUserId: actorUserId ?? null,
    action: 'DISPATCH_MODE_CHANGED',
    entityType: 'PLATFORM_SETTINGS',
    entityId: 'dispatch_config',
    metadataJson: { previous: current, next },
    ipAddress,
  });

  wsHub.broadcast('dispatch:mode_changed', { ...next });
  return next;
}

async function notifyAdminsDispatchAttention(params: {
  orderId: number;
  orderNumber: string;
  storeNameAr: string;
  storeNameEn: string;
  reasonCode: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  payloadExtra?: Record<string, unknown>;
}) {
  const lastAt = lastNoDriverAlertAt.get(params.orderId) ?? 0;
  if (Date.now() - lastAt < 15000) {
    return;
  }
  lastNoDriverAlertAt.set(params.orderId, Date.now());

  const adminRecipients = await resolveAdminRecipients();
  if (adminRecipients.length > 0) {
    const eventType =
      params.reasonCode === 'MANUAL_MODE_QUEUE' ? 'DISPATCH_MANUAL_REQUIRED' : 'DISPATCH_FAILED_ALERT';
    await dispatchDomainNotification({
      eventType,
      recipients: adminRecipients,
      titleAr: params.titleAr,
      titleEn: params.titleEn,
      bodyAr: params.bodyAr,
      bodyEn: params.bodyEn,
      entityType: 'ORDER',
      entityId: params.orderId,
      targetRoute: '/dispatch',
      idempotencyKey: `${eventType}:${params.orderId}:${Math.floor(Date.now() / 30_000)}`,
      actorRole: 'SYSTEM',
      metadataJson: {
        orderNumber: params.orderNumber,
        reasonCode: params.reasonCode,
        ...(params.payloadExtra ?? {}),
      },
    });
  }

  wsHub.broadcast('dispatch:needs_attention', {
    orderId: params.orderId,
    orderNumber: params.orderNumber,
    storeNameAr: params.storeNameAr,
    storeNameEn: params.storeNameEn,
    reasonCode: params.reasonCode,
    ...(params.payloadExtra ?? {}),
  });
}

export async function expireStaleOffersForOrder(orderId?: number): Promise<number[]> {
  const now = new Date();
  const condition = orderId
    ? and(eq(driverAssignments.orderId, orderId), eq(driverAssignments.status, 'OFFERED'), lt(driverAssignments.expiresAt, now))
    : and(eq(driverAssignments.status, 'OFFERED'), lt(driverAssignments.expiresAt, now));

  const expired = await db
    .update(driverAssignments)
    .set({ status: 'EXPIRED', respondedAt: now })
    .where(condition)
    .returning();

  const expiredOrderIds = new Set<number>();
  for (const offer of expired) {
    expiredOrderIds.add(offer.orderId);
    const [drvRow] = await db.select({ userId: drivers.userId }).from(drivers).where(eq(drivers.id, offer.driverId)).limit(1);
    if (drvRow?.userId) {
      await dispatchDomainNotification({
        eventType: 'DRIVER_OFFER_EXPIRED',
        recipients: [{ userId: drvRow.userId, roleCode: 'DRIVER' }],
        titleAr: 'انتهت مهلة عرض التوصيل',
        titleEn: 'Delivery Offer Expired',
        bodyAr: `انتهت مهلة قبول عرض التوصيل #${offer.id} وتم تحويله لمندوب آخر.`,
        bodyEn: `Delivery offer #${offer.id} timed out and was cascaded.`,
        entityType: 'ORDER',
        entityId: offer.orderId,
        targetRoute: `/orders/${offer.orderId}`,
        idempotencyKey: `DRIVER_OFFER_EXPIRED:${offer.id}`,
        actorRole: 'SYSTEM',
        skipPush: true,
      }).catch((err) => {
        console.warn('[dispatch] offer expired notification failed:', err);
      });
    }
    wsHub.broadcast(
      'driver:offer_expired',
      {
        assignmentId: offer.id,
        orderId: offer.orderId,
        driverId: offer.driverId,
      },
      { driverId: offer.driverId },
    );
  }
  return [...expiredOrderIds];
}

export async function warnSlowPendingOffers(): Promise<{ warnedOfferIds: number[] }> {
  const now = new Date();
  const activeOffers = await db
    .select({
      assignmentId: driverAssignments.id,
      orderId: driverAssignments.orderId,
      driverId: driverAssignments.driverId,
      distanceKm: driverAssignments.distanceKm,
      createdAt: driverAssignments.createdAt,
      expiresAt: driverAssignments.expiresAt,
      orderNumber: orders.orderNumber,
      driverUserId: drivers.userId,
      driverName: users.fullName,
      storeNameAr: stores.nameAr,
      storeNameEn: stores.nameEn,
    })
    .from(driverAssignments)
    .innerJoin(orders, eq(driverAssignments.orderId, orders.id))
    .innerJoin(drivers, eq(driverAssignments.driverId, drivers.id))
    .innerJoin(users, eq(drivers.userId, users.id))
    .leftJoin(stores, eq(orders.storeId, stores.id))
    .where(
      and(
        eq(driverAssignments.status, 'OFFERED'),
        gt(driverAssignments.expiresAt, now),
        eq(orders.status, 'READY_FOR_PICKUP'),
        isNull(orders.driverId),
      ),
    );

  const activeIds = new Set(activeOffers.map((o) => o.assignmentId));
  for (const id of [...warnedSlowOfferIds]) {
    if (!activeIds.has(id)) warnedSlowOfferIds.delete(id);
  }

  const warnedOfferIds: number[] = [];
  const adminRecipients = activeOffers.length > 0 ? await resolveAdminRecipients() : [];

  for (const offer of activeOffers) {
    if (warnedSlowOfferIds.has(offer.assignmentId)) continue;
    const check = shouldWarnSlowDriverOffer(offer.createdAt, offer.expiresAt, now);
    if (!check.shouldWarn) continue;

    warnedSlowOfferIds.add(offer.assignmentId);
    warnedOfferIds.push(offer.assignmentId);

    const titleAr = `تحذير: تأخر قبول الطلب #${offer.orderNumber} (${check.remainingSec}ث متبقية)`;
    const titleEn = `Warning: Slow Acceptance for #${offer.orderNumber} (${check.remainingSec}s left)`;
    const bodyAr = `لم يقبل المندوب ${offer.driverName} الطلب من ${offer.storeNameAr || 'المتجر'} بعد مرور ${check.elapsedSec} ثانية. سيتم تحويل الطلب تلقائياً عند انتهاء المهلة.`;
    const bodyEn = `Driver ${offer.driverName} has not accepted order #${offer.orderNumber} after ${check.elapsedSec}s. It will cascade on timeout.`;

    await dispatchDomainNotification({
      eventType: 'DRIVER_OFFER_SLOW_WARNING',
      recipients: [
        ...(offer.driverUserId ? [{ userId: offer.driverUserId, roleCode: 'DRIVER' as const }] : []),
        ...adminRecipients,
      ],
      titleAr,
      titleEn,
      bodyAr,
      bodyEn,
      entityType: 'ORDER',
      entityId: offer.orderId,
      targetRoute: '/dispatch',
      idempotencyKey: `DRIVER_OFFER_SLOW:${offer.assignmentId}`,
      actorRole: 'SYSTEM',
      metadataJson: {
        assignmentId: offer.assignmentId,
        driverId: offer.driverId,
        driverName: offer.driverName,
        orderNumber: offer.orderNumber,
        elapsedSec: check.elapsedSec,
        remainingSec: check.remainingSec,
      },
    }).catch(() => {});

    wsHub.broadcast(
      'dispatch:offer_slow_warning',
      {
        assignmentId: offer.assignmentId,
        orderId: offer.orderId,
        orderNumber: offer.orderNumber,
        driverId: offer.driverId,
        driverName: offer.driverName,
        storeNameAr: offer.storeNameAr ?? '',
        storeNameEn: offer.storeNameEn ?? '',
        elapsedSec: check.elapsedSec,
        remainingSec: check.remainingSec,
      },
      { driverId: offer.driverId, userIds: offer.driverUserId ? [offer.driverUserId] : [] },
    );
  }

  return { warnedOfferIds };
}

export async function sweepExpiredOffersAndCascade(): Promise<{
  expiredOrderIds: number[];
  cascadedCount: number;
  warnedOfferIds: number[];
}> {
  const { warnedOfferIds } = await warnSlowPendingOffers().catch(() => ({ warnedOfferIds: [] as number[] }));
  const expiredOrderIds = await expireStaleOffersForOrder();
  const config = await getDispatchConfig();
  let cascadedCount = 0;

  if (config.mode === 'AUTO') {
    for (const oid of expiredOrderIds) {
      const next = await dispatchOrderToNextDriver(oid);
      if (next) cascadedCount += 1;
    }
  }

  await db
    .update(scheduledJobs)
    .set({
      lastRunAt: new Date(),
      status: 'HEALTHY',
      detailsJson: {
        expiredOrders: expiredOrderIds.length,
        cascadedOffers: cascadedCount,
        slowWarnings: warnedOfferIds.length,
        mode: config.mode,
      },
    })
    .where(eq(scheduledJobs.jobName, 'expire-driver-offers'));

  return { expiredOrderIds, cascadedCount, warnedOfferIds };
}

export interface DispatchNextOptions {
  force?: boolean;
  directAssign?: boolean;
  initiatedByUserId?: number;
  initiatedByRole?: string;
}

export async function dispatchOrderToNextDriver(
  orderId: number,
  explicitDriverId?: number,
  options: DispatchNextOptions = {},
) {
  await expireStaleOffersForOrder(orderId);

  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order || !order.storeId) return null;
  if (order.status !== 'READY_FOR_PICKUP' && order.status !== 'COURIER_ASSIGNED') return null;

  // Guard: If order already has an assigned driver and caller is NOT an explicit admin reassign, do nothing
  if (order.driverId !== null && (!explicitDriverId || explicitDriverId === order.driverId)) {
    return null;
  }

  const [store] = await db.select().from(stores).where(eq(stores.id, order.storeId)).limit(1);
  if (!store) return null;

  const config = await getDispatchConfig();
  const timeoutSec = config.driverOfferTimeoutSec;

  // If platform dispatch mode is MANUAL and this is NOT an explicit admin dispatch, hold cleanly for admin queue
  if (!explicitDriverId && !options.force && config.mode === 'MANUAL') {
    clearScheduledDispatchRetries(orderId);
    await db.insert(auditLogs).values({
      actorUserId: options.initiatedByUserId ?? null,
      action: 'DISPATCH_AWAITING_MANUAL',
      entityType: 'ORDER',
      entityId: String(order.id),
      metadataJson: {
        orderNumber: order.orderNumber,
        storeId: store.id,
        mode: config.mode,
      },
      ipAddress: '',
    });
    await notifyAdminsDispatchAttention({
      orderId: order.id,
      orderNumber: order.orderNumber,
      storeNameAr: store.nameAr,
      storeNameEn: store.nameEn,
      reasonCode: 'MANUAL_MODE_QUEUE',
      titleAr: `طلب جاهز للتوجيه اليدوي #${order.orderNumber}`,
      titleEn: `Order Ready for Manual Dispatch #${order.orderNumber}`,
      bodyAr: `الطلب #${order.orderNumber} من ${store.nameAr} جاهز وينتظر اختيار المندوب من لوحة الإدارة.`,
      bodyEn: `Order #${order.orderNumber} from ${store.nameEn} is ready for manual driver assignment.`,
    });
    return null;
  }

  // Explicit admin dispatch (offer OR direct assignment)
  if (explicitDriverId) {
    const [chosen] = await db.select().from(drivers).where(eq(drivers.id, explicitDriverId)).limit(1);
    if (!chosen || chosen.verificationStatus !== 'APPROVED') {
      return null;
    }

    clearScheduledDispatchRetries(orderId);

    const distanceKm =
      chosen.currentLat != null && chosen.currentLng != null
        ? calculateDistanceKm({ lat: store.lat, lng: store.lng }, { lat: chosen.currentLat, lng: chosen.currentLng })
        : 0;
    const now = new Date();
    const offerExpires = new Date(now.getTime() + timeoutSec * 1000);

    // Direct immediate assignment by Admin (cancels any active offers to eliminate conflict)
    if (options.directAssign) {
      const result = await db.transaction(async (tx) => {
        await tx
          .update(driverAssignments)
          .set({ status: 'CANCELLED', respondedAt: now })
          .where(and(eq(driverAssignments.orderId, orderId), eq(driverAssignments.status, 'OFFERED')));

        const [updatedOrder] = await tx
          .update(orders)
          .set({
            driverId: chosen.id,
            status: 'COURIER_ASSIGNED',
            updatedAt: now,
          })
          .where(
            and(
              eq(orders.id, orderId),
              inArray(orders.status, ['READY_FOR_PICKUP', 'COURIER_ASSIGNED']),
            ),
          )
          .returning();

        if (!updatedOrder) return null;

        const [acceptedOffer] = await tx
          .insert(driverAssignments)
          .values({
            orderId,
            driverId: chosen.id,
            status: 'ACCEPTED',
            distanceKm,
            expiresAt: offerExpires,
            respondedAt: now,
          })
          .returning();

        await tx.insert(statusHistory).values({
          orderId,
          fromStatus: order.status,
          toStatus: 'COURIER_ASSIGNED',
          changedByUserId: options.initiatedByUserId ?? null,
          changedByRole: options.initiatedByRole || 'ADMIN',
          note: `تم الإسناد اليدوي المباشر من الإدارة للمندوب #${chosen.id}`,
        });

        await tx.insert(auditLogs).values({
          actorUserId: options.initiatedByUserId ?? null,
          action: 'MANUAL_DISPATCH_ASSIGNED',
          entityType: 'ORDER',
          entityId: String(order.id),
          metadataJson: {
            orderNumber: order.orderNumber,
            driverId: chosen.id,
            distanceKm,
            directAssign: true,
          },
          ipAddress: '',
        });

        return { updatedOrder, acceptedOffer };
      });

      if (!result) return null;

      await notifyDriverOffer(
        chosen.userId,
        chosen.id,
        order.id,
        order.orderNumber,
        store.nameAr,
        store.nameEn,
        result.acceptedOffer.id,
        distanceKm,
        true,
      );

      const [cust] = await db.select({ userId: customers.userId }).from(customers).where(eq(customers.id, order.customerId)).limit(1);
      wsHub.broadcast(
        'order:status_changed',
        {
          orderId: result.updatedOrder.id,
          orderNumber: result.updatedOrder.orderNumber,
          storeId: result.updatedOrder.storeId,
          status: result.updatedOrder.status,
          driverId: chosen.id,
        },
        {
          storeId: result.updatedOrder.storeId,
          driverId: chosen.id,
          userIds: cust?.userId ? [cust.userId] : [],
        },
      );
      return result.acceptedOffer;
    }

    // Explicit offer to a chosen driver
    const cancelledRows = await db
      .update(driverAssignments)
      .set({ status: 'CANCELLED', respondedAt: now })
      .where(and(eq(driverAssignments.orderId, orderId), eq(driverAssignments.status, 'OFFERED')))
      .returning();

    for (const cRow of cancelledRows) {
      wsHub.broadcast(
        'driver:offer_expired',
        { assignmentId: cRow.id, orderId, driverId: cRow.driverId },
        { driverId: cRow.driverId },
      );
    }

    const [created] = await db
      .insert(driverAssignments)
      .values({
        orderId,
        driverId: chosen.id,
        status: 'OFFERED',
        distanceKm,
        expiresAt: offerExpires,
      })
      .returning();

    await db.insert(auditLogs).values({
      actorUserId: options.initiatedByUserId ?? null,
      action: 'MANUAL_DISPATCH_OFFERED',
      entityType: 'ORDER',
      entityId: String(order.id),
      metadataJson: {
        orderNumber: order.orderNumber,
        driverId: chosen.id,
        assignmentId: created.id,
        distanceKm,
      },
      ipAddress: '',
    });

    await notifyDriverOffer(
      chosen.userId,
      chosen.id,
      order.id,
      order.orderNumber,
      store.nameAr,
      store.nameEn,
      created.id,
      distanceKm,
      false,
    );
    return created;
  }

  // Automatic Smart Dispatch Path
  const existingAssignments = await db
    .select()
    .from(driverAssignments)
    .where(eq(driverAssignments.orderId, orderId));

  const activeOffer = existingAssignments.find(
    (a) => a.status === 'OFFERED' && a.expiresAt.getTime() > Date.now(),
  );
  if (activeOffer) {
    return activeOffer;
  }

  const excludedDriverIds = existingAssignments
    .filter((a) => a.status === 'REJECTED' || a.status === 'EXPIRED' || a.status === 'CANCELLED')
    .map((a) => a.driverId);

  const activeCountsRaw = await db
    .select({
      driverId: orders.driverId,
      cnt: sql<number>`count(*)::int`,
    })
    .from(orders)
    .where(inArray(orders.status, ['COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY']))
    .groupBy(orders.driverId);

  const countMap = new Map<number, number>();
  for (const row of activeCountsRaw) {
    if (row.driverId) countMap.set(row.driverId, row.cnt);
  }

  const candidateDrivers = await db.select().from(drivers);
  const evaluation = evaluateDispatchCandidates(
    {
      id: store.id,
      zoneId: store.zoneId,
      location: { lat: store.lat, lng: store.lng },
      deliveryRadiusKm: store.deliveryRadiusKm,
    },
    candidateDrivers.map((d) => ({
      id: d.id,
      isOnline: d.isOnline,
      verificationStatus: d.verificationStatus,
      zoneId: d.zoneId,
      currentLat: d.currentLat,
      currentLng: d.currentLng,
      lastLocationAt: d.lastLocationAt,
      vehicleType: d.vehicleType,
      activeOrderCount: countMap.get(d.id) ?? 0,
      ratingAvg: d.ratingAvg,
    })),
    excludedDriverIds,
    {
      offerTimeoutSeconds: timeoutSec,
      maxLocationAgeMinutes: config.maxLocationAgeMins,
      requireLocationTimestamp: true,
    },
  );

  if (!evaluation.best) {
    const reasonSummary = evaluation.excluded.reduce<Record<string, number>>((acc, item) => {
      if (item.reasonCode) acc[item.reasonCode] = (acc[item.reasonCode] ?? 0) + 1;
      return acc;
    }, {});

    await db.insert(auditLogs).values({
      actorUserId: options.initiatedByUserId ?? null,
      action: 'DISPATCH_NO_ELIGIBLE_DRIVER',
      entityType: 'ORDER',
      entityId: String(order.id),
      metadataJson: {
        orderNumber: order.orderNumber,
        storeId: store.id,
        excludedCount: evaluation.excluded.length,
        reasonSummary,
      },
      ipAddress: '',
    });

    await notifyAdminsDispatchAttention({
      orderId: order.id,
      orderNumber: order.orderNumber,
      storeNameAr: store.nameAr,
      storeNameEn: store.nameEn,
      reasonCode: 'NO_ELIGIBLE_DRIVER',
      titleAr: `تعذر التوجيه التلقائي للطلب #${order.orderNumber}`,
      titleEn: `No Eligible Driver for Order #${order.orderNumber}`,
      bodyAr: `لا يوجد مندوب متاح ومحدّث GPS حالياً للطلب #${order.orderNumber} (${store.nameAr}). يرجى التدخل أو تعيين مندوب يدوياً.`,
      bodyEn: `No eligible online driver with fresh GPS for order #${order.orderNumber} (${store.nameEn}). Manual assignment needed.`,
      payloadExtra: { reasonSummary },
    });

    const attempts = retryAttemptsByOrder.get(orderId) ?? 0;
    if (attempts < config.maxAutoRetries && !pendingRetryTimers.has(orderId)) {
      retryAttemptsByOrder.set(orderId, attempts + 1);
      const timer = setTimeout(() => {
        pendingRetryTimers.delete(orderId);
        void dispatchOrderToNextDriver(orderId).catch(() => {});
      }, config.retryCooldownSec * 1000);
      timer.unref?.();
      pendingRetryTimers.set(orderId, timer);
    }

    return null;
  }

  clearScheduledDispatchRetries(orderId);

  const chosenDriver = candidateDrivers.find((d) => d.id === evaluation.best!.driverId);
  if (!chosenDriver) return null;

  const [created] = await db
    .insert(driverAssignments)
    .values({
      orderId,
      driverId: evaluation.best.driverId,
      status: 'OFFERED',
      distanceKm: evaluation.best.distanceKm,
      expiresAt: evaluation.best.expiresAt,
    })
    .returning();

  await db.insert(auditLogs).values({
    actorUserId: options.initiatedByUserId ?? null,
    action: 'AUTO_DISPATCH_OFFERED',
    entityType: 'ORDER',
    entityId: String(order.id),
    metadataJson: {
      orderNumber: order.orderNumber,
      driverId: chosenDriver.id,
      assignmentId: created.id,
      distanceKm: evaluation.best.distanceKm,
      etaMinutes: evaluation.best.etaMinutes,
      locationAgeMinutes: evaluation.best.locationAgeMinutes,
    },
    ipAddress: '',
  });

  await notifyDriverOffer(
    chosenDriver.userId,
    chosenDriver.id,
    order.id,
    order.orderNumber,
    store.nameAr,
    store.nameEn,
    created.id,
    evaluation.best.distanceKm,
    false,
  );

  return created;
}

export async function dispatchWaitingOrdersForZone(zoneId?: number | null) {
  const config = await getDispatchConfig();
  if (config.mode !== 'AUTO') return [];

  const readyRows = await db
    .select({ id: orders.id, storeId: orders.storeId })
    .from(orders)
    .where(and(eq(orders.status, 'READY_FOR_PICKUP'), isNull(orders.driverId)))
    .orderBy(orders.createdAt)
    .limit(20);

  if (readyRows.length === 0) return [];

  let targetIds = readyRows.map((r) => r.id);
  if (zoneId) {
    const zoneStores = await db
      .select({ id: stores.id })
      .from(stores)
      .where(eq(stores.zoneId, zoneId));
    const storeIdSet = new Set(zoneStores.map((s) => s.id));
    targetIds = readyRows.filter((r) => r.storeId && storeIdSet.has(r.storeId)).map((r) => r.id);
  }

  const dispatched = [];
  for (const oid of targetIds) {
    const created = await dispatchOrderToNextDriver(oid);
    if (created) dispatched.push(created);
  }
  return dispatched;
}

async function notifyDriverOffer(
  driverUserId: number,
  driverId: number,
  orderId: number,
  orderNumber: string,
  storeNameAr: string,
  storeNameEn: string,
  assignmentId: number,
  distanceKm: number,
  directAssigned: boolean,
) {
  const eventType = directAssigned ? 'DRIVER_DIRECT_ASSIGNED' : 'DRIVER_OFFER_CREATED';
  await dispatchDomainNotification({
    eventType,
    recipients: [{ userId: driverUserId, roleCode: 'DRIVER' }],
    titleAr: directAssigned ? 'تم إسناد مهمة توصيل إليك مباشرة' : 'عرض مهمة توصيل جديدة',
    titleEn: directAssigned ? 'Direct Delivery Assignment' : 'New Delivery Task Offer',
    bodyAr: directAssigned
      ? `أسندت لك الإدارة الطلب ${orderNumber} من ${storeNameAr}`
      : `الطلب ${orderNumber} جاهز للاستلام من ${storeNameAr} (${distanceKm.toFixed(1)} كم)`,
    bodyEn: directAssigned
      ? `Operations assigned order ${orderNumber} (${storeNameEn}) to you`
      : `Order ${orderNumber} is ready at ${storeNameEn} (${distanceKm.toFixed(1)} km)`,
    entityType: 'ORDER',
    entityId: orderId,
    targetRoute: `/orders/${orderId}`,
    idempotencyKey: `${eventType}:${assignmentId}`,
    actorRole: directAssigned ? 'ADMIN' : 'SYSTEM',
    metadataJson: { assignmentId, driverId, orderNumber, distanceKm },
  });

  wsHub.broadcast(
    directAssigned ? 'order:status_changed' : 'driver:offer_created',
    {
      assignmentId,
      orderId,
      orderNumber,
      driverId,
      distanceKm,
      ...(directAssigned ? { status: 'COURIER_ASSIGNED' } : {}),
    },
    { driverId, userIds: [driverUserId] },
  );
}

export async function getDriverLatestOffers(driverId: number) {
  await expireStaleOffersForOrder();
  const now = new Date();
  const rows = await db
    .select({ assignment: driverAssignments })
    .from(driverAssignments)
    .innerJoin(orders, eq(driverAssignments.orderId, orders.id))
    .where(
      and(
        eq(driverAssignments.driverId, driverId),
        eq(driverAssignments.status, 'OFFERED'),
        gt(driverAssignments.expiresAt, now),
        eq(orders.status, 'READY_FOR_PICKUP'),
        isNull(orders.driverId),
      ),
    )
    .orderBy(desc(driverAssignments.createdAt));

  return rows.map((r) => r.assignment);
}

export async function getDispatchOverview(focusOrderId?: number) {
  await expireStaleOffersForOrder();
  const config = await getDispatchConfig();
  const now = new Date();

  const [allOrders, allStores, allDrivers, allUsers, activeCountsRaw, recentAssignments, recentLogs] =
    await Promise.all([
      db
        .select()
        .from(orders)
        .where(inArray(orders.status, ['READY_FOR_PICKUP', 'COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY']))
        .orderBy(desc(orders.updatedAt))
        .limit(80),
      db.select().from(stores),
      db.select().from(drivers).orderBy(desc(drivers.isOnline), desc(drivers.id)),
      db.select({ id: users.id, fullName: users.fullName, phone: users.phone, email: users.email, isActive: users.isActive }).from(users),
      db
        .select({
          driverId: orders.driverId,
          cnt: sql<number>`count(*)::int`,
        })
        .from(orders)
        .where(inArray(orders.status, ['COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY']))
        .groupBy(orders.driverId),
      db.select().from(driverAssignments).orderBy(desc(driverAssignments.createdAt)).limit(100),
      db
        .select()
        .from(auditLogs)
        .where(
          inArray(auditLogs.action, [
            'AUTO_DISPATCH_OFFERED',
            'MANUAL_DISPATCH_OFFERED',
            'MANUAL_DISPATCH_ASSIGNED',
            'DISPATCH_NO_ELIGIBLE_DRIVER',
            'DISPATCH_AWAITING_MANUAL',
            'DISPATCH_MODE_CHANGED',
            'OFFER_REJECTED',
            'ORDER_DISPATCH_REASSIGNED',
          ]),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(35),
    ]);

  const storeMap = new Map(allStores.map((s) => [s.id, s]));
  const userMap = new Map(allUsers.map((u) => [u.id, u]));
  const countMap = new Map<number, number>();
  for (const row of activeCountsRaw) {
    if (row.driverId) countMap.set(row.driverId, row.cnt);
  }

  const activeOffers = recentAssignments.filter(
    (a) => a.status === 'OFFERED' && a.expiresAt.getTime() > now.getTime(),
  );
  const activeOfferByOrder = new Map(activeOffers.map((a) => [a.orderId, a]));

  const enrichOrder = (o: (typeof allOrders)[number]) => {
    const st = o.storeId ? storeMap.get(o.storeId) : null;
    const drv = o.driverId ? allDrivers.find((d) => d.id === o.driverId) : null;
    const drvUser = drv ? userMap.get(drv.userId) : null;
    const offer = activeOfferByOrder.get(o.id) ?? null;
    const offerDriver = offer ? allDrivers.find((d) => d.id === offer.driverId) : null;
    const offerDriverUser = offerDriver ? userMap.get(offerDriver.userId) : null;
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      storeId: o.storeId,
      storeNameAr: st?.nameAr ?? '—',
      storeNameEn: st?.nameEn ?? '—',
      storeLat: st?.lat ?? null,
      storeLng: st?.lng ?? null,
      zoneId: st?.zoneId ?? null,
      totalAmount: o.totalAmount,
      currencyCode: o.currencyCode,
      paymentMethod: o.paymentMethod,
      deliveryAddressText: o.deliveryAddressText,
      driverId: o.driverId,
      driverName: drvUser?.fullName ?? null,
      driverPhone: drvUser?.phone ?? null,
      activeOffer: offer
        ? (() => {
            const slowCheck = shouldWarnSlowDriverOffer(offer.createdAt, offer.expiresAt, now);
            return {
              id: offer.id,
              driverId: offer.driverId,
              driverName: offerDriverUser?.fullName ?? `#${offer.driverId}`,
              distanceKm: offer.distanceKm,
              createdAt: offer.createdAt,
              expiresAt: offer.expiresAt,
              elapsedSec: slowCheck.elapsedSec,
              remainingSec: slowCheck.remainingSec,
              isSlow: slowCheck.shouldWarn,
            };
          })()
        : null,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
    };
  };

  const waiting = allOrders
    .filter((o) => o.status === 'READY_FOR_PICKUP' && o.driverId === null && !activeOfferByOrder.has(o.id))
    .map(enrichOrder);

  const offered = allOrders
    .filter((o) => o.status === 'READY_FOR_PICKUP' && o.driverId === null && activeOfferByOrder.has(o.id))
    .map(enrichOrder);

  const accepted = allOrders
    .filter((o) => o.status !== 'READY_FOR_PICKUP')
    .map(enrichOrder);

  const declinedOrExpired = recentAssignments
    .filter((a) => a.status === 'REJECTED' || a.status === 'EXPIRED' || a.status === 'CANCELLED')
    .slice(0, 25)
    .map((a) => {
      const drv = allDrivers.find((d) => d.id === a.driverId);
      const drvUser = drv ? userMap.get(drv.userId) : null;
      return {
        id: a.id,
        orderId: a.orderId,
        driverId: a.driverId,
        driverName: drvUser?.fullName ?? `#${a.driverId}`,
        status: a.status,
        distanceKm: a.distanceKm,
        expiresAt: a.expiresAt,
        respondedAt: a.respondedAt,
        createdAt: a.createdAt,
      };
    });

  const focusOrder =
    (focusOrderId ? allOrders.find((o) => o.id === focusOrderId) : null) ??
    allOrders.find((o) => o.status === 'READY_FOR_PICKUP' && o.driverId === null) ??
    null;
  const focusStore = focusOrder?.storeId ? storeMap.get(focusOrder.storeId) : null;
  const focusEvaluated =
    focusStore
      ? evaluateDispatchCandidates(
          {
            id: focusStore.id,
            zoneId: focusStore.zoneId,
            location: { lat: focusStore.lat, lng: focusStore.lng },
            deliveryRadiusKm: focusStore.deliveryRadiusKm,
          },
          allDrivers.map((d) => ({
            id: d.id,
            isOnline: d.isOnline,
            verificationStatus: d.verificationStatus,
            zoneId: d.zoneId,
            currentLat: d.currentLat,
            currentLng: d.currentLng,
            lastLocationAt: d.lastLocationAt,
            vehicleType: d.vehicleType,
            activeOrderCount: countMap.get(d.id) ?? 0,
            ratingAvg: d.ratingAvg,
          })),
          recentAssignments
            .filter(
              (a) =>
                a.orderId === focusOrder?.id &&
                (a.status === 'REJECTED' || a.status === 'EXPIRED' || a.status === 'CANCELLED'),
            )
            .map((a) => a.driverId),
          {
            offerTimeoutSeconds: config.driverOfferTimeoutSec,
            maxLocationAgeMinutes: config.maxLocationAgeMins,
            requireLocationTimestamp: true,
            now,
          },
        )
      : null;

  const evalMap = new Map(
    [...(focusEvaluated?.eligible ?? []), ...(focusEvaluated?.excluded ?? [])].map((e) => [e.driverId, e]),
  );

  const driversPool = allDrivers.map((d) => {
    const u = userMap.get(d.userId);
    const age = computeLocationAgeMinutes(d.lastLocationAt, now);
    const ev = evalMap.get(d.id);
    const dist =
      ev?.distanceKm ??
      (focusStore && d.currentLat != null && d.currentLng != null
        ? calculateDistanceKm({ lat: focusStore.lat, lng: focusStore.lng }, { lat: d.currentLat, lng: d.currentLng })
        : null);
    const eta = ev?.etaMinutes ?? (dist != null ? estimatePickupEtaMinutes(dist, d.vehicleType) : null);

    return {
      id: d.id,
      userId: d.userId,
      fullName: u?.fullName ?? `#${d.id}`,
      phone: u?.phone ?? '',
      isActive: u?.isActive ?? true,
      vehicleType: d.vehicleType,
      zoneId: d.zoneId,
      verificationStatus: d.verificationStatus,
      isOnline: d.isOnline,
      currentLat: d.currentLat,
      currentLng: d.currentLng,
      lastLocationAt: d.lastLocationAt,
      locationAgeMinutes: age,
      gpsFresh: age !== null && age <= config.maxLocationAgeMins,
      activeOrderCount: countMap.get(d.id) ?? 0,
      totalDeliveries: d.totalDeliveries,
      ratingAvg: d.ratingAvg,
      focusEvaluation: ev
        ? {
            eligible: ev.eligible,
            reasonCode: ev.reasonCode,
            distanceKm: dist,
            etaMinutes: eta,
          }
        : dist != null
          ? { eligible: d.isOnline && d.verificationStatus === 'APPROVED', reasonCode: null, distanceKm: dist, etaMinutes: eta }
          : null,
    };
  });

  return {
    config,
    focusOrderId: focusOrder?.id ?? null,
    queues: {
      waiting,
      offered,
      accepted,
      declinedOrExpired,
    },
    driversPool,
    recentLogs: recentLogs.map((l) => ({
      id: l.id,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      metadataJson: l.metadataJson,
      createdAt: l.createdAt,
    })),
  };
}

const ACTIVE_DELAY_MONITOR_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'COURIER_ASSIGNED',
  'PICKED_UP',
  'ON_THE_WAY',
];

export async function sweepOrderDelayAlarms(): Promise<{ alarmedOrderIds: number[] }> {
  const now = new Date();
  const activeOrders = await db
    .select()
    .from(orders)
    .where(inArray(orders.status, ACTIVE_DELAY_MONITOR_STATUSES))
    .orderBy(desc(orders.createdAt))
    .limit(120);

  if (activeOrders.length === 0) {
    return { alarmedOrderIds: [] };
  }

  const storeIds = [...new Set(activeOrders.map((o) => o.storeId).filter((id): id is number => Boolean(id)))];
  const custIds = [...new Set(activeOrders.map((o) => o.customerId))];
  const drvIds = [...new Set(activeOrders.map((o) => o.driverId).filter((id): id is number => Boolean(id)))];

  const [storeRows, custRows, drvRows, adminRoles] = await Promise.all([
    storeIds.length ? db.select().from(stores).where(inArray(stores.id, storeIds)) : Promise.resolve([]),
    custIds.length ? db.select().from(customers).where(inArray(customers.id, custIds)) : Promise.resolve([]),
    drvIds.length ? db.select().from(drivers).where(inArray(drivers.id, drvIds)) : Promise.resolve([]),
    db.select({ id: roles.id }).from(roles).where(inArray(roles.code, ['ADMIN', 'SUPER_ADMIN'])),
  ]);

  const adminRoleIds = adminRoles.map((r) => r.id);
  const adminUsers = adminRoleIds.length
    ? await db
        .select({ id: users.id })
        .from(users)
        .where(and(inArray(users.roleId, adminRoleIds), eq(users.isActive, true)))
    : [];

  const storeMap = new Map(storeRows.map((s) => [s.id, s]));
  const custMap = new Map(custRows.map((c) => [c.id, c]));
  const drvMap = new Map(drvRows.map((d) => [d.id, d]));
  const alarmedOrderIds: number[] = [];

  for (const order of activeOrders) {
    const store = order.storeId ? storeMap.get(order.storeId) : undefined;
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
      now,
    });

    if (!guarantee.isLate || guarantee.lateMinutes < 5) continue;
    const lastSent = lastDelayAlarmAt.get(order.id) ?? 0;
    if (now.getTime() - lastSent < 15 * 60_000) continue;
    lastDelayAlarmAt.set(order.id, now.getTime());
    alarmedOrderIds.push(order.id);

    const cust = custMap.get(order.customerId);
    const drv = order.driverId ? drvMap.get(order.driverId) : undefined;
    const targetUserIds = [
      ...(cust?.userId ? [cust.userId] : []),
      ...(drv?.userId ? [drv.userId] : []),
      ...adminUsers.map((a) => a.id),
    ];

    const titleAr = `إنذار تأخر الطلب #${order.orderNumber} (${guarantee.lateMinutes}د)`;
    const titleEn = `Order Delay Alarm #${order.orderNumber} (+${guarantee.lateMinutes}m)`;
    const bodyAr = `تجاوز الطلب وقت ضمان الوصول المقدر بـ ${guarantee.lateMinutes} دقيقة — قد يُعزى للزحام أو ضغط التحضير.`;
    const bodyEn = `Order exceeded promised delivery window by ${guarantee.lateMinutes} mins due to prep or traffic delay.`;

    if (targetUserIds.length > 0) {
      const uniq = [...new Set(targetUserIds)];
      await db.insert(notifications).values(
        uniq.map((uid) => ({
          userId: uid,
          titleAr,
          titleEn,
          bodyAr,
          bodyEn,
          type: 'DELAY_ALARM',
        })),
      );
      void dispatchFcmPushToUsers({
        userIds: uniq,
        title: titleAr,
        body: bodyAr,
        data: { orderId: order.id, kind: 'DELAY_ALARM' },
      }).catch(() => {});
    }

    wsHub.broadcast(
      'order:delay_alarm',
      {
        orderId: order.id,
        orderNumber: order.orderNumber,
        lateMinutes: guarantee.lateMinutes,
        promisedMinutes: guarantee.promisedMinutes,
        status: order.status,
        storeNameAr: store?.nameAr ?? '',
        storeNameEn: store?.nameEn ?? '',
        titleAr,
        titleEn,
        bodyAr,
        bodyEn,
      },
      {
        userIds: [...new Set(targetUserIds)],
        storeId: order.storeId,
        driverId: order.driverId,
      },
    );
  }

  return { alarmedOrderIds };
}

