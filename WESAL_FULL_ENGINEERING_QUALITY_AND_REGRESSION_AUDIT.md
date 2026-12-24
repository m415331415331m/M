# تقرير التدقيق الهندسي الشامل وبوابة الجودة لمنظومة وِصَال | WESAL
**FULL ENGINEERING QUALITY & REGRESSION AUDIT**

- **تاريخ الفحص والتحقق:** 2026-12-24
- **البيئة المختبرة محلياً:** `http://localhost:3000` (Express + Vite + PostgreSQL)
- **بيئة الإنتاج المعتمدة في الإعدادات:** `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`
- **آخر إصدار GitHub Release حي (رُصد عبر `/api/public/releases/latest`):** `v2.4.0-17` (نُشر في `2026-12-18T22:37:43Z`)
- **الحالة العامة للبيانات الحقيقية في PostgreSQL:** محفوظة كما هي دون مساس أو حقن بيانات وهمية — المتاجر المعتمدة الفعلية: `97: هرفي (Harfe)` و `102: مطعم ريماس` (كلاهما في مدينة `صنعاء`).

---

## 1. ملخص تنفيذي وحالة بوابات التحقق

| النطاق | الحالة | الخلاصة الدقيقة |
| :--- | :---: | :--- |
| الخادم الخلفي وواجهات API (`server.ts`, `src/server/*`) | **VERIFIED** | تم اجتياز اختبارات الوحدات والأمان والتزامن وتسجيل الدخول، وتفعيل ترويسات `no-store` للبيانات الحية، وإغلاق فجوات التحقق من الروابط ومعدل الطلبات. |
| بوابة الويب للعملاء (`CustomerWebsiteApp.tsx`) | **VERIFIED** | البناء والتصريف ناجحان، 0 أخطاء في Console، ولا يوجد تمرير أفقي (RTL/LTR/Mobile). تم إصلاح تعارض عقد حالة الازدحام وتسرب اسم المدينة بالعربية في الوضع الإنجليزي. |
| بوابات الإدارة والتجار (`/admin`, `/merchant`, `/downloads`) | **VERIFIED** | تحميل نظيف دون أخطاء في Console، مزامنة حية مع GitHub Release `v2.4.0-17`، وإضافة فحص لروابط صور التذاكر في لوحة الإدارة. |
| اختبارات الوحدات وPreflight (`test:ci`, `preflight`) | **VERIFIED** | `npm run test:ci`: **73/73 ناجح (0 فاشل)** — `npm run preflight`: **17/17 ناجح (0 تحذيرات)**. |
| فحص الأنواع والبناء للويب (`tsc --noEmit`, `compile_applet`) | **VERIFIED** | ناجح دون أخطاء (ملاحظة: مجلد `apps/` مستثنى من `tsconfig.json` الجذري ووضع `strict` غير مفعّل). |
| اختبار التوجيه الذكي القديم (`smartDispatchAndRealStores.test.ts`) | **STALE_FIXTURE** | فشل اختبار واحد بسبب افتراض قديم بوجود 6 متاجر تجريبية سابقة (`qasr-saba-royal-kitchen`, `aden-harbor-seafood-grill`) أُزيلت عمداً لإبقاء قاعدة البيانات حقيقية ونظيفة. |
| تطبيقات Android (`com.wesal.customer`, `com.wesal.driver`) | **PARTIALLY VERIFIED** | الكود المصدري وملفات الإعداد وخطوط الأيقونات وCI مُتحقق منها عبر `preflight` (17/17). لا تتوفر `node_modules` أو Android SDK/JDK داخل هذه الحاوية للبناء الأصلي؛ النسخ المبنية فعلياً (`v2.4.0-17`) منشورة عبر GitHub Actions (قبل تحديثات الصمود الشبكي الأخيرة). |
| تطبيقات iOS (`com.wesal.customer`, `com.wesal.driver`) | **BLOCKED_EXTERNAL** | فُحصت إعدادات `Podfile` و`Info.plist` و`app.json` بنجاح في `preflight`، لكن بناء ملفات `.ipa` وتوقيعها يتطلب بيئة macOS + Xcode وحساب/شهادات Apple Developer. (`available: false` في الإصدار `v2.4.0-17`). |
| تطبيق سطح المكتب Windows (`mawasil-desktop`) | **PARTIALLY VERIFIED** | إعدادات Vite/Oxc وNSIS/ASAR مُتحقق منها في `preflight`؛ لا تتوفر `node_modules` أو بيئة بناء Electron داخل هذه الحاوية. النسخة `v2.4.0-17` متاحة للتحميل على GitHub Releases. |
| الخدمات الخارجية (`TURN`, `FCM`, `APNS`, `VAPID`, `SMTP`, `SMS`) | **BLOCKED_EXTERNAL** | تتطلب مفاتيح وبيانات اعتماد إنتاجية خارجية غير متوفرة في بيئة الحاوية. |
| المكالمات الصوتية/المرئية WebRTC | **PARTIALLY VERIFIED** | مفعّلة في بوابات الويب عبر `InAppCallOverlay.tsx` فقط؛ تطبيقات الجوال لا تضم حزمة WebRTC أصلية حالياً (`microphonePermission: false` في تطبيق المندوب). |

