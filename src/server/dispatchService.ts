import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  driverAssignments,
  drivers,
  notifications,
  orders,
  platformSettings,
  stores,
  users,
} from '../db/schema.ts';
import { selectBestDriverForOrder } from '../core/dispatchEngine.ts';
import { dispatchFcmPushToUsers } from './externalProviders.ts';
import { wsHub } from './wsHub.ts';

export async function expireStaleOffersForOrder(orderId?: number): Promise<void> {
  const now = new Date();
  const condition = orderId
    ? and(eq(driverAssignments.orderId, orderId), eq(driverAssignments.status, 'OFFERED'), lt(driverAssignments.expiresAt, now))
    : and(eq(driverAssignments.status, 'OFFERED'), lt(driverAssignments.expiresAt, now));

  const expired = await db
    .update(driverAssignments)
    .set({ status: 'EXPIRED', respondedAt: now })
    .where(condition)
    .returning();

  for (const offer of expired) {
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
}

export async function dispatchOrderToNextDriver(orderId: number, explicitDriverId?: number) {
  await expireStaleOffersForOrder(orderId);

  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order || !order.storeId) return null;
  if (order.status !== 'READY_FOR_PICKUP' && order.status !== 'COURIER_ASSIGNED') return null;
  if (order.driverId !== null && (!explicitDriverId || explicitDriverId === order.driverId)) {
    return null;
  }

  const [store] = await db.select().from(stores).where(eq(stores.id, order.storeId)).limit(1);
  if (!store) return null;

  const [settingRow] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'delivery_defaults'))
    .limit(1);
  const timeoutSec = Number((settingRow?.valueJson as { driverOfferTimeoutSec?: number } | undefined)?.driverOfferTimeoutSec ?? 90);

  if (explicitDriverId) {
    await db
      .update(driverAssignments)
      .set({ status: 'CANCELLED', respondedAt: new Date() })
      .where(and(eq(driverAssignments.orderId, orderId), eq(driverAssignments.status, 'OFFERED')));
  }

  const existingAssignments = await db
    .select()
    .from(driverAssignments)
    .where(eq(driverAssignments.orderId, orderId));

  const activeOffer = existingAssignments.find(
    (a) => a.status === 'OFFERED' && a.expiresAt.getTime() > Date.now(),
  );
  if (activeOffer && !explicitDriverId) {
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

  let candidateDrivers = await db.select().from(drivers);
  if (explicitDriverId) {
    candidateDrivers = candidateDrivers.filter((d) => d.id === explicitDriverId);
    const chosen = candidateDrivers[0];
    if (!chosen || chosen.verificationStatus !== 'APPROVED') {
      return null;
    }
    const offerExpires = new Date(Date.now() + timeoutSec * 1000);
    const [created] = await db
      .insert(driverAssignments)
      .values({
        orderId,
        driverId: chosen.id,
        status: 'OFFERED',
        distanceKm: 0,
        expiresAt: offerExpires,
      })
      .returning();

    await notifyDriverOffer(chosen.userId, chosen.id, order.id, order.orderNumber, store.nameAr, store.nameEn, created.id);
    return created;
  }

  const best = selectBestDriverForOrder(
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
      activeOrderCount: countMap.get(d.id) ?? 0,
    })),
    excludedDriverIds,
    timeoutSec,
  );

  if (!best) return null;

  const chosenDriver = candidateDrivers.find((d) => d.id === best.driverId);
  if (!chosenDriver) return null;

  const [created] = await db
    .insert(driverAssignments)
    .values({
      orderId,
      driverId: best.driverId,
      status: 'OFFERED',
      distanceKm: best.distanceKm,
      expiresAt: best.expiresAt,
    })
    .returning();

  await notifyDriverOffer(
    chosenDriver.userId,
    chosenDriver.id,
    order.id,
    order.orderNumber,
    store.nameAr,
    store.nameEn,
    created.id,
  );

  return created;
}

async function notifyDriverOffer(
  driverUserId: number,
  driverId: number,
  orderId: number,
  orderNumber: string,
  storeNameAr: string,
  storeNameEn: string,
  assignmentId: number,
) {
  const [driverUser] = await db.select().from(users).where(eq(users.id, driverUserId)).limit(1);
  if (driverUser) {
    await db.insert(notifications).values({
      userId: driverUser.id,
      titleAr: 'عرض مهمة توصيل جديدة',
      titleEn: 'New Delivery Task Offer',
      bodyAr: `الطلب ${orderNumber} جاهز للاستلام من ${storeNameAr}`,
      bodyEn: `Order ${orderNumber} is ready for pickup from ${storeNameEn}`,
      type: 'DISPATCH',
    });
  }

  wsHub.broadcast(
    'driver:offer_created',
    {
      assignmentId,
      orderId,
      orderNumber,
      driverId,
    },
    { driverId, userIds: [driverUserId] },
  );

  void dispatchFcmPushToUsers({
    userIds: [driverUserId],
    title: 'عرض مهمة توصيل جديدة — وِصَال',
    body: `الطلب ${orderNumber} جاهز للاستلام من ${storeNameAr}`,
    data: { type: 'DISPATCH', orderId, assignmentId },
  }).catch(() => {});
}

export async function getDriverLatestOffers(driverId: number) {
  await expireStaleOffersForOrder();
  return db
    .select()
    .from(driverAssignments)
    .where(and(eq(driverAssignments.driverId, driverId), eq(driverAssignments.status, 'OFFERED')))
    .orderBy(desc(driverAssignments.createdAt));
}
