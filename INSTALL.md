# تعليمات التثبيت والتشغيل — MAWASIL GOLD v2.1.0

## 1. الخادم المركزي وموقع العملاء العام (`MAWASIL-Web-Production.tar.gz`)
يتطلب بيئة `Node.js >= 20` أو `Bun >= 1.3` وقاعدة بيانات `PostgreSQL` مهيأة.

```bash
tar -xzf MAWASIL-Web-Production.tar.gz
cd MAWASIL-Web-Production
bun install --frozen-lockfile
npx drizzle-kit push --config=src/db/drizzle.config.ts
npm run start
```
المتغيرات المطلوبة: `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `APP_URL`, `AUTH_SECRET`.

## 2. تطبيق الجوال الموحد لنظام Android (`MAWASIL-Mobile.apk`) و Apple iOS (`MAWASIL-Mobile-iOS.ipa`)
- المعرّف الرسمي: `com.mawasil.app` (يجمع **العميل + المندوب** في تطبيق واحد).
- متصل مسبقاً وتلقائياً بالخادم المركزي المعتمد دون الحاجة لإدخال عنوان الخادم.
- يدعم حفظ تسجيل الدخول لمدة 30 يوماً، والقفل الحيوي بالبصمة (Android Fingerprint) أو Face ID / Touch ID (iPhone / iPad)، واستعادة كلمة المرور الفورية بالبصمة.
- للأندرويد: ثبّت ملف `MAWASIL-Mobile.apk` وامنح صلاحيات الموقع والكاميرا.
- لنظام Apple iOS (الآيفون والآيباد): ثبّت ملف `MAWASIL-Mobile-iOS.ipa` عبر AltStore أو Sideloadly أو Apple Configurator / MDM، كما يمكنك إضافة المتجر عبر Safari إلى الشاشة الرئيسية مباشرة.

## 3. برنامج إدارة الشركة لنظام Windows (`MAWASIL-Desktop-Setup.exe`)
- المعرّف الرسمي: `com.mawasil.desktop`، متوافق مع Windows 10 وWindows 11 (`x64`).
- مخصص حصرياً لـ: **التجار وطاقم المطبخ (KDS)**، **مديري العمليات**، و**مدير النظام العام (`SUPER_ADMIN`)**.
- شغّل المثبّت `MAWASIL-Desktop-Setup.exe`؛ يتصل البرنامج تلقائياً بالخادم المركزي، ويدعم التفعيل الأولي لحساب المدير العام، تسجيل التجار الجدد، البث اللحظي عبر WebSocket، التصدير إلى CSV، والطباعة المباشرة.
