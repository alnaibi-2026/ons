import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'format.dart';

const brand = Color(0xFF59172E);
const brandDeep = Color(0xFF350B1B);
const gold = Color(0xFFC89B68);
const goldSoft = Color(0xFFF6EADD);
const canvas = Color(0xFFFAF6F4);
const ink = Color(0xFF38252D);
const muted = Color(0xFF83777A);
const line = Color(0xFFEEE3E1);
const good = Color(0xFF36816A);

/// The deposit is shown to the customer but paid in cash to the venue owner, outside the platform.
const cashDepositNote = 'يُدفع التأمين نقدًا لصاحب القاعة، ولا يدخل في مبلغ الحجز.';
const bad = Color(0xFFBF6059);

ThemeData onsTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: brand, primary: brand, secondary: gold, surface: Colors.white);
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: canvas,
    appBarTheme: const AppBarTheme(backgroundColor: canvas, foregroundColor: ink, elevation: 0, centerTitle: false),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: line)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: line)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: line)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: brand,
        minimumSize: const Size(48, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: brand,
        minimumSize: const Size(48, 44),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
    navigationBarTheme: const NavigationBarThemeData(backgroundColor: Colors.white, indicatorColor: goldSoft),
    chipTheme: const ChipThemeData(selectedColor: goldSoft, checkmarkColor: brand, side: BorderSide(color: line)),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: SegmentedButton.styleFrom(selectedBackgroundColor: goldSoft, selectedForegroundColor: brand),
    ),
  );
}

void showMessage(BuildContext context, String message, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message), backgroundColor: error ? bad : brandDeep));
}

class StatusChip extends StatelessWidget {
  const StatusChip(this.status, {super.key, this.label});

  /// A venue booking's status; a bank transfer whose receipt waits for the owner says so instead of «awaiting payment».
  factory StatusChip.booking(Map<String, dynamic> booking) => StatusChip(text(booking['status']),
      label: receiptUnderReview(booking) ? 'الإيصال قيد المراجعة' : null);

  final String status;
  final String? label;

  @override
  Widget build(BuildContext context) {
    final color = switch (status) {
      'confirmed' => good,
      'rejected' || 'cancelled' => bad,
      'awaiting_payment' => const Color(0xFFA0681E),
      _ => muted,
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(20)),
      child: Text(label ?? statusLabel(status), style: TextStyle(color: color, fontWeight: FontWeight.w600, fontSize: 12)),
    );
  }
}

class InfoRow extends StatelessWidget {
  const InfoRow(this.label, this.value, {super.key, this.strong = false});

  final String label;
  final String value;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: Text(label, style: const TextStyle(color: muted))),
          const SizedBox(width: 12),
          Flexible(
            child: Text(value,
                textAlign: TextAlign.end,
                style: TextStyle(color: ink, fontWeight: strong ? FontWeight.w700 : FontWeight.w500)),
          ),
        ],
      ),
    );
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState(this.title, {super.key, this.detail = '', this.icon = Icons.inbox_outlined});

  final String title;
  final String detail;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 24),
      child: Column(
        children: [
          Icon(icon, size: 44, color: gold),
          const SizedBox(height: 12),
          Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16), textAlign: TextAlign.center),
          if (detail.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(detail, style: const TextStyle(color: muted), textAlign: TextAlign.center),
          ],
        ],
      ),
    );
  }
}

class NetImage extends StatelessWidget {
  const NetImage(this.api, this.path, {super.key, this.height = 170});

  final OnsApi api;
  final String? path;
  final double height;

  @override
  Widget build(BuildContext context) {
    final url = api.mediaUrl(path);
    final placeholder = Container(
      height: height,
      color: goldSoft,
      alignment: Alignment.center,
      child: const Icon(Icons.apartment_rounded, color: gold, size: 48),
    );
    if (url.isEmpty) return placeholder;
    return Image.network(url, height: height, width: double.infinity, fit: BoxFit.cover, errorBuilder: (_, __, ___) => placeholder);
  }
}

Future<bool> confirmDialog(BuildContext context, String title, String body, {String action = 'تأكيد', bool danger = false}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(body),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('تراجع')),
        FilledButton(
          style: danger ? FilledButton.styleFrom(backgroundColor: bad) : null,
          onPressed: () => Navigator.pop(context, true),
          child: Text(action),
        ),
      ],
    ),
  );
  return result == true;
}

