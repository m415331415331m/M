# WESAL — REAL-WORLD CROSS-PLATFORM VERIFICATION & ROOT-CAUSE ACCEPTANCE REPORT

> **تاريخ التحقق:** 2026-12-25 / 2026-12-26 (UTC)  
> **النطاق:** منظومة وِصَال (`WESAL`) — الموقع العام (`/`), بوابة التاجر (`/merchant`), لوحة الإدارة (`/admin`), الخادم المركزي وقاعدة بيانات PostgreSQL (`/api/*` + WebSocket `/ws`), عميل Android/iOS للعملاء (`apps/mawasil-customer`), عميل Android/iOS للمندوبين (`apps/mawasil-driver`), تطبيق سطح المكتب (`apps/mawasil-desktop`), وسلسلة البناء والنشر (`v2.4.0-17` / `.github/workflows/mawasil-release.yml`).

---

## 1. الملخص التنفيذي الحاسم

| المحور | الحالة المعتمدة | الخلاصة الواقعية المبنية على التنفيذ الفعلي |
| :--- | :--- | :--- |
| **توحيد الحساب وهوية الجلسات والصورة الشخصية والملف** | `VERIFIED_CROSS_PLATFORM` (Web Desktop + Mobile Viewport + Backend/PostgreSQL) | تم تسجيل حساب عميل حقيقي عبر متصفح `A` (Desktop `1440x900`)، ورفع صورة حقيقية PNG عبر `/api/uploads` وحفظ `avatarUrl`، وتحديث الاسم والهاتف والعنوان، ثم تسجيل الدخول لنفس الحساب من متصفح `B` منفصل (`390x844`) — تطابق `userId`، وظهرت نفس الصورة الشخصية والاسم والهاتف والعنوان والجلسات النشطة، وبعد الخروج عاد `/api/auth/me` بـ `401` ثم استعاد الحساب كافة بياناته عند إعادة الدخول. |
| **اعتماد المتجر/المطعم والظهور الفوري والتعديلات** | `VERIFIED_CROSS_PLATFORM` (Merchant Web + Admin Web + Customer Web) | تسجيل مطعم جديد (`PENDING`) من `/merchant` -> رفع وثيقة KYC + تصنيف + وجبة مع صورة وسعر -> كان مخفياً في `/` قبل الاعتماد -> اعتمدته الإدارة من `/admin` -> ظهر المطعم فوراً في `/` **دون إعادة تحميل الصفحة (`appearedWithoutReload: true`)** -> انعكاس تعديل السعر (`3500 -> 3800`) والإغلاق المؤقت وإعادة الفتح لحظياً. |
| **المندوبون، منع الإحداثيات الوهمية، وخريطة العمليات** | `PARTIALLY_VERIFIED` (`VERIFIED_CROSS_PLATFORM` للخادم + لوحة الإدارة؛ `BLOCKED_EXTERNAL` للعتاد الفعلي على الهاتف) | خلو ملفات المندوب من أي fallback وهمي (`15.3694, 44.191`) عند غياب GPS، عرض `"الموقع غير متاح"` صراحة في الخرائط ولوحة الإدارة، ظهور المندوب المتصل بإحداثيات حية و`lastLocationAt` والمندوب غير المتصل بلا GPS ضمن `approvedDrivers` في `/admin` Live Ops Map. |
| **دورة الطلب الكاملة + التزامن وحالات الفشل** | `VERIFIED_CROSS_PLATFORM` (UI + API + DB) | دورة كاملة حقيقية: إنشاء الطلب من واجهة العميل (`MW-2026-721856`) -> قبول/تحضير/جاهزية وتوجيه من KDS `/merchant` -> استلام العرض وقبوله وإتمام `ARRIVED_AT_STORE -> PICKED_UP -> ON_THE_WAY -> DELIVERED` -> ظهور `تم التوصيل` ونقاط الولاء (`10`) لحظياً في شاشة العميل. بالإضافة لنجاح سباق قبول عرض مزدوج (`200`/`409`)، وإصلاح وتثبيت سباق `X-Idempotency-Key` المتزامن (3 طلبات متوازية = طلب واحد)، والإلغاء والرفض والصنف غير المتاح والخروج أثناء طلب نشط. |
| **تشغيل تطبيقات الجوال APK / IPA / EXE الفعلية وربطها بالإنتاج** | `BLOCKED_EXTERNAL` | الخادم الإنتاجي `mawasil-ultimate-enterprise-ecosystem.ai.studio` غير قابل للوصول من داخل بيئة الحاوية (`PROD_UNREACHABLE` / Timeout)، ولا توجد أجهزة Android/iOS مادية أو محاكيات متصلة، ولا يوجد `.ipa` لنظام iOS في إصدار GitHub `v2.4.0-17`، كما أن حزمة `v2.4.0-17` (المنشورة بتاريخ `2026-12-18`) تسبق الإصلاحات المحلية المنفذة على الكود بتاريخ `2026-12-25/26`. |

