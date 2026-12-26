# WESAL — Final Root-Cause Fix & End-to-End Acceptance Report

**Audit & Verification Date:** 2026-12-26  
**Scope:** End-to-end root-cause remediation and live verification across WESAL Web, API/Backend, PostgreSQL, WebSockets, Customer/Driver Mobile Codebases, Merchant/Admin Portals, and Desktop Console.

---

## 1. Executive Summary & Prior-Report Gap Analysis

Prior audit summaries (such as static `139/139` test counts) tested isolated helpers or single-session happy paths and missed four critical real-world root causes causing cross-platform data divergence, cross-account cache bleed, missing wallets, and stock race conditions:

1. **Environment & Database Split (`RC-1`)**: Web portals use relative `/api/*` paths hitting whichever host serves them (Development/Preview DB with stores `97` «هرفي», `102` «مطعم ريماس», user `30` with `600 YER`), whereas packaged Mobile APKs/IPAs (`app.json` + `PRODUCTION_API_URL`) and Electron `file://` Desktop builds default to `https://mawasil-ultimate-enterprise-ecosystem.ai.studio` (Production DB). Logging into Production vs Development with the same email hits two completely separate databases unless `EXPO_PUBLIC_API_URL` / `WESAL_API_URL` points to the same backend.
2. **Phone Normalization & Duplicate Accounts (`RC-2`)**: `users.phone` had no canonical formatting or uniqueness check on registration, OTP link, or profile updates, allowing legacy duplicates (e.g., users `996` and `1022` sharing `771540727`) and `.limit(1)` login selection ambiguity.
3. **Cross-Session Cache & State Leakage (`RC-3`)**: Mobile clients hydrated unscoped `AsyncStorage` caches before auth settled and left in-memory GET/SWR caches active across logout/register transitions; Web portals retained slices (`wallet`, `addresses`, `loyaltyPoints`, `notifications`, `tickets`, merchant/admin slices) after logout or `401`.
4. **Firebase Auth/Wallet Parity & Stock Atomicity (`RC-4`)**: Firebase token middleware previously failed when `email` was absent even if `uid` matched, new Firebase customers lacked initial `wallets` provisioning, `/api/public/quote` skipped store/stock checks, and checkout decremented stock non-atomically.

---

## 2. Root Causes Fixed (Code Changes Implemented)

| ID | Root Cause | Fix Implemented | Primary Files Modified |
|---|---|---|---|
| **RC-2A** | Inconsistent phone formats & duplicate phone signups | Added canonical Yemeni/E.164 normalization (`normalizeDigits`, `normalizePhone`, `extractPhoneDigitsVariants`) and `409 Conflict` duplicate guards on signup, profile update, and OTP verification. | `src/core/identity.ts`, `src/core/identity.test.ts`, `src/server/routes.ts`, `src/server/routesUploadsAndAuthExtra.ts` |
| **RC-2B** | Non-deterministic `.limit(1)` login on legacy duplicate phones | Replaced `.limit(1)` in `POST /api/auth/login` with multi-candidate verification (up to 10 active matches), verifying password before portal checks and returning `409` if multiple active accounts share both phone & password. | `src/server/routes.ts` |
| **RC-4A** | Firebase UID lookup & missing initial wallet | `resolveAuthUserFromToken` and `POST /api/auth/firebase` resolve by `users.uid` first, auto-provision both `customers` and `wallets` in a DB transaction, reject suspended accounts (`401`), and deduplicate phone numbers. | `src/middleware/auth.ts`, `src/server/routes.ts` |
| **RC-3A** | Web client cache & state bleed on logout / switch | `setInMemoryToken` clears `inFlightGets` and `clearSwrCache()`. Added `resetCustomerSessionState` / `resetMerchantSessionState` and state clearing on logout, unauthenticated `/auth/session`, `401/403`, and `session:revoked`; added live WS `user:updated` sync. | `src/core/networkResilience.ts`, `src/lib/apiClient.ts`, `src/portals/CustomerWebsiteApp.tsx`, `src/portals/MerchantPortalApp.tsx`, `src/portals/AdminPortalApp.tsx`, `src/portals/SystemAdminApp.tsx` |
| **RC-3B** | Mobile `AsyncStorage` & SWR cache bleed across sessions | Scoped mobile private GET caches (`u:${activeCacheUserId}:...`), refused private cache hydration when `!activeCacheUserId`, awaited `invalidateApiCache()` on login/register/logout, validated `cachedDriver.userId === cachedUser.id`, and forced refresh after mutations. | `apps/mawasil-customer/src/api/client.ts`, `apps/mawasil-customer/App.tsx`, `apps/mawasil-customer/src/screens/AuthGate.tsx`, `apps/mawasil-customer/src/screens/CustomerWorkspace.tsx`, `apps/mawasil-driver/src/api/client.ts`, `apps/mawasil-driver/App.tsx`, `apps/mawasil-driver/src/screens/AuthGate.tsx`, `apps/mawasil-driver/src/screens/DriverWorkspace.tsx` |
| **RC-4B** | Quote availability gaps & concurrent overselling race | Added `verificationStatus === 'APPROVED'`, store open/closure, and stock availability guards in `POST /api/public/quote`. Replaced blind stock decrement with atomic conditional SQL update (`stock_qty >= qty AND is_available = true`) inside `db.transaction` and synced stock state in cart/storefront UIs. | `src/server/routes.ts`, `src/portals/CustomerWebsiteApp.tsx`, `apps/mawasil-customer/src/screens/CustomerWorkspace.tsx` |

