import { and, count, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  branches,
  categories,
  coupons,
  deliveryZones,
  merchants,
  permissions,
  platformSettings,
  products,
  promotions,
  rolePermissions,
  roles,
  stores,
  users,
} from '../db/schema.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runIdempotentSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runIdempotentSeed(): Promise<void> {
  await db.transaction(async (tx) => {
    // 1. Ensure all standard RBAC roles exist
    const roleSeed = [
      { code: 'CUSTOMER', nameAr: 'عميل', nameEn: 'Customer', description: 'Customer ordering via Web or MAWASIL CUSTOMER Android app' },
      { code: 'DRIVER', nameAr: 'مندوب توصيل', nameEn: 'Driver', description: 'Field driver operating MAWASIL DRIVER Android app' },
      { code: 'MERCHANT', nameAr: 'تاجر', nameEn: 'Merchant', description: 'Store owner operating MAWASIL MERCHANT portal' },
      { code: 'MERCHANT_STAFF', nameAr: 'موظف متجر', nameEn: 'Merchant Staff', description: 'Store operations staff member' },
      { code: 'ADMIN', nameAr: 'مشرف عمليات', nameEn: 'Operations Admin', description: 'Platform operations administrator' },
      { code: 'SUPER_ADMIN', nameAr: 'المدير العام', nameEn: 'Super Admin', description: 'Full platform governance' },
    ];
    for (const roleItem of roleSeed) {
      await tx.insert(roles).values(roleItem).onConflictDoNothing({ target: roles.code });
    }

    const allRoles = await tx.select().from(roles);
    const roleByCode = Object.fromEntries(allRoles.map((r) => [r.code, r]));

    // 2. Ensure core permissions exist
    const permSeed = [
      { code: 'orders.create', module: 'orders', description: 'Create customer orders' },
      { code: 'orders.merchant_manage', module: 'orders', description: 'Manage incoming store orders' },
      { code: 'orders.driver_deliver', module: 'deliveries', description: 'Accept and deliver driver tasks' },
      { code: 'finance.refund', module: 'finance', description: 'Process refunds and settlements' },
      { code: 'admin.full_control', module: 'admin', description: 'Full administrative governance' },
    ];
    for (const perm of permSeed) {
      await tx.insert(permissions).values(perm).onConflictDoNothing({ target: permissions.code });
    }
    const allPerms = await tx.select().from(permissions);
    const permByCode = Object.fromEntries(allPerms.map((p) => [p.code, p]));

    const rolePermPairs: Array<[string, string]> = [
      ['CUSTOMER', 'orders.create'],
      ['MERCHANT', 'orders.merchant_manage'],
      ['MERCHANT_STAFF', 'orders.merchant_manage'],
      ['DRIVER', 'orders.driver_deliver'],
      ['ADMIN', 'orders.merchant_manage'],
      ['ADMIN', 'orders.driver_deliver'],
      ['ADMIN', 'finance.refund'],
      ['SUPER_ADMIN', 'orders.create'],
      ['SUPER_ADMIN', 'orders.merchant_manage'],
      ['SUPER_ADMIN', 'orders.driver_deliver'],
      ['SUPER_ADMIN', 'finance.refund'],
      ['SUPER_ADMIN', 'admin.full_control'],
    ];

    for (const [rCode, pCode] of rolePermPairs) {
      const r = roleByCode[rCode];
      const p = permByCode[pCode];
      if (r && p) {
        await tx
          .insert(rolePermissions)
          .values({ roleId: r.id, permissionId: p.id })
          .onConflictDoNothing();
      }
    }

    // 3. Seed Delivery Zones (Real Riyadh coverage areas)
    const zoneCount = await tx.select({ value: count() }).from(deliveryZones);
    if ((zoneCount[0]?.value ?? 0) === 0) {
      await tx.insert(deliveryZones).values([
        {
          nameAr: 'وسط الرياض والعليا',
          nameEn: 'Central Riyadh & Olaya',
          city: 'الرياض',
          centerLat: 24.7115,
          centerLng: 46.6745,
          radiusKm: 18,
          baseFee: '9.00',
          perKmFee: '1.50',
          isActive: true,
        },
        {
          nameAr: 'شمال الرياض وحطين',
          nameEn: 'North Riyadh & Hittin',
          city: 'الرياض',
          centerLat: 24.7648,
          centerLng: 46.6406,
          radiusKm: 20,
          baseFee: '10.00',
          perKmFee: '1.50',
          isActive: true,
        },
        {
          nameAr: 'شرق الرياض',
          nameEn: 'East Riyadh',
          city: 'الرياض',
          centerLat: 24.7322,
          centerLng: 46.7748,
          radiusKm: 18,
          baseFee: '9.00',
          perKmFee: '1.50',
          isActive: true,
        },
      ]);
    }
    const existingZones = await tx.select().from(deliveryZones);
    const centralZoneId = existingZones[0]?.id ?? null;

    // 4. Ensure Super Admin account exists in users (password claimed securely on first run or Firebase OAuth)
    if (roleByCode['SUPER_ADMIN']) {
      await tx
        .insert(users)
        .values({
          email: 'saeed.mamri2017@gmail.com',
          fullName: 'سعيد المعمري — المدير العام',
          phone: '+966500000001',
          roleId: roleByCode['SUPER_ADMIN'].id,
          preferredLang: 'ar',
          isActive: true,
        })
        .onConflictDoNothing({ target: users.email });
    }

    // 5. Ensure default system merchant owner exists for initial public stores if needed
    const merchantRole = roleByCode['MERCHANT'];
    if (merchantRole) {
      await tx
        .insert(users)
        .values({
          email: 'partners@mawasil.sa',
          fullName: 'شركاء مواصل المعتمدون',
          phone: '+966500000002',
          roleId: merchantRole.id,
          preferredLang: 'ar',
          isActive: true,
        })
        .onConflictDoNothing({ target: users.email });
    }
    const [defaultMerchantUser] = await tx
      .select()
      .from(users)
      .where(eq(users.email, 'partners@mawasil.sa'))
      .limit(1);

    // 6. Migrate existing v1 merchants/branches into stores or seed 4 flagship stores cleanly
    const existingStores = await tx.select().from(stores);
    if (existingStores.length === 0) {
      const existingMerchants = await tx.select().from(merchants);
      if (existingMerchants.length > 0) {
        const existingBranches = await tx.select().from(branches);
        for (const m of existingMerchants) {
          if (!m.ownerUserId && defaultMerchantUser) {
            await tx.update(merchants).set({ ownerUserId: defaultMerchantUser.id }).where(eq(merchants.id, m.id));
          }
          const b = existingBranches.find((br) => br.merchantId === m.id);
          const [createdStore] = await tx
            .insert(stores)
            .values({
              merchantId: m.id,
              zoneId: centralZoneId,
              nameAr: m.nameAr,
              nameEn: m.nameEn,
              slug: m.slug,
              type: m.type,
              descriptionAr: m.descriptionAr,
              descriptionEn: m.descriptionEn,
              imageUrl: m.imageUrl,
              addressText: b?.addressText ?? 'الرياض، حي العليا',
              city: b?.city ?? 'الرياض',
              lat: b?.lat ?? 24.7115,
              lng: b?.lng ?? 46.6745,
              workingHours: b?.workingHours ?? '08:00 - 23:59',
              deliveryRadiusKm: b?.deliveryRadiusKm ?? 18,
              minOrderAmount: b?.minOrderAmount ?? '15.00',
              deliveryFee: b?.deliveryFee ?? '9.00',
              prepTimeMins: b?.prepTimeMins ?? 20,
              isOpen: m.isOpen,
              ratingAvg: m.ratingAvg,
            })
            .onConflictDoNothing({ target: stores.slug })
            .returning();

          if (createdStore) {
            await tx
              .update(categories)
              .set({ storeId: createdStore.id })
              .where(eq(categories.merchantId, m.id));
            await tx
              .update(products)
              .set({ storeId: createdStore.id })
              .where(eq(products.merchantId, m.id));
          }
        }
      } else if (defaultMerchantUser) {
        const [mGrill, mCafe, mMart, mPharm] = await tx
          .insert(merchants)
          .values([
            {
              ownerUserId: defaultMerchantUser.id,
              nameAr: 'مشاوي الرياض الأصيلة',
              nameEn: 'Riyadh Grill House',
              businessNameAr: 'شركة مشاوي الرياض الأصيلة',
              businessNameEn: 'Riyadh Grill House Co.',
              crNumber: '1010554433',
              slug: 'riyadh-grill-house',
              type: 'restaurant',
              descriptionAr: 'مشويات على الفحم وشاورما شامية تُحضّر طازجة عند الطلب.',
              descriptionEn: 'Charcoal-grilled kebabs and Levantine shawarma prepared fresh to order.',
              imageUrl: '/src/assets/images/store_riyadh_grill_1797203239927.jpg',
              commissionRateBps: 1500,
              verificationStatus: 'APPROVED',
              isOpen: true,
              ratingAvg: '4.90',
            },
            {
              ownerUserId: defaultMerchantUser.id,
              nameAr: 'مقهى النخيل المختص',
              nameEn: 'Al Nakheel Specialty Cafe',
              businessNameAr: 'مؤسسة النخيل للقهوة المختصة',
              businessNameEn: 'Al Nakheel Specialty Roastery',
              crNumber: '1010667788',
              slug: 'al-nakheel-cafe',
              type: 'restaurant',
              descriptionAr: 'قهوة مختصة محمصة محلياً ولاتيه الهيل والزعفران.',
              descriptionEn: 'Locally roasted specialty coffee, cardamom lattes, and pistachio pastries.',
              imageUrl: '/src/assets/images/store_alnakheel_cafe_1797203239221.jpg',
              commissionRateBps: 1400,
              verificationStatus: 'APPROVED',
              isOpen: true,
              ratingAvg: '4.85',
            },
            {
              ownerUserId: defaultMerchantUser.id,
              nameAr: 'سوق طازج المركزي',
              nameEn: 'Tazaj Fresh Market',
              businessNameAr: 'أسواق طازج التجارية',
              businessNameEn: 'Tazaj Markets Ltd.',
              crNumber: '1010778899',
              slug: 'tazaj-fresh-market',
              type: 'grocery',
              descriptionAr: 'خضروات عضوية ومخابز يومية ومستلزمات المنزل.',
              descriptionEn: 'Organic produce, artisan bakery, and daily home essentials.',
              imageUrl: '/src/assets/images/store_fresh_mart_1797203241139.jpg',
              commissionRateBps: 1200,
              verificationStatus: 'APPROVED',
              isOpen: true,
              ratingAvg: '4.80',
            },
            {
              ownerUserId: defaultMerchantUser.id,
              nameAr: 'صيدلية الشفاء الحديثة',
              nameEn: 'Al Shifa Modern Pharmacy',
              businessNameAr: 'مجموعة صيدليات الشفاء',
              businessNameEn: 'Al Shifa Pharmacy Group',
              crNumber: '1010990011',
              slug: 'al-shifa-pharmacy',
              type: 'pharmacy',
              descriptionAr: 'فيتامينات ومنتجات العناية بالبشرة المعتمدة على مدار الساعة.',
              descriptionEn: '24/7 vitamins, wellness care, and dermatologist-approved skincare.',
              imageUrl: '/src/assets/images/store_shifa_pharmacy_1797203241013.jpg',
              commissionRateBps: 1000,
              verificationStatus: 'APPROVED',
              isOpen: true,
              ratingAvg: '4.95',
            },
          ])
          .returning();

        const insertedStores = await tx
          .insert(stores)
          .values([
            {
              merchantId: mGrill.id,
              zoneId: centralZoneId,
              nameAr: mGrill.nameAr,
              nameEn: mGrill.nameEn,
              slug: mGrill.slug,
              type: mGrill.type,
              descriptionAr: mGrill.descriptionAr,
              descriptionEn: mGrill.descriptionEn,
              imageUrl: mGrill.imageUrl,
              addressText: 'شارع التحلية، حي العليا، الرياض',
              city: 'الرياض',
              lat: 24.7115,
              lng: 46.6745,
              workingHours: '11:00 - 02:00',
              deliveryRadiusKm: 20,
              minOrderAmount: '25.00',
              deliveryFee: '9.00',
              prepTimeMins: 20,
              isOpen: true,
              ratingAvg: '4.90',
            },
            {
              merchantId: mCafe.id,
              zoneId: centralZoneId,
              nameAr: mCafe.nameAr,
              nameEn: mCafe.nameEn,
              slug: mCafe.slug,
              type: mCafe.type,
              descriptionAr: mCafe.descriptionAr,
              descriptionEn: mCafe.descriptionEn,
              imageUrl: mCafe.imageUrl,
              addressText: 'طريق الأمير سلطان، السليمانية، الرياض',
              city: 'الرياض',
              lat: 24.7042,
              lng: 46.6968,
              workingHours: '06:30 - 00:00',
              deliveryRadiusKm: 18,
              minOrderAmount: '15.00',
              deliveryFee: '7.00',
              prepTimeMins: 12,
              isOpen: true,
              ratingAvg: '4.85',
            },
            {
              merchantId: mMart.id,
              zoneId: centralZoneId,
              nameAr: mMart.nameAr,
              nameEn: mMart.nameEn,
              slug: mMart.slug,
              type: mMart.type,
              descriptionAr: mMart.descriptionAr,
              descriptionEn: mMart.descriptionEn,
              imageUrl: mMart.imageUrl,
              addressText: 'حي حطين، الرياض',
              city: 'الرياض',
              lat: 24.7568,
              lng: 46.6122,
              workingHours: '07:00 - 01:00',
              deliveryRadiusKm: 25,
              minOrderAmount: '30.00',
              deliveryFee: '10.00',
              prepTimeMins: 15,
              isOpen: true,
              ratingAvg: '4.80',
            },
            {
              merchantId: mPharm.id,
              zoneId: centralZoneId,
              nameAr: mPharm.nameAr,
              nameEn: mPharm.nameEn,
              slug: mPharm.slug,
              type: mPharm.type,
              descriptionAr: mPharm.descriptionAr,
              descriptionEn: mPharm.descriptionEn,
              imageUrl: mPharm.imageUrl,
              addressText: 'طريق الإمام سعود، النخيل، الرياض',
              city: 'الرياض',
              lat: 24.7385,
              lng: 46.6395,
              workingHours: '24/7',
              deliveryRadiusKm: 25,
              minOrderAmount: '20.00',
              deliveryFee: '8.00',
              prepTimeMins: 10,
              isOpen: true,
              ratingAvg: '4.95',
            },
          ])
          .returning();

        const [sGrill, sCafe, sMart, sPharm] = insertedStores;
        const [cGrill, cCafe, cMart, cPharm] = await tx
          .insert(categories)
          .values([
            { merchantId: mGrill.id, storeId: sGrill.id, nameAr: 'المشويات والشاورما', nameEn: 'Grills & Shawarma', slug: 'grills-shawarma', sortOrder: 1 },
            { merchantId: mCafe.id, storeId: sCafe.id, nameAr: 'القهوة والحلويات', nameEn: 'Coffee & Pastries', slug: 'coffee-pastries', sortOrder: 1 },
            { merchantId: mMart.id, storeId: sMart.id, nameAr: 'المقاضي الطازجة', nameEn: 'Fresh Market', slug: 'fresh-market', sortOrder: 1 },
            { merchantId: mPharm.id, storeId: sPharm.id, nameAr: 'العناية الصحية', nameEn: 'Wellness Care', slug: 'wellness-care', sortOrder: 1 },
          ])
          .returning();

        await tx.insert(products).values([
          {
            merchantId: mGrill.id,
            storeId: sGrill.id,
            categoryId: cGrill.id,
            nameAr: 'صحن مشويات الرياض المشكل',
            nameEn: 'Riyadh Signature Mixed Grill',
            descriptionAr: 'أسياخ لحم تكا وكباب حلبي وشيش طاووق مع خبز الصاج والحمص.',
            descriptionEn: 'Lamb tikka, Aleppo kebab, and shish tawook skewers with saj bread.',
            price: '68.00',
            compareAtPrice: '78.00',
            imageUrl: '/src/assets/images/store_riyadh_grill_1797203239927.jpg',
            optionsJson: [{ id: 'extra-skewer', nameAr: 'سيخ كباب إضافي', nameEn: 'Extra Kebab Skewer', priceDelta: 16 }],
            stockQty: 80,
            isAvailable: true,
          },
          {
            merchantId: mGrill.id,
            storeId: sGrill.id,
            categoryId: cGrill.id,
            nameAr: 'بوكس شاورما دجاج عربي',
            nameEn: 'Levantine Chicken Shawarma Box',
            descriptionAr: 'شاورما دجاج مشوية بالخبز المحمص مع الثوم والبطاطس المتبلة.',
            descriptionEn: 'Toasted flatbread chicken shawarma with garlic dip and spiced fries.',
            price: '36.00',
            imageUrl: '/src/assets/images/product_shawarma_box_1797203242660.jpg',
            optionsJson: [{ id: 'double-meat', nameAr: 'دجاج مضاعف', nameEn: 'Double Chicken', priceDelta: 10 }],
            stockQty: 120,
            isAvailable: true,
          },
          {
            merchantId: mCafe.id,
            storeId: sCafe.id,
            categoryId: cCafe.id,
            nameAr: 'لاتيه الهيل والزعفران',
            nameEn: 'Cardamom & Saffron Latte',
            descriptionAr: 'إسبريسو مزدوج محمص حديثاً مع حليب مبخر ونكهة الهيل الطبيعي.',
            descriptionEn: 'Fresh double espresso with steamed milk and green cardamom.',
            price: '24.00',
            imageUrl: '/src/assets/images/store_alnakheel_cafe_1797203239221.jpg',
            optionsJson: [{ id: 'oat-milk', nameAr: 'حليب شوفان عضوي', nameEn: 'Organic Oat Milk', priceDelta: 4 }],
            stockQty: 100,
            isAvailable: true,
          },
          {
            merchantId: mMart.id,
            storeId: sMart.id,
            categoryId: cMart.id,
            nameAr: 'سلة الخيرات العضوية والزيت البكر',
            nameEn: 'Organic Produce & Olive Oil Basket',
            descriptionAr: 'خضروات موسمية وخبز طازج وزيت زيتون بكر ممتاز.',
            descriptionEn: 'Seasonal organic produce, sourdough loaf, and extra virgin olive oil.',
            price: '92.00',
            imageUrl: '/src/assets/images/store_fresh_mart_1797203241139.jpg',
            optionsJson: [],
            stockQty: 60,
            isAvailable: true,
          },
          {
            merchantId: mPharm.id,
            storeId: sPharm.id,
            categoryId: cPharm.id,
            nameAr: 'مجموعة سيروم فيتامين سي والترطيب',
            nameEn: 'Botanical Vitamin C & Hydration Kit',
            descriptionAr: 'تركيبة صيدلانية لطيفة للعناية اليومية وإشراقة البشرة.',
            descriptionEn: 'Gentle apothecary formula for daily skin barrier support.',
            price: '135.00',
            imageUrl: '/src/assets/images/store_shifa_pharmacy_1797203241013.jpg',
            optionsJson: [],
            stockQty: 45,
            isAvailable: true,
          },
        ]);
      }
    }

    // Backfill categories/products missing storeId if any
    const currentStores = await tx.select().from(stores);
    for (const s of currentStores) {
      await tx
        .update(categories)
        .set({ storeId: s.id })
        .where(and(isNull(categories.storeId), eq(categories.merchantId, s.merchantId)));
      await tx
        .update(products)
        .set({ storeId: s.id })
        .where(and(isNull(products.storeId), eq(products.merchantId, s.merchantId)));
    }

    // 7. Ensure Coupons & Platform Settings
    await tx
      .insert(coupons)
      .values({
        code: 'MAWASIL20',
        discountType: 'PERCENT',
        discountValue: '20.00',
        minOrderAmount: '40.00',
        maxDiscount: '35.00',
        usageLimit: 1000,
        usedCount: 0,
        expiresAt: new Date('2029-12-31T23:59:59Z'),
        isActive: true,
      })
      .onConflictDoNothing({ target: coupons.code });

    const promoCount = await tx.select({ value: count() }).from(promotions);
    if ((promoCount[0]?.value ?? 0) === 0 && currentStores[0]) {
      await tx.insert(promotions).values({
        titleAr: 'خصم 20% عبر كود MAWASIL20',
        titleEn: '20% Off Orders Over 40 SAR with MAWASIL20',
        subtitleAr: 'يسري على جميع المتاجر المعتمدة في منظومة مواصل الذهبية',
        subtitleEn: 'Valid across approved stores in the MAWASIL GOLD ecosystem',
        merchantId: currentStores[0].merchantId,
        storeId: currentStores[0].id,
        bannerUrl: '/src/assets/images/hero_mawasil_delivery_1797203239677.jpg',
        isActive: true,
      });
    }

    await tx
      .insert(platformSettings)
      .values({
        key: 'delivery_defaults',
        valueJson: {
          baseDeliveryFeeSar: 9,
          extraPerKmSar: 1.5,
          defaultCommissionBps: 1500,
          driverOfferTimeoutSec: 90,
          defaultCity: 'الرياض',
          supportPhone: '920001122',
        },
      })
      .onConflictDoNothing({ target: platformSettings.key });
  });
}
