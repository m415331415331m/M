import { and, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  customers,
  drivers,
  merchants,
  notificationOutbox,
  notificationPreferences,
  notifications,
  orders,
  pushTokens,
  roles,
  stores,
  storeStaff,
  users,
} from '../db/schema.ts';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_RULES,
  evaluateOrderEtaAndDelay,
  isRecipientRoleAuthorized,
  normalizeRoleCode,
  sanitizeLockScreenPushText,
  shouldDeliverInAppOrPush,
  shouldTriggerDelayAlertWithEscalation,
  type DelayEscalationLevel,
  type NotificationEventType,
  type NotificationPreferenceSettings,
  type NotificationRoleCode,
} from '../core/notificationRules.ts';
import { calculateDistanceKm } from '../core/geo.ts';
import {
  dispatchFcmPushDetailed,
  isApnsConfigured,
  isFcmConfigured,
  isWebPushConfigured,
} from './externalProviders.ts';
import { wsHub } from './wsHub.ts';

let ensureSchemaPromise: Promise<void> | null = null;
const delayEscalationState = new Map<number, { sentAtMs: number; level: DelayEscalationLevel }>();
const systemAlertCooldownByRoute = new Map<string, number>();

export async function ensureNotificationSchema(): Promise<void> {
  if (!ensureSchemaPromise) {
    ensureSchemaPromise = runNotificationSchemaDdl().catch((err) => {
      ensureSchemaPromise = null;
      throw err;
    });
  }
  return ensureSchemaPromise;
}

async function runNotificationSchemaDdl(): Promise<void> {
  const existing = await db.execute(sql.raw(`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'notifications' AND column_name = 'category')
        OR (table_name = 'push_tokens' AND column_name = 'token_type')
        OR (table_name = 'notification_preferences' AND column_name = 'orders_enabled')
        OR (table_name = 'notification_outbox' AND column_name = 'idempotency_key')
      );
  `));
  const rows = ((existing as unknown as { rows?: Array<{ table_name: string; column_name: string }> }).rows) ?? [];
  const present = new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
  if (
    present.has('notifications.category') &&
    present.has('push_tokens.token_type') &&
    present.has('notification_preferences.orders_enabled') &&
    present.has('notification_outbox.idempotency_key')
  ) {
    return;
  }

  await db.execute(sql.raw(`
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'ORDER';
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS severity text NOT NULL DEFAULT 'INFO';
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS entity_type text DEFAULT 'ORDER';
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS entity_id integer;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_route text DEFAULT '';
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS idempotency_key text DEFAULT '';
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS actor_role text DEFAULT 'SYSTEM';
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_mandatory boolean NOT NULL DEFAULT false;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at timestamp;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS metadata_json jsonb DEFAULT '{}'::jsonb;

    CREATE INDEX IF NOT EXISTS notifications_unread_idx ON notifications (user_id, is_read);
    CREATE INDEX IF NOT EXISTS notifications_idempotency_idx ON notifications (user_id, idempotency_key);

    ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS token_type text NOT NULL DEFAULT 'fcm';
    ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
    ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS last_error text DEFAULT '';
    ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS last_used_at timestamp;

    CREATE TABLE IF NOT EXISTS notification_preferences (
      id serial PRIMARY KEY,
      user_id integer NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      orders_enabled boolean NOT NULL DEFAULT true,
      delays_enabled boolean NOT NULL DEFAULT true,
      chat_enabled boolean NOT NULL DEFAULT true,
      promotions_enabled boolean NOT NULL DEFAULT true,
      wallet_enabled boolean NOT NULL DEFAULT true,
      support_enabled boolean NOT NULL DEFAULT true,
      system_alerts_enabled boolean NOT NULL DEFAULT true,
      sound_enabled boolean NOT NULL DEFAULT true,
      push_enabled boolean NOT NULL DEFAULT true,
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS notification_outbox (
      id serial PRIMARY KEY,
      notification_id integer REFERENCES notifications(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_code text NOT NULL DEFAULT 'CUSTOMER',
      channel text NOT NULL,
      event_type text NOT NULL,
      idempotency_key text NOT NULL,
      payload_json jsonb DEFAULT '{}'::jsonb,
      status text NOT NULL DEFAULT 'PENDING',
      attempts integer NOT NULL DEFAULT 0,
      max_attempts integer NOT NULL DEFAULT 3,
      next_retry_at timestamp,
      last_error text DEFAULT '',
      sent_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS notif_outbox_unique_idx ON notification_outbox (user_id, channel, idempotency_key);
    CREATE INDEX IF NOT EXISTS notif_outbox_status_idx ON notification_outbox (status, next_retry_at);
  `));
}

