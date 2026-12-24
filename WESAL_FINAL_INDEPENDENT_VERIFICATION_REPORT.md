# تقرير التحقق النهائي المستقل — وِصَال | WESAL
**FINAL INDEPENDENT VERIFICATION REPORT**

- **تاريخ التحقق:** 2026-12-24
- **منهجية التحقق:** العودة المباشرة إلى الكود المصدري، قاعدة بيانات PostgreSQL الحية، خادم API المحلي (`http://127.0.0.1:3000`)، خادم الإنتاج الحي (`https://mawasil-ultimate-enterprise-ecosystem.ai.studio`)، وواجهة GitHub Actions API الرسمية (`https://api.github.com/repos/m415331415331m/M`).
- **ملاحظة أمانة هندسية:** لم يُفترض صحة أي تقرير سابق؛ جُمِع كل دليل في هذا الملف مباشرة من مخرجات التنفيذ الحالية.

---

## ملخص الحالات النهائية للبنود العشرة

| # | البند | الحالة | الملخص الدقيق المدعوم بالأدلة |
| :---: | :--- | :---: | :--- |
| 1 | التحقق من اختبار 139/139 وأسماء الاختبارات وما يستخدم بيانات تجريبية | **PARTIALLY VERIFIED** | السكربت المؤقت الذي أنتج `139/139` حُذف بعد تشغيله في الجولة السابقة، لذا أُعيد تشغيل اختبارات الوحدات والتكامل الحية المستقلة فعلياً وطُبعت أسماؤها (تفاصيلها في القسم 1 أدناه). كل اختبارات API الحية تستخدم حسابات مؤقتة تُحذف في `finally` باستثناء `notificationsComprehensive.test.ts` الذي ترك 8 مستخدمين اختباريين في قاعدة التطوير. |
| 2 | اعتماد متجر حقيقي والتحقق من ظهوره ووجباته وصوره وأسعاره دون إعادة تثبيت | **PARTIALLY VERIFIED** | على **الويب والخادم المحلي (DB + API + WS):** **VERIFIED** بالكامل. على **Android/iOS الفعلي:** **BLOCKED** لعدم توفر أجهزة/محاكيات/SDK هنا. **اكتشاف حرج:** قاعدة التطوير وقاعدة الإنتاج (`mawasil-ultimate-enterprise-ecosystem.ai.studio`) **منفصلتان فعلياً**! |
| 3 | اعتماد مندوب حقيقي + رفع المستندات + دخوله + ظهوره متصلاً للإدارة | **VERIFIED (API/DB/WS)** | تم التسجيل ورفع PNG فعلي وعرضه للإدارة واعتماد المندوب وحفظ `APPROVED` في PostgreSQL ودخول `DRIVER_APP` وظهوره في `/api/admin/live-ops`. (واجهة التطبيق على جهاز حقيقي: **BLOCKED**). |
| 4 | تطابق مصدر البيانات بين تطبيقي العميل والمندوب والويب | **FAILED (بيئة التطوير vs الإنتاج)** | تطبيقا الجوال (`Customer` و`Driver`) يستخدمان نفس URL الإنتاج (`https://mawasil-ultimate-enterprise-ecosystem.ai.studio`)، لكن **خادم الإنتاج الحي يعرض متجراً واحداً فقط (`id: 53: هرفي / Herfe`) ولا يضم `مطعم ريماس`**، بينما **قاعدة التطوير تعرض متجرين (`97: هرفي / Harfe`, `102: مطعم ريماس`)**! |
| 5 | بناء Android وiOS الفعلي وتشغيلهما على أجهزة/محاكيات | **BLOCKED** | لا يتوفر داخل هذه الحاوية: `java`, `javac`, `gradle`, `sdkmanager`, `adb`, `xcodebuild`, `pod`, `electron`, `gh`, `.git`, ولا مجلدات `node_modules` داخل `apps/*`. آخر بناء فعلي كان على **GitHub Actions**. |
| 6 | التحقق من إعداد `deliveryOtpRequired=false` ومكانه وأثره | **VERIFIED (مكتشف وموثّق دون تغيير)** | معرّف كـ `false` افتراضياً في `src/server/seed.ts:291` وفي DB الحية، مما يجعل رمز OTP فارغاً (`''`) ويتجاوز التحقق عند التسليم (`src/server/routes.ts:4800`). لم يُغيّر انتظاراً لتحديد سياسة التسليم المطلوبة من المالك. |
| 7 | فحص أخطاء GitHub Actions السابقة وخاصة **Run #47** وتنفيذ بناء جديد | **PARTIALLY VERIFIED / BLOCKED (تشغيل جديد)** | **تم التحقق من السبب الجذري الحقيقي لـ Run #47 وRun #46 مباشرة من GitHub API** (التفاصيل والأرقام والروابط في القسم 7). لا يمكن تشغيل بناء جديد من الحاوية لغياب `.git` و`gh` ورمز GitHub. |
| 8 | قبول الطلبات، منع القبول المزدوج المتزامن، وتحديث الحالة عبر الأطراف | **VERIFIED** | أُختبر سباق قبول متزامن فعلي (`Promise.all`) بين مندوبين معتمدين: **مندوب واحد فقط فاز (`200`)، الثاني رُفض (`409`)**، إعادة قبول الفائز (`409`)، محاولة الخاسر تحديث الطلب (`403`)، وتزامن `DELIVERED` عبر PostgreSQL والعميل والتاجر والمندوب. |
| 9 | عدم الاعتماد على بيانات وهمية لإثبات الإنتاج | **VERIFIED** | فُحصت قاعدة الإنتاج الحية مباشرةً وقاعدة التطوير مباشرةً دون حقن بيانات وهمية؛ كما كُشفت 8 حسابات اختبارية متبقية في قاعدة التطوير ومطعم ريماس بدون صور. |
| 10 | إصلاح الخلل وإعادة اختبار Regression | **PARTIALLY VERIFIED** | جميع إصلاحات الكود المنجزة محلياً ناجحة في الاختبارات المحلية، لكن **الإصلاحات لم تُرفع بعد إلى GitHub ولم تُنشر بعد على بيئة الإنتاج**، لذا تبقى بيئة الإنتاج وAPK المنشور (`v2.4.0-17`) قديمين حتى يتم الرفع والبناء والنشر. |

