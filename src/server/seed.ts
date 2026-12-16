import crypto from 'node:crypto';
import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  deliveryZones,
  permissions,
  platformSettings,
  rolePermissions,
  roles,
  scheduledJobs,
  users,
} from '../db/schema.ts';
import { setRuntimeSigningSecret } from './authTokens.ts';
import { DEFAULT_DESKTOP_EXE_URL, DEFAULT_MOBILE_APK_URL } from './githubReleases.ts';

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
      { code: 'CUSTOMER', nameAr: 'عميل', nameEn: 'Customer', description: 'Customer ordering via Web or unified MAWASIL Android app' },
      { code: 'DRIVER', nameAr: 'مندوب توصيل', nameEn: 'Driver', description: 'Field driver operating unified MAWASIL Android app' },
      { code: 'MERCHANT', nameAr: 'تاجر', nameEn: 'Merchant', description: 'Store owner operating MAWASIL Desktop console' },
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

    // 3. Configurable Yemen Delivery Zones (YER default, fully editable/extensible by Admin)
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

    // 4. Super Admin account (claimed securely on first run via /api/auth/admin/claim or ADMIN_BOOT_PASSCODE)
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

    // 5. Configurable Platform Settings (Yemen-first, YER default, zero invented HQ data)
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
          brandNameAr: 'منظومة مواصل للتوصيل والتجارة',
          brandNameEn: 'MAWASIL Delivery & Commerce Ecosystem',
          missionAr: 'تمكين المتاجر والمطاعم والصيدليات والمناديب ببنية تشغيلية موحدة وعادلة.',
          missionEn: 'Empowering merchants, pharmacies, and independent drivers with unified operations.',
          visionAr: 'بنية لوجستية رقمية موثوقة تخدم المدن والمحافظات اليمنية وتدعم التوسع الإقليمي.',
          visionEn: 'Reliable digital logistics infrastructure built for Yemen and adaptable across regions.',
          officialEmail: '',
          officialPhone: '',
          hqAddressAr: '',
          hqAddressEn: '',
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

    await tx
      .insert(platformSettings)
      .values({
        key: 'app_versions',
        valueJson: {
          mobileAndroid: {
            version: '2.1.0',
            buildCode: 3,
            minRequired: '2.0.0',
            packageId: 'com.mawasil.app',
            downloadUrl: DEFAULT_MOBILE_APK_URL,
            apkUrl: DEFAULT_MOBILE_APK_URL,
            releaseNotes: 'Unified Customer + Driver app with automatic role routing, SecureStore, offline GPS & KYC onboarding',
          },
          desktopWindows: {
            version: '2.1.0',
            build: 3,
            channel: 'stable',
            packageId: 'com.mawasil.desktop',
            downloadUrl: DEFAULT_DESKTOP_EXE_URL,
            installerUrl: DEFAULT_DESKTOP_EXE_URL,
            releaseNotes: 'Unified Merchant + KDS + Operations Admin + SysAdmin desktop console',
          },
          webPortal: { version: '2.1.0', releaseNotes: 'Customer & Corporate Public Web Storefront' },
          centralApi: { version: '2.1.0', schema: 'v2-enterprise' },
        },
      })
      .onConflictDoNothing({ target: platformSettings.key });

    const [existingVersions] = await tx
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'app_versions'))
      .limit(1);
    if (existingVersions?.valueJson && typeof existingVersions.valueJson === 'object') {
      const current = existingVersions.valueJson as Record<string, any>;
      const missingUnified = !current.mobileAndroid || !current.desktopWindows;
      const missingMobileUrl = !current.mobileAndroid?.downloadUrl && !current.mobileAndroid?.apkUrl;
      const missingDesktopUrl = !current.desktopWindows?.downloadUrl && !current.desktopWindows?.installerUrl;
      if (missingUnified || missingMobileUrl || missingDesktopUrl) {
        const legacyAndroid = current.mobileAndroid || current.customerAndroid || current.driverAndroid || {};
        const legacyDesktop = current.desktopWindows || current.windowsDesktop || {};
        const mobileUrl = legacyAndroid.downloadUrl || legacyAndroid.apkUrl || DEFAULT_MOBILE_APK_URL;
        const desktopUrl = legacyDesktop.downloadUrl || legacyDesktop.installerUrl || DEFAULT_DESKTOP_EXE_URL;
        await tx
          .update(platformSettings)
          .set({
            valueJson: {
              mobileAndroid: {
                version: legacyAndroid.version || '2.1.0',
                buildCode: legacyAndroid.buildCode || 3,
                minRequired: legacyAndroid.minRequired || '2.0.0',
                packageId: 'com.mawasil.app',
                downloadUrl: mobileUrl,
                apkUrl: mobileUrl,
                releaseNotes: 'Unified Customer + Driver app with automatic role routing, SecureStore, offline GPS & KYC onboarding',
              },
              desktopWindows: {
                version: legacyDesktop.version || '2.1.0',
                build: legacyDesktop.build || 3,
                channel: legacyDesktop.channel || 'stable',
                packageId: 'com.mawasil.desktop',
                downloadUrl: desktopUrl,
                installerUrl: desktopUrl,
                releaseNotes: 'Unified Merchant + KDS + Operations Admin + SysAdmin desktop console',
              },
              webPortal: current.webPortal || { version: '2.1.0', releaseNotes: 'Customer & Corporate Public Web Storefront' },
              centralApi: current.centralApi || { version: '2.1.0', schema: 'v2-enterprise' },
            },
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

    // Ensure no orphaned Riyadh city label remains if a zone was manually migrated
    const sanaaCheck = await tx.select().from(deliveryZones).where(eq(deliveryZones.city, 'صنعاء')).limit(1);
    if (sanaaCheck.length === 0 && (await tx.select({ value: count() }).from(deliveryZones))[0]?.value === 0) {
      // Covered above
    }
  });
}