export async function getUserNotificationPreferences(userId: number): Promise<NotificationPreferenceSettings> {
  await ensureNotificationSchema();
  const [row] = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .limit(1);

  if (!row) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  return {
    ordersEnabled: row.ordersEnabled,
    delaysEnabled: row.delaysEnabled,
    chatEnabled: row.chatEnabled,
    promotionsEnabled: row.promotionsEnabled,
    walletEnabled: row.walletEnabled,
    supportEnabled: row.supportEnabled,
    systemAlertsEnabled: row.systemAlertsEnabled,
    soundEnabled: row.soundEnabled,
    pushEnabled: row.pushEnabled,
  };
}

export async function upsertUserNotificationPreferences(
  userId: number,
  patch: Partial<NotificationPreferenceSettings>,
): Promise<NotificationPreferenceSettings> {
  await ensureNotificationSchema();
  const current = await getUserNotificationPreferences(userId);
  const next: NotificationPreferenceSettings = {
    ordersEnabled: patch.ordersEnabled ?? current.ordersEnabled,
    delaysEnabled: patch.delaysEnabled ?? current.delaysEnabled,
    chatEnabled: patch.chatEnabled ?? current.chatEnabled,
    promotionsEnabled: patch.promotionsEnabled ?? current.promotionsEnabled,
    walletEnabled: patch.walletEnabled ?? current.walletEnabled,
    supportEnabled: patch.supportEnabled ?? current.supportEnabled,
    systemAlertsEnabled: patch.systemAlertsEnabled ?? current.systemAlertsEnabled,
    soundEnabled: patch.soundEnabled ?? current.soundEnabled,
    pushEnabled: patch.pushEnabled ?? current.pushEnabled,
  };

  await db
    .insert(notificationPreferences)
    .values({
      userId,
      ...next,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: {
        ...next,
        updatedAt: new Date(),
      },
    });

  wsHub.sendToUser(userId, 'notification:preferences_updated', { preferences: next });
  return next;
}

export interface NotificationRecipientInput {
  userId: number;
  roleCode?: string;
}

export interface DispatchDomainNotificationInput {
  eventType: NotificationEventType;
  recipients: NotificationRecipientInput[];
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  entityType?: string;
  entityId?: number | null;
  targetRoute?: string;
  idempotencyKey?: string;
  actorRole?: string;
  metadataJson?: Record<string, unknown>;
  skipPush?: boolean;
  skipWs?: boolean;
}

export interface DispatchDomainNotificationResult {
  eventType: NotificationEventType;
  createdIds: number[];
  wsDeliveredCount: number;
  pushSentCount: number;
  pushBlockedNoProviderCount: number;
  pushRetryScheduledCount: number;
  skippedRoleCount: number;
  skippedOptOutCount: number;
  deduplicatedCount: number;
}

const BACKOFF_SECONDS = [30, 120, 600];

function computeNextRetryDate(attempts: number): Date {
  const idx = Math.max(0, Math.min(BACKOFF_SECONDS.length - 1, attempts - 1));
  return new Date(Date.now() + BACKOFF_SECONDS[idx] * 1000);
}

