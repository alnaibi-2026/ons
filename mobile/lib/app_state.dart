import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'format.dart';
import 'i18n.dart' show runtimeEnglish;
import 'review_aspects.dart';
import 'push.dart';

/// Holds the signed-in user and the data the server returns for their role.
class AppState extends ChangeNotifier with WidgetsBindingObserver {
  AppState(this.api);

  final OnsApi api;
  bool ready = false;
  bool loading = false;
  Map<String, dynamic>? user;
  Map<String, dynamic> data = {};
  Map<String, dynamic> config = {};
  String? error;
  String _version = '';
  Timer? _poll;

  /// Booking ids whose payment page was opened; verified when the app resumes.
  final Set<String> pendingPayments = {};

  /// The page open in the side menu; empty means the workspace's first page.
  String page = '';
  void Function(String message, {bool error})? onMessage;

  String get role => text(user?['role']);
  bool get isGuest => user?['is_guest'] == true;

  /// Browse venues and services without an account, like the website's guest mode.
  Future<void> enterGuest() async {
    page = '';
    await api.clear();
    api.guest = true;
    try {
      await reload();
    } catch (_) {
      api.guest = false;
      rethrow;
    }
  }

  /// Leaves guest browsing for the sign-in screen.
  void leaveGuest() {
    api.guest = false;
    _signedOut();
  }
  List<String> get roles {
    final value = user?['roles'];
    if (value is List && value.isNotEmpty) return value.map((item) => '$item').toList();
    return role.isEmpty ? [] : [role];
  }

  bool get liveCard => data['thawaniCheckout'] == true || data['paymentMode'] == 'live';

  List<Map<String, dynamic>> get venues => listOf(data['venues']);
  List<Map<String, dynamic>> get bookings => listOf(data['bookings']);
  List<Map<String, dynamic>> get serviceBookings => listOf(data['serviceBookings']);
  List<Map<String, dynamic>> get services => listOf(data['providerServices']);
  List<Map<String, dynamic>> get notifications => listOf(data['notifications']);
  List<String> get favorites => (data['favorites'] as List? ?? []).map((item) => '$item').toList();
  List<Map<String, dynamic>> get ads => listOf(data['ads']);
  List<Map<String, dynamic>> get activeVenues => venues.where((venue) => venue['status'] == 'active').toList();
  int get unreadNotifications => notifications.where((item) => item['read'] != true).length;

  /// Venues picked for side-by-side comparison, up to three, as on the website.
  final List<String> compareIds = [];

  void toggleCompare(String id) {
    if (compareIds.remove(id)) {
      notifyListeners();
      return;
    }
    if (compareIds.length >= 3) {
      onMessage?.call('يمكن مقارنة ثلاث قاعات كحد أقصى.', error: true);
      return;
    }
    compareIds.add(id);
    notifyListeners();
  }

  void clearCompare() {
    compareIds.clear();
    notifyListeners();
  }

  /// The customer's preferred payment method and country, kept on this device like the website does.
  String paymentMethod = 'bank_card';
  String marketCode = 'OM';

  void setPaymentMethod(String value) {
    paymentMethod = value;
    notifyListeners();
    SharedPreferences.getInstance().then((preferences) => preferences.setString('ons_payment_method', value));
  }

  /// The app language, 'ar' or 'en', kept on this device.
  String get language => appLanguage;

  void setLanguage(String value) {
    appLanguage = value == 'en' ? 'en' : 'ar';
    notifyListeners();
    SharedPreferences.getInstance().then((preferences) => preferences.setString('ons_language', appLanguage));
  }

  void setMarket(String value) {
    marketCode = value;
    notifyListeners();
    SharedPreferences.getInstance().then((preferences) => preferences.setString('ons_market', value));
  }

  /// Shows in-app notification alerts; the customer can turn it off in settings.
  bool notificationAlerts = true;

  void setNotificationAlerts(bool value) {
    notificationAlerts = value;
    notifyListeners();
    SharedPreferences.getInstance().then((preferences) => preferences.setBool('ons_notification_alerts', value));
  }

  Future<void> start() async {
    WidgetsBinding.instance.addObserver(this);
    await api.restore();
    try {
      final preferences = await SharedPreferences.getInstance();
      notificationAlerts = preferences.getBool('ons_notification_alerts') ?? true;
      paymentMethod = preferences.getString('ons_payment_method') ?? 'bank_card';
      marketCode = preferences.getString('ons_market') ?? 'OM';
      appLanguage = preferences.getString('ons_language') == 'en' ? 'en' : 'ar';
    } catch (_) {}
    try {
      config = await api.get('/api/public-config');
    } catch (_) {}
    await _setupPush();
    if (api.hasSession) {
      try {
        await reload();
      } catch (_) {
        user = null;
      }
    }
    ready = true;
    notifyListeners();
  }

  Future<void> signedIn(Map<String, dynamic> result) async {
    page = '';
    user = Map<String, dynamic>.from(result['user'] as Map);
    await reload();
  }

