# WESAL_BUILD_FAILURE_ROOT_CAUSE_REPORT

- **Status:** `VERIFIED` (local source, TypeScript, Metro export, Web & Desktop builds, and backend API); `BLOCKED` (native APK/AAB/IPA/EXE binaries require GitHub Actions runners — no JDK/Android SDK/NSIS/Xcode inside this Linux container).

## 1. الخطأ الأصلي
- `apps/mawasil-customer/src/screens/CustomerWorkspace.tsx` (السطر ~2394 بعد الإضافات / كان 2294 سابقاً): `TS2304: Cannot find name 'submitTicket'`.
- `WESAL-Driver` / `WESAL-Customer` Metro export: `Unable to resolve module ./vendor/react-native-vector-icons/Fonts/AntDesign.ttf`.
- فشل Gradle سابقاً بخطأ `HTTP 429` أثناء تنزيل `gson:2.9.1`.
- تحذير وجود عنوان معاينة مؤقت `ais-pre-...run.app` داخل حزم `dist-web`/`dist-native` القديمة.
- خطأ YAML تاريخي في `.github/workflows/mawasil-release.yml`.

## 2. السبب الجذري
1. **`submitTicket`**: الدالة الفعلية داخل `CustomerWorkspace.tsx` اسمها `submitSupportTicket` (السطر 939)، بينما استدعت نافذة الدعم الجانبية (السطر 2394) اسماً غير معرّف `submitTicket()`.
2. **`AntDesign.ttf`**: خطوة سابقة في CI كانت تحذف جميع خطوط `@expo/vector-icons` ما عدا `Ionicons.ttf`، مع أن حزمة `@expo/vector-icons` تستدعي جميع ملفات `.ttf` بشكل ثابت (`static require`).
3. **`HTTP 429` في Gradle**: تنزيلات متزامنة بدون سقف `org.gradle.parallel=false` وبلا إعدادات `org.gradle.internal.repository.max.retries` أو exponential backoff + jitter في `ci-patch-android-gradle.mjs` وملف CI.
4. **روابط `ais-pre-...run.app`**: ملفات `dist-web` و`dist-native` المحلية (المستبعدة من Git) كانت متبقية من بناء قديم قبل تحديث `PRODUCTION_API_URL`، وقد أُثبت أن عنوان المعاينة يعيد `HTTP 404` بينما `https://mawasil-ultimate-enterprise-ecosystem.ai.studio/api/health` يعيد `HTTP 200` مع `database: "connected"`.
5. **نقص بوابة التحقق الموحدة**: لم يكن هناك فحص مركزي يوقف البناء عند غياب دالة، أو حذف خط أيقونة، أو تسرب رابط معاينة مؤقت.

## 3. الملفات المتأثرة
- `apps/mawasil-customer/src/screens/CustomerWorkspace.tsx`
- `apps/mawasil-driver/src/screens/DriverWorkspace.tsx`
- `src/server/routes.ts`
- `scripts/ci-patch-android-gradle.mjs`
- `scripts/ci-preflight-verify.mjs` (جديد)
- `.github/workflows/mawasil-release.yml`
- `package.json`

## 4. التعديل الفعلي
- تصحيح استدعاء نافذة الدعم في `CustomerWorkspace.tsx` إلى `submitSupportTicket()` مع إضافة `category`, `submittingTicket`, منع الإرسال المتكرر، اختيار الطلب المرتبط، إبقاء النافذة مفتوحة عند الخطأ، وعرض التذاكر الأخيرة.
- توحيد تحسين دالة `submitTicket()` في `DriverWorkspace.tsx` وإضافة `category: 'ORDER_ISSUE'` عند فتح تذكرة من الطلب (اكتشفه `tsc --noEmit` الحقيقي).
- تشديد `POST /api/support/tickets` على الخادم للتحقق من `category`، أطوال الحقول، وملكية `orderId` عبر `canUserAccessOrder`.
- إضافة ضبط Gradle 429 في `ci-patch-android-gradle.mjs` وexponential backoff + jitter (4 محاولات) + فحص `unzip -l` للخطوط داخل APK في `.github/workflows/mawasil-release.yml`.
- إنشاء بوابة الفحص `scripts/ci-preflight-verify.mjs` وربطها في `package.json` و`verify-core-and-web`.
- حذف مجلدات `dist-web` و`dist-native` القديمة.

## 5. الاختبار المنفذ
- `tsc --noEmit` على الجذر + `apps/mawasil-customer` + `apps/mawasil-driver` + `apps/mawasil-desktop` (`tsconfig.json` & `tsconfig.electron.json`).
- `expo export --platform android --no-bytecode --max-workers 1` لكلا التطبيقين.
- `node scripts/ci-preflight-verify.mjs --check-live-api`.
- `npx js-yaml .github/workflows/mawasil-release.yml`.
- `npm run test:ci`, `realtimeAndConcurrency.test.ts`, `smartDispatchAndRealStores.test.ts`, `tests/e2e_ecosystem.test.ts`, واختبار API/DB حي لتذاكر الدعم.

## 6. نتيجة الاختبار
- جميع الفحوص المحلية نجحت (0 أخطاء TypeScript، 11/11 Preflight، 34/34 CI tests، 100% E2E).

## 7. دليل النجاح
- `CustomerWorkspace` Android Metro export: `Android Bundled 29960ms (679 modules)`، `24 Assets` (5 صور + 19 خط `.ttf` بينها `AntDesign.ttf` 70.3 kB و`Ionicons.ttf` 443 kB).
- `DriverWorkspace` Android Metro export: `Android Bundled 30713ms (683 modules)`، `20 Assets` (صورة + 19 خط `.ttf`).
- `SUPPORT_TICKET_E2E_VERIFIED_OK`.
- `WORKFLOW_YAML_OK jobs: 7`.

## 8. الأخطاء المتبقية
- لا توجد أخطاء مصدر أو TypeScript أو Metro متبقية.
- تشغيل بناء APK/AAB/IPA/EXE الفعلي يتطلب مزامنة التغييرات إلى GitHub وتشغيل GitHub Actions لأن هذا الخادم المحلي لا يحتوي على `java`/`gradle`/`ANDROID_HOME`/`makensis`/`xcodebuild`.
