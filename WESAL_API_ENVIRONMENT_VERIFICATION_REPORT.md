# WESAL_API_ENVIRONMENT_VERIFICATION_REPORT

- **Status:** `VERIFIED`

## 1. الخطأ الأصلي
- تحذير سابق من استخدام رابط معاينة مؤقت `https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app` بدلاً من عنوان API الإنتاجي الفعلي.

## 2. السبب الجذري
- وجود مجلدات بناء قديمة محلياً (`apps/*/dist-web` و`apps/*/dist-native` المستبعدة في `.gitignore`) لا تزال تحتوي على رابط المعاينة المؤقت المنتهي الصلاحية.

## 3. الملفات المتأثرة
- تم حذف المجلدات القديمة: `apps/mawasil-customer/dist-web`, `apps/mawasil-customer/dist-native`, `apps/mawasil-driver/dist-web`, `apps/mawasil-driver/dist-native`.
- التحقق من الملفات المصدرية والإعدادات:
  - `apps/mawasil-customer/src/api/client.ts`
  - `apps/mawasil-customer/app.json`
  - `apps/mawasil-customer/eas.json`
  - `apps/mawasil-driver/src/api/client.ts`
  - `apps/mawasil-driver/app.json`
  - `apps/mawasil-driver/eas.json`
  - `apps/mawasil-desktop/src/main.ts`
  - `apps/mawasil-desktop/renderer/src/App.tsx`
  - `.github/workflows/mawasil-release.yml`

## 4. التعديل الفعلي
- التأكد من خلو جميع الملفات المصدرية والإعدادات من أي رابط `ais-pre-` أو `ais-dev-` مؤقت.
- تثبيت التحقق التلقائي من روابط API وWebSocket (`https://` يتحول تلقائياً إلى `wss://`) داخل `scripts/ci-preflight-verify.mjs`.
- الاحتفاظ بحارس `OLD_PREVIEW_PATTERN` داخل `apps/mawasil-desktop/src/main.ts` لاستبدال أي رابط قديم محفوظ لدى مستخدم سطح المكتب تلقائياً.

## 5. الاختبار المنفذ
- فحص HTTP فعلي على `GET /api/health` لكل من:
  - `http://localhost:3000/api/health`
  - `https://mawasil-ultimate-enterprise-ecosystem.ai.studio/api/health`
  - `https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app/api/health`
- فحص الحزم المصدَّرة الجديدة (`apps/mawasil-customer/dist-ci` و`apps/mawasil-driver/dist-ci`) بحثاً عن `ais-pre-`.

## 6. نتيجة الاختبار
| الرابط | حالة HTTP | نوع المحتوى | قاعدة البيانات | الحكم |
|---|---|---|---|---|
| `http://localhost:3000/api/health` | `200` | `application/json` | `connected` | `VERIFIED` |
| `https://mawasil-ultimate-enterprise-ecosystem.ai.studio/api/health` | `200` | `application/json` | `connected` | `VERIFIED` |
| `https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app/api/health` | `404` | `text/html` | غير متاح | منتهي الصلاحية ومُزال |

## 7. دليل النجاح
- الاستجابة الحقيقية من الإنتاج: `{"status":"ok","service":"wesal-central-api","brand":"وِصَال | WESAL","database":"connected"}`.
- `NO_AIS_PRE_OK` في كلتا حزمتَي Android المصدَّرتَين حديثاً.
- لا توجد أي أسرار أو مفاتيح خاصة داخل تطبيق العميل أو المندوب أو سطح المكتب.

## 8. الأخطاء المتبقية
- لا توجد. (ملاحظة: يتيح CI تجاوز العنوان بأمان عبر `secrets.WESAL_API_URL` إذا تغيّر النطاق الإنتاجي مستقبلاً).
