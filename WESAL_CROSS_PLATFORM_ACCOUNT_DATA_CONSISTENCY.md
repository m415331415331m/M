# WESAL — Cross-Platform Account & Data Consistency Architecture

This document defines the unified identity, phone normalization, session isolation, and cache synchronization rules implemented across WESAL Web, API, Mobile Apps (`com.wesal.customer`, `com.wesal.driver`), and Desktop Console.

---

## 1. Canonical Phone & Identity Resolution Rules (`src/core/identity.ts`)

1. **Digit Normalization (`normalizeDigits`)**:
   - Converts Arabic-Indic (`٠-٩`) and Eastern Arabic/Persian (`۰-۹`) numerals to ASCII (`0-9`) prior to validation or DB lookup.
2. **Canonical Storage (`normalizePhone`)**:
   - Strips spaces, dashes, parentheses, and `+` / `00` international prefixes.
   - Normalizes Yemeni numbers (`9 digits` starting with `7` e.g. `771540727`, `07XXXXXXXX`, `9677XXXXXXXX`, `+9677XXXXXXXX`) into canonical E.164 format: **`+9677XXXXXXXX`**.
   - Preserves valid non-Yemeni E.164 numbers (`10–15` digits prefixed with `+`).
3. **Duplicate Prevention Across All Write Entrypoints**:
   - `POST /api/auth/register`: Rejects invalid/unparseable phones (`400`) and any phone whose `extractPhoneDigitsVariants(...)` matches an active user (`409 Conflict`).
   - `PATCH /api/auth/profile`: Normalizes updated phone, verifies uniqueness against all other active users (`409 Conflict`), and broadcasts `user:updated` via WebSocket.
   - `POST /api/auth/otp/verify`: Normalizes verified phone and blocks linking a phone already owned by another active account (`409 Conflict`).
   - `POST /api/auth/firebase`: Resolves user by `users.uid` **first**, falls back to `email`, auto-provisions both `customers` and `wallets` inside a transaction on new signup, rejects suspended users (`401`), and deduplicates phone ownership.
4. **Deterministic Multi-Match Login (`POST /api/auth/login`)**:
   - Never guesses with `.limit(1)` when legacy rows share a phone number (e.g., existing Dev DB users `996` and `1022` on `771540727`).
   - Evaluates up to 10 active candidate accounts, verifies `passwordHash` across candidates without leaking pre-auth role/existence details, enforces `expectedPortal` post-password, and returns `409 Conflict` asking for email login if >1 active accounts match both phone and password.

---

## 2. Cross-Platform Session & Cache Isolation

### 2.1 Web Clients (`src/lib/apiClient.ts`, `src/core/networkResilience.ts`, `src/portals/*.tsx`)
- `setInMemoryToken(nextToken)` immediately clears `inFlightGets` and `clearSwrCache()` whenever the token changes or clears.
- `CustomerWebsiteApp`, `MerchantPortalApp`, `AdminPortalApp`, and `SystemAdminApp` clear all user-bound React state (`wallet`, `walletTxs`, `addresses`, `selectedAddressId`, `favorites`, `orders`, `notifications`, `tickets`, `userSessions`, `loyaltyPoints`, `dashboard`, `liveOps`, `finance`, etc.) on:
  - Explicit logout
  - `session:revoked` WebSocket event
  - Unauthenticated `/api/auth/session` response
  - `401` / `403` role mismatch

### 2.2 Mobile Clients (`apps/mawasil-customer`, `apps/mawasil-driver`)
- **User-Scoped Private GET Caches**: Private endpoints (`/api/customer/*`, `/api/driver/*`, `/api/notifications`, `/api/support/*`, `/api/auth/*`) are keyed strictly by `u:${activeCacheUserId}:${url}` in both `memoryGetCache` and `AsyncStorage`.
- **Zero Unscoped Private Hydration**: Reads from private cache are refused when `!activeCacheUserId`.
- **Atomic Switch / Logout Eviction**:
  - `setStoredToken(null)` wipes `activeCacheUserId`, `inFlightGets`, `memoryGetCache`, and persisted private `AsyncStorage` entries.
  - `AuthGate.tsx` awaits `invalidateApiCache()` and resets token/user/driver cache before persisting a new login or registration.
  - `apps/mawasil-driver/App.tsx` checks `cachedDriver.userId === cachedUser.id` on boot so stale driver profiles from a previous user never hydrate.

---

## 3. Environment Parity & DB Integrity Verification

- **Important Operational Note**: Consistent account data requires clients to target the same API origin/database. Packaged native releases default to `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`, whereas local browser previews target `http://localhost:3000`.
- **Dev DB Safety Audit (2026-12-26)**: Verified post-E2E that all baseline Dev DB records remained strictly unmodified:
  - `users`: ID `1` (`saeed.mamri2017@gmail.com`), ID `30` (`mhmwdsdlmmr@gmail.com`), ID `996` (`mahmoud@gmail.com`), ID `1022` (`mahmoudr@gmail.com`)
  - `stores`: ID `97` («هرفي»), ID `102` («مطعم ريماس»)
  - `orders`: ID `325` (`MW-2026-579880`), ID `326` (`MW-2026-934503`)
