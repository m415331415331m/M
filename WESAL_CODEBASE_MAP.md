# WESAL (وِصَال) — Codebase Map & Directory Structure

> **Repository Root**: `/`  
> **Backend Framework**: Express.js + Vite middleware in `server.ts`  
> **Database ORM**: Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`)  

---

## 1. Directory Tree & Key Modules

```text
/
├── server.ts                       # Express.js main server entry point with Vite middleware
├── src/
│   ├── core/                       # Pure domain logic & math (dispatchEngine.ts, geo.ts, orderEngine.ts, pricingEngine.ts)
│   ├── db/                         # PostgreSQL schema (schema.ts) & connection pool (index.ts)
│   ├── server/                     # Backend API routes, auth, seed, WebSockets, rate limiting
│   │   ├── routes.ts               # Core API routes (auth, orders, customer, driver, merchant)
│   │   ├── routesEnterpriseAddons.ts # Wallet, loyalty, KDS, finance CSV, search
│   │   ├── routesSysAdmin.ts       # System overview, backups, maintenance mode, error logs
│   │   ├── routesUploadsAndAuthExtra.ts # Biometric auth, file uploads, OTP, sessions, account deletion
│   │   ├── dispatchService.ts      # Automated driver dispatch and offer timeout handling
│   │   ├── wsHub.ts                # Real-time WebSocket hub with role/order room isolation
│   │   ├── rateLimit.ts            # Bounded rate limiting middleware
│   │   └── seed.ts                 # Yemeni initial dataset seeding
│   └── portals/                    # Web Portals & Storefronts
│       ├── CustomerWebsiteApp.tsx  # Public customer web app with bottom nav & dark mode
│       ├── CorporateWebsiteApp.tsx # Corporate landing pages & informational routes
│       ├── MerchantPortalApp.tsx   # Web mirror of Merchant portal
│       ├── AdminPortalApp.tsx      # Web mirror of Operations Admin
│       └── SystemAdminApp.tsx      # Web mirror of System Admin
├── apps/
│   ├── mawasil-customer/           # Mobile Customer App (React Native / Expo)
│   ├── mawasil-driver/             # Mobile Driver App (React Native / Expo + Camera proofs)
│   └── mawasil-desktop/            # Windows Desktop App (Electron + React Renderer)
├── tests/
│   └── e2e_ecosystem.test.ts       # Full 19-stage end-to-end commercial lifecycle test
└── WESAL_*.md                      # Complete suite of technical and release reports
```
