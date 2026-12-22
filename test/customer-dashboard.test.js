import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function customerApp() {
  const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  const source = await read('app.js');
  const context = vm.createContext({
    URLSearchParams,
    window: { onsI18n: { getLocale: () => 'en-US' }, setTimeout, clearTimeout },
    document: { addEventListener() {}, getElementById: () => ({ addEventListener() {} }) },
  });
  for (const name of ['app-venues.js', 'app-content.js', 'app-account.js', 'app-map-picker.js', 'app-legal.js']) vm.runInContext(await read(name), context);
  vm.runInContext(source.slice(0, source.lastIndexOf('updateClientPages();')), context);
  return context;
}

test('customer overview counts only the signed-in customer bookings and excludes past events', async () => {
  const context = await customerApp();
  vm.runInContext(`
    state.user = { id: 'customer-1', role: 'customer', name: 'Customer' };
    state.data = { bookings: [
      { id: 'pending', customer_id: 'customer-1', status: 'pending', date: '2099-06-02', start: '17:00', venue: 'Hall One' },
      { id: 'payment', customer_id: 'customer-1', status: 'awaiting_payment', date: '2099-06-03', start: '18:00', venue: 'Hall Two' },
      { id: 'upcoming', customer_id: 'customer-1', status: 'confirmed', date: '2099-06-04', start: '19:00', end: '22:00', venue: 'Hall Three' },
      { id: 'past', customer_id: 'customer-1', status: 'confirmed', date: '2000-01-01', start: '19:00', end: '22:00', venue: 'Past Hall' },
      { id: 'other', customer_id: 'customer-2', status: 'awaiting_payment', date: '2099-06-01', start: '17:00', venue: 'Other Customer Hall' },
    ] };
  `, context);

  const html = vm.runInContext('renderCustomerOverview()', context);
  assert.match(html, /<span>بانتظار رد القاعة<\/span><strong>1<\/strong>/);
  assert.match(html, /<span>بانتظار الدفع<\/span><strong>1<\/strong>/);
  assert.match(html, /<span>مناسبات مؤكدة قادمة<\/span><strong>1<\/strong>/);
  assert.match(html, /Hall Two/);
  assert.match(html, /Hall Three/);
  assert.doesNotMatch(html, /Other Customer Hall|Past Hall/);
});

test('customer overview appears in My Bookings instead of Discover', async () => {
  const context = await customerApp();
  vm.runInContext(`
    state.user = { id: 'customer-1', role: 'customer', name: 'Customer' };
    state.data = { bookings: [], venues: [], markets: [], ads: [], venueTypes: [], favorites: [] };
  `, context);

  const bookingsPage = vm.runInContext('renderCustomerBookings()', context);
  const discoverPage = vm.runInContext('renderCustomerDiscovery()', context);
  assert.match(bookingsPage, /<section class="customer-overview"/);
  assert.doesNotMatch(discoverPage, /customer-overview/);
});

test('customer settings expose the owner application status and approved workspace switch', async () => {
  const context = await customerApp();
  context.localStorage = { getItem: () => null };
  context.window.onsI18n.getLanguage = () => 'ar';
  vm.runInContext(`
    state.user = { id: 'customer-1', role: 'customer', name: 'Customer', email: 'customer@example.test' };
    state.data = { markets: [], notifications: [], venues: [], bookings: [] };
    state.ownerApplication = null;
    state.ownerRoleAvailable = false;
  `, context);

  let html = vm.runInContext('renderCustomerSettings()', context);
  assert.match(html, /data-action="owner-application"/);
  assert.match(html, /باستخدام حسابك الحالي/);

  vm.runInContext(`state.ownerApplication = { status: 'pending', rejection_reason: '' }; state.ownerApplicationImageCount = 2;`, context);
  html = vm.runInContext('renderCustomerSettings()', context);
  assert.match(html, /قيد مراجعة الإدارة/);
  assert.match(html, /data-action="owner-application-images"/);
  assert.match(html, /2 من 8/);
  assert.doesNotMatch(html, /data-action="owner-application"/);

  vm.runInContext(`state.ownerApplication = { status: 'approved', rejection_reason: '' }; state.ownerRoleAvailable = true;`, context);
  html = vm.runInContext('renderCustomerSettings()', context);
  assert.match(html, /data-action="switch-role" data-role="owner"/);
});

