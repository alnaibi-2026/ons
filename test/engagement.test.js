import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRiwaqApp } from '../server.js';
import { findContactDetails } from '../contact-filter.js';
import { priceForDate, validatePricingRules } from '../pricing-rules.js';
import { discountFor, PLATFORM_NOT_HERE } from '../promo-codes.js';
import { busyDays, privateAddress } from '../venue-calendar.js';

const PASSWORD = 'TsBirxOlrE2c#7q';

async function setup(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-engage-'));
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
      const form = typeof body === 'string';
      const response = await fetch(`${baseUrl}${route}`, {
        method, redirect: 'manual',
        headers: {
          origin: baseUrl, 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json', 'x-csrf-token': csrf,
          cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '),
          ...(admin ? { 'x-ons-panel': 'admin' } : {}), ...headers,
        },
        body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';');
        cookies.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
      }
      const type = response.headers.get('content-type') || '';
      const data = /json/.test(type) ? await response.json() : await response.text();
      if (data?.csrf) csrf = data.csrf;
      return { status: response.status, body: data, headers: response.headers };
    };
    return request;
  };
  const register = async (email, role, extra = {}) => {
    const request = client();
    const result = await request('/api/auth/register', { name: 'حساب اختبار', email, password: PASSWORD, role, ...extra });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    return { request, id: result.body.user.id };
  };
  const admin = client();
  assert.equal((await admin('/api/admin/login', { email: 'admin@example.test', password: PASSWORD })).status, 200);
  const owner = await register('owner@example.test', 'owner');
  const customer = await register('customer@example.test', 'customer');
  const venues = app.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 3").all();
  for (const item of venues) {
    app.db.prepare(`UPDATE venues SET owner_id=?,deposit=0,instant_booking=0,packages=?,capacity=300,bank_name='بنك',bank_account_name='مالك',
      bank_iban='OM810180000001299123456',rating=0,reviews=0 WHERE id=?`).run(owner.id, JSON.stringify([{ name: 'أساسية', price: 100, includes: ['القاعة'] }]), item.id);
  }
  const venue = venues[0];
  const book = (who, date = '2030-02-10', extra = {}) => who('/api/bookings', { venue_id: venue.id, date, guests: 10, package: 'أساسية', ...extra });
  const count = (sql, ...args) => app.db.prepare(sql).get(...args).n;
  return { app, time, baseUrl, client, register, admin, owner, customer, venue, venues, book, count };
}

test('the contact filter stops numbers, emails, links and handles, and leaves dates, times and prices', () => {
  for (const blocked of ['رقمي 92345678', '٩٢٣٤٥٦٧٨', '9 2 3 4 5 6 7 8', '+968 9234 5678', 'تسعة اثنين ثلاثة اربعة خمسة ستة سبعة ثمانية',
    'كلمني واتساب', 'ahmed@gmail.com', 'ahmed at gmail dot com', 'www.hall.com', '@myhall_om', 'تواصل معي على الخاص']) {
    assert.ok(findContactDetails(blocked).length, blocked);
  }
  for (const allowed of ['هل القاعة متاحة يوم 2027-05-10 لـ 300 ضيف؟', 'السعر 1500.500 ريال', 'الدخول 17:00 والخروج 23:00', 'الميزانية 2000 والضيوف 250']) {
    assert.deepEqual(findContactDetails(allowed), [], allowed);
  }
  assert.deepEqual(findContactDetails('5678', ['92 34']), ['phone'], 'a number sent in pieces');
});

