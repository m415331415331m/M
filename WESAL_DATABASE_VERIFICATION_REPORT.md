# WESAL (وِصَال) — Database Verification Report

> **Database Engine**: Cloud SQL PostgreSQL (via Drizzle ORM)  
> **Schema Definition**: `src/db/schema.ts`  

---

## 1. Schema Telemetry
- **Total Tables**: `53` relational tables (`users`, `customers`, `drivers`, `merchants`, `stores`, `products`, `orders`, `order_items`, `wallets`, `wallet_transactions`, `support_tickets`, `audit_logs`, `system_backups`, `biometric_credentials`, etc.).
- **Total Indexes**: `121` optimized indexes supporting fast geospatial and relational lookups.
- **Foreign Key Integrity**: Enforced cascade deletes and relational constraints across all transaction tables.
- **Backup & Recovery**: Cryptographic SHA-256 backup creation (`POST /api/sysadmin/backups/create`) and verification tested successfully in E2E test suite.
