export interface AuthUserDto {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  roleCode: 'CUSTOMER' | 'DRIVER' | 'MERCHANT' | 'MERCHANT_STAFF' | 'ADMIN' | 'SUPER_ADMIN';
  preferredLang: 'ar' | 'en';
  avatarUrl?: string;
}

export interface SiteConfigDto {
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
    timezone: string;
    baseDeliveryFee: number;
    extraPerKmFee: number;
    minDriverEarning: number;
    defaultCommissionBps: number;
    acceptedPaymentMethods: string[];
  };
  companyProfile: {
    brandNameAr?: string;
    brandNameEn?: string;
    taglineAr?: string;
    taglineEn?: string;
    aboutAr?: string;
    aboutEn?: string;
    visionAr?: string;
    visionEn?: string;
    missionAr?: string;
    missionEn?: string;
    supportEmail?: string;
    supportPhone?: string;
    hqAddressAr?: string;
    hqAddressEn?: string;
    crNumber?: string;
    taxNumber?: string;
  };
  maintenanceMode: {
    enabled: boolean;
    messageAr?: string;
    messageEn?: string;
  };
  appVersions: {
    releasesPageUrl?: string;
    latestTag?: string;
    publishedAt?: string;
    customerAndroid?: { version?: string; releaseTag?: string; buildCode?: number; minRequired?: string; packageId?: string; apkUrl?: string; downloadUrl?: string; fileSizeBytes?: number; releaseNotes?: string };
    customerIos?: { version?: string; releaseTag?: string; buildNumber?: number; bundleIdentifier?: string; ipaUrl?: string; downloadUrl?: string; fileSizeBytes?: number; releaseNotes?: string };
    driverAndroid?: { version?: string; releaseTag?: string; buildCode?: number; minRequired?: string; packageId?: string; apkUrl?: string; downloadUrl?: string; fileSizeBytes?: number; releaseNotes?: string };
    driverIos?: { version?: string; releaseTag?: string; buildNumber?: number; bundleIdentifier?: string; ipaUrl?: string; downloadUrl?: string; fileSizeBytes?: number; releaseNotes?: string };
    mobileAndroid?: { version?: string; releaseTag?: string; buildCode?: number; minRequired?: string; packageId?: string; apkUrl?: string; downloadUrl?: string; fileSizeBytes?: number; releaseNotes?: string };
    mobileIos?: { version?: string; releaseTag?: string; buildNumber?: number; bundleIdentifier?: string; ipaUrl?: string; downloadUrl?: string; fileSizeBytes?: number; releaseNotes?: string };
    desktopWindows?: { version?: string; releaseTag?: string; build?: number; packageId?: string; installerUrl?: string; downloadUrl?: string; fileSizeBytes?: number; releaseNotes?: string };
    windowsDesktop?: { version?: string; build?: number; installerUrl?: string; downloadUrl?: string };
    [key: string]: unknown;
  };
}

export interface DeliveryZoneDto {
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
  logoUrl?: string;
  addressText: string;
  country?: string;
  city: string;
  district?: string;
  currencyCode?: string;
  lat: number;
  lng: number;
  workingHours: string;
  holidayDatesJson?: string[];
  isTemporarilyClosed?: boolean;
  closureReason?: string;
  acceptedPaymentMethodsJson?: string[];
  deliveryRadiusKm: number;
  minOrderAmount: string;
  deliveryFee: string;
  prepTimeMins: number;
  activeOrdersCount?: number;
  busynessStatus?: 'NORMAL' | 'BUSY' | 'PEAK' | 'VERY_BUSY';
  estimatedTotalMins?: number;
  isOpen: boolean;
  ratingAvg: string;
  phone?: string | null;
  productsCount?: number;
  availableProductsCount?: number;
}

export interface ProductOptionDto {
  id: string;
  groupAr?: string;
  groupEn?: string;
  nameAr: string;
  nameEn: string;
  priceDelta: number;
  required?: boolean;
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
  ingredientsAr?: string;
  ingredientsEn?: string;
  allergens?: string;
  price: string;
  compareAtPrice: string | null;
  oneTimeDiscountPercent?: number | null;
  oneTimeDiscountLocked?: boolean;
  imageUrl: string;
  optionsJson: ProductOptionDto[];
  availableFrom?: string;
  availableTo?: string;
  sortOrder?: number;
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
  customizationsJson?: ProductOptionDto[];
}

export interface OrderDto {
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
  commissionAmount: string;
  merchantNetAmount: string;
  driverEarning: string;
  couponCode: string | null;
  tipAmount?: number;
  scheduledSlot?: string | null;
  onTimeGuarantee?: {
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
  };
  notes: string | null;
  deliveryAddressText: string;
  deliveryLat: number;
  deliveryLng: number;
  deliveryOtpCode?: string;
  proofOfDeliveryUrl?: string;
  proofNote?: string;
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

export interface CallParticipantDto {
  userId: number;
  name: string;
  roleCode: string;
  labelAr: string;
  labelEn: string;
  online: boolean;
}

export interface NotificationDto {
  id: number;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  type: string;
  category?: string;
  severity?: 'INFO' | 'WARNING' | 'URGENT' | 'CRITICAL' | string;
  entityType?: string | null;
  entityId?: number | null;
  targetRoute?: string | null;
  isMandatory?: boolean;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
  orderId?: number | null;
  orderNumber?: string | null;
  ticketId?: number | null;
  callParticipants?: CallParticipantDto[];
}

export interface NotificationPreferencesDto {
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

export interface NotificationsHealthDto {
  outbox: {
    pending: number;
    sent: number;
    failed: number;
    blockedNoProvider: number;
  };
  providers: {
    fcmConfigured: boolean;
    apnsConfigured: boolean;
    webPushConfigured: boolean;
  };
  activePushTokens: number;
}

export interface ConnectedUserPresenceDto {
  userId: number;
  fullName: string;
  email: string;
  phone: string;
  roleCode: string;
  driverId: number | null;
  storeIds: number[];
  portal: string;
  connectedAt: string;
  socketCount: number;
}

export interface LivePresenceSummaryDto {
  totalSockets: number;
  uniqueUsers: number;
  customers: number;
  merchants: number;
  drivers: number;
  admins: number;
  connectedUserIds: number[];
  connectedDriverIds: number[];
  connectedStoreIds: number[];
  connectedCustomers?: ConnectedUserPresenceDto[];
  connectedDrivers?: ConnectedUserPresenceDto[];
  connectedMerchants?: ConnectedUserPresenceDto[];
  connectedAdmins?: ConnectedUserPresenceDto[];
}

export interface SupportTicketDto {
  id: number;
  subject: string;
  message: string;
  category?: string;
  priority: string;
  status: string;
  adminReply?: string;
  repliedAt?: string;
  contactName: string;
  contactEmail: string;
  orderId: number | null;
  createdAt: string;
}

export interface OrderMessageDto {
  id: number;
  orderId: number;
  senderUserId: number;
  senderName: string;
  senderRole: string;
  message: string;
  createdAt: string;
}

export interface SessionRecordDto {
  id: number;
  userId: number;
  tokenJti: string;
  portal: string;
  ipAddress: string;
  userAgent: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface WalletDto {
  id: number;
  userId: number;
  currencyCode: string;
  balance: string;
  updatedAt: string;
}

export interface WalletTransactionDto {
  id: number;
  walletId: number;
  type: string;
  amount: string;
  referenceType: string;
  referenceId: string;
  note: string;
  createdAt: string;
}
