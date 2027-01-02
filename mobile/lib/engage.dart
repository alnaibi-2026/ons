import 'dart:async';

import 'package:flutter/services.dart';
import 'package:hijri/hijri_calendar.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'customer_screens.dart';
import 'format.dart';
import 'widgets.dart';

// The engagement features, as on the website: messages and quotes, day and season prices, discount codes,
// trust badges, the Hijri date, the event budget, the family vote link and inviting a friend.

// ---------- Hijri date ----------

const _hijriMonths = ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];
const _hijriMonthsEn = ['Muharram', 'Safar', 'Rabi al-Awwal', 'Rabi al-Thani', 'Jumada al-Ula', 'Jumada al-Akhirah', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhu al-Qadah', 'Dhu al-Hijjah'];

/// The Umm al-Qura Hijri date of a YYYY-MM-DD, as the website shows it; '' when it cannot be read.
String hijriLabel(dynamic value) {
  final raw = text(value);
  if (raw.length < 10) return '';
  final date = DateTime.tryParse(raw.substring(0, 10));
  if (date == null) return '';
  try {
    final hijri = HijriCalendar.fromDate(date);
    return isEnglish
        ? '${hijri.hDay} ${_hijriMonthsEn[hijri.hMonth - 1]} ${hijri.hYear} AH'
        : '${hijri.hDay} ${_hijriMonths[hijri.hMonth - 1]} ${hijri.hYear} هـ';
  } catch (_) {
    return '';
  }
}

/// The Gregorian date with its Hijri date after it.
String dualDateLabel(dynamic value) {
  final hijri = hijriLabel(value);
  return hijri.isEmpty ? dateLabel(value) : '${dateLabel(value)} · $hijri';
}

// ---------- Day and season prices (the same rules as pricing-rules.js on the server) ----------

const priceWeekdays = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

class DatedPrice {
  const DatedPrice(this.price, this.amount, this.label);
  final double price;

  /// Rials added to (or, when negative, taken from) the package price on this date.
  final double amount;
  final String label;
}

double _round3(double value) => (value * 1000).round() / 1000;

/// Rules in rials; anything else (older percentages, without `unit`) counts as no rule.
bool _amountRules(dynamic rules) => rules is Map && rules['unit'] == 'amount';

List<double> _ruleWeekdays(dynamic rules) {
  final list = _amountRules(rules) && rules['weekdays'] is List ? rules['weekdays'] as List : const [];
  return list.length == 7 ? [for (final value in list) numberOf(value)] : List.filled(7, 0.0);
}

List<Map<String, dynamic>> _ruleSeasons(dynamic rules) => _amountRules(rules) ? listOf(rules['seasons']) : [];

/// A package price on a date: the package price plus the season's amount, or else the weekday's; never below 1.
DatedPrice priceForDate(dynamic basePrice, dynamic rules, String date) {
  final base = numberOf(basePrice);
  final parsed = DateTime.tryParse(date);
  if (parsed == null || date.length != 10) return DatedPrice(base, 0, '');
  final season = _ruleSeasons(rules).where((item) => text(item['from']).compareTo(date) <= 0 && date.compareTo(text(item['to'])) <= 0).firstOrNull;
  final day = DateTime.utc(parsed.year, parsed.month, parsed.day).weekday % 7;
  final amount = season != null ? numberOf(season['amount']) : _ruleWeekdays(rules)[day];
  if (amount == 0) return DatedPrice(base, 0, '');
  final price = _round3(base + amount);
  return DatedPrice(price < 1 ? 1 : price, amount, season != null ? text(season['name']) : priceWeekdays[day]);
}

bool hasPricingRules(dynamic rules) => _ruleWeekdays(rules).any((value) => value != 0) || _ruleSeasons(rules).any((season) => numberOf(season['amount']) != 0);

String _amountText(double value) => value == value.roundToDouble() ? value.toStringAsFixed(0) : '$value';

// ---------- Trust badges ----------

const _badges = {
  'verified': (Icons.verified_rounded, 'قاعة موثقة', Color(0xFF1D4F86), Color(0xFFE6F0FB)),
  'quick': (Icons.bolt_rounded, 'سريعة الرد', Color(0xFF17623A), Color(0xFFE8F6EE)),
  'top': (Icons.workspace_premium_rounded, 'الأعلى تقييمًا', Color(0xFF84560C), Color(0xFFFFF3D6)),
};

class VenueBadges extends StatelessWidget {
  const VenueBadges({super.key, required this.venue, this.withResponse = false});

  final Map<String, dynamic> venue;
  final bool withResponse;

  @override
  Widget build(BuildContext context) {
    final badges = (venue['badges'] as List? ?? []).map((badge) => '$badge').where(_badges.containsKey).toList();
    final response = withResponse ? text(venue['response_label']) : '';
    if (badges.isEmpty && response.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Wrap(spacing: 6, runSpacing: 6, children: [
        for (final badge in badges)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
            decoration: BoxDecoration(color: _badges[badge]!.$4, borderRadius: BorderRadius.circular(999)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(_badges[badge]!.$1, size: 14, color: _badges[badge]!.$3),
              const SizedBox(width: 3),
              Text(_badges[badge]!.$2, style: TextStyle(color: _badges[badge]!.$3, fontSize: 12, fontWeight: FontWeight.w700)),
            ]),
          ),
        if (response.isNotEmpty)
          Row(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.schedule, size: 14, color: muted),
            const SizedBox(width: 3),
            Text(response, style: const TextStyle(color: muted, fontSize: 12)),
          ]),
      ]),
    );
  }
}

// ---------- Discount code at booking ----------

class PromoResult {
  const PromoResult(this.code, this.discount, this.label, [this.note = '']);
  final String code;
  final double discount;
  final String label;