---

## 2. تدقيق البيئات والروابط وقواعد البيانات

تم التحقق الفعلي من عناوين الاتصال لكل منصة وحالة الوصول إليها:

| المنصة / العميل | مصدر تحديد عنوان API | العنوان المضبوط فعلياً | حالة الاتصال من بيئة التحقق | الحالة |
| :--- | :--- | :--- | :--- | :--- |
| **موقع العملاء وبوابات التاجر والإدارة (`Web Dev`)** | Relative `/api/*` + `ws(s)://.../ws` في `src/lib/apiClient.ts` | `http://localhost:3000` (متصل بقاعدة PostgreSQL محلية) | `200 OK` (`database: "connected"`) | `VERIFIED_CROSS_PLATFORM` |
| **عميل العملاء (`apps/mawasil-customer`)** | `app.json` (`extra.apiUrl`), `eas.json`, `src/api/client.ts` | `https://mawasil-ultimate-enterprise-ecosystem.ai.studio` | Timeout (`PROD_UNREACHABLE` — IPv6 فقط من الحاوية دون رد) | `BLOCKED_EXTERNAL` |
| **عميل المندوبين (`apps/mawasil-driver`)** | `app.json` (`extra.apiUrl`), `eas.json`, `src/api/client.ts` | `https://mawasil-ultimate-enterprise-ecosystem.ai.studio` | Timeout (`PROD_UNREACHABLE`) | `BLOCKED_EXTERNAL` |
| **تطبيق سطح المكتب (`apps/mawasil-desktop`)** | `src/main.ts` + `renderer/src/App.tsx` (عند التشغيل عبر `file://`) | `https://mawasil-ultimate-enterprise-ecosystem.ai.studio` | `tsc --noEmit` نجح محلياً؛ الاتصال بالرابط الإنتاجي غير متاح من الحاوية | `PARTIALLY_VERIFIED` |
| **بيئة المعاينة السحابية المرجعية (`ais-pre-...`)** | غير مضمنة في إعدادات التطبيقات (محظور عبر `ci-preflight-verify.mjs`) | `https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app/api/health` | `HTTP/2 404` | `BLOCKED_EXTERNAL` |
| **حالة Git / GitHub Repository (`m415331415331m/M`)** | استعلام حي لـ GitHub Releases & Actions API | أحدث إصدار منشور: `v2.4.0-17` (`2026-12-18T22:37:43Z`) / آخر Run ناجح `51665096796` | مسار `/app/applet` لا يحتوي على مجلد `.git` لدفع التعديلات الجديدة إلى GitHub تلقائياً | `BLOCKED_EXTERNAL` |

---

## 3. الاختبار المتكامل الشامل لتوحيد الحسابات (`Account Unification`)

