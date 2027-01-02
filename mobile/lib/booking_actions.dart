import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';
import 'package:url_launcher/url_launcher.dart';

import 'app_state.dart';
import 'customer_event.dart';
import 'format.dart';
import 'review_aspects.dart';
import 'widgets.dart';

String _path(String collection, dynamic id, String action) => '/api/$collection/${Uri.encodeComponent(text(id))}/$action';

bool _cancellable(Map<String, dynamic> booking) =>
    booking['cancellation_allowed'] != false && booking['cancellation_allowed'] != 0;

/// The customer may object from the event start until 48 hours after it ends.
bool canDispute(Map<String, dynamic> booking, String userId) {
  if (booking['customer_id'] != userId || booking['status'] != 'confirmed' || booking['payment_status'] != 'paid') return false;
  if (booking['payment_method'] == 'bank_transfer' || text(booking['dispute_status']).isNotEmpty) return false;
  DateTime? at(String time) => DateTime.tryParse('${booking['date']}T$time:00+04:00');
  final start = at(text(booking['start']));
  final end = at(text(booking['end']));
  if (start == null || end == null) return false;
  final now = DateTime.now();
  return !now.isBefore(start) && now.isBefore(end.add(const Duration(hours: 48)));
}

Future<void> payBooking(BuildContext context, AppState state, Map<String, dynamic> booking, {bool service = false}) async {
  final collection = service ? 'service-bookings' : 'bookings';
  final amount = service ? booking['price'] : booking['total'];
  if (state.liveCard) {
    final ok = await confirmDialog(context, 'الدفع بالبطاقة',
        'ستنتقل إلى صفحة الدفع الآمنة لدفع ${money(amount, booking['currency'])} بالبطاقة. بعد إتمام الدفع أغلق الصفحة وارجع إلى التطبيق.',
        action: 'متابعة للدفع');
    if (!ok) return;
    try {
      final result = await state.api.post(_path(collection, booking['id'], 'thawani-checkout'));
      if (result['paid'] == true) {
        await state.reload();
        state.onMessage?.call('اكتمل الدفع وتأكد الحجز.');
        return;
      }
      state.pendingPayments.add(service ? 'service:${booking['id']}' : text(booking['id']));
      final opened = await launchUrl(Uri.parse(text(result['url'])), mode: LaunchMode.inAppBrowserView);
      if (!opened) {
        state.pendingPayments.clear();
        state.onMessage?.call('تعذر فتح صفحة الدفع.', error: true);
      }
    } catch (failure) {
      state.onMessage?.call('$failure', error: true);
    }
    return;
  }
  final ok = await confirmDialog(context, 'دفع تجريبي', 'هذا دفع تجريبي بقيمة ${money(amount, booking['currency'])} ولا يخصم أي مبلغ حقيقي.',
      action: 'ادفع تجريبيًا');
  if (!ok) return;
  await state.act(
    () => state.api.post(_path(collection, booking['id'], 'pay'), service ? {} : {'payment_method': state.paymentMethod == 'bank_transfer' ? 'bank_card' : state.paymentMethod}),
    success: 'تم الدفع وتأكد الحجز.',
  );
}

/// Whole days from today in Muscat to the event date, as the server counts them for refunds.
int daysUntil(dynamic date) {
  final event = DateTime.tryParse('${text(date)}T00:00:00Z');
  if (event == null) return 0;
  final muscat = DateTime.now().toUtc().add(const Duration(hours: 4));
  return event.difference(DateTime.utc(muscat.year, muscat.month, muscat.day)).inDays;
}

Future<void> cancelBooking(BuildContext context, AppState state, Map<String, dynamic> booking, {bool service = false}) async {
  final paid = booking['status'] == 'confirmed' && booking['payment_status'] == 'paid';
  final left = daysUntil(booking['date']);
  final days = numberOf(booking['cancellation_days']).toInt();
  final deadline = booking['cancellation_policy'] == 'deadline';
  final refundable = deadline && left >= days;
  final amount = money(service ? booking['price'] : booking['total'], booking['currency']);
  final ok = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: const Text('إلغاء الحجز'),
      content: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        if (!paid)
          const Text('سيُلغى الطلب ويُتاح التاريخ لغيرك.')
        else ...[
          Text(refundable ? 'سيُسترد لك المبلغ كاملًا.' : 'لن يُسترد المبلغ المدفوع إذا ألغيت الآن.',
              style: TextStyle(fontWeight: FontWeight.w700, color: refundable ? ink : bad)),
          const SizedBox(height: 8),
          InfoRow('المبلغ', amount),
          const SizedBox(height: 6),
          Text(
              deadline
                  ? 'باقي على الموعد $left أيام، والاسترداد مسموح فقط قبله بـ$days أيام على الأقل.'
                  : 'السياسة لا تسمح باسترداد المبلغ عند الإلغاء.',
              style: const TextStyle(color: muted, fontSize: 13)),
        ],
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('رجوع')),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: bad),
          onPressed: () => Navigator.pop(context, true),
          child: Text(paid && !refundable ? 'إلغاء دون استرداد' : 'تأكيد الإلغاء'),
        ),
      ],
    ),
  );
  if (ok != true) return;
  await state.act(() => state.api.post(_path(service ? 'service-bookings' : 'bookings', booking['id'], 'cancel')),
      success: !paid ? 'أُلغي الحجز.' : refundable ? 'أُلغي الحجز، وسيُعاد لك المبلغ.' : 'أُلغي الحجز دون استرداد.');
}

