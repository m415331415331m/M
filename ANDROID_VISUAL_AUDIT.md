# MAWASIL GOLD — Unified Android Mobile Visual & UX Audit Report (`apps/mawasil-mobile`)

- **Inspection Method**: Headless Chromium via `playwright-cli` against compiled Expo Metro Web bundle (`apps/mawasil-mobile/dist`) at `390x844` phone viewport connected live to `http://localhost:3000`.
- **Note**: Visual inspection validates layout, RTL/LTR behavior, component hierarchy, touch target sizing, and live API flows via the Metro web bundle; native Android APK binary compilation runs via EAS/Gradle in GitHub Actions (`.github/workflows/mawasil-release.yml`) since the Linux preview container does not include Android SDK/Gradle binaries.

## Screens Audited (`390x844`)
1. **Unauthenticated Customer Home (`CustomerWorkspace.tsx`)**:
   - Clean obsidian top header (`MAWASIL GOLD · تطبيق مواصل الموحد`), `EN` switcher, cart counter badge.
   - Search bar + horizontal city zone chips (`كل المدن`, `صنعاء — التحرير وحده والسبعين`, `عدن — المنصورة وكريتر وخور مكسر`, etc.) fetched from `/api/public/zones`.
   - Honest empty state when no approved stores exist, plus fixed 5-tab bottom bar (`الرئيسية`, `التصنيفات`, `طلباتي`, `المفضلة`, `حسابي`).
2. **Unified Auth Gate (`AuthGate.tsx`)**:
   - **Zero Server URL input** — auto-resolves Central API endpoint.
   - Supports Sign In, Forgot/Reset Password, and Registration switching cleanly between **Customer Account** and **Join as Driver** (revealing Vehicle Type, Plate Number, National ID fields).
   - Automatic server-verified role routing (`expectedPortal: 'MOBILE'`); rejects management/merchant roles with guidance to use MAWASIL Desktop.
3. **Driver Pending KYC Verification Gate (`DriverPendingScreen.tsx`)**:
   - Immediately intercepts newly registered or `PENDING` drivers (`verificationStatus !== 'APPROVED'`).
   - Displays current verification status, Vehicle/Plate summary, 3-document KYC upload selector (`National ID`, `Driver License`, `Vehicle Registration`), support ticket submission form, Refresh Status, and Sign Out buttons with zero layout clipping.

## Defect Found & Fixed During Visual Audit
- **Defect (Low/UX)**: Initial mobile launch triggered an unauthenticated `GET /api/auth/me` (`401`) in browser console when no token existed in `AsyncStorage`/`SecureStore`.
- **Fix Applied**: Updated `apps/mawasil-mobile/App.tsx` to check `getMobileToken()` before calling `/api/auth/me`, eliminating unauthenticated `401` noise on cold start.
