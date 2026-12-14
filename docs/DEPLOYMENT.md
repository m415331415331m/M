# MAWASIL GOLD Deployment & Release Guide

## 1. Central Web & API Server
```bash
npm install
npm run build
npm run start
```
Runs Express + Vite SPA + WebSocket hub on port `3000` (`0.0.0.0:3000`).
Configured production base URL for standalone mobile/desktop clients:
`https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app`

## 2. Database Schema Sync
Configure `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`, `SQL_DB_NAME` and run:
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts --force
```

## 3. Automated GitHub Actions Release (`MAWASIL GOLD — Stable Release`)
Push the codebase to GitHub (`https://github.com/m415331415331m/M.git`) to run `.github/workflows/mawasil-release.yml` automatically on `push` to `main`, `v*` tags, or `workflow_dispatch`.
- **Android Secrets (optional for signed release; falls back to debug keystore if omitted)**:
  - `MAWASIL_KEYSTORE_BASE64`, `MAWASIL_KEYSTORE_PASSWORD`, `MAWASIL_KEY_ALIAS`, `MAWASIL_KEY_PASSWORD`
- **Artifacts & Release Assets**:
  - `MAWASIL-Customer.apk` (`com.mawasil.customer`)
  - `MAWASIL-Driver.apk` (`com.mawasil.driver`)
  - `MAWASIL-Desktop-Setup.exe` (`com.mawasil.desktop`, `MAWASIL GOLD`)
  - `SHA256SUMS.txt`

## 4. Manual Local Native Builds (Outside Container)
- **Android Customer APK (`apps/mawasil-customer`)**: `npx expo prebuild --platform android --clean` then `cd android && ./gradlew assembleRelease` (or `eas build -p android --profile production`)
- **Android Driver APK (`apps/mawasil-driver`)**: `npx expo prebuild --platform android --clean` then `cd android && ./gradlew assembleRelease` (or `eas build -p android --profile production`)
- **Windows Desktop NSIS Installer (`apps/mawasil-desktop`)**: `npm install && npm run dist:win` -> outputs `apps/mawasil-desktop/release/MAWASIL-Desktop-Setup.exe`
