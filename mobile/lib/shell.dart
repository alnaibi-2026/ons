import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';
import 'package:url_launcher/url_launcher.dart';

import 'account_screen.dart';
import 'api.dart';
import 'app_state.dart';
import 'business_screens.dart';
import 'customer_pages.dart';
import 'customer_screens.dart';
import 'format.dart';
import 'owner_pages.dart';
import 'partner_packages.dart';
import 'widgets.dart';

class _Page {
  const _Page(this.id, this.label, this.icon, this.build, {this.badge = 0});

  final String id;
  final String label;
  final IconData icon;
  final Widget Function() build;
  final int badge;
}

const _workspaces = {
  'customer': 'مساحة العميل',
  'owner': 'مساحة القاعة',
  'provider': 'مساحة مقدم الخدمات',
  'admin': 'مساحة الإدارة',
};

const _roleLabels = {
  'customer': 'حساب العميل',
  'owner': 'صاحب القاعة',
  'provider': 'مقدم خدمات المناسبات',
  'admin': 'إدارة النظام',
};

/// The signed-in frame, laid out like the website: a side menu with every page
/// of the workspace, a bell for notifications, and for customers the bottom bar.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key, required this.state});

  final AppState state;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  final _scaffold = GlobalKey<ScaffoldState>();
  // Kept in the app state so the open page survives a language change, which rebuilds the app.
  String get _page => widget.state.page;

  void _go(String page) => setState(() => widget.state.page = page);

  List<_Page> _pages() {
    final state = widget.state;
    switch (state.role) {
      case 'owner':
        final open = state.bookings.where((booking) => booking['status'] == 'pending' || booking['status'] == 'awaiting_payment').length;
        return [
          _Page('owner-home', 'لوحة التحكم', Icons.dashboard_outlined, () => OwnerDashboardTab(state: state, go: _go)),
          _Page('owner-bookings', 'طلبات الحجوزات', Icons.event_note_outlined, () => OwnerBookingsTab(state: state), badge: open),
          _Page('owner-calendar', 'التقويم والمواعيد', Icons.calendar_month_outlined, () => OwnerCalendarTab(state: state, go: _go)),
          _Page('owner-venues', 'إدارة القاعات', Icons.apartment_outlined, () => OwnerVenuesTab(state: state)),
          _Page('owner-reviews', 'التقييمات', Icons.star_outline_rounded, () => OwnerReviewsTab(state: state)),
          _Page('owner-payments', 'المالية والتسويات', Icons.account_balance_wallet_outlined, () => OwnerBalancesTab(state: state)),
          _Page('partner-packages', 'الباقات والإعلانات', Icons.campaign_outlined, () => PartnerPackagesTab(state: state)),
          _Page('account', 'حسابي', Icons.person_outline, () => AccountTab(state: state)),
        ];
      case 'provider':
        final open = state.serviceBookings.where((booking) => booking['status'] == 'pending').length;
        return [
          _Page('provider-home', 'خدماتي', Icons.star_outline_rounded, () => ProviderServicesTab(state: state)),
          _Page('provider-bookings', 'طلبات الخدمات', Icons.event_note_outlined, () => ProviderBookingsTab(state: state), badge: open),
          _Page('service-payouts', 'تحويلاتي', Icons.account_balance_wallet_outlined, () => ProviderBalancesTab(state: state)),
          _Page('partner-packages', 'الباقات والرسوم', Icons.campaign_outlined, () => PartnerPackagesTab(state: state)),
          _Page('account', 'حسابي', Icons.person_outline, () => AccountTab(state: state)),
        ];
      case 'admin':
        return [
          _Page('admin', 'لوحة الإدارة', Icons.admin_panel_settings_outlined, () => _AdminNotice(state: state)),
          _Page('account', 'حسابي', Icons.person_outline, () => AccountTab(state: state)),
        ];
      default:
        final open = state.isGuest
            ? 0
            : state.bookings.where((booking) => booking['status'] == 'pending' || booking['status'] == 'awaiting_payment').length;
        return [
          _Page('discover', 'البحث', Icons.search, () => DiscoverTab(state: state)),
          _Page('offers', 'العروض', Icons.local_offer_outlined, () => OffersTab(state: state)),
          _Page('my-bookings', 'حجوزاتي', Icons.event_note_outlined, () => MyBookingsTab(state: state, go: _go), badge: open),
          _Page('services', 'خدمات المناسبات', Icons.room_service_outlined, () => ServicesTab(state: state)),
          _Page('service-bookings', 'حجوزات الخدمات', Icons.calendar_month_outlined, () => ServiceBookingsTab(state: state, go: _go)),
          _Page('saved', 'القاعات المفضلة', Icons.favorite_border, () => SavedTab(state: state, go: _go)),
          _Page('compare', 'المقارنات', Icons.compare_arrows_rounded, () => CompareTab(state: state, go: _go),
              badge: state.compareIds.length),
          _Page('settings', 'الإعدادات', Icons.settings_outlined, () => CustomerSettingsTab(state: state, go: _go)),
        ];
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = widget.state;
    final pages = _pages();
    final current = pages.firstWhere((page) => page.id == _page, orElse: () => pages.first);
    final unread = state.isGuest ? 0 : state.unreadNotifications;
    return Scaffold(
      key: _scaffold,
      appBar: AppBar(
        title: Text(current.label, style: const TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          if (state.loading)
            const Padding(
              padding: EdgeInsets.all(16),
              child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
            ),
          if (!state.isGuest)
            IconButton(
              tooltip: unread > 0 ? 'الإشعارات، $unread غير مقروءة' : 'الإشعارات',
              icon: Badge(isLabelVisible: unread > 0, label: Text('$unread'), child: const Icon(Icons.notifications_outlined)),
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => NotificationsPage(state: state))),
            ),
        ],
      ),
      drawer: _SideMenu(state: state, pages: pages, current: current.id, onSelect: (id) {
        Navigator.pop(context);
        _go(id);
      }),
      body: KeyedSubtree(key: ValueKey(current.id), child: current.build()),
      bottomNavigationBar: state.role == 'admin' ? null : _BottomBar(pages: pages, current: current.id, onSelect: _go),
    );
  }
}

