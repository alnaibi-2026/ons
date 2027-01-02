import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'engage.dart';
import 'booking_actions.dart';
import 'customer_screens.dart';
import 'event_planner.dart';
import 'format.dart';
import 'provider_extras.dart';
import 'service_directory.dart';
import 'venue_edit.dart';
import 'widgets.dart';

/// The administration sets how long dues wait after an event (at least the 48-hour objection window).
String _heldHelp(AppState state) {
  final days = (state.data['payoutHoldDays'] as num?)?.toInt() ?? 2;
  final period = days == 2 ? 'يومين' : days <= 10 ? '$days أيام' : '$days يومًا';
  return 'تصبح المستحقات قابلة للتحويل بعد $period من انتهاء المناسبة إذا لم يعترض العميل.';
}

String _path(String collection, dynamic id, String action) => '/api/$collection/${Uri.encodeComponent(text(id))}/$action';

/// Asks why the days are closed; null when the owner cancels.
Future<Map<String, String>?> _askBlockReason(BuildContext context) {
  var reason = 'external';
  final note = TextEditingController();
  return showDialog<Map<String, String>>(
    context: context,
    builder: (context) => StatefulBuilder(
      builder: (context, setDialog) => AlertDialog(
        title: const Text('سبب الإغلاق'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          DropdownButtonFormField<String>(
            isExpanded: true,
            initialValue: reason,
            decoration: InputDecoration(labelText: tr('سبب الإغلاق')),
            items: [
              const DropdownMenuItem(value: '', child: Text('بدون سبب')),
              for (final (value, label) in blockedReasons) DropdownMenuItem(value: value, child: Text(label)),
            ],
            onChanged: (value) => setDialog(() => reason = value ?? ''),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: note,
            maxLength: 120,
            decoration: InputDecoration(labelText: tr('ملاحظة لك (لا تظهر للعملاء)'), hintText: tr('مثال: حجز هاتفي باسم أبو محمد')),
          ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('إلغاء')),
          FilledButton(onPressed: () => Navigator.pop(context, {'reason': reason, 'note': note.text.trim()}), child: const Text('إغلاق الأيام')),
        ],
      ),
    ),
  );
}

Future<void> _pickAndToggleDate(BuildContext context, AppState state, String path, {required bool blocked, bool withReason = false}) async {
  final now = DateTime.now();
  final picked = await showDatePicker(
    context: context,
    initialDate: now.add(const Duration(days: 1)),
    firstDate: now,
    lastDate: now.add(const Duration(days: 730)),
    helpText: blocked ? 'اختر يومًا لإغلاقه' : 'اختر يومًا لإتاحته',
  );
  if (picked == null || !context.mounted) return;
  final details = blocked && withReason ? await _askBlockReason(context) : const <String, String>{};
  if (details == null) return;
  await state.act(() => state.api.put(path, {'date': isoDate(picked), 'blocked': blocked, ...details}),
      success: blocked ? 'أُغلق التاريخ أمام الحجوزات.' : 'أصبح التاريخ متاحًا.');
}

/// Closes or reopens every day from one date to another, as the website's "حجب أو إتاحة فترة".
Future<void> _pickAndToggleRange(BuildContext context, AppState state, String path, {bool withReason = false}) async {
  final now = DateTime.now();
  final range = await showDateRangePicker(
    context: context,
    firstDate: now.add(const Duration(days: 1)),
    lastDate: now.add(const Duration(days: 730)),
    helpText: tr('اختر الفترة'),
  );
  if (range == null || !context.mounted) return;
  final blocked = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: const Text('حجب أو إتاحة فترة'),
      content: Text('من ${dateLabel(isoDate(range.start))}\nإلى ${dateLabel(isoDate(range.end))}\n\n'
          'يشمل اليومين الأول والأخير. لا تُحجب أي أيام إذا تضمنت الفترة حجزًا قائمًا، والإتاحة تزيل الحجب اليدوي فقط.'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('إلغاء')),
        OutlinedButton(onPressed: () => Navigator.pop(context, false), child: const Text('إتاحة الفترة')),
        FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('حجب الفترة')),
      ],
    ),
  );
  if (blocked == null || !context.mounted) return;
  final details = blocked && withReason ? await _askBlockReason(context) : const <String, String>{};
  if (details == null) return;
  await state.act(
    () => state.api.put(path.replaceFirst('unavailable-dates', 'unavailable-date-range'),
        {'start': isoDate(range.start), 'end': isoDate(range.end), 'blocked': blocked, ...details}),
    success: blocked ? 'حُجبت الفترة المحددة.' : 'أُزيل الحجب اليدوي عن الفترة المحددة.',
  );
}

