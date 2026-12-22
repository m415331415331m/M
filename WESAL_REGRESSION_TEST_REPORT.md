# WESAL_REGRESSION_TEST_REPORT

- **Status:** `VERIFIED`

## 1. الخطأ الأصلي
- خطر تراجع وظائف النظام (الطلبات، التوزيع، المحفظة، الاتصال الداخلي، عزل الأدوار، تذاكر الدعم) أثناء إصلاحات TypeScript وGradle وCI.

## 2. السبب الجذري
- الحاجة لاختبارات شاملة بعد كل تعديل في مسار الدعم والمصادقة والمزامنة اللحظية.

## 3. الملفات المتأثرة
- `src/server/routes.ts` (`POST /api/support/tickets`)
- `apps/mawasil-customer/src/screens/CustomerWorkspace.tsx`
- `apps/mawasil-driver/src/screens/DriverWorkspace.tsx`

## 4. التعديل الفعلي
- تشديد التحقق من `orderId` و`category` وأطوال الحقول في `POST /api/support/tickets` دون كسر أي مسار قائم.
- الحفاظ على جميع بوابات العزل، الاتصال الداخلي WebRTC، التوزيع الذكي، التحديث اللحظي عبر WebSocket، RTL/LTR، والوضع الفاتح والداكن.

## 5. الاختبار المنفذ
- `npm run test:ci` (34 اختباراً: محرك الطلبات، التوزيع، الشبكة، الضغط Brotli/Gzip، البريد SMTP، روابط إصدارات GitHub)
- `src/server/realtimeAndConcurrency.test.ts` (WebSocket heartbeat/resync، عزل القنوات، منع السباق والتكرار)
- `src/server/smartDispatchAndRealStores.test.ts` (المطاعم الحقيقية، التوزيع التلقائي/اليدوي، حداثة GPS، قبول ورفض العروض)
- `tests/e2e_ecosystem.test.ts` (دورة الحياة الكاملة من التسجيل حتى التسليم والمحفظة والأمن)
- اختبار API/DB حي لتذاكر الدعم (رفض الحقول الفارغة `400`، رفض ربط طلب لمستخدم آخر `403`، رفض `orderId` غير صالح `400`، قبول تذكرة حقيقية `201`، ظهورها في `GET /api/support/tickets` و`GET /api/admin/tickets`، وحجب قائمة الإدارة عن العميل `403`).

## 6. نتيجة الاختبار
- `npm run test:ci`: **34/34 PASS**
- `realtimeAndConcurrency.test.ts`: **PASS**
- `smartDispatchAndRealStores.test.ts`: **PASS**
- `tests/e2e_ecosystem.test.ts`: **PASS**
- اختبار تذاكر الدعم الحقيقي: **PASS (`SUPPORT_TICKET_E2E_VERIFIED_OK`)**

## 7. دليل النجاح
- جميع أوامر الاختبار خرجت برمز خروج `0` دون أي اختبار فاشل أو متجاوَز أو معطَّل.

## 8. الأخطاء المتبقية
- لا توجد إخفاقات في اختبارات الانحدار المحلية.

## 9. تحديث مرونة تسجيل الدخول وتوحيد رسالة عدم تطابق نوع الحساب
- **Status:** `VERIFIED`
- **الملفات المحدثة:** `server.ts`, `src/server/authTokens.ts`, `src/server/routes.ts`, `src/server/routesUploadsAndAuthExtra.ts`, `src/portals/CustomerWebsiteApp.tsx`, `src/portals/MerchantPortalApp.tsx`, `src/portals/AdminPortalApp.tsx`, `src/portals/SystemAdminApp.tsx`, `apps/mawasil-customer/src/screens/AuthGate.tsx`, `apps/mawasil-customer/src/api/client.ts`, `apps/mawasil-driver/src/screens/AuthGate.tsx`, `apps/mawasil-driver/src/api/client.ts`, `apps/mawasil-desktop/renderer/src/App.tsx`, `apps/mawasil-desktop/renderer/src/components/AuthPanel.tsx`, `tests/e2e_ecosystem.test.ts`, `src/server/loginResilience.test.ts`.
- **النتائج المؤكدة:**
  - `src/server/loginResilience.test.ts`: **PASS** (15 محاولة خاطئة متتالية على حساب A لا تعطل حساب B (`200`)، المحاولة الصحيحة بعد الأخطاء تنجح فوراً (`200`) وتصفّر السلسلة، الهاش التالف يُرجع `401` دون انهيار، كلمة مرور خاطئة على بوابة خاطئة تُرجع `401` قبل فحص البوابة، وجميع الأدوار الخمسة في بوابات خاطئة تُرجع `403` موحّدة `PORTAL_ROLE_MISMATCH` دون ذكر نوع الحساب).
  - `src/server/securityAudit.test.ts`: **PASS**.
  - `tests/e2e_ecosystem.test.ts`: **PASS** (مع التحقق من الرسائل الموحدة للدخول والبصمة).
  - اختبار المتصفح الحي على `/admin` (إدخال كلمة مرور خاطئة): عرض الرسالة العامة وأُعيد تفعيل زر الدخول فوراً دون أخطاء JavaScript.

