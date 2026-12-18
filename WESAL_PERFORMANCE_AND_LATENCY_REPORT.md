# WESAL Performance and Latency Report

- **Measured Live Endpoints (`http://localhost:3000`, warm PostgreSQL)**:
  - `GET /api/health` → `200 OK` in **`19.4 ms`**
  - `GET /api/public/stores` (8 stores) → `200 OK` in **`95.2 ms`**
- **Frontend Asset Size**:
  - Built `dist/` directory: **`2.9 MB`**
  - Packaged `WESAL-Web-Production.tar.gz`: **`1.8 MB`** (local clean archive) / **`2.71 MB`** (CI Release `v2.4.0-13`)
- **Automated Test Execution Timing**:
  - All 16 unit tests + full E2E lifecycle (`tests/e2e_ecosystem.test.ts`): **`13.76 s`** total (`12.15 s` E2E against live DB).
- **Optimizations Applied**:
  - Eliminated full-table `users` scan on `POST /api/auth/forgot-password`.
  - Pruned expired keys from in-memory rate limiter (`MAX_KEYS = 10_000`).
  - Dynamic `vite` import in `server.ts` keeps production runtime lean.
