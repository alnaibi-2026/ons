'use strict';

// Ons admin panel: a standalone web app. It signs in at /api/admin/login, keeps its own
// cookies and sends X-Ons-Panel on every request, so it never shares a session with the
// public site.

const LANGUAGE_KEY = 'ons.language';
const ENGLISH = {
  'نظرة عامة': 'Overview', 'القاعات': 'Venues', 'الحجوزات': 'Bookings', 'المستخدمون': 'Users',
  'الدعم والرسائل': 'Support & messages', 'الإعلانات': 'Ads', 'التحويلات المالية': 'Payouts',
  'أنواع القاعات': 'Venue types', 'الأسواق والضرائب': 'Markets & taxes',
  'عمولات مقدمي الخدمات': 'Service provider commissions', 'بوابات وعمليات الدفع': 'Payments',
  'المستندات القانونية': 'Legal documents', 'سجل النشاط': 'Activity log',
  'بانتظار الموافقة': 'Awaiting approval', 'بانتظار الدفع': 'Awaiting payment', 'مؤكد': 'Confirmed',
  'مرفوض': 'Rejected', 'ملغي': 'Cancelled', 'منشورة': 'Published', 'قيد المراجعة': 'Under review',
  'موقوفة': 'Inactive', 'بطاقة بنكية': 'Bank card', 'محفظة رقمية': 'Digital wallet',
  'تحويل بنكي': 'Bank transfer', 'عميل': 'Customer', 'صاحب قاعة': 'Venue owner',
  'مقدم خدمات': 'Service provider', 'مدير': 'Admin', 'أعلى نتائج البحث': 'Search top',
  'ضمن نتائج البحث': 'In search results', 'قسم العروض': 'Offers section', 'ثواني': 'Thawani',
  'مخصص': 'Custom', 'سياسة الخصوصية': 'Privacy policy', 'الشروط والأحكام': 'Terms and conditions',
  'شروط أصحاب القاعات': 'Venue owner terms', 'إخلاء المسؤولية': 'Disclaimer',
  'لا توجد عناصر.': 'No items found.', 'حفظ': 'Save', 'إغلاق': 'Close', 'تأكيد': 'Confirm',
  'أكمل الحقول المطلوبة.': 'Complete all required fields.', 'تعذر إكمال الطلب. أعد المحاولة.': 'The request could not be completed. Please try again.',
  'تعذر قراءة الملف.': 'Unable to read the file.', 'انتهت الجلسة. سجّل الدخول مجددًا.': 'Your session has expired. Please sign in again.',
  'تم تنفيذ الإجراء.': 'Action completed.', 'تم التحديث.': 'Updated.', 'تم الحفظ.': 'Saved.',
  'تم تحديث الحالة.': 'Status updated.', 'تم اعتماد القاعة.': 'Venue approved.',
  'تم حفظ الإعلان.': 'Ad saved.', 'تم حفظ القاعة.': 'Venue saved.', 'تم حفظ المستند.': 'Document saved.',
  'تم قبول الإيصال.': 'Receipt accepted.', 'تمت المعالجة.': 'Resolved.',
  'تمت الموافقة على الطلب.': 'Booking approved.', 'إدارة المنصة': 'Platform administration',
  'لوحة إدارة أنس': 'Ons Admin Panel', 'تسجيل دخول المدير. هذه اللوحة مستقلة عن موقع العملاء.': 'Administrator sign-in. This panel is separate from the customer website.',
  'البريد الإلكتروني': 'Email address', 'كلمة المرور': 'Password', 'تسجيل الدخول': 'Sign in',
  'دخول تجريبي (محليًا)': 'Demo sign-in (local only)', 'مساحة الإدارة': 'Administration',
  'تسجيل الخروج': 'Sign out', 'فتح القائمة': 'Open menu', 'إغلاق القائمة': 'Close menu',
  'طلبات الدعم المفتوحة': 'Open support requests', 'إجمالي الحجوزات': 'Total bookings',
  'حجوزات مؤكدة': 'Confirmed bookings', 'إجمالي المدفوعات': 'Total payments',
  'قاعات بانتظار المراجعة': 'Venues awaiting review', 'إيصالات تحويل للمراجعة': 'Transfer receipts to review',
  'طلبات حجز بانتظار الموافقة': 'Bookings awaiting approval', 'القاعة': 'Venue', 'المدينة': 'City',
  'الإجراء': 'Action', 'اعتماد': 'Approve', 'تعديل': 'Edit', 'لا توجد قاعات بانتظار المراجعة.': 'No venues awaiting review.',
  'الحجز': 'Booking', 'العميل': 'Customer', 'فتح': 'Open', 'لا توجد إيصالات بانتظار المراجعة.': 'No transfer receipts awaiting review.',
  'التاريخ': 'Date', 'لا توجد طلبات معلّقة.': 'No pending requests.',
  'مميزة': 'Featured', 'الكل': 'All', 'إضافة قاعة': 'Add venue', 'المالك': 'Owner', 'السعة': 'Capacity',
  'السعر': 'Price', 'العمولة': 'Commission', 'الحالة': 'Status', 'إيقاف': 'Deactivate', 'تفعيل': 'Activate',
  'الرقم': 'Number', 'القاعة والعميل': 'Venue & customer', 'الإجمالي': 'Total',
  'إيصال للمراجعة': 'Receipt under review', 'حجوزات الخدمات': 'Service bookings',
  'الخدمة': 'Service', 'المزوّد والعميل': 'Provider & customer', 'لا توجد حجوزات خدمات.': 'No service bookings.',
  'الاسم': 'Name', 'البريد': 'Email', 'الدور': 'Role', 'التسجيل': 'Registered', 'نشط': 'Active',
  'غير نشط': 'Inactive', 'إعادة تعيين كلمة المرور': 'Reset password', 'المعرّف': 'ID',
  'الرسالة': 'Message', 'مفتوحة': 'Open', 'مُعالَجة': 'Resolved', 'تمت المعالجة': 'Resolve',
  'لا توجد رسائل.': 'No messages.', 'إعلان جديد': 'New ad', 'العنوان': 'Title', 'الموضع': 'Placement',
  'الفترة': 'Period', 'متوقف': 'Paused', 'متوقفة': 'Paused', 'لا توجد إعلانات.': 'No ads.',
  'تسجيل تحويل': 'Record payout', 'أرصدة أصحاب القاعات': 'Venue owner balances',
  'أرصدة مقدمي الخدمات': 'Service provider balances', 'آخر التحويلات': 'Recent payouts',
  'القاعة والمالك': 'Venue & owner', 'المستحق': 'Earned', 'المحوَّل': 'Transferred', 'المتبقي': 'Remaining',
  'الصافي': 'Net', 'الجهة': 'Recipient', 'المبلغ': 'Amount', 'المرجع': 'Reference',
  'لا توجد أرصدة.': 'No balances.', 'لا توجد تحويلات.': 'No payouts.', 'نوع جديد': 'New type',
  'النوع': 'Type', 'ظاهر': 'Visible', 'مخفي': 'Hidden', 'إخفاء': 'Hide', 'إظهار': 'Show',
  'تعديل الاسم': 'Rename', 'حذف': 'Delete', 'السوق': 'Market', 'العملة': 'Currency', 'الضريبة': 'Tax',
  'مفعّل': 'Enabled', 'تعديل الضريبة': 'Edit tax', 'لا يوجد مقدمو خدمات.': 'No service providers.',
  'غير محددة (خدماته لا تظهر للعملاء)': 'Not set (services are hidden from customers)',
  'بوابة جديدة': 'New gateway', 'بوابات الدفع': 'Payment gateways', 'الطريقة': 'Method',
  'لا توجد بوابات.': 'No payment gateways.', 'آخر عمليات الدفع': 'Recent payment attempts',
  'لا توجد عمليات.': 'No payment attempts.', 'المستند': 'Document', 'آخر تحديث': 'Last updated',
  'لم يُنشر بعد': 'Not published', 'تحرير': 'Edit', 'المنفّذ': 'Performed by', 'الوقت': 'Time',
  'النظام': 'System', 'الضيوف': 'Guests', 'الباقة': 'Package', 'التأمين': 'Deposit',
  'حالة الدفع': 'Payment status', 'مدفوع': 'Paid', 'مُسترد': 'Refunded', 'غير مدفوع': 'Unpaid',
  'طريقة الدفع': 'Payment method', 'سبب الرفض': 'Rejection reason', 'سبب الإلغاء': 'Cancellation reason',
  'حالة التأمين': 'Deposit status', 'مبلغ الاعتراض': 'Disputed amount', 'سبب الاعتراض': 'Dispute reason',
  'مبلغ الإرجاع': 'Refund amount', 'تقييم العميل': 'Customer rating', 'قبول الطلب': 'Approve booking',
  'رفض الطلب': 'Reject booking', 'قبول الإيصال': 'Accept receipt', 'رفض الإيصال': 'Reject receipt',
  'إرجاع التأمين كاملًا': 'Refund full deposit', 'اعتراض على التأمين': 'Dispute deposit',
  'مراجعة اعتراض التأمين': 'Review deposit dispute', 'تسجيل الإرجاع التجريبي': 'Record test refund',
  'استرداد الحجز': 'Refund booking', 'لا توجد إجراءات متاحة.': 'No actions available.',
  'إيصال التحويل:': 'Transfer receipt:', 'اسم القاعة': 'Venue name', 'اسم النوع': 'Type name',
  'اسم البنك': 'Bank name', 'اسم صاحب الحساب': 'Account holder name', 'المحافظة': 'Governorate',
  'الولاية / المدينة': 'Region / city', 'المنطقة / الحي': 'Area / neighborhood', 'نوع القاعة': 'Venue type',
  'السعة (ضيف)': 'Capacity (guests)', 'الباقات (سطر لكل باقة: الاسم | السعر | المحتويات مفصولة بفاصلة)': 'Packages (one per line: name | price | comma-separated inclusions)',
  'الباقة الأساسية': 'Basic package', 'استخدام القاعة': 'Venue use',
  'مبلغ التأمين (0 لبدون تأمين)': 'Deposit amount (0 for none)', 'سياسة الإلغاء': 'Cancellation policy',
  'غير قابل للاسترداد': 'Non-refundable', 'استرداد قبل مهلة محددة': 'Refund before a specified deadline',
  'أيام مهلة الإلغاء': 'Cancellation notice days', 'وقت الدخول': 'Check-in time', 'وقت الخروج': 'Check-out time',
  'المزايا (افصل بفاصلة)': 'Features (comma-separated)', 'خط العرض': 'Latitude', 'خط الطول': 'Longitude',
  'عنوان العرض': 'Offer title', 'انتهاء العرض': 'Offer expiry', 'تفاصيل العرض': 'Offer details',
  'نسبة العمولة %': 'Commission rate %', 'تعديل القاعة': 'Edit venue', 'صورة الغلاف': 'Cover image',
  'صور إضافية (حتى 8)': 'Additional images (up to 8)', 'مرفقات PDF (حتى 5)': 'PDF attachments (up to 5)',
  'سطر الباقة غير صالح:': 'Invalid package line:', 'أضف من باقة واحدة إلى خمس باقات.': 'Add between one and five packages.',
  'تعديل الإعلان': 'Edit ad', 'القاعة': 'Venue', 'الوصف': 'Description', 'يبدأ في': 'Starts on',
  'ينتهي في': 'Ends on', 'اكتب كل بند بعنوان في سطر يبدأ بـ # يليه نص البند.': 'Enter each section with a heading on a line starting with #, followed by its text.',
  'النص': 'Text', 'أضف بندًا واحدًا على الأقل بعنوان يبدأ بـ #.': 'Add at least one section with a heading starting with #.',
  'رفض الطلب (5 أحرف على الأقل)': 'Rejection reason (at least 5 characters)', 'سبب رفض الإيصال': 'Receipt rejection reason',
  'سبب الاسترداد': 'Refund reason', 'الموافقة على إرجاع التأمين كاملًا للعميل؟': 'Approve a full deposit refund to the customer?',
  'مبلغ الضرر': 'Damage amount', 'قرار الإدارة في الاعتراض': 'Admin decision on dispute',
  'المبلغ المخصوم': 'Deducted amount', 'مرجع التسجيل': 'Transaction reference',
  'كلمة المرور الجديدة (12 حرفًا على الأقل)': 'New password (at least 12 characters)',
  'حذف هذا الإعلان؟': 'Delete this ad?', 'تحويل لمالك': 'Payout to owner', 'المبلغ (المتبقي': 'Amount (remaining',
  'تاريخ التحويل': 'Transfer date', 'مرجع التحويل': 'Payout reference', 'تحويل لمقدم الخدمة': 'Payout to service provider',
  'المرجع التجريبي': 'Test reference', 'نسبة الضريبة %': 'Tax rate %', 'النسبة %': 'Rate %',
  'بوابة دفع جديدة': 'New payment gateway', 'حذف هذه البوابة؟': 'Delete this gateway?',
  'حذف النوع': 'Delete type', 'الكل': 'All',
  'لكل مناسبة، مكان يليق بها': 'A place for every occasion',
  'شعار أنس': 'Ons logo', 'تفعيل': 'Enable',
  'إضافة قاعة': 'Add venue', 'إيصال للمراجعة': 'Receipt for review',
  'موقوف': 'Inactive', 'إدارة المنصة': 'Platform admin',
  'بانتظار الدفع': 'Awaiting payment', 'بانتظار الموافقة': 'Awaiting approval',
  'منشورة': 'Published', 'موقوفة': 'Inactive', 'قيد المراجعة': 'Under review',
  'بانتظار المالك': 'Awaiting owner', 'متنازع عليه': 'Disputed', 'مستحق': 'Due',
  'مكتمل': 'Completed', 'فشل': 'Failed', 'قيد الانتظار': 'Pending', 'معلّق': 'Paused',
  'لا توجد إجراءات متاحة.': 'No actions available.', 'لا توجد قاعات منشورة للإعلان.': 'No published venues available for ads.',
  'إيصال التحويل:': 'Transfer receipt:',
  'إغلاق القائمة': 'Close menu', 'فتح القائمة': 'Open menu',
  'إيصال التحويل': 'Transfer receipt',
  'معلّقة': 'Pending', 'قيد التنفيذ': 'In progress',
  'awaiting_owner': 'Awaiting owner', 'disputed': 'Disputed', 'pending_review': 'Pending review',
  'paid': 'Paid', 'refunded': 'Refunded', 'unpaid': 'Unpaid', 'active': 'Active',
  'inactive': 'Inactive', 'paused': 'Paused', 'failed': 'Failed', 'succeeded': 'Succeeded',
  'قاعة مميزة': 'Featured venue',
};
const state = {
  user: null, data: null, summary: null, page: 'overview', filters: {},
  language: (() => { try { return localStorage.getItem(LANGUAGE_KEY) === 'en' ? 'en' : 'ar'; } catch { return 'ar'; } })(),
};

