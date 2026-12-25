import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'format.dart';
import 'help_pages.dart';
import 'legal_screen.dart';
import 'phone_verify.dart';
import 'refund_account.dart';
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

/// The notifications list on its own page, opened from the bell or from settings.
class NotificationsPage extends StatelessWidget {
  const NotificationsPage({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('الإشعارات')),
        body: ListenableBuilder(listenable: state, builder: (context, _) => NotificationsTab(state: state)),
      );
}

/// Account actions shared by the customer settings and the business account page.
class AccountActions {
  const AccountActions(this.state);

  final AppState state;

  Future<void> editName(BuildContext context) async {
    final values = await formDialog(context, 'تعديل المعلومات', [FieldSpec('name', 'الاسم', initial: text(state.user?['name']), minLength: 2)]);
    if (values == null) return;
    await state.act(() => state.api.patch('/api/account/profile', {'name': values['name']}), success: 'حُفظ الاسم.');
  }

  Future<void> changePassword(BuildContext context) async {
    final minimum = (state.config['passwordMinLength'] as num?)?.toInt() ?? 8;
    final values = await formDialog(context, 'تغيير كلمة المرور', [
      const FieldSpec('current', 'كلمة المرور الحالية', secret: true),
      FieldSpec('next', 'كلمة المرور الجديدة', minLength: minimum, newPassword: true),
    ]);
    if (values == null) return;
    await state.act(() => state.api.post('/api/account/password', {'current_password': values['current'], 'new_password': values['next']}),
        success: 'تم تغيير كلمة المرور.');
  }

  Future<void> contact(BuildContext context) async {
    final values = await formDialog(context, 'التواصل معنا', const [FieldSpec('message', 'رسالتك', lines: 4, minLength: 10)], action: 'إرسال');
    if (values == null) return;
    await state.act(() => state.api.post('/api/contact', {'message': values['message']}), success: 'أُرسلت رسالتك إلى الإدارة.');
  }

  Future<void> deleteAccount(BuildContext context) async {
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
}

/// Account page for venue owners and service providers.
class AccountTab extends StatelessWidget {
  const AccountTab({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final user = state.user ?? {};
    final roles = state.roles;
    final actions = AccountActions(state);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: ListTile(
            contentPadding: const EdgeInsets.all(16),
            leading: const CircleAvatar(backgroundColor: goldSoft, child: Icon(Icons.person, color: brand)),
            title: Text(text(user['name']), style: const TextStyle(fontWeight: FontWeight.w800)),
            subtitle: Text(accountSummary(user), textDirection: TextDirection.ltr, textAlign: TextAlign.right),
            trailing: IconButton(tooltip: tr('تعديل الاسم'), icon: const Icon(Icons.edit_outlined), onPressed: () => actions.editName(context)),
          ),
        ),
        const SectionTitle('الحساب'),
        Card(
          child: Column(children: [
            ListTile(leading: const Icon(Icons.key_outlined), title: const Text('تغيير كلمة المرور'), onTap: () => actions.changePassword(context)),
            if (PhoneRow.shown(state)) PhoneRow(state: state),
            if (PushSwitch.shown(state)) PushSwitch(state: state),
            if (state.role == 'provider')
              ListTile(
                key: const Key('payout-account-row'),
                leading: const Icon(Icons.account_balance_outlined),
                title: const Text('الحساب البنكي لاستلام المستحقات'),
                subtitle: Text(payoutAccountSummary(state)),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => openPayoutAccount(context, state),
              ),
            ListTile(
              leading: const Icon(Icons.notifications_outlined),
              title: const Text('الإشعارات'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => NotificationsPage(state: state))),
            ),
            ListTile(
              leading: const Icon(Icons.support_outlined),
              title: const Text('مركز المساعدة'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => HelpCenterPage(state: state))),
            ),
            ListTile(
              leading: const Icon(Icons.support_agent),
              title: const Text('اتصل بنا'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ContactPage(state: state))),
            ),
            if (state.data['aboutPage'] is Map)
              ListTile(
                leading: const Icon(Icons.info_outline),
                title: const Text('من نحن'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => AboutPage(state: state))),
              ),
            ListTile(
              leading: const Icon(Icons.policy_outlined),
              title: const Text('السياسات والشروط'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => LegalListPage(api: state.api))),
            ),
            ListTile(leading: const Icon(Icons.logout, color: bad), title: const Text('تسجيل الخروج', style: TextStyle(color: bad)), onTap: state.logout),
          ]),
        ),
        if (roles.contains('customer')) ...[
          const SizedBox(height: 16),
          TextButton(onPressed: () => actions.deleteAccount(context), child: const Text('حذف الحساب', style: TextStyle(color: bad))),
        ],
        const SizedBox(height: 12),
        const Text('أنس · الإصدار 1.0.0', textAlign: TextAlign.center, style: TextStyle(color: muted, fontSize: 12)),
      ],
    );
  }
}

/// Notifications outside the app: bookings, approvals, rejections and payments reach the phone even when Ons is closed.
class PushSwitch extends StatefulWidget {
  const PushSwitch({super.key, required this.state});

  final AppState state;

  static bool shown(AppState state) => !state.isGuest && state.config['firebasePush'] == true;

  @override
  State<PushSwitch> createState() => _PushSwitchState();
}

class _PushSwitchState extends State<PushSwitch> {
  bool _busy = false;

  Future<void> _change(bool value) async {
    setState(() => _busy = true);
    await widget.state.act(
      () => widget.state.setPush(value),
      success: value ? 'فُعّلت إشعارات الهاتف.' : 'أُوقفت إشعارات الهاتف. تبقى ظاهرة في صفحة الإشعارات.',
    );
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final on = widget.state.pushEnabled;
    return SwitchListTile(
      key: const Key('push-switch'),
      secondary: const Icon(Icons.notifications_active_outlined),
      title: const Text('إشعارات الهاتف'),
      subtitle: Text(on ? 'تصلك الحجوزات والموافقات والدفع ولو كان التطبيق مغلقًا' : 'متوقفة · فعّلها لتصلك التحديثات خارج التطبيق'),
      value: on,
      onChanged: _busy ? null : _change,
    );
  }
}
