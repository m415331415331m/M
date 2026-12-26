# تقرير فحص سلامة الإنتاج ومنع التراجع — منظومة وِصَال (WESAL)

**تاريخ الفحص:** 2026-12-26 (UTC)  
**الموقع الإنتاجي الرسمي:** `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`  
**المستودع الرسمي:** `m415331415331m/M`  
**منهجية الفحص:** قراءة وفحص فقط (**Strictly Read-Only**) بدون أي تعديل، حذف، أو إعادة ضبط لبيانات الإنتاج، وبدون نشر أي تحديث جديد.

---

## ملخص النتائج المباشر (الحكم النهائي لكل مكوّن)

| المكوّن | الحكم | التفاصيل والأدلة المختصرة |
|---|---|---|
| **الموقع المنشور** | **ناجح** | يستجيب بـ `HTTP/2 200`؛ فحص Chromium عبر 11 مساراً أثبت **0 أخطاء JavaScript**، **0 طلبات فاشلة**، **0 صور معطوبة**، وتوافق عرض كامل (`overflowX: false`) على الديسكتوب (`1440×900`) والموبايل (`390×844`)، وروابط تحميل `v2.4.0-17` فعالة (`HTTP 200` من GitHub). |
| **الخادم الإنتاجي** | **ناجح** | `GET /api/health` يعيد `HTTP 200` (`service: wesal-central-api`)، جميع مسارات API العامة تعمل، حواجز الحماية تعيد `401` لغير المصرح لهم، وخادم WebSocket (`wss://.../ws`) يعمل ويرد على `ping` بـ `pong`. |
| **قاعدة بيانات الإنتاج** | **ناجح** | متصلة فعلياً (`"database":"connected"`) وتُرجع بيانات الإنتاج الحقيقية (مناطق صنعاء/عدن، العرض الترويجي #3، المتجر المعتمد #53 `هرفي`، حالة إعداد المدير `needsClaim: false`). لم يُنفذ أي تعديل أو حذف فيها. |
| **تسجيل الدخول والحسابات** | **تم فحصه جزئياً (نجحت الواجهات ونقاط الحماية، ولم يُنفذ دخول/تسجيل كتابي على الإنتاج)** | صفحات `/login` و`/register` تعمل دون أخطاء، `GET /api/auth/session` يعيد `200`، والتحقق من المدخلات الفارغة في `POST /api/auth/login` و`/api/auth/register` يعيد `400`، و`/api/auth/me` يعيد `401`. لم تُسجل حسابات تجريبية أو تُجرَّب كلمات مرور حقيقية حفاظاً على بيانات الإنتاج. |
| **المطاعم والمنتجات** | **ناجح (مع ملاحظة بيانات)** | واجهات `/api/public/stores` و`/api/public/stores/herfe-qvas` وصفحة `/store/herfe-qvas` تعمل وتعرض المتجر المعتمد #53 (`هرفي` — صنعاء) وصورته ورسومه (`1000 ر.ي`) بلا أخطاء. **ملاحظة:** في قاعدة الإنتاج الحالية هذا المتجر لا يملك منتجات مضافة بعد (`categories: []`, `products: []`). |
| **الطلبات** | **تم فحص الحماية والمسار فقط (لم يُنشأ طلب فعلي على الإنتاج)** | نقاط الطلبات المحمية (`/api/customer/orders`، `/api/customer/orders/1`، `/api/orders/1/messages`) تمنع الوصول غير المصرح به بـ `401`، وصفحة `/track/1` تتعامل مع `401` دون انهيار JS. لم يُنشأ أو يُعدّل أي طلب حفاظاً على بيانات الإنتاج. |
| **لوحة الإدارة والتاجر** | **تم فحص العزل والـ API فقط (لم يُختبر التشغيل داخل برنامج Desktop على الإنتاج)** | على الويب الإنتاجي تعرض `/merchant` و`/admin` شاشة العزل المقصودة (`بوابات الإدارة والتجار متاحة عبر برنامج وِصَال Desktop`). على الخادم، `/api/admin/live-ops` و`/api/merchant/my-store` متاحتان ومحميتان بـ `401`. محلياً تعمل البوابتان داخل التطوير دون أخطاء. |
| **تطبيق العميل والمندوب** | **فُحصت الإعدادات والأكواد فقط (لم يُختبر تشغيل APK/IPA على أجهزة حقيقية)** | إعدادات `app.json` و`eas.json` و`package.json` في `apps/mawasil-customer` و`apps/mawasil-driver` متطابقة 100% مع `main` ولم تتضرر، وتشير إلى عنوان الإنتاج الرسمي الصحيح (`https://mawasil-ultimate-enterprise-ecosystem.ai.studio`) وبحزم سليمة (`com.wesal.customer`, `com.wesal.driver`, `v2.4.0`, `versionCode: 5`). |

---

## 1. حالة المستودع وآخر Commit وآخر إصدار منشور
- **آخر Commit على فرع `main` في `m415331415331m/M`:**
  - `f5d29444` (`2026-12-24T20:51:21Z`) — `feat(backend,i18n): improve error handling, security, and localization`
  - يسبقه: `32ffb12d` (`2026-12-24T13:25:44Z`)، `6297c4b6` (`2026-12-24T12:46:15Z`)، `b23be674` (`2026-12-24T10:03:49Z`).
- **آخر Release منشور على GitHub:**
  - `v2.4.0-17` (نُشر بتاريخ `2026-12-18T22:37:43Z` على فرع `main`) ويضم 10 ملفات إصدار رسمية:
    - `WESAL-Customer.apk` (`HTTP 200`، `30,201,048` بايت)
    - `WESAL-Driver.apk` (`HTTP 200`، `29,465,328` بايت)
    - `WESAL-Desktop-Setup.exe` (`HTTP 200`، `80,771,689` بايت)
    - `WESAL-Customer.aab`، `WESAL-Driver.aab`، `SHA256SUMS.txt` (`HTTP 200`، `757` بايت) وغيرها.
- **حالة مجلد العمل المحلي `/app/applet`:** لا يحتوي على مجلد `.git`؛ أي تعديلات محلية لم تُدفع إلى GitHub ولم تُنشر.

---

## 2. مقارنة الكود المحلي بالكود المنشور — وهل نُشرت التعديلات الأخيرة؟
**النتيجة القاطعة:** التعديلات المحلية الأخيرة **لم تُنشر على الإنتاج وبقيت على `localhost:3000` فقط**.

**الأدلة المثبتة:**
1. **تاريخ وبصمة الإنتاج:** الخادم الإنتاجي يخدم HTML بتاريخ `last-modified: Thu, 24 Dec 2026 20:49:42 GMT` مع الحزمة المبنية `/assets/index-CaLwEdE4.js` (`214,619` بايت)، وهي مطابقة لنشر `24 ديسمبر` (`f5d29444`) ولا تحتوي على تعديلات `25 ديسمبر` (مثل منطق `retryableCode` الجديد في `src/lib/apiClient.ts`).
2. **استقلالية قاعدة البيانات:** الإنتاج يعمل على قاعدة بيانات مستقلة (المتجر المعتمد #53 `هرفي`، `herfe-qvas`)، بينما بيئة التطوير المحلية (`localhost:3000`) متصلة بقاعدة بيانات تطوير منفصلة (المتجر #97 `هرفي`، `harfe-6ra8`).
3. **نتيجة مقارنة الملفات مباشرة بين `/app/applet` و`raw.githubusercontent.com/m415331415331m/M/main`:**
   - **ملفات مختلفة (محلية فقط لم تُرفع):**
     - `server.ts`، `src/server/routes.ts`، `src/server/routesEnterpriseAddons.ts`، `src/server/routesUploadsAndAuthExtra.ts`، `src/middleware/auth.ts`
     - `src/lib/apiClient.ts`، `src/portals/CustomerWebsiteApp.tsx`، `src/portals/MerchantPortalApp.tsx`، `src/portals/AdminPortalApp.tsx`
     - `apps/mawasil-customer/src/api/client.ts`، `apps/mawasil-customer/src/screens/CustomerWorkspace.tsx`
     - `apps/mawasil-driver/src/api/client.ts`، `apps/mawasil-driver/src/screens/DriverWorkspace.tsx`، `apps/mawasil-driver/src/components/LiveRouteMap.tsx`، `apps/mawasil-driver/App.tsx`
   - **ملفات متطابقة 100% (`SAME`):**
     - `src/server/routesSysAdmin.ts`
     - `apps/mawasil-customer/app.json`، `apps/mawasil-customer/eas.json`، `apps/mawasil-customer/package.json`
     - `apps/mawasil-driver/app.json`، `apps/mawasil-driver/eas.json`، `apps/mawasil-driver/package.json`

---

## 3. نتائج فحص صفحات الموقع الإنتاجي (Headless Chromium)

| المسار | العنوان / الحالة | صور معطوبة | تجاوز أفقي | أخطاء JS | ملاحظات |
|---|---|---|---|---|---|
| `/` | `200` — الرئيسية RTL | 0 من 2 | لا (`1440` و`390`) | 0 | الهيرو، البحث، كوبونات `WESAL15`/`YEMEN500`/`MAWASIL15`، والمتاجر المعتمدة ظاهرة. |
| `/store/herfe-qvas` | `200` — متجر هرفي | 0 من 1 | لا | 0 | يعرض بيانات المتجر #53 ورسومه؛ `products: []` في قاعدة الإنتاج. |
| `/login` | `200` — تسجيل الدخول | 0 | لا | 0 | نموذج الدخول + Google + استعادة كلمة المرور وإنشاء حساب. |
| `/register` | `200` — إنشاء حساب | 0 | لا | 0 | نموذج العميل + توجيه التجار لـ Desktop والمندوبين للتطبيق. |
| `/downloads` | `200` — التحميلات | 0 | لا | 0 | يعرض روابط `v2.4.0-17` الرسمية الفعالة (`APK`, `AAB`, `EXE`, `SHA256SUMS`). |
| `/company` | `200` — البوابة المؤسسية | 0 من 1 | لا | 0 | البوابة التعريفية تعمل بالكامل. |
| `/partner` | `200` — شراكة التجار | 0 | لا | 0 | تعمل دون أخطاء. |
| `/drive` | `200` — انضم كمندوب | 0 | لا | 0 | تعمل دون أخطاء. |
| `/merchant` | `200` — تنبيه Desktop | 0 | لا | 0 | تعرض شاشة العزل الإنتاجي المقصودة. |
| `/admin` | `200` — تنبيه Desktop | 0 | لا | 0 | تعرض شاشة العزل الإنتاجي المقصودة. |
| `/track/1` | `200` — تتبع الطلب | 0 | لا | 0 | طلبات `/api/customer/orders/1` و`/api/orders/1/messages` تعيد `401` متوقعاً للزائر وتظهر رسالة `غير مصرح` بلا انهيار. |

---

## 4. فحص نقاط API وWebSocket على خادم الإنتاج (بدون تعديل بيانات)

- `GET /api/health` -> `200` (`"status":"ok","database":"connected"`)
- `GET /api/public/site-config` -> `200`
- `GET /api/public/zones` -> `200`
- `GET /api/public/stores` -> `200` (المتجر `#53` `هرفي`)
- `GET /api/public/stores/herfe-qvas` -> `200`
- `GET /api/public/promotions` & `/api/public/offers` -> `200`
- `GET /api/public/releases/latest` -> `200` (`v2.4.0-17`)
- `GET /api/public/search?q=` -> `200`
- `GET /api/auth/admin/bootstrap-status` -> `200` (`"needsClaim":false`)
- `GET /api/auth/session` -> `200` (`"authenticated":false`)
- `GET /api/auth/me`, `/api/customer/orders`, `/api/driver/profile`, `/api/merchant/my-store`, `/api/admin/live-ops` -> `401 Unauthorized` (حماية سليمة)
- `POST /api/auth/login` (`{}`) & `POST /api/auth/register` (`{}`) -> `400 Bad Request` (تحقق مدخلات سليم)
- `GET /api/downloads/customer/android/latest`, `/driver/android/latest`, `/windows/latest` -> `302` إلى روابط GitHub `v2.4.0-17` الصالحة (`HTTP 200`)
- `wss://mawasil-ultimate-enterprise-ecosystem.ai.studio/ws?portal=customer-web` -> اتصال ناجح (`connected` -> `ping` -> `pong`)

---

## 5. فحص عدم التراجع محلياً (`localhost:3000`) وفحص تطبيقَي العميل والمندوب

- **البيئة المحلية (`localhost:3000`):**
  - `npm test`: **61 / 61** ناجح.
  - `npm run test:ci`: **77 / 77** ناجح.
  - `npm run preflight`: **17 / 17** ناجح (`0 failed`, `0 warnings`).
  - `npx tsc --noEmit -p apps/mawasil-desktop/tsconfig.json`: ناجح بلا أخطاء.
  - فحص Chromium عبر 7 مسارات محلية (`/`, `/store/harfe-6ra8`, `/login`, `/register`, `/downloads`, `/merchant`, `/admin`): **0 أخطاء JS** و**0 طلبات فاشلة** و**0 استجابات خطأ**.
- **تطبيق العميل (`apps/mawasil-customer`) وتطبيق المندوب (`apps/mawasil-driver`):**
  - ملفات `app.json` و`eas.json` و`package.json` سليمة ومطابقة تماماً لمستودع `main`.
  - عنوان الخادم الإنتاجي في كليهما (`PRODUCTION_API_URL`, `expo.extra.apiUrl`, `eas.json`) هو `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`، مع تحويل تلقائي إلى `wss://` لـ WebSocket.
  - جميع الاستيرادات البرمجية في التطبيقين متوفرة في `package.json` (`MISSING_IN_PKG: []`) ولم تُفقد أو تتلف أي حزمة أو إعدادات توقيع.
  - **ملاحظة الصدق الفني:** لم يتم تشغيل ملفات `.apk` أو `.ipa` على أجهزة جوال فعلية خلال هذا الفحص؛ تم التحقق من الأكواد والإعدادات ومنافذ الإنتاج فقط.

---

## 6. الخلاصة والتوصية الفورية
1. **التعديلات المحلية الأخيرة لم تؤثر إطلاقاً على الموقع المنشور أو قاعدة بيانات الإنتاج** لأنها بقيت محلية بالكامل ولم تُرفع إلى `main` أو تُنشر.
2. **الموقع الإنتاجي والخادم وقاعدة البيانات والـ WebSocket مستقرة وتعمل بدون أعطال برمجية.**
3. **لم يتم تنفيذ أي نشر أو تعديل على الإنتاج أو قواعد البيانات.** إذا رُغب لاحقاً في نقل التحسينات المحلية إلى الإنتاج، يجب أولاً مراجعة الفروقات في الملفات الـ 15 المعدلة محلياً واختبارها بالكامل قبل أي رفع أو نشر.
