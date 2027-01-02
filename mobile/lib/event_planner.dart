import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'engage.dart';
import 'customer_screens.dart';
import 'format.dart';
import 'widgets.dart';

// The event features, as on the website: the waiting list for taken dates, services chosen with a venue
// request, the event page's countdown, checklist and invitations, the owner's insights, and venue videos.

const _planLabels = {'held': 'بانتظار موافقة القاعة', 'sent': 'أُرسلت لمقدم الخدمة', 'failed': 'تعذر إرسالها', 'dropped': 'لم تُرسل'};
const _responses = {'pending': 'بانتظار الرد', 'yes': 'سيحضر', 'no': 'اعتذر'};
const _videoStatuses = {'pending': 'بانتظار مراجعة الإدارة', 'approved': 'معتمد ويظهر للعملاء', 'rejected': 'مرفوض'};

String _today() => isoDate(DateTime.now());

// ---------- Waiting list ----------

Future<void> joinWaitlist(BuildContext context, AppState state, String venueId, String date) async {
  if (state.isGuest) return showMessage(context, 'سجّل الدخول لتنضم إلى قائمة الانتظار.', error: true);
  final join = await confirmDialog(context, 'هذا اليوم محجوز', 'نبلغك بإشعار وبريد إذا توفر ${dateLabel(date)}. أول من يحجز يحصل عليه.', action: 'أبلغني إذا توفر');
  if (!join || !context.mounted) return;
  try {
    await state.api.post('/api/venues/${Uri.encodeComponent(venueId)}/waitlist', {'date': date});
    await state.reload();
    if (context.mounted) showMessage(context, 'أضفناك إلى قائمة الانتظار.');
  } on ApiError catch (failure) {
    if (context.mounted) showMessage(context, failure.message, error: true);
  }
}

class WaitlistSection extends StatelessWidget {
  const WaitlistSection({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final entries = listOf(state.data['waitlist']);
    if (entries.isEmpty) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionTitle('قائمة الانتظار'),
      const Text('نبلغك عندما يتوفر أحد هذه التواريخ. أول من يحجز يحصل عليه.', style: TextStyle(color: muted)),
      for (final entry in entries)
        Card(
          child: ListTile(
            leading: Icon(entry['status'] == 'notified' ? Icons.event_available : Icons.hourglass_top, color: entry['status'] == 'notified' ? good : gold),
            title: Text(text(entry['venue']), style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text('${dateLabel(entry['date'])} · ${tr(entry['status'] == 'notified' ? 'توفر الآن!' : 'ننتظر أن يتوفر')}'),
            trailing: Row(mainAxisSize: MainAxisSize.min, children: [
              if (entry['status'] == 'notified')
                TextButton(
                  onPressed: () {
                    final venue = state.venues.where((item) => item['id'] == entry['venue_id']).firstOrNull;
                    if (venue != null) Navigator.push(context, MaterialPageRoute(builder: (_) => BookVenuePage(state: state, venue: venue)));
                  },
                  child: const Text('احجز'),
                ),
              IconButton(
                tooltip: tr('إلغاء الانتظار'),
                icon: const Icon(Icons.close),
                onPressed: () async {
                  try {
                    await state.api.delete('/api/waitlist/${Uri.encodeComponent(text(entry['id']))}');
                    await state.reload();
                  } on ApiError catch (failure) {
                    if (context.mounted) showMessage(context, failure.message, error: true);
                  }
                },
              ),
            ]),
          ),
        ),
    ]);
  }
}

// ---------- Event package ----------

/// The services free on the chosen day, to send with the venue request; one service per provider.
class EventServicesPicker extends StatefulWidget {
  const EventServicesPicker({super.key, required this.state, required this.date, required this.onChanged});

  final AppState state;
  final String date;
  final ValueChanged<List<String>> onChanged;

  @override
  State<EventServicesPicker> createState() => _EventServicesPickerState();
}

class _EventServicesPickerState extends State<EventServicesPicker> {
  List<Map<String, dynamic>> _services = const [];
  final Set<String> _chosen = {};
  bool _loading = true;
  String _error = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(EventServicesPicker old) {
    super.didUpdateWidget(old);
    if (old.date != widget.date) {
      _chosen.clear();
      widget.onChanged(const []);
      _load();
    }
  }

