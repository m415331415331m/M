# MAWASIL GOLD — Zero-Downtime Data & Schema Migration Plan

## 1. Guiding Principles
- Never drop production user, store, order, driver, wallet, or audit records.
- Retain legacy v1 tables (`profiles`, `branches`) alongside unified tables (`users`, `stores`, `drivers`, `wallets`, `wallet_transactions`, `sessions`, `audit_logs`) for non-destructive continuity.
- All schema changes remain additive and idempotent via Drizzle Kit (`drizzle.config.ts`).

## 2. Entity Continuity & Mapping
- **Identities (`profiles` -> `users`)**: Unified `users` supports both email/password (`password_hash`) and Firebase UID (`uid`), linked to `roles` (`CUSTOMER`, `DRIVER`, `MERCHANT`, `MERCHANT_STAFF`, `ADMIN`, `SUPER_ADMIN`).
- **Stores (`branches` -> `stores`)**: Multi-branch stores belong to `merchants` with `delivery_zones`, real Yemen currency defaults (`YER`), `commission_rate_bps`, and `accepted_payment_methods_json`.
- **Financial Integrity (`wallets`, `wallet_transactions`, `orders`)**:
  - Every `CUSTOMER` and `DRIVER` user has a deterministic 1:1 `wallets` row created on registration or via `ensureWalletForUser`.
  - Delivery earnings (`type = 'EARNING'`, `reference_type = 'ORDER'`, `reference_id = orderNumber`) and COD collections (`type = 'CASH_COLLECTED'`) are written inside the same PostgreSQL transaction that atomically transitions `orders.status` from `ON_THE_WAY` to `DELIVERED`, guarded against duplicate execution.
- **Sessions & Security (`sessions`, `password_reset_tokens`, `otp_verifications`)**:
  - Server-side JTI revocation allows instant per-device session invalidation from Mobile, Web, and Desktop System Admin.
  - One-time reset and OTP codes are stored strictly as SHA-256 hashes (`code_hash` / `token_hash`) with strict expiration windows.

## 3. Rollout & Verification Sequence
1. Verify existing backup snapshot in `backups/mawasil-gold-pre-sync-2026-12-14.tar.gz` and database backup trigger in Desktop System Admin (`/api/sysadmin/backups/create`).
2. Run `drizzle-kit push` / schema sync only after non-destructive column verification.
3. Execute automated integrity suite (`src/core/*.test.ts` + `tests/e2e_ecosystem.test.ts`) to confirm order transitions, pricing math, dispatch scoring, RBAC guards, and wallet consistency.