  /// Why the discount is smaller than the code promises, when it is.
  final String note;
}

Future<PromoResult> checkPromo(AppState state, String venueId, double price, String date, String code) async {
  final result = await state.api.post('/api/promo/check', {'venue_id': venueId, 'price': price, 'date': date, 'code': code.trim().toUpperCase()});
  return PromoResult(text(result['code']), numberOf(result['discount']), text(result['label']), text(result['note']));
}

// ---------- Messages ----------

int unreadMessages(AppState state) => state.isGuest ? 0 : numberOf((state.data['chat'] as Map?)?['unread']).toInt();

const _quoteStatuses = {'open': 'مفتوح', 'accepted': 'حُجز', 'declined': 'اعتذر العميل', 'withdrawn': 'سحبه صاحب القاعة', 'expired': 'انتهت صلاحيته'};
const _chatNotice = 'للحفاظ على حقك، تبقى المحادثة والدفع داخل أنس. تُحجب أرقام الهواتف والروابط وحسابات التواصل حتى يُؤكد الحجز ويُدفع.';

class MessagesTab extends StatefulWidget {
  const MessagesTab({super.key, required this.state});

  final AppState state;

  @override
  State<MessagesTab> createState() => _MessagesTabState();
}

class _MessagesTabState extends State<MessagesTab> {
  List<Map<String, dynamic>>? _list;
  String _error = '';
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 20), (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final result = await widget.state.api.get('/api/chat');
      if (!mounted) return;
      widget.state.data['chat'] = {'unread': result['unread'] ?? 0};
      setState(() {
        _list = listOf(result['conversations']);
        _error = '';
      });
    } on ApiError catch (failure) {
      if (mounted) setState(() => _error = failure.message);
    }
  }

  Future<void> _open(Map<String, dynamic> row) async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => ChatThreadPage(state: widget.state, id: text(row['id']))));
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final list = _list;
    if (list == null) return Center(child: _error.isEmpty ? const CircularProgressIndicator() : Text(_error));
    final customer = widget.state.role == 'customer';
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(12), children: [
        if (list.isEmpty)
          Padding(
            padding: const EdgeInsets.all(24),
            child: Text(customer ? 'لا محادثات بعد. افتح صفحة قاعة واضغط «راسل القاعة» أو «اطلب عرض سعر».' : 'لا رسائل بعد. تصلك هنا أسئلة العملاء وطلبات عروض الأسعار.',
                textAlign: TextAlign.center, style: const TextStyle(color: muted)),
          ),
        for (final row in list)
          Card(
            child: ListTile(
              onTap: () => _open(row),
              leading: CircleAvatar(backgroundColor: goldSoft, child: Icon(row['kind'] == 'provider' ? Icons.room_service_outlined : Icons.apartment_outlined, color: brand)),
              title: Text(text(row['title']), style: TextStyle(fontWeight: row['unread'] == true ? FontWeight.w800 : FontWeight.w600)),
              subtitle: Text(
                [if (text(row['subtitle']).isNotEmpty) text(row['subtitle']), if (row['last'] is Map) '${(row['last'] as Map)['mine'] == true ? tr('أنت: ') : ''}${(row['last'] as Map)['body']}'].join('\n'),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
              trailing: row['unread'] == true ? const CircleAvatar(radius: 5, backgroundColor: brand) : null,
            ),
          ),
        const Padding(padding: EdgeInsets.all(8), child: Text(_chatNotice, style: TextStyle(color: muted, fontSize: 12))),
      ]),
    );
  }
}

class ChatThreadPage extends StatefulWidget {
  const ChatThreadPage({super.key, required this.state, required this.id, this.initial});

  final AppState state;
  final String id;
  final Map<String, dynamic>? initial;

  @override
  State<ChatThreadPage> createState() => _ChatThreadPageState();
}

class _ChatThreadPageState extends State<ChatThreadPage> {
  Map<String, dynamic>? _thread;
  final _body = TextEditingController();
  final _scroll = ScrollController();
  bool _busy = false;
  Timer? _timer;

  AppState get state => widget.state;
  String get _side => text(_thread?['side']);

  @override
  void initState() {
    super.initState();
    _thread = widget.initial;
    _load();
    _timer = Timer.periodic(const Duration(seconds: 12), (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _body.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _show(Map<String, dynamic> result) {
    if (!mounted) return;
    final before = listOf(_thread?['messages']).length;
    setState(() => _thread = Map<String, dynamic>.from(result['conversation'] as Map));
    if (listOf(_thread?['messages']).length != before) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
      });
    }
  }

  Future<void> _load() async {
    try {
      _show(await state.api.get('/api/chat/${Uri.encodeComponent(widget.id)}'));
    } on ApiError catch (failure) {
      if (mounted && _thread == null) showMessage(context, failure.message, error: true);
    }
  }

