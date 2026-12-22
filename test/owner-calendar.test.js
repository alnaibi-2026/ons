import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function calendarApp() {
  const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  const source = await read('app.js');
  const handlers = {};
  const context = vm.createContext({
    URLSearchParams,
    window: { onsI18n: { getLocale: () => 'en-US' }, setTimeout, clearTimeout },
    document: {
      addEventListener: (type, handler) => { (handlers[type] ||= []).push(handler); },
      getElementById: () => ({ addEventListener() {} }),
    },
  });
  for (const name of ['app-venues.js', 'app-content.js', 'app-account.js', 'app-map-picker.js', 'app-legal.js']) vm.runInContext(await read(name), context);
  vm.runInContext(source.slice(0, source.lastIndexOf('updateClientPages();')), context);
  vm.runInContext("state.user = { id: 'owner', role: 'owner' }; state.page = 'owner-calendar'; state.data = { bookings: [] }; render = () => {};", context);
  return { context, state: vm.runInContext('state', context), handlers };
}

test('owner calendar renders all daily entries, blocked venues and opens older booking data', async () => {
  const { context, state, handlers } = await calendarApp();
  const date = vm.runInContext('ownerCalendarDate()', context);
  const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  state.ownerCalendar = {
    userId: 'owner', month, loading: false, error: '',
    bookings: [1, 2, 3].map((id) => ({ id: `old-${id}`, date: `${month}-10`, venue: `Hall ${id}`, customer: `Guest ${id}`, status: 'pending' })),
    blockedDates: [{ date: `${month}-10`, venue: 'Blocked hall' }],
  };
  const html = vm.runInContext('renderOwnerCalendar()', context);
  for (let id = 1; id <= 3; id++) assert.match(html, new RegExp(`Hall ${id} — Guest ${id}`));
  assert.match(html, /محجوب<\/span>: Blocked hall/);
  assert.equal(vm.runInContext("findBooking('old-3').id", context), 'old-3');
  context.showBooking = (booking) => { context.openedBooking = booking; };
  vm.runInContext('displayBooking = showBooking', context);
  const target = { dataset: { action: 'booking-details', id: 'old-3' }, hasAttribute: () => false };
  handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? target : null } });
  assert.equal(context.openedBooking.id, 'old-3');
});

test('owner calendar ignores stale month responses and exposes failures', async () => {
  const { context, state, handlers } = await calendarApp();
  const pending = [];
  context.fakeApi = (url) => new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
  vm.runInContext('api = fakeApi', context);
  const first = vm.runInContext('loadOwnerCalendar()', context);
  const target = { dataset: { action: 'month-next' }, hasAttribute: () => false };
  handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? target : null } });
  assert.equal(pending.length, 2);
  const currentMonth = state.ownerCalendar.month;
  pending[1].resolve({ bookings: [{ id: 'new-month' }], blockedDates: [] });
  await new Promise((resolve) => setImmediate(resolve));
  pending[0].resolve({ bookings: [{ id: 'stale-month' }], blockedDates: [] });
  await first;
  assert.equal(state.ownerCalendar.month, currentMonth);
  assert.equal(state.ownerCalendar.bookings[0].id, 'new-month');

  const failed = vm.runInContext('loadOwnerCalendar()', context);
  pending[2].reject(new Error('Calendar unavailable'));
  await failed;
  assert.match(vm.runInContext('renderOwnerCalendar()', context), /Calendar unavailable/);
  assert.match(vm.runInContext('renderOwnerCalendar()', context), /calendar-retry/);
  const retry = { dataset: { action: 'calendar-retry' }, hasAttribute: () => false };
  handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? retry : null } });
  assert.equal(pending.length, 4);
  pending[3].resolve({ bookings: [], blockedDates: [] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.ownerCalendar.error, '');
  assert.equal(state.ownerCalendar.loading, false);
});

