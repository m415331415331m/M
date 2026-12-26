# WESAL Engineering & Security Verification Walkthrough

## Verification Tag Key
- `VERIFIED_CROSS_PLATFORM`: Verified across live backend API, database persistence, real browser UI (`playwright-cli`), and cross-client typechecks/unit tests.
- `VERIFIED_BACKEND_ONLY`: Verified directly against the live HTTP API & PostgreSQL transactions.
- `VERIFIED_PRODUCTION`: Verified via strictly read-only `GET` requests against `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`.
- `BLOCKED_EXTERNAL`: Requires external native toolchains (Android Gradle SDK / Apple Xcode macOS / Electron NSIS builder) or external CI publish secrets to emit new binary packages.

---

# Security Summary

1. **Private Upload RBAC & Ownership Enforcement (`VERIFIED_CROSS_PLATFORM`)**:
   - Fixed unauthenticated public exposure of uploaded KYC documents (`MERCHANT_KYC`, `DRIVER`, `ORDER_POD`, `TICKET`) in `/src/core/uploadAccess.ts` and `/src/server/routesUploadsAndAuthExtra.ts`.
   - Public catalog entity types (`PRODUCT`, `STORE_LOGO`, `STORE_BANNER`) remain cacheable publicly (`Cache-Control: public, max-age=86400`), whereas sensitive entity types require authenticated ownership, admin/super-admin role, or verified order participant membership and emit `Cache-Control: private, no-store` plus `X-Content-Type-Options: nosniff`.
   - Client image URLs across `AdminPortalApp.tsx`, `SystemAdminApp.tsx`, and mobile apps route through `appendUploadTokenUrl` (`src/core/uploadAccess.ts`) so authorized previews continue working seamlessly with Bearer authentication.

2. **Privilege Escalation Prevention & Session Revocation (`VERIFIED_CROSS_PLATFORM`)**:
   - Added `POST /api/admin/users/:id/reset-password` with strict role hierarchy protection: non-`SUPER_ADMIN` administrators are blocked (`403`) from resetting `SUPER_ADMIN` passwords.
   - Password resets immediately revoke all existing `sessions` rows for the target account (`revokedAt = now()`), immediately invalidating previously issued Bearer tokens (`401`).
   - Wired UI reset-password triggers and copyable temporary-password banners cleanly into both Web (`src/portals/AdminPortalApp.tsx`) and Desktop (`apps/mawasil-desktop/renderer/src/components/AdminWorkspace.tsx`).

3. **Stored XSS Prevention in Document Preview (`VERIFIED_BACKEND_ONLY`)**:
   - `GET /api/documents/:id/content` escapes HTML characters in `doc.fileName` and metadata before rendering fallback preview HTML and enforces `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`.

4. **Strict Environment Isolation & Secret Hygiene (`VERIFIED_CROSS_PLATFORM`)**:
   - Added `src/core/runtimeEnv.ts` distinguishing `DEVELOPMENT` vs `PRODUCTION` in `/api/health` without exposing credentials, and cleaned `/.env.example` placeholders.

5. **Concurrency & Financial Integrity Guards (`VERIFIED_BACKEND_ONLY`)**:
   - Atomic database row locking and optimistic status guards enforce `[200, 409]` single-winner driver dispatch offer acceptance (`POST /api/driver/offers/:id/accept`) and prevent double payout settlements (`POST /api/merchant/payout-request`, `POST /api/driver/payout-request`, `PATCH /api/admin/finance/settlements/:id`).

---

## PoC Verification

### PoC 1: Private KYC Upload vs Public Catalog Upload Access Control (`VERIFIED_BACKEND_ONLY`)
Raw verification run against `http://127.0.0.1:3000`:
```json
[POC_1_PRIVATE_UPLOAD_RBAC] {
  "privateUrl": "/api/uploads/8a03c8e1-c854-4893-a714-7c6e804154b5.png",
  "unauthenticated": 401,
  "wrongUser": 403,
  "owner": 200,
  "ownerCacheControl": "private, no-store",
  "admin": 200,
  "publicProductUrl": "/api/uploads/c8e4a858-c94f-4c55-93cc-33c203a99388.png",
  "publicUnauth": 200,
  "publicCacheControl": "public, max-age=86400"
}
```

### PoC 2: SuperAdmin Privilege Guard, Session Revocation & Wallet Profile Hydration (`VERIFIED_BACKEND_ONLY`)
Raw verification run against `http://127.0.0.1:3000`:
```json
[POC_2_PASSWORD_RESET_RBAC_AND_SESSION] {
  "adminResettingSuperAdmin": 403,
  "adminResettingCustomer": 200,
  "oldSessionStatusAfterReset": 401,
  "tempPasswordLogin": 200,
  "hydratedWalletBalance": "0.00"
}
```

### PoC 3: Stored XSS Payload Escaping & CSP Header on `/api/documents/:id/content` (`VERIFIED_BACKEND_ONLY`)
Raw verification run against `http://127.0.0.1:3000` with malicious filename `"><script>alert(1)</script>.png`:
```json
[POC_3_DOCUMENT_XSS_PROTECTION] {
  "status": 200,
  "csp": "default-src 'none'; style-src 'unsafe-inline'",
  "containsRawScriptTag": false
}
```

### Cross-Platform End-to-End Business & Concurrency Flow (`VERIFIED_CROSS_PLATFORM`)
```json
[E2E_CROSS_PLATFORM_FLOW_OK] {
  "storeId": 127,
  "productId": 135,
  "orderId": 335,
  "doubleAcceptRaceStatuses": [200, 409],
  "deliveredStatus": 200,
  "merchantNetAvailableBeforePayout": 8500,
  "merchantSettlementStatus": "PAID",
  "merchantNetAvailableAfterPayout": 0,
  "driverWalletBeforePayout": 800,
  "driverSettlementStatus": "PAID",
  "driverWalletAfterPayout": "0.00",
  "adminDashStatus": 200,
  "merchantNotifsCount": 7
}
[BASELINE_DB_INTACT] {
  "users": "12",
  "stores": "2",
  "products": "7",
  "orders": "2",
  "settlements": "1"
}
```

### Real Browser Rendering & Runtime Health Check (`VERIFIED_CROSS_PLATFORM`)
- Tested desktop (`1440x900`) routes `/`, `/stores`, `/downloads`, `/company`, `/merchant`, `/admin`, `/sysadmin` and mobile (`390x844`) routes `/`, `/stores` using `playwright-cli`.
- Horizontal overflow (`scrollWidth > clientWidth`): `false` on every checked desktop and mobile route.
- Browser console errors & warnings: `0` errors, `0` warnings.
- Arabic RTL (`dir="rtl"`) and English LTR toggle (`dir="ltr"`, `lang="en"`) verified interactively on `/sysadmin`, plus dark mode verified visually.
