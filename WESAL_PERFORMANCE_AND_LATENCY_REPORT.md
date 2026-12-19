# WESAL Performance & Latency Report — تقرير الأداء وسرعة الاستجابة الفعلي

> Verification Date: 2026-12-18 (Gemini Helium Execution Pass)
> Environment: Local Express + PostgreSQL (`http://localhost:3000`) & Static Source Audit of Mobile/Desktop Apps

## 1. Real Root Causes Found & Fixed
1. **Unwired Mobile SWR Cache (Previous Pass Gap Fixed)**:
   - Audit caught that `memoryGetCache` was previously declared in `apps/mawasil-customer/src/api/client.ts` and `apps/mawasil-driver/src/api/client.ts` but **never wired into `apiRequest()`**.
   - **Fixed**: Both files now implement working in-memory SWR caching (`45s` Customer / `20s` Driver fresh window + silent background revalidation), `readCachedGet()` for persistent `AsyncStorage` cold-start hydration, automatic mutation cache invalidation (`invalidateApiCache`), tighter request timeouts (`6.5s` instead of `15s`), and faster health pings (`2.5s` instead of `5s`).
2. **Blocking Startup Splash Screens**:
   - `apps/mawasil-customer/App.tsx` previously blocked rendering until `/api/auth/session` and `/api/public/zones` returned over the network.
   - `apps/mawasil-driver/App.tsx` previously blocked rendering until `/api/auth/session`, `/api/driver/profile`, and `/api/public/zones` finished — and showed an infinite spinner if `/api/driver/profile` failed transiently without a cached profile.
   - **Fixed**: Both apps now hydrate local theme, language, token, cached user, and cached `DriverProfile` from `AsyncStorage` and immediately set `booting = false` so the primary UI renders right away while session/profile/zones revalidate non-blockingly in the background. Driver App now shows a clear Retry + Sign Out UI instead of an infinite spinner when profile fetch fails with no cache.
3. **Blocking Health Check Before Workspace Data**:
   - `CustomerWorkspace.tsx` (`refreshAll`) and `DriverWorkspace.tsx` (`loadAll`) previously ran `await syncOfflineAndHealth()` / `await syncQueuesAndHealth()` **before** requesting stores, orders, offers, or tasks — adding a cold `/api/health` wait (`~999ms`) to every load.
   - **Fixed**: Health check and offline queue flushing now execute non-blockingly in parallel with workspace API requests.

## 2. Measured Live API Latency (`http://localhost:3000`)
| Endpoint | Cold Hit | Warm Hit | Payload | HTTP Status |
|---|---|---|---|---|
| `/api/health` | `998.9 ms` | `43.7 ms` | `132 B` | `200` |
| `/api/public/zones` | `35.0 ms` | `18.8 ms` | `1,837 B` | `200` |
| `/api/public/stores` | `141.7 ms` | `20.4 ms` | `7,785 B` | `200` |
| `/api/public/offers` | `24.5 ms` | `16.9 ms` | `1,476 B` | `200` |
| `/api/public/site-config` | `348.2 ms` | `17.0 ms` | `5,426 B` | `200` |

## 3. Measured Build & Source Sizes (Strict `< 250 MB` Limit)
| Artifact / Folder | Measured Size | Status |
|---|---|---|
| `dist/` (Web Production Build) | `2.4 MB` (`index.js` `211.35 kB` / `42.90 kB` gzip; `index.css` `81.87 kB` / `18.00 kB` gzip) | PASS |
| `apps/mawasil-customer` (source, stale `dist-*` removed) | `1.4 MB` | PASS |
| `apps/mawasil-driver` (source, stale `dist-*` removed) | `513 KB` | PASS |
| `apps/mawasil-desktop` (source) | `296 KB` | PASS |

## 4. Verification Summary
- `npm test`: **18/18 PASS** (`src/core/*.test.ts`, `685.8 ms`)
- `src/server/githubReleases.test.ts`: **2/2 PASS** (`264.2 ms`)
- Sub-app syntax check (`esbuild.transformSync`): **27/27 files, 0 syntax errors**
- `tsc --noEmit` (`lint_applet`): **PASS (0 errors)**
- `vite build` (`compile_applet` + `npm run build`): **PASS (`726 ms`)**
- Real Chromium (`playwright-cli`): Desktop `1440×900` Light/Dark + Mobile `390×844` (`overflow: false`, `0` errors, `0` warnings)

## 5. Honest Environment Limits
- Native Android APK/AAB (`apps/mawasil-customer`, `apps/mawasil-driver`) and Windows EXE (`apps/mawasil-desktop`) cannot be compiled or visually executed inside this Linux container (no Android SDK/Xcode/Windows NSIS toolchain here). They must be rebuilt on GitHub Actions CI after syncing changes to GitHub.
