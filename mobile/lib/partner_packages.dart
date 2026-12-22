import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'customer_pages.dart';
import 'format.dart';
import 'widgets.dart';

const _placements = {
  'search_top': 'أعلى نتائج البحث',
  'search_inline': 'ضمن نتائج البحث',
  'offers': 'قسم العروض',
  'services_top': 'أعلى صفحة خدمات المناسبات',
};

/// Ads, subscriptions and the registration fee for venue owners and service providers, as on the website.
class PartnerPackagesTab extends StatelessWidget {
  const PartnerPackagesTab({super.key, required this.state});

  final AppState state;

  Map<String, dynamic> get _settings => Map<String, dynamic>.from(state.data['packageSettings'] as Map? ?? {});

  String _stateLabel(Map<String, dynamic> order) {
    if (order['status'] == 'awaiting_payment' && order['payment_status'] == 'pending_review') return 'الإيصال قيد مراجعة الإدارة';
    if (order['status'] == 'active' && order['kind'] != 'registration') {
      final today = text(_settings['today']);
      if (text(order['ends_on']).compareTo(today) < 0) return 'انتهت';
      if (text(order['starts_on']).compareTo(today) > 0) return 'تبدأ ${order['starts_on']}';
      return 'تعمل الآن';
    }
    return const {'awaiting_payment': 'بانتظار الدفع', 'active': 'مفعّلة', 'cancelled': 'ملغاة', 'rejected': 'مرفوضة'}[order['status']] ??
        text(order['status']);
  }

