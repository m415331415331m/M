# WESAL | وِصَال — Forensic Root Cause Analysis (Commit `97b178f`)

- **Analyzed GitHub Actions Run:** `50937251697`
- **Commit SHA:** `97b178fda7c225c81705cdc86db9f6a6fb39d333`
- **Workflow:** `.github/workflows/mawasil-release.yml` (`WESAL (وِصَال) — Stable Release Build`)
- **Total Run Duration:** `13m 51s` — Conclusion: `FAILURE` (1 succeeded, 5 failed — 2 iOS jobs were masked as skipped/ignored in `publish-release` due to `continue-on-error: true` & omitted `needs` gates).

> **Log Access Transparency Disclosure:**
> Direct API retrieval of raw GitHub Actions job stdout logs (`GET /repos/m415331415331m/M/actions/jobs/{id}/logs`) returned **HTTP 403 (`Must have admin rights to Repository`)** because GitHub's REST log-download endpoint requires authenticated repository admin scope even on public repositories. Accordingly, this forensic audit relies strictly on (a) GitHub's public step-level execution metadata (`GET /actions/runs/50937251697/jobs`, HTTP 200), (b) exact compiler/build errors reproduced or observed directly in the build outputs (`fmt/src/format.cc`, `transformWithEsbuild`), and (c) direct inspection of the exact repository files, React Native podspecs, Metro asset resolvers, and Vite 8 internals.

---

## 1. Per-Job Failure Matrix (Run `50937251697`)

| Job Name | Runner | Exact Failed Step | Steps That Passed | Root Cause Category |
|---|---|---|---|---|
| `Verify Code, Size Budget (<250MB), Tests & Package WESAL-Web-Production` | `ubuntu-latest` | *(None — SUCCEEDED)* | Checkout, Size, Node 24, Bun, Lint, Preflight, `test:ci`, Vite build, Package (`3.47 MB`), Upload | Passed (hidden `esbuild` risk existed in `vite.config.ts` only masked because root `node_modules` hoisted `esbuild`) |
| `Build WESAL-Desktop-Setup.exe (Windows)` | `windows-latest` | **Step 6:** `Build Electron + Vite + Windows NSIS Setup` (`npm run dist:win`) | Checkout, Node 24, `npm install`, `tsc` (renderer & electron main) | **Vite 8 `esbuild` Removal & Implicit Hoisting Leakage** |
| `Build WESAL-Customer APK & AAB (Android + R8)` | `ubuntu-latest` | **Step 11:** `Sign, Verify & Enforce <250MB Size on WESAL-Customer.apk & .aab` | Checkout, Node 24, Java 17, Android SDK, `npm install`, `tsc`, `expo export`, `expo prebuild`, Gradle Cache, **Step 10 `./gradlew assembleRelease bundleRelease` PASSED** | **AGP Resource Shrinker (`shrinkResources`) vs Hermes Bytecode Asset Stripping + Strict Step 11 Shell Pipe** |
| `Build WESAL-Driver APK & AAB (Android + R8)` | `ubuntu-latest` | **Step 11:** `Sign, Verify & Enforce <250MB Size on WESAL-Driver.apk & .aab` | Checkout, Node 24, Java 17, Android SDK, `npm install`, `tsc`, `expo export`, `expo prebuild`, Gradle Cache, **Step 10 `./gradlew assembleRelease bundleRelease` PASSED** | **Identical AGP Resource Shrinker / `keep.xml` omission & Step 11 Verification Bug** |
| `Build WESAL-Customer-iOS.ipa (Apple iOS)` | `macos-latest` | **Step 8:** `Build & Package WESAL-Customer-iOS.ipa` | Checkout, Node 24, `npm install`, `tsc`, `expo export`, `expo prebuild`, `pod install` | **Xcode 26.6 / iOS SDK 26.5 + `{fmt}` `11.0.2` C++20 `consteval` Failure + Wrong `post_install` Order** |
| `Build WESAL-Driver-iOS.ipa (Apple iOS)` | `macos-latest` | **Step 8:** `Build & Package WESAL-Driver-iOS.ipa` | Checkout, Node 24, `npm install`, `tsc`, `expo export`, `expo prebuild`, `pod install` | **Identical Xcode 26.6 / `{fmt}` `11.0.2` C++20 Failure (plus workflow `continue-on-error: true` masking)** |

---

## 2. Detailed Root Cause Analysis

### 2.1 Windows Desktop Failure (`Build WESAL-Desktop-Setup.exe`)
- **Symptom:** Vite failed during `vite build --config renderer/vite.config.mts` with:
  `Failed to load transformWithEsbuild. Cannot find package 'esbuild' imported from vite/dist/node/chunks/node.js`