export async function dispatchDomainNotification(
  input: DispatchDomainNotificationInput,
): Promise<DispatchDomainNotificationResult> {
  await ensureNotificationSchema();
  const rule = NOTIFICATION_RULES[input.eventType];
  const result: DispatchDomainNotificationResult = {
    eventType: input.eventType,
    createdIds: [],
    wsDeliveredCount: 0,
    pushSentCount: 0,
    pushBlockedNoProviderCount: 0,
    pushRetryScheduledCount: 0,
    skippedRoleCount: 0,
    skippedOptOutCount: 0,
    deduplicatedCount: 0,
  };

  if (!rule || input.recipients.length === 0) {
    return result;
  }

  const uniqueRecipientMap = new Map<number, NotificationRecipientInput>();
  for (const r of input.recipients) {
    if (Number.isInteger(r.userId) && r.userId > 0) {
      uniqueRecipientMap.set(r.userId, r);
    }
  }
  const candidateIds = Array.from(uniqueRecipientMap.keys());
  if (candidateIds.length === 0) return result;

  const userRows = await db
    .select({
      userId: users.id,
      isActive: users.isActive,
      roleCode: roles.code,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(inArray(users.id, candidateIds));

  const authorizedRecipients: Array<{ userId: number; roleCode: NotificationRoleCode }> = [];
  for (const row of userRows) {
    if (!row.isActive) continue;
    const roleCode = normalizeRoleCode(row.roleCode);
    if (!isRecipientRoleAuthorized(input.eventType, roleCode)) {
      result.skippedRoleCount += 1;
      continue;
    }
    authorizedRecipients.push({ userId: row.userId, roleCode });
  }

  if (authorizedRecipients.length === 0) {
    return result;
  }

  const authorizedUserIds = authorizedRecipients.map((r) => r.userId);
  const idemKey = (input.idempotencyKey || '').trim().slice(0, 160);

  const alreadySentUserIds = new Set<number>();
  if (idemKey) {
    const existing = await db
      .select({ userId: notifications.userId })
      .from(notifications)
      .where(and(inArray(notifications.userId, authorizedUserIds), eq(notifications.idempotencyKey, idemKey)));
    for (const row of existing) {
      if (row.userId) alreadySentUserIds.add(row.userId);
    }
  }

  const [prefRows, tokenRows] = await Promise.all([
    db.select().from(notificationPreferences).where(inArray(notificationPreferences.userId, authorizedUserIds)),
    db
      .select({ userId: pushTokens.userId, token: pushTokens.token, platform: pushTokens.platform })
      .from(pushTokens)
      .where(and(inArray(pushTokens.userId, authorizedUserIds), eq(pushTokens.isActive, true))),
  ]);

  const prefMap = new Map(prefRows.map((p) => [p.userId, p]));
  const tokensByUser = new Map<number, Array<{ token: string; platform: string }>>();
  for (const tok of tokenRows) {
    const arr = tokensByUser.get(tok.userId) ?? [];
    arr.push({ token: tok.token, platform: tok.platform });
    tokensByUser.set(tok.userId, arr);
  }

  const anyExternalPushProvider = isFcmConfigured() || isApnsConfigured() || isWebPushConfigured();
  const safePushTitle = sanitizeLockScreenPushText(input.titleAr);
  const safePushBody = sanitizeLockScreenPushText(input.bodyAr);

  for (const recipient of authorizedRecipients) {
    if (idemKey && alreadySentUserIds.has(recipient.userId)) {
      result.deduplicatedCount += 1;
      continue;
    }

    const userPref = prefMap.get(recipient.userId) ?? DEFAULT_NOTIFICATION_PREFERENCES;
    const inAppVerdict = shouldDeliverInAppOrPush(input.eventType, userPref, 'IN_APP');
    if (!inAppVerdict.allowed) {
      result.skippedOptOutCount += 1;
      continue;
    }

    const resolvedIdem =
      idemKey || `${input.eventType}:${recipient.userId}:${input.entityType || 'GENERAL'}:${input.entityId ?? 0}:${Date.now()}`;

    const [createdNotif] = await db
      .insert(notifications)
      .values({
        userId: recipient.userId,
        titleAr: input.titleAr,
        titleEn: input.titleEn,
        bodyAr: input.bodyAr,
        bodyEn: input.bodyEn,
        type: input.eventType,
        category: rule.category,
        severity: rule.severity,
        entityType: input.entityType ?? (rule.category === 'ORDER' ? 'ORDER' : rule.category),
        entityId: input.entityId ?? null,
        targetRoute: input.targetRoute ?? '',
        idempotencyKey: idemKey,
        actorRole: input.actorRole ?? 'SYSTEM',
        isMandatory: rule.mandatory,
        isRead: false,
        metadataJson: {
          ...(input.metadataJson ?? {}),
          iconName: rule.iconName,
          preferenceKey: rule.preferenceKey,
          roleCode: recipient.roleCode,
        },
      })
      .returning();

    result.createdIds.push(createdNotif.id);

    if (!input.skipWs) {
      const wsSent = wsHub.sendToUser(recipient.userId, 'notification:created', {
        id: createdNotif.id,
        notification: createdNotif,
        type: createdNotif.type,
        eventType: createdNotif.type,
        category: createdNotif.category,
        severity: createdNotif.severity,
        entityType: createdNotif.entityType,
        entityId: createdNotif.entityId,
        targetRoute: createdNotif.targetRoute,
        soundEnabled: userPref.soundEnabled,
      });
      if (wsSent) result.wsDeliveredCount += 1;
    }

    if (input.skipPush) {
      continue;
    }

    const pushVerdict = shouldDeliverInAppOrPush(input.eventType, userPref, 'PUSH');
    const userTokens = tokensByUser.get(recipient.userId) ?? [];

    if (!pushVerdict.allowed) {
      await db
        .insert(notificationOutbox)
        .values({
          notificationId: createdNotif.id,
          userId: recipient.userId,
          roleCode: recipient.roleCode,
          channel: 'FCM',
          eventType: input.eventType,
          idempotencyKey: `${resolvedIdem}:fcm`,
          payloadJson: { title: safePushTitle, body: safePushBody, entityId: input.entityId ?? null },
          status: 'SKIPPED_OPT_OUT',
          attempts: 0,
          maxAttempts: 3,
          lastError: pushVerdict.reason,
        })
        .onConflictDoNothing();
      continue;
    }

    if (userTokens.length === 0) {
      await db
        .insert(notificationOutbox)
        .values({
          notificationId: createdNotif.id,
          userId: recipient.userId,
          roleCode: recipient.roleCode,
          channel: 'FCM',
          eventType: input.eventType,
          idempotencyKey: `${resolvedIdem}:fcm`,
          payloadJson: { title: safePushTitle, body: safePushBody, entityId: input.entityId ?? null },
          status: anyExternalPushProvider ? 'SKIPPED_OPT_OUT' : 'BLOCKED_NO_PROVIDER',
          attempts: 0,
          maxAttempts: 3,
          lastError: anyExternalPushProvider
            ? 'NO_ACTIVE_DEVICE_TOKEN'
            : 'NO_EXTERNAL_PUSH_PROVIDER_CONFIGURED',
        })
        .onConflictDoNothing();
      if (!anyExternalPushProvider) {
        result.pushBlockedNoProviderCount += 1;
      }
      continue;
    }

    if (!isFcmConfigured()) {
      await db
        .insert(notificationOutbox)
        .values({
          notificationId: createdNotif.id,
          userId: recipient.userId,
          roleCode: recipient.roleCode,
          channel: 'FCM',
          eventType: input.eventType,
          idempotencyKey: `${resolvedIdem}:fcm`,
          payloadJson: {
            title: safePushTitle,
            body: safePushBody,
            entityType: input.entityType ?? '',
            entityId: input.entityId ?? null,
            targetRoute: input.targetRoute ?? '',
          },
          status: 'BLOCKED_NO_PROVIDER',
          attempts: 0,
          maxAttempts: 3,
          lastError: 'FCM_SERVER_KEY_NOT_CONFIGURED',
        })
        .onConflictDoNothing();
      result.pushBlockedNoProviderCount += 1;
      continue;
    }

    const [outboxRow] = await db
      .insert(notificationOutbox)
      .values({
        notificationId: createdNotif.id,
        userId: recipient.userId,
        roleCode: recipient.roleCode,
        channel: 'FCM',
        eventType: input.eventType,
        idempotencyKey: `${resolvedIdem}:fcm`,
        payloadJson: {
          title: safePushTitle,
          body: safePushBody,
          entityType: input.entityType ?? '',
          entityId: input.entityId ?? null,
          targetRoute: input.targetRoute ?? '',
        },
        status: 'PENDING',
        attempts: 0,
        maxAttempts: 3,
      })
      .onConflictDoNothing()
      .returning();

    if (!outboxRow) continue;

    const pushRes = await dispatchFcmPushDetailed({
      userIds: [recipient.userId],
      title: safePushTitle,
      body: safePushBody,
      data: {
        notificationId: createdNotif.id,
        eventType: input.eventType,
        category: rule.category,
        severity: rule.severity,
        entityType: input.entityType ?? '',
        entityId: input.entityId ?? 0,
        targetRoute: input.targetRoute ?? '',
      },
    });

    if (pushRes.sentCount > 0) {
      result.pushSentCount += pushRes.sentCount;
      await db
        .update(notificationOutbox)
        .set({
          status: 'SENT',
          attempts: 1,
          sentAt: new Date(),
          lastError: pushRes.invalidTokens.length > 0 ? `pruned:${pushRes.invalidTokens.length}` : '',
        })
        .where(eq(notificationOutbox.id, outboxRow.id));
      await db
        .update(pushTokens)
        .set({ lastUsedAt: new Date() })
        .where(and(eq(pushTokens.userId, recipient.userId), eq(pushTokens.isActive, true)));
    } else if (pushRes.attemptedCount > 0 && pushRes.invalidTokens.length >= pushRes.attemptedCount) {
      await db
        .update(notificationOutbox)
        .set({
          status: 'FAILED',
          attempts: 1,
          lastError: 'ALL_DEVICE_TOKENS_INVALID_AND_PRUNED',
        })
        .where(eq(notificationOutbox.id, outboxRow.id));
    } else {
      result.pushRetryScheduledCount += 1;
      await db
        .update(notificationOutbox)
        .set({
          status: 'RETRY_SCHEDULED',
          attempts: 1,
          nextRetryAt: computeNextRetryDate(1),
          lastError: pushRes.error || 'TRANSIENT_PUSH_DELIVERY_FAILURE',
        })
        .where(eq(notificationOutbox.id, outboxRow.id));
    }
  }

  return result;
}

export async function processPendingNotificationOutbox(): Promise<{
  processedCount: number;
  sentCount: number;
  requeuedCount: number;
  failedCount: number;
}> {
  await ensureNotificationSchema();
  if (!isFcmConfigured()) {
    return { processedCount: 0, sentCount: 0, requeuedCount: 0, failedCount: 0 };
  }

  const now = new Date();
  const dueRows = await db
    .select()
    .from(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.channel, 'FCM'),
        inArray(notificationOutbox.status, ['PENDING', 'RETRY_SCHEDULED']),
        or(isNull(notificationOutbox.nextRetryAt), lte(notificationOutbox.nextRetryAt, now)),
      ),
    )
    .orderBy(notificationOutbox.createdAt)
    .limit(40);

  let sentCount = 0;
  let requeuedCount = 0;
  let failedCount = 0;

  for (const row of dueRows) {
    const payload = (row.payloadJson || {}) as {
      title?: string;
      body?: string;
      entityType?: string;
      entityId?: number | null;
      targetRoute?: string;
    };
    const nextAttempts = row.attempts + 1;
    const pushRes = await dispatchFcmPushDetailed({
      userIds: [row.userId],
      title: sanitizeLockScreenPushText(payload.title || 'وِصَال | WESAL'),
      body: sanitizeLockScreenPushText(payload.body || ''),
      data: {
        notificationId: row.notificationId ?? 0,
        eventType: row.eventType,
        entityType: payload.entityType || '',
        entityId: payload.entityId ?? 0,
        targetRoute: payload.targetRoute || '',
      },
    });

    if (pushRes.sentCount > 0) {
      sentCount += 1;
      await db
        .update(notificationOutbox)
        .set({ status: 'SENT', attempts: nextAttempts, sentAt: new Date(), lastError: '' })
        .where(eq(notificationOutbox.id, row.id));
    } else if (pushRes.attemptedCount === 0) {
      failedCount += 1;
      await db
        .update(notificationOutbox)
        .set({ status: 'FAILED', attempts: nextAttempts, lastError: 'NO_ACTIVE_DEVICE_TOKEN_LEFT' })
        .where(eq(notificationOutbox.id, row.id));
    } else if (nextAttempts >= row.maxAttempts) {
      failedCount += 1;
      await db
        .update(notificationOutbox)
        .set({
          status: 'FAILED',
          attempts: nextAttempts,
          lastError: pushRes.error || 'MAX_RETRY_ATTEMPTS_EXCEEDED',
        })
        .where(eq(notificationOutbox.id, row.id));
    } else {
      requeuedCount += 1;
      await db
        .update(notificationOutbox)
        .set({
          status: 'RETRY_SCHEDULED',
          attempts: nextAttempts,
          nextRetryAt: computeNextRetryDate(nextAttempts),
          lastError: pushRes.error || 'TRANSIENT_PUSH_DELIVERY_FAILURE',
        })
        .where(eq(notificationOutbox.id, row.id));
    }
  }

  return { processedCount: dueRows.length, sentCount, requeuedCount, failedCount };
}

