import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'customer_screens.dart';
import 'event_planner.dart';
import 'format.dart';
import 'widgets.dart';

/// «مناسبتي»: one venue booking with the services linked to it, and a way to add another, as on the website.
class CustomerEventPage extends StatefulWidget {
  const CustomerEventPage({super.key, required this.state, required this.bookingId});

  final AppState state;
  final String bookingId;

  @override
  State<CustomerEventPage> createState() => _CustomerEventPageState();
}

class _CustomerEventPageState extends State<CustomerEventPage> {
  Map<String, dynamic>? _booking;
  List<Map<String, dynamic>> _services = const [];
  Map<String, dynamic> _extras = const {};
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
    try {
      final result = await widget.state.api.get('/api/customer/events/${Uri.encodeComponent(widget.bookingId)}');
      if (!mounted) return;
      setState(() {
        _booking = Map<String, dynamic>.from(result['booking'] as Map? ?? {});
        _services = listOf(result['services']);
        _extras = result;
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

  Future<void> _addService() async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => Scaffold(
          appBar: AppBar(title: const Text('إضافة خدمة للمناسبة')),
          body: ServicesTab(state: widget.state, venueBooking: _booking),
        ),
      ),
    );
    if (mounted) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final booking = _booking;
    return Scaffold(
      appBar: AppBar(title: const Text('مناسبتي')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error.isNotEmpty || booking == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Text(_error, textAlign: TextAlign.center),
                      const SizedBox(height: 12),
                      OutlinedButton(onPressed: _load, child: const Text('إعادة المحاولة')),
                    ]),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(padding: const EdgeInsets.all(16), children: [
                    const Text('تابع حجز القاعة والخدمات المرتبطة به.', style: TextStyle(color: muted)),
                    const SizedBox(height: 10),
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                          Row(children: [
                            Expanded(child: Text(text(booking['venue']), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800))),
                            StatusChip.booking(booking),
                          ]),
                          const SizedBox(height: 4),
                          Text('${tr('رقم الحجز')}: ${text(booking['id'])}', style: const TextStyle(color: muted, fontSize: 12)),
                          const Divider(),
                          InfoRow('التاريخ', dateLabel(booking['date'])),
                          InfoRow('الوقت', '${text(booking['start'])} – ${text(booking['end'])}'),
                          InfoRow('الإجمالي', money(booking['total'], text(booking['currency']).isEmpty ? 'OMR' : text(booking['currency'])), strong: true),
                        ]),
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text('إلغاء حجز القاعة لا يلغي الخدمات المرتبطة تلقائيًا، والعكس صحيح. تُدار الموافقة والدفع لكل حجز بشكل منفصل.',
                        style: TextStyle(color: muted, fontSize: 12)),
                    const SizedBox(height: 14),
                    Row(children: [
                      const Expanded(child: SectionTitle('الخدمات المرتبطة')),
                      if (['pending', 'awaiting_payment', 'confirmed'].contains(booking['status']))
                        FilledButton.icon(
                          key: const ValueKey('event-add-service'),
                          onPressed: _addService,
                          icon: const Icon(Icons.add, size: 18),
                          label: const Text('إضافة خدمة للمناسبة'),
                        ),
                    ]),
                    if (_services.isEmpty)
                      const Card(child: Padding(padding: EdgeInsets.all(16), child: Text('لا توجد خدمات مرتبطة بهذه المناسبة.', style: TextStyle(color: muted)))),
                    for (final service in _services)
                      Card(
                        child: ListTile(
                          contentPadding: const EdgeInsets.all(14),
                          title: Text(text(service['service_name']), style: const TextStyle(fontWeight: FontWeight.w700)),
                          subtitle: Text('${text(service['provider_name'])}\n${text(service['date'])} · ${text(service['start'])} – ${text(service['end'])}'),
                          isThreeLine: true,
                          trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                            StatusChip.booking(Map<String, dynamic>.from(service)),
                            const SizedBox(height: 4),
                            Text(money(service['price']), style: const TextStyle(color: brand, fontWeight: FontWeight.w700)),
                          ]),
                        ),
                      ),
                    EventExtras(
                      state: widget.state,
                      booking: booking,
                      extras: _extras,
                      onUpdate: (result) => setState(() => _extras = {..._extras, ...result}),
                    ),
                  ]),
                ),
    );
  }
}
