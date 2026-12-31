import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'customer_pages.dart';
import 'event_planner.dart';
import 'format.dart';
import 'review_aspects.dart';
import 'widgets.dart';

List<Map<String, dynamic>> ownerVenues(AppState state) =>
    state.venues.where((venue) => venue['owner_id'] == state.user?['id']).toList();

String _moneyLines(List<Map<String, dynamic>> currencies, String field) {
  final lines = currencies.map((row) => money(row[field], row['currency'])).toList();
  return lines.isEmpty ? '—' : lines.join('\n');
}

class _Stat extends StatelessWidget {
  const _Stat(this.label, this.value, {this.note = '', this.color = brand, this.icon = Icons.insights});

  final String label;
  final String value;
  final String note;
  final Color color;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(children: [
            CircleAvatar(backgroundColor: goldSoft, child: Icon(icon, color: color)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(label, style: const TextStyle(color: muted, fontSize: 12)),
                const SizedBox(height: 2),
                Text(value, style: TextStyle(color: color, fontSize: 18, fontWeight: FontWeight.w800)),
                if (note.isNotEmpty) Text(note, style: const TextStyle(color: muted, fontSize: 11)),
              ]),
            ),
          ]),
        ),
      );
}

/// The owner's dashboard: the website's report with venue and date filters.
class OwnerDashboardTab extends StatefulWidget {
  const OwnerDashboardTab({super.key, required this.state, required this.go});

  final AppState state;
  final GoTo go;

  @override
  State<OwnerDashboardTab> createState() => _OwnerDashboardTabState();
}

