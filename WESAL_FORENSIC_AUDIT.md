# وِصَال | WESAL — تقرير الفحص الجنائي المعماري والبرمجي (Forensic Code & Runtime Audit)

> قواعد المنهجية الصارمة: لا يُذكر هنا إلا ما تم التحقق منه مباشرة في الكود المصدري أو التنفيذ الفعلي داخل بيئة المشروع، باستخدام حالات التحقق المعتمدة حصراً (`VERIFIED`, `PARTIALLY VERIFIED`, `BLOCKED`, `FAILED`, `NOT STARTED`).

---

## 1. ملخص الحالة الحقيقية المكتشفة قبل التعديل

| المكوّن / المحور | الملفات المعنية | الحالة المكتشفة | السبب الجذري | الإجراء الهندسي المعتمد |
|---|---|---|---|---|
| وضع دخول الأنظمة على الويب (§14) | `src/App.tsx`, `src/portals/CustomerWebsiteApp.tsx` | **MISSING FEATURE FLAG** | `App.tsx` كان يحظر `/merchant` و`/admin` و`/sysadmin` دائماً، ولا توجد قائمة «دخول الأنظمة» في التطوير/الاختبار | إنشاء `src/core/webPortalMode.ts` لدعم `development`/`testing`/`production` وربط «دخول الأنظمة» في الويب |
| دورة حياة الطلب الكاملة (§15) | `src/core/orderEngine.ts`, `src/server/routesEnterpriseAddons.ts` | **PARTIAL** | 10 حالات فقط بدون `FAILED`, `REFUND_PENDING`, `REFUNDED` | إضافة الحالات الثلاث وقواعد انتقالها والصلاحيات والاسترجاع المالي الذري |
| التنافس على قبول طلب المندوب (§7) | `src/server/routes.ts` (`/driver/offers/:id/accept`) | **RACE WINDOW** | كان التحقق من `READY_FOR_PICKUP` و`driverId === null` يسبق جملة `UPDATE` بدون شرط `WHERE` ذري على `orders` و`driver_assignments` | شرط تحديث ذري `WHERE status = 'READY_FOR_PICKUP' AND driver_id IS NULL` + إلغاء العروض الموازية فور القبول |
| WebSockets القلبية والتسلسل (§6) | `src/server/wsHub.ts`, `src/lib/apiClient.ts`, `apps/*/src/api/client.ts` | **PARTIAL** | البث الموجه يعمل لكن بدون `ping/pong` heartbeat وبدون `seq` تسلسلي وبدون إزالة التكرار `eventId` في العميل | إضافة Heartbeat كل 25 ثانية، رقم `seq` متزايد، ومعالج `ping`/`resync` وإزالة تكرار `eventId` |
| تسرب `passwordHash` وصلاحيات المستخدمين (§17) | `src/server/routes.ts` (`PATCH /api/admin/users/:id`) | **CRITICAL SECURITY DEFECT** | `.returning()` يرجع سجل المستخدم كاملاً متضمناً `passwordHash`، ولا يقيد ترقية `SUPER_ADMIN` | استبعاد `passwordHash` كلياً، منع ترقية `SUPER_ADMIN` لغير `SUPER_ADMIN`، ومنع تعطيل النفس وإلغاء الجلسات عند التعطيل |
| تهيئة CORS في الخادم (§17) | `server.ts` | **MEDIUM RISK** | إرجاع `Access-Control-Allow-Origin: '*'` عند غياب `Origin` | إرسال `Access-Control-Allow-Origin` فقط لـ `Origin` مصرّح به وعدم استخدام `*` |
| تنافس التنقل في الجوال والويب (§4.3) | `CustomerWorkspace.tsx`, `DriverWorkspace.tsx`, `CustomerWebsiteApp.tsx` | **UX CONFLICT** | تطبيق العميل والمندوب يستخدمان شريط تبويب سفلي + زر قائمة جانبية (`AnimatedSideDrawer`) بنفس الروابط | توحيد التنقل الأساسي عبر Bottom Tabs فقط في الجوال وإزالة ازدواجية القائمة، وتقليل روابط Header الويب إلى 3 مناطق واضحة |
| توحيد التصميم والوضع الليلي (§4 & §5) | `MerchantPortalApp.tsx`, `AdminPortalApp.tsx`, `SystemAdminApp.tsx`, `Desktop App.tsx` | **INCONSISTENT** | تفاوت ألوان الأسطح (`#FAF9F7` مقابل `#F6F7F9` و`#F7F6F3`)، وغياب زر Light/Dark في بوابات التاجر والإدارة وإدارة النظام على الويب | إنشاء `src/design-system/tokens.ts` وتوحيد التباين وزر Light/Dark وRTL/LTR والخطوط (`Cairo`, `IBM Plex Sans Arabic`, `Plus Jakarta Sans`, `JetBrains Mono`) |
| فحص الاعتماديات (`bun audit`) | `package.json`, `package-lock.json` | **PARTIALLY VERIFIED** | ثغرة واحدة متوسطة (`moderate`) في حزمة التطوير `drizzle-kit > esbuild <=0.24.2` فقط؛ 0 ثغرات حرجة أو عالية في الإنتاج | توثيقها بصدق في تقرير الأمن و`walkthrough.md` بدون التأثير على حزم الإنتاج (`vite` يستخدم `esbuild 0.28.x`) |
| بناء Android / iOS / Windows المحلي | بيئة Google AI Studio Linux | **BLOCKED LOCALLY / READY IN CI** | لا توجد بيئة Android SDK / Xcode macOS / NSIS Windows محلياً، لكن CI GitHub Actions مهيأة وإصدار `v2.4.0-17` منشور مسبقاً على GitHub | عدم ادعاء التوقيع أو التشغيل على أجهزة حقيقية محلياً مع توثيق البناءات المتحققة vs المحجوبة بوضوح |

---

## 2. مبدأ التحقق المعتمد
لا تُعتمد أي نقطة إلا بعد تنفيذ أمرها أو اختبارها الفعلي:
- اختبارات المحرك والمنطق النقي (`npx --yes tsx --test src/core/*.test.ts`)
- اختبارات الخادم والتزامن والأمن (`npx --yes tsx --test src/server/*.test.ts`)
- اختبار المنظومة الشامل على PostgreSQL الحقيقية (`npx --yes tsx --test tests/e2e_ecosystem.test.ts`)
- فحص TypeScript وVite Build (`compile_applet`, `lint_applet`, وفحص وضعي `testing` و`production`)
- فحص المتصفح الفعلي عبر Playwright (`1440x900` و`390x844`، الوضع النهاري/الليلي، العربية/الإنجليزية، دخول التاجر والإدارة في الوضع التجريبي وإخفاؤهما في الإنتاج).
