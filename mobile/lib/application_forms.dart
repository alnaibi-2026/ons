import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'phone_rules.dart';
import 'format.dart';
import 'map_view.dart';
import 'widgets.dart';

/// The banks a customer can pick for payouts, as on the website.
const omanBanks = [
  'بنك مسقط', 'البنك الوطني العُماني', 'بنك صحار', 'بنك ظفار', 'بنك العز الإسلامي', 'بنك عُمان العربي',
  'بنك عُمان الإسلامي', 'بنك نزوى', 'الأهلي بنك', 'بنك المشرق', 'بنك ستاندرد تشارترد', 'بنك HSBC عُمان',
  'بنك ملي إيران', 'بنك صادرات إيران', 'بنك ستيت بنك أوف إنديا', 'بنك بيروت', 'بنك أبوظبي الأول',
  'بنك الخليج الدولي', 'بنك قطر الوطني', 'بنك الإسكان العُماني', 'بنك عُمان للاستثمار',
  'ميثاق للصيرفة الإسلامية', 'مزّن للتمويل الإسلامي', 'ظفار الإسلامي', 'صحار الإسلامي', 'الأهلي الإسلامي',
];

const _propertyTypes = ['قاعة مناسبات', 'قصر أفراح', 'حديقة مناسبات', 'استراحة'];


const _maxImages = 8;

/// A picture chosen for the owner application.
class ApplicationImage {
  const ApplicationImage(this.name, this.dataUrl);

  final String name;
  final String dataUrl;

  Map<String, dynamic> toJson() => {'name': name, 'data_url': dataUrl};
}

/// Lets the user pick up to [limit] JPEG, PNG or WebP pictures of at most [maxMegabytes] MB each.
Future<List<ApplicationImage>> pickApplicationImages(AppState state, int limit, {int maxMegabytes = 2}) async {
  if (limit <= 0) return const [];
  final picked = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: const ['jpg', 'jpeg', 'png', 'webp']);
  final images = <ApplicationImage>[];
  for (final file in picked.take(limit)) {
    final mime = const {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp'}[(file.extension ?? '').toLowerCase()];
    if (mime == null) {
      state.onMessage?.call('الصورة يجب أن تكون JPEG أو PNG أو WebP.', error: true);
      continue;
    }
    final bytes = await file.xFile.readAsBytes();
    if (bytes.length > maxMegabytes * 1024 * 1024) {
      state.onMessage?.call(maxMegabytes == 2 ? 'يجب ألا يتجاوز حجم كل صورة 2 ميغابايت.' : '${tr('حجم الصورة أكبر من المسموح')} ($maxMegabytes MB).', error: true);
      continue;
    }
    images.add(ApplicationImage(file.name, 'data:$mime;base64,${base64Encode(bytes)}'));
  }
  return images;
}

/// Sends the pictures one at a time, so a slow connection never has to carry 16 MB in one request.
/// Returns how many were saved; stops at the first failure and reports it.
Future<int> uploadApplicationImages(AppState state, List<ApplicationImage> images, {void Function(int done)? progress}) async {
  var saved = 0;
  for (final image in images) {
    try {
      await state.api.post('/api/customer/owner-application/images', {'images': [image.toJson()]});
      saved++;
      progress?.call(saved);
    } on ApiError catch (failure) {
      state.onMessage?.call(failure.message, error: true);
      break;
    }
  }
  return saved;
}

