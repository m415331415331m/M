# WESAL Final Release Readiness Report

## Honest 12-Item Readiness Matrix (2026-12-22)

| # | Area | Status | Evidence / Blocker |
|---|---|---|---|
| 1 | Web Production Build (`dist/`) | `READY` | Built cleanly in 1.19s — **3.0 MB** (Vite 8.4.2 + Oxc) |
| 2 | Backend API + PostgreSQL + WebSocket | `READY` | `/api/health` HTTP 200 DB connected on localhost & shared URL |
| 3 | Central Notification Engine (41 Rules) | `READY` | `22/22` live E2E scenarios PASS; `await` persistence; cross-role auth |
| 4 | Smart GPS-Aware Delay Sweep | `READY` | 60s active timer; 9/9 unit tests + live Scenario 18 PASS |
| 5 | All-Portal Notification UI & Sync | `READY` | Web, Desktop & Mobile synced via WS; `0` console errors; RTL/mobile checked |
| 6 | Desktop Renderer & Electron TypeScript | `READY` | `dist-electron` 7.0 KB, `dist-renderer` 603 KB; `tsc` 0 errors |
| 7 | Windows Desktop Installer (`.exe`) | `BLOCKED` | Requires GitHub Windows CI runner (`electron-builder` NSIS) |
| 8 | Android Font & Resource Pipeline | `READY` | Pure JS `ci-verify-android-fonts.mjs` + `keep.xml` + installed fonts verified |
| 9 | Customer & Driver Android Store Release | `BLOCKED` | Missing `ANDROID_KEYSTORE_*` secrets (DEV builds isolated as `DEV-DEBUG`) |
| 10 | Customer & Driver iOS Store Release | `BLOCKED` | Missing Apple P12/provisioning secrets & macOS Xcode runner (`DEV-UNSIGNED`) |
| 11 | External Push Delivery (FCM / APNs) | `BLOCKED` | Missing `FCM_SERVER_KEY` & `APNS_*` secrets (outbox reports `BLOCKED_NO_PROVIDER`) |
| 12 | Automated Tests & Preflight Gates | `READY` | `npm run test:ci` 49/49, Notifications 22/22, Realtime 1/1, Dispatch 1/1, Preflight 21/21 |

## Verified Live Browser Checks (`playwright-cli` Chromium)
- `/` (Desktop RTL): `dir="rtl"`, `lang="ar"`, `overflowX=false`, `0` console errors.
- `/merchant`: `dir="rtl"`, `overflowX=false`, `0` console errors.
- `/admin`: `dir="rtl"`, `overflowX=false`, `0` console errors.
- `/` (Mobile `390x844`): `scrollW=390`, `overflowX=false`, `0` console errors.

## Exact Remaining External Secrets Required for Full Store Launch
1. **Android Play Store:** `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
2. **Apple App Store / TestFlight:** `APPLE_CERT_P12_BASE64`, `APPLE_CERT_PASSWORD`, `APPLE_PROVISIONING_PROFILE_BASE64`, `APPLE_TEAM_ID`.
3. **External Push Notifications:** `FCM_SERVER_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`.
4. **CI Execution:** Push changes to GitHub (`m415331415331m/M`) and trigger `.github/workflows/mawasil-release.yml` with `build_profile=production` once secrets are configured.
