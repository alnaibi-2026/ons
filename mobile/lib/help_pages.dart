import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import 'i18n.dart';

import 'account_screen.dart';
import 'app_state.dart';
import 'content_pages.dart' show homeText;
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
      _query.isEmpty || '${text(item['question'])} ${text(item['answer'])} ${text(item['question_en'])} ${text(item['answer_en'])}'.toLowerCase().contains(_query.toLowerCase());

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
        if (articles.isEmpty && faqs.isEmpty) EmptyState(_query.isEmpty ? 'لا توجد شروحات بعد' : 'لا توجد نتائج مطابقة', icon: Icons.help_outline),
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
          title: Text(homeText(item, 'question'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
          childrenPadding: const EdgeInsetsDirectional.fromSTEB(16, 0, 16, 14),
          expandedCrossAxisAlignment: CrossAxisAlignment.start,
          children: [Text(homeText(item, 'answer'), style: const TextStyle(color: muted, height: 1.6))],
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
    final icons = contact['icons'] is Map ? Map<String, dynamic>.from(contact['icons'] as Map) : <String, dynamic>{};
    // The admin picks an icon for each part; null means they chose none.
    IconData? iconFor(String slot, IconData fallback) => icons.containsKey(slot) ? contactIcons[text(icons[slot])] : fallback;
    String digits(String value) => value.replaceAll(RegExp(r'[^\d+]'), '');
    Widget line(IconData? icon, Map<String, dynamic> item, Uri uri) => ListTile(
          leading: icon == null ? null : Icon(icon, color: brand),
          title: Text(text(item['value']), textDirection: TextDirection.ltr, textAlign: TextAlign.start),
          subtitle: text(item['label']).isEmpty ? null : Text(text(item['label'])),
          onTap: () => _open(context, uri),
        );
    final social = socialLinks(state);
    final nothing = emails.isEmpty && phones.isEmpty && whatsapp.isEmpty && address.isEmpty && hours.isEmpty && !form && social.isEmpty;
    return Scaffold(
      appBar: AppBar(title: const Text('اتصل بنا')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (nothing) const EmptyState('لم تُضف بيانات التواصل بعد', icon: Icons.support_agent),
        if (emails.isNotEmpty) ...[
          const SectionTitle('البريد الإلكتروني'),
          Card(child: Column(children: [for (final item in emails) line(iconFor('emails', Icons.mail_outline), item, Uri(scheme: 'mailto', path: text(item['value'])))])),
        ],
        if (phones.isNotEmpty) ...[
          const SectionTitle('الهاتف'),
          Card(child: Column(children: [for (final item in phones) line(iconFor('phones', Icons.call_outlined), item, Uri(scheme: 'tel', path: digits(text(item['value']))))])),
        ],
        if (whatsapp.isNotEmpty) ...[
          const SectionTitle('واتساب'),
          Card(child: line(iconFor('whatsapp', Icons.chat_outlined), {'value': whatsapp}, Uri.parse('https://wa.me/${digits(whatsapp).replaceAll('+', '')}'))),
        ],
        if (address.isNotEmpty) ...[
          const SectionTitle('العنوان'),
          Card(child: ListTile(leading: iconFor('address', Icons.place_outlined) == null ? null : Icon(iconFor('address', Icons.place_outlined), color: brand), title: Text(address))),
        ],
        if (hours.isNotEmpty) ...[
          const SectionTitle('أوقات العمل'),
          Card(child: ListTile(leading: iconFor('hours', Icons.schedule) == null ? null : Icon(iconFor('hours', Icons.schedule), color: brand), title: Text(hours))),
        ],
        if (social.isNotEmpty) ...[
          const SectionTitle('تابعنا'),
          Card(child: Padding(padding: const EdgeInsets.all(14), child: SocialLinks(links: social))),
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
        if (state.data['aboutPage'] is Map) ...[
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => AboutPage(state: state))),
            icon: const Icon(Icons.info_outline),
            label: const Text('من نحن'),
          ),
        ],
      ]),
    );
  }
}

/// The app's icon for each icon the admin can choose on the contact page (the website draws its own).
const Map<String, IconData> contactIcons = {
  'mail': Icons.mail_outline,
  'at': Icons.alternate_email,
  'phone': Icons.call_outlined,
  'mobile': Icons.smartphone,
  'headset': Icons.support_agent,
  'whatsapp': Icons.chat_outlined,
  'chat': Icons.forum_outlined,
  'pin': Icons.place_outlined,
  'building': Icons.apartment,
  'map': Icons.map_outlined,
  'clock': Icons.schedule,
  'calendar': Icons.calendar_month_outlined,
  'info': Icons.info_outline,
};

