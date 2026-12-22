# WESAL | وِصَال — Zero-Regression Verification Report

- **Verification Baseline:** Post-edit clean workspace checks across Web, Server, Desktop, Customer Mobile, and Driver Mobile.
- **Status:** `VERIFIED`

---

## 1. Regression Guard Checkpoints

| Area Protected Against Regression | Automated Check | Outcome |
|---|---|---|
| **Login Isolation & Generic Portal Errors** (`src/server/routes.ts`, `authTokens.ts`, all 3 portals + mobile + desktop) | `src/server/loginResilience.test.ts` | `VERIFIED` — Wrong logins isolate cleanly; wrong-portal errors never disclose whether an account is Admin/Driver/Merchant/Customer |
| **Customer Support Ticket Wiring** (`CustomerWorkspace.tsx` `submitSupportTicket` & Driver `submitTicket`) | `apps/mawasil-customer` & `apps/mawasil-driver` `tsc --noEmit` + `ci-preflight-verify.mjs` | `VERIFIED` — Zero `TS2304` or missing symbol regressions |
| **Vector Icon Fonts (`AntDesign.ttf`, `Ionicons.ttf`, etc.)** | `ci-preflight-verify.mjs` + `expo export` asset manifest + Android `res/raw/keep.xml` | `VERIFIED` — Zero font-deletion logic anywhere; all 19 `.ttf` fonts verified in Metro bundle |
| **Web & Desktop Production Build Toolchain** | `npm run build` + `apps/mawasil-desktop` clean-room test in `/tmp` | `VERIFIED` — Vite `8.4.x` builds strictly with native Oxc (zero implicit `esbuild`) |
| **Core Server + Security + Dispatch + E2E Flows** | `npm run test:ci` + 5 live DB/API integration suites | `VERIFIED` — `38/38` offline unit/audit tests + `5/5` live E2E/security/dispatch suites passed |
| **Environment Purity (`https://` & `wss://`)** | `ci-preflight-verify.mjs` scan across source & configs | `VERIFIED` — Zero temporary `ais-pre`/`ais-dev` URLs in codebase |