test('owner reports use filtered server totals, retain currencies and open bookings beyond bootstrap', async () => {
  const { context, state, handlers } = await calendarApp();
  state.page = 'owner-payments';
  state.data = { bookings: [], venues: [], markets: [], payoutBalances: [], ownerPayouts: [] };
  const pending = [];
  context.fakeApi = (url) => new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
  vm.runInContext('api = fakeApi', context);
  const first = vm.runInContext('loadOwnerReport()', context);
  state.ownerReportFilters = { venueId: 'v1', start: '2040-06-01', end: '2040-06-30' };
  const latest = vm.runInContext('loadOwnerReport()', context);
  assert.match(pending[1].url, /venue_id=v1/);
  assert.match(pending[1].url, /start=2040-06-01/);
  pending[1].resolve({
    counts: { total: 301, pending: 4, confirmed_paid: 2 },
    currencies: [{ currency: 'OMR', gross: 100, commission: 10, estimated_net: 90 }, { currency: 'USD', gross: 200, commission: 20, estimated_net: 180 }],
    bookings: [{ id: 'outside-bootstrap', venue: 'Hall', date: '2040-06-01', created_at: '2040-01-01', status: 'pending', owner_id: 'owner', total: 100, currency: 'OMR' }],
    page: 1, pageSize: 50,
  });
  await latest;
  pending[0].resolve({ counts: { total: 1 }, bookings: [], currencies: [], page: 1, pageSize: 50 });
  await first;
  assert.equal(state.ownerReport.counts.total, 301);
  assert.equal(vm.runInContext("findBooking('outside-bootstrap').id", context), 'outside-bootstrap');
  const html = vm.runInContext('renderOwnerPayments()', context);
  assert.match(html, /100 <small>OMR<\/small><br>200 <small>USD<\/small>/);
  assert.match(html, /301/);
  assert.match(html, /data-page-number="2"/);
  const target = { dataset: { action: 'owner-report-page', pageNumber: '2' }, hasAttribute: () => false };
  handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? target : null } });
  assert.match(pending[2].url, /page=2/);
  pending[2].reject(new Error('Report unavailable'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(vm.runInContext('renderOwnerPayments()', context), /Report unavailable/);
});

test('owner booking search ignores stale responses and preserves actions for older bookings', async () => {
  const { context, state, handlers } = await calendarApp();
  state.page = 'owner-bookings';
  state.data = { bookings: [], venues: [], markets: [] };
  const pending = [];
  context.fakeApi = (url) => new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
  vm.runInContext('api = fakeApi', context);
  const first = vm.runInContext('loadOwnerBookings()', context);
  handlers.input[1]({ target: { matches: () => true, value: 'old', selectionStart: 3 } });
  pending[0].resolve({ bookings: [{ id: 'stale' }], total: 1, actionCount: 0, page: 1, pageSize: 50 });
  await first;
  assert.equal(state.ownerBookings, null);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.match(pending[1].url, /search=old/);
  pending[1].resolve({
    bookings: [{ id: 'old-booking', venue: 'Hall', customer: 'Guest', date: '2040-06-01', created_at: '2040-01-01', status: 'pending', owner_id: 'owner', total: 100, currency: 'OMR' }],
    total: 1, actionCount: 7, page: 1, pageSize: 50,
  });
  await new Promise((resolve) => setImmediate(resolve));
  const html = vm.runInContext('renderOwnerBookings()', context);
  assert.match(html, /old-booking/);
  assert.match(html, /تحتاج قراري \(7\)/);
  assert.match(html, /data-action="approve"/);
  context.showBooking = (booking) => { context.openedBooking = booking; };
  vm.runInContext('displayBooking = showBooking', context);
  const details = { dataset: { action: 'booking-details', id: 'old-booking' }, hasAttribute: () => false };
  handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? details : null } });
  assert.equal(context.openedBooking.id, 'old-booking');
  const filter = { dataset: { filter: 'action_required' }, hasAttribute: () => false };
  handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? filter : null } });
  assert.match(pending[2].url, /status=action_required/);
  pending[2].reject(new Error('Bookings unavailable'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(vm.runInContext('renderOwnerBookings()', context), /Bookings unavailable/);
});

test('logged-out actions remain usable after leaving an owner page', async () => {
  const { context, state, handlers } = await calendarApp();
  state.user = null;
  context.recordAction = () => { context.handled = true; };
  vm.runInContext('handleVenueAction = recordAction; run = (action) => action()', context);
  const target = { dataset: { action: 'demo-login', role: 'owner' }, hasAttribute: () => false };
  for (const page of ['owner-home', 'owner-bookings', 'owner-calendar', 'owner-payments']) {
    state.page = page;
    context.handled = false;
    handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? target : null } });
    assert.equal(context.handled, true);
  }
});

