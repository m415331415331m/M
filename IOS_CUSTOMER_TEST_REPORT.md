# iOS Customer Test Report

- **Package**: `com.wesal.customer` (iOS, `apps/mawasil-customer/`)
- **CI Release Build (`v2.4.0-13`, Run `#13`)**: **FAIL / BLOCKED**
  - `Build WESAL-Customer-iOS.ipa` failed at **step 8** (`Build & Package WESAL-Customer-iOS.ipa`) on GitHub macOS runner (`continue-on-error: true`).
  - `WESAL-Customer-iOS.ipa` is **NOT** present in Release `v2.4.0-13`.
  - Raw GitHub Actions log ZIP returned HTTP `403` without repo admin token.
- **Shared Code Fixes Applied**:
  - `X-Idempotency-Key` backend CORS/order dedup aligned and verified live.
  - Side drawer RTL/LTR opening direction, full 4-tab navigation, and active highlighting improved in `CustomerWorkspace.tsx`.
- **Next Step Required**: Repo admin must pull Run `#13` step 8 macOS failure log and verify Apple signing/provisioning configuration (or Xcode archive settings).
