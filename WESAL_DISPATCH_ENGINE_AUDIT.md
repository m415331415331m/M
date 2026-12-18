# WESAL Dispatch Engine Audit

- **Core Logic**: `src/core/dispatchEngine.ts` (`selectBestDriverForOrder`) + server orchestration `src/server/dispatchService.ts`.
- **Eligibility Rules Verified**:
  1. Excludes rejected/timed-out driver IDs during reassignment (`excludedDriverIds`).
  2. Requires `isOnline === true`.
  3. Requires KYC `verificationStatus === 'APPROVED'`.
  4. Enforces max concurrent load cap (`activeOrderCount < 2`).
  5. Enforces zone matching when both store and driver have assigned zones.
  6. Rejects drivers with missing real GPS coordinates (`currentLat == null || currentLng == null`).
  7. Enforces branch `deliveryRadiusKm` via Haversine (`isWithinDeliveryZone`).
  8. Ranks candidates by lowest `activeOrderCount`, then shortest `distanceKm`.
  9. Assigns configurable offer expiry window (default `90` seconds).
- **Unit Test Evidence (`npx --yes tsx --test src/core/dispatchEngine.test.ts`)**: **3/3 PASS** (`picks closest online approved driver`, `skips excluded/rejected drivers`, `ignores drivers without real GPS coordinates`).
- **Order State Machine (`src/core/orderEngine.ts`)**: **3/3 PASS** enforcing authorized transitions across `CUSTOMER`, `DRIVER`, `MERCHANT`, `MERCHANT_STAFF`, `ADMIN`, `SUPER_ADMIN`.
