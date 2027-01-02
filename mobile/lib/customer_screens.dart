import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'engage.dart';
import 'booking_actions.dart';
import 'content_pages.dart';
import 'customer_pages.dart';
import 'venue_detail.dart';
import 'event_planner.dart';
import 'format.dart';
import 'map_view.dart';
import 'service_directory.dart';
import 'venue_carousel.dart';
import 'widgets.dart';

/// Guests can look around; booking and favourites need an account, as on the website.
/// Returns true when the user may go on.
Future<bool> requireAccount(BuildContext context, AppState state) async {
  if (!state.isGuest) return true;
  final signIn = await confirmDialog(
    context,
    'الحجز يتطلب حسابًا',
    'سجّل الدخول أو أنشئ حسابًا مجانيًا لحجز القاعات والخدمات وحفظ المفضلة.',
    action: 'تسجيل الدخول أو إنشاء حساب',
  );
  if (signIn && context.mounted) {
    Navigator.of(context).popUntil((route) => route.isFirst);
    state.leaveGuest();
  }
  return false;
}

class DiscoverTab extends StatefulWidget {
  const DiscoverTab({super.key, required this.state});

  final AppState state;

  @override
  State<DiscoverTab> createState() => _DiscoverTabState();
}

/// Compares two venues by each key in turn, highest first; "rated" means it has any review.
int _descending(Map<String, dynamic> a, Map<String, dynamic> b, List<String> keys) {
  num value(Map<String, dynamic> venue, String key) => key == 'rated' ? (numberOf(venue['reviews']) > 0 ? 1 : 0) : numberOf(venue[key]);
  for (final key in keys) {
    final order = value(b, key).compareTo(value(a, key));
    if (order != 0) return order;
  }
  return 0;
}

const _sorts = <(String, String)>[
  ('', 'الترتيب الافتراضي'),
  ('asc', 'الأقل سعرًا أولًا'),
  ('desc', 'الأعلى سعرًا أولًا'),
  ('rating', 'الأعلى تقييمًا'),
  ('popular', 'الأكثر حجزًا'),
];

class _DiscoverTabState extends State<DiscoverTab> {
  String _query = '';
  String _governorate = '';
  String _city = '';
  String _type = '';
  String _minPrice = '';
  String _maxPrice = '';
  String _sort = '';
  String _guests = '';
  String _feature = '';
  String _minRating = '';
  String _instant = '';
  DateTimeRange? _dates;
  Set<String> _unavailable = {};

  AppState get state => widget.state;

  Map<String, List<String>> get _governorates {
    final oman = listOf(state.data['markets']).where((market) => market['code'] == 'OM').firstOrNull;
    final raw = oman?['governorates'];
    if (raw is! Map) return {};
    return {for (final entry in raw.entries) '${entry.key}': (entry.value as List? ?? const []).map((item) => '$item').toList()};
  }

  int get _activeFilters =>
      [_governorate, _city, _type, _minPrice, _maxPrice, _sort, _guests, _feature, _minRating, _instant].where((value) => value.isNotEmpty).length +
      (_dates == null ? 0 : 1);

