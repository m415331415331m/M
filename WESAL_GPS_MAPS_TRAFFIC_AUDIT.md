# WESAL GPS, Maps & Traffic Audit

- **Core Geo Module**: `src/core/geo.ts` (Haversine distance, zone radius check, prep + travel ETA calculation, route interpolation).
- **Unit Test Results**: `calculateDistanceKm` (Sanaa coords), `isWithinDeliveryZone`, `estimateDeliveryMinutes`, `interpolateRoutePoint` — **4/4 PASS** via `npx --yes tsx --test src/core/geo.test.ts`.
- **Map Component**: `src/components/LiveMap.tsx` renders only real DB coordinates for stores, active orders, and online couriers (`courier_locations: 4`, `driver_locations: 1`).
- **Defect Found & Fixed**:
  - `apps/mawasil-driver/src/screens/DriverWorkspace.tsx:743`: `openExternalMap` checked `ord.deliveryLat ? ord.deliveryLng : 44.2066` instead of checking `ord.deliveryLng`. Fixed to `Number.isFinite(ord.deliveryLat) ? ord.deliveryLat : 15.3694` and `Number.isFinite(ord.deliveryLng) ? ord.deliveryLng : 44.2066`.
- **Traffic Layer Honesty**:
  - `GOOGLE_MAPS_API_KEY` is NOT configured in the container environment. WESAL does **not** fabricate live traffic congestion overlays or fake courier movement when no real GPS/traffic provider is active.
- **External Requirement**: Provision `GOOGLE_MAPS_API_KEY` (or Directions/Traffic provider) in production to enable live traffic-adjusted ETAs and turn-by-turn overlays.
