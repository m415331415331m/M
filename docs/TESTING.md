# MAWASIL Automated Testing

## Unit Tests (`node:test` + `tsx`)
Run core business logic tests:
```bash
npx --yes tsx --test src/core/geo.test.ts src/core/orderEngine.test.ts src/core/pricingEngine.test.ts
```

### Coverage
- **Geo Engine (`geo.test.ts`)**: Haversine distance, branch delivery zone checks, ETA estimation, route interpolation.
- **Order Engine (`orderEngine.test.ts`)**: Sequential lifecycle validation, invalid state jump rejection, role-based transition authorization.
- **Pricing Engine (`pricingEngine.test.ts`)**: Multi-item + customization subtotals, distance delivery fee scaling, percentage/fixed coupon rules, commission bps, courier earnings, and refund balance guards.
