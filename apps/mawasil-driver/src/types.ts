export type UserRoleCode = 'CUSTOMER' | 'DRIVER' | 'MERCHANT' | 'MERCHANT_STAFF' | 'ADMIN' | 'SUPER_ADMIN';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  roleCode: UserRoleCode;
  preferredLang: 'ar' | 'en';
  avatarUrl?: string;
}

export interface DeliveryZone {
  id: number;
  nameAr: string;
  nameEn: string;
  city: string;
  currencyCode?: string;
}

export interface DriverProfile {
  id: number;
  userId: number;
  zoneId: number | null;
  vehicleType: string;
  plateNumber: string;
  nationalId: string;
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_MORE_INFO' | 'NEEDS_INFO' | 'SUSPENDED' | string;
  isOnline: boolean;
  currentLat: number | null;
  currentLng: number | null;
  lastLocationAt: string | null;
  ratingAvg: string;
}

export interface DriverOrderItem {
  id: number;
  productId: number | null;
  productNameAr: string;
  productNameEn: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
}

export interface DriverOrderRecord {
  id: number;
  orderNumber: string;
  storeId: number | null;
  status: string;
  paymentMethod: string;
  totalAmount: string;
  driverEarning: string;
  deliveryAddressText: string;
  deliveryLat: number;
  deliveryLng: number;
  notes?: string | null;
  tipAmount?: number;
  scheduledSlot?: string | null;
  tripDistanceKm?: number | null;
  items?: DriverOrderItem[];
  customer?: {
    fullName: string;
    phone: string;
  } | null;
  onTimeGuarantee?: {
    promisedMinutes: number;
    promisedAtIso: string;
    remainingMinutes: number;
    lateMinutes: number;
    isLate: boolean;
  };
  createdAt: string;
  updatedAt: string;
  store?: {
    id: number;
    nameAr: string;
    nameEn: string;
    addressText?: string;
    phone?: string;
    lat: number;
    lng: number;
  } | null;
}

export interface DriverDispatchOffer {
  id: number;
  orderId: number;
  status: string;
  expiresAt?: string;
  secondsRemaining?: number;
  pickupDistanceKm?: number | null;
  tripDistanceKm?: number | null;
  itemsCount?: number;
  tipAmount?: number;
  scheduledSlot?: string | null;
  order?: DriverOrderRecord;
  store?: {
    id: number;
    nameAr: string;
    nameEn: string;
    addressText?: string;
    phone?: string;
    lat: number;
    lng: number;
  } | null;
}

export interface DriverDocumentItem {
  id: number;
  docType: string;
  fileUrl: string;
  status: string;
  reviewNote?: string | null;
  createdAt: string;
}

export interface DriverDailyMissionTier {
  targetTrips: number;
  bonusAmount: number;
  completed: boolean;
}

export interface DriverDailyMission {
  todayTrips: number;
  currencyCode: string;
  unlockedBonus: number;
  nextTargetTrips: number | null;
  nextBonusAmount: number;
  progressPercent: number;
  tiers: DriverDailyMissionTier[];
}

export interface DriverEarningsSummary {
  totalDeliveries: number;
  totalEarnings: number;
  todayEarnings: number;
  todayDeliveries?: number;
  weekEarnings: number;
  monthEarnings: number;
  avgDeliveryMinutes: number;
  codCollectedToday?: number;
  settledAmount?: number;
  pendingSettlementAmount?: number;
  dailyMission?: DriverDailyMission;
  ratingAvg: string;
  recentOrders: DriverOrderRecord[];
}

export interface DriverSettlementItem {
  id: number;
  entityType: string;
  entityId: number | null;
  totalGross: string;
  totalCommission: string;
  netPayout: string;
  status: 'PENDING' | 'PAID' | 'REJECTED' | string;
  paidAt?: string | null;
  createdAt: string;
}

export interface OrderMessage {
  id: number;
  orderId: number;
  senderUserId: number;
  senderName: string;
  senderRole: string;
  message: string;
  createdAt: string;
}

export interface SupportTicket {
  id: number;
  orderId?: number | null;
  subject: string;
  message: string;
  status: string;
  adminReply?: string;
  createdAt: string;
}

export interface WalletRecord {
  id: number;
  balance: string;
  currencyCode: string;
}

export interface WalletTransaction {
  id: number;
  type: string;
  amount: string;
  note: string;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  type?: string;
  category?: string;
  severity?: 'INFO' | 'WARNING' | 'URGENT' | 'CRITICAL' | string;
  orderId?: number | null;
  targetRoute?: string | null;
  isMandatory?: boolean;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface NotificationPreferences {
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