/// Shared look for the two application forms.
mixin _FormHelpers<T extends StatefulWidget> on State<T> {
  AppState get state;

  final formKey = GlobalKey<FormState>();
  final Map<String, TextEditingController> fields = {};
  bool sending = false;

  TextEditingController controller(String name) => fields.putIfAbsent(name, TextEditingController.new);

  /// The dialing code chosen beside each phone box.
  final Map<String, ValueNotifier<String>> dials = {};
  ValueNotifier<String> dialFor(String name) => dials.putIfAbsent(name, () => ValueNotifier(phoneCountries(state.config).first.dial));

  /// A phone box's number in full form.
  String phone(String name) => '+${dialFor(name).value}${value(name)}';

  String value(String name) => controller(name).text.trim();

  @override
  void dispose() {
    for (final field in fields.values) {
      field.dispose();
    }
    for (final dial in dials.values) {
      dial.dispose();
    }
    super.dispose();
  }

  Widget section(String title, List<Widget> children) => Card(
        margin: const EdgeInsets.only(bottom: 14),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: brand)),
            const SizedBox(height: 12),
            ...children,
          ]),
        ),
      );

  Widget input(String name, String label,
          {bool required = true,
          TextInputType? keyboard,
          int lines = 1,
          int? max,
          String? Function(String value)? check,
          TextDirection? direction}) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextFormField(
          key: ValueKey('apply-$name'),
          controller: controller(name),
          keyboardType: keyboard,
          maxLines: lines,
          maxLength: max,
          textDirection: direction,
          decoration: InputDecoration(labelText: required ? '${tr(label)} *' : tr(label), counterText: ''),
          validator: (raw) {
            final text = (raw ?? '').trim();
            if (required && text.isEmpty) return tr('هذا الحقل مطلوب');
            if (text.isEmpty) return null;
            final problem = check?.call(text);
            return problem == null ? null : tr(problem);
          },
        ),
      );

  Widget omanPhone(String name, String label) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: PhoneField(
          key: ValueKey('apply-$name'),
          controller: controller(name),
          dial: dialFor(name),
          countries: phoneCountries(state.config),
          label: '${tr(label)} *',
        ),
      );

  Widget choice(String label, String value, Map<String, String> options, ValueChanged<String> changed, {Key? key}) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: DropdownButtonFormField<String>(
          key: key,
          initialValue: options.containsKey(value) ? value : null,
          isExpanded: true,
          decoration: InputDecoration(labelText: '${tr(label)} *'),
          items: [for (final entry in options.entries) DropdownMenuItem(value: entry.key, child: Text(entry.value, overflow: TextOverflow.ellipsis))],
          onChanged: (picked) => changed(picked ?? ''),
          validator: (picked) => (picked ?? '').isEmpty ? tr('هذا الحقل مطلوب') : null,
        ),
      );

  Widget submitButton(String label, VoidCallback onPressed, {String progress = ''}) => Padding(
        padding: const EdgeInsets.only(top: 4, bottom: 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          FilledButton.icon(
            key: const ValueKey('apply-submit'),
            onPressed: sending ? null : onPressed,
            icon: sending
                ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : const Icon(Icons.send_rounded, size: 18),
            label: Text(label),
          ),
          if (progress.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(progress, textAlign: TextAlign.center, style: const TextStyle(color: muted, fontSize: 12)),
          ],
        ]),
      );

  /// Checks the form; when something is missing, says so and scrolls to it.
  bool checkForm() {
    final valid = formKey.currentState?.validate() ?? false;
    if (!valid) state.onMessage?.call('راجع الحقول المطلوبة المظللة بالأحمر.', error: true);
    return valid;
  }
}

String? _threeNames(String value) => value.split(RegExp(r'\s+')).length < 3 ? 'اكتب الاسم الثلاثي.' : null;

String? _iban(String value) =>
    RegExp(r'^[A-Z]{2}[A-Z0-9]{13,32}$').hasMatch(value.replaceAll(RegExp(r'\s+'), '').toUpperCase()) ? null : 'رقم الآيبان غير صالح.';

/// The owner application, inside the app: owner, bank, venue, location, policies and pictures.
class OwnerApplicationPage extends StatefulWidget {
  const OwnerApplicationPage({super.key, required this.state});

  final AppState state;

  @override
  State<OwnerApplicationPage> createState() => _OwnerApplicationPageState();
}

class _OwnerApplicationPageState extends State<OwnerApplicationPage> with _FormHelpers<OwnerApplicationPage> {
  @override
  AppState get state => widget.state;

  String _ownerType = '';
  String _bank = '';
  String _propertyType = '';
  late String _market = _markets.isEmpty ? 'OM' : text((_markets.where((m) => m['code'] == 'OM').firstOrNull ?? _markets.first)['code']);
  String _governorate = '';
  String _city = '';
  (double, double)? _location;
  final Map<String, bool?> _answers = {};
  final List<ApplicationImage> _images = [];
  String _progress = '';