- **المرجع التجريبي المؤقت (تم حذفه بعد التحقق):** مستخدم عميل `#1194` (تم إنشاؤه من واجهة `/register` في متصفح Chrome Headless `A`).
- **الخطوات المنفذة فعلياً عبر Playwright (`browserA` `1440x900` + `browserB` `390x844`):**
  1. التسجيل عبر `/register` في `browserA` -> انتقال تلقائي إلى `/` ببيانات الجلسة.
  2. فتح `/account` -> رفع صورة PNG صالحة (`POST /api/uploads` -> `/api/uploads/9225ee45-ae59-4b8b-80de-db58226923f3.png`) وتعديل الاسم (`عميل موحد محدّث B`) والهاتف (`+967771234999`) وحفظ الملف الشخصي (`PATCH /api/auth/profile`) -> إضافة عنوان توصيل (`صنعاء - حدة - شارع الخمسين`).
  3. فتح متصفح مستقل `browserB` بحجم جوال (`390x844`) وتسجيل الدخول بنفس البريد وكلمة المرور -> الانتقال إلى `/account`:
     - نفس `userId: 1194`.
     - ظهور الصورة الشخصية المرفوعة محملة بنجاح (`complete: true, naturalWidth: 16`).
     - ظهور الاسم المحدث والهاتف والعنوان المحفوظ وقائمة الجلسات النشطة (`WEB` و`CUSTOMER`).
  4. تنفيذ تسجيل الخروج (`خروج`) في `browserB` -> التأكد من عودة `/api/auth/me` برمز `401` وخلو الجلسة -> إعادة تسجيل الدخول -> استعادة `userId: 1194` والصورة الشخصية والعنوان المحفوظ.
  5. **مراجعة عملاء الجوال (`CustomerWorkspace.tsx` و`DriverWorkspace.tsx`):** تمت إضافة ربط وحفظ ومعاينة `avatarUrl` في عميل العملاء والمندوبين على مستوى الكود وفحصهما بنيوياً، مع تعذر التشغيل الفعلي على الهاتف/المحاكي (`BLOCKED_EXTERNAL` لعملاء الجوال، `VERIFIED_CROSS_PLATFORM` عبر متصفحي الويب والخادم).

---

## 4. اختبار اعتماد المتاجر والمطاعم والظهور الفوري والتعديلات

- **الحالة:** `VERIFIED_CROSS_PLATFORM`
- **السجل التجريبي المؤقت (تم حذفه بعد التحقق):** تاجر/متجر `#119` (`مطعم النخبة الاختباري`)، منتج `#133` (`كباب اختباري خاص`).
- **ما تم التحقق منه فعلياً في الواجهات الحية:**
  1. التسجيل من بوابة `/merchant` -> رفع وثيقة توثيق (`POST /api/uploads` + `/api/merchant/documents`) -> إنشاء تصنيف `"المشويات الاختبارية"` ومنتج `"كباب اختباري خاص"` بسعر `3500` ومخزون `10` مع صورة مرفوعة.
  2. فتح واجهة العملاء `/` في جلسة مستقلة قبل الاعتماد -> التأكد من **عدم** ظهور المطعم (`visibleBeforeApproval: false`).
  3. فتح لوحة الإدارة `/admin` -> تبويب `التجار والمتاجر` -> التحقق من وجود طلب الاعتماد -> النقر على **`اعتماد وتفعيل فوري`**.
  4. التحقق في نافذة العميل المفتوحة **بدون إعادة تحميل الصفحة**: ظهر `"مطعم النخبة الاختباري"` تلقائياً عبر WebSocket (`appearedWithoutReload: true`).
  5. تعديل سعر المنتج في `/merchant` (`3500 -> 3800`) وتفعيل الإغلاق المؤقت (`isTemporarilyClosed: true`) -> تحقق الواجهة الحية للعميل من حالة الإغلاق والسعر المحدّث `3800` ثم إعادة فتح المتجر.

---

## 5. اختبار المندوبين والـ GPS الفعلي والخرائط والتوثيق

