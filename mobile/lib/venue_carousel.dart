import 'dart:async';

import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';
import 'app_state.dart';
import 'customer_screens.dart';
import 'format.dart';
import 'venue_detail.dart';
import 'widgets.dart';

/// Fades a home section in and lifts it into place when it is first built.
class FadeSlideIn extends StatelessWidget {
  const FadeSlideIn({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: const Duration(milliseconds: 500),
        curve: Curves.easeOutCubic,
        builder: (context, value, child) => Opacity(
          opacity: value,
          child: Transform.translate(offset: Offset(0, 24 * (1 - value)), child: child),
        ),
        child: child,
      );
}

/// A home section title with a gold accent and an optional "view all" link.
class SectionHeader extends StatelessWidget {
  const SectionHeader({super.key, required this.title, this.detail = '', this.onMore});

  final String title;
  final String detail;
  final VoidCallback? onMore;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 18, bottom: 10),
        child: Row(children: [
          Container(
            width: 4,
            height: 36,
            decoration: BoxDecoration(
              gradient: const LinearGradient(colors: [gold, brand], begin: Alignment.topCenter, end: Alignment.bottomCenter),
              borderRadius: BorderRadius.circular(4),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: ink)),
              if (detail.isNotEmpty) Text(detail, style: const TextStyle(color: muted, fontSize: 12)),
            ]),
          ),
          if (onMore != null)
            TextButton(
              onPressed: onMore,
              style: TextButton.styleFrom(foregroundColor: brand),
              child: const Text('عرض الكل'),
            ),
        ]),
      );
}

/// A horizontal strip of venues that slides on by itself and pauses while the user swipes it.
class VenueCarousel extends StatelessWidget {
  const VenueCarousel({
    super.key,
    required this.state,
    required this.venues,
    this.height = 260,
    this.fraction = 0.84,
    this.compact = false,
    this.interval = const Duration(seconds: 4),
  });

  final AppState state;
  final List<Map<String, dynamic>> venues;
  final double height;
  final double fraction;
  final bool compact;
  final Duration interval;

  @override
  Widget build(BuildContext context) => AutoCarousel(
        count: venues.length,
        height: height,
        fraction: fraction,
        interval: interval,
        itemBuilder: (context, index) => VenueSlide(state: state, venue: venues[index], compact: compact),
      );
}

/// Any strip of cards that slides on by itself: one card every [interval], back to the first after the last.
/// It stays still on a hidden tab, when the phone asks for less motion, and for a while after the user swipes.
class AutoCarousel extends StatefulWidget {
  const AutoCarousel({
    super.key,
    required this.count,
    required this.itemBuilder,
    this.height = 260,
    this.fraction = 0.84,
    this.interval = const Duration(seconds: 4),
  });

  final int count;
  final IndexedWidgetBuilder itemBuilder;
  final double height;
  final double fraction;
  final Duration interval;

  @override
  State<AutoCarousel> createState() => _AutoCarouselState();
}

class _AutoCarouselState extends State<AutoCarousel> {
  late final PageController _controller;
  Timer? _timer;
  DateTime _pausedUntil = DateTime(0);
  int _page = 0;

  int get _count => widget.count;

  @override
  void initState() {
    super.initState();
    _controller = PageController(viewportFraction: widget.fraction);
    _start();
  }

  @override
  void didUpdateWidget(AutoCarousel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.count == _count) return;
    _page = 0;
    if (_controller.hasClients) _controller.jumpToPage(0);
    _start();
  }

  void _start() {
    _timer?.cancel();
    if (_count > 1) _timer = Timer.periodic(widget.interval, (_) => _advance());
  }

  void _advance() {
    if (!mounted || !_controller.hasClients) return;
    if (!TickerMode.valuesOf(context).enabled || MediaQuery.of(context).disableAnimations) return;
    if (DateTime.now().isBefore(_pausedUntil) || _controller.position.isScrollingNotifier.value) return;
    final next = _page + 1 >= _count ? 0 : _page + 1;
    _controller.animateToPage(next, duration: Duration(milliseconds: next == 0 ? 900 : 650), curve: Curves.easeInOutCubic);
  }

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_count == 0) return const SizedBox.shrink();
    if (_count == 1) return SizedBox(height: widget.height, child: widget.itemBuilder(context, 0));
    final current = _page.clamp(0, _count - 1);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SizedBox(
        height: widget.height,
        child: NotificationListener<ScrollStartNotification>(
          onNotification: (notification) {
            if (notification.dragDetails != null) _pausedUntil = DateTime.now().add(const Duration(seconds: 8));
            return false;
          },
          child: PageView.builder(
            controller: _controller,
            itemCount: _count,
            padEnds: false,
            onPageChanged: (page) => setState(() => _page = page),
            itemBuilder: (context, index) => AnimatedBuilder(
              animation: _controller,
              builder: (context, child) {
                var page = _page.toDouble();
                if (_controller.hasClients && _controller.position.haveDimensions) page = _controller.page ?? page;
                final distance = (page - index).abs().clamp(0.0, 1.0);
                return Transform.scale(
                  scale: 1 - distance * 0.08,
                  child: Opacity(opacity: 1 - distance * 0.3, child: child),
                );
              },
              child: Padding(padding: const EdgeInsets.symmetric(horizontal: 5), child: widget.itemBuilder(context, index)),
            ),
          ),
        ),
      ),
      const SizedBox(height: 10),
      if (_count <= 8)
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          for (var dot = 0; dot < _count; dot++)
            AnimatedContainer(
              duration: const Duration(milliseconds: 300),
              margin: const EdgeInsets.symmetric(horizontal: 3),
              width: dot == current ? 20 : 7,
              height: 7,
              decoration: BoxDecoration(color: dot == current ? brand : line, borderRadius: BorderRadius.circular(7)),
            ),
        ])
      else
        Text('${current + 1} / $_count', textAlign: TextAlign.center, style: const TextStyle(color: muted, fontSize: 12)),
    ]);
  }
}

