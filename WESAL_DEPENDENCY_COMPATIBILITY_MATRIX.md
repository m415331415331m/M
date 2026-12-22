# WESAL | وِصَال — Dependency Compatibility Matrix

- **Status:** `VERIFIED` (cross-checked directly across `package.json`, `apps/*/package.json`, and installed resolver trees)

---

## 1. Unified Toolchain & Runtime Matrix

| Workspace | Node Target | React / RN / Electron | Bundler / Compiler | TypeScript | Key Native / SDK Versions | Alignment Status |
|---|---|---|---|---|---|---|
| **Root (Web + API)** | `24 LTS` (`.nvm` / CI) | `react ^19.0.1`, `react-dom ^19.0.1`, `express ^4.21.2` | `vite ^8.3.0` (`8.4.2` + **Oxc** + Rolldown), `@tailwindcss/vite ^4.3.3` | `^7.0.2` (`tsc --noEmit`) | `drizzle-orm ^0.45.4`, `pg ^8.23.1`, `ws ^8.23.2`, `firebase-admin ^14.6.0` | `VERIFIED` |
| **WESAL Desktop (`apps/mawasil-desktop`)** | `24 LTS` | `electron ^35.0.0`, `react ^19.0.1`, `react-dom ^19.0.1` | `vite ^8.3.0` (`8.4.5` + **Oxc** + Rolldown), `@vitejs/plugin-react ^6.1.1`, `electron-builder ^25.1.8` | `^5.8.3` (`tsconfig.json` & `tsconfig.electron.json`) | Windows NSIS x64 (`ar_SA`, `en_US`), ASAR max compression | `VERIFIED` |
| **WESAL Customer (`apps/mawasil-customer`)** | `24 LTS` | `react 19.0.0`, `react-native 0.79.6`, `expo ~53.0.9` | Metro (`expo export`), Hermes (`hermes-android` / iOS), R8 Full Mode / Clang C++20 | `~5.8.3` | `@expo/vector-icons ^14.1.0`, `expo-font ~13.3.2`, `expo-location ~18.1.5`, `expo-local-authentication ~16.0.5`, `expo-secure-store ~14.2.3`, `react-native-safe-area-context 5.4.0` | `VERIFIED` |
| **WESAL Driver (`apps/mawasil-driver`)** | `24 LTS` | `react 19.0.0`, `react-native 0.79.6`, `expo ~53.0.9` | Metro (`expo export`), Hermes, R8 Full Mode / Clang C++20 | `~5.8.3` | Same core SDK + `expo-image-picker ~16.1.4`, `expo-task-manager ~13.1.5`, background location + camera permissions | `VERIFIED` |

---

## 2. Resolved Incompatibilities & Conflict Matrix

| Previous Conflict | Incompatible Pair | Exact Failure Mode | Permanent Engineering Resolution |
|---|---|---|---|
| **Desktop & Web Vite 8 Minifier** | `vite ^8.3.0` + `minify: 'esbuild'` (no direct `esbuild` dep) | Throws `Failed to load transformWithEsbuild` on clean CI runners lacking parent `esbuild` hoisting | Migrated both `apps/mawasil-desktop/renderer/vite.config.mts` & `vite.config.ts` to Vite 8 built-in `minify: 'oxc'` + `rolldownOptions` |
| **ESM Vite Config Path** | `vite.config.mts` + CommonJS `__dirname` | Emits Vite 8 ESM loader shim warning / brittle path resolution | Switched to standard ESM `path.dirname(fileURLToPath(import.meta.url))` |
| **Android R8 Shrinker vs Hermes** | `shrinkResources=true` + RN `res/raw/*.ttf` inside Hermes `.hbc` | AGP strips Metro-packed `res/raw/*_ionicons.ttf` because Hermes strings aren't scanned in DEX | Generated `android/app/src/main/res/raw/keep.xml` (`tools:keep="@raw/*,@font/*,@drawable/node_modules_*,@drawable/assets_*"`) |
| **iOS Xcode 26 Clang vs RN `0.79.6`** | Apple Clang 17+ / Xcode 26.6 (`c++20`) + `{fmt}` `11.0.2` (`fmt.podspec`) | Fails compiling `fmt/src/format.cc` due to `consteval` checks | Applied `FMT_USE_CONSTEVAL=0` across `GCC_PREPROCESSOR_DEFINITIONS`, `OTHER_CPLUSPLUSFLAGS`, and `Pods/fmt/include/fmt/base.h` *after* `react_native_post_install` |
| **Icon Font Pruning (Legacy)** | `@expo/vector-icons` (`^14.1.0`) + manual `.ttf` deletion | `Unable to resolve module ./vendor/react-native-vector-icons/Fonts/AntDesign.ttf` | Permanently prohibited by `scripts/ci-preflight-verify.mjs` Icon Font Guard |
