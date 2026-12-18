# WESAL Regression Log

| Check | Before Fixes | After Fixes | Regression? |
|---|---|---|---|
| `compile_applet` | PASS | **PASS** | No |
| Core unit tests (dispatch, geo, order, pricing, releases) | 16/16 PASS | **16/16 PASS** | No |
| `tests/e2e_ecosystem.test.ts` | PASS | **PASS** (`12.15 s`) | No |
| `X-Idempotency-Key` order deduplication | Broken (ignored header & blocked CORS) | **PASS** (`201` → `200`, `deduplicated: true`) | Fixed |
| Mobile `390×844` horizontal overflow & header cart clip | Broken (clipped `(0`) | **PASS** (`scrollW: 390, clientW: 390, overflow: false`) | Fixed |
| Hero zone `<select>` chevron in RTL | Misaligned native arrow | **PASS** (crisp Lucide `ChevronDown` at `end-3`) | Fixed |
| `GET /api/uploads/:filename` sandbox header | Missing CSP sandbox | **PASS** (`default-src 'none'; sandbox`) | Fixed |
| Disallowed CORS `Origin: null` | Allowed | **PASS** (rejected, no ACAO header) | Fixed |
| `MAWASIL15` coupon backwards compatibility | Seeded & tested | Preserved & untouched | No |