test('owner venue cards show incomplete approval drafts without placeholder prices or capacity', async () => {
  const context = await customerApp();
  vm.runInContext(`
    state.user = { id: 'owner-1', role: 'owner' };
    state.data = { favorites: [], markets: [] };
    state.compareVenueIds = [];
    state.search = '';
  `, context);

  const html = vm.runInContext(`venueCard({
    id: 'draft-1', name: 'قاعة سمير', city: 'السيب', governorate: 'مسقط', area: 'الموالح',
    type: 'قاعة مناسبات', image: '', features: [], status: 'review', setup_complete: false,
    rating: 0, reviews: 0, capacity: 1, price: 1, market_code: 'OM', latitude: 23, longitude: 58,
  })`, context);
  assert.match(html, /أكمل بيانات القاعة/);
  assert.match(html, /أكمل السعة/);
  assert.match(html, /أكمل السعر/);
  assert.doesNotMatch(html, /حتى 1 ضيف|1 OMR/);
});

test('owner submits a venue revision only after all selected files upload', async () => {
  const context = await customerApp();
  context.File = File;
  context.document.getElementById = () => null;
  context.document.querySelector = () => null;
  context.document.querySelectorAll = () => [];
  vm.runInContext(`
    state.user = { id: 'owner-1', role: 'owner' };
    state.data = { markets: [{ code: 'OM', active: true }], venueTypes: [] };
    openDialog = (options) => { globalThis.editor = options; };
    initializeVenueMapPicker = () => {};
    closeDialog = () => {};
    refresh = async () => {};
    fileToDataUrl = async () => 'data:image/png;base64,test';
    globalThis.calls = [];
    api = async (path, options) => {
      calls.push({ path, body: options.body });
      if (path.endsWith('/edit/submit')) return {};
      if (path.endsWith('/image')) return { edit_revision: 'cover-revision' };
      if (path.endsWith('/media')) return { edit_revision: 'file-revision' };
      return { venue: { id: 'venue-1' }, edit_revision: 'data-revision' };
    };
    addOrEditVenue({ id: 'venue-1', name: 'Hall', status: 'active', type: 'Hall', city: 'City', area: 'Area',
      features: [], image: '', media: [], market_code: 'OM', packages: [{ name: 'Basic', price: 250 }] });
  `, context);
  const values = {
    name: 'Hall', governorate: 'مسقط', city: 'السيب', area: 'Area', type: 'Hall', market_code: 'OM',
    booking_start: '17:00', booking_end: '23:00', deposit: '0', cancellation_policy: 'non_refundable',
    cancellation_days: '1', capacity: '100', bank_name: 'Bank', bank_account_name: 'Owner', bank_iban: 'OM1234567890123',
    image: new File(['cover'], 'cover.png', { type: 'image/png' }),
  };
  const lists = {
    gallery: [new File(['gallery'], 'gallery.png', { type: 'image/png' })], attachments: [],
    package_name: ['Basic'], package_price: ['250'], package_includes: ['Hall'],
  };
  const form = { get: (name) => values[name] ?? '', getAll: (name) => lists[name] ?? [] };
  await context.editor.onSubmit(form);
  assert.deepEqual(Array.from(context.calls, (call) => call.path), [
    '/api/venues/venue-1', '/api/venues/venue-1/image', '/api/venues/venue-1/media', '/api/venues/venue-1/edit/submit',
  ]);
  assert.equal(context.calls[3].body.revision, 'file-revision');

  vm.runInContext(`
    calls = [];
    globalThis.lastToast = '';
    toast = (message) => { lastToast = message; };
    api = async (path, options) => {
      calls.push({ path, body: options.body });
      if (path.endsWith('/media')) throw new Error('upload failed');
      if (path.endsWith('/image')) return { edit_revision: 'cover-revision' };
      return { venue: { id: 'venue-1' }, edit_revision: 'data-revision' };
    };
  `, context);
  await context.editor.onSubmit(form);
  assert.equal(context.calls.some((call) => call.path.endsWith('/edit/submit')), false);
  assert.match(context.lastToast, /مسودة غير مرسلة/);
});

