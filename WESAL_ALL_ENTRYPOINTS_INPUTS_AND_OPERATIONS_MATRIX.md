# مصفوفة التحقق الشامل من جميع نقاط الدخول والمدخلات والعمليات — وِصَال | WESAL
**ALL ENTRYPOINTS, INPUTS & OPERATIONS VERIFICATION MATRIX**

- **تاريخ التحقق:** 2026-12-24
- **البيئة المختبرة فعلياً:** `http://localhost:3000` (Express 4 + Vite 8 + PostgreSQL + WebSocket)
- **الحالة النهائية لاختبار E2E الشامل (API + DB + WS):** **139 ناجح / 0 فاشل (الإجمالي: 139)**
- **حالة قاعدة البيانات الحقيقية بعد التنظيف:** محفوظة دون أي بيانات تجريبية متبقية — المتاجر الفعلية فقط: `97: هرفي` و `102: مطعم ريماس`.

---

## 1. ملخص العيوب الحرجة والبرمجية التي اكتُشفت في هذا الفحص وأُصلحت بالكامل

| الأولوية | العيب المكتشف | السبب الجذري | الإصلاح المنفّذ وإثبات النجاح |
| :---: | :--- | :--- | :--- |
| **CRITICAL** | **انهيار الخادم بالكامل عند إدخال كود كوبون مكرر** (`POST /api/merchant/coupons` و`POST /api/admin/coupons`) | Express 4 لا يلتقط استثناءات `async` تلقائياً، وخطأ PostgreSQL `23505` (تكرار المفتاح) تحول إلى `unhandledRejection` أنهى عملية Node بالكامل (`SERVER DOWN`). | تغليف جميع مسارات الراوتر (163 نقطة API) بـ `wrapAsyncRouter`، وإضافة معالج أخطاء JSON عام في `server.ts` + حارس `unhandledRejection`، ومعالجة `23505` في الكوبونات بإرجاع **`409 COUPON_CODE_EXISTS`** مع رفض نسبة الخصم **`> 100%`** بكود **`400`**. أُعيد الاختبار: **PASS (409 دون انهيار)**. |
| **HIGH** | **تعليق الطلب لعدة دقائق (`HeadersTimeoutError`) عند حذف منتج مرتبط بطلبات سابقة** (`DELETE /api/merchant/products/:id`) | قيد المفتاح الأجنبي `23503` في قاعدة البيانات لم يكن معالجاً، فتعلقت الاستجابة دون رد. | إضافة معالجة صريحة ترجع **`409 PRODUCT_HAS_ORDERS`** مع رسالة عربية وإنجليزية تقترح إيقاف التوفر، وإبقاء الحذف الفعلي **`200`** للمنتجات غير المرتبطة بطلبات. أُعيد الاختبار: **PASS (409 + 200)**. |
| **HIGH** | **إرجاع نجاح شكلي (`200 { ok: true }`) عند حذف سجل غير موجود أو مملوك لمستخدم آخر** (`DELETE /api/customer/addresses/:id` و`DELETE /api/admin/zones/:id`) | عدم فحص عدد الصفوف المحذوفة عبر `.returning()`، بل كُتب سجل Audit وهمي عند حذف منطقة غير موجودة. | استخدام `.returning()` وإرجاع **`404`** عند عدم تطابق أي صف مملوك للمستخدم أو عند عدم وجود المنطقة. أُعيد الاختبار: **PASS (404)**. |
| **MEDIUM** | **قبول تقييم خارج النطاق (`rating=9`) وتحويله صامتاً إلى `5`** (`POST /api/customer/orders/:id/review`) | استخدام `Math.min(5, Math.max(1, ...))` بدلاً من رفض الإدخال الخاطئ. | رفض أي تقييم خارج `1..5` بكود **`400`** ورسالة عربية وإنجليزية واضحة. أُعيد الاختبار: **PASS (400)**. |
| **LOW** | **رسالة غير دقيقة عند عدم وجود منتجات مطابقة للبحث في `/search`** | عرض «اكتب كلمة بحث لعرض المنتجات المطابقة.» حتى بعد كتابة `"هرفي"`. | عرض «لا توجد منتجات مطابقة لكلمة البحث.» / `"No products match your search."` عندما يكون حقل البحث غير فارغ. |

