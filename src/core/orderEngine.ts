export type OrderStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'COURIER_ASSIGNED'
  | 'PICKED_UP'
  | 'ON_THE_WAY'
  | 'DELIVERED'
  | 'FAILED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'CANCELLED'
  | 'REJECTED';

export type ActorRole =
  | 'CUSTOMER'
  | 'DRIVER'
  | 'MERCHANT'
  | 'MERCHANT_STAFF'
  | 'ADMIN'
  | 'SUPER_ADMIN';

export const ORDER_LIFECYCLE_STEPS: readonly OrderStatus[] = [
  'PENDING',
  'ACCEPTED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'COURIER_ASSIGNED',
  'PICKED_UP',
  'ON_THE_WAY',
  'DELIVERED',
];

export const ORDER_TERMINAL_OR_EXCEPTION_STATES: readonly OrderStatus[] = [
  'FAILED',
  'REFUND_PENDING',
  'REFUNDED',
  'CANCELLED',
  'REJECTED',
];

const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED', 'REFUND_PENDING'],
  PREPARING: ['READY_FOR_PICKUP', 'CANCELLED', 'REFUND_PENDING'],
  READY_FOR_PICKUP: ['COURIER_ASSIGNED', 'CANCELLED', 'REFUND_PENDING'],
  COURIER_ASSIGNED: ['PICKED_UP', 'READY_FOR_PICKUP', 'CANCELLED', 'FAILED'],
  PICKED_UP: ['ON_THE_WAY', 'FAILED'],
  ON_THE_WAY: ['DELIVERED', 'FAILED'],
  DELIVERED: ['REFUND_PENDING'],
  FAILED: ['REFUND_PENDING', 'CANCELLED', 'READY_FOR_PICKUP'],
  REFUND_PENDING: ['REFUNDED', 'CANCELLED'],
  REFUNDED: [],
  CANCELLED: ['REFUND_PENDING'],
  REJECTED: ['REFUND_PENDING'],
};

const TRANSITION_ROLES: Record<string, readonly ActorRole[]> = {
  'PENDING->ACCEPTED': ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
  'PENDING->REJECTED': ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
  'PENDING->CANCELLED': ['CUSTOMER', 'MERCHANT', 'ADMIN', 'SUPER_ADMIN'],
  'ACCEPTED->PREPARING': ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
  'ACCEPTED->CANCELLED': ['MERCHANT', 'ADMIN', 'SUPER_ADMIN'],
  'ACCEPTED->REFUND_PENDING': ['ADMIN', 'SUPER_ADMIN'],
  'PREPARING->READY_FOR_PICKUP': ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
  'PREPARING->CANCELLED': ['ADMIN', 'SUPER_ADMIN'],
  'PREPARING->REFUND_PENDING': ['ADMIN', 'SUPER_ADMIN'],
  'READY_FOR_PICKUP->COURIER_ASSIGNED': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'READY_FOR_PICKUP->CANCELLED': ['ADMIN', 'SUPER_ADMIN'],
  'READY_FOR_PICKUP->REFUND_PENDING': ['ADMIN', 'SUPER_ADMIN'],
  'COURIER_ASSIGNED->PICKED_UP': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'COURIER_ASSIGNED->READY_FOR_PICKUP': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'COURIER_ASSIGNED->CANCELLED': ['ADMIN', 'SUPER_ADMIN'],
  'COURIER_ASSIGNED->FAILED': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'PICKED_UP->ON_THE_WAY': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'PICKED_UP->FAILED': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'ON_THE_WAY->DELIVERED': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'ON_THE_WAY->FAILED': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'DELIVERED->REFUND_PENDING': ['ADMIN', 'SUPER_ADMIN'],
  'FAILED->REFUND_PENDING': ['ADMIN', 'SUPER_ADMIN'],
  'FAILED->CANCELLED': ['ADMIN', 'SUPER_ADMIN'],
  'FAILED->READY_FOR_PICKUP': ['ADMIN', 'SUPER_ADMIN'],
  'REFUND_PENDING->REFUNDED': ['ADMIN', 'SUPER_ADMIN'],
  'REFUND_PENDING->CANCELLED': ['ADMIN', 'SUPER_ADMIN'],
  'CANCELLED->REFUND_PENDING': ['ADMIN', 'SUPER_ADMIN'],
  'REJECTED->REFUND_PENDING': ['ADMIN', 'SUPER_ADMIN'],
};

