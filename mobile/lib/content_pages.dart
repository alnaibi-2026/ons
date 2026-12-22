import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'app_state.dart';
import 'format.dart';
import 'venue_detail.dart';
import 'widgets.dart';

const _faqCategories = <(String, String)>[
  ('general', 'عام'),
  ('booking', 'الحجز والدفع'),
  ('owners', 'أصحاب القاعات'),
  ('providers', 'مقدمو الخدمات'),
];

const _highlightIcons = <String, IconData>{
  'tag': Icons.sell_outlined,
  'calendar': Icons.event_available_outlined,
  'shield': Icons.verified_user_outlined,
  'star': Icons.star_outline_rounded,
  'users': Icons.groups_outlined,
  'heart': Icons.favorite_border,
  'check': Icons.check_circle_outline,
  'support': Icons.support_agent,
};

List<Map<String, dynamic>> _faqs(AppState state) => listOf(state.data['faqs']).where((item) => item['active'] != false).toList();
List<Map<String, dynamic>> _posts(AppState state) => listOf(state.data['blogPosts']).where((item) => item['status'] == 'published').toList();

Widget _heading(String title, {String detail = '', VoidCallback? onMore, String more = ''}) => Padding(
      padding: const EdgeInsets.only(top: 18, bottom: 10),
      child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: ink)),
            if (detail.isNotEmpty) Text(detail, style: const TextStyle(color: muted, fontSize: 12)),
          ]),
        ),
        if (onMore != null) TextButton(onPressed: onMore, child: Text(more)),
      ]),
    );

/// The content sections at the bottom of the search tab: why Ons, latest venues, blog and questions.
/// The home page sections in the default order; the admin reorders, renames and hides them.
const _homeDefaults = <(String, String, String, int)>[
  ('ads', 'إعلانات القاعات المعتمدة', 'تظهر هنا الإعلانات المعتمدة والفعّالة فقط.', 0),
  ('featured', 'قاعات مميزة', 'اختيارات مميزة من إدارة أنس.', 0),
  ('luxury', 'قاعات فاخرة', 'قصور وقاعات بتصنيف فاخر.', 0),
  ('offers', 'قاعات بها عروض', 'عروض سارية من أصحاب القاعات.', 0),
  ('newest', 'أحدث القاعات', 'أحدث القاعات المضافة إلى أنس.', 0),
  ('why', 'لماذا الحجز من أنس؟', '', 0),
  ('latest', 'أحدث الإضافات', 'قاعات انضمت مؤخرًا إلى أنس.', 4),
  ('governorates', 'تصفح حسب المحافظة', 'قاعات كل محافظة في صفحة واحدة.', 0),
  ('blog', 'من المدونة', 'نصائح لتنظيم مناسبتك.', 3),
  ('faq', 'الأسئلة الشائعة', '', 5),
  ('trust', 'كيف تحجز بثقة؟', '', 0),
];

/// The home sections as the admin arranged them (admin → home page sections).
List<Map<String, dynamic>> homeLayoutSections(AppState state) {
  final layout = state.data['homeLayout'];
  final saved = layout is Map ? listOf(layout['sections']) : <Map<String, dynamic>>[];
  if (saved.isNotEmpty) return saved;
  return [
    for (final (key, title, description, limit) in _homeDefaults)
      {'key': key, 'visible': true, 'title': title, 'description': description, 'limit': limit},
  ];
}

Map<String, dynamic> homeSection(AppState state, String key) =>
    homeLayoutSections(state).firstWhere((section) => section['key'] == key, orElse: () => {'key': key, 'visible': true, 'title': '', 'description': ''});

/// The admin's text, in English when English is chosen and the admin wrote it.
String homeText(Map? item, String field) {
  final english = text(item?['${field}_en']);
  return isEnglish && english.isNotEmpty ? english : text(item?[field]);
}

/// One content section of the home page (why, latest, blog or faq); venue lists are drawn by the discovery page.
class HomeContentSection extends StatelessWidget {
  const HomeContentSection({super.key, required this.state, required this.section});

  final AppState state;
  final Map<String, dynamic> section;

