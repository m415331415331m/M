import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Roles & Permissions (RBAC)
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // CUSTOMER | DRIVER | MERCHANT | MERCHANT_STAFF | ADMIN | SUPER_ADMIN
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  description: text('description').default(''),
});

export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  module: text('module').notNull(),
  description: text('description').default(''),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    roleId: integer('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: integer('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (table) => [uniqueIndex('role_perm_unique_idx').on(table.roleId, table.permissionId)],
);

// 2. Central Users (Supports Email/Password + Firebase Auth UID)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    fullName: text('full_name').notNull(),
    phone: text('phone').default(''),
    roleId: integer('role_id')
      .notNull()
      .references(() => roles.id),
    preferredLang: text('preferred_lang').notNull().default('ar'),
    avatarUrl: text('avatar_url').default(''),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_role_idx').on(table.roleId)],
);

// Legacy v1 table retained for zero-downtime schema compatibility
export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone').default(''),
    roleId: integer('role_id')
      .notNull()
      .references(() => roles.id),
    preferredLang: text('preferred_lang').notNull().default('ar'),
    avatarUrl: text('avatar_url').default(''),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('profiles_role_idx').on(table.roleId)],
);

// 3. Customers & Addresses
export const customers = pgTable(
  'customers',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    loyaltyPoints: integer('loyalty_points').notNull().default(0),
    defaultAddressId: integer('default_address_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('customers_user_idx').on(table.userId)],
);

export const addresses = pgTable(
  'addresses',
  {
    id: serial('id').primaryKey(),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    city: text('city').notNull(),
    district: text('district').notNull(),
    street: text('street').notNull(),
    building: text('building').default(''),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('addresses_customer_idx').on(table.customerId)],
);

// 4. Delivery Zones
export const deliveryZones = pgTable('delivery_zones', {
  id: serial('id').primaryKey(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  country: text('country').notNull().default('اليمن'),
  city: text('city').notNull().default('صنعاء'),
  district: text('district').default(''),
  currencyCode: text('currency_code').notNull().default('YER'),
  centerLat: doublePrecision('center_lat').notNull(),
  centerLng: doublePrecision('center_lng').notNull(),
  radiusKm: doublePrecision('radius_km').notNull().default(18),
  baseFee: numeric('base_fee', { precision: 12, scale: 2 }).notNull().default('1000.00'),
  perKmFee: numeric('per_km_fee', { precision: 12, scale: 2 }).notNull().default('300.00'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. Merchants, Stores, Branches (legacy), Staff, Categories, Products, Inventory
export const merchants = pgTable(
  'merchants',
  {
    id: serial('id').primaryKey(),
    ownerProfileId: integer('owner_profile_id').references(() => profiles.id),
    ownerUserId: integer('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    businessNameAr: text('business_name_ar').default(''),
    businessNameEn: text('business_name_en').default(''),
    crNumber: text('cr_number').default(''),
    slug: text('slug').notNull().unique(),
    type: text('type').notNull(),
    descriptionAr: text('description_ar').notNull().default(''),
    descriptionEn: text('description_en').notNull().default(''),
    imageUrl: text('image_url').notNull().default(''),
    commissionRateBps: integer('commission_rate_bps').notNull().default(1500),
    verificationStatus: text('verification_status').notNull().default('PENDING'),
    isOpen: boolean('is_open').notNull().default(true),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('4.80'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('merchants_type_idx').on(table.type),
    index('merchants_owner_user_idx').on(table.ownerUserId),
    index('merchants_status_idx').on(table.verificationStatus),
  ],
);

export const stores = pgTable(
  'stores',
  {
    id: serial('id').primaryKey(),
    merchantId: integer('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    zoneId: integer('zone_id').references(() => deliveryZones.id),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    slug: text('slug').notNull().unique(),
    type: text('type').notNull(), // restaurant | grocery | pharmacy | retail
    descriptionAr: text('description_ar').notNull().default(''),
    descriptionEn: text('description_en').notNull().default(''),
    imageUrl: text('image_url').notNull().default(''),
    logoUrl: text('logo_url').notNull().default(''),
    addressText: text('address_text').notNull(),
    country: text('country').notNull().default('اليمن'),
    city: text('city').notNull().default('صنعاء'),
    district: text('district').default(''),
    currencyCode: text('currency_code').notNull().default('YER'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    workingHours: text('working_hours').notNull().default('08:00 - 23:59'),
    holidayDatesJson: jsonb('holiday_dates_json').$type<string[]>().notNull().default([]),
    isTemporarilyClosed: boolean('is_temporarily_closed').notNull().default(false),
    closureReason: text('closure_reason').default(''),
    acceptedPaymentMethodsJson: jsonb('accepted_payment_methods_json').$type<string[]>().notNull().default(['COD', 'WALLET']),
    deliveryRadiusKm: doublePrecision('delivery_radius_km').notNull().default(18),
    minOrderAmount: numeric('min_order_amount', { precision: 12, scale: 2 }).notNull().default('1500.00'),
    deliveryFee: numeric('delivery_fee', { precision: 12, scale: 2 }).notNull().default('1000.00'),
    prepTimeMins: integer('prep_time_mins').notNull().default(20),
    isOpen: boolean('is_open').notNull().default(true),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('0.00'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('stores_merchant_idx').on(table.merchantId),
    index('stores_type_idx').on(table.type),
  ],
);

export const branches = pgTable(
  'branches',
  {
    id: serial('id').primaryKey(),
    merchantId: integer('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    addressText: text('address_text').notNull(),
    city: text('city').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    workingHours: text('working_hours').notNull().default('08:00 - 23:59'),
    deliveryRadiusKm: doublePrecision('delivery_radius_km').notNull().default(15),
    minOrderAmount: numeric('min_order_amount', { precision: 10, scale: 2 }).notNull().default('15.00'),
    deliveryFee: numeric('delivery_fee', { precision: 10, scale: 2 }).notNull().default('9.00'),
    prepTimeMins: integer('prep_time_mins').notNull().default(25),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [index('branches_merchant_idx').on(table.merchantId)],
);

export const storeStaff = pgTable(
  'store_staff',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    staffRole: text('staff_role').notNull().default('MANAGER'),
    permissionsJson: jsonb('permissions_json').$type<string[]>().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('store_staff_unique_idx').on(table.storeId, table.userId)],
);

export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    merchantId: integer('merchant_id').references(() => merchants.id, { onDelete: 'cascade' }),
    storeId: integer('store_id').references(() => stores.id, { onDelete: 'cascade' }),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    slug: text('slug').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [
    index('categories_merchant_idx').on(table.merchantId),
    index('categories_store_idx').on(table.storeId),
  ],
);

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    merchantId: integer('merchant_id').references(() => merchants.id, { onDelete: 'cascade' }),
    storeId: integer('store_id').references(() => stores.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    descriptionAr: text('description_ar').notNull().default(''),
    descriptionEn: text('description_en').notNull().default(''),
    ingredientsAr: text('ingredients_ar').notNull().default(''),
    ingredientsEn: text('ingredients_en').notNull().default(''),
    allergens: text('allergens').notNull().default(''),
    price: numeric('price', { precision: 12, scale: 2 }).notNull(),
    compareAtPrice: numeric('compare_at_price', { precision: 12, scale: 2 }),
    imageUrl: text('image_url').notNull().default(''),
    optionsJson: jsonb('options_json').$type<
      Array<{
        id: string;
        nameAr: string;
        nameEn: string;
        priceDelta: number;
        groupAr?: string;
        groupEn?: string;
        required?: boolean;
      }>
    >().default([]),
    availableFrom: text('available_from').default(''),
    availableTo: text('available_to').default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    stockQty: integer('stock_qty').notNull().default(50),
    isAvailable: boolean('is_available').notNull().default(true),
    oneTimeDiscountPercent: integer('one_time_discount_percent').notNull().default(0),
    oneTimeDiscountLocked: boolean('one_time_discount_locked').notNull().default(false),
    oneTimeDiscountApprovedBy: integer('one_time_discount_approved_by').references(() => users.id),
    oneTimeDiscountApprovedAt: timestamp('one_time_discount_approved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('products_merchant_idx').on(table.merchantId),
    index('products_store_idx').on(table.storeId),
    index('products_category_idx').on(table.categoryId),
  ],
);

export const inventory = pgTable(
  'inventory',
  {
    id: serial('id').primaryKey(),
    branchId: integer('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    stockQty: integer('stock_qty').notNull().default(100),
    lowStockThreshold: integer('low_stock_threshold').notNull().default(10),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('inventory_branch_product_idx').on(table.branchId, table.productId)],
);

// 6. Drivers, Driver Locations, Legacy Couriers, Documents
export const drivers = pgTable(
  'drivers',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    zoneId: integer('zone_id').references(() => deliveryZones.id),
    vehicleType: text('vehicle_type').notNull().default('MOTORCYCLE'),
    plateNumber: text('plate_number').notNull().default(''),
    nationalId: text('national_id').notNull().default(''),
    verificationStatus: text('verification_status').notNull().default('PENDING'),
    isOnline: boolean('is_online').notNull().default(false),
    currentLat: doublePrecision('current_lat'),
    currentLng: doublePrecision('current_lng'),
    lastLocationAt: timestamp('last_location_at'),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('0.00'),
    totalDeliveries: integer('total_deliveries').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('drivers_status_online_idx').on(table.verificationStatus, table.isOnline),
    index('drivers_zone_idx').on(table.zoneId),
  ],
);

export const driverLocations = pgTable(
  'driver_locations',
  {
    id: serial('id').primaryKey(),
    driverId: integer('driver_id')
      .notNull()
      .references(() => drivers.id, { onDelete: 'cascade' }),
    orderId: integer('order_id'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    heading: doublePrecision('heading').default(0),
    speedKmh: doublePrecision('speed_kmh').default(0),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (table) => [index('driver_loc_driver_idx').on(table.driverId, table.recordedAt)],
);

export const couriers = pgTable('couriers', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id')
    .notNull()
    .unique()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  vehicleType: text('vehicle_type').notNull().default('MOTORCYCLE'),
  plateNumber: text('plate_number').notNull().default(''),
  nationalId: text('national_id').notNull().default(''),
  verificationStatus: text('verification_status').notNull().default('PENDING'),
  isOnline: boolean('is_online').notNull().default(false),
  currentLat: doublePrecision('current_lat'),
  currentLng: doublePrecision('current_lng'),
  ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('0.00'),
  totalDeliveries: integer('total_deliveries').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const courierLocations = pgTable(
  'courier_locations',
  {
    id: serial('id').primaryKey(),
    courierId: integer('courier_id')
      .notNull()
      .references(() => couriers.id, { onDelete: 'cascade' }),
    orderId: integer('order_id'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    heading: doublePrecision('heading').default(0),
    speedKmh: doublePrecision('speed_kmh').default(0),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (table) => [index('courier_loc_courier_idx').on(table.courierId, table.recordedAt)],
);

export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    ownerProfileId: integer('owner_profile_id').references(() => profiles.id, { onDelete: 'cascade' }),
    ownerUserId: integer('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').notNull(),
    entityId: integer('entity_id').notNull(),
    docType: text('doc_type').notNull(),
    fileUrl: text('file_url').notNull(),
    status: text('status').notNull().default('PENDING'),
    reviewNote: text('review_note').default(''),
    reviewedAt: timestamp('reviewed_at'),
    reviewedBy: integer('reviewed_by').references(() => profiles.id),
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('documents_entity_idx').on(table.entityType, table.entityId),
    index('documents_owner_user_idx').on(table.ownerUserId),
  ],
);

// 7. Carts, Orders, Order Items, Status History, Deliveries, Driver Assignments
export const carts = pgTable('carts', {
  id: serial('id').primaryKey(),
  customerId: integer('customer_id')
    .notNull()
    .unique()
    .references(() => customers.id, { onDelete: 'cascade' }),
  branchId: integer('branch_id').references(() => branches.id),
  storeId: integer('store_id').references(() => stores.id),
  itemsJson: jsonb('items_json').$type<
    Array<{ productId: number; quantity: number; selectedOptionIds: string[]; notes?: string }>
  >().notNull().default([]),
  couponCode: text('coupon_code').default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    idempotencyKey: text('idempotency_key').default(''),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customers.id),
    merchantId: integer('merchant_id')
      .notNull()
      .references(() => merchants.id),
    branchId: integer('branch_id').references(() => branches.id),
    storeId: integer('store_id').references(() => stores.id),
    courierId: integer('courier_id').references(() => couriers.id),
    driverId: integer('driver_id').references(() => drivers.id),
    addressId: integer('address_id').references(() => addresses.id),
    status: text('status').notNull().default('PENDING'),
    rejectionReason: text('rejection_reason').default(''),
    prepMinutes: integer('prep_minutes'),
    paymentMethod: text('payment_method').notNull().default('COD'),
    paymentStatus: text('payment_status').notNull().default('UNPAID'),
    currencyCode: text('currency_code').notNull().default('YER'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    deliveryFee: numeric('delivery_fee', { precision: 12, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    commissionAmount: numeric('commission_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    merchantNetAmount: numeric('merchant_net_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    driverEarning: numeric('driver_earning', { precision: 12, scale: 2 }).notNull().default('0.00'),
    couponCode: text('coupon_code').default(''),
    notes: text('notes').default(''),
    deliveryAddressText: text('delivery_address_text').notNull().default(''),
    deliveryLat: doublePrecision('delivery_lat').notNull(),
    deliveryLng: doublePrecision('delivery_lng').notNull(),
    deliveryOtpCode: text('delivery_otp_code').default(''),
    deliveryOtpVerified: boolean('delivery_otp_verified').notNull().default(false),
    proofOfDeliveryUrl: text('proof_of_delivery_url').default(''),
    proofNote: text('proof_note').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('orders_customer_idx').on(table.customerId),
    index('orders_merchant_idx').on(table.merchantId),
    index('orders_store_idx').on(table.storeId),
    index('orders_driver_idx').on(table.driverId),
    index('orders_status_idx').on(table.status),
    index('orders_created_idx').on(table.createdAt),
    index('orders_idempotency_idx').on(table.customerId, table.idempotencyKey),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    productNameAr: text('product_name_ar').notNull(),
    productNameEn: text('product_name_en').notNull(),
    quantity: integer('quantity').notNull(),
    unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
    customizationsJson: jsonb('customizations_json').$type<
      Array<{ id: string; nameAr: string; nameEn: string; priceDelta: number }>
    >().default([]),
    lineTotal: numeric('line_total', { precision: 10, scale: 2 }).notNull(),
  },
  (table) => [index('order_items_order_idx').on(table.orderId)],
);

export const statusHistory = pgTable(
  'status_history',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status').notNull(),
    toStatus: text('to_status').notNull(),
    changedByUserId: integer('changed_by_user_id').references(() => users.id),
    changedByRole: text('changed_by_role').notNull().default('SYSTEM'),
    note: text('note').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('status_history_order_idx').on(table.orderId)],
);

export const orderStatusHistory = pgTable(
  'order_status_history',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status').notNull(),
    toStatus: text('to_status').notNull(),
    changedByProfileId: integer('changed_by_profile_id').references(() => profiles.id),
    note: text('note').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('order_history_order_idx').on(table.orderId)],
);

export const driverAssignments = pgTable(
  'driver_assignments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    driverId: integer('driver_id')
      .notNull()
      .references(() => drivers.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('OFFERED'),
    distanceKm: doublePrecision('distance_km').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    respondedAt: timestamp('responded_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('assignments_order_idx').on(table.orderId),
    index('assignments_driver_idx').on(table.driverId),
  ],
);

export const deliveries = pgTable(
  'deliveries',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: 'cascade' }),
    courierId: integer('courier_id')
      .notNull()
      .references(() => couriers.id),
    pickupLat: doublePrecision('pickup_lat').notNull(),
    pickupLng: doublePrecision('pickup_lng').notNull(),
    dropoffLat: doublePrecision('dropoff_lat').notNull(),
    dropoffLng: doublePrecision('dropoff_lng').notNull(),
    distanceKm: doublePrecision('distance_km').notNull(),
    courierEarning: numeric('courier_earning', { precision: 10, scale: 2 }).notNull().default('0.00'),
    status: text('status').notNull().default('ASSIGNED'),
    pickedUpAt: timestamp('picked_up_at'),
    deliveredAt: timestamp('delivered_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('deliveries_courier_idx').on(table.courierId)],
);

// 8. Financial Ledger: Payments, Refunds, Commissions, Settlements, Coupons, Promotions
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    method: text('method').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('YER'),
    status: text('status').notNull().default('PENDING'),
    gatewayRef: text('gateway_ref').default(''),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('payments_order_idx').on(table.orderId)],
);

export const refunds = pgTable('refunds', {
  id: serial('id').primaryKey(),
  paymentId: integer('payment_id')
    .notNull()
    .references(() => payments.id),
  orderId: integer('order_id')
    .notNull()
    .references(() => orders.id),
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('PROCESSED'),
  processedBy: integer('processed_by').references(() => profiles.id),
  processedByUserId: integer('processed_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const commissions = pgTable(
  'commissions',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: 'cascade' }),
    merchantId: integer('merchant_id')
      .notNull()
      .references(() => merchants.id),
    grossAmount: numeric('gross_amount', { precision: 10, scale: 2 }).notNull(),
    rateBps: integer('rate_bps').notNull(),
    commissionAmount: numeric('commission_amount', { precision: 10, scale: 2 }).notNull(),
    netMerchantAmount: numeric('net_merchant_amount', { precision: 10, scale: 2 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('commissions_merchant_idx').on(table.merchantId)],
);

export const settlements = pgTable(
  'settlements',
  {
    id: serial('id').primaryKey(),
    merchantId: integer('merchant_id').references(() => merchants.id),
    entityType: text('entity_type').default('MERCHANT'),
    entityId: integer('entity_id'),
    periodStart: timestamp('period_start').notNull(),
    periodEnd: timestamp('period_end').notNull(),
    totalGross: numeric('total_gross', { precision: 12, scale: 2 }).notNull(),
    totalCommission: numeric('total_commission', { precision: 12, scale: 2 }).notNull(),
    netPayout: numeric('net_payout', { precision: 12, scale: 2 }).notNull(),
    status: text('status').notNull().default('PENDING'),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('settlements_merchant_idx').on(table.merchantId)],
);

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  storeId: integer('store_id').references(() => stores.id, { onDelete: 'cascade' }),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').notNull(),
  discountValue: numeric('discount_value', { precision: 10, scale: 2 }).notNull(),
  minOrderAmount: numeric('min_order_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  maxDiscount: numeric('max_discount', { precision: 10, scale: 2 }).notNull().default('50.00'),
  usageLimit: integer('usage_limit').notNull().default(500),
  usedCount: integer('used_count').notNull().default(0),
  expiresAt: timestamp('expires_at').notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const promotions = pgTable('promotions', {
  id: serial('id').primaryKey(),
  merchantId: integer('merchant_id').references(() => merchants.id, { onDelete: 'set null' }),
  storeId: integer('store_id').references(() => stores.id, { onDelete: 'set null' }),
  titleAr: text('title_ar').notNull(),
  titleEn: text('title_en').notNull(),
  subtitleAr: text('subtitle_ar').notNull(),
  subtitleEn: text('subtitle_en').notNull(),
  bannerUrl: text('banner_url').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. Reviews, Favorites, Notifications, Support, Audit Logs, Settings
export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .notNull()
    .unique()
    .references(() => orders.id, { onDelete: 'cascade' }),
  customerId: integer('customer_id')
    .notNull()
    .references(() => customers.id),
  merchantId: integer('merchant_id').references(() => merchants.id),
  storeId: integer('store_id').references(() => stores.id),
  courierId: integer('courier_id').references(() => couriers.id),
  driverId: integer('driver_id').references(() => drivers.id),
  merchantRating: integer('merchant_rating').notNull(),
  courierRating: integer('courier_rating').default(5),
  comment: text('comment').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const favorites = pgTable(
  'favorites',
  {
    id: serial('id').primaryKey(),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('favorites_unique_idx').on(table.customerId, table.storeId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    titleAr: text('title_ar').notNull(),
    titleEn: text('title_en').notNull(),
    bodyAr: text('body_ar').notNull(),
    bodyEn: text('body_en').notNull(),
    type: text('type').notNull().default('ORDER'),
    category: text('category').notNull().default('ORDER'),
    severity: text('severity').notNull().default('INFO'),
    entityType: text('entity_type').default('ORDER'),
    entityId: integer('entity_id'),
    targetRoute: text('target_route').default(''),
    idempotencyKey: text('idempotency_key').default(''),
    actorRole: text('actor_role').default('SYSTEM'),
    isMandatory: boolean('is_mandatory').notNull().default(false),
    isRead: boolean('is_read').notNull().default(false),
    readAt: timestamp('read_at'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('notifications_profile_idx').on(table.profileId),
    index('notifications_user_idx').on(table.userId),
    index('notifications_unread_idx').on(table.userId, table.isRead),
    index('notifications_idempotency_idx').on(table.userId, table.idempotencyKey),
  ],
);

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    contactName: text('contact_name').notNull().default(''),
    contactEmail: text('contact_email').notNull().default(''),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    category: text('category').notNull().default('GENERAL'),
    subject: text('subject').notNull(),
    message: text('message').notNull(),
    adminReply: text('admin_reply').default(''),
    repliedAt: timestamp('replied_at'),
    repliedByUserId: integer('replied_by_user_id').references(() => users.id),
    priority: text('priority').notNull().default('NORMAL'),
    status: text('status').notNull().default('OPEN'),
    assignedTo: integer('assigned_to').references(() => profiles.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('support_tickets_user_idx').on(table.userId),
    index('support_tickets_order_idx').on(table.orderId),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id),
    actorUserId: integer('actor_user_id').references(() => users.id),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}),
    ipAddress: text('ip_address').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)],
);

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull(),
  updatedBy: integer('updated_by').references(() => profiles.id),
  updatedByUserId: integer('updated_by_user_id').references(() => users.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 10. Enterprise Security, Sessions, OTP, Reset Tokens, Wallets, Chat, Uploads & System Admin
export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenJti: text('token_jti').notNull().unique(),
    portal: text('portal').notNull().default('WEB'),
    ipAddress: text('ip_address').default(''),
    userAgent: text('user_agent').default(''),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('sessions_user_idx').on(table.userId)],
);

export const biometricCredentials = pgTable(
  'biometric_credentials',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
    secretHash: text('secret_hash').notNull(),
    deviceLabel: text('device_label').default('Android Device'),
    isActive: boolean('is_active').notNull().default(true),
    lastUsedAt: timestamp('last_used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('biometric_user_device_idx').on(table.userId, table.deviceId)],
);

export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull(),
    ipAddress: text('ip_address').default(''),
    success: boolean('success').notNull().default(false),
    reason: text('reason').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('login_attempts_email_idx').on(table.email, table.createdAt)],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('pwd_reset_user_idx').on(table.userId)],
);

export const otpVerifications = pgTable(
  'otp_verifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    purpose: text('purpose').notNull().default('PHONE_VERIFY'),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('otp_phone_idx').on(table.phone, table.createdAt)],
);

export const wallets = pgTable('wallets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  currencyCode: text('currency_code').notNull().default('YER'),
  balance: numeric('balance', { precision: 14, scale: 2 }).notNull().default('0.00'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    id: serial('id').primaryKey(),
    walletId: integer('wallet_id')
      .notNull()
      .references(() => wallets.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // CREDIT | DEBIT | REFUND | EARNING | SETTLEMENT | CASH_COLLECTED
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    referenceType: text('reference_type').default('ORDER'),
    referenceId: text('reference_id').default(''),
    note: text('note').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('wallet_tx_wallet_idx').on(table.walletId, table.createdAt)],
);

export const orderMessages = pgTable(
  'order_messages',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    senderUserId: integer('sender_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    senderName: text('sender_name').notNull(),
    senderRole: text('sender_role').notNull(),
    message: text('message').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('order_messages_order_idx').on(table.orderId, table.createdAt)],
);

export const staffActivityLogs = pgTable(
  'staff_activity_logs',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('staff_activity_store_idx').on(table.storeId, table.createdAt)],
);

export const pushTokens = pgTable(
  'push_tokens',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    appId: text('app_id').notNull(),
    token: text('token').notNull(),
    platform: text('platform').notNull().default('android'),
    tokenType: text('token_type').notNull().default('fcm'),
    isActive: boolean('is_active').notNull().default(true),
    lastError: text('last_error').default(''),
    lastUsedAt: timestamp('last_used_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('push_tokens_user_app_idx').on(table.userId, table.appId)],
);

export const notificationPreferences = pgTable('notification_preferences', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  ordersEnabled: boolean('orders_enabled').notNull().default(true),
  delaysEnabled: boolean('delays_enabled').notNull().default(true),
  chatEnabled: boolean('chat_enabled').notNull().default(true),
  promotionsEnabled: boolean('promotions_enabled').notNull().default(true),
  walletEnabled: boolean('wallet_enabled').notNull().default(true),
  supportEnabled: boolean('support_enabled').notNull().default(true),
  systemAlertsEnabled: boolean('system_alerts_enabled').notNull().default(true),
  soundEnabled: boolean('sound_enabled').notNull().default(true),
  pushEnabled: boolean('push_enabled').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: serial('id').primaryKey(),
    notificationId: integer('notification_id').references(() => notifications.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleCode: text('role_code').notNull().default('CUSTOMER'),
    channel: text('channel').notNull(),
    eventType: text('event_type').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().default({}),
    status: text('status').notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    nextRetryAt: timestamp('next_retry_at'),
    lastError: text('last_error').default(''),
    sentAt: timestamp('sent_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('notif_outbox_unique_idx').on(table.userId, table.channel, table.idempotencyKey),
    index('notif_outbox_status_idx').on(table.status, table.nextRetryAt),
  ],
);

export const uploads = pgTable(
  'uploads',
  {
    id: serial('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull().unique(),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    dataBase64: text('data_base64'),
    entityType: text('entity_type').default('GENERAL'),
    entityId: integer('entity_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('uploads_owner_idx').on(table.ownerUserId)],
);

export const systemErrors = pgTable(
  'system_errors',
  {
    id: serial('id').primaryKey(),
    route: text('route').notNull(),
    method: text('method').notNull(),
    statusCode: integer('status_code').notNull().default(500),
    message: text('message').notNull(),
    userId: integer('user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('system_errors_created_idx').on(table.createdAt)],
);

export const systemBackups = pgTable('system_backups', {
  id: serial('id').primaryKey(),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  summaryJson: jsonb('summary_json').$type<Record<string, unknown>>().notNull(),
  checksum: text('checksum').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scheduledJobs = pgTable('scheduled_jobs', {
  id: serial('id').primaryKey(),
  jobName: text('job_name').notNull().unique(),
  lastRunAt: timestamp('last_run_at'),
  status: text('status').notNull().default('IDLE'),
  detailsJson: jsonb('details_json').$type<Record<string, unknown>>().default({}),
});

export const usersRelations = relations(users, ({ one }) => ({
  role: one(roles, {
    fields: [users.roleId],
    references: [roles.id],
  }),
}));

export const storesRelations = relations(stores, ({ many, one }) => ({
  merchant: one(merchants, {
    fields: [stores.merchantId],
    references: [merchants.id],
  }),
  categories: many(categories),
  products: many(products),
}));

export const ordersRelations = relations(orders, ({ many, one }) => ({
  items: many(orderItems),
  history: many(statusHistory),
  store: one(stores, {
    fields: [orders.storeId],
    references: [stores.id],
  }),
}));
