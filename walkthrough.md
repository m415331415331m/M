# WESAL Full Audit & Hardening Walkthrough

This walkthrough summarizes verified engineering fixes, live security/sync proofs, browser visual verification, build sizing (`< 250 MB`), and remaining external blockers for **وِصَال | WESAL**.

## Verification Results
- **Automated Tests (`npx --yes tsx --test`)**: **17/17 PASS** (`0` failed, `0` skipped, `13.76 s`).
- **Build Size**: Local `/tmp/WESAL-Web-Production.tar.gz` = **`1.8 MB`** (`dist/` = `2.9 MB`). Workspace dropped from `322 MB` to `309 MB` after deleting `backups/` (`13 MB`).
- **GitHub Release `v2.4.0-13` (Run `#13`, commit `547ce45`)**: Web `2.71 MB`, Customer APK `56.69 MB` / AAB `38.90 MB`, Driver APK `55.99 MB` / AAB `38.23 MB`, Windows EXE `84.17 MB`. **iOS Customer & Driver IPAs failed step 8 on macOS runner** (non-blocking; raw logs HTTP `403`).
- **Browser Verification (`playwright-cli` Chromium)**: Verified `/`, `/downloads`, `/company`, `/merchant` & `/admin` (Desktop-only gates), mobile `390×844` (`scrollW: 390, clientW: 390, overflow: false`), and RTL side drawer opening cleanly from the right with `0` console errors / `0` warnings.

# Security Summary
- Hardened CORS (`server.ts`): removed `origin === 'null'`, allowed `X-Idempotency-Key`.
- Added security headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` (`/api`), and prod `Strict-Transport-Security`.
- Added upload sandboxing (`Content-Security-Policy: default-src 'none'; sandbox` on `GET /api/uploads/:filename`).
- Bounded in-memory rate limiter (`MAX_KEYS = 10_000`, expired-entry pruning, `Retry-After`) + scoped `40/min` auth limiter.
- Replaced full-table `users` scan in `POST /api/auth/forgot-password` with parameterized SQL `regexp_replace` lookup + `.limit(1)`.
- Added `isSafeDocumentUrl()` validation (`http(s)` / `/api/uploads/` only) on KYC document endpoints and neutralized CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).

## PoC Verification
- `OPTIONS /api/orders` → `Access-Control-Allow-Headers` includes `X-Idempotency-Key`.
- `GET /api/health` (`Origin: null`) → `Access-Control-Allow-Origin: null` (absent).
- Duplicate `POST /api/customer/orders` with `X-Idempotency-Key` → HTTP `201` then HTTP `200` (`sameId: true`, `deduplicated: true`).
- `POST /api/uploads` (valid 1×1 PNG) → `201`; `GET /api/uploads/:filename` → `200` with `Content-Security-Policy: default-src 'none'; sandbox` & `nosniff`.
- `POST /api/uploads` (disguised `<script>` PNG) → `415`; `GET /api/uploads/%2e%2e%2f%2e%2e%2fetc%2fpasswd` → `400`.
- `GET /api/admin/dashboard` (unauthenticated) → `401`; `POST /api/auth/login` (wrong password) → `401`.
- `POST /api/auth/forgot-password` (formatted phone) → `200` via parameterized SQL query.
