import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'app_state.dart';
import 'format.dart';
import 'legal_screen.dart';
import 'widgets.dart';

class NotificationsTab extends StatefulWidget {
  const NotificationsTab({super.key, required this.state});

  final AppState state;

  @override
  State<NotificationsTab> createState() => _NotificationsTabState();
}

class _NotificationsTabState extends State<NotificationsTab> {
  @override
  void initState() {
    super.initState();
    if (widget.state.notifications.any((item) => item['read'] != true)) {
      widget.state.api.post('/api/notifications/read').then((_) => widget.state.reload()).catchError((_) {});
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = widget.state.notifications;
    return RefreshIndicator(
      onRefresh: widget.state.reload,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (items.isEmpty) const EmptyState('لا توجد إشعارات', icon: Icons.notifications_none),
          for (final item in items)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Card(
                child: ListTile(
                  leading: Icon(item['read'] == true ? Icons.notifications_none : Icons.notifications_active, color: brand),
                  title: Text(text(item['title']), style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text('${item['detail'] ?? ''}\n${dateTimeLabel(item['created_at'])}'),
                  isThreeLine: true,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class AccountTab extends StatelessWidget {
  const AccountTab({super.key, required this.state});

  final AppState state;

  Future<void> _editName(BuildContext context) async {
    final values = await formDialog(context, 'تعديل الاسم', [FieldSpec('name', 'الاسم', initial: text(state.user?['name']), minLength: 2)]);
    if (values == null) return;
    await state.act(() => state.api.patch('/api/account/profile', {'name': values['name']}), success: 'حُفظ الاسم.');
  }

  Future<void> _changePassword(BuildContext context) async {
    final minimum = (state.config['passwordMinLength'] as num?)?.toInt() ?? 8;
    final values = await formDialog(context, 'تغيير كلمة المرور', [
      const FieldSpec('current', 'كلمة المرور الحالية'),
      FieldSpec('next', 'كلمة المرور الجديدة', minLength: minimum),
    ]);
    if (values == null) return;
    await state.act(() => state.api.post('/api/account/password', {'current_password': values['current'], 'new_password': values['next']}),
        success: 'تم تغيير كلمة المرور.');
  }

  Future<void> _contact(BuildContext context) async {
    final values = await formDialog(context, 'راسل الإدارة', const [FieldSpec('message', 'رسالتك', lines: 4, minLength: 5)], action: 'إرسال');
    if (values == null) return;
    await state.act(() => state.api.post('/api/contact', {'message': values['message']}), success: 'أُرسلت رسالتك إلى الإدارة.');
  }

  Future<void> _deleteAccount(BuildContext context) async {
    final ok = await confirmDialog(
      context,
      'حذف الحساب',
      'سيُحذف حسابك نهائيًا وتُسجل خارج التطبيق. لا يمكن الحذف إذا كان لديك حجز قادم مدفوع أو قيد المعالجة.',
      action: 'حذف الحساب نهائيًا',
      danger: true,
    );
    if (!ok) return;
    try {
      if (state.role != 'customer') await state.switchRole('customer');
      await state.api.post('/api/account/delete', {'confirm': true});
      await state.api.clear();
      await state.logout();
      state.onMessage?.call('حُذف حسابك.');
    } on ApiError catch (failure) {
      state.onMessage?.call(failure.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = state.user ?? {};
    final roles = state.roles;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: ListTile(
            contentPadding: const EdgeInsets.all(16),
            leading: const CircleAvatar(backgroundColor: goldSoft, child: Icon(Icons.person, color: brand)),
            title: Text(text(user['name']), style: const TextStyle(fontWeight: FontWeight.w800)),
            subtitle: Text(text(user['email']), textDirection: TextDirection.ltr, textAlign: TextAlign.right),
            trailing: IconButton(tooltip: 'تعديل الاسم', icon: const Icon(Icons.edit_outlined), onPressed: () => _editName(context)),
          ),
        ),
        if (roles.length > 1) ...[
          const SectionTitle('المساحة'),
          SegmentedButton<String>(
            segments: [for (final role in roles) ButtonSegment(value: role, label: Text(roleLabels[role] ?? role))],
            selected: {state.role},
            onSelectionChanged: (selection) => state.act(() => state.switchRole(selection.first)),
          ),
        ],
        const SectionTitle('الحساب'),
        Card(
          child: Column(children: [
            ListTile(leading: const Icon(Icons.lock_outline), title: const Text('تغيير كلمة المرور'), onTap: () => _changePassword(context)),
            if (roles.contains('customer'))
              ListTile(leading: const Icon(Icons.support_agent), title: const Text('راسل الإدارة'), onTap: () => _contact(context)),
            ListTile(
              leading: const Icon(Icons.policy_outlined),
              title: const Text('سياسة الخصوصية والشروط'),
              trailing: const Icon(Icons.chevron_left),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => LegalListPage(api: state.api))),
            ),
            ListTile(leading: const Icon(Icons.logout), title: const Text('تسجيل الخروج'), onTap: state.logout),
          ]),
        ),
        if (roles.contains('customer')) ...[
          const SizedBox(height: 16),
          TextButton(onPressed: () => _deleteAccount(context), child: const Text('حذف الحساب', style: TextStyle(color: bad))),
        ],
        const SizedBox(height: 12),
        const Text('أنس · الإصدار 1.0.0', textAlign: TextAlign.center, style: TextStyle(color: muted, fontSize: 12)),
      ],
    );
  }
}