test('calendar range controls list conflicts and open only manually blocked dates', async () => {
  const { context, state, handlers } = await calendarApp();
  state.data = { venues: [{ id: 'venue-1', name: 'Hall', owner_id: 'owner', blocked_dates: [] }], bookings: [] };
  context.captureDialog = (dialog) => { context.dialog = dialog; };
  context.close = () => { context.closed = true; };
  context.update = async () => { context.refreshed = true; };
  context.conflictBox = { hidden: true, textContent: '', innerHTML: '' };
  context.document.getElementById = (id) => id === 'venue-range-conflicts' ? context.conflictBox : { addEventListener() {} };
  context.location = { protocol: 'http:' };
  state.csrf = 'test';
  vm.runInContext('openDialog = captureDialog; closeDialog = close; refresh = update; run = (action) => action()', context);
  const click = (action, id) => {
    const target = { dataset: { action, id }, hasAttribute: () => false };
    handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? target : null } });
  };
  assert.match(vm.runInContext('renderOwnerCalendar()', context), /calendar-availability/);
  click('calendar-availability');
  assert.match(context.dialog.body, /manage-availability-range/);
  click('manage-availability-range', 'venue-1');
  assert.match(context.dialog.body, /name="start"/);
  const form = { get: (name) => ({ start: '2040-06-01', end: '2040-06-03', blocked: 'true' })[name] };
  context.fetch = async () => ({
    ok: false, status: 409,
    json: async () => ({ code: 'date_range_has_bookings', error: 'Conflict', conflictDates: ['2040-06-02', '<unsafe>'] }),
  });

  await context.dialog.onSubmit(form);
  assert.equal(context.conflictBox.hidden, false);
  assert.match(context.conflictBox.innerHTML, /2040-06-02/);
  assert.match(context.conflictBox.innerHTML, /&lt;unsafe&gt;/);
  assert.equal(context.refreshed, undefined);
  let sent;
  context.fetch = async (_url, options) => {
    sent = JSON.parse(options.body);
    return { ok: true, json: async () => ({ changed: 3 }) };
  };
  await context.dialog.onSubmit({ get: (name) => ({ start: '2040-06-01', end: '2040-06-03', blocked: 'false' })[name] });
  assert.equal(sent.blocked, false);
  assert.equal(context.closed, true);
  assert.equal(context.refreshed, true);
});

test('provider range control applies to all services and displays conflicts', async () => {
  const { context, state, handlers } = await calendarApp();
  state.user = { id: 'provider', role: 'provider' };
  state.data = { venues: [], providerCategories: [], providerServices: [], providerUnavailableDates: [] };
  context.captureDialog = (dialog) => { context.dialog = dialog; };
  context.close = () => { context.closed = true; };
  context.update = async () => { context.refreshed = true; };
  context.conflictBox = { hidden: true, textContent: '', innerHTML: '' };
  context.document.getElementById = (id) => id === 'venue-range-conflicts' ? context.conflictBox : { addEventListener() {} };
  context.location = { protocol: 'http:' };
  state.csrf = 'test';
  vm.runInContext('openDialog = captureDialog; closeDialog = close; refresh = update; run = (action) => action()', context);
  assert.match(vm.runInContext('renderProviderHome()', context), /data-action="provider-date-range"/);
  const target = { dataset: { action: 'provider-date-range' }, hasAttribute: () => false };
  handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? target : null } });
  assert.match(context.dialog.body, /جميع خدماتك/);
  let url;
  context.fetch = async (targetUrl) => {
    url = targetUrl;
    return { ok: false, status: 409, json: async () => ({ code: 'date_range_has_bookings', error: 'Conflict', conflictDates: ['2040-06-02', '2040-06-03'] }) };
  };
  const form = (blocked) => ({ get: (name) => ({ start: '2040-06-01', end: '2040-06-03', blocked })[name] });
  await context.dialog.onSubmit(form('true'));
  assert.equal(url, '/api/provider/unavailable-date-range');
  assert.equal(context.conflictBox.hidden, false);
  assert.match(context.conflictBox.innerHTML, /2040-06-02/);
  assert.match(context.conflictBox.innerHTML, /2040-06-03/);
  let sent;
  context.fetch = async (_url, options) => {
    sent = JSON.parse(options.body);
    return { ok: true, json: async () => ({ changed: 3 }) };
  };
  await context.dialog.onSubmit(form('false'));
  assert.equal(sent.blocked, false);
  assert.equal(context.closed, true);
  assert.equal(context.refreshed, true);
});