/// One date change per paid booking, when the owner's policy allows it; the owner approves it.
bool canRequestReschedule(Map<String, dynamic> booking, String userId) =>
    booking['customer_id'] == userId &&
    booking['status'] == 'confirmed' &&
    booking['payment_status'] == 'paid' &&
    text(booking['refund_status']).isEmpty &&
    numberOf(booking['reschedule_days']) > 0 &&
    numberOf(booking['reschedule_count']) == 0 &&
    booking['reschedule_status'] != 'pending';

Future<void> rescheduleBooking(BuildContext context, AppState state, Map<String, dynamic> booking) async {
  List<Map<String, dynamic>> services;
  try {
    final event = await state.api.get('/api/customer/events/${Uri.encodeComponent(text(booking['id']))}');
    services = listOf(event['services'])
        .where((item) => ['pending', 'awaiting_payment', 'confirmed'].contains(item['status']))
        .toList();
  } catch (failure) {
    state.onMessage?.call('$failure', error: true);
    return;
  }
  if (!context.mounted) return;
  final now = DateTime.now();
  final picked = await showDatePicker(
    context: context,
    initialDate: now.add(const Duration(days: 1)),
    firstDate: now.add(const Duration(days: 1)),
    lastDate: now.add(const Duration(days: 730)),
    helpText: tr('اختر التاريخ الجديد'),
  );
  if (picked == null || !context.mounted) return;
  final date = isoDate(picked);
  final ok = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: const Text('طلب تغيير موعد الحجز'),
      content: SingleChildScrollView(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          InfoRow('الموعد الحالي', dateLabel(booking['date'])),
          InfoRow('التاريخ الجديد', dateLabel(date), strong: true),
          const SizedBox(height: 8),
          const Text('يُسمح بتغيير واحد فقط، ويصبح نافذًا بعد موافقة صاحب القاعة. يبقى المبلغ المدفوع كما هو.',
              style: TextStyle(color: muted, fontSize: 13)),
          if (services.isNotEmpty) ...[
            const SizedBox(height: 12),
            const Text('لديك خدمات محجوزة في الموعد الحالي', style: TextStyle(fontWeight: FontWeight.w700, color: bad)),
            for (final item in services) ...[
              const SizedBox(height: 6),
              Text('${item['service_name']} · ${item['provider_name']}'),
              Text(
                  item['cancellation_policy'] == 'deadline'
                      ? 'يسمح بالإلغاء واسترداد المبلغ قبل الموعد بـ${item['cancellation_days']} أيام'
                      : 'لا يسمح بالإلغاء واسترداد المبلغ',
                  style: const TextStyle(color: muted, fontSize: 13)),
            ],
            const SizedBox(height: 8),
            const Text('تبقى هذه الخدمات على موعدها الحالي ولا تنتقل مع القاعة. تغيير موعدها أو إلغاؤها مسؤوليتك وفق سياسة كل مقدم خدمة.',
                style: TextStyle(fontSize: 13)),
          ],
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('إلغاء')),
        FilledButton(
          onPressed: () => Navigator.pop(context, true),
          child: Text(services.isEmpty ? 'إرسال الطلب' : 'أتحمل المسؤولية وأرسل الطلب'),
        ),
      ],
    ),
  );
  if (ok != true) return;
  await state.act(
    () => state.api.post(_path('bookings', booking['id'], 'reschedule'), {'date': date, 'accept_services': services.isNotEmpty}),
    success: 'أُرسل طلب تغيير الموعد إلى صاحب القاعة.',
  );
}

/// The date-change state of a venue booking, for customers and owners.
List<Widget> rescheduleLines(Map<String, dynamic> booking) {
  final status = text(booking['reschedule_status']);
  return [
    if (status == 'pending') InfoRow('طلب تغيير الموعد بانتظار صاحب القاعة', dateLabel(booking['reschedule_date'])),
    if (status == 'approved') InfoRow('الموعد السابق', dateLabel(booking['reschedule_from'])),
    if (status == 'rejected') InfoRow('رُفض تغيير الموعد', text(booking['reschedule_reason'])),
    if (status == 'expired') const InfoRow('طلب تغيير الموعد', 'انتهت مهلة الرد'),
  ];
}

