# MAWASIL GOLD Automated Testing

## 1. Unit & End-to-End Suite (`node:test` + `tsx`)
Run all core unit tests and the live end-to-end API/WebSocket/Database suite against port `3000`:
```bash
npx --yes tsx --test src/core/*.test.ts tests/e2e_ecosystem.test.ts
```

### Verified Coverage (`15/15` Passing)
- **Dispatch Engine (`dispatchEngine.test.ts`)**: Nearest online verified driver selection, rejected-driver exclusion, missing GPS filtering.
- **Geo Engine (`geo.test.ts`)**: Haversine distance (`صنعاء`), zone coverage radius, ETA calculation, route interpolation.
- **Order Engine (`orderEngine.test.ts`)**: Deterministic sequential order state transitions, illegal jump rejection, role transition permissions.
- **Pricing Engine (`pricingEngine.test.ts`)**: `YER` distance scaling, percentage/fixed coupon caps, expiration/minimum bounds, refund overdraft guard.
- **End-to-End Ecosystem (`tests/e2e_ecosystem.test.ts`)**:
  - Public Yemen/`YER` configuration and active offers endpoint
  - Unauthenticated WebSocket rejection (`4001`) and room-scoped event isolation
  - File upload MIME + magic-byte validation (`415` on invalid payload)
  - Full Merchant registration + KYC upload + Admin approval + Storefront visibility
  - Wallet top-up, coupon quote, order checkout with idempotency deduplication
  - Merchant KDS preparation, driver offline batch GPS sync, OTP + proof photo delivery
  - Public contact inquiry -> Admin ticket reply, session revocation (`401`), SysAdmin overview, SHA-256 backup create/verify, and maintenance `503` guard
  - Automatic cleanup of all ephemeral test rows and uploaded files in `finally`

## 2. Type Checking & Build Checks
- Root TypeScript & Vite build: `npm run lint` and `npm run build`
- Desktop renderer check & build: `npx tsc -p apps/mawasil-desktop/tsconfig.json --noEmit && npm --prefix apps/mawasil-desktop run build:renderer`