  @override
  Widget build(BuildContext context) {
    final settings = _settings;
    final owner = state.role == 'owner';
    final catalog = listOf(state.data['ownerPackages']);
    final orders = listOf(state.data['packageOrders']);
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        PageHeading(
          eyebrow: owner ? 'لأصحاب القاعات' : 'لمقدمي الخدمات',
          title: owner ? 'الباقات والإعلانات' : 'الباقات والرسوم',
          detail: 'الدفع بالبطاقة يفعّل الباقة فورًا، والتحويل البنكي بعد مراجعة الإدارة للإيصال.',
        ),
        if (settings['registration_due'] == true)
          Card(
            color: const Color(0xFFFFF7E6),
            child: ListTile(
              leading: const Icon(Icons.verified_user_outlined, color: gold),
              title: const Text('رسوم التسجيل', style: TextStyle(fontWeight: FontWeight.w800)),
              subtitle: Text(
                '${(num.tryParse('${settings['registration_days']}') ?? 0) > 0 ? '${tr('صالحة')} ${settings['registration_days']} ${tr('يومًا')}' : tr('تُدفع مرة واحدة')}'
                ' · ${money(settings['registration_fee'])}',
              ),
              trailing: FilledButton(onPressed: () => _payRegistration(context), child: const Text('ادفع')),
            ),
          ),
        const SizedBox(height: 8),
        const Text('الإعلانات المدفوعة', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
        ..._offers(context, catalog.where((item) => item['kind'] == 'ad').toList(), 'لا توجد باقات إعلانات متاحة حاليًا.'),
        const SizedBox(height: 12),
        const Text('الاشتراكات', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
        ..._offers(context, catalog.where((item) => item['kind'] == 'subscription').toList(), 'لا توجد اشتراكات متاحة حاليًا.'),
        const SizedBox(height: 12),
        const Text('طلباتي', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
        if (orders.isEmpty) const EmptyState('لم تطلب أي باقة بعد', icon: Icons.local_offer_outlined),
        for (final order in orders)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(
                  '${order['kind'] == 'registration' ? tr('رسوم التسجيل') : text(order['package_name'])}'
                  '${_target(order).isEmpty ? '' : ' · ${_target(order)}'}',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                Text('${money(order['price'], order['currency'])} · ${tr(_stateLabel(order))}', style: const TextStyle(color: muted)),
                if (text(order['starts_on']).isNotEmpty && text(order['ends_on']).isNotEmpty)
                  Text('${order['starts_on']} → ${order['ends_on']}${text(order['renews_order_id']).isEmpty ? '' : ' · ${tr('تجديد')}'}',
                      style: const TextStyle(color: muted)),
                if (text(order['review_reason']).isNotEmpty) Text(text(order['review_reason']), style: const TextStyle(color: bad)),
                if (order['status'] == 'awaiting_payment' && order['payment_status'] == 'unpaid')
                  Wrap(spacing: 8, children: [
                    FilledButton(onPressed: () => _pay(context, order), child: const Text('ادفع')),
                    TextButton(
                      onPressed: () => state.act(
                        () => state.api.post('/api/package-orders/${Uri.encodeComponent(text(order['id']))}/cancel'),
                        success: 'أُلغي الطلب.',
                      ),
                      child: const Text('إلغاء'),
                    ),
                  ]),
                if (order['kind'] == 'ad' && text(order['image_path']).isNotEmpty) ...[
                  const SizedBox(height: 6),
                  ClipRRect(borderRadius: BorderRadius.circular(8), child: NetImage(state.api, text(order['image_path']), height: 110)),
                ],
                if (order['kind'] == 'ad' &&
                    (order['status'] == 'awaiting_payment' || (order['status'] == 'active' && text(order['ends_on']).compareTo(text(settings['today'])) >= 0)))
                  TextButton.icon(
                    onPressed: () => _adImage(context, order),
                    icon: const Icon(Icons.image_outlined, size: 18),
                    label: Text(text(order['image_path']).isEmpty ? 'إضافة صورة للإعلان' : 'تغيير صورة الإعلان'),
                  ),
                if (order['can_renew'] == true)
                  FilledButton.icon(
                    onPressed: () => _renew(context, order),
                    icon: const Icon(Icons.autorenew, size: 18),
                    label: const Text('جدّد'),
                  ),
              ]),
            ),
          ),
        const SizedBox(height: 4),
        const Text('يظهر زر «جدّد» خلال آخر 30 يومًا من المدة، ويبدأ التجديد في اليوم التالي لانتهائها.', style: TextStyle(color: muted, fontSize: 12)),
        const SizedBox(height: 8),
        Card(child: WhatsAppOffersSwitch(state: state)),
      ]),
    );
  }

  /// The venue or the service an order is for.
  String _target(Map<String, dynamic> order) => text(order['venue_name']).isNotEmpty ? text(order['venue_name']) : text(order['service_name']);

  Future<void> _renew(BuildContext context, Map<String, dynamic> order) async {
    try {
      final created = await state.api.post('/api/package-orders/${Uri.encodeComponent(text(order['id']))}/renew');
      await state.reload();
      final renewal = Map<String, dynamic>.from(created['order'] as Map);
      if (renewal['status'] == 'active') {
        state.onMessage?.call('تم التجديد.');
      } else if (context.mounted) {
        await _pay(context, renewal);
      }
    } on ApiError catch (failure) {
      state.onMessage?.call(failure.message, error: true);
    }
  }

  List<Widget> _offers(BuildContext context, List<Map<String, dynamic>> items, String empty) {
    if (items.isEmpty) return [Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(empty, style: const TextStyle(color: muted)))];
    return [
      for (final item in items)
        Card(
          child: ListTile(
            title: Text(text(item['name']), style: const TextStyle(fontWeight: FontWeight.w800)),
            subtitle: Text([
              item['kind'] == 'ad'
                  ? '${tr('إعلان في')} ${tr(_placements[item['placement']] ?? '')}'
                  : tr(state.role == 'provider' ? 'تظهر خدمتك «مميزة» ويتقدم اسمك في قائمة مقدمي الخدمات' : 'تظهر قاعتك ضمن المميزة وتتقدم في نتائج البحث'),
              if (text(item['description']).isNotEmpty) text(item['description']),
              '${money(item['price'])} · ${item['duration_days']} ${tr('يوم')}',
            ].join('\n')),
            isThreeLine: true,
            trailing: FilledButton(onPressed: () => _order(context, item), child: const Text('اطلب')),
          ),
        ),
    ];
  }

  Future<void> _order(BuildContext context, Map<String, dynamic> item) async {
    // An owner buys a package for a published venue, a provider for a running service.
    final provider = state.role == 'provider';
    final targets = provider
        ? state.services.where((service) => service['provider_id'] == state.user?['id'] && (service['active'] == 1 || service['active'] == true)).toList()
        : state.venues.where((venue) => venue['owner_id'] == state.user?['id'] && venue['status'] == 'active').toList();
    if (targets.isEmpty) {
      state.onMessage?.call(provider ? 'يمكن طلب الباقات لخدمة مفعّلة فقط.' : 'يمكن طلب الباقات لقاعة منشورة فقط.', error: true);
      return;
    }
    final result = await showDialog<Map<String, String>>(
      context: context,
      builder: (_) => _OrderDialog(state: state, item: item, venues: targets, forService: provider),
    );
    if (result == null || !context.mounted) return;
    try {
      final created = await state.api.post('/api/package-orders', {'package_id': item['id'], ...result});
      await state.reload();
      final order = Map<String, dynamic>.from(created['order'] as Map);
      if (order['status'] == 'active') {
        state.onMessage?.call('تم تفعيل الباقة.');
      } else if (context.mounted) {
        await _pay(context, order);
      }
    } on ApiError catch (failure) {
      state.onMessage?.call(failure.message, error: true);
    }
  }

  Future<void> _payRegistration(BuildContext context) async {
    try {
      final created = await state.api.post('/api/package-orders', {'kind': 'registration'});
      await state.reload();
      if (context.mounted) await _pay(context, Map<String, dynamic>.from(created['order'] as Map));
    } on ApiError catch (failure) {
      state.onMessage?.call(failure.message, error: true);
    }
  }

  Future<void> _pay(BuildContext context, Map<String, dynamic> order) async {
    final settings = _settings;
    final card = settings['card_payments'] == true;
    final bank = text(settings['bank_iban']).isNotEmpty;
    if (!card && !bank) {
      state.onMessage?.call('الدفع غير متاح حاليًا. تواصل مع الإدارة.', error: true);
      return;
    }
    final method = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Text('${tr('ادفع')} ${money(order['price'], order['currency'])}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          ),
          if (card)
            ListTile(
              leading: const Icon(Icons.credit_card, color: brand),
              title: const Text('بطاقة عبر ثواني'),
              subtitle: const Text('تفعيل فوري'),
              onTap: () => Navigator.pop(context, 'card'),
            ),
          if (bank)
            ListTile(
              leading: const Icon(Icons.account_balance_outlined, color: brand),
              title: const Text('تحويل بنكي'),
              subtitle: Text('${settings['bank_account_name']} · ${settings['bank_name']}\n${settings['bank_iban']}'),
              isThreeLine: true,
              onTap: () => Navigator.pop(context, 'bank'),
            ),
          const SizedBox(height: 12),
        ]),
      ),
    );
    if (method == null) return;
    final id = Uri.encodeComponent(text(order['id']));
    if (method == 'card') {
      try {
        final result = await state.api.post('/api/package-orders/$id/thawani-checkout');
        if (result['paid'] == true) {
          await state.reload();
          state.onMessage?.call('تم الدفع وتفعيل الباقة.');
          return;
        }
        state.pendingPayments.add('package:${order['id']}');
        final opened = await launchUrl(Uri.parse(text(result['url'])), mode: LaunchMode.inAppBrowserView);
        if (!opened) {
          state.pendingPayments.clear();
          state.onMessage?.call('تعذر فتح صفحة الدفع.', error: true);
        }
      } on ApiError catch (failure) {
        state.onMessage?.call(failure.message, error: true);
      }
      return;
    }
    final receipt = await pickImageDataUrl(state, maxMegabytes: 10);
    if (receipt == null) return;
    await state.act(
      () => state.api.post('/api/package-orders/$id/receipt', {'receipt_data_url': receipt}),
      success: 'أُرسل الإيصال وينتظر مراجعة الإدارة.',
    );
  }

  /// Adds, changes or removes the picture of an ad that is waiting for payment or still running.
  Future<void> _adImage(BuildContext context, Map<String, dynamic> order) async {
    final id = Uri.encodeComponent(text(order['id']));
    var remove = false;
    if (text(order['image_path']).isNotEmpty) {
      final choice = await showModalBottomSheet<String>(
        context: context,
        builder: (context) => SafeArea(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            ListTile(leading: const Icon(Icons.image_outlined), title: const Text('تغيير الصورة'), onTap: () => Navigator.pop(context, 'change')),
            ListTile(
              leading: const Icon(Icons.hide_image_outlined, color: bad),
              title: const Text('حذف الصورة والعودة لصورة القاعة'),
              onTap: () => Navigator.pop(context, 'remove'),
            ),
          ]),
        ),
      );
      if (choice == null) return;
      remove = choice == 'remove';
    }
    final picture = remove ? '' : await pickImageDataUrl(state, maxMegabytes: 5);
    if (picture == null) return;
    await state.act(
      () => state.api.put('/api/package-orders/$id/image', {'image_data_url': picture}),
      success: remove ? 'حُذفت صورة الإعلان.' : 'حُفظت صورة الإعلان.',
    );
  }
}

