تطبيق أنس للأندرويد

هذه نسخة WebView تعرض https://alaq.site/ ولا تحتوي خادم الموقع أو قاعدة البيانات.
يجب أن يكون الموقع المنشور متاحًا ومحدّثًا حتى يعمل تسجيل الدخول والحجز.
لا تدعم النسخة التجريبية بالضرورة كل خصائص المتصفح، بما فيها إشعارات الويب وتسجيل الدخول الخارجي وتنزيل CSV.

لبناء نسخة تجريبية: استخدم JDK وAndroid SDK وGradle 8.14.3، مع Android Gradle Plugin 8.13.0 وAndroid SDK Platform 36.
على Windows انسخ مجلد android إلى مسار لا يحتوي أحرفًا غير ASCII، واضبط ANDROID_HOME لمسار SDK، ثم شغّل:
gradle --no-daemon assembleDebug
النتيجة في app\build\outputs\apk\debug\app-debug.apk.

نسخة debug موقّعة بمفتاح التطوير المحلي؛ ليست إصدارًا للنشر في متجر التطبيقات.
