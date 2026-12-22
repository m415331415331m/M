# WESAL | وِصَال — CI/CD Hardening Report

- **Target Workflow:** `.github/workflows/mawasil-release.yml` (`WESAL (وِصَال) — Stable Release Build`)
- **Supporting Scripts:** `scripts/ci-preflight-verify.mjs`, `scripts/ci-patch-android-gradle.mjs`, `scripts/ci-patch-ios-podfile.mjs`
- **Status:** `VERIFIED` (workflow syntax, preflight, and offline audit tests passed; full GitHub runner execution awaits sync/push to `m415331415331m/M`).

---

## 1. Workflow Hardening Changes Implemented

1. **Eliminated Silent Failure Masking:**
   - Removed `continue-on-error: true` from both `build-customer-ios` and `build-driver-ios`.
   - Updated `publish-release` `if:` expression so release publication is **strictly gated** on all 6 upstream jobs (`verify-core-and-web`, `build-customer-android`, `build-customer-ios`, `build-driver-android`, `build-driver-ios`, `build-windows-desktop`) reporting `result == 'success'`.
   - Removed `|| true` artifact-copy bypasses for iOS `.ipa` files inside `publish-release`.
2. **Android Step 11 Integrity & Diagnostic Overhaul (Customer & Driver):**
   - Added `set -euo pipefail`, `Detected APK`/`Detected AAB` logging, explicit `test -x "$BUILD_TOOLS/apksigner"`, and explicit logging when falling back to Gradle debug-signing (when release keystore secrets are absent).
   - Fixed `unzip -l WESAL-*.apk | grep -iE "\.ttf$" | head -n 30 || true` so listing never aborts on pipefail, and replaced shallow string-grep with verified byte-size (`> 10000` bytes) inspection for `ionicons.*\.ttf$` inside **both** `WESAL-*.apk` AND `WESAL-*.aab`.
   - Retained `actions/cache@v4` on `~/.gradle/caches` and `~/.gradle/wrapper`, bounded HTTP 429 retries (`1..4`) with exponential backoff + jitter, `max-workers=2`, and `npm install` retry loops (`1..3`).
3. **iOS Failure Diagnostics & Signing Honesty:**
   - Forced `EX_DEV_CLIENT_NETWORK_INSPECTOR='false'` across prebuild, `pod install`, and `xcodebuild`.
   - Added `-DFMT_USE_CONSTEVAL=0` directly into unsigned `xcodebuild` command flags in addition to the `Podfile` `post_install` patch.
   - Added failure diagnostic artifact uploads (`WESAL-Customer-iOS-Failure-Log` and `WESAL-Driver-iOS-Failure-Log` with `if: failure()`) capturing the full `xcodebuild.log` so future failures are never obscured by GitHub REST 403 log restrictions.
   - Explicitly logged `IOS_SIGNING_MODE=SIGNED_DISTRIBUTION` vs `UNSIGNED_DEVELOPMENT_ARCHIVE IPA`.
4. **Desktop Clean-Build Guarantee:**
   - Fixed `apps/mawasil-desktop/renderer/vite.config.mts` to use Vite 8 native Oxc (`minify: 'oxc'`), eliminating the missing `esbuild` crash on `windows-latest`.
5. **Size Budget Gate (`< 250 MB` = `262,144,000` bytes):**
   - Enforced at repository level, per-platform job level, and `publish-release` assembly level alongside full `sha256sum` verification (`SHA256SUMS.txt`).