  Future<void> _call(Future<Map<String, dynamic>> Function() request, {String done = ''}) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      _show(await request());
      if (done.isNotEmpty && mounted) showMessage(context, done);
    } on ApiError catch (failure) {
      if (mounted) showMessage(context, failure.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _send() async {
    final body = _body.text.trim();
    if (body.isEmpty) return;
    await _call(() => state.api.post('/api/chat/${Uri.encodeComponent(widget.id)}/messages', {'body': body}));
    // A blocked message stays in the box so it can be rewritten.
    if (mounted && listOf(_thread?['messages']).any((message) => message['body'] == body)) _body.clear();
  }

  Future<void> _quoteAction(Map<String, dynamic> quote, String action) async {
    final sure = await confirmDialog(context, action == 'decline' ? 'الاعتذار عن العرض' : 'سحب عرض السعر',
        action == 'decline' ? 'لن تتمكن من الحجز بهذا العرض بعد الاعتذار.' : 'لن يتمكن العميل من الحجز بهذا العرض.');
    if (!sure) return;
    await _call(() => state.api.post('/api/quotes/${quote['id']}/$action', {}));
  }

  Future<void> _book(Map<String, dynamic> quote) async {
    final venue = state.venues.where((item) => item['id'] == quote['venue_id']).firstOrNull;
    if (venue == null) return showMessage(context, 'القاعة غير متاحة حاليًا.', error: true);
    final market = listOf(state.data['markets']).where((item) => item['code'] == venue['market_code']).firstOrNull;
    final price = numberOf(quote['price']);
    final tax = double.parse((price * numberOf(market?['tax']) / 100).toStringAsFixed(2));
    final sure = await confirmDialog(context, 'احجز بعرض السعر',
        '${dualDateLabel(quote['date'])}\n${quote['guests']} ${tr('ضيف')} · ${quote['package']}\n${tr('الإجمالي مع الضريبة')}: ${money(price + tax)}');
    if (!sure || !mounted) return;
    setState(() => _busy = true);
    try {
      final result = await state.api.post('/api/bookings', {
        'venue_id': venue['id'],
        'quote_id': quote['id'],
        'deposit': numberOf(venue['deposit']),
        'start': venue['booking_start'],
        'end': venue['booking_end'],
        'cancellation_policy': venue['cancellation_policy'],
        'cancellation_days': venue['cancellation_days'],
        'cancellation_allowed': venue['cancellation_allowed'],
      });
      await state.reload();
      if (!mounted) return;
      final booking = result['booking'] as Map? ?? {};
      state.onMessage?.call(booking['status'] == 'awaiting_payment' ? 'حُجز عرض السعر. أكمل الدفع من حجوزاتي لتثبيت التاريخ.' : 'أُرسل طلب الحجز.');
      state.page = 'my-bookings';
      Navigator.of(context).popUntil((route) => route.isFirst);
    } on ApiError catch (failure) {
      if (mounted) showMessage(context, failure.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _quoteCard(Map<String, dynamic> quote) {
    final open = quote['status'] == 'open' && quote['expired'] != true;
    final status = quote['status'] == 'open' && quote['expired'] == true ? _quoteStatuses['expired']! : _quoteStatuses[quote['status']] ?? text(quote['status']);
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12), border: Border.all(color: open ? gold : line, width: 2)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('${tr('عرض سعر خاص')} · ${money(quote['price'])}', style: const TextStyle(fontWeight: FontWeight.w800, color: brand)),
        const SizedBox(height: 6),
        InfoRow('التاريخ', dualDateLabel(quote['date'])),
        InfoRow('الضيوف', text(quote['guests'])),
        InfoRow('الباقة', text(quote['package'])),
        InfoRow(open ? 'صالح حتى' : 'الحالة', open ? dateTimeLabel(quote['expires_at']) : status),
        if (text(quote['note']).isNotEmpty) Text(text(quote['note'])),
        const Text('السعر شامل الباقة قبل الضريبة. الحجز بعرض السعر يُقبل مباشرة.', style: TextStyle(color: muted, fontSize: 12)),
        if (open && _side == 'customer')
          Row(children: [
            Expanded(child: FilledButton(onPressed: _busy ? null : () => _book(quote), child: const Text('احجز بهذا السعر'))),
            const SizedBox(width: 8),
            OutlinedButton(onPressed: _busy ? null : () => _quoteAction(quote, 'decline'), child: const Text('اعتذار')),
          ]),
        if (open && _side == 'partner')
          OutlinedButton(onPressed: _busy ? null : () => _quoteAction(quote, 'withdraw'), child: const Text('سحب العرض')),
      ]),
    );
  }

  Widget _message(Map<String, dynamic> message) {
    if (message['kind'] == 'system') {
      return Center(
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(999)),
          child: Text(text(message['body']), style: const TextStyle(color: muted, fontSize: 12)),
        ),
      );
    }
    final mine = message['from'] == (_side == 'customer' ? 'customer' : 'partner');
    final request = message['request'] is Map ? Map<String, dynamic>.from(message['request'] as Map) : null;
    final quote = message['quote'] is Map ? Map<String, dynamic>.from(message['quote'] as Map) : null;
    final colour = mine ? Colors.white : ink;
    return Align(
      alignment: mine ? AlignmentDirectional.centerStart : AlignmentDirectional.centerEnd,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * .82),
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: quote != null ? EdgeInsets.zero : const EdgeInsets.all(10),
          decoration: quote != null ? null : BoxDecoration(color: mine ? brand : Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: mine ? brand : line)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (quote != null) _quoteCard(quote),
            if (request != null)
              Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(color: gold.withValues(alpha: .18), borderRadius: BorderRadius.circular(8)),
                child: Text(
                    '${tr('طلب عرض سعر')}\n${dualDateLabel(request['date'])} · ${request['guests']} ${tr('ضيف')}${numberOf(request['budget']) > 0 ? ' · ${tr('الميزانية')} ${money(request['budget'])}' : ''}',
                    style: TextStyle(color: colour, fontSize: 13)),
              ),
            if (quote == null && text(message['body']).isNotEmpty) Text(text(message['body']), style: TextStyle(color: colour)),
            Text(dateTimeLabel(message['created_at']), style: TextStyle(color: mine ? Colors.white70 : muted, fontSize: 11)),
          ]),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final thread = _thread;
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(text(thread?['title']), style: const TextStyle(fontWeight: FontWeight.w800)),
          if (text(thread?['subtitle']).isNotEmpty) Text(text(thread?['subtitle']), style: const TextStyle(fontSize: 12, color: muted)),
        ]),
        actions: [
          if (thread != null && _side == 'partner' && thread['kind'] == 'venue')
            TextButton.icon(
              onPressed: _busy
                  ? null
                  : () async {
                      final result = await Navigator.push<Map<String, dynamic>>(context, MaterialPageRoute(builder: (_) => SendQuotePage(state: state, thread: thread)));
                      if (result != null) _show(result);
                    },
              icon: const Icon(Icons.request_quote_outlined),
              label: const Text('عرض سعر'),
            ),
        ],
      ),
      backgroundColor: canvas,
      body: thread == null
          ? const Center(child: CircularProgressIndicator())
          : Column(children: [
              Expanded(
                child: ListView(controller: _scroll, padding: const EdgeInsets.all(12), children: [
                  for (final message in listOf(thread['messages'])) _message(message),
                ]),
              ),
              if (thread['booked'] != true) const Padding(padding: EdgeInsets.symmetric(horizontal: 12), child: Text(_chatNotice, style: TextStyle(color: muted, fontSize: 11))),
              SafeArea(
                child: thread['suspended'] == true
                    ? const Padding(
                        padding: EdgeInsets.all(12),
                        child: Text('أوقفت المحادثة في حسابك لتكرار محاولة مشاركة وسائل التواصل. راسل الإدارة من صفحة المساعدة.', style: TextStyle(color: bad)),
                      )
                    : Padding(
                        padding: const EdgeInsets.fromLTRB(12, 6, 12, 8),
                        child: Row(children: [
                          Expanded(
                            child: TextField(
                              controller: _body,
                              maxLength: 1000,
                              minLines: 1,
                              maxLines: 4,
                              decoration: InputDecoration(hintText: tr('اكتب رسالتك…'), counterText: ''),
                            ),
                          ),
                          IconButton.filled(onPressed: _busy ? null : _send, tooltip: tr('إرسال'), icon: const Icon(Icons.send_rounded)),
                        ]),
                      ),
              ),
            ]),
    );
  }
}