class BlockedDates extends StatelessWidget {
  const BlockedDates({super.key, required this.state, required this.dates, required this.path, this.details});

  final AppState state;
  final List<String> dates;
  final String path;

  /// Reason and note per closed day, for venues; null for providers, who give no reason.
  final Map<String, Map<String, dynamic>>? details;

  @override
  Widget build(BuildContext context) {
    final today = isoDate(DateTime.now());
    final upcoming = dates.where((date) => date.compareTo(today) >= 0).toList()..sort();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (upcoming.isEmpty) const Text('لا توجد أيام مغلقة.', style: TextStyle(color: muted)),
        for (final date in upcoming)
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.block, color: bad, size: 20),
            title: Text(dateLabel(date)),
            subtitle: details == null
                ? null
                : Text(
                    [blockedReasonLabel(details![date]?['reason']), text(details![date]?['note'])].where((part) => part.isNotEmpty).join(' · '),
                    style: const TextStyle(color: muted, fontSize: 12),
                  ),
            trailing: TextButton(
              onPressed: () => state.act(() => state.api.put(path, {'date': date, 'blocked': false}), success: 'أصبح التاريخ متاحًا.'),
              child: const Text('إتاحة'),
            ),
          ),
        const SizedBox(height: 6),
        Wrap(spacing: 8, runSpacing: 8, children: [
          OutlinedButton.icon(
            onPressed: () => _pickAndToggleDate(context, state, path, blocked: true, withReason: details != null),
            icon: const Icon(Icons.event_busy),
            label: const Text('إغلاق يوم'),
          ),
          OutlinedButton.icon(
            onPressed: () => _pickAndToggleRange(context, state, path, withReason: details != null),
            icon: const Icon(Icons.date_range),
            label: const Text('حجب أو إتاحة فترة'),
          ),
        ]),
      ],
    );
  }
}

// ---------------- Venue owner ----------------

List<Widget> ownerBookingActions(BuildContext context, AppState state, Map<String, dynamic> booking) {
  final status = text(booking['status']);
  // The admin reviews transfers to the platform's account; an owner only those sent to their own account before 2027-01.
  final canReviewPayment = booking['payment_method'] == 'bank_transfer' && booking['payment_review_status'] == 'pending_review'
      && booking['transfer_to'] != 'platform';
  return [
    if (status == 'pending') ...[
      FilledButton(
        onPressed: () async {
          if (await confirmDialog(context, 'قبول الطلب', 'سيُطلب من العميل إتمام الدفع لتأكيد الحجز.', action: 'قبول')) {
            await state.act(() => state.api.post(_path('bookings', booking['id'], 'approve')), success: 'قُبل الطلب وبانتظار دفع العميل.');
          }
        },
        child: const Text('قبول'),
      ),
      OutlinedButton(
        onPressed: () async {
          final values = await formDialog(context, 'رفض الطلب', [const FieldSpec('reason', 'سبب الرفض', lines: 3, minLength: 5)], action: 'رفض');
          if (values == null) return;
          await state.act(() => state.api.post(_path('bookings', booking['id'], 'reject'), {'reason': values['reason']}), success: 'رُفض الطلب.');
        },
        child: const Text('رفض'),
      ),
    ],
    if (status == 'confirmed' && booking['reschedule_status'] == 'pending') ...[
      ...rescheduleLines(booking),
      FilledButton(
        onPressed: () async {
          if (await confirmDialog(context, 'الموافقة على الموعد الجديد', 'ينتقل الحجز إلى التاريخ الجديد، ويُتاح التاريخ القديم لغيره.',
              action: 'الموافقة')) {
            await state.act(() => state.api.post(_path('bookings', booking['id'], 'reschedule-approve')), success: 'تغير موعد الحجز وأُبلغ العميل.');
          }
        },
        child: const Text('قبول الموعد الجديد'),
      ),
      OutlinedButton(
        onPressed: () async {
          final values = await formDialog(context, 'رفض تغيير الموعد', [const FieldSpec('reason', 'سبب الرفض', lines: 3, minLength: 5)], action: 'رفض');
          if (values == null) return;
          await state.act(() => state.api.post(_path('bookings', booking['id'], 'reschedule-reject'), {'reason': values['reason']}),
              success: 'رُفض طلب تغيير الموعد وأُبلغ العميل.');
        },
        child: const Text('رفض تغيير الموعد'),
      ),
    ],
    if (canReviewPayment) ...[
      FilledButton(
        onPressed: () async {
          if (await confirmDialog(context, 'قبول إيصال التحويل', 'تأكد من وصول المبلغ إلى حسابك قبل القبول.', action: 'قبول الإيصال')) {
            await state.act(() => state.api.post(_path('bookings', booking['id'], 'verify-payment')), success: 'تأكد الحجز.');
          }
        },
        child: const Text('قبول الإيصال'),
      ),
      OutlinedButton(
        onPressed: () async {
          final values = await formDialog(context, 'رفض الإيصال', [const FieldSpec('reason', 'السبب', lines: 3, minLength: 5)], action: 'رفض');
          if (values == null) return;
          await state.act(() => state.api.post(_path('bookings', booking['id'], 'reject-payment'), {'reason': values['reason']}), success: 'رُفض الإيصال.');
        },
        child: const Text('رفض الإيصال'),
      ),
    ],
  ];
}

