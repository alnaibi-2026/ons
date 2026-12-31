import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

const String apiBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: 'https://ons-booking.com');

class ApiError implements Exception {
  ApiError(this.message, {this.status = 0, this.code = ''});

  final String message;
  final int status;
  final String code;

  bool get unauthorized => status == 401;

  @override
  String toString() => message;
}

/// HTTP client for the Ons server. It keeps the session and CSRF cookies the
/// server sets, and sends the CSRF token with every request that changes data.
class OnsApi {
  OnsApi({http.Client? client, this.baseUrl = apiBaseUrl}) : _client = client ?? http.Client();

  static const _cookieNames = {'riwaq_session', 'riwaq_csrf'};
  static const _storageKey = 'ons_cookies';
  // The session is kept in the platform's encrypted store (Android Keystore, iOS Keychain).
  static const _secureStorage = FlutterSecureStorage();

  final http.Client _client;
  final String baseUrl;
  final Map<String, String> _cookies = {};
  String _csrf = '';

  bool get hasSession => _cookies.containsKey('riwaq_session');

  /// Guest browsing: the server answers public reads without an account and refuses changes.
  bool guest = false;

  Future<void> restore() async {
    final preferences = await SharedPreferences.getInstance();
    // Versions before the encrypted store kept the session in plain preferences: move it over once.
    final legacy = preferences.getString(_storageKey);
    final saved = await _readSecure() ?? legacy;
    if (saved == null) return;
    try {
      final values = Map<String, dynamic>.from(jsonDecode(saved) as Map);
      for (final entry in values.entries) {
        if (_cookieNames.contains(entry.key)) _cookies[entry.key] = '${entry.value}';
      }
      _csrf = _cookies['riwaq_csrf'] ?? '';
      if (legacy != null) await _save();
    } catch (_) {
      await _deleteSecure();
    }
    if (legacy != null) await preferences.remove(_storageKey);
  }

  Future<void> clear() async {
    _cookies.clear();
    _csrf = '';
    final preferences = await SharedPreferences.getInstance();
    await preferences.remove(_storageKey);
    await _deleteSecure();
  }

  Future<String?> _readSecure() async {
    try {
      return await _secureStorage.read(key: _storageKey);
    } catch (_) {
      return null;
    }
  }

  Future<void> _deleteSecure() async {
    try {
      await _secureStorage.delete(key: _storageKey);
    } catch (_) {}
  }

  String mediaUrl(String? path) {
    if (path == null || path.isEmpty) return '';
    if (path.startsWith('http://') || path.startsWith('https://')) return path;
    return '$baseUrl${path.startsWith('/') ? '' : '/'}$path';
  }

  Future<Map<String, dynamic>> get(String path) => _send('GET', path);

  Future<Map<String, dynamic>> post(String path, [Map<String, dynamic>? body]) =>
      _send('POST', path, body ?? const {});

  Future<Map<String, dynamic>> put(String path, Map<String, dynamic> body) => _send('PUT', path, body);

  Future<Map<String, dynamic>> patch(String path, Map<String, dynamic> body) => _send('PATCH', path, body);

  Future<Map<String, dynamic>> delete(String path, [Map<String, dynamic>? body]) =>
      _send('DELETE', path, body);

  Future<Map<String, dynamic>> _send(String method, String path, [Map<String, dynamic>? body]) async {
    final request = http.Request(method, Uri.parse('$baseUrl$path'));
    request.headers['Accept'] = 'application/json';
    request.headers['X-Ons-Client'] = 'mobile';
    if (guest) request.headers['X-Ons-Guest'] = '1';
    if (_cookies.isNotEmpty) {
      request.headers['Cookie'] = _cookies.entries.map((entry) => '${entry.key}=${entry.value}').join('; ');
    }
    if (method != 'GET' && _csrf.isNotEmpty) request.headers['X-CSRF-Token'] = _csrf;
    if (body != null) {
      request.headers['Content-Type'] = 'application/json; charset=utf-8';
      request.body = jsonEncode(body);
    }
    http.Response response;
    try {
      response = await http.Response.fromStream(
        await _client.send(request).timeout(const Duration(seconds: 30)),
      );
    } on TimeoutException {
      throw ApiError('انتهت مهلة الاتصال بالخادم. تحقق من الإنترنت وأعد المحاولة.');
    } catch (_) {
      throw ApiError('تعذر الاتصال بالخادم. تحقق من الإنترنت وأعد المحاولة.');
    }
    return _read(response);
  }

