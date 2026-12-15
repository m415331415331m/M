# MAWASIL GOLD — Security Audit Report

## 1. Authentication, Session & Portal Boundary Enforcement
- **Cryptographic Tokens & Scrypt Passwords**: Passwords hashed with `crypto.scryptSync` + per-user random salt and verified with `crypto.timingSafeEqual`. Auth tokens (`HMAC-SHA256` signed JWT-style payloads with `jti`) checked against live `sessions` table rows (`revokedAt IS NULL AND expiresAt > NOW()`).
- **Strict Client-Type Binding (`expectedPortal`)**:
  - `expectedPortal: 'MOBILE'` strictly permits `CUSTOMER` and `DRIVER`; rejects `MERCHANT`, `MERCHANT_STAFF`, `ADMIN`, `SUPER_ADMIN` with `403`.
  - `expectedPortal: 'DESKTOP'` strictly permits `MERCHANT`, `MERCHANT_STAFF`, `ADMIN`, `SUPER_ADMIN`; rejects `CUSTOMER` and `DRIVER` with `403`.
  - `expectedPortal: 'WEB'` strictly permits `CUSTOMER`; rejects staff, merchants, couriers, and admins with `403`.
- **RBAC Fix Verified During Audit**:
  - Tightened `src/server/routesSysAdmin.ts` (`onlySysAdmin`) from `requireRole('ADMIN', 'SUPER_ADMIN')` to `requireRole('SUPER_ADMIN')` so Operations Admins cannot access Maintenance Mode, Session Revocation, System Error logs, or SHA-256 Database Backups.
  - Tightened `GET /api/driver/offers` in `src/server/routes.ts` to return `403` when `driver.verificationStatus !== 'APPROVED'`.
- **Brute-Force Protection & Rate Limiting**: `/api/*` rate-limited (`240 req / 60s`) via `rateLimit.ts`; failed logins logged to `login_attempts` and throttled after 12 failures within 15 minutes.

## 2. Data Isolation, WebSockets & Financial Integrity
- **Tenant & Order Isolation**: Merchant endpoints resolve `resolveMerchantScope` against owned merchants or active `store_staff` rows (`403` on cross-store access). Order chat and tracking verify Customer, Assigned Driver, Store Owner/Staff, or Admin membership (`403` otherwise).
- **WebSocket Authorization**: Unauthenticated handshakes closed with `4001`; socket broadcasts strictly scoped to authorized rooms (`user:{id}`, `store:{id}`, `driver:{id}`, `order:{id}`, `admin:ops`).
- **Authoritative Server Pricing & Atomic Refunds**: All totals, delivery distance fees, coupons, and commissions calculated server-side in PostgreSQL transactions. Customer `PENDING` cancellation, Merchant `REJECT`, and Admin `OVERRIDE_CANCEL` automatically restore Product stock and reimburse Wallet balances.

## 3. Input Validation, File Uploads, CORS & Secret Hygiene
- **Magic-Byte Upload Verification**: `/api/uploads` inspects binary file signatures (`PNG`, `JPEG`, `WEBP`, `PDF`) and enforces size bounds; executable scripts rejected with `415`.
- **CORS Policy (`server.ts`)**: Allows same-origin web, `localhost`/`127.0.0.1`, Electron `file://` (`null` origin with Bearer auth, no wildcard credentials), Capacitor, and `ais-*.run.app` origins; handles `OPTIONS` preflight cleanly (`204`).
- **Static Code Scan**: `grep` across `src/` and `apps/` confirmed zero Server URL input controls, zero `window.alert`/`confirm`/`prompt`, and zero hardcoded API secrets or private keys.
- **SQL Injection Safety**: All queries parameterized through Drizzle ORM (`eq`, `and`, `inArray`, `sql` tagged templates).
