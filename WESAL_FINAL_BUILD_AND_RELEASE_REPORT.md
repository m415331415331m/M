# WESAL Final Build and Release Report

## 1. Local Workspace Build & Static Checks (`VERIFIED_CROSS_PLATFORM`)
- **Web Vite Production Bundle (`npm run build` / `compile_applet`)**: **PASSED**.
- **Root Server & Web TypeScript (`npx tsc --noEmit` / `lint_applet`)**: **PASSED** (0 errors).
- **Desktop Workspace TypeScript (`apps/mawasil-desktop`)**: **PASSED** (0 errors).
- **Driver Mobile TypeScript (`apps/mawasil-driver`)**: **PASSED** (0 errors).
- **Customer Mobile TypeScript (`apps/mawasil-customer`)**: **PASSED** (0 errors).
- **Unit & Integration Tests**: `npm run test:ci` + `src/core/*.test.ts` + `npm run preflight` **PASSED** cleanly.

## 2. GitHub Repository & Published Artifacts Alignment (`VERIFIED_PRODUCTION` Read-Only Metadata)
- **Repository**: `m415331415331m/M`
- **Remote `main` HEAD (at verification time)**: `f5d29444` (*"feat(backend,i18n): improve error handling, security, and localization"*, `2026-12-24T20:51:21Z`).
- **Latest Published Release (`v2.4.0-17`, `2026-12-18T22:37:43Z`)**:
  - `WESAL-Customer.apk` (30,201,048 bytes) & `WESAL-Customer.aab` (23,489,051 bytes)
  - `WESAL-Driver.apk` (29,465,328 bytes) & `WESAL-Driver.aab` (22,784,128 bytes)
  - `WESAL-Desktop-Setup.exe` (80,771,689 bytes)
  - `WESAL-Web-Production.tar.gz` (2,846,816 bytes), `SHA256SUMS.txt`, `CHANGELOG.md`, `INSTALL.md`, `TEST_REPORT.md`

## 3. External Binary Build Status (`BLOCKED_EXTERNAL`)
Emitting newly compiled Android `.apk`/`.aab`, Apple `.ipa`, or Windows `.exe` installer binaries from today's local edits requires running the repository CI/native toolchains outside this web container (GitHub Actions / Android Gradle / Xcode macOS / Electron Windows NSIS builder) and pushing the updated workspace commit.
