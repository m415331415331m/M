# WESAL API Keys and Secrets Audit

> **Zero secret values, passwords, tokens, or private keys are printed or stored in this report.**

| Variable Name | Purpose | Declared in `.env.example` | Runtime Status | Action Required |
|---|---|---|---|---|
| `GEMINI_API_KEY` | Optional Gemini API server usage | Yes | Not needed for core marketplace | Optional |
| `APP_URL` | Hosted applet public URL | Yes | Set by runtime | Managed by host |
| `SESSION_SECRET` | HMAC session signing secret | Yes | Managed server-side | Ensure strong random value in prod |
| `SQL_HOST` / `SQL_USER` / `SQL_PASSWORD` / `SQL_DB_NAME` | Cloud SQL PostgreSQL connection | Yes | Injected by runtime | Verified connected |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | Transactional email & password reset | Yes | Not configured | Provision for email OTP/reset |
| `SMS_API_KEY` | SMS OTP delivery gateway | Yes | Not configured | Provision for live SMS OTP |
| `PAYMENT_GATEWAY_SECRET` | Card payment gateway integration | Yes | Not configured | Provision for online card checkout |
| `GOOGLE_MAPS_API_KEY` | Live traffic & geocoding API | Yes | Not configured | Provision for live road traffic ETA |
| `FCM_SERVER_KEY` | Firebase Cloud Messaging native push | Yes | Not configured | Provision (+ APNs cert) for closed-app push |
| `GITHUB_TOKEN` | Repo admin CI log inspection | Yes | Not configured in container | Optional (CI logs read HTTP `403` publicly) |

- **Secret Hygiene Check**: `.env.example` contains only empty/placeholder values. No hardcoded credentials were introduced in our fixes.
