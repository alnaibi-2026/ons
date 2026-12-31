import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ons_mobile/account_screen.dart';
import 'package:ons_mobile/api.dart';
import 'package:ons_mobile/app_state.dart';
import 'package:ons_mobile/application_forms.dart';
import 'package:ons_mobile/business_screens.dart';
import 'package:ons_mobile/customer_event.dart';
import 'package:ons_mobile/customer_screens.dart' show ServicesTab;
import 'package:ons_mobile/format.dart';
import 'package:ons_mobile/help_pages.dart';
import 'package:ons_mobile/legal_screen.dart';
import 'package:ons_mobile/main.dart';
import 'package:ons_mobile/partner_packages.dart';
import 'package:ons_mobile/phone_verify.dart';
import 'package:ons_mobile/refund_account.dart';
import 'package:ons_mobile/service_directory.dart';
import 'package:shared_preferences/shared_preferences.dart';

http.Response json(Object body, {int status = 200, Map<String, String> headers = const {}}) => http.Response.bytes(
      utf8.encode(jsonEncode(body)),
      status,
      headers: {'content-type': 'application/json; charset=utf-8', ...headers},
    );

Map<String, dynamic> bootstrap(String role) => {
      'user': {
        'id': 'u1',
        'name': 'سالم',
        'email': 'salem@example.com',
        'role': role,
        'roles': ['customer', 'owner']
      },
      'version': 'v1',
      'paymentMode': 'sandbox',
      'homeHighlights': [
        {'id': 'h1', 'icon': 'tag', 'title': 'أسعار واضحة قبل الطلب', 'text': 'ترى السعر قبل الإرسال.'},
      ],
      'faqs': [
        {'id': 'q1', 'category': 'booking', 'question': 'كيف أحجز قاعة عبر أنس؟', 'answer': 'اختر القاعة وأرسل الطلب.', 'active': true},
      ],
      'blogPosts': [
        {'id': 'p1', 'slug': 'نصائح', 'title': 'كيف تختار القاعة؟', 'excerpt': 'خطوات بسيطة.', 'status': 'published'},
      ],
      'venues': [
        {
          'id': 'v1',
          'name': 'قاعة اللؤلؤة',
          'city': 'مسقط',
          'capacity': 200,
          'price': 300,
          'deposit': 50,
          'status': 'active',
          'owner_id': 'u1',
          'booking_start': '17:00',
          'booking_end': '23:00',
          'market_code': 'OM',
          'blocked_dates': <String>[],
          'instant_booking': true,
          'packages': [
            {
              'name': 'الأساسية',
              'price': 300,
              'includes': ['القاعة']
            }
          ],
        },
      ],
      'bookings': [
        {
          'id': 'RW-0001',
          'venue': 'قاعة اللؤلؤة',
          'venue_id': 'v1',
          'owner_id': 'u1',
          'customer_id': 'u2',
          'customer': 'منى',
          'status': 'pending',
          'date': '2027-01-10',
          'start': '17:00',
          'end': '23:00',
          'guests': 100,
          'total': 345,
          'currency': 'OMR',
          'deposit': 50,
        },
      ],
      'serviceBookings': <Object>[],
      'providerServices': <Object>[],
      'notifications': <Object>[],
      'favorites': <Object>[],
      'markets': [
        {'code': 'OM', 'tax': 5, 'currency_code': 'OMR'}
      ],
    };

