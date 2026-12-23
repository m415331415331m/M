import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_RULES,
  evaluateOrderEtaAndDelay,
  isRecipientRoleAuthorized,
  normalizeRoleCode,
  sanitizeLockScreenPushText,
  shouldDeliverInAppOrPush,
  shouldTriggerDelayAlertWithEscalation,
  type NotificationEventType,
} from './notificationRules.ts';

test('NOTIFICATION_RULES covers all required WESAL event domains cleanly', () => {
  const keys = Object.keys(NOTIFICATION_RULES) as NotificationEventType[];
  assert.ok(keys.length >= 35, `Expected comprehensive ruleset (>=35), got ${keys.length}`);
  for (const key of keys) {
    const rule = NOTIFICATION_RULES[key];
    assert.equal(rule.eventType, key);
    assert.ok(rule.allowedRoles.length > 0, `Rule ${key} must authorize at least 1 role`);
  }
});

test('Role authorization enforces strict isolation across customer, merchant, driver, and admin events', () => {
  assert.equal(isRecipientRoleAuthorized('ORDER_CREATED', 'MERCHANT'), true);
  assert.equal(isRecipientRoleAuthorized('ORDER_CREATED', 'ADMIN'), true);
  assert.equal(isRecipientRoleAuthorized('ORDER_CREATED', 'CUSTOMER'), false);
  assert.equal(isRecipientRoleAuthorized('ORDER_CREATED', 'DRIVER'), false);

  assert.equal(isRecipientRoleAuthorized('DRIVER_OFFER_CREATED', 'DRIVER'), true);
  assert.equal(isRecipientRoleAuthorized('DRIVER_OFFER_CREATED', 'COURIER'), true);
  assert.equal(isRecipientRoleAuthorized('DRIVER_OFFER_CREATED', 'CUSTOMER'), false);
  assert.equal(isRecipientRoleAuthorized('DRIVER_OFFER_CREATED', 'MERCHANT'), false);

  assert.equal(isRecipientRoleAuthorized('DISPATCH_FAILED_ALERT', 'SUPER_ADMIN'), true);
  assert.equal(isRecipientRoleAuthorized('DISPATCH_FAILED_ALERT', 'CUSTOMER'), false);
  assert.equal(normalizeRoleCode('courier'), 'DRIVER');
});

test('User preferences allow opting out of optional categories while mandatory security & critical order alerts bypass opt-out', () => {
  const optedOutAll = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ordersEnabled: false,
    delaysEnabled: false,
    chatEnabled: false,
    promotionsEnabled: false,
    walletEnabled: false,
    supportEnabled: false,
    systemAlertsEnabled: false,
    pushEnabled: false,
  };

  // Optional category respects opt-out
  const promoRes = shouldDeliverInAppOrPush('PROMO_OFFER_ANNOUNCED', optedOutAll, 'IN_APP');
  assert.equal(promoRes.allowed, false);
  assert.equal(promoRes.reason, 'OPTED_OUT_CATEGORY');

  const chatRes = shouldDeliverInAppOrPush('CHAT_ORDER_MESSAGE', optedOutAll, 'IN_APP');
  assert.equal(chatRes.allowed, false);
  assert.equal(chatRes.reason, 'OPTED_OUT_CATEGORY');

  // Channel push respects pushEnabled=false on non-mandatory alerts
  const orderPrepPush = shouldDeliverInAppOrPush('ORDER_PREPARING', { ...DEFAULT_NOTIFICATION_PREFERENCES, pushEnabled: false }, 'PUSH');
  assert.equal(orderPrepPush.allowed, false);
  assert.equal(orderPrepPush.reason, 'OPTED_OUT_PUSH');

  // Mandatory security & order alerts bypass opt-out
  const secRes = shouldDeliverInAppOrPush('SECURITY_LOGIN_ALERT', optedOutAll, 'PUSH');
  assert.equal(secRes.allowed, true);
  assert.equal(secRes.reason, 'MANDATORY_BYPASS');

  const orderCreatedRes = shouldDeliverInAppOrPush('ORDER_CREATED', optedOutAll, 'IN_APP');
  assert.equal(orderCreatedRes.allowed, true);
  assert.equal(orderCreatedRes.reason, 'MANDATORY_BYPASS');
});

test('Lock-screen PII redaction strips phone numbers and emails', () => {
  const clean = sanitizeLockScreenPushText(
    'عميل احمد (+967 771 234 567) بريد client.test@wesal.ye بانتظارك عند البوابة',
  );
  assert.doesNotMatch(clean, /771\s*234\s*567/);
  assert.doesNotMatch(clean, /client\.test@wesal\.ye/);
  assert.ok(clean.includes('[***]'));
});