/// The social accounts the admin chose to show, in the platforms' order.
List<Map<String, dynamic>> socialLinks(AppState state) {
  final contact = state.data['contactInfo'] is Map ? state.data['contactInfo'] as Map : const {};
  final saved = {
    for (final item in listOf(contact['social']))
      if (item['visible'] != false && text(item['url']).startsWith('https://')) text(item['key']): text(item['url']),
  };
  return [
    for (final platform in listOf(state.data['socialPlatforms']))
      if (saved.containsKey(text(platform['key']))) {...platform, 'url': saved[text(platform['key'])]},
  ];
}

/// The accounts as round brand icons; a tap opens the account in its app or the browser.
class SocialLinks extends StatelessWidget {
  const SocialLinks({super.key, required this.links, this.size = 52, this.labels = true});

  final List<Map<String, dynamic>> links;
  final double size;
  final bool labels;

  @override
  Widget build(BuildContext context) => Wrap(
        spacing: 14,
        runSpacing: 12,
        alignment: WrapAlignment.center,
        children: [
          for (final link in links)
            Semantics(
              button: true,
              label: homeText(link, 'label'),
              child: InkWell(
                key: ValueKey('social-${link['key']}'),
                borderRadius: BorderRadius.circular(16),
                onTap: () async {
                  final opened = await launchUrl(Uri.parse(text(link['url'])), mode: LaunchMode.externalApplication).catchError((_) => false);
                  if (!opened && context.mounted) showMessage(context, 'تعذر فتح الرابط.', error: true);
                },
                child: Padding(
                  padding: const EdgeInsets.all(4),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Container(
                      decoration:
                          const BoxDecoration(shape: BoxShape.circle, boxShadow: [BoxShadow(color: Color(0x26350B1B), blurRadius: 10, offset: Offset(0, 3))]),
                      child: Image.asset(
                        'assets/social/${link['key']}.png',
                        width: size,
                        height: size,
                        errorBuilder: (_, __, ___) =>
                            CircleAvatar(radius: size / 2, backgroundColor: brand, child: const Icon(Icons.link, color: Colors.white)),
                      ),
                    ),
                    if (labels) ...[
                      const SizedBox(height: 6),
                      Text(homeText(link, 'label'), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                    ],
                  ]),
                ),
              ),
            ),
        ],
      );
}

/// "About us": the admin's introduction and sections, with the social accounts below.
class AboutPage extends StatelessWidget {
  const AboutPage({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final about = state.data['aboutPage'] is Map ? Map<String, dynamic>.from(state.data['aboutPage'] as Map) : null;
    if (about == null) return Scaffold(appBar: AppBar(), body: const EmptyState('هذه الصفحة غير متاحة الآن', icon: Icons.info_outline));
    final sections = listOf(about['sections']);
    final social = socialLinks(state);
    final intro = homeText(about, 'intro');
    return Scaffold(
      appBar: AppBar(title: Text(homeText(about, 'title'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            gradient: const LinearGradient(colors: [Color(0xFF70243E), brandDeep], begin: Alignment.topRight, end: Alignment.bottomLeft),
            borderRadius: BorderRadius.circular(20),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Image.asset('assets/images/logo.png', height: 56, errorBuilder: (_, __, ___) => const Icon(Icons.favorite, color: gold, size: 40)),
            const SizedBox(height: 12),
            Text(homeText(about, 'title'), style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w900)),
            if (intro.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(intro, style: const TextStyle(color: Colors.white, height: 1.8)),
            ],
          ]),
        ),
        for (var index = 0; index < sections.length; index++)
          Card(
            margin: const EdgeInsets.only(top: 12),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                CircleAvatar(
                    radius: 15, backgroundColor: goldSoft, child: Text('${index + 1}', style: const TextStyle(color: brand, fontWeight: FontWeight.w800))),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(homeText(sections[index], 'title'), style: const TextStyle(color: brand, fontSize: 16, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    Text(homeText(sections[index], 'body'), style: const TextStyle(height: 1.8)),
                  ]),
                ),
              ]),
            ),
          ),
        if (social.isNotEmpty) ...[
          const SectionTitle('تابعنا'),
          SocialLinks(links: social, size: 46, labels: false),
        ],
        const SizedBox(height: 16),
        FilledButton.icon(
          onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ContactPage(state: state))),
          icon: const Icon(Icons.support_agent),
          label: const Text('اتصل بنا'),
        ),
      ]),
    );
  }
}
