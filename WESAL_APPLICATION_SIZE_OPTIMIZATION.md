# WESAL | وِصَال — Application Size Optimization & <250 MB Budget Report

- **Global Budget Ceiling:** Every packaged binary & repository source tree MUST remain strictly below `250 MB` (`262,144,000 bytes`).
- **Functional Preservation Guarantee:** Zero features removed, zero UI vector icon fonts deleted, zero images stripped below crisp quality.

---

## 1. Exact Measured Sizes (Post-Optimization)

| Artifact / Asset Group | Measurement Basis | Exact Measured Size | vs. 250 MB Cap | Optimization Controls Active |
|---|---|---|---|---|
| **Repository Source Tree** (excl. `.git` & `node_modules`) | `du -sb` in workspace | **`76,415,717 bytes` (`72.88 MB`)** | `29.1%` of cap | `.gitignore` excludes caches/builds/APKs/IPAs; no committed bloat |
| **`WESAL-Web-Production.tar.gz`** | Built & packaged via exact CI tar script | **`3,670,083 bytes` (`3.50 MB`)** | `1.4%` of cap | Vite 8 Oxc minification, zero source maps, Rolldown vendor/portal splitting (`index-Dvm8PMdF.css` `102.43 kB`, `vendor-react` `406.97 kB`, portal lazy chunks `40–115 kB`) |
| **Desktop Renderer + Electron Compiled Output** | Clean Vite 8 + `tsc` build | **`~610 kB` (`dist-renderer` + `dist-electron`)** | *(packaged inside Electron ASAR + NSIS)* | Native Oxc minification, zero sourcemaps, vendor chunking (`167 kB` app + `404 kB` react + `31 kB` icons), `electron-builder` `compression: maximum`, `asar: true`, `electronLanguages: [ar, en-US]`, `"!**/*.ts"`, `"!node_modules/**/@types/**"`, x64-only NSIS |
| **Customer Mobile Metro Export (Android / iOS)** | Clean sequential `expo export` (`dist-ci`) | **`6,327,462 B` Android / `6,322,734 B` iOS (`6.03 MB`)** | `2.4%` of cap (JS+Assets) | Hermes bytecode on native release; 5 optimized `.jpg` UI cards (`643.4 kB` total); 19 `.ttf` vector icon fonts intact (`3.88 MB`) |
| **Driver Mobile Metro Export (Android / iOS)** | Clean sequential `expo export` (`dist-ci`) | **`5,799,778 B` Android / `5,795,043 B` iOS (`5.53 MB`)** | `2.2%` of cap (JS+Assets) | Hermes bytecode on native release; single lean hero `courier-cockpit.jpg` (`124 kB`); 19 `.ttf` vector icon fonts intact |
| **Android Native Release Optimization (CI Runner)** | Configured in `scripts/ci-patch-android-gradle.mjs` | `BLOCKED` locally (`apk`/`aab` compiled on CI `ubuntu-latest`) | Target `< 50–80 MB` typical for RN Hermes ARM-only | `reactNativeArchitectures=armeabi-v7a,arm64-v8a` (~40% smaller vs fat x86/x86_64 APK), `enableProguardInReleaseBuilds=true`, `enableShrinkResourcesInReleaseBuilds=true` + `res/raw/keep.xml`, `enableR8.fullMode=true`, `enablePngCrunchInReleaseBuilds=true`, `resourceConfigurations += ["ar", "en"]`, `debugSymbolLevel = "NONE"`, stripped `META-INF` & `DebugProbesKt.bin` |
| **iOS Native Release Optimization (CI Runner)** | Configured in `scripts/ci-patch-ios-podfile.mjs` | `BLOCKED` locally (`ipa` compiled on CI `macos-latest`) | Target `< 40–70 MB` typical | `ENABLE_BITCODE = "NO"`, `DEAD_CODE_STRIPPING = "YES"`, `STRIP_INSTALLED_PRODUCT = "YES"`, `SWIFT_OPTIMIZATION_LEVEL = "-Osize"`, `GCC_OPTIMIZATION_LEVEL = "s"`, `DEBUG_INFORMATION_FORMAT = "dwarf"`, `EX_DEV_CLIENT_NETWORK_INSPECTOR = "false"` |