/// Starts a conversation with a venue's owner, with a quote request ([quote]) or a plain question.
class StartChatPage extends StatefulWidget {
  const StartChatPage({super.key, required this.state, this.venue, this.providerId = '', this.providerName = '', this.quote = false});

  final AppState state;
  final Map<String, dynamic>? venue;
  final String providerId;
  final String providerName;
  final bool quote;

  @override
  State<StartChatPage> createState() => _StartChatPageState();
}

class _StartChatPageState extends State<StartChatPage> {
  final _body = TextEditingController();
  final _guests = TextEditingController();
  final _budget = TextEditingController();
  DateTime? _date;
  bool _busy = false;

  @override
  void dispose() {
    _body.dispose();
    _guests.dispose();
    _budget.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final body = _body.text.trim();
    if (body.isEmpty) return showMessage(context, 'اكتب رسالتك.', error: true);
    final guests = int.tryParse(_guests.text.trim()) ?? 0;
    if (widget.quote && (_date == null || guests < 1)) return showMessage(context, 'حدد التاريخ وعدد الضيوف.', error: true);
    setState(() => _busy = true);
    try {
      final result = await widget.state.api.post('/api/chat', {
        if (widget.venue != null) 'venue_id': widget.venue!['id'] else 'provider_id': widget.providerId,
        'body': body,
        if (widget.quote) 'request': {'date': isoDate(_date!), 'guests': guests, 'budget': numberOf(_budget.text.trim())},
      });
      if (!mounted) return;
      await Navigator.pushReplacement(
          context, MaterialPageRoute(builder: (_) => ChatThreadPage(state: widget.state, id: text(result['id']), initial: Map<String, dynamic>.from(result['conversation'] as Map))));
    } on ApiError catch (failure) {
      if (mounted) showMessage(context, failure.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final name = widget.venue != null ? text(widget.venue!['name']) : widget.providerName;
    return Scaffold(
      appBar: AppBar(title: Text(widget.quote ? 'اطلب عرض سعر' : widget.venue != null ? 'راسل القاعة' : 'راسل مقدم الخدمة')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
        const SizedBox(height: 12),
        if (widget.quote) ...[
          OutlinedButton.icon(
            onPressed: () async {
              final now = DateTime.now();
              final picked = await showDatePicker(
                  context: context, initialDate: _date ?? now.add(const Duration(days: 1)), firstDate: now.add(const Duration(days: 1)), lastDate: now.add(const Duration(days: 730)));
              if (picked != null) setState(() => _date = picked);
            },
            icon: const Icon(Icons.event),
            label: Text(_date == null ? 'تاريخ المناسبة' : dualDateLabel(isoDate(_date!))),
          ),
          const SizedBox(height: 12),
          TextField(controller: _guests, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: tr('عدد الضيوف'))),
          const SizedBox(height: 12),
          TextField(controller: _budget, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: tr('ميزانيتك التقريبية (اختياري)'))),
          const SizedBox(height: 12),
        ],
        TextField(controller: _body, maxLength: 1000, maxLines: 4, decoration: InputDecoration(labelText: tr('رسالتك'))),
        const Text('لا تكتب رقم هاتف أو بريدًا أو رابطًا؛ تُحجب قبل تأكيد الحجز ودفعه.', style: TextStyle(color: muted, fontSize: 12)),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: FilledButton(onPressed: _busy ? null : _submit, child: Text(_busy ? 'جارٍ الإرسال…' : 'إرسال')),
        ),
      ),
    );
  }
}

Future<void> startVenueChat(BuildContext context, AppState state, Map<String, dynamic> venue, {bool quote = false}) async {
  if (!await requireAccount(context, state) || !context.mounted) return;
  await Navigator.push(context, MaterialPageRoute(builder: (_) => StartChatPage(state: state, venue: venue, quote: quote)));
}

