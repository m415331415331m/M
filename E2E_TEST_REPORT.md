# MAWASIL GOLD — End-to-End Test Report (`tests/e2e_ecosystem.test.ts`)

- **Command Executed**: `npx --yes tsx --test src/core/*.test.ts tests/e2e_ecosystem.test.ts`
- **Target Backend**: `http://localhost:3000` + Cloud SQL PostgreSQL (`europe-west1`) + WebSocket `/ws`
- **Result**: **15 / 15 PASSED (0 Failed, 0 Skipped)**

## Verified End-to-End Scenarios
1. **System Health, Unified App Versions & JSON 404**:
   - `GET /api/health` returned `200` (`database: "connected"`).
   - `GET /api/public/site-config` confirmed Yemen localization (`YER` / `YE` / `صنعاء`) and migrated unified version keys `appVersions.mobileAndroid.packageId === "com.mawasil.app"` and `appVersions.desktopWindows.packageId === "com.mawasil.desktop"`.
   - `GET /api/nonexistent-endpoint-test` returned `404` with JSON `{ error, errorAr }` (no SPA HTML leak).
2. **WebSocket Security & Tenant Room Isolation**:
   - Unauthenticated `ws://localhost:3000/ws` rejected immediately with close code `4001`.
   - Customer B authenticated socket verified NOT to receive Customer A's `order:message_created` chat events.
3. **Portal Boundary & Role Isolation (`expectedPortal` & RBAC)**:
   - `SUPER_ADMIN` and `ADMIN` accepted on `expectedPortal: 'DESKTOP'` (`200`), rejected on `MOBILE` (`403`) and `WEB` (`403`).
   - `ADMIN` rejected (`403`) from `SUPER_ADMIN`-only `/api/sysadmin/overview`.
   - `CUSTOMER` accepted on `MOBILE` and `WEB` (`200`), rejected on `DESKTOP` (`403`).
   - `MERCHANT` accepted on `DESKTOP`, rejected on `MOBILE` (`403`) and `WEB` (`403`).
   - `DRIVER` accepted on `MOBILE` (`200`), rejected on `DESKTOP` (`403`).
4. **Hardened Upload Magic-Byte Validation & KYC Gating**:
   - Executable shell script disguised upload rejected with `415 Unsupported Media Type`.
   - Valid PNG KYC document uploaded & linked to Merchant; Admin verified doc + merchant.
   - Pending Driver blocked (`403`) from `/api/driver/availability` and `/api/driver/offers` prior to Admin approval; unlocked (`200`) post-approval.
5. **Full YER Order, Coupon, KDS, Offline Batch GPS, OTP Handover & Refunds**:
   - Admin wallet top-up, coupon creation (`PERCENT` with max discount cap), and duplicate `idempotencyKey` deduplication verified (`200 deduplicated: true`).
   - Merchant KDS progression (`accept` -> `preparing` -> `ready`), automatic driver dispatch offer, accept, per-order chat room ACL (`403` for Customer B), batch GPS sync, and OTP + Proof-of-Delivery completion (`DELIVERED`) verified.
   - Customer `PENDING` cancellation AND Merchant `REJECT` both automatically refunded Customer Wallet balance and restored product stock.
6. **System Admin Backups, Maintenance Mode & Session Revocation**:
   - SHA-256 backup creation + integrity verification passed (`valid: true`).
   - Maintenance mode blocked checkout with `503` while active and restored cleanly afterward.
   - Active session revocation immediately invalidated bearer token (`401`).
   - All ephemeral E2E database rows and uploaded test files cleaned up in `finally`.