export async function markNotificationReadSynced(userId: number, notificationId: number): Promise<boolean> {
  await ensureNotificationSchema();
  const [updated] = await db
    .update(notifications)
    .set({ isRead: true, readAt: new Date() })
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
    .returning({ id: notifications.id });

  if (!updated) return false;
  wsHub.sendToUser(userId, 'notification:read', {
    notificationId,
    allRead: false,
  });
  return true;
}

export async function markAllNotificationsReadSynced(userId: number): Promise<number> {
  await ensureNotificationSchema();
  const rows = await db
    .update(notifications)
    .set({ isRead: true, readAt: new Date() })
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)))
    .returning({ id: notifications.id });

  wsHub.sendToUser(userId, 'notification:read', {
    allRead: true,
    updatedIds: rows.map((r) => r.id),
  });
  return rows.length;
}

export async function resolveAdminRecipients(): Promise<NotificationRecipientInput[]> {
  const adminRows = await db
    .select({ userId: users.id, roleCode: roles.code })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(and(inArray(roles.code, ['ADMIN', 'SUPER_ADMIN']), eq(users.isActive, true)));
  return adminRows.map((r) => ({ userId: r.userId, roleCode: r.roleCode }));
}

export async function resolveStoreRecipients(storeId: number | null | undefined): Promise<NotificationRecipientInput[]> {
  if (!storeId) return [];
  const [store] = await db.select({ id: stores.id, merchantId: stores.merchantId }).from(stores).where(eq(stores.id, storeId)).limit(1);
  if (!store) return [];

  const recipients: NotificationRecipientInput[] = [];
  const [merch] = await db
    .select({ ownerUserId: merchants.ownerUserId })
    .from(merchants)
    .where(eq(merchants.id, store.merchantId))
    .limit(1);
  if (merch?.ownerUserId) {
    recipients.push({ userId: merch.ownerUserId, roleCode: 'MERCHANT' });
  }

  const staffRows = await db
    .select({ userId: storeStaff.userId })
    .from(storeStaff)
    .where(and(eq(storeStaff.storeId, storeId), eq(storeStaff.isActive, true)));
  for (const st of staffRows) {
    recipients.push({ userId: st.userId, roleCode: 'MERCHANT_STAFF' });
  }
  return recipients;
}

