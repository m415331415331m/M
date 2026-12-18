# WESAL Security Audit Report

## Fixed Vulnerabilities & Hardening Applied
1. **CORS `origin === 'null'` removed** (`server.ts`): Rejected live (`Access-Control-Allow-Origin: null` absent). Added `X-Idempotency-Key` explicitly for mobile sync.
2. **Baseline Security Headers** (`server.ts`): Added `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` on `/api`, and `Strict-Transport-Security` when `NODE_ENV=production`.
3. **Upload Serving Sandboxing** (`src/server/routesUploadsAndAuthExtra.ts`): Added `Content-Security-Policy: default-src 'none'; sandbox` on `GET /api/uploads/:filename`. Verified magic-byte check rejects disguised HTML/JS (`415`) and encoded traversal (`400`).
4. **Rate Limiter Memory DoS & Auth Brute-Force Protection** (`src/server/rateLimit.ts`, `server.ts`): Bounded `requestCounts` Map (`MAX_KEYS = 10_000`), added lazy expired-entry pruning, namespace buckets, `Retry-After` header, and stricter `40/min` limiter on `/api/auth/login`, `/api/auth/register`, `/api/auth/forgot-password`, `/api/auth/biometric/login`.
5. **Unauthenticated Full-Table User Scan** (`src/server/routesUploadsAndAuthExtra.ts`): Replaced `db.select().from(users)` in `POST /api/auth/forgot-password` with parameterized SQL `regexp_replace` lookup + `.limit(1)`.
6. **KYC Document URL Validation (Stored XSS Risk)** (`src/server/routesEnterpriseAddons.ts`): Added `isSafeDocumentUrl()` allowing only `http(s)` or relative `/api/uploads/` paths without `..`.
7. **CSV Formula Injection** (`src/server/routesEnterpriseAddons.ts`): `csvEscape()` prefixes values starting with `=`, `+`, `-`, `@`, `\t`, `\r` with `'`.

## Known Low/Dev-Only Advisory
- `esbuild <=0.24.2` (`GHSA-67mh-4wv8-2f99`), nested inside dev-only `drizzle-kit` (not shipped in production bundle).

## Live Unauthenticated & Boundary Checks
- `GET /api/admin/dashboard` (unauth) → **`401`**
- `POST /api/auth/login` (invalid password) → **`401`**
- `POST /api/uploads` (disguised script) → **`415`**
- `GET /api/uploads/%2e%2e%2f%2e%2e%2fetc%2fpasswd` → **`400`**
