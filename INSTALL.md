# دليل تثبيت وتشغيل منظومة MAWASIL GOLD

تم فصل تطبيق الجوال إلى **تطبيقين مستقلين** بالكامل لكل من **Android** و **Apple iOS** إلى جانب برنامج سطح المكتب لنظام **Windows**:

## 1. تطبيق العميل (`MAWASIL Customer`)
- المعرّف الرسمي: `com.mawasil.customer`
- ملف Android: `MAWASIL-Customer.apk` (تنزيل مباشر من صفحة `/downloads`)
- ملف Apple iOS: `MAWASIL-Customer-iOS.ipa` (عبر AltStore أو Sideloadly أو Apple MDM)
- يدعم: تسجيل دخول / إنشاء حساب عميل، تصفح المطاعم والسوبر ماركت والصيدليات، السلة والدفع، تتبع الطلبات، المفضلة، المحفظة، والبصمة (Fingerprint / Face ID) وحفظ الجلسة لمدة 30 يوماً.

## 2. تطبيق المندوب (`MAWASIL Driver`)
- المعرّف الرسمي: `com.mawasil.driver`
- ملف Android: `MAWASIL-Driver.apk` (تنزيل مباشر من صفحة `/downloads`)
- ملف Apple iOS: `MAWASIL-Driver-iOS.ipa` (عبر AltStore أو Sideloadly أو Apple MDM)
- يدعم: تسجيل دخول / تسجيل مندوب جديد مع رفع وثائق الهوية ورخصة القيادة والاستمارة، رادار العروض، تتبع GPS في الخلفية، تسليم الطلب بـ OTP وصورة إثبات، الأرباح، والبصمة.

## 3. برنامج سطح المكتب لإدارة الشركة (`MAWASIL-Desktop-Setup.exe`)
- المعرّف الرسمي: `com.mawasil.desktop`
- يخدم أدوار التاجر (`MERCHANT`) وشاشة المطبخ (KDS) وإدارة العمليات (`ADMIN`) وإدارة النظام السيادية (`SUPER_ADMIN`).

## 4. تنبيه أمان الحسابات (فصل البوابات)
- حساب العميل يعمل في تطبيق العميل (`MAWASIL Customer`) وموقع الويب فقط.
- حساب المندوب يعمل في تطبيق المندوب (`MAWASIL Driver`) فقط.
- حسابات التاجر وإدارة العمليات وإدارة النظام تعمل في برنامج `MAWASIL Desktop` فقط.
