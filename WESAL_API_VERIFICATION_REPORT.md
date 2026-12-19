# WESAL (وِصَال) — API Verification Report

> **Audit Date**: 2026-12-18  
> **Base URL**: `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`  

---

## 1. Verified Route Matrix

| Endpoint Route | Method | Access Role | Status | Description |
|---|---|---|---|---|
| `/api/health` | GET | Public | **PASS** | Returns connection status |
| `/api/public/site-config` | GET | Public | **PASS** | Returns Yemen YER config & GitHub release URLs |
| `/api/public/stores` | GET | Public | **PASS** | Returns seeded Yemeni stores showcase |
| `/api/auth/register` | POST | Public | **PASS** | User registration across all roles |
| `/api/auth/login` | POST | Public | **PASS** | Portal-gated login (Customer, Driver, Desktop) |
| `/api/customer/orders` | POST | Customer | **PASS** | Idempotent order placement (`X-Idempotency-Key`) |
| `/api/customer/loyalty` | GET | Customer | **PASS** | Real-time loyalty points & tier calculation |
| `/api/notifications/read-all` | POST | Authenticated | **PASS** | Atomic mark-all-read for notifications |
| `/api/auth/account` | DELETE | Authenticated | **PASS** | Self-service account deletion with active-order guard |
| `/api/sysadmin/backups/create` | POST | Super Admin | **PASS** | SHA-256 database backup generation |