/// Lets the user pick a JPEG, PNG or WebP picture and returns it as a data URL, or null if they cancel or it is unsuitable.
Future<String?> pickImageDataUrl(AppState state, {required int maxMegabytes}) async {
  final picked = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: const ['jpg', 'jpeg', 'png', 'webp']);
  if (picked.isEmpty) return null;
  final file = picked.first;
  final mime = const {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp'}[(file.extension ?? '').toLowerCase()];
  if (mime == null) {
    state.onMessage?.call('الصورة يجب أن تكون JPEG أو PNG أو WebP.', error: true);
    return null;
  }
  final bytes = await file.xFile.readAsBytes();
  if (bytes.length > maxMegabytes * 1024 * 1024) {
    state.onMessage?.call('${tr('حجم الصورة أكبر من المسموح')} ($maxMegabytes MB).', error: true);
    return null;
  }
  return 'data:$mime;base64,${base64Encode(bytes)}';
}

class _OrderDialog extends StatefulWidget {
  const _OrderDialog({required this.state, required this.item, required this.venues, this.forService = false});

  final AppState state;
  final Map<String, dynamic> item;

  /// The owner's venues, or the provider's services when [forService] is true.
  final List<Map<String, dynamic>> venues;
  final bool forService;

  @override
  State<_OrderDialog> createState() => _OrderDialogState();
}

