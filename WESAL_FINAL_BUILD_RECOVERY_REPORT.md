# تقرير الإنقاذ والإصلاح النهائي لمنظومة وِصَال | WESAL

- **المستودع**: `https://github.com/m415331415331m/M`
- **سير العمل المفحوص**: `.github/workflows/mawasil-release.yml`
- **التشغيل المرجعي (Run)**: `#12` (`50268257938`) على الفرع `main`، الكوميت `58bf5d16d48c759611c56bf3c58a50f0b4468b3f` (`58bf5d1`)
- **الحد الإلزامي للحجم**: أقل من `250 MB` (`262,144,000` بايت) لكل حزمة تثبيت مستقلة

---

## 1. ملخص التحقيق في Run #12 (GitHub Actions)

| الوظيفة (Job) | رقم الوظيفة (ID) | الحالة في Run #12 | زمن الفشل / التنفيذ | الملاحظة الدقيقة |
| :--- | :--- | :--- | :--- | :--- |
| `Verify Code, Size Budget (<250MB), Tests & Package WESAL-Web-Production` | `155043723633` | `success` | `09:39:30Z -> 09:39:51Z` (21s) | نجحت جميع خطوات التحقق والويب |
| `Build WESAL-Driver APK & AAB (Android + R8)` | `155043988910` | `success` | `09:39:58Z -> 09:49:00Z` | نجحت خطوة التجميع في `8m10s` |
| `Build WESAL-Customer APK & AAB (Android + R8)` | `155043989068` | `failure` | `09:40:55Z -> 09:41:29Z` | فشلت في الخطوة 9 (`Assemble Customer Release APK & AAB`) خلال 34 ثانية |
| `Build WESAL-Desktop-Setup.exe (Windows)` | `155043988943` | `failure` | `09:40:42Z -> 09:41:30Z` | فشلت في الخطوة 6 (`Build Electron + Vite + Windows NSIS Setup`) خلال 48 ثانية |
| `Build WESAL-Customer-iOS.ipa (Apple iOS)` | `155043988923` | `cancelled` | `09:39:52Z -> 09:54:53Z` | أُلغيت بعد بقائها في قائمة انتظار `macos-latest` لمدة 15 دقيقة |
| `Build WESAL-Driver-iOS.ipa (Apple iOS)` | `155043989088` | `cancelled` | `09:39:52Z -> 09:54:53Z` | أُلغيت بعد بقائها في قائمة انتظار `macos-latest` لمدة 15 دقيقة |
| `Publish وِصَال \| WESAL — Stable Release` | `155052253289` | `failure` | `09:55:07Z` | عملت بالخطأ بسبب شرط `!cancelled()` رغم فشل وظائف إلزامية ثم فشلت في الخطوة 4 |

> **تنويه الشفافية حول سجلات GitHub الخام**:
> أعادت واجهة برمجة GitHub (`GET /repos/m415331415331m/M/actions/jobs/{id}/logs`) استجابة `HTTP 403 ("Must have admin rights to Repository.")`، وأرجع فحص `check-runs/{id}/annotations` رسالة عامة فقط (`"Process completed with exit code 1."`). لذلك تم إثبات عطل سطح المكتب محلياً عبر تشغيل محرك `app-builder-lib` الفعلي، واستخراج فروقات الكوميت بين Run `#11` (`b7693ee` الذي نجح فيه Android للعميل والمندوب و Windows Desktop) وبين Run `#12` (`58bf5d1`) وفحص بيئة Android/Expo محلياً دون اختلاق سطور سجل غير مقروءة.

---

## 2. الأسباب الجذرية المكتشفة والإصلاحات المطبقة

