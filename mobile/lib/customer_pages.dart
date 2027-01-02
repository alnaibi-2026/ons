import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'account_screen.dart';
import 'application_forms.dart';
import 'app_state.dart';
import 'engage.dart';
import 'booking_actions.dart';
import 'content_pages.dart';
import 'customer_screens.dart';
import 'event_planner.dart';
import 'format.dart';
import 'help_pages.dart';
import 'legal_screen.dart';
import 'partner_packages.dart';
import 'phone_verify.dart';
import 'refund_account.dart';
import 'venue_detail.dart';
import 'widgets.dart';

/// Opens another page of the shell, as the website's data-page links do.
typedef GoTo = void Function(String page);

String _today() => isoDate(DateTime.now());

bool _offerRunning(Map<String, dynamic> venue) {
  if (text(venue['offer_title']).isEmpty) return false;
  final expires = text(venue['offer_expires_at']);
  return expires.isEmpty || expires.compareTo(_today()) >= 0;
}

/// A page heading like the website's: a small eyebrow, the title and a short line.
class PageHeading extends StatelessWidget {
  const PageHeading({super.key, required this.eyebrow, required this.title, this.detail = '', this.actions = const []});

  final String eyebrow;
  final String title;
  final String detail;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(eyebrow, style: const TextStyle(color: gold, fontWeight: FontWeight.w700, fontSize: 12)),
          const SizedBox(height: 2),
          Text(title, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: ink)),
          if (detail.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(detail, style: const TextStyle(color: muted)),
          ],
          if (actions.isNotEmpty) ...[
            const SizedBox(height: 10),
            Wrap(spacing: 8, runSpacing: 8, children: actions),
          ],
        ]),
      );
}

class _VenueList extends StatelessWidget {
  const _VenueList({required this.state, required this.venues});

  final AppState state;
  final List<Map<String, dynamic>> venues;

  @override
  Widget build(BuildContext context) {
    final favorites = state.favorites.toSet();
    return Column(children: [
      for (final venue in venues)
        Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: VenueCard(state: state, venue: venue, favorite: favorites.contains(venue['id'])),
        ),
    ]);
  }
}

/// Approved ads placed by the admin, each pointing at an active venue.
class AdCards extends StatelessWidget {
  const AdCards({super.key, required this.state, required this.ads, required this.title});

  final AppState state;
  final List<Map<String, dynamic>> ads;
  final String title;

  @override
  Widget build(BuildContext context) {
    final venues = {for (final venue in state.activeVenues) text(venue['id']): venue};
    final shown = ads.where((ad) => venues.containsKey(text(ad['venue_id']))).toList();
    if (shown.isEmpty) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SectionTitle(title),
      for (final ad in shown)
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Card(
            color: goldSoft,
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => VenueDetailPage(state: state, venueId: text(ad['venue_id']))),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                // The ad's own picture, or the venue's.
                ClipRRect(
                  borderRadius: const BorderRadius.vertical(top: Radius.circular(16)),
                  child: NetImage(
                    state.api,
                    text(ad['image_path']).isNotEmpty ? text(ad['image_path']) : text(venues[text(ad['venue_id'])]!['image']),
                    height: 150,
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(color: brand, borderRadius: BorderRadius.circular(8)),
                      child: const Text('إعلان', style: TextStyle(color: Colors.white, fontSize: 11)),
                    ),
                    const SizedBox(height: 8),
                    Text(text(ad['title']), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                    const SizedBox(height: 4),
                    Text(
                      '${venues[text(ad['venue_id'])]!['name']} · ${venues[text(ad['venue_id'])]!['city']} · ${money(venues[text(ad['venue_id'])]!['price'], venues[text(ad['venue_id'])]!['currency'])}',
                      style: const TextStyle(color: muted),
                    ),
                    if (text(ad['description']).isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(text(ad['description'])),
                    ],
                  ]),
                ),
              ]),
            ),
          ),
        ),
    ]);
  }
}

