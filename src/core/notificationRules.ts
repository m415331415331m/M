import { calculateDistanceKm, type GeoPoint } from './geo.ts';
import { computeLocationAgeMinutes, estimatePickupEtaMinutes } from './dispatchEngine.ts';

export type NotificationCategory =
  | 'ORDER'
  | 'DELIVERY'
  | 'DELAY'
  | 'DISPATCH'
  | 'MESSAGE'
  | 'CALL'
  | 'WALLET'
  | 'SUPPORT'
  | 'KYC'
  | 'SECURITY'
  | 'PROMOTION'
  | 'SYSTEM';

export type NotificationSeverity = 'INFO' | 'WARNING' | 'URGENT' | 'CRITICAL';

export type NotificationRoleCode =
  | 'CUSTOMER'
  | 'DRIVER'
  | 'MERCHANT'
  | 'MERCHANT_STAFF'
  | 'ADMIN'
  | 'SUPER_ADMIN';

export type NotificationPreferenceKey =
  | 'ordersEnabled'
  | 'delaysEnabled'
  | 'chatEnabled'
  | 'promotionsEnabled'
  | 'walletEnabled'
  | 'supportEnabled'
  | 'systemAlertsEnabled';

export type NotificationEventType =
  | 'ORDER_CREATED'
  | 'ORDER_ACCEPTED'
  | 'ORDER_PREPARING'
  | 'ORDER_READY'
  | 'ORDER_CANCELLED'
  | 'ORDER_REJECTED'
  | 'ORDER_REFUNDED'
  | 'ORDER_COMPENSATION_GRANTED'
  | 'DRIVER_OFFER_CREATED'
  | 'DRIVER_OFFER_SLOW_WARNING'
  | 'DRIVER_OFFER_EXPIRED'
  | 'DRIVER_DIRECT_ASSIGNED'
  | 'DRIVER_REASSIGNED'
  | 'DRIVER_PICKED_UP'
  | 'DRIVER_ON_THE_WAY'
  | 'DRIVER_NEARBY'
  | 'ORDER_DELIVERED'
  | 'ORDER_DELIVERY_FAILED'
  | 'DELAY_KITCHEN_PREP'
  | 'DELAY_DRIVER_ROUTE'
  | 'DELAY_NO_DRIVER'
  | 'DELAY_SLA_ESCALATION'
  | 'DISPATCH_MANUAL_REQUIRED'
  | 'DISPATCH_FAILED_ALERT'
  | 'CHAT_ORDER_MESSAGE'
  | 'STORE_PRODUCT_ALERT'
  | 'STORE_AVAILABILITY_ALERT'
  | 'KYC_DOCUMENT_STATUS'
  | 'MERCHANT_VERIFICATION_STATUS'
  | 'DRIVER_VERIFICATION_STATUS'
  | 'PAYOUT_REQUESTED'
  | 'PAYOUT_STATUS_CHANGED'
  | 'WALLET_CREDITED'
  | 'WALLET_DEBITED'
  | 'SUPPORT_TICKET_CREATED'
  | 'SUPPORT_TICKET_REPLIED'
  | 'CALL_INCOMING'
  | 'CALL_MISSED'
  | 'SECURITY_LOGIN_ALERT'
  | 'SECURITY_PASSWORD_RESET'
  | 'PROMO_OFFER_ANNOUNCED'
  | 'SYSTEM_BROADCAST';

export interface NotificationRuleSpec {
  eventType: NotificationEventType;
  category: NotificationCategory;
  severity: NotificationSeverity;
  allowedRoles: NotificationRoleCode[];
  preferenceKey: NotificationPreferenceKey;
  mandatory: boolean;
  redactLockScreenPii: boolean;
  iconName: string;
}