test('price rules: weekdays and seasons, a season wins over its weekday', () => {
  const fail = (message) => { throw new Error(message); };
  const rules = validatePricingRules({ weekdays: [0, 0, 0, 0, 15, 20, -10], seasons: [{ name: 'العيد', from: '2030-03-01', to: '2030-03-10', amount: 40 }] }, fail, '2030-01-01');
  assert.equal(priceForDate(100, rules, '2030-02-15').price, 120, 'Friday');
  assert.equal(priceForDate(100, rules, '2030-02-10').price, 100, 'Sunday');
  assert.equal(priceForDate(100, rules, '2030-03-08').price, 140, 'Friday in the season');
  assert.throws(() => validatePricingRules({ weekdays: [0, 0, 0, 0, 0, 0, 0], seasons: [
    { name: 'أ', from: '2030-03-01', to: '2030-03-10', amount: 10 }] }, fail), /اسمًا/);
  assert.throws(() => validatePricingRules({ weekdays: [0, 0, 0, 0, 0, 0, 0], seasons: [
    { name: 'الأول', from: '2030-03-01', to: '2030-03-10', amount: 10 }, { name: 'الثاني', from: '2030-03-05', to: '2030-03-12', amount: 10 }] }, fail), /متداخلان/);
  assert.throws(() => validatePricingRules({ weekdays: [0, 0, 0, 0, 0, 0, 20000] }, fail), /بين/);
  assert.equal(priceForDate(15, rules, '2030-02-16').price, 5, 'Saturday takes 10 rials off');
  assert.equal(priceForDate(5, rules, '2030-02-16').price, 1, 'never below 1');
  assert.equal(priceForDate(100, { weekdays: [0, 0, 0, 0, 0, 20, 0], seasons: [] }, '2030-02-15').price, 100, 'old percentage rules are ignored');
});

test('a platform discount never exceeds the commission; an owner discount lowers the price', () => {
  const platform = discountFor({ kind: 'percent', value: 50, max_discount: 0, funded_by: 'platform' }, { price: 100, taxRate: 5, commissionRate: 10 });
  assert.deepEqual(platform, { discount: 10, platformDiscount: 10.5, total: 94.5, capped: true });
  const owner = discountFor({ kind: 'fixed', value: 20, max_discount: 0, funded_by: 'owner' }, { price: 100, taxRate: 5, commissionRate: 10 });
  assert.deepEqual(owner, { discount: 20, platformDiscount: 0, total: 84, capped: false });
  assert.equal(discountFor({ kind: 'fixed', value: 5, funded_by: 'platform' }, { price: 100, taxRate: 5, commissionRate: 0 }).error, PLATFORM_NOT_HERE, 'no commission, no platform discount');
});

