# WESAL_BUILD_ARTIFACTS_VERIFICATION_REPORT

- **Status:** `PARTIALLY VERIFIED` (تم بناء وقياس حزم Web وDesktop JS/Electron ومخرجات Metro Android محلياً؛ حزم APK/AAB/IPA/EXE الثنائية النهائية `BLOCKED` محلياً وتُنتَج عبر GitHub Actions).

## 1. الخطأ الأصلي
- عدم وجود قياسات فعلية لحزم البناء والتفريق الصادق بين ما تم بناؤه محلياً وما يتطلب بيئة بناء أصلية (Android SDK / NSIS / Xcode).

## 2. السبب الجذري
- بيئة الحاوية الحالية (Linux) لا تحتوي على `java`, `gradle`, `adb`, `ANDROID_HOME`, `makensis`, `wine`, أو `xcodebuild`.

## 3. الملفات المتأثرة
- `dist/` (مخرجات الويب الإنتاجية)
- `apps/mawasil-desktop/dist-electron/` و`apps/mawasil-desktop/dist-renderer/`
- `.github/workflows/mawasil-release.yml` (لبناء الحزم الثنائية النهائية)

## 4. التعديل الفعلي
- تنفيذ بناء فعلي للويب (`npm run build`)، وسطوح المكتب (`npm --prefix apps/mawasil-desktop run build`)، ومخرجات Metro Android لتطبيقَي العميل والمندوب (`--no-bytecode`)، وقياس الأحجام الحقيقية.

## 5. الاختبار المنفذ
- `npm run build && du -sh dist`
- `npm --prefix apps/mawasil-desktop run build && du -sh apps/mawasil-desktop/dist-electron apps/mawasil-desktop/dist-renderer`
- `expo export --platform android --no-bytecode --max-workers 1` لكل من `mawasil-customer` و`mawasil-driver`.

## 6. نتيجة الاختبار
| الحزمة / المخرج | الحجم الفعلي المقاس | الحالة | الملاحظة |
|---|---|---|---|
| `dist/` (WESAL Web Production) | **3.0 MB** (24 ملفاً، `index.html` 2.35 kB) | `VERIFIED` | أقل بكثير من حد 250MB |
| `apps/mawasil-desktop/dist-electron/` | **7.0 KB** | `VERIFIED` | TypeScript Electron Main مترجَم |
| `apps/mawasil-desktop/dist-renderer/` | **594 KB** (`index-*.js` 607.40 kB) | `VERIFIED` | Vite Production build خلال 484ms |
| Customer Android Metro JS + Assets | **1.79 MB JS + 24 assets** (بما فيها 19 خط `.ttf`) | `VERIFIED` | بلا أخطاء خطوط أو `ais-pre-` |
| Driver Android Metro JS + Assets | **1.78 MB JS + 20 assets** (بما فيها 19 خط `.ttf`) | `VERIFIED` | بلا أخطاء خطوط أو `ais-pre-` |
| `WESAL-Customer.apk` / `.aab` | غير منتَج محلياً | `BLOCKED` | يتطلب JDK/Android SDK في GitHub Actions |
| `WESAL-Driver.apk` / `.aab` | غير منتَج محلياً | `BLOCKED` | يتطلب JDK/Android SDK في GitHub Actions |
| `WESAL-Desktop-Setup.exe` | غير منتَج محلياً | `BLOCKED` | يتطلب Windows runner / NSIS في GitHub Actions |
| `WESAL-Customer-iOS.ipa` / `WESAL-Driver-iOS.ipa` | غير منتَج محلياً | `BLOCKED` | يتطلب macOS runner / Xcode في GitHub Actions |

## 7. دليل النجاح
- خرج `npm run build`, `desktop build`, و`expo export` برمز خروج `0`.

## 8. الأخطاء المتبقية
- يجب تشغيل GitHub Actions بعد المزامنة لإنتاج ملفات `.apk`, `.aab`, `.exe`, و`.ipa` الموقعة والتحقق من أحجامها وتواقيعها ومحتوى الخطوط بداخلها.
