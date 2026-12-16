import 'dart:convert';
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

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

  bool get hasSession => _sessionCookie != null;

  Future<void> restoreSession() async {
    final preferences = await SharedPreferences.getInstance();
    _sessionCookie = preferences.getString('ons_session_cookie');
    _csrf = preferences.getString('ons_csrf');
  }

  Future<void> saveSession(http.Response response) async {
    final setCookie = response.headers['set-cookie'];
    if (setCookie != null) {
      _sessionCookie = setCookie.split(';').first;
      final csrfMatch =
          RegExp(r'riwaq_(?:public|admin)_csrf=([^;]+)').firstMatch(setCookie);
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
    if (_sessionCookie != null) {
      headers['Cookie'] = _sessionCookie!;
    } else if (method == 'GET') {
      headers['X-Ons-Guest'] = '1';
    }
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
  bool showWelcome = true;
  String accountRole = 'customer';
  String? error;

  @override
  void initState() {
    super.initState();
    _restore();
    Timer(const Duration(seconds: 1), () {
      if (mounted) setState(() => showWelcome = false);
    });
  }

  Future<void> _restore() async {
    await api.restoreSession();
    try {
      if (!api.hasSession) return;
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
            'role': accountRole,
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
    if (showWelcome) {
      return const Scaffold(
        backgroundColor: Color(0xFF350B1B),
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.favorite, size: 86, color: Colors.white),
              SizedBox(height: 16),
              Text('أنس',
                  style: TextStyle(
                      fontSize: 40,
                      fontWeight: FontWeight.bold,
                      color: Colors.white)),
              SizedBox(height: 8),
              Text('لكل مناسبة، مكان يليق بها',
                  style: TextStyle(color: Colors.white70)),
            ],
          ),
        ),
      );
    }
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
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    value: accountRole,
                    decoration: const InputDecoration(
                      labelText: 'نوع الحساب',
                      border: OutlineInputBorder(),
                    ),
                    items: const [
                      DropdownMenuItem(
                          value: 'customer', child: Text('مستخدم عادي')),
                      DropdownMenuItem(
                          value: 'provider', child: Text('مقدم خدمة')),
                      DropdownMenuItem(
                          value: 'owner', child: Text('صاحب قاعة')),
                    ],
                    onChanged: loading
                        ? null
                        : (value) {
                            if (value != null) {
                              setState(() => accountRole = value);
                            }
                          },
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
                        : accountRole == 'customer'
                            ? () async {
                                await api.clearSession();
                                if (!context.mounted) return;
                                Navigator.of(context).pushReplacement(
                                  MaterialPageRoute(
                                    builder: (_) => HomePage(api: api),
                                  ),
                                );
                              }
                            : null,
                    child: const Text('الدخول كضيف'),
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
    if (widget.api.hasSession) {
      await widget.api.request('/api/auth/logout', method: 'POST');
    }
    await widget.api.clearSession();
    if (!mounted) return;
    Navigator.of(context)
        .pushReplacement(MaterialPageRoute(builder: (_) => const LoginPage()));
  }

  Future<void> _openBooking(Map<String, dynamic> booking) async {
    await showModalBottomSheet<void>(
      context: context,
      builder: (sheetContext) {
        final status = booking['status'].toString();
        final paymentStatus = booking['payment_status'].toString();
        return Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                booking['venue'].toString(),
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 8),
              Text('${booking['date']} · $status'),
              Text('الدفع: $paymentStatus'),
              Text('الإجمالي: ${booking['total']} ر.ع.'),
              if (status == 'confirmed' && paymentStatus == 'paid') ...[
                const SizedBox(height: 12),
                TextButton.icon(
                  onPressed: () async {
                    Map<String, dynamic>? venue;
                    for (final item
                        in data?['venues'] as List<dynamic>? ?? []) {
                      if (item['id'] == booking['venue_id']) {
                        venue = Map<String, dynamic>.from(item);
                        break;
                      }
                    }
                    final latitude =
                        booking['venue_latitude'] ?? venue?['latitude'];
                    final longitude =
                        booking['venue_longitude'] ?? venue?['longitude'];
                    if (latitude == null || longitude == null) return;
                    await launchUrl(
                      Uri.parse(
                        'https://www.google.com/maps/dir/?api=1&destination=$latitude,$longitude',
                      ),
                      mode: LaunchMode.externalApplication,
                    );
                  },
                  icon: const Icon(Icons.location_on),
                  label: const Text('فتح موقع القاعة'),
                ),
              ],
              if (status == 'awaiting_payment') ...[
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () async {
                    try {
                      if (data?['thawaniCheckout'] == true) {
                        final checkout = await widget.api.request(
                          '/api/bookings/${booking['id']}/thawani-checkout',
                          method: 'POST',
                          body: {},
                        );
                        if (checkout['url'] != null) {
                          await launchUrl(
                            Uri.parse(checkout['url'].toString()),
                            mode: LaunchMode.externalApplication,
                          );
                        }
                        if (!sheetContext.mounted) return;
                        Navigator.of(sheetContext).pop();
                        _load();
                        return;
                      }
                      await widget.api.request(
                        '/api/bookings/${booking['id']}/pay',
                        method: 'POST',
                        body: {},
                      );
                      if (!sheetContext.mounted) return;
                      Navigator.of(sheetContext).pop();
                      _load();
                    } catch (e) {
                      if (!sheetContext.mounted) return;
                      ScaffoldMessenger.of(sheetContext).showSnackBar(
                        SnackBar(
                          content: Text(
                            e.toString().replaceFirst('Exception: ', ''),
                          ),
                        ),
                      );
                    }
                  },
                  child: const Text('الدفع التجريبي'),
                ),
              ],
              if (status == 'pending' || status == 'awaiting_payment') ...[
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: () async {
                    try {
                      await widget.api.request(
                        '/api/bookings/${booking['id']}/cancel',
                        method: 'POST',
                        body: {},
                      );
                      if (!sheetContext.mounted) return;
                      Navigator.of(sheetContext).pop();
                      await _load();
                    } catch (e) {
                      if (!sheetContext.mounted) return;
                      ScaffoldMessenger.of(sheetContext).showSnackBar(
                        SnackBar(
                          content: Text(
                            e.toString().replaceFirst('Exception: ', ''),
                          ),
                        ),
                      );
                    }
                  },
                  child: const Text('إلغاء الحجز'),
                ),
              ],
            ],
          ),
        );
      },
    );
  }

  Future<void> _openVenue(Map<String, dynamic> venue) async {
    final packages = (venue['packages'] as List<dynamic>? ?? []);
    String selectedPackage = packages.isNotEmpty
        ? packages.first['name'].toString()
        : 'الباقة الأساسية';
    final capacity = (venue['capacity'] as num).toInt();
    final guestsController = TextEditingController(text: '1');
    DateTime selectedDate = DateTime.now().add(const Duration(days: 1));
    final noteController = TextEditingController();

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) {
        return StatefulBuilder(
          builder: (context, setSheetState) {
            final latitude = venue['latitude'];
            final longitude = venue['longitude'];
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(context).viewInsets.bottom + 20,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      venue['name'].toString(),
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    const SizedBox(height: 6),
                    Text('${venue['city']} · حتى ${venue['capacity']} ضيف'),
                    const SizedBox(height: 16),
                    if (packages.isNotEmpty)
                      DropdownButtonFormField<String>(
                        value: selectedPackage,
                        decoration: const InputDecoration(
                          labelText: 'الباقة',
                          border: OutlineInputBorder(),
                        ),
                        items: packages
                            .map(
                              (item) => DropdownMenuItem<String>(
                                value: item['name'].toString(),
                                child: Text(item['name'].toString()),
                              ),
                            )
                            .toList(),
                        onChanged: (value) {
                          if (value != null) {
                            setSheetState(() => selectedPackage = value);
                          }
                        },
                      ),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed: () async {
                        final picked = await showDatePicker(
                          context: context,
                          initialDate: selectedDate,
                          firstDate: DateTime.now().add(const Duration(days: 1)),
                          lastDate: DateTime.now().add(
                            const Duration(days: 365),
                          ),
                        );
                        if (picked != null) {
                          setSheetState(() => selectedDate = picked);
                        }
                      },
                      icon: const Icon(Icons.calendar_month),
                      label: Text(
                        '${selectedDate.year}-${selectedDate.month.toString().padLeft(2, '0')}-${selectedDate.day.toString().padLeft(2, '0')}',
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: guestsController,
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(
                        labelText: 'عدد الضيوف (حتى $capacity)',
                        border: const OutlineInputBorder(),
                      ),
                    ),
                    if ((venue['deposit'] as num? ?? 0) > 0) ...[
                      const SizedBox(height: 12),
                      Text('مبلغ التأمين: ${venue['deposit']} ر.ع.'),
                    ],
                    const SizedBox(height: 12),
                    Text(
                      venue['cancellation_allowed'] == false
                          ? 'الإلغاء غير متاح لهذا الحجز.'
                          : venue['cancellation_policy'] == 'deadline'
                              ? 'يُسترد الإيجار عند الإلغاء قبل الموعد بـ${venue['cancellation_days']} أيام على الأقل.'
                              : 'الإيجار غير قابل للاسترداد بعد الدفع.',
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: noteController,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: 'ملاحظات',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    if (latitude != null && longitude != null) ...[
                      const SizedBox(height: 12),
                      TextButton.icon(
                        onPressed: () async {
                          final uri = Uri.parse(
                            'https://www.google.com/maps/dir/?api=1&destination=$latitude,$longitude',
                          );
                          await launchUrl(
                            uri,
                            mode: LaunchMode.externalApplication,
                          );
                        },
                        icon: const Icon(Icons.location_on),
                        label: const Text('الموقع الدقيق'),
                      ),
                    ],
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: () async {
                        try {
                          final guests = int.tryParse(guestsController.text.trim());
                          if (guests == null || guests < 1 || guests > capacity) {
                            throw Exception('أدخل عدد ضيوف بين 1 و$capacity');
                          }
                          final date =
                              '${selectedDate.year}-${selectedDate.month.toString().padLeft(2, '0')}-${selectedDate.day.toString().padLeft(2, '0')}';
                          await widget.api.request(
                            '/api/bookings',
                            method: 'POST',
                            body: {
                              'venue_id': venue['id'],
                              'date': date,
                              'guests': guests,
                              'package': selectedPackage,
                              'deposit': venue['deposit'] ?? 0,
                              'cancellation_policy': venue['cancellation_policy'],
                              'cancellation_days': venue['cancellation_days'],
                              'cancellation_allowed': venue['cancellation_allowed'],
                              'note': noteController.text.trim(),
                            },
                          );
                          if (!sheetContext.mounted) return;
                          ScaffoldMessenger.of(sheetContext).showSnackBar(
                            const SnackBar(content: Text('تم إرسال طلب الحجز')),
                          );
                          Navigator.of(sheetContext).pop();
                          _load();
                        } catch (e) {
                          if (!sheetContext.mounted) return;
                          ScaffoldMessenger.of(sheetContext).showSnackBar(
                            SnackBar(
                              content: Text(
                                e.toString().replaceFirst('Exception: ', ''),
                              ),
                            ),
                          );
                        }
                      },
                      child: const Text('إرسال طلب الحجز'),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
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
                                onTap: () => _openVenue(
                                  venue is Map<String, dynamic>
                                      ? venue
                                      : Map<String, dynamic>.from(venue),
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
                                onTap: () => _openBooking(
                                  booking is Map<String, dynamic>
                                      ? booking
                                      : Map<String, dynamic>.from(booking),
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
