# MAWASIL Deployment & Build Guide

## 1. Central Web & API Server
```bash
npm install
npm run build
npm run start
```
Runs Express + Vite SPA + WebSocket hub on port `3000` (`0.0.0.0:3000`).

## 2. Database Schema Sync
Configure `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`, `SQL_DB_NAME` and run:
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts --force
```

## 3. Android APK Builds (Expo EAS)
- Customer App (`apps/customer-mobile`): `eas build -p android --profile preview`
- Courier App (`apps/courier-mobile`): `eas build -p android --profile preview`

## 4. Windows Desktop Installer (Electron Builder)
```bash
cd apps/desktop
npm install
npm run dist:win
```
Produces NSIS `.exe` installer for Windows 10 and Windows 11 (`x64` and `arm64`) in `apps/desktop/release/`.
