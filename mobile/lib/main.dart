import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

const String apiBaseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: 'https://alaq.site',
);

void main() {
  runApp(const OnsApp());
}

class OnsApi {
  final String baseUrl;
  String? _sessionCookie;
  String? _csrf;

  OnsApi(this.baseUrl);

  Future<void> restoreSession() async {
    final preferences = await SharedPreferences.getInstance();
    _sessionCookie = preferences.getString('ons_session_cookie');
    _csrf = preferences.getString('ons_csrf');
  }

  Future<void> saveSession(http.Response response) async {
    final setCookie = response.headers['set-cookie'];
    if (setCookie != null) {
      _sessionCookie = setCookie.split(';').first;
      final csrfMatch = RegExp(r'riwaq_(?:public|admin)_csrf=([^;]+)')
          .firstMatch(setCookie);
      if (csrfMatch != null) _csrf = Uri.decodeComponent(csrfMatch.group(1)!);
      final preferences = await SharedPreferences.getInstance();
      await preferences.setString('ons_session_cookie', _sessionCookie!);
      if (_csrf != null) await preferences.setString('ons_csrf', _csrf!);
    }
  }

  Future<Map<String, dynamic>> request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? body,
  }) async {
    final uri = Uri.parse('$baseUrl$path');
    final headers = <String, String>{'Accept': 'application/json'};
    if (_sessionCookie != null) headers['Cookie'] = _sessionCookie!;
    if (body != null) headers['Content-Type'] = 'application/json';
    if (method != 'GET' && _csrf != null) headers['X-CSRF-Token'] = _csrf!;
    final response = switch (method) {
      'POST' => await http.post(
        uri,
        headers: headers,
        body: body == null ? null : jsonEncode(body),
      ),
      'PUT' => await http.put(
        uri,
        headers: headers,
        body: body == null ? null : jsonEncode(body),
      ),
      'DELETE' => await http.delete(uri, headers: headers),
      _ => await http.get(uri, headers: headers),
    };
    await saveSession(response);
    Map<String, dynamic> data = {};
    if (response.body.isNotEmpty) {
      data = jsonDecode(response.body) as Map<String, dynamic>;
    }
    if (response.statusCode >= 400) {
      throw Exception(data['error']?.toString() ?? 'تعذر إكمال الطلب');
    }
    return data;
  }

  Future<void> clearSession() async {
    _sessionCookie = null;
    _csrf = null;
    final preferences = await SharedPreferences.getInstance();
    await preferences.remove('ons_session_cookie');
    await preferences.remove('ons_csrf');
  }
}

class OnsApp extends StatelessWidget {
  const OnsApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'أنس',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF59172E),
          brightness: Brightness.light,
        ),
        scaffoldBackgroundColor: const Color(0xFFFAF6F4),
        appBarTheme: const AppBarTheme(
          backgroundColor: Color(0xFF350B1B),
          foregroundColor: Colors.white,
          centerTitle: true,
        ),
      ),
      home: const LoginPage(),
    );
  }
}

class LoginPage extends StatefulWidget {
  const LoginPage({super.key});

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final OnsApi api = OnsApi(apiBaseUrl);
  final emailController = TextEditingController();
  final passwordController = TextEditingController();
  bool loading = false;
  String? error;

  @override
  void initState() {
    super.initState();
    _restore();
  }

  Future<void> _restore() async {
    await api.restoreSession();
    try {
      await api.request('/api/auth/me');
      if (!mounted) return;
      Navigator.of(
        context,
      ).pushReplacement(MaterialPageRoute(builder: (_) => HomePage(api: api)));
    } catch (_) {}
  }