class OffersTab extends StatelessWidget {
  const OffersTab({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final ads = state.ads.where((ad) => ad['placement'] == 'offers').toList();
    final venues = state.activeVenues.where(_offerRunning).toList();
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        const PageHeading(
          eyebrow: 'خصومات أصحاب القاعات',
          title: 'العروض',
          detail: 'إعلانات إدارة الموقع وعروض مباشرة يضيفها أصحاب القاعات.',
        ),
        AdCards(state: state, ads: ads, title: 'إعلانات إدارة الموقع'),
        if (venues.isEmpty && ads.isEmpty)
          const EmptyState('لا توجد عروض متاحة الآن', detail: 'ستظهر هنا الإعلانات والعروض التي يضيفها أصحاب القاعات.', icon: Icons.local_offer_outlined),
        for (final venue in venues) ...[
          Card(
            color: brandDeep,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('عرض من صاحب القاعة', style: TextStyle(color: gold, fontSize: 12, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text(text(venue['offer_title']), style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                Text(
                  text(venue['offer_description']).isEmpty ? 'تواصل مع القاعة عند بدء الحجز لمعرفة التفاصيل.' : text(venue['offer_description']),
                  style: const TextStyle(color: Colors.white70),
                ),
                const SizedBox(height: 6),
                Text(
                  text(venue['offer_expires_at']).isEmpty ? 'العرض متاح حاليًا' : 'ينتهي ${dateLabel(venue['offer_expires_at'])}',
                  style: const TextStyle(color: Colors.white60, fontSize: 12),
                ),
              ]),
            ),
          ),
          const SizedBox(height: 8),
          _VenueList(state: state, venues: [venue]),
        ],
      ]),
    );
  }
}

class SavedTab extends StatelessWidget {
  const SavedTab({super.key, required this.state, required this.go});

  final AppState state;
  final GoTo go;

  @override
  Widget build(BuildContext context) {
    final favorites = state.favorites.toSet();
    final venues = state.activeVenues.where((venue) => favorites.contains(venue['id'])).toList();
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        PageHeading(
          eyebrow: 'اختياراتك',
          title: 'القاعات المفضلة',
          detail: 'تُحفظ قائمة المفضلة في حسابك.',
          actions: [OutlinedButton.icon(onPressed: () => go('discover'), icon: const Icon(Icons.search), label: const Text('اكتشاف المزيد'))],
        ),
        FamilyShareCard(state: state),
        if (venues.isEmpty) const EmptyState('لم تحفظ قاعة بعد', detail: 'اضغط القلب لإضافتها إلى قائمتك.', icon: Icons.favorite_border),
        _VenueList(state: state, venues: venues),
      ]),
    );
  }
}

class CompareTab extends StatelessWidget {
  const CompareTab({super.key, required this.state, required this.go});

  final AppState state;
  final GoTo go;

  @override
  Widget build(BuildContext context) {
    final venues = state.compareIds.map((id) => state.activeVenues.where((venue) => venue['id'] == id).firstOrNull).whereType<Map<String, dynamic>>().toList();
    return ListView(padding: const EdgeInsets.all(16), children: [
      PageHeading(
        eyebrow: 'اختر الأنسب',
        title: 'المقارنات',
        detail: 'أضف القاعات من البحث للمقارنة، حتى ثلاث قاعات.',
        actions: [
          FilledButton.icon(
            onPressed:
                venues.length < 2 ? null : () => Navigator.push(context, MaterialPageRoute(builder: (_) => ComparisonPage(state: state, venues: venues))),
            icon: const Icon(Icons.compare_arrows_rounded),
            label: const Text('قارن المختارات'),
          ),
          OutlinedButton(onPressed: venues.isEmpty ? null : state.clearCompare, child: const Text('مسح القائمة')),
        ],
      ),
      if (venues.isEmpty) ...[
        const EmptyState('لم تضف قاعات للمقارنة', detail: 'استخدم زر المقارنة ⇄ على بطاقات القاعات.', icon: Icons.compare_arrows_rounded),
        Center(child: FilledButton(onPressed: () => go('discover'), child: const Text('اذهب إلى البحث'))),
      ],
      _VenueList(state: state, venues: venues),
    ]);
  }
}