- **الحالة:** `PARTIALLY_VERIFIED` (`VERIFIED_CROSS_PLATFORM` للخادم + لوحة الإدارة؛ `BLOCKED_EXTERNAL` لاختبار أذونات GPS الفعلية على جهاز الهاتف).
- **نتائج الفحص الفعلي:**
  1. تسجيل مندوبين عبر `/api/auth/register` (`role: 'DRIVER'`) (`#225` و`#226`) + رفع وثيقة هوية للمندوب `#225` -> القيم الابتدائية في DB هي `currentLat: null, currentLng: null, verificationStatus: 'PENDING'` (لا توجد أي إحداثيات افتراضية وهمية).
  2. اعتماد المندوبين من واجهة `/admin` -> تبويب `المندوبون والأسطول` (`اعتماد المندوب`).
  3. تفعيل اتصال المندوب `#225` عبر `POST /api/driver/availability` مع إحداثيات `15.3547, 44.2066`، وإبقاء المندوب `#226` غير متصل ودون GPS.
  4. التحقق في تبويب **`غرفة العمليات المباشرة` (`Live Ops Map`)** في `/admin`:
     - ظهر المندوب `#225` على الخريطة كمتصل (`locationStatus: "LIVE"`, `gpsFresh: true`, إحداثيات `15.3547, 44.2066` وختم `lastLocationAt`).
     - ظهر المندوب `#226` في قائمة المندوبين المعتمدين بحالة **`غير متصل`** وعبارة صريحة **`الموقع غير متاح`** (`locationStatus: "UNAVAILABLE"`).
  5. مراجعة تطبيق المندوب (`LiveRouteMap.tsx`, `DriverWorkspace.tsx`, `apps/mawasil-driver/App.tsx`): أُزيلت جميع الإحداثيات الافتراضية الوهمية (`15.3694, 44.2066` / `15.3547, 44.2066`) عند عدم توفر GPS، وأضيف مستمع Deep Link (`wesaldriver://`) لتحديث ملف المندوب فور فتح التطبيق من الإشعارات أو الروابط.
  6. **الأجهزة الحقيقية (`BLOCKED_EXTERNAL`):** رفض إذن الموقع من نظام التشغيل، دقة GPS في الحركة الواقعية، وإشعارات Push الحية عبر FCM/APNs على جهاز مادي لم تُختبر فعلياً لعدم توفر أجهزة/محاكيات ومفاتيح Push مهيأة في الحاوية.

---

## 6. اختبار دورة الطلب الكاملة وحالات الفشل والتزامن

