# WESAL All Previous Issues and Root Causes

Every recurring cross-platform and security defect identified during the mission and its root technical cause:

1. **Private KYC & Ticket Uploads Served Without Authorization**
   - *Symptom*: Sensitive identity cards, commercial registrations, POD photos, and dispute attachments uploaded via `/api/uploads` could be requested without verifying session ownership.
   - *Root Cause*: `GET /api/uploads/:filename` previously treated all uploads uniformly as static public files without entity-level RBAC or `Cache-Control: private, no-store` separation.
   - *Fix*: Added `isPublicUploadEntityType` and `appendUploadTokenUrl` (`src/core/uploadAccess.ts`), enforced owner/admin/order-participant RBAC in `src/server/routesUploadsAndAuthExtra.ts`, and updated all portal renderers (`AdminPortalApp.tsx`, `SystemAdminApp.tsx`) to pass bearer token URLs.

2. **Desktop Merchant Finance Displayed Zero Totals**
   - *Symptom*: `MerchantWorkspace.tsx` inside `apps/mawasil-desktop` rendered `0` revenue/commission even after orders reached `DELIVERED`.
   - *Root Cause*: `GET /api/merchant/finance` returns `{ orders, settlements, availableBalance }`, whereas the desktop client expected pre-summed summary fields (`ordersCount`, `grossRevenue`, `commissionPaid`, `netRevenue`).
   - *Fix*: Aggregated `DELIVERED` order totals client-side in `MerchantWorkspace.tsx` cleanly, surfaced `availableBalance`, and added full `POST /api/merchant/payout-request` submission UI.

3. **Merchant & Admin Web Settlement Approval Loop Incomplete**
   - *Symptom*: Merchants on Web lacked an inline payout-request form matching the backend, and admins lacked direct `Approve & Pay` / `Reject` actions on pending settlements in the Finance tab.
   - *Root Cause*: Backend endpoints (`POST /api/merchant/payout-request`, `PATCH /api/admin/finance/settlements/:id`) existed in `src/server/routesEnterpriseAddons.ts` without matching controls in `MerchantPortalApp.tsx` and `AdminPortalApp.tsx`.
   - *Fix*: Implemented complete end-to-end payout submission in `MerchantPortalApp.tsx` and status settlement controls in `AdminPortalApp.tsx`.

4. **Phone-Based Password Reset & Admin User Password Recovery Gaps**
   - *Symptom*: Self-service phone password reset failed when phone formatting varied (`+967`, `00967`, `7...`), and Admin portals lacked a password-reset trigger for locked-out users.
   - *Root Cause*: `routesUploadsAndAuthExtra.ts` matched raw strings instead of destructuring `extractPhoneDigitsVariants(rawIdentifier).variants`, and admin portals did not invoke `POST /api/admin/users/:id/reset-password`.
   - *Fix*: Normalized phone matching via `variants` and wired `Reset Password` buttons + temporary password banner + session revocation (`sessions.revokedAt`) into Web Admin and Desktop Admin.

5. **Customer Catalog Ternary Syntax Defect & Dark Mode Contrast Drift**
   - *Symptom*: `CustomerWebsiteApp.tsx` had an unclosed JSX ternary in product listing, and `MerchantPortalApp.tsx` / `AdminPortalApp.tsx` tabs had low contrast in dark mode.
   - *Root Cause*: Incomplete dark-theme utility coverage and missing closing bracket `)}` at line 2650 of `CustomerWebsiteApp.tsx`.
   - *Fix*: Fixed JSX structure and audited dark/light color contrast classes across all portal views, verified via `vite build`, `tsc --noEmit`, and real Playwright screenshots.

6. **Notifications Query N+1 Participant Lookups & Missing Call Metadata**
   - *Symptom*: Notification hydration performed inefficient lookups and risked incomplete call participant labels/online indicators.
   - *Root Cause*: Nullable foreign keys and missing `wsHub.isUserConnected(uid)` enrichment in `GET /api/notifications`.
   - *Fix*: Batched user lookups safely with `.filter((id): id is number => typeof id === 'number' && id > 0)` and populated bilingual labels + live connection status (`VERIFIED_BACKEND_ONLY`).

7. **Driver App Registration Missing Initial KYC Photo Upload**
   - *Symptom*: Drivers registering via `apps/mawasil-driver` could not attach National ID / Driver License photos directly at sign-up time.
   - *Root Cause*: `AuthGate.tsx` submitted JSON registration without `expo-image-picker` integration.
   - *Fix*: Added `expo-image-picker` selection and automatic post-registration upload to `/api/uploads` + `/api/driver/documents` (`PARTIALLY_VERIFIED` via strict Expo TypeScript compilation; mobile native UI capture remains external to container).