---

## 2. تدقيق الأزرار والروابط والوظائف الشكلية (Dead-Action Audit)

| الملف / الواجهة | إجمالي الأزرار التفاعلية | أزرار بلا معالج | أفعال وهمية (`noop`) | روابط `href="#"` | إشارات `mock/TODO` | الحالة |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `src/portals/AdminPortalApp.tsx` | 45 `<button>` | 0 | 0 | 0 | 0 | **VERIFIED** |
| `src/portals/CorporateWebsiteApp.tsx` | 14 `<button>` | 0 | 0 | 0 | 0 | **VERIFIED** |
| `src/portals/CustomerWebsiteApp.tsx` | 120 `<button>` | 0 *(1 معطّل عمداً لـ iOS غير المتاح)* | 0 | 0 | 0 | **VERIFIED** |
| `src/portals/MerchantPortalApp.tsx` | 46 `<button>` | 0 | 0 | 0 | 0 | **VERIFIED** |
| `src/portals/SystemAdminApp.tsx` | 15 `<button>` | 0 | 0 | 0 | 0 | **VERIFIED** |
| `apps/mawasil-customer/src/screens/AuthGate.tsx` | 16 Pressable | 0 | 0 | — | 0 | **VERIFIED (STATIC)** |
| `apps/mawasil-customer/src/screens/CustomerWorkspace.tsx` | 108 Pressable | 0 | 0 | — | 0 | **VERIFIED (STATIC)** |
| `apps/mawasil-driver/src/screens/AuthGate.tsx` | 17 Pressable | 0 | 0 | — | 0 | **VERIFIED (STATIC)** |
| `apps/mawasil-driver/src/screens/DriverPendingScreen.tsx` | 7 Pressable | 0 | 0 | — | 0 | **VERIFIED (STATIC)** |
| `apps/mawasil-driver/src/screens/DriverWorkspace.tsx` | 90 Pressable | 0 | 0 | — | 0 | **VERIFIED (STATIC)** |

---

## 3. مصفوفة التحقق من نقاط الدخول والواجهات عبر المنصات

| المنصة | المسار / الشاشة | الفحص المنفّذ | النتيجة |
| :--- | :--- | :--- | :---: |
| **Web (Desktop 1440×900)** | `/` (المتجر العام) | تحميل المتاجر الحقيقية (`هرفي`, `مطعم ريماس`) والكوبونات، تبديل AR/EN (`dir="rtl"` / `"ltr"`)، `overflowX: false`، 0 أخطاء Console | **VERIFIED** |
| **Web** | `/search` | البحث عن `"هرفي"` يعرض `نتائج المتاجر (1)` مع الانتقال للقائمة وإصلاح نص المنتجات الفارغة | **VERIFIED** |
| **Web** | `/store/harfe-6ra8` | عرض بيانات المتجر الحقيقية وقسم `القائمة الرئيسية` والمنتج الحقيقي `برست` (`المتبقي: 20`) | **VERIFIED** |
| **Web** | `/login` | اختبار دخول فاشل يظهر `بيانات الدخول غير صحيحة أو الحساب موقوف` (ملاحظة طفيفة: تبديل اللغة بعد ظهور الخطأ يبقي النص القديم حتى إعادة الإرسال باللغة الجديدة) | **VERIFIED** |
| **Web** | `/company` | تحميل نظيف (`h1` ظاهر، 25 زر، `overflowX: false`) | **VERIFIED** |
| **Web** | `/partner` | تحميل نموذج شراكة التجار (4 حقول، 24 زر، `overflowX: false`) | **VERIFIED** |
| **Web** | `/drive` | تحميل نموذج انضمام المناديب (4 حقول، 24 زر، `overflowX: false`) | **VERIFIED** |
| **Web** | `/downloads` | تحميل مباشر متزامن مع GitHub Release `v2.4.0-17` (34 زر، `overflowX: false`) | **VERIFIED** |
| **Web** | `/admin` | شاشة تسجيل دخول الإدارة (`2 inputs, 4 buttons, overflowX: false`) | **VERIFIED** |
| **Web** | `/merchant` | شاشة تسجيل دخول التاجر وKDS (`2 inputs, 4 buttons, overflowX: false`) | **VERIFIED** |
| **Web** | `/sysadmin` | شاشة تسجيل دخول مدير النظام (`2 inputs, 3 buttons, overflowX: false`) | **VERIFIED** |
| **Web (Mobile 390×844)** | `/` | `mobileOverflowX: false` (تم التحقق ضمن نفس جلسة الجودة) | **VERIFIED** |
| **Android Customer (`com.wesal.customer`)** | AuthGate / CustomerWorkspace | فحص الكود الثابت، SDK، الأيقونات، والروابط (`preflight 17/17`) — لا يتوفر `node_modules`/SDK داخل الحاوية | **NOT VERIFIED (RUNTIME)** / `PARTIALLY VERIFIED` |
| **Android Driver (`com.wesal.driver`)** | AuthGate / DriverPendingScreen / DriverWorkspace | فحص الكود الثابت، SDK، الأيقونات، والروابط (`preflight 17/17`) — لا يتوفر `node_modules`/SDK داخل الحاوية | **NOT VERIFIED (RUNTIME)** / `PARTIALLY VERIFIED` |
| **iOS Customer & Driver** | Xcode / Podfile / `.ipa` | فحص إعدادات `Podfile` و`Info.plist` فقط — يتطلب macOS/Xcode وحساب Apple Developer | **BLOCKED_EXTERNAL** |
| **Desktop Windows (`mawasil-desktop`)** | Electron / Vite Oxc / NSIS | فحص الإعدادات فقط — لا يتوفر `node_modules`/Electron Builder داخل الحاوية | **NOT VERIFIED (RUNTIME)** / `PARTIALLY VERIFIED` |

