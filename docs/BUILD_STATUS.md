# MAWASIL GOLD Build & Verification Status

| Component | Path | Status | Verification Executed |
| :--- | :--- | :--- | :--- |
| Central PostgreSQL Schema | `src/db/schema.ts` | Applied | Verified against Cloud SQL PostgreSQL (`europe-west1`), Yemen `YER` defaults, zero seeded fake stores |
| Central REST & WS API | `server.ts`, `src/server/*` | Verified | `tsc --noEmit`, `vite build`, authenticated WebSocket isolation, SHA-256 backups, and E2E suite |
| Core Business Logic | `src/core/*.ts` | Verified | 14/14 unit tests passing via `tsx --test src/core/*.test.ts` |
| Web Portals (Customer, Corporate, Merchant + KDS, Admin, SysAdmin) | `src/portals/*` | Verified | `vite build` + live Playwright desktop (`1440x900`) & mobile (`390x844`) visual + console checks (0 console errors) |
| Android Customer App | `apps/mawasil-customer/` (`com.mawasil.customer`) | Source & CI Ready | Expo/Gradle release config + `.github/workflows/mawasil-release.yml` ready; APK not compiled in container (no JDK/Android SDK) |
| Android Driver App | `apps/mawasil-driver/` (`com.mawasil.driver`) | Source & CI Ready | Expo/Gradle release config + offline GPS queue + `.github/workflows/mawasil-release.yml` ready; APK not compiled in container (no JDK/Android SDK) |
| Windows Desktop App | `apps/mawasil-desktop/` (`com.mawasil.desktop`, `MAWASIL GOLD`) | Renderer Built / CI Ready | `tsc` + `vite build` for `dist-renderer/` passed; `.exe` NSIS packaging configured in `electron-builder.yml` & CI (requires Windows runner / NSIS) |
| GitHub Release Pipeline | `.github/workflows/mawasil-release.yml` | Ready | Configured to build `MAWASIL-Customer.apk`, `MAWASIL-Driver.apk`, `MAWASIL-Desktop-Setup.exe`, and `SHA256SUMS.txt` on push/dispatch |