class _SideMenu extends StatelessWidget {
  const _SideMenu({required this.state, required this.pages, required this.current, required this.onSelect});

  final AppState state;
  final List<_Page> pages;
  final String current;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    final user = state.user ?? {};
    final name = text(user['name']);
    final workspaces = state.isGuest ? <String>[] : state.roles.where(_workspaces.containsKey).toList();
    final market = listOf(state.data['markets']).where((item) => item['active'] == true || item['active'] == 1).firstOrNull;
    return Drawer(
      backgroundColor: brandDeep,
      child: SafeArea(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 18, 18, 8),
            child: Row(children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: Image.asset('assets/images/brand-mark.jpg', width: 52, height: 52, fit: BoxFit.cover),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Text('أنس', style: TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800)),
                  Text(_workspaces[state.role] ?? 'مساحة العميل', style: const TextStyle(color: gold, fontSize: 12)),
                ]),
              ),
            ]),
          ),
          Container(
            margin: const EdgeInsets.fromLTRB(14, 8, 14, 8),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(14)),
            child: Row(children: [
              CircleAvatar(
                backgroundColor: gold,
                child: Text(name.isEmpty ? '؟' : name.substring(0, 1), style: const TextStyle(color: brandDeep, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(name, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis),
                  Text(state.isGuest ? 'تصفح كضيف' : _roleLabels[state.role] ?? '', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                ]),
              ),
            ]),
          ),
          if (workspaces.length > 1)
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 0, 14, 8),
              child: DropdownButtonFormField<String>(
                initialValue: state.role,
                isExpanded: true,
                dropdownColor: brandDeep,
                iconEnabledColor: gold,
                style: const TextStyle(color: Colors.white, fontFamily: 'Roboto'),
                decoration: InputDecoration(
                  labelText: tr('التبديل بين المساحات'),
                  labelStyle: const TextStyle(color: Colors.white70),
                  filled: true,
                  fillColor: Colors.white.withValues(alpha: 0.08),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                ),
                items: [for (final key in workspaces) DropdownMenuItem(value: key, child: Text(_workspaces[key]!))],
                onChanged: (value) {
                  if (value == null || value == state.role) return;
                  Navigator.pop(context);
                  state.act(() => state.switchRole(value), success: 'انتقلت إلى ${_workspaces[value]}.');
                },
              ),
            ),
          const Divider(color: Colors.white12, height: 1),
          Expanded(
            child: ListView(padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 10), children: [
              for (final page in pages)
                Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: ListTile(
                    selected: page.id == current,
                    selectedTileColor: Colors.white.withValues(alpha: 0.12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    leading: Icon(page.icon, color: page.id == current ? gold : Colors.white70),
                    title: Text(page.label,
                        style: TextStyle(color: Colors.white, fontWeight: page.id == current ? FontWeight.w800 : FontWeight.w500)),
                    trailing: page.badge > 0
                        ? Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(color: gold, borderRadius: BorderRadius.circular(10)),
                            child: Text('${page.badge}', style: const TextStyle(color: brandDeep, fontWeight: FontWeight.w800, fontSize: 12)),
                          )
                        : null,
                    onTap: () => onSelect(page.id),
                  ),
                ),
            ]),
          ),
          const Divider(color: Colors.white12, height: 1),
          ListTile(
            leading: const Icon(Icons.public, color: gold),
            title: Text(text(market?['name']).isEmpty ? 'عُمان' : text(market!['name']), style: const TextStyle(color: Colors.white)),
            subtitle: Text(text(market?['currency_code']).isEmpty ? 'OMR' : text(market!['currency_code']),
                style: const TextStyle(color: Colors.white60)),
          ),
          ListTile(
            leading: Icon(state.isGuest ? Icons.login_rounded : Icons.logout, color: Colors.white70),
            title: Text(state.isGuest ? 'تسجيل الدخول أو إنشاء حساب' : 'تسجيل الخروج', style: const TextStyle(color: Colors.white)),
            onTap: () {
              Navigator.pop(context);
              state.isGuest ? state.leaveGuest() : state.logout();
            },
          ),
        ]),
      ),
    );
  }
}