class OwnerBookingsTab extends StatefulWidget {
  const OwnerBookingsTab({super.key, required this.state});

  final AppState state;

  @override
  State<OwnerBookingsTab> createState() => _OwnerBookingsTabState();
}

class _OwnerBookingsTabState extends State<OwnerBookingsTab> {
  String _filter = 'open';
  final _search = TextEditingController();
  String _query = '';
  List<Map<String, dynamic>>? _found;
  int _total = 0;
  int _page = 1;
  bool _searching = false;
  String _version = '';

  static const _serverStatus = {'open': 'action_required', 'confirmed': 'confirmed', 'all': 'all'};

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  /// Searches every booking of the owner on the server (the app only holds the latest 300), as the website does.
  Future<void> _runSearch({bool more = false}) async {
    final query = _search.text.trim();
    if (query.isEmpty) {
      setState(() {
        _query = '';
        _found = null;
      });
      return;
    }
    final page = more ? _page + 1 : 1;
    setState(() => _searching = true);
    try {
      final result = await widget.state.api.get('/api/owner/bookings?${Uri(queryParameters: {
            'search': query,
            'status': _serverStatus[_filter]!,
            'page': '$page',
          }).query}');
      if (!mounted) return;
      setState(() {
        _query = query;
        _page = page;
        _total = (result['total'] as num?)?.toInt() ?? 0;
        _found = [...(more ? _found ?? const <Map<String, dynamic>>[] : const <Map<String, dynamic>>[]), ...listOf(result['bookings'])];
        _version = text(widget.state.data['version']);
      });
    } on ApiError catch (failure) {
      widget.state.onMessage?.call(failure.message, error: true);
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  /// Saves the bookings in view as a CSV file the owner can open in Excel.
  Future<void> _export(List<Map<String, dynamic>> bookings) async {
    if (bookings.isEmpty) return widget.state.onMessage?.call('لا توجد حجوزات للتصدير.', error: true);
    String cell(dynamic value) => '"${text(value).replaceAll('"', '""')}"';
    final rows = [
      ['الحجز', 'العميل', 'البريد الإلكتروني', 'القاعة', 'التاريخ', 'البداية', 'النهاية', 'الضيوف', 'العملة', 'الإجمالي', 'الحالة', 'الدفع'],
      for (final booking in bookings)
        [
          booking['id'], booking['customer'], booking['customer_email'], booking['venue'], booking['date'], booking['start'], booking['end'],
          booking['guests'], booking['currency'], numberOf(booking['total']).toStringAsFixed(2), statusLabel(booking['status']),
          booking['payment_status'],
        ],
    ];
    final csv = '\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}';
    try {
      final saved = await FilePicker.saveFile(
        fileName: 'ons-bookings.csv',
        bytes: Uint8List.fromList(utf8.encode(csv)),
        mimeType: 'text/csv',
        dialogTitle: tr('تصدير الحجوزات'),
      );
      if (saved != null) widget.state.onMessage?.call('حُفظ ملف الحجوزات.');
    } catch (_) {
      widget.state.onMessage?.call('تعذر حفظ الملف على هذا الجهاز.', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = widget.state;
    final userId = state.user?['id'];
    if (_found != null && !_searching && _version != text(state.data['version'])) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _runSearch());
    }
    final all = state.bookings.where((booking) => booking['owner_id'] == userId).toList();
    final bookings = _found ??
        all.where((booking) {
          if (_filter == 'all') return true;
          if (_filter == 'open') {
            return ['pending', 'awaiting_payment'].contains(booking['status'])
                || booking['payment_review_status'] == 'pending_review'
                || booking['status'] == 'confirmed' && booking['reschedule_status'] == 'pending';
          }
          return booking['status'] == _filter;
        }).toList();
    const filters = {'open': 'بحاجة لإجراء', 'confirmed': 'مؤكدة', 'all': 'الكل'};
    return RefreshIndicator(
      onRefresh: () async {
        await state.reload();
        if (_found != null) await _runSearch();
      },
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            key: const ValueKey('owner-booking-search'),
            controller: _search,
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search),
              hintText: tr('ابحث برقم الحجز أو اسم العميل أو القاعة'),
              suffixIcon: _search.text.isEmpty && _found == null
                  ? null
                  : IconButton(
                      tooltip: tr('مسح'),
                      icon: const Icon(Icons.close),
                      onPressed: () {
                        _search.clear();
                        _runSearch();
                      },
                    ),
            ),
            onChanged: (_) => setState(() {}),
            onSubmitted: (_) => _runSearch(),
          ),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(
              child: Wrap(spacing: 8, children: [
                for (final entry in filters.entries)
                  ChoiceChip(
                    label: Text(entry.value),
                    selected: _filter == entry.key,
                    onSelected: (_) {
                      setState(() => _filter = entry.key);
                      if (_found != null) _runSearch();
                    },
                  ),
              ]),
            ),
            IconButton(
              key: const ValueKey('owner-bookings-export'),
              tooltip: tr('تصدير الحجوزات'),
              icon: const Icon(Icons.file_download_outlined, color: brand),
              onPressed: () => _export(bookings),
            ),
          ]),
          if (_found != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('${tr('نتائج البحث عن')} «$_query»: $_total', style: const TextStyle(color: muted, fontSize: 12)),
            ),
          if (_searching) const Padding(padding: EdgeInsets.all(12), child: Center(child: CircularProgressIndicator())),
          const SizedBox(height: 12),
          if (bookings.isEmpty && !_searching) const EmptyState('لا توجد طلبات هنا', detail: 'ستظهر الطلبات الجديدة هنا تلقائيًا.'),
          for (final booking in bookings)
            VenueBookingCard(state: state, booking: booking, showCustomer: true, actions: ownerBookingActions(context, state, booking)),
          if (_found != null && _found!.length < _total)
            OutlinedButton(onPressed: _searching ? null : () => _runSearch(more: true), child: const Text('عرض المزيد')),
        ],
      ),
    );
  }
}

