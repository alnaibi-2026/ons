import 'dart:math' as math;

import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'widgets.dart';

/// Wilayat centres, as on the website (app-venues.js); venues are shown there until a booking is confirmed.
const venueCityCenters = {
  'مسقط': (23.588, 58.383),
  'مطرح': (23.617, 58.565),
  'السيب': (23.67, 58.189),
  'بوشر': (23.554, 58.4),
  'العامرات': (23.524, 58.499),
  'قريات': (23.264, 58.921),
  'صلالة': (17.015, 54.092),
  'طاقة': (17.037, 54.399),
  'مرباط': (16.99, 54.69),
  'خصب': (26.18, 56.248),
  'دبا': (25.617, 56.267),
  'البريمي': (24.25, 55.79),
  'نزوى': (22.933, 57.533),
  'بهلاء': (22.964, 57.298),
  'سمائل': (23.303, 57.98),
  'إزكي': (22.933, 57.766),
  'أدم': (22.383, 57.527),
  'صحار': (24.342, 56.73),
  'شناص': (24.746, 56.467),
  'صحم': (24.172, 56.889),
  'الخابورة': (23.983, 57.094),
  'السويق': (23.849, 57.439),
  'الرستاق': (23.391, 57.424),
  'بركاء': (23.707, 57.886),
  'المصنعة': (23.78, 57.64),
  'نخل': (23.395, 57.829),
  'إبراء': (22.691, 58.533),
  'بدية': (22.45, 58.8),
  'صور': (22.567, 59.529),
  'عبري': (23.226, 56.516),
  'هيماء': (19.959, 56.276),
  'الدقم': (19.66, 57.7),
};

const venueGovernorateCenters = {
  'محافظة مسقط': (23.588, 58.383),
  'محافظة ظفار': (17.015, 54.092),
  'محافظة مسندم': (26.18, 56.248),
  'محافظة البريمي': (24.25, 55.79),
  'محافظة الداخلية': (22.933, 57.533),
  'محافظة شمال الباطنة': (24.342, 56.73),
  'محافظة جنوب الباطنة': (23.391, 57.424),
  'محافظة شمال الشرقية': (22.691, 58.533),
  'محافظة جنوب الشرقية': (22.567, 59.529),
  'محافظة الظاهرة': (23.226, 56.516),
  'محافظة الوسطى': (19.959, 56.276),
};

/// A point drawn on [OsmMap].
class MapMarker {
  const MapMarker(this.latitude, this.longitude, this.child, {this.size = const Size(44, 44)});

  final double latitude;
  final double longitude;
  final Widget child;
  final Size size;
}

const _tile = 256.0;

double _world(int zoom) => _tile * math.pow(2, zoom);

Offset projectPoint(double latitude, double longitude, int zoom) {
  final sine = math.sin(latitude.clamp(-85.05112878, 85.05112878) * math.pi / 180);
  return Offset((longitude + 180) / 360 * _world(zoom), (0.5 - math.log((1 + sine) / (1 - sine)) / (4 * math.pi)) * _world(zoom));
}

(double, double) unprojectPoint(Offset point, int zoom) {
  final world = _world(zoom);
  final n = math.pi * (1 - 2 * point.dy / world);
  final latitude = math.atan((math.exp(n) - math.exp(-n)) / 2) * 180 / math.pi;
  return (latitude.clamp(-85.0, 85.0), (point.dx / world * 360 - 180 + 540) % 360 - 180);
}

/// The closest zoom (up to [maxZoom]) at which every point fits in [size], with some margin.
int fittingZoom(List<(double, double)> points, Size size, {int maxZoom = 12, int minZoom = 5}) {
  for (var zoom = maxZoom; zoom > minZoom; zoom--) {
    final projected = points.map((point) => projectPoint(point.$1, point.$2, zoom)).toList();
    final width = projected.map((p) => p.dx).reduce(math.max) - projected.map((p) => p.dx).reduce(math.min);
    final height = projected.map((p) => p.dy).reduce(math.max) - projected.map((p) => p.dy).reduce(math.min);
    if (width < size.width - 80 && height < size.height - 80) return zoom;
  }
  return minZoom;
}

/// A small OpenStreetMap view without any map package: tiles in a stack, dragged with a finger,
/// zoomed with the + and − buttons. The parent keeps the centre and zoom.
class OsmMap extends StatelessWidget {
  const OsmMap({
    super.key,
    required this.center,
    required this.zoom,
    required this.onMove,
    required this.onZoom,
    this.markers = const [],
    this.centerPin = false,
  });

  final (double, double) center;
  final int zoom;
  final ValueChanged<(double, double)> onMove;
  final ValueChanged<int> onZoom;
  final List<MapMarker> markers;
  final bool centerPin;