  Future<void> _load() async {
    final date = widget.date;
    setState(() {
      _loading = true;
      _error = '';
    });
    try {
      final result = await widget.state.api.get('/api/service-availability?from=$date&to=$date');
      if (!mounted || date != widget.date) return;
      final busy = (result['unavailableProviderIds'] as List? ?? const []).map((id) => '$id').toSet();
      setState(() {
        _services = widget.state.services
            .where((service) => service['booking_enabled'] != false && service['provider_id'] != widget.state.user?['id'] && !busy.contains(text(service['provider_id'])))
            .toList();
        _loading = false;
      });
    } on ApiError catch (failure) {
      if (mounted) {
        setState(() {
          _error = failure.message;
          _loading = false;
        });
      }
    }
  }

  void _toggle(Map<String, dynamic> service, bool on) {
    setState(() {
      // A provider takes one booking a day, so choosing one of their services rules out the others.
      _chosen.removeWhere((id) => _services.any((item) => item['id'] == id && item['provider_id'] == service['provider_id']));
      if (on) _chosen.add(text(service['id']));
    });
    widget.onChanged(_chosen.toList());
  }

  @override
  Widget build(BuildContext context) {
    if (widget.state.services.isEmpty) return const SizedBox.shrink();
    final total = _services.where((item) => _chosen.contains(item['id'])).fold<double>(0, (sum, item) => sum + numberOf(item['price']));
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('أكمل مناسبتك (اختياري)', style: TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          const Text('اختر خدمات مع القاعة في طلب واحد. تُرسل لمقدميها بعد موافقة صاحب القاعة، ثم يوافق كل مقدم ويُدفع له وحده.',
              style: TextStyle(color: muted, fontSize: 12)),
          if (_loading) const Padding(padding: EdgeInsets.all(12), child: Center(child: CircularProgressIndicator())),
          if (_error.isNotEmpty) Text(_error, style: const TextStyle(color: bad)),
          if (!_loading && _error.isEmpty && _services.isEmpty)
            const Padding(padding: EdgeInsets.only(top: 8), child: Text('لا توجد خدمات متاحة في هذا التاريخ.', style: TextStyle(color: muted))),
          for (final service in _services)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: _chosen.contains(service['id']),
              onChanged: (value) => _toggle(service, value == true),
              title: Text(text(service['name'])),
              subtitle: Text('${categoryLabel(service['category'])} · ${text(service['provider_name'])} · ${money(service['price'])}'),
            ),
          if (_chosen.isNotEmpty) InfoRow('الخدمات المختارة (${_chosen.length})', money(total), strong: true),
        ]),
      ),
    );
  }
}

// ---------- Event page: countdown, package, checklist, invitation ----------

/// The parts of «مناسبتي» that come with the event: [extras] is the server's plan/tasks/invitation/themes,
/// and [onUpdate] receives the server's answer after each change.
class EventExtras extends StatelessWidget {
  const EventExtras({super.key, required this.state, required this.booking, required this.extras, required this.onUpdate});

  final AppState state;
  final Map<String, dynamic> booking;
  final Map<String, dynamic> extras;
  final ValueChanged<Map<String, dynamic>> onUpdate;

  String get _route => '/api/customer/events/${Uri.encodeComponent(text(booking['id']))}';

  Future<void> _call(BuildContext context, Future<Map<String, dynamic>> Function() request) async {
    try {
      onUpdate(await request());
    } on ApiError catch (failure) {
      if (context.mounted) showMessage(context, failure.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final plan = listOf(extras['plan']);
    final tasks = listOf(extras['tasks']);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _countdown(),
      if (plan.isNotEmpty) ...[
        const SectionTitle('باقة مناسبتك'),
        for (final item in plan)
          Card(
            child: ListTile(
              title: Text(text(item['service_name']), style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text([text(item['provider_name']), money(item['price']), if (item['status'] != 'sent') text(item['reason'])].where((part) => part.isNotEmpty).join(' · ')),
              trailing: Text(tr(_planLabels[item['status']] ?? text(item['status'])),
                  style: TextStyle(color: item['status'] == 'sent' ? good : item['status'] == 'held' ? gold : bad, fontSize: 12, fontWeight: FontWeight.w700)),
            ),
          ),
      ],
      if (extras['budget'] is Map) EventBudget(state: state, booking: booking, budget: Map<String, dynamic>.from(extras['budget'] as Map), onUpdate: onUpdate),
      _tasks(context, tasks),
      _invitation(context),
    ]);
  }

  Widget _countdown() {
    if (!['pending', 'awaiting_payment', 'confirmed'].contains(booking['status'])) return const SizedBox.shrink();
    final days = DateTime.parse(text(booking['date'])).difference(DateTime.parse(_today())).inDays;
    final label = days > 1 ? '$days ${tr('يومًا')}' : days == 1 ? tr('غدًا') : days == 0 ? tr('اليوم') : tr('انتهت المناسبة');
    return Card(
      color: goldSoft,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(children: [
          if (days >= 0) const Text('باقي على مناسبتك', style: TextStyle(color: muted)),
          Text(label, style: const TextStyle(color: brand, fontSize: 28, fontWeight: FontWeight.w800)),
          Text(dualDateLabel(booking['date']), style: const TextStyle(color: muted)),
        ]),
      ),
    );
  }

