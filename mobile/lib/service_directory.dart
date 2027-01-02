import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'app_state.dart';
import 'engage.dart';
import 'customer_screens.dart';
import 'format.dart';
import 'review_aspects.dart';
import 'venue_detail.dart' show PhotoGallery;
import 'widgets.dart';

/// What customers know about a provider: the profile and ratings from the server, the name from the services.
class ServiceProvider {
  ServiceProvider({
    required this.id,
    required this.name,
    required this.bio,
    required this.governorates,
    required this.rating,
    required this.reviews,
    required this.bookings,
    required this.images,
    required this.services,
  });

  final String id;
  final String name;
  final String bio;
  final List<String> governorates;
  final double rating;
  final int reviews;
  final int bookings;
  final List<String> images;
  final List<Map<String, dynamic>> services;

  String get coverage => governorates.isEmpty ? tr('كل محافظات عُمان') : governorates.join('، ');

  bool serves(String governorate) => governorate.isEmpty || governorates.isEmpty || governorates.contains(governorate);

  static ServiceProvider of(AppState state, String id) {
    final listed = listOf(state.data['serviceProviders']).where((item) => text(item['id']) == id).firstOrNull;
    final services = state.services.where((service) => text(service['provider_id']) == id).toList();
    final ratings = services.map((service) => numberOf(service['rating'])).where((value) => value > 0);
    return ServiceProvider(
      id: id,
      name: text(listed?['name']).isNotEmpty ? text(listed?['name']) : text(services.firstOrNull?['provider_name']),
      bio: text(listed?['bio']),
      governorates: (listed?['governorates'] as List? ?? const []).map((item) => '$item').toList(),
      rating: listed != null ? numberOf(listed['rating']) : (ratings.isEmpty ? 0 : ratings.reduce((a, b) => a > b ? a : b)),
      reviews: numberOf(listed?['reviews']).toInt(),
      bookings: numberOf(listed?['bookings_count']).toInt(),
      images: {
        for (final item in listOf(state.data['providerPortfolio']).where((item) => text(item['provider_id']) == id)) text(item['path']),
      }.where((path) => path.isNotEmpty).toList(),
      services: services,
    );
  }
}

/// The filters on the services page, the same kind the venue search offers.
class ServiceFilters {
  String query = '';
  String category = '';
  String governorate = '';
  String minPrice = '';
  String maxPrice = '';
  String sort = '';
  DateTimeRange? dates;
  Set<String> busyProviders = {};

  int get active => [governorate, minPrice, maxPrice, sort].where((value) => value.isNotEmpty).length + (dates == null ? 0 : 1);

  /// The options that match, in the order the customer chose; providers keep the order of their first option.
  List<Map<String, dynamic>> apply(AppState state) {
    final providers = <String, ServiceProvider>{};
    ServiceProvider provider(Map<String, dynamic> service) =>
        providers.putIfAbsent(text(service['provider_id']), () => ServiceProvider.of(state, text(service['provider_id'])));
    final min = double.tryParse(minPrice), max = double.tryParse(maxPrice);
    final words = query.trim().toLowerCase();
    final list = state.services.where((service) {
      final who = provider(service);
      final price = numberOf(service['price']);
      return (category.isEmpty || service['category'] == category) &&
          who.serves(governorate) &&
          !busyProviders.contains(who.id) &&
          (min == null || price >= min) &&
          (max == null || price <= max) &&
          (words.isEmpty || '${who.name} ${service['name']} ${service['description'] ?? ''}'.toLowerCase().contains(words));
    }).toList();
    int compare(Map<String, dynamic> a, Map<String, dynamic> b) {
      final pa = provider(a), pb = provider(b);
      switch (sort) {
        case 'asc':
          return numberOf(a['price']).compareTo(numberOf(b['price']));
        case 'desc':
          return numberOf(b['price']).compareTo(numberOf(a['price']));
        case 'rating':
          return pb.rating.compareTo(pa.rating) != 0 ? pb.rating.compareTo(pa.rating) : pb.reviews.compareTo(pa.reviews);
        case 'popular':
          return pb.bookings.compareTo(pa.bookings);
      }
      return 0;
    }

    if (sort.isNotEmpty) list.sort(compare);
    return list;
  }
}

const serviceSorts = {
  '': 'الترتيب الافتراضي',
  'asc': 'الأقل سعرًا أولًا',
  'desc': 'الأعلى سعرًا أولًا',
  'rating': 'الأعلى تقييمًا',
  'popular': 'الأكثر حجزًا',
};