/// One venue as a full picture card, with its name and price laid over the picture.
class VenueSlide extends StatelessWidget {
  const VenueSlide({super.key, required this.state, required this.venue, this.compact = false});

  final AppState state;
  final Map<String, dynamic> venue;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final id = text(venue['id']);
    final favorite = state.favorites.contains(venue['id']);
    final compared = state.compareIds.contains(id);
    final today = isoDate(DateTime.now());
    final expires = text(venue['offer_expires_at']);
    final offer = expires.isEmpty || expires.compareTo(today) >= 0 ? text(venue['offer_title']) : '';
    final rating = numberOf(venue['rating']);
    return Material(
      color: brandDeep,
      elevation: 3,
      shadowColor: brand.withValues(alpha: 0.35),
      borderRadius: BorderRadius.circular(20),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => VenueDetailPage(state: state, venueId: id))),
        child: Stack(children: [
          Positioned.fill(child: NetImage(state.api, text(venue['image']), height: double.infinity)),
          const Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  stops: [0.3, 1],
                  colors: [Colors.transparent, Color(0xE6230712)],
                ),
              ),
            ),
          ),
          PositionedDirectional(
            top: 10,
            start: 10,
            end: compact ? 10 : 56,
            child: Wrap(spacing: 6, runSpacing: 6, children: [
              if (venue['is_featured'] == true || venue['is_featured'] == 1) const _Tag('مميزة', Icons.workspace_premium_rounded, gold, brandDeep),
              if (offer.isNotEmpty && !compact) _Tag(offer, Icons.local_offer_rounded, bad, Colors.white),
              if (venue['instant_booking'] == true && !compact) const _Tag('تأكيد فوري', Icons.bolt_rounded, Color(0xFFE8F6EE), Color(0xFF17623A)),
            ]),
          ),
          if (!compact)
            PositionedDirectional(
              top: 8,
              end: 8,
              child: Column(children: [
                _RoundButton(
                  tooltip: favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة',
                  icon: favorite ? Icons.favorite : Icons.favorite_border,
                  color: favorite ? brand : ink,
                  onPressed: () async {
                    if (!await requireAccount(context, state)) return;
                    await state.act(() => state.api.post('/api/venues/${Uri.encodeComponent(id)}/favorite', {'favorite': !favorite}));
                  },
                ),
                const SizedBox(height: 6),
                _RoundButton(
                  tooltip: compared ? 'إزالة من المقارنة' : 'إضافة إلى المقارنة',
                  icon: Icons.compare_arrows_rounded,
                  color: compared ? gold : ink,
                  onPressed: () => state.toggleCompare(id),
                ),
              ]),
            ),
          PositionedDirectional(
            start: 14,
            end: 14,
            bottom: compact ? 10 : 14,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              Text(text(venue['name']),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: Colors.white, fontSize: compact ? 15 : 19, fontWeight: FontWeight.w800)),
              const SizedBox(height: 2),
              Row(children: [
                const Icon(Icons.place_outlined, color: Colors.white70, size: 15),
                const SizedBox(width: 3),
                Expanded(
                  child: Text(compact ? text(venue['city']) : '${venue['city']} · حتى ${venue['capacity']} ضيف',
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
                ),
              ]),
              SizedBox(height: compact ? 6 : 8),
              Row(children: [
                Container(
                  padding: EdgeInsets.symmetric(horizontal: compact ? 8 : 10, vertical: 4),
                  decoration: BoxDecoration(color: gold, borderRadius: BorderRadius.circular(999)),
                  child: Text('من ${money(venue['price'], venue['currency'])}',
                      style: TextStyle(color: brandDeep, fontWeight: FontWeight.w800, fontSize: compact ? 11.5 : 13)),
                ),
                const Spacer(),
                if (rating > 0) ...[
                  const Icon(Icons.star_rounded, color: gold, size: 18),
                  Text(rating.toStringAsFixed(1), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                ],
              ]),
            ]),
          ),
        ]),
      ),
    );
  }
}

class _Tag extends StatelessWidget {
  const _Tag(this.label, this.icon, this.background, this.foreground);

  final String label;
  final IconData icon;
  final Color background;
  final Color foreground;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(999)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 14, color: foreground),
          const SizedBox(width: 3),
          Flexible(
            child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: foreground, fontSize: 11.5, fontWeight: FontWeight.w800)),
          ),
        ]),
      );
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({required this.tooltip, required this.icon, required this.color, required this.onPressed});

  final String tooltip;
  final IconData icon;
  final Color color;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Material(
        color: Colors.white.withValues(alpha: 0.92),
        shape: const CircleBorder(),
        child: IconButton(
          tooltip: tooltip,
          visualDensity: VisualDensity.compact,
          icon: Icon(icon, color: color, size: 20),
          onPressed: onPressed,
        ),
      );
}

/// Every venue of one home group, listed one under the other.
class VenueGroupPage extends StatelessWidget {
  const VenueGroupPage({super.key, required this.state, required this.title, required this.venues});

  final AppState state;
  final String title;
  final List<Map<String, dynamic>> venues;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title)),
        body: ListenableBuilder(
          listenable: state,
          builder: (context, _) {
            final favorites = state.favorites.toSet();
            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: venues.length,
              separatorBuilder: (context, index) => const SizedBox(height: 14),
              itemBuilder: (context, index) => VenueCard(state: state, venue: venues[index], favorite: favorites.contains(venues[index]['id'])),
            );
          },
        ),
      );
}
