import { createHmac } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { approveWaitingServices } from './approve-services.js';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRiwaqApp } from '../server.js';

const PASSWORD = 'TsBirxOlrE2c#7q';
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
      if (/^\/api\/provider\/services(\/|$)/.test(route) && response.ok) approveWaitingServices(app);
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


const ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

/** Thawani in test mode, an owner with a published venue, a customer and a provider. */
async function packagesSetup(t, options = {}) {
  const time = {};
  const thawani = fakeThawani(time);
  const f = await setup(t, { thawaniFetch: thawani.fetchImpl, thawaniEncryptionKey: ENCRYPTION_KEY, ...options });
  Object.defineProperty(time, 'now', { get: () => f.time.now });
  const keys = { public_key: 'public-test-key-123456', secret_key: 'secret-test-key-123456' };
  assert.equal((await f.admin('/api/admin/thawani/credentials', keys, 'PUT')).status, 200);
  assert.equal((await f.admin('/api/admin/settings', { thawani_checkout: true }, 'PUT')).status, 200);
  const owner = await f.register('owner@example.test', 'owner');
  const customer = await f.register('customer@example.test', 'customer');
  const venue = f.app.db.prepare("SELECT id,name FROM venues WHERE status='active' LIMIT 1").get();
  f.app.db.prepare('UPDATE venues SET owner_id=?,deposit=0,packages=? WHERE id=?')
    .run(owner.id, JSON.stringify([{ name: 'أساسية', price: 100.5, includes: ['القاعة'] }]), venue.id);
  const order = (id) => f.app.db.prepare('SELECT * FROM package_orders WHERE id=?').get(id);
  const payByCard = async (who, id) => {
    const started = await who.request(`/api/package-orders/${id}/thawani-checkout`, {});
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const session = new URL(started.body.url).pathname.split('/').at(-1);
    assert.match(thawani.sessions.get(session).request.success_url, /\?package_payment=/);
    thawani.pay(session);
    await f.app.runDueWork();
    return session;
  };
  return { ...f, thawani, owner, customer, venue, order, payByCard };
}

const PNG = `data:image/png;base64,${Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]).toString('base64')}`;

test('the admin sets ad packages, an owner buys one by card and the ad runs for the paid period', async (t) => {
  const f = await packagesSetup(t);
  assert.equal((await f.owner.request('/api/admin/packages', { kind: 'ad', name: 'x', placement: 'search_top', duration_days: 7, price: 5 })).status, 403);
  assert.equal((await f.admin('/api/admin/packages', { kind: 'ad', name: 'أعلى البحث', placement: 'nowhere', duration_days: 7, price: 5 })).body.code, 'invalid_ad_placement');
  const created = await f.admin('/api/admin/packages', { kind: 'ad', name: 'أعلى البحث أسبوع', placement: 'search_top', duration_days: 7, price: 12.5 });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const hidden = (await f.admin('/api/admin/packages', { kind: 'ad', name: 'باقة موقوفة', placement: 'offers', duration_days: 3, price: 2, active: false })).body.package;

  const ownerView = (await f.owner.request('/api/bootstrap')).body;
  assert.deepEqual(ownerView.ownerPackages.map((item) => item.name), ['أعلى البحث أسبوع']);
  assert.equal(ownerView.packageSettings.card_payments, true);
  assert.equal((await f.customer.request('/api/bootstrap')).body.ownerPackages, undefined);
  assert.equal((await f.owner.request('/api/package-orders', { package_id: hidden.id, venue_id: f.venue.id })).status, 404);
  assert.equal((await f.customer.request('/api/package-orders', { package_id: created.body.package.id, venue_id: f.venue.id })).status, 403);

  const other = f.app.db.prepare("SELECT id FROM venues WHERE status='active' AND id<>? LIMIT 1").get(f.venue.id);
  assert.equal((await f.owner.request('/api/package-orders', { package_id: created.body.package.id, venue_id: other.id })).status, 403);
  const ordered = await f.owner.request('/api/package-orders', { package_id: created.body.package.id, venue_id: f.venue.id, title: 'خصم الشتاء' });
  assert.equal(ordered.status, 201, JSON.stringify(ordered.body));
  const { id } = ordered.body.order;
  assert.equal(ordered.body.order.price, 12.5);
  assert.equal(ordered.body.order.status, 'awaiting_payment');

  // Paid two days later: the owner still gets the whole week from the day of payment.
  f.time.now = new Date('2030-01-03T06:00:00Z');
  const session = await f.payByCard(f.owner, id);
  assert.equal(f.thawani.sessions.get(session).total_amount, 12500);
  const paid = f.order(id);
  assert.equal(paid.status, 'active');
  assert.equal(paid.payment_status, 'paid');
  assert.deepEqual([paid.starts_on, paid.ends_on], ['2030-01-03', '2030-01-09']);
  const ad = f.app.db.prepare('SELECT * FROM ads WHERE id=?').get(paid.ad_id);
  assert.deepEqual([ad.venue_id, ad.placement, ad.title, ad.status], [f.venue.id, 'search_top', 'خصم الشتاء', 'active']);
  assert.ok((await f.customer.request('/api/bootstrap')).body.ads.some((item) => item.id === ad.id));
  assert.equal((await f.owner.request(`/api/package-orders/${id}/thawani-verify`, {})).body.paid, true);
  assert.equal((await f.owner.request(`/api/package-orders/${id}/cancel`, {})).body.code, 'invalid_order_state');

  // The admin can stop it; the ad disappears at once.
  assert.equal((await f.admin(`/api/admin/package-orders/${id}/stop`, { reason: 'محتوى مخالف' })).status, 200);
  assert.equal(f.app.db.prepare('SELECT 1 FROM ads WHERE id=?').get(ad.id), undefined);
  assert.equal(f.order(id).status, 'cancelled');

  // A package that was ordered is only switched off; an unused one is deleted.
  assert.deepEqual((await f.admin(`/api/admin/packages/${created.body.package.id}`, undefined, 'DELETE')).body, { deleted: false });
  assert.deepEqual((await f.admin(`/api/admin/packages/${hidden.id}`, undefined, 'DELETE')).body, { deleted: true });
});