export async function resolveOrderPartyRecipients(order: {
  customerId: number;
  storeId: number | null;
  driverId: number | null;
}): Promise<{
  customer: NotificationRecipientInput | null;
  driver: NotificationRecipientInput | null;
  merchantStaff: NotificationRecipientInput[];
}> {
  const [custRows, drvRows, merchantStaff] = await Promise.all([
    db.select({ userId: customers.userId }).from(customers).where(eq(customers.id, order.customerId)).limit(1),
    order.driverId
      ? db.select({ userId: drivers.userId }).from(drivers).where(eq(drivers.id, order.driverId)).limit(1)
      : Promise.resolve([]),
    resolveStoreRecipients(order.storeId),
  ]);

  return {
    customer: custRows[0]?.userId ? { userId: custRows[0].userId, roleCode: 'CUSTOMER' } : null,
    driver: drvRows[0]?.userId ? { userId: drvRows[0].userId, roleCode: 'DRIVER' } : null,
    merchantStaff,
  };
}

export async function resolveUserIdFromCustomerOrDriver(opts: {
  customerId?: number | null;
  driverId?: number | null;
}): Promise<NotificationRecipientInput | null> {
  if (opts.customerId) {
    const [c] = await db.select({ userId: customers.userId }).from(customers).where(eq(customers.id, opts.customerId)).limit(1);
    if (c?.userId) return { userId: c.userId, roleCode: 'CUSTOMER' };
  }
  if (opts.driverId) {
    const [d] = await db.select({ userId: drivers.userId }).from(drivers).where(eq(drivers.id, opts.driverId)).limit(1);
    if (d?.userId) return { userId: d.userId, roleCode: 'DRIVER' };
  }
  return null;
}