/// The website's comparison table: one column per venue.
class ComparisonPage extends StatelessWidget {
  const ComparisonPage({super.key, required this.state, required this.venues});

  final AppState state;
  final List<Map<String, dynamic>> venues;

  @override
  Widget build(BuildContext context) {
    int count(Map<String, dynamic> venue, String kind) => listOf(venue['media']).where((item) => item['kind'] == kind).length;
    final rows = <(String, String Function(Map<String, dynamic>))>[
      ('الموقع', (venue) => [venue['governorate'], venue['city']].map(text).where((item) => item.isNotEmpty).join(' · ')),
      ('السعر الأساسي', (venue) => money(venue['price'], venue['currency'])),
      ('السعة', (venue) => 'حتى ${venue['capacity']} ضيف'),
      ('التقييم', (venue) => '★ ${numberOf(venue['rating']).toStringAsFixed(1)} · ${venue['reviews'] ?? 0} تقييمًا'),
      ('النوع', (venue) => text(venue['type'])),
      ('المزايا', (venue) => (venue['features'] as List? ?? const []).join('، ')),
      ('الصور', (venue) => '${count(venue, 'image') + (text(venue['image']).isEmpty ? 0 : 1)} صور'),
    ];
    const width = 170.0;
    return Scaffold(
      appBar: AppBar(title: const Text('مقارنة القاعات')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Table(
            defaultColumnWidth: const FixedColumnWidth(width),
            columnWidths: const {0: FixedColumnWidth(110)},
            border: TableBorder.all(color: line, borderRadius: BorderRadius.circular(12)),
            children: [
              TableRow(
                decoration: const BoxDecoration(color: goldSoft),
                children: [
                  const Padding(padding: EdgeInsets.all(10), child: Text('المعيار', style: TextStyle(fontWeight: FontWeight.w800))),
                  for (final venue in venues)
                    Padding(
                      padding: const EdgeInsets.all(8),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        ClipRRect(borderRadius: BorderRadius.circular(10), child: NetImage(state.api, text(venue['image']), height: 90)),
                        const SizedBox(height: 6),
                        Text(text(venue['name']), style: const TextStyle(fontWeight: FontWeight.w800)),
                      ]),
                    ),
                ],
              ),
              for (final row in rows)
                TableRow(children: [
                  Padding(padding: const EdgeInsets.all(10), child: Text(row.$1, style: const TextStyle(fontWeight: FontWeight.w700))),
                  for (final venue in venues) Padding(padding: const EdgeInsets.all(10), child: Text(row.$2(venue).isEmpty ? '—' : row.$2(venue))),
                ]),
              TableRow(children: [
                const Padding(padding: EdgeInsets.all(10), child: Text('الإجراء', style: TextStyle(fontWeight: FontWeight.w700))),
                for (final venue in venues)
                  Padding(
                    padding: const EdgeInsets.all(8),
                    child: FilledButton(
                      onPressed: () => Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => VenueDetailPage(state: state, venueId: text(venue['id']))),
                      ),
                      child: const Text('احجز هذه القاعة'),
                    ),
                  ),
              ]),
            ],
          ),
        ),
      ),
    );
  }
}

class _Metric extends StatelessWidget {
  const _Metric(this.label, this.value, {this.color = brand});

  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) => Expanded(
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: const TextStyle(color: muted, fontSize: 12)),
              const SizedBox(height: 6),
              Text(value, style: TextStyle(color: color, fontSize: 20, fontWeight: FontWeight.w800)),
            ]),
          ),
        ),
      );
}

class MyBookingsTab extends StatelessWidget {
  const MyBookingsTab({super.key, required this.state, required this.go});

  final AppState state;
  final GoTo go;

