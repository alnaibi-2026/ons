# تطبيق أنس للهواتف

تطبيق Flutter أصلي لـAndroid وiOS يتصل بخادم أنس عبر API نفسها التي يستخدمها الموقع. يخدم ثلاث فئات بحساب واحد:

- **العميل:** استعراض القاعات والخدمات، طلب الحجز، الدفع (ثواني أو تجريبي)، الإلغاء، الاعتراض، التقييم.
- **صاحب القاعة:** قبول الطلبات ورفضها، مراجعة إيصالات التحويل، قرار التأمين بعد المناسبة، إغلاق الأيام، المستحقات.
- **مقدم الخدمة:** قبول الطلبات ورفضها، إضافة الخدمات وتعديلها، أيام عدم العمل، المستحقات.

صاحب الحساب متعدد الأدوار ينتقل بين المساحات من «حسابي». تعديل بيانات القاعة وصورها وطلبات الانضمام كمالك أو مقدم خدمة تبقى من الموقع في هذا الإصدار. إدارة المنصة من لوحة الإدارة في الموقع فقط.

## البنية

| الملف | المحتوى |
|---|---|
| `lib/api.dart` | الاتصال بالخادم: يحفظ ملفي تعريف الجلسة (`riwaq_session` و`riwaq_csrf`) ويرسل `X-CSRF-Token` مع كل طلب يغيّر البيانات |
| `lib/app_state.dart` | المستخدم وبيانات `/api/bootstrap`، وتبديل الدور، وفحص `/api/changes` كل 20 ثانية والتطبيق مفتوح، والتحقق من دفع ثواني عند العودة للتطبيق |
| `lib/customer_screens.dart` | شاشات العميل |
| `lib/business_screens.dart` | شاشات صاحب القاعة ومقدم الخدمة |
| `lib/booking_actions.dart` | الدفع والإلغاء والاعتراض والتقييم |
| `lib/account_screen.dart` | الإشعارات والحساب وحذف الحساب |

**الدفع عبر ثواني:** تُفتح صفحة الدفع داخل التطبيق. بعد الدفع يغلقها العميل، فيتحقق التطبيق تلقائيًا (`thawani-verify`) ويحدّث الحجز.

## التشغيل والاختبار

يتطلب Flutter 3.50 أو أحدث. نظام Windows هنا بالعربية، فيلزم أن تبقى أرقام Gradle إنجليزية؛ لذلك يحتوي `android/gradle.properties` على `-Duser.language=en`.

```powershell
flutter test                       # اختبارات الوحدة والواجهة
flutter run --dart-define=API_BASE_URL=http://localhost:4173   # مع adb reverse tcp:4173 tcp:4173
```

اختبار شامل على خادم تجريبي محلي (لا تشغّله على الموقع الحي):

```powershell
flutter test test/live_server_test.dart --dart-define=ONS_TEST_SERVER=http://localhost:4173 --dart-define=ONS_TEST_OWNER_PASSWORD=<كلمة مرور المالك التجريبي من سجل الخادم>
```

## إصدار Google Play

1. مفتاح التوقيع (upload key) أُنشئ في `C:\Users\GR\ons-signing\` مع ملف `key.properties` وتعليمات. انسخ هذا المجلد إلى مكان آمن؛ فقدانه يؤخر التحديثات حتى تستبدله Google.
2. انسخ `key.properties` من ذلك المجلد إلى `android/key.properties` (مستبعد من git) على أي جهاز يبني التطبيق.
3. ارفع رقم الإصدار في `pubspec.yaml` مع كل تحديث (`1.0.0+1` ثم `1.0.1+2`...)، ثم:

   ```powershell
   flutter build appbundle --release
   ```

   الملف: `build/app/outputs/bundle/release/app-release.aab`.

بدون `key.properties` يوقَّع الإصدار بمفتاح التطوير ولا يقبله Google Play.

## iOS

البناء يحتاج macOS، فيتم على أجهزة Mac لدى GitHub عبر `.github/workflows/ios.yml`:
من GitHub افتح Actions ثم «iOS build» ثم Run workflow، واكتب رقم بناء أكبر من السابق.

- بدون أسرار التوقيع: يتأكد فقط أن التطبيق يُبنى.
- مع الأسرار المكتوبة أعلى الملف (شهادة Apple Distribution، وملف Provisioning لـ `site.alaq.ons`، ومفتاح App Store Connect API): يوقّع ويرفع إلى TestFlight.

## الأيقونة

الصورة في `assets/icon/`. بعد تغييرها: `dart run flutter_launcher_icons`.

## السياسات والشروط

تُكتب في لوحة الإدارة («المستندات القانونية») ويقرأها التطبيق من `/api/legal-documents`، فيظهر أي تعديل فورًا دون تحديث التطبيق. لكل مستند صفحة عامة على الموقع، مثل `https://ons-booking.com/legal/privacy-policy`، وهي الرابط المطلوب في Google Play وApp Store.
