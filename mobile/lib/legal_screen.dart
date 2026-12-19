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

class LegalListPage extends StatefulWidget {
  const LegalListPage({super.key, required this.api, this.english});

  final OnsApi api;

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
                for (final key in legalTitles.keys)
                  Builder(builder: (context) {
                    final title = _english ? legalTitlesEn[key]! : legalTitles[key]!;
                    final version = legalVersion(documents[key] as Map?, _english);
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
                                title: version.english ? legalTitlesEn[key]! : legalTitles[key]!,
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
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => LegalDocumentPage(
          title: legalTitles[key] ?? key,
          version: legalVersion(document is Map ? document : null, false),
        ),
      ),
    );
  } on ApiError catch (failure) {
    if (context.mounted) showMessage(context, failure.message, error: true);
  }
}