function translateText(value) {
  if (state.language !== 'en') return value;
  const text = String(value);
  if (!text.trim()) return text;
  if (text !== text.trim()) {
    const leading = text.match(/^\s*/)[0];
    const trailing = text.match(/\s*$/)[0];
    return `${leading}${translateText(text.trim())}${trailing}`;
  }
  if (ENGLISH[text]) return ENGLISH[text];
  if (text.endsWith(' *') && ENGLISH[text.slice(0, -2)]) return `${ENGLISH[text.slice(0, -2)]} *`;
  const counted = text.match(/^(.*) \((.+)\)$/);
  if (counted && ENGLISH[counted[1]]) return `${ENGLISH[counted[1]]} (${counted[2]})`;
  const patterns = [
    [/^الكل \((.+)\)$/, 'All ($1)'],
    [/^الحجز (.+)$/, 'Booking $1'],
    [/^إعادة تعيين كلمة مرور (.+)$/, 'Reset password for $1'],
    [/^تحويل لمالك (.+)$/, 'Payout to owner $1'],
    [/^تحويل لمقدم الخدمة (.+)$/, 'Payout to service provider $1'],
    [/^ضريبة (.+)$/, 'Tax for $1'],
    [/^عمولة (.+)$/, 'Commission for $1'],
    [/^المبلغ \(المتبقي (.+)\)$/, 'Amount (remaining $1)'],
    [/^قاعات بانتظار المراجعة \((.+)\)$/, 'Venues awaiting review ($1)'],
    [/^إيصالات تحويل للمراجعة \((.+)\)$/, 'Transfer receipts to review ($1)'],
    [/^طلبات حجز بانتظار الموافقة \((.+)\)$/, 'Bookings awaiting approval ($1)'],
    [/^حذف النوع «(.+)»؟$/, 'Delete type “$1”?'],
    [/^سطر الباقة غير صالح: (.+)$/, 'Invalid package line: $1'],
  ];
  for (const [pattern, replacement] of patterns) {
    if (pattern.test(text)) return text.replace(pattern, replacement);
  }
  return text;
}

function localizedError(value) {
  const translated = translateText(value);
  return state.language === 'en' && translated === value && /[\u0600-\u06FF]/.test(String(value))
    ? 'The request could not be completed. Please try again.'
    : translated;
}

