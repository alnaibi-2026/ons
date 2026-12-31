import test from 'node:test';
import assert from 'node:assert/strict';
import { approveWaitingServices } from './approve-services.js';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { createRiwaqApp } from '../server.js';
import { readServiceAccount } from '../firebase-push.js';


const PASSWORD = 'TsBirxOlrE2c#7q-Wn';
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
          origin: baseUrl, 'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json', 'x-csrf-token': csrf,
          cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '),
          ...(admin ? { 'x-ons-panel': 'admin' } : {}),
        },
        body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';');
        cookies.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
      }
      if (/^\/api\/provider\/services(\/|$)/.test(route) && response.ok) approveWaitingServices(app);
      // Downloads (a database backup) come back as bytes; everything else is JSON.
      const data = /json/.test(response.headers.get('content-type') || '') ? await response.json()
        : Object.assign(Buffer.from(await response.arrayBuffer()), { headers: response.headers });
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

test('legal documents have public pages that show what the admin saved, escaped', async (t) => {
  const f = await setup(t);
  const empty = await fetch(`${f.baseUrl}/legal/privacy-policy`);
  assert.equal(empty.status, 200);
  assert.match(await empty.text(), /لم تنشر الإدارة هذا المستند بعد/);

  const saved = await f.admin('/api/legal-documents/privacy-policy', {
    sections: [{ heading: 'من نحن <script>', body: 'الجهة المشغلة: شركة أنس\nمسقط\n\nللتواصل: privacy@example.test' }],
  }, 'PUT');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const html = await (await fetch(`${f.baseUrl}/legal/privacy-policy`)).text();
  assert.match(html, /<h1>سياسة الخصوصية<\/h1>/);
  assert.match(html, /<h2>من نحن &lt;script&gt;<\/h2>/);
  assert.match(html, /<p>الجهة المشغلة: شركة أنس<br>مسقط<\/p><p>للتواصل: privacy@example\.test<\/p>/);
  assert.match(html, /آخر تحديث: 2030-01-01/);
  assert.deepEqual((await (await fetch(`${f.baseUrl}/api/legal-documents`)).json()).documents['privacy-policy'].sections[0].heading, 'من نحن <script>');
  assert.equal((await fetch(`${f.baseUrl}/legal/unknown`)).status, 404);

  // The English version is separate; until written, English readers see the Arabic text with a note.
  const fallback = await (await fetch(`${f.baseUrl}/legal/privacy-policy?lang=en`)).text();
  assert.match(fallback, /The English version is not published yet/);
  assert.match(fallback, /<h2>من نحن &lt;script&gt;<\/h2>/);
  assert.equal((await f.admin('/api/legal-documents/privacy-policy', { sections: [{ heading: 'x', body: 'y' }], lang: 'fr' }, 'PUT')).status, 400);
  const english = await f.admin('/api/legal-documents/privacy-policy', {
    lang: 'en', sections: [{ heading: 'Who we are', body: 'Operated by Ons LLC, Muscat.' }],
  }, 'PUT');
  assert.equal(english.status, 200, JSON.stringify(english.body));
  const en = await (await fetch(`${f.baseUrl}/legal/privacy-policy?lang=en`)).text();
  assert.match(en, /<html lang="en" dir="ltr">/);
  assert.match(en, /<h1>Privacy Policy<\/h1>/);
  assert.match(en, /<h2>Who we are<\/h2><p>Operated by Ons LLC, Muscat\.<\/p>/);
  assert.match(en, /href="\/legal\/privacy-policy" lang="ar">العربية/);
  assert.match(await (await fetch(`${f.baseUrl}/legal/privacy-policy`)).text(), /<h2>من نحن &lt;script&gt;<\/h2>/);
  const documents = (await (await fetch(`${f.baseUrl}/api/legal-documents`)).json()).documents;
  assert.equal(documents['privacy-policy'].sections[0].heading, 'من نحن <script>');
  assert.equal(documents['privacy-policy'].sections_en[0].heading, 'Who we are');

  // English written first leaves the Arabic empty, not broken.
  await f.admin('/api/legal-documents/terms', { lang: 'en', sections: [{ heading: 'Definitions', body: 'Terms text' }] }, 'PUT');
  const terms = (await (await fetch(`${f.baseUrl}/api/legal-documents`)).json()).documents.terms;
  assert.deepEqual(terms.sections, []);
  assert.equal(terms.updated_at, '');
  assert.match(await (await fetch(`${f.baseUrl}/legal/terms`)).text(), /لم تنشر الإدارة هذا المستند بعد/);
});

test('password recovery resets once, ends sessions and reveals nothing about accounts', async (t) => {
  const f = await setup(t);
  const email = 'forgot@example.test';
  const customer = await f.register(email, 'customer');
  const guest = f.client();
  const ask = (identifier, purpose = 'reset') => guest('/api/auth/otp/request', { channel: 'email', identifier, purpose });
  const reset = (code, newPassword = 'TsY55oyStYJx#7q') => guest('/api/auth/password/reset', { identifier: email, code, new_password: newPassword });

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
  assert.equal((await guest('/api/auth/login', { email, password: 'TsY55oyStYJx#7q' })).status, 200);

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
  assert.equal((await ask('many@example.test')).body.code, 'otp_daily_limit', 'five codes are also the ceiling for the day');
  f.time.now = new Date(f.time.now.getTime() + 24 * HOUR);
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
  /** What the administrator recorded as transferred back for a booking's Thawani payment, in baisa. */
  const refunded = (id, status = 'paid') => f.app.db.prepare(`SELECT r.amount FROM thawani_refunds r JOIN thawani_sessions s ON s.session_id=r.session_id
    WHERE s.booking_id=? AND s.status=? AND r.status='done'`).get(id, status)?.amount;
  return { ...f, thawani, owner, customer, venue, approved, row, pay, verify, paid, balance, refunded };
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
  for (const name of ['app-venues.js', 'app-content.js', 'app-account.js', 'app-map-picker.js', 'app-legal.js']) vm.runInContext(await read(name), context);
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

test('administrators record a whole refund sent by bank transfer once, and only administrators can', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const { id } = await f.paid('2030-02-10');
  const refund = (request, reference = 'TRF-1001') => request(`/api/bookings/${id}/refund`, { reason: 'اعتذرت القاعة عن الموعد', reference });
  assert.equal((await refund(f.customer.request)).status, 403);
  assert.equal((await refund(f.owner.request)).status, 403);
  assert.equal((await refund(f.admin, '')).body.code, 'refund_reference_required');
  assert.equal(f.row(id).status, 'confirmed', 'a refund without a transfer reference leaves the booking alone');
  const results = await Promise.all([refund(f.admin), refund(f.admin)]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  assert.equal(f.thawani.fetchImpl.refundRequests.length, 0, 'Thawani is never asked to refund');
  assert.equal(f.refunded(id), f.row(id).total * 1000);
  assert.equal(f.row(id).payment_status, 'refunded');
  assert.equal(f.row(id).status, 'cancelled');
  assert.equal(f.row(id).refund_reference, 'TRF-1001');
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE title='حوّلنا المبلغ المسترد إلى حسابك البنكي'").get().n, 1);
  assert.equal((await refund(f.admin)).status, 409);
  assert.equal(await f.balance(), 0);
});

test('customers keep a bank account for refunds, and only administrators see it', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const save = (body, request = f.customer.request) => request('/api/customer/refund-account', body, 'PUT');
  const account = { bank_name: 'بنك مسقط', account_name: 'عميل أنس', account_number: '0301 2345 6789', iban: 'om12 bmct 0000 0001 2345 6789' };
  assert.equal((await f.customer.request('/api/bootstrap')).body.refundAccount, null);
  assert.equal((await save({ ...account, account_number: '12ab' })).body.code, 'invalid_account_number');
  assert.equal((await save({ ...account, iban: 'not an iban' })).body.code, 'invalid_iban');
  assert.equal((await save({ ...account, account_name: '' })).status, 400);
  assert.equal((await save(account, f.owner.request)).status, 403);
  const saved = await save(account);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.refund_account.account_number, '030123456789');
  assert.equal(saved.body.refund_account.iban, 'OM12BMCT0000000123456789');
  assert.equal((await save({ ...account, iban: '' })).body.refund_account.iban, '');
  assert.equal((await f.customer.request('/api/bootstrap')).body.refundAccount.bank_name, 'بنك مسقط');
  assert.equal((await f.owner.request('/api/bootstrap')).body.refundAccounts, undefined);
  const listed = (await f.admin('/api/bootstrap')).body.refundAccounts;
  assert.deepEqual(listed.map((item) => [item.user_id, item.account_name]), [[f.customer.id, 'عميل أنس']]);
});

test('refunds go back by bank transfer: the rental the policy returns, or all of it when the administration cancels', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  f.app.db.prepare("UPDATE venues SET cancellation_policy='deadline',cancellation_days=1 WHERE id=?").run(f.venue.id);
  const refundable = await f.paid('2030-02-10', { deposit: 0, cancellation_policy: 'deadline', cancellation_days: 1 });
  assert.equal((await f.customer.request(`/api/bookings/${refundable.id}/cancel`, {})).status, 200);
  const total = f.row(refundable.id).total;
  assert.equal(f.row(refundable.id).refund_due, total);
  const settle = (reference = 'TRF-2001') => f.admin(`/api/bookings/${refundable.id}/record-refund`, { reference });
  assert.equal((await settle('')).body.code, 'refund_reference_required');
  assert.equal((await settle()).body.status, 'done');
  assert.equal(f.refunded(refundable.id), Math.round(total * 1000));
  assert.equal(f.row(refundable.id).refund_status, 'recorded');
  assert.equal((await settle()).status, 409);
  assert.equal(await f.balance(), 0, 'a returned rental earns the venue nothing');

  f.app.db.prepare("UPDATE venues SET cancellation_policy='non_refundable' WHERE id=?").run(f.venue.id);
  const kept = await f.paid('2030-02-12', { deposit: 0, cancellation_policy: 'non_refundable', cancellation_days: 1 });
  assert.equal((await f.customer.request(`/api/bookings/${kept.id}/cancel`, {})).status, 200);
  assert.deepEqual([f.row(kept.id).refund_due, f.row(kept.id).refund_status], [0, '']);
  const rental = await f.balance();
  assert.ok(rental > 0, 'the venue keeps the non-refundable rental');

  const cancelled = await f.paid('2030-02-11', { deposit: 0, cancellation_policy: 'non_refundable', cancellation_days: 1 });
  assert.equal((await f.admin(`/api/bookings/${cancelled.id}/refund`, { reason: 'تعذر استقبال المناسبة', reference: 'TRF-2002' })).body.status, 'done');
  assert.equal(f.refunded(cancelled.id), cancelled.payment.amount);
  assert.equal(await f.balance(), rental, 'a fully returned booking earns the venue nothing');
  assert.equal(f.thawani.fetchImpl.refundRequests.length, 0);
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
  const refund = () => f.admin('/api/admin/thawani/refund', { session_id: session, reason: 'وصل الدفع بعد الإلغاء', reference: 'TRF-3001' });
  assert.equal((await f.customer.request('/api/admin/thawani/refund', { session_id: session, reason: 'وصل الدفع بعد الإلغاء' })).status, 403);
  assert.equal((await refund()).body.status, 'done');
  assert.equal((await refund()).status, 409);
  assert.equal(payment.refunds.length, 0, 'Thawani is never asked to refund');
  assert.equal(f.refunded(id, 'late'), payment.amount);
  assert.equal(f.row(id).status, 'cancelled');
  assert.equal(f.row(id).payment_status, 'unpaid');
});

