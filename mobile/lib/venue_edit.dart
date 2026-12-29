import 'dart:convert';
import 'dart:math' show max;
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart' show compute;
import 'package:image/image.dart' as img;
import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'format.dart';
import 'widgets.dart';

const _photoMaxBytes = 10 * 1024 * 1024;
const _photoEdge = 1920;

/// A venue photo at most 1920px on its long side, as JPEG, like the website sends; null keeps the original
/// (already small, see-through, or not readable here).
Uint8List? _shrinkPhoto(Uint8List bytes) {
  final decoded = img.decodeImage(bytes);
  if (decoded == null || decoded.hasAlpha) return null;
  final photo = img.bakeOrientation(decoded);
  final longest = max(photo.width, photo.height);
  if (longest <= _photoEdge && bytes.length <= 600 * 1024) return null;
  final resized = longest <= _photoEdge
      ? photo
      : photo.width >= photo.height
          ? img.copyResize(photo, width: _photoEdge, interpolation: img.Interpolation.average)
          : img.copyResize(photo, height: _photoEdge, interpolation: img.Interpolation.average);
  final jpeg = img.encodeJpg(resized, quality: 85);
  return jpeg.length < bytes.length ? jpeg : null;
}

/// A file the owner picked to upload with the venue.
class _Upload {
  _Upload(this.name, this.dataUrl);

  final String name;
  final String dataUrl;
}