function translateTree(root) {
  if (state.language !== 'en') return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (!walker.currentNode.parentElement.closest('textarea, [contenteditable="true"]')) {
      walker.currentNode.nodeValue = translateText(walker.currentNode.nodeValue);
    }
  }
  for (const element of root.querySelectorAll('[aria-label], [alt], [title], [placeholder]')) {
    for (const attr of ['aria-label', 'alt', 'title', 'placeholder']) {
      if (element.hasAttribute(attr)) element.setAttribute(attr, translateText(element.getAttribute(attr)));
    }
  }
}

function languagePicker() {
  return `<label class="language-control"><span>${state.language === 'en' ? 'Language' : 'اللغة'}</span><select data-language-select aria-label="${state.language === 'en' ? 'Language' : 'اللغة'}"><option value="ar" ${state.language === 'ar' ? 'selected' : ''}>العربية</option><option value="en" ${state.language === 'en' ? 'selected' : ''}>English</option></select></label>`;
}

function setLanguage(language) {
  state.language = language === 'en' ? 'en' : 'ar';
  try { localStorage.setItem(LANGUAGE_KEY, state.language); } catch { /* Storage may be unavailable. */ }
  document.documentElement.lang = state.language;
  document.documentElement.dir = state.language === 'en' ? 'ltr' : 'rtl';
  document.title = state.language === 'en' ? 'Ons Admin Panel' : 'لوحة إدارة أنس';
  render();
}

const PAGES = [
  ['overview', 'نظرة عامة'],
  ['venues', 'القاعات'],
  ['bookings', 'الحجوزات'],
  ['users', 'المستخدمون'],
  ['support', 'الدعم والرسائل'],
  ['ads', 'الإعلانات'],
  ['payouts', 'التحويلات المالية'],
  ['types', 'أنواع القاعات'],
  ['markets', 'الأسواق والضرائب'],
  ['commissions', 'عمولات مقدمي الخدمات'],
  ['payments', 'بوابات وعمليات الدفع'],
  ['legal', 'المستندات القانونية'],
  ['audit', 'سجل النشاط'],
];

const BOOKING_STATUS = {
  pending: ['بانتظار الموافقة', 'warn'],
  awaiting_payment: ['بانتظار الدفع', 'warn'],
  confirmed: ['مؤكد', 'ok'],
  rejected: ['مرفوض', 'bad'],
  cancelled: ['ملغي', 'bad'],
};
const VENUE_STATUS = { active: ['منشورة', 'ok'], review: ['قيد المراجعة', 'warn'], inactive: ['موقوفة', 'bad'] };
const PAYMENT_METHODS = { bank_card: 'بطاقة بنكية', digital_wallet: 'محفظة رقمية', apple_pay: 'Apple Pay', samsung_pay: 'Samsung Pay', bank_transfer: 'تحويل بنكي' };
const ROLES = { customer: 'عميل', owner: 'صاحب قاعة', provider: 'مقدم خدمات', admin: 'مدير' };
const PLACEMENTS = { search_top: 'أعلى نتائج البحث', search_inline: 'ضمن نتائج البحث', offers: 'قسم العروض' };
const GATEWAYS = { thawani: 'ثواني', custom: 'مخصص' };
const LEGAL_DOCS = { 'privacy-policy': 'سياسة الخصوصية', terms: 'الشروط والأحكام', 'owner-terms': 'شروط أصحاب القاعات', disclaimer: 'إخلاء المسؤولية' };

const $ = (selector) => document.querySelector(selector);
const h = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

function money(value, currency) {
  const n = Number(value || 0);
  return `${Number.isInteger(n) ? n : n.toFixed(2)} ${currency || ''}`.trim();
}

function currencyOf(venue) {
  return (state.data.markets.find((m) => m.code === venue?.market_code) || state.data.markets[0] || {}).currency_code || '';
}

class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function csrfToken() {
  const match = document.cookie.match(/(?:^|; )riwaq_admin_csrf=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : '';
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'X-Ons-Panel': 'admin' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken();
  const response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = {};
  try {
    data = await response.json();
  } catch {
    // Non-JSON error bodies fall through to the generic message below.
  }
  if (!response.ok) {
    if (response.status === 401 && state.user && !path.startsWith('/api/admin/')) {
      state.user = null;
      render();
      toast('انتهت الجلسة. سجّل الدخول مجددًا.', true);
    }
    throw new ApiError(data.error || 'تعذر إكمال الطلب. أعد المحاولة.', response.status, data.code);
  }
  return data;
}

function toast(message, error = false) {
  const el = $('#toast');
  el.textContent = error ? localizedError(message) : translateText(message);
  el.className = `toast${error ? ' error' : ''}`;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 4500);
}

async function refresh() {
  const [data, reports] = await Promise.all([api('/api/bootstrap'), api('/api/reports')]);
  state.data = data;
  state.user = data.user;
  state.summary = reports.summary;
  render();
}

/** Runs a write, shows the outcome and reloads the data. Returns true on success. */
async function act(task, success) {
  try {
    await task();
    await refresh();
    if (success) toast(success);
    return true;
  } catch (error) {
    toast(error.message, true);
    return false;
  }
}

// ---------- shared building blocks ----------

const pill = (label, tone = '') => `<span class="pill ${tone}">${h(label)}</span>`;
const statusPill = (map, key) => { const [label, tone] = map[key] || [key, '']; return pill(label, tone); };
const empty = (text) => `<div class="empty">${h(text)}</div>`;

function table(heads, rows, emptyText = 'لا توجد عناصر.') {
  if (!rows.length) return empty(emptyText);
  return `<div class="table-wrap"><table><thead><tr>${heads.map((x) => `<th>${h(x)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

const btn = (label, action, data = {}, cls = '') =>
  `<button class="btn small ${cls}" type="button" data-action="${h(action)}" ${Object.entries(data).map(([k, v]) => `data-${k}="${h(v)}"`).join(' ')}>${h(label)}</button>`;

const chips = (options, active, action) =>
  `<div class="chips">${options.map(([key, label]) => `<button type="button" class="chip ${active === key ? 'active' : ''}" data-action="${action}" data-key="${h(key)}">${h(label)}</button>`).join('')}</div>`;

function field({ name, label, type = 'text', value = '', required = false, options, step, placeholder = '', rows, min, max }) {
  const attrs = `name="${h(name)}" ${required ? 'required' : ''} ${placeholder ? `placeholder="${h(placeholder)}"` : ''}`;
  let control;
  if (options) {
    control = `<select ${attrs}>${options.map(([v, l]) => `<option value="${h(v)}" ${String(v) === String(value) ? 'selected' : ''}>${h(l)}</option>`).join('')}</select>`;
  } else if (type === 'textarea') {
    control = `<textarea ${attrs} rows="${rows || 4}">${h(value)}</textarea>`;
  } else {
    control = `<input type="${type}" ${attrs} value="${h(value)}" ${step ? `step="${step}"` : ''} ${min !== undefined ? `min="${min}"` : ''} ${max !== undefined ? `max="${max}"` : ''} />`;
  }
  return `<label class="field"><span>${h(label)}${required ? ' *' : ''}</span>${control}</label>`;
}

function openDialog({ title, body, submit = 'حفظ', onSubmit, onOpen }) {
  const dialog = $('#dialog');
  if (dialog.open) dialog.close();
  dialog.innerHTML = `<form novalidate><header>${h(title)}</header><div class="body"><p class="form-error" hidden></p>${body}</div>
    <footer>${onSubmit ? `<button class="btn primary" type="submit">${h(submit)}</button>` : ''}<button class="btn" type="button" data-close>إغلاق</button></footer></form>`;
  translateTree(dialog);
  const form = dialog.querySelector('form');
  const error = form.querySelector('.form-error');
  form.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!onSubmit) return;
    const missing = [...form.querySelectorAll('[required]')].find((el) => !String(el.value).trim());
    if (missing) {
      error.textContent = 'أكمل الحقول المطلوبة.';
      error.hidden = false;
      missing.focus();
      return;
    }
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    error.hidden = true;
    try {
      await onSubmit(new FormData(form), form);
      dialog.close();
      await refresh();
    } catch (cause) {
      error.textContent = localizedError(cause.message);
      error.hidden = false;
    } finally {
      submitButton.disabled = false;
    }
  });
  dialog.showModal();
  onOpen?.(form);
}

const askReason = (title, label, path, extra = {}) => openDialog({
  title,
  body: field({ name: 'reason', label, type: 'textarea', required: true, rows: 3 }),
  submit: 'تأكيد',
  onSubmit: async (form) => { await api(path, { method: 'POST', body: { ...extra, reason: String(form.get('reason')).trim() } }); toast('تم تنفيذ الإجراء.'); },
});

const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('تعذر قراءة الملف.'));
  reader.readAsDataURL(file);
});

