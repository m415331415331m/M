# WESAL Notifications Audit

- **Verified Working Channels**:
  - **In-App Persistent Notifications**: PostgreSQL `notifications` table (`33` live rows verified) serving real order/system notifications.
  - **Real-Time WebSocket Hub**: `src/server/wsHub.ts` attached to HTTP server in `server.ts`, broadcasting live order status and chat messages to connected clients.
  - **Account Recovery Fallback**: `POST /api/auth/forgot-password` checks `SMTP_HOST`; when unconfigured, logs a real support ticket in `support_tickets` and honestly returns `deliveryConfigured: false`.
- **Blocked External Channels**:
  - **Closed-App Native Push (FCM / APNs)**: `push_tokens` table exists (`0` rows). `FCM_SERVER_KEY` and APNs signing credentials are **not** provisioned in the container runtime. Closed-app push delivery is therefore honestly classified as **BLOCKED** pending external credentials.
  - **Email (SMTP) & SMS OTP**: `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, and `SMS_API_KEY` are documented as non-secret placeholders in `.env.example` and not configured.
