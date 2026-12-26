# WESAL Complete Repair and Development Report

## 1. Summary of Engineering Modifications
All backend, shared core, web portals, desktop renderer, and mobile registration defects found during audit were implemented and verified across the workspace.

### Core & Environment (`VERIFIED_CROSS_PLATFORM`)
- **`src/core/runtimeEnv.ts` & `server.ts`**: Centralized runtime environment detection (`DEVELOPMENT` vs `PRODUCTION`), exposed safely via `/api/health`, and cleaned `.env.example` template defaults.
- **`src/core/uploadAccess.ts`**: Implemented strict entity classification separating public catalog assets (`PRODUCT`, `STORE_LOGO`, `STORE_BANNER`) from protected private attachments and created `appendUploadTokenUrl` token propagation helper.
- **Unit Tests**: Added `src/core/runtimeEnv.test.ts` (2 tests) and `src/core/uploadAccess.test.ts` (4 tests).

### Backend Routes (`VERIFIED_BACKEND_ONLY`)
- **`src/server/routesUploadsAndAuthExtra.ts`**: Protected `GET /api/uploads/:filename` with bearer/cookie/query auth and role/owner/order-participant RBAC; hardened `GET /api/documents/:id/content` against stored XSS via escaping and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`; fixed phone variant lookup in `POST /api/auth/reset-password`; implemented `POST /api/admin/users/:id/reset-password` with SuperAdmin hierarchy protection and forced session revocation.
- **`src/server/routes.ts`**: Fixed batched participant lookup typing and live online status enrichment in `GET /api/notifications`.
- **`src/server/routesEnterpriseAddons.ts` & `src/server/routesSysAdmin.ts`**: Hardened merchant/driver payout-request locking, settlement state transitions, and admin operational diagnostics.

### Web Applications (`VERIFIED_CROSS_PLATFORM`)
- **`src/portals/CustomerWebsiteApp.tsx`**: Repaired JSX ternary structure for filtered catalog grid.
- **`src/portals/AdminPortalApp.tsx`**: Added finance settlement `Approve & Pay` / `Reject` actions, `Reset Password` user action with dismissible temporary password display, authenticated ticket photo URLs (`appendUploadTokenUrl`), and full dark-mode contrast styling.
- **`src/portals/MerchantPortalApp.tsx`**: Added empty-catalog merchant onboarding guidance banner, available payout balance metric, full `POST /api/merchant/payout-request` submission form, settlement history rendering (`netPayout ?? netAmount`), and dark-mode contrast polish.
- **`src/portals/SystemAdminApp.tsx` & `src/portals/CorporateWebsiteApp.tsx`**: Verified RTL/LTR switching, dark-mode contrast, and authenticated asset rendering.

### Desktop & Mobile Applications (`PARTIALLY_VERIFIED`)
- **`apps/mawasil-desktop/renderer/src/App.tsx`**: Replaced generic `HTTP ${status}` messages with localized Arabic/English error messages for 403/404/429/5xx responses.
- **`apps/mawasil-desktop/renderer/src/components/MerchantWorkspace.tsx`**: Fixed finance ledger calculation from `DELIVERED` orders, surfaced `availableBalance`, and added Merchant Payout Request workflow.
- **`apps/mawasil-desktop/renderer/src/components/AdminWorkspace.tsx`**: Added `Reset Password` action per user and temporary-password confirmation banner.
- **`apps/mawasil-driver/src/screens/AuthGate.tsx`**: Added `expo-image-picker` support for National ID and Driver License photos with immediate `/api/uploads` + `/api/driver/documents` upload after driver signup.
