# WESAL iOS — Xcode 26 / CocoaPods / `{fmt}` Forensic Audit & Fix

- **Apps Covered:** `apps/mawasil-customer` (`com.wesal.customer`, `WESALCustomer`) & `apps/mawasil-driver` (`com.wesal.driver`, `WESALDriver`)
- **CI Toolchain Reported:** Xcode `26.6`, iOS SDK `26.5` (`macos-latest` arm64 runner)
- **Status:**
  - Expo iOS Metro Bundling, `expo prebuild --platform ios`, and Podfile/Xcode Patch Logic: `VERIFIED`
  - `pod install` + `xcodebuild` Native Compilation & `.ipa` Signing: `BLOCKED` inside Linux container (requires `macos-latest` Xcode runner)

---

## 1. Root Cause of Customer & Driver iOS Failures (Run `50937251697`)

Both iOS jobs failed during `xcodebuild` compilation inside:
`Pods.build/Release-iphoneos/fmt.build/Objects-normal/arm64/format.o` (`CompileC ... fmt/src/format.cc`, `-std=c++20` / `IPHONEOS_DEPLOYMENT_TARGET=15.1`).

### Technical Factors Identified
1. **`{fmt}` `11.0.2` C++20 `consteval` Incompatibility with Xcode 26 Clang:**
   React Native `0.79.6` (`node_modules/react-native/third-party-podspecs/fmt.podspec`) pins `fmt` `11.0.2` with `"CLANG_CXX_LANGUAGE_STANDARD" => rct_cxx_language_standard()` (`c++20`). Apple's Clang toolchain in Xcode 16.3+ / Xcode 26 rejects `fmt`'s `FMT_CONSTEVAL` branch when compiling `fmt/src/format.cc` and C++20 consumers (`RCT-Folly`, `ReactCodegen`, `ReactCommon`).
2. **Wrong `post_install` Execution Ordering in `scripts/ci-patch-ios-podfile.mjs`:**
   Previously, `apply_wesal_ios_settings` was inserted *before* `react_native_post_install(...)` inside `Podfile`, and only set bitcode/swift optimization/unsigned flags — without disabling `FMT_USE_CONSTEVAL`, without updating `Pods/fmt/include/fmt/base.h`, without patching `user_project` (`WESALCustomer.xcodeproj` / `WESALDriver.xcodeproj`) C++ definitions, and without normalizing sub-15.1 pod deployment targets.
3. **Hidden CI Failure (`continue-on-error: true`):**
   Both `build-customer-ios` and `build-driver-ios` previously had `continue-on-error: true`, and `publish-release` allowed green release creation without iOS artifacts.

---

## 2. Engineering Fixes Implemented

### 2.1 `scripts/ci-patch-ios-podfile.mjs`
1. **Forces `apply_wesal_ios_settings` AFTER `react_native_post_install(...)`**, ensuring React Native's post-install hook cannot overwrite WESAL compiler definitions.
2. **Fixes `{fmt}` `11.0.2` Across All Compilation Units:**
   - Adds `FMT_USE_CONSTEVAL=0` to `GCC_PREPROCESSOR_DEFINITIONS` (`['$(inherited)', 'FMT_USE_CONSTEVAL=0']`)
   - Adds `-DFMT_USE_CONSTEVAL=0` to `OTHER_CPLUSPLUSFLAGS` (`['$(inherited)', '-DFMT_USE_CONSTEVAL=0']`)
   - Iterates `installer.pods_project.targets`, `installer.generated_projects`, **and** `installer.aggregate_targets.map(&:user_project).uniq` so headers included outside `fmt.build` also compile with `FMT_USE_CONSTEVAL=0`.
   - Patches `Pods/fmt/include/fmt/base.h` directly in `post_install` (`# define FMT_USE_CONSTEVAL 1` -> `# define FMT_USE_CONSTEVAL 0`) as defense-in-depth.
3. **Xcode 26 & Binary Size Hardening:**
   - Clamps legacy pods with `IPHONEOS_DEPLOYMENT_TARGET < 15.1` up to `'15.1'` (eliminating Xcode 26 obsolete deployment-target errors).
   - Forces `ENABLE_BITCODE = "NO"` and `ENABLE_USER_SCRIPT_SANDBOXING = "NO"`.
   - On `Release` builds: sets `DEAD_CODE_STRIPPING = "YES"`, `STRIP_INSTALLED_PRODUCT = "YES"`, `SWIFT_OPTIMIZATION_LEVEL = "-Osize"`, `GCC_OPTIMIZATION_LEVEL = "s"`, `DEBUG_INFORMATION_FORMAT = "dwarf"`.
   - Disables `EX_DEV_CLIENT_NETWORK_INSPECTOR` in `ios/Podfile.properties.json`.
   - Retains unsigned archive compatibility cleanly whenever `IOS_CERTIFICATE_BASE64` is absent, while keeping `ProvisioningStyle = Automatic` untouched when Apple signing secrets are provided.

### 2.2 `.github/workflows/mawasil-release.yml`
- Removed `continue-on-error: true` from both `build-customer-ios` and `build-driver-ios`.
- Added `GCC_PREPROCESSOR_DEFINITIONS='$(inherited) FMT_USE_CONSTEVAL=0'` & `OTHER_CPLUSPLUSFLAGS='$(inherited) -DFMT_USE_CONSTEVAL=0'` on unsigned `xcodebuild` invocations too.
- Added failure diagnostic artifact uploads (`WESAL-Customer-iOS-Failure-Log` & `WESAL-Driver-iOS-Failure-Log` with `if: failure()`) saving the complete `xcodebuild.log`.
- Gated `publish-release` on BOTH iOS jobs (`needs.build-customer-ios.result == 'success' && needs.build-driver-ios.result == 'success'`).
- Added explicit signing transparency output (`IOS_SIGNING_MODE=SIGNED_DISTRIBUTION` vs `WARNING: Apple signing secrets missing; building UNSIGNED_DEVELOPMENT_ARCHIVE IPA`). **Apple App Store / TestFlight distribution strictly requires adding `IOS_CERTIFICATE_BASE64`, `IOS_CERTIFICATE_PASSWORD`, `IOS_PROVISION_PROFILE_BASE64`, `IOS_DRIVER_PROVISION_PROFILE_BASE64`, and `IOS_TEAM_ID` secrets.**

---

## 3. Local Verification Evidence
- `env -C apps/mawasil-customer npx expo prebuild --platform ios --clean --no-install` + `ci-patch-ios-podfile.mjs`: **PASS**
- `env -C apps/mawasil-driver npx expo prebuild --platform ios --clean --no-install`: **PASS** (`Info.plist` background location, camera, photo library, FaceID permissions verified)
- `src/server/prebuildRiskAudit.test.ts` verified that `apply_wesal_ios_settings` is injected *after* `react_native_post_install` with `FMT_USE_CONSTEVAL=0` and idempotency on double-run: **PASS**
- Customer iOS Metro clean export: **680 modules**, JS `1.79 MB`, total `6,322,734 bytes`
- Driver iOS Metro clean export: **684 modules**, JS `1.78 MB`, total `5,795,043 bytes`
