import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'format.dart';
import 'phone_rules.dart';
import 'widgets.dart';

/// The account's email, or its phone number for accounts made with a phone (their address is a placeholder).
String accountContact(Map<String, dynamic> user) {
  final email = text(user['email']);
  return RegExp(r'@phone\.invalid$').hasMatch(email) ? text(user['phone']) : email;
}

/// The account's email or phone, and under it its numbers to quote to support (C-10001, H-20001, S-30001).
String accountSummary(Map<String, dynamic> user) {
  final codes = (user['codes'] is Map ? (user['codes'] as Map).values : const []).map(text).where((code) => code.isNotEmpty).join(' · ');
  return [accountContact(user), codes].where((part) => part.isNotEmpty).join('\n');
}

/// A settings row for the phone number: shown once WhatsApp codes work on the server.
class PhoneRow extends StatelessWidget {
  const PhoneRow({super.key, required this.state});

  final AppState state;

  static bool shown(AppState state) => !state.isGuest && state.config['whatsappCodes'] == true;

  @override
  Widget build(BuildContext context) {
    final user = state.user ?? const {};
    final phone = text(user['phone']);
    final verified = user['phone_verified'] == true;
    return ListTile(
      key: const Key('phone-row'),
      leading: Icon(verified ? Icons.verified_outlined : Icons.phone_iphone_outlined, color: verified ? good : null),
      title: const Text('رقم الهاتف'),
      subtitle: Text(phone.isEmpty
          ? tr('أضف رقمك ووثّقه برمز واتساب')
          : '$phone · ${tr(verified ? 'موثّق · اضغط لتغييره' : 'غير موثّق · اضغط لتوثيقه برمز واتساب')}'),
      trailing: const Icon(Icons.chevron_left),
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => PhoneVerifyPage(state: state))),
    );
  }
}

/// Proves the account's phone number with a code sent on WhatsApp: first the number, then the code.
class PhoneVerifyPage extends StatefulWidget {
  const PhoneVerifyPage({super.key, required this.state});

  final AppState state;

  @override
  State<PhoneVerifyPage> createState() => _PhoneVerifyPageState();
}

class _PhoneVerifyPageState extends State<PhoneVerifyPage> {
  late final List<PhoneCountry> _countries = phoneCountries(widget.state.config);
  late final (PhoneCountry, String) _current = text(widget.state.user?['phone']).isEmpty
      ? (_countries.first, '')
      : splitPhone(text(widget.state.user?['phone']), _countries);
  late final _phone = TextEditingController(text: _current.$2);
  late final _dial = ValueNotifier<String>(_current.$1.dial);
  final _code = TextEditingController();
  bool _sent = false;
  bool _busy = false;
  String _error = '';

  String get _number => '+${_dial.value}${_phone.text.trim()}';
  PhoneCountry get _country => _countries.firstWhere((item) => item.dial == _dial.value, orElse: () => _countries.first);

  @override
  void dispose() {
    _phone.dispose();
    _dial.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await action();
    } on ApiError catch (failure) {
      if (mounted) setState(() => _error = failure.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _send() => _run(() async {
        if (!_country.fits(_phone.text.trim())) {
          setState(() => _error = _country.hint);
          return;
        }
        await widget.state.api.post('/api/auth/otp/request', {'channel': 'phone', 'identifier': _number, 'purpose': 'phone'});
        setState(() => _sent = true);
      });

  Future<void> _verify() => _run(() async {
        if (!RegExp(r'^\d{6}$').hasMatch(_code.text.trim())) {
          setState(() => _error = 'الرمز 6 أرقام');
          return;
        }
        final result = await widget.state.api.put('/api/account/phone', {'phone': _number, 'code': _code.text.trim()});
        widget.state.user = {...?widget.state.user, ...Map<String, dynamic>.from(result['user'] as Map)};
        await widget.state.act(() async {}, success: 'تم توثيق رقم هاتفك.');
        if (mounted) Navigator.pop(context);
      });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('توثيق رقم الهاتف')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text('يصلك رمز من 6 أرقام على واتساب. الرقم الموثّق تستطيع الدخول به بدل البريد.', style: TextStyle(color: muted)),
          const SizedBox(height: 16),
          PhoneField(
            key: const Key('phone-verify-number'),
            controller: _phone,
            dial: _dial,
            countries: _countries,
            label: 'رقم الهاتف *',
            enabled: !_sent && !_busy,
          ),
          if (_sent) ...[
            const SizedBox(height: 8),
            Text('أرسلنا رمزًا من 6 أرقام على واتساب إلى $_number.', style: const TextStyle(color: muted)),
            const SizedBox(height: 8),
            TextField(
              key: const Key('phone-verify-code'),
              controller: _code,
              keyboardType: TextInputType.number,
              maxLength: 6,
              autofillHints: const [AutofillHints.oneTimeCode],
              decoration: InputDecoration(labelText: tr('رمز التحقق')),
            ),
          ],
          if (_error.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(_error, style: const TextStyle(color: bad)),
          ],
          const SizedBox(height: 16),
          FilledButton(
            key: Key(_sent ? 'phone-verify-save' : 'phone-verify-send'),
            onPressed: _busy ? null : (_sent ? _verify : _send),
            child: Text(_sent ? 'توثيق' : 'إرسال الرمز'),
          ),
          if (_sent)
            TextButton(
              onPressed: _busy ? null : () => setState(() {
                _sent = false;
                _code.clear();
              }),
              child: const Text('تغيير الرقم'),
            ),
        ],
      ),
    );
  }
}
