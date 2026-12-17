import 'package:material_ui/material_ui.dart';

import 'app_state.dart';
import 'booking_actions.dart';
import 'format.dart';
import 'widgets.dart';

class DiscoverTab extends StatefulWidget {
  const DiscoverTab({super.key, required this.state});

  final AppState state;

  @override
  State<DiscoverTab> createState() => _DiscoverTabState();
}

class _DiscoverTabState extends State<DiscoverTab> {
  String _query = '';
  String _city = '';
  bool _favoritesOnly = false;

  @override
  Widget build(BuildContext context) {
    final state = widget.state;
    final favorites = state.favorites.toSet();
    final all = state.venues.where((venue) => venue['status'] == 'active').toList();
    final cities = {for (final venue in all) text(venue['city'])}.where((city) => city.isNotEmpty).toList()..sort();
    final query = _query.trim().toLowerCase();
    final venues = all.where((venue) {
      if (_favoritesOnly && !favorites.contains(venue['id'])) return false;
      if (_city.isNotEmpty && venue['city'] != _city) return false;
      if (query.isEmpty) return true;
      return '${venue['name']} ${venue['city']} ${venue['governorate']} ${venue['type']}'.toLowerCase().contains(query);
    }).toList();
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'ابحث باسم القاعة أو المدينة'),
            onChanged: (value) => setState(() => _query = value),
          ),
          const SizedBox(height: 10),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(children: [
              FilterChip(
                label: const Text('المفضلة'),
                selected: _favoritesOnly,
                onSelected: (value) => setState(() => _favoritesOnly = value),
              ),
              const SizedBox(width: 8),
              ChoiceChip(label: const Text('كل المدن'), selected: _city.isEmpty, onSelected: (_) => setState(() => _city = '')),
              for (final city in cities) ...[
                const SizedBox(width: 8),
                ChoiceChip(label: Text(city), selected: _city == city, onSelected: (_) => setState(() => _city = city)),
              ],
            ]),
          ),
          const SizedBox(height: 12),
          if (venues.isEmpty) const EmptyState('لا توجد قاعات مطابقة', detail: 'غيّر البحث أو المدينة.', icon: Icons.search_off),
          for (final venue in venues)
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: VenueCard(state: state, venue: venue, favorite: favorites.contains(venue['id'])),
            ),
        ],
      ),
    );
  }
}

class VenueCard extends StatelessWidget {
  const VenueCard({super.key, required this.state, required this.venue, required this.favorite});

  final AppState state;
  final Map<String, dynamic> venue;
  final bool favorite;

