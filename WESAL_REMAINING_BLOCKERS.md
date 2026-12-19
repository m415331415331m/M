# WESAL (وِصَال) — Remaining Blockers & External Requirements

> **Audit Date**: 2026-12-18  

---

## 1. Resolved Blockers (Completed in Current Session)
- ✅ **SWR & Startup Bottlenecks**: Decoupled health checks and flushed offline action queues non-blockingly; fixed unwired memory cache.
- ✅ **End-to-End E2E Lifecycle Verification**: Executed `tests/e2e_ecosystem.test.ts` against live PostgreSQL and WebSockets (`1/1 PASS`).
- ✅ **Loyalty Points & Tier Ledger**: Real API endpoint (`GET /customer/loyalty`) backed by PostgreSQL data.
- ✅ **Atomic Notifications Mark-All-Read**: `POST /api/notifications/read-all` implemented and adopted across all apps.
- ✅ **Self-Service Account Deletion**: `DELETE /api/auth/account` with active order guard (`409`), password verification, and audit logs.
- ✅ **Driver Camera Proof Capture**: Direct camera capture (`launchCameraAsync`) added to pickup and delivery proof modals.

---

## 2. External / Operational Blockers (Require Operator Action)
1. **iOS `.ipa` Binary Generation**:
   - **Reason**: Requires macOS runner (`macos-latest`) and Apple Developer Team signing certificates (`.p12` and provisioning profile).
   - **Action**: Configure Apple secrets in GitHub Actions repository settings.
2. **Third-Party API Secrets**:
   - **Reason**: Production deployment requires live credentials for SMS gateways, SMTP email servers, FCM/APNs push notifications, and payment gateways.
   - **Action**: Populate environment variables in production server (`.env`).
3. **Physical Hardware Installation**:
   - **Reason**: Final live test on physical Android/iOS devices and Windows PCs.
   - **Action**: Sideload `WESAL-Customer.apk`, `WESAL-Driver.apk`, or run `WESAL-Desktop-Setup.exe`.