test('customer event page loads linked services, ignores stale responses and preserves booking context', async () => {
  const { context, state } = await calendarApp();
  state.user = { id: 'customer', role: 'customer' };
  state.data = { bookings: [], venues: [], markets: [], providerServices: [], serviceBookings: [] };
  const pending = [];
  context.fakeApi = (url) => new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
  vm.runInContext('api = fakeApi', context);
  const first = vm.runInContext("loadCustomerEvent('old')", context);
  const latest = vm.runInContext("loadCustomerEvent('new')", context);
  const booking = { id: 'new', customer_id: 'customer', venue: 'Hall <name>', date: '2040-06-02', start: '17:00', end: '20:00', status: 'pending', total: 100, currency: 'OMR' };
  context.testBooking = booking;
  assert.match(vm.runInContext('bookingRows([testBooking], false)', context), /data-action="customer-event" data-id="new"/);
  pending[1].resolve({ booking, services: [{ id: 'service-1', service_name: 'Photos', provider_name: 'Studio', date: booking.date, start: '17:00', end: '18:00', status: 'cancelled', price: 60 }] });
  await latest;
  pending[0].resolve({ booking: { ...booking, id: 'old', venue: 'Stale hall' }, services: [] });
  await first;
  assert.equal(state.customerEvent.booking.id, 'new');
  let html = vm.runInContext('renderCustomerEvent()', context);
  assert.match(html, /Hall &lt;name&gt;/);
  assert.match(html, /Photos/);
  assert.match(html, /ملغي/);
  assert.match(html, /إلغاء حجز القاعة لا يلغي الخدمات المرتبطة تلقائيًا/);
  assert.match(html, /data-action="venue-services" data-id="new"/);
  vm.runInContext("showVenueServices('new')", context);
  assert.equal(state.serviceVenueBookingId, 'new');
  assert.match(vm.runInContext('renderServices()', context), /Hall &lt;name&gt;/);
  state.customerEvent.booking.status = 'cancelled';
  html = vm.runInContext('renderCustomerEvent()', context);
  assert.doesNotMatch(html, /data-action="venue-services"/);
  const failure = vm.runInContext("loadCustomerEvent('bad')", context);
  pending[2].reject(new Error('Event unavailable'));
  await failure;
  html = vm.runInContext('renderCustomerEvent()', context);
  assert.match(html, /Event unavailable/);
  assert.match(html, /customer-event-retry/);
});