class _OwnerDashboardTabState extends State<OwnerDashboardTab> {
  String _venueId = '';
  DateTimeRange? _range;
  Map<String, dynamic>? _report;
  String _error = '';
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = '';
    });
    final query = <String, String>{'page': '1'};
    if (_venueId.isNotEmpty) query['venue_id'] = _venueId;
    if (_range != null) {
      query['start'] = isoDate(_range!.start);
      query['end'] = isoDate(_range!.end);
    }
    try {
      final result = await widget.state.api.get('/api/owner/report?${Uri(queryParameters: query).query}');
      if (mounted) setState(() => _report = result);
    } on ApiError catch (failure) {
      if (mounted) setState(() => _error = failure.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _pickRange() async {
    final now = DateTime.now();
    final picked = await showDateRangePicker(
      context: context,
      firstDate: DateTime(now.year - 3),
      lastDate: DateTime(now.year + 3),
      initialDateRange: _range,
      helpText: tr('تاريخ المناسبة'),
    );
    if (picked == null) return;
    _range = picked;
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final state = widget.state;
    final venues = ownerVenues(state);
    final selected = _venueId.isEmpty ? venues : venues.where((venue) => venue['id'] == _venueId).toList();
    final counts = Map<String, dynamic>.from(_report?['counts'] as Map? ?? {});
    final currencies = listOf(_report?['currencies']);
    final earned = <String, double>{};
    for (final balance in listOf(state.data['payoutBalances'])) {
      if (_venueId.isNotEmpty && balance['venue_id'] != _venueId) continue;
      final currency = text(balance['currency']);
      earned[currency] = (earned[currency] ?? 0) + numberOf(balance['earned']);
    }
    final recent = listOf(_report?['bookings']).take(5).toList();
    return RefreshIndicator(
      onRefresh: () async {
        await state.reload();
        await _load();
      },
      child: ListView(padding: const EdgeInsets.all(16), children: [
        PageHeading(
          eyebrow: 'مساحة صاحب القاعة',
          title: 'أهلًا، ${text(state.user?['name'])} 👋',
          detail: 'طلباتك وقاعاتك مرتبطة بحسابك مباشرة.',
          actions: [
            OutlinedButton.icon(onPressed: () => widget.go('owner-calendar'), icon: const Icon(Icons.calendar_month), label: const Text('عرض التقويم')),
            OutlinedButton.icon(
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => OwnerInsightsPage(state: state))),
              icon: const Icon(Icons.insights),
              label: const Text('الإحصاءات والأسعار'),
            ),
          ],
        ),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: _venueId,
                decoration: InputDecoration(labelText: tr('القاعة')),
                items: [
                  const DropdownMenuItem(value: '', child: Text('كل القاعات')),
                  for (final venue in venues) DropdownMenuItem(value: text(venue['id']), child: Text(text(venue['name']))),
                ],
                onChanged: (value) {
                  _venueId = value ?? '';
                  _load();
                },
              ),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _pickRange,
                    icon: const Icon(Icons.date_range),
                    label: Text(_range == null ? 'كل التواريخ' : '${isoDate(_range!.start)} ← ${isoDate(_range!.end)}'),
                  ),
                ),
                if (_range != null || _venueId.isNotEmpty) ...[
                  const SizedBox(width: 8),
                  TextButton(
                    onPressed: () {
                      _range = null;
                      _venueId = '';
                      _load();
                    },
                    child: const Text('مسح الفلاتر'),
                  ),
                ],
              ]),
            ]),
          ),
        ),
        const SizedBox(height: 12),
        if (_loading && _report == null)
          const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
        else if (_error.isNotEmpty)
          Card(
            child: ListTile(
              leading: const Icon(Icons.error_outline, color: bad),
              title: Text(_error),
              trailing: TextButton(onPressed: _load, child: const Text('إعادة المحاولة')),
            ),
          )
        else ...[
          if (numberOf(counts['reschedules']) > 0)
            Card(
              color: const Color(0xFFFFF4E0),
              child: ListTile(
                leading: const Icon(Icons.edit_calendar_outlined, color: gold),
                title: const Text('طلبات تغيير موعد تنتظر قرارك', style: TextStyle(fontWeight: FontWeight.w700)),
                subtitle: const Text('التاريخ الجديد محجوز للعميل حتى ترد بالموافقة أو الرفض.'),
                trailing: Text('${counts['reschedules']}', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              ),
            ),
          for (final stat in [
            _Stat('القاعات التابعة لحسابك', '${selected.length}', icon: Icons.apartment_outlined),
            _Stat('حجوزات مؤكدة ومدفوعة', '${counts['confirmed_paid'] ?? 0}', icon: Icons.event_available_outlined),
            _Stat('إجمالي المبالغ المدفوعة', _moneyLines(currencies, 'gross'), icon: Icons.payments_outlined),
            _Stat('المبلغ المخصوم للإدارة', _moneyLines(currencies, 'commission'), note: 'للحجوزات المؤكدة والمدفوعة', color: bad, icon: Icons.percent),
            _Stat('صافي الحجوزات التقديري', _moneyLines(currencies, 'estimated_net'), note: 'قبل التحويلات · لا يمثل رصيد التحويل', color: gold, icon: Icons.account_balance_wallet_outlined),
            _Stat('مستحقاتك بعد الخصم', earned.isEmpty ? '—' : earned.entries.map((entry) => money(entry.value, entry.key)).join('\n'),
                note: 'لكل الوقت · لا تتأثر بفلاتر التاريخ', color: gold, icon: Icons.savings_outlined),
            _Stat('طلبات تنتظر قرارك', '${counts['pending'] ?? 0}', note: 'راجع المواعيد', color: Colors.blue, icon: Icons.schedule),
          ])
            Padding(padding: const EdgeInsets.only(bottom: 8), child: stat),
          SectionTitle('طلبات الحجوزات'),
          if (recent.isEmpty) const Text('لا توجد حجوزات مطابقة.', style: TextStyle(color: muted)),
          for (final booking in recent)
            Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                title: Text('${booking['venue']} · ${booking['customer'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text('${dateLabel(booking['date'])} · ${money(booking['total'], booking['currency'])}'),
                trailing: StatusChip(text(booking['status'])),
              ),
            ),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(onPressed: () => widget.go('owner-bookings'), child: const Text('إدارة الطلبات ←')),
          ),
        ],
      ]),
    );
  }
}

/// A month grid of the owner's bookings and closed days, like the website's calendar.
class OwnerCalendarTab extends StatefulWidget {
  const OwnerCalendarTab({super.key, required this.state, required this.go});

  final AppState state;
  final GoTo go;

  @override
  State<OwnerCalendarTab> createState() => _OwnerCalendarTabState();
}

