# WESAL Notification Regression Tests Report

## Actual Executed Test Results (2026-12-22)

### 1. Offline CI Suite (`npm run test:ci`)
- **Result:** `49/49 PASS, 0 FAIL` (duration ~3.5s)
- Includes `src/core/notificationRules.test.ts` (9/9 PASS), `orderEngine.test.ts`, `pricingEngine.test.ts`, `dispatchEngine.test.ts`, `geo.test.ts`, `networkResilience.test.ts`, `webPortalMode.test.ts`, `compressionAndProviders.test.ts`, `githubReleases.test.ts`, `prebuildRiskAudit.test.ts` (including obfuscated `res/oI.ttf` SFNT verification).

### 2. Live Notification Suite (`src/server/notificationsComprehensive.test.ts`)
- **Result:** `22/22 Scenarios PASS (23/23 tests PASS, 0 FAIL)`
- Scenarios verified end-to-end against real PostgreSQL & WebSocket:
  1. Order creation notifies merchant & admin with real-time WS
  2. Merchant accepts & prepares order -> customer notified
  3. Merchant marks ready & dispatch sends offer/assign alert to driver
  4. Driver milestones (`PICKED_UP` -> `ON_THE_WAY` -> `DELIVERED`) notify customer
  5. Order chat message notifies non-sender party
  6. Customer cancellation notifies merchant *(fixed missing `await` race)*
  7. Support ticket creation alerts admins & admin reply alerts author
  8. Admin wallet credit notifies target user *(fixed missing `await` race)*
  9. Admin merchant verification triggers `MERCHANT_VERIFICATION_STATUS`
  10. Driver payout request alerts Admin
  11. Five failed login attempts trigger mandatory `SECURITY_LOGIN_ALERT`
  12. Preferences suppress optional chat while mandatory security bypasses
  13. Cross-role auth blocks CUSTOMER from `DRIVER_OFFER_CREATED`
  14. Idempotency key deduplicates duplicate notifications
  15. Reading a notification syncs `notification:read` to all connected devices
  16. Category filtering & accurate `unreadCount`
  17. Cross-user read isolation returns HTTP 404
  18. Smart delay sweep detects `KITCHEN_PREP` delay
  19. Push outbox honestly reports `BLOCKED_NO_PROVIDER` without `FCM_SERVER_KEY`
  20. Push outbox retries transient `503` and deactivates `NotRegistered` tokens
  21. `GET /api/admin/notifications/health` returns real counts & rejects non-admin roles
  22. `POST /api/notifications/read-all` zeroes `unreadCount`

### 3. Live Realtime & Concurrency (`src/server/realtimeAndConcurrency.test.ts`)
- **Result:** `1/1 PASS, 0 FAIL`

### 4. Live Smart Dispatch & Real Stores (`src/server/smartDispatchAndRealStores.test.ts`)
- **Result:** `1/1 PASS, 0 FAIL`

**Grand Total Executed:** `74/74 PASS, 0 FAIL`