export async function sweepSmartDelayAlerts(): Promise<{ evaluatedCount: number; alarmedOrderIds: number[] }> {
  await ensureNotificationSchema();
  const activeOrders = await db
    .select({
      order: orders,
      storeLat: stores.lat,
      storeLng: stores.lng,
      storePrepTimeMins: stores.prepTimeMins,
      storeNameAr: stores.nameAr,
      driverLat: drivers.currentLat,
      driverLng: drivers.currentLng,
      driverLastLocationAt: drivers.lastLocationAt,
      driverVehicleType: drivers.vehicleType,
      driverUserId: drivers.userId,
      customerUserId: customers.userId,
    })
    .from(orders)
    .leftJoin(stores, eq(orders.storeId, stores.id))
    .leftJoin(drivers, eq(orders.driverId, drivers.id))
    .leftJoin(customers, eq(orders.customerId, customers.id))
    .where(
      inArray(orders.status, ['PENDING', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY']),
    )
    .limit(80);

  if (activeOrders.length === 0) {
    return { evaluatedCount: 0, alarmedOrderIds: [] };
  }

  const onlineDrivers = await db
    .select({ id: drivers.id, lat: drivers.currentLat, lng: drivers.currentLng, lastLocationAt: drivers.lastLocationAt })
    .from(drivers)
    .where(and(eq(drivers.isOnline, true), eq(drivers.verificationStatus, 'APPROVED')));

  const adminRecipients = await resolveAdminRecipients();
  const now = new Date();
  const alarmedOrderIds: number[] = [];

  for (const row of activeOrders) {
    const o = row.order;
    const storeLoc =
      row.storeLat !== null && row.storeLng !== null ? { lat: row.storeLat, lng: row.storeLng } : { lat: o.deliveryLat, lng: o.deliveryLng };

    const hasNearbyDrivers =
      o.status !== 'READY_FOR_PICKUP'
        ? true
        : onlineDrivers.some(
            (d) =>
              d.lat !== null &&
              d.lng !== null &&
              calculateDistanceKm(storeLoc, { lat: d.lat, lng: d.lng }) <= 12,
          );

    const evalRes = evaluateOrderEtaAndDelay({
      orderId: o.id,
      status: o.status,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      prepMinutes: o.prepMinutes,
      storePrepTimeMins: row.storePrepTimeMins,
      storeLocation: storeLoc,
      dropoffLocation: { lat: o.deliveryLat, lng: o.deliveryLng },
      driverLocation: row.driverLat !== null && row.driverLng !== null ? { lat: row.driverLat, lng: row.driverLng } : null,
      driverLastLocationAt: row.driverLastLocationAt,
      vehicleType: row.driverVehicleType,
      hasEligibleNearbyDrivers: hasNearbyDrivers,
      now,
    });

    if (evalRes.escalationLevel === 'NONE') continue;
    const prevState = delayEscalationState.get(o.id);
    if (!shouldTriggerDelayAlertWithEscalation(prevState, evalRes.escalationLevel, 15 * 60_000, now.getTime())) {
      continue;
    }

    delayEscalationState.set(o.id, { sentAtMs: now.getTime(), level: evalRes.escalationLevel });
    alarmedOrderIds.push(o.id);

    const eventType: NotificationEventType =
      evalRes.escalationLevel === 'CRITICAL_20M'
        ? 'DELAY_SLA_ESCALATION'
        : evalRes.delayCause === 'KITCHEN_PREP'
          ? 'DELAY_KITCHEN_PREP'
          : evalRes.delayCause === 'NO_DRIVER_WAITING'
            ? 'DELAY_NO_DRIVER'
            : 'DELAY_DRIVER_ROUTE';

    const causeAr =
      evalRes.delayCause === 'KITCHEN_PREP'
        ? 'تأخر تحضير المتجر عن الوقت المتوقع'
        : evalRes.delayCause === 'NO_DRIVER_WAITING'
          ? 'بانتظار توفر مندوب توصيل قريب'
          : evalRes.delayCause === 'GPS_STALE'
            ? 'تعذر تحديث موقع المندوب بدقة (تقدير زمني احتياطي)'
            : 'ازدحام في مسار التوصيل';

    const causeEn =
      evalRes.delayCause === 'KITCHEN_PREP'
        ? 'Store preparation exceeded promised time'
        : evalRes.delayCause === 'NO_DRIVER_WAITING'
          ? 'Awaiting nearby available courier'
          : evalRes.delayCause === 'GPS_STALE'
            ? 'Courier GPS telemetry is stale (ETA uncertain)'
            : 'Route delay detected';

    const storeRecipients = await resolveStoreRecipients(o.storeId);
    const recipients: NotificationRecipientInput[] = [...adminRecipients, ...storeRecipients];
    if (row.customerUserId) recipients.push({ userId: row.customerUserId, roleCode: 'CUSTOMER' });
    if (row.driverUserId) recipients.push({ userId: row.driverUserId, roleCode: 'DRIVER' });

    const tierBucket = `${o.id}:${evalRes.escalationLevel}:${Math.floor(now.getTime() / (15 * 60_000))}`;
    await dispatchDomainNotification({
      eventType,
      recipients,
      titleAr: `تنبيه تأخير ذكي #${o.orderNumber} (+${evalRes.delayMinutes} د)`,
      titleEn: `Smart Delay Alert #${o.orderNumber} (+${evalRes.delayMinutes}m)`,
      bodyAr: `${causeAr}. الزمن المتبقي التقديري: ${evalRes.travelEtaMinutes} دقيقة${evalRes.etaUncertain ? ' (تقريبي)' : ''}.`,
      bodyEn: `${causeEn}. Estimated remaining: ${evalRes.travelEtaMinutes}m${evalRes.etaUncertain ? ' (uncertain)' : ''}.`,
      entityType: 'ORDER',
      entityId: o.id,
      targetRoute: `/orders/${o.id}`,
      idempotencyKey: `SMART_DELAY:${tierBucket}`,
      actorRole: 'SYSTEM',
      metadataJson: {
        delayMinutes: evalRes.delayMinutes,
        delayCause: evalRes.delayCause,
        escalationLevel: evalRes.escalationLevel,
        gpsFresh: evalRes.gpsFresh,
        etaUncertain: evalRes.etaUncertain,
        travelEtaMinutes: evalRes.travelEtaMinutes,
      },
    });

    wsHub.broadcast(
      'order:delay_alarm',
      {
        orderId: o.id,
        orderNumber: o.orderNumber,
        delayMinutes: evalRes.delayMinutes,
        delayCause: evalRes.delayCause,
        escalationLevel: evalRes.escalationLevel,
        etaUncertain: evalRes.etaUncertain,
        travelEtaMinutes: evalRes.travelEtaMinutes,
      },
      {
        storeId: o.storeId,
        driverId: o.driverId,
        userIds: row.customerUserId ? [row.customerUserId] : [],
      },
    );
  }

  return { evaluatedCount: activeOrders.length, alarmedOrderIds };
}

export async function notifySystemErrorToAdmins(params: {
  route: string;
  method: string;
  statusCode: number;
  message: string;
}): Promise<void> {
  if (params.statusCode < 500) return;
  const now = Date.now();
  const key = `${params.method}:${params.route}`;
  const last = systemAlertCooldownByRoute.get(key) ?? 0;
  if (now - last < 5 * 60_000) return;
  systemAlertCooldownByRoute.set(key, now);

  const admins = await resolveAdminRecipients();
  if (admins.length === 0) return;

  await dispatchDomainNotification({
    eventType: 'SYSTEM_BROADCAST',
    recipients: admins,
    titleAr: `تنبيه عطل خادم (${params.statusCode})`,
    titleEn: `Server Error Alert (${params.statusCode})`,
    bodyAr: `رصد النظام خطأ في المسار ${params.method} ${params.route}: ${params.message.slice(0, 100)}`,
    bodyEn: `5xx fault on ${params.method} ${params.route}: ${params.message.slice(0, 100)}`,
    entityType: 'SYSTEM',
    targetRoute: '/admin/system-health',
    idempotencyKey: `SYS_5XX:${key}:${Math.floor(now / (5 * 60_000))}`,
    actorRole: 'SYSTEM',
    skipPush: true,
  });
}

export async function getNotificationsHealthStats(): Promise<{
  providers: {
    fcmConfigured: boolean;
    apnsConfigured: boolean;
    webPushConfigured: boolean;
    smtpConfigured: boolean;
    wsConnectedSockets: number;
  };
  outbox: {
    pending: number;
    retryScheduled: number;
    sent: number;
    failed: number;
    blockedNoProvider: number;
    skippedOptOut: number;
  };
  activePushTokens: number;
}> {
  await ensureNotificationSchema();
  const [outboxCounts, activeTokenRows] = await Promise.all([
    db
      .select({
        status: notificationOutbox.status,
        cnt: sql<number>`count(*)::int`,
      })
      .from(notificationOutbox)
      .groupBy(notificationOutbox.status),
    db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(pushTokens)
      .where(eq(pushTokens.isActive, true)),
  ]);

  const byStatus = new Map(outboxCounts.map((r) => [r.status, Number(r.cnt || 0)]));
  return {
    providers: {
      fcmConfigured: isFcmConfigured(),
      apnsConfigured: isApnsConfigured(),
      webPushConfigured: isWebPushConfigured(),
      smtpConfigured: Boolean(process.env['SMTP_HOST']?.trim()),
      wsConnectedSockets: wsHub.getConnectedCount(),
    },
    outbox: {
      pending: byStatus.get('PENDING') ?? 0,
      retryScheduled: byStatus.get('RETRY_SCHEDULED') ?? 0,
      sent: byStatus.get('SENT') ?? 0,
      failed: byStatus.get('FAILED') ?? 0,
      blockedNoProvider: byStatus.get('BLOCKED_NO_PROVIDER') ?? 0,
      skippedOptOut: byStatus.get('SKIPPED_OPT_OUT') ?? 0,
    },
    activePushTokens: Number(activeTokenRows[0]?.cnt ?? 0),
  };
}
