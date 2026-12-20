import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ons_mobile/api.dart';
import 'package:ons_mobile/app_state.dart';
import 'package:ons_mobile/format.dart';
import 'package:ons_mobile/legal_screen.dart';
import 'package:ons_mobile/main.dart';
import 'package:ons_mobile/partner_packages.dart';
import 'package:shared_preferences/shared_preferences.dart';

http.Response json(Object body, {int status = 200, Map<String, String> headers = const {}}) => http.Response.bytes(
      utf8.encode(jsonEncode(body)),
      status,
      headers: {'content-type': 'application/json; charset=utf-8', ...headers},
    );

Map<String, dynamic> bootstrap(String role) => {
      'user': {'id': 'u1', 'name': 'سالم', 'email': 'salem@example.com', 'role': role, 'roles': ['customer', 'owner']},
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
          'id': 'v1', 'name': 'قاعة اللؤلؤة', 'city': 'مسقط', 'capacity': 200, 'price': 300, 'deposit': 50, 'status': 'active',
          'owner_id': 'u1', 'booking_start': '17:00', 'booking_end': '23:00', 'market_code': 'OM', 'blocked_dates': <String>[],
          'instant_booking': true,
          'packages': [
            {'name': 'الأساسية', 'price': 300, 'includes': ['القاعة']}
          ],
        },
      ],
      'bookings': [
        {
          'id': 'RW-0001', 'venue': 'قاعة اللؤلؤة', 'venue_id': 'v1', 'owner_id': 'u1', 'customer_id': 'u2', 'customer': 'منى',
          'status': 'pending', 'date': '2027-01-10', 'start': '17:00', 'end': '23:00', 'guests': 100, 'total': 345, 'currency': 'OMR',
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
  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('keeps the session cookies and sends the CSRF token on changes', () async {
    final seen = <http.BaseRequest>[];
    final api = OnsApi(
      baseUrl: 'https://example.test',
      client: MockClient((request) async {
        seen.add(request);
        if (request.url.path == '/api/auth/login') {
          return json({'user': {'id': 'u1'}, 'csrf': 'token-1'}, headers: {
            'set-cookie': 'riwaq_session=abc%2F1; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800; Secure,'
                'riwaq_csrf=token-1; SameSite=Strict; Path=/; Max-Age=604800; Secure',
          });
        }
        if (request.url.path == '/api/auth/logout') {
          return json({'ok': true}, headers: {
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
    await tester.scrollUntilVisible(find.text('كيف أحجز قاعة عبر أنس؟'), 300, scrollable: find.byType(Scrollable).first);
    expect(find.text('لماذا الحجز من أنس؟'), findsOneWidget);
    expect(find.text('أحدث الإضافات'), findsOneWidget);
    expect(find.text('كيف تختار القاعة؟'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('منصة الحجز في عُمان'), -300, scrollable: find.byType(Scrollable).first);
    expect(find.text('حجوزاتي'), findsOneWidget);
    expect(find.text('الإعدادات'), findsOneWidget);
    await tester.ensureVisible(find.text('الإعدادات'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('الإعدادات'));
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
    expect(find.text('Settings'), findsOneWidget);
    expect(find.text('حجوزاتي'), findsNothing);
    expect(Directionality.of(tester.element(find.text('Settings'))), TextDirection.ltr);
    await tester.runAsync(() async => state.setLanguage('ar'));
    await tester.pumpAndSettle();
    expect(find.text('حجوزاتي'), findsOneWidget);

    await tester.runAsync(() => state.switchRole('owner'));
    await tester.pumpAndSettle();
    expect(find.text('لوحة التحكم'), findsNWidgets(2));
    expect(find.text('التقويم والمواعيد'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.menu));
    await tester.pumpAndSettle();
    expect(find.text('التقويم والمواعيد'), findsNWidgets(2));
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
        {'id': 'PKG-1', 'kind': 'ad', 'name': 'أعلى البحث أسبوع', 'description': '', 'placement': 'search_top', 'duration_days': 7, 'price': 12.5, 'active': true},
        {'id': 'PKG-2', 'kind': 'subscription', 'name': 'اشتراك شهري', 'description': '', 'placement': '', 'duration_days': 30, 'price': 20, 'active': true},
      ]
      ..['packageOrders'] = [
        {'id': 'PO-1', 'kind': 'ad', 'package_name': 'أعلى البحث أسبوع', 'venue_name': 'قاعة اللؤلؤة', 'price': 12.5, 'currency': 'OMR',
          'starts_on': '2026-12-20', 'ends_on': '2026-12-26', 'status': 'active', 'payment_status': 'paid', 'review_reason': '', 'can_renew': true},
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
    await tester.scrollUntilVisible(find.descendant(of: find.byType(Drawer), matching: find.text('الباقات والإعلانات')), 200, scrollable: find.descendant(of: find.byType(Drawer), matching: find.byType(Scrollable)).first);
    await tester.tap(find.descendant(of: find.byType(Drawer), matching: find.text('الباقات والإعلانات')));
    await tester.pumpAndSettle();
    expect(find.text('رسوم التسجيل'), findsOneWidget);
    expect(find.text('أعلى البحث أسبوع'), findsWidgets);
    expect(find.text('اشتراك شهري'), findsOneWidget);
    expect(find.text('اطلب'), findsNWidgets(2));
    await tester.scrollUntilVisible(find.textContaining('تعمل الآن'), 300, scrollable: find.descendant(of: find.byType(PartnerPackagesTab), matching: find.byType(Scrollable)).first);
    expect(find.textContaining('تعمل الآن'), findsOneWidget);
    expect(find.text('جدّد'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('استلام العروض عبر واتساب'), 300,
        scrollable: find.descendant(of: find.byType(PartnerPackagesTab), matching: find.byType(Scrollable)).first);
    expect(find.text('استلام العروض عبر واتساب'), findsOneWidget);
    state.dispose();
  });
}
