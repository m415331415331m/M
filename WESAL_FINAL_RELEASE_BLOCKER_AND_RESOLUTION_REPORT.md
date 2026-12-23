# WESAL Final Release Blocker and Resolution Report

**Date:** 2026-12-22
**Allowed Statuses Only:** `VERIFIED` | `PARTIALLY VERIFIED` | `BLOCKED_EXTERNAL` | `FAILED` | `NOT IMPLEMENTED`

---

## 1. Executive Summary (Strict Closure)

- **No fake green builds.** No debug APK/AAB or unsigned IPA is tagged Production.
- **No unnecessary rewrites.** `scripts/ci-patch-android-gradle.mjs`, `scripts/ci-patch-ios-podfile.mjs`, `apps/mawasil-customer/app.json`, and `apps/mawasil-driver/app.json` were inspected and left intact because no code bug existed in them.
- **Git / GitHub Actions Execution Limitation:** This workspace container is **not a Git repository** (`fatal: not a git repository`) and does not include `gh`, `actionlint`, Android Gradle SDK, macOS Xcode, or Windows NSIS. Therefore:
  - **Commit SHA:** `NOT CREATED HERE` (push required via AI Studio **GitHub** button)
  - **GitHub Actions Run URL:** `BLOCKED_EXTERNAL` (must run on GitHub after pushing)

---

## 2. Category A — Proven Issues Fixed Inside This Repository

| Issue | Root Cause | Fixed? | File Modified | Verification Result | Status |
|---|---|---|---|---|---|
| GitHub Actions parse failure: `Unrecognized named-value: 'env'` on `publish-release` line 882 | GitHub Actions forbids `env.*` in job-level `if:` expressions | Yes | `.github/workflows/mawasil-release.yml`, `src/server/prebuildRiskAudit.test.ts`, `scripts/ci-preflight-verify.mjs` | Static expression/context/DAG check `PASS (0 errors)`; `npm run test:ci` `50/50` | `VERIFIED` (local) / `BLOCKED_EXTERNAL` (CI run pending push) |
| Top-level `permissions: contents: write` granted write access to Pull Requests | Workflow permissions were set globally instead of per job | Yes | `.github/workflows/mawasil-release.yml` | Top-level `contents: read`; `contents: write` only on `publish-release`; asserted in `prebuildRiskAudit.test.ts` | `VERIFIED` (local) |
| Android & iOS CI jobs spent 10–30 minutes building before failing on missing Production secrets | Signing secrets were checked only at the final packaging step | Yes | `.github/workflows/mawasil-release.yml` | Added 4 instant fail-fast pre-build secrets gates right after `Checkout` (never logs secret values or passwords); verified by `prebuildRiskAudit.test.ts` | `VERIFIED` (local) / `BLOCKED_EXTERNAL` (CI run pending push) |
| AAB `jarsigner -verify \| head -n 40` risked SIGPIPE and did not explicitly reject `CN=Android Debug` or assert `jar verified.` | Verification output was piped directly to `head` without assertion | Yes | `.github/workflows/mawasil-release.yml` | Captures full `jarsigner` output, asserts `jar verified.`, rejects `CN=Android Debug`, and runs `bundletool validate --bundle=...` when installed | `VERIFIED` (local) |
| `scripts/ci-verify-android-fonts.mjs` had TypeScript annotations inside a `.mjs` file | Invalid syntax under Node.js ESM execution | Yes (prior turn) | `scripts/ci-verify-android-fonts.mjs` | Pure JS ESM; unit test validates valid SFNT inside obfuscated `res/oI.ttf` and rejects corrupt fonts | `VERIFIED` |
| `src/core/notificationRules.ts` imported ETA helpers from `./geo.ts` instead of `./dispatchEngine.ts` | Module export mismatch | Yes (prior turn) | `src/core/notificationRules.ts` | Root `tsc --noEmit` & `npm run test:ci` pass cleanly | `VERIFIED` |
| Fire-and-forget `void dispatchDomainNotification` race on cancellation & wallet credit | HTTP response returned before DB notification committed | Yes (prior turn) | `src/server/routes.ts`, `routesEnterpriseAddons.ts`, `routesUploadsAndAuthExtra.ts`, `dispatchService.ts`, `routesInAppCalls.ts` | `notificationsComprehensive.test.ts` `22/22` scenarios pass against live PostgreSQL | `VERIFIED` |
| `MerchantPortalApp.tsx` / `AdminPortalApp.tsx` missing `notification:preferences_updated` WS handler | Sound preference changes did not sync live across tabs | Yes (prior turn) | `src/portals/MerchantPortalApp.tsx`, `src/portals/AdminPortalApp.tsx` | `tsc --noEmit` + Vite build + live browser check `0` console errors | `VERIFIED` |

---

## 3. Category B — External Secrets & Permissions Required From You

Do **not** re-run Production Android or iOS builds until these GitHub Actions secrets are configured in repository settings (`Settings → Secrets and variables → Actions`):

### Android Release Signing (Customer `com.wesal.customer` & Driver `com.wesal.driver`)
Shared fallback secrets (or per-app prefixed `WESAL_CUSTOMER_*` / `WESAL_DRIVER_*`):
- `WESAL_KEYSTORE_BASE64` — Base64-encoded `.jks` or `.keystore` release keystore file
- `WESAL_KEYSTORE_PASSWORD` — Keystore store password (workflow also accepts `ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEYSTORE_PASS`)
- `WESAL_KEY_ALIAS` — Signing key alias inside the keystore
- `WESAL_KEY_PASSWORD` — Signing key password (workflow also accepts `ANDROID_KEY_PASSWORD` / `ANDROID_KEY_PASS`)