  Future<void> reload() async {
    loading = true;
    notifyListeners();
    try {
      final result = await api.get('/api/bootstrap');
      final known = {for (final item in notifications) text(item['id'])};
      final hadData = data.isNotEmpty;
      data = result;
      runtimeEnglish
        ..clear()
        ..addAll({for (final item in listOf(result['facilities'])) if (text(item['name_en']).isNotEmpty) text(item['name']): text(item['name_en'])})
        ..addAll({for (final item in listOf(result['reviewCriteria'])) if (text(item['label_en']).isNotEmpty) text(item['label']): text(item['label_en'])});
      setReviewAspects(result['reviewCriteria']);
      final fresh = notifications.where((item) => item['read'] != true && !known.contains(text(item['id']))).toList();
      if (hadData && notificationAlerts && fresh.isNotEmpty) onMessage?.call('إشعار جديد: ${text(fresh.first['title'])}');
      applyCategoryTypes(result['providerCategoryTypes']);
      user = Map<String, dynamic>.from(result['user'] as Map);
      _version = text(result['version']);
      unawaited(_linkPhone());
      error = null;
      _startPolling();
    } on ApiError catch (failure) {
      if (failure.unauthorized) {
        _signedOut();
      } else {
        error = failure.message;
      }
      rethrow;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> _setupPush() => PushService.setup(
        config['firebasePush'] == true,
        request: (method, body) async {
          if (method == 'DELETE') {
            await api.delete('/api/account/push/devices', body);
          } else {
            await api.post('/api/account/push/devices', body);
          }
        },
        // A notification that arrives while the app is open: show it in the list straight away.
        onMessage: () => unawaited(reload().then((_) {}, onError: (_) {})),
      );

  bool get pushEnabled => !isGuest && user?['push_enabled'] != false;
  bool get pushAvailable => PushService.available && !isGuest;

  /// Links the phone after sign-in and asks for permission once, the first time.
  Future<void> _linkPhone() async {
    if (isGuest || !pushEnabled) return;
    // Firebase may have been set up on the hosting after the app opened: read the settings again.
    if (!PushService.available) {
      try {
        config = await api.get('/api/public-config');
      } catch (_) {}
      await _setupPush();
      if (!PushService.available) return;
      notifyListeners();
    }
    await PushService.signIn(text(user?['id']));
    try {
      final preferences = await SharedPreferences.getInstance();
      if (preferences.getBool('ons_push_asked_firebase') == true) return;
      await preferences.setBool('ons_push_asked_firebase', true);
      await PushService.enable();
      notifyListeners();
    } catch (_) {}
  }

  /// Turns phone notifications on or off for the account on every device.
  Future<void> setPush(bool enabled) async {
    if (enabled) {
      final granted = await PushService.enable();
      await PushService.signIn(text(user?['id']));
      if (!granted) {
        onMessage?.call('اسمح لتطبيق أنس بالإشعارات من إعدادات الهاتف لتصلك.', error: true);
      }
    }
    await api.put('/api/account/push', {'enabled': enabled});
    if (!enabled) await PushService.disable();
    user = {...?user, 'push_enabled': enabled};
    notifyListeners();
  }

  Future<void> switchRole(String next) async {
    page = '';
    final result = await api.post('/api/auth/role', {'role': next});
    user = Map<String, dynamic>.from(result['user'] as Map);
    await reload();
  }

  Future<void> logout() async {
    page = '';
    // Stop this phone's notifications while the session can still say so.
    await PushService.signOut();
    try {
      await api.post('/api/auth/logout');
    } catch (_) {}
    await api.clear();
    _signedOut();
  }

  void _signedOut() {
    _poll?.cancel();
    api.guest = false;
    user = null;
    data = {};
    _version = '';
    pendingPayments.clear();
    compareIds.clear();
    notifyListeners();
  }

  void _startPolling() {
    _poll?.cancel();
    _poll = Timer.periodic(const Duration(seconds: 20), (_) => checkForChanges());
  }

  Future<void> checkForChanges() async {
    if (user == null || loading || isGuest) return;
    try {
      final result = await api.get('/api/changes');
      final version = text(result['version']);
      if (version.isNotEmpty && version != _version) await reload();
    } on ApiError catch (failure) {
      if (failure.unauthorized) _signedOut();
    } catch (_) {}
  }

  /// Runs [action], then reloads. Returns false and reports the error on failure.
  Future<bool> act(Future<void> Function() action, {String? success}) async {
    try {
      await action();
      await reload();
      if (success != null) onMessage?.call(success);
      return true;
    } on ApiError catch (failure) {
      onMessage?.call(failure.message, error: true);
      return false;
    }
  }

  Future<void> verifyPendingPayments() async {
    if (pendingPayments.isEmpty || user == null) return;
    final ids = pendingPayments.toList();
    pendingPayments.clear();
    for (final key in ids) {
      final service = key.startsWith('service:');
      final package = key.startsWith('package:');
      final id = key.replaceFirst(RegExp('^(service|package):'), '');
      try {
        final collection = package ? 'package-orders' : service ? 'service-bookings' : 'bookings';
        final result = await api.post('/api/$collection/${Uri.encodeComponent(id)}/thawani-verify');
        final paid = result['paid'] == true;
        onMessage?.call(
          package
              ? (paid ? 'تم الدفع وتفعيل الباقة.' : 'لم يكتمل الدفع. يمكنك المحاولة مجددًا من صفحة الباقات.')
              : (paid ? 'اكتمل الدفع وتأكد الحجز.' : 'لم يكتمل الدفع. يمكنك المحاولة مجددًا من حجوزاتك.'),
          error: !paid,
        );
      } on ApiError catch (failure) {
        onMessage?.call(failure.message, error: true);
      }
    }
    try {
      await reload();
    } catch (_) {}
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      if (pendingPayments.isNotEmpty) {
        verifyPendingPayments();
      } else {
        checkForChanges();
      }
      if (user != null) _startPolling();
    } else if (state == AppLifecycleState.paused) {
      _poll?.cancel();
    }
  }

  @override
  void dispose() {
    _poll?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }
}