class OwnerVenuesTab extends StatelessWidget {
  const OwnerVenuesTab({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final venues = state.venues.where((venue) => venue['owner_id'] == state.user?['id']).toList();
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (venues.isEmpty) const EmptyState('لا توجد قاعات مرتبطة بحسابك', icon: Icons.apartment_outlined),
          for (final venue in venues)
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: Card(
                clipBehavior: Clip.antiAlias,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    NetImage(state.api, text(venue['image']), height: 140),
                    Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(children: [
                            Expanded(child: Text(text(venue['name']), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
                            StatusChip(text(venue['status']), label: switch (venue['status']) {
                              'active' => 'منشورة',
                              'review' => 'قيد المراجعة',
                              _ => 'متوقفة',
                            }),
                          ]),
                          const SizedBox(height: 6),
                          InfoRow('السعر الأساسي', money(venue['price'])),
                          InfoRow('السعة', '${venue['capacity']} ضيف'),
                          if (numberOf(venue['deposit']) > 0) InfoRow('التأمين', money(venue['deposit'])),
                          if (venue['status'] == 'active')
                            SwitchListTile(
                              contentPadding: EdgeInsets.zero,
                              title: const Text('التأكيد الفوري', style: TextStyle(fontWeight: FontWeight.w700)),
                              subtitle: Text(venue['instant_booking'] == true
                                  ? 'تُقبل الطلبات مباشرة وينتقل العميل للدفع.'
                                  : 'تراجع كل طلب وتقبله بنفسك.'),
                              value: venue['instant_booking'] == true,
                              onChanged: (enabled) => state.act(
                                () => state.api.put(_path('venues', venue['id'], 'instant-booking'), {'enabled': enabled}),
                                success: enabled ? 'شُغّل التأكيد الفوري: تُقبل الطلبات الجديدة مباشرة.' : 'أُوقف التأكيد الفوري: ستراجع الطلبات بنفسك.',
                              ),
                            ),
                          Align(
                            alignment: AlignmentDirectional.centerStart,
                            child: TextButton.icon(
                              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => VenueVideosPage(state: state, venueId: text(venue['id'])))),
                              icon: const Icon(Icons.videocam_outlined),
                              label: Text('${tr('فيديوهات القاعة')} (${listOf(venue['videos']).length})'),
                            ),
                          ),
                          Wrap(spacing: 4, children: [
                            TextButton.icon(
                              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => PricingRulesPage(state: state, venue: venue))),
                              icon: const Icon(Icons.percent_rounded),
                              label: Text(hasPricingRules(venue['pricing_rules']) ? 'أسعار الأيام والمواسم ✓' : 'أسعار الأيام والمواسم'),
                            ),
                            TextButton.icon(
                              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => CalendarSyncPage(state: state, venue: venue))),
                              icon: const Icon(Icons.sync_rounded),
                              label: const Text('ربط التقويم'),
                            ),
                          ]),
                          const SectionTitle('الأيام المغلقة'),
                          BlockedDates(
                            state: state,
                            dates: (venue['blocked_dates'] as List? ?? const []).map((date) => '$date').toList(),
                            details: {
                              for (final item in listOf(venue['blocked_details'])) text(item['date']): item,
                            },
                            path: _path('venues', venue['id'], 'unavailable-dates'),
                          ),
                          const SizedBox(height: 8),
                          if (text(venue['edit_status']).isNotEmpty)
                            Container(
                              margin: const EdgeInsets.only(bottom: 8),
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(color: goldSoft, borderRadius: BorderRadius.circular(12)),
                              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                                Text(venue['edit_status'] == 'editing'
                                    ? 'أكمل التعديلات واحفظها لإرسالها للمراجعة.'
                                    : 'تبقى البيانات المنشورة دون تغيير حتى موافقة المدير.'),
                                Align(
                                  alignment: AlignmentDirectional.centerStart,
                                  child: TextButton(
                                    onPressed: () async {
                                      final ok = await confirmDialog(context, 'إلغاء التعديلات',
                                          'ستُحذف التعديلات غير المعتمدة وتبقى بيانات القاعة المنشورة كما هي.',
                                          action: 'إلغاء التعديلات', danger: true);
                                      if (!ok) return;
                                      await state.act(
                                        () => state.api.post(_path('venues', venue['id'], 'edit/discard'), {'revision': venue['edit_revision']}),
                                        success: 'أُلغيت التعديلات غير المعتمدة.',
                                      );
                                    },
                                    child: const Text('إلغاء التعديلات', style: TextStyle(color: bad)),
                                  ),
                                ),
                              ]),
                            ),
                          FilledButton.icon(
                            onPressed: () => Navigator.push(
                              context,
                              MaterialPageRoute(builder: (_) => VenueEditPage(state: state, venue: Map<String, dynamic>.from(venue))),
                            ),
                            icon: const Icon(Icons.edit_outlined, size: 18),
                            label: const Text('تعديل بيانات القاعة وصورها'),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class OwnerBalancesTab extends StatelessWidget {
  const OwnerBalancesTab({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final balances = listOf(state.data['payoutBalances']);
    final payouts = listOf(state.data['ownerPayouts']);
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (balances.isEmpty) const EmptyState('لا توجد مستحقات بعد', icon: Icons.account_balance_wallet_outlined),
          for (final balance in balances)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: BalanceCard(title: text(balance['venue']), rows: [
                ('المستحق', balance['earned']),
                ('موقوف مؤقتًا', balance['held']),
                ('حُوّل إليك', balance['transferred']),
                ('المتبقي للتحويل', balance['remaining']),
              ]),
            ),
          if (balances.isNotEmpty) Text(_heldHelp(state), style: const TextStyle(color: muted, fontSize: 12)),
          if (payouts.isNotEmpty) const SectionTitle('التحويلات'),
          for (final payout in payouts)
            Card(
              child: ListTile(
                title: Text(money(payout['amount'], payout['currency'])),
                subtitle: Text('${payout['venue']} · ${dateLabel(payout['transfer_date'])}${text(payout['reference']).isEmpty ? '' : '\nالمرجع: ${payout['reference']}'}'),
              ),
            ),
        ],
      ),
    );
  }
}

