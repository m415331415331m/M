import crypto from 'node:crypto';
import { and, count, eq, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  addresses,
  branches,
  carts,
  categories,
  commissions,
  coupons,
  courierLocations,
  couriers,
  customers,
  deliveries,
  deliveryZones,
  documents,
  favorites,
  merchants,
  orderItems,
  orders,
  payments,
  permissions,
  platformSettings,
  products,
  promotions,
  refunds,
  reviews,
  rolePermissions,
  roles,
  scheduledJobs,
  settlements,
  stores,
  supportTickets,
  users,
} from '../db/schema.ts';
import { hashPassword, setRuntimeSigningSecret } from './authTokens.ts';
import {
  DEFAULT_CUSTOMER_APK_URL,
  DEFAULT_CUSTOMER_IOS_URL,
  DEFAULT_DESKTOP_EXE_URL,
  DEFAULT_DRIVER_APK_URL,
  DEFAULT_DRIVER_IOS_URL,
} from './githubReleases.ts';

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

function catalogFallbackByType(storeType: string): string {
  switch (storeType) {
    case 'grocery':
      return '/assets/catalog/grocery-market.jpg';
    case 'pharmacy':
      return '/assets/catalog/pharmacy-care.jpg';
    case 'retail':
      return '/assets/catalog/coffee-retail.jpg';
    default:
      return '/assets/catalog/yemeni-cuisine.jpg';
  }
}