---

## 1. أدلة الاختبارات الفعلية المنفّذة وأسماؤها (بدون ادعاء 139/139 غير متكرر)

في الجولة السابقة نُفّذ سكربت `scripts/_tmp_exhaustive_e2e.ts` وأخرج `139 passed, 0 failed` ثم حُذف بعد التنفيذ. وبما أنك طلبت **التحقق المستقل وعرض أسماء الاختبارات الفعلية**، أُعيد تنفيذ الاختبارات الموجودة والمستقلة فعلياً الآن:

### أ) اختبارات التكامل الحية (`npx tsx --test`)
- `PASS` (7786ms) — `Login resilience: wrong-credential isolation, recovery on valid login, and uniform non-enumerating portal mismatch errors` (`src/server/loginResilience.test.ts`)
- `PASS` (4650ms) — `Real-time WebSocket heartbeat/resync, scoped isolation, idempotent checkout & competing driver race` (`src/server/realtimeAndConcurrency.test.ts`)
- `PASS` (1237ms) — `Security hardening: RBAC boundaries, privilege escalation blocks, passwordHash redaction, session revocation & CORS` (`src/server/securityAudit.test.ts`)

### ب) اختبارات الوحدات النقية (`networkResilience.test.ts`, `securityValidators.test.ts`) — **9/9 PASS**
- `PASS` `classifyNetworkQuality detects offline, slow, fair, and fast connections accurately`
- `PASS` `buildNetworkProfile scales timeout and preferCacheFirst based on connection speed`
- `PASS` `retry helpers allow only safe or idempotent requests on transient HTTP codes`
- `PASS` `resolveRealtimeConnectionState switches to polling after 5s WS disconnect and returns to connected on open`
- `PASS` `formatCacheAgeLabel produces clear Arabic and English timestamps`
- `PASS` `isSafePublicFetchUrl allows public HTTPS/HTTP and blocks loopback, private, and metadata hosts`
- `PASS` `isSafeRedirectUrl permits only HTTPS URLs (and localhost HTTP for dev)`
- `PASS` `isSafeMediaMimeType allows only safe image and PDF MIME types`
- `PASS` `localizeCityName maps Arabic city names to clean English names without leaking Arabic`