### أولاً: فشل `Build WESAL-Desktop-Setup.exe` (مثبت محلياً 100%)
- **الملف**: `/apps/mawasil-desktop/electron-builder.yml` (السطور 24-28) و `/apps/mawasil-desktop/package.json`.
- **الأمر الفاشل**: `npm run dist:win` (خطوة `Build Electron + Vite + Windows NSIS Setup`).
- **السبب الجذري**:
  في الكوميت `58bf5d1` تم تمرير رموز LCID الرقمية `["1033", "1025"]` إلى `nsis.installerLanguages`. دالة `LangConfigurator` داخل `app-builder-lib/out/targets/nsis/nsisLang.js` تتوقع صيغة `lang_REGION` (ولا تقبل الأرقام)، ما أدى فوراً إلى:
  `Error: Language name is unknown for 1033`.
- **الإصلاح المنفّذ**:
  1. تعديل `nsis.installerLanguages` في `/apps/mawasil-desktop/electron-builder.yml` إلى `["ar_SA", "en_US"]` مع الإبقاء على `language: "1025"` و`displayLanguageSelector: true`.
  2. إضافة `"description"` و`"author": "Maamari Tech Software Solutions"` في `/apps/mawasil-desktop/package.json` لتلافي تحذيرات التغليف.
- **التحقق المحلي**:
  - اجتاز `LangConfigurator(ebCfg.nsis)` و`createAddLangsMacro` الاختبار في Node بنجاح وأنتج:
    `!insertmacro MUI_LANGUAGE "Arabic"` و`!insertmacro MUI_LANGUAGE "English"`.
  - نجح `npx tsc -p tsconfig.json --noEmit` و`npx tsc -p tsconfig.electron.json --noEmit` و`npm run build` (`vite build` لـ 1664 وحدة).

### ثانياً: تطبيقات Android & iOS للعملاء والمندوبين وملف سير العمل `.github/workflows/mawasil-release.yml`
- **الملفات المعدّلة**:
  - `/apps/mawasil-customer/package.json` و`/apps/mawasil-driver/package.json`
  - `/apps/mawasil-customer/app.json` و`/apps/mawasil-driver/app.json`
  - `/.github/workflows/mawasil-release.yml`
- **المشكلات المكتشفة**:
  1. غياب التبعية الشقيقة المطلوبة `"expo-font"` التي يطلبها `@expo/vector-icons` (اكتشفها `expo-doctor`) وتأخر إصدار `react-native` عن المتوقع لـ Expo SDK 53 (`0.79.2` بدلاً من `0.79.6`).
  2. عدم تفعيل R8/Proguard و`shrinkResources` فعلياً في قوالب Expo 53 (`android/app/build.gradle` يقرأ خصائص `android.enableProguardInReleaseBuilds` و`android.enableShrinkResourcesInReleaseBuilds` من `gradle.properties`، بينما كان الـ workflow يبحث بالـ regex عن `minifyEnabled false`).
  3. تعارض إعداد الذاكرة في `GRADLE_OPTS` (`-Dorg.gradle.jvmargs=-Xmx4096m`) مع إعداد `org.gradle.jvmargs` في `gradle.properties`، وغياب `--stacktrace` في `./gradlew` لإظهار أي خطأ بوضوح عند البناء.
  4. غياب إقرار `edgeToEdgeEnabled: false` وإضافة `expo-image-picker` plugin مع `microphonePermission: false` لمنع حقن إذن `RECORD_AUDIO` غير اللازم.
  5. تشغيل وظيفة `publish-release` بشرط `!cancelled()` في Run `#12` رغم فشل وظيفتين إلزاميتين (`build-customer-android` و`build-windows-desktop`).