  Widget _tasks(BuildContext context, List<Map<String, dynamic>> tasks) {
    final done = tasks.where((task) => task['done'] == true).length;
    final today = _today();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        const Expanded(child: SectionTitle('قائمة المهام')),
        Text('$done / ${tasks.length}', style: const TextStyle(color: muted)),
        IconButton(
          tooltip: tr('إضافة مهمة'),
          icon: const Icon(Icons.add_task),
          onPressed: () async {
            final values = await formDialog(context, 'مهمة جديدة', const [FieldSpec('title', 'المهمة', minLength: 2)], action: 'إضافة');
            if (values == null || !context.mounted) return;
            await _call(context, () => state.api.post('$_route/tasks', {'title': values['title']}));
          },
        ),
      ]),
      LinearProgressIndicator(value: tasks.isEmpty ? 0 : done / tasks.length, color: brand, backgroundColor: line),
      Card(
        child: Column(children: [
          for (final task in tasks)
            CheckboxListTile(
              value: task['done'] == true,
              controlAffinity: ListTileControlAffinity.leading,
              onChanged: (value) => _call(context, () => state.api.patch('$_route/tasks/${task['id']}', {'done': value == true})),
              title: Text(text(task['title']),
                  style: TextStyle(decoration: task['done'] == true ? TextDecoration.lineThrough : null, color: task['done'] == true ? muted : ink)),
              subtitle: text(task['due_date']).isEmpty
                  ? null
                  : Text(dateLabel(task['due_date']),
                      style: TextStyle(color: task['done'] != true && text(task['due_date']).compareTo(today) < 0 ? bad : muted, fontSize: 12)),
              secondary: IconButton(
                tooltip: tr('حذف المهمة'),
                icon: const Icon(Icons.delete_outline, size: 20),
                onPressed: () => _call(context, () => state.api.delete('$_route/tasks/${task['id']}')),
              ),
            ),
        ]),
      ),
    ]);
  }

  Widget _invitation(BuildContext context) {
    final invitation = extras['invitation'] is Map ? Map<String, dynamic>.from(extras['invitation'] as Map) : null;
    if (booking['status'] != 'confirmed') {
      return const Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SectionTitle('الدعوات الرقمية'),
        Text('بعد تأكيد حجز القاعة يمكنك إنشاء دعوة، وإرسال رابط لكل ضيف ليؤكد حضوره ويحصل على رمز دخول.', style: TextStyle(color: muted)),
      ]);
    }
    if (invitation == null) {
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const SectionTitle('الدعوات الرقمية'),
        const Text('أنشئ دعوة، ثم أرسل لكل ضيف رابطه عبر واتساب. يؤكد الضيف حضوره ويعرض رمز QR عند الباب.', style: TextStyle(color: muted)),
        const SizedBox(height: 8),
        FilledButton.icon(onPressed: () => _editInvitation(context, null), icon: const Icon(Icons.mail_outline), label: const Text('أنشئ دعوتك')),
      ]);
    }
    final totals = Map<String, dynamic>.from(invitation['totals'] as Map? ?? {});
    final guests = listOf(invitation['guests']);
    Widget stat(String label, dynamic value) => Expanded(
          child: Column(children: [
            Text('${value ?? 0}', style: const TextStyle(color: brand, fontSize: 20, fontWeight: FontWeight.w800)),
            Text(label, textAlign: TextAlign.center, style: const TextStyle(color: muted, fontSize: 11)),
          ]),
        );
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Expanded(child: SectionTitle(text(invitation['title']))),
        IconButton(tooltip: tr('تعديل الدعوة'), icon: const Icon(Icons.edit_outlined), onPressed: () => _editInvitation(context, invitation)),
      ]),
      Card(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Row(children: [
            stat(tr('المدعوون'), totals['guests']),
            stat(tr('سيحضرون'), totals['attending']),
            stat(tr('اعتذروا'), totals['no']),
            stat(tr('بانتظار الرد'), totals['pending']),
            stat(tr('دخلوا'), totals['checked_in']),
          ]),
        ),
      ),
      Wrap(spacing: 8, runSpacing: 8, children: [
        FilledButton.icon(onPressed: () => _addGuests(context), icon: const Icon(Icons.person_add_alt), label: const Text('إضافة ضيوف')),
        OutlinedButton.icon(
          onPressed: () async {
            await Clipboard.setData(ClipboardData(text: text(invitation['door_link'])));
            if (context.mounted) showMessage(context, 'نُسخ رابط الاستقبال. أرسله لمن يستقبل الضيوف فقط.');
          },
          icon: const Icon(Icons.qr_code_scanner),
          label: const Text('رابط الاستقبال'),
        ),
      ]),
      const SizedBox(height: 6),
      const Text('رابط الاستقبال لمن يقف على الباب: يفتحه في هاتفه مرة، ثم يمسح رمز كل ضيف بالكاميرا فيُسجَّل دخوله.', style: TextStyle(color: muted, fontSize: 12)),
      for (final guest in guests) _guestCard(context, invitation, guest),
    ]);
  }

  Widget _guestCard(BuildContext context, Map<String, dynamic> invitation, Map<String, dynamic> guest) {
    final share = '${guest['name']}، ${text(invitation['hosts']).isEmpty ? '' : '${invitation['hosts']} '}${tr('يتشرفون بدعوتك إلى')} ${invitation['title']}.\n${tr('أكّد حضورك من هنا:')} ${guest['link']}';
    final response = text(guest['response']);
    final checkedIn = text(guest['checked_in_at']).isNotEmpty;
    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 10, 6, 6),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text(text(guest['name']), style: const TextStyle(fontWeight: FontWeight.w700))),
            Text('${tr(_responses[response] ?? response)}${checkedIn ? ' · ${tr('دخل ✓')}' : ''}',
                style: TextStyle(color: response == 'yes' ? good : response == 'no' ? bad : muted, fontSize: 12, fontWeight: FontWeight.w700)),
          ]),
          Text('${response == 'yes' ? '${guest['attending']} / ' : ''}${guest['seats']} ${tr('مقاعد')}${text(guest['phone']).isEmpty ? '' : ' · ${guest['phone']}'}',
              style: const TextStyle(color: muted, fontSize: 12)),
          Wrap(children: [
            TextButton.icon(
              onPressed: () => launchUrl(Uri.parse('https://wa.me/${text(guest['phone']).replaceAll('+', '')}?text=${Uri.encodeComponent(share)}'),
                  mode: LaunchMode.externalApplication),
              icon: const Icon(Icons.send_outlined, size: 18),
              label: const Text('واتساب'),
            ),
            TextButton.icon(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: share));
                if (context.mounted) showMessage(context, 'نُسخت الدعوة مع رابط الضيف.');
              },
              icon: const Icon(Icons.copy, size: 18),
              label: const Text('نسخ'),
            ),
            TextButton(
              onPressed: () => _call(context, () => state.api.patch('$_route/invitation/guests/${guest['id']}', {'checked_in': !checkedIn})),
              child: Text(checkedIn ? 'إلغاء الدخول' : 'تسجيل دخول'),
            ),
            IconButton(
              tooltip: tr('حذف الضيف'),
              icon: const Icon(Icons.delete_outline, size: 20),
              onPressed: () async {
                if (!await confirmDialog(context, 'حذف الضيف', 'ستُلغى دعوة ${guest['name']} ولن يعمل رابطه.', action: 'حذف', danger: true)) return;
                if (context.mounted) await _call(context, () => state.api.delete('$_route/invitation/guests/${guest['id']}'));
              },
            ),
          ]),
        ]),
      ),
    );
  }

  Future<void> _editInvitation(BuildContext context, Map<String, dynamic>? current) async {
    final themes = Map<String, dynamic>.from(extras['themes'] as Map? ?? {'classic': 'كلاسيكي'});
    var theme = text(current?['theme']).isEmpty ? themes.keys.first : text(current?['theme']);
    final title = TextEditingController(text: text(current?['title']).isEmpty ? tr('حفل زفاف') : text(current?['title']));
    final hosts = TextEditingController(text: text(current?['hosts']));
    final message = TextEditingController(text: text(current?['message']));
    final save = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: Text(current == null ? 'إنشاء الدعوة' : 'تعديل الدعوة'),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              TextField(controller: title, maxLength: 80, decoration: InputDecoration(labelText: tr('عنوان الدعوة'))),
              TextField(controller: hosts, maxLength: 120, decoration: InputDecoration(labelText: tr('أصحاب الدعوة'), hintText: tr('مثال: عائلة الأحمد'))),
              TextField(controller: message, maxLength: 600, maxLines: 4, decoration: InputDecoration(labelText: tr('نص الدعوة'))),
              DropdownButtonFormField<String>(
                initialValue: theme,
                decoration: InputDecoration(labelText: tr('التصميم')),
                items: [for (final entry in themes.entries) DropdownMenuItem(value: entry.key, child: Text(text(entry.value)))],
                onChanged: (value) => setLocal(() => theme = value ?? theme),
              ),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('إلغاء')),
            FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('حفظ')),
          ],
        ),
      ),
    );
    if (save != true || !context.mounted) return;
    await _call(context, () => state.api.put('$_route/invitation', {'title': title.text.trim(), 'hosts': hosts.text.trim(), 'message': message.text.trim(), 'theme': theme}));
  }

  Future<void> _addGuests(BuildContext context) async {
    final values = await formDialog(context, 'إضافة ضيوف', const [FieldSpec('guests', 'ضيف في كل سطر: الاسم، الهاتف، المقاعد', lines: 8, hint: 'سالم أحمد، 96891234567، 2')],
        action: 'إضافة', note: 'الهاتف وعدد المقاعد اختياريان.');
    if (values == null || !context.mounted) return;
    final guests = [
      for (final line in (values['guests'] ?? '').split('\n').map((line) => line.trim()).where((line) => line.isNotEmpty))
        () {
          final parts = line.split(RegExp('[,،]')).map((part) => part.trim()).toList();
          return {'name': parts[0], 'phone': parts.length > 1 ? parts[1] : '', 'seats': parts.length > 2 ? int.tryParse(latinDigits(parts[2])) ?? 1 : 1};
        }(),
    ];
    if (guests.isEmpty) return;
    await _call(context, () => state.api.post('$_route/invitation/guests', {'guests': guests}));
  }
}

