# MAWASIL GOLD — Unified System Architecture

## 1. Architectural Principle: 3 Unified Client Applications + 1 Central Backend

MAWASIL GOLD follows a strict **three-client + single-source-of-truth backend** enterprise architecture. Every application authenticates against the same central Express + PostgreSQL + WebSocket server (`https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app` in production, `http://localhost:3000` in local dev) without duplicated databases or mocked business state.

| Client Application | Directory / Artifact | Target Audience & Role Routing | Connection Model |
| :--- | :--- | :--- | :--- |
| **1. MAWASIL Unified Android App** | `apps/mawasil-mobile`<br>(`com.mawasil.app`) | **Guests, `CUSTOMER`, `DRIVER`**<br>Server-verified `roleCode` routes the signed-in user automatically into either the Customer Shopping Experience or the Driver Fleet Experience (with KYC Pending Onboarding gate before approval). | Auto-connects via HTTPS (`EXPO_PUBLIC_API_URL` or production URL) with `expo-secure-store` JWT storage. **Zero visible Server URL / host settings UI.** |
| **2. MAWASIL Unified Windows Desktop** | `apps/mawasil-desktop`<br>(`com.mawasil.desktop`) | **`MERCHANT`, `MERCHANT_STAFF`, `ADMIN`, `SUPER_ADMIN`**<br>All store management, KDS, fleet dispatch, KYC review, finance, and system administration operate inside one Windows console strictly separated by server `roleCode`. | Auto-connects to central server + `/ws` real-time hub via Electron shell (`dist-electron/main.js`). **Zero visible Server URL settings on login.** |
| **3. MAWASIL Customer & Visitor Web** | `src/portals/CustomerWebsiteApp.tsx`<br>`src/portals/CorporateWebsiteApp.tsx` | **Public Visitors & Customers Only**<br>Storefront discovery, cart/checkout, order tracking, corporate profile, partner/fleet onboarding info, and official app downloads. | Same-origin `/api/*` + `/ws` hub. **Never renders or links to internal Merchant/Admin/SysAdmin portals.** |
| **4. Central Backend & Ledger** | `server.ts`, `src/server/*`, `src/db/schema.ts`, `src/core/*` | **Authoritative Business Logic & Persistence**<br>Express API (121+ endpoints), Cloud SQL PostgreSQL (52 tables), scrypt password hashing, HMAC-SHA256 revocable sessions, RBAC guards, financial ledger, and isolated WS broadcast hub. | JSON 404 catch-all for `/api/*`, rate limiting (`240 req/min`), magic-byte file upload validation, SHA-256 backup verification. |

## 2. Role-Based Routing & Isolation Matrix

- **Mobile (`apps/mawasil-mobile`)**:
  - Unauthenticated / `CUSTOMER`: Home discovery -> Store Catalog -> Product Options -> Cart & Checkout (`YER` / `COD` / `WALLET`) -> Live Orders & Driver GPS -> Favorites -> Account (Wallet, Addresses, OTP, Sessions, Support, Forgot/Reset Password).
  - `DRIVER` (`verificationStatus !== 'APPROVED'`): Mandatory **Driver Onboarding & Approval Gate** showing live status (`PENDING` / `REJECTED`), KYC Document Upload (`NATIONAL_ID`, `DRIVING_LICENSE`, `VEHICLE_REGISTRATION`), status refresh, and sign-out. Dispatch/Offers remain server-blocked (`403`) until Admin approves.
  - `DRIVER` (`verificationStatus === 'APPROVED'`): Driver Home (Online switch) -> Tasks (Timed Offers & Active Deliveries + OTP/Proof Handover Modal + Order Chat + External Maps) -> Map & GPS (Live GPS + Background `expo-task-manager` + Offline Batch Queue) -> Earnings & Wallet -> Account & KYC.
  - Non-mobile roles (`MERCHANT`, `MERCHANT_STAFF`, `ADMIN`, `SUPER_ADMIN`): Cleanly advised to use **MAWASIL Desktop** and blocked from entering Customer/Driver flows.

- **Desktop (`apps/mawasil-desktop`)**:
  - Unauthenticated: Clean Sign-In (plus first-run Super Admin claim when `/api/auth/admin/bootstrap-status` reports `needsClaim: true`, and Merchant Partner Registration tab).
  - `MERCHANT` / `MERCHANT_STAFF`: Store Orders Queue (Accept/Prep Time/Reject/Ready/Print/Chat), Live KDS Display (SLA timer & sound alert), Products & Options & Stock CRUD, Branches & Store Settings (Map pin + Hours + Temporary Closure), Coupons & Team & KYC Upload, Merchant Finance & Native CSV Save.
  - `ADMIN`: Overview KPIs, Live Ops Map & Driver Telemetry, Orders & Manual Reassign & Admin Override, Merchant/Driver/KYC Approvals, Customers & Wallets Credit/Debit, Platform Coupons, Support Tickets & Official Replies, Finance/Settlements/Refunds & CSV Export, Delivery Zones CRUD, Platform/Regional/Company Settings, Audit Logs.
  - `SUPER_ADMIN`: Full Admin Workspace + **System Administration** (DB latency, WS client metrics, Memory/Uptime, Active Sessions & Revoke, Failed Login Attempts, System Errors Log & Clear, Service Providers Status/Config, Maintenance Mode Toggle, Scheduled Jobs Runner, SHA-256 Backups Create & Verify, App Versions Manager).

- **Web (`src/App.tsx`)**:
  - Storefront routes (`/`, `/stores`, `/categories`, `/store/:slug`, `/product/:id`, `/search`, `/offers`, `/cart`, `/orders`, `/account`, `/support`, `/downloads`, `/faq`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/login`, `/register`, `/forgot-password`).
  - Corporate visitor routes (`/company`, `/about`, `/vision`, `/services`, `/how-it-works`, `/partner`, `/drive`, `/careers`, `/help-center`).
  - Legacy internal management URLs (`/merchant`, `/admin`, `/sysadmin`) render a dedicated **Desktop Console Access Notice** pointing staff to `MAWASIL-Desktop-Setup.exe` on `/downloads` instead of exposing internal portals on the public website.

## 3. Data Flow & Security Invariants

1. **Zero Client-Trusted Pricing**: Checkout (`POST /api/customer/orders`) recomputes item prices, custom option deltas, coupons, zone/distance delivery fees, platform commissions, and driver earnings strictly on the server via `src/core/pricingEngine.ts`.
2. **Financial Atomicity & Reimbursements**: Wallet payments debit atomically inside a DB transaction; Customer cancellations (`PENDING`) and Merchant rejections / Admin cancellations automatically restore product stock and reimburse Wallet balance + mark payments `REFUNDED`. Cumulative refunds enforce strict remaining refundable caps.
3. **Real GPS & Telemetry Only**: No fabricated driver coordinates or mock metrics are returned or synthesized anywhere.
4. **JSON API Error Discipline**: Every unmatched `/api/*` route resolves to an explicit JSON `404` payload instead of falling through to the SPA HTML handler.
