import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'app_state.dart';
import 'legal_screen.dart';
import 'widgets.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key, required this.state});

  final AppState state;

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

enum _Mode { login, register, reset }

class _AuthScreenState extends State<AuthScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  _Mode _mode = _Mode.login;
  bool _codeSent = false;
  bool _busy = false;
  bool _hidden = true;
  String _error = '';
  String _devCode = '';

  OnsApi get api => widget.state.api;
  int get _minLength => (widget.state.config['passwordMinLength'] as num?)?.toInt() ?? 8;

  @override
  void dispose() {
    for (final controller in [_name, _email, _password, _code]) {
      controller.dispose();
    }
    super.dispose();
  }

  void _switch(_Mode mode) => setState(() {
        _mode = mode;
        _codeSent = false;
        _error = '';
        _devCode = '';
        _code.clear();
      });

  /// Browse venues and services without an account; booking asks to sign in.
  Future<void> _enterGuest() async {
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await widget.state.enterGuest();
    } on ApiError catch (failure) {
      if (mounted) setState(() => _error = failure.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = '';
    });
    final email = _email.text.trim();
    try {
      switch (_mode) {
        case _Mode.login:
          final result = await api.post('/api/auth/login', {'email': email, 'password': _password.text});
          await widget.state.signedIn(result);
        case _Mode.register || _Mode.reset:
          if (!_codeSent) {
            final result = await api.post('/api/auth/otp/request', {
              'channel': 'email',
              'identifier': email,
              'purpose': _mode == _Mode.register ? 'register' : 'reset',
              'role': '',
            });
            setState(() {
              _codeSent = true;
              _devCode = '${result['dev_code'] ?? ''}';
            });
            break;
          }
          if (_mode == _Mode.register) {
            final result = await api.post('/api/auth/otp/register', {
              'channel': 'email',
              'identifier': email,
              'code': _code.text.trim(),
              'name': _name.text.trim(),
              'role': 'customer',
              'password': _password.text,
            });
            await widget.state.signedIn(result);
          } else {
            await api.post('/api/auth/password/reset', {
              'identifier': email,
              'code': _code.text.trim(),
              'new_password': _password.text,
            });
            if (!mounted) return;
            showMessage(context, 'تم تغيير كلمة المرور. سجّل الدخول الآن.');
            _switch(_Mode.login);
          }
      }
    } on ApiError catch (failure) {
      setState(() => _error = failure.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final needsPassword = _mode == _Mode.login || _codeSent;
    final title = switch (_mode) {
      _Mode.login => 'تسجيل الدخول',
      _Mode.register => 'إنشاء حساب',
      _Mode.reset => 'استعادة كلمة المرور',
    };
    final action = switch (_mode) {
      _Mode.login => 'دخول',
      _Mode.register => _codeSent ? 'إنشاء الحساب' : 'إرسال رمز التحقق',
      _Mode.reset => _codeSent ? 'تغيير كلمة المرور' : 'إرسال رمز التحقق',
    };
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Form(
                key: _form,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // Same brand mark and greeting as the website's sign-in page.
                    Center(
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(22),
                        child: Image.asset('assets/images/brand-mark.jpg', width: 96, height: 96, fit: BoxFit.cover),
                      ),
                    ),
                    const SizedBox(height: 12),
                    const Text('مرحبًا بك في أنس', textAlign: TextAlign.center, style: TextStyle(fontSize: 26, fontWeight: FontWeight.w900, color: brand)),
                    const Text('لكل مناسبة، مكان يليق بها', textAlign: TextAlign.center, style: TextStyle(color: muted)),
                    const SizedBox(height: 28),
                    Text(title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 16),
                    if (_mode == _Mode.register && !_codeSent) ...[
                      TextFormField(
                        controller: _name,
                        decoration: const InputDecoration(labelText: 'الاسم'),
                        validator: (value) => (value ?? '').trim().length < 2 ? 'اكتب اسمك' : null,
                      ),
                      const SizedBox(height: 12),
                    ],
                    TextFormField(
                      controller: _email,
                      enabled: !_codeSent,
                      keyboardType: TextInputType.emailAddress,
                      textDirection: TextDirection.ltr,
                      autofillHints: const [AutofillHints.email],
                      decoration: const InputDecoration(labelText: 'البريد الإلكتروني'),
                      validator: (value) => RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch((value ?? '').trim()) ? null : 'أدخل بريدًا صحيحًا',
                    ),
                    if (_codeSent) ...[
                      const SizedBox(height: 12),
                      Text('أرسلنا رمزًا من 6 أرقام إلى ${_email.text.trim()}.', style: const TextStyle(color: muted)),
                      if (_devCode.isNotEmpty) Text('رمز التجربة: $_devCode', style: const TextStyle(fontWeight: FontWeight.w700)),
                      const SizedBox(height: 8),
                      TextFormField(
                        controller: _code,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        autofillHints: const [AutofillHints.oneTimeCode],
                        decoration: const InputDecoration(labelText: 'رمز التحقق'),
                        validator: (value) => RegExp(r'^\d{6}$').hasMatch((value ?? '').trim()) ? null : 'الرمز 6 أرقام',
                      ),
                    ],
                    if (needsPassword) ...[
                      const SizedBox(height: 12),
                      TextFormField(
                        controller: _password,
                        obscureText: _hidden,
                        autofillHints: [_mode == _Mode.login ? AutofillHints.password : AutofillHints.newPassword],
                        decoration: InputDecoration(
                          labelText: _mode == _Mode.reset ? 'كلمة المرور الجديدة' : 'كلمة المرور',
                          suffixIcon: IconButton(
                            icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                            onPressed: () => setState(() => _hidden = !_hidden),
                          ),
                        ),
                        validator: (value) {
                          final input = value ?? '';
                          if (input.isEmpty) return 'أدخل كلمة المرور';
                          if (_mode != _Mode.login && input.length < _minLength) return 'كلمة المرور $_minLength أحرف على الأقل';
                          return null;
                        },
                      ),
                    ],
                    if (_error.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      Text(_error, style: const TextStyle(color: bad)),
                    ],
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _busy ? null : _submit,
                      child: _busy
                          ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                          : Text(action),
                    ),
                    const SizedBox(height: 12),
                    if (_mode == _Mode.login) ...[
                      TextButton(onPressed: () => _switch(_Mode.register), child: const Text('ليس لديك حساب؟ أنشئ حسابًا')),
                      TextButton(onPressed: () => _switch(_Mode.reset), child: const Text('نسيت كلمة المرور؟')),
                      const SizedBox(height: 4),
                      OutlinedButton.icon(
                        onPressed: _busy ? null : _enterGuest,
                        icon: const Icon(Icons.travel_explore_rounded),
                        label: const Text('الدخول كضيف'),
                      ),
                    ] else
                      TextButton(onPressed: () => _switch(_Mode.login), child: const Text('لديك حساب؟ سجّل الدخول')),
                    const SizedBox(height: 8),
                    TextButton(
                      onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => LegalListPage(api: api))),
                      child: const Text('بالمتابعة فإنك توافق على الشروط وسياسة الخصوصية'),
                    ),
                    const Text(
                      'أصحاب القاعات ومقدمو الخدمات يسجلون الدخول بحساباتهم المعتمدة نفسها.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: muted, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
