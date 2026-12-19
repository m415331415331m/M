# WESAL (وِصَال) — CI/CD Verification & Release Pipeline Report

- **Repository:** `https://github.com/m415331415331m/M` (`main`)
- **Workflow File:** `.github/workflows/mawasil-release.yml`
- **Latest Verified Remote Release:** `v2.4.0-17` (Run `#17`, commit `3387e52`, published `2026-12-18T22:37:43Z`)
- **Local Workspace State:** Updated CI workflow patched on disk; pending git push / CI Run `#18+` in GitHub.

---

## 1. Latest Executed GitHub Run Status (Run `#17`)

| CI Job | Runner | Result in Run `#17` | Notes |
|---|---|---|---|
| `verify-core-and-web` | `ubuntu-latest` | `PASS` | Produced `WESAL-Web-Production.tar.gz` (`2.71 MB`) & `TEST_REPORT.md` |
| `build-customer-android` | `ubuntu-latest` | `PASS` | Produced `WESAL-Customer.apk` (`28.80 MB`) & `.aab` (`22.40 MB`) |
| `build-driver-android` | `ubuntu-latest` | `PASS` | Produced `WESAL-Driver.apk` (`28.10 MB`) & `.aab` (`21.73 MB`) |
| `build-windows-desktop` | `windows-latest` | `PASS` | Produced `WESAL-Desktop-Setup.exe` (`77.03 MB`) |
| `build-customer-ios` | `macos-latest` | `FAIL` (Step 8, `continue-on-error: true`) | Job `155505222850`: Steps 1–7 passed; `xcodebuild` unsigned archive/build failed |
| `build-driver-ios` | `macos-latest` | `FAIL` (Step 8, `continue-on-error: true`) | Job `155505222738`: Steps 1–7 passed; `xcodebuild` unsigned archive/build failed |
| `publish-release` | `ubuntu-latest` | `PASS` | Published tag `v2.4.0-17` with SHA256 checksums (`SHA256SUMS.txt`) |

---

## 2. CI/CD Root-Cause Fixes Applied Locally in `.github/workflows/mawasil-release.yml`

1. **iOS Step 8 Unsigned Resource Bundle & Node Path Fix (`build-customer-ios` & `build-driver-ios`):**
   - Cleaned `dist-ci` and `dist` before `npx expo prebuild --platform ios --clean --no-install` so Metro artifacts never leak into Xcode bundle phases.
   - Created `ios/.xcode.env.local` exporting `NODE_BINARY=$(command -v node)` for React Native CocoaPods script phases.
   - Patched `ios/Podfile` `post_install` to enforce `ENABLE_BITCODE=NO`, `SWIFT_OPTIMIZATION_LEVEL=-Osize`, and when `IOS_CERTIFICATE_BASE64` is absent, disable signing across **all Pod targets and CocoaPods resource bundles** (`CODE_SIGNING_ALLOWED=NO`, `CODE_SIGNING_REQUIRED=NO`, `CODE_SIGN_IDENTITY=""`, `EXPANDED_CODE_SIGN_IDENTITY=""`).
   - Added `EX_DEV_CLIENT_NETWORK_INSPECTOR=false`, `AD_HOC_CODE_SIGNING_ALLOWED=NO`, `PROVISIONING_PROFILE_SPECIFIER=""` on unsigned `xcodebuild`, plus log capture (`$RUNNER_TEMP/*-xcodebuild.log`) printing the last 100 lines on failure.
2. **Additional Mobile Size Reductions Applied to CI Jobs:**
   - Prunes all unused `@expo/vector-icons` `.ttf` fonts except `Ionicons.ttf` in all 4 mobile CI jobs.
   - Injects `resourceConfigurations += ["ar", "en"]`, `ndk { debugSymbolLevel = "NONE" }`, and `META-INF`/`DebugProbesKt.bin` exclusions into `android/app/build.gradle`.
3. **Production Default URL Guarantee:**
   - `WESAL_DEFAULT_API_URL` locked to `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`.

---

## 3. Required Next Action Outside Container
- Because this workspace container is not a `.git` checkout and has no GitHub push token, commit & push the modified workspace files to `https://github.com/m415331415331m/M` (`main`) to trigger CI Run `#18+` and validate the patched iOS unsigned build and updated APK/AAB/EXE artifacts.
