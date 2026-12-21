import 'package:material_ui/material_ui.dart' hide Text;

import 'app_state.dart';
import 'application_forms.dart';
import 'format.dart';
import 'i18n.dart';
import 'widgets.dart';

/// Thawani does not return card payments, so money owed to a customer is sent by bank transfer
/// to the account they keep here.
Map<String, dynamic>? refundAccountOf(AppState state) {
  final account = state.data['refundAccount'];
  return account is Map ? Map<String, dynamic>.from(account) : null;
}

/// How many of the customer's bookings have money waiting to go back to them.
int refundsWaiting(AppState state) =>
    [...state.bookings, ...state.serviceBookings].where((booking) => booking['refund_status'] == 'due').length;

bool refundAccountMissing(AppState state) => !state.isGuest && refundAccountOf(state) == null && refundsWaiting(state) > 0;

void openRefundAccount(BuildContext context, AppState state) =>
    Navigator.push(context, MaterialPageRoute(builder: (_) => RefundAccountPage(state: state)));

/// Shown above the bookings and settings while a refund waits for the customer's account.
class RefundAccountNotice extends StatelessWidget {
  const RefundAccountNotice({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    if (!refundAccountMissing(state)) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Card(
        color: goldSoft,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('لك مبلغ مسترد بانتظار حسابك البنكي', style: TextStyle(fontWeight: FontWeight.w800)),
            const SizedBox(height: 4),
            const Text('نُرجع المبالغ بتحويل بنكي. أضف حسابك ليصلك المبلغ.'),
            const SizedBox(height: 10),
            FilledButton.icon(
              key: const Key('refund-account-notice'),
              onPressed: () => openRefundAccount(context, state),
              icon: const Icon(Icons.account_balance_outlined),
              label: const Text('إضافة الحساب البنكي'),
            ),
          ]),
        ),
      ),
    );
  }
}

class RefundAccountPage extends StatefulWidget {
  const RefundAccountPage({super.key, required this.state});

  final AppState state;

  @override
  State<RefundAccountPage> createState() => _RefundAccountPageState();
}

class _RefundAccountPageState extends State<RefundAccountPage> {
  final _form = GlobalKey<FormState>();
  late final Map<String, dynamic> _saved = refundAccountOf(widget.state) ?? {};
  late String _bank = text(_saved['bank_name']);
  late final _holder = TextEditingController(text: text(_saved['account_name']));
  late final _number = TextEditingController(text: text(_saved['account_number']));
  late final _iban = TextEditingController(text: text(_saved['iban']));
  bool _saving = false;

  @override
  void dispose() {
    _holder.dispose();
    _number.dispose();
    _iban.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_form.currentState?.validate() ?? false)) {
      widget.state.onMessage?.call('راجع الحقول المطلوبة المظللة بالأحمر.', error: true);
      return;
    }
    setState(() => _saving = true);
    final saved = await widget.state.act(
      () => widget.state.api.put('/api/customer/refund-account', {
        'bank_name': _bank,
        'account_name': _holder.text.trim(),
        'account_number': _number.text.trim(),
        'iban': _iban.text.trim(),
      }),
      success: 'حُفظ حساب استرداد المبالغ.',
    );
    if (!mounted) return;
    setState(() => _saving = false);
    if (saved) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final banks = _bank.isEmpty || omanBanks.contains(_bank) ? omanBanks : [_bank, ...omanBanks];
    return Scaffold(
      appBar: AppBar(title: const Text('حساب استرداد المبالغ')),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          const Text('نُرجع المبالغ المستحقة بتحويل بنكي', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          const SizedBox(height: 6),
          const Text('يُستخدم هذا الحساب فقط لإرجاع المبالغ المستحقة لك، ولا يراه إلا فريق الإدارة.', style: TextStyle(color: muted)),
          const SizedBox(height: 16),
          DropdownButtonFormField<String>(
            key: const Key('refund-bank'),
            isExpanded: true,
            initialValue: _bank.isEmpty ? null : _bank,
            decoration: InputDecoration(labelText: tr('البنك')),
            items: [for (final bank in banks) DropdownMenuItem(value: bank, child: Text(bank, overflow: TextOverflow.ellipsis))],
            onChanged: (value) => setState(() => _bank = value ?? ''),
            validator: (value) => (value ?? '').isEmpty ? tr('اختر البنك') : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            key: const Key('refund-holder'),
            controller: _holder,
            maxLength: 120,
            decoration: InputDecoration(labelText: tr('اسم صاحب الحساب كما في البنك')),
            validator: (value) => (value ?? '').trim().length < 2 ? tr('اكتب اسم صاحب الحساب.') : null,
          ),
          TextFormField(
            key: const Key('refund-number'),
            controller: _number,
            keyboardType: TextInputType.number,
            textDirection: TextDirection.ltr,
            maxLength: 24,
            decoration: InputDecoration(labelText: tr('رقم الحساب')),
            validator: (value) => RegExp(r'^\d{6,20}$').hasMatch((value ?? '').replaceAll(RegExp(r'\s'), ''))
                ? null
                : tr('رقم الحساب البنكي يتكون من 6 إلى 20 رقمًا.'),
          ),
          TextFormField(
            key: const Key('refund-iban'),
            controller: _iban,
            textDirection: TextDirection.ltr,
            maxLength: 40,
            decoration: InputDecoration(labelText: tr('رقم IBAN (اختياري)')),
            validator: (value) {
              final iban = (value ?? '').replaceAll(RegExp(r'\s'), '').toUpperCase();
              return iban.isEmpty || RegExp(r'^[A-Z]{2}[A-Z0-9]{13,32}$').hasMatch(iban) ? null : tr('رقم الآيبان غير صالح.');
            },
          ),
          const SizedBox(height: 12),
          FilledButton(
            key: const Key('refund-save'),
            onPressed: _saving ? null : _save,
            child: Text(_saving ? 'جارٍ الحفظ…' : 'حفظ الحساب'),
          ),
        ]),
      ),
    );
  }
}
