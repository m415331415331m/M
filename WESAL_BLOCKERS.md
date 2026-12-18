# WESAL Blockers Register

| ID | Blocker | Impact | Root Cause | Required Action / Owner |
|---|---|---|---|---|
| BLK-001 | iOS Customer & Driver IPA builds missing from `v2.4.0-13` | Cannot ship iOS `.ipa` | GitHub Actions Run `#13` step 8 failed on macOS runner; raw logs return HTTP `403` without repo admin token | Repo admin: inspect step 8 logs & configure Apple Developer signing/provisioning |
| BLK-002 | Live road traffic layer & external geocoding | ETAs use Haversine + prep time only | `GOOGLE_MAPS_API_KEY` not configured in environment | Ops: supply `GOOGLE_MAPS_API_KEY` |
| BLK-003 | Closed-app native push notifications (FCM/APNs) | Only in-app/WS notifications fire | `FCM_SERVER_KEY` & APNs certs not configured | Ops: supply FCM/APNs credentials |
| BLK-004 | External SMS OTP, SMTP email reset & card payment gateway | Falls back to support tickets & COD/Wallet | `SMS_API_KEY`, `SMTP_*`, `PAYMENT_GATEWAY_SECRET` not configured | Ops: supply provider keys |
| BLK-005 | Physical device QA for Android/iOS/Windows | Native hardware behaviors untested locally | Linux web container has no Android/iOS emulator or Windows OS | QA: run smoke tests on real Android, iOS & Windows 10/11 devices |
| BLK-006 | Dev-only advisory `GHSA-67mh-4wv8-2f99` (`esbuild <=0.24.2`) | Low / dev-only (`drizzle-kit` transitive dep) | Upstream dependency version in `drizzle-kit` | Upgrade `drizzle-kit` in future maintenance window |