- **Root Cause Chain:**
  1. `apps/mawasil-desktop/package.json` uses `"vite": "^8.3.0"` (resolves to `vite 8.4.5`).
  2. Vite 8 replaced `esbuild` with **Oxc** (`minify: 'oxc'`) and **Rolldown**, removing `esbuild` from Vite's runtime dependencies.
  3. `apps/mawasil-desktop/renderer/vite.config.mts` (line 13) explicitly set `minify: 'esbuild'` (and root `vite.config.ts` line 41 also set `minify: 'esbuild' as const`), without declaring `esbuild` in `apps/mawasil-desktop/package.json`.
  4. In the local multi-app workspace, parent `/node_modules/esbuild` happened to exist (from `tsx`/root tooling), so Node's directory-walking module resolver masked the bug locally. In CI's isolated `windows-latest` workspace where only `apps/mawasil-desktop` installs dependencies, `esbuild` does not exist anywhere up the tree, crashing `vite build`.
- **Secondary Issue Found:** `renderer/vite.config.mts` used CommonJS `__dirname` inside an `.mts` ESM config and shipped the renderer as a single ~608 kB chunk without vendor splitting.

### 2.2 Customer & Driver Android Failures (Step 11 — NOT Gradle!)
- **Crucial Observation:** Both `build-customer-android` and `build-driver-android` **PASSED** `expo prebuild`, Gradle dependency resolution, Hermes JS bundling, and Step 10 `./gradlew assembleRelease bundleRelease`. Both failed specifically in **Step 11 (`Sign, Verify & Enforce <250MB Size`)**.
- **Root Cause Chain:**
  1. `@expo/vector-icons` imports fonts via JS `require('./vendor/react-native-vector-icons/Fonts/Ionicons.ttf')`.
  2. In `@react-native/assets-registry/path-support.js`, React Native maps `.ttf` assets into `res/raw/` using `getAndroidResourceIdentifier` (`res/raw/node_modules_expo_vectoricons_build_vendor_reactnativevectoricons_fonts_ionicons.ttf`). Meanwhile, `app.json` passes `"expo-font"` without explicit file paths, so `expo-font`'s config plugin exits early (`if (!props) return config;`) without copying fonts into `assets/fonts/`.
  3. `scripts/ci-patch-android-gradle.mjs` enabled `android.enableShrinkResourcesInReleaseBuilds=true` + `android.enableR8.fullMode=true`, **but did not generate `android/app/src/main/res/raw/keep.xml`**.
  4. Because Metro packages JS asset identifiers into Hermes binary bytecode (`assets/index.android.bundle`) rather than compiled Java/Kotlin `R.raw.*` DEX references, AGP's `ResourceUsageAnalyzer` treats `res/raw/*_ionicons.ttf` (and JS-required `res/drawable/node_modules_*`) as unreferenced and strips/stubs them during release shrinking.
  5. Consequently, Step 11 (`unzip -l WESAL-*.apk | grep -iE "\.ttf$"` & `grep -iq "Ionicons\.ttf"`) finds either stripped/missing `.ttf` entries or hits `pipefail` non-zero exit when `grep` returns empty, immediately failing Step 11 on both Customer and Driver.

### 2.3 Customer & Driver iOS Failures (Xcode 26.6 / iOS SDK 26.5)
- **Symptom:** `xcodebuild` failed inside `Pods.build/Release-iphoneos/fmt.build` compiling `fmt/src/format.cc` (`arm64`, `IPHONEOS_DEPLOYMENT_TARGET=15.1`).
- **Root Cause Chain:**
  1. React Native `0.79.6` declares `pod 'fmt'` `11.0.2` (`third-party-podspecs/fmt.podspec`) with `"CLANG_CXX_LANGUAGE_STANDARD" => rct_cxx_language_standard()` (`c++20`).
  2. Xcode 26.6's Apple Clang / LLVM toolchain rejects `{fmt}` `11.0.2`'s C++20 `consteval` evaluation branch inside `fmt/include/fmt/base.h` & `fmt/src/format.cc` when `FMT_USE_CONSTEVAL` is active.
  3. `scripts/ci-patch-ios-podfile.mjs` previously injected `apply_wesal_ios_settings` *before* `react_native_post_install(...)` and never disabled `FMT_USE_CONSTEVAL`, never patched `Pods/fmt/include/fmt/base.h`, and never normalized deployment targets `>= 15.1` or `user_project` C++ flags.
  4. Additionally, `.github/workflows/mawasil-release.yml` set `continue-on-error: true` on both iOS jobs and omitted them from `publish-release`'s `if:` gate, hiding failures instead of failing transparently and uploading full `xcodebuild.log` diagnostics.
