import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import 'i18n.dart';

import 'account_screen.dart';
import 'app_state.dart';
import 'format.dart';
import 'widgets.dart';

/// The help center sections, as on the website.
const helpTopics = <(String, String)>[
  ('start', 'البدء والحساب'),
  ('booking', 'الحجز والدفع'),
  ('cancel', 'الإلغاء والاسترداد'),
  ('venues', 'إدارة القاعات'),
  ('services', 'الخدمات ومقدموها'),
  ('security', 'الخصوصية والأمان'),
];

/// Help articles the admin chose for this account's group (the server leaves out the rest), with a search box.
class HelpCenterPage extends StatefulWidget {
  const HelpCenterPage({super.key, required this.state});

  final AppState state;

  @override
  State<HelpCenterPage> createState() => _HelpCenterPageState();
}

class _HelpCenterPageState extends State<HelpCenterPage> {
  String _query = '';

  bool _matches(Map<String, dynamic> item) =>
      _query.isEmpty || '${text(item['question'])} ${text(item['answer'])}'.toLowerCase().contains(_query.toLowerCase());

  @override
  Widget build(BuildContext context) {
    final articles = listOf(widget.state.data['helpArticles']).where((item) => item['active'] != false).where(_matches).toList();
    final faqs = listOf(widget.state.data['faqs']).where((item) => item['active'] != false).where(_matches).toList();
    return Scaffold(
      appBar: AppBar(title: const Text('مركز المساعدة')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        TextField(
          key: const Key('help-search'),
          decoration: InputDecoration(
            hintText: tr('ابحث في مركز المساعدة'),
            prefixIcon: const Icon(Icons.search),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
          ),
          onChanged: (value) => setState(() => _query = value.trim()),
        ),
        const SizedBox(height: 12),
        for (final (key, label) in helpTopics)
          if (articles.any((item) => item['topic'] == key)) ...[
            SectionTitle(label),
            for (final item in articles.where((item) => item['topic'] == key)) HelpTile(item),
          ],
        if (faqs.isNotEmpty) ...[
          const SectionTitle('الأسئلة الشائعة'),
          for (final item in faqs) HelpTile(item),
        ],
        if (articles.isEmpty && faqs.isEmpty)
          EmptyState(_query.isEmpty ? 'لا توجد شروحات بعد' : 'لا توجد نتائج مطابقة', icon: Icons.help_outline),
        const SizedBox(height: 12),
        Card(
          child: ListTile(
            leading: const Icon(Icons.support_agent, color: brand),
            title: const Text('لم تجد ما تبحث عنه؟', style: TextStyle(fontWeight: FontWeight.w700)),
            subtitle: const Text('اتصل بنا'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ContactPage(state: widget.state))),
          ),
        ),
      ]),
    );
  }
}

class HelpTile extends StatelessWidget {
  const HelpTile(this.item, {super.key});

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

/// The contact details the admin wrote, and the message form when it is on.
class ContactPage extends StatelessWidget {
  const ContactPage({super.key, required this.state});

  final AppState state;

  Future<void> _open(BuildContext context, Uri uri) async {
    final opened = await launchUrl(uri, mode: LaunchMode.externalApplication).catchError((_) => false);
    if (!opened && context.mounted) showMessage(context, 'تعذر فتح التطبيق المناسب.', error: true);
  }

  @override
  Widget build(BuildContext context) {
    final contact = state.data['contactInfo'] is Map ? Map<String, dynamic>.from(state.data['contactInfo'] as Map) : <String, dynamic>{};
    final emails = listOf(contact['emails']);
    final phones = listOf(contact['phones']);
    final whatsapp = text(contact['whatsapp']);
    final address = text(contact['address']);
    final hours = text(contact['hours']);
    final form = contact['form'] != false && !state.isGuest;
    String digits(String value) => value.replaceAll(RegExp(r'[^\d+]'), '');
    Widget line(IconData icon, Map<String, dynamic> item, Uri uri) => ListTile(
          leading: Icon(icon, color: brand),
          title: Text(text(item['value']), textDirection: TextDirection.ltr, textAlign: TextAlign.start),
          subtitle: text(item['label']).isEmpty ? null : Text(text(item['label'])),
          onTap: () => _open(context, uri),
        );
    final nothing = emails.isEmpty && phones.isEmpty && whatsapp.isEmpty && address.isEmpty && hours.isEmpty && !form;
    return Scaffold(
      appBar: AppBar(title: const Text('اتصل بنا')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (nothing) const EmptyState('لم تُضف بيانات التواصل بعد', icon: Icons.support_agent),
        if (emails.isNotEmpty) ...[
          const SectionTitle('البريد الإلكتروني'),
          Card(child: Column(children: [for (final item in emails) line(Icons.mail_outline, item, Uri(scheme: 'mailto', path: text(item['value'])))])),
        ],
        if (phones.isNotEmpty) ...[
          const SectionTitle('الهاتف'),
          Card(child: Column(children: [for (final item in phones) line(Icons.call_outlined, item, Uri(scheme: 'tel', path: digits(text(item['value']))))])),
        ],
        if (whatsapp.isNotEmpty) ...[
          const SectionTitle('واتساب'),
          Card(child: line(Icons.chat_outlined, {'value': whatsapp}, Uri.parse('https://wa.me/${digits(whatsapp).replaceAll('+', '')}'))),
        ],
        if (address.isNotEmpty) ...[
          const SectionTitle('العنوان'),
          Card(child: ListTile(leading: const Icon(Icons.place_outlined, color: brand), title: Text(address))),
        ],
        if (hours.isNotEmpty) ...[
          const SectionTitle('أوقات العمل'),
          Card(child: ListTile(leading: const Icon(Icons.schedule, color: brand), title: Text(hours))),
        ],
        if (form) ...[
          const SizedBox(height: 16),
          FilledButton.icon(
            key: const Key('contact-message'),
            onPressed: () => AccountActions(state).contact(context),
            icon: const Icon(Icons.send_outlined),
            label: const Text('أرسل رسالة إلى فريق الدعم'),
          ),
        ],
      ]),
    );
  }
}
