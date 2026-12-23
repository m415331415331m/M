# WESAL Desktop Build Verification Report

## Verdict
- **TypeScript & Renderer/Electron Builds:** `READY (PASS)`
- **Windows NSIS Installer (`.exe`):** `BLOCKED` (Requires Windows CI runner for `electron-builder` NSIS packaging)

## Verified Build Measurements (Measured Live)
- `apps/mawasil-desktop/tsconfig.json` & `tsconfig.electron.json`: **PASS (0 errors)**
- `npm --prefix apps/mawasil-desktop run build`: **PASS**
  - `apps/mawasil-desktop/dist-electron`: **7.0 KB**
  - `apps/mawasil-desktop/dist-renderer`: **603 KB** (built with Vite 8.4.5 + native Oxc minification in `505ms`)
    - `index.html`: `0.70 kB` (gzip `0.42 kB`)
    - `vendor-icons`: `30.85 kB` (gzip `11.27 kB`)
    - `index`: `178.72 kB` (gzip `36.88 kB`)
    - `vendor-react`: `404.18 kB` (gzip `122.79 kB`)

## Packaging & Security Guardrails
- `apps/mawasil-desktop/electron-builder.yml` verified by preflight: `asar: true`, `compression: maximum`, `target: nsis`, bilingual AR/EN support.
- `renderer/vite.config.mts` uses `minify: 'oxc'` with no implicit `esbuild` and no `__dirname` usage.
- Native OS notifications (`bridge?.notify(...)`), WS `notification:read` / `notification:preferences_updated` sync, Admin Outbox Health panel, and Merchant category/preference controls verified in Desktop renderer.