---

## 4. مصفوفة التحقق الشامل من العمليات والمدخلات (API → Backend → PostgreSQL → WS → UI)

إجمالي المسارات المسجّلة في الخادم: **164** (163 مسار API + مسار `GET *` للـ SPA).

### أ) الاستكشاف العام، التنزيلات، والمدخلات غير الصالحة
| العملية / المسار | المدخلات المختبرة | النتيجة المتوقعة والفعلية | الحالة |
| :--- | :--- | :--- | :---: |
| `GET /api/health` | قياسي | `200`, `database: "connected"` | **VERIFIED** |
| `GET /api/public/site-config` | قياسي | `200`, العملة `YER` والدولة `YE` | **VERIFIED** |
| `GET /api/public/zones` / `promotions` / `offers` | قياسي | `200` مصفوفات فعلية من القاعدة | **VERIFIED** |
| `GET /api/public/stores` | قياسي | `200` مع `Cache-Control: no-store` والمتاجر `[97, 102]` | **VERIFIED** |
| `GET /api/public/stores/:slug` | `slug` غير موجود | `404` | **VERIFIED** |
| `GET /api/public/search?q=هرفي` | نص عربي | `200` | **VERIFIED** |
| `POST /api/public/quote` | متجر غير موجود + سلة فارغة | `4xx` | **VERIFIED** |
| `POST /api/public/contact` | حقول فارغة | `4xx` | **VERIFIED** |
| `GET /api/nonexistent-route-audit` | مسار غير موجود | `404 JSON` (ليس HTML) | **VERIFIED** |
| `POST /api/auth/login` (JSON مكسور) | `'{"broken":'` | `400 JSON` دون انهيار | **VERIFIED** |
| `GET /api/downloads/(customer/android|driver/android|windows)/latest` | قياسي | `302` آمن إلى `https://github.com/...` | **VERIFIED** |
| `GET /api/downloads/customer/ios/latest` | قياسي | `404` صريح (ملف iOS غير متاح بعد) | **VERIFIED** |

