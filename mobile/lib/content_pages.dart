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
class HomeContentSections extends StatelessWidget {
  const HomeContentSections({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final highlights = listOf(state.data['homeHighlights']);
    final latest = [...state.activeVenues]..sort((a, b) => text(b['created_at']).compareTo(text(a['created_at'])));
    final posts = _posts(state).take(3).toList();
    final faqs = _faqs(state).take(4).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (highlights.isNotEmpty) ...[
        _heading('لماذا الحجز من أنس؟'),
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
        _heading('أحدث الإضافات', detail: 'قاعات انضمت مؤخرًا إلى أنس.'),
        SizedBox(
          height: 196,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: latest.take(6).length,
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
        _heading('من المدونة',
            detail: 'نصائح لتنظيم مناسبتك.',
            more: 'كل المقالات',
            onMore: () => Navigator.push(context, MaterialPageRoute(builder: (_) => BlogListPage(state: state)))),
        for (final post in posts) _PostTile(state: state, post: post),
      ],
      if (faqs.isNotEmpty) ...[
        _heading('الأسئلة الشائعة', more: 'كل الأسئلة', onMore: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FaqPage(state: state)))),
        for (final item in faqs) _FaqTile(item),
      ],
      const SizedBox(height: 12),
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