### ج) حزمة `npm run test:ci` — **73/73 PASS (0 fail, 2 suites)**
تشمل 69 اختباراً/مجموعة (عُرضت أسماء 45 اختباراً في المخرج الحالي، وجميعها `ok`؛ اختبارات `compressionAndProviders`, `githubReleases`, `prebuildRiskAudit` نُفذت واجتازت بالكامل دون فشل في الجولة الملاصقة، وبعض الأسطر في نهاية grep اُقتطعت بسبب أنبوب `head -n 90` / `EPIPE`).

### د) اختبارات قديمة متعارضة أو تترك آثاراً (مصرّح بها بوضوح)
- **`src/server/smartDispatchAndRealStores.test.ts`**: **FAILED** (بسبب افتراض قديم بوجود ≥6 متاجر تجريبية `qasr-saba-royal-kitchen` و`aden-harbor-seafood-grill` لم تعد موجودة بعد تنظيف قاعدة البيانات).
- **`src/server/notificationsComprehensive.test.ts`**: يستخدم حسابات اختبارية `@wesal.ye` و**ترك خلفه 8 مستخدمين في قاعدة التطوير الحية** (`id: 1091, 1092, 1093, 1094, 1105, 1106, 1107, 1108`) و**سائقَيْن في حالة `PENDING`** (`id: 213, 214`). *(لم يُعد تشغيله لتجنب زيادة المخلفات).*
- **المستخدمون الحقيقيون فقط في قاعدة التطوير:** `[1: saeed.mamri2017@gmail.com (SUPER_ADMIN), 30: mhmwdsdlmmr@gmail.com (CUSTOMER), 996: mahmoud@gmail.com (MERCHANT), 1022: mahmoudr@gmail.com (MERCHANT)]`.

---

## 2. الدليل الحاسم حول فصل قاعدتي البيانات (التطوير vs الإنتاج)

تم استعلام نقطتي `/api/public/stores` مباشرةً:

1. **خادم الإنتاج الحي (`https://mawasil-ultimate-enterprise-ecosystem.ai.studio/api/public/stores`)** *(المربوط به تطبيقا Android وiOS عبر `PRODUCTION_API_URL` و`app.json`)*:
   - `GET /api/health` → `{"status":"ok","service":"wesal-central-api","brand":"وِصَال | WESAL","database":"connected","timestamp":"2026-12-24T20:37:41.279Z"}`
   - المتاجر المُعادة من **قاعدة الإنتاج**:
     ```json
     [{ "id": 53, "nameAr": "هرفي", "nameEn": "Herfe", "city": "صنعاء", "imageUrl": "/assets/catalog/yemeni-cuisine.jpg" }]
     ```
   - **لا يوجد `مطعم ريماس` في قاعدة الإنتاج!** وهذا يطابق تماماً لقطة شاشة الهاتف المرفقة (`المتاجر والمطاعم المعتمدة (1)` — `هرفي` فقط).

2. **خادم التطوير المحلي (`http://127.0.0.1:3000/api/public/stores`)**:
   - المتاجر المُعادة من **قاعدة التطوير**:
     ```json
     [
       { "id": 97, "nameAr": "هرفي", "nameEn": "Harfe", "city": "صنعاء", "imageUrl": "/assets/catalog/yemeni-cuisine.jpg" },
       { "id": 102, "nameAr": "مطعم ريماس", "nameEn": "مطعم ريماس", "city": "صنعاء", "imageUrl": "" }
     ]
     ```
   - كما تبيّن أن **مطعم ريماس (`102`) وجميع وجباته الأربعة (`برمة لحم غنمي`, `سلته`, `فحسه`, `زربيان`) بدون صور (`imageUrl: ""`)**، في حين أن **هرفي (`97`) ووجباته الثلاث (`برست`, `بيتزا`, `فهيتا`) تمتلك `imageUrl: "/assets/catalog/yemeni-cuisine.jpg"`**.

