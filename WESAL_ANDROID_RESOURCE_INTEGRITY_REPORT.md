# WESAL_ANDROID_RESOURCE_INTEGRITY_REPORT

- **Status:** `PARTIALLY VERIFIED` (تم إثبات سلامة جميع ملفات `.ttf` والصور محلياً عبر `expo export --platform android`؛ فحص محتوى APK النهائي مفعّل آلياً داخل GitHub Actions بعد التجميع).

## 1. الخطأ الأصلي
- خطأ `Unable to resolve module ./vendor/react-native-vector-icons/Fonts/AntDesign.ttf` في تطبيقَي `WESAL-Driver` و`WESAL-Customer`.

## 2. السبب الجذري
- خطوة `prune unused icon fonts` السابقة في `.github/workflows/mawasil-release.yml` كانت تنفّذ `find ... Fonts -type f ! -name 'Ionicons.ttf' -delete`، وهو ما يكسر حزمة `@expo/vector-icons` التي تستدعي جميع ملفات الخطوط عبر `require()` ثابتة.

## 3. الملفات المتأثرة
- `.github/workflows/mawasil-release.yml`
- `scripts/ci-preflight-verify.mjs`

## 4. التعديل الفعلي
- حذف خطوة حذف خطوط الأيقونات من جميع وظائف Android وiOS الأربع.
- إضافة حارس دائم داخل `scripts/ci-preflight-verify.mjs` يفشل البناء فوراً إذا عاد أي أمر حذف للخطوط في CI أو `scripts/`.
- إضافة فحص `unzip -l WESAL-Customer.apk | grep -iE "\.ttf$"` و`unzip -l WESAL-Driver.apk | grep -iE "\.ttf$"` مع شرط وجود `Ionicons.ttf` داخل APK النهائي في GitHub Actions.
- الإبقاء على حد الحجم `<250MB` (`262144000` bytes) مع R8 و`shrinkResources` الآمنين فقط.

## 5. الاختبار المنفذ
- `expo export apps/mawasil-customer --platform android --no-bytecode --max-workers 1 --output-dir dist-ci`
- `expo export apps/mawasil-driver --platform android --no-bytecode --max-workers 1 --output-dir dist-ci`
- `node scripts/ci-preflight-verify.mjs` (فحص `Icon Font Guard` و`Mobile Asset Check`)

## 6. نتيجة الاختبار
- `Customer Android Metro Export`: `PASS` — 24 مورداً (5 صور واجهة + 19 خط `.ttf` كاملة).
- `Driver Android Metro Export`: `PASS` — 20 مورداً (صورة `courier-cockpit.jpg` + 19 خط `.ttf` كاملة).
- `AntDesign.ttf` (70.3 kB) و`Ionicons.ttf` (443 kB) وجميع الخطوط الـ 17 الأخرى موجودة ومضمَّنة بنجاح.

## 7. دليل النجاح
- `apps/mawasil-customer`: `Android Bundled 29960ms index.ts (679 modules)` — `NO_AIS_PRE_OK`.
- `apps/mawasil-driver`: `Android Bundled 30713ms index.ts (683 modules)` — `NO_AIS_PRE_OK`.
- `PREFLIGHT`: `[PASS] Icon Font Guard` و`[PASS] Mobile Asset Check`.

## 8. الأخطاء المتبقية
- يتبقى التحقق من قائمة `.ttf` داخل ملفي `WESAL-Customer.apk` و`WESAL-Driver.apk` عند تشغيل GitHub Actions.
