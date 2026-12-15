# MAWASIL GOLD — Authentication & Authorization Audit

**Audit Date:** 2026-12-14  
**Session Store:** PostgreSQL (`sessions` table + `login_attempts` + `password_reset_tokens` + `phone_otps`)

---

## 1. Cryptographic & Token Architecture (`src/server/authTokens.ts`)
- **Password Hashing:** Node `crypto.scrypt` with 16-byte random salt (`salt:64-byte-hex`) and constant-time comparison (`crypto.timingSafeEqual`).
- **Session Tokens:** HMAC-SHA256 signed `base64url(payload).base64url(signature)` tokens with `jti` (UUID), `userId`, `email`, `roleCode`, and 7-day `exp`.
  - Signing key derives from `process.env.SESSION_SECRET` (SHA-256 normalized) when >= 16 chars, with a secure CSPRNG per-boot fallback if unset.
- **Dual Transport:**
  - **Web Browsers:** `HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=604800` cookie (`mawasil_session`).
  - **Native Mobile (`com.mawasil.app`) & Desktop (`com.mawasil.desktop`):** `Authorization: Bearer <token>` stored in Android `expo-secure-store` (or Electron `safeStorage` / origin-isolated IPC).
- **Revocation Enforcement (`src/middleware/auth.ts`):** Every `requireAuth` call AND every WebSocket `/ws` handshake validates the signature AND checks the `sessions` table (`revokedAt IS NULL AND expiresAt > now()`). Revoking a session in SysAdmin immediately terminates both REST and WebSocket access.

---

## 2. Account Roles & Strict Portal Isolation

| Role Code | Client Allowed | Blocked From | Post-Login Destination |
| :--- | :--- | :--- | :--- |
| `CUSTOMER` | Web Storefront, Unified Android (`MOBILE`) | Desktop (`DESKTOP`), Admin, SysAdmin, Merchant, Driver | Storefront / Home Tabs |
| `DRIVER` | Unified Android (`MOBILE`) | Desktop (`DESKTOP`), Web Admin/Merchant, Driver Offers if KYC `!== 'APPROVED'` | Driver Onboarding KYC screen (if Pending/Rejected) OR Driver Active Console (if Approved) |
| `MERCHANT` | Desktop Console (`DESKTOP`) | Mobile (`MOBILE`) | Merchant + KDS Workspace (or KYC Onboarding if Pending) |
| `MERCHANT_STAFF` | Desktop Console (`DESKTOP`) | Mobile (`MOBILE`), Admin/SysAdmin, Unauthorized branches | Scoped Merchant Branch Operations (`store_staff`) |
| `ADMIN` | Desktop Console (`DESKTOP`) | Mobile (`MOBILE`), `/api/sysadmin/*` | Operations Admin Console |
| `SUPER_ADMIN` | Desktop Console (`DESKTOP`) | Mobile (`MOBILE`) | Full Operations Admin + System Administration Console |

---

## 3. Brute-Force, Bootstrap & Abuse Protections
1. **Login Brute-Force Lockout (`POST /api/auth/login`):** Tracks failures in `login_attempts`. Accounts reaching `12` failed attempts within `15 minutes` receive HTTP `429 Too Many Requests`.
2. **First-Run Super Admin Claim (`POST /api/auth/admin/claim`):**
   - Only succeeds when the seeded `saeed.mamri2017@gmail.com` account has `passwordHash === null` (verified via `/api/auth/admin/bootstrap-status` -> `needsClaim: false` currently because already claimed).
   - Once claimed, future claim calls return `409 Conflict` / rejected error preventing takeover.
3. **Merchant Staff Store Scoping (`resolveMerchantScope`):** Rejects access with `403 Forbidden` if a merchant or staff token requests a `storeId` they do not own or hold an active `store_staff` assignment for.
4. **Driver KYC Enforcement:**
   - Unapproved drivers (`PENDING` or `REJECTED`) cannot toggle online (`PATCH /api/driver/availability`), receive offers (`GET /api/driver/offers` returns `[]`), or accept/deliver jobs (`403` guard).
5. **Delivery Proof & OTP Support:** Drivers completing deliveries support `deliveryOtp` verification (enforced when store/platform setting `deliveryOtpRequired` is active) and `proofImageUrl` / recipient notes.
6. **WebSocket `/ws` Handshake (`src/server/wsHub.ts`):** Rejects unauthenticated or revoked tokens with close code `4001`. Broadcast events (`order:*`, `driver:location_updated`) are filtered by `storeIds`, `driverId`, `customerId`, and `ADMIN`/`SUPER_ADMIN` scopes so stores/drivers never leak peer telemetry.
