# WESAL | وِصَال — Security & Runtime Tests Report

- **Target Environment:** Local Express + PostgreSQL + WebSocket server (`http://localhost:3000`) & offline Node test runner (`tsx --test`)
- **Status:** `VERIFIED` (Executed sequentially after final edits with zero mocks in live DB/API suites)

---

## 1. Executed Test Suites & Observed Results

| Test File | Scope Verified | Execution Outcome | Timing |
|---|---|---|---|
| `npm run test:ci` (`src/core/*.test.ts`, `compressionAndProviders.test.ts`, `githubReleases.test.ts`, `prebuildRiskAudit.test.ts`) | Core dispatch/pricing/geo/order/network engines, Brotli/Gzip compression, SMTP provider, GitHub release URLs, Pre-build Risk Audit | **`38 / 38` PASSED** (`0` failed) | `2.56s` |
| `src/server/securityAudit.test.ts` | CORS origin allowlist (no wildcard `*` leak), privilege-escalation block on public signup, `passwordHash` redaction, session revocation, cross-tenant RBAC guards | **`1 / 1` PASSED** (`0` failed) | `1.02s` |
| `src/server/loginResilience.test.ts` | Wrong-password failures do not break or lock out other accounts, valid retry immediately recovers, cross-portal login attempts return uniform non-enumerating errors without leaking account role names | **`1 / 1` PASSED** (`0` failed) | `6.47s` |
| `src/server/realtimeAndConcurrency.test.ts` | WebSocket authentication & heartbeat/resync, tenant/role isolation, idempotent checkout deduplication, competing courier race condition safety | **`1 / 1` PASSED** (`0` failed) | `3.24s` |
| `src/server/smartDispatchAndRealStores.test.ts` | Real PostgreSQL registered stores (no mock stores), AUTO & MANUAL smart dispatch, GPS staleness exclusion, courier offer isolation | **`1 / 1` PASSED** (`0` failed) | `10.05s` |
| `tests/e2e_ecosystem.test.ts` | Full Yemen merchant onboarding, approval, menu creation, zone/fee checkout, idempotency, KDS transitions, driver offer/acceptance, favorites, in-app chat/call rooms, support tickets | **`1 / 1` PASSED** (`0` failed when run sequentially without `127.0.0.1` rate-limiter collision) | `15.51s` |

---

## 2. Live API & Browser Verification Notes

- `node scripts/ci-preflight-verify.mjs --check-live-api`: **21 passed, 0 failed**, including `GET http://localhost:3000/api/health` (`HTTP 200`, `wesal-central-api`, DB connected) and `GET https://mawasil-ultimate-enterprise-ecosystem.ai.studio/api/health` (`HTTP 200`, DB connected).
- Note on Concurrent Suite Runs: Launching all 5 heavy E2E/integration suites concurrently from `127.0.0.1` in parallel worker threads deliberately triggers the API DDoS rate limiter (`HTTP 429`) and races shared courier assignments; sequential execution confirms clean green passes (`5/5` live suites, `100%`).
- Headless Chromium (`playwright-cli` at `1440x900`) rendered `http://localhost:3000` with clean RTL layout, side gold navigation drawer control, storefront filters, and zero unexpected DOM crashes.
