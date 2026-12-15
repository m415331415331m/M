# MAWASIL GOLD — Consolidated Test & Build Verification Report

- **Project**: MAWASIL GOLD Enterprise Delivery Ecosystem (`v2.1.0`)
- **Execution Environment**: Linux Container (`Node.js v22`, PostgreSQL Cloud SQL `europe-west1`)

## 1. Automated Unit & Integration Tests
Command: `npx --yes tsx --test src/core/*.test.ts tests/e2e_ecosystem.test.ts`
- **Core Domain Unit Tests (`src/core/*.test.ts`)**: **14 / 14 PASSED**
  - `dispatchEngine.test.ts`: 3 / 3 passed
  - `geo.test.ts`: 4 / 4 passed
  - `orderEngine.test.ts`: 3 / 3 passed
  - `pricingEngine.test.ts`: 4 / 4 passed
- **Full Ecosystem Integration Suite (`tests/e2e_ecosystem.test.ts`)**: **1 / 1 (comprehensive multi-actor lifecycle) PASSED**
- **Total Suite Result**: **15 / 15 PASSED, 0 FAILED**

## 2. TypeScript, Build & Bundle Verification
| Component | Check Command | Result | Notes |
| --- | --- | --- | --- |
| Central Backend & Public Web (`src/`, `server.ts`) | `compile_applet`, `lint_applet`, `npm run build` | **PASSED** | `vite` production bundle built to `dist/` |
| Unified Android Mobile (`apps/mawasil-mobile`) | `npx tsc --noEmit`, `npx expo export --platform web`, `npx expo prebuild --platform android --clean --no-install` | **PASSED** | Generated `com.mawasil.app` Android config & Metro bundle (`1811 modules`); APK binary compiled in GitHub Actions |
| Unified Desktop Console (`apps/mawasil-desktop`) | `npx tsc -p tsconfig.json --noEmit`, `npx tsc -p tsconfig.electron.json --noEmit`, `npm run build` | **PASSED** | Electron main + Vite renderer (`1664 modules`) compiled; Windows `.exe` built in GitHub Actions |

## 3. Visual & UI Inspection (`playwright-cli` / Headless Chromium)
- **Public Web (`http://localhost:3000`)**: Arabic (`RTL`) & English (`LTR`) across `/`, `/stores`, `/downloads`, `/company`, `/partner`, and `/merchant` restriction guard (`1440x900` & `390x844`) — **0 console errors**.
- **Desktop Console (`apps/mawasil-desktop/dist-renderer`)**: Login, Merchant Partner registration, Merchant Workspace, Operations Admin Workspace, and System Admin Workspace (`1440x900`) — **0 console errors** after fixing `/api/merchant/stores` + `/api/merchant/staff` query alignment.
- **Unified Mobile (`apps/mawasil-mobile/dist`)**: Customer Home, Unified AuthGate, Driver Registration, and Driver Pending KYC Gate (`390x844`).
