# WESAL End-to-End Verification Report

## Automated Test Suite (`npx --yes tsx --test`)
Executed after all backend/core edits against live server & PostgreSQL:
- **Total**: `17` | **PASS**: `17` | **FAIL**: `0` | **Skipped**: `0` | **Duration**: `13.76 s`
- Passing files:
  - `src/core/dispatchEngine.test.ts` (3/3)
  - `src/core/geo.test.ts` (4/4)
  - `src/core/orderEngine.test.ts` (3/3)
  - `src/core/pricingEngine.test.ts` (4/4)
  - `src/server/githubReleases.test.ts` (2/2)
  - `tests/e2e_ecosystem.test.ts` (1/1 — full enterprise security, Yemen config & order lifecycle, `12.15 s`)

## Live Security & Sync PoC Verification
- `X-Idempotency-Key` CORS preflight + duplicate `POST /api/customer/orders`: **`201` → `200`**, `sameId: true`, `deduplicated: true`.
- `Origin: null` CORS rejection: verified absent `Access-Control-Allow-Origin`.
- Security headers: `nosniff`, `X-Frame-Options: DENY` (`/api`), `strict-origin-when-cross-origin`.
- Upload validation: valid PNG `201` + GET `200` with `Content-Security-Policy: default-src 'none'; sandbox`; disguised `<script>` `415`; encoded traversal `400`.
- `POST /api/auth/forgot-password`: parameterized normalized SQL lookup `200`.

## Browser E2E Visual Check (`playwright-cli` Chromium)
- Verified `/`, `/downloads`, `/company`, `/merchant` (gate), `/admin` (gate), mobile `390×844` home & RTL side drawer.
- Zero console errors, zero console warnings, zero horizontal overflow on mobile.