// ---------- views ----------

function loginView() {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  return `<div class="login-wrap"><form class="login-card" id="login-form">${languagePicker()}
    <img class="login-logo" src="/ons-logo.jpg" alt="شعار أنس" />
    <span class="eyebrow">إدارة المنصة</span><h1>لوحة إدارة أنس</h1><p>تسجيل دخول المدير. هذه اللوحة مستقلة عن موقع العملاء.</p>
    <p class="form-error" id="login-error" hidden></p>
    ${field({ name: 'email', label: 'البريد الإلكتروني', type: 'email', required: true })}
    ${field({ name: 'password', label: 'كلمة المرور', type: 'password', required: true })}
    <button class="btn primary" type="submit" style="width:100%">تسجيل الدخول</button>
    ${local ? '<button class="btn" type="button" data-action="demo-login" style="width:100%;margin-top:8px">دخول تجريبي (محليًا)</button>' : ''}
  </form></div>`;
}

function layoutView() {
  const openSupport = state.data.counts?.open_support || 0;
  const activePage = PAGES.find(([key]) => key === state.page)?.[1] || 'نظرة عامة';
  const todayLabel = new Intl.DateTimeFormat(state.language === 'en' ? 'en-GB' : 'ar-OM', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const nav = PAGES.map(([key, label]) =>
    `<button type="button" class="${state.page === key ? 'active' : ''}" data-action="nav" data-page="${key}">${h(label)}${key === 'support' && openSupport ? `<span class="badge">${openSupport}</span>` : ''}</button>`).join('');
  return `<div class="layout"><aside class="sidebar">
    <div class="brand"><img src="/ons-logo.jpg" alt="" /><span><strong>أنس</strong><small>لكل مناسبة، مكان يليق بها</small></span></div>
    <div class="nav-caption">مساحة الإدارة</div><nav class="nav">${nav}</nav>
    <div class="sidebar-foot"><span class="avatar">${h(state.user.name.slice(0, 1))}</span><span class="user-details"><strong>${h(state.user.name)}</strong><small>${h(state.user.email)}</small></span>
      <button class="btn small logout" type="button" data-action="logout">تسجيل الخروج</button></div></aside>
    <button class="sidebar-backdrop" type="button" data-action="close-menu" aria-label="إغلاق القائمة" hidden></button>
    <main class="main"><header class="topbar"><button class="mobile-menu" type="button" data-action="toggle-menu" aria-label="فتح القائمة">☰</button><div class="breadcrumb"><span>أنس</span><span class="crumb-separator">/</span><strong>${h(activePage)}</strong></div>${languagePicker()}<span class="today-label">${h(todayLabel)}</span></header>
      <div class="page-content">${pageView()}</div></main></div>`;
}

function pageView() {
  const views = { overview, venues, bookings, users, support, ads, payouts, types, markets, commissions, payments, legal, audit };
  return views[state.page]();
}

const head = (title, actions = '') => `<div class="page-head"><h1>${h(title)}</h1>${actions}</div>`;
const panel = (title, body) => `<section class="panel">${title ? `<h2>${h(title)}</h2>` : ''}${body}</section>`;

function overview() {
  const d = state.data;
  const s = state.summary || {};
  const currency = (d.markets.find((m) => m.code === 'OM') || d.markets[0] || {}).currency_code || '';
  const stat = (label, value) => `<div class="stat"><span>${h(label)}</span><strong>${h(value)}</strong></div>`;
  const reviewing = d.venues.filter((v) => v.status === 'review');
  const pendingBookings = d.bookings.filter((b) => b.status === 'pending');
  const receipts = d.bookings.filter((b) => b.payment_review_status === 'pending_review');
  return `${head('نظرة عامة')}<div class="grid">
    ${stat('المستخدمون', d.counts?.users || 0)}${stat('طلبات الدعم المفتوحة', d.counts?.open_support || 0)}
    ${stat('إجمالي الحجوزات', s.bookings || 0)}${stat('بانتظار الموافقة', s.pending || 0)}
    ${stat('بانتظار الدفع', s.awaiting_payment || 0)}${stat('حجوزات مؤكدة', s.confirmed || 0)}
    ${stat('إجمالي المدفوعات', money(s.paid_total, currency))}${stat('القاعات', d.venues.length)}</div>
    ${panel(`قاعات بانتظار المراجعة (${reviewing.length})`, table(['القاعة', 'المدينة', 'الإجراء'], reviewing.map((v) =>
      `<tr><td>${h(v.name)}</td><td>${h(v.city)}</td><td class="actions">${btn('اعتماد', 'publish-venue', { id: v.id }, 'primary')}${btn('تعديل', 'edit-venue', { id: v.id })}</td></tr>`), 'لا توجد قاعات بانتظار المراجعة.'))}
    ${panel(`إيصالات تحويل للمراجعة (${receipts.length})`, table(['الحجز', 'القاعة', 'العميل', ''], receipts.map((b) =>
      `<tr><td>${h(b.id)}</td><td>${h(b.venue)}</td><td>${h(b.customer)}</td><td>${btn('فتح', 'booking', { id: b.id })}</td></tr>`), 'لا توجد إيصالات بانتظار المراجعة.'))}
    ${panel(`طلبات حجز بانتظار الموافقة (${pendingBookings.length})`, table(['الحجز', 'القاعة', 'التاريخ', ''], pendingBookings.slice(0, 8).map((b) =>
      `<tr><td>${h(b.id)}</td><td>${h(b.venue)}</td><td>${h(b.date)}</td><td>${btn('فتح', 'booking', { id: b.id })}</td></tr>`), 'لا توجد طلبات معلّقة.'))}`;
}

function venues() {
  const d = state.data;
  const filter = state.filters.venues || '';
  const rows = d.venues.filter((v) => !filter || v.status === filter).map((v) => {
    const owner = d.users.find((u) => u.id === v.owner_id);
    return `<tr><td><strong>${h(v.name)}</strong><small>${h(v.city)} · ${h(v.type)}</small></td>
      <td>${h(owner ? owner.name : 'إدارة المنصة')}</td><td>${v.capacity}</td><td>${money(v.price, currencyOf(v))}</td>
      <td>${h(v.commission_rate)}%${v.is_featured ? ' · مميزة' : ''}</td><td>${statusPill(VENUE_STATUS, v.status)}</td>
      <td class="actions">${btn('تعديل', 'edit-venue', { id: v.id })}${v.status === 'review' ? btn('اعتماد', 'publish-venue', { id: v.id }, 'primary') : ''}
      ${v.status === 'active' ? btn('إيقاف', 'set-venue-status', { id: v.id, status: 'inactive' }) : ''}${v.status === 'inactive' ? btn('تفعيل', 'set-venue-status', { id: v.id, status: 'active' }) : ''}</td></tr>`;
  });
  return `${head('القاعات', '<button class="btn primary" type="button" data-action="new-venue">إضافة قاعة</button>')}
    ${chips([['', `الكل (${d.venues.length})`], ...Object.entries(VENUE_STATUS).map(([k, [label]]) => [k, `${label} (${d.venues.filter((v) => v.status === k).length})`])], filter, 'filter-venues')}
    ${panel('', table(['القاعة', 'المالك', 'السعة', 'السعر', 'العمولة', 'الحالة', ''], rows))}`;
}

function bookings() {
  const d = state.data;
  const filter = state.filters.bookings || '';
  const rows = d.bookings.filter((b) => !filter || b.status === filter).map((b) =>
    `<tr><td>${h(b.id)}</td><td>${h(b.venue)}<small>${h(b.customer)}</small></td><td>${h(b.date)}</td><td>${money(b.total, b.currency)}</td>
     <td>${statusPill(BOOKING_STATUS, b.status)}${b.payment_review_status === 'pending_review' ? '<small>إيصال للمراجعة</small>' : ''}</td><td>${btn('فتح', 'booking', { id: b.id })}</td></tr>`);
  const serviceRows = d.serviceBookings.map((b) =>
    `<tr><td>${h(b.service_name)}</td><td>${h(b.provider_name)}<small>${h(b.customer_name)}</small></td><td>${h(b.date)}</td><td>${money(b.price, 'OMR')}</td><td>${statusPill(BOOKING_STATUS, b.status)}</td></tr>`);
  return `${head('الحجوزات')}${chips([['', `الكل (${d.bookings.length})`], ...Object.entries(BOOKING_STATUS).map(([k, [label]]) => [k, `${label} (${d.bookings.filter((b) => b.status === k).length})`])], filter, 'filter-bookings')}
    ${panel('', table(['الرقم', 'القاعة والعميل', 'التاريخ', 'الإجمالي', 'الحالة', ''], rows))}
    ${panel('حجوزات الخدمات', table(['الخدمة', 'المزوّد والعميل', 'التاريخ', 'السعر', 'الحالة'], serviceRows, 'لا توجد حجوزات خدمات.'))}`;
}

function users() {
  const d = state.data;
  return `${head('المستخدمون')}${panel('', table(['الاسم', 'البريد', 'الدور', 'الحالة', 'التسجيل', ''], d.users.map((u) =>
    `<tr><td>${h(u.name)}</td><td>${h(u.email)}</td><td>${h(ROLES[u.role] || u.role)}</td><td>${u.active ? pill('نشط', 'ok') : pill('غير نشط', 'bad')}</td>
     <td>${h(String(u.created_at).slice(0, 10))}</td><td>${u.id === state.user.id ? '' : btn('إعادة تعيين كلمة المرور', 'reset-password', { id: u.id, name: u.name })}</td></tr>`)))}`;
}

function support() {
  const d = state.data;
  return `${head('الدعم والرسائل')}${panel('', table(['المعرّف', 'العميل', 'الرسالة', 'الحالة', ''], d.supportTickets.map((t) =>
    `<tr><td>${h(t.id)}${t.booking_id ? `<small>الحجز ${h(t.booking_id)}</small>` : ''}</td><td>${h(t.customer)}</td><td style="white-space:normal">${h(t.message)}</td>
     <td>${t.status === 'open' ? pill('مفتوحة', 'warn') : pill('مُعالَجة', 'ok')}</td><td>${t.status === 'open' ? btn('تمت المعالجة', 'resolve-support', { id: t.id }, 'primary') : ''}</td></tr>`), 'لا توجد رسائل.'))}`;
}

function ads() {
  const d = state.data;
  return `${head('الإعلانات', '<button class="btn primary" type="button" data-action="new-ad">إعلان جديد</button>')}${panel('', table(['العنوان', 'القاعة', 'الموضع', 'الفترة', 'الحالة', ''], d.ads.map((a) =>
    `<tr><td>${h(a.title)}<small>${h(a.description)}</small></td><td>${h(a.venue_name)}</td><td>${h(PLACEMENTS[a.placement] || a.placement)}</td><td>${h(a.starts_on)} → ${h(a.ends_on)}</td>
     <td>${a.status === 'active' ? pill('نشط', 'ok') : pill('متوقف', 'warn')}</td><td class="actions">${btn('تعديل', 'edit-ad', { id: a.id })}${btn('حذف', 'delete-ad', { id: a.id }, 'danger')}</td></tr>`), 'لا توجد إعلانات.'))}`;
}

function payouts() {
  const d = state.data;
  const owners = d.payoutBalances.map((b) =>
    `<tr><td>${h(b.venue)}<small>${h(b.owner)}</small></td><td>${money(b.earned, b.currency)}</td><td>${money(b.transferred, b.currency)}</td><td>${money(b.remaining, b.currency)}</td>
     <td>${b.remaining > 0 ? btn('تسجيل تحويل', 'owner-payout', { id: b.venue_id }, 'primary') : ''}</td></tr>`);
  const providers = d.serviceBalances.map((b) =>
    `<tr><td>${h(b.provider_name)}</td><td>${money(b.net, 'OMR')}</td><td>${money(b.transferred, 'OMR')}</td><td>${money(b.remaining, 'OMR')}</td>
     <td>${b.remaining > 0 ? btn('تسجيل تحويل', 'service-payout', { id: b.provider_id }, 'primary') : ''}</td></tr>`);
  const recent = [
    ...d.ownerPayouts.map((p) => `<tr><td>${h(p.venue)}</td><td>${money(p.amount, p.currency)}</td><td>${h(p.transfer_date)}</td><td>${h(p.reference)}</td></tr>`),
    ...d.servicePayouts.map((p) => `<tr><td>${h(p.provider_name)}</td><td>${money(p.amount, 'OMR')}</td><td>${h(p.transfer_date)}</td><td>${h(p.reference)}</td></tr>`),
  ];
  return `${head('التحويلات المالية')}
    ${panel('أرصدة أصحاب القاعات', table(['القاعة والمالك', 'المستحق', 'المحوَّل', 'المتبقي', ''], owners, 'لا توجد أرصدة.'))}
    ${panel('أرصدة مقدمي الخدمات', table(['المزوّد', 'الصافي', 'المحوَّل', 'المتبقي', ''], providers, 'لا توجد أرصدة.'))}
    ${panel('آخر التحويلات', table(['الجهة', 'المبلغ', 'التاريخ', 'المرجع'], recent, 'لا توجد تحويلات.'))}`;
}

function types() {
  const d = state.data;
  return `${head('أنواع القاعات', '<button class="btn primary" type="button" data-action="new-type">نوع جديد</button>')}${panel('', table(['النوع', 'الحالة', ''], d.venueTypes.map((t) =>
    `<tr><td>${h(t.name)}</td><td>${t.active ? pill('ظاهر', 'ok') : pill('مخفي', 'warn')}</td><td class="actions">${btn(t.active ? 'إخفاء' : 'إظهار', 'toggle-type', { name: t.name, active: t.active ? '0' : '1' })}${btn('تعديل الاسم', 'rename-type', { name: t.name })}${btn('حذف', 'delete-type', { name: t.name }, 'danger')}</td></tr>`)))}`;
}

function markets() {
  const d = state.data;
  return `${head('الأسواق والضرائب')}${panel('', table(['السوق', 'العملة', 'الضريبة', 'الحالة', ''], d.markets.map((m) =>
    `<tr><td>${h(m.name)}</td><td>${h(m.currency_code)}</td><td>${h(m.tax)}%</td><td>${m.active ? pill('مفعّل', 'ok') : pill('متوقف', 'warn')}</td>
     <td class="actions">${btn('تعديل الضريبة', 'edit-tax', { code: m.code })}${btn(m.active ? 'إيقاف' : 'تفعيل', 'toggle-market', { code: m.code, active: m.active ? '0' : '1' })}</td></tr>`)))}`;
}

function commissions() {
  const d = state.data;
  return `${head('عمولات مقدمي الخدمات')}${panel('', table(['المزوّد', 'العمولة', ''], d.providerCommissions.map((p) =>
    `<tr><td>${h(p.name)}</td><td>${p.rate === null || p.rate === undefined ? pill('غير محددة (خدماته لا تظهر للعملاء)', 'warn') : `${h(p.rate)}%`}</td><td>${btn('تعديل', 'edit-commission', { id: p.id })}</td></tr>`), 'لا يوجد مقدمو خدمات.'))}`;
}

function payments() {
  const d = state.data;
  return `${head('بوابات وعمليات الدفع', '<button class="btn primary" type="button" data-action="new-gateway">بوابة جديدة</button>')}
    ${panel('بوابات الدفع', table(['الاسم', 'النوع', 'الحالة', ''], d.paymentGateways.map((g) =>
      `<tr><td>${h(g.name)}</td><td>${h(GATEWAYS[g.provider] || g.provider)}</td><td>${g.active ? pill('مفعّلة', 'ok') : pill('متوقفة', 'warn')}</td>
       <td class="actions">${btn(g.active ? 'إيقاف' : 'تفعيل', 'toggle-gateway', { id: g.id, active: g.active ? '0' : '1' })}${btn('حذف', 'delete-gateway', { id: g.id }, 'danger')}</td></tr>`), 'لا توجد بوابات.'))}
    ${panel('آخر عمليات الدفع', table(['الحجز', 'المبلغ', 'الطريقة', 'الحالة', 'التاريخ'], d.paymentAttempts.slice(0, 60).map((a) =>
      `<tr><td>${h(a.booking_id)}</td><td>${money(a.amount, a.currency)}</td><td>${h(PAYMENT_METHODS[a.provider] || a.provider)}</td><td>${h(a.status)}</td><td>${h(String(a.created_at).slice(0, 10))}</td></tr>`), 'لا توجد عمليات.'))}`;
}

function legal() {
  const docs = state.data.legalDocuments || {};
  return `${head('المستندات القانونية')}${panel('', table(['المستند', 'آخر تحديث', ''], Object.entries(LEGAL_DOCS).map(([key, title]) =>
    `<tr><td>${h(title)}</td><td>${docs[key] ? h(String(docs[key].updated_at).slice(0, 10)) : 'لم يُنشر بعد'}</td><td>${btn('تحرير', 'edit-legal', { key })}</td></tr>`)))}`;
}

function audit() {
  return `${head('سجل النشاط')}${panel('', table(['الإجراء', 'المنفّذ', 'الوقت'], state.data.audit.map((a) =>
    `<tr><td>${h(a.action)}</td><td>${h(a.actor || 'النظام')}</td><td>${h(String(a.created_at).replace('T', ' ').slice(0, 19))}</td></tr>`)))}`;
}

function render() {
  $('#app').innerHTML = state.user && state.data ? layoutView() : loginView();
  translateTree($('#app'));
}

// ---------- dialogs ----------

function bookingDialog(id) {
  const b = state.data.bookings.find((item) => item.id === id);
  if (!b) return;
  const owned = Boolean(b.owner_id);
  const kv = [
    ['العميل', `${b.customer} (${b.customer_email})`], ['القاعة', b.venue], ['التاريخ', `${b.date} (${b.start} - ${b.end})`], ['الضيوف', b.guests], ['الباقة', b.package],
    ['السعر', money(b.price, b.currency)], ['الضريبة', money(b.tax, b.currency)], ...(b.deposit > 0 ? [['التأمين', money(b.deposit, b.currency)]] : []),
    ['الإجمالي', money(b.total, b.currency)], ['العمولة', b.commission_rate === undefined ? '—' : `${b.commission_rate}%`],
    ['حالة الدفع', b.payment_status === 'paid' ? 'مدفوع' : b.payment_status === 'refunded' ? 'مُسترد' : 'غير مدفوع'],
    ...(b.payment_method ? [['طريقة الدفع', PAYMENT_METHODS[b.payment_method] || b.payment_method]] : []),
    ...(b.rejection_reason ? [['سبب الرفض', b.rejection_reason]] : []), ...(b.cancellation_reason ? [['سبب الإلغاء', b.cancellation_reason]] : []),
    ...(b.deposit_status ? [['حالة التأمين', b.deposit_status]] : []), ...(b.damage_claim > 0 ? [['مبلغ الاعتراض', money(b.damage_claim, b.currency)], ['سبب الاعتراض', b.damage_reason]] : []),
    ...(b.refund_due > 0 ? [['مبلغ الإرجاع', money(b.refund_due, b.currency)]] : []), ...(b.rating ? [['تقييم العميل', `${b.rating}/5 ${b.review || ''}`]] : []),
  ];
  const actions = [];
  if (b.status === 'pending') actions.push(btn('قبول الطلب', 'b-approve', { id }, 'primary'), btn('رفض الطلب', 'b-reject', { id }));
  if (b.payment_method === 'bank_transfer' && b.payment_review_status === 'pending_review') actions.push(btn('قبول الإيصال', 'b-verify', { id }, 'primary'), btn('رفض الإيصال', 'b-reject-payment', { id }));
  if (b.status === 'confirmed' && b.deposit_status === 'awaiting_owner' && !owned) actions.push(btn('إرجاع التأمين كاملًا', 'b-deposit-approve', { id }), btn('اعتراض على التأمين', 'b-deposit-object', { id }));
  if (b.deposit_status === 'disputed') actions.push(btn('مراجعة اعتراض التأمين', 'b-deposit-review', { id }, 'primary'));
  if (b.refund_status === 'due' && b.refund_due > 0) actions.push(btn('تسجيل الإرجاع التجريبي', 'b-record-refund', { id }, 'primary'));
  if (b.payment_status === 'paid' && !(b.deposit > 0)) actions.push(btn('استرداد الحجز', 'b-refund', { id }, 'danger'));
  openDialog({
    title: `الحجز ${b.id}`,
    body: `<dl class="kv">${kv.map(([k, v]) => `<dt>${h(k)}</dt><dd>${h(v)}</dd>`).join('')}</dl>
      ${b.payment_receipt && b.payment_review_status ? `<p>إيصال التحويل:</p><img class="receipt" src="${h(b.payment_receipt)}" alt="إيصال التحويل" />` : ''}
      <div class="actions" style="margin-top:12px">${actions.join('') || '<span class="empty">لا توجد إجراءات متاحة.</span>'}</div>`,
  });
}

function amountReasonDialog(title, amountLabel, onSubmit) {
  openDialog({
    title,
    body: `${field({ name: 'amount', label: amountLabel, type: 'number', step: '0.01', min: 0, required: true })}${field({ name: 'reason', label: 'السبب', type: 'textarea', required: true, rows: 3 })}`,
    submit: 'تأكيد',
    onSubmit: async (form) => { await onSubmit(Number(form.get('amount')), String(form.get('reason')).trim()); toast('تم تنفيذ الإجراء.'); },
  });
}

function venueDialog(id) {
  const d = state.data;
  const v = id ? d.venues.find((item) => item.id === id) : null;
  const marketCode = v?.market_code || (d.markets.find((m) => m.code === 'OM') || d.markets[0])?.code || 'OM';
  const types = d.venueTypes.filter((t) => t.active || t.name === v?.type);
  const owners = d.users.filter((u) => u.role === 'owner');
  const packages = v?.packages?.length ? v.packages : [{ name: 'الباقة الأساسية', price: 250, includes: ['استخدام القاعة'] }];
  const packagesText = packages.map((p) => `${p.name} | ${p.price} | ${(p.includes || []).join('، ')}`).join('\n');
  openDialog({
    title: v ? 'تعديل القاعة' : 'إضافة قاعة',
    body: `${field({ name: 'name', label: 'اسم القاعة', value: v?.name, required: true })}
      <div class="row">${field({ name: 'market_code', label: 'السوق', value: marketCode, options: d.markets.map((m) => [m.code, m.name]) })}
      ${field({ name: 'governorate', label: 'المحافظة', options: [] })}${field({ name: 'city', label: 'الولاية / المدينة', options: [] })}</div>
      <div class="row">${field({ name: 'area', label: 'المنطقة / الحي', value: v?.area, required: true })}
      ${field({ name: 'type', label: 'نوع القاعة', value: v?.type, options: types.map((t) => [t.name, t.name]) })}
      ${field({ name: 'capacity', label: 'السعة (ضيف)', type: 'number', value: v?.capacity ?? 200, min: 1, required: true })}</div>
      ${field({ name: 'packages', label: 'الباقات (سطر لكل باقة: الاسم | السعر | المحتويات مفصولة بفاصلة)', type: 'textarea', value: packagesText, required: true, rows: 4 })}
      <div class="row">${field({ name: 'deposit', label: 'مبلغ التأمين (0 لبدون تأمين)', type: 'number', step: '0.01', min: 0, value: v?.deposit ?? 0 })}
      ${field({ name: 'cancellation_policy', label: 'سياسة الإلغاء', value: v?.cancellation_policy || 'non_refundable', options: [['non_refundable', 'غير قابل للاسترداد'], ['deadline', 'استرداد قبل مهلة محددة']] })}
      ${field({ name: 'cancellation_days', label: 'أيام مهلة الإلغاء', type: 'number', min: 1, max: 365, value: v?.cancellation_days ?? 1 })}</div>
      <div class="row">${field({ name: 'booking_start', label: 'وقت الدخول', type: 'time', value: v?.booking_start || '17:00', required: true })}
      ${field({ name: 'booking_end', label: 'وقت الخروج', type: 'time', value: v?.booking_end || '23:00', required: true })}</div>
      ${field({ name: 'features', label: 'المزايا (افصل بفاصلة)', value: (v?.features || []).join('، ') })}
      <div class="row">${field({ name: 'latitude', label: 'خط العرض', type: 'number', step: 'any', value: v?.latitude ?? '' })}${field({ name: 'longitude', label: 'خط الطول', type: 'number', step: 'any', value: v?.longitude ?? '' })}</div>
      <div class="row">${field({ name: 'offer_title', label: 'عنوان العرض', value: v?.offer_title })}${field({ name: 'offer_expires_at', label: 'انتهاء العرض', type: 'date', value: v?.offer_expires_at })}</div>
      ${field({ name: 'offer_description', label: 'تفاصيل العرض', type: 'textarea', value: v?.offer_description, rows: 2 })}
      <div class="row">${field({ name: 'bank_name', label: 'اسم البنك', value: v?.bank_name })}${field({ name: 'bank_account_name', label: 'اسم صاحب الحساب', value: v?.bank_account_name })}${field({ name: 'bank_iban', label: 'IBAN', value: v?.bank_iban })}</div>
      <div class="row">${field({ name: 'status', label: 'الحالة', value: v?.status || 'active', options: Object.entries(VENUE_STATUS).map(([k, [l]]) => [k, l]) })}
      ${v ? field({ name: 'owner_id', label: 'المالك', value: v.owner_id || '', options: [['', 'إدارة المنصة'], ...owners.map((o) => [o.id, o.name])] }) : ''}
      ${v ? field({ name: 'commission_rate', label: 'نسبة العمولة %', type: 'number', step: '0.01', min: 0, max: 100, value: v.commission_rate }) : ''}</div>
      <label class="check"><input type="checkbox" name="is_featured" ${v?.is_featured ? 'checked' : ''} /> قاعة مميزة</label>
      <label class="field"><span>صورة الغلاف</span><input type="file" name="cover" accept="image/jpeg,image/png,image/webp" /></label>
      <label class="field"><span>صور إضافية (حتى 8)</span><input type="file" name="gallery" accept="image/jpeg,image/png,image/webp" multiple /></label>
      <label class="field"><span>مرفقات PDF (حتى 5)</span><input type="file" name="attachments" accept="application/pdf" multiple /></label>`,
    onOpen: (form) => bindLocation(form, v),
    onSubmit: async (form) => {
      // The market select is disabled when editing, so it is absent from the form data.
      const marketValue = form.get('market_code') || v?.market_code;
      const market = d.markets.find((m) => m.code === marketValue);
      const parsed = String(form.get('packages')).split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
        const [name, price, includes = ''] = line.split('|').map((part) => part.trim());
        const amount = Number(price);
        if (!name || !Number.isFinite(amount)) throw new Error(`سطر الباقة غير صالح: ${line}`);
        return { name, price: amount, includes: includes.split(/[,،]/).map((x) => x.trim()).filter(Boolean) };
      });
      if (!parsed.length || parsed.length > 5) throw new Error('أضف من باقة واحدة إلى خمس باقات.');
      const number = (key) => (String(form.get(key)).trim() === '' ? null : Number(form.get(key)));
      const body = {
        name: String(form.get('name')).trim(), market_code: marketValue,
        governorate: market?.code === 'OM' ? form.get('governorate') : '', city: form.get('city'),
        area: String(form.get('area')).trim(), type: form.get('type'), capacity: Number(form.get('capacity')),
        price: Math.min(...parsed.map((p) => p.price)), packages: parsed, deposit: Number(form.get('deposit') || 0),
        cancellation_policy: form.get('cancellation_policy'), cancellation_days: Number(form.get('cancellation_days') || 1),
        booking_start: form.get('booking_start'), booking_end: form.get('booking_end'),
        features: String(form.get('features')).split(/[,،]/).map((x) => x.trim()).filter(Boolean),
        latitude: number('latitude'), longitude: number('longitude'),
        offer_title: String(form.get('offer_title')).trim(), offer_description: String(form.get('offer_description')).trim(), offer_expires_at: String(form.get('offer_expires_at')).trim(),
        bank_name: String(form.get('bank_name')).trim(), bank_account_name: String(form.get('bank_account_name')).trim(), bank_iban: String(form.get('bank_iban')).trim(),
        status: form.get('status'), is_featured: form.get('is_featured') === 'on',
      };
      // The server rejects blank bank details, so only send them when filled in.
      for (const key of ['bank_name', 'bank_account_name', 'bank_iban']) if (!body[key]) delete body[key];
      if (v) body.owner_id = form.get('owner_id') || '';
      const saved = v ? await api(`/api/venues/${v.id}`, { method: 'PATCH', body }) : await api('/api/venues', { method: 'POST', body });
      const venueId = saved.venue.id;
      if (v && form.get('commission_rate') !== '' && Number(form.get('commission_rate')) !== Number(v.commission_rate)) {
        await api(`/api/venues/${venueId}/commission`, { method: 'PATCH', body: { commission_rate: Number(form.get('commission_rate')) } });
      }
      const cover = form.get('cover');
      if (cover?.size) await api(`/api/venues/${venueId}/image`, { method: 'POST', body: { data_url: await readFile(cover) } });
      for (const file of form.getAll('gallery').filter((f) => f.size).slice(0, 8)) {
        await api(`/api/venues/${venueId}/media`, { method: 'POST', body: { kind: 'image', name: file.name, data_url: await readFile(file) } });
      }
      for (const file of form.getAll('attachments').filter((f) => f.size).slice(0, 5)) {
        await api(`/api/venues/${venueId}/media`, { method: 'POST', body: { kind: 'attachment', name: file.name, data_url: await readFile(file) } });
      }
      toast('تم حفظ القاعة.');
    },
  });
}

