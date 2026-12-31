import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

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
  final _phoneCode = TextEditingController();
  final _phone = TextEditingController();
  _Mode _mode = _Mode.login;
  bool _codeSent = false;
  // A phone sign-in code found no account: the same code finishes a new one.
  bool _finishing = false;
  bool _provingPhone = false;
  bool _busy = false;
  bool _hidden = true;
  String _error = '';
  bool _phoneExists = false;
  String _devCode = '';

  OnsApi get api => widget.state.api;
  Map<String, dynamic> get _config => widget.state.config;
  int get _minLength => (_config['passwordMinLength'] as num?)?.toInt() ?? 8;
  bool get _phoneSignup => _config['phoneSignup'] == true;
  bool get _phoneRequired => _config['phoneVerificationRequired'] == true;
  bool get _whatsappCodes => _config['whatsappCodes'] == true;
  /// Sign-up goes by phone whenever WhatsApp codes work. A reset goes by phone unless an email was typed to sign in.
  bool get _byPhone => _phoneSignup && switch (_mode) {
        _Mode.login => false,
        _Mode.register => true,
        _Mode.reset => !_email.text.contains('@'),
      };

  /// What was typed in the sign-in box, with a phone number sent in full.
  String get _signInIdentifier {
    final typed = _email.text.trim().replaceAll(RegExp(r'[\s-]'), '');
    return RegExp(r'^(\+?968)?[79]\d{7}$').hasMatch(typed) ? '+968${typed.substring(typed.length - 8)}' : _email.text.trim();
  }
  String get _phoneNumber => '+968${_phone.text.trim()}';

  @override
  void dispose() {
    for (final controller in [_name, _email, _password, _code, _phoneCode, _phone]) {
      controller.dispose();
    }
    super.dispose();
  }

  void _switch(_Mode mode) => setState(() {
        // A number typed to sign in carries over to a password reset by phone.
        if (mode == _Mode.reset && !_email.text.contains('@')) {
          final digits = _email.text.replaceAll(RegExp(r'\D'), '');
          if (digits.length >= 8) _phone.text = digits.substring(digits.length - 8);
        }
        _mode = mode;
        _phoneExists = false;
        _codeSent = false;
        _finishing = false;
        _provingPhone = false;
        _error = '';
        _devCode = '';
        _code.clear();
        _phoneCode.clear();
      });

  /// The registered number goes into the sign-in box, so signing in or recovering the password uses it.
  void _useNumber(_Mode mode) {
    _email.text = _phone.text.trim();
    _switch(mode);
  }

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

  Future<Map<String, dynamic>> _askCode(String channel, String identifier, String purpose) =>
      api.post('/api/auth/otp/request', {'channel': channel, 'identifier': identifier, 'purpose': purpose, 'role': ''});

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = '';
    });
    final email = _email.text.trim();
    try {
      if (_byPhone) {
        await _submitPhone();
        return;
      }
      switch (_mode) {
        case _Mode.login:
          final result = await api.post('/api/auth/login', {'email': _signInIdentifier, 'password': _password.text});
          await widget.state.signedIn(result);
        case _Mode.register || _Mode.reset:
          if (!_codeSent) {
            // An email sign-up with a phone number proves the number too, with a WhatsApp code.
            final prove = _mode == _Mode.register && _whatsappCodes && _phone.text.trim().isNotEmpty;
            if (prove) await _askCode('phone', _phoneNumber, 'phone');
            final result = await _askCode('email', email, _mode == _Mode.register ? 'register' : 'reset');
            setState(() {
              _codeSent = true;
              _provingPhone = prove;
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
              if (_phone.text.trim().isNotEmpty) 'phone': _phoneNumber,
              if (_provingPhone) 'phone_code': _phoneCode.text.trim(),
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
      setState(() {
        // A number that already has an account: say so, and offer to sign in or recover the password.
        _phoneExists = failure.code == 'phone_exists' && _byPhone && _mode == _Mode.register;
        _error = _phoneExists ? 'هذا الرقم مسجل لدينا بالفعل. سجّل الدخول به، أو استعد كلمة المرور إذا نسيتها.' : failure.message;
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Phone sign-in: the number and password, or a WhatsApp code. Phone sign-up: always a code.
  Future<void> _submitPhone() async {
    if (_mode == _Mode.reset) {
      if (!_codeSent) {
        await _askCode('phone', _phoneNumber, 'reset');
        setState(() => _codeSent = true);
        return;
      }
      await api.post('/api/auth/password/reset', {
        'channel': 'phone',
        'identifier': _phoneNumber,
        'code': _code.text.trim(),
        'new_password': _password.text,
      });
      if (!mounted) return;
      showMessage(context, 'تم تغيير كلمة المرور. سجّل الدخول الآن.');
      _switch(_Mode.login);
      return;
    }
    if (_mode == _Mode.login && !_codeSent && _password.text.isNotEmpty) {
      final result = await api.post('/api/auth/login', {'email': _phoneNumber, 'password': _password.text});
      await widget.state.signedIn(result);
      return;
    }
    if (!_codeSent) {
      await api.post('/api/auth/otp/request', {
        'channel': 'phone',
        'identifier': _phoneNumber,
        'purpose': _mode == _Mode.register ? 'register' : 'login',
        'role': '',
        if (_mode == _Mode.register) 'email': _email.text.trim(),
      });
      setState(() {
        _codeSent = true;
        _devCode = '';
      });
      return;
    }
    if (_mode == _Mode.login) {
      final result = await api.post('/api/auth/otp/verify', {'channel': 'phone', 'identifier': _phoneNumber, 'code': _code.text.trim()});
      if (result['new_account'] == true) {
        setState(() {
          _mode = _Mode.register;
          _finishing = true;
          _error = '';
        });
        if (mounted) showMessage(context, 'لا يوجد حساب بهذا الرقم. أكمل بياناتك لإنشاء حساب جديد.');
        return;
      }
      await widget.state.signedIn(result);
      return;
    }
    final result = await api.post('/api/auth/otp/register', {
      'channel': 'phone',
      'identifier': _phoneNumber,
      'code': _code.text.trim(),
      'name': _name.text.trim(),
      'email': _email.text.trim(),
      'role': 'customer',
      'password': _password.text,
    });
    await widget.state.signedIn(result);
  }

  Widget _emailField({required bool enabled, required bool required}) => TextFormField(
        key: const ValueKey('auth-email'),
        controller: _email,
        enabled: enabled,
        keyboardType: TextInputType.emailAddress,
        textDirection: TextDirection.ltr,
        autofillHints: const [AutofillHints.email],
        decoration: InputDecoration(
          labelText: _mode == _Mode.login && _phoneSignup ? 'رقم الهاتف أو البريد الإلكتروني' : required ? 'البريد الإلكتروني *' : 'البريد الإلكتروني',
        ),
        validator: (value) {
          final input = (value ?? '').trim();
          if (RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(input)) return null;
          if (_mode == _Mode.login && _phoneSignup && RegExp(r'^(\+?968)?[79]\d{7}$').hasMatch(input.replaceAll(RegExp(r'[\s-]'), ''))) return null;
          return _mode == _Mode.login && _phoneSignup ? 'أدخل رقم هاتفك أو بريدك' : 'أدخل بريدًا صحيحًا';
        },
      );

  String? _phoneError(String? value, {required bool required}) {
    final input = (value ?? '').trim();
    if (input.isEmpty) return required ? 'أدخل رقم هاتفك' : null;
    return RegExp(r'^[79]\d{7}$').hasMatch(input) ? null : 'أدخل 8 أرقام تبدأ بـ 7 أو 9';
  }

  Widget _phoneField({required bool required}) => TextFormField(
        key: const ValueKey('auth-phone'),
        controller: _phone,
        enabled: !_codeSent,
        keyboardType: TextInputType.phone,
        maxLength: 8,
        textDirection: TextDirection.ltr,
        autofillHints: const [AutofillHints.telephoneNumberNational],
        decoration: InputDecoration(
          labelText: tr(required ? 'رقم الهاتف العُماني *' : 'رقم الهاتف العُماني (اختياري)'),
          hintText: '9XXXXXXX',
          counterText: '',
          prefixText: '+968 ',
        ),
        validator: (value) => _phoneError(value, required: required),
      );

  Widget _codeField(TextEditingController controller, String label, Key key) => TextFormField(
        key: key,
        controller: controller,
        keyboardType: TextInputType.number,
        maxLength: 6,
        autofillHints: const [AutofillHints.oneTimeCode],
        decoration: InputDecoration(labelText: tr(label)),
        validator: (value) => RegExp(r'^\d{6}$').hasMatch((value ?? '').trim()) ? null : 'الرمز 6 أرقام',
      );

  @override
  Widget build(BuildContext context) {
    final phoneLogin = _byPhone && _mode == _Mode.login;
    final needsPassword = phoneLogin ? !_codeSent : _mode != _Mode.reset || _codeSent;
    final title = switch (_mode) {
      _Mode.login => 'تسجيل الدخول',
      _Mode.register => 'إنشاء حساب',
      _Mode.reset => 'استعادة كلمة المرور',
    };
    final action = switch (_mode) {
      _Mode.login => phoneLogin && !_codeSent ? 'متابعة' : 'دخول',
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
                    if (_mode == _Mode.register) ...[
                      TextFormField(
                        controller: _name,
                        enabled: !_codeSent || _finishing,
                        autofillHints: const [AutofillHints.name],
                        decoration: InputDecoration(labelText: tr('الاسم الكامل *')),
                        validator: (value) => (value ?? '').trim().length < 2 ? 'اكتب اسمك الكامل' : null,
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (_byPhone) ...[
                      _phoneField(required: true),
                      Text(tr('يصلك رمز التحقق على واتساب هذا الرقم.'), style: const TextStyle(color: muted, fontSize: 12)),
                      if (_mode == _Mode.register) ...[
                        const SizedBox(height: 12),
                        _emailField(enabled: !_codeSent || _finishing, required: true),
                      ],
                    ] else
                    _emailField(enabled: !_codeSent, required: _mode == _Mode.register),
                    if (_mode == _Mode.register && !_byPhone) ...[
                      const SizedBox(height: 12),
                      _phoneField(required: _phoneRequired),
                      if (_whatsappCodes)
                        Text(tr(_phoneRequired ? 'يصلك رمز على واتساب لتوثيق رقمك مع رمز البريد.' : 'إذا أضفت رقمك يصلك رمز على واتساب لتوثيقه.'),
                            style: const TextStyle(color: muted, fontSize: 12)),
                    ],
                    if (_codeSent && !_finishing) ...[
                      const SizedBox(height: 12),
                      Text(_byPhone ? 'أرسلنا رمزًا من 6 أرقام على واتساب إلى $_phoneNumber.' : 'أرسلنا رمزًا من 6 أرقام إلى ${_email.text.trim()}.',
                          style: const TextStyle(color: muted)),
                      if (_devCode.isNotEmpty) Text('رمز التجربة: $_devCode', style: const TextStyle(fontWeight: FontWeight.w700)),
                      const SizedBox(height: 8),
                      _codeField(_code, _provingPhone ? 'رمز البريد الإلكتروني' : 'رمز التحقق', const ValueKey('auth-code')),
                      if (_provingPhone) ...[
                        Text('وأرسلنا رمزًا آخر على واتساب إلى $_phoneNumber.', style: const TextStyle(color: muted)),
                        _codeField(_phoneCode, 'رمز واتساب', const ValueKey('auth-phone-code')),
                      ],
                    ],
                    if (needsPassword) ...[
                      const SizedBox(height: 12),
                      TextFormField(
                        key: const ValueKey('auth-password'),
                        controller: _password,
                        enabled: !(_mode == _Mode.register && _codeSent) || _finishing,
                        obscureText: _hidden,
                        autofillHints: [_mode == _Mode.login ? AutofillHints.password : AutofillHints.newPassword],
                        decoration: InputDecoration(
                          labelText: _mode == _Mode.reset ? 'كلمة المرور الجديدة' : _mode == _Mode.register ? 'كلمة المرور *' : phoneLogin ? 'كلمة المرور (اختياري)' : 'كلمة المرور',
                          helperText: phoneLogin
                              ? tr('اتركها فارغة ليصلك رمز على واتساب')
                              : _mode != _Mode.login
                                  ? tr(passwordRulesHint)
                                  : null,
                          helperMaxLines: 3,
                          suffixIcon: IconButton(
                            icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                            onPressed: () => setState(() => _hidden = !_hidden),
                          ),
                        ),
                        validator: (value) {
                          final input = value ?? '';
                          if (input.isEmpty) return phoneLogin ? null : 'أدخل كلمة المرور';
                          if (_mode != _Mode.login) return passwordRuleProblem(input, _minLength);
                          return null;
                        },
                      ),
                    ],
                    if (_error.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      Text(_error, style: const TextStyle(color: bad)),
                      if (_phoneExists)
                        Wrap(spacing: 8, children: [
                          OutlinedButton(onPressed: () => _useNumber(_Mode.login), child: const Text('تسجيل الدخول')),
                          FilledButton(onPressed: () => _useNumber(_Mode.reset), child: const Text('نسيت كلمة المرور')),
                        ]),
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
                      onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => LegalListPage(api: api, placement: 'signup'))),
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