List<String> omanGovernorates(AppState state) {
  final oman = listOf(state.data['markets']).where((market) => market['code'] == 'OM').firstOrNull;
  final raw = oman?['governorates'];
  return raw is Map ? raw.keys.map((key) => '$key').toList() : const [];
}

/// A provider in one service section, laid out like a venue card.
class ServiceProviderCard extends StatelessWidget {
  const ServiceProviderCard(
      {super.key, required this.state, required this.providerId, required this.category, required this.options, this.venueBookingId = ''});

  final AppState state;
  final String providerId;
  final String category;
  final List<Map<String, dynamic>> options;
  final String venueBookingId;

  @override
  Widget build(BuildContext context) {
    final provider = ServiceProvider.of(state, providerId);
    final from = options.map((service) => numberOf(service['price'])).reduce((a, b) => a < b ? a : b);
    // A picture of one of this section's services first, so a provider in several sections shows the right work in each.
    final optionIds = {for (final service in options) text(service['id'])};
    final sectionPicture = listOf(state.data['providerPortfolio'])
        .where((item) => text(item['provider_id']) == providerId && optionIds.contains(text(item['service_id'])))
        .map((item) => text(item['path']))
        .firstOrNull;
    return Card(
      key: ValueKey('service-provider-$providerId-$category'),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => Navigator.push(
          context,
          MaterialPageRoute(builder: (_) => ServiceProviderPage(state: state, providerId: providerId, category: category, venueBookingId: venueBookingId)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Stack(children: [
            NetImage(state.api, sectionPicture ?? provider.images.firstOrNull),
            // A provider with a running subscription for one of these services is featured.
            if (options.any((service) => service['promoted'] == true))
              PositionedDirectional(
                top: 10,
                start: 10,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(999)),
                  child: const Text('مميز', style: TextStyle(color: gold, fontWeight: FontWeight.w700, fontSize: 12)),
                ),
              ),
          ]),
          Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text(provider.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
                const Icon(Icons.star_rounded, color: gold, size: 18),
                Text('${provider.rating.toStringAsFixed(1)} (${provider.reviews})'),
              ]),
              const SizedBox(height: 4),
              Row(children: [
                const Icon(Icons.place_outlined, size: 16, color: muted),
                const SizedBox(width: 4),
                Expanded(child: Text(provider.coverage, style: const TextStyle(color: muted), overflow: TextOverflow.ellipsis)),
              ]),
              if (provider.bio.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(provider.bio, maxLines: 2, overflow: TextOverflow.ellipsis),
              ],
              const SizedBox(height: 8),
              Wrap(spacing: 6, runSpacing: 6, children: [
                for (final service in options.take(3))
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(color: goldSoft, borderRadius: BorderRadius.circular(999)),
                    child: Text(text(service['name']), style: const TextStyle(fontSize: 12)),
                  ),
              ]),
              const SizedBox(height: 8),
              Row(children: [
                Expanded(
                  child: Text('${tr('يبدأ من')} ${money(from)}', style: const TextStyle(color: brand, fontWeight: FontWeight.w700)),
                ),
                Text('${options.length} ${options.length == 1 ? tr('خيار') : tr('خيارات')}', style: const TextStyle(color: muted)),
              ]),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// A provider in a sliding strip: a full picture with the name, area, options and starting price over it.
class ProviderSlide extends StatelessWidget {
  const ProviderSlide({super.key, required this.state, required this.providerId, required this.category, required this.options, this.venueBookingId = ''});

  final AppState state;
  final String providerId;
  final String category;
  final List<Map<String, dynamic>> options;
  final String venueBookingId;

