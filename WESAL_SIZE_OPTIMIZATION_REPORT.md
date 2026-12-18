# WESAL Size Optimization Report (< 250 MB Target)

## Verified Local Disk & Web Bundle Measurements
- **Production Web Archive (`/tmp/WESAL-Web-Production.tar.gz`)**: **`1.8 MB`** (well under 250 MB — **99.3% below limit**).
- **Compiled `dist/`**: **`2.9 MB`**.
- **Workspace Disk Breakdown (after deleting `backups/` 13M)**:
  - Total `.`: **`309 MB`** (includes `node_modules`: `268 MB`, NOT deployed in standalone bundle)
  - `apps/`: `21 MB` | `.aistudio/`: `16 MB` | `dist/`: `2.9 MB` | `src/`: `1.1 MB` | `public/`: `1.1 MB` | `tests/`: `52 KB` | `.github/`: `30 KB` | `uploads/`: `0`

## Previous Optimization Measures Confirmed On Disk
- `/.dockerignore` excludes `.git`, `.aistudio`, `.playwright-cli`, `node_modules`, `apps/*/node_modules`, `apps/*/dist-*`, `apps/*/android`, `apps/*/ios`, `apps/*/release`, `backups`, `*.apk/*.aab/*.ipa/*.exe/*.tar.gz`.
- `package.json` uses lightweight `@firebase/app` + `@firebase/auth` instead of the 151 MB `firebase` umbrella; removed unused `@google/genai`, `motion`, `autoprefixer`, `esbuild`.
- `server.ts` dynamically imports `vite` only when `!isProd`.

## Published Release `v2.4.0-13` Artifact Sizes (ALL < 250 MB)
| Asset | Size (MB) | Exact Bytes | Limit Status |
|---|---:|---:|---|
| `WESAL-Web-Production.tar.gz` | 2.71 MB | 2,838,852 | PASS (< 250 MB) |
| `WESAL-Customer.apk` | 56.69 MB | 59,444,890 | PASS (< 250 MB) |
| `WESAL-Customer.aab` | 38.90 MB | 40,787,480 | PASS (< 250 MB) |
| `WESAL-Driver.apk` | 55.99 MB | 58,708,118 | PASS (< 250 MB) |
| `WESAL-Driver.aab` | 38.23 MB | 40,081,819 | PASS (< 250 MB) |
| `WESAL-Desktop-Setup.exe` | 84.17 MB | 88,258,162 | PASS (< 250 MB) |
| `WESAL-Customer-iOS.ipa` | — | — | BLOCKED (missing from release; failed step 8) |
| `WESAL-Driver-iOS.ipa` | — | — | BLOCKED (missing from release; failed step 8) |