Future<void> startProviderChat(BuildContext context, AppState state, String providerId, String name) async {
  if (!await requireAccount(context, state) || !context.mounted) return;
  await Navigator.push(context, MaterialPageRoute(builder: (_) => StartChatPage(state: state, providerId: providerId, providerName: name)));
}

/// The owner's quote for a customer's request: date, guests, package, price and how long it stays open.
class SendQuotePage extends StatefulWidget {
  const SendQuotePage({super.key, required this.state, required this.thread});

  final AppState state;
  final Map<String, dynamic> thread;

  @override
  State<SendQuotePage> createState() => _SendQuotePageState();
}

class _SendQuotePageState extends State<SendQuotePage> {
  late final List<Map<String, dynamic>> _packages = listOf(widget.thread['packages']);
  late final TextEditingController _guests;
  late final TextEditingController _price;
  final _days = TextEditingController(text: '3');
  final _note = TextEditingController();
  int _package = 0;
  DateTime? _date;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final request = listOf(widget.thread['messages']).reversed.where((message) => message['request'] is Map).map((message) => message['request'] as Map).firstOrNull;
    _date = DateTime.tryParse(text(request?['date']));
    _guests = TextEditingController(text: text(request?['guests']));
    _price = TextEditingController(text: _packages.isEmpty ? '' : numberOf(_packages.first['price']).toStringAsFixed(0));
  }

  @override
  void dispose() {
    _guests.dispose();
    _price.dispose();
    _days.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_date == null || _packages.isEmpty) return showMessage(context, 'اختر التاريخ والباقة.', error: true);
    setState(() => _busy = true);
    try {
      final result = await widget.state.api.post('/api/chat/${widget.thread['id']}/quotes', {
        'date': isoDate(_date!),
        'guests': int.tryParse(_guests.text.trim()) ?? 0,
        'package': _packages[_package]['name'],
        'price': numberOf(_price.text.trim()),
        'valid_days': int.tryParse(_days.text.trim()) ?? 3,
        'note': _note.text.trim(),
      });
      if (mounted) Navigator.pop(context, result);
    } on ApiError catch (failure) {
      if (mounted) showMessage(context, failure.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('إرسال عرض سعر')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          OutlinedButton.icon(
            onPressed: () async {
              final now = DateTime.now();
              final picked = await showDatePicker(
                  context: context, initialDate: _date ?? now.add(const Duration(days: 1)), firstDate: now.add(const Duration(days: 1)), lastDate: now.add(const Duration(days: 730)));
              if (picked != null) setState(() => _date = picked);
            },
            icon: const Icon(Icons.event),
            label: Text(_date == null ? 'التاريخ' : dualDateLabel(isoDate(_date!))),
          ),
          const SizedBox(height: 12),
          TextField(controller: _guests, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: tr('عدد الضيوف'))),
          const SizedBox(height: 12),
          if (_packages.isEmpty)
            const Text('أضف باقة للقاعة أولًا.', style: TextStyle(color: bad))
          else
            DropdownButtonFormField<int>(
              isExpanded: true,
              initialValue: _package,
              decoration: InputDecoration(labelText: tr('الباقة')),
              items: [for (final (index, item) in _packages.indexed) DropdownMenuItem(value: index, child: Text('${item['name']} · ${money(item['price'])}'))],
              onChanged: (value) => setState(() {
                _package = value ?? 0;
                _price.text = numberOf(_packages[_package]['price']).toStringAsFixed(0);
              }),
            ),
          const SizedBox(height: 12),
          TextField(controller: _price, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: tr('السعر الخاص (قبل الضريبة)'))),
          const SizedBox(height: 12),
          TextField(controller: _days, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: tr('صالح لمدة (أيام)'))),
          const SizedBox(height: 12),
          TextField(controller: _note, maxLength: 500, maxLines: 3, decoration: InputDecoration(labelText: tr('ملاحظة للعميل'))),
          const Text('يحجز العميل بهذا السعر مباشرة خلال مدة الصلاحية، ويُحجز التاريخ عند دفعه. العمولة تُحسب كالمعتاد.', style: TextStyle(color: muted, fontSize: 12)),
        ]),
        bottomNavigationBar: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: FilledButton(onPressed: _busy ? null : _submit, child: Text(_busy ? 'جارٍ الإرسال…' : 'إرسال العرض')),
          ),
        ),
      );
}

// ---------- Event budget ----------

/// The budget part of «مناسبتي»; each change returns the event's extras, passed to [onUpdate].
class EventBudget extends StatelessWidget {
  const EventBudget({super.key, required this.state, required this.booking, required this.budget, required this.onUpdate});

  final AppState state;
  final Map<String, dynamic> booking;
  final Map<String, dynamic> budget;
  final ValueChanged<Map<String, dynamic>> onUpdate;

  String get _route => '/api/customer/events/${Uri.encodeComponent(text(booking['id']))}/budget';

  Future<void> _call(BuildContext context, Future<Map<String, dynamic>> Function() request) async {
    try {
      onUpdate(await request());
    } on ApiError catch (failure) {
      if (context.mounted) showMessage(context, failure.message, error: true);
    }
  }

  Future<void> _item(BuildContext context, [Map<String, dynamic>? item]) async {
    final values = await formDialog(context, item == null ? 'بند جديد' : 'تعديل البند', [
      FieldSpec('title', 'البند', initial: text(item?['title']), minLength: 2),
      FieldSpec('planned', 'المتوقع', initial: item == null ? '' : text(item['planned']), number: true, required: false),
      FieldSpec('paid', 'المدفوع', initial: item == null ? '' : text(item['paid']), number: true, required: false),
    ], action: item == null ? 'إضافة' : 'حفظ');
    if (values == null || !context.mounted) return;
    final body = {'title': values['title'], 'planned': numberOf(values['planned']), 'paid': numberOf(values['paid'])};
    await _call(context, () => item == null ? state.api.post(_route, body) : state.api.patch('$_route/${item['id']}', body));
  }

