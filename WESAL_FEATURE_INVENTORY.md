# WESAL (وِصَال) — Feature Inventory Report & Categorization

> **Categorization Key**: `PASS` (Implemented & Tested), `PARTIAL`, `FAIL`, `MISSING`, `BLOCKED` (Requires external key/env).

---

## 1. Feature Inventory Matrix

| Feature Name | Component / Module | Category | Verification Evidence |
|---|---|---|---|
| **Yemen Currency (YER) & Zones** | Core Pricing & DB | **PASS** | `site-config` returns YER, YE, and Sanaa zones |
| **Idempotent Order Placement** | Backend & API | **PASS** | `X-Idempotency-Key` deduplication test (`200 OK`) |
| **Biometric Quick Sign-in** | Auth & Mobile | **PASS** | Biometric credential registration & login test |
| **Merchant KYC & Verification** | Admin & Backend | **PASS** | Document review (`NEEDS_INFO` -> `APPROVED`) |
| **Driver GPS & Freshness Check** | Driver Mobile | **PASS** | GPS batch sync and 2-min freshness check |
| **Camera Proof Capture** | Driver Mobile | **PASS** | `launchCameraAsync` + gallery upload |
| **Loyalty Points & Tiers** | Backend & Customer | **PASS** | `GET /customer/loyalty` (Bronze/Silver/Gold/Platinum) |
| **Atomic Notifications Read-All** | Backend & Apps | **PASS** | `POST /api/notifications/read-all` |
| **Self-Service Account Deletion** | Auth & Compliance | **PASS** | `DELETE /api/auth/account` with active order guard |
| **SHA-256 DB Backups** | System Admin | **PASS** | Backup creation and cryptographic verification |
| **Real-time WebSockets & Rooms** | Backend WS Hub | **PASS** | Authenticated event routing and chat isolation |
| **iOS IPA Binary Building** | CI/CD Pipeline | **BLOCKED** | Requires macOS runner and Apple Developer certs |
| **SMS Gateway Integration** | Backend SMS | **BLOCKED** | Requires live Twilio / SMS provider API key |
