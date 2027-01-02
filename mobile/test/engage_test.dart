import 'package:flutter_test/flutter_test.dart';
import 'package:ons_mobile/engage.dart';

void main() {
  // The same cases as the website test; the server (pricing-rules.js) gives these prices.
  final rules = {
    'unit': 'amount',
    'weekdays': [0, -10, 0, 0, 25, 15.5, 0],
    'seasons': [
      {'name': 'العيد', 'from': '2099-03-01', 'to': '2099-03-05', 'amount': 40}
    ],
  };

  test('a season wins over the weekday; amounts in rials are added to the package price', () {
    expect(priceForDate(400, rules, '2099-03-02').price, 440);
    expect(priceForDate(400, rules, '2099-03-02').label, 'العيد');
    // 2099-03-06 is a Friday (+15.5), 2099-03-09 a Monday (-10), 2099-03-11 a Wednesday (no rule).
    expect(priceForDate(333.25, rules, '2099-03-06').price, 348.75);
    expect(priceForDate(333.25, rules, '2099-03-09').price, 323.25);
    expect(priceForDate(333.25, rules, '2099-03-11').amount, 0);
    expect(priceForDate(1, rules, '2099-03-09').price, 1);
    expect(priceForDate(400, null, '2099-03-02').price, 400);
    expect(priceForDate(400, rules, '').price, 400);
    expect(priceForDate(400, {'weekdays': [0, 0, 0, 0, 0, 20, 0], 'seasons': []}, '2099-03-06').price, 400, reason: 'old percentage rules are ignored');
    expect(hasPricingRules(rules), isTrue);
    expect(hasPricingRules({'unit': 'amount', 'weekdays': [0, 0, 0, 0, 0, 0, 0], 'seasons': []}), isFalse);
  });

  test('the Hijri date follows Umm al-Qura', () {
    // 1 Ramadan 1447 is 18 February 2026 in the Umm al-Qura calendar.
    expect(hijriLabel('2026-02-18'), '1 رمضان 1447 هـ');
    expect(hijriLabel(''), '');
  });
}
