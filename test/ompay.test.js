import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRiwaqApp } from '../server.js';

/** Bookings made before the deposit moved to cash had the platform hold it; the old settlement still serves them. */
const holdDepositOnPlatform = (db, id) => db.prepare(`UPDATE bookings SET deposit=cash_deposit,total=ROUND(total+cash_deposit,2),cash_deposit=0
  WHERE id=? AND cash_deposit>0`).run(id);

const PASSWORD = 'TsBirxOlrE2c#7q';
const DAY = 24 * 60 * 60 * 1000;
const ORIGIN = 'https://api.sandbox.truepay.ompay.om';
const KEYS = { api_key: 'ompay-test-key-123456', api_secret: 'ompay-test-secret-123456' };

/** OMPAY's API as far as Ons uses it: hosted payments, status inquiry, refunds and voids. */
function fakeOmpay() {
  const transactions = new Map();
  const calls = [];
  const fetchImpl = async (url, { method, headers, body }) => {
    const route = new URL(url).pathname.replace('/api/v1', '');
    const request = body ? JSON.parse(body) : null;
    calls.push({ method, route, request, headers });
    const reply = (status, data) => ({ ok: status < 400, status, json: async () => (status < 400 ? { success: true, data } : { success: false, ...data }) });
    if (headers['OMPAY-API-Key'] !== KEYS.api_key || headers['OMPAY-API-Secret'] !== KEYS.api_secret) return reply(401, { error: 'INVALID_CREDENTIALS' });
    if (method === 'POST' && route === '/transactions/bank-hosted') {
      const id = `txn_${transactions.size + 1}_abcdefgh`;
      transactions.set(id, { transaction_id: id, reference_number: request.reference_number, amount: request.amount, currency: request.currency, status: 'PROCESSING', request });
      return reply(200, { transaction_id: id, status: 'PROCESSING', redirect_url: `${ORIGIN}/api/v1/transactions/${id}/pay-page` });
    }
    if (method === 'POST' && route === '/transactions/inquiry') {
      const item = transactions.get(request.transaction_id);
      return item ? reply(200, item) : reply(404, { error: 'TRANSACTION_NOT_FOUND' });
    }
    const action = route.match(/^\/transactions\/([^/]+)\/(refund|reverse)$/);
    if (method === 'POST' && action) {
      if (fetchImpl.refuseRefund) return reply(422, { error: 'PROVIDER_DECLINED', message: 'declined' });
      return action[2] === 'refund'
        ? reply(200, { refunded: true, refund_transaction_id: `rf_${action[1]}`, refund_status: 'SUCCESSFUL', refund_amount: String(request.amount) })
        : reply(200, { reversed: true, reversal_transaction_id: `rv_${action[1]}` });
    }
    if (method === 'GET' && route === '/transactions') return reply(200, { transactions: [] });
    if (method === 'PUT' && route === '/webhooks') return reply(200, { endpoint: { url: request.url, enabled: true } });
    return reply(404, { error: 'NOT_FOUND' });
  };
  return { transactions, calls, fetchImpl };
}