- **الإصلاحات المنفّذة**:
  1. إضافة `"expo-font": "~13.3.2"` وتحديث `"react-native": "0.79.6"` في كلٍ من العميل والمندوب.
  2. تحديث `app.json` في التطبيقين لإضافة `"edgeToEdgeEnabled": false` وplugin `"expo-font"` و`["expo-image-picker", { photosPermission, cameraPermission, microphonePermission: false }]`.
  3. تحديث خطوات `build-customer-android` و`build-driver-android` في `.github/workflows/mawasil-release.yml` لضبط `gradle.properties` (`android.enableProguardInReleaseBuilds=true`، `android.enableShrinkResourcesInReleaseBuilds=true`، `android.enableR8.fullMode=true`، `org.gradle.jvmargs=-Xmx3072m -XX:MaxMetaspaceSize=768m -Dfile.encoding=UTF-8`، `org.gradle.daemon=false`)، وإضافة قواعد حماية `-keep` لـ `com.wesal.**` و`expo.modules.**` و`com.facebook.react.**` و`com.facebook.hermes.**` في `android/app/proguard-rules.pro`، وتنظيف `GRADLE_OPTS` وإضافة `--stacktrace` و`sha256sum`.
  4. إضافة `timeout-minutes: 45` و`LANG/LC_ALL: en_US.UTF-8` لوظيفتي `build-customer-ios` و`build-driver-ios`.
  5. إضافة `sha256sum WESAL-Desktop-Setup.exe` في `build-windows-desktop`، وتشديد شرط `publish-release` ليعتمد على `result == 'success'` لجميع الوظائف الإلزامية الأربعة مع فحص الحجم `< 262144000` بايت لكل ملف داخل `final-release/` والتحقق عبر `sha256sum -c SHA256SUMS.txt`.

---

## 3. نتائج التحقق المحلي بعد آخر تعديل

### أ) فحوصات الكود والتطبيقات والتجميع
| الفحص / الأمر | النتيجة | التفاصيل المقاسة |
| :--- | :--- | :--- |
| فحص YAML الصارم (`.github/workflows/mawasil-release.yml`) | نجح (`OK`) | بدون مفاتيح مكررة، كافة الوظائف السبع صالحة |
| `apps/mawasil-desktop`: `tsc`, `tsc.electron.json`, `npm run build` | نجح | `dist-renderer/index.html` (`0.44 kB`) + `index-DzvAIAsO.js` (`580.39 kB` / `162.09 kB gzip`) |
| `apps/mawasil-desktop`: اختبار `LangConfigurator` + `createAddLangsMacro` | نجح | `langs: ['ar_SA', 'en_US']` -> `MUI_LANGUAGE "Arabic"` و`"English"` |
| `apps/mawasil-customer`: `tsc --noEmit` & `expo install --check` | نجح | جميع التبعيات محدثة ومتوافقة (`0` أخطاء TypeScript) |
| `apps/mawasil-customer`: `expo-doctor` | `17/18` | البند الوحيد `Check for lock file` لعدم استخدام lockfile مع `--no-package-lock` |
| `apps/mawasil-customer`: `expo export --platform android` & `expo prebuild` (Android + iOS) | نجح | `602` وحدة، حزمة Hermes `2 MB` + 5 أصول، توليد `gradle.properties` و`proguard-rules.pro` ومشروع `ios` بنجاح |
| `apps/mawasil-driver`: `tsc --noEmit` & `expo install --check` | نجح | جميع التبعيات محدثة ومتوافقة (`0` أخطاء TypeScript) |
| `apps/mawasil-driver`: `expo-doctor` | `17/18` | البند الوحيد `Check for lock file` |
| `apps/mawasil-driver`: `expo export --platform android` & `expo prebuild` (Android + iOS) | نجح | `606` وحدة، حزمة Hermes `1.98 MB` + `courier-cockpit.jpg` (`172 kB`)، وتوليد `gradle.properties` و`AndroidManifest` و`ios/*.xcodeproj` |
| الويب والخادم: `npm run lint` (`tsc --noEmit`) & `npm run build` | نجح | `1681` وحدة عبر Vite (`index-CSZu56_Y.js`: `879.71 kB` / `243.93 kB gzip`) |
| اختبارات الوحدة والتكامل (`tsx --test src/core/*.test.ts src/server/*.test.ts tests/e2e_ecosystem.test.ts`) | `17/17 PASS` | `0` فشل، شاملة التوصيل، حالات الطلب، التسعير، GitHub Releases، والأمان E2E |
| الفحص الفعلي بالمتصفح (`playwright-cli` على `http://localhost:3000` و`/downloads`) | نجح | `0` أخطاء Console، جميع طلبات API بحالة `200 OK` |