async function runIdempotentSeed(): Promise<void> {
  await db.transaction(async (tx) => {
    // 0. Persistent JWT signing key so saved sessions survive Cloud Run restarts
    const [existingJwtKey] = await tx
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'internal_jwt_signing_key'))
      .limit(1);
    const persistedKeyVal = (existingJwtKey?.valueJson as { secret?: string } | undefined)?.secret;
    if (persistedKeyVal && persistedKeyVal.length >= 32) {
      setRuntimeSigningSecret(persistedKeyVal);
    } else {
      const generatedSecret = crypto.randomBytes(48).toString('hex');
      await tx
        .insert(platformSettings)
        .values({
          key: 'internal_jwt_signing_key',
          valueJson: { secret: generatedSecret },
        })
        .onConflictDoNothing({ target: platformSettings.key });
      const [reloadedKey] = await tx
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, 'internal_jwt_signing_key'))
        .limit(1);
      const finalSecret = (reloadedKey?.valueJson as { secret?: string } | undefined)?.secret || generatedSecret;
      setRuntimeSigningSecret(finalSecret);
    }

    // 1. Standard RBAC roles
    const roleSeed = [
      { code: 'CUSTOMER', nameAr: 'عميل', nameEn: 'Customer', description: 'Customer ordering via Web or WESAL Customer App' },
      { code: 'DRIVER', nameAr: 'مندوب توصيل', nameEn: 'Driver', description: 'Field driver operating WESAL Driver App' },
      { code: 'MERCHANT', nameAr: 'تاجر', nameEn: 'Merchant', description: 'Store owner operating WESAL Desktop console' },
      { code: 'MERCHANT_STAFF', nameAr: 'موظف متجر', nameEn: 'Merchant Staff', description: 'Store operations staff member' },
      { code: 'ADMIN', nameAr: 'مشرف عمليات', nameEn: 'Operations Admin', description: 'Platform operations administrator' },
      { code: 'SUPER_ADMIN', nameAr: 'المدير العام', nameEn: 'Super Admin', description: 'Full platform governance & system administration' },
    ];
    for (const roleItem of roleSeed) {
      await tx.insert(roles).values(roleItem).onConflictDoNothing({ target: roles.code });
    }

    const allRoles = await tx.select().from(roles);
    const roleByCode = Object.fromEntries(allRoles.map((r) => [r.code, r]));

    // 2. Core granular permissions
    const permSeed = [
      { code: 'orders.create', module: 'orders', description: 'Create customer orders' },
      { code: 'orders.merchant_manage', module: 'orders', description: 'Manage incoming store orders and KDS' },
      { code: 'orders.driver_deliver', module: 'deliveries', description: 'Accept and deliver driver tasks' },
      { code: 'finance.refund', module: 'finance', description: 'Process refunds and settlements' },
      { code: 'admin.full_control', module: 'admin', description: 'Full administrative governance' },
      { code: 'sysadmin.infrastructure', module: 'sysadmin', description: 'System telemetry, sessions, backups, and maintenance' },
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
      ['SUPER_ADMIN', 'sysadmin.infrastructure'],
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

    // 3. Configurable Yemen Delivery Zones
    const zoneCount = await tx.select({ value: count() }).from(deliveryZones);
    if ((zoneCount[0]?.value ?? 0) === 0) {
      await tx.insert(deliveryZones).values([
        {
          nameAr: 'صنعاء — التحرير وحده والسبعين',
          nameEn: 'Sanaa — Al Tahrir & Hadda',
          country: 'اليمن',
          city: 'صنعاء',
          district: 'التحرير / حدة',
          currencyCode: 'YER',
          centerLat: 15.3547,
          centerLng: 44.2067,
          radiusKm: 18,
          baseFee: '1000.00',
          perKmFee: '300.00',
          isActive: true,
        },
        {
          nameAr: 'عدن — المنصورة وكريتر وخور مكسر',
          nameEn: 'Aden — Al Mansoura & Crater',
          country: 'اليمن',
          city: 'عدن',
          district: 'المنصورة / كريتر',
          currencyCode: 'YER',
          centerLat: 12.7855,
          centerLng: 45.0187,
          radiusKm: 18,
          baseFee: '1000.00',
          perKmFee: '300.00',
          isActive: true,
        },
        {
          nameAr: 'تعز — وسط المدينة',
          nameEn: 'Taiz — City Center',
          country: 'اليمن',
          city: 'تعز',
          district: 'المدينة',
          currencyCode: 'YER',
          centerLat: 13.5789,
          centerLng: 44.0219,
          radiusKm: 15,
          baseFee: '900.00',
          perKmFee: '250.00',
          isActive: true,
        },
        {
          nameAr: 'حضرموت — المكلا وفوه',
          nameEn: 'Hadhramaut — Al Mukalla',
          country: 'اليمن',
          city: 'المكلا',
          district: 'المكلا / فوه',
          currencyCode: 'YER',
          centerLat: 14.5425,
          centerLng: 49.1242,
          radiusKm: 16,
          baseFee: '1000.00',
          perKmFee: '300.00',
          isActive: true,
        },
        {
          nameAr: 'إب — مركز المحافظة',
          nameEn: 'Ibb — City Center',
          country: 'اليمن',
          city: 'إب',
          district: 'إب',
          currencyCode: 'YER',
          centerLat: 13.9667,
          centerLng: 44.1833,
          radiusKm: 14,
          baseFee: '900.00',
          perKmFee: '250.00',
          isActive: true,
        },
        {
          nameAr: 'الحديدة — الميناء والمركز',
          nameEn: 'Al Hudaydah — Port & Center',
          country: 'اليمن',
          city: 'الحديدة',
          district: 'المركز',
          currencyCode: 'YER',
          centerLat: 14.7978,
          centerLng: 42.9545,
          radiusKm: 15,
          baseFee: '900.00',
          perKmFee: '250.00',
          isActive: true,
        },
      ]);
    }

    const allZones = await tx.select().from(deliveryZones);
    const zoneByCity = Object.fromEntries(allZones.map((z) => [z.city, z]));

    // 4. Super Admin account
    if (roleByCode['SUPER_ADMIN']) {
      await tx
        .insert(users)
        .values({
          email: 'saeed.mamri2017@gmail.com',
          fullName: 'سعيد المعمري — المدير العام',
          phone: '',
          roleId: roleByCode['SUPER_ADMIN'].id,
          preferredLang: 'ar',
          isActive: true,
        })
        .onConflictDoNothing({ target: users.email });
    }

    // 5. Configurable Platform Settings
    await tx
      .insert(platformSettings)
      .values({
        key: 'delivery_defaults',
        valueJson: {
          countryCode: 'YE',
          countryNameAr: 'اليمن',
          countryNameEn: 'Yemen',
          defaultCity: 'صنعاء',
          defaultLat: 15.3694,
          defaultLng: 44.191,
          currencyCode: 'YER',
          currencySymbolAr: 'ر.ي',
          currencySymbolEn: 'YER',
          currencyDecimals: 0,
          phonePrefix: '+967',
          phoneExample: '+967770000000',
          timezone: 'Asia/Aden',
          baseDeliveryFee: 1000,
          extraPerKmFee: 300,
          minDriverEarning: 500,
          defaultCommissionBps: 1500,
          driverOfferTimeoutSec: 90,
          acceptedPaymentMethods: ['COD', 'WALLET'],
          deliveryOtpRequired: false,
          supportedCities: [
            { nameAr: 'صنعاء', nameEn: 'Sanaa', lat: 15.3694, lng: 44.191 },
            { nameAr: 'عدن', nameEn: 'Aden', lat: 12.7855, lng: 45.0187 },
            { nameAr: 'تعز', nameEn: 'Taiz', lat: 13.5789, lng: 44.0219 },
            { nameAr: 'المكلا', nameEn: 'Al Mukalla', lat: 14.5425, lng: 49.1242 },
            { nameAr: 'إب', nameEn: 'Ibb', lat: 13.9667, lng: 44.1833 },
            { nameAr: 'الحديدة', nameEn: 'Al Hudaydah', lat: 14.7978, lng: 42.9545 },
          ],
        },
      })
      .onConflictDoNothing({ target: platformSettings.key });

    await tx
      .insert(platformSettings)
      .values({
        key: 'company_profile',
        valueJson: {
          brandNameAr: 'وِصَال للتوصيل والتجارة الذكية | WESAL',
          brandNameEn: 'WESAL Delivery & Commerce Ecosystem',
          missionAr: 'تمكين المتاجر والمطاعم والصيدليات والمناديب ببنية تشغيلية موحدة وعادلة.',
          missionEn: 'Empowering merchants, pharmacies, and independent drivers with unified operations.',
          visionAr: 'بنية لوجستية رقمية موثوقة تخدم المدن والمحافظات اليمنية وتدعم التوسع الإقليمي.',
          visionEn: 'Reliable digital logistics infrastructure built for Yemen and adaptable across regions.',
          officialEmail: 'support@wesal.ye',
          officialPhone: '+967 771 540 727',
          developerAttributionAr: 'أُنشئ بواسطة شركة معمري تيك البرمجيات للمهندس محمود المعمري.',
          developerAttributionEn: 'Built by Maamari Tech Software for Eng. Mahmoud Al-Maamari.',
          hqAddressAr: 'صنعاء — الجمهورية اليمنية',
          hqAddressEn: 'Sanaa, Yemen',
          commercialReg: '',
          careersOpeningsAr: 'لا توجد شواغر منشورة حالياً — يمكن التواصل عبر صفحة التوظيف لحفظ ملفك.',
          careersOpeningsEn: 'No published openings at this moment — submit your application via Careers.',
        },
      })
      .onConflictDoNothing({ target: platformSettings.key });

    await tx
      .insert(platformSettings)
      .values({
        key: 'maintenance_mode',
        valueJson: {
          enabled: false,
          messageAr: 'المنصة في وضع الصيانة المجدولة حالياً، يرجى المحاولة بعد قليل.',
          messageEn: 'Platform is currently under scheduled maintenance. Please try again shortly.',
        },
      })
      .onConflictDoNothing({ target: platformSettings.key });

    const defaultVersionsPayload = {
      customerAndroid: {
        version: '2.4.0',
        buildCode: 5,
        minRequired: '2.0.0',
        packageId: 'com.wesal.customer',
        downloadUrl: DEFAULT_CUSTOMER_APK_URL,
        apkUrl: DEFAULT_CUSTOMER_APK_URL,
        releaseNotes: 'Standalone WESAL Customer Android APK with Face/Fingerprint unlock, light/dark mode & live tracking',
      },
      customerIos: {
        version: '2.4.0',
        buildNumber: 5,
        bundleIdentifier: 'com.wesal.customer',
        downloadUrl: DEFAULT_CUSTOMER_IOS_URL,
        ipaUrl: DEFAULT_CUSTOMER_IOS_URL,
        releaseNotes: 'Standalone WESAL Customer Apple iOS IPA with Face ID / Touch ID lock & 30-day session',
      },
      driverAndroid: {
        version: '2.4.0',
        buildCode: 5,
        minRequired: '2.0.0',
        packageId: 'com.wesal.driver',
        downloadUrl: DEFAULT_DRIVER_APK_URL,
        apkUrl: DEFAULT_DRIVER_APK_URL,
        releaseNotes: 'Standalone WESAL Driver Android APK with dispatch radar, live GPS freshness & proof delivery',
      },
      driverIos: {
        version: '2.4.0',
        buildNumber: 5,
        bundleIdentifier: 'com.wesal.driver',
        downloadUrl: DEFAULT_DRIVER_IOS_URL,
        ipaUrl: DEFAULT_DRIVER_IOS_URL,
        releaseNotes: 'Standalone WESAL Driver Apple iOS IPA with Face ID lock, route GPS & earnings wallet',
      },
      desktopWindows: {
        version: '2.4.0',
        build: 5,
        channel: 'stable',
        packageId: 'com.wesal.desktop',
        downloadUrl: DEFAULT_DESKTOP_EXE_URL,
        installerUrl: DEFAULT_DESKTOP_EXE_URL,
        releaseNotes: 'WESAL Desktop — Unified Merchant + KDS + Operations Admin + SysAdmin console',
      },
      webPortal: { version: '2.4.0', releaseNotes: 'WESAL Customer & Corporate Public Web Storefront' },
      centralApi: { version: '2.4.0', schema: 'v2.4-wesal' },
    };

    await tx
      .insert(platformSettings)
      .values({
        key: 'app_versions',
        valueJson: defaultVersionsPayload,
      })
      .onConflictDoNothing({ target: platformSettings.key });

    const [existingVersions] = await tx
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'app_versions'))
      .limit(1);
    if (existingVersions?.valueJson && typeof existingVersions.valueJson === 'object') {
      const current = existingVersions.valueJson as Record<string, any>;
      if (!current.customerAndroid || current.customerAndroid.packageId !== 'com.wesal.customer') {
        await tx
          .update(platformSettings)
          .set({
            valueJson: defaultVersionsPayload,
          })
          .where(eq(platformSettings.key, 'app_versions'));
      }
    }

    // 6. Initialize scheduled jobs registry
    const jobs = [
      { jobName: 'expire-driver-offers', status: 'READY', detailsJson: { description: 'Marks expired driver dispatch offers and triggers fallback' } },
      { jobName: 'cleanup-expired-sessions', status: 'READY', detailsJson: { description: 'Purges expired auth sessions, reset tokens, and OTP codes' } },
    ];
    for (const j of jobs) {
      await tx.insert(scheduledJobs).values(j).onConflictDoNothing({ target: scheduledJobs.jobName });
    }

    // 7. Optional showcase catalog seed — disabled by default so production contains only real partner stores.
    if (roleByCode['MERCHANT'] && process.env.WESAL_SEED_SHOWCASE_CATALOG === 'true') {
      const catalogSeed: Array<{
        ownerEmail: string;
        ownerName: string;
        ownerPhone: string;
        slug: string;
        nameAr: string;
        nameEn: string;
        type: 'restaurant' | 'grocery' | 'pharmacy' | 'retail';
        city: string;
        district: string;
        addressText: string;
        lat: number;
        lng: number;
        descriptionAr: string;
        descriptionEn: string;
        imageUrl: string;
        deliveryFee: string;
        minOrderAmount: string;
        prepTimeMins: number;
        ratingAvg: string;
        categories: Array<{
          slug: string;
          nameAr: string;
          nameEn: string;
          products: Array<{
            nameAr: string;
            nameEn: string;
            descriptionAr: string;
            descriptionEn: string;
            ingredientsAr: string;
            ingredientsEn: string;
            price: string;
            compareAtPrice?: string | null;
            imageUrl: string;
            options?: Array<{ id: string; groupAr: string; groupEn: string; nameAr: string; nameEn: string; priceDelta: number }>;
          }>;
        }>;
      }> = [
        {
          ownerEmail: 'partner.saba@mawasil.ye',
          ownerName: 'إدارة مطاعم قصر سبأ الملكي',
          ownerPhone: '+967771100101',
          slug: 'qasr-saba-royal-kitchen',
          nameAr: 'مطاعم قصر سبأ الملكي',
          nameEn: 'Qasr Saba Royal Kitchen',
          type: 'restaurant',
          city: 'صنعاء',
          district: 'حدة',
          addressText: 'شارع حدة — أمام جولة المصباحي',
          lat: 15.3492,
          lng: 44.1995,
          descriptionAr: 'مندي حضرمي وحنيذ بلدي وزربيان عدني وفحسة صنعانية تُطهى يومياً على الحطب والتنور.',
          descriptionEn: 'Authentic Yemeni Mandi, Haneeth, Zurbian & stone-pot Fahsah cooked daily over wood fire.',
          imageUrl: '/assets/catalog/yemeni-cuisine.jpg',
          deliveryFee: '800.00',
          minOrderAmount: '2000.00',
          prepTimeMins: 25,
          ratingAvg: '4.9',
          categories: [
            {
              slug: 'rice-dishes',
              nameAr: 'المندي والزربيان',
              nameEn: 'Mandi & Zurbian',
              products: [
                {
                  nameAr: 'مندي لحم حضرمي ملكي',
                  nameEn: 'Royal Hadhrami Lamb Mandi',
                  descriptionAr: 'نصف تيس بلدي مدخن على الحطب مع أرز بسمتي بالزعفران وصلصة السحاوق بالجبن.',
                  descriptionEn: 'Slow-roasted local lamb with saffron basmati rice and fresh Yemeni sahawiq salsa.',
                  ingredientsAr: 'لحم بلدي طازج، أرز بسمتي، زعفران، هيل، قرفة، صوص السحاوق',
                  ingredientsEn: 'Fresh lamb, saffron basmati rice, cardamom, cinnamon, fresh sahawiq',
                  price: '6500.00',
                  compareAtPrice: '7200.00',
                  imageUrl: '/assets/catalog/yemeni-cuisine.jpg',
                  options: [
                    { id: 'opt-sahawiq', groupAr: 'الإضافات', groupEn: 'Extras', nameAr: 'سحاوق إضافي بالجبن', nameEn: 'Extra Cheese Sahawiq', priceDelta: 300 },
                    { id: 'opt-kunaafa', groupAr: 'تحلية', groupEn: 'Dessert', nameAr: 'معصوب ملكي صغير', nameEn: 'Mini Royal Masoub', priceDelta: 1200 },
                  ],
                },
                {
                  nameAr: 'زربيان لحم عدني أصيل',
                  nameEn: 'Authentic Adeni Lamb Zurbian',
                  descriptionAr: 'لحم بلدي متبل بالزبادي وبهارات عدن الخاصة مع البطاطس واللوز والزبيب.',
                  descriptionEn: 'Spiced yogurt-marinated lamb layered over fragrant basmati rice, potato and roasted nuts.',
                  ingredientsAr: 'لحم بلدي، أرز بسمتي، بطاطس، زبادي، زبيب، لوز، بهارات عدنية',
                  ingredientsEn: 'Local lamb, basmati rice, potatoes, yogurt, raisins, almonds, Adeni spices',
                  price: '5800.00',
                  imageUrl: '/assets/catalog/yemeni-cuisine.jpg',
                },
              ],
            },
            {
              slug: 'traditional-pots',
              nameAr: 'الطواجن والمشروبات',
              nameEn: 'Stone Pots & Drinks',
              products: [
                {
                  nameAr: 'فحسة صنعانية بالحجر والحلبة',
                  nameEn: 'Sanaani Stone-Pot Fahsah',
                  descriptionAr: 'لحم مهروس ساخن في حرضة الحجر مع الحلبة المخفوقة والملوح الطازج من التنور.',
                  descriptionEn: 'Steaming shredded lamb stew served bubbling with whipped fenugreek froth and tandoor bread.',
                  ingredientsAr: 'لحم غنم، حلبة، كراث، سلتة، خبز ملوح طازج',
                  ingredientsEn: 'Lamb, fenugreek froth, leeks, traditional broth, fresh tandoor mulawah',
                  price: '4200.00',
                  imageUrl: '/assets/catalog/customer-hero.jpg',
                },
                {
                  nameAr: 'شاي عدني بالهيل والزعفران',
                  nameEn: 'Cardamom Saffron Adeni Tea',
                  descriptionAr: 'كوبان من الشاي العدني الأصيل بالحليب المبخر والهيل وجوزة الطيب.',
                  descriptionEn: 'Rich Yemeni spiced milk tea brewed with green cardamom and saffron threads.',
                  ingredientsAr: 'شاي أسود فاخر، حليب مبخر، هيل، زعفران',
                  ingredientsEn: 'Black tea, evaporated milk, green cardamom, saffron',
                  price: '600.00',
                  imageUrl: '/assets/catalog/coffee-retail.jpg',
                },
              ],
            },
          ],
        },
        {
          ownerEmail: 'partner.mocha@mawasil.ye',
          ownerName: 'محمصة بن المخا الفاخر',
          ownerPhone: '+967771100102',
          slug: 'mocha-craft-roastery',
          nameAr: 'محمصة وكافيه بن المخا',
          nameEn: 'Mocha Craft Coffee & Roastery',
          type: 'retail',
          city: 'صنعاء',
          district: 'التحرير',
          addressText: 'شارع الزبيري — تقاطع حدة',
          lat: 15.3575,
          lng: 44.205,
          descriptionAr: 'محاصيل البن اليمني المختص من حراز ومناخة مع تحميص طازج ومشروبات إسبريسو فاخرة.',
          descriptionEn: 'Single-origin Yemeni Harazi Mocha coffee beans, fresh roasts & artisanal espresso.',
          imageUrl: '/assets/catalog/coffee-retail.jpg',
          deliveryFee: '600.00',
          minOrderAmount: '1500.00',
          prepTimeMins: 15,
          ratingAvg: '4.8',
          categories: [
            {
              slug: 'specialty-beans',
              nameAr: 'محاصيل البن المختص',
              nameEn: 'Specialty Coffee Beans',
              products: [
                {
                  nameAr: 'بن حراز الجبلي الفاخر 250 جم',
                  nameEn: 'Haraz Mountain Mocha Beans 250g',
                  descriptionAr: 'حبوب بن حرازي مجفف بإيحاءات الشوكولاتة الداكنة والتين البري والهيل.',
                  descriptionEn: 'Sun-dried Harazi heirloom coffee beans with notes of dark cocoa and dried fig.',
                  ingredientsAr: '100% بن يمني أرابيكا نقي محمص متوسط',
                  ingredientsEn: '100% pure Yemeni Arabica beans, medium roast',
                  price: '4800.00',
                  compareAtPrice: '5500.00',
                  imageUrl: '/assets/catalog/coffee-retail.jpg',
                  options: [
                    { id: 'grind-espresso', groupAr: 'الطحن', groupEn: 'Grind', nameAr: 'طحن ناعم للإسبريسو', nameEn: 'Fine Espresso Grind', priceDelta: 0 },
                    { id: 'grind-drip', groupAr: 'الطحن', groupEn: 'Grind', nameAr: 'طحن خشن للتقطير V60', nameEn: 'Coarse V60 Drip Grind', priceDelta: 0 },
                  ],
                },
                {
                  nameAr: 'قشر يمني تقليدي بالزنجبيل 300 جم',
                  nameEn: 'Traditional Spiced Qishr 300g',
                  descriptionAr: 'قشور البن المحمصة مخلوطة بالزنجبيل والهيل والقرفة لتحضير القشر اليمني الأصيل.',
                  descriptionEn: 'Roasted coffee cherry husks blended with dried ginger, cardamom and cinnamon.',
                  ingredientsAr: 'قشر بن يمني، زنجبيل، هيل، قرفة',
                  ingredientsEn: 'Roasted coffee husks, ginger, cardamom, cinnamon',
                  price: '2400.00',
                  imageUrl: '/assets/catalog/coffee-retail.jpg',
                },
              ],
            },
            {
              slug: 'hot-drinks',
              nameAr: 'المشروبات الساخنة',
              nameEn: 'Brewed Drinks',
              products: [
                {
                  nameAr: 'موكا المخا الساخنة بالشوكولاتة',
                  nameEn: 'Signature Mocha Latté',
                  descriptionAr: 'دبل شوت إسبريسو بن حراز مع شوكولاتة داكنة وحليب مبخر كريمي.',
                  descriptionEn: 'Double Harazi espresso pulled over Belgian cocoa and steamed velvety milk.',
                  ingredientsAr: 'إسبريسو بن المخا، شوكولاتة، حليب طازج',
                  ingredientsEn: 'Mocha espresso, cocoa, fresh milk',
                  price: '1600.00',
                  imageUrl: '/assets/catalog/coffee-retail.jpg',
                },
              ],
            },
          ],
        },
        {
          ownerEmail: 'partner.khair@mawasil.ye',
          ownerName: 'أسواق الخير المركزية',
          ownerPhone: '+967771100103',
          slug: 'al-khair-central-market',
          nameAr: 'أسواق الخير المركزية — تموينات',
          nameEn: 'Al-Khair Fresh Grocery Market',
          type: 'grocery',
          city: 'صنعاء',
          district: 'السبعين',
          addressText: 'شارع الخمسين — جوار جولة دار سلم',
          lat: 15.3245,
          lng: 44.212,
          descriptionAr: 'مقاضي المنزل اليومية: خضروات وفواكه طازجة، عسل سدر دوعني، تمور فاخرة ومواد غذائية.',
          descriptionEn: 'Daily fresh produce, Hadhrami Sidr honey, premium dates & pantry essentials.',
          imageUrl: '/assets/catalog/grocery-market.jpg',
          deliveryFee: '700.00',
          minOrderAmount: '2000.00',
          prepTimeMins: 20,
          ratingAvg: '4.7',
          categories: [
            {
              slug: 'honey-dates',
              nameAr: 'العسل والتمور',
              nameEn: 'Honey & Dates',
              products: [
                {
                  nameAr: 'عسل سدر دوعني أصلي 500 جم',
                  nameEn: 'Pure Doani Sidr Honey 500g',
                  descriptionAr: 'عسل سدر طبيعي مفحوص مخبرياً من مناحل وادي دوعن — حضرموت.',
                  descriptionEn: 'Lab-verified raw monofloral Sidr honey harvested from Wadi Doan, Hadhramaut.',
                  ingredientsAr: '100% عسل سدر جبلي نقي بدون إضافات',
                  ingredientsEn: '100% raw Doani Sidr honey',
                  price: '14500.00',
                  compareAtPrice: '16000.00',
                  imageUrl: '/assets/catalog/grocery-market.jpg',
                },
                {
                  nameAr: 'تمور مأرب السكرية 1 كجم',
                  nameEn: 'Premium Marib Dates 1kg',
                  descriptionAr: 'تمور رطبة منتقاة بعناية ومعبأة للحفاظ على النكهة والليونة.',
                  descriptionEn: 'Hand-sorted soft golden dates from Marib orchards.',
                  ingredientsAr: 'تمور مأرب طبيعية 100%',
                  ingredientsEn: '100% natural Marib dates',
                  price: '2800.00',
                  imageUrl: '/assets/catalog/grocery-market.jpg',
                },
              ],
            },
            {
              slug: 'fresh-basket',
              nameAr: 'الخضار والزيوت',
              nameEn: 'Produce & Pantry',
              products: [
                {
                  nameAr: 'سلة الخضروات الطازجة الأسبوعية',
                  nameEn: 'Weekly Fresh Produce Basket',
                  descriptionAr: 'طماطم بلدي، خيار، بطاطس، بصل، ليمون وأعشاب ورقية مختارة صباح كل يوم.',
                  descriptionEn: 'Farm-fresh tomatoes, cucumbers, potatoes, onions, lemons and leafy greens.',
                  ingredientsAr: 'خضروات مزارع محلية طازجة 6 كجم إجمالاً',
                  ingredientsEn: 'Assorted fresh local farm produce (6 kg total)',
                  price: '4500.00',
                  imageUrl: '/assets/catalog/grocery-market.jpg',
                },
                {
                  nameAr: 'زيت زيتون بكر ممتاز عصرة أولى 750 مل',
                  nameEn: 'Extra Virgin Olive Oil 750ml',
                  descriptionAr: 'زيت زيتون طبيعي معصور على البارد مثالي للطبخ والسلطات.',
                  descriptionEn: 'Cold-pressed extra virgin olive oil for culinary & dressing use.',
                  ingredientsAr: 'زيت زيتون بكر ممتاز نقي',
                  ingredientsEn: 'Pure cold-pressed extra virgin olive oil',
                  price: '5200.00',
                  imageUrl: '/assets/catalog/grocery-market.jpg',
                },
              ],
            },
          ],
        },
        {
          ownerEmail: 'partner.shifa@mawasil.ye',
          ownerName: 'صيدلية الشفاء الحديثة',
          ownerPhone: '+967771100104',
          slug: 'al-shifa-modern-pharmacy',
          nameAr: 'صيدلية الشفاء الحديثة — 24 ساعة',
          nameEn: 'Al-Shifa Modern Pharmacy',
          type: 'pharmacy',
          city: 'صنعاء',
          district: 'التحرير',
          addressText: 'شارع جمال — جوار المستشفى الجمهوري',
          lat: 15.3591,
          lng: 44.2035,
          descriptionAr: 'فيتامينات ومكملات، مستلزمات العناية المنزلية، وحقائب الإسعافات المعتمدة مع توصيل فوري.',
          descriptionEn: 'Licensed wellness essentials, vitamins, skincare & first-aid kits with rapid delivery.',
          imageUrl: '/assets/catalog/pharmacy-care.jpg',
          deliveryFee: '600.00',
          minOrderAmount: '1500.00',
          prepTimeMins: 12,
          ratingAvg: '4.9',
          categories: [
            {
              slug: 'vitamins',
              nameAr: 'الفيتامينات والمناعة',
              nameEn: 'Vitamins & Wellness',
              products: [
                {
                  nameAr: 'مركب فيتامين C + الزنك + D3',
                  nameEn: 'Daily Immunity C + Zinc + D3',
                  descriptionAr: 'مكمل غذائي لدعم المناعة والنشاط اليومي (60 كبسولة).',
                  descriptionEn: 'Balanced daily immunity supplement formula (60 capsules).',
                  ingredientsAr: 'فيتامين سي 500 ملغ، زنك 15 ملغ، فيتامين د3',
                  ingredientsEn: 'Vitamin C 500mg, Zinc 15mg, Vitamin D3',
                  price: '3600.00',
                  imageUrl: '/assets/catalog/pharmacy-care.jpg',
                },
                {
                  nameAr: 'حقيبة الإسعافات المنزلية والسيارة',
                  nameEn: 'Complete Home & Auto First-Aid Kit',
                  descriptionAr: 'ضمادات معقمة، مطهرات، ميزان حرارة رقمي ومستلزمات الطوارئ الأولية.',
                  descriptionEn: 'Sterile bandages, antiseptic wipes, digital thermometer and emergency essentials.',
                  ingredientsAr: '28 قطعة إسعاف طبية معتمدة',
                  ingredientsEn: '28 certified medical first-aid items',
                  price: '6900.00',
                  imageUrl: '/assets/catalog/pharmacy-care.jpg',
                },
              ],
            },
          ],
        },
        {
          ownerEmail: 'partner.aden@mawasil.ye',
          ownerName: 'مطاعم ميناء عدن للمأكولات البحرية',
          ownerPhone: '+967771100105',
          slug: 'aden-harbor-seafood-grill',
          nameAr: 'مشويات ميناء عدن البحري',
          nameEn: 'Aden Harbor Seafood & Grill',
          type: 'restaurant',
          city: 'عدن',
          district: 'خور مكسر',
          addressText: 'ساحل أبين — خور مكسر',
          lat: 12.8012,
          lng: 45.0365,
          descriptionAr: 'أسماك الديرك والكنعد الطازجة المشوية بالتنور والروبيان والصيادية العدنية على أصولها.',
          descriptionEn: 'Fresh Gulf of Aden grilled kingfish, jumbo shrimp & traditional Adeni Sayadiyah.',
          imageUrl: '/assets/catalog/yemeni-cuisine.jpg',
          deliveryFee: '900.00',
          minOrderAmount: '2500.00',
          prepTimeMins: 25,
          ratingAvg: '4.8',
          categories: [
            {
              slug: 'seafood',
              nameAr: 'المأكولات البحرية',
              nameEn: 'Fresh Seafood',
              products: [
                {
                  nameAr: 'سمك ديرك مشوي بالتنور العدني',
                  nameEn: 'Tandoor-Grilled Adeni Kingfish',
                  descriptionAr: 'فيليه سمك ديرك طازج متبل بالكمون والثوم والليمون يُقدم مع أرز الصيادية.',
                  descriptionEn: 'Fresh kingfish marinated with garlic and cumin, served with spiced brown rice.',
                  ingredientsAr: 'سمك ديرك طازج، بهارات بحرية، أرز صيادية، صوص حمر',
                  ingredientsEn: 'Fresh kingfish, coastal spice blend, caramelized onion rice, tamarind dip',
                  price: '6200.00',
                  imageUrl: '/assets/catalog/yemeni-cuisine.jpg',
                },
                {
                  nameAr: 'روبيان جامبو مشوي على الفحم',
                  nameEn: 'Charcoal-Grilled Jumbo Shrimp',
                  descriptionAr: 'روبيان البحر العربي المتبل بزبدة الأعشاب والليمون مع الخبز الساخن.',
                  descriptionEn: 'Arabian Sea jumbo prawns brushed with herb butter and citrus.',
                  ingredientsAr: 'روبيان جامبو، ثوم، بقدونس، ليمون، خبز تنور',
                  ingredientsEn: 'Jumbo shrimp, garlic, parsley, fresh lemon, flatbread',
                  price: '7400.00',
                  imageUrl: '/assets/catalog/yemeni-cuisine.jpg',
                },
              ],
            },
          ],
        },
        {
          ownerEmail: 'partner.taiz@mawasil.ye',
          ownerName: 'بيت البهارات والمنتجات التعزية',
          ownerPhone: '+967771100106',
          slug: 'taiz-dates-spices-heritage',
          nameAr: 'بيت التراث والبهارات التعزية',
          nameEn: 'Taiz Heritage Spices & Pantry',
          type: 'retail',
          city: 'تعز',
          district: 'وسط المدينة',
          addressText: 'شارع جمال عبد الناصر — تعز',
          lat: 13.5795,
          lng: 44.0209,
          descriptionAr: 'خلطات البهارات اليمنية الأصلية، السمن البلدي، المكسرات المحمصة وهدايا التراث اليمني.',
          descriptionEn: 'Authentic Yemeni spice blends, roasted nuts, mountain honey & artisanal pantry.',
          imageUrl: '/assets/catalog/grocery-market.jpg',
          deliveryFee: '800.00',
          minOrderAmount: '1500.00',
          prepTimeMins: 18,
          ratingAvg: '4.7',
          categories: [
            {
              slug: 'spices',
              nameAr: 'البهارات والمكسرات',
              nameEn: 'Spices & Nuts',
              products: [
                {
                  nameAr: 'توليفة بهارات المندي والزربيان الخاصة',
                  nameEn: 'Signature Mandi & Zurbian Spice Blend',
                  descriptionAr: 'بهارات مطحونة طازجاً أسبوعياً بدون أي مواد حافظة أو ألوان صناعية.',
                  descriptionEn: 'Freshly stone-ground Yemeni culinary spice mix with zero additives.',
                  ingredientsAr: 'كمون، كزبرة، هيل، قرنفل، قرفة، فلفل أسود، كركم',
                  ingredientsEn: 'Cumin, coriander, cardamom, cloves, cinnamon, black pepper, turmeric',
                  price: '1900.00',
                  imageUrl: '/assets/catalog/coffee-retail.jpg',
                },
                {
                  nameAr: 'عسل السمر الجبلي الطبيعي 500 جم',
                  nameEn: 'Mountain Sumar Honey 500g',
                  descriptionAr: 'عسل سمر طبيعي غني بالمعادن والإنزيمات من جبال صبر.',
                  descriptionEn: 'Dark aromatic highland Sumar honey harvested around Jabal Sabir.',
                  ingredientsAr: '100% عسل سمر جبلي صافي',
                  ingredientsEn: '100% pure mountain Sumar honey',
                  price: '9500.00',
                  imageUrl: '/assets/catalog/grocery-market.jpg',
                },
              ],
            },
          ],
        },
      ];

      const partnerDefaultHash = await hashPassword('PartnerDemo#2026!');

      for (const spec of catalogSeed) {
        const [existingStore] = await tx.select().from(stores).where(eq(stores.slug, spec.slug)).limit(1);
        if (existingStore) continue;

        let [owner] = await tx.select().from(users).where(eq(users.email, spec.ownerEmail)).limit(1);
        if (!owner) {
          const [createdOwner] = await tx
            .insert(users)
            .values({
              email: spec.ownerEmail,
              passwordHash: partnerDefaultHash,
              fullName: spec.ownerName,
              phone: spec.ownerPhone,
              roleId: roleByCode['MERCHANT'].id,
              preferredLang: 'ar',
              isActive: true,
            })
            .returning();
          owner = createdOwner;
        }

        let [merch] = await tx.select().from(merchants).where(eq(merchants.ownerUserId, owner.id)).limit(1);
        if (!merch) {
          const [createdMerch] = await tx
            .insert(merchants)
            .values({
              ownerUserId: owner.id,
              nameAr: spec.nameAr,
              nameEn: spec.nameEn,
              businessNameAr: spec.nameAr,
              businessNameEn: spec.nameEn,
              slug: `${spec.slug}-merchant`,
              type: spec.type,
              verificationStatus: 'APPROVED',
              commissionRateBps: 1200,
              isOpen: true,
              descriptionAr: spec.descriptionAr,
              descriptionEn: spec.descriptionEn,
              imageUrl: spec.imageUrl,
            })
            .returning();
          merch = createdMerch;
        } else if (merch.verificationStatus !== 'APPROVED' || !merch.imageUrl) {
          await tx
            .update(merchants)
            .set({ verificationStatus: 'APPROVED', isOpen: true, imageUrl: merch.imageUrl || spec.imageUrl })
            .where(eq(merchants.id, merch.id));
        }

        const matchedZone = zoneByCity[spec.city] ?? allZones[0] ?? null;
        const [createdStore] = await tx
          .insert(stores)
          .values({
            merchantId: merch.id,
            zoneId: matchedZone?.id ?? null,
            nameAr: spec.nameAr,
            nameEn: spec.nameEn,
            slug: spec.slug,
            type: spec.type,
            descriptionAr: spec.descriptionAr,
            descriptionEn: spec.descriptionEn,
            imageUrl: spec.imageUrl,
            logoUrl: spec.imageUrl,
            addressText: spec.addressText,
            country: 'اليمن',
            city: spec.city,
            district: spec.district,
            currencyCode: 'YER',
            lat: spec.lat,
            lng: spec.lng,
            workingHours: '08:00 - 23:30',
            acceptedPaymentMethodsJson: ['COD', 'WALLET'],
            deliveryRadiusKm: 18,
            minOrderAmount: spec.minOrderAmount,
            deliveryFee: spec.deliveryFee,
            prepTimeMins: spec.prepTimeMins,
            isOpen: true,
            ratingAvg: spec.ratingAvg,
          })
          .returning();

        let sortIdx = 1;
        for (const catSpec of spec.categories) {
          const [createdCat] = await tx
            .insert(categories)
            .values({
              storeId: createdStore.id,
              nameAr: catSpec.nameAr,
              nameEn: catSpec.nameEn,
              slug: `${spec.slug}-${catSpec.slug}`,
              sortOrder: sortIdx++,
              isActive: true,
            })
            .returning();

          let prodIdx = 1;
          for (const pSpec of catSpec.products) {
            await tx.insert(products).values({
              merchantId: merch.id,
              storeId: createdStore.id,
              categoryId: createdCat.id,
              nameAr: pSpec.nameAr,
              nameEn: pSpec.nameEn,
              descriptionAr: pSpec.descriptionAr,
              descriptionEn: pSpec.descriptionEn,
              ingredientsAr: pSpec.ingredientsAr,
              ingredientsEn: pSpec.ingredientsEn,
              price: pSpec.price,
              compareAtPrice: pSpec.compareAtPrice ?? null,
              imageUrl: pSpec.imageUrl,
              optionsJson: pSpec.options ?? [],
              sortOrder: prodIdx++,
              stockQty: 50,
              isAvailable: true,
            });
          }
        }
      }

      // Backfill blank imageUrl on any pre-existing approved stores or products so cards always render sharp visuals
      const existingStores = await tx.select().from(stores);
      const storeMap = Object.fromEntries(existingStores.map((s) => [s.id, s]));
      for (const s of existingStores) {
        if (!s.imageUrl || s.imageUrl.trim() === '') {
          const fallbackImg = catalogFallbackByType(s.type);
          await tx.update(stores).set({ imageUrl: fallbackImg, logoUrl: s.logoUrl || fallbackImg }).where(eq(stores.id, s.id));
        }
      }
      const existingProducts = await tx.select().from(products);
      for (const p of existingProducts) {
        if (!p.imageUrl || p.imageUrl.trim() === '') {
          const parentStore = p.storeId ? storeMap[p.storeId] : undefined;
          const fallbackImg = catalogFallbackByType(parentStore?.type || 'restaurant');
          await tx.update(products).set({ imageUrl: fallbackImg }).where(eq(products.id, p.id));
        }
      }
    }

    // 8. Default Active Promo Coupons & Campaigns (idempotent)
    const nextYearExpiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    await tx
      .insert(coupons)
      .values([
        {
          code: 'WESAL15',
          discountType: 'PERCENT',
          discountValue: '15.00',
          minOrderAmount: '2000.00',
          maxDiscount: '3000.00',
          usageLimit: 500,
          expiresAt: nextYearExpiresAt,
          isActive: true,
        },
        {
          code: 'MAWASIL15',
          discountType: 'PERCENT',
          discountValue: '15.00',
          minOrderAmount: '2000.00',
          maxDiscount: '3000.00',
          usageLimit: 500,
          expiresAt: nextYearExpiresAt,
          isActive: true,
        },
        {
          code: 'YEMEN500',
          discountType: 'FIXED',
          discountValue: '500.00',
          minOrderAmount: '2500.00',
          maxDiscount: '500.00',
          usageLimit: 500,
          expiresAt: nextYearExpiresAt,
          isActive: true,
        },
      ])
      .onConflictDoNothing({ target: coupons.code });

    const promoCount = await tx.select({ value: count() }).from(promotions);
    if ((promoCount[0]?.value ?? 0) === 0) {
      await tx.insert(promotions).values([
        {
          titleAr: 'خصم 15% على طلبات المطاعم والمتاجر المعتمدة في وِصَال',
          titleEn: '15% Off Verified WESAL Restaurants & Markets',
          subtitleAr: 'استخدم الكود WESAL15 عند إتمام الطلب بحد أقصى 3,000 ر.ي',
          subtitleEn: 'Apply code WESAL15 at checkout (up to 3,000 YER)',
          bannerUrl: '/assets/catalog/yemeni-cuisine.jpg',
          isActive: true,
        },
        {
          titleAr: 'وفر 500 ر.ي فوراً عبر التوصيل السريع',
          titleEn: 'Instant 500 YER Off Delivery Orders',
          subtitleAr: 'أدخل الكود YEMEN500 في السلة لجميع المدن اليمنية',
          subtitleEn: 'Use code YEMEN500 in cart across all Yemeni zones',
          bannerUrl: '/assets/catalog/customer-hero.jpg',
          isActive: true,
        },
      ]);
    }
  });

  if (process.env.WESAL_SEED_SHOWCASE_CATALOG !== 'true') {
    await cleanupLegacyShowcaseCatalog();
  }
}

