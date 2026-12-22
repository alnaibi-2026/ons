import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
import 'app_state.dart';
import 'customer_screens.dart';
import 'format.dart';
import 'owner_pages.dart' show intlMonth;
import 'widgets.dart';

const _reviewCriteria = {
  'staff_interaction': 'الموظفين والتعامل',
  'facilities_services': 'المرافق والخدمات',
  'cleanliness': 'النظافة',
  'location': 'الموقع',
  'photo_accuracy': 'مطابقة الصور للواقع',
  'owner_response_time': 'سرعة استجابة صاحب القاعة',
};

/// Everything the website's venue window shows, on one page.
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
        final own = venue['owner_id'] != null && venue['owner_id'] == state.user?['id'];
        final currency = venue['currency'];
        final images = <String>{
          text(venue['image']),
          for (final media in listOf(venue['media'])) if (media['kind'] == 'image') text(media['path']),
        }.where((path) => path.isNotEmpty).toList();
        final packages = listOf(venue['packages']);
        final features = (venue['features'] as List? ?? const []).map((item) => '$item').toList();
        final deposit = numberOf(venue['deposit']);
        final cancellation = venue['cancellation_allowed'] == false
            ? 'الإلغاء غير متاح للحجوزات الجديدة.'
            : venue['cancellation_policy'] == 'deadline'
                ? 'يُسترد الإيجار عند الإلغاء قبل الموعد بـ${venue['cancellation_days']} أيام تقويمية على الأقل.'
                : 'الإيجار غير قابل للاسترداد بعد الدفع.';
        final payments = [
          'بطاقة بنكية',
          if (!state.liveCard) ...['محفظة رقمية', 'Apple Pay', 'Samsung Pay'],
          if (deposit <= 0) 'تحويل بنكي',
        ];
        final policyRows = venuePolicyRows(
            (state.data['venuePolicyItems'] ?? state.config['venuePolicyItems']) as List? ?? const [], venue);
        final similar = state.activeVenues.where((item) => item['id'] != venue['id']).toList()
          ..sort((a, b) {
            int rank(Map<String, dynamic> item) => item['type'] == venue['type'] ? 0 : item['city'] == venue['city'] ? 1 : 2;
            return rank(a).compareTo(rank(b));
          });
        final favorite = state.favorites.contains(venue['id']);
        return Scaffold(
          appBar: AppBar(
            title: Text(text(venue['name'])),
            actions: [
              IconButton(
                tooltip: tr('مشاركة الرابط'),
                icon: const Icon(Icons.share_outlined),
                onPressed: () => _share(context, venue),
              ),
              if (!own)
                IconButton(
                  tooltip: favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة',
                  icon: Icon(favorite ? Icons.favorite : Icons.favorite_border, color: brand),
                  onPressed: () async {
                    if (!await requireAccount(context, state)) return;
                    await state.act(() => state.api.post('/api/venues/${Uri.encodeComponent(text(venue['id']))}/favorite', {'favorite': !favorite}));
                  },
                ),
            ],
          ),
          body: ListView(
            padding: const EdgeInsets.only(bottom: 100),
            children: [
              PhotoGallery(api: state.api, images: images),
              Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text(text(venue['name']), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 4),
                  Text([venue['type'], venue['city'], venue['governorate']].map(text).where((part) => part.isNotEmpty).join(' · '),
                      style: const TextStyle(color: muted)),
                  const SizedBox(height: 8),
                  Row(children: [
                    const Icon(Icons.star_rounded, color: gold),
                    Text(' ${numberOf(venue['rating']).toStringAsFixed(1)} ', style: const TextStyle(fontWeight: FontWeight.w800)),
                    Text('(${venue['reviews'] ?? 0} مراجعة)', style: const TextStyle(color: muted)),
                  ]),
                  const SizedBox(height: 12),
                  _Block(children: [
                    InfoRow('رقم القاعة', text(venue['venue_number']).isEmpty ? 'غير متوفر' : text(venue['venue_number'])),
                    InfoRow('رقم الترخيص', text(venue['license_number']).isEmpty ? 'غير مسجل' : text(venue['license_number'])),
                    InfoRow('الولاية', text(venue['city']).isEmpty ? 'غير محدد' : text(venue['city'])),
                    InfoRow('السعة', 'حتى ${venue['capacity']} ضيف'),
                    InfoRow('وقت الدخول', text(venue['booking_start']).isEmpty ? '—' : text(venue['booking_start'])),
                    InfoRow('وقت الخروج', text(venue['booking_end']).isEmpty ? '—' : text(venue['booking_end'])),
                  ]),
                  const SectionTitle('المرافق والتجهيزات'),
                  if (features.isEmpty)
                    const Text('لم تُضف مرافق أو تجهيزات بعد.', style: TextStyle(color: muted))
                  else
                    Wrap(spacing: 8, runSpacing: 8, children: [for (final feature in features) Chip(label: Text(feature))]),
                  const SectionTitle('الباقات والأسعار'),
                  if (packages.isEmpty)
                    Card(child: ListTile(title: const Text('الباقة الأساسية'), trailing: Text(money(venue['price'], currency))))
                  else
                    for (final item in packages)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Card(
                          child: ListTile(
                            title: Text(text(item['name']), style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text((item['includes'] as List? ?? const []).isEmpty
                                ? 'لم تُحدد محتويات الباقة.'
                                : (item['includes'] as List).join(' · ')),
                            trailing: Text(money(item['price'], currency), style: const TextStyle(color: brand, fontWeight: FontWeight.w800)),
                          ),
                        ),
                      ),
                  const Text('السعر النهائي والضريبة يظهران قبل إرسال طلب الحجز.', style: TextStyle(color: muted, fontSize: 12)),
                  const SectionTitle('التقويم والتوفر'),
                  _AvailabilityCalendar(api: state.api, venueId: text(venue['id'])),
                  const SectionTitle('خيارات الدفع والتأمين'),
                  _Block(children: [
                    Wrap(spacing: 6, runSpacing: 6, children: [
                      for (final method in payments)
                        Chip(label: Text(method), backgroundColor: goldSoft, side: BorderSide.none),
                    ]),
                    const SizedBox(height: 6),
                    InfoRow('مبلغ التأمين', deposit > 0 ? money(deposit, currency) : 'غير مطلوب'),
                    Text(
                      state.liveCard ? 'الدفع بعد موافقة القاعة، بالبطاقة عبر ثواني أو بالتحويل البنكي.' : 'خيارات الدفع تجريبية ولا تخصم أموالًا حقيقية.',
                      style: const TextStyle(color: muted, fontSize: 12),
                    ),
                    const Divider(height: 20),
                    const Text('معلومات التقسيط', style: TextStyle(fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    Text(
                      text(venue['installment_details']).isEmpty ? 'لم يحدد مدير القاعة معلومات عن التقسيط.' : text(venue['installment_details']),
                      style: TextStyle(color: text(venue['installment_details']).isEmpty ? muted : ink),
                    ),
                  ]),
                  const SectionTitle('السياسات'),
                  _Block(children: [
                    Text(text(venue['policies']).isEmpty ? 'لم تُضف سياسات خاصة بهذه القاعة.' : text(venue['policies']),
                        style: TextStyle(color: text(venue['policies']).isEmpty ? muted : ink)),
                    for (final row in policyRows) InfoRow(row.key, row.value),
                    const Divider(height: 20),
                    const Text('الإلغاء', style: TextStyle(fontWeight: FontWeight.w800)),
                    Text(cancellation),
                    const SizedBox(height: 8),
                    const Text('تعديل الحجز', style: TextStyle(fontWeight: FontWeight.w800)),
                    Text(text(venue['change_policy']).isEmpty
                        ? 'لم تُحدد سياسة مستقلة لتعديل الحجز؛ راجع القاعة قبل إرسال الطلب.'
                        : text(venue['change_policy'])),
                  ]),
                  const SectionTitle('تقييمات وآراء العملاء'),
                  _Reviews(api: state.api, venueId: text(venue['id'])),
                  const SectionTitle('قاعات مشابهة'),
                  if (similar.isEmpty) const Text('لا توجد قاعات مشابهة متاحة حاليًا.', style: TextStyle(color: muted)),
                  for (final item in similar.take(3))
                    Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      clipBehavior: Clip.antiAlias,
                      child: ListTile(
                        leading: SizedBox(
                          width: 64,
                          child: ClipRRect(borderRadius: BorderRadius.circular(8), child: NetImage(state.api, text(item['image']), height: 52)),
                        ),
                        title: Text(text(item['name']), style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text('${item['city']} · ${money(item['price'], item['currency'])}'),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => Navigator.pushReplacement(
                          context,
                          MaterialPageRoute(builder: (_) => VenueDetailPage(state: state, venueId: text(item['id']))),
                        ),
                      ),
                    ),
                ]),
              ),
            ],
          ),
          bottomNavigationBar: own
              ? null
              : SafeArea(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: FilledButton(
                      onPressed: () async {
                        if (!await requireAccount(context, state) || !context.mounted) return;
                        await Navigator.push(context, MaterialPageRoute(builder: (_) => BookVenuePage(state: state, venue: venue)));
                      },
                      child: const Text('احجز الآن'),
                    ),
                  ),
                ),
        );
      },
    );
  }

  Future<void> _share(BuildContext context, Map<String, dynamic> venue) async {
    final url = '$apiBaseUrl/venues/${Uri.encodeComponent(text(venue['id']))}';
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(
            leading: const Icon(Icons.link, color: brand),
            title: const Text('نسخ رابط القاعة'),
            onTap: () async {
              await Clipboard.setData(ClipboardData(text: url));
              if (sheet.mounted) Navigator.pop(sheet);
              state.onMessage?.call('نُسخ رابط القاعة.');
            },
          ),
          ListTile(
            leading: const Icon(Icons.chat_outlined, color: good),
            title: const Text('مشاركة عبر واتساب'),
            onTap: () {
              Navigator.pop(sheet);
              launchUrl(Uri.parse('https://wa.me/?text=${Uri.encodeComponent('${venue['name']}\n$url')}'),
                  mode: LaunchMode.externalApplication);
            },
          ),
        ]),
      ),
    );
  }
}

