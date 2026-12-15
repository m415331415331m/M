# MAWASIL GOLD — API Audit Report

**Audit Date:** 2026-12-14  
**Base URL (Dev):** `http://localhost:3000/api`  
**Base URL (Production):** `https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app/api`  
**Database Engine:** Cloud SQL PostgreSQL (Drizzle ORM, 52 live tables)

---

## 1. Executive Summary
A full cross-reference audit was executed across all 4 backend Express router modules (`src/server/routes.ts`, `src/server/routesEnterpriseAddons.ts`, `src/server/routesSysAdmin.ts`, `src/server/routesUploadsAndAuthExtra.ts`) and all client surfaces (`src/`, `apps/mawasil-mobile`, `apps/mawasil-desktop`).

- **Total Backend API Endpoints:** **121** registered Express routes under `/api`
  - `src/server/routes.ts`: **72** routes
  - `src/server/routesEnterpriseAddons.ts`: **25** routes
  - `src/server/routesSysAdmin.ts`: **13** routes
  - `src/server/routesUploadsAndAuthExtra.ts`: **11** routes
- **Client-Backend Endpoint Parity:** **0 genuinely unmatched client API calls** across Web, Mobile, and Desktop.
- **Real-Time Channel:** Authenticated WebSocket hub at `/ws` with room/audience scoping (`storeIds`, `driverId`, `userIds`, and `ADMIN`/`SUPER_ADMIN`).

---

## 2. Live HTTP Verification Checks (`curl` against `http://localhost:3000`)

| Endpoint | Method | Verified Status | Observed Result |
| :--- | :--- | :---: | :--- |
| `/api/health` | `GET` | `200` | `{"status":"ok","service":"mawasil-central-api","database":"connected"}` |
| `/api/public/site-config` | `GET` | `200` | Returns `deliveryDefaults` (`YER`, Yemen 6 cities), `companyProfile`, `maintenanceMode`, and migrated `appVersions` (`mobileAndroid: com.mawasil.app`, `desktopWindows: com.mawasil.desktop`) |
| `/api/public/zones` | `GET` | `200` | Returns 6 active Yemen delivery zones (`YER` fees) |
| `/api/auth/admin/bootstrap-status` | `GET` | `200` | Returns `{"needsClaim":false,"hasEnvPasscode":false,"defaultAdminEmail":"saeed.mamri2017@gmail.com"}` |
| `/api/auth/me` (unauthenticated) | `GET` | `401` | `{"error":"Unauthorized: Valid authentication required","errorAr":"غير مصرح: يرجى تسجيل الدخول أولاً"}` |
| `/api/nonexistent-endpoint-test` | `GET` | `404` | `{"error":"API endpoint not found: GET /api/nonexistent-endpoint-test","errorAr":"مسار الواجهة البرمجية المطلوب غير موجود"}` (`Content-Type: application/json`) |

---

## 3. Defects Identified & Fixed in Phase 3

1. **Unmatched `/api/*` Fallthrough to SPA HTML (Fixed)**
   - **Previous Behavior:** Requests to unknown `/api/...` paths fell through `createApiRouter()` into `vite.middlewares` / `index.html`, returning `200 OK` HTML instead of `404`.
   - **Fix Applied (`src/server/routes.ts`):** Added explicit terminal JSON 404 middleware at the end of `createApiRouter()` before the error handler. Verified via `curl` returning HTTP `404` JSON.

2. **Portal Scoping in `POST /api/auth/login` (Fixed)**
   - **Previous Behavior:** `expectedPortal` only validated legacy `'MERCHANT'`, `'DRIVER'`, `'ADMIN'` strings.
   - **Fix Applied (`src/server/routes.ts`):** Added explicit `'MOBILE'` guard (`CUSTOMER` | `DRIVER` only — rejects management roles with `403`) and `'DESKTOP'` guard (`MERCHANT` | `MERCHANT_STAFF` | `ADMIN` | `SUPER_ADMIN` only — rejects `CUSTOMER`/`DRIVER` with `403`). Preserved legacy portal names for backwards compatibility.

3. **Missing Wallet Refund & Stock Restoration on Order Rejection/Override (Fixed)**
   - **Previous Behavior:** When a Merchant rejected an order (`PATCH /api/merchant/orders/:id` -> `REJECTED`) or an Admin cancelled/rejected an order (`POST /api/admin/orders/:id/override-status`), `products.stockQty` remained decremented and `WALLET` prepayments were not refunded.
   - **Fix Applied (`src/server/routes.ts`, `src/server/routesEnterpriseAddons.ts`):** Both paths now execute inside `db.transaction`, restoring product stock quantities, crediting the customer's `walletBalance` if paid via `WALLET`, inserting a `CREDIT` row in `wallet_transactions`, and updating `payments.status` to `'REFUNDED'`.