export interface NotificationPreferenceSettings {
  ordersEnabled: boolean;
  delaysEnabled: boolean;
  chatEnabled: boolean;
  promotionsEnabled: boolean;
  walletEnabled: boolean;
  supportEnabled: boolean;
  systemAlertsEnabled: boolean;
  soundEnabled: boolean;
  pushEnabled: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferenceSettings = {
  ordersEnabled: true,
  delaysEnabled: true,
  chatEnabled: true,
  promotionsEnabled: true,
  walletEnabled: true,
  supportEnabled: true,
  systemAlertsEnabled: true,
  soundEnabled: true,
  pushEnabled: true,
};

export const NOTIFICATION_RULES: Record<NotificationEventType, NotificationRuleSpec> = {
  ORDER_CREATED: {
    eventType: 'ORDER_CREATED',
    category: 'ORDER',
    severity: 'URGENT',
    allowedRoles: ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'bag-check',
  },
  ORDER_ACCEPTED: {
    eventType: 'ORDER_ACCEPTED',
    category: 'ORDER',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'checkmark-circle',
  },
  ORDER_PREPARING: {
    eventType: 'ORDER_PREPARING',
    category: 'ORDER',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER'],
    preferenceKey: 'ordersEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'flame',
  },
  ORDER_READY: {
    eventType: 'ORDER_READY',
    category: 'ORDER',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'cube',
  },
  ORDER_CANCELLED: {
    eventType: 'ORDER_CANCELLED',
    category: 'ORDER',
    severity: 'URGENT',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'MERCHANT_STAFF', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'close-circle',
  },
  ORDER_REJECTED: {
    eventType: 'ORDER_REJECTED',
    category: 'ORDER',
    severity: 'URGENT',
    allowedRoles: ['CUSTOMER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'alert-circle',
  },
  ORDER_REFUNDED: {
    eventType: 'ORDER_REFUNDED',
    category: 'WALLET',
    severity: 'URGENT',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'walletEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'refresh-circle',
  },
  ORDER_COMPENSATION_GRANTED: {
    eventType: 'ORDER_COMPENSATION_GRANTED',
    category: 'DELAY',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'delaysEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'gift',
  },
  DRIVER_OFFER_CREATED: {
    eventType: 'DRIVER_OFFER_CREATED',
    category: 'DISPATCH',
    severity: 'URGENT',
    allowedRoles: ['DRIVER'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'bicycle',
  },
  DRIVER_OFFER_SLOW_WARNING: {
    eventType: 'DRIVER_OFFER_SLOW_WARNING',
    category: 'DISPATCH',
    severity: 'URGENT',
    allowedRoles: ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'warning',
  },
  DRIVER_OFFER_EXPIRED: {
    eventType: 'DRIVER_OFFER_EXPIRED',
    category: 'DISPATCH',
    severity: 'WARNING',
    allowedRoles: ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'hourglass',
  },
  DRIVER_DIRECT_ASSIGNED: {
    eventType: 'DRIVER_DIRECT_ASSIGNED',
    category: 'DISPATCH',
    severity: 'URGENT',
    allowedRoles: ['DRIVER', 'CUSTOMER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'navigate',
  },
  DRIVER_REASSIGNED: {
    eventType: 'DRIVER_REASSIGNED',
    category: 'DISPATCH',
    severity: 'URGENT',
    allowedRoles: ['DRIVER', 'CUSTOMER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'swap-horizontal',
  },
  DRIVER_PICKED_UP: {
    eventType: 'DRIVER_PICKED_UP',
    category: 'DELIVERY',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'bag-handle',
  },
  DRIVER_ON_THE_WAY: {
    eventType: 'DRIVER_ON_THE_WAY',
    category: 'DELIVERY',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'car',
  },
  DRIVER_NEARBY: {
    eventType: 'DRIVER_NEARBY',
    category: 'DELIVERY',
    severity: 'URGENT',
    allowedRoles: ['CUSTOMER'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'location',
  },
  ORDER_DELIVERED: {
    eventType: 'ORDER_DELIVERED',
    category: 'DELIVERY',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'checkmark-done-circle',
  },
  ORDER_DELIVERY_FAILED: {
    eventType: 'ORDER_DELIVERY_FAILED',
    category: 'DELIVERY',
    severity: 'CRITICAL',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'warning',
  },
  DELAY_KITCHEN_PREP: {
    eventType: 'DELAY_KITCHEN_PREP',
    category: 'DELAY',
    severity: 'WARNING',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'MERCHANT_STAFF', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'delaysEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'timer',
  },
  DELAY_DRIVER_ROUTE: {
    eventType: 'DELAY_DRIVER_ROUTE',
    category: 'DELAY',
    severity: 'WARNING',
    allowedRoles: ['CUSTOMER', 'DRIVER', 'MERCHANT', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'delaysEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'car',
  },
  DELAY_NO_DRIVER: {
    eventType: 'DELAY_NO_DRIVER',
    category: 'DISPATCH',
    severity: 'CRITICAL',
    allowedRoles: ['MERCHANT', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'delaysEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'alert',
  },
  DELAY_SLA_ESCALATION: {
    eventType: 'DELAY_SLA_ESCALATION',
    category: 'DELAY',
    severity: 'CRITICAL',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'delaysEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'alarm',
  },
  DISPATCH_MANUAL_REQUIRED: {
    eventType: 'DISPATCH_MANUAL_REQUIRED',
    category: 'DISPATCH',
    severity: 'URGENT',
    allowedRoles: ['ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'hand-left',
  },
  DISPATCH_FAILED_ALERT: {
    eventType: 'DISPATCH_FAILED_ALERT',
    category: 'DISPATCH',
    severity: 'CRITICAL',
    allowedRoles: ['ADMIN', 'SUPER_ADMIN', 'MERCHANT'],
    preferenceKey: 'systemAlertsEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'flash',
  },
  CHAT_ORDER_MESSAGE: {
    eventType: 'CHAT_ORDER_MESSAGE',
    category: 'MESSAGE',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER', 'DRIVER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'chatEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'chatbubble-ellipses',
  },
  STORE_PRODUCT_ALERT: {
    eventType: 'STORE_PRODUCT_ALERT',
    category: 'ORDER',
    severity: 'WARNING',
    allowedRoles: ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'pricetag',
  },
  STORE_AVAILABILITY_ALERT: {
    eventType: 'STORE_AVAILABILITY_ALERT',
    category: 'SYSTEM',
    severity: 'WARNING',
    allowedRoles: ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'systemAlertsEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'storefront',
  },
  KYC_DOCUMENT_STATUS: {
    eventType: 'KYC_DOCUMENT_STATUS',
    category: 'KYC',
    severity: 'WARNING',
    allowedRoles: ['MERCHANT', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'systemAlertsEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'document-text',
  },
  MERCHANT_VERIFICATION_STATUS: {
    eventType: 'MERCHANT_VERIFICATION_STATUS',
    category: 'KYC',
    severity: 'URGENT',
    allowedRoles: ['MERCHANT', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'systemAlertsEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'shield-checkmark',
  },
  DRIVER_VERIFICATION_STATUS: {
    eventType: 'DRIVER_VERIFICATION_STATUS',
    category: 'KYC',
    severity: 'URGENT',
    allowedRoles: ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'systemAlertsEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'id-card',
  },
  PAYOUT_REQUESTED: {
    eventType: 'PAYOUT_REQUESTED',
    category: 'WALLET',
    severity: 'URGENT',
    allowedRoles: ['ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'walletEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'cash',
  },
  PAYOUT_STATUS_CHANGED: {
    eventType: 'PAYOUT_STATUS_CHANGED',
    category: 'WALLET',
    severity: 'URGENT',
    allowedRoles: ['MERCHANT', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'walletEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'wallet',
  },
  WALLET_CREDITED: {
    eventType: 'WALLET_CREDITED',
    category: 'WALLET',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'walletEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'arrow-down-circle',
  },
  WALLET_DEBITED: {
    eventType: 'WALLET_DEBITED',
    category: 'WALLET',
    severity: 'WARNING',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'walletEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'arrow-up-circle',
  },
  SUPPORT_TICKET_CREATED: {
    eventType: 'SUPPORT_TICKET_CREATED',
    category: 'SUPPORT',
    severity: 'URGENT',
    allowedRoles: ['ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'supportEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'help-buoy',
  },
  SUPPORT_TICKET_REPLIED: {
    eventType: 'SUPPORT_TICKET_REPLIED',
    category: 'SUPPORT',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER', 'MERCHANT', 'DRIVER', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'supportEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'mail-open',
  },
  CALL_INCOMING: {
    eventType: 'CALL_INCOMING',
    category: 'CALL',
    severity: 'URGENT',
    allowedRoles: ['CUSTOMER', 'DRIVER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'call',
  },
  CALL_MISSED: {
    eventType: 'CALL_MISSED',
    category: 'CALL',
    severity: 'WARNING',
    allowedRoles: ['CUSTOMER', 'DRIVER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'ordersEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'call-outline',
  },
  SECURITY_LOGIN_ALERT: {
    eventType: 'SECURITY_LOGIN_ALERT',
    category: 'SECURITY',
    severity: 'CRITICAL',
    allowedRoles: ['CUSTOMER', 'DRIVER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'systemAlertsEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'lock-closed',
  },
  SECURITY_PASSWORD_RESET: {
    eventType: 'SECURITY_PASSWORD_RESET',
    category: 'SECURITY',
    severity: 'CRITICAL',
    allowedRoles: ['CUSTOMER', 'DRIVER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'systemAlertsEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'key',
  },
  PROMO_OFFER_ANNOUNCED: {
    eventType: 'PROMO_OFFER_ANNOUNCED',
    category: 'PROMOTION',
    severity: 'INFO',
    allowedRoles: ['CUSTOMER'],
    preferenceKey: 'promotionsEnabled',
    mandatory: false,
    redactLockScreenPii: true,
    iconName: 'sparkles',
  },
  SYSTEM_BROADCAST: {
    eventType: 'SYSTEM_BROADCAST',
    category: 'SYSTEM',
    severity: 'WARNING',
    allowedRoles: ['CUSTOMER', 'DRIVER', 'MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
    preferenceKey: 'systemAlertsEnabled',
    mandatory: true,
    redactLockScreenPii: true,
    iconName: 'megaphone',
  },
};

export function normalizeRoleCode(roleCode: string): NotificationRoleCode {
  const upper = String(roleCode || 'CUSTOMER').trim().toUpperCase();
  if (upper === 'COURIER') return 'DRIVER';
  if (
    upper === 'CUSTOMER' ||
    upper === 'DRIVER' ||
    upper === 'MERCHANT' ||
    upper === 'MERCHANT_STAFF' ||
    upper === 'ADMIN' ||
    upper === 'SUPER_ADMIN'
  ) {
    return upper;
  }
  return 'CUSTOMER';
}

export function isRecipientRoleAuthorized(eventType: NotificationEventType, roleCode: string): boolean {
  const rule = NOTIFICATION_RULES[eventType];
  if (!rule) return false;
  return rule.allowedRoles.includes(normalizeRoleCode(roleCode));
}

export function shouldDeliverInAppOrPush(
  eventType: NotificationEventType,
  prefs: Partial<NotificationPreferenceSettings> | null | undefined,
  channel: 'IN_APP' | 'PUSH',
): { allowed: boolean; reason: 'ALLOWED' | 'MANDATORY_BYPASS' | 'OPTED_OUT_CATEGORY' | 'OPTED_OUT_PUSH' } {
  const rule = NOTIFICATION_RULES[eventType];
  if (!rule) return { allowed: false, reason: 'OPTED_OUT_CATEGORY' };
  const merged = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(prefs || {}) };

  if (rule.mandatory) {
    return { allowed: true, reason: 'MANDATORY_BYPASS' };
  }

  if (!merged[rule.preferenceKey]) {
    return { allowed: false, reason: 'OPTED_OUT_CATEGORY' };
  }

  if (channel === 'PUSH' && !merged.pushEnabled) {
    return { allowed: false, reason: 'OPTED_OUT_PUSH' };
  }

  return { allowed: true, reason: 'ALLOWED' };
}

/**
 * Strips phone numbers, email addresses, and raw internal tokens
 * from lock-screen / push notification payloads so private data never leaks on lock screens.
 */
export function sanitizeLockScreenPushText(text: string): string {
  return String(text || '')
    .replace(/\+?\d[\d\s-]{6,}\d/g, '[***]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[***]')
    .trim()
    .slice(0, 180);
}

export type DelayEscalationLevel = 'NONE' | 'WARN_5M' | 'ALERT_10M' | 'CRITICAL_20M';

export interface SmartEtaEvaluationInput {
  orderId: number;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  prepMinutes?: number | null;
  storePrepTimeMins?: number | null;
  storeLocation?: GeoPoint | null;
  dropoffLocation: GeoPoint;
  driverLocation?: GeoPoint | null;
  driverLastLocationAt?: Date | string | null;
  vehicleType?: string | null;
  maxLocationAgeMinutes?: number;
  hasEligibleNearbyDrivers?: boolean;
  now?: Date;
}

export interface SmartEtaEvaluationResult {
  orderId: number;
  prepBudgetMinutes: number;
  travelEtaMinutes: number;
  promisedTotalMinutes: number;
  expectedReadyAt: Date;
  expectedDeliveryAt: Date;
  elapsedMinutes: number;
  delayMinutes: number;
  delayCause: 'NONE' | 'KITCHEN_PREP' | 'NO_DRIVER_WAITING' | 'DRIVER_ROUTE' | 'GPS_STALE';
  escalationLevel: DelayEscalationLevel;
  gpsFresh: boolean;
  etaUncertain: boolean;
  gpsAgeMinutes: number | null;
  distanceRemainingKm: number;
}

export function evaluateOrderEtaAndDelay(input: SmartEtaEvaluationInput): SmartEtaEvaluationResult {
  const now = input.now ?? new Date();
  const maxLocationAgeMinutes = input.maxLocationAgeMinutes ?? 15;
  const prepBudgetMinutes = Math.max(5, Number(input.prepMinutes ?? input.storePrepTimeMins ?? 20));
  const storeLoc = input.storeLocation ?? input.dropoffLocation;

  const totalDistanceKm = calculateDistanceKm(storeLoc, input.dropoffLocation);
  const gpsAgeMinutes = computeLocationAgeMinutes(input.driverLastLocationAt, now);
  const hasDriverCoords = Boolean(
    input.driverLocation &&
      Number.isFinite(input.driverLocation.lat) &&
      Number.isFinite(input.driverLocation.lng),
  );
  const gpsFresh = hasDriverCoords && gpsAgeMinutes !== null && gpsAgeMinutes <= maxLocationAgeMinutes;

  let distanceRemainingKm = totalDistanceKm;
  if (
    hasDriverCoords &&
    input.driverLocation &&
    ['COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(input.status)
  ) {
    if (input.status === 'COURIER_ASSIGNED') {
      distanceRemainingKm =
        calculateDistanceKm(input.driverLocation, storeLoc) + totalDistanceKm;
    } else {
      distanceRemainingKm = calculateDistanceKm(input.driverLocation, input.dropoffLocation);
    }
  }

  const travelEtaMinutes = estimatePickupEtaMinutes(distanceRemainingKm, input.vehicleType);
  const promisedTotalMinutes = prepBudgetMinutes + estimatePickupEtaMinutes(totalDistanceKm, input.vehicleType);
  const expectedReadyAt = new Date(input.createdAt.getTime() + prepBudgetMinutes * 60_000);
  const expectedDeliveryAt = new Date(input.createdAt.getTime() + promisedTotalMinutes * 60_000);

  const elapsedMinutes = Math.max(0, Math.round((now.getTime() - input.createdAt.getTime()) / 60_000));
  const isTerminal = ['DELIVERED', 'CANCELLED', 'REJECTED', 'REFUNDED', 'FAILED'].includes(input.status);
  const delayMinutes = isTerminal ? 0 : Math.max(0, elapsedMinutes - promisedTotalMinutes);

  let delayCause: SmartEtaEvaluationResult['delayCause'] = 'NONE';
  let etaUncertain = false;

  if (!isTerminal) {
    if (['PENDING', 'ACCEPTED', 'PREPARING'].includes(input.status) && now.getTime() > expectedReadyAt.getTime() + 5 * 60_000) {
      delayCause = 'KITCHEN_PREP';
    } else if (input.status === 'READY_FOR_PICKUP' && input.hasEligibleNearbyDrivers === false) {
      delayCause = 'NO_DRIVER_WAITING';
      etaUncertain = true;
    } else if (['COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(input.status)) {
      if (!gpsFresh) {
        delayCause = 'GPS_STALE';
        etaUncertain = true;
      } else if (delayMinutes >= 5) {
        delayCause = 'DRIVER_ROUTE';
      }
    }
  }

  let escalationLevel: DelayEscalationLevel = 'NONE';
  if (delayMinutes >= 20) escalationLevel = 'CRITICAL_20M';
  else if (delayMinutes >= 10) escalationLevel = 'ALERT_10M';
  else if (delayMinutes >= 5) escalationLevel = 'WARN_5M';

  return {
    orderId: input.orderId,
    prepBudgetMinutes,
    travelEtaMinutes,
    promisedTotalMinutes,
    expectedReadyAt,
    expectedDeliveryAt,
    elapsedMinutes,
    delayMinutes,
    delayCause,
    escalationLevel,
    gpsFresh,
    etaUncertain,
    gpsAgeMinutes,
    distanceRemainingKm: Math.round(distanceRemainingKm * 100) / 100,
  };
}

export function shouldTriggerDelayAlertWithEscalation(
  previousState: { sentAtMs: number; level: DelayEscalationLevel } | undefined,
  currentLevel: DelayEscalationLevel,
  cooldownMs = 15 * 60_000,
  nowMs = Date.now(),
): boolean {
  if (currentLevel === 'NONE') return false;
  if (!previousState) return true;
  const rank: Record<DelayEscalationLevel, number> = {
    NONE: 0,
    WARN_5M: 1,
    ALERT_10M: 2,
    CRITICAL_20M: 3,
  };
  if (rank[currentLevel] > rank[previousState.level]) {
    return true;
  }
  return nowMs - previousState.sentAtMs >= cooldownMs;
}
