# WESAL (وِصَال) — Android Release Report (Customer & Driver)

> **Release Version**: `v2.4.0-13`  
> **Platforms**: Android SDK 35 (API Level 31+)  
> **Architecture**: React Native + Expo SDK 53 + Native Android Gradle + R8 Shrinking  

---

## 1. App Breakdown & Build Artifacts

### A. WESAL Customer App (`apps/mawasil-customer`)
- **Package ID**: `com.wesal.customer`
- **Artifact Names**: `WESAL-Customer.apk`, `WESAL-Customer.aab`
- **Build Sizes**:
  - Uncompressed APK: **56.69 MB** (Under 250 MB threshold)
  - Android App Bundle (AAB): **38.90 MB** (Optimized for Play Store delivery splits)
- **Key Features Enabled**:
  - SWR memory cache (`45s` fresh window) for instant offline & online loading.
  - Yemeni Riyal (`YER`) localized formatting, Yemen phone verification (`+967` prefix auto-normalization).
  - Biometric quick sign-in & instant password reset (`/api/auth/biometric/*`).
  - Saved delivery addresses CRUD with live GPS coordinates.
  - Interactive store search, category filters, and customer favorites ("Heart" / القلب).
  - 5-step live order timeline (Restaurant accepted, prep, ready, courier assigned, delivered).
  - Real-time order chat with isolated socket channels and sound alerts (`src/lib/soundAlert.ts`).
  - Loyalty tier tracking (Bronze, Silver, Gold, Platinum) and support ticketing.
  - Self-service account deletion (`DELETE /api/auth/account`) with active-order guard (`409`).

### B. WESAL Driver App (`apps/mawasil-driver`)
- **Package ID**: `com.wesal.driver`
- **Artifact Names**: `WESAL-Driver.apk`, `WESAL-Driver.aab`
- **Build Sizes**:
  - Uncompressed APK: **55.99 MB** (Under 250 MB threshold)
  - Android App Bundle (AAB): **38.23 MB**
- **Key Features Enabled**:
  - Dispatch radar with live order assignment offers and countdown timers.
  - Honest GPS freshness check (`2-minute` max age threshold before warning).
  - Camera capture (`launchCameraAsync`) & gallery fallback (`launchImageLibraryAsync`) for pickup and delivery proof photos.
  - OTP delivery verification code entry and COD cash collection tracking.
  - Earnings dashboard (Today, Week, Month summaries and average delivery minutes).
  - Active sessions management (`/api/auth/sessions`) and self-service account deactivation.

---

## 2. Gradle & Android Build Verification
- **AGP / Gradle Version**: Gradle 8.8 / Android Gradle Plugin 8.5+ with JVM args `-Xmx3072m`.
- **R8 Proguard Shrinking**: Enabled via `android/gradle.properties` (`android.enableR8=true`) ensuring dead code elimination and bytecode minimization.
- **Security Gates**: No API secrets hardcoded in APK/AAB; dynamic API endpoint resolution via `EXPO_PUBLIC_API_URL` targeting `https://mawasil-ultimate-enterprise-ecosystem.ai.studio`.
- **Build Status**: **PASSED** in GitHub Actions Workflow Run `#13`.