  @override
  Widget build(BuildContext context) {
    if (state.isGuest) {
      return ListView(padding: const EdgeInsets.all(16), children: [
        const PageHeading(eyebrow: 'حجوزاتي', title: 'حجوزاتي', detail: 'لا توجد حجوزات في وضع الضيف.'),
        const EmptyState('لا توجد حجوزات بعد', detail: 'يمكنك تصفح القاعات والخدمات واختيار ما يناسبك.', icon: Icons.event_note_outlined),
        Center(child: FilledButton.icon(onPressed: () => go('discover'), icon: const Icon(Icons.search), label: const Text('اكتشاف القاعات'))),
      ]);
    }
    final userId = state.user?['id'];
    final bookings = state.bookings.where((booking) => booking['customer_id'] == null || booking['customer_id'] == userId).toList();
    final today = _today();
    final pending = bookings.where((booking) => booking['status'] == 'pending').length;
    final awaiting = bookings.where((booking) => booking['status'] == 'awaiting_payment').length;
    final upcoming = bookings.where((booking) => booking['status'] == 'confirmed' && text(booking['date']).compareTo(today) >= 0).toList()
      ..sort((a, b) => '${a['date']}${a['start']}'.compareTo('${b['date']}${b['start']}'));
    final next = upcoming.firstOrNull;
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        const PageHeading(eyebrow: 'حساب العميل', title: 'ملخص حسابك', detail: 'تابع طلباتك ومناسباتك القادمة.'),
        RefundAccountNotice(state: state),
        Row(children: [
          _Metric('بانتظار رد القاعة', '$pending'),
          const SizedBox(width: 8),
          _Metric('بانتظار الدفع', '$awaiting', color: gold),
          const SizedBox(width: 8),
          _Metric('مناسبات قادمة', '${upcoming.length}', color: good),
        ]),
        WaitlistSection(state: state),
        const SectionTitle('المناسبة القادمة'),
        Card(
          child: ListTile(
            leading: const Icon(Icons.celebration_outlined, color: gold),
            title: Text(next == null ? 'لا توجد مناسبة مؤكدة قادمة.' : text(next['venue']), style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(next == null ? 'ستظهر تفاصيل المناسبة هنا بعد تأكيد الحجز.' : '${dateLabel(next['date'])} · ${next['start']}–${next['end']}'),
          ),
        ),
        const SectionTitle('حجوزاتي'),
        const Text('تابع طلباتك، وأكمل الدفع بعد موافقة القاعة.', style: TextStyle(color: muted)),
        const SizedBox(height: 10),
        if (bookings.isEmpty) const EmptyState('لا توجد حجوزات قاعات', detail: 'اختر قاعة من البحث وأرسل طلبك.'),
        for (final booking in bookings) VenueBookingCard(state: state, booking: booking, actions: customerVenueActions(context, state, booking)),
      ]),
    );
  }
}

class ServiceBookingsTab extends StatelessWidget {
  const ServiceBookingsTab({super.key, required this.state, required this.go});

  final AppState state;
  final GoTo go;

  @override
  Widget build(BuildContext context) {
    final bookings = state.isGuest ? <Map<String, dynamic>>[] : state.serviceBookings;
    return RefreshIndicator(
      onRefresh: state.reload,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        PageHeading(
          eyebrow: 'خدمات مناسبتك',
          title: 'حجوزات الخدمات',
          detail: 'تابع طلبات التصوير والضيافة وغيرها، وأكمل الدفع بعد موافقة مقدم الخدمة.',
          actions: [OutlinedButton.icon(onPressed: () => go('services'), icon: const Icon(Icons.room_service_outlined), label: const Text('تصفح الخدمات'))],
        ),
        if (bookings.isEmpty) const EmptyState('لا توجد حجوزات خدمات', icon: Icons.calendar_month_outlined),
        for (final booking in bookings) ServiceBookingCard(booking: booking, actions: customerServiceActions(context, state, booking), showCustomer: false),
      ]),
    );
  }
}

class _SettingsRow extends StatelessWidget {
  const _SettingsRow(this.title, this.detail, {this.icon, this.onTap, this.danger = false, this.trailing});

