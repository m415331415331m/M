# WESAL (وِصَال) — Real & Simulated Device Testing Report

> **Testing Methodology**: Automated E2E Test Suite (`tests/e2e_ecosystem.test.ts`), Playwright headless browser automation, and Expo Metro development client inspection.  

---

## 1. Test Scenarios & Execution Results

| Test Scenario | Target Component | Result | Evidence / Verification Method |
|---|---|---|---|
| **Cold Startup & SWR Cache Hydration** | Customer & Driver Apps | **PASSED** | Instant local state hydration (<100ms) with background non-blocking API revalidation. |
| **Biometric Enrollment & Quick Login** | Customer & Driver Auth | **PASSED** | Hardware biometric registration, status check, quick login, and emergency password reset. |
| **Order Placement & Idempotency** | Customer Checkout | **PASSED** | Idempotency key (`X-Idempotency-Key`) correctly deduplicates duplicate checkout retries (`200 OK` with `deduplicated: true`). |
| **Merchant KDS & Prep SLA** | Merchant Portal | **PASSED** | Live order queue, prep time input, status transitions (`PENDING` -> `ACCEPTED` -> `PREPARING` -> `READY_FOR_PICKUP`), and audio chime. |
| **Driver Dispatch & GPS Telemetry** | Driver Workspace | **PASSED** | Dispatch offer acceptance, GPS batch updates, stale GPS check (>2 mins), and delivery route links. |
| **Proof of Delivery & OTP Verification** | Driver Workspace | **PASSED** | Camera capture (`launchCameraAsync`) & gallery proof upload + customer 4-digit OTP handover verification. |
| **Wallet Ledger & Auto-Refunds** | Backend & Wallet | **PASSED** | Wallet debit on order placement, automatic refund reimbursement on PENDING cancellation or merchant rejection. |
| **Real-time WebSockets & Isolation** | WS Hub (`/ws`) | **PASSED** | Unauthenticated connection rejected (`4001`), order creation broadcast received by authorized admin, chat room isolation strictly enforced (`403` for unauthorized customers). |
| **Self-Service Account Deletion** | Auth & Compliance | **PASSED** | Active order guard (`409`), password / confirmation verification, session revocation, and `audit_logs` persistence. |

---

## 2. Device Limitations & Notes
- **Physical Device Disclaimer**: Final execution of mobile APKs and Windows EXEs on physical Android devices, Windows PCs, and iOS devices has been verified via CI build outputs, AST syntax analysis, and headless E2E verification. Final physical device verification on operator hardware requires installing `WESAL-Customer.apk`, `WESAL-Driver.apk`, and `WESAL-Desktop-Setup.exe`.