Future<void> disputeBooking(BuildContext context, AppState state, Map<String, dynamic> booking, {bool service = false}) async {
  final values = await formDialog(context, 'الاعتراض على الحجز', [
    const FieldSpec('reason', 'ما المشكلة؟', lines: 4, minLength: 10),
  ], action: 'إرسال الاعتراض', note: 'تتوقف المستحقات حتى تراجع الإدارة اعتراضك. يمكن إرسال اعتراض واحد فقط للحجز.');
  if (values == null) return;
  await state.act(
    () => state.api.post(_path(service ? 'service-bookings' : 'bookings', booking['id'], 'dispute'), {'reason': values['reason']}),
    success: 'أُرسل اعتراضك إلى الإدارة.',
  );
}

Future<void> reviewVenueBooking(BuildContext context, AppState state, Map<String, dynamic> booking) async {
  try {
    await state.api.get(_path('bookings', booking['id'], 'review-eligibility'));
  } catch (failure) {
    state.onMessage?.call('$failure', error: true);
    return;
  }
  if (!context.mounted) return;
  final aspects = reviewAspects('venue');
  final criteria = <String, int>{};
  final message = TextEditingController();
  final saved = await showDialog<bool>(
    context: context,
    builder: (context) => StatefulBuilder(
      builder: (context, setDialog) => AlertDialog(
        title: const Text('قيّم تجربتك'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final entry in aspects.entries) ...[
                Text(entry.value),
                StarPicker(value: criteria[entry.key] ?? 0, onChanged: (value) => setDialog(() => criteria[entry.key] = value)),
              ],
              TextField(controller: message, maxLength: 500, maxLines: 3, decoration: InputDecoration(labelText: tr('تعليقك (اختياري)'))),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('إلغاء')),
          FilledButton(
            onPressed: criteria.length == aspects.length ? () => Navigator.pop(context, true) : null,
            child: const Text('إرسال التقييم'),
          ),
        ],
      ),
    ),
  );
  if (saved != true) return;
  await state.act(
    () => state.api.post('/api/venues/${Uri.encodeComponent(text(booking['venue_id']))}/reviews',
        {'booking_id': booking['id'], 'criteria': criteria, 'message': message.text.trim()}),
    success: 'شكرًا لك! سُجل تقييمك.',
  );
}

Future<void> reviewServiceBooking(BuildContext context, AppState state, Map<String, dynamic> booking) async {
  // Scored on the administrator's service aspects, or one overall star when there are none.
  final aspects = reviewAspects('service');
  final criteria = <String, int>{};
  var rating = 0;
  final message = TextEditingController();
  final saved = await showDialog<bool>(
    context: context,
    builder: (context) => StatefulBuilder(
      builder: (context, setDialog) => AlertDialog(
        title: const Text('تقييم الخدمة'),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (aspects.isEmpty)
              StarPicker(value: rating, onChanged: (value) => setDialog(() => rating = value))
            else
              for (final entry in aspects.entries) ...[
                Text(entry.value),
                StarPicker(value: criteria[entry.key] ?? 0, onChanged: (value) => setDialog(() => criteria[entry.key] = value)),
              ],
            TextField(controller: message, maxLength: 500, maxLines: 3, decoration: InputDecoration(labelText: tr('تعليقك (اختياري)'))),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('إلغاء')),
          FilledButton(
            onPressed: (aspects.isEmpty ? rating > 0 : criteria.length == aspects.length) ? () => Navigator.pop(context, true) : null,
            child: const Text('إرسال'),
          ),
        ],
      ),
    ),
  );
  if (saved != true) return;
  await state.act(
    () => state.api.post(_path('service-bookings', booking['id'], 'review'), {
      if (aspects.isEmpty) 'rating': rating else 'criteria': criteria,
      'message': message.text.trim(),
    }),
    success: 'شكرًا لك! سُجل تقييمك.',
  );
}

class StarPicker extends StatelessWidget {
  const StarPicker({super.key, required this.value, required this.onChanged});

  final int value;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        for (var star = 1; star <= 5; star++)
          IconButton(
            tooltip: '$star',
            onPressed: () => onChanged(star),
            icon: Icon(star <= value ? Icons.star_rounded : Icons.star_outline_rounded, color: gold, size: 30),
          ),
      ],
    );
  }
}

