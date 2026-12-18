# WESAL Progress Log

- **Audit & Rebrand**: Audited backend, security, DB, mobile apps, desktop config, CI/CD release `v2.4.0-13`, and Keeta benchmarks. Rebranded all remaining user-facing `Mawasil`/`مواصل` labels to `وِصَال` / `WESAL` and updated coupon hint to seeded `WESAL15`.
- **Security & Sync Fixes**: Fixed `X-Idempotency-Key` CORS + route mismatch, eliminated full-table user scan on `forgot-password`, added KYC `fileUrl` scheme validation, neutralized CSV formula injection, bounded rate limiter + added auth limiter & `Retry-After`, removed `origin === 'null'` from CORS, added security headers + upload CSP sandbox.
- **Mobile & Web UI Polish**: Fixed Driver app `deliveryLng` check, upgraded both RN side drawers (RTL/LTR flip, full tabs, active state highlight), fixed mobile `390×844` header clipping & overflow, aligned RTL hero `<select>` chevron, fixed LTR download size display.
- **Build & Test Verification**: Deleted `backups/` (`13M`); local web archive = `1.8 MB`; `17/17` unit+E2E tests PASS; live security PoCs PASS; Playwright Rounds 1–2 (`0` console errors, `0` warnings, `overflow: false` on mobile).
- **Documentation**: Generated all 30 mandatory audit/verification reports + `walkthrough.md`.