  List<Map<String, dynamic>> get _markets =>
      listOf(state.data['markets']).where((market) => market['active'] == true || market['active'] == 1).toList();

  Map<String, List<String>> get _governorates {
    final market = _markets.where((item) => item['code'] == _market).firstOrNull;
    final raw = market?['governorates'];
    if (raw is! Map) return {};
    return {for (final entry in raw.entries) '${entry.key}': (entry.value as List? ?? const []).map((item) => '$item').toList()};
  }

  List<Map<String, dynamic>> get _policyItems =>
      listOf(state.data['venuePolicyItems'] ?? state.config['venuePolicyItems']).where((item) => item['active'] != false).toList();

  String _policyLabel(Map<String, dynamic> item) =>
      state.language == 'en' && text(item['label_en']).isNotEmpty ? text(item['label_en']) : text(item['label_ar']);

  Future<void> _pickLocation() async {
    final start = _location ?? venueGovernorateCenters[_governorate] ?? venueGovernorateCenters['محافظة مسقط']!;
    final picked = await Navigator.push<(double, double)>(
      context,
      MaterialPageRoute(builder: (_) => MapLocationPicker(start: start, chosen: _location != null)),
    );
    if (picked != null) setState(() => _location = picked);
  }

  Future<void> _addImages() async {
    final picked = await pickApplicationImages(state, _maxImages - _images.length);
    if (picked.isNotEmpty) setState(() => _images.addAll(picked));
  }

