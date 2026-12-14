# MAWASIL Build Status

| Module | Path | Status | Verification |
| :--- | :--- | :--- | :--- |
| Central PostgreSQL Schema | `src/db/schema.ts` | Applied | Verified 30 tables in Cloud SQL |
| Central REST & WS API | `server.ts`, `src/server/routes.ts` | Implemented | Protected by Firebase Auth + RBAC |
| Core Logic Engines | `src/core/*.ts` | Implemented | 11/11 unit tests passing |
| Web Portals & Maps | `src/components/*.tsx` | Implemented | TypeScript, Vite build, browser check |
| Android Customer App | `apps/customer-mobile/` | Configured | Expo + EAS APK build config ready |
| Android Courier App | `apps/courier-mobile/` | Configured | Expo + GPS permissions + EAS APK ready |
| Windows Desktop App | `apps/desktop/` | Configured | Electron + NSIS builder config ready |
