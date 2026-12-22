# WESAL Desktop — Vite 8 Oxc Migration & Clean-Room Verification

- **Package:** `apps/mawasil-desktop` (`wesal-desktop@2.4.0`)
- **Failure Fixed:** `Failed to load transformWithEsbuild` / `Cannot find package 'esbuild'` during `Build WESAL-Desktop-Setup.exe (Windows)`
- **Status:**
  - Renderer + Electron Main TS/Vite/Oxc Build & Clean-Room Isolated Verification: `VERIFIED`
  - Windows NSIS `.exe` Installer Packaging: `BLOCKED` locally inside Linux container (requires `windows-latest` CI runner with NSIS/`makensis`)

---

## 1. Exact Code Changes Implemented

### 1.1 `apps/mawasil-desktop/renderer/vite.config.mts`
- Replaced deprecated `minify: 'esbuild'` (which crashed in Vite `8.4.5` whenever `esbuild` was absent from `apps/mawasil-desktop/node_modules`) with Vite 8's built-in native minifier **`minify: 'oxc'`**.
- Eliminated CommonJS `__dirname` usage in `.mts` ESM module in favor of `path.dirname(fileURLToPath(import.meta.url))`.
- Replaced deprecated `rollupOptions` with `rolldownOptions` and configured `manualChunks` (`vendor-react`, `vendor-icons`) plus `assetsInlineLimit: 4096`, `chunkSizeWarningLimit: 450`, `sourcemap: false`, `cssCodeSplit: true`.

### 1.2 Root `vite.config.ts`
- Proactive prevention: changed `minify: 'esbuild' as const` to **`minify: 'oxc' as const`** and `rollupOptions` to `rolldownOptions`, eliminating any dependency on hoisted `esbuild` in the main web production build as well.

### 1.3 `apps/mawasil-desktop/electron-builder.yml`
- Retained `compression: maximum`, `asar: true`, `removePackageScripts: true`, `electronLanguages: [ar, en-US]`, and Windows NSIS `x64` target.
- Added explicit exclusions `"!**/*.ts"` and `"!node_modules/**/@types/**"` so zero TypeScript source or declaration files bloat the ASAR archive.

---

## 2. Clean-Room Isolated Verification (Zero Parent `esbuild` Leakage)

To prove the CI `windows-latest` environment cannot trigger parent-hoisting false positives again:
1. Copied ONLY `apps/mawasil-desktop/{package.json, tsconfig.json, tsconfig.electron.json, electron-builder.yml, src/, renderer/, assets/}` into an isolated directory `/tmp/wesal-desktop-cleanroom` where `/tmp/node_modules` does not exist.
2. Installed dependencies fresh (`npm --prefix /tmp/wesal-desktop-cleanroom install --no-package-lock --no-audit --no-fund --legacy-peer-deps` — 393 packages).
3. Ran `npx tsc -p tsconfig.json --noEmit` -> **PASS (exit 0)**.
4. Ran `npx tsc -p tsconfig.electron.json --noEmit` -> **PASS (exit 0)**.
5. Ran `npm run build` -> **`vite v8.4.5` built in `318ms` with ZERO warnings and ZERO `esbuild` lookups**:
   - `dist-renderer/index.html`: `0.70 kB` (`gzip: 0.42 kB`)
   - `dist-renderer/assets/rolldown-runtime-Dl_DZoUm.js`: `0.59 kB` (`gzip: 0.35 kB`)
   - `dist-renderer/assets/vendor-icons-BSqhsLnK.js`: `30.85 kB` (`gzip: 11.27 kB`)
   - `dist-renderer/assets/index-DtzQKBX8.js`: `167.14 kB` (`gzip: 34.32 kB`)
   - `dist-renderer/assets/vendor-react-BTT9vO_F.js`: `404.18 kB` (`gzip: 122.79 kB`)
   - `dist-electron/main.js`: `5.6 KB` (`5,700+` bytes) & `dist-electron/preload.js`: `790 B`
6. Cleaned up `/tmp/wesal-desktop-cleanroom`.

*(Note: `npm run preflight` & `prebuildRiskAudit.test.ts` now fail any build immediately if `minify: 'esbuild'` is reintroduced without an explicit `esbuild` dependency or if `__dirname` appears in `vite.config.mts`.)*
