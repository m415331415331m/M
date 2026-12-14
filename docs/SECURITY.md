# MAWASIL Security Architecture

1. **Cryptographic Authentication**: Protected API routes verify short-lived Firebase ID tokens via `adminAuth.verifyIdToken(token)` on the server (`src/middleware/auth.ts`). Tokens are never persisted in `localStorage`.
2. **RBAC & Ownership Enforcement**: Order transitions check `validateOrderTransition(from, to, roleCode)`. Merchant catalog mutations verify `merchant.ownerProfileId === profile.id` (or `SUPER_ADMIN`). Admin operations require `ADMIN` or `SUPER_ADMIN`.
3. **Parameterized Queries**: All database queries use Drizzle ORM bound parameters against PostgreSQL.
4. **Financial Protection**: Order totals, delivery fees, coupon discounts, commissions, and refund bounds are computed and verified exclusively server-side inside database transactions.
5. **Rate Limiting & Audit Logs**: Sliding-window rate limiting protects `/api/*`, and privileged mutations write immutable entries to `audit_logs`.
6. **Electron Isolation**: `apps/desktop/src/main.ts` enforces `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
