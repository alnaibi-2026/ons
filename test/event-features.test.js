import test from 'node:test';
import assert from 'node:assert/strict';
import { approveWaitingServices } from './approve-services.js';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRiwaqApp } from '../server.js';

const PASSWORD = 'TsBirxOlrE2c#7q';

async function setup(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-events-'));
  const time = { now: new Date('2030-01-01T06:00:00Z') };
  const app = await createRiwaqApp({
    dbPath: path.join(directory, 'test.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: PASSWORD, log: () => {}, clock: () => new Date(time.now), emailSender: async () => {},
  });
  await new Promise((resolve) => { app.server.listen(0, '127.0.0.1', resolve); });
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => { app.server.close(resolve); });
    app.db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const client = () => {
    const cookies = new Map();
    let csrf = '';
    let admin = false;
    const request = async (route, body, method = body === undefined ? 'GET' : 'POST', headers = {}) => {
      if (route === '/api/admin/login') admin = true;
      const response = await fetch(`${baseUrl}${route}`, {
        method,
        headers: {
          origin: baseUrl, 'content-type': Buffer.isBuffer(body) ? 'video/mp4' : 'application/json', 'x-csrf-token': csrf,
          cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '),
          ...(admin ? { 'x-ons-panel': 'admin' } : {}), ...headers,
        },
        body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';');
        cookies.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
      }
      if (/^\/api\/provider\/services(\/|$)/.test(route) && response.ok) approveWaitingServices(app);
      const data = /json/.test(response.headers.get('content-type') || '') ? await response.json() : Buffer.from(await response.arrayBuffer());
      if (data.csrf) csrf = data.csrf;
      return { status: response.status, body: data, headers: response.headers };
    };
    request.cookies = cookies;
    return request;
  };
  const register = async (email, role) => {
    const request = client();
    const result = await request('/api/auth/register', { name: 'حساب اختبار', email, password: PASSWORD, role });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    return { request, id: result.body.user.id };
  };
  const admin = client();
  assert.equal((await admin('/api/admin/login', { email: 'admin@example.test', password: PASSWORD })).status, 200);
  const owner = await register('owner@example.test', 'owner');
  const customer = await register('customer@example.test', 'customer');
  const venue = app.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 1").get();
  app.db.prepare(`UPDATE venues SET owner_id=?,deposit=0,instant_booking=0,packages=?,bank_name='بنك',bank_account_name='مالك',
    bank_iban='OM810180000001299123456' WHERE id=?`)
    .run(owner.id, JSON.stringify([{ name: 'أساسية', price: 100, includes: ['القاعة'] }]), venue.id);
  const book = (who, date = '2030-02-10', extra = {}) => who('/api/bookings', { venue_id: venue.id, date, guests: 10, package: 'أساسية', ...extra });
  const provider = async (email = 'provider@example.test', category = 'hospitality') => {
    const account = await register(email, 'provider');
    await account.request('/api/provider/categories', { categories: [category] }, 'PUT');
    await admin(`/api/admin/provider-commissions/${account.id}`, { rate: 10 }, 'PUT');
    const { service } = (await account.request('/api/provider/services', {
      category, name: `خدمة ${email}`, description: '', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2, active: true,
    })).body;
    return { ...account, service };
  };
  const confirm = async (id) => {
    assert.equal((await owner.request(`/api/bookings/${id}/approve`, {})).status, 200);
    assert.equal((await customer.request(`/api/bookings/${id}/pay`, { payment_method: 'bank_card' })).status, 200);
  };
  return { app, time, baseUrl, client, register, admin, owner, customer, venue, book, provider, confirm };
}

