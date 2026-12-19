# WESAL | وِصَال — التقرير التنفيذي الموحد (Honest Engineering Report)

- **المشروع**: منظومة وِصَال | WESAL للتجارة والتوصيل وإدارة المطاعم والعمليات
- **المستودع**: `https://github.com/m415331415331m/M` (فرع `main`، وسم الإصدار السابق المرجعي `v2.4.0-17`)
- **المالك والدعم الفني**: شركة المعمري تك للبرمجيات — م. محمود المعمري | `+967 771 540 727`
- **معيار الحالة الصارم المستخدم في هذا التقرير**: `VERIFIED` | `PARTIALLY VERIFIED` | `BLOCKED` | `FAILED` | `NOT STARTED`

---

## 1. ملخص الحالة التنفيذية الشاملة

| المجال / المكون | الحالة المعتمدة | ملخص التحقق والأدلة الفعلية |
|---|---|---|
| الخادم والواجهات البرمجية (`server.ts`, Express, PostgreSQL) | `VERIFIED` | 53 جدولاً و121 فهرساً على PostgreSQL؛ `9/9` اختبارات خادم وأمن وتزامن، و`1/1` اختبار دورة حياة E2E كامل |
| نواة الأعمال والتسعير وأوضاع البوابة (`src/core/*`) | `VERIFIED` | `22/22` اختبارات وحدة ناجحة (`npm test`) تغطي المحرك، التسعير، الأوفلاين، ووضعي الويب |
| توحيد نظام التصميم ومنع تعارض التنقل (`src/index.css`, Web Portals) | `VERIFIED` | إزالة درج الجوال المتنافس في `CustomerWebsiteApp` (شريط سفلي واحد فقط)، وإصلاح تباين الوضع الداكن فوق Tailwind v4 |
| الوضع المزدوج للويب (`testing` vs `production`) | `VERIFIED` | `testing`: يظهر زر **«دخول الأنظمة»**؛ `production`: يختفي الزر كلياً وتُحجب مسارات الإدارة بـ `DesktopRequiredNotice` |
| الأمان وفصل الصلاحيات والسباقات المتزامنة | `VERIFIED` | إزالة تسرب `passwordHash`، منع ترقية/تعديل `SUPER_ADMIN` لغيره، إبطال جلسات المعطّلين فوراً، وقفل سباق المناديب `[200, 409]` |
| التحقق البصري الحي بالمتصفح الحقيقي (`Playwright`) | `VERIFIED` | 15 لقطة ويب + إنتاج موثقة بصرياً (نهاري/داكن/عربي/إنجليزي/جوال)، `0` أخطاء Console، و`0` Overflow |
| معاينة واجهة سطح المكتب (`apps/mawasil-desktop/renderer`) | `PARTIALLY VERIFIED` | ترجمة كاملة + لقطتا معاينة Chromium (`desktop_console_login.png`, `desktop_console_ready.png`)؛ تغليف `.exe` محجوب محلياً |
| المعرض التفاعلي للواجهات (`WESAL_UI_SHOWCASE/index.html`) | `VERIFIED` | صفحة HTML مستقلة تدعم الفلاتر وRTL/LTR وLight/Dark وتعرض جميع اللقطات الفعلية مع الحالة الصادقة |
| بناء Android APK (`apps/customer-mobile`, `apps/driver-mobile`) | `BLOCKED` | ترجمة `esbuild` ناجحة (`exit 0`)، لكن تجميع `.apk` محجوب محلياً لعدم توفر `Android SDK / Gradle` في حاوية Linux (مهيأ في CI) |
| بناء Windows NSIS `.exe` و iOS `.ipa` محلياً | `BLOCKED` | غير متاحين داخل حاوية Linux لعدم توفر `macOS/xcodebuild` وأداة تغليف Windows NSIS التنفيذية (CI مهيأ في `.github/workflows/mawasil-release.yml`) |

---