---

## 2. العيوب المكتشفة، أسبابها الجذرية، والإصلاحات المنفّذة

### أ) عيوب حقيقية مكتشفة ومُصلَحة في جولة بوابة الجودة (Section 16)

1. **تعارض عقد API عبر المنصات (`busynessStatus`)**
   - **السبب الجذري:** الخادم في `src/server/routes.ts` يُرجع `'NORMAL' | 'BUSY' | 'PEAK'`، وتطبيق الجوال يتعامل مع `'PEAK'`، بينما بوابة الويب كانت تتحقق فقط من `'VERY_BUSY'` مما يظهر شارة «تجهيز سريع» الخضراء حتى في أوقات الذروة.
   - **الإصلاح:** تحديث النوع في `src/types/ecosystem.ts` ليشمل `'PEAK'` وتعديل منطق العرض في `src/portals/CustomerWebsiteApp.tsx` ليدعم `'PEAK'` و`'VERY_BUSY'` معاً.

2. **تسرب أسماء المدن العربية في الوضع الإنجليزي (Localization Leak)**
   - **السبب الجذري:** رُصد عبر متصفح Playwright الحي ظهور `Yemen · صنعاء · Local pricing (YER)` وكلمة `صنعاء` داخل بطاقات المتاجر عند التبديل إلى `EN`.
   - **الإصلاح:** إضافة قاموس `CITY_EN_MAP` والدالة `localizeCityName(city, lang)` في `src/core/i18n.ts` وتطبيقها في `src/portals/CustomerWebsiteApp.tsx` على المدينة الافتراضية ومدينة المتجر وتفاصيل المتجر. أُضيفت اختبارات وحدات في `src/core/securityValidators.test.ts` وتحققنا من النتيجة حياً في المتصفح (`Yemen · Sana'a · Local pricing (YER)` و`Sana'a` في البطاقات).

3. **تحصين جلب المستندات من الخادم ومنع الروابط غير الآمنة (Document Proxy & Redirects)**
   - **السبب الجذري:** مسار `GET /api/documents/:id/content` كان يجلب الروابط الخارجية دون تقييد عناوين الشبكة الداخلية أو التحقق من نوع المحتوى والحجم، كما كانت مسارات التحويل `/downloads/*` تقبل التحويل دون قفل البروتوكول.
   - **الإصلاح:**
     - إنشاء `src/core/securityValidators.ts` بدوال نقية ومختبرة: `isSafePublicFetchUrl` (تمنع عناوين `localhost` والشبكات الخاصة وبيانات السحابة الداخلية والبروتوكولات غير HTTP/HTTPS)، `isSafeRedirectUrl` (تسمح بـ `https:` فقط أو `http://localhost` للتطوير)، و`isSafeMediaMimeType` (تسمح فقط بـ PNG/JPEG/WEBP/GIF/PDF).
     - تفعيل التحقق مع `redirect: 'error'` وسقف حجم 5 ميجابايت في `src/server/routesUploadsAndAuthExtra.ts`.
     - تفعيل `isSafeRedirectUrl` داخل `redirectOrUnavailable` في `src/server/routesEnterpriseAddons.ts`.