/** Fills the governorate and city selects from the chosen market's data. */
function bindLocation(form, venue) {
  const markets = state.data.markets;
  const market = form.elements.market_code;
  const governorate = form.elements.governorate;
  const city = form.elements.city;
  const fill = (select, values, selected) => {
    select.innerHTML = values.map((value) => `<option value="${h(value)}" ${value === selected ? 'selected' : ''}>${h(value)}</option>`).join('');
  };
  const update = (initial) => {
    const current = markets.find((m) => m.code === market.value);
    const map = current?.governorates || {};
    const governorates = Object.keys(map);
    governorate.closest('.field').hidden = current?.code !== 'OM';
    fill(governorate, governorates, initial ? venue?.governorate : governorate.value);
    fill(city, map[governorate.value] || [], initial ? venue?.city : undefined);
  };
  market.disabled = Boolean(venue);
  market.addEventListener('change', () => update(false));
  governorate.addEventListener('change', () => fill(city, (markets.find((m) => m.code === market.value)?.governorates || {})[governorate.value] || [], undefined));
  update(true);
}

function adDialog(id) {
  const d = state.data;
  const ad = id ? d.ads.find((a) => a.id === id) : null;
  const venues = d.venues.filter((v) => v.status === 'active' || v.id === ad?.venue_id);
  if (!venues.length) return toast('لا توجد قاعات منشورة للإعلان.', true);
  openDialog({
    title: ad ? 'تعديل الإعلان' : 'إعلان جديد',
    body: `${field({ name: 'venue_id', label: 'القاعة', value: ad?.venue_id, options: venues.map((v) => [v.id, v.name]) })}
      ${field({ name: 'title', label: 'العنوان', value: ad?.title, required: true })}${field({ name: 'description', label: 'الوصف', type: 'textarea', value: ad?.description, rows: 2 })}
      <div class="row">${field({ name: 'placement', label: 'الموضع', value: ad?.placement, options: Object.entries(PLACEMENTS) })}
      ${field({ name: 'status', label: 'الحالة', value: ad?.status || 'active', options: [['active', 'نشط'], ['paused', 'متوقف']] })}</div>
      <div class="row">${field({ name: 'starts_on', label: 'يبدأ في', type: 'date', value: ad?.starts_on || today(), required: true })}${field({ name: 'ends_on', label: 'ينتهي في', type: 'date', value: ad?.ends_on || plus(30), required: true })}</div>`,
    onSubmit: async (form) => {
      const body = Object.fromEntries(['venue_id', 'title', 'description', 'placement', 'status', 'starts_on', 'ends_on'].map((k) => [k, String(form.get(k)).trim()]));
      await api(ad ? `/api/ads/${ad.id}` : '/api/ads', { method: ad ? 'PATCH' : 'POST', body });
      toast('تم حفظ الإعلان.');
    },
  });
}

