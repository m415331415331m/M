# WESAL (وِصَال) — Final Engineering & Release Status Report

- **Date (UTC):** 2026-12-19
- **Latest Published Release:** `v2.4.0-17` (`https://github.com/m415331415331m/M/releases/tag/v2.4.0-17`)
- **Production API URL:** `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`

---

## Executive Readiness Verdict

| Area | Status | Verified Facts |
|---|---|---|
| **Web Portal, Merchant, KDS, Admin, SysAdmin & Central API** | `PASS` | `tsc --noEmit` clean; `npm run build` (`2,084,926 B`, `-15.26%`); PostgreSQL `53` tables / `121` indexes; live Brotli/Gzip compression (`-72.4%` JSON wire); `18/18` core + `7/7` server + full E2E suite passed; Desktop `1440x900` & Mobile `390x844` Playwright audit passed with `0` console errors |
| **Android Apps (`Customer` & `Driver`)** | `PASS` (`v2.4.0-17`) | Published APKs (`28.80 MB` & `28.10 MB`, `-49%`) & AABs (`22.40 MB` & `21.73 MB`, `-42%`); locally upgraded with `wss://` realtime sync, `-35.8%` Customer / `-28.0%` Driver image compression, unused `expo-image-picker` removal from Customer, and Gradle font/resource/symbol pruning queued for next CI run |
| **Windows Desktop App** | `PASS` (`v2.4.0-17`) | Published NSIS `WESAL-Desktop-Setup.exe` (`77.03 MB`, `-8.5%`); renderer Vite `esbuild` & `electron-builder.yml` pruning rules tightened locally for next CI run |
| **Apple iOS Apps (`Customer` & `Driver`)** | `PARTIAL` / `BLOCKED` | Run `#17` failed at Step 8 (`xcodebuild`). `.github/workflows/mawasil-release.yml` patched (`dist` cleanup, `ios/.xcode.env.local`, Pod `post_install` unsigned resource-bundle fix, error log dump). Next CI run required to verify unsigned `.ipa`; signed App Store `.ipa` `BLOCKED` on Apple Developer credentials |
| **External Gateways (SMS/SMTP/FCM/Payment)** | `PARTIAL` / `BLOCKED` | Real transport dispatchers implemented & tested in `src/server/externalProviders.ts`; live production dispatch `BLOCKED` on setting `SMS_API_KEY`, `SMTP_HOST`, `FCM_SERVER_KEY`, and payment merchant secrets |
| **Physical Hardware Device Testing** | `BLOCKED` | No physical Android/iOS/Windows hardware attached to container environment |
