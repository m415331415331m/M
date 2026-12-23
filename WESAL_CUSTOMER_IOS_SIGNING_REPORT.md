# WESAL Customer iOS Signing Report

## Verdict
- **Pipeline & Podfile Patching:** `READY`
- **App Store / TestFlight Signing:** `BLOCKED` (Missing Apple signing secrets & macOS Xcode runner)

## Controls Enforced
1. `scripts/ci-patch-ios-podfile.mjs` runs `apply_wesal_ios_settings` strictly **after** `react_native_post_install(...)` to apply `FMT_USE_CONSTEVAL=0`, `DEAD_CODE_STRIPPING`, `ENABLE_BITCODE=NO`, and `ENABLE_USER_SCRIPT_SANDBOXING=NO`.
2. In `.github/workflows/mawasil-release.yml`, unsigned IPAs produced without Apple certificates are strictly labelled `DEV-UNSIGNED` and isolated in `WESAL-Customer-iOS-DEV-Diagnostics`.
3. `publish-release` rejects any release unless `needs.build-customer-ios.result == 'success'` and `signing_verified == 'true'`.
4. `tsc -p apps/mawasil-customer/tsconfig.json --noEmit`: **PASS (0 errors)**.

## Required Action to Unblock Store Release
Provide Apple Developer signing secrets (`APPLE_CERT_P12_BASE64`, `APPLE_CERT_PASSWORD`, `APPLE_PROVISIONING_PROFILE_BASE64`, `APPLE_TEAM_ID`) and run `build-customer-ios` on GitHub macOS runner with `build_profile=production`.
