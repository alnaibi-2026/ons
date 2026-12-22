import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'format.dart';
import 'widgets.dart';

/// Legal documents exactly as the admin saved them in the admin panel, in
/// Arabic or English. English falls back to Arabic until the admin writes it.
const legalTitles = {
  'privacy-policy': 'سياسة الخصوصية',
  'terms': 'الشروط والأحكام للمستخدم',
  'owner-terms': 'الشروط والأحكام لأصحاب القاعات',
  'disclaimer': 'إخلاء المسؤولية',
};

const legalTitlesEn = {
  'privacy-policy': 'Privacy Policy',
  'terms': 'Terms and Conditions',
  'owner-terms': 'Terms for Venue Owners and Service Providers',
  'disclaimer': 'Disclaimer',
};

/// The text to show for [document] in [english] or Arabic, and whether it is English.
({List<Map<String, dynamic>> sections, String updatedAt, bool english}) legalVersion(Map? document, bool english) {
  final en = listOf(document?['sections_en']);
  if (english && en.isNotEmpty) return (sections: en, updatedAt: text(document?['updated_at_en']), english: true);
  return (sections: listOf(document?['sections']), updatedAt: text(document?['updated_at']), english: false);
}

String _latinDate(String value) => value.length >= 10 ? value.substring(0, 10) : value;

/// The document's title as the admin wrote it, in English when asked and written.
String legalTitle(String key, Map? document, bool english) {
  final arabic = text(document?['title']).isNotEmpty ? text(document?['title']) : legalTitles[key] ?? key;
  if (!english) return arabic;
  final en = text(document?['title_en']);
  return en.isNotEmpty ? en : legalTitlesEn[key] ?? arabic;
}

/// Shown documents in the admin's order; with [placement], only those linked from that place.
/// The server already leaves out hidden documents and those meant for other groups.
List<MapEntry<String, Map>> legalEntries(Map documents, {String? placement}) {
  final entries = [
    for (final entry in documents.entries)
      if (entry.value is Map && (entry.value as Map)['active'] != false
          && (placement == null || ((entry.value as Map)['placements'] as List? ?? const []).contains(placement)))
        MapEntry('${entry.key}', entry.value as Map),
  ];
  entries.sort((a, b) => ((a.value['position'] as num?) ?? 0).compareTo((b.value['position'] as num?) ?? 0));
  return entries;
}

class LegalListPage extends StatefulWidget {
  const LegalListPage({super.key, required this.api, this.english, this.placement});

  final OnsApi api;

  /// Only documents the admin placed here, such as "signup" or "settings"; all shown ones when null.
  final String? placement;

  /// Starts in English when null and the phone's language is English.
  final bool? english;

  @override
  State<LegalListPage> createState() => _LegalListPageState();
}

class _LegalListPageState extends State<LegalListPage> {
  late Future<Map<String, dynamic>> _documents = _load();
  late bool _english = widget.english ?? WidgetsBinding.instance.platformDispatcher.locale.languageCode == 'en';

  Future<Map<String, dynamic>> _load() async {
    final result = await widget.api.get('/api/legal-documents');
    return Map<String, dynamic>.from(result['documents'] as Map? ?? {});
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: _english ? TextDirection.ltr : TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(
          title: Text(_english ? 'Policies and Terms' : 'السياسات والشروط'),
          actions: [
            TextButton(
              onPressed: () => setState(() => _english = !_english),
              child: Text(_english ? 'العربية' : 'English'),
            ),
          ],
        ),
        body: FutureBuilder<Map<String, dynamic>>(
          future: _documents,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
            if (snapshot.hasError) {
              return Center(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  EmptyState(_english ? 'Could not load the documents' : 'تعذر تحميل المستندات', detail: '${snapshot.error}', icon: Icons.wifi_off),
                  FilledButton(
                    onPressed: () => setState(() => _documents = _load()),
                    child: Text(_english ? 'Try again' : 'أعد المحاولة'),
                  ),
                ]),
              );
            }
            final documents = snapshot.data!;
            return ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (legalEntries(documents, placement: widget.placement).isEmpty)
                  EmptyState(_english ? 'No documents yet' : 'لا توجد مستندات', icon: Icons.description_outlined),
                for (final entry in legalEntries(documents, placement: widget.placement))
                  Builder(builder: (context) {
                    final key = entry.key;
                    final title = legalTitle(key, entry.value, _english);
                    final version = legalVersion(entry.value, _english);
                    final subtitle = version.sections.isEmpty
                        ? (_english ? 'Not published yet' : 'لم تنشره الإدارة بعد')
                        : _english && !version.english
                            ? 'Arabic only for now'
                            : '${_english ? 'Last updated' : 'آخر تحديث'}: ${_latinDate(version.updatedAt)}';
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Card(
                        child: ListTile(
                          leading: const Icon(Icons.description_outlined, color: brand),
                          title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
                          subtitle: Text(subtitle),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => LegalDocumentPage(
                                title: legalTitle(key, entry.value, version.english),
                                version: version,
                              ),
                            ),
                          ),
                        ),
                      ),
                    );
                  }),
              ],
            );
          },
        ),
      ),
    );
  }
}

class LegalDocumentPage extends StatelessWidget {
  const LegalDocumentPage({super.key, required this.title, required this.version});

  final String title;
  final ({List<Map<String, dynamic>> sections, String updatedAt, bool english}) version;

  @override
  Widget build(BuildContext context) {
    final english = version.english;
    return Directionality(
      textDirection: english ? TextDirection.ltr : TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(title: Text(title)),
        body: version.sections.isEmpty
            ? EmptyState(english ? 'Not published yet' : 'لم تنشر الإدارة هذا المستند بعد', icon: Icons.description_outlined)
            : SelectionArea(
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
                  children: [
                    Text('${english ? 'Last updated' : 'آخر تحديث'}: ${_latinDate(version.updatedAt)}', style: const TextStyle(color: muted)),
                    for (final section in version.sections) ...[
                      const SizedBox(height: 20),
                      Text(text(section['heading']), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: brand)),
                      const SizedBox(height: 8),
                      Text(text(section['body']), style: const TextStyle(height: 1.8)),
                    ],
                  ],
                ),
              ),
      ),
    );
  }
}

/// Opens one document, such as the privacy policy, straight from settings.
Future<void> openLegalDocument(BuildContext context, OnsApi api, String key) async {
  try {
    final result = await api.get('/api/legal-documents');
    final documents = Map<String, dynamic>.from(result['documents'] as Map? ?? {});
    if (!context.mounted) return;
    final document = documents[key];
    if (document is! Map) return showMessage(context, 'المستند المطلوب غير موجود.', error: true);
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => LegalDocumentPage(
          title: legalTitle(key, document, false),
          version: legalVersion(document, false),
        ),
      ),
    );
  } on ApiError catch (failure) {
    if (context.mounted) showMessage(context, failure.message, error: true);
  }
}
