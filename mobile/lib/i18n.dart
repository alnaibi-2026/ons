import 'package:material_ui/material_ui.dart' as material;
import 'package:material_ui/material_ui.dart' hide Text;

import 'format.dart';
import 'i18n_en.dart';

/// Templates for strings built with values, matched after the exact dictionary.
final List<(RegExp, String)> _patterns = [
  (RegExp(r'^باقي على الموعد (-?\d+) أيام، والاسترداد مسموح فقط قبله بـ(\d+) أيام على الأقل\.$'), r'$1 days are left, and refunds are allowed only at least $2 days before.'),
  (RegExp(r'^يسمح بالإلغاء واسترداد المبلغ قبل الموعد بـ(\d+) أيام$'), r'Refundable if cancelled $1 days before'),
  (RegExp(r'^(\d+) غير مقروءة$'), r'$1 unread'),
  (RegExp(r'^رُفض آخر طلب تغيير: (.+)$'), r'Your last change request was declined: $1'),
  (RegExp(r'^يُسترد المبلغ عند الإلغاء قبل الموعد بـ(\d+) أيام على الأقل\.$'), r'Refunded if cancelled at least $1 days before.'),
  (RegExp(r'^تصبح المستحقات قابلة للتحويل بعد يومين من انتهاء المناسبة إذا لم يعترض العميل\.$'), 'Dues become payable 2 days after the event ends if the customer does not object.'),
  (RegExp(r'^تصبح المستحقات قابلة للتحويل بعد (\d+) (?:أيام|يومًا) من انتهاء المناسبة إذا لم يعترض العميل\.$'), r'Dues become payable $1 days after the event ends if the customer does not object.'),
  (RegExp(r'^الإشعارات، (\d+) غير مقروءة$'), r'Notifications, $1 unread'),
  (RegExp(r'^أرسلنا رمزًا من 6 أرقام إلى (.+)\.$'), r'We sent a 6-digit code to $1.'),
  (RegExp(r'^أرسلنا رمزًا من 6 أرقام على واتساب إلى (.+)\.$'), r'We sent a 6-digit code on WhatsApp to $1.'),
  (RegExp(r'^وأرسلنا رمزًا آخر على واتساب إلى (.+)\.$'), r'And another code on WhatsApp to $1.'),
  (RegExp(r'^رمز التجربة: (.+)$'), r'Test code: $1'),
  (RegExp(r'^كلمة المرور (\d+) أحرف على الأقل$'), r'Password must be at least $1 characters'),
  (RegExp(r'^اكتب (\d+) أحرف على الأقل$'), r'Write at least $1 characters'),
  (RegExp(r'^عدد الضيوف من 1 إلى (\d+)\.$'), r'Guests must be between 1 and $1.'),
  (RegExp(r'^عدد الضيوف \(حتى (\d+)\)$'), r'Number of guests (up to $1)'),
  (RegExp(r'^مسموح حتى (\d+) أيام قبل الموعد$'), r'Allowed up to $1 days before the event'),
  (RegExp(r'^أهلًا، (.+)$'), r'Hello, $1'),
  (RegExp(r'^اخترت (\d+)$'), r'$1 selected'),
  (RegExp(r'^إشعار جديد: (.+)$'), r'New notification: $1'),
  (RegExp(r'^محجوب: (.+)$'), r'Blocked: $1'),
  (RegExp(r'^حجز خارجي: (.+)$'), r'Outside booking: $1'),
  (RegExp(r'^صيانة: (.+)$'), r'Maintenance: $1'),
  (RegExp(r'^مناسبة خاصة: (.+)$'), r'Private event: $1'),
  (RegExp(r'^سبب آخر: (.+)$'), r'Other reason: $1'),
  (RegExp(r'^من (\S+) إلى (\S+)$'), r'From $1 to $2'),
  (RegExp(r'^(\d+) من 3 مختارة · اختر قاعتين على الأقل$'), r'$1 of 3 selected · choose at least two venues'),
  (RegExp(r'^الباقة (\d+)$'), r'Package $1'),
  (RegExp(r'^الضريبة \((\d+)%\)$'), r'Tax ($1%)'),
  (RegExp(r'^ينتهي (.+)$'), r'Ends $1'),
  (RegExp(r'^جارٍ رفع «(.+)»…$'), r'Uploading “$1”…'),
  (RegExp(r'^متوسط التقييمات من (\d+) تقييمًا$'), r'Average of $1 reviews'),
  (RegExp(r'^(\d+) تقييمًا$'), r'$1 reviews'),
  (RegExp(r'^\((\d+) مراجعة\)$'), r'($1 reviews)'),
  (RegExp(r'^حتى (\d+) ضيف$'), r'Up to $1 guests'),
  (RegExp(r'^(\d+) ضيف$'), r'$1 guests'),
  (RegExp(r'^(\d+) صور$'), r'$1 photos'),
  (RegExp(r'^الدخول: (.+)$'), r'Entry: $1'),
  (RegExp(r'^الخروج: (.+)$'), r'Exit: $1'),
  (RegExp(r'^انتقلت إلى (.+)\.$'), r'Switched to $1.'),
  (RegExp(r'^المفضلة: (.+)$'), r'Preferred: $1'),
  (RegExp(r'^رُفض الطلب: (.+)$'), r'Request rejected: $1'),
  (RegExp(r'^استرداد قبل الموعد بـ(\d+) أيام$'), r'Refund up to $1 days before the event'),
  (RegExp(r'^يُسترد الإيجار عند الإلغاء قبل الموعد بـ(\d+) أيام تقويمية على الأقل\.$'),
      r'The rent is refunded when cancelling at least $1 calendar days before the event.'),
  (RegExp(r'^أجب عن بند «(.+)» في سياسات القاعة\.$'), r'Answer the “$1” item in the venue policies.'),
  (RegExp(r'^حدد عدد الأيام لبند «(.+)» بين 1 و365\.$'), r'Set the days for “$1” between 1 and 365.'),
];

