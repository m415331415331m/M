export type TabKey = 'home' | 'categories' | 'orders' | 'favorites' | 'account';
export type Lang = 'ar' | 'en';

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
}

export interface DeliveryZone {
  id: number;
  nameAr: string;
  nameEn: string;
  city: string;
  currencyCode: string;
}

export interface Store {
  id: number;
  nameAr: string;
  nameEn: string;
  slug: string;
  type: string;
  city: string;
  currencyCode: string;
  descriptionAr: string;
  descriptionEn: string;
  imageUrl: string;
  deliveryFee: string;
  minOrderAmount: string;
  prepTimeMins: number;
  ratingAvg: string;
  isOpen: boolean;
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
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  ingredientsAr?: string;
  ingredientsEn?: string;
  allergens?: string;
  price: string;
  compareAtPrice?: string | null;
  stockQty: number;
  isAvailable: boolean;
  optionsJson?: ProductOption[];
}

export interface Order {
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
  createdAt: string;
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
  lat: number;
  lng: number;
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

export function formatMoneyApp(amount: string | number, lang: Lang, currencyCode = 'YER'): string {
  const num = Number(amount || 0);
  const symbol = currencyCode === 'YER' ? (lang === 'ar' ? 'ر.ي' : 'YER') : currencyCode;
  const formatted = currencyCode === 'YER' ? Math.round(num).toLocaleString() : num.toFixed(2);
  return `${formatted} ${symbol}`;
}
