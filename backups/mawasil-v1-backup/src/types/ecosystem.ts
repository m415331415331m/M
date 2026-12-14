import type { ActorRole, OrderStatus } from '../core/orderEngine';

export interface MerchantRecord {
  id: number;
  ownerProfileId: number;
  nameAr: string;
  nameEn: string;
  slug: string;
  type: string;
  descriptionAr: string;
  descriptionEn: string;
  imageUrl: string;
  commissionRateBps: number;
  verificationStatus: string;
  isOpen: boolean;
  ratingAvg: string;
}

export interface BranchRecord {
  id: number;
  merchantId: number;
  nameAr: string;
  nameEn: string;
  addressText: string;
  city: string;
  lat: number;
  lng: number;
  workingHours: string;
  deliveryRadiusKm: number;
  minOrderAmount: string;
  deliveryFee: string;
  prepTimeMins: number;
  isActive: boolean;
}

export interface CategoryRecord {
  id: number;
  merchantId: number;
  nameAr: string;
  nameEn: string;
  slug: string;
  sortOrder: number;
}

export interface ProductOption {
  id: string;
  nameAr: string;
  nameEn: string;
  priceDelta: number;
}

export interface ProductRecord {
  id: number;
  merchantId: number;
  categoryId: number;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  price: string;
  compareAtPrice?: string | null;
  imageUrl: string;
  optionsJson: ProductOption[];
  isAvailable: boolean;
}

export interface InventoryRecord {
  id: number;
  branchId: number;
  productId: number;
  stockQty: number;
  lowStockThreshold: number;
}

export interface PromotionRecord {
  id: number;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  merchantId: number | null;
  bannerUrl: string;
}

export interface CouponSummary {
  id: number;
  code: string;
  discountType: 'PERCENT' | 'FIXED';
  discountValue: string;
  minOrderAmount: string;
  maxDiscount: string;
}

export interface CatalogPayload {
  merchants: MerchantRecord[];
  branches: BranchRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  inventory: InventoryRecord[];
  promotions: PromotionRecord[];
  coupons: CouponSummary[];
}

export interface OrderRecord {
  id: number;
  orderNumber: string;
  customerId: number;
  merchantId: number;
  branchId: number;
  courierId: number | null;
  status: OrderStatus;
  paymentMethod: 'COD' | 'CARD_GATEWAY';
  paymentStatus: string;
  subtotal: string;
  deliveryFee: string;
  discountAmount: string;
  totalAmount: string;
  commissionAmount: string;
  merchantNetAmount: string;
  couponCode: string;
  notes: string;
  deliveryAddressText: string;
  deliveryLat: number;
  deliveryLng: number;
  createdAt: string;
}

export interface CourierSummary {
  id: number;
  vehicleType: string;
  plateNumber: string;
  verificationStatus: string;
  isOnline: boolean;
  currentLat: number | null;
  currentLng: number | null;
  ratingAvg: string;
  totalDeliveries: number;
  fullName: string;
}

export interface OrderStatusHistoryRow {
  id: number;
  orderId: number;
  fromStatus: string;
  toStatus: string;
  note: string;
  createdAt: string;
}

export interface LiveOverviewPayload {
  orders: OrderRecord[];
  couriers: CourierSummary[];
  merchants: MerchantRecord[];
  branches: BranchRecord[];
  orderItems: Array<{
    id: number;
    orderId: number;
    productId: number;
    productNameAr: string;
    productNameEn: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
  }>;
  statusHistory: OrderStatusHistoryRow[];
  reviews: Array<{
    id: number;
    orderId: number;
    merchantRating: number;
    courierRating: number;
    comment: string;
  }>;
  settings: Array<{
    key: string;
    valueJson: Record<string, unknown>;
  }>;
}

export interface CartItem {
  product: ProductRecord;
  branchId: number;
  merchantId: number;
  quantity: number;
  selectedOptions: ProductOption[];
}

export interface AuthSessionState {
  uid: string;
  email: string;
  fullName: string;
  roleCode: ActorRole;
  notifications: Array<{
    id: number;
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
    isRead: boolean;
    createdAt: string;
  }>;
}
