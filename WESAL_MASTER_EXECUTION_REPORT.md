# WESAL | وِصَال — التقرير التنفيذي الموحد (Honest Engineering Report)

- **المشروع**: منظومة وِصَال | WESAL للتجارة والتوصيل وإدارة المطاعم والعمليات
- **المستودع**: `https://github.com/m415331415331m/M` (فرع `main`، وسم الإصدار السابق المرجعي `v2.4.0-17`)
- **المالك والدعم الفني**: شركة المعمري تك للبرمجيات — م. محمود المعمري | `+967 771 540 727`
- **معيار الحالة الصارم المستخدم في هذا التقرير**: `VERIFIED` | `PARTIALLY VERIFIED` | `BLOCKED` | `FAILED` | `NOT STARTED`

---

## 1. ملخص الحالة التنفيذية الشاملة

| المجال / المكون | الحالة المعتمدة | ملخص التحقق والأدلة الفعلية |
|---|---|---|
| الخادم والواجهات البرمجية (`server.ts`, Express, PostgreSQL) | `VERIFIED` | 53 جدولاً و121 فهرساً على PostgreSQL؛ `35/35` اختباراً ناجحاً (`31` وحدة/CI + `4` تكامل حي وأمن وتزامن وتوجيه ذكي وE2E) |
| نواة الأعمال والتسعير وأوضاع البوابة (`src/core/*`) | `VERIFIED` | `26/26` اختبار وحدة في `src/core/*.test.ts` (من ضمنها `5/5` لمحرك التوجيه وحداثة GPS وETA المركبات) |
| محرك التوجيه الذكي واليدوي (`dispatchEngine`, `dispatchService`, `DispatchControlCenter`) | `VERIFIED` | تشغيل فعلي على المطاعم المسجلة في DB (مثل قصر سبأ وميناء عدن)، تحكم `AUTO`/`MANUAL`، استبعاد `STALE_GPS`، إخفاء العروض المقبولة والمرفوضة، وتنبيهات الإدارة |
| توحيد الملاحة المتجاوبة ونظام التصميم (`ResponsivePortalDrawer`, `DesktopDrawerLayout`) | `VERIFIED` | درج تنقل واحد RTL/LTR (يمين لـ RTL، يسار لـ LTR، إغلاق بالخلفية و`Escape` والسحب)، إصلاح ترتيب React Hooks في البوابات |
| الوضع المزدوج للويب (`testing` vs `production`) | `VERIFIED` | `testing`: يظهر زر **«دخول الأنظمة»**؛ `production`: يختفي الزر كلياً وتُحجب مسارات الإدارة بـ `DesktopRequiredNotice` |
| الأمان وفصل الصلاحيات والسباقات المتزامنة | `VERIFIED` | إزالة تسرب `passwordHash`، منع ترقية/تعديل `SUPER_ADMIN` لغيره، إبطال جلسات المعطّلين فوراً، قفل سباق المناديب `[200, 409]`، وحصر عروض المندوب بـ `INNER JOIN orders` |
| التحقق البصري الحي بالمتصفح الحقيقي (`Playwright Chromium`) | `VERIFIED` | 20 لقطة حية موثقة (`storefront_real_restaurants.png`, `admin_dispatch_center.png`, `admin_mobile_drawer_rtl.png`)، `0` أخطاء Console، و`0` Overflow أفقي |
| معاينة واجهة سطح المكتب (`apps/mawasil-desktop/renderer`) | `PARTIALLY VERIFIED` | بناء Vite (`dist-renderer/assets/index-Bt133bR1.js`) و`tsc --noEmit` ناجح (0 أخطاء) مع `DesktopDispatchCenter` و`DesktopDrawerLayout`؛ تغليف `.exe` محجوب محلياً |
| المعرض التفاعلي للواجهات (`WESAL_UI_SHOWCASE/index.html`) | `VERIFIED` | صفحة HTML مستقلة تعرض 20 لقطة حقيقية وتوثق جميع الحالات بصراحة |
| بناء Android APK/AAB و iOS IPA و Windows EXE محلياً | `BLOCKED` | فحص TypeScript/esbuild ناجح وملف `.github/workflows/mawasil-release.yml` مُصلح ومُتحقق بـ `js-yaml`؛ التجميع النهائي محجوب محلياً لغياب SDKs و`.git` في الحاوية |