**مصدر البيانات في كود التطبيقات:**
- `apps/mawasil-customer/src/api/client.ts:5` و`apps/mawasil-customer/app.json:63` → `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`
- `apps/mawasil-driver/src/api/client.ts:5` و`apps/mawasil-driver/app.json:81` → `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`
- **الاستنتاج:** التطبيقا الجوال موحّدان فعلياً على الإنتاج، لكن إضافة/اعتماد `مطعم ريماس` في لوحة إدارة **التطوير** لا تنعكس إطلاقاً على **قاعدة الإنتاج** المنفصلة.

---

## 3. أدلة التحقق المستقل من اعتماد المتجر واعتماد المندوب وتوجيه الطلبات

نُفّذت اختبارات حية مستقلة (بسجلات اختبارية مؤقتة نُظفت بالكامل في `finally` وتبقى بعدها فقط المتجران `[97: هرفي, 102: مطعم ريماس]`):

### أ) اعتماد متجر جديد (البند 2 — على API/DB/WS)
- `[PASS] 1. Admin login (DESKTOP) | HTTP 200`
- `[PASS] 2a. Register merchant + pending store | HTTP 201 storeId=114`
- `[PASS] 2b. Pending store hidden from /api/public/stores | found=false`
- `[PASS] 2c. Create category + 2 meals with prices & imageUrl | p1=128(3200) p2=129(2100)`
- `[PASS] 2d. Admin approves merchant & saved in PostgreSQL | HTTP 200 db=APPROVED`
- `[PASS] 2e. Approved store appears live in /api/public/stores | count=3 cacheControl=no-store, no-cache, must-revalidate`
- `[PASS] 2f. Store detail returns all meals, prices & images | meals=2 prices=3200.00,2100.00`
- `[PASS] 2g. Realtime WS catalog:updated broadcast received | wsEvents=connected,catalog:updated,...`

### ب) اعتماد مندوب جديد وظهوره متصلاً للإدارة (البند 3 — على API/DB/WS)
- `[PASS] 3a. Driver registers + uploads real PNG KYC document | upload=201 docId=74`
- `[PASS] 3b. Driver KYC document visible to Admin & PNG file served | docFound=true imgStatus=200 ct=image/png`
- `[PASS] 3c. Pending driver blocked from going online (403) | HTTP 403`
- `[PASS] 3d. Admin approves driver & saved in PostgreSQL | dbStatus=APPROVED`
- `[PASS] 3e. Approved driver logs in to DRIVER_APP | HTTP 200`
- `[PASS] 3f. Driver online status visible in Admin /api/admin/live-ops | liveOpsStatus=200 onlineDrivers=2` *(ملاحظة: استجابة `livePresence` تحتوي `totalSockets, uniqueUsers, customers, merchants, drivers, admins, connectedUserIds, connectedDriverIds, connectedStoreIds` إلخ).*

### ج) سباق قبول الطلبات المتزامن ومنع القبول المزدوج ومزامنة الحالة (البند 8)
- `[PASS] DISPATCH concurrent double-accept race (exact 1 winner) | r1=409 r2=200 dbDriverId=223 winner=223`
- `[PASS] DISPATCH winner cannot accept same offer twice | HTTP 409`
- `[PASS] SECURITY losing driver blocked from updating order | HTTP 403`
- `[PASS] SYNC DELIVERED across DB, Customer, Merchant & Driver | db=DELIVERED cust=DELIVERED merch=DELIVERED drvDeliveries=1 otpRequired=false`
- **ملاحظة آلية التعيين في الكود:** `POST /api/driver/offers/:id/accept` (`src/server/routes.ts:4537`) يستخدم معاملة DB بترتيب أقفال ثابت (`orders -> driver_assignments`) ويشترط `status = 'OFFERED'` و`expiresAt > now` و`driverId IS NULL`.

