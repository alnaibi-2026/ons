// Drives the real app screens against a local Ons test server, as a person would on a phone.
// Skipped unless ONS_E2E_SERVER is given, for example:
//   flutter test test/e2e_app_test.dart --dart-define=ONS_E2E_SERVER=http://127.0.0.1:4310 \
//     --dart-define=ONS_E2E_CUSTOMER=<password> --dart-define=ONS_E2E_OWNER=<password> \
//     --dart-define=ONS_E2E_PROVIDER=<password> --dart-define=ONS_E2E_ADMIN=<password>
// The passwords are the one-time demo passwords the test server prints when it starts.
// Never point it at the live site: it creates accounts, bookings and applications.
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ons_mobile/api.dart';
import 'package:ons_mobile/app_state.dart';
import 'package:ons_mobile/main.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher_platform_interface/link.dart';
import 'package:url_launcher_platform_interface/url_launcher_platform_interface.dart';

const server = String.fromEnvironment('ONS_E2E_SERVER');
const passwords = {
  'customer': String.fromEnvironment('ONS_E2E_CUSTOMER'),
  'owner': String.fromEnvironment('ONS_E2E_OWNER'),
  'provider': String.fromEnvironment('ONS_E2E_PROVIDER'),
  'admin': String.fromEnvironment('ONS_E2E_ADMIN'),
};
const emails = {
  'customer': 'demo.customer@riwaq.local',
  'owner': 'demo.owner@riwaq.local',
  'provider': 'demo.provider@riwaq.local',
  'admin': 'admin@riwaq.local',
};

/// Records every link the app tries to open instead of opening it.
class RecordingLauncher extends UrlLauncherPlatform {
  final List<(String, PreferredLaunchMode)> opened = [];

  @override
  LinkDelegate? get linkDelegate => null;

  @override
  Future<bool> canLaunch(String url) async => true;

  @override
  Future<bool> launchUrl(String url, LaunchOptions options) async {
    opened.add((url, options.mode));
    return true;
  }

  @override
  Future<bool> launch(String url,
          {required bool useSafariVC,
          required bool useWebView,
          required bool enableJavaScript,
          required bool enableDomStorage,
          required bool universalLinksOnly,
          required Map<String, String> headers,
          String? webOnlyWindowName}) async =>
      launchUrl(url, const LaunchOptions());
}

/// One running app with a fresh session.
class Run {
  Run(this.tester);

  final WidgetTester tester;
  late final AppState state;
  final messages = <(String, bool)>[];
  final launcher = RecordingLauncher();

