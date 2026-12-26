# WESAL Real-World Acceptance Report

## 1. Automated CI, Preflight & Core Unit Tests (`VERIFIED_CROSS_PLATFORM`)
- `npm run test:ci`: **PASSED** (integrated server/concurrency/dispatch/security suites).
- `src/core/runtimeEnv.test.ts` + `src/core/uploadAccess.test.ts`: **PASSED** (6/6 tests).
- `npm run preflight`: **PASSED** (17 checks passed, 0 failures, 0 warnings).

## 2. Live Browser Real-World UI Verification (`playwright-cli` on `http://127.0.0.1:3000`) (`VERIFIED_CROSS_PLATFORM`)
- **Desktop Viewport (`1440x900`)**:
  - `/` (`dir="rtl"`, `overflowX: false`) — Hero banner, city/query search, promo codes (`WESAL15`, `YEMEN500`, `MAWASIL15`), approved stores grid rendered cleanly.
  - `/stores` (`dir="rtl"`, `overflowX: false`) — Real Dev stores (`هرفي`, `مطعم ريماس`), filters, ratings, delivery times, footer verified visually.
  - `/downloads` (`dir="rtl"`, `overflowX: false`) — Official GitHub release `v2.4.0-17` metadata, `SHA256SUMS.txt` link, Android APK/AAB & Windows EXE artifact matrix rendered cleanly.
  - `/company` (`dir="rtl"`, `overflowX: false`) — Institutional architecture and partner CTA sections rendered cleanly.
  - `/merchant`, `/admin`, `/sysadmin` — Standalone isolated login portals verified visually in both Light & Dark modes (`#0D0F14` + `#D4AF37` obsidian/gold palette).
  - Language Toggle on `/sysadmin`: Interactive switch flipped `dir` cleanly from `"rtl"` to `"ltr"` (`lang="en"`).
- **Mobile Viewport (`390x844`)**:
  - `/` & `/stores` (`overflowX: false`) — Vertical responsive layout, clean spacing, readable cards, zero horizontal overflow.
- **Browser Runtime Health**: `0` console errors, `0` console warnings, HTTP `200` on session/catalog endpoints.

## 3. Items Not Directly Executable Inside Container (`BLOCKED_EXTERNAL`)
- Interactive touch testing on physical iOS/Android phones via Expo Go / compiled APK/IPA and native Windows Electron `.exe` window execution cannot run inside a headless Linux web sandbox and require external device/CI runners.
- Desktop and Mobile TypeScript codebases and shared API contracts are compiled and verified (`PARTIALLY_VERIFIED` at UI/contract level).