  final String title;
  final String detail;
  final IconData? icon;
  final VoidCallback? onTap;
  final bool danger;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => ListTile(
        leading: icon == null ? null : Icon(icon, color: danger ? bad : brand),
        title: Text(title, style: TextStyle(fontWeight: FontWeight.w700, color: danger ? bad : ink)),
        subtitle: Text(detail, style: const TextStyle(color: muted, fontSize: 12)),
        trailing: trailing ?? (onTap == null ? null : const Icon(Icons.chevron_right)),
        onTap: onTap,
      );
}

class _Panel extends StatelessWidget {
  const _Panel(this.title, this.children);

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: Card(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
                child: Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              ),
              ...children,
            ]),
          ),
        ),
      );
}

/// The customer's settings page, with the same panels and rows as the website.
class CustomerSettingsTab extends StatefulWidget {
  const CustomerSettingsTab({super.key, required this.state, required this.go});

  final AppState state;
  final GoTo go;

  @override
  State<CustomerSettingsTab> createState() => _CustomerSettingsTabState();
}

class _CustomerSettingsTabState extends State<CustomerSettingsTab> {
  Map<String, dynamic>? _owner;
  Map<String, dynamic>? _provider;

  AppState get state => widget.state;

  @override
  void initState() {
    super.initState();
    _loadApplications();
  }

  Future<void> _loadApplications() async {
    if (state.isGuest) return;
    try {
      final results = await Future.wait([
        state.api.get('/api/customer/owner-application'),
        state.api.get('/api/customer/provider-application'),
      ]);
      if (!mounted) return;
      setState(() {
        _owner = results[0];
        _provider = results[1];
      });
    } catch (_) {}
  }