---

## 3. Environment Audit: Production vs Development

| Surface | Default Base URL | Target Database | Notes |
|---|---|---|---|
| **Web Customer / Merchant / Admin / SysAdmin** | Relative `/api/*` (`http://localhost:3000` in dev) | Active server PostgreSQL DB (Dev DB in preview) | Identical data across all browser portals on same origin. |
| **Mobile Customer & Driver (Dev / Expo Local)** | `EXPO_PUBLIC_API_URL` if set, else `PRODUCTION_API_URL` | Production unless overridden | Must set `EXPO_PUBLIC_API_URL` to match Dev server when testing against Dev DB. |
| **Mobile APK / AAB / IPA Builds (`.github/workflows/mawasil-release.yml`)** | `https://mawasil-ultimate-enterprise-ecosystem.ai.studio` (or `vars/secrets.WESAL_API_URL`) | Production Cloud Run DB | Separate DB from AI Studio Dev PostgreSQL; store IDs & accounts differ by environment. |
| **Desktop Console (`apps/mawasil-desktop`)** | `http://localhost:3000` in browser localhost; `https://mawasil-ultimate-enterprise-ecosystem.ai.studio` in packaged `file://` Electron | Matches active `serverUrl` | Configurable via `window.wesalDesktop.getConfig()` (`serverUrl`). |

---

## 4. Verification Evidence Executed After Fixes

### 4.1 Automated Build, Typecheck, Unit & Preflight Gates
- `npm test && npm run test:ci`: **77 / 77 tests passed, 0 failed** (including new `src/core/identity.test.ts` suite for Arabic-Indic digits, Yemeni normalization, and variant matching).
- `npm run preflight` (`scripts/ci-preflight-verify.mjs`): **17 / 17 checks passed, 0 failed, 0 warnings**.
- `npm run lint` (`tsc --noEmit`): **Exited 0 (0 TypeScript errors)**.
- `npm run build` (`compile_applet`): **Succeeded cleanly**.
- `npx tsc --noEmit -p apps/mawasil-desktop/tsconfig.json`: **Exited 0** (`tsconfig.electron.json` blocked only because Electron devDependencies are not installed in the container).