  Future<void> _openFilters() async {
    final governorates = _governorates;
    final types = {
      ...listOf(state.data['venueTypes']).where((type) => type['active'] != false && type['active'] != 0).map((type) => text(type['name'])),
      ...state.activeVenues.map((venue) => text(venue['type'])),
    }.where((name) => name.isNotEmpty).toList();
    final features = {for (final venue in state.activeVenues) ...(venue['features'] as List? ?? const []).map((item) => '$item')}.toList()..sort();
    var governorate = _governorate, city = _city, type = _type, sort = _sort, feature = _feature, rating = _minRating, instant = _instant;
    var dates = _dates;
    final minPrice = TextEditingController(text: _minPrice), maxPrice = TextEditingController(text: _maxPrice);
    final guests = TextEditingController(text: _guests);
    final apply = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => StatefulBuilder(
        builder: (context, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
          child: SingleChildScrollView(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Text('خيارات البحث', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              const SizedBox(height: 14),
              DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: governorate,
                decoration: InputDecoration(labelText: tr('المحافظة')),
                items: [
                  const DropdownMenuItem(value: '', child: Text('كل المحافظات')),
                  for (final name in governorates.keys) DropdownMenuItem(value: name, child: Text(name)),
                ],
                onChanged: (value) => setSheet(() {
                  governorate = value ?? '';
                  city = '';
                }),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                isExpanded: true,
                key: ValueKey(governorate),
                initialValue: city,
                decoration: InputDecoration(labelText: tr('الولاية')),
                items: [
                  const DropdownMenuItem(value: '', child: Text('كل الولايات')),
                  for (final name in governorate.isEmpty ? governorates.values.expand((items) => items) : governorates[governorate] ?? const <String>[])
                    DropdownMenuItem(value: name, child: Text(name)),
                ],
                onChanged: (value) => setSheet(() => city = value ?? ''),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: types.contains(type) ? type : '',
                decoration: InputDecoration(labelText: tr('نوع القاعة')),
                items: [
                  const DropdownMenuItem(value: '', child: Text('كل القاعات')),
                  for (final name in types) DropdownMenuItem(value: name, child: Text(name)),
                ],
                onChanged: (value) => setSheet(() => type = value ?? ''),
              ),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(
                  child: TextField(
                    controller: minPrice,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(labelText: tr('السعر من'), hintText: tr('أي سعر')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: maxPrice,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(labelText: tr('السعر إلى'), hintText: tr('أي سعر')),
                  ),
                ),
              ]),
              const SizedBox(height: 10),
              TextField(
                controller: guests,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(labelText: tr('عدد الضيوف'), hintText: tr('أي عدد')),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: features.contains(feature) ? feature : '',
                isExpanded: true,
                decoration: InputDecoration(labelText: tr('المرافق')),
                items: [
                  const DropdownMenuItem(value: '', child: Text('كل المرافق')),
                  for (final name in features) DropdownMenuItem(value: name, child: Text(name, overflow: TextOverflow.ellipsis)),
                ],
                onChanged: (value) => setSheet(() => feature = value ?? ''),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: rating,
                decoration: InputDecoration(labelText: tr('التقييم')),
                items: const [
                  DropdownMenuItem(value: '', child: Text('كل التقييمات')),
                  DropdownMenuItem(value: '4', child: Text('4 نجوم فأكثر')),
                  DropdownMenuItem(value: '3', child: Text('3 نجوم فأكثر')),
                ],
                onChanged: (value) => setSheet(() => rating = value ?? ''),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: instant,
                decoration: InputDecoration(labelText: tr('طريقة التأكيد')),
                items: const [
                  DropdownMenuItem(value: '', child: Text('كل القاعات')),
                  DropdownMenuItem(value: '1', child: Text('تأكيد فوري فقط')),
                ],
                onChanged: (value) => setSheet(() => instant = value ?? ''),
              ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                onPressed: () async {
                  final now = DateTime.now();
                  final picked = await showDateRangePicker(
                    context: context,
                    firstDate: now.add(const Duration(days: 1)),
                    lastDate: now.add(const Duration(days: 730)),
                    initialDateRange: dates,
                    helpText: tr('تاريخ الحجز'),
                  );
                  if (picked != null) setSheet(() => dates = picked);
                },
                icon: const Icon(Icons.date_range),
                label: Text(dates == null ? 'تاريخ الحجز: أي تاريخ' : 'من ${isoDate(dates!.start)} إلى ${isoDate(dates!.end)}'),
              ),
              if (dates != null) TextButton(onPressed: () => setSheet(() => dates = null), child: const Text('إلغاء التاريخ')),
              const Text('تظهر القاعات المتاحة في يوم واحد على الأقل ضمن الفترة التي تحددها.', style: TextStyle(color: muted, fontSize: 12)),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: sort,
                decoration: InputDecoration(labelText: tr('الترتيب')),
                items: [
                  for (final (value, label) in _sorts) DropdownMenuItem(value: value, child: Text(label)),
                ],
                onChanged: (value) => setSheet(() => sort = value ?? ''),
              ),
              const SizedBox(height: 16),
              FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('ابحث الآن')),
              TextButton(
                onPressed: () {
                  governorate = city = type = sort = feature = rating = instant = '';
                  dates = null;
                  minPrice.clear();
                  maxPrice.clear();
                  guests.clear();
                  Navigator.pop(context, true);
                },
                child: const Text('مسح الخيارات'),
              ),
            ]),
          ),
        ),
      ),
    );
    final guestCount = guests.text.trim();
    final priceFrom = minPrice.text.trim(), priceTo = maxPrice.text.trim();
    minPrice.dispose();
    maxPrice.dispose();
    guests.dispose();
    if (apply != true || !mounted) return;
    var unavailable = <String>{};
    if (dates != null) {
      try {
        final result = await state.api.get('/api/availability?from=${isoDate(dates!.start)}&to=${isoDate(dates!.end)}');
        unavailable = (result['unavailableVenueIds'] as List? ?? const []).map((id) => '$id').toSet();
      } catch (failure) {
        state.onMessage?.call('$failure', error: true);
        return;
      }
    }
    if (!mounted) return;
    setState(() {
      _governorate = governorate;
      _city = city;
      _type = type;
      _sort = sort;
      _feature = feature;
      _minRating = rating;
      _instant = instant;
      _guests = guestCount;
      _minPrice = priceFrom;
      _maxPrice = priceTo;
      _dates = dates;
      _unavailable = unavailable;
    });
  }

  // Home groups slide sideways on their own; sorted results stay a list to read down.
  Widget _section(String title, String detail, List<Map<String, dynamic>> venues, Set<String> favorites, {bool strip = true}) => FadeSlideIn(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SectionHeader(
            title: title,
            detail: detail,
            onMore: strip && venues.length > 1
                ? () => Navigator.push(context, MaterialPageRoute(builder: (_) => VenueGroupPage(state: state, title: title, venues: venues)))
                : null,
          ),
          if (strip)
            VenueCarousel(state: state, venues: venues)
          else
            for (final venue in venues)
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: VenueCard(state: state, venue: venue, favorite: favorites.contains(venue['id'])),
              ),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    final favorites = state.favorites.toSet();
    final all = state.activeVenues;
    final query = _query.trim().toLowerCase();
    final minPrice = double.tryParse(_minPrice);
    final maxPrice = double.tryParse(_maxPrice);
    final venues = all.where((venue) {
      if (_governorate.isNotEmpty && venue['governorate'] != _governorate) return false;
      if (_city.isNotEmpty && venue['city'] != _city) return false;
      if (_type.isNotEmpty && venue['type'] != _type) return false;
      if (minPrice != null && numberOf(venue['price']) < minPrice) return false;
      if (maxPrice != null && numberOf(venue['price']) > maxPrice) return false;
      final guests = int.tryParse(_guests);
      if (guests != null && numberOf(venue['capacity']) < guests) return false;
      if (_feature.isNotEmpty && !(venue['features'] as List? ?? const []).contains(_feature)) return false;
      final rating = double.tryParse(_minRating);
      if (rating != null && (numberOf(venue['reviews']) <= 0 || numberOf(venue['rating']) < rating)) return false;
      if (_instant.isNotEmpty && venue['instant_booking'] != true) return false;
      if (_unavailable.contains(text(venue['id']))) return false;
      if (query.isEmpty) return true;
      return '${venue['name']} ${venue['city']} ${venue['governorate']} ${venue['type']}'.toLowerCase().contains(query);
    }).toList();
    final visible = {for (final venue in venues) venue['id']};
    final ads = state.ads.where((ad) => visible.contains(ad['venue_id']) && (ad['placement'] == 'search_top' || ad['placement'] == 'search_inline')).toList();
    final advertised = {for (final ad in ads) ad['venue_id']};
    final organic = venues.where((venue) => !advertised.contains(venue['id'])).toList();
    // Venue groups by key ('results' when sorted); the admin's layout places them below.
    final groups = <String, Widget>{};
    final searching = _activeFilters > 0 || _query.trim().isNotEmpty;
    bool shown(String key) => homeSection(state, key)['visible'] != false;
    if (_sort.isNotEmpty) {
      organic.sort((a, b) => switch (_sort) {
            'asc' => numberOf(a['price']).compareTo(numberOf(b['price'])),
            'desc' => numberOf(b['price']).compareTo(numberOf(a['price'])),
            // Rated venues first, then the highest rating, then the most reviews.
            'rating' => _descending(a, b, ['rated', 'rating', 'reviews']),
            _ => _descending(a, b, ['bookings_count', 'rating']),
          });
      if (organic.isNotEmpty) {
        groups['results'] = _section(
            'نتائج القاعات',
            switch (_sort) {
              'asc' => 'النتائج مرتبة من الأقل سعرًا إلى الأعلى.',
              'desc' => 'النتائج مرتبة من الأعلى سعرًا إلى الأقل.',
              'rating' => 'النتائج مرتبة من الأعلى تقييمًا.',
              _ => 'النتائج مرتبة من الأكثر حجزًا على أنس.',
            },
            organic,
            favorites,
            strip: false);
      }
    } else {
      final used = <dynamic>{};
      List<Map<String, dynamic>> take(bool Function(Map<String, dynamic>) matches) {
        final picked = organic.where((venue) => !used.contains(venue['id']) && matches(venue)).toList();
        used.addAll(picked.map((venue) => venue['id']));
        return picked;
      }

      final today = isoDate(DateTime.now());
      final luxury = RegExp('قصر|فاخر|فخم|luxury|palace', caseSensitive: false);
      // A hidden group takes no venues, so they show in the next one; while searching, "newest" always shows.
      final picked = [
        ('featured', shown('featured') ? take((venue) => venue['is_featured'] == true || venue['is_featured'] == 1) : <Map<String, dynamic>>[]),
        (
          'luxury',
          shown('luxury')
              ? take((venue) => luxury.hasMatch([venue['name'], venue['type'], ...(venue['features'] as List? ?? const [])].join(' ')))
              : <Map<String, dynamic>>[]
        ),
        (
          'offers',
          shown('offers')
              ? take((venue) {
                  final expires = text(venue['offer_expires_at']);
                  return text(venue['offer_title']).isNotEmpty && (expires.isEmpty || expires.compareTo(today) >= 0);
                })
              : <Map<String, dynamic>>[]
        ),
        (
          'newest',
          shown('newest') || searching
              ? (organic.where((venue) => !used.contains(venue['id'])).toList()..sort((a, b) => text(b['created_at']).compareTo(text(a['created_at']))))
              : <Map<String, dynamic>>[]
        ),
      ];
      for (final (key, items) in picked) {
        final section = homeSection(state, key);
        if (items.isNotEmpty) groups[key] = _section(homeText(section, 'title'), homeText(section, 'description'), items, favorites);
      }
    }
    const venueKeys = ['featured', 'luxury', 'offers', 'newest'];
    final firstVenueKey = homeLayoutSections(state).map((section) => section['key']).firstWhere(venueKeys.contains, orElse: () => 'featured');
    final banner = state.data['homeLayout'] is Map && (state.data['homeLayout'] as Map)['banner'] is Map
        ? Map<String, dynamic>.from((state.data['homeLayout'] as Map)['banner'] as Map)
        : <String, dynamic>{};
    final bannerEyebrow = banner.containsKey('eyebrow') ? homeText(banner, 'eyebrow') : 'منصة الحجز في عُمان';
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              gradient: const LinearGradient(colors: [Color(0xFF70243E), brandDeep], begin: Alignment.topRight, end: Alignment.bottomLeft),
              borderRadius: BorderRadius.circular(20),
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (bannerEyebrow.isNotEmpty) Text(bannerEyebrow, style: const TextStyle(color: Color(0xFFE1C186), fontSize: 12, fontWeight: FontWeight.w700)),
              const SizedBox(height: 6),
              Text(homeText(banner, 'title').isEmpty ? 'لمناسبتك الحلوة… لقينا لك المكان.' : homeText(banner, 'title'),
                  style: const TextStyle(color: Colors.white, fontSize: 21, fontWeight: FontWeight.w800, height: 1.4)),
              const SizedBox(height: 4),
              Text(homeText(banner, 'subtitle').isEmpty ? 'ابحث عن القاعة المناسبة حسب الموقع والنوع والسعر.' : homeText(banner, 'subtitle'),
                  style: const TextStyle(color: Colors.white70)),
              const SizedBox(height: 14),
              TextField(
                decoration: InputDecoration(prefixIcon: Icon(Icons.search), hintText: tr('ابحث باسم القاعة أو المدينة')),
                onChanged: (value) => setState(() => _query = value),
              ),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: gold, foregroundColor: brandDeep),
                    onPressed: _openFilters,
                    icon: Badge(isLabelVisible: _activeFilters > 0, label: Text('$_activeFilters'), child: const Icon(Icons.tune)),
                    label: const Text('خيارات البحث'),
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton.icon(
                  key: const ValueKey('venues-map'),
                  style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white70)),
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => VenuesMapPage(
                        venues: venues,
                        openVenue: (context, venue) =>
                            Navigator.push(context, MaterialPageRoute(builder: (_) => VenueDetailPage(state: state, venueId: text(venue['id'])))),
                      ),
                    ),
                  ),
                  icon: const Icon(Icons.map_outlined),
                  label: const Text('الخريطة'),
                ),
              ]),
            ]),
          ),
          if (state.compareIds.isNotEmpty) ...[
            const SizedBox(height: 12),
            Card(
              color: goldSoft,
              child: ListTile(
                leading: const Icon(Icons.compare_arrows_rounded, color: brand),
                title: const Text('مقارنة القاعات', style: TextStyle(fontWeight: FontWeight.w800)),
                subtitle: Text('${state.compareIds.length} من 3 مختارة · اختر قاعتين على الأقل'),
                trailing: TextButton(onPressed: state.clearCompare, child: const Text('مسح')),
              ),
            ),
          ],
          // Sections in the admin's order. Sorted results and "nothing found" take the place of the first venue group.
          for (final section in homeLayoutSections(state))
            if (venueKeys.contains(section['key'])) ...[
              if (venues.isEmpty && section['key'] == firstVenueKey)
                const EmptyState('لم نعثر على قاعات بهذه المواصفات', detail: 'عدّل خيارات السعر أو الموقع.', icon: Icons.search_off),
              if (section['key'] == firstVenueKey && groups['results'] != null) groups['results']!,
              if (groups[section['key']] != null) groups[section['key']]!,
            ] else if (section['visible'] != false) ...[
              if (section['key'] == 'ads') ...[
                AdCards(state: state, ads: ads, title: homeText(section, 'title')),
                const SizedBox(height: 8),
              ] else if (const ['why', 'latest', 'blog', 'faq'].contains(section['key']))
                HomeContentSection(state: state, section: section),
            ],
          const SizedBox(height: 12),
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
    final compared = state.compareIds.contains(text(venue['id']));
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
                      if (venue['instant_booking'] == true) ...[
                        const SizedBox(height: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(color: const Color(0xFFE8F6EE), borderRadius: BorderRadius.circular(999)),
                          child: const Row(mainAxisSize: MainAxisSize.min, children: [
                            Icon(Icons.bolt_rounded, size: 16, color: Color(0xFF17623A)),
                            SizedBox(width: 2),
                            Text('تأكيد فوري', style: TextStyle(color: Color(0xFF17623A), fontSize: 12, fontWeight: FontWeight.w700)),
                          ]),
                        ),
                      ],
                      VenueBadges(venue: venue),
                    ]),
                  ),
                  if (numberOf(venue['rating']) > 0)
                    Row(children: [
                      const Icon(Icons.star_rounded, color: gold, size: 18),
                      Text(numberOf(venue['rating']).toStringAsFixed(1)),
                    ]),
                  IconButton(
                    tooltip: compared ? 'إزالة من المقارنة' : 'إضافة إلى المقارنة',
                    icon: Icon(Icons.compare_arrows_rounded, color: compared ? gold : muted),
                    onPressed: () => state.toggleCompare(text(venue['id'])),
                  ),
                  IconButton(
                    tooltip: favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة',
                    icon: Icon(favorite ? Icons.favorite : Icons.favorite_border, color: brand),
                    onPressed: () async {
                      if (!await requireAccount(context, state)) return;
                      await state.act(
                        () => state.api.post('/api/venues/${Uri.encodeComponent(text(venue['id']))}/favorite', {'favorite': !favorite}),
                      );
                    },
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
  List<String> _services = const [];
  final _promo = TextEditingController();
  PromoResult? _applied;
  String _appliedKey = '';
  String _promoStatus = '';

  Map<String, dynamic> get venue => widget.venue;

  /// The chosen package's price on the chosen date, after the owner's day and season rules.
  DatedPrice get _dated => priceForDate(_packages[_package]['price'], venue['pricing_rules'], _date == null ? '' : isoDate(_date!));
  String get _priceKey => '$_package|${_date == null ? '' : isoDate(_date!)}|${_dated.price}';
  double get _discount => _applied != null && _appliedKey == _priceKey ? _applied!.discount : 0;

  Future<void> _applyPromo() async {
    final code = _promo.text.trim();
    if (code.isEmpty) {
      return setState(() {
        _applied = null;
        _promoStatus = '';
      });
    }
    if (_date == null) return setState(() => _promoStatus = 'اختر التاريخ أولًا ثم طبّق الكود.');
    final key = _priceKey;
    setState(() => _promoStatus = 'جارٍ التحقق من الكود…');
    try {
      final result = await checkPromo(widget.state, text(venue['id']), _dated.price, isoDate(_date!), code);
      if (!mounted || key != _priceKey) return;
      setState(() {
        _applied = result;
        _appliedKey = key;
        _promoStatus = '${tr('طُبّق الكود')}${result.label.isEmpty ? '' : ' «${result.label}»'}: ${tr('خصم')} ${money(result.discount)}';
      });
    } on ApiError catch (failure) {
      if (mounted) {
        setState(() {
          _applied = null;
          _promoStatus = failure.message;
        });
      }
    }
  }
  Map<String, dynamic>? get _market => listOf(widget.state.data['markets']).where((market) => market['code'] == venue['market_code']).firstOrNull;

  @override
  void initState() {
    super.initState();
    final packages = listOf(venue['packages']);
    _packages = packages.isNotEmpty
        ? packages
        : [
            {
              'name': 'الباقة الأساسية',
              'price': venue['price'],
              'includes': ['استخدام القاعة']
            }
          ];
    final capacity = numberOf(venue['capacity']).toInt();
    _guests = TextEditingController(text: '${capacity < 150 ? capacity : 150}');
  }

  @override
  void dispose() {
    _guests.dispose();
    _note.dispose();
    _promo.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _date ?? now.add(const Duration(days: 1)),
      firstDate: now.add(const Duration(days: 1)),
      lastDate: now.add(const Duration(days: 730)),
      helpText: tr('اختر تاريخ المناسبة'),
    );
    if (picked == null) return;
    setState(() {
      _date = picked;
      _availability = 'جارٍ التحقق من التوفر…';
      _available = false;
    });
    try {
      final result = await widget.state.api.get('/api/venues/${Uri.encodeComponent(text(venue['id']))}/availability?date=${isoDate(picked)}');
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
        if (_services.isNotEmpty) 'services': _services,
        'price': _dated.price,
        if (_discount > 0) 'promo_code': _applied!.code,
      });
      await widget.state.reload();
      if (!mounted) return;
      final booking = result['booking'] as Map? ?? {};
      widget.state.onMessage?.call(
          '${tr(booking['status'] == 'awaiting_payment' ? 'قُبل الطلب تلقائيًا ويمكنك إتمام الدفع من حجوزاتي.' : 'أُرسل طلبك. انتظر موافقة صاحب القاعة قبل الدفع.')}'
          '${_services.isEmpty ? '' : ' ${tr('تُرسل الخدمات المختارة لمقدميها بعد موافقة القاعة.')}'}');
      Navigator.of(context).popUntil((route) => route.isFirst);
    } catch (failure) {
      if (mounted) showMessage(context, '$failure', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final base = numberOf(_packages[_package]['price']);
    final dated = _dated;
    final price = dated.price;
    final discount = _discount;
    final rental = double.parse((price - discount).toStringAsFixed(2));
    final taxRate = numberOf(_market?['tax']);
    final tax = double.parse((rental * taxRate / 100).toStringAsFixed(2));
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
            isExpanded: true,
            initialValue: _package,
            decoration: InputDecoration(labelText: tr('الباقة')),
            items: [
              for (final (index, item) in _packages.indexed) DropdownMenuItem(value: index, child: Text('${item['name']} · ${money(item['price'], currency)}')),
            ],
            onChanged: (value) => setState(() => _package = value ?? 0),
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _pickDate,
            icon: const Icon(Icons.event),
            label: Text(_date == null ? 'اختر التاريخ' : dualDateLabel(isoDate(_date!))),
          ),
          if (_availability.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(_availability, style: TextStyle(color: _available ? good : muted)),
            ),
          if (_date != null && !_available && _availability.contains('غير متاحة'))
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                onPressed: () => joinWaitlist(context, widget.state, text(venue['id']), isoDate(_date!)),
                icon: const Icon(Icons.notifications_active_outlined),
                label: const Text('أبلغني إذا توفر هذا اليوم'),
              ),
            ),
          if (_date != null && _available) ...[
            const SizedBox(height: 12),
            EventServicesPicker(state: widget.state, date: isoDate(_date!), onChanged: (ids) => setState(() => _services = ids)),
          ],
          const SizedBox(height: 12),
          TextField(
            controller: _guests,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(labelText: tr('عدد الضيوف (حتى ${venue['capacity']})')),
          ),
          const SizedBox(height: 12),
          InfoRow('الدخول والخروج', '${venue['booking_start']} – ${venue['booking_end']}'),
          const SizedBox(height: 12),
          TextField(controller: _note, maxLength: 1000, maxLines: 3, decoration: InputDecoration(labelText: tr('ملاحظات (اختياري)'))),
          if (!widget.state.isGuest) ...[
            Row(children: [
              Expanded(
                child: TextField(
                  controller: _promo,
                  textCapitalization: TextCapitalization.characters,
                  textDirection: TextDirection.ltr,
                  decoration: InputDecoration(labelText: tr('كود الخصم (اختياري)')),
                  onSubmitted: (_) => _applyPromo(),
                ),
              ),
              const SizedBox(width: 8),
              OutlinedButton(onPressed: _applyPromo, child: const Text('تطبيق')),
            ]),
            if (_promoStatus.isNotEmpty)
              Text(_applied != null && discount == 0 ? 'تغير التاريخ أو الباقة؛ اضغط «تطبيق» مرة أخرى.' : _promoStatus,
                  style: TextStyle(color: discount > 0 ? good : muted, fontSize: 12)),
            const SizedBox(height: 8),
          ],
          if (hasPricingRules(venue['pricing_rules']) && _date == null)
            const Text('يختلف سعر هذه القاعة حسب اليوم أو الموسم؛ يظهر السعر بعد اختيار التاريخ.', style: TextStyle(color: muted, fontSize: 12)),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(children: [
                if (dated.percent != 0) ...[
                  InfoRow('سعر الباقة', money(base, currency)),
                  InfoRow('${tr(dated.label)} (${dated.percent > 0 ? '+' : ''}${dated.percent}%)', '${dated.percent > 0 ? '+' : '−'}${money((price - base).abs(), currency)}'),
                ] else
                  InfoRow('الباقة', money(price, currency)),
                if (discount > 0) InfoRow('${tr('خصم الكود')} ${_applied!.code}', '−${money(discount, currency)}'),
                InfoRow('الضريبة (${taxRate.toStringAsFixed(0)}%)', money(tax, currency)),
                const Divider(),
                InfoRow('الإجمالي التقديري', money(rental + tax, currency), strong: true),
                if (deposit > 0) ...[
                  InfoRow('التأمين (نقدًا لصاحب القاعة)', money(deposit, currency)),
                  const Text(cashDepositNote, style: TextStyle(color: muted, fontSize: 12)),
                ],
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
  const ServicesTab({super.key, required this.state, this.venueBooking});

  final AppState state;

  /// The venue booking to link a service to, when opened from «مناسبتي».
  final Map<String, dynamic>? venueBooking;

  @override
  State<ServicesTab> createState() => _ServicesTabState();
}

class _ServicesTabState extends State<ServicesTab> {
  final ServiceFilters _filters = ServiceFilters();

  AppState get state => widget.state;

  /// Keeps only providers free on at least one day of the range, as the website's date filter does.
  Future<DateTimeRange?> _pickDates(DateTimeRange? current) async {
    final now = DateTime.now();
    return showDateRangePicker(
      context: context,
      firstDate: now,
      lastDate: now.add(const Duration(days: 730)),
      initialDateRange: current,
    );
  }

  Future<void> _applyDates(DateTimeRange? dates) async {
    if (dates == null) {
      setState(() {
        _filters.dates = null;
        _filters.busyProviders = {};
      });
      return;
    }
    try {
      final result = await state.api.get('/api/service-availability?from=${isoDate(dates.start)}&to=${isoDate(dates.end)}');
      if (!mounted) return;
      setState(() {
        _filters.dates = dates;
        _filters.busyProviders = (result['unavailableProviderIds'] as List? ?? const []).map((id) => '$id').toSet();
      });
    } on ApiError catch (failure) {
      state.onMessage?.call(failure.message, error: true);
    }
  }

  Future<void> _openFilters() async {
    final governorates = omanGovernorates(state);
    var governorate = _filters.governorate, sort = _filters.sort;
    var dates = _filters.dates;
    final minPrice = TextEditingController(text: _filters.minPrice), maxPrice = TextEditingController(text: _filters.maxPrice);
    final apply = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => StatefulBuilder(
        builder: (context, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
          child: SingleChildScrollView(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Text('خيارات البحث', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              const SizedBox(height: 14),
              DropdownButtonFormField<String>(
                key: const ValueKey('service-governorate'),
                isExpanded: true,
                initialValue: governorates.contains(governorate) ? governorate : '',
                decoration: InputDecoration(labelText: tr('المحافظة')),
                items: [
                  const DropdownMenuItem(value: '', child: Text('كل المحافظات')),
                  for (final name in governorates) DropdownMenuItem(value: name, child: Text(name)),
                ],
                onChanged: (value) => setSheet(() => governorate = value ?? ''),
              ),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(
                  child: TextField(
                    key: const ValueKey('service-min-price'),
                    controller: minPrice,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(labelText: tr('السعر من'), hintText: tr('أي سعر')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    key: const ValueKey('service-max-price'),
                    controller: maxPrice,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(labelText: tr('السعر إلى'), hintText: tr('أي سعر')),
                  ),
                ),
              ]),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                key: const ValueKey('service-sort'),
                isExpanded: true,
                initialValue: sort,
                decoration: InputDecoration(labelText: tr('الترتيب')),
                items: [for (final entry in serviceSorts.entries) DropdownMenuItem(value: entry.key, child: Text(entry.value))],
                onChanged: (value) => setSheet(() => sort = value ?? ''),
              ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                key: const ValueKey('service-dates'),
                onPressed: () async {
                  final picked = await _pickDates(dates);
                  if (picked != null) setSheet(() => dates = picked);
                },
                icon: const Icon(Icons.date_range_outlined, size: 18),
                label: Text(dates == null ? tr('المتاح في تاريخ معيّن') : '${isoDate(dates!.start)} – ${isoDate(dates!.end)}'),
              ),
              if (dates != null) TextButton(onPressed: () => setSheet(() => dates = null), child: const Text('إزالة التاريخ')),
              const SizedBox(height: 14),
              Row(children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => setSheet(() {
                      governorate = '';
                      sort = '';
                      dates = null;
                      minPrice.clear();
                      maxPrice.clear();
                    }),
                    child: const Text('مسح الفلاتر'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton(
                    key: const ValueKey('service-filters-apply'),
                    onPressed: () => Navigator.pop(context, true),
                    child: const Text('عرض النتائج'),
                  ),
                ),
              ]),
            ]),
          ),
        ),
      ),
    );
    if (apply != true || !mounted) return;
    final min = minPrice.text.trim(), max = maxPrice.text.trim();
    final low = double.tryParse(min), high = double.tryParse(max);
    if ((min.isNotEmpty && (low == null || low < 0)) || (max.isNotEmpty && (high == null || high < 0)) || (low != null && high != null && low > high)) {
      state.onMessage?.call('أدخل نطاق سعر صالحًا.', error: true);
      return;
    }
    setState(() {
      _filters.governorate = governorate;
      _filters.sort = sort;
      _filters.minPrice = min;
      _filters.maxPrice = max;
    });
    if (dates != _filters.dates) await _applyDates(dates);
  }

  @override
  Widget build(BuildContext context) {
    final venueBooking = widget.venueBooking;
    final services = _filters.apply(state);
    final categories = providerCategories.keys.where((key) => _filters.category.isEmpty || _filters.category == key).toList();
    final filtered = _filters.active > 0 || _filters.query.isNotEmpty;
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(children: [
            Expanded(
              child: TextField(
                key: const ValueKey('service-query'),
                decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: tr('اسم مقدم الخدمة أو الخدمة')),
                onChanged: (value) => setState(() => _filters.query = value),
              ),
            ),
            const SizedBox(width: 8),
            Badge(
              isLabelVisible: _filters.active > 0,
              label: Text('${_filters.active}'),
              child: IconButton.filledTonal(
                key: const ValueKey('service-filters'),
                tooltip: tr('خيارات البحث'),
                onPressed: _openFilters,
                icon: const Icon(Icons.tune_rounded),
              ),
            ),
          ]),
          const SizedBox(height: 10),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(children: [
              ChoiceChip(label: const Text('كل الخدمات'), selected: _filters.category.isEmpty, onSelected: (_) => setState(() => _filters.category = '')),
              for (final entry in providerCategories.entries)
                Padding(
                  padding: const EdgeInsetsDirectional.only(start: 8),
                  child: ChoiceChip(
                    label: Text(entry.value),
                    selected: _filters.category == entry.key,
                    onSelected: (_) => setState(() => _filters.category = entry.key),
                  ),
                ),
            ]),
          ),
          if (venueBooking != null)
            Card(
              color: goldSoft,
              margin: const EdgeInsets.only(top: 8),
              child: ListTile(
                leading: const Icon(Icons.link_rounded, color: brand),
                title: Text('${tr('تُربط الخدمة بحجز')} ${text(venueBooking['venue'])}'),
                subtitle: Text(text(venueBooking['date']), textDirection: TextDirection.ltr, textAlign: TextAlign.right),
              ),
            ),
          const SizedBox(height: 8),
          ServiceAdCards(state: state, venueBookingId: text(venueBooking?['id'])),
          if (state.services.isEmpty) const EmptyState('لا توجد خدمات متاحة الآن', icon: Icons.room_service_outlined),
          if (state.services.isNotEmpty)
            for (final category in categories) ...[
              Builder(builder: (context) {
                final options = services.where((service) => service['category'] == category).toList();
                final providers = <String>[];
                for (final service in options) {
                  final id = text(service['provider_id']);
                  if (!providers.contains(id)) providers.add(id);
                }
                // Providers with a featured (subscribed) service in this section come first.
                bool featured(String id) => options.any((service) => text(service['provider_id']) == id && service['promoted'] == true);
                final ordered = [...providers.where(featured), ...providers.where((id) => !featured(id))];
                providers
                  ..clear()
                  ..addAll(ordered);
                // With every section on screen each one slides sideways; one chosen section is a list to read down.
                final strip = _filters.category.isEmpty && providers.isNotEmpty;
                List<Map<String, dynamic>> optionsOf(String id) => options.where((service) => text(service['provider_id']) == id).toList();
                if (strip) {
                  return FadeSlideIn(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      SectionHeader(
                        title: categoryLabel(category),
                        detail: '${providers.length} ${tr('مقدم خدمة')}',
                        onMore: providers.length < 2
                            ? null
                            : () => Navigator.push(
                                  context,
                                  MaterialPageRoute(
                                    builder: (_) => ServiceGroupPage(
                                      state: state,
                                      title: categoryLabel(category),
                                      category: category,
                                      providers: providers,
                                      options: options,
                                      venueBookingId: text(venueBooking?['id']),
                                    ),
                                  ),
                                ),
                      ),
                      AutoCarousel(
                        count: providers.length,
                        height: 250,
                        interval: const Duration(milliseconds: 4600),
                        itemBuilder: (context, index) => ProviderSlide(
                          state: state,
                          providerId: providers[index],
                          category: category,
                          options: optionsOf(providers[index]),
                          venueBookingId: text(venueBooking?['id']),
                        ),
                      ),
                    ]),
                  );
                }
                return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  SectionHeader(
                    title: categoryLabel(category),
                    detail: providers.isEmpty ? '' : '${providers.length} ${tr('مقدم خدمة')}',
                  ),
                  if (providers.isEmpty)
                    Text(
                      _filters.dates != null
                          ? tr('لا يوجد مقدمو خدمة متاحون ضمن الفترة المحددة.')
                          : filtered
                              ? tr('لا توجد نتائج بهذه المواصفات.')
                              : tr('لا توجد عروض متاحة حاليًا لهذا النوع.'),
                      style: const TextStyle(color: muted),
                    ),
                  for (final id in providers)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: ServiceProviderCard(
                        state: state,
                        providerId: id,
                        category: category,
                        options: options.where((service) => text(service['provider_id']) == id).toList(),
                        venueBookingId: text(venueBooking?['id']),
                      ),
                    ),
                ]);
              }),
            ],
        ],
      ),
    );
  }
}

