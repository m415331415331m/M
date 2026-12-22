# WESAL | وِصَال — Master Build Recovery Plan

- **Target Repository:** `https://github.com/m415331415331m/M`
- **Baseline Failed CI Run:** GitHub Actions Run `50937251697` on commit `97b178fda7c225c81705cdc86db9f6a6fb39d333` (`WESAL (وِصَال) — Stable Release Build`, duration `13m 51s`)
- **Engineering Status Classification Standard:**
  - `VERIFIED`: Fixed, executed cleanly after the final edit inside the local container/sandbox, and proven with direct exit code `0` and artifact inspection.
  - `PARTIALLY VERIFIED`: Root cause fixed and static/JS/prebuild/tooling checks passed locally, while full native binary compilation (`.apk`/`.aab`/`.ipa`/`.exe`) requires GitHub Actions runners (`ubuntu-latest` Android SDK/JDK, `macos-latest` Xcode 26, `windows-latest` NSIS).
  - `BLOCKED`: Blocked by container hardware/OS tool absence (no JDK/Android SDK, no Xcode/CocoaPods, no Windows NSIS) or GitHub REST raw job log API `HTTP 403` without an admin PAT.

---

## 1. Recovery Objective & Architecture Scope

WESAL comprises 6 release deliverables packaged by `.github/workflows/mawasil-release.yml`:
1. **WESAL Web + Central API (`WESAL-Web-Production.tar.gz`)** — React 19 + Vite 8 + Express + PostgreSQL + WebSocket Hub
2. **WESAL Desktop Enterprise Console (`WESAL-Desktop-Setup.exe`)** — Electron 35 + React 19 + Vite 8 + NSIS x64 (`apps/mawasil-desktop`)
3. **WESAL Customer Android (`WESAL-Customer.apk` & `WESAL-Customer.aab`)** — Expo SDK 53 / React Native `0.79.6` (`apps/mawasil-customer`)
4. **WESAL Driver Android (`WESAL-Driver.apk` & `WESAL-Driver.aab`)** — Expo SDK 53 / React Native `0.79.6` (`apps/mawasil-driver`)
5. **WESAL Customer iOS (`WESAL-Customer-iOS.ipa`)** — Expo SDK 53 / React Native `0.79.6` (`apps/mawasil-customer`)
6. **WESAL Driver iOS (`WESAL-Driver-iOS.ipa`)** — Expo SDK 53 / React Native `0.79.6` (`apps/mawasil-driver`)

---

## 2. Phase-by-Phase Recovery Plan & Execution Status

| Phase | Target Component | Root Failure Addressed | Engineering Action Implemented | Current Status |
|---|---|---|---|---|
| **P1** | GitHub CI Forensics | Unverified step failures & hidden `continue-on-error` | Inspected GitHub API job/step metadata for Run `50937251697` + Vite/Gradle/Clang failure traces | `PARTIALLY VERIFIED` (raw log download returned `HTTP 403`; job metadata & exact compiler snippets analyzed) |
| **P2** | Desktop Vite 8 + Root Web | `Failed to load transformWithEsbuild` / missing `esbuild` on isolated Windows CI | Migrated `minify: 'esbuild'` -> `'oxc'` in `apps/mawasil-desktop/renderer/vite.config.mts` & `vite.config.ts`, replaced `__dirname` with `fileURLToPath`, switched to `rolldownOptions`, refined `electron-builder.yml` | `VERIFIED` (JS/Electron build + clean-room build in `/tmp` with zero parent `esbuild`); NSIS `.exe` packaging `BLOCKED` locally (requires `windows-latest`) |
| **P3** | Customer & Driver Android | Step 11 verification failure after Step 10 `./gradlew` passed (`shrinkResources` stripping Metro raw `res/raw/*_ionicons.ttf` over Hermes bytecode) | Updated `scripts/ci-patch-android-gradle.mjs` to emit `android/app/src/main/res/raw/keep.xml` (`tools:keep="@raw/*,@font/*,@drawable/node_modules_*,@drawable/assets_*"`), disabled release `EX_DEV_CLIENT_NETWORK_INSPECTOR`, hardened Step 11 `.apk` + `.aab` font/size checks | `PARTIALLY VERIFIED` (`expo export`, `expo prebuild`, patch script & idempotency tests passed; `.apk`/`.aab` native build requires GitHub Actions JDK/Android SDK) |
| **P4** | Customer & Driver iOS | Xcode 26.6 / iOS SDK 26.5 `{fmt}` `11.0.2` C++20 `consteval` compilation error in `fmt/src/format.cc` + `continue-on-error: true` masking failure | Updated `scripts/ci-patch-ios-podfile.mjs` to apply `FMT_USE_CONSTEVAL=0` in `GCC_PREPROCESSOR_DEFINITIONS`, `OTHER_CPLUSPLUSFLAGS`, and `Pods/fmt/include/fmt/base.h` **after** `react_native_post_install`, clamp deployment target `>= 15.1`, enable Release dead-code stripping, removed `continue-on-error: true`, added failure log artifact uploads | `PARTIALLY VERIFIED` (`expo export`, `expo prebuild`, Podfile patch injection order verified locally; `pod install` + `xcodebuild` require `macos-latest`) |
| **P5** | Pre-Build Risk System | Reactive failure discovery only after CI timeout | Upgraded `scripts/ci-preflight-verify.mjs` (21 static/live checks) + added `src/server/prebuildRiskAudit.test.ts` (4 automated tests in `npm run test:ci`) | `VERIFIED` (`21/21` preflight checks + `38/38` `test:ci` tests passed) |
| **P6** | CI/CD Workflow & Tests | Silent release bypasses, parallel test collisions, security regressions | Gated `publish-release` on all 6 platform jobs, added diagnostic failure artifacts, ran all security/login/realtime/dispatch/E2E suites + browser smoke verification | `VERIFIED` (local CI/tests/preflight/browser passed; remote GitHub workflow re-run awaits push/sync to `m415331415331m/M`) |

---

## 3. Non-Negotiable Engineering Guardrails Enforced
1. Zero deletion of icon fonts (`@expo/vector-icons`) or UI/API features.
2. Zero `continue-on-error: true` masking failed platform builds.
3. Zero `--force`, zero suppressed TypeScript errors, zero hardcoded secret keys or preview URLs.
4. Full honesty regarding container boundaries (no Android SDK/JDK, Xcode, or Windows NSIS inside Linux preview sandbox).
