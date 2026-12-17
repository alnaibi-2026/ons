import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import 'account_screen.dart';
import 'api.dart';
import 'app_state.dart';
import 'auth_screen.dart';
import 'business_screens.dart';
import 'customer_screens.dart';
import 'widgets.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('ar');
  final state = AppState(OnsApi());
  runApp(OnsApp(state: state));
  await state.start();
}

class OnsApp extends StatefulWidget {
  const OnsApp({super.key, required this.state});

  final AppState state;

  @override
  State<OnsApp> createState() => _OnsAppState();
}

class _OnsAppState extends State<OnsApp> {
  final _messenger = GlobalKey<ScaffoldMessengerState>();

  @override
  void initState() {
    super.initState();
    widget.state.onMessage = (message, {bool error = false}) {
      _messenger.currentState
        ?..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message), backgroundColor: error ? bad : brandDeep));
    };
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'أنس',
      debugShowCheckedModeBanner: false,
      scaffoldMessengerKey: _messenger,
      theme: onsTheme(),
      locale: const Locale('ar', 'OM'),
      supportedLocales: const [Locale('ar', 'OM'), Locale('ar'), Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: ListenableBuilder(
        listenable: widget.state,
        builder: (context, _) {
          final state = widget.state;
          if (!state.ready) return const _Splash();
          if (state.user == null) return AuthScreen(state: state);
          if (state.data.isEmpty) return _LoadFailed(state: state);
          return HomeShell(key: ValueKey(state.role), state: state);
        },
      ),
    );
  }
}

class _Splash extends StatelessWidget {
  const _Splash();

  @override
  Widget build(BuildContext context) => const Scaffold(
        backgroundColor: brand,
        body: Center(child: Text('أنس', style: TextStyle(color: gold, fontSize: 48, fontWeight: FontWeight.w900))),
      );
}

class _LoadFailed extends StatelessWidget {
  const _LoadFailed({required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              EmptyState('تعذر تحميل البيانات', detail: state.error ?? '', icon: Icons.wifi_off),
              FilledButton(
                onPressed: state.loading ? null : () => state.reload().catchError((_) {}),
                child: const Text('أعد المحاولة'),
              ),
              TextButton(onPressed: state.logout, child: const Text('تسجيل الخروج')),
            ]),
          ),
        ),
      );
}

class _Section {
  const _Section(this.label, this.icon, this.build, {this.badge = 0});

  final String label;
  final IconData icon;
  final Widget Function() build;
  final int badge;
}

class HomeShell extends StatefulWidget {
  const HomeShell({super.key, required this.state});

  final AppState state;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  List<_Section> _sections() {
    final state = widget.state;
    final unread = state.notifications.where((item) => item['read'] != true).length;
    final notifications = _Section('الإشعارات', Icons.notifications_outlined, () => NotificationsTab(state: state), badge: unread);
    final account = _Section('حسابي', Icons.person_outline, () => AccountTab(state: state));
    switch (state.role) {
      case 'owner':
        final open = state.bookings.where((booking) => booking['status'] == 'pending' || booking['deposit_status'] == 'awaiting_owner').length;
        return [
          _Section('الطلبات', Icons.event_note_outlined, () => OwnerBookingsTab(state: state), badge: open),
          _Section('قاعاتي', Icons.apartment_outlined, () => OwnerVenuesTab(state: state)),
          _Section('المستحقات', Icons.account_balance_wallet_outlined, () => OwnerBalancesTab(state: state)),
          notifications,
          account,
        ];
      case 'provider':
        final open = state.serviceBookings.where((booking) => booking['status'] == 'pending').length;
        return [
          _Section('الطلبات', Icons.event_note_outlined, () => ProviderBookingsTab(state: state), badge: open),
          _Section('خدماتي', Icons.room_service_outlined, () => ProviderServicesTab(state: state)),
          _Section('المستحقات', Icons.account_balance_wallet_outlined, () => ProviderBalancesTab(state: state)),
          notifications,
          account,
        ];
      default:
        return [
          _Section('القاعات', Icons.apartment_outlined, () => DiscoverTab(state: state)),
          _Section('الخدمات', Icons.room_service_outlined, () => ServicesTab(state: state)),
          _Section('حجوزاتي', Icons.event_available_outlined, () => MyBookingsTab(state: state)),
          notifications,
          account,
        ];
    }
  }

  @override
  Widget build(BuildContext context) {
    final sections = _sections();
    final index = _index.clamp(0, sections.length - 1);
    final current = sections[index];
    return Scaffold(
      appBar: AppBar(
        title: Text(current.label, style: const TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          if (widget.state.loading)
            const Padding(
              padding: EdgeInsets.all(16),
              child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
            ),
        ],
      ),
      body: current.build(),
      bottomNavigationBar: NavigationBar(
        selectedIndex: index,
        onDestinationSelected: (value) => setState(() => _index = value),
        destinations: [
          for (final section in sections)
            NavigationDestination(
              icon: Badge(isLabelVisible: section.badge > 0, label: Text('${section.badge}'), child: Icon(section.icon)),
              label: section.label,
            ),
        ],
      ),
    );
  }
}