4. **تقييد معدل الطلبات على إعادة تعيين كلمة المرور الحيوية**
   - **السبب الجذري:** مسار `/api/auth/biometric/reset-password` لم يكن محمياً بمُحدّد معدل الطلبات (`authWriteLimiter`).
   - **الإصلاح:** إضافة `authWriteLimiter` للمسار في `server.ts`.

5. **تحصين التحقق من النسخ الاحتياطية وحفظ إصدارات التطبيقات**
   - **السبب الجذري:** مقارنة checksum في `POST /sysadmin/backups/verify` لم تكن ثابتة الزمن، وحفظ `saveAppVersions` كان يحتاج تحققاً أوضح من كون المدخل كائن JSON عادياً وليس مصفوفة.
   - **الإصلاح:** استخدام `crypto.timingSafeEqual` للتحقق من checksum والتحقق الصريح من نوع الكائن في `src/server/routesSysAdmin.ts`.

6. **فحص مخطط روابط الصور في تذاكر الدعم داخل لوحة الإدارة**
   - **السبب الجذري:** عرض `photoUrl` في `<a href>` و`<img src>` داخل لوحة الإدارة دون التأكد من أنه رابط رفع داخلي أو HTTP/HTTPS صالح.
   - **الإصلاح:** إضافة فحص للمخطط (`/^\/api\/uploads\/[^/\s]+$/` أو `/^https?:\/\//i`) في `src/portals/AdminPortalApp.tsx`.

### ب) تحسينات الاعتمادية الشبكية والتحديث اللحظي المنجزة مسبقاً ضمن نفس السلسلة