// ---------------- Service provider ----------------

List<Widget> providerBookingActions(BuildContext context, AppState state, Map<String, dynamic> booking) {
  if (booking['status'] != 'pending') return [];
  return [
    FilledButton(
      onPressed: () async {
        if (await confirmDialog(context, 'الموافقة على الطلب', 'سيُطلب من العميل إتمام الدفع.', action: 'موافقة')) {
          await state.act(() => state.api.post(_path('service-bookings', booking['id'], 'approve')), success: 'تمت الموافقة على الطلب.');
        }
      },
      child: const Text('موافقة'),
    ),
    OutlinedButton(
      onPressed: () async {
        if (await confirmDialog(context, 'رفض الطلب', 'سيُبلغ العميل برفض الطلب.', action: 'رفض', danger: true)) {
          await state.act(() => state.api.post(_path('service-bookings', booking['id'], 'reject')), success: 'رُفض الطلب.');
        }
      },
      child: const Text('رفض'),
    ),
  ];
}

class ProviderBookingsTab extends StatelessWidget {
  const ProviderBookingsTab({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final bookings = state.serviceBookings.where((booking) => booking['provider_id'] == state.user?['id']).toList();
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (bookings.isEmpty) const EmptyState('لا توجد طلبات خدمات بعد'),
          for (final booking in bookings) ServiceBookingCard(booking: booking, actions: providerBookingActions(context, state, booking)),
        ],
      ),
    );
  }
}

