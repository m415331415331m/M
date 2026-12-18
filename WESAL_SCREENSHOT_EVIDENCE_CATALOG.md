# WESAL Screenshot Evidence Catalog

> Real headless Chromium screenshots captured via `playwright-cli` against live `http://localhost:3000` and archived outside the production bundle under `.aistudio/artifacts/computer_use/`.

| Filename | Route | Viewport | What Was Visually Verified |
|---|---|---|---|
| `r1-downloads-desktop.png` | `/downloads` | `1440×900` | Live Release `v2.4.0-13` cards, Android APK/Windows EXE sizes (`56.7 MB`, `56.0 MB`, `84.2 MB`) & iOS cards; flagged RTL `MB` order (fixed in `CustomerWebsiteApp.tsx` with `dir="ltr"`) |
| `r1-merchant-desktop.png` | `/merchant` | `1440×900` | Clean intentional Desktop-only architectural gate directing merchants to `WESAL Desktop` |
| `r1-admin-desktop.png` | `/admin` | `1440×900` | Clean intentional Desktop-only architectural gate directing admins to `WESAL Desktop` |
| `r2-home-desktop.png` | `/` | `1440×900` | Post-fix Arabic RTL storefront hero, obsidian-gold hierarchy, RTL-safe `<ChevronDown />` inside zone `<select>`, active coupons (`WESAL15`, `YEMEN500`, `MAWASIL15`), zero console errors |
| `r2-company-desktop.png` | `/company` | `1440×900` | Corporate portal hero, architecture cards, bilingual toggle, clean obsidian header |
| `r2-home-mobile.png` | `/` | `390×844` | Post-fix mobile layout: `scrollW: 390, clientW: 390, overflow: false`, unclipped cart icon `(0)` in header, clean bottom navigation bar |
| `r2-drawer-mobile.png` | `/` (drawer open) | `390×844` | RTL right-side navigation drawer, active `الرئيسية` highlight, backdrop dimming, clickable `+967 771 540 727` support footer |
