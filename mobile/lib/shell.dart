import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';
import 'package:url_launcher/url_launcher.dart';

import 'account_screen.dart';
import 'api.dart';
import 'app_state.dart';
import 'engage.dart';
import 'business_screens.dart';
import 'customer_pages.dart';
import 'customer_screens.dart';
import 'format.dart';
import 'owner_pages.dart';
import 'partner_packages.dart';
import 'widgets.dart';

class _Page {
  const _Page(this.id, this.label, this.icon, this.build, {this.badge = 0, this.bar = '', this.menu = true});

  final String id;
  final String label;
  final IconData icon;
  final Widget Function() build;
  final int badge;

  /// The short label in the bottom bar; empty pages are reached from «المزيد» (the side menu).
  final String bar;

  /// Whether the page is listed in the side menu.
  final bool menu;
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
        final open = state.bookings
            .where((booking) =>
                booking['status'] == 'pending' ||
                booking['status'] == 'awaiting_payment' ||
                booking['status'] == 'confirmed' && booking['reschedule_status'] == 'pending')
            .length;
        return [
          _Page('owner-home', 'لوحة التحكم', Icons.dashboard_outlined, () => OwnerDashboardTab(state: state, go: _go), bar: 'الرئيسية'),
          _Page('owner-bookings', 'طلبات الحجوزات', Icons.event_note_outlined, () => OwnerBookingsTab(state: state), badge: open, bar: 'الطلبات'),
          _Page('messages', 'الرسائل', Icons.chat_bubble_outline, () => MessagesTab(state: state), badge: unreadMessages(state)),
          _Page('owner-calendar', 'التقويم والمواعيد', Icons.calendar_month_outlined, () => OwnerCalendarTab(state: state, go: _go), bar: 'التقويم'),
          _Page('owner-venues', 'إدارة القاعات', Icons.apartment_outlined, () => OwnerVenuesTab(state: state), bar: 'قاعاتي'),
          _Page('owner-reviews', 'التقييمات', Icons.star_outline_rounded, () => OwnerReviewsTab(state: state)),
          _Page('owner-payments', 'المالية والتسويات', Icons.account_balance_wallet_outlined, () => OwnerBalancesTab(state: state)),
          _Page('partner-packages', 'الباقات والإعلانات', Icons.campaign_outlined, () => PartnerPackagesTab(state: state)),
          _Page('account', 'حسابي', Icons.person_outline, () => AccountTab(state: state)),
        ];
      case 'provider':
        final open = state.serviceBookings.where((booking) => booking['status'] == 'pending').length;
        return [
          _Page('provider-home', 'خدماتي', Icons.star_outline_rounded, () => ProviderServicesTab(state: state), bar: 'خدماتي'),
          _Page('provider-bookings', 'طلبات الخدمات', Icons.event_note_outlined, () => ProviderBookingsTab(state: state), badge: open, bar: 'الطلبات'),
          _Page('messages', 'الرسائل', Icons.chat_bubble_outline, () => MessagesTab(state: state), badge: unreadMessages(state)),
          _Page('service-payouts', 'تحويلاتي', Icons.account_balance_wallet_outlined, () => ProviderBalancesTab(state: state), bar: 'تحويلاتي'),
          _Page('partner-packages', 'الباقات والرسوم', Icons.campaign_outlined, () => PartnerPackagesTab(state: state), bar: 'الباقات'),
          _Page('account', 'حسابي', Icons.person_outline, () => AccountTab(state: state), bar: 'حسابي'),
        ];
      case 'admin':
        return [
          _Page('admin', 'لوحة الإدارة', Icons.admin_panel_settings_outlined, () => _AdminNotice(state: state)),
          _Page('account', 'حسابي', Icons.person_outline, () => AccountTab(state: state)),
        ];
      default:
        bool waiting(Map<String, dynamic> booking) => booking['status'] == 'pending' || booking['status'] == 'awaiting_payment';
        final open = state.isGuest ? 0 : state.bookings.where(waiting).length + state.serviceBookings.where(waiting).length;
        return [
          _Page('discover', 'البحث', Icons.search, () => DiscoverTab(state: state), bar: 'البحث'),
          _Page('offers', 'العروض', Icons.local_offer_outlined, () => OffersTab(state: state), bar: 'العروض'),
          _Page('services', 'خدمات المناسبات', Icons.room_service_outlined, () => ServicesTab(state: state), bar: 'الخدمات'),
          _Page('my-bookings', 'حجوزاتي', Icons.event_note_outlined, () => _BookingsHub(state: state, go: _go), badge: open, bar: 'حجوزاتي'),
          // Older links to the service bookings page open the same page on its services tab.
          _Page('service-bookings', 'حجوزاتي', Icons.event_note_outlined, () => _BookingsHub(state: state, go: _go, services: true), menu: false),
          if (!state.isGuest) _Page('messages', 'الرسائل', Icons.chat_bubble_outline, () => MessagesTab(state: state), badge: unreadMessages(state)),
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
      bottomNavigationBar: state.role == 'admin'
          ? null
          : _BottomBar(pages: pages, current: current.id, onSelect: _go, onMore: () => _scaffold.currentState?.openDrawer()),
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
              for (final page in pages.where((page) => page.menu))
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

/// The bottom bar: up to four main pages and «المزيد», which opens the side menu with every page.
class _BottomBar extends StatelessWidget {
  const _BottomBar({required this.pages, required this.current, required this.onSelect, required this.onMore});

  final List<_Page> pages;
  final String current;
  final ValueChanged<String> onSelect;
  final VoidCallback onMore;

  @override
  Widget build(BuildContext context) {
    final main = pages.where((page) => page.bar.isNotEmpty).toList();
    final rest = pages.where((page) => page.bar.isEmpty && page.menu).toList();
    final inMain = main.any((page) => page.id == current) || pages.any((page) => page.id == current && !page.menu);
    return Container(
      decoration: const BoxDecoration(color: Colors.white, border: Border(top: BorderSide(color: line))),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 66,
          child: Row(children: [
            for (final page in main)
              Expanded(
                child: _BottomItem(
                  label: page.bar,
                  icon: page.icon,
                  badge: page.badge,
                  active: page.id == current || (page.id == 'my-bookings' && current == 'service-bookings'),
                  onTap: () => onSelect(page.id),
                ),
              ),
            if (rest.isNotEmpty)
              Expanded(
                child: _BottomItem(
                  label: 'المزيد',
                  icon: Icons.menu_rounded,
                  badge: rest.fold(0, (sum, page) => sum + page.badge),
                  active: !inMain,
                  onTap: onMore,
                ),
              ),
          ]),
        ),
      ),
    );
  }
}