  @override
  Widget build(BuildContext context) {
    final provider = ServiceProvider.of(state, providerId);
    final from = options.map((service) => numberOf(service['price'])).reduce((a, b) => a < b ? a : b);
    final optionIds = {for (final service in options) text(service['id'])};
    final picture = listOf(state.data['providerPortfolio'])
            .where((item) => text(item['provider_id']) == providerId && optionIds.contains(text(item['service_id'])))
            .map((item) => text(item['path']))
            .firstOrNull ??
        provider.images.firstOrNull;
    return Material(
      key: ValueKey('service-provider-$providerId-$category'),
      color: brandDeep,
      elevation: 3,
      shadowColor: brand.withValues(alpha: 0.35),
      borderRadius: BorderRadius.circular(20),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => Navigator.push(
          context,
          MaterialPageRoute(builder: (_) => ServiceProviderPage(state: state, providerId: providerId, category: category, venueBookingId: venueBookingId)),
        ),
        child: Stack(children: [
          Positioned.fill(child: NetImage(state.api, picture, height: double.infinity)),
          const Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  stops: [0.25, 1],
                  colors: [Colors.transparent, Color(0xE6230712)],
                ),
              ),
            ),
          ),
          if (options.any((service) => service['promoted'] == true))
            PositionedDirectional(
              top: 10,
              start: 10,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                decoration: BoxDecoration(color: gold, borderRadius: BorderRadius.circular(999)),
                child: const Row(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Icons.workspace_premium_rounded, size: 14, color: brandDeep),
                  SizedBox(width: 3),
                  Text('مميز', style: TextStyle(color: brandDeep, fontWeight: FontWeight.w800, fontSize: 11.5)),
                ]),
              ),
            ),
          PositionedDirectional(
            start: 14,
            end: 14,
            bottom: 14,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              Row(children: [
                Expanded(
                  child: Text(provider.name,
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w800)),
                ),
                if (provider.reviews > 0) ...[
                  const Icon(Icons.star_rounded, color: gold, size: 18),
                  Text(provider.rating.toStringAsFixed(1), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                ],
              ]),
              const SizedBox(height: 2),
              Row(children: [
                const Icon(Icons.place_outlined, color: Colors.white70, size: 15),
                const SizedBox(width: 3),
                Expanded(
                  child: Text(provider.coverage, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
                ),
              ]),
              const SizedBox(height: 8),
              Wrap(spacing: 6, runSpacing: 6, children: [
                for (final service in options.take(2))
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(999)),
                    child: Text(text(service['name']), style: const TextStyle(color: Colors.white, fontSize: 12)),
                  ),
              ]),
              const SizedBox(height: 8),
              Row(children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(color: gold, borderRadius: BorderRadius.circular(999)),
                  child: Text('${tr('يبدأ من')} ${money(from)}', style: const TextStyle(color: brandDeep, fontWeight: FontWeight.w800, fontSize: 13)),
                ),
                const Spacer(),
                Text('${options.length} ${options.length == 1 ? tr('خيار') : tr('خيارات')}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
              ]),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// Every provider of one service section, listed one under the other.
class ServiceGroupPage extends StatelessWidget {
  const ServiceGroupPage(
      {super.key, required this.state, required this.title, required this.category, required this.providers, required this.options, this.venueBookingId = ''});

  final AppState state;
  final String title;
  final String category;
  final List<String> providers;
  final List<Map<String, dynamic>> options;
  final String venueBookingId;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title)),
        body: ListView.separated(
          padding: const EdgeInsets.all(16),
          itemCount: providers.length,
          separatorBuilder: (context, index) => const SizedBox(height: 10),
          itemBuilder: (context, index) => ServiceProviderCard(
            state: state,
            providerId: providers[index],
            category: category,
            options: options.where((service) => text(service['provider_id']) == providers[index]).toList(),
            venueBookingId: venueBookingId,
          ),
        ),
      );
}

/// Ads bought by providers, shown at the top of the services page.
class ServiceAdCards extends StatelessWidget {
  const ServiceAdCards({super.key, required this.state, this.venueBookingId = ''});

  final AppState state;
  final String venueBookingId;

  @override
  Widget build(BuildContext context) {
    final listed = {for (final service in state.services) text(service['provider_id'])};
    final ads = listOf(state.data['serviceAds']).where((ad) => listed.contains(text(ad['provider_id']))).toList();
    if (ads.isEmpty) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Padding(
        padding: EdgeInsets.only(top: 12, bottom: 8),
        child: Text('إعلانات مقدمي الخدمات', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
      ),
      for (final ad in ads)
        Card(
          key: ValueKey('service-ad-${ad['id']}'),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: () => Navigator.push(
              context,
              MaterialPageRoute(
                builder: (_) => ServiceProviderPage(
                  state: state,
                  providerId: text(ad['provider_id']),
                  category: text(ad['category']),
                  venueBookingId: venueBookingId,
                ),
              ),
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              NetImage(
                state.api,
                text(ad['image_path']).isNotEmpty ? text(ad['image_path']) : ServiceProvider.of(state, text(ad['provider_id'])).images.firstOrNull,
              ),
              Padding(
                padding: const EdgeInsets.all(12),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Text('إعلان', style: TextStyle(color: gold, fontWeight: FontWeight.w700, fontSize: 12)),
                  Text(text(ad['title']), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                  Text(
                    '${text(ad['provider_name'])} · ${categoryLabel(text(ad['category']))} · ${text(ad['service_name'])}',
                    style: const TextStyle(color: muted),
                  ),
                ]),
              ),
            ]),
          ),
        ),
    ]);
  }
}

