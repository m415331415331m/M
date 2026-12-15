# MAWASIL GOLD — Windows Desktop Visual & UX Audit Report (`apps/mawasil-desktop`)

- **Inspection Method**: Headless Chromium via `playwright-cli` against compiled production Vite renderer bundle (`apps/mawasil-desktop/dist-renderer`) connected live to `http://localhost:3000` API & WebSocket (`/ws`).
- **Viewport**: `1440x900` (`dir="rtl"` Arabic + bilingual `English` toggle).

## Screens Audited
1. **Desktop Auth Gate (`AuthPanel.tsx`)**:
   - **Zero Server URL input** — connects automatically to Central Server with zero manual host/IP setup.
   - Clean tab switch between **Sign In** and **Merchant Partner Signup** (`انضمام كتاجر`), plus automatic first-run **Super Admin Claim** when uninitialized and Forgot/Reset password.
2. **Authenticated Merchant Workspace (`MerchantWorkspace.tsx`)**:
   - Live top bar shows user name, role (`MERCHANT`), live WebSocket status (`متصل لحظياً`), language switch, and Sign Out.
   - Right sidebar displays branch selector dropdown, `+ Add Branch`, and 7 functional tabs (`Orders`, `KDS`, `Products & Options`, `Coupons`, `Staff & Activity`, `Finance & CSV`, `Store Settings & KYC`).
   - Pending KYC notice banner cleanly guides new merchants to upload verification documents.
3. **Authenticated Operations Admin Workspace (`AdminWorkspace.tsx` for `SUPER_ADMIN`)**:
   - Displays Top KPI cards (Orders, Active, Delivered Revenue in `ر.ي`, Online/Total Drivers), CSV export, Print button, Refresh, and 11 isolated operational modules.
4. **Authenticated System Admin Workspace (`SysAdminWorkspace.tsx` for `SUPER_ADMIN` only)**:
   - Displays real DB ping latency (`12 ms`), live WebSocket client count (`1`), process RSS memory (`345 MB`), Active/Failed sessions metrics, Maintenance Mode controls, Active Sessions revocation, Scheduled Jobs & SHA-256 Backups, and Unified App Version manager.

## Defect Found & Fixed During Visual Audit
- **Defect (High)**: Initial render of `MerchantWorkspace.tsx` triggered `404 Not Found` requests to `/api/merchant/stores` and `/api/merchant/staff`, leaving the branch selector empty (`storeId` list missing) and surfacing an error toast. Additionally, staff deactivation sent `DELETE` instead of `PATCH /api/merchant/staff/:id`.
- **Fix Applied & Re-Verified**: Updated `MerchantWorkspace.tsx` to read `stores` and `staff` directly from `/api/merchant/my-store` and invoke `PATCH /api/merchant/staff/:id` (`{ isActive }`). Rebuilt bundle and re-verified with Playwright: branch selector populated (`مطعم القمة (صنعاء)`), WebSocket green, and **0 console errors**.
