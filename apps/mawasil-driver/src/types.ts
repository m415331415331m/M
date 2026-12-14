export type DriverTab = 'home' | 'tasks' | 'map' | 'earnings' | 'account';
export type Lang = 'ar' | 'en';

export interface DriverProfile {
  id: number;
  vehicleType: string;
  plateNumber: string;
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

export interface DriverDocument {
  id: number;
  docType: string;
  fileUrl: string;
  status: string;
  createdAt: string;
}

export interface OrderMessage {
  id: number;
  senderName: string;
  senderRole: string;
  message: string;
  createdAt: string;
}

export interface WalletTx {
  id: number;
  type: string;
  amount: string;
  note: string;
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

export function formatMoneyApp(amount: string | number, lang: Lang, currencyCode = 'YER'): string {
  const num = Number(amount || 0);
  const symbol = currencyCode === 'YER' ? (lang === 'ar' ? 'ر.ي' : 'YER') : currencyCode;
  const formatted = currencyCode === 'YER' ? Math.round(num).toLocaleString() : num.toFixed(2);
  return `${formatted} ${symbol}`;
}