class ProviderServicesTab extends StatelessWidget {
  const ProviderServicesTab({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final services = state.services;
    final categories = (state.data['providerCategories'] as List? ?? const []).map((item) => '$item').toList();
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          ProviderCategoriesCard(state: state),
          Card(
            child: ListTile(
              key: const Key('provider-profile-row'),
              leading: const Icon(Icons.badge_outlined),
              title: const Text('ملفك للعملاء'),
              subtitle: Text(_profileSummary(state)),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ProviderProfilePage(state: state))),
            ),
          ),
          FilledButton.icon(
            onPressed: categories.isEmpty
                ? null
                : () => Navigator.push(context, MaterialPageRoute(builder: (_) => ServiceEditPage(state: state, categories: categories))),
            icon: const Icon(Icons.add),
            label: const Text('إضافة خدمة'),
          ),
          if (categories.isEmpty)
            const Padding(padding: EdgeInsets.only(top: 8), child: Text('حدد أنواع خدماتك أولًا لتضيف خدمة.', style: TextStyle(color: muted))),
          const SizedBox(height: 12),
          if (services.isEmpty) const EmptyState('لم تُضف خدمات بعد', icon: Icons.room_service_outlined),
          for (final service in services)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Card(
                child: ListTile(
                  contentPadding: const EdgeInsets.all(14),
                  title: Text(text(service['name']), style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text('${categoryLabel(service['category'])} · ${service['start']} – ${service['end']}\n'
                      '${service['active'] == 1 || service['active'] == true ? 'نشطة' : 'متوقفة'}'
                      '${serviceReviewNote(service) == null ? '' : '\n${tr(serviceReviewNote(service)!)}'}'),
                  isThreeLine: true,
                  trailing: Text(money(service['price']), style: const TextStyle(color: brand, fontWeight: FontWeight.w700)),
                  onTap: () => Navigator.push(
                      context, MaterialPageRoute(builder: (_) => ServiceEditPage(state: state, categories: categories, service: service))),
                ),
              ),
            ),
          ProviderPortfolioSection(state: state),
          const SectionTitle('الأيام التي لا تعمل فيها'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: BlockedDates(
                state: state,
                dates: (state.data['providerUnavailableDates'] as List? ?? const []).map((date) => '$date').toList(),
                path: '/api/provider/unavailable-dates',
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Where a provider's service stands with the administrator, or null when nothing waits.
String? serviceReviewNote(Map<String, dynamic> service) => switch (service['review_state']) {
      'pending_new' => 'بانتظار موافقة الإدارة · لا تظهر للعملاء بعد',
      'pending_edit' => 'تعديلاتك بانتظار موافقة الإدارة · يرى العملاء النسخة السابقة',
      'rejected' => 'لم تعتمدها الإدارة · عدّلها وأعد إرسالها',
      _ => null,
    };

class ServiceEditPage extends StatefulWidget {
  const ServiceEditPage({super.key, required this.state, required this.categories, this.service});

  final AppState state;
  final List<String> categories;
  final Map<String, dynamic>? service;

  @override
  State<ServiceEditPage> createState() => _ServiceEditPageState();
}

class _ServiceEditPageState extends State<ServiceEditPage> {
  final _form = GlobalKey<FormState>();
  late final Map<String, TextEditingController> _fields;
  late String _category;
  late String _policy;
  late bool _active;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final service = widget.service ?? {};
    _fields = {
      for (final key in ['name', 'description', 'vehicle_type', 'decoration_package', 'start', 'end'])
        key: TextEditingController(text: text(service[key])),
      'price': TextEditingController(text: service['price'] == null ? '' : text(service['price'])),
      'cancellation_days': TextEditingController(text: text(service['cancellation_days'] ?? 1)),
    };
    _category = widget.categories.contains(service['category']) ? text(service['category']) : widget.categories.first;
    _policy = service['cancellation_policy'] == 'deadline' ? 'deadline' : 'non_refundable';
    _active = service.isEmpty || service['active'] == 1 || service['active'] == true;
  }

  @override
  void dispose() {
    for (final controller in _fields.values) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _pickTime(String key) async {
    final parts = _fields[key]!.text.split(':');
    final start = _fields['start']!.text.split(':');
    // An empty end time opens four hours after the start, so the two are not the same by mistake.
    final suggested = key == 'end' && parts.length != 2 && start.length == 2
        ? TimeOfDay(hour: ((int.tryParse(start[0]) ?? 17) + 4).clamp(0, 23), minute: int.tryParse(start[1]) ?? 0)
        : const TimeOfDay(hour: 17, minute: 0);
    final picked = await showTimePicker(
      context: context,
      initialTime: parts.length == 2
          ? TimeOfDay(hour: int.tryParse(parts[0]) ?? 17, minute: int.tryParse(parts[1]) ?? 0)
          : suggested,
    );
    if (picked == null) return;
    setState(() => _fields[key]!.text = '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}');
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) {
      widget.state.onMessage?.call('راجع الحقول المطلوبة المظللة بالأحمر.', error: true);
      return;
    }
    if (_fields['end']!.text.compareTo(_fields['start']!.text) <= 0) {
      widget.state.onMessage?.call('وقت النهاية يجب أن يكون بعد وقت البداية في اليوم نفسه.', error: true);
      return;
    }
    setState(() => _busy = true);
    final service = widget.service;
    final body = {
      for (final key in ['name', 'description', 'vehicle_type', 'decoration_package', 'start', 'end']) key: _fields[key]!.text.trim(),
      'category': _category,
      'price': double.parse(_fields['price']!.text.trim()),
      'cancellation_policy': _policy,
      'cancellation_days': int.tryParse(_fields['cancellation_days']!.text.trim()) ?? 1,
      'active': _active,
    };
    final ok = await widget.state.act(
      () => service == null
          ? widget.state.api.post('/api/provider/services', body)
          : widget.state.api.patch('/api/provider/services/${Uri.encodeComponent(text(service['id']))}', body),
      success: 'حُفظت الخدمة.',
    );
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) Navigator.pop(context);
  }

  Widget _field(String key, String label, {bool number = false, int lines = 1, bool required = true}) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextFormField(
          controller: _fields[key],
          maxLines: lines,
          keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : null,
          decoration: InputDecoration(labelText: label),
          validator: (value) {
            final input = (value ?? '').trim();
            if (required && input.isEmpty) return 'هذا الحقل مطلوب';
            if (number && input.isNotEmpty && (double.tryParse(input) ?? 0) <= 0) return 'أدخل رقمًا أكبر من صفر';
            return null;
          },
        ),
      );