test('a subscription paid by bank transfer features the venue and ranks it first, and its receipt stays private', async (t) => {
  const f = await packagesSetup(t);
  const plan = (await f.admin('/api/admin/packages', { kind: 'subscription', name: 'اشتراك شهري', duration_days: 30, price: 20 })).body.package;
  const ordered = await f.owner.request('/api/package-orders', { package_id: plan.id, venue_id: f.venue.id });
  const { id } = ordered.body.order;
  assert.equal((await f.owner.request(`/api/package-orders/${id}/receipt`, { receipt_data_url: PNG })).body.code, 'bank_details_missing');
  const saved = await f.admin('/api/admin/package-settings', { registration_fee: 0, bank_name: 'بنك مسقط', bank_account_name: 'Ons LLC', bank_iban: 'OM810180000001299123456' }, 'PUT');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await f.owner.request('/api/bootstrap')).body.packageSettings.bank_iban, 'OM810180000001299123456');
  assert.equal((await f.owner.request(`/api/package-orders/${id}/receipt`, { receipt_data_url: 'data:image/png;base64,AAAA' })).body.code, 'invalid_receipt');
  const uploaded = await f.owner.request(`/api/package-orders/${id}/receipt`, { receipt_data_url: PNG });
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  assert.equal(uploaded.body.order.payment_status, 'pending_review');
  const receipt = uploaded.body.order.receipt_path;
  assert.equal((await fetch(`${f.baseUrl}${receipt}`)).status, 404);

  const customerView = async () => (await f.customer.request('/api/bootstrap')).body.venues.find((venue) => venue.id === f.venue.id);
  assert.equal((await customerView()).promoted, undefined);
  assert.equal((await f.admin(`/api/admin/package-orders/${id}/reject`, { reason: 'المبلغ لم يصل' })).status, 200);
  assert.equal(f.order(id).payment_status, 'unpaid');
  await f.owner.request(`/api/package-orders/${id}/receipt`, { receipt_data_url: PNG });
  assert.equal((await f.admin(`/api/admin/package-orders/${id}/approve`, {})).status, 200);
  assert.deepEqual([f.order(id).status, f.order(id).payment_method, f.order(id).ends_on], ['active', 'bank_transfer', '2030-01-30']);
  const featured = await customerView();
  assert.equal(featured.promoted, true);
  assert.equal(featured.is_featured, true);

  // Another subscription cannot overlap the running one.
  assert.equal((await f.owner.request('/api/package-orders', { package_id: plan.id, venue_id: f.venue.id, starts_on: '2030-01-15' })).body.code, 'subscription_overlap');
  assert.equal((await f.owner.request('/api/package-orders', { package_id: plan.id, venue_id: f.venue.id, starts_on: '2030-01-31' })).status, 201);

  // After the period it ends by itself.
  f.time.now = new Date('2030-01-31T06:00:00Z');
  assert.equal((await customerView()).promoted, undefined);
});

test('providers buy ad and subscription packages for their services, and customers see them on the services page', async (t) => {
  const f = await packagesSetup(t);
  const provider = await f.register('provider-packages@example.test', 'provider');
  await provider.request('/api/provider/categories', { categories: ['photography'] }, 'PUT');
  const definition = { category: 'photography', name: 'تصوير الأعراس', description: '', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'non_refundable', cancellation_days: 1 };
  const service = (await provider.request('/api/provider/services', { ...definition, active: true })).body.service;
  const draft = (await provider.request('/api/provider/services', { ...definition, name: 'مسودة', active: false })).body.service;
  // Customers see a provider once the administrator has approved them.
  f.app.db.prepare('INSERT OR IGNORE INTO provider_commissions(provider_id,rate) VALUES(?,10)').run(provider.id);

  // The admin chooses who a package is for; a provider ad can only go on the services page.
  assert.equal((await f.admin('/api/admin/packages', { kind: 'ad', audience: 'provider', name: 'x', placement: 'search_top', duration_days: 7, price: 5 })).body.code, 'invalid_ad_placement');
  assert.equal((await f.admin('/api/admin/packages', { kind: 'ad', audience: 'guest', name: 'x', placement: 'services_top', duration_days: 7, price: 5 })).body.code, 'invalid_package_audience');
  const ad = (await f.admin('/api/admin/packages', { kind: 'ad', audience: 'provider', name: 'أعلى صفحة الخدمات', placement: 'services_top', duration_days: 7, price: 5 })).body.package;
  const plan = (await f.admin('/api/admin/packages', { kind: 'subscription', audience: 'provider', name: 'خدمة مميزة', duration_days: 30, price: 10 })).body.package;
  const venuePlan = (await f.admin('/api/admin/packages', { kind: 'subscription', name: 'قاعة مميزة', duration_days: 30, price: 10 })).body.package;
  assert.equal(venuePlan.audience, 'owner');
  // Editing cannot move a package to the other audience.
  assert.equal((await f.admin(`/api/admin/packages/${plan.id}`, { audience: 'owner', name: 'خدمة مميزة' }, 'PATCH')).body.package.audience, 'provider');

  // Each side sees only its own packages.
  assert.deepEqual((await provider.request('/api/bootstrap')).body.ownerPackages.map((item) => item.id).sort(), [ad.id, plan.id].sort());
  assert.deepEqual((await f.owner.request('/api/bootstrap')).body.ownerPackages.map((item) => item.id), [venuePlan.id]);
  assert.equal((await provider.request('/api/package-orders', { package_id: venuePlan.id, service_id: service.id })).body.code, 'package_not_found');
  assert.equal((await f.owner.request('/api/package-orders', { package_id: plan.id, venue_id: f.venue.id })).body.code, 'package_not_found');
  assert.equal((await provider.request('/api/package-orders', { package_id: plan.id, service_id: draft.id })).body.code, 'service_not_active');
  assert.equal((await f.owner.request('/api/package-orders', { package_id: venuePlan.id, venue_id: f.venue.id })).status, 201);

  const adOrder = await provider.request('/api/package-orders', { package_id: ad.id, service_id: service.id, title: 'خصم الشتاء', image_data_url: PNG });
  assert.equal(adOrder.status, 201, JSON.stringify(adOrder.body));
  assert.equal(adOrder.body.order.service_id, service.id);
  assert.equal(adOrder.body.order.venue_id, null);
  await f.payByCard(provider, adOrder.body.order.id);
  assert.equal(f.order(adOrder.body.order.id).status, 'active');
  assert.equal(f.order(adOrder.body.order.id).ad_id, null);

  const subscription = await provider.request('/api/package-orders', { package_id: plan.id, service_id: service.id });
  await f.payByCard(provider, subscription.body.order.id);
  assert.equal((await provider.request('/api/package-orders', { package_id: plan.id, service_id: service.id, starts_on: '2030-01-10' })).body.code, 'subscription_overlap');
  const mine = (await provider.request('/api/bootstrap')).body.packageOrders.find((order) => order.id === subscription.body.order.id);
  assert.equal(mine.service_name, 'تصوير الأعراس');

  const customerView = async () => (await f.customer.request('/api/bootstrap')).body;
  let view = await customerView();
  assert.deepEqual(view.serviceAds.map((item) => [item.title, item.provider_id, item.category]), [['خصم الشتاء', provider.id, 'photography']]);
  assert.ok(view.serviceAds[0].image_path.startsWith('/media/'));
  assert.equal(view.providerServices.find((item) => item.id === service.id)?.promoted, true);
  assert.equal(view.ownerPackages, undefined);

  // A switched-off service takes its ad down; both end by themselves after their period.
  f.app.db.prepare('UPDATE provider_services SET active=0 WHERE id=?').run(service.id);
  assert.deepEqual((await customerView()).serviceAds, []);
  f.app.db.prepare('UPDATE provider_services SET active=1 WHERE id=?').run(service.id);
  f.time.now = new Date('2030-02-01T06:00:00Z');
  view = await customerView();
  assert.deepEqual(view.serviceAds, []);
  assert.equal(view.providerServices.find((item) => item.id === service.id)?.promoted, undefined);
});