4. **Merchant Coupon `maxDiscount` Currency Mismatch (Fixed)**
   - **Previous Behavior:** `POST /api/merchant/coupons` defaulted `maxDiscount` to `50` regardless of currency (too small for `YER` zones).
   - **Fix Applied (`src/server/routes.ts`):** Aligned default `maxDiscount` to `5000` when `currencyCode === 'YER'` (matching `POST /api/admin/coupons`).

5. **Pending Driver Offer Leak Guard (Fixed)**
   - **Previous Behavior:** Pending drivers relied solely on dispatch eligibility exclusion.
   - **Fix Applied (`src/server/routes.ts`):** `GET /api/driver/offers` explicitly returns `{ offers: [] }` unless `drv.verificationStatus === 'APPROVED'`.

6. **Legacy `app_versions` Schema Migration (`src/server/seed.ts`) (Fixed)**
   - **Fix Applied:** Automatically upgrades existing `platform_settings` (`key = 'app_versions'`) from legacy `customerAndroid`/`driverAndroid`/`windowsDesktop` keys into unified `mobileAndroid` (`com.mawasil.app`) and `desktopWindows` (`com.mawasil.desktop`) while preserving custom download URLs.

---

## 4. API Route Groups Summary (121 Total)

| Domain | Prefix | Auth & Role Enforcement | Key Capabilities |
| :--- | :--- | :--- | :--- |
| Health & Public Config | `/api/health`, `/api/public/*` | Public (rate-limited write endpoints like `/public/corporate-inquiry`) | Site config, Yemen delivery zones, stores catalog, store products/reviews, corporate inquiries |
| Authentication & Sessions | `/api/auth/*` | Public login/register + Bearer/Cookie session revocation checks | Scrypt password login (`expectedPortal` enforced), Firebase ID token exchange, Phone OTP, Password Reset, First-run Super Admin claim, Me & Active Sessions |
| Customer Operations | `/api/customer/*`, `/api/orders/:id/messages` | `requireAuth` + `CUSTOMER` / Admin | Profile, Addresses, Favorites, Cart/Checkout + Coupon validation, Order Tracking + Live Driver Coordinates, Reorder, Review, Order Chat, Wallet, Loyalty Points |
| Merchant & Kitchen (KDS) | `/api/merchant/*` | `requireAuth` + `MERCHANT`/`MERCHANT_STAFF`/`ADMIN`/`SUPER_ADMIN` | Multi-branch switcher & creation, Store hours/fees/coords, Categories & Products & Options/Stock CRUD, Order Accept/Reject/Prepare/Ready + Auto-dispatch, KDS, Coupons, Staff & Activity, KYC Uploads, Finance + CSV Export |
| Field Driver | `/api/driver/*` | `requireAuth` + `DRIVER`/`ADMIN`/`SUPER_ADMIN` + `APPROVED` gate | Online/Offline toggle, GPS & Offline Batch Sync, Timed Dispatch Offers (Accept/Reject), Active Deliveries (Pickup/On-the-Way/Delivered with OTP & Photo Proof), Earnings/Wallet/Reviews, KYC Uploads |
| Operations Admin | `/api/admin/*` | `requireAuth` + `ADMIN`/`SUPER_ADMIN` | Overview KPIs, Live Ops map feed, Orders & Manual Driver Reassign & Status Override, Merchant/Driver/KYC Doc Verification, Customer Wallet Adjustments, Platform Coupons, Delivery Zones CRUD, Platform Settings, Support Tickets, Finance/Settlements/Refunds/CSV, Audit Logs |
| System Admin | `/api/sysadmin/*` | `requireAuth` + `SUPER_ADMIN` | DB latency/table stats & WS client count, Active Sessions revoke, Failed Login & System Error logs, Service Providers config, Maintenance Mode toggle, Scheduled Jobs execution, SHA-256 JSON Backups create/verify, App Versions manager |
| Uploads & Notifications | `/api/uploads`, `/api/notifications/*`, `/api/support/*` | `requireAuth` | Base64 image/KYC file upload stored in `uploaded_assets`, Notification read/push token, Customer/Driver/Merchant Support Tickets |