class _OrderDialogState extends State<_OrderDialog> {
  late String _venue = text(widget.venues.first['id']);
  DateTime _start = DateTime.now();
  late final _title = TextEditingController(text: text(widget.venues.first['name']));
  String? _picture;

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ad = widget.item['kind'] == 'ad';
    return AlertDialog(
      title: Text(text(widget.item['name'])),
      content: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          DropdownButtonFormField<String>(
            isExpanded: true,
            initialValue: _venue,
            decoration: InputDecoration(labelText: tr(widget.forService ? 'الخدمة' : 'القاعة')),
            items: [for (final venue in widget.venues) DropdownMenuItem(value: text(venue['id']), child: Text(text(venue['name'])))],
            onChanged: (value) => setState(() => _venue = value ?? _venue),
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            icon: const Icon(Icons.event_outlined),
            label: Text('${tr('تاريخ البداية')}: ${isoDate(_start)}'),
            onPressed: () async {
              final now = DateTime.now();
              final picked = await showDatePicker(
                context: context,
                initialDate: _start,
                firstDate: DateTime(now.year, now.month, now.day),
                lastDate: now.add(const Duration(days: 180)),
              );
              if (picked != null) setState(() => _start = picked);
            },
          ),
          if (ad) ...[
            const SizedBox(height: 12),
            TextField(controller: _title, maxLength: 120, decoration: InputDecoration(labelText: tr('عنوان الإعلان'))),
            OutlinedButton.icon(
              icon: Icon(_picture == null ? Icons.add_photo_alternate_outlined : Icons.check_circle_outline),
              label: Text(_picture == null ? 'إرفاق صورة للإعلان (اختيارية)' : 'أُرفقت الصورة · اضغط للتغيير'),
              onPressed: () async {
                final picture = await pickImageDataUrl(widget.state, maxMegabytes: 5);
                if (picture != null && mounted) setState(() => _picture = picture);
              },
            ),
            Text(
              widget.forService ? 'بدون صورة يظهر الإعلان بأول صورة من أعمالك.' : 'بدون صورة يظهر الإعلان بصورة قاعتك.',
              style: const TextStyle(color: muted, fontSize: 12),
            ),
            const SizedBox(height: 8),
          ],
          Text(
            '${money(widget.item['price'])} · ${widget.item['duration_days']} ${tr('يوم')}. '
            '${tr('إذا دفعت بعد تاريخ البداية تبدأ المدة من يوم الدفع.')}',
            style: const TextStyle(color: muted, fontSize: 12),
          ),
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('إلغاء')),
        FilledButton(
          onPressed: () => Navigator.pop(context, {
            widget.forService ? 'service_id' : 'venue_id': _venue,
            'starts_on': isoDate(_start),
            if (ad) 'title': _title.text.trim(),
            if (ad && _picture != null) 'image_data_url': _picture!,
          }),
          child: const Text('متابعة للدفع'),
        ),
      ],
    );
  }
}

/// Offers by WhatsApp reach only those who switch this on, as Meta requires.
class WhatsAppOffersSwitch extends StatelessWidget {
  const WhatsAppOffersSwitch({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final enabled = state.user?['whatsapp_offers'] == true;
    return SwitchListTile(
      secondary: const Icon(Icons.campaign_outlined, color: brand),
      title: const Text('استلام العروض عبر واتساب', style: TextStyle(fontWeight: FontWeight.w700)),
      subtitle: const Text('عروض وإعلانات أنس على رقم هاتفك. يمكنك إيقافها في أي وقت.', style: TextStyle(color: muted, fontSize: 12)),
      value: enabled,
      onChanged: (value) => state.act(
        () => state.api.put('/api/account/whatsapp-offers', {'enabled': value}),
        success: value ? 'ستصلك عروض أنس عبر واتساب.' : 'أُوقفت عروض واتساب.',
      ),
    );
  }
}