test('a registration waiver can last a set time, be changed and be taken back', async (t) => {
  const f = await packagesSetup(t);
  assert.equal((await f.admin('/api/admin/package-settings', { registration_fee: 15, registration_roles: ['provider'] }, 'PUT')).status, 200);
  const provider = await f.register('provider@example.test', 'provider');
  const due = async () => (await provider.request('/api/bootstrap')).body.packageSettings.registration_due;
  assert.equal((await f.admin(`/api/admin/users/${provider.id}/registration-waiver`, { days: -2 })).body.code, 'invalid_waiver_days');
  const waived = await f.admin(`/api/admin/users/${provider.id}/registration-waiver`, { days: 30, reason: 'شريك مؤسس' });
  assert.equal(waived.status, 200, JSON.stringify(waived.body));
  const id = waived.body.order.id;
  assert.deepEqual([waived.body.order.starts_on, waived.body.order.ends_on, waived.body.order.review_reason], ['2030-01-01', '2030-01-30', 'شريك مؤسس']);
  assert.equal(await due(), false);

  // Made permanent, then after the 30 days it still holds.
  assert.equal((await f.admin(`/api/admin/package-orders/${id}/waiver`, { days: 0 }, 'PATCH')).body.order.ends_on, '');
  f.time.now = new Date('2030-03-01T06:00:00Z');
  assert.equal(await due(), false);
  // Shortened to a period that is already over: refused.
  assert.equal((await f.admin(`/api/admin/package-orders/${id}/waiver`, { days: 10 }, 'PATCH')).body.code, 'invalid_waiver_days');

  // Taken back: the provider is told and has to pay before publishing.
  assert.equal((await f.admin(`/api/admin/package-orders/${id}/stop`, { reason: 'انتهت الشراكة' })).status, 200);
  assert.equal(f.order(id).status, 'cancelled');
  assert.equal(await due(), true);
  assert.ok(f.app.db.prepare("SELECT 1 FROM notifications WHERE user_id=? AND title LIKE 'ألغت الإدارة إعفاءك%'").get(provider.id));
  assert.equal((await f.admin(`/api/admin/package-orders/${id}/waiver`, { days: 0 }, 'PATCH')).status, 404);
});

test('ads carry a picture, set by the admin or by the owner who bought them', async (t) => {
  const f = await packagesSetup(t);
  const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200 * 1024, 1)]).toString('base64')}`;
  // The admin's own ad, with a picture larger than an ordinary request.
  const created = await f.admin('/api/ads', { venue_id: f.venue.id, title: 'عرض الصيف', placement: 'offers', starts_on: '2030-01-01', ends_on: '2030-01-20', image_data_url: JPEG });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const picture = created.body.ad.image_path;
  assert.match(picture, /^\/media\/[a-f0-9]{40}\.jpg$/);
  assert.equal((await fetch(`${f.baseUrl}${picture}`)).status, 200);
  assert.equal((await f.admin('/api/ads', { venue_id: f.venue.id, title: 'x', placement: 'offers', starts_on: '2030-01-01', ends_on: '2030-01-02', image_data_url: 'data:image/png;base64,AAAA' })).body.code, 'invalid_ad_image');
  assert.equal((await f.admin(`/api/ads/${created.body.ad.id}`, { remove_image: true }, 'PATCH')).body.ad.image_path, '');

  // An owner attaches a picture when ordering, and changes it while the ad runs.
  const pack = (await f.admin('/api/admin/packages', { kind: 'ad', name: 'العروض أسبوع', placement: 'offers', duration_days: 7, price: 5 })).body.package;
  const ordered = await f.owner.request('/api/package-orders', { package_id: pack.id, venue_id: f.venue.id, title: 'خصم', image_data_url: JPEG });
  assert.equal(ordered.status, 201, JSON.stringify(ordered.body));
  assert.match(ordered.body.order.image_path, /^\/media\//);
  await f.payByCard(f.owner, ordered.body.order.id);
  const adId = f.order(ordered.body.order.id).ad_id;
  const adPicture = () => f.app.db.prepare('SELECT image_path FROM ads WHERE id=?').get(adId).image_path;
  assert.equal(adPicture(), ordered.body.order.image_path);
  const changed = await f.owner.request(`/api/package-orders/${ordered.body.order.id}/image`, { image_data_url: PNG }, 'PUT');
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(adPicture(), changed.body.order.image_path);
  assert.notEqual(adPicture(), ordered.body.order.image_path);
  assert.equal((await f.customer.request(`/api/package-orders/${ordered.body.order.id}/image`, { image_data_url: PNG }, 'PUT')).status, 403);
  assert.equal((await f.owner.request(`/api/package-orders/${ordered.body.order.id}/image`, { image_data_url: '' }, 'PUT')).status, 200);
  assert.equal(adPicture(), '');
  // A bank receipt photo of a few megabytes is accepted.
  const big = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3 * 1024 * 1024, 2)]).toString('base64')}`;
  await f.admin('/api/admin/package-settings', { registration_fee: 0, bank_name: 'بنك مسقط', bank_account_name: 'Ons LLC', bank_iban: 'OM810180000001299123456' }, 'PUT');
  const second = (await f.owner.request('/api/package-orders', { package_id: pack.id, venue_id: f.venue.id, title: 'خصم ٢' })).body.order;
  const receipt = await f.owner.request(`/api/package-orders/${second.id}/receipt`, { receipt_data_url: big });
  assert.equal(receipt.status, 200, JSON.stringify(receipt.body));
});

test('the registration fee is paid before the first publication, and the admin can waive it', async (t) => {
  const f = await packagesSetup(t);
  assert.equal((await f.admin('/api/admin/package-settings', { registration_fee: -1 }, 'PUT')).body.code, 'invalid_registration_fee');
  assert.equal((await f.admin('/api/admin/package-settings', { registration_fee: 15, registration_roles: ['provider'] }, 'PUT')).status, 200);
  // Owners are not charged in this setting, and an owner with a published venue never is.
  assert.equal((await f.owner.request('/api/bootstrap')).body.packageSettings.registration_due, false);

  const provider = await f.register('provider@example.test', 'provider');
  await provider.request('/api/provider/categories', { categories: ['photography'] }, 'PUT');
  const definition = { category: 'photography', name: 'تصوير', description: '', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'non_refundable', cancellation_days: 1 };
  assert.equal((await provider.request('/api/bootstrap')).body.packageSettings.registration_due, true);
  const blocked = await provider.request('/api/provider/services', { ...definition, active: true });
  assert.equal(blocked.status, 402);
  assert.equal(blocked.body.code, 'registration_fee_required');
  // A draft service can still be prepared.
  assert.equal((await provider.request('/api/provider/services', { ...definition, active: false })).status, 201);

  const fee = await provider.request('/api/package-orders', { kind: 'registration' });
  assert.equal(fee.status, 201, JSON.stringify(fee.body));
  assert.equal(fee.body.order.price, 15);
  assert.equal((await provider.request('/api/package-orders', { kind: 'registration' })).body.order.id, fee.body.order.id);
  await f.payByCard(provider, fee.body.order.id);
  assert.equal(f.order(fee.body.order.id).payment_status, 'paid');
  assert.equal((await provider.request('/api/provider/services', { ...definition, active: true })).status, 201);
  assert.equal((await provider.request('/api/package-orders', { kind: 'registration' })).body.code, 'registration_already_paid');

  const second = await f.register('provider2@example.test', 'provider');
  await second.request('/api/provider/categories', { categories: ['photography'] }, 'PUT');
  assert.equal((await f.admin(`/api/admin/users/${second.id}/registration-waiver`, {})).status, 200);
  assert.equal((await second.request('/api/provider/services', { ...definition, active: true })).status, 201);
  assert.equal((await f.admin(`/api/admin/users/${second.id}/registration-waiver`, {})).body.code, 'registration_already_paid');
});