### ب) المصادقة، الجلسات، البصمة، والصلاحيات (Auth / RBAC / Session)
| العملية / المسار | المدخلات المختبرة | النتيجة الفعلية | الحالة |
| :--- | :--- | :--- | :---: |
| `POST /api/auth/register` | فارغ / بريد خاطئ / كلمة مرور ضعيفة / بريد مكرر / محاولة `role: SUPER_ADMIN` | رفض (`400`, `400`, `400`, `409`, وحجب رفع الصلاحية) | **VERIFIED** |
| `POST /api/auth/register` (صالح) | `CUSTOMER` / `MERCHANT` / `DRIVER` | `201` وحفظ فعلي في PostgreSQL | **VERIFIED** |
| `POST /api/auth/login` | فارغ / كلمة مرور خاطئة / رقم هاتف محلي `771001122` / دخول صحيح | `400` / `401` / `200` / `200` | **VERIFIED** |
| عزل البوابات (`expectedPortal`) | Admin→CUSTOMER_APP, Customer→DRIVER_APP/DESKTOP, Biometric→DRIVER_APP | `403 PORTAL_ROLE_MISMATCH` | **VERIFIED** |
| `GET /api/auth/me` | توكن صالح / بدون توكن | `200` (بدون `passwordHash`) / `401` | **VERIFIED** |
| `PATCH /api/auth/profile` | تغيير الاسم واللغة إلى `en` | `200` ومطابق في جدول `users` | **VERIFIED** |
| `POST /api/auth/biometric/register` & `login` & `reset-password` & `disable` | سر قصير / سر طويل خاطئ / سر صالح / بوابة خاطئة | `400` / `401` / `200` / `403` | **VERIFIED** |
| `POST /api/auth/otp/verify` & `forgot-password` | رمز خطأ / جسم فارغ | `4xx` / `400` | **VERIFIED** |
| `GET /api/auth/sessions` + `POST /api/auth/sessions/:id/revoke` | إبطال جلسة العميل B | `200` ثم الطلب التالي يرجع فوراً `401` | **VERIFIED** |
| حراس RBAC لـ 6 مسارات خاصة | بدون توكن + OpsAdmin على `/api/sysadmin/overview` | `401` للجميع / `403` لـ OpsAdmin | **VERIFIED** |
| WebSocket | توكن غير صالح / توكن Admin / توكن Customer B | رفض `4001` / استلام `order:created` / عزل عن محادثة عميل A | **VERIFIED** |

