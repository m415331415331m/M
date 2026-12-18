# Web Test Report

- **Production Build**: `compile_applet` **PASS** | `dist/`: `2.9 MB` | Local `/tmp/WESAL-Web-Production.tar.gz`: **`1.8 MB`** | CI Release `v2.4.0-13`: **`2.71 MB`**.
- **Automated Tests**: `17/17 PASS` (`src/core/*.test.ts`, `src/server/*.test.ts`, `tests/e2e_ecosystem.test.ts`).
- **Live Browser Verification (`playwright-cli` Headless Chromium)**:
  - `/` (`1440×900` desktop): PASS (`r2-home-desktop.png`), crisp RTL layout, zone `<select>` chevron aligned, `WESAL15`/`YEMEN500`/`MAWASIL15` visible.
  - `/downloads` (`1440×900` desktop): PASS (`r1-downloads-desktop.png`), live `v2.4.0-13` metadata shown; `dir="ltr"` fix applied to file size display.
  - `/company` (`1440×900` desktop): PASS (`r2-company-desktop.png`).
  - `/merchant` & `/admin` (`1440×900` desktop): PASS (`r1-merchant-desktop.png`, `r1-admin-desktop.png` — intentional Desktop-only policy gate).
  - `/` (`390×844` mobile): PASS (`r2-home-mobile.png`), `scrollW: 390, clientW: 390, overflow: false`, unclipped header cart button `(0)`.
  - `/` mobile side drawer (`390×844`): PASS (`r2-drawer-mobile.png`), opens right in RTL, active highlight, support attribution + clickable `+967 771 540 727`.
  - **Console Errors**: `0` | **Console Warnings**: `0` | **Failed API Requests**: `0`.