  /// Sends a file as the raw request body (a video), streamed from disk rather than held in memory.
  Future<Map<String, dynamic>> upload(String path, Stream<List<int>> bytes, int length, String contentType) async {
    final request = http.StreamedRequest('POST', Uri.parse('$baseUrl$path'));
    request.headers['Accept'] = 'application/json';
    request.headers['X-Ons-Client'] = 'mobile';
    request.headers['Content-Type'] = contentType;
    if (_cookies.isNotEmpty) {
      request.headers['Cookie'] = _cookies.entries.map((entry) => '${entry.key}=${entry.value}').join('; ');
    }
    if (_csrf.isNotEmpty) request.headers['X-CSRF-Token'] = _csrf;
    request.contentLength = length;
    bytes.listen(request.sink.add, onDone: request.sink.close, onError: request.sink.addError, cancelOnError: true);
    http.Response response;
    try {
      response = await http.Response.fromStream(await _client.send(request).timeout(const Duration(minutes: 10)));
    } on TimeoutException {
      throw ApiError('انتهت مهلة رفع الملف. تحقق من الإنترنت وأعد المحاولة.');
    } catch (_) {
      throw ApiError('تعذر رفع الملف. تحقق من الإنترنت وأعد المحاولة.');
    }
    return _read(response);
  }

  Future<Map<String, dynamic>> _read(http.Response response) async {
    await _storeCookies(response.headers['set-cookie']);
    Map<String, dynamic> data = {};
    if (response.body.isNotEmpty) {
      try {
        final decoded = jsonDecode(utf8.decode(response.bodyBytes));
        if (decoded is Map<String, dynamic>) data = decoded;
      } catch (_) {
        if (response.statusCode < 400) throw ApiError('استجابة غير متوقعة من الخادم.', status: response.statusCode);
      }
    }
    if (response.statusCode >= 400) {
      if (response.statusCode == 401) await clear();
      throw ApiError(
        '${data['error'] ?? 'تعذر إكمال الطلب (${response.statusCode}).'}',
        status: response.statusCode,
        code: '${data['code'] ?? ''}',
      );
    }
    final csrf = data['csrf'];
    if (csrf is String && csrf.isNotEmpty) {
      _csrf = csrf;
      _cookies['riwaq_csrf'] = csrf;
      await _save();
    }
    return data;
  }

  Future<void> _storeCookies(String? header) async {
    if (header == null || header.isEmpty) return;
    var changed = false;
    // The http package joins several Set-Cookie headers with commas.
    for (final match in RegExp(r'(?:^|,)\s*(riwaq_session|riwaq_csrf)=([^;,]*)([^,]*)').allMatches(header)) {
      final name = match.group(1)!;
      final value = match.group(2)!;
      final attributes = match.group(3)!.toLowerCase();
      final expired = value.isEmpty || attributes.contains('max-age=0') || attributes.contains('1970');
      if (expired) {
        changed = _cookies.remove(name) != null || changed;
      } else if (_cookies[name] != value) {
        _cookies[name] = value;
        changed = true;
      }
    }
    _csrf = _cookies['riwaq_csrf'] ?? '';
    if (changed) await _save();
  }

  /// If the encrypted store is unavailable the session lives in memory only, never in plain storage.
  Future<void> _save() async {
    try {
      await _secureStorage.write(key: _storageKey, value: jsonEncode(_cookies));
    } catch (_) {}
  }
}