test('services are paid through Thawani and refunded by bank transfer, and an owed refund is not a provider balance', async (t) => {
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
  assert.equal((await f.admin(`/api/service-bookings/${first.id}/refund`, { reason: 'إلغاء ضمن المهلة' })).body.code, 'refund_reference_required');
  assert.equal((await f.admin(`/api/service-bookings/${first.id}/refund`, { reason: 'إلغاء ضمن المهلة', reference: 'TRF-4001' })).body.status, 'done');
  assert.equal(row(first.id).payment_status, 'refunded');
  assert.equal(row(first.id).refund_reference, 'TRF-4001');
  assert.equal(f.refunded(first.id), 50_000);
  assert.equal(first.payment.refunds.length, 0);

  const second = await book('2030-02-11');
  assert.equal((await f.admin(`/api/service-bookings/${second.id}/refund`, { reason: 'اعتذر مقدم الخدمة', reference: 'TRF-4002' })).body.status, 'done');
  assert.equal(row(second.id).status, 'cancelled');
  assert.equal((await f.admin(`/api/service-bookings/${second.id}/refund`, { reason: 'اعتذر مقدم الخدمة', reference: 'TRF-4003' })).status, 409);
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
  // Demo logins left switched on are turned off once payments are real, without stopping the site.
  const demos = { RIWAQ_ALLOW_DEMO_ACCOUNTS: 'true', RIWAQ_ALLOW_DEMO_PROVIDER: 'true', RIWAQ_THAWANI_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const live = start({ ...demos, RIWAQ_PAYMENT_MODE: 'thawani' });
  assert.match(live, /RIWAQ_ALLOW_DEMO_ACCOUNTS is ignored/);
  assert.match(live, /RIWAQ_ALLOW_DEMO_PROVIDER is ignored/);
  assert.doesNotMatch(start({ ...demos, RIWAQ_PAYMENT_MODE: 'sandbox' }), /is ignored/);
});

const PAID_TERMS = { deposit: 0, cancellation_policy: 'non_refundable', cancellation_days: 1 };

/** A paid booking on 3 January 2030; `at(hours)` moves the clock relative to its end and runs the due work. */
async function paidSetup(t) {
  const f = await thawaniSetup(t, { live: true });
  f.app.db.prepare("UPDATE venues SET cancellation_policy='non_refundable' WHERE id=?").run(f.venue.id);
  const booking = await f.paid('2030-01-03', PAID_TERMS);
  const end = Date.parse(`2030-01-03T${f.row(booking.id).end}:00+04:00`);
  const at = async (hours) => { f.time.now = new Date(end + hours * HOUR); await f.app.runDueWork(); };
  const told = (userId, title) => f.app.db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND title LIKE ?').get(userId, `${title}%`).n;
  const dues = async () => (await f.admin('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === f.venue.id);
  return { ...f, ...booking, at, told, dues, sent: f.thawani.fetchImpl.refundRequests, booking: () => f.row(booking.id) };
}

test('a customer objection holds the dues, and what the administration grants goes back to the customer', async (t) => {
  const f = await paidSetup(t);
  const object = (request = f.customer.request) => request(`/api/bookings/${f.id}/dispute`, { reason: 'انقطعت الكهرباء ساعة كاملة' });
  const resolve = (body, request = f.admin) => request(`/api/bookings/${f.id}/resolve-dispute`, body);
  await f.at(-20);
  assert.equal((await object()).body.code, 'dispute_too_early');
  await f.at(1);
  const before = await f.dues();
  assert.equal(before.held, before.earned);
  assert.equal(before.remaining, 0);
  const other = await f.register('other@example.test', 'customer');
  assert.equal((await object(other.request)).status, 403);
  assert.equal((await resolve({ amount: 0, reason: 'قرار مبكر' })).body.code, 'dispute_not_open');
  assert.equal((await object()).status, 200);
  assert.equal((await object()).body.code, 'duplicate_dispute');
  await f.at(60);
  assert.equal(f.sent.length, 0, 'nothing goes back without the administrator');
  assert.equal(f.booking().refund_due, 0);
  assert.equal((await f.dues()).remaining, 0);

  const rental = f.booking().total;
  assert.equal((await resolve({ amount: 20, reason: 'انقطاع مثبت' }, f.owner.request)).status, 403);
  assert.equal((await resolve({ amount: rental + 1, reason: 'انقطاع مثبت' })).body.code, 'invalid_dispute_amount');
  assert.equal((await resolve({ amount: 20, reason: 'انقطاع مثبت' })).status, 200);
  await f.at(61);
  assert.equal(f.booking().refund_due, 20);
  assert.equal((await f.admin(`/api/bookings/${f.id}/record-refund`, { reference: 'TRF-7001' })).body.status, 'done');
  assert.equal(f.refunded(f.id), 20_000);
  assert.equal(f.sent.length, 0);
  const after = await f.dues();
  const net = rental - 20 - Number(((rental - 20) * f.booking().commission_rate / 100).toFixed(2));
  assert.equal(after.held, 0);
  assert.equal(after.remaining, Number(net.toFixed(2)));
});

test('objections close after 48 hours and rejecting one releases the full dues', async (t) => {
  const f = await paidSetup(t);
  const second = await f.paid('2030-01-04', PAID_TERMS);
  await f.at(2);
  assert.equal((await f.customer.request(`/api/bookings/${f.id}/dispute`, { reason: 'لم يعجبني مستوى الخدمة' })).status, 200);
  assert.equal((await f.admin(`/api/bookings/${f.id}/resolve-dispute`, { amount: 0, reason: 'لا يوجد ما يثبت' })).status, 200);
  await f.at(47);
  const { earned } = await f.dues();
  await f.at(49);
  const first = await f.dues();
  assert.ok(first.remaining > 0);
  assert.equal(first.remaining, Number((first.earned / 2).toFixed(2)));
  assert.equal(first.earned, earned);
  await f.at(73);
  assert.equal((await f.customer.request(`/api/bookings/${second.id}/dispute`, { reason: 'اعتراض متأخر جدًا' })).body.code, 'dispute_expired');
});

test('a service objection returns part of the price and keeps the booking confirmed', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const provider = await f.register('provider@example.test', 'provider');
  await provider.request('/api/provider/categories', { categories: ['photography'] }, 'PUT');
  const definition = { category: 'photography', name: 'تصوير', description: '', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'non_refundable', cancellation_days: 1 };
  const { service } = (await provider.request('/api/provider/services', { ...definition, active: true })).body;
  await f.admin(`/api/admin/provider-commissions/${provider.id}`, { rate: 10 }, 'PUT');
  const booked = await f.customer.request('/api/service-bookings', { ...definition, service_id: service.id, service_name: service.name, vehicle_type: '', decoration_package: '', date: '2030-01-03' });
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  const route = `/api/service-bookings/${booked.body.id}`;
  assert.equal((await provider.request(`${route}/approve`, {})).status, 200);
  const checkout = await f.customer.request(`${route}/thawani-checkout`, {});
  f.thawani.pay(new URL(checkout.body.url).pathname.split('/').at(-1));
  await f.app.runDueWork();
  f.time.now = new Date('2030-01-03T18:00:00Z');
  const balance = async () => (await f.admin('/api/bootstrap')).body.serviceBalances[0];
  assert.deepEqual([(await balance()).net, (await balance()).held, (await balance()).remaining], [45, 45, 0]);
  assert.equal((await f.customer.request(`${route}/dispute`, { reason: 'تأخر المصور ساعة كاملة' })).status, 200);
  assert.equal((await provider.request(`${route}/resolve-dispute`, { amount: 0, reason: 'رفض' })).status, 403);
  assert.equal((await f.admin(`${route}/resolve-dispute`, { amount: 20, reason: 'تأخير مثبت' })).status, 200);
  assert.equal((await f.admin(`${route}/refund`, { reason: 'تأخير مثبت', reference: 'TRF-8001' })).body.status, 'done');
  assert.equal(f.refunded(booked.body.id), 20_000);
  assert.equal(f.thawani.fetchImpl.refundRequests.length, 0);
  const saved = f.app.db.prepare('SELECT status,payment_status,refund_status,refund_amount FROM service_bookings').get();
  assert.deepEqual({ ...saved }, { status: 'confirmed', payment_status: 'paid', refund_status: 'recorded', refund_amount: 20 });
  assert.equal((await f.admin(`${route}/refund`, { reason: 'محاولة ثانية', reference: 'TRF-8002' })).status, 409);
  f.time.now = new Date('2030-01-05T18:00:00Z');
  assert.deepEqual([(await balance()).net, (await balance()).held, (await balance()).remaining], [27, 0, 27]);
});

test('live dues and reports leave out bookings that were only paid in simulation', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const real = await f.paid('2030-02-10');
  const earned = await f.balance();
  const simulated = await f.approved('2030-02-11');
  f.app.db.prepare("UPDATE bookings SET status='confirmed',payment_status='paid',payment_method='bank_card',provider_reference='TST-1' WHERE id=?").run(simulated);
  f.app.db.prepare(`INSERT INTO payment_attempts(id,booking_id,provider,status,amount,currency,provider_reference,created_at,updated_at)
    VALUES('P-1',?,'bank_card','paid',100,'OMR','TST-1','2030-01-01T07:00:00.000Z','x')`).run(simulated);
  assert.equal(await f.balance(), earned);
  const { totals } = (await f.admin('/api/reports/period?from=2030-01-01&to=2030-01-31')).body;
  assert.deepEqual(totals.payment, { count: 1, amounts: { OMR: f.row(real.id).total } });
  assert.equal(totals.simulated_payment.count, 1);
});

test('open pages learn cheaply whether anything changed for them', async (t) => {
  const f = await thawaniSetup(t);
  const version = async (request) => (await request('/api/changes')).body.version;
  const loaded = (await f.customer.request('/api/bootstrap')).body.version;
  assert.equal(await version(f.customer.request), loaded);
  const stranger = await f.register('stranger@example.test', 'customer');
  const unrelated = await version(stranger.request);
  f.time.now = new Date(f.time.now.getTime() + 60_000);
  await f.approved('2030-02-10');
  assert.notEqual(await version(f.customer.request), loaded);
  assert.equal(await version(stranger.request), unrelated);
  assert.equal((await f.client()('/api/changes')).status, 401);
});

test('the account deletion page explains self-service deletion in Arabic and English', async (t) => {
  const f = await setup(t);
  const ar = await fetch(`${f.baseUrl}/delete-account`);
  assert.equal(ar.status, 200);
  const arabic = await ar.text();
  assert.match(arabic, /<html lang="ar" dir="rtl">/);
  assert.match(arabic, /حذف الحساب/);
  assert.match(arabic, /ما الذي يُحتفظ به/);
  const english = await (await fetch(`${f.baseUrl}/delete-account?lang=en`)).text();
  assert.match(english, /<html lang="en" dir="ltr">/);
  assert.match(english, /What is deleted/);
});

test('governorate and occasion pages list only published venues, and empty pages stay out of search', async (t) => {
  const f = await setup(t);
  const venue = f.app.db.prepare("SELECT id FROM venues WHERE status='active' AND governorate='محافظة ظفار' LIMIT 1").get();
  f.app.db.prepare("UPDATE venues SET name=?,area='حي سري' WHERE id=?").run('حديقة <b>"خاصة"</b>', venue.id);
  const page = await fetch(`${f.baseUrl}/halls/dhofar`);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, /<title>قاعات ومناسبات في ظفار \| /);
  assert.ok(html.includes(`href="${f.baseUrl}/venues/${venue.id}"`));
  assert.ok(html.includes('حديقة &lt;b&gt;&quot;خاصة&quot;&lt;/b&gt;'));
  assert.doesNotMatch(html, /حي سري|<b>"خاصة"/);
  assert.doesNotMatch(html, /noindex/);
  const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)[1]);
  assert.equal(data[0]['@type'], 'BreadcrumbList');
  assert.equal(data[1].itemListElement[0].url, `${f.baseUrl}/venues/${venue.id}`);

  // Muscat weddings lists Muscat venues only.
  const muscat = await (await fetch(`${f.baseUrl}/halls/muscat/weddings`)).text();
  assert.match(muscat, /قاعات أفراح في مسقط/);
  assert.ok(!muscat.includes(`/venues/${venue.id}"`));

  for (const missing of ['/halls/nowhere', '/halls/weddings/muscat', '/halls/muscat/nothing']) {
    assert.equal((await fetch(`${f.baseUrl}${missing}`)).status, 404, missing);
  }
  let sitemap = await (await fetch(`${f.baseUrl}/sitemap.xml`)).text();
  assert.ok(sitemap.includes('/halls/dhofar</loc>'));
  assert.ok(!sitemap.includes('/halls/wusta</loc>'));

  // Once the only Dhofar venue is hidden, the page says so, is not indexed and leaves the sitemap.
  f.app.db.prepare("UPDATE venues SET status='inactive' WHERE governorate='محافظة ظفار'").run();
  const empty = await (await fetch(`${f.baseUrl}/halls/dhofar`)).text();
  assert.match(empty, /<meta name="robots" content="noindex, follow">/);
  assert.ok(!empty.includes(venue.id));
  sitemap = await (await fetch(`${f.baseUrl}/sitemap.xml`)).text();
  assert.ok(!sitemap.includes('/halls/dhofar'));
});