| الحالة المختبرة | المسار المنفذ | النتيجة الفعلية | الحالة |
| :--- | :--- | :--- | :--- |
| **الدورة الكاملة من الواجهات (`Happy Path`)** | Customer UI (إضافة للسلة + `تأكيد الطلب الآن` -> طلب `#328` `MW-2026-721856`) -> Merchant KDS UI (`قبول` -> `بدء التحضير` -> `جاهز وتوجيه المندوب`) -> Driver Offer `#253` Accept -> `ARRIVED_AT_STORE` -> `PICKED_UP` -> `ON_THE_WAY` -> `DELIVERED` | وصل إشعار التوصيل لحظياً لشاشة العميل `/track/328` دون Reload مع إضاءة كل المراحل حتى `تم التوصيل` وزيادة نقاط الولاء إلى `10` | `VERIFIED_CROSS_PLATFORM` |
| **سباق قبول عرض التوصيل المزدوج (`Double-Accept Race`)** | طلب متزامن `Promise.all` على نفس العرض (`POST /api/driver/offers/:id/accept`) | فوز واحد بـ `200 OK` ورفض الآخر بـ `409 Conflict` | `VERIFIED_CROSS_PLATFORM` |
| **سباق الإرسال المكرر للطلب (`Concurrent X-Idempotency-Key`)** | **اكتشاف وإصلاح خلل حقيقي:** قبل الإصلاح أنشأ طلبان متوازيان بنفس المفتاح طلبين (`329` و`330`). بعد إضافة `pg_advisory_xact_lock` داخل المعاملة: 3 طلبات متوازية بنفس `X-Idempotency-Key` | إنشاء طلب واحد فقط (`id: 333`) مع استجابة `201` مرة و`200 deduplicated` مرتين | `VERIFIED_CROSS_PLATFORM` |
| **رفض الصنف غير المتاح (`Unavailable Item`)** | تعطيل المنتج (`isAvailable: false`) ثم `POST /api/customer/orders` | رفض صريح `400` (`Product 133 is unavailable in this store`) | `VERIFIED_CROSS_PLATFORM` |
| **إلغاء العميل للطلب (`Customer Cancel`)** | `POST /api/customer/orders/:id/cancel` | نجاح `200` وحالة نهائية `CANCELLED` | `VERIFIED_CROSS_PLATFORM` |
| **رفض التاجر للطلب (`Merchant Reject`)** | `POST /api/merchant/orders/:id/reject` | نجاح `200` وحالة نهائية `REJECTED` | `VERIFIED_CROSS_PLATFORM` |
| **تسجيل الخروج أثناء وجود طلب نشط** | فتح `/track/332` -> `خروج` من `/account` -> فحص `/api/auth/me` -> إعادة تسجيل الدخول | فصل نظيف (`401` بعد الخروج) واستعادة الطلب النشط وحالته (`COURIER_ASSIGNED`) بعد الدخول | `VERIFIED_CROSS_PLATFORM` |

---

## 7. تدقيق التحديث اللحظي والـ Fallback واستعادة الاتصال

- **WebSocket الأساسي + التحديث الصامت بدون Reload:** مُتحقق عملياً عبر متصفحي Chrome منفصلين في ظهور المتجر المعتمد في `/` وفي تحديث تتبع الطلب حتى `تم التوصيل`.
- **Fallback إلى HTTP Polling:** في `src/core/networkResilience.ts` و`src/lib/apiClient.ts` وعملاء الجوال (`resolveRealtimeConnectionState`) يتحول الاتصال بعد `5000ms` (`WS_FALLBACK_AFTER_MS`) إلى Polling كل `12000ms` (`WS_POLLING_INTERVAL_MS`)، ومغطى بالاختبارات الآلية (`networkResilience.test.ts`).
- **اكتشاف وإصلاح عاصفة `429 Too Many Requests` الحقيقية:** عند التحديث المتسارع في لوحة التاجر `/merchant`، أدى تكرار 7 طلبات `GET` متوازية لكل حدث WebSocket مع قيام `apiClient.ts` بإعادة محاولة `429` كل `350ms` ومحدد معدل `300/min` إلى 44 خطأ `429` في Console؛ وبعد الإصلاح (جمع أحداث WS بـ `280ms` debounce، واحترام ترويسة `Retry-After` في `apiClient.ts`، ورفع الحد العام إلى `900/min` مع إبقاء حدود الدخول الصارمة) أصبحت جميع الجلسات تعمل بـ **0 أخطاء Console**.

---

## 8. قائمة الأسباب الجذرية المكتشفة والإصلاحات المطبقة

1. **نقص دعم `avatarUrl` عبر المنظومة عند التعديل والردود والبث اللحظي:**
   - **الملفات المعدلة:** `src/middleware/auth.ts`, `src/server/routes.ts`, `src/server/routesInAppCalls.ts`, `src/types/ecosystem.ts`, `src/portals/CustomerWebsiteApp.tsx`, `apps/mawasil-customer/src/types.ts`, `apps/mawasil-customer/src/screens/CustomerWorkspace.tsx`, `apps/mawasil-driver/src/types.ts`, `apps/mawasil-driver/src/screens/DriverWorkspace.tsx`.
   - **الإصلاح:** إضافة التحقق وتخزين `avatarUrl` في `PATCH /api/auth/profile` وبثه في `user:updated` وإعادته في استجابات المصادقة، وإضافة الرفع/المعاينة في واجهة الويب والملفات المصدرية لتطبيق العميل والمندوب.
