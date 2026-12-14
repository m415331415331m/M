# MAWASIL GOLD Security Architecture

1. **Session-Backed & Cryptographic Authentication**: Auth endpoints issue session-tracked tokens backed by PostgreSQL (`sessions` table) with scrypt password hashing (`salt:hash`) and immediate per-session revocation, alongside optional Firebase Auth ID token verification (`src/middleware/auth.ts`).
2. **RBAC & Strict Isolation**: Order state transitions verify `validateOrderTransition(from, to, roleCode)`. Merchant mutations enforce store ownership (`merchant.ownerUserId === user.id`). Admin operations require `ADMIN` or `SUPER_ADMIN`; SysAdmin diagnostics require `ADMIN`/`SUPER_ADMIN`.
3. **Authenticated WebSockets (`src/server/wsHub.ts`)**: Connections require a valid Bearer/session token (rejects with `4001` otherwise) and broadcast only to authorized role/user/order rooms.
4. **Secure File Uploads (`src/server/routesEnterpriseAddons.ts`)**: Enforces MIME allowlist + binary magic-byte header verification (PNG/JPEG/PDF) and 5 MB size cap.
5. **Financial & Idempotency Integrity**: Server-side transactions compute subtotals, coupons, wallet debits, commissions, and deduplicate duplicate checkout requests via `idempotencyKey`.
6. **Electron Isolation (`apps/mawasil-desktop/src/main.ts`)**: Enforces `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` with safe IPC export/print/notify bridges.
