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
  code: text('code').notNull().unique(), // CUSTOMER | COURIER | MERCHANT | ADMIN | SUPER_ADMIN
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

// 2. Profiles (Linked to Firebase Auth UID)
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
export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id')
    .notNull()
    .unique()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  loyaltyPoints: integer('loyalty_points').notNull().default(0),
  defaultAddressId: integer('default_address_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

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

// 4. Merchants, Branches, Categories, Products, Inventory
export const merchants = pgTable(
  'merchants',
  {
    id: serial('id').primaryKey(),
    ownerProfileId: integer('owner_profile_id')
      .notNull()
      .references(() => profiles.id),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    slug: text('slug').notNull().unique(),
    type: text('type').notNull(), // restaurant | grocery | pharmacy | retail
    descriptionAr: text('description_ar').notNull().default(''),
    descriptionEn: text('description_en').notNull().default(''),
    imageUrl: text('image_url').notNull().default(''),
    commissionRateBps: integer('commission_rate_bps').notNull().default(1500), // 15.00%
    verificationStatus: text('verification_status').notNull().default('PENDING'), // PENDING | APPROVED | SUSPENDED
    isOpen: boolean('is_open').notNull().default(true),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('4.80'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('merchants_type_idx').on(table.type)],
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

export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    merchantId: integer('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    slug: text('slug').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [index('categories_merchant_idx').on(table.merchantId)],
);

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    merchantId: integer('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    descriptionAr: text('description_ar').notNull().default(''),
    descriptionEn: text('description_en').notNull().default(''),
    price: numeric('price', { precision: 10, scale: 2 }).notNull(),
    compareAtPrice: numeric('compare_at_price', { precision: 10, scale: 2 }),
    imageUrl: text('image_url').notNull().default(''),
    optionsJson: jsonb('options_json').$type<
      Array<{
        id: string;
        nameAr: string;
        nameEn: string;
        priceDelta: number;
      }>
    >().default([]),
    isAvailable: boolean('is_available').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('products_merchant_idx').on(table.merchantId),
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

// 5. Couriers & Documents
export const couriers = pgTable('couriers', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id')
    .notNull()
    .unique()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  vehicleType: text('vehicle_type').notNull().default('MOTORCYCLE'), // MOTORCYCLE | SEDAN | VAN
  plateNumber: text('plate_number').notNull().default(''),
  nationalId: text('national_id').notNull().default(''),
  verificationStatus: text('verification_status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED
  isOnline: boolean('is_online').notNull().default(false),
  currentLat: doublePrecision('current_lat').default(24.7136),
  currentLng: doublePrecision('current_lng').default(46.6753),
  ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('4.90'),
  totalDeliveries: integer('total_deliveries').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    ownerProfileId: integer('owner_profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').notNull(), // MERCHANT | COURIER
    entityId: integer('entity_id').notNull(),
    docType: text('doc_type').notNull(), // CR_LICENSE | NATIONAL_ID | DRIVING_LICENSE | VEHICLE_REG
    fileUrl: text('file_url').notNull(),
    status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED
    reviewedBy: integer('reviewed_by').references(() => profiles.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('documents_entity_idx').on(table.entityType, table.entityId)],
);

// 6. Carts, Orders, Order Items, Order Status History
export const carts = pgTable(
  'carts',
  {
    id: serial('id').primaryKey(),
    customerId: integer('customer_id')
      .notNull()
      .unique()
      .references(() => customers.id, { onDelete: 'cascade' }),
    branchId: integer('branch_id').references(() => branches.id),
    itemsJson: jsonb('items_json').$type<
      Array<{
        productId: number;
        quantity: number;
        selectedOptionIds: string[];
        notes?: string;
      }>
    >().notNull().default([]),
    couponCode: text('coupon_code').default(''),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
);

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customers.id),
    merchantId: integer('merchant_id')
      .notNull()
      .references(() => merchants.id),
    branchId: integer('branch_id')
      .notNull()
      .references(() => branches.id),
    courierId: integer('courier_id').references(() => couriers.id),
    addressId: integer('address_id').references(() => addresses.id),
    status: text('status').notNull().default('PENDING'),
    paymentMethod: text('payment_method').notNull().default('COD'), // COD | CARD_GATEWAY
    paymentStatus: text('payment_status').notNull().default('UNPAID'), // UNPAID | AUTHORIZED | PAID | REFUNDED
    subtotal: numeric('subtotal', { precision: 10, scale: 2 }).notNull(),
    deliveryFee: numeric('delivery_fee', { precision: 10, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
    totalAmount: numeric('total_amount', { precision: 10, scale: 2 }).notNull(),
    commissionAmount: numeric('commission_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
    merchantNetAmount: numeric('merchant_net_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
    couponCode: text('coupon_code').default(''),
    notes: text('notes').default(''),
    deliveryAddressText: text('delivery_address_text').notNull().default(''),
    deliveryLat: doublePrecision('delivery_lat').notNull(),
    deliveryLng: doublePrecision('delivery_lng').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('orders_customer_idx').on(table.customerId),
    index('orders_merchant_idx').on(table.merchantId),
    index('orders_courier_idx').on(table.courierId),
    index('orders_status_idx').on(table.status),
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

// 7. Deliveries & Courier Locations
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
    status: text('status').notNull().default('ASSIGNED'), // ASSIGNED | PICKED_UP | ON_THE_WAY | DELIVERED
    pickedUpAt: timestamp('picked_up_at'),
    deliveredAt: timestamp('delivered_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('deliveries_courier_idx').on(table.courierId)],
);

export const courierLocations = pgTable(
  'courier_locations',
  {
    id: serial('id').primaryKey(),
    courierId: integer('courier_id')
      .notNull()
      .references(() => couriers.id, { onDelete: 'cascade' }),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    heading: doublePrecision('heading').default(0),
    speedKmh: doublePrecision('speed_kmh').default(0),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (table) => [index('courier_loc_courier_idx').on(table.courierId, table.recordedAt)],
);

// 8. Financial Ledger: Payments, Refunds, Commissions, Settlements
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    method: text('method').notNull(), // COD | CARD_GATEWAY
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('SAR'),
    status: text('status').notNull().default('PENDING'), // PENDING | AUTHORIZED | CAPTURED | FAILED | REFUNDED
    gatewayRef: text('gateway_ref').default(''),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('payments_order_idx').on(table.orderId)],
);

export const refunds = pgTable(
  'refunds',
  {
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
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
);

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
    merchantId: integer('merchant_id')
      .notNull()
      .references(() => merchants.id),
    periodStart: timestamp('period_start').notNull(),
    periodEnd: timestamp('period_end').notNull(),
    totalGross: numeric('total_gross', { precision: 12, scale: 2 }).notNull(),
    totalCommission: numeric('total_commission', { precision: 12, scale: 2 }).notNull(),
    netPayout: numeric('net_payout', { precision: 12, scale: 2 }).notNull(),
    status: text('status').notNull().default('PENDING'), // PENDING | PAID
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('settlements_merchant_idx').on(table.merchantId)],
);

// 9. Coupons, Promotions, Reviews, Notifications, Support Tickets, Audit Logs, Platform Settings
export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').notNull(), // PERCENT | FIXED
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
  titleAr: text('title_ar').notNull(),
  titleEn: text('title_en').notNull(),
  subtitleAr: text('subtitle_ar').notNull(),
  subtitleEn: text('subtitle_en').notNull(),
  merchantId: integer('merchant_id').references(() => merchants.id, { onDelete: 'set null' }),
  bannerUrl: text('banner_url').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .notNull()
    .unique()
    .references(() => orders.id, { onDelete: 'cascade' }),
  customerId: integer('customer_id')
    .notNull()
    .references(() => customers.id),
  merchantId: integer('merchant_id')
    .notNull()
    .references(() => merchants.id),
  courierId: integer('courier_id').references(() => couriers.id),
  merchantRating: integer('merchant_rating').notNull(),
  courierRating: integer('courier_rating').default(5),
  comment: text('comment').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    titleAr: text('title_ar').notNull(),
    titleEn: text('title_en').notNull(),
    bodyAr: text('body_ar').notNull(),
    bodyEn: text('body_en').notNull(),
    type: text('type').notNull().default('ORDER'), // ORDER | SYSTEM | FINANCE
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_profile_idx').on(table.profileId)],
);

export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
  contactName: text('contact_name').notNull().default(''),
  contactEmail: text('contact_email').notNull().default(''),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  priority: text('priority').notNull().default('NORMAL'), // LOW | NORMAL | HIGH | URGENT
  status: text('status').notNull().default('OPEN'), // OPEN | IN_PROGRESS | RESOLVED
  assignedTo: integer('assigned_to').references(() => profiles.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id),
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
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Drizzle Relations
export const profilesRelations = relations(profiles, ({ one }) => ({
  role: one(roles, {
    fields: [profiles.roleId],
    references: [roles.id],
  }),
}));

export const merchantsRelations = relations(merchants, ({ many, one }) => ({
  owner: one(profiles, {
    fields: [merchants.ownerProfileId],
    references: [profiles.id],
  }),
  branches: many(branches),
  categories: many(categories),
  products: many(products),
}));

export const ordersRelations = relations(orders, ({ many, one }) => ({
  items: many(orderItems),
  history: many(orderStatusHistory),
  merchant: one(merchants, {
    fields: [orders.merchantId],
    references: [merchants.id],
  }),
  branch: one(branches, {
    fields: [orders.branchId],
    references: [branches.id],
  }),
}));
