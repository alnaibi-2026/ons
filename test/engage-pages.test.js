import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { priceForDate } from '../pricing-rules.js';

async function webApp() {
  const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  const source = await read('app.js');
  const store = new Map();
  const context = vm.createContext({
    URLSearchParams, queueMicrotask: () => {}, setInterval: () => 0, requestAnimationFrame: () => {},
    location: { search: '?ref=abcd1234' },
    sessionStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: (key) => store.delete(key) },
    localStorage: { getItem: () => JSON.stringify(['v1', 'gone']), setItem() {} },
    window: { onsI18n: { getLocale: () => 'ar-OM' }, setTimeout, clearTimeout },
    document: { addEventListener() {}, getElementById: () => ({ addEventListener() {} }) },
  });
  for (const name of ['app-venues.js', 'app-content.js', 'app-account.js', 'app-map-picker.js', 'app-legal.js']) vm.runInContext(await read(name), context);
  vm.runInContext(source.slice(0, source.lastIndexOf('updateClientPages();')), context);
  vm.runInContext(await read('app-events.js'), context);
  vm.runInContext(await read('app-engage.js'), context);
  return context;
}

const venue = `{ id: 'v1', owner_id: 'o1', name: 'قاعة الندى', city: 'مسقط', status: 'active', market_code: 'OM', price: 400, capacity: 300,
  rating: 4.8, reviews: 12, features: [], packages: [{ name: 'أساسية', price: 400 }], badges: ['verified', 'quick', 'top'], response_label: 'يرد عادة خلال ساعتين',
  pricing_rules: { weekdays: [0, 0, 0, 0, 25, 0, 0], seasons: [{ name: 'العيد', from: '2099-03-01', to: '2099-03-05', percent: 40 }] } }`;

test('the browser prices a date exactly as the server does', async () => {
  const context = await webApp();
  const rules = { weekdays: [0, -10, 0, 0, 25, 15, 0], seasons: [{ name: 'العيد', from: '2099-03-01', to: '2099-03-05', percent: 40 }] };
  context.rules = rules;
  for (const date of ['2099-03-02', '2099-03-06', '2099-03-09', '2099-03-10', '2099-03-11', '', 'bad']) {
    for (const base of [400, 333, 1]) {
      assert.deepEqual(JSON.parse(vm.runInContext(`JSON.stringify(clientPriceForDate(${base}, rules, '${date}'))`, context)), priceForDate(base, rules, date), `${base} on ${date}`);
    }
  }
});

test('the estimate shows the day rule and the discount, with tax on the discounted rental', async () => {
  const context = await webApp();
  const html = vm.runInContext(`bookingEstimate({ deposit: 0 }, { tax: 5, currency_code: 'OMR' }, 500, { basePrice: 400, percent: 25, label: 'الخميس', discount: 50, code: 'EID25' })`, context);
  assert.match(html, /سعر الباقة/);
  assert.match(html, /الخميس \(\+25%\)|الخميس \(\+٢٥%\)/);
  assert.match(html, /EID25/);
  // 500 − 50 = 450, tax 22.5, total 472.5
  assert.match(html, /472[.,٫]5|٤٧٢[٫.]٥/);
});

test('venue cards carry trust badges, and the discover page lists recently viewed venues', async () => {
  const context = await webApp();
  vm.runInContext(`state.user = { id: 'c1', role: 'customer', name: 'C' };
    state.data = { venues: [${venue}], markets: [{ code: 'OM', currency_code: 'OMR', tax: 5 }], favorites: [], bookings: [], ads: [], familyShare: { link: '', votes: {} } };`, context);
  const badges = vm.runInContext('venueBadgesMarkup(state.data.venues[0], { withResponse: true })', context);
  assert.match(badges, /قاعة موثقة/);
  assert.match(badges, /سريعة الرد/);
  assert.match(badges, /الأعلى تقييمًا/);
  assert.match(badges, /يرد عادة خلال ساعتين/);
  const recent = vm.runInContext('recentlyViewedMarkup()', context);
  assert.match(recent, /شاهدتها مؤخرًا/);
  assert.equal((recent.match(/class="recent-venue"/g) || []).length, 1);
  assert.equal(vm.runInContext('venueChatButtons(state.data.venues[0]).length', context), 2);
  assert.equal(vm.runInContext("venueChatButtons({ ...state.data.venues[0], owner_id: null }).length", context), 0);
});