  @override
  Widget build(BuildContext context) {
    final currency = booking['currency'];
    final total = numberOf(budget['total']);
    final planned = numberOf(budget['planned']);
    final remaining = numberOf(budget['remaining']);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        const Expanded(child: SectionTitle('ميزانية المناسبة')),
        IconButton(tooltip: tr('إضافة بند'), icon: const Icon(Icons.add_card_outlined), onPressed: () => _item(context)),
      ]),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(children: [
            InkWell(
              onTap: () async {
                final values = await formDialog(context, 'الميزانية الكلية', [FieldSpec('total', 'المبلغ', initial: total > 0 ? text(budget['total']) : '', number: true)]);
                if (values == null || !context.mounted) return;
                await _call(context, () => state.api.put(_route, {'total': numberOf(values['total'])}));
              },
              child: InfoRow('الميزانية (اضغط للتعديل)', total > 0 ? money(total, currency) : '—'),
            ),
            InfoRow('المخطط', money(planned, currency)),
            InfoRow('المدفوع', money(budget['paid'], currency)),
            if (total > 0) InfoRow(remaining < 0 ? 'تجاوزت بـ' : 'المتبقي', money(remaining.abs(), currency), strong: true),
            if (total > 0) LinearProgressIndicator(value: (planned / total).clamp(0, 1).toDouble(), color: remaining < 0 ? bad : brand, backgroundColor: line),
          ]),
        ),
      ),
      Card(
        child: Column(children: [
          for (final item in listOf(budget['items']))
            ListTile(
              dense: true,
              title: Text(text(item['title'])),
              subtitle: Text('${tr('المتوقع')} ${money(item['planned'], currency)} · ${tr('المدفوع')} ${money(item['paid'], currency)}${item['automatic'] == true ? ' · ${tr('تلقائي')}' : ''}'),
              trailing: item['automatic'] == true
                  ? null
                  : IconButton(tooltip: tr('حذف'), icon: const Icon(Icons.delete_outline, size: 20), onPressed: () => _call(context, () => state.api.delete('$_route/${item['id']}'))),
              onTap: item['automatic'] == true ? null : () => _item(context, item),
            ),
        ]),
      ),
      const Text('حجز القاعة والخدمات تُضاف تلقائيًا. أضف بنودك مثل الفستان والهدايا والسفر.', style: TextStyle(color: muted, fontSize: 12)),
    ]);
  }
}

// ---------- Invite a friend and the family link (settings and favourites) ----------

class ReferralCard extends StatefulWidget {
  const ReferralCard({super.key, required this.state});

  final AppState state;

  @override
  State<ReferralCard> createState() => _ReferralCardState();
}

class _ReferralCardState extends State<ReferralCard> {
  Map<String, dynamic>? _referral;

  @override
  void initState() {
    super.initState();
    if (widget.state.isGuest || widget.state.role != 'customer') return;
    widget.state.api.get('/api/account/referral').then((result) {
      if (mounted && result['referral'] is Map) setState(() => _referral = Map<String, dynamic>.from(result['referral'] as Map));
    }).catchError((_) {});
  }

  @override
  Widget build(BuildContext context) {
    final referral = _referral;
    if (referral == null || referral['enabled'] != true) return const SizedBox.shrink();
    final share = '${tr('سجّل في أنس لحجز قاعات المناسبات، واحصل على خصم عند أول حجز:')} ${referral['link']}';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('ادعُ صديقًا', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Text('${tr('عندما يسجل صديقك من رابطك ويكمل أول حجز مدفوع وتمر مناسبته، يحصل كل منكما على كود خصم بقيمة')} ${money(referral['amount'])}.'),
          const SizedBox(height: 8),
          SelectableText('${tr('كودك')}: ${referral['code']}', style: const TextStyle(fontWeight: FontWeight.w800, color: brand)),
          Text('${tr('دعوت')} ${referral['invited']} · ${tr('مكافآت')} ${referral['rewarded']}', style: const TextStyle(color: muted)),
          for (final gift in listOf(referral['gifts'])) Text('🎁 ${gift['code']} · ${money(gift['value'])}${text(gift['ends_on']).isEmpty ? '' : ' · ${dateLabel(gift['ends_on'])}'}'),
          const SizedBox(height: 8),
          Wrap(spacing: 8, children: [
            FilledButton.icon(
              onPressed: () => launchUrl(Uri.parse('https://wa.me/?text=${Uri.encodeComponent(share)}'), mode: LaunchMode.externalApplication),
              icon: const Icon(Icons.share_outlined),
              label: const Text('مشاركة عبر واتساب'),
            ),
            OutlinedButton.icon(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: text(referral['link'])));
                widget.state.onMessage?.call('نُسخ رابط الدعوة.');
              },
              icon: const Icon(Icons.copy),
              label: const Text('نسخ الرابط'),
            ),
          ]),
        ]),
      ),
    );
  }
}

class FamilyShareCard extends StatefulWidget {
  const FamilyShareCard({super.key, required this.state});

  final AppState state;

  @override
  State<FamilyShareCard> createState() => _FamilyShareCardState();
}

class _FamilyShareCardState extends State<FamilyShareCard> {
  bool _busy = false;

  Map<String, dynamic> get _share => Map<String, dynamic>.from(widget.state.data['familyShare'] as Map? ?? {});