  @override
  Widget build(BuildContext context) {
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => VenueDetailPage(state: state, venueId: text(venue['id'])))),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            NetImage(state.api, text(venue['image'])),
            Padding(
              padding: const EdgeInsets.all(14),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(text(venue['name']), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                      const SizedBox(height: 4),
                      Text('${venue['city']} · حتى ${venue['capacity']} ضيف', style: const TextStyle(color: muted)),
                      const SizedBox(height: 6),
                      Text('من ${money(venue['price'], venue['currency'])}', style: const TextStyle(color: brand, fontWeight: FontWeight.w700)),
                    ]),
                  ),
                  if (numberOf(venue['rating']) > 0)
                    Row(children: [
                      const Icon(Icons.star_rounded, color: gold, size: 18),
                      Text(numberOf(venue['rating']).toStringAsFixed(1)),
                    ]),
                  IconButton(
                    tooltip: favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة',
                    icon: Icon(favorite ? Icons.favorite : Icons.favorite_border, color: brand),
                    onPressed: () => state.act(
                      () => state.api.post('/api/venues/${Uri.encodeComponent(text(venue['id']))}/favorite', {'favorite': !favorite}),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class VenueDetailPage extends StatelessWidget {
  const VenueDetailPage({super.key, required this.state, required this.venueId});

  final AppState state;
  final String venueId;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: state,
      builder: (context, _) {
        final venue = state.venues.where((item) => item['id'] == venueId).firstOrNull;
        if (venue == null) return Scaffold(appBar: AppBar(), body: const EmptyState('القاعة غير متاحة الآن'));
        final images = <String>{
          text(venue['image']),
          for (final media in listOf(venue['media'])) if (media['kind'] == 'image') text(media['path']),
        }.where((path) => path.isNotEmpty).toList();
        final packages = listOf(venue['packages']);
        final features = (venue['features'] is List ? venue['features'] as List : const []).map((item) => '$item').toList();
        return Scaffold(
          appBar: AppBar(title: Text(text(venue['name']))),
          body: ListView(
            padding: const EdgeInsets.only(bottom: 100),
            children: [
              SizedBox(
                height: 230,
                child: images.isEmpty
                    ? NetImage(state.api, null, height: 230)
                    : PageView(children: [for (final image in images) NetImage(state.api, image, height: 230)]),
              ),
              Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(text(venue['name']), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
                    const SizedBox(height: 4),
                    Text([venue['governorate'], venue['city'], venue['type']].map(text).where((part) => part.isNotEmpty).join(' · '),
                        style: const TextStyle(color: muted)),
                    const SizedBox(height: 14),
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(children: [
                          InfoRow('السعة', 'حتى ${venue['capacity']} ضيف'),
                          InfoRow('وقت الحجز', '${venue['booking_start']} – ${venue['booking_end']}'),
                          InfoRow('السعر يبدأ من', money(venue['price'], venue['currency'])),
                          if (numberOf(venue['deposit']) > 0) InfoRow('التأمين المسترد', money(venue['deposit'], venue['currency'])),
                          InfoRow('الإلغاء', venue['cancellation_allowed'] == false
                              ? 'غير متاح'
                              : venue['cancellation_policy'] == 'deadline'
                                  ? 'استرداد قبل الموعد بـ${venue['cancellation_days']} أيام'
                                  : 'الإيجار غير مسترد'),
                          for (final row in venuePolicyRows(
                              (state.data['venuePolicyItems'] ?? state.config['venuePolicyItems']) as List? ?? const [], venue))
                            InfoRow(row.key, row.value),
                        ]),
                      ),
                    ),
                    if (packages.isNotEmpty) const SectionTitle('الباقات'),
                    for (final item in packages)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Card(
                          child: ListTile(
                            title: Text(text(item['name']), style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text((item['includes'] as List? ?? const []).join('، ')),
                            trailing: Text(money(item['price'], venue['currency']), style: const TextStyle(color: brand, fontWeight: FontWeight.w700)),
                          ),
                        ),
                      ),
                    if (features.isNotEmpty) ...[
                      const SectionTitle('المزايا'),
                      Wrap(spacing: 8, runSpacing: 8, children: [for (final feature in features) Chip(label: Text(feature))]),
                    ],
                    if (text(venue['policies']).isNotEmpty) ...[
                      const SectionTitle('السياسات'),
                      Text(text(venue['policies'])),
                    ],
                  ],
                ),
              ),
            ],
          ),
          bottomNavigationBar: SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: FilledButton(
                onPressed: venue['owner_id'] == state.user?['id']
                    ? null
                    : () => Navigator.push(context, MaterialPageRoute(builder: (_) => BookVenuePage(state: state, venue: venue))),
                child: const Text('اطلب الحجز'),
              ),
            ),
          ),
        );
      },
    );
  }
}

class BookVenuePage extends StatefulWidget {
  const BookVenuePage({super.key, required this.state, required this.venue});

  final AppState state;
  final Map<String, dynamic> venue;

  @override
  State<BookVenuePage> createState() => _BookVenuePageState();
}

class _BookVenuePageState extends State<BookVenuePage> {
  late final List<Map<String, dynamic>> _packages;
  late final TextEditingController _guests;
  final _note = TextEditingController();
  int _package = 0;
  DateTime? _date;
  String _availability = '';
  bool _available = false;
  bool _busy = false;

  Map<String, dynamic> get venue => widget.venue;
  Map<String, dynamic>? get _market =>
      listOf(widget.state.data['markets']).where((market) => market['code'] == venue['market_code']).firstOrNull;

