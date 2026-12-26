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
  country?: string;
  city: string;
  currencyCode?: string;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  baseFee: string;
  perKmFee: string;
  isActive: boolean;
}

export interface StoreItem {
  id: number;
  merchantId: number;
  zoneId: number | null;
  nameAr: string;
  nameEn: string;
  slug: string;
  type: 'restaurant' | 'grocery' | 'pharmacy' | 'retail';
  descriptionAr: string;
  descriptionEn: string;
  imageUrl: string;
  logoUrl?: string;
  addressText: string;
  city: string;
  district?: string;
  currencyCode?: string;
  lat: number;
  lng: number;
  workingHours: string;
  isTemporarilyClosed?: boolean;
  deliveryRadiusKm: number;
  minOrderAmount: string;
  deliveryFee: string;
  prepTimeMins: number;
  isOpen: boolean;
  ratingAvg: string;
  activeOrdersCount?: number;
  busynessStatus?: 'NORMAL' | 'BUSY' | 'PEAK';
  estimatedTotalMins?: number;
}

export interface ProductOption {
  id: string;
  groupAr?: string;
  groupEn?: string;
  nameAr: string;
  nameEn: string;
  priceDelta: number;
  required?: boolean;
}

export interface ProductItem {
  id: number;
  merchantId: number | null;
  storeId: number | null;
  categoryId: number;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  ingredientsAr?: string;
  ingredientsEn?: string;
  allergens?: string;
  price: string;
  compareAtPrice: string | null;
  oneTimeDiscountPercent?: number | null;
  oneTimeDiscountLocked?: boolean;
  imageUrl: string;
  optionsJson: ProductOption[];
  stockQty: number;
  isAvailable: boolean;
}

export interface CategoryItem {
  id: number;
  storeId: number | null;
  nameAr: string;
  nameEn: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
}

export interface CustomerAddress {
  id: number;
  label: string;
  city: string;
  district: string;
  street: string;
  building: string;
  lat: number;
  lng: number;
  isDefault: boolean;
}

export interface OrderLineItem {
  id: number;
  productId: number;
  productNameAr: string;
  productNameEn: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
  customizationsJson?: ProductOption[];
}

export interface OrderGuarantee {
  promisedMinutes: number;
  promisedAtIso: string;
  remainingMinutes: number;
  lateMinutes: number;
  isLate: boolean;
  guaranteeEligible: boolean;
  compensationAmount: number;
  claimed?: boolean;
  claimStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  claimId?: number | null;
  adminNote?: string;
}

export interface OrderStatusStep {
  id: number;
  fromStatus: string | null;
  toStatus: string;
  changedByRole: string;
  note: string | null;
  createdAt: string;
}

export interface OrderRecord {
  id: number;
  orderNumber: string;
  customerId: number;
  merchantId: number;
  storeId: number | null;
  driverId: number | null;
  status: string;
  currencyCode?: string;
  rejectionReason: string | null;
  prepMinutes: number | null;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: string;
  deliveryFee: string;
  discountAmount: string;
  totalAmount: string;
  tipAmount?: number;
  scheduledSlot?: string | null;
  couponCode: string | null;
  notes: string | null;
  deliveryAddressText: string;
  deliveryLat: number;
  deliveryLng: number;
  deliveryOtpCode?: string;
  proofOfDeliveryUrl?: string;
  createdAt: string;
  updatedAt: string;
  items?: OrderLineItem[];
  history?: OrderStatusStep[];
  onTimeGuarantee?: OrderGuarantee;
  store?: {
    id: number;
    nameAr: string;
    nameEn: string;
    addressText?: string;
    phone?: string;
    lat: number;
    lng: number;
    imageUrl?: string;
  } | null;
  driver?: {
    id: number;
    fullName: string;
    phone: string;
    vehicleType: string;
    plateNumber: string;
    currentLat: number | null;
    currentLng: number | null;
    lastLocationAt: string | null;
  } | null;
}

export interface ReorderPriceChange {
  productId: number;
  nameAr: string;
  nameEn: string;
  oldPrice: number;
  newPrice: number;
}

export interface ReorderUnavailableItem {
  productId: number;
  nameAr: string;
  nameEn: string;
  reason: string;
}

export interface ReorderResponse {
  store: StoreItem;
  storeOpen: boolean;
  cartItems: Array<{ product: ProductItem; quantity: number; selectedOptionIds: string[] }>;
  priceChanges: ReorderPriceChange[];
  unavailableItems: ReorderUnavailableItem[];
  hasWarnings: boolean;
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

export interface NotificationItem {
  id: number;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  type: string;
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

export interface SupportTicket {
  id: number;
  orderId?: number | null;
  subject: string;
  message: string;
  category?: string;
  priority: string;
  status: string;
  adminReply?: string;
  repliedAt?: string;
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
  referenceType: string;
  note: string;
  createdAt: string;
}

export interface CouponOffer {
  id: number;
  code: string;
  discountType: string;
  discountValue: string;
  minOrderAmount: string;
  maxDiscount: string | null;
}

export interface PromoBanner {
  id: number;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  badgeText?: string;
}