function fakeGraph() {
  const requests = [];
  const fetchImpl = async (url, { method, headers, body }) => {
    requests.push({ url, method, headers, body: body ? JSON.parse(body) : null });
    const reply = (status, data) => ({ ok: status < 400, status, json: async () => data });
    if (fetchImpl.reject) return reply(401, { error: { message: 'Invalid OAuth access token.' } });
    if (url.includes('/message_templates') && method === 'GET') {
      return reply(200, { data: [...templates.entries()].map(([name, status]) => ({ id: `tpl-${name}`, name, language: 'ar', status })) });
    }
    if (url.includes('/message_templates')) {
      const created = JSON.parse(body);
      templates.set(created.name, 'PENDING');
      return reply(200, { id: `tpl-${created.name}`, status: 'PENDING', category: created.category });
    }
    if (method === 'GET') return reply(200, { display_phone_number: '+968 7170 0000', verified_name: 'Ons', id: '1234567890' });
    return reply(200, { messages: [{ id: `wamid.test-${requests.length}` }] });
  };
  // Templates Meta knows, by name: the review request was approved in WhatsApp Manager beforehand.
  const templates = new Map([['ons_review_request', 'APPROVED']]);
  return { requests, fetchImpl, templates };
}

test('only the admin connects WhatsApp, and customers get one review request the day after their event', async (t) => {
  const graph = fakeGraph();
  const emails = [];
  const f = await packagesSetup(t, { whatsappFetch: graph.fetchImpl, emailSender: async (message) => { emails.push(message); } });
  const connection = { phone_number_id: '1234567890', waba_id: '9876543210', access_token: 'EAAG-test-token-1234567890' };
  assert.equal((await f.owner.request('/api/admin/whatsapp', connection, 'PUT')).status, 403);
  graph.fetchImpl.reject = true;
  assert.equal((await f.admin('/api/admin/whatsapp', connection, 'PUT')).body.code, 'whatsapp_rejected');
  graph.fetchImpl.reject = false;
  const connected = await f.admin('/api/admin/whatsapp', connection, 'PUT');
  assert.equal(connected.status, 200, JSON.stringify(connected.body));
  assert.equal(connected.body.display_phone, '+968 7170 0000');
  // Connecting reads the templates' approval from Meta.
  const templateState = (id) => connected.body.templates.find((item) => item.id === id);
  assert.equal(templateState('review').meta_status, 'APPROVED');
  assert.equal(templateState('thanks').meta_status, 'draft');
  assert.equal(JSON.stringify(connected.body).includes(connection.access_token), false);
  assert.equal(JSON.stringify((await f.admin('/api/bootstrap')).body.whatsapp).includes(connection.access_token), false);
  assert.equal(f.app.db.prepare('SELECT ciphertext FROM whatsapp_settings').get().ciphertext.includes('EAAG'), false);
  // Saving again without the token keeps the stored one.
  assert.equal((await f.admin('/api/admin/whatsapp', { ...connection, access_token: '' }, 'PUT')).status, 200);
  assert.equal(graph.requests.at(-1).headers.Authorization, `Bearer ${connection.access_token}`);
  assert.equal((await f.admin('/api/admin/whatsapp/test', { phone: '91234567' })).status, 200);
  assert.equal(graph.requests.at(-1).body.to, '96891234567');

  // A paid booking on 3 January: the request goes out on the 4th, from 10:00 Oman time.
  f.app.db.prepare("UPDATE users SET phone='+96891234567' WHERE email='customer@example.test'").run();
  const created = await f.customer.request('/api/bookings', { venue_id: f.venue.id, date: '2030-01-03', guests: 10, package: 'أساسية' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  assert.equal((await f.owner.request(`/api/bookings/${bookingId}/approve`, {})).status, 200);
  const started = await f.customer.request(`/api/bookings/${bookingId}/thawani-checkout`, {});
  f.thawani.pay(new URL(started.body.url).pathname.split('/').at(-1));
  await f.app.runDueWork();
  const messages = () => graph.requests.filter((item) => item.body?.type === 'template' && item.body.to === '96891234567' && item.body.template.components[0].parameters[2].text.includes(`review=${bookingId}`));
  assert.equal(messages().length, 0);
  f.time.now = new Date('2030-01-04T05:00:00Z');
  await f.app.runDueWork();
  assert.equal(messages().length, 0);
  f.time.now = new Date('2030-01-04T07:00:00Z');
  await f.app.runDueWork();
  assert.equal(messages().length, 1);
  const [name, venueName, link] = messages()[0].body.template.components[0].parameters.map((item) => item.text);
  assert.equal(name, 'حساب اختبار');
  assert.equal(venueName, f.venue.name);
  assert.match(link, new RegExp(`\\?review=${bookingId}$`));
  assert.equal(messages()[0].body.template.name, 'ons_review_request');
  await f.app.runDueWork();
  assert.equal(messages().length, 1);
  assert.equal(f.app.db.prepare("SELECT status FROM review_requests WHERE booking_id=?").get(bookingId).status, 'sent');

  // Switched off, the request falls back to email.
  assert.equal((await f.admin('/api/admin/whatsapp/enabled', { enabled: false }, 'PUT')).status, 200);
  f.app.db.prepare('DELETE FROM review_requests').run();
  await f.app.runDueWork();
  assert.equal(messages().length, 1);
  assert.ok(emails.some((message) => message.to === 'customer@example.test' && message.text.includes(`review=${bookingId}`)));

  assert.equal((await f.admin('/api/admin/whatsapp', undefined, 'DELETE')).body.connected, false);
});

test('Meta reports delivery to a signed webhook, and a failed message says why', async (t) => {
  const graph = fakeGraph();
  const f = await packagesSetup(t, { whatsappFetch: graph.fetchImpl });
  const secret = '0123456789abcdef0123456789abcdef';
  assert.equal((await f.admin('/api/admin/whatsapp/webhook', { app_secret: secret }, 'PUT')).body.code, 'whatsapp_not_connected');
  await f.admin('/api/admin/whatsapp', { phone_number_id: '1234567890', waba_id: '9876543210', access_token: 'EAAG-test-token-1234567890' }, 'PUT');
  assert.equal((await f.admin('/api/admin/whatsapp/webhook', { app_secret: 'short' }, 'PUT')).body.code, 'invalid_app_secret');
  assert.equal((await f.owner.request('/api/admin/whatsapp/webhook', { app_secret: secret }, 'PUT')).status, 403);
  const saved = await f.admin('/api/admin/whatsapp/webhook', { app_secret: secret }, 'PUT');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const hook = saved.body.webhook;
  assert.equal(hook.configured, true);
  // Saving subscribes the business account to the app, or Meta never reports on its messages.
  assert.ok(graph.requests.some((item) => item.method === 'POST' && item.url.endsWith('/9876543210/subscribed_apps')));
  assert.ok(hook.subscribed_at);
  assert.equal(hook.subscribe_error, '');
  graph.fetchImpl.reject = true;
  const retried = await f.admin('/api/admin/whatsapp/webhook/subscribe', {});
  graph.fetchImpl.reject = false;
  assert.equal(retried.body.webhook.subscribed_at, '');
  assert.match(retried.body.webhook.subscribe_error, /Meta/);
  assert.ok((await f.admin('/api/admin/whatsapp/webhook/subscribe', {})).body.webhook.subscribed_at);
  assert.match(hook.url, /\/api\/whatsapp\/webhook$/);
  assert.equal(JSON.stringify(saved.body).includes(secret), false);
  assert.equal(f.app.db.prepare('SELECT ciphertext FROM whatsapp_settings').get().ciphertext.includes(secret), false);
  // Saving the number again keeps the secret and the token Meta was given.
  await f.admin('/api/admin/whatsapp', { phone_number_id: '1234567890', waba_id: '9876543210', access_token: '' }, 'PUT');
  assert.equal((await f.admin('/api/admin/whatsapp')).body.webhook.verify_token, hook.verify_token);

  const challenge = (token) => fetch(`${f.baseUrl}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=4242`);
  const good = await challenge(hook.verify_token);
  assert.equal(good.status, 200);
  assert.equal(await good.text(), '4242');
  assert.equal((await challenge('wrong-token')).status, 403);

  assert.equal((await f.admin('/api/admin/whatsapp/test', { phone: '91234567' })).status, 200);
  const sent = f.app.db.prepare("SELECT * FROM whatsapp_messages WHERE purpose='test'").get();
  assert.equal(sent.status, 'accepted');
  const report = (status, extra = {}) => JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages',
    value: { statuses: [{ id: sent.id, status, recipient_id: '96891234567', ...extra }] } }] }] });
  const post = (raw, key = secret) => fetch(`${f.baseUrl}/api/whatsapp/webhook`, { method: 'POST', body: raw,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', key).update(raw).digest('hex')}` } });
  assert.equal((await post(report('delivered'), 'ffffffffffffffffffffffffffffffff')).status, 401);
  assert.equal(f.app.db.prepare('SELECT status FROM whatsapp_messages WHERE id=?').get(sent.id).status, 'accepted');
  assert.equal((await post(report('delivered'))).status, 200);
  assert.equal(f.app.db.prepare('SELECT status FROM whatsapp_messages WHERE id=?').get(sent.id).status, 'delivered');
  // A late "sent" never moves a delivered message back.
  await post(report('sent'));
  assert.equal(f.app.db.prepare('SELECT status FROM whatsapp_messages WHERE id=?').get(sent.id).status, 'delivered');

  f.app.db.prepare("UPDATE whatsapp_messages SET status='sent' WHERE id=?").run(sent.id);
  await post(report('failed', { errors: [{ code: 131049, title: 'This message was not delivered to maintain healthy ecosystem engagement.' }] }));
  const failed = f.app.db.prepare('SELECT * FROM whatsapp_messages WHERE id=?').get(sent.id);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error_code, '131049');
  assert.ok(failed.error_detail.length > 0 && !failed.error_detail.includes('ecosystem'));
  const shown = (await f.admin('/api/admin/whatsapp')).body;
  assert.ok(shown.webhook.last_event_at);
  const listed = shown.messages.find((item) => item.status === 'failed');
  assert.equal(listed.error_code, '131049');
  assert.equal(listed.phone.includes('91234567'), false);
  assert.match(listed.phone, /4567$/);
});