  /// Opens the owner or provider application form, inside the app, and refreshes the panels when it was sent.
  Future<void> _openApplication(String kind) async {
    final sent = await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => kind == 'owner' ? OwnerApplicationPage(state: state) : ProviderApplicationPage(state: state)),
    );
    if (sent == true) await _loadApplications();
  }

  /// Adds pictures to an owner application that is still under review.
  Future<void> _addOwnerImages() async {
    final count = (_owner?['imageCount'] as num?)?.toInt() ?? 0;
    final images = await pickApplicationImages(state, 8 - count);
    if (images.isEmpty) return;
    final saved = await uploadApplicationImages(state, images);
    if (saved > 0) state.onMessage?.call('أُضيفت الصور إلى طلبك.');
    await _loadApplications();
  }

  Map<String, (String, String, IconData)> get _paymentOptions => state.liveCard
      ? const {
          'bank_card': ('بطاقة بنكية', 'عبر صفحة الدفع الآمنة', Icons.credit_card),
          'bank_transfer': ('تحويل بنكي', 'تحويل إلى حساب القاعة مع الإيصال', Icons.account_balance_outlined),
        }
      : const {
          'bank_card': ('بطاقة بنكية', 'فيزا أو ماستر كارد · تجريبية', Icons.credit_card),
          'digital_wallet': ('محفظة رقمية', 'Apple Pay أو محفظة تجريبية', Icons.account_balance_wallet_outlined),
          'apple_pay': ('Apple Pay', 'دفع تجريبي عبر آبل', Icons.phone_iphone),
          'samsung_pay': ('Samsung Pay', 'دفع تجريبي عبر سامسونج', Icons.smartphone),
          'bank_transfer': ('تحويل بنكي', 'إيداع تجريبي', Icons.account_balance_outlined),
        };

  Future<void> _paymentMethods() async {
    var selected = _paymentOptions.containsKey(state.paymentMethod) ? state.paymentMethod : 'bank_card';
    final saved = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => StatefulBuilder(
        builder: (context, setSheet) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Text('طرق الدفع', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              const Text('الطريقة المفضلة · يتم تطبيقها عند الدفع التالي', style: TextStyle(color: muted)),
              const SizedBox(height: 8),
              RadioGroup<String>(
                groupValue: selected,
                onChanged: (value) => setSheet(() => selected = value ?? selected),
                child: Column(children: [
                  for (final entry in _paymentOptions.entries)
                    RadioListTile<String>(
                      value: entry.key,
                      secondary: Icon(entry.value.$3, color: brand),
                      title: Text(entry.value.$1, style: const TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: Text(entry.value.$2),
                    ),
                ]),
              ),
              const SizedBox(height: 4),
              const Text('لا تُحفظ أرقام بطاقات أو بيانات دفع حساسة على هذا الجهاز.', style: TextStyle(color: muted, fontSize: 12)),
              const SizedBox(height: 12),
              FilledButton(onPressed: () => Navigator.pop(context, selected), child: const Text('حفظ الطريقة')),
            ]),
          ),
        ),
      ),
    );
    if (saved == null) return;
    state.setPaymentMethod(saved);
    state.onMessage?.call('حُفظت طريقة الدفع المفضلة.');
  }

  Future<void> _chooseLanguage() async {
    final picked = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Text('اللغة', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          ),
          for (final (code, name) in const [('ar', 'العربية'), ('en', 'English')])
            ListTile(
              leading: const Icon(Icons.translate, color: brand),
              title: Text(name),
              trailing: state.language == code ? const Icon(Icons.check_circle, color: brand) : null,
              onTap: () => Navigator.pop(context, code),
            ),
          const SizedBox(height: 12),
        ]),
      ),
    );
    if (picked != null && picked != state.language) state.setLanguage(picked);
  }

  Future<void> _chooseMarket(List<Map<String, dynamic>> markets) async {
    final picked = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Text('الدولة', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          ),
          for (final market in markets)
            ListTile(
              leading: const Icon(Icons.public, color: brand),
              title: Text(text(market['name'])),
              subtitle: Text(text(market['currency_code'])),
              trailing: market['code'] == state.marketCode ? const Icon(Icons.check_circle, color: brand) : null,
              onTap: () => Navigator.pop(context, text(market['code'])),
            ),
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 8, 20, 16),
            child: Text('تظهر هنا الدول التي فعّلتها الإدارة. ستتوفر دول أخرى عند تفعيلها.', style: TextStyle(color: muted, fontSize: 12)),
          ),
        ]),
      ),
    );
    if (picked != null) state.setMarket(picked);
  }

  Widget _ownerPanel() {
    final application = _owner?['application'] as Map?;
    final available = _owner?['ownerRoleAvailable'] == true || state.roles.contains('owner');
    final status = text(application?['status']);
    final message = available
        ? 'حسابك معتمد كصاحب قاعة.'
        : status == 'pending'
            ? 'طلب صاحب القاعة قيد مراجعة الإدارة. الصور المرفقة: ${_owner?['imageCount'] ?? 0} من 8.'
            : status == 'rejected'
                ? 'رُفض الطلب: ${text(application?['rejection_reason']).isEmpty ? 'يمكنك تعديل البيانات وإعادة الإرسال.' : application!['rejection_reason']}'
                : 'قدّم طلب صاحب قاعة باستخدام حسابك الحالي؛ سيبقى حساب العميل متاحًا أثناء المراجعة وبعدها.';
    return _Panel('إدارة قاعاتك', [
      Padding(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6), child: Text(message, style: const TextStyle(color: muted))),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
        child: available
            ? FilledButton(onPressed: () => state.act(() => state.switchRole('owner')), child: const Text('الانتقال إلى مساحة صاحب القاعة'))
            : status == 'pending'
                ? (((_owner?['imageCount'] as num?)?.toInt() ?? 0) < 8
                    ? OutlinedButton.icon(
                        onPressed: _addOwnerImages, icon: const Icon(Icons.add_photo_alternate_outlined, size: 18), label: const Text('إضافة صور'))
                    : const SizedBox.shrink())
                : _ApplyButton(label: 'تقديم طلب صاحب قاعة', onPressed: () => _openApplication('owner')),
      ),
    ]);
  }

  Widget _providerPanel() {
    final application = _provider?['application'] as Map?;
    final available = _provider?['providerRoleAvailable'] == true || state.roles.contains('provider');
    final status = text(application?['status']);
    final message = available
        ? 'حسابك معتمد كمقدم خدمة.'
        : status == 'pending'
            ? 'طلب مقدم الخدمة قيد مراجعة الإدارة.'
            : status == 'rejected'
                ? 'رُفض الطلب: ${text(application?['rejection_reason']).isEmpty ? 'يمكنك تعديل البيانات وإعادة الإرسال.' : application!['rejection_reason']}'
                : 'قدّم طلب مقدم خدمة بحسابك الحالي لعرض خدمات مثل التصوير والضيافة. يبقى حساب العميل متاحًا أثناء المراجعة وبعدها.';
    return _Panel('تقديم خدمات المناسبات', [
      Padding(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6), child: Text(message, style: const TextStyle(color: muted))),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
        child: available
            ? FilledButton(onPressed: () => state.act(() => state.switchRole('provider')), child: const Text('الانتقال إلى مساحة مقدم الخدمة'))
            : status == 'pending'
                ? const SizedBox.shrink()
                : _ApplyButton(label: 'تقديم طلب مقدم خدمة', onPressed: () => _openApplication('provider')),
      ),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final user = state.user ?? {};
    final guest = state.isGuest;
    final account = AccountActions(state);
    final markets = listOf(state.data['markets']).where((market) => market['active'] == true || market['active'] == 1).toList();
    return RefreshIndicator(
      onRefresh: () async {
        await state.reload();
        await _loadApplications();
      },
      child: ListView(padding: const EdgeInsets.all(16), children: [
        const PageHeading(eyebrow: 'حسابك وتفضيلاتك', title: 'الإعدادات', detail: 'تحكم في معلومات حسابك وخيارات استخدام أنس.'),
        RefundAccountNotice(state: state),
        ReferralCard(state: state),
        Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: Card(
            child: ListTile(
              contentPadding: const EdgeInsets.all(14),
              leading: CircleAvatar(
                backgroundColor: brand,
                child: Text(text(user['name']).isEmpty ? '؟' : text(user['name']).substring(0, 1), style: const TextStyle(color: Colors.white)),
              ),
              title: Text(text(user['name']), style: const TextStyle(fontWeight: FontWeight.w800)),
              subtitle: Text(guest ? 'تتصفح كضيف' : accountSummary(user), textDirection: guest ? null : TextDirection.ltr, textAlign: TextAlign.right),
              trailing: guest ? null : OutlinedButton(onPressed: () => account.editName(context), child: const Text('تعديل')),
            ),
          ),
        ),
        if (!guest) ...[_ownerPanel(), _providerPanel()],
        _Panel('الحساب', [
          if (!guest) ...[
            _SettingsRow('المعلومات الشخصية', 'تعديل الاسم المرتبط بحسابك', icon: Icons.person_outline, onTap: () => account.editName(context)),
            _SettingsRow('تغيير كلمة المرور', 'حدّث كلمة المرور لحماية حسابك.', icon: Icons.key_outlined, onTap: () => account.changePassword(context)),
            if (PhoneRow.shown(state)) PhoneRow(state: state),
            if (PushSwitch.shown(state)) PushSwitch(state: state),
            _SettingsRow(
              'حساب استرداد المبالغ',
              refundAccountOf(state) == null
                  ? 'أضف حسابك البنكي لاستلام المبالغ المستردة'
                  : '${refundAccountOf(state)!['bank_name']} · ${refundAccountOf(state)!['account_number']}',
              icon: Icons.account_balance_outlined,
              onTap: () => openRefundAccount(context, state),
            ),
          ],
          _SettingsRow('طلباتي', 'الحجوزات وحالة كل طلب', icon: Icons.event_note_outlined, onTap: () => widget.go('my-bookings')),
          _SettingsRow('طرق الدفع', 'المفضلة: ${(_paymentOptions[state.paymentMethod] ?? _paymentOptions['bank_card']!).$1}',
              icon: Icons.credit_card, onTap: _paymentMethods),
          _SettingsRow('الأسئلة الشائعة', 'إجابات عن الحجز والدفع والإلغاء',
              icon: Icons.help_outline, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FaqPage(state: state)))),
          _SettingsRow('المدونة', 'نصائح لتنظيم مناسبتك',
              icon: Icons.article_outlined, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => BlogListPage(state: state)))),
          _SettingsRow('مركز المساعدة', 'شروحات الحجز والدفع والإلغاء',
              icon: Icons.support_outlined, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => HelpCenterPage(state: state)))),
          _SettingsRow('اتصل بنا', 'البريد والهاتف ورسالة إلى فريق الدعم',
              icon: Icons.support_agent, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ContactPage(state: state)))),
          if (state.data['aboutPage'] is Map)
            _SettingsRow('من نحن', 'تعرّف على أنس ورسالتها',
                icon: Icons.info_outline, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => AboutPage(state: state)))),
          // The documents the admin placed in the settings, for this account's group.
          for (final entry in legalEntries(state.data['legalDocuments'] is Map ? state.data['legalDocuments'] as Map : const {}, placement: 'settings'))
            _SettingsRow(legalTitle(entry.key, entry.value, false), 'اقرأ المستند',
                icon: Icons.description_outlined, onTap: () => openLegalDocument(context, state.api, entry.key)),
          _SettingsRow('كل السياسات والشروط', 'كل المستندات القانونية',
              icon: Icons.policy_outlined, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => LegalListPage(api: state.api)))),
          if (!guest)
            _SettingsRow('حذف حسابي', 'تعطيل الدخول وإخفاء بيانات الملف',
                icon: Icons.delete_outline, danger: true, onTap: () => account.deleteAccount(context)),
        ]),
        _Panel('التطبيق', [
          if (guest) _SettingsRow('تسجيل الدخول', 'الانتقال إلى صفحة الدخول', icon: Icons.login_rounded, onTap: state.leaveGuest),
          SwitchListTile(
            secondary: const Icon(Icons.notifications_active_outlined, color: brand),
            title: const Text('الإشعارات داخل التطبيق', style: TextStyle(fontWeight: FontWeight.w700)),
            subtitle: const Text('إظهار التنبيهات عند استخدام أنس', style: TextStyle(color: muted, fontSize: 12)),
            value: state.notificationAlerts,
            onChanged: state.setNotificationAlerts,
          ),
          if (!guest) WhatsAppOffersSwitch(state: state),
          _SettingsRow('عرض الإشعارات', '${state.unreadNotifications} غير مقروءة',
              icon: Icons.notifications_outlined, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => NotificationsPage(state: state)))),
          _SettingsRow('اللغة', 'لغة التطبيق',
              icon: Icons.translate,
              onTap: _chooseLanguage,
              trailing: Text(state.language == 'en' ? 'English' : 'العربية', style: const TextStyle(color: brand, fontWeight: FontWeight.w700))),
          _SettingsRow('الدولة', 'السوق المفعّل حاليًا',
              icon: Icons.public,
              onTap: () => _chooseMarket(markets),
              trailing: Text(
                text((markets.where((market) => market['code'] == state.marketCode).firstOrNull ?? markets.firstOrNull)?['name']).isEmpty
                    ? 'عُمان'
                    : text((markets.where((market) => market['code'] == state.marketCode).firstOrNull ?? markets.first)['name']),
                style: const TextStyle(color: brand, fontWeight: FontWeight.w700),
              )),
          _SettingsRow(guest ? 'الخروج من وضع الضيف' : 'تسجيل الخروج', 'الخروج من حساب أنس على هذا الجهاز',
              icon: Icons.logout, danger: true, onTap: guest ? state.leaveGuest : state.logout),
        ]),
        const Text('أنس · الإصدار 1.0.0', textAlign: TextAlign.center, style: TextStyle(color: muted, fontSize: 12)),
      ]),
    );
  }
}

class _ApplyButton extends StatelessWidget {
  const _ApplyButton({required this.label, required this.onPressed});

  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) =>
      FilledButton.icon(onPressed: onPressed, icon: const Icon(Icons.edit_note_rounded, size: 20), label: Text(label));
}
