# WESAL Startup and Connection Resilience Audit

- **Production Server Optimization (`server.ts`)**: `vite` is dynamically imported only when `!isProd`, keeping production startup lightweight and avoiding dev tooling overhead.
- **Database & Health Warmth**:
  - `GET /api/health` returned HTTP `200` in **`19.4 ms`**.
  - `GET /api/public/stores` returned HTTP `200` with `8` stores in **`95.2 ms`**.
- **Client API Resilience**: `src/lib/apiClient.ts` and mobile clients (`apps/mawasil-customer/src/api/client.ts`, `apps/mawasil-driver/src/api/client.ts`) use typed requests, timeout handling, and retry logic for transient failures.
- **Payload & Query Efficiency**:
  - Eliminated full-table `users` scan in `POST /api/auth/forgot-password` (`src/server/routesUploadsAndAuthExtra.ts`), replacing it with parameterized normalized SQL `regexp_replace` lookup + `.limit(1)`.
  - Rate limiter (`src/server/rateLimit.ts`) is now bounded (`MAX_KEYS = 10_000`) with expired-entry pruning to prevent unbounded memory growth under load.
- **Pagination**: Store orders, activity logs, wallet transactions, and reviews endpoints enforce explicit SQL `.limit()` caps (`30`–`300`).