  Future<void> _call(Future<Map<String, dynamic>> Function() request) async {
    setState(() => _busy = true);
    try {
      final result = await request();
      widget.state.data['familyShare'] = result['familyShare'];
    } on ApiError catch (failure) {
      if (mounted) showMessage(context, failure.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = widget.state;
    if (state.isGuest || state.role != 'customer') return const SizedBox.shrink();
    final link = text(_share['link']);
    final votes = _share['votes'] is Map ? Map<String, dynamic>.from(_share['votes'] as Map) : <String, dynamic>{};
    final saved = state.activeVenues.where((venue) => state.favorites.contains(venue['id'])).toList();
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(link.isEmpty ? 'استشر عائلتك' : 'رأي العائلة', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          const Text('أرسل رابط مفضلتك لعائلتك؛ يصوت كل واحد على القاعات دون حساب.', style: TextStyle(color: muted)),
          if (link.isNotEmpty)
            for (final venue in saved)
              if (votes[venue['id']] is Map)
                InfoRow(text(venue['name']), '👍 ${(votes[venue['id']] as Map)['up']} · 👎 ${(votes[venue['id']] as Map)['down']}'),
          const SizedBox(height: 8),
          if (link.isEmpty)
            FilledButton(onPressed: _busy || saved.isEmpty ? null : () => _call(() => state.api.post('/api/favorites/share', {})), child: const Text('إنشاء رابط للعائلة'))
          else
            Wrap(spacing: 8, children: [
              FilledButton.icon(
                onPressed: () => launchUrl(Uri.parse('https://wa.me/?text=${Uri.encodeComponent('${tr('ساعدوني أختار قاعة المناسبة؛ صوتوا من هنا:')} $link')}'),
                    mode: LaunchMode.externalApplication),
                icon: const Icon(Icons.share_outlined),
                label: const Text('إرسال عبر واتساب'),
              ),
              OutlinedButton(
                onPressed: _busy
                    ? null
                    : () async {
                        if (await confirmDialog(context, 'إيقاف رابط العائلة', 'لن يعمل الرابط الحالي، وتُحذف الأصوات.')) await _call(() => state.api.delete('/api/favorites/share'));
                      },
                child: const Text('إيقاف الرابط'),
              ),
            ]),
        ]),
      ),
    );
  }
}

// ---------- Owner tools: day and season prices, calendar sync ----------

class PricingRulesPage extends StatefulWidget {
  const PricingRulesPage({super.key, required this.state, required this.venue});

  final AppState state;
  final Map<String, dynamic> venue;

  @override
  State<PricingRulesPage> createState() => _PricingRulesPageState();
}

class _SeasonFields {
  _SeasonFields([Map<String, dynamic>? season])
      : name = TextEditingController(text: text(season?['name'])),
        amount = TextEditingController(text: season == null ? '' : _amountText(numberOf(season['amount']))),
        from = DateTime.tryParse(text(season?['from'])),
        to = DateTime.tryParse(text(season?['to']));

  final TextEditingController name;
  final TextEditingController amount;
  DateTime? from;
  DateTime? to;

  void dispose() {
    name.dispose();
    amount.dispose();
  }
}

class _PricingRulesPageState extends State<PricingRulesPage> {
  late final List<TextEditingController> _weekdays;
  final List<_SeasonFields> _seasons = [];
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final rules = widget.venue['pricing_rules'];
    final weekdays = _ruleWeekdays(rules);
    _weekdays = [for (final value in weekdays) TextEditingController(text: _amountText(value))];
    final today = isoDate(DateTime.now());
    for (final season in _ruleSeasons(rules).where((item) => text(item['to']).compareTo(today) >= 0)) {
      _seasons.add(_SeasonFields(season));
    }
  }

  @override
  void dispose() {
    for (final field in _weekdays) {
      field.dispose();
    }
    for (final season in _seasons) {
      season.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      final result = await widget.state.api.put('/api/venues/${Uri.encodeComponent(text(widget.venue['id']))}/pricing-rules', {
        'weekdays': [for (final field in _weekdays) double.tryParse(field.text.trim()) ?? 0],
        'seasons': [
          for (final season in _seasons)
            if (season.name.text.trim().isNotEmpty || season.from != null || season.to != null)
              {
                'name': season.name.text.trim(),
                'from': season.from == null ? '' : isoDate(season.from!),
                'to': season.to == null ? '' : isoDate(season.to!),
                'amount': double.tryParse(season.amount.text.trim()) ?? 0,
              },
        ],
      });
      widget.venue['pricing_rules'] = result['pricing_rules'];
      await widget.state.reload();
      if (!mounted) return;
      widget.state.onMessage?.call('حُفظت الأسعار، وتطبق على الطلبات الجديدة.');
      Navigator.pop(context);
    } on ApiError catch (failure) {
      if (mounted) showMessage(context, failure.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<DateTime?> _pick(DateTime? current) {
    final now = DateTime.now();
    return showDatePicker(context: context, initialDate: current ?? now, firstDate: now.subtract(const Duration(days: 1)), lastDate: now.add(const Duration(days: 730)));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('أسعار الأيام والمواسم')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          Text(text(widget.venue['name']), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          const Text('اكتب المبلغ بالريال الذي يُضاف إلى سعر كل باقة أو يُخصم منه. صفر يعني السعر العادي. مثال: 20 يزيد السعر 20 ريالًا، و-15 يخفضه 15 ريالًا.', style: TextStyle(color: muted)),
          const SectionTitle('أيام الأسبوع'),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final day in const [6, 0, 1, 2, 3, 4, 5])
              SizedBox(
                width: 100,
                child: TextField(
                  controller: _weekdays[day],
                  keyboardType: const TextInputType.numberWithOptions(signed: true, decimal: true),
                  decoration: InputDecoration(labelText: tr(priceWeekdays[day]), suffixText: tr('ر.ع')),
                ),
              ),
          ]),
          Row(children: [
            const Expanded(child: SectionTitle('المواسم (تتقدم على أيام الأسبوع)')),
            IconButton(tooltip: tr('إضافة موسم'), icon: const Icon(Icons.add), onPressed: () => setState(() => _seasons.add(_SeasonFields()))),
          ]),
          for (final season in _seasons)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(10),
                child: Column(children: [
                  Row(children: [
                    Expanded(child: TextField(controller: season.name, maxLength: 40, decoration: InputDecoration(labelText: tr('اسم الموسم'), counterText: ''))),
                    const SizedBox(width: 8),
                    SizedBox(
                      width: 80,
                      child: TextField(
                          controller: season.amount,
                          keyboardType: const TextInputType.numberWithOptions(signed: true, decimal: true),
                          decoration: InputDecoration(suffixText: tr('ر.ع'))),
                    ),
                    IconButton(
                        tooltip: tr('حذف الموسم'),
                        icon: const Icon(Icons.delete_outline),
                        onPressed: () => setState(() {
                              _seasons.remove(season);
                              season.dispose();
                            })),
                  ]),
                  Row(children: [
                    Expanded(
                      child: TextButton(
                        onPressed: () async {
                          final picked = await _pick(season.from);
                          if (picked != null) setState(() => season.from = picked);
                        },
                        child: Text(season.from == null ? 'من' : dateLabel(isoDate(season.from!))),
                      ),
                    ),
                    Expanded(
                      child: TextButton(
                        onPressed: () async {
                          final picked = await _pick(season.to ?? season.from);
                          if (picked != null) setState(() => season.to = picked);
                        },
                        child: Text(season.to == null ? 'إلى' : dateLabel(isoDate(season.to!))),
                      ),
                    ),
                  ]),
                ]),
              ),
            ),
        ]),
        bottomNavigationBar: SafeArea(
          child: Padding(padding: const EdgeInsets.all(16), child: FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'جارٍ الحفظ…' : 'حفظ'))),
        ),
      );
}

