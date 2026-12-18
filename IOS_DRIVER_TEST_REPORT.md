# iOS Driver Test Report

- **Package**: `com.wesal.driver` (iOS, `apps/mawasil-driver/`)
- **CI Release Build (`v2.4.0-13`, Run `#13`)**: **FAIL / BLOCKED**
  - `Build WESAL-Driver-iOS.ipa` failed at **step 8** (`Build & Package WESAL-Driver-iOS.ipa`) on GitHub macOS runner (`continue-on-error: true`).
  - `WESAL-Driver-iOS.ipa` is **NOT** present in Release `v2.4.0-13`.
  - Raw GitHub Actions log ZIP returned HTTP `403` without repo admin token.
- **Shared Code Fixes Applied**:
  - Fixed customer dropoff longitude check in `DriverWorkspace.tsx:743`.
  - Upgraded side drawer with full tabs (`radar`, `tasks`, `earnings`, `account`), RTL/LTR orientation, and active state highlight.
  - Hardened backend `POST /api/driver/documents` URL validation and `X-Idempotency-Key` header handling.
- **Next Step Required**: Repo admin must inspect Run `#13` step 8 macOS failure log and configure Apple signing/provisioning profile for IPA export.
