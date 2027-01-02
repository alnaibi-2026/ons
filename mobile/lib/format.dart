import 'package:intl/intl.dart' as intl;

/// The app language: 'ar' (default) or 'en'. Set by AppState from the saved choice;
/// the app is rebuilt from the top when it changes, so every widget reads the new value.
String appLanguage = 'ar';

bool get isEnglish => appLanguage == 'en';

String text(dynamic value) => value == null ? '' : '$value';

double numberOf(dynamic value) {
  if (value is num) return value.toDouble();
  return double.tryParse('$value') ?? 0;
}

List<Map<String, dynamic>> listOf(dynamic value) =>
    value is List ? value.whereType<Map>().map((item) => Map<String, dynamic>.from(item)).toList() : [];

String money(dynamic amount, [dynamic currency]) {
  final value = numberOf(amount);
  final code = text(currency).isEmpty ? 'OMR' : text(currency);
  final symbol = code == 'OMR' ? (isEnglish ? 'OMR' : 'ر.ع.') : code;
  return '${intl.NumberFormat('#,##0.###', 'en').format(value)} $symbol';
}

/// Arabic date names keep Western digits, matching prices and times in the app.
String latinDigits(String value) =>
    value.replaceAllMapped(RegExp('[\u0660-\u0669]'), (match) => '${match.group(0)!.codeUnitAt(0) - 0x0660}');

String dateLabel(dynamic value) {
  final raw = text(value);
  if (raw.length < 10) return raw.isEmpty ? '—' : raw;
  final date = DateTime.tryParse(raw.substring(0, 10));
  if (date == null) return raw;
  return latinDigits(intl.DateFormat('EEEE d MMMM y', isEnglish ? 'en' : 'ar').format(date));
}

String dateTimeLabel(dynamic value) {
  final date = DateTime.tryParse(text(value));
  if (date == null) return text(value);
  return latinDigits(intl.DateFormat('d MMM y · h:mm a', isEnglish ? 'en' : 'ar').format(date.toLocal()));
}

String isoDate(DateTime date) =>
    '${date.year.toString().padLeft(4, '0')}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';

const bookingStatuses = {
  'pending': 'بانتظار الموافقة',
  'awaiting_payment': 'بانتظار الدفع',
  'confirmed': 'حجز مؤكد',
  'rejected': 'مرفوض',
  'cancelled': 'ملغي',
};

bool receiptUnderReview(Map<String, dynamic> booking) =>
    booking['status'] == 'awaiting_payment' && booking['payment_review_status'] == 'pending_review';

String statusLabel(dynamic status) => bookingStatuses[text(status)] ?? text(status);

/// Service types; replaced by the names and order the admin sets (providerCategoryTypes).
final Map<String, String> providerCategories = {
  'photography': 'التصوير',
  'hospitality': 'الضيافة',
  'wedding_cars': 'تأجير سيارات الأفراح وتزيينها',
};

void applyCategoryTypes(dynamic types) {
  final active = listOf(types).where((type) => type['active'] != false && text(type['key']).isNotEmpty).toList();
  if (active.isEmpty) return;
  providerCategories
    ..clear()
    ..addEntries(active.map((type) => MapEntry(text(type['key']), text(type['name']))));
}

String categoryLabel(dynamic key) => providerCategories[text(key)] ?? text(key);

const roleLabels = {
  'customer': 'عميل',
  'owner': 'صاحب قاعة',
  'provider': 'مقدم خدمة',
};

/// The owner's answers to the admin's venue policy items (children, pets, ...), as label/answer pairs.
/// The cancellation item is left out: the venue page already explains the refund policy.
List<MapEntry<String, String>> venuePolicyRows(List<dynamic> items, Map<String, dynamic> venue) {
  final answers = venue['policy_answers'] is Map ? venue['policy_answers'] as Map : const {};
  final rows = <MapEntry<String, String>>[];
  for (final raw in items) {
    if (raw is! Map || raw['active'] == false || text(raw['system_key']) == 'cancellation') continue;
    final answer = answers[raw['id']];
    if (answer is! Map) continue;
    final days = numberOf(answer['days']).toInt();
    final value = answer['allowed'] != true
        ? 'غير مسموح'
        : raw['kind'] == 'yes_no_days' && days > 0
            ? 'مسموح حتى $days أيام قبل الموعد'
            : 'مسموح';
    rows.add(MapEntry(text(raw['label_ar']), value));
  }
  return rows;
}


/// Why an owner closed a day; the server accepts these keys.
const blockedReasons = <(String, String)>[
  ('external', 'حجز خارجي'),
  ('maintenance', 'صيانة'),
  ('private', 'مناسبة خاصة'),
  ('other', 'سبب آخر'),
];

String blockedReasonLabel(dynamic reason) =>
    blockedReasons.where((item) => item.$1 == '$reason').map((item) => item.$2).firstOrNull ?? 'محجوب';
