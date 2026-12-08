import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function customerApp() {
  const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
  const context = vm.createContext({
    URLSearchParams,
    window: { onsI18n: { getLocale: () => 'en-US' }, setTimeout, clearTimeout },
    document: { addEventListener() {}, getElementById: () => ({ addEventListener() {} }) },
  });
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
    { id: 'expensive', provider_id: 'provider-1', price: 400 },
    { id: 'blocked', provider_id: 'provider-blocked', price: 50 },
    { id: 'cheap', provider_id: 'provider-2', price: 100 },
  ];
  vm.runInContext(`
    state.data = { providerServices: testServices };
    state.user = { id: 'customer-1', role: 'customer' };
    render = () => {};
  `, context);

  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(Array.from(vm.runInContext('state.serviceSearchResultIds', context)), ['cheap', 'expensive']);
  assert.equal(context.requestedUrl, '/api/service-availability?from=2099-06-01&to=2099-06-07');

  values['service-price-sort'] = 'desc';
  await vm.runInContext('applyServiceSearch()', context);
  assert.deepEqual(Array.from(vm.runInContext('state.serviceSearchResultIds', context)), ['expensive', 'cheap']);
  values['service-date-to'] = '';
  await assert.rejects(vm.runInContext('applyServiceSearch()', context), /تاريخ بداية ونهاية/);
});