test('service directory groups providers by service like venues, and a provider page shows every option, the work and the reviews', async () => {
  const { context, state } = await calendarApp();
  state.user = { id: 'customer', role: 'customer' };
  state.data = {
    bookings: [], markets: [], providerServices: [
      { id: 'photo', provider_id: 'p1', category: 'photography', name: 'Photo <offer>', provider_name: 'Studio', price: 60, start: '18:00', end: '19:00', description: 'Photo package', rating: 4.5, cancellation_policy: 'deadline', cancellation_days: 3 },
      { id: 'album', provider_id: 'p1', category: 'photography', name: 'Album', provider_name: 'Studio', price: 90, start: '18:00', end: '22:00', description: '', rating: 4.5, cancellation_policy: 'non_refundable', cancellation_days: 1 },
    ],
    serviceProviders: [{ id: 'p1', name: 'Studio', bio: 'Ten years of <weddings>', governorates: ['محافظة مسقط'], rating: 4.5, reviews: 1, bookings_count: 7 }],
    serviceReviews: [{ id: 'r1', provider_id: 'p1', service_name: 'Album', rating: 5, message: 'Lovely <photos>', customer: 'Sara', created_at: '2030-01-02T00:00:00Z' }],
    providerPortfolio: [
      { provider_id: 'p1', service_id: 'photo', path: '/photo.jpg', name: 'Portfolio' },
      { provider_id: 'p1', service_id: 'other', path: '/other.jpg', name: 'Other' },
      { provider_id: 'p2', service_id: null, path: '/different.jpg', name: 'Different' },
    ],
  };
  const html = vm.runInContext('renderServices()', context);
  for (const id of ['service-query', 'service-category', 'service-governorate', 'service-min-price', 'service-max-price', 'service-price-sort', 'service-date-from', 'service-date-to']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.equal((html.match(/class="venue-card service-provider-card"/g) || []).length, 1, 'one card per provider, not per option');
  assert.match(html, /Studio/);
  assert.match(html, /محافظة مسقط/);
  assert.match(html, /\/photo\.jpg/, 'the cover is from the approved work');
  assert.doesNotMatch(html, /\/different\.jpg/);
  assert.match(html, /data-action="service-provider" data-id="p1" data-category="photography"/);

  context.captureDialog = (dialog) => { context.dialog = dialog; };
  vm.runInContext('openDialog = captureDialog', context);
  vm.runInContext("openServiceProvider('p1', 'photography')", context);
  const page = context.dialog.body;
  assert.match(page, /Ten years of &lt;weddings&gt;/);
  assert.match(page, /Photo &lt;offer&gt;/);
  assert.match(page, /18:00–19:00/);
  assert.match(page, /Photo package/);
  assert.match(page, /data-action="book-service" data-id="photo"/);
  assert.match(page, /data-action="book-service" data-id="album"/);
  assert.match(page, /قبل الموعد بـ3 أيام/);
  assert.match(page, /Lovely &lt;photos&gt;/);
  assert.match(page, /Sara/);
  assert.match(page, /\/other\.jpg/, 'the provider page shows all of their approved work');
  assert.doesNotMatch(page, /\/different\.jpg/);
});

test('customers can start from an active venue booking and choose a linked or independent service', async () => {
  const { context, state } = await calendarApp();
  state.user = { id: 'customer', role: 'customer' };
  state.data = {
    venues: [], servicePricingVersion: 1, providerPortfolio: [],
    serviceBookings: [],
    providerServices: [{ id: 'service-1', provider_name: 'Photographer', name: 'Photos', price: 100, start: '17:00', end: '20:00', description: '', vehicle_type: '', decoration_package: '', cancellation_policy: 'deadline', cancellation_days: 2 }],
    bookings: [
      { id: 'venue-1', customer_id: 'customer', venue: 'Hall One', date: '2040-06-02', status: 'pending' },
      { id: 'venue-2', customer_id: 'customer', venue: 'Hall Two', date: '2040-07-03', status: 'confirmed' },
      { id: 'cancelled', customer_id: 'customer', venue: 'Old Hall', date: '2040-08-04', status: 'cancelled' },
      { id: 'other', customer_id: 'other', venue: 'Other Hall', date: '2040-09-05', status: 'pending' },
    ],
  };
  context.captureDialog = (dialog) => { context.dialog = dialog; };
  context.close = () => { context.closed = true; };
  context.update = async () => {};
  context.dateInput = { value: '2040-06-02', readOnly: true, addEventListener(type, handler) { this[type] = handler; } };
  context.venueInput = { value: 'venue-1', addEventListener(type, handler) { this[type] = handler; } };
  context.status = { textContent: '' };
  context.document.querySelector = (selector) => selector.includes('venue_booking_id') ? context.venueInput : context.dateInput;
  context.document.getElementById = () => context.status;
  const requests = [];
  context.fakeApi = async (url, options) => {
    requests.push({ url, options });
    return url.includes('/availability?') ? { available: true } : { id: 'service-booking' };
  };
  vm.runInContext('openDialog = captureDialog; closeDialog = close; refresh = update; api = fakeApi', context);
  assert.match(vm.runInContext('rowActions(state.data.bookings[0])', context), /data-action="venue-services"/);
  assert.doesNotMatch(vm.runInContext('rowActions(state.data.bookings[2])', context), /data-action="venue-services"/);
  await vm.runInContext("handleVenueAction({ dataset: { action: 'venue-services', id: 'venue-1' } })", context);
  assert.equal(state.page, 'services');
  assert.match(vm.runInContext('renderServices()', context), /Hall One/);
  await vm.runInContext("handleVenueAction({ dataset: { action: 'book-service', id: 'service-1' } })", context);
  assert.match(context.dialog.body, /value="venue-1" selected/);
  assert.match(context.dialog.body, /value="2040-06-02" readonly/);
  assert.doesNotMatch(context.dialog.body, /value="cancelled"|value="other"/);
  context.venueInput.value = 'venue-2';
  context.venueInput.change();
  assert.equal(context.dateInput.value, '2040-07-03');
  assert.equal(context.dateInput.readOnly, true);
  await context.dialog.onSubmit({ get: (name) => name === 'date' ? context.dateInput.value : context.venueInput.value });
  let submitted = requests.findLast((request) => request.url === '/api/service-bookings').options.body;
  assert.equal(submitted.venue_booking_id, 'venue-2');
  assert.equal(submitted.date, '2040-07-03');
  assert.equal(state.serviceVenueBookingId, 'venue-2');
  context.venueInput.value = '';
  context.venueInput.change();
  assert.equal(context.dateInput.readOnly, false);
  context.dateInput.value = '2040-07-04';
  await context.dialog.onSubmit({ get: (name) => name === 'date' ? context.dateInput.value : context.venueInput.value });
  submitted = requests.findLast((request) => request.url === '/api/service-bookings').options.body;
  assert.equal(submitted.venue_booking_id, '');
  assert.equal(submitted.date, '2040-07-04');
  assert.equal(state.serviceVenueBookingId, '');
  state.data.serviceBookings = [{ id: 'linked', service_name: 'Photos', provider_name: 'Photographer', customer_name: 'Customer', date: '2040-06-02', start: '17:00', end: '20:00', price: 100, status: 'pending', venue_booking_id: 'venue-1', linked_venue_name: 'Hall One', linked_venue_status: 'cancelled' }, { id: 'independent', service_name: 'Photos', provider_name: 'Photographer', date: '2040-07-04', start: '17:00', end: '20:00', price: 100, status: 'pending', venue_booking_id: null }];
  for (const role of ['customer', 'provider']) {
    state.user.role = role;
    const html = vm.runInContext('renderServiceBookings()', context);
    assert.match(html, /مرتبط بحجز قاعة<\/span>: Hall One · <bdi>venue-1<\/bdi>/);
    assert.match(html, /ملغي/);
    assert.match(html, /حجز خدمة مستقل/);
    assert.match(html, /service-booking-details/);
    assert.match(html, role === 'provider' ? /data-action="service-approve"/ : /data-action="service-cancel"/);
  }
});

test('a newly submitted venue request offers the linked service directory', async () => {
  const { context, state, handlers } = await calendarApp();
  state.user = { id: 'customer', role: 'customer' };
  state.data = { venues: [], bookings: [], serviceBookings: [], markets: [{ code: 'OM', symbol: 'OMR', tax: 0 }] };
  context.venue = { id: 'hall', name: 'Hall', city: 'Muscat', market_code: 'OM', capacity: 100, price: 100, deposit: 0, cancellation_policy: 'deadline', cancellation_days: 2 };
  context.captureDialog = (dialog) => { context.dialog = dialog; };
  context.close = () => {};
  context.update = async () => {};
  context.fakeApi = async (url) => url.includes('/availability?date=')
    ? { available: true }
    : { booking: { id: 'new-booking', customer_id: 'customer', date: '2040-06-02', status: 'pending', total: 100, currency: 'OMR' } };
  context.document.getElementById = () => ({ insertAdjacentHTML() {} });
  vm.runInContext('openDialog = captureDialog; closeDialog = close; refresh = update; api = fakeApi; initializeBookingCalendar = () => {}', context);
  vm.runInContext('createBooking(venue)', context);
  await context.dialog.onSubmit(new Map([['date', '2040-06-02'], ['guests', '10']]));
  assert.equal(context.dialog.title, 'أُرسل طلب حجز القاعة');
  assert.ok(context.dialog.buttons.some((button) => button.action === 'venue-services:new-booking'));
  const target = { dataset: { dialogAction: 'venue-services:new-booking' }, hasAttribute: () => false };
  handlers.click[0]({ target: { closest: (selector) => selector.startsWith('button,') ? target : null } });
  assert.equal(state.serviceVenueBookingId, 'new-booking');
  assert.equal(state.page, 'services');
});
