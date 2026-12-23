# WESAL Driver iOS Signing Report

## Verdict
- **Pipeline & Podfile Patching:** `READY`
- **App Store / TestFlight Signing:** `BLOCKED` (Missing Apple signing secrets & macOS Xcode runner)

## Controls Enforced
1. `build-driver-ios` is now **serialized** via `needs: [verify-core-and-web, build-customer-ios]` to avoid concurrent macOS runner contention/cancellation.
2. `scripts/ci-patch-ios-podfile.mjs` applies `FMT_USE_CONSTEVAL=0` after `react_native_post_install`, plus release dead-code stripping and sandbox fixes.
3. Unsigned driver diagnostics are isolated as `DEV-UNSIGNED` under `WESAL-Driver-iOS-DEV-Diagnostics`.
4. `publish-release` strictly requires `needs.build-driver-ios.result == 'success'` and `signing_verified == 'true'`.
5. `tsc -p apps/mawasil-driver/tsconfig.json --noEmit`: **PASS (0 errors)**.

## Required Action to Unblock Store Release
Configure Driver-specific Apple provisioning profile and certificate secrets and execute on GitHub macOS runner with `build_profile=production`.
