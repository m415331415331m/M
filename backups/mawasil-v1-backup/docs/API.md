# MAWASIL Central REST & WebSocket API (`src/server/routes.ts`)

## Public Endpoints
- `GET /api/health` — Service health probe
- `GET /api/public/catalog` — Approved merchants, branches, categories, products, inventory, promotions, active coupons
- `POST /api/public/quote` — Server-side cart subtotal, distance delivery fee, coupon validation, and total calculation
- `GET /api/public/live-overview` — Aggregated orders, fleet coordinates, branches, and settings
- `GET /api/public/orders/:orderNumber/track` — Live order status timeline and assigned courier coordinates
- `POST /api/public/contact` — Creates a persisted support ticket

## Protected Endpoints (`Authorization: Bearer <Firebase ID Token>`)
- `GET /api/auth/me` — Verifies Firebase ID token and atomically syncs `profiles`
- `POST /api/auth/preferred-lang` — Persists `ar` / `en` preference
- `POST /api/onboarding/merchant` & `POST /api/onboarding/courier` — Partner registration + document record
- `POST /api/customer/addresses`, `POST /api/customer/orders`, `POST /api/customer/orders/:id/review`
- `POST /api/orders/:id/transition` — Role-authorized order state machine transition + WebSocket broadcast
- `GET /api/merchant/workspace`, `POST /api/merchant/products`
- `POST /api/courier/availability`, `POST /api/courier/location`
- `GET /api/admin/overview`, `POST /api/admin/merchants/:id/verify`, `POST /api/admin/couriers/:id/verify`, `POST /api/admin/coupons`, `POST /api/admin/refunds`, `POST /api/admin/settings`

## Real-Time WebSocket (`/ws`)
Broadcasts `order:created`, `order:status_changed`, `courier:location_updated`, and `catalog:updated`.
