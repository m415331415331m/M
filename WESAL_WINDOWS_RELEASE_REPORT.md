# WESAL (وِصَال) — Windows Desktop Release Report

> **Release Version**: `v2.4.0-13`  
> **Platform**: Windows x64 (Windows 10 / 11)  
> **Packaging Engine**: Electron + Vite + NSIS Installer (`WESAL-Desktop-Setup.exe`)  

---

## 1. Product Scope & Architecture
The **WESAL Desktop Console** is an enterprise-grade Windows application designed for merchants, kitchen staff, operations dispatchers, and system administrators. Under WESAL's isolated multi-application architecture, administrative and merchant tools run exclusively on Windows Desktop, completely separated from the public customer web storefront.

- **Included Workspaces**:
  1. **Merchant Portal & KDS**: Real-time order queue with audio chimes (`AudioContext`), prep timers, SLA late indicators, branch CRUD, inventory, and staff permissions.
  2. **Operations Dispatch Center**: Live map telemetry, auto/semi-auto/manual driver assignment, order re-assignment, and dispatch decision logs.
  3. **Finance & Settlements**: Payout ledger, commission tracking, refund approvals, and CSV financial report exports.
  4. **System Administration Console**: Live server resource monitoring (CPU/RAM RSS), SHA-256 database backup creation & verification, error logs viewer, and emergency maintenance mode toggle (`503`).

---

## 2. Build & Packaging Verification
- **Installer Format**: Nullsoft Scriptable Install System (NSIS) generating `WESAL-Desktop-Setup.exe`.
- **Localization**: Bilingual setup wizard supporting Arabic (`ar_SA`) and English (`en_US`).
- **Package Size**: **84.17 MB** (`88,258,162` bytes) — fully compliant with the < 250 MB size budget constraint.
- **Security & RBAC**: Enforces strict desktop login gates (`expectedPortal: 'DESKTOP'`) rejecting customer and driver credentials with structured `ADMIN_ACCOUNT_DESKTOP_ONLY` 403 errors.
- **Build Status**: **PASSED** in GitHub Actions Workflow Run `#13`.