test('administrators manage questions, blog posts and home highlights shown on public pages', async (t) => {
  const f = await setup(t);
  const guest = (await f.register('reader@example.test', 'customer')).request;
  // Starter questions and highlights exist on a new database.
  const starter = (await f.admin('/api/bootstrap', undefined, 'GET')).body;
  assert.ok(starter.faqs.length >= 3);
  assert.equal(starter.homeHighlights.length, 4);
  let faqPage = await fetch(`${f.baseUrl}/faq`);
  assert.equal(faqPage.status, 200);
  let faqHtml = await faqPage.text();
  assert.match(faqHtml, /"@type":"FAQPage"/);
  assert.doesNotMatch(faqHtml, /noindex/);

  const added = await f.admin('/api/admin/faqs', { category: 'owners', question: 'هل أدفع رسومًا <b>للتسجيل</b>؟', answer: 'تظهر الرسوم في صفحة الباقات قبل أي دفع.' });
  assert.equal(added.status, 201);
  assert.equal((await f.admin('/api/admin/faqs', { category: 'nope', question: 'سؤال طويل بما يكفي', answer: 'جواب طويل بما يكفي' })).status, 400);
  assert.equal((await f.admin(`/api/admin/faqs/${added.body.id}/move`, { direction: 'up' })).status, 200);
  faqHtml = await (await fetch(`${f.baseUrl}/faq`)).text();
  assert.ok(faqHtml.includes('هل أدفع رسومًا &lt;b&gt;للتسجيل&lt;/b&gt;؟'));
  assert.equal((await f.admin(`/api/admin/faqs/${added.body.id}`, { category: 'owners', question: 'هل أدفع رسومًا للتسجيل؟', answer: 'نعم، تظهر في صفحة الباقات.', active: false }, 'PATCH')).status, 200);
  assert.ok(!(await (await fetch(`${f.baseUrl}/faq`)).text()).includes('هل أدفع رسومًا للتسجيل؟'));
  assert.ok(!(await guest('/api/bootstrap', undefined, 'GET')).body.faqs?.some((item) => item.id === added.body.id));

  // Customers cannot write content.
  assert.equal((await guest('/api/admin/blog', { title: 'عنوان مقال تجريبي', body: 'x'.repeat(40) })).status, 403);

  // A draft stays hidden; publishing shows it on /blog and in the sitemap.
  const body = '## اختر الموعد مبكرًا\n\nاحجز قبل موسم الأعراس بثلاثة أشهر.\n\n- قارن الباقات\n- راجع سياسة الإلغاء\n\n<script>alert(1)</script>';
  const draft = await f.admin('/api/admin/blog', { title: 'كيف تختار قاعة الأفراح المناسبة؟', excerpt: 'خطوات بسيطة قبل الحجز.', body });
  assert.equal(draft.status, 201);
  assert.equal(draft.body.post.status, 'draft');
  assert.equal(draft.body.post.slug, 'كيف-تختار-قاعة-الأفراح-المناسبة');
  const path = `/blog/${encodeURIComponent(draft.body.post.slug)}`;
  assert.equal((await fetch(`${f.baseUrl}${path}`)).status, 404);
  assert.match(await (await fetch(`${f.baseUrl}/blog`)).text(), /noindex/);

  const published = await f.admin(`/api/admin/blog/${draft.body.post.id}`, { title: 'كيف تختار قاعة الأفراح المناسبة؟', excerpt: 'خطوات بسيطة قبل الحجز.', body, status: 'published' }, 'PATCH');
  assert.equal(published.body.post.status, 'published');
  assert.ok(published.body.post.published_at);
  const page = await fetch(`${f.baseUrl}${path}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<h2>اختر الموعد مبكرًا<\/h2>/);
  assert.match(html, /<li>قارن الباقات<\/li>/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /"@type":"BlogPosting"/);
  const api = await guest(`/api/blog/${encodeURIComponent(draft.body.post.slug)}`, undefined, 'GET');
  assert.equal(api.status, 200);
  assert.equal(api.body.post.title, 'كيف تختار قاعة الأفراح المناسبة؟');
  // A second post with the same title gets its own link.
  const twin = await f.admin('/api/admin/blog', { title: 'كيف تختار قاعة الأفراح المناسبة؟', body, status: 'published' });
  assert.equal(twin.body.post.slug, 'كيف-تختار-قاعة-الأفراح-المناسبة-2');
  const sitemap = await (await fetch(`${f.baseUrl}/sitemap.xml`)).text();
  assert.ok(sitemap.includes(`${path}</loc>`));
  assert.ok(sitemap.includes('/faq</loc>'));
  assert.equal((await f.admin(`/api/admin/blog/${twin.body.post.id}`, undefined, 'DELETE')).status, 200);
  assert.equal((await fetch(`${f.baseUrl}/blog/${encodeURIComponent(twin.body.post.slug)}`)).status, 404);

  // Home highlights are replaced as a whole.
  assert.equal((await f.admin('/api/admin/home-highlights', { items: [] }, 'PUT')).status, 400);
  assert.equal((await f.admin('/api/admin/home-highlights', { items: [{ icon: 'rocket', title: 'سريع', text: 'وصف قصير' }] }, 'PUT')).status, 400);
  const saved = await f.admin('/api/admin/home-highlights', { items: [{ icon: 'star', title: 'قاعات موثوقة', text: 'كل قاعة تراجعها الإدارة قبل نشرها.' }] }, 'PUT');
  assert.equal(saved.status, 200);
  assert.deepEqual((await guest('/api/bootstrap', undefined, 'GET')).body.homeHighlights.map((item) => item.title), ['قاعات موثوقة']);
});

test('questions, help articles and home highlights carry an English version that the starter content fills in', async (t) => {
  const f = await setup(t);
  const guest = async () => (await (await fetch(`${f.baseUrl}/api/bootstrap`, { headers: { 'x-ons-guest': '1' } })).json());
  const start = await guest();
  assert.equal(start.faqs.find((item) => item.question === 'كيف أحجز قاعة عبر أنس؟').question_en, 'How do I book a venue on Ons?');
  assert.equal(start.homeHighlights.find((item) => item.title === 'دفع آمن وموثّق').title_en, 'Secure, documented payment');
  assert.equal(start.helpArticles.find((item) => item.question === 'كيف أنشئ حسابًا في أنس؟').question_en, 'How do I create an Ons account?');

  const faq = await f.admin('/api/admin/faqs', { category: 'general', question: 'هل يوجد تطبيق للهاتف؟', answer: 'نعم، لأندرويد وآيفون.', question_en: 'Is there a phone app?', answer_en: 'Yes, for Android and iPhone.' });
  assert.equal(faq.status, 201, JSON.stringify(faq.body));
  assert.equal((await guest()).faqs.find((item) => item.id === faq.body.id).answer_en, 'Yes, for Android and iPhone.');
  assert.equal((await f.admin('/api/admin/faqs', { category: 'general', question: 'سؤال بنصف ترجمة؟', answer: 'جواب عربي كامل.', question_en: 'Half translated?' })).status, 400,
    'an English question needs its English answer');
  await f.admin(`/api/admin/faqs/${faq.body.id}`, { category: 'general', question: 'هل يوجد تطبيق للهاتف؟', answer: 'نعم، لأندرويد وآيفون.' }, 'PATCH');
  assert.equal((await guest()).faqs.find((item) => item.id === faq.body.id).question_en, '', 'clearing the English leaves Arabic only');

  const article = await f.admin('/api/admin/help-articles', { topic: 'start', question: 'كيف أغيّر لغة التطبيق؟', answer: 'من الإعدادات اختر اللغة.', question_en: 'How do I change the app language?', answer_en: 'Choose the language in Settings.', audience: ['visitor'] });
  assert.equal(article.status, 201, JSON.stringify(article.body));
  assert.equal((await guest()).helpArticles.find((item) => item.id === article.body.id).answer_en, 'Choose the language in Settings.');
  assert.equal((await f.admin('/api/admin/help-articles', { topic: 'start', question: 'سؤال بنصف ترجمة؟', answer: 'جواب عربي كامل.', answer_en: 'Only the answer.', audience: ['visitor'] })).status, 400);

  assert.equal((await f.admin('/api/admin/home-highlights', { items: [{ icon: 'star', title: 'قاعات موثوقة', text: 'كل قاعة تراجعها الإدارة.', title_en: 'Trusted venues' }] }, 'PUT')).status, 400);
  assert.equal((await f.admin('/api/admin/home-highlights', { items: [{ icon: 'star', title: 'قاعات موثوقة', text: 'كل قاعة تراجعها الإدارة.', title_en: 'Trusted venues', text_en: 'The administration reviews every venue.' }] }, 'PUT')).status, 200);
  assert.deepEqual((await guest()).homeHighlights.map((item) => [item.title_en, item.text_en]), [['Trusted venues', 'The administration reviews every venue.']]);
});

test('an older database gains the English columns, and only starter content the admin left untouched is translated', async () => {
  const { ensureSiteContentSchema } = await import('../site-content.js');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE faqs (id TEXT PRIMARY KEY, category TEXT NOT NULL DEFAULT 'general', question TEXT NOT NULL, answer TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE home_highlights (id TEXT PRIMARY KEY, icon TEXT NOT NULL DEFAULT 'check', title TEXT NOT NULL, text TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0);`);
  const now = '2026-01-01T00:00:00Z';
  db.prepare('INSERT INTO faqs(id,category,question,answer,created_at,updated_at) VALUES(?,?,?,?,?,?)')
    .run('FAQ-kept', 'booking', 'هل يمكنني إلغاء الحجز؟', 'يعتمد الإلغاء على سياسة القاعة الظاهرة في صفحتها قبل الحجز. تجد زر الإلغاء في «حجوزاتي» إذا كان الحجز ما زال ضمن المدة المسموحة.', now, now);
  db.prepare('INSERT INTO faqs(id,category,question,answer,created_at,updated_at) VALUES(?,?,?,?,?,?)')
    .run('FAQ-edited', 'booking', 'ما طرق الدفع المتاحة؟', 'جواب كتبه المدير بنفسه.', now, now);
  db.prepare('INSERT INTO home_highlights(id,icon,title,text) VALUES(?,?,?,?)')
    .run('HL-kept', 'star', 'تقييمات من حجوزات حقيقية', 'لا يقيّم القاعة إلا عميل حجزها وانتهت مناسبته فيها.');
  ensureSiteContentSchema(db);
  ensureSiteContentSchema(db);
  assert.equal(db.prepare("SELECT question_en FROM faqs WHERE id='FAQ-kept'").get().question_en, 'Can I cancel my booking?');
  assert.equal(db.prepare("SELECT question_en FROM faqs WHERE id='FAQ-edited'").get().question_en, '', 'an answer the admin rewrote is not given the starter English');
  assert.equal(db.prepare("SELECT title_en FROM home_highlights WHERE id='HL-kept'").get().title_en, 'Reviews from real bookings');
  db.close();
});