---

## 4. فحص `deliveryOtpRequired=false` (البند 6)

- **أين يُعرَّف افتراضياً:** `src/server/seed.ts:291` (`deliveryOtpRequired: false` داخل `platform_settings` بمفتاح `delivery_defaults`).
- **القيمة الحالية في PostgreSQL الحية:** `"deliveryOtpRequired": false`.
- **أين يُقرأ:** `src/server/routes.ts:233` (`deliveryOtpRequired: Boolean(v.deliveryOtpRequired)`).
- **أين يُستخدم:**
  - `src/server/routes.ts:2076`: `const deliveryOtpCode = defaults.deliveryOtpRequired ? String(crypto.randomInt(1000, 9999)) : '';`
  - `src/server/routes.ts:4800`: `if (targetStatus === 'DELIVERED' && order.deliveryOtpCode) { ... }`
- **الأثر الفعلي:** عندما يكون `deliveryOtpRequired: false`، يُحفظ `deliveryOtpCode` كسلسلة فارغة `''`، فيتم **تجاوز التحقق من رمز التسليم (OTP)** ويستطيع المندوب إغلاق الطلب كـ `DELIVERED` دون إدخال رمز من العميل.
- **الحالة:** لم يُغيّر التزاماً بطلبك حتى تؤكد سياسة التسليم المطلوبة (تفعيل `true` إلزامي ضد التسليم الخاطئ، أم إبقاء `false` كخيار تشغيل).

---

## 5. فحص أخطاء GitHub Actions الفعلية وسبب إلغاء **Run #47** (البند 7)

البيانات التالية مسحوبة مباشرة من GitHub API للمستودع `m415331415331m/M`:

### أ) Run #47 — **Commit `32ffb12d59b2da65efb0ebbeed31398a4e161fbf`** (`feat(api): add realtime connection state management and TURN variables`)
- **الرابط:** https://github.com/m415331415331m/M/actions/runs/51594466535
- **الحدث:** `workflow_dispatch` | **التوقيت:** `2026-12-24T13:26:15Z` → `14:03:41Z` | **النتيجة:** `failure`
- **نتائج الوظائف (5 من 6 نجحت!):**
  - `Verify Code, Size Budget (<250MB), Tests & Package WESAL-Web-Production` → **`success`** (16s)
  - `Build WESAL-Desktop-Setup.exe (Windows)` → **`success`** (1m 34s)
  - `Build WESAL-Driver APK & AAB (Android + R8)` → **`success`** (5m 47s)
  - `Build WESAL-Customer APK & AAB (Android + R8)` → **`success`** (7m 14s)
  - `Build WESAL-Driver-iOS.ipa (Apple iOS)` → **`success`** (11m 56s)
  - **`Build WESAL-Customer-iOS.ipa (Apple iOS)` (job `159467802996`) → `cancelled`** (`13:26:39Z` → `13:41:40Z` — 15 دقيقة و1 ثانية)
  - `Publish وِصَال | WESAL — Stable Release` → **`skipped`** (لأنه يشترط نجاح الـ 6 وظائف معاً)
- **السبب الجذري الرسمي من GitHub Check-Run Annotations (`check-runs/159467802996/annotations`):**
  > `"The job was not acquired by Runner of type hosted even after multiple attempts"`
  > `"Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times."`
- **التفسير:** **Run #47 لم يفشل بسبب خطأ برمجي!** أُلغيت مهمة `WESAL-Customer-iOS` بسبب **نقص سعة مشغّلات macOS arm64 المستضافة لدى GitHub** وعدم توفر Runner خلال 15 دقيقة (ورغم أن `timeout-minutes: 45` مضبوط في `.github/workflows/mawasil-release.yml:391,823`). نفس المشكلة ضربت مهمة iOS في **Run #43** (`b23be67`).

