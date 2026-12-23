# WESAL Delay Detection & Alerts Report

## Architecture
A 60-second server sweep (`notificationSweepTimer` in `server.ts`) executes `sweepSmartDelayAlerts()` and `processPendingNotificationOutbox()` continuously.

## GPS-Aware Smart ETA Evaluation (`src/core/notificationRules.ts`)
- Imports `calculateDistanceKm` from `./geo.ts` and `computeLocationAgeMinutes` + `estimatePickupEtaMinutes` from `./dispatchEngine.ts`.
  - *(Fixed import mismatch discovered by `tsc --noEmit` & `npm run test:ci` during verification.)*
- Evaluates four distinct real delay causes:
  1. `KITCHEN_PREP`: Order stuck in `PENDING`/`ACCEPTED`/`PREPARING` >5 min past prep budget.
  2. `NO_DRIVER_WAITING`: Order `READY_FOR_PICKUP` with no eligible nearby drivers (`etaUncertain=true`).
  3. `GPS_STALE`: Assigned/en-route driver GPS older than `maxLocationAgeMinutes` (default `15m`, `etaUncertain=true`).
  4. `DRIVER_ROUTE`: Fresh GPS but SLA exceeded by >=5m while in transit.
- Escalation tiers: `WARN_5M` -> `ALERT_10M` -> `CRITICAL_20M`.
- Cooldown & escalation logic (`shouldTriggerDelayAlertWithEscalation`) suppresses duplicate alerts at the same tier during cooldown while allowing immediate escalation to a higher tier.

## Verification
- Pure unit tests (`src/core/notificationRules.test.ts`): **9/9 PASS** covering `KITCHEN_PREP`, `NO_DRIVER_WAITING`, `GPS_STALE`, `DRIVER_ROUTE`, and cooldown escalation.
- Live integration Scenario 18 (`notificationsComprehensive.test.ts`): **PASS** — real DB kitchen-prep delay detected and alerted customer, merchant, and admin.