---

## 2. الإصلاحات الهندسية والأمنية المنفذة في الجولة التصحيحية النهائية

1. **إصلاح خطأ YAML في GitHub Actions (`.github/workflows/mawasil-release.yml`)**:
   - نقل حقن Gradle/Podfile متعدد الأسطر من كتل YAML متداخلة (التي تسببت في خطأ السطر **289** و**568**) إلى سكربتين مستقلين: `scripts/ci-patch-android-gradle.mjs` و`scripts/ci-patch-ios-podfile.mjs`.
   - إضافة `"test:ci"` في `package.json` لتفادي تعطل CI على اختبارات DB الحية، وإصلاح سباق `SHA256SUMS.txt`. التحقق via `js-yaml`: `YAML_VALID=true` و`npm run test:ci`: **31/31 PASSED**.
2. **التحقق من المطاعم الحقيقية والتوجيه الذكي (`AUTO` / `MANUAL`)**:
   - اعتماد المطاعم المسجلة فعلياً في PostgreSQL (`id=44..49`: قصر سبأ، بن المخا، أسواق الخير، الشفاء، ميناء عدن، بيت التراث التعزي) والتقرير صراحةً بعدم وجود مطعم «حرفي» في DB.
   - إضافة `lastLocationAt` GPS freshness (`maxLocationAgeMins = 15`) وETA حسب نوع المركبة وتنبيهات الإدارة `DISPATCH_NO_ELIGIBLE_DRIVER` ومركز التحكم التفاعلي `DispatchControlCenter` و`DesktopDispatchCenter` والفحص الدوري للانتهاء كل 25 ثانية.
   - منع عودة العروض المقبولة أو المرفوضة (`getDriverLatestOffers` SQL `INNER JOIN orders` + تحديث متفائل في `DriverWorkspace.tsx`).
3. **إصلاح React Hooks Rules وتوحيد الدرج المتجاوب RTL/LTR**:
   - اكتشاف وإصلاح استدعاء `useEdgeSwipeToOpen` بعد `return` مبكر في `AdminPortalApp.tsx` و`MerchantPortalApp.tsx` و`SystemAdminApp.tsx` عبر معاينة Playwright، وإعادة التحقق بـ `0 console errors`.
   - تقليص أحجام مجلدات الجوال بحذف مخلفات البناء القديمة (`apps/mawasil-customer`: `14M -> 969K`، `apps/mawasil-driver`: `6.4M -> 432K`).

---

## 3. نتائج الاختبارات الآلية والتحقق الشامل

- **اختبارات CI والوحدة (`npm run test:ci`)**: **31 / 31 PASSED**.
- **اختبار المطاعم الحقيقية والتوجيه الذكي (`npx tsx --test src/server/smartDispatchAndRealStores.test.ts`)**: **1 / 1 PASSED** (PostgreSQL + WebSocket حيان).
- **اختبار التزامن والسباقات (`npx tsx --test src/server/realtimeAndConcurrency.test.ts`)**: **1 / 1 PASSED**.
- **اختبار الأمان والصلاحيات (`npx tsx --test src/server/securityAudit.test.ts`)**: **1 / 1 PASSED**.
- **اختبار دورة الطلب التجارية الشاملة (`npx tsx --test tests/e2e_ecosystem.test.ts`)**: **1 / 1 PASSED**.
- **المعرض التفاعلي + التقرير التفصيلي**: راجع `/WESAL_REAL_RESTAURANTS_AND_SMART_DISPATCH_REPORT.md` و`/WESAL_UI_SHOWCASE/index.html`.

