# WESAL_DEPENDENCY_AND_GRADLE_REPORT

- **Status:** `PARTIALLY VERIFIED` (إعدادات التبعيات وGradle والكاش وإعادة المحاولة مُتحقَّق منها محلياً؛ تنفيذ `./gradlew` الفعلي محجوب محلياً لعدم تثبيت Java/Gradle/Android SDK وسيتم التحقق منه داخل GitHub Actions).

## 1. الخطأ الأصلي
- فشل سابق في تنزيل `gson:2.9.1` بسبب `HTTP 429` (Rate Limit) من مستودع Maven أثناء بناء Android في GitHub Actions.

## 2. السبب الجذري
- غياب إعدادات `org.gradle.internal.repository.max.retries` و`initial.backoff` في `gradle.properties`.
- غياب ضبط `org.gradle.parallel=false` مما يرفع عدد الطلبات المتزامنة لمستودع Maven Central.
- الحاجة لتعزيز إعادة المحاولة في Workflow بـ exponential backoff مع jitter وبحد أقصى واضح (4 محاولات) دون استخدام مستودعات غير موثوقة أو تغيير إصدارات المكتبات.

## 3. الملفات المتأثرة
- `scripts/ci-patch-android-gradle.mjs`
- `.github/workflows/mawasil-release.yml`
- `scripts/ci-preflight-verify.mjs`

## 4. التعديل الفعلي
- إضافة الخصائص التالية إلى `android/gradle.properties` عبر `scripts/ci-patch-android-gradle.mjs`:
  - `org.gradle.daemon=false`
  - `org.gradle.parallel=false`
  - `org.gradle.workers.max=2`
  - `systemProp.org.gradle.internal.http.connectionTimeout=120000`
  - `systemProp.org.gradle.internal.http.socketTimeout=120000`
  - `systemProp.org.gradle.internal.repository.max.retries=5`
  - `systemProp.org.gradle.internal.repository.initial.backoff=2000`
- إضافة تدقيق آلي لملفات `android/settings.gradle` و`android/build.gradle` لرصد تكرار `google()` أو `mavenCentral()`.
- الحفاظ على `actions/cache@v4` لـ `~/.gradle/caches` و`~/.gradle/wrapper` في وظيفتي `build-customer-android` و`build-driver-android`.
- ترقية حلقة إعادة المحاولة إلى 4 محاولات بـ exponential backoff مع jitter عشوائي وإظهار خطأ صريح عند استنفاد المحاولات.
- لم يتم تغيير إصدار `gson:2.9.1` ولم تُضَف أي مستودعات غير موثوقة.

## 5. الاختبار المنفذ
- `npm --prefix apps/mawasil-customer install --no-package-lock --no-audit --no-fund --legacy-peer-deps`
- `npm --prefix apps/mawasil-driver install --no-package-lock --no-audit --no-fund --legacy-peer-deps`
- `npm --prefix apps/mawasil-desktop install --no-package-lock --no-audit --no-fund --legacy-peer-deps`
- `node scripts/ci-preflight-verify.mjs` (فحص إعدادات Gradle 429 ووجود كاش Gradle في Workflow)

## 6. نتيجة الاختبار
- تثبيت جميع حزم Node/Expo/Desktop نجح دون أخطاء.
- بوابة Preflight: `PASS` لـ `Gradle 429 Mitigation` و`Workflow Integrity`.
- تنفيذ `./gradlew` المحلي: `BLOCKED` (`java: NOT INSTALLED`, `gradle: NOT INSTALLED`, `ANDROID_HOME=unset`).

## 7. دليل النجاح
- `apps/mawasil-customer`: `added 673 packages in 23s`.
- `apps/mawasil-driver`: `added 677 packages in 16s`.
- `apps/mawasil-desktop`: `added 393 packages in 21s`.
- `PREFLIGHT SUMMARY: 11 passed, 0 failed, 0 warnings`.

## 8. الأخطاء المتبقية
- يتبقى التحقق العملي من تنزيل `gson:2.9.1` وبناء APK/AAB على GitHub Actions بعد المزامنة.
