# WESAL Dispatch Engine Audit

- **Core Logic**: `src/core/dispatchEngine.ts` (`evaluateDispatchCandidates`, `selectBestDriverForOrder`, `estimatePickupEtaMinutes`, `computeLocationAgeMinutes`) + server orchestration `src/server/dispatchService.ts`.
- **Eligibility Rules Verified**:
  1. Excludes rejected/timed-out driver IDs during reassignment (`PREVIOUSLY_DECLINED_OR_EXPIRED`).
  2. Requires KYC `verificationStatus === 'APPROVED'` (`NOT_VERIFIED`).
  3. Requires `isOnline === true` (`OFFLINE`).
  4. Enforces max concurrent load cap (`activeOrderCount < 2`, `MAX_ACTIVE_TASKS`).
  5. Enforces zone matching when both store and driver have assigned zones (`WRONG_ZONE`).
  6. Rejects drivers with missing GPS coordinates (`MISSING_GPS`), missing timestamp (`NO_RECENT_GPS`), or stale GPS exceeding `maxLocationAgeMins` (`STALE_GPS`, default 15 mins).
  7. Enforces branch `deliveryRadiusKm` via Haversine (`OUT_OF_RADIUS`).
  8. Ranks candidates by lowest `activeOrderCount`, then lowest vehicle-weighted pickup ETA (`MOTORCYCLE`, `BICYCLE`, `CAR`), shortest distance, and highest rating.
  9. Supports persistent `AUTO` (default, 90s offer TTL + background 25s sweep cascade + retry cooldown) and `MANUAL` (queued without auto-offer conflict + `directAssign` Admin control).
- **Driver Offer Hygiene**: `getDriverLatestOffers` enforces `INNER JOIN orders` (`status = 'READY_FOR_PICKUP'`, `driverId IS NULL`, `expiresAt > NOW()`), eliminating zombie offers across reloads/resyncs.
- **Verification Evidence**:
  - `npx tsx --test src/core/dispatchEngine.test.ts`: **5/5 PASS**.
  - `npx tsx --test src/server/smartDispatchAndRealStores.test.ts`: **1/1 PASS** against real PostgreSQL stores (`qasr-saba-royal-kitchen`, `aden-harbor-seafood-grill`) & live WebSockets.
  - `DispatchControlCenter.tsx` & `DesktopDispatchCenter.tsx`: Live Chromium-verified (`0 console errors`).

