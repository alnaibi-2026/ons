// Password recovery, printable receipts and Thawani checkout. Loaded before app.js and uses its helpers.

function openPasswordRecovery(phone = '') {
  // What was typed in the sign-in box decides: an email gets an email code, anything else a WhatsApp code.
  const typed = String(document.querySelector('#auth-form [name="email"]')?.value || '').trim();
  if (state.phoneLoginEnabled && (phone || !typed.includes('@'))) {
    openPhonePasswordRecovery(phone || typed.replace(/\D/g, '').slice(-8));
    return;
  }
  openDialog({
    title: 'استعادة كلمة المرور',
    eyebrow: 'نرسل رمزًا إلى بريدك',
    body: `<label class="form-field"><span>البريد الإلكتروني <b>*</b></span><input name="email" type="email" autocomplete="username" maxlength="254" required value="${h(document.querySelector('#auth-form [name="email"]')?.value || state.authEmail)}" /></label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال الرمز', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const email = String(form.get('email') || '').trim();
      const result = await api('/api/auth/otp/request', { method: 'POST', body: { channel: 'email', identifier: email, purpose: 'reset' } });
      openNewPassword(email, result.dev_code);
    },
  });
}

/** A forgotten password by phone: a WhatsApp code to the number, then a new password. */
function openPhonePasswordRecovery(phone = '') {
  openDialog({
    title: 'استعادة كلمة المرور',
    eyebrow: 'نرسل رمزًا على واتساب',
    body: `<label class="form-field"><span>رقم الهاتف العُماني <b>*</b></span><div class="oman-phone-input"><span dir="ltr">+968</span><input name="phone" type="tel" autocomplete="tel" maxlength="8" inputmode="numeric" pattern="[79][0-9]{7}" placeholder="9XXXXXXX" required value="${h(phone)}" /></div></label><p class="help-text">إذا كان حسابك بالبريد الإلكتروني فقط، اكتب بريدك في خانة الدخول ثم اضغط «نسيت كلمة المرور؟».</p>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال الرمز', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const number = `+968${String(form.get('phone') || '').replace(/\D/g, '')}`;
      const result = await api('/api/auth/otp/request', { method: 'POST', body: { channel: 'phone', identifier: number, purpose: 'reset' } });
      openNewPassword(number, result.dev_code, 'phone');
    },
  });
}