class CalendarSyncPage extends StatefulWidget {
  const CalendarSyncPage({super.key, required this.state, required this.venue});

  final AppState state;
  final Map<String, dynamic> venue;

  @override
  State<CalendarSyncPage> createState() => _CalendarSyncPageState();
}

class _CalendarSyncPageState extends State<CalendarSyncPage> {
  Map<String, dynamic>? _calendar;
  final _url = TextEditingController();
  bool _busy = false;

  String get _path => '/api/venues/${Uri.encodeComponent(text(widget.venue['id']))}/calendar-sync';

  @override
  void initState() {
    super.initState();
    widget.state.api.get(_path).then(_show).catchError((Object failure) {
      if (mounted) showMessage(context, '$failure', error: true);
    });
  }

  void _show(Map<String, dynamic> result) {
    if (!mounted) return;
    setState(() {
      _calendar = Map<String, dynamic>.from(result['calendar'] as Map);
      _url.text = text(_calendar!['import_url']);
    });
  }

  @override
  void dispose() {
    _url.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      _show(await widget.state.api.put(_path, {'import_url': _url.text.trim()}));
      if (mounted) showMessage(context, _url.text.trim().isEmpty ? 'أُلغي ربط التقويم الخارجي.' : 'رُبط التقويم.');
    } on ApiError catch (failure) {
      if (mounted) showMessage(context, failure.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final calendar = _calendar;
    return Scaffold(
      appBar: AppBar(title: const Text('ربط التقويم')),
      body: calendar == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.all(16), children: [
              const SectionTitle('رابط تقويم أنس (للتصدير)'),
              SelectableText(text(calendar['export_url']), textDirection: TextDirection.ltr),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton.icon(
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: text(calendar['export_url'])));
                    widget.state.onMessage?.call('نُسخ رابط التقويم.');
                  },
                  icon: const Icon(Icons.copy),
                  label: const Text('نسخ'),
                ),
              ),
              const Text('أضفه في تقويم Google أو Apple أو Outlook لترى حجوزات أنس وأيام الإغلاق هناك. لا تشاركه مع أحد.', style: TextStyle(color: muted, fontSize: 12)),
              const SectionTitle('استيراد من تقويم آخر (iCal)'),
              TextField(controller: _url, keyboardType: TextInputType.url, textDirection: TextDirection.ltr, decoration: const InputDecoration(hintText: 'https://…/calendar.ics')),
              const SizedBox(height: 6),
              const Text('تصبح أيام المواعيد في ذلك التقويم مشغولة في أنس، ويُحدَّث كل 30 دقيقة. اترك الحقل فارغًا لإلغاء الربط.', style: TextStyle(color: muted, fontSize: 12)),
              if (text(calendar['last_error']).isNotEmpty)
                Padding(padding: const EdgeInsets.only(top: 8), child: Text('${tr('تعذرت آخر مزامنة')}: ${calendar['last_error']}', style: const TextStyle(color: bad)))
              else if (text(calendar['last_synced_at']).isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text('${tr('آخر مزامنة')}: ${dateTimeLabel(calendar['last_synced_at'])} · ${calendar['imported_days']} ${tr('يومًا مشغولًا')}', style: const TextStyle(color: good)),
                ),
            ]),
      bottomNavigationBar: SafeArea(
        child: Padding(padding: const EdgeInsets.all(16), child: FilledButton(onPressed: _busy || calendar == null ? null : _save, child: Text(_busy ? 'جارٍ الحفظ…' : 'حفظ'))),
      ),
    );
  }
}
