# WESAL — تقرير تشغيل المطاعم الحقيقية والتوجيه الذكي للطلبات
**Real Registered Restaurants & Smart Dispatch Engineering Report**

## 1. الحالة التوثيقية الصارمة — حالة المكونات الثمانية (Strict Status Ledger)
| # | المكون / التطبيق | الحالة الفعلية | الدليل الفعلي المُتحقق منه |
|---|------------------|---------------|----------------------------|
| 1 | `WESAL CUSTOMER (Mobile)` | **BLOCKED (Locally) / PARTIALLY VERIFIED (Code)** | تحليل Syntax ناجح؛ تجميع `.apk`/`.ipa` محجوب محلياً لغياب Android SDK / macOS Xcode. تم تنظيف `dist-native/` و`dist-web/` فتقلص المجلد من `14M` إلى `969K`. |
| 2 | `WESAL DRIVER (Mobile)` | **BLOCKED (Locally) / PARTIALLY VERIFIED (Code)** | تعديل `DriverWorkspace.tsx` لإزالة العرض المقبول/المرفوض فوراً وتحسين رسالة الحالة الفارغة؛ فحص `esbuild` ناجح (`0 errors`)؛ التجميع الأصيل محجوب محلياً لغياب Android SDK/Xcode. الحجم تقلص من `6.4M` إلى `432K`. |
| 3 | `WESAL MERCHANT` | **VERIFIED (Web) / PARTIALLY VERIFIED (Desktop)** | قائمة Drawer متجاوبة RTL/LTR وخطوات `ACCEPT -> PREPARING -> READY_FOR_PICKUP` تعمل وتفعل التوجيه الذكي مع عزل كامل للمتاجر (`403` عبر المتاجر). |
| 4 | `WESAL KDS` | **VERIFIED (Web)** | لوحة المطبخ KDS تزامن مباشر عبر WebSocket مع مؤقتات SLA وتمرير الجاهزية (`READY_FOR_PICKUP`). |
| 5 | `WESAL ADMIN` | **VERIFIED (Web)** | تم بناء مركز إدارة التوجيه الذكي/اليدوي `DispatchControlCenter.tsx` والتحقق منه فعلياً عبر Chromium (`0 console errors`, `0 horizontal overflow`, RTL mobile drawer). |
| 6 | `WESAL DESKTOP (Windows)` | **PARTIALLY VERIFIED (Renderer) / BLOCKED (.exe)** | ترجمة `renderer` بـ `tsc --noEmit` و`vite build:renderer` ناجحة (`dist-renderer/assets/index-Bt133bR1.js`, 607.44 kB) مع `DesktopDispatchCenter.tsx` و`DesktopDrawerLayout.tsx`؛ حزمة Windows `.exe` تتطلب `electron-builder` على Windows/CI. |
| 7 | `WESAL WEB` | **VERIFIED** | متجر العملاء + الوضعان المزدوجان (`Testing` / `Production`) + قائمة Drawer موحدة بدون أي أخطاء وحدة تحكم أو overflow. |
| 8 | `WESAL BACKEND / API / DB` | **VERIFIED** | اجتياز **35 / 35** اختباراً (31 وحدة/CI + 4 تكامل حي مع PostgreSQL وWebSocket). |
| 9 | `GitHub Actions Workflow` | **VERIFIED (YAML & CI Test Script) / BLOCKED (Remote Push)** | إصلاح خطأ السطر **289** و**568** في `.github/workflows/mawasil-release.yml` via `js-yaml` (`YAML_VALID=true`) و`npm run test:ci` (31/31)؛ الدفع إلى GitHub محجوب هنا لعدم وجود `.git/` أو `GITHUB_TOKEN`. |

---

## 2. جرد المطاعم والمتاجر الحقيقية في PostgreSQL (بدون أي تزييف)
تم الاستعلام مباشرة عن جدول `stores` في قاعدة بيانات PostgreSQL الحية:
1. **`qasr-saba-royal-kitchen` (`id=44`)** — مطاعم قصر سبأ الملكي (صنعاء، `zoneId=4`) — **VERIFIED**
2. **`mocha-craft-roastery` (`id=45`)** — محمصة وكافيه بن المخا (صنعاء، `zoneId=4`) — **VERIFIED**
3. **`al-khair-central-market` (`id=46`)** — أسواق الخير المركزية — تموينات (صنعاء، `zoneId=4`) — **VERIFIED**
4. **`al-shifa-modern-pharmacy` (`id=47`)** — صيدلية الشفاء الحديثة — 24 ساعة (صنعاء، `zoneId=4`) — **VERIFIED**
5. **`aden-harbor-seafood-grill` (`id=48`)** — مشويات ميناء عدن البحري (عدن، `zoneId=5`) — **VERIFIED**
6. **`taiz-dates-spices-heritage` (`id=49`)** — بيت التراث والبهارات التعزية (تعز، `zoneId=6`) — **VERIFIED**

> **بيان شفافية بخصوص مطعم «حرفي»:** المطعم المسمى «حرفي» غير موجود إطلاقاً في جدول `stores` بقاعدة بيانات PostgreSQL (كما أثبت اختبار `smartDispatchAndRealStores.test.ts` عدم وجود أي سجل أو `slug` مطابق). كما لوحظ وجود متاجر/سائقين تجريبيين قدماء في DB (`id=28, 29` وسائقي العرض `id=20, 21` بآخر إشارة GPS بتاريخ `2026-12-15` مما يجعل فلتر الحداثة يستبعدهما تلقائياً باعتبارهما `STALE_GPS`).

