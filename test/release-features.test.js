import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createRiwaqApp } from '../server.js';

const PASSWORD = 'correct-horse-battery-2026';
const HOUR = 60 * 60 * 1000;

async function setup(t, options = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-release-'));
  const time = { now: new Date('2030-01-01T06:00:00Z') };
  const codes = [];
  const app = await createRiwaqApp({
    dbPath: path.join(directory, 'test.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: PASSWORD, log: () => {}, clock: () => new Date(time.now),
    verificationCodeSender: async (message) => { codes.push(message); }, ...options,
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
    return async (route, body, method = body === undefined ? 'GET' : 'POST') => {
      if (route === '/api/admin/login') admin = true;
      const response = await fetch(`${baseUrl}${route}`, {
        method,
        headers: {
          origin: baseUrl, 'content-type': 'application/json', 'x-csrf-token': csrf,
          cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '),
          ...(admin ? { 'x-ons-panel': 'admin' } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';');
        cookies.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
      }
      const data = await response.json();
      if (data.csrf) csrf = data.csrf;
      return { status: response.status, body: data };
    };
  };
  const register = async (email, role) => {
    const request = client();
    const result = await request('/api/auth/register', { name: 'حساب اختبار', email, password: PASSWORD, role });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    return { request, id: result.body.user.id };
  };
  const admin = client();
  assert.equal((await admin('/api/admin/login', { email: 'admin@example.test', password: PASSWORD })).status, 200);
  return { app, time, codes, baseUrl, client, register, admin };
}

test('venue links serve public metadata only, and unknown or hidden venues are not found', async (t) => {
  const f = await setup(t);
  const venue = f.app.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 1").get();
  f.app.db.prepare("UPDATE venues SET name=?,area='حي سري',latitude=23.123456,longitude=58.654321 WHERE id=?")
    .run('قاعة </script><b>"$&"', venue.id);
  const page = await fetch(`${f.baseUrl}/venues/${venue.id}`);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(html, /<meta property="og:title" content="قاعة &lt;\/script&gt;&lt;b&gt;&quot;\$&amp;&quot; — /);
  assert.doesNotMatch(html, /قاعة <\/script>|حي سري|23\.123456|58\.654321/);
  const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)[1]);
  assert.equal(data.name, 'قاعة </script><b>"$&"');
  assert.match(html, /src="\/app\.js/);

  const sitemap = await (await fetch(`${f.baseUrl}/sitemap.xml`)).text();
  assert.ok(sitemap.includes(`/venues/${venue.id}</loc>`));
  assert.match(await (await fetch(`${f.baseUrl}/robots.txt`)).text(), /Sitemap: http.*\/sitemap\.xml/);
  f.app.db.prepare("UPDATE venues SET status='inactive' WHERE id=?").run(venue.id);
  const hidden = await fetch(`${f.baseUrl}/venues/${venue.id}`);
  assert.equal(hidden.status, 404);
  assert.doesNotMatch(await hidden.text(), /og:title/);
  assert.ok(!(await (await fetch(`${f.baseUrl}/sitemap.xml`)).text()).includes(venue.id));
});

test('password recovery resets once, ends sessions and reveals nothing about accounts', async (t) => {
  const f = await setup(t);
  const email = 'forgot@example.test';
  const customer = await f.register(email, 'customer');
  const guest = f.client();
  const ask = (identifier, purpose = 'reset') => guest('/api/auth/otp/request', { channel: 'email', identifier, purpose });
  const reset = (code, newPassword = 'a-brand-new-password-2030') => guest('/api/auth/password/reset', { identifier: email, code, new_password: newPassword });

  const known = await ask(email);
  const unknown = await ask('nobody@example.test');
  const adminAccount = await ask('admin@example.test');
  assert.deepEqual(unknown.body, known.body);
  assert.deepEqual(adminAccount.body, known.body);
  assert.equal(f.codes.length, 1);
  const { code, purpose } = f.codes[0];
  assert.equal(purpose, 'reset');
  // A reset code is not a sign-in code.
  assert.equal((await guest('/api/auth/otp/verify', { channel: 'email', identifier: email, code })).status, 400);
  assert.equal((await reset(code, 'short')).status, 400);
  assert.equal((await reset(code === '111111' ? '222222' : '111111')).status, 400);
  assert.equal((await reset(code)).status, 200);
  assert.equal((await reset(code)).status, 400);
  assert.equal((await customer.request('/api/auth/me')).status, 401);
  assert.equal((await guest('/api/auth/login', { email, password: PASSWORD })).status, 401);
  assert.equal((await guest('/api/auth/login', { email, password: 'a-brand-new-password-2030' })).status, 200);

  await ask(email, 'login');
  assert.equal((await reset(f.codes.at(-1).code)).status, 400);
  await ask(email);
  f.time.now = new Date(f.time.now.getTime() + 11 * 60_000);
  assert.equal((await reset(f.codes.at(-1).code)).status, 400);
});

test('one address can only request five codes in fifteen minutes', async (t) => {
  const f = await setup(t);
  const request = f.client();
  const ask = (identifier) => request('/api/auth/otp/request', { channel: 'email', identifier, purpose: 'login' });
  for (let index = 0; index < 5; index += 1) assert.equal((await ask('many@example.test')).status, 200);
  assert.equal((await ask('many@example.test')).status, 429);
  assert.equal((await ask('other@example.test')).status, 200);
  f.time.now = new Date(f.time.now.getTime() + HOUR);
  assert.equal((await ask('many@example.test')).status, 200);
});

test('the enterprise API stays off unless it is enabled', async (t) => {
  const f = await setup(t);
  assert.equal((await f.admin('/api/enterprise/bootstrap')).status, 404);
});

function fakeThawani(time = {}) {
  const sessions = new Map();
  const payments = new Map();
  const requests = [];
  const fetchImpl = async (url, { method, headers, body }) => {
    requests.push({ url, method, headers });
    const reply = (status, data) => ({ ok: status < 400, status, json: async () => ({ success: status < 400, data }) });
    if (fetchImpl.down) throw new Error('offline');
    const path = new URL(url).pathname;
    if (method === 'POST' && path.endsWith('/refunds')) {
      const request = JSON.parse(body);
      const payment = payments.get(request.payment_id);
      fetchImpl.refundRequests.push(request);
      if (fetchImpl.refuseRefund) return { ok: false, status: 400, json: async () => ({ success: false, code: 4300 }) };
      if (fetchImpl.loseRefund === 'before') throw new Error('timeout');
      if (payment.refunded) return { ok: false, status: 400, json: async () => ({ success: false, code: 4301 }) };
      // On the day of the payment Thawani voids it: the whole amount goes back whatever was asked for.
      const sameDay = payment.paid_at.toISOString().slice(0, 10) === time.now.toISOString().slice(0, 10);
      const refund = { refund_id: `refund-${payment.payment_id}`, amount: sameDay ? payment.amount : request.amount, status: 'successful' };
      Object.assign(payment, { refunded: true, refunds: [refund] });
      if (fetchImpl.loseRefund === 'after') throw new Error('timeout');
      return reply(200, refund);
    }
    if (path.endsWith('/payments')) {
      const invoice = new URL(url).searchParams.get('checkout_invoice');
      return reply(200, [...payments.values()].filter((payment) => payment.checkout_invoice === invoice));
    }
    if (path.includes('/payments/')) return reply(200, payments.get(path.split('/').at(-1)));
    if (method === 'POST') {
      const request = JSON.parse(body);
      const id = `checkout_${sessions.size + 1}_abcdef`;
      sessions.set(id, { session_id: id, client_reference_id: request.client_reference_id, payment_status: 'unpaid', invoice: `invoice-${id}`, total_amount: request.products[0].unit_amount, request });
      return reply(200, sessions.get(id));
    }
    if (url.includes('session?')) return reply(200, []);
    const session = sessions.get(url.split('/').at(-1));
    return session ? reply(200, session) : reply(404, null);
  };
  fetchImpl.refundRequests = [];
  const pay = (id) => {
    const session = sessions.get(id);
    session.payment_status = 'paid';
    const payment = { payment_id: `payment-${id}`, checkout_invoice: session.invoice, amount: session.total_amount, status: 'Successful', refunded: false, refunds: [], paid_at: new Date(time.now) };
    payments.set(payment.payment_id, payment);
    return payment;
  };
  return { sessions, payments, requests, fetchImpl, pay };
}

async function thawaniSetup(t, { live = false } = {}) {
  const time = {};
  const thawani = fakeThawani(time);
  const setting = live ? 'thawani_live_checkout' : 'thawani_checkout';
  const f = await setup(t, { thawaniFetch: thawani.fetchImpl, thawaniEncryptionKey: Buffer.alloc(32, 7).toString('base64'), livePayments: live });
  Object.defineProperty(time, 'now', { get: () => f.time.now });
  assert.equal((await f.admin('/api/admin/settings', { [setting]: true }, 'PUT')).status, 409);
  const keys = { public_key: 'public-test-key-123456', secret_key: 'secret-test-key-123456' };
  const saved = await f.admin('/api/admin/thawani/credentials', keys, 'PUT');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await f.admin('/api/admin/thawani/test', {})).status, 200);
  // The switch of the other mode cannot be used to open this one.
  assert.equal((await f.admin('/api/admin/settings', { [live ? 'thawani_checkout' : 'thawani_live_checkout']: true }, 'PUT')).status, 409);
  assert.equal((await f.admin('/api/admin/settings', { [setting]: true }, 'PUT')).status, 200);
  const owner = await f.register('owner@example.test', 'owner');
  const customer = await f.register('customer@example.test', 'customer');
  const venue = f.app.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 1").get();
  f.app.db.prepare('UPDATE venues SET owner_id=?,deposit=0,packages=? WHERE id=?')
    .run(owner.id, JSON.stringify([{ name: 'أساسية', price: 100.5, includes: ['القاعة'] }]), venue.id);
  const approved = async (date, extra = {}) => {
    const created = await customer.request('/api/bookings', { venue_id: venue.id, date, guests: 10, package: 'أساسية', ...extra });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const { id } = created.body.booking;
    assert.equal((await owner.request(`/api/bookings/${id}/approve`, {})).status, 200);
    return id;
  };
  const row = (id) => f.app.db.prepare('SELECT * FROM bookings WHERE id=?').get(id);
  const pay = (id) => customer.request(`/api/bookings/${id}/thawani-checkout`, {});
  const verify = (id) => customer.request(`/api/bookings/${id}/thawani-verify`, {});
  /** Books, pays through Thawani and lets the background check confirm it. */
  const paid = async (date, extra) => {
    const id = await approved(date, extra);
    const started = await pay(id);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const session = new URL(started.body.url).pathname.split('/').at(-1);
    const payment = thawani.pay(session);
    await f.app.runDueWork();
    assert.equal(row(id).status, 'confirmed');
    return { id, session, payment };
  };
  const balance = async () => (await f.admin('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venue.id).earned;
  return { ...f, thawani, owner, customer, venue, approved, row, pay, verify, paid, balance };
}

test('Thawani confirms a booking only from its own answer, for the exact amount', async (t) => {
  const f = await thawaniSetup(t);
  const id = await f.approved('2030-02-10');
  assert.equal((await f.customer.request(`/api/bookings/${id}/pay`, { payment_method: 'bank_card' })).body.code, 'use_thawani');
  assert.equal((await f.owner.request(`/api/bookings/${id}/thawani-checkout`, {})).status, 403);
  const started = await f.pay(id);
  assert.match(started.body.url, /^https:\/\/uatcheckout\.thawani\.om\/pay\/checkout_1_abcdef\?key=public-test-key-123456$/);
  assert.doesNotMatch(JSON.stringify(started.body), /secret-test-key/);
  const session = f.thawani.sessions.get('checkout_1_abcdef');
  assert.equal(session.total_amount, Math.round(f.row(id).total * 1000));
  assert.match(session.request.success_url, new RegExp(`/\\?payment=${id}$`));
  assert.equal((await f.pay(id)).body.url, started.body.url);
  assert.equal((await f.verify(id)).body.paid, false);
  assert.equal(f.row(id).status, 'awaiting_payment');

  session.payment_status = 'paid';
  assert.deepEqual((await Promise.all([f.verify(id), f.verify(id)])).map((result) => result.body.paid), [true, true]);
  assert.equal(f.row(id).status, 'confirmed');
  assert.equal(f.row(id).provider_reference, 'checkout_1_abcdef');
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM payment_attempts WHERE booking_id=?').get(id).n, 1);

  const wrong = await f.approved('2030-02-11');
  await f.pay(wrong);
  Object.assign(f.thawani.sessions.get('checkout_2_abcdef'), { payment_status: 'paid', total_amount: 100 });
  assert.equal((await f.verify(wrong)).body.paid, false);
  assert.equal(f.row(wrong).status, 'awaiting_payment');
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE title LIKE 'دفعة ثواني لا تطابق%'").get().n, 1);
});

test('Thawani payments finish without the customer returning, and late ones alert administrators', async (t) => {
  const f = await thawaniSetup(t);
  const id = await f.approved('2030-02-10');
  f.time.now = new Date(f.time.now.getTime() + 24 * HOUR - 60_000);
  await f.pay(id);
  f.time.now = new Date(f.time.now.getTime() + 10 * 60_000);
  await f.app.runDueWork();
  assert.equal(f.row(id).status, 'awaiting_payment', 'a customer on the payment page keeps the booking');
  f.thawani.fetchImpl.down = true;
  await f.app.runDueWork();
  f.thawani.fetchImpl.down = false;
  f.thawani.sessions.get('checkout_1_abcdef').payment_status = 'paid';
  await f.app.runDueWork();
  assert.equal(f.row(id).status, 'confirmed');

  const late = await f.approved('2030-02-11');
  await f.pay(late);
  f.time.now = new Date(f.time.now.getTime() + 25 * HOUR);
  await f.app.runDueWork();
  assert.equal(f.row(late).status, 'cancelled');
  f.thawani.sessions.get('checkout_2_abcdef').payment_status = 'paid';
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.equal(f.row(late).status, 'cancelled');
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE title LIKE 'وصلت دفعة ثواني%'").get().n, 1);
});

test('search filters, map groups and receipts use the booking and venue data', async () => {
  const context = vm.createContext({ URLSearchParams, window: { onsI18n: { getLocale: () => 'en-US', getLanguage: () => 'ar' }, setTimeout, clearTimeout }, document: { addEventListener() {}, getElementById: () => ({ addEventListener() {} }) } });
  const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  for (const name of ['app-venues.js', 'app-account.js', 'app-map-picker.js', 'app-legal.js']) vm.runInContext(await read(name), context);
  const source = await read('app.js');
  vm.runInContext(source.slice(0, source.lastIndexOf('updateClientPages();')), context);
  const run = (code) => vm.runInContext(code, context);
  context.venue = { capacity: 200, rating: 4.5, reviews: 3, features: ['مواقف'], city: 'مسقط', governorate: 'محافظة مسقط' };
  assert.equal(run("matchesExtraFilters(venue, { guests: '200', feature: 'مواقف', minRating: '4' })"), true);
  assert.equal(run("matchesExtraFilters(venue, { guests: '201' })"), false);
  assert.equal(run("matchesExtraFilters(venue, { feature: 'مسبح' })"), false);
  assert.equal(run("matchesExtraFilters({ ...venue, rating: 5, reviews: 0 }, { minRating: '4' })"), false);
  assert.equal(run("venueMapGroups([venue, { ...venue }, { city: 'منح', governorate: 'محافظة الداخلية' }, { city: 'x', governorate: 'y' }]).map((group) => group.label + group.venues.length).join()"), 'مسقط2,محافظة الداخلية1');

  run("state.user = { role: 'customer', name: 'عميل' }; state.data = { markets: [] };");
  context.booking = { id: 'RW-0001', venue: '<b>قاعة</b>', date: '2030-02-10', start: '17:00', end: '22:00', guests: 10, package: 'أساسية', price: 100, extra: 0, tax: 5, deposit: 0, total: 105, currency: 'OMR', payment_status: 'paid', status: 'confirmed', payment_method: 'bank_card', provider_reference: 'TST-1' };
  const receipt = run('receiptMarkup(booking)');
  assert.match(receipt, /RW-0001[\s\S]*&lt;b&gt;قاعة&lt;\/b&gt;[\s\S]*TST-1/);
  assert.match(receipt, /إيصال تجريبي/);
  assert.equal(run("canPrintReceipt({ payment_status: 'unpaid' })"), false);
});

test('live payments go to the production host only and are never simulated', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  assert.equal((await f.customer.request('/api/bootstrap')).body.paymentMode, 'live');
  const { id } = await f.paid('2030-02-10');
  assert.ok(f.thawani.requests.every(({ url }) => url.startsWith('https://checkout.thawani.om/api/v1/')));
  const { metadata } = [...f.thawani.sessions.values()][0].request;
  assert.equal(metadata.booking_id, id);
  assert.equal(metadata.customer_email, 'customer@example.test');
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM thawani_sandbox_credentials').get().n, 0);
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM thawani_live_credentials').get().n, 1);

  // Switching real checkout off stops cards; it does not bring the simulation back.
  const next = await f.approved('2030-02-11');
  assert.equal((await f.admin('/api/admin/settings', { thawani_live_checkout: false }, 'PUT')).status, 200);
  for (const payment_method of ['bank_card', 'apple_pay', 'digital_wallet']) {
    assert.equal((await f.customer.request(`/api/bookings/${next}/pay`, { payment_method })).body.code, 'use_thawani');
  }
  assert.equal((await f.pay(next)).body.code, 'thawani_disabled');
  assert.equal(f.row(next).payment_status, 'unpaid');
});

test('a session opened in test mode is never checked against the live account', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const id = await f.approved('2030-02-10');
  f.app.db.prepare("INSERT INTO thawani_sessions(session_id,booking_id,amount,created_at) VALUES('checkout_sandbox',?,1000,?)").run(id, f.time.now.toISOString());
  const before = f.thawani.requests.length;
  await f.app.runDueWork();
  assert.equal((await f.verify(id)).body.paid, false);
  assert.equal(f.thawani.requests.length, before);
});

test('administrators return a whole payment once, and only administrators can', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const { id, payment } = await f.paid('2030-02-10');
  const refund = (request) => request(`/api/bookings/${id}/refund`, { reason: 'اعتذرت القاعة عن الموعد' });
  assert.equal((await refund(f.customer.request)).status, 403);
  assert.equal((await refund(f.owner.request)).status, 403);
  f.thawani.fetchImpl.refuseRefund = true;
  assert.equal((await refund(f.admin)).body.code, 'thawani_refund_rejected');
  assert.equal(f.row(id).status, 'confirmed', 'a refused refund leaves the booking alone');
  f.thawani.fetchImpl.refuseRefund = false;
  const results = await Promise.all([refund(f.admin), refund(f.admin)]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  assert.equal(f.thawani.fetchImpl.refundRequests.length, 2, 'one refused and one accepted');
  assert.equal(payment.refunds[0].amount, payment.amount);
  assert.equal(f.row(id).payment_status, 'refunded');
  assert.equal(f.row(id).status, 'cancelled');
  assert.equal(f.row(id).refund_reference, payment.refunds[0].refund_id);
  assert.equal((await refund(f.admin)).status, 409);
  assert.equal(await f.balance(), 0);
});

test('a refund whose answer is lost is settled from Thawani, not sent again', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const minutes = (count) => { f.time.now = new Date(f.time.now.getTime() + count * 60_000); };
  const refund = (id) => f.admin(`/api/bookings/${id}/refund`, { reason: 'إلغاء باتفاق الطرفين' });
  const done = await f.paid('2030-02-10');
  f.thawani.fetchImpl.loseRefund = 'after';
  assert.equal((await refund(done.id)).body.status, 'processing');
  assert.equal(f.row(done.id).status, 'confirmed');
  assert.equal((await refund(done.id)).body.code, 'refund_in_progress');
  minutes(2);
  await f.app.runDueWork();
  assert.equal(f.row(done.id).payment_status, 'refunded');
  assert.equal(f.thawani.fetchImpl.refundRequests.length, 1);

  const lost = await f.paid('2030-02-11');
  f.thawani.fetchImpl.loseRefund = 'before';
  assert.equal((await refund(lost.id)).body.status, 'processing');
  minutes(5);
  await f.app.runDueWork();
  assert.equal((await refund(lost.id)).status, 409);
  minutes(15);
  await f.app.runDueWork();
  assert.equal(f.row(lost.id).payment_status, 'paid');
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE title LIKE 'لم يكتمل استرداد عبر ثواني%'").get().n, 1);
  f.thawani.fetchImpl.loseRefund = '';
  assert.equal((await refund(lost.id)).body.status, 'done');
});

test('deposits are returned for real: partly only after a day, and in full when the administration cancels', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  f.app.db.prepare("UPDATE venues SET deposit=41,cancellation_policy='non_refundable' WHERE id=?").run(f.venue.id);
  const terms = { deposit: 41, cancellation_policy: 'non_refundable', cancellation_days: 1 };
  const kept = await f.paid('2030-02-10', terms);
  assert.equal((await f.customer.request(`/api/bookings/${kept.id}/cancel`, {})).status, 200);
  assert.equal(f.row(kept.id).refund_due, 41);
  const settle = () => f.admin(`/api/bookings/${kept.id}/record-refund`, {});
  assert.equal((await settle()).body.code, 'thawani_partial_refund_early');
  assert.equal(f.thawani.fetchImpl.refundRequests.length, 0);
  f.time.now = new Date(f.time.now.getTime() + 25 * HOUR);
  assert.equal((await settle()).body.status, 'done');
  assert.equal(kept.payment.refunds[0].amount, 41_000);
  assert.equal(f.row(kept.id).refund_status, 'recorded');
  assert.equal(f.row(kept.id).deposit_status, 'settled');
  assert.equal((await settle()).status, 409);
  const rental = await f.balance();
  assert.ok(rental > 0, 'the venue keeps the non-refundable rental');

  const cancelled = await f.paid('2030-02-11', terms);
  assert.equal((await f.admin(`/api/bookings/${cancelled.id}/refund`, { reason: 'تعذر استقبال المناسبة' })).body.status, 'done');
  assert.equal(cancelled.payment.refunds[0].amount, cancelled.payment.amount);
  assert.equal(f.row(cancelled.id).deposit_status, 'settled');
  assert.equal(await f.balance(), rental, 'a fully returned booking earns the venue nothing');
});

