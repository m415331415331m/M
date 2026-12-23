# WESAL Android Release Signing Report

## Verdict
- **Pipeline Hardening:** `READY`
- **Play Store / Production Signing:** `BLOCKED` (Missing GitHub Actions release keystore secrets)

## Evidence & Controls Enforced
In `.github/workflows/mawasil-release.yml`:
1. Added explicit `build_profile` input (`production` | `development`) exposed via `WESAL_BUILD_PROFILE`.
2. In `production` mode, both Customer and Driver Android jobs require real release keystore secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).
3. Every APK is verified via `apksigner verify` and explicitly **rejects** `CN=Android Debug` certificates in production mode.
4. Every AAB is verified via `jarsigner -verify`.
5. When keystore secrets are absent in `development` builds, artifacts are strictly isolated and named `DEV-DEBUG` so debug builds can never be mistaken for store-ready releases.
6. `publish-release` gates on `signing_verified == 'true'` and `needs.build-customer-android.result == 'success'` and `needs.build-driver-android.result == 'success'`.

## Required Action to Unblock Store Release
Configure the following GitHub repository secrets and re-run the workflow with `build_profile=production`:
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`