  Widget _time(String key, String label) => Expanded(
        child: TextFormField(
          controller: _fields[key],
          readOnly: true,
          onTap: () => _pickTime(key),
          decoration: InputDecoration(labelText: label, suffixIcon: const Icon(Icons.schedule)),
          validator: (value) => (value ?? '').isEmpty ? 'مطلوب' : null,
        ),
      );

  @override
  Widget build(BuildContext context) {
    final cars = _category == 'wedding_cars';
    return Scaffold(
      appBar: AppBar(title: Text(widget.service == null ? 'خدمة جديدة' : 'تعديل الخدمة')),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const Padding(
              padding: EdgeInsets.only(bottom: 12),
              child: Text('تراجع الإدارة الخدمة الجديدة وأي تعديل على بياناتها قبل أن يراه العملاء. أما إيقاف الخدمة وتشغيلها فيطبَّق فورًا.',
                  style: TextStyle(color: muted)),
            ),
            if (widget.service != null && serviceReviewNote(widget.service!) != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text([
                  serviceReviewNote(widget.service!)!,
                  if (widget.service!['review_state'] == 'rejected' && text(widget.service!['review_note']).isNotEmpty) text(widget.service!['review_note']),
                ].join('\n'), style: const TextStyle(color: brand, fontWeight: FontWeight.w600)),
              ),
            _field('name', 'اسم الخدمة أو الباقة'),
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: _category,
              decoration: InputDecoration(labelText: tr('النوع')),
              items: [for (final category in widget.categories) DropdownMenuItem(value: category, child: Text(categoryLabel(category)))],
              onChanged: (value) => setState(() => _category = value ?? _category),
            ),
            const SizedBox(height: 12),
            if (cars) ...[
              _field('vehicle_type', 'نوع السيارة'),
              _field('decoration_package', 'باقة الزينة'),
            ],
            _field('description', 'الوصف', lines: 3, required: false),
            _field('price', 'السعر (ر.ع.)', number: true),
            Row(children: [_time('start', 'البداية'), const SizedBox(width: 12), _time('end', 'النهاية')]),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: _policy,
              decoration: InputDecoration(labelText: tr('سياسة الإلغاء')),
              items: const [
                DropdownMenuItem(value: 'non_refundable', child: Text('غير قابل للاسترداد')),
                DropdownMenuItem(value: 'deadline', child: Text('استرداد قبل الموعد بعدد أيام')),
              ],
              onChanged: (value) => setState(() => _policy = value ?? _policy),
            ),
            const SizedBox(height: 12),
            if (_policy == 'deadline') _field('cancellation_days', 'عدد الأيام قبل الموعد', number: true),
            SwitchListTile(
              value: _active,
              title: const Text('الخدمة نشطة وتظهر للعملاء'),
              onChanged: (value) => setState(() => _active = value),
            ),
          ],
        ),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'جارٍ الحفظ…' : 'حفظ')),
        ),
      ),
    );
  }
}

