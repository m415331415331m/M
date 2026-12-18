# WESAL Changelog (Audit & Final Fix Pass — 2026-12-18)

### Fixed
- **Sync**: Accepted `X-Idempotency-Key` in CORS `Access-Control-Allow-Headers` (`server.ts`) and order creation (`src/server/routes.ts:1472`).
- **Security**: Removed `origin === 'null'` from CORS; added `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY` (`/api`), and prod `HSTS` (`server.ts`).
- **Security**: Added `Content-Security-Policy: default-src 'none'; sandbox` to `GET /api/uploads/:filename` (`src/server/routesUploadsAndAuthExtra.ts`).
- **Security / Perf**: Replaced full-table `users` scan in `POST /api/auth/forgot-password` with parameterized SQL `regexp_replace` lookup + `.limit(1)`.
- **Security**: Bounded rate limiter Map (`MAX_KEYS = 10_000`), added expired-window pruning, namespace buckets, `Retry-After` header (`src/server/rateLimit.ts`), and `40/min` auth limiter (`server.ts`).
- **Security**: Added `isSafeDocumentUrl()` validation for merchant & driver KYC documents; neutralized CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`); renamed CSV export filenames to `wesal-*` (`src/server/routesEnterpriseAddons.ts`).
- **Mobile**: Fixed customer dropoff longitude check in `apps/mawasil-driver/src/screens/DriverWorkspace.tsx:743`.
- **UI/UX**: Fixed mobile `390×844` header clipping & horizontal overflow, aligned RTL hero zone `<select>` chevron with Lucide `ChevronDown`, wrapped `/downloads` file sizes in `dir="ltr"` (`src/portals/CustomerWebsiteApp.tsx`).
- **Cleanup**: Removed unused `backups/` (`13 MB`) directory from workspace.

### Changed
- Upgraded Customer & Driver React Native side drawers with RTL/LTR opening side, complete tab links, and active state highlighting.
- Rebranded remaining user-facing `MAWASIL` / `مواصل` strings to `WESAL` / `وِصَال` in `src/core/i18n.ts`, `AdminPortalApp.tsx`, `SystemAdminApp.tsx`, `MerchantPortalApp.tsx`, and `routes.ts` comment; updated coupon hint to seeded `WESAL15`.
- Expanded `.env.example` with non-secret placeholder keys for DB and optional external services.
