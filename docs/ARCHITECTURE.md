# MAWASIL GOLD Enterprise Architecture

## 1. System Topology
MAWASIL GOLD operates on one centralized Express + TypeScript backend (`server.ts`) backed by PostgreSQL (`src/db/`), scrypt password + session-token auth plus optional Firebase Auth token verification (`src/middleware/auth.ts`), and authenticated real-time WebSocket rooms (`src/server/wsHub.ts`) on port `3000`.

## 2. Independent Applications
- **Customer Storefront Web (`src/portals/CustomerWebsiteApp.tsx`)**: `/` — Stores, categories, offers, unified search, cart/checkout (`COD` & `WALLET`), live GPS & OTP order tracking, chat, wallet, addresses, sessions, downloads.
- **Corporate Portal Web (`src/portals/CorporateWebsiteApp.tsx`)**: `/company`, `/about`, `/vision`, `/services`, `/how-it-works`, `/partner`, `/drive`, `/careers`, `/help-center`.
- **Merchant Portal & Kitchen Display (`src/portals/MerchantPortalApp.tsx`, `src/portals/MerchantKdsApp.tsx`)**: `/merchant`, `/merchant/kds`.
- **Operations Admin Web (`src/portals/AdminPortalApp.tsx`)**: `/admin`.
- **System Admin Console (`src/portals/SystemAdminApp.tsx`)**: `/sysadmin`.
- **Android Customer App (`apps/mawasil-customer/`)**: Expo React Native (`com.mawasil.customer`) with `expo-secure-store`, RTL Arabic default, live checkout & tracking.
- **Android Driver App (`apps/mawasil-driver/`)**: Expo React Native (`com.mawasil.driver`) with timed dispatch offers, offline GPS queue, OTP + photo delivery proof.
- **Windows Desktop Console (`apps/mawasil-desktop/`)**: Electron 33 (`com.mawasil.desktop`, `MAWASIL GOLD`) with 10 live operations & system admin modules.

## 3. Core Decoupled Engines (`src/core/`)
- `dispatchEngine.ts`: Nearest verified online courier scoring and rejected-offer exclusion.
- `orderEngine.ts`: Deterministic order lifecycle state machine with role-based transition enforcement.
- `pricingEngine.ts`: Line-item options, `YER` distance fee scaling, coupons, commissions, and refund guards.
- `geo.ts`: Haversine distance, branch delivery radius checks, ETA estimation, and route interpolation.
- `i18n.ts`: Arabic (`ar`, RTL default) and English (`en`, LTR) dictionary + `YER` / `ر.ي` currency formatting.
