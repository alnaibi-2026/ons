import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

/// A country the platform runs in: its dialing code, the number of local digits and the digits a mobile number starts with.
class PhoneCountry {
  const PhoneCountry({required this.country, required this.name, required this.dial, required this.length, required this.starts});

  factory PhoneCountry.fromJson(Map<String, dynamic> json) => PhoneCountry(
        country: '${json['country'] ?? ''}',
        name: '${json['name'] ?? ''}',
        dial: '${json['dial'] ?? ''}',
        length: (json['length'] as num?)?.toInt() ?? 8,
        starts: '${json['starts'] ?? ''}',
      );

  final String country;
  final String name;
  final String dial;
  final int length;
  final String starts;

  bool fits(String digits) => RegExp('^[$starts]\\d{${length - 1}}\$').hasMatch(digits);

  /// What to type, in words.
  String get hint => 'أدخل رقم هاتف صحيحًا من $length أرقام يبدأ بـ ${starts.split('').join(' أو ')}.';

  String get sample => '${starts.isEmpty ? '' : starts[0]}${'X' * (length - 1)}';
}

const omanPhoneCountry = PhoneCountry(country: 'OM', name: 'سلطنة عُمان', dial: '968', length: 8, starts: '79');

/// The countries switched on in the markets settings, from the public settings; Oman alone when none came.
List<PhoneCountry> phoneCountries(Map<String, dynamic> config) {
  final raw = config['phoneCountries'];
  final list = raw is List ? raw.whereType<Map>().map((item) => PhoneCountry.fromJson(Map<String, dynamic>.from(item))).where((item) => item.dial.isNotEmpty).toList() : <PhoneCountry>[];
  return list.isEmpty ? const [omanPhoneCountry] : list;
}

/// A number typed in the sign-in box, in full form; null when it is not a phone number of an active country.
String? typedPhone(String value, List<PhoneCountry> countries) {
  final typed = value.trim().replaceAll(RegExp(r'[\s-]'), '');
  final digits = typed.replaceFirst(RegExp(r'^(\+|00)'), '');
  if (!RegExp(r'^\d+$').hasMatch(digits)) return null;
  for (final country in countries) {
    if (digits.startsWith(country.dial) && country.fits(digits.substring(country.dial.length))) return '+$digits';
  }
  for (final country in countries) {
    if (country.fits(digits)) return '+${country.dial}$digits';
  }
  return null;
}

/// A full number split into its country and local digits, for filling a phone box.
(PhoneCountry, String) splitPhone(String phone, List<PhoneCountry> countries) {
  for (final country in countries) {
    if (phone.startsWith('+${country.dial}')) return (country, phone.substring(country.dial.length + 1));
  }
  return (countries.first, phone.replaceFirst(RegExp(r'^\+'), ''));
}

/// A phone box: the dialing code (a list when several countries are on) and the local digits.
class PhoneField extends StatelessWidget {
  const PhoneField({
    super.key,
    required this.controller,
    required this.dial,
    required this.countries,
    required this.label,
    this.required = true,
    this.enabled = true,
    this.helper,
  });

  final TextEditingController controller;
  final ValueNotifier<String> dial;
  final List<PhoneCountry> countries;
  final String label;
  final bool required;
  final bool enabled;
  final String? helper;

  PhoneCountry get _country => countries.firstWhere((item) => item.dial == dial.value, orElse: () => countries.first);

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<String>(
        valueListenable: dial,
        builder: (context, _, __) {
          final country = _country;
          final longest = countries.map((item) => item.length).reduce((a, b) => a > b ? a : b);
          return TextFormField(
            controller: controller,
            enabled: enabled,
            keyboardType: TextInputType.phone,
            maxLength: longest,
            textDirection: TextDirection.ltr,
            autofillHints: const [AutofillHints.telephoneNumberNational],
            decoration: InputDecoration(
              labelText: tr(label),
              hintText: country.sample,
              helperText: helper == null ? null : tr(helper!),
              counterText: '',
              prefixIcon: countries.length > 1
                  ? Padding(
                      padding: const EdgeInsetsDirectional.only(start: 8),
                      child: DropdownButtonHideUnderline(
                        child: DropdownButton<String>(
                          key: const ValueKey('phone-dial'),
                          value: country.dial,
                          onChanged: enabled ? (value) => dial.value = value ?? countries.first.dial : null,
                          items: [for (final item in countries) DropdownMenuItem(value: item.dial, child: Text('+${item.dial}', textDirection: TextDirection.ltr))],
                        ),
                      ),
                    )
                  : null,
              prefixText: countries.length > 1 ? null : '+${country.dial} ',
            ),
            validator: (value) {
              final input = (value ?? '').trim();
              if (input.isEmpty) return required ? tr('أدخل رقم هاتفك') : null;
              return country.fits(input) ? null : tr(country.hint);
            },
          );
        },
      );
}
