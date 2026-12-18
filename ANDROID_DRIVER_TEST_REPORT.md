# ANDROID Driver Test Report

- **Package**: `com.wesal.driver` (`apps/mawasil-driver/`)
- **CI Release Build (`v2.4.0-13`, Run `#13`)**: **PASS**
  - `WESAL-Driver.apk`: **`55.99 MB`** (`58,708,118` bytes)
  - `WESAL-Driver.aab`: **`38.23 MB`** (`40,081,819` bytes)
- **Code & API Fixes Applied This Session**:
  - Fixed customer dropoff map longitude bug in `DriverWorkspace.tsx:743` (`Number.isFinite(ord.deliveryLng)` instead of mistakenly testing `ord.deliveryLat`).
  - `X-Idempotency-Key` header aligned with server CORS & order endpoints.
  - Upgraded side drawer (`radar`, `tasks`, `earnings`, `account`, RTL/LTR opening side, active highlight, backdrop close).
  - Backend `POST /api/driver/documents` now validates `fileUrl` against unsafe schemes (`400` on invalid URLs).
- **Local Container Limitation**: Physical Android GPS/camera/background-location testing remains **NOT_TESTED** on hardware.