// ---------- Owner insights ----------

class OwnerInsightsPage extends StatefulWidget {
  const OwnerInsightsPage({super.key, required this.state});

  final AppState state;

  @override
  State<OwnerInsightsPage> createState() => _OwnerInsightsPageState();
}

class _OwnerInsightsPageState extends State<OwnerInsightsPage> {
  Map<String, dynamic>? _data;
  String _venueId = '';
  String _error = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = '');
    try {
      final result = await widget.state.api.get('/api/owner/insights${_venueId.isEmpty ? '' : '?venue_id=${Uri.encodeComponent(_venueId)}'}');
      if (mounted) setState(() => _data = result);
    } on ApiError catch (failure) {
      if (mounted) setState(() => _error = failure.message);
    }
  }

  Widget _bars(List<Map<String, dynamic>> items, double Function(Map<String, dynamic>) value, String Function(Map<String, dynamic>) label, {String suffix = ''}) {
    final top = items.map(value).fold<double>(1, (max, item) => item > max ? item : max);
    return SizedBox(
      height: 150,
      child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        for (final item in items)
          Expanded(
            child: Tooltip(
              message: '${label(item)}: ${value(item).round()}$suffix',
              child: Column(mainAxisAlignment: MainAxisAlignment.end, children: [
                Text('${value(item).round()}$suffix', style: const TextStyle(fontSize: 10)),
                const SizedBox(height: 2),
                Container(
                  height: 100 * value(item) / top + 2,
                  margin: const EdgeInsets.symmetric(horizontal: 3),
                  decoration: const BoxDecoration(color: brand, borderRadius: BorderRadius.vertical(top: Radius.circular(4))),
                ),
                const SizedBox(height: 4),
                Text(label(item), maxLines: 2, textAlign: TextAlign.center, style: const TextStyle(color: muted, fontSize: 9)),
              ]),
            ),
          ),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    return Scaffold(
      appBar: AppBar(title: const Text('الإحصاءات والأسعار')),
      body: _error.isNotEmpty
          ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [Text(_error), TextButton(onPressed: _load, child: const Text('إعادة المحاولة'))]))
          : data == null
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(padding: const EdgeInsets.all(16), children: [
                    if (listOf(data['venues']).length > 1)
                      DropdownButtonFormField<String>(
                        initialValue: _venueId,
                        decoration: InputDecoration(labelText: tr('القاعة')),
                        items: [
                          DropdownMenuItem(value: '', child: Text(tr('كل القاعات'))),
                          for (final venue in listOf(data['venues'])) DropdownMenuItem(value: text(venue['id']), child: Text(text(venue['name']))),
                        ],
                        onChanged: (value) {
                          _venueId = value ?? '';
                          _load();
                        },
                      ),
                    if (listOf(data['venues']).isEmpty) const EmptyState('لا توجد قاعات بعد', detail: 'تظهر الإحصاءات بعد إضافة قاعتك.'),
                    for (final item in listOf(data['insights'])) ..._venue(item, listOf(data['insights']).length > 1),
                    const Text('الاقتراحات إرشادية ولا تغير أسعارك.', style: TextStyle(color: muted, fontSize: 12)),
                  ]),
                ),
    );
  }

  List<Widget> _venue(Map<String, dynamic> item, bool named) {
    final funnel = Map<String, dynamic>.from(item['funnel'] as Map? ?? {});
    final waitlist = listOf(item['waitlist']);
    final waiting = waitlist.fold<double>(0, (sum, row) => sum + numberOf(row['waiting'])).round();
    Widget stat(String label, String value) => Expanded(
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: Column(children: [
                Text(value, style: const TextStyle(color: brand, fontSize: 18, fontWeight: FontWeight.w800)),
                Text(label, textAlign: TextAlign.center, style: const TextStyle(color: muted, fontSize: 11)),
              ]),
            ),
          ),
        );
    return [
      if (named) SectionTitle(text(item['venue'])),
      Row(children: [
        stat(tr('قبول الطلبات'), '${funnel['acceptance'] ?? 0}%'),
        stat(tr('الطلبات (6 أشهر)'), '${funnel['requests'] ?? 0}'),
        stat(tr('يحجزون قبل'), item['lead_days'] == null ? '—' : '${item['lead_days']} ${tr('يومًا')}'),
        stat(tr('بالانتظار'), '$waiting'),
      ]),
      const SectionTitle('اقتراحات'),
      for (final tip in listOf(item['suggestions']))
        Card(child: ListTile(leading: const Icon(Icons.lightbulb_outline, color: gold), title: Text(text(tip['text']), style: const TextStyle(fontSize: 13)))),
      const SectionTitle('الإشغال في الأشهر القادمة'),
      _bars(listOf(item['upcoming']), (month) => numberOf(month['occupancy']), (month) => text(month['label']), suffix: '%'),
      const SectionTitle('أكثر الأيام طلبًا'),
      _bars(listOf(item['weekdays']), (day) => numberOf(day['bookings']), (day) => text(day['label'])),
      const SectionTitle('الحجوزات المؤكدة في آخر 12 شهرًا'),
      _bars(listOf(item['past']), (month) => numberOf(month['bookings']), (month) => text(month['label']).split(' ').first),
      if (waitlist.isNotEmpty) ...[
        const SectionTitle('تواريخ عليها انتظار'),
        for (final row in waitlist) InfoRow(dateLabel(row['date']), '${row['waiting']} ${tr('عميل')}'),
      ],
      const SizedBox(height: 12),
    ];
  }
}