test('customers wait for a taken date and are told when it frees up', async (t) => {
  const f = await setup(t);
  const other = await f.register('other@example.test', 'customer');
  const taken = await f.book(other.request);
  assert.equal(taken.status, 201, JSON.stringify(taken.body));
  const join = (date) => f.customer.request(`/api/venues/${f.venue.id}/waitlist`, { date });
  assert.equal((await join('2030-02-11')).status, 409, 'an open date is booked, not waited for');
  const joined = await join('2030-02-10');
  assert.equal(joined.status, 201, JSON.stringify(joined.body));
  assert.equal((await join('2030-02-10')).body.waitlist.length, 1, 'joining twice keeps one entry');
  assert.equal((await f.customer.request('/api/bootstrap')).body.waitlist[0].date, '2030-02-10');

  await f.app.runDueWork();
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND title='توفر التاريخ الذي تنتظره'").get(f.customer.id).n, 0);
  assert.equal((await f.owner.request(`/api/bookings/${taken.body.booking.id}/reject`, { reason: 'صيانة القاعة' })).status, 200);
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND title='توفر التاريخ الذي تنتظره'").get(f.customer.id).n, 1, 'told once');
  assert.equal(f.app.db.prepare('SELECT status FROM venue_waitlist').get().status, 'notified');

  assert.equal((await f.book(f.customer.request)).status, 201);
  await f.app.runDueWork();
  assert.equal(f.app.db.prepare('SELECT status FROM venue_waitlist').get().status, 'booked');
  assert.equal((await f.customer.request('/api/customer/waitlist')).body.waitlist.length, 0);

  const insights = await f.owner.request(`/api/owner/insights?venue_id=${f.venue.id}`);
  assert.equal(insights.status, 200, JSON.stringify(insights.body));
  assert.equal(insights.body.insights[0].upcoming.length, 6);
  assert.equal(insights.body.insights[0].upcoming[1].booked, 1, 'February has the booking');
  assert.ok(insights.body.insights[0].suggestions.length >= 1);
  assert.equal((await f.customer.request('/api/owner/insights')).status, 403);
});

test('services chosen with the venue wait for the owner, then go to their providers', async (t) => {
  const f = await setup(t);
  const hospitality = await f.provider();
  const photography = await f.provider('photo@example.test', 'photography');
  const created = await f.book(f.customer.request, '2030-02-10', { services: [hospitality.service.id, photography.service.id] });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.booking.id;
  const serviceRequests = () => f.app.db.prepare('SELECT * FROM service_bookings WHERE venue_booking_id=?').all(id);
  await f.app.runDueWork();
  assert.equal(serviceRequests().length, 0, 'providers are not asked before the venue is accepted');
  let event = (await f.customer.request(`/api/customer/events/${id}`)).body;
  assert.deepEqual(event.plan.map((item) => item.status), ['held', 'held']);
  assert.ok(event.tasks.length >= 5);
  assert.equal(event.tasks[0].done, true);

  assert.equal((await f.owner.request(`/api/bookings/${id}/approve`, {})).status, 200);
  await f.app.runDueWork();
  assert.equal(serviceRequests().length, 2);
  event = (await f.customer.request(`/api/customer/events/${id}`)).body;
  assert.deepEqual(event.plan.map((item) => item.status), ['sent', 'sent']);
  assert.equal(event.services.length, 2);

  // A provider taken meanwhile fails on its own, and the customer is told.
  const later = await f.book(f.customer.request, '2030-03-10', { services: [hospitality.service.id] });
  const rival = await f.register('rival@example.test', 'customer');
  assert.equal((await rival.request('/api/service-bookings', {
    service_id: hospitality.service.id, service_name: hospitality.service.name, description: '', vehicle_type: '', decoration_package: '', date: '2030-03-10',
    price: 50, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2,
  })).status, 201);
  assert.equal((await f.owner.request(`/api/bookings/${later.body.booking.id}/approve`, {})).status, 200);
  await f.app.runDueWork();
  event = (await f.customer.request(`/api/customer/events/${later.body.booking.id}`)).body;
  assert.equal(event.plan[0].status, 'failed');
  assert.ok(f.app.db.prepare("SELECT 1 FROM notifications WHERE user_id=? AND title='تعذر إرسال خدمة من باقة مناسبتك'").get(f.customer.id));

  // A refused venue drops its held services.
  const refused = await f.book(f.customer.request, '2030-04-10', { services: [photography.service.id] });
  assert.equal((await f.owner.request(`/api/bookings/${refused.body.booking.id}/reject`, { reason: 'غير متاح' })).status, 200);
  await f.app.runDueWork();
  assert.equal((await f.customer.request(`/api/customer/events/${refused.body.booking.id}`)).body.plan[0].status, 'dropped');

  assert.equal((await f.book(f.customer.request, '2030-05-10', { services: [hospitality.service.id, hospitality.service.id, 'missing'] })).status, 404);
  assert.equal((await f.book(f.customer.request, '2030-05-10', { services: 'x' })).status, 400);
});

