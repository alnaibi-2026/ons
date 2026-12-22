import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

/// Sends a request to the Ons server; the app's API client fills it in.
typedef PushRequest = Future<void> Function(String method, Map<String, dynamic> body);

/// Phone notifications through Firebase Cloud Messaging. The phone's token is given to the Ons
/// server, which sends notifications straight to Firebase: they arrive even when the app is closed.
/// Nothing here runs until the server says Firebase is set up on the hosting (firebasePush).
class PushService {
  static bool _ready = false;
  static bool _permitted = false;
  static String? _token;
  static String? _linked;
  static String? _userId;
  static PushRequest? _request;
  static StreamSubscription<String>? _refresh;

  static bool get available => _ready;
  static bool get permitted => _ready && _permitted;

  static bool get _supported => !kIsWeb && (defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS);

  /// [onMessage] runs when a notification arrives while the app is open, so the screen can refresh.
  static Future<void> setup(bool enabled, {required PushRequest request, VoidCallback? onMessage}) async {
    _request = request;
    if (_ready || !enabled || !_supported) return;
    try {
      await Firebase.initializeApp();
      final settings = await FirebaseMessaging.instance.getNotificationSettings();
      _permitted = _allowed(settings.authorizationStatus);
      FirebaseMessaging.onMessage.listen((_) => onMessage?.call());
      _ready = true;
    } catch (error) {
      debugPrint('Firebase setup failed: $error');
    }
  }

  static bool _allowed(AuthorizationStatus status) =>
      status == AuthorizationStatus.authorized || status == AuthorizationStatus.provisional;

  /// Gives this phone's token to the server for the signed-in account. Safe to call often.
  static Future<void> signIn(String userId) async {
    if (!_ready || userId.isEmpty) return;
    _userId = userId;
    try {
      // The token API is still the one Firebase's HTTP v1 send accepts for Android and iOS.
      // ignore: deprecated_member_use
      _token ??= await FirebaseMessaging.instance.getToken();
      // ignore: deprecated_member_use
      _refresh ??= FirebaseMessaging.instance.onTokenRefresh.listen((token) {
        _token = token;
        final user = _userId;
        if (user != null) unawaited(signIn(user));
      });
      final token = _token;
      if (token == null || _linked == '$userId:$token') return;
      await _request?.call('POST', {
        'token': token,
        'platform': defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android',
        'device': defaultTargetPlatform == TargetPlatform.iOS ? 'iPhone' : 'Android',
        'app_version': appVersion,
      });
      _linked = '$userId:$token';
    } catch (error) {
      debugPrint('Push registration failed: $error');
    }
  }

  /// Tells the server to stop sending to this phone. Call it before the session ends.
  static Future<void> signOut() async {
    final token = _token;
    _linked = null;
    _userId = null;
    if (!_ready || token == null) return;
    try {
      await _request?.call('DELETE', {'token': token});
    } catch (_) {}
  }

  /// Asks the phone for permission; false when the person refused it.
  static Future<bool> enable() async {
    if (!_ready) return false;
    try {
      final settings = await FirebaseMessaging.instance.requestPermission();
      _permitted = _allowed(settings.authorizationStatus);
      return _permitted;
    } catch (_) {
      return false;
    }
  }

  static Future<void> disable() => signOut();

  static const appVersion = '1.0.0';
}