test('late payments can be returned from the payments page without touching the booking', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const id = await f.approved('2030-02-10');
  const session = new URL((await f.pay(id)).body.url).pathname.split('/').at(-1);
  assert.equal((await f.customer.request(`/api/bookings/${id}/cancel`, {})).status, 200);
  const payment = f.thawani.pay(session);
  await f.app.runDueWork();
  const listed = (await f.admin('/api/bootstrap')).body.thawaniPayments;
  assert.deepEqual(listed.map((item) => [item.booking_id, item.status, item.refund_status]), [[id, 'late', '']]);
  assert.equal((await f.customer.request('/api/bootstrap')).body.thawaniPayments, undefined);
  const refund = () => f.admin('/api/admin/thawani/refund', { session_id: session, reason: 'وصل الدفع بعد الإلغاء' });
  assert.equal((await f.customer.request('/api/admin/thawani/refund', { session_id: session, reason: 'وصل الدفع بعد الإلغاء' })).status, 403);
  assert.equal((await refund()).body.status, 'done');
  assert.equal((await refund()).status, 409);
  assert.equal(payment.refunds.length, 1);
  assert.equal(f.row(id).status, 'cancelled');
  assert.equal(f.row(id).payment_status, 'unpaid');
});

test('services are paid and refunded through Thawani, and an owed refund is not a provider balance', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const provider = await f.register('provider@example.test', 'provider');
  const { db } = f.app;
  db.prepare('INSERT INTO provider_categories(user_id,category) VALUES(?,?)').run(provider.id, 'photography');
  assert.equal((await f.admin(`/api/admin/providers/${provider.id}`, { rate: 10, approved: true, active: true }, 'PATCH')).status, 200);
  const created = await f.admin(`/api/admin/providers/${provider.id}/services`, {
    category: 'photography', name: 'تصوير كامل', description: '', price: 50, start: '16:00', end: '20:00',
    cancellation_policy: 'deadline', cancellation_days: 2, active: true,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const service = (await f.customer.request('/api/bootstrap')).body.providerServices.find((item) => item.name === 'تصوير كامل');
  const book = async (date) => {
    const { id, ...rest } = service;
    const booked = await f.customer.request('/api/service-bookings', { ...rest, service_id: id, service_name: service.name, date });
    assert.equal(booked.status, 201, JSON.stringify(booked.body));
    db.prepare("UPDATE service_bookings SET status='awaiting_payment',deadline=? WHERE id=?").run(new Date(f.time.now.getTime() + HOUR).toISOString(), booked.body.id);
    const action = (name, body = {}) => f.customer.request(`/api/service-bookings/${booked.body.id}/${name}`, body);
    assert.equal((await action('pay')).body.code, 'use_thawani');
    const started = await action('thawani-checkout');
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const session = new URL(started.body.url).pathname.split('/').at(-1);
    assert.match(f.thawani.sessions.get(session).request.success_url, /\?service_payment=/);
    const payment = f.thawani.pay(session);
    assert.equal((await action('thawani-verify')).body.paid, true);
    return { id: booked.body.id, payment, action };
  };
  const row = (id) => db.prepare('SELECT * FROM service_bookings WHERE id=?').get(id);

  const first = await book('2030-02-10');
  assert.equal(row(first.id).status, 'confirmed');
  assert.equal((await first.action('cancel')).status, 200);
  assert.equal(row(first.id).refund_status, 'due');
  assert.equal(row(first.id).payment_status, 'paid');
  assert.deepEqual((await f.admin('/api/bootstrap')).body.serviceBalances, []);
  assert.equal((await first.action('refund', { reason: 'أريد المبلغ' })).status, 403);
  assert.equal((await f.admin(`/api/service-bookings/${first.id}/refund`, { reason: 'إلغاء ضمن المهلة' })).body.status, 'done');
  assert.equal(row(first.id).payment_status, 'refunded');
  assert.equal(first.payment.refunds[0].amount, 50_000);

  const second = await book('2030-02-11');
  assert.equal((await f.admin(`/api/service-bookings/${second.id}/refund`, { reason: 'اعتذر مقدم الخدمة' })).body.status, 'done');
  assert.equal(row(second.id).status, 'cancelled');
  assert.equal((await f.admin(`/api/service-bookings/${second.id}/refund`, { reason: 'اعتذر مقدم الخدمة' })).status, 409);
});

test('money sent straight to the venue is not owed to its owner again', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  await f.paid('2030-02-10');
  const earned = await f.balance();
  assert.ok(earned > 0);
  const transfer = await f.approved('2030-02-11');
  f.app.db.prepare("UPDATE bookings SET status='confirmed',payment_status='paid',payment_method='bank_transfer' WHERE id=?").run(transfer);
  assert.equal(await f.balance(), earned);
});