test('Smart ETA evaluation detects KITCHEN_PREP delay when prep exceeds budget by >5m', () => {
  const now = new Date('2026-06-01T12:35:00Z');
  const createdAt = new Date('2026-06-01T12:00:00Z'); // 35 mins elapsed, prep budget 20m -> prep exceeded by 15m
  const result = evaluateOrderEtaAndDelay({
    orderId: 101,
    status: 'PREPARING',
    createdAt,
    updatedAt: createdAt,
    prepMinutes: 20,
    storeLocation: { lat: 15.3694, lng: 44.191 },
    dropoffLocation: { lat: 15.3794, lng: 44.201 },
    now,
  });

  assert.equal(result.delayCause, 'KITCHEN_PREP');
  assert.ok(result.delayMinutes >= 5);
  assert.ok(['WARN_5M', 'ALERT_10M', 'CRITICAL_20M'].includes(result.escalationLevel));
});

test('Smart ETA evaluation detects NO_DRIVER_WAITING and marks ETA uncertain', () => {
  const now = new Date('2026-06-01T12:32:00Z');
  const createdAt = new Date('2026-06-01T12:00:00Z');
  const result = evaluateOrderEtaAndDelay({
    orderId: 102,
    status: 'READY_FOR_PICKUP',
    createdAt,
    updatedAt: createdAt,
    prepMinutes: 15,
    storeLocation: { lat: 15.3694, lng: 44.191 },
    dropoffLocation: { lat: 15.3794, lng: 44.201 },
    hasEligibleNearbyDrivers: false,
    now,
  });

  assert.equal(result.delayCause, 'NO_DRIVER_WAITING');
  assert.equal(result.etaUncertain, true);
  assert.equal(result.escalationLevel, 'ALERT_10M');
});

test('Smart ETA evaluation flags stale driver GPS as GPS_STALE with etaUncertain=true', () => {
  const now = new Date('2026-06-01T12:40:00Z');
  const createdAt = new Date('2026-06-01T12:00:00Z');
  const staleGps = new Date('2026-06-01T12:05:00Z'); // 35 minutes old > 15m limit
  const result = evaluateOrderEtaAndDelay({
    orderId: 103,
    status: 'ON_THE_WAY',
    createdAt,
    updatedAt: createdAt,
    prepMinutes: 15,
    storeLocation: { lat: 15.3694, lng: 44.191 },
    dropoffLocation: { lat: 15.3794, lng: 44.201 },
    driverLocation: { lat: 15.375, lng: 44.196 },
    driverLastLocationAt: staleGps,
    maxLocationAgeMinutes: 15,
    now,
  });

  assert.equal(result.gpsFresh, false);
  assert.equal(result.delayCause, 'GPS_STALE');
  assert.equal(result.etaUncertain, true);
});

test('Smart ETA evaluation detects DRIVER_ROUTE congestion when GPS is fresh and SLA exceeded', () => {
  const now = new Date('2026-06-01T13:05:00Z'); // 65m elapsed
  const createdAt = new Date('2026-06-01T12:00:00Z');
  const freshGps = new Date('2026-06-01T13:04:00Z'); // 1m old
  const result = evaluateOrderEtaAndDelay({
    orderId: 104,
    status: 'ON_THE_WAY',
    createdAt,
    updatedAt: createdAt,
    prepMinutes: 15,
    storeLocation: { lat: 15.3694, lng: 44.191 },
    dropoffLocation: { lat: 15.3994, lng: 44.221 },
    driverLocation: { lat: 15.382, lng: 44.205 },
    driverLastLocationAt: freshGps,
    now,
  });

  assert.equal(result.gpsFresh, true);
  assert.equal(result.delayCause, 'DRIVER_ROUTE');
  assert.equal(result.escalationLevel, 'CRITICAL_20M');
});

test('Delay alert cooldown suppresses duplicates at same level and allows escalation tiers', () => {
  const t0 = 1_700_000_000_000;
  assert.equal(shouldTriggerDelayAlertWithEscalation(undefined, 'NONE', 900_000, t0), false);
  assert.equal(shouldTriggerDelayAlertWithEscalation(undefined, 'WARN_5M', 900_000, t0), true);

  const prev = { sentAtMs: t0, level: 'WARN_5M' as const };
  // Same level within 5 minutes -> suppressed
  assert.equal(shouldTriggerDelayAlertWithEscalation(prev, 'WARN_5M', 900_000, t0 + 300_000), false);
  // Escalated level ALERT_10M within cooldown -> allowed immediately
  assert.equal(shouldTriggerDelayAlertWithEscalation(prev, 'ALERT_10M', 900_000, t0 + 300_000), true);
  // Same level after cooldown expires -> allowed
  assert.equal(shouldTriggerDelayAlertWithEscalation(prev, 'WARN_5M', 900_000, t0 + 950_000), true);
});
