import test from 'node:test';
import assert from 'node:assert/strict';
import { approveWaitingServices } from './approve-services.js';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRiwaqApp } from '../server.js';

const PASSWORD = 'correct-horse-battery-2026';
const APPLICATION = {
  provider_full_name: 'سالم بن حمد', provider_phone: '91234567', provider_service_type: 'photography',
  provider_bank_name: 'بنك مسقط', provider_bank_account_number: '123456789', provider_bank_alias: 'سالم',
  provider_bank_iban: '', provider_account_holder_english: 'SALIM HAMAD', has_commercial_record: 'no',
};

async function setup(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-roles-'));
  const app = await createRiwaqApp({
    dbPath: path.join(directory, 'test.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: PASSWORD, log: () => {}, clock: () => new Date('2030-01-01T06:00:00Z'),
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
  const applicationId = (userId) => app.db.prepare('SELECT id FROM provider_applications WHERE user_id=?').get(userId).id;
  const bookVenue = (request, venue) => request('/api/bookings', {
    venue_id: venue.id, date: '2030-03-01', guests: 5, package: venue.packages[0].name, deposit: venue.deposit,
    cancellation_policy: venue.cancellation_policy, cancellation_days: venue.cancellation_days, cancellation_allowed: venue.cancellation_allowed,
  });
  const bookService = (request, s) => request('/api/service-bookings', {
    service_id: s.id, service_name: s.name, description: s.description, vehicle_type: s.vehicle_type, decoration_package: s.decoration_package,
    date: '2030-03-01', price: s.price, start: s.start, end: s.end, cancellation_policy: s.cancellation_policy,
    cancellation_days: s.cancellation_days, cancellation_allowed: s.cancellation_allowed,
  });
  return { app, client, register, admin, applicationId, bookVenue, bookService };
}

test('a customer becomes a service provider on the same account after administrator approval', async (t) => {
  const f = await setup(t);
  const customer = await f.register('customer@example.test', 'customer');
  const route = '/api/customer/provider-application';
  assert.deepEqual((await customer.request(route)).body, { application: null, providerRoleAvailable: false });
  assert.equal((await customer.request('/api/auth/role', { role: 'provider' })).status, 403);
  assert.equal((await customer.request(route, { application: { ...APPLICATION, provider_bank_name: '' } })).status, 400);
  assert.equal((await customer.request(route, {})).status, 400);
  assert.equal((await customer.request(route, { application: APPLICATION })).status, 201);
  assert.equal((await customer.request(route, { application: APPLICATION })).body.code, 'provider_application_pending');

  // a rejection leaves the customer account working and allows another attempt
  const id = f.applicationId(customer.id);
  assert.equal((await f.admin(`/api/admin/provider-applications/${id}/reject`, { reason: 'بيانات ناقصة' })).status, 200);
  assert.equal((await customer.request(route)).body.application.rejection_reason, 'بيانات ناقصة');
  assert.equal((await customer.request(route, { application: APPLICATION })).status, 201);
  assert.equal(f.applicationId(customer.id), id);
  assert.equal((await f.admin(`/api/admin/provider-applications/${id}/approve`, {})).status, 200);

  const account = f.app.db.prepare('SELECT name,role,active FROM users WHERE id=?').get(customer.id);
  assert.deepEqual({ ...account }, { name: 'حساب اختبار', role: 'customer', active: 1 });
  assert.deepEqual((await customer.request('/api/bootstrap')).body.user.roles, ['customer', 'provider']);
  assert.equal((await customer.request(route, { application: APPLICATION })).body.code, 'provider_already_approved');

  // the provider workspace works, and other customers see the service
  assert.equal((await customer.request('/api/auth/role', { role: 'provider' })).status, 200);
  const created = await customer.request('/api/provider/services', {
    category: 'photography', name: 'تصوير', description: '', price: 50, start: '17:00', end: '20:00',
    cancellation_policy: 'non_refundable', cancellation_days: 1, active: true,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const other = await f.register('other@example.test', 'customer');
  const [service] = (await other.request('/api/bootstrap')).body.providerServices;
  assert.equal(service.provider_id, customer.id);

  // the account cannot book its own service, so it cannot review itself either
  assert.equal((await customer.request('/api/auth/role', { role: 'customer' })).status, 200);
  assert.equal((await f.bookService(customer.request, service)).body.code, 'own_service');
  assert.equal((await f.bookService(other.request, service)).status, 201);
  const blocked = await customer.request('/api/account/delete', { confirm: true });
  assert.equal(blocked.body.code, 'active_customer_bookings');

  // administrator pages treat it as a provider
  const listed = (await f.admin('/api/bootstrap')).body.providerCommissions.find((item) => item.id === customer.id);
  assert.equal(listed.services_count, 1);
  assert.equal((await f.admin(`/api/admin/provider-commissions/${customer.id}`, { rate: 12 }, 'PUT')).status, 200);
  assert.equal((await f.admin(`/api/admin/providers/${customer.id}`, { categories: ['photography'] }, 'PATCH')).status, 200);
  assert.equal((await f.admin(`/api/admin/providers/${other.id}`, { categories: [] }, 'PATCH')).status, 404);
  f.app.db.prepare("UPDATE service_bookings SET status='confirmed',payment_status='paid',date='2029-12-01'").run();
  assert.equal((await f.admin('/api/service-payouts', { provider_id: customer.id, amount: 10, reference: 'T-1' })).status, 201);

  assert.equal((await customer.request('/api/account/delete', { confirm: true })).status, 200);
  assert.equal((await other.request('/api/bootstrap')).body.providerServices.length, 0);
});

test('venue owners and providers can book as customers, but not their own venue', async (t) => {
  const f = await setup(t);
  const owner = await f.register('owner@example.test', 'owner');
  const provider = await f.register('provider@example.test', 'provider');
  const ids = f.app.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 2").all().map((row) => row.id);
  f.app.db.prepare('UPDATE venues SET owner_id=? WHERE id=?').run(owner.id, ids[0]);

  assert.equal((await f.bookVenue(owner.request, { id: ids[1], packages: [{}] })).status, 403);
  for (const account of [owner, provider]) {
    const switched = await account.request('/api/auth/role', { role: 'customer' });
    assert.equal(switched.status, 200);
    assert.ok(switched.body.user.roles.includes('customer'));
  }
  const venues = (await owner.request('/api/bootstrap')).body.venues;
  const own = venues.find((venue) => venue.id === ids[0]);
  assert.equal((await f.bookVenue(owner.request, own)).body.code, 'own_venue');
  assert.equal((await f.bookVenue(owner.request, venues.find((venue) => venue.id === ids[1]))).status, 201);
  assert.equal((await f.bookVenue(provider.request, own)).status, 201);

  // roles that were not approved stay closed, and the administrator never becomes a customer
  assert.equal((await owner.request('/api/auth/role', { role: 'provider' })).status, 403);
  assert.equal((await provider.request('/api/auth/role', { role: 'owner' })).status, 403);
  assert.equal((await f.admin('/api/auth/role', { role: 'customer' })).status, 403);

  // one person can hold all three; a rejected request does not stop the owner account
  assert.equal((await owner.request('/api/customer/provider-application', { application: APPLICATION })).status, 201);
  const id = f.applicationId(owner.id);
  await f.admin(`/api/admin/provider-applications/${id}/reject`, { reason: 'بيانات ناقصة' });
  assert.equal(f.app.db.prepare('SELECT active FROM users WHERE id=?').get(owner.id).active, 1);
  assert.equal((await owner.request('/api/customer/provider-application', { application: APPLICATION })).status, 201);
  assert.equal((await f.admin(`/api/admin/provider-applications/${id}/approve`, {})).status, 200);
  assert.deepEqual((await owner.request('/api/auth/me')).body.user.roles, ['owner', 'customer', 'provider']);

  // approving a suspended account's application does not reactivate it
  const late = await f.register('late@example.test', 'customer');
  await late.request('/api/customer/provider-application', { application: APPLICATION });
  f.app.db.prepare('UPDATE users SET active=0 WHERE id=?').run(late.id);
  assert.equal((await f.admin(`/api/admin/provider-applications/${f.applicationId(late.id)}/approve`, {})).status, 200);
  assert.equal(f.app.db.prepare('SELECT active FROM users WHERE id=?').get(late.id).active, 0);
});

test('services of providers added by the administrator are visible, and older providers can be approved', async (t) => {
  const f = await setup(t);
  const customer = await f.register('customer@example.test', 'customer');
  const addService = async (id, name) => {
    assert.equal((await f.admin(`/api/admin/providers/${id}`, { categories: ['photography'] }, 'PATCH')).status, 200);
    const result = await f.admin(`/api/admin/providers/${id}/services`, {
      category: 'photography', name, description: '', price: 50, start: '17:00', end: '20:00',
      cancellation_policy: 'non_refundable', cancellation_days: 1, active: true,
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
  };
  const visible = async () => (await customer.request('/api/bootstrap')).body.providerServices.map((item) => item.name).sort();
  const created = await f.admin('/api/admin/users', { name: 'مقدم', email: 'p1@example.test', password: PASSWORD, role: 'provider' });
  await addService(created.body.id, 'تصوير أ');
  assert.deepEqual(await visible(), ['تصوير أ']);

  const registered = await f.register('p2@example.test', 'provider');
  await addService(registered.id, 'تصوير ب');
  assert.deepEqual(await visible(), ['تصوير أ']);
  const hidden = f.app.db.prepare('SELECT * FROM provider_services WHERE provider_id=?').get(registered.id);
  const request = () => customer.request('/api/service-bookings', {
    service_id: hidden.id, date: '2030-03-01', service_name: hidden.name, description: hidden.description, vehicle_type: hidden.vehicle_type,
    decoration_package: hidden.decoration_package, price: hidden.price, start: hidden.start, end: hidden.end,
    cancellation_policy: hidden.cancellation_policy, cancellation_days: hidden.cancellation_days,
  });
  assert.equal((await request()).status, 404, 'a provider awaiting approval cannot be booked by service id');
  assert.equal((await f.admin(`/api/admin/providers/${registered.id}`, { approved: true }, 'PATCH')).status, 200);
  assert.deepEqual(await visible(), ['تصوير أ', 'تصوير ب']);
  assert.equal((await request()).status, 201);
  const route = (id) => `/api/admin/providers/${id === hidden.id ? registered.id : created.body.id}/services/${id}`;
  const unused = f.app.db.prepare('SELECT id FROM provider_services WHERE provider_id=?').get(created.body.id);
  assert.equal((await f.admin(route(hidden.id), undefined, 'DELETE')).body.code, 'service_has_bookings');
  assert.equal((await f.admin(route(unused.id), undefined, 'DELETE')).status, 200);
  assert.deepEqual(await visible(), ['تصوير ب']);
});

test('demo accounts cannot book, apply or delete themselves through the customer workspace', async (t) => {
  const f = await setup(t);
  const demo = f.client();
  const signedIn = await demo('/api/auth/demo-login', { role: 'owner' });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  assert.equal((await demo('/api/auth/role', { role: 'customer' })).status, 200);
  const venue = (await demo('/api/bootstrap')).body.venues[0];
  assert.equal((await f.bookVenue(demo, venue)).body.code, 'registration_required');
  assert.equal((await demo('/api/customer/provider-application', { application: APPLICATION })).body.code, 'registration_required');
  assert.equal((await demo('/api/account/delete', { confirm: true })).body.code, 'demo_account');
});