---

## 3. محرك التوجيه الذكي واليدوي بدون تعارض (`AUTO` & `MANUAL`)
1. **حالة المنصة المحفوظة (`platform_settings.key = 'dispatch_config'`)**:
   - الوضع الافتراضي: **`AUTO`** (`driverOfferTimeoutSec: 90`, `maxLocationAgeMins: 15`, `retryCooldownSec: 20`, `maxAutoRetries: 3`).
   - التبديل إلى **`MANUAL`**: يلغي جميع مؤقتات إعادة المحاولة المجدولة، ويضع الطلبات الجاهزة في `queues.waiting` (`DISPATCH_AWAITING_MANUAL`) مع إشعار فوري للإدارة (`DISPATCH_ALERT`) دون إرسال أي عروض تلقائية منعاً لأي تعارض.
2. **معايير الأهلية والاستبعاد في `src/core/dispatchEngine.ts` و`src/server/dispatchService.ts`**:
   - التحقق الصارم بالترتيب:
     1. رفض أو انتهاء صلاحية سابق على نفس الطلب (`PREVIOUSLY_DECLINED_OR_EXPIRED`).
     2. اعتماد التوثيق (`NOT_VERIFIED` إذا `verificationStatus !== 'APPROVED'`).
     3. حالة الاتصال (`OFFLINE`).
     4. الطاقة الاستيعابية للمهام الجارية (`MAX_ACTIVE_TASKS` >= 2).
     5. نطاق المدينة/المنطقة (`WRONG_ZONE`).
     6. توفر الإحداثيات (`MISSING_GPS`) وطابعها الزمني (`NO_RECENT_GPS`) وحداثتها (`STALE_GPS` إذا تجاوزت `maxLocationAgeMins` = 15 دقيقة).
     7. المسافة ضمن نطاق التوصيل (`OUT_OF_RADIUS`).
   - الترتيب الذكي للمؤهلين: أقل عدد مهام نشطة -> أسرع ETA محسوب حسب نوع المركبة (`estimatePickupEtaMinutes`: `MOTORCYCLE` / `BICYCLE` / `CAR`) -> أقرب مسافة -> أعلى تقييم.
3. **إزالة العروض المقبولة والمرفوضة من حساب المندوب (`getDriverLatestOffers`)**:
   - الاستعلام الآن يشترط SQL `INNER JOIN orders` بحيث `driverAssignments.status = 'OFFERED'`, `expiresAt > NOW()`, `orders.status = 'READY_FOR_PICKUP'`, و`orders.driverId IS NULL`.
   - مع التحديث المتفائل الفوري في `DriverWorkspace.tsx` + `invalidateApiCache('/api/driver/')` وعند `resync` WebSocket، يستحيل عودة عرض مقبول أو مرفوض أو منتهٍ للظهور.
4. **التمرير عند الرفض أو انتهاء المهلة وتنبيه الإدارة**:
   - عند رفض المندوب (`/api/driver/offers/:id/reject`) أو عند فحص المهلة الخلفي كل 25 ثانية (`sweepExpiredOffersAndCascade()`): يتم تمرير الطلب فوراً لأقرب مندوب مؤهل تالٍ في وضع `AUTO`.
   - عند عدم وجود أي مندوب مؤهل: تُسجل واقعة `DISPATCH_NO_ELIGIBLE_DRIVER` مع تفصيل أسباب الاستبعاد ويُرسل تنبيه فوري لإدارة المنصة عبر الجدول والـ WebSocket (`dispatch:needs_attention`).

---

## 4. المراجعة البصرية والملاحة الموحدة (Playwright Chromium + UI Showcase)
- إصلاح خطأ React Rules of Hooks المكتشف أثناء المعاينة الحية عبر Chromium بتحريك `useEdgeSwipeToOpen` قبل أي `return` مبكر في `AdminPortalApp.tsx` و`MerchantPortalApp.tsx` و`SystemAdminApp.tsx`.
- درج تنقل واحد متجاوب RTL/LTR (`ResponsivePortalDrawer.tsx` و`DesktopDrawerLayout.tsx`) بدون أشرطة متضاربة:
  - تم التحقق آلياً في عرض الجوال `390x844`: `dir="rtl"`, `drawerRect: { left: 102, right: 390, width: 288 }`, `overflowX: false`, `Escape` يغلق الدرج فوراً، وأخطاء Console = `0`.
- لقطات موثقة في `public/showcase/` و`WESAL_UI_SHOWCASE/index.html`:
  - `storefront_real_restaurants.png`
  - `admin_dispatch_center.png`
  - `admin_mobile_drawer_rtl.png`

---

## 5. المعوقات البيئية المتبقية (`BLOCKED` بوضوح وصدق)
1. **GitHub Remote Push & GitHub Actions Run**: حاوية AI Studio لا تحتوي على مجلد `.git` أو `gh` CLI أو `GITHUB_TOKEN`. يظل دفع التعديلات وتشغيل الـ Workflow السحابي معلّقاً حتى يُرفع المستودع محلياً.
2. **التجميع المحلي لملفات `.apk` و`.ipa` و`.exe`**: حاوية Linux الحالية لا تضم Android SDK/Gradle ولا macOS Xcode ولا Electron NSIS builder؛ ولذلك تتطلب المخرجات التنفيذية النهائية تشغيل GitHub Actions المُصلح في `.github/workflows/mawasil-release.yml`.
