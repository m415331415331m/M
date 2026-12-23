# WESAL Android Resource & Icon Font Verification Report

## Verdict
- **Root Cause Fixed:** `READY`
- **Binary Verifier Executed:** `PASS` (unit-tested against obfuscated `res/oI.ttf` & corrupted fonts; live font packages verified)

## Root Cause Found & Fixed
1. Previously, destructive font pruning caused missing `react-native-vector-icons` font resolution errors. No destructive pruning exists anywhere in CI or scripts (`preflight` Icon Font Guard: `PASS`).
2. `scripts/ci-patch-android-gradle.mjs` generates `android/app/src/main/res/raw/keep.xml` preserving `@raw/*`, `@font/*`, and `@drawable/node_modules_*` under R8 full mode and `shrinkResources`.
3. **Critical bug caught & fixed during verification:** `scripts/ci-verify-android-fonts.mjs` previously contained TypeScript syntax (`export interface`, type annotations) inside a `.mjs` file, which caused `SyntaxError: Unexpected token 'export'` under Node.js. It has been converted to pure JavaScript ESM and verified.

## Verification Evidence
- `scripts/ci-verify-android-fonts.mjs` parses ZIP central directories, inflates font entries, validates SFNT `name` and `glyf`/`CFF`/`CFF2` tables, and parses `aapt2 dump resources` mappings (`res/oI.ttf` -> `raw/...ionicons`).
- Installed fonts verified intact in both `apps/mawasil-customer/node_modules` and `apps/mawasil-driver/node_modules`: `Ionicons.ttf`, `AntDesign.ttf`, `MaterialIcons.ttf`.
- `npm run test:ci`: `ci-verify-android-fonts` unit test **PASS**.
- `npm run preflight`: Installed Font Verification & Icon Font Guard **PASS**.
- Note: Full APK/AAB binary generation requires an Android SDK/Gradle CI runner (not present in this Linux web container).
