import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';
import 'package:ons_mobile/main.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('login page renders Anas branding and fields',
      (WidgetTester tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(const OnsApp());
    await tester.pump(const Duration(seconds: 2));

    expect(find.text('أنس'), findsOneWidget);
    expect(find.text('البريد الإلكتروني'), findsOneWidget);
    expect(find.text('كلمة المرور'), findsOneWidget);
    expect(find.byType(FilledButton), findsOneWidget);
    expect(find.byType(OutlinedButton), findsOneWidget);
  });
}