String serviceCancellation(Map<String, dynamic> service) {
  if (service['cancellation_allowed'] == false) return 'الإلغاء غير متاح للحجوزات الجديدة.';
  return service['cancellation_policy'] == 'deadline'
      ? 'يُسترد المبلغ عند الإلغاء قبل الموعد بـ${service['cancellation_days']} أيام على الأقل.'
      : 'غير قابل للاسترداد بعد الدفع.';
}

/// The provider's page: their work, introduction, every option with its price, and what customers said.
class ServiceProviderPage extends StatelessWidget {
  const ServiceProviderPage({super.key, required this.state, required this.providerId, this.category = '', this.venueBookingId = ''});

  final AppState state;
  final String providerId;
  final String category;
  final String venueBookingId;

  Future<void> _book(BuildContext context, Map<String, dynamic> service) async {
    if (text(service['provider_id']) == text(state.user?['id'])) return showMessage(context, 'هذه خدمتك، ولا يمكنك حجزها.', error: true);
    if (service['booking_enabled'] == false) return showMessage(context, 'حجز الخدمات متوقف مؤقتًا.', error: true);
    if (!await requireAccount(context, state) || !context.mounted) return;
    await Navigator.push(context, MaterialPageRoute(builder: (_) => BookServicePage(state: state, service: service, venueBookingId: venueBookingId)));
  }

  @override
  Widget build(BuildContext context) {
    final provider = ServiceProvider.of(state, providerId);
    final order = {if (category.isNotEmpty) category, ...provider.services.map((service) => text(service['category']))}.toList();
    final reviews = listOf(state.data['serviceReviews']).where((review) => text(review['provider_id']) == providerId).take(20).toList();
    final from = provider.services.isEmpty ? 0.0 : provider.services.map((service) => numberOf(service['price'])).reduce((a, b) => a < b ? a : b);
    return Scaffold(
      appBar: AppBar(title: Text(provider.name)),
      body: provider.services.isEmpty
          ? const EmptyState('لم يعد مقدم الخدمة متاحًا.', icon: Icons.room_service_outlined)
          : ListView(padding: const EdgeInsets.only(bottom: 24), children: [
              PhotoGallery(api: state.api, images: provider.images, emptyText: tr('لم يضف مقدم الخدمة صور أعمال معتمدة بعد.')),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        const Icon(Icons.star_rounded, color: gold),
                        Text(' ${provider.rating.toStringAsFixed(1)} · ${provider.reviews} ${tr('مراجعة')}',
                            style: const TextStyle(fontWeight: FontWeight.w800)),
                      ]),
                      const SizedBox(height: 8),
                      InfoRow('يبدأ من', money(from)),
                      InfoRow('حجوزات مؤكدة', '${provider.bookings}'),
                      InfoRow('يخدم', provider.coverage),
                      const SizedBox(height: 8),
                      const Text('نبذة', style: TextStyle(fontWeight: FontWeight.w800)),
                      const SizedBox(height: 4),
                      Text(provider.bio.isEmpty ? tr('لم يضف مقدم الخدمة نبذة بعد.') : provider.bio,
                          style: TextStyle(color: provider.bio.isEmpty ? muted : null)),
                    ]),
                  ),
                ),
              ),
              for (final key in order) ...[
                SectionTitle(categoryLabel(key)),
                for (final service in provider.services.where((service) => text(service['category']) == key))
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
                    child: Card(
                      key: ValueKey('service-option-${service['id']}'),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            Expanded(child: Text(text(service['name']), style: const TextStyle(fontWeight: FontWeight.w800))),
                            Text(money(service['price']), style: const TextStyle(color: brand, fontWeight: FontWeight.w800)),
                          ]),
                          const SizedBox(height: 4),
                          Text('${service['start']} – ${service['end']}', textDirection: TextDirection.ltr, style: const TextStyle(color: muted)),
                          if (text(service['vehicle_type']).isNotEmpty)
                            Text('${tr('نوع السيارة')}: ${service['vehicle_type']} · ${tr('باقة الزينة')}: ${service['decoration_package']}'),
                          if (text(service['description']).isNotEmpty) ...[const SizedBox(height: 4), Text(text(service['description']))],
                          const SizedBox(height: 4),
                          Text('${tr('الإلغاء:')} ${tr(serviceCancellation(service))}', style: const TextStyle(color: muted, fontSize: 12)),
                          const SizedBox(height: 8),
                          Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                            if (text(service['provider_id']) != text(state.user?['id']))
                              TextButton.icon(
                                onPressed: () => startProviderChat(context, state, text(service['provider_id']), text(service['name'])),
                                icon: const Icon(Icons.chat_bubble_outline, size: 18),
                                label: const Text('راسل'),
                              ),
                            const SizedBox(width: 8),
                            FilledButton(
                              key: ValueKey('book-service-${service['id']}'),
                              onPressed: () => _book(context, service),
                              child: const Text('التحقق والحجز'),
                            ),
                          ]),
                        ]),
                      ),
                    ),
                  ),
              ],
              const SectionTitle('تقييمات وآراء العملاء'),
              if (reviews.isEmpty)
                const Padding(padding: EdgeInsets.symmetric(horizontal: 16), child: Text('لا توجد تقييمات معتمدة بعد.', style: TextStyle(color: muted))),
              for (final review in reviews)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                  child: Card(
                    child: ListTile(
                      title: Row(children: [
                        Text('★' * numberOf(review['rating']).toInt(), style: const TextStyle(color: gold)),
                        const SizedBox(width: 8),
                        Expanded(child: Text(text(review['customer']), overflow: TextOverflow.ellipsis)),
                      ]),
                      subtitle: Text([
                        text(review['service_name']),
                        text(review['message']),
                        if (review['criteria'] is Map)
                          [
                            for (final entry in (review['criteria'] as Map).entries)
                              if (entry.value is num && reviewAspectName(entry.key).isNotEmpty) '${reviewAspectName(entry.key)} ${entry.value}/5',
                          ].join(' · '),
                      ].where((part) => part.isNotEmpty).join('\n')),
                    ),
                  ),
                ),
            ]),
    );
  }
}