### ج) العميل، التاجر، المندوب، الإدارة، ودورة الطلب الكاملة (E2E → DB → WS)
| العملية / المسار | السيناريو المختبر | النتيجة الفعلية | الحالة |
| :--- | :--- | :--- | :---: |
| `POST /api/customer/addresses` / `PATCH` / `GET` / `DELETE` | ناقص / صالح / تعديل / حذف متقاطع من عميل B | `400` / `201` / `200` / `404` *(أُصلح!)* | **VERIFIED** |
| `POST /api/customer/favorites/:storeId` + `GET` | إضافة / عرض / إزالة | `true` → موجود → `false` | **VERIFIED** |
| `POST /api/uploads` + `POST /api/merchant/documents` | ملف HTML خبيث / PNG صالح | `415` رفض / `201` قبول وحفظ | **VERIFIED** |
| `GET /api/documents/:id/content` | تحقق الحماية والنوع | استجابة آمنة (`401/403` أو نوع غير SVG) | **VERIFIED** |
| اعتماد التاجر والمستند (`admin/documents/:id/review`, `admin/merchants/:id/verify`) | قبل وبعد الاعتماد | المتجر مخفي قبل الاعتماد → يظهر فوراً في `/api/public/stores` بعده (`verificationStatus=APPROVED`) | **VERIFIED** |
| `POST /api/merchant/categories` & `products` & `PATCH` & `DELETE` | سعر سالب / إضافة / تعديل بالقاعدة / حذف مرتبط بطلب / حذف غير مرتبط | `400` / `201` / `200` / `409` *(أُصلح!)* / `200` | **VERIFIED** |
| `POST /api/merchant/coupons` & `admin/coupons` | نسبة >100% / إنشاء / تكرار | `400` / `201` / `409` *(أُصلح دون انهيار!)* | **VERIFIED** |
| `PATCH /api/merchant/store` | تحديث الوصف | `200` | **VERIFIED** |
| المندوب قبل الاعتماد وبعده (`availability`, `documents`, `verify`, `location`) | تفعيل قبل KYC / إحداثيات `999,999` / إحداثيات صالحة | `403` / `400` / `200` | **VERIFIED** |
| `POST /api/customer/orders` + `Idempotency-Key` | سلة فارغة / شحن محفظة / طلب كوبون / إعادة إرسال نفس المفتاح | `400` / `200` / `201` / `200 deduplicated: true` | **VERIFIED** |
| خصوصية الطلبات والمحادثة (`customer/orders/:id`, `orders/:id/messages`) | قراءة/دردشة عميل B على طلب عميل A | `403/404` | **VERIFIED** |
| `merchant/kds` → `accept` → `preparing` → `ready` → `driver/offers/:id/accept` → `milestone` → `PICKED_UP` → `ON_THE_WAY` → `DELIVERED` | دورة كاملة مع التحقق من جدول `orders` | `200` لكل خطوة والحالة النهائية `DELIVERED` في DB | **VERIFIED** |
| تحقق رمز التسليم (`deliveryOtpCode`) | فحص الإعداد الحي | `deliveryOtpRequired` مضبوط حالياً `false` في إعدادات المنصة الحية، لذا رمز التسليم اختياري حتى يفعّله الأدمن | **CONFIG_NOTE** |
| `POST /api/customer/orders/:id/review` | تقييم `9` / تقييم صالح `5` / تقييم مكرر | `400` *(أُصلح!)* / `201` / `409` | **VERIFIED** |
| `POST /api/support/tickets` + `POST /api/admin/tickets/:id/reply` | فارغ / إنشاء / رد إدارة | `400` / `201` / `200` | **VERIFIED** |
| `GET /api/notifications` + `PUT preferences` + `POST read-all` | كامل الدورة | `200` | **VERIFIED** |
| `DELETE /api/admin/zones/:id` | منطقة غير موجودة `999999` | `404` *(أُصلح!)* | **VERIFIED** |
| مسارات القراءة للإدارة والتاجر والمندوب والعميل وSysAdmin (27 نقطة) | `/admin/dashboard`, `live-ops`, `users`, `customers`, `documents`, `zones`, `coupons`, `settings`, `tickets`, `finance`, `audit-logs`, `dispatch/overview`, `notifications/health`, `compensation-claims`, `sysadmin/*`, `merchant/*`, `driver/*`, `customer/*` | جميعها `200` | **VERIFIED** |
| `POST /api/sysadmin/backups/create` & `verify` | checksum صحيح / checksum معدّل | `valid: true` / `valid: false` | **VERIFIED** |

### د) نقاط لم تُختبر فعلياً بالتنفيذ المباشر في هذه الجولة (**NOT VERIFIED** صراحةً)
- `POST /api/auth/firebase` (يتطلب رمز Firebase ID حيّاً من تسجيل دخول Google).
- `POST /api/auth/admin/claim` (مقفل بحكم وجود مسؤول عام فعلي؛ عدم المساس به حفاظاً على النظام).
- `POST /api/auth/reset-password` عبر رابط بريد فعلي (`SMTP_*` غير مهيّأ).
- `POST /api/calls/signal`, `GET /api/orders/:id/call-participants`, `GET /api/calls/ice-config` (مكالمات WebRTC الحية تتطلب طرفين متصلين + خادم `TURN_*`).
- `POST /api/admin/notifications/broadcast`, `POST /api/sysadmin/maintenance`, `POST /api/sysadmin/jobs/:name/run`, `POST /api/sysadmin/providers`, `POST /api/sysadmin/versions` (لم تُشغَّل على القاعدة الحية لتفادي تعطيل الخدمة أو تغيير إعدادات الإنتاج).
- `POST /api/admin/orders/:id/override-status`, `reassign`, `finance/settlements`, `finance/refunds`, `compensation-claims/:id` (مغطاة جزئياً في اختبارات أخرى ولم تُختبر كلها بحالات فشل منفصلة في هذه الجولة).
- التشغيل الفعلي لتطبيقات Android وiOS وDesktop (بسبب عدم وجود `node_modules`/Android SDK/Xcode/Electron في بيئة الحاوية).
- محاكاة انقطاع الإنترنت الفعلي على جهاز هاتف مع VPN/بيانات جوال ضعيفة (منطق الـ Fallback 12s والـ Retry 15s مغطى باختبارات الوحدات في `src/core/networkResilience.test.ts`، ويُوصى باختبار ميداني بعد بناء Release جديد).
