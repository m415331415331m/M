# WESAL Notification Engine Architecture

## Overview
WESAL uses a single, centralized, role-authorized, PostgreSQL-backed real-time notification engine across all 5 surfaces (Customer Web/Mobile, Merchant Web/Desktop, Driver Mobile, Admin Web/Desktop).

## Core Modules
1. **`src/core/notificationRules.ts`** — Pure rule matrix (41 domain event types), role authorization (`isRecipientRoleAuthorized`), `COURIER -> DRIVER` normalization, preference filtering vs mandatory bypass (`shouldDeliverInAppOrPush`), lock-screen PII redaction (`sanitizeLockScreenPushText`), and GPS-aware smart ETA/delay evaluation (`evaluateOrderEtaAndDelay`).
2. **`src/server/notificationEngine.ts`** — Transactional dispatcher (`dispatchDomainNotification`), idempotency deduplication, multi-device read sync (`markNotificationReadSynced`, `markAllNotificationsReadSynced`), push outbox queuing & retry processor (`processPendingNotificationOutbox`), and 60s smart delay sweep (`sweepSmartDelayAlerts`).
3. **`src/server/wsHub.ts`** — Authenticated WebSocket fan-out delivering `notification:created`, `notification:read`, and `notification:preferences_updated` to all connected devices of the authorized recipient.
4. **`src/server/externalProviders.ts`** — FCM / APNs / Web Push adapters with explicit missing-provider reporting (`BLOCKED_NO_PROVIDER`) and token deactivation on `NotRegistered`.
5. **UI Surfaces:** `src/components/PortalNotificationsDrawer.tsx`, `src/portals/CustomerWebsiteApp.tsx`, `src/portals/MerchantPortalApp.tsx`, `src/portals/AdminPortalApp.tsx`, Desktop `AdminWorkspace.tsx` / `MerchantWorkspace.tsx` / `App.tsx`, Mobile `CustomerWorkspace.tsx` & `DriverWorkspace.tsx`.

## Reliability Guarantees
- All HTTP mutation routes **strictly `await dispatchDomainNotification(...)`** before sending responses (fixing earlier race conditions discovered in Scenarios 6 and 8).
- `POST /api/notifications/:id/read` strictly enforces ownership and returns HTTP `404` when unowned or nonexistent.
- Schema startup checks `information_schema.columns` before issuing DDL to avoid PostgreSQL ownership errors (`42501`).