- **`server.ts`:** ترويسات `Cache-Control: no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `Expires: 0`, `Surrogate-Control: no-store` على جميع نقاط `/api` الحية (باستثناء `/uploads/` و`/documents/:id/content`).
- **`src/core/networkResilience.ts` واختباراته:** ضبط مهلة التحول التلقائي `WS_FALLBACK_AFTER_MS = 5000` وفترة الاستطلاع `WS_POLLING_INTERVAL_MS = 12000` وإدارة حالات الاتصال `resolveRealtimeConnectionState`.
- **`src/lib/apiClient.ts`, `apps/mawasil-customer/src/api/client.ts`, `apps/mawasil-driver/src/api/client.ts`:** مهلة 15 ثانية، إعادة محاولة تلقائية (2–3 محاولات للأخطاء الشبكية المؤقتة `408/429/502/503/504/TIMEOUT/OFFLINE/SERVER`)، ترويسات `no-store`، والتحول التلقائي من WebSocket إلى HTTP Polling كل 12 ثانية عند انقطاع الاتصال لأكثر من 5 ثوانٍ مع إعادة المحاولة في الخلفية.
- **`apps/mawasil-customer/src/screens/CustomerWorkspace.tsx`:** إزالة زر «تحديث» اليدوي الملاصق لقائمة المتاجر المعتمدة واستبداله بمزامنة تلقائية لحظية وإشعار خفيف (`يوجد تحديث جديد — تم تحديث البيانات تلقائياً`). *ملاحظة هامة بخصوص لقطات الشاشة المرفقة:* لقطات العميل التي تظهر زر «تحديث» تعود إلى حزمة Android السابقة المنشورة (`v2.4.0-17` بتاريخ 2026-12-18) وتحتاج إعادة بناء وتثبيت إصدار GitHub Actions جديد لتظهر التعديلات على الهاتف.
- **`apps/mawasil-driver/src/screens/DriverWorkspace.tsx` و`DriverPendingScreen.tsx`:** إضافة شريط حالة اتصال خفيف عند الانقطاع الفعلي وحالات خطأ شبكي قابلة لإعادة المحاولة بدلاً من الشاشات الفارغة، وتصحيح اعتمادية `loadDocs` إلى `[isAr]`.

### ج) ملاحظات برمجية وبيانات مرصودة لم يُغيَّر سلوكها عمداً

- **`src/server/smartDispatchAndRealStores.test.ts` (سطر 133):** يفشل لأن الاختبار يفترض وجود ≥6 متاجر تجريبية سابقة بأسماء (`qasr-saba-royal-kitchen`, `aden-harbor-seafood-grill`)، بينما قاعدة البيانات الحية نظيفة وتضم المتاجر الحقيقية فقط (`97: هرفي`, `102: مطعم ريماس`). لم يُحذف الاختبار ولم تُحقن بيانات وهمية؛ التوصية هي تحديث الاختبار ليعمل على المتاجر الحقيقية أو في قاعدة اختبار معزولة.
- **الاسم الإنجليزي لمتجر `102` (`مطعم ريماس`):** مخزن في PostgreSQL بقيمة `nameEn: "مطعم ريماس"` (مدخل من صاحب المتجر باللغة العربية)، وليس خطأً برمجياً.
- **فحص التبعيات (`bun audit`):** تنبيه متوسط واحد يخص أداة التطوير `esbuild` (`0.25.12 / 0.18.20 / 0.28.2`) عبر `drizzle-kit` و`tsx` و`vite` (يتعلق بخادم التطوير المحلي ولا يؤثر على حزمة الإنتاج). لم يتم تنفيذ ترقية عمياء لتجنب كسر توافق `vite ^8.3.0`.
- **إعداد `isSessionActive` في `src/middleware/auth.ts`:** يحجب الجلسات المُلغاة والمنتهية صراحةً، لكنه يسمح بالمرور إذا غاب صف `jti` من جدول `sessions` حفاظاً على التوافق مع بعض التدفقات والاختبارات. يُوصى بتوحيد تسجيل كل الرموز في `sessions` في مرحلة تقوية قادمة.
- **إعداد `tsconfig.json` الجذري:** وضع `strict` غير مفعّل ومجلد `apps/` مستثنى من فحص الجذر.

---

## 3. قائمة الملفات المعدّلة والجديدة (الجولة الحالية + الاعتمادية الشبكية)

**جولة بوابة الجودة (Section 16):**
1. `src/core/i18n.ts` — إضافة `CITY_EN_MAP` و`localizeCityName`.
2. `src/core/securityValidators.ts` *(جديد)* — دوال التحقق النقية للروابط والتحويلات وأنواع الوسائط.
3. `src/core/securityValidators.test.ts` *(جديد)* — اختبارات وحدات للدوال الأمنية وترجمة المدن.
4. `server.ts` — إضافة `authWriteLimiter` إلى `/api/auth/biometric/reset-password`.
5. `src/server/routesUploadsAndAuthExtra.ts` — تحصين `GET /api/documents/:id/content`.
6. `src/server/routesEnterpriseAddons.ts` — التحقق من روابط التحويل في `/downloads/*`.
7. `src/server/routesSysAdmin.ts` — مقارنة ثابتة الزمن لـ checksum وتحقق كائن إصدارات التطبيقات.
8. `src/types/ecosystem.ts` — إضافة `'PEAK'` إلى نوع `busynessStatus`.
9. `src/portals/CustomerWebsiteApp.tsx` — دعم `'PEAK'` وتطبيق `localizeCityName`.
10. `src/portals/AdminPortalApp.tsx` — فحص مخطط `photoUrl` في تذاكر الدعم.

**سلسلة الاعتمادية الشبكية (المتحقق منها مسبقاً):**
- `server.ts`, `src/core/networkResilience.ts`, `src/core/networkResilience.test.ts`
- `src/lib/apiClient.ts`, `apps/mawasil-customer/src/api/client.ts`, `apps/mawasil-driver/src/api/client.ts`
- `apps/mawasil-customer/src/screens/CustomerWorkspace.tsx`, `apps/mawasil-driver/src/screens/DriverWorkspace.tsx`, `apps/mawasil-driver/src/screens/DriverPendingScreen.tsx`

**التقرير النهائي:**
- `WESAL_FULL_ENGINEERING_QUALITY_AND_REGRESSION_AUDIT.md` *(هذا الملف)*

---

## 4. نتائج الاختبارات والتحقق الفعلي

### أ) الاختبارات الآلية وفحص البناء
| الأمر / الفحص | النتيجة | التفاصيل الفعلية |
| :--- | :---: | :--- |
| `npm run test:ci` | **PASS** | `73 tests`, `2 suites`, `73 pass`, `0 fail`, `0 skipped` (`8185 ms`) |
| `npm run preflight` | **PASS** | `17 passed, 0 failed, 0 warnings` |
| `compile_applet` (Vite Build) | **PASS** | `Build succeeded - the applet is compiled` |
| `lint_applet` (`tsc --noEmit`) | **PASS** | `0 errors` |
| `src/server/securityAudit.test.ts` | **PASS** | عزل الصلاحيات، منع رفع الامتياز، حجب `passwordHash`، إبطال الجلسات، CORS (`1323 ms`) |
| `src/server/realtimeAndConcurrency.test.ts` | **PASS** | نبض WebSocket وإعادة المزامنة، العزل حسب المستخدم، منع التكرار، تنافس المناديب (`5013 ms`) |
| `src/server/loginResilience.test.ts` | **PASS** | عزل البيانات الخاطئة، التعافي عند الدخول الصحيح، رسائل موحدة غير كاشفة للحسابات (`8655 ms`) |
| `src/server/notificationsComprehensive.test.ts` | **PASS** | تم التحقق من `22/22` سيناريو إشعارات قبل إعادة التشغيل الأخيرة |
| `src/server/smartDispatchAndRealStores.test.ts` | **STALE_FIXTURE** | فشل سطر 133 لغياب المتاجر التجريبية القديمة الستة (قاعدة البيانات نظيفة بالمتاجر الحقيقية فقط) |

### ب) فحص نقاط النهاية الحية (`curl`)
- `GET http://127.0.0.1:3000/api/public/stores`:
  - `HTTP/1.1 200 OK`
  - ترويسات الحماية والتخزين المؤقت: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Cache-Control: no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `Expires: 0`, `Surrogate-Control: no-store`.
  - البيانات الحية: `[ { id: 97, nameAr: "هرفي", nameEn: "Harfe", city: "صنعاء", busynessStatus: "NORMAL" }, { id: 102, nameAr: "مطعم ريماس", nameEn: "مطعم ريماس", city: "صنعاء", busynessStatus: "NORMAL" } ]`.
- `HEAD http://127.0.0.1:3000/api/downloads/customer/android/latest`:
  - `HTTP/1.1 302 Found` → `https://github.com/m415331415331m/M/releases/download/v2.4.0-17/WESAL-Customer.apk` مع نفس ترويسات الحماية وعدم التخزين.
- `GET http://127.0.0.1:3000/api/public/releases/latest`:
  - `liveFetched: true`, `latestTag: "v2.4.0-17"`, `publishedAt: "2026-12-18T22:37:43Z"`.
  - Android (العميل والمندوب): `available: true`.
  - Desktop Windows: `available: true`.
  - iOS (العميل والمندوب): `available: false` (دون روابط 404 وهمية).
  - Web Production Bundle: `WESAL-Web-Production.tar.gz` (`2,846,816 bytes`) + `SHA256SUMS.txt`.

### ج) الفحص الحي في المتصفح الحقيقي (`playwright-cli` / Chromium)
- **العربية RTL (`1440×900`):** `dir="rtl"`, `lang="ar"`, **0 أخطاء Console، 0 تحذيرات، `overflowX: false`**، ظهور المتاجر الحقيقية (`هرفي`, `مطعم ريماس`) والكوبونات النشطة (`WESAL15`, `YEMEN500`, `MAWASIL15`).
- **الإنجليزية LTR (`1440×900` بعد النقر على `EN`):** `dir="ltr"`, `lang="en"`, **0 أخطاء Console، 0 تحذيرات، `overflowX: false`**، ظهور `Yemen · Sana'a · Local pricing (YER)` و`Sana'a` في بطاقات المتاجر (اختفاء تسرب `صنعاء` السابق).
- **صفحات `/downloads` و`/admin` و`/merchant` وقياس الهاتف (`390×844`):** `overflowX: false`, **0 أخطاء Console، 0 تحذيرات** (فُحصت ضمن نفس الجولة).

---

## 5. التحليل الأمني والأداء والتوطين

- **الحماية والأمان:** خلو الملفات المصدرية (`server.ts`, `src/`, `apps/`) من حقن HTML الخام أو تنفيذ الكود الديناميكي أو تعطيل فحوص الأنواع (`@ts-ignore`/`@ts-nocheck`) أو نوافذ المتصفح المزعجة (`alert`/`confirm`) أو الأسرار المضمنة أو روابط المعاينة المؤقتة. استعلامات `sql.raw` في `routesUploadsAndAuthExtra.ts` و`notificationEngine.ts` مقصورة على نصوص بنية ثابتة دون أي مدخلات مستخدم. تم إغلاق مخاطر الروابط الخارجية غير الموثوقة وتقييد معدل الطلبات لإعادة التعيين الحيوي وإضافة مقارنة ثابتة الزمن للتحقق من النسخ الاحتياطية.
- **الأداء والاعتمادية:** تفعيل ضغط Brotli/Gzip للمخرجات الكبيرة دون التأثير على الصور أو التدفقات الحية (مغطى بـ 4 اختبارات في `test:ci`)، ترويسات `no-store` للبيانات المتغيرة، ومزامنة لحظية عبر WebSocket مع بديل استطلاع تلقائي كل 12 ثانية بعد انقطاع يزيد عن 5 ثوانٍ، ومهلة طلبات 15 ثانية وإعادة محاولة تلقائية للشبكات الضعيفة وVPN.
- **التوطين (RTL / LTR):** التبديل الفوري بين العربية والإنجليزية يحدّث `dir` و`lang` وعنوان الصفحة ونطاقات التوصيل وأسماء المدن والأزرار بسلاسة دون انكسار تخطيطي. يُلاحظ فقط أن متجر `102` يحتاج من صاحبه أو الإدارة إدخال اسم إنجليزي اختياري إذا رُغب بترجمة اسمه التجاري أيضاً.

---

## 6. المخاطر المستقبلية وخطة منع التراجع (Regression Prevention)

1. **إعادة بناء وتوزيع تطبيقات Android/Desktop على GitHub Actions:** نشر Release جديد (`> v2.4.0-17`) حتى يحصل المستخدمون على التعديلات الأخيرة (إزالة زر التحديث اليدوي في الجوال + الاعتمادية الشبكية + Fallback الاستطلاع).
2. **تحديث اختبار `smartDispatchAndRealStores.test.ts`:** فصله عن المتاجر التجريبية القديمة وربطه ببيئة اختبار معزولة أو بالمتاجر الحقيقية ديناميكياً، ثم دمجه ضمن خطوة اختبارات التكامل في CI.
3. **تشديد فحص TypeScript:** تفعيل `strict` تدريجياً وإضافة فحص نوع مستقل لـ `apps/mawasil-customer` و`apps/mawasil-driver` و`apps/mawasil-desktop` ضمن CI بعد تثبيت التبعيات.
4. **إعداد المتغيرات البيئية الخارجية الناقصة للإنتاج الكامل:** `TURN_*` (للمكالمات في الشبكات المقيدة)، `FCM_SERVER_KEY` و`APNS_*` و`WEBPUSH_VAPID_*` (للإشعارات الخلفية)، و`SMTP_*` و`SMS_API_KEY` (للبريد والرسائل)، بالإضافة إلى تفعيل WebRTC أصلي في الجوال إن طُلبت المكالمات داخل تطبيقي Android/iOS.
5. **إحكام جدول الجلسات (`sessions`):** التأكد من تسجيل جميع مسارات إصدار الرموز داخل جدول `sessions` قبل تشديد `isSessionActive` لرفض الرموز غير المسجلة.
6. **مراقبة حزمة `esbuild`:** ترقية أدوات التطوير (`drizzle-kit`/`tsx`/`vite`) فقط في تحديث مخطط ومتوافق مع اختبارات البناء الكاملة.
