import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'app_state.dart';
import 'application_forms.dart';
import 'format.dart';
import 'widgets.dart';

/// The service types the provider offers, with a button to change them, as on the website.
class ProviderCategoriesCard extends StatelessWidget {
  const ProviderCategoriesCard({super.key, required this.state});

  final AppState state;

  List<String> get _chosen => (state.data['providerCategories'] as List? ?? const []).map((item) => '$item').toList();

  Future<void> _edit(BuildContext context) async {
    final chosen = _chosen.toSet();
    final saved = await showDialog<List<String>>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialog) => AlertDialog(
          title: const Text('تحديد أنواع الخدمات'),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Text('يمكنك اختيار أكثر من نوع.', style: TextStyle(color: muted)),
              for (final entry in providerCategories.entries)
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  value: chosen.contains(entry.key),
                  title: Text(entry.value),
                  onChanged: (value) => setDialog(() => value == true ? chosen.add(entry.key) : chosen.remove(entry.key)),
                ),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('إلغاء')),
            FilledButton(
              onPressed: () => Navigator.pop(context, providerCategories.keys.where(chosen.contains).toList()),
              child: const Text('حفظ'),
            ),
          ],
        ),
      ),
    );
    if (saved == null) return;
    await state.act(() => state.api.put('/api/provider/categories', {'categories': saved}), success: 'حُفظت أنواع خدماتك.');
  }

  @override
  Widget build(BuildContext context) {
    final chosen = _chosen;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('أنواع خدماتك', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          const SizedBox(height: 4),
          Text(chosen.isEmpty ? 'لم تحدد أنواع خدماتك بعد.' : chosen.map(categoryLabel).join('، '), style: const TextStyle(color: muted)),
          const SizedBox(height: 4),
          const Text('تظهر الخدمات النشطة للعملاء بعد تحديد الإدارة لعمولتك.', style: TextStyle(color: muted, fontSize: 12)),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            key: const ValueKey('provider-categories'),
            onPressed: () => _edit(context),
            icon: const Icon(Icons.checklist_rounded, size: 18),
            label: const Text('تحديد الخدمات'),
          ),
        ]),
      ),
    );
  }
}

/// «صور أعمالي»: the provider's work pictures, each waiting for, or carrying, the admin's decision.
class ProviderPortfolioSection extends StatelessWidget {
  const ProviderPortfolioSection({super.key, required this.state});

  final AppState state;

  Future<void> _upload(BuildContext context) async {
    final services = state.services;
    var serviceId = '';
    if (services.isNotEmpty) {
      final picked = await showDialog<String>(
        context: context,
        builder: (context) => SimpleDialog(
          title: const Text('ربطها بخدمة (اختياري)'),
          children: [
            SimpleDialogOption(onPressed: () => Navigator.pop(context, ''), child: const Text('صورة عامة')),
            for (final service in services)
              SimpleDialogOption(onPressed: () => Navigator.pop(context, text(service['id'])), child: Text(text(service['name']))),
          ],
        ),
      );
      if (picked == null) return;
      serviceId = picked;
    }
    final images = await pickApplicationImages(state, 1, maxMegabytes: 10);
    if (images.isEmpty) return;
    await state.act(
      () => state.api.post('/api/provider/portfolio', {'name': images.first.name, 'data_url': images.first.dataUrl, 'service_id': serviceId}),
      success: 'رُفعت الصورة بانتظار موافقة الإدارة.',
    );
  }

  Future<void> _delete(BuildContext context, Map<String, dynamic> item) async {
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('حذف الصورة؟'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('إلغاء')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('حذف')),
        ],
      ),
    );
    if (sure != true) return;
    await state.act(() => state.api.delete('/api/provider/portfolio/${Uri.encodeComponent(text(item['id']))}'), success: 'حُذفت الصورة.');
  }

  @override
  Widget build(BuildContext context) {
    final items = listOf(state.data['providerPortfolio']);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionTitle('صور أعمالي'),
      Card(
        margin: const EdgeInsets.only(bottom: 12),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Text('ارفع صور أعمالك؛ لن تظهر للعملاء حتى يوافق عليها المدير.', style: TextStyle(color: muted)),
            const SizedBox(height: 10),
            if (items.isEmpty) const Text('لم ترفع صور أعمال بعد.', style: TextStyle(color: muted, fontSize: 12)),
            for (final item in items)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: Image.network(state.api.mediaUrl(text(item['path'])),
                      width: 52, height: 52, fit: BoxFit.cover,
                      errorBuilder: (context, error, stack) => const SizedBox(width: 52, height: 52, child: Icon(Icons.image_outlined))),
                ),
                title: Text(text(item['name']), maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Text(
                  item['status'] == 'approved'
                      ? tr('معتمدة')
                      : item['status'] == 'rejected'
                          ? '${tr('مرفوضة')}: ${text(item['rejection_reason'])}'
                          : tr('بانتظار اعتماد الإدارة'),
                  style: TextStyle(color: item['status'] == 'approved' ? good : item['status'] == 'rejected' ? bad : muted, fontSize: 12),
                ),
                trailing: IconButton(tooltip: tr('حذف'), icon: const Icon(Icons.delete_outline, color: bad), onPressed: () => _delete(context, item)),
              ),
            const SizedBox(height: 6),
            FilledButton.icon(
              key: const ValueKey('provider-portfolio-upload'),
              onPressed: () => _upload(context),
              icon: const Icon(Icons.add_photo_alternate_outlined, size: 18),
              label: const Text('رفع صورة'),
            ),
          ]),
        ),
      ),
    ]);
  }
}

/// The approved work pictures of a service's provider, shown to customers on the service card.
class ServicePortfolioStrip extends StatelessWidget {
  const ServicePortfolioStrip({super.key, required this.state, required this.service});

  final AppState state;
  final Map<String, dynamic> service;

  @override
  Widget build(BuildContext context) {
    final items = listOf(state.data['providerPortfolio'])
        .where((item) =>
            item['provider_id'] == service['provider_id'] && (text(item['service_id']).isEmpty || item['service_id'] == service['id']))
        .take(6)
        .toList();
    if (items.isEmpty) return const SizedBox.shrink();
    return SizedBox(
      height: 72,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: items.length,
        separatorBuilder: (context, index) => const SizedBox(width: 8),
        itemBuilder: (context, index) => GestureDetector(
          onTap: () => showDialog<void>(
            context: context,
            builder: (context) => Dialog(
              child: InteractiveViewer(child: Image.network(state.api.mediaUrl(text(items[index]['path'])), fit: BoxFit.contain)),
            ),
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: Image.network(state.api.mediaUrl(text(items[index]['path'])),
                width: 72, height: 72, fit: BoxFit.cover,
                errorBuilder: (context, error, stack) => const SizedBox(width: 72, height: 72, child: Icon(Icons.image_outlined))),
          ),
        ),
      ),
    );
  }
}