class _BottomItem extends StatelessWidget {
  const _BottomItem({required this.label, required this.icon, required this.badge, required this.active, required this.onTap});

  final String label;
  final IconData icon;
  final int badge;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
        selected: active,
        button: true,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 6),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 3),
                decoration: BoxDecoration(color: active ? goldSoft : null, borderRadius: BorderRadius.circular(14)),
                child: Badge(
                  isLabelVisible: badge > 0,
                  label: Text('$badge'),
                  child: Icon(icon, color: active ? brand : muted, size: 22),
                ),
              ),
              const SizedBox(height: 3),
              Text(label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 11, color: active ? brand : muted, fontWeight: active ? FontWeight.w800 : FontWeight.w500)),
            ]),
          ),
        ),
      );
}

/// The customer's venue and service bookings on one page, one tab each.
class _BookingsHub extends StatelessWidget {
  const _BookingsHub({required this.state, required this.go, this.services = false});

  final AppState state;
  final GoTo go;
  final bool services;

  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 2,
        initialIndex: services ? 1 : 0,
        child: Column(children: [
          Material(
            color: Colors.white,
            child: TabBar(
              labelColor: brand,
              unselectedLabelColor: muted,
              indicatorColor: gold,
              tabs: [Tab(text: tr('القاعات')), Tab(text: tr('الخدمات'))],
            ),
          ),
          Expanded(
            child: TabBarView(children: [
              MyBookingsTab(state: state, go: go),
              ServiceBookingsTab(state: state, go: go),
            ]),
          ),
        ]),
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