class _OwnerCalendarTabState extends State<OwnerCalendarTab> {
  late DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);
  List<Map<String, dynamic>> _bookings = [];
  List<Map<String, dynamic>> _blocked = [];
  String _error = '';
  bool _loading = true;
  String? _selected;

  String get _monthKey => '${_month.year.toString().padLeft(4, '0')}-${_month.month.toString().padLeft(2, '0')}';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final key = _monthKey;
    setState(() {
      _loading = true;
      _error = '';
    });
    try {
      final result = await widget.state.api.get('/api/owner/calendar?month=$key');
      if (!mounted || key != _monthKey) return;
      setState(() {
        _bookings = listOf(result['bookings']);
        _blocked = listOf(result['blockedDates']);
      });
    } on ApiError catch (failure) {
      if (mounted) setState(() => _error = failure.message);
    } finally {
      if (mounted && key == _monthKey) setState(() => _loading = false);
    }
  }

  void _shift(int months) {
    _month = DateTime(_month.year, _month.month + months);
    _selected = null;
    _load();
  }

  @override
  Widget build(BuildContext context) {
    const days = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
    final first = DateTime(_month.year, _month.month).weekday % 7;
    final count = DateTime(_month.year, _month.month + 1, 0).day;
    final today = isoDate(DateTime.now());
    final monthLabel = latinDigits(intlMonth(_month));
    final selectedBookings = _bookings.where((item) => item['date'] == _selected).toList();
    final selectedBlocked = _blocked.where((item) => item['date'] == _selected).toList();
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        PageHeading(
          eyebrow: 'جدول أعمالك',
          title: 'التقويم والمواعيد',
          detail: 'حجوزات قاعات حسابك والأيام المغلقة.',
          actions: [
            OutlinedButton.icon(onPressed: () => widget.go('owner-venues'), icon: const Icon(Icons.event_busy), label: const Text('إدارة تواريخ القاعات')),
          ],
        ),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(children: [
              Row(children: [
                IconButton(tooltip: tr('الشهر السابق'), onPressed: () => _shift(-1), icon: const Icon(Icons.chevron_right)),
                Expanded(child: Text(monthLabel, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
                IconButton(tooltip: tr('الشهر التالي'), onPressed: () => _shift(1), icon: const Icon(Icons.chevron_left)),
              ]),
              if (_loading) const LinearProgressIndicator(minHeight: 2),
              if (_error.isNotEmpty)
                ListTile(title: Text(_error, style: const TextStyle(color: bad)), trailing: TextButton(onPressed: _load, child: const Text('إعادة المحاولة'))),
              GridView.count(
                crossAxisCount: 7,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                childAspectRatio: 0.8,
                children: [
                  for (final day in days)
                    Center(child: Text(day, style: const TextStyle(color: muted, fontSize: 11, fontWeight: FontWeight.w700))),
                  for (var index = 0; index < first; index++) const SizedBox.shrink(),
                  for (var day = 1; day <= count; day++)
                    Builder(builder: (context) {
                      final date = isoDate(DateTime(_month.year, _month.month, day));
                      final booked = _bookings.where((item) => item['date'] == date).toList();
                      final blocked = _blocked.any((item) => item['date'] == date);
                      final pending = booked.any((item) => item['status'] == 'pending');
                      final selected = _selected == date;
                      return InkWell(
                        borderRadius: BorderRadius.circular(10),
                        onTap: () => setState(() => _selected = date),
                        child: Container(
                          margin: const EdgeInsets.all(2),
                          decoration: BoxDecoration(
                            color: selected ? goldSoft : blocked ? const Color(0xFFF7E3E1) : null,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: date == today ? brand : line),
                          ),
                          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                            Text('$day', style: TextStyle(fontWeight: date == today ? FontWeight.w800 : FontWeight.w500)),
                            const SizedBox(height: 3),
                            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                              if (booked.isNotEmpty) _Dot(pending ? gold : brand),
                              if (blocked) const _Dot(bad),
                            ]),
                          ]),
                        ),
                      );
                    }),
                ],
              ),
              const SizedBox(height: 8),
              const Wrap(spacing: 14, children: [
                _Legend(brand, 'حجز'),
                _Legend(gold, 'بانتظار الموافقة'),
                _Legend(bad, 'يوم مغلق'),
              ]),
            ]),
          ),
        ),
        if (_selected != null) ...[
          SectionTitle(dateLabel(_selected)),
          if (selectedBookings.isEmpty && selectedBlocked.isEmpty) const Text('لا توجد مواعيد في هذا اليوم.', style: TextStyle(color: muted)),
          for (final item in selectedBlocked)
            Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(leading: const Icon(Icons.block, color: bad), title: Text('${blockedReasonLabel(item['reason'])}: ${item['venue'] ?? ''}'),
                  subtitle: text(item['note']).isEmpty ? null : Text(text(item['note']))),
            ),
          for (final item in selectedBookings)
            Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                leading: const Icon(Icons.event, color: brand),
                title: Text('${item['venue']} — ${item['customer'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text('${item['start'] ?? ''} – ${item['end'] ?? ''}'),
                trailing: StatusChip(text(item['status'])),
                onTap: () => widget.go('owner-bookings'),
              ),
            ),
        ],
      ]),
    );
  }
}