test('the checklist belongs to the customer and keeps their changes', async (t) => {
  const f = await setup(t);
  const id = (await f.book(f.customer.request)).body.booking.id;
  const route = `/api/customer/events/${id}/tasks`;
  const added = await f.customer.request(route, { title: 'شراء الهدايا', due_date: '2030-02-01' });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  const task = added.body.tasks.find((item) => item.title === 'شراء الهدايا');
  assert.equal((await f.customer.request(`${route}/${task.id}`, { done: true }, 'PATCH')).body.tasks.find((item) => item.id === task.id).done, true);
  const removed = await f.customer.request(`${route}/${added.body.tasks[1].id}`, undefined, 'DELETE');
  assert.equal(removed.body.tasks.length, added.body.tasks.length - 1);
  assert.equal((await f.customer.request(`/api/customer/events/${id}`)).body.tasks.length, added.body.tasks.length - 1, 'defaults are not added back');
  const other = await f.register('other@example.test', 'customer');
  assert.equal((await other.request(route, { title: 'تجربة' })).status, 404);
});

test('invitations: guests answer from a link, show a code, and are checked in at the door', async (t) => {
  const f = await setup(t);
  const id = (await f.book(f.customer.request)).body.booking.id;
  const route = `/api/customer/events/${id}/invitation`;
  assert.equal((await f.customer.request(route, { title: 'حفل زفاف' }, 'PUT')).status, 409, 'only for a confirmed booking');
  await f.confirm(id);
  const created = await f.customer.request(route, { title: 'حفل زفاف <أحمد>', hosts: 'عائلة الأحمد', message: 'يسعدنا حضوركم', theme: 'gold' }, 'PUT');
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal((await f.customer.request(`${route}/guests`, { name: 'سالم', phone: '+968 9123 4567', seats: 3 })).status, 201);
  const event = (await f.customer.request(`${route}/guests`, { guests: [{ name: 'مريم' }, { name: 'خالد', seats: 2 }] })).body;
  assert.equal(event.invitation.totals.guests, 3);
  assert.equal(event.invitation.totals.seats, 6);
  assert.equal((await f.customer.request(`${route}/guests`, { name: 'x', seats: 30 })).status, 400);
  const guest = event.invitation.guests[0];
  assert.equal(guest.phone, '+96891234567');

  const page = await fetch(guest.link.replace(/^https?:\/\/[^/]+/, f.baseUrl));
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, /حفل زفاف &lt;أحمد&gt;/);
  assert.equal(page.headers.get('referrer-policy'), 'same-origin', 'browsers post the answer form with its real origin, not null');
  assert.match(html, /دعوة خاصة إلى سالم/);
  assert.doesNotMatch(html, /<img src="data:image\/png/, 'no code before the guest answers');
  const answer = await fetch(`${f.baseUrl}/invite/${guest.token}`, {
    method: 'POST', redirect: 'manual', headers: { origin: f.baseUrl, 'content-type': 'application/x-www-form-urlencoded' }, body: 'answer=yes&attending=9',
  });
  assert.equal(answer.status, 303);
  assert.equal((await fetch(`${f.baseUrl}/invite/${guest.token}`, {
    method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' }, body: 'answer=no',
  })).status, 403);
  assert.match(await (await fetch(`${f.baseUrl}/invite/${guest.token}`)).text(), /<img src="data:image\/png/);
  let current = (await f.customer.request(`/api/customer/events/${id}`)).body.invitation;
  assert.equal(current.totals.yes, 1);
  assert.equal(current.totals.attending, 3, 'capped at the guest\'s seats');

  // Without the reception link a scanned code shows nothing about the guest.
  const anonymous = await (await fetch(`${f.baseUrl}/door/${guest.token}`)).text();
  assert.doesNotMatch(anonymous, /سالم/);
  const access = await fetch(current.door_link.replace(/^https?:\/\/[^/]+/, f.baseUrl));
  assert.equal(access.status, 200);
  const cookie = access.headers.getSetCookie()[0].split(';')[0];
  assert.match(await (await fetch(`${f.baseUrl}/door/${guest.token}`, { headers: { cookie } })).text(), /سالم[\s\S]*دعوة صالحة/);
  const checkIn = await fetch(`${f.baseUrl}/door/${guest.token}`, { method: 'POST', redirect: 'manual', headers: { cookie, origin: f.baseUrl, 'content-type': 'application/x-www-form-urlencoded' }, body: '' });
  assert.equal(checkIn.status, 303);
  assert.match(await (await fetch(`${f.baseUrl}/door/${guest.token}?done=1`, { headers: { cookie } })).text(), /سُجّل دخوله الآن/);
  assert.match(await (await fetch(`${f.baseUrl}/door/${guest.token}`, { headers: { cookie } })).text(), /دخل سابقًا/);
  current = (await f.customer.request(`/api/customer/events/${id}`)).body.invitation;
  assert.equal(current.totals.checked_in, 1);

  // The customer can also check a guest in by hand, and undo it.
  const second = current.guests[1];
  assert.ok((await f.customer.request(`${route}/guests/${second.id}`, { checked_in: true }, 'PATCH')).body.invitation.guests[1].checked_in_at);
  assert.equal((await f.customer.request(`${route}/guests/${second.id}`, { checked_in: false }, 'PATCH')).body.invitation.guests[1].checked_in_at, null);
  assert.equal((await f.customer.request(`${route}/guests/${second.id}`, undefined, 'DELETE')).body.invitation.totals.guests, 2);
  assert.equal((await fetch(`${f.baseUrl}/invite/not-a-real-token-at-all-000`)).status, 404);
});

test('venue videos are reviewed before customers see them and stream in ranges', async (t) => {
  const f = await setup(t);
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(2000, 7)]);
  const route = `/api/venues/${f.venue.id}/videos?name=${encodeURIComponent('جولة في القاعة')}`;
  assert.equal((await f.owner.request(route, Buffer.from('not a video at all'))).status, 400);
  assert.equal((await f.customer.request(route, mp4)).status, 403);
  const uploaded = await f.owner.request(route, mp4);
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
  const { video } = uploaded.body;
  assert.equal(video.status, 'pending');
  const customerVenue = async () => (await f.customer.request('/api/bootstrap')).body.venues.find((item) => item.id === f.venue.id);
  assert.deepEqual((await customerVenue()).videos, []);
  assert.equal((await fetch(`${f.baseUrl}${video.path}`)).status, 404, 'a pending video is private');
  assert.equal((await f.owner.request(video.path)).status, 200, 'its owner can watch it');

  const pending = (await f.admin('/api/bootstrap')).body.pendingVideos;
  assert.equal(pending.length, 1);
  assert.equal((await f.admin(`/api/admin/venue-videos/${video.id}/approve`, {})).status, 200);
  assert.equal((await customerVenue()).videos[0].name, 'جولة في القاعة');
  const part = await fetch(`${f.baseUrl}${video.path}`, { headers: { range: 'bytes=0-99' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 0-99/${mp4.length}`);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  assert.equal((await fetch(`${f.baseUrl}${video.path}`, { headers: { range: `bytes=${mp4.length + 5}-` } })).status, 416);

  assert.equal((await f.owner.request(`/api/venues/${f.venue.id}/videos/${video.id}`, undefined, 'DELETE')).status, 200);
  assert.equal((await fetch(`${f.baseUrl}${video.path}`)).status, 404);
});