2. **عرض إحداثيات وهمية عند غياب GPS وغياب المندوبين غير المتصلين في Live Ops:**
   - **الملفات المعدلة:** `apps/mawasil-driver/src/components/LiveRouteMap.tsx`, `apps/mawasil-driver/src/screens/DriverWorkspace.tsx`, `src/server/routesEnterpriseAddons.ts`, `src/portals/AdminPortalApp.tsx`.
   - **الإصلاح:** إزالة الإحداثيات الافتراضية (`15.3694, 44.2066`) في تطبيق المندوب وعرض `"الموقع غير متاح حالياً"` صراحة، وإرجاع كل المندوبين المعتمدين في `GET /api/admin/live-ops` (`approvedDrivers`) مع `locationStatus: 'LIVE' | 'STALE' | 'UNAVAILABLE'` و`lastLocationAt`.
3. **غياب معالجة Deep Link الواردة في تطبيق المندوب (`wesaldriver://`):**
   - **الملف المعدل:** `apps/mawasil-driver/App.tsx`.
   - **الإصلاح:** إضافة `Linking.getInitialURL()` و`Linking.addEventListener('url', ...)` لتحديث ملف المندوب وحالة الاعتماد فوراً عند فتح التطبيق عبر رابط خارجي أو إشعار.
4. **سباق التزامن في `X-Idempotency-Key` عند إنشاء الطلبات (`POST /api/customer/orders`):**
   - **الملف المعدل:** `src/server/routes.ts`.
   - **الإصلاح:** استخدام `pg_advisory_xact_lock(hashtext('order_idem:' || customerId || ':' || idempotencyKey))` وإعادة فحص الوجود داخل `db.transaction` قبل خصم المحفظة/المخزون وإدراج الطلب.
5. **عاصفة طلبات `429 Too Many Requests` في بوابة التاجر والإدارة (`MerchantPortalApp` / `AdminPortalApp`):**
   - **الملفات المعدلة:** `server.ts`, `src/lib/apiClient.ts`, `src/portals/MerchantPortalApp.tsx`, `src/portals/AdminPortalApp.tsx`.
   - **الإصلاح:** إضافة `280ms` debounce لتحديثات WebSocket، منع إعادة محاولة `429` المتسارعة عند وجود `Retry-After > 2s`، ورفع سقف `/api` العام إلى `900/min` مع الحفاظ على قيود حماية تسجيل الدخول (`120/min` و`40/min`).

---

## 9. تقرير التطبيقات التنفيذية والبناء والنشر ونتائج الفحوصات

- **فحص البناء والأنواع والاختبارات المحلية (بعد آخر تعديل):**
  - `compile_applet` (بناء Vite للإنتاج): **ناجح (`0` أخطاء)**.
  - `lint_applet` (`tsc --noEmit` للموقع والخادم): **ناجح (`0` أخطاء)**.
  - `npx tsc --noEmit -p apps/mawasil-desktop/tsconfig.json`: **ناجح (`0` أخطاء)**.
  - `npm test`: **61 / 61 ناجح**.
  - `npm run test:ci`: **77 / 77 ناجح** (ضمن suite `HTTP Compression` و`External Providers`).
  - `npm run preflight`: **17 / 17 PASS** (`0` فشل، `0` تحذير).
