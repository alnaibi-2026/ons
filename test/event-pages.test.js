import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function webApp() {
  const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  const source = await read('app.js');
  const context = vm.createContext({
    URLSearchParams, queueMicrotask: () => {},
    window: { onsI18n: { getLocale: () => 'ar-OM' }, setTimeout, clearTimeout },
    document: { addEventListener() {}, getElementById: () => ({ addEventListener() {} }) },
  });
  for (const name of ['app-venues.js', 'app-content.js', 'app-account.js', 'app-map-picker.js', 'app-legal.js']) vm.runInContext(await read(name), context);
  vm.runInContext(source.slice(0, source.lastIndexOf('updateClientPages();')), context);
  vm.runInContext(await read('app-events.js'), context);
  return context;
}

test('the event page shows the countdown, package, checklist and invitation', async () => {
  const context = await webApp();
  vm.runInContext(`
    state.user = { id: 'c1', role: 'customer', name: 'Customer' };
    state.data = { bookings: [], venues: [], markets: [] };
    state.page = 'customer-event';
    state.customerEvent = { id: 'RW-1', userId: 'c1', loading: false, error: '', services: [],
      booking: { id: 'RW-1', venue: 'قاعة الندى', date: '2099-05-01', start: '18:00', end: '23:00', status: 'confirmed', total: 100, currency: 'OMR' },
      plan: [{ id: 'p1', service_name: 'تصوير <b>', provider_name: 'سالم', price: 50, status: 'failed', reason: 'حُجز مقدم الخدمة' }],
      tasks: [{ id: 't1', title: 'حجز القاعة', due_date: '', done: true }, { id: 't2', title: 'الدعوات', due_date: '2000-01-01', done: false }],
      themes: { classic: 'كلاسيكي' },
      invitation: { id: 'i1', title: 'حفل', hosts: 'عائلة', theme: 'classic', door_link: 'https://x/door/access/i1/k',
        totals: { guests: 1, seats: 2, yes: 1, no: 0, pending: 0, attending: 2, checked_in: 0 },
        guests: [{ id: 'g1', name: 'مريم', phone: '+96890000000', seats: 2, response: 'yes', attending: 2, checked_in_at: null, link: 'https://x/invite/abc' }] } };
  `, context);
  const html = vm.runInContext('renderCustomerEvent()', context);
  assert.match(html, /باقي على مناسبتك/);
  assert.match(html, /تصوير &lt;b&gt;/);
  assert.match(html, /تعذر إرسالها/);
  assert.match(html, /1 من 2 مكتملة|١ من ٢ مكتملة/);
  assert.match(html, /class="event-task overdue"/);
  assert.match(html, /https:\/\/wa\.me\/96890000000\?text=/);
  assert.match(html, /data-ev="door-copy"/);

  vm.runInContext("state.customerEvent.booking.status = 'pending'; state.customerEvent.invitation = null;", context);
  assert.match(vm.runInContext('renderCustomerEvent()', context), /بعد تأكيد حجز القاعة يمكنك إنشاء دعوة/);
});

test('waiting entries appear in My Bookings and taken days offer the waiting list', async () => {
  const context = await webApp();
  vm.runInContext(`
    state.user = { id: 'c1', role: 'customer', name: 'Customer' };
    state.data = { bookings: [], venues: [], markets: [], waitlist: [
      { id: 'w1', venue_id: 'v1', venue: 'قاعة الندى', date: '2099-05-01', status: 'notified' },
      { id: 'w2', venue_id: 'v1', venue: 'قاعة الندى', date: '2099-05-02', status: 'waiting' }] };
  `, context);
  const page = vm.runInContext('renderCustomerBookings()', context);
  assert.match(page, /قائمة الانتظار/);
  assert.match(page, /توفر الآن!/);
  assert.equal((page.match(/data-ev="waitlist-leave"/g) || []).length, 2);
  const calendar = vm.runInContext("venueDetailCalendarContent({ id: 'v1', owner_id: 'o1' }, '2099-05', ['2099-05-03'], 'loaded')", context);
  assert.match(calendar, /data-ev="waitlist-join" data-venue-id="v1" data-date="2099-05-03"/);
  vm.runInContext("state.user = { id: 'o1', role: 'owner' }", context);
  assert.doesNotMatch(vm.runInContext("venueDetailCalendarContent({ id: 'v1', owner_id: 'o1' }, '2099-05', ['2099-05-03'], 'loaded')", context), /waitlist-join/);
});

test('owner insights show occupancy, weekdays and suggestions', async () => {
  const context = await webApp();
  vm.runInContext(`
    state.user = { id: 'o1', role: 'owner' };
    state.page = 'owner-insights';
    state.ownerInsights = { userId: 'o1', venueId: '', loading: false, error: '', data: {
      venues: [{ id: 'v1', name: 'قاعة' }],
      insights: [{ venue_id: 'v1', venue: 'قاعة', lead_days: 40, waitlist: [{ date: '2099-05-01', waiting: 3 }],
        funnel: { requests: 10, acceptance: 80 },
        upcoming: [{ month: '2099-05', label: 'مايو 2099', occupancy: 75 }],
        weekdays: [{ day: 4, label: 'الخميس', bookings: 6 }],
        past: [{ month: '2099-04', label: 'أبريل 2099', bookings: 2 }],
        suggestions: [{ kind: 'raise', text: 'الطلب مرتفع في مايو' }] }] } };
  `, context);
  const html = vm.runInContext("allPages['owner-insights']()", context);
  assert.match(html, /الطلب مرتفع في مايو/);
  assert.match(html, /title="مايو 2099: (75|٧٥)%"/);
  assert.match(html, /height:100%/);
  assert.ok(vm.runInContext("roles.owner.links.some(([page]) => page === 'owner-insights')", context));
});
