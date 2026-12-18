# Desktop (Windows) Test Report

- **Package**: `com.wesal.desktop` (`apps/mawasil-desktop/`, Electron + Vite + NSIS)
- **CI Release Build (`v2.4.0-13`, Run `#13`)**: **PASS**
  - `WESAL-Desktop-Setup.exe`: **`84.17 MB`** (`88,258,162` bytes), well under 250 MB.
  - Fixed Run `#12` NSIS failure via `installerLanguages: ["ar_SA", "en_US"]`.
- **Shared Portal Improvements Verified**:
  - Rebranded leftover `MAWASIL` / `مواصل` strings in `AdminPortalApp.tsx`, `SystemAdminApp.tsx`, and `MerchantPortalApp.tsx` to `WESAL` / `وِصَال`.
  - Hardened merchant/admin CSV exports against formula injection and renamed downloads to `wesal-merchant-ledger-*.csv` & `wesal-operations-report.csv`.
  - Verified `/merchant` & `/admin` web routes cleanly enforce the intentional Desktop-only gate (`r1-merchant-desktop.png`, `r1-admin-desktop.png`).
- **Local Container Limitation**: Windows NSIS installation & runtime GUI execution require Windows 10/11 hardware (**NOT_TESTED** inside Linux container).