  Future<void> close() async {
    state.dispose();
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 35));
  }

  Future<void> open() async {
    HttpOverrides.global = null;
    UrlLauncherPlatform.instance = launcher;
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.625;
    addTearDown(tester.view.reset);
    state = AppState(OnsApi(baseUrl: server));
    await tester.pumpWidget(OnsApp(state: state, introDuration: Duration.zero));
    final shown = state.onMessage;
    state.onMessage = (message, {bool error = false}) {
      messages.add((message, error));
      shown?.call(message, error: error);
    };
    await tester.runAsync(state.start);
    await settle();
  }

  /// Lets real network calls finish and the screen catch up, without waiting on endless spinners.
  Future<void> settle({int rounds = 40}) async {
    for (var round = 0; round < rounds; round++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 60)));
      await tester.pump(const Duration(milliseconds: 120));
      final spinning = find.byType(CircularProgressIndicator).evaluate().isNotEmpty;
      if (!spinning && !state.loading && round > 5) break;
    }
    await tester.pump(const Duration(milliseconds: 400));
  }

  /// The texts of the messages now showing at the bottom of the screen.
  List<String> get snackTexts => tester
      .widgetList<RichText>(find.descendant(of: find.byType(SnackBar), matching: find.byType(RichText)))
      .map((text) => text.text.toPlainText())
      .toList();

  /// Waits up to ten seconds for the latest message (sent through the app or shown at the bottom) to match [matcher].
  Future<void> expectMessage(Object matcher, {String? reason}) async {
    final want = wrapMatcher(matcher);
    bool seen() => (messages.isNotEmpty && want.matches(messages.last.$1, {})) || snackTexts.any((text) => want.matches(text, {}));
    for (var i = 0; i < 60 && !seen(); i++) {
      await settle(rounds: 3);
    }
    expect(seen(), isTrue, reason: reason ?? 'got ${messages.isEmpty ? '' : messages.last.$1} / $snackTexts');
  }

  String get lastMessage => messages.isEmpty ? '' : messages.last.$1;
  bool get lastWasError => messages.isNotEmpty && messages.last.$2;

  /// Scrolls the page (up first, then down) until [target] is built and on screen.
  Future<void> reveal(Finder target, {String what = ''}) async {
    final scrollable = find.byType(Scrollable).hitTestable();
    if (target.evaluate().isEmpty && scrollable.evaluate().isNotEmpty) {
      for (final step in [-300.0, 300.0]) {
        for (var i = 0; i < 40 && target.evaluate().isEmpty; i++) {
          await tester.drag(scrollable.first, Offset(0, -step), warnIfMissed: false);
          await tester.pump(const Duration(milliseconds: 150));
        }
      }
    }
    if (target.evaluate().isEmpty) fail('لم أجد «$what»');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.ensureVisible(target.last);
    await tester.pump(const Duration(milliseconds: 400));
  }

  Future<void> tap(Finder finder) async {
    await reveal(finder, what: finder.toString());
    await tester.tap(finder.last);
    await settle();
  }

  /// Checks that [message] is shown somewhere on the page, scrolling to it.
  Future<void> shows(String message) async {
    await reveal(find.text(message), what: message);
    expect(find.text(message), findsWidgets);
  }

  Future<void> tapText(String label) => tap(find.text(label));

  Future<void> type(Finder field, String value) async {
    await reveal(field, what: field.toString());
    await tester.enterText(field.last, value);
    await tester.pump();
  }

  Finder field(String label) => find.ancestor(of: find.text(label), matching: find.byType(TextField)).first;

  Future<void> login(String role) async {
    await type(field('البريد الإلكتروني'), emails[role]!);
    await type(field('كلمة المرور'), passwords[role]!);
    await tapText('دخول');
    await settle(rounds: 80);
    expect(state.user, isNotNull, reason: 'تسجيل دخول $role');
  }

  /// Opens a page from the side menu.
  Future<void> goTo(String label) async {
    while (find.byType(BackButton).evaluate().isNotEmpty) {
      await back();
    }
    await openMenu();
    final item = find.descendant(
        of: find.byType(Drawer), matching: find.byWidgetPredicate((widget) => widget is RichText && widget.text.toPlainText() == label));
    await tester.ensureVisible(item.first);
    await tester.pump();
    await tester.tap(item.first);
    await settle(rounds: 60);
  }

  Future<void> back() async {
    await tester.tap(find.byType(BackButton).last);
    await settle();
  }

  /// Chooses [option] (or the first choice when null) in the drop-down labelled [label].
  Future<void> pick(String label, String? option) async {
    final field = find.text('$label *');
    await reveal(field, what: label);
    await tester.tap(field.last);
    await settle(rounds: 5);
    if (option != null) {
      await tester.tap(find.text(option).last);
    } else {
      final items = find.byWidgetPredicate((widget) => widget is DropdownMenuItem);
      await tester.tap(items.at(items.evaluate().length ~/ 2 >= 1 ? items.evaluate().length ~/ 2 : 0), warnIfMissed: false);
    }
    await settle(rounds: 5);
  }

  /// Answers «لا» to every policy question on the page, scrolling through it.
  Future<void> answerPolicies() async {
    final scrollable = find.byType(Scrollable).hitTestable().first;
    for (var i = 0; i < 40; i++) {
      await tester.drag(scrollable, const Offset(0, 300), warnIfMissed: false);
      await tester.pump(const Duration(milliseconds: 100));
    }
    for (var round = 0; round < 40; round++) {
      final open = find.byWidgetPredicate((widget) => widget is SegmentedButton<bool> && widget.selected.isEmpty);
      final visible = open.hitTestable();
      if (visible.evaluate().isNotEmpty) {
        await tester.tap(find.descendant(of: visible.first, matching: find.text('لا')));
        await tester.pump(const Duration(milliseconds: 200));
        continue;
      }
      await tester.drag(scrollable, const Offset(0, -300), warnIfMissed: false);
      await tester.pump(const Duration(milliseconds: 150));
    }
  }

  Future<void> openMenu() async {
    await tester.tap(find.byIcon(Icons.menu).first);
    await settle();
  }

  /// Opens every page in the side menu and scrolls it to the end, so every part of it is built.
  Future<List<String>> visitEveryPage() async {
    await openMenu();
    final tiles = find.descendant(of: find.byType(Drawer), matching: find.byType(ListTile));
    final labels = [
      for (var i = 0; i < tiles.evaluate().length; i++)
        tester
            .widgetList<RichText>(find.descendant(of: tiles.at(i), matching: find.byType(RichText)))
            .map((text) => text.text.toPlainText())
            .firstWhere((label) => RegExp('[\u0600-\u06FF]').hasMatch(label), orElse: () => ''),
    ]
        .where((label) => label.isNotEmpty && !label.contains('تسجيل') && label != 'عُمان' && !label.contains('عمان'))
        .toList();
    Navigator.of(tester.element(find.byType(Drawer))).pop();
    await settle();
    for (final label in labels) {
      await openMenu();
      final item = find.descendant(
          of: find.byType(Drawer),
          matching: find.byWidgetPredicate((widget) => widget is RichText && widget.text.toPlainText() == label));
      if (item.evaluate().isEmpty) fail('لم أجد «$label» في القائمة');
      await tester.ensureVisible(item.first);
      await tester.pump();
      debugPrint('page: $label');
      await tester.tap(item.first);
      await settle(rounds: 60);
      await scrollToEnd();
    }
    return labels;
  }

  Future<void> scrollToEnd() async {
    final scrollables = find.byType(Scrollable).hitTestable();
    if (scrollables.evaluate().isEmpty) return;
    for (var i = 0; i < 12; i++) {
      await tester.drag(scrollables.first, const Offset(0, -700), warnIfMissed: false);
      await tester.pump(const Duration(milliseconds: 200));
    }
    await settle(rounds: 5);
    for (var i = 0; i < 12; i++) {
      await tester.drag(scrollables.first, const Offset(0, 700), warnIfMissed: false);
      await tester.pump(const Duration(milliseconds: 100));
    }
    await settle(rounds: 5);
  }
}

