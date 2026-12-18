# ANDROID Customer Test Report

- **Package**: `com.wesal.customer` (`apps/mawasil-customer/`)
- **CI Release Build (`v2.4.0-13`, Run `#13`)**: **PASS**
  - `WESAL-Customer.apk`: **`56.69 MB`** (`59,444,890` bytes)
  - `WESAL-Customer.aab`: **`38.90 MB`** (`40,787,480` bytes)
- **Code & API Fixes Applied This Session**:
  - `X-Idempotency-Key` header now accepted by backend CORS & `POST /api/customer/orders` (verified live `201` → `200`, `deduplicated: true`).
  - Side drawer upgraded in `CustomerWorkspace.tsx` (`flexDirection: isAr ? 'row' : 'row-reverse'`, all 4 tabs `home`/`cart`/`orders`/`account`, active highlight, backdrop close & accessible label).
- **Local Container Limitation**: Linux container does not have Android SDK/Gradle emulator; physical device runtime verification (push notifications, camera, biometrics, drawer gesture) remains **NOT_TESTED** on hardware.
