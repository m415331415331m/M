# WESAL | وِصَال — Clean Build Verification Report

All checks below were executed cleanly **after** the final code, script, and workflow edits, following removal of stale `dist/`, `dist-electron/`, `dist-renderer/`, `dist-web/`, `dist-native/`, and `dist-ci/` outputs.

---

## 1. Local Verified Clean Builds (Container Sandbox)

| Target | Commands Executed | Result | Measured Key Metrics |
|---|---|---|---|
| **TypeScript Root (`tsc --noEmit`)** | `lint_applet` (`tsc --noEmit`) | `VERIFIED` (exit 0) | Zero errors |
| **Applets Build Check** | `compile_applet` | `VERIFIED` (exit 0) | Built cleanly |
| **Production Web (`WESAL-Web-Production`)** | `npm run build` (`vite v8.4.2`, Oxc + Rolldown) | `VERIFIED` (exit 0, `1.32s`) | `1691` modules transformed; `WESAL-Web-Production.tar.gz` = **`3,670,083 bytes` (`3.50 MB`)** |
| **Desktop Renderer & Electron Main** | `npm --prefix apps/mawasil-desktop run build` (`tsc -p tsconfig.electron.json && vite build`) | `VERIFIED` (exit 0, `332ms`) | `1666` modules; `dist-renderer` = ~`603.5 kB` split across 4 JS chunks + `main.js` `5.6K` + `preload.js` `790 B` |
| **Desktop Isolated Clean-Room Test (`/tmp`)** | Copied Desktop sources without parent `node_modules` -> `npm install` (393 pkgs) -> `tsc` (both configs) -> `npm run build` | `VERIFIED` (exit 0, `318ms`) | Zero `esbuild` dependency needed, zero warnings |
| **WESAL Customer Mobile TS + Prebuild** | `env -C apps/mawasil-customer npx tsc --noEmit` + `expo prebuild --platform android/ios` + Gradle/Podfile patchers | `VERIFIED` (exit 0) | `res/raw/keep.xml` generated cleanly; `Podfile` patched after `react_native_post_install` |
| **WESAL Customer Android Metro Export** | `npx expo export --platform android --output-dir dist-ci --no-bytecode --max-workers 1` | `VERIFIED` (exit 0) | `679` modules, JS bundle `1.79 MB`, `24` assets, total `6,327,462 bytes` (`6.03 MB`) |
| **WESAL Customer iOS Metro Export** | `npx expo export --platform ios --output-dir dist-ci --no-bytecode --max-workers 1` | `VERIFIED` (exit 0) | `680` modules, JS bundle `1.79 MB`, `24` assets, total `6,322,734 bytes` (`6.03 MB`) |
| **WESAL Driver Mobile TS + Prebuild** | `env -C apps/mawasil-driver npx tsc --noEmit` + `expo prebuild --platform android/ios` | `VERIFIED` (exit 0) | Android permissions & iOS background location/camera Info.plist validated |
| **WESAL Driver Android Metro Export** | `./node_modules/.bin/expo export --platform android --output-dir dist-ci --no-bytecode --max-workers 1` | `VERIFIED` (exit 0) | `683` modules, JS bundle `1.78 MB`, `20` assets, total `5,799,778 bytes` (`5.53 MB`) |
| **WESAL Driver iOS Metro Export** | `./node_modules/.bin/expo export --platform ios --output-dir dist-ci --no-bytecode --max-workers 1` | `VERIFIED` (exit 0) | `684` modules, JS bundle `1.78 MB`, `20` assets, total `5,795,043 bytes` (`5.53 MB`) |

---

## 2. Container Toolchain Boundaries (`BLOCKED` Native Binaries Locally)

The following native binary steps cannot execute inside this Linux container because JDK 17, Android SDK/Gradle build-tools, macOS Xcode 26 / CocoaPods, and Windows NSIS are not installed in the sandbox:
- **Customer & Driver `.apk` / `.aab` (`./gradlew assembleRelease bundleRelease`, `zipalign`, `apksigner`)**: `BLOCKED` locally -> runs on GitHub Actions `ubuntu-latest` once pushed.
- **Customer & Driver `.ipa` (`pod install`, `xcodebuild`)**: `BLOCKED` locally -> runs on GitHub Actions `macos-latest` once pushed.
- **Desktop `WESAL-Desktop-Setup.exe` (`electron-builder --win --x64`)**: `BLOCKED` locally -> runs on GitHub Actions `windows-latest` once pushed.