/// The bottom bar: every page of the workspace, scrolling sideways when it does not fit.
class _BottomBar extends StatefulWidget {
  const _BottomBar({required this.pages, required this.current, required this.onSelect});

  final List<_Page> pages;
  final String current;
  final ValueChanged<String> onSelect;

  @override
  State<_BottomBar> createState() => _BottomBarState();
}

class _BottomBarState extends State<_BottomBar> {
  final Map<String, GlobalKey> _keys = {};

  @override
  void didUpdateWidget(_BottomBar old) {
    super.didUpdateWidget(old);
    if (old.current != widget.current) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final target = _keys[widget.current]?.currentContext;
        if (target != null) Scrollable.ensureVisible(target, duration: const Duration(milliseconds: 250), alignment: 0.5);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(color: Colors.white, border: Border(top: BorderSide(color: line))),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 66,
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 6),
            child: Row(children: [
              for (final page in widget.pages)
                _BottomItem(
                  key: _keys.putIfAbsent(page.id, GlobalKey.new),
                  page: page,
                  active: page.id == widget.current,
                  onTap: () => widget.onSelect(page.id),
                ),
            ]),
          ),
        ),
      ),
    );
  }
}

class _BottomItem extends StatelessWidget {
  const _BottomItem({super.key, required this.page, required this.active, required this.onTap});

  final _Page page;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
        selected: active,
        button: true,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: Container(
            constraints: const BoxConstraints(minWidth: 72),
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 3),
                decoration: BoxDecoration(color: active ? goldSoft : null, borderRadius: BorderRadius.circular(14)),
                child: Badge(
                  isLabelVisible: page.badge > 0,
                  label: Text('${page.badge}'),
                  child: Icon(page.icon, color: active ? brand : muted, size: 22),
                ),
              ),
              const SizedBox(height: 3),
              Text(page.label,
                  style: TextStyle(fontSize: 11, color: active ? brand : muted, fontWeight: active ? FontWeight.w800 : FontWeight.w500)),
            ]),
          ),
        ),
      );
}

class _AdminNotice extends StatelessWidget {
  const _AdminNotice({required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.admin_panel_settings_outlined, size: 56, color: brand),
            const SizedBox(height: 12),
            const Text('لوحة الإدارة متاحة في الموقع', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 16),
            FilledButton.icon(
              onPressed: () => launchUrl(Uri.parse('$apiBaseUrl/admin/'), mode: LaunchMode.inAppBrowserView),
              icon: const Icon(Icons.open_in_new),
              label: const Text('فتح لوحة الإدارة'),
            ),
          ]),
        ),
      );
}
