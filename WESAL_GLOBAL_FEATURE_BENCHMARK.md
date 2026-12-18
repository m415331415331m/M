# WESAL Global Feature Benchmark (Keeta / Meituan / Uber Eats / DoorDash / Talabat)

> Grounded in public Keeta (Saudi Arabia) feature research via web search plus official capabilities of Meituan, Uber Eats, DoorDash, and Talabat compared against verified WESAL code.

| Capability | Reference Platforms | WESAL Status | Gap / Enhancement Notes |
|---|---|---|---|
| **On-time delivery promise & transparent ETA** | Keeta (Saudi Arabia on-time promise), DoorDash, Uber Eats | PARTIAL | WESAL computes real Haversine + prep-time ETA (`src/core/geo.ts`). External live road traffic API & automated late-order voucher compensation policy are not yet wired. |
| **Live GPS tracking & order milestones** | Keeta, Uber Eats, Talabat | PASS | Real 8-step lifecycle (`PENDING` → `DELIVERED`), WebSocket live hub, `courier_locations` & `driver_locations` tables, real Leaflet/map rendering. No fake GPS simulation when driver is offline. |
| **Vouchers, daily deals & welcome offers** | Keeta (strong welcome vouchers/daily deals), Talabat | PASS | Active DB-backed promotions & coupons (`WESAL15`, `YEMEN500`, `MAWASIL15`) surfaced on storefront hero with one-click apply. |
| **Cashless / Wallet + COD multi-payment** | Keeta, Talabat, Uber Eats | PASS (Wallet/COD) / BLOCKED (Card) | Local YER Wallet ledger & COD fully working; external card gateway requires `PAYMENT_GATEWAY_SECRET`. |
| **Multi-city & delivery zone coverage** | Keeta multi-city rollout, Meituan, Talabat | PASS | 6 delivery zones seeded in PostgreSQL with radius validation (`isWithinDeliveryZone`) & zone dropdown filter on storefront. |
| **Multi-vertical stores (Restaurants, Grocery, Pharmacy, Retail)** | Meituan, Talabat, DoorDash | PASS | 8 verified stores across restaurants, groceries, pharmacies & retail, 12 categories, 21 products. |
| **Proof of pickup & delivery (OTP + Photo)** | Uber Eats, DoorDash, Talabat | PASS | Driver modals support photo proof upload (magic-byte validated, CSP sandboxed) + delivery OTP verification. |
| **Merchant Portal + Kitchen Display System (KDS)** | Uber Eats Merchant, DoorDash Tablet, Meituan | PASS | Dedicated KDS & merchant ledger/staff/KYC console packaged inside `WESAL-Desktop-Setup.exe` (`84.17 MB`). |
| **Smart dispatch & reassignment** | Meituan, Uber Eats, DoorDash | PASS | Zone-aware closest approved online driver selection with max active order cap (`< 2`), exclusion on reject, and timeout escalation. |
| **Offline resilience & idempotent sync** | Uber Driver, DoorDash Dasher | PASS | Mobile `X-Idempotency-Key` header now matches server CORS & `routes.ts` dedup (`201` → `200`, `deduplicated: true`). |
| **Native RTL Arabic UX & Side Drawer** | Talabat, Keeta | PASS (Web) / IMPLEMENTED (Mobile) | Web `390x844` drawer opens right in RTL, closes on backdrop click, zero horizontal overflow; mobile drawers upgraded with active highlights & LTR/RTL flipping. |
| **Closed-app native push notifications (FCM/APNs)** | All global leaders | BLOCKED | Backend `push_tokens` table ready; requires production `FCM_SERVER_KEY` & APNs certificates. |