test('owner venue editor previews existing images with delete controls', async () => {
  const context = await customerApp();
  context.document.getElementById = () => null;
  context.document.querySelector = () => null;
  context.document.querySelectorAll = () => [];
  vm.runInContext(`
    state.user = { id: 'owner-1', role: 'owner' };
    state.data = { markets: [{ code: 'OM', active: true }], venueTypes: [] };
    openDialog = (options) => { globalThis.dialogBody = options.body; };
    addOrEditVenue({
      id: 'venue-1', name: 'قاعة', type: 'قاعة', city: 'السيب', area: 'المنطقة',
      features: [], image: '/media/cover.png', market_code: 'OM',
      media: [{ id: 'image-1', kind: 'image', name: 'gallery', path: '/media/gallery.png' }],
    });
  `, context);
  assert.match(context.dialogBody, /src="\/media\/cover\.png"/);
  assert.match(context.dialogBody, /src="\/media\/gallery\.png"/);
  assert.equal((context.dialogBody.match(/data-delete-venue-image=/g) || []).length, 2);
});

test('dialog errors show once and disappear after the notification timeout', async () => {
  const context = await customerApp();
  const notifications = [];
  const timeouts = [];
  const dialog = { open: true };
  const authError = { hidden: true, textContent: '' };
  const region = { append: (item) => notifications.push(item) };
  context.console = { error() {} };
  context.window.setTimeout = (callback, delay) => timeouts.push({ callback, delay });
  context.document.getElementById = (id) => ({
    'app-dialog': dialog, 'dialog-toast-region': region, 'auth-error': authError,
  })[id];
  context.document.querySelectorAll = () => [];
  context.document.createElement = () => ({
    setAttribute() {},
    remove() { notifications.splice(notifications.indexOf(this), 1); },
  });

  await vm.runInContext("run(async () => { throw new Error('تحقق من المرافق الأخرى.'); })", context);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].textContent, 'تحقق من المرافق الأخرى.');
  assert.equal(authError.hidden, true);
  assert.equal(timeouts[0].delay, 4500);
  timeouts[0].callback();
  assert.equal(notifications.length, 0);
});

test('login page offers email, and the phone only when the administrator allows it, without Google or Apple', async () => {
  const context = await customerApp();
  context.location = { hostname: 'localhost', protocol: 'http:' };
  context.localStorage = { getItem: () => 'ar' };
  context.window.onsI18n.getLanguage = () => 'ar';
  const elements = {};
  context.document.getElementById = (id) => elements[id] ||= { innerHTML: '', textContent: '', value: '' };
  vm.runInContext(`
    state.authMode = 'login';
    state.authMethod = 'email';
    state.phoneLoginEnabled = true;
  `, context);

  vm.runInContext('renderAuth()', context);
  let html = elements['page-content'].innerHTML;
  assert.match(html, /data-auth-method="email"/);
  assert.match(html, /data-auth-method="phone"/);
  vm.runInContext(`state.authMethod = 'phone'; renderAuth();`, context);
  assert.match(elements['page-content'].innerHTML, /name="phone"[^>]*required/);
  assert.match(elements['page-content'].innerHTML, /اتركها فارغة ليصلك رمز على واتساب/);
  vm.runInContext(`state.phoneLoginEnabled = false; renderAuth();`, context);
  html = elements['page-content'].innerHTML;
  assert.doesNotMatch(html, /data-auth-method="phone"|name="phone"/);
  assert.match(html, /name="email"/);
  // Sign-in needs no account type: users enter with their main role and switch roles in Settings.
  assert.doesNotMatch(html, /login-account-role|نوع الحساب/);
  assert.match(html, /الدخول كضيف/);
  assert.doesNotMatch(html, /Google|Apple|oauth-google|oauth-apple|auth-social/);
});

test('guest booking actions prompt for an account instead of opening a booking form', async () => {
  const context = await customerApp();
  vm.runInContext(`
    state.user = { id: null, role: 'customer', is_guest: true };
    openDialog = (options) => { globalThis.guestDialog = options; };
    createBooking({});
  `, context);
  assert.equal(context.guestDialog.title, 'الحجز يتطلب حسابًا');
  assert.ok(context.guestDialog.buttons.some((button) => button.action === 'guest-register'));
  vm.runInContext('guestDialog = null; openServiceBooking({})', context);
  assert.equal(context.guestDialog.title, 'الحجز يتطلب حسابًا');
});

