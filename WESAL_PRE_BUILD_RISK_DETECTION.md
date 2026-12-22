# WESAL | وِصَال — Pre-Build Risk Detection System

- **Entry Gate:** `npm run preflight` (`scripts/ci-preflight-verify.mjs`) + `npm run test:ci` (`src/server/prebuildRiskAudit.test.ts`)
- **CI Integration:** Executed inside Job 1 (`verify-core-and-web`) **before** any Android, iOS, or Windows build job starts.
- **Status:** `VERIFIED` (`21/21` preflight checks passed, `0` failed; `38/38` `test:ci` tests passed).

---

## 1. Five Automated Risk Domains Audited Pre-Build

| Risk Domain | What `ci-preflight-verify.mjs` + `prebuildRiskAudit.test.ts` Detect | Catches Before CI Wastes 15 Minutes |
|---|---|---|
| **1. Vite Toolchain & ESM Hygiene** | Fails immediately if `vite.config.ts` or `apps/mawasil-desktop/renderer/vite.config.mts` uses `minify: 'esbuild'` without a direct `esbuild` dependency, or uses `__dirname` in `.mts` ESM config | Isolated-CI Windows `transformWithEsbuild` crash |
| **2. SDK & Native Patch Readiness** | Verifies Expo `~53.x` / React `19.0.0` / RN `0.79.6` alignment; verifies installed `Ionicons.ttf`, `AntDesign.ttf`, `MaterialIcons.ttf` (`> 10KB`); verifies `ci-patch-android-gradle.mjs` writes `res/raw/keep.xml` + R8 full mode + 429 retry/backoff; verifies `ci-patch-ios-podfile.mjs` injects `FMT_USE_CONSTEVAL=0` *after* `react_native_post_install` | Android Step 11 font-stripping failure, Gradle 429 crashes, Xcode 26 `fmt/src/format.cc` failure |
| **3. CI Workflow Integrity & Honesty** | Fails if `.github/workflows/mawasil-release.yml` contains `continue-on-error: true`, font deletion commands, tabs, missing Gradle cache, missing `<250MB` checks, or missing iOS/Android/Desktop gates on `publish-release` | Silent failures & unverified green releases |
| **4. Static Asset & Wiring Integrity** | Walks all `.ts`/`.tsx` files in Customer & Driver verifying every static `require('...png|jpg|webp|ttf|otf')` exists (`> 0 B`); checks desktop/mobile launcher icons (`8/8` assets); verifies `submitSupportTicket`/`submitTicket` definitions; checks production HTTPS + automatic `wss://` upgrade + zero temporary `ais-pre`/`ais-dev` URLs | Broken Metro bundle, runtime missing symbol crashes, stale preview API hosts |
| **5. Packaging & Live Health Gate (`--check-live-api`)** | Checks `electron-builder.yml` enforces `compression: maximum`, `asar: true`, `nsis`; checks `GET /api/health` on `localhost:3000` & production API when invoked with `--check-live-api` | Bloated installer packages or down production API |

---

## 2. Actual Execution Result (Verified Post-Edit)

```text
PREFLIGHT SUMMARY: 21 passed, 0 failed, 4 warnings (cleared stale dist-web/dist-native afterwards -> 0 warnings)
tests 38, suites 2, pass 38, fail 0 (npm run test:ci including src/server/prebuildRiskAudit.test.ts)
```