test('the calendar import reads all-day and timed events and refuses private addresses', () => {
  const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20300210', 'DTEND;VALUE=DATE:20300212', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART:20300220T170000Z', 'DTEND:20300220T230000Z', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20300301', 'STATUS:CANCELLED', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  assert.deepEqual([...busyDays(ics, '2030-01-01')].sort(), ['2030-02-10', '2030-02-11', '2030-02-20']);
  for (const address of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1']) assert.ok(privateAddress(address), address);
  assert.ok(!privateAddress('8.8.8.8'));
});

test('owners set day prices; a booking uses the price for its date and notices a change', async (t) => {
  const f = await setup(t);
  const saved = await f.owner.request(`/api/venues/${f.venue.id}/pricing-rules`, { weekdays: [0, 0, 0, 0, 0, 20, 0], seasons: [] }, 'PUT');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const other = await f.register('other-owner@example.test', 'owner');
  assert.equal((await other.request(`/api/venues/${f.venue.id}/pricing-rules`, { weekdays: [0, 0, 0, 0, 0, 0, 0] }, 'PUT')).status, 403);
  const stale = await f.book(f.customer.request, '2030-02-15', { price: 100 });
  assert.equal(stale.body.code, 'price_changed');
  const friday = await f.book(f.customer.request, '2030-02-15', { price: 120 });
  assert.equal(friday.status, 201, JSON.stringify(friday.body));
  assert.equal(friday.body.booking.price, 120);
  assert.equal(friday.body.booking.total, 126);
  assert.equal(friday.body.booking.price_rule, 'الجمعة');
  const sunday = await f.book(f.customer.request, '2030-02-10');
  assert.equal(sunday.body.booking.price, 100);
});

test('discount codes: platform codes keep the owner whole, owner codes lower the price, each customer uses a code once', async (t) => {
  const f = await setup(t);
  const created = await f.admin('/api/admin/promo-codes', { code: 'ONS50', kind: 'percent', value: 50 });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const check = await f.customer.request('/api/promo/check', { code: 'ons50', venue_id: f.venue.id, price: 100, date: '2030-02-10' });
  assert.equal(check.status, 200, JSON.stringify(check.body));
  assert.equal(check.body.discount, 10, 'capped at the commission');
  const booked = await f.book(f.customer.request, '2030-02-10', { promo_code: 'ONS50' });
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  assert.equal(booked.body.booking.total, 94.5);
  assert.equal(booked.body.booking.platform_discount, 10.5);
  assert.equal((await f.book(f.customer.request, '2030-02-11', { promo_code: 'ONS50' })).body.code, 'promo_used');

  assert.equal((await f.owner.request(`/api/bookings/${booked.body.booking.id}/approve`, {})).status, 200);
  assert.equal((await f.customer.request(`/api/bookings/${booked.body.booking.id}/pay`, { payment_method: 'bank_card' })).status, 200);
  f.time.now = new Date('2030-02-20T06:00:00Z');
  const balances = (await f.owner.request('/api/bootstrap')).body.payoutBalances;
  const balance = balances.find((row) => row.venue_id === f.venue.id);
  assert.equal(balance.earned, 94.5, 'the owner earns 90% of the full 105');

  const ownerCode = await f.owner.request('/api/owner/promo-codes', { code: 'HALL20', kind: 'fixed', value: 20, venue_id: f.venue.id });
  assert.equal(ownerCode.status, 201, JSON.stringify(ownerCode.body));
  const second = await f.register('second@example.test', 'customer');
  const discounted = await f.book(second.request, '2030-03-03', { promo_code: 'HALL20' });
  assert.equal(discounted.body.booking.total, 84);
  assert.equal(discounted.body.booking.platform_discount, 0);
  const elsewhere = await second.request('/api/bookings', { venue_id: f.venues[1].id, date: '2030-03-04', guests: 10, package: 'أساسية', promo_code: 'HALL20' });
  assert.equal(elsewhere.body.code, 'promo_other_venue');
  assert.equal((await f.owner.request(`/api/owner/promo-codes/${ownerCode.body.id}`, { active: false }, 'PATCH')).status, 200);
  assert.equal((await f.book(f.customer.request, '2030-03-05', { promo_code: 'HALL20' })).body.code, 'promo_not_found');
});

test('chat: a quote request, a quote booked at once, and contact details blocked until suspension', async (t) => {
  const f = await setup(t);
  const started = await f.customer.request('/api/chat', { venue_id: f.venue.id, body: 'نرغب بحفل زواج', request: { date: '2030-04-10', guests: 200 } });
  assert.equal(started.status, 201, JSON.stringify(started.body));
  const id = started.body.id;
  assert.equal((await f.owner.request('/api/bootstrap')).body.chat.unread, 1);
  assert.equal((await f.owner.request('/api/chat')).body.conversations[0].unread, true);
  const thread = await f.owner.request(`/api/chat/${id}`);
  assert.equal(thread.body.conversation.messages[0].request.guests, 200);
  assert.equal((await f.owner.request('/api/bootstrap')).body.chat.unread, 0, 'read once opened');

  const blocked = await f.owner.request(`/api/chat/${id}/messages`, { body: 'كلمني على 92345678' });
  assert.equal(blocked.status, 422);
  assert.equal(blocked.body.code, 'contact_blocked');
  assert.equal(f.count('SELECT COUNT(*) AS n FROM chat_messages WHERE conversation_id=?', id), 1, 'not sent');
  assert.match((await f.owner.request(`/api/chat/${id}/messages`, { body: 'ahmed@gmail.com' })).body.error, /إنذار/);
  assert.match((await f.owner.request(`/api/chat/${id}/messages`, { body: 'واتساب' })).body.error, /أوقفت/);
  assert.equal((await f.owner.request(`/api/chat/${id}/messages`, { body: 'مرحبا' })).body.code, 'chat_suspended');
  const flags = await f.admin('/api/admin/chat-flags');
  assert.equal(flags.body.flags.length, 3);
  assert.equal(flags.body.suspended[0].user_id, f.owner.id);
  assert.equal((await f.admin(`/api/admin/chat-restrictions/${f.owner.id}`, {})).status, 200);

  assert.equal((await f.owner.request(`/api/chat/${id}/messages`, { body: 'أهلًا بكم، التاريخ متاح' })).status, 201);
  const quoted = await f.owner.request(`/api/chat/${id}/quotes`, { date: '2030-04-10', guests: 200, package: 'أساسية', price: 80, valid_days: 3 });
  assert.equal(quoted.status, 201, JSON.stringify(quoted.body));
  const quote = quoted.body.conversation.messages.at(-1).quote;
  assert.equal(quote.price, 80);
  assert.equal((await f.customer.request(`/api/chat/${id}/quotes`, { date: '2030-04-10', guests: 1, package: 'أساسية', price: 1 })).status, 403, 'only the owner quotes');
  assert.equal((await f.book(f.customer.request, '2030-04-10', { quote_id: quote.id, promo_code: 'ANY1' })).body.code, 'promo_with_quote');
  const booked = await f.customer.request('/api/bookings', { venue_id: f.venue.id, quote_id: quote.id });
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  assert.equal(booked.body.booking.price, 80);
  assert.equal(booked.body.booking.date, '2030-04-10');
  assert.equal(booked.body.booking.status, 'awaiting_payment', 'the owner already agreed');
  assert.equal(f.app.db.prepare('SELECT status FROM venue_quotes WHERE id=?').get(quote.id).status, 'accepted');
  assert.equal((await f.customer.request('/api/bookings', { venue_id: f.venue.id, quote_id: quote.id })).body.code, 'quote_closed');

  assert.equal((await f.customer.request(`/api/bookings/${booked.body.booking.id}/pay`, { payment_method: 'bank_card' })).status, 200);
  assert.equal((await f.customer.request(`/api/chat/${id}/messages`, { body: 'رقمي 92345678' })).status, 201, 'after a paid booking they may share numbers');

  const stranger = await f.register('stranger@example.test', 'customer');
  assert.equal((await stranger.request(`/api/chat/${id}`)).status, 404);
});

test('one request reaches several venues; trust badges and response time show on venues', async (t) => {
  const f = await setup(t);
  const bulk = await f.customer.request('/api/chat/bulk', { venue_ids: f.venues.slice(0, 2).map((item) => item.id), body: 'كم السعر؟', request: { date: '2030-05-01', guests: 100 } });
  assert.equal(bulk.status, 201, JSON.stringify(bulk.body));
  assert.equal(bulk.body.ids.length, 2);
  assert.equal((await f.customer.request('/api/chat/bulk', { venue_ids: [f.venue.id], body: 'x', request: { date: '2030-05-01', guests: 1 } })).status, 400);
  for (const [index, id] of bulk.body.ids.entries()) {
    f.time.now = new Date(`2030-01-01T0${7 + index}:00:00Z`);
    await f.owner.request(`/api/chat/${id}/messages`, { body: 'أهلًا، متاح' });
  }
  const third = await f.customer.request('/api/chat', { venue_id: f.venues[2].id, body: 'سؤال' });
  f.time.now = new Date('2030-01-01T09:30:00Z');
  await f.owner.request(`/api/chat/${third.body.id}/messages`, { body: 'تفضل' });

  assert.equal((await f.admin(`/api/admin/venues/${f.venue.id}/verified`, { verified: true }, 'PUT')).status, 200);
  const venue = (await f.customer.request('/api/bootstrap')).body.venues.find((item) => item.id === f.venue.id);
  assert.deepEqual(venue.badges, ['verified', 'quick']);
  assert.match(venue.response_label, /ساعات|ساعة/);
  assert.equal(venue.bank_iban, undefined);
});

test('family votes on shared favourites, price drops are told, and the event budget adds up', async (t) => {
  const f = await setup(t);
  await f.customer.request(`/api/venues/${f.venue.id}/favorite`, {});
  const shared = await f.customer.request('/api/favorites/share', {});
  assert.match(shared.body.familyShare.link, /\/f\/[A-Za-z0-9_-]+$/);
  const route = new URL(shared.body.familyShare.link).pathname;
  const relative = f.client();
  const page = await relative(route);
  assert.equal(page.status, 200);
  assert.match(page.body, /ساعد/);
  assert.equal(page.headers.get('referrer-policy'), 'same-origin', 'browsers post the vote form with its real origin, not null');
  const voted = await relative(route, `venue=${encodeURIComponent(f.venue.id)}&vote=up&name=${encodeURIComponent('أم محمد')}&comment=${encodeURIComponent('جميلة')}`);
  assert.equal(voted.status, 303);
  // WhatsApp's own browser posts the form with "Origin: null"; another site is still refused.
  const fromWhatsApp = f.client();
  assert.equal((await fromWhatsApp(route, `venue=${encodeURIComponent(f.venue.id)}&vote=up&name=${encodeURIComponent('خالد')}`, 'POST', { origin: 'null' })).status, 303);
  assert.equal((await f.client()(route, `venue=${encodeURIComponent(f.venue.id)}&vote=up`, 'POST', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await f.customer.request('/api/bootstrap')).body.familyShare.votes[f.venue.id].up, 2);
  await relative(route, `venue=${encodeURIComponent(f.venue.id)}&vote=down`);
  const votes = (await f.customer.request('/api/bootstrap')).body.familyShare.votes[f.venue.id];
  assert.deepEqual([votes.up, votes.down], [1, 1], 'one vote per relative, changed not added');
  assert.equal((await f.customer.request('/api/favorites/share', undefined, 'DELETE')).status, 200);
  assert.equal((await relative(route)).status, 404);

  f.app.db.prepare('DELETE FROM venue_price_watch').run();
  await f.app.runDueWork();
  assert.equal(f.count("SELECT COUNT(*) AS n FROM notifications WHERE title='نزل سعر قاعة في مفضلتك'"), 0, 'the first look only records prices');
  f.app.db.prepare('UPDATE venues SET packages=? WHERE id=?').run(JSON.stringify([{ name: 'أساسية', price: 80, includes: [] }]), f.venue.id);
  await f.app.runDueWork();
  assert.equal(f.count("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND title='نزل سعر قاعة في مفضلتك'", f.customer.id), 1);

  const booked = await f.book(f.customer.request, '2030-02-10', { price: 80 });
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  const budgetRoute = `/api/customer/events/${booked.body.booking.id}/budget`;
  assert.equal((await f.customer.request(budgetRoute, { total: 3000 }, 'PUT')).status, 200);
  const added = await f.customer.request(budgetRoute, { title: 'فستان', planned: 500, paid: 200 });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  const budget = added.body.budget;
  assert.equal(budget.total, 3000);
  assert.equal(budget.planned, 584, 'the venue booking counts by itself');
  assert.equal(budget.paid, 200);
  assert.equal(budget.remaining, 2416);
  const other = await f.register('nosy@example.test', 'customer');
  assert.equal((await other.request(budgetRoute, { total: 1 }, 'PUT')).status, 404);
});

test('owners get a private calendar file with their bookings', async (t) => {
  const f = await setup(t);
  const booked = await f.book(f.customer.request);
  const link = await f.owner.request(`/api/venues/${f.venue.id}/calendar-sync`);
  assert.equal(link.status, 200);
  const file = await f.client()(new URL(link.body.calendar.export_url).pathname);
  assert.equal(file.status, 200);
  assert.match(file.body, /BEGIN:VCALENDAR/);
  assert.match(file.body, new RegExp(booked.body.booking.id));
  assert.match(file.body, /DTSTART;VALUE=DATE:20300210/);
  assert.equal((await f.customer.request(`/api/venues/${f.venue.id}/calendar-sync`)).status, 404);
  assert.equal((await f.owner.request(`/api/venues/${f.venue.id}/calendar-sync`, { import_url: 'http://example.com/a.ics' }, 'PUT')).status, 400);
});

test('a referral rewards both people once the invited customer\'s first event has taken place', async (t) => {
  const f = await setup(t);
  assert.equal((await f.admin('/api/admin/referral', { enabled: true, amount: 5, valid_days: 90 }, 'PUT')).status, 200);
  const invite = (await f.customer.request('/api/account/referral')).body.referral;
  assert.match(invite.link, new RegExp(`ref=${invite.code}$`));
  const friend = await f.register('friend@example.test', 'customer', { ref: invite.code });
  const booked = await f.book(friend.request);
  assert.equal((await f.owner.request(`/api/bookings/${booked.body.booking.id}/approve`, {})).status, 200);
  assert.equal((await friend.request(`/api/bookings/${booked.body.booking.id}/pay`, { payment_method: 'bank_card' })).status, 200);
  await f.app.runDueWork();
  assert.equal(f.count("SELECT COUNT(*) AS n FROM promo_codes WHERE source='referral'"), 0, 'not before the event');
  f.time.now = new Date('2030-02-12T06:00:00Z');
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.equal(f.count("SELECT COUNT(*) AS n FROM promo_codes WHERE source='referral'"), 2, 'one gift each, once');
  const gift = (await f.customer.request('/api/account/referral')).body.referral.gifts[0];
  assert.equal(gift.value, 5);
  const used = await f.book(f.customer.request, '2030-03-10', { promo_code: gift.code });
  assert.equal(used.status, 201, JSON.stringify(used.body));
  assert.equal(used.body.booking.discount, 5);
  assert.equal((await f.book(friend.request, '2030-03-11', { promo_code: gift.code })).body.code, 'promo_personal');
});