function openNewPassword(email, devCode = '', channel = 'email') {
  const minimum = state.passwordMinLength;
  openDialog({
    title: 'كلمة مرور جديدة',
    eyebrow: 'استعادة كلمة المرور',
    body: `<div class="form-grid"><p class="help-text form-field full">${channel === 'phone' ? 'إذا كان الرقم مسجلًا لدينا فسيصلك على واتساب رمز من 6 أرقام صالح لمدة 10 دقائق.' : 'إذا كان البريد مسجلًا لدينا فسيصلك رمز من 6 أرقام صالح لمدة 10 دقائق.'}${devCode ? ` <strong>رمز التجربة: ${h(devCode)}</strong>` : ''}</p>
      <label class="form-field full"><span>رمز التحقق <b>*</b></span><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="000000" /></label>
      <label class="form-field"><span>كلمة المرور الجديدة <b>*</b></span><input name="new_password" type="password" autocomplete="new-password" minlength="${minimum}" maxlength="200" required /></label>
      <label class="form-field"><span>تأكيد كلمة المرور الجديدة <b>*</b></span><input name="confirm_password" type="password" autocomplete="new-password" minlength="${minimum}" maxlength="200" required /></label>
      ${passwordRulesNote(minimum)}<p class="help-text form-field full">سيُسجّل خروج حسابك من جميع الأجهزة.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ كلمة المرور', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const password = String(form.get('new_password') || '');
      if (password !== form.get('confirm_password')) throw new Error('تأكيد كلمة المرور الجديدة غير مطابق.');
      await api('/api/auth/password/reset', { method: 'POST', body: { channel, identifier: email, code: String(form.get('code') || '').trim(), new_password: password } });
      if (channel === 'email') state.authEmail = email;
      else state.authMethod = 'phone';
      state.authMode = 'login';
      closeDialog();
      render();
      toast('تم تغيير كلمة المرور. سجّل الدخول بها الآن.');
    },
  });
}

const canPrintReceipt = (booking) => ['paid', 'refunded'].includes(booking.payment_status);

function receiptMarkup(booking) {
  const methods = { bank_card: 'بطاقة بنكية', digital_wallet: 'محفظة رقمية', apple_pay: 'Apple Pay', samsung_pay: 'Samsung Pay', bank_transfer: 'تحويل بنكي' };
  const row = (label, value) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`;
  const amount = (value) => money(value, booking.currency);
  return `<header><img src="/ons-logo.jpg" alt="" /><div><h1>إيصال حجز</h1><p>${h(state.platformName)}</p></div></header>
    ${/^TST-/.test(booking.provider_reference || '') || state.data.paymentMode !== 'live' ? '<p class="receipt-test">إيصال تجريبي: لم تُحصَّل أموال حقيقية.</p>' : ''}
    <table><tbody>${row('رقم الحجز', `<bdi>${h(booking.id)}</bdi>`)}${row('العميل', h(booking.customer || state.user.name))}${row('القاعة', h(booking.venue))}
      ${row('التاريخ', h(dateLabel(booking.date, { day: 'numeric', month: 'long', year: 'numeric' })))}${row('الوقت', `<bdi>${h(booking.start)}–${h(booking.end)}</bdi>`)}
      ${row('الضيوف', number(booking.guests))}${row('الباقة', h(booking.package))}</tbody></table>
    <table><tbody>${row('الباقة والخدمات', amount(booking.price + booking.extra))}${row('الضريبة', amount(booking.tax))}
      ${booking.deposit > 0 ? row('التأمين', amount(booking.deposit)) : ''}<tr class="receipt-total"><th scope="row">الإجمالي المدفوع</th><td>${amount(booking.total)}</td></tr></tbody></table>
    <table><tbody>${row('طريقة الدفع', h(methods[booking.payment_method] || '—'))}${booking.provider_reference ? row('مرجع الدفع', `<bdi>${h(booking.provider_reference)}</bdi>`) : ''}
      ${booking.payment_status === 'refunded' ? row('الحالة', 'مسترد') : row('الحالة', booking.status === 'cancelled' ? 'ملغي بعد الدفع' : 'مدفوع ومؤكد')}
      ${booking.refund_due > 0 ? row(booking.refund_status === 'recorded' ? 'المبلغ المعاد' : 'المبلغ المستحق إرجاعه', amount(booking.refund_due)) : ''}</tbody></table>`;
}

/** Printing lets the browser produce the PDF, which shapes Arabic correctly without shipping fonts. */
function printReceipt(booking) {
  let receipt = document.getElementById('print-receipt');
  if (!receipt) {
    receipt = document.createElement('section');
    receipt.id = 'print-receipt';
    document.body.append(receipt);
  }
  receipt.innerHTML = receiptMarkup(booking);
  const title = document.title;
  document.title = `Ons-receipt-${booking.id}`;
  document.body.classList.add('printing-receipt');
  window.addEventListener('afterprint', () => {
    document.title = title;
    document.body.classList.remove('printing-receipt');
  }, { once: true });
  // Wait for the translation observer and the logo before opening the print view.
  const logo = receipt.querySelector('img');
  Promise.resolve(logo.decode?.()).catch(() => {}).then(() => window.setTimeout(() => {
    if (window.OnsAndroid?.print) window.OnsAndroid.print();
    else window.print();
  }, 50));
}

async function startThawaniPayment(id, collection = 'bookings') {
  const result = await api(`/api/${collection}/${encodeURIComponent(id)}/thawani-checkout`, { method: 'POST', body: {} });
  if (result.paid) {
    closeDialog();
    await refresh({ message: 'اكتمل الدفع وتأكد الحجز.' });
    return;
  }
  window.location.assign(result.url);
}

function returnedPaymentId() {
  const parameters = new URLSearchParams(window.location?.search || '');
  const id = parameters.get('payment') || '';
  const serviceId = parameters.get('service_payment') || '';
  const packageId = parameters.get('package_payment') || '';
  if (/^RW-\d+$/.test(id)) return id;
  if (/^PO-[A-F0-9]{12}$/.test(packageId)) return `package:${packageId}`;
  return /^[A-Za-z0-9_-]{8,80}$/.test(serviceId) ? `service:${serviceId}` : '';
}

async function finishReturnedPayment(id) {
  window.history.replaceState(null, '', '/');
  if (id.startsWith('package:')) {
    if (state.user?.is_guest || !['owner', 'provider'].includes(state.user?.role)) return;
    state.page = 'partner-packages';
    try {
      const { paid } = await api(`/api/package-orders/${encodeURIComponent(id.slice('package:'.length))}/thawani-verify`, { method: 'POST', body: {} });
      await refresh();
      toast(paid ? 'تم الدفع وتفعيل الباقة.' : 'لم يكتمل الدفع. يمكنك المحاولة مجددًا من صفحة الباقات.', !paid);
    } catch (error) {
      render();
      toast(error.message, true);
    }
    return;
  }
  if (state.user?.is_guest || state.user?.role !== 'customer') return;
  const service = id.startsWith('service:');
  state.page = service ? 'service-bookings' : 'my-bookings';
  try {
    const { paid } = await api(`/api/${service ? 'service-bookings' : 'bookings'}/${encodeURIComponent(id.replace('service:', ''))}/thawani-verify`, { method: 'POST', body: {} });
    await refresh();
    toast(paid ? 'اكتمل الدفع وتأكد الحجز.' : 'لم يكتمل الدفع. يمكنك المحاولة مجددًا من صفحة الحجوزات.', !paid);
  } catch (error) {
    render();
    toast(error.message, true);
  }
}

const PENDING_APPLY_KEY = 'ons_pending_apply';

/**
 * The app's "apply as a venue owner / service provider" buttons open /?apply=owner|provider.
 * Remember the request until the person is signed in here, then open the form.
 */
function rememberApplyLink() {
  const parameters = new URLSearchParams(window.location?.search || '');
  const kind = parameters.get('apply');
  if (!['owner', 'provider'].includes(kind)) return;
  sessionStorage.setItem(PENDING_APPLY_KEY, kind);
  parameters.delete('apply');
  window.history.replaceState(null, '', `/${parameters.toString() ? `?${parameters}` : ''}`);
}

async function openPendingApplication() {
  const kind = sessionStorage.getItem(PENDING_APPLY_KEY);
  if (!kind || !state.user) return;
  if (state.user.is_guest) {
    toast('سجّل الدخول بحسابك لإكمال طلب الانضمام.');
    return;
  }
  sessionStorage.removeItem(PENDING_APPLY_KEY);
  if (state.user.role !== 'customer') {
    toast('انتقل إلى حساب العميل من القائمة لتقديم طلب الانضمام.', true);
    return;
  }
  state.page = 'settings';
  render();
  try {
    if (kind === 'owner') await openOwnerApplication();
    else await openProviderApplication();
  } catch (error) {
    toast(error.message, true);
  }
}

/** A review link from WhatsApp or email opens the customer's bookings, where the review button is. */
function openReviewLink() {
  const parameters = new URLSearchParams(window.location?.search || '');
  const review = parameters.get('review') || '';
  if (parameters.get('renew')) {
    // A renewal reminder links here: the packages page of the partner's workspace.
    window.history.replaceState(null, '', '/');
    if (['owner', 'provider'].includes(state.user?.role)) {
      state.page = 'partner-packages';
      render();
      toast('اضغط «جدّد» على الباقة التي تريد تجديدها.');
    } else if (state.user && !state.user.is_guest) {
      toast('انتقل إلى مساحة صاحب القاعة أو مقدم الخدمة لتجديد الباقة.');
    }
    return;
  }
  if (!review) return;
  window.history.replaceState(null, '', '/');
  if (state.user?.is_guest || state.user?.role !== 'customer') return;
  state.page = review.startsWith('service:') ? 'service-bookings' : 'my-bookings';
  render();
  toast('اضغط زر النجمة ★ على الحجز لإضافة تقييمك.');
}
