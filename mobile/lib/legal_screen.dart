import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'format.dart';
import 'widgets.dart';

/// Legal documents exactly as the admin saved them in the admin panel.
const legalTitles = {
  'privacy-policy': 'سياسة الخصوصية',
  'terms': 'الشروط والأحكام للمستخدم',
  'owner-terms': 'الشروط والأحكام لأصحاب القاعات',
  'disclaimer': 'إخلاء المسؤولية',
};

class LegalListPage extends StatefulWidget {
  const LegalListPage({super.key, required this.api});

  final OnsApi api;

  @override
  State<LegalListPage> createState() => _LegalListPageState();
}

class _LegalListPageState extends State<LegalListPage> {
  late Future<Map<String, dynamic>> _documents = _load();

  Future<Map<String, dynamic>> _load() async {
    final result = await widget.api.get('/api/legal-documents');
    return Map<String, dynamic>.from(result['documents'] as Map? ?? {});
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('السياسات والشروط')),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _documents,
        builder: (context, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
          if (snapshot.hasError) {
            return Center(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                EmptyState('تعذر تحميل المستندات', detail: '${snapshot.error}', icon: Icons.wifi_off),
                FilledButton(onPressed: () => setState(() => _documents = _load()), child: const Text('أعد المحاولة')),
              ]),
            );
          }
          final documents = snapshot.data!;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              for (final entry in legalTitles.entries)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Card(
                    child: ListTile(
                      leading: const Icon(Icons.description_outlined, color: brand),
                      title: Text(entry.value, style: const TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: Text(documents[entry.key] == null ? 'لم تنشره الإدارة بعد' : 'آخر تحديث: ${dateLabel(documents[entry.key]['updated_at'])}'),
                      trailing: const Icon(Icons.chevron_left),
                      onTap: () => Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => LegalDocumentPage(title: entry.value, document: documents[entry.key] as Map?)),
                      ),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}

class LegalDocumentPage extends StatelessWidget {
  const LegalDocumentPage({super.key, required this.title, required this.document});

  final String title;
  final Map? document;

  @override
  Widget build(BuildContext context) {
    final sections = listOf(document?['sections']);
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: sections.isEmpty
          ? const EmptyState('لم تنشر الإدارة هذا المستند بعد', icon: Icons.description_outlined)
          : SelectionArea(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
                children: [
                  Text('آخر تحديث: ${dateLabel(document?['updated_at'])}', style: const TextStyle(color: muted)),
                  for (final section in sections) ...[
                    const SizedBox(height: 20),
                    Text(text(section['heading']), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: brand)),
                    const SizedBox(height: 8),
                    Text(text(section['body']), style: const TextStyle(height: 1.8)),
                  ],
                ],
              ),
            ),
    );
  }
}
