export type UserRoleCode = 'CUSTOMER' | 'DRIVER' | 'MERCHANT' | 'MERCHANT_STAFF' | 'ADMIN' | 'SUPER_ADMIN';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  roleCode: UserRoleCode;
  preferredLang: 'ar' | 'en';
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
  createdAt: string;
  updatedAt: string;
  store?: {
    id: number;
    nameAr: string;
    nameEn: string;
    addressText?: string;
    lat: number;
    lng: number;
  } | null;
}

export interface DriverDispatchOffer {
  id: number;
  orderId: number;
  status: string;
  expiresAt?: string;
  order?: DriverOrderRecord;
  store?: {
    id: number;
    nameAr: string;
    nameEn: string;
    addressText?: string;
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

export interface DriverEarningsSummary {
  totalDeliveries: number;
  totalEarnings: number;
  todayEarnings: number;
  weekEarnings: number;
  monthEarnings: number;
  avgDeliveryMinutes: number;
  ratingAvg: string;
  recentOrders: DriverOrderRecord[];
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