async function setup(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-ompay-'));
  const time = { now: new Date('2030-01-01T06:00:00Z') };
  const ompay = fakeOmpay();
  const app = await createRiwaqApp({
    dbPath: path.join(directory, 'test.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: PASSWORD, log: () => {}, clock: () => new Date(time.now),
    verificationCodeSender: async () => {}, ompayFetch: ompay.fetchImpl, thawaniEncryptionKey: Buffer.alloc(32, 7).toString('base64'),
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
          cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '), ...(admin ? { 'x-ons-panel': 'admin' } : {}),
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

  // Switching card payments to OMPAY needs its keys first.
  assert.equal((await admin('/api/admin/settings', { card_gateway: 'ompay', thawani_checkout: true }, 'PUT')).status, 409);
  assert.equal((await admin('/api/admin/ompay/credentials', KEYS, 'PUT')).status, 200);
  assert.equal((await admin('/api/admin/ompay/test', {})).status, 200);
  assert.equal((await admin('/api/admin/settings', { card_gateway: 'ompay', thawani_checkout: true }, 'PUT')).status, 200);

  const owner = await register('owner@example.test', 'owner');
  const customer = await register('customer@example.test', 'customer');
  const venue = app.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 1").get();
  app.db.prepare('UPDATE venues SET owner_id=?,deposit=0,commission_rate=10,packages=? WHERE id=?')
    .run(owner.id, JSON.stringify([{ name: 'أساسية', price: 100, includes: ['القاعة'] }]), venue.id);
  const approved = async (date, terms = {}) => {
    const created = await customer.request('/api/bookings', { venue_id: venue.id, date, guests: 10, package: 'أساسية', ...terms });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const { id } = created.body.booking;
    holdDepositOnPlatform(app.db, id);
    assert.equal((await owner.request(`/api/bookings/${id}/approve`, {})).status, 200);
    return id;
  };
  const row = (id) => app.db.prepare('SELECT * FROM bookings WHERE id=?').get(id);
  const pay = (id) => customer.request(`/api/bookings/${id}/thawani-checkout`, {});
  const verify = (id) => customer.request(`/api/bookings/${id}/thawani-verify`, {});
  const succeed = (transactionId, changes = {}) => Object.assign(ompay.transactions.get(transactionId), { status: 'SUCCESSFUL', ...changes });
  const transactionOf = (url) => new URL(url).pathname.split('/').at(-2);
  const balance = async () => (await admin('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venue.id);
  const sign = (raw, at = Math.floor(time.now.getTime() / 1000), secret = KEYS.api_secret) =>
    `t=${at},v1=${createHmac('sha256', secret).update(`${at}.${KEYS.api_key}.${raw}`).digest('hex')}`;
  return { app, time, ompay, baseUrl, admin, owner, customer, venue, approved, row, pay, verify, succeed, transactionOf, balance, sign };
}

test('OMPAY confirms a booking only from its own status inquiry, for the exact amount', async (t) => {
  const f = await setup(t);
  const id = await f.approved('2030-02-10');
  const started = await f.pay(id);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.match(started.body.url, /^https:\/\/api\.sandbox\.truepay\.ompay\.om\/api\/v1\/transactions\/txn_1_abcdefgh\/pay-page$/);
  assert.doesNotMatch(JSON.stringify(started.body), /ompay-test-secret/);
  const created = f.ompay.calls.find((call) => call.route === '/transactions/bank-hosted').request;
  assert.equal(created.amount, f.row(id).total);
  assert.equal(created.currency, 'OMR');
  assert.match(created.return_url, new RegExp(`/\\?payment=${id}$`));
  assert.equal(created.split, undefined, 'no split for a venue without an OMPAY account');
  assert.equal((await f.pay(id)).body.url, started.body.url, 'the open page is reused');

  assert.equal((await f.verify(id)).body.paid, false);
  f.succeed('txn_1_abcdefgh');
  assert.equal((await f.verify(id)).body.paid, true);
  assert.equal(f.row(id).status, 'confirmed');
  assert.equal(f.row(id).provider_reference, 'txn_1_abcdefgh');

  const wrong = await f.approved('2030-02-11');
  await f.pay(wrong);
  f.succeed('txn_2_abcdefgh', { amount: 1 });
  assert.equal((await f.verify(wrong)).body.paid, false);
  assert.equal(f.row(wrong).status, 'awaiting_payment');
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE title LIKE 'دفعة OMPAY لا تطابق%'").get().n, 1);
});

test("OMPAY's webhook is accepted only with our signature, and then the payment is looked up with OMPAY", async (t) => {
  const f = await setup(t);
  const id = await f.approved('2030-02-10');
  await f.pay(id);
  const hook = (raw, signature) => fetch(`${f.baseUrl}/api/ompay/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'ompay-signature': signature, 'ompay-api-key': KEYS.api_key }, body: raw });
  // The body claims success, but only OMPAY's answer counts.
  const raw = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', data: { transaction_id: 'txn_1_abcdefgh', status: 'SUCCESSFUL' } });
  assert.equal((await hook(raw, f.sign(raw))).status, 200);
  assert.equal(f.row(id).status, 'awaiting_payment', 'OMPAY still says it is processing');
  assert.equal((await hook(raw, f.sign(raw, undefined, 'wrong-secret-123456'))).status, 401);
  assert.equal((await hook(raw, f.sign(raw, Math.floor(f.time.now.getTime() / 1000) - 600))).status, 401, 'an old signature is refused');
  f.succeed('txn_1_abcdefgh');
  assert.equal((await hook(`${raw} `, f.sign(raw))).status, 401, 'the signature covers the exact body');
  assert.equal(f.row(id).status, 'awaiting_payment');
  assert.equal((await hook(raw, f.sign(raw))).status, 200);
  assert.equal(f.row(id).status, 'confirmed');
});

test("an owner linked to OMPAY gets their share at payment time, and it is not owed to them again", async (t) => {
  const f = await setup(t);
  assert.equal((await f.admin(`/api/admin/ompay/payees/venue/${f.venue.id}`, { settlement_id: 'acct-123' }, 'PUT')).status, 400);
  assert.equal((await f.owner.request(`/api/admin/ompay/payees/venue/${f.venue.id}`, { settlement_id: 'sba_owner1234' }, 'PUT')).status, 403);
  assert.equal((await f.admin(`/api/admin/ompay/payees/venue/${f.venue.id}`, { settlement_id: 'sba_owner1234' }, 'PUT')).status, 200);
  const id = await f.approved('2030-01-05');
  await f.pay(id);
  const booking = f.row(id);
  const created = f.ompay.calls.find((call) => call.route === '/transactions/bank-hosted').request;
  const rental = Number((booking.total - booking.deposit).toFixed(2));
  assert.deepEqual(created.split, [{ settlement_bank_identifier: 'sba_owner1234', amount: Number((rental - rental * booking.commission_rate / 100).toFixed(2)) }]);
  f.succeed('txn_1_abcdefgh');
  await f.verify(id);
  f.time.now = new Date(f.time.now.getTime() + 10 * DAY);
  const owed = await f.balance();
  assert.equal(owed.earned, 0, 'OMPAY already paid the share to the owner');
  assert.equal(owed.remaining, 0);
  assert.equal((await f.admin('/api/bootstrap')).body.ompayPayees[0].settlement_id, 'sba_owner1234');
});

test('a refund goes back to the card through OMPAY, and a deposit part needs its bank transfer reference', async (t) => {
  const f = await setup(t);
  f.app.db.prepare('UPDATE venues SET deposit=20,cancellation_policy=?,cancellation_days=1 WHERE id=?').run('deadline', f.venue.id);
  const id = await f.approved('2030-03-10', { deposit: 20, cancellation_policy: 'deadline', cancellation_days: 1 });
  await f.pay(id);
  f.succeed('txn_1_abcdefgh');
  await f.verify(id);
  assert.equal(f.row(id).status, 'confirmed');
  f.time.now = new Date(f.time.now.getTime() + 3 * DAY);
  assert.equal((await f.customer.request(`/api/bookings/${id}/cancel`, {})).status, 200);
  const due = f.row(id);
  assert.equal(due.refund_status, 'due');
  assert.equal(due.refund_due, due.total);

  const missing = await f.admin(`/api/bookings/${id}/record-refund`, {});
  assert.equal(missing.body.code, 'refund_reference_required');
  assert.equal(f.ompay.calls.filter((call) => call.route.endsWith('/refund')).length, 0, 'nothing is sent before the reference is given');

  f.ompay.fetchImpl.refuseRefund = true;
  assert.equal((await f.admin(`/api/bookings/${id}/record-refund`, { reference: 'FT2030001' })).body.code, 'ompay_refund_failed');
  assert.equal(f.row(id).refund_status, 'due', 'a refused refund changes nothing');
  f.ompay.fetchImpl.refuseRefund = false;

  const done = await f.admin(`/api/bookings/${id}/record-refund`, { reference: 'FT2030001' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const sent = f.ompay.calls.filter((call) => call.route.endsWith('/refund')).at(-1);
  assert.equal(sent.route, '/transactions/txn_1_abcdefgh/refund');
  assert.equal(sent.request.amount, Number((due.total - due.deposit).toFixed(3)), 'only the rental goes back to the card');
  const after = f.row(id);
  assert.equal(after.refund_status, 'recorded');
  assert.match(after.refund_reference, /OMPAY rf_txn_1_abcdefgh · FT2030001/);
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE title='أعدنا المبلغ المسترد'").get().n, 1);
});

test('on the day of the payment a full refund is sent as a void', async (t) => {
  const f = await setup(t);
  const id = await f.approved('2030-03-10');
  await f.pay(id);
  f.succeed('txn_1_abcdefgh');
  await f.verify(id);
  const refunded = await f.admin(`/api/bookings/${id}/refund`, { reason: 'إلغاء من الإدارة' });
  assert.equal(refunded.status, 200, JSON.stringify(refunded.body));
  assert.ok(f.ompay.calls.some((call) => call.route === '/transactions/txn_1_abcdefgh/reverse'));
  assert.equal(f.row(id).payment_status, 'refunded');
  assert.equal(f.app.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE title='أعدنا المبلغ المسترد إلى بطاقتك'").get().n, 1);
});
