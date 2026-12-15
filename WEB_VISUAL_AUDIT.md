# MAWASIL GOLD — Web Visual & UX Audit Report (`src/`)

- **Inspection Method**: Real headless Chromium rendering via `playwright-cli` against `http://localhost:3000` (with Express + PostgreSQL live backend).
- **Viewports Checked**: Desktop (`1440x900`) and Mobile (`390x844`).
- **Languages Checked**: Arabic (`dir="rtl"`) and English (`dir="ltr"`).

## Screens Audited
1. **Customer Storefront Home (`/`) — Arabic (`1440x900`) & English (`1440x900`)**:
   - Crisp obsidian (`#0D0E11`), gold (`#D4AF37`), and stone (`#FAF9F7`) theme.
   - Real hero imagery loaded cleanly; zone filter populated directly from PostgreSQL (`All Cities & Zones` / `جميع المدن والنطاقات`).
   - Verified stores grid displays honest empty-state guidance when zero approved merchants exist (zero fabricated demo cards) with link to `/downloads` for MAWASIL Desktop partner onboarding.
2. **Stores Directory (`/stores`) — `1440x900`**:
   - Search, city zone dropdown, sort selector, and open-only checkbox align cleanly without overlap or horizontal overflow.
   - Zero `/merchant`, `/admin`, or `/sysadmin` links in header or footer.
3. **Downloads Page (`/downloads`) — `1440x900`**:
   - Consolidated cleanly from 3 legacy app cards to **2 unified official clients**:
     - `MAWASIL GOLD Unified App (Android — Customer & Driver)` (`com.mawasil.app`, `/apps/mawasil-mobile`)
     - `MAWASIL Desktop Console (Windows — Merchants & Operations)` (`com.mawasil.desktop`, `/apps/mawasil-desktop`)
   - Reads real `siteConfig.appVersions` without hardcoded or placeholder APK/EXE download URLs.
4. **Corporate Website (`/company` & `/partner`) — `1440x900`**:
   - Corporate navigation bar, localized mission/ecosystem cards aligned to the 3-client architecture, real ticket submission form on `/partner`, and clean 4-column footer.
5. **Restricted Route Guard (`/merchant`, `/admin`, `/sysadmin`) — `390x844`**:
   - Displays `DesktopRequiredNotice` card centered cleanly on mobile viewport without internal management controls or horizontal overflow, guiding staff/partners to `/downloads` or `/`.

## Console & Network Findings
- **0 JavaScript runtime errors**, **0 React hydration/rendering errors**, **0 broken assets**.