const LEGACY_SHOWCASE_STORE_SLUGS = [
  'saba-royal-palace-kitchen-601v',
  'mocha-craft-roastery-bakery-60os',
  'qasr-saba-royal-kitchen',
  'mocha-craft-roastery',
  'al-khair-central-market',
  'al-shifa-modern-pharmacy',
  'aden-harbor-seafood-grill',
  'taiz-dates-spices-heritage',
];

const LEGACY_SHOWCASE_OWNER_EMAILS = [
  'partner.saba@mawasil.ye',
  'partner.mocha@mawasil.ye',
  'partner.khair@mawasil.ye',
  'partner.shifa@mawasil.ye',
  'partner.aden@mawasil.ye',
  'partner.taiz@mawasil.ye',
];

async function cleanupLegacyShowcaseCatalog(): Promise<void> {
  try {
    const result = await db.transaction(async (tx) => {
      const legacyStoreRows = await tx
        .select({ id: stores.id, merchantId: stores.merchantId, slug: stores.slug })
        .from(stores)
        .where(inArray(stores.slug, LEGACY_SHOWCASE_STORE_SLUGS));

      const legacyOwnerRows = await tx
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(inArray(users.email, LEGACY_SHOWCASE_OWNER_EMAILS));

      const legacyStoreIds = legacyStoreRows.map((s) => s.id);
      const legacyOwnerIds = legacyOwnerRows.map((u) => u.id);

      const candidateMerchantIdSet = new Set<number>();
      for (const s of legacyStoreRows) {
        if (typeof s.merchantId === 'number') candidateMerchantIdSet.add(s.merchantId);
      }
      if (legacyOwnerIds.length > 0) {
        const ownerMerchants = await tx
          .select({ id: merchants.id })
          .from(merchants)
          .where(inArray(merchants.ownerUserId, legacyOwnerIds));
        for (const m of ownerMerchants) candidateMerchantIdSet.add(m.id);
      }
      const candidateMerchantIds = Array.from(candidateMerchantIdSet);

      let removableMerchantIds: number[] = [];
      let removableBranchIds: number[] = [];
      if (candidateMerchantIds.length > 0) {
        const remainingOtherStores = await tx
          .select({ merchantId: stores.merchantId })
          .from(stores)
          .where(
            legacyStoreIds.length > 0
              ? and(inArray(stores.merchantId, candidateMerchantIds), notInArray(stores.id, legacyStoreIds))
              : inArray(stores.merchantId, candidateMerchantIds),
          );
        const protectedMerchantIds = new Set(remainingOtherStores.map((r) => r.merchantId));
        removableMerchantIds = candidateMerchantIds.filter((id) => !protectedMerchantIds.has(id));

        if (removableMerchantIds.length > 0) {
          const branchRows = await tx
            .select({ id: branches.id })
            .from(branches)
            .where(inArray(branches.merchantId, removableMerchantIds));
          removableBranchIds = branchRows.map((b) => b.id);
        }
      }

      // 1. Collect and delete orders tied strictly to legacy stores / removable merchants / removable branches
      const orderConds = [];
      if (legacyStoreIds.length > 0) orderConds.push(inArray(orders.storeId, legacyStoreIds));
      if (removableMerchantIds.length > 0) orderConds.push(inArray(orders.merchantId, removableMerchantIds));
      if (removableBranchIds.length > 0) orderConds.push(inArray(orders.branchId, removableBranchIds));

      if (orderConds.length > 0) {
        const legacyOrderRows = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(orderConds.length === 1 ? orderConds[0] : or(...orderConds));
        const legacyOrderIds = legacyOrderRows.map((o) => o.id);
        if (legacyOrderIds.length > 0) {
          await tx.update(supportTickets).set({ orderId: null }).where(inArray(supportTickets.orderId, legacyOrderIds));
          await tx.delete(refunds).where(inArray(refunds.orderId, legacyOrderIds));
          await tx.delete(reviews).where(inArray(reviews.orderId, legacyOrderIds));
          await tx.delete(commissions).where(inArray(commissions.orderId, legacyOrderIds));
          await tx.delete(payments).where(inArray(payments.orderId, legacyOrderIds));
          await tx.delete(orderItems).where(inArray(orderItems.orderId, legacyOrderIds));
          await tx.delete(orders).where(inArray(orders.id, legacyOrderIds));
        }
      }

      // 2. Delete store-level non-cascading references before deleting products/stores
      if (legacyStoreIds.length > 0) {
        const legacyProducts = await tx
          .select({ id: products.id })
          .from(products)
          .where(inArray(products.storeId, legacyStoreIds));
        const legacyProductIds = legacyProducts.map((p) => p.id);
        if (legacyProductIds.length > 0) {
          await tx.delete(orderItems).where(inArray(orderItems.productId, legacyProductIds));
        }
        await tx.delete(reviews).where(inArray(reviews.storeId, legacyStoreIds));
        await tx.delete(carts).where(inArray(carts.storeId, legacyStoreIds));
        await tx.delete(favorites).where(inArray(favorites.storeId, legacyStoreIds));
        await tx.delete(coupons).where(inArray(coupons.storeId, legacyStoreIds));
        await tx.update(promotions).set({ storeId: null }).where(inArray(promotions.storeId, legacyStoreIds));
        await tx.delete(products).where(inArray(products.storeId, legacyStoreIds));
        await tx.delete(categories).where(inArray(categories.storeId, legacyStoreIds));
        await tx.delete(stores).where(inArray(stores.id, legacyStoreIds));
      }

      // 3. Delete removable legacy merchants that own zero real stores
      if (removableMerchantIds.length > 0) {
        if (removableBranchIds.length > 0) {
          await tx.delete(carts).where(inArray(carts.branchId, removableBranchIds));
        }
        await tx.delete(reviews).where(inArray(reviews.merchantId, removableMerchantIds));
        await tx.delete(commissions).where(inArray(commissions.merchantId, removableMerchantIds));
        await tx.delete(settlements).where(inArray(settlements.merchantId, removableMerchantIds));
        await tx.update(promotions).set({ merchantId: null }).where(inArray(promotions.merchantId, removableMerchantIds));
        await tx.delete(products).where(inArray(products.merchantId, removableMerchantIds));
        await tx.delete(categories).where(inArray(categories.merchantId, removableMerchantIds));
        await tx.delete(branches).where(inArray(branches.merchantId, removableMerchantIds));
        await tx.delete(merchants).where(inArray(merchants.id, removableMerchantIds));
      }

      // 4. Delete dummy @mawasil.ye owner users ONLY if they own zero remaining merchants and have no documents/orders
      let removedUsersCount = 0;
      if (legacyOwnerIds.length > 0) {
        const stillOwningMerchants = await tx
          .select({ ownerUserId: merchants.ownerUserId })
          .from(merchants)
          .where(inArray(merchants.ownerUserId, legacyOwnerIds));
        const protectedUserIds = new Set(stillOwningMerchants.map((m) => m.ownerUserId).filter((v): v is number => typeof v === 'number'));
        const removableUserIds = legacyOwnerIds.filter((id) => !protectedUserIds.has(id));
        if (removableUserIds.length > 0) {
          await tx.update(documents).set({ reviewedByUserId: null }).where(inArray(documents.reviewedByUserId, removableUserIds));
          await tx.update(refunds).set({ processedByUserId: null }).where(inArray(refunds.processedByUserId, removableUserIds));
          await tx.update(supportTickets).set({ repliedByUserId: null }).where(inArray(supportTickets.repliedByUserId, removableUserIds));
          await tx.update(platformSettings).set({ updatedByUserId: null }).where(inArray(platformSettings.updatedByUserId, removableUserIds));
          await tx.update(products).set({ oneTimeDiscountApprovedBy: null }).where(inArray(products.oneTimeDiscountApprovedBy, removableUserIds));
          await tx.delete(users).where(inArray(users.id, removableUserIds));
          removedUsersCount = removableUserIds.length;
        }
      }

      // 5. Remove orphaned legacy customers with user_id IS NULL and zero real orders/reviews
      const orphanCandidates = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(isNull(customers.userId));
      let removedOrphanCustomers = 0;
      if (orphanCandidates.length > 0) {
        const candidateIds = orphanCandidates.map((c) => c.id);
        const [usedOrders, usedReviews] = await Promise.all([
          tx.select({ customerId: orders.customerId }).from(orders).where(inArray(orders.customerId, candidateIds)),
          tx.select({ customerId: reviews.customerId }).from(reviews).where(inArray(reviews.customerId, candidateIds)),
        ]);
        const protectedCustomerIds = new Set<number>([
          ...usedOrders.map((r) => r.customerId),
          ...usedReviews.map((r) => r.customerId),
        ]);
        const removableCustomerIds = candidateIds.filter((id) => !protectedCustomerIds.has(id));
        if (removableCustomerIds.length > 0) {
          await tx.delete(favorites).where(inArray(favorites.customerId, removableCustomerIds));
          await tx.delete(carts).where(inArray(carts.customerId, removableCustomerIds));
          await tx.delete(addresses).where(inArray(addresses.customerId, removableCustomerIds));
          await tx.delete(customers).where(inArray(customers.id, removableCustomerIds));
          removedOrphanCustomers = removableCustomerIds.length;
        }
      }

      // 6. Remove legacy dummy couriers rows if unreferenced by orders, deliveries, or reviews
      const allLegacyCouriers = await tx.select({ id: couriers.id }).from(couriers);
      let removedLegacyCouriers = 0;
      if (allLegacyCouriers.length > 0) {
        const courierIds = allLegacyCouriers.map((c) => c.id);
        const [usedInOrders, usedInDeliveries, usedInReviews] = await Promise.all([
          tx.select({ courierId: orders.courierId }).from(orders).where(inArray(orders.courierId, courierIds)),
          tx.select({ courierId: deliveries.courierId }).from(deliveries).where(inArray(deliveries.courierId, courierIds)),
          tx.select({ courierId: reviews.courierId }).from(reviews).where(inArray(reviews.courierId, courierIds)),
        ]);
        const protectedCourierIds = new Set<number>([
          ...usedInOrders.map((r) => r.courierId).filter((v): v is number => typeof v === 'number'),
          ...usedInDeliveries.map((r) => r.courierId).filter((v): v is number => typeof v === 'number'),
          ...usedInReviews.map((r) => r.courierId).filter((v): v is number => typeof v === 'number'),
        ]);
        const removableCourierIds = courierIds.filter((id) => !protectedCourierIds.has(id));
        if (removableCourierIds.length > 0) {
          await tx.delete(courierLocations).where(inArray(courierLocations.courierId, removableCourierIds));
          await tx.delete(couriers).where(inArray(couriers.id, removableCourierIds));
          removedLegacyCouriers = removableCourierIds.length;
        }
      }

      return {
        removedStores: legacyStoreIds.length,
        removedMerchants: removableMerchantIds.length,
        removedUsers: removedUsersCount,
        removedOrphanCustomers,
        removedLegacyCouriers,
      };
    });

    if (
      result.removedStores > 0 ||
      result.removedMerchants > 0 ||
      result.removedUsers > 0 ||
      result.removedOrphanCustomers > 0 ||
      result.removedLegacyCouriers > 0
    ) {
      console.log(
        `[seed] Cleaned legacy showcase data: ${result.removedStores} store(s), ${result.removedMerchants} merchant(s), ${result.removedUsers} owner user(s), ${result.removedOrphanCustomers} orphan customer(s), ${result.removedLegacyCouriers} legacy courier(s).`,
      );
    }
  } catch (err) {
    console.warn('[seed] Legacy showcase cleanup skipped due to error:', (err as Error).message);
  }
}