  Future<void> _submit() async {
    if (!checkForm()) return;
    if (_location == null) {
      state.onMessage?.call('حدد موقع القاعة على الخريطة.', error: true);
      return;
    }
    final answers = <String, dynamic>{};
    for (final item in _policyItems) {
      final id = text(item['id']);
      final allowed = _answers[id];
      if (allowed == null) {
        state.onMessage?.call('${tr('أجب عن بند')} «${_policyLabel(item)}».', error: true);
        return;
      }
      answers[id] = {'allowed': allowed};
      if (allowed && item['kind'] == 'yes_no_days') answers[id]['days'] = int.tryParse(value('policy_days_$id'));
    }
    final market = _markets.where((item) => item['code'] == _market).firstOrNull;
    final application = {
      'owner_type': _ownerType,
      'owner_full_name': value('owner_full_name'),
      'owner_phone': phone('owner_phone'),
      'bank_name': _bank,
      'bank_account_number': value('bank_account_number'),
      'bank_alias': value('bank_alias'),
      'bank_iban': value('bank_iban'),
      'account_holder_english': value('account_holder_english'),
      'venue_name_ar': value('venue_name_ar'),
      'venue_name_en': value('venue_name_en'),
      'venue_description_ar': value('venue_description_ar'),
      'venue_description_en': value('venue_description_en'),
      'property_email': value('property_email'),
      'license_number': value('license_number'),
      'contact_phone_1': value('contact_phone_1'),
      'contact_phone_2': value('contact_phone_2'),
      'property_type': _propertyType,
      'country': text(market?['name']).isEmpty ? 'سلطنة عُمان' : text(market!['name']),
      'governorate': _governorate,
      'city': _city,
      'village': value('village'),
      'latitude': _location!.$1,
      'longitude': _location!.$2,
      'venue_area': num.tryParse(value('venue_area')),
      'rooms': int.tryParse(value('rooms')),
      'bathrooms': int.tryParse(value('bathrooms')),
      'amenities': value('amenities'),
      'policy_answers': answers,
    };
    setState(() {
      sending = true;
      _progress = 'جارٍ إرسال الطلب…';
    });
    try {
      await state.api.post('/api/customer/owner-application', {'application': application});
    } on ApiError catch (failure) {
      state.onMessage?.call(failure.message, error: true);
      if (mounted) setState(() => sending = false);
      return;
    }
    final saved = await uploadApplicationImages(state, _images,
        progress: (done) => mounted ? setState(() => _progress = '${tr('رُفعت الصور')} $done / ${_images.length}') : null);
    state.onMessage?.call(saved < _images.length
        ? 'أُرسل الطلب، لكن لم تُرفع كل الصور. يمكنك إضافتها من الإعدادات.'
        : 'أُرسل طلب صاحب القاعة للمراجعة. سنُشعرك بالنتيجة.');
    if (mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final governorates = _governorates;
    return Scaffold(
      appBar: AppBar(title: const Text('طلب صاحب قاعة')),
      body: Form(
        key: formKey,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          const Padding(
            padding: EdgeInsets.only(bottom: 14),
            child: Text('أكمل البيانات التالية؛ تراجعها الإدارة ثم تُفعَّل مساحة صاحب القاعة في حسابك نفسه.', style: TextStyle(color: muted)),
          ),
          section('بيانات المالك', [
            choice('نوع المالك', _ownerType, {'company': tr('شركة'), 'individual': tr('فرد')}, (picked) => setState(() => _ownerType = picked)),
            input('owner_full_name', 'اسم المالك الثلاثي', max: 120, check: _threeNames),
            omanPhone('owner_phone', 'رقم الهاتف'),
          ]),
          section('معلومات البنك', [
            choice('اختر البنك', _bank, {for (final bank in omanBanks) bank: tr(bank)}, (picked) => setState(() => _bank = picked)),
            input('bank_account_number', 'رقم الحساب البنكي', max: 80, direction: TextDirection.ltr),
            input('bank_alias', 'الاسم المستعار', max: 120),
            input('bank_iban', 'رقم IBAN (اختياري)', required: false, max: 40, check: _iban, direction: TextDirection.ltr),
            input('account_holder_english', 'اسم صاحب الحساب بالإنجليزية', max: 120, direction: TextDirection.ltr),
          ]),
          section('معلومات العقار', [
            input('venue_name_ar', 'اسم القاعة بالعربية', max: 120),
            input('venue_name_en', 'اسم القاعة بالإنجليزية', max: 120, direction: TextDirection.ltr),
            input('venue_description_ar', 'وصف القاعة بالعربية (اختياري)', required: false, lines: 3, max: 2000),
            input('venue_description_en', 'وصف القاعة بالإنجليزية (اختياري)', required: false, lines: 3, max: 2000, direction: TextDirection.ltr),
            input('property_email', 'البريد الإلكتروني',
                keyboard: TextInputType.emailAddress,
                max: 254,
                direction: TextDirection.ltr,
                check: (text) => RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$').hasMatch(text) ? null : 'البريد الإلكتروني غير صالح.'),
            input('license_number', 'رقم الترخيص', max: 80),
            input('contact_phone_1', 'رقم هاتف التواصل 1',
                keyboard: TextInputType.phone, max: 30, direction: TextDirection.ltr, check: (text) => text.length < 8 ? 'أدخل 8 أرقام.' : null),
            input('contact_phone_2', 'رقم هاتف التواصل 2 (اختياري)', required: false, keyboard: TextInputType.phone, max: 30, direction: TextDirection.ltr),
            choice('نوع العقار', _propertyType, {for (final type in _propertyTypes) type: tr(type)}, (picked) => setState(() => _propertyType = picked)),
            Row(children: [
              Expanded(
                  child: input('venue_area', 'المساحة (م²)',
                      keyboard: TextInputType.number, check: (text) => (num.tryParse(text) ?? 0) < 1 ? 'أدخل رقمًا صحيحًا.' : null)),
              const SizedBox(width: 10),
              Expanded(
                  child: input('rooms', 'عدد الغرف',
                      keyboard: TextInputType.number, check: (text) => (int.tryParse(text) ?? -1) < 0 ? 'أدخل رقمًا صحيحًا.' : null)),
              const SizedBox(width: 10),
              Expanded(
                  child: input('bathrooms', 'دورات المياه',
                      keyboard: TextInputType.number, check: (text) => (int.tryParse(text) ?? 0) < 1 ? 'أدخل رقمًا صحيحًا.' : null)),
            ]),
            input('amenities', 'المرافق الأخرى', lines: 3, max: 1000, check: (text) => text.length < 2 ? 'اكتب حرفين على الأقل.' : null),
          ]),
          section('الموقع', [
            if (_markets.length > 1)
              choice('الدولة', _market, {for (final market in _markets) text(market['code']): text(market['name'])}, (picked) => setState(() {
                    _market = picked;
                    _governorate = '';
                    _city = '';
                  })),
            choice('المحافظة', _governorate, {for (final name in governorates.keys) name: name}, (picked) => setState(() {
                  _governorate = picked;
                  _city = '';
                }), key: ValueKey('governorate-$_market')),
            choice('المدينة / الولاية', _city, {for (final name in governorates[_governorate] ?? const <String>[]) name: name},
                (picked) => setState(() => _city = picked), key: ValueKey('city-$_governorate')),
            input('village', 'القرية', max: 80),
            OutlinedButton.icon(
              key: const ValueKey('apply-location'),
              onPressed: _pickLocation,
              icon: Icon(_location == null ? Icons.add_location_alt_outlined : Icons.check_circle, color: _location == null ? brand : good),
              label: Text(_location == null ? 'حدد موقع القاعة على الخريطة *' : 'تعديل الموقع على الخريطة'),
            ),
            if (_location != null) ...[
              const SizedBox(height: 6),
              Text('${_location!.$1.toStringAsFixed(6)}, ${_location!.$2.toStringAsFixed(6)}',
                  textAlign: TextAlign.center, textDirection: TextDirection.ltr, style: const TextStyle(color: good, fontSize: 12)),
            ],
          ]),
          if (_policyItems.isNotEmpty)
            section('سياسات القاعة', [
              for (final item in _policyItems) ...[
                Text('${_policyLabel(item)} *', style: const TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                SegmentedButton<bool>(
                  emptySelectionAllowed: true,
                  segments: const [ButtonSegment(value: true, label: Text('نعم')), ButtonSegment(value: false, label: Text('لا'))],
                  selected: {if (_answers[text(item['id'])] != null) _answers[text(item['id'])]!},
                  onSelectionChanged: (picked) => setState(() => _answers[text(item['id'])] = picked.isEmpty ? null : picked.first),
                ),
                if (item['kind'] == 'yes_no_days' && _answers[text(item['id'])] == true) ...[
                  const SizedBox(height: 8),
                  input('policy_days_${text(item['id'])}', 'المدة بالأيام قبل الموعد', keyboard: TextInputType.number, check: (text) {
                    final days = int.tryParse(text) ?? 0;
                    return days < 1 || days > 365 ? 'من 1 إلى 365 يومًا.' : null;
                  }),
                ],
                const SizedBox(height: 12),
              ],
            ]),
          section('صور القاعة (اختياري)', [
            const Text('حتى 8 صور JPEG أو PNG أو WebP، وحجم كل صورة 2 ميغابايت كحد أقصى.', style: TextStyle(color: muted, fontSize: 12)),
            const SizedBox(height: 10),
            Wrap(spacing: 8, runSpacing: 8, children: [
              for (final (index, image) in _images.indexed)
                InputChip(
                  avatar: const Icon(Icons.image_outlined, size: 18),
                  label: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 140), child: Text(image.name, overflow: TextOverflow.ellipsis)),
                  onDeleted: () => setState(() => _images.removeAt(index)),
                ),
              if (_images.length < _maxImages)
                ActionChip(avatar: const Icon(Icons.add_photo_alternate_outlined, size: 18), label: const Text('إضافة صور'), onPressed: _addImages),
            ]),
          ]),
          submitButton('إرسال الطلب للمراجعة', _submit, progress: sending ? tr(_progress) : ''),
        ]),
      ),
    );
  }
}