  @override
  void initState() {
    super.initState();
    final packages = listOf(venue['packages']);
    _packages = packages.isNotEmpty
        ? packages
        : [
            {'name': 'الباقة الأساسية', 'price': venue['price'], 'includes': ['استخدام القاعة']}
          ];
    final capacity = numberOf(venue['capacity']).toInt();
    _guests = TextEditingController(text: '${capacity < 150 ? capacity : 150}');
  }

  @override
  void dispose() {
    _guests.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _date ?? now.add(const Duration(days: 1)),
      firstDate: now.add(const Duration(days: 1)),
      lastDate: now.add(const Duration(days: 730)),
      helpText: 'اختر تاريخ المناسبة',
    );
    if (picked == null) return;
    setState(() {
      _date = picked;
      _availability = 'جارٍ التحقق من التوفر…';
      _available = false;
    });
    try {
      final result = await widget.state.api.get(
          '/api/venues/${Uri.encodeComponent(text(venue['id']))}/availability?date=${isoDate(picked)}');
      if (!mounted || _date != picked) return;
      setState(() {
        _available = result['available'] == true;
        _availability = _available ? 'القاعة متاحة في هذا اليوم.' : 'القاعة غير متاحة في هذا اليوم. اختر يومًا آخر.';
      });
    } catch (failure) {
      if (mounted) setState(() => _availability = '$failure');
    }
  }

  Future<void> _submit() async {
    final guests = int.tryParse(_guests.text.trim()) ?? 0;
    final capacity = numberOf(venue['capacity']).toInt();
    if (_date == null || !_available) return showMessage(context, 'اختر تاريخًا متاحًا.', error: true);
    if (guests < 1 || guests > capacity) return showMessage(context, 'عدد الضيوف من 1 إلى $capacity.', error: true);
    setState(() => _busy = true);
    try {
      final result = await widget.state.api.post('/api/bookings', {
        'package': _packages[_package]['name'],
        'date': isoDate(_date!),
        'guests': guests,
        'start': venue['booking_start'],
        'end': venue['booking_end'],
        'note': _note.text.trim(),
        'venue_id': venue['id'],
        'deposit': numberOf(venue['deposit']),
        'cancellation_policy': venue['cancellation_policy'],
        'cancellation_days': venue['cancellation_days'],
        'cancellation_allowed': venue['cancellation_allowed'],
      });
      await widget.state.reload();
      if (!mounted) return;
      final booking = result['booking'] as Map? ?? {};
      widget.state.onMessage?.call(booking['status'] == 'awaiting_payment'
          ? 'قُبل الطلب تلقائيًا ويمكنك إتمام الدفع من حجوزاتي.'
          : 'أُرسل طلبك. انتظر موافقة صاحب القاعة قبل الدفع.');
      Navigator.of(context).popUntil((route) => route.isFirst);
    } catch (failure) {
      if (mounted) showMessage(context, '$failure', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final price = numberOf(_packages[_package]['price']);
    final taxRate = numberOf(_market?['tax']);
    final tax = double.parse((price * taxRate / 100).toStringAsFixed(2));
    final deposit = numberOf(venue['deposit']);
    final currency = venue['currency'] ?? _market?['currency_code'];
    return Scaffold(
      appBar: AppBar(title: const Text('طلب حجز')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(text(venue['name']), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          const SizedBox(height: 16),
          DropdownButtonFormField<int>(
            initialValue: _package,
            decoration: const InputDecoration(labelText: 'الباقة'),
            items: [
              for (final (index, item) in _packages.indexed)
                DropdownMenuItem(value: index, child: Text('${item['name']} · ${money(item['price'], currency)}')),
            ],
            onChanged: (value) => setState(() => _package = value ?? 0),
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _pickDate,
            icon: const Icon(Icons.event),
            label: Text(_date == null ? 'اختر التاريخ' : dateLabel(isoDate(_date!))),
          ),
          if (_availability.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(_availability, style: TextStyle(color: _available ? good : muted)),
            ),
          const SizedBox(height: 12),
          TextField(
            controller: _guests,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(labelText: 'عدد الضيوف (حتى ${venue['capacity']})'),
          ),
          const SizedBox(height: 12),
          InfoRow('الدخول والخروج', '${venue['booking_start']} – ${venue['booking_end']}'),
          const SizedBox(height: 12),
          TextField(controller: _note, maxLength: 1000, maxLines: 3, decoration: const InputDecoration(labelText: 'ملاحظات (اختياري)')),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(children: [
                InfoRow('الباقة', money(price, currency)),
                InfoRow('الضريبة (${taxRate.toStringAsFixed(0)}%)', money(tax, currency)),
                if (deposit > 0) InfoRow('التأمين المسترد', money(deposit, currency)),
                const Divider(),
                InfoRow('الإجمالي التقديري', money(price + tax + deposit, currency), strong: true),
              ]),
            ),
          ),
          const SizedBox(height: 8),
          const Text('يؤكد الخادم السعر والتوفر. إرسال الطلب لا يخصم أي مبلغ.', style: TextStyle(color: muted, fontSize: 12)),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: FilledButton(onPressed: _busy ? null : _submit, child: Text(_busy ? 'جارٍ الإرسال…' : 'إرسال الطلب')),
        ),
      ),
    );
  }
}