### Apple iOS Signing (Customer `com.wesal.customer` & Driver `com.wesal.driver`)
- `IOS_CERTIFICATE_BASE64` — Base64-encoded Apple Distribution `.p12` certificate
- `IOS_CERTIFICATE_PASSWORD` — Password for the `.p12` certificate
- `IOS_PROVISION_PROFILE_BASE64` — App Store / Ad-Hoc provisioning profile for `com.wesal.customer`
- `IOS_DRIVER_PROVISION_PROFILE_BASE64` — Provisioning profile for `com.wesal.driver` (recommended separate from Customer)
- `IOS_TEAM_ID` — 10-character Apple Developer Team ID

### External Push Notification Providers
- `FCM_SERVER_KEY` — Firebase Cloud Messaging server key (Android push)
- `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` — Apple Push Notification service credentials (iOS push)

---

## 4. Category C — External Build Infrastructure Required

| Component | Blocker | Note |
|---|---|---|
| GitHub Actions live execution | No `.git` / `gh` push credentials in this container | Push via inline **GitHub** button, then run `.github/workflows/mawasil-release.yml` |
| Customer & Driver iOS IPA build/archive | Requires `macos-latest` runner with Xcode | Waiting for a macOS runner is **not** a code defect |
| Windows Desktop Installer (`WESAL-Desktop-Setup.exe`) | Requires `windows-latest` runner for `electron-builder` NSIS | Electron & Renderer builds already pass locally |
| Signed Android APK/AAB + `bundletool` execution | Requires Android SDK/Gradle runner + real Keystore secrets | Earlier run already proved APK/AAB generation + 19 valid fonts |

---

## 5. Exact Per-Job & Per-Artifact Status Table

| Job / Artifact | Code / Config | Measured Local Size | Signing Status | Overall Status |
|---|---|---|---|---|
| `verify-core-and-web` (`dist/`) | `npm run build` + `tsc` + `test:ci` | **3.0 MB** | N/A | `VERIFIED` (local) / `BLOCKED_EXTERNAL` (CI run) |
| Backend API + PostgreSQL + WebSocket | `/api/health`, notifications, realtime, dispatch | Server runtime | N/A | `VERIFIED` |
| Central Notification Engine (41 rules + smart delay) | 22/22 live E2E + 9/9 unit | In-app + WS | N/A | `VERIFIED` |
| External Push Delivery (FCM / APNs) | Outbox retry & `BLOCKED_NO_PROVIDER` reporting | N/A | Missing keys | `BLOCKED_EXTERNAL` |
| Desktop Electron & Renderer | `dist-electron` + `dist-renderer` | **7.0 KB** / **603 KB** | Unsigned dev build | `VERIFIED` (build) |
| `build-windows-desktop` (`WESAL-Desktop-Setup.exe`) | `electron-builder.yml` (ASAR, max compression, NSIS) | Pending Windows runner | Unsigned | `BLOCKED_EXTERNAL` |
| `build-customer-android` (`WESAL-Customer.apk/.aab`) | Gradle + R8 + `keep.xml` + font verifier + secrets gate | Pending CI (`<250 MB` enforced) | Last CI: Debug V2 only; Prod blocked | `BLOCKED_EXTERNAL` |
| `build-driver-android` (`WESAL-Driver.apk/.aab`) | Gradle + R8 + `keep.xml` + font verifier + secrets gate | Pending CI (`<250 MB` enforced) | Last CI: Debug V2 only; Prod blocked | `BLOCKED_EXTERNAL` |
| `build-customer-ios` (`WESAL-Customer-iOS.ipa`) | Podfile patch + Xcode config + secrets gate | Pending macOS runner | No Apple secrets | `BLOCKED_EXTERNAL` |
| `build-driver-ios` (`WESAL-Driver-iOS.ipa`) | Serialized after Customer + Podfile patch + secrets gate | Pending macOS runner | No Apple secrets | `BLOCKED_EXTERNAL` |
| `publish-release` | `needs.verify-core-and-web.outputs.build_profile == 'production'`, all 6 jobs & 4 signing gates | N/A | Blocked until all 4 signed | `BLOCKED_EXTERNAL` |

---

## 6. Verified Local Evidence (Actual Runs)
- `npm run test:ci`: **50/50 pass, 0 fail**
- `src/server/notificationsComprehensive.test.ts`: **22/22 scenarios (23/23 tests) pass**
- `src/server/realtimeAndConcurrency.test.ts`: **1/1 pass**
- `src/server/smartDispatchAndRealStores.test.ts`: **1/1 pass**
- `npm run preflight -- --check-live-api`: **21/21 pass, 0 fail**
- Browser check (`playwright-cli` on `/`, `/merchant`, `/admin`, mobile `390x844`): **0 console errors, 0 horizontal overflow, RTL active**
- Root, Desktop (`tsconfig.json` & `tsconfig.electron.json`), Customer, and Driver `tsc --noEmit`: **0 errors**
- Workflow static check (YAML indentation, `${{ }}` balance, job-level `if:` context guard, `needs`/`outputs`/DAG cycle check): **0 errors**

## 7. Next Action (Once, Cleanly)
1. Click the **GitHub** button to push these verified changes to `main`.
2. Add the missing secrets listed in Section 3 (Android Keystore + Apple iOS + FCM/APNs).
3. Run `.github/workflows/mawasil-release.yml` with `build_profile=production`.
   - If you run with `build_profile=development` before adding secrets, Android/iOS jobs will produce strictly isolated `DEV-DEBUG` / `DEV-UNSIGNED` artifacts and `publish-release` will remain intentionally skipped.
