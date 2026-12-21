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

1. **Fixed YAML Block-Scalar Syntax Error on Lines 289 & 568 (`Invalid workflow file`):**
   - Previous inline JS multiline template strings inside `node -e "..."` steps in `build-customer-ios` (line 289) and `build-driver-ios` (line 568) broke GitHub Actions YAML block indentation.
   - Extracted standalone scripts: `scripts/ci-patch-android-gradle.mjs` and `scripts/ci-patch-ios-podfile.mjs`.
   - Standardized `oven-sh/setup-bun` to `bun-version: 'latest'`, added `"test:ci"` in `package.json` (31/31 unit + HTTP/SMTP tests without requiring live PostgreSQL), and fixed `sha256sum * > SHA256SUMS.txt` self-inclusion race in `publish-release`.
   - **Validation Proof**: `npx --yes js-yaml .github/workflows/mawasil-release.yml` -> `YAML_VALID=true`, 7 jobs parsed cleanly (`verify-core-and-web`, `build-customer-android`, `build-customer-ios`, `build-driver-android`, `build-driver-ios`, `build-windows-desktop`, `publish-release`), and `npm run test:ci` -> **31/31 PASSED**.
2. **Additional Mobile Size Reductions Applied to CI Jobs:**
   - Prunes all unused `@expo/vector-icons` `.ttf` fonts except `Ionicons.ttf` in all 4 mobile CI jobs.
   - Injects `resourceConfigurations += ["ar", "en"]`, `ndk { debugSymbolLevel = "NONE" }`, and `META-INF`/`DebugProbesKt.bin` exclusions into `android/app/build.gradle`.
3. **Production Default URL Guarantee:**
   - `WESAL_DEFAULT_API_URL` locked to `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`.

---

## 3. Required Next Action Outside Container (`BLOCKED` in Sandbox)
- Because this workspace container has no `.git/` directory, `gh` CLI, or `GITHUB_TOKEN`, pushing commits and triggering remote GitHub Actions Run `#18+` is **BLOCKED** inside the sandbox and must be executed from a git clone with push permissions to `https://github.com/m415331415331m/M`.

