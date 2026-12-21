# WESAL (وِصَال) — Remaining Blockers & External Requirements

> **Audit Date**: 2026-12-20  

---

## 1. Resolved in Current Engineering Cycle
- **GitHub Actions YAML Syntax (Line 289 / 568)**: Extracted `scripts/ci-patch-android-gradle.mjs` & `scripts/ci-patch-ios-podfile.mjs`, added `npm run test:ci` (31/31), fixed `SHA256SUMS.txt` race, validated with `js-yaml` (`YAML_VALID=true`).
- **Real Registered Stores & Smart Dispatch (`AUTO` / `MANUAL`)**: Tested on real PostgreSQL stores (`id=44..49`), added GPS freshness (`15m`), vehicle ETA, background offer sweep (`25s`), `DISPATCH_NO_ELIGIBLE_DRIVER` Admin escalation, and `getDriverLatestOffers` SQL `INNER JOIN` offer hygiene.
- **Unified Responsive Drawer & Hooks Safety**: Fixed React Hooks order (`useEdgeSwipeToOpen`) across `AdminPortalApp`, `MerchantPortalApp`, `SystemAdminApp`, unified RTL/LTR drawers across Web & Desktop renderer, and slimmed stale native build folders (`14M -> 969K`, `6.4M -> 432K`).

---

## 2. External / Environment Blockers (`BLOCKED` Locally)
1. **GitHub Push & Remote CI Run**:
   - **Reason**: No `.git/` directory, `gh` CLI, or `GITHUB_TOKEN` in this AI Studio sandbox container.
   - **Action**: Push the modified workspace files to `https://github.com/m415331415331m/M` (`main`) to execute the fixed workflow.
2. **Native Binary Builds (`APK` / `AAB` / `IPA` / Windows `.exe`)**:
   - **Reason**: Linux sandbox lacks Android SDK/Gradle, macOS/Xcode, and Electron NSIS Windows builder.
   - **Action**: Trigger `.github/workflows/mawasil-release.yml` on GitHub Actions or build on native host machines.
3. **External Production Credentials & Physical Devices**:
   - **Reason**: Production requires real SMS/SMTP/FCM/Payment credentials in `.env` and physical device hardware QA.