class ServicesTab extends StatefulWidget {
  const ServicesTab({super.key, required this.state});

  final AppState state;

  @override
  State<ServicesTab> createState() => _ServicesTabState();
}

class _ServicesTabState extends State<ServicesTab> {
  String _category = '';

  @override
  Widget build(BuildContext context) {
    final state = widget.state;
    final services = state.services.where((service) => _category.isEmpty || service['category'] == _category).toList();
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Wrap(spacing: 8, children: [
            ChoiceChip(label: const Text('الكل'), selected: _category.isEmpty, onSelected: (_) => setState(() => _category = '')),
            for (final entry in providerCategories.entries)
              ChoiceChip(label: Text(entry.value), selected: _category == entry.key, onSelected: (_) => setState(() => _category = entry.key)),
          ]),
          const SizedBox(height: 12),
          if (services.isEmpty) const EmptyState('لا توجد خدمات متاحة الآن', icon: Icons.room_service_outlined),
          for (final service in services)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Card(
                child: ListTile(
                  contentPadding: const EdgeInsets.all(14),
                  title: Text(text(service['name']), style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text('${categoryLabel(service['category'])} · ${service['provider_name']}\n${service['start']} – ${service['end']}'),
                  isThreeLine: true,
                  trailing: Text(money(service['price']), style: const TextStyle(color: brand, fontWeight: FontWeight.w700)),
                  onTap: service['booking_enabled'] == false
                      ? () => showMessage(context, 'حجز الخدمات متوقف مؤقتًا.', error: true)
                      : () => Navigator.push(context, MaterialPageRoute(builder: (_) => BookServicePage(state: state, service: service))),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class BookServicePage extends StatefulWidget {
  const BookServicePage({super.key, required this.state, required this.service});

  final AppState state;
  final Map<String, dynamic> service;

  @override
  State<BookServicePage> createState() => _BookServicePageState();
}

class _BookServicePageState extends State<BookServicePage> {
  String _venueBooking = '';
  DateTime? _date;
  String _availability = '';
  bool _available = false;
  bool _busy = false;

  Map<String, dynamic> get service => widget.service;

  List<Map<String, dynamic>> get _linkable => widget.state.bookings
      .where((booking) => ['pending', 'awaiting_payment', 'confirmed'].contains(booking['status']))
      .where((booking) => text(booking['date']).compareTo(isoDate(DateTime.now())) > 0)
      .toList();

  Future<void> _check(DateTime date) async {
    setState(() {
      _date = date;
      _available = false;
      _availability = 'جارٍ التحقق من التوفر…';
    });
    try {
      final result = await widget.state.api.get(
          '/api/services/${Uri.encodeComponent(text(service['id']))}/availability?date=${isoDate(date)}');
      if (!mounted || _date != date) return;
      setState(() {
        _available = result['available'] == true;
        _availability = _available ? 'مقدم الخدمة متاح في هذا اليوم.' : 'مقدم الخدمة غير متاح في هذا اليوم.';
      });
    } catch (failure) {
      if (mounted) setState(() => _availability = '$failure');
    }
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _date ?? now.add(const Duration(days: 1)),
      firstDate: now.add(const Duration(days: 1)),
      lastDate: now.add(const Duration(days: 730)),
    );
    if (picked != null) await _check(picked);
  }

  Future<void> _submit() async {
    if (_date == null || !_available) return showMessage(context, 'اختر تاريخًا متاحًا.', error: true);
    setState(() => _busy = true);
    try {
      final result = await widget.state.api.post('/api/service-bookings', {
        'service_id': service['id'],
        'service_name': service['name'],
        'description': service['description'],
        'vehicle_type': service['vehicle_type'],
        'decoration_package': service['decoration_package'],
        'date': isoDate(_date!),
        'venue_booking_id': _venueBooking,
        'price': service['price'],
        'start': service['start'],
        'end': service['end'],
        'cancellation_policy': service['cancellation_policy'],
        'cancellation_days': service['cancellation_days'],
        'cancellation_allowed': service['cancellation_allowed'],
      });
      await widget.state.reload();
      if (!mounted) return;
      widget.state.onMessage?.call(result['status'] == 'awaiting_payment'
          ? 'قُبل الطلب تلقائيًا ويمكنك إتمام الدفع.'
          : 'أُرسل الطلب بانتظار موافقة مقدم الخدمة.');
      Navigator.pop(context);
    } catch (failure) {
      if (mounted) showMessage(context, '$failure', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final linked = _venueBooking.isNotEmpty;
    return Scaffold(
      appBar: AppBar(title: const Text('حجز خدمة')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(text(service['name']), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          Text('${categoryLabel(service['category'])} · ${service['provider_name']}', style: const TextStyle(color: muted)),
          if (text(service['description']).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(text(service['description']))),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(children: [
                InfoRow('الوقت', '${service['start']} – ${service['end']}'),
                if (text(service['vehicle_type']).isNotEmpty) InfoRow('السيارة', text(service['vehicle_type'])),
                if (text(service['decoration_package']).isNotEmpty) InfoRow('الزينة', text(service['decoration_package'])),
                InfoRow('الإلغاء', service['cancellation_allowed'] == false
                    ? 'غير متاح'
                    : service['cancellation_policy'] == 'deadline'
                        ? 'استرداد قبل الموعد بـ${service['cancellation_days']} أيام'
                        : 'غير قابل للاسترداد بعد الدفع'),
                const Divider(),
                InfoRow('السعر', money(service['price']), strong: true),
              ]),
            ),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: _venueBooking,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'ربطها بحجز قاعة (اختياري)'),
            items: [
              const DropdownMenuItem(value: '', child: Text('حجز مستقل')),
              for (final booking in _linkable)
                DropdownMenuItem(value: text(booking['id']), child: Text('${booking['venue']} · ${booking['date']}', overflow: TextOverflow.ellipsis)),
            ],
            onChanged: (value) {
              setState(() => _venueBooking = value ?? '');
              final booking = _linkable.where((item) => item['id'] == value).firstOrNull;
              final date = booking == null ? null : DateTime.tryParse(text(booking['date']));
              if (date != null) _check(date);
            },
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: linked ? null : _pickDate,
            icon: const Icon(Icons.event),
            label: Text(_date == null ? 'اختر التاريخ' : dateLabel(isoDate(_date!))),
          ),
          if (_availability.isNotEmpty)
            Padding(padding: const EdgeInsets.only(top: 6), child: Text(_availability, style: TextStyle(color: _available ? good : muted))),
          const SizedBox(height: 8),
          const Text('الموافقة والدفع والإلغاء منفصلة لكل من القاعة والخدمة.', style: TextStyle(color: muted, fontSize: 12)),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: FilledButton(onPressed: _busy ? null : _submit, child: Text(_busy ? 'جارٍ الإرسال…' : 'إرسال الطلب')),
        ),
      ),
    );
  }
}

class MyBookingsTab extends StatelessWidget {
  const MyBookingsTab({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final venues = state.bookings;
    final services = state.serviceBookings;
    return DefaultTabController(
      length: 2,
      child: Column(children: [
        const TabBar(tabs: [Tab(text: 'القاعات'), Tab(text: 'الخدمات')]),
        Expanded(
          child: TabBarView(children: [
            RefreshIndicator(
              onRefresh: state.reload,
              child: ListView(padding: const EdgeInsets.all(16), children: [
                if (venues.isEmpty) const EmptyState('لا توجد حجوزات قاعات', detail: 'اختر قاعة من الاستكشاف وأرسل طلبك.'),
                for (final booking in venues) VenueBookingCard(state: state, booking: booking, actions: customerVenueActions(context, state, booking)),
              ]),
            ),
            RefreshIndicator(
              onRefresh: state.reload,
              child: ListView(padding: const EdgeInsets.all(16), children: [
                if (services.isEmpty) const EmptyState('لا توجد حجوزات خدمات'),
                for (final booking in services)
                  ServiceBookingCard(booking: booking, actions: customerServiceActions(context, state, booking), showCustomer: false),
              ]),
            ),
          ]),
        ),
      ]),
    );
  }
}

class VenueBookingCard extends StatelessWidget {
  const VenueBookingCard({super.key, required this.state, required this.booking, required this.actions, this.showCustomer = false});

  final AppState state;
  final Map<String, dynamic> booking;
  final List<Widget> actions;
  final bool showCustomer;

  @override
  Widget build(BuildContext context) {
    final currency = booking['currency'];
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(children: [
                Expanded(child: Text(text(booking['venue']), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15))),
                StatusChip(text(booking['status'])),
              ]),
              const SizedBox(height: 8),
              InfoRow('رقم الحجز', text(booking['id'])),
              if (showCustomer) InfoRow('العميل', text(booking['customer'])),
              InfoRow('التاريخ', dateLabel(booking['date'])),
              InfoRow('الوقت', '${booking['start']} – ${booking['end']}'),
              InfoRow('الضيوف', text(booking['guests'])),
              if (text(booking['package']).isNotEmpty) InfoRow('الباقة', text(booking['package'])),
              if (numberOf(booking['deposit']) > 0) InfoRow('التأمين', money(booking['deposit'], currency)),
              InfoRow('الإجمالي', money(booking['total'], currency), strong: true),
              if (text(booking['note']).isNotEmpty) InfoRow('ملاحظات', text(booking['note'])),
              if (text(booking['rejection_reason']).isNotEmpty) InfoRow('سبب الرفض', text(booking['rejection_reason'])),
              ...settlementLines(booking),
              if (actions.isNotEmpty) ...[
                const SizedBox(height: 10),
                Wrap(spacing: 8, runSpacing: 8, children: actions),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class ServiceBookingCard extends StatelessWidget {
  const ServiceBookingCard({super.key, required this.booking, required this.actions, this.showCustomer = true});

  final Map<String, dynamic> booking;
  final List<Widget> actions;
  final bool showCustomer;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(children: [
                Expanded(child: Text(text(booking['service_name']), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15))),
                StatusChip(text(booking['status'])),
              ]),
              const SizedBox(height: 8),
              InfoRow(showCustomer ? 'العميل' : 'مقدم الخدمة', text(showCustomer ? booking['customer_name'] : booking['provider_name'])),
              InfoRow('التاريخ', dateLabel(booking['date'])),
              InfoRow('الوقت', '${booking['start']} – ${booking['end']}'),
              if (text(booking['linked_venue_name']).isNotEmpty) InfoRow('القاعة المرتبطة', text(booking['linked_venue_name'])),
              InfoRow('السعر', money(booking['price']), strong: true),
              ...settlementLines(booking),
              if (actions.isNotEmpty) ...[
                const SizedBox(height: 10),
                Wrap(spacing: 8, runSpacing: 8, children: actions),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