  @override
  Widget build(BuildContext context) => Directionality(
        textDirection: TextDirection.ltr,
        child: LayoutBuilder(builder: (context, size) {
          final middle = projectPoint(center.$1, center.$2, zoom);
          final left = middle.dx - size.maxWidth / 2;
          final top = middle.dy - size.maxHeight / 2;
          final count = 1 << zoom;
          final tiles = <Widget>[];
          for (var y = math.max(0, (top / _tile).floor()); y <= math.min(count - 1, ((top + size.maxHeight) / _tile).floor()); y++) {
            for (var x = (left / _tile).floor(); x <= ((left + size.maxWidth) / _tile).floor(); x++) {
              tiles.add(Positioned(
                left: x * _tile - left,
                top: y * _tile - top,
                width: _tile,
                height: _tile,
                child: Image.network(
                  'https://tile.openstreetmap.org/$zoom/${((x % count) + count) % count}/$y.png',
                  headers: const {'User-Agent': 'OnsApp/1.0 (+https://ons-booking.com)'},
                  gaplessPlayback: true,
                  errorBuilder: (context, error, stack) => const ColoredBox(color: canvas),
                ),
              ));
            }
          }
          return GestureDetector(
            onPanUpdate: (details) => onMove(unprojectPoint(middle - details.delta, zoom)),
            child: ClipRect(
              child: Stack(children: [
                const Positioned.fill(child: ColoredBox(color: canvas)),
                ...tiles,
                for (final marker in markers)
                  Positioned(
                    left: projectPoint(marker.latitude, marker.longitude, zoom).dx - left - marker.size.width / 2,
                    top: projectPoint(marker.latitude, marker.longitude, zoom).dy - top - marker.size.height / 2,
                    width: marker.size.width,
                    height: marker.size.height,
                    child: marker.child,
                  ),
                if (centerPin)
                  const Center(child: Padding(padding: EdgeInsets.only(bottom: 36), child: Icon(Icons.location_on, size: 44, color: brand))),
                Positioned(
                  right: 12,
                  bottom: 12,
                  child: Column(children: [
                    FloatingActionButton.small(heroTag: 'zoom-in', onPressed: zoom < 18 ? () => onZoom(zoom + 1) : null, child: const Icon(Icons.add)),
                    const SizedBox(height: 8),
                    FloatingActionButton.small(heroTag: 'zoom-out', onPressed: zoom > 5 ? () => onZoom(zoom - 1) : null, child: const Icon(Icons.remove)),
                  ]),
                ),
                const Positioned(left: 6, bottom: 4, child: Text('© OpenStreetMap', style: TextStyle(fontSize: 10, color: muted))),
              ]),
            ),
          );
        }),
      );
}

/// Every venue in the list on a map, grouped at its wilaya's centre; tapping a group lists its venues.
class VenuesMapPage extends StatefulWidget {
  const VenuesMapPage({super.key, required this.venues, required this.openVenue});

  final List<Map<String, dynamic>> venues;
  final void Function(BuildContext context, Map<String, dynamic> venue) openVenue;

  @override
  State<VenuesMapPage> createState() => _VenuesMapPageState();
}

class _VenuesMapPageState extends State<VenuesMapPage> {
  late final List<(String, (double, double), List<Map<String, dynamic>>)> _groups = _group();
  (double, double)? _center;
  int? _zoom;
  String _selected = '';

  List<(String, (double, double), List<Map<String, dynamic>>)> _group() {
    final groups = <String, ((double, double), List<Map<String, dynamic>>)>{};
    for (final venue in widget.venues) {
      final city = '${venue['city'] ?? ''}';
      final governorate = '${venue['governorate'] ?? ''}';
      final label = venueCityCenters.containsKey(city) ? city : governorate;
      final center = venueCityCenters[city] ?? venueGovernorateCenters[governorate];
      if (center == null) continue;
      groups.putIfAbsent(label, () => (center, <Map<String, dynamic>>[])).$2.add(venue);
    }
    return [for (final entry in groups.entries) (entry.key, entry.value.$1, entry.value.$2)];
  }

  @override
  Widget build(BuildContext context) {
    final selected = _groups.where((group) => group.$1 == _selected).firstOrNull;
    return Scaffold(
      appBar: AppBar(title: const Text('القاعات على الخريطة')),
      body: _groups.isEmpty
          ? const Center(child: Text('لا توجد قاعات لعرضها على الخريطة.'))
          : Column(children: [
              const Padding(
                padding: EdgeInsets.fromLTRB(16, 10, 16, 8),
                child: Text('تظهر القاعات عند مركز الولاية. يظهر الموقع الدقيق بعد تأكيد الحجز.', style: TextStyle(color: muted, fontSize: 12)),
              ),
              Expanded(
                flex: 3,
                child: LayoutBuilder(builder: (context, size) {
                  final points = [for (final group in _groups) group.$2];
                  _zoom ??= fittingZoom(points, Size(size.maxWidth, size.maxHeight));
                  _center ??= (
                    points.map((point) => point.$1).reduce((a, b) => a + b) / points.length,
                    points.map((point) => point.$2).reduce((a, b) => a + b) / points.length,
                  );
                  return OsmMap(
                    center: _center!,
                    zoom: _zoom!,
                    onMove: (center) => setState(() => _center = center),
                    onZoom: (zoom) => setState(() => _zoom = zoom),
                    markers: [
                      for (final group in _groups)
                        MapMarker(
                          group.$2.$1,
                          group.$2.$2,
                          GestureDetector(
                            onTap: () => setState(() => _selected = group.$1),
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                color: group.$1 == _selected ? gold : brand,
                                shape: BoxShape.circle,
                                border: Border.all(color: Colors.white, width: 2),
                                boxShadow: const [BoxShadow(color: Colors.black26, blurRadius: 4)],
                              ),
                              child: Center(
                                child: Text('${group.$3.length}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                              ),
                            ),
                          ),
                        ),
                    ],
                  );
                }),
              ),
              Expanded(
                flex: 2,
                child: selected == null
                    ? const Center(child: Text('اختر ولاية لعرض قاعاتها.', style: TextStyle(color: muted)))
                    : ListView(padding: const EdgeInsets.all(12), children: [
                        Text(selected.$1, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                        for (final venue in selected.$3)
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.apartment_outlined, color: brand),
                            title: Text('${venue['name'] ?? ''}'),
                            subtitle: Text('${venue['type'] ?? ''}'),
                            trailing: const Icon(Icons.chevron_left),
                            onTap: () => widget.openVenue(context, venue),
                          ),
                      ]),
              ),
            ]),
    );
  }
}