test('guest favorites persist on the device and stay separate from account favorites', async () => {
  const context = await customerApp();
  const local = new Map();
  const session = new Map();
  context.localStorage = { getItem: (key) => local.get(key) ?? null, setItem: (key, value) => local.set(key, value) };
  context.sessionStorage = { getItem: (key) => session.get(key) ?? null, setItem: (key, value) => session.set(key, value) };
  vm.runInContext(`
    state.user = { id: null, role: 'customer', is_guest: true };
    state.data = { venues: [{ id: 'venue-1', status: 'active' }], favorites: [], bookings: [] };
    render = () => {};
    toast = () => {};
    venueCard = () => '';
    syncOneSignalIdentity = () => {};
    api = async () => ({ venues: [{ id: 'venue-1', status: 'active' }], favorites: [], bookings: [] });
  `, context);

  await vm.runInContext("handleVenueAction({ dataset: { action: 'favorite', id: 'venue-1' } })", context);
  assert.equal(local.get('riwaq.customer.guest.favorites'), 'venue-1');
  await vm.runInContext('loadData()', context);
  assert.equal(vm.runInContext("state.data.favorites.includes('venue-1')", context), true);
  assert.match(vm.runInContext('renderSavedVenues()', context), /هذا الجهاز فقط/);
  await vm.runInContext("handleVenueAction({ dataset: { action: 'favorite', id: 'venue-1' } })", context);
  assert.equal(local.get('riwaq.customer.guest.favorites'), '');

  vm.runInContext(`
    state.user = { id: 'customer-1', role: 'customer' };
    api = async () => ({ venues: [{ id: 'venue-1', status: 'active' }], favorites: ['venue-1'], bookings: [] });
  `, context);
  await vm.runInContext('loadData()', context);
  assert.equal(vm.runInContext("state.data.favorites.includes('venue-1')", context), true);
});

test('guest account-only actions explain their limitation without a registration prompt', async () => {
  const context = await customerApp();
  vm.runInContext(`
    state.user = { id: null, role: 'customer', is_guest: true };
    state.data = { notifications: [] };
    state.oneSignalConfigured = true;
    openDialog = (options) => { globalThis.guestDialog = options; };
  `, context);
  for (const action of ['openProfileEditor()', 'openChangePassword()', 'openContactForm()']) {
    vm.runInContext(action, context);
    assert.doesNotMatch(context.guestDialog.body, /التسجيل|تسجيل الدخول/);
    assert.ok(context.guestDialog.buttons.every((button) => button.action === 'close'));
  }
  vm.runInContext('openNotifications()', context);
  assert.doesNotMatch(context.guestDialog.body, /enable-push/);
  assert.match(vm.runInContext('renderCustomerBookings()', context), /لا توجد حجوزات في وضع الضيف/);
});

test('email registration requires a phone number field', async () => {
  const context = await customerApp();
  context.location = { hostname: 'localhost', protocol: 'http:' };
  context.localStorage = { getItem: () => 'ar' };
  context.window.onsI18n.getLanguage = () => 'ar';
  const elements = {};
  context.document.getElementById = (id) => elements[id] ||= { innerHTML: '', textContent: '', value: '' };
  vm.runInContext(`
    state.authMode = 'register';
    state.authMethod = 'email';
  `, context);

  vm.runInContext('renderAuth()', context);
  const html = elements['page-content'].innerHTML;
  assert.match(html, /name="email"/);
  assert.match(html, /name="phone"/);
  assert.match(html, /رقم الهاتف/);
  assert.match(html, /رقم IBAN \(اختياري\)/);
  assert.match(html, /name="country"/);
  assert.match(html, /name="governorate"/);
  assert.match(html, /name="city"/);
  assert.match(html, /بنك مسقط/);
  assert.match(html, /name="provider_service_type"/);
  assert.match(html, /name="provider_full_name"/);
  assert.match(html, /name="has_commercial_record"/);
  assert.match(html, /name="provider_bank_account_number"/);
  assert.match(html, /مستخدم عادي/);
  assert.match(html, /مقدم خدمة/);
  assert.match(html, /صاحب قاعة/);
});

