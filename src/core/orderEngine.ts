export type OrderStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'COURIER_ASSIGNED'
  | 'PICKED_UP'
  | 'ON_THE_WAY'
  | 'DELIVERED'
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

const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY_FOR_PICKUP', 'CANCELLED'],
  READY_FOR_PICKUP: ['COURIER_ASSIGNED', 'CANCELLED'],
  COURIER_ASSIGNED: ['PICKED_UP', 'READY_FOR_PICKUP', 'CANCELLED'],
  PICKED_UP: ['ON_THE_WAY'],
  ON_THE_WAY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
  REJECTED: [],
};

const TRANSITION_ROLES: Record<string, readonly ActorRole[]> = {
  'PENDING->ACCEPTED': ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
  'PENDING->REJECTED': ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
  'PENDING->CANCELLED': ['CUSTOMER', 'MERCHANT', 'ADMIN', 'SUPER_ADMIN'],
  'ACCEPTED->PREPARING': ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
  'ACCEPTED->CANCELLED': ['MERCHANT', 'ADMIN', 'SUPER_ADMIN'],
  'PREPARING->READY_FOR_PICKUP': ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'],
  'PREPARING->CANCELLED': ['ADMIN', 'SUPER_ADMIN'],
  'READY_FOR_PICKUP->COURIER_ASSIGNED': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'READY_FOR_PICKUP->CANCELLED': ['ADMIN', 'SUPER_ADMIN'],
  'COURIER_ASSIGNED->PICKED_UP': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'COURIER_ASSIGNED->READY_FOR_PICKUP': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'COURIER_ASSIGNED->CANCELLED': ['ADMIN', 'SUPER_ADMIN'],
  'PICKED_UP->ON_THE_WAY': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
  'ON_THE_WAY->DELIVERED': ['DRIVER', 'ADMIN', 'SUPER_ADMIN'],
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

export const ORDER_STATUS_LABELS: Record<OrderStatus, { ar: string; en: string }> = {
  PENDING: { ar: 'قيد الانتظار', en: 'Pending' },
  ACCEPTED: { ar: 'تم القبول', en: 'Accepted' },
  PREPARING: { ar: 'قيد التحضير', en: 'Preparing' },
  READY_FOR_PICKUP: { ar: 'جاهز للاستلام', en: 'Ready for Pickup' },
  COURIER_ASSIGNED: { ar: 'تم إسناد المندوب', en: 'Driver Assigned' },
  PICKED_UP: { ar: 'تم الاستلام من المتجر', en: 'Picked Up' },
  ON_THE_WAY: { ar: 'في الطريق إليك', en: 'On the Way' },
  DELIVERED: { ar: 'تم التوصيل', en: 'Delivered' },
  CANCELLED: { ar: 'ملغي', en: 'Cancelled' },
  REJECTED: { ar: 'مرفوض من المتجر', en: 'Rejected' },
};