test('the messages page shows the list, the thread and an open quote the customer can book', async () => {
  const context = await webApp();
  vm.runInContext(`state.user = { id: 'c1', role: 'customer', name: 'C' };
    state.data = { venues: [${venue}], markets: [], chat: { unread: 1 } };
    state.chat.list = [{ id: 'CV-1', title: 'قاعة الندى', subtitle: '', unread: true, last: { mine: false, body: 'أهلًا' } }];
    state.chat.thread = { id: 'CV-1', kind: 'venue', venue_id: 'v1', title: 'قاعة الندى', side: 'customer', booked: false, suspended: false, messages: [
      { seq: 1, kind: 'request', from: 'customer', body: 'حفل', request: { date: '2099-05-01', guests: 200, budget: 500 }, created_at: '2099-01-01T10:00:00Z' },
      { seq: 2, kind: 'quote', from: 'partner', body: '', created_at: '2099-01-01T11:00:00Z', quote: { id: 'QT-1', venue_id: 'v1', date: '2099-05-01', guests: 200, package: 'أساسية', price: 350, note: '', status: 'open', expired: false, expires_at: '2099-01-04T11:00:00Z' } },
      { seq: 3, kind: 'system', from: 'system', body: 'تنبيه', created_at: '2099-01-01T12:00:00Z' }] };`, context);
  const html = vm.runInContext('renderMessagesPage()', context);
  assert.match(html, /chat-list-item active unread/);
  assert.match(html, /طلب عرض سعر/);
  assert.match(html, /data-ev="quote-book" data-id="QT-1"/);
  assert.match(html, /data-ev-form="chat-send"/);
  assert.match(html, /تُحجب أرقام الهواتف/);
  assert.match(html, /هـ|١٤|14/, 'the Hijri date shows next to the Gregorian one');

  vm.runInContext("state.chat.thread.side = 'partner'; state.user.role = 'owner';", context);
  const owner = vm.runInContext('renderMessagesPage()', context);
  assert.match(owner, /data-ev="quote-send"/);
  assert.match(owner, /data-ev="quote-withdraw"/);
  assert.doesNotMatch(owner, /data-ev="quote-book"/);

  vm.runInContext('state.chat.thread.suspended = true;', context);
  assert.doesNotMatch(vm.runInContext('renderMessagesPage()', context), /data-ev-form="chat-send"/);
  assert.ok(vm.runInContext("roles.customer.links.some(([id]) => id === 'messages') && roles.owner.links.some(([id]) => id === 'owner-promos')", context));
});

test('the event page shows the budget, and a referral link is kept for sign-up', async () => {
  const context = await webApp();
  vm.runInContext(`state.user = { id: 'c1', role: 'customer', name: 'C' };
    state.data = { bookings: [], venues: [], markets: [] };
    state.page = 'customer-event';
    state.customerEvent = { id: 'RW-1', userId: 'c1', loading: false, error: '', services: [], plan: [], tasks: [], themes: {}, invitation: null,
      booking: { id: 'RW-1', venue: 'قاعة', date: '2099-05-01', status: 'confirmed', total: 420, currency: 'OMR' },
      budget: { total: 400, planned: 470, paid: 420, remaining: -70, items: [
        { id: 'venue', title: 'حجز القاعة RW-1', planned: 420, paid: 420, automatic: true },
        { id: 'EB-1', title: 'فستان', planned: 50, paid: 0, automatic: false }] } };`, context);
  const html = vm.runInContext('renderCustomerEvent()', context);
  assert.match(html, /ميزانية المناسبة/);
  assert.match(html, /تجاوزت بـ/);
  assert.equal((html.match(/data-ev="budget-delete"/g) || []).length, 1);
  assert.equal(vm.runInContext('referralCodeFromLink()', context), 'ABCD1234');
});
