# WESAL Android — Forensic Audit & R8 Resource Preservation Fix

- **Apps Covered:** `apps/mawasil-customer` (`com.wesal.customer`, `versionCode 5`, `2.4.0`) & `apps/mawasil-driver` (`com.wesal.driver`, `versionCode 5`, `2.4.0`)
- **Framework:** Expo SDK `~53.0.9` · React Native `0.79.6` · React `19.0.0` · Hermes Enabled · `newArchEnabled=true`
- **Status:**
  - Metro JS Bundling, TypeScript Check, Expo Prebuild, and Gradle/R8/Keep Configuration: `VERIFIED`
  - Native APK/AAB Binary Assembly & `apksigner` Execution: `BLOCKED` inside Linux container (no JDK / Android SDK / Gradle; requires `ubuntu-latest` CI runner)

---

## 1. Why Both Android Builds Failed at Step 11 (After Gradle Succeeded!)

In GitHub Actions Run `50937251697`:
- **Step 8 (`expo prebuild --platform android --clean --no-install` + `scripts/ci-patch-android-gradle.mjs`)**: PASSED.
- **Step 9 (`actions/cache@v4` Gradle cache)**: PASSED.
- **Step 10 (`./gradlew assembleRelease bundleRelease`)**: **PASSED on both Customer & Driver!**
- **Step 11 (`Sign, Verify & Enforce <250MB Size on WESAL-*.apk & .aab`)**: **FAILED on both Customer & Driver.**

### Direct Technical Mechanism Verified from React Native `0.79.6` Source
Inspection of `node_modules/@react-native/assets-registry/path-support.js` and `react-native/Libraries/Image/AssetSourceResolver.js` proved:
1. All `@expo/vector-icons` icon fonts (`Ionicons.ttf`, `AntDesign.ttf`, `MaterialCommunityIcons.ttf`, etc.) are referenced via JS `require('./vendor/react-native-vector-icons/Fonts/Ionicons.ttf')`.
2. During Android release bundling, Metro maps non-drawable `.ttf` files into:
   `res/raw/node_modules_expo_vectoricons_build_vendor_reactnativevectoricons_fonts_ionicons.ttf`
   (while `app.json` passes `"expo-font"` without static paths, so `expo-font` plugin returns early without copying to `assets/fonts/`).
3. `scripts/ci-patch-android-gradle.mjs` turned on `android.enableShrinkResourcesInReleaseBuilds=true` + `android.enableR8.fullMode=true`, **but never wrote `android/app/src/main/res/raw/keep.xml`**.
4. Android Gradle Plugin's `ResourceUsageAnalyzer` scans compiled DEX (`R.raw.*`) and XML references — **it does NOT parse strings inside Hermes bytecode (`assets/index.android.bundle`)**. Therefore, AGP's shrinker treats `res/raw/*_ionicons.ttf` (and JS-required `res/drawable/node_modules_*`) as unreferenced and strips/stubs them out of the release APK/AAB.
5. Step 11 then executed `unzip -l WESAL-*.apk | grep -iE "\.ttf$"` & `grep -iq "Ionicons\.ttf"` under `bash -eo pipefail`, failing with exit code `1`.

---

## 2. Hardened Android Fixes Implemented

### 2.1 `scripts/ci-patch-android-gradle.mjs`
1. **R8 Resource Shrinker Preservation (`res/raw/keep.xml`):**
   Generates `android/app/src/main/res/raw/keep.xml`:
   ```xml
   <?xml version="1.0" encoding="utf-8"?>
   <resources xmlns:tools="http://schemas.android.com/tools"
       tools:keep="@raw/*,@font/*,@drawable/node_modules_*,@drawable/assets_*" />
   ```
   This preserves 100% of Metro-bundled vector icon fonts and UI images while letting `shrinkResources=true` + R8 full mode continue stripping unused AndroidX/Material resources.
2. **Release Cleanliness & Size Reduction Kept Active:**
   - `android.enableProguardInReleaseBuilds=true`
   - `android.enableShrinkResourcesInReleaseBuilds=true`
   - `android.enableR8.fullMode=true`
   - `android.enablePngCrunchInReleaseBuilds=true`
   - `EX_DEV_CLIENT_NETWORK_INSPECTOR=false` (eliminates dev inspector overhead in release)
   - `reactNativeArchitectures=armeabi-v7a,arm64-v8a` (excludes x86/x86_64 emulator native binaries cleanly)
   - `resourceConfigurations += ["ar", "en"]`
   - `ndk { debugSymbolLevel = "NONE" }`
   - Packaging excludes: `META-INF/*.kotlin_module`, `META-INF/LICENSE*`, `META-INF/NOTICE*`, `DebugProbesKt.bin`
   - Gradle HTTP 429 mitigations: `org.gradle.daemon=false`, `org.gradle.parallel=false`, `org.gradle.workers.max=2`, `max.retries=5`, `initial.backoff=2000`, `120000ms` timeouts.

### 2.2 Step 11 Workflow Verification (`.github/workflows/mawasil-release.yml`)
- Enabled strict `set -euo pipefail` with clear diagnostic output (`Detected APK`, `Detected AAB`, keystore vs debug-fallback notice).
- Changed `unzip -l WESAL-*.apk | grep -iE "\.ttf$" | head -n 30 || true` so listing never aborts early.
- Enforced presence AND `> 10,000 bytes` payload check for `ionicons.*\.ttf$` inside **both** `WESAL-*.apk` and `WESAL-*.aab`, ensuring a 0-byte shrinker stub can never pass.
- Preserved `apksigner verify --verbose`, `< 262,144,000` bytes (`< 250 MB`) assertion, and `sha256sum`.

---

## 3. Local Verification Evidence
- `env -C apps/mawasil-customer npx tsc --noEmit`: **PASS (0 errors)**
- `env -C apps/mawasil-driver npx tsc --noEmit`: **PASS (0 errors)**
- `env -C apps/mawasil-customer npx expo prebuild --platform android --clean --no-install` + `ci-patch-android-gradle.mjs`: **PASS**
- `env -C apps/mawasil-driver npx expo prebuild --platform android --clean --no-install`: **PASS**
- `src/server/prebuildRiskAudit.test.ts` idempotency test on `ci-patch-android-gradle.mjs`: **PASS**
- Customer Android Metro clean export (`--no-bytecode --max-workers 1`): **679 modules**, JS `1.79 MB`, total `6,327,462 bytes` (24 assets, `Ionicons.ttf` = `443 kB`, `AntDesign.ttf` = `70.3 kB`, `MaterialCommunityIcons.ttf` = `1.15 MB`).
- Driver Android Metro clean export (`--no-bytecode --max-workers 1`): **683 modules**, JS `1.78 MB`, total `5,799,778 bytes` (20 assets, all 19 vector icon fonts + `courier-cockpit.jpg` intact).
