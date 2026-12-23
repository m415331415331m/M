# WESAL Pre-Build Risk Audit Report

## Preflight Gate Result
`npm run preflight -- --check-live-api`: **21 PASSED, 0 FAILED, 0 WARNINGS**

## Defects Found & Eliminated Before Release
1. **`scripts/ci-verify-android-fonts.mjs` contained TypeScript syntax in a `.mjs` file** — would have crashed Android CI font verification with `SyntaxError: Unexpected token 'export'`. Rewritten as pure JS ESM and verified by unit tests.
2. **`src/core/notificationRules.ts` imported `computeLocationAgeMinutes` & `estimatePickupEtaMinutes` from `./geo.ts` instead of `./dispatchEngine.ts`** — fixed import path; root `tsc --noEmit` now passes with 0 errors.
3. **`normalizeRoleCode` missing legacy `COURIER` alias** — normalized to `DRIVER`.
4. **Fire-and-forget `void dispatchDomainNotification(...)` race conditions across server routes** — converted to `await dispatchDomainNotification(...)` across `routes.ts`, `routesEnterpriseAddons.ts`, `routesUploadsAndAuthExtra.ts`, `dispatchService.ts`, and `routesInAppCalls.ts` so notifications commit deterministically before HTTP responses return.
5. **`notificationRules.test.ts` rule names & mandatory push opt-out test** — aligned to exact rule keys (`DISPATCH_FAILED_ALERT`, `PROMO_OFFER_ANNOUNCED`, `ORDER_PREPARING`).
6. **`MerchantPortalApp.tsx` & `AdminPortalApp.tsx` missing `notification:preferences_updated` WS handler** — wired to sync sound alert state in real time across tabs/devices.
7. **Stale mobile build directories** — removed `dist-web`/`dist-native`/`dist-ci` from Customer & Driver apps.

## TypeScript Monorepo Audit
- Root (`tsconfig.json`): `PASS (0 errors)`
- Desktop (`tsconfig.json` & `tsconfig.electron.json`): `PASS (0 errors)`
- Customer Mobile (`tsconfig.json`): `PASS (0 errors)`
- Driver Mobile (`tsconfig.json`): `PASS (0 errors)`
