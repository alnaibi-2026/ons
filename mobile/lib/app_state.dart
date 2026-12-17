import 'dart:async';

import 'package:flutter/widgets.dart';

import 'api.dart';
import 'format.dart';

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
  void Function(String message, {bool error})? onMessage;

  String get role => text(user?['role']);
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

  Future<void> start() async {
    WidgetsBinding.instance.addObserver(this);
    await api.restore();
    try {
      config = await api.get('/api/public-config');
    } catch (_) {}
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
    user = Map<String, dynamic>.from(result['user'] as Map);
    await reload();
  }

  Future<void> reload() async {
    loading = true;
    notifyListeners();
    try {
      final result = await api.get('/api/bootstrap');
      data = result;
      applyCategoryTypes(result['providerCategoryTypes']);
      user = Map<String, dynamic>.from(result['user'] as Map);
      _version = text(result['version']);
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

  Future<void> switchRole(String next) async {
    final result = await api.post('/api/auth/role', {'role': next});
    user = Map<String, dynamic>.from(result['user'] as Map);
    await reload();
  }

  Future<void> logout() async {
    try {
      await api.post('/api/auth/logout');
    } catch (_) {}
    await api.clear();
    _signedOut();
  }

  void _signedOut() {
    _poll?.cancel();
    user = null;
    data = {};
    _version = '';
    pendingPayments.clear();
    notifyListeners();
  }

  void _startPolling() {
    _poll?.cancel();
    _poll = Timer.periodic(const Duration(seconds: 20), (_) => checkForChanges());
  }

  Future<void> checkForChanges() async {
    if (user == null || loading) return;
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
      final id = key.replaceFirst('service:', '');
      try {
        final result = await api.post(
          '/api/${service ? 'service-bookings' : 'bookings'}/${Uri.encodeComponent(id)}/thawani-verify',
        );
        onMessage?.call(
          result['paid'] == true ? 'اكتمل الدفع وتأكد الحجز.' : 'لم يكتمل الدفع. يمكنك المحاولة مجددًا من حجوزاتك.',
          error: result['paid'] != true,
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
