# Security Summary

## Scope & Threat Model
- **System Covered**: Express + TypeScript backend (`server.ts`, `src/server/routes.ts`, `src/server/routesEnterpriseAddons.ts`, `src/server/wsHub.ts`, `src/server/security.ts`), dual-mode Web portals (`src/lib/webPortalMode.ts`), and Desktop renderer entry.
- **Trust Boundaries**:
  - Public customers vs. authenticated Merchants/KDS, Drivers, Admins, and `SUPER_ADMIN`.
  - Browser Web origins (`CORS`) and unauthenticated `/api/auth/*` endpoints (rate-limited).
  - WebSocket push rooms (`user:<id>`, `role:<role>`, `merchant:<id>`, `order:<id>`).
  - Concurrent mutation races on single-driver order claims and financial refund triggers.

## Fixed Vulnerabilities & Hardening Applied
1. **Admin User Management Privilege Escalation, Hash Exposure & Stale Sessions (`src/server/routes.ts` — `PATCH /api/admin/users/:id`)**
   - Stripped `passwordHash` from the JSON response payload using explicit safe column projection.
   - Blocked non-`SUPER_ADMIN` actors from promoting any account to `SUPER_ADMIN` (`403`) or modifying an existing `SUPER_ADMIN` account (`403`).
   - Blocked administrators from deactivating their own active session (`400`).
   - Enforced immediate revocation of active sessions whenever a user is suspended/deactivated (`isActive = false`) so existing tokens fail immediately with `401`.
2. **Self-Registration Role Tampering (`src/server/routes.ts` — `POST /api/auth/register`)**
   - Enforced strict role validation rejecting privileged self-registration (`ADMIN`, `SUPER_ADMIN`, `OPS_MANAGER`) with `403`.
3. **Permissive Wildcard CORS (`server.ts`)**
   - Replaced wildcard fallback with explicit origin allowlist validation matching configured `APP_URL`, `localhost` dev origins, and approved Electron/mobile schemes—never returning `Access-Control-Allow-Origin: *`.
4. **Driver Offer Claim Concurrency Race & Deadlock Hazard (`src/server/routes.ts` — `POST /api/driver/offers/:id/accept`)**
   - Reordered transaction locking to canonical deadlock-free order: inspect offer -> atomically claim `orders` row (`WHERE status = 'READY_FOR_PICKUP' AND driver_id IS NULL`) -> update winning `driver_assignments` row (`ACCEPTED`) and expire sibling offers (`EXPIRED`) -> broadcast `driver:offer_expired` so competing drivers drop stale cards immediately.
5. **Cross-Portal Order Sync Gap & Duplicate Refund Protection (`src/server/routesEnterpriseAddons.ts`)**
   - Fixed `POST /api/admin/orders/:id/override-status` to include the customer `userIds` in `wsHub.broadcast('order:status_changed', ...)` so customer apps reflect operator status overrides immediately.
   - Verified atomic refund status transitions (`FAILED -> REFUND_PENDING -> REFUNDED`) rejecting duplicate concurrent settlement attempts cleanly.
6. **Smart Dispatch SQL Offer Hygiene & Cross-Store Isolation (`src/server/dispatchService.ts` & `src/server/routes.ts`)**
   - Hardened `getDriverLatestOffers` SQL query with an `INNER JOIN orders` enforcing `orders.status = 'READY_FOR_PICKUP'`, `orders.driverId IS NULL`, `driver_assignments.status = 'OFFERED'`, and `expiresAt > NOW()` so accepted, rejected, expired, or reassigned offers cannot reappear after reconnect/resync.
   - Enforced `ADMIN`/`SUPER_ADMIN` RBAC on `/api/admin/dispatch/*` routes and verified cross-merchant isolation (`403 Forbidden`) across real PostgreSQL store assignments.

## Residual Risk & Dependency Audit
- Executed `bun audit` (v1.4.5):
  - **0 Critical / High** vulnerabilities.
  - **1 Moderate** dev-only advisory: `drizzle-kit > esbuild <=0.24.2` (`GHSA-67mh-4wv8-2f99`, dev-server SSRF issue not shipped in production runtime bundle).
- **Rate Limiter Storage**: `/api/auth/*` uses in-memory per-process buckets (`40` req / `60s`), suitable for single-instance deployment; horizontal multi-instance scaling will require Redis-backed rate limiting.

## PoC Verification

All security, concurrency, and smart dispatch Proof-of-Concept assertions were executed against the running Express + PostgreSQL + WebSocket server (`npm run test:ci` 31/31 + 4 live integration suites = **35 / 35 PASSED**):

- `src/server/securityAudit.test.ts` (**PASSED**):
  - Verified unauthenticated requests return `401` and customer tokens attempting admin endpoints return `403`.
  - Verified self-registration with elevated roles (`ADMIN` / `SUPER_ADMIN`) is rejected (`403`).
  - Verified `PATCH /api/admin/users/:id` never returns `passwordHash` (`res.passwordHash === undefined`), blocks `ADMIN` from elevating to or mutating `SUPER_ADMIN` (`403`), blocks self-deactivation (`400`), and invalidates active bearer tokens of deactivated users on their very next request (`401`).
  - Verified CORS preflight does not reflect wildcard `*`.
- `src/server/realtimeAndConcurrency.test.ts` (**PASSED**):
  - Verified authenticated WebSocket `ping -> pong` heartbeat, scoped isolation (`customer2` does not receive `customer1` order events), and `resync -> resync:ack` recovery.
  - Verified checkout `Idempotency-Key` deduplication returns the identical `order.id`.
  - Executed `Promise.all` competing driver acceptance from two active drivers on the same `READY_FOR_PICKUP` order: strictly `[200, 409]`, winning assignment marked `ACCEPTED`, losing sibling marked `EXPIRED`, and losing driver WebSocket receives `driver:offer_expired`.
  - Verified failed payment refund flow `FAILED -> REFUND_PENDING -> REFUNDED` rejects duplicate refund execution.
- `src/server/smartDispatchAndRealStores.test.ts` (**PASSED**):
  - Verified real PostgreSQL stores (`qasr-saba-royal-kitchen`, `aden-harbor-seafood-grill`, etc.) and confirmed absence of fabricated `"حرفي"` entries.
  - Verified stale GPS (`lastLocationAt` 45m old), offline drivers, and unapproved drivers (`NOT_VERIFIED`) are excluded with accurate diagnostic codes in `/api/admin/dispatch/overview`.
  - Verified driver reject cascade, offer expiry sweep cascade, `AUTO`/`MANUAL` non-conflicting mode switching, `DISPATCH_NO_ELIGIBLE_DRIVER` admin alerts, accepted offer permanent removal across WebSocket `resync`, OTP delivery, partial refund capping, and cross-store `403` isolation.
- `tests/e2e_ecosystem.test.ts` (**PASSED**): Full ecosystem E2E suite passed cleanly.
- **Playwright Chromium Live Inspection (`playwright-cli`)**: Verified `/` storefront and `/admin` Dispatch Control Center (fixed React Hooks order bug caught during login transition -> re-verified `0` console errors, `0` horizontal overflow, RTL `right: 390` drawer flush anchoring, and `Escape` dismissal).

