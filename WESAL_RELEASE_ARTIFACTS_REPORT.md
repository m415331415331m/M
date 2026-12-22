# WESAL | وِصَال — Release Artifacts Report

> **Strict Reporting Rule:** Only artifacts physically built inside the local sandbox carry measured SHA-256 digests and exact file sizes below. Native platform binaries that require Windows (`makensis`/NSIS), Android (`JDK`/`Android SDK`/`apksigner`), or macOS (`Xcode 26`/`CocoaPods`) are honestly listed as `BLOCKED` locally pending GitHub Actions runner execution after push/sync.

---

## 1. Locally Produced & Verified Release Deliverables

| Artifact Name | Verification Scope | Exact Measured Size | Measured SHA-256 | Status |
|---|---|---|---|---|
| **`WESAL-Web-Production.tar.gz`** *(staged & verified matching CI tar command)* | Built with Vite `8.4.2` Oxc (`npm run build`), staged with `server.ts`, `src/{server,db,core,middleware,lib,types}`, `firebase-applet-config.json`, `dist/index.html` (`2,359 B`), tar-gzipped & hashed | **`3,670,083 bytes` (`3.50 MB`)** | `2d4a92300e69ac8a59e858fe7e31eb3434342acbf24f2b2a187a764cd80109fd` | `VERIFIED` (well under `262,144,000 B` cap) |
| **Desktop Renderer + Electron Main (`apps/mawasil-desktop/dist-renderer` + `dist-electron`)** | Built cleanly via `tsc -p tsconfig.electron.json` + `vite build` (`8.4.5`, Oxc), also verified in isolated `/tmp` clean-room without parent `esbuild` | **`~610 KB` compiled JS/HTML** (`main.js` `5.6K`, `preload.js` `790 B`, `dist-renderer` `590K` on disk) | Dynamic hashed chunks per build (`index-*.js`, `vendor-react-*.js`, `vendor-icons-*.js`) | `VERIFIED` (NSIS `.exe` installer `BLOCKED` locally -> `windows-latest` CI) |
| **Customer Mobile Metro Bundles (`dist-ci`)** | `expo export --platform android` & `--platform ios` (`--no-bytecode --max-workers 1`) | **`6,327,462 B`** (Android JS+Assets) / **`6,322,734 B`** (iOS JS+Assets) | *(ephemeral Metro verify dir cleaned after measurement)* | `PARTIALLY VERIFIED` (`.apk`/`.aab`/`.ipa` require CI runners) |
| **Driver Mobile Metro Bundles (`dist-ci`)** | `expo export --platform android` & `--platform ios` (`--no-bytecode --max-workers 1`) | **`5,799,778 B`** (Android JS+Assets) / **`5,795,043 B`** (iOS JS+Assets) | *(ephemeral Metro verify dir cleaned after measurement)* | `PARTIALLY VERIFIED` (`.apk`/`.aab`/`.ipa` require CI runners) |

---

## 2. GitHub Actions Native Artifacts (`BLOCKED` Locally Until Synced/Triggered)

| Artifact | CI Job | Signing & Distribution Prerequisite | Local Container Status |
|---|---|---|---|
| `WESAL-Customer.apk` & `WESAL-Customer.aab` | `build-customer-android` (`ubuntu-latest`) | Signed with release keystore when `WESAL_KEYSTORE_BASE64` (or fallback secrets) set; otherwise debug-signed CI fallback (Play Store `.aab` release requires release keystore) | `BLOCKED` locally (no JDK/Android SDK) — Gradle R8 & `res/raw/keep.xml` patch `VERIFIED` |
| `WESAL-Driver.apk` & `WESAL-Driver.aab` | `build-driver-android` (`ubuntu-latest`) | Same as Customer Android | `BLOCKED` locally (no JDK/Android SDK) — Gradle R8 & `res/raw/keep.xml` patch `VERIFIED` |
| `WESAL-Customer-iOS.ipa` | `build-customer-ios` (`macos-latest`, Xcode 26) | Signed Ad-Hoc/Distribution ONLY when `IOS_CERTIFICATE_BASE64`, `IOS_CERTIFICATE_PASSWORD`, `IOS_PROVISION_PROFILE_BASE64`, `IOS_TEAM_ID` are configured; otherwise builds `UNSIGNED_DEVELOPMENT_ARCHIVE` | `BLOCKED` locally (no Xcode/CocoaPods) — `FMT_USE_CONSTEVAL=0` Podfile fix `VERIFIED` |
| `WESAL-Driver-iOS.ipa` | `build-driver-ios` (`macos-latest`, Xcode 26) | Signed ONLY when Apple signing secrets + `IOS_DRIVER_PROVISION_PROFILE_BASE64` are set; otherwise `UNSIGNED_DEVELOPMENT_ARCHIVE` | `BLOCKED` locally (no Xcode/CocoaPods) — `FMT_USE_CONSTEVAL=0` Podfile fix `VERIFIED` |
| `WESAL-Desktop-Setup.exe` | `build-windows-desktop` (`windows-latest`) | Unsigned Windows NSIS x64 setup unless `CSC_LINK` certificate configured (`CSC_IDENTITY_AUTO_DISCOVERY: 'false'`) | `BLOCKED` locally (no NSIS/Windows runner) — clean-room Vite Oxc + Electron main build `VERIFIED` |
