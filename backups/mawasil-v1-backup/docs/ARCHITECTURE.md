# MAWASIL Enterprise Architecture

## 1. System Topology
MAWASIL operates on a single centralized Express + TypeScript backend (`server.ts`) backed by PostgreSQL (`src/db/`) and Firebase Authentication (`src/lib/firebase-admin.ts`), with real-time WebSocket broadcasting (`src/server/wsHub.ts`) on port 3000.

## 2. Connected Applications
- **Web Ecosystem (`src/`)**: Public Website & Store Directory, Customer Mobile Companion, Courier Mobile Companion, Merchant Portal, Super Admin Portal, and Desktop Operations Console.
- **Android Customer App (`apps/customer-mobile/`)**: Expo React Native (`sa.mawasil.customer`) with RTL support and EAS APK build profile.
- **Android Courier App (`apps/courier-mobile/`)**: Expo React Native (`sa.mawasil.courier`) with foreground/background GPS tracking (`expo-location`) and EAS APK build profile.
- **Windows Desktop App (`apps/desktop/`)**: Electron 33 shell targeting Windows 10/11 (`x64` & `arm64`) via `electron-builder.yml`.

## 3. Core Decoupled Engines (`src/core/`)
- `orderEngine.ts`: Deterministic 9-state order lifecycle (`PENDING` -> `DELIVERED` / `CANCELLED`) with role authorization.
- `pricingEngine.ts`: Line-item customization pricing, coupon validation, distance delivery fee scaling, merchant commission bps, courier earnings, and refund validation.
- `geo.ts`: Haversine distance, branch delivery radius checks, ETA estimation, and route interpolation.
- `i18n.ts`: Complete Arabic (`ar`, default RTL) and English (`en`, LTR) dictionary.