### ب) الأحجام وبصمات التحقق SHA256 المقاسة محلياً
- **حجم شجرة المستودع المصدرية + مخرجات الويب (بدون `node_modules` و`.git`)**: `56,159,668` بايت (~`53.56 MB`، أقل بكثير من حد `250 MB`).
- **حزمة إنتاج الويب (`WESAL-Web-Production.tar.gz`)**: `2,908,258` بايت (`2.77 MB`).
  - `SHA256`: `aaa83d8b1203cfe70a0b13c3982f0ff7c3d34b6fe61cba4d05a22a0e0bc496dc`
- **بصمات مخرجات الويب وسطح المكتب المحلية**:
  - `dist/index.html`: `41316a7af97ae1bdf0c7df71e50630ab3b0815ee1b6ec0035a73156c50f115a3`
  - `dist/assets/index-CSZu56_Y.js`: `f1d9a0c9d615f2b1f2d62adbd73720ba96e6aca3c76e0152554698cadb59eb6a`
  - `apps/mawasil-desktop/dist-electron/main.js`: `ee3df7f624b6865b9e00ec966efdbad7cd7a90278230e7f4a882aa5ba8ed4ed7`
  - `apps/mawasil-desktop/dist-renderer/assets/index-DzvAIAsO.js`: `ca6c26727a32bbf9155f863fac0be5797517969838a034eaaaf02d3b32ae3650`

---

## 4. ما لم يُبنَ داخل بيئة الحاوية والمتطلبات الخارجية للتشغيل النهائي

بيئة الحاوية الحالية تعمل بنظام Linux ولا تحتوي على Android SDK / JDK أو أداة NSIS الأصلية لنظام Windows أو بيئة macOS Xcode؛ لذلك **لم يتم تجميع ملفات التثبيت النهائية الآتية محلياً** وتعتمد على تشغيل GitHub Actions بعد الدفع:
1. `WESAL-Customer.apk` و`WESAL-Customer.aab` (يتطلب `ubuntu-latest` + Java 17 + Android SDK).
2. `WESAL-Driver.apk` و`WESAL-Driver.aab` (يتطلب `ubuntu-latest` + Java 17 + Android SDK).
3. `WESAL-Desktop-Setup.exe` (يتطلب `windows-latest` + Electron Builder NSIS).
4. `WESAL-Customer-iOS.ipa` و`WESAL-Driver-iOS.ipa` (يتطلب `macos-latest` + Xcode + CocoaPods؛ ومتاح لتوقيع النشر الرسمي عبر أسرار `IOS_CERTIFICATE_BASE64`, `IOS_CERTIFICATE_PASSWORD`, `IOS_PROVISION_PROFILE_BASE64`, `IOS_DRIVER_PROVISION_PROFILE_BASE64`, `IOS_TEAM_ID`، أو يعمل كحزمة غير موقّعة مع بقاء `continue-on-error: true`).

### الخطوة التالية على GitHub
1. دفع التعديلات الحالية إلى المستودع عبر زر **GitHub** (أو `git push` إلى `main`).
2. متابعة التشغيل الجديد في GitHub Actions؛ وفي حال ظهر أي خطأ داخل خطوة `Assemble Customer Release APK & AAB` على الخادم (مع تفعيل `--stacktrace` الآن)، سيكون السجل الكامل متاحاً لصاحب المستودع لقراءته وتحديد أي متطلب بيئة إضافي، بينما ستحمي بوابة `publish-release` الجديدة الإصدار من النشر الناقص وتتحقق من كل الأحجام (`< 250 MB`) وبصمات `SHA256SUMS.txt`.