void main() {
  setUpAll(() => initializeDateFormatting('ar'));
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });

  test('keeps the session cookies and sends the CSRF token on changes', () async {
    final seen = <http.BaseRequest>[];
    final api = OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        seen.add(request);
        if (request.url.path == '/api/auth/login') {
          return json({
            'user': {'id': 'u1'},
            'csrf': 'token-1'
          }, headers: {
            'set-cookie': 'riwaq_session=abc%2F1; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800; Secure,'
                'riwaq_csrf=token-1; SameSite=Strict; Path=/; Max-Age=604800; Secure',
          });
        }
        if (request.url.path == '/api/auth/logout') {
          return json({
            'ok': true
          }, headers: {
            'set-cookie': 'riwaq_session=; HttpOnly; Path=/; Max-Age=0,riwaq_csrf=; Path=/; Max-Age=0',
          });
        }
        return json({'ok': true});
      }),
    );
    await api.post('/api/auth/login', {'email': 'a@b.c', 'password': 'x'});
    expect(api.hasSession, isTrue);

    await api.get('/api/bootstrap');
    expect(seen.last.headers['Cookie'], 'riwaq_session=abc%2F1; riwaq_csrf=token-1');
    expect(seen.last.headers.containsKey('X-CSRF-Token'), isFalse);

    await api.post('/api/bookings/RW-1/approve');
    expect(seen.last.headers['X-CSRF-Token'], 'token-1');

    final restored = OnsApi(baseUrl: 'https://example.test', client: MockClient((_) async => json({})));
    await restored.restore();
    expect(restored.hasSession, isTrue);

    await api.post('/api/auth/logout');
    expect(api.hasSession, isFalse);
  });

  test('turns server errors into readable messages and forgets an expired session', () async {
    SharedPreferences.setMockInitialValues({'ons_cookies': '{"riwaq_session":"old","riwaq_csrf":"c"}'});
    final api = OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((_) async => json({'error': 'انتهت الجلسة', 'code': 'unauthorized'}, status: 401)),
    );
    await api.restore();
    expect(api.hasSession, isTrue);
    await expectLater(api.get('/api/bootstrap'), throwsA(isA<ApiError>().having((e) => e.message, 'message', 'انتهت الجلسة')));
    expect(api.hasSession, isFalse);
  });

  test('moves a session saved by an older version into the encrypted store', () async {
    SharedPreferences.setMockInitialValues({'ons_cookies': '{"riwaq_session":"old","riwaq_csrf":"c"}'});
    final api = OnsApi(baseUrl: 'https://example.test', client: MockClient((_) async => json({})));
    await api.restore();
    expect(api.hasSession, isTrue);
    expect((await SharedPreferences.getInstance()).getString('ons_cookies'), isNull);
    expect(await const FlutterSecureStorage().read(key: 'ons_cookies'), contains('riwaq_session'));

    final reopened = OnsApi(baseUrl: 'https://example.test', client: MockClient((_) async => json({})));
    await reopened.restore();
    expect(reopened.hasSession, isTrue);
    await reopened.clear();
    expect(await const FlutterSecureStorage().read(key: 'ons_cookies'), isNull);
  });

  testWidgets('shows the sign-in screen when there is no session', (tester) async {
    final state = AppState(OnsApi(baseUrl: 'https://example.test', client: MockClient((_) async => json({'passwordMinLength': 8}))));
    await tester.pumpWidget(OnsApp(state: state, introDuration: Duration.zero));
    await tester.runAsync(state.start);
    await tester.pumpAndSettle();
    expect(find.text('مرحبًا بك في أنس'), findsOneWidget);
    expect(find.text('الدخول كضيف'), findsOneWidget);
    expect(find.text('البريد الإلكتروني'), findsOneWidget);
    expect(find.text('دخول'), findsOneWidget);

    await tester.ensureVisible(find.text('ليس لديك حساب؟ أنشئ حسابًا'));
    await tester.tap(find.text('ليس لديك حساب؟ أنشئ حسابًا'));
    await tester.pumpAndSettle();
    expect(find.text('الاسم الكامل *'), findsOneWidget);
    expect(find.text('البريد الإلكتروني *'), findsOneWidget);
    expect(find.text('رقم الهاتف العُماني (اختياري)'), findsOneWidget);
    expect(find.text('كلمة المرور *'), findsOneWidget);
    expect(find.text('إرسال رمز التحقق'), findsOneWidget);
  });

  testWidgets('a customer sees venues, and an owner can switch to their requests', (tester) async {
    var role = 'customer';
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.url.path == '/api/auth/role') {
          role = (jsonDecode(request.body) as Map)['role'] as String;
          return json({'user': bootstrap(role)['user'], 'csrf': 'c'});
        }
        if (request.url.path == '/api/bootstrap') return json(bootstrap(role));
        return json({});
      }),
    ));
    await tester.pumpWidget(OnsApp(state: state, introDuration: Duration.zero));
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': bootstrap('customer')['user']});
    });
    await tester.pumpAndSettle();
    expect(find.text('قاعة اللؤلؤة'), findsOneWidget);
    expect(find.text('تأكيد فوري'), findsOneWidget);
    // Each home section is its own item in the list, built as it scrolls into view.
    await tester.scrollUntilVisible(find.text('لماذا الحجز من أنس؟'), 300, scrollable: find.byType(Scrollable).first);
    await tester.scrollUntilVisible(find.text('أحدث الإضافات'), 300, scrollable: find.byType(Scrollable).first);
    await tester.scrollUntilVisible(find.text('كيف تختار القاعة؟'), 300, scrollable: find.byType(Scrollable).first);
    await tester.scrollUntilVisible(find.text('كيف أحجز قاعة عبر أنس؟'), 300, scrollable: find.byType(Scrollable).first);
    await tester.scrollUntilVisible(find.text('منصة الحجز في عُمان'), -300, scrollable: find.byType(Scrollable).first);
    // Five buttons: four pages and «المزيد», which opens the side menu with the rest.
    expect(find.text('حجوزاتي'), findsOneWidget);
    expect(find.text('الإعدادات'), findsNothing);
    await tester.tap(find.text('المزيد'));
    await tester.pumpAndSettle();
    final settings = find.descendant(of: find.byType(Drawer), matching: find.text('الإعدادات'));
    await tester.scrollUntilVisible(settings, 200, scrollable: find.descendant(of: find.byType(Drawer), matching: find.byType(Scrollable)).first);
    await tester.tap(settings);
    await tester.pumpAndSettle();
    expect(find.text('إدارة قاعاتك'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('طرق الدفع'), 300, scrollable: find.byType(Scrollable).first);
    expect(find.text('طرق الدفع'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('الإشعارات داخل التطبيق'), 300, scrollable: find.byType(Scrollable).first);
    expect(find.text('الإشعارات داخل التطبيق'), findsOneWidget);

    await tester.scrollUntilVisible(find.text('لغة التطبيق'), 300, scrollable: find.byType(Scrollable).first);
    await tester.ensureVisible(find.text('لغة التطبيق'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('لغة التطبيق'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('English'));
    await tester.pumpAndSettle();
    expect(state.language, 'en');
    expect(find.text('My bookings'), findsOneWidget);
    // The app stays on the settings page after the language changes.
    expect(find.text('Settings'), findsWidgets);
    expect(find.text('حجوزاتي'), findsNothing);
    expect(Directionality.of(tester.element(find.text('Settings').first)), TextDirection.ltr);
    await tester.runAsync(() async => state.setLanguage('ar'));
    await tester.pumpAndSettle();
    expect(find.text('حجوزاتي'), findsOneWidget);

    await tester.runAsync(() => state.switchRole('owner'));
    await tester.pumpAndSettle();
    expect(find.text('لوحة التحكم'), findsOneWidget);
    expect(find.text('الرئيسية'), findsOneWidget);
    expect(find.text('التقويم'), findsOneWidget);
    expect(find.text('المالية والتسويات'), findsNothing);
    await tester.tap(find.text('المزيد'));
    await tester.pumpAndSettle();
    expect(find.text('التقويم والمواعيد'), findsOneWidget);
    await tester.tap(find.descendant(of: find.byType(Drawer), matching: find.text('طلبات الحجوزات')));
    await tester.pumpAndSettle();
    expect(find.text('منى'), findsOneWidget);
    expect(find.text('قبول'), findsOneWidget);
    state.dispose();
  });

  testWidgets('shows the legal documents the admin published, and says which are not published', (tester) async {
    final api = OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((_) async => json({
            'documents': {
              'privacy-policy': {
                'updated_at': '2026-12-17T10:00:00Z',
                'sections': [
                  {'heading': 'من نحن', 'body': 'الجهة المشغلة: شركة أنس'}
                ],
                'updated_at_en': '2026-12-18T10:00:00Z',
                'sections_en': [
                  {'heading': 'Who we are', 'body': 'Operated by Ons LLC'}
                ],
              },
              'terms': {
                'updated_at': '2026-12-17T10:00:00Z',
                'sections': [
                  {'heading': 'التعريفات', 'body': 'نص الشروط'}
                ],
                'sections_en': <Object>[],
              },
              // Written by nobody yet; the server sends every shown document, empty or not.
              'owner-terms': {'title': 'الشروط والأحكام لأصحاب القاعات', 'sections': <Object>[], 'sections_en': <Object>[]},
              'disclaimer': {'title': 'إخلاء المسؤولية', 'sections': <Object>[], 'sections_en': <Object>[]},
            },
          })),
    );
    await tester.pumpWidget(MaterialApp(home: LegalListPage(api: api, english: false)));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();
    expect(find.text('لم تنشره الإدارة بعد'), findsNWidgets(2));
    await tester.tap(find.text('سياسة الخصوصية'));
    await tester.pumpAndSettle();
    expect(find.text('من نحن'), findsOneWidget);
    expect(find.text('الجهة المشغلة: شركة أنس'), findsOneWidget);

    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.text('English'));
    await tester.pumpAndSettle();
    expect(find.text('Arabic only for now'), findsOneWidget);
    expect(find.text('Not published yet'), findsNWidgets(2));
    await tester.tap(find.text('Privacy Policy'));
    await tester.pumpAndSettle();
    expect(find.text('Who we are'), findsOneWidget);
    expect(find.text('Last updated: 2026-12-18'), findsOneWidget);
  });

  test('uses the service types and names the admin set', () {
    applyCategoryTypes([
      {'key': 'photography', 'name': 'تصوير المناسبات', 'active': true},
      {'key': 'hospitality', 'name': 'الضيافة', 'active': false},
    ]);
    expect(categoryLabel('photography'), 'تصوير المناسبات');
    expect(providerCategories.keys, ['photography']);
  });

  test('venue policy rows show answered items except cancellation', () {
    final rows = venuePolicyRows([
      {'id': 'vp-children', 'label_ar': 'السماح بدخول الأطفال', 'kind': 'yes_no', 'system_key': '', 'active': true},
      {'id': 'vp-cancellation', 'label_ar': 'السماح بإلغاء الحجز', 'kind': 'yes_no_days', 'system_key': 'cancellation', 'active': true},
      {'id': 'vp-change', 'label_ar': 'السماح بتغيير موعد الحجز', 'kind': 'yes_no_days', 'system_key': '', 'active': true},
      {'id': 'vp-pets', 'label_ar': 'اصطحاب الحيوانات الأليفة', 'kind': 'yes_no', 'system_key': '', 'active': true},
    ], {
      'policy_answers': {
        'vp-children': {'allowed': false, 'days': null},
        'vp-change': {'allowed': true, 'days': 3},
      },
    });
    expect(rows.map((row) => '${row.key}: ${row.value}').toList(), [
      'السماح بدخول الأطفال: غير مسموح',
      'السماح بتغيير موعد الحجز: مسموح حتى 3 أيام قبل الموعد',
    ]);
  });

  testWidgets('a guest browses venues without an account and is asked to sign in to book', (tester) async {
    final guestHeaders = <String?>[];
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.url.path == '/api/bootstrap') {
          guestHeaders.add(request.headers['X-Ons-Guest']);
          return json({
            ...bootstrap('customer'),
            'user': {'id': null, 'name': 'ضيف', 'email': '', 'role': 'customer', 'is_guest': true},
          });
        }
        return json({'passwordMinLength': 8});
      }),
    ));
    await tester.pumpWidget(OnsApp(state: state, introDuration: Duration.zero));
    await tester.runAsync(state.start);
    await tester.pumpAndSettle();
    await tester.runAsync(state.enterGuest);
    await tester.pumpAndSettle();
    expect(guestHeaders, ['1']);
    expect(find.text('قاعة اللؤلؤة'), findsOneWidget);
    expect(find.byTooltip('الإشعارات'), findsNothing);

    await tester.ensureVisible(find.byTooltip('إضافة إلى المفضلة'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('إضافة إلى المفضلة'));
    await tester.pumpAndSettle();
    expect(find.text('الحجز يتطلب حسابًا'), findsOneWidget);
    await tester.tap(find.text('تسجيل الدخول أو إنشاء حساب'));
    await tester.pumpAndSettle();
    expect(state.isGuest, isFalse);
    expect(find.text('الدخول كضيف'), findsOneWidget);
  });

  testWidgets('an owner sees the paid packages, their orders and the registration fee', (tester) async {
    final data = bootstrap('owner')
      ..['ownerPackages'] = [
        {
          'id': 'PKG-1',
          'kind': 'ad',
          'name': 'أعلى البحث أسبوع',
          'description': '',
          'placement': 'search_top',
          'duration_days': 7,
          'price': 12.5,
          'active': true
        },
        {'id': 'PKG-2', 'kind': 'subscription', 'name': 'اشتراك شهري', 'description': '', 'placement': '', 'duration_days': 30, 'price': 20, 'active': true},
      ]
      ..['packageOrders'] = [
        {
          'id': 'PO-1',
          'kind': 'ad',
          'package_name': 'أعلى البحث أسبوع',
          'venue_name': 'قاعة اللؤلؤة',
          'price': 12.5,
          'currency': 'OMR',
          'starts_on': '2026-12-20',
          'ends_on': '2026-12-26',
          'status': 'active',
          'payment_status': 'paid',
          'review_reason': '',
          'can_renew': true
        },
      ]
      ..['packageSettings'] = {'registration_due': true, 'registration_fee': 15, 'card_payments': true, 'today': '2026-12-21'};
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async => request.url.path == '/api/bootstrap' ? json(data) : json({})),
    ));
    await tester.pumpWidget(OnsApp(state: state, introDuration: Duration.zero));
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
    });
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.menu));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.descendant(of: find.byType(Drawer), matching: find.text('الباقات والإعلانات')), 200,
        scrollable: find.descendant(of: find.byType(Drawer), matching: find.byType(Scrollable)).first);
    await tester.tap(find.descendant(of: find.byType(Drawer), matching: find.text('الباقات والإعلانات')));
    await tester.pumpAndSettle();
    expect(find.text('رسوم التسجيل'), findsOneWidget);
    expect(find.text('أعلى البحث أسبوع'), findsWidgets);
    expect(find.text('اشتراك شهري'), findsOneWidget);
    expect(find.text('اطلب'), findsNWidgets(2));
    await tester.scrollUntilVisible(find.textContaining('تعمل الآن'), 300,
        scrollable: find.descendant(of: find.byType(PartnerPackagesTab), matching: find.byType(Scrollable)).first);
    expect(find.textContaining('تعمل الآن'), findsOneWidget);
    expect(find.text('جدّد'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('استلام العروض عبر واتساب'), 300,
        scrollable: find.descendant(of: find.byType(PartnerPackagesTab), matching: find.byType(Scrollable)).first);
    expect(find.text('استلام العروض عبر واتساب'), findsOneWidget);
    state.dispose();
  });

  testWidgets('a customer fills the provider application inside the app and sends it', (tester) async {
    tester.view.physicalSize = const Size(800, 2400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final data = bootstrap('customer');
    Map<String, dynamic>? sent;
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.url.path == '/api/customer/provider-application' && request.method == 'POST') {
          sent = jsonDecode(request.body) as Map<String, dynamic>;
          return json({
            'application': {'id': 'PA-1', 'status': 'pending'}
          }, status: 201);
        }
        return request.url.path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    final messages = <String>[];
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    state.onMessage = (message, {error = false}) => messages.add(message);
    await tester.pumpWidget(MaterialApp(home: ProviderApplicationPage(state: state)));
    await tester.pumpAndSettle();

    await tester.scrollUntilVisible(find.byKey(const ValueKey('apply-submit')), 300, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.byKey(const ValueKey('apply-submit')));
    await tester.pumpAndSettle();
    expect(sent, isNull);
    expect(find.text('هذا الحقل مطلوب'), findsWidgets);

    Future<void> pick(String label, String option) async {
      await tester.ensureVisible(find.text('$label *'));
      await tester.tap(find.text('$label *'));
      await tester.pumpAndSettle();
      await tester.tap(find.text(option).last);
      await tester.pumpAndSettle();
    }

    await pick('نوع الخدمة', providerCategories.values.first);
    await tester.enterText(find.byKey(const ValueKey('apply-provider_full_name')), 'سالم بن علي الهنائي');
    await tester.enterText(find.byKey(const ValueKey('apply-provider_phone')), '91234567');
    await pick('اختر البنك', 'بنك مسقط');
    await tester.enterText(find.byKey(const ValueKey('apply-provider_bank_account_number')), '0123456789');
    await tester.enterText(find.byKey(const ValueKey('apply-provider_bank_alias')), 'سالم');
    await tester.enterText(find.byKey(const ValueKey('apply-provider_account_holder_english')), 'Salem Ali');
    await pick('تمتلك سجلًا تجاريًا؟', 'نعم');
    await tester.enterText(find.byKey(const ValueKey('apply-commercial_record_number')), 'CR-1234');
    await tester.scrollUntilVisible(find.byKey(const ValueKey('apply-submit')), 300, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.byKey(const ValueKey('apply-submit')));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();

    final application = sent!['application'] as Map<String, dynamic>;
    expect(application['provider_service_type'], providerCategories.keys.first);
    expect(application['provider_phone'], '+96891234567');
    expect(application['provider_bank_name'], 'بنك مسقط');
    expect(application['has_commercial_record'], 'yes');
    expect(application['commercial_record_number'], 'CR-1234');
    expect(messages.last, contains('أُرسل طلب مقدم الخدمة'));
    state.dispose();
  });

  testWidgets('a customer owed a refund is asked for a bank account, and a wrong one is refused', (tester) async {
    final data = bootstrap('customer')
      ..['bookings'] = [
        {
          'id': 'B-1',
          'customer_id': 'u-customer',
          'venue': 'قاعة',
          'date': '2030-01-01',
          'status': 'cancelled',
          'payment_status': 'paid',
          'refund_status': 'due',
          'refund_due': 41
        },
      ]
      ..['refundAccount'] = null;
    final sent = <Map<String, dynamic>>[];
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.method == 'PUT' && request.url.path == '/api/customer/refund-account') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          sent.add(body);
          data['refundAccount'] = {...body, 'updated_at': '2030-01-01'};
          return json({'refund_account': data['refundAccount']});
        }
        return request.url.path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    final messages = <String>[];
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    state.onMessage = (message, {error = false}) => messages.add(message);
    expect(refundAccountMissing(state), isTrue);
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: RefundAccountNotice(state: state))));
    await tester.tap(find.byKey(const Key('refund-account-notice')));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('refund-save')));
    await tester.pumpAndSettle();
    expect(find.text('اختر البنك'), findsOneWidget);
    expect(find.text('رقم الحساب البنكي يتكون من 6 إلى 20 رقمًا.'), findsOneWidget);
    expect(sent, isEmpty);

    await tester.tap(find.byKey(const Key('refund-bank')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('بنك مسقط').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('refund-holder')), 'عميل أنس');
    await tester.enterText(find.byKey(const Key('refund-number')), '12ab');
    await tester.enterText(find.byKey(const Key('refund-iban')), 'not an iban');
    await tester.tap(find.byKey(const Key('refund-save')));
    await tester.pumpAndSettle();
    expect(find.text('رقم الآيبان غير صالح.'), findsOneWidget);
    expect(sent, isEmpty);

    await tester.enterText(find.byKey(const Key('refund-number')), '030123456789');
    await tester.enterText(find.byKey(const Key('refund-iban')), '');
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const Key('refund-save')));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pumpAndSettle();
    expect(sent.single, {'bank_name': 'بنك مسقط', 'account_name': 'عميل أنس', 'account_number': '030123456789', 'iban': ''});
    expect(messages, contains('حُفظ حساب استرداد المبالغ.'));
    expect(refundAccountMissing(state), isFalse);
    expect(find.byType(RefundAccountPage), findsNothing);
  });

  testWidgets('the owner application asks for the location and policy answers before sending', (tester) async {
    final data = bootstrap('customer')
      ..['markets'] = [
        {
          'code': 'OM',
          'name': 'سلطنة عُمان',
          'active': true,
          'tax': 5,
          'currency_code': 'OMR',
          'governorates': {
            'محافظة مسقط': ['بوشر', 'السيب']
          }
        },
      ]
      ..['venuePolicyItems'] = [
        {'id': 'pets', 'label_ar': 'الحيوانات الأليفة', 'kind': 'yes_no', 'active': true},
      ];
    final posts = <String, Map<String, dynamic>>{};
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.method == 'POST' && request.url.path.startsWith('/api/customer/owner-application')) {
          posts[request.url.path] = jsonDecode(request.body) as Map<String, dynamic>;
          return json({
            'application': {'id': 'OA-1', 'status': 'pending'}
          }, status: 201);
        }
        return request.url.path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    final messages = <String>[];
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    state.onMessage = (message, {error = false}) => messages.add(message);
    await tester.pumpWidget(MaterialApp(home: OwnerApplicationPage(state: state)));
    await tester.pumpAndSettle();

    Future<void> pick(String label, String option) async {
      await tester.ensureVisible(find.text('$label *'));
      await tester.tap(find.text('$label *'));
      await tester.pumpAndSettle();
      await tester.tap(find.text(option).last);
      await tester.pumpAndSettle();
    }

    Future<void> type(String name, String value) async {
      await tester.ensureVisible(find.byKey(ValueKey('apply-$name')));
      await tester.enterText(find.byKey(ValueKey('apply-$name')), value);
    }

    await pick('نوع المالك', 'فرد');
    await type('owner_full_name', 'سالم بن علي الهنائي');
    await type('owner_phone', '91234567');
    await pick('اختر البنك', 'بنك مسقط');
    await type('bank_account_number', '0123456789');
    await type('bank_alias', 'سالم');
    await type('account_holder_english', 'Salem Ali');
    await type('venue_name_ar', 'قاعة الندى');
    await type('venue_name_en', 'Al Nada Hall');
    await type('property_email', 'hall@example.com');
    await type('license_number', 'L-77');
    await type('contact_phone_1', '91234567');
    await pick('نوع العقار', 'استراحة');
    await type('venue_area', '400');
    await type('rooms', '2');
    await type('bathrooms', '3');
    await type('amenities', 'مواقف ومطبخ');
    await pick('المحافظة', 'محافظة مسقط');
    await pick('المدينة / الولاية', 'السيب');
    await type('village', 'الموالح');

    await tester.ensureVisible(find.byKey(const ValueKey('apply-submit')));
    await tester.tap(find.byKey(const ValueKey('apply-submit')));
    await tester.pumpAndSettle();
    expect(posts, isEmpty);
    expect(messages.last, 'حدد موقع القاعة على الخريطة.');

    await tester.ensureVisible(find.byKey(const ValueKey('apply-location')));
    await tester.tap(find.byKey(const ValueKey('apply-location')));
    await tester.pumpAndSettle();
    expect(find.byType(MapLocationPicker), findsOneWidget);
    await tester.tap(find.text('اعتماد هذا الموقع'));
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.byKey(const ValueKey('apply-submit')));
    await tester.tap(find.byKey(const ValueKey('apply-submit')));
    await tester.pumpAndSettle();
    expect(posts, isEmpty);
    expect(messages.last, contains('الحيوانات الأليفة'));

    await tester.ensureVisible(find.text('لا'));
    await tester.tap(find.text('لا'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const ValueKey('apply-submit')));
    await tester.tap(find.byKey(const ValueKey('apply-submit')));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();

    final application = posts['/api/customer/owner-application']!['application'] as Map<String, dynamic>;
    expect(application['owner_phone'], '+96891234567');
    expect(application['country'], 'سلطنة عُمان');
    expect(application['city'], 'السيب');
    expect(application['latitude'], closeTo(23.588, 0.001));
    expect(application['rooms'], 2);
    expect(application['policy_answers'], {
      'pets': {'allowed': false}
    });
    expect(messages.last, contains('أُرسل طلب صاحب القاعة'));
    state.dispose();
  });

  testWidgets('a provider picks service types and sees the work pictures waiting for review', (tester) async {
    final data = bootstrap('provider')
      ..['providerCategories'] = <String>[]
      ..['providerPortfolio'] = [
        {'id': 'pf1', 'name': 'زفاف.jpg', 'path': '/media/a.jpg', 'status': 'pending'},
        {'id': 'pf2', 'name': 'حفلة.jpg', 'path': '/media/b.jpg', 'status': 'rejected', 'rejection_reason': 'غير واضحة'},
      ];
    Map<String, dynamic>? saved;
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.method == 'PUT' && request.url.path == '/api/provider/categories') {
          saved = jsonDecode(request.body) as Map<String, dynamic>;
          return json({'ok': true});
        }
        return request.url.path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ProviderServicesTab(state: state))));
    await tester.pumpAndSettle();
    expect(find.text('لم تحدد أنواع خدماتك بعد.'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('provider-categories')));
    await tester.pumpAndSettle();
    await tester.tap(find.text(providerCategories.values.first).last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('حفظ'));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();
    expect(saved, {
      'categories': [providerCategories.keys.first]
    });
    await tester.scrollUntilVisible(find.text('صور أعمالي'), 200, scrollable: find.byType(Scrollable).first);
    expect(find.text('بانتظار اعتماد الإدارة'), findsOneWidget);
    expect(find.textContaining('غير واضحة'), findsOneWidget);
    state.dispose();
  });

  testWidgets('an owner searches all bookings on the server', (tester) async {
    final data = bootstrap('owner');
    Uri? asked;
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.url.path == '/api/owner/bookings') {
          asked = request.url;
          return json({
            'bookings': [
              {
                'id': 'RW-0099',
                'venue': 'قاعة اللؤلؤة',
                'venue_id': 'v1',
                'owner_id': 'u1',
                'customer': 'خالد',
                'status': 'confirmed',
                'date': '2025-05-01',
                'start': '17:00',
                'end': '23:00',
                'guests': 80,
                'total': 300,
                'currency': 'OMR'
              },
            ],
            'total': 1,
            'page': 1,
            'pageSize': 50,
          });
        }
        return request.url.path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: OwnerBookingsTab(state: state))));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('owner-booking-search')), 'خالد');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();
    expect(asked!.queryParameters, {'search': 'خالد', 'status': 'action_required', 'page': '1'});
    expect(find.textContaining('RW-0099'), findsWidgets);
    state.dispose();
  });

  testWidgets('the event page shows the countdown, the package, the checklist and the invitation', (tester) async {
    tester.view.physicalSize = const Size(900, 4000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final data = bootstrap('customer');
    final sent = <String>[];
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.url.path.startsWith('/api/customer/events/RW-0001')) {
          if (request.method != 'GET') sent.add('${request.method} ${request.url.path} ${request.body}');
          final done = sent.any((line) => line.contains('"done":true'));
          return json({
            'booking': {'id': 'RW-0001', 'venue': 'قاعة اللؤلؤة', 'date': '2099-01-10', 'start': '17:00', 'end': '23:00', 'status': 'confirmed', 'total': 345, 'currency': 'OMR'},
            'services': [],
            'plan': [
              {'id': 'p1', 'service_name': 'ضيافة فاخرة', 'provider_name': 'مطبخ', 'price': 80, 'status': 'held', 'reason': ''},
            ],
            'tasks': [
              {'id': 't1', 'title': 'إرسال الدعوات', 'due_date': '2098-12-20', 'done': done},
            ],
            'themes': {'classic': 'كلاسيكي'},
            'invitation': {
              'id': 'i1', 'title': 'حفل الزفاف', 'hosts': 'عائلة', 'theme': 'classic', 'door_link': 'https://example.test/door/access/i1/k',
              'totals': {'guests': 1, 'seats': 2, 'yes': 1, 'no': 0, 'pending': 0, 'attending': 2, 'checked_in': 0},
              'guests': [
                {'id': 'g1', 'name': 'مريم', 'phone': '+96890000000', 'seats': 2, 'response': 'yes', 'attending': 2, 'checked_in_at': null, 'link': 'https://example.test/invite/abc'},
              ],
            },
          });
        }
        return request.url.path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    await tester.pumpWidget(MaterialApp(home: CustomerEventPage(state: state, bookingId: 'RW-0001')));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();
    expect(find.text('باقي على مناسبتك'), findsOneWidget);
    expect(find.text('ضيافة فاخرة'), findsOneWidget);
    expect(find.text('بانتظار موافقة القاعة'), findsOneWidget);
    await tester.tap(find.byType(Checkbox).first);
    await tester.pump();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
    await tester.pumpAndSettle();
    expect(sent.single, contains('PATCH /api/customer/events/RW-0001/tasks/t1 {"done":true}'));
    expect(find.text('مريم'), findsOneWidget);
    expect(find.text('حفل الزفاف'), findsOneWidget);
    expect(find.text('واتساب'), findsOneWidget);
    state.dispose();
  });
  testWidgets('a customer opens their event and sees the linked services', (tester) async {
    final data = bootstrap('customer');
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.url.path == '/api/customer/events/RW-0001') {
          return json({
            'booking': {
              'id': 'RW-0001',
              'venue': 'قاعة اللؤلؤة',
              'date': '2027-01-10',
              'start': '17:00',
              'end': '23:00',
              'status': 'confirmed',
              'total': 345,
              'currency': 'OMR'
            },
            'services': [
              {
                'id': 'SB-1',
                'service_name': 'تصوير الحفل',
                'provider_name': 'استوديو',
                'date': '2027-01-10',
                'start': '18:00',
                'end': '22:00',
                'price': 120,
                'status': 'pending'
              },
            ],
          });
        }
        return request.url.path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    await tester.pumpWidget(MaterialApp(home: CustomerEventPage(state: state, bookingId: 'RW-0001')));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();
    expect(find.text('قاعة اللؤلؤة'), findsOneWidget);
    expect(find.text('تصوير الحفل'), findsOneWidget);
    expect(find.byKey(const ValueKey('event-add-service')), findsOneWidget);
    state.dispose();
  });
  testWidgets('a provider asks to change the payout account and sees it waiting for approval', (tester) async {
    final data = bootstrap('provider')
      ..['payoutAccount'] = {'bank_name': 'بنك ظفار', 'account_name': 'Old Holder', 'account_number': '222222222', 'iban': ''}
      ..['payoutAccountRequest'] = null;
    final sent = <Map<String, dynamic>>[];
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.method == 'PUT' && request.url.path == '/api/provider/payout-account') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          sent.add(body);
          data['payoutAccountRequest'] = {...body, 'id': 'R-1'};
          return json({'payout_account': data['payoutAccount'], 'request': data['payoutAccountRequest']});
        }
        return request.url.path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    final messages = <String>[];
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    state.onMessage = (message, {error = false}) => messages.add(message);
    expect(payoutAccountSummary(state), 'بنك ظفار · 222222222');
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: Builder(
                builder: (context) =>
                    TextButton(key: const Key('open-payout'), onPressed: () => openPayoutAccount(context, state), child: const Text('open'))))));
    await tester.tap(find.byKey(const Key('open-payout')));
    await tester.pumpAndSettle();
    expect(find.text('الحساب المعتمد حاليًا'), findsOneWidget);
    expect(find.byKey(const Key('payout-pending')), findsNothing);

    await tester.scrollUntilVisible(find.byKey(const Key('payout-save')), 200, scrollable: find.byType(Scrollable).first);
    await tester.enterText(find.byKey(const Key('payout-number')), '12ab');
    await tester.tap(find.byKey(const Key('payout-save')));
    await tester.pumpAndSettle();
    expect(find.text('رقم الحساب البنكي يتكون من 6 إلى 20 رقمًا.'), findsOneWidget);
    expect(sent, isEmpty);

    await tester.enterText(find.byKey(const Key('payout-number')), '030123456789');
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const Key('payout-save')));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pumpAndSettle();
    expect(sent.single['account_number'], '030123456789');
    expect(messages, contains('أُرسل طلب تغيير الحساب للإدارة.'));
    expect(payoutAccountSummary(state), 'تغيير الحساب بانتظار موافقة الإدارة');
    await tester.tap(find.byKey(const Key('open-payout')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('payout-pending')), findsOneWidget);
    expect(find.text('تحديث الطلب', skipOffstage: false), findsOneWidget);
    state.dispose();
  });

  testWidgets('phone notifications can be turned off and on from the account', (tester) async {
    final data = bootstrap('owner');
    (data['user'] as Map)['push_enabled'] = true;
    final sent = <Map<String, dynamic>>[];
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        if (request.url.path == '/api/public-config') return json({'firebasePush': true});
        if (request.method == 'PUT' && request.url.path == '/api/account/push') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          sent.add(body);
          (data['user'] as Map)['push_enabled'] = body['enabled'];
          return json({'push_enabled': body['enabled']});
        }
        return request.url.path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    final messages = <String>[];
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    state.onMessage = (message, {error = false}) => messages.add(message);
    expect(PushSwitch.shown(state), isTrue);
    expect(state.pushEnabled, isTrue);
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: PushSwitch(state: state))));
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const Key('push-switch')));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pumpAndSettle();
    expect(sent, [
      {'enabled': false}
    ]);
    expect(state.pushEnabled, isFalse);
    expect(messages, contains('أُوقفت إشعارات الهاتف. تبقى ظاهرة في صفحة الإشعارات.'));
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const Key('push-switch')));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pumpAndSettle();
    expect(sent.last, {'enabled': true});
    expect(state.pushEnabled, isTrue);
    state.dispose();
  });

  testWidgets('services are grouped by provider like venues, filtered, and a provider page lists every option with reviews', (tester) async {
    final data = bootstrap('customer')
      ..['markets'] = [
        {
          'code': 'OM',
          'governorates': {
            'محافظة مسقط': ['مسقط'],
            'محافظة ظفار': ['صلالة']
          }
        },
      ]
      ..['providerServices'] = [
        {
          'id': 's1',
          'provider_id': 'p1',
          'provider_name': 'استوديو مسقط',
          'category': 'photography',
          'name': 'تصوير ساعتين',
          'price': 60,
          'start': '18:00',
          'end': '20:00',
          'cancellation_policy': 'deadline',
          'cancellation_days': 3
        },
        {
          'id': 's2',
          'provider_id': 'p1',
          'provider_name': 'استوديو مسقط',
          'category': 'photography',
          'name': 'ألبوم كامل',
          'price': 120,
          'start': '18:00',
          'end': '23:00',
          'cancellation_policy': 'non_refundable',
          'cancellation_days': 1
        },
        {
          'id': 's3',
          'provider_id': 'p2',
          'provider_name': 'عدسة صلالة',
          'category': 'photography',
          'name': 'تصوير',
          'price': 40,
          'start': '18:00',
          'end': '20:00',
          'cancellation_policy': 'non_refundable',
          'cancellation_days': 1
        },
      ]
      ..['serviceProviders'] = [
        {
          'id': 'p1',
          'name': 'استوديو مسقط',
          'bio': 'مصورون منذ عشر سنوات',
          'governorates': ['محافظة مسقط'],
          'rating': 4.5,
          'reviews': 1,
          'bookings_count': 7
        },
        {
          'id': 'p2',
          'name': 'عدسة صلالة',
          'bio': '',
          'governorates': ['محافظة ظفار'],
          'rating': 0,
          'reviews': 0,
          'bookings_count': 0
        },
      ]
      ..['serviceReviews'] = [
        {'id': 'r1', 'provider_id': 'p1', 'service_name': 'ألبوم كامل', 'rating': 5, 'message': 'تصوير رائع', 'customer': 'سارة', 'created_at': '2030-01-02'},
      ];
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async => request.url.path == '/api/bootstrap' ? json(data) : json({})),
    ));
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    final filters = ServiceFilters();
    expect(filters.apply(state).map((service) => service['id']), ['s1', 's2', 's3']);
    filters.governorate = 'محافظة ظفار';
    expect(filters.apply(state).map((service) => service['id']), ['s3']);
    filters
      ..governorate = ''
      ..sort = 'asc';
    expect(filters.apply(state).map((service) => service['id']), ['s3', 's1', 's2']);
    filters
      ..sort = 'rating'
      ..query = 'ألبوم';
    expect(filters.apply(state).map((service) => service['id']), ['s2']);

    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ServicesTab(state: state))));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('service-provider-p1-photography')), findsOneWidget);
    expect(find.byKey(const ValueKey('service-provider-p2-photography')), findsOneWidget);
    expect(find.text('تصوير ساعتين'), findsOneWidget, reason: 'the card lists the options without repeating the provider');

    await tester.tap(find.byKey(const ValueKey('service-provider-p1-photography')));
    await tester.pumpAndSettle();
    expect(find.text('مصورون منذ عشر سنوات'), findsOneWidget);
    expect(find.text('محافظة مسقط'), findsOneWidget);
    await tester.scrollUntilVisible(find.byKey(const ValueKey('book-service-s2')), 200,
        scrollable: find.descendant(of: find.byType(ServiceProviderPage), matching: find.byType(Scrollable)).first);
    expect(find.byKey(const ValueKey('book-service-s1')), findsOneWidget);
    expect(find.textContaining('قبل الموعد بـ3 أيام'), findsOneWidget);
    await tester.scrollUntilVisible(find.textContaining('تصوير رائع'), 200,
        scrollable: find.descendant(of: find.byType(ServiceProviderPage), matching: find.byType(Scrollable)).first);
    expect(find.textContaining('سارة'), findsOneWidget);
    state.dispose();
  });

  testWidgets('one box signs in with a phone number and a password, and sign-up asks for the number and an email', (tester) async {
    tester.view.physicalSize = const Size(900, 3000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final data = bootstrap('customer');
    final calls = <String, Map<String, dynamic>>{};
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        final path = request.url.path;
        if (path == '/api/public-config') return json({'passwordMinLength': 8, 'phoneSignup': true, 'whatsappCodes': true});
        if (request.method == 'POST') calls[path] = jsonDecode(request.body.isEmpty ? '{}' : request.body) as Map<String, dynamic>;
        if (path == '/api/auth/otp/request') return json({'sent': true, 'channel': 'phone', 'expires_in': 600});
        if (path == '/api/auth/otp/register') return json({'user': data['user'], 'csrf': 'token'}, status: 201);
        if (path == '/api/auth/login') return json({'user': data['user'], 'csrf': 'token'});
        return path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    await tester.pumpWidget(OnsApp(state: state, introDuration: Duration.zero));
    await tester.runAsync(state.start);
    await tester.pumpAndSettle();
    expect(find.text('رقم الهاتف (واتساب)'), findsNothing, reason: 'no choice of method any more');
    expect(find.text('رقم الهاتف أو البريد الإلكتروني'), findsOneWidget);
    expect(find.text('نسيت كلمة المرور؟'), findsOneWidget);

    // Sign-up: name, number, email and password; everyone starts as a customer.
    await tester.ensureVisible(find.text('ليس لديك حساب؟ أنشئ حسابًا'));
    await tester.tap(find.text('ليس لديك حساب؟ أنشئ حسابًا'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).first, 'سالم');
    await tester.enterText(find.byKey(const ValueKey('auth-phone')), '91234567');
    await tester.enterText(find.byKey(const ValueKey('auth-email')), 'salim@example.test');
    await tester.enterText(find.byKey(const ValueKey('auth-password')), 'Secret#Pass-2026');
    await tester.ensureVisible(find.text('إرسال رمز التحقق'));
    await tester.runAsync(() async {
      await tester.tap(find.text('إرسال رمز التحقق'));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pumpAndSettle();
    expect(calls['/api/auth/otp/request'], {'channel': 'phone', 'identifier': '+96891234567', 'purpose': 'register', 'role': '', 'email': 'salim@example.test'});
    await tester.enterText(find.byKey(const ValueKey('auth-code')), '123456');
    await tester.ensureVisible(find.text('إنشاء الحساب'));
    await tester.runAsync(() async {
      await tester.tap(find.text('إنشاء الحساب'));
      await Future<void>.delayed(const Duration(milliseconds: 100));
    });
    await tester.pumpAndSettle();
    expect(calls['/api/auth/otp/register'], {
      'channel': 'phone',
      'identifier': '+96891234567',
      'code': '123456',
      'name': 'سالم',
      'email': 'salim@example.test',
      'role': 'customer',
      'password': 'Secret#Pass-2026',
    });
    state.dispose();
  });

  testWidgets('a phone number signs in with its password, with no WhatsApp code', (tester) async {
    tester.view.physicalSize = const Size(900, 3000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final data = bootstrap('customer');
    final calls = <String, Map<String, dynamic>>{};
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        final path = request.url.path;
        if (path == '/api/public-config') return json({'passwordMinLength': 8, 'phoneSignup': true, 'whatsappCodes': true});
        if (request.method == 'POST') calls[path] = jsonDecode(request.body.isEmpty ? '{}' : request.body) as Map<String, dynamic>;
        if (path == '/api/auth/login') return json({'user': data['user'], 'csrf': 'token'});
        return path == '/api/bootstrap' ? json(data) : json({});
      }),
    ));
    await tester.pumpWidget(OnsApp(state: state, introDuration: Duration.zero));
    await tester.runAsync(state.start);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('auth-email')), '9123 4567');
    await tester.enterText(find.byKey(const ValueKey('auth-password')), 'Secret#Pass-2026');
    await tester.ensureVisible(find.text('دخول'));
    await tester.runAsync(() async {
      await tester.tap(find.text('دخول'));
      await Future<void>.delayed(const Duration(milliseconds: 100));
    });
    await tester.pumpAndSettle();
    expect(calls['/api/auth/login'], {'email': '+96891234567', 'password': 'Secret#Pass-2026'});
    expect(calls.containsKey('/api/auth/otp/request'), isFalse);
    expect(state.user, isNotNull);
    state.dispose();
  });

  testWidgets('signing up with a number that has an account says so and offers to recover the password', (tester) async {
    tester.view.physicalSize = const Size(900, 3000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final calls = <Map<String, dynamic>>[];
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        final path = request.url.path;
        if (path == '/api/public-config') return json({'passwordMinLength': 8, 'phoneSignup': true, 'whatsappCodes': true});
        if (path == '/api/auth/otp/request') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          calls.add(body);
          if (body['purpose'] == 'register') return json({'error': 'هذا الرقم موثّق في حساب آخر.', 'code': 'phone_exists'}, status: 409);
          return json({'sent': true, 'channel': 'phone', 'expires_in': 600});
        }
        return json({});
      }),
    ));
    await tester.pumpWidget(OnsApp(state: state, introDuration: Duration.zero));
    await tester.runAsync(state.start);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('ليس لديك حساب؟ أنشئ حسابًا'));
    await tester.tap(find.text('ليس لديك حساب؟ أنشئ حسابًا'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).first, 'سالم');
    await tester.enterText(find.byKey(const ValueKey('auth-phone')), '91234567');
    await tester.enterText(find.byKey(const ValueKey('auth-email')), 'salim@example.test');
    await tester.enterText(find.byKey(const ValueKey('auth-password')), 'Secret#Pass-2026');
    await tester.ensureVisible(find.text('إرسال رمز التحقق'));
    await tester.runAsync(() async {
      await tester.tap(find.text('إرسال رمز التحقق'));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pumpAndSettle();
    expect(calls.single['email'], 'salim@example.test');
    expect(find.textContaining('هذا الرقم مسجل لدينا بالفعل'), findsOneWidget);
    await tester.ensureVisible(find.text('نسيت كلمة المرور'));
    await tester.tap(find.text('نسيت كلمة المرور'));
    await tester.pumpAndSettle();
    expect(find.text('استعادة كلمة المرور'), findsOneWidget);
    await tester.ensureVisible(find.text('إرسال رمز التحقق'));
    await tester.runAsync(() async {
      await tester.tap(find.text('إرسال رمز التحقق'));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pumpAndSettle();
    expect(calls.last, {'channel': 'phone', 'identifier': '+96891234567', 'purpose': 'reset', 'role': ''});
    state.dispose();
  });
  testWidgets('an account verifies its phone number with a WhatsApp code from the settings', (tester) async {
    final data = bootstrap('customer');
    final calls = <String>[];
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        final path = request.url.path;
        if (path == '/api/public-config') return json({'whatsappCodes': true});
        if (path == '/api/auth/otp/request' || path == '/api/account/phone') calls.add('${request.method} $path ${request.body}');
        if (path == '/api/account/phone') {
          (data['user'] as Map)
            ..['phone'] = '+96891234567'
            ..['phone_verified'] = true;
          return json({'user': data['user']});
        }
        return path == '/api/bootstrap' ? json(data) : json({'sent': true});
      }),
    ));
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    expect(PhoneRow.shown(state), isTrue);
    await tester.pumpWidget(MaterialApp(home: PhoneVerifyPage(state: state)));
    await tester.enterText(find.byKey(const Key('phone-verify-number')), '81234567');
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const Key('phone-verify-send')));
      await Future<void>.delayed(const Duration(milliseconds: 20));
    });
    await tester.pumpAndSettle();
    expect(find.text('أدخل رقم هاتف عماني من 8 أرقام يبدأ بـ 7 أو 9.'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('phone-verify-number')), '91234567');
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const Key('phone-verify-send')));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('phone-verify-code')), '654321');
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const Key('phone-verify-save')));
      await Future<void>.delayed(const Duration(milliseconds: 100));
    });
    await tester.pumpAndSettle();
    expect(calls.first, contains('"purpose":"phone"'));
    expect(calls.last, 'PUT /api/account/phone {"phone":"+96891234567","code":"654321"}');
    expect(state.user?['phone_verified'], isTrue);
    state.dispose();
  });

  testWidgets('the contact page shows the visible social accounts as icons, and the about page shows the admin text', (tester) async {
    final data = bootstrap('customer')
      ..['contactInfo'] = {
        'emails': [],
        'phones': [],
        'whatsapp': '',
        'address': '',
        'hours': '',
        'form': false,
        'social': [
          {'key': 'instagram', 'url': 'https://instagram.com/ons', 'visible': true},
          {'key': 'tiktok', 'url': 'https://tiktok.com/@ons', 'visible': false},
          {'key': 'x', 'url': 'javascript:alert(1)', 'visible': true},
        ],
      }
      ..['socialPlatforms'] = [
        {'key': 'instagram', 'label': 'إنستغرام', 'label_en': 'Instagram'},
        {'key': 'x', 'label': 'إكس (تويتر)', 'label_en': 'X (Twitter)'},
        {'key': 'tiktok', 'label': 'تيك توك', 'label_en': 'TikTok'},
      ]
      ..['aboutPage'] = {
        'active': true,
        'title': 'قصتنا',
        'intro': 'بدأنا من مسقط.',
        'sections': [
          {'title': 'رؤيتنا', 'body': 'مناسبات أسهل للجميع'}
        ],
      };
    final state = AppState(OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async => request.url.path == '/api/bootstrap' ? json(data) : json({})),
    ));
    await tester.runAsync(() async {
      await state.start();
      await state.signedIn({'user': data['user']});
      state.setLanguage('ar');
    });
    await tester.pumpWidget(MaterialApp(home: ContactPage(state: state)));
    await tester.pumpAndSettle();
    expect(find.text('تابعنا'), findsOneWidget);
    expect(find.byKey(const ValueKey('social-instagram')), findsOneWidget);
    expect(find.byKey(const ValueKey('social-tiktok')), findsNothing, reason: 'hidden by the admin');
    expect(find.byKey(const ValueKey('social-x')), findsNothing, reason: 'only https links open');

    await tester.tap(find.text('من نحن'));
    await tester.pumpAndSettle();
    expect(find.text('قصتنا'), findsWidgets);
    expect(find.text('بدأنا من مسقط.'), findsOneWidget);
    expect(find.text('رؤيتنا'), findsOneWidget);
    expect(find.text('مناسبات أسهل للجميع'), findsOneWidget);
    state.dispose();
  });
}