  @override
  Widget build(BuildContext context) {
    final key = text(section['key']);
    final limit = (section['limit'] as num?)?.toInt() ?? 0;
    final title = homeText(section, 'title');
    final detail = homeText(section, 'description');
    final highlights = key == 'why' ? listOf(state.data['homeHighlights']) : <Map<String, dynamic>>[];
    final latest = key == 'latest'
        ? ([...state.activeVenues]..sort((a, b) => text(b['created_at']).compareTo(text(a['created_at'])))).take(limit > 0 ? limit : 6).toList()
        : <Map<String, dynamic>>[];
    final posts = key == 'blog' ? _posts(state).take(limit > 0 ? limit : 3).toList() : <Map<String, dynamic>>[];
    final faqs = key == 'faq' ? _faqs(state).take(limit > 0 ? limit : 4).toList() : <Map<String, dynamic>>[];
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (highlights.isNotEmpty) ...[
        _heading(title, detail: detail),
        LayoutBuilder(
          builder: (context, constraints) {
            final width = (constraints.maxWidth - 10) / 2;
            return Wrap(spacing: 10, runSpacing: 10, children: [
              for (final item in highlights)
                SizedBox(
                  width: width,
                  child: Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: Colors.white, border: Border.all(color: line), borderRadius: BorderRadius.circular(14)),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Container(
                        padding: const EdgeInsets.all(7),
                        decoration: BoxDecoration(color: goldSoft, borderRadius: BorderRadius.circular(10)),
                        child: Icon(_highlightIcons[text(item['icon'])] ?? Icons.check_circle_outline, color: brand, size: 20),
                      ),
                      const SizedBox(height: 8),
                      Text(text(item['title']), style: const TextStyle(fontWeight: FontWeight.w800)),
                      const SizedBox(height: 2),
                      Text(text(item['text']), style: const TextStyle(color: muted, fontSize: 12, height: 1.5)),
                    ]),
                  ),
                ),
            ]);
          },
        ),
      ],
      if (latest.isNotEmpty) ...[
        _heading(title, detail: detail),
        SizedBox(
          height: 196,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: latest.length,
            separatorBuilder: (context, index) => const SizedBox(width: 10),
            itemBuilder: (context, index) {
              final venue = latest[index];
              return SizedBox(
                width: 200,
                child: Card(
                  clipBehavior: Clip.antiAlias,
                  margin: EdgeInsets.zero,
                  child: InkWell(
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => VenueDetailPage(state: state, venueId: text(venue['id'])))),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      NetImage(state.api, text(venue['image']), height: 110),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(10, 8, 10, 0),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(text(venue['name']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800)),
                          Text(text(venue['city']), style: const TextStyle(color: muted, fontSize: 12)),
                          Text('من ${money(venue['price'], venue['currency'])}', style: const TextStyle(color: brand, fontSize: 12, fontWeight: FontWeight.w700)),
                        ]),
                      ),
                    ]),
                  ),
                ),
              );
            },
          ),
        ),
      ],
      if (posts.isNotEmpty) ...[
        _heading(title,
            detail: detail,
            more: 'كل المقالات',
            onMore: () => Navigator.push(context, MaterialPageRoute(builder: (_) => BlogListPage(state: state)))),
        for (final post in posts) _PostTile(state: state, post: post),
      ],
      if (faqs.isNotEmpty) ...[
        _heading(title, detail: detail, more: 'كل الأسئلة', onMore: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FaqPage(state: state)))),
        for (final item in faqs) _FaqTile(item),
      ],
    ]);
  }
}

class _FaqTile extends StatelessWidget {
  const _FaqTile(this.item);

  final Map<String, dynamic> item;

  @override
  Widget build(BuildContext context) => Card(
        margin: const EdgeInsets.only(bottom: 8),
        child: ExpansionTile(
          shape: const Border(),
          collapsedShape: const Border(),
          title: Text(text(item['question']), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
          childrenPadding: const EdgeInsetsDirectional.fromSTEB(16, 0, 16, 14),
          expandedCrossAxisAlignment: CrossAxisAlignment.start,
          children: [Text(text(item['answer']), style: const TextStyle(color: muted, height: 1.6))],
        ),
      );
}

class _PostTile extends StatelessWidget {
  const _PostTile({required this.state, required this.post});

  final AppState state;
  final Map<String, dynamic> post;