/// The provider application, inside the app.
class ProviderApplicationPage extends StatefulWidget {
  const ProviderApplicationPage({super.key, required this.state});

  final AppState state;

  @override
  State<ProviderApplicationPage> createState() => _ProviderApplicationPageState();
}

class _ProviderApplicationPageState extends State<ProviderApplicationPage> with _FormHelpers<ProviderApplicationPage> {
  @override
  AppState get state => widget.state;

  String _service = '';
  String _bank = '';
  String _record = '';

  Future<void> _submit() async {
    if (!checkForm()) return;
    setState(() => sending = true);
    try {
      await state.api.post('/api/customer/provider-application', {
        'application': {
          'provider_service_type': _service,
          'provider_full_name': value('provider_full_name'),
          'provider_phone': phone('provider_phone'),
          'provider_bank_name': _bank,
          'provider_bank_account_number': value('provider_bank_account_number'),
          'provider_bank_alias': value('provider_bank_alias'),
          'provider_bank_iban': value('provider_bank_iban'),
          'provider_account_holder_english': value('provider_account_holder_english'),
          'has_commercial_record': _record,
          'commercial_record_number': _record == 'yes' ? value('commercial_record_number') : '',
        },
      });
    } on ApiError catch (failure) {
      state.onMessage?.call(failure.message, error: true);
      if (mounted) setState(() => sending = false);
      return;
    }
    state.onMessage?.call('أُرسل طلب مقدم الخدمة للمراجعة. سنُشعرك بالنتيجة.');
    if (mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('طلب مقدم خدمة')),
        body: Form(
          key: formKey,
          child: ListView(padding: const EdgeInsets.all(16), children: [
            const Padding(
              padding: EdgeInsets.only(bottom: 14),
              child: Text('أكمل البيانات التالية؛ تراجعها الإدارة ثم تُفعَّل مساحة مقدم الخدمة في حسابك نفسه.', style: TextStyle(color: muted)),
            ),
            section('بيانات مقدم الخدمة', [
              choice('نوع الخدمة', _service, {for (final entry in providerCategories.entries) entry.key: tr(entry.value)},
                  (picked) => setState(() => _service = picked)),
              input('provider_full_name', 'اسم مقدم الخدمة الثلاثي', max: 120, check: _threeNames),
              omanPhone('provider_phone', 'رقم الهاتف'),
            ]),
            section('معلومات البنك', [
              choice('اختر البنك', _bank, {for (final bank in omanBanks) bank: tr(bank)}, (picked) => setState(() => _bank = picked)),
              input('provider_bank_account_number', 'رقم الحساب البنكي', max: 80, direction: TextDirection.ltr),
              input('provider_bank_alias', 'الاسم المستعار', max: 120),
              input('provider_bank_iban', 'رقم IBAN (اختياري)', required: false, max: 40, check: _iban, direction: TextDirection.ltr),
              input('provider_account_holder_english', 'اسم صاحب الحساب بالإنجليزية', max: 120, direction: TextDirection.ltr),
            ]),
            section('السجل التجاري', [
              choice('تمتلك سجلًا تجاريًا؟', _record, {'yes': tr('نعم'), 'no': tr('لا')}, (picked) => setState(() => _record = picked)),
              if (_record == 'yes') input('commercial_record_number', 'رقم السجل التجاري', max: 80, direction: TextDirection.ltr),
            ]),
            submitButton('إرسال الطلب للمراجعة', _submit),
          ]),
        ),
      );
}

