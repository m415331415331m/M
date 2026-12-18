# WESAL | وِصَال — Master Execution & Verification Ledger

**System Identity:** وِصَال | WESAL (`v2.4.0`)  
**Repository:** `https://github.com/m415331415331m/M`  
**Production Cloud Run API:** `https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app`  
**Technical Support Card:** فريق الدعم الفني: أُنشئ بواسطة شركة معمري تيك البرمجيات للمهندس محمود المعمري. | `+967 771 540 727`

---

## 1. Architecture & Reengineering Completed

| Component | Package / Entry | Version | Key Upgrades Applied |
| :--- | :--- | :--- | :--- |
| **Customer Mobile App** | `com.wesal.customer` (`apps/mawasil-customer`) | `2.4.0` | Unified **وِصَال \| WESAL** branding, Light/Dark theme persistence, offline action queue & response cache, biometric unlock, 30-day session persistence, `sessionEpoch` Home reset, one-time discount badge, pre-checkout reorder price/stock diff, Mamari Tech support card. |
| **Driver Mobile App** | `com.wesal.driver` (`apps/mawasil-driver`) | `2.4.0` | Unified **وِصَال للمندوب \| WESAL Driver** branding, Light/Dark theme, honest GPS staleness status, offline queue, biometric unlock, 30-day session persistence, pickup/delivery OTP & proof modals, Mamari Tech support card. |
| **Desktop Console (Win)** | `com.wesal.desktop` (`apps/mawasil-desktop`) | `2.4.0` | Unified **WESAL Desktop** (`WESAL-Desktop-Setup.exe`), multilingual NSIS installer, Light/Dark themes, startup Language Wizard, 30-day session + Quick Lock, Merchant one-time discount lock UI, Admin KYC document review queue (`NEEDS_INFO` / `APPROVED` / `REJECTED`), Mamari Tech support card. |
| **Web Storefront & Corporate** | `src/portals/CustomerWebsiteApp.tsx`, `src/portals/CorporateWebsiteApp.tsx` | `2.4.0` | Tailwind v4 Light/Dark `.dark` toggle (`wesal_theme`), `wesal_lang` persistence, mobile drawer with backdrop dismissal, auto-dismissing notifications (4.5s), store `busynessStatus` & `estimatedTotalMins`, product discount % & lock badges, `reorderPreview` diff modal, order support shortcut, LTR phone formatting (`dir="ltr"`), `/downloads` synced to `com.wesal.*`. |
| **Backend & Cloud SQL** | `server.ts`, `src/db/schema.ts`, `src/server/*` | `2.4.0` | Cloud SQL PostgreSQL schema pushed via `drizzle-kit` (`one_time_discount_*` on `products`, `review_note`/`reviewed_at` on `documents`), atomic one-time discount lock (`409 ONE_TIME_DISCOUNT_ALREADY_LOCKED`), `/api/customer/orders/:id/reorder` price/stock diff payload, `/api/admin/dashboard` + `/api/admin/documents` KYC review, `/api/public/site-config` GitHub Releases sync (`com.wesal.*` + `MAWASIL-*` fallback). |
| **CI/CD Release Pipeline** | `.github/workflows/mawasil-release.yml` | `v2.4.0-*` | Node `24`, `NODE_OPTIONS=--max-old-space-size=4096`, repository source `< 250 MB` guard, R8 full mode (`minifyEnabled true`, `shrinkResources true`) for Android `.apk` + `.aab`, Windows NSIS `.exe` (`electron-builder`), non-blocking macOS iOS jobs (`continue-on-error: true`), artifact size checks `< 262,144,000` bytes (`250 MB`). |

---

## 2. Database & Runtime Schema Verification

- Applied schema changes cleanly to Cloud SQL PostgreSQL via `drizzle-kit push` (`cloudsql.UpdateSchema`) and verified via `information_schema.columns`:
  - `products`: `one_time_discount_percent` (`integer`), `one_time_discount_locked` (`boolean`), `one_time_discount_approved_by` (`integer`), `one_time_discount_approved_at` (`timestamp without time zone`).
  - `documents`: `review_note` (`text`), `reviewed_at` (`timestamp without time zone`).
- Removed unauthorized runtime `ALTER TABLE` DDL from `src/server/seed.ts` so the non-owner application DB role runs `ensureSeeded()` idempotently without SQLSTATE `42501` permission failures.

---

## 3. Executed Checks & Verification Matrix

| Check | Command / Tool | Outcome | Scope / Notes |
| :--- | :--- | :--- | :--- |
| **Root TypeScript Check** | `npx tsc --noEmit` | **PASS** | `0` type errors across web portals, server routes, and core modules. |
| **Root Web Vite Build** | `npm run build` | **PASS** | Built `dist/` (`2.9M`; JS chunks `243.91 kB` + `12.42 kB` gzipped). |
| **Customer Mobile Export** | `env -C apps/mawasil-customer npm run typecheck && npx expo export --platform web/android` | **PASS** | `tsc --noEmit` clean; `dist-web` (`1.4M`, `521 kB` bundle) & `dist-native` (`2.8M`, `2 MB` HBC) exported. |
| **Driver Mobile Export** | `env -C apps/mawasil-driver npm run typecheck && npx expo export --platform web/android` | **PASS** | `tsc --noEmit` clean; `dist-web` (`684K`, `508 kB` bundle) & `dist-native` (`2.1M`, `1.98 MB` HBC) exported. |
| **Desktop Electron + Vite** | `env -C apps/mawasil-desktop npm run build` | **PASS** | `tsc -p tsconfig.electron.json` + Vite renderer (`568K` `dist-renderer`, `6.0K` `dist-electron`) clean. |
| **Unit & E2E Test Suite** | `npx --yes tsx --test src/core/*.test.ts src/server/*.test.ts tests/e2e_ecosystem.test.ts` | **17 / 17 PASS** | Dispatch, Geo, Order Engine, Pricing Engine, GitHub Releases, and full Cloud SQL + WebSocket E2E lifecycle (KYC `NEEDS_INFO`->`APPROVED`, one-time discount 20% + `409` lock, reorder `priceChanges`, driver dispatch/delivery/wallet). |
| **Browser UI & Console** | `playwright-cli` (Chromium headless) | **PASS** | Verified desktop (`1440x900` Light/Dark, `/downloads`, `/company`, `/contact`), mobile (`390x844` drawer + backdrop dismiss + LTR phone number), and exported `dist-web` / `dist-renderer` smoke renders with `0` console errors. |

> **Runner Boundary Note:** Native binary packaging for Windows (`WESAL-Desktop-Setup.exe` via NSIS), signed Android binaries (`WESAL-Customer.apk/.aab`, `WESAL-Driver.apk/.aab` via Gradle/R8), and macOS iOS `.ipa` archives executes on GitHub Actions Windows/Ubuntu/macOS runners defined in `.github/workflows/mawasil-release.yml` rather than inside this Linux development container.
