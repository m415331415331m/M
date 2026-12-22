# WESAL | وِصَال — Resource & Icon Font Integrity Report

- **Status:** `VERIFIED` (zero missing static assets, all 19 `@expo/vector-icons` `.ttf` fonts intact, Android `res/raw/keep.xml` protection implemented)

---

## 1. Static Binary Assets Verified

| App | Assets Checked | Verification Result |
|---|---|---|
| **WESAL Desktop** (`apps/mawasil-desktop/assets`) | `icon.ico` (`101K`), `icon.png` (`6.0K`) | `VERIFIED` (non-empty, configured in `electron-builder.yml` & `src/main.ts`) |
| **WESAL Customer** (`apps/mawasil-customer/assets`) | `icon.png` (`677K`), `adaptive-icon.png` (`677K`), `splash-icon.png` (`677K`), `ui/coffee-retail.jpg` (`114 kB`), `ui/customer-hero.jpg` (`130 kB`), `ui/grocery-market.jpg` (`127 kB`), `ui/pharmacy-care.jpg` (`68.4 kB`), `ui/yemeni-cuisine.jpg` (`204 kB`) | `VERIFIED` (`expo export` resolved all 24 assets cleanly) |
| **WESAL Driver** (`apps/mawasil-driver/assets`) | `icon.png` (`705K`), `adaptive-icon.png` (`705K`), `splash-icon.png` (`705K`), `ui/courier-cockpit.jpg` (`124 kB`) | `VERIFIED` (`expo export` resolved all 20 assets cleanly) |
| **Web Production (`dist/`)** | `hero_mawasil_delivery_1797203239677-BRFS_4ww.jpg` (`129.73 kB`), `dist/index.html` (`2.35 kB`), CSS + lazy portal chunks | `VERIFIED` (`npm run build` copied `src/assets` cleanly) |

---

## 2. Vector Icon Fonts Integrity (`@expo/vector-icons ^14.1.0`)

Verified directly inside Metro `expo export` output (`24` assets for Customer, `20` for Driver):
- `Ionicons.ttf` (`443 kB`)
- `AntDesign.ttf` (`70.3 kB`)
- `MaterialCommunityIcons.ttf` (`1.15 MB`)
- `MaterialIcons.ttf` (`357 kB`)
- `FontAwesome.ttf` (`166 kB`), `FontAwesome5_*` (`370.7 kB`), `FontAwesome6_*` (`701 kB`), `Fontisto.ttf` (`314 kB`), `Entypo.ttf` (`66.2 kB`), `EvilIcons.ttf` (`13.5 kB`), `Feather.ttf` (`56.2 kB`), `Foundation.ttf` (`57 kB`), `Octicons.ttf` (`49.4 kB`), `SimpleLineIcons.ttf` (`54.1 kB`), `Zocial.ttf` (`25.8 kB`).

### Protection Against R8 Resource Stripping (Android)
- `scripts/ci-patch-android-gradle.mjs` emits `android/app/src/main/res/raw/keep.xml` (`tools:keep="@raw/*,@font/*,@drawable/node_modules_*,@drawable/assets_*"`) so AGP's Resource Shrinker cannot delete Metro-bundled `res/raw/*_ionicons.ttf` files whose names live inside Hermes bytecode.
- CI Step 11 inspects **both** `.apk` and `.aab` via `unzip -l` and asserts `ionicons.*\.ttf$` exceeds `10,000 bytes`.