class _Block extends StatelessWidget {
  const _Block({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
        ),
      );
}

class PhotoGallery extends StatefulWidget {
  const PhotoGallery({super.key, required this.api, required this.images, this.emptyText = 'لم يضف المالك صورًا بعد.'});

  final OnsApi api;
  final List<String> images;
  final String emptyText;

  @override
  State<PhotoGallery> createState() => _GalleryState();
}

class _GalleryState extends State<PhotoGallery> {
  final _pages = PageController();
  int _index = 0;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.images.isEmpty) {
      return Column(children: [
        NetImage(widget.api, null, height: 230),
        Padding(padding: const EdgeInsets.all(8), child: Text(widget.emptyText, style: const TextStyle(color: muted))),
      ]);
    }
    return Column(children: [
      SizedBox(
        height: 240,
        child: Stack(children: [
          PageView(
            controller: _pages,
            onPageChanged: (index) => setState(() => _index = index),
            children: [for (final image in widget.images) NetImage(widget.api, image, height: 240)],
          ),
          Positioned(
            bottom: 10,
            left: 12,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
              decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(12)),
              child: Text('${_index + 1} / ${widget.images.length}', style: const TextStyle(color: Colors.white, fontSize: 12)),
            ),
          ),
        ]),
      ),
      if (widget.images.length > 1)
        SizedBox(
          height: 66,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            itemCount: widget.images.length,
            separatorBuilder: (_, __) => const SizedBox(width: 8),
            itemBuilder: (context, index) => GestureDetector(
              onTap: () => _pages.animateToPage(index, duration: const Duration(milliseconds: 250), curve: Curves.easeOut),
              child: Container(
                width: 72,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: index == _index ? brand : line, width: 2),
                ),
                clipBehavior: Clip.antiAlias,
                child: NetImage(widget.api, widget.images[index], height: 58),
              ),
            ),
          ),
        ),
    ]);
  }
}