function legalDialog(key) {
  const sections = state.data.legalDocuments?.[key]?.sections || [];
  const text = sections.map((s) => `# ${s.heading}\n${s.body}`).join('\n\n');
  openDialog({
    title: LEGAL_DOCS[key],
    body: `<p style="color:var(--muted)">اكتب كل بند بعنوان في سطر يبدأ بـ # يليه نص البند.</p>${field({ name: 'text', label: 'النص', type: 'textarea', value: text, required: true, rows: 16 })}`,
    onSubmit: async (form) => {
      const parsed = [];
      for (const line of String(form.get('text')).split('\n')) {
        if (line.startsWith('# ')) parsed.push({ heading: line.slice(2).trim(), body: '' });
        else if (parsed.length) parsed[parsed.length - 1].body += `${parsed[parsed.length - 1].body ? '\n' : ''}${line}`;
      }
      const sectionsOut = parsed.map((s) => ({ heading: s.heading, body: s.body.trim() })).filter((s) => s.heading || s.body);
      if (!sectionsOut.length) throw new Error('أضف بندًا واحدًا على الأقل بعنوان يبدأ بـ #.');
      await api(`/api/legal-documents/${key}`, { method: 'PUT', body: { sections: sectionsOut } });
      toast('تم حفظ المستند.');
    },
  });
}

