import 'format.dart';

/// The aspects customers score, as the server sent them: hidden ones too, so older reviews keep their names.
/// Filled after every reload; until then the venue aspects from before the list could be edited stand in.
final reviewAspectList = <Map<String, dynamic>>[];

const _fallbackVenueAspects = {
  'staff_interaction': 'الموظفين والتعامل',
  'facilities_services': 'المرافق والخدمات',
  'cleanliness': 'النظافة',
  'location': 'الموقع',
  'photo_accuracy': 'مطابقة الصور للواقع',
  'owner_response_time': 'سرعة استجابة صاحب القاعة',
};

void setReviewAspects(dynamic value) {
  reviewAspectList
    ..clear()
    ..addAll(listOf(value));
}

/// What a new venue or service review is scored on, id to name, in the administrator's order.
Map<String, String> reviewAspects(String scope) {
  if (reviewAspectList.isEmpty) return scope == 'venue' ? _fallbackVenueAspects : const {};
  return {
    for (final item in reviewAspectList)
      if (item['scope'] == scope && item['active'] == true) text(item['id']): text(item['label']),
  };
}

/// The name of an aspect a review was scored on, or empty when it is not known.
String reviewAspectName(Object? key) {
  for (final item in reviewAspectList) {
    if (item['id'] == key) return text(item['label']);
  }
  return _fallbackVenueAspects[key] ?? '';
}
