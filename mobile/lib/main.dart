import 'dart:math' as math;

import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import 'i18n.dart';

import 'api.dart';
import 'app_state.dart';
import 'auth_screen.dart';
import 'format.dart';
import 'shell.dart';
import 'widgets.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('ar');
  await initializeDateFormatting('en');
  final state = AppState(OnsApi());
  runApp(OnsApp(state: state));
  await state.start();
}

/// Closes the message at the bottom when a new page or dialog opens, so it never covers that page's buttons.
class _HideMessagesOnPush extends NavigatorObserver {
  _HideMessagesOnPush(this.messenger);

  final GlobalKey<ScaffoldMessengerState> messenger;

  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) {
    if (route is PageRoute) messenger.currentState?.hideCurrentSnackBar();
  }
}

class OnsApp extends StatefulWidget {
  const OnsApp({super.key, required this.state, this.introDuration = const Duration(seconds: 5)});

  final AppState state;

  /// How long the opening animation shows at least (the website shows its intro for about as long).
  final Duration introDuration;

  @override
  State<OnsApp> createState() => _OnsAppState();
}

class _OnsAppState extends State<OnsApp> {
  final _messenger = GlobalKey<ScaffoldMessengerState>();
  late bool _introDone = widget.introDuration == Duration.zero;

  @override
  void initState() {
    super.initState();
    if (!_introDone) {
      Future<void>.delayed(widget.introDuration, () {
        if (mounted) setState(() => _introDone = true);
      });
    }
    widget.state.onMessage = (message, {bool error = false}) {
      _messenger.currentState
        ?..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message), backgroundColor: error ? bad : brandDeep));
    };
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.state,
      builder: (context, _) => MaterialApp(
      key: ValueKey(appLanguage),
      title: 'أنس',
      debugShowCheckedModeBanner: false,
      scaffoldMessengerKey: _messenger,
      navigatorObservers: [_HideMessagesOnPush(_messenger)],
      theme: onsTheme(),
      locale: isEnglish ? const Locale('en') : const Locale('ar', 'OM'),
      supportedLocales: const [Locale('ar', 'OM'), Locale('ar'), Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: ListenableBuilder(
        listenable: widget.state,
        builder: (context, _) {
          final state = widget.state;
          if (!state.ready || !_introDone) return const _Splash();
          if (state.user == null) return AuthScreen(state: state);
          if (state.data.isEmpty) return _LoadFailed(state: state);
          return HomeShell(key: ValueKey(state.role), state: state);
        },
      ),
      ),
    );
  }
}

/// Opening animation, like the website's: the logo rises in, gold sparks burst above it,
/// then the greeting fades in.
class _Splash extends StatefulWidget {
  const _Splash();

  @override
  State<_Splash> createState() => _SplashState();
}

class _SplashState extends State<_Splash> with TickerProviderStateMixin {
  // The logo and greeting come in once; then the sparks and the pulse repeat
  // until the app is ready, so the five-second welcome never stands still.
  late final AnimationController _controller = AnimationController(vsync: this, duration: const Duration(milliseconds: 1500))
    ..addStatusListener((status) {
      if (status == AnimationStatus.completed) _loop.repeat();
    })
    ..forward();
  late final AnimationController _loop = AnimationController(vsync: this, duration: const Duration(milliseconds: 1750));

  @override
  void dispose() {
    _controller.dispose();
    _loop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final logoIn = CurvedAnimation(parent: _controller, curve: const Interval(0, .4, curve: Curves.easeOutBack));
    final pulse = TweenSequence<double>([
      TweenSequenceItem(tween: ConstantTween(1), weight: 45),
      TweenSequenceItem(tween: Tween(begin: 1, end: 1.04), weight: 20),
      TweenSequenceItem(tween: Tween(begin: 1.04, end: 1), weight: 35),
    ]);
    final textIn = CurvedAnimation(parent: _controller, curve: const Interval(.35, .8, curve: Curves.easeOut));
    final height = MediaQuery.sizeOf(context).height;
    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: RadialGradient(colors: [Color(0xFF70243E), Color(0xFF350B1B)], radius: .9),
        ),
        alignment: Alignment.center,
        child: AnimatedBuilder(
          animation: Listenable.merge([_controller, _loop]),
          builder: (context, _) {
            final looping = _controller.isCompleted;
            final beat = looping ? _loop.value : _controller.value;
            return Column(mainAxisSize: MainAxisSize.min, children: [
            Stack(alignment: Alignment.topCenter, clipBehavior: Clip.none, children: [
              Opacity(
                opacity: logoIn.value.clamp(0, 1),
                child: Transform.translate(
                  offset: Offset(0, 14 * (1 - logoIn.value)),
                  child: Transform.scale(
                    scale: (.9 + .1 * logoIn.value) * pulse.transform(beat),
                    child: Image.asset('assets/images/logo.png', height: (height * .32).clamp(170, 280)),
                  ),
                ),
              ),
              Positioned(top: 12, child: CustomPaint(painter: _SparksPainter(beat))),
            ]),
            const SizedBox(height: 22),
            Opacity(
              opacity: textIn.value,
              child: Transform.translate(
                offset: Offset(0, 10 * (1 - textIn.value)),
                child: const Column(children: [
                  Text('حيث تبدأ حكاية الفرح',
                      style: TextStyle(color: Color(0xFFF3D9B7), fontSize: 26, fontWeight: FontWeight.w800)),
                  SizedBox(height: 6),
                  Text('لكل مناسبة، مكان يليق بها', style: TextStyle(color: Color(0xFFE8CBA2), fontSize: 15)),
                ]),
              ),
            ),
          ]);
          },
        ),
      ),
    );
  }
}

/// Twelve gold and pink sparks that fly out from above the logo and fade, as on the website.
class _SparksPainter extends CustomPainter {
  _SparksPainter(this.t);

  final double t;
  static const _targets = [
    Offset(-4, -5), Offset(-3, -6.5), Offset(-1.6, -7.3), Offset(0, -7.8), Offset(1.6, -7.3), Offset(3, -6.5),
    Offset(4, -5), Offset(-3.2, -3.5), Offset(-1.8, -4), Offset(-.6, -5.3), Offset(1.8, -4), Offset(3.2, -3.5),
  ];
  static const _colors = [Color(0xFFFFE3A3), Color(0xFFFFAFAD), Color(0xFFFFF8DF), Color(0xFFFFC98F)];

  @override
  void paint(Canvas canvas, Size size) {
    // Sparks run from 20% to 80% of the animation.
    final p = ((t - .2) / .6).clamp(0.0, 1.0);
    if (p == 0 || p == 1) return;
    const unit = 16.0;
    final travel = Curves.easeOut.transform(math.min(1, p / .55));
    final fade = p < .2 ? p / .2 : p > .55 ? 1 - (p - .55) / .45 : 1.0;
    for (var i = 0; i < _targets.length; i++) {
      final target = _targets[i] * unit * travel;
      final color = _colors[i % _colors.length].withValues(alpha: fade);
      final glow = Paint()
        ..color = color.withValues(alpha: fade * .45)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 5);
      canvas.drawCircle(target, 5, glow);
      canvas.drawCircle(target, 2.4 * (1 - .5 * math.max(0, p - .55)), Paint()..color = color);
    }
  }

  @override
  bool shouldRepaint(_SparksPainter old) => old.t != t;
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
