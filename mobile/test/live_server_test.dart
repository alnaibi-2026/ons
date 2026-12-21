// Runs the app's API layer against a real Ons server with sandbox payments.
// Skipped unless ONS_TEST_SERVER is given, for example:
//   flutter test test/live_server_test.dart \
//     --dart-define=ONS_TEST_SERVER=http://localhost:4300 \
//     --dart-define=ONS_TEST_OWNER_PASSWORD=<demo owner password from the server log>
// Never point it at the live site: it creates accounts and bookings.
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ons_mobile/api.dart';
import 'package:ons_mobile/format.dart';
import 'package:shared_preferences/shared_preferences.dart';

const server = String.fromEnvironment('ONS_TEST_SERVER');
const ownerPassword = String.fromEnvironment('ONS_TEST_OWNER_PASSWORD');

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });

  test('customer books, owner approves, customer pays and objects', () async {
    final customer = OnsApi(baseUrl: server);
    final email = 'app.${DateTime.now().millisecondsSinceEpoch}@example.test';
    final code = await customer.post('/api/auth/otp/request', {'channel': 'email', 'identifier': email, 'purpose': 'register', 'role': ''});
    expect(code['dev_code'], isNotNull, reason: 'the test server must run without a mail sender');
    await customer.post('/api/auth/otp/register', {
      'channel': 'email', 'identifier': email, 'code': code['dev_code'], 'name': 'عميل التطبيق', 'role': 'customer',
      'password': 'Correct-horse-42!',
    });
    expect(customer.hasSession, isTrue);

    final data = await customer.get('/api/bootstrap');
    expect(data['user']['role'], 'customer');
    final venue = listOf(data['venues']).firstWhere((item) => text(item['id']).startsWith('demo-hall-'));
    var day = DateTime.now().add(const Duration(days: 40));
    while ((await customer.get('/api/venues/${venue['id']}/availability?date=${isoDate(day)}'))['available'] != true) {
      day = day.add(const Duration(days: 1));
    }
    final created = await customer.post('/api/bookings', {
      'package': listOf(venue['packages']).first['name'], 'date': isoDate(day), 'guests': 50,
      'start': venue['booking_start'], 'end': venue['booking_end'], 'note': 'من التطبيق', 'venue_id': venue['id'],
      'deposit': numberOf(venue['deposit']), 'cancellation_policy': venue['cancellation_policy'],
      'cancellation_days': venue['cancellation_days'], 'cancellation_allowed': venue['cancellation_allowed'],
    });
    final id = created['booking']['id'];

    final owner = OnsApi(baseUrl: server);
    await owner.post('/api/auth/login', {'email': 'demo.owner@riwaq.local', 'password': ownerPassword});
    final ownerData = await owner.get('/api/bootstrap');
    expect(listOf(ownerData['bookings']).any((booking) => booking['id'] == id), isTrue);
    if (created['booking']['status'] == 'pending') await owner.post('/api/bookings/$id/approve');
    await owner.put('/api/venues/${venue['id']}/unavailable-dates', {'date': isoDate(day.add(const Duration(days: 1))), 'blocked': true});

    final before = (await customer.get('/api/changes'))['version'];
    await customer.post('/api/bookings/$id/pay', {'payment_method': 'digital_wallet'});
    expect((await customer.get('/api/changes'))['version'], isNot(before));
    final paid = listOf((await customer.get('/api/bootstrap'))['bookings']).firstWhere((booking) => booking['id'] == id);
    expect(paid['status'], 'confirmed');

    await expectLater(customer.post('/api/bookings/$id/dispute', {'reason': 'لم تبدأ المناسبة بعد'}), throwsA(isA<ApiError>()));
    await customer.post('/api/auth/logout');
    expect(customer.hasSession, isFalse);
    await expectLater(customer.get('/api/bootstrap'), throwsA(isA<ApiError>().having((error) => error.unauthorized, 'unauthorized', isTrue)));
  }, skip: server.isEmpty ? 'set ONS_TEST_SERVER to run against a test server' : false, timeout: const Timeout(Duration(minutes: 2)));
}