export interface TransitionResult {
  valid: boolean;
  errorCode?: 'INVALID_TRANSITION' | 'UNAUTHORIZED_ROLE';
  messageAr?: string;
  messageEn?: string;
}

export function validateOrderTransition(
  fromStatus: OrderStatus,
  toStatus: OrderStatus,
  role: ActorRole,
): TransitionResult {
  const allowedTargets = ALLOWED_TRANSITIONS[fromStatus] ?? [];
  if (!allowedTargets.includes(toStatus)) {
    return {
      valid: false,
      errorCode: 'INVALID_TRANSITION',
      messageAr: `لا يمكن نقل الطلب من ${fromStatus} إلى ${toStatus}`,
      messageEn: `Cannot transition order from ${fromStatus} to ${toStatus}`,
    };
  }

  const key = `${fromStatus}->${toStatus}`;
  const allowedRoles = TRANSITION_ROLES[key] ?? [];
  if (!allowedRoles.includes(role)) {
    return {
      valid: false,
      errorCode: 'UNAUTHORIZED_ROLE',
      messageAr: `الصلاحية (${role}) غير مخولة لتنفيذ هذا التحديث`,
      messageEn: `Role (${role}) is not authorized for this status transition`,
    };
  }

  return { valid: true };
}

export function getNextAllowedStatuses(status: OrderStatus, role: ActorRole): OrderStatus[] {
  const targets = ALLOWED_TRANSITIONS[status] ?? [];
  return targets.filter((target) => validateOrderTransition(status, target, role).valid);
}

export function shouldProceedAfterAtomicOrderUpdate<T>(updatedRows: ReadonlyArray<T>): updatedRows is [T, ...T[]] {
  return updatedRows.length > 0;
}

export function resolveMerchantRecordForStore<T extends { id: number }>(
  storeMerchantId: number | null | undefined,
  ownedMerchants: ReadonlyArray<T>,
  storeMerchants: ReadonlyArray<T>,
): T | null {
  if (storeMerchantId) {
    const ownedMatch = ownedMerchants.find((m) => m.id === storeMerchantId);
    if (ownedMatch) return ownedMatch;
    const storeMatch = storeMerchants.find((m) => m.id === storeMerchantId);
    if (storeMatch) return storeMatch;
  }
  return ownedMerchants[0] ?? storeMerchants[0] ?? null;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, { ar: string; en: string }> = {
  PENDING: { ar: 'قيد الانتظار', en: 'Pending' },
  ACCEPTED: { ar: 'تم القبول', en: 'Accepted' },
  PREPARING: { ar: 'قيد التحضير', en: 'Preparing' },
  READY_FOR_PICKUP: { ar: 'جاهز للاستلام', en: 'Ready for Pickup' },
  COURIER_ASSIGNED: { ar: 'تم إسناد المندوب', en: 'Driver Assigned' },
  PICKED_UP: { ar: 'تم الاستلام من المتجر', en: 'Picked Up' },
  ON_THE_WAY: { ar: 'في الطريق إليك', en: 'On the Way' },
  DELIVERED: { ar: 'تم التوصيل', en: 'Delivered' },
  FAILED: { ar: 'تعذر التسليم', en: 'Delivery Failed' },
  REFUND_PENDING: { ar: 'بانتظار الاسترداد', en: 'Refund Pending' },
  REFUNDED: { ar: 'تم الاسترداد', en: 'Refunded' },
  CANCELLED: { ar: 'ملغي', en: 'Cancelled' },
  REJECTED: { ar: 'مرفوض من المتجر', en: 'Rejected' },
};
