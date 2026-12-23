# WESAL Notification Delivery & Retry Report

## Channels & Sync Behavior
1. **In-App + PostgreSQL Persistence:** Every authorized notification is saved atomically with optional `idempotencyKey` deduplication.
2. **WebSocket Real-Time Fan-Out:** Instant delivery of `notification:created`, `notification:read`, and `notification:preferences_updated` across all active Web, Desktop, and Mobile sessions for the same user.
3. **External Push Outbox (`FCM` / `APNs` / `WebPush`):**
   - When `FCM_SERVER_KEY` / `APNS_*` secrets are absent, outbox jobs are recorded **honestly** as `BLOCKED_NO_PROVIDER` (never faked as delivered).
   - Transient failures (`503`/timeout) transition to `RETRY_SCHEDULED` with exponential backoff and retry cleanly using deterministic idempotency keys (`${retryKey}:fcm`).
   - Invalid/unregistered tokens (`NotRegistered`) are automatically deactivated (`isActive = false`).

## Admin Health Visibility
- Live endpoint `GET /api/admin/notifications/health` (Admin/SuperAdmin only) exposes exact `pending`, `sent`, `failed`, `blockedNoProvider`, `activePushTokens`, and provider key status (`FCM`, `APNs`, `WebPush`).
- Rendered directly in both **Web Admin Portal** (`AdminPortalApp.tsx`) and **Desktop Admin Workspace** (`AdminWorkspace.tsx`).

## External Provider Blockers (Honest Status)
- **FCM Push Delivery:** `BLOCKED` until `FCM_SERVER_KEY` is configured in production environment.
- **APNs Push Delivery:** `BLOCKED` until `APNS_KEY_ID`, `APNS_TEAM_ID`, and `APNS_PRIVATE_KEY` are configured.