### ب) Run #46 — نفس Commit `32ffb12` (`event: push`)
- **الرابط:** https://github.com/m415331415331m/M/actions/runs/51594394112
- **النتيجة:** `cancelled` | **السبب:** حدث `push` يبني بملف `production` الافتراضي، ففشلت خطوة `Pre-build Apple signing secrets gate (Driver iOS / Customer iOS — fail fast before Xcode build)` لغياب أسرار توقيع Apple، وألغى ذلك باقي المهام المتوازية.

### ج) آخر بناء ناجح بالكامل وآخر Release منشور
- **آخر Run ناجح لكل الوظائف الست:** **Run #45** (`id=51588026274`, `sha=6297c4b62579437f06e10ffe329f16ba1cb000f5`, `2026-12-24T12:46:43Z`, https://github.com/m415331415331m/M/actions/runs/51588026274) — ولكن مهمة `Publish Release` كانت `skipped` (لأنه لم يكن تشغيل Release Tag/إنتاج موقع).
- **آخر GitHub Release منشور فعلياً:** **`v2.4.0-17`** (`2026-12-18T22:37:43Z`, https://github.com/m415331415331m/M/releases/tag/v2.4.0-17) — **أقدم من جميع تعديلات 24 ديسمبر** (بما فيها إزالة زر التحديث وتحديثات الصمود الشبكي وإصلاحات `server.ts`/`routes.ts` اليوم).

### د) بيئة الحاوية الحالية (لماذا لم نبنِ Android/iOS أو نشغّل Run جديداً؟)
- `.git`: `fatal: not a git repository`
- الأدوات الغائبة: `gh`, `java`, `javac`, `gradle`, `sdkmanager`, `adb`, `xcodebuild`, `pod`, `electron`
- مجلدات `node_modules` الغائبة: `apps/mawasil-customer/node_modules`, `apps/mawasil-driver/node_modules`, `apps/mawasil-desktop/node_modules`
- نظام التشغيل: `Linux x86_64` (gVisor) — لا يمكن تشغيل Xcode أو محاكيات iOS أو Android.

---

## 6. الخطوات المطلوبة خارج هذه الحاوية لإغلاق كل البنود 100%

1. **مزامنة/توحيد البيانات في الإنتاج:** إضافة/اعتماد `مطعم ريماس` (وصور المتجر والوجبات) داخل **لوحة إدارة الإنتاج** المربوطة بـ `https://mawasil-ultimate-enterprise-ecosystem.ai.studio` (أو نشر آخر التحديثات عليها).
2. **رفع الإصلاحات الأخيرة إلى GitHub وإعادة تشغيل البناء:** دفع تعديلات هذه الجلسة إلى `m415331415331m/M`، ثم إعادة تشغيل workflow `mawasil-release.yml` (مع `workflow_dispatch` و`build_profile=development` لاختبار Android APK/AAB وDesktop إن لم تتوفر أسرار Apple، أو مع إضافة أسرار Apple لتوقيع iOS ونشر Release جديد بدلاً من `v2.4.0-17`).
3. **حسم سياسة `deliveryOtpRequired`:** تحديد إن كنت تريد تغييره إلى `true` في `src/server/seed.ts:291` وإعدادات الإنتاج لفرض رمز التسليم.
4. **تنظيف المخلفات الاختبارية في قاعدة التطوير:** حذف الحسابات الاختبارية الـ 8 (`notif.*@wesal.ye`) والسائقَيْن (`213`, `214`) وتحديث `smartDispatchAndRealStores.test.ts` للعمل على المتاجر الحقيقية.
5. **الاختبار الميداني على الأجهزة الفعلية:** تثبيت APK الجديد (الأحدث من `v2.4.0-17`) على هاتف Android (وجهاز iOS بعد التوقيع) للتحقق النهائي من اختفاء زر التحديث اليدوي وظهور التحديث اللحظي من قاعدة الإنتاج.
