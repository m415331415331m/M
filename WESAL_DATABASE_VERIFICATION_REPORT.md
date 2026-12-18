# WESAL Database Verification Report

- **Engine**: Cloud SQL PostgreSQL (`drizzle-orm` + `pg`)
- **Schema Totals (queried live via `npx tsx`)**: **53 tables**, **121 indexes** (`src/db/schema.ts`).
- **Key Verified Row Counts** (snapshot prior to final ephemeral E2E test):
  - `users`: 28 | `customers`: 10 | `drivers`: 2 | `couriers`: 2 | `merchants`: 8
  - `stores`: 8 | `categories`: 12 | `products`: 21 | `delivery_zones`: 6
  - `coupons`: 3 (`WESAL15`, `MAWASIL15`, `YEMEN500`) | `promotions`: 2
  - `orders`: 2 | `order_items`: 2 | `payments`: 2 | `commissions`: 2
  - `wallets`: 6 | `documents`: 2 | `courier_locations`: 4 | `driver_locations`: 1
  - `driver_assignments`: 4 | `notifications`: 33 | `status_history`: 10
  - `audit_logs`: 27 | `login_attempts`: 20 | `sessions`: 16 | `support_tickets`: 1
  - `roles`: 7 | `permissions`: 7 | `role_permissions`: 15 | `profiles`: 7
  - `platform_settings`: 5 | `scheduled_jobs`: 2 | `staff_activity_logs`: 4 | `system_errors`: 4
  - Empty operational tables (`0` rows): `biometric_credentials`, `branches`, `carts`, `deliveries`, `favorites`, `inventory`, `order_messages`, `order_status_history`, `otp_verifications`, `push_tokens`, `refunds`, `reviews`, `settlements`, `store_staff`, `system_backups`, `uploads`, `wallet_transactions`.
- **Query Hardening**: Replaced full-table scan `db.select().from(users)` in `POST /api/auth/forgot-password` with parameterized SQL `regexp_replace` lookup + `.limit(1)`.
