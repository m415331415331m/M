import { count } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  addresses,
  auditLogs,
  branches,
  categories,
  commissions,
  coupons,
  courierLocations,
  couriers,
  customers,
  deliveries,
  documents,
  inventory,
  merchants,
  notifications,
  orderItems,
  orderStatusHistory,
  orders,
  payments,
  permissions,
  platformSettings,
  products,
  profiles,
  promotions,
  reviews,
  rolePermissions,
  roles,
  settlements,
  supportTickets,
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
  const existingRoles = await db.select({ value: count() }).from(roles);
  if ((existingRoles[0]?.value ?? 0) > 0) {
    return;
  }

  await db.transaction(async (tx) => {
    const doubleCheck = await tx.select({ value: count() }).from(roles);
    if ((doubleCheck[0]?.value ?? 0) > 0) {
      return;
    }

    // 1. Seed Roles
    const insertedRoles = await tx
      .insert(roles)
      .values([
        { code: 'CUSTOMER', nameAr: 'عميل', nameEn: 'Customer', description: 'End consumer ordering from stores' },
        { code: 'COURIER', nameAr: 'مندوب توصيل', nameEn: 'Courier', description: 'Field delivery partner' },
        { code: 'MERCHANT', nameAr: 'تاجر', nameEn: 'Merchant', description: 'Restaurant or store operator' },
        { code: 'ADMIN', nameAr: 'مشرف عمليات', nameEn: 'Operations Admin', description: 'Platform operations manager' },
        { code: 'SUPER_ADMIN', nameAr: 'المدير العام', nameEn: 'Super Admin', description: 'Full enterprise control' },
      ])
      .returning();

    const roleByCode = Object.fromEntries(insertedRoles.map((r) => [r.code, r]));

    // 2. Seed Permissions
    const insertedPerms = await tx
      .insert(permissions)
      .values([
        { code: 'orders.create', module: 'orders', description: 'Place customer orders' },
        { code: 'orders.merchant_manage', module: 'orders', description: 'Accept and prepare store orders' },
        { code: 'orders.courier_deliver', module: 'deliveries', description: 'Claim and complete deliveries' },
        { code: 'finance.refund', module: 'finance', description: 'Issue verified payment refunds' },
        { code: 'admin.full_control', module: 'admin', description: 'Approve merchants, couriers, and settings' },
      ])
      .returning();

    await tx.insert(rolePermissions).values([
      { roleId: roleByCode['CUSTOMER'].id, permissionId: insertedPerms[0].id },
      { roleId: roleByCode['MERCHANT'].id, permissionId: insertedPerms[1].id },
      { roleId: roleByCode['COURIER'].id, permissionId: insertedPerms[2].id },
      { roleId: roleByCode['SUPER_ADMIN'].id, permissionId: insertedPerms[0].id },
      { roleId: roleByCode['SUPER_ADMIN'].id, permissionId: insertedPerms[1].id },
      { roleId: roleByCode['SUPER_ADMIN'].id, permissionId: insertedPerms[2].id },
      { roleId: roleByCode['SUPER_ADMIN'].id, permissionId: insertedPerms[3].id },
      { roleId: roleByCode['SUPER_ADMIN'].id, permissionId: insertedPerms[4].id },
    ]);

    // 3. Seed System Operational Profiles
    const [adminProfile, merchantProfile1, merchantProfile2, courierProfile1, courierProfile2, customerProfile] =
      await tx
        .insert(profiles)
        .values([
          {
            uid: 'system-super-admin',
            email: 'ops@mawasil.sa',
            fullName: 'سعيد المعمري — الإدارة العليا',
            phone: '+966500000001',
            roleId: roleByCode['SUPER_ADMIN'].id,
            preferredLang: 'ar',
          },
          {
            uid: 'system-merchant-1',
            email: 'partners@riyadhgrill.sa',
            fullName: 'إدارة مشاوي الرياض',
            phone: '+966500000002',
            roleId: roleByCode['MERCHANT'].id,
            preferredLang: 'ar',
          },
          {
            uid: 'system-merchant-2',
            email: 'partners@tazajmart.sa',
            fullName: 'إدارة سوق طازج والشفاء',
            phone: '+966500000003',
            roleId: roleByCode['MERCHANT'].id,
            preferredLang: 'ar',
          },
          {
            uid: 'system-courier-1',
            email: 'fahad.courier@mawasil.sa',
            fullName: 'فهد القحطاني',
            phone: '+966551122334',
            roleId: roleByCode['COURIER'].id,
            preferredLang: 'ar',
          },
          {
            uid: 'system-courier-2',
            email: 'omar.courier@mawasil.sa',
            fullName: 'عمر الدوسري',
            phone: '+966559988776',
            roleId: roleByCode['COURIER'].id,
            preferredLang: 'ar',
          },
          {
            uid: 'system-customer-1',
            email: 'noura.customer@mawasil.sa',
            fullName: 'نورة العتيبي',
            phone: '+966543322110',
            roleId: roleByCode['CUSTOMER'].id,
            preferredLang: 'ar',
          },
        ])
        .returning();

    // 4. Seed Customer & Addresses
    const [seedCustomer] = await tx
      .insert(customers)
      .values({
        profileId: customerProfile.id,
        loyaltyPoints: 420,
      })
      .returning();

    const [addr1] = await tx
      .insert(addresses)
      .values([
        {
          customerId: seedCustomer.id,
          label: 'المنزل — حي العليا',
          city: 'الرياض',
          district: 'العليا',
          street: 'طريق الأمير محمد بن عبدالعزيز (التحلية)',
          building: 'مبنى 14، الدور 3',
          lat: 24.7005,
          lng: 46.6845,
          isDefault: true,
        },
        {
          customerId: seedCustomer.id,
          label: 'المكتب — مركز الملك عبدالله المالي',
          city: 'الرياض',
          district: 'العقيق',
          street: 'طريق الملك فهد',
          building: 'برج الأعمال 4',
          lat: 24.7648,
          lng: 46.6406,
          isDefault: false,
        },
      ])
      .returning();

    // 5. Seed Merchants & Branches
    const [mGrill, mCafe, mMart, mPharm] = await tx
      .insert(merchants)
      .values([
        {
          ownerProfileId: merchantProfile1.id,
          nameAr: 'مشاوي الرياض الأصيلة',
          nameEn: 'Riyadh Grill House',
          slug: 'riyadh-grill-house',
          type: 'restaurant',
          descriptionAr: 'مشويات على الفحم، شاورما شامية، ومقبلات طازجة تُحضّر عند الطلب.',
          descriptionEn: 'Charcoal-grilled kebabs, Levantine shawarma, and freshly prepared mezze.',
          imageUrl: '/src/assets/images/store_riyadh_grill_1797203239927.jpg',
          commissionRateBps: 1500,
          verificationStatus: 'APPROVED',
          isOpen: true,
          ratingAvg: '4.90',
        },
        {
          ownerProfileId: merchantProfile1.id,
          nameAr: 'مقهى النخيل المختص',
          nameEn: 'Al Nakheel Specialty Cafe',
          slug: 'al-nakheel-cafe',
          type: 'restaurant',
          descriptionAr: 'قهوة مختصة محمصة محلياً، لاتيه الهيل، وحلويات الفستق الفاخرة.',
          descriptionEn: 'Locally roasted specialty coffee, cardamom lattes, and pistachio pastries.',
          imageUrl: '/src/assets/images/store_alnakheel_cafe_1797203239221.jpg',
          commissionRateBps: 1400,
          verificationStatus: 'APPROVED',
          isOpen: true,
          ratingAvg: '4.85',
        },
        {
          ownerProfileId: merchantProfile2.id,
          nameAr: 'سوق طازج المركزي',
          nameEn: 'Tazaj Fresh Market',
          slug: 'tazaj-fresh-market',
          type: 'grocery',
          descriptionAr: 'خضروات عضوية، مخابز حرفية، زيوت بكر ومستلزمات المنزل اليومية.',
          descriptionEn: 'Organic produce, artisan bakery, cold-pressed oils, and daily essentials.',
          imageUrl: '/src/assets/images/store_fresh_mart_1797203241139.jpg',
          commissionRateBps: 1200,
          verificationStatus: 'APPROVED',
          isOpen: true,
          ratingAvg: '4.80',
        },
        {
          ownerProfileId: merchantProfile2.id,
          nameAr: 'صيدلية الشفاء الحديثة',
          nameEn: 'Al Shifa Modern Pharmacy',
          slug: 'al-shifa-pharmacy',
          type: 'pharmacy',
          descriptionAr: 'رعاية صحية متكاملة، فيتامينات، ومنتجات العناية بالبشرة المعتمدة.',
          descriptionEn: 'Comprehensive wellness, vitamins, and dermatologist-approved skincare.',
          imageUrl: '/src/assets/images/store_shifa_pharmacy_1797203241013.jpg',
          commissionRateBps: 1000,
          verificationStatus: 'APPROVED',
          isOpen: true,
          ratingAvg: '4.95',
        },
      ])
      .returning();

    const [bGrill, bCafe, bMart, bPharm] = await tx
      .insert(branches)
      .values([
        {
          merchantId: mGrill.id,
          nameAr: 'فرع العليا الرئيسي',
          nameEn: 'Olaya Flagship Branch',
          addressText: 'شارع التحلية، حي العليا، الرياض',
          city: 'الرياض',
          lat: 24.7115,
          lng: 46.6745,
          workingHours: '11:00 - 02:00',
          deliveryRadiusKm: 20,
          minOrderAmount: '25.00',
          deliveryFee: '9.00',
          prepTimeMins: 20,
          isActive: true,
        },
        {
          merchantId: mCafe.id,
          nameAr: 'فرع السليمانية',
          nameEn: 'Sulaimaniyah Branch',
          addressText: 'طريق الأمير سلطان، السليمانية، الرياض',
          city: 'الرياض',
          lat: 24.7042,
          lng: 46.6968,
          workingHours: '06:30 - 00:00',
          deliveryRadiusKm: 18,
          minOrderAmount: '15.00',
          deliveryFee: '7.00',
          prepTimeMins: 12,
          isActive: true,
        },
        {
          merchantId: mMart.id,
          nameAr: 'فرع حطين المركز',
          nameEn: 'Hittin Central Branch',
          addressText: 'البوليفارد، حي حطين، الرياض',
          city: 'الرياض',
          lat: 24.7568,
          lng: 46.6122,
          workingHours: '07:00 - 01:00',
          deliveryRadiusKm: 25,
          minOrderAmount: '30.00',
          deliveryFee: '10.00',
          prepTimeMins: 15,
          isActive: true,
        },
        {
          merchantId: mPharm.id,
          nameAr: 'فرع النخيل 24 ساعة',
          nameEn: 'Al Nakheel 24/7 Branch',
          addressText: 'طريق الإمام سعود، النخيل، الرياض',
          city: 'الرياض',
          lat: 24.7385,
          lng: 46.6395,
          workingHours: '24/7',
          deliveryRadiusKm: 25,
          minOrderAmount: '20.00',
          deliveryFee: '8.00',
          prepTimeMins: 10,
          isActive: true,
        },
      ])
      .returning();

    // 6. Seed Categories & Products
    const [cGrillMains, cGrillWraps, cCafeCoffee, cCafeSweets, cMartProduce, cPharmCare] = await tx
      .insert(categories)
      .values([
        { merchantId: mGrill.id, nameAr: 'أطباق المشويات', nameEn: 'Charcoal Grills', slug: 'charcoal-grills', sortOrder: 1 },
        { merchantId: mGrill.id, nameAr: 'ساندوتشات وبوكسات', nameEn: 'Wraps & Boxes', slug: 'wraps-boxes', sortOrder: 2 },
        { merchantId: mCafe.id, nameAr: 'القهوة المختصة', nameEn: 'Specialty Coffee', slug: 'specialty-coffee', sortOrder: 1 },
        { merchantId: mCafe.id, nameAr: 'الحلويات والمخبوزات', nameEn: 'Pastries & Dates', slug: 'pastries', sortOrder: 2 },
        { merchantId: mMart.id, nameAr: 'المنتجات الطازجة', nameEn: 'Fresh Groceries', slug: 'fresh-groceries', sortOrder: 1 },
        { merchantId: mPharm.id, nameAr: 'العناية والفيتامينات', nameEn: 'Wellness & Skincare', slug: 'wellness-skincare', sortOrder: 1 },
      ])
      .returning();

    const insertedProducts = await tx
      .insert(products)
      .values([
        {
          merchantId: mGrill.id,
          categoryId: cGrillMains.id,
          nameAr: 'صحن مشويات الرياض المشكل',
          nameEn: 'Riyadh Signature Mixed Grill',
          descriptionAr: 'أسياخ لحم تكا وكباب حلبي وشيش طاووق مع خبز الصاج والحمص والسلطة.',
          descriptionEn: 'Lamb tikka, Aleppo kebab, and shish tawook skewers with saj bread and hummus.',
          price: '68.00',
          compareAtPrice: '78.00',
          imageUrl: '/src/assets/images/store_riyadh_grill_1797203239927.jpg',
          optionsJson: [
            { id: 'extra-skewer', nameAr: 'سيخ كباب إضافي', nameEn: 'Extra Kebab Skewer', priceDelta: 16 },
            { id: 'garlic-toum', nameAr: 'علبة ثومية محمصة', nameEn: 'Roasted Garlic Toum', priceDelta: 5 },
          ],
          isAvailable: true,
        },
        {
          merchantId: mGrill.id,
          categoryId: cGrillWraps.id,
          nameAr: 'بوكس شاورما دجاج عربي',
          nameEn: 'Levantine Chicken Shawarma Box',
          descriptionAr: 'شاورما دجاج مشوية بالخبز المحمص مع الثوم والبطاطس المتبلة والمخلل.',
          descriptionEn: 'Toasted flatbread chicken shawarma with garlic dip, pickles, and spiced fries.',
          price: '36.00',
          imageUrl: '/src/assets/images/product_shawarma_box_1797203242660.jpg',
          optionsJson: [
            { id: 'double-meat', nameAr: 'دجاج مضاعف', nameEn: 'Double Chicken', priceDelta: 10 },
            { id: 'cheddar-dip', nameAr: 'صوص جبن شيدر', nameEn: 'Cheddar Sauce', priceDelta: 6 },
          ],
          isAvailable: true,
        },
        {
          merchantId: mGrill.id,
          categoryId: cGrillMains.id,
          nameAr: 'وليمة كباب وأرز بالزعفران',
          nameEn: 'Saffron Rice & Kebab Feast',
          descriptionAr: 'أرز بسمتي بالزعفران والمكسرات مع مشويات الفحم والمشروب المنعش.',
          descriptionEn: 'Saffron basmati rice with roasted nuts, charcoal kebabs, and fresh pomegranate.',
          price: '84.00',
          imageUrl: '/src/assets/images/hero_mawasil_delivery_1797203239677.jpg',
          optionsJson: [
            { id: 'pomegranate-jug', nameAr: 'عصير رمان طازج إضافي', nameEn: 'Fresh Pomegranate Carafe', priceDelta: 18 },
          ],
          isAvailable: true,
        },
        {
          merchantId: mCafe.id,
          categoryId: cCafeCoffee.id,
          nameAr: 'لاتيه الهيل والزعفران',
          nameEn: 'Cardamom & Saffron Latte',
          descriptionAr: 'إسبريسو مزدوج محمص حديثاً مع حليب مبخر ونكهة الهيل الطبيعي.',
          descriptionEn: 'Freshly pulled double espresso with steamed milk and aromatic green cardamom.',
          price: '24.00',
          imageUrl: '/src/assets/images/store_alnakheel_cafe_1797203239221.jpg',
          optionsJson: [
            { id: 'oat-milk', nameAr: 'حليب شوفان عضوي', nameEn: 'Organic Oat Milk', priceDelta: 4 },
            { id: 'extra-shot', nameAr: 'شوت إسبريسو إضافي', nameEn: 'Extra Espresso Shot', priceDelta: 5 },
          ],
          isAvailable: true,
        },
        {
          merchantId: mCafe.id,
          categoryId: cCafeSweets.id,
          nameAr: 'صندوق بقلاوة الفستق والتمور',
          nameEn: 'Pistachio Baklava & Medjool Box',
          descriptionAr: 'تشكيلة بقلاوة مقرمشة بالفستق الحلبي مع تمر المجدول الفاخر.',
          descriptionEn: 'Crisp Aleppo pistachio baklava paired with hand-selected Medjool dates.',
          price: '48.00',
          imageUrl: '/src/assets/images/store_alnakheel_cafe_1797203239221.jpg',
          optionsJson: [{ id: 'gift-ribbon', nameAr: 'تغليف إهداء فاخر', nameEn: 'Luxury Gift Wrap', priceDelta: 8 }],
          isAvailable: true,
        },
        {
          merchantId: mMart.id,
          categoryId: cMartProduce.id,
          nameAr: 'سلة الخيرات العضوية والزيت البكر',
          nameEn: 'Organic Produce & Olive Oil Basket',
          descriptionAr: 'طماطم بلدية، تين طازج، خبز ساوردو مخبوز اليوم، وزيت زيتون بكر ممتاز.',
          descriptionEn: 'Heirloom tomatoes, fresh figs, daily baked sourdough, and extra virgin olive oil.',
          price: '92.00',
          imageUrl: '/src/assets/images/store_fresh_mart_1797203241139.jpg',
          optionsJson: [{ id: 'fresh-herbs', nameAr: 'حزمة نعناع وحبق عضوي', nameEn: 'Organic Mint & Basil Bundle', priceDelta: 9 }],
          isAvailable: true,
        },
        {
          merchantId: mPharm.id,
          categoryId: cPharmCare.id,
          nameAr: 'مجموعة سيروم فيتامين سي والترطيب',
          nameEn: 'Botanical Vitamin C & Hydration Kit',
          descriptionAr: 'تركيبة صيدلانية لطيفة للعناية اليومية وإشراقة البشرة.',
          descriptionEn: 'Gentle apothecary formula for daily skin barrier support and radiance.',
          price: '135.00',
          imageUrl: '/src/assets/images/store_shifa_pharmacy_1797203241013.jpg',
          optionsJson: [{ id: 'travel-pouch', nameAr: 'حقيبة عناية للسفر', nameEn: 'Travel Care Pouch', priceDelta: 12 }],
          isAvailable: true,
        },
      ])
      .returning();

    const branchByMerchant: Record<number, number> = {
      [mGrill.id]: bGrill.id,
      [mCafe.id]: bCafe.id,
      [mMart.id]: bMart.id,
      [mPharm.id]: bPharm.id,
    };

    await tx.insert(inventory).values(
      insertedProducts.map((p) => ({
        branchId: branchByMerchant[p.merchantId],
        productId: p.id,
        stockQty: 65,
        lowStockThreshold: 10,
      })),
    );

    // 7. Seed Couriers & Documents
    const [c1, c2] = await tx
      .insert(couriers)
      .values([
        {
          profileId: courierProfile1.id,
          vehicleType: 'MOTORCYCLE',
          plateNumber: 'أ ب ج 4821',
          nationalId: '1088442211',
          verificationStatus: 'APPROVED',
          isOnline: true,
          currentLat: 24.7068,
          currentLng: 46.6795,
          ratingAvg: '4.94',
          totalDeliveries: 318,
        },
        {
          profileId: courierProfile2.id,
          vehicleType: 'SEDAN',
          plateNumber: 'د هـ و 9012',
          nationalId: '1099331100',
          verificationStatus: 'APPROVED',
          isOnline: true,
          currentLat: 24.7255,
          currentLng: 46.6621,
          ratingAvg: '4.88',
          totalDeliveries: 194,
        },
      ])
      .returning();

    await tx.insert(documents).values([
      {
        ownerProfileId: merchantProfile1.id,
        entityType: 'MERCHANT',
        entityId: mGrill.id,
        docType: 'CR_LICENSE',
        fileUrl: 'https://docs.mawasil.sa/verified/cr-1010554433.pdf',
        status: 'APPROVED',
        reviewedBy: adminProfile.id,
      },
      {
        ownerProfileId: courierProfile1.id,
        entityType: 'COURIER',
        entityId: c1.id,
        docType: 'DRIVING_LICENSE',
        fileUrl: 'https://docs.mawasil.sa/verified/dl-1088442211.pdf',
        status: 'APPROVED',
        reviewedBy: adminProfile.id,
      },
    ]);

    // 8. Seed Coupons & Promotions
    await tx.insert(coupons).values([
      {
        code: 'MAWASIL20',
        discountType: 'PERCENT',
        discountValue: '20.00',
        minOrderAmount: '40.00',
        maxDiscount: '35.00',
        usageLimit: 1000,
        usedCount: 14,
        expiresAt: new Date('2028-12-31T23:59:59Z'),
        isActive: true,
      },
      {
        code: 'WELCOME15',
        discountType: 'FIXED',
        discountValue: '15.00',
        minOrderAmount: '50.00',
        maxDiscount: '15.00',
        usageLimit: 500,
        usedCount: 6,
        expiresAt: new Date('2028-12-31T23:59:59Z'),
        isActive: true,
      },
    ]);

    await tx.insert(promotions).values([
      {
        titleAr: 'خصم 20% على أول طلب عبر كود MAWASIL20',
        titleEn: '20% Off Orders Over 40 SAR with Code MAWASIL20',
        subtitleAr: 'يسري على جميع المطاعم والتموينات المشاركة في الرياض',
        subtitleEn: 'Valid across participating Riyadh restaurants and fresh markets',
        merchantId: mGrill.id,
        bannerUrl: '/src/assets/images/hero_mawasil_delivery_1797203239677.jpg',
        isActive: true,
      },
    ]);

    // 9. Seed Live Orders across Lifecycle States
    const [order1, order2, order3] = await tx
      .insert(orders)
      .values([
        {
          orderNumber: 'MW-2026-1041',
          customerId: seedCustomer.id,
          merchantId: mGrill.id,
          branchId: bGrill.id,
          courierId: c1.id,
          addressId: addr1.id,
          status: 'ON_THE_WAY',
          paymentMethod: 'COD',
          paymentStatus: 'UNPAID',
          subtotal: '104.00',
          deliveryFee: '9.00',
          discountAmount: '20.80',
          totalAmount: '92.20',
          commissionAmount: '15.60',
          merchantNetAmount: '88.40',
          couponCode: 'MAWASIL20',
          notes: 'يرجى إحضار جهاز شبكة مدى عند الباب',
          deliveryAddressText: 'حي العليا، طريق التحلية، مبنى 14',
          deliveryLat: 24.7005,
          deliveryLng: 46.6845,
        },
        {
          orderNumber: 'MW-2026-1042',
          customerId: seedCustomer.id,
          merchantId: mCafe.id,
          branchId: bCafe.id,
          courierId: null,
          addressId: addr1.id,
          status: 'READY_FOR_PICKUP',
          paymentMethod: 'CARD_GATEWAY',
          paymentStatus: 'PAID',
          subtotal: '72.00',
          deliveryFee: '7.00',
          discountAmount: '0.00',
          totalAmount: '79.00',
          commissionAmount: '10.08',
          merchantNetAmount: '61.92',
          couponCode: '',
          notes: 'بدون سكر إضافي',
          deliveryAddressText: 'حي العليا، طريق التحلية، مبنى 14',
          deliveryLat: 24.7005,
          deliveryLng: 46.6845,
        },
        {
          orderNumber: 'MW-2026-1039',
          customerId: seedCustomer.id,
          merchantId: mMart.id,
          branchId: bMart.id,
          courierId: c2.id,
          addressId: addr1.id,
          status: 'DELIVERED',
          paymentMethod: 'CARD_GATEWAY',
          paymentStatus: 'PAID',
          subtotal: '92.00',
          deliveryFee: '10.00',
          discountAmount: '0.00',
          totalAmount: '102.00',
          commissionAmount: '11.04',
          merchantNetAmount: '80.96',
          couponCode: '',
          notes: '',
          deliveryAddressText: 'حي العليا، طريق التحلية، مبنى 14',
          deliveryLat: 24.7005,
          deliveryLng: 46.6845,
        },
      ])
      .returning();

    await tx.insert(orderItems).values([
      {
        orderId: order1.id,
        productId: insertedProducts[0].id,
        productNameAr: insertedProducts[0].nameAr,
        productNameEn: insertedProducts[0].nameEn,
        quantity: 1,
        unitPrice: '68.00',
        customizationsJson: [],
        lineTotal: '68.00',
      },
      {
        orderId: order1.id,
        productId: insertedProducts[1].id,
        productNameAr: insertedProducts[1].nameAr,
        productNameEn: insertedProducts[1].nameEn,
        quantity: 1,
        unitPrice: '36.00',
        customizationsJson: [],
        lineTotal: '36.00',
      },
      {
        orderId: order2.id,
        productId: insertedProducts[3].id,
        productNameAr: insertedProducts[3].nameAr,
        productNameEn: insertedProducts[3].nameEn,
        quantity: 1,
        unitPrice: '24.00',
        customizationsJson: [],
        lineTotal: '24.00',
      },
      {
        orderId: order2.id,
        productId: insertedProducts[4].id,
        productNameAr: insertedProducts[4].nameAr,
        productNameEn: insertedProducts[4].nameEn,
        quantity: 1,
        unitPrice: '48.00',
        customizationsJson: [],
        lineTotal: '48.00',
      },
      {
        orderId: order3.id,
        productId: insertedProducts[5].id,
        productNameAr: insertedProducts[5].nameAr,
        productNameEn: insertedProducts[5].nameEn,
        quantity: 1,
        unitPrice: '92.00',
        customizationsJson: [],
        lineTotal: '92.00',
      },
    ]);

    await tx.insert(orderStatusHistory).values([
      { orderId: order1.id, fromStatus: 'NONE', toStatus: 'PENDING', changedByProfileId: customerProfile.id, note: 'Order created' },
      { orderId: order1.id, fromStatus: 'PENDING', toStatus: 'ACCEPTED', changedByProfileId: merchantProfile1.id, note: 'Merchant accepted' },
      { orderId: order1.id, fromStatus: 'ACCEPTED', toStatus: 'PREPARING', changedByProfileId: merchantProfile1.id, note: 'In kitchen' },
      { orderId: order1.id, fromStatus: 'PREPARING', toStatus: 'READY_FOR_PICKUP', changedByProfileId: merchantProfile1.id, note: 'Packed' },
      { orderId: order1.id, fromStatus: 'READY_FOR_PICKUP', toStatus: 'COURIER_ASSIGNED', changedByProfileId: courierProfile1.id, note: 'Courier assigned' },
      { orderId: order1.id, fromStatus: 'COURIER_ASSIGNED', toStatus: 'PICKED_UP', changedByProfileId: courierProfile1.id, note: 'Picked up from Olaya' },
      { orderId: order1.id, fromStatus: 'PICKED_UP', toStatus: 'ON_THE_WAY', changedByProfileId: courierProfile1.id, note: 'En route to customer' },
    ]);

    await tx.insert(deliveries).values([
      {
        orderId: order1.id,
        courierId: c1.id,
        pickupLat: 24.7115,
        pickupLng: 46.6745,
        dropoffLat: 24.7005,
        dropoffLng: 46.6845,
        distanceKm: 1.58,
        courierEarning: '7.20',
        status: 'ON_THE_WAY',
        pickedUpAt: new Date(),
      },
      {
        orderId: order3.id,
        courierId: c2.id,
        pickupLat: 24.7568,
        pickupLng: 46.6122,
        dropoffLat: 24.7005,
        dropoffLng: 46.6845,
        distanceKm: 9.61,
        courierEarning: '8.00',
        status: 'DELIVERED',
        pickedUpAt: new Date(Date.now() - 3600000),
        deliveredAt: new Date(Date.now() - 1800000),
      },
    ]);

    await tx.insert(courierLocations).values([
      {
        courierId: c1.id,
        orderId: order1.id,
        lat: 24.7068,
        lng: 46.6795,
        heading: 135,
        speedKmh: 38,
      },
    ]);

    await tx.insert(payments).values([
      { orderId: order1.id, method: 'COD', amount: '92.20', currency: 'SAR', status: 'PENDING' },
      { orderId: order2.id, method: 'CARD_GATEWAY', amount: '79.00', currency: 'SAR', status: 'CAPTURED', gatewayRef: 'MW-GW-88412', verifiedAt: new Date() },
      { orderId: order3.id, method: 'CARD_GATEWAY', amount: '102.00', currency: 'SAR', status: 'CAPTURED', gatewayRef: 'MW-GW-88401', verifiedAt: new Date() },
    ]);

    await tx.insert(commissions).values([
      { orderId: order1.id, merchantId: mGrill.id, grossAmount: '104.00', rateBps: 1500, commissionAmount: '15.60', netMerchantAmount: '88.40' },
      { orderId: order2.id, merchantId: mCafe.id, grossAmount: '72.00', rateBps: 1400, commissionAmount: '10.08', netMerchantAmount: '61.92' },
      { orderId: order3.id, merchantId: mMart.id, grossAmount: '92.00', rateBps: 1200, commissionAmount: '11.04', netMerchantAmount: '80.96' },
    ]);

    await tx.insert(settlements).values([
      {
        merchantId: mMart.id,
        periodStart: new Date(Date.now() - 7 * 86400000),
        periodEnd: new Date(),
        totalGross: '92.00',
        totalCommission: '11.04',
        netPayout: '80.96',
        status: 'PAID',
        paidAt: new Date(),
      },
    ]);

    await tx.insert(reviews).values([
      {
        orderId: order3.id,
        customerId: seedCustomer.id,
        merchantId: mMart.id,
        courierId: c2.id,
        merchantRating: 5,
        courierRating: 5,
        comment: 'تغليف ممتاز ووصول مبرد في الوقت المحدد.',
      },
    ]);

    await tx.insert(notifications).values([
      {
        profileId: adminProfile.id,
        titleAr: 'طلب جديد جاهز للاستلام',
        titleEn: 'Order Ready for Pickup',
        bodyAr: 'الطلب MW-2026-1042 من مقهى النخيل بانتظار تعيين مندوب.',
        bodyEn: 'Order MW-2026-1042 from Al Nakheel Cafe awaits courier assignment.',
        type: 'ORDER',
      },
    ]);

    await tx.insert(supportTickets).values([
      {
        profileId: customerProfile.id,
        contactName: 'نورة العتيبي',
        contactEmail: 'noura.customer@mawasil.sa',
        orderId: order1.id,
        subject: 'تأكيد توفر جهاز الدفع عند الاستلام',
        message: 'أرجو التأكد من توفر جهاز مدى مع المندوب للطلب MW-2026-1041.',
        priority: 'NORMAL',
        status: 'OPEN',
      },
    ]);

    await tx.insert(platformSettings).values([
      {
        key: 'delivery_defaults',
        valueJson: {
          baseDeliveryFeeSar: 9,
          extraPerKmSar: 1.5,
          defaultCommissionBps: 1500,
          defaultCity: 'الرياض',
          supportPhone: '920001122',
        },
        updatedBy: adminProfile.id,
      },
    ]);

    await tx.insert(auditLogs).values([
      {
        actorProfileId: adminProfile.id,
        action: 'SYSTEM_SEED_INITIALIZED',
        entityType: 'PLATFORM',
        entityId: 'mawasil-core',
        metadataJson: { merchantsSeeded: 4, ordersSeeded: 3 },
        ipAddress: '127.0.0.1',
      },
    ]);
  });
}
