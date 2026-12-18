# WESAL | وِصَال — Size Optimization & 250 MB Ceiling Report

**Target Ceiling:** `< 250 MB` (`262,144,000` bytes) for GitHub source push and every individual GitHub Release artifact.

---

## 1. Verified Workspace & Sub-Project Footprint

Measured directly in `/app/applet` excluding `node_modules/` and untracked build/test caches (`dist*`, `.playwright-cli/`):

| Scope | Measured Size | Status |
| :--- | :--- | :--- |
| **Total Tracked Source Tree** | **`33 MB` (`33,563,266` bytes)** | Well below `250 MB` limit (`~12.8%` of ceiling) |
| `src/` (Web + Server + Core) | `1.1 MB` | Clean |
| `public/assets/` | `1.1 MB` | Compressed JPEG catalog & hero assets |
| `apps/mawasil-customer/` | `1.2 MB` (assets `1.1 MB`) | Clean |
| `apps/mawasil-driver/` | `370 KB` (assets `229 KB`) | Clean |
| `apps/mawasil-desktop/` | `870 KB` (assets `107 KB`) | Clean |
| `.github/` | `29 KB` | Clean |

---

## 2. Exported / Built Bundle Measurements

| Artifact / Export | Measured Size | Notes |
| :--- | :--- | :--- |
| Root Web Production `dist/` | `2.9 MB` | Vite client bundle (`243.91 kB` main JS gzip, `12.42 kB` Corporate portal chunk gzip, `14.05 kB` CSS gzip) |
| Customer Expo Web `dist-web/` | `1.4 MB` | JS bundle `521 kB` + `~900 kB` shared assets (cleaned after smoke verification; gitignored) |
| Customer Expo Android `dist-native/` | `2.8 MB` | Hermes `.hbc` bytecode `2.0 MB` (cleaned after export verification; gitignored) |
| Driver Expo Web `dist-web/` | `684 KB` | JS bundle `508 kB` + `172 kB` asset (cleaned after smoke verification; gitignored) |
| Driver Expo Android `dist-native/` | `2.1 MB` | Hermes `.hbc` bytecode `1.98 MB` (cleaned after export verification; gitignored) |
| Desktop Renderer `dist-renderer/` + `dist-electron/` | `574 KB` | Vite renderer `568 KB` + compiled Electron main/preload `6.0 KB` |

---

## 3. Structural Safeguards Enforced

1. **`.gitignore` Hygiene:** Excludes `node_modules/`, `apps/*/node_modules/`, `apps/*/android/`, `apps/*/ios/`, `apps/*/dist-*`, `dist/`, `release/`, `uploads/*`, `.playwright-cli/`, and binary artifacts (`*.apk`, `*.ipa`, `*.exe`, `*.zip`, `*.tar.gz`).
2. **CI/CD Hard Enforcement (`.github/workflows/mawasil-release.yml`):**
   - Source tree size gate verifies source payload `< 250 MB` (`262144000` bytes) prior to build.
   - Android Gradle configuration enforces `android.enableR8.fullMode=true`, `minifyEnabled true`, and `shrinkResources true` to strip unused native/Java bytecode and produce lean `.apk` and `.aab` artifacts.
   - Every published artifact (`WESAL-Customer.apk/.aab`, `WESAL-Driver.apk/.aab`, `WESAL-Desktop-Setup.exe`, `WESAL-Web-Production.tar.gz`) is validated `< 262,144,000` bytes before attaching to GitHub Releases.