test('customer settings include the password change action', async () => {
  const context = await customerApp();
  context.localStorage = { getItem: () => null };
  context.window.onsI18n.getLanguage = () => 'ar';
  vm.runInContext(`
    state.user = { id: 'customer-1', role: 'customer', name: 'Customer', email: 'customer@example.com' };
    state.data = { markets: [], notifications: [] };
  `, context);

  const settingsPage = vm.runInContext('renderCustomerSettings()', context);
  assert.match(settingsPage, /data-action="change-password"/);
  assert.match(settingsPage, /settings-row-key-icon/);
  assert.match(settingsPage, /حدّث كلمة المرور لحماية حسابك/);
});

test('owner registration selects its map location instead of entering a map URL', async () => {
  const context = await customerApp();
  const html = vm.runInContext("ownerRegistrationFields('otp')", context);
  assert.match(html, /id="otp-location-map"/);
  assert.match(html, /id="otp-latitude" name="latitude" type="hidden"/);
  assert.match(html, /id="otp-longitude" name="longitude" type="hidden"/);
  assert.match(html, /id="otp-map-url" name="map_url" type="hidden"/);
  assert.match(html, /name="venue_images" type="file"/);
  assert.match(html, /حدد موقع القاعة بالضغط على النقطة المطلوبة/);
  assert.doesNotMatch(html, /name="map_url" type="url"/);
});

test('customer discovery separates active ads, featured, luxury, offer and newest venues', async () => {
  const context = await customerApp();
  const venue = (id, fields = {}) => ({
    id, name: id, type: 'قاعة مناسبات', status: 'active', is_featured: false,
    offer_title: '', offer_expires_at: '', created_at: '2026-01-01',
    rating: 4.5, reviews: 10, city: 'مسقط', governorate: 'محافظة مسقط', area: '',
    latitude: null, longitude: null, image: '', features: [], owner_id: 'owner',
    market_code: 'OM', price: 100, capacity: 100, ...fields,
  });
  context.testVenues = [
    venue('Sponsored Hall', { is_featured: true }),
    venue('Featured Hall', { is_featured: true }),
    venue('Luxury Hall', { type: 'قصر أفراح' }),
    venue('Offer Hall', { offer_title: 'خصم', offer_expires_at: '2099-12-31' }),
    venue('Newest Hall', { created_at: '2026-12-01' }),
  ];
  context.testAds = [
    { id: 'ad-search', venue_id: 'Sponsored Hall', title: 'Search paid ad', placement: 'search_top' },
    { id: 'ad-offers', venue_id: 'Offer Hall', title: 'Offers page ad', placement: 'offers' },
  ];
  vm.runInContext(`
    state.user = { id: 'customer-1', role: 'customer', name: 'Customer' };
    state.data = {
      venues: testVenues, ads: testAds, bookings: [], favorites: [],
      markets: [{ code: 'OM', currency_code: 'OMR', symbol: 'ر.ع.', cities: [], governorates: {} }],
      venueTypes: [],
    };
    state.compareVenueIds = ['Featured Hall'];
  `, context);

  const html = vm.runInContext('renderCustomerDiscovery()', context);
  assert.match(html, /id="price-sort-search"/);
  assert.match(html, /id="date-from-search"/);
  assert.match(html, /id="date-to-search"/);
  const sectionTitles = ['إعلانات القاعات المعتمدة', 'قاعات مميزة', 'قاعات فاخرة', 'قاعات بها عروض', 'أحدث القاعات'];
  const sectionPositions = sectionTitles.map((title) => html.indexOf(title));
  assert.ok(sectionPositions.every((position) => position >= 0));
  assert.deepEqual(sectionPositions, [...sectionPositions].sort((a, b) => a - b));
  const searchPosition = html.indexOf('<section class="customer-banner">');
  const adPosition = html.indexOf('<section class="ad-section">');
  const comparisonPosition = html.indexOf('<section class="comparison-bar">');
  assert.ok(searchPosition < adPosition && adPosition < comparisonPosition && comparisonPosition < sectionPositions[1]);
  assert.match(html, /Search paid ad/);
  assert.doesNotMatch(html, /Offers page ad/);
  assert.match(html.slice(0, sectionPositions[1]), /Sponsored Hall/);
  assert.doesNotMatch(html.slice(sectionPositions[1]), /Sponsored Hall/);
  assert.match(html.slice(sectionPositions[1], sectionPositions[2]), /Featured Hall/);
  assert.match(html.slice(sectionPositions[2], sectionPositions[3]), /Luxury Hall/);
  assert.match(html.slice(sectionPositions[3], sectionPositions[4]), /Offer Hall/);
  assert.match(html.slice(sectionPositions[4]), /Newest Hall/);
});