/// What a new password needs; the server checks the same rules and also refuses easy runs, repeats and common words.
const passwordRulesHint = 'حرف إنجليزي كبير وصغير ورقم ورمز مثل ! @ #، بدون تسلسل مثل 1234 أو اسمك';

/// The first thing missing from a new password, or null when it meets the rules the app can check.
String? passwordRuleProblem(String input, int minimum) {
  if (input.length < minimum) return '${tr('كلمة المرور')} $minimum ${tr(minimum > 10 ? 'حرفًا على الأقل' : 'أحرف على الأقل')}';
  final missing = <String>[
    if (!RegExp('[A-Z]').hasMatch(input)) 'حرف إنجليزي كبير',
    if (!RegExp('[a-z]').hasMatch(input)) 'حرف إنجليزي صغير',
    if (!RegExp(r'\d').hasMatch(input)) 'رقم',
    if (!RegExp(r'[!-/:-@\[-`{-~]').hasMatch(input)) 'رمز مثل ! @ #',
  ];
  return missing.isEmpty ? null : '${tr('ينقصها:')} ${missing.map(tr).join('، ')}';
}

class FieldSpec {
  const FieldSpec(this.key, this.label,
      {this.initial = '',
      this.number = false,
      this.lines = 1,
      this.required = true,
      this.minLength = 0,
      this.hint = '',
      this.secret = false,
      this.newPassword = false});

  final String key;
  final String label;
  final String initial;
  final bool number;
  final int lines;
  final bool required;
  final int minLength;
  final String hint;

  /// Hides what is typed, for passwords.
  final bool secret;

  /// A password being chosen: hidden, with the rules shown under it and checked before sending.
  final bool newPassword;
}

/// A dialog with text fields. Returns the values, or null when cancelled.
Future<Map<String, String>?> formDialog(BuildContext context, String title, List<FieldSpec> fields,
    {String action = 'حفظ', String note = ''}) {
  final controllers = {for (final field in fields) field.key: TextEditingController(text: field.initial)};
  final formKey = GlobalKey<FormState>();
  return showDialog<Map<String, String>>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Form(
        key: formKey,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (note.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(note, style: const TextStyle(color: muted))),
              for (final field in fields)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: TextFormField(
                    controller: controllers[field.key],
                    maxLines: field.secret || field.newPassword ? 1 : field.lines,
                    obscureText: field.secret || field.newPassword,
                    enableSuggestions: !field.secret && !field.newPassword,
                    autocorrect: !field.secret && !field.newPassword,
                    keyboardType: field.number ? const TextInputType.numberWithOptions(decimal: true) : null,
                    decoration: InputDecoration(
                      labelText: field.label,
                      hintText: field.hint.isEmpty ? null : field.hint,
                      helperText: field.newPassword ? tr(passwordRulesHint) : null,
                      helperMaxLines: 3,
                    ),
                    validator: (value) {
                      final input = (value ?? '').trim();
                      if (field.required && input.isEmpty) return 'هذا الحقل مطلوب';
                      if (field.newPassword && input.isNotEmpty) {
                        final problem = passwordRuleProblem(value ?? '', field.minLength);
                        if (problem != null) return problem;
                      }
                      if (input.isNotEmpty && input.length < field.minLength) return 'اكتب ${field.minLength} أحرف على الأقل';
                      if (field.number && input.isNotEmpty && double.tryParse(input) == null) return 'أدخل رقمًا صحيحًا';
                      return null;
                    },
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('إلغاء')),
        FilledButton(
          onPressed: () {
            if (!formKey.currentState!.validate()) return;
            Navigator.pop(context, {for (final entry in controllers.entries) entry.key: entry.value.text.trim()});
          },
          child: Text(action),
        ),
      ],
    ),
  );
}

class SectionTitle extends StatelessWidget {
  const SectionTitle(this.title, {super.key});

  final String title;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 18, 4, 8),
        child: Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: ink)),
      );
}

class BalanceCard extends StatelessWidget {
  const BalanceCard({super.key, required this.title, required this.rows});

  final String title;
  final List<(String, dynamic)> rows;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
            const Divider(height: 20),
            for (final (index, row) in rows.indexed) InfoRow(row.$1, money(row.$2), strong: index == rows.length - 1),
          ],
        ),
      ),
    );
  }
}