  @override
  Widget build(BuildContext context) => Card(
        margin: const EdgeInsets.only(bottom: 10),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => BlogPostPage(state: state, post: post))),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (text(post['cover_path']).isNotEmpty) SizedBox(width: 96, child: NetImage(state.api, text(post['cover_path']), height: 86)),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(text(post['title']), style: const TextStyle(fontWeight: FontWeight.w800)),
                  if (text(post['excerpt']).isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(text(post['excerpt']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: muted, fontSize: 12)),
                  ],
                ]),
              ),
            ),
          ]),
        ),
      );
}

/// Every visible question, grouped as on the website's /faq page.
class FaqPage extends StatelessWidget {
  const FaqPage({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final items = _faqs(state);
    return Scaffold(
      appBar: AppBar(title: const Text('الأسئلة الشائعة')),
      body: items.isEmpty
          ? const EmptyState('لم تُنشر أسئلة بعد', icon: Icons.help_outline)
          : ListView(padding: const EdgeInsets.all(16), children: [
              for (final (key, label) in _faqCategories)
                if (items.any((item) => item['category'] == key)) ...[
                  SectionTitle(label),
                  for (final item in items.where((item) => item['category'] == key)) _FaqTile(item),
                ],
            ]),
    );
  }
}

class BlogListPage extends StatelessWidget {
  const BlogListPage({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final posts = _posts(state);
    return Scaffold(
      appBar: AppBar(title: const Text('المدونة')),
      body: posts.isEmpty
          ? const EmptyState('لا توجد مقالات منشورة بعد', icon: Icons.article_outlined)
          : ListView(padding: const EdgeInsets.all(16), children: [for (final post in posts) _PostTile(state: state, post: post)]),
    );
  }
}

/// One post, loaded in full from the server and laid out like the website: "## " headings, "- " lists, paragraphs.
class BlogPostPage extends StatefulWidget {
  const BlogPostPage({super.key, required this.state, required this.post});

  final AppState state;
  final Map<String, dynamic> post;

  @override
  State<BlogPostPage> createState() => _BlogPostPageState();
}

class _BlogPostPageState extends State<BlogPostPage> {
  Map<String, dynamic>? _post;
  String _error = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final result = await widget.state.api.get('/api/blog/${Uri.encodeComponent(text(widget.post['slug']))}');
      if (mounted) setState(() => _post = Map<String, dynamic>.from(result['post'] as Map));
    } catch (failure) {
      if (mounted) setState(() => _error = '$failure');
    }
  }

  List<Widget> _blocks(String body) {
    final widgets = <Widget>[];
    for (final block in body.replaceAll('\r\n', '\n').split(RegExp(r'\n{2,}'))) {
      final lines = block.split('\n').where((line) => line.trim().isNotEmpty).toList();
      if (lines.isEmpty) continue;
      if (lines.length == 1 && lines.first.startsWith(RegExp(r'##\s+'))) {
        widgets.add(Padding(
          padding: const EdgeInsets.only(top: 14, bottom: 6),
          child: Text(lines.first.replaceFirst(RegExp(r'^##\s+'), ''), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: brand)),
        ));
      } else if (lines.every((line) => line.startsWith(RegExp(r'[-•]\s+')))) {
        for (final line in lines) {
          widgets.add(Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('•  ', style: TextStyle(color: brand, fontSize: 16)),
              Expanded(child: Text(line.replaceFirst(RegExp(r'^[-•]\s+'), ''), style: const TextStyle(fontSize: 15, height: 1.7))),
            ]),
          ));
        }
      } else {
        widgets.add(Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Text(lines.join('\n'), style: const TextStyle(fontSize: 15, height: 1.8)),
        ));
      }
    }
    return widgets;
  }

  @override
  Widget build(BuildContext context) {
    final post = _post ?? widget.post;
    return Scaffold(
      appBar: AppBar(title: const Text('المدونة')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(dateLabel(post['published_at']), style: const TextStyle(color: muted, fontSize: 12)),
        const SizedBox(height: 4),
        Text(text(post['title']), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: ink, height: 1.4)),
        if (text(post['cover_path']).isNotEmpty) ...[
          const SizedBox(height: 12),
          ClipRRect(borderRadius: BorderRadius.circular(14), child: NetImage(widget.state.api, text(post['cover_path']), height: 200)),
        ],
        const SizedBox(height: 12),
        if (_post != null)
          ..._blocks(text(_post!['body']))
        else if (_error.isNotEmpty)
          Text(_error, style: const TextStyle(color: bad))
        else
          const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
      ]),
    );
  }
}
