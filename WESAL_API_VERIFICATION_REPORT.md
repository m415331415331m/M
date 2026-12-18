# WESAL API Verification Report

> All tests executed live against `http://localhost:3000` connected to PostgreSQL after applying all backend fixes and restarting the server.

| Method & Endpoint | Test Case | Expected | Actual | Result |
|---|---|---|---|---|
| `GET /api/health` | Liveness & DB check | `200` | `200` (`19.4 ms`) | PASS |
| `GET /api/public/stores` | Public store catalog | `200` | `200` (`95.2 ms`, 8 stores) | PASS |
| `GET /api/public/site-config` | Storefront config | `200` | `200` (via Chromium network log) | PASS |
| `GET /api/public/zones` | Delivery zones | `200` | `200` (via Chromium network log) | PASS |
| `GET /api/public/offers` | Active promotions/coupons | `200` | `200` (via Chromium network log) | PASS |
| `GET /api/auth/session` | Unauthenticated session | `200` | `200` (via Chromium network log) | PASS |
| `POST /api/auth/register` | New customer registration | `201` | `201` (token returned) | PASS |
| `POST /api/auth/login` | Wrong password | `401` | `401` | PASS |
| `POST /api/auth/forgot-password` | Formatted phone (`+967 771 000 999`) | `200` | `200` (parameterized SQL, honest fallback) | PASS |
| `OPTIONS /api/orders` | CORS preflight w/ `X-Idempotency-Key` | Allows header | Allowed `X-Idempotency-Key` | PASS |
| `GET /api/health` (`Origin: null`) | Disallowed null origin | No ACAO header | `null` (rejected) | PASS |
| `POST /api/customer/orders` | Duplicate `X-Idempotency-Key` | `201` then `200` dedup | `201` → `200`, `sameId: true`, `deduplicated: true` | PASS |
| `GET /api/admin/dashboard` | Unauthenticated access | `401` | `401` | PASS |
| `POST /api/uploads` (valid 1×1 PNG) | Valid magic-byte upload | `201` | `201` | PASS |
| `GET /api/uploads/:filename` | CSP sandbox + nosniff | `200` w/ headers | `200`, `CSP: default-src 'none'; sandbox`, `nosniff` | PASS |
| `POST /api/uploads` (fake PNG `<script>`) | Disguised non-image | `415` | `415` | PASS |
| `GET /api/uploads/%2e%2e%2f%2e%2e%2fetc%2fpasswd` | Encoded traversal | `400` | `400` | PASS |
| Full E2E (`tests/e2e_ecosystem.test.ts`) | Complete lifecycle | PASS | **PASS** (12.15s) | PASS |
