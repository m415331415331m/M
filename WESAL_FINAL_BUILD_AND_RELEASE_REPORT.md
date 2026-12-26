# WESAL (وِصَال) — Final Build, Staging E2E Acceptance & Release Verification Report

**Updated:** 2026-12-26 (Staging E2E & CI Verification Pass)  
**Target Repository:** `https://github.com/m415331415331m/M`  
**Latest Remote Commit SHA on `main`:** `631652ada63f7a789ca5cb0f0b5b0626ebeafbf8` (`feat(client): scope API cache by user ID and improve session handling`)  
**Workspace Pending Sync Fixes:**
1. `/src/portals/CustomerWebsiteApp.tsx`: Updated `/login` view and Auth Modal email/phone `<input>` to accept both Email and normalized Phone numbers (`type={mode === 'register' ? 'email' : 'text'}`), matching backend `/api/auth/login` support.
2. `/apps/mawasil-driver/App.tsx`: Moved `loadDriverProfile` `useCallback` above lines 50–62 to resolve `TS2448`/`TS2454` (`Block-scoped variable 'loadDriverProfile' used before its declaration`) caught by GitHub Actions Run #51; re-verified `npx tsc --noEmit` (0 errors) and `npx expo export --platform android` (`683` modules, `2.49 MB` `.hbc`).

---

## 1. Shared Staging Interactive 4-Browser Acceptance Tests (Passed LIVE)

Executed against shared Staging server (`http://127.0.0.1:3000` + live PostgreSQL) using **4 simultaneous isolated Chromium contexts**:
- `cust_a` Desktop (`1440x900`) — Customer Email login, `/stores`, Cart, `/checkout`, `/orders`
- `cust_b` Mobile (`390x844`) — Customer Phone login (`779540491`), `/account`, `/orders`
- `merchant` Desktop (`1440x900`) — Store registration, Product creation, Order management, Payout request
- `admin` Desktop (`1440x900`) — Merchant & Driver approvals, Live GPS Operations Map, Financial Settlement payout

| Acceptance Stage | Verification Result | Key Proof |
| :--- | :--- | :--- |
| `[STAGING_1_UNIFIED_CROSS_BROWSER_ACCOUNT_OK]` | **PASSED** | Desktop (`cust_a`, Email) and Mobile (`cust_b`, local Phone `779540491`) both rendered identical profile & email on `/account`. |
| `[STAGING_2_MERCHANT_UI_PRODUCT_AND_GATING_OK]` | **PASSED** | Merchant registered store via `/merchant` UI and created product; confirmed store stayed hidden from `/stores` before Admin approval. |
| `[STAGING_3_ADMIN_APPROVAL_AND_LIVE_GPS_MAP_OK]` | **PASSED** | Admin approved Merchant & Driver in `/admin` UI; Driver went online via `/api/driver/availability` & `/api/driver/location` (`15.36950, 44.19120`); Leaflet Live Ops Map (`غرفة العمليات المباشرة`) rendered driver GPS marker & coordinates live. |
| `[STAGING_4_FULL_ORDER_LIFECYCLE_AND_SETTLEMENT_OK]` | **PASSED** | Newly approved store appeared immediately in `/stores` without reinstall; Customer Desktop placed order `MW-2026-384480`; Customer Mobile viewed identical order on `/orders`; Merchant Accepted → Preparing → Ready & Dispatch; Driver accepted offer and progressed `ARRIVED_AT_STORE` → `PICKED_UP` → `ON_THE_WAY` → `ARRIVED_AT_CUSTOMER` → `DELIVERED`; both Desktop & Mobile Customer UI showed `تم التوصيل`; Merchant requested payout; Admin approved settlement to `PAID`. |
| `[ZERO_BROWSER_CONSOLE_OR_5XX_ERRORS]` | **PASSED** | 0 uncaught JS errors, 0 browser console errors, 0 HTTP 5xx responses across all 4 contexts. |
| `[BASELINE_DB_INTACT]` | **PASSED** | Synthetic test rows removed deterministically in `finally`; DB baseline exact match (`users: 12, stores: 2, products: 7, orders: 2, settlements: 1`). |

---

## 2. CI/CD Build Status, Downloads & Honest Toolchain Status

### A. Automated Verification (Local Container)
- `compile_applet` (`vite build`): **PASSED**
- `lint_applet` (`tsc --noEmit`): **PASSED**
- `npm run test:ci` (`src/core/*.test.ts` + server compression/releases/prebuild tests): **83/83 PASSED**
- `npm run preflight` (`scripts/ci-preflight-verify.mjs`): **17/17 PASSED**

### B. GitHub Actions Run `#51` (`51992122091` on commit `631652ada6`)
- `Verify Code, Size Budget (<250MB), Tests & Package WESAL-Web-Production`: **success** — Artifact `17929076518` (`8,065,880` bytes)
- `Build WESAL-Customer APK & AAB (Android + R8)`: **success** — Artifact `WESAL-Customer-Android-DEV-DEBUG` (`17929206860`, `35,433,927` bytes)
- `Build WESAL-Desktop-Setup.exe (Windows)`: **success** — Artifact `17929391042` (`79,410,839` bytes)
- `Build WESAL-Customer-iOS.ipa (Apple iOS)`: **success** (development unsigned archive diagnostics `17928274812`, `11,941,355` bytes)
- `Build WESAL-Driver APK & AAB (Android + R8)`: **failure** (`App.tsx(62,7)` `TS2448` — fixed locally in `/apps/mawasil-driver/App.tsx`, awaiting GitHub push & workflow re-run)
- `Build WESAL-Driver-iOS.ipa (Apple iOS)`: **queued** on macOS runner at verification time

### C. Latest Published Public Release Downloads (`v2.4.0-17`)
Release Page: `https://github.com/m415331415331m/M/releases/tag/v2.4.0-17`
- `WESAL-Customer.apk` (30,201,048 bytes) & `WESAL-Customer.aab` (23,489,051 bytes)
- `WESAL-Driver.apk` (29,465,328 bytes) & `WESAL-Driver.aab` (22,784,128 bytes)
- `WESAL-Desktop-Setup.exe` (80,771,689 bytes)
- `WESAL-Web-Production.tar.gz` (2,846,816 bytes) & `SHA256SUMS.txt`

### D. Items Blocked Externally (`BLOCKED_EXTERNAL`)
1. **Local Native Mobile/Desktop Binary Compilation & Real Device ADB Install**: Container runs Linux with Node/Git only (no Java/Gradle/ADB/Xcode/NSIS).
2. **Signed Production iOS `.ipa` Release Publishing**: Requires adding Apple signing secrets in GitHub Repository Settings → Secrets and variables → Actions (`IOS_CERTIFICATE_BASE64`, `IOS_CERTIFICATE_PASSWORD`, `IOS_PROVISION_PROFILE_BASE64`, `IOS_DRIVER_PROVISION_PROFILE_BASE64`, `IOS_TEAM_ID`), plus Android Release keystores (`WESAL_CUSTOMER_KEYSTORE_BASE64`, `WESAL_DRIVER_KEYSTORE_BASE64`, keystore passwords/aliases) if publishing production-signed Android builds via `mawasil-release.yml` `production` profile.