/// A small map to pick a spot: drag the map until the pin sits on the venue, zoom with the buttons, then confirm.
class MapLocationPicker extends StatefulWidget {
  const MapLocationPicker({super.key, required this.start, this.chosen = false});

  final (double, double) start;
  final bool chosen;

  @override
  State<MapLocationPicker> createState() => _MapLocationPickerState();
}

class _MapLocationPickerState extends State<MapLocationPicker> {
  late (double, double) _center = widget.start;
  late int _zoom = widget.chosen ? 16 : 12;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('موقع القاعة على الخريطة')),
        body: Column(children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Text('اسحب الخريطة حتى تصبح العلامة فوق موقع القاعة، واستخدم + و − للتقريب.', style: TextStyle(color: muted)),
          ),
          Expanded(
            child: OsmMap(
              center: _center,
              zoom: _zoom,
              centerPin: true,
              onMove: (center) => setState(() => _center = center),
              onZoom: (zoom) => setState(() => _zoom = zoom),
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: FilledButton.icon(
                onPressed: () => Navigator.pop(context, (double.parse(_center.$1.toStringAsFixed(6)), double.parse(_center.$2.toStringAsFixed(6)))),
                icon: const Icon(Icons.check),
                label: const Text('اعتماد هذا الموقع'),
              ),
            ),
          ),
        ]),
      );
}