test('the facilities catalog is created once, and old spellings on venues and pending edits become the catalog names', async () => {
  const { ensureFacilitiesSchema } = await import('../venue-facilities.js');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE venues (id TEXT PRIMARY KEY, features TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE venue_edit_drafts (venue_id TEXT PRIMARY KEY, draft_json TEXT NOT NULL);`);
  db.prepare('INSERT INTO venues(id,features) VALUES(?,?)').run('v1', JSON.stringify(['حمام', 'صالة', 'غرفة تجهيز', 'دورات مياه', 'ركن خاص']));
  db.prepare('INSERT INTO venue_edit_drafts(venue_id,draft_json) VALUES(?,?)').run('v1', JSON.stringify({ fields: { features: ['مواقف', 'تجهيزات صوتية'] } }));
  ensureFacilitiesSchema(db);
  assert.deepEqual(JSON.parse(db.prepare("SELECT features FROM venues WHERE id='v1'").get().features),
    ['دورات مياه', 'صالة استقبال', 'غرفة تجهيز العروس', 'ركن خاص'], 'duplicates merge and unknown names stay');
  assert.deepEqual(JSON.parse(db.prepare("SELECT draft_json FROM venue_edit_drafts WHERE venue_id='v1'").get().draft_json).fields.features, ['مواقف سيارات', 'نظام صوتي']);
  // Later starts leave the admin's choices alone: a name they set back is not converted again.
  db.prepare("UPDATE venues SET features=? WHERE id='v1'").run(JSON.stringify(['حمام']));
  db.prepare("UPDATE facilities SET active=1 WHERE name='تصوير'").run();
  ensureFacilitiesSchema(db);
  assert.deepEqual(JSON.parse(db.prepare("SELECT features FROM venues WHERE id='v1'").get().features), ['حمام']);
  assert.equal(db.prepare("SELECT active FROM facilities WHERE name='تصوير'").get().active, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM facilities').get().count, 52);
  db.close();
});

test('the payout hold is set by the administrator, and one bank batch records every transfer or none', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const settings = (body) => f.admin('/api/admin/settings', body, 'PUT');
  assert.equal((await settings({ payout_hold_days: 1 })).status, 400, 'never shorter than the objection window');
  assert.equal((await settings({ payout_hold_days: 61 })).status, 400);
  assert.equal((await settings({ payout_debit_account: '12ab' })).status, 400);
  assert.equal((await settings({ payout_narration: 'تحويل' })).status, 400, 'banks take Latin transfer details');
  assert.equal((await f.owner.request('/api/admin/settings', { payout_hold_days: 10 }, 'PUT')).status, 403);
  assert.equal((await settings({ payout_hold_days: 10, payout_debit_account: '0301 2345 6789', payout_debit_name: 'Ons Platform', payout_narration: 'Ons payout Dec' })).status, 200);
  const saved = (await f.admin('/api/bootstrap')).body.platformSettings;
  assert.deepEqual([saved.payout_hold_days, saved.payout_debit_account, saved.payout_narration], [10, '030123456789', 'Ons payout Dec']);
  assert.equal((await f.owner.request('/api/bootstrap')).body.payoutHoldDays, 10);
  assert.equal((await f.owner.request('/api/bootstrap')).body.platformSettings, undefined, 'the debit account stays with administrators');

  f.app.db.prepare("UPDATE venues SET bank_name='بنك مسقط',bank_account_name='Venue Owner',bank_iban='OM810270000000123456789' WHERE id=?").run(f.venue.id);
  const { id } = await f.paid('2030-01-03');
  const end = Date.parse(`2030-01-03T${f.row(id).end}:00+04:00`);
  const dues = async () => (await f.admin('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === f.venue.id);
  f.time.now = new Date(end + 3 * 24 * HOUR);
  const held = await dues();
  assert.equal(held.remaining, 0, 'still inside the ten-day hold');
  assert.ok(held.held > 0);
  assert.equal((await settings({ payout_hold_days: 2 })).status, 200);
  const open = await dues();
  assert.ok(open.remaining > 0, 'after two days the dues can be paid');
  assert.equal(open.held, 0);

  const batch = (items, reference = 'BM-BATCH-1') => f.admin('/api/admin/payout-batch', { reference, transfer_date: '2030-01-05', items });
  assert.equal((await f.owner.request('/api/admin/payout-batch', { reference: 'X1', transfer_date: '2030-01-05', items: [] })).status, 403);
  assert.equal((await batch([])).body.code, 'invalid_payout_batch');
  assert.equal((await batch([{ kind: 'venue', id: f.venue.id, amount: open.remaining }, { kind: 'venue', id: f.venue.id, amount: 1 }])).body.code, 'invalid_payout_batch');
  const tooMuch = await batch([{ kind: 'venue', id: f.venue.id, amount: open.remaining + 1 }]);
  assert.equal(tooMuch.body.code, 'payout_amount_exceeds_balance');
  assert.equal((await batch([{ kind: 'venue', id: f.venue.id, amount: open.remaining }, { kind: 'provider', id: 'missing-provider', amount: 5 }])).status, 404);
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM owner_payouts').get().n, 0, 'a failed batch records nothing');

  const recorded = await batch([{ kind: 'venue', id: f.venue.id, amount: open.remaining }]);
  assert.equal(recorded.status, 201, JSON.stringify(recorded.body));
  assert.deepEqual(recorded.body, { count: 1, total: open.remaining });
  assert.equal((await dues()).remaining, 0);
  assert.equal(f.app.db.prepare("SELECT reference FROM owner_payouts").get().reference, 'BM-BATCH-1');
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND title='سُجل تحويل مستحقاتك'").get(f.owner.id).n, 1);
  assert.equal((await batch([{ kind: 'venue', id: f.venue.id, amount: 1 }], 'BM-BATCH-2')).body.code, 'payout_amount_exceeds_balance');
});

test('an owner\'s new bank account waits for the administrator before payouts use it', async (t) => {
  const f = await setup(t);
  const owner = await f.register('owner@example.test', 'owner');
  const customer = await f.register('customer@example.test', 'customer');
  const venue = f.app.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 1").get();
  f.app.db.prepare("UPDATE venues SET owner_id=?,bank_name='بنك ظفار',bank_account_name='Old Holder',bank_iban='OM12TEST000000000000000001',bank_account_number='111111111' WHERE id=?")
    .run(owner.id, venue.id);
  const balanceRow = async () => (await f.admin('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venue.id);
  const change = { bank_name: 'بنك مسقط', bank_account_name: 'New Holder', bank_iban: 'OM12BMCT0000000123456789', bank_account_number: '0301 2345 6789' };
  assert.equal((await owner.request(`/api/venues/${venue.id}`, { ...change, bank_account_number: '12ab' }, 'PATCH')).body.code, 'invalid_account_number');
  const staged = await owner.request(`/api/venues/${venue.id}`, change, 'PATCH');
  assert.equal(staged.status, 200, JSON.stringify(staged.body));
  assert.equal(staged.body.venue.bank_account_number, '030123456789');
  assert.equal((await balanceRow()).bank_account_number, '111111111', 'payouts keep the approved account');
  assert.equal((await balanceRow()).bank_name, 'بنك ظفار');
  assert.equal((await owner.request(`/api/venues/${venue.id}/edit/submit`, { revision: staged.body.edit_revision })).status, 200);
  const adminId = f.app.db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get().id;
  const titles = (id) => f.app.db.prepare('SELECT title FROM notifications WHERE user_id=?').all(id).map((item) => item.title);
  assert.ok(titles(adminId).includes('تغيير الحساب البنكي لقاعة للمراجعة'));
  const pending = f.app.db.prepare('SELECT revision FROM venue_edit_drafts WHERE venue_id=?').get(venue.id);
  assert.equal((await f.admin(`/api/venues/${venue.id}/edit/approve`, { revision: pending.revision })).status, 200);
  const approved = await balanceRow();
  assert.deepEqual([approved.bank_name, approved.bank_account_name, approved.bank_account_number], ['بنك مسقط', 'New Holder', '030123456789']);
  assert.ok(titles(owner.id).includes('تم اعتماد تعديلات القاعة وحسابها البنكي'));
  const seen = (await customer.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.equal(seen.bank_account_number, undefined);
});

test('a provider\'s new payout account waits for the administrator, who can also edit it', async (t) => {
  const f = await setup(t);
  const provider = await f.register('provider@example.test', 'provider');
  const other = await f.register('provider2@example.test', 'provider');
  const route = '/api/provider/payout-account';
  assert.equal((await provider.request(route)).body.code, 'provider_application_missing');
  f.app.db.prepare(`INSERT INTO provider_applications(id,user_id,provider_full_name,phone,service_type,bank_name,bank_account_number,
    bank_alias,bank_iban,account_holder_english,has_commercial_record,status,created_at)
    VALUES('PA-1',?,'مقدم','91234567','photography','بنك ظفار','222222222','alias','','Old Holder',0,'approved','2030-01-01')`).run(provider.id);
  const current = () => ({ ...f.app.db.prepare('SELECT bank_name,bank_account_number,account_holder_english FROM provider_applications WHERE user_id=?').get(provider.id) });
  const account = { bank_name: 'بنك مسقط', account_name: 'New Holder', account_number: '0301 2345 6789', iban: '' };
  assert.equal((await provider.request(route, { ...account, account_number: 'x1' }, 'PUT')).body.code, 'invalid_account_number');
  assert.equal((await provider.request(route, { bank_name: 'بنك ظفار', account_name: 'Old Holder', account_number: '222222222' }, 'PUT')).body.code, 'payout_account_unchanged');
  assert.equal((await other.request(route, account, 'PUT')).status, 409);
  const asked = await provider.request(route, account, 'PUT');
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  assert.equal(asked.body.request.account_number, '030123456789');
  assert.equal(current().bank_name, 'بنك ظفار', 'nothing changes before approval');
  assert.equal((await provider.request(route, { ...account, account_number: '0301234567890' }, 'PUT')).status, 200);
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM payout_account_requests WHERE status='pending'").get().n, 1, 'a new request replaces the old one');
  const listed = (await f.admin('/api/bootstrap')).body.payoutAccountRequests;
  assert.deepEqual(listed.map((item) => [item.user_id, item.account_number, item.current_account_number]), [[provider.id, '0301234567890', '222222222']]);
  assert.equal((await provider.request('/api/bootstrap')).body.payoutAccountRequests, undefined);
  const review = (action, body = {}, request = f.admin) => request(`/api/admin/payout-account-requests/${listed[0].id}/${action}`, body);
  assert.equal((await review('approve', {}, provider.request)).status, 403);
  assert.equal((await review('reject')).status, 400, 'a rejection needs a reason');
  assert.equal((await review('approve')).status, 200);
  assert.deepEqual(current(), { bank_name: 'بنك مسقط', bank_account_number: '0301234567890', account_holder_english: 'New Holder' });
  assert.equal((await review('approve')).status, 409);
  const boot = (await provider.request('/api/bootstrap')).body;
  assert.equal(boot.payoutAccount.account_number, '0301234567890');
  assert.equal(boot.payoutAccountRequest, null);
  assert.equal(boot.payoutAccountLast.status, 'approved');

  await provider.request(route, { ...account, bank_name: 'بنك صحار' }, 'PUT');
  const second = (await f.admin('/api/bootstrap')).body.payoutAccountRequests[0];
  assert.equal((await f.admin(`/api/admin/payout-account-requests/${second.id}/reject`, { reason: 'الاسم لا يطابق' })).status, 200);
  assert.equal(current().bank_name, 'بنك مسقط');
  assert.equal((await provider.request('/api/bootstrap')).body.payoutAccountLast.reason, 'الاسم لا يطابق');

  await provider.request(route, { ...account, bank_name: 'بنك صحار' }, 'PUT');
  assert.equal((await provider.request(route, undefined, 'DELETE')).body.request, null);
  const edited = await f.admin(`/api/admin/provider-payout-account/${provider.id}`, { ...account, account_name: 'Admin Fixed' }, 'PUT');
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.equal(current().account_holder_english, 'Admin Fixed');
  assert.equal((await provider.request(`/api/admin/provider-payout-account/${provider.id}`, account, 'PUT')).status, 403);
});

/** A Firebase project for tests: every message it is asked to send is kept in `sent`. */
function fakeFirebase(sent) {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = privateKey.export({ type: 'pkcs8', format: 'pem' });
  return {
    firebaseServiceAccount: JSON.stringify({ type: 'service_account', project_id: 'ons-test', client_email: 'push@ons-test.iam.gserviceaccount.com', private_key: key }),
    firebaseFetch: async (url, request) => {
      if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'google-access', expires_in: 3600 });
      sent.push(JSON.parse(request.body).message);
      return Response.json({ name: 'projects/ons-test/messages/1' });
    },
  };
}
/** Each test device token names its account, so a sent message shows who it reached. */
const deviceToken = (id) => `tok_${id}_${'x'.repeat(30)}`;
const tokenOwner = (token) => token.slice(4, token.lastIndexOf('_'));

test('phone notifications reach only accounts that keep them on, and the administrator can send one to a group', async (t) => {
  const pushes = [];
  const f = await setup(t, fakeFirebase(pushes));
  const customer = await f.register('customer@example.test', 'customer');
  const quiet = await f.register('quiet@example.test', 'customer');
  const owner = await f.register('owner@example.test', 'owner');
  for (const who of [customer, quiet, owner]) {
    assert.equal((await who.request('/api/account/push/devices', { token: deviceToken(who.id), platform: 'android' })).status, 200);
  }
  assert.equal((await customer.request('/api/bootstrap')).body.user.push_enabled, true);
  assert.equal((await quiet.request('/api/account/push', { enabled: 'no' }, 'PUT')).body.code, 'invalid_push_setting');
  assert.equal((await quiet.request('/api/account/push', { enabled: false }, 'PUT')).body.push_enabled, false);
  assert.equal((await quiet.request('/api/bootstrap')).body.user.push_enabled, false);
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 50); });
  const reached = (from) => new Set(pushes.slice(from).map((message) => tokenOwner(message.token)));

  const send = (body, request = f.admin) => request('/api/admin/push/broadcast', body);
  assert.equal((await send({ title: 'عرض', message: 'خصم', audience: 'customers' }, customer.request)).status, 403);
  assert.equal((await send({ title: 'عرض', message: 'خصم', audience: 'nobody' })).body.code, 'invalid_audience');
  assert.equal((await send({ title: '', message: 'خصم', audience: 'customers' })).status, 400);
  let from = pushes.length;
  const sent = await send({ title: 'عرض الشتاء', message: 'خصم على حجوزات ديسمبر', audience: 'customers' });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  await settle();
  const customerIds = f.app.db.prepare("SELECT id FROM users WHERE role='customer' AND active=1 AND push_enabled=1").all().map((item) => item.id);
  assert.equal(sent.body.recipients, customerIds.length);
  assert.deepEqual(reached(from), new Set([customer.id]), 'an account that turned notifications off is skipped, and so are owners');
  assert.equal(pushes.at(-1).notification.title, 'عرض الشتاء');
  const inbox = (await customer.request('/api/bootstrap')).body.notifications.map((item) => item.title);
  assert.ok(inbox.includes('عرض الشتاء'), 'it also lands in the in-app notifications');
  assert.equal((await send({ title: 'عرض الشتاء', message: 'خصم على حجوزات ديسمبر', audience: 'customers' })).body.code, 'duplicate_broadcast');
  const admin = (await f.admin('/api/bootstrap')).body.pushAdmin;
  assert.equal(admin.configured, true);
  assert.equal(admin.broadcasts[0].status, 'sent');
  assert.equal(admin.audiences.customers, customerIds.length);

  from = pushes.length;
  const chosen = await send({ title: 'تنبيه', message: 'حدّث بيانات القاعة', user_ids: [owner.id, quiet.id] });
  assert.deepEqual([chosen.body.recipients, chosen.body.left_out], [1, 1]);
  await settle();
  assert.deepEqual(reached(from), new Set([owner.id]));

  // Everyday notices (bookings, approvals, payouts) follow the same choice.
  const provider = await f.register('provider@example.test', 'provider');
  await provider.request('/api/account/push/devices', { token: deviceToken(provider.id), platform: 'web', device: 'Chrome' });
  f.app.db.prepare(`INSERT INTO provider_applications(id,user_id,provider_full_name,phone,service_type,bank_name,bank_account_number,
    bank_alias,bank_iban,account_holder_english,has_commercial_record,status,created_at)
    VALUES('PA-1',?,'مقدم','91234567','photography','بنك ظفار','222222222','alias','','Holder',0,'approved','2030-01-01')`).run(provider.id);
  const notify = async (number) => {
    const before = pushes.length;
    assert.equal((await f.admin(`/api/admin/provider-payout-account/${provider.id}`,
      { bank_name: 'بنك مسقط', account_name: 'Holder', account_number: number }, 'PUT')).status, 200);
    await settle();
    return pushes.slice(before).filter((message) => tokenOwner(message.token) === provider.id).length;
  };
  assert.equal(await notify('333333333'), 1);
  await provider.request('/api/account/push', { enabled: false }, 'PUT');
  assert.equal(await notify('444444444'), 0);
  assert.ok((await provider.request('/api/bootstrap')).body.notifications.length > 1, 'the in-app notice is still kept');
});

test('the administrator is told when phone notifications are not set up', async (t) => {
  const f = await setup(t);
  assert.equal((await f.admin('/api/admin/push/broadcast', { title: 'عرض', message: 'خصم', audience: 'all' })).body.code, 'push_not_configured');
  assert.equal((await f.admin('/api/bootstrap')).body.pushAdmin.configured, false);
});

test('wedding car services need the car and the decoration package, from the provider or the administrator', async (t) => {
  const f = await setup(t);
  const provider = await f.register('cars@example.test', 'provider');
  assert.equal((await provider.request('/api/provider/categories', { categories: ['wedding_cars'] }, 'PUT')).status, 200);
  const service = { category: 'wedding_cars', name: 'سيارة العرس', description: '', price: 120, start: '17:00', end: '22:00', cancellation_policy: 'non_refundable', cancellation_days: 1, active: true };
  const missing = await f.admin(`/api/admin/providers/${provider.id}/services`, service);
  assert.equal(missing.body.code, 'vehicle_details_required');
  assert.match(missing.body.error, /نوع السيارة وباقة الزينة/);
  assert.equal((await provider.request('/api/provider/services', service)).body.code, 'vehicle_details_required');
  const saved = await f.admin(`/api/admin/providers/${provider.id}/services`, { ...service, vehicle_type: 'مرسيدس', decoration_package: 'ورد أبيض' });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  const id = f.app.db.prepare("SELECT id FROM provider_services WHERE name='سيارة العرس'").get().id;
  const edited = await f.admin(`/api/admin/providers/${provider.id}/services/${id}`, { ...service, price: 150 }, 'PATCH');
  assert.equal(edited.status, 200, 'an edit keeps the saved car details');
});

test('customers see each provider with an introduction, the governorates served and approved reviews', async (t) => {
  const f = await setup(t);
  const provider = await f.register('studio@example.test', 'provider');
  const customer = await f.register('customer@example.test', 'customer');
  assert.equal((await provider.request('/api/provider/categories', { categories: ['photography'] }, 'PUT')).status, 200);
  const service = { category: 'photography', name: 'تصوير الحفل', description: '', price: 80, start: '17:00', end: '20:00', cancellation_policy: 'non_refundable', cancellation_days: 1, active: true };
  assert.equal((await f.admin(`/api/admin/providers/${provider.id}/services`, service)).status, 201);
  const save = (body, request = provider.request) => request('/api/provider/profile', body, 'PUT');
  assert.equal((await save({ bio: 'x', governorates: ['المريخ'] })).body.code, 'invalid_governorate');
  assert.equal((await save({ bio: 'x'.repeat(601), governorates: [] })).status, 400);
  assert.equal((await save({ bio: 'x', governorates: [] }, customer.request)).status, 403);
  const saved = await save({ bio: 'مصور حفلات منذ عشر سنوات', governorates: ['محافظة ظفار', 'محافظة مسقط', 'محافظة مسقط'] });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.profile.governorates, ['محافظة مسقط', 'محافظة ظفار']);
  assert.equal((await provider.request('/api/bootstrap')).body.providerProfile.bio, 'مصور حفلات منذ عشر سنوات');

  const db = f.app.db;
  const serviceId = db.prepare('SELECT id FROM provider_services WHERE provider_id=?').get(provider.id).id;
  for (const [id, status, rating, date] of [['SB-1', 'approved', 5, '2030-01-02'], ['SB-2', 'pending', 1, '2030-01-05']]) {
    db.prepare(`INSERT INTO service_bookings(id,service_id,provider_id,customer_id,service_name,category,date,price,commission_rate,start,end,status,payment_status,
      cancellation_policy,cancellation_days,created_at,updated_at) VALUES(?,?,?,?,?,'photography',?,?,10,?,?,'confirmed','paid','non_refundable',1,?,?)`)
      .run(id, serviceId, provider.id, customer.id, 'تصوير الحفل', date, 80, '17:00', '20:00', '2030-01-01', '2030-01-01');
    db.prepare("INSERT INTO service_reviews(booking_id,rating,message,status,created_at) VALUES(?,?,?,?,'2030-01-03')").run(id, rating, `رأي ${id}`, status);
  }
  const boot = (await customer.request('/api/bootstrap')).body;
  const listed = boot.serviceProviders.find((item) => item.id === provider.id);
  assert.deepEqual([listed.bio, listed.governorates, listed.rating, listed.reviews, listed.bookings_count],
    ['مصور حفلات منذ عشر سنوات', ['محافظة مسقط', 'محافظة ظفار'], 5, 1, 2]);
  const reviews = boot.serviceReviews.filter((item) => item.provider_id === provider.id);
  assert.deepEqual(reviews.map((item) => item.message), ['رأي SB-1'], 'only approved reviews are shown');
  assert.equal(reviews[0].customer, 'حساب', 'only the first name of the customer');
  assert.equal((await provider.request('/api/bootstrap')).body.serviceProviders, undefined);
});

test('the administrator sees why a phone notification did not arrive, and which devices an account has', async (t) => {
  const pushes = [];
  const f = await setup(t, fakeFirebase(pushes));
  const customer = await f.register('phone@example.test', 'customer');
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 50); });
  const send = () => f.admin('/api/admin/push/broadcast', { title: `تجربة ${Math.random()}`, message: 'وصل؟', user_ids: [customer.id] });
  assert.equal((await send()).status, 201);
  await settle();
  let latest = (await f.admin('/api/bootstrap')).body.pushAdmin.broadcasts[0];
  assert.equal(latest.status, 'failed');
  assert.match(latest.error, /لا يوجد جهاز مشترك/);
  const devices = (id) => f.admin(`/api/admin/push/devices?user_id=${id}`);
  assert.deepEqual((await devices(customer.id)).body.devices, []);
  assert.equal((await customer.request(`/api/admin/push/devices?user_id=${customer.id}`)).status, 403);
  assert.equal((await devices('nobody')).status, 404);

  await customer.request('/api/account/push/devices', { token: deviceToken(customer.id), platform: 'web', device: 'Chrome' });
  assert.equal((await send()).status, 201);
  await settle();
  latest = (await f.admin('/api/bootstrap')).body.pushAdmin.broadcasts[0];
  assert.equal(latest.status, 'sent');
  const found = (await devices(customer.id)).body;
  assert.deepEqual(found.devices.map((d) => [d.type, d.enabled, d.device]), [['WebPush', true, 'Chrome']]);
  assert.equal(found.push_enabled, true);
});

test('browsers get notifications from Firebase once the administrator pastes the web app settings', async (t) => {
  const pushes = [];
  const f = await setup(t, { ...fakeFirebase(pushes), publicUrl: 'https://ons-booking.com' });
  const config = async () => (await (await fetch(`${f.baseUrl}/api/public-config`)).json()).webPush;
  assert.equal(await config(), null, 'no browser button until the admin connects it');
  assert.equal((await f.admin('/api/bootstrap')).body.pushAdmin.web, false);

  const pasted = `const firebaseConfig = {
    apiKey: "AIzaSyD-test_key_0123456789abcdefghijklmn",
    authDomain: "ons-test.firebaseapp.com",
    projectId: "ons-test",
    storageBucket: "ons-test.appspot.com",
    messagingSenderId: "123456789012",
    appId: "1:123456789012:web:0123456789abcdef"
  };`;
  const vapid = `B${'A'.repeat(86)}`;
  const save = (body, request = f.admin) => request('/api/admin/push/web-config', body, 'PUT');
  const customer = await f.register('browser@example.test', 'customer');
  assert.equal((await save({ config: pasted, vapid_key: vapid }, customer.request)).status, 403);
  assert.equal((await save({ config: pasted, vapid_key: 'short' })).body.code, 'web_push_invalid');
  assert.equal((await save({ config: pasted.replace(/ons-test"/, 'other-app"'), vapid_key: vapid })).body.code, 'web_push_other_project');
  assert.equal((await save({ config: pasted.replace(':web:', ':android:'), vapid_key: vapid })).body.code, 'web_push_android');
  assert.equal((await save({ config: pasted, vapid_key: vapid })).status, 200);
  assert.deepEqual(await config(), {
    apiKey: 'AIzaSyD-test_key_0123456789abcdefghijklmn', projectId: 'ons-test', messagingSenderId: '123456789012', appId: '1:123456789012:web:0123456789abcdef', vapidKey: vapid,
  });
  assert.equal((await f.admin('/api/bootstrap')).body.pushAdmin.web, true);

  // The worker that shows them, allowed for the whole site; the old OneSignal worker removes itself.
  const worker = await fetch(`${f.baseUrl}/push-sw.js`);
  assert.equal(worker.headers.get('service-worker-allowed'), '/');
  assert.match(await worker.text(), /showNotification/);
  assert.match(worker.headers.get('content-security-policy'), /script-src 'self' https:\/\/www\.gstatic\.com/);
  assert.doesNotMatch(worker.headers.get('content-security-policy'), /onesignal/);
  assert.match(await (await fetch(`${f.baseUrl}/OneSignalSDKWorker.js`)).text(), /unregister\(\)/);

  assert.equal((await customer.request('/api/account/push/devices', { token: deviceToken(customer.id), platform: 'web', device: 'Chrome' })).status, 200);
  assert.equal((await f.admin('/api/admin/push/broadcast', { title: 'متصفح', message: 'وصل', user_ids: [customer.id] })).status, 201);
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  assert.deepEqual(pushes.at(-1).webpush, { headers: { Urgency: 'high' }, fcm_options: { link: 'https://ons-booking.com' } });

  assert.equal((await f.admin('/api/admin/push/web-config', undefined, 'DELETE')).status, 200);
  assert.equal(await config(), null);
});

test('phones get notifications straight from Firebase, and phones whose app was removed are forgotten', async (t) => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const serviceAccount = JSON.stringify({ type: 'service_account', project_id: 'ons-test', client_email: 'push@ons-test.iam.gserviceaccount.com', private_key: key }, null, 2);
  assert.equal(readServiceAccount(Buffer.from(serviceAccount).toString('base64')).projectId, 'ons-test', 'base64 works too');
  assert.equal(readServiceAccount('{"project_id":"x"}'), null);
  const sent = [];
  let tokenRequests = 0;
  const f = await setup(t, {
    firebaseServiceAccount: serviceAccount,
    firebaseFetch: async (url, request) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        tokenRequests += 1;
        assert.match(String(request.body), /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=[\w-]+\.[\w-]+\.[\w-]+$/);
        return Response.json({ access_token: 'google-access', expires_in: 3600 });
      }
      assert.equal(url, 'https://fcm.googleapis.com/v1/projects/ons-test/messages:send');
      assert.equal(request.headers.Authorization, 'Bearer google-access');
      const { message } = JSON.parse(request.body);
      sent.push(message);
      if (message.token.startsWith('removed')) return Response.json({ error: { status: 'NOT_FOUND', message: 'Requested entity was not found.', details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 });
      if (message.token.startsWith('broken')) return Response.json({ error: { message: 'Internal error' } }, { status: 500 });
      return Response.json({ name: 'projects/ons-test/messages/1' });
    },
  });
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 50); });
  assert.equal((await (await fetch(`${f.baseUrl}/api/public-config`)).json()).firebasePush, true);
  assert.equal((await f.admin('/api/bootstrap')).body.pushAdmin.firebase, true);

  const customer = await f.register('fcm@example.test', 'customer');
  const other = await f.register('fcm-other@example.test', 'customer');
  const phone = `phone-${'a'.repeat(40)}`;
  const register = (who, token, method = 'POST') => who.request('/api/account/push/devices', { token, platform: 'android', device: 'Galaxy S24', app_version: '1.0.0+5' }, method);
  assert.equal((await register(customer, 'bad token!')).status, 400);
  assert.equal((await register(customer, phone)).status, 200);
  assert.equal((await register(customer, phone)).status, 200, 'registering twice keeps one row');

  const broadcast = async (ids) => {
    assert.equal((await f.admin('/api/admin/push/broadcast', { title: `تجربة ${Math.random()}`, message: 'وصل؟', user_ids: ids })).status, 201);
    await settle();
    return (await f.admin('/api/bootstrap')).body.pushAdmin.broadcasts[0];
  };
  let latest = await broadcast([customer.id]);
  assert.equal(latest.status, 'sent');
  assert.equal(latest.delivered, 1);
  assert.equal(sent.at(-1).token, phone);
  assert.equal(sent.at(-1).notification.body, 'وصل؟');
  assert.equal(sent.at(-1).android.priority, 'HIGH');
  let devices = (await f.admin(`/api/admin/push/devices?user_id=${customer.id}`)).body.devices;
  assert.deepEqual(devices.map((d) => [d.type, d.device, d.app_version, Boolean(d.last_sent_at)]), [['AndroidPush', 'Galaxy S24', '1.0.0+5', true]]);

  // A second notification goes out with the same Google access token.
  const before = sent.length;
  await f.admin('/api/admin/push/broadcast', { title: 'ثانٍ', message: 'نص', user_ids: [customer.id] });
  await settle();
  assert.equal(sent.length, before + 1);

  // An account with no phone: the broadcast says why.
  latest = await broadcast([other.id]);
  assert.equal(latest.status, 'failed');
  assert.match(latest.error, /لا يوجد جهاز مشترك/);

  // A phone whose app was removed is forgotten; another failure is kept for the administrator.
  await register(other, `removed-${'b'.repeat(40)}`);
  await register(other, `broken-${'c'.repeat(40)}`);
  latest = await broadcast([other.id]);
  assert.equal(latest.status, 'failed');
  assert.equal(latest.error, 'Internal error');
  devices = (await f.admin(`/api/admin/push/devices?user_id=${other.id}`)).body.devices;
  assert.deepEqual(devices.map((d) => [d.device, d.error]), [['Galaxy S24', 'Internal error']]);

  // The phone follows whoever signs in on it last; signing out removes it.
  assert.equal((await register(other, phone)).status, 200);
  assert.deepEqual((await f.admin(`/api/admin/push/devices?user_id=${customer.id}`)).body.devices, []);
  assert.equal((await register(customer, phone, 'DELETE')).status, 200, 'someone else\'s phone is left alone');
  assert.equal((await f.admin(`/api/admin/push/devices?user_id=${other.id}`)).body.devices.length, 2);
  await register(other, phone, 'DELETE');
  assert.equal((await f.admin(`/api/admin/push/devices?user_id=${other.id}`)).body.devices.length, 1);

  // Deleting the account forgets its phones.
  await other.request('/api/account/delete', { confirm: true });
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM push_devices WHERE user_id=?').get(other.id).n, 0);
  assert.equal(tokenRequests, 1, 'the Google access token is reused');
});

test('every account gets a short number by role: C for customers, H for venue owners, S for service providers', async (t) => {
  const f = await setup(t);
  const codesOf = async (who) => (await who.request('/api/bootstrap')).body.user.codes;
  const first = await f.register('codes-1@example.test', 'customer');
  const second = await f.register('codes-2@example.test', 'customer');
  const one = (await codesOf(first)).customer;
  const two = (await codesOf(second)).customer;
  assert.match(one, /^C-\d{5}$/);
  assert.equal(Number(two.slice(2)), Number(one.slice(2)) + 1, 'numbered in the order accounts were made');

  // An owner waiting for approval has no H number yet; it comes with the approval.
  const now = new Date().toISOString();
  f.app.db.prepare(`INSERT INTO users(id,name,email,password_hash,role,active,created_at) VALUES('pending-owner','مالك','pending@example.test','x','owner',0,?)`).run(now);
  await f.admin('/api/bootstrap');
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM account_codes WHERE user_id='pending-owner'").get().n, 0);
  f.app.db.prepare("UPDATE users SET active=1 WHERE id='pending-owner'").run();
  // A customer who also becomes a service provider keeps C and gains S.
  f.app.db.prepare(`INSERT INTO user_roles(user_id,role,granted_at) VALUES(?, 'provider', ?)`).run(first.id, now);
  const admin = (await f.admin('/api/bootstrap')).body;
  const owner = admin.users.find((u) => u.id === 'pending-owner');
  assert.match(owner.codes.owner, /^H-2\d{4}$/);
  assert.equal(owner.codes.customer, undefined);
  const both = await codesOf(first);
  assert.equal(both.customer, one);
  assert.match(both.provider, /^S-3\d{4}$/);
  assert.equal(admin.users.find((u) => u.id === first.id).codes.provider, both.provider);

  // A deleted account keeps its number, so it is never given to someone else.
  await second.request('/api/account/delete', { confirm: true });
  const third = await f.register('codes-3@example.test', 'customer');
  assert.equal(Number((await codesOf(third)).customer.slice(2)), Number(two.slice(2)) + 1);
});

test('the admin adds, hides and places legal documents and picks who sees them', async (t) => {
  const f = await setup(t);
  const listed = async (headers = {}) => (await (await fetch(`${f.baseUrl}/api/legal-documents`, { headers })).json()).documents;
  // The four first documents are kept, with their audiences and places.
  const visitor = await listed();
  assert.deepEqual(Object.keys(visitor), ['privacy-policy', 'terms', 'owner-terms', 'disclaimer']);
  assert.deepEqual(visitor.disclaimer.placements, ['booking', 'settings']);
  assert.equal(visitor.terms.title, 'الشروط والأحكام للمستخدم');

  assert.equal((await f.admin('/api/admin/legal-documents', { title: 'سياسة', audience: [] })).status, 400);
  assert.equal((await f.admin('/api/admin/legal-documents', { title: 'سياسة', audience: ['nobody'] })).status, 400);
  const created = await f.admin('/api/admin/legal-documents', {
    title: 'سياسة الاسترداد', title_en: 'Refund policy', audience: ['customer'], placements: ['settings', 'booking'],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const key = created.body.key;
  assert.match(key, /^doc-[a-f0-9]{8}$/);
  assert.equal((await f.admin(`/api/legal-documents/${key}`, { sections: [{ heading: 'المدة', body: 'خلال ١٤ يومًا' }] }, 'PUT')).status, 200);

  // Visitors do not see a customers-only document; customers do; the admin sees everything.
  assert.equal((await listed())[key], undefined);
  const customer = await f.register('legal-customer@example.test', 'customer');
  const own = (await customer.request('/api/bootstrap')).body.legalDocuments;
  assert.equal(own[key].title, 'سياسة الاسترداد');
  assert.deepEqual(own[key].placements, ['settings', 'booking']);
  assert.equal(own['owner-terms'], undefined);
  assert.ok((await f.admin('/api/bootstrap')).body.legalDocuments[key]);
  const html = await (await fetch(`${f.baseUrl}/legal/${key}?lang=en`)).text();
  assert.match(html, /<h1>سياسة الاسترداد<\/h1>/);

  // Sign-up links and the public footer follow the places the admin picked.
  const config = await (await fetch(`${f.baseUrl}/api/public-config`)).json();
  assert.deepEqual(config.signupDocuments.map((item) => item.key), ['privacy-policy', 'terms']);
  assert.match(await (await fetch(`${f.baseUrl}/faq`)).text(), /<a href="\/legal\/owner-terms">الشروط والأحكام لأصحاب القاعات<\/a>/);

  // Hidden: gone for users and its public page; the core documents can be hidden but not deleted.
  const hide = await f.admin('/api/admin/legal-documents/terms', { title: 'الشروط', audience: ['visitor', 'customer'], placements: ['signup'], active: false }, 'PATCH');
  assert.equal(hide.status, 200, JSON.stringify(hide.body));
  assert.equal((await listed()).terms, undefined);
  assert.equal((await fetch(`${f.baseUrl}/legal/terms`)).status, 404);
  assert.deepEqual((await (await fetch(`${f.baseUrl}/api/public-config`)).json()).signupDocuments.map((item) => item.key), ['privacy-policy']);
  assert.equal((await f.admin('/api/admin/legal-documents/terms', undefined, 'DELETE')).status, 409);
  assert.equal((await f.admin(`/api/admin/legal-documents/${key}/move`, { direction: 'up' })).status, 200);
  const order = Object.keys((await f.admin('/api/bootstrap')).body.legalDocuments);
  assert.ok(order.indexOf(key) < order.indexOf('disclaimer'));
  assert.equal((await f.admin(`/api/admin/legal-documents/${key}`, undefined, 'DELETE')).status, 200);
  assert.equal((await fetch(`${f.baseUrl}/legal/${key}`)).status, 404);
  assert.equal((await customer.request('/api/admin/legal-documents', { title: 'x', audience: ['customer'] })).status, 403);
});

test('questions and help articles are shown only to the groups the admin ticks, and contact details are editable', async (t) => {
  const f = await setup(t);
  const guest = async () => (await (await fetch(`${f.baseUrl}/api/bootstrap`, { headers: { 'x-ons-guest': '1' } })).json());
  const customer = await f.register('help-customer@example.test', 'customer');

  const faq = await f.admin('/api/admin/faqs', { category: 'owners', question: 'كيف أستلم مستحقاتي؟', answer: 'تُحوَّل بعد المناسبة.', audience: ['owner', 'provider'] });
  assert.equal(faq.status, 201, JSON.stringify(faq.body));
  assert.equal((await f.admin('/api/admin/faqs', { question: 'سؤال بلا فئة؟', answer: 'جواب قصير', audience: [] })).status, 400);
  assert.ok(!(await guest()).faqs.some((item) => item.id === faq.body.id));
  assert.ok(!(await customer.request('/api/bootstrap')).body.faqs.some((item) => item.id === faq.body.id));
  assert.doesNotMatch(await (await fetch(`${f.baseUrl}/faq`)).text(), /كيف أستلم مستحقاتي/);
  assert.deepEqual((await f.admin('/api/bootstrap')).body.faqs.find((item) => item.id === faq.body.id).audience, ['owner', 'provider']);
  await f.admin(`/api/admin/faqs/${faq.body.id}`, { category: 'owners', question: 'كيف أستلم مستحقاتي؟', answer: 'تُحوَّل بعد المناسبة.', audience: ['visitor'] }, 'PATCH');
  assert.match(await (await fetch(`${f.baseUrl}/faq`)).text(), /كيف أستلم مستحقاتي/);

  const article = await f.admin('/api/admin/help-articles', { topic: 'booking', question: 'كيف أغيّر تاريخ الحجز؟', answer: 'راسل صاحب القاعة من تفاصيل الحجز.', audience: ['customer'] });
  assert.equal(article.status, 201, JSON.stringify(article.body));
  assert.equal((await f.admin('/api/admin/help-articles', { topic: 'nope', question: 'سؤال غير صالح؟', answer: 'جواب قصير', audience: ['customer'] })).status, 400);
  assert.ok((await customer.request('/api/bootstrap')).body.helpArticles.some((item) => item.id === article.body.id));
  assert.ok(!(await guest()).helpArticles.some((item) => item.id === article.body.id));
  assert.doesNotMatch(await (await fetch(`${f.baseUrl}/help`)).text(), /كيف أغيّر تاريخ الحجز/);
  await f.admin(`/api/admin/help-articles/${article.body.id}`, { topic: 'booking', question: 'كيف أغيّر تاريخ الحجز؟', answer: 'راسل صاحب القاعة.', audience: ['visitor', 'customer'] }, 'PATCH');
  const help = await (await fetch(`${f.baseUrl}/help`)).text();
  assert.match(help, /<h2>الحجز والدفع<\/h2>.*كيف أغيّر تاريخ الحجز/s);
  assert.match(help, /href="\/contact"/);
  assert.equal((await f.admin(`/api/admin/help-articles/${article.body.id}/move`, { direction: 'up' })).status, 200);
  assert.equal((await f.admin(`/api/admin/help-articles/${article.body.id}`, undefined, 'DELETE')).status, 200);
  assert.ok(!(await f.admin('/api/bootstrap')).body.helpArticles.some((item) => item.id === article.body.id));
  assert.equal((await customer.request('/api/admin/help-articles', { topic: 'booking', question: 'x', answer: 'y', audience: ['customer'] })).status, 403);

  assert.equal((await f.admin('/api/admin/contact-info', { emails: [{ value: 'not-an-email' }] }, 'PUT')).status, 400);
  const saved = await f.admin('/api/admin/contact-info', {
    emails: [{ label: 'الدعم', value: 'help@example.test' }], phones: [{ label: '', value: '+968 2412 3456' }],
    whatsapp: '+96891234567', address: 'مسقط <b>', hours: 'يوميًا', form: false,
  }, 'PUT');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await guest()).contactInfo.emails[0].value, 'help@example.test');
  const page = await (await fetch(`${f.baseUrl}/contact`)).text();
  assert.match(page, /mailto:help@example\.test/);
  assert.match(page, /tel:\+96824123456/);
  assert.match(page, /https:\/\/wa\.me\/96891234567/);
  assert.match(page, /مسقط &lt;b&gt;/);
  assert.doesNotMatch(page, /أرسل رسالة/);
  // The label sits on its own line so the address is never broken at its hyphen, and each part starts with its icon.
  assert.match(page, /<span class="contact-label">الدعم<\/span><a href="mailto:help@example\.test" dir="ltr"/);
  assert.equal((page.match(/class="contact-icon"/g) || []).length, 5);
  assert.deepEqual((await guest()).contactInfo.icons, { emails: 'mail', phones: 'phone', whatsapp: 'whatsapp', address: 'pin', hours: 'clock' });
  const contact = (await f.admin('/api/bootstrap')).body.contactInfo;
  assert.equal((await f.admin('/api/admin/contact-info', { ...contact, icons: { emails: '<script>' } }, 'PUT')).status, 400);
  assert.equal((await f.admin('/api/admin/contact-info', { ...contact, icons: { ...contact.icons, emails: 'at', hours: 'none' } }, 'PUT')).status, 200);
  const iconsPage = await (await fetch(`${f.baseUrl}/contact`)).text();
  assert.equal((iconsPage.match(/class="contact-icon"/g) || []).length, 4);
  assert.ok((await f.admin('/api/bootstrap')).body.contactIcons.at.svg.startsWith('<svg class="contact-icon"'));
  assert.ok((await (await fetch(`${f.baseUrl}/sitemap.xml`)).text()).includes('/contact</loc>'));
});

test('the admin arranges the home page sections and banner', async (t) => {
  const f = await setup(t);
  const guest = async () => (await (await fetch(`${f.baseUrl}/api/bootstrap`, { headers: { 'x-ons-guest': '1' } })).json()).homeLayout;
  const layout = await guest();
  assert.equal(layout.sections[0].key, 'ads');
  assert.equal(layout.sections.find((item) => item.key === 'blog').limit, 3);
  assert.equal(layout.banner.title, 'لمناسبتك الحلوة… لقينا لك المكان.');

  const sections = [...layout.sections].reverse().map((item) => (item.key === 'luxury' ? { ...item, visible: false }
    : item.key === 'faq' ? { ...item, title: 'أسئلتكم', limit: 2 } : item));
  const saved = await f.admin('/api/admin/home-layout', { banner: { ...layout.banner, title: 'احجز قاعتك بسهولة' }, sections }, 'PUT');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const after = await guest();
  assert.equal(after.sections[0].key, 'trust');
  assert.equal(after.sections.find((item) => item.key === 'luxury').visible, false);
  assert.deepEqual(after.sections.find((item) => item.key === 'faq'), { ...layout.sections.find((item) => item.key === 'faq'), title: 'أسئلتكم', limit: 2 });
  assert.equal(after.banner.title, 'احجز قاعتك بسهولة');

  // Every section once, sensible counts and titles; only the admin may save.
  assert.equal((await f.admin('/api/admin/home-layout', { banner: layout.banner, sections: sections.slice(1) }, 'PUT')).status, 400);
  assert.equal((await f.admin('/api/admin/home-layout', { banner: layout.banner, sections: sections.map((item) => (item.key === 'blog' ? { ...item, limit: 50 } : item)) }, 'PUT')).status, 400);
  assert.equal((await f.admin('/api/admin/home-layout', { banner: { ...layout.banner, title: '' }, sections }, 'PUT')).status, 400);
  const customer = await f.register('home-customer@example.test', 'customer');
  assert.equal((await customer.request('/api/admin/home-layout', { banner: layout.banner, sections }, 'PUT')).status, 403);
});

test('pages link scripts and styles by their content, so browsers keep them until a file changes', async (t) => {
  const f = await setup(t);
  const html = await (await fetch(`${f.baseUrl}/`)).text();
  const links = [...html.matchAll(/(?:src|href)="(\/[^"?]+\.(?:js|css))\?v=([^"]*)"/g)];
  assert.ok(links.some(([, link]) => link === '/app-strips.js'), 'the home strips script is linked');
  for (const [, link, version] of links) assert.match(version, /^[0-9a-f]{10}$/, link);
  const [, script, version] = links.find(([, link]) => link === '/app.js');
  const kept = await fetch(`${f.baseUrl}${script}?v=${version}`);
  assert.equal(kept.status, 200);
  assert.equal(kept.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal((await fetch(`${f.baseUrl}${script}`)).headers.get('cache-control'), 'no-cache');
  assert.equal((await fetch(`${f.baseUrl}/`)).headers.get('cache-control'), 'no-cache', 'the page itself is always asked for again');
  const panel = await (await fetch(`${f.baseUrl}/admin/`)).text();
  assert.match(panel, /\/admin\/admin\.js\?v=[0-9a-f]{10}"/);
});

test('home venue groups are sliding strips with arrows and dots, and sorted results stay a grid', async () => {
  const context = vm.createContext({ URLSearchParams, window: { onsI18n: { getLocale: () => 'en-US', getLanguage: () => 'ar' }, setTimeout, clearTimeout }, document: { addEventListener() {}, getElementById: () => ({ addEventListener() {} }) } });
  const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  for (const name of ['app-venues.js', 'app-content.js', 'app-account.js', 'app-map-picker.js', 'app-legal.js']) vm.runInContext(await read(name), context);
  const source = await read('app.js');
  vm.runInContext(source.slice(0, source.lastIndexOf('updateClientPages();')), context);
  context.venueCard = (venue) => `<article class="venue-card">${venue.id}</article>`;
  vm.runInContext('venueCard = globalThis.venueCard;', context);
  const run = (code) => vm.runInContext(code, context);
  const group = run("renderCustomerVenueSection({ key: 'luxury', title: 'قاعات فاخرة', description: 'قصور', venues: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] })");
  assert.match(group, /class="customer-venue-section is-strip" data-strip-section/);
  assert.match(group, /data-strip-move="prev"[\s\S]*data-strip-move="next"[\s\S]*data-strip-toggle/);
  assert.equal((group.match(/<span class="(?:active)?"><\/span>/g) || []).length, 3, 'one dot for each venue');
  assert.match(group, /<div class="customer-discovery-grid" data-strip/);
  const single = run("renderCustomerVenueSection({ key: 'featured', title: 'مميزة', description: '', venues: [{ id: 'a' }] })");
  assert.doesNotMatch(single, /data-strip|strip-dots/);
  const results = run("renderCustomerVenueSection({ key: 'results', title: 'نتائج القاعات', description: '', venues: [{ id: 'a' }, { id: 'b' }] })");
  assert.match(results, /is-grid/);
  assert.doesNotMatch(results, /data-strip/);
});

test('the admin links social accounts and shows or hides each one, and edits or hides the about page', async (t) => {
  const f = await setup(t);
  const contact = { emails: [], phones: [], whatsapp: '', address: '', hours: '', form: true };
  const save = (social) => f.admin('/api/admin/contact-info', { ...contact, social }, 'PUT');
  // A link must be https and on the platform it is saved under.
  for (const url of ['http://instagram.com/ons', 'https://evil.example/instagram.com', 'javascript:alert(1)', 'https://user:pass@instagram.com/ons', 'https://instagram.com.evil.example/ons']) {
    assert.equal((await save([{ key: 'instagram', url, visible: true }])).status, 400, url);
  }
  assert.equal((await save([{ key: 'myspace', url: 'https://myspace.com/ons' }])).status, 400);
  assert.equal((await save([{ key: 'x', url: 'https://x.com/a' }, { key: 'x', url: 'https://x.com/b' }])).status, 400, 'one link per platform');
  const saved = await save([
    { key: 'instagram', url: 'www.instagram.com/ons.oman', visible: true },
    { key: 'tiktok', url: 'https://www.tiktok.com/@ons', visible: false },
    { key: 'x', url: 'https://twitter.com/ons', visible: true },
    { key: 'youtube', url: '', visible: true },
  ]);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.contactInfo.social.map((item) => [item.key, item.url, item.visible]), [
    ['instagram', 'https://www.instagram.com/ons.oman', true], ['tiktok', 'https://www.tiktok.com/@ons', false], ['x', 'https://twitter.com/ons', true],
  ]);

  const customer = await f.register('social-customer@example.test', 'customer');
  const data = (await customer.request('/api/bootstrap')).body;
  assert.deepEqual(data.contactInfo.social.map((item) => item.key), ['instagram', 'x'], 'the hidden account is not sent');
  assert.ok(data.socialPlatforms.find((item) => item.key === 'instagram').icon.includes('<rect'));
  const page = await (await fetch(`${f.baseUrl}/contact`)).text();
  assert.match(page, /<h2>تابعنا<\/h2>/);
  assert.match(page, /href="https:\/\/www\.instagram\.com\/ons\.oman" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(page, /tiktok\.com/);

  // The about page: shown by default, edited, then hidden everywhere.
  assert.equal(data.aboutPage.title, 'من نحن');
  let about = await (await fetch(`${f.baseUrl}/about`)).text();
  assert.match(about, /<h1>من نحن<\/h1>/);
  assert.match(await (await fetch(`${f.baseUrl}/contact`)).text(), /href="\/about">من نحن</);
  assert.match(await (await fetch(`${f.baseUrl}/sitemap.xml`)).text(), /\/about<\/loc>/);
  const edited = { active: true, title: 'قصتنا', intro: 'بدأنا من مسقط.', sections: [{ title: 'رؤيتنا', body: 'مناسبات أسهل <للجميع>' }] };
  assert.equal((await f.admin('/api/admin/about-page', { ...edited, sections: [{ title: 'رؤيتنا', body: '' }] }, 'PUT')).status, 400);
  assert.equal((await customer.request('/api/admin/about-page', edited, 'PUT')).status, 403);
  assert.equal((await f.admin('/api/admin/about-page', edited, 'PUT')).status, 200);
  about = await (await fetch(`${f.baseUrl}/about`)).text();
  assert.match(about, /<h1>قصتنا<\/h1>[\s\S]*بدأنا من مسقط[\s\S]*<h2>رؤيتنا<\/h2><p>مناسبات أسهل &lt;للجميع&gt;<\/p>/);
  assert.equal((await f.admin('/api/admin/about-page', { ...edited, active: false }, 'PUT')).status, 200);
  assert.equal((await fetch(`${f.baseUrl}/about`)).status, 404);
  assert.equal((await customer.request('/api/bootstrap')).body.aboutPage, null);
  assert.doesNotMatch(await (await fetch(`${f.baseUrl}/contact`)).text(), /href="\/about"/);
  assert.doesNotMatch(await (await fetch(`${f.baseUrl}/sitemap.xml`)).text(), /\/about<\/loc>/);
  assert.equal((await f.admin('/api/bootstrap')).body.aboutPage.active, false, 'the admin still sees the hidden page');
});

test('the admin fills the privacy policy, terms, help center and about page with the suggested text in one press', async (t) => {
  const f = await setup(t);
  const { SUGGESTED_PRIVACY, SUGGESTED_TERMS, SUGGESTED_HELP, SUGGESTED_ABOUT } = await import('../suggested-content.js');
  const customer = await f.register('suggest-customer@example.test', 'customer');
  assert.equal((await customer.request('/api/admin/suggested-content', { target: 'terms' })).status, 403);
  assert.equal((await f.admin('/api/admin/suggested-content', { target: 'owner-terms' })).status, 400, 'only the documents with a suggestion');

  for (const [key, sections] of [['privacy-policy', SUGGESTED_PRIVACY], ['terms', SUGGESTED_TERMS]]) {
    const filled = await f.admin('/api/admin/suggested-content', { target: key });
    assert.equal(filled.status, 200, JSON.stringify(filled.body));
    const page = await (await fetch(`${f.baseUrl}/legal/${key}`)).text();
    for (const section of sections) assert.ok(page.includes(section.heading), `${key}: ${section.heading}`);
    // The same text passes the limits of the editor, so the admin can save it again after changing it.
    assert.equal((await f.admin(`/api/legal-documents/${key}`, { sections }, 'PUT')).status, 200);
  }

  const before = (await f.admin('/api/bootstrap')).body.helpArticles.length;
  assert.equal((await f.admin('/api/admin/suggested-content', { target: 'help' })).body.added, SUGGESTED_HELP.length);
  assert.equal((await f.admin('/api/admin/suggested-content', { target: 'help' })).body.added, 0, 'pressing again adds nothing twice');
  assert.equal((await f.admin('/api/bootstrap')).body.helpArticles.length, before + SUGGESTED_HELP.length);
  const help = await (await fetch(`${f.baseUrl}/help`)).text();
  assert.match(help, /ما معنى «تأكيد فوري»؟/, 'questions for visitors are on the public page');

  // The suggested about text is also the page shown before the admin saves one.
  assert.equal((await customer.request('/api/bootstrap')).body.aboutPage.intro, SUGGESTED_ABOUT.intro);
  assert.equal((await f.admin('/api/admin/about-page', { ...SUGGESTED_ABOUT, title: 'قصتنا' }, 'PUT')).status, 200, 'it passes the about limits');
  assert.equal((await f.admin('/api/admin/suggested-content', { target: 'about' })).status, 200);
  assert.match(await (await fetch(`${f.baseUrl}/about`)).text(), /<h1>من نحن<\/h1>[\s\S]*<h2>قيمنا<\/h2>/);
});

test('the admin downloads a fresh, checked copy of the whole database, and nobody else can', async (t) => {
  const f = await setup(t);
  const customer = await f.register('backup-customer@example.test', 'customer');
  assert.equal((await customer.request('/api/admin/database-backup', {})).status, 403);
  assert.equal((await fetch(`${f.baseUrl}/api/admin/database-backup`, { method: 'POST' })).status !== 200, true);

  const download = await f.admin('/api/admin/database-backup', {});
  assert.equal(download.status, 200);
  assert.match(download.body.headers.get('content-disposition'), /^attachment; filename="ons-backup-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}\.sqlite3"$/);
  assert.equal(download.body.headers.get('cache-control'), 'no-store');
  assert.equal(download.body.subarray(0, 15).toString(), 'SQLite format 3');

  const { DatabaseSync } = await import('node:sqlite');
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const dir = await mkdtemp(`${tmpdir()}/ons-backup-test-`);
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(`${dir}/copy.sqlite3`, download.body);
  const copy = new DatabaseSync(`${dir}/copy.sqlite3`, { readOnly: true });
  const found = copy.prepare('SELECT 1 FROM users WHERE email=?').get('backup-customer@example.test');
  copy.close();
  assert.ok(found, 'the copy holds the latest account');
  assert.ok(f.app.db.prepare("SELECT 1 FROM audit_log WHERE action LIKE '%نسخة احتياطية%'").get(), 'the download is logged');
});

test('restoring a backup takes an upload check, a review of what is lost, and a typed word with the password, then swaps on restart', async (t) => {
  let stopped = 0;
  const f = await setup(t, { onRestoreReady: () => { stopped += 1; } });
  const { applyPendingRestore } = await import('../database-restore.js');
  const saved = (await f.admin('/api/admin/database-backup', {})).body;
  const later = await f.register('after-backup@example.test', 'customer');

  // Step 1: only the admin, only a healthy Ons database.
  assert.equal((await later.request('/api/admin/database-restore/upload', saved)).status, 403);
  assert.equal((await f.admin('/api/admin/database-restore/upload', Buffer.from('not a database at all, just some text that is long enough to pass the size check'.repeat(3)))).status, 400);
  const { DatabaseSync } = await import('node:sqlite');
  const otherFile = path.join(os.tmpdir(), `other-${Date.now()}.sqlite3`);
  const other = new DatabaseSync(otherFile);
  other.exec('CREATE TABLE notes(id TEXT); INSERT INTO notes VALUES (1)');
  other.close();
  const otherBytes = await readFile(otherFile);
  await rm(otherFile, { force: true });
  const notOns = await f.admin('/api/admin/database-restore/upload', otherBytes);
  assert.equal(notOns.body.code, 'not_ons_backup');

  // Step 2: the review says what the live site would lose. Nothing has changed yet.
  const upload = await f.admin('/api/admin/database-restore/upload', saved);
  assert.equal(upload.status, 200, JSON.stringify(upload.body));
  const accounts = upload.body.changes.find((row) => row.key === 'users');
  assert.equal(accounts.lost, 1, 'the account made after the backup');
  assert.equal(accounts.now, accounts.inCopy + 1);
  assert.ok(f.app.db.prepare('SELECT 1 FROM users WHERE email=?').get('after-backup@example.test'));

  // Step 3: every check must pass.
  const confirm = (body) => f.admin('/api/admin/database-restore/confirm', { token: upload.body.token, understood: true, phrase: 'استرجاع', password: PASSWORD, ...body });
  assert.equal((await confirm({ token: 'wrong' })).status, 409);
  assert.equal((await confirm({ understood: false })).status, 400);
  assert.equal((await confirm({ phrase: 'نعم' })).status, 400);
  assert.equal((await confirm({ password: 'TsU8w5iwZFpK#7q' })).status, 401);
  assert.equal(stopped, 0);
  const done = await confirm({});
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.match(done.body.safety, /^before-restore-.*\.sqlite3$/);
  assert.equal((await fetch(`${f.baseUrl}/api/public-config`)).status, 503, 'the site stops taking requests');
  await new Promise((resolve) => { setTimeout(resolve, 700); });
  assert.equal(stopped, 1);

  // The next start swaps the copy in; the data before it stays in the backups folder.
  const dbFile = path.join(path.dirname(f.app.db.location()), 'test.sqlite3');
  await new Promise((resolve) => { f.app.server.close(resolve); });
  f.app.db.close();
  const restoredInfo = await applyPendingRestore(path.dirname(dbFile), dbFile);
  assert.equal(restoredInfo.applied, true);
  const restarted = await createRiwaqApp({ dbPath: dbFile, uploadsDirectory: path.join(path.dirname(dbFile), 'uploads'), adminEmail: 'admin@example.test', adminPassword: PASSWORD, log: () => {}, restoredInfo });
  f.app.db = restarted.db;
  f.app.server = restarted.server;
  assert.equal(restarted.db.prepare('SELECT 1 FROM users WHERE email=?').get('after-backup@example.test'), undefined, 'the copy is live');
  assert.ok(restarted.db.prepare("SELECT 1 FROM audit_log WHERE action LIKE 'استُرجعت قاعدة البيانات%'").get());
  const before = new DatabaseSync(path.join(path.dirname(dbFile), 'backups', done.body.safety), { readOnly: true });
  const kept = before.prepare('SELECT 1 FROM users WHERE email=?').get('after-backup@example.test');
  before.close();
  assert.ok(kept, 'the data from before the restore is kept');
  assert.equal(await applyPendingRestore(path.dirname(dbFile), dbFile), null, 'nothing is swapped twice');
});

test('a customer moves a paid booking once, under the owner policy and with the owner approval; linked services stay behind', async (t) => {
  const f = await thawaniSetup(t, { live: true });
  const allow = (answer) => f.app.db.prepare('UPDATE venues SET policy_answers=? WHERE id=?')
    .run(JSON.stringify({ 'vp-change': answer }), f.venue.id);
  allow({ allowed: true, days: 3 });
  const { id } = await f.paid('2030-01-10', PAID_TERMS);
  assert.equal(f.row(id).reschedule_days, 3);
  const move = (body, bookingId = id, request = f.customer.request) => request(`/api/bookings/${bookingId}/reschedule`, body);

  // A service booked for the same day is warned about before the request goes in.
  const provider = await f.register('provider@example.test', 'provider');
  await provider.request('/api/provider/categories', { categories: ['photography'] }, 'PUT');
  const definition = { category: 'photography', name: 'تصوير', description: '', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'non_refundable', cancellation_days: 1 };
  const { service } = (await provider.request('/api/provider/services', { ...definition, active: true })).body;
  await f.admin(`/api/admin/provider-commissions/${provider.id}`, { rate: 10 }, 'PUT');
  const linked = await f.customer.request('/api/service-bookings', { ...definition, service_id: service.id, service_name: service.name,
    vehicle_type: '', decoration_package: '', date: '2030-01-10', venue_booking_id: id });
  assert.equal(linked.status, 201, JSON.stringify(linked.body));
  const event = await f.customer.request(`/api/customer/events/${id}`);
  assert.equal(event.body.services[0].cancellation_policy, 'non_refundable');

  const taken = await f.approved('2030-01-12');
  assert.equal((await move({ date: '2030-01-15' }, id, f.owner.request)).status, 403);
  assert.equal((await move({ date: '2030-01-15' })).body.code, 'services_ack_required');
  assert.equal((await move({ date: '2030-01-12', accept_services: true })).body.code, 'booking_conflict');
  assert.equal((await move({ date: '2030-01-10', accept_services: true })).body.code, 'invalid_date');
  assert.equal((await move({ date: '2030-01-15', accept_services: true })).status, 200);
  assert.equal((await move({ date: '2030-01-16', accept_services: true })).body.code, 'reschedule_pending');
  // The requested day is held while the owner decides.
  const calendar = await f.customer.request(`/api/venues/${f.venue.id}/availability?month=2030-01`);
  assert.ok(calendar.body.unavailableDates.includes('2030-01-15'));
  assert.ok(calendar.body.unavailableDates.includes('2030-01-10'));
  const other = await f.register('other@example.test', 'customer');
  assert.equal((await other.request('/api/bookings', { venue_id: f.venue.id, date: '2030-01-15', guests: 10, package: 'أساسية' })).body.code, 'booking_conflict');
  const owners = await f.owner.request('/api/owner/bookings?status=action_required');
  assert.ok(owners.body.bookings.some((item) => item.id === id), JSON.stringify(owners.body));
  assert.equal((await f.owner.request('/api/owner/report')).body.counts.reschedules, 1);

  // A refusal does not use up the one change.
  assert.equal((await f.customer.request(`/api/bookings/${id}/reschedule-reject`, { reason: 'محاولة من العميل' })).status, 403);
  assert.equal((await f.owner.request(`/api/bookings/${id}/reschedule-reject`, { reason: 'التاريخ محجوز لصيانة' })).status, 200);
  assert.deepEqual([f.row(id).reschedule_status, f.row(id).reschedule_count, f.row(id).date], ['rejected', 0, '2030-01-10']);
  assert.equal((await move({ date: '2030-01-15', accept_services: true })).status, 200);
  assert.equal((await f.owner.request(`/api/bookings/${id}/reschedule-approve`, {})).status, 200);
  const moved = f.row(id);
  assert.deepEqual([moved.date, moved.reschedule_from, moved.reschedule_status, moved.reschedule_count, moved.reschedule_date],
    ['2030-01-15', '2030-01-10', 'approved', 1, '']);
  const serviceRow = f.app.db.prepare('SELECT date,venue_booking_id,status FROM service_bookings WHERE id=?').get(linked.body.id);
  assert.deepEqual({ ...serviceRow }, { date: '2030-01-10', venue_booking_id: null, status: serviceRow.status });
  assert.equal((await move({ date: '2030-01-20' })).body.code, 'reschedule_used');
  assert.equal((await f.owner.request(`/api/bookings/${id}/reschedule-approve`, {})).body.code, 'reschedule_not_pending');

  // Too close to the event, an unanswered request, and a venue that does not allow changes.
  const soon = await f.paid('2030-01-03', PAID_TERMS);
  assert.equal((await move({ date: '2030-01-25' }, soon.id)).body.code, 'reschedule_too_late');
  const later = await f.paid('2030-01-20', PAID_TERMS);
  assert.equal((await move({ date: '2030-01-22' }, later.id)).status, 200);
  f.time.now = new Date(f.time.now.getTime() + 49 * HOUR);
  await f.app.runDueWork();
  assert.deepEqual([f.row(later.id).reschedule_status, f.row(later.id).date, f.row(later.id).reschedule_date], ['expired', '2030-01-20', '']);
  allow({ allowed: false });
  const fixed = await f.paid('2030-01-28', PAID_TERMS);
  assert.equal(f.row(fixed.id).reschedule_days, 0);
  assert.equal((await move({ date: '2030-01-29' }, fixed.id)).body.code, 'reschedule_not_allowed');
  assert.ok(taken);
});