test('venue details show public hall information, reviews, availability, and a persistent booking action', async () => {
  const context = await customerApp();
  const venue = {
    id: 'venue-details', name: 'قاعة التفاصيل', type: 'قاعة مناسبات', status: 'active',
    venue_number: 'ONS-000007', license_number: 'LIC-180', city: 'بوشر', governorate: 'محافظة مسقط',
    area: 'العذيبة', latitude: 23.6, longitude: 58.4, capacity: 180, price: 250,
    rating: 4.8, reviews: 12, market_code: 'OM', image: '/cover.webp',
    media: [{ kind: 'image', path: '/gallery.webp' }], features: ['دورات المياه', 'مواقف'],
    booking_start: '17:00', booking_end: '23:00', deposit: 35,
    cancellation_policy: 'deadline', cancellation_days: 5,
    packages: [{ name: 'الباقة الذهبية', price: 300, includes: ['القاعة', 'الضيافة'] }],
    policies: 'يمنع التدخين داخل القاعة.', change_policy: 'التعديل حسب توفر القاعة.',
    installment_details: 'تواصل مع الإدارة لمعرفة التفاصيل.',
  };
  let dialogOptions;
  context.document.getElementById = () => null;
  context.openDialog = (options) => { dialogOptions = options; };
  Object.assign(context, { testVenue: venue });
  vm.runInContext(`
    state.user = { id: 'customer-1', role: 'customer', name: 'Customer' };
    state.data = { venues: [testVenue], bookings: [], markets: [{ code: 'OM', currency_code: 'OMR' }] };
  `, context);
  await context.openVenueDetails(venue);

  assert.equal(dialogOptions.venueDetail, true);
  assert.match(dialogOptions.body, /ONS-000007/);
  assert.match(dialogOptions.body, /LIC-180/);
  assert.match(dialogOptions.body, /بوشر/);
  assert.match(dialogOptions.body, /دورات المياه/);
  assert.match(dialogOptions.body, /17:00/);
  assert.match(dialogOptions.body, /23:00/);
  assert.match(dialogOptions.body, /gallery\.webp/);
  assert.match(dialogOptions.body, /تقييمات وآراء العملاء/);
  assert.match(dialogOptions.body, /التقويم والتوفر/);
  assert.match(dialogOptions.body, /35/);
  assert.match(dialogOptions.body, /معلومات التقسيط/);
  assert.match(dialogOptions.body, /سياسة تعديل الحجز|تعديل الحجز/);
  assert.match(dialogOptions.body, /قاعات مشابهة/);
  assert.doesNotMatch(dialogOptions.body, /openstreetmap|العذيبة|58\.4|23\.6/);
  assert.equal(dialogOptions.buttons.length, 1);
  assert.equal(dialogOptions.buttons[0].label, 'احجز الآن');
  assert.match(dialogOptions.buttons[0].className, /venue-detail-book-button/);
});

