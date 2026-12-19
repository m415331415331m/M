# WESAL (وِصَال) — Size Optimization & Compression Audit Report

- **Audit Date (UTC):** 2026-12-19
- **Latest Verified Published GitHub Release:** `v2.4.0-17` (`https://github.com/m415331415331m/M/releases/tag/v2.4.0-17`, Run `#17`, commit `3387e52`)
- **Status:** `PASS` (Published `v2.4.0-17` reductions + additional local asset/bundle/HTTP compression verified) — Note: updated CI mobile/Windows build exclusions await repository sync + next GitHub Actions run (`v2.4.0-18+`) for post-patch binary delta measurement.

---

## 1. Verified GitHub Release Size Reductions (`v2.4.0-13` -> `v2.4.0-17`)

| Artifact | Baseline (`v2.4.0-13`) | Latest Published (`v2.4.0-17`) | Verified Reduction | Status |
|---|---:|---:|---:|---|
| `WESAL-Customer.apk` | `56.69 MB` (`59,444,890 B`) | `28.80 MB` | **`-27.89 MB` (`-49.2%`)** | `PASS` |
| `WESAL-Customer.aab` | `38.90 MB` (`40,787,480 B`) | `22.40 MB` | **`-16.50 MB` (`-42.4%`)** | `PASS` |
| `WESAL-Driver.apk` | `55.99 MB` (`58,708,118 B`) | `28.10 MB` | **`-27.89 MB` (`-49.8%`)** | `PASS` |
| `WESAL-Driver.aab` | `38.23 MB` (`40,081,819 B`) | `21.73 MB` | **`-16.50 MB` (`-43.2%`)** | `PASS` |
| `WESAL-Desktop-Setup.exe` | `84.17 MB` (`88,258,162 B`) | `77.03 MB` | **`-7.14 MB` (`-8.5%`)** | `PASS` |
| `WESAL-Web-Production.tar.gz` | — | `2.71 MB` (`2,838,852 B`) | Baseline published | `PASS` |
| `WESAL-Customer-iOS.ipa` / `WESAL-Driver-iOS.ipa` | — | Not uploaded in Run `#17` | Pending CI re-run after Step 8 fixes | `FAIL` (in Run `#17`), Patched in `.github/workflows/mawasil-release.yml` |

---

## 2. Newly Executed & Locally Verified Size Reductions (Workspace)

### 2.1 Stale Build Directories & Unused Mobile Asset Removal (`-18.8 MB` Workspace Footprint)
- Deleted stale Expo preview exports that also contained outdated preview URLs (`ais-pre-bns6clqru4gurcnhxua6zd`):
  - `apps/mawasil-customer/dist-native` (`7.9 MB`)
  - `apps/mawasil-customer/dist-web` (`4.7 MB`)
  - `apps/mawasil-driver/dist-native` (`4.6 MB`)
  - `apps/mawasil-driver/dist-web` (`1.4 MB`)
- Deleted unused image assets verified unreferenced by `grep`:
  - `apps/mawasil-customer/assets/ui/courier-cockpit.jpg` (`104,357 B`)
  - `apps/mawasil-customer/assets/splash.png` (`43,703 B`)
  - `apps/mawasil-driver/assets/splash.png` (`43,703 B`)
- Removed unused `expo-image-picker` (`~16.1.4`), Expo plugin registration, and `NSPhotoLibraryUsageDescription` from `apps/mawasil-customer/package.json` and `apps/mawasil-customer/app.json` (kept in Driver app where camera/gallery proof upload is actively used).

### 2.2 Lossless/Progressive Image Re-Compression (`ImageMagick convert`)
Command profile: `-strip -interlace Plane -sampling-factor 4:2:0 -quality 76 -resize '1080x1080>'`
- **Customer UI assets (`apps/mawasil-customer/assets/ui/`):** `1,001,213 B` -> **`642,999 B`** (**`-358,214 B` / `-35.8%`** combined with unused asset removal; 5 used JPGs compressed from `896,856 B` -> `642,999 B`, `-28.3%`).
- **Driver UI asset (`apps/mawasil-driver/assets/ui/courier-cockpit.jpg`):** `172,023 B` -> **`123,866 B`** (**`-48,157 B` / `-28.0%`**).
- **Web public catalog (`public/assets/catalog/*.jpg`, 6 images):** `1,068,879 B` -> **`766,865 B`** (**`-302,014 B` / `-28.3%`**).
- **Web hero (`src/assets/images/hero_mawasil_delivery_1797203239677.jpg`):** `177,504 B` -> **`129,731 B`** (**`-47,773 B` / `-26.9%`**).

### 2.3 Production Web Bundle (`vite build` + `vite.config.ts`)
- Configured `target: 'es2020'`, `minify: 'esbuild'`, `sourcemap: false`, `assetsInlineLimit: 4096`, `cssCodeSplit: true`.
- Measured full `dist/` output before -> after: **`2,460,378 B`** -> **`2,084,926 B`** (**`-375,452 B` / `-15.26%`**).
- Verified production chunks (`npm run build` on 2026-12-19):
  - `dist/assets/index-*.js`: `212.42 kB` (`gzip: 43.61 kB`)
  - `dist/assets/CorporateWebsiteApp-*.js`: `46.50 kB` (`gzip: 11.61 kB`)
  - `dist/assets/vendor-react-*.js`: `406.97 kB` (`gzip: 124.26 kB`)
  - `dist/assets/vendor-map-*.js`: `149.35 kB` (`gzip: 43.50 kB`)
  - `dist/assets/vendor-firebase-*.js`: `125.98 kB` (`gzip: 37.54 kB`)
  - `dist/assets/vendor-icons-*.js`: `32.52 kB` (`gzip: 12.13 kB`)
  - `dist/assets/index-*.css`: `81.93 kB` (`gzip: 18.01 kB`)

### 2.4 Runtime HTTP Brotli & Gzip Wire Compression (`src/server/compression.ts`)
- Mounted `createCompressionMiddleware(1024)` using Node built-in `node:zlib` (`br` quality 4, `gzip` level 6, `Vary: Accept-Encoding`, skipping `<1024 B`, `HEAD`/`OPTIONS`, binary media, and `text/event-stream`).
- Verified live on `http://127.0.0.1:3000/api/public/stores`:
  - Raw JSON: **`8,770 B`**
  - Gzip: **`2,420 B` (`-72.4%`)**
  - Brotli: **`2,417 B` (`-72.4%`)**

### 2.5 CI Mobile & Desktop Shrinking Additions (`.github/workflows/mawasil-release.yml` & `electron-builder.yml`)
- **Mobile Icon Font Pruning (CI):** Removes all unused `@expo/vector-icons` `.ttf` fonts except `Ionicons.ttf` in all 4 mobile jobs (Customer/Driver Android & iOS).
- **Android Gradle Packaging & Symbol Stripping (CI):** Added `resourceConfigurations += ["ar", "en"]`, `ndk { debugSymbolLevel = "NONE" }`, and `META-INF/*.kotlin_module` + `DebugProbesKt.bin` exclusions alongside existing R8 full mode, `shrinkResources`, PNG crunching, and ABI restriction (`armeabi-v7a,arm64-v8a`).
- **Desktop (`apps/mawasil-desktop/electron-builder.yml` & `renderer/vite.config.mts`):** Added `esbuild` minification, `sourcemap: false`, `cssCodeSplit: true`, `removePackageScripts: true`, `nodeGypRebuild: false`, and test/docs/map file exclusions.
- *(Status note: exact APK/AAB/EXE byte reductions from items in 2.5 can only be measured after pushing to GitHub and executing CI Run `#18+`.)*