test('production accepts real payments only with a valid encryption key', () => {
  const start = (environment) => spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { start } from './server.js'; await start().catch((error) => { console.error(error.message); process.exit(1); });"], {
    cwd: path.join(import.meta.dirname, '..'), encoding: 'utf8', env: {
      ...process.env, NODE_ENV: 'production', RIWAQ_ALLOWED_HOSTS: 'ons.example', RIWAQ_PUBLIC_URL: 'https://ons.example',
      RIWAQ_ADMIN_EMAIL: 'admin@ons.example', RIWAQ_ADMIN_PASSWORD: PASSWORD, RIWAQ_SHOW_DEV_OTP: '', RIWAQ_ALLOW_DEMO_ADMIN: '',
      RIWAQ_DATA_DIR: '', RIWAQ_UPLOADS_DIR: '', ...environment,
    },
  }).stderr;
  assert.match(start({ RIWAQ_PAYMENT_MODE: 'thawani', RIWAQ_THAWANI_ENCRYPTION_KEY: 'short' }), /RIWAQ_THAWANI_ENCRYPTION_KEY/);
  assert.match(start({ RIWAQ_PAYMENT_MODE: 'external' }), /RIWAQ_PAYMENT_MODE/);
  // Both accepted modes get past this check and stop at the missing data folder.
  for (const RIWAQ_PAYMENT_MODE of ['sandbox', 'thawani']) {
    assert.match(start({ RIWAQ_PAYMENT_MODE, RIWAQ_THAWANI_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') }), /RIWAQ_DATA_DIR/);
  }
});
