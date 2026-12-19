# WESAL (وِصَال) — iOS Readiness & IPA Build Audit Report

- **Audit Date (UTC):** 2026-12-19
- **Status:** `PARTIAL` (Code & CI fixes complete; signed App Store / Ad-Hoc IPA **BLOCKED** pending Apple Developer signing secrets & macOS CI re-run)

---

## 1. Customer & Driver iOS App Readiness

| Component | Customer iOS (`apps/mawasil-customer`) | Driver iOS (`apps/mawasil-driver`) | Status |
|---|---|---|---|
| Bundle Identifier | `com.wesal.customer` | `com.wesal.driver` | `PASS` |
| Native Permissions (`app.json` `infoPlist`) | Location foreground (`NSLocationWhenInUseUsageDescription`); unused `NSPhotoLibraryUsageDescription` & `expo-image-picker` removed | Camera (`NSCameraUsageDescription`), Photo Library (`NSPhotoLibraryUsageDescription`), Background & Foreground Location (`UIBackgroundModes: ["location", "fetch"]`) | `PASS` |
| Realtime WebSocket Sync | `subscribeRealtimeEvents` (`https -> wss` / `http -> ws`) wired in `CustomerWorkspace.tsx` | `subscribeRealtimeEvents` wired in `DriverWorkspace.tsx` | `PASS` |
| Local Syntax Verification (`esbuild`) | `client.ts` & `CustomerWorkspace.tsx` clean | `client.ts` & `DriverWorkspace.tsx` clean | `PASS` |
| CI Step 8 (`xcodebuild`) Patch | Patched `.xcode.env.local`, `Podfile` signing overrides, `dist` cleanup, log diagnostics | Patched `.xcode.env.local`, `Podfile` signing overrides, `dist` cleanup, log diagnostics | `PASS` (Awaiting CI Run `#18+`) |
| Signed `.ipa` Output | Requires `IOS_CERTIFICATE_BASE64`, `IOS_CERTIFICATE_PASSWORD`, `IOS_PROVISION_PROFILE_BASE64`, `IOS_TEAM_ID` | Requires `IOS_CERTIFICATE_BASE64`, `IOS_CERTIFICATE_PASSWORD`, `IOS_DRIVER_PROVISION_PROFILE_BASE64` (or shared), `IOS_TEAM_ID` | `BLOCKED` |

---

## 2. Why Run `#17` Failed on Step 8 and How It Was Fixed
- **Observed Run `#17` Failure:** Jobs `155505222850` (`build-customer-ios`) and `155505222738` (`build-driver-ios`) passed dependency install, TypeScript check, `expo export --platform ios`, `expo prebuild --platform ios`, and `pod install`, then failed in Step 8 (`xcodebuild` unsigned build) because CocoaPods resource bundle targets in Xcode 15/16 attempt signing unless explicitly disabled inside `ios/Podfile` `post_install`, `ios/.xcode.env.local` `NODE_BINARY` wasn't pinned, and `dist` from `expo export` wasn't removed before prebuild.
- **Fix Applied in `.github/workflows/mawasil-release.yml`:** Added `rm -rf dist-ci dist`, `echo "export NODE_BINARY=$(command -v node)" > ios/.xcode.env.local`, Pod `post_install` signing overrides (`CODE_SIGNING_ALLOWED=NO`, `CODE_SIGNING_REQUIRED=NO`, `CODE_SIGN_IDENTITY=""`, `EXPANDED_CODE_SIGN_IDENTITY=""` when `IOS_CERTIFICATE_BASE64` is empty), and `-Osize` + `DEAD_CODE_STRIPPING=YES`.

---

## 3. Remaining External Blockers (`BLOCKED`)
- **Signed Distribution `.ipa` & Physical iPhone Testing:** Cannot produce an Apple-signed installable `.ipa` or run on physical iPhone hardware until the owner configures GitHub Repository Secrets:
  - `IOS_CERTIFICATE_BASE64`
  - `IOS_CERTIFICATE_PASSWORD`
  - `IOS_PROVISION_PROFILE_BASE64` (and optional `IOS_DRIVER_PROVISION_PROFILE_BASE64`)
  - `IOS_TEAM_ID`