class BookServicePage extends StatefulWidget {
  const BookServicePage({super.key, required this.state, required this.service, this.venueBookingId = ''});

  final AppState state;
  final Map<String, dynamic> service;
  final String venueBookingId;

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

  @override
  void initState() {
    super.initState();
    final booking = _linkable.where((item) => item['id'] == widget.venueBookingId).firstOrNull;
    final date = booking == null ? null : DateTime.tryParse(text(booking['date']));
    if (booking != null && date != null) {
      _venueBooking = text(booking['id']);
      WidgetsBinding.instance.addPostFrameCallback((_) => _check(date));
    }
  }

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
      final result = await widget.state.api.get('/api/services/${Uri.encodeComponent(text(service['id']))}/availability?date=${isoDate(date)}');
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
      widget.state.onMessage
          ?.call(result['status'] == 'awaiting_payment' ? 'قُبل الطلب تلقائيًا ويمكنك إتمام الدفع.' : 'أُرسل الطلب بانتظار موافقة مقدم الخدمة.');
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
                InfoRow(
                    'الإلغاء',
                    service['cancellation_allowed'] == false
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
            decoration: InputDecoration(labelText: tr('ربطها بحجز قاعة (اختياري)')),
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
              InfoRow('الإجمالي', money(booking['total'], currency), strong: true),
              if (numberOf(booking['cash_deposit']) > 0) ...[
                InfoRow('التأمين (نقدًا لصاحب القاعة)', money(booking['cash_deposit'], currency)),
                const Text(cashDepositNote, style: TextStyle(color: muted, fontSize: 12)),
              ],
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