/// The venue's availability for a month: booked or closed days in red, open days in green.
class _AvailabilityCalendar extends StatefulWidget {
  const _AvailabilityCalendar({required this.api, required this.venueId});

  final OnsApi api;
  final String venueId;

  @override
  State<_AvailabilityCalendar> createState() => _AvailabilityCalendarState();
}

class _AvailabilityCalendarState extends State<_AvailabilityCalendar> {
  late DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);
  Set<String> _unavailable = {};
  String _status = 'loading';

  String get _key => '${_month.year.toString().padLeft(4, '0')}-${_month.month.toString().padLeft(2, '0')}';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final key = _key;
    setState(() => _status = 'loading');
    try {
      final result = await widget.api.get('/api/venues/${Uri.encodeComponent(widget.venueId)}/availability?month=$key');
      if (!mounted || key != _key) return;
      setState(() {
        _unavailable = (result['unavailableDates'] as List? ?? const []).map((date) => '$date').toSet();
        _status = 'loaded';
      });
    } catch (_) {
      if (mounted && key == _key) setState(() => _status = 'error');
    }
  }

  void _shift(int months) {
    _month = DateTime(_month.year, _month.month + months);
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final canGoBack = _month.isAfter(DateTime(now.year, now.month));
    final tomorrow = isoDate(now.add(const Duration(days: 1)));
    const days = ['سبت', 'أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];
    final offset = (DateTime(_month.year, _month.month).weekday + 1) % 7;
    final count = DateTime(_month.year, _month.month + 1, 0).day;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(children: [
          Row(children: [
            IconButton(tooltip: tr('الشهر السابق'), onPressed: canGoBack ? () => _shift(-1) : null, icon: const Icon(Icons.chevron_right)),
            Expanded(child: Text(intlMonth(_month), textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800))),
            IconButton(tooltip: tr('الشهر التالي'), onPressed: () => _shift(1), icon: const Icon(Icons.chevron_left)),
          ]),
          if (_status == 'loading') const Padding(padding: EdgeInsets.all(20), child: Text('جارٍ تحميل تواريخ التوفر…', style: TextStyle(color: muted))),
          if (_status == 'error')
            Padding(
              padding: const EdgeInsets.all(12),
              child: Column(children: [
                const Text('تعذر تحميل التوفر. أعد المحاولة.', style: TextStyle(color: bad)),
                TextButton(onPressed: _load, child: const Text('إعادة المحاولة')),
              ]),
            ),
          if (_status == 'loaded') ...[
            GridView.count(
              crossAxisCount: 7,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              childAspectRatio: 0.85,
              children: [
                for (final day in days) Center(child: Text(day, style: const TextStyle(color: muted, fontSize: 11))),
                for (var index = 0; index < offset; index++) const SizedBox.shrink(),
                for (var day = 1; day <= count; day++)
                  Builder(builder: (context) {
                    final date = isoDate(DateTime(_month.year, _month.month, day));
                    final booked = _unavailable.contains(date);
                    final past = date.compareTo(tomorrow) < 0;
                    final color = booked ? const Color(0xFFF7E3E1) : past ? const Color(0xFFF2EFEF) : const Color(0xFFE3F2EC);
                    final ink = booked ? bad : past ? muted : good;
                    return Container(
                      margin: const EdgeInsets.all(2),
                      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(8)),
                      child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                        Text('$day', style: TextStyle(color: ink, fontWeight: FontWeight.w700)),
                        Text(booked ? 'محجوز' : past ? '—' : 'متاح', style: TextStyle(color: ink, fontSize: 9)),
                      ]),
                    );
                  }),
              ],
            ),
            const SizedBox(height: 6),
            const Text('الأيام المتاحة للحجز مميزة باللون الأخضر.', style: TextStyle(color: muted, fontSize: 12)),
          ],
        ]),
      ),
    );
  }
}