## 2. الإصلاحات الهندسية والأمنية المنفذة في هذه الجولة

1. **إصلاحات نوعية في البوابات ونظام التصميم**:
   - `/src/portals/AdminPortalApp.tsx`: تصحيح خاصية `item.labelAr` إلى `item.ar` وحسم خطأ TypeScript (`npx tsc --noEmit` يمر بـ `0` أخطاء).
   - `/src/portals/CustomerWebsiteApp.tsx`: إزالة درج التنقل الجانبي في الجوال لتطبيق قاعدة التنقل الأحادي الخالي من التعارض (شريط سفلي واحد فقط)، وإضافة حراس `Array.isArray(...)` في `loadMarketplace()`.
   - `/src/portals/CorporateWebsiteApp.tsx`: توحيد الرأس والألوان الداكنة والفاتحة مع توكنات `.wesal-portal`.
   - `/src/index.css`: نقل قواعد الوضع الداكن الخاصة بـ `.wesal-portal` خارج `@layer components` لضمان تفوقها الصحيح على `@layer utilities` في Tailwind v4.
2. **إصلاحات التزامن الفوري ومنع التصادم**:
   - `/src/server/routesEnterpriseAddons.ts`: تضمين معرّف العميل في بث `wsHub.broadcast('order:status_changed', ...)` عند تنفيذ `POST /api/admin/orders/:id/override-status`.
   - `/src/server/routes.ts`: ترتيب الأقفال في `POST /api/driver/offers/:id/accept` بصورة خالية من الـ Deadlock (قفل ذري لجدول `orders WHERE status='READY_FOR_PICKUP' AND driver_id IS NULL` أولاً، ثم تحديث العرض الفائز `ACCEPTED` والعروض المنافسة `EXPIRED` مع بث `driver:offer_expired`).
3. **إغلاق الثغرات الأمنية (`PATCH /api/admin/users/:id` و CORS و RBAC)**:
   - منع إرجاع `passwordHash`، ومنع غير `SUPER_ADMIN` من تعديل أو منح صلاحية `SUPER_ADMIN`، ومنع تعطيل النفس، وإلغاء الجلسات النشطة فوراً فور التعطيل (`401`).
   - تدقيق الاعتماديات عبر `bun audit v1.4.5`: `0` ثغرات حرجة أو عالية، وتحذير `1 moderate` فقط خاص بأداة التطوير `drizzle-kit > esbuild`.

---

## 3. نتائج الاختبارات الآلية والتحقق من الوضعين (Testing & Production)

- **اختبارات النواة (`npm test`)**: **22 / 22 PASSED** (`src/core/*.test.ts` متضمناً `webPortalMode.test.ts`).
- **اختبارات الخادم والأمن والتزامن (`npx tsx --test src/server/*.test.ts`)**: **9 / 9 PASSED** (`compressionAndProviders`, `externalProviders`, `githubReleases`, `realtimeAndConcurrency`, `securityAudit`).
- **اختبار دورة الطلب التجارية الشاملة (`npx tsx --test tests/e2e_ecosystem.test.ts`)**: **1 / 1 PASSED** (`13.8s`).
- **تحقق بناء الإنتاج الفعلي (`VITE_WEB_PORTAL_ENTRY_MODE=production`)**:
  - تشغيل الخادم بوضع الإنتاج (`NODE_ENV=production`) على منفذ اختباري والتحقق عبر Chromium الحقيقي: زر `[data-testid="system-portals-trigger"]` غير موجود مطلقاً (`false`)، ومسار `/merchant` يعرض `DesktopRequiredNotice` صراحةً.
- **معرض الواجهات التفاعلي**: افتح الملف `/WESAL_UI_SHOWCASE/index.html` لاستعراض 17 لقطة حقيقية مفلترة حسب الدور واللغة والمظهر ووضع الإنتاج، إضافة إلى توضيح حالات الحظر الأصلي الصادقة.