/// Customer actions for a venue booking.
List<Widget> customerVenueActions(BuildContext context, AppState state, Map<String, dynamic> booking) {
  final userId = text(state.user?['id']);
  final status = text(booking['status']);
  final latitude = booking['venue_latitude'];
  final longitude = booking['venue_longitude'];
  return [
    if (status == 'awaiting_payment' && !receiptUnderReview(booking))
      FilledButton.icon(onPressed: () => payBooking(context, state, booking), icon: const Icon(Icons.payment), label: const Text('ادفع الآن')),
    if (receiptUnderReview(booking))
      const Text('أُرسل إيصال التحويل، وينتظر مراجعة صاحب القاعة. يتأكد الحجز بعد قبوله.', style: TextStyle(color: muted, fontSize: 12)),
    if (['pending', 'awaiting_payment', 'confirmed'].contains(status))
      OutlinedButton.icon(
        onPressed: () => Navigator.push(
            context, MaterialPageRoute(builder: (_) => CustomerEventPage(state: state, bookingId: text(booking['id'])))),
        icon: const Icon(Icons.celebration_outlined),
        label: const Text('مناسبتي والخدمات'),
      ),
    if (status == 'confirmed' && latitude != null && longitude != null)
      OutlinedButton.icon(
        onPressed: () => launchUrl(Uri.parse('https://www.google.com/maps/dir/?api=1&destination=$latitude,$longitude'),
            mode: LaunchMode.externalApplication),
        icon: const Icon(Icons.directions_outlined),
        label: const Text('الاتجاهات'),
      ),
    if (status == 'confirmed' && booking['rating'] == null)
      OutlinedButton.icon(onPressed: () => reviewVenueBooking(context, state, booking), icon: const Icon(Icons.star_outline), label: const Text('تقييم')),
    if (canDispute(booking, userId))
      OutlinedButton.icon(onPressed: () => disputeBooking(context, state, booking), icon: const Icon(Icons.report_outlined), label: const Text('اعتراض')),
    if (canRequestReschedule(booking, userId))
      OutlinedButton.icon(
          onPressed: () => rescheduleBooking(context, state, booking), icon: const Icon(Icons.edit_calendar_outlined), label: const Text('تغيير الموعد')),
    if (_cancellable(booking) && (['pending', 'awaiting_payment'].contains(status) || status == 'confirmed' && booking['payment_status'] == 'paid' && text(booking['refund_status']).isEmpty))
      TextButton(onPressed: () => cancelBooking(context, state, booking), child: const Text('إلغاء الحجز', style: TextStyle(color: bad))),
  ];
}

/// Customer actions for a service booking.
List<Widget> customerServiceActions(BuildContext context, AppState state, Map<String, dynamic> booking) {
  final userId = text(state.user?['id']);
  final status = text(booking['status']);
  return [
    if (status == 'awaiting_payment')
      FilledButton.icon(
          onPressed: () => payBooking(context, state, booking, service: true), icon: const Icon(Icons.payment), label: const Text('ادفع الآن')),
    if (status == 'confirmed' && booking['rating'] == null)
      OutlinedButton.icon(onPressed: () => reviewServiceBooking(context, state, booking), icon: const Icon(Icons.star_outline), label: const Text('تقييم')),
    if (canDispute(booking, userId))
      OutlinedButton.icon(
          onPressed: () => disputeBooking(context, state, booking, service: true), icon: const Icon(Icons.report_outlined), label: const Text('اعتراض')),
    if (_cancellable(booking) && ['pending', 'awaiting_payment', 'confirmed'].contains(status))
      TextButton(onPressed: () => cancelBooking(context, state, booking, service: true), child: const Text('إلغاء الحجز', style: TextStyle(color: bad))),
  ];
}

/// Shared summary lines for a booking's money and settlement state.
List<Widget> settlementLines(Map<String, dynamic> booking) {
  final currency = booking['currency'];
  final dispute = text(booking['dispute_status']);
  return [
    ...rescheduleLines(booking),
    if (numberOf(booking['refund_due']) > 0)
      InfoRow(booking['refund_status'] == 'refunded' ? 'المبلغ المُرجع' : 'المبلغ المستحق إرجاعه', money(booking['refund_due'], currency)),
    if (numberOf(booking['refund_amount']) > 0)
      InfoRow(booking['refund_status'] == 'refunded' ? 'المبلغ المُرجع' : 'المبلغ المستحق إرجاعه', money(booking['refund_amount'], currency)),
    if (dispute.isNotEmpty)
      Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Text(
          '${dispute == 'open' ? 'اعتراض بانتظار قرار الإدارة' : 'أُغلق الاعتراض'}: ${booking['dispute_reason'] ?? ''}'
          '${text(booking['dispute_resolution']).isEmpty ? '' : '\nقرار الإدارة: ${booking['dispute_resolution']}'}',
          style: const TextStyle(color: muted, fontSize: 13),
        ),
      ),
  ];
}