const simpleDialog = (title, fields, onSubmit, submit = 'حفظ') => openDialog({
  title, submit, body: fields.map(field).join(''),
  onSubmit: async (form) => { await onSubmit(Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v).trim()]))); toast('تم الحفظ.'); },
});

const confirmDialog = (message, onConfirm, label = 'تأكيد') => openDialog({
  title: 'تأكيد', body: `<p>${h(message)}</p>`, submit: label, onSubmit: async () => { await onConfirm(); toast('تم تنفيذ الإجراء.'); },
});

// ---------- actions ----------

const post = (path, body = {}) => api(path, { method: 'POST', body });

const handlers = {
  nav: ({ page }) => { state.page = page; render(); scrollTo(0, 0); },
  'toggle-menu': () => {
    const sidebar = $('.sidebar');
    sidebar.classList.toggle('mobile-open');
    $('.sidebar-backdrop').hidden = !sidebar.classList.contains('mobile-open');
  },
  'close-menu': () => {
    $('.sidebar').classList.remove('mobile-open');
    $('.sidebar-backdrop').hidden = true;
  },
  'filter-venues': ({ key }) => { state.filters.venues = key; render(); },
  'filter-bookings': ({ key }) => { state.filters.bookings = key; render(); },
  logout: async () => {
    try { await post('/api/auth/logout'); } catch { /* the session may already be gone */ }
    state.user = null;
    state.data = null;
    render();
  },
  'demo-login': async () => {
    try { await post('/api/admin/demo-login'); await refresh(); } catch (error) { toast(error.message, true); }
  },
  'new-venue': () => venueDialog(null),
  'edit-venue': ({ id }) => venueDialog(id),
  'publish-venue': ({ id }) => act(() => api(`/api/venues/${id}`, { method: 'PATCH', body: { status: 'active' } }), 'تم اعتماد القاعة.'),
  'set-venue-status': ({ id, status }) => act(() => api(`/api/venues/${id}`, { method: 'PATCH', body: { status } }), 'تم تحديث الحالة.'),
  booking: ({ id }) => bookingDialog(id),
  'b-approve': ({ id }) => { $('#dialog').close(); act(() => post(`/api/bookings/${id}/approve`), 'تمت الموافقة على الطلب.'); },
  'b-reject': ({ id }) => askReason('رفض الطلب', 'سبب الرفض (5 أحرف على الأقل)', `/api/bookings/${id}/reject`),
  'b-verify': ({ id }) => { $('#dialog').close(); act(() => post(`/api/bookings/${id}/verify-payment`), 'تم قبول الإيصال.'); },
  'b-reject-payment': ({ id }) => askReason('رفض الإيصال', 'سبب رفض الإيصال', `/api/bookings/${id}/reject-payment`),
  'b-refund': ({ id }) => askReason('استرداد الحجز', 'سبب الاسترداد', `/api/bookings/${id}/refund`),
  'b-deposit-approve': ({ id }) => confirmDialog('الموافقة على إرجاع التأمين كاملًا للعميل؟', () => post(`/api/bookings/${id}/deposit-owner`, { decision: 'approve' })),
  'b-deposit-object': ({ id }) => amountReasonDialog('اعتراض على التأمين', 'مبلغ الضرر', (amount, reason) => post(`/api/bookings/${id}/deposit-owner`, { decision: 'object', amount, reason })),
  'b-deposit-review': ({ id }) => amountReasonDialog('قرار الإدارة في الاعتراض', 'المبلغ المخصوم', (amount, reason) => post(`/api/bookings/${id}/deposit-review`, { amount, reason })),
  'b-record-refund': ({ id }) => simpleDialog('تسجيل الإرجاع التجريبي', [{ name: 'reference', label: 'مرجع التسجيل', required: true }], (v) => post(`/api/bookings/${id}/record-refund`, { reference: v.reference })),
  'reset-password': ({ id, name }) => simpleDialog(`إعادة تعيين كلمة مرور ${name}`, [{ name: 'password', label: 'كلمة المرور الجديدة (12 حرفًا على الأقل)', type: 'password', required: true }], (v) => post(`/api/admin/users/${id}/password`, { new_password: v.password })),
  'resolve-support': ({ id }) => act(() => post(`/api/support/${id}/resolve`), 'تمت المعالجة.'),
  'new-ad': () => adDialog(null),
  'edit-ad': ({ id }) => adDialog(id),
  'delete-ad': ({ id }) => confirmDialog('حذف هذا الإعلان؟', () => api(`/api/ads/${id}`, { method: 'DELETE', body: {} }), 'حذف'),
  'owner-payout': ({ id }) => {
    const b = state.data.payoutBalances.find((x) => x.venue_id === id);
    simpleDialog(`تحويل لمالك ${b.venue}`, [
      { name: 'amount', label: `المبلغ (المتبقي ${b.remaining})`, type: 'number', step: '0.01', required: true },
      { name: 'transfer_date', label: 'تاريخ التحويل', type: 'date', value: today(), required: true }, { name: 'reference', label: 'مرجع التحويل', required: true },
    ], (v) => post('/api/owner-payouts', { venue_id: id, amount: Number(v.amount), transfer_date: v.transfer_date, reference: v.reference }), 'تسجيل');
  },
  'service-payout': ({ id }) => {
    const b = state.data.serviceBalances.find((x) => x.provider_id === id);
    simpleDialog(`تحويل لمقدم الخدمة ${b.provider_name}`, [
      { name: 'amount', label: `المبلغ (المتبقي ${b.remaining})`, type: 'number', step: '0.01', required: true }, { name: 'reference', label: 'المرجع التجريبي', required: true },
    ], (v) => post('/api/service-payouts', { provider_id: id, amount: Number(v.amount), reference: v.reference }), 'تسجيل');
  },
  'new-type': () => simpleDialog('نوع جديد', [{ name: 'name', label: 'اسم النوع', required: true }], (v) => post('/api/venue-types', { name: v.name })),
  'rename-type': ({ name }) => simpleDialog('تعديل الاسم', [{ name: 'name', label: 'الاسم', value: name, required: true }], (v) => api('/api/venue-types', { method: 'PATCH', body: { current_name: name, name: v.name } })),
  'toggle-type': ({ name, active }) => act(() => api('/api/venue-types', { method: 'PATCH', body: { current_name: name, active: active === '1' } }), 'تم التحديث.'),
  'delete-type': ({ name }) => confirmDialog(`حذف النوع «${name}»؟`, () => api('/api/venue-types', { method: 'DELETE', body: { name } }), 'حذف'),
  'edit-tax': ({ code }) => {
    const m = state.data.markets.find((x) => x.code === code);
    simpleDialog(`ضريبة ${m.name}`, [{ name: 'tax', label: 'نسبة الضريبة %', type: 'number', step: '0.01', min: 0, max: 50, value: m.tax, required: true }], (v) => api(`/api/markets/${code}`, { method: 'PATCH', body: { tax: Number(v.tax) } }));
  },
  'toggle-market': ({ code, active }) => act(() => api(`/api/markets/${code}`, { method: 'PATCH', body: { active: active === '1' } }), 'تم التحديث.'),
  'edit-commission': ({ id }) => {
    const p = state.data.providerCommissions.find((x) => x.id === id);
    simpleDialog(`عمولة ${p.name}`, [{ name: 'rate', label: 'النسبة %', type: 'number', step: '0.01', min: 0, max: 100, value: p.rate ?? '', required: true }], (v) => api(`/api/admin/provider-commissions/${id}`, { method: 'PUT', body: { rate: Number(v.rate) } }));
  },
  'new-gateway': () => simpleDialog('بوابة دفع جديدة', [{ name: 'name', label: 'الاسم', required: true }, { name: 'provider', label: 'النوع', options: Object.entries(GATEWAYS) }], (v) => post('/api/payment-gateways', { name: v.name, provider: v.provider, active: false })),
  'toggle-gateway': ({ id, active }) => act(() => api('/api/payment-gateways', { method: 'PATCH', body: { id, active: active === '1' } }), 'تم التحديث.'),
  'delete-gateway': ({ id }) => confirmDialog('حذف هذه البوابة؟', () => api('/api/payment-gateways', { method: 'DELETE', body: { id } }), 'حذف'),
  'edit-legal': ({ key }) => legalDialog(key),
};

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  const handler = el && handlers[el.dataset.action];
  if (!handler) return;
  Promise.resolve(handler(el.dataset)).catch((error) => toast(error.message, true));
});

document.addEventListener('change', (event) => {
  if (event.target.matches('[data-language-select]')) setLanguage(event.target.value);
});

document.addEventListener('submit', async (event) => {
  if (event.target.id !== 'login-form') return;
  event.preventDefault();
  const form = new FormData(event.target);
  const error = $('#login-error');
  error.hidden = true;
  try {
    await post('/api/admin/login', { email: String(form.get('email')).trim(), password: String(form.get('password')) });
    await refresh();
  } catch (cause) {
    error.textContent = localizedError(cause.message);
    error.hidden = false;
  }
});

(async () => {
  document.documentElement.lang = state.language;
  document.documentElement.dir = state.language === 'en' ? 'ltr' : 'rtl';
  document.title = state.language === 'en' ? 'Ons Admin Panel' : 'لوحة إدارة أنس';
  render();
  try {
    await refresh();
  } catch {
    render();
  }
})();