test('venue search sorts prices both ways and sends the selected date range', async () => {
  const context = await customerApp();
  const values = {
    'governorate-search': '', 'city-search': '', 'type-search': '',
    'min-price-search': '', 'max-price-search': '', 'price-sort-search': 'asc',
    'date-from-search': '2099-06-01', 'date-to-search': '2099-06-07',
  };
  context.document.getElementById = (id) => ({ value: values[id] || '' });
  context.api = async (url) => {
    context.requestedUrl = url;
    return { unavailableVenueIds: ['blocked'] };
  };
  context.testVenues = [
    { id: 'expensive', status: 'active', price: 400 },
    { id: 'blocked', status: 'active', price: 50 },
    { id: 'cheap', status: 'active', price: 100 },
  ];
  vm.runInContext(`
    state.data = { venues: testVenues };
    state.user = { id: 'customer-1', role: 'customer' };
    render = () => {};
  `, context);

  await vm.runInContext('applyCustomerSearch()', context);
  assert.deepEqual(Array.from(vm.runInContext('state.discoveryResultIds', context)), ['cheap', 'expensive']);
  assert.equal(context.requestedUrl, '/api/availability?from=2099-06-01&to=2099-06-07');

  values['price-sort-search'] = 'desc';
  await vm.runInContext('applyCustomerSearch()', context);
  assert.deepEqual(Array.from(vm.runInContext('state.discoveryResultIds', context)), ['expensive', 'cheap']);
  values['date-to-search'] = '';
  await assert.rejects(vm.runInContext('applyCustomerSearch()', context), /تاريخ بداية ونهاية/);
});

test('service search sorts prices both ways and filters unavailable providers for a date range', async () => {
  const context = await customerApp();
  const values = {
    'service-price-sort': 'asc',
    'service-date-from': '2099-06-01',
    'service-date-to': '2099-06-07',
  };
  context.document.getElementById = (id) => ({ value: values[id] || '' });
  context.api = async (url) => {
    context.requestedUrl = url;
    return { unavailableProviderIds: ['provider-blocked'] };
  };
  context.testServices = [
    { id: 'expensive', provider_id: 'provider-1', category: 'photography', name: 'Album', price: 400 },
    { id: 'blocked', provider_id: 'provider-blocked', category: 'photography', name: 'Album', price: 50 },
    { id: 'cheap', provider_id: 'provider-2', category: 'photography', name: 'Album', price: 100 },
    { id: 'food', provider_id: 'provider-3', category: 'hospitality', name: 'Dinner', price: 200 },
  ];
  context.testProviders = [
    { id: 'provider-1', name: 'Muscat Studio', governorates: ['محافظة مسقط'], rating: 3, reviews: 2, bookings_count: 9 },
    { id: 'provider-2', name: 'Salalah Lens', governorates: ['محافظة ظفار'], rating: 5, reviews: 4, bookings_count: 1 },
    { id: 'provider-3', name: 'Everywhere Food', governorates: [], rating: 4, reviews: 1, bookings_count: 3 },
  ];
  vm.runInContext(`
    state.data = { providerServices: testServices, serviceProviders: testProviders };
    state.user = { id: 'customer-1', role: 'customer' };
    render = () => {};
  `, context);

  const results = () => Array.from(vm.runInContext('state.serviceSearchResultIds', context));
  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(results(), ['cheap', 'food', 'expensive']);
  assert.equal(context.requestedUrl, '/api/service-availability?from=2099-06-01&to=2099-06-07');

  values['service-price-sort'] = 'desc';
  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(results(), ['expensive', 'food', 'cheap']);
  values['service-price-sort'] = 'rating';
  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(results(), ['cheap', 'food', 'expensive'], 'the best rated provider first');
  values['service-price-sort'] = 'popular';
  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(results(), ['expensive', 'food', 'cheap']);

  values['service-price-sort'] = '';
  values['service-category'] = 'photography';
  values['service-governorate'] = 'محافظة ظفار';
  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(results(), ['cheap'], 'a provider serving another governorate is left out');
  values['service-category'] = '';
  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(results(), ['cheap', 'food'], 'a provider with no governorates serves all of Oman');
  values['service-governorate'] = '';
  values['service-query'] = 'muscat';
  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(results(), ['expensive']);
  values['service-query'] = '';
  values['service-min-price'] = '150';
  values['service-max-price'] = '300';
  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(results(), ['food']);
  values['service-min-price'] = '500';
  await assert.rejects(vm.runInContext('applyServiceSearch()', context), /نطاق سعر/);
  values['service-min-price'] = '';
  values['service-date-to'] = '';
  await assert.rejects(vm.runInContext('applyServiceSearch()', context), /تاريخ بداية ونهاية/);
});
