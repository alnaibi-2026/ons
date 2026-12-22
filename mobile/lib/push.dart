import 'package:flutter/foundation.dart';
import 'package:onesignal_flutter/onesignal_flutter.dart';

/// Phone notifications through OneSignal. The app ID comes from the server's public settings,
/// so the app starts sending notifications as soon as OneSignal is set up on the hosting,
/// without a new version. Nothing here runs until that ID exists.
class PushService {
  static bool _ready = false;
  static String? _user;

  static bool get available => _ready;

  static bool get _supported => !kIsWeb && (defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS);

  static Future<void> setup(String appId) async {
    if (_ready || appId.isEmpty || !_supported) return;
    try {
      await OneSignal.initialize(appId);
      _ready = true;
    } catch (error) {
      debugPrint('OneSignal setup failed: $error');
    }
  }

  /// Links this phone to the account, so the server's notifications for it reach this device.
  static Future<void> signIn(String userId, String language) async {
    if (!_ready || userId.isEmpty) return;
    try {
      if (_user != userId) await OneSignal.login(userId);
      _user = userId;
      await OneSignal.User.setLanguage(language);
    } catch (error) {
      debugPrint('OneSignal login failed: $error');
    }
  }

  static Future<void> signOut() async {
    if (!_ready || _user == null) return;
    _user = null;
    try {
      await OneSignal.logout();
    } catch (_) {}
  }

  static bool get permitted => _ready && OneSignal.Notifications.permission;

  /// Asks the phone for permission and subscribes; false when the person refused it.
  static Future<bool> enable() async {
    if (!_ready) return false;
    try {
      final granted = await OneSignal.Notifications.requestPermission(true);
      await OneSignal.User.pushSubscription.optIn();
      return granted;
    } catch (_) {
      return false;
    }
  }

  static Future<void> disable() async {
    if (!_ready) return;
    try {
      await OneSignal.User.pushSubscription.optOut();
    } catch (_) {}
  }
}
