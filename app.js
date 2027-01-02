const state = {
  user: null,
  csrf: '',
  data: null,
  page: 'dashboard',
  filter: 'all',
  search: '',
  period: 7,
  monthOffset: 0,
  ownerCalendar: null,
  ownerReportFilters: { venueId: '', start: '', end: '' },
  ownerReportPage: 1,
  ownerReport: null,
  ownerBookingPage: 1,
  ownerBookings: null,
  authMode: 'login',
  authMethod: 'phone',
  authEmail: '',
  registrationRole: 'customer',
  ownerApplication: null,
  ownerApplicationImageCount: 0,
  ownerRoleAvailable: false,
  providerApplication: null,
  providerRoleAvailable: false,
  webPushConfigured: false,
  demoAccountsEnabled: true,
  demoProviderEnabled: false,
  phoneLoginEnabled: false,
  maintenanceMode: false,
  passwordMinLength: 12,
  platformName: 'أنس',
  supportEmail: '',
  compareVenueIds: [],
  comparisonUserId: '',
  discoveryFilters: { governorate: '', city: '', type: '', minPrice: '', maxPrice: '', guests: '', feature: '', minRating: '', instant: '', sortPrice: '', dateFrom: '', dateTo: '' },
  discoveryResultIds: null,
  serviceFilters: { query: '', category: '', governorate: '', minPrice: '', maxPrice: '', sortPrice: '', dateFrom: '', dateTo: '' },
  serviceSearchResultIds: null,
  serviceVenueBookingId: '',
  customerEvent: null,
};

const OMAN_REGISTRATION_LOCATIONS = {
  'محافظة مسقط': ['مسقط', 'مطرح', 'العامرات', 'بوشر', 'السيب', 'قريات'],
  'محافظة ظفار': ['صلالة', 'طاقة', 'مرباط', 'رخيوت', 'ثمريت', 'ضلكوت', 'المزيونة', 'مقشن', 'شليم وجزر الحلانيات', 'سدح'],
  'محافظة مسندم': ['خصب', 'دبا', 'بخا', 'مدحاء'],
  'محافظة البريمي': ['البريمي', 'محضة', 'السنينة'],
  'محافظة الداخلية': ['نزوى', 'بهلاء', 'منح', 'الحمراء', 'أدم', 'إزكي', 'سمائل', 'بدبد', 'الجبل الأخضر'],
  'محافظة شمال الباطنة': ['صحار', 'شناص', 'لوى', 'صحم', 'الخابورة', 'السويق'],
  'محافظة جنوب الباطنة': ['الرستاق', 'العوابي', 'المصنعة', 'بركاء', 'نخل', 'وادي المعاول'],
  'محافظة شمال الشرقية': ['إبراء', 'المضيبي', 'بدية', 'القابل', 'وادي بني خالد', 'دماء والطائيين', 'سناو'],
  'محافظة جنوب الشرقية': ['صور', 'الكامل والوافي', 'جعلان بني بوحسن', 'جعلان بني بوعلي', 'مصيرة'],
  'محافظة الظاهرة': ['عبري', 'ينقل', 'ضنك'],
  'محافظة الوسطى': ['هيماء', 'محوت', 'الدقم', 'الجازر'],
};

// Used only until the server's own list arrives (it is in every bootstrap).
const REVIEW_CATEGORIES = [
  ['staff_interaction', 'الموظفين والتعامل'],
  ['facilities_services', 'المرافق والخدمات'],
  ['cleanliness', 'النظافة'],
  ['location', 'الموقع'],
  ['photo_accuracy', 'مطابقة الصور للواقع'],
  ['owner_response_time', 'سرعة استجابة صاحب القاعه'],
];

/** The aspects a new venue or service review is scored on, as [id, name], in the administrator's order. */
function reviewAspects(scope) {
  const list = state.data?.reviewCriteria;
  if (!Array.isArray(list)) return scope === 'venue' ? REVIEW_CATEGORIES : [];
  return list.filter((item) => item.scope === scope && item.active).map((item) => [item.id, item.label]);
}

/** The name of any aspect a review was scored on, hidden ones included, so older reviews keep theirs. */
function reviewAspectName(key) {
  return state.data?.reviewCriteria?.find((item) => item.id === key)?.label
    || REVIEW_CATEGORIES.find(([id]) => id === key)?.[1] || '';
}

const RATING_OPTIONS = '<option value="" selected disabled>اختر التقييم</option><option value="5">★★★★★ · ممتاز</option><option value="4">★★★★☆ · جيد جدًا</option><option value="3">★★★☆☆ · جيد</option><option value="2">★★☆☆☆ · يحتاج تحسينًا</option><option value="1">★☆☆☆☆ · ضعيف</option>';
const aspectFields = (aspects) => aspects.map(([key, label]) =>
  `<label class="form-field"><span>${h(label)} <b>*</b></span><select name="criteria_${h(key)}" required>${RATING_OPTIONS}</select></label>`).join('');

let PROVIDER_CATEGORIES = [
  ['photography', 'التصوير'],
  ['hospitality', 'الضيافة'],
  ['wedding_cars', 'تأجير سيارات الأفراح وتزيينها'],
];

const SERVICE_BOOKING_STATUSES = { pending: 'بانتظار الموافقة', awaiting_payment: 'بانتظار الدفع التجريبي', confirmed: 'مؤكد تجريبيًا', rejected: 'مرفوض', cancelled: 'ملغي' };

const roles = {
  admin: {
    label: 'إدارة النظام',
    home: 'dashboard',
    links: [
      ['dashboard', 'نظرة عامة', 'dashboard'],
      ['bookings', 'الحجوزات', 'bookings'],
      ['venues', 'القاعات', 'building'],
      ['ads', 'الإعلانات', 'megaphone'],
      ['customers', 'العملاء', 'users'],
      ['payments', 'المدفوعات والتسويات', 'wallet'],
      ['payment-gateways', 'بوابات الدفع', 'wallet'],
      ['payouts', 'تحويلات أصحاب القاعات', 'wallet'],
      ['analytics', 'التحليلات', 'chart'],
      ['commissions', 'نسب عمولات القاعات', 'tag'],
      ['provider-commissions', 'عمولات مقدمي الخدمات', 'tag'],
      ['service-bookings-admin', 'حجوزات الخدمات', 'bookings'],
      ['service-payouts', 'تحويلات مقدمي الخدمات', 'wallet'],
      ['legal', 'السياسات والاتفاقيات', 'settings'],
      ['markets', 'الدول والأسواق', 'globe'],
      ['reports', 'التقارير وسجل النشاط', 'chart'],
      ['support', 'الدعم والتقييمات', 'headset'],
    ],
  },
  owner: {
    label: 'صاحب القاعه',
    home: 'owner-home',
    links: [
      ['owner-home', 'لوحة التحكم', 'dashboard'],
      ['owner-bookings', 'طلبات الحجوزات', 'bookings'],
      ['owner-calendar', 'التقويم والمواعيد', 'calendar'],
      ['owner-venues', 'إدارة القاعات', 'building'],
      ['owner-reviews', 'التقييمات', 'star'],
      ['owner-payments', 'المالية والتسويات', 'wallet'],
      ['owner-insights', 'الإحصاءات والأسعار', 'chart'],
      ['partner-packages', 'الباقات والإعلانات', 'tag'],
      ['help', 'المساعدة والتواصل', 'headset'],
    ],
  },
  provider: {
    label: 'مقدم خدمات المناسبات',
    home: 'provider-home',
    links: [['provider-home', 'خدماتي', 'star'], ['provider-bookings', 'طلبات الخدمات', 'bookings'], ['service-payouts', 'تحويلاتي', 'wallet'], ['partner-packages', 'الباقات والرسوم', 'tag'], ['help', 'المساعدة والتواصل', 'headset']],
  },
  customer: {
    label: 'حساب العميل',
    home: 'discover',
    links: [
      ['discover', 'البحث', 'search'],
      ['offers', 'العروض', 'tag'],
      ['my-bookings', 'حجوزاتي', 'bookings'],
      ['services', 'خدمات المناسبات', 'star'],
      ['service-bookings', 'حجوزات الخدمات', 'calendar'],
      ['saved', 'القاعات المفضلة', 'heart'],
      ['compare', 'المقارنات', 'compare'],
      ['settings', 'الإعدادات', 'settings'],
    ],
  },
};

const WORKSPACES = { customer: 'مساحة العميل', owner: 'مساحة صاحب القاعة', provider: 'مساحة مقدم الخدمة' };

const allPages = {
  dashboard: renderAdminDashboard,
  bookings: renderAdminBookings,
  venues: renderAdminVenues,
  ads: renderAdminAds,
  customers: renderCustomers,
  payments: renderPayments,
  'payment-gateways': renderPaymentGateways,
  payouts: renderOwnerPayouts,
  analytics: renderAnalytics,
  commissions: renderVenueCommissions,
  'provider-commissions': renderProviderCommissions,
  'service-bookings-admin': renderServiceBookings,
  'service-payouts': renderServicePayouts,
  legal: renderLegalDocuments,
  markets: renderMarkets,
  reports: renderReports,
  support: renderSupport,
  'owner-home': renderOwnerDashboard,
  'owner-bookings': renderOwnerBookings,
  'owner-calendar': renderOwnerCalendar,
  'owner-venues': renderOwnerVenues,
  'owner-reviews': renderOwnerReviews,
  'owner-payments': renderOwnerPayments,
  'owner-insights': (...args) => renderOwnerInsights(...args),
  'partner-packages': renderPartnerPackages,
  'provider-home': renderProviderHome,
  'provider-bookings': renderServiceBookings,
  services: renderServices,
  'service-bookings': renderServiceBookings,
  discover: renderCustomerDiscovery,
  offers: renderCustomerOffers,
  'my-bookings': renderCustomerBookings,
  'customer-event': renderCustomerEvent,
  saved: renderSavedVenues,
  compare: renderCustomerComparisons,
  settings: renderCustomerSettings,
  help: renderHelpCenter,
  contact: renderContactPage,
  about: renderAboutPage,
};

let activeDialog = null;
let requestInFlight = false;
let ownerBookingsSearchTimer = null;
let publicConfigLoad = null;

function h(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

// ---------- phone numbers ----------
// The countries switched on in the markets settings, each with its dialing code, length and first digits.
const DEFAULT_PHONE_COUNTRIES = [{ country: 'OM', name: 'سلطنة عُمان', dial: '968', length: 8, starts: '79' }];
const phoneCountries = () => (Array.isArray(state.phoneCountries) && state.phoneCountries.length ? state.phoneCountries : DEFAULT_PHONE_COUNTRIES);
const phoneLocalPattern = (country) => new RegExp(`^[${country.starts}]\\d{${country.length - 1}}$`);

/** What to type, in words, for one country. */
function phoneHint(country = phoneCountries()[0]) {
  return `أدخل رقم هاتف صحيحًا من ${country.length} أرقام يبدأ بـ ${[...country.starts].join(' أو ')}.`;
}

/** A phone box: the dialing code (a list when several countries are on) and the local digits. */
function phoneInputMarkup(name, { required = false, value = '' } = {}) {
  const countries = phoneCountries();
  const current = countries.find((country) => String(value).startsWith(`+${country.dial}`)) || countries[0];
  const local = value ? String(value).replace(`+${current.dial}`, '') : '';
  const code = countries.length > 1
    ? `<select name="${name}_dial" dir="ltr" aria-label="رمز الدولة">${countries.map((country) => `<option value="${h(country.dial)}" ${country === current ? 'selected' : ''}>+${h(country.dial)}</option>`).join('')}</select>`
    : `<span dir="ltr">+${h(current.dial)}</span><input type="hidden" name="${name}_dial" value="${h(current.dial)}" />`;
  const longest = Math.max(...countries.map((country) => country.length));
  const placeholder = countries.length > 1 ? 'رقم الهاتف' : `${current.starts[0]}${'X'.repeat(current.length - 1)}`;
  return `<div class="oman-phone-input">${code}<input name="${name}" type="tel" autocomplete="tel" maxlength="${longest}" inputmode="numeric" placeholder="${placeholder}" ${required ? 'required' : ''} value="${h(local)}" /></div>`;
}

/** The number from a phone box in full form, "+" code and digits; empty when left blank. Throws when it does not fit the country. */
function readPhone(source, name) {
  const get = (key) => (typeof source?.get === 'function' ? source.get(key) : source?.[key]);
  const digits = String(get(name) || '').replace(/\D/g, '');
  if (!digits) return '';
  const countries = phoneCountries();
  const country = countries.find((item) => item.dial === String(get(`${name}_dial`) || '')) || countries[0];
  if (!phoneLocalPattern(country).test(digits)) throw new Error(phoneHint(country));
  return `+${country.dial}${digits}`;
}

/** A number typed in the sign-in box, in full form; null when it is not a phone number of an active country. */
function typedPhone(value) {
  const typed = String(value || '').trim().replace(/[\s-]/g, '');
  const digits = typed.replace(/^\+|^00/, '');
  if (!/^\d+$/.test(digits)) return null;
  for (const country of phoneCountries()) {
    if (digits.startsWith(country.dial) && phoneLocalPattern(country).test(digits.slice(country.dial.length))) return `+${digits}`;
  }
  const local = phoneCountries().find((country) => phoneLocalPattern(country).test(digits));
  return local ? `+${local.dial}${digits}` : null;
}

const iconPaths = {
  dashboard: '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/>',
  bookings: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  building: '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 9h.01M15 9h.01M9 12h.01M15 12h.01"/>',
  megaphone: '<path d="M3 11v2h4l10 5V6L7 11H3Z"/><path d="m7 13 1 5h4l-2-4M17 9l4-2M17 15l4 2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  wallet: '<rect x="2" y="5" width="20" height="15" rx="2"/><path d="M2 9h20M16 15h.01M6 5V3h12v2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  chart: '<path d="M3 3v18h18M7 14l4-4 4 4 6-7"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3"/>',
  headset: '<path d="M3 13v-2a9 9 0 0 1 18 0v2"/><path d="M5 13h2v6H5a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2ZM19 13h-2v6h2a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2ZM17 20a5 5 0 0 1-5 2"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
  tag: '<path d="M20.6 13.4 13 21l-10-10V3h8l9.6 9.6a.6.6 0 0 1 0 .8Z"/><circle cx="7.5" cy="7.5" r="1"/>',
  heart: '<path d="M20.8 8.6c0 5.2-8.8 11-8.8 11s-8.8-5.8-8.8-11A4.6 4.6 0 0 1 12 6.1a4.6 4.6 0 0 1 8.8 2.5Z"/>',
  compare: '<path d="m16 3 4 4-4 4M4 7h16M8 21l-4-4 4-4M20 17H4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.8 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.8-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.8-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.8 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z"/>',
  key: '<circle cx="8" cy="15" r="5"/><path d="m11.5 11.5 8-8 2 2-2 2 2 2-3 3-2-2-3.5 3.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.2 1.8c-1.2 1.1-1.8 1.4-1.8 3M12 17h.01"/>',
  minusCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
  percent: '<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  logout: '<path d="M10 17l5-5-5-5M15 12H3M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  pin: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
};

function icon(name) {
  return `<svg class="app-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${iconPaths[name] || iconPaths.info}</svg>`;
}

function iconForGlyph(glyph) {
  return ({
    '◫': 'dashboard', '▤': 'bookings', '⌂': 'building', '▧': 'megaphone',
    '♧': 'users', '◈': 'wallet', '◎': 'globe', '▥': 'chart', '♡': 'heart',
    '▦': 'calendar', '⌕': 'search', '٪': 'tag', '⇄': 'compare', '⚙': 'settings',
    '◷': 'clock', '✓': 'check', '☆': 'star', '؟': 'help', '−': 'minusCircle',
    '×': 'close', '↗': 'info', '٪': 'percent', 'ر.ع.': 'wallet',
  })[glyph] || 'info';
}

function asNumber(value) {
  return Number(value || 0);
}

function number(value) {
  return asNumber(value).toLocaleString(window.onsI18n?.getLocale() || 'ar-OM', { maximumFractionDigits: 2 });
}

function money(amount, currency = 'OMR') {
  const market = state.data?.markets?.find((item) => item.currency_code === currency);
  return `${number(amount)} <small>${h(market?.symbol || currency)}</small>`;
}

function governorateForVenue(venue, marketCode) {
  const market = state.data.markets.find((item) => item.code === marketCode);
  if (venue?.governorate && market?.governorates?.[venue.governorate]) return venue.governorate;
  return Object.entries(market?.governorates || {}).find(([, wilayas]) => wilayas.includes(venue?.city))?.[0] || '';
}

function governorateOptions(marketCode, selected = '') {
  const market = state.data?.markets?.find((item) => item.code === marketCode);
  const governorates = market?.governorates || (marketCode === 'OM' ? OMAN_REGISTRATION_LOCATIONS : {});
  return `<option value="">اختر المحافظة</option>${Object.keys(governorates).map((name) => `<option value="${h(name)}" ${selected === name ? 'selected' : ''}>${h(name)}</option>`).join('')}`;
}

function wilayaOptions(marketCode, governorate = '', selected = '', allLabel = 'اختر الولاية') {
  const market = state.data?.markets?.find((item) => item.code === marketCode);
  const governorates = market?.governorates || (marketCode === 'OM' ? OMAN_REGISTRATION_LOCATIONS : {});
  const wilayas = governorate ? governorates[governorate] || [] : market?.cities || [];
  return `<option value="">${h(allLabel)}</option>${wilayas.map((name) => `<option value="${h(name)}" ${selected === name ? 'selected' : ''}>${h(name)}</option>`).join('')}`;
}

function updateWilayaSelect(select, marketCode, governorate, selected = '', allLabel = 'اختر الولاية') {
  if (!select) return;
  select.innerHTML = wilayaOptions(marketCode, governorate, selected, allLabel);
  select.value = selected;
}

function dateLabel(date, options = { day: 'numeric', month: 'short' }) {
  if (!date) return '—';
  return new Intl.DateTimeFormat(window.onsI18n?.getLocale() || 'ar-OM', options).format(new Date(`${date}T12:00:00`));
}

function statusLabel(status) {
  return ({
    pending: 'بانتظار موافقة القاعة',
    awaiting_payment: 'بانتظار الدفع',
    confirmed: 'حجز مؤكد',
    rejected: 'مرفوض',
    cancelled: 'ملغي',
    unpaid: 'غير مدفوع',
    paid: 'تم التحقق من الدفع',
    active: 'منشورة',
    inactive: 'متوقفة',
    review: 'قيد مراجعة الإدارة',
    open: 'بحاجة إلى متابعة',
    resolved: 'تمت المعالجة',
    refunded: 'مسترد',
  })[status] || status;
}

function pill(status) {
  return `<span class="status status-${h(status)}">${h(statusLabel(status))}</span>`;
}

const receiptUnderReview = (booking) => booking.status === 'awaiting_payment' && booking.payment_review_status === 'pending_review';
/** Only the admin reviews a transfer to the platform's account; an owner still reviews one sent to their own account before 2027-01. */
const canReviewReceipt = (booking) => booking.payment_method === 'bank_transfer' && booking.payment_review_status === 'pending_review'
  && (state.user?.role === 'admin' || (state.user?.role === 'owner' && booking.transfer_to !== 'platform'));

/** The platform's account to transfer to, and the receipt field. Shown only when the admin has entered the account. */
function transferAccountMarkup(amount, currency) {
  const account = state.data.transferAccount;
  if (!account) return '';
  return `<div class="bank-account-card"><strong>حساب منصة أنس للتحويل</strong><dl><div><dt>المبلغ</dt><dd>${money(amount, currency)}</dd></div><div><dt>البنك</dt><dd>${h(account.bank_name)}</dd></div><div><dt>اسم صاحب الحساب</dt><dd>${h(account.bank_account_name)}</dd></div><div><dt>IBAN</dt><dd dir="ltr">${h(account.bank_iban)}</dd></div></dl></div>
    <label class="form-field"><span>صورة إيصال التحويل <b>*</b></span><input type="file" name="receipt" accept="image/jpeg,image/png,image/webp"></label>
    <small class="help-text">JPEG أو PNG أو WebP · حتى ١٠ ميغابايت. تراجع الإدارة الإيصال ثم يتأكد الحجز.</small>`;
}

/** The receipt picked in a payment form as a data URL, or null after telling the customer what is wrong. */
async function readReceipt(form) {
  const receipt = form.get('receipt');
  const problem = !(receipt instanceof File) || !receipt.size ? 'أرفق صورة إيصال التحويل.'
    : !['image/jpeg', 'image/png', 'image/webp'].includes(receipt.type) ? 'صيغة الإيصال يجب أن تكون JPEG أو PNG أو WebP.'
      : receipt.size > 10 * 1024 * 1024 ? 'يجب ألا يتجاوز حجم الإيصال ١٠ ميغابايت.' : '';
  if (problem) {
    toast(problem, true);
    return null;
  }
  return fileToDataUrl(receipt);
}

/** A booking's status; a bank transfer whose receipt waits for the owner says so instead of «awaiting payment». */
function bookingPill(booking) {
  return receiptUnderReview(booking) ? `<span class="status status-review">${h('الإيصال قيد المراجعة')}</span>` : pill(booking.status);
}

async function api(url, { method = 'GET', body, binary = false } = {}) {
  if (location.protocol === 'file:') {
    throw new Error('لا يمكن تسجيل الدخول من فتح الملف مباشرة. شغّل التطبيق عبر npm start ثم افتح http://localhost:4173.');
  }
  const headers = {};
  if (state.user?.is_guest) headers['X-Ons-Guest'] = '1';
  const options = { method, headers, credentials: 'same-origin' };
  if (body !== undefined) {
    if (binary) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    } else {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
  }
  if (!['GET', 'HEAD'].includes(method)) {
    state.csrf ||= readCookie('riwaq_csrf');
    if (state.csrf) headers['X-CSRF-Token'] = state.csrf;
  }
  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    console.error('تعذر الاتصال بخادم أنس.', error);
    throw new Error('تعذر الاتصال بخادم أنس. تحقق من اتصال الإنترنت أو افتح الموقع من https://ons-booking.com ثم أعد المحاولة.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && state.user && !url.startsWith('/api/auth/login') && !url.startsWith('/api/auth/register')) {
      state.user = null;
      state.data = null;
      state.csrf = '';
      render();
    }
    const error = new Error(result.error || 'تعذر إكمال الطلب. أعد المحاولة.');
    if (result.code === 'date_range_has_bookings' && Array.isArray(result.conflictDates)
      && result.conflictDates.every((date) => typeof date === 'string')) {
      error.code = result.code;
      error.conflictDates = result.conflictDates;
    }
    throw error;
  }
  return result;
}

function readCookie(name) {
  const entry = document.cookie.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  if (!entry) return '';
  try {
    return decodeURIComponent(entry.slice(name.length + 1));
  } catch {
    return '';
  }
}

function customerPreferenceKey() {
  return `riwaq.customer.${state.user?.id || 'guest'}.`;
}

function appLanguage() {
  return window.onsI18n?.getLanguage() || localStorage.getItem('ons.language') || 'ar';
}

function customerPreferences() {
  const firstActiveMarket = state.data.markets.find((market) => market.active);
  const key = customerPreferenceKey();
  return {
    notifications: localStorage.getItem(`${key}notifications`) !== 'false',
    language: appLanguage(),
    marketCode: localStorage.getItem(`${key}market`) || firstActiveMarket?.code || 'OM',
  };
}

function saveCustomerPreference(name, value) {
  if (name === 'language') {
    window.onsI18n.setLanguage(value);
    return;
  }
  localStorage.setItem(`${customerPreferenceKey()}${name}`, String(value));
}

function comparisonStorageKey(userId) {
  return `riwaq.compare.${userId}`;
}

function saveComparisons() {
  if (state.comparisonUserId) {
    sessionStorage.setItem(comparisonStorageKey(state.comparisonUserId), state.compareVenueIds.join('|'));
  }
}

async function loadData({ keepPage = true, data } = {}) {
  state.data = data || await api('/api/bootstrap');
  // The administration's English facility names, so ticked facilities show in English everywhere.
  window.onsI18n?.addTranslations?.((state.data.facilities || []).filter((item) => item.name_en).map((item) => [item.name, item.name_en]));
  window.onsI18n?.addTranslations?.((state.data.reviewCriteria || []).filter((item) => item.label_en).map((item) => [item.label, item.label_en]));
  if (!state.user.is_guest && state.data.user?.roles) state.user.roles = state.data.user.roles;
  if (state.user.is_guest) {
    const storedFavorites = localStorage.getItem(`${customerPreferenceKey()}favorites`) || '';
    state.data.favorites = storedFavorites.split('|').filter((id) =>
      state.data.venues.some((venue) => venue.id === id && venue.status === 'active'));
  }
  if (state.user.role !== 'customer' || !customerActiveVenueBookings().some((booking) => booking.id === state.serviceVenueBookingId)) {
    state.serviceVenueBookingId = '';
  }
  if (Array.isArray(state.data.providerCategoryTypes)) {
    PROVIDER_CATEGORIES = state.data.providerCategoryTypes
      .filter((category) => category.active)
      .map((category) => [category.key, category.name]);
  }
  const comparisonUserId = state.user.is_guest ? 'guest' : state.user.id;
  if (state.comparisonUserId !== comparisonUserId) {
    state.compareVenueIds = state.user.role === 'customer'
      ? (sessionStorage.getItem(comparisonStorageKey(comparisonUserId)) || '').split('|').filter(Boolean).slice(0, 3)
      : [];
    state.comparisonUserId = comparisonUserId;
  }
  state.compareVenueIds = state.compareVenueIds.filter((id) => state.data.venues.some((venue) => venue.id === id && venue.status === 'active'));
  saveComparisons();
  if (!keepPage || !(roles[state.user.role].links.some(([id]) => id === state.page)
    || (state.user.role === 'customer' && state.page === 'customer-event' && state.customerEvent?.userId === state.user.id))) {
    state.page = roles[state.user.role].home;
  }
  if (!keepPage) {
    state.ownerReportFilters = { venueId: '', start: '', end: '' };
    state.ownerReportPage = 1;
    state.ownerReport = null;
    state.ownerBookingPage = 1;
    state.ownerBookings = null;
  }
  if (state.user.role === 'owner' && ['owner-home', 'owner-payments'].includes(state.page)) await loadOwnerReport();
  if (state.user.role === 'owner' && state.page === 'owner-calendar') await loadOwnerCalendar();
  if (state.user.role === 'owner' && state.page === 'owner-bookings') await loadOwnerBookings();
  render();
  syncBrowserPush();
  void openPendingApplication();
}

/** A redraw would throw away anything the visitor is typing or choosing. */
function pageIsBusy() {
  if (requestInFlight || document.hidden || document.getElementById('app-dialog').open
    || document.getElementById('sidebar').classList.contains('mobile-open')
    || document.activeElement?.matches('input, select, textarea, [contenteditable]')) return true;
  return [...document.querySelectorAll('#page-content input, #page-content select, #page-content textarea')].some((control) => {
    if (control.type === 'file') return control.files.length > 0;
    if (['checkbox', 'radio'].includes(control.type)) return control.checked !== control.defaultChecked;
    if (control.tagName === 'SELECT') {
      const initial = Math.max(0, [...control.options].findIndex((option) => option.defaultSelected));
      return control.selectedIndex > 0 && control.selectedIndex !== initial;
    }
    return control.value !== control.defaultValue;
  });
}

let checkingForChanges = false;

/** Shows payments, decisions and new requests without reloading the page. */
async function refreshIfChanged() {
  if (checkingForChanges || !state.user || state.user.is_guest || !state.data || pageIsBusy()) return;
  checkingForChanges = true;
  const before = state.data;
  try {
    const response = await fetch('/api/changes', { credentials: 'same-origin' });
    if (!response.ok) return;
    const { version } = await response.json();
    if (version === before.version || state.data !== before || pageIsBusy()) return;
    const data = await api('/api/bootstrap');
    if (state.data !== before || pageIsBusy()) return;
    const scroll = window.scrollY;
    const eventId = state.page === 'customer-event' ? state.customerEvent?.id : '';
    await loadData({ data });
    if (eventId) await loadCustomerEvent(eventId);
    window.scrollTo(0, scroll);
  } catch (error) {
    // The next check tries again; a lost connection must not interrupt the visitor.
    console.warn('تعذر التحديث التلقائي.', error);
  } finally {
    checkingForChanges = false;
  }
}

function toast(message, error = false) {
  if (!error && state.user?.role === 'customer'
    && localStorage.getItem(`${customerPreferenceKey()}notifications`) === 'false') return;
  const dialog = document.getElementById('app-dialog');
  const region = document.getElementById(dialog.open ? 'dialog-toast-region' : 'toast-region');
  const item = document.createElement('div');
  item.className = `toast${error ? ' error' : ''}`;
  item.setAttribute('role', error ? 'alert' : 'status');
  item.textContent = message;
  region.append(item);
  window.setTimeout(() => item.remove(), 4500);
}

function arabicValidationMessage(control) {
  const validity = control.validity;
  if (validity.valueMissing) return 'يرجى تعبئة هذا الحقل.';
  if (validity.typeMismatch) return control.type === 'email' ? 'أدخل عنوان بريد إلكتروني صالحًا.' : 'أدخل قيمة صالحة.';
  if (validity.patternMismatch) return 'أدخل قيمة بالتنسيق المطلوب.';
  if (validity.rangeOverflow) {
    const maximum = ['number', 'range'].includes(control.type) ? number(control.max) : control.max;
    return `يجب أن تكون القيمة أقل من أو تساوي ${maximum}.`;
  }
  if (validity.rangeUnderflow) {
    const minimum = ['number', 'range'].includes(control.type) ? number(control.min) : control.min;
    return `يجب أن تكون القيمة أكبر من أو تساوي ${minimum}.`;
  }
  if (validity.tooLong) return `يجب ألا يتجاوز النص ${control.maxLength} حرفًا.`;
  if (validity.tooShort) return `يجب ألا يقل النص عن ${control.minLength} أحرف.`;
  if (validity.stepMismatch) return 'أدخل قيمة ضمن الخطوات المسموح بها.';
  if (validity.badInput) return 'أدخل قيمة صالحة.';
  return '';
}

document.addEventListener('invalid', (event) => {
  const control = event.target;
  if (appLanguage() === 'ar' && control instanceof HTMLElement && 'validity' in control) {
    control.setCustomValidity(arabicValidationMessage(control));
  }
}, true);

function clearValidationMessage(event) {
  const control = event.target;
  if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement) {
    control.setCustomValidity('');
  }
  syncDateHint(control);
}

document.addEventListener('input', clearValidationMessage, true);
document.addEventListener('change', clearValidationMessage, true);

// Chrome in Arabic draws the empty date field's "يوم/شهر/سنة" backwards, so empty date fields hide it and show our own hint.
const dateHintSupported = typeof CSS !== 'undefined' && CSS.supports?.('selector(::-webkit-datetime-edit)');
function dateHintImage(input) {
  const style = getComputedStyle(input);
  const text = window.onsI18n?.getLanguage() === 'en' ? 'Choose a date' : 'اختر التاريخ';
  const rtl = style.direction === 'rtl';
  const size = parseFloat(style.fontSize) || 12;
  const escaped = text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="${Math.ceil(size * 1.6)}"><text x="${rtl ? 240 : 0}" y="50%" dominant-baseline="central" direction="${rtl ? 'rtl' : 'ltr'}" font-family="Tahoma, 'Segoe UI', sans-serif" font-size="${size}" fill="#8a8f88">${escaped}</text></svg>`;
  return { image: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, position: `${rtl ? 'right' : 'left'} ${style.paddingInlineStart || '8px'} center` };
}
function syncDateHint(input) {
  if (!dateHintSupported || !(input instanceof HTMLInputElement) || input.type !== 'date') return;
  const empty = !input.value;
  input.classList.toggle('date-empty', empty);
  if (empty) {
    const { image, position } = dateHintImage(input);
    input.style.backgroundImage = image;
    input.style.backgroundRepeat = 'no-repeat';
    input.style.backgroundPosition = position;
  } else {
    input.style.backgroundImage = '';
  }
}
function syncDateHints() {
  document.querySelectorAll('input[type="date"]').forEach(syncDateHint);
}
if (dateHintSupported) {
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; syncDateHints(); });
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['lang', 'dir'] });
}

async function switchWorkspace(role) {
  const result = await api('/api/auth/role', { method: 'POST', body: { role } });
  state.user = result.user;
  state.csrf = result.csrf;
  state.ownerApplication = null;
  state.ownerRoleAvailable = result.user.roles?.includes('owner') || false;
  state.providerApplication = null;
  state.providerRoleAvailable = result.user.roles?.includes('provider') || false;
  await loadData({ keepPage: false });
  toast(`انتقلت إلى ${WORKSPACES[state.user.role]}.`);
}

function renderHeader() {
  const role = roles[state.user.role];
  const languageSelect = document.getElementById('app-language');
  if (languageSelect) languageSelect.value = appLanguage();
  document.getElementById('sidebar-user-name').textContent = state.user.name;
  document.getElementById('topbar-user-name').textContent = state.user.name;
  document.getElementById('user-role-label').textContent = state.user.is_guest ? 'تصفح كضيف' : role.label;
  document.getElementById('sidebar-avatar').textContent = state.user.name.slice(0, 1);
  document.getElementById('topbar-avatar').textContent = state.user.name.slice(0, 1);
  document.getElementById('today-label').textContent = new Intl.DateTimeFormat(window.onsI18n.getLocale(), {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());
  document.getElementById('breadcrumb-current').textContent =
    role.links.find(([id]) => id === state.page)?.[1] || ({ 'customer-event': 'تفاصيل المناسبة', help: 'مركز المساعدة', contact: 'اتصل بنا', about: 'من نحن' }[state.page] || 'نظرة عامة');

  const market = state.data.markets.find((item) => item.active) || state.data.markets[0];
  document.querySelector('.market-card > strong').textContent = market?.name || 'لا يوجد سوق مفعّل';
  document.querySelector('.market-card > span:not(.market-top span)').innerHTML =
    `${h(market?.symbol || '')} <span dir="ltr">${h(market?.currency_code || '')}</span>`;
  const manageMarkets = document.getElementById('market-manage');
  manageMarkets.hidden = state.user.role !== 'admin';
  document.getElementById('workspace-caption').textContent =
    state.user.role === 'admin' ? 'مساحة الإدارة' : state.user.role === 'owner' ? 'مساحة القاعة' : state.user.role === 'provider' ? 'مساحة مقدم الخدمات' : 'مساحة العميل';
  const workspaceAccount = document.getElementById('workspace-identity');
  const workspaces = state.user.is_guest ? [] : Object.keys(WORKSPACES).filter((key) => state.user.roles?.includes(key));
  workspaceAccount.hidden = workspaces.length < 2;
  workspaceAccount.innerHTML = workspaces.length > 1
    ? `<label class="workspace-menu"><span>التبديل بين المساحات</span><select id="workspace-select">${workspaces.map((key) =>
      `<option value="${key}" ${state.user.role === key ? 'selected' : ''}>${WORKSPACES[key]}</option>`).join('')}</select></label>`
    : '';

  const unread = state.data.notifications.filter((item) => !item.read).length;
  const notificationButton = document.getElementById('notification-button');
  notificationButton.hidden = false;
  notificationButton.setAttribute('aria-label', unread ? `الإشعارات، ${unread} غير مقروءة` : 'الإشعارات');
  notificationButton.innerHTML = `<span>${icon('bell')}</span>${unread ? '<i></i>' : ''}`;
  document.getElementById('change-password-button').hidden = false;
  document.getElementById('change-password-button').innerHTML = icon('key');
  document.querySelector('.market-icon').innerHTML = icon('globe');
  const logoutButton = document.querySelector('button[data-action="logout"]');
  logoutButton.innerHTML = icon('logout');
  logoutButton.setAttribute('aria-label', state.user.is_guest ? 'تسجيل الدخول أو إنشاء حساب' : 'تسجيل الخروج');
  logoutButton.title = state.user.is_guest ? 'تسجيل الدخول أو إنشاء حساب' : 'تسجيل الخروج';
  document.getElementById('mobile-menu').innerHTML = icon('menu');
  document.getElementById('mobile-menu-close').innerHTML = icon('close');
}

function renderNavigation() {
  const links = roles[state.user.role].links;
  const openBookings = state.user.role === 'owner'
    ? state.data.counts.owner_open_bookings
    : state.data.bookings.filter((booking) => ['pending', 'awaiting_payment'].includes(booking.status)).length;
  document.getElementById('navigation').innerHTML = links.map(([id, title, iconName]) => {
    const count = id === 'messages' ? state.data.chat?.unread || 0 : ['bookings', 'owner-bookings'].includes(id) ? openBookings : 0;
    return `<button class="nav-link${state.page === id ? ' active' : ''}" data-page="${id}" ${state.page === id ? 'aria-current="page"' : ''}>
      <span class="nav-icon">${icon(iconName)}</span><span>${title}</span>${count ? `<span class="nav-count">${count}</span>` : ''}
    </button>`;
  }).join('');
  window.requestAnimationFrame(() => {
    document.querySelector('#navigation .nav-link.active')?.scrollIntoView({ block: 'nearest' });
  });
}

const CUSTOMER_BAR = [['discover', 'البحث', 'search'], ['offers', 'العروض', 'tag'], ['services', 'الخدمات', 'star'], ['my-bookings', 'حجوزاتي', 'bookings']];

/** Venue and service bookings are two tabs of one «حجوزاتي» page for customers. */
function customerBookingTabs() {
  if (state.user?.role !== 'customer') return '';
  const tab = (page, label) => `<button class="booking-tab${state.page === page ? ' active' : ''}" data-page="${page}" ${state.page === page ? 'aria-current="page"' : ''}>${label}</button>`;
  return `<nav class="booking-tabs" aria-label="نوع الحجوزات">${tab('my-bookings', 'القاعات')}${tab('service-bookings', 'الخدمات')}</nav>`;
}

function renderBottomNavigation() {
  const nav = document.getElementById('customer-bottom-nav');
  const isCustomer = state.user?.role === 'customer' && state.data;
  nav.hidden = !isCustomer;
  if (!isCustomer) return;
  // Wide screens show every page. On phones four main pages stay, with short names, and «المزيد» opens the side menu.
  const phoneCurrent = state.page === 'service-bookings' ? 'my-bookings' : state.page;
  const main = CUSTOMER_BAR.some(([id]) => id === phoneCurrent);
  nav.innerHTML = roles.customer.links.map(([id, title, iconName]) => {
    const phone = CUSTOMER_BAR.find(([barId]) => barId === id);
    const classes = ['customer-bottom-link', state.page === id ? 'active' : '', phone ? '' : 'customer-bottom-extra',
      phone && phoneCurrent === id && state.page !== id ? 'phone-active' : ''].filter(Boolean).join(' ');
    const label = phone && phone[1] !== title
      ? `<span class="label-wide">${title}</span><span class="label-phone">${phone[1]}</span>` : `<span>${title}</span>`;
    return `<button class="${classes}" data-page="${id}" ${state.page === id ? 'aria-current="page"' : ''}><span class="customer-bottom-icon">${icon(iconName)}</span>${label}</button>`;
  }).join('') + `<button class="customer-bottom-link customer-bottom-more${main ? '' : ' active'}" type="button" id="bottom-more" aria-label="المزيد من الصفحات"><span class="customer-bottom-icon">${icon('menu')}</span><span>المزيد</span></button>`;
  window.requestAnimationFrame(() => {
    nav.querySelector('.customer-bottom-link.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  });
}

function render() {
  const shell = document.querySelector('.app-shell');
  shell.classList.toggle('customer-mode', state.user?.role === 'customer');
  if (state.maintenanceMode) {
    shell.classList.add('auth-locked');
    renderBottomNavigation();
    document.getElementById('navigation').innerHTML = '';
    document.getElementById('page-content').innerHTML = '<section class="auth-screen"><div class="auth-card"><h1>الموقع في وضع الصيانة</h1><p>يرجى المحاولة لاحقًا.</p></div></section>';
    return;
  }
  if (!state.user || !state.data) {
    shell.classList.add('auth-locked');
    renderBottomNavigation();
    renderAuth();
    return;
  }
  shell.classList.remove('auth-locked');
  renderHeader();
  renderNavigation();
  renderBottomNavigation();
  const page = allPages[state.page];
  document.getElementById('page-content').innerHTML = page ? page() : renderUnavailable();
  document.querySelectorAll('.search-icon').forEach((element) => { element.innerHTML = icon('search'); });
  document.querySelectorAll('.priority-icon').forEach((element) => { element.innerHTML = icon('clock'); });
  document.getElementById('sidebar').classList.remove('mobile-open');
}

function renderUnavailable() {
  return '<section class="panel empty-state"><span>⌕</span><strong>لم نعثر على هذه الصفحة</strong><p>اختر صفحة من القائمة.</p></section>';
}

function serviceOptionDetails(service) {
  const details = [];
  if (service.category === 'photography') {
    const [startHour, startMinute] = service.start.split(':').map(Number);
    const [endHour, endMinute] = service.end.split(':').map(Number);
    const minutes = (endHour - startHour) * 60 + endMinute - startMinute;
    if (minutes > 0) details.push(`المدة: ${number(minutes)} دقيقة`);
  }
  if (service.category === 'wedding_cars') {
    details.push(`نوع السيارة: ${service.vehicle_type || 'غير محدد'}`);
    details.push(`باقة الزينة: ${service.decoration_package || 'غير محددة'}`);
  }
  return details.join(' · ');
}

const OMAN_BANKS = [
  'بنك مسقط',
  'البنك الوطني العُماني',
  'بنك صحار',
  'بنك ظفار',
  'بنك العز الإسلامي',
  'بنك عُمان العربي',
  'بنك عُمان الإسلامي',
  'بنك نزوى',
  'الأهلي بنك',
  'بنك المشرق',
  'بنك ستاندرد تشارترد',
  'بنك HSBC عُمان',
  'بنك ملي إيران',
  'بنك صادرات إيران',
  'بنك ستيت بنك أوف إنديا',
  'بنك بيروت',
  'بنك أبوظبي الأول',
  'بنك الخليج الدولي',
  'بنك قطر الوطني',
  'بنك الإسكان العُماني',
  'بنك عُمان للاستثمار',
  'ميثاق للصيرفة الإسلامية',
  'مزّن للتمويل الإسلامي',
  'ظفار الإسلامي',
  'صحار الإسلامي',
  'الأهلي الإسلامي',
];

function setupOwnerLocationFields(prefix) {
  if (typeof document.getElementById !== 'function') return;
  const countrySelect = document.getElementById(`${prefix}-country`);
  const governorateSelect = document.getElementById(`${prefix}-governorate`);
  const citySelect = document.getElementById(`${prefix}-city`);
  if (!countrySelect || !governorateSelect || !citySelect) return;

  const syncGovernorates = () => {
    const selectedOption = countrySelect.selectedOptions?.[0] || countrySelect.options?.[countrySelect.selectedIndex];
    const marketCode = selectedOption?.dataset?.marketCode
      || (selectedOption?.getAttribute?.('data-market-code'))
      || 'OM';
    governorateSelect.innerHTML = governorateOptions(marketCode);
    updateWilayaSelect(citySelect, marketCode, '');
  };

  countrySelect.addEventListener?.('change', syncGovernorates);
  governorateSelect.addEventListener?.('change', () => {
    const selectedOption = countrySelect.selectedOptions?.[0] || countrySelect.options?.[countrySelect.selectedIndex];
    const marketCode = selectedOption?.dataset?.marketCode
      || (selectedOption?.getAttribute?.('data-market-code'))
      || 'OM';
    updateWilayaSelect(citySelect, marketCode, governorateSelect.value);
  });
  syncGovernorates();
}

function setupCommercialRecordField(prefix) {
  const select = document.getElementById(`${prefix}-has-commercial-record`);
  select?.addEventListener?.('change', () => {
    const field = document.querySelector(`#${prefix}-provider-registration-fields [name="commercial_record_number"]`);
    if (!field) return;
    field.required = select.value === 'yes';
    field.closest('.form-field')?.classList.toggle('is-required', field.required);
  });
}

function providerRegistrationFields(prefix = '') {
  const id = (name) => prefix ? `${prefix}-${name}` : name;
  const categories = PROVIDER_CATEGORIES.map(([key, label]) =>
    `<option value="${h(key)}">${h(label)}</option>`
  ).join('');
  return `<section class="provider-registration-fields form-grid full" id="${id('provider-registration-fields')}" data-provider-fields hidden>
      <h3 class="form-field full">بيانات مقدم الخدمة</h3>
      <label class="form-field"><span>نوع الخدمة <b>*</b></span><select name="provider_service_type" required><option value="">اختر نوع الخدمة</option>${categories}</select></label>
      ${renderFormField('اسم مقدم الخدمة الثلاثي', 'provider_full_name', '', { required: true })}
      <label class="form-field"><span>رقم الهاتف <b>*</b></span>${phoneInputMarkup('provider_phone', { required: true })}</label>
      <h3 class="form-field full">معلومات البنك</h3>
      <label class="form-field"><span>اختر البنك <b>*</b></span><select name="provider_bank_name" required><option value="">اختر البنك</option>${OMAN_BANKS.map((bank) => `<option value="${h(bank)}">${h(bank)}</option>`).join('')}</select></label>
      ${renderFormField('رقم الحساب البنكي', 'provider_bank_account_number', '', { required: true })}
      ${renderFormField('الاسم المستعار', 'provider_bank_alias', '', { required: true })}
      ${renderFormField('رقم IBAN (اختياري)', 'provider_bank_iban', '', { required: false })}
      ${renderFormField('اسم صاحب الحساب بالإنجليزية', 'provider_account_holder_english', '', { required: true })}
      <label class="form-field full"><span>تمتلك سجلًا تجاريًا؟ <b>*</b></span><select name="has_commercial_record" id="${id('has-commercial-record')}" required><option value="">اختر الإجابة</option><option value="yes">نعم</option><option value="no">لا</option></select></label>
      ${renderFormField('رقم السجل التجاري', 'commercial_record_number', '', { required: false, type: 'text' })}
    </section>`;
}

// ---------- venue policy items ----------
// The admin writes these items (children, pets, cancellation, ...); the owner answers each with yes or no,
// and gives a number of days for "yes" when the item asks for it. The cancellation item is not kept with
// the other answers: it becomes the venue's refund policy (yes = refund until N days before, no = non-refundable).
function venuePolicyItems() {
  return (state.data?.venuePolicyItems || state.venuePolicyItems || []).filter((item) => item.active !== false);
}

function policyItemLabel(item) {
  return appLanguage() === 'en' && item.label_en ? item.label_en : item.label_ar;
}

function venuePolicyAnswer(item, venue) {
  if (item.system_key === 'cancellation') {
    return venue.cancellation_policy === 'deadline' ? { allowed: true, days: venue.cancellation_days } : { allowed: false, days: null };
  }
  return venue.policy_answers?.[item.id] || null;
}

function policyAnswerFieldsMarkup(venue = null) {
  return venuePolicyItems().map((item) => {
    const answer = venue ? venuePolicyAnswer(item, venue) : null;
    const value = answer ? (answer.allowed ? 'yes' : 'no') : '';
    const choice = `<label class="form-field"><span>${h(policyItemLabel(item))} <b>*</b></span><select name="policy__${h(item.id)}" data-policy-choice="${h(item.id)}" required><option value="">اختر</option><option value="yes" ${value === 'yes' ? 'selected' : ''}>نعم</option><option value="no" ${value === 'no' ? 'selected' : ''}>لا</option></select></label>`;
    const days = item.kind === 'yes_no_days'
      ? `<label class="form-field" data-policy-days-for="${h(item.id)}" ${value === 'yes' ? '' : 'hidden'}><span>المدة بالأيام قبل الموعد <b>*</b></span><input name="policy_days__${h(item.id)}" type="number" min="1" max="365" step="1" value="${h(answer?.days ?? '')}" /></label>`
      : '';
    return choice + days;
  }).join('');
}

function policyAnswersSection(venue = null) {
  return `<h3 class="form-field full">سياسات القاعة</h3><div class="form-field full policy-answer-grid" data-policy-fields>${policyAnswerFieldsMarkup(venue)}</div>`;
}

/** Moves the policy__ and policy_days__ form values out of fields into {itemId: {allowed, days}}. */
function takePolicyAnswers(fields) {
  const answers = {};
  for (const key of Object.keys(fields)) {
    if (!key.startsWith('policy__')) continue;
    const id = key.slice('policy__'.length);
    const value = fields[key];
    if (value === 'yes' || value === 'no') {
      answers[id] = { allowed: value === 'yes' };
      const item = venuePolicyItems().find((entry) => entry.id === id);
      if (value === 'yes' && item?.kind === 'yes_no_days') {
        const days = Number(fields[`policy_days__${id}`]);
        if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error(`حدد عدد الأيام لبند «${policyItemLabel(item)}» بين 1 و365.`);
        answers[id].days = days;
      }
    }
  }
  for (const key of Object.keys(fields)) if (key.startsWith('policy__') || key.startsWith('policy_days__')) delete fields[key];
  return answers;
}

/** Answered items other than cancellation, which the venue page already explains. */
function venuePolicyAnswersMarkup(venue) {
  return venuePolicyItems().filter((item) => item.system_key !== 'cancellation').map((item) => {
    const answer = venuePolicyAnswer(item, venue);
    if (!answer) return '';
    const text = !answer.allowed ? 'غير مسموح' : item.kind === 'yes_no_days' && answer.days ? `مسموح حتى ${number(answer.days)} أيام قبل الموعد` : 'مسموح';
    return `<div class="venue-policy-item"><strong>${h(policyItemLabel(item))}</strong><p>${h(text)}</p></div>`;
  }).join('');
}

globalThis.document?.addEventListener?.('change', (event) => {
  const select = event.target?.closest?.('[data-policy-choice]');
  if (!select) return;
  const days = select.form?.querySelector(`[data-policy-days-for="${CSS.escape(select.dataset.policyChoice)}"]`);
  if (days) days.hidden = select.value !== 'yes';
});

function ownerRegistrationFields(prefix = '') {
  const id = (name) => prefix ? `${prefix}-${name}` : name;
  const markets = (state.data?.markets || []).filter((market) => market.active);
  const defaultMarket = markets.find((market) => market.code === 'OM') || markets[0];
  const availableMarkets = markets.length
    ? markets
    : [{ code: 'OM', name: 'سلطنة عُمان', active: true }];
  const defaultMarketCode = defaultMarket?.code || availableMarkets[0].code;
  const countryOptions = availableMarkets.map((market) =>
    `<option value="${h(market.name)}" data-market-code="${h(market.code)}">${h(market.name)}</option>`
  ).join('');
  const governorateMarkup = governorateOptions(defaultMarketCode);
  const initialGovernorate = Object.keys(defaultMarket?.governorates || {})[0] || '';
  const cityMarkup = wilayaOptions(defaultMarketCode, initialGovernorate);
  return `<section class="owner-registration-fields form-grid full" id="${id('owner-registration-fields')}" data-owner-fields hidden>
      <h3 class="form-field full">بيانات المالك والعقار</h3>
      <label class="form-field"><span>نوع المالك <b>*</b></span><select name="owner_type" required><option value="">اختر النوع</option><option value="company">شركة</option><option value="individual">فرد</option></select></label>
      ${renderFormField('اسم المالك الثلاثي', 'owner_full_name', '', { required: true })}
      <label class="form-field"><span>رقم الهاتف <b>*</b></span>${phoneInputMarkup('owner_phone', { required: true })}</label>
      <h3 class="form-field full">معلومات البنك</h3>
      <label class="form-field"><span>اختر البنك <b>*</b></span><select name="bank_name" required><option value="">اختر البنك</option>${OMAN_BANKS.map((bank) => `<option value="${h(bank)}">${h(bank)}</option>`).join('')}</select></label>
      ${renderFormField('رقم الحساب البنكي', 'bank_account_number', '', { required: true })}
      ${renderFormField('الاسم المستعار', 'bank_alias', '', { required: true })}
      ${renderFormField('رقم IBAN (اختياري)', 'bank_iban', '', { required: false })}
      ${renderFormField('اسم صاحب الحساب بالإنجليزية', 'account_holder_english', '', { required: true })}
      <h3 class="form-field full">معلومات العقار</h3>
      ${renderFormField('اسم القاعة بالعربية', 'venue_name_ar', '', { required: true })}
      ${renderFormField('اسم القاعة بالإنجليزية', 'venue_name_en', '', { required: true })}
      <label class="form-field full"><span>وصف القاعة بالعربية (اختياري)</span><textarea name="venue_description_ar" maxlength="2000"></textarea></label>
      <label class="form-field full"><span>وصف القاعة بالإنجليزية (اختياري)</span><textarea name="venue_description_en" maxlength="2000"></textarea></label>
      ${renderFormField('البريد الإلكتروني', 'property_email', '', { type: 'email', required: true })}
      ${renderFormField('رقم الترخيص', 'license_number', '', { required: true })}
      ${renderFormField('رقم هاتف التواصل 1', 'contact_phone_1', '', { type: 'tel', required: true })}
      ${renderFormField('رقم هاتف التواصل 2 (اختياري)', 'contact_phone_2', '', { type: 'tel', required: false })}
      <label class="form-field"><span>نوع العقار <b>*</b></span><select name="property_type" required><option value="">اختر النوع</option><option value="قاعة مناسبات">قاعة مناسبات</option><option value="قصر أفراح">قصر أفراح</option><option value="حديقة مناسبات">حديقة مناسبات</option><option value="استراحة">استراحة</option></select></label>
      <h3 class="form-field full">الموقع</h3>
      <label class="form-field"><span>الدولة <b>*</b></span><select name="country" id="${id('country')}" required>${countryOptions}</select></label>
      <label class="form-field"><span>المحافظة <b>*</b></span><select name="governorate" id="${id('governorate')}" required>${governorateMarkup}</select></label>
      <label class="form-field"><span>المدينة / الولاية <b>*</b></span><select name="city" id="${id('city')}" required>${cityMarkup}</select></label>
      ${renderFormField('القرية', 'village', '', { required: true })}
      ${venueLocationPickerMarkup(null, prefix || 'venue', true)}
      <h3 class="form-field full">مرافق القاعة</h3>
      ${renderFormField('مساحة القاعة بالمتر المربع', 'venue_area', '', { type: 'number', min: 1, required: true })}
      ${renderFormField('عدد الغرف', 'rooms', '', { type: 'number', min: 0, required: true })}
      ${renderFormField('عدد دورات المياه', 'bathrooms', '', { type: 'number', min: 1, required: true })}
      ${renderFormField('مرافق أخرى', 'amenities', '', { required: true })}
      ${policyAnswersSection()}
      <label class="form-field full"><span>صور القاعة (حتى 8 صور)</span><input name="venue_images" type="file" accept="image/jpeg,image/png,image/webp" multiple /><small class="help-text">أرفق صورًا واضحة للقاعة لمساعدة الإدارة في مراجعة طلبك. JPEG أو PNG أو WebP، حتى 2 ميغابايت للصورة.</small></label>
    </section>`;
}

function renderAuth() {
  document.getElementById('navigation').innerHTML = '';
  document.getElementById('breadcrumb-current').textContent = 'تسجيل الدخول';
  const byPhone = state.phoneLoginEnabled && state.authMode === 'register';
  const rememberedEmail = state.authMode === 'login'
    ? state.authEmail || (state.user?.role === 'admin' ? state.user.email : '')
    : '';
  document.getElementById('page-content').innerHTML = `
    <section class="auth-screen"><div class="auth-card">
      <label class="language-switch-wrap auth-language"><span class="visually-hidden">اللغة</span><select class="language-switch" id="app-language-auth" aria-label="اللغة"><option value="ar">العربية</option><option value="en">English</option></select></label>
      <div class="auth-brand"><img class="brand-mark" src="/ons-logo.jpg" alt="" /><div><strong>مرحبًا بك في ${h(state.platformName)}</strong><small>لكل مناسبة، مكان يليق بها</small></div></div>
      <p class="auth-description">${state.authMode === 'login' ? 'سجّل الدخول لمتابعة حجوزاتك وإدارة قاعاتك.' : 'أنشئ حسابًا جديدًا وابدأ رحلتك مع أنس.'}</p>
      <form id="auth-form" class="auth-form">
        ${state.authMode === 'register' ? `<label class="form-field"><span>الاسم الكامل <b>*</b></span><input name="name" autocomplete="name" minlength="2" maxlength="80" required placeholder="الاسم الكامل" /></label>` : ''}
        ${state.authMode === 'login'
    ? `<label class="form-field"><span>${state.phoneLoginEnabled ? 'رقم الهاتف أو البريد الإلكتروني' : 'البريد الإلكتروني'} <b>*</b></span><input name="email" type="${state.phoneLoginEnabled ? 'text' : 'email'}" dir="ltr" autocomplete="username" maxlength="254" required placeholder="${state.phoneLoginEnabled ? '9XXXXXXX أو name@example.com' : 'البريد المسجل'}" value="${h(rememberedEmail)}" /></label>`
    : byPhone
      ? `<label class="form-field"><span>رقم الهاتف <b>*</b></span>${phoneInputMarkup('phone', { required: true })}</label><p class="help-text">يصلك رمز التحقق على واتساب هذا الرقم.</p><label class="form-field"><span>البريد الإلكتروني <b>*</b></span><input name="email" type="email" dir="ltr" autocomplete="email" maxlength="254" required placeholder="name@example.com" /></label>`
      : `<label class="form-field"><span>البريد الإلكتروني <b>*</b></span><input name="email" type="email" dir="ltr" autocomplete="email" maxlength="254" required placeholder="name@example.com" /></label><label class="form-field"><span>${state.phoneRequired ? 'رقم الهاتف <b>*</b>' : 'رقم الهاتف (اختياري)'}</span>${phoneInputMarkup('phone', { required: state.phoneRequired })}</label>`}
        <label class="form-field"><span>كلمة المرور <b>*</b></span><input name="password" type="password" autocomplete="${state.authMode === 'login' ? 'current-password' : 'new-password'}" ${state.authMode === 'register' ? `minlength="${state.passwordMinLength}"` : ''} maxlength="200" required placeholder="كلمة المرور" /></label>${state.authMode === 'register' ? passwordRulesNote() : ''}
        ${state.authMode === 'register' ? '<p class="help-text">تبدأ بحساب مستخدم عادي، ويمكنك من الإعدادات التقدم لتكون صاحب قاعة أو مقدم خدمة.</p>' : ''}
        <p id="auth-error" class="auth-error" role="alert" hidden></p>
        <button class="button button-primary button-block" type="submit" ${requestInFlight ? 'disabled' : ''}>${state.authMode === 'login' ? 'تسجيل الدخول' : 'إنشاء الحساب'}</button>
      </form>
      ${state.authMode === 'login' ? '<button class="auth-toggle" type="button" data-action="forgot-password">نسيت كلمة المرور؟</button>' : ''}
      <button class="auth-toggle" data-action="toggle-auth">${state.authMode === 'login' ? 'ليس لديك حساب؟ أنشئ حسابًا جديدًا' : 'لديك حساب؟ سجّل الدخول'}</button>
      ${state.authMode === 'login' ? '<button class="auth-toggle guest-login-button" type="button" data-action="demo-login" data-role="customer">الدخول كضيف</button>' : ''}
      <p class="auth-note">${state.phoneLoginEnabled ? 'ادخل برقم هاتفك أو بريدك وكلمة المرور. إذا نسيتها استعدها برمز يصلك على واتساب.' : 'ادخل ببريدك وكلمة المرور، ويمكنك التبديل بين أدوار حسابك من الإعدادات.'}</p>
      <p class="auth-policy-links">${authPolicyLinks()}</p>
    </div><div class="auth-art"><span class="eyebrow">لكل مناسبة، مكان يليق بها</span><h1>حيث تبدأ حكاية الفرح</h1><p>اكتشف قاعات عُمان، احجز بثقة، وكن جزءًا من أجمل الذكريات.</p><span class="auth-art-mark">أنس</span></div></section>`;
  document.getElementById('app-language-auth').value = appLanguage();
  const roleOptions = typeof document.querySelectorAll === 'function'
    ? document.querySelectorAll('.registration-role-option input[name="role"]')
    : [];
  if (roleOptions.length) {
    const syncOwnerFields = () => {
      if (typeof document.querySelector !== 'function') return;
      const selectedRole = document.querySelector('.registration-role-option input[name="role"]:checked')?.value || state.registrationRole;
      state.registrationRole = selectedRole;
      const fields = document.querySelector('#auth-owner-registration-fields');
      if (fields) {
        fields.hidden = selectedRole !== 'owner';
        fields.querySelectorAll('input,select,textarea').forEach((field) => {
          field.disabled = selectedRole !== 'owner';
        });
        if (selectedRole === 'owner') {
          initializeVenueMapPicker({ city: fields.querySelector('[name="city"]')?.value || '' }, 'auth', true);
        }
      }
      const providerFields = document.querySelector('#auth-provider-registration-fields');
      if (providerFields) {
        providerFields.hidden = selectedRole !== 'provider';
        providerFields.querySelectorAll('input,select,textarea').forEach((field) => {
          field.disabled = selectedRole !== 'provider';
        });
      }
      document.querySelectorAll('.registration-role-option').forEach((option) => {
        option.classList.toggle('active', option.querySelector('input')?.checked);
      });
    };
    roleOptions.forEach((option) => option.addEventListener('change', syncOwnerFields));
    syncOwnerFields();
  }
  setupCommercialRecordField('auth');
  setupOwnerLocationFields('auth');
}

function heading(kicker, title, description, actions = '') {
  return `<div class="page-heading"><div><span class="eyebrow">${h(kicker)}</span><h1>${title}</h1><p>${description}</p></div><div class="heading-actions">${actions}</div></div>`;
}

function renderProviderHome() {
  const categories = PROVIDER_CATEGORIES.filter(([id]) => state.data.providerCategories.includes(id));
  if (!Array.isArray(state.data.providerServices)) {
    return `${heading('مقدم خدمات المناسبات', 'خدماتي', 'اختر نوعًا أو أكثر من الخدمات التي تقدمها.') }
      <article class="panel"><div class="panel-header"><div class="panel-heading"><h2>أنواع خدماتك</h2><p>${categories.length ? categories.map(([, label]) => h(label)).join('، ') : 'لم تحدد أنواع خدماتك بعد.'}</p><p>إدارة الخدمات والحجز لم تُفعّل بعد.</p></div><button class="button button-primary" type="button" data-action="edit-provider-categories">تحديد الخدمات</button></div></article>`;
  }
  return `${heading('مقدم خدمات المناسبات', 'خدماتي', 'اختر نوعًا أو أكثر من الخدمات التي تقدمها.') }
    <article class="panel"><div class="panel-header"><div class="panel-heading"><h2>أنواع خدماتك</h2>
    <p>${categories.length ? categories.map(([, label]) => h(label)).join('، ') : 'لم تحدد أنواع خدماتك بعد.'}</p>
    <p>تظهر الخدمات النشطة للعملاء بعد تحديد الإدارة لعمولتك.${paymentText(' الدفع والاسترداد تجريبيان.', '')}</p></div>
    <button class="button button-primary" type="button" data-action="edit-provider-categories">تحديد الخدمات</button></div></article>
    <article class="panel"><div class="panel-header"><div class="panel-heading"><h2>الخدمات والأسعار</h2><p>أضف خيارًا مستقلًا لكل مدة تصوير أو باقة ضيافة أو سيارة وباقة زينة، وحدد سعره ووقته.</p></div>
    <button class="button button-primary" type="button" data-action="edit-provider-service">إضافة خدمة</button></div>
    <div class="activity-list">${(state.data.providerServices || []).map((service) => `<div class="activity-item provider-service-row"><span class="activity-text"><strong>${h(service.name)}</strong><small>${h(PROVIDER_CATEGORIES.find(([id]) => id === service.category)?.[1] || '')} · ${money(service.price, 'OMR')} · ${h(service.start)}–${h(service.end)} · ${service.active ? 'نشطة' : 'متوقفة'}</small>${serviceOptionDetails(service) ? `<small>${h(serviceOptionDetails(service))}</small>` : ''}${serviceReviewNote(service)}</span><button class="button button-soft button-small" data-action="edit-provider-service" data-id="${h(service.id)}">تعديل</button></div>`).join('') || '<p class="help-text">لم تضف خدمة بعد.</p>'}</div></article>
    ${renderProviderProfilePanel()}
    <article class="panel"><div class="panel-header"><div class="panel-heading"><h2>صور أعمالي</h2><p>ارفع صور أعمالك؛ لن تظهر للعملاء حتى يوافق عليها المدير.</p></div><button class="button button-primary" type="button" data-action="upload-provider-portfolio">رفع صورة</button></div>
    <div class="activity-list">${(state.data.providerPortfolio || []).map((item) => `<div class="activity-item provider-portfolio-row"><img src="${h(item.path)}" alt="${h(item.name)}" /><span class="activity-text"><strong>${h(item.name)}</strong><small>${item.status === 'approved' ? 'معتمدة' : item.status === 'rejected' ? `مرفوضة: ${h(item.rejection_reason)}` : 'بانتظار اعتماد الإدارة'}</small></span><button class="button button-danger button-small" type="button" data-action="delete-provider-portfolio" data-id="${h(item.id)}">حذف</button></div>`).join('') || '<p class="help-text">لم ترفع صور أعمال بعد.</p>'}</div></article>
    <article class="panel"><div class="panel-header"><div class="panel-heading"><h2>الأيام المغلقة</h2><p>${(state.data.providerUnavailableDates || []).map((date) => h(date)).join('، ') || 'لا توجد أيام مغلقة.'}</p></div><div class="provider-availability-actions"><button class="button button-soft" data-action="provider-date">إدارة يوم</button><button class="button button-soft" data-action="provider-date-range">حجب أو إتاحة فترة</button></div></div></article>`;
}

/** What customers know about a provider: the profile and ratings from the server, the name from the services. */
function serviceProviderInfo(providerId) {
  const listed = (state.data.serviceProviders || []).find((item) => item.id === providerId);
  const services = (state.data.providerServices || []).filter((service) => service.provider_id === providerId);
  const ratings = services.map((service) => Number(service.rating) || 0).filter(Boolean);
  return {
    id: providerId,
    name: listed?.name || services[0]?.provider_name || '',
    bio: listed?.bio || '',
    governorates: listed?.governorates || [],
    rating: listed ? Number(listed.rating) || 0 : (ratings.length ? Math.max(...ratings) : 0),
    reviews: Number(listed?.reviews) || 0,
    bookings_count: Number(listed?.bookings_count) || 0,
    images: (state.data.providerPortfolio || []).filter((item) => item.provider_id === providerId).map((item) => item.path),
    services,
  };
}

const serviceCoverage = (provider) => (provider.governorates.length ? provider.governorates.join('، ') : 'كل محافظات عُمان');

function renderProviderProfilePanel() {
  const profile = state.data.providerProfile || { bio: '', governorates: [] };
  return `<article class="panel"><div class="panel-header"><div class="panel-heading"><h2>ملفك للعملاء</h2><p>تظهر النبذة والمحافظات التي تخدمها في صفحتك داخل قسم خدمات المناسبات.</p></div><button class="button button-primary" type="button" data-action="edit-provider-profile">تعديل الملف</button></div>
    <p>${profile.bio ? h(profile.bio) : '<span class="help-text">لم تضف نبذة بعد.</span>'}</p>
    <p class="help-text">المحافظات: ${profile.governorates.length ? h(profile.governorates.join('، ')) : 'كل محافظات عُمان'}</p></article>`;
}

function openProviderProfile() {
  const profile = state.data.providerProfile || { bio: '', governorates: [] };
  const governorates = Object.keys(state.data.markets?.find((market) => market.code === 'OM')?.governorates || OMAN_REGISTRATION_LOCATIONS);
  openDialog({
    title: 'ملفك للعملاء',
    eyebrow: 'يظهر في صفحتك ضمن خدمات المناسبات',
    body: `<div class="form-grid"><label class="form-field full"><span>نبذة عنك وعن خبرتك (حتى 600 حرف)</span><textarea name="bio" maxlength="600" rows="4">${h(profile.bio)}</textarea></label>
      <fieldset class="form-field full"><span>المحافظات التي تخدمها</span><div class="feature-pills">${governorates.map((item) => `<label class="feature-pill"><input type="checkbox" name="governorates" value="${h(item)}" ${profile.governorates.includes(item) ? 'checked' : ''} /> ${h(item)}</label>`).join('')}</div>
      <small class="help-text">اترك الكل دون اختيار إذا كنت تخدم كل محافظات عُمان.</small></fieldset></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api('/api/provider/profile', { method: 'PUT', body: { bio: String(form.get('bio') || '').trim(), governorates: form.getAll('governorates').map(String) } });
      closeDialog();
      await refresh({ keepPage: true, message: 'حُفظ ملفك للعملاء.' });
    },
  });
}

function renderServices() {
  if (!Array.isArray(state.data.providerServices)) return heading('المناسبات', 'خدمات المناسبات', 'هذه الميزة لم تُفعّل بعد.');
  const venueBooking = customerActiveVenueBookings().find((booking) => booking.id === state.serviceVenueBookingId);
  const venueContext = venueBooking
    ? `<article class="panel service-venue-context"><div class="panel-header"><div class="panel-heading"><h2>خدمات لمناسبتك</h2><p>${h(venueBooking.venue)} · ${h(venueBooking.date)} · ${h(venueBooking.id)}</p><p>سيُختار حجز القاعة هذا تلقائيًا عند حجز أي خدمة.</p></div><button class="button button-soft button-small" data-action="show-service-directory">عرض كل الخدمات</button></div></article>`
    : '';
  const intro = paymentText('التصوير والضيافة وسيارات الأفراح. الدفع محاكاة فقط.', 'التصوير والضيافة وسيارات الأفراح.');
  if (!state.data.providerServices.length) {
    return `${heading('المناسبات', 'خدمات المناسبات', intro)}
      ${venueContext}<article class="panel empty-state"><strong>لا توجد خدمات متاحة حاليًا</strong><p>لم ينشر مقدمو الخدمات عروضهم بعد. ستظهر هنا فور توفرها.</p></article>`;
  }
  const filters = state.serviceFilters;
  const governorates = Object.keys(state.data.markets?.find((market) => market.code === 'OM')?.governorates || OMAN_REGISTRATION_LOCATIONS || {});
  const searchForm = `<section class="customer-banner service-banner"><div class="customer-banner-copy"><span class="eyebrow" style="color:#e1c186">خدمات المناسبات</span><h1>كل ما تحتاجه مناسبتك في مكان واحد.</h1><p>${h(intro)} قارن مقدمي الخدمات وصور أعمالهم وتقييمات العملاء.</p></div>
    <form class="banner-search" id="service-search-form">
    <label><span>بحث</span><input type="search" id="service-query" value="${h(filters.query || '')}" placeholder="اسم مقدم الخدمة أو الخدمة" /></label>
    <label><span>نوع الخدمة</span><select id="service-category"><option value="">كل الخدمات</option>${PROVIDER_CATEGORIES.map(([id, label]) => `<option value="${h(id)}" ${filters.category === id ? 'selected' : ''}>${h(label)}</option>`).join('')}</select></label>
    <label><span>المحافظة</span><select id="service-governorate"><option value="">كل المحافظات</option>${governorates.map((item) => `<option value="${h(item)}" ${filters.governorate === item ? 'selected' : ''}>${h(item)}</option>`).join('')}</select></label>
    <label><span>السعر من</span><input type="number" id="service-min-price" min="0" step="1" value="${h(filters.minPrice || '')}" placeholder="أي سعر" /></label>
    <label><span>السعر إلى</span><input type="number" id="service-max-price" min="0" step="1" value="${h(filters.maxPrice || '')}" placeholder="أي سعر" /></label>
    <label><span>الترتيب</span><select id="service-price-sort">${VENUE_SORTS.map(([value, label]) => `<option value="${value}" ${(filters.sortPrice || '') === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label><span>تاريخ الحجز من</span><input id="service-date-from" type="date" min="${localFutureDate(1)}" value="${h(filters.dateFrom)}" /></label>
    <label><span>تاريخ الحجز إلى</span><input id="service-date-to" type="date" min="${localFutureDate(1)}" value="${h(filters.dateTo)}" /></label>
    <button class="button button-gold">ابحث الآن</button>
    ${state.serviceSearchResultIds !== null ? '<button class="button button-soft" type="button" data-action="reset-service-search">مسح الفلاتر</button>' : ''}
  </form></section>`;
  const services = state.serviceSearchResultIds === null
    ? [...state.data.providerServices]
    : state.serviceSearchResultIds.map((id) => state.data.providerServices.find((service) => service.id === id)).filter(Boolean);
  const categories = PROVIDER_CATEGORIES.filter(([id]) => !filters.category || filters.category === id);
  const sections = categories.map(([category, label]) => {
    // Providers with a featured (subscribed) service in this section come first.
    const featuredIn = (id) => services.some((service) => service.provider_id === id && service.category === category && service.promoted);
    const providerIds = [...new Set(services.filter((service) => service.category === category).map((service) => service.provider_id))]
      .sort((a, b) => Number(featuredIn(b)) - Number(featuredIn(a)));
    const cards = providerIds.map((id, index) => serviceProviderCard(id, category, services, index)).join('');
    const empty = filters.dateFrom ? 'لا يوجد مقدمو خدمة متاحون ضمن الفترة المحددة.' : state.serviceSearchResultIds !== null ? 'لا توجد نتائج بهذه المواصفات.' : 'لا توجد عروض متاحة حاليًا لهذا النوع.';
    return `<section class="customer-venue-section service-category" aria-label="${h(label)}"><div class="section-heading"><div><h2>${h(label)}</h2><p>${providerIds.length ? `${number(providerIds.length)} مقدم خدمة` : h(empty)}</p></div></div>
      ${providerIds.length ? `<div class="customer-discovery-grid" tabindex="0" aria-label="${h(label)}">${cards}</div>` : ''}</section>`;
  }).join('');
  return `${searchForm}${venueContext}${renderServiceAdSection()}<div class="service-directory">${sections}</div>`;
}

/** Ads bought by providers, shown at the top of the event services page. */
function renderServiceAdSection() {
  const ads = (state.data.serviceAds || []).filter((ad) => (state.data.providerServices || []).some((service) => service.provider_id === ad.provider_id));
  if (!ads.length) return '';
  return `<section class="ad-section"><div class="section-heading"><div><h2>إعلانات مقدمي الخدمات</h2><p>تظهر هنا الإعلانات المعتمدة والفعّالة فقط.</p></div></div><div class="ad-grid">${ads.map((ad) => {
    const picture = ad.image_path || serviceProviderInfo(ad.provider_id).images[0] || '';
    const label = PROVIDER_CATEGORIES.find(([id]) => id === ad.category)?.[1] || ad.category;
    return `<article class="ad-card${picture ? ' has-picture' : ''}">${picture ? `<img class="ad-picture" src="${h(picture)}" alt="${h(ad.title)}" loading="lazy" />` : ''}<span class="ad-label">إعلان</span><strong>${h(ad.title)}</strong><span>${h(ad.provider_name)} · ${h(label)} · ${h(ad.service_name)}</span><div><button class="button button-primary button-small" data-action="service-provider" data-id="${h(ad.provider_id)}" data-category="${h(ad.category)}">التفاصيل والحجز</button></div></article>`;
  }).join('')}</div></section>`;
}

/** A provider in one service section, laid out like a venue card. */
function serviceProviderCard(providerId, category, services, index = 0) {
  const provider = serviceProviderInfo(providerId);
  const options = services.filter((service) => service.provider_id === providerId && service.category === category);
  const fromPrice = Math.min(...options.map((service) => Number(service.price)));
  // A picture of one of this section's services first, so a provider in several sections shows the right work in each.
  const optionIds = new Set(options.map((service) => service.id));
  const cover = (state.data.providerPortfolio || []).find((item) => item.provider_id === providerId && optionIds.has(item.service_id))?.path
    || provider.images[0];
  const label = PROVIDER_CATEGORIES.find(([id]) => id === category)?.[1] || category;
  const open = `data-action="service-provider" data-id="${h(providerId)}" data-category="${h(category)}"`;
  const featured = options.some((service) => service.promoted) ? '<span class="featured-tag">مميز</span>' : '';
  return `<article class="venue-card service-provider-card"><div class="venue-cover alt-${index % 4}">${featured}
    <button class="venue-cover-open" type="button" ${open} aria-label="عرض صور وتفاصيل ${h(provider.name)}">${cover ? `<img class="venue-cover-photo" src="${h(cover)}" alt="صورة من أعمال ${h(provider.name)}" loading="lazy" />` : ''}</button>
    <span class="venue-cover-icon">${cover ? '' : icon('star')}</span><span class="venue-cover-label">${h(label)}</span></div>
    <div class="venue-content"><div class="venue-title-row"><div><h3><button class="venue-name-open" type="button" ${open}>${h(provider.name)}</button></h3>
      <span class="venue-location">${icon('pin')} ${h(serviceCoverage(provider))}</span></div></div>
      <div class="venue-meta"><span>${icon('star')} ${number(provider.rating)} <span class="cell-muted">(${number(provider.reviews)})</span></span><span>${number(options.length)} ${options.length === 1 ? 'خيار' : 'خيارات'}</span>${provider.images.length ? `<span>${number(provider.images.length)} صور أعمال</span>` : ''}</div>
      ${provider.bio ? `<p class="service-booking-note">${h(provider.bio.length > 110 ? `${provider.bio.slice(0, 110)}…` : provider.bio)}</p>` : ''}
      <div class="feature-pills">${options.slice(0, 3).map((service) => `<span class="feature-pill">${h(service.name)}</span>`).join('')}</div>
      <div class="venue-footer"><span class="venue-price">${money(fromPrice, 'OMR')} <small>يبدأ من</small></span><span class="venue-card-actions"><button class="button button-primary button-small" ${open}>التفاصيل والحجز</button></span></div></div></article>`;
}

function serviceCancellationText(service) {
  if (service.cancellation_allowed === false) return 'الإلغاء غير متاح للحجوزات الجديدة.';
  return service.cancellation_policy === 'deadline'
    ? `يُسترد المبلغ عند الإلغاء قبل الموعد بـ${number(service.cancellation_days)} أيام على الأقل.`
    : 'غير قابل للاسترداد بعد الدفع.';
}

/** The provider's page: their work, introduction, every option with its price, and what customers said. */
function openServiceProvider(providerId, category = '') {
  const provider = serviceProviderInfo(providerId);
  if (!provider.services.length) return toast('لم يعد مقدم الخدمة متاحًا.', true);
  const images = [...new Set(provider.images)];
  const gallery = images.length
    ? `<div class="venue-preview-main"><img id="venue-preview-main" src="${h(images[0])}" alt="من أعمال ${h(provider.name)}" /></div><div class="venue-gallery-thumbs" aria-label="صور الأعمال">${images.map((image, index) => `<button type="button" class="venue-gallery-thumb${index === 0 ? ' active' : ''}" data-gallery-src="${h(image)}" data-gallery-alt="من أعمال ${h(provider.name)} رقم ${number(index + 1)}" aria-label="معاينة الصورة ${number(index + 1)}"><img src="${h(image)}" alt="" loading="lazy" /></button>`).join('')}</div>`
    : '<div class="venue-preview-empty">لم يضف مقدم الخدمة صور أعمال معتمدة بعد.</div>';
  const order = [...new Set([category, ...provider.services.map((service) => service.category)].filter(Boolean))];
  const options = order.map((key) => {
    const items = provider.services.filter((service) => service.category === key);
    if (!items.length) return '';
    const label = PROVIDER_CATEGORIES.find(([id]) => id === key)?.[1] || key;
    return `<section class="venue-detail-block"><h3>${h(label)}</h3><div class="service-directory">${items.map((service) => renderServiceOfferCard(service, { gallery: false })).join('')}</div></section>`;
  }).join('');
  const reviews = (state.data.serviceReviews || []).filter((review) => review.provider_id === providerId);
  const reviewsMarkup = reviews.length
    ? `<div class="venue-review-list">${reviews.slice(0, 20).map((review) => `<article class="venue-review-card"><div class="venue-review-heading"><strong>${'★'.repeat(Number(review.rating))}${'☆'.repeat(5 - Number(review.rating))} <span>${h(review.customer)} · ${h(review.service_name)}</span></strong><time datetime="${h(review.created_at)}">${dateLabel(String(review.created_at).slice(0, 10))}</time></div>${review.message ? `<p>${h(review.message)}</p>` : ''}${reviewCriteriaMarkup(review.criteria)}</article>`).join('')}</div>`
    : '<p class="help-text">لا توجد تقييمات معتمدة بعد.</p>';
  const fromPrice = Math.min(...provider.services.map((service) => Number(service.price)));
  const categories = [...new Set(provider.services.map((service) => service.category))]
    .map((key) => `<span class="feature-pill">${h(PROVIDER_CATEGORIES.find(([id]) => id === key)?.[1] || key)}</span>`).join('');
  openDialog({
    title: provider.name,
    eyebrow: `مقدم خدمة · ${serviceCoverage(provider)}`,
    wide: true,
    venueDetail: true,
    body: `<div class="venue-detail-layout"><section class="venue-detail-main"><div class="venue-preview">${gallery}</div>
      <section class="venue-detail-block"><h3>نبذة</h3>${provider.bio ? `<p class="venue-policy-text">${h(provider.bio)}</p>` : '<p class="help-text">لم يضف مقدم الخدمة نبذة بعد.</p>'}</section>
      ${options}
      <section class="venue-detail-block"><h3>تقييمات وآراء العملاء</h3><div class="service-provider-reviews">${reviewsMarkup}</div></section></section>
      <aside class="venue-detail-aside"><div class="venue-detail-rating">☆ ${number(provider.rating)} <span>(${number(provider.reviews)} مراجعة)</span></div>
      <div class="venue-detail-stat"><span>يبدأ من</span><strong>${money(fromPrice, 'OMR')}</strong></div>
      <div class="venue-detail-stat"><span>حجوزات مؤكدة</span><strong>${number(provider.bookings_count)}</strong></div>
      <div class="venue-detail-stat"><span>يخدم</span><strong>${h(serviceCoverage(provider))}</strong></div>
      <div class="venue-detail-block"><h3>الخدمات</h3><div class="feature-pills">${categories}</div></div>
      <div class="venue-detail-block"><h3>الدفع</h3><p class="help-text">${paymentText('خيارات الدفع تجريبية ولا تخصم أموالًا حقيقية.', 'يُرسل طلبك لمقدم الخدمة، وتدفع بعد موافقته.')}</p></div></aside></div>`,
    buttons: [{ label: 'إغلاق', action: 'close' }],
  });
}

function renderServiceOfferCard(service, { gallery: withGallery = true } = {}) {
  const portfolio = withGallery ? (state.data.providerPortfolio || []).filter((item) => item.provider_id === service.provider_id && (!item.service_id || item.service_id === service.id)) : [];
  const gallery = portfolio.length ? `<div class="service-portfolio">${portfolio.slice(0, 6).map((item) => `<img src="${h(item.path)}" alt="${h(item.name)}" />`).join('')}</div>` : '';
  return `<article class="service-offer-card"><div class="service-offer-content">
    <div class="service-offer-heading"><div><h3>${h(service.name)}</h3><p>${h(service.provider_name)}</p></div>${service.rating ? `<span class="service-offer-rating">★ ${number(service.rating)}</span>` : ''}</div>
    <dl class="service-booking-details"><div><dt>السعر</dt><dd>${money(service.price, 'OMR')}</dd></div><div><dt>الوقت</dt><dd><span dir="ltr">${h(service.start)}–${h(service.end)}</span></dd></dl>
    ${serviceOptionDetails(service) ? `<p class="service-booking-note">${h(serviceOptionDetails(service))}</p>` : ''}
    ${service.description ? `<p class="service-booking-note">${h(service.description)}</p>` : ''}
    <p class="service-booking-note"><strong>الإلغاء:</strong> ${h(serviceCancellationText(service))}</p>${gallery}</div>
    ${service.provider_id === state.user.id ? '<p class="help-text own-listing">هذه خدمتك، ولا يمكنك حجزها.</p>' : service.booking_enabled === false ? '<p class="help-text">حجز الخدمات متوقف حاليًا.</p>' : `<button class="button button-primary button-small" data-action="book-service" data-id="${h(service.id)}">التحقق والحجز</button>`}${typeof serviceChatButton === 'function' ? serviceChatButton(service) : ''}</article>`;
}

const VENUE_SORTS = [['', 'الترتيب الافتراضي'], ['asc', 'الأقل سعرًا أولًا'], ['desc', 'الأعلى سعرًا أولًا'], ['rating', 'الأعلى تقييمًا'], ['popular', 'الأكثر حجزًا']];

function sortItemsByPrice(items, sortPrice) {
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar');
  if (sortPrice === 'rating') {
    return [...items].sort((a, b) => (Number(b.reviews) > 0) - (Number(a.reviews) > 0)
      || Number(b.rating) - Number(a.rating) || Number(b.reviews) - Number(a.reviews) || byName(a, b));
  }
  if (sortPrice === 'popular') {
    return [...items].sort((a, b) => Number(b.bookings_count || 0) - Number(a.bookings_count || 0)
      || Number(b.rating) - Number(a.rating) || byName(a, b));
  }
  if (!['asc', 'desc'].includes(sortPrice)) return [...items];
  const direction = sortPrice === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => (Number(a.price) - Number(b.price)) * direction
    || String(a.name || '').localeCompare(String(b.name || ''), 'ar'));
}

/** Wording that depends on whether payments are simulated or real. */
const paymentText = (simulated, live) => (state.data?.paymentMode === 'live' ? live : simulated);
const cardThroughThawani = () => Boolean(state.data?.thawaniCheckout || state.data?.paymentMode === 'live');

const HELD_LABEL = 'موقوف مؤقتًا';
/** The administrator sets how long dues wait after an event (payout_hold_days), never under the 48-hour objection window. */
function heldHelp() {
  const days = Number(state.data?.payoutHoldDays) || 2;
  const period = days === 2 ? 'يومين' : days <= 10 ? `${days} أيام` : `${days} يومًا`;
  return `تصبح المستحقات قابلة للتحويل بعد ${period} من انتهاء المناسبة إذا لم يعترض العميل.`;
}

/** The server decides; this only hides a button that cannot work. Times are Oman's. */
function canDispute(booking) {
  const at = (time, hours = 0) => Date.parse(`${booking.date}T${time}:00+04:00`) + hours * 3_600_000;
  return state.user.role === 'customer' && booking.customer_id === state.user.id && booking.status === 'confirmed'
    && booking.payment_status === 'paid' && (booking.payment_method !== 'bank_transfer' || booking.transfer_to === 'platform') && !booking.dispute_status
    && Date.now() >= at(booking.start) && Date.now() < at(booking.end, 48);
}

function disputeMarkup(booking) {
  if (!booking.dispute_status) return '';
  return `<p class="help-text"><strong>${booking.dispute_status === 'open' ? 'اعتراض العميل بانتظار قرار الإدارة' : 'أُغلق اعتراض العميل'}</strong>: ${h(booking.dispute_reason)}${booking.dispute_resolution ? `<br><span>قرار الإدارة</span>: ${h(booking.dispute_resolution)}` : ''}</p>`;
}

function openDispute(booking, collection, name) {
  openDialog({
    title: 'الاعتراض على الحجز',
    eyebrow: name,
    body: `<p class="help-text">اشرح المشكلة بوضوح. تتوقف مستحقات مقدم الحجز حتى تراجع الإدارة اعتراضك، ولا يمكن إرسال أكثر من اعتراض للحجز نفسه.</p>
      <label class="form-field"><span>سبب الاعتراض *</span><textarea name="reason" minlength="10" maxlength="1000" required></textarea></label>`,
    buttons: [{ label: 'تراجع', action: 'close' }, { label: 'إرسال الاعتراض', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/${collection}/${encodeURIComponent(booking.id)}/dispute`, { method: 'POST', body: { reason: String(form.get('reason') || '') } });
      closeDialog();
      await refresh({ message: 'أُرسل اعتراضك إلى الإدارة.' });
    },
  });
}

function renderServiceBookings() {
  if (!Array.isArray(state.data.serviceBookings)) return heading('المناسبات', 'حجوزات الخدمات', 'هذه الميزة لم تُفعّل بعد.');
  const statuses = { ...SERVICE_BOOKING_STATUSES, awaiting_payment: paymentText('بانتظار الدفع التجريبي', 'بانتظار الدفع'), confirmed: paymentText('مؤكد تجريبيًا', 'مؤكد') };
  const balances = ['admin', 'provider'].includes(state.user.role)
    ? `<article class="panel service-balances"><div class="panel-header"><div class="panel-heading"><h2>${paymentText('المستحقات التجريبية للخدمات', 'مستحقات الخدمات')}</h2><p>${paymentText('بعد انتهاء الخدمة أو الإلغاء غير المسترد؛ لا توجد تحويلات فعلية.', 'بعد انتهاء الخدمة أو الإلغاء غير المسترد.')}</p></div></div><div class="activity-list">${(state.data.serviceBalances || []).map((balance) => `<div class="activity-item"><span class="activity-text"><strong>${h(balance.provider_name)}</strong><small>الإجمالي ${money(balance.gross, 'OMR')} · العمولة ${money(balance.commission, 'OMR')} · الصافي ${money(balance.net, 'OMR')}</small>${balance.held > 0 ? `<small>${HELD_LABEL}: ${money(balance.held, 'OMR')}</small>` : ''}</span></div>`).join('') || '<p class="help-text">لا توجد مستحقات حتى الآن.</p>'}</div></article>` : '';
  return `${customerBookingTabs()}${heading('المناسبات', 'حجوزات الخدمات', paymentText('المدفوعات والاستردادات محاكاة ولا تتضمن تحويلًا فعليًا.', 'تابع طلبات الخدمات ودفعها واستردادها.')) }
    <section class="service-bookings-list">${state.data.serviceBookings.map((booking) => `<article class="panel service-booking-card"><div class="service-booking-content">
      <div class="service-booking-heading"><div><h2>${h(booking.service_name)}</h2><p>${h(state.user.role === 'provider' ? booking.customer_name : booking.provider_name)}</p></div>${receiptUnderReview(booking) ? '<span class="status status-review">الإيصال قيد المراجعة</span>' : `<span class="status status-${h(booking.status)}">${h(statuses[booking.status])}</span>`}</div>
      <dl class="service-booking-details"><div><dt>التاريخ</dt><dd><time datetime="${h(booking.date)}" dir="ltr">${h(booking.date)}</time></dd></div><div><dt>الوقت</dt><dd><span dir="ltr">${h(booking.start)}–${h(booking.end)}</span></dd></div><div><dt>السعر</dt><dd>${money(booking.price, 'OMR')}</dd></div></dl>
      ${receiptUnderReview(booking) ? '' : bookingDeadlineMarkup(booking)}
      ${booking.status === 'awaiting_payment' && booking.payment_review_status === 'rejected' ? `<p class="service-booking-note">رُفض إيصال التحويل: ${h(booking.payment_review_reason)}. أعد الدفع أو أرفق إيصالًا صحيحًا.</p>` : ''}
      ${receiptUnderReview(booking) && state.user.role === 'customer' ? '<p class="service-booking-note">وصل إيصال التحويل، وتراجعه الإدارة ثم يتأكد الحجز.</p>' : ''}
      ${serviceOptionDetails(booking) ? `<p class="service-booking-note">${h(serviceOptionDetails(booking))}</p>` : ''}
      ${booking.service_description ? `<p class="service-booking-note">${h(booking.service_description)}</p>` : ''}
      ${booking.venue_booking_id
        ? `<p class="service-booking-link"><span>مرتبط بحجز قاعة</span>: ${h(booking.linked_venue_name)} · <bdi>${h(booking.venue_booking_id)}</bdi> · <span>${h(statuses[booking.linked_venue_status])}</span></p>`
        : '<p class="service-booking-link">حجز خدمة مستقل</p>'}
      ${booking.refund_amount ? `<p class="service-booking-note">${booking.refund_status === 'due' ? 'استرداد بانتظار الإدارة' : paymentText('استرداد تجريبي', 'مبلغ مسترد')}: ${money(booking.refund_amount, 'OMR')}</p>` : ''}${disputeMarkup(booking)}${booking.rating ? `<p class="service-booking-note">التقييم ${number(booking.rating)}/5 ${h(booking.review || '')}</p>` : ''}</div><div class="row-actions service-booking-actions">
      ${state.user.role === 'provider' && booking.status === 'pending' ? `<button class="button button-soft button-small" data-action="service-approve" data-id="${h(booking.id)}">موافقة</button><button class="button button-danger button-small" data-action="service-reject" data-id="${h(booking.id)}">رفض</button>` : ''}
      ${state.user.role === 'customer' && booking.status === 'awaiting_payment' && !receiptUnderReview(booking) ? `<button class="button button-primary button-small" data-action="service-pay" data-id="${h(booking.id)}">${paymentText('دفع تجريبي', 'ادفع الآن')}</button>` : ''}
      ${state.user.role === 'customer' && booking.cancellation_allowed !== 0 && booking.cancellation_allowed !== false && ['pending','awaiting_payment','confirmed'].includes(booking.status) && !receiptUnderReview(booking) ? `<button class="button button-soft button-small" data-action="service-cancel" data-id="${h(booking.id)}">إلغاء</button>` : ''}
      ${state.user.role === 'customer' && booking.status === 'confirmed' && !booking.rating ? `<button class="button button-soft button-small" data-action="service-review" data-id="${h(booking.id)}">تقييم</button>` : ''}
      ${canDispute(booking) ? `<button class="button button-soft button-small" data-action="service-dispute" data-id="${h(booking.id)}">اعتراض</button>` : ''}
      </div></article>`).join('') || '<article class="panel service-booking-empty">لا توجد حجوزات خدمات.</article>'}</section>${balances}`;
}

function renderServicePayouts() {
  if (!Array.isArray(state.data.servicePayouts)) return heading('التسويات', 'تحويلات مقدمي الخدمات', 'هذه الميزة لم تُفعّل بعد.');
  const isAdmin = state.user.role === 'admin';
  const balances = state.data.serviceBalances.map((item) => `<tr>
    <td>${h(item.provider_name)}</td><td>${money(item.gross, 'OMR')}</td><td>${money(item.commission, 'OMR')}</td>
    <td>${money(item.net, 'OMR')}</td><td>${money(item.held, 'OMR')}</td><td>${money(item.transferred, 'OMR')}</td><td><strong>${money(item.remaining, 'OMR')}</strong></td>
    ${isAdmin ? `<td>${item.remaining > 0 ? `<button class="button button-primary button-small" data-action="record-service-payout" data-id="${h(item.provider_id)}">${paymentText('تسجيل تحويل تجريبي', 'تسجيل تحويل')}</button>` : '—'}</td>` : ''}
  </tr>`).join('');
  const payouts = state.data.servicePayouts.map((item) => `<tr><td>${h(item.provider_name)}</td>
    <td>${dateLabel(item.transfer_date)}</td><td>${money(item.amount, 'OMR')}</td><td dir="ltr">${h(item.reference)}</td></tr>`).join('');
  return `${heading(paymentText('التسويات التجريبية', 'التسويات'), 'تحويلات مقدمي الخدمات', paymentText('محاكاة فقط: لا يرسل هذا السجل أموالًا ولا ينفّذ تحويلًا بنكيًا.', 'تحول الإدارة المستحقات بنكيًا ثم تسجلها هنا.')) }
    <article class="panel"><div class="panel-header"><div class="panel-heading"><h2>${paymentText('المستحقات التجريبية', 'المستحقات')}</h2><p>بعد انتهاء الخدمة أو الإلغاء غير المسترد، مطروحًا منها العمولة والتحويلات السابقة.</p><p>${heldHelp()}</p></div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>مقدم الخدمة</th><th>الإجمالي</th><th>العمولة</th><th>الصافي</th><th>${HELD_LABEL}</th><th>${paymentText('محوّل تجريبيًا', 'محوّل')}</th><th>متبقٍ</th>${isAdmin ? '<th>الإجراء</th>' : ''}</tr></thead>
      <tbody>${balances || `<tr><td colspan="${isAdmin ? 8 : 7}"><div class="empty-state"><strong>لا توجد مستحقات حتى الآن</strong></div></td></tr>`}</tbody></table></div></article>
    <article class="panel" style="margin-top:14px"><div class="panel-header"><div class="panel-heading"><h2>${paymentText('سجل التحويلات التجريبية', 'سجل التحويلات')}</h2><p>آخر ٥٠٠ عملية.</p></div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>مقدم الخدمة</th><th>التاريخ</th><th>المبلغ</th><th>المرجع</th></tr></thead>
      <tbody>${payouts || '<tr><td colspan="4"><div class="empty-state"><strong>لم تُسجل تحويلات بعد</strong></div></td></tr>'}</tbody></table></div></article>`;
}

function openServicePayoutDialog(balance) {
  if (state.user.role !== 'admin') return toast('تسجيل التحويلات متاح للإدارة فقط.', true);
  if (!balance || balance.remaining <= 0) return toast('لا يوجد مبلغ متاح للتحويل.', true);
  openDialog({
    title: paymentText('تسجيل تحويل تجريبي', 'تسجيل تحويل'),
    eyebrow: balance.provider_name,
    body: `<div class="form-grid">${renderFormField('المبلغ (ر.ع.)', 'amount', balance.remaining.toFixed(2), { type: 'number', min: 0.01, max: balance.remaining, step: 0.01 })}
      ${renderFormField('مرجع التحويل', 'reference', '', { max: 100, placeholder: 'SIM-001' })}
      <p class="help-text form-field full">${paymentText('هذا تسجيل للمحاكاة فقط ولا يرسل أي أموال أو ينفذ تحويلًا بنكيًا.', 'حوّل المبلغ بنكيًا أولًا، ثم سجّل مرجعه هنا. هذا السجل لا يرسل أموالًا.')}</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'تسجيل', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api('/api/service-payouts', { method: 'POST', body: { provider_id: balance.provider_id, amount: Number(form.get('amount')), reference: String(form.get('reference') || '').trim() } });
      closeDialog();
      await refresh({ keepPage: true, message: 'سُجل التحويل.' });
    },
  });
}

function customerActiveVenueBookings() {
  if (state.user?.role !== 'customer') return [];
  const bookings = state.data.bookings.filter((booking) => booking.customer_id === state.user.id
    && ['pending', 'awaiting_payment', 'confirmed'].includes(booking.status));
  const event = state.customerEvent;
  const booking = event?.userId === state.user.id && !event.loading && !event.error ? event.booking : null;
  if (booking && !state.data.bookings.some((item) => item.id === booking.id)
    && booking.customer_id === state.user.id && ['pending', 'awaiting_payment', 'confirmed'].includes(booking.status)) bookings.push(booking);
  return bookings;
}

function showVenueServices(id) {
  const booking = customerActiveVenueBookings().find((item) => item.id === id);
  if (!booking) return toast('حجز القاعة غير متاح لربط خدمة.', true);
  state.serviceVenueBookingId = booking.id;
  state.page = 'services';
  render();
}

function openServiceBooking(service) {
  if (state.user?.is_guest) return openGuestRegistration();
  if (state.data.servicePricingVersion !== 1) return toast('حدّث خادم التطبيق ثم أعد تحميل الصفحة لإكمال الحجز.', true);
  const venueBookings = customerActiveVenueBookings();
  const selectedBooking = venueBookings.find((booking) => booking.id === state.serviceVenueBookingId);
  const serviceDateMin = !selectedBooking && state.serviceFilters.dateFrom
    ? state.serviceFilters.dateFrom
    : localFutureDate(0);
  const serviceDateMax = !selectedBooking && state.serviceFilters.dateTo
    ? `max="${h(state.serviceFilters.dateTo)}"`
    : '';
  const venueOptions = venueBookings
    .map((booking) => `<option value="${h(booking.id)}"${booking.id === selectedBooking?.id ? ' selected' : ''}>${h(booking.venue)} · ${h(booking.date)} · ${h(booking.id)}</option>`).join('');
  openDialog({
    title: 'طلب حجز خدمة',
    eyebrow: h(service.provider_name),
    body: `<p>${h(service.name)} · ${money(service.price, 'OMR')} · ${h(service.start)}–${h(service.end)}</p>
      ${serviceOptionDetails(service) ? `<p>${h(serviceOptionDetails(service))}</p>` : ''}
      ${service.description ? `<p>${h(service.description)}</p>` : ''}
      <p class="help-text">${service.cancellation_allowed === false ? 'الإلغاء غير متاح لهذا الحجز.' : service.cancellation_policy === 'deadline' ? `${paymentText('استرداد تجريبي كامل', 'استرداد كامل')} عند الإلغاء قبل الموعد بـ${number(service.cancellation_days)} أيام تقويمية على الأقل.` : paymentText('غير قابل للاسترداد بعد الدفع التجريبي.', 'غير قابل للاسترداد بعد الدفع.')}</p>
      <p class="help-text">تظل الموافقة والدفع والإلغاء منفصلة لحجز القاعة والخدمة حتى عند ربطهما؛ إلغاء أحدهما لا يلغي الآخر.</p>
      <label class="form-field"><span>حجز القاعة المرتبط (اختياري، في نفس التاريخ)</span><select name="venue_booking_id"><option value="">حجز مستقل</option>${venueOptions}</select></label>
      <label class="form-field"><span>التاريخ</span><input name="date" type="date" min="${serviceDateMin}" ${serviceDateMax} value="${h(selectedBooking?.date || '')}" ${selectedBooking ? 'readonly' : ''} required /></label><p class="help-text">عند ربط الخدمة بقاعة يُستخدم تاريخ حجز القاعة تلقائيًا.</p><p class="help-text" id="service-availability" role="status">اختر تاريخًا لمعرفة التوفر.</p>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'التحقق وإرسال الطلب', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const dialog = activeDialog;
      const userId = state.user.id;
      const date = String(form.get('date'));
      const venueBookingId = String(form.get('venue_booking_id') || '');
      const availability = await api(`/api/services/${encodeURIComponent(service.id)}/availability?date=${encodeURIComponent(date)}`);
      if (!availability.available) throw new Error('مقدم الخدمة غير متاح في هذا اليوم.');
      if (state.user?.id !== userId) return;
      const result = await api('/api/service-bookings', { method: 'POST', body: { service_id: service.id, service_name: service.name, description: service.description, vehicle_type: service.vehicle_type, decoration_package: service.decoration_package, date, venue_booking_id: venueBookingId, price: service.price, start: service.start, end: service.end, cancellation_policy: service.cancellation_policy, cancellation_days: service.cancellation_days, cancellation_allowed: service.cancellation_allowed } });
      if (state.user?.id !== userId) return;
      if (activeDialog === dialog) {
        state.serviceVenueBookingId = venueBookingId;
        closeDialog();
      }
      await refresh({ keepPage: true, message: result.status === 'awaiting_payment' ? 'قُبل الطلب تلقائيًا ويمكنك إتمام الدفع.' : 'أُرسل الطلب بانتظار موافقة مقدم الخدمة.' });
    },
  });
  const dateInput = document.querySelector('#dialog-form [name="date"]');
  const venueInput = document.querySelector('#dialog-form [name="venue_booking_id"]');
  const availabilityStatus = document.getElementById('service-availability');
  const checkAvailability = () => {
    const date = dateInput.value;
    if (!date) {
      availabilityStatus.textContent = 'اختر تاريخًا لمعرفة التوفر.';
      return;
    }
    availabilityStatus.textContent = 'جارٍ التحقق من التوفر…';
    void api(`/api/services/${encodeURIComponent(service.id)}/availability?date=${encodeURIComponent(date)}`)
      .then((result) => {
        if (dateInput.value === date) availabilityStatus.textContent = result.available ? 'متاح لهذا اليوم.' : 'غير متاح لهذا اليوم.';
      }).catch((error) => {
        if (dateInput.value === date) availabilityStatus.textContent = `تعذر التحقق من التوفر: ${error.message}`;
      });
  };
  if (dateInput && venueInput && availabilityStatus) {
    dateInput.addEventListener('change', checkAvailability);
    venueInput.addEventListener('change', () => {
      const booking = venueBookings.find((item) => item.id === venueInput.value);
      dateInput.readOnly = Boolean(booking);
      if (booking) dateInput.value = booking.date;
      checkAvailability();
    });
    if (dateInput.value) checkAvailability();
  }
}

/** Pays a service by card (or the test payment) or by transfer to the platform's account with a receipt. */
function payServiceBooking(booking) {
  const transfer = Boolean(state.data.transferAccount);
  const card = cardThroughThawani() ? Boolean(state.data.thawaniCheckout) : true;
  if (!transfer) return openServiceAction(booking, 'pay', true);
  openDialog({
    title: 'اختر طريقة الدفع',
    eyebrow: booking.service_name,
    body: `<div class="payment-summary"><span>سعر الخدمة</span><strong>${money(booking.price, 'OMR')}</strong></div><div class="payment-methods">
      <label class="payment-method"><input type="radio" name="payment_method" value="card" ${card ? 'checked' : 'disabled'}><span class="payment-method-icon">▰</span><span><strong>بطاقة بنكية</strong><small>${card ? paymentText('دفع تجريبي دون خصم حقيقي', 'تنتقل إلى صفحة الدفع الآمنة') : 'الدفع بالبطاقة غير متاح حاليًا'}</small></span></label>
      <label class="payment-method"><input type="radio" name="payment_method" value="bank_transfer" ${card ? '' : 'checked'}><span class="payment-method-icon">⇄</span><span><strong>تحويل بنكي</strong><small>حوّل المبلغ إلى حساب منصة أنس وأرفق الإيصال</small></span></label>
      </div><div id="service-transfer-details" class="bank-transfer-details" ${card ? 'hidden' : ''}>${transferAccountMarkup(booking.price, 'OMR')}</div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'متابعة الدفع', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      if (form.get('payment_method') !== 'bank_transfer') {
        if (cardThroughThawani()) return startThawaniPayment(booking.id, 'service-bookings');
        await api(`/api/service-bookings/${encodeURIComponent(booking.id)}/pay`, { method: 'POST', body: {} });
        closeDialog();
        return refresh({ keepPage: true, message: 'تم تحديث الحجز.' });
      }
      const receipt = await readReceipt(form);
      if (!receipt) return;
      await api(`/api/service-bookings/${encodeURIComponent(booking.id)}/pay`, { method: 'POST', body: { payment_method: 'bank_transfer', receipt_data_url: receipt } });
      closeDialog();
      await refresh({ keepPage: true, message: 'أُرسل الإيصال وينتظر مراجعة الإدارة.' });
    },
  });
  document.querySelectorAll('input[name="payment_method"]').forEach((input) => input.addEventListener('change', () => {
    const details = document.getElementById('service-transfer-details');
    if (details) details.hidden = input.value !== 'bank_transfer';
  }));
}

function openServiceAction(booking, action, direct = false) {
  if (action === 'pay' && !direct) return payServiceBooking(booking);
  const serviceAspects = action === 'review' ? reviewAspects('service') : [];
  const labels = { approve: 'الموافقة على الطلب', reject: 'رفض الطلب', pay: cardThroughThawani() ? 'الدفع بالبطاقة' : 'الدفع التجريبي', cancel: 'إلغاء الحجز', review: 'تقييم الخدمة' };
  const policy = booking.cancellation_policy === 'deadline' ? `${paymentText('الاسترداد التجريبي الكامل', 'الاسترداد الكامل')} مشروط بالإلغاء قبل الموعد بـ${number(booking.cancellation_days)} أيام تقويمية على الأقل.` : paymentText('المبلغ المدفوع تجريبيًا غير قابل للاسترداد.', 'المبلغ المدفوع غير قابل للاسترداد.');
  openDialog({
    title: labels[action],
    body: action === 'review'
      ? `${serviceAspects.length ? `<div class="form-grid review-criteria-grid">${aspectFields(serviceAspects)}</div>` : '<label class="form-field"><span>التقييم</span><select name="rating"><option value="5">٥ نجوم</option><option value="4">٤ نجوم</option><option value="3">٣ نجوم</option><option value="2">نجمتان</option><option value="1">نجمة</option></select></label>'}<label class="form-field"><span>التعليق</span><textarea name="message" maxlength="500"></textarea></label><p class="help-text">التقييم متاح بعد انتهاء الخدمة ولمدة خمسة أيام.</p>`
      : `<p>${h(booking.service_name)} · ${h(booking.date)}</p><p class="help-text">${action === 'cancel' ? policy : action === 'pay' ? (paymentText('', 'live') ? `تنتقل إلى صفحة الدفع الآمنة لدفع ${money(booking.price, 'OMR')} بالبطاقة.` : 'هذا دفع تجريبي ولا يُخصم أي مبلغ حقيقي.') : 'سيُبلّغ العميل بالقرار.'}</p>`,
    buttons: [{ label: 'تراجع', action: 'close' }, { label: labels[action], className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      if (action === 'pay' && cardThroughThawani()) return startThawaniPayment(booking.id, 'service-bookings');
      const body = action === 'review'
        ? { ...(serviceAspects.length
          ? { criteria: Object.fromEntries(serviceAspects.map(([key]) => [key, Number(form.get(`criteria_${key}`))])) }
          : { rating: Number(form.get('rating')) }), message: String(form.get('message') || '') }
        : {};
      await api(`/api/service-bookings/${encodeURIComponent(booking.id)}/${action}`, { method: 'POST', body });
      closeDialog();
      await refresh({ keepPage: true, message: 'تم تحديث الحجز.' });
    },
  });
}

function renderProviderCommissions() {
  if (!Array.isArray(state.data.providerCommissions)) return `${heading('الإدارة', 'عمولات مقدمي الخدمات', 'هذه الميزة لم تُفعّل بعد.')}`;
  return `${heading('الإدارة', 'عمولات مقدمي الخدمات', 'نسبة مستقلة لكل مقدم خدمات.') }
    <article class="panel"><div class="activity-list">${(state.data.providerCommissions || []).map((provider) => `<div class="activity-item"><span class="activity-text"><strong>${h(provider.name)}</strong><small>${provider.rate === null ? 'لم تحدد العمولة' : `${number(provider.rate)}%`}</small></span><button class="button button-soft button-small" data-action="provider-commission" data-id="${h(provider.id)}">تحديد العمولة</button></div>`).join('') || '<p class="help-text">لا يوجد مقدمو خدمات بعد.</p>'}</div></article>`;
}

function openProviderPortfolioUpload() {
  const options = (state.data.providerServices || []).map((service) => [service.id, service.name]);
  openDialog({
    title: 'رفع صورة أعمال',
    body: `<label class="form-field"><span>الصورة (JPEG أو PNG أو WebP)</span><input type="file" name="portfolio_image" accept="image/jpeg,image/png,image/webp" required /></label>
      ${options.length ? `<label class="form-field"><span>ربطها بخدمة (اختياري)</span><select name="service_id"><option value="">صورة عامة</option>${options.map(([id,name]) => `<option value="${h(id)}">${h(name)}</option>`).join('')}</select></label>` : ''}
      <p class="help-text">تخضع الصورة لموافقة الإدارة قبل ظهورها للعملاء.</p>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'رفع الصورة', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const file = form.get('portfolio_image');
      if (!file?.size) return toast('اختر صورة صالحة.', true);
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
        reader.readAsDataURL(file);
      });
      await api('/api/provider/portfolio', { method: 'POST', body: {
        name: file.name,
        data_url: dataUrl,
        service_id: String(form.get('service_id') || ''),
      } });
      closeDialog();
      await refresh({ keepPage: true, message: 'رُفعـت الصورة بانتظار موافقة الإدارة.' });
    },
  });
}

/** Where a provider's service stands with the administrator, shown under it. */
function serviceReviewNote(service) {
  if (service.review_state === 'pending_new') return '<small class="status status-pending">بانتظار موافقة الإدارة · لا تظهر للعملاء بعد</small>';
  if (service.review_state === 'pending_edit') return '<small class="status status-pending">تعديلاتك بانتظار موافقة الإدارة · يرى العملاء النسخة السابقة</small>';
  if (service.review_state === 'rejected') return `<small class="status status-rejected">لم تعتمدها الإدارة${service.review_note ? `: ${h(service.review_note)}` : ''} · عدّلها وأعد إرسالها</small>`;
  return '';
}

function openProviderService(service = null) {
  if (state.data.servicePricingVersion !== 1) return toast('حدّث خادم التطبيق ثم أعد تحميل الصفحة لإدارة أسعار الخدمات.', true);
  const categories = PROVIDER_CATEGORIES.filter(([id]) => state.data.providerCategories.includes(id));
  if (!categories.length) return toast('حدد نوعًا واحدًا على الأقل من خدماتك أولًا.', true);
  openDialog({
    title: service ? 'تعديل الخدمة' : 'إضافة خدمة',
    body: `<p class="help-text">كل خيار له سعر ووقت محددان. أضف خيارًا آخر لكل مدة أو باقة أو سيارة مختلفة.</p><p class="help-text">تراجع الإدارة الخدمة الجديدة وأي تعديل على بياناتها قبل أن يراه العملاء. أما إيقاف الخدمة وتشغيلها فيطبَّق فورًا.</p>${service ? serviceReviewNote(service) : ''}<div class="form-grid">${renderFormField('اسم الخدمة أو الباقة', 'name', service?.name || '', { max: 100 })}
      <label class="form-field"><span>النوع</span><select name="category">${categories.map(([id, label]) => `<option value="${h(id)}" ${service?.category === id ? 'selected' : ''}>${h(label)}</option>`).join('')}</select></label>
      <div class="form-field full" id="vehicle-option-fields" hidden><div class="form-grid">
      ${renderFormField('نوع السيارة', 'vehicle_type', service?.vehicle_type || '', { max: 100, required: false })}
      ${renderFormField('باقة الزينة', 'decoration_package', service?.decoration_package || '', { max: 100, required: false })}
      <p class="help-text form-field full">السعر يشمل السيارة وباقة الزينة معًا.</p></div></div>
      <label class="form-field full"><span>الوصف</span><textarea name="description" maxlength="500">${h(service?.description || '')}</textarea></label>
      ${renderFormField('السعر (ر.ع.)', 'price', service?.price ?? 1, { type: 'number', min: 0.01, max: 1000000, step: 0.01 })}
      ${renderFormField('وقت البداية', 'start', service?.start || '', { type: 'time' })}
      ${renderFormField('وقت النهاية', 'end', service?.end || '', { type: 'time' })}
      <p class="help-text form-field full" id="service-duration" role="status" hidden></p>
      <label class="form-field"><span>سياسة الإلغاء</span><select name="cancellation_policy"><option value="non_refundable" ${service?.cancellation_policy !== 'deadline' ? 'selected' : ''}>غير قابل للاسترداد</option><option value="deadline" ${service?.cancellation_policy === 'deadline' ? 'selected' : ''}>قابل للاسترداد قبل الموعد</option></select></label>
      ${renderFormField('عدد الأيام قبل الموعد', 'cancellation_days', service?.cancellation_days ?? 1, { type: 'number', min: 1, max: 365, step: 1 })}
      <label class="form-field"><span>الحالة</span><select name="active"><option value="true" ${service?.active !== 0 ? 'selected' : ''}>نشطة</option><option value="false" ${service?.active === 0 ? 'selected' : ''}>متوقفة</option></select></label></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const body = Object.fromEntries(['name', 'category', 'description', 'vehicle_type', 'decoration_package', 'start', 'end', 'cancellation_policy'].map((key) => [key, String(form.get(key) || '')]));
      body.price = Number(form.get('price'));
      body.cancellation_days = Number(form.get('cancellation_days'));
      body.active = form.get('active') === 'true';
      const saved = await api(service ? `/api/provider/services/${encodeURIComponent(service.id)}` : '/api/provider/services', { method: service ? 'PATCH' : 'POST', body });
      closeDialog();
      await refresh({ keepPage: true, message: saved?.review === 'pending' ? 'أُرسلت الخدمة لمراجعة الإدارة، وسنبلغك بالقرار.' : 'حُفظت الخدمة.' });
    },
  });
  const form = document.getElementById('dialog-form');
  const category = form.querySelector('[name="category"]');
  const vehicleFields = document.getElementById('vehicle-option-fields');
  const duration = document.getElementById('service-duration');
  const updateFields = () => {
    const isVehicle = category.value === 'wedding_cars';
    vehicleFields.hidden = !isVehicle;
    vehicleFields.querySelectorAll('input').forEach((input) => { input.required = isVehicle; });
    duration.hidden = category.value !== 'photography';
    if (!duration.hidden) {
      const start = form.querySelector('[name="start"]').value;
      const end = form.querySelector('[name="end"]').value;
      duration.textContent = start && end && end > start
        ? serviceOptionDetails({ category: 'photography', start, end })
        : 'حدد وقت البداية والنهاية لاحتساب مدة التصوير في اليوم نفسه.';
    }
  };
  category.addEventListener('change', updateFields);
  form.querySelector('[name="start"]').addEventListener('input', updateFields);
  form.querySelector('[name="end"]').addEventListener('input', updateFields);
  updateFields();
}

function openProviderDate() {
  openDialog({
    title: 'إدارة يوم التوفر',
    body: `<label class="form-field"><span>التاريخ</span><input type="date" name="date" min="${localFutureDate(1)}" required /></label><label class="form-field"><span>الحالة</span><select name="blocked"><option value="true">مغلق</option><option value="false">متاح</option></select></label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api('/api/provider/unavailable-dates', { method: 'PUT', body: { date: String(form.get('date')), blocked: form.get('blocked') === 'true' } });
      closeDialog();
      await refresh({ keepPage: true, message: 'حُدث التوفر.' });
    },
  });
}

function openProviderCommission(provider) {
  openDialog({
    title: 'عمولة مقدم الخدمات',
    eyebrow: h(provider.name),
    body: renderFormField('العمولة (%)', 'rate', provider.rate ?? 0, { type: 'number', min: 0, max: 100, step: 0.01 }),
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/admin/provider-commissions/${encodeURIComponent(provider.id)}`, { method: 'PUT', body: { rate: Number(form.get('rate')) } });
      closeDialog();
      await refresh({ keepPage: true, message: 'حُفظت العمولة.' });
    },
  });
}

function openProviderCategories() {
  const body = `<p class="help-text">يمكنك اختيار أكثر من نوع.</p>${PROVIDER_CATEGORIES.map(([id, label]) =>
    `<label class="form-field"><span><input type="checkbox" name="category" value="${h(id)}" ${state.data.providerCategories.includes(id) ? 'checked' : ''} /> ${h(label)}</span></label>`).join('')}`;
  openDialog({
    title: 'تحديد أنواع الخدمات',
    body,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api('/api/provider/categories', { method: 'PUT', body: { categories: form.getAll('category') } });
      closeDialog();
      await refresh({ keepPage: true, message: 'حُفظت أنواع خدماتك.' });
    },
  });
}

function metric(title, value, iconGlyph, change = 'بيانات مباشرة', tone = 'green', subline = 'من قاعدة البيانات') {
  return `<article class="metric-card"><div class="metric-top"><span class="metric-title">${title}</span><span class="metric-icon ${tone}">${icon(iconForGlyph(iconGlyph))}</span></div><div class="metric-value">${value}</div><div class="metric-foot"><span class="trend-neutral">${change}</span><span>${subline}</span></div></article>`;
}

function ownerVenues() {
  return state.data.venues.filter((venue) => venue.owner_id === state.user.id);
}

function rowActions(booking) {
  const isOwner = state.user.role === 'owner' && booking.owner_id === state.user.id;
  const isAdmin = state.user.role === 'admin';
  const isCustomer = state.user.role === 'customer' && booking.customer_id === state.user.id;
  const ownerCanDecide = (isOwner || isAdmin) && booking.status === 'pending';
  const ownerCanReviewPayment = (isOwner || isAdmin) && canReviewReceipt(booking);
  const customerCanPay = isCustomer && booking.status === 'awaiting_payment' && !receiptUnderReview(booking);
  let directionsAction = '';
  if (isCustomer && booking.status === 'confirmed' && booking.payment_status === 'paid') {
    const venue = state.data.venues.find((item) => item.id === booking.venue_id);
    const latitudeValue = booking.venue_latitude ?? venue?.latitude;
    const longitudeValue = booking.venue_longitude ?? venue?.longitude;
    if (latitudeValue != null && longitudeValue != null) {
      directionsAction = `<a class="action-button" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(latitudeValue)},${encodeURIComponent(longitudeValue)}" target="_blank" rel="noopener noreferrer" aria-label="فتح اتجاهات القاعة">${icon('pin')}</a>`;
    }
  }
  return `<div class="row-actions">
    <button class="action-button" data-action="booking-details" data-id="${h(booking.id)}" aria-label="تفاصيل ${h(booking.id)}">${icon('info')}</button>
    ${isCustomer && Array.isArray(state.data.serviceBookings) && ['pending', 'awaiting_payment', 'confirmed'].includes(booking.status) ? `<button class="action-button" data-action="venue-services" data-id="${h(booking.id)}" aria-label="حجز خدمة لهذه القاعة" title="حجز خدمة لهذه القاعة">${icon('star')}</button>` : ''}
    ${directionsAction}
    ${ownerCanDecide ? `<button class="action-button" data-action="approve" data-id="${h(booking.id)}" aria-label="قبول الطلب">${icon('check')}</button><button class="action-button" data-action="reject" data-id="${h(booking.id)}" aria-label="رفض الطلب">${icon('close')}</button>` : ''}
    ${ownerCanReviewPayment ? `<button class="action-button" data-action="verify-payment" data-id="${h(booking.id)}" aria-label="قبول إيصال التحويل">${icon('check')}</button><button class="action-button" data-action="reject-payment" data-id="${h(booking.id)}" aria-label="رفض إيصال التحويل">${icon('close')}</button>` : ''}
    ${customerCanPay ? `<button class="action-button" data-action="pay" data-id="${h(booking.id)}" aria-label="${paymentText('الدفع التجريبي', 'الدفع')}">${icon('wallet')}</button>` : ''}
    ${isCustomer && booking.status === 'confirmed' && !booking.rating ? `<button class="action-button" data-action="review" data-id="${h(booking.id)}" aria-label="إضافة تقييم">${icon('star')}</button>` : ''}
    ${isCustomer ? `<button class="action-button" data-action="support" data-id="${h(booking.id)}" aria-label="طلب المساعدة">${icon('help')}</button>` : ''}
    ${isCustomer && booking.cancellation_allowed !== 0 && booking.cancellation_allowed !== false && (['pending', 'awaiting_payment'].includes(booking.status) || booking.status === 'confirmed' && booking.payment_status === 'paid' && !booking.refund_status) ? `<button class="action-button" data-action="cancel" data-id="${h(booking.id)}" aria-label="إلغاء الطلب">${icon('minusCircle')}</button>` : ''}
  </div>`;
}

function bookingRows(bookings, showCustomer = true) {
  if (!bookings.length) return `<tr><td colspan="${showCustomer ? 7 : 6}"><div class="empty-state"><span>▤</span><strong>لا توجد طلبات هنا</strong><p>ستظهر الحجوزات هنا عند وصول طلب جديد.</p></div></td></tr>`;
  return bookings.map((booking) => `<tr>
    <td><div class="table-main"><strong dir="ltr">${h(booking.id)}</strong><small>${dateLabel(booking.created_at?.slice(0, 10))} · ${h(booking.start)}</small></div></td>
    ${showCustomer ? `<td><div class="table-main"><strong>${h(booking.customer)}</strong><small>${h(booking.customer_email || '')}</small></div></td>` : ''}
    <td><div class="table-main"><strong>${h(booking.venue)}</strong><small>${dateLabel(booking.date)} · ${number(booking.guests)} ضيف</small>${!showCustomer && state.user.role === 'customer' && booking.customer_id === state.user.id ? `<button class="panel-link customer-event-link" data-action="customer-event" data-id="${h(booking.id)}">تفاصيل المناسبة</button>` : ''}</div></td>
    <td><strong>${money(booking.total, booking.currency)}</strong></td>
    <td>${bookingPill(booking)}</td><td>${rowActions(booking)}</td>
  </tr>`).join('');
}

function bookingsTable(bookings, showCustomer = true) {
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>رقم الحجز</th>${showCustomer ? '<th>العميل</th>' : ''}<th>القاعة والتاريخ</th><th>الإجمالي</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody>${bookingRows(bookings, showCustomer)}</tbody></table></div>`;
}

function bookingFilters(actionCount = null) {
  const filters = [['all', 'الكل'], ['pending', 'بانتظار الموافقة'], ['awaiting_payment', 'بانتظار الدفع'], ['confirmed', 'مؤكد'], ['rejected', 'مرفوض'], ['cancelled', 'ملغي']];
  if (actionCount !== null) filters.splice(1, 0, ['action_required', `تحتاج قراري (${actionCount === '…' ? '…' : number(actionCount)})`]);
  return `<div class="tabs">${filters.map(([value, title]) => `<button class="tab-button${state.filter === value ? ' active' : ''}" data-filter="${value}" aria-pressed="${state.filter === value}">${title}</button>`).join('')}</div>`;
}

function filteredBookings(source = state.data.bookings) {
  let bookings = source;
  if (state.filter !== 'all') bookings = bookings.filter((booking) => booking.status === state.filter);
  const query = state.search.trim().toLocaleLowerCase('ar');
  if (query) bookings = bookings.filter((booking) => [booking.id, booking.venue, booking.customer, booking.customer_email].join(' ').toLocaleLowerCase('ar').includes(query));
  return bookings;
}

function chart(period = state.period) {
  const values = period === 7 ? [18, 30, 25, 45, 37, 61, 48, 73] : [21, 33, 40, 35, 57, 48, 67, 74, 59, 81, 70, 91];
  const width = 420, height = 166, x = (index) => 38 + (index * 378) / (values.length - 1), y = (value) => 133 - value * 1.08;
  const path = values.map((value, index) => `${index ? 'L' : 'M'} ${x(index)} ${y(value)}`).join(' ');
  const revenue = values.map((value, index) => `${index ? 'L' : 'M'} ${x(index)} ${y(value * 0.8)}`).join(' ');
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="اتجاه الحجوزات والإيرادات">${[26, 61, 96, 131].map((lineY) => `<line x1="30" y1="${lineY}" x2="412" y2="${lineY}" class="chart-grid"/>`).join('')}<path d="${revenue}" class="chart-revenue"/><path d="${path}" class="chart-bookings"/>${values.map((value, index) => `<circle cx="${x(index)}" cy="${y(value)}" r="3" class="chart-point"/>`).join('')}${Array.from({ length: period === 7 ? 8 : 4 }, (_, index) => `<text x="${38 + (index * 378) / (period === 7 ? 7 : 3)}" y="156" text-anchor="middle" class="chart-label">${period === 7 ? `${index + 1} أسبوع` : `أسبوع ${index + 1}`}</text>`).join('')}</svg>`;
}

function activityList() {
  const items = state.data.audit.slice(0, 5);
  if (!items.length) return `<div class="empty-state"><span>${icon('chart')}</span><strong>لا توجد تحديثات بعد</strong></div>`;
  return `<div class="activity-list">${items.map((item) => {
    const activityIcon = item.action.includes('دفع') ? 'wallet' : item.action.includes('قاعة') ? 'building' : 'bookings';
    return `<div class="activity-item"><span class="activity-icon">${icon(activityIcon)}</span><span class="activity-text"><strong>${h(item.action)}</strong><small>${h(item.actor || 'النظام')}</small></span><span class="activity-time">${dateLabel(item.created_at.slice(0, 10))}</span></div>`;
  }).join('')}</div>`;
}

function renderAdminDashboard() {
  const summary = state.data.bookings;
  const paid = summary.filter((item) => item.payment_status === 'paid');
  const totalPaid = paid.reduce((sum, item) => sum + item.total, 0);
  const open = summary.filter((item) => ['pending', 'awaiting_payment'].includes(item.status)).length;
  return `${heading(new Intl.DateTimeFormat(window.onsI18n.getLocale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()), `أهلًا بعودتك، ${h(state.user.name)} 👋`, 'ملخص محدث من قاعدة بيانات أنس المحلية.', '<button class="button button-soft" data-action="export-bookings">↧ تصدير البيانات</button>')}
    <section class="metrics-grid">${metric('إجمالي الحجوزات', number(summary.length), '▤')}${metric('المدفوعات المؤكدة', money(totalPaid), '◈', 'تحقق الخادم', 'gold')}${metric('طلبات تنتظر قرارًا', number(open), '◷', 'تحتاج متابعة', 'blue')}${metric('القاعات المنشورة', number(state.data.venues.filter((venue) => venue.status === 'active').length), '⌂', `${state.data.counts.users} حساب`, 'rose')}</section>
    <section class="dashboard-grid"><div><article class="panel chart-panel"><div class="panel-header"><div class="panel-heading"><h2>نشاط المنصة</h2><p>مؤشر توضيحي من قاعدة البيانات</p></div><div class="chart-legend"><span><i class="legend-dot"></i> الحجوزات</span><span><i class="legend-dot gold"></i> الإيرادات</span><select class="filter-select" data-period aria-label="الفترة"><option value="7">٧ أيام</option><option value="30">٣٠ يومًا</option></select></div></div><div class="chart-area">${chart()}</div></article><article class="panel"><div class="panel-header"><div class="panel-heading"><h2>أحدث الحجوزات</h2><p>الطلبات وحالة الدفع المؤكدة</p></div><button class="panel-link" data-page="bookings">عرض الكل ←</button></div>${bookingsTable(summary.slice(0, 5))}</article></div>
      <div class="dashboard-side"><article class="panel"><div class="panel-header"><div class="panel-heading"><h2>آخر التغييرات</h2><p>سجل الإدارة والصلاحيات</p></div><button class="panel-link" data-page="reports">عرض السجل ←</button></div>${activityList()}</article><article class="panel priority-card"><span class="priority-icon">◷</span><span class="priority-copy"><strong>طلبات دعم مفتوحة</strong><small>تابع استفسارات العملاء</small></span><span class="priority-number">${state.data.counts.open_support}</span></article><article class="panel"><div class="panel-header"><div class="panel-heading"><h2>الأسواق</h2><p>العملة والضريبة يحددهما إعداد كل دولة</p></div><button class="panel-link" data-page="markets">إدارة ←</button></div><div class="activity-list">${state.data.markets.map((market) => `<div class="activity-item"><span class="activity-icon">◎</span><span class="activity-text"><strong>${h(market.name)}</strong><small>${h(market.currency_code)} · ${number(market.tax)}%</small></span>${pill(market.active ? 'active' : 'inactive')}</div>`).join('')}</div></article></div></section>`;
}

function renderBookingList({ title, description, ownerOnly = false, customerOnly = false } = {}) {
  let source = state.data.bookings;
  if (ownerOnly) source = source.filter((booking) => state.data.venues.some((venue) => venue.id === booking.venue_id && venue.owner_id === state.user.id));
  if (customerOnly) source = source.filter((booking) => booking.customer_id === state.user.id);
  const bookings = filteredBookings(source);
  const showCustomer = !customerOnly;
  return `${heading('إدارة الطلبات', title, description, customerOnly ? '<button class="button button-primary" data-page="discover">⌕ ابدأ الحجز</button>' : '')}
    <div class="toolbar"><label class="search-box"><span class="search-icon">⌕</span><input type="search" data-search placeholder="ابحث بالاسم أو رقم الطلب…" value="${h(state.search)}" /></label><div class="toolbar-spacer"></div>${bookingFilters()}<span class="results-label">${number(bookings.length)} طلب</span></div><article class="panel">${bookingsTable(bookings, showCustomer)}</article>`;
}

function renderAdminBookings() {
  return renderBookingList({ title: 'الحجوزات', description: 'تابع الموافقة والدفع من حسابات المستخدمين؛ لا يتأكد الحجز قبل الدفع.' });
}

function renderOwnerBookingsPreservingFocus() {
  const input = document.activeElement;
  const focused = state.page === 'owner-bookings' && input?.matches('[data-search]');
  const cursor = focused ? input.selectionStart : null;
  render();
  if (focused) {
    const search = document.querySelector('[data-search]');
    if (search) {
      search.focus();
      search.setSelectionRange(cursor, cursor);
    }
  }
}

async function loadOwnerBookings() {
  const request = { userId: state.user.id, loading: true, error: '', search: state.search, filter: state.filter };
  state.ownerBookings = request;
  if (state.page === 'owner-bookings') renderOwnerBookingsPreservingFocus();
  const params = new URLSearchParams({ page: String(state.ownerBookingPage), status: request.filter });
  if (request.search.trim()) params.set('search', request.search.trim());
  try {
    const result = await api(`/api/owner/bookings?${params}`);
    if (state.ownerBookings !== request || state.user?.id !== request.userId) return;
    Object.assign(request, result);
    state.ownerBookingPage = result.page;
  } catch (error) {
    if (state.ownerBookings !== request || state.user?.id !== request.userId) return;
    request.error = error.message;
  }
  request.loading = false;
  if (state.page === 'owner-bookings') renderOwnerBookingsPreservingFocus();
}

function renderOwnerBookings() {
  const result = state.ownerBookings;
  const ready = result && result.userId === state.user.id && !result.loading && !result.error;
  const toolbar = `<div class="toolbar"><label class="search-box"><span class="search-icon">⌕</span><input type="search" data-search maxlength="120" placeholder="ابحث بالاسم أو رقم الطلب…" value="${h(state.search)}" /></label><div class="toolbar-spacer"></div>${bookingFilters(ready ? result.actionCount : '…')}${ready ? `<span class="results-label">${number(result.total)} طلب</span>` : ''}</div>`;
  let contents;
  if (!result || result.userId !== state.user.id || result.loading) contents = '<div class="panel calendar-status" role="status">جارٍ تحميل الطلبات...</div>';
  else if (result.error) contents = `<div class="panel calendar-status" role="alert">${h(result.error)} <button class="action-button" data-action="owner-bookings-retry">إعادة المحاولة</button></div>`;
  else {
    const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
    contents = `<article class="panel">${bookingsTable(result.bookings)}<div class="owner-report-pagination"><button class="button button-soft" data-action="owner-bookings-page" data-page-number="${result.page - 1}" ${result.page <= 1 ? 'disabled' : ''}>الصفحة السابقة</button><span>${number(result.page)} / ${number(pages)}</span><button class="button button-soft" data-action="owner-bookings-page" data-page-number="${result.page + 1}" ${result.page >= pages ? 'disabled' : ''}>الصفحة التالية</button></div></article>`;
  }
  return `${heading('إدارة الطلبات', 'طلبات قاعاتك', 'تابع جميع الطلبات؛ الموافقة تنقل الحجز إلى الدفع ولا تؤكده.')}${toolbar}${contents}`;
}

function customerHasConfirmedVenueBooking(venue) {
  return state.user?.role === 'customer' && state.data.bookings.some((booking) => booking.venue_id === venue.id
    && booking.status === 'confirmed' && booking.payment_status === 'paid');
}

function reviewCriteriaMarkup(criteria) {
  // The aspects this review was scored on when it was written, whatever the list is now.
  const entries = Object.entries(criteria && typeof criteria === 'object' ? criteria : {})
    .filter(([key, score]) => Number.isInteger(score) && reviewAspectName(key));
  return entries.length
    ? `<div class="review-criteria-summary"><strong>تفاصيل التقييم</strong>${entries.map(([key, score]) => `<span><span>${h(reviewAspectName(key))}</span> <b>${number(score)}/5</b></span>`).join('')}</div>`
    : '';
}

function venueCard(venue, index = 0, customer = false) {
  const favourite = state.data.favorites.includes(venue.id);
  const compared = state.compareVenueIds.includes(venue.id);
  const hasConfirmedBooking = customer && customerHasConfirmedVenueBooking(venue);
  const location = [!customer || hasConfirmedBooking ? venue.area : '', venue.city, venue.governorate].filter(Boolean).join('، ');
  const mapUrl = venue.latitude !== null && venue.longitude !== null
    ? `https://www.openstreetmap.org/?mlat=${encodeURIComponent(venue.latitude)}&mlon=${encodeURIComponent(venue.longitude)}#map=16/${encodeURIComponent(venue.latitude)}/${encodeURIComponent(venue.longitude)}`
    : `https://www.openstreetmap.org/search?query=${encodeURIComponent(location)}`;
  const image = venue.image ? `<img class="venue-cover-photo" src="${h(venue.image)}" alt="صورة ${h(venue.name)}" loading="lazy" />` : '';
  const coverImage = customer
    ? `<button class="venue-cover-open" type="button" data-action="venue-details" data-id="${h(venue.id)}" aria-label="عرض صور وتفاصيل ${h(venue.name)}">${image}</button>`
    : image;
  const customerActions = customer
    ? `<button class="favourite-button${favourite ? ' active' : ''}" data-action="favorite" data-id="${h(venue.id)}" aria-label="${favourite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}">${icon('heart')}</button><button class="compare-venue-button${compared ? ' active' : ''}" data-action="toggle-comparison" data-id="${h(venue.id)}" aria-pressed="${compared}">${icon('compare')} ${compared ? 'مختارة' : 'مقارنة'}</button>`
    : '';
  const venueTitle = customer
    ? `<button class="venue-name-open" type="button" data-action="venue-details" data-id="${h(venue.id)}">${h(venue.name)}</button>`
    : h(venue.name);
  const adminIdentifiers = state.user?.role === 'admin'
    ? `<div class="venue-admin-identifiers"><span>رقم القاعة <bdi>${h(venue.venue_number || '—')}</bdi></span><span>رقم الترخيص <bdi>${h(venue.license_number || 'غير مسجل')}</bdi></span></div>`
    : '';
  const footerActions = customer
    ? `<button class="button button-soft button-small" data-action="venue-details" data-id="${h(venue.id)}">التفاصيل</button>${isOwnVenue(venue) ? '<span class="own-listing">قاعتك</span>' : `<button class="button button-primary button-small" data-action="book-venue" data-id="${h(venue.id)}">احجز</button>`}`
    : `<a class="action-button" href="${mapUrl}" target="_blank" rel="noopener noreferrer" aria-label="عرض الموقع على خريطة مفتوحة">${icon('pin')}</a>${state.user.role === 'owner' ? `<button class="action-button" data-action="manage-availability" data-id="${h(venue.id)}" aria-label="إدارة تواريخ إشغال القاعة">${icon('calendar')}</button>` : ''}<button class="action-button" data-ev="venue-videos" data-id="${h(venue.id)}" aria-label="فيديوهات القاعة" title="فيديوهات القاعة">${icon('video')}</button>${typeof ownerVenueToolButtons === 'function' ? ownerVenueToolButtons(venue) : ''}<button class="action-button" data-action="edit-venue" data-id="${h(venue.id)}" aria-label="تعديل القاعة">${icon('edit')}</button>${state.user.role === 'admin' && venue.status === 'review' ? `<button class="action-button" data-action="publish-venue" data-id="${h(venue.id)}" aria-label="اعتماد القاعة">${icon('check')}</button>` : ''}`;
  const setupIncomplete = venue.setup_complete === false;
  const promoTag = venue.edit_status === 'editing'
    ? '<span class="featured-tag">مسودة غير مرسلة</span>'
    : venue.edit_status === 'pending'
      ? '<span class="featured-tag">التعديلات بانتظار الموافقة</span>'
      : setupIncomplete
    ? '<span class="featured-tag">أكمل بيانات القاعة</span>'
    : venue.status === 'review' ? '<span class="featured-tag">بانتظار الاعتماد</span>' : '';
  const offer = customer && venue.offer_title && (!venue.offer_expires_at || venue.offer_expires_at >= localFutureDate(0))
    ? `<div class="venue-offer-tag">${icon('tag')} <span translate="no">${h(venue.offer_title)}</span></div>`
    : '';
  const capacityLabel = setupIncomplete ? 'أكمل السعة' : `حتى ${number(venue.capacity)} ضيف`;
  const priceLabel = setupIncomplete
    ? 'أكمل السعر'
    : `${money(venue.price, state.data.markets.find((market) => market.code === venue.market_code)?.currency_code)} <small>للباقة الأساسية</small>`;
  const editNotice = state.user?.role === 'owner' && venue.edit_status
    ? `<p class="help-text">${venue.edit_status === 'editing' ? 'أكمل التعديلات واحفظها لإرسالها للمراجعة.' : 'تبقى البيانات المنشورة دون تغيير حتى موافقة المدير.'} <button type="button" class="button button-danger button-small" data-action="discard-venue-edit" data-id="${h(venue.id)}">إلغاء التعديلات</button></p>`
    : '';
  const instantToggle = state.user?.role === 'owner' && !customer && venue.status === 'active'
    ? `<div class="instant-toggle"><span><strong>التأكيد الفوري</strong><small>${venue.instant_booking ? 'تُقبل الطلبات مباشرة وينتقل العميل للدفع.' : 'تراجع كل طلب وتقبله بنفسك.'}</small></span><button type="button" class="button button-small ${venue.instant_booking ? 'button-soft' : 'button-primary'}" data-action="toggle-instant-booking" data-id="${h(venue.id)}">${venue.instant_booking ? 'إيقاف' : 'تشغيل'}</button></div>`
    : '';
  const uploadNotice = state.user?.role === 'owner' && venue.upload_in_progress
    ? `<p class="help-text">يوجد رفع جارٍ أو متعثر. <button type="button" class="button button-danger button-small" data-action="cancel-venue-upload" data-id="${h(venue.id)}">إلغاء الرفع</button></p>` : '';
  return `<article class="venue-card"><div class="venue-cover alt-${index % 4}">${coverImage}${customerActions}${promoTag}<span class="venue-cover-icon">${image ? '' : icon('building')}</span><span class="venue-cover-label">${h(venue.type)}</span></div><div class="venue-content"><div class="venue-title-row"><div><h3 translate="no">${venueTitle}</h3><span class="venue-location">${icon('pin')} ${customer && !hasConfirmedBooking ? 'الموقع التقريبي: ' : ''}${h(location)}</span></div>${pill(venue.status)}</div><div class="venue-meta"><span>${icon('star')} ${number(venue.rating)} <span class="cell-muted">(${number(venue.reviews)})</span></span><span>${icon('users')} ${capacityLabel}</span>${venue.instant_booking ? '<span class="instant-badge" title="يُقبل طلبك مباشرة وتنتقل للدفع">⚡ تأكيد فوري</span>' : ''}</div>${typeof venueBadgesMarkup === 'function' ? venueBadgesMarkup(venue) : ''}${adminIdentifiers}${instantToggle}${offer}${editNotice}${uploadNotice}<div class="feature-pills">${venue.features.slice(0, 3).map((feature) => `<span class="feature-pill">${h(feature)}</span>`).join('')}</div><div class="venue-footer"><span class="venue-price">${priceLabel}</span><span class="venue-card-actions">${footerActions}</span></div></div></article>`;
}

function renderAdminVenues() {
  const venues = state.data.venues;
  return `${heading('دليل القاعات', 'القاعات', 'تُحفظ بيانات القاعات في SQLite؛ وتُراجع طلبات الملاك قبل النشر.', '<button class="button button-primary" data-action="add-venue">+ إضافة قاعة</button>')}<section class="market-summary"><div class="market-stat"><span>كل القاعات</span><strong>${number(venues.length)}</strong></div><div class="market-stat"><span>منشورة</span><strong>${number(venues.filter((venue) => venue.status === 'active').length)}</strong></div><div class="market-stat"><span>بانتظار المراجعة</span><strong>${number(venues.filter((venue) => venue.status === 'review').length)}</strong></div></section>${renderVenueTypeManager()}<div class="toolbar"><label class="search-box"><span class="search-icon">⌕</span><input type="search" data-search placeholder="اسم القاعة أو المدينة…" value="${h(state.search)}" /></label></div><section class="venue-grid">${venues.filter(matchesVenue).map((venue, index) => venueCard(venue, index)) .join('') || '<article class="panel empty-state"><span>⌂</span><strong>لا توجد قاعات تطابق بحثك</strong></article>'}</section>`;
}

function renderVenueTypeManager() {
  const types = state.data.venueTypes || [];
  const rows = types.map((type) => `<div class="venue-type-row"><div class="venue-type-info"><strong>${h(type.name)}</strong><span class="${type.active ? 'active' : 'hidden'}">${type.active ? 'ظاهر' : 'مخفي'}</span></div><div class="venue-type-actions"><button class="button button-soft button-small" type="button" data-action="edit-venue-type" data-type="${h(type.name)}">تعديل</button><button class="button button-soft button-small" type="button" data-action="toggle-venue-type" data-type="${h(type.name)}" data-active="${!type.active}">${type.active ? 'إخفاء' : 'إظهار'}</button><button class="button button-danger button-small" type="button" data-action="delete-venue-type" data-type="${h(type.name)}">حذف</button></div></div>`).join('');
  return `<section class="panel venue-type-manager"><div class="panel-header"><div class="panel-heading"><h2>أنواع القاعات</h2><p>الإخفاء يزيل النوع من قوائم الاختيار والبحث مع بقاء القاعات الحالية. تعديل الاسم يحدّث القاعات المرتبطة به.</p></div></div><form id="venue-type-form" class="venue-type-form"><label class="form-field"><span>نوع جديد</span><input name="name" maxlength="80" minlength="2" placeholder="مثال: مزرعة مناسبات" required /></label><button class="button button-primary" type="submit">إضافة نوع</button></form><div class="venue-type-list">${rows}</div></section>`;
}

function openVenueTypeEditor(type) {
  if (state.user?.role !== 'admin') return toast('إدارة أنواع القاعات متاحة لمدير النظام فقط.', true);
  openDialog({
    title: 'تعديل نوع القاعة',
    eyebrow: 'يُحدّث الاسم في القاعات المرتبطة به',
    body: `<label class="form-field"><span>اسم النوع <b>*</b></span><input name="name" minlength="2" maxlength="80" required value="${h(type.name)}" /></label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ التعديل', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const name = String(form.get('name') || '').trim();
      await api('/api/venue-types', {
        method: 'PATCH',
        body: { current_name: type.name, name },
      });
      closeDialog();
      await refresh({ keepPage: true, message: `تم تعديل نوع القاعة إلى «${name}».` });
    },
  });
}

function renderAdminAds() {
  const ads = state.data.ads || [];
  const placementLabels = { search_top: 'أعلى البحث', search_inline: 'داخل نتائج البحث', offers: 'صفحة العروض' };
  return `${heading('إدارة المنصة', 'الإعلانات', 'أنشئ إعلانات القاعات وحدد موضع ظهورها وفترة عرضها.', '<button class="button button-primary" data-action="add-ad">+ إنشاء إعلان</button>')}
    <section class="market-summary"><div class="market-stat"><span>كل الإعلانات</span><strong>${number(ads.length)}</strong></div><div class="market-stat"><span>مفعّلة</span><strong>${number(ads.filter((ad) => ad.status === 'active' && ad.venue_status === 'active').length)}</strong></div><div class="market-stat"><span>متوقفة</span><strong>${number(ads.filter((ad) => ad.status === 'paused' || ad.venue_status !== 'active').length)}</strong></div></section>
    ${ads.length ? `<section class="ad-management-list">${ads.map((ad) => `<article class="panel ad-management-card"><div><span class="eyebrow">${h(placementLabels[ad.placement] || ad.placement)}</span><h2>${h(ad.title)}</h2><p>${h(ad.description || 'بدون وصف')}</p><small>${h(ad.venue_name)} · ${dateLabel(ad.starts_on)} – ${dateLabel(ad.ends_on)}</small></div><div class="ad-management-actions">${pill(ad.status === 'active' && ad.venue_status === 'active' ? 'active' : 'inactive')}<button class="button button-soft button-small" data-action="edit-ad" data-id="${h(ad.id)}">تعديل</button><button class="button button-danger button-small" data-action="delete-ad" data-id="${h(ad.id)}">حذف</button></div></article>`).join('')}</section>` : '<article class="panel empty-state"><span>▧</span><strong>لا توجد إعلانات بعد</strong><p>أنشئ إعلانًا واختر القاعة وموضع ظهوره.</p></article>'}`;
}

function renderOwnerVenues() {
  const venues = state.data.venues.filter(matchesVenue);
  return `${heading('ملفات القاعات', 'إدارة القاعات', 'حدّث الصور والخدمات والأسعار والعروض. ستراجع الإدارة القاعة قبل نشرها.', '<button class="button button-primary" data-action="add-venue">+ إضافة قاعة</button>')}<section class="venue-grid">${venues.map((venue, index) => venueCard(venue, index)) .join('') || '<article class="panel empty-state"><span>⌂</span><strong>لا توجد قاعات مسجلة لحسابك</strong><p>أضف قاعتك لتبدأ طلب المراجعة.</p></article>'}</section>`;
}

function matchesVenue(venue) {
  const term = state.search.trim().toLocaleLowerCase('ar');
  return !term || [venue.name, venue.governorate, venue.city, venue.area, venue.type, venue.owner_id].join(' ').toLocaleLowerCase('ar').includes(term);
}

function renderCustomerAdSection(ads, title, description = 'تظهر هنا الإعلانات المعتمدة والفعّالة فقط.') {
  if (!ads.length) return '';
  return `<section class="ad-section"><div class="section-heading"><div><h2>${h(title)}</h2>${description ? `<p>${h(description)}</p>` : ''}</div></div><div class="ad-grid">${ads.map((ad) => {
    const venue = state.data.venues.find((item) => item.id === ad.venue_id);
    if (!venue) return '';
    const currency = state.data.markets.find((market) => market.code === venue.market_code)?.currency_code;
    const picture = ad.image_path || venue.image;
    return `<article class="ad-card${picture ? ' has-picture' : ''}">${picture ? `<img class="ad-picture" src="${h(picture)}" alt="${h(ad.title)}" loading="lazy" />` : ''}<span class="ad-label">إعلان</span><strong>${h(ad.title)}</strong><span>${h(venue.name)} · ${h(venue.governorate)} · ${h(venue.city)} · ${money(venue.price, currency)}</span>${ad.description ? `<small>${h(ad.description)}</small>` : ''}<div><button class="button button-soft button-small" data-action="venue-details" data-id="${h(venue.id)}">التفاصيل</button><button class="button button-primary button-small" data-action="book-venue" data-id="${h(venue.id)}">احجز</button></div></article>`;
  }).join('')}</div></section>`;
}

function customerVenueSections(venues, advertisedVenueIds, sortPrice = '') {
  const organicVenues = venues.filter((venue) => !advertisedVenueIds.has(venue.id));
  if (sortPrice) {
    const description = {
      asc: 'النتائج مرتبة من الأقل سعرًا إلى الأعلى.',
      desc: 'النتائج مرتبة من الأعلى سعرًا إلى الأقل.',
      rating: 'النتائج مرتبة من الأعلى تقييمًا.',
      popular: 'النتائج مرتبة من الأكثر حجزًا على أنس.',
    }[sortPrice] || '';
    return organicVenues.length ? [{ key: 'results', title: 'نتائج القاعات', description, venues: organicVenues }] : [];
  }
  const usedVenueIds = new Set();
  const take = (matches) => {
    const section = organicVenues.filter((venue) => !usedVenueIds.has(venue.id) && matches(venue));
    section.forEach((venue) => usedVenueIds.add(venue.id));
    return section;
  };
  // A group the admin hid takes no venues, so they show in the next group instead. During a search the
  // last group ("newest") always shows, so no result is left out.
  const shown = (key) => homeSection(key).visible !== false;
  const group = (key, venuesOf) => ({ key, title: homeText(homeSection(key), 'title'), description: homeText(homeSection(key), 'description'), venues: venuesOf() });
  // Venues with a running subscription come first among the featured ones.
  const featured = group('featured', () => (shown('featured') ? take((venue) => venue.is_featured) : [])
    .sort((a, b) => Number(Boolean(b.promoted)) - Number(Boolean(a.promoted))));
  const luxury = group('luxury', () => (shown('luxury') ? take((venue) => /قصر|فاخر|فخم|luxury|palace/i.test(
    [venue.name, venue.type, ...(venue.features || [])].join(' '),
  )) : []));
  const offers = group('offers', () => (shown('offers') ? take((venue) => venue.offer_title
    && (!venue.offer_expires_at || venue.offer_expires_at >= localFutureDate(0))) : []));
  const searching = state.discoveryResultIds !== null;
  const newest = group('newest', () => (shown('newest') || searching ? organicVenues
    .filter((venue) => !usedVenueIds.has(venue.id))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))) : []));

  return [featured, luxury, offers, newest].filter((section) => section.venues.length);
}

// Home groups are strips that slide on by themselves (app-strips.js); sorted results stay a grid to read down.
function renderCustomerVenueSection({ key, title, description, venues }) {
  const strip = key !== 'results' && venues.length > 1;
  const controls = strip
    ? `<div class="strip-controls"><button class="strip-arrow" type="button" data-strip-move="prev" aria-label="السابق">›</button><button class="strip-arrow" type="button" data-strip-move="next" aria-label="التالي">‹</button><button class="panel-link" type="button" data-strip-toggle aria-expanded="false">عرض الكل</button></div>`
    : '';
  const dots = strip && venues.length <= 12
    ? `<div class="strip-dots" aria-hidden="true">${venues.map((_, index) => `<span class="${index ? '' : 'active'}"></span>`).join('')}</div>`
    : '';
  return `<section class="customer-venue-section${strip ? ' is-strip' : ' is-grid'}"${strip ? ' data-strip-section' : ''}><div class="section-heading"><div><h2>${h(title)}</h2><p>${h(description)}</p></div>${controls}</div><div class="customer-discovery-grid"${strip ? ' data-strip' : ''} tabindex="0" aria-label="${h(title)}">${venues.map((venue, index) => venueCard(venue, index, true)).join('')}</div>${dots}</section>`;
}

function renderCustomerOverview() {
  const bookings = state.data.bookings.filter((booking) => booking.customer_id === state.user.id);
  const pending = bookings.filter((booking) => booking.status === 'pending');
  const awaitingPayment = bookings
    .filter((booking) => booking.status === 'awaiting_payment')
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  const upcoming = bookings
    .filter((booking) => booking.status === 'confirmed' && booking.date >= localFutureDate(0))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  const paymentRows = awaitingPayment.slice(0, 3).map((booking) => `
    <article class="customer-overview-booking">
      <div><strong>${h(booking.venue)}</strong><small>${dateLabel(booking.date)} · <span dir="ltr">${h(booking.start)}</span></small></div>
      <button class="button button-soft button-small" data-action="booking-details" data-id="${h(booking.id)}">عرض التفاصيل</button>
    </article>`).join('');
  const nextBooking = upcoming[0];
  const nextEvent = nextBooking
    ? `<div class="customer-overview-next"><strong>${h(nextBooking.venue)}</strong><span>${dateLabel(nextBooking.date, { weekday: 'long', day: 'numeric', month: 'long' })} · <span dir="ltr">${h(nextBooking.start)}–${h(nextBooking.end)}</span></span><button class="button button-soft button-small" data-action="customer-event" data-id="${h(nextBooking.id)}">تفاصيل المناسبة</button></div>`
    : '<div class="customer-overview-empty"><strong>لا توجد مناسبة مؤكدة قادمة.</strong><p>ستظهر تفاصيل المناسبة هنا بعد تأكيد الحجز.</p></div>';

  return `<section class="customer-overview" aria-labelledby="customer-overview-title">
    <div class="customer-overview-heading">
      <div><span class="eyebrow">حساب العميل</span><h1 id="customer-overview-title">ملخص حسابك</h1><p>تابع طلباتك ومناسباتك القادمة.</p></div>
    </div>
    <div class="customer-overview-metrics">
      <article class="customer-overview-stat"><span>بانتظار رد القاعة</span><strong>${number(pending.length)}</strong></article>
      <article class="customer-overview-stat"><span>بانتظار الدفع</span><strong>${number(awaitingPayment.length)}</strong></article>
      <article class="customer-overview-stat"><span>مناسبات مؤكدة قادمة</span><strong>${number(upcoming.length)}</strong></article>
    </div>
    <div class="customer-overview-grid">
      <article class="panel"><div class="panel-header"><div class="panel-heading"><h2>حجوزات تنتظر الدفع</h2><p>افتح التفاصيل لمتابعة الدفع.</p></div></div>
        ${paymentRows || '<div class="customer-overview-empty"><p>لا توجد حجوزات بانتظار الدفع.</p></div>'}
      </article>
      <article class="panel"><div class="panel-header"><div class="panel-heading"><h2>المناسبة القادمة</h2><p>أقرب حجز قاعة مؤكد.</p></div></div>${nextEvent}</article>
    </div>
  </section>`;
}

function renderCustomerDiscovery() {
  const activeVenues = state.data.venues.filter((venue) => venue.status === 'active');
  const venues = state.discoveryResultIds === null
    ? activeVenues
    : state.discoveryResultIds.map((id) => activeVenues.find((venue) => venue.id === id)).filter(Boolean);
  const visibleVenueIds = new Set(venues.map((venue) => venue.id));
  const ads = (state.data.ads || []).filter((ad) => visibleVenueIds.has(ad.venue_id)
    && ['search_top', 'search_inline'].includes(ad.placement));
  const advertisedVenueIds = new Set(ads.map((ad) => ad.venue_id));
  const venueSections = customerVenueSections(venues, advertisedVenueIds, state.discoveryFilters.sortPrice);
  const omanMarket = state.data.markets.find((market) => market.code === 'OM');
  const governorates = Object.keys(omanMarket?.governorates || {});
  const types = (state.data.venueTypes || []).filter((type) => type.active).map((type) => type.name);
  const filters = state.discoveryFilters;
  const comparisonBar = state.compareVenueIds.length
    ? `<section class="comparison-bar"><div><strong>مقارنة القاعات</strong><span>${number(state.compareVenueIds.length)} من ٣ مختارة · اختر قاعتين على الأقل</span></div><button class="button button-primary button-small" data-action="compare-venues" ${state.compareVenueIds.length < 2 ? 'disabled' : ''}>عرض المقارنة</button><button class="panel-link" data-action="clear-comparison">مسح الاختيارات</button></section>`
    : '';
  const banner = state.data.homeLayout?.banner || {};
  const bannerEyebrow = banner.eyebrow === undefined ? 'منصة الحجز في عُمان' : homeText(banner, 'eyebrow');
  const searchForm = `<section class="customer-banner"><div class="customer-banner-copy">${bannerEyebrow ? `<span class="eyebrow" style="color:#e1c186">${h(bannerEyebrow)}</span>` : ''}<h1>${h(homeText(banner, 'title') || 'لمناسبتك الحلوة… لقينا لك المكان.')}</h1><p>${h(homeText(banner, 'subtitle') || 'ابحث عن قاعات متاحة في يوم واحد على الأقل ضمن الفترة التي تحددها.')}</p></div><form class="banner-search" id="venue-search-form">
    <label><span>المحافظة</span><select id="governorate-search"><option value="">كل المحافظات</option>${governorates.map((item) => `<option value="${h(item)}" ${filters.governorate === item ? 'selected' : ''}>${h(item)}</option>`).join('')}</select></label>
    <label><span>الولاية</span><select id="city-search">${wilayaOptions('OM', filters.governorate, filters.city, 'كل الولايات')}</select></label>
    <label><span>نوع القاعة</span><select id="type-search"><option value="">كل القاعات</option>${types.map((type) => `<option value="${h(type)}" ${filters.type === type ? 'selected' : ''}>${h(type)}</option>`).join('')}</select></label>
    <label><span>السعر من</span><input type="number" id="min-price-search" min="0" step="1" value="${h(filters.minPrice)}" placeholder="أي سعر" /></label>
    <label><span>السعر إلى</span><input type="number" id="max-price-search" min="0" step="1" value="${h(filters.maxPrice)}" placeholder="أي سعر" /></label>
    ${extraSearchFields(activeVenues, filters)}
    <label><span>الترتيب</span><select id="price-sort-search">${VENUE_SORTS.map(([value, label]) => `<option value="${value}" ${(filters.sortPrice || '') === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label><span>تاريخ الحجز من</span><input type="date" id="date-from-search" min="${localFutureDate(1)}" value="${h(filters.dateFrom)}" /></label>
    <label><span>تاريخ الحجز إلى</span><input type="date" id="date-to-search" min="${localFutureDate(1)}" value="${h(filters.dateTo)}" /></label>
    <button class="button button-gold">ابحث الآن</button>
    <button class="button button-soft" type="button" data-action="venues-map">عرض على الخريطة</button>
  </form></section>`;
  const emptyResults = '<article class="panel empty-state"><span>⌕</span><strong>لم نعثر على قاعات بهذه المواصفات</strong><p>عدّل خيارات السعر أو الموقع أو التاريخ.</p></article>';
  // Sections in the admin's order. Sorted results, and "nothing found", take the place of the first venue group.
  const venueKeys = ['featured', 'luxury', 'offers', 'newest'];
  const layout = homeLayoutSections();
  const firstVenueKey = layout.find((section) => venueKeys.includes(section.key))?.key;
  const body = layout.map((section) => {
    if (venueKeys.includes(section.key)) {
      if (!venues.length) return section.key === firstVenueKey ? emptyResults : '';
      const results = venueSections.filter((item) => item.key === section.key || (item.key === 'results' && section.key === firstVenueKey));
      return results.map(renderCustomerVenueSection).join('');
    }
    // The comparison bar stays just under the ads, even when the admin hides them.
    if (section.key === 'ads') return `${section.visible === false ? '' : renderCustomerAdSection(ads, homeText(section, 'title'), homeText(section, 'description'))}${comparisonBar}`;
    if (section.visible === false) return '';
    if (section.key === 'trust') return trustPanel(section);
    return renderHomeSection(section, activeVenues, advertisedVenueIds);
  }).join('');
  return `${searchForm}${typeof recentlyViewedMarkup === 'function' ? recentlyViewedMarkup() : ''}${body}`;
}

function trustPanel(section) {
  return `<article class="panel" style="margin-top:16px"><div class="panel-header"><div class="panel-heading"><h2>${h(homeText(section, 'title'))}</h2>${homeText(section, 'description') ? `<p>${h(homeText(section, 'description'))}</p>` : ''}</div></div><div class="activity-list"><div class="activity-item"><span class="activity-icon">1</span><span class="activity-text"><strong>أرسل طلب الحجز</strong><small>يُتحقق من السعة والموعد قبل حفظ الطلب.</small></span></div><div class="activity-item"><span class="activity-icon gold">2</span><span class="activity-text"><strong>انتظر موافقة القاعة</strong><small>لا يمكن الدفع قبل موافقة صاحب القاعه.</small></span></div><div class="activity-item"><span class="activity-icon">3</span><span class="activity-text"><strong>${paymentText('أكمل الدفع التجريبي', 'أكمل الدفع')}</strong><small>${paymentText('هذه النسخة لا تخصم أموالًا حقيقية.', 'بالبطاقة عبر صفحة الدفع الآمنة.')}</small></span></div></div></article>`;
}

function renderCustomerBookings() {
  if (state.user.is_guest) {
    return `${heading('حجوزاتي', 'حجوزاتي', 'لا توجد حجوزات في وضع الضيف.', '<button class="button button-primary" data-page="discover">⌕ اكتشاف القاعات</button>')}<article class="panel empty-state"><span>▤</span><strong>لا توجد حجوزات بعد</strong><p>يمكنك تصفح القاعات والخدمات واختيار ما يناسبك.</p></article>`;
  }
  return `${customerBookingTabs()}${refundAccountNotice()}${renderCustomerOverview()}${typeof customerWaitlistMarkup === 'function' ? customerWaitlistMarkup() : ''}${renderBookingList({ title: 'حجوزاتي', description: 'تابع طلباتك، وأكمل الدفع بعد موافقة القاعة.', customerOnly: true })}`;
}

/** Money owed back to the customer goes by bank transfer, so it waits for their account. */
function customerRefundsWaiting() {
  const due = (items) => (items || []).filter((item) => item.refund_status === 'due').length;
  return due(state.data.bookings) + due(state.data.serviceBookings);
}

function refundAccountNotice() {
  if (state.user.is_guest || state.data.refundAccount || !customerRefundsWaiting()) return '';
  return `<article class="panel refund-account-notice" role="alert"><h2>لك مبلغ مسترد بانتظار حسابك البنكي</h2>
    <p>نُرجع المبالغ بتحويل بنكي. أضف حسابك ليصلك المبلغ.</p>
    <button class="button button-primary" data-action="refund-account">إضافة الحساب البنكي</button></article>`;
}

function openRefundAccount() {
  if (state.user.is_guest) return guestAccountNotice('حساب استرداد المبالغ', 'لا يوجد حساب مرتبط بوضع الضيف.');
  const saved = state.data.refundAccount || {};
  const banks = OMAN_BANKS.includes(saved.bank_name) || !saved.bank_name ? OMAN_BANKS : [saved.bank_name, ...OMAN_BANKS];
  openDialog({
    title: 'حساب استرداد المبالغ',
    eyebrow: 'نُرجع المبالغ المستحقة بتحويل بنكي',
    body: `<div class="form-grid"><label class="form-field full"><span>البنك <b>*</b></span><select name="bank_name" required><option value="">اختر البنك</option>${banks.map((bank) => `<option value="${h(bank)}" ${bank === saved.bank_name ? 'selected' : ''}>${h(bank)}</option>`).join('')}</select></label>
      ${renderFormField('اسم صاحب الحساب كما في البنك', 'account_name', saved.account_name || '', { min: 2, max: 120 })}
      ${renderFormField('رقم الحساب', 'account_number', saved.account_number || '', { min: 6, max: 24 })}
      ${renderFormField('رقم IBAN (اختياري)', 'iban', saved.iban || '', { required: false, max: 40 })}
      <p class="help-text form-field full">يُستخدم هذا الحساب فقط لإرجاع المبالغ المستحقة لك، ولا يراه إلا فريق الإدارة.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ الحساب', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const value = (name) => String(form.get(name) || '').trim();
      await api('/api/customer/refund-account', { method: 'PUT', body: { bank_name: value('bank_name'), account_name: value('account_name'), account_number: value('account_number'), iban: value('iban') } });
      closeDialog();
      await refresh({ message: 'حُفظ حساب استرداد المبالغ.' });
    },
  });
}

/** A provider's payout account; a change waits for the administration before payouts use it. */
function openPayoutAccount() {
  const current = state.data.payoutAccount;
  if (!current) return toast('يظهر الحساب البنكي بعد قبول طلب مقدم الخدمة.', true);
  const pending = state.data.payoutAccountRequest;
  const last = state.data.payoutAccountLast;
  const saved = pending || current;
  const banks = OMAN_BANKS.includes(saved.bank_name) || !saved.bank_name ? OMAN_BANKS : [saved.bank_name, ...OMAN_BANKS];
  const card = (title, account) => `<div class="bank-account-card"><strong>${h(title)}</strong><dl><div><dt>البنك</dt><dd>${h(account.bank_name)}</dd></div><div><dt>اسم صاحب الحساب</dt><dd>${h(account.account_name)}</dd></div><div><dt>رقم الحساب</dt><dd dir="ltr">${h(account.account_number)}</dd></div>${account.iban ? `<div><dt>IBAN</dt><dd dir="ltr">${h(account.iban)}</dd></div>` : ''}</dl></div>`;
  openDialog({
    title: 'الحساب البنكي لاستلام المستحقات',
    eyebrow: 'أي تغيير ينتظر موافقة الإدارة',
    body: `${card('الحساب المعتمد حاليًا', current)}
      ${pending ? `<p class="form-error" style="display:block">طلب تغيير الحساب بانتظار موافقة الإدارة. تُحوَّل المستحقات إلى الحساب الحالي حتى الموافقة.</p>` : ''}
      ${!pending && last?.status === 'rejected' ? `<p class="form-error" style="display:block">رُفض آخر طلب تغيير: ${h(last.reason)}</p>` : ''}
      <div class="form-grid"><label class="form-field full"><span>البنك <b>*</b></span><select name="bank_name" required><option value="">اختر البنك</option>${banks.map((bank) => `<option value="${h(bank)}" ${bank === saved.bank_name ? 'selected' : ''}>${h(bank)}</option>`).join('')}</select></label>
      ${renderFormField('اسم صاحب الحساب كما في البنك', 'account_name', saved.account_name || '', { min: 2, max: 120 })}
      ${renderFormField('رقم الحساب', 'account_number', saved.account_number || '', { min: 6, max: 24 })}
      ${renderFormField('رقم IBAN (اختياري)', 'iban', saved.iban || '', { required: false, max: 40 })}</div>`,
    buttons: [
      { label: 'إغلاق', action: 'close' },
      ...(pending ? [{ label: 'إلغاء طلب التغيير', action: 'cancel-payout-request' }] : []),
      { label: pending ? 'تحديث الطلب' : 'طلب تغيير الحساب', className: 'button-primary', submit: true, action: 'submit' },
    ],
    onSubmit: async (form) => {
      const value = (name) => String(form.get(name) || '').trim();
      await api('/api/provider/payout-account', { method: 'PUT', body: { bank_name: value('bank_name'), account_name: value('account_name'), account_number: value('account_number'), iban: value('iban') } });
      closeDialog();
      await refresh({ message: 'أُرسل طلب تغيير الحساب للإدارة.' });
    },
  });
}

async function loadCustomerEvent(id) {
  if (state.user?.role !== 'customer') return;
  const event = { id, userId: state.user.id, loading: true, error: '', booking: null, services: [] };
  state.customerEvent = event;
  state.page = 'customer-event';
  render();
  try {
    const result = await api(`/api/customer/events/${encodeURIComponent(id)}`);
    if (state.customerEvent !== event || state.user?.id !== event.userId) return;
    event.booking = result.booking;
    event.services = result.services;
    Object.assign(event, { plan: result.plan || [], tasks: result.tasks || [], invitation: result.invitation || null, themes: result.themes || {} });
  } catch (error) {
    if (state.customerEvent !== event || state.user?.id !== event.userId) return;
    event.error = error.message;
  }
  event.loading = false;
  if (state.page === 'customer-event') render();
}

function renderCustomerEvent() {
  const header = heading('مناسبتي', 'تفاصيل المناسبة', 'تابع حجز القاعة والخدمات المرتبطة به.', '<button class="button button-soft" data-page="my-bookings">العودة إلى حجوزاتي</button>');
  const event = state.customerEvent;
  if (!event || event.userId !== state.user.id || event.loading) return `${header}<div class="panel calendar-status" role="status">جارٍ تحميل المناسبة...</div>`;
  if (event.error) return `${header}<div class="panel calendar-status" role="alert">${h(event.error)} <button class="button button-soft button-small" data-action="customer-event-retry">إعادة المحاولة</button></div>`;
  const booking = event.booking;
  const canAdd = ['pending', 'awaiting_payment', 'confirmed'].includes(booking.status);
  const services = event.services.map((service) => `<article class="panel service-booking-card"><div class="service-booking-content">
    <div class="service-booking-heading"><div><h3>${h(service.service_name)}</h3><p>${h(service.provider_name)}</p></div>${receiptUnderReview(service) ? '<span class="status status-review">الإيصال قيد المراجعة</span>' : `<span class="status status-${h(service.status)}">${h(SERVICE_BOOKING_STATUSES[service.status])}</span>`}</div>
    <dl class="service-booking-details"><div><dt>التاريخ</dt><dd><time datetime="${h(service.date)}" dir="ltr">${h(service.date)}</time></dd></div><div><dt>الوقت</dt><dd><span dir="ltr">${h(service.start)}–${h(service.end)}</span></dd></div><div><dt>السعر</dt><dd>${money(service.price, 'OMR')}</dd></div></dl>
    </div></article>`).join('');
  return `${header}
    <p class="customer-event-notice">إلغاء حجز القاعة لا يلغي الخدمات المرتبطة تلقائيًا، والعكس صحيح. تُدار الموافقة والدفع لكل حجز بشكل منفصل.</p>
    <section class="panel customer-event-venue"><div class="service-booking-heading"><div><h2>${h(booking.venue)}</h2><p><span>رقم الحجز</span>: <bdi>${h(booking.id)}</bdi></p></div>${bookingPill(booking)}</div>
    <dl class="service-booking-details"><div><dt>التاريخ</dt><dd><time datetime="${h(booking.date)}" dir="ltr">${h(booking.date)}</time></dd></div><div><dt>الوقت</dt><dd><span dir="ltr">${h(booking.start)}–${h(booking.end)}</span></dd></div><div><dt>الإجمالي</dt><dd>${money(booking.total, booking.currency)}</dd></div></dl></section>
    ${typeof eventPlannerMarkup === 'function' ? eventPlannerMarkup(event) : ''}
    <div class="section-heading customer-event-services"><div><h2>الخدمات المرتبطة</h2><p>تعرض هذه القائمة الخدمات المرتبطة بهذا الحجز فقط.</p></div>${canAdd ? `<button class="button button-primary button-small" data-action="venue-services" data-id="${h(booking.id)}">إضافة خدمة للمناسبة</button>` : ''}</div>
    <section class="service-bookings-list">${services || '<div class="panel service-booking-empty">لا توجد خدمات مرتبطة بهذه المناسبة.</div>'}</section>`;
}

function renderSavedVenues() {
  const venues = state.data.venues.filter((venue) => state.data.favorites.includes(venue.id) && venue.status === 'active');
  const description = state.user.is_guest ? 'تُحفظ المفضلة على هذا الجهاز فقط ولا تُنقل تلقائيًا إلى الحساب.' : 'تُحفظ قائمة المفضلة في حسابك.';
  return `${heading('اختياراتك', 'القاعات المفضلة', description, '<button class="button button-soft" data-page="discover">⌕ اكتشاف المزيد</button>')}${typeof familySharePanel === 'function' ? familySharePanel(venues) : ''}${venues.length ? `<section class="customer-discovery-grid">${venues.map((venue, index) => venueCard(venue, index, true)).join('')}</section>` : '<article class="panel empty-state"><span>♡</span><strong>لم تحفظ قاعة بعد</strong><p>اضغط القلب لإضافتها إلى قائمتك.</p></article>'}`;
}

function renderCustomerOffers() {
  const today = localFutureDate(0);
  const ads = (state.data.ads || []).filter((ad) => ad.placement === 'offers'
    && state.data.venues.some((venue) => venue.id === ad.venue_id && venue.status === 'active'));
  const venues = state.data.venues.filter((venue) => venue.status === 'active'
    && venue.offer_title
    && (!venue.offer_expires_at || venue.offer_expires_at >= today));
  return `${heading('خصومات أصحاب القاعات', 'العروض', 'إعلانات إدارة الموقع وعروض مباشرة يضيفها أصحاب القاعات.')}${renderCustomerAdSection(ads, 'إعلانات إدارة الموقع')}${venues.length
    ? `<section class="offer-grid">${venues.map((venue, index) => `<article class="offer-card"><div class="offer-copy"><span>عرض من صاحب القاعه</span><h2>${h(venue.offer_title)}</h2><p>${h(venue.offer_description || 'تواصل مع القاعة عند بدء الحجز لمعرفة التفاصيل.')}</p><small>${venue.offer_expires_at ? `ينتهي ${dateLabel(venue.offer_expires_at)}` : 'العرض متاح حاليًا'}</small></div>${venueCard(venue, index, true)}</article>`).join('')}</section>`
    : ads.length ? '' : '<article class="panel empty-state"><span>٪</span><strong>لا توجد عروض متاحة الآن</strong><p>ستظهر هنا الإعلانات والعروض التي يضيفها أصحاب القاعات.</p></article>'}`;
}

function renderCustomerComparisons() {
  const venues = state.compareVenueIds
    .map((id) => state.data.venues.find((venue) => venue.id === id))
    .filter((venue) => venue?.status === 'active');
  const actions = `<button class="button button-primary" data-action="compare-venues" ${venues.length < 2 ? 'disabled' : ''}>⇄ قارن المختارات</button><button class="button button-soft" data-action="clear-comparison" ${venues.length ? '' : 'disabled'}>مسح القائمة</button>${typeof bulkQuoteButton === 'function' ? bulkQuoteButton(venues) : ''}`;
  return `${heading('اختر الأنسب', 'المقارنات', 'أضف القاعات من البحث للمقارنة، حتى ثلاث قاعات.', actions)}${venues.length ? `<section class="customer-discovery-grid">${venues.map((venue, index) => venueCard(venue, index, true)).join('')}</section>` : '<article class="panel empty-state"><span>⇄</span><strong>لم تضف قاعات للمقارنة</strong><p>استخدم زر «مقارنة» على بطاقات القاعات.</p><button class="button button-primary" data-page="discover">اذهب إلى البحث</button></article>'}`;
}

function renderCustomerSettings() {
  const preferences = customerPreferences();
  const markets = state.data.markets.filter((market) => market.active);
  const marketOptions = markets.map((market) => `<option value="${h(market.code)}" ${preferences.marketCode === market.code ? 'selected' : ''}>${h(market.name)}</option>`).join('');
  const ownerApplication = state.user.is_guest ? '' : `<article class="panel settings-panel owner-application-panel"><h2>إدارة قاعاتك</h2>
    ${state.ownerApplication ? `<p>${state.ownerApplication.status === 'pending' ? `طلب صاحب القاعة قيد مراجعة الإدارة. الصور المرفقة: ${number(state.ownerApplicationImageCount)} من 8.` : state.ownerApplication.status === 'rejected' ? `رُفض الطلب: ${h(state.ownerApplication.rejection_reason || 'يمكنك تعديل البيانات وإعادة الإرسال.')}` : 'تمت الموافقة على طلب صاحب القاعة.'}</p>` : state.ownerRoleAvailable ? '<p>حسابك معتمد كصاحب قاعة.</p>' : '<p>قدّم طلب صاحب قاعة باستخدام حسابك الحالي؛ سيبقى حساب العميل متاحًا أثناء المراجعة وبعدها.</p>'}
    ${state.ownerRoleAvailable ? '<button class="button button-primary" data-action="switch-role" data-role="owner">الانتقال إلى مساحة صاحب القاعة</button>' : state.ownerApplication?.status === 'pending' ? state.ownerApplicationImageCount < 8 ? '<button class="button button-soft" data-action="owner-application-images">إضافة صور القاعة</button>' : '' : '<button class="button button-primary" data-action="owner-application">تقديم طلب صاحب قاعة</button>'}
  </article>`;
  const providerStatus = state.providerApplication?.status;
  const providerApplication = state.user.is_guest ? '' : `<article class="panel settings-panel provider-application-panel"><h2>تقديم خدمات المناسبات</h2>
    <p>${state.providerRoleAvailable ? 'حسابك معتمد كمقدم خدمة.'
    : providerStatus === 'pending' ? 'طلب مقدم الخدمة قيد مراجعة الإدارة.'
      : providerStatus === 'rejected' ? `رُفض الطلب: ${h(state.providerApplication.rejection_reason || 'يمكنك تعديل البيانات وإعادة الإرسال.')}`
        : 'قدّم طلب مقدم خدمة بحسابك الحالي لعرض خدمات مثل التصوير والضيافة. يبقى حساب العميل متاحًا أثناء المراجعة وبعدها.'}</p>
    ${state.providerRoleAvailable ? '<button class="button button-primary" data-action="switch-role" data-role="provider">الانتقال إلى مساحة مقدم الخدمة</button>'
    : providerStatus === 'pending' ? '' : '<button class="button button-primary" data-action="provider-application">تقديم طلب مقدم خدمة</button>'}
  </article>`;
  return `${heading('حسابك وتفضيلاتك', 'الإعدادات', 'تحكم في معلومات حسابك وخيارات استخدام أنس.') }${refundAccountNotice()}
    <article class="panel settings-profile"><span class="avatar">${h(state.user.name.slice(0, 1))}</span><div><strong>${h(state.user.name)}</strong><small>${/@phone\.invalid$/.test(state.user.email || '') ? `<bdi dir="ltr">${h(state.user.phone)}</bdi>` : h(state.user.email)}</small>${accountNumbers()}</div><button class="button button-soft button-small" data-action="edit-profile">تعديل المعلومات</button></article>
    ${typeof referralPanel === 'function' ? referralPanel() : ''}${ownerApplication}${providerApplication}
    <section class="settings-grid"><article class="panel settings-panel"><h2>الحساب</h2>
      <button class="settings-row" data-action="edit-profile"><span><strong>المعلومات الشخصية</strong><small>تعديل الاسم المرتبط بحسابك</small></span><b>←</b></button>
      ${state.whatsappCodes && !state.user.is_guest ? `<button class="settings-row" data-action="verify-phone"><span><strong>رقم الهاتف</strong><small>${state.user.phone ? `<bdi dir="ltr">${h(state.user.phone)}</bdi> · ${state.user.phone_verified ? 'موثّق · اضغط لتغييره' : 'غير موثّق · اضغط لتوثيقه برمز واتساب'}` : 'أضف رقمك ووثّقه برمز واتساب'}</small></span><b>←</b></button>` : ''}
      ${state.webPushConfigured && !state.user.is_guest ? `<button class="settings-row" data-action="${state.user.push_enabled === false ? 'enable-push' : 'disable-push'}"><span><strong>إشعارات الهاتف والمتصفح</strong><small>${state.user.push_enabled === false ? 'متوقفة · اضغط للتفعيل' : 'مفعّلة للحجوزات والموافقات والدفع · اضغط للإيقاف'}</small></span><b>←</b></button>` : ''}
      <button class="settings-row" data-action="change-password"><span><strong><span class="settings-row-key-icon">${icon('key')}</span>تغيير كلمة المرور</strong><small>حدّث كلمة المرور لحماية حسابك.</small></span><b>←</b></button>
      ${state.user.role === 'provider' ? `<button class="settings-row" data-action="payout-account"><span><strong>الحساب البنكي لاستلام المستحقات</strong><small>${state.data.payoutAccountRequest ? 'تغيير الحساب بانتظار موافقة الإدارة' : state.data.payoutAccount ? `${h(state.data.payoutAccount.bank_name)} · ${h(state.data.payoutAccount.account_number)}` : 'يظهر بعد قبول طلب مقدم الخدمة'}</small></span><b>←</b></button>` : ''}
      ${state.user.is_guest || state.user.role !== 'customer' ? '' : `<button class="settings-row" data-action="refund-account"><span><strong>حساب استرداد المبالغ</strong><small>${state.data.refundAccount ? `${h(state.data.refundAccount.bank_name)} · ${h(state.data.refundAccount.account_number)}` : 'أضف حسابك البنكي لاستلام المبالغ المستردة'}</small></span><b>←</b></button>`}
      <button class="settings-row" data-page="my-bookings"><span><strong>طلباتي</strong><small>الحجوزات وحالة كل طلب</small></span><b>←</b></button>
      <button class="settings-row" data-action="saved-cards"><span><strong>طرق الدفع</strong><small>${paymentText('اختيار البطاقة أو المحفظة أو التحويل التجريبي', 'البطاقة أو التحويل البنكي')}</small></span><b>←</b></button>
      <button class="settings-row" data-page="help"><span><strong>مركز المساعدة</strong><small>شروحات الحجز والدفع والإلغاء</small></span><b>←</b></button>
      <button class="settings-row" data-page="contact"><span><strong>اتصل بنا</strong><small>البريد والهاتف ورسالة إلى فريق الدعم</small></span><b>←</b></button>
      ${state.data?.aboutPage ? '<button class="settings-row" data-page="about"><span><strong>من نحن</strong><small>تعرّف على أنس ورسالتها</small></span><b>←</b></button>' : ''}
      ${legalSettingsRows()}
      <button class="settings-row danger-row" data-action="delete-account"><span><strong>حذف حسابي</strong><small>تعطيل الدخول وإخفاء بيانات الملف</small></span><b>←</b></button>
    </article><article class="panel settings-panel"><h2>التطبيق</h2>
      ${state.user.is_guest ? '<button class="settings-row" data-action="quick-login"><span><strong>تسجيل الدخول</strong><small>الانتقال إلى صفحة الدخول</small></span><b>←</b></button>' : ''}
      <div class="settings-row settings-row-static"><span><strong>الإشعارات داخل التطبيق</strong><small>إظهار التنبيهات عند استخدام أنس</small></span><label class="switch-control"><input type="checkbox" id="customer-notifications" ${preferences.notifications ? 'checked' : ''}><span></span></label></div>
      ${state.user.is_guest ? '' : `<div class="settings-row settings-row-static"><span><strong>استلام العروض عبر واتساب</strong><small>عروض وإعلانات أنس على رقم هاتفك. يمكنك إيقافها في أي وقت.</small></span><label class="switch-control"><input type="checkbox" id="whatsapp-offers" ${state.user.whatsapp_offers ? 'checked' : ''}><span></span></label></div>`}
      <button class="settings-row" data-action="notifications"><span><strong>عرض الإشعارات</strong><small>${number(state.data.notifications.filter((item) => !item.read).length)} غير مقروءة</small></span><b>←</b></button>
      <label class="settings-row settings-row-select"><span><strong>اللغة</strong><small>اختر لغة التطبيق</small></span><select id="customer-language"><option value="ar" ${preferences.language === 'ar' ? 'selected' : ''}>العربية</option><option value="en" ${preferences.language === 'en' ? 'selected' : ''}>English</option></select></label>
      <label class="settings-row settings-row-select"><span><strong>الدولة</strong><small>السوق المفعّل حاليًا: عُمان</small></span><select id="customer-country">${marketOptions}</select></label>
      <button class="settings-row danger-row" data-action="logout"><span><strong>تسجيل الخروج</strong><small>الخروج من حساب أنس على هذا الجهاز</small></span><b>↪</b></button>
    </article></section>`;
}

async function openProviderApplication() {
  if (state.user?.role !== 'customer' || state.user.is_guest) {
    return toast('سجّل الدخول بحساب عميل لتقديم طلب مقدم خدمة.', true);
  }
  const status = await api('/api/customer/provider-application');
  state.providerApplication = status.application;
  state.providerRoleAvailable = status.providerRoleAvailable;
  if (status.providerRoleAvailable || status.application?.status === 'pending') {
    render();
    return toast(status.providerRoleAvailable ? 'حسابك معتمد كمقدم خدمة.' : 'طلبك قيد المراجعة بالفعل.');
  }
  openDialog({
    title: 'طلب الانضمام كمقدم خدمة',
    eyebrow: 'يُحفظ طلبك على حسابك الحالي',
    body: `<p class="help-text">لن تحتاج إلى إنشاء حساب جديد، وستبقى حجوزاتك محفوظة. تراجع الإدارة بياناتك قبل أن تتمكن من عرض خدماتك.</p>${providerRegistrationFields('provider-application').replace('data-provider-fields hidden', 'data-provider-fields')}`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال الطلب', className: 'button-primary', submit: true, action: 'submit' }],
    wide: true,
    onSubmit: async (form) => {
      const result = await api('/api/customer/provider-application', { method: 'POST', body: { application: Object.fromEntries(form.entries()) } });
      state.providerApplication = result.application;
      closeDialog();
      render();
      toast('تم إرسال طلبك إلى الإدارة، ويمكنك متابعة حالته من الإعدادات.');
    },
  });
  setupCommercialRecordField('provider-application');
}

async function openOwnerApplication() {
  if (state.user?.role !== 'customer' || state.user.is_guest) {
    return toast('سجّل الدخول بحساب عميل لتقديم طلب صاحب قاعة.', true);
  }
  const status = await api('/api/customer/owner-application');
  state.ownerApplication = status.application;
  state.ownerApplicationImageCount = status.imageCount || 0;
  state.ownerRoleAvailable = status.ownerRoleAvailable;
  if (status.ownerRoleAvailable) state.user.roles = [...new Set([...(state.user.roles || []), 'owner'])];
  if (status.application?.status === 'pending') {
    render();
    return toast('طلبك قيد المراجعة بالفعل.');
  }
  if (status.ownerRoleAvailable) {
    render();
    return toast('تمت الموافقة على طلبك؛ يمكنك الانتقال إلى مساحة صاحب القاعة.');
  }
  const fields = ownerRegistrationFields('owner-application').replace('data-owner-fields hidden', 'data-owner-fields');
  openDialog({
    title: 'طلب الانضمام كصاحب قاعة',
    eyebrow: 'يُحفظ طلبك على حسابك الحالي',
    body: `<p class="help-text">لن تحتاج إلى إنشاء حساب جديد، وستبقى حجوزاتك ومعلومات العميل محفوظة. سيراجع المدير بيانات القاعة قبل منح صلاحية المالك.</p>${fields}`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال الطلب', className: 'button-primary', submit: true, action: 'submit' }],
    wide: true,
    onSubmit: async (form) => {
      const application = Object.fromEntries(form.entries());
      delete application.venue_images;
      application.policy_answers = takePolicyAnswers(application);
      application.images = await ownerApplicationImages(form.getAll('venue_images'));
      await api('/api/customer/owner-application', { method: 'POST', body: { application } });
      const status = await api('/api/customer/owner-application');
      state.ownerApplication = status.application;
      state.ownerApplicationImageCount = status.imageCount || 0;
      state.ownerRoleAvailable = false;
      closeDialog();
      render();
      toast('تم إرسال طلبك إلى الإدارة، ويمكنك متابعة حالته من الإعدادات.');
    },
  });
  window.setTimeout(() => {
    const ownerFields = document.querySelector('#owner-application-owner-registration-fields');
    if (!ownerFields) return;
    ownerFields.hidden = false;
    ownerFields.querySelectorAll('input,select,textarea').forEach((field) => { field.disabled = false; });
    setupOwnerLocationFields('owner-application');
    initializeVenueMapPicker({ city: ownerFields.querySelector('[name="city"]')?.value || '' }, 'owner-application', true);
  });
}

function openOwnerApplicationImages() {
  if (state.user?.role !== 'customer' || state.ownerApplication?.status !== 'pending') {
    return toast('لا يوجد طلب قيد المراجعة لإرفاق الصور به.', true);
  }
  const remaining = Math.max(0, 8 - state.ownerApplicationImageCount);
  if (!remaining) return toast('وصل طلبك إلى الحد الأقصى للصور.', true);
  openDialog({
    title: 'إضافة صور القاعة إلى الطلب',
    body: `<p class="help-text">أرفق حتى ${number(remaining)} صورًا أخرى. ستظهر صور الطلب في لوحة المدير ضمن التفاصيل.</p><label class="form-field"><span>صور القاعة <b>*</b></span><input name="venue_images" type="file" accept="image/jpeg,image/png,image/webp" multiple required /><small class="help-text">JPEG أو PNG أو WebP، حتى 2 ميغابايت للصورة.</small></label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'رفع الصور', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const images = await ownerApplicationImages(form.getAll('venue_images'));
      if (!images.length) throw new Error('اختر صورة واحدة على الأقل للرفع.');
      if (images.length > remaining) throw new Error(`يمكنك رفع ${number(remaining)} صور إضافية فقط.`);
      await api('/api/customer/owner-application/images', { method: 'POST', body: { images } });
      const status = await api('/api/customer/owner-application');
      state.ownerApplication = status.application;
      state.ownerApplicationImageCount = status.imageCount || 0;
      closeDialog();
      render();
      toast('أُضيفت صور القاعة إلى طلبك.');
    },
  });
}

async function loadOwnerReport() {
  const filters = { ...state.ownerReportFilters };
  const report = { userId: state.user.id, loading: true, error: '', filters, page: state.ownerReportPage };
  state.ownerReport = report;
  if (['owner-home', 'owner-payments'].includes(state.page)) render();
  const params = new URLSearchParams({ page: String(report.page) });
  if (filters.venueId) params.set('venue_id', filters.venueId);
  if (filters.start) params.set('start', filters.start);
  if (filters.end) params.set('end', filters.end);
  try {
    const result = await api(`/api/owner/report?${params}`);
    if (state.ownerReport !== report || state.user?.id !== report.userId) return;
    Object.assign(report, result);
  } catch (error) {
    if (state.ownerReport !== report || state.user?.id !== report.userId) return;
    report.error = error.message;
  }
  report.loading = false;
  if (['owner-home', 'owner-payments'].includes(state.page)) render();
}

function ownerReportFilters() {
  const { venueId, start, end } = state.ownerReportFilters;
  const venues = ownerVenues();
  return `<form id="owner-report-filters" class="panel owner-report-filters">
    <label class="form-field"><span>القاعة</span><select name="venue_id"><option value="">كل القاعات</option>${venues.map((venue) => `<option value="${h(venue.id)}"${venue.id === venueId ? ' selected' : ''}>${h(venue.name)}</option>`).join('')}</select></label>
    <label class="form-field"><span>تاريخ المناسبة من</span><input type="date" name="start" value="${h(start)}" /></label>
    <label class="form-field"><span>تاريخ المناسبة إلى</span><input type="date" name="end" value="${h(end)}" /></label>
    <button class="button button-primary" type="submit">تطبيق الفلاتر</button><button class="button button-soft" type="button" data-action="owner-report-clear">مسح الفلاتر</button>
  </form>`;
}

function ownerReportContent() {
  const report = state.ownerReport;
  if (!report || report.userId !== state.user.id || report.loading) return '<div class="panel calendar-status" role="status">جارٍ تحميل التقرير...</div>';
  if (report.error) return `<div class="panel calendar-status" role="alert">${h(report.error)} <button class="action-button" data-action="owner-report-retry">إعادة المحاولة</button></div>`;
  return '';
}

function ownerReportMoney(currencies, field) {
  return currencies.map((row) => money(row[field], row.currency)).join('<br>') || '—';
}

function ownerEarnedMoney(venueId) {
  const totals = new Map();
  for (const balance of state.data.payoutBalances || []) {
    if (venueId && balance.venue_id !== venueId) continue;
    totals.set(balance.currency, (totals.get(balance.currency) || 0) + Number(balance.earned));
  }
  return [...totals].map(([currency, earned]) => money(earned, currency)).join('<br>') || '—';
}

function ownerMetric(title, value, iconName, tone = 'green', note = '') {
  return `<article class="metric-card owner-metric"><div class="metric-top"><span class="metric-title">${title}</span><span class="metric-icon ${tone}">${icon(iconName)}</span></div><div class="metric-value">${value}</div>${note ? `<div class="owner-metric-note">${note}</div>` : ''}</article>`;
}

function ownerRescheduleAttention(count) {
  if (!count) return '';
  return `<section class="owner-attention" role="status"><span class="owner-attention-icon">${icon('calendar')}</span><div><strong>${count === 1 ? 'لديك طلب تغيير موعد ينتظر قرارك' : `لديك ${number(count)} طلبات تغيير موعد تنتظر قرارك`}</strong><small>التاريخ الجديد محجوز للعميل حتى ترد بالموافقة أو الرفض.</small></div><button class="button button-primary button-small" data-page="owner-bookings">مراجعة الطلبات</button></section>`;
}

function ownerAttention(pending) {
  if (!pending) return `<section class="owner-attention calm" role="status"><span class="owner-attention-icon">${icon('check')}</span><div><strong>لا توجد طلبات تنتظر قرارك</strong><small>سنُظهر هنا أي طلب حجز جديد يحتاج موافقتك.</small></div></section>`;
  return `<section class="owner-attention" role="status"><span class="owner-attention-icon">${icon('clock')}</span><div><strong>لديك ${number(pending)} ${pending === 1 ? 'طلب ينتظر' : 'طلبات تنتظر'} قرارك</strong><small>راجع الطلبات وردّ عليها قبل أن يختار العميل قاعة أخرى.</small></div><button class="button button-primary button-small" data-page="owner-bookings">مراجعة الطلبات</button></section>`;
}

function ownerFinanceSummary(report) {
  const rows = report.currencies.length ? report.currencies : [{ currency: 'OMR', gross: 0, commission: 0, estimated_net: 0 }];
  const lines = rows.map((row) => `<div class="owner-finance-lines">
      <div><span>إجمالي المبالغ المدفوعة</span><strong>${money(row.gross, row.currency)}</strong></div>
      <div><span>عمولة الإدارة</span><strong class="minus">− ${money(row.commission, row.currency)}</strong></div>
      <div class="total"><span>صافي الحجوزات التقديري</span><strong>${money(row.estimated_net, row.currency)}</strong></div>
    </div>`).join('');
  return `<article class="panel"><div class="panel-header"><div class="panel-heading"><h2>ملخص المالية</h2><p>للحجوزات المؤكدة والمدفوعة ضمن الفلاتر</p></div><button class="panel-link" data-page="owner-payments">التفاصيل ←</button></div>${lines}<p class="owner-finance-note">الصافي تقديري قبل التحويلات، ولا يمثل رصيد التحويل.</p></article>`;
}

function ownerVenueList(venues) {
  const items = venues.slice(0, 5).map((venue) => {
    const location = [venue.area, venue.city, venue.governorate].filter(Boolean).join('، ');
    const thumb = venue.image ? `<img src="${h(venue.image)}" alt="" loading="lazy" />` : icon('building');
    return `<li><span class="owner-venue-thumb">${thumb}</span><span class="owner-venue-text"><strong>${h(venue.name)}</strong><small>${h(location)}</small></span>${pill(venue.status)}</li>`;
  }).join('');
  const more = venues.length > 5 ? `<p class="owner-finance-note">و${number(venues.length - 5)} قاعات أخرى.</p>` : '';
  return `<article class="panel"><div class="panel-header"><div class="panel-heading"><h2>قاعاتك</h2><p>${number(venues.length)} ${venues.length === 1 ? 'قاعة' : 'قاعات'} مرتبطة بحسابك</p></div><button class="panel-link" data-page="owner-venues">إدارة القاعات ←</button></div>${items ? `<ul class="owner-venue-list">${items}</ul>${more}` : '<div class="empty-state"><strong>أضف أول قاعة لحسابك</strong><p>من صفحة إدارة القاعات.</p></div>'}</article>`;
}

function renderOwnerDashboard() {
  const report = state.ownerReport;
  const status = ownerReportContent();
  const venues = ownerVenues();
  const selectedVenues = state.ownerReportFilters.venueId ? venues.filter((venue) => venue.id === state.ownerReportFilters.venueId) : venues;
  const contents = status || `${ownerRescheduleAttention(Number(report.counts.reschedules) || 0)}${ownerAttention(Number(report.counts.pending) || 0)}
    <section class="metrics-grid owner-metrics">${ownerMetric('طلبات تنتظر قرارك', number(report.counts.pending), 'clock', 'blue')}${ownerMetric('حجوزات مؤكدة ومدفوعة', number(report.counts.confirmed_paid), 'bookings')}${ownerMetric('إجمالي المبالغ المدفوعة', report.currencies.length ? ownerReportMoney(report.currencies, 'gross') : money(0), 'wallet', 'rose')}${ownerMetric('مستحقاتك بعد الخصم', ownerEarnedMoney(report.filters.venueId), 'wallet', 'gold', 'لكل الوقت، ولا تتأثر بفلاتر التاريخ')}</section>
    <section class="dashboard-grid owner-dashboard-grid"><article class="panel"><div class="panel-header"><div class="panel-heading"><h2>أحدث طلبات الحجز</h2><p>آخر خمسة طلبات مطابقة للفلاتر</p></div><button class="panel-link" data-page="owner-bookings">كل الطلبات ←</button></div>${bookingsTable(report.bookings.slice(0, 5))}</article><div class="owner-side">${ownerFinanceSummary(report)}${ownerVenueList(selectedVenues)}</div></section>`;
  return `${heading('مساحة صاحب القاعه', `أهلًا، ${h(state.user.name)} 👋`, 'نظرة سريعة على طلباتك وقاعاتك ومستحقاتك.', '<button class="button button-soft" data-page="owner-calendar">▦ التقويم</button><button class="button button-primary" data-page="owner-venues">إدارة القاعات</button>')}${ownerReportFilters()}${contents}`;
}

function commissionRateForVenue(venueId) {
  const venue = state.data.venues.find((item) => item.id === venueId);
  return Number(venue?.commission_rate ?? 10);
}

function commissionRateForBooking(booking) {
  return Number(booking.commission_rate ?? commissionRateForVenue(booking.venue_id));
}

function rentalAmount(booking) {
  return Number(booking.total) - Number(booking.rental_refund || 0);
}

function ownerCalendarDate() {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + state.monthOffset);
  return date;
}

async function loadOwnerCalendar() {
  const date = ownerCalendarDate();
  const month = `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  const calendar = { month, userId: state.user.id, loading: true, error: '', bookings: [], blockedDates: [] };
  state.ownerCalendar = calendar;
  if (state.page === 'owner-calendar') render();
  try {
    const result = await api(`/api/owner/calendar?month=${encodeURIComponent(month)}`);
    if (state.ownerCalendar !== calendar || state.user?.id !== calendar.userId) return;
    calendar.bookings = result.bookings;
    calendar.blockedDates = result.blockedDates;
  } catch (error) {
    if (state.ownerCalendar !== calendar || state.user?.id !== calendar.userId) return;
    calendar.error = error.message;
  }
  calendar.loading = false;
  if (state.page === 'owner-calendar') render();
}

function renderOwnerCalendar() {
  const date = ownerCalendarDate();
  const year = date.getFullYear(), month = date.getMonth();
  const monthLabel = new Intl.DateTimeFormat(window.onsI18n.getLocale(), { month: 'long', year: 'numeric' }).format(date);
  const calendar = state.ownerCalendar;
  const expectedMonth = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}`;
  const ready = calendar && calendar.userId === state.user.id && calendar.month === expectedMonth && !calendar.loading && !calendar.error;
  const days = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const cells = days.map((day) => `<div class="calendar-day calendar-day-name">${day}</div>`);
  const firstDay = new Date(year, month, 1).getDay();
  for (let index = 0; index < firstDay; index++) cells.push('<div class="calendar-day"></div>');
  const count = new Date(year, month + 1, 0).getDate();
  for (let day = 1; day <= count; day++) {
    const dayDate = new Date(year, month, day);
    const inputDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const bookings = ready ? calendar.bookings.filter((item) => item.date === inputDate) : [];
    const blockedDates = ready ? calendar.blockedDates.filter((item) => item.date === inputDate) : [];
    const today = dayDate.toDateString() === new Date().toDateString();
    cells.push(`<div class="calendar-day"><span class="calendar-number${today ? ' today' : ''}">${number(day)}</span>${blockedDates.map((item) => `<div class="calendar-event blocked${item.reason ? ` reason-${h(item.reason)}` : ''}"${item.note ? ` title="${h(item.note)}"` : ''}><span>${h(blockedReasonLabel(item.reason))}</span>: ${h(item.venue)}</div>`).join('')}${bookings.map((item) => `<button class="calendar-event${item.status === 'pending' ? ' pending' : ''}" data-action="booking-details" data-id="${h(item.id)}">${h(item.venue)} — ${h(item.customer)}</button>`).join('')}</div>`);
  }
  const status = calendar?.error && calendar.userId === state.user.id && calendar.month === expectedMonth
    ? `<div class="calendar-status" role="alert">${h(calendar.error)} <button class="action-button" data-action="calendar-retry">إعادة المحاولة</button></div>`
    : !ready ? '<div class="calendar-status" role="status">جارٍ تحميل التقويم...</div>' : '';
  return `${heading('جدول أعمالك', 'التقويم والمواعيد', 'تعرض هذه الصفحة حجوزات قاعات حسابك من قاعدة البيانات.', '<button class="button button-soft" data-action="calendar-availability">إدارة تواريخ القاعات</button>')}<article class="panel"><div class="calendar-toolbar"><div class="calendar-month-controls"><button class="action-button" data-action="month-prev" aria-label="الشهر السابق">›</button><button class="action-button" data-action="month-next" aria-label="الشهر التالي">‹</button><strong>${monthLabel}</strong></div><span class="kpi-inline"><i class="legend-dot"></i> <span>حجز</span></span></div>${status}<div class="owner-calendar-scroll"><div class="calendar-grid">${cells.join('')}</div></div></article>`;
}

function renderPayments() {
  const paid = state.data.bookings.filter((booking) => booking.payment_status === 'paid');
  const gross = paid.reduce((sum, item) => sum + item.total, 0);
  const platformCommission = paid.reduce((sum, item) => {
    return sum + rentalAmount(item) * commissionRateForBooking(item) / 100;
  }, 0);
  return `${heading('متابعة المعاملات', 'المدفوعات والتسويات', paymentText('المعاملات المؤكدة من الخادم فقط. وضع الدفع الحالي تجريبي ولا يخصم أموالًا.', 'المعاملات المؤكدة من الخادم فقط.')) }<section class="metrics-grid">${metric('الدفعات المتحقَّق منها', number(paid.length), '◈')}${metric('إجمالي المبالغ', money(gross), 'ر.ع.')}${metric('عمولات المنصة', money(platformCommission), 'ر.ع.', 'حسب نسبة كل قاعة', 'gold')}${metric('مزود الدفع', 'محلي', '✓', 'وضع اختبار', 'blue')}</section><article class="panel"><div class="panel-header"><div class="panel-heading"><h2>سجل المعاملات</h2><p>تُحسب العمولة وفق النسبة المحددة للقاعة</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>الحجز</th><th>العميل</th><th>القاعة</th><th>المبلغ</th><th>مرجع الاختبار</th><th>الدفع</th></tr></thead><tbody>${state.data.bookings.map((item) => `<tr><td dir="ltr">${h(item.id)}</td><td>${h(item.customer)}</td><td>${h(item.venue)}</td><td>${money(item.total, item.currency)}</td><td dir="ltr">${h(item.provider_reference || '—')}</td><td>${pill(item.payment_status)}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty-state"><strong>لا توجد معاملات بعد</strong></div></td></tr>'}</tbody></table></div></article>`;
}

function renderPaymentGateways() {
  const gateways = state.data.paymentGateways || [];
  const providerLabels = { thawani: 'ثواني باي', custom: 'مزوّد مخصّص' };
  const rows = gateways.map((gateway) => `<div class="payment-gateway-row">
    <div class="payment-gateway-info"><strong>${h(gateway.name)}</strong><span>${providerLabels[gateway.provider] || h(gateway.provider)}</span><span class="gateway-state ${gateway.active ? 'active' : 'inactive'}">${gateway.active ? 'مفعّلة بالقائمة' : 'متوقفة بالقائمة'}</span></div>
    <div class="payment-gateway-actions"><button class="button button-soft button-small" type="button" data-action="edit-payment-gateway" data-id="${h(gateway.id)}">تعديل</button><button class="button button-soft button-small" type="button" data-action="toggle-payment-gateway" data-id="${h(gateway.id)}" data-active="${!gateway.active}">${gateway.active ? 'إيقاف' : 'تفعيل'}</button><button class="button button-danger button-small" type="button" data-action="delete-payment-gateway" data-id="${h(gateway.id)}">حذف</button></div>
  </div>`).join('');
  return `${heading('إعدادات المنصة', 'بوابات الدفع', 'أضف تعريفات مزوّدي الدفع وأدر حالتها من لوحة الإدارة.', '<span class="payment-gateway-secret-note">المفاتيح السرية تُحفظ في إعدادات الخادم فقط.</span>')}
    <section class="panel payment-gateway-manager">
      <div class="payment-gateway-warning"><strong>تنبيه:</strong> إدارة السجلات هنا لا تفعّل التحصيل المالي تلقائيًا. يلزم إعداد مفاتيح المزوّد على الخادم وتنفيذ تكامله قبل استقبال مدفوعات حقيقية.</div>
      <form id="payment-gateway-form" class="payment-gateway-form">
        <label class="form-field"><span>اسم البوابة</span><input name="name" maxlength="80" minlength="2" placeholder="مثال: ثواني باي" required /></label>
        <label class="form-field"><span>نوع المزوّد</span><select name="provider" required><option value="thawani">ثواني باي</option><option value="custom">مزوّد مخصّص</option></select></label>
        <button class="button button-primary" type="submit">إضافة بوابة</button>
      </form>
      <div class="payment-gateway-list">${rows || '<div class="empty-state"><span>◈</span><strong>لا توجد بوابات دفع مسجّلة</strong><p>أضف مزوّدًا لبدء إدارة تعريفه.</p></div>'}</div>
    </section>`;
}

function openPaymentGatewayEditor(gateway) {
  if (state.user?.role !== 'admin') return toast('إدارة بوابات الدفع متاحة للإدارة فقط.', true);
  openDialog({
    title: 'تعديل بوابة الدفع',
    eyebrow: 'المفاتيح السرية تبقى في إعدادات الخادم',
    body: `<label class="form-field"><span>اسم البوابة <b>*</b></span><input name="name" minlength="2" maxlength="80" required value="${h(gateway.name)}" /></label>
      <label class="form-field"><span>نوع المزوّد <b>*</b></span><select name="provider" required><option value="thawani" ${gateway.provider === 'thawani' ? 'selected' : ''}>ثواني باي</option><option value="custom" ${gateway.provider === 'custom' ? 'selected' : ''}>مزوّد مخصّص</option></select></label>
      <label class="checkbox-field"><input name="active" type="checkbox" ${gateway.active ? 'checked' : ''} /><span>مفعّلة في قائمة الإدارة</span></label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ التعديلات', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const result = await api('/api/payment-gateways', {
        method: 'PATCH',
        body: {
          id: gateway.id,
          name: String(form.get('name') || '').trim(),
          provider: String(form.get('provider') || ''),
          active: form.has('active'),
        },
      });
      state.data.paymentGateways = result.paymentGateways;
      closeDialog();
      render();
      toast(`حُدّثت بوابة الدفع «${String(form.get('name') || '').trim()}».`);
    },
  });
}

function renderOwnerPayouts() {
  const balances = state.data.payoutBalances || [];
  const payouts = state.data.ownerPayouts || [];
  const rows = balances.map((item) => `<tr>
    <td>${h(item.venue)}</td><td>${h(item.owner)}</td>
    <td>${h(item.bank_name)}<br><small>${h(item.bank_account_name)}</small><br><span dir="ltr">${h(item.bank_iban)}</span></td>
    <td>${money(item.earned, item.currency)}</td><td>${money(item.transferred, item.currency)}</td>
    <td><strong>${money(item.remaining, item.currency)}</strong></td>
    <td>${item.remaining > 0 && item.bank_iban && item.bank_name && item.bank_account_name
      ? `<button class="button button-primary button-small" data-action="record-owner-payout" data-id="${h(item.venue_id)}">تسجيل تحويل</button>`
      : item.remaining > 0 ? '<small>بيانات الحساب ناقصة</small>' : '—'}</td>
  </tr>`).join('');
  const payoutRows = payouts.map((item) => `<tr>
    <td>${h(item.venue)}</td><td>${h(item.owner)}</td><td>${dateLabel(item.transfer_date)}</td>
    <td>${money(item.amount, item.currency)}</td><td dir="ltr">${h(item.reference)}</td>
  </tr>`).join('');
  return `${heading('التسويات اليدوية', 'تحويلات أصحاب القاعات', 'سجّل التحويل بعد تنفيذه عبر البنك؛ هذا السجل لا ينفّذ تحويلًا ماليًا.') }
    <article class="panel"><div class="panel-header"><div class="panel-heading"><h2>المستحقات حسب القاعة</h2><p>صافي الحجوزات المدفوعة والمؤكدة بعد العمولة، مطروحًا منه التحويلات المسجلة</p></div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>القاعة</th><th>صاحب القاعة</th><th>بيانات المستفيد</th><th>صافي مستحق</th><th>محوّل</th><th>متبقٍ</th><th>الإجراء</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7"><div class="empty-state"><strong>لا توجد مستحقات لقاعات مرتبطة بأصحابها</strong></div></td></tr>'}</tbody></table></div></article>
    <article class="panel" style="margin-top:14px"><div class="panel-header"><div class="panel-heading"><h2>سجل التحويلات</h2><p>التحويلات اليدوية التي وثقتها الإدارة</p></div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>القاعة</th><th>صاحب القاعة</th><th>تاريخ التحويل</th><th>المبلغ</th><th>المرجع البنكي</th></tr></thead>
      <tbody>${payoutRows || '<tr><td colspan="5"><div class="empty-state"><strong>لم تُسجل تحويلات بعد</strong></div></td></tr>'}</tbody></table></div></article>`;
}

function openOwnerPayoutDialog(balance) {
  if (state.user?.role !== 'admin') return toast('تسجيل التحويلات متاح للإدارة فقط.', true);
  if (!balance || balance.remaining <= 0 || !balance.bank_iban || !balance.bank_name || !balance.bank_account_name) return toast('لا يوجد مبلغ متاح للتحويل أو بيانات الحساب البنكي ناقصة.', true);
  openDialog({
    title: 'تسجيل تحويل منفّذ',
    eyebrow: `${balance.venue} · ${balance.owner}`,
    body: `<div class="bank-account-card"><strong>بيانات المستفيد</strong><dl><div><dt>البنك</dt><dd>${h(balance.bank_name)}</dd></div><div><dt>اسم صاحب الحساب</dt><dd>${h(balance.bank_account_name)}</dd></div><div><dt>IBAN</dt><dd dir="ltr">${h(balance.bank_iban)}</dd></div></dl></div>
      <div class="form-grid">${renderFormField('مبلغ التحويل', 'amount', balance.remaining.toFixed(2), { type: 'number', min: 0.01, max: balance.remaining, step: 0.01 })}
      ${renderFormField('تاريخ التحويل', 'transfer_date', localFutureDate(0), { type: 'date', max: localFutureDate(0) })}
      ${renderFormField('المرجع البنكي', 'reference', '', { max: 100 })}
      <p class="help-text form-field full">نفّذي التحويل من البنك أولًا. الحفظ هنا يوثّق العملية فقط ولا يرسل أموالًا.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'تسجيل التحويل', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api('/api/owner-payouts', {
        method: 'POST',
        body: {
          venue_id: balance.venue_id,
          amount: Number(form.get('amount')),
          transfer_date: String(form.get('transfer_date') || ''),
          reference: String(form.get('reference') || '').trim(),
        },
      });
      closeDialog();
      await refresh({ keepPage: true, message: 'سُجل التحويل اليدوي، وحُدّث الرصيد المتبقي.' });
    },
  });
}

function renderOwnerReviews() {
  const reviews = state.data.bookings
    .filter((booking) => booking.owner_id === state.user.id && booking.rating)
    .sort((a, b) => String(b.reviewed_at || '').localeCompare(String(a.reviewed_at || '')));
  const average = reviews.length
    ? reviews.reduce((sum, item) => sum + Number(item.rating), 0) / reviews.length
    : 0;
  const venueAverages = state.data.venues
    .filter((venue) => venue.owner_id === state.user.id)
    .map((venue) => {
      const venueReviews = reviews.filter((item) => item.venue_id === venue.id);
      const venueAverage = venueReviews.length
        ? venueReviews.reduce((sum, item) => sum + Number(item.rating), 0) / venueReviews.length
        : 0;
      return `<div class="market-stat"><span>${h(venue.name)}</span><strong>${number(venueAverage)} / ٥</strong><small>${number(venueReviews.length)} تقييمًا</small></div>`;
    }).join('');
  const cards = reviews.map((booking) => `
    <article class="panel owner-review-card">
      <div class="panel-header">
        <div class="panel-heading">
          <h2>${h(booking.venue)}</h2>
          <p>${h(booking.customer)} · حجز ${h(booking.id)}</p>
        </div>
        <span class="owner-review-score">★ ${number(booking.rating)} / ٥</span>
      </div>
      ${reviewCriteriaMarkup(booking.review_criteria)}
      ${booking.review ? `<p class="owner-review-message">${h(booking.review)}</p>` : '<p class="help-text">لم يكتب العميل تعليقًا.</p>'}
      <small class="owner-review-date">${booking.reviewed_at ? dateLabel(booking.reviewed_at.slice(0, 10)) : 'تاريخ غير متوفر'}</small>
    </article>
  `).join('');
  return `${heading('تقييمات قاعاتك', 'التقييمات', 'تقرأ تقييمات العملاء وتفاصيلها لكل حجز.')}<section class="market-summary"><div class="market-stat"><span>متوسط التقييمات</span><strong>${number(average)} / ٥</strong><small>من ${number(reviews.length)} تقييمًا</small></div>${venueAverages}</section>${cards || '<article class="panel empty-state"><span>☆</span><strong>لا توجد تقييمات بعد</strong><p>ستظهر تقييمات الحجوزات المؤكدة والمدفوعة هنا.</p></article>'}`;
}

const PACKAGE_PLACEMENTS = { search_top: 'أعلى نتائج البحث', search_inline: 'ضمن نتائج البحث', offers: 'قسم العروض', services_top: 'أعلى صفحة خدمات المناسبات' };
const PACKAGE_ORDER_STATES = {
  awaiting_payment: 'بانتظار الدفع', active: 'مفعّلة', cancelled: 'ملغاة', rejected: 'مرفوضة',
};

function packageOrderState(order) {
  if (order.status === 'awaiting_payment' && order.payment_status === 'pending_review') return 'الإيصال قيد مراجعة الإدارة';
  if (order.status === 'active' && order.kind !== 'registration') {
    const today = state.data.packageSettings?.today || localFutureDate(0);
    if (order.ends_on < today) return 'انتهت';
    if (order.starts_on > today) return `تبدأ ${order.starts_on}`;
    return 'تعمل الآن';
  }
  return PACKAGE_ORDER_STATES[order.status] || order.status;
}

const FULL_DATE = { day: 'numeric', month: 'short', year: 'numeric' };

/** Ads, subscriptions and the registration fee, bought from the owner's or provider's own workspace. */
function renderPartnerPackages() {
  const settings = state.data.packageSettings || {};
  const catalog = state.data.ownerPackages || [];
  const orders = state.data.packageOrders || [];
  const owner = state.user.role === 'owner';
  const today = settings.today || localFutureDate(0);
  const registration = settings.registration_due
    ? `<article class="panel package-registration"><div><h2>رسوم التسجيل</h2>
        <p>${settings.registration_days > 0 ? `صالحة ${number(settings.registration_days)} يومًا، وتلزم قبل` : 'تُدفع مرة واحدة قبل'} ${owner ? 'نشر قاعة' : 'تفعيل خدمة'}.</p></div>
        <strong class="package-price">${money(settings.registration_fee)}</strong>
        <button class="button button-primary" type="button" data-action="pay-registration">دفع رسوم التسجيل</button></article>` : '';
  const offer = (item) => `<article class="package-offer">
      <span class="package-kind">${item.kind === 'ad' ? 'إعلان' : 'اشتراك'}</span>
      <h3>${h(item.name)}</h3>
      <p>${item.kind === 'ad' ? `يظهر في ${h(PACKAGE_PLACEMENTS[item.placement] || item.placement)}` : owner ? 'تظهر قاعتك ضمن «قاعات مميزة» وتتقدم في نتائج البحث' : 'تظهر خدمتك «مميزة» ويتقدم اسمك في قائمة مقدمي الخدمات'}</p>
      ${item.description ? `<p class="help-text">${h(item.description)}</p>` : ''}
      <div class="package-offer-foot"><span><strong class="package-price">${money(item.price)}</strong><small>لمدة ${number(item.duration_days)} يوم</small></span>
        <button class="button button-primary button-small" type="button" data-action="order-package" data-id="${h(item.id)}">اطلب الباقة</button></div>
    </article>`;
  const offers = (items, empty) => (items.length
    ? `<div class="package-offers">${items.map(offer).join('')}</div>` : `<p class="help-text">${empty}</p>`);
  const tone = (order) => {
    if (order.status === 'active' && order.ends_on && order.ends_on < today) return 'muted';
    if (order.status === 'active') return 'ok';
    if (order.status === 'awaiting_payment') return 'warn';
    return 'muted';
  };
  const period = (order) => (order.starts_on && order.ends_on
    ? `من ${dateLabel(order.starts_on, FULL_DATE)} إلى ${dateLabel(order.ends_on, FULL_DATE)}` : order.status === 'active' && order.kind === 'registration' ? 'دائمة' : '');
  const orderCard = (order) => {
    const payable = order.status === 'awaiting_payment' && order.payment_status === 'unpaid';
    const pictureEditable = order.kind === 'ad' && (order.status === 'awaiting_payment' || (order.status === 'active' && order.ends_on >= today));
    const actions = [
      payable ? `<button class="button button-primary button-small" type="button" data-action="pay-package-order" data-id="${h(order.id)}">ادفع</button>` : '',
      order.can_renew ? `<button class="button button-primary button-small" type="button" data-action="renew-package-order" data-id="${h(order.id)}">جدّد</button>` : '',
      pictureEditable ? `<button class="button button-soft button-small" type="button" data-action="package-ad-image" data-id="${h(order.id)}">${order.image_path ? 'تغيير الصورة' : 'إضافة صورة'}</button>` : '',
      payable ? `<button class="button button-soft button-small" type="button" data-action="cancel-package-order" data-id="${h(order.id)}">إلغاء الطلب</button>` : '',
    ].filter(Boolean).join('');
    const details = [order.venue_name || order.service_name ? h(order.venue_name || order.service_name) : '', order.kind === 'ad' && order.title ? `«${h(order.title)}»` : '', period(order)].filter(Boolean).join(' · ');
    return `<article class="package-order">
      ${order.kind === 'ad' ? (order.image_path ? `<img class="package-order-picture" src="${h(order.image_path)}" alt="" />` : '<span class="package-order-picture package-order-placeholder">بدون صورة</span>') : ''}
      <div class="package-order-body">
        <div class="package-order-head"><strong>${h(order.kind === 'registration' ? 'رسوم التسجيل' : order.package_name)}</strong>
          <span class="package-state ${tone(order)}">${h(packageOrderState(order))}</span>${order.renews_order_id ? '<span class="package-state muted">تجديد</span>' : ''}</div>
        ${details ? `<p>${details}</p>` : ''}
        <p class="package-order-amount">${money(order.price, order.currency)}</p>
        ${order.review_reason && order.payment_status !== 'waived' ? `<p class="package-order-note">${h(order.review_reason)}</p>` : ''}
        ${actions ? `<div class="package-order-actions">${actions}</div>` : ''}
      </div></article>`;
  };
  return `${heading(owner ? 'لأصحاب القاعات' : 'لمقدمي الخدمات', owner ? 'الباقات والإعلانات' : 'الباقات والرسوم',
    'الدفع بالبطاقة يفعّل الباقة فورًا، والتحويل البنكي بعد مراجعة الإدارة للإيصال.')}
    ${registration}
    <article class="panel package-section"><h2>الإعلانات المدفوعة</h2><p class="help-text">${owner ? 'اعرض قاعتك في مكان بارز للعملاء طوال مدة الباقة.' : 'اعرض خدمتك في أعلى صفحة خدمات المناسبات طوال مدة الباقة.'}</p>
      ${offers(catalog.filter((item) => item.kind === 'ad'), 'لا توجد باقات إعلانات متاحة حاليًا.')}</article>
    <article class="panel package-section"><h2>الاشتراكات</h2><p class="help-text">${owner ? 'تمييز قاعتك وترتيب أعلى في نتائج البحث.' : 'تمييز خدمتك وتقديم اسمك على باقي مقدمي الخدمات.'}</p>
      ${offers(catalog.filter((item) => item.kind === 'subscription'), 'لا توجد اشتراكات متاحة حاليًا.')}</article>
    <article class="panel package-section"><h2>طلباتي</h2>
      ${orders.length ? `<div class="package-orders">${orders.map(orderCard).join('')}</div>` : '<p class="help-text">لم تطلب أي باقة بعد.</p>'}
      <p class="help-text">يظهر زر «جدّد» خلال آخر 30 يومًا من المدة، ويبدأ التجديد في اليوم التالي لانتهائها.</p></article>
    <article class="panel settings-panel"><div class="settings-row settings-row-static"><span><strong>استلام العروض عبر واتساب</strong><small>عروض وإعلانات أنس على رقم هاتفك. يمكنك إيقافها في أي وقت.</small></span><label class="switch-control"><input type="checkbox" id="whatsapp-offers" ${state.user.whatsapp_offers ? 'checked' : ''}><span></span></label></div></article>`;
}

function openPackageOrder(packageId) {
  const item = (state.data.ownerPackages || []).find((entry) => entry.id === packageId);
  if (!item) return toast('الباقة لم تعد متاحة.', true);
  // An owner buys a package for a published venue, a provider for a running service.
  const provider = state.user.role === 'provider';
  const venues = provider
    ? (state.data.providerServices || []).filter((service) => service.provider_id === state.user.id && service.active)
    : state.data.venues.filter((venue) => venue.owner_id === state.user.id && venue.status === 'active');
  if (!venues.length) return toast(provider ? 'يمكن طلب الباقات لخدمة مفعّلة فقط.' : 'يمكن طلب الباقات لقاعة منشورة فقط.', true);
  openDialog({
    title: item.name,
    eyebrow: `${money(item.price)} · ${number(item.duration_days)} يوم`,
    body: `<label class="form-field"><span>${provider ? 'الخدمة' : 'القاعة'} <b>*</b></span><select name="venue_id" required>${venues.map((venue) => `<option value="${h(venue.id)}">${h(venue.name)}</option>`).join('')}</select></label>
      ${renderFormField('تاريخ البداية', 'starts_on', localFutureDate(0), { type: 'date', min: localFutureDate(0) })}
      ${item.kind === 'ad' ? renderFormField('عنوان الإعلان', 'title', venues[0].name, { placeholder: 'مثال: خصم 20% لحجوزات الشتاء' }) : ''}
      ${item.kind === 'ad' ? `<label class="form-field"><span>صورة الإعلان (اختيارية)</span><input type="file" name="ad_image" accept="image/jpeg,image/png,image/webp" /><small class="help-text">JPEG أو PNG أو WebP حتى 5 ميغابايت، ويفضل أن تكون عرضية. ${provider ? 'بدون صورة يظهر الإعلان بأول صورة من أعمالك.' : 'بدون صورة يظهر الإعلان بصورة قاعتك.'}</small></label>` : ''}
      <p class="help-text">${item.kind === 'ad' ? `يظهر الإعلان في ${h(PACKAGE_PLACEMENTS[item.placement] || '')} من تاريخ البداية لمدة ${number(item.duration_days)} يوم.` : `تبقى ${provider ? 'خدمتك' : 'قاعتك'} مميزة ومتقدمة من تاريخ البداية لمدة ${number(item.duration_days)} يوم.`} إذا دفعت بعد تاريخ البداية تبدأ المدة من يوم الدفع.</p>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'متابعة للدفع', className: 'button-primary', submit: true }],
    onSubmit: async (form) => {
      const picture = item.kind === 'ad' ? form.get('ad_image') : null;
      if (picture?.size > 5 * 1024 * 1024) throw new Error('صورة الإعلان أكبر من 5 ميغابايت.');
      const { order } = await api('/api/package-orders', {
        method: 'POST',
        body: {
          package_id: item.id, [provider ? 'service_id' : 'venue_id']: form.get('venue_id'), starts_on: form.get('starts_on'),
          ...(item.kind === 'ad' ? { title: form.get('title') } : {}),
          ...(picture?.size ? { image_data_url: await fileToDataUrl(picture) } : {}),
        },
      });
      await refresh();
      if (order.status === 'active') {
        closeDialog();
        toast('تم تفعيل الباقة.');
        return;
      }
      openPackagePayment(order.id);
    },
  });
}

function openPackagePayment(orderId) {
  const order = (state.data.packageOrders || []).find((entry) => entry.id === orderId);
  if (!order) return toast('الطلب غير موجود.', true);
  const settings = state.data.packageSettings || {};
  const card = settings.card_payments;
  const bank = Boolean(settings.bank_iban);
  if (!card && !bank) return toast('الدفع غير متاح حاليًا. تواصل مع الإدارة.', true);
  openDialog({
    title: `دفع ${order.kind === 'registration' ? 'رسوم التسجيل' : order.package_name}`,
    eyebrow: money(order.price, order.currency),
    body: `<fieldset class="form-field"><span>طريقة الدفع</span>
        ${card ? `<label><input type="radio" name="method" value="card" checked /> بطاقة بنكية (تفعيل فوري)</label>` : ''}
        ${bank ? `<label><input type="radio" name="method" value="bank_transfer" ${card ? '' : 'checked'} /> تحويل بنكي (بعد مراجعة الإيصال)</label>` : ''}</fieldset>
      ${bank ? `<div class="package-bank" ${card ? 'hidden' : ''}><p>حوّل <strong>${money(order.price, order.currency)}</strong> إلى:<br>${h(settings.bank_account_name)} · ${h(settings.bank_name)}<br><bdi>${h(settings.bank_iban)}</bdi></p>
        <label class="form-field"><span>صورة إيصال التحويل</span><input type="file" name="receipt" accept="image/jpeg,image/png,image/webp" /></label></div>` : ''}`,
    buttons: [{ label: 'إغلاق', action: 'close' }, { label: 'ادفع', className: 'button-primary', submit: true }],
    onSubmit: async (form) => {
      if (form.get('method') !== 'bank_transfer') {
        const result = await api(`/api/package-orders/${encodeURIComponent(order.id)}/thawani-checkout`, { method: 'POST', body: {} });
        if (result.paid) {
          closeDialog();
          await refresh({ message: 'تم الدفع وتفعيل الباقة.' });
          return;
        }
        window.location.assign(result.url);
        return;
      }
      const receipt = form.get('receipt');
      if (!(receipt instanceof File) || !receipt.size) return toast('أرفق صورة إيصال التحويل.', true);
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(receipt.type)) return toast('صيغة الإيصال يجب أن تكون JPEG أو PNG أو WebP.', true);
      if (receipt.size > 10 * 1024 * 1024) return toast('يجب ألا يتجاوز حجم الإيصال ١٠ ميغابايت.', true);
      await api(`/api/package-orders/${encodeURIComponent(order.id)}/receipt`, { method: 'POST', body: { receipt_data_url: await fileToDataUrl(receipt) } });
      closeDialog();
      await refresh({ message: 'أُرسل الإيصال وينتظر مراجعة الإدارة.' });
    },
  });
  document.querySelectorAll('input[name="method"]').forEach((input) => input.addEventListener('change', () => {
    const box = document.querySelector('.package-bank');
    if (box) box.hidden = document.querySelector('input[name="method"]:checked')?.value !== 'bank_transfer';
  }));
}

function renderOwnerPayments() {
  const report = state.ownerReport;
  const status = ownerReportContent();
  const title = heading('حساب المالك', 'المالية والتسويات', paymentText('المستحقات التوضيحية لا تمثل تحويلًا ماليًا حقيقيًا.', 'تابع مستحقاتك وما حوّلته الإدارة إلى حسابك.'));
  if (status) return `${title}${ownerReportFilters()}${status}`;
  const paid = report.bookings.filter((booking) => booking.status === 'confirmed' && booking.payment_status === 'paid');
  const settlementRows = paid.map((item) => {
    const commissionRate = commissionRateForBooking(item);
    const deduction = rentalAmount(item) * commissionRate / 100;
    return `<tr><td dir="ltr">${h(item.id)}</td><td>${h(item.venue)}</td><td>${dateLabel(item.date)}</td><td>${money(item.total, item.currency)}</td><td>${number(commissionRate)}%</td><td>${money(deduction, item.currency)}</td><td><strong>${money(rentalAmount(item) - deduction + Number(item.damage_awarded || 0), item.currency)}</strong></td></tr>`;
  }).join('');
  const settlementTable = settlementRows
    ? `<article class="panel" style="margin-top:14px"><div class="panel-header"><div class="panel-heading"><h2>تفصيل الخصم والتسوية</h2><p>الدفعات في صفحة الحجوزات الحالية فقط؛ رصيد التحويل أدناه منفصل عن فلاتر التاريخ.</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>الحجز</th><th>القاعة</th><th>التاريخ</th><th>الإجمالي</th><th>النسبة</th><th>المخصوم للإدارة</th><th>الصافي التقديري</th></tr></thead><tbody>${settlementRows}</tbody></table></div></article>`
    : '<article class="panel" style="margin-top:14px"><div class="empty-state"><strong>لا توجد دفعات مؤكدة في هذه الصفحة</strong></div></article>';
  const balances = (state.data.payoutBalances || []).filter((item) => !report.filters.venueId || item.venue_id === report.filters.venueId);
  const ownerPayouts = (state.data.ownerPayouts || []).filter((item) => !report.filters.venueId || item.venue_id === report.filters.venueId);
  const balanceRows = balances.map((item) => `<tr><td>${h(item.venue)}</td><td>${money(item.earned, item.currency)}</td><td>${money(item.held, item.currency)}</td><td>${money(item.transferred, item.currency)}</td><td><strong>${money(item.remaining, item.currency)}</strong></td></tr>`).join('');
  const payoutRows = ownerPayouts.map((item) => `<tr><td>${h(item.venue)}</td><td>${dateLabel(item.transfer_date)}</td><td>${money(item.amount, item.currency)}</td><td dir="ltr">${h(item.reference)}</td></tr>`).join('');
  const payoutTable = `<article class="panel" style="margin-top:14px"><div class="panel-header"><div class="panel-heading"><h2>التحويلات المسجلة من الإدارة</h2><p>الأرصدة لكل الوقت، ولا تتأثر بفلاتر التاريخ. السجل يعرض أحدث ٥٠٠ تحويل مسجل يدويًا خارج المنصة.</p><p>${heldHelp()}</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>القاعة</th><th>صافي المستحق</th><th>${HELD_LABEL}</th><th>المحوّل</th><th>المتبقي</th></tr></thead><tbody>${balanceRows || '<tr><td colspan="5">لا توجد قاعات مرتبطة بهذا الحساب.</td></tr>'}</tbody></table></div><div class="table-wrap" style="margin-top:12px"><table class="data-table"><thead><tr><th>القاعة</th><th>تاريخ التحويل</th><th>المبلغ</th><th>المرجع البنكي</th></tr></thead><tbody>${payoutRows || '<tr><td colspan="4">لم تُسجل تحويلات بعد.</td></tr>'}</tbody></table></div></article>`;
  const pages = Math.max(1, Math.ceil(report.counts.total / report.pageSize));
  const pagination = `<div class="owner-report-pagination"><button class="button button-soft" data-action="owner-report-page" data-page-number="${report.page - 1}" ${report.page <= 1 ? 'disabled' : ''}>الصفحة السابقة</button><span>${number(report.page)} / ${number(pages)} · ${number(report.counts.total)} حجز</span><button class="button button-soft" data-action="owner-report-page" data-page-number="${report.page + 1}" ${report.page >= pages ? 'disabled' : ''}>الصفحة التالية</button></div>`;
  return `${title}${ownerReportFilters()}<section class="metrics-grid">${metric('دفعات مؤكدة', number(report.counts.confirmed_paid), '◈')}${metric('المبالغ المدفوعة', ownerReportMoney(report.currencies, 'gross'), 'ر.ع.')}${metric('المبلغ المخصوم للإدارة', ownerReportMoney(report.currencies, 'commission'), 'ر.ع.', 'حسب نسبة كل قاعة', 'rose')}${metric('صافي الحجوزات التقديري', ownerReportMoney(report.currencies, 'estimated_net'), '✓', 'قبل التحويلات', 'gold', 'لا يمثل رصيد التحويل')}${metric('مستحقك بعد الخصم', ownerEarnedMoney(report.filters.venueId), '✓', 'لكل الوقت', 'gold', 'لا تتأثر بفلاتر التاريخ')}${metric('طريقة الدفع', paymentText('محاكاة محلية', 'دفع إلكتروني'), '◷', paymentText('لا أموال حقيقية', 'بطاقة بنكية'), 'blue')}</section>${settlementTable}${payoutTable}<article class="panel" style="margin-top:14px">${bookingsTable(report.bookings)}${pagination}</article>`;
}

function renderAnalytics() {
  const bookings = state.data.bookings;
  const paid = bookings.filter((item) => item.payment_status === 'paid');
  const gross = paid.reduce((sum, item) => sum + Number(item.total), 0);
  const confirmedVenueIds = new Set(paid.map((item) => item.venue_id));
  const venueStats = state.data.venues.map((venue) => {
    const venuePaid = paid.filter((item) => item.venue_id === venue.id);
    return { venue, bookings: venuePaid.length, revenue: venuePaid.reduce((sum, item) => sum + Number(item.total), 0) };
  }).sort((a, b) => b.revenue - a.revenue);
  const occupancy = state.data.venues.length
    ? confirmedVenueIds.size / state.data.venues.length * 100
    : 0;
  return `${heading('تحليلات المنصة', 'التقارير المتقدمة', 'المبيعات والإشغال وأداء القاعات من بيانات الحجوزات المحفوظة.')}<section class="metrics-grid">${metric('إيرادات مؤكدة', money(gross), 'ر.ع.')}${metric('الحجوزات المدفوعة', number(paid.length), '▤')}${metric('نسبة الإشغال', `${number(occupancy)}%`, '◷')}${metric('القاعات التي حققت مبيعات', number(confirmedVenueIds.size), '⌂')}</section><article class="panel"><div class="panel-header"><div class="panel-heading"><h2>أفضل القاعات أداءً</h2><p>ترتيب حسب الإيرادات المؤكدة</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>القاعة</th><th>الحجوزات المدفوعة</th><th>الإيرادات</th><th>التقييم</th></tr></thead><tbody>${venueStats.map((item) => `<tr><td>${h(item.venue.name)}</td><td>${number(item.bookings)}</td><td>${money(item.revenue, item.venue.market_code === 'OM' ? 'OMR' : item.venue.currency)}</td><td>${number(item.venue.rating)} / ٥</td></tr>`).join('')}</tbody></table></div></article>`;
}

function renderVenueCommissions() {
  const owners = new Map(state.data.users.filter((user) => user.role === 'owner').map((user) => [user.id, user.name]));
  const rows = state.data.venues.map((venue) => `<tr><td>${h(venue.name)}</td><td>${h(owners.get(venue.owner_id) || 'إدارة المنصة')}</td><td>${number(venue.commission_rate)}%</td><td><button class="button button-soft button-small" data-action="edit-venue-commission" data-id="${h(venue.id)}">تعديل النسبة</button></td></tr>`).join('');
  return `${heading('إدارة نسب العمولة', 'نسب عمولات القاعات', 'حدد نسبة مستقلة من 0 إلى 100% لكل قاعة؛ لا توجد رسوم اشتراك أو باقات عمولة.')}<article class="panel"><div class="table-wrap"><table class="data-table"><thead><tr><th>القاعة</th><th>صاحب القاعة</th><th>نسبة الإدارة</th><th>الإجراء</th></tr></thead><tbody>${rows || '<tr><td colspan="4"><div class="empty-state"><strong>لا توجد قاعات مسجلة</strong></div></td></tr>'}</tbody></table></div></article>`;
}

function openVenueCommissionEditor(venue) {
  openDialog({
    title: 'تحديد نسبة الإدارة للقاعة',
    eyebrow: venue.name,
    body: `<div class="form-grid">${renderFormField('نسبة الإدارة (%)', 'commission_rate', String(venue.commission_rate ?? 10), { type: 'text', required: true })}<p class="help-text form-field full">أدخل نسبة من 0 إلى 100. تُطبق هذه النسبة على حجوزات هذه القاعة فقط.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ النسبة', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const commissionRate = Number(String(form.get('commission_rate') || '').trim());
      if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 100) {
        toast('أدخل نسبة صحيحة من 0 إلى 100.', true);
        return;
      }
      await api(`/api/venues/${encodeURIComponent(venue.id)}/commission`, {
        method: 'PATCH',
        body: { commission_rate: commissionRate },
      });
      closeDialog();
      await refresh({ message: `حُدثت نسبة الإدارة لقاعة ${venue.name} إلى ${number(commissionRate)}٪.` });
    },
  });
}

function renderCustomers() {
  const users = state.data.users;
  const applications = state.data.ownerApplications || [];
  const providerApplications = state.data.providerApplications || [];
  const pending = applications.filter((application) => application.status === 'pending');
  const applicationRows = pending.map((application) => `<tr><td><strong>${h(application.owner_full_name)}</strong><small>${h(application.owner_type === 'company' ? 'شركة' : 'فرد')}</small></td><td>${h(application.venue_name_ar)}<small>${h(application.venue_name_en)}</small></td><td>${h(application.account_email)}</td><td>${h(application.bank_name)} · <span dir="ltr">${h(application.bank_account_number)}</span></td><td>${h(application.governorate)} · ${h(application.city)}</td><td><button class="button button-primary button-small" data-action="approve-owner-application" data-id="${h(application.id)}">موافقة</button><button class="button button-danger button-small" data-action="reject-owner-application" data-id="${h(application.id)}">رفض</button></td></tr>`).join('');
  const pendingProviders = providerApplications.filter((application) => application.status === 'pending');
  const providerRows = pendingProviders.map((application) => {
    const category = PROVIDER_CATEGORIES.find(([key]) => key === application.service_type)?.[1] || application.service_type;
    const registry = application.has_commercial_record
      ? `نعم · ${h(application.commercial_record_number)}`
      : 'لا';
    return `<tr><td><strong>${h(application.provider_full_name)}</strong></td><td>${h(category)}</td><td>${h(application.account_email)}<small>${h(application.phone)}</small></td><td>${h(application.bank_name)} · <span dir="ltr">${h(application.bank_account_number)}</span></td><td>${registry}</td><td><button class="button button-primary button-small" data-action="approve-provider-application" data-id="${h(application.id)}">موافقة</button><button class="button button-danger button-small" data-action="reject-provider-application" data-id="${h(application.id)}">رفض</button></td></tr>`;
  }).join('');
  return `${heading('حسابات النظام', 'حسابات المستخدمين', 'إدارة حسابات العملاء وأصحاب القاعات ومقدمي الخدمات والمديرين.')}<article class="panel"><div class="panel-header"><div class="panel-heading"><h2>طلبات أصحاب القاعات</h2><p>الحساب والقائمة بانتظار موافقة المدير حتى اعتماد الطلب.</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>المالك</th><th>القاعة</th><th>البريد</th><th>البنك والحساب</th><th>الموقع</th><th>الإجراء</th></tr></thead><tbody>${applicationRows || '<tr><td colspan="6"><div class="empty-state"><strong>لا توجد طلبات بانتظار المراجعة</strong></div></td></tr>'}</tbody></table></div></article><article class="panel"><div class="panel-header"><div class="panel-heading"><h2>طلبات مقدمي الخدمات</h2><p>لا تظهر الخدمات للحساب حتى موافقة المدير وتفعيل مقدم الخدمة.</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>المقدم</th><th>نوع الخدمة</th><th>التواصل</th><th>البنك والحساب</th><th>السجل التجاري</th><th>الإجراء</th></tr></thead><tbody>${providerRows || '<tr><td colspan="6"><div class="empty-state"><strong>لا توجد طلبات مقدمي خدمات بانتظار المراجعة</strong></div></td></tr>'}</tbody></table></div></article><article class="panel"><div class="table-wrap"><table class="data-table"><thead><tr><th>الاسم</th><th>البريد الإلكتروني</th><th>نوع الحساب</th><th>تاريخ الإنشاء</th><th>الحالة</th><th>كلمة المرور</th></tr></thead><tbody>${users.map((user) => `<tr><td>${h(user.name)}</td><td>${h(user.email)}</td><td>${roles[user.role].label}</td><td>${dateLabel(user.created_at.slice(0, 10))}</td><td>${pill(user.active ? 'active' : 'inactive')}</td><td>${user.active && user.id !== state.user.id ? `<button class="button button-soft button-small" data-action="reset-user-password" data-id="${h(user.id)}">إعادة التعيين</button>` : '—'}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty-state"><strong>لا توجد حسابات مسجلة بعد</strong></div></td></tr>'}</tbody></table></div></article>`;
}

function renderMarkets() {
  return `${heading('الإدارة متعددة الدول', 'الأسواق والعملات', 'تُطبق الضريبة حسب السوق. تفعيل الأسواق الجديدة يحتاج إعدادًا محليًا.', '')}<article class="panel"><div class="table-wrap"><table class="data-table"><thead><tr><th>السوق</th><th>العملة</th><th>الضريبة</th><th>التغطية الجغرافية</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody>${state.data.markets.map((market) => {
    const coverage = market.code === 'OM'
      ? `${number(Object.keys(market.governorates || {}).length)} محافظة · ${number(market.cities.length)} ولاية`
      : market.cities.map(h).join('، ');
    return `<tr><td>${h(market.name)}</td><td>${h(market.currency_code)} · ${h(market.symbol)}</td><td>${number(market.tax)}%</td><td>${coverage}</td><td>${pill(market.active ? 'active' : 'inactive')}</td><td><button class="button button-soft button-small" data-action="edit-market" data-id="${h(market.code)}">تعديل الضريبة</button></td></tr>`;
  }).join('')}</tbody></table></div></article>`;
}

function renderReports() {
  return `${heading('التدقيق والشفافية', 'التقارير وسجل النشاط', 'يحتفظ الخادم بسجل للتغييرات المهمة دون تخزين كلمات المرور أو بيانات البطاقة.') }<section class="market-summary"><div class="market-stat"><span>سجلات المراجعة</span><strong>${number(state.data.audit.length)}</strong></div><div class="market-stat"><span>حالة قاعدة البيانات</span><strong>محلية</strong><small>SQLite</small></div><div class="market-stat"><span>حالة الدفع</span><strong>${paymentText('تجريبية', 'حقيقية')}</strong><small>${paymentText('بلا تحصيل', 'عبر بوابة الدفع')}</small></div></section><article class="panel"><div class="panel-header"><div class="panel-heading"><h2>سجل التدقيق</h2><p>حُفظ في قاعدة البيانات على الخادم</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th></tr></thead><tbody>${state.data.audit.map((item) => `<tr><td>${new Intl.DateTimeFormat(window.onsI18n.getLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(item.created_at))}</td><td>${h(item.actor || 'النظام')}</td><td>${h(item.action)}</td></tr>`).join('') || '<tr><td colspan="3">لا توجد أحداث بعد.</td></tr>'}</tbody></table></div></article>`;
}

function renderSupport() {
  const open = state.data.supportTickets.filter((item) => item.status === 'open');
  const reviews = state.data.bookings.filter((item) => item.rating);
  return `${heading('خدمة العملاء والجودة', 'الدعم والتقييمات', 'رسائل العملاء وطلبات الدعم والتقييمات محفوظة في SQLite.') }<section class="market-summary"><div class="market-stat"><span>طلبات مفتوحة</span><strong>${number(open.length)}</strong></div><div class="market-stat"><span>تقييمات مكتملة</span><strong>${number(reviews.length)}</strong></div><div class="market-stat"><span>الطلبات المعالجة</span><strong>${number(state.data.supportTickets.filter((item) => item.status === 'resolved').length)}</strong></div></section><article class="panel"><div class="panel-header"><div class="panel-heading"><h2>طلبات الدعم والتواصل</h2><p>يظهر كل بلاغ للعميل المعنيّ وللإدارة فقط</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>البلاغ</th><th>العميل والحجز</th><th>الرسالة</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody>${state.data.supportTickets.map((ticket) => `<tr><td dir="ltr">${h(ticket.id)}</td><td><div class="table-main"><strong>${h(ticket.customer)}</strong><small>${ticket.booking_id ? `حجز ${h(ticket.booking_id)}` : 'تواصل عام'}</small></div></td><td style="white-space:normal">${h(ticket.message)}</td><td>${pill(ticket.status)}</td><td>${state.user.role === 'admin' && ticket.status === 'open' ? `<button class="button button-soft button-small" data-action="resolve-support" data-id="${h(ticket.id)}">تسجيل كمعالج</button>` : '—'}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty-state"><strong>لا توجد طلبات دعم حتى الآن</strong></div></td></tr>'}</tbody></table></div></article><article class="panel" style="margin-top:14px"><div class="panel-header"><div class="panel-heading"><h2>التقييمات المسجلة</h2><p>تقييم واحد لكل حجز مدفوع</p></div></div><div class="activity-list">${reviews.map((item) => `<div class="activity-item"><span class="activity-icon gold">☆</span><span class="activity-text"><strong>${h(item.venue)} · ${'★'.repeat(item.rating)}</strong><small>${h(item.customer)} · ${h(item.review || '')}</small></span><span class="activity-time">${dateLabel(item.reviewed_at?.slice(0, 10))}</span></div>`).join('') || '<div class="panel-header"><p class="help-text">لا توجد تقييمات بعد.</p></div>'}</div></article>`;
}

function renderCustomerSupport() {
  return state.data.supportTickets.map((ticket) => `<div class="activity-item"><span class="activity-icon">؟</span><span class="activity-text"><strong>${h(ticket.id)} · ${ticket.booking_id ? `الحجز ${h(ticket.booking_id)}` : 'تواصل عام'}</strong><small>${h(ticket.message)}</small>${ticket.reply ? `<span class="support-answer"><b>ردّ فريق الدعم:</b> ${h(ticket.reply)}</span>` : ''}</span><span class="activity-time">${pill(ticket.status)}</span></div>`).join('');
}

function renderCustomerBookingsWithSupport() {
  const table = renderCustomerBookings();
  const tickets = renderCustomerSupport();
  return `${table}<article class="panel" style="margin-top:14px"><div class="panel-header"><div class="panel-heading"><h2>طلبات الدعم</h2><p>تابع استفساراتك المرتبطة بالحجز</p></div></div><div class="activity-list">${tickets || '<div class="panel-header"><p class="help-text">لا توجد طلبات دعم.</p></div>'}</div></article>`;
}

function renderCustomerBookingFallback() {
  return renderCustomerBookingsWithSupport();
}

/** What a new password needs, shown under every field where one is chosen; the server checks the same rules. */
function passwordRulesNote(minimum = state.passwordMinLength) {
  return `<p class="help-text form-field full"><span>${number(minimum)} ${minimum > 10 ? 'حرفًا على الأقل.' : 'أحرف على الأقل.'}</span> <span>فيها حرف إنجليزي كبير وحرف صغير ورقم ورمز مثل ! @ # $، بدون تسلسل مثل 1234 أو abcd، وبدون اسمك أو بريدك أو رقمك.</span></p>`;
}

function renderFormField(label, name, value = '', options = {}) {
  const type = options.type || 'text';
  const required = options.required === false ? '' : 'required';
  return `<label class="form-field"><span>${label}${required ? ' <b>*</b>' : ''}</span><input name="${h(name)}" type="${type}" value="${h(value)}" ${required} ${options.min !== undefined ? `min="${options.min}"` : ''} ${options.max !== undefined ? `max="${options.max}"` : ''} ${options.step ? `step="${options.step}"` : ''} ${options.placeholder ? `placeholder="${h(options.placeholder)}"` : ''} /></label>`;
}

function openDialog({ title, eyebrow = 'أنس · مساحة عمل', body, buttons = [], onSubmit, wide = false, venueDetail = false }) {
  const dialog = document.getElementById('app-dialog');
  dialog.classList.toggle('dialog-wide', wide);
  dialog.classList.toggle('venue-detail-dialog', venueDetail);
  document.getElementById('dialog-title').textContent = title;
  document.getElementById('dialog-eyebrow').textContent = eyebrow;
  document.getElementById('dialog-body').innerHTML = body;
  document.getElementById('dialog-footer').innerHTML = buttons.map((button, index) => `<button class="button ${button.className || 'button-soft'}" type="${button.submit ? 'submit' : 'button'}" ${button.action ? `data-dialog-action="${h(button.action)}"` : ''}>${button.label}</button>`).join('');
  activeDialog = { onSubmit };
  if (!venueDetail) clearVenueLink();
  if (!dialog.open) dialog.showModal();
  const pageToastRegion = document.getElementById('toast-region');
  const dialogToastRegion = document.getElementById('dialog-toast-region');
  while (pageToastRegion.firstChild) dialogToastRegion.append(pageToastRegion.firstChild);
  const input = dialog.querySelector('input, select, textarea');
  if (input) window.setTimeout(() => input.focus(), 0);
  document.getElementById('dialog-form').onsubmit = async (event) => {
    event.preventDefault();
    if (!activeDialog?.onSubmit || requestInFlight) return;
    await run(async () => activeDialog?.onSubmit(new FormData(event.currentTarget)));
  };
}

function closeDialog() {
  const dialog = document.getElementById('app-dialog');
  if (dialog.open) dialog.close();
  const pageToastRegion = document.getElementById('toast-region');
  const dialogToastRegion = document.getElementById('dialog-toast-region');
  while (dialogToastRegion.firstChild) pageToastRegion.append(dialogToastRegion.firstChild);
  dialog.classList.remove('dialog-wide');
  dialog.classList.remove('venue-detail-dialog');
  activeDialog = null;
  clearVenueLink();
}

function openGuestRegistration() {
  openDialog({
    title: 'الحجز يتطلب حسابًا',
    eyebrow: 'التصفح كضيف',
    body: '<p>يجب التسجيل أو تسجيل الدخول لإجراء الحجز.</p>',
    buttons: [
      { label: 'متابعة التصفح', action: 'close' },
      { label: 'تسجيل الدخول', action: 'guest-login' },
      { label: 'إنشاء حساب', className: 'button-primary', action: 'guest-register' },
    ],
  });
}

function guestAccountNotice(title, message) {
  openDialog({
    title, eyebrow: 'التصفح كضيف', body: `<p>${h(message)}</p>`,
    buttons: [{ label: 'إغلاق', action: 'close' }],
  });
}

function leaveGuestMode() {
  sessionStorage.removeItem('riwaq.guest');
  state.user = null;
  state.data = null;
  state.csrf = '';
  state.comparisonUserId = '';
  state.authMode = 'login';
  render();
}

async function run(action) {
  if (requestInFlight) return;
  requestInFlight = true;
  for (const button of document.querySelectorAll('.dialog-footer button[type="submit"], .auth-form button[type="submit"], .demo-login-button')) button.disabled = true;
  try {
    await action();
  } catch (error) {
    console.error('تعذر إتمام الإجراء.', error);
    const authError = document.getElementById('auth-error');
    if (authError && !state.user && !document.getElementById('app-dialog')?.open) {
      authError.textContent = error.message;
      authError.hidden = false;
    } else {
      toast(error.message, true);
    }
  } finally {
    requestInFlight = false;
    for (const button of document.querySelectorAll('.dialog-footer button[type="submit"], .auth-form button[type="submit"], .demo-login-button')) button.disabled = false;
  }
}

async function refresh({ keepPage = true, message } = {}) {
  await loadData({ keepPage });
  if (message) toast(message);
}

function bookingDeadlineMarkup(booking) {
  const row = (label, value) => `<p class="help-text"><span>${label}</span>: <strong>${h(value)}</strong></p>`;
  if (booking.status === 'cancelled' && booking.cancellation_reason) return row('سبب الإلغاء', booking.cancellation_reason);
  if (!booking.deadline || !['pending', 'awaiting_payment'].includes(booking.status)
    || booking.payment_review_status === 'pending_review') return '';
  const time = new Intl.DateTimeFormat(window.onsI18n?.getLocale() || 'ar-OM', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Muscat',
  }).format(new Date(booking.deadline));
  return row(booking.status === 'pending' ? 'ينتهي الطلب دون رد في' : 'آخر موعد للدفع', time);
}

const canRequestReschedule = (booking) => state.user?.role === 'customer' && booking.customer_id === state.user.id
  && booking.status === 'confirmed' && booking.payment_status === 'paid' && !booking.refund_status
  && Number(booking.reschedule_days) > 0 && !Number(booking.reschedule_count) && booking.reschedule_status !== 'pending';

function rescheduleMarkup(booking) {
  const row = (text) => `<p class="help-text">${text}</p>`;
  if (booking.reschedule_status === 'pending') return row(`طلب تغيير الموعد إلى ${dateLabel(booking.reschedule_date)} بانتظار رد صاحب القاعة.`);
  if (booking.reschedule_status === 'approved') return row(`غُيّر موعد الحجز من ${dateLabel(booking.reschedule_from)}.`);
  if (booking.reschedule_status === 'rejected') return row(`رُفض طلب تغيير الموعد: ${h(booking.reschedule_reason)}`);
  if (booking.reschedule_status === 'expired') return row('انتهت مهلة الرد على طلب تغيير الموعد، وبقي الموعد كما هو.');
  if (state.user?.role !== 'customer' || booking.status !== 'confirmed') return '';
  return Number(booking.reschedule_days) > 0
    ? row(`يمكن تغيير الموعد مرة واحدة بموافقة صاحب القاعة، بطلب قبل المناسبة بـ${number(booking.reschedule_days)} أيام على الأقل.`)
    : row('لا تسمح القاعة بتغيير موعد هذا الحجز.');
}

function displayBooking(booking) {
  const buttons = [{ label: 'إغلاق', action: 'close' }];
  const canApprove = ['admin', 'owner'].includes(state.user.role) && booking.status === 'pending';
  const canPay = state.user.role === 'customer' && booking.customer_id === state.user.id && booking.status === 'awaiting_payment' && !receiptUnderReview(booking);
  const canReviewPayment = canReviewReceipt(booking);
  if (state.user.role === 'admin' && booking.refund_status === 'due') {
    buttons.push({ label: paymentText('تسجيل الإرجاع التجريبي', 'إرجاع المبلغ'), className: 'button-primary', action: `record-refund:${booking.id}` });
  }
  if (canDispute(booking)) buttons.push({ label: 'الاعتراض على الحجز', action: `dispute:${booking.id}` });
  if (canRequestReschedule(booking)) buttons.push({ label: 'طلب تغيير الموعد', action: `reschedule:${booking.id}` });
  if (['admin', 'owner'].includes(state.user.role) && booking.status === 'confirmed' && booking.reschedule_status === 'pending') {
    buttons.push({ label: 'رفض تغيير الموعد', className: 'button-danger', action: `reschedule-reject:${booking.id}` });
    buttons.push({ label: 'الموافقة على الموعد الجديد', className: 'button-primary', action: `reschedule-approve:${booking.id}` });
  }
  const depositDetails = booking.cash_deposit > 0
    ? `<div class="calculated-line"><span>التأمين (نقدًا لصاحب القاعة)</span><span>${money(booking.cash_deposit, booking.currency)}</span></div>
      <p class="help-text">${CASH_DEPOSIT_NOTE}</p>`
    : '';
  const refundDetails = booking.refund_due > 0
    ? `<p class="help-text"><span>${booking.refund_status === 'recorded' ? paymentText('الإرجاع التجريبي', 'المبلغ المعاد') : 'المبلغ المستحق إرجاعه'}</span>: ${money(booking.refund_due, booking.currency)}</p>`
    : '';
  const reviewCriteria = reviewCriteriaMarkup(booking.review_criteria);
  let venueLocationDetails = '';
  if (state.user.role === 'customer' && booking.status === 'confirmed' && booking.payment_status === 'paid') {
    const venue = state.data.venues.find((item) => item.id === booking.venue_id);
    const latitudeValue = booking.venue_latitude ?? venue?.latitude;
    const longitudeValue = booking.venue_longitude ?? venue?.longitude;
    if (latitudeValue !== null && latitudeValue !== undefined
      && longitudeValue !== null && longitudeValue !== undefined) {
      const latitude = encodeURIComponent(latitudeValue);
      const longitude = encodeURIComponent(longitudeValue);
      const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
      const osmUrl = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;
      venueLocationDetails = `<div class="confirmed-venue-location">
        <div><strong>الموقع الفعلي للقاعة</strong><small>${h(venue.area ? `${venue.area}، ${venue.city}` : venue.city)}</small></div>
        <div class="confirmed-location-actions">
          <a class="button button-primary button-small" href="${directionsUrl}" target="_blank" rel="noopener noreferrer">فتح الاتجاهات</a>
          <a class="button button-soft button-small" href="${osmUrl}" target="_blank" rel="noopener noreferrer">عرض الموقع على الخريطة</a>
        </div>
      </div>`;
    } else {
      venueLocationDetails = `<div class="confirmed-venue-location">
        <div><strong>الموقع الفعلي للقاعة</strong><small>لم يضبط مالك القاعة الإحداثيات الدقيقة بعد.</small></div>
      </div>`;
    }
  }
  const commissionRate = ['admin', 'owner'].includes(state.user.role)
    ? commissionRateForBooking(booking)
    : 0;
  const platformDeduction = rentalAmount(booking) * commissionRate / 100;
  const ownerNet = rentalAmount(booking) - platformDeduction + Number(booking.damage_awarded || 0);
  const settlementSummary = ['admin', 'owner'].includes(state.user.role)
    ? `<div class="calculated-summary booking-settlement" style="margin-top:12px"><div class="calculated-line"><span>نسبة عمولة الإدارة</span><span>${number(commissionRate)}%</span></div><div class="calculated-line"><span>المبلغ المخصوم للإدارة</span><span>${money(platformDeduction, booking.currency)}</span></div><div class="calculated-line total"><span>الصافي التقديري للمالك</span><span>${money(ownerNet, booking.currency)}</span></div><p class="help-text">المبلغ المتاح للتحويل يظهر في رصيد التسويات بعد تحقق شروطه.</p></div>`
    : '';
  if (canApprove) {
    buttons.push({ label: 'رفض الطلب', className: 'button-danger', action: `reject:${booking.id}` });
    buttons.push({ label: 'الموافقة وانتظار الدفع', className: 'button-primary', action: `approve:${booking.id}` });
  } else if (canReviewPayment) {
    buttons.push({ label: 'رفض الإيصال', className: 'button-danger', action: `reject-payment:${booking.id}` });
    buttons.push({ label: 'قبول الإيصال وتأكيد الحجز', className: 'button-primary', action: `verify-payment:${booking.id}` });
  } else if (canPay) {
    buttons.push({ label: paymentText('الدفع التجريبي', 'ادفع الآن'), className: 'button-primary', action: `pay:${booking.id}` });
  }
  if (canPrintReceipt(booking)) buttons.splice(1, 0, { label: 'إيصال PDF', action: `receipt:${booking.id}` });
  openDialog({
    title: `تفاصيل الطلب ${booking.id}`,
    eyebrow: 'دورة حجز محمية من الخادم',
    body: `<div class="detail-grid"><div class="detail-item"><span>الحالة</span><strong>${bookingPill(booking)}</strong></div><div class="detail-item"><span>القاعة</span><strong>${h(booking.venue)}</strong></div><div class="detail-item"><span>المناسبة</span><strong>${dateLabel(booking.date)} · ${h(booking.start)}–${h(booking.end)}</strong></div><div class="detail-item"><span>الضيوف</span><strong>${number(booking.guests)}</strong></div><div class="detail-item"><span>الباقة</span><strong>${h(booking.package)}</strong></div><div class="detail-item"><span>الدفعة</span><strong>${pill(booking.payment_status)}</strong></div></div>${bookingDeadlineMarkup(booking)}${rescheduleMarkup(booking)}${venueLocationDetails}<div class="calculated-summary" style="margin-top:12px"><div class="calculated-line"><span>الباقة والخدمات</span><span>${money(booking.price + booking.extra, booking.currency)}</span></div><div class="calculated-line"><span>الضريبة</span><span>${money(booking.tax, booking.currency)}</span></div>${depositDetails}<div class="calculated-line total"><span>الإجمالي</span><span>${money(booking.total, booking.currency)}</span></div>${refundDetails}</div>${disputeMarkup(booking)}${settlementSummary}${booking.payment_review_status ? `<div class="receipt-review"><strong>مراجعة إيصال التحويل</strong><span>${booking.payment_review_status === 'pending_review' ? booking.transfer_to === 'platform' ? 'بانتظار مراجعة الإدارة' : 'بانتظار مراجعة مالك القاعة' : booking.payment_review_status === 'approved' ? 'تم قبول الإيصال' : 'تم رفض الإيصال'}</span>${booking.payment_review_reason ? `<small>سبب الرفض: ${h(booking.payment_review_reason)}</small>` : ''}${booking.payment_receipt ? `<a href="${h(booking.payment_receipt)}" target="_blank" rel="noopener noreferrer">عرض صورة الإيصال ↗</a>` : ''}</div>` : ''}${reviewCriteria}${booking.note ? `<p class="help-text" style="margin-top:12px">${h(booking.note)}</p>` : ''}${booking.rejection_reason ? `<p class="help-text" style="margin-top:12px">سبب الرفض: ${h(booking.rejection_reason)}</p>` : ''}${booking.provider_reference ? `<p class="help-text" style="margin-top:8px">مرجع الدفع: ${h(booking.provider_reference)}</p>` : ''}${paymentText('<p class="help-text" style="margin-top:8px">لا تُحصَّل أموال حقيقية في وضع الاختبار.</p>', '')}`,
    buttons,
  });
}

function renderBookingRowsForDetails() {
  return state.data.bookings;
}

function findBooking(id) {
  const calendar = state.ownerCalendar;
  const report = state.ownerReport;
  const ownerBookings = state.ownerBookings;
  return (state.page === 'owner-bookings' && ownerBookings?.userId === state.user.id && !ownerBookings.loading && !ownerBookings.error
    ? ownerBookings.bookings.find((item) => item.id === id) : null)
    || (['owner-home', 'owner-payments'].includes(state.page) && report?.userId === state.user.id && !report.loading && !report.error
    ? report.bookings.find((item) => item.id === id) : null)
    || (state.page === 'owner-calendar' && calendar?.userId === state.user.id
    ? calendar.bookings.find((item) => item.id === id) : null)
    || renderBookingRowsForDetails().find((item) => item.id === id);
}

function bookingByIdOrToast(id) {
  const booking = findBooking(id);
  if (!booking) toast('الحجز غير موجود أو لا تملك صلاحية عرضه.', true);
  return booking;
}

function initializeBookingCalendar(venue) {
  const dateInput = document.querySelector('#app-dialog input[name="date"]');
  if (!dateInput) return;
  dateInput.type = 'hidden';
  dateInput.removeAttribute('required');
  const calendar = document.createElement('section');
  calendar.className = 'booking-calendar form-field full';
  calendar.setAttribute('aria-label', `تقويم توفر ${venue.name}`);
  calendar.innerHTML = '<div class="booking-calendar-header"><button class="button button-soft button-small" type="button" data-month-offset="-1" aria-label="الشهر السابق">‹</button><strong id="booking-calendar-month"></strong><button class="button button-soft button-small" type="button" data-month-offset="1" aria-label="الشهر التالي">›</button></div><div class="booking-calendar-weekdays" aria-hidden="true"><span>السبت</span><span>الأحد</span><span>الإثنين</span><span>الثلاثاء</span><span>الأربعاء</span><span>الخميس</span><span>الجمعة</span></div><div class="booking-calendar-days" id="booking-calendar-days"></div><p class="booking-calendar-status" id="booking-calendar-status" role="status" aria-live="polite">جارٍ تحميل تواريخ التوفر…</p><div class="booking-calendar-legend"><span><i class="available-day-key"></i> متاح</span><span><i class="booked-day-key"></i> محجوز</span></div>';
  dateInput.closest('label').insertAdjacentElement('afterend', calendar);

  const monthDate = new Date();
  monthDate.setDate(1);
  monthDate.setHours(12, 0, 0, 0);
  const minimumDate = localFutureDate(1);
  let unavailableDates = new Set();
  const monthKey = () => `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;
  const formatCalendarDate = (day) => `${monthKey()}-${String(day).padStart(2, '0')}`;
  const renderDays = () => {
    const daysRoot = calendar.querySelector('#booking-calendar-days');
    const year = monthDate.getFullYear();
    const month = monthDate.getMonth();
    const offset = (new Date(year, month, 1).getDay() + 1) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells = Array.from({ length: offset }, () => '<span class="booking-calendar-empty" aria-hidden="true"></span>');
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = formatCalendarDate(day);
      const booked = unavailableDates.has(date);
      const past = date < minimumDate;
      const selected = dateInput.value === date;
      const disabled = booked || past;
      const label = `${dateLabel(date)}${booked ? '، محجوز' : past ? '، غير متاح' : '، متاح'}`;
      cells.push(`<button type="button" class="booking-calendar-day${booked ? ' booked' : ''}${selected ? ' selected' : ''}${past ? ' past' : ''}" data-calendar-date="${date}" aria-label="${h(label)}" aria-pressed="${selected}" ${disabled ? 'disabled' : ''}><span>${number(day)}</span>${booked ? '<small>محجوز</small>' : ''}</button>`);
    }
    daysRoot.innerHTML = cells.join('');
  };
  const loadMonth = async () => {
    const month = monthKey();
    calendar.querySelector('#booking-calendar-month').textContent = new Intl.DateTimeFormat(window.onsI18n.getLocale(), { month: 'long', year: 'numeric' }).format(monthDate);
    calendar.querySelector('#booking-calendar-status').textContent = 'جارٍ تحميل تواريخ التوفر…';
    const previous = calendar.querySelector('[data-month-offset="-1"]');
    previous.disabled = month <= minimumDate.slice(0, 7);
    try {
      const result = await api(`/api/venues/${encodeURIComponent(venue.id)}/availability?month=${encodeURIComponent(month)}`);
      unavailableDates = new Set(result.unavailableDates);
      renderDays();
      calendar.querySelector('#booking-calendar-status').textContent = dateInput.value
        ? `التاريخ المحدد: ${dateLabel(dateInput.value)}`
        : 'اختر يومًا متاحًا لإكمال طلب الحجز.';
    } catch (error) {
      calendar.querySelector('#booking-calendar-status').textContent = 'تعذر تحميل تواريخ القاعة؛ أعد المحاولة.';
      throw error;
    }
  };
  calendar.addEventListener('click', (event) => {
    const monthButton = event.target.closest('[data-month-offset]');
    if (monthButton && !monthButton.disabled) {
      monthDate.setMonth(monthDate.getMonth() + Number(monthButton.dataset.monthOffset));
      void run(loadMonth);
      return;
    }
    const dayButton = event.target.closest('[data-calendar-date]');
    if (!dayButton || dayButton.disabled) return;
    dateInput.value = dayButton.dataset.calendarDate;
    calendar.querySelector('#booking-calendar-status').textContent = `التاريخ المحدد: ${dateLabel(dateInput.value)} · متاح`;
    renderDays();
  });
  void run(loadMonth);
}

const CASH_DEPOSIT_NOTE = 'يُدفع التأمين نقدًا لصاحب القاعة، ولا يدخل في مبلغ الحجز.';

function bookingEstimate(venue, market, price, extras = {}) {
  // extras: the day or season rule behind the price (basePrice, amount, label) and a discount code (discount, code).
  const discount = Number(extras.discount || 0);
  const rental = Number((price - discount).toFixed(2));
  const tax = Number((rental * Number(market?.tax || 0) / 100).toFixed(2));
  const deposit = Number(venue.deposit || 0);
  const currency = market?.currency_code;
  const rule = extras.amount
    ? `<div class="calculated-line"><span>سعر الباقة</span><span>${money(extras.basePrice, currency)}</span></div>
    <div class="calculated-line"><span>${h(extras.label)}</span><span dir="ltr">${price >= extras.basePrice ? '+' : '−'}${money(Math.abs(price - extras.basePrice), currency)}</span></div>`
    : `<div class="calculated-line"><span>الباقة والخدمات</span><span>${money(price, currency)}</span></div>`;
  const off = discount ? `<div class="calculated-line discount"><span>خصم الكود <bdi dir="ltr">${h(extras.code || '')}</bdi></span><span dir="ltr">−${money(discount, currency)}</span></div>` : '';
  return `${rule}${off}
    <div class="calculated-line"><span>الضريبة (${number(market?.tax || 0)}%)</span><span>${money(tax, currency)}</span></div>
    <div class="calculated-line total"><span>الإجمالي التقديري</span><span>${money(rental + tax, currency)}</span></div>
    ${deposit > 0 ? `<div class="calculated-line"><span>التأمين (نقدًا لصاحب القاعة)</span><span>${money(deposit, market?.currency_code)}</span></div>
    <p class="help-text">${CASH_DEPOSIT_NOTE}</p>` : ''}
    ${venue.cancellation_allowed === false ? '<p class="help-text">الإلغاء غير متاح لهذا الحجز.</p>' : `<p class="help-text">${venue.cancellation_policy === 'deadline' ? `يُسترد الإيجار عند الإلغاء قبل الموعد بـ${number(venue.cancellation_days)} أيام تقويمية على الأقل.` : 'الإيجار غير قابل للاسترداد عند الإلغاء.'}</p>`}`;
}

function packageServiceSuggestion(item) {
  const missing = PROVIDER_CATEGORIES.filter(([id]) => item.included_services?.[id] === false);
  if (!missing.length) return '<p class="help-text">راجع صاحب القاعة بشأن الخدمات غير المحددة في الباقة.</p>';
  return `<p class="help-text">غير مشمول في هذه الباقة: ${missing.map(([, label]) => h(label)).join('، ')}. يمكنك طلبها من مقدمي الخدمات عبر التطبيق. استعراض الخدمات يغلق نموذج القاعة دون حفظه.</p><button class="button button-soft button-small" type="button" data-action="show-service-directory">استعراض خدمات المناسبات</button>`;
}

function isOwnVenue(venue) {
  return Boolean(venue.owner_id) && venue.owner_id === state.user?.id;
}

function createBooking(venue) {
  if (state.user?.is_guest) return openGuestRegistration();
  if (isOwnVenue(venue)) return toast('لا يمكنك حجز قاعتك الخاصة.', true);
  const market = state.data.markets.find((item) => item.code === venue.market_code);
  const bookingDateMin = state.discoveryFilters.dateFrom || localFutureDate(1);
  const bookingDateMax = state.discoveryFilters.dateTo
    ? `max="${h(state.discoveryFilters.dateTo)}"`
    : '';
  const packages = venue.packages?.length ? venue.packages : [{ name: 'الباقة الأساسية', price: venue.price, includes: ['استخدام القاعة'] }];
  const selectedPackage = packages[0];
  const basePrice = selectedPackage.price;
  const packageOptions = packages.map((item) => `<option value="${h(item.name)}">${h(item.name)} · ${number(item.price)} ${h(market?.symbol)}</option>`).join('');
  const packageIncludes = selectedPackage.includes?.length
    ? selectedPackage.includes.map((item) => `<span class="feature-pill">${h(item)}</span>`).join('')
    : '<span class="help-text">لم تُحدد تفاصيل لهذه الباقة.</span>';
  openDialog({
    title: 'أرسل طلب الحجز',
    eyebrow: `${h(venue.name)} · ${h(venue.city)}`,
    body: `<div class="form-grid"><label class="form-field"><span>الباقة</span><select name="package" id="package-select">${packageOptions}</select></label><div class="form-field full"><span>ماذا تشمل الباقة؟</span><div class="feature-pills" id="booking-package-includes">${packageIncludes}</div></div><label class="form-field"><span>التاريخ <b>*</b></span><input name="date" type="date" min="${bookingDateMin}" ${bookingDateMax} required /></label><label class="form-field"><span>عدد الضيوف (حتى ${number(venue.capacity)}) <b>*</b></span><input name="guests" type="number" min="1" max="${venue.capacity}" value="${Math.min(150, venue.capacity)}" required /></label><label class="form-field"><span>وقت الدخول</span><input name="start" type="time" value="${h(venue.booking_start)}" readonly /></label><label class="form-field"><span>وقت الخروج</span><input name="end" type="time" value="${h(venue.booking_end)}" readonly /></label><p class="help-text form-field full">أوقات الدخول والخروج محددة من صاحب القاعة ولا يمكن تعديلهما.</p><label class="form-field full"><span>ملاحظات</span><textarea name="note" maxlength="1000" placeholder="اكتب أي تفاصيل تساعد القاعة."></textarea></label><div class="calculated-summary form-field full" id="booking-estimate" data-booking-venue="${h(venue.id)}">${bookingEstimate(venue, market, basePrice)}</div>${renderBookingDisclaimer()}<p class="help-text form-field full">يؤكد الخادم توافر الموعد والضريبة والسعر. لا يخصم الطلب أي مبلغ.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال الطلب', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const dialog = activeDialog;
      const userId = state.user.id;
      const request = Object.fromEntries(form.entries());
      if (!request.date) throw new Error('اختر تاريخًا متاحًا من تقويم القاعة.');
      const availability = await api(`/api/venues/${encodeURIComponent(venue.id)}/availability?date=${encodeURIComponent(request.date)}`);
      if (!availability.available) throw new Error('القاعة غير متاحة في هذا التاريخ. اختر يومًا آخر.');
      const services = typeof selectedEventServices === 'function' ? selectedEventServices() : [];
      const result = await api('/api/bookings', { method: 'POST', body: {
        ...request, venue_id: venue.id, guests: Number(request.guests), deposit: Number(venue.deposit || 0), ...(services.length ? { services } : {}),
        ...(typeof bookingPriceFields === 'function' ? bookingPriceFields() : {}),
        cancellation_policy: venue.cancellation_policy, cancellation_days: venue.cancellation_days, cancellation_allowed: venue.cancellation_allowed,
      } });
      if (state.user?.id !== userId) return;
      const showConfirmation = activeDialog === dialog;
      if (showConfirmation) closeDialog();
      await refresh({ keepPage: !showConfirmation, message: result.booking.status === 'awaiting_payment' ? 'قُبل الطلب تلقائيًا ويمكنك إتمام الدفع.' : 'أُرسل طلبك. انتظر موافقة صاحب القاعه قبل الدفع.' });
      if (showConfirmation && state.user?.id === userId && Array.isArray(state.data.serviceBookings)) {
        if (!state.data.bookings.some((booking) => booking.id === result.booking.id)) {
          state.data.bookings.unshift({ ...result.booking, venue: venue.name });
        }
        openDialog({
          title: 'أُرسل طلب حجز القاعة',
          body: `<div class="booking-confirmation-summary"><p><strong>${h(venue.name)}</strong></p><dl><div><dt>التاريخ</dt><dd>${dateLabel(request.date)}</dd></div><div><dt>الضيوف</dt><dd>${number(request.guests)} ضيف</dd></div><div><dt>الباقة</dt><dd>${h(request.package)}</dd></div><div><dt>الإجمالي التقديري</dt><dd>${money(result.booking.total, result.booking.currency)}</dd></div></dl>${services.length ? `<p>اخترت ${number(services.length)} خدمات مع القاعة. تُرسل لمقدميها تلقائيًا بعد موافقة صاحب القاعة، وتتابعها في صفحة المناسبة.</p>` : ''}<p>يمكنك الآن اختيار خدمة مرتبطة بتاريخ حجز القاعة أو حجز خدمة مستقلة. كل طلب ينتظر الموافقة بشكل منفصل.</p></div>`,
          buttons: [{ label: 'لاحقًا', action: 'close' }, { label: 'تفاصيل المناسبة', action: `customer-event:${result.booking.id}` }, { label: 'حجز خدمة للمناسبة', className: 'button-primary', action: `venue-services:${result.booking.id}` }],
        });
      }
    },
  });
  if (Array.isArray(state.data.serviceBookings)) {
    document.getElementById('booking-package-includes')?.insertAdjacentHTML('afterend',
      `<div id="package-service-suggestion">${packageServiceSuggestion(selectedPackage)}</div>`);
  }
  initializeBookingCalendar(venue);
  if (typeof initializeEventPackage === 'function') initializeEventPackage(venue);
  if (typeof initializeBookingExtras === 'function') initializeBookingExtras(venue);
}

function venueCalendarMonthOffset(month, offset) {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(Date.UTC(year, monthNumber - 1 + offset, 1)).toISOString().slice(0, 7);
}

function venueDetailCalendarContent(venue, month, unavailableDates = null, status = 'loading') {
  const [year, monthNumber] = month.split('-').map(Number);
  const monthDate = new Date(year, monthNumber - 1, 1);
  const locale = window.onsI18n?.getLocale() || 'ar-OM';
  const minimumDate = localFutureDate(1);
  const previousMonth = venueCalendarMonthOffset(month, -1);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(monthDate);
  const header = `<div class="booking-calendar-header"><button class="button button-soft button-small" type="button" data-venue-calendar-nav="-1" data-venue-id="${h(venue.id)}" aria-label="الشهر السابق" ${previousMonth < minimumDate.slice(0, 7) ? 'disabled' : ''}>‹</button><strong>${h(monthLabel)}</strong><button class="button button-soft button-small" type="button" data-venue-calendar-nav="1" data-venue-id="${h(venue.id)}" aria-label="الشهر التالي">›</button></div>`;
  const weekdays = '<div class="booking-calendar-weekdays" aria-hidden="true"><span>السبت</span><span>الأحد</span><span>الإثنين</span><span>الثلاثاء</span><span>الأربعاء</span><span>الخميس</span><span>الجمعة</span></div>';
  if (status !== 'loaded') {
    const message = status === 'error' ? 'تعذر تحميل التوفر. أعد المحاولة.' : 'جارٍ تحميل تواريخ التوفر…';
    const retry = status === 'error'
      ? `<button class="button button-soft button-small" type="button" data-venue-calendar-retry data-venue-id="${h(venue.id)}">إعادة المحاولة</button>`
      : '';
    return `${header}${weekdays}<p class="booking-calendar-status" role="status" aria-live="polite">${message}</p>${retry}`;
  }
  const unavailable = new Set(unavailableDates);
  const waitable = state.user?.role === 'customer' && !isOwnVenue(venue);
  const offset = (monthDate.getDay() + 1) % 7;
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const cells = Array.from({ length: offset }, () => '<span class="booking-calendar-empty" aria-hidden="true"></span>');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const booked = unavailable.has(date);
    const past = date < minimumDate;
    const stateLabel = booked ? 'محجوز' : past ? 'غير متاح' : 'متاح';
    const className = booked ? 'booked' : past ? 'past' : 'available';
    if (booked && !past && waitable) {
      cells.push(`<button type="button" class="booking-calendar-day ${className} waitlist-day" data-ev="waitlist-join" data-venue-id="${h(venue.id)}" data-date="${date}" aria-label="${h(`${dateLabel(date)}، محجوز. انضم لقائمة الانتظار`)}"><span>${number(day)}</span><small>${stateLabel}</small></button>`);
      continue;
    }
    cells.push(`<div class="booking-calendar-day ${className}" role="img" aria-label="${h(`${dateLabel(date)}، ${stateLabel}`)}"><span>${number(day)}</span><small>${stateLabel}</small></div>`);
  }
  return `${header}${weekdays}<div class="booking-calendar-days">${cells.join('')}</div><p class="booking-calendar-status" role="status">الأيام المتاحة للحجز مميزة باللون الأخضر.${waitable ? ' اضغط على يوم محجوز لننبهك إذا توفر.' : ''}</p><div class="booking-calendar-legend"><span><i class="available-day-key"></i> متاح</span><span><i class="booked-day-key"></i> محجوز</span></div>`;
}

async function loadVenueDetailCalendar(venue, month) {
  const calendar = document.getElementById('venue-availability-calendar');
  if (!calendar || calendar.dataset.venueId !== venue.id) return;
  calendar.dataset.month = month;
  calendar.innerHTML = venueDetailCalendarContent(venue, month);
  try {
    const result = await api(`/api/venues/${encodeURIComponent(venue.id)}/availability?month=${encodeURIComponent(month)}`);
    if (calendar.dataset.month === month) calendar.innerHTML = venueDetailCalendarContent(venue, month, result.unavailableDates, 'loaded');
  } catch (error) {
    if (calendar.dataset.month === month) calendar.innerHTML = venueDetailCalendarContent(venue, month, null, 'error');
    throw error;
  }
}

function venueReviewsMarkup(reviews) {
  if (!reviews.length) return '<p class="help-text">لا توجد تعليقات مكتوبة لهذه القاعة بعد.</p>';
  return `<div class="venue-review-list">${reviews.map((review) => `<article class="venue-review-card"><div class="venue-review-heading"><strong>★★★★★ <span>${number(review.rating)}/5</span></strong><time datetime="${h(review.created_at)}">${dateLabel(review.created_at.slice(0, 10))}</time></div>${review.message ? `<p>${h(review.message)}</p>` : '<p class="help-text">قيّم العميل تجربته دون إضافة تعليق.</p>'}${reviewCriteriaMarkup(review.criteria)}</article>`).join('')}</div>`;
}

async function loadVenueDetailReviews(venueId) {
  const reviewsRoot = document.getElementById('venue-customer-reviews');
  if (!reviewsRoot || reviewsRoot.dataset.venueId !== venueId) return;
  reviewsRoot.innerHTML = '<p class="help-text" role="status">جارٍ تحميل آراء العملاء…</p>';
  try {
    const result = await api(`/api/venues/${encodeURIComponent(venueId)}/reviews`);
    if (reviewsRoot.dataset.venueId === venueId) reviewsRoot.innerHTML = venueReviewsMarkup(result.reviews);
  } catch (error) {
    if (reviewsRoot.dataset.venueId === venueId) {
      reviewsRoot.innerHTML = `<p class="help-text" role="alert">تعذر تحميل التقييمات. <button class="panel-link" type="button" data-venue-reviews-retry data-venue-id="${h(venueId)}">إعادة المحاولة</button></p>`;
    }
    throw error;
  }
}

function venueSimilarMarkup(venue) {
  const similar = (state.data.venues || [])
    .filter((item) => item.id !== venue.id && item.status === 'active')
    .sort((first, second) => {
      const rank = (item) => item.type === venue.type ? 0 : item.city === venue.city ? 1 : 2;
      return rank(first) - rank(second);
    })
    .slice(0, 3);
  if (!similar.length) return '<p class="help-text">لا توجد قاعات مشابهة متاحة حاليًا.</p>';
  return `<div class="venue-similar-grid">${similar.map(venueSummaryCard).join('')}</div>`;
}

function openVenueDetails(venue) {
  const media = venue.media || [];
  const images = [...new Set([venue.image, ...media.filter((item) => item.kind === 'image').map((item) => item.path)].filter(Boolean))];
  const location = venue.city || 'غير محدد';
  const market = state.data.markets.find((item) => item.code === venue.market_code);
  const currency = market?.currency_code;
  const currentMonth = new Date();
  const month = `${currentMonth.getFullYear()}-${String(currentMonth.getMonth() + 1).padStart(2, '0')}`;
  const gallery = images.length
    ? `<div class="venue-preview-main"><img id="venue-preview-main" src="${h(images[0])}" alt="صورة ${h(venue.name)}" /></div><div class="venue-gallery-thumbs" aria-label="صور القاعة">${images.map((image, index) => `<button type="button" class="venue-gallery-thumb${index === 0 ? ' active' : ''}" data-gallery-src="${h(image)}" data-gallery-alt="صورة ${h(venue.name)} رقم ${number(index + 1)}" aria-label="معاينة الصورة ${number(index + 1)}"><img src="${h(image)}" alt="" loading="lazy" /></button>`).join('')}</div>`
    : '<div class="venue-preview-empty">لم يضف المالك صورًا بعد.</div>';
  const features = (venue.features || []).map((feature) => `<span class="feature-pill">${h(feature)}</span>`).join('')
    || '<span class="help-text">لم تُضف مرافق أو تجهيزات بعد.</span>';
  const packages = (venue.packages || []).map((item) => `<article class="venue-package-summary"><div><strong>${h(item.name)}</strong><b>${money(item.price, currency)}</b></div><p>${(item.includes || []).map(h).join(' · ') || 'لم تُحدد محتويات الباقة.'}</p></article>`).join('')
    || `<article class="venue-package-summary"><div><strong>الباقة الأساسية</strong><b>${money(venue.price, currency)}</b></div></article>`;
  const paymentMethods = ['بطاقة بنكية', 'محفظة رقمية', 'Apple Pay', 'Samsung Pay', 'تحويل بنكي'];
  const cancellationPolicy = venue.cancellation_allowed === false ? 'الإلغاء غير متاح للحجوزات الجديدة.' : venue.cancellation_policy === 'deadline'
    ? `يُسترد الإيجار عند الإلغاء قبل الموعد بـ${number(venue.cancellation_days)} أيام تقويمية على الأقل.`
    : 'الإيجار غير قابل للاسترداد بعد الدفع.';
  const installmentDetails = venue.installment_details
    ? `<p>${h(venue.installment_details)}</p><small>معلومة يحددها مدير القاعة فقط؛ التقسيط غير متاح كخيار دفع داخل النظام حاليًا.</small>`
    : '<p class="help-text">لم يحدد مدير القاعة معلومات عن التقسيط.</p>';
  const policyText = venue.policies
    ? `<p class="venue-policy-text">${h(venue.policies)}</p>`
    : '<p class="help-text">لم تُضف سياسات خاصة بهذه القاعة.</p>';
  openDialog({
    title: venue.name,
    eyebrow: `${h(venue.type)} · ${h(location)}`,
    wide: true,
    venueDetail: true,
    body: `<div class="venue-detail-layout"><section class="venue-detail-main"><div class="venue-preview">${gallery}</div><section class="venue-detail-block"><h3>المرافق والتجهيزات</h3><div class="feature-pills">${features}</div></section>${typeof venueVideosMarkup === 'function' ? venueVideosMarkup(venue) : ''}<section class="venue-detail-block"><h3>التقويم والتوفر</h3><div class="booking-calendar venue-detail-calendar" id="venue-availability-calendar" data-venue-id="${h(venue.id)}" data-month="${h(month)}">${venueDetailCalendarContent(venue, month)}</div></section><section class="venue-detail-block"><h3>تقييمات وآراء العملاء</h3><div id="venue-customer-reviews" data-venue-id="${h(venue.id)}"><p class="help-text" role="status">جارٍ تحميل آراء العملاء…</p></div></section></section><aside class="venue-detail-aside">${venueShareMarkup(venue)}<div class="venue-detail-rating">☆ ${number(venue.rating)} <span>(${number(venue.reviews)} مراجعة)</span></div>${typeof venueBadgesMarkup === 'function' ? venueBadgesMarkup(venue, { withResponse: true }) : ''}<div class="venue-detail-stat"><span>رقم القاعة</span><strong dir="ltr">${h(venue.venue_number || 'غير متوفر')}</strong></div><div class="venue-detail-stat"><span>رقم الترخيص</span><strong dir="ltr">${h(venue.license_number || 'غير مسجل')}</strong></div><div class="venue-detail-stat"><span>الولاية</span><strong>${h(location)}</strong></div><div class="venue-detail-stat"><span>السعة</span><strong>حتى ${number(venue.capacity)} ضيف</strong></div><div class="venue-detail-stat"><span>وقت الدخول</span><strong dir="ltr">${h(venue.booking_start || '—')}</strong></div><div class="venue-detail-stat"><span>وقت الخروج</span><strong dir="ltr">${h(venue.booking_end || '—')}</strong></div><div class="venue-detail-block"><h3>الباقات والأسعار</h3><div class="venue-package-list">${packages}</div><p class="help-text">السعر النهائي والضريبة يظهران قبل إرسال طلب الحجز.</p></div><div class="venue-detail-block"><h3>خيارات الدفع والتأمين</h3><div class="venue-payment-options">${paymentMethods.map((method) => `<span>${h(method)}</span>`).join('')}</div><p class="venue-detail-stat"><span>مبلغ التأمين</span><strong>${venue.deposit > 0 ? money(venue.deposit, currency) : 'غير مطلوب'}</strong></p>${venue.deposit > 0 ? `<p class="help-text">${CASH_DEPOSIT_NOTE}</p>` : ''}<p class="help-text">${paymentText('خيارات الدفع تجريبية ولا تخصم أموالًا حقيقية.', 'الدفع بعد موافقة القاعة، بالبطاقة أو بالتحويل البنكي.')}</p><div class="venue-installment-note"><strong>معلومات التقسيط</strong>${installmentDetails}</div></div><div class="venue-detail-block"><h3>السياسات</h3>${policyText}${venuePolicyAnswersMarkup(venue)}<div class="venue-policy-item"><strong>الإلغاء</strong><p>${h(cancellationPolicy)}</p></div><div class="venue-policy-item"><strong>تعديل الحجز</strong><p>${h(venue.change_policy || 'لم تُحدد سياسة مستقلة لتعديل الحجز؛ راجع القاعة قبل إرسال الطلب.')}</p></div></div></aside></div><section class="venue-detail-block venue-similar-section"><h3>قاعات مشابهة</h3>${venueSimilarMarkup(venue)}</section>`,
    buttons: isOwnVenue(venue) ? [{ label: 'إغلاق', action: 'close' }]
      : [...(typeof venueChatButtons === 'function' ? venueChatButtons(venue) : []), { label: 'احجز الآن', className: 'button-primary venue-detail-book-button', action: `book-venue:${venue.id}` }],
  });
  if (typeof rememberViewedVenue === 'function') rememberViewedVenue(venue.id);
  setVenueLink(venue);
  return Promise.all([
    loadVenueDetailCalendar(venue, month),
    loadVenueDetailReviews(venue.id),
  ]).catch((error) => toast(error.message, true));
}

function openVenueComparison() {
  const venues = state.compareVenueIds
    .map((id) => state.data.venues.find((venue) => venue.id === id))
    .filter((venue) => venue && venue.status === 'active');
  if (venues.length < 2) return toast('اختر قاعتين على الأقل للمقارنة.', true);
  const header = venues.map((venue) => `<th><div class="compare-venue-heading"><button class="compare-image-open" type="button" data-action="venue-details" data-id="${h(venue.id)}" aria-label="عرض صور وتفاصيل ${h(venue.name)}">${venue.image ? `<img src="${h(venue.image)}" alt="" />` : '<span class="compare-image-empty">⌂</span>'}</button><strong>${h(venue.name)}</strong></div></th>`).join('');
  const row = (label, render) => `<tr><th scope="row">${label}</th>${venues.map((venue) => `<td>${render(venue)}</td>`).join('')}</tr>`;
  openDialog({
    title: 'مقارنة القاعات',
    eyebrow: 'اختر الأنسب لمناسبتك',
    wide: true,
    body: `<div class="compare-table-wrap"><table class="compare-table"><thead><tr><th>المعيار</th>${header}</tr></thead><tbody>${row('الموقع', (venue) => `${h(venue.governorate)} · ${h(venue.city)} · ${h(venue.area)}`)}${row('السعر الأساسي', (venue) => money(venue.price, state.data.markets.find((market) => market.code === venue.market_code)?.currency_code))}${row('السعة', (venue) => `حتى ${number(venue.capacity)} ضيف`)}${row('التقييم', (venue) => `☆ ${number(venue.rating)} · ${number(venue.reviews)} تقييمًا`)}${row('النوع', (venue) => h(venue.type))}${row('المزايا', (venue) => venue.features.map((feature) => `<span class="feature-pill">${h(feature)}</span>`).join(' ') || '—')}${row('الصور', (venue) => `${number((venue.media || []).filter((item) => item.kind === 'image').length + (venue.image ? 1 : 0))} صور`)}${row('الإجراء', (venue) => `<button class="button button-primary button-small" data-dialog-action="book-venue:${h(venue.id)}">احجز هذه القاعة</button>`)}</tbody></table></div>`,
    buttons: [{ label: 'إغلاق المقارنة', action: 'close' }],
  });
}

function localFutureDate(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function confirmAction(title, text, label, action) {
  openDialog({
    title,
    eyebrow: 'تأكيد الإجراء',
    body: `<p class="help-text" style="font-size:11px;line-height:2">${text}</p>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label, className: 'button-primary', action: 'confirm' }],
  });
  state.confirmAction = action;
}

async function approveBooking(id) {
  const result = await api(`/api/bookings/${encodeURIComponent(id)}/approve`, { method: 'POST', body: {} });
  closeDialog();
  await refresh({ message: 'وافق صاحب القاعه. ينتظر الحجز دفع العميل.' });
  return result;
}

function rejectBooking(id) {
  openDialog({
    title: 'رفض طلب الحجز',
    eyebrow: 'اكتب سببًا واضحًا للعميل',
    body: '<label class="form-field"><span>سبب الرفض <b>*</b></span><textarea name="reason" minlength="5" maxlength="500" required></textarea></label>',
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'رفض الطلب', className: 'button-danger', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/bookings/${encodeURIComponent(id)}/reject`, { method: 'POST', body: { reason: form.get('reason') } });
      closeDialog();
      await refresh({ message: 'سُجل الرفض وأُرسل سببه إلى العميل.' });
    },
  });
}

async function verifyPayment(id) {
  await api(`/api/bookings/${encodeURIComponent(id)}/verify-payment`, { method: 'POST', body: {} });
  closeDialog();
  await refresh({ message: 'تم قبول الإيصال وتأكيد الحجز.' });
}

function rejectPayment(id) {
  openDialog({
    title: 'رفض إيصال التحويل',
    eyebrow: 'يُعاد الحجز إلى انتظار الدفع',
    body: '<label class="form-field"><span>سبب رفض الإيصال <b>*</b></span><textarea name="reason" minlength="5" maxlength="500" required placeholder="مثال: المبلغ أو اسم المحول غير ظاهر بوضوح."></textarea></label>',
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'رفض الإيصال', className: 'button-danger', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/bookings/${encodeURIComponent(id)}/reject-payment`, { method: 'POST', body: { reason: String(form.get('reason') || '').trim() } });
      closeDialog();
      await refresh({ message: 'رُفض الإيصال وأُرسل للعميل سبب الرفض.' });
    },
  });
}

function payBooking(id) {
  const booking = state.data.bookings.find((item) => item.id === id);
  const transfer = Boolean(state.data.transferAccount);
  const preferredMethod = localStorage.getItem(`${customerPreferenceKey()}paymentMethod`) || 'bank_card';
  const savedMethod = preferredMethod;
  const thawani = cardThroughThawani();
  // Until the administrator opens real checkout, cards stay unavailable instead of falling back to a simulation.
  const cardOpen = Boolean(state.data.thawaniCheckout) || !thawani;
  openDialog({
    title: 'اختر طريقة الدفع',
    eyebrow: paymentText('محاكاة دفع آمنة', 'دفع آمن'),
    wide: false,
    body: `<div class="payment-summary"><span>إجمالي الحجز</span><strong>${booking ? money(booking.total, booking.currency) : '—'}</strong></div><div class="payment-methods">
      ${thawani ? `<label class="payment-method"><input type="radio" name="payment_method" value="thawani" ${!cardOpen ? 'disabled' : savedMethod !== 'bank_transfer' ? 'checked' : ''}><span class="payment-method-icon">▰</span><span><strong>بطاقة بنكية</strong><small>${cardOpen ? paymentText('تنتقل إلى صفحة الدفع الآمنة · بيئة الاختبار', 'تنتقل إلى صفحة الدفع الآمنة لإتمام الدفع') : 'الدفع بالبطاقة غير متاح حاليًا'}</small></span></label>` : `<label class="payment-method"><input type="radio" name="payment_method" value="bank_card" ${savedMethod === 'bank_card' ? 'checked' : ''}><span class="payment-method-icon">▰</span><span><strong>بطاقة بنكية</strong><small>فيزا أو ماستر كارد · تجريبية</small></span></label>
      <label class="payment-method"><input type="radio" name="payment_method" value="digital_wallet" ${savedMethod === 'digital_wallet' ? 'checked' : ''}><span class="payment-method-icon">◉</span><span><strong>محفظة رقمية</strong><small>محفظة تجريبية عامة</small></span></label>
      <label class="payment-method"><input type="radio" name="payment_method" value="apple_pay" ${savedMethod === 'apple_pay' ? 'checked' : ''}><span class="payment-method-icon">●</span><span><strong>Apple Pay</strong><small>دفع تجريبي عبر آيفون أو متصفح آبل</small></span></label>
      <label class="payment-method"><input type="radio" name="payment_method" value="samsung_pay" ${savedMethod === 'samsung_pay' ? 'checked' : ''}><span class="payment-method-icon">S</span><span><strong>Samsung Pay</strong><small>دفع تجريبي عبر أجهزة سامسونج</small></span></label>`}
      <label class="payment-method"><input type="radio" name="payment_method" value="bank_transfer" ${!transfer ? 'disabled' : savedMethod === 'bank_transfer' ? 'checked' : ''}><span class="payment-method-icon">⇄</span><span><strong>تحويل بنكي</strong><small>${transfer ? 'حوّل المبلغ إلى حساب منصة أنس وأرفق الإيصال' : 'التحويل غير متاح حاليًا'}</small></span></label>
    </div><div id="bank-transfer-details" class="bank-transfer-details" ${transfer && savedMethod === 'bank_transfer' ? '' : 'hidden'}>${booking ? transferAccountMarkup(booking.total, booking.currency) : ''}</div><p class="help-text payment-note">${paymentText('لا تُجمع تفاصيل البطاقة ولا تُخصم أموال حقيقية في وضع التجربة.', 'تُدخل بيانات البطاقة في صفحة بوابة الدفع فقط، ولا يراها أنس ولا يحفظها.')}</p>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: paymentText('تأكيد الدفع التجريبي', 'متابعة الدفع'), className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const paymentMethod = String(form.get('payment_method') || '');
      if (!paymentMethod) return toast('اختر طريقة دفع متاحة.', true);
      if (paymentMethod === 'thawani') return startThawaniPayment(id);
      saveCustomerPreference('paymentMethod', paymentMethod);
      const body = { payment_method: paymentMethod };
      if (paymentMethod === 'bank_transfer') {
        body.receipt_data_url = await readReceipt(form);
        if (!body.receipt_data_url) return;
      }
      await api(`/api/bookings/${encodeURIComponent(id)}/pay`, { method: 'POST', body });
      closeDialog();
      await refresh({ message: paymentMethod === 'bank_transfer' ? 'أُرسل الإيصال وينتظر مراجعة الإدارة.' : 'اكتمل الدفع وتأكد الحجز.' });
    },
  });
  document.querySelectorAll('input[name="payment_method"]').forEach((input) => {
    input.addEventListener('change', () => {
      const details = document.getElementById('bank-transfer-details');
      if (details) details.hidden = input.value !== 'bank_transfer';
    });
  });
}

/** Whole days from today in Muscat to the event date, the way the server counts them for refunds. */
function daysUntil(date) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
}

function cancelBooking(id) {
  const booking = findBooking(id);
  const paid = booking?.status === 'confirmed' && booking.payment_status === 'paid';
  let text = 'سيُلغى الطلب ويُتاح التاريخ لغيرك.';
  let label = 'تأكيد الإلغاء';
  if (paid) {
    const left = daysUntil(booking.date);
    const refundable = booking.cancellation_policy === 'deadline' && left >= Number(booking.cancellation_days);
    const amount = money(booking.total, booking.currency);
    if (refundable) {
      text = `<strong>سيُسترد لك الإيجار كاملًا.</strong><br>المبلغ: ${amount}<br>باقي على المناسبة ${number(left)} أيام، وسياسة القاعة تسمح بالاسترداد قبلها بـ${number(booking.cancellation_days)} أيام على الأقل.<br>${paymentText('التسجيل تجريبي ولا يحول أموالًا حقيقية.', 'تحوّل الإدارة المبلغ المستحق إلى حسابك البنكي؛ أضفه من الإعدادات ← حساب استرداد المبالغ.')}`;
    } else {
      text = `<strong>لن يُسترد المبلغ المدفوع إذا ألغيت الآن.</strong><br>المبلغ: ${amount}<br>${booking.cancellation_policy === 'deadline'
        ? `باقي على المناسبة ${number(left)} أيام، وسياسة القاعة تسمح بالاسترداد فقط قبلها بـ${number(booking.cancellation_days)} أيام على الأقل.`
        : 'سياسة هذه القاعة لا تسمح باسترداد الإيجار عند الإلغاء.'}`;
      label = 'إلغاء دون استرداد';
    }
  }
  confirmAction('إلغاء طلب الحجز', text, label, async () => {
    const result = await api(`/api/bookings/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} });
    state.confirmAction = null;
    closeDialog();
    await refresh({ message: !paid ? 'أُلغي الطلب.' : result.refund_due > 0 ? 'أُلغي الحجز، وسيُعاد لك الإيجار.' : 'أُلغي الحجز دون استرداد.' });
  });
}

async function requestReschedule(id) {
  const booking = bookingByIdOrToast(id);
  if (!booking) return;
  const { services = [] } = await api(`/api/customer/events/${encodeURIComponent(id)}`);
  const active = services.filter((item) => ['pending', 'awaiting_payment', 'confirmed'].includes(item.status));
  const servicePolicy = (item) => item.cancellation_policy === 'deadline'
    ? `يسمح بالإلغاء واسترداد المبلغ قبل الموعد بـ${number(item.cancellation_days)} أيام`
    : 'لا يسمح بالإلغاء واسترداد المبلغ';
  const warning = active.length
    ? `<div class="receipt-review"><strong>لديك خدمات محجوزة في ${dateLabel(booking.date)}</strong><ul>${active.map((item) => `<li>${h(item.service_name)} · ${h(item.provider_name)} · ${servicePolicy(item)}</li>`).join('')}</ul><small>تبقى هذه الخدمات على موعدها الحالي ولا تنتقل مع القاعة. تغيير موعدها أو إلغاؤها مسؤوليتك وفق سياسة كل مقدم خدمة.</small></div><label class="checkbox-field"><input type="checkbox" name="accept_services" required> <span>قرأت سياسات الخدمات وأتحمل مسؤولية تغيير موعدها</span></label>`
    : '';
  openDialog({
    title: 'طلب تغيير موعد الحجز', eyebrow: h(booking.venue),
    body: `<p class="help-text">موعدك الحالي ${dateLabel(booking.date)}. يُسمح بتغيير واحد فقط، ويصبح نافذًا بعد موافقة صاحب القاعة. يبقى المبلغ المدفوع كما هو.</p><label class="form-field"><span>التاريخ الجديد <b>*</b></span><input name="date" type="date" min="${localFutureDate(1)}" required /></label>${warning}`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال الطلب', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const date = String(form.get('date') || '');
      if (!date) return toast('اختر التاريخ الجديد من التقويم.', true);
      if (active.length && !form.get('accept_services')) return toast('أكد أنك قرأت سياسات الخدمات المرتبطة.', true);
      await api(`/api/bookings/${encodeURIComponent(id)}/reschedule`, { method: 'POST', body: { date, accept_services: Boolean(form.get('accept_services')) } });
      closeDialog();
      await refresh({ message: 'أُرسل طلب تغيير الموعد إلى صاحب القاعة.' });
    },
  });
  initializeBookingCalendar({ id: booking.venue_id, name: booking.venue });
}

function rejectReschedule(id) {
  openDialog({
    title: 'رفض تغيير الموعد', eyebrow: 'يبقى الحجز على موعده الحالي',
    body: '<label class="form-field"><span>سبب الرفض <b>*</b></span><textarea name="reason" minlength="5" maxlength="500" required></textarea></label>',
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'رفض الطلب', className: 'button-danger', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/bookings/${encodeURIComponent(id)}/reschedule-reject`, { method: 'POST', body: { reason: form.get('reason') } });
      closeDialog();
      await refresh({ message: 'رُفض طلب تغيير الموعد وأُبلغ العميل.' });
    },
  });
}

function approveReschedule(id) {
  const booking = bookingByIdOrToast(id);
  if (!booking) return;
  confirmAction('الموافقة على الموعد الجديد', `ينتقل الحجز من ${dateLabel(booking.date)} إلى ${dateLabel(booking.reschedule_date)}، ويُتاح التاريخ القديم لغيره.`, 'الموافقة', async () => {
    await api(`/api/bookings/${encodeURIComponent(id)}/reschedule-approve`, { method: 'POST', body: {} });
    state.confirmAction = null;
    closeDialog();
    await refresh({ message: 'تغير موعد الحجز وأُبلغ العميل.' });
  });
}

function recordRefund(id) {
  const booking = bookingByIdOrToast(id);
  if (!booking) return;
  openDialog({
    title: paymentText('تسجيل الإرجاع التجريبي', 'إرجاع المبلغ'), eyebrow: paymentText('تسوية تجريبية', 'إرجاع مبلغ'),
    body: `<p class="help-text">المبلغ ${money(booking.refund_due, booking.currency)}. ${paymentText('هذا تسجيل لمحاكاة فقط ولا ينفذ تحويلًا.', 'حوّل المبلغ إلى حساب العميل البنكي ثم اكتب مرجع التحويل.')}</p><label class="form-field"><span>مرجع التسجيل *</span><input name="reference" minlength="2" maxlength="100" required /></label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'تسجيل', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/bookings/${encodeURIComponent(id)}/record-refund`, { method: 'POST', body: { reference: String(form.get('reference') || '') } });
      closeDialog();
      await refresh({ message: 'سُجل الإرجاع.' });
    },
  });
}

function bookingDetails(id) {
  const booking = bookingByIdOrToast(id);
  if (booking) displayBooking(booking);
}

async function openReview(id) {
  const booking = bookingByIdOrToast(id);
  if (!booking) return;
  const venue = state.data.venues.find((item) => item.id === booking.venue_id);
  if (!venue || booking.status !== 'confirmed') return toast('التقييم متاح بعد الدفع وتأكيد الحجز.', true);
  await api(`/api/bookings/${encodeURIComponent(booking.id)}/review-eligibility`);
  const aspects = reviewAspects('venue');
  openDialog({
    title: 'قيّمي تجربتك',
    eyebrow: h(venue.name),
    body: `<p class="help-text">التقييم متاح لمدة خمسة أيام بعد انتهاء الحجز.</p><div class="form-grid review-criteria-grid">${aspectFields(aspects)}<label class="form-field full"><span>تعليقك (اختياري)</span><textarea name="message" maxlength="500"></textarea></label></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال التقييم', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const criteria = Object.fromEntries(aspects.map(([key]) => [key, Number(form.get(`criteria_${key}`))]));
      await api(`/api/venues/${encodeURIComponent(venue.id)}/reviews`, {
        method: 'POST', body: { booking_id: booking.id, criteria, message: form.get('message') },
      });
      closeDialog();
      await refresh({ message: 'شكرًا لك! سُجل تقييمك.' });
    },
  });
}

function openSupportForm(id) {
  openDialog({
    title: 'تواصل مع الدعم',
    eyebrow: `طلب المساعدة · ${h(id)}`,
    body: '<label class="form-field"><span>كيف نساعدك؟ <b>*</b></span><textarea name="message" minlength="10" maxlength="1000" required placeholder="لا ترسل أي بيانات بطاقة أو معلومات حساسة."></textarea></label>',
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال للدعم', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/bookings/${encodeURIComponent(id)}/support`, { method: 'POST', body: { message: form.get('message') } });
      closeDialog();
      await refresh({ keepPage: true, message: 'وصل طلبك إلى فريق الدعم.' });
    },
  });
}

const BLOCKED_REASONS = [['external', 'حجز خارجي'], ['maintenance', 'صيانة'], ['private', 'مناسبة خاصة'], ['other', 'سبب آخر']];
const blockedReasonLabel = (reason) => BLOCKED_REASONS.find(([value]) => value === reason)?.[1] || 'محجوب';
const blockedReasonFields = () => `<label class="form-field"><span>سبب الإغلاق</span><select name="reason"><option value="">بدون سبب</option>${BLOCKED_REASONS.map(([value, label]) => `<option value="${value}" ${value === 'external' ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="form-field"><span>ملاحظة لك (لا تظهر للعملاء)</span><input name="note" maxlength="120" placeholder="مثال: حجز هاتفي باسم أبو محمد" /></label>`;

function openVenueAvailability(venue) {
  const blockedDates = venue.blocked_details || (venue.blocked_dates || []).map((date) => ({ date, reason: '', note: '' }));
  const datesList = blockedDates.length
    ? `<ul class="blocked-date-list">${blockedDates.map(({ date, reason, note }) => `<li><span>${dateLabel(date)} <small class="blocked-reason">${h(blockedReasonLabel(reason))}${note ? ` · ${h(note)}` : ''}</small></span><button class="button button-soft button-small" type="button" data-action="remove-unavailable-date" data-id="${h(venue.id)}" data-date="${h(date)}">إتاحة هذا اليوم</button></li>`).join('')}</ul>`
    : '<p class="help-text">لا توجد تواريخ محجوبة لهذه القاعة.</p>';
  openDialog({
    title: 'إدارة تواريخ الإشغال',
    eyebrow: h(venue.name),
    body: `<label class="form-field"><span>اختر يومًا لإغلاقه أمام الحجوزات <b>*</b></span><input name="date" type="date" min="${localFutureDate(1)}" required /></label><div class="form-grid">${blockedReasonFields()}</div><p class="help-text">سيظهر اليوم مغلقًا للعملاء، ويرفض الخادم أي طلب حجز عليه. لا يمكن إغلاق يوم عليه طلب حجز قائم.</p><button class="button button-soft" type="button" data-action="manage-availability-range" data-id="${h(venue.id)}">حجب أو إتاحة فترة</button><div class="blocked-date-section"><strong>التواريخ المحجوبة</strong>${datesList}</div>`,
    buttons: [{ label: 'إغلاق', action: 'close' }, { label: 'حفظ اليوم كمحجوز', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/venues/${encodeURIComponent(venue.id)}/unavailable-dates`, {
        method: 'PUT',
        body: { date: String(form.get('date') || ''), blocked: true, reason: String(form.get('reason') || ''), note: String(form.get('note') || '') },
      });
      closeDialog();
      await refresh({ keepPage: true, message: 'أُغلق التاريخ أمام الحجوزات.' });
    },
  });
}

function openAvailabilityRange({ endpoint, eyebrow, extraHelp = '', reasons = false }) {
  openDialog({
    title: 'حجب أو إتاحة فترة',
    eyebrow,
    body: `<div class="form-grid"><label class="form-field"><span>من تاريخ <b>*</b></span><input name="start" type="date" required /></label><label class="form-field"><span>إلى تاريخ <b>*</b></span><input name="end" type="date" required /></label><label class="form-field full"><span>الإجراء</span><select name="blocked"><option value="true">حجب الفترة</option><option value="false">إتاحة الفترة</option></select></label>${reasons ? blockedReasonFields() : ''}</div><p class="help-text">يشمل التحديد يوم البداية والنهاية، بحد أقصى ٣٦٦ يومًا. لا تُحجب أي أيام إذا تضمنت الفترة حجزًا قائمًا. الإتاحة تزيل الحجب اليدوي فقط.</p>${extraHelp ? `<p class="help-text">${h(extraHelp)}</p>` : ''}<div id="venue-range-conflicts" class="venue-range-conflicts" role="alert" hidden></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'تطبيق على الفترة', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const dialog = activeDialog;
      const blocked = form.get('blocked') === 'true';
      const conflicts = document.getElementById('venue-range-conflicts');
      if (conflicts) { conflicts.hidden = true; conflicts.textContent = ''; }
      let result;
      try {
        result = await api(endpoint, {
          method: 'PUT',
          body: { start: String(form.get('start') || ''), end: String(form.get('end') || ''), blocked,
            ...(reasons && blocked ? { reason: String(form.get('reason') || ''), note: String(form.get('note') || '') } : {}) },
        });
      } catch (error) {
        if (error.code !== 'date_range_has_bookings' || !Array.isArray(error.conflictDates) || !conflicts || activeDialog !== dialog) throw error;
        conflicts.innerHTML = `<strong>${h(error.message)}</strong><ul>${error.conflictDates.map((date) => `<li dir="ltr">${h(date)}</li>`).join('')}</ul>`;
        conflicts.hidden = false;
        return;
      }
      if (activeDialog === dialog) closeDialog();
      await refresh({ keepPage: true, message: result.changed
        ? (blocked ? 'حُجبت الفترة المحددة.' : 'أُزيل الحجب اليدوي عن الفترة المحددة.')
        : 'لم تتغير حالة أي تاريخ في الفترة المحددة.' });
    },
  });
}

function openVenueAvailabilityRange(venue) {
  openAvailabilityRange({ endpoint: `/api/venues/${encodeURIComponent(venue.id)}/unavailable-date-range`, eyebrow: h(venue.name), reasons: true });
}

function openCalendarAvailability() {
  const venues = ownerVenues();
  if (venues.length === 1) return openVenueAvailability(venues[0]);
  openDialog({
    title: 'إدارة تواريخ القاعات',
    body: venues.length
      ? `<div class="blocked-date-list">${venues.map((venue) => `<button class="button button-soft" type="button" data-action="manage-availability" data-id="${h(venue.id)}">${h(venue.name)}</button>`).join('')}</div>`
      : '<p class="help-text">لا توجد قاعات مرتبطة بحسابك.</p>',
    buttons: [{ label: 'إغلاق', action: 'close' }],
  });
}

function venuePackageEditorRow(item = {}, index = 0) {
  const includes = Array.isArray(item.includes) ? item.includes.join('، ') : '';
  const serviceOptions = !Array.isArray(state.data.serviceBookings) ? '' : PROVIDER_CATEGORIES.map(([id, label]) => {
    const value = item.included_services?.[id];
    return `<label class="form-field"><span>${h(label)}</span><select name="package_service_${h(id)}"><option value="" ${value === undefined ? 'selected' : ''}>غير محدد</option><option value="yes" ${value === true ? 'selected' : ''}>مشمول</option><option value="no" ${value === false ? 'selected' : ''}>غير مشمول</option></select></label>`;
  }).join('');
  return `<fieldset class="venue-package-row"><legend>الباقة ${number(index + 1)}</legend><label class="form-field"><span>اسم الباقة <b>*</b></span><input name="package_name" maxlength="60" required value="${h(item.name || '')}" /></label><label class="form-field"><span>السعر <b>*</b></span><input name="package_price" type="number" min="1" max="1000000" step="0.01" required value="${h(item.price ?? '')}" /></label><label class="form-field full"><span>ماذا تشمل الباقة؟</span><textarea name="package_includes" maxlength="400" placeholder="افصل بين المزايا بفاصلة">${h(includes)}</textarea></label>${serviceOptions}<button class="button button-danger button-small" type="button" data-remove-package>إزالة الباقة</button></fieldset>`;
}

function addOrEditVenue(venue = null) {
  const edit = Boolean(venue);
  const setupIncomplete = venue?.setup_complete === false;
  const markets = state.data.markets.filter((market) => market.active);
  const configuredTypes = state.data.venueTypes || [];
  const venueTypes = configuredTypes.filter((type) => type.active).map((type) => type.name);
  if (venue?.type && !venueTypes.includes(venue.type)) venueTypes.push(venue.type);
  const marketCode = venue?.market_code || markets[0]?.code || 'OM';
  const governorate = governorateForVenue(venue, marketCode);
  const expiryMinimum = venue?.offer_expires_at && venue.offer_expires_at < localFutureDate(1) ? undefined : localFutureDate(1);
  const packages = setupIncomplete ? [{ name: '', price: '', includes: [] }] : venue?.packages?.length ? venue.packages : [
    { name: 'الباقة الأساسية', price: venue?.price || 250, includes: ['استخدام القاعة'] },
    { name: 'الباقة الذهبية', price: Number(((venue?.price || 250) * 1.35).toFixed(2)), includes: ['استخدام القاعة', 'تنسيق الطاولات', 'ضيافة أساسية'] },
    { name: 'الباقة الملكية', price: Number(((venue?.price || 250) * 1.8).toFixed(2)), includes: ['استخدام القاعة', 'تنسيق فاخر', 'ضيافة مميزة'] },
  ];
  const packageEditor = `<section class="venue-package-editor form-field full"><div class="section-heading"><div><h2>باقات القاعة</h2><p>حدد اسم كل باقة وسعرها والخدمات التي تشملها.</p></div><button class="button button-soft button-small" type="button" id="add-venue-package" ${packages.length >= 5 ? 'disabled' : ''}>+ إضافة باقة</button></div><div id="venue-package-list">${packages.slice(0, 5).map((item, index) => venuePackageEditorRow(item, index)).join('')}</div></section>`;
  const bookingTimes = `${renderFormField('وقت دخول العميل', 'booking_start', venue?.booking_start || '', { type: 'time' })}${renderFormField('وقت خروج العميل', 'booking_end', venue?.booking_end || '', { type: 'time' })}<p class="help-text form-field full">حدد الوقتين في اليوم نفسه؛ سيظهران للعميل دون إمكانية تعديلهما.</p>`;
  const cancellationItem = venuePolicyItems().some((item) => item.system_key === 'cancellation');
  const depositField = `${renderFormField('مبلغ التأمين', 'deposit', venue?.deposit ?? 0, { type: 'number', min: 0, max: 1000000, step: 0.01 })}
    ${cancellationItem ? '' : `<label class="form-field"><span>سياسة استرداد الإيجار عند الإلغاء</span><select name="cancellation_policy"><option value="non_refundable" ${venue?.cancellation_policy !== 'deadline' ? 'selected' : ''}>غير قابل للاسترداد</option><option value="deadline" ${venue?.cancellation_policy === 'deadline' ? 'selected' : ''}>استرداد كامل قبل الموعد بفترة محددة</option></select></label>
    ${renderFormField('الحد الأدنى للأيام قبل الموعد', 'cancellation_days', venue?.cancellation_days ?? 1, { type: 'number', min: 1, max: 365, step: 1 })}`}
    <p class="help-text form-field full">تستلم التأمين نقدًا من العميل، وتعيده له بعد المناسبة إذا لم يكن هناك ضرر. لا يدخل التأمين في مبلغ الحجز، ولا تستلمه المنصة. أي تغيير هنا يُطبّق على الحجوزات الجديدة فقط، وإذا ألغى العميل حجزًا لا يُسترد إيجاره يبقى الإيجار لك بعد خصم عمولة المنصة.</p>`;
  const policyFields = `${policyAnswersSection(venue)}<label class="form-field full"><span>ملاحظات إضافية عن سياسات القاعة</span><textarea name="policies" maxlength="2000" placeholder="مثل قواعد الضيافة واستخدام المرافق.">${h(venue?.policies || '')}</textarea></label>`;
  const adminFields = state.user.role === 'admin'
    ? `<div class="form-field"><span>رقم القاعة الإلكتروني</span><strong dir="ltr">${h(venue?.venue_number || 'يُنشأ تلقائيًا عند الحفظ')}</strong></div>${renderFormField('رقم الترخيص', 'license_number', venue?.license_number || '', { required: false })}<label class="form-field full"><span>سياسة تعديل الحجز</span><textarea name="change_policy" maxlength="1000">${h(venue?.change_policy || '')}</textarea></label><label class="form-field full"><span>معلومات التقسيط (للعرض فقط)</span><textarea name="installment_details" maxlength="500" placeholder="تظهر للعميل كمعلومة، ولا تفعّل تقسيطًا داخل النظام.">${h(venue?.installment_details || '')}</textarea></label>`
    : '';
  const municipalAttachments = (venue?.media || []).filter((item) => item.kind === 'attachment');
  const municipalLicenseField = state.user.role === 'owner'
    ? `${municipalAttachments.length
      ? `<div class="form-field full venue-existing-files"><span>الترخيص البلدي الحالي</span>${municipalAttachments.map((item) => `<a href="${h(item.path)}" target="_blank" rel="noopener noreferrer">${h(item.name)}</a>`).join('')}</div>`
      : ''}<label class="form-field full"><span>ملف الترخيص البلدي ${setupIncomplete ? '<b>*</b>' : ''}</span><input type="file" name="municipal_license" accept="application/pdf,image/jpeg,image/png,image/webp" ${setupIncomplete ? 'required' : ''} /><small class="help-text">${municipalAttachments.length ? 'اتركه فارغًا للإبقاء على الترخيص الحالي.' : 'ارفع الترخيص البلدي للقاعة.'}</small></label>`
    : '';
  const existingGallery = (venue?.media || []).filter((item) => item.kind === 'image' && item.path !== venue.image);
  const venueMediaPreview = edit
    ? `<section class="venue-existing-media form-field full">
        <h2>الملفات والصور الحالية</h2>
        ${venue?.image ? `<div class="venue-existing-image" data-image-path="${h(venue.image)}"><span>صورة الغلاف الحالية</span><a href="${h(venue.image)}" target="_blank" rel="noopener noreferrer"><img src="${h(venue.image)}" alt="صورة الغلاف الحالية" /></a><button type="button" class="button button-danger button-small" data-delete-venue-image="">حذف الصورة</button></div>` : ''}
        ${existingGallery.length
          ? `<div><span>صور المعرض الحالية</span><div class="venue-existing-gallery">${existingGallery.map((item) => `<div class="venue-existing-image" data-image-path="${h(item.path)}"><a href="${h(item.path)}" target="_blank" rel="noopener noreferrer"><img src="${h(item.path)}" alt="${h(item.name)}" /><small>${h(item.name)}</small></a><button type="button" class="button button-danger button-small" data-delete-venue-image="${h(item.id)}">حذف الصورة</button></div>`).join('')}</div></div>`
          : '<p class="help-text">لا توجد صور معرض مرفوعة مسبقًا.</p>'}
      </section>`
    : '';
  const missingSetupNotice = setupIncomplete
    ? '<p class="help-text form-field full">هذه مسودة أُنشئت بعد الموافقة على طلبك. أدخل السعة والسعر وأكمل الباقة وملف الترخيص وبيانات البنك لإرسالها لمراجعة النشر.</p>'
    : '';
  const body = `<div class="form-grid">${renderFormField('اسم القاعة', 'name', venue?.name || '')}<label class="form-field"><span>المحافظة <b>*</b></span><select name="governorate" id="venue-governorate" required>${governorateOptions(marketCode, governorate)}</select></label><label class="form-field"><span>الولاية <b>*</b></span><select name="city" id="venue-city" required>${wilayaOptions(marketCode, governorate, venue?.city || '')}</select></label>${renderFormField('المنطقة / الحي', 'area', venue?.area || '')}${renderFormField('السعة (ضيف)', 'capacity', setupIncomplete ? '' : venue?.capacity || 200, { type: 'number', min: 1, max: 20000 })}${renderFormField('سعر الباقة الأساسية', 'price', setupIncomplete ? '' : venue?.price || 250, { type: 'number', min: 1, max: 1000000, step: 0.01 })}<label class="form-field"><span>نوع القاعة</span><select name="type" required>${venueTypes.map((type, index) => { const hidden = configuredTypes.some((item) => item.name === type && !item.active); return `<option value="${h(type)}" ${venue?.type === type || (!venue && index === 0) ? 'selected' : ''}>${h(type)}${hidden ? ' (مخفي)' : ''}</option>`; }).join('')}</select></label><label class="form-field"><span>السوق</span><select name="market_code" id="venue-market">${markets.map((market) => `<option value="${h(market.code)}" ${marketCode === market.code ? 'selected' : ''}>${h(market.name)}</option>`).join('')}</select></label>${renderFacilityPicker(venue?.features || [])}${policyFields}${adminFields}<label class="form-field full"><span>عنوان العرض (اختياري)</span><input name="offer_title" maxlength="120" value="${h(venue?.offer_title || '')}" placeholder="مثال: خصم الحجوزات المبكرة" /></label><label class="form-field full"><span>تفاصيل العرض</span><textarea name="offer_description" maxlength="500" placeholder="اكتب شروط العرض باختصار.">${h(venue?.offer_description || '')}</textarea></label>${renderFormField('تاريخ انتهاء العرض (اختياري)', 'offer_expires_at', venue?.offer_expires_at || '', { type: 'date', min: expiryMinimum, required: false })}${renderFormField('اسم البنك', 'bank_name', venue?.bank_name || '', { required: false })}${renderFormField('اسم صاحب الحساب', 'bank_account_name', venue?.bank_account_name || '', { required: false })}${renderFormField('IBAN', 'bank_iban', venue?.bank_iban || '', { required: false })}${renderFormField('رقم الحساب البنكي', 'bank_account_number', venue?.bank_account_number || '', { required: false, max: 24 })}${edit && state.user.role === 'owner' ? '<p class="help-text form-field full">تغيير بيانات البنك ينتظر موافقة الإدارة، وتُحوَّل المستحقات إلى الحساب الحالي حتى الموافقة.</p>' : ''}${state.user.role === 'admin' ? `<label class="form-field full"><span>مالك القاعة (معرّف الحساب اختياري)</span><input name="owner_id" value="${h(venue?.owner_id || '')}" placeholder="اتركه فارغًا لإدارة المنصة" /></label>` : ''}${municipalLicenseField}${venueMediaPreview}<label class="form-field full"><span>صورة الغلاف (JPEG/PNG/WebP)</span><input type="file" name="image" accept="image/jpeg,image/png,image/webp" /></label><label class="form-field full"><span>صور إضافية (حتى 30 صورة)</span><input type="file" name="gallery" accept="image/jpeg,image/png,image/webp" multiple /></label>${missingSetupNotice}${edit ? '' : '<p class="help-text form-field full">ستكون القاعة الجديدة بانتظار مراجعة الإدارة قبل النشر. وبيانات البنك مطلوبة لصاحب القاعه عند إنشاء القاعة.</p>'}</div>`;
  openDialog({
    title: edit ? 'تعديل بيانات القاعة' : 'إضافة قاعة',
    eyebrow: 'ملف القاعة · البيانات محفوظة على الخادم',
    body: body.replace(/<\/div>$/, `${bookingTimes}${depositField}${packageEditor}${venueLocationPickerMarkup(venue)}</div>`),
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: edit ? 'حفظ التعديلات' : 'إضافة القاعة', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const image = form.get('image');
      const galleryFiles = form.getAll('gallery').filter((file) => file instanceof File && file.size);
      const municipalLicense = form.get('municipal_license');
      if (state.user.role === 'owner' && setupIncomplete && (!(municipalLicense instanceof File) || !municipalLicense.size)) {
        toast('ملف الترخيص البلدي إلزامي لصاحب القاعة.', true);
        return;
      }
      if (galleryFiles.length > 30) {
        toast('الحد الأقصى 30 صورة إضافية لكل مرة.', true);
        return;
      }
      if (galleryFiles.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
        || (municipalLicense instanceof File && municipalLicense.size
          && !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(municipalLicense.type))) {
        toast('الصور JPEG أو PNG أو WebP، وملف الترخيص PDF أو صورة فقط.', true);
        return;
      }
      const tooLarge = [image, ...galleryFiles].find((file) => file instanceof File && file.size > VENUE_PHOTO_MAX_BYTES);
      if (tooLarge) {
        toast(`الصورة «${tooLarge.name}» أكبر من 10 ميغابايت. اختر صورة أصغر.`, true);
        return;
      }
      const imageDataUrl = image instanceof File && image.size ? await venuePhotoDataUrl(image) : '';
      const data = Object.fromEntries(['name', 'governorate', 'city', 'area', 'type', 'market_code'].map((key) => [key, String(form.get(key) || '').trim()]));
      data.booking_start = String(form.get('booking_start') || '');
      data.booking_end = String(form.get('booking_end') || '');
      data.deposit = Number(form.get('deposit'));
      if (form.get('cancellation_policy') !== null) {
        data.cancellation_policy = String(form.get('cancellation_policy'));
        data.cancellation_days = Number(form.get('cancellation_days'));
      }
      data.policy_answers = takePolicyAnswers(typeof form.entries === 'function' ? Object.fromEntries(form.entries()) : {});
      data.policies = String(form.get('policies') || '').trim();
      if (state.user.role === 'admin') {
        data.license_number = String(form.get('license_number') || '').trim();
        data.change_policy = String(form.get('change_policy') || '').trim();
        data.installment_details = String(form.get('installment_details') || '').trim();
      }
      data.latitude = String(form.get('latitude') || '').trim();
      data.longitude = String(form.get('longitude') || '').trim();
      data.capacity = Number(form.get('capacity'));
      data.features = readFacilityPicker(form);
      const packageNames = form.getAll('package_name').map(String);
      const packagePrices = form.getAll('package_price').map(Number);
      const packageIncludes = form.getAll('package_includes').map(String);
      const packageServices = Object.fromEntries(PROVIDER_CATEGORIES.map(([id]) => [id, form.getAll(`package_service_${id}`).map(String)]));
      data.packages = packageNames.map((name, index) => ({
        name: name.trim(),
        price: packagePrices[index],
        includes: packageIncludes[index].split(/[,،]/).map((item) => item.trim()).filter(Boolean),
        included_services: Object.fromEntries(PROVIDER_CATEGORIES.flatMap(([id]) => packageServices[id][index]
          ? [[id, packageServices[id][index] === 'yes']] : [])),
      })).filter((item) => item.name);
      data.price = Math.min(...data.packages.map((item) => item.price));
      data.offer_title = String(form.get('offer_title') || '').trim();
      data.offer_description = String(form.get('offer_description') || '').trim();
      data.offer_expires_at = String(form.get('offer_expires_at') || '').trim();
      data.bank_name = String(form.get('bank_name') || '').trim();
      data.bank_account_name = String(form.get('bank_account_name') || '').trim();
      data.bank_iban = String(form.get('bank_iban') || '').trim();
      data.bank_account_number = String(form.get('bank_account_number') || '').trim();
      if (state.user.role === 'admin' && form.get('owner_id')) data.owner_id = String(form.get('owner_id')).trim();
      const result = edit
        ? await api(`/api/venues/${encodeURIComponent(venue.id)}`, { method: 'PATCH', body: data })
        : await api('/api/venues', { method: 'POST', body: data });
      let editRevision = result.edit_revision;
      if (imageDataUrl || galleryFiles.length
        || (municipalLicense instanceof File && municipalLicense.size)) {
        let currentFile = 'صورة الغلاف';
        try {
          if (imageDataUrl) {
            const uploaded = await api(`/api/venues/${encodeURIComponent(result.venue.id)}/image`, { method: 'POST', body: { data_url: imageDataUrl } });
            editRevision = uploaded.edit_revision || editRevision;
          }
          if (municipalLicense instanceof File && municipalLicense.size) {
            currentFile = municipalLicense.name;
            const dataUrl = await fileToDataUrl(municipalLicense);
            const uploaded = await api(`/api/venues/${encodeURIComponent(result.venue.id)}/media`, {
              method: 'POST',
              body: { name: municipalLicense.name, kind: 'attachment', data_url: dataUrl },
            });
            editRevision = uploaded.edit_revision || editRevision;
          }
          for (const file of galleryFiles) {
            currentFile = file.name;
            const kind = 'image';
            const dataUrl = await venuePhotoDataUrl(file);
            const uploaded = await api(`/api/venues/${encodeURIComponent(result.venue.id)}/media`, {
              method: 'POST',
              body: { name: file.name, kind, data_url: dataUrl },
            });
            editRevision = uploaded.edit_revision || editRevision;
          }
        } catch (error) {
          closeDialog();
          await refresh();
          toast(editRevision
            ? `حُفظت مسودة غير مرسلة، وتعذر رفع «${currentFile}»: ${error.message} أعد التعديل والحفظ لإرسالها.`
            : `حُفظت القاعة، لكن تعذر رفع «${currentFile}»: ${error.message}`, true);
          return;
        }
      }
      if (editRevision) {
        try {
          await api(`/api/venues/${encodeURIComponent(result.venue.id)}/edit/submit`, {
            method: 'POST', body: { revision: editRevision },
          });
        } catch (error) {
          closeDialog();
          await refresh();
          toast(`لم تُرسل التعديلات للمراجعة: ${error.message} راجع المسودة وأعد حفظها.`, true);
          return;
        }
      }
      closeDialog();
      await refresh({ message: editRevision ? 'أُرسلت التعديلات للمراجعة؛ تبقى النسخة المنشورة كما هي حتى الاعتماد.' : edit ? 'حُفظت تحديثات القاعة.' : 'أُضيفت القاعة. تتحقق الإدارة منها قبل النشر.' });
    },
  });
  bindFacilityPicker(document.getElementById('dialog-body'), document.querySelector('#dialog-body select[name="type"]'));
  document.querySelectorAll('#dialog-body [data-delete-venue-image]').forEach((button) => {
    button.addEventListener('click', () => {
      if (requestInFlight) return;
      const needsReview = state.user.role === 'owner' && (venue.status !== 'review' || Boolean(venue.edit_status));
      const confirmation = needsReview ? 'هل تريد طلب حذف هذه الصورة؟ لن يُنشر الحذف قبل موافقة المدير.' : 'هل تريد حذف هذه الصورة؟ يُحفظ الحذف فورًا.';
      if (!window.confirm(window.onsI18n?.getLanguage() === 'en' ? window.onsI18n.translate(confirmation) : confirmation)) return;
      const card = button.closest('[data-image-path]');
      const imagePath = card.dataset.imagePath;
      const imageId = button.dataset.deleteVenueImage;
      button.disabled = true;
      void run(async () => {
        try {
          const result = await api(`/api/venues/${encodeURIComponent(venue.id)}/${imageId ? `media/${encodeURIComponent(imageId)}` : 'image'}`, {
            method: 'DELETE', ...(imageId ? {} : { body: { image_path: imagePath } }),
          });
          const wasEditing = venue.edit_status === 'editing';
          if (venue.image === imagePath) venue.image = '';
          venue.media = (venue.media || []).filter((item) => item.kind !== 'image' || item.path !== imagePath);
          card.remove();
          if (result.edit_revision) {
            venue.edit_status = 'editing';
            venue.edit_revision = result.edit_revision;
            if (!wasEditing) {
              await api(`/api/venues/${encodeURIComponent(venue.id)}/edit/submit`, {
                method: 'POST', body: { revision: result.edit_revision },
              });
              venue.edit_status = 'pending';
            }
            toast(wasEditing ? 'أُضيف الحذف إلى المسودة؛ احفظ النموذج لإرسالها.' : 'أُرسل طلب حذف الصورة للمراجعة.');
          } else {
            toast('تم حذف الصورة.');
          }
        } finally {
          button.disabled = false;
        }
      });
    });
  });
  const packageList = document.getElementById('venue-package-list');
  const packagePriceInput = document.querySelector('#dialog-body input[name="price"]');
  if (packagePriceInput) packagePriceInput.readOnly = true;
  packageList?.addEventListener('input', (event) => {
    if (!event.target.matches('[name="package_price"]')) return;
    const prices = [...packageList.querySelectorAll('[name="package_price"]')]
      .map((input) => Number(input.value))
      .filter((price) => Number.isFinite(price) && price > 0);
    if (prices.length && packagePriceInput) packagePriceInput.value = String(Math.min(...prices));
  });
  packageList?.addEventListener('click', (event) => {
    const removeButton = event.target.closest('[data-remove-package]');
    if (!removeButton) return;
    const rows = packageList.querySelectorAll('.venue-package-row');
    if (rows.length <= 1) return toast('يجب الإبقاء على باقة واحدة على الأقل.', true);
    removeButton.closest('.venue-package-row').remove();
    packageList.querySelectorAll('.venue-package-row legend').forEach((legend, index) => {
      legend.textContent = `الباقة ${number(index + 1)}`;
    });
    document.getElementById('add-venue-package').disabled = packageList.querySelectorAll('.venue-package-row').length >= 5;
    const prices = [...packageList.querySelectorAll('[name="package_price"]')].map((input) => Number(input.value)).filter((price) => price > 0);
    if (prices.length && packagePriceInput) packagePriceInput.value = String(Math.min(...prices));
  });
  document.getElementById('add-venue-package')?.addEventListener('click', () => {
    const rows = packageList.querySelectorAll('.venue-package-row');
    if (rows.length >= 5) return;
    packageList.insertAdjacentHTML('beforeend', venuePackageEditorRow({}, rows.length));
    document.getElementById('add-venue-package').disabled = packageList.querySelectorAll('.venue-package-row').length >= 5;
  });
  if (packagePriceInput) {
    const priceLabel = packagePriceInput.closest('.form-field')?.querySelector('span');
    if (priceLabel) priceLabel.textContent = 'السعر الابتدائي (أقل سعر باقة)';
  }
  initializeVenueMapPicker(venue);
}

const VENUE_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
const VENUE_PHOTO_EDGE = 1920;

/**
 * A venue photo goes up at most 1920px on its long side, as JPEG: sharp on any screen, and usually under half a
 * megabyte, so pages open fast and the hosting does not fill. Small photos, and any the browser cannot redraw,
 * go up as they are.
 */
async function venuePhotoDataUrl(file) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, VENUE_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 600 * 1024) {
      bitmap.close();
      return fileToDataUrl(file);
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return fileToDataUrl(blob && blob.size < file.size ? blob : file);
  } catch {
    return fileToDataUrl(file);
  }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
    reader.readAsDataURL(file);
  });
}

async function ownerApplicationImages(files) {
  const selected = files.filter((file) => file instanceof File && file.size);
  if (selected.length > 8) throw new Error('يمكن إرفاق 8 صور كحد أقصى.');
  if (selected.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
    throw new Error('اختر صور JPEG أو PNG أو WebP فقط.');
  }
  if (selected.some((file) => file.size > 2 * 1024 * 1024)) {
    throw new Error('يجب ألا يتجاوز حجم كل صورة 2 ميغابايت.');
  }
  return Promise.all(selected.map(async (file) => ({
    name: file.name,
    data_url: await fileToDataUrl(file),
  })));
}

function editMarket(market) {
  openDialog({
    title: `إعداد ${h(market.name)}`,
    eyebrow: 'تطبق الإعدادات على الحجوزات الجديدة فقط',
    body: `<div class="form-grid">${renderFormField('الضريبة المحلية (%)', 'tax', market.tax, { type: 'number', min: 0, max: 50, step: 0.1 })}${renderFormField('رمز العملة', 'symbol', market.symbol, { max: 10, step: null })}<p class="help-text form-field full">${market.code === 'OM' ? `${number(Object.keys(market.governorates || {}).length)} محافظة و${number(market.cities.length)} ولاية متاحة تلقائيًا في قوائم القاعات والبحث.` : 'تُدار قائمة المدن من إعدادات السوق.'}</p><label class="form-field full"><span>حالة السوق</span><select name="active"><option value="true" ${market.active ? 'selected' : ''}>مفعّل</option><option value="false" ${!market.active ? 'selected' : ''}>متوقف مؤقتًا</option></select></label></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ الإعدادات', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/markets/${encodeURIComponent(market.code)}`, { method: 'PATCH', body: {
        tax: Number(form.get('tax')), symbol: form.get('symbol'), active: form.get('active') === 'true',
      } });
      closeDialog();
      await refresh({ message: 'حُفظت إعدادات السوق.' });
    },
  });
}

function openNotifications() {
  const notifications = state.data.notifications;
  const pushSetup = state.webPushConfigured && !state.user.is_guest
    ? state.user.push_enabled === false
      ? '<p class="help-text">أوقفت إشعارات الهاتف والمتصفح. فعّلها لتصلك تحديثات الحجز والدفع حتى عند إغلاق الصفحة.</p><button class="button button-primary button-small" type="button" data-action="enable-push">تفعيل الإشعارات</button>'
      : '<p class="help-text">فعّل إشعارات المتصفح لتصلك تحديثات أنس حتى عند إغلاق الصفحة.</p><button class="button button-primary button-small" type="button" data-action="enable-push">تفعيل إشعارات المتصفح</button> <button class="button button-soft button-small" type="button" data-action="disable-push">إيقاف الإشعارات</button>'
    : '';
  const content = `${pushSetup}${notifications.length
    ? `<div class="activity-list">${notifications.map((item) => `<div class="activity-item"><span class="activity-icon">♧</span><span class="activity-text"><strong>${h(item.title)}</strong><small>${h(item.detail)}</small></span><span class="activity-time">${dateLabel(item.created_at.slice(0, 10))}</span></div>`).join('')}</div>`
    : '<div class="empty-state"><span>♧</span><strong>لا توجد إشعارات بعد</strong><p>سيُبلغك أنس عند وجود تحديث جديد.</p></div>'}`;
  openDialog({ title: 'الإشعارات', eyebrow: state.user.is_guest ? 'التصفح كضيف' : 'تنبيهات حسابك من الخادم', body: content, buttons: [{ label: 'إغلاق', action: 'close' }] });
  if (notifications.some((item) => !item.read)) {
    api('/api/notifications/read', { method: 'POST', body: {} })
      .then(() => { state.data.notifications.forEach((item) => { item.read = true; }); renderHeader(); })
      .catch((error) => toast(error.message, true));
  }
}

function openProfileEditor() {
  if (state.user.is_guest) return guestAccountNotice('المعلومات الشخصية', 'لا يوجد ملف شخصي مرتبط بوضع الضيف.');
  openDialog({
    title: 'المعلومات الشخصية',
    eyebrow: 'تحديث ملفك في أنس',
    body: `<div class="form-grid">${renderFormField('الاسم الكامل', 'name', state.user.name, { min: 2, max: 80 })}<label class="form-field"><span>البريد الإلكتروني</span><input value="${h(state.user.email)}" readonly /><small class="help-text">لا يمكن تغيير البريد من هنا.</small></label></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ المعلومات', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const result = await api('/api/account/profile', { method: 'PATCH', body: { name: String(form.get('name') || '').trim() } });
      state.user = result.user;
      closeDialog();
      await refresh({ message: 'حُفظت معلوماتك الشخصية.' });
    },
  });
}

function openChangePassword() {
  if (state.user.is_guest) return guestAccountNotice('تغيير كلمة المرور', 'لا توجد كلمة مرور مرتبطة بوضع الضيف.');
  openDialog({
    title: 'تغيير كلمة المرور',
    eyebrow: 'حماية حسابك',
    body: `<div class="form-grid"><label class="form-field full"><span>كلمة المرور الحالية <b>*</b></span><input name="current_password" type="password" autocomplete="current-password" maxlength="200" required /></label><label class="form-field"><span>كلمة المرور الجديدة <b>*</b></span><input name="new_password" type="password" autocomplete="new-password" minlength="${state.passwordMinLength}" maxlength="200" required /></label><label class="form-field"><span>تأكيد كلمة المرور الجديدة <b>*</b></span><input name="confirm_password" type="password" autocomplete="new-password" minlength="${state.passwordMinLength}" maxlength="200" required /></label>${passwordRulesNote()}<p class="help-text form-field full">سيُسجّل خروج حسابك من الأجهزة الأخرى.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'تغيير كلمة المرور', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const currentPassword = String(form.get('current_password') || '');
      const newPassword = String(form.get('new_password') || '');
      if (newPassword !== form.get('confirm_password')) throw new Error('تأكيد كلمة المرور الجديدة غير مطابق.');
      await api('/api/account/password', {
        method: 'POST',
        body: { current_password: currentPassword, new_password: newPassword },
      });
      closeDialog();
      toast('تم تغيير كلمة المرور.');
    },
  });
}

async function reviewOwnerApplication(applicationId, decision) {
  if (decision === 'approve') {
    await api(`/api/admin/owner-applications/${encodeURIComponent(applicationId)}/approve`, { method: 'POST', body: {} });
    await refresh({ keepPage: true, message: 'تمت موافقة طلب المالك وتفعيل حسابه.' });
    return;
  }
  openDialog({
    title: 'رفض طلب المالك',
    eyebrow: 'يُزال تفعيل الحساب وينتظر أي إشعار مبرر',
    body: `<label class="form-field"><span>سبب الرفض <b>*</b></span><textarea name="reason" minlength="3" maxlength="500" required></textarea></label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'رفض الطلب', className: 'button-danger', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/admin/owner-applications/${encodeURIComponent(applicationId)}/reject`, {
        method: 'POST',
        body: { reason: String(form.get('reason') || '').trim() },
      });
      closeDialog();
      await refresh({ keepPage: true, message: 'تم رفض طلب المالك وإشعاره.' });
    },
  });
}

async function reviewProviderApplication(applicationId, decision) {
  if (decision === 'approve') {
    await api(`/api/admin/provider-applications/${encodeURIComponent(applicationId)}/approve`, { method: 'POST', body: {} });
    await refresh({ keepPage: true, message: 'تمت موافقة طلب مقدم الخدمة وتفعيل حسابه.' });
    return;
  }
  openDialog({
    title: 'رفض طلب مقدم الخدمة',
    eyebrow: 'يُزال تفعيل الحساب وينتظر إشعار الرفض',
    body: `<label class="form-field"><span>سبب الرفض <b>*</b></span><textarea name="reason" minlength="3" maxlength="500" required></textarea></label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'رفض الطلب', className: 'button-danger', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api(`/api/admin/provider-applications/${encodeURIComponent(applicationId)}/reject`, {
        method: 'POST',
        body: { reason: String(form.get('reason') || '').trim() },
      });
      closeDialog();
      await refresh({ keepPage: true, message: 'تم رفض طلب مقدم الخدمة وإشعاره.' });
    },
  });
}

function openUserPasswordReset(userId) {
  if (state.user?.role !== 'admin') return toast('إعادة تعيين كلمات المرور متاحة لمدير النظام فقط.', true);
  const target = state.data.users.find((item) => item.id === userId);
  if (!target || !target.active || target.id === state.user.id) return toast('الحساب غير متاح لإعادة تعيين كلمة مروره.', true);
  openDialog({
    title: 'إعادة تعيين كلمة المرور',
    eyebrow: 'إدارة حسابات المستخدمين',
    body: `<p class="help-text">عيّن كلمة مرور مؤقتة للحساب <strong>${h(target.name)}</strong> (${h(target.email)}). سيُسجّل خروجه من جميع الأجهزة.</p><div class="form-grid"><label class="form-field"><span>كلمة المرور الجديدة <b>*</b></span><input name="new_password" type="password" autocomplete="new-password" minlength="${state.passwordMinLength}" maxlength="200" required /></label><label class="form-field"><span>تأكيد كلمة المرور <b>*</b></span><input name="confirm_password" type="password" autocomplete="new-password" minlength="${state.passwordMinLength}" maxlength="200" required /></label>${passwordRulesNote()}</div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'تعيين كلمة المرور', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const newPassword = String(form.get('new_password') || '');
      if (newPassword !== form.get('confirm_password')) throw new Error('تأكيد كلمة المرور الجديدة غير مطابق.');
      await api(`/api/admin/users/${encodeURIComponent(target.id)}/password`, {
        method: 'POST',
        body: { new_password: newPassword },
      });
      closeDialog();
      toast(`أُعيد تعيين كلمة مرور ${target.name}، وسُجّل خروجه من الأجهزة الأخرى.`);
    },
  });
}

function openSavedCards() {
  const savedMethod = localStorage.getItem(`${customerPreferenceKey()}paymentMethod`) || 'bank_card';
  const labels = state.data.paymentMode === 'live' ? {
    bank_card: ['بطاقة بنكية', 'عبر صفحة الدفع الآمنة'],
    bank_transfer: ['تحويل بنكي', 'تحويل إلى حساب القاعة مع الإيصال'],
  } : {
    bank_card: ['بطاقة بنكية', 'فيزا أو ماستر كارد · تجريبية'],
    digital_wallet: ['محفظة رقمية', 'Apple Pay أو محفظة تجريبية'],
    apple_pay: ['Apple Pay', 'دفع تجريبي عبر آبل'],
    samsung_pay: ['Samsung Pay', 'دفع تجريبي عبر سامسونج'],
    bank_transfer: ['تحويل بنكي', 'إيداع تجريبي'],
  };
  openDialog({
    title: 'طرق الدفع',
    eyebrow: 'حماية بيانات الدفع',
    body: `<div class="saved-payment-heading"><strong>الطريقة المفضلة</strong><small>يتم تطبيقها عند الدفع التالي</small></div><div class="payment-methods">${Object.entries(labels).map(([value, label]) => `<label class="payment-method"><input type="radio" name="payment_method" value="${value}" ${savedMethod === value ? 'checked' : ''}><span class="payment-method-icon">${value === 'bank_card' ? '▰' : value === 'digital_wallet' ? '◉' : value === 'apple_pay' ? '●' : value === 'samsung_pay' ? 'S' : '⇄'}</span><span><strong>${label[0]}</strong><small>${label[1]}</small></span></label>`).join('')}</div><p class="help-text payment-note">لا تُحفظ أرقام بطاقات أو بيانات دفع حساسة على هذا الجهاز.</p>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ الطريقة', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      saveCustomerPreference('paymentMethod', String(form.get('payment_method') || 'bank_card'));
      closeDialog();
      toast('حُفظت طريقة الدفع المفضلة.');
    },
  });
}

function openContactForm() {
  if (state.user.is_guest) return guestAccountNotice('التواصل مع أنس', 'التواصل مع فريق الدعم متاح للحسابات المسجلة فقط.');
  openDialog({
    title: 'التواصل مع أنس',
    eyebrow: 'يراجع فريق الإدارة رسالتك',
    body: `${state.supportEmail ? `<p class="help-text">بريد الدعم: <a href="mailto:${h(state.supportEmail)}">${h(state.supportEmail)}</a></p>` : ''}<label class="form-field"><span>رسالتك <b>*</b></span><textarea name="message" minlength="10" maxlength="1000" required placeholder="اكتب كيف يمكننا مساعدتك."></textarea></label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال الرسالة', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api('/api/contact', { method: 'POST', body: { message: String(form.get('message') || '').trim() } });
      closeDialog();
      await refresh({ message: 'وصلت رسالتك إلى فريق الدعم.' });
    },
  });
}

function deleteCustomerAccount() {
  confirmAction(
    'حذف حسابي',
    'سيُعطّل الحساب ويُخفى اسمك وبريدك من ملف الحساب، وتُحذف المفضلة والإشعارات. قد تُحتفظ بسجلات الحجوزات ورسائل الدعم اللازمة لسجل الخدمة. لا يمكن التراجع عن هذا الإجراء.',
    'نعم، احذف حسابي',
    async () => {
      await api('/api/account/delete', { method: 'POST', body: { confirm: true } });
      state.user = null;
      state.data = null;
      state.csrf = '';
      state.authMode = 'login';
      state.authEmail = '';
      render();
      toast('حُذف حسابك وسُجل خروجك.');
    },
  );
}

function showBookingDetailsOrAction(button) {
  const id = button.dataset.id;
  if (button.dataset.action === 'booking-details') return bookingDetails(id);
  if (button.dataset.action === 'approve') return confirmAction('الموافقة على طلب الحجز', paymentText('لن يتأكد الحجز إلا بعد نجاح الدفع التجريبي. لا يُحصَّل مبلغ حقيقي.', 'لن يتأكد الحجز إلا بعد نجاح الدفع.'), 'الموافقة وانتظار الدفع', () => approveBooking(id));
  if (button.dataset.action === 'reject') return rejectBooking(id);
  if (button.dataset.action === 'verify-payment') return confirmAction('قبول إيصال التحويل', 'سيتم تأكيد الحجز بعد مراجعة صورة الإيصال وقيمة التحويل.', 'قبول الإيصال وتأكيد الحجز', () => verifyPayment(id));
  if (button.dataset.action === 'reject-payment') return rejectPayment(id);
  if (button.dataset.action === 'pay') return payBooking(id);
  if (button.dataset.action === 'cancel') return cancelBooking(id);
  if (button.dataset.action === 'review') return void run(() => openReview(id));
  if (button.dataset.action === 'support') return openSupportForm(id);
}

function addOrEditAd(ad = null) {
  const edit = Boolean(ad);
  const venues = state.data.venues.filter((venue) => venue.status === 'active' || venue.id === ad?.venue_id);
  if (!venues.length) return toast('انشري قاعة واحدة على الأقل قبل إنشاء إعلان.', true);
  const minimumStart = edit && ad.starts_on < localFutureDate(0) ? ad.starts_on : localFutureDate(0);
  const venueOptions = venues.map((venue) => `<option value="${h(venue.id)}" ${venue.id === ad?.venue_id ? 'selected' : ''}>${h(venue.name)}${venue.status !== 'active' ? ' · غير منشورة' : ''}</option>`).join('');
  const body = `<div class="form-grid"><label class="form-field full"><span>القاعة <b>*</b></span><select name="venue_id" required>${venueOptions}</select></label>${renderFormField('عنوان الإعلان', 'title', ad?.title || '', { max: 120 })}<label class="form-field"><span>موضع الظهور <b>*</b></span><select name="placement" required><option value="search_top" ${ad?.placement === 'search_top' ? 'selected' : ''}>أعلى صفحة البحث</option><option value="search_inline" ${ad?.placement === 'search_inline' ? 'selected' : ''}>داخل نتائج البحث</option><option value="offers" ${ad?.placement === 'offers' ? 'selected' : ''}>صفحة العروض</option></select></label><label class="form-field full"><span>وصف الإعلان</span><textarea name="description" maxlength="500">${h(ad?.description || '')}</textarea></label>${renderFormField('يبدأ بتاريخ', 'starts_on', ad?.starts_on || localFutureDate(0), { type: 'date', min: minimumStart })}${renderFormField('ينتهي بتاريخ', 'ends_on', ad?.ends_on || localFutureDate(7), { type: 'date', min: ad?.starts_on || localFutureDate(0) })}<label class="form-field"><span>الحالة</span><select name="status"><option value="active" ${ad?.status !== 'paused' ? 'selected' : ''}>نشط</option><option value="paused" ${ad?.status === 'paused' ? 'selected' : ''}>متوقف مؤقتًا</option></select></label></div>`;
  openDialog({
    title: edit ? 'تعديل الإعلان' : 'إنشاء إعلان',
    eyebrow: 'إعلانات يديرها مدير الموقع',
    body,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: edit ? 'حفظ التعديلات' : 'إنشاء الإعلان', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const data = Object.fromEntries(['venue_id', 'title', 'description', 'placement', 'starts_on', 'ends_on', 'status']
        .map((key) => [key, String(form.get(key) || '').trim()]));
      if (edit) await api(`/api/ads/${encodeURIComponent(ad.id)}`, { method: 'PATCH', body: data });
      else await api('/api/ads', { method: 'POST', body: data });
      closeDialog();
      await refresh({ keepPage: true, message: edit ? 'حُدّث الإعلان.' : 'أُنشئ الإعلان.' });
    },
  });
}

async function applyCustomerSearch() {
  const filters = {
    governorate: document.getElementById('governorate-search').value,
    city: document.getElementById('city-search').value,
    type: document.getElementById('type-search').value,
    minPrice: document.getElementById('min-price-search').value,
    maxPrice: document.getElementById('max-price-search').value,
    sortPrice: document.getElementById('price-sort-search').value,
    dateFrom: document.getElementById('date-from-search').value,
    dateTo: document.getElementById('date-to-search').value,
    ...readExtraFilters(),
  };
  const minPrice = filters.minPrice === '' ? null : Number(filters.minPrice);
  const maxPrice = filters.maxPrice === '' ? null : Number(filters.maxPrice);
  if ((minPrice !== null && (!Number.isFinite(minPrice) || minPrice < 0))
    || (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice < 0))
    || (minPrice !== null && maxPrice !== null && minPrice > maxPrice)) {
    throw new Error('تحقق من نطاق السعر المدخل.');
  }
  if (!VENUE_SORTS.some(([value]) => value === filters.sortPrice)) throw new Error('اختر ترتيبًا صالحًا.');
  if (Boolean(filters.dateFrom) !== Boolean(filters.dateTo)
    || (filters.dateFrom && filters.dateFrom > filters.dateTo)) {
    throw new Error('أدخل تاريخ بداية ونهاية صالحين للفترة.');
  }
  const unavailable = filters.dateFrom
    ? (await api(`/api/availability?from=${encodeURIComponent(filters.dateFrom)}&to=${encodeURIComponent(filters.dateTo)}`)).unavailableVenueIds
    : [];
  state.discoveryFilters = filters;
  const venues = state.data.venues.filter((venue) => venue.status === 'active'
    && (!filters.governorate || venue.governorate === filters.governorate)
    && (!filters.city || venue.city === filters.city)
    && (!filters.type || venue.type === filters.type)
    && (minPrice === null || venue.price >= minPrice)
    && (maxPrice === null || venue.price <= maxPrice)
    && matchesExtraFilters(venue, filters)
    && !unavailable.includes(venue.id));
  state.discoveryResultIds = sortItemsByPrice(venues, filters.sortPrice).map((venue) => venue.id);
  render();
}

async function applyServiceSearch() {
  const value = (id) => String(document.getElementById(id)?.value || '').trim();
  const filters = {
    query: value('service-query'),
    category: value('service-category'),
    governorate: value('service-governorate'),
    minPrice: value('service-min-price'),
    maxPrice: value('service-max-price'),
    sortPrice: value('service-price-sort'),
    dateFrom: value('service-date-from'),
    dateTo: value('service-date-to'),
  };
  if (!VENUE_SORTS.some(([key]) => key === filters.sortPrice)) throw new Error('اختر ترتيبًا صالحًا.');
  const minPrice = filters.minPrice === '' ? null : Number(filters.minPrice);
  const maxPrice = filters.maxPrice === '' ? null : Number(filters.maxPrice);
  if ([minPrice, maxPrice].some((price) => price !== null && (!Number.isFinite(price) || price < 0))
    || (minPrice !== null && maxPrice !== null && minPrice > maxPrice)) {
    throw new Error('أدخل نطاق سعر صالحًا.');
  }
  if (Boolean(filters.dateFrom) !== Boolean(filters.dateTo)
    || (filters.dateFrom && filters.dateFrom > filters.dateTo)) {
    throw new Error('أدخل تاريخ بداية ونهاية صالحين للفترة.');
  }
  const unavailableProviderIds = filters.dateFrom
    ? (await api(`/api/service-availability?from=${encodeURIComponent(filters.dateFrom)}&to=${encodeURIComponent(filters.dateTo)}`)).unavailableProviderIds
    : [];
  const query = filters.query.toLowerCase();
  const services = state.data.providerServices
    .map((service) => {
      const provider = serviceProviderInfo(service.provider_id);
      return { service, provider };
    })
    .filter(({ service, provider }) => !unavailableProviderIds.includes(service.provider_id)
      && (!filters.category || service.category === filters.category)
      && (!filters.governorate || !provider.governorates.length || provider.governorates.includes(filters.governorate))
      && (minPrice === null || Number(service.price) >= minPrice)
      && (maxPrice === null || Number(service.price) <= maxPrice)
      && (!query || `${provider.name} ${service.name} ${service.description || ''}`.toLowerCase().includes(query)))
    // The rating and popularity orders rank providers, so each option carries its provider's figures.
    .map(({ service, provider }) => ({ ...service, rating: provider.rating || Number(service.rating) || 0, reviews: provider.reviews, bookings_count: provider.bookings_count }));
  state.serviceFilters = filters;
  state.serviceSearchResultIds = sortItemsByPrice(services, filters.sortPrice).map((service) => service.id);
  render();
}

async function handleVenueAction(button) {
  const venue = state.data?.venues.find((item) => item.id === button.dataset.id);
  switch (button.dataset.action) {
    case 'forgot-password':
      openPasswordRecovery();
      break;
    case 'verify-phone':
      openPhoneVerification();
      break;
    case 'venues-map':
      openVenueMap();
      break;
    case 'share-venue':
      await shareVenue(venue);
      break;
    case 'owner-application':
      await openOwnerApplication();
      break;
    case 'owner-application-images':
      openOwnerApplicationImages();
      break;
    case 'switch-role':
      await switchWorkspace(button.dataset.role);
      break;
    case 'provider-application':
      await openProviderApplication();
      break;
    case 'order-package':
      if (state.user.role !== 'owner') return toast('الباقات متاحة لأصحاب القاعات.', true);
      openPackageOrder(button.dataset.id);
      break;
    case 'pay-package-order':
      openPackagePayment(button.dataset.id);
      break;
    case 'pay-registration': {
      const { order } = await api('/api/package-orders', { method: 'POST', body: { kind: 'registration' } });
      await refresh();
      openPackagePayment(order.id);
      break;
    }
    case 'package-ad-image': {
      const order = (state.data.packageOrders || []).find((entry) => entry.id === button.dataset.id);
      if (!order) return toast('الطلب غير موجود.', true);
      openDialog({
        title: 'صورة الإعلان',
        eyebrow: order.title || order.package_name,
        body: `${order.image_path ? `<p><img class="order-ad-picture" src="${h(order.image_path)}" alt="" /></p><label><input type="checkbox" name="remove" /> حذف الصورة والعودة لصورة القاعة</label>` : ''}
          <label class="form-field"><span>صورة جديدة</span><input type="file" name="ad_image" accept="image/jpeg,image/png,image/webp" /><small class="help-text">JPEG أو PNG أو WebP حتى 5 ميغابايت.</small></label>`,
        buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true }],
        onSubmit: async (form) => {
          const picture = form.get('ad_image');
          if (!picture?.size && !form.get('remove')) throw new Error('اختر صورة أو حدد حذف الصورة.');
          if (picture?.size > 5 * 1024 * 1024) throw new Error('صورة الإعلان أكبر من 5 ميغابايت.');
          await api(`/api/package-orders/${encodeURIComponent(order.id)}/image`, { method: 'PUT', body: { image_data_url: picture?.size ? await fileToDataUrl(picture) : '' } });
          closeDialog();
          await refresh({ message: 'حُفظت صورة الإعلان.' });
        },
      });
      break;
    }
    case 'renew-package-order': {
      const { order } = await api(`/api/package-orders/${encodeURIComponent(button.dataset.id)}/renew`, { method: 'POST', body: {} });
      await refresh();
      if (order.status === 'active') toast('تم التجديد.');
      else openPackagePayment(order.id);
      break;
    }
    case 'cancel-package-order':
      await api(`/api/package-orders/${encodeURIComponent(button.dataset.id)}/cancel`, { method: 'POST', body: {} });
      await refresh({ message: 'أُلغي الطلب.' });
      break;
    case 'edit-provider-categories':
      if (state.user.role !== 'provider') return toast('هذه الصفحة متاحة لمقدمي الخدمات فقط.', true);
      openProviderCategories();
      break;
    case 'edit-provider-service': {
      if (state.user.role !== 'provider') return toast('هذا الإجراء لمقدمي الخدمات فقط.', true);
      const service = button.dataset.id ? state.data.providerServices.find((item) => item.id === button.dataset.id) : null;
      if (button.dataset.id && !service) return toast('الخدمة غير موجودة.', true);
      openProviderService(service);
      break;
    }
    case 'provider-date':
      if (state.user.role !== 'provider') return toast('هذا الإجراء لمقدمي الخدمات فقط.', true);
      openProviderDate();
      break;
    case 'provider-date-range':
      if (state.user.role !== 'provider') return toast('هذا الإجراء لمقدمي الخدمات فقط.', true);
      openAvailabilityRange({
        endpoint: '/api/provider/unavailable-date-range',
        eyebrow: 'توفر مقدم الخدمات',
        extraHelp: 'ينطبق الحجب على جميع خدماتك. يمكن حجب اليوم الحالي أو الأيام القادمة.',
      });
      break;
    case 'upload-provider-portfolio':
      if (state.user.role !== 'provider') return toast('هذا الإجراء لمقدمي الخدمات فقط.', true);
      openProviderPortfolioUpload();
      break;
    case 'delete-provider-portfolio':
      if (state.user.role !== 'provider') return toast('هذا الإجراء لمقدمي الخدمات فقط.', true);
      await api(`/api/provider/portfolio/${encodeURIComponent(button.dataset.id)}`, { method: 'DELETE' });
      await refresh({ keepPage: true, message: 'حُذفت الصورة.' });
      break;
    case 'provider-commission': {
      if (state.user.role !== 'admin') return toast('هذا الإجراء للإدارة فقط.', true);
      const provider = state.data.providerCommissions.find((item) => item.id === button.dataset.id);
      if (!provider) return toast('مقدم الخدمات غير موجود.', true);
      openProviderCommission(provider);
      break;
    }
    case 'edit-provider-profile':
      openProviderProfile();
      break;
    case 'service-provider':
      openServiceProvider(button.dataset.id, button.dataset.category || '');
      break;
    case 'reset-service-search':
      state.serviceFilters = { query: '', category: '', governorate: '', minPrice: '', maxPrice: '', sortPrice: '', dateFrom: '', dateTo: '' };
      state.serviceSearchResultIds = null;
      render();
      break;
    case 'book-service': {
      const service = state.data.providerServices?.find((item) => item.id === button.dataset.id);
      if (state.user.role !== 'customer' || !service) return toast('الخدمة غير متاحة.', true);
      openServiceBooking(service);
      break;
    }
    case 'show-service-directory':
      closeDialog();
      state.serviceVenueBookingId = '';
      state.page = 'services';
      render();
      break;
    case 'venue-services':
      showVenueServices(button.dataset.id);
      break;
    case 'customer-event':
      void loadCustomerEvent(button.dataset.id);
      break;
    case 'customer-event-retry':
      if (state.customerEvent?.userId === state.user.id) void loadCustomerEvent(state.customerEvent.id);
      break;
    case 'clear-service-venue':
      state.serviceVenueBookingId = '';
      render();
      break;
    case 'service-dispute': {
      const booking = state.data.serviceBookings?.find((item) => item.id === button.dataset.id);
      if (booking) openDispute(booking, 'service-bookings', booking.service_name);
      break;
    }
    // Approve, reject and pay open their own confirmation, never the objection form.
    case 'service-approve':
    case 'service-reject':
    case 'service-pay':
    case 'service-cancel':
    case 'service-review': {
      const booking = state.data.serviceBookings?.find((item) => item.id === button.dataset.id);
      if (!booking) return toast('الحجز غير موجود.', true);
      openServiceAction(booking, button.dataset.action.slice('service-'.length));
      break;
    }
    case 'change-password':
      openChangePassword();
      break;
    case 'reset-user-password':
      openUserPasswordReset(button.dataset.id);
      break;
    case 'approve-owner-application':
      void reviewOwnerApplication(button.dataset.id, 'approve');
      break;
    case 'reject-owner-application':
      void reviewOwnerApplication(button.dataset.id, 'reject');
      break;
    case 'approve-provider-application':
      void reviewProviderApplication(button.dataset.id, 'approve');
      break;
    case 'reject-provider-application':
      void reviewProviderApplication(button.dataset.id, 'reject');
      break;
    case 'edit-venue-commission':
      if (state.user.role !== 'admin' || !venue) return toast('إدارة نسب العمولة متاحة لمدير الموقع فقط.', true);
      openVenueCommissionEditor(venue);
      break;
    case 'record-owner-payout': {
      if (state.user.role !== 'admin') return toast('تسجيل التحويلات متاح للإدارة فقط.', true);
      const balance = (state.data.payoutBalances || []).find((item) => item.venue_id === button.dataset.id);
      openOwnerPayoutDialog(balance);
      break;
    }
    case 'record-service-payout': {
      const balance = state.data.serviceBalances?.find((item) => item.provider_id === button.dataset.id);
      openServicePayoutDialog(balance);
      break;
    }
    case 'book-venue':
      if (venue) createBooking(venue);
      break;
    case 'venue-details':
      if (venue) openVenueDetails(venue);
      break;
    case 'toggle-comparison':
      if (!venue) return toast('القاعة غير موجودة.', true);
      if (state.compareVenueIds.includes(venue.id)) {
        state.compareVenueIds = state.compareVenueIds.filter((id) => id !== venue.id);
      } else if (state.compareVenueIds.length >= 3) {
        return toast('يمكن مقارنة ثلاث قاعات كحد أقصى.', true);
      } else {
        state.compareVenueIds.push(venue.id);
      }
      saveComparisons();
      render();
      break;
    case 'compare-venues':
      openVenueComparison();
      break;
    case 'clear-comparison':
      state.compareVenueIds = [];
      saveComparisons();
      render();
      break;
    case 'favorite':
      if (!venue) return toast('القاعة غير موجودة.', true);
      if (state.user.is_guest) {
        const favorites = state.data.favorites.includes(venue.id)
          ? state.data.favorites.filter((id) => id !== venue.id)
          : [...state.data.favorites, venue.id];
        localStorage.setItem(`${customerPreferenceKey()}favorites`, favorites.join('|'));
        state.data.favorites = favorites;
        render();
        toast('حُدّثت المفضلة على هذا الجهاز.');
        break;
      }
      await api(`/api/venues/${encodeURIComponent(venue.id)}/favorite`, { method: 'POST', body: {} });
      await refresh({ message: 'حُفظت قائمة المفضلة في حسابك.' });
      break;
    case 'add-venue':
      addOrEditVenue();
      break;
    case 'edit-venue-type': {
      if (state.user.role !== 'admin') return toast('إدارة أنواع القاعات متاحة لمدير النظام فقط.', true);
      const type = (state.data.venueTypes || []).find((item) => item.name === button.dataset.type);
      if (type) openVenueTypeEditor(type);
      break;
    }
    case 'toggle-venue-type': {
      if (state.user.role !== 'admin') return toast('إدارة أنواع القاعات متاحة لمدير النظام فقط.', true);
      const name = button.dataset.type;
      const active = button.dataset.active === 'true';
      const result = await api('/api/venue-types', {
        method: 'PATCH',
        body: { current_name: name, active },
      });
      state.data.venueTypes = result.venueTypes;
      render();
      toast(`تم ${active ? 'إظهار' : 'إخفاء'} نوع القاعة «${name}».`);
      break;
    }
    case 'delete-venue-type': {
      if (state.user.role !== 'admin') return toast('إدارة أنواع القاعات متاحة لمدير النظام فقط.', true);
      const name = button.dataset.type;
      confirmAction('حذف نوع القاعة', `سيُحذف نوع «${h(name)}» من القائمة. لا يمكن حذف نوع مستخدم في قاعات.`, 'حذف النوع', async () => {
        const result = await api('/api/venue-types', { method: 'DELETE', body: { name } });
        state.data.venueTypes = result.venueTypes;
        closeDialog();
        render();
        toast(`حُذف نوع القاعة «${name}».`);
      });
      break;
    }
    case 'edit-payment-gateway': {
      if (state.user.role !== 'admin') return toast('إدارة بوابات الدفع متاحة للإدارة فقط.', true);
      const gateway = (state.data.paymentGateways || []).find((item) => item.id === button.dataset.id);
      if (gateway) openPaymentGatewayEditor(gateway);
      break;
    }
    case 'toggle-payment-gateway': {
      if (state.user.role !== 'admin') return toast('إدارة بوابات الدفع متاحة للإدارة فقط.', true);
      const gateway = (state.data.paymentGateways || []).find((item) => item.id === button.dataset.id);
      if (!gateway) return toast('بوابة الدفع غير موجودة.', true);
      const active = button.dataset.active === 'true';
      const result = await api('/api/payment-gateways', {
        method: 'PATCH',
        body: { id: gateway.id, active },
      });
      state.data.paymentGateways = result.paymentGateways;
      render();
      toast(`تم ${active ? 'تفعيل' : 'إيقاف'} بوابة الدفع «${gateway.name}» في القائمة.`);
      break;
    }
    case 'delete-payment-gateway': {
      if (state.user.role !== 'admin') return toast('إدارة بوابات الدفع متاحة للإدارة فقط.', true);
      const gateway = (state.data.paymentGateways || []).find((item) => item.id === button.dataset.id);
      if (!gateway) return toast('بوابة الدفع غير موجودة.', true);
      confirmAction('حذف بوابة الدفع', `سيُحذف تعريف «${h(gateway.name)}» من القائمة.`, 'حذف البوابة', async () => {
        const result = await api('/api/payment-gateways', { method: 'DELETE', body: { id: gateway.id } });
        state.data.paymentGateways = result.paymentGateways;
        closeDialog();
        render();
        toast(`حُذفت بوابة الدفع «${gateway.name}».`);
      });
      break;
    }
    case 'add-ad':
      if (state.user.role !== 'admin') return toast('إدارة الإعلانات متاحة لمدير الموقع فقط.', true);
      addOrEditAd();
      break;
    case 'edit-ad': {
      if (state.user.role !== 'admin') return toast('إدارة الإعلانات متاحة لمدير الموقع فقط.', true);
      const ad = (state.data.ads || []).find((item) => item.id === button.dataset.id);
      if (ad) addOrEditAd(ad);
      break;
    }
    case 'delete-ad': {
      if (state.user.role !== 'admin') return toast('إدارة الإعلانات متاحة لمدير الموقع فقط.', true);
      const ad = (state.data.ads || []).find((item) => item.id === button.dataset.id);
      if (!ad) return toast('الإعلان غير موجود.', true);
      confirmAction('حذف الإعلان', `سيُحذف إعلان «${h(ad.title)}» نهائيًا.`, 'حذف الإعلان', async () => {
        await api(`/api/ads/${encodeURIComponent(ad.id)}`, { method: 'DELETE' });
        closeDialog();
        await refresh({ keepPage: true, message: 'حُذف الإعلان.' });
      });
      break;
    }
    case 'edit-venue':
      if (venue) addOrEditVenue(venue);
      break;
    case 'discard-venue-edit':
      if (state.user.role !== 'owner' || !venue?.edit_revision) return toast('لا توجد تعديلات لإلغائها.', true);
      confirmAction('إلغاء التعديلات', 'ستُحذف التعديلات غير المعتمدة وتبقى بيانات القاعة المنشورة كما هي.', 'إلغاء التعديلات', async () => {
        await api(`/api/venues/${encodeURIComponent(venue.id)}/edit/discard`, {
          method: 'POST', body: { revision: venue.edit_revision },
        });
        closeDialog();
        await refresh({ message: 'أُلغيت التعديلات غير المعتمدة.' });
      });
      break;
    case 'cancel-venue-upload':
      if (state.user.role !== 'owner' || !venue) return toast('لا تملك صلاحية إدارة هذه القاعة.', true);
      confirmAction('إلغاء الرفع', 'ستُلغى عمليات الرفع الجارية أو المتعطلة لهذه القاعة.', 'إلغاء الرفع', async () => {
        await api(`/api/venues/${encodeURIComponent(venue.id)}/uploads/cancel`, { method: 'POST', body: {} });
        closeDialog();
        await refresh({ message: 'أُلغيت عمليات الرفع.' });
      });
      break;
    case 'manage-availability':
      if (state.user.role !== 'owner' || !venue) return toast('لا تملك صلاحية إدارة تواريخ هذه القاعة.', true);
      openVenueAvailability(venue);
      break;
    case 'calendar-availability':
      if (state.user.role !== 'owner') return toast('لا تملك صلاحية إدارة تواريخ القاعات.', true);
      openCalendarAvailability();
      break;
    case 'manage-availability-range':
      if (state.user.role !== 'owner' || !venue) return toast('لا تملك صلاحية إدارة تواريخ هذه القاعة.', true);
      openVenueAvailabilityRange(venue);
      break;
    case 'toggle-instant-booking': {
      if (state.user.role !== 'owner' || !venue) return toast('لا تملك صلاحية تعديل هذه القاعة.', true);
      const enabled = !venue.instant_booking;
      await api(`/api/venues/${encodeURIComponent(venue.id)}/instant-booking`, { method: 'PUT', body: { enabled } });
      await refresh({ keepPage: true, message: enabled ? 'شُغّل التأكيد الفوري: تُقبل الطلبات الجديدة مباشرة.' : 'أُوقف التأكيد الفوري: ستراجع الطلبات بنفسك.' });
      break;
    }
    case 'remove-unavailable-date': {
      if (state.user.role !== 'owner' || !venue) return toast('لا تملك صلاحية إدارة تواريخ هذه القاعة.', true);
      const date = button.dataset.date;
      await api(`/api/venues/${encodeURIComponent(venue.id)}/unavailable-dates`, {
        method: 'PUT',
        body: { date, blocked: false },
      });
      closeDialog();
      await refresh({ keepPage: true, message: 'أُتيح التاريخ للحجوزات.' });
      break;
    }
    case 'publish-venue':
      if (!venue || state.user.role !== 'admin') return toast('لا تملك صلاحية اعتماد هذه القاعة.', true);
      await api(`/api/venues/${encodeURIComponent(venue.id)}`, { method: 'PATCH', body: { status: 'active' } });
      await refresh({ message: 'نُشرت القاعة بعد مراجعتها.' });
      break;
    case 'edit-market': {
      const market = state.data.markets.find((item) => item.code === button.dataset.id);
      if (market) editMarket(market);
      break;
    }
    case 'resolve-support':
      await api(`/api/support/${encodeURIComponent(button.dataset.id)}/resolve`, { method: 'POST', body: {} });
      await refresh({ message: 'سُجلت معالجة طلب الدعم.' });
      break;
    case 'export-bookings':
      exportBookings();
      break;
    case 'notifications':
      openNotifications();
      break;
    case 'enable-push':
      await enablePushNotifications();
      break;
    case 'disable-push':
      await disablePushNotifications();
      break;
    case 'edit-profile':
      openProfileEditor();
      break;
    case 'refund-account':
      openRefundAccount();
      break;
    case 'payout-account':
      openPayoutAccount();
      break;
    case 'saved-cards':
      openSavedCards();
      break;
    case 'contact-us':
      openContactForm();
      break;
    case 'privacy-policy':
    case 'terms':
      await openPolicyPage(button.dataset.action);
      break;
    case 'legal-document':
      await openPolicyPage(button.dataset.document);
      break;
    case 'edit-legal-document':
      openLegalDocumentEditor(button.dataset.document);
      break;
    case 'add-legal-section': {
      if (state.user.role !== 'admin') return toast('تحرير المستندات متاح لمدير النظام فقط.', true);
      const sections = readLegalEditorSections();
      if (sections.length >= 30) return toast('يمكن أن يحتوي المستند على 30 بندًا كحد أقصى.', true);
      sections.push({ heading: '', body: '' });
      openLegalDocumentEditor(button.dataset.document, sections);
      break;
    }
    case 'remove-legal-section': {
      if (state.user.role !== 'admin') return toast('تحرير المستندات متاح لمدير النظام فقط.', true);
      const sections = readLegalEditorSections();
      if (sections.length <= 1) return toast('يجب الإبقاء على بند واحد على الأقل.', true);
      sections.splice(Number(button.dataset.index), 1);
      openLegalDocumentEditor(button.dataset.document, sections);
      break;
    }
    case 'quick-login':
      if (state.user?.is_guest) leaveGuestMode();
      break;
    case 'delete-account':
      if (state.user?.is_guest) return guestAccountNotice('حذف حسابي', 'لا يوجد حساب مرتبط بوضع الضيف لحذفه.');
      deleteCustomerAccount();
      break;
    case 'logout':
      if (state.user?.is_guest) {
        leaveGuestMode();
        break;
      }
      await forgetBrowserPush();
      await api('/api/auth/logout', { method: 'POST', body: {} });
      state.user = null;
      state.data = null;
      state.csrf = '';
      state.comparisonUserId = '';
      state.authMode = 'login';
      render();
      toast('تم تسجيل الخروج.');
      break;
    case 'toggle-auth':
      state.authMode = state.authMode === 'login' ? 'register' : 'login';
      render();
      break;
    case 'demo-login':
      closeDialog();
      await startDemoLogin(button.dataset.role);
      break;
    default:
      break;
  }
}

function exportBookings() {
  const rows = [
    ['الحجز', 'العميل', 'البريد الإلكتروني', 'القاعة', 'التاريخ', 'البداية', 'النهاية', 'الضيوف', 'العملة', 'الإجمالي', 'الحالة', 'الدفع'],
    ...state.data.bookings.map((booking) => [booking.id, booking.customer, booking.customer_email || '', booking.venue, booking.date, booking.start, booking.end, booking.guests, booking.currency, Number(booking.total).toFixed(2), statusLabel(booking.status), statusLabel(booking.payment_status)]),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map((field) => `"${String(field).replaceAll('"', '""')}"`).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ons-bookings.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function startDemoLogin(role) {
  if (!['admin', 'owner', 'customer', 'provider'].includes(role)) {
    throw new Error('دور التجربة غير صالح.');
  }
  if (role === 'customer') {
    if (state.user && !state.user.is_guest) await api('/api/auth/logout', { method: 'POST', body: {} });
    state.user = { id: null, name: 'ضيف', role: 'customer', is_guest: true };
    state.csrf = '';
    try {
      await loadData({ keepPage: false });
      sessionStorage.setItem('riwaq.guest', '1');
    } catch (error) {
      state.user = null;
      state.data = null;
      render();
      throw error;
    }
    return;
  }
  const result = await api('/api/auth/demo-login', { method: 'POST', body: { role } });
  state.authEmail = result.user.email;
  state.user = result.user;
  state.csrf = result.csrf;
  await loadData({ keepPage: false });
  toast('تم فتح الحساب التجريبي.');
}

async function requestOtp(channel, identifier, purpose, pendingData = null) {
  // An email sign-up with a phone number proves the number too, with a code on WhatsApp.
  const provePhone = channel === 'email' && purpose === 'register' && state.whatsappCodes && pendingData?.phone;
  if (provePhone) {
    await api('/api/auth/otp/request', { method: 'POST', body: { channel: 'phone', identifier: pendingData.phone, purpose: 'phone' } });
  }
  const request = await api('/api/auth/otp/request', {
    method: 'POST',
    body: { channel, identifier, purpose, role: pendingData?.role || '', email: channel === 'phone' && purpose === 'register' ? pendingData?.email || '' : undefined },
  });
  const sentText = channel === 'phone'
    ? `أُرسل رمز مكوّن من 6 أرقام على واتساب إلى <bdi dir="ltr">${h(identifier)}</bdi>.`
    : request.sent ? `أُرسل رمز مكوّن من 6 أرقام إلى ${h(identifier)}.` : `تم إنشاء رمز تحقق تجريبي، وقد لا تصل الرسالة إلى ${h(identifier)} لأن إرسال البريد غير مفعّل.`;
  openDialog({
    title: 'رمز التحقق',
    eyebrow: channel === 'email' ? 'تحقق من البريد الإلكتروني' : 'تحقق من رقم الهاتف',
    body: `<p class="help-text" style="font-size:11px;line-height:2">${sentText}${request.dev_code ? `<br><strong>رمز التجربة: ${h(request.dev_code)}</strong>` : ''}</p><label class="form-field"><span>${provePhone ? 'رمز البريد الإلكتروني' : 'رمز التحقق'} <b>*</b></span><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="000000" /></label>${provePhone ? `<label class="form-field"><span>رمز واتساب المرسل إلى <bdi dir="ltr">${h(pendingData.phone)}</bdi> <b>*</b></span><input name="phone_code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required placeholder="000000" /></label>` : ''}`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'تحقق ودخول', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const code = String(form.get('code') || '').trim();
      if (purpose === 'register' || pendingData) {
        await registerWithOtp(channel, identifier, code, { ...pendingData, phone_code: provePhone ? String(form.get('phone_code') || '').trim() : undefined });
      } else {
        const result = await api('/api/auth/otp/verify', {
          method: 'POST',
          body: { channel, identifier, code, role: pendingData?.role || '' },
        });
        if (result.new_account) {
          openOtpRegistration(channel, identifier, code);
          return;
        }
        if (!result.verified) {
          throw new Error('لا يوجد حساب مسجل بهذه الطريقة. اختر إنشاء حساب.');
        }
        state.user = result.user;
        state.csrf = result.csrf;
        closeDialog();
        await loadData({ keepPage: false });
        toast('تم التحقق وتسجيل الدخول.');
      }
    },
  });
}

function openOtpRegistration(channel, identifier, code) {
  const phone = channel === 'phone';
  openDialog({
    title: 'إكمال إنشاء الحساب',
    eyebrow: phone ? 'تم التحقق من رقم الهاتف' : 'تم التحقق من البريد الإلكتروني',
    body: `<p class="help-text">${phone ? 'لا يوجد حساب مرتبط بهذا الرقم. أكمل بياناتك لإنشاء حساب جديد.' : 'لا يوجد حساب مرتبط بهذا البريد. أكمل بياناتك لإنشاء حساب جديد.'}</p><label class="form-field"><span>الاسم الكامل <b>*</b></span><input name="name" autocomplete="name" minlength="2" maxlength="80" required placeholder="الاسم الكامل" /></label>${phone ? `<label class="form-field"><span>البريد الإلكتروني <b>*</b></span><input name="email" type="email" autocomplete="email" maxlength="254" required placeholder="name@example.com" /></label><label class="form-field"><span>كلمة المرور <b>*</b></span><input name="password" type="password" autocomplete="new-password" minlength="${state.passwordMinLength}" maxlength="200" required placeholder="لتدخل بها مع رقمك" /></label>` : ''}<label class="form-field"><span>نوع الحساب <b>*</b></span><select name="role" id="otp-registration-role" required><option value="customer">عميل — اكتشاف القاعات والحجز</option><option value="owner">صاحب قاعه — إدارة القاعات والطلبات</option><option value="provider">مقدم خدمات المناسبات — تصوير أو ضيافة أو سيارات أفراح</option></select></label>${ownerRegistrationFields('otp')}${providerRegistrationFields('otp')}`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إنشاء الحساب', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const registration = Object.fromEntries(form.entries());
      registration.venue_images = form.getAll('venue_images');
      await registerWithOtp(channel, identifier, code, registration);
    },
  });
  window.setTimeout(() => {
    const roleSelect = document.getElementById('otp-registration-role');
    const fields = document.querySelector('#otp-owner-registration-fields');
    const providerFields = document.querySelector('#otp-provider-registration-fields');
    if (!roleSelect) return;
    const sync = () => {
      if (fields) {
        fields.hidden = roleSelect.value !== 'owner';
        fields.querySelectorAll('input,select,textarea').forEach((field) => { field.disabled = roleSelect.value !== 'owner'; });
        if (roleSelect.value === 'owner') {
          initializeVenueMapPicker({ city: fields.querySelector('[name="city"]')?.value || '' }, 'otp', true);
        }
      }
      if (providerFields) {
        providerFields.hidden = roleSelect.value !== 'provider';
        providerFields.querySelectorAll('input,select,textarea').forEach((field) => { field.disabled = roleSelect.value !== 'provider'; });
      }
    };
    roleSelect.addEventListener('change', sync);
    sync();
    setupOwnerLocationFields('otp');
    setupCommercialRecordField('otp');
  });
}

/** The account's numbers to quote to support: C for customers, H for venue owners, S for service providers. */
function accountNumbers() {
  const codes = Object.values(state.data?.user?.codes || {});
  return codes.length ? `<small class="account-numbers">رقم حسابك: ${codes.map((code) => `<bdi dir="ltr">${h(code)}</bdi>`).join(' · ')}</small>` : '';
}

/** Proves the account's phone number with a WhatsApp code: first the number, then the code. */
function openPhoneVerification() {
  openDialog({
    title: 'توثيق رقم الهاتف',
    eyebrow: 'رمز على واتساب',
    body: `<p class="help-text">يصلك رمز من 6 أرقام على واتساب. الرقم الموثّق تستطيع الدخول به بدل البريد.</p><label class="form-field"><span>رقم الهاتف <b>*</b></span>${phoneInputMarkup('phone', { required: true, value: state.user.phone || '' })}</label>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال الرمز', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const phone = readPhone(form, 'phone');
      if (!phone) throw new Error(phoneHint());
      await api('/api/auth/otp/request', { method: 'POST', body: { channel: 'phone', identifier: phone, purpose: 'phone' } });
      openDialog({
        title: 'رمز التحقق',
        eyebrow: 'تحقق من رقم الهاتف',
        body: `<p class="help-text">أُرسل رمز مكوّن من 6 أرقام على واتساب إلى <bdi dir="ltr">${h(phone)}</bdi>.</p><label class="form-field"><span>رمز التحقق <b>*</b></span><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="000000" /></label>`,
        buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'توثيق', className: 'button-primary', submit: true, action: 'submit' }],
        onSubmit: async (codeForm) => {
          const result = await api('/api/account/phone', { method: 'PUT', body: { phone, code: String(codeForm.get('code') || '').trim() } });
          state.user = { ...state.user, ...result.user };
          closeDialog();
          render();
          toast('تم توثيق رقم هاتفك.');
        },
      });
    },
  });
}

async function registerWithOtp(channel, identifier, code, pendingData = {}) {
  if (pendingData.role === 'owner') {
    const latitude = Number(pendingData.latitude);
    const longitude = Number(pendingData.longitude);
    if (!pendingData.latitude || !pendingData.longitude
      || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new Error('حدد موقع القاعة على الخريطة قبل إرسال الطلب.');
    }
  }
  let application;
  if (pendingData.role === 'owner') {
    const { venue_images: selectedImages = [], ...ownerFields } = pendingData;
    ownerFields.policy_answers = takePolicyAnswers(ownerFields);
    application = { ...ownerFields, images: await ownerApplicationImages(Array.isArray(selectedImages) ? selectedImages : [selectedImages]) };
  } else if (pendingData.role === 'provider') {
    application = pendingData;
  }
  const result = await api('/api/auth/otp/register', {
    method: 'POST',
    body: {
      channel,
      identifier,
      code,
      phone: pendingData.phone || undefined,
      email: channel === 'phone' ? pendingData.email || undefined : undefined,
      phone_code: pendingData.phone_code || undefined,
      name: pendingData.name || '',
      role: pendingData.role || 'customer',
      password: pendingData.password || undefined,
      application,
      ref: typeof referralCodeFromLink === 'function' ? referralCodeFromLink() : undefined,
    },
  });
  if (result.pending_approval) {
    closeDialog();
    toast('تم إرسال بياناتك إلى الإدارة. الحساب والقاعة بانتظار الموافقة.');
    return;
  }
  state.user = result.user;
  state.csrf = result.csrf;
  closeDialog();
  await loadData({ keepPage: false });
  toast('تم التحقق وإنشاء الحساب بنجاح.');
}

async function submitAuth(event) {
  event.preventDefault();
  const formData = new FormData(event.target);
  const data = Object.fromEntries(formData.entries());
  if (data.role === 'owner') data.venue_images = formData.getAll('venue_images');
  state.authEmail = String(data.email || '');
  requestInFlight = true;
  const byPhone = state.phoneLoginEnabled && state.authMode === 'register';
  try {
    const phone = readPhone(data, 'phone');
    if (state.authMode === 'register') {
      if (String(data.password || '').length < state.passwordMinLength) {
        throw new Error(`يجب أن تتكون كلمة المرور من ${state.passwordMinLength} حروف على الأقل.`);
      }
      // Everyone starts as a customer; owners and providers apply from the settings.
      data.role = 'customer';
      if (byPhone) {
        await requestOtp('phone', phone, 'register', data);
        return;
      }
      if (state.phoneRequired && !phone) throw new Error('أضف رقم هاتفك ووثّقه بالرمز الذي يصلك على واتساب.');
      await requestOtp('email', String(data.email || '').trim(), 'register', { ...data, phone });
      return;
    }
    // One box signs in with a phone number or an email; a number is sent in full.
    const asPhone = state.authMode === 'login' ? typedPhone(data.email) : null;
    if (asPhone) data.email = asPhone;
    const route = state.authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
    if (state.authMode !== 'login' && typeof referralCodeFromLink === 'function') data.ref = referralCodeFromLink();
    const result = await api(route, { method: 'POST', body: data });
    state.user = result.user;
    state.csrf = result.csrf;
    await loadData({ keepPage: false });
    toast(state.authMode === 'login' ? 'تم تسجيل الدخول.' : 'أُنشئ حسابك بنجاح.');
  } catch (error) {
    const box = document.getElementById('auth-error');
    if (error.code === 'phone_exists' && byPhone && state.authMode === 'register') {
      // The number already has an account: say so, and offer to sign in or recover the password.
      let phone = '';
      try { phone = readPhone(data, 'phone'); } catch { phone = ''; }
      box.innerHTML = `هذا الرقم مسجل لدينا بالفعل. سجّل الدخول به، أو استعد كلمة المرور إذا نسيتها.<span class="auth-error-actions"><button class="button button-soft button-small" type="button" id="auth-exists-login">تسجيل الدخول</button><button class="button button-primary button-small" type="button" id="auth-exists-forgot">نسيت كلمة المرور</button></span>`;
      box.hidden = false;
      document.getElementById('auth-exists-login').addEventListener('click', () => { state.authMode = 'login'; render(); });
      document.getElementById('auth-exists-forgot').addEventListener('click', () => openPasswordRecovery(phone));
      return;
    }
    box.textContent = error.message;
    box.hidden = false;
  } finally {
    requestInFlight = false;
    const submitButton = document.querySelector('#auth-form button[type="submit"]');
    if (submitButton) submitButton.disabled = false;
  }
}

async function bootstrap() {
  rememberApplyLink();
  const venueId = linkedVenueId();
  const paymentId = returnedPaymentId();
  await openSession(Boolean(venueId));
  if (!state.data) {
    if (sessionStorage.getItem(PENDING_APPLY_KEY)) toast('سجّل الدخول بحسابك في أنس، وسيُفتح طلب الانضمام مباشرة.');
    return;
  }
  if (venueId) openLinkedVenue(venueId);
  else if (paymentId) await finishReturnedPayment(paymentId);
  else openReviewLink();
}

async function openSession(allowGuest) {
  void loadPublicConfig().catch((error) => console.error('Platform settings could not be loaded:', error));
  try {
    if (sessionStorage.getItem('riwaq.guest') === '1') {
      await startDemoLogin('customer');
      return;
    }
    state.csrf = readCookie('riwaq_csrf');
    const auth = await api('/api/auth/me');
    state.user = auth.user;
    if (state.user.is_demo) {
      await startDemoLogin('customer');
      return;
    }
    await loadData({ keepPage: false });
  } catch (error) {
    state.user = null;
    state.data = null;
    // A shared venue link opens without an account.
    if (allowGuest && !state.maintenanceMode) await startDemoLogin('customer').catch(() => {});
    else render();
  }
}

/** The platform's public settings, loaded once per page. */
async function loadPublicConfig() {
  if (publicConfigLoad) return publicConfigLoad;
  publicConfigLoad = (async () => {
    const response = await fetch('/api/public-config');
    if (!response.ok) throw new Error('تعذر تحميل إعدادات المنصة.');
    const config = await response.json();
    const maintenanceChanged = state.maintenanceMode !== Boolean(config.maintenanceMode);
    state.maintenanceMode = Boolean(config.maintenanceMode);
    if (Number.isInteger(config.passwordMinLength)) state.passwordMinLength = config.passwordMinLength;
    const nameChanged = state.platformName !== config.platformName && typeof config.platformName === 'string';
    if (nameChanged) state.platformName = config.platformName;
    state.supportEmail = typeof config.supportEmail === 'string' ? config.supportEmail : '';
    state.venuePolicyItems = Array.isArray(config.venuePolicyItems) ? config.venuePolicyItems : [];
    if (Array.isArray(config.signupDocuments)) {
      state.signupDocuments = config.signupDocuments;
      document.querySelectorAll('.auth-policy-links').forEach((element) => { element.innerHTML = authPolicyLinks(); });
    }
    // A signup form drawn before the items arrived gets them now; hidden owner fields stay disabled.
    document.querySelectorAll('[data-policy-fields]').forEach((container) => {
      if (container.children.length) return;
      container.innerHTML = policyAnswerFieldsMarkup();
      const off = Boolean(container.closest('[data-owner-fields]')?.hidden);
      container.querySelectorAll('input,select').forEach((field) => { field.disabled = off; });
    });
    const brand = document.querySelector('.brand-copy strong');
    if (brand) brand.textContent = state.platformName;
    if (!localStorage.getItem('ons.language') && ['ar', 'en'].includes(config.defaultLanguage)) {
      window.onsI18n?.setLanguage(config.defaultLanguage, false);
      document.querySelectorAll('#app-language, #app-language-auth').forEach((select) => { select.value = config.defaultLanguage; });
    }
    if (maintenanceChanged || (nameChanged && !state.user)) render();
    state.webPushConfigured = Boolean(config.webPush);
    state.demoAccountsEnabled = Boolean(config.demoAccountsEnabled);
    state.phoneCountries = Array.isArray(config.phoneCountries) ? config.phoneCountries : [];
  const phoneSettings = [Boolean(config.phoneSignup), Boolean(config.phoneVerificationRequired), Boolean(config.whatsappCodes)];
    const phoneChanged = phoneSettings.join() !== [state.phoneLoginEnabled, state.phoneRequired, state.whatsappCodes].join();
    [state.phoneLoginEnabled, state.phoneRequired, state.whatsappCodes] = phoneSettings;
    if (!state.phoneLoginEnabled && state.authMethod === 'phone') {
      state.authMethod = 'email';
    }
    if (phoneChanged && !state.user && !state.data) render();
    const demoProviderEnabled = Boolean(config.demoProviderEnabled);
    if (state.demoProviderEnabled !== demoProviderEnabled) {
      state.demoProviderEnabled = demoProviderEnabled;
      if (!state.user && !state.data) render();
    }
    return config;
  })();
  return publicConfigLoad;
}

const WEB_PUSH_TOKEN = 'ons.push.token';
const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/10.14.1';

/** A notification token for this browser, from Firebase, or null when the browser cannot get one. */
async function browserPushToken(webPush) {
  if (!webPush || !('serviceWorker' in navigator) || !('Notification' in window) || !('PushManager' in window)) return null;
  const registration = await navigator.serviceWorker.register('/push-sw.js', { scope: '/' });
  const [{ initializeApp, getApps }, { getMessaging, getToken }] = await Promise.all([
    import(`${FIREBASE_SDK}/firebase-app.js`),
    import(`${FIREBASE_SDK}/firebase-messaging.js`),
  ]);
  const { vapidKey, ...options } = webPush;
  const app = getApps()[0] || initializeApp(options);
  return getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
}

/** Tells the server which account this browser's notifications belong to. */
async function registerBrowserPush(token) {
  await api('/api/account/push/devices', {
    method: 'POST',
    body: { token, platform: 'web', device: navigator.userAgentData?.brands?.at(-1)?.brand || navigator.platform || 'متصفح' },
  });
  localStorage.setItem(WEB_PUSH_TOKEN, token);
}

/** After sign-in: a browser that already allowed notifications keeps getting them for the new account. */
function syncBrowserPush() {
  void loadPublicConfig().then(async (config) => {
    if (!state.user || state.user.is_guest || !config?.webPush || Notification?.permission !== 'granted') return;
    if (state.user.push_enabled === false) return;
    const token = await browserPushToken(config.webPush);
    if (token) await registerBrowserPush(token);
  }).catch((error) => console.error('Browser notifications could not be renewed:', error));
}

/** Before sign-out, so the next person on this browser does not get this account's notifications. */
async function forgetBrowserPush() {
  const token = localStorage.getItem(WEB_PUSH_TOKEN);
  if (!token) return;
  localStorage.removeItem(WEB_PUSH_TOKEN);
  await api('/api/account/push/devices', { method: 'DELETE', body: { token } }).catch(() => null);
}

async function enablePushNotifications() {
  const config = await loadPublicConfig();
  if (!config?.webPush || !state.user) throw new Error('إشعارات المتصفح غير مفعّلة في المنصة حاليًا، أو انتهت الجلسة.');
  if (!('Notification' in window) || !('serviceWorker' in navigator)) throw new Error('هذا المتصفح لا يدعم الإشعارات. جرّب Chrome أو Edge أو Firefox، أو ثبّت تطبيق أنس.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('لم يُسمح بإشعارات المتصفح. راجع إذن الإشعارات في إعدادات المتصفح.');
  const token = await browserPushToken(config.webPush);
  if (!token) throw new Error('تعذر تجهيز الإشعارات في هذا المتصفح. حدّث الصفحة وحاول مرة أخرى.');
  await registerBrowserPush(token);
  await api('/api/account/push', { method: 'PUT', body: { enabled: true } });
  state.user.push_enabled = true;
  toast('تم تفعيل إشعارات المتصفح.');
  render();
}

/** Stops phone and browser notifications on every device; the in-app list keeps them. */
async function disablePushNotifications() {
  await api('/api/account/push', { method: 'PUT', body: { enabled: false } });
  state.user.push_enabled = false;
  toast('أُوقفت الإشعارات خارج الموقع. تبقى ظاهرة في صفحة الإشعارات.');
  render();
}

document.getElementById('app-dialog').addEventListener('cancel', (event) => {
  event.preventDefault();
  closeDialog();
});

document.addEventListener('click', (event) => {
  const authMethodButton = event.target.closest('[data-auth-method]');
  if (authMethodButton) {
    state.authMethod = authMethodButton.dataset.authMethod === 'phone' && state.phoneLoginEnabled ? 'phone' : 'email';
    render();
    return;
  }
  const galleryButton = event.target.closest('[data-gallery-src]');
  if (galleryButton) {
    const preview = document.getElementById('venue-preview-main');
    if (preview) {
      preview.src = galleryButton.dataset.gallerySrc;
      preview.alt = galleryButton.dataset.galleryAlt;
      document.querySelectorAll('.venue-gallery-thumb').forEach((thumb) => thumb.classList.toggle('active', thumb === galleryButton));
    }
    return;
  }
  const calendarNavigation = event.target.closest('[data-venue-calendar-nav]');
  if (calendarNavigation) {
    const calendar = document.getElementById('venue-availability-calendar');
    const venue = state.data.venues.find((item) => item.id === calendarNavigation.dataset.venueId);
    if (venue && calendar) {
      const month = venueCalendarMonthOffset(calendar.dataset.month, Number(calendarNavigation.dataset.venueCalendarNav));
      void run(() => loadVenueDetailCalendar(venue, month));
    }
    return;
  }
  const calendarRetry = event.target.closest('[data-venue-calendar-retry]');
  if (calendarRetry) {
    const calendar = document.getElementById('venue-availability-calendar');
    const venue = state.data.venues.find((item) => item.id === calendarRetry.dataset.venueId);
    if (venue && calendar) void run(() => loadVenueDetailCalendar(venue, calendar.dataset.month));
    return;
  }
  const reviewsRetry = event.target.closest('[data-venue-reviews-retry]');
  if (reviewsRetry) {
    void run(() => loadVenueDetailReviews(reviewsRetry.dataset.venueId));
    return;
  }
  const target = event.target.closest('button, a[data-page], [data-dialog-close]');
  if (!target) {
    if (event.target === document.getElementById('app-dialog')) closeDialog();
    return;
  }
  if (target.hasAttribute('data-dialog-close')) return closeDialog();
  if (target.dataset.dialogAction) {
    const action = target.dataset.dialogAction;
    if (action === 'close') {
      state.confirmAction = null;
      return closeDialog();
    }
    if (action === 'submit') return;
    if (action === 'cancel-payout-request') {
      void run(async () => {
        await api('/api/provider/payout-account', { method: 'DELETE' });
        closeDialog();
        await refresh({ message: 'أُلغي طلب تغيير الحساب.' });
      });
      return;
    }
    if (action === 'guest-login' || action === 'guest-register') {
      closeDialog();
      sessionStorage.removeItem('riwaq.guest');
      state.user = null;
      state.data = null;
      state.authMode = action === 'guest-register' ? 'register' : 'login';
      render();
      return;
    }
    if (action === 'confirm') {
      const callback = state.confirmAction;
      state.confirmAction = null;
      if (callback) void run(callback);
      return;
    }
    const [type, id] = action.split(':');
    closeDialog();
    if (typeof handleEngageDialogAction === 'function' && handleEngageDialogAction(type, id)) return;
    if (type === 'receipt') return printReceipt(findBooking(id));
    if (type === 'edit-legal-document') {
      if (state.user?.role !== 'admin') return toast('تحرير المستندات متاح لمدير النظام فقط.', true);
      return openLegalDocumentEditor(id);
    }
    if (type === 'book-venue' || type === 'venue-details') {
      const venue = state.data?.venues.find((item) => item.id === id);
      if (!venue) return toast('القاعة غير موجودة.', true);
      if (type === 'book-venue') createBooking(venue);
      else openVenueDetails(venue);
      return;
    }
    if (type === 'venue-services') return showVenueServices(id);
    if (type === 'customer-event') return void loadCustomerEvent(id);
    if (type === 'approve') return void run(() => approveBooking(id));
    if (type === 'reject') return rejectBooking(id);
    if (type === 'verify-payment') return void run(() => verifyPayment(id));
    if (type === 'reject-payment') return rejectPayment(id);
    if (type === 'pay') return payBooking(id);
    if (type === 'cancel') return cancelBooking(id);
    if (type === 'dispute') {
      const booking = bookingByIdOrToast(id);
      return booking && openDispute(booking, 'bookings', booking.venue);
    }
    if (type === 'record-refund') return recordRefund(id);
    if (type === 'reschedule') return void run(() => requestReschedule(id));
    if (type === 'reschedule-reject') return rejectReschedule(id);
    if (type === 'reschedule-approve') return approveReschedule(id);
  }
  if (target.dataset.page) {
    window.clearTimeout(ownerBookingsSearchTimer);
    state.page = target.dataset.page;
    state.serviceVenueBookingId = '';
    state.search = '';
    state.filter = 'all';
    if (state.page === 'owner-calendar' && state.user?.role === 'owner') {
      void loadOwnerCalendar();
      return;
    }
    if (state.page === 'owner-bookings' && state.user?.role === 'owner') {
      state.ownerBookingPage = 1;
      void loadOwnerBookings();
      return;
    }
    if (['owner-home', 'owner-payments'].includes(state.page) && state.user?.role === 'owner') {
      state.ownerReportPage = 1;
      void loadOwnerReport();
      return;
    }
    if (state.page === 'settings' && state.user?.role === 'customer' && !state.user.is_guest) {
      void run(async () => {
        const [owner, provider] = await Promise.all([api('/api/customer/owner-application'), api('/api/customer/provider-application')]);
        if (state.page !== 'settings' || state.user?.role !== 'customer') return;
        state.ownerApplication = owner.application;
        state.ownerApplicationImageCount = owner.imageCount || 0;
        state.ownerRoleAvailable = owner.ownerRoleAvailable;
        state.providerApplication = provider.application;
        state.providerRoleAvailable = provider.providerRoleAvailable;
        state.user.roles = [...new Set([...(state.user.roles || ['customer']),
          ...(owner.ownerRoleAvailable ? ['owner'] : []), ...(provider.providerRoleAvailable ? ['provider'] : [])])];
        render();
      });
    }
    render();
    return;
  }
  if (target.dataset.filter) {
    state.filter = target.dataset.filter;
    if (state.page === 'owner-bookings' && state.user?.role === 'owner') {
      window.clearTimeout(ownerBookingsSearchTimer);
      state.ownerBookingPage = 1;
      void loadOwnerBookings();
      return;
    }
    return render();
  }
  if (target.dataset.action) {
    if (state.page === 'owner-bookings' && state.user?.role === 'owner'
      && ['owner-bookings-page', 'owner-bookings-retry'].includes(target.dataset.action)) {
      window.clearTimeout(ownerBookingsSearchTimer);
      if (target.dataset.action === 'owner-bookings-page') state.ownerBookingPage = Number(target.dataset.pageNumber);
      void loadOwnerBookings();
      return;
    }
    if (['owner-home', 'owner-payments'].includes(state.page) && state.user?.role === 'owner'
      && ['owner-report-page', 'owner-report-retry', 'owner-report-clear'].includes(target.dataset.action)) {
      if (target.dataset.action === 'owner-report-clear') {
        state.ownerReportFilters = { venueId: '', start: '', end: '' };
        state.ownerReportPage = 1;
      }
      if (target.dataset.action === 'owner-report-page') state.ownerReportPage = Number(target.dataset.pageNumber);
      void loadOwnerReport();
      return;
    }
    if (state.page === 'owner-calendar' && state.user?.role === 'owner'
      && ['month-prev', 'month-next', 'calendar-retry'].includes(target.dataset.action)) {
      if (target.dataset.action === 'month-prev') state.monthOffset--;
      if (target.dataset.action === 'month-next') state.monthOffset++;
      void loadOwnerCalendar();
      return;
    }
    const bookingActions = ['booking-details', 'approve', 'reject', 'verify-payment', 'reject-payment', 'pay', 'cancel', 'review', 'support'];
    if (bookingActions.includes(target.dataset.action)) return showBookingDetailsOrAction(target);
    void run(() => handleVenueAction(target));
  }
});

document.addEventListener('submit', (event) => {
  if (event.target.id === 'owner-report-filters') {
    event.preventDefault();
    const form = new FormData(event.target);
    state.ownerReportFilters = { venueId: String(form.get('venue_id') || ''), start: String(form.get('start') || ''), end: String(form.get('end') || '') };
    state.ownerReportPage = 1;
    void loadOwnerReport();
    return;
  }
  if (event.target.id === 'auth-form') void submitAuth(event);
  if (event.target.id === 'venue-type-form') {
    event.preventDefault();
    const form = event.target;
    void run(async () => {
      const name = String(new FormData(form).get('name') || '').trim();
      const result = await api('/api/venue-types', { method: 'POST', body: { name } });
      state.data.venueTypes = result.venueTypes;
      render();
      toast(`أُضيف نوع القاعة «${name}».`);
    });
    return;
  }
  if (event.target.id === 'payment-gateway-form') {
    event.preventDefault();
    const form = event.target;
    void run(async () => {
      if (state.user?.role !== 'admin') throw new Error('إدارة بوابات الدفع متاحة للإدارة فقط.');
      const formData = new FormData(form);
      const name = String(formData.get('name') || '').trim();
      const result = await api('/api/payment-gateways', {
        method: 'POST',
        body: { name, provider: String(formData.get('provider') || '') },
      });
      state.data.paymentGateways = result.paymentGateways;
      render();
      toast(`أُضيفت بوابة الدفع «${name}» إلى القائمة.`);
    });
    return;
  }
  if (event.target.id === 'venue-search-form') {
    event.preventDefault();
    void run(() => applyCustomerSearch());
  }
  if (event.target.id === 'service-search-form') {
    event.preventDefault();
    void run(() => applyServiceSearch());
  }
});

document.addEventListener('input', (event) => {
  if (event.target.dataset?.helpSearch !== undefined) return filterHelpCenter(event.target);
  if (!event.target.matches('[data-search]')) return;
  const cursor = event.target.selectionStart;
  state.search = event.target.value;
  if (state.page === 'owner-bookings' && state.user?.role === 'owner') {
    window.clearTimeout(ownerBookingsSearchTimer);
    state.ownerBookingPage = 1;
    state.ownerBookings = null;
    renderOwnerBookingsPreservingFocus();
    ownerBookingsSearchTimer = window.setTimeout(() => {
      if (state.user?.role === 'owner' && state.page === 'owner-bookings') void loadOwnerBookings();
    }, 250);
    return;
  }
  const page = allPages[state.page];
  if (!page) return;
  document.getElementById('page-content').innerHTML = page();
  const search = document.querySelector('[data-search]');
  if (search) {
    search.focus();
    search.setSelectionRange(cursor, cursor);
  }
});

document.addEventListener('change', (event) => {
  if (event.target.matches('#governorate-search')) {
    updateWilayaSelect(document.getElementById('city-search'), 'OM', event.target.value, '', 'كل الولايات');
  }
  if (event.target.matches('#venue-market')) {
    const governorateSelect = document.getElementById('venue-governorate');
    const citySelect = document.getElementById('venue-city');
    governorateSelect.innerHTML = governorateOptions(event.target.value);
    updateWilayaSelect(citySelect, event.target.value, '', '');
  }
  if (event.target.matches('#venue-governorate')) {
    updateWilayaSelect(document.getElementById('venue-city'), document.getElementById('venue-market').value, event.target.value);
  }
  if (event.target.matches('#whatsapp-offers')) {
    const input = event.target;
    const enabled = input.checked;
    input.disabled = true;
    void api('/api/account/whatsapp-offers', { method: 'PUT', body: { enabled } })
      .then(() => {
        state.user.whatsapp_offers = enabled;
        toast(enabled ? 'ستصلك عروض أنس عبر واتساب.' : 'أُوقفت عروض واتساب.');
      })
      .catch((error) => { input.checked = !enabled; toast(error.message, true); })
      .finally(() => { input.disabled = false; });
  }
  if (event.target.matches('#customer-notifications')) {
    saveCustomerPreference('notifications', event.target.checked);
    toast(event.target.checked ? 'فُعّلت الإشعارات داخل التطبيق.' : 'أُوقفت الإشعارات داخل التطبيق.');
  }
  if (event.target.matches('#workspace-select')) {
    const { value } = event.target;
    if (requestInFlight) return renderHeader();
    void run(async () => {
      try { await switchWorkspace(value); } finally { if (state.user && state.data) renderHeader(); }
    });
    return;
  }
  if (event.target.matches('#customer-language, #app-language, #app-language-auth')) {
    saveCustomerPreference('language', event.target.value);
    render();
    toast('حُفظ تفضيل اللغة.');
  }
  if (event.target.matches('#customer-country')) {
    saveCustomerPreference('market', event.target.value);
    toast('حُفظ تفضيل الدولة.');
  }
  if (event.target.matches('[data-period]')) {
    state.period = Number(event.target.value);
    render();
  }
  if (event.target.matches('#package-select')) {
    const venue = state.data.venues.find((item) => item.id === document.querySelector('[data-booking-venue]')?.dataset.bookingVenue);
    const estimate = document.getElementById('booking-estimate');
    const selectedPackage = venue?.packages?.find((item) => item.name === event.target.value);
    if (venue && estimate && selectedPackage) {
      const price = selectedPackage.price;
      const market = state.data.markets.find((item) => item.code === venue.market_code);
      if (typeof refreshBookingEstimate === 'function') refreshBookingEstimate();
      else estimate.innerHTML = bookingEstimate(venue, market, price);
      const includes = document.getElementById('booking-package-includes');
      if (includes) includes.innerHTML = selectedPackage.includes?.length
        ? selectedPackage.includes.map((item) => `<span class="feature-pill">${h(item)}</span>`).join('')
        : '<span class="help-text">لم تُحدد تفاصيل لهذه الباقة.</span>';
      const suggestion = document.getElementById('package-service-suggestion');
      if (suggestion) suggestion.innerHTML = packageServiceSuggestion(selectedPackage);
    }
  }
});

document.getElementById('mobile-menu').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('mobile-open');
});

document.getElementById('customer-bottom-nav').addEventListener('click', (event) => {
  if (event.target.closest('#bottom-more')) document.getElementById('sidebar').classList.toggle('mobile-open');
});

document.getElementById('mobile-menu-close').addEventListener('click', () => {
  document.getElementById('sidebar').classList.remove('mobile-open');
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') document.getElementById('sidebar').classList.remove('mobile-open');
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('.calendar-event')) {
    event.preventDefault();
    bookingDetails(event.target.dataset.id);
  }
});

document.addEventListener('click', (event) => {
  if (window.innerWidth <= 800 && document.getElementById('sidebar').classList.contains('mobile-open')
    && !event.target.closest('.sidebar') && !event.target.closest('#mobile-menu') && !event.target.closest('#bottom-more')) {
    document.getElementById('sidebar').classList.remove('mobile-open');
  }
});

function updateClientPages() {
  allPages['my-bookings'] = renderCustomerBookingFallback;
}

updateClientPages();
window.setInterval(() => void refreshIfChanged(), 20_000);
document.addEventListener('visibilitychange', () => void refreshIfChanged());
const splashDelay = linkedVenueId() || returnedPaymentId() ? null : new Promise((resolve) => window.setTimeout(resolve, 5000));
Promise.all([bootstrap(), splashDelay]).finally(() => {
  document.getElementById('splash-screen').hidden = true;
  document.querySelector('.app-shell').hidden = false;
});
