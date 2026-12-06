# Ons Mobile

تطبيق Flutter مشترك لـAndroid وiOS، متصل بخادم مشروع أنس عبر API.

## التشغيل المحلي

1. شغّل خادم أنس على منفذ `4173`.
2. من مجلد تطبيق الهاتف شغّل أحد الأوامر التالية:

```powershell
C:\src\flutter\bin\flutter.bat run -d windows --dart-define=API_BASE_URL=http://127.0.0.1:4173
C:\src\flutter\bin\flutter.bat run -d android --dart-define=API_BASE_URL=http://10.0.2.2:4173
```

لجهاز Android فعلي، استخدم عنوان الخادم في الشبكة المحلية مثل `http://192.168.1.10:4173`.

للنشر الإنتاجي:

```powershell
C:\src\flutter\bin\flutter.bat build apk --dart-define=API_BASE_URL=https://alaq.site
C:\src\flutter\bin\flutter.bat build appbundle --dart-define=API_BASE_URL=https://alaq.site
```

بناء iOS يحتاج macOS وXcode وحساب مطور Apple:

```bash
flutter build ios --dart-define=API_BASE_URL=https://alaq.site
```
