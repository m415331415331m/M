# MAWASIL Central PostgreSQL Database (`src/db/schema.ts`)

## Normalized Tables (30 Tables)
1. **RBAC**: `roles`, `permissions`, `role_permissions`, `profiles`
2. **Customers**: `customers`, `addresses`, `carts`, `reviews`, `notifications`, `support_tickets`
3. **Merchants & Catalog**: `merchants`, `branches`, `categories`, `products`, `inventory`
4. **Couriers & Compliance**: `couriers`, `documents`, `courier_locations`
5. **Orders & Logistics**: `orders`, `order_items`, `order_status_history`, `deliveries`
6. **Finance & Marketing**: `payments`, `refunds`, `commissions`, `settlements`, `coupons`, `promotions`
7. **Governance**: `audit_logs`, `platform_settings`

## Integrity & Migrations
- Managed via Drizzle ORM (`drizzle-orm/pg-core`) and Drizzle Kit (`src/db/drizzle.config.ts`).
- All multi-table mutations (order placement, status transitions, product + inventory creation, merchant onboarding, financial refunds) execute inside PostgreSQL `db.transaction(...)` blocks.