  Future<void> _login({bool demo = false, String role = 'customer'}) async {
    setState(() {
      loading = true;
      error = null;
    });
    try {
      if (demo) {
        await api.request(
          '/api/auth/demo-login',
          method: 'POST',
          body: {'role': role},
        );
      } else {
        await api.request(
          '/api/auth/login',
          method: 'POST',
          body: {
            'email': emailController.text.trim(),
            'password': passwordController.text,
          },
        );
      }
      if (!mounted) return;
      Navigator.of(
        context,
      ).pushReplacement(MaterialPageRoute(builder: (_) => HomePage(api: api)));
    } catch (e) {
      setState(() => error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 430),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Icon(
                    Icons.favorite,
                    size: 72,
                    color: Color(0xFF59172E),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'أنس',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 36, fontWeight: FontWeight.bold),
                  ),
                  const Text(
                    'لكل مناسبة، مكان يليق بها',
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 32),
                  TextField(
                    controller: emailController,
                    keyboardType: TextInputType.emailAddress,
                    textDirection: TextDirection.ltr,
                    decoration: const InputDecoration(
                      labelText: 'البريد الإلكتروني',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: passwordController,
                    obscureText: true,
                    textDirection: TextDirection.ltr,
                    decoration: const InputDecoration(
                      labelText: 'كلمة المرور',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  if (error != null) ...[
                    const SizedBox(height: 12),
                    Text(
                      error!,
                      style: const TextStyle(color: Colors.red),
                      textAlign: TextAlign.center,
                    ),
                  ],
                  const SizedBox(height: 16),
                  FilledButton(
                    onPressed: loading ? null : () => _login(),
                    child: loading
                        ? const SizedBox(
                            height: 20,
                            width: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Text('تسجيل الدخول'),
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton(
                    onPressed: loading
                        ? null
                        : () => _login(demo: true, role: 'customer'),
                    child: const Text('دخول عميل تجريبي'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class HomePage extends StatefulWidget {
  final OnsApi api;
  const HomePage({super.key, required this.api});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  int index = 0;
  Map<String, dynamic>? data;
  bool loading = true;
  String? error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final bootstrap = await widget.api.request('/api/bootstrap');
      setState(() => data = bootstrap);
    } catch (e) {
      setState(() => error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _logout() async {
    await widget.api.request('/api/auth/logout', method: 'POST');
    await widget.api.clearSession();
    if (!mounted) return;
    Navigator.of(context)
        .pushReplacement(MaterialPageRoute(builder: (_) => const LoginPage()));
  }

  @override
  Widget build(BuildContext context) {
    final user = data?['user'] as Map<String, dynamic>?;
    final venues = (data?['venues'] as List<dynamic>? ?? [])
        .where((item) => item['status'] == 'active')
        .toList();
    final bookings = data?['bookings'] as List<dynamic>? ?? [];
    return Scaffold(
      appBar: AppBar(
        title: Text(index == 0 ? 'اكتشف القاعات' : 'حجوزاتي'),
        actions: [
          IconButton(
            onPressed: _logout,
            icon: const Icon(Icons.logout),
            tooltip: 'تسجيل الخروج',
          ),
        ],
      ),
      body: loading
          ? const Center(child: CircularProgressIndicator())
          : error != null
          ? Center(child: Text(error!, textAlign: TextAlign.center))
          : index == 0
          ? RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  Text(
                    'مرحبًا ${user?['name'] ?? ''}',
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  const SizedBox(height: 12),
                  if (venues.isEmpty)
                    const Card(
                      child: Padding(
                        padding: EdgeInsets.all(20),
                        child: Text('لا توجد قاعات متاحة حاليًا'),
                      ),
                    ),
                  for (final venue in venues)
                    Card(
                      margin: const EdgeInsets.only(bottom: 12),
                      child: ListTile(
                        title: Text(venue['name'].toString()),
                        subtitle: Text(
                          '${venue['city']} · حتى ${venue['capacity']} ضيف',
                        ),
                        trailing: Text(
                          '${venue['price']} ر.ع.',
                          textDirection: TextDirection.ltr,
                        ),
                      ),
                    ),
                ],
              ),
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  if (bookings.isEmpty)
                    const Card(
                      child: Padding(
                        padding: EdgeInsets.all(20),
                        child: Text('لا توجد حجوزات بعد'),
                      ),
                    ),
                  for (final booking in bookings)
                    Card(
                      margin: const EdgeInsets.only(bottom: 12),
                      child: ListTile(
                        title: Text(booking['venue'].toString()),
                        subtitle: Text(
                          '${booking['date']} · ${booking['status']}',
                        ),
                        trailing: Text(
                          '${booking['total']} ر.ع.',
                          textDirection: TextDirection.ltr,
                        ),
                      ),
                    ),
                ],
              ),
            ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: index,
        onDestinationSelected: (value) => setState(() => index = value),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.search), label: 'البحث'),
          NavigationDestination(
            icon: Icon(Icons.receipt_long),
            label: 'حجوزاتي',
          ),
        ],
      ),
    );
  }
}