void main() {
  setUpAll(() async {
    await initializeDateFormatting('ar');
    await initializeDateFormatting('en');
  });
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });

  final skip = server.isEmpty ? 'set ONS_E2E_SERVER to a local test server' : null;

  testWidgets('sign-in refuses wrong details and accepts correct ones', (tester) async {
    final run = Run(tester);
    await run.open();
    await run.tapText('دخول');
    expect(find.text('أدخل بريدًا صحيحًا'), findsOneWidget);
    expect(find.text('أدخل كلمة المرور'), findsOneWidget);
    await run.type(run.field('البريد الإلكتروني'), 'not-an-email');
    await run.type(run.field('كلمة المرور'), 'x');
    await run.tapText('دخول');
    expect(find.text('أدخل بريدًا صحيحًا'), findsOneWidget);
    await run.type(run.field('البريد الإلكتروني'), emails['customer']!);
    await run.type(run.field('كلمة المرور'), 'Wrong-password-1');
    await run.tapText('دخول');
    expect(run.state.user, isNull);
    expect(find.textContaining('غير صحيح'), findsWidgets, reason: 'رسالة كلمة المرور الخاطئة');
    await run.type(run.field('كلمة المرور'), passwords['customer']!);
    await run.tapText('دخول');
    await run.settle(rounds: 80);
    expect(run.state.user?['email'], emails['customer']);
    await run.close();
  }, skip: skip != null);

  testWidgets('admin: the app says the admin signs in from the admin panel', (tester) async {
    final run = Run(tester);
    await run.open();
    await run.type(run.field('البريد الإلكتروني'), emails['admin']!);
    await run.type(run.field('كلمة المرور'), passwords['admin']!);
    await run.tapText('دخول');
    expect(run.state.user, isNull);
    expect(find.text('حساب المدير يسجّل الدخول من لوحة الإدارة فقط.'), findsOneWidget);
    await run.close();
  }, skip: skip != null);

  for (final role in ['customer', 'owner', 'provider']) {
    testWidgets('$role: every page opens and scrolls without errors', (tester) async {
      final run = Run(tester);
      await run.open();
      await run.login(role);
      final pages = await run.visitEveryPage();
      debugPrint('$role pages: ${pages.join(' | ')}');
      expect(pages, isNotEmpty);
      expect(run.launcher.opened, isEmpty, reason: 'روابط فُتحت خارج التطبيق');
      await run.close();
    }, skip: skip != null);
  }

  testWidgets('guest: browses every page', (tester) async {
    final run = Run(tester);
    await run.open();
    await run.tapText('الدخول كضيف');
    await run.settle(rounds: 80);
    expect(run.state.isGuest, isTrue);
    final pages = await run.visitEveryPage();
    debugPrint('guest pages: ${pages.join(' | ')}');
    expect(run.launcher.opened, isEmpty);
    await run.close();
  }, skip: skip != null);

  testWidgets('customer: forms refuse wrong data and accept correct data', (tester) async {
    final run = Run(tester);
    await run.open();
    final state = run.state;

    // ---- Sign-up: wrong details, then right ----
    await run.tapText('ليس لديك حساب؟ أنشئ حسابًا');
    await run.tapText('إرسال رمز التحقق');
    await run.shows('اكتب اسمك الكامل');
    await run.shows('أدخل بريدًا صحيحًا');
    await run.type(run.field('الاسم الكامل *'), 'عميل جديد');
    await run.type(run.field('البريد الإلكتروني *'), 'new.${DateTime.now().millisecondsSinceEpoch}@example.test');
    await run.type(run.field('كلمة المرور *'), 'short');
    await run.tapText('إرسال رمز التحقق');
    await run.reveal(find.textContaining('أحرف على الأقل'), what: 'طول كلمة المرور');
    await run.type(run.field('كلمة المرور *'), 'Correct-horse-42!');
    await run.tapText('إرسال رمز التحقق');
    final code = RegExp(r'رمز التجربة: (\d{6})').firstMatch(
        tester.widgetList<RichText>(find.byType(RichText)).map((text) => text.text.toPlainText()).join('\n'))?.group(1);
    expect(code, isNotNull, reason: 'رمز التحقق التجريبي');
    await run.type(run.field('رمز التحقق'), '12');
    await run.tapText('إنشاء الحساب');
    await run.shows('الرمز 6 أرقام');
    await run.type(run.field('رمز التحقق'), code == '000000' ? '111111' : '000000');
    await run.tapText('إنشاء الحساب');
    expect(state.user, isNull, reason: 'رمز خاطئ');
    final shownError = tester.widgetList<RichText>(find.byType(RichText)).map((text) => text.text.toPlainText()).where((text) => text.contains('غير') || text.contains('انته') || text.contains('خاطئ')).join(' | ');
    debugPrint('wrong code → $shownError');
    expect(shownError, isNotEmpty, reason: 'رسالة الرمز الخاطئ');
    await run.type(run.field('رمز التحقق'), code!);
    await run.tapText('إنشاء الحساب');
    await run.settle(rounds: 80);
    expect(state.user?['role'], 'customer', reason: 'إنشاء الحساب');

    // ---- Settings: name, password, contact ----
    await run.goTo('الإعدادات');
    await run.tapText('المعلومات الشخصية');
    await run.type(find.byType(TextFormField).last, '');
    await run.tapText('حفظ');
    expect(find.text('هذا الحقل مطلوب'), findsOneWidget, reason: 'الاسم الفارغ');
    await run.type(find.byType(TextFormField).last, 'س');
    await run.tapText('حفظ');
    expect(find.text('اكتب 2 أحرف على الأقل'), findsOneWidget, reason: 'الاسم القصير');
    await run.type(find.byType(TextFormField).last, 'عميل الاختبار');
    await run.tapText('حفظ');
    await run.expectMessage('حُفظ الاسم.');
    expect(state.user?['name'], 'عميل الاختبار');

    await run.tapText('تغيير كلمة المرور');
    final passwordFields = find.byType(TextFormField);
    await run.type(passwordFields.at(0), 'wrong-one');
    await run.type(passwordFields.at(1), 'abc');
    await run.tapText('حفظ');
    expect(find.textContaining('أحرف على الأقل'), findsOneWidget, reason: 'كلمة مرور جديدة قصيرة');
    await run.type(passwordFields.at(1), 'Another-strong-99');
    await run.tapText('حفظ');
    expect(run.lastWasError, isTrue, reason: 'كلمة المرور الحالية خاطئة: ${run.lastMessage}');
    debugPrint('wrong current password → ${run.lastMessage}');

    await run.goTo('الإعدادات');
    await run.tapText('التواصل معنا');
    await run.type(find.byType(TextFormField).last, 'قصيرة');
    await run.tapText('إرسال');
    expect(find.text('اكتب 10 أحرف على الأقل'), findsOneWidget);
    await run.type(find.byType(TextFormField).last, 'أريد الاستفسار عن طريقة حجز قاعة كبيرة.');
    await run.tapText('إرسال');
    await run.expectMessage('أُرسلت رسالتك إلى الإدارة.');

    // ---- Content pages inside the app ----
    for (final row in ['الأسئلة الشائعة', 'المدونة', 'كل السياسات والشروط', 'عرض الإشعارات']) {
      await run.goTo('الإعدادات');
      await run.tapText(row);
      expect(find.byType(BackButton), findsWidgets, reason: 'صفحة $row');
      await run.scrollToEnd();
      await run.back();
    }

    // ---- Provider application: wrong, then right ----
    await run.goTo('الإعدادات');
    await run.tapText('تقديم طلب مقدم خدمة');
    await run.tap(find.byKey(const ValueKey('apply-submit')));
    await run.expectMessage('راجع الحقول المطلوبة المظللة بالأحمر.');
    await run.shows('هذا الحقل مطلوب');
    await run.pick('نوع الخدمة', null);
    await run.type(find.byKey(const ValueKey('apply-provider_full_name')), 'سالم علي');
    await run.type(find.byKey(const ValueKey('apply-provider_phone')), '9123');
    await run.pick('اختر البنك', 'بنك مسقط');
    await run.type(find.byKey(const ValueKey('apply-provider_bank_account_number')), '0123456789');
    await run.type(find.byKey(const ValueKey('apply-provider_bank_alias')), 'سالم');
    await run.type(find.byKey(const ValueKey('apply-provider_bank_iban')), 'XX12');
    await run.type(find.byKey(const ValueKey('apply-provider_account_holder_english')), 'Salem Ali');
    await run.pick('تمتلك سجلًا تجاريًا؟', 'لا');
    await run.tap(find.byKey(const ValueKey('apply-submit')));
    await run.shows('اكتب الاسم الثلاثي.');
    await run.shows('أدخل 8 أرقام.');
    await run.shows('رقم الآيبان غير صالح.');
    await run.type(find.byKey(const ValueKey('apply-provider_full_name')), 'سالم بن علي الهنائي');
    await run.type(find.byKey(const ValueKey('apply-provider_phone')), '91234567');
    await run.type(find.byKey(const ValueKey('apply-provider_bank_iban')), '');
    await run.tap(find.byKey(const ValueKey('apply-submit')));
    await run.expectMessage(contains('أُرسل طلب مقدم الخدمة'), reason: run.lastMessage);
    await run.shows('طلب مقدم الخدمة قيد مراجعة الإدارة.');

    // ---- Owner application on the real server ----
    await run.tapText('تقديم طلب صاحب قاعة');
    await run.pick('نوع المالك', 'فرد');
    for (final (key, value) in [
      ('owner_full_name', 'سالم بن علي الهنائي'), ('owner_phone', '91234567'), ('bank_account_number', '0123456789'),
      ('bank_alias', 'سالم'), ('account_holder_english', 'Salem Ali'), ('venue_name_ar', 'قاعة الاختبار'),
      ('venue_name_en', 'Test Hall'), ('property_email', 'bad-email'), ('license_number', 'L-77'), ('contact_phone_1', '91234567'),
      ('venue_area', '0'), ('rooms', '2'), ('bathrooms', '3'), ('amenities', 'مواقف ومطبخ'),
    ]) {
      await run.type(find.byKey(ValueKey('apply-$key')), value);
    }
    await run.pick('اختر البنك', 'بنك مسقط');
    await run.pick('نوع العقار', 'استراحة');
    await run.tap(find.byKey(const ValueKey('apply-submit')));
    await run.shows('البريد الإلكتروني غير صالح.');
    await run.shows('أدخل رقمًا صحيحًا.');
    await run.type(find.byKey(const ValueKey('apply-property_email')), 'hall@example.com');
    await run.type(find.byKey(const ValueKey('apply-venue_area')), '400');
    await run.pick('المحافظة', null);
    await run.pick('المدينة / الولاية', null);
    await run.type(find.byKey(const ValueKey('apply-village')), 'الموالح');
    await run.tap(find.byKey(const ValueKey('apply-submit')));
    await run.expectMessage('حدد موقع القاعة على الخريطة.');
    await run.tap(find.byKey(const ValueKey('apply-location')));
    await tester.drag(find.byType(GestureDetector).at(1), const Offset(40, 30), warnIfMissed: false);
    await run.tapText('اعتماد هذا الموقع');
    for (final answer in find.text('نعم').evaluate().toList()) {
      expect(answer, isNotNull);
    }
    await run.answerPolicies();
    await run.tap(find.byKey(const ValueKey('apply-submit')));
    await run.settle(rounds: 80);
    await run.expectMessage(contains('أُرسل طلب صاحب القاعة'), reason: run.lastMessage);

    // ---- Booking a venue: wrong, then right ----
    await run.goTo('البحث');
    final venue = state.activeVenues.firstWhere((item) => '${item['id']}'.startsWith('demo-hall-'));
    final card = find.text('${venue['name']}');
    await tester.scrollUntilVisible(card.first, 300, scrollable: find.byType(Scrollable).first);
    await run.tap(card.first);
    await run.tapText('احجز الآن');
    await run.tapText('إرسال الطلب');
    await run.expectMessage('اختر تاريخًا متاحًا.');
    // Try days of the shown month until one is free (earlier runs may have booked some).
    final tried = <int>{};
    for (var attempt = 0; attempt < 10 && find.text('القاعة متاحة في هذا اليوم.').evaluate().isEmpty; attempt++) {
      await run.tap(find.byIcon(Icons.event));
      int dayOf(String value) => int.tryParse(value.split('').map((c) {
            final arabic = '٠١٢٣٤٥٦٧٨٩'.indexOf(c);
            return arabic >= 0 ? '$arabic' : c;
          }).join()) ?? 0;
      final dayCells = find.descendant(
          of: find.byType(Dialog),
          matching: find.byWidgetPredicate((widget) =>
              widget is RichText && RegExp(r'^[0-9٠-٩]{1,2}$').hasMatch(widget.text.toPlainText()) &&
              dayOf(widget.text.toPlainText()) > DateTime.now().day + 1));
      final cells = dayCells.evaluate().toList();
      final choice = cells.indexWhere((cell) => !tried.contains(dayOf(((cell.widget) as RichText).text.toPlainText())));
      if (choice >= 0) {
        tried.add(dayOf(((cells[choice].widget) as RichText).text.toPlainText()));
        await tester.tap(dayCells.at(choice));
        await tester.pump(const Duration(milliseconds: 300));
      }
      await run.tap(find.descendant(of: find.byType(Dialog), matching: find.byType(TextButton)).last);
    }
    expect(find.text('القاعة متاحة في هذا اليوم.'), findsOneWidget, reason: 'يوم متاح');
    await run.shows('القاعة متاحة في هذا اليوم.');
    await run.type(find.ancestor(of: find.textContaining('عدد الضيوف'), matching: find.byType(TextField)), '0');
    await run.tapText('إرسال الطلب');
    await run.expectMessage(startsWith('عدد الضيوف من 1 إلى'));
    await run.type(find.ancestor(of: find.textContaining('عدد الضيوف'), matching: find.byType(TextField)), '999999');
    await run.tapText('إرسال الطلب');
    await run.expectMessage(startsWith('عدد الضيوف من 1 إلى'));
    await run.type(find.ancestor(of: find.textContaining('عدد الضيوف'), matching: find.byType(TextField)), '50');
    await run.tapText('إرسال الطلب');
    await run.settle(rounds: 80);
    await run.expectMessage(anyOf(contains('أُرسل طلبك'), contains('قُبل الطلب')), reason: run.lastMessage);

    // ---- The new booking and its event page ----
    await run.goTo('حجوزاتي');
    await run.tapText('مناسبتي والخدمات');
    expect(find.text('الخدمات المرتبطة'), findsOneWidget);
    await run.tap(find.byKey(const ValueKey('event-add-service')));
    expect(find.text('إضافة خدمة للمناسبة'), findsWidgets);
    await run.back();
    await run.back();

    // ---- Language switch and back ----
    await run.goTo('الإعدادات');
    await run.tapText('اللغة');
    await run.tapText('English');
    expect(find.text('Settings'), findsWidgets);
    await run.tapText('Language');
    await run.tapText('العربية');
    expect(find.text('الإعدادات'), findsWidgets);

    expect(run.launcher.opened, isEmpty, reason: 'روابط فُتحت خارج التطبيق: ${run.launcher.opened}');
    await run.close();
  }, skip: skip != null);

  testWidgets('owner: booking decisions, search, venue editing and closed days', (tester) async {
    final run = Run(tester);
    await run.open();
    await run.login('owner');

    // ---- Booking requests: reject needs a reason, then accept ----
    await run.goTo('طلبات الحجوزات');
    if (find.text('قبول').evaluate().isNotEmpty) {
      await run.tapText('رفض');
      await run.type(find.byType(TextFormField).last, 'لا');
      await run.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('رفض')));
      await run.shows('اكتب 5 أحرف على الأقل');
      await run.tapText('إلغاء');
      await run.tapText('قبول');
      await run.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('قبول')));
      await run.expectMessage(contains('قُبل'));
    } else {
      debugPrint('owner: no pending booking to decide');
    }

    // ---- Search ----
    await run.type(find.byKey(const ValueKey('owner-booking-search')), 'لا-يوجد-حجز-بهذا-الاسم');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await run.settle(rounds: 40);
    await run.shows('لا توجد طلبات هنا');
    await run.type(find.byKey(const ValueKey('owner-booking-search')), 'RW');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await run.settle(rounds: 40);
    await run.reveal(find.textContaining('نتائج البحث عن'), what: 'نتائج البحث');

    // ---- Venue editing: wrong, then right ----
    await run.goTo('إدارة القاعات');
    await run.tapText('تعديل بيانات القاعة وصورها');
    final name = run.field('اسم القاعة *');
    final original = tester.widget<TextField>(name).controller!.text;
    await run.type(name, '');
    await run.type(run.field('السعة (ضيف) *'), 'abc');
    await run.tapText('حفظ التعديلات');
    await run.expectMessage('راجع الحقول المطلوبة المظللة بالأحمر.');
    await run.shows('هذا الحقل مطلوب');
    await run.type(run.field('اسم القاعة *'), original);
    await run.type(run.field('السعة (ضيف) *'), '250');
    await run.answerPolicies();
    await run.tapText('حفظ التعديلات');
    await run.settle(rounds: 80);
    final afterSave = run.lastMessage;
    debugPrint('venue save → $afterSave');
    expect(run.lastWasError, isFalse, reason: afterSave);

    // ---- Instant booking switch and a closed day ----
    await run.goTo('إدارة القاعات');
    final instant = find.byType(SwitchListTile);
    if (instant.evaluate().isNotEmpty) {
      await run.tap(instant.first);
      await run.expectMessage(anything);
      expect(run.lastWasError, isFalse, reason: run.lastMessage);
      await run.tap(instant.first);
    }
    await run.tapText('إغلاق يوم');
    await run.tap(find.descendant(of: find.byType(Dialog), matching: find.byType(TextButton)).last);
    if (find.text('إغلاق الأيام').evaluate().isNotEmpty) await run.tapText('إغلاق الأيام');
    await run.expectMessage(anything);
    debugPrint('close day → ${run.lastMessage}');

    // ---- Calendar months ----
    await run.goTo('التقويم والمواعيد');
    await run.tap(find.byTooltip('الشهر التالي'));
    await run.tap(find.byTooltip('الشهر السابق'));

    expect(run.launcher.opened, isEmpty, reason: '${run.launcher.opened}');
    await run.close();
  }, skip: skip != null);

  testWidgets('provider: service types, adding a service, and closed days', (tester) async {
    final run = Run(tester);
    await run.open();
    await run.login('provider');
    await run.goTo('خدماتي');

    await run.tap(find.byKey(const ValueKey('provider-categories')));
    final boxes = find.byType(CheckboxListTile);
    if (!tester.widget<CheckboxListTile>(boxes.first).value!) await run.tap(boxes.first);
    await run.tapText('حفظ');
    await run.expectMessage('حُفظت أنواع خدماتك.');

    await run.tapText('إضافة خدمة');
    await run.tapText('حفظ');
    await run.expectMessage('راجع الحقول المطلوبة المظللة بالأحمر.');
    await run.shows('هذا الحقل مطلوب');
    await run.type(run.field('اسم الخدمة أو الباقة'), 'تصوير الاختبار');
    await run.type(run.field('السعر (ر.ع.)'), '0');
    await run.tapText('حفظ');
    await run.shows('أدخل رقمًا أكبر من صفر');
    await run.type(run.field('السعر (ر.ع.)'), '75');
    for (final timeField in ['البداية', 'النهاية']) {
      final field = find.ancestor(of: find.textContaining(timeField), matching: find.byType(TextField));
      if (field.evaluate().isNotEmpty && tester.widget<TextField>(field.first).controller!.text.isEmpty) {
        await run.tap(field.first);
        await run.tap(find.descendant(of: find.byType(Dialog), matching: find.byType(TextButton)).last);
      }
    }
    await run.tapText('حفظ');
    await run.expectMessage(anything);
    debugPrint('service save → ${run.lastMessage}');
    expect(run.lastWasError, isFalse, reason: run.lastMessage);

    await run.tapText('إغلاق يوم');
    await run.tap(find.descendant(of: find.byType(Dialog), matching: find.byType(TextButton)).last);
    if (find.text('إغلاق الأيام').evaluate().isNotEmpty) await run.tapText('إغلاق الأيام');
    await run.expectMessage(anything);
    debugPrint('provider close day → ${run.lastMessage}');

    expect(run.launcher.opened, isEmpty, reason: '${run.launcher.opened}');
    await run.close();
  }, skip: skip != null);
}
