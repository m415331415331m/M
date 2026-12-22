# WESAL_GITHUB_ACTIONS_RECOVERY_REPORT

- **Status:** `PARTIALLY VERIFIED` (تم التحقق الكامل من صحة YAML والبنية والخطوات محلياً عبر `js-yaml` و`ci-preflight-verify.mjs`؛ تشغيل الـ Workflow السحابي يتطلب الدفع إلى GitHub عبر زر المزامنة).

## 1. الخطأ الأصلي
- خطأ YAML تاريخي في السطر 289 من `.github/workflows/mawasil-release.yml`.
- خطوة حذف خطوط الأيقونات داخل 4 مهام Mobile.
- غياب بوابة تحقق مركزية قبل البناء وفحص خطوط APK بعد التجميع.

## 2. السبب الجذري
- عدم وجود تحقق صارم من YAML وPreflight قبل دفع Workflow.
- تدمير خطوط `@expo/vector-icons` أثناء خطوة تحسين الحجم، ومحدودية إعادة المحاولة ضد `HTTP 429`.

## 3. الملفات المتأثرة
- `.github/workflows/mawasil-release.yml`
- `scripts/ci-preflight-verify.mjs`
- `scripts/ci-patch-android-gradle.mjs`

## 4. التعديل الفعلي
- التحقق الكامل من YAML (`7` وظائف): `verify-core-and-web`, `build-customer-android`, `build-customer-ios`, `build-driver-android`, `build-driver-ios`, `build-windows-desktop`, `publish-release`.
- إضافة خطوة `node scripts/ci-preflight-verify.mjs` داخل `verify-core-and-web`.
- إزالة أي حذف لخطوط الأيقونات في جميع وظائف Android وiOS.
- الحفاظ على `actions/cache@v4` لـ Gradle في كلتا وظيفتَي Android.
- ترقية إعادة محاولة `./gradlew` إلى 4 محاولات مع exponential backoff + jitter وخصائص retry/backoff/timeouts.
- إضافة فحص `unzip -l` للخطوط داخل `WESAL-Customer.apk` و`WESAL-Driver.apk`.
- الحفاظ على جميع فحوص الحد الأقصى للحجم `<250MB` (`262144000` bytes) وفحص `sha256sum`.

## 5. الاختبار المنفذ
- `npx --yes js-yaml .github/workflows/mawasil-release.yml`
- `node scripts/ci-preflight-verify.mjs --check-live-api`

## 6. نتيجة الاختبار
- `WORKFLOW_YAML_OK jobs: 7` (صفر أخطاء YAML، صفر Tabs).
- `PREFLIGHT SUMMARY: 11 passed, 0 failed, 0 warnings`.

## 7. دليل النجاح
- خرج `js-yaml` برمز `0` وحدد الوظائف السبع بالكامل.
- لم يتم العثور على أي أثر لحذف `AntDesign.ttf` أو `Fonts`.

## 8. الأخطاء المتبقية
- لم يُشغَّل Workflow الفعلي على GitHub Actions بعد من داخل هذا المحرر؛ يرجى المزامنة إلى GitHub وتشغيل `WESAL (وِصَال) — Stable Release Build` للتحقق السحابي النهائي.
