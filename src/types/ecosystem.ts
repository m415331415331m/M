export interface AuthUserDto {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  roleCode: 'CUSTOMER' | 'DRIVER' | 'MERCHANT' | 'MERCHANT_STAFF' | 'ADMIN' | 'SUPER_ADMIN';
  preferredLang: 'ar' | 'en';
}

export interface DeliveryZoneDto {
  id: number;
  nameAr: string;
  nameEn: string;
  city: string;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  baseFee: string;
  perKmFee: string;
  isActive: boolean;
}

export interface StoreDto {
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
  addressText: string;
  city: string;
  lat: number;
  lng: number;
  workingHours: string;
  deliveryRadiusKm: number;
  minOrderAmount: string;
  deliveryFee: string;
  prepTimeMins: number;
  isOpen: boolean;
  ratingAvg: string;
}

export interface ProductOptionDto {
  id: string;
  nameAr: string;
  nameEn: string;
  priceDelta: number;
}

export interface ProductDto {
  id: number;
  merchantId: number | null;
  storeId: number | null;
  categoryId: number;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  price: string;
  compareAtPrice: string | null;
  imageUrl: string;
  optionsJson: ProductOptionDto[];
  stockQty: number;
  isAvailable: boolean;
}

export interface CategoryDto {
  id: number;
  storeId: number | null;
  nameAr: string;
  nameEn: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
}

export interface AddressDto {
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

export interface OrderItemDto {
  id: number;
  productId: number;
  productNameAr: string;
  productNameEn: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
}

export interface OrderDto {
  id: number;
  orderNumber: string;
  customerId: number;
  merchantId: number;
  storeId: number | null;
  driverId: number | null;
  status: string;
  rejectionReason: string | null;
  prepMinutes: number | null;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: string;
  deliveryFee: string;
  discountAmount: string;
  totalAmount: string;
  commissionAmount: string;
  merchantNetAmount: string;
  driverEarning: string;
  couponCode: string | null;
  notes: string | null;
  deliveryAddressText: string;
  deliveryLat: number;
  deliveryLng: number;
  createdAt: string;
  updatedAt: string;
  items?: OrderItemDto[];
  store?: {
    id: number;
    nameAr: string;
    nameEn: string;
    slug?: string;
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

export interface StatusHistoryDto {
  id: number;
  fromStatus: string;
  toStatus: string;
  changedByRole: string;
  note: string;
  createdAt: string;
}

export interface NotificationDto {
  id: number;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export interface SupportTicketDto {
  id: number;
  subject: string;
  message: string;
  priority: string;
  status: string;
  contactName: string;
  contactEmail: string;
  orderId: number | null;
  createdAt: string;
}
