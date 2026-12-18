# WESAL Offline Queue and Real-Time Sync Audit

- **Critical Sync Bug Found & Fixed (`X-Idempotency-Key`)**:
  - **Root Cause**: Mobile apps (`apps/mawasil-customer/src/api/client.ts:258` and `apps/mawasil-driver/src/api/client.ts:297`) send header `X-Idempotency-Key`. Previously `server.ts` CORS `Access-Control-Allow-Headers` only allowed `Idempotency-Key`, and `src/server/routes.ts:1472` only read `req.headers['idempotency-key']`.
  - **Fix Applied**:
    1. Added `X-Idempotency-Key` to `Access-Control-Allow-Headers` in `server.ts`.
    2. Updated `src/server/routes.ts:1472` to read `body.idempotencyKey || req.headers['idempotency-key'] || req.headers['x-idempotency-key']`.
  - **Live Verification**:
    - CORS preflight `OPTIONS /api/orders` returned `Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, Idempotency-Key, X-Idempotency-Key`.
    - Duplicate `POST /api/customer/orders` with identical `X-Idempotency-Key` returned HTTP **`201`** first and HTTP **`200`** second with `sameId: true`, `deduplicated: true` (Order `MW-2026-951783`).
- **Real-Time Transport**: WebSocket hub (`src/server/wsHub.ts`) pushes order lifecycle updates and per-order chat events in real time without polling overload.
- **Offline Batch GPS**: Driver extended portal supports queued GPS update submission via `POST /api/driver/location` / batch routes once connectivity resumes.