// ---------- Venue videos ----------

/// The approved videos on the venue page; each opens in the phone's video player.
class VenueVideosStrip extends StatelessWidget {
  const VenueVideosStrip({super.key, required this.state, required this.venue});

  final AppState state;
  final Map<String, dynamic> venue;

  @override
  Widget build(BuildContext context) {
    final videos = listOf(venue['videos']).where((video) => video['status'] == null || video['status'] == 'approved').toList();
    if (videos.isEmpty) return const SizedBox.shrink();
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('فيديوهات القاعة', style: TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          SizedBox(
            height: 96,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: videos.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (context, index) => InkWell(
                borderRadius: BorderRadius.circular(10),
                onTap: () => launchUrl(Uri.parse(state.api.mediaUrl(text(videos[index]['path']))), mode: LaunchMode.externalApplication),
                child: Container(
                  width: 150,
                  decoration: BoxDecoration(color: brandDeep, borderRadius: BorderRadius.circular(10)),
                  padding: const EdgeInsets.all(8),
                  child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                    const Icon(Icons.play_circle_fill, color: Colors.white, size: 40),
                    Text(text(videos[index]['name']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 12)),
                  ]),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}

/// The owner's videos for one venue: upload an MP4, see its review status, delete.
class VenueVideosPage extends StatefulWidget {
  const VenueVideosPage({super.key, required this.state, required this.venueId});

  final AppState state;
  final String venueId;

  @override
  State<VenueVideosPage> createState() => _VenueVideosPageState();
}

class _VenueVideosPageState extends State<VenueVideosPage> {
  bool _busy = false;

  Future<void> _upload() async {
    final picked = (await FilePicker.pickFiles(type: FileType.video)).firstOrNull;
    if (picked == null) return;
    final file = picked.xFile;
    final size = await file.length();
    if (!mounted) return;
    if (size > 60 * 1024 * 1024) return showMessage(context, 'حجم الفيديو أكبر من 60 ميغابايت.', error: true);
    setState(() => _busy = true);
    try {
      final name = picked.name.replaceAll(RegExp(r'\.[^.]+$'), '');
      await widget.state.api.upload('/api/venues/${Uri.encodeComponent(widget.venueId)}/videos?name=${Uri.encodeComponent(name)}', file.openRead(), size, 'video/mp4');
      await widget.state.reload();
      if (mounted) showMessage(context, 'رُفع الفيديو، ويظهر للعملاء بعد مراجعة الإدارة.');
    } on ApiError catch (failure) {
      if (mounted) showMessage(context, failure.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.state,
        builder: (context, _) {
          final venue = widget.state.venues.where((item) => item['id'] == widget.venueId).firstOrNull ?? const {};
          final videos = listOf(venue['videos']);
          return Scaffold(
            appBar: AppBar(title: const Text('فيديوهات القاعة')),
            body: ListView(padding: const EdgeInsets.all(16), children: [
              Text(text(venue['name']), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              const Text('حتى 5 فيديوهات MP4 لكل قاعة، كل منها حتى 60 ميغابايت. تراجع الإدارة الفيديو قبل ظهوره للعملاء.', style: TextStyle(color: muted)),
              const SizedBox(height: 12),
              if (videos.isEmpty) const EmptyState('لا توجد فيديوهات بعد', icon: Icons.videocam_outlined),
              for (final video in videos)
                Card(
                  child: ListTile(
                    leading: const Icon(Icons.movie_outlined, color: brand),
                    title: Text(text(video['name'])),
                    subtitle: Text([tr(_videoStatuses[video['status']] ?? text(video['status'])), text(video['reason'])].where((part) => part.isNotEmpty).join(' · ')),
                    onTap: () => launchUrl(Uri.parse(widget.state.api.mediaUrl(text(video['path']))), mode: LaunchMode.externalApplication),
                    trailing: IconButton(
                      tooltip: tr('حذف'),
                      icon: const Icon(Icons.delete_outline),
                      onPressed: () async {
                        if (!await confirmDialog(context, 'حذف الفيديو', 'سيُحذف الفيديو نهائيًا.', action: 'حذف', danger: true)) return;
                        try {
                          await widget.state.api.delete('/api/venues/${Uri.encodeComponent(widget.venueId)}/videos/${video['id']}');
                          await widget.state.reload();
                        } on ApiError catch (failure) {
                          if (context.mounted) showMessage(context, failure.message, error: true);
                        }
                      },
                    ),
                  ),
                ),
            ]),
            bottomNavigationBar: SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: FilledButton.icon(
                  onPressed: _busy || videos.where((video) => video['status'] != 'rejected').length >= 5 ? null : _upload,
                  icon: const Icon(Icons.upload),
                  label: Text(_busy ? 'جارٍ رفع الفيديو…' : 'رفع فيديو'),
                ),
              ),
            ),
          );
        },
      );
}
