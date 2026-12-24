import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRiwaqApp } from '../server.js';

const PASSWORD = 'correct-horse-battery-2026';

async function setup(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-service-review-'));
  const app = await createRiwaqApp({
    dbPath: path.join(directory, 'test.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: PASSWORD, log: () => {},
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
  const provider = await register('provider@example.test', 'provider');
  const customer = await register('customer@example.test', 'customer');
  await provider.request('/api/provider/categories', { categories: ['photography'] }, 'PUT');
  assert.equal((await admin(`/api/admin/provider-commissions/${provider.id}`, { rate: 10 }, 'PUT')).status, 200);
  const seen = async () => (await customer.request('/api/bootstrap')).body.providerServices.filter((item) => item.provider_id === provider.id);
  const mine = async (id) => (await provider.request('/api/bootstrap')).body.providerServices.find((item) => item.id === id);
  const waiting = async (id) => (await admin('/api/bootstrap')).body.providerServices.find((item) => item.id === id);
  const titles = async (request) => (await request('/api/notifications')).body.notifications?.map((item) => item.title)
    ?? app.db.prepare('SELECT title FROM notifications').all().map((item) => item.title);
  return { app, admin, provider, customer, seen, mine, waiting, titles };
}

const DEFINITION = {
  category: 'photography', name: 'تصوير المناسبة', description: 'تصوير كامل', price: 50, start: '17:00', end: '20:00',
  cancellation_policy: 'non_refundable', cancellation_days: 1,
};

test('a new service stays hidden from customers until an administrator approves it', async (t) => {
  const f = await setup(t);
  const created = await f.provider.request('/api/provider/services', { ...DEFINITION, active: true });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.review, 'pending');
  const id = created.body.service.id;
  assert.equal(created.body.service.review_state, 'pending_new');
  assert.equal(created.body.service.active, 1, 'the provider sees the state they asked for');
  assert.deepEqual(await f.seen(), []);
  assert.equal((await f.waiting(id)).review_state, 'pending_new');
  assert.ok(f.app.db.prepare("SELECT 1 FROM notifications WHERE title='خدمة جديدة بانتظار المراجعة'").get());

  assert.equal((await f.admin(`/api/admin/provider-services/${id}/review`, { decision: 'approve' })).status, 200);
  assert.deepEqual((await f.seen()).map((item) => item.name), ['تصوير المناسبة']);
  assert.equal((await f.mine(id)).review_state, '');
  assert.ok(f.app.db.prepare("SELECT 1 FROM notifications WHERE user_id=? AND title='اعتُمدت خدمتك'").get(f.provider.id));
  assert.equal((await f.admin(`/api/admin/provider-services/${id}/review`, { decision: 'approve' })).body.code, 'nothing_to_review');
});

test('a rejected new service tells the provider why and returns to the queue when edited', async (t) => {
  const f = await setup(t);
  const id = (await f.provider.request('/api/provider/services', { ...DEFINITION, active: true })).body.service.id;
  assert.equal((await f.admin(`/api/admin/provider-services/${id}/review`, { decision: 'reject' })).body.code, 'invalid_input');
  assert.equal((await f.admin(`/api/admin/provider-services/${id}/review`, { decision: 'reject', reason: 'الصور غير واضحة' })).status, 200);
  const rejected = await f.mine(id);
  assert.equal(rejected.review_state, 'rejected');
  assert.equal(rejected.review_note, 'الصور غير واضحة');
  assert.deepEqual(await f.seen(), []);
  const resent = await f.provider.request(`/api/provider/services/${id}`, { ...DEFINITION, name: 'تصوير المناسبة كاملة', active: true }, 'PATCH');
  assert.equal(resent.body.review, 'pending');
  assert.equal((await f.mine(id)).review_state, 'pending_new');
  assert.deepEqual(await f.seen(), []);
});

test('a change to a published service waits while customers keep the live one; pausing applies at once', async (t) => {
  const f = await setup(t);
  const id = (await f.provider.request('/api/provider/services', { ...DEFINITION, active: true })).body.service.id;
  await f.admin(`/api/admin/provider-services/${id}/review`, { decision: 'approve' });

  const changed = await f.provider.request(`/api/provider/services/${id}`, { ...DEFINITION, price: 80, name: 'تصوير فاخر', active: true }, 'PATCH');
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.review, 'pending');
  assert.deepEqual((await f.seen()).map((item) => [item.name, item.price]), [['تصوير المناسبة', 50]]);
  const own = await f.mine(id);
  assert.deepEqual([own.name, own.price, own.review_state], ['تصوير فاخر', 80, 'pending_edit']);
  const review = (await f.waiting(id)).pending_edit;
  assert.deepEqual(review.changes.map((item) => [item.key, item.from, item.to]), [['name', 'تصوير المناسبة', 'تصوير فاخر'], ['price', 50, 80]]);

  // Pausing is not a change of content: it applies straight away and the change keeps waiting.
  const paused = await f.provider.request(`/api/provider/services/${id}`, { ...DEFINITION, price: 80, name: 'تصوير فاخر', active: false }, 'PATCH');
  assert.equal(paused.status, 200);
  assert.deepEqual(await f.seen(), []);
  assert.equal((await f.mine(id)).review_state, 'pending_edit');
  await f.provider.request(`/api/provider/services/${id}`, { ...DEFINITION, price: 80, name: 'تصوير فاخر', active: true }, 'PATCH');

  assert.equal((await f.admin(`/api/admin/provider-services/${id}/review`, { decision: 'reject', reason: 'السعر غير مبرر' })).status, 200);
  assert.deepEqual((await f.seen()).map((item) => [item.name, item.price]), [['تصوير المناسبة', 50]]);
  assert.equal((await f.mine(id)).review_state, '');

  await f.provider.request(`/api/provider/services/${id}`, { ...DEFINITION, price: 60, active: true }, 'PATCH');
  assert.equal((await f.admin(`/api/admin/provider-services/${id}/review`, { decision: 'approve' })).status, 200);
  assert.deepEqual((await f.seen()).map((item) => [item.name, item.price]), [['تصوير المناسبة', 60]]);

  // Writing back the published values withdraws a waiting change without bothering the administrator.
  await f.provider.request(`/api/provider/services/${id}`, { ...DEFINITION, price: 70, active: true }, 'PATCH');
  const withdrawn = await f.provider.request(`/api/provider/services/${id}`, { ...DEFINITION, price: 60, active: true }, 'PATCH');
  assert.equal(withdrawn.body.review, 'live');
  assert.equal((await f.waiting(id)).pending_edit, undefined);
});

test('services an administrator writes are approved by writing them', async (t) => {
  const f = await setup(t);
  const id = (await f.provider.request('/api/provider/services', { ...DEFINITION, active: true })).body.service.id;
  const saved = await f.admin(`/api/admin/providers/${f.provider.id}/services/${id}`, { ...DEFINITION, active: true }, 'PATCH');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await f.seen()).length, 1);
});