/// English names the server sends (the administration's facility names), matched whole only.
final Map<String, String> runtimeEnglish = {};

String _translateOne(String value) {
  final exact = runtimeEnglish[value] ?? englishStrings[value];
  if (exact != null) return exact;
  final trimmed = value.trim();
  if (trimmed != value) {
    final inner = runtimeEnglish[trimmed] ?? englishStrings[trimmed];
    if (inner != null) return value.replaceFirst(trimmed, inner);
  }
  for (final (pattern, template) in _patterns) {
    final match = pattern.firstMatch(trimmed);
    if (match == null) continue;
    var result = template;
    for (var group = match.groupCount; group >= 1; group--) {
      result = result.replaceAll('\$$group', tr(match.group(group) ?? ''));
    }
    return result;
  }
  return value;
}

final _arabic = RegExp('[؀-ۿ]');

/// The English text for an Arabic UI string when English is chosen; otherwise the string itself.
/// Strings joined with " · " or new lines are translated part by part.
String tr(String value) {
  if (!isEnglish || !_arabic.hasMatch(value)) return value;
  final whole = _translateOne(value);
  if (whole != value) return whole;
  if (value.contains('\n')) return value.split('\n').map(tr).join('\n');
  if (value.contains(' · ')) return value.split(' · ').map(tr).join(' · ');
  return value.replaceAll('ر.ع.', 'OMR');
}

/// Drop-in replacement for Flutter's Text that shows the chosen language.
class Text extends StatelessWidget {
  const Text(
    this.data, {
    super.key,
    this.style,
    this.textAlign,
    this.textDirection,
    this.softWrap,
    this.overflow,
    this.maxLines,
    this.semanticsLabel,
  });

  final String data;
  final TextStyle? style;
  final TextAlign? textAlign;
  final TextDirection? textDirection;
  final bool? softWrap;
  final TextOverflow? overflow;
  final int? maxLines;
  final String? semanticsLabel;

  @override
  Widget build(BuildContext context) => material.Text(
        tr(data),
        style: style,
        textAlign: textAlign,
        textDirection: textDirection,
        softWrap: softWrap,
        overflow: overflow,
        maxLines: maxLines,
        semanticsLabel: semanticsLabel == null ? null : tr(semanticsLabel!),
      );
}
