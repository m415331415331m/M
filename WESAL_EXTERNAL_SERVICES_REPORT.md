# WESAL (وِصَال) — External Services & Gateway Integration Report

- **Audit Date (UTC):** 2026-12-19
- **Implementation Module:** `src/server/externalProviders.ts`
- **Status:** `PARTIAL` (Real production transport code implemented and locally tested; live third-party credentials `BLOCKED` pending owner env secrets)

---

## 1. Service-by-Service Implementation & Verification Matrix

| Service | Code Implementation (`src/server/externalProviders.ts`) | Route Integration | Local Verification | Production Status |
|---|---|---|---|---|
| **HTTP SMS / OTP Gateway** (Twilio & Generic HTTPS Bearer Gateway) | `dispatchSmsOtp()` — posts `application/x-www-form-urlencoded` to Twilio or `application/json` to `HTTPS SMS_GATEWAY_URL` with 8s timeout | `POST /api/auth/otp/request` (`src/server/routesUploadsAndAuthExtra.ts`): returns honest `501` if `SMS_API_KEY` unset, `502` on upstream failure | Guardrail unit test `PASS` (returns `{ configured: false }` cleanly without mock keys) | `BLOCKED` (needs `SMS_API_KEY` + `TWILIO_ACCOUNT_SID` or `SMS_GATEWAY_URL`) |
| **SMTP Transactional Email** (STARTTLS `:587` & Implicit TLS `:465` + `AUTH LOGIN`) | `dispatchSmtpEmail()` — zero-dependency Node `net`/`tls` client with UTF-8 MIME Base64 Subject & fallback ticket logging | `POST /api/auth/forgot-password` (`src/server/routesUploadsAndAuthExtra.ts`): sends real SMTP reset code when configured, logs support ticket fallback otherwise | **Real local socket `net.createServer` test `PASS`** (`EHLO -> AUTH LOGIN -> MAIL FROM -> RCPT TO -> DATA -> QUIT`) | `BLOCKED` (needs `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`) |
| **FCM Push Notifications** (`push_tokens` DB -> Firebase Cloud Messaging) | `dispatchFcmPushToUsers()` — queries active `push_tokens` from PostgreSQL and dispatches high-priority notifications via `fcm.googleapis.com/fcm/send` | Wired non-blockingly into `notifyDriverOffer` (`dispatchService.ts`), order creation/status (`routes.ts`), KYC & support replies (`routesEnterpriseAddons.ts`) | Guardrail unit test `PASS`; DB `push_tokens` storage tested in E2E | `BLOCKED` (needs `FCM_SERVER_KEY`) |
| **SysAdmin Provider Diagnostics** | `GET /api/sysadmin/providers` (`src/server/routesSysAdmin.ts`) | Exposes boolean flags only (`gatewayConfigured`, `fcmServerKeyConfigured`, `smtpHostConfigured`) — never exposes secrets | TypeScript & lint `PASS` | `PASS` |
| **Online Payment Gateway** | Order pricing & wallet COD/Wallet ledger implemented | `POST /api/orders` supports COD & Wallet settlement | Full E2E ledger check `PASS` | `BLOCKED` (no live card gateway merchant secret configured) |
| **Maps & Routing** | Web Leaflet/OSM + mobile Haversine & route interpolation (`src/core/dispatch.ts`) | Operational in Web, Customer, Driver, Desktop | Unit & browser E2E `PASS` | `PASS` (OSM default); Commercial Google Maps key optional (`GOOGLE_MAPS_API_KEY`) |
