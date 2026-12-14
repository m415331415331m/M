# تعليمات التثبيت والتشغيل — MAWASIL GOLD

## 1. الخادم المركزي وموقع وبوابات الويب (`MAWASIL-Web-Production.tar.gz`)
يتطلب بيئة `Node.js >= 20` وقاعدة بيانات `PostgreSQL` مهيأة.

```bash
tar -xzf MAWASIL-Web-Production.tar.gz
cd MAWASIL-Web-Production
npm install --omit=dev --legacy-peer-deps
npx drizzle-kit push --config=src/db/drizzle.config.ts
npm run start
```
المتغيرات المطلوبة: `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `APP_URL`.

## 2. تطبيق العميل (`MAWASIL-Customer.apk`)
- مخصص لنظام Android (`com.mawasil.customer`).
- متجه افتراضياً إلى الخادم المركزي المعتمد، مع دعم تعديل عنوان الخادم من شاشة "حسابي".
- افتح ملف `MAWASIL-Customer.apk` على الهاتف وامنح صلاحية التثبيت والموقع الجغرافي عند الطلب.

## 3. تطبيق المندوب (`MAWASIL-Driver.apk`)
- مخصص لنظام Android (`com.mawasil.driver`).
- يدعم التتبع بالخلفية، طابور GPS عند انقطاع الشبكة، وإثبات التسليم بالكاميرا ورمز OTP.
- افتح ملف `MAWASIL-Driver.apk` على الهاتف وامنح صلاحيات الموقع (السماح دائماً) والكاميرا.

## 4. برنامج سطح المكتب لنظام Windows (`MAWASIL-Desktop-Setup.exe`)
- متوافق مع Windows 10 وWindows 11 (`x64`).
- شغّل المثبّت `MAWASIL-Desktop-Setup.exe` واتبع معالج التثبيت لإنشاء اختصار سطح المكتب وقائمة ابدأ.
- يدعم الاتصال المباشر بالخادم المركزي وإدارة الطلبات والعمليات والتقارير والنسخ الاحتياطي.