test('the launch reset clears every account, venue and booking, keeps the setup, and leaves a backup', async (t) => {
  const f = await packagesSetup(t);
  const created = await f.customer.request('/api/bookings', { venue_id: f.venue.id, date: '2030-01-03', guests: 10, package: 'أساسية' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const uploaded = await f.owner.request(`/api/venues/${f.venue.id}/image`, { data_url: PNG });
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
  const uploads = path.join(path.dirname(f.app.db.prepare('PRAGMA database_list').get().file), 'uploads');
  const picture = uploaded.body.image.split('/').at(-1);
  assert.ok((await readdir(uploads)).includes(picture));

  assert.equal((await f.owner.request('/api/admin/launch-reset')).status, 403);
  const preview = (await f.admin('/api/admin/launch-reset')).body;
  assert.ok(preview.accounts >= 2 && preview.venues >= 1 && preview.bookings === 1);
  assert.equal((await f.admin('/api/admin/launch-reset', { password: PASSWORD, phrase: 'نعم' })).body.code, 'confirmation_required');
  assert.equal((await f.admin('/api/admin/launch-reset', { password: 'wrong-password', phrase: preview.phrase })).body.code, 'invalid_password');
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n, 1);

  const done = await f.admin('/api/admin/launch-reset', { password: PASSWORD, phrase: preview.phrase });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const count = (table) => f.app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  assert.equal(count("users WHERE role<>'admin'"), 0);
  assert.equal(count('venues'), 0);
  assert.equal(count('bookings'), 0);
  assert.ok(count('facilities') > 0 && count('review_criteria') > 0 && count('faqs') > 0 && count('venue_types') > 0);
  assert.equal((await f.admin('/api/admin/thawani/credentials')).body.configured ?? true, true);
  assert.equal((await readdir(uploads)).includes(picture), false);
  const backups = await readdir(path.join(path.dirname(uploads), 'backups'));
  assert.ok(backups.includes(done.body.backup));
  // The administrator stays signed in, and a restart does not bring the sample venues back.
  assert.equal((await f.admin('/api/bootstrap')).status, 200);
  const restarted = await createRiwaqApp({ dbPath: f.app.db.prepare('PRAGMA database_list').get().file, uploadsDirectory: uploads,
    adminEmail: 'admin@example.test', adminPassword: PASSWORD, log: () => {} });
  try {
    assert.equal(restarted.db.prepare('SELECT COUNT(*) AS n FROM venues').get().n, 0);
    assert.equal(restarted.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role<>'admin'").get().n, 0);
  } finally {
    restarted.db.close();
  }
});

test('owners renew a package in its last days, are reminded before it ends, and a yearly registration fee is renewed', async (t) => {
  const f = await packagesSetup(t);
  assert.equal((await f.admin('/api/admin/package-settings', { registration_fee: 0, renewal_reminder_days: 40 }, 'PUT')).body.code, 'invalid_reminder_days');
  assert.equal((await f.admin('/api/admin/package-settings', { registration_fee: 0, renewal_reminder_days: 5 }, 'PUT')).status, 200);
  const plan = (await f.admin('/api/admin/packages', { kind: 'subscription', name: 'اشتراك شهرين', duration_days: 60, price: 20 })).body.package;
  const first = (await f.owner.request('/api/package-orders', { package_id: plan.id, venue_id: f.venue.id })).body.order;
  await f.payByCard(f.owner, first.id);
  assert.equal(f.order(first.id).ends_on, '2030-03-01');
  const ownerOrder = async (id) => (await f.owner.request('/api/bootstrap')).body.packageOrders.find((order) => order.id === id);
  // Too early: renewal opens 30 days before the end.
  assert.equal((await ownerOrder(first.id)).can_renew, false);
  assert.equal((await f.owner.request(`/api/package-orders/${first.id}/renew`, {})).body.code, 'not_renewable');

  // Five days before the end the owner is reminded once.
  const reminders = () => f.app.db.prepare("SELECT title FROM notifications WHERE user_id=? AND title LIKE 'تنتهي%'").all(f.owner.id);
  f.time.now = new Date('2030-02-20T06:00:00Z');
  await f.app.runDueWork();
  assert.equal(reminders().length, 0);
  f.time.now = new Date('2030-02-25T06:00:00Z');
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.deepEqual(reminders().map((row) => row.title), ['تنتهي باقة «اشتراك شهرين» قريبًا']);

  // The renewal starts the day after the current period, at the package's price of today.
  assert.equal((await f.admin(`/api/admin/packages/${plan.id}`, { price: 25 }, 'PATCH')).status, 200);
  assert.equal((await ownerOrder(first.id)).can_renew, true);
  const renewed = await f.owner.request(`/api/package-orders/${first.id}/renew`, {});
  assert.equal(renewed.status, 201, JSON.stringify(renewed.body));
  assert.deepEqual([renewed.body.order.starts_on, renewed.body.order.ends_on, renewed.body.order.price, renewed.body.order.renews_order_id],
    ['2030-03-02', '2030-04-30', 25, first.id]);
  assert.equal((await f.owner.request(`/api/package-orders/${first.id}/renew`, {})).body.order.id, renewed.body.order.id);
  await f.payByCard(f.owner, renewed.body.order.id);
  assert.deepEqual([f.order(renewed.body.order.id).status, f.order(renewed.body.order.id).starts_on], ['active', '2030-03-02']);
  assert.equal((await ownerOrder(first.id)).can_renew, false);
  assert.equal((await f.owner.request(`/api/package-orders/${first.id}/renew`, {})).body.code, 'already_renewed');

  // A registration fee valid for a year has to be renewed when it ends.
  assert.equal((await f.admin('/api/admin/package-settings', { registration_fee: 15, registration_roles: ['provider'], registration_days: 365 }, 'PUT')).status, 200);
  const provider = await f.register('provider@example.test', 'provider');
  await provider.request('/api/provider/categories', { categories: ['photography'] }, 'PUT');
  const service = { category: 'photography', name: 'تصوير', description: '', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'non_refundable', cancellation_days: 1 };
  const fee = (await provider.request('/api/package-orders', { kind: 'registration' })).body.order;
  await f.payByCard(provider, fee.id);
  assert.deepEqual([f.order(fee.id).starts_on, f.order(fee.id).ends_on], ['2030-02-25', '2031-02-24']);
  assert.equal((await provider.request('/api/provider/services', { ...service, active: true })).status, 201);
  f.time.now = new Date('2031-02-26T06:00:00Z');
  const settings = (await provider.request('/api/bootstrap')).body.packageSettings;
  assert.equal(settings.registration_due, true);
  assert.equal((await provider.request('/api/provider/services', { ...service, name: 'تصوير فيديو', active: true })).body.code, 'registration_fee_required');
  const again = await provider.request(`/api/package-orders/${fee.id}/renew`, {});
  assert.equal(again.status, 201, JSON.stringify(again.body));
  await f.payByCard(provider, again.body.order.id);
  assert.deepEqual([f.order(again.body.order.id).starts_on, f.order(again.body.order.id).ends_on], ['2031-02-26', '2032-02-25']);
  assert.equal((await provider.request('/api/bootstrap')).body.packageSettings.registration_due, false);
});

test('the admin edits WhatsApp templates, sends them to Meta, and only approved ones go out by themselves', async (t) => {
  const graph = fakeGraph();
  const f = await packagesSetup(t, { whatsappFetch: graph.fetchImpl });
  assert.equal((await f.admin('/api/admin/whatsapp', { phone_number_id: '1234567890', waba_id: '9876543210', access_token: 'EAAG-test-token-1234567890' }, 'PUT')).status, 200);
  f.app.db.prepare("UPDATE users SET phone='91234567' WHERE email='customer@example.test'").run();
  const edit = (id, body) => f.admin(`/api/admin/whatsapp/templates/${id}`, body, 'PATCH');

  // Meta's rules are checked here first.
  assert.equal((await edit('thanks', { body: 'شكرًا {{1}} على حجز {{2}} معنا.' })).body.code, 'invalid_template_body');
  assert.equal((await edit('thanks', { body: '{{1}} شكرًا لحجزك {{2}} يوم {{3}} معنا.' })).body.code, 'invalid_template_body');
  assert.equal((await edit('thanks', { body: 'شكرًا لحجزك {{2}} يوم {{3}} يا {{1}}' })).body.code, 'invalid_template_body');
  assert.equal((await edit('thanks', { name: 'Bad Name' })).body.code, 'invalid_template_name');
  const edited = await edit('thanks', { body: 'أهلًا {{1}}، تأكد حجزك في {{2}} ليوم {{3}}. شكرًا لثقتك بأنس.', enabled: true });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  const submitted = await f.admin('/api/admin/whatsapp/templates/thanks/submit', {});
  assert.equal(submitted.body.template.meta_status, 'PENDING');
  const request = graph.requests.at(-1);
  assert.match(request.url, /9876543210\/message_templates$/);
  assert.deepEqual([request.body.name, request.body.category, request.body.components[0].example.body_text[0].length], ['ons_booking_thanks', 'UTILITY', 3]);

  // A paid booking: no thanks while Meta has not approved the template.
  const created = await f.customer.request('/api/bookings', { venue_id: f.venue.id, date: '2030-01-03', guests: 10, package: 'أساسية' });
  const bookingId = created.body.booking.id;
  await f.owner.request(`/api/bookings/${bookingId}/approve`, {});
  const started = await f.customer.request(`/api/bookings/${bookingId}/thawani-checkout`, {});
  f.thawani.pay(new URL(started.body.url).pathname.split('/').at(-1));
  await f.app.runDueWork();
  const sentWith = (name) => graph.requests.filter((item) => item.body?.type === 'template' && item.body.template.name === name);
  assert.equal(sentWith('ons_booking_thanks').length, 0);
  graph.templates.set('ons_booking_thanks', 'APPROVED');
  const synced = await f.admin('/api/admin/whatsapp/templates/sync', {});
  assert.equal(synced.body.templates.find((item) => item.id === 'thanks').meta_status, 'APPROVED');
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.equal(sentWith('ons_booking_thanks').length, 1);
  assert.deepEqual(sentWith('ons_booking_thanks')[0].body.template.components[0].parameters.map((item) => item.text), ['حساب اختبار', f.venue.name, '2030-01-03']);
  assert.equal(sentWith('ons_booking_thanks')[0].body.to, '96891234567');

  // The reminder goes the day before the event.
  assert.equal((await f.admin('/api/admin/whatsapp/templates/booking_reminder/enabled', { enabled: true }, 'PUT')).status, 200);
  await f.admin('/api/admin/whatsapp/templates/booking_reminder/submit', {});
  graph.templates.set('ons_booking_reminder', 'APPROVED');
  await f.admin('/api/admin/whatsapp/templates/sync', {});
  await f.app.runDueWork();
  assert.equal(sentWith('ons_booking_reminder').length, 0);
  f.time.now = new Date('2030-01-02T06:00:00Z');
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.equal(sentWith('ons_booking_reminder').length, 1);
  assert.equal(sentWith('ons_booking_reminder')[0].body.template.components[0].parameters.length, 4);

  // Offers reach only the people who agreed to receive them.
  assert.equal((await f.admin('/api/admin/whatsapp/templates/promotion-default/broadcast', { audience: 'customers' })).body.code, 'template_not_approved');
  await f.admin('/api/admin/whatsapp/templates/promotion-default/submit', {});
  assert.equal(graph.requests.at(-1).body.category, 'MARKETING');
  graph.templates.set('ons_offer', 'APPROVED');
  await f.admin('/api/admin/whatsapp/templates/sync', {});
  assert.equal((await f.admin('/api/admin/whatsapp/templates/promotion-default/broadcast', { audience: 'customers' })).body.code, 'empty_audience');
  assert.equal((await f.customer.request('/api/account/whatsapp-offers', { enabled: true }, 'PUT')).status, 200);
  assert.equal((await f.customer.request('/api/bootstrap')).body.user.whatsapp_offers, true);
  const campaign = await f.admin('/api/admin/whatsapp/templates/promotion-default/broadcast', { audience: 'customers' });
  assert.equal(campaign.status, 201, JSON.stringify(campaign.body));
  assert.equal(campaign.body.recipients, 1);
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.equal(sentWith('ons_offer').length, 1);
  assert.equal((await f.admin('/api/admin/whatsapp')).body.broadcasts[0].sent, 1);

  // Offers to chosen accounts still need their consent; a service notice reaches anyone with a phone number.
  f.app.db.prepare("UPDATE users SET phone='92345678' WHERE id=?").run(f.owner.id);
  const offerToOwner = await f.admin('/api/admin/whatsapp/templates/promotion-default/broadcast', { user_ids: [f.owner.id] });
  assert.equal(offerToOwner.body.code, 'empty_audience');
  const notice = 'notice-default';
  assert.equal((await f.admin(`/api/admin/whatsapp/templates/${notice}/broadcast`, { audience: 'owners' })).body.code, 'template_not_approved');
  await f.admin(`/api/admin/whatsapp/templates/${notice}/submit`, {});
  assert.equal(graph.requests.at(-1).body.category, 'UTILITY');
  graph.templates.set('ons_account_notice', 'APPROVED');
  await f.admin('/api/admin/whatsapp/templates/sync', {});
  const toOwners = await f.admin(`/api/admin/whatsapp/templates/${notice}/broadcast`, { audience: 'owners' });
  assert.equal(toOwners.status, 201, JSON.stringify(toOwners.body));
  assert.equal(toOwners.body.recipients, 1);
  const chosen = await f.admin(`/api/admin/whatsapp/templates/${notice}/broadcast`, { user_ids: [f.customer.id, f.owner.id, 'missing-user'] });
  assert.deepEqual([chosen.body.recipients, chosen.body.left_out], [2, 1]);
  assert.equal((await f.admin(`/api/admin/whatsapp/templates/${notice}/broadcast`, { user_ids: [] })).body.code, 'invalid_recipients');
  await f.app.runDueWork();
  const notices = sentWith('ons_account_notice').map((item) => item.body.to).sort();
  assert.deepEqual(notices, ['96891234567', '96892345678', '96892345678']);
  // Each send is listed for the admin.
  assert.equal((await f.admin('/api/admin/whatsapp')).body.broadcasts.length, 3);

  // Offer templates can be added and removed; the basic ones cannot be removed.
  const extra = await f.admin('/api/admin/whatsapp/templates', { name: 'ons_eid_offer', body: 'مرحبًا {{1}}، بدأت عروض العيد في أنس. احجز الآن.' });
  assert.equal(extra.status, 201, JSON.stringify(extra.body));
  assert.equal((await f.admin(`/api/admin/whatsapp/templates/${extra.body.template.id}`, undefined, 'DELETE')).body.deleted, true);
  assert.equal((await f.admin('/api/admin/whatsapp/templates/review', undefined, 'DELETE')).body.code, 'template_required');
  assert.equal((await f.owner.request('/api/admin/whatsapp/templates/sync', {})).status, 403);
});

test('people sign up and sign in with their phone number and a WhatsApp code, when the administrator allows it', async (t) => {
  const graph = fakeGraph();
  // The real code sender, so the codes go out through the fake WhatsApp.
  const f = await packagesSetup(t, { whatsappFetch: graph.fetchImpl, verificationCodeSender: undefined });
  const config = async () => (await fetch(`${f.baseUrl}/api/public-config`)).json();
  const guest = f.client();
  const ask = (identifier, purpose, request = guest) => request('/api/auth/otp/request', { channel: 'phone', identifier, purpose });
  const lastCode = () => graph.requests.filter((item) => item.body?.template?.name === 'ons_verification_code').at(-1)?.body.template.components[0].parameters[0].text;

  // Not before a number is connected and Meta approved the code template.
  assert.equal((await ask('91234567', 'register')).body.code, 'whatsapp_codes_unavailable');
  assert.equal((await f.admin('/api/admin/whatsapp', { phone_number_id: '1234567890', waba_id: '9876543210', access_token: 'EAAG-test-token-1234567890' }, 'PUT')).status, 200);
  assert.equal((await config()).phoneSignup, false);
  const submitted = await f.admin('/api/admin/whatsapp/templates/otp/submit', {});
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  const created = graph.requests.find((item) => item.body?.name === 'ons_verification_code');
  assert.equal(created.body.category, 'AUTHENTICATION');
  assert.deepEqual(created.body.components.map((item) => item.type), ['BODY', 'FOOTER', 'BUTTONS']);
  assert.equal(created.body.components[2].buttons[0].otp_type, 'COPY_CODE');
  graph.templates.set('ons_verification_code', 'APPROVED');
  await f.admin('/api/admin/whatsapp/templates/sync', {});
  assert.equal((await config()).phoneSignup, false, 'still off until the administrator turns the template on');
  assert.equal((await f.admin('/api/admin/whatsapp/templates/otp/enabled', { enabled: true }, 'PUT')).status, 200);
  assert.equal((await config()).phoneSignup, true);
  assert.equal((await f.admin('/api/bootstrap')).body.whatsapp.codes_ready, true);

  // A new account by phone number, with an email address too.
  assert.equal((await ask('81234567', 'register')).body.code, 'invalid_phone');
  const taken = await guest('/api/auth/otp/request', { channel: 'phone', identifier: '91234567', purpose: 'register', email: 'customer@example.test' });
  assert.equal(taken.body.code, 'email_exists', 'a taken email is caught before the code goes out');
  const asked = await ask('91234567', 'register');
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  assert.equal(asked.body.dev_code, undefined);
  const sent = graph.requests.at(-1).body;
  assert.equal(sent.to, '96891234567');
  assert.equal(sent.template.components[1].sub_type, 'url', 'the copy-code button carries the code too');
  const code = lastCode();
  assert.match(code, /^\d{6}$/);
  assert.equal((await guest('/api/auth/otp/verify', { channel: 'phone', identifier: '91234567', code: '000000' })).body.code, 'invalid_verification_code');
  assert.equal((await guest('/api/auth/otp/verify', { channel: 'phone', identifier: '91234567', code })).body.new_account, true);
  const phoneSignup = { channel: 'phone', identifier: '91234567', code, name: 'سالم', role: 'customer', password: PASSWORD };
  // A phone sign-up must give an email too, and one no other account uses.
  assert.equal((await guest('/api/auth/otp/register', phoneSignup)).body.code, 'invalid_email');
  assert.equal((await guest('/api/auth/otp/register', { ...phoneSignup, email: 'customer@example.test' })).body.code, 'email_exists');
  const made = await guest('/api/auth/otp/register', { ...phoneSignup, email: 'Salim@Example.test' });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.user.phone, '+96891234567');
  assert.equal(made.body.user.phone_verified, true);
  assert.equal(made.body.user.email, 'salim@example.test');

  // Signing in: with the number and the password, or with a new WhatsApp code.
  assert.equal((await f.client()('/api/auth/login', { email: '9123 4567', password: PASSWORD })).status, 200);
  assert.equal((await f.client()('/api/auth/login', { email: '91234567', password: 'TsU8w5iwZFpK#7q' })).status, 401);
  const phoneUser = f.client();
  await ask('91234567', 'login', phoneUser);
  const signedIn = await phoneUser('/api/auth/otp/verify', { channel: 'phone', identifier: '+96891234567', code: lastCode() });
  assert.equal(signedIn.body.user.name, 'سالم');
  assert.equal((await ask('91234567', 'register')).body.code, 'phone_exists');

  // A forgotten password comes back with a WhatsApp code to the number.
  const resetCode = async () => { assert.equal((await ask('91234567', 'reset')).status, 200); return lastCode(); };
  const wrong = await guest('/api/auth/password/reset', { channel: 'phone', identifier: '91234567', code: '000000', new_password: 'Nw7#pLq2Xz-Ons' });
  assert.equal(wrong.body.code, 'invalid_verification_code');
  const reset = await guest('/api/auth/password/reset', { channel: 'phone', identifier: '91234567', code: await resetCode(), new_password: 'Nw7#pLq2Xz-Ons' });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.equal((await f.client()('/api/auth/login', { email: '91234567', password: 'Nw7#pLq2Xz-Ons' })).status, 200);
  assert.equal((await f.client()('/api/auth/login', { email: '91234567', password: PASSWORD })).status, 401);
  // An unknown number gets the same answer, and no code is sent.
  const before = graph.requests.length;
  assert.equal((await ask('97654321', 'reset')).status, 200);
  assert.equal(graph.requests.length, before);

  // The administrator requires every new email account to prove a phone number on WhatsApp.
  assert.equal((await f.admin('/api/admin/settings', { require_phone_verification: true }, 'PUT')).status, 200);
  assert.equal((await config()).phoneVerificationRequired, true);
  const emailUser = f.client();
  const emailCode = (await emailUser('/api/auth/otp/request', { channel: 'email', identifier: 'mixed@example.test', purpose: 'register' })).body.dev_code;
  const signUp = (extra) => emailUser('/api/auth/otp/register', { channel: 'email', identifier: 'mixed@example.test', code: emailCode, name: 'منى', role: 'customer', password: PASSWORD, ...extra });
  assert.equal((await signUp({})).body.code, 'phone_verification_required');
  assert.equal((await signUp({ phone: '97654321' })).body.code, 'phone_verification_required');
  await ask('97654321', 'phone', emailUser);
  const both = await signUp({ phone: '97654321', phone_code: lastCode() });
  assert.equal(both.status, 201, JSON.stringify(both.body));
  assert.equal(both.body.user.phone_verified, true);
  assert.equal((await f.client()('/api/auth/register', { name: 'بدون رقم', email: 'nophone@example.test', password: PASSWORD, role: 'customer' })).body.code, 'phone_verification_required');

  // An existing account proves its number from its settings; an account that only typed it loses it.
  f.app.db.prepare("UPDATE users SET phone='+96899887766',phone_verified=0 WHERE id=?").run(f.owner.id);
  await ask('99887766', 'phone', f.customer.request);
  assert.equal((await f.customer.request('/api/account/phone', { phone: '99887766', code: '111111' }, 'PUT')).body.code, 'invalid_verification_code');
  const proven = await f.customer.request('/api/account/phone', { phone: '99887766', code: lastCode() }, 'PUT');
  assert.equal(proven.body.user.phone_verified, true, JSON.stringify(proven.body));
  assert.equal(f.app.db.prepare('SELECT phone FROM users WHERE id=?').get(f.owner.id).phone, '');
  assert.equal((await ask('99887766', 'phone', f.owner.request)).body.code, 'phone_exists');

  // Turning phone sign-up off keeps proving numbers possible.
  assert.equal((await f.admin('/api/admin/settings', { phone_signup: false }, 'PUT')).status, 200);
  assert.equal((await ask('91234567', 'login')).body.code, 'phone_signup_disabled');
  assert.equal((await config()).phoneSignup, false);
  assert.equal((await ask('92223333', 'phone', f.customer.request)).status, 200);
});

test('the owner gets a WhatsApp message for a new request and another once the customer pays', async (t) => {
  const graph = fakeGraph();
  const f = await packagesSetup(t, { whatsappFetch: graph.fetchImpl });
  assert.equal((await f.admin('/api/admin/whatsapp', { phone_number_id: '1234567890', waba_id: '9876543210', access_token: 'EAAG-test-token-1234567890' }, 'PUT')).status, 200);
  f.app.db.prepare("UPDATE users SET phone='92345678' WHERE id=?").run(f.owner.id);
  for (const purpose of ['partner_request', 'partner_confirmed']) {
    assert.equal((await f.admin(`/api/admin/whatsapp/templates/${purpose}/enabled`, { enabled: true }, 'PUT')).status, 200);
    await f.admin(`/api/admin/whatsapp/templates/${purpose}/submit`, {});
  }
  graph.templates.set('ons_new_booking_request', 'APPROVED');
  graph.templates.set('ons_partner_booking_confirmed', 'APPROVED');
  await f.admin('/api/admin/whatsapp/templates/sync', {});
  const sentWith = (name) => graph.requests.filter((item) => item.body?.type === 'template' && item.body.template.name === name);

  const created = await f.customer.request('/api/bookings', { venue_id: f.venue.id, date: '2030-01-03', guests: 10, package: 'أساسية' });
  const bookingId = created.body.booking.id;
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.equal(sentWith('ons_new_booking_request').length, 1);
  assert.equal(sentWith('ons_new_booking_request')[0].body.to, '96892345678');
  assert.deepEqual(sentWith('ons_new_booking_request')[0].body.template.components[0].parameters.map((item) => item.text).slice(1), [f.venue.name, '2030-01-03']);
  assert.equal(sentWith('ons_partner_booking_confirmed').length, 0);

  await f.owner.request(`/api/bookings/${bookingId}/approve`, {});
  const started = await f.customer.request(`/api/bookings/${bookingId}/thawani-checkout`, {});
  f.thawani.pay(new URL(started.body.url).pathname.split('/').at(-1));
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.equal(sentWith('ons_new_booking_request').length, 1);
  assert.equal(sentWith('ons_partner_booking_confirmed').length, 1);
  assert.equal(sentWith('ons_partner_booking_confirmed')[0].body.template.components[0].parameters.at(-1).text, 'حساب اختبار');
});

test('important messages, such as an approved request, reach the customer on WhatsApp too once that template is on', async (t) => {
  const graph = fakeGraph();
  const f = await packagesSetup(t, { whatsappFetch: graph.fetchImpl });
  assert.equal((await f.admin('/api/admin/whatsapp', { phone_number_id: '1234567890', waba_id: '9876543210', access_token: 'EAAG-test-token-1234567890' }, 'PUT')).status, 200);
  f.app.db.prepare("UPDATE users SET phone='+96893456789' WHERE id=?").run(f.customer.id);
  const sentWith = (name) => graph.requests.filter((item) => item.body?.type === 'template' && item.body.template.name === name);

  // Switched off, nothing is queued.
  const first = (await f.customer.request('/api/bookings', { venue_id: f.venue.id, date: '2030-01-03', guests: 10, package: 'أساسية' })).body.booking.id;
  await f.owner.request(`/api/bookings/${first}/approve`, {});
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS count FROM whatsapp_sends WHERE purpose='important'").get().count, 0);

  assert.equal((await f.admin('/api/admin/whatsapp/templates/important/enabled', { enabled: true }, 'PUT')).status, 200);
  await f.admin('/api/admin/whatsapp/templates/important/submit', {});
  graph.templates.set('ons_important_update', 'APPROVED');
  await f.admin('/api/admin/whatsapp/templates/sync', {});

  const second = (await f.customer.request('/api/bookings', { venue_id: f.venue.id, date: '2030-01-04', guests: 10, package: 'أساسية' })).body.booking.id;
  await f.owner.request(`/api/bookings/${second}/approve`, {});
  await f.app.runDueWork();
  await f.app.runDueWork();
  const sent = sentWith('ons_important_update');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.to, '96893456789');
  const values = sent[0].body.template.components[0].parameters.map((item) => item.text);
  assert.equal(values[1], 'وافق صاحب القاعة على طلبك');
  assert.match(values[2], new RegExp(second));
  assert.doesNotMatch(values[2], /\n/);
});