- **أحجام وروابط حزم الإصدار المنشور `v2.4.0-17` (فحص `HEAD` فعلي = `HTTP 200`):**
  - `WESAL-Customer.apk`: `30,201,048` بايت (`HTTP 200`)
  - `WESAL-Customer.aab`: `23,489,051` بايت (`HTTP 200`)
  - `WESAL-Driver.apk`: `29,465,328` بايت (`HTTP 200`)
  - `WESAL-Driver.aab`: `22,784,128` بايت (`HTTP 200`)
  - `WESAL-Desktop-Setup.exe`: `80,771,689` بايت (`HTTP 200`)
  - `WESAL-Web-Production.tar.gz`: `2,846,816` بايت (`HTTP 200`)
  - `SHA256SUMS.txt`: `757` بايت (`HTTP 200`)
  - **ملف iOS `.ipa`:** غير موجود في الإصدار.
  - **تنبيه جوهري:** حزمة `v2.4.0-17` منشورة بتاريخ `2026-12-18` ولا تتضمن إصلاحات `2026-12-25/26` المطبقة محلياً حتى يتم دفع التعديلات وإطلاق بناء جديد في GitHub Actions.

---

## 10. القيود الخارجية والموانع الصريحة (`BLOCKED_EXTERNAL`)

1. **الوصول إلى الخادم الإنتاجي (`mawasil-ultimate-enterprise-ecosystem.ai.studio`):** تعذر الوصول إليه من بيئة الاختبار (`Timeout`)؛ وبالتالي لم يتم التحقق من قاعدة البيانات الإنتاجية الحية ولا من تزامن التطبيقات المنشورة معها (`BLOCKED_EXTERNAL`).
2. **أجهزة الجوال الحقيقية (Android / iOS) وتطبيق Windows المثبّت:** لا تتوفر أجهزة مادية أو محاكيات iOS/Android أو بيئة Windows لتثبيت `.apk` / `.exe` واختبار أذونات GPS الحية، الكاميرا الفعلية، وPush Notifications عبر FCM/APNs على جهاز حقيقي (`BLOCKED_EXTERNAL`).
3. **مزامنة GitHub وبناء حزم محدثة:** مجلد العمل المحلي يفتقر إلى مستودع `.git` لدفع الإصلاحات وتشغيل workflow `WESAL (وِصَال) — Stable Release Build` لإخراج إصدار لاحق لـ `v2.4.0-17` (`BLOCKED_EXTERNAL`).
4. **متطلب تشغيلي موصى به للإغلاق:** دفع الكود المحدّث إلى فرع `main` -> انتظار نجاح جميع وظائف `mawasil-release.yml` -> التحقق من نشر الخادم الإنتاجي وتشغيله -> تثبيت الحزمة الجديدة (`APK` / `Desktop .exe`) على جهاز فعلي وإعادة اختبار مسارات الجوال على الخادم الحي.

---

## 11. تأكيد سلامة السجلات المحمية وضوابط الأمان الأساسية

- **تنظيف بيانات الاختبار وحماية السجلات الأساسية:** تم حذف كافة الحسابات والمتاجر والطلبات المؤقتة التي أُنشئت أثناء الاختبار (`users [1194,1195,1196,1198,1199]`, `merchants [119]`, `stores [119]`)، وتم التحقق برمجياً من عدم المساس بالسجلات المحمية:
  - `users`: `[1, 30, 996, 1022]` سليمة ومطابقة تماماً.
  - `stores`: `[97, 102]` (`هرفي`, `مطعم ريماس`) سليمة ومطابقة تماماً.
  - `orders`: `[325, 326]` (`MW-2026-579880`, `MW-2026-934503`) سليمة ومطابقة تماماً.
- **ضوابط الأمان الأساسية المطبقة:**
  - استخدام استعلامات SQL مُعلَمة (`Parameterized Queries`) عبر Drizzle ORM و`pg` لمنع حقن SQL.
  - التحقق الخادمي الصارم من المصادقة وصلاحيات الأدوار (`requireAuth` / `requireRole`) وحظر التسجيل العام كمسؤول أو تاجر عبر `/api/auth/register`.
  - إبقاء أسرار التوقيع ومزودي البريد والدفع والإشعارات في متغيرات البيئة على الخادم فقط دون أي مفاتيح سرية في تطبيقات العملاء أو الويب.
