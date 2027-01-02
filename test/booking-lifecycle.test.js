import test from 'node:test';
import assert from 'node:assert/strict';
import { approveWaitingServices } from './approve-services.js';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRiwaqApp, TestPaymentProvider } from '../server.js';

const PASSWORD = 'TsBirxOlrE2c#7q';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const HOUR = 60 * 60 * 1000;

async function setup(t, options = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-lifecycle-'));
  const time = { now: new Date('2030-01-01T06:00:00Z') };
  const sent = [];
  const logs = [];
  const appOptions = {
    dbPath: path.join(directory, 'test.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: PASSWORD, log: (line) => logs.push(line),
    clock: () => new Date(time.now), emailSender: async (message) => { sent.push(message); }, ...options,
  };
  const app = await createRiwaqApp(appOptions);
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
  const owner = await register('owner@example.test', 'owner');
  const customer = await register('customer@example.test', 'customer');
  const venue = app.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 1").get();
  app.db.prepare(`UPDATE venues SET owner_id=?,deposit=0,packages=?,bank_name='بنك',bank_account_name='مالك',
    bank_iban='OM810180000001299123456' WHERE id=?`)
    .run(owner.id, JSON.stringify([{ name: 'أساسية', price: 100, includes: ['القاعة'] }]), venue.id);
  // The platform's account that customers transfer to.
  app.db.prepare(`INSERT INTO platform_settings(key,value,updated_at) VALUES('owner_packages',?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(JSON.stringify({ bank_name: 'بنك مسقط', bank_account_name: 'منصة أنس', bank_iban: 'OM020000000000000000009' }), new Date().toISOString());
  const book = async (date = '2030-02-10') => customer.request('/api/bookings', { venue_id: venue.id, date, guests: 10, package: 'أساسية' });
  const row = (id) => app.db.prepare('SELECT * FROM bookings WHERE id=?').get(id);
  const mails = async () => { await app.runDueWork(); return sent.splice(0); };
  return { app, appOptions, time, logs, client, register, owner, customer, venue, book, row, mails };
}

test('unanswered requests expire, reopen the date and email both sides', async (t) => {
  const f = await setup(t);
  const created = await f.book();
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const { id } = created.body.booking;
  assert.equal(created.body.booking.deadline, '2030-01-03T06:00:00.000Z');
  const [request] = await f.mails();
  assert.equal(request.to, 'owner@example.test');
  assert.match(request.text, /خلال 48 ساعة/);
  assert.equal((await f.book()).status, 409);

  f.time.now = new Date(f.time.now.getTime() + 48 * HOUR - 1000);
  await f.app.runDueWork();
  assert.equal(f.row(id).status, 'pending');
  f.time.now = new Date(f.time.now.getTime() + 1000);
  // Any request frees the date, without waiting for the timer.
  assert.equal((await f.owner.request(`/api/bookings/${id}/approve`, {})).status, 409);
  assert.equal(f.row(id).status, 'cancelled');
  assert.equal(f.row(id).cancellation_reason, 'انتهت مهلة رد صاحب القاعة');
  assert.deepEqual((await f.mails()).map((mail) => mail.to).sort(), ['customer@example.test', 'owner@example.test']);
  assert.equal((await f.book()).status, 201);
});

test('unpaid approvals expire but receipts under review and charges in progress do not', async (t) => {
  let finishCharge;
  class SlowProvider extends TestPaymentProvider {
    async confirm(request) {
      await new Promise((resolve) => { finishCharge = resolve; });
      return super.confirm(request);
    }
  }
  const f = await setup(t, { paymentProvider: new SlowProvider() });
  const ids = [];
  for (const date of ['2030-02-10', '2030-02-11', '2030-02-12']) {
    const { id } = (await f.book(date)).body.booking;
    assert.equal((await f.owner.request(`/api/bookings/${id}/approve`, {})).status, 200);
    assert.equal(f.row(id).deadline, '2030-01-02T06:00:00.000Z');
    ids.push(id);
  }
  const [unpaid, transfer, charging] = ids;
  // A phone photo of a receipt is a few megabytes: the request must not be refused as too large.
  const photo = `data:image/png;base64,${Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(6 * 1024 * 1024, 7)]).toString('base64')}`;
  assert.equal((await f.customer.request(`/api/bookings/${transfer}/pay`, { payment_method: 'bank_transfer', receipt_data_url: photo })).status, 200);
  const charge = f.customer.request(`/api/bookings/${charging}/pay`, { payment_method: 'bank_card' });
  while (!finishCharge) await new Promise((resolve) => { setTimeout(resolve, 5); });

  f.time.now = new Date(f.time.now.getTime() + 24 * HOUR);
  await f.app.runDueWork();
  assert.equal(f.row(unpaid).cancellation_reason, 'انتهت مهلة الدفع');
  assert.equal(f.row(transfer).status, 'awaiting_payment');
  finishCharge();
  assert.equal((await charge).status, 200);
  assert.equal(f.row(charging).status, 'confirmed');

  const admin = f.client();
  await admin('/api/admin/login', { email: 'admin@example.test', password: PASSWORD });
  assert.equal((await admin(`/api/bookings/${transfer}/reject-payment`, { reason: 'الإيصال غير واضح' })).status, 200);
  await f.app.runDueWork();
  assert.equal(f.row(transfer).status, 'awaiting_payment');
  assert.equal(f.row(transfer).deadline, '2030-01-03T06:00:00.000Z');
});

test('confirmed bookings get one reminder the day before', async (t) => {
  const f = await setup(t);
  const { id } = (await f.book('2030-01-03')).body.booking;
  await f.owner.request(`/api/bookings/${id}/approve`, {});
  assert.equal((await f.customer.request(`/api/bookings/${id}/pay`, { payment_method: 'bank_card' })).status, 200);
  assert.ok((await f.mails()).some((mail) => mail.to === 'customer@example.test' && mail.subject.startsWith('تأكد حجزك')));
  f.time.now = new Date('2030-01-02T04:59:00Z');
  assert.equal((await f.mails()).length, 0);
  f.time.now = new Date('2030-01-02T05:00:00Z');
  assert.deepEqual((await f.mails()).map((mail) => mail.subject.startsWith('تذكير')), [true, true]);
  assert.equal((await f.mails()).length, 0);
});

test('service requests expire and release the provider date', async (t) => {
  const f = await setup(t);
  const admin = f.client();
  await admin('/api/admin/login', { email: 'admin@example.test', password: PASSWORD });
  const provider = await f.register('provider@example.test', 'provider');
  await provider.request('/api/provider/categories', { categories: ['hospitality'] }, 'PUT');
  await admin(`/api/admin/provider-commissions/${provider.id}`, { rate: 10 }, 'PUT');
  const definition = { category: 'hospitality', name: 'ضيافة', description: '', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2 };
  const { service } = (await provider.request('/api/provider/services', { ...definition, active: true })).body;
  const request = { service_id: service.id, service_name: 'ضيافة', description: '', vehicle_type: '', decoration_package: '', date: '2030-02-10', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2 };
  const first = await f.customer.request('/api/service-bookings', request);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal((await f.customer.request('/api/service-bookings', request)).status, 409);
  f.time.now = new Date(f.time.now.getTime() + 48 * HOUR);
  assert.equal((await f.customer.request('/api/service-bookings', request)).status, 201);
  assert.equal(f.app.db.prepare('SELECT cancellation_reason FROM service_bookings WHERE id=?').get(first.body.id).cancellation_reason, 'انتهت مهلة رد مقدم الخدمة');
});

test('transfers go to the platform account: the admin reviews every receipt and pays the seller later', async (t) => {
  const f = await setup(t);
  const admin = f.client();
  await admin('/api/admin/login', { email: 'admin@example.test', password: PASSWORD });
  const provider = await f.register('provider@example.test', 'provider');
  await provider.request('/api/provider/categories', { categories: ['hospitality'] }, 'PUT');
  await admin(`/api/admin/provider-commissions/${provider.id}`, { rate: 10 }, 'PUT');
  const definition = { category: 'hospitality', name: 'ضيافة', description: '', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2 };
  const { service } = (await provider.request('/api/provider/services', { ...definition, active: true })).body;
  const request = { service_id: service.id, service_name: 'ضيافة', description: '', vehicle_type: '', decoration_package: '', date: '2030-02-10', price: 50, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2 };
  const { id } = (await f.customer.request('/api/service-bookings', request)).body;
  assert.equal((await provider.request(`/api/service-bookings/${id}/approve`, {})).status, 200);
  assert.equal((await f.customer.request('/api/bootstrap')).body.transferAccount.bank_iban, 'OM020000000000000000009');

  const receipt = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==';
  const service_ = () => f.app.db.prepare('SELECT * FROM service_bookings WHERE id=?').get(id);
  assert.equal((await f.customer.request(`/api/service-bookings/${id}/pay`, { payment_method: 'bank_transfer' })).status, 400, 'a receipt is required');
  assert.equal((await f.customer.request(`/api/service-bookings/${id}/pay`, { payment_method: 'bank_transfer', receipt_data_url: receipt })).status, 200);
  assert.deepEqual([service_().payment_review_status, service_().transfer_to, service_().status], ['pending_review', 'platform', 'awaiting_payment']);
  assert.equal((await provider.request(`/api/service-bookings/${id}/verify-payment`, {})).status, 403, 'the provider does not review');
  assert.equal((await f.customer.request(`/api/service-bookings/${id}/pay`, {})).status, 409, 'no second payment while the receipt waits');
  assert.equal((await f.customer.request(`/api/service-bookings/${id}/cancel`, {})).status, 409, 'no cancelling while the money is checked');
  assert.equal((await provider.request('/api/bootstrap')).body.serviceBookings[0].payment_receipt, '', 'the provider never gets the receipt');
  f.time.now = new Date(f.time.now.getTime() + 25 * HOUR);
  await f.app.runDueWork();
  assert.equal(service_().status, 'awaiting_payment', 'a receipt under review does not expire');

  assert.equal((await admin(`/api/service-bookings/${id}/reject-payment`, { reason: 'المبلغ غير ظاهر' })).status, 200);
  assert.equal(service_().payment_review_status, 'rejected');
  assert.equal((await f.customer.request(`/api/service-bookings/${id}/pay`, { payment_method: 'bank_transfer', receipt_data_url: receipt })).status, 200);
  assert.equal((await admin(`/api/service-bookings/${id}/verify-payment`, {})).status, 200);
  assert.deepEqual([service_().status, service_().payment_status, service_().payment_review_status], ['confirmed', 'paid', 'approved']);

  // A venue paid the same way: the owner's share becomes a due the platform transfers, like a card payment.
  const { id: venueBooking } = (await f.book('2030-02-10')).body.booking;
  assert.equal((await f.owner.request(`/api/bookings/${venueBooking}/approve`, {})).status, 200);
  assert.equal((await f.customer.request(`/api/bookings/${venueBooking}/pay`, { payment_method: 'bank_transfer', receipt_data_url: receipt })).status, 200);
  assert.equal((await f.owner.request(`/api/bookings/${venueBooking}/verify-payment`, {})).status, 403);
  assert.equal((await admin(`/api/bookings/${venueBooking}/verify-payment`, {})).status, 200);
  assert.equal(f.row(venueBooking).status, 'confirmed');

  f.time.now = new Date('2030-02-14T06:00:00Z');
  const data = (await admin('/api/bootstrap')).body;
  assert.equal(data.serviceBalances.find((row) => row.provider_id === provider.id).net, 45);
  assert.ok(data.payoutBalances.find((row) => row.venue_id === f.venue.id).earned > 0, 'the owner is owed the transfer');
});

test('administrators control deadlines and booking emails', async (t) => {
  const f = await setup(t);
  const admin = f.client();
  await admin('/api/admin/login', { email: 'admin@example.test', password: PASSWORD });
  assert.equal((await admin('/api/admin/settings', { payment_hours: 0 }, 'PUT')).status, 400);
  assert.equal((await admin('/api/admin/settings', { owner_response_hours: 6, notify_email: false }, 'PUT')).status, 200);
  const created = await f.book();
  assert.equal(created.body.booking.deadline, '2030-01-01T12:00:00.000Z');
  assert.equal((await f.mails()).length, 0);
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND title='طلب حجز جديد على قاعتك'").get(f.owner.id).n, 1);
});

test('failed emails never block a booking and stop after five attempts', async (t) => {
  let attempts = 0;
  const f = await setup(t, { emailSender: async () => { attempts += 1; throw new Error('mail down'); } });
  assert.equal((await f.book()).status, 201);
  const queued = () => f.app.db.prepare('SELECT COUNT(*) AS n FROM email_outbox').get().n;
  await f.app.runDueWork();
  await f.app.runDueWork();
  assert.equal(attempts, 1);
  for (let index = 0; index < 6; index += 1) {
    f.time.now = new Date(f.time.now.getTime() + 2 * HOUR);
    await f.app.runDueWork();
  }
  assert.equal(attempts, 5);
  assert.equal(queued(), 0);
  assert.ok(f.logs.every((line) => !line.includes('owner@example.test')));
});

test('requests older than deadlines get a full period and past ones stay silent', async (t) => {
  const f = await setup(t);
  const open = (await f.book('2030-02-10')).body.booking.id;
  const past = (await f.book('2030-02-11')).body.booking.id;
  f.app.db.prepare("UPDATE bookings SET deadline=''").run();
  f.app.db.prepare("UPDATE bookings SET date='2029-12-01' WHERE id=?").run(past);
  const restarted = await createRiwaqApp(f.appOptions);
  restarted.db.close();
  assert.equal(f.row(open).deadline, '2030-01-03T06:00:00.000Z');
  assert.equal(f.row(past).deadline, '');
});
