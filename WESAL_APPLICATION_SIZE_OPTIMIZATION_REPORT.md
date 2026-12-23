# WESAL Application Size Optimization Report

## Measured Artifact Sizes (Actual Current Disk Output)
| Artifact / Bundle | Measured Size | Budget | Status |
|---|---|---|---|
| Web Production (`dist/`) | **3.0 MB** | < 250 MB | `PASS` |
| Desktop Electron Main (`dist-electron/`) | **7.0 KB** | < 250 MB | `PASS` |
| Desktop Renderer (`dist-renderer/`) | **603 KB** | < 250 MB | `PASS` |
| Customer / Driver Android APK & AAB | Built in CI | < 250 MB (`262144000` bytes) | `CI-ENFORCED` |
| Customer / Driver iOS IPA | Built in CI | < 250 MB (`262144000` bytes) | `CI-ENFORCED` |

## Key Optimizations Applied
1. **Native Oxc Minification** (`minify: 'oxc'`) on both root Web (`vite.config.ts`) and Desktop renderer (`renderer/vite.config.mts`).
2. **Code Splitting:** Vendor chunks (`vendor-react`, `vendor-firebase`, `vendor-map`, `vendor-icons`) and lazy portal chunks (`AdminPortalApp`, `MerchantPortalApp`, `CorporateWebsiteApp`, `SystemAdminApp`).
3. **Android Shrinking:** `android.enableR8.fullMode=true`, `android.enableShrinkResourcesInReleaseBuilds=true`, `resourceConfigurations += ["ar", "en"]`, `debugSymbolLevel = "NONE"`, with `res/raw/keep.xml` protecting vector icon fonts.
4. **iOS Stripping:** `DEAD_CODE_STRIPPING`, `ENABLE_BITCODE=NO`, Hermes JS engine.
5. **Desktop Compression:** `asar: true` + `compression: maximum` in `electron-builder.yml`.
6. **Stale Build Cleanup:** Removed stale mobile export dirs (`dist-web`, `dist-native`, `dist-ci`) from both mobile apps.