class ProviderBalancesTab extends StatelessWidget {
  const ProviderBalancesTab({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final balances = listOf(state.data['serviceBalances']);
    final payouts = listOf(state.data['servicePayouts']);
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (balances.isEmpty) const EmptyState('لا توجد مستحقات بعد', icon: Icons.account_balance_wallet_outlined),
          for (final balance in balances)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: BalanceCard(title: 'مستحقات الخدمات', rows: [
                ('إجمالي المدفوع', balance['gross']),
                ('عمولة المنصة', balance['commission']),
                ('الصافي', balance['net']),
                ('موقوف مؤقتًا', balance['held']),
                ('حُوّل إليك', balance['transferred']),
                ('المتبقي للتحويل', balance['remaining']),
              ]),
            ),
          if (balances.isNotEmpty) Text(_heldHelp(state), style: const TextStyle(color: muted, fontSize: 12)),
          if (payouts.isNotEmpty) const SectionTitle('التحويلات'),
          for (final payout in payouts)
            Card(
              child: ListTile(
                title: Text(money(payout['amount'], payout['currency'])),
                subtitle: Text('${dateLabel(payout['transfer_date'])}${text(payout['reference']).isEmpty ? '' : '\nالمرجع: ${payout['reference']}'}'),
              ),
            ),
        ],
      ),
    );
  }
}

String _profileSummary(AppState state) {
  final profile = (state.data['providerProfile'] as Map?) ?? const {};
  final governorates = (profile['governorates'] as List? ?? const []).map((item) => '$item').toList();
  final where = governorates.isEmpty ? tr('كل محافظات عُمان') : governorates.join('، ');
  return text(profile['bio']).isEmpty ? '${tr('أضف نبذة تظهر للعملاء')} · $where' : where;
}