String intlMonth(DateTime month) {
  const names = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  return '${names[month.month - 1]} ${month.year}';
}

class _Dot extends StatelessWidget {
  const _Dot(this.color);

  final Color color;

  @override
  Widget build(BuildContext context) => Container(
        width: 7,
        height: 7,
        margin: const EdgeInsets.symmetric(horizontal: 1),
        decoration: BoxDecoration(color: color, shape: BoxShape.circle),
      );
}

class _Legend extends StatelessWidget {
  const _Legend(this.color, this.label);

  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        _Dot(color),
        const SizedBox(width: 4),
        Text(label, style: const TextStyle(fontSize: 12, color: muted)),
      ]);
}

class OwnerReviewsTab extends StatelessWidget {
  const OwnerReviewsTab({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final userId = state.user?['id'];
    final reviews = state.bookings.where((booking) => booking['owner_id'] == userId && numberOf(booking['rating']) > 0).toList()
      ..sort((a, b) => text(b['reviewed_at']).compareTo(text(a['reviewed_at'])));
    double average(Iterable<Map<String, dynamic>> items) =>
        items.isEmpty ? 0 : items.map((item) => numberOf(item['rating'])).reduce((a, b) => a + b) / items.length;
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        const PageHeading(eyebrow: 'تقييمات قاعاتك', title: 'التقييمات', detail: 'تقرأ تقييمات العملاء وتفاصيلها لكل حجز.'),
        Card(
          child: ListTile(
            leading: const Icon(Icons.star_rounded, color: gold, size: 32),
            title: Text('${average(reviews).toStringAsFixed(1)} / 5', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
            subtitle: Text('متوسط التقييمات من ${reviews.length} تقييمًا'),
          ),
        ),
        const SizedBox(height: 8),
        for (final venue in ownerVenues(state))
          Builder(builder: (context) {
            final items = reviews.where((item) => item['venue_id'] == venue['id']);
            return Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                title: Text(text(venue['name'])),
                trailing: Text('${average(items).toStringAsFixed(1)} / 5 · ${items.length}', style: const TextStyle(color: brand, fontWeight: FontWeight.w700)),
              ),
            );
          }),
        const SectionTitle('آراء العملاء'),
        if (reviews.isEmpty) const EmptyState('لا توجد تقييمات بعد', detail: 'ستظهر تقييمات الحجوزات المؤكدة والمدفوعة هنا.', icon: Icons.star_border),
        for (final booking in reviews)
          Card(
            margin: const EdgeInsets.only(bottom: 10),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(text(booking['venue']), style: const TextStyle(fontWeight: FontWeight.w800))),
                  Text('★ ${numberOf(booking['rating']).toStringAsFixed(0)} / 5', style: const TextStyle(color: gold, fontWeight: FontWeight.w800)),
                ]),
                Text('${booking['customer'] ?? ''} · حجز ${booking['id']}', style: const TextStyle(color: muted, fontSize: 12)),
                if (booking['review_criteria'] is Map) ...[
                  const SizedBox(height: 6),
                  Wrap(spacing: 6, runSpacing: 6, children: [
                    for (final entry in (booking['review_criteria'] as Map).entries)
                      if (entry.value is num && reviewAspectName(entry.key).isNotEmpty)
                        Chip(label: Text('${reviewAspectName(entry.key)} ${entry.value}/5', style: const TextStyle(fontSize: 12))),
                  ]),
                ],
                const SizedBox(height: 6),
                Text(text(booking['review']).isEmpty ? 'لم يكتب العميل تعليقًا.' : text(booking['review']),
                    style: TextStyle(color: text(booking['review']).isEmpty ? muted : ink)),
                const SizedBox(height: 4),
                Text(dateLabel(booking['reviewed_at']), style: const TextStyle(color: muted, fontSize: 11)),
              ]),
            ),
          ),
      ]),
    );
  }
}