class _Reviews extends StatefulWidget {
  const _Reviews({required this.api, required this.venueId});

  final OnsApi api;
  final String venueId;

  @override
  State<_Reviews> createState() => _ReviewsState();
}

class _ReviewsState extends State<_Reviews> {
  late Future<List<Map<String, dynamic>>> _reviews = _load();

  Future<List<Map<String, dynamic>>> _load() async {
    final result = await widget.api.get('/api/venues/${Uri.encodeComponent(widget.venueId)}/reviews');
    return listOf(result['reviews']);
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<List<Map<String, dynamic>>>(
        future: _reviews,
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return Row(children: [
              const Text('تعذر تحميل التقييمات.', style: TextStyle(color: bad)),
              TextButton(onPressed: () => setState(() => _reviews = _load()), child: const Text('إعادة المحاولة')),
            ]);
          }
          if (!snapshot.hasData) return const Text('جارٍ تحميل آراء العملاء…', style: TextStyle(color: muted));
          final reviews = snapshot.data!;
          if (reviews.isEmpty) return const Text('لا توجد تعليقات مكتوبة لهذه القاعة بعد.', style: TextStyle(color: muted));
          return Column(children: [
            for (final review in reviews)
              Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Text('★ ${numberOf(review['rating']).toStringAsFixed(0)}/5', style: const TextStyle(color: gold, fontWeight: FontWeight.w800)),
                      const Spacer(),
                      Text(dateLabel(review['created_at']), style: const TextStyle(color: muted, fontSize: 11)),
                    ]),
                    const SizedBox(height: 4),
                    Text(text(review['message']).isEmpty ? 'قيّم العميل تجربته دون إضافة تعليق.' : text(review['message']),
                        style: TextStyle(color: text(review['message']).isEmpty ? muted : ink)),
                    if (review['criteria'] is Map)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Wrap(spacing: 6, runSpacing: 4, children: [
                          for (final entry in (review['criteria'] as Map).entries)
                            if (entry.value is num)
                              Text('${_reviewCriteria[entry.key] ?? entry.key} ${entry.value}/5', style: const TextStyle(color: muted, fontSize: 12)),
                        ]),
                      ),
                  ]),
                ),
              ),
          ]);
        },
      );
}