/// A provider's introduction and the governorates they serve, shown on their page in the services section.
class ProviderProfilePage extends StatefulWidget {
  const ProviderProfilePage({super.key, required this.state});

  final AppState state;

  @override
  State<ProviderProfilePage> createState() => _ProviderProfilePageState();
}

class _ProviderProfilePageState extends State<ProviderProfilePage> {
  late final Map profile = (widget.state.data['providerProfile'] as Map?) ?? const {};
  late final _bio = TextEditingController(text: text(profile['bio']));
  late final Set<String> _governorates = {...(profile['governorates'] as List? ?? const []).map((item) => '$item')};
  bool _saving = false;

  @override
  void dispose() {
    _bio.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    final all = omanGovernorates(widget.state);
    final saved = await widget.state.act(
      () => widget.state.api.put('/api/provider/profile', {
        'bio': _bio.text.trim(),
        'governorates': all.isEmpty ? _governorates.toList() : all.where(_governorates.contains).toList(),
      }),
      success: 'حُفظ ملفك للعملاء.',
    );
    if (!mounted) return;
    setState(() => _saving = false);
    if (saved) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final governorates = omanGovernorates(widget.state);
    return Scaffold(
      appBar: AppBar(title: const Text('ملفك للعملاء')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('تظهر النبذة والمحافظات التي تخدمها في صفحتك داخل قسم خدمات المناسبات.', style: TextStyle(color: muted)),
        const SizedBox(height: 12),
        TextField(
          key: const Key('provider-bio'),
          controller: _bio,
          maxLength: 600,
          maxLines: 4,
          decoration: InputDecoration(labelText: tr('نبذة عنك وعن خبرتك (حتى 600 حرف)')),
        ),
        const Text('المحافظات التي تخدمها', style: TextStyle(fontWeight: FontWeight.w800)),
        const Text('اترك الكل دون اختيار إذا كنت تخدم كل محافظات عُمان.', style: TextStyle(color: muted, fontSize: 12)),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final name in governorates)
            FilterChip(
              label: Text(name),
              selected: _governorates.contains(name),
              onSelected: (on) => setState(() => on ? _governorates.add(name) : _governorates.remove(name)),
            ),
        ]),
        const SizedBox(height: 16),
        FilledButton(
          key: const Key('provider-profile-save'),
          onPressed: _saving ? null : _save,
          child: Text(_saving ? 'جارٍ الحفظ…' : 'حفظ'),
        ),
      ]),
    );
  }
}
