export type Lang = 'ar' | 'en';
export type CustomerTabKey = 'home' | 'categories' | 'orders' | 'favorites' | 'account';
export type DriverTabKey = 'home' | 'tasks' | 'map' | 'earnings' | 'account';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  roleCode: 'CUSTOMER' | 'DRIVER' | string;
  preferredLang?: Lang;
}

export interface SiteConfig {
  deliveryDefaults: {
    countryCode: string;
    countryNameAr: string;
    countryNameEn: string;
    defaultCity: string;
    defaultLat: number;
    defaultLng: number;
    currencyCode: string;
    currencySymbolAr: string;
    currencySymbolEn: string;
    currencyDecimals: number;
    phonePrefix: string;
    baseDeliveryFee: number;
  };
  maintenanceMode?: {
    enabled?: boolean;
    messageAr?: string;
    messageEn?: string;
  };
  appVersions?: Record<string, string>;
}

export interface NotificationItem {
  id: number;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  isRead: boolean;
  type?: string;
  createdAt?: string;
}

export interface DeliveryZone {
  id: number;
  nameAr: string;
  nameEn: string;
  city: string;
  currencyCode: string;
}

export interface StoreCategory {
  id: number;
  nameAr: string;
  nameEn: string;
  slug: string;
  sortOrder?: number;
}

export interface StoreReview {
  id: number;
  merchantRating: number;
  courierRating?: number;
  comment: string;
  createdAt?: string;
}

export interface Store {
  id: number;
  nameAr: string;
  nameEn: string;
  slug: string;
  type: string;
  city: string;
  district?: string;
  addressText?: string;
  workingHours?: string;
  currencyCode: string;
  descriptionAr: string;
  descriptionEn: string;
  imageUrl: string;
  logoUrl?: string;
  deliveryFee: string;
  minOrderAmount: string;
  prepTimeMins: number;
  ratingAvg: string;
  isOpen: boolean;
  isTemporarilyClosed?: boolean;
  closureReason?: string;
  acceptedPaymentMethodsJson?: string[];
  lat: number;
  lng: number;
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

export interface Product {
  id: number;
  categoryId?: number;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  ingredientsAr?: string;
  ingredientsEn?: string;
  allergens?: string;
  imageUrl?: string;
  price: string;
  compareAtPrice?: string | null;
  stockQty: number;
  isAvailable: boolean;
  optionsJson?: ProductOption[];
}

export interface QuotePreview {
  subtotal: number;
  deliveryFee: number;
  discountAmount: number;
  totalAmount: number;
  currencyCode?: string;
}

export interface CustomerOrderItem {
  id: number;
  nameArSnapshot: string;
  nameEnSnapshot: string;
  quantity: number;
  unitPrice: string;
  totalPrice: string;
}

export interface CustomerOrder {
  id: number;
  orderNumber: string;
  status: string;
  currencyCode: string;
  subtotal: string;
  deliveryFee: string;
  discountAmount: string;
  totalAmount: string;
  deliveryAddressText: string;
  paymentMethod: string;
  deliveryOtpCode?: string;
  notes?: string;
  createdAt: string;
  items?: CustomerOrderItem[];
  store?: { nameAr: string; nameEn: string } | null;
  driver?: {
    fullName: string;
    phone: string;
    plateNumber: string;
    currentLat: number | null;
    currentLng: number | null;
    lastLocationAt: string | null;
  } | null;
}

export interface Address {
  id: number;
  label: string;
  city: string;
  district: string;
  street: string;
  building?: string;
  lat: number;
  lng: number;
  isDefault?: boolean;
}

export interface OrderMessage {
  id: number;
  senderName: string;
  senderRole: string;
  message: string;
  createdAt: string;
}

export interface SessionRecord {
  id: number;
  portal: string;
  deviceLabel: string;
  ipAddress: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface WalletTx {
  id: number;
  type: string;
  amount: string;
  note: string;
  createdAt: string;
}

export interface DriverProfile {
  id: number;
  vehicleType: string;
  plateNumber: string;
  nationalId?: string;
  verificationStatus: string;
  isOnline: boolean;
  currentLat: number | null;
  currentLng: number | null;
  lastLocationAt: string | null;
  ratingAvg: string;
  totalDeliveries: number;
}

export interface DriverOrder {
  id: number;
  orderNumber: string;
  status: string;
  currencyCode?: string;
  totalAmount: string;
  driverEarning: string;
  paymentMethod: string;
  deliveryAddressText: string;
  deliveryLat: number;
  deliveryLng: number;
  store?: { nameAr: string; nameEn: string; addressText: string; lat: number; lng: number } | null;
}

export interface DriverOffer {
  id: number;
  orderId: number;
  distanceKm: number;
  expiresAt: string;
  order?: DriverOrder | null;
  store?: { nameAr: string; nameEn: string; addressText: string; lat: number; lng: number } | null;
}

export interface DriverEarnings {
  totalDeliveries: number;
  cancelledCount: number;
  avgDeliveryMinutes: number;
  todayEarnings: number;
  weekEarnings: number;
  monthEarnings: number;
  totalEarnings: number;
  codCollected: number;
}

export interface DriverDocument {
  id: number;
  docType: string;
  fileUrl: string;
  status: string;
  createdAt: string;
}

export function formatMoneyApp(amount: string | number, lang: Lang, currencyCode = 'YER'): string {
  const num = Number(amount || 0);
  const symbol = currencyCode === 'YER' ? (lang === 'ar' ? 'ر.ي' : 'YER') : currencyCode;
  const formatted = currencyCode === 'YER' ? Math.round(num).toLocaleString() : num.toFixed(2);
  return `${formatted} ${symbol}`;
}