const _imageTypes = {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp'};
const _fileTypes = {..._imageTypes, 'pdf': 'application/pdf'};

class _PackageFields {
  _PackageFields(Map<String, dynamic> item)
      : name = TextEditingController(text: text(item['name'])),
        price = TextEditingController(text: text(item['price'])),
        includes = TextEditingController(text: (item['includes'] as List? ?? const []).join('، ')),
        services = Map<String, dynamic>.from(item['included_services'] as Map? ?? {});

  final TextEditingController name;
  final TextEditingController price;
  final TextEditingController includes;
  final Map<String, dynamic> services;

  void dispose() {
    name.dispose();
    price.dispose();
    includes.dispose();
  }
}

/// The website's "تعديل بيانات القاعة" form, inside the app. Changes to a published
/// venue go to the admin for review; the published venue stays as it is until approved.
class VenueEditPage extends StatefulWidget {
  const VenueEditPage({super.key, required this.state, required this.venue});

  final AppState state;
  final Map<String, dynamic> venue;

  @override
  State<VenueEditPage> createState() => _VenueEditPageState();
}

class _VenueEditPageState extends State<VenueEditPage> {
  final _form = GlobalKey<FormState>();
  late final Map<String, dynamic> v = widget.venue;
  late final _name = TextEditingController(text: text(v['name']));
  late final _area = TextEditingController(text: text(v['area']));
  late final _capacity = TextEditingController(text: v['setup_complete'] == false ? '' : text(v['capacity']));
  // Facilities from the administration's catalog are ticked; any other name is the owner's own text.
  late final List<Map<String, dynamic>> _catalog = listOf(widget.state.data['facilities']);
  late final Set<String> _kept = {...(v['features'] as List? ?? const []).map((item) => '$item')};
  late final Set<String> _chosen = {..._kept.where((name) => _catalog.any((item) => text(item['name']) == name))};
  late final _features = TextEditingController(text: _kept.where((name) => !_chosen.contains(name)).join('، '));
  String _facilityQuery = '';
  late final _policies = TextEditingController(text: text(v['policies']));
  late final _offerTitle = TextEditingController(text: text(v['offer_title']));
  late final _offerDescription = TextEditingController(text: text(v['offer_description']));
  late final _bankName = TextEditingController(text: text(v['bank_name']));
  late final _bankAccount = TextEditingController(text: text(v['bank_account_name']));
  late final _bankIban = TextEditingController(text: text(v['bank_iban']));
  late final _bankNumber = TextEditingController(text: text(v['bank_account_number']));
  late final _deposit = TextEditingController(text: text(v['deposit'] ?? 0));
  late final _cancellationDays = TextEditingController(text: text(v['cancellation_days'] ?? 1));
  late String _governorate = text(v['governorate']);
  late String _city = text(v['city']);
  late String _type = text(v['type']);
  late String _start = text(v['booking_start']);
  late String _end = text(v['booking_end']);
  late String _offerExpires = text(v['offer_expires_at']);
  late String _cancellationPolicy = v['cancellation_policy'] == 'deadline' ? 'deadline' : 'non_refundable';
  late final List<_PackageFields> _packages = [
    for (final item in listOf(v['packages']).take(5)) _PackageFields(item),
    if (listOf(v['packages']).isEmpty) _PackageFields({'name': 'الباقة الأساسية', 'price': v['price'], 'includes': ['استخدام القاعة']}),
  ];
  final Map<String, bool?> _answers = {};
  final Map<String, TextEditingController> _answerDays = {};
  _Upload? _cover;
  _Upload? _license;
  final List<_Upload> _gallery = [];
  bool _saving = false;
  String _progress = '';

  AppState get state => widget.state;
  String get _id => Uri.encodeComponent(text(v['id']));
  bool get _setupIncomplete => v['setup_complete'] == false;

  List<Map<String, dynamic>> get _policyItems =>
      listOf(state.data['venuePolicyItems'] ?? state.config['venuePolicyItems']).where((item) => item['active'] != false).toList();

  Map<String, List<String>> get _governorates {
    final market = listOf(state.data['markets']).where((item) => item['code'] == (text(v['market_code']).isEmpty ? 'OM' : v['market_code'])).firstOrNull;
    final raw = market?['governorates'];
    if (raw is! Map) return {};
    return {for (final entry in raw.entries) '${entry.key}': (entry.value as List? ?? const []).map((item) => '$item').toList()};
  }

  @override
  void initState() {
    super.initState();
    final saved = Map<String, dynamic>.from(v['policy_answers'] as Map? ?? {});
    for (final item in _policyItems) {
      final id = text(item['id']);
      if (item['system_key'] == 'cancellation') {
        _answers[id] = v['cancellation_allowed'] == false ? false : v['cancellation_policy'] == 'deadline';
        _answerDays[id] = TextEditingController(text: text(v['cancellation_days'] ?? ''));
        continue;
      }
      final answer = saved[id];
      _answers[id] = answer is Map ? answer['allowed'] == true : null;
      _answerDays[id] = TextEditingController(text: answer is Map ? text(answer['days']) : '');
    }
  }

  @override
  void dispose() {
    for (final controller in [
      _name, _area, _capacity, _features, _policies, _offerTitle, _offerDescription,
      _bankName, _bankAccount, _bankIban, _bankNumber, _deposit, _cancellationDays, ..._answerDays.values,
    ]) {
      controller.dispose();
    }
    for (final package in _packages) {
      package.dispose();
    }
    super.dispose();
  }

  Future<List<_Upload>> _pick({required bool images, bool many = false}) async {
    final types = images ? _imageTypes : _fileTypes;
    final picked = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: types.keys.toList());
    final files = many ? picked : picked.take(1);
    final uploads = <_Upload>[];
    for (final file in files) {
      final extension = (file.extension ?? '').toLowerCase();
      final mime = types[extension];
      if (mime == null) {
        state.onMessage?.call('الصور JPEG أو PNG أو WebP، والمرفقات PDF أو صور فقط.', error: true);
        continue;
      }
      final bytes = await file.xFile.readAsBytes();
      if (images && bytes.length > _photoMaxBytes) {
        state.onMessage?.call('الصورة «${file.name}» أكبر من 10 ميغابايت. اختر صورة أصغر.', error: true);
        continue;
      }
      final shrunk = images ? await compute(_shrinkPhoto, bytes) : null;
      uploads.add(shrunk == null
          ? _Upload(file.name, 'data:$mime;base64,${base64Encode(bytes)}')
          : _Upload(file.name, 'data:image/jpeg;base64,${base64Encode(shrunk)}'));
    }
    return uploads;
  }

  Future<void> _pickTime(bool start) async {
    final current = (start ? _start : _end).split(':');
    final picked = await showTimePicker(
      context: context,
      initialTime: current.length == 2
          ? TimeOfDay(hour: int.tryParse(current[0]) ?? 17, minute: int.tryParse(current[1]) ?? 0)
          : TimeOfDay(hour: start ? 17 : 23, minute: 0),
    );
    if (picked == null) return;
    final value = '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
    setState(() => start ? _start = value : _end = value);
  }

  Future<void> _deleteImage(String? mediaId, String path) async {
    final review = v['status'] != 'review' || text(v['edit_status']).isNotEmpty;
    final ok = await confirmDialog(
      context,
      'حذف الصورة',
      review ? 'هل تريد طلب حذف هذه الصورة؟ لن يُنشر الحذف قبل موافقة المدير.' : 'هل تريد حذف هذه الصورة؟ يُحفظ الحذف فورًا.',
      action: 'حذف الصورة',
      danger: true,
    );
    if (!ok) return;
    try {
      final result = mediaId == null
          ? await state.api.delete('/api/venues/$_id/image', {'image_path': path})
          : await state.api.delete('/api/venues/$_id/media/${Uri.encodeComponent(mediaId)}');
      final revision = result['edit_revision'];
      if (revision != null && v['edit_status'] != 'editing') {
        await state.api.post('/api/venues/$_id/edit/submit', {'revision': revision});
      }
      await state.reload();
      if (!mounted) return;
      setState(() {
        if (mediaId == null) {
          v['image'] = '';
        } else {
          v['media'] = listOf(v['media']).where((item) => item['id'] != mediaId).toList();
        }
      });
      state.onMessage?.call(revision != null ? 'أُرسل طلب حذف الصورة للمراجعة.' : 'تم حذف الصورة.');
    } on ApiError catch (failure) {
      state.onMessage?.call(failure.message, error: true);
    }
  }

  Map<String, dynamic>? _collect() {
    if (!_form.currentState!.validate()) {
      state.onMessage?.call('راجع الحقول المطلوبة المظللة بالأحمر.', error: true);
      return null;
    }
    final answers = <String, dynamic>{};
    for (final item in _policyItems) {
      final id = text(item['id']);
      final allowed = _answers[id];
      if (allowed == null) {
        state.onMessage?.call('أجب عن بند «${item['label_ar']}» في سياسات القاعة.', error: true);
        return null;
      }
      answers[id] = {'allowed': allowed};
      if (allowed && item['kind'] == 'yes_no_days') {
        final days = int.tryParse(_answerDays[id]!.text.trim());
        if (days == null || days < 1 || days > 365) {
          state.onMessage?.call('حدد عدد الأيام لبند «${item['label_ar']}» بين 1 و365.', error: true);
          return null;
        }
        answers[id]['days'] = days;
      }
    }
    final packages = [
      for (final package in _packages)
        if (package.name.text.trim().isNotEmpty)
          {
            'name': package.name.text.trim(),
            'price': double.tryParse(package.price.text.trim()) ?? 0,
            'includes': package.includes.text.split(RegExp('[,،]')).map((item) => item.trim()).where((item) => item.isNotEmpty).toList(),
            'included_services': package.services,
          },
    ];
    if (packages.isEmpty) {
      state.onMessage?.call('أضف باقة واحدة على الأقل.', error: true);
      return null;
    }
    final hasCancellationItem = _policyItems.any((item) => item['system_key'] == 'cancellation');
    return {
      'name': _name.text.trim(),
      'governorate': _governorate,
      'city': _city,
      'area': _area.text.trim(),
      'type': _type,
      'market_code': text(v['market_code']).isEmpty ? 'OM' : v['market_code'],
      'booking_start': _start,
      'booking_end': _end,
      'deposit': double.tryParse(_deposit.text.trim()) ?? 0,
      if (!hasCancellationItem) ...{
        'cancellation_policy': _cancellationPolicy,
        'cancellation_days': int.tryParse(_cancellationDays.text.trim()) ?? 1,
      },
      'policy_answers': answers,
      'policies': _policies.text.trim(),
      'latitude': text(v['latitude']),
      'longitude': text(v['longitude']),
      'capacity': int.tryParse(_capacity.text.trim()) ?? 0,
      'features': {..._chosen, ..._features.text.split(RegExp('[,،]')).map((item) => item.trim()).where((item) => item.isNotEmpty)}.toList(),
      'packages': packages,
      'price': packages.map((item) => item['price'] as double).reduce((a, b) => a < b ? a : b),
      'offer_title': _offerTitle.text.trim(),
      'offer_description': _offerDescription.text.trim(),
      'offer_expires_at': _offerExpires,
      'bank_name': _bankName.text.trim(),
      'bank_account_name': _bankAccount.text.trim(),
      'bank_iban': _bankIban.text.trim(),
      'bank_account_number': _bankNumber.text.trim(),
    };
  }

  Future<void> _save() async {
    final data = _collect();
    if (data == null) return;
    if (_setupIncomplete && _license == null && !listOf(v['media']).any((item) => item['kind'] == 'attachment')) {
      state.onMessage?.call('ملف الترخيص البلدي إلزامي لصاحب القاعة.', error: true);
      return;
    }
    setState(() {
      _saving = true;
      _progress = 'جارٍ حفظ البيانات…';
    });
    dynamic revision;
    var current = '';
    try {
      final result = await state.api.patch('/api/venues/$_id', data);
      revision = result['edit_revision'];
      Future<void> upload(String path, Map<String, dynamic> body, String label) async {
        current = label;
        if (mounted) setState(() => _progress = 'جارٍ رفع «$label»…');
        final uploaded = await state.api.post(path, body);
        revision = uploaded['edit_revision'] ?? revision;
      }

      if (_cover != null) await upload('/api/venues/$_id/image', {'data_url': _cover!.dataUrl}, 'صورة الغلاف');
      if (_license != null) {
        await upload('/api/venues/$_id/media', {'name': _license!.name, 'kind': 'attachment', 'data_url': _license!.dataUrl}, _license!.name);
      }
      for (final file in _gallery) {
        await upload('/api/venues/$_id/media', {'name': file.name, 'kind': 'image', 'data_url': file.dataUrl}, file.name);
      }
      current = '';
      if (revision != null) await state.api.post('/api/venues/$_id/edit/submit', {'revision': revision});
      await state.reload();
      if (!mounted) return;
      Navigator.pop(context);
      state.onMessage?.call(revision != null
          ? 'أُرسلت التعديلات للمراجعة؛ تبقى النسخة المنشورة كما هي حتى الاعتماد.'
          : 'حُفظت تحديثات القاعة.');
    } on ApiError catch (failure) {
      try {
        await state.reload();
      } catch (_) {}
      state.onMessage?.call(
        current.isEmpty ? failure.message : 'حُفظت البيانات، وتعذر رفع «$current»: ${failure.message} أعد المحاولة.',
        error: true,
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _field(TextEditingController controller, String label,
          {bool number = false, int lines = 1, bool required = false, String hint = '', int? max}) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextFormField(
          controller: controller,
          keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : null,
          maxLines: lines,
          maxLength: max,
          decoration: InputDecoration(labelText: required ? '$label *' : label, hintText: hint.isEmpty ? null : hint, counterText: ''),
          validator: (value) {
            final input = (value ?? '').trim();
            if (required && input.isEmpty) return 'هذا الحقل مطلوب';
            if (number && input.isNotEmpty && double.tryParse(input) == null) return 'أدخل رقمًا صحيحًا';
            return null;
          },
        ),
      );

  static const _facilityGroups = {
    'spaces': 'القاعة والمساحات', 'amenities': 'الخدمات والمرافق العامة', 'access': 'الوصول والمواقف',
    'tech': 'التجهيزات التقنية', 'comfort': 'الراحة والتكييف', 'hospitality': 'الضيافة والخدمات',
  };

  bool get _isAdmin => widget.state.role == 'admin';

  /// Whether the administration shows this facility to owners for the chosen venue type.
  bool _offered(Map item) {
    if (item.isEmpty || item['active'] != true) return false;
    final types = (item['venue_types'] as List? ?? const []).map((type) => '$type').toList();
    return types.isEmpty || types.contains(_type);
  }

  /// The grouped, searchable checklist: what owners may tick for this type, plus what the venue already has.
  List<Widget> _facilityPicker() {
    final query = _facilityQuery.trim().toLowerCase();
    final visible = _catalog.where((item) {
      final name = text(item['name']);
      if (!_isAdmin && !_offered(item) && !_kept.contains(name)) return false;
      return query.isEmpty || '$name ${text(item['name_en'])}'.toLowerCase().contains(query) || tr(name).toLowerCase().contains(query);
    }).toList();
    return [
      if (_chosen.isNotEmpty) Text('اخترت ${_chosen.length}', style: const TextStyle(color: brand, fontWeight: FontWeight.w700)),
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: TextField(
          decoration: InputDecoration(prefixIcon: const Icon(Icons.search), labelText: tr('ابحث عن مرفق')),
          onChanged: (value) => setState(() => _facilityQuery = value),
        ),
      ),
      for (final MapEntry(key: group, value: label) in _facilityGroups.entries)
        if (visible.any((item) => item['group'] == group))
          ExpansionTile(
            key: ValueKey('facility-$group-${query.isNotEmpty}'),
            initiallyExpanded: query.isNotEmpty || visible.any((item) => item['group'] == group && _chosen.contains(text(item['name']))),
            tilePadding: EdgeInsets.zero,
            title: Text(() {
              final count = visible.where((item) => item['group'] == group && _chosen.contains(text(item['name']))).length;
              return count > 0 ? '${tr(label)} ($count)' : label;
            }(), style: const TextStyle(fontWeight: FontWeight.w700)),
            children: [
              for (final item in visible.where((item) => item['group'] == group))
                CheckboxListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _chosen.contains(text(item['name'])),
                  title: Text(text(item['name'])),
                  subtitle: _offered(item) ? null : Text(_isAdmin ? (item['active'] == true ? 'لنوع قاعة آخر' : 'مخفي عن الملاك') : 'لم يعد متاحًا للاختيار',
                      style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                  onChanged: (checked) => setState(() => checked == true ? _chosen.add(text(item['name'])) : _chosen.remove(text(item['name']))),
                ),
            ],
          ),
    ];
  }

  Widget _section(String title, List<Widget> children, {String detail = ''}) => Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              if (detail.isNotEmpty) Text(detail, style: const TextStyle(color: muted, fontSize: 12)),
              const SizedBox(height: 12),
              ...children,
            ]),
          ),
        ),
      );

  Widget _fileRow(String label, List<_Upload> files, VoidCallback onAdd, {VoidCallback? onClear}) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          OutlinedButton.icon(onPressed: onAdd, icon: const Icon(Icons.upload_file), label: Text(label)),
          for (final file in files)
            ListTile(
              dense: true,
              leading: const Icon(Icons.insert_drive_file_outlined),
              title: Text(file.name, overflow: TextOverflow.ellipsis),
              trailing: IconButton(
                tooltip: tr('إزالة'),
                icon: const Icon(Icons.close),
                onPressed: () => setState(() => onClear != null ? onClear() : files.remove(file)),
              ),
            ),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    final governorates = _governorates;
    final types = {
      ...listOf(state.data['venueTypes']).where((type) => type['active'] != false).map((type) => text(type['name'])),
      if (_type.isNotEmpty) _type,
    }.toList();
    final wilayas = governorates[_governorate] ?? (_city.isEmpty ? const <String>[] : [_city]);
    final gallery = listOf(v['media']).where((item) => item['kind'] == 'image' && item['path'] != v['image']).toList();
    final licenses = listOf(v['media']).where((item) => item['kind'] == 'attachment').toList();
    final hasCancellationItem = _policyItems.any((item) => item['system_key'] == 'cancellation');
    return Scaffold(
      appBar: AppBar(title: const Text('تعديل بيانات القاعة')),
      body: AbsorbPointer(
        absorbing: _saving,
        child: Form(
          key: _form,
          child: ListView(padding: const EdgeInsets.all(16), children: [
            if (_setupIncomplete)
              const Padding(
                padding: EdgeInsets.only(bottom: 12),
                child: Text('هذه مسودة أُنشئت بعد الموافقة على طلبك. أدخل السعة والسعر وأكمل الباقة وملف الترخيص وبيانات البنك لإرسالها لمراجعة النشر.',
                    style: TextStyle(color: muted)),
              ),
            if (text(v['edit_status']).isNotEmpty)
              Card(
                color: goldSoft,
                margin: const EdgeInsets.only(bottom: 12),
                child: ListTile(
                  leading: const Icon(Icons.hourglass_top, color: brand),
                  title: Text(v['edit_status'] == 'editing' ? 'أكمل التعديلات واحفظها لإرسالها للمراجعة.' : 'تعديلاتك بانتظار موافقة الإدارة.'),
                  subtitle: const Text('تبقى البيانات المنشورة دون تغيير حتى موافقة المدير.'),
                ),
              ),
            _section('البيانات الأساسية', [
              _field(_name, 'اسم القاعة', required: true, max: 120),
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: DropdownButtonFormField<String>(
                  initialValue: governorates.containsKey(_governorate) ? _governorate : null,
                  isExpanded: true,
                  decoration: InputDecoration(labelText: tr('المحافظة *')),
                  items: [for (final name in governorates.keys) DropdownMenuItem(value: name, child: Text(name))],
                  validator: (value) => value == null ? 'اختر المحافظة' : null,
                  onChanged: (value) => setState(() {
                    _governorate = value ?? '';
                    _city = '';
                  }),
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: DropdownButtonFormField<String>(
                  key: ValueKey(_governorate),
                  initialValue: wilayas.contains(_city) ? _city : null,
                  isExpanded: true,
                  decoration: InputDecoration(labelText: tr('الولاية *')),
                  items: [for (final name in wilayas) DropdownMenuItem(value: name, child: Text(name))],
                  validator: (value) => value == null ? 'اختر الولاية' : null,
                  onChanged: (value) => setState(() => _city = value ?? ''),
                ),
              ),
              _field(_area, 'المنطقة / الحي', required: true),
              _field(_capacity, 'السعة (ضيف)', number: true, required: true),
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: DropdownButtonFormField<String>(
                  isExpanded: true,
                  initialValue: types.contains(_type) ? _type : null,
                  decoration: InputDecoration(labelText: tr('نوع القاعة *')),
                  items: [for (final name in types) DropdownMenuItem(value: name, child: Text(name))],
                  validator: (value) => value == null ? 'اختر النوع' : null,
                  onChanged: (value) => setState(() {
                    _type = value ?? '';
                    // A facility the new type does not offer is unticked, unless the venue already had it.
                    _chosen.removeWhere((name) => !_kept.contains(name) && !_offered(_catalog.firstWhere((item) => text(item['name']) == name, orElse: () => {})));
                  }),
                ),
              ),
              if (_catalog.isEmpty) _field(_features, 'المرافق والتجهيزات (افصل بينها بفاصلة)', lines: 2),
            ]),
            if (_catalog.isNotEmpty) _section('المرافق والتجهيزات', [
              ..._facilityPicker(),
              _field(_features, 'مرافق أخرى (اختياري، افصل بينها بفاصلة)', lines: 2),
            ]),
            _section('مواعيد الحجز', [
              Row(children: [
                Expanded(
                  child: OutlinedButton(onPressed: () => _pickTime(true), child: Text('الدخول: ${_start.isEmpty ? '—' : _start}')),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton(onPressed: () => _pickTime(false), child: Text('الخروج: ${_end.isEmpty ? '—' : _end}')),
                ),
              ]),
              const SizedBox(height: 6),
              const Text('حدد الوقتين في اليوم نفسه؛ سيظهران للعميل دون إمكانية تعديلهما.', style: TextStyle(color: muted, fontSize: 12)),
            ]),
            _section('الباقات والأسعار', detail: 'حدد اسم كل باقة وسعرها والخدمات التي تشملها. سعر القاعة الأساسي هو أقل سعر بين الباقات.', [
              for (final (index, package) in _packages.indexed)
                Container(
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(border: Border.all(color: line), borderRadius: BorderRadius.circular(12)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Row(children: [
                      Text('الباقة ${index + 1}', style: const TextStyle(fontWeight: FontWeight.w800)),
                      const Spacer(),
                      if (_packages.length > 1)
                        TextButton(
                          onPressed: () => setState(() => _packages.removeAt(index).dispose()),
                          child: const Text('إزالة الباقة', style: TextStyle(color: bad)),
                        ),
                    ]),
                    _field(package.name, 'اسم الباقة', required: true, max: 60),
                    _field(package.price, 'السعر', number: true, required: true),
                    _field(package.includes, 'ماذا تشمل الباقة؟ (افصل بفاصلة)', lines: 2),
                  ]),
                ),
              if (_packages.length < 5)
                OutlinedButton.icon(
                  onPressed: () => setState(() => _packages.add(_PackageFields({}))),
                  icon: const Icon(Icons.add),
                  label: const Text('إضافة باقة'),
                ),
            ]),
            _section('التأمين والإلغاء', [
              _field(_deposit, 'مبلغ التأمين', number: true),
              const Padding(
                padding: EdgeInsets.only(bottom: 12),
                child: Text('تستلم التأمين نقدًا من العميل، وتعيده له بعد المناسبة إذا لم يكن هناك ضرر. لا يدخل التأمين في مبلغ الحجز، ولا تستلمه المنصة. أي تغيير هنا يُطبّق على الحجوزات الجديدة فقط، وإذا ألغى العميل حجزًا لا يُسترد إيجاره يبقى الإيجار لك بعد خصم عمولة المنصة.', style: TextStyle(color: muted, fontSize: 12)),
              ),
              if (!hasCancellationItem) ...[
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: DropdownButtonFormField<String>(
                    initialValue: _cancellationPolicy,
                    isExpanded: true,
                    decoration: InputDecoration(labelText: tr('سياسة استرداد الإيجار عند الإلغاء')),
                    items: const [
                      DropdownMenuItem(value: 'non_refundable', child: Text('غير قابل للاسترداد')),
                      DropdownMenuItem(value: 'deadline', child: Text('استرداد كامل قبل الموعد بفترة محددة')),
                    ],
                    onChanged: (value) => setState(() => _cancellationPolicy = value ?? 'non_refundable'),
                  ),
                ),
                if (_cancellationPolicy == 'deadline') _field(_cancellationDays, 'الحد الأدنى للأيام قبل الموعد', number: true),
              ],
              const Text('إذا ألغى العميل حجزًا لا يُسترد إيجاره، يبقى الإيجار لك بعد خصم عمولة المنصة.',
                  style: TextStyle(color: muted, fontSize: 12)),
            ]),
            _section('سياسات القاعة', [
              for (final item in _policyItems) ...[
                Text(text(item['label_ar']), style: const TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                SegmentedButton<bool>(
                  emptySelectionAllowed: true,
                  segments: const [
                    ButtonSegment(value: true, label: Text('نعم')),
                    ButtonSegment(value: false, label: Text('لا')),
                  ],
                  selected: {if (_answers[text(item['id'])] != null) _answers[text(item['id'])]!},
                  onSelectionChanged: (value) => setState(() => _answers[text(item['id'])] = value.isEmpty ? null : value.first),
                ),
                if (item['kind'] == 'yes_no_days' && _answers[text(item['id'])] == true) ...[
                  const SizedBox(height: 8),
                  _field(_answerDays[text(item['id'])]!, 'المدة بالأيام قبل الموعد', number: true, required: true),
                ],
                const SizedBox(height: 12),
              ],
              _field(_policies, 'ملاحظات إضافية عن سياسات القاعة', lines: 3, max: 2000),
            ]),
            _section('العرض (اختياري)', [
              _field(_offerTitle, 'عنوان العرض', hint: tr('مثال: خصم الحجوزات المبكرة'), max: 120),
              _field(_offerDescription, 'تفاصيل العرض', lines: 2, max: 500),
              Row(children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final now = DateTime.now();
                      final picked = await showDatePicker(
                        context: context,
                        firstDate: now.add(const Duration(days: 1)),
                        lastDate: now.add(const Duration(days: 730)),
                        initialDate: DateTime.tryParse(_offerExpires) ?? now.add(const Duration(days: 7)),
                      );
                      if (picked != null) setState(() => _offerExpires = isoDate(picked));
                    },
                    icon: const Icon(Icons.event),
                    label: Text(_offerExpires.isEmpty ? 'تاريخ انتهاء العرض' : 'ينتهي $_offerExpires'),
                  ),
                ),
                if (_offerExpires.isNotEmpty)
                  IconButton(tooltip: tr('بلا تاريخ انتهاء'), onPressed: () => setState(() => _offerExpires = ''), icon: const Icon(Icons.close)),
              ]),
            ]),
            _section('الحساب البنكي',
                detail: widget.state.role == 'owner' && text(v['id']).isNotEmpty
                    ? 'تغيير بيانات البنك ينتظر موافقة الإدارة، وتُحوَّل المستحقات إلى الحساب الحالي حتى الموافقة.'
                    : '',
                [
              _field(_bankName, 'اسم البنك'),
              _field(_bankAccount, 'اسم صاحب الحساب'),
              _field(_bankIban, 'IBAN'),
              _field(_bankNumber, 'رقم الحساب البنكي', max: 24),
            ]),
            _section('الصور والترخيص', detail: 'الصور JPEG أو PNG أو WebP، وملف الترخيص PDF أو صورة. الترخيص لا يظهر للعملاء.', [
              if (text(v['image']).isNotEmpty) ...[
                const Text('صورة الغلاف الحالية', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                _ExistingImage(api: state.api, path: text(v['image']), onDelete: () => _deleteImage(null, text(v['image']))),
              ],
              if (gallery.isNotEmpty) ...[
                const SizedBox(height: 10),
                const Text('صور المعرض الحالية', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final item in gallery)
                    SizedBox(
                      width: 150,
                      child: _ExistingImage(api: state.api, path: text(item['path']), onDelete: () => _deleteImage(text(item['id']), text(item['path']))),
                    ),
                ]),
              ],
              if (licenses.isNotEmpty) ...[
                const SizedBox(height: 10),
                const Text('الترخيص البلدي الحالي (يظهر لك وللإدارة فقط)', style: TextStyle(fontWeight: FontWeight.w700)),
                for (final item in licenses)
                  ListTile(dense: true, leading: const Icon(Icons.picture_as_pdf_outlined), title: Text(text(item['name']))),
              ],
              const SizedBox(height: 12),
              _fileRow(_cover == null ? 'اختيار صورة غلاف جديدة' : 'تغيير صورة الغلاف', [if (_cover != null) _cover!], () async {
                final files = await _pick(images: true);
                if (files.isNotEmpty) setState(() => _cover = files.first);
              }, onClear: () => _cover = null),
              _fileRow('إضافة صور للمعرض', _gallery, () async {
                final files = await _pick(images: true, many: true);
                setState(() => _gallery.addAll(files.take(30 - _gallery.length)));
              }),
              _fileRow(licenses.isEmpty ? 'ملف الترخيص البلدي${_setupIncomplete ? ' *' : ''}' : 'تحديث الترخيص البلدي', [if (_license != null) _license!],
                  () async {
                final files = await _pick(images: false);
                if (files.isNotEmpty) setState(() => _license = files.first);
              }, onClear: () => _license = null),
            ]),
            if (_saving) ...[
              const LinearProgressIndicator(),
              const SizedBox(height: 6),
              Text(_progress, textAlign: TextAlign.center, style: const TextStyle(color: muted)),
            ],
            const SizedBox(height: 80),
          ]),
        ),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: FilledButton(
            onPressed: _saving ? null : _save,
            child: Text(_saving ? 'جارٍ الحفظ…' : 'حفظ التعديلات'),
          ),
        ),
      ),
    );
  }
}

class _ExistingImage extends StatelessWidget {
  const _ExistingImage({required this.api, required this.path, required this.onDelete});

  final OnsApi api;
  final String path;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        ClipRRect(borderRadius: BorderRadius.circular(10), child: NetImage(api, path, height: 110)),
        TextButton.icon(
          onPressed: onDelete,
          icon: const Icon(Icons.delete_outline, color: bad, size: 18),
          label: const Text('حذف الصورة', style: TextStyle(color: bad)),
        ),
      ]);
}