### 4.2 Live End-to-End API, WebSocket & PostgreSQL Test Results (Executed Against Restarted `http://localhost:3000`)
All temporary test records were cleaned up post-run; protected Dev DB records (`users [1, 30, 996, 1022]`, `stores [97, 102]`, `orders [325, 326]`) were verified untouched before and after execution:
1. **Identity & Cross-Platform Auth**: Registered customer using `077XXXXXXXX` -> normalized to `+9677XXXXXXXX`; duplicate registrations using canonical and Arabic-Indic (`٠٧٧...`) numbers rejected (`409`); profile phone collision rejected (`409`); Web, Android UA (`CUSTOMER_APP`), and iOS UA (`CUSTOMER_APP`) logins returned identical `user.id` and `wallet.balance`; legacy duplicate phone (`771540727`) with invalid password returned `401`; `PATCH /api/auth/profile` emitted real-time WS `user:updated`.
2. **Merchant Onboarding -> KYC -> Approval -> Atomic Stock Race**: Uploaded real PNG (`/api/uploads`), created `PENDING` store & attached `CR_CERTIFICATE` (`/api/merchant/documents`); confirmed unapproved store excluded from `/api/public/stores`; admin approved (`/api/admin/merchants/:id/verify`) -> WS received `catalog:updated` and store appeared immediately in `/api/public/stores`; disabled product rejected in `/api/public/quote` (`400`) and `/api/customer/orders` (`400`); concurrent checkout race on `stockQty = 1` yielded **1 `201 Created` and 1 `400 OUT_OF_STOCK`** with DB `stock_qty = 0`.
3. **Driver Onboarding -> Live Presence -> Delivery Lifecycle**: Pending driver blocked from going online (`403`); after PNG upload & admin approval (`/api/admin/drivers/:id/verify`), driver connected WS, went online, sent GPS, and appeared in `/api/admin/live-ops` with `wsConnected: true`; accepted ready order offer, progressed `PICKED_UP` -> `ON_THE_WAY` -> `DELIVERED` (with `deliveryOtp`), crediting driver wallet earnings once and updating order status to `DELIVERED`.

### 4.3 Real Browser Verification (`playwright-cli`)
- Inspected `http://localhost:3000` (desktop `1440x900` & mobile `390x844`), `http://localhost:3000/store/harfe-6ra8` (product add-to-cart drawer), `http://localhost:3000/merchant`, and `http://localhost:3000/admin`.
- **Console Errors:** `0` across all pages.
- **Visual & RTL Layout:** Verified Arabic RTL rendering, live store cards («هرفي» and «مطعم ريماس»), product stock counts, cart total calculation (`2400 YER`), and clean login screens.

---

## 5. Honest 12-Surface Verification Matrix

| # | Surface | Status | Evidence & Scope Notes |
|---|---|---|---|
| 1 | **Customer Web** | `VERIFIED` | Built, linted, browser-verified (`1440x900` & `390x844`), live API + WS verified. |
| 2 | **Merchant Portal (Web)** | `VERIFIED` | Built, linted, browser-checked `/merchant`, live onboarding/KDS/order transitions E2E verified. |
| 3 | **Admin Portal (Web)** | `VERIFIED` | Built, linted, browser-checked `/admin`, live KYC approvals & `/api/admin/live-ops` verified. |
| 4 | **SysAdmin Portal (Web)** | `PARTIALLY VERIFIED` | Built, TypeScript-clean, logout/401 state cleanup patched; runtime SysAdmin super-admin mutations not exercised live to preserve user `1`. |
| 5 | **API / Backend (Express)** | `VERIFIED` | Compiled, unit-tested (`77/77`), preflight-verified (`17/17`), full E2E workflows passed. |
| 6 | **PostgreSQL Database** | `VERIFIED` | Live schema queries, atomic stock decrement, wallet transactions, and protected row integrity verified. |
| 7 | **WebSockets & SWR Cache** | `VERIFIED` | Live `user:updated`, `catalog:updated`, driver WS presence in `live-ops`, and token-switch cache purge verified. |
| 8 | **Desktop Renderer (Vite/React)** | `PARTIALLY VERIFIED` | Renderer `tsc --noEmit` passed; packaged Windows NSIS `.exe` / Electron main binary build `BLOCKED` in Linux container (`electron` binaries absent). |
| 9 | **WESAL Customer Android (`com.wesal.customer`)** | `BLOCKED` *(Native Build)* | Source code & cache/auth isolation fixed and audited (`User-Agent` API flow tested), **but** `node_modules`/Android SDK/Gradle not present in container — APK/AAB build awaits CI/EAS. |
| 10 | **WESAL Customer iOS (`com.wesal.customer`)** | `BLOCKED` *(Native Build)* | Source code & cache/auth isolation fixed and audited, **but** macOS/Xcode/CocoaPods unavailable in Linux container — IPA build awaits CI/EAS. |
| 11 | **WESAL Driver Android (`com.wesal.driver`)** | `BLOCKED` *(Native Build)* | Source code & cache/auth isolation fixed and audited (driver API lifecycle E2E tested), **but** native APK/AAB compilation `BLOCKED` without Android SDK in container. |
| 12 | **WESAL Driver iOS (`com.wesal.driver`)** | `BLOCKED` *(Native Build)* | Source code & cache/auth isolation fixed and audited, **but** native IPA compilation `BLOCKED` without Xcode in container. |
