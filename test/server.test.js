import test from 'node:test';
import assert from 'node:assert/strict';
import { approveWaitingServices } from './approve-services.js';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRiwaqApp, HttpError } from '../server.js';
import { createThawaniCredentialStore } from '../enterprise/thawani.js';
import * as OTPAuth from 'otpauth';

/** Bookings made before the deposit moved to cash had the platform hold it; the old settlement still serves them. */
const holdDepositOnPlatform = (db, id) => db.prepare(`UPDATE bookings SET deposit=cash_deposit,total=ROUND(total+cash_deposit,2),cash_deposit=0
  WHERE id=? AND cash_deposit>0`).run(id);

const ADMIN_EMAIL = 'admin@example.test';
const ADMIN_PASSWORD = 'TsBirxOlrE2c#7q';

function futureDate(days = 5) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function muscatDate(offset = 0) {
  const date = new Date(Date.now() + offset * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Muscat',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function registerBookingCustomer(client) {
  const result = await client.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'عميل مسجل', email: 'booking-customer@example.test', password: 'TsSemww8ULYx#7q', role: 'customer' },
  });
  assert.equal(result.status, 201);
}

async function approveVenueDraft(fixture, owner, venueId, admin = null) {
  if (!admin) {
    admin = fixture.client();
    assert.equal((await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })).status, 200);
  }
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.id === venueId);
  assert.ok(venue?.edit_revision);
  assert.equal((await owner.request(`/api/venues/${venueId}/edit/submit`, { method: 'POST', body: { revision: venue.edit_revision } })).status, 200);
  assert.equal((await admin.request(`/api/venues/${venueId}/edit/approve`, { method: 'POST', body: { revision: venue.edit_revision } })).status, 200);
}

async function createFixture(options = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-test-'));
  const application = await createRiwaqApp({
    dbPath: path.join(directory, 'test.sqlite3'),
    uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: ADMIN_EMAIL,
    adminPassword: ADMIN_PASSWORD,
    log: () => {},
    ...options,
  });
  await new Promise((resolve, reject) => {
    application.server.once('error', reject);
    application.server.listen(0, '127.0.0.1', resolve);
  });
  const address = application.server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  async function close() {
    await new Promise((resolve) => application.server.close(resolve));
    application.db.close();
    await rm(directory, { recursive: true, force: true });
  }

  function client() {
    let cookie = '';
    let csrf = '';
    let panel = false;
    return {
      get csrf() { return csrf; },
      async download(route, { includePanel = true } = {}) {
        const headers = {};
        if (cookie) headers.cookie = cookie;
        if (panel && includePanel) headers['x-ons-panel'] = 'admin';
        return fetch(`${baseUrl}${route}`, { headers });
      },
      startUpload(route, body) {
        const payload = JSON.stringify(body);
        const request = httpRequest(`${baseUrl}${route}`, {
          method: 'POST',
          headers: { origin: baseUrl, cookie, 'x-csrf-token': csrf, 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) },
        });
        const response = new Promise((resolve, reject) => {
          request.on('error', reject);
          request.on('response', async (incoming) => {
            const chunks = [];
            for await (const chunk of incoming) chunks.push(chunk);
            resolve({ status: incoming.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) });
          });
        });
        request.write(payload.slice(0, 1));
        return { finish: () => request.end(payload.slice(1)), abort: () => request.destroy(), response };
      },
      async request(route, { method = 'GET', body, origin = baseUrl, omitCsrf = false } = {}) {
        if (route === '/api/admin/login' || route === '/api/admin/demo-login') panel = true;
        const headers = { origin };
        if (panel) headers['x-ons-panel'] = 'admin';
        if (cookie) headers.cookie = cookie;
        if (method !== 'GET' && method !== 'HEAD') headers['content-type'] = 'application/json';
        if (method !== 'GET' && method !== 'HEAD' && !omitCsrf && csrf) headers['x-csrf-token'] = csrf;
        const response = await fetch(`${baseUrl}${route}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const setCookies = response.headers.getSetCookie();
        if (setCookies.length) cookie = setCookies.map((value) => value.split(';', 1)[0]).join('; ');
        if (/^\/api\/provider\/services(\/|$)/.test(route) && response.ok) approveWaitingServices(application);
        const responseBody = await response.json();
        if (responseBody.csrf) csrf = responseBody.csrf;
        return { status: response.status, body: responseBody };
      },
    };
  }

  return { ...application, baseUrl, client, close };
}

test('provider role migration preserves legacy users, sessions, references and schema objects', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-provider-migration-'));
  const dbPath = path.join(directory, 'test.sqlite3');
  let db = new DatabaseSync(dbPath);
  t.after(async () => {
    if (db) db.close();
    await rm(directory, { recursive: true, force: true });
  });
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin', 'owner', 'customer')),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)), created_at TEXT NOT NULL,
      legacy_data TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX users_legacy_data ON users(legacy_data);
    CREATE TABLE legacy_events (user_id TEXT NOT NULL REFERENCES users(id));
    CREATE TRIGGER users_legacy_update AFTER UPDATE OF legacy_data ON users
      BEGIN INSERT INTO legacy_events VALUES (NEW.id); END;
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      csrf_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL);
    INSERT INTO users VALUES ('legacy','Legacy','legacy@example.test','saved-hash','customer',1,'2020-01-01','keep');
    INSERT INTO sessions VALUES ('saved-token','legacy','saved-csrf',9999999999,'2020-01-01');
    INSERT INTO legacy_events VALUES ('legacy');`);
  db.close();
  db = null;
  const app = await createRiwaqApp({
    dbPath, uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: ADMIN_EMAIL, adminPassword: ADMIN_PASSWORD,
  });
  db = app.db;
  assert.equal(db.prepare("SELECT legacy_data FROM users WHERE id='legacy'").get().legacy_data, 'keep');
  assert.equal(db.prepare("SELECT csrf_hash FROM sessions WHERE token_hash='saved-token'").get().csrf_hash, 'saved-csrf');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM legacy_events WHERE user_id='legacy'").get().n, 1);
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='users_legacy_data'").get());
  db.prepare("UPDATE users SET legacy_data='updated' WHERE id='legacy'").run();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM legacy_events WHERE user_id='legacy'").get().n, 2);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.prepare("INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES('provider','Provider','provider@example.test','hash','provider','2020-01-01')").run();
});

test('providers register and privately manage multiple service categories', async (t) => {
  let code = '';
  const fixture = await createFixture({ verificationCodeSender: (message) => { code = message.code; } });
  t.after(fixture.close);
  const provider = fixture.client();
  const registered = await provider.request('/api/auth/register', {
    method: 'POST', body: { name: 'مقدم خدمات', email: 'provider@example.test', password: 'TsMny5xP4Svy#7q', role: 'provider' },
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.user.role, 'provider');
  assert.equal((await provider.request('/api/provider/categories', {
    method: 'PUT', body: { categories: ['photography', 'hospitality'] },
  })).status, 200);
  assert.equal((await provider.request('/api/provider/categories', {
    method: 'PUT', body: { categories: ['photography', 'photography'] },
  })).status, 400);
  const data = (await provider.request('/api/bootstrap')).body;
  assert.deepEqual(data.providerCategories, ['hospitality', 'photography']);
  assert.deepEqual(data.venues, []);
  assert.deepEqual(data.bookings, []);
  const other = fixture.client();
  await other.request('/api/auth/otp/request', {
    method: 'POST', body: { channel: 'email', identifier: 'other-provider@example.test', purpose: 'register' },
  });
  const otp = await other.request('/api/auth/otp/register', {
    method: 'POST', body: { channel: 'email', identifier: 'other-provider@example.test', code, name: 'مقدم آخر', role: 'provider' },
  });
  assert.equal(otp.status, 201);
  assert.deepEqual((await other.request('/api/bootstrap')).body.providerCategories, []);
  const customer = fixture.client();
  await customer.request('/api/auth/register', {
    method: 'POST', body: { name: 'عميل', email: 'customer@example.test', password: 'TseXCnLNiCuk#7q', role: 'customer' },
  });
  assert.equal((await customer.request('/api/provider/categories', {
    method: 'PUT', body: { categories: ['wedding_cars'] },
  })).status, 403);
});

test('provider date ranges are atomic, provider-scoped and apply to all services', async (t) => {
  const fixture = await createFixture({ clock: () => new Date('2030-01-01T04:00:00Z') });
  t.after(fixture.close);
  const provider = fixture.client(), other = fixture.client(), customer = fixture.client(), owner = fixture.client(), admin = fixture.client();
  const register = (client, email, role) => client.request('/api/auth/register', {
    method: 'POST', body: { name: 'Range test', email, password: 'TscCSNqJ1Btl#7q', role },
  });
  const providerId = (await register(provider, 'provider-range@example.test', 'provider')).body.user.id;
  const otherId = (await register(other, 'provider-range-other@example.test', 'provider')).body.user.id;
  const customerId = (await register(customer, 'provider-range-customer@example.test', 'customer')).body.user.id;
  await register(owner, 'provider-range-owner@example.test', 'owner');
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const definition = { category: 'photography', name: 'تصوير', description: '', price: 100, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2, active: true };
  for (const [client, id] of [[provider, providerId], [other, otherId]]) {
    assert.equal((await client.request('/api/provider/categories', { method: 'PUT', body: { categories: ['photography'] } })).status, 200);
    assert.equal((await admin.request(`/api/admin/provider-commissions/${id}`, { method: 'PUT', body: { rate: 10 } })).status, 200);
  }
  const service = (await provider.request('/api/provider/services', { method: 'POST', body: definition })).body.service;
  const second = (await provider.request('/api/provider/services', { method: 'POST', body: { ...definition, name: 'خدمة أخرى' } })).body.service;
  const otherService = (await other.request('/api/provider/services', { method: 'POST', body: definition })).body.service;
  const booking = fixture.db.prepare(`INSERT INTO service_bookings
    (id,service_id,provider_id,customer_id,service_name,category,date,start,end,price,commission_rate,cancellation_policy,cancellation_days,status,payment_status,created_at,updated_at)
    VALUES(?,?,?,?,?,'photography',?,'17:00','20:00',100,10,'deadline',2,?,'unpaid','2020','2020')`);
  for (const [date, status] of [['2030-01-05', 'pending'], ['2030-01-06', 'awaiting_payment'], ['2030-01-07', 'confirmed'], ['2030-01-08', 'cancelled'], ['2030-01-09', 'rejected']]) {
    booking.run(`range-${status}`, service.id, providerId, customerId, service.name, date, status);
  }
  booking.run('other-booking', otherService.id, otherId, customerId, otherService.name, '2030-01-10', 'pending');
  const put = (client, body) => client.request('/api/provider/unavailable-date-range', { method: 'PUT', body });
  const oneDay = (date, blocked = true) => ({ start: date, end: date, blocked });
  assert.equal((await provider.request('/api/provider/unavailable-dates', { method: 'PUT', body: { date: '2030-01-04', blocked: true } })).status, 200);
  const conflict = await put(provider, { start: '2030-01-04', end: '2030-01-09', blocked: true });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code, 'date_range_has_bookings');
  assert.deepEqual(conflict.body.conflictDates, ['2030-01-05', '2030-01-06', '2030-01-07']);
  const dates = (id) => fixture.db.prepare('SELECT date FROM provider_unavailable_dates WHERE provider_id=? ORDER BY date').all(id).map((row) => row.date);
  assert.deepEqual(dates(providerId), ['2030-01-04']);
  assert.equal((await put(provider, { start: '2030-01-08', end: '2030-01-10', blocked: true })).body.changed, 3);
  assert.equal((await put(provider, { start: '2030-01-08', end: '2030-01-10', blocked: true })).body.changed, 0);
  assert.equal((await put(other, oneDay('2030-01-11'))).body.changed, 1);
  for (const item of [service, second]) {
    assert.equal((await customer.request(`/api/services/${item.id}/availability?date=2030-01-10`)).body.available, false);
  }
  const unavailableServiceRange = await customer.request('/api/service-availability?from=2030-01-04&to=2030-01-10');
  assert.ok(unavailableServiceRange.body.unavailableProviderIds.includes(providerId));
  const serviceRangeWithOneOpenDay = await customer.request('/api/service-availability?from=2030-01-04&to=2030-01-11');
  assert.ok(!serviceRangeWithOneOpenDay.body.unavailableProviderIds.includes(providerId));
  assert.equal((await customer.request('/api/service-availability?from=2030-01-04')).status, 400);
  assert.equal((await provider.request('/api/service-availability?from=2030-01-04&to=2030-01-10')).status, 403);
  const serviceRequest = { service_id: second.id, service_name: second.name, description: second.description, vehicle_type: second.vehicle_type, decoration_package: second.decoration_package,
    date: '2030-01-10', price: second.price, start: second.start, end: second.end, cancellation_policy: second.cancellation_policy, cancellation_days: second.cancellation_days };
  assert.equal((await customer.request('/api/service-bookings', { method: 'POST', body: serviceRequest })).body.code, 'date_unavailable');
  assert.equal((await put(provider, { start: '2030-01-05', end: '2030-01-10', blocked: false })).body.changed, 3);
  assert.equal((await put(provider, { start: '2030-01-05', end: '2030-01-10', blocked: false })).body.changed, 0);
  assert.equal((await customer.request(`/api/services/${second.id}/availability?date=2030-01-10`)).body.available, true);
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS n FROM service_bookings WHERE provider_id=?').get(providerId).n, 5);
  assert.deepEqual(dates(otherId), ['2030-01-11']);
  assert.equal((await put(provider, oneDay('2030-01-01'))).body.changed, 1);
  for (const invalid of [
    { start: '2030-01-03', end: '2030-01-02', blocked: true },
    { start: '2030-02-30', end: '2030-03-01', blocked: true },
    oneDay('2029-12-31'),
    { start: '2030-01-01', end: '2030-01-02', blocked: 'true' },
  ]) assert.equal((await put(provider, invalid)).status, 400);
  assert.equal((await put(customer, oneDay('2030-01-01'))).status, 403);
  assert.equal((await put(owner, oneDay('2030-01-01'))).status, 403);
  assert.equal((await put(admin, oneDay('2030-01-01'))).status, 403);
  assert.equal((await put(fixture.client(), oneDay('2030-01-01'))).status, 401);
  const maxRange = { start: '2031-02-01', end: '2032-02-01', blocked: true };
  assert.equal((await put(provider, maxRange)).body.changed, 366);
  assert.equal((await put(provider, { ...maxRange, end: '2032-02-02' })).body.code, 'date_range_too_long');
  assert.equal((await put(provider, { ...maxRange, blocked: false })).body.changed, 366);
  fixture.db.prepare('INSERT INTO provider_unavailable_dates(provider_id,date) VALUES(?,?)').run(providerId, '2029-12-31');
  assert.equal((await put(provider, oneDay('2029-12-31', false))).body.changed, 1);
  assert.equal((await provider.request('/api/provider/unavailable-dates', { method: 'PUT', body: { date: '2029-12-31', blocked: false } })).status, 400);
});

test('service pricing options are validated, displayed and snapshotted for bookings', async (t) => {
  const fixture = await createFixture({ clock: () => new Date('2030-01-01T04:00:00Z') });
  t.after(fixture.close);
  const provider = fixture.client(), customer = fixture.client(), admin = fixture.client();
  for (const [client, email, role] of [[provider, 'options-provider@example.test', 'provider'], [customer, 'options-customer@example.test', 'customer']]) {
    assert.equal((await client.request('/api/auth/register', { method: 'POST', body: { name: 'حساب اختبار', email, password: 'TseR2XJM9EgT#7q', role } })).status, 201);
  }
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  await provider.request('/api/provider/categories', { method: 'PUT', body: { categories: ['photography', 'hospitality', 'wedding_cars'] } });
  const base = { name: 'باقة', description: '', price: 100, start: '17:00', end: '18:00', cancellation_policy: 'deadline', cancellation_days: 2, active: true };
  const options = [
    { ...base, category: 'photography' },
    { ...base, category: 'photography', price: 175, end: '19:00' },
    { ...base, category: 'hospitality', name: 'باقة الضيافة' },
    { ...base, category: 'wedding_cars', name: 'باقة السيارة', description: 'تشمل التوصيل', vehicle_type: 'سيارة كلاسيكية', decoration_package: 'زينة الورد', price: 250 },
  ];
  assert.equal((await provider.request('/api/provider/services', { method: 'POST', body: { ...options[3], decoration_package: '' } })).status, 400);
  const saved = [];
  for (const option of options) {
    const response = await provider.request('/api/provider/services', { method: 'POST', body: option });
    assert.equal(response.status, 201);
    saved.push(response.body.service);
  }
  const providerId = (await provider.request('/api/auth/me')).body.user.id;
  await admin.request(`/api/admin/provider-commissions/${providerId}`, { method: 'PUT', body: { rate: 10 } });
  const listed = (await customer.request('/api/bootstrap')).body.providerServices;
  assert.equal(listed.length, 4);
  assert.equal(listed.find((item) => item.id === saved[1].id).price, 175);
  const car = listed.find((item) => item.id === saved[3].id);
  assert.equal(car.vehicle_type, 'سيارة كلاسيكية');
  assert.equal(car.decoration_package, 'زينة الورد');
  const booking = { service_id: car.id, service_name: car.name, description: car.description, vehicle_type: car.vehicle_type, decoration_package: car.decoration_package,
    date: '2030-01-05', price: car.price, start: car.start, end: car.end, cancellation_policy: car.cancellation_policy, cancellation_days: car.cancellation_days };
  assert.equal((await customer.request('/api/service-bookings', { method: 'POST', body: { ...booking, decoration_package: 'زينة أخرى' } })).status, 409);
  const booked = await customer.request('/api/service-bookings', { method: 'POST', body: booking });
  assert.equal(booked.status, 201);
  const changed = { ...options[3], name: 'باقة معدلة', description: 'عرض جديد', vehicle_type: 'سيارة أخرى', decoration_package: 'زينة أخرى', price: 300 };
  assert.equal((await provider.request(`/api/provider/services/${car.id}`, { method: 'PATCH', body: changed })).status, 200);
  assert.equal((await customer.request('/api/service-bookings', { method: 'POST', body: { ...booking, date: '2030-01-06' } })).status, 409);
  const snapshot = (await customer.request('/api/bootstrap')).body.serviceBookings.find((item) => item.id === booked.body.id);
  assert.equal(snapshot.service_name, 'باقة السيارة');
  assert.equal(snapshot.service_description, 'تشمل التوصيل');
  assert.equal(snapshot.vehicle_type, 'سيارة كلاسيكية');
  assert.equal(snapshot.decoration_package, 'زينة الورد');
  assert.equal(snapshot.price, 250);
});

test('service pricing migration preserves existing offers and bookings', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-pricing-migration-'));
  const dbPath = path.join(directory, 'test.sqlite3');
  const options = { dbPath, uploadsDirectory: path.join(directory, 'uploads'), adminEmail: ADMIN_EMAIL, adminPassword: ADMIN_PASSWORD };
  let app = await createRiwaqApp(options);
  t.after(async () => { if (app) app.db.close(); await rm(directory, { recursive: true, force: true }); });
  app.db.exec(`INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES
    ('provider','Provider','pricing-provider@example.test','hash','provider','2020-01-01'),
    ('customer','Customer','pricing-customer@example.test','hash','customer','2020-01-01');
    INSERT INTO provider_services(id,provider_id,category,name,price,start,end,cancellation_policy,cancellation_days,created_at,updated_at)
    VALUES('service','provider','wedding_cars','Old offer',100,'17:00','18:00','deadline',2,'2020-01-01','2020-01-01');
    INSERT INTO service_bookings(id,service_id,provider_id,customer_id,service_name,category,date,start,end,price,commission_rate,cancellation_policy,cancellation_days,status,payment_status,created_at,updated_at)
    VALUES('booking','service','provider','customer','Old offer','wedding_cars','2030-01-01','17:00','18:00',100,10,'deadline',2,'pending','unpaid','2020-01-01','2020-01-01');
    ALTER TABLE provider_services DROP COLUMN vehicle_type;
    ALTER TABLE provider_services DROP COLUMN decoration_package;
    ALTER TABLE service_bookings DROP COLUMN vehicle_type;
    ALTER TABLE service_bookings DROP COLUMN decoration_package;
    ALTER TABLE service_bookings DROP COLUMN service_description;`);
  app.db.close();
  app = null;
  app = await createRiwaqApp(options);
  const offer = app.db.prepare("SELECT name,price,vehicle_type,decoration_package FROM provider_services WHERE id='service'").get();
  const booking = app.db.prepare("SELECT service_name,service_description,price,vehicle_type,decoration_package FROM service_bookings WHERE id='booking'").get();
  assert.equal(offer.name, 'Old offer');
  assert.equal(offer.price, 100);
  assert.equal(offer.vehicle_type, '');
  assert.equal(booking.service_name, 'Old offer');
  assert.equal(booking.price, 100);
  assert.equal(booking.decoration_package, '');
  assert.equal(booking.service_description, '');
  assert.deepEqual(app.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('service booking enforces provider availability, approval, simulated payment and timed review', async (t) => {
  let clock = new Date('2030-01-01T04:00:00Z');
  const fixture = await createFixture({ clock: () => clock });
  t.after(fixture.close);
  const provider = fixture.client();
  const customer = fixture.client();
  const rival = fixture.client();
  const admin = fixture.client();
  for (const [client, email, role] of [[provider, 'service-provider@example.test', 'provider'], [customer, 'service-customer@example.test', 'customer'], [rival, 'service-rival@example.test', 'customer']]) {
    assert.equal((await client.request('/api/auth/register', { method: 'POST', body: { name: 'حساب اختبار', email, password: 'TseR2XJM9EgT#7q', role } })).status, 201);
  }
  assert.equal((await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })).status, 200);
  await provider.request('/api/provider/categories', { method: 'PUT', body: { categories: ['photography'] } });
  const definition = { category: 'photography', name: 'تصوير', description: '', price: 100, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2, active: true };
  const service = await provider.request('/api/provider/services', { method: 'POST', body: definition });
  assert.equal(service.status, 201);
  const providerId = (await provider.request('/api/auth/me')).body.user.id;
  assert.equal((await customer.request(`/api/admin/provider-commissions/${providerId}`, { method: 'PUT', body: { rate: 10 } })).status, 403);
  assert.equal((await admin.request(`/api/admin/provider-commissions/${providerId}`, { method: 'PUT', body: { rate: 10 } })).status, 200);
  const date = '2030-01-05';
  const venue = (await customer.request('/api/bootstrap')).body.venues[0];
  const venueBooking = await customer.request('/api/bookings', { method: 'POST', body: {
    venue_id: venue.id, date, guests: 10, package: venue.packages[0].name, deposit: venue.deposit,
    cancellation_policy: venue.cancellation_policy, cancellation_days: venue.cancellation_days,
  } });
  assert.equal(venueBooking.status, 201);
  await provider.request('/api/provider/unavailable-dates', { method: 'PUT', body: { date, blocked: true } });
  const request = { service_id: service.body.service.id, service_name: 'تصوير', description: '', vehicle_type: '', decoration_package: '', date, price: 100, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2, venue_booking_id: venueBooking.body.booking.id };
  assert.equal((await rival.request('/api/service-bookings', { method: 'POST', body: request })).status, 400);
  assert.equal((await customer.request('/api/service-bookings', { method: 'POST', body: request })).status, 409);
  assert.equal((await customer.request('/api/service-bookings', { method: 'POST', body: { ...request, date: '2030-01-06' } })).body.code, 'invalid_venue_booking');
  await provider.request('/api/provider/unavailable-dates', { method: 'PUT', body: { date, blocked: false } });
  const booking = await customer.request('/api/service-bookings', { method: 'POST', body: request });
  assert.equal(booking.status, 201);
  const id = booking.body.id;
  for (const client of [customer, provider]) {
    const linked = (await client.request('/api/bootstrap')).body.serviceBookings.find((item) => item.id === id);
    assert.equal(linked.venue_booking_id, venueBooking.body.booking.id);
    assert.equal(linked.linked_venue_name, venue.name);
    assert.equal(linked.linked_venue_status, 'pending');
  }
  assert.equal((await customer.request(`/api/bookings/${venueBooking.body.booking.id}/cancel`, { method: 'POST', body: {} })).status, 200);
  const afterCancellation = (await provider.request('/api/bootstrap')).body.serviceBookings.find((item) => item.id === id);
  assert.equal(afterCancellation.status, 'pending');
  assert.equal(afterCancellation.linked_venue_status, 'cancelled');
  assert.equal((await customer.request('/api/service-bookings', { method: 'POST', body: request })).body.code, 'invalid_venue_booking');
  const independent = await customer.request('/api/service-bookings', { method: 'POST', body: { ...request, date: '2030-01-15', venue_booking_id: '' } });
  assert.equal(independent.status, 201);
  assert.equal((await customer.request('/api/bootstrap')).body.serviceBookings.find((item) => item.id === independent.body.id).venue_booking_id, null);
  const eventRoute = `/api/customer/events/${venueBooking.body.booking.id}`;
  const event = await customer.request(eventRoute);
  assert.equal(event.status, 200);
  assert.equal(event.body.booking.status, 'cancelled');
  assert.equal(event.body.booking.venue, venue.name);
  assert.deepEqual(event.body.services.map((item) => item.id), [id]);
  assert.equal(event.body.services[0].status, 'pending');
  assert.equal((await rival.request(eventRoute)).status, 404);
  assert.equal((await provider.request(eventRoute)).status, 403);
  assert.equal((await admin.request(eventRoute)).status, 403);
  assert.equal((await fixture.client().request(eventRoute)).status, 401);
  assert.equal((await provider.request('/api/provider/unavailable-dates', { method: 'PUT', body: { date, blocked: true } })).status, 409);
  const second = await provider.request('/api/provider/services', { method: 'POST', body: { ...definition, name: 'خدمة أخرى' } });
  assert.equal((await rival.request('/api/service-bookings', { method: 'POST', body: { ...request, service_id: second.body.service.id, service_name: 'خدمة أخرى', venue_booking_id: '' } })).status, 409);
  assert.equal((await rival.request('/api/service-bookings', { method: 'POST', body: { ...request, date: '2030-01-06', venue_booking_id: 'not-owned' } })).status, 400);
  assert.equal((await rival.request('/api/service-bookings', { method: 'POST', body: { ...request, venue_booking_id: '' } })).status, 409);
  assert.equal((await customer.request(`/api/service-bookings/${id}/pay`, { method: 'POST', body: {} })).status, 409);
  assert.equal((await rival.request(`/api/service-bookings/${id}/approve`, { method: 'POST', body: {} })).status, 403);
  assert.equal((await provider.request(`/api/service-bookings/${id}/approve`, { method: 'POST', body: {} })).status, 200);
  assert.equal((await customer.request(`/api/service-bookings/${id}/pay`, { method: 'POST', body: {} })).status, 200);
  assert.equal((await customer.request(`/api/service-bookings/${id}/pay`, { method: 'POST', body: {} })).status, 409);
  assert.equal((await customer.request(`/api/service-bookings/${id}/review`, { method: 'POST', body: { rating: 5 } })).status, 409);
  clock = new Date('2030-01-05T16:00:00Z');
  assert.equal((await customer.request(`/api/service-bookings/${id}/review`, { method: 'POST', body: { rating: 5 } })).status, 200);
  assert.equal((await customer.request(`/api/service-bookings/${id}/review`, { method: 'POST', body: { rating: 5 } })).status, 409);
  assert.equal((await rival.request('/api/bootstrap')).body.serviceBookings.length, 0);
  const balance = (await provider.request('/api/bootstrap')).body.serviceBalances[0];
  assert.equal(balance.gross, 100);
  assert.equal(balance.commission, 10);
  assert.equal(balance.net, 90);
  const insertHistory = fixture.db.prepare(`INSERT INTO service_bookings
    (id,service_id,provider_id,customer_id,venue_booking_id,service_name,category,date,start,end,price,commission_rate,cancellation_policy,cancellation_days,status,payment_status,created_at,updated_at)
    SELECT ?,service_id,provider_id,customer_id,venue_booking_id,service_name,category,date,start,end,price,commission_rate,cancellation_policy,cancellation_days,'cancelled','unpaid','2031','2031'
    FROM service_bookings WHERE id=?`);
  fixture.db.exec('BEGIN');
  for (let i = 0; i < 305; i++) insertHistory.run(`event-history-${i}`, id);
  fixture.db.exec('COMMIT');
  const history = (await customer.request(eventRoute)).body;
  assert.equal(history.services.length, 306);
  assert.equal(history.services.find((item) => item.id === id).status, 'confirmed');
  assert.ok(!history.services.some((item) => item.id === independent.body.id));
  assert.ok(!(await customer.request('/api/bootstrap')).body.serviceBookings.some((item) => item.id === id));
});

test('service cancellation snapshots refund policy and review deadline is five days', async (t) => {
  let clock = new Date('2031-02-01T04:00:00Z');
  const fixture = await createFixture({ clock: () => clock });
  t.after(fixture.close);
  const provider = fixture.client(), customer = fixture.client(), admin = fixture.client();
  for (const [client, email, role] of [[provider, 'cancel-provider@example.test', 'provider'], [customer, 'cancel-customer@example.test', 'customer']]) {
    await client.request('/api/auth/register', { method: 'POST', body: { name: 'حساب اختبار', email, password: 'TseR2XJM9EgT#7q', role } });
  }
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  await provider.request('/api/provider/categories', { method: 'PUT', body: { categories: ['hospitality'] } });
  const definition = { category: 'hospitality', name: 'ضيافة', description: '', price: 250, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2, active: true };
  const service = (await provider.request('/api/provider/services', { method: 'POST', body: definition })).body.service;
  const providerId = (await provider.request('/api/auth/me')).body.user.id;
  await admin.request(`/api/admin/provider-commissions/${providerId}`, { method: 'PUT', body: { rate: 12 } });
  const makeRequest = (date) => ({ service_id: service.id, service_name: 'ضيافة', description: '', vehicle_type: '', decoration_package: '', date, price: 250, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2 });
  const first = (await customer.request('/api/service-bookings', { method: 'POST', body: makeRequest('2031-02-05') })).body.id;
  await provider.request(`/api/service-bookings/${first}/approve`, { method: 'POST', body: {} });
  await customer.request(`/api/service-bookings/${first}/pay`, { method: 'POST', body: {} });
  await provider.request(`/api/provider/services/${service.id}`, { method: 'PATCH', body: { ...definition, cancellation_policy: 'non_refundable' } });
  await customer.request(`/api/service-bookings/${first}/cancel`, { method: 'POST', body: {} });
  let saved = (await customer.request('/api/bootstrap')).body.serviceBookings.find((booking) => booking.id === first);
  assert.equal(saved.refund_amount, 250);
  assert.equal(saved.payment_status, 'refunded');
  assert.equal((await customer.request(`/api/service-bookings/${first}/cancel`, { method: 'POST', body: {} })).status, 409);
  assert.deepEqual((await provider.request('/api/bootstrap')).body.serviceBalances, []);
  const nonref = (await customer.request('/api/service-bookings', { method: 'POST', body: { ...makeRequest('2031-02-07'), cancellation_policy: 'non_refundable' } })).body.id;
  await provider.request(`/api/service-bookings/${nonref}/approve`, { method: 'POST', body: {} });
  await customer.request(`/api/service-bookings/${nonref}/pay`, { method: 'POST', body: {} });
  await admin.request(`/api/admin/provider-commissions/${providerId}`, { method: 'PUT', body: { rate: 30 } });
  await customer.request(`/api/service-bookings/${nonref}/cancel`, { method: 'POST', body: {} });
  saved = (await customer.request('/api/bootstrap')).body.serviceBookings.find((booking) => booking.id === nonref);
  assert.equal(saved.refund_amount, 0);
  assert.equal(saved.payment_status, 'paid');
  const balance = (await provider.request('/api/bootstrap')).body.serviceBalances[0];
  assert.equal(balance.gross, 250);
  assert.equal(balance.commission, 30);
  assert.equal(balance.net, 220);
  await provider.request(`/api/provider/services/${service.id}`, { method: 'PATCH', body: definition });
  const second = (await customer.request('/api/service-bookings', { method: 'POST', body: makeRequest('2031-02-06') })).body.id;
  await provider.request(`/api/service-bookings/${second}/approve`, { method: 'POST', body: {} });
  await customer.request(`/api/service-bookings/${second}/pay`, { method: 'POST', body: {} });
  clock = new Date('2031-02-11T16:00:00Z');
  assert.equal((await customer.request(`/api/service-bookings/${second}/review`, { method: 'POST', body: { rating: 4 } })).status, 409);
});

test('service payouts simulate admin-only transfers without exceeding earned balances', async (t) => {
  let clock = new Date('2030-01-05T16:00:00Z');
  const fixture = await createFixture({ clock: () => clock });
  t.after(fixture.close);
  const provider = fixture.client(), other = fixture.client(), customer = fixture.client(), admin = fixture.client();
  for (const [client, email, role] of [[provider, 'payout-provider@example.test', 'provider'], [other, 'other-provider@example.test', 'provider'], [customer, 'payout-client@example.test', 'customer']]) {
    assert.equal((await client.request('/api/auth/register', { method: 'POST', body: { name: 'حساب اختبار', email, password: 'TseR2XJM9EgT#7q', role } })).status, 201);
  }
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const providerId = (await provider.request('/api/auth/me')).body.user.id;
  const customerId = (await customer.request('/api/auth/me')).body.user.id;
  await provider.request('/api/provider/categories', { method: 'PUT', body: { categories: ['photography'] } });
  const service = (await provider.request('/api/provider/services', { method: 'POST', body: { category: 'photography', name: 'تصوير',
    description: '', price: 100, start: '17:00', end: '19:00', cancellation_policy: 'deadline', cancellation_days: 2, active: true } })).body.service;
  const insert = fixture.db.prepare(`INSERT INTO service_bookings(id,service_id,provider_id,customer_id,service_name,category,date,start,end,
    price,commission_rate,cancellation_policy,cancellation_days,status,payment_status,created_at,updated_at)
    VALUES(?,?,?,?,?,'photography',?,'17:00','19:00',?,?,'deadline',2,?,?,?,?)`);
  const created = '2030-01-01T04:00:00.000Z';
  for (const [id,date,price,rate,status,payment] of [
    ['completed','2030-01-05',100,12.5,'confirmed','paid'],
    ['future','2030-01-06',200,10,'confirmed','paid'],
    ['retained','2030-01-07',10.01,10,'cancelled','paid'],
    ['refunded','2030-01-08',100,10,'cancelled','refunded'],
    ['unpaid','2030-01-09',100,10,'pending','unpaid'],
  ]) insert.run(id,service.id,providerId,customerId,'تصوير',date,price,rate,status,payment,created,created);
  let balance = (await admin.request('/api/bootstrap')).body.serviceBalances.find((item) => item.provider_id === providerId);
  assert.deepEqual({ gross: balance.gross, commission: balance.commission, net: balance.net, transferred: balance.transferred, remaining: balance.remaining },
    { gross: 110.01, commission: 13.5, net: 96.51, transferred: 0, remaining: 9.01 });
  assert.equal(balance.held, 87.5);
  const request = { provider_id: providerId, amount: 50, reference: 'SIM-001' };
  assert.equal((await admin.request('/api/service-payouts', { method: 'POST', body: request })).status, 409);
  // The first service becomes payable 48 hours after it ended; the next one is then still on hold.
  fixture.db.prepare("UPDATE service_bookings SET date='2030-02-06' WHERE id='future'").run();
  clock = new Date('2030-01-07T15:00:00Z');
  assert.equal((await provider.request('/api/service-payouts', { method: 'POST', body: request })).status, 403);
  assert.equal((await customer.request('/api/service-payouts', { method: 'POST', body: request })).status, 403);
  assert.equal((await admin.request('/api/service-payouts', { method: 'POST', body: { ...request, amount: 96.52 } })).status, 409);
  assert.equal((await admin.request('/api/service-payouts', { method: 'POST', body: { ...request, amount: 0.001 } })).status, 400);
  assert.equal((await admin.request('/api/service-payouts', { method: 'POST', body: request })).status, 201);
  assert.equal((await admin.request('/api/service-payouts', { method: 'POST', body: { ...request, amount: 1, reference: 'sim-001' } })).body.code, 'duplicate_payout_reference');
  balance = (await provider.request('/api/bootstrap')).body.serviceBalances[0];
  assert.equal(balance.transferred, 50);
  assert.equal(balance.remaining, 46.51);
  assert.equal((await provider.request('/api/bootstrap')).body.servicePayouts[0].reference, 'SIM-001');
  assert.deepEqual((await other.request('/api/bootstrap')).body.servicePayouts, []);
  assert.deepEqual((await customer.request('/api/bootstrap')).body.servicePayouts, []);
  assert.equal((await admin.request('/api/service-payouts', { method: 'POST', body: { ...request, amount: 46.52, reference: 'SIM-002' } })).status, 409);
  const simultaneous = await Promise.all(['SIM-002', 'SIM-003'].map((reference) =>
    admin.request('/api/service-payouts', { method: 'POST', body: { ...request, amount: 46.51, reference } })));
  assert.deepEqual(simultaneous.map((response) => response.status).sort(), [201, 409]);
  balance = (await provider.request('/api/bootstrap')).body.serviceBalances[0];
  assert.equal(balance.transferred, 96.51);
  assert.equal(balance.remaining, 0);
});

test('venue packages retain explicitly included and excluded service types without guessing legacy packages', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const before = (await admin.request('/api/bootstrap')).body.venues[0];
  assert.equal(before.packages[0].included_services, undefined);
  const packages = [{ name: 'باقة خاصة', price: 200, includes: [], included_services: { photography: false, hospitality: true } }];
  const response = await admin.request(`/api/venues/${before.id}`, { method: 'PATCH', body: { packages } });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.venue.packages[0].included_services, { photography: false, hospitality: true });
  assert.equal((await admin.request(`/api/venues/${before.id}`, {
    method: 'PATCH', body: { packages: [{ ...packages[0], included_services: { photography: 'yes' } }] },
  })).status, 400);
});

test('legacy subscription commission migrates to venue rates before plan data is removed', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-commission-migration-'));
  const dbPath = path.join(directory, 'test.sqlite3');
  let db;
  t.after(async () => {
    if (db) db.close();
    await rm(directory, { recursive: true, force: true });
  });

  const initial = await createRiwaqApp({
    dbPath,
    uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: ADMIN_EMAIL,
    adminPassword: ADMIN_PASSWORD,
    log: () => {},
  });
  db = initial.db;
  const ownerId = db.prepare(`SELECT id FROM users WHERE email='demo.owner@riwaq.local'`).get().id;
  db.exec(`ALTER TABLE users ADD COLUMN commission_rate REAL NOT NULL DEFAULT 10;
    CREATE TABLE subscriptions (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL UNIQUE, plan TEXT NOT NULL,
      status TEXT NOT NULL, venue_limit INTEGER NOT NULL, ad_limit INTEGER NOT NULL,
      monthly_fee REAL NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE subscription_plans (plan TEXT PRIMARY KEY, commission_rate REAL NOT NULL);`);
  db.prepare('UPDATE users SET commission_rate=17.25 WHERE id=?').run(ownerId);
  db.prepare('INSERT INTO subscription_plans(plan,commission_rate) VALUES(?,?)').run('professional', 17.25);
  db.prepare(`INSERT INTO subscriptions(id,owner_id,plan,status,venue_limit,ad_limit,monthly_fee,expires_at,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run('legacy-sub', ownerId, 'professional', 'trial', 5, 5, 29, '2099-12-31', '', '');
  db.exec('ALTER TABLE venues DROP COLUMN commission_rate');
  db.close();
  db = null;

  const restarted = await createRiwaqApp({
    dbPath,
    uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: ADMIN_EMAIL,
    adminPassword: ADMIN_PASSWORD,
    log: () => {},
  });
  db = restarted.db;
  assert.equal(db.prepare(`SELECT commission_rate FROM venues WHERE owner_id=?`).get(ownerId).commission_rate, 17.25);
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('subscriptions','subscription_plans')`).get().count, 0);
});

test('existing venues receive temporary booking times during migration', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-venue-times-'));
  const options = {
    dbPath: path.join(directory, 'test.sqlite3'),
    uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: ADMIN_EMAIL,
    adminPassword: ADMIN_PASSWORD,
    log: () => {},
  };
  let db;
  t.after(async () => {
    if (db) db.close();
    await rm(directory, { recursive: true, force: true });
  });
  db = (await createRiwaqApp(options)).db;
  db.exec(`DROP INDEX venues_number_unique;
    ALTER TABLE venues DROP COLUMN venue_number;
    ALTER TABLE venues DROP COLUMN license_number;
    ALTER TABLE venues DROP COLUMN policies;
    ALTER TABLE venues DROP COLUMN change_policy;
    ALTER TABLE venues DROP COLUMN installment_details;
    ALTER TABLE venues DROP COLUMN booking_start;
    ALTER TABLE venues DROP COLUMN booking_end`);
  db.close();
  db = null;
  db = (await createRiwaqApp(options)).db;
  const venues = db.prepare('SELECT booking_start,booking_end,venue_number FROM venues ORDER BY venue_number').all();
  const venue = venues[0];
  assert.equal(venue.booking_start, '17:00');
  assert.equal(venue.booking_end, '23:00');
  assert.match(venue.venue_number, /^ONS-\d{6}$/);
  assert.equal(new Set(venues.map((item) => item.venue_number)).size, venues.length);
});

test('deposit migration preserves legacy booking amounts and defaults to no deposit', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-deposit-migration-'));
  const options = {
    dbPath: path.join(directory, 'test.sqlite3'),
    uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: ADMIN_EMAIL,
    adminPassword: ADMIN_PASSWORD,
    log: () => {},
  };
  let db;
  t.after(async () => {
    if (db) db.close();
    await rm(directory, { recursive: true, force: true });
  });
  db = (await createRiwaqApp(options)).db;
  const venue = db.prepare('SELECT id FROM venues LIMIT 1').get();
  const customer = db.prepare("SELECT id FROM users WHERE role='customer' LIMIT 1").get();
  db.prepare(`INSERT INTO bookings(id,customer_id,venue_id,date,start,end,guests,package,price,extra,tax,total,currency,commission_rate,status,payment_status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run('legacy-deposit', customer.id, venue.id, '2099-01-01', '17:00', '23:00', 1,
    'test', 100, 0, 5, 105, 'OMR', 10, 'confirmed', 'paid', '', '');
  for (const column of ['deposit', 'deposit_status', 'damage_claim', 'damage_reason', 'damage_awarded', 'refund_due',
    'refund_status', 'refund_reference', 'cancellation_policy', 'cancellation_days', 'rental_refund']) {
    db.exec(`ALTER TABLE bookings DROP COLUMN ${column}`);
  }
  db.exec('ALTER TABLE venues DROP COLUMN deposit; ALTER TABLE venues DROP COLUMN cancellation_policy; ALTER TABLE venues DROP COLUMN cancellation_days');
  db.close();
  db = null;
  db = (await createRiwaqApp(options)).db;
  const booking = db.prepare("SELECT total,deposit,deposit_status FROM bookings WHERE id='legacy-deposit'").get();
  assert.equal(booking.total, 105);
  assert.equal(booking.deposit, 0);
  assert.equal(booking.deposit_status, '');
  assert.equal(db.prepare('SELECT deposit FROM venues WHERE id=?').get(venue.id).deposit, 0);
});

test('provider OTP registration is pending until admin approval', async (t) => {
  const codes = new Map();
  const fixture = await createFixture({
    verificationCodeSender: ({ channel, identifier, code }) => codes.set(`${channel}:${identifier}`, code),
  });
  t.after(fixture.close);
  const client = fixture.client();
  const email = 'provider-registration@example.test';
  const phone = '+96891445566';
  await client.request('/api/auth/otp/request', {
    method: 'POST', body: { channel: 'email', identifier: email, purpose: 'register' },
  });
  await client.request('/api/auth/otp/request', {
    method: 'POST', body: { channel: 'phone', identifier: phone, purpose: 'verify' },
  });
  const registration = await client.request('/api/auth/otp/register', {
    method: 'POST',
    body: {
      channel: 'email', identifier: email, code: codes.get(`email:${email}`),
      phone, phone_code: codes.get(`phone:${phone}`),
      name: 'مقدم خدمات اختبار', role: 'provider', password: 'TsP69T5D6P4N#7q',
      application: {
        provider_full_name: 'سعيد راشد سالم',
        provider_phone: phone,
        provider_service_type: 'photography',
        provider_bank_name: 'بنك مسقط',
        provider_bank_account_number: '123456789',
        provider_bank_alias: 'استوديو سعيد',
        provider_bank_iban: 'OM12TEST000000000000000001',
        provider_account_holder_english: 'SAID RASHID SALEM',
        has_commercial_record: 'yes',
        commercial_record_number: 'CR-12345',
      },
    },
  });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.pending_approval, true);
  const application = fixture.db.prepare('SELECT * FROM provider_applications').get();
  assert.equal(application.status, 'pending');
  assert.equal(application.service_type, 'photography');
  assert.equal(application.commercial_record_number, 'CR-12345');
  assert.equal(fixture.db.prepare('SELECT active FROM users WHERE id=?').get(application.user_id).active, 0);
});

test('pending owners and providers require an administrator decision and approved roles stay isolated', async (t) => {
  const codes = new Map();
  const fixture = await createFixture({
    verificationCodeSender: ({ channel, identifier, code }) => codes.set(`${channel}:${identifier}`, code),
  });
  t.after(fixture.close);

  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });

  const provider = fixture.client();
  const providerEmail = 'pending-provider@example.test';
  const providerPhone = '+96891770011';
  await provider.request('/api/auth/otp/request', { method: 'POST', body: { channel: 'email', identifier: providerEmail, purpose: 'register' } });
  await provider.request('/api/auth/otp/request', { method: 'POST', body: { channel: 'phone', identifier: providerPhone, purpose: 'verify' } });
  const providerSignup = await provider.request('/api/auth/otp/register', {
    method: 'POST',
    body: {
      channel: 'email', identifier: providerEmail, code: codes.get(`email:${providerEmail}`),
      phone: providerPhone, phone_code: codes.get(`phone:${providerPhone}`),
      name: 'مقدم بانتظار الموافقة', role: 'provider', password: 'Ts8qP0Ios6yN#7q',
      application: {
        provider_full_name: 'خالد سالم راشد',
        provider_phone: providerPhone,
        provider_service_type: 'hospitality',
        provider_bank_name: 'بنك مسقط',
        provider_bank_account_number: '777000111',
        provider_bank_alias: 'خالد الضيافة',
        provider_bank_iban: '',
        provider_account_holder_english: 'KHALID SALEM RASHID',
        has_commercial_record: 'no',
        commercial_record_number: '',
      },
    },
  });
  assert.equal(providerSignup.status, 201);
  assert.equal(providerSignup.body.pending_approval, true);
  const providerApplication = fixture.db.prepare('SELECT * FROM provider_applications WHERE status=?').get('pending');
  assert.equal(fixture.db.prepare('SELECT active FROM users WHERE id=?').get(providerApplication.user_id).active, 0);
  assert.equal((await provider.request('/api/provider/categories', { method: 'PUT', body: { categories: ['hospitality'] } })).status, 401);

  const approveProvider = await admin.request(`/api/admin/provider-applications/${providerApplication.id}/approve`, { method: 'POST', body: {} });
  assert.equal(approveProvider.status, 200);
  assert.equal(fixture.db.prepare('SELECT active FROM users WHERE id=?').get(providerApplication.user_id).active, 1);
  assert.equal(fixture.db.prepare('SELECT category FROM provider_categories WHERE user_id=?').get(providerApplication.user_id).category, 'hospitality');
  assert.equal(fixture.db.prepare('SELECT rate FROM provider_commissions WHERE provider_id=?').get(providerApplication.user_id).rate, 10);
  assert.equal((await admin.request(`/api/admin/provider-applications/${providerApplication.id}/approve`, { method: 'POST', body: {} })).status, 409);

  const owner = fixture.client();
  const ownerEmail = 'pending-owner@example.test';
  const ownerPhone = '+96891880022';
  await owner.request('/api/auth/otp/request', { method: 'POST', body: { channel: 'email', identifier: ownerEmail, purpose: 'register' } });
  await owner.request('/api/auth/otp/request', { method: 'POST', body: { channel: 'phone', identifier: ownerPhone, purpose: 'verify' } });
  const ownerSignup = await owner.request('/api/auth/otp/register', {
    method: 'POST',
    body: {
      channel: 'email', identifier: ownerEmail, code: codes.get(`email:${ownerEmail}`),
      phone: ownerPhone, phone_code: codes.get(`phone:${ownerPhone}`),
      name: 'مالك بانتظار الموافقة', role: 'owner', password: 'TsNopv7UHoA9#7q',
      application: {
        owner_type: 'individual',
        owner_full_name: 'سمير حسن علي',
        owner_phone: ownerPhone,
        bank_name: 'بنك ظفار',
        bank_account_number: '555000222',
        bank_alias: 'قاعة سمير',
        bank_iban: '',
        account_holder_english: 'SAMIR HASSAN ALI',
        policy_answers: { 'vp-children': { allowed: true }, 'vp-pets': { allowed: false }, 'vp-cancellation': { allowed: true, days: 7 }, 'vp-change': { allowed: false } }, venue_name_ar: 'قاعة سمير',
        venue_name_en: 'Samir Venue',
        venue_description_ar: '',
        venue_description_en: '',
        property_email: 'venue-owner-property@example.test',
        license_number: 'LIC-OWN-001',
        contact_phone_1: '+96891880022',
        contact_phone_2: '',
        property_type: 'قاعة مناسبات',
        country: 'سلطنة عُمان',
        governorate: 'محافظة مسقط',
        city: 'السيب',
        village: 'الموالح',
        latitude: 23.681234,
        longitude: 58.182345,
        venue_area: 900,
        rooms: 4,
        bathrooms: 6,
        amenities: 'مواقف، ضيافة',
        images: [{ name: 'قاعة سمير.png', data_url: 'data:image/png;base64,iVBORw0KGgo=' }],
      },
    },
  });
  assert.equal(ownerSignup.status, 201, JSON.stringify(ownerSignup.body));
  assert.equal(ownerSignup.body.pending_approval, true);
  const ownerApplication = fixture.db.prepare('SELECT * FROM owner_applications WHERE status=?').get('pending');
  assert.equal(ownerApplication.latitude, 23.681234);
  assert.equal(ownerApplication.longitude, 58.182345);
  assert.match(ownerApplication.map_url, /23\.681234/);
  assert.match(ownerApplication.map_url, /58\.182345/);
  assert.equal(fixture.db.prepare('SELECT active FROM users WHERE id=?').get(ownerApplication.user_id).active, 0);
  const pendingOwnerData = await admin.request('/api/bootstrap');
  const pendingOwner = pendingOwnerData.body.ownerApplications.find((item) => item.id === ownerApplication.id);
  assert.equal(pendingOwner.media.length, 1);
  assert.equal(pendingOwner.media[0].name, 'قاعة سمير.png');
  const approveOwner = await admin.request(`/api/admin/owner-applications/${ownerApplication.id}/approve`, { method: 'POST', body: {} });
  assert.equal(approveOwner.status, 200);
  assert.equal(fixture.db.prepare('SELECT active FROM users WHERE id=?').get(ownerApplication.user_id).active, 1);
  let draft = fixture.db.prepare('SELECT * FROM venues WHERE owner_id=?').get(ownerApplication.user_id);
  assert.ok(draft);
  assert.equal(draft.name, ownerApplication.venue_name_ar);
  assert.equal(draft.status, 'review');
  assert.equal(draft.setup_complete, 0);
  assert.equal(draft.image_path, pendingOwner.media[0].path);
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS n FROM venues WHERE owner_id=?').get(ownerApplication.user_id).n, 1);
  const publishIncomplete = await admin.request(`/api/venues/${draft.id}`, {
    method: 'PATCH',
    body: { status: 'active' },
  });
  assert.equal(publishIncomplete.status, 409);
  assert.equal(publishIncomplete.body.code, 'venue_setup_incomplete');

  const ownerLogin = await owner.request('/api/auth/login', {
    method: 'POST',
    body: { email: ownerEmail, password: 'TsNopv7UHoA9#7q' },
  });
  assert.equal(ownerLogin.status, 200);
  const ownerBootstrap = await owner.request('/api/bootstrap');
  assert.equal(ownerBootstrap.status, 200);
  let ownerVenue = ownerBootstrap.body.venues.find((venue) => venue.id === draft.id);
  assert.equal(ownerVenue.setup_complete, false);
  assert.equal(ownerVenue.media.length, 1);
  assert.equal(ownerVenue.media[0].path, pendingOwner.media[0].path);

  fixture.db.prepare('DELETE FROM venues WHERE id=?').run(draft.id);
  const recoveredBootstrap = await owner.request('/api/bootstrap');
  assert.equal(recoveredBootstrap.status, 200);
  ownerVenue = recoveredBootstrap.body.venues[0];
  assert.ok(ownerVenue);
  assert.equal(ownerVenue.setup_complete, false);
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS n FROM venues WHERE owner_id=?').get(ownerApplication.user_id).n, 1);

  const incompleteUpdate = await owner.request(`/api/venues/${ownerVenue.id}`, {
    method: 'PATCH',
    body: { name: ownerApplication.venue_name_ar },
  });
  assert.equal(incompleteUpdate.status, 400);
  assert.equal(incompleteUpdate.body.code, 'venue_setup_incomplete');
  const completedUpdate = await owner.request(`/api/venues/${ownerVenue.id}`, {
    method: 'PATCH',
    body: {
      capacity: 180,
      price: 250,
      packages: [{ name: 'الباقة الأساسية', price: 250, includes: ['استخدام القاعة'] }],
      bank_iban: 'OM123456789012345678',
    },
  });
  assert.equal(completedUpdate.status, 200, JSON.stringify(completedUpdate.body));
  assert.equal(completedUpdate.body.venue.setup_complete, true);
  assert.equal(completedUpdate.body.venue.status, 'review');
});

test('customers can apply for owner access and switch roles only after administrator approval', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });

  const customer = fixture.client();
  const signup = await customer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'عميل صاحب قاعة', email: 'dual-role-customer@example.test', password: 'TsEOUUmHnzLC#7q', role: 'customer' },
  });
  assert.equal(signup.status, 201);
  const application = {
    owner_type: 'individual', owner_full_name: 'سمير حسن علي', owner_phone: '+96891880022',
    bank_name: 'بنك ظفار', bank_account_number: '555000222', bank_alias: 'قاعة سمير', bank_iban: '',
    account_holder_english: 'SAMIR HASSAN ALI', policy_answers: { 'vp-children': { allowed: true }, 'vp-pets': { allowed: false }, 'vp-cancellation': { allowed: true, days: 7 }, 'vp-change': { allowed: false } }, venue_name_ar: 'قاعة سمير', venue_name_en: 'Samir Venue',
    venue_description_ar: '', venue_description_en: '', property_email: 'venue-owner-property@example.test',
    license_number: 'LIC-OWN-001', contact_phone_1: '+96891880022', contact_phone_2: '',
    property_type: 'قاعة مناسبات', country: 'سلطنة عُمان', governorate: 'محافظة مسقط',
    city: 'السيب', village: 'الموالح', latitude: 23.681234, longitude: 58.182345,
    venue_area: 900, rooms: 4, bathrooms: 6, amenities: 'مواقف، ضيافة',
  };
  assert.equal((await customer.request('/api/auth/role', { method: 'POST', body: { role: 'owner' } })).status, 403);
  const imageDataUrl = 'data:image/png;base64,iVBORw0KGgo=';
  const submitted = await customer.request('/api/customer/owner-application', {
    method: 'POST', body: { application: { ...application, images: [{ name: 'قاعة.png', data_url: imageDataUrl }] } },
  });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  const pending = fixture.db.prepare('SELECT * FROM owner_applications WHERE user_id=?').get(signup.body.user.id);
  assert.equal(pending.property_email, application.property_email);
  assert.equal((await customer.request('/api/customer/owner-application', { method: 'POST', body: { application } })).status, 409);
  const applicationState = await customer.request('/api/customer/owner-application');
  assert.equal(applicationState.body.imageCount, 1);
  const additionalImage = await customer.request('/api/customer/owner-application/images', {
    method: 'POST', body: { images: [{ name: 'قاعة-داخلية.png', data_url: imageDataUrl }] },
  });
  assert.equal(additionalImage.status, 201, JSON.stringify(additionalImage.body));
  assert.equal((await customer.request('/api/customer/owner-application')).body.imageCount, 2);
  const adminBootstrap = await admin.request('/api/bootstrap');
  const adminApplication = adminBootstrap.body.ownerApplications.find((item) => item.id === pending.id);
  assert.equal(adminApplication.media.length, 2);
  const imageResponse = await fetch(`${fixture.baseUrl}${adminApplication.media[0].path}`);
  assert.equal(imageResponse.status, 200);
  assert.equal(imageResponse.headers.get('content-type'), 'image/png');

  assert.equal((await admin.request(`/api/admin/owner-applications/${pending.id}/reject`, {
    method: 'POST', body: { reason: 'يرجى استكمال الوثائق' },
  })).status, 200);
  assert.equal(fixture.db.prepare('SELECT active FROM users WHERE id=?').get(signup.body.user.id).active, 1);
  assert.equal((await customer.request('/api/customer/owner-application', { method: 'POST', body: { application } })).status, 201);
  assert.equal((await admin.request(`/api/admin/owner-applications/${pending.id}/approve`, { method: 'POST', body: {} })).status, 200);
  assert.ok(fixture.db.prepare("SELECT 1 FROM user_roles WHERE user_id=? AND role='owner'").get(signup.body.user.id));
  const approvedDraft = fixture.db.prepare('SELECT * FROM venues WHERE owner_id=?').get(signup.body.user.id);
  assert.ok(approvedDraft);
  assert.equal(approvedDraft.status, 'review');
  assert.equal(approvedDraft.setup_complete, 0);
  // The owner's cancellation answer becomes the refund policy; the other answers are kept for customers.
  assert.equal(approvedDraft.cancellation_policy, 'deadline');
  assert.equal(approvedDraft.cancellation_days, 7);
  assert.deepEqual(JSON.parse(approvedDraft.policy_answers), {
    'vp-children': { allowed: true, days: null }, 'vp-pets': { allowed: false, days: null }, 'vp-change': { allowed: false, days: null },
  });
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS n FROM venue_media WHERE venue_id=?').get(approvedDraft.id).n, 2);
  assert.equal((await customer.request('/api/bootstrap')).status, 200);

  const switchedOwner = await customer.request('/api/auth/role', { method: 'POST', body: { role: 'owner' } });
  assert.equal(switchedOwner.status, 200);
  assert.equal(switchedOwner.body.user.role, 'owner');
  assert.equal((await customer.request('/api/bootstrap')).status, 200);
  const ownerDraft = fixture.db.prepare('SELECT id FROM venues WHERE owner_id=?').get(signup.body.user.id);
  const coverImage = await customer.request(`/api/venues/${ownerDraft.id}/image`, {
    method: 'POST',
    body: { data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScJvL1EAAAAASUVORK5CYII=' },
  });
  assert.equal(coverImage.status, 201);
  const completedImage = await customer.request(`/api/venues/${ownerDraft.id}/media`, {
    method: 'POST',
    body: {
      name: 'صورة-بعد-اكتمال-البيانات.png',
      kind: 'image',
      data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScJvL1EAAAAASUVORK5CYII=',
    },
  });
  assert.equal(completedImage.status, 201);
  const license = await customer.request(`/api/venues/${ownerDraft.id}/media`, {
    method: 'POST',
    body: { name: 'license.pdf', kind: 'attachment', data_url: `data:application/pdf;base64,${Buffer.from('%PDF-1.4\nlicense').toString('base64')}` },
  });
  assert.equal(license.status, 201);
  const refreshedAdmin = await admin.request('/api/bootstrap');
  const approvedApplication = refreshedAdmin.body.ownerApplications.find((item) => item.id === pending.id);
  assert.equal(approvedApplication.media.filter((item) => item.mime_type?.startsWith('image/')).length, 4);
  const completedVenue = refreshedAdmin.body.venues.find((venue) => venue.owner_id === signup.body.user.id);
  assert.equal(completedVenue.latitude, application.latitude);
  assert.equal(completedVenue.longitude, application.longitude);
  assert.ok(completedVenue.media.some((item) => item.path === license.body.media.path && item.kind === 'attachment'));
  const licenseResponse = await fetch(`${fixture.baseUrl}${license.body.media.path}`);
  assert.equal(licenseResponse.status, 404);
  const otherOwner = fixture.client();
  assert.equal((await otherOwner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } })).status, 200);
  const galleryRoute = `/api/venues/${ownerDraft.id}/media/${completedImage.body.media.id}`;
  assert.equal((await otherOwner.request(galleryRoute, { method: 'DELETE' })).status, 403);
  assert.equal((await customer.request(`/api/venues/${ownerDraft.id}/image`, {
    method: 'DELETE', body: { image_path: '/media/old.png' },
  })).status, 409);
  assert.equal((await customer.request(galleryRoute, { method: 'DELETE' })).status, 200);
  assert.equal((await customer.request(galleryRoute, { method: 'DELETE' })).status, 404);
  assert.equal((await admin.request(`/api/venues/${ownerDraft.id}/image`, {
    method: 'DELETE', body: { image_path: coverImage.body.image },
  })).status, 200);
  const afterDelete = await admin.request('/api/bootstrap');
  const afterVenue = afterDelete.body.venues.find((venue) => venue.id === ownerDraft.id);
  const afterApplication = afterDelete.body.ownerApplications.find((item) => item.id === pending.id);
  assert.equal(afterVenue.image, '');
  assert.ok(!afterVenue.media.some((item) => item.path === completedImage.body.media.path));
  assert.ok(!afterApplication.media.some((item) => [coverImage.body.image, completedImage.body.media.path].includes(item.path)));
  assert.equal((await customer.request('/api/bootstrap')).body.venues.find((venue) => venue.id === ownerDraft.id).image, '');

  const switchedCustomer = await customer.request('/api/auth/role', { method: 'POST', body: { role: 'customer' } });
  assert.equal(switchedCustomer.status, 200);
  assert.equal(switchedCustomer.body.user.role, 'customer');

  const ownerLogin = fixture.client();
  const login = await ownerLogin.request('/api/auth/login', {
    method: 'POST',
    body: { email: 'dual-role-customer@example.test', password: 'TsEOUUmHnzLC#7q', role: 'owner' },
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'owner');
});

test('approved customer owners stay disabled after restart, stay assignable and unpublish venues on deletion', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-restart-'));
  const dbPath = path.join(directory, 'test.sqlite3');
  const fixture = await createFixture({ dbPath });
  t.after(async () => {
    await fixture.close();
    await rm(directory, { recursive: true, force: true });
  });
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const customer = fixture.client();
  const credentials = { email: 'approved-owner@example.test', password: 'TsEOUUmHnzLC#7q' };
  const signup = await customer.request('/api/auth/register', {
    method: 'POST', body: { ...credentials, name: 'عميل مالك', role: 'customer' },
  });
  assert.equal(signup.status, 201);
  const userId = signup.body.user.id;
  const submitted = await customer.request('/api/customer/owner-application', {
    method: 'POST',
    body: { application: {
      owner_type: 'individual', owner_full_name: 'سالم حسن علي', owner_phone: '+96891880033',
      bank_name: 'بنك ظفار', bank_account_number: '555000333', bank_alias: 'قاعة سالم', bank_iban: '',
      account_holder_english: 'SALIM HASSAN ALI', policy_answers: { 'vp-children': { allowed: true }, 'vp-pets': { allowed: false }, 'vp-cancellation': { allowed: true, days: 7 }, 'vp-change': { allowed: false } }, venue_name_ar: 'قاعة سالم', venue_name_en: 'Salim Venue',
      property_email: 'salim-venue@example.test', license_number: 'LIC-OWN-002', contact_phone_1: '+96891880033',
      property_type: 'قاعة مناسبات', country: 'سلطنة عُمان', governorate: 'محافظة مسقط', city: 'السيب',
      village: 'الموالح', latitude: 23.68, longitude: 58.18, venue_area: 900, rooms: 4, bathrooms: 6, amenities: 'مواقف',
    } },
  });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  assert.equal((await admin.request(`/api/admin/owner-applications/${submitted.body.application.id}/approve`, { method: 'POST', body: {} })).status, 200);
  const venueId = fixture.db.prepare('SELECT id FROM venues WHERE owner_id=?').get(userId).id;

  const listed = (await admin.request('/api/bootstrap')).body.users.find((item) => item.id === userId);
  assert.deepEqual(listed.roles, ['customer', 'owner']);
  const setOwner = (ownerId) => admin.request(`/api/venues/${venueId}`, { method: 'PATCH', body: { owner_id: ownerId } });
  const ownerOf = () => fixture.db.prepare('SELECT owner_id FROM venues WHERE id=?').get(venueId).owner_id;
  // Finish setup so the venue passes the package validation applied to every update.
  fixture.db.prepare("UPDATE venues SET setup_complete=1,capacity=200,price=250,packages=? WHERE id=?")
    .run(JSON.stringify([{ name: 'أساسية', price: 250, includes: ['القاعة'] }]), venueId);
  const unassigned = await setOwner('');
  assert.equal(unassigned.status, 200, JSON.stringify(unassigned.body));
  assert.equal(ownerOf(), null);
  const reassigned = await setOwner(userId);
  assert.equal(reassigned.status, 200, JSON.stringify(reassigned.body));
  assert.equal(ownerOf(), userId);
  const plain = await fixture.client().request('/api/auth/register', {
    method: 'POST', body: { name: 'عميل عادي', email: 'plain@example.test', password: credentials.password, role: 'customer' },
  });
  assert.equal((await setOwner(plain.body.user.id)).status, 400);

  const setActive = (active) => admin.request(`/api/admin/users/${userId}`, { method: 'PATCH', body: { active } });
  assert.equal((await setActive(false)).status, 200);
  const restarted = await createRiwaqApp({
    dbPath, uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: ADMIN_EMAIL, adminPassword: ADMIN_PASSWORD, log: () => {},
  });
  restarted.db.close();
  assert.equal(fixture.db.prepare('SELECT active FROM users WHERE id=?').get(userId).active, 0);

  assert.equal((await setActive(true)).status, 200);
  fixture.db.prepare("UPDATE venues SET status='active' WHERE id=?").run(venueId);
  const returning = fixture.client();
  assert.equal((await returning.request('/api/auth/login', { method: 'POST', body: { ...credentials, role: 'customer' } })).status, 200);
  assert.equal((await returning.request('/api/account/delete', { method: 'POST', body: { confirm: true } })).status, 200);
  assert.equal(fixture.db.prepare('SELECT status FROM venues WHERE id=?').get(venueId).status, 'inactive');
});

test('email OTP registration rejects existing emails and keeps an unproven phone unverified', async (t) => {
  const codes = new Map();
  const fixture = await createFixture({
    verificationCodeSender: ({ channel, identifier, code }) => {
      codes.set(`${channel}:${identifier}`, code);
    },
  });
  t.after(fixture.close);
  const client = fixture.client();
  const email = 'email-phone@example.test';
  const phone = '+96891230011';

  const emailRequest = await client.request('/api/auth/otp/request', {
    method: 'POST', body: { channel: 'email', identifier: email, purpose: 'register' },
  });
  assert.equal(emailRequest.status, 200);
  // Nothing derived from the code may reach the requester: six digits are trivially guessed offline.
  assert.deepEqual(Object.keys(emailRequest.body).sort(), ['channel', 'expires_in', 'sent']);
  // No WhatsApp number is connected, so no code can go to a phone.
  assert.equal((await client.request('/api/auth/otp/request', {
    method: 'POST', body: { channel: 'phone', identifier: phone, purpose: 'verify' },
  })).body.code, 'whatsapp_codes_unavailable');

  const registration = await client.request('/api/auth/otp/register', {
    method: 'POST',
    body: {
      channel: 'email',
      identifier: email,
      code: codes.get(`email:${email}`),
      phone,
      name: 'نورة التسجيل',
      role: 'customer',
      password: 'Tsgr8MaqX4Yv#7q',
    },
  });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.user.email, email);
  assert.equal(registration.body.user.phone, phone);
  assert.equal(registration.body.user.email_verified, true);
  assert.equal(registration.body.user.phone_verified, false, 'typed but not proven with a code');

  const duplicateRequest = await client.request('/api/auth/otp/request', {
    method: 'POST',
    body: { channel: 'email', identifier: email, purpose: 'register' },
  });
  assert.equal(duplicateRequest.status, 409);
  assert.equal(duplicateRequest.body.code, 'email_exists');
});

test('email OTP registration preserves name and role, and email login works afterward', async (t) => {
  let latestCode = '';
  const fixture = await createFixture({
    verificationCodeSender: ({ code }) => { latestCode = code; },
  });
  t.after(fixture.close);
  const customer = fixture.client();
  const email = 'otp-owner@example.test';

  assert.equal((await customer.request('/api/auth/otp/request', {
    method: 'POST',
    body: { channel: 'email', identifier: email, purpose: 'register' },
  })).status, 200);
  const registration = await customer.request('/api/auth/otp/register', {
    method: 'POST',
    body: { channel: 'email', identifier: email, code: latestCode, name: 'نور العُمانية', role: 'owner' },
  });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.user.name, 'نور العُمانية');
  assert.equal(registration.body.user.role, 'owner');
  assert.equal(registration.body.user.email, email);
  assert.equal(registration.body.user.email_verified, true);

  const login = fixture.client();
  assert.equal((await login.request('/api/auth/otp/request', {
    method: 'POST',
    body: { channel: 'email', identifier: email, purpose: 'login' },
  })).status, 200);
  const verified = await login.request('/api/auth/otp/verify', {
    method: 'POST',
    body: { channel: 'email', identifier: email, code: latestCode },
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.user.id, registration.body.user.id);
  assert.equal(verified.body.user.role, 'owner');
});

test('startup updates saved demo owner, administrator, and venue labels', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-label-test-'));
  const dbPath = path.join(directory, 'test.sqlite3');
  const options = {
    dbPath,
    uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: ADMIN_EMAIL,
    adminPassword: ADMIN_PASSWORD,
    log: () => {},
  };
  let db;
  t.after(async () => {
    if (db) db.close();
    await rm(directory, { recursive: true, force: true });
  });

  const firstStart = await createRiwaqApp(options);
  db = firstStart.db;
  db.prepare('UPDATE users SET name=? WHERE email=?')
    .run('صاحبة القاعة التجريبية', 'demo.owner@riwaq.local');
  db.prepare('UPDATE users SET name=? WHERE email=?')
    .run('المستخدمة التجريبية', 'demo.customer@riwaq.local');
  db.prepare('UPDATE users SET name=? WHERE email=?')
    .run('مديرة النظام', ADMIN_EMAIL);
  db.prepare('UPDATE venues SET name=?,bank_account_name=? WHERE owner_id=?')
    .run('قاعة رِواق التجريبية', 'شركة رِواق التجريبية', db.prepare('SELECT id FROM users WHERE email=?').get('demo.owner@riwaq.local').id);
  db.close();
  db = null;

  const restarted = await createRiwaqApp(options);
  db = restarted.db;
  const demoOwner = db.prepare('SELECT id,name FROM users WHERE email=?').get('demo.owner@riwaq.local');
  const demoCustomer = db.prepare('SELECT name FROM users WHERE email=?').get('demo.customer@riwaq.local');
  const admin = db.prepare('SELECT name FROM users WHERE email=?').get(ADMIN_EMAIL);
  const demoVenue = db.prepare(`SELECT name,bank_account_name FROM venues WHERE owner_id=(
    SELECT id FROM users WHERE email='demo.owner@riwaq.local')`).get();
  assert.equal(demoOwner.name, 'صاحب القاعه التجريبي');
  assert.equal(demoCustomer.name, 'العميل التجريبي');
  assert.equal(admin.name, 'مدير النظام');
  assert.equal(demoVenue.name, 'قاعة أنس التجريبية');
  assert.equal(demoVenue.bank_account_name, 'شركة أنس التجريبية');

  db.prepare('UPDATE venues SET name=?,bank_account_name=?,bank_iban=? WHERE owner_id=?')
    .run('قاعة ألق التجريبية', 'حساب خاص', 'OM12CUSTOM0000000000000001', demoOwner.id);
  db.close();
  db = null;
  db = (await createRiwaqApp(options)).db;
  const updatedVenue = db.prepare(`SELECT name,bank_account_name,bank_iban FROM venues WHERE owner_id=(
    SELECT id FROM users WHERE email='demo.owner@riwaq.local')`).get();
  assert.equal(updatedVenue.name, 'قاعة أنس التجريبية');
  assert.equal(updatedVenue.bank_account_name, 'حساب خاص');
  assert.equal(updatedVenue.bank_iban, 'OM12CUSTOM0000000000000001');
});

test('startup permanently deletes existing booking conversations', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-booking-chat-migration-'));
  const dbPath = path.join(directory, 'test.sqlite3');
  const options = {
    dbPath,
    uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: ADMIN_EMAIL,
    adminPassword: ADMIN_PASSWORD,
    log: () => {},
  };
  let db;
  t.after(async () => {
    if (db) db.close();
    await rm(directory, { recursive: true, force: true });
  });

  const initial = await createRiwaqApp(options);
  db = initial.db;
  const customerId = db.prepare(`SELECT id FROM users WHERE email='demo.customer@riwaq.local'`).get().id;
  db.prepare('INSERT INTO notifications(id,user_id,title,detail,created_at) VALUES(?,?,?,?,?)')
    .run('legacy-chat-notification', customerId, 'رسالة جديدة عن حجزك', 'مقتطف من رسالة قديمة', new Date().toISOString());
  db.exec(`CREATE TABLE booking_messages (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.prepare('INSERT INTO booking_messages(id,booking_id,sender_id,message,created_at) VALUES(?,?,?,?,?)')
    .run('legacy-message', 'legacy-booking', 'legacy-user', 'رسالة قديمة', new Date().toISOString());
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM booking_messages').get().count, 1);
  db.close();
  db = null;

  const restarted = await createRiwaqApp(options);
  db = restarted.db;
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='booking_messages'`).get().count, 0);
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM notifications WHERE title='رسالة جديدة عن حجزك'`).get().count, 0);
});

test('email OTP registration allows a new account to finish after a login request', async (t) => {
  let latestCode = '';
  const fixture = await createFixture({
    verificationCodeSender: ({ code }) => { latestCode = code; },
  });
  t.after(fixture.close);
  const client = fixture.client();
  const email = 'otp-new@example.test';

  await client.request('/api/auth/otp/request', {
    method: 'POST',
    body: { channel: 'email', identifier: email, purpose: 'login' },
  });
  const verification = await client.request('/api/auth/otp/verify', {
    method: 'POST',
    body: { channel: 'email', identifier: email, code: latestCode },
  });
  assert.equal(verification.status, 200);
  assert.equal(verification.body.new_account, true);

  const registration = await client.request('/api/auth/otp/register', {
    method: 'POST',
    body: { channel: 'email', identifier: email, code: latestCode, name: 'ليان', role: 'customer' },
  });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.user.name, 'ليان');
  assert.equal(registration.body.user.role, 'customer');
});

test('OTP rejects incorrect, exhausted, and expired codes', async (t) => {
  let latestCode = '';
  let currentTime = new Date();
  const fixture = await createFixture({
    clock: () => new Date(currentTime),
    verificationCodeSender: ({ code }) => { latestCode = code; },
  });
  t.after(fixture.close);
  const email = 'otp-test@example.test';
  const client = fixture.client();

  await client.request('/api/auth/otp/request', {
    method: 'POST',
    body: { channel: 'email', identifier: email, purpose: 'register' },
  });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const invalid = await client.request('/api/auth/otp/register', {
      method: 'POST',
      body: { channel: 'email', identifier: email, code: '000000', name: 'مها', role: 'customer' },
    });
    assert.equal(invalid.status, 400);
  }
  const exhausted = await client.request('/api/auth/otp/register', {
    method: 'POST',
    body: { channel: 'email', identifier: email, code: latestCode, name: 'مها', role: 'customer' },
  });
  assert.equal(exhausted.status, 429);

  await client.request('/api/auth/otp/request', {
    method: 'POST',
    body: { channel: 'email', identifier: email, purpose: 'register' },
  });
  currentTime = new Date(currentTime.getTime() + 601_000);
  const expired = await client.request('/api/auth/otp/register', {
    method: 'POST',
    body: { channel: 'email', identifier: email, code: latestCode, name: 'مها', role: 'customer' },
  });
  assert.equal(expired.status, 400);
});

test('phone OTP is refused without a WhatsApp number, without storing a code', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const client = fixture.client();
  for (const purpose of ['login', 'register', 'verify']) {
    const result = await client.request('/api/auth/otp/request', {
      method: 'POST', body: { channel: 'phone', identifier: '+96894567890', purpose },
    });
    assert.equal(result.status, 409);
    assert.equal(result.body.code, 'whatsapp_codes_unavailable');
  }
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS count FROM verification_codes').get().count, 0);
});

test('password minimum setting accepts 8 characters and rejects invalid ranges', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  assert.equal((await admin.request('/api/admin/settings', {
    method: 'PUT', body: { password_min_length: 8 },
  })).status, 200);
  const customer = fixture.client();
  const register = (password, email = 'password-setting@example.test', name = 'عميل الإعداد') => customer.request('/api/auth/register', {
    method: 'POST', body: { name, email, password, role: 'customer' },
  });
  // Eight characters are enough when they mix upper and lower case, a digit and a symbol, with nothing easy to guess.
  for (const [password, problem] of [['12345678', /ينقصها: حرف إنجليزي كبير/], ['wq7#mzp2', /حرف إنجليزي كبير/], ['WQ7#MZP2', /حرف إنجليزي صغير/],
    ['Wqx#mZpq', /ينقصها: رقم/], ['Wq7xmZp2', /رمز/], ['Abcd#7Zq', /تسلسل/], ['Qwer#7Zx', /تسلسل/], ['Zx#9876q', /تسلسل/],
    ['Kq#7aaaa', /مكرر/], ['P@ssw0rd9', /كلمة مشهورة/], ['Setting#7Zq', /اسمك أو بريدك/], ['Wq7#mZ']]) {
    const refused = await register(password);
    assert.equal(refused.body.code, problem ? 'weak_password' : 'invalid_password', password);
    if (problem) assert.match(refused.body.error, problem, password);
  }
  assert.match((await register('Salim#7Zq9', 'salim-test@example.test', 'Salim Hamad')).body.error, /اسمك/);
  const shortAllowed = await register('Wq7#mZp2');
  assert.equal(shortAllowed.status, 201, JSON.stringify(shortAllowed.body));
  // An administrator account needs twelve characters whatever the platform minimum is.
  const addAdmin = (password, email) => admin.request('/api/admin/users', { method: 'POST', body: { name: 'مدير ثان', email, password, role: 'admin' } });
  assert.equal((await addAdmin('Wq7#mZp2', 'second-admin@example.test')).body.code, 'invalid_password');
  assert.equal((await addAdmin('Ad#9kLm2Vx7q', 'second-admin@example.test')).status, 201);
  assert.equal((await admin.request('/api/admin/settings', {
    method: 'PUT', body: { password_min_length: 7 },
  })).status, 400);
});

test('legacy dormant settings require explicit confirmation before they affect behavior', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  fixture.db.prepare("INSERT INTO platform_settings(key,value,updated_at) VALUES('platform',?,?)").run(
    JSON.stringify({ maintenance_mode: true, allow_registration: false, session_days: 2, password_min_length: 8 }), new Date().toISOString(),
  );
  const admin = fixture.client();
  assert.equal((await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })).status, 200);
  const settings = (await admin.request('/api/bootstrap')).body.platformSettings;
  assert.equal(settings.maintenance_mode, false);
  assert.equal(settings.allow_registration, true);
  assert.equal(settings.session_days, 7);
  assert.equal(settings.password_min_length, 8);
  assert.equal((await admin.request('/api/admin/settings', { method: 'PUT', body: { login_attempt_limit: 3 } })).status, 200);
  assert.equal((await fixture.client().request('/api/public-config')).status, 200);
  assert.equal((await admin.request('/api/bootstrap')).body.platformSettings.maintenance_mode, false);
});

test('security settings enforce registration, verification, session duration and maintenance', async (t) => {
  let code;
  const fixture = await createFixture({ verificationCodeSender: async (message) => { code = message.code; return { sent: true }; } });
  t.after(fixture.close);
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const legacy = fixture.client();
  const legacyRegistration = { name: 'حساب قديم', email: 'legacy-unverified@example.test', password: 'TseR2XJM9EgT#7q', role: 'customer' };
  assert.equal((await legacy.request('/api/auth/register', { method: 'POST', body: legacyRegistration })).body.user.email_verified, false);
  const verifyRequest = await legacy.request('/api/auth/otp/request', { method: 'POST', body: { channel: 'email', identifier: legacyRegistration.email, purpose: 'verify' } });
  assert.equal(verifyRequest.status, 200);
  const verified = await legacy.request('/api/auth/otp/verify', { method: 'POST', body: { channel: 'email', identifier: legacyRegistration.email, code } });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.user.email_verified, true);
  assert.equal((await admin.request('/api/admin/settings', {
    method: 'PUT', body: { require_email_verification: true, session_days: 2, login_attempt_limit: 3 },
  })).status, 200);
  const customer = fixture.client();
  const registration = { name: 'عميل اختبار', email: 'settings-customer@example.test', password: 'TseR2XJM9EgT#7q', role: 'customer' };
  assert.equal((await customer.request('/api/auth/register', { method: 'POST', body: registration })).body.code, 'email_verification_required');
  const otp = await customer.request('/api/auth/otp/request', { method: 'POST', body: { channel: 'email', identifier: registration.email, purpose: 'register' } });
  assert.equal(otp.status, 200);
  const registered = await customer.request('/api/auth/otp/register', {
    method: 'POST', body: { ...registration, channel: 'email', identifier: registration.email, code },
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.user.email_verified, true);
  const login = await fetch(`${fixture.baseUrl}/api/auth/login`, {
    method: 'POST', headers: { origin: fixture.baseUrl, 'content-type': 'application/json' },
    body: JSON.stringify({ email: registration.email, password: registration.password }),
  });
  assert.ok(login.headers.getSetCookie().every((cookie) => cookie.includes('Max-Age=172800')));
  const wrong = fixture.client();
  for (let i = 0; i < 3; i++) assert.equal((await wrong.request('/api/auth/login', { method: 'POST', body: { email: registration.email, password: 'wrong' } })).status, 401);
  assert.equal((await wrong.request('/api/auth/login', { method: 'POST', body: { email: registration.email, password: 'wrong' } })).status, 429);
  await admin.request('/api/admin/settings', { method: 'PUT', body: { allow_registration: false } });
  assert.equal((await fixture.client().request('/api/auth/otp/request', {
    method: 'POST', body: { channel: 'email', identifier: 'other@example.test', purpose: 'register' },
  })).body.code, 'registration_disabled');
  await admin.request('/api/admin/settings', { method: 'PUT', body: { maintenance_mode: true } });
  assert.equal((await customer.request('/api/bootstrap')).status, 503);
  assert.equal((await admin.request('/api/bootstrap')).status, 200);
  assert.equal((await admin.request('/api/admin/settings', { method: 'PUT', body: { maintenance_mode: false } })).status, 200);
});

test('administrator two-factor enrollment protects login and uses recovery codes once', async (t) => {
  let time = Date.now();
  const fixture = await createFixture({ adminTwoFactorKey: Buffer.alloc(32, 3).toString('base64'), clock: () => new Date(time) });
  t.after(fixture.close);
  const admin = fixture.client(), otherSession = fixture.client();
  for (const client of [admin, otherSession]) {
    assert.equal((await client.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })).status, 200);
  }
  assert.equal((await admin.request('/api/admin/two-factor/setup', { method: 'POST', body: { password: 'wrong' } })).status, 401);
  const setup = await admin.request('/api/admin/two-factor/setup', { method: 'POST', body: { password: ADMIN_PASSWORD } });
  assert.equal(setup.status, 200);
  assert.match(setup.body.qr, /^data:image\/png;base64,/);
  assert.ok(!fixture.db.prepare('SELECT ciphertext FROM admin_two_factor WHERE user_id=?').get((await admin.request('/api/bootstrap')).body.user.id).ciphertext.includes(setup.body.secret));
  const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(setup.body.secret) });
  assert.equal((await otherSession.request('/api/admin/two-factor/enable', { method: 'POST', body: { code: totp.generate({ timestamp: time }) } })).status, 409);
  const enabled = await admin.request('/api/admin/two-factor/enable', { method: 'POST', body: { code: totp.generate({ timestamp: time }) } });
  assert.equal(enabled.status, 200);
  assert.equal(enabled.body.recovery_codes.length, 10);
  assert.equal((await otherSession.request('/api/bootstrap')).status, 401);
  const login = fixture.client();
  const credentials = { email: ADMIN_EMAIL, password: ADMIN_PASSWORD };
  assert.equal((await login.request('/api/admin/login', { method: 'POST', body: credentials })).body.two_factor_required, true);
  assert.equal((await login.request('/api/bootstrap')).status, 401);
  assert.equal((await login.request('/api/admin/login', { method: 'POST', body: { ...credentials, two_factor_code: '123456' } })).status, 401);
  assert.equal((await login.request('/api/admin/login', { method: 'POST', body: { ...credentials, two_factor_code: enabled.body.recovery_codes[0] } })).status, 200);
  const reuse = fixture.client();
  assert.equal((await reuse.request('/api/admin/login', { method: 'POST', body: { ...credentials, two_factor_code: enabled.body.recovery_codes[0] } })).status, 401);
  time += 30000;
  assert.equal((await reuse.request('/api/admin/login', { method: 'POST', body: { ...credentials, two_factor_code: totp.generate({ timestamp: time }) } })).status, 200);
  assert.equal((await admin.request('/api/admin/two-factor/disable', { method: 'POST', body: { password: ADMIN_PASSWORD, code: enabled.body.recovery_codes[1] } })).status, 200);
  assert.equal((await reuse.request('/api/bootstrap')).status, 401);
  const after = await fixture.client().request('/api/admin/login', { method: 'POST', body: credentials });
  assert.equal(after.status, 200);
  assert.ok(after.body.csrf);
});

test('administrator two-factor setup requires a configured encryption key', async (t) => {
  const fixture = await createFixture({ adminTwoFactorKey: '' });
  t.after(fixture.close);
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const setup = await admin.request('/api/admin/two-factor/setup', { method: 'POST', body: { password: ADMIN_PASSWORD } });
  assert.equal(setup.status, 503);
  assert.equal(setup.body.code, 'two_factor_key_missing');
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS n FROM admin_two_factor').get().n, 0);
});

test('administrator can view and revoke only their other active sessions', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const admin = fixture.client(), other = fixture.client(), customer = fixture.client();
  for (const client of [admin, other]) {
    assert.equal((await client.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })).status, 200);
  }
  await registerBookingCustomer(customer);
  const original = fixture.db.prepare('SELECT * FROM users WHERE email=?').get(ADMIN_EMAIL);
  fixture.db.prepare(`INSERT INTO users(id,name,email,password_hash,role,created_at)
    VALUES(?,?,?,?,?,?)`).run('another-admin', 'Another', 'another-admin@example.test', original.password_hash, 'admin', new Date().toISOString());
  const another = fixture.client();
  assert.equal((await another.request('/api/admin/login', { method: 'POST', body: { email: 'another-admin@example.test', password: ADMIN_PASSWORD } })).status, 200);
  const sessions = (await admin.request('/api/bootstrap')).body.adminSessions;
  assert.equal(sessions.length, 2);
  assert.equal(sessions.filter((s) => s.is_current).length, 1);
  assert.ok(sessions.every((s) => s.display_id && !('token_hash' in s)));
  const otherId = sessions.find((s) => !s.is_current).display_id;
  const currentId = sessions.find((s) => s.is_current).display_id;
  const foreignId = (await another.request('/api/bootstrap')).body.adminSessions[0].display_id;
  assert.equal((await admin.request(`/api/admin/sessions/${currentId}`, { method: 'DELETE' })).status, 400);
  assert.equal((await admin.request(`/api/admin/sessions/${foreignId}`, { method: 'DELETE' })).status, 404);
  assert.equal((await customer.request(`/api/admin/sessions/${otherId}`, { method: 'DELETE' })).status, 403);
  assert.equal((await admin.request(`/api/admin/sessions/${otherId}`, { method: 'DELETE' })).status, 200);
  assert.equal((await other.request('/api/bootstrap')).status, 401);
  assert.equal((await another.request('/api/bootstrap')).status, 200);
  assert.equal((await admin.request('/api/bootstrap')).status, 200);
});

test('automatic venue approval affects new venues but not published owner edits', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const admin = fixture.client(), owner = fixture.client(), customer = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await registerBookingCustomer(customer);
  await admin.request('/api/admin/settings', { method: 'PUT', body: { auto_approve_venues: true } });
  const created = await owner.request('/api/venues', { method: 'POST', body: {
    name: 'قاعة جديدة', type: 'قاعة مناسبات', governorate: 'محافظة ظفار', city: 'صلالة', area: 'الحافة',
    capacity: 100, price: 200, booking_start: '17:00', booking_end: '23:00', market_code: 'OM',
    bank_name: 'بنك مسقط', bank_account_name: 'مالك القاعة', bank_iban: 'OM12TEST000000000000000002',
  } });
  assert.equal(created.status, 201);
  assert.equal(created.body.venue.status, 'active');
  const edited = await owner.request(`/api/venues/${created.body.venue.id}`, { method: 'PATCH', body: { name: 'اسم معدل' } });
  assert.equal(edited.status, 200);
  assert.ok(edited.body.edit_revision);
  assert.equal((await customer.request('/api/bootstrap')).body.venues.find((item) => item.id === created.body.venue.id).name, 'قاعة جديدة');
});

test('booking settings snapshot cancellation conditions and preserve existing bookings', async (t) => {
  const fixture = await createFixture({ clock: () => new Date('2031-02-01T04:00:00Z') });
  t.after(fixture.close);
  const admin = fixture.client(), provider = fixture.client(), customer = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  for (const [client, email, role] of [[provider, 'settings-provider@example.test', 'provider'], [customer, 'settings-booker@example.test', 'customer']]) {
    assert.equal((await client.request('/api/auth/register', { method: 'POST', body: { name: 'حساب اختبار', email, password: 'TseR2XJM9EgT#7q', role } })).status, 201);
  }
  await provider.request('/api/provider/categories', { method: 'PUT', body: { categories: ['hospitality'] } });
  const service = (await provider.request('/api/provider/services', { method: 'POST', body: {
    category: 'hospitality', name: 'ضيافة', description: '', price: 250, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2, active: true,
  } })).body.service;
  const providerId = (await provider.request('/api/auth/me')).body.user.id;
  await admin.request(`/api/admin/provider-commissions/${providerId}`, { method: 'PUT', body: { rate: 10 } });
  const request = { service_id: service.id, service_name: service.name, description: '', vehicle_type: '', decoration_package: '', date: '2031-02-05', price: 250, start: '17:00', end: '20:00', cancellation_policy: 'deadline', cancellation_days: 2 };
  const old = await customer.request('/api/service-bookings', { method: 'POST', body: request });
  assert.equal(old.status, 201);
  const venue = (await admin.request('/api/bootstrap')).body.venues.find((item) => item.status === 'active');
  assert.equal((await admin.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { cancellation_policy: 'deadline', cancellation_days: 2 } })).status, 200);
  const venueRequest = { venue_id: venue.id, date: '2031-02-10', guests: 10, package: venue.packages[0].name, deposit: venue.deposit, cancellation_policy: 'deadline', cancellation_days: 2 };
  const oldVenue = await customer.request('/api/bookings', { method: 'POST', body: venueRequest });
  assert.equal(oldVenue.status, 201);
  await admin.request('/api/admin/settings', { method: 'PUT', body: { cancellation_window_days: 5, allow_cancellations: false, auto_approve_bookings: true, notify_admin_new_booking: false, notify_owner_booking: false } });
  assert.equal((await customer.request('/api/service-bookings', { method: 'POST', body: { ...request, date: '2031-02-06' } })).status, 409);
  const displayed = (await customer.request('/api/bootstrap')).body.providerServices.find((item) => item.id === service.id);
  assert.equal(displayed.cancellation_days, 5);
  assert.equal(displayed.cancellation_allowed, false);
  const next = await customer.request('/api/service-bookings', { method: 'POST', body: { ...request, date: '2031-02-06', cancellation_days: 5, cancellation_allowed: false } });
  assert.equal(next.status, 201);
  assert.equal(fixture.db.prepare('SELECT status,cancellation_days,cancellation_allowed FROM service_bookings WHERE id=?').get(next.body.id).status, 'awaiting_payment');
  assert.equal((await customer.request(`/api/service-bookings/${old.body.id}/cancel`, { method: 'POST', body: {} })).status, 200);
  assert.equal((await customer.request(`/api/service-bookings/${next.body.id}/cancel`, { method: 'POST', body: {} })).body.code, 'cancellation_disabled');
  const displayedVenue = (await customer.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.equal(displayedVenue.cancellation_days, 5);
  assert.equal(displayedVenue.cancellation_allowed, false);
  const newVenue = await customer.request('/api/bookings', { method: 'POST', body: { ...venueRequest, date: '2031-02-11', cancellation_days: 5, cancellation_allowed: false } });
  assert.equal(newVenue.status, 201);
  assert.equal(newVenue.body.booking.status, 'awaiting_payment');
  assert.equal(newVenue.body.booking.cancellation_days, 5);
  assert.equal((await customer.request(`/api/bookings/${oldVenue.body.booking.id}/cancel`, { method: 'POST', body: {} })).status, 200);
  assert.equal((await customer.request(`/api/bookings/${newVenue.body.booking.id}/cancel`, { method: 'POST', body: {} })).body.code, 'cancellation_disabled');
  assert.equal(fixture.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE title='طلب حجز جديد' AND detail LIKE ?").get(`%${newVenue.body.booking.id}%`).n, 0);
  await admin.request('/api/admin/settings', { method: 'PUT', body: { service_booking_enabled: false } });
  assert.equal((await customer.request('/api/service-bookings', { method: 'POST', body: {} })).body.code, 'service_booking_disabled');
});

test('accounts are hashed, roles are server-assigned, and private routes require a session', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const anonymous = fixture.client();
  assert.equal((await anonymous.request('/api/bootstrap')).status, 401);

  const missingCsrf = fixture.client();
  const registered = await missingCsrf.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'نور العُمانية', email: 'noor@example.test', password: 'Ts5S9PF2GUIh#7q', role: 'customer' },
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.user.role, 'customer');
  assert.equal(Object.hasOwn(registered.body.user, 'password_hash'), false);

  const deniedAdminRole = await missingCsrf.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'مها', email: 'attacker@example.test', password: 'Ts5S9PF2GUIh#7q', role: 'admin' },
  });
  assert.equal(deniedAdminRole.status, 400);

  const wrongOrigin = await missingCsrf.request('/api/notifications/read', { method: 'POST', origin: 'https://other.example.test' });
  assert.equal(wrongOrigin.status, 403);

  const noCsrf = await missingCsrf.request('/api/notifications/read', { method: 'POST', omitCsrf: true });
  assert.equal(noCsrf.status, 403);

  const admin = fixture.client();
  const login = await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'admin');
  const adminData = await admin.request('/api/bootstrap');
  assert.equal(adminData.status, 200);
  const oman = adminData.body.markets.find((market) => market.code === 'OM');
  assert.equal(Object.keys(oman.governorates).length, 11);
  assert.equal(oman.cities.length, 63);
  assert.deepEqual(oman.governorates['محافظة الوسطى'], ['هيماء', 'محوت', 'الدقم', 'الجازر']);
  assert.equal(adminData.body.users.find((user) => user.email === 'demo.owner@riwaq.local').role, 'owner');
  assert.equal(adminData.body.users.find((user) => user.email === 'demo.customer@riwaq.local').role, 'customer');
  assert.equal(adminData.body.venues.find((venue) => venue.name === 'قاعة أنس التجريبية').image, '/hall-hero.svg');
  assert.equal(adminData.body.venues.find((venue) => venue.name === 'قاعة أنس التجريبية').governorate, 'محافظة مسقط');
  const hallImage = await fetch(`${fixture.baseUrl}/hall-hero.svg`);
  assert.equal(hallImage.status, 200);
  assert.match(hallImage.headers.get('content-type'), /image\/svg\+xml/);
  const logo = await fetch(`${fixture.baseUrl}/ons-logo.jpg`);
  assert.equal(logo.status, 200);
  assert.match(logo.headers.get('content-type'), /image\/jpeg/);
  assert.ok((await logo.arrayBuffer()).byteLength > 0);
  const transparentLogo = await fetch(`${fixture.baseUrl}/ons-logo-transparent.png`);
  assert.equal(transparentLogo.status, 200);
  assert.match(transparentLogo.headers.get('content-type'), /image\/png/);
  assert.ok((await transparentLogo.arrayBuffer()).byteLength > 0);

  const wrongPassword = fixture.client();
  const denied = await wrongPassword.request('/api/auth/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: 'TsGYA1HgYkgt#7q' },
  });
  assert.equal(denied.status, 401);
});

test('disabled and deleted accounts return an account-disabled login message', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const password = 'TsNAEKemkhz5#7q';
  const customer = fixture.client();
  const registered = await customer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'حساب معطل', email: 'disabled-user@example.test', password, role: 'customer' },
  });
  assert.equal(registered.status, 201);
  const userId = registered.body.user.id;

  const admin = fixture.client();
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);

  assert.equal((await admin.request(`/api/admin/users/${userId}`, {
    method: 'PATCH',
    body: { active: false },
  })).status, 200);

  const disabledLogin = await fixture.client().request('/api/auth/login', {
    method: 'POST',
    body: { email: 'disabled-user@example.test', password, role: 'customer' },
  });
  assert.equal(disabledLogin.status, 403);
  assert.equal(disabledLogin.body.code, 'account_disabled');

  assert.equal((await admin.request(`/api/admin/users/${userId}`, {
    method: 'DELETE',
  })).status, 200);

  const deletedLogin = await fixture.client().request('/api/auth/login', {
    method: 'POST',
    body: { email: 'deleted+' + userId + '@invalid.local', password, role: 'customer' },
  });
  assert.equal(deletedLogin.status, 401);
});

test('Omani local phone numbers are stored with +968 prefix', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const password = 'Tsfu2HPfvSiO#7q';
  const registered = await fixture.client().request('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'مستخدم عُماني',
      email: 'oman-phone@example.test',
      password,
      role: 'customer',
      phone: '91234567',
    },
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.user.phone, '+96891234567');
});

test('login account role must match the registered account role', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const password = 'TsKOmsigZxFs#7q';
  const registered = await fixture.client().request('/api/auth/register', {
    method: 'POST',
    body: { name: 'مستخدم الدور', email: 'role-customer@example.test', password, role: 'customer' },
  });
  assert.equal(registered.status, 201);

  const mismatch = await fixture.client().request('/api/auth/login', {
    method: 'POST',
    body: { email: 'role-customer@example.test', password, role: 'owner' },
  });
  assert.equal(mismatch.status, 403);
  assert.equal(mismatch.body.code, 'role_mismatch');

  const match = await fixture.client().request('/api/auth/login', {
    method: 'POST',
    body: { email: 'role-customer@example.test', password, role: 'customer' },
  });
  assert.equal(match.status, 200);
});

test('users change their passwords and admins reset other users passwords', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const originalPassword = 'TseHJ1ljzzn7#7q';
  const changedPassword = 'Ch4nged#Kx9-Vt73';
  const resetPassword = 'R3set#Lm8-Qp84';
  const customer = fixture.client();
  const registered = await customer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'سارة', email: 'password-customer@example.test', password: originalPassword, role: 'customer' },
  });
  assert.equal(registered.status, 201);
  const customerId = registered.body.user.id;

  const customerOtherSession = fixture.client();
  assert.equal((await customerOtherSession.request('/api/auth/login', {
    method: 'POST',
    body: { email: 'password-customer@example.test', password: originalPassword },
  })).status, 200);

  const wrongCurrentPassword = await customer.request('/api/account/password', {
    method: 'POST',
    body: { current_password: 'TsquNeaeylNW#7q', new_password: changedPassword },
  });
  assert.equal(wrongCurrentPassword.status, 400);
  assert.equal(wrongCurrentPassword.body.code, 'invalid_current_password');

  const shortPassword = await customer.request('/api/account/password', {
    method: 'POST',
    body: { current_password: originalPassword, new_password: 'too-short' },
  });
  assert.equal(shortPassword.status, 400);
  assert.equal(shortPassword.body.code, 'invalid_password');

  assert.equal((await customer.request('/api/account/password', {
    method: 'POST',
    body: { current_password: originalPassword, new_password: changedPassword },
  })).status, 200);
  assert.equal((await customer.request('/api/auth/me')).status, 200);
  assert.equal((await customerOtherSession.request('/api/auth/me')).status, 401);
  assert.equal((await fixture.client().request('/api/auth/login', {
    method: 'POST',
    body: { email: 'password-customer@example.test', password: originalPassword },
  })).status, 401);

  const changedPasswordSession = fixture.client();
  assert.equal((await changedPasswordSession.request('/api/auth/login', {
    method: 'POST',
    body: { email: 'password-customer@example.test', password: changedPassword },
  })).status, 200);

  const admin = fixture.client();
  const adminLogin = await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  assert.equal(adminLogin.status, 200);

  const deniedReset = await changedPasswordSession.request(`/api/admin/users/${customerId}/password`, {
    method: 'POST',
    body: { new_password: resetPassword },
  });
  assert.equal(deniedReset.status, 403);

  const deniedSelfReset = await admin.request(`/api/admin/users/${adminLogin.body.user.id}/password`, {
    method: 'POST',
    body: { new_password: resetPassword },
  });
  assert.equal(deniedSelfReset.status, 400);
  assert.equal(deniedSelfReset.body.code, 'cannot_reset_own_password');

  assert.equal((await admin.request(`/api/admin/users/${customerId}/password`, {
    method: 'POST',
    body: { new_password: resetPassword },
  })).status, 200);
  assert.equal((await customer.request('/api/auth/me')).status, 401);
  assert.equal((await changedPasswordSession.request('/api/auth/me')).status, 401);
  assert.equal((await fixture.client().request('/api/auth/login', {
    method: 'POST',
    body: { email: 'password-customer@example.test', password: changedPassword },
  })).status, 401);
  assert.equal((await fixture.client().request('/api/auth/login', {
    method: 'POST',
    body: { email: 'password-customer@example.test', password: resetPassword },
  })).status, 200);
  const passwordAuditEntries = fixture.db.prepare(`SELECT action FROM audit_log WHERE action LIKE '%كلمة %'`).all().map(({ action }) => action);
  assert.ok(passwordAuditEntries.includes('تغيير كلمة المرور'));
  assert.ok(passwordAuditEntries.some((action) => action.startsWith('إعادة تعيين كلمة مرور الحساب ')));
  assert.equal(passwordAuditEntries.some((action) => action.includes(resetPassword)), false);
});

test('production requests enforce the host allowlist and secure session cookies', async (t) => {
  const fixture = await createFixture();
  const previousNodeEnv = process.env.NODE_ENV;
  const previousAllowedHosts = process.env.RIWAQ_ALLOWED_HOSTS;
  const previousDemoProvider = process.env.RIWAQ_ALLOW_DEMO_PROVIDER;
  t.after(async () => {
    await fixture.close();
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousAllowedHosts === undefined) delete process.env.RIWAQ_ALLOWED_HOSTS;
    else process.env.RIWAQ_ALLOWED_HOSTS = previousAllowedHosts;
    if (previousDemoProvider === undefined) delete process.env.RIWAQ_ALLOW_DEMO_PROVIDER;
    else process.env.RIWAQ_ALLOW_DEMO_PROVIDER = previousDemoProvider;
  });

  process.env.NODE_ENV = 'production';
  process.env.RIWAQ_ALLOWED_HOSTS = new URL(fixture.baseUrl).host;
  process.env.RIWAQ_ALLOW_DEMO_PROVIDER = 'false';
  const blockedHost = await new Promise((resolve, reject) => {
    const request = httpRequest(fixture.baseUrl, { headers: { host: 'attacker.example.test' } }, (response) => {
      response.resume();
      resolve(response);
    });
    request.on('error', reject);
    request.end();
  });
  assert.equal(blockedHost.statusCode, 403);

  const login = await fetch(`${fixture.baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: fixture.baseUrl },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('strict-transport-security'), 'max-age=31536000');
  const cookies = login.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.match(cookies[0], /; HttpOnly;.*; Secure$/);
  assert.match(cookies[1], /; Secure$/);
  const publicConfig = await fixture.client().request('/api/public-config');
  assert.equal(publicConfig.body.demoProviderEnabled, false);
  assert.equal(publicConfig.body.demoAccountsEnabled, false);
  assert.equal(publicConfig.body.phoneLoginEnabled, false);
  const providerDemo = await fixture.client().request('/api/auth/demo-login', { method: 'POST', body: { role: 'provider' } });
  assert.equal(providerDemo.status, 403);
  assert.equal(providerDemo.body.code, 'demo_accounts_disabled');
  const ownerDemo = await fixture.client().request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  assert.equal(ownerDemo.status, 403);
  assert.equal(ownerDemo.body.code, 'demo_accounts_disabled');
});

test('production pages on another allowed host move to the main address while the API keeps answering', async (t) => {
  const fixture = await createFixture();
  const saved = Object.fromEntries(['NODE_ENV', 'RIWAQ_ALLOWED_HOSTS', 'RIWAQ_PUBLIC_URL'].map((key) => [key, process.env[key]]));
  t.after(async () => {
    await fixture.close();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const main = new URL(fixture.baseUrl).host;
  process.env.NODE_ENV = 'production';
  process.env.RIWAQ_ALLOWED_HOSTS = `${main},old.example.test`;
  process.env.RIWAQ_PUBLIC_URL = fixture.baseUrl;
  const get = (path, host, method = 'GET') => new Promise((resolve, reject) => {
    const request = httpRequest(`${fixture.baseUrl}${path}`, { method, headers: { host } }, (response) => {
      response.resume();
      resolve(response);
    });
    request.on('error', reject);
    request.end();
  });
  const moved = await get('/venues?city=muscat', 'old.example.test');
  assert.equal(moved.statusCode, 301);
  assert.equal(moved.headers.location, `${new URL(fixture.baseUrl).origin}/venues?city=muscat`);
  assert.equal((await get('/api/public-config', 'old.example.test')).statusCode, 200);
  assert.equal((await get('/', main)).statusCode, 200);
  assert.equal((await get('/', 'attacker.example.test')).statusCode, 403);
});

test('production provider demo login is available when explicitly enabled', async (t) => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousAllowedHosts = process.env.RIWAQ_ALLOWED_HOSTS;
  const previousDemoProvider = process.env.RIWAQ_ALLOW_DEMO_PROVIDER;
  const previousDemoAccounts = process.env.RIWAQ_ALLOW_DEMO_ACCOUNTS;
  process.env.NODE_ENV = 'production';
  process.env.RIWAQ_ALLOW_DEMO_PROVIDER = 'true';
  process.env.RIWAQ_ALLOW_DEMO_ACCOUNTS = 'true';
  const fixture = await createFixture();
  process.env.RIWAQ_ALLOWED_HOSTS = new URL(fixture.baseUrl).host;
  t.after(async () => {
    await fixture.close();
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousAllowedHosts === undefined) delete process.env.RIWAQ_ALLOWED_HOSTS;
    else process.env.RIWAQ_ALLOWED_HOSTS = previousAllowedHosts;
    if (previousDemoProvider === undefined) delete process.env.RIWAQ_ALLOW_DEMO_PROVIDER;
    else process.env.RIWAQ_ALLOW_DEMO_PROVIDER = previousDemoProvider;
    if (previousDemoAccounts === undefined) delete process.env.RIWAQ_ALLOW_DEMO_ACCOUNTS;
    else process.env.RIWAQ_ALLOW_DEMO_ACCOUNTS = previousDemoAccounts;
  });

  const publicConfig = await fixture.client().request('/api/public-config');
  assert.equal(publicConfig.status, 200);
  assert.equal(publicConfig.body.demoProviderEnabled, true);
  const login = await fixture.client().request('/api/auth/demo-login', {
    method: 'POST',
    body: { role: 'provider' },
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'provider');
});

test('one-click demo login issues isolated sessions for each supported role', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const invalidRole = await fixture.client().request('/api/auth/demo-login', {
    method: 'POST',
    body: { role: 'superuser' },
  });
  assert.equal(invalidRole.status, 400);

  const disabledAdmin = fixture.client();
  const disabledAdminLogin = await disabledAdmin.request('/api/auth/demo-login', { method: 'POST', body: { role: 'admin' } });
  assert.equal(disabledAdminLogin.status, 403);

  for (const role of ['owner', 'customer', 'provider']) {
    const demo = fixture.client();
    const login = await demo.request('/api/auth/demo-login', { method: 'POST', body: { role } });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.role, role);
    assert.equal(Object.hasOwn(login.body.user, 'password_hash'), false);
    const data = await demo.request('/api/bootstrap');
    assert.equal(data.status, 200);
    assert.equal(data.body.user.role, role);
    if (role === 'owner') assert.ok(data.body.venues.some((venue) => venue.name === 'قاعة أنس التجريبية'));
    if (role === 'provider') {
      assert.deepEqual(data.body.providerCategories, []);
      assert.deepEqual(data.body.providerServices, []);
      assert.equal((await demo.request('/api/provider/categories', { method: 'PUT', body: { categories: ['photography'] } })).status, 200);
      assert.deepEqual((await demo.request('/api/bootstrap')).body.providerCategories, ['photography']);
    }
  }

  const demoCustomer = fixture.client();
  assert.equal((await demoCustomer.request('/api/auth/demo-login', { method: 'POST', body: { role: 'customer' } })).status, 200);
  assert.equal((await demoCustomer.request('/api/account/delete', { method: 'POST', body: { confirm: true } })).status, 200);
  const restoredDemo = fixture.client();
  const relogin = await restoredDemo.request('/api/auth/demo-login', { method: 'POST', body: { role: 'customer' } });
  assert.equal(relogin.status, 200);
  assert.equal(relogin.body.user.email, 'demo.customer@riwaq.local');
});

test('guests browse without shared account data and only registered customers can book', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const venueId = fixture.db.prepare("SELECT id FROM venues WHERE name='قاعة أنس التجريبية'").get().id;
  const demoId = fixture.demoAccounts.customer;
  fixture.db.prepare('INSERT INTO notifications(id,user_id,title,detail,created_at) VALUES(?,?,?,?,?)')
    .run('private-guest-test', demoId, 'Private notice', 'Private detail', '2026-01-01');
  fixture.db.prepare('INSERT INTO venue_media(id,venue_id,kind,name,path,mime_type,size,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run('private-attachment', venueId, 'attachment', 'License', '/media/private.pdf', 'application/pdf', 1, '2026-01-01');

  const guestRequest = (route, options = {}) => fetch(`${fixture.baseUrl}${route}`, {
    ...options, headers: { 'x-ons-guest': '1', ...options.headers },
  });
  const response = await guestRequest('/api/bootstrap');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.user.is_guest, true);
  assert.equal(data.user.id, null);
  assert.deepEqual(data.notifications, []);
  assert.deepEqual(data.bookings, []);
  const venue = data.venues.find((item) => item.id === venueId);
  assert.ok(venue);
  assert.equal(Object.hasOwn(venue, 'bank_iban'), false);
  assert.equal(Object.hasOwn(venue, 'bank_account_name'), false);
  assert.equal(venue.media.some((item) => item.kind === 'attachment'), false);
  assert.equal((await guestRequest(`/api/venues/${venueId}/reviews`)).status, 200);
  assert.equal((await guestRequest(`/api/venues/${venueId}/availability?date=${futureDate(12)}`)).status, 200);
  assert.equal((await guestRequest(`/api/availability?date=${futureDate(12)}`)).status, 200);
  assert.equal((await guestRequest(`/api/service-availability?from=${futureDate(12)}&to=${futureDate(12)}`)).status, 200);
  fixture.db.prepare("UPDATE venues SET status='review' WHERE id=?").run(venueId);
  fixture.db.prepare('INSERT INTO venue_unavailable_dates(venue_id,date,created_at) VALUES(?,?,?)')
    .run(venueId, futureDate(13), '2026-01-01');
  fixture.db.prepare('INSERT INTO provider_unavailable_dates(provider_id,date) VALUES(?,?)')
    .run(fixture.demoAccounts.provider, futureDate(13));
  const hiddenVenues = await (await guestRequest(`/api/availability?date=${futureDate(13)}`)).json();
  const hiddenProviders = await (await guestRequest(`/api/service-availability?from=${futureDate(13)}&to=${futureDate(13)}`)).json();
  assert.equal(hiddenVenues.unavailableVenueIds.includes(venueId), false);
  assert.equal(hiddenProviders.unavailableProviderIds.includes(fixture.demoAccounts.provider), false);
  fixture.db.prepare("UPDATE venues SET status='active' WHERE id=?").run(venueId);
  for (const route of ['/api/bookings', '/api/service-bookings']) {
    const denied = await guestRequest(route, { method: 'POST' });
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).code, 'registration_required');
  }
  assert.equal((await guestRequest('/api/auth/me')).status, 403);

  const demo = fixture.client();
  await demo.request('/api/auth/demo-login', { method: 'POST', body: { role: 'customer' } });
  for (const route of ['/api/bookings', '/api/service-bookings']) {
    const denied = await demo.request(route, { method: 'POST', body: {} });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, 'registration_required');
  }
  assert.equal((await fixture.client().request('/api/bookings', { method: 'POST', body: {} })).status, 401);

  const customer = fixture.client();
  assert.equal((await customer.request('/api/auth/register', {
    method: 'POST', body: { name: 'عميل مسجل', email: 'guest-test@example.test', password: 'TsgbC6GJcEqY#7q', role: 'customer' },
  })).status, 201);
  const booked = await customer.request('/api/bookings', {
    method: 'POST', body: { venue_id: venueId, date: futureDate(12), guests: 10, package: venue.packages[0].name },
  });
  assert.equal(booked.status, 201);
});

test('admin sessions are isolated to the admin panel and never work on the public site', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const credentials = { email: ADMIN_EMAIL, password: ADMIN_PASSWORD };

  const publicAttempt = await fixture.client().request('/api/auth/login', { method: 'POST', body: credentials });
  assert.equal(publicAttempt.status, 403);
  assert.equal(publicAttempt.body.code, 'admin_panel_only');
  assert.equal((await fixture.client().request('/api/auth/demo-login', { method: 'POST', body: { role: 'admin' } })).status, 403);

  const customer = fixture.client();
  await customer.request('/api/auth/register', {
    method: 'POST', body: { name: 'عميل', email: 'panel-customer@example.test', password: 'TseXCnLNiCuk#7q', role: 'customer' },
  });
  const wrongPanel = await fixture.client().request('/api/admin/login', {
    method: 'POST', body: { email: 'panel-customer@example.test', password: 'TseXCnLNiCuk#7q' },
  });
  assert.equal(wrongPanel.status, 401);
  assert.equal(wrongPanel.body.code, 'invalid_credentials');

  const admin = fixture.client();
  const login = await admin.request('/api/admin/login', { method: 'POST', body: credentials });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'admin');
  assert.equal((await admin.request('/api/bootstrap')).status, 200);

  // The same cookies without the panel header are rejected, and customer sessions cannot reach the panel.
  const adminCookieOnly = await fetch(`${fixture.baseUrl}/api/bootstrap`, {
    headers: { cookie: (await fetch(`${fixture.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: fixture.baseUrl },
      body: JSON.stringify(credentials),
    })).headers.getSetCookie().map((value) => value.split(';', 1)[0]).join('; ') },
  });
  assert.equal(adminCookieOnly.status, 401);
  const customerAsPanel = await fetch(`${fixture.baseUrl}/api/bootstrap`, {
    headers: { 'x-ons-panel': 'admin', cookie: `riwaq_admin_session=${encodeURIComponent('not-a-session')}` },
  });
  assert.equal(customerAsPanel.status, 401);
  assert.equal((await customer.request('/api/bootstrap')).status, 200);
  assert.equal((await admin.request('/api/auth/logout', { method: 'POST' })).status, 200);
  assert.equal((await admin.request('/api/bootstrap')).status, 401);
});

test('the admin panel is served separately from the public site', async (t) => {
  const fixture = await createFixture();
  const previous = process.env.RIWAQ_ADMIN_HOST;
  t.after(async () => {
    await fixture.close();
    if (previous === undefined) delete process.env.RIWAQ_ADMIN_HOST;
    else process.env.RIWAQ_ADMIN_HOST = previous;
  });
  const page = await fetch(`${fixture.baseUrl}/admin`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /لوحة إدارة أنس/);
  assert.equal((await fetch(`${fixture.baseUrl}/admin/admin.js`)).status, 200);
  const excelWriter = await fetch(`${fixture.baseUrl}/admin/write-excel-file.min.js`);
  assert.equal(excelWriter.status, 200);
  assert.match(excelWriter.headers.get('content-type'), /javascript/);
  assert.doesNotMatch(await (await fetch(`${fixture.baseUrl}/`)).text(), /لوحة إدارة أنس/);

  // Once a dedicated admin host is configured, /admin is no longer served on the public host.
  process.env.RIWAQ_ADMIN_HOST = 'admin.example.test';
  assert.equal((await fetch(`${fixture.baseUrl}/admin`)).status, 404);
  assert.equal((await fetch(`${fixture.baseUrl}/admin/write-excel-file.min.js`)).status, 404);
});

test('legal documents can be edited by admins and published to unauthenticated viewers', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const viewer = fixture.client();
  assert.equal((await viewer.request('/api/legal-documents')).status, 200);
  const admin = fixture.client();
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);

  const sections = [{ heading: 'اختاري المحافظة', body: 'تواصلي مع الدعم واستخدمي حسابكِ.' }];
  const masculineSections = [{ heading: 'اختر المحافظة', body: 'تواصل مع الدعم واستخدم حسابك.' }];
  const update = await admin.request('/api/legal-documents/privacy-policy', {
    method: 'PUT',
    body: { sections },
  });
  assert.equal(update.status, 200);
  assert.deepEqual(update.body.document.sections, masculineSections);

  const publicDocuments = await viewer.request('/api/legal-documents');
  assert.deepEqual(publicDocuments.body.documents['privacy-policy'].sections, masculineSections);
  const adminBootstrap = await admin.request('/api/bootstrap');
  assert.deepEqual(adminBootstrap.body.legalDocuments['privacy-policy'].sections, masculineSections);

  const owner = fixture.client();
  assert.equal((await owner.request('/api/auth/demo-login', {
    method: 'POST',
    body: { role: 'owner' },
  })).status, 200);
  const ownerBootstrap = await owner.request('/api/bootstrap');
  assert.deepEqual(ownerBootstrap.body.legalDocuments['privacy-policy'].sections, masculineSections);
  fixture.db.prepare('INSERT INTO notifications(id,user_id,title,detail,created_at) VALUES(?,?,?,?,?)')
    .run('gender-notice', ownerBootstrap.body.user.id, 'اختاري طريقة الدفع', 'تواصلي مع الدعم واستخدمي حسابكِ.', new Date().toISOString());
  const ownerAfterNotification = await owner.request('/api/bootstrap');
  assert.equal(ownerAfterNotification.body.notifications[0].title, 'اختر طريقة الدفع');
  assert.equal(ownerAfterNotification.body.notifications[0].detail, 'تواصل مع الدعم واستخدم حسابك.');
  assert.equal((await owner.request('/api/legal-documents/privacy-policy', {
    method: 'PUT',
    body: { sections },
  })).status, 403);
  assert.equal((await admin.request('/api/legal-documents/privacy-policy', {
    method: 'PUT',
    body: { sections: [] },
  })).status, 400);
});

test('customer profile, contact requests, and account deletion are handled safely', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const customer = fixture.client();
  const registered = await customer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'سارة التجريبية', email: 'sara@example.test', password: 'TseHJ1ljzzn7#7q', role: 'customer' },
  });
  assert.equal(registered.status, 201);
  const customerId = registered.body.user.id;

  const profile = await customer.request('/api/account/profile', {
    method: 'PATCH',
    body: { name: 'سارة الجديدة' },
  });
  assert.equal(profile.status, 200);
  assert.equal(profile.body.user.name, 'سارة الجديدة');

  const invalidProfile = await customer.request('/api/account/profile', {
    method: 'PATCH',
    body: { name: 'س' },
  });
  assert.equal(invalidProfile.status, 400);

  const contact = await customer.request('/api/contact', {
    method: 'POST',
    body: { message: 'أحتاج إلى مساعدة في إعدادات حسابي.' },
  });
  assert.equal(contact.status, 201);
  const customerData = await customer.request('/api/bootstrap');
  assert.equal(customerData.body.supportTickets[0].id, contact.body.id);
  assert.equal(customerData.body.supportTickets[0].booking_id, null);

  const admin = fixture.client();
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);
  const resolved = await admin.request(`/api/support/${contact.body.id}/resolve`, { method: 'POST' });
  assert.equal(resolved.status, 200);

  const deleted = await customer.request('/api/account/delete', { method: 'POST', body: { confirm: true } });
  assert.equal(deleted.status, 200);
  assert.equal((await customer.request('/api/auth/me')).status, 401);
  const adminData = await admin.request('/api/bootstrap');
  const deletedUser = adminData.body.users.find((item) => item.id === customerId);
  assert.equal(deletedUser.active, false);
  assert.equal(deletedUser.name, 'حساب محذوف');
  assert.equal(adminData.body.supportTickets.find((item) => item.id === contact.body.id).status, 'resolved');
});

test('venue types are admin-managed and accepted when creating venues', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const admin = fixture.client();
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);
  const owner = fixture.client();
  assert.equal((await owner.request('/api/auth/demo-login', {
    method: 'POST',
    body: { role: 'owner' },
  })).status, 200);

  const initialTypes = (await admin.request('/api/bootstrap')).body.venueTypes.map((type) => type.name);
  assert.deepEqual(initialTypes.slice(0, 4), ['قاعة مناسبات', 'قصر أفراح', 'حديقة مناسبات', 'استراحة']);
  assert.equal((await owner.request('/api/venue-types', {
    method: 'POST',
    body: { name: 'مزرعة مناسبات' },
  })).status, 403);

  const addedType = await admin.request('/api/venue-types', {
    method: 'POST',
    body: { name: 'مزرعة مناسبات' },
  });
  assert.equal(addedType.status, 201);
  assert.equal(addedType.body.venueTypes.at(-1).name, 'مزرعة مناسبات');
  assert.equal((await admin.request('/api/venue-types', {
    method: 'POST',
    body: { name: 'مزرعة مناسبات' },
  })).status, 409);

  const venueData = {
    name: 'مزرعة المناسبات',
    governorate: 'محافظة ظفار',
    city: 'صلالة',
    area: 'الحافة',
    capacity: 100,
    price: 200,
    booking_start: '17:00',
    booking_end: '23:00',
    market_code: 'OM',
    bank_name: 'بنك مسقط',
    bank_account_name: 'مالك القاعة',
    bank_iban: 'OM12TEST000000000000000002',
  };
  assert.equal((await owner.request('/api/venues', {
    method: 'POST',
    body: { ...venueData, type: addedType.body.name, booking_start: undefined },
  })).status, 400);
  assert.equal((await owner.request('/api/venues', {
    method: 'POST',
    body: { ...venueData, type: 'نوع غير معتمد' },
  })).status, 400);
  const venue = await owner.request('/api/venues', {
    method: 'POST',
    body: { ...venueData, type: addedType.body.name },
  });
  assert.equal(venue.status, 201);
  assert.equal(venue.body.venue.type, 'مزرعة مناسبات');

  const renamedType = await admin.request('/api/venue-types', {
    method: 'PATCH',
    body: { current_name: 'مزرعة مناسبات', name: 'مزارع المناسبات' },
  });
  assert.equal(renamedType.status, 200);
  assert.equal(renamedType.body.venueTypes.find((type) => type.name === 'مزارع المناسبات').active, true);
  const renamedVenue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.body.venue.id);
  assert.equal(renamedVenue.type, 'مزارع المناسبات');

  const hiddenType = await admin.request('/api/venue-types', {
    method: 'PATCH',
    body: { current_name: 'مزارع المناسبات', active: false },
  });
  assert.equal(hiddenType.status, 200);
  assert.equal(hiddenType.body.venueTypes.find((type) => type.name === 'مزارع المناسبات').active, false);
  assert.equal((await owner.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.body.venue.id).type, 'مزارع المناسبات');
  assert.equal((await owner.request('/api/venues', {
    method: 'POST',
    body: { ...venueData, type: 'مزارع المناسبات' },
  })).status, 400);
  assert.equal((await admin.request('/api/venue-types', {
    method: 'DELETE',
    body: { name: 'مزارع المناسبات' },
  })).status, 409);

  const deletedType = await admin.request('/api/venue-types', {
    method: 'DELETE',
    body: { name: 'استراحة' },
  });
  assert.equal(deletedType.status, 200);
  assert.equal(deletedType.body.venueTypes.some((type) => type.name === 'استراحة'), false);
  const restoredType = await admin.request('/api/venue-types', {
    method: 'POST',
    body: { name: 'استراحة' },
  });
  assert.equal(restoredType.status, 201);
  assert.equal(restoredType.body.venueTypes.find((type) => type.name === 'استراحة').active, true);

  for (const name of ['قاعة مناسبات', 'قصر أفراح', 'حديقة مناسبات']) {
    assert.equal((await admin.request('/api/venue-types', {
      method: 'PATCH',
      body: { current_name: name, active: false },
    })).status, 200);
  }
  assert.equal((await admin.request('/api/venue-types', {
    method: 'PATCH',
    body: { current_name: 'استراحة', active: false },
  })).status, 409);
  assert.equal((await admin.request('/api/venue-types', {
    method: 'DELETE',
    body: { name: 'استراحة' },
  })).status, 409);
});

test('payment gateway definitions are admin-managed and never expose server secrets', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const admin = fixture.client();
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);
  assert.deepEqual((await admin.request('/api/bootstrap')).body.paymentGateways, []);

  const customer = fixture.client();
  assert.equal((await customer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'عميل تجريبي', email: 'gateway-customer@example.test', password: 'TseHJ1ljzzn7#7q', role: 'customer' },
  })).status, 201);
  assert.equal((await customer.request('/api/payment-gateways', {
    method: 'POST',
    body: { name: 'ثواني باي', provider: 'thawani' },
  })).status, 403);
  assert.deepEqual((await customer.request('/api/bootstrap')).body.paymentGateways, []);

  const invalidProvider = await admin.request('/api/payment-gateways', {
    method: 'POST',
    body: { name: 'بوابة غير مدعومة', provider: 'unknown' },
  });
  assert.equal(invalidProvider.status, 400);

  const created = await admin.request('/api/payment-gateways', {
    method: 'POST',
    body: { name: 'ثواني باي', provider: 'thawani' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.paymentGateways.length, 1);
  const gateway = created.body.paymentGateways[0];
  assert.equal(gateway.provider, 'thawani');
  assert.equal(gateway.active, false);
  assert.equal(Object.hasOwn(gateway, 'apiKey'), false);

  assert.equal((await admin.request('/api/payment-gateways', {
    method: 'POST',
    body: { name: 'ثواني باي', provider: 'thawani' },
  })).status, 409);

  const updated = await admin.request('/api/payment-gateways', {
    method: 'PATCH',
    body: { id: gateway.id, name: 'بوابة ثواني للاختبار', active: true },
  });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.body.paymentGateways.map(({ name, active }) => ({ name, active })), [
    { name: 'بوابة ثواني للاختبار', active: true },
  ]);
  assert.equal((await admin.request('/api/payment-gateways', {
    method: 'PATCH',
    body: { id: gateway.id, active: 'true' },
  })).status, 400);

  const deleted = await admin.request('/api/payment-gateways', {
    method: 'DELETE',
    body: { id: gateway.id },
  });
  assert.equal(deleted.status, 200);
  assert.deepEqual(deleted.body.paymentGateways, []);
  assert.equal((await admin.request('/api/payment-gateways', {
    method: 'DELETE',
    body: { id: gateway.id },
  })).status, 404);
});

test('Thawani sandbox credentials are encrypted and restricted to administrators', async (t) => {
  const encryptionKey = Buffer.alloc(32, 42).toString('base64');
  const fixture = await createFixture({ thawaniEncryptionKey: encryptionKey });
  t.after(fixture.close);
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const customer = fixture.client();
  await customer.request('/api/auth/register', {
    method: 'POST', body: { name: 'عميل', email: 'thawani-customer@example.test', password: 'Ts6LWC3ordTV#7q', role: 'customer' },
  });
  const credentials = { public_key: 'sandbox-public-key', secret_key: 'sandbox-secret-key' };
  assert.equal((await customer.request('/api/admin/thawani/credentials')).status, 403);
  assert.equal((await customer.request('/api/admin/thawani/credentials', { method: 'PUT', body: credentials })).status, 403);
  assert.equal((await admin.request('/api/admin/thawani/credentials', { method: 'PUT', body: credentials, omitCsrf: true })).status, 403);
  assert.equal((await admin.request('/api/admin/thawani/credentials')).body.configured, false);
  const saved = await admin.request('/api/admin/thawani/credentials', { method: 'PUT', body: credentials });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.configured, true);
  assert.equal(JSON.stringify(saved.body).includes(credentials.secret_key), false);
  assert.equal(JSON.stringify((await admin.request('/api/admin/thawani/credentials')).body).includes(credentials.public_key), false);
  const stored = JSON.stringify(fixture.db.prepare('SELECT * FROM thawani_sandbox_credentials').get());
  assert.equal(stored.includes(credentials.public_key), false);
  assert.equal(stored.includes(credentials.secret_key), false);
  const wrongKey = createThawaniCredentialStore(fixture.db, Buffer.alloc(32, 99).toString('base64'), HttpError);
  assert.throws(() => wrongKey.status(), { code: 'thawani_credentials_unavailable' });
  assert.throws(() => wrongKey.save('replacement-public', 'replacement-secret', new Date().toISOString()),
    { code: 'thawani_credentials_unavailable' });
  assert.equal((await admin.request('/api/admin/thawani/credentials')).body.configured, true);
  assert.equal((await admin.request('/api/admin/thawani/credentials', {
    method: 'PUT', body: { ...credentials, secret_key: '' },
  })).status, 400);
});

test('Thawani sandbox credentials require a server encryption key', async (t) => {
  const fixture = await createFixture({ thawaniEncryptionKey: '' });
  t.after(fixture.close);
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  assert.equal((await admin.request('/api/admin/thawani/credentials')).body.encryption_configured, false);
  const saved = await admin.request('/api/admin/thawani/credentials', {
    method: 'PUT', body: { public_key: 'test-public', secret_key: 'test-secret' },
  });
  assert.equal(saved.status, 503);
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS n FROM thawani_sandbox_credentials').get().n, 0);
});

test('enterprise organizations are explicitly provisioned and isolated by owner', async (t) => {
  const fixture = await createFixture({ enterpriseEnabled: true });
  t.after(fixture.close);

  const admin = fixture.client();
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);
  const emptyEnterprise = await admin.request('/api/enterprise/bootstrap');
  assert.equal(emptyEnterprise.status, 200);
  assert.deepEqual(emptyEnterprise.body.organizations, []);
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS n FROM organizations').get().n, 0);

  const owner = fixture.client();
  const ownerRegistration = await owner.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'مالك المؤسسة', email: 'enterprise-owner@example.test', password: 'TsC0n7bz1PtC#7q', role: 'owner' },
  });
  assert.equal(ownerRegistration.status, 201);
  const outsider = fixture.client();
  assert.equal((await outsider.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'مالك آخر', email: 'enterprise-outsider@example.test', password: 'TseGwVeUqLGW#7q', role: 'owner' },
  })).status, 201);

  const created = await admin.request('/api/enterprise/organizations', {
    method: 'POST',
    body: { name: 'مؤسسة ألفا', slug: 'alpha', owner_user_id: ownerRegistration.body.user.id },
  });
  assert.equal(created.status, 201);
  const organizationId = created.body.organization.id;
  assert.equal(fixture.db.prepare('SELECT role FROM organization_members WHERE organization_id=? AND user_id=?')
    .get(organizationId, ownerRegistration.body.user.id).role, 'owner');

  const contact = await owner.request('/api/enterprise/crm', {
    method: 'POST',
    body: { organization_id: organizationId, name: 'عميل المؤسسة', email: 'lead@example.test' },
  });
  assert.equal(contact.status, 201);
  assert.equal((await owner.request('/api/enterprise/crm')).body.items[0].id, contact.body.item.id);
  assert.equal((await owner.request('/api/enterprise/crm', {
    method: 'POST',
    body: { organization_id: organizationId, name: '' },
  })).status, 400);
  assert.equal((await owner.request('/api/enterprise/attendance', {
    method: 'POST',
    body: { organization_id: organizationId, employee_id: 'missing', date: '2030-01-01' },
  })).status, 400);
  assert.equal((await owner.request('/api/enterprise/integrations', {
    method: 'POST',
    body: { organization_id: organizationId, provider: 'sandbox', configuration: '{"mode":"test"}' },
  })).status, 201);
  assert.equal((await owner.request('/api/enterprise/integrations')).body.items.length, 1);
  assert.equal((await owner.request('/api/enterprise/integrations', {
    method: 'POST',
    body: { organization_id: organizationId, provider: 'unsafe', configuration: '{"apiKey":"do-not-store"}' },
  })).status, 400);
  assert.deepEqual(fixture.db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.deepEqual((await outsider.request('/api/enterprise/crm')).body.items, []);
  assert.equal((await outsider.request('/api/enterprise/crm', {
    method: 'POST',
    body: { organization_id: organizationId, name: 'تسريب' },
  })).status, 403);

  const customer = fixture.client();
  assert.equal((await customer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'عميل', email: 'enterprise-customer@example.test', password: 'TsPRKNWgq9Dw#7q', role: 'customer' },
  })).status, 201);
  const customerEnterprise = await customer.request('/api/enterprise/bootstrap');
  assert.deepEqual(customerEnterprise.body.organizations, []);
  assert.deepEqual(customerEnterprise.body.crm, []);
  assert.equal((await customer.request('/api/enterprise/crm')).status, 403);
});

test('manual owner payouts are admin-only and cannot exceed paid confirmed net earnings', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);

  const admin = fixture.client();
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);

  const owner = fixture.client();
  const ownerSignup = await owner.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'خالد الرواحي', email: 'payout-owner@example.test', password: 'TsDiOkS8XvqN#7q', role: 'owner' },
  });
  assert.equal(ownerSignup.status, 201);
  const ownerId = ownerSignup.body.user.id;
  const createdVenue = await owner.request('/api/venues', {
    method: 'POST',
    body: {
      name: 'قاعة المستحقات',
      governorate: 'محافظة ظفار',
      city: 'صلالة',
      area: 'العذيبة',
      capacity: 120,
      price: 100,
      booking_start: '17:00',
      booking_end: '23:00',
      type: 'قاعة مناسبات',
      market_code: 'OM',
      bank_name: 'بنك مسقط',
      bank_account_name: 'خالد الرواحي',
      bank_iban: 'OM12TEST000000000000000002',
    },
  });
  assert.equal(createdVenue.status, 201);
  const venueId = createdVenue.body.venue.id;
  assert.equal((await admin.request(`/api/venues/${venueId}/commission`, {
    method: 'PATCH',
    body: { commission_rate: 12.5 },
  })).status, 200);

  const customer = fixture.client();
  const customerSignup = await customer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'سارة التجريبية', email: 'payout-customer@example.test', password: 'TseHJ1ljzzn7#7q', role: 'customer' },
  });
  assert.equal(customerSignup.status, 201);
  const now = new Date().toISOString();
  fixture.db.prepare(`INSERT INTO bookings(id,customer_id,venue_id,date,start,end,guests,package,price,extra,tax,total,currency,commission_rate,status,payment_status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    'payout-booking', customerSignup.body.user.id, venueId, futureDate(10), '17:00', '22:00', 100,
    'الباقة الأساسية', 100, 0, 0, 100, 'OMR', 12.5, 'confirmed', 'paid', now, now,
  );

  assert.equal((await admin.request(`/api/venues/${venueId}/commission`, {
    method: 'PATCH',
    body: { commission_rate: 50 },
  })).status, 200);
  const before = (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venueId);
  assert.equal(before.earned, 87.5);
  assert.equal(before.transferred, 0);
  assert.equal(before.held, 87.5);
  assert.equal(before.remaining, 0);
  fixture.db.prepare("UPDATE bookings SET date=? WHERE id='payout-booking'").run(futureDate(-5));
  const payable = (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venueId);
  assert.equal(payable.held, 0);
  assert.equal(payable.remaining, 87.5);
  const customerData = (await customer.request('/api/bootstrap')).body;
  assert.deepEqual(customerData.payoutBalances, []);
  assert.equal(Object.hasOwn(customerData.bookings.find((item) => item.id === 'payout-booking'), 'commission_rate'), false);
  assert.equal((await owner.request('/api/owner-payouts', {
    method: 'POST',
    body: { venue_id: venueId, amount: 80, transfer_date: muscatDate(), reference: 'BANK-001' },
  })).status, 403);

  const firstPayout = await admin.request('/api/owner-payouts', {
    method: 'POST',
    body: { venue_id: venueId, amount: 80, transfer_date: muscatDate(), reference: 'BANK-001' },
  });
  assert.equal(firstPayout.status, 201);
  assert.equal(firstPayout.body.payout.owner_id, ownerId);
  const afterFirst = (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venueId);
  assert.equal(afterFirst.transferred, 80);
  assert.equal(afterFirst.remaining, 7.5);
  assert.equal((await owner.request('/api/bootstrap')).body.ownerPayouts[0].reference, 'BANK-001');
  assert.equal((await owner.request('/api/bootstrap')).body.bookings.find((item) => item.id === 'payout-booking').commission_rate, 12.5);

  const overpayment = await admin.request('/api/owner-payouts', {
    method: 'POST',
    body: { venue_id: venueId, amount: 8, transfer_date: muscatDate(), reference: 'BANK-002' },
  });
  assert.equal(overpayment.status, 409);
  assert.equal(overpayment.body.code, 'payout_amount_exceeds_balance');

  assert.equal((await admin.request('/api/owner-payouts', {
    method: 'POST',
    body: { venue_id: venueId, amount: 7.5, transfer_date: muscatDate(), reference: 'BANK-002' },
  })).status, 201);
  const afterFinalPayout = (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venueId);
  assert.equal(afterFinalPayout.remaining, 0);
});

test('bookings use owner-defined times and preserve the original times after changes', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const owner = fixture.client();
  const customer = fixture.client();
  assert.equal((await owner.request('/api/auth/demo-login', {
    method: 'POST', body: { role: 'owner' },
  })).status, 200);
  await registerBookingCustomer(customer);
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  assert.equal((await owner.request(`/api/venues/${venue.id}`, {
    method: 'PATCH', body: { booking_start: '15:30', booking_end: '21:45' },
  })).status, 200);
  await approveVenueDraft(fixture, owner, venue.id);
  const request = { venue_id: venue.id, date: futureDate(12), guests: 10, package: venue.packages[0].name };
  const booking = await customer.request('/api/bookings', { method: 'POST', body: request });
  assert.equal(booking.status, 201);
  assert.equal(booking.body.booking.start, '15:30');
  assert.equal(booking.body.booking.end, '21:45');
  assert.equal((await owner.request(`/api/venues/${venue.id}`, {
    method: 'PATCH', body: { booking_start: '16:00', booking_end: '22:00' },
  })).status, 200);
  await approveVenueDraft(fixture, owner, venue.id);
  const stale = await customer.request('/api/bookings', {
    method: 'POST', body: { ...request, date: futureDate(13), start: '15:30', end: '21:45' },
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'booking_time_changed');
  const existing = (await customer.request('/api/bootstrap')).body.bookings.find((item) => item.id === booking.body.booking.id);
  assert.equal(existing.start, '15:30');
  assert.equal(existing.end, '21:45');
});

test('the venue deposit is shown and snapshotted but paid in cash to the owner, outside the booking total', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const owner = fixture.client();
  const customer = fixture.client();
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await registerBookingCustomer(customer);
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  assert.equal(venue.deposit, 0);
  const updated = await owner.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { deposit: 35.25 } });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.venue.deposit, 35.25);
  const refreshed = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.equal(refreshed.deposit, 35.25);
  assert.equal((await customer.request(`/api/venues/${venue.id}`, {
    method: 'PATCH', body: { deposit: 1 },
  })).status, 403);
  for (const deposit of [-1, 1.001, '20', null, 1000001]) {
    const invalid = await owner.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { deposit } });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.code, 'invalid_deposit');
  }
  await approveVenueDraft(fixture, owner, venue.id);
  const customerVenue = (await customer.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.equal(customerVenue.deposit, 35.25);
  const stale = await customer.request('/api/bookings', {
    method: 'POST',
    body: { venue_id: venue.id, date: futureDate(12), guests: 10, package: venue.packages[0].name, deposit: 0 },
  });
  assert.equal(stale.body.code, 'deposit_changed');
  const booking = await customer.request('/api/bookings', {
    method: 'POST',
    body: { venue_id: venue.id, date: futureDate(12), guests: 10, package: venue.packages[0].name, deposit: 35.25,
      cancellation_policy: 'non_refundable', cancellation_days: 1 },
  });
  assert.equal(booking.status, 201);
  assert.equal(booking.body.booking.total, Number((booking.body.booking.price + booking.body.booking.tax).toFixed(2)), 'the platform charges the rental only');
  assert.equal(booking.body.booking.cash_deposit, 35.25);
  assert.equal(booking.body.booking.deposit, 0, 'the platform holds no deposit');
  await owner.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { deposit: 50 } });
  const saved = (await customer.request('/api/bootstrap')).body.bookings.find((item) => item.id === booking.body.booking.id);
  assert.equal(saved.cash_deposit, 35.25, 'a later change does not touch the booking');
  const ownerView = (await owner.request('/api/bootstrap')).body.bookings.find((item) => item.id === booking.body.booking.id);
  assert.equal(ownerView.cash_deposit, 35.25, 'the owner sees how much to collect');
  const id = booking.body.booking.id;
  assert.equal((await owner.request(`/api/bookings/${id}/approve`, { method: 'POST', body: {} })).status, 200);
  const paid = await customer.request(`/api/bookings/${id}/pay`, { method: 'POST', body: { payment_method: 'bank_card' } });
  assert.equal(paid.status, 200, 'a venue with a deposit no longer needs the platform to hold it');
  assert.equal(paid.body.booking.deposit_status, '', 'nothing waits for a deposit decision after the event');
});

test('a customer cancels a paid booking under the owner\'s policy: rental back before the deadline, nothing after it', async (t) => {
  let currentTime = new Date();
  const fixture = await createFixture({ clock: () => currentTime });
  t.after(fixture.close);
  const owner = fixture.client(), customer = fixture.client(), admin = fixture.client();
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await registerBookingCustomer(customer);
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  await owner.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { deposit: 30, cancellation_policy: 'deadline', cancellation_days: 5 } });
  await approveVenueDraft(fixture, owner, venue.id, admin);
  const book = async (date) => {
    const created = await customer.request('/api/bookings', { method: 'POST', body: {
      venue_id: venue.id, date, guests: 10, package: venue.packages[0].name, deposit: 30, cancellation_policy: 'deadline', cancellation_days: 5,
    } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const { id } = created.body.booking;
    await owner.request(`/api/bookings/${id}/approve`, { method: 'POST', body: {} });
    assert.equal((await customer.request(`/api/bookings/${id}/pay`, { method: 'POST', body: { payment_method: 'bank_card' } })).status, 200);
    return fixture.db.prepare('SELECT * FROM bookings WHERE id=?').get(id);
  };
  const earned = async () => (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venue.id).earned;
  const before = await earned();

  const early = await book(futureDate(20));
  const cancelled = await customer.request(`/api/bookings/${early.id}/cancel`, { method: 'POST', body: {} });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.refund_due, early.total, 'the whole rental comes back, and no deposit was taken');
  const row = fixture.db.prepare('SELECT * FROM bookings WHERE id=?').get(early.id);
  assert.deepEqual([row.status, row.refund_status, row.rental_refund], ['cancelled', 'due', early.total]);
  assert.equal((await customer.request(`/api/bookings/${early.id}/cancel`, { method: 'POST', body: {} })).status, 409);
  assert.equal(await earned(), before, 'a returned rental earns the owner nothing');

  const late = await book(futureDate(3));
  const kept = await customer.request(`/api/bookings/${late.id}/cancel`, { method: 'POST', body: {} });
  assert.equal(kept.status, 200);
  assert.equal(kept.body.refund_due, 0);
  const lateRow = fixture.db.prepare('SELECT * FROM bookings WHERE id=?').get(late.id);
  assert.deepEqual([lateRow.status, lateRow.refund_status, lateRow.refund_due], ['cancelled', '', 0]);
  const net = Number((late.total - Number((late.total * late.commission_rate / 100).toFixed(2))).toFixed(2));
  assert.equal(Number((await earned() - before).toFixed(2)), net, 'the owner keeps the rental the policy did not return');

  const started = await book(futureDate(30));
  currentTime = new Date(`${started.date}T18:00:00Z`);
  assert.equal((await customer.request(`/api/bookings/${started.id}/cancel`, { method: 'POST', body: {} })).body.code, 'cancellation_too_late');
});

test('venue details receive system identifiers, admin policies, customer reviews, and monthly availability', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const admin = fixture.client();
  const owner = fixture.client();
  const customer = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await customer.request('/api/auth/demo-login', { method: 'POST', body: { role: 'customer' } });

  const created = await admin.request('/api/venues', {
    method: 'POST',
    body: {
      name: 'قاعة التفاصيل', governorate: 'محافظة مسقط', city: 'مسقط', area: 'العذيبة',
      type: 'قاعة مناسبات', capacity: 180, price: 250, booking_start: '17:00', booking_end: '23:00',
      market_code: 'OM', features: ['دورات مياه', 'مواقف'], license_number: 'LIC-180',
      policies: 'يمنع التدخين داخل القاعة.', change_policy: 'التعديل حسب توفر القاعة.',
      installment_details: 'تواصل مع الإدارة لمعرفة التفاصيل.',
    },
  });
  assert.equal(created.status, 201);
  const venue = created.body.venue;
  assert.match(venue.venue_number, /^ONS-\d{6}$/);
  assert.equal(venue.license_number, 'LIC-180');
  assert.equal(venue.policies, 'يمنع التدخين داخل القاعة.');
  assert.equal(venue.change_policy, 'التعديل حسب توفر القاعة.');
  assert.equal(venue.installment_details, 'تواصل مع الإدارة لمعرفة التفاصيل.');

  const ownerVenue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  const forbiddenOwnerUpdate = await owner.request(`/api/venues/${ownerVenue.id}`, {
    method: 'PATCH', body: { license_number: 'OWNER-EDIT', installment_details: 'عرض غير مصرح' },
  });
  assert.equal(forbiddenOwnerUpdate.status, 403);
  const saved = (await customer.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.equal(saved.venue_number, venue.venue_number);
  assert.equal(saved.license_number, 'LIC-180');

  const customerId = (await customer.request('/api/bootstrap')).body.user.id;
  const reviewDate = futureDate(10);
  fixture.db.prepare(`INSERT INTO bookings
    (id,customer_id,venue_id,date,start,end,guests,package,price,tax,total,currency,status,payment_status,created_at,updated_at)
    VALUES('details-review-booking',?,?,?,'17:00','23:00',80,'الباقة الأساسية',250,0,250,'OMR','confirmed','paid','2026','2026')`)
    .run(customerId, venue.id, reviewDate);
  fixture.db.prepare(`INSERT INTO reviews(booking_id,customer_id,venue_id,rating,criteria,message,created_at)
    VALUES('details-review-booking',?,?,5,'{}','قاعة مرتبة وواسعة.','2026-12-01T10:00:00.000Z')`)
    .run(customerId, venue.id);
  const reviews = await customer.request(`/api/venues/${venue.id}/reviews`);
  assert.equal(reviews.status, 200);
  assert.deepEqual(reviews.body.reviews.map((item) => item.message), ['قاعة مرتبة وواسعة.']);
  assert.equal(Object.hasOwn(reviews.body.reviews[0], 'customer_id'), false);
  assert.equal((await owner.request(`/api/venues/${venue.id}/reviews`)).status, 403);

  const month = reviewDate.slice(0, 7);
  const calendar = await customer.request(`/api/venues/${venue.id}/availability?month=${month}`);
  assert.equal(calendar.status, 200);
  assert.ok(calendar.body.unavailableDates.includes(reviewDate));
});

test('deposit objection requires completion, owner report and admin review without commission or duplicate refunds', async (t) => {
  let currentTime = new Date();
  const fixture = await createFixture({ clock: () => currentTime });
  t.after(fixture.close);
  const owner = fixture.client(), customer = fixture.client(), admin = fixture.client();
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await registerBookingCustomer(customer);
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  await owner.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { deposit: 40 } });
  await approveVenueDraft(fixture, owner, venue.id, admin);
  const date = futureDate(14);
  const created = await customer.request('/api/bookings', {
    method: 'POST', body: { venue_id: venue.id, date, guests: 10, package: venue.packages[0].name, deposit: 40,
      cancellation_policy: 'non_refundable', cancellation_days: 1 },
  });
  assert.equal(created.status, 201);
  const booking = created.body.booking, id = booking.id;
  holdDepositOnPlatform(fixture.db, id);
  assert.equal((await owner.request(`/api/bookings/${id}/approve`, { method: 'POST', body: {} })).status, 200);
  assert.equal((await customer.request(`/api/bookings/${id}/pay`, { method: 'POST', body: { payment_method: 'bank_transfer' } })).body.code, 'deposit_payment_unavailable');
  assert.equal((await customer.request(`/api/bookings/${id}/pay`, { method: 'POST', body: { payment_method: 'bank_card' } })).status, 200);
  assert.equal((await admin.request(`/api/bookings/${id}/refund`, { method: 'POST', body: { reason: 'طلب استرداد' } })).body.code, 'deposit_refund_requires_settlement');
  const initialBalance = (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venue.id).earned;
  const report = { decision: 'object', amount: 15, reason: 'تلف بعض الكراسي' };
  assert.equal((await owner.request(`/api/bookings/${id}/deposit-owner`, { method: 'POST', body: report })).status, 409);
  currentTime = new Date(`${date}T18:59:59Z`);
  assert.equal((await owner.request(`/api/bookings/${id}/deposit-owner`, { method: 'POST', body: report })).status, 409);
  currentTime = new Date(`${date}T19:00:00Z`);
  assert.equal((await customer.request(`/api/bookings/${id}/deposit-owner`, { method: 'POST', body: report })).status, 403);
  assert.equal((await owner.request(`/api/bookings/${id}/deposit-owner`, { method: 'POST', body: { ...report, amount: 41 } })).status, 400);
  assert.equal((await owner.request(`/api/bookings/${id}/deposit-owner`, { method: 'POST', body: report })).status, 200);
  assert.equal((await owner.request(`/api/bookings/${id}/deposit-owner`, { method: 'POST', body: report })).status, 409);
  const rental = booking.total - booking.deposit;
  const net = Number((rental - Number((rental * venue.commission_rate / 100).toFixed(2))).toFixed(2));
  const afterEnd = (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venue.id).earned;
  assert.equal(afterEnd - initialBalance, net);
  assert.equal((await owner.request(`/api/bookings/${id}/deposit-review`, { method: 'POST', body: { amount: 5, reason: 'تقييم الأضرار' } })).status, 403);
  assert.equal((await admin.request(`/api/bookings/${id}/deposit-review`, { method: 'POST', body: { amount: 16, reason: 'تقييم الأضرار' } })).status, 400);
  const review = await admin.request(`/api/bookings/${id}/deposit-review`, { method: 'POST', body: { amount: 10, reason: 'تقييم الأضرار' } });
  assert.equal(review.body.booking.refund_due, 30);
  assert.equal(review.body.booking.damage_awarded, 10);
  const afterReview = (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venue.id).earned;
  assert.equal(afterReview - afterEnd, 10);
  assert.equal((await admin.request(`/api/bookings/${id}/record-refund`, { method: 'POST', body: { reference: 'TEST-001' } })).status, 200);
  assert.equal((await admin.request(`/api/bookings/${id}/record-refund`, { method: 'POST', body: { reference: 'TEST-002' } })).status, 409);
});

test('paid cancellation refunds the entire deposit and applies the snapshotted rental policy', async (t) => {
  let currentTime = new Date();
  const fixture = await createFixture({ clock: () => currentTime });
  t.after(fixture.close);
  const owner = fixture.client(), customer = fixture.client();
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await registerBookingCustomer(customer);
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  await owner.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { deposit: 40, cancellation_policy: 'deadline', cancellation_days: 5 } });
  await approveVenueDraft(fixture, owner, venue.id);
  const date = futureDate(14);
  const created = await customer.request('/api/bookings', { method: 'POST', body: {
    venue_id: venue.id, date, guests: 10, package: venue.packages[0].name, deposit: 40,
    cancellation_policy: 'deadline', cancellation_days: 5,
  } });
  const booking = created.body.booking, id = booking.id;
  holdDepositOnPlatform(fixture.db, id);
  await owner.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { cancellation_policy: 'non_refundable' } });
  await approveVenueDraft(fixture, owner, venue.id);
  await owner.request(`/api/bookings/${id}/approve`, { method: 'POST', body: {} });
  await customer.request(`/api/bookings/${id}/pay`, { method: 'POST', body: { payment_method: 'bank_card' } });
  currentTime = new Date(`${futureDate(10)}T08:00:00Z`);
  assert.equal((await customer.request(`/api/bookings/${id}/cancel`, { method: 'POST', body: {} })).status, 200);
  const cancelled = (await customer.request('/api/bootstrap')).body.bookings.find((item) => item.id === id);
  assert.equal(cancelled.refund_due, 40);
  assert.equal(cancelled.rental_refund, 0);
  assert.equal(cancelled.cancellation_policy, 'deadline');
  assert.equal(cancelled.refund_status, 'due');
  assert.equal((await customer.request(`/api/bookings/${id}/cancel`, { method: 'POST', body: {} })).status, 409);
});

test('owner approval and deadline cancellation each create a single full simulated refund', async (t) => {
  let currentTime = new Date();
  const fixture = await createFixture({ clock: () => currentTime });
  t.after(fixture.close);
  const owner = fixture.client(), customer = fixture.client(), admin = fixture.client();
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await registerBookingCustomer(customer);
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  await owner.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { deposit: 20, cancellation_policy: 'deadline', cancellation_days: 5 } });
  await approveVenueDraft(fixture, owner, venue.id, admin);
  async function book(date) {
    const result = await customer.request('/api/bookings', { method: 'POST', body: {
      venue_id: venue.id, date, guests: 10, package: venue.packages[0].name, deposit: 20,
      cancellation_policy: 'deadline', cancellation_days: 5,
    } });
    assert.equal(result.status, 201);
    const booking = result.body.booking;
    holdDepositOnPlatform(fixture.db, booking.id);
    await owner.request(`/api/bookings/${booking.id}/approve`, { method: 'POST', body: {} });
    await customer.request(`/api/bookings/${booking.id}/pay`, { method: 'POST', body: { payment_method: 'bank_card' } });
    return fixture.db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id);
  }
  const cancelled = await book(futureDate(15));
  assert.equal((await customer.request(`/api/bookings/${cancelled.id}/cancel`, { method: 'POST', body: {} })).status, 200);
  const cancellation = (await customer.request('/api/bootstrap')).body.bookings.find((item) => item.id === cancelled.id);
  assert.equal(cancellation.refund_due, cancelled.total);
  assert.equal(cancellation.rental_refund, cancelled.total - cancelled.deposit);
  assert.equal((await admin.request(`/api/bookings/${cancelled.id}/record-refund`, { method: 'POST', body: { reference: 'SIM-001' } })).status, 200);
  assert.equal((await admin.request(`/api/bookings/${cancelled.id}/record-refund`, { method: 'POST', body: { reference: 'SIM-001' } })).status, 409);
  const completed = await book(futureDate(16));
  currentTime = new Date(`${completed.date}T19:00:00Z`);
  const approval = await owner.request(`/api/bookings/${completed.id}/deposit-owner`, { method: 'POST', body: { decision: 'approve' } });
  assert.equal(approval.status, 200);
  assert.equal(approval.body.booking.refund_due, 20);
  assert.equal(approval.body.booking.damage_awarded, 0);
  assert.equal((await owner.request(`/api/bookings/${completed.id}/deposit-owner`, { method: 'POST', body: { decision: 'approve' } })).status, 409);
  assert.equal((await admin.request(`/api/bookings/${completed.id}/record-refund`, { method: 'POST', body: { reference: 'SIM-002' } })).status, 200);
});

test('full damage award has no refund and is not subject to commission', async (t) => {
  let currentTime = new Date();
  const fixture = await createFixture({ clock: () => currentTime });
  t.after(fixture.close);
  const owner = fixture.client(), customer = fixture.client(), admin = fixture.client();
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await registerBookingCustomer(customer);
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  await owner.request(`/api/venues/${venue.id}`, { method: 'PATCH', body: { deposit: 25 } });
  await approveVenueDraft(fixture, owner, venue.id, admin);
  const result = await customer.request('/api/bookings', { method: 'POST', body: {
    venue_id: venue.id, date: futureDate(17), guests: 10, package: venue.packages[0].name, deposit: 25,
    cancellation_policy: 'non_refundable', cancellation_days: 1,
  } });
  assert.equal(result.status, 201);
  const booking = result.body.booking;
  holdDepositOnPlatform(fixture.db, booking.id);
  await owner.request(`/api/bookings/${booking.id}/approve`, { method: 'POST', body: {} });
  await customer.request(`/api/bookings/${booking.id}/pay`, { method: 'POST', body: { payment_method: 'bank_card' } });
  currentTime = new Date(`${booking.date}T19:00:00Z`);
  assert.equal((await owner.request(`/api/bookings/${booking.id}/deposit-owner`, {
    method: 'POST', body: { decision: 'object', amount: 25, reason: 'تلف عدد من المقاعد' },
  })).status, 200);
  const before = (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venue.id).earned;
  const reviewed = await admin.request(`/api/bookings/${booking.id}/deposit-review`, {
    method: 'POST', body: { amount: 25, reason: 'اعتماد التلف بالكامل' },
  });
  assert.equal(reviewed.body.booking.refund_due, 0);
  assert.equal(reviewed.body.booking.deposit_status, 'settled');
  assert.equal((await admin.request(`/api/bookings/${booking.id}/record-refund`, {
    method: 'POST', body: { reference: 'SIM-003' },
  })).status, 409);
  const after = (await admin.request('/api/bootstrap')).body.payoutBalances.find((item) => item.venue_id === venue.id).earned;
  assert.equal(after - before, 25);
});

test('reviews require the booking to finish at the venue local exit time', async (t) => {
  let currentTime = new Date('2030-06-01T18:59:59Z');
  const fixture = await createFixture({ clock: () => currentTime });
  t.after(fixture.close);
  const customer = fixture.client(), otherCustomer = fixture.client();
  await customer.request('/api/auth/demo-login', { method: 'POST', body: { role: 'customer' } });
  const other = await otherCustomer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'عميل آخر', email: 'review-other@example.test', password: 'TsbM3qhQfmb0#7q', role: 'customer' },
  });
  assert.equal(other.status, 201);
  const customerData = (await customer.request('/api/bootstrap')).body;
  const venue = customerData.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  const timestamp = new Date().toISOString();
  fixture.db.prepare(`INSERT INTO bookings(id,customer_id,venue_id,date,start,end,guests,package,price,extra,tax,total,currency,commission_rate,status,payment_status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    'review-timing', customerData.user.id, venue.id, '2030-06-01', '17:00', '23:00', 1,
    'test', 100, 0, 5, 105, 'OMR', 10, 'confirmed', 'paid', timestamp, timestamp,
  );
  const criteria = { staff_interaction: 5, facilities_services: 5, cleanliness: 5, location: 5, photo_accuracy: 5, owner_response_time: 5 };
  const path = `/api/venues/${venue.id}/reviews`;
  const payload = { booking_id: 'review-timing', criteria };
  const early = await customer.request('/api/bookings/review-timing/review-eligibility');
  assert.equal(early.status, 409);
  assert.equal(early.body.code, 'review_too_early');
  assert.match(early.body.error, /لا يمكن تقييم القاعة قبل انتهاء/);
  assert.equal((await customer.request(path, { method: 'POST', body: payload })).body.code, 'review_too_early');
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS count FROM reviews WHERE booking_id=?').get('review-timing').count, 0);
  assert.equal((await otherCustomer.request('/api/bookings/review-timing/review-eligibility')).status, 403);
  assert.equal((await otherCustomer.request(path, { method: 'POST', body: payload })).status, 403);
  currentTime = new Date('2030-06-01T19:00:00Z');
  assert.equal((await customer.request('/api/bookings/review-timing/review-eligibility')).status, 200);
  assert.equal((await customer.request(path, { method: 'POST', body: payload })).status, 201);
  assert.equal((await customer.request(path, { method: 'POST', body: payload })).body.code, 'duplicate_review');
  fixture.db.prepare(`INSERT INTO bookings(id,customer_id,venue_id,date,start,end,guests,package,price,extra,tax,total,currency,commission_rate,status,payment_status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    'review-expired', customerData.user.id, venue.id, '2030-06-01', '17:00', '23:00', 1,
    'test', 100, 0, 5, 105, 'OMR', 10, 'confirmed', 'paid', timestamp, timestamp,
  );
  currentTime = new Date('2030-06-06T18:59:59Z');
  assert.equal((await customer.request('/api/bookings/review-expired/review-eligibility')).status, 200);
  currentTime = new Date('2030-06-06T19:00:00Z');
  const expired = await customer.request('/api/bookings/review-expired/review-eligibility');
  assert.equal(expired.status, 409);
  assert.equal(expired.body.code, 'review_expired');
  assert.match(expired.body.error, /خمسة أيام/);
  assert.equal((await customer.request(path, { method: 'POST', body: { ...payload, booking_id: 'review-expired' } })).body.code, 'review_expired');
  assert.equal(fixture.db.prepare('SELECT COUNT(*) AS count FROM reviews WHERE booking_id=?').get('review-expired').count, 0);
});

test('venue date ranges are atomic, owner-scoped and preserve existing availability rules', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const owner = fixture.client();
  const otherOwner = fixture.client();
  const customer = fixture.client();
  const admin = fixture.client();
  const register = (client, email, role) => client.request('/api/auth/register', {
    method: 'POST', body: { name: 'Range test', email, password: 'TscCSNqJ1Btl#7q', role },
  });
  const ownerId = (await register(owner, 'range-owner@example.test', 'owner')).body.user.id;
  await register(otherOwner, 'range-other@example.test', 'owner');
  const customerId = (await register(customer, 'range-customer@example.test', 'customer')).body.user.id;
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);
  fixture.db.prepare(`INSERT INTO venues
    (id,name,city,area,capacity,price,type,market_code,owner_id,status,created_at,updated_at)
    VALUES('range-venue','Range venue','City','Area',100,100,'Hall','OM',?,'active','2020','2020')`).run(ownerId);
  const insertBooking = fixture.db.prepare(`INSERT INTO bookings
    (id,customer_id,venue_id,date,start,end,guests,package,price,tax,total,currency,status,payment_status,created_at,updated_at)
    VALUES(?,?,'range-venue',?,'17:00','22:00',50,'Basic',100,0,100,'OMR',?,'unpaid','2020','2020')`);
  for (const [offset, status] of [[40, 'pending'], [41, 'awaiting_payment'], [42, 'confirmed'], [43, 'cancelled']]) {
    insertBooking.run(`range-${status}`, customerId, futureDate(offset), status);
  }
  const route = '/api/venues/range-venue/unavailable-date-range';
  const put = (client, body) => client.request(route, { method: 'PUT', body });
  assert.equal((await owner.request('/api/venues/range-venue/unavailable-dates', {
    method: 'PUT', body: { date: futureDate(39), blocked: true },
  })).status, 200);
  const conflict = await put(owner, { start: futureDate(39), end: futureDate(43), blocked: true });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code, 'date_range_has_bookings');
  assert.deepEqual(conflict.body.conflictDates, [futureDate(40), futureDate(41), futureDate(42)]);
  assert.deepEqual(fixture.db.prepare("SELECT date FROM venue_unavailable_dates WHERE venue_id='range-venue' ORDER BY date").all().map((row) => row.date), [futureDate(39)]);
  assert.equal((await put(owner, { start: futureDate(43), end: futureDate(43), blocked: true })).body.changed, 1);
  assert.equal((await put(owner, { start: futureDate(43), end: futureDate(43), blocked: false })).body.changed, 1);

  const period = { start: futureDate(44), end: futureDate(46), blocked: true };
  assert.equal((await put(owner, period)).body.changed, 3);
  assert.equal((await put(owner, period)).body.changed, 0);
  assert.ok((await customer.request(`/api/availability?date=${futureDate(45)}`)).body.unavailableVenueIds.includes('range-venue'));
  const venueUnavailableForRange = await customer.request(`/api/availability?from=${futureDate(44)}&to=${futureDate(46)}`);
  assert.ok(venueUnavailableForRange.body.unavailableVenueIds.includes('range-venue'));
  const venueAvailableSomeDay = await customer.request(`/api/availability?from=${futureDate(44)}&to=${futureDate(47)}`);
  assert.ok(!venueAvailableSomeDay.body.unavailableVenueIds.includes('range-venue'));
  assert.equal((await customer.request(`/api/availability?from=${futureDate(44)}`)).status, 400);
  const calendar = await owner.request(`/api/owner/calendar?month=${futureDate(45).slice(0, 7)}`);
  assert.ok(calendar.body.blockedDates.some((item) => item.venue_id === 'range-venue' && item.date === futureDate(45)));
  assert.equal((await put(owner, { ...period, blocked: false })).body.changed, 3);
  assert.ok(!(await customer.request(`/api/availability?date=${futureDate(45)}`)).body.unavailableVenueIds.includes('range-venue'));
  assert.equal((await put(owner, { ...period, blocked: false })).body.changed, 0);
  assert.equal((await put(owner, { start: futureDate(40), end: futureDate(42), blocked: false })).status, 200);
  assert.equal(fixture.db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE venue_id='range-venue'").get().n, 4);

  assert.equal((await put(otherOwner, period)).status, 403);
  assert.equal((await put(customer, period)).status, 403);
  assert.equal((await put(fixture.client(), period)).status, 401);
  assert.equal((await put(admin, { start: futureDate(47), end: futureDate(47), blocked: true })).body.changed, 1);
  assert.equal((await put(admin, { start: futureDate(47), end: futureDate(47), blocked: false })).body.changed, 1);
  for (const invalid of [
    { start: futureDate(46), end: futureDate(44), blocked: true },
    { start: '2040-02-30', end: '2040-03-01', blocked: true },
    { start: muscatDate(), end: futureDate(3), blocked: true },
    { start: futureDate(44), end: futureDate(46), blocked: 'true' },
  ]) assert.equal((await put(owner, invalid)).status, 400);
  const maxRange = { start: futureDate(100), end: futureDate(465), blocked: true };
  assert.equal((await put(owner, maxRange)).body.changed, 366);
  assert.equal((await put(owner, { ...maxRange, end: futureDate(466) })).body.code, 'date_range_too_long');
  assert.equal((await put(owner, { ...maxRange, blocked: false })).body.changed, 366);
  fixture.db.prepare("INSERT INTO venue_unavailable_dates(venue_id,date,created_at) VALUES('range-venue','2020-01-01','2020')").run();
  assert.equal((await put(owner, { start: '2020-01-01', end: '2020-01-01', blocked: false })).body.changed, 1);
});

test('owner calendar returns all monthly active bookings and blocked dates only for the owner', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const owner = fixture.client();
  const otherOwner = fixture.client();
  const customer = fixture.client();
  const admin = fixture.client();
  const register = (client, email, role) => client.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Calendar test', email, password: 'TshJhYsgXfey#7q', role },
  });
  const ownerId = (await register(owner, 'calendar-owner@example.test', 'owner')).body.user.id;
  const otherId = (await register(otherOwner, 'calendar-other@example.test', 'owner')).body.user.id;
  const customerId = (await register(customer, 'calendar-customer@example.test', 'customer')).body.user.id;
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);

  const venueInsert = fixture.db.prepare(`INSERT INTO venues
    (id,name,city,area,capacity,price,type,market_code,owner_id,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
  const bookingInsert = fixture.db.prepare(`INSERT INTO bookings
    (id,customer_id,venue_id,date,start,end,guests,package,price,tax,total,currency,status,payment_status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  fixture.db.exec('BEGIN');
  for (let i = 0; i < 302; i++) {
    const id = `calendar-venue-${i}`;
    venueInsert.run(id, `Venue ${i}`, 'City', 'Area', 100, 100, 'Hall', 'OM', ownerId, 'active', '2020', '2020');
    bookingInsert.run(`calendar-booking-${i}`, customerId, id, '2040-06-15', '17:00', '22:00', 50, 'Basic', 100, 0, 100, 'OMR',
      ['pending', 'awaiting_payment', 'confirmed'][i % 3], i % 3 === 2 ? 'paid' : 'unpaid', String(i).padStart(6, '0'), '2020');
  }
  venueInsert.run('calendar-other-venue', 'Other venue', 'City', 'Area', 100, 100, 'Hall', 'OM', otherId, 'active', '2020', '2020');
  bookingInsert.run('calendar-other-booking', customerId, 'calendar-other-venue', '2040-06-15', '17:00', '22:00', 50, 'Basic', 100, 0, 100, 'OMR', 'confirmed', 'paid', '2020', '2020');
  bookingInsert.run('calendar-cancelled', customerId, 'calendar-venue-0', '2040-06-16', '17:00', '22:00', 50, 'Basic', 100, 0, 100, 'OMR', 'cancelled', 'unpaid', '2020', '2020');
  bookingInsert.run('calendar-next-month', customerId, 'calendar-venue-0', '2040-07-01', '17:00', '22:00', 50, 'Basic', 100, 0, 100, 'OMR', 'pending', 'unpaid', '2020', '2020');
  fixture.db.prepare('INSERT INTO venue_unavailable_dates(venue_id,date,created_at) VALUES(?,?,?)').run('calendar-venue-0', '2040-06-20', '2020');
  fixture.db.prepare('INSERT INTO venue_unavailable_dates(venue_id,date,created_at) VALUES(?,?,?)').run('calendar-other-venue', '2040-06-21', '2020');
  fixture.db.exec('COMMIT');

  const result = await owner.request('/api/owner/calendar?month=2040-06');
  assert.equal(result.status, 200);
  assert.equal(result.body.bookings.length, 302);
  assert.equal(result.body.bookings.find((item) => item.id === 'calendar-booking-0').venue, 'Venue 0');
  assert.deepEqual(result.body.blockedDates, [{ date: '2040-06-20', reason: '', note: '', venue_id: 'calendar-venue-0', venue: 'Venue 0' }]);
  assert.equal((await owner.request('/api/bootstrap')).body.bookings.some((item) => item.id === 'calendar-booking-0'), false);
  const other = await otherOwner.request('/api/owner/calendar?month=2040-06');
  assert.deepEqual(other.body.bookings.map((item) => item.id), ['calendar-other-booking']);
  assert.deepEqual(other.body.blockedDates.map((item) => item.venue_id), ['calendar-other-venue']);
  assert.equal((await customer.request('/api/owner/calendar?month=2040-06')).status, 403);
  assert.equal((await admin.request('/api/owner/calendar?month=2040-06')).status, 403);
  assert.equal((await fixture.client().request('/api/owner/calendar?month=2040-06')).status, 401);
  for (const month of ['', '2040-00', '2040-13', '2040-6', 'invalid']) {
    assert.equal((await owner.request(`/api/owner/calendar?month=${month}`)).status, 400);
  }
  assert.deepEqual((await owner.request('/api/owner/calendar?month=2040-07')).body.bookings.map((item) => item.id), ['calendar-next-month']);

  const report = await owner.request('/api/owner/report?start=2040-06-01&end=2040-06-30');
  assert.equal(report.status, 200);
  assert.deepEqual(report.body.counts, { total: 303, pending: 101, confirmed_paid: 100 });
  assert.deepEqual(report.body.currencies, [{ currency: 'OMR', count: 100, gross: 10000, commission: 1000, estimated_net: 9000 }]);
  assert.equal(report.body.bookings.length, 50);
  const lastPage = await owner.request('/api/owner/report?start=2040-06-01&end=2040-06-30&page=7');
  assert.equal(lastPage.body.bookings.length, 3);
  assert.ok(lastPage.body.bookings.some((item) => item.id === 'calendar-booking-0'));
  const filtered = await owner.request('/api/owner/report?start=2040-06-01&end=2040-06-30&venue_id=calendar-venue-0');
  assert.deepEqual(filtered.body.counts, { total: 2, pending: 1, confirmed_paid: 0 });
  assert.deepEqual(filtered.body.currencies, []);
  assert.equal((await owner.request('/api/owner/report?venue_id=calendar-other-venue')).status, 404);
  assert.equal((await otherOwner.request('/api/owner/report')).body.counts.total, 1);
  assert.equal((await customer.request('/api/owner/report')).status, 403);
  assert.equal((await admin.request('/api/owner/report')).status, 403);
  assert.equal((await fixture.client().request('/api/owner/report')).status, 401);
  for (const query of ['start=2040-02-30', 'start=2040-07-01&end=2040-06-01', 'page=0', 'page=1.5']) {
    assert.equal((await owner.request(`/api/owner/report?${query}`)).status, 400);
  }
  fixture.db.prepare("INSERT INTO markets(code,name,currency_code,symbol,tax,time_zone,cities,active) VALUES('US','Test','USD','$',0,'UTC','[]',1)").run();
  venueInsert.run('calendar-us-venue', 'US venue', 'City', 'Area', 100, 100, 'Hall', 'US', ownerId, 'active', '2020', '2020');
  bookingInsert.run('calendar-us-booking', customerId, 'calendar-us-venue', '2040-06-15', '17:00', '22:00', 50, 'Basic', 100, 0, 100, 'USD', 'confirmed', 'paid', '2020', '2020');
  const multiCurrency = await owner.request('/api/owner/report?start=2040-06-01&end=2040-06-30');
  assert.deepEqual(multiCurrency.body.currencies.map((item) => [item.currency, item.gross]), [['OMR', 10000], ['USD', 100]]);
  fixture.db.prepare("UPDATE bookings SET deposit=20,rental_refund=10,damage_awarded=5,commission_rate=20 WHERE id='calendar-booking-2'").run();
  const withDeposit = await owner.request('/api/owner/report?start=2040-06-01&end=2040-06-30&venue_id=calendar-venue-2');
  assert.deepEqual(withDeposit.body.currencies, [{ currency: 'OMR', count: 1, gross: 100, commission: 14, estimated_net: 61 }]);

  fixture.db.prepare("UPDATE bookings SET payment_method='bank_transfer',payment_review_status='pending_review' WHERE id='calendar-booking-1'").run();
  const allBookings = await owner.request('/api/owner/bookings');
  assert.equal(allBookings.status, 200);
  assert.equal(allBookings.body.total, 305);
  assert.equal(allBookings.body.actionCount, 103);
  assert.equal(allBookings.body.bookings.length, 50);
  assert.equal((await owner.request('/api/bootstrap')).body.counts.owner_open_bookings, 203);
  const lastBookings = await owner.request('/api/owner/bookings?page=99');
  assert.equal(lastBookings.body.page, 7);
  assert.ok(lastBookings.body.bookings.some((item) => item.id === 'calendar-booking-0'));
  const actionBookings = await owner.request('/api/owner/bookings?status=action_required');
  assert.equal(actionBookings.body.total, 103);
  assert.equal(actionBookings.body.actionCount, 103);
  assert.equal((await owner.request('/api/owner/bookings?status=pending')).body.total, 102);
  const searchOld = await owner.request('/api/owner/bookings?search=CALENDAR-BOOKING-0&status=pending');
  assert.deepEqual(searchOld.body.bookings.map((item) => item.id), ['calendar-booking-0']);
  assert.deepEqual((await owner.request('/api/owner/bookings?search=calendar-other-booking')).body.bookings, []);
  fixture.db.prepare("UPDATE venues SET name='ÉVÉNEMENT %_' WHERE id='calendar-venue-0'").run();
  const unicodeSearch = await owner.request(`/api/owner/bookings?search=${encodeURIComponent('événement %_')}`);
  assert.deepEqual(unicodeSearch.body.bookings.map((item) => item.id).sort(), ['calendar-booking-0', 'calendar-cancelled', 'calendar-next-month']);
  assert.equal((await owner.request('/api/owner/bookings?search=%25missing')).body.total, 0);
  assert.equal((await customer.request('/api/owner/bookings')).status, 403);
  assert.equal((await admin.request('/api/owner/bookings')).status, 403);
  assert.equal((await fixture.client().request('/api/owner/bookings')).status, 401);
  for (const query of ['status=unknown', 'page=0', `search=${'a'.repeat(121)}`]) {
    assert.equal((await owner.request(`/api/owner/bookings?${query}`)).status, 400);
  }
  assert.equal((await owner.request('/api/bookings/calendar-booking-0/approve', { method: 'POST', body: {} })).status, 200);
  assert.equal((await owner.request('/api/owner/bookings?search=calendar-booking-0')).body.bookings[0].status, 'awaiting_payment');
});

test('booking availability, approval, and payment are enforced transactionally by the server', async (t) => {
  let currentTime = new Date();
  const fixture = await createFixture({ clock: () => currentTime });
  t.after(fixture.close);

  const admin = fixture.client();
  assert.equal((await admin.request('/api/admin/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })).status, 200);

  const owner = fixture.client();
  const ownerSignup = await owner.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'خالد الرواحي', email: 'owner@example.test', password: 'TsDiOkS8XvqN#7q', role: 'owner' },
  });
  assert.equal(ownerSignup.status, 201);
  const ownerBootstrap = await owner.request('/api/bootstrap');
  assert.equal(ownerBootstrap.status, 200);
  assert.equal(Object.hasOwn(ownerBootstrap.body, 'subscriptions'), false);

  const invalidLocation = await owner.request('/api/venues', {
    method: 'POST',
    body: {
      name: 'قاعة موقعها غير صحيح',
      governorate: 'محافظة مسقط',
      city: 'صلالة',
      area: 'الوسط',
      capacity: 100,
      price: 200,
      type: 'قاعة مناسبات',
      market_code: 'OM',
    },
  });
  assert.equal(invalidLocation.status, 400);

  const newVenue = await owner.request('/api/venues', {
    method: 'POST',
    body: {
      name: 'قاعة الميناء',
      governorate: 'محافظة ظفار',
      city: 'صلالة',
      area: 'العذيبة',
      capacity: 200,
      price: 250,
      booking_start: '17:00',
      booking_end: '22:00',
      type: 'قاعة مناسبات',
      features: ['مواقف', 'ضيافة'],
      packages: [
        { name: 'الباقة الأساسية', price: 250, includes: ['استخدام القاعة'] },
        { name: 'الباقة الذهبية', price: 400, includes: ['استخدام القاعة', 'تنسيق الطاولات', 'ضيافة أساسية'] },
        { name: 'الباقة الملكية', price: 650, includes: ['استخدام القاعة', 'تنسيق فاخر', 'منسق مناسبة'] },
      ],
      market_code: 'OM',
      latitude: 17.0151,
      longitude: 54.0924,
      offer_title: 'عرض الافتتاح',
      offer_description: 'خصم للحجوزات المبكرة.',
      offer_expires_at: futureDate(20),
      bank_name: 'بنك مسقط',
      bank_account_name: 'مالك القاعة التجريبي',
      bank_iban: 'OM12TEST000000000000000002',
    },
  });
  assert.equal(newVenue.status, 201);
  const venueId = newVenue.body.venue.id;
  assert.equal(newVenue.body.venue.governorate, 'محافظة ظفار');
  assert.equal(newVenue.body.venue.city, 'صلالة');
  assert.equal(newVenue.body.venue.status, 'review');
  assert.equal(newVenue.body.venue.is_featured, false);
  assert.equal(newVenue.body.venue.offer_title, 'عرض الافتتاح');
  assert.equal(newVenue.body.venue.latitude, 17.0151);
  assert.equal(newVenue.body.venue.longitude, 54.0924);
  assert.equal(newVenue.body.venue.commission_rate, 10);
  assert.equal(newVenue.body.venue.booking_start, '17:00');
  assert.equal(newVenue.body.venue.booking_end, '22:00');
  assert.equal((await owner.request(`/api/venues/${venueId}`, {
    method: 'PATCH',
    body: { booking_start: '23:00', booking_end: '17:00' },
  })).status, 400);

  const commission = await admin.request(`/api/venues/${venueId}/commission`, {
    method: 'PATCH',
    body: { commission_rate: 12.5 },
  });
  assert.equal(commission.status, 200);
  assert.equal(commission.body.venue.commission_rate, 12.5);
  const unauthorizedCommission = await owner.request(`/api/venues/${venueId}/commission`, {
    method: 'PATCH',
    body: { commission_rate: 15 },
  });
  assert.equal(unauthorizedCommission.status, 403);
  const invalidCommission = await admin.request(`/api/venues/${venueId}/commission`, {
    method: 'PATCH',
    body: { commission_rate: 100.1 },
  });
  assert.equal(invalidCommission.status, 400);

  const ownerFeaturedVenue = await owner.request(`/api/venues/${newVenue.body.venue.id}`, {
    method: 'PATCH',
    body: { is_featured: true },
  });
  assert.equal(ownerFeaturedVenue.status, 403);

  const invalidCoordinates = await owner.request(`/api/venues/${newVenue.body.venue.id}`, {
    method: 'PATCH',
    body: { latitude: 91, longitude: 54 },
  });
  assert.equal(invalidCoordinates.status, 400);

  const adminApproval = await admin.request(`/api/venues/${venueId}`, {
    method: 'PATCH',
    body: { status: 'active' },
  });
  assert.equal(adminApproval.status, 200);
  const adminVenues = (await admin.request('/api/bootstrap')).body.venues;
  const adminVenue = adminVenues.find((venue) => venue.id === venueId);
  assert.equal(adminVenue.commission_rate, 12.5);
  assert.equal(adminVenues.find((venue) => venue.id !== venueId).commission_rate, 10);

  const ownerAd = await owner.request('/api/ads', {
    method: 'POST',
    body: {
      venue_id: venueId,
      title: 'إعلان من المالك',
      placement: 'search_top',
      starts_on: muscatDate(),
      ends_on: muscatDate(10),
    },
  });
  assert.equal(ownerAd.status, 403);
  const createdAd = await admin.request('/api/ads', {
    method: 'POST',
    body: {
      venue_id: venueId,
      title: 'قاعة الميناء المميزة',
      description: 'مساحة مناسبة للمناسبات العائلية.',
      placement: 'search_inline',
      starts_on: muscatDate(),
      ends_on: muscatDate(10),
    },
  });
  assert.equal(createdAd.status, 201);
  assert.equal(createdAd.body.ad.venue_id, venueId);
  assert.equal(createdAd.body.ad.placement, 'search_inline');
  const adminAdData = await admin.request('/api/bootstrap');
  assert.equal(adminAdData.body.ads[0].id, createdAd.body.ad.id);

  const customer = fixture.client();
  assert.equal((await customer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'ليان البوسعيدية', email: 'customer@example.test', password: 'TseHJ1ljzzn7#7q', role: 'customer' },
  })).status, 201);
  const customerAds = await customer.request('/api/bootstrap');
  assert.equal(customerAds.body.ads.length, 1);
  assert.equal(customerAds.body.ads[0].title, 'قاعة الميناء المميزة');
  assert.equal((await admin.request(`/api/ads/${createdAd.body.ad.id}`, {
    method: 'PATCH',
    body: { status: 'paused' },
  })).status, 200);
  assert.equal((await customer.request('/api/bootstrap')).body.ads.length, 0);

  const approximateVenue = (await customer.request('/api/bootstrap')).body.venues.find((venue) => venue.id === venueId);
  assert.equal(approximateVenue.latitude, null);
  assert.equal(approximateVenue.longitude, null);
  assert.equal(approximateVenue.area, '');
  assert.equal(approximateVenue.price, 250);
  assert.equal(approximateVenue.booking_start, '17:00');
  assert.equal(approximateVenue.booking_end, '22:00');
  assert.equal(Object.hasOwn(approximateVenue, 'commission_rate'), false);
  assert.deepEqual(approximateVenue.packages[1].includes, ['استخدام القاعة', 'تنسيق الطاولات', 'ضيافة أساسية']);

  const request = {
    venue_id: venueId,
    date: futureDate(),
    start: '17:00',
    end: '22:00',
    guests: 120,
    package: 'الباقة الذهبية',
    note: 'حفل عائلي',
  };
  const ownerVenueBeforeBooking = (await owner.request('/api/bootstrap')).body.venues.find((venue) => venue.id === venueId);
  assert.equal(ownerVenueBeforeBooking.commission_rate, 12.5);
  assert.deepEqual(ownerVenueBeforeBooking.blocked_dates, []);

  const manuallyBlockedDate = futureDate(8);
  const blockDate = await owner.request(`/api/venues/${venueId}/unavailable-dates`, {
    method: 'PUT',
    body: { date: manuallyBlockedDate, blocked: true },
  });
  assert.equal(blockDate.status, 200);
  const blockedAvailability = await customer.request(`/api/availability?date=${manuallyBlockedDate}`);
  assert.ok(blockedAvailability.body.unavailableVenueIds.includes(venueId));
  const blockedCalendar = await customer.request(`/api/venues/${venueId}/availability?month=${manuallyBlockedDate.slice(0, 7)}`);
  assert.equal(blockedCalendar.status, 200);
  assert.ok(blockedCalendar.body.unavailableDates.includes(manuallyBlockedDate));
  const exactBlockedDate = await customer.request(`/api/venues/${venueId}/availability?date=${manuallyBlockedDate}`);
  assert.equal(exactBlockedDate.status, 200);
  assert.equal(exactBlockedDate.body.available, false);
  assert.equal((await customer.request(`/api/venues/${venueId}/availability?month=2026-99`)).status, 400);
  const blockedBooking = await customer.request('/api/bookings', {
    method: 'POST',
    body: { ...request, date: manuallyBlockedDate },
  });
  assert.equal(blockedBooking.status, 409);
  assert.equal(blockedBooking.body.code, 'date_unavailable');
  assert.ok((await owner.request('/api/bootstrap')).body.venues.find((venue) => venue.id === venueId).blocked_dates.includes(manuallyBlockedDate));
  assert.equal((await owner.request(`/api/venues/${venueId}/unavailable-dates`, {
    method: 'PUT',
    body: { date: manuallyBlockedDate, blocked: false },
  })).status, 200);

  const firstBooking = await customer.request('/api/bookings', { method: 'POST', body: request });
  assert.equal(firstBooking.status, 201);
  assert.equal(firstBooking.body.booking.start, '17:00');
  assert.equal(firstBooking.body.booking.end, '22:00');
  const tamperedBooking = await customer.request('/api/bookings', {
    method: 'POST',
    body: { ...request, date: futureDate(9), start: '18:00' },
  });
  assert.equal(tamperedBooking.status, 409);
  assert.equal(tamperedBooking.body.code, 'booking_time_changed');
  assert.equal((await customer.request(`/api/venues/${venueId}`, {
    method: 'PATCH',
    body: { booking_start: '18:00' },
  })).status, 403);
  assert.equal(firstBooking.body.booking.status, 'pending');
  assert.equal(Object.hasOwn(firstBooking.body.booking, 'commission_rate'), false);
  const bookedCalendar = await customer.request(`/api/venues/${venueId}/availability?month=${request.date.slice(0, 7)}`);
  assert.ok(bookedCalendar.body.unavailableDates.includes(request.date));
  assert.equal((await owner.request(`/api/venues/${venueId}/unavailable-dates`, {
    method: 'PUT',
    body: { date: request.date, blocked: true },
  })).status, 409);
  assert.equal(firstBooking.body.booking.price, 400);
  assert.equal(firstBooking.body.booking.payment_status, 'unpaid');
  const bookingId = firstBooking.body.booking.id;
  const dateAvailability = await customer.request(`/api/availability?date=${request.date}`);
  assert.equal(dateAvailability.status, 200);
  assert.ok(dateAvailability.body.unavailableVenueIds.includes(venueId));
  assert.equal((await customer.request('/api/availability?date=2026-02-31')).status, 400);

  const duplicateSlot = await customer.request('/api/bookings', { method: 'POST', body: request });
  assert.equal(duplicateSlot.status, 409);

  const paymentTooEarly = await customer.request(`/api/bookings/${bookingId}/pay`, { method: 'POST' });
  assert.equal(paymentTooEarly.status, 409);
  // A venue's bank account reaches a customer only once their booking there waits for payment.
  const pendingVenue = (await customer.request('/api/bootstrap')).body.venues.find((venue) => venue.id === venueId);
  for (const field of ['bank_name', 'bank_account_name', 'bank_iban']) assert.equal(Object.hasOwn(pendingVenue, field), false);
  const stranger = fixture.client();
  assert.equal((await stranger.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'عميل آخر', email: 'stranger@example.test', password: 'TsAD3UUisafD#7q', role: 'customer' },
  })).status, 201);

  const approved = await owner.request(`/api/bookings/${bookingId}/approve`, { method: 'POST' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.booking.status, 'awaiting_payment');
  const awaitingPaymentVenue = (await customer.request('/api/bootstrap')).body.venues.find((venue) => venue.id === venueId);
  assert.equal(awaitingPaymentVenue.bank_iban, 'OM12TEST000000000000000002');
  const strangerVenue = (await stranger.request('/api/bootstrap')).body.venues.find((venue) => venue.id === venueId);
  assert.ok(strangerVenue);
  for (const field of ['bank_name', 'bank_account_name', 'bank_iban']) assert.equal(Object.hasOwn(strangerVenue, field), false);
  assert.equal(awaitingPaymentVenue.latitude, null);
  assert.equal(awaitingPaymentVenue.area, '');
  const ownerBookings = (await owner.request('/api/bootstrap')).body.bookings;
  assert.equal(ownerBookings.length, 1);
  assert.equal(ownerBookings[0].commission_rate, 12.5);
  assert.equal(Object.hasOwn(ownerBookings[0], 'customer_phone'), false);
  assert.equal(Object.hasOwn(ownerBookings[0], 'phone'), false);

  const invalidMethod = await customer.request(`/api/bookings/${bookingId}/pay`, { method: 'POST', body: { payment_method: 'cash' } });
  assert.equal(invalidMethod.status, 400);
  const missingReceipt = await customer.request(`/api/bookings/${bookingId}/pay`, { method: 'POST', body: { payment_method: 'bank_transfer' } });
  assert.equal(missingReceipt.status, 400);
  const paid = await customer.request(`/api/bookings/${bookingId}/pay`, {
    method: 'POST',
    body: {
      payment_method: 'bank_transfer',
      receipt_data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==',
    },
  });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.payment_mode, 'محاكاة الدفع المحلية');
  assert.equal(paid.body.booking.status, 'awaiting_payment');
  assert.equal(paid.body.booking.payment_status, 'unpaid');
  assert.equal(paid.body.booking.payment_review_status, 'pending_review');
  assert.equal(paid.body.booking.payment_method, 'bank_transfer');
  assert.match(paid.body.booking.payment_receipt, /^\/media\/[a-f0-9]{40}\.png$/);
  // Transfer receipts open only for the customer, the venue's owner and the administrator.
  const firstReceipt = paid.body.booking.payment_receipt;
  const receiptStatus = async (client) => (await client.download(firstReceipt)).status;
  assert.equal((await fetch(`${fixture.baseUrl}${firstReceipt}`)).status, 404);
  assert.equal(await receiptStatus(stranger), 404);
  assert.equal(await receiptStatus(customer), 200);
  assert.equal(await receiptStatus(owner), 200);
  assert.equal(await receiptStatus(admin), 200);
  const receiptResponse = await customer.download(firstReceipt);
  assert.equal(receiptResponse.headers.get('cache-control'), 'private, no-store');
  const wrongReceipt = await owner.request(`/api/bookings/${bookingId}/reject-payment`, {
    method: 'POST',
    body: { reason: 'المبلغ الظاهر في الإيصال لا يطابق إجمالي الحجز.' },
  });
  assert.equal(wrongReceipt.status, 200);
  assert.equal(wrongReceipt.body.booking.payment_review_status, 'rejected');
  const correctedReceipt = await customer.request(`/api/bookings/${bookingId}/pay`, {
    method: 'POST',
    body: {
      payment_method: 'bank_transfer',
      receipt_data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==',
    },
  });
  assert.equal(correctedReceipt.status, 200);
  assert.equal(correctedReceipt.body.booking.payment_review_status, 'pending_review');
  const verifiedReceipt = await owner.request(`/api/bookings/${bookingId}/verify-payment`, { method: 'POST' });
  assert.equal(verifiedReceipt.status, 200);
  assert.equal(verifiedReceipt.body.booking.status, 'confirmed');
  assert.equal(verifiedReceipt.body.booking.payment_status, 'paid');
  assert.equal(verifiedReceipt.body.booking.payment_review_status, 'approved');
  // A receipt replaced by a later upload stays private.
  assert.notEqual(correctedReceipt.body.booking.payment_receipt, firstReceipt);
  assert.equal((await fetch(`${fixture.baseUrl}${firstReceipt}`)).status, 404);
  assert.equal((await fetch(`${fixture.baseUrl}${correctedReceipt.body.booking.payment_receipt}`)).status, 404);
  assert.equal(await receiptStatus(customer), 200);
  assert.match(verifiedReceipt.body.booking.provider_reference, /^TST-/);

  const duplicatePayment = await customer.request(`/api/bookings/${bookingId}/pay`, { method: 'POST', body: { payment_method: 'bank_card' } });
  assert.equal(duplicatePayment.status, 409);

  const reviewCriteria = {
    staff_interaction: 5,
    facilities_services: 4,
    cleanliness: 3,
    location: 2,
    photo_accuracy: 1,
    owner_response_time: 5,
  };
  const incompleteFeedback = await customer.request(`/api/venues/${venueId}/reviews`, {
    method: 'POST',
    body: { booking_id: bookingId, criteria: { staff_interaction: 5 } },
  });
  assert.equal(incompleteFeedback.status, 400);
  currentTime = new Date(`${request.date}T18:00:00Z`);
  const feedback = await customer.request(`/api/venues/${venueId}/reviews`, {
    method: 'POST',
    body: { booking_id: bookingId, criteria: reviewCriteria, message: 'خدمة جميلة' },
  });
  assert.equal(feedback.status, 201);
  const ownerReview = (await owner.request('/api/bootstrap')).body.bookings.find((booking) => booking.id === bookingId);
  assert.deepEqual(ownerReview.review_criteria, reviewCriteria);
  assert.equal(ownerReview.rating, 3);
  assert.equal(ownerReview.review, 'خدمة جميلة');
  const duplicateReview = await customer.request(`/api/venues/${venueId}/reviews`, {
    method: 'POST',
    body: { booking_id: bookingId, criteria: reviewCriteria, message: 'محاولة ثانية' },
  });
  assert.equal(duplicateReview.status, 409);

  const support = await customer.request(`/api/bookings/${bookingId}/support`, {
    method: 'POST',
    body: { message: 'أرجو مساعدتي في تأكيد الخدمات الإضافية.' },
  });
  assert.equal(support.status, 201);
  assert.equal((await owner.request(`/api/support/${support.body.id}/resolve`, { method: 'POST' })).status, 403);
  assert.equal((await admin.request(`/api/support/${support.body.id}/resolve`, { method: 'POST' })).status, 200);

  const customerData = await customer.request('/api/bootstrap');
  assert.equal(customerData.body.bookings.length, 1);
  assert.equal(customerData.body.bookings[0].status, 'confirmed');
  assert.equal(Object.hasOwn(customerData.body.bookings[0], 'commission_rate'), false);
  assert.equal(customerData.body.bookings[0].area, 'العذيبة');
  assert.deepEqual(customerData.body.bookings[0].review_criteria, reviewCriteria);
  const confirmedVenue = customerData.body.venues.find((venue) => venue.id === venueId);
  assert.equal(confirmedVenue.latitude, 17.0151);
  assert.equal(confirmedVenue.longitude, 54.0924);
  assert.equal(confirmedVenue.area, 'العذيبة');
  assert.equal(confirmedVenue.rating, 3);
  assert.equal(customerData.body.supportTickets[0].status, 'resolved');
  assert.ok(customerData.body.notifications.some((notification) => notification.title.includes('وافق')));

  const image = await owner.request(`/api/venues/${venueId}/image`, {
    method: 'POST',
    body: { data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==' },
  });
  assert.equal(image.status, 201);
  assert.match(image.body.image, /^\/media\/[a-f0-9]{40}\.png$/);

  const originalPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==', 'base64');
  const largePng = Buffer.concat([originalPng, Buffer.alloc(2.5 * 1024 * 1024)]);
  const largeImage = await owner.request(`/api/venues/${venueId}/image`, {
    method: 'POST',
    body: { data_url: `data:image/png;base64,${largePng.toString('base64')}` },
  });
  assert.equal(largeImage.status, 201);
  const uploadedImage = await owner.download(largeImage.body.image);
  assert.equal(Number(uploadedImage.headers.get('content-length')), largePng.length);

  const galleryImage = await owner.request(`/api/venues/${venueId}/media`, {
    method: 'POST',
    body: {
      name: 'hall-photo.png',
      kind: 'image',
      data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==',
    },
  });
  assert.equal(galleryImage.status, 201);
  assert.equal(galleryImage.body.media.kind, 'image');
  const brochure = await owner.request(`/api/venues/${venueId}/media`, {
    method: 'POST',
    body: {
      name: 'brochure.pdf',
      kind: 'attachment',
      data_url: `data:application/pdf;base64,${Buffer.from('%PDF-1.4\nsample brochure').toString('base64')}`,
    },
  });
  assert.equal(brochure.status, 201);
  assert.equal(brochure.body.media.name, 'brochure.pdf');
  assert.equal(brochure.body.media.kind, 'attachment');
  const municipalLicense = await owner.request(`/api/venues/${venueId}/media`, {
    method: 'POST',
    body: {
      name: 'municipal-license.pdf',
      kind: 'attachment',
      data_url: `data:application/pdf;base64,${Buffer.from('%PDF-1.4\nmunicipal license').toString('base64')}`,
    },
  });
  assert.equal(municipalLicense.status, 201);
  await approveVenueDraft(fixture, owner, venueId, admin);
  fixture.db.prepare('DELETE FROM venue_media WHERE venue_id=? AND kind=?').run(venueId, 'image');
  const insertMedia = fixture.db.prepare(`INSERT INTO venue_media(id,venue_id,name,path,mime_type,size,kind,created_at)
    VALUES(?,?,?,?,?,?,?,?)`);
  insertMedia.run('gallery-hall-photo', venueId, 'hall-photo.png', '/media/hall-photo.png', 'image/png', 10, 'image', new Date().toISOString());
  for (let index = 0; index < 28; index += 1) {
    insertMedia.run(`limit-image-${index}`, venueId, `photo-${index}.png`, `/media/photo-${index}.png`, 'image/png', 10, 'image', new Date().toISOString());
  }
  const thirtyImages = await owner.request(`/api/venues/${venueId}/media`, {
    method: 'POST',
    body: {
      name: 'photo-30.png',
      kind: 'image',
      data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==',
    },
  });
  assert.equal(thirtyImages.status, 201);
  await approveVenueDraft(fixture, owner, venueId, admin);
  const brochureFile = await fetch(`${fixture.baseUrl}${brochure.body.media.path}`);
  assert.equal(brochureFile.status, 404);
  const updatedVenue = (await customer.request('/api/bootstrap')).body.venues.find((venue) => venue.id === venueId);
  assert.equal(updatedVenue.media.some((item) => item.kind === 'attachment'), false);
  assert.ok(updatedVenue.media.some((item) => item.name === 'hall-photo.png' && item.kind === 'image'));

  const inaccessibleHall = await customer.request(`/api/venues/${venueId}/favorite`, { method: 'POST' });
  assert.equal(inaccessibleHall.status, 200);
  assert.ok((await customer.request('/api/bootstrap')).body.favorites.includes(venueId));
});

test('published venue edits are isolated until the reviewed revision is approved', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const owner = fixture.client(), admin = fixture.client(), customer = fixture.client();
  assert.equal((await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } })).status, 200);
  assert.equal((await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })).status, 200);
  await registerBookingCustomer(customer);
  assert.equal((await admin.request('/api/admin/settings', { method: 'PUT', body: { auto_approve_venues: true } })).status, 200);
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  const route = `/api/venues/${venue.id}`;
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==';
  const oldCover = await admin.request(`${route}/image`, { method: 'POST', body: { data_url: png } });
  assert.equal(oldCover.status, 201);
  const oldImage = await admin.request(`${route}/media`, { method: 'POST', body: { kind: 'image', name: 'old.png', data_url: png } });
  assert.equal(oldImage.status, 201);
  const changed = await owner.request(route, { method: 'PATCH', body: { name: 'قاعة جديدة', deposit: 35, latitude: 23.2, longitude: 58.2 } });
  assert.equal(changed.status, 200);
  assert.equal((await owner.request(`${route}/image`, { method: 'DELETE', body: { image_path: oldCover.body.image } })).status, 200);
  const removed = await owner.request(`${route}/media/${oldImage.body.media.id}`, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  const upload = await owner.request(`${route}/media`, { method: 'POST', body: { kind: 'image', name: 'new.png', data_url: png } });
  assert.equal(upload.status, 201);
  const license = await owner.request(`${route}/media`, { method: 'POST', body: {
    kind: 'attachment', name: 'new-license.pdf', data_url: `data:application/pdf;base64,${Buffer.from('%PDF-1.4\nlicense').toString('base64')}`,
  } });
  assert.equal(license.status, 201);
  assert.equal((await fetch(`${fixture.baseUrl}${upload.body.media.path}`)).status, 404);
  assert.equal((await fetch(`${fixture.baseUrl}${license.body.media.path}`)).status, 404);
  assert.equal((await owner.download(upload.body.media.path)).status, 200);
  assert.equal((await admin.download(upload.body.media.path, { includePanel: false })).status, 200);
  assert.equal((await admin.download(license.body.media.path, { includePanel: false })).status, 200);
  assert.equal((await customer.download(upload.body.media.path)).status, 404);
  assert.equal((await owner.request(`${route}/edit/submit`, { method: 'POST', body: { revision: changed.body.edit_revision } })).status, 409);
  assert.equal((await admin.request(`${route}/edit/approve`, { method: 'POST', body: { revision: license.body.edit_revision } })).status, 409);
  assert.equal((await owner.request(`${route}/edit/submit`, { method: 'POST', body: { revision: license.body.edit_revision } })).status, 200);
  const current = (await customer.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.equal(current.name, venue.name);
  assert.equal(current.deposit, venue.deposit);
  assert.equal(current.image, oldCover.body.image);
  assert.ok(current.media.some((item) => item.id === oldImage.body.media.id));
  assert.ok(!current.media.some((item) => item.id === upload.body.media.id));
  assert.equal(current.pending_edit, undefined);
  const pending = (await admin.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id).pending_edit;
  assert.equal(pending.fields.name, 'قاعة جديدة');
  assert.equal(pending.fields.latitude, 23.2);
  assert.equal(pending.fields.image_path, null);
  assert.equal(pending.media.some((item) => item.id === oldImage.body.media.id), false);
  const date = futureDate(28);
  assert.equal((await owner.request(`${route}/unavailable-dates`, { method: 'PUT', body: { date, blocked: true } })).status, 200);
  const booking = await customer.request('/api/bookings', { method: 'POST', body: {
    venue_id: venue.id, date: futureDate(29), guests: 10, package: venue.packages[0].name,
  } });
  assert.equal(booking.status, 201);
  assert.equal(booking.body.booking.deposit, venue.deposit);
  assert.equal((await customer.request(`${route}/edit/approve`, { method: 'POST', body: { revision: license.body.edit_revision } })).status, 403);
  assert.equal((await admin.request(`${route}/edit/approve`, { method: 'POST', body: { revision: license.body.edit_revision } })).status, 200);
  const published = (await customer.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.equal(published.name, 'قاعة جديدة');
  assert.equal(published.deposit, 35);
  assert.equal(published.image, '');
  assert.equal(fixture.db.prepare('SELECT latitude FROM venues WHERE id=?').get(venue.id).latitude, 23.2);
  assert.equal(published.media.some((item) => item.id === oldImage.body.media.id), false);
  assert.ok(published.media.some((item) => item.id === upload.body.media.id));
  assert.equal((await fetch(`${fixture.baseUrl}${upload.body.media.path}`)).status, 200);
  assert.equal((await fetch(`${fixture.baseUrl}${license.body.media.path}`)).status, 404, "licence stays private to the owner and the admin");
  assert.equal(fixture.db.prepare('SELECT 1 FROM venue_unavailable_dates WHERE venue_id=? AND date=?').get(venue.id, date) !== undefined, true);
});

test('venue edit rejects stale approvals and conflicts without publishing uploads', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const owner = fixture.client(), admin = fixture.client(), customer = fixture.client();
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  await registerBookingCustomer(customer);
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  const route = `/api/venues/${venue.id}`;
  const first = await owner.request(route, { method: 'PATCH', body: { name: 'الاقتراح الأول' } });
  await owner.request(`${route}/edit/submit`, { method: 'POST', body: { revision: first.body.edit_revision } });
  const invalid = await owner.request(`${route}/image`, { method: 'POST', body: { data_url: 'invalid' } });
  assert.equal(invalid.status, 400);
  const afterFailure = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.equal(afterFailure.edit_status, 'editing');
  assert.equal((await admin.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id).pending_edit, undefined);
  const second = await owner.request(route, { method: 'PATCH', body: { name: 'الاقتراح الثاني' } });
  assert.equal((await admin.request(`${route}/edit/approve`, { method: 'POST', body: { revision: first.body.edit_revision } })).status, 409);
  const upload = await owner.request(`${route}/image`, { method: 'POST', body: {
    data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==',
  } });
  assert.equal(second.status, 200);
  assert.equal(upload.status, 201);
  await owner.request(`${route}/edit/submit`, { method: 'POST', body: { revision: upload.body.edit_revision } });
  assert.equal((await admin.request(route, { method: 'PATCH', body: { name: 'تعديل المدير' } })).status, 200);
  const conflict = await admin.request(`${route}/edit/approve`, { method: 'POST', body: { revision: upload.body.edit_revision } });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code, 'venue_edit_conflict');
  assert.equal((await admin.request(`${route}/edit/reject`, { method: 'POST', body: { revision: upload.body.edit_revision, reason: 'أعد التعديل' } })).status, 200);
  assert.equal((await customer.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id).name, 'تعديل المدير');
  assert.equal((await owner.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id).edit_status, undefined);
  assert.equal((await fetch(`${fixture.baseUrl}${upload.body.image}`)).status, 404);
});

test('venue uploads block submission and a discarded upload cannot revive a draft', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const owner = fixture.client(), admin = fixture.client();
  await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  const route = `/api/venues/${venue.id}`;
  const upload = owner.startUpload(`${route}/image`, {
    data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==',
  });
  t.after(() => upload.abort());
  for (let attempt = 0; attempt < 100 && !fixture.db.prepare('SELECT 1 FROM venue_edit_uploads WHERE venue_id=?').get(venue.id); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.ok(fixture.db.prepare('SELECT 1 FROM venue_edit_uploads WHERE venue_id=?').get(venue.id));
  const draft = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  const submit = await owner.request(`${route}/edit/submit`, { method: 'POST', body: { revision: draft.edit_revision } });
  assert.equal(submit.status, 409);
  assert.equal(submit.body.code, 'venue_upload_in_progress');
  assert.equal((await admin.request(`${route}/edit/approve`, { method: 'POST', body: { revision: draft.edit_revision } })).status, 409);
  assert.equal((await owner.request(`${route}/edit/discard`, { method: 'POST', body: { revision: draft.edit_revision } })).status, 200);
  upload.finish();
  const result = await upload.response;
  assert.equal(result.status, 409);
  assert.equal(result.body.code, 'venue_upload_cancelled');
  assert.equal(fixture.db.prepare('SELECT 1 FROM venue_edit_drafts WHERE venue_id=?').get(venue.id), undefined);
});

test('administrators manage venue policy items and owners must answer them', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const config = await fixture.client().request('/api/public-config');
  assert.deepEqual(config.body.venuePolicyItems.map((item) => item.id), ['vp-children', 'vp-pets', 'vp-cancellation', 'vp-change']);

  const created = await admin.request('/api/admin/venue-policy-items', {
    method: 'POST', body: { label_ar: 'السماح بالتصوير', label_en: 'Photography allowed', kind: 'yes_no' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.items.at(-1).label_ar, 'السماح بالتصوير');
  const edited = await admin.request(`/api/admin/venue-policy-items/${created.body.id}`, {
    method: 'PATCH', body: { label_ar: 'السماح بالتصوير الاحترافي', kind: 'yes_no_days', position: 0 },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.items[0].id, created.body.id);
  assert.equal(edited.body.items[0].kind, 'yes_no_days');

  // The cancellation item drives refunds: its text can change, but it cannot be deleted, hidden or lose its days.
  const renamed = await admin.request('/api/admin/venue-policy-items/vp-cancellation', {
    method: 'PATCH', body: { label_ar: 'إمكانية إلغاء الحجز', kind: 'yes_no' },
  });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.items.find((item) => item.id === 'vp-cancellation').kind, 'yes_no_days');
  assert.equal((await admin.request('/api/admin/venue-policy-items/vp-cancellation', { method: 'PATCH', body: { active: false } })).status, 400);
  assert.equal((await admin.request('/api/admin/venue-policy-items/vp-cancellation', { method: 'DELETE' })).status, 400);
  const deleted = await admin.request('/api/admin/venue-policy-items/vp-pets', { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  assert.ok(!deleted.body.items.some((item) => item.id === 'vp-pets'));

  const customer = fixture.client();
  await customer.request('/api/auth/register', {
    method: 'POST',
    body: { name: 'عميل بسياسات', email: 'policy-customer@example.test', password: 'TsEOUUmHnzLC#7q', role: 'customer' },
  });
  const application = {
    owner_type: 'individual', owner_full_name: 'سمير حسن علي', owner_phone: '+96891880022',
    bank_name: 'بنك ظفار', bank_account_number: '555000222', bank_alias: 'قاعة سمير', bank_iban: '',
    account_holder_english: 'SAMIR HASSAN ALI', venue_name_ar: 'قاعة سمير', venue_name_en: 'Samir Venue',
    venue_description_ar: '', venue_description_en: '', property_email: 'policy-property@example.test',
    license_number: 'LIC-POL-001', contact_phone_1: '+96891880022', contact_phone_2: '',
    property_type: 'قاعة مناسبات', country: 'سلطنة عُمان', governorate: 'محافظة مسقط',
    city: 'السيب', village: 'الموالح', latitude: 23.681234, longitude: 58.182345,
    venue_area: 900, rooms: 4, bathrooms: 6, amenities: 'مواقف، ضيافة',
  };
  const apply = (policy_answers) => customer.request('/api/customer/owner-application', { method: 'POST', body: { application: { ...application, policy_answers } } });
  const answers = {
    [created.body.id]: { allowed: true, days: 2 }, 'vp-children': { allowed: false },
    'vp-cancellation': { allowed: false }, 'vp-change': { allowed: true, days: 3 },
  };
  assert.equal((await apply({ ...answers, 'vp-change': undefined })).body.code, 'policy_answer_required');
  assert.equal((await apply({ ...answers, 'vp-change': { allowed: true } })).body.code, 'invalid_policy_days');
  assert.equal((await apply({ ...answers, 'vp-children': { allowed: 'yes' } })).body.code, 'invalid_policy_answers');
  const submitted = await apply(answers);
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  const applicationId = fixture.db.prepare("SELECT id FROM owner_applications WHERE property_email='policy-property@example.test'").get().id;
  assert.equal((await admin.request(`/api/admin/owner-applications/${applicationId}/approve`, { method: 'POST', body: {} })).status, 200);
  const venue = fixture.db.prepare("SELECT * FROM venues WHERE name='قاعة سمير'").get();
  assert.equal(venue.cancellation_policy, 'non_refundable');
  assert.deepEqual(JSON.parse(venue.policy_answers)['vp-change'], { allowed: true, days: 3 });

  // The admin edits answers directly; answering yes to cancellation sets the refund deadline.
  const updated = await admin.request(`/api/venues/${venue.id}`, {
    method: 'PATCH', body: { policy_answers: { 'vp-cancellation': { allowed: true, days: 10 }, 'vp-children': { allowed: true } } },
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  assert.equal(updated.body.venue.cancellation_policy, 'deadline');
  assert.equal(updated.body.venue.cancellation_days, 10);
  assert.deepEqual(updated.body.venue.policy_answers['vp-children'], { allowed: true, days: null });
  assert.deepEqual(updated.body.venue.policy_answers['vp-change'], { allowed: true, days: 3 });
});

test('administrators delete a venue attachment, but not while an owner edit is pending', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const admin = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const venue = fixture.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 1").get();
  const insert = fixture.db.prepare(`INSERT INTO venue_media(id,venue_id,kind,name,path,mime_type,size,created_at)
    VALUES(?,?,?,?,?,?,?,?)`);
  insert.run('att-1', venue.id, 'attachment', 'IMG_3794.jpg', '/media/att-1.jpg', 'image/jpeg', 10, new Date().toISOString());
  insert.run('img-1', venue.id, 'image', 'hall.jpg', '/media/img-1.jpg', 'image/jpeg', 10, new Date().toISOString());

  assert.equal((await admin.request(`/api/venues/${venue.id}/attachments/img-1`, { method: 'DELETE' })).status, 404);
  fixture.db.prepare(`INSERT INTO venue_edit_drafts(venue_id,owner_id,status,revision,base_json,draft_json,updated_at)
    VALUES(?,?,?,?,?,?,?)`).run(venue.id, 'x', 'pending', 'r1', '{}', '{}', new Date().toISOString());
  assert.equal((await admin.request(`/api/venues/${venue.id}/attachments/att-1`, { method: 'DELETE' })).body.code, 'venue_edit_pending');
  fixture.db.prepare('DELETE FROM venue_edit_drafts WHERE venue_id=?').run(venue.id);

  const deleted = await admin.request(`/api/venues/${venue.id}/attachments/att-1`, { method: 'DELETE' });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
  assert.ok(!fixture.db.prepare("SELECT 1 FROM venue_media WHERE id='att-1'").get());
  assert.ok(fixture.db.prepare("SELECT 1 FROM venue_media WHERE id='img-1'").get());
});

test('venue owners and service providers can contact support, guests cannot', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const provider = fixture.client(), guest = fixture.client();
  const registered = await provider.request('/api/auth/register', {
    method: 'POST', body: { name: 'مقدم خدمة', email: 'contact-provider@example.test', password: 'TsY1DCIFr8bf#7q', role: 'provider' },
  });
  assert.equal(registered.status, 201);
  const sent = await provider.request('/api/contact', { method: 'POST', body: { message: 'أحتاج مساعدة في إضافة خدماتي.' } });
  assert.equal(sent.status, 201);
  const stored = fixture.db.prepare('SELECT customer_id FROM contact_messages WHERE id=?').get(sent.body.id);
  assert.equal(stored.customer_id, registered.body.user.id);
  const refused = await guest.request('/api/contact', {
    method: 'POST', headers: { 'X-Ons-Guest': '1' }, body: { message: 'رسالة من زائر بدون حساب.' },
  });
  assert.notEqual(refused.status, 201);
});

test('a venue licence is seen and opened only by its owner and the admin, and a photo can be moved to the venue photos', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'riwaq-licence-'));
  const uploads = path.join(directory, 'uploads');
  const fixture = await createFixture({ uploadsDirectory: uploads });
  t.after(async () => {
    await fixture.close();
    await rm(directory, { recursive: true, force: true });
  });
  const admin = fixture.client(), owner = fixture.client(), customer = fixture.client(), guest = fixture.client();
  await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const password = 'Ts8rrw9EWgJh#7q';
  const ownerId = (await fixture.client().request('/api/auth/register', {
    method: 'POST', body: { name: 'مالك القاعة', email: 'licence-owner@example.test', password, role: 'customer' },
  })).body.user.id;
  await customer.request('/api/auth/register', {
    method: 'POST', body: { name: 'عميل', email: 'licence-customer@example.test', password, role: 'customer' },
  });
  const venue = fixture.db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 1").get();
  fixture.db.prepare("INSERT INTO user_roles(user_id,role,granted_at) VALUES(?,'owner',?)").run(ownerId, new Date().toISOString());
  fixture.db.prepare('UPDATE venues SET owner_id=? WHERE id=?').run(ownerId, venue.id);
  const login = await owner.request('/api/auth/login', { method: 'POST', body: { email: 'licence-owner@example.test', password, role: 'owner' } });
  assert.equal(login.status, 200, JSON.stringify(login.body));

  const licence = `${'a'.repeat(40)}.pdf`, photo = `${'b'.repeat(40)}.jpg`;
  await mkdir(uploads, { recursive: true });
  await writeFile(path.join(uploads, licence), '%PDF-1.4 licence');
  await writeFile(path.join(uploads, photo), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
  const insert = fixture.db.prepare(`INSERT INTO venue_media(id,venue_id,kind,name,path,mime_type,size,created_at)
    VALUES(?,?,'attachment',?,?,?,10,?)`);
  insert.run('lic-1', venue.id, 'licence.pdf', `/media/${licence}`, 'application/pdf', new Date().toISOString());
  insert.run('lic-2', venue.id, 'hall.jpg', `/media/${photo}`, 'image/jpeg', new Date().toISOString());

  const attachmentsFor = async (client) => { const r = await client.request('/api/bootstrap'); assert.ok(r.body.venues, JSON.stringify(r.body).slice(0, 200)); return r.body.venues
    .find((item) => item.id === venue.id).media.filter((item) => item.kind === 'attachment').length; };
  assert.equal(await attachmentsFor(customer), 0);
  const guestData = await (await fetch(`${fixture.baseUrl}/api/bootstrap`, { headers: { 'X-Ons-Guest': '1' } })).json();
  assert.equal(guestData.venues.find((item) => item.id === venue.id).media.filter((item) => item.kind === 'attachment').length, 0);
  assert.equal(await attachmentsFor(owner), 2);
  assert.equal(await attachmentsFor(admin), 2);

  assert.equal((await customer.download(`/media/${licence}`)).status, 404);
  assert.equal((await guest.download(`/media/${licence}`)).status, 404);
  assert.equal((await owner.download(`/media/${licence}`)).status, 200);
  assert.equal((await admin.download(`/media/${licence}`)).status, 200);

  assert.equal((await customer.request(`/api/venues/${venue.id}/attachments/lic-2/to-gallery`, { method: 'POST' })).status, 403);
  assert.equal((await admin.request(`/api/venues/${venue.id}/attachments/lic-1/to-gallery`, { method: 'POST' })).body.code, 'not_an_image');
  assert.equal((await admin.request(`/api/venues/${venue.id}/attachments/lic-2/to-gallery`, { method: 'POST' })).status, 200);
  assert.equal(fixture.db.prepare("SELECT kind FROM venue_media WHERE id='lic-2'").get().kind, 'image');
  assert.equal((await customer.download(`/media/${photo}`)).status, 200);
  assert.equal(await attachmentsFor(owner), 1);
});

test('owners turn on instant confirmation, sort data is exposed and closed days keep a reason', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const owner = fixture.client();
  const customer = fixture.client();
  assert.equal((await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } })).status, 200);
  await registerBookingCustomer(customer);
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  assert.equal(venue.instant_booking, false);
  assert.equal(venue.bookings_count, 0);

  assert.equal((await customer.request(`/api/venues/${venue.id}/instant-booking`, { method: 'PUT', body: { enabled: true } })).status, 403);
  assert.equal((await owner.request(`/api/venues/${venue.id}/instant-booking`, { method: 'PUT', body: { enabled: 'yes' } })).status, 400);
  const before = await customer.request('/api/bookings', { method: 'POST', body: { venue_id: venue.id, date: futureDate(20), guests: 10, package: venue.packages[0].name } });
  assert.equal(before.status, 201);
  assert.equal(before.body.booking.status, 'pending');

  assert.equal((await owner.request(`/api/venues/${venue.id}/instant-booking`, { method: 'PUT', body: { enabled: true } })).status, 200);
  const listed = (await customer.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.equal(listed.instant_booking, true);
  assert.equal(typeof listed.bookings_count, 'number');
  assert.equal(listed.blocked_details, undefined);
  const instant = await customer.request('/api/bookings', { method: 'POST', body: { venue_id: venue.id, date: futureDate(21), guests: 10, package: venue.packages[0].name } });
  assert.equal(instant.status, 201);
  assert.equal(instant.body.booking.status, 'awaiting_payment');

  // A closed day keeps its reason and note for the owner only.
  const day = futureDate(30);
  assert.equal((await owner.request(`/api/venues/${venue.id}/unavailable-dates`, { method: 'PUT', body: { date: day, blocked: true, reason: 'party' } })).status, 400);
  assert.equal((await owner.request(`/api/venues/${venue.id}/unavailable-dates`, { method: 'PUT', body: { date: day, blocked: true, reason: 'external', note: 5 } })).status, 400);
  assert.equal((await owner.request(`/api/venues/${venue.id}/unavailable-dates`, { method: 'PUT', body: { date: day, blocked: true, reason: 'external', note: 'x'.repeat(121) } })).status, 400);
  const blocked = await owner.request(`/api/venues/${venue.id}/unavailable-dates`, { method: 'PUT', body: { date: day, blocked: true, reason: 'external', note: 'حجز هاتفي' } });
  assert.equal(blocked.status, 200);
  assert.equal(blocked.body.reason, 'external');
  const range = await owner.request(`/api/venues/${venue.id}/unavailable-date-range`, { method: 'PUT', body: { start: futureDate(31), end: futureDate(32), blocked: true, reason: 'maintenance' } });
  assert.equal(range.status, 200);
  // Closing an already closed day again updates its reason.
  assert.equal((await owner.request(`/api/venues/${venue.id}/unavailable-dates`, { method: 'PUT', body: { date: futureDate(32), blocked: true, reason: 'private' } })).status, 200);
  const ownerVenue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.id === venue.id);
  assert.deepEqual(ownerVenue.blocked_details.map(({ date, reason, note }) => [date, reason, note]), [
    [day, 'external', 'حجز هاتفي'], [futureDate(31), 'maintenance', ''], [futureDate(32), 'private', ''],
  ]);
  assert.deepEqual(ownerVenue.blocked_dates, [day, futureDate(31), futureDate(32)]);
  const calendar = await owner.request(`/api/owner/calendar?month=${day.slice(0, 7)}`);
  const entry = calendar.body.blockedDates.find((item) => item.date === day);
  assert.equal(entry.reason, 'external');
  assert.equal(entry.note, 'حجز هاتفي');
  const closed = await customer.request('/api/bookings', { method: 'POST', body: { venue_id: venue.id, date: day, guests: 10, package: venue.packages[0].name } });
  assert.equal(closed.status, 409);
});

test('administrators reply to support requests and the customer is notified', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const owner = fixture.client();
  const customer = fixture.client();
  const admin = fixture.client();
  assert.equal((await owner.request('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } })).status, 200);
  await registerBookingCustomer(customer);
  assert.equal((await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })).status, 200);

  const contact = await customer.request('/api/contact', { method: 'POST', body: { message: 'هل يمكن تغيير موعد الحجز بعد الدفع؟' } });
  assert.equal(contact.status, 201);
  const venue = (await owner.request('/api/bootstrap')).body.venues.find((item) => item.name === 'قاعة أنس التجريبية');
  const booking = await customer.request('/api/bookings', { method: 'POST', body: { venue_id: venue.id, date: futureDate(15), guests: 10, package: venue.packages[0].name } });
  assert.equal(booking.status, 201);
  const ticket = await customer.request(`/api/bookings/${booking.body.booking.id}/support`, { method: 'POST', body: { message: 'أريد معرفة تفاصيل الضيافة المشمولة.' } });
  assert.equal(ticket.status, 201);

  assert.equal((await customer.request(`/api/support/${contact.body.id}/reply`, { method: 'POST', body: { reply: 'نعم' } })).status, 403);
  assert.equal((await admin.request(`/api/support/${contact.body.id}/reply`, { method: 'POST', body: { reply: '' } })).status, 400);
  assert.equal((await admin.request('/api/support/missing/reply', { method: 'POST', body: { reply: 'مرحبًا بك' } })).status, 404);

  // A reply that keeps the message open, then an edited reply that resolves it.
  const kept = await admin.request(`/api/support/${contact.body.id}/reply`, { method: 'POST', body: { reply: 'نعم، قبل ٧ أيام من الموعد.', resolve: false } });
  assert.equal(kept.status, 200);
  assert.equal(kept.body.status, 'open');
  const edited = await admin.request(`/api/support/${contact.body.id}/reply`, { method: 'POST', body: { reply: 'نعم، قبل ٧ أيام من الموعد عبر الدعم.' } });
  assert.equal(edited.body.status, 'resolved');
  const answered = await admin.request(`/api/support/${ticket.body.id}/reply`, { method: 'POST', body: { reply: 'تشمل الباقة الضيافة الأساسية.' } });
  assert.equal(answered.status, 200);

  const data = (await customer.request('/api/bootstrap')).body;
  const contactRow = data.supportTickets.find((item) => item.id === contact.body.id);
  assert.equal(contactRow.reply, 'نعم، قبل ٧ أيام من الموعد عبر الدعم.');
  assert.equal(contactRow.status, 'resolved');
  assert.ok(contactRow.replied_at);
  assert.equal(data.supportTickets.find((item) => item.id === ticket.body.id).reply, 'تشمل الباقة الضيافة الأساسية.');
  assert.ok(data.notifications.some((item) => item.title === 'ردّ فريق الدعم على رسالتك' && item.detail === 'نعم، قبل ٧ أيام من الموعد عبر الدعم.'));
  assert.ok(data.notifications.some((item) => item.title === `ردّ فريق الدعم بخصوص الحجز ${booking.body.booking.id}`));
  const adminRow = (await admin.request('/api/bootstrap')).body.supportTickets.find((item) => item.id === ticket.body.id);
  assert.equal(adminRow.reply, 'تشمل الباقة الضيافة الأساسية.');
});

test('sign-in limits count each visitor address and refuse the demo administrator in production', async (t) => {
  const fixture = await createFixture();
  t.after(fixture.close);
  const attempt = (email, forwardedFor) => fetch(`${fixture.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { origin: fixture.baseUrl, 'content-type': 'application/json', ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}) },
    body: JSON.stringify({ email, password: 'TseDFg3q1lS1#7q' }),
  }).then((response) => response.status);

  // One address guessing one account is stopped; the same account from another visitor is not locked out.
  for (let index = 0; index < 8; index += 1) assert.equal(await attempt('victim@example.test', '198.51.100.7'), 401);
  assert.equal(await attempt('victim@example.test', '198.51.100.7'), 429);
  assert.equal(await attempt('victim@example.test', '198.51.100.8'), 401);
  // A forged first entry does not change the address the proxy appended last.
  assert.equal(await attempt('victim@example.test', '203.0.113.1, 198.51.100.7'), 429);

  // One address trying many accounts is stopped too.
  for (let index = 0; index < 40; index += 1) assert.equal(await attempt(`spray${index}@example.test`, '198.51.100.9'), 401);
  assert.equal(await attempt('fresh@example.test', '198.51.100.9'), 429);
  assert.equal(await attempt('fresh@example.test', '198.51.100.10'), 401);

  const saved = { NODE_ENV: process.env.NODE_ENV, RIWAQ_ALLOW_DEMO_ADMIN: process.env.RIWAQ_ALLOW_DEMO_ADMIN, RIWAQ_ALLOWED_HOSTS: process.env.RIWAQ_ALLOWED_HOSTS };
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.RIWAQ_ALLOW_DEMO_ADMIN = 'true';
  process.env.NODE_ENV = 'production';
  process.env.RIWAQ_ALLOWED_HOSTS = new URL(fixture.baseUrl).host;
  const demoAdmin = await fixture.client().request('/api/admin/demo-login', { method: 'POST' });
  assert.equal(demoAdmin.status, 403);
  assert.equal(demoAdmin.body.code, 'demo_admin_disabled');
});

test('the admin creates sample venues and services for trying the site, and removes them with everything made on them', async (t) => {
  const clock = new Date('2030-01-01T04:00:00Z');
  const fixture = await createFixture({ clock: () => clock });
  t.after(fixture.close);
  const admin = fixture.client();
  const customer = fixture.client();
  assert.equal((await admin.request('/api/admin/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })).status, 200);
  await registerBookingCustomer(customer);
  const realVenues = fixture.db.prepare('SELECT id FROM venues ORDER BY id').all().map((row) => row.id);
  const realUsers = Number(fixture.db.prepare('SELECT COUNT(*) AS n FROM users').get().n);

  assert.equal((await customer.request('/api/admin/test-data', { method: 'POST', body: { password: 'TsQOMxNetHOu#7q' } })).status, 403);
  assert.equal((await admin.request('/api/admin/test-data', { method: 'POST', body: { password: 'short' } })).body.code, 'invalid_password');
  const created = await admin.request('/api/admin/test-data', { method: 'POST', body: { password: 'TsQOMxNetHOu#7q' } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.deepEqual([created.body.testData.venues, created.body.testData.services], [10, 10]);
  assert.equal((await admin.request('/api/admin/test-data', { method: 'POST', body: { password: 'TsQOMxNetHOu#7q' } })).body.code, 'test_data_exists');
  assert.equal((await admin.request('/api/bootstrap')).body.testData.active, true);

  // Customers see them, marked as a test.
  const view = (await customer.request('/api/bootstrap')).body;
  const testVenues = view.venues.filter((venue) => venue.name.startsWith('[تجربة]'));
  const testServices = view.providerServices.filter((service) => service.name.startsWith('[تجربة]'));
  assert.equal(testVenues.length, 10);
  assert.equal(testServices.length, 10);
  assert.deepEqual([...new Set(testServices.map((service) => service.category))].sort(), ['hospitality', 'photography', 'wedding_cars']);
  // Each has its own picture, a JPEG the app can show too.
  assert.equal(new Set(testVenues.map((item) => item.image)).size, 10);
  assert.ok(testVenues.every((item) => /^\/samples\/venue-\d+\.jpg$/.test(item.image)));
  const pictures = view.providerPortfolio.filter((item) => testServices.some((service) => service.id === item.service_id));
  assert.equal(new Set(pictures.map((item) => item.path)).size, 10);
  const picture = await fetch(`${fixture.baseUrl}${testVenues[0].image}`);
  assert.equal(picture.status, 200);
  assert.equal(picture.headers.get('content-type'), 'image/jpeg');

  // The test owner and provider sign in with the chosen password.
  const owner = fixture.client();
  const provider = fixture.client();
  assert.equal((await owner.request('/api/auth/login', { method: 'POST', body: { email: 'test.owner@ons.invalid', password: 'TsQOMxNetHOu#7q' } })).status, 200);
  assert.equal((await provider.request('/api/auth/login', { method: 'POST', body: { email: 'test.provider@ons.invalid', password: 'TsQOMxNetHOu#7q' } })).status, 200);

  // Bookings made while trying, and a venue the test owner adds, go too.
  const venue = testVenues[0];
  const venueBooking = await customer.request('/api/bookings', { method: 'POST', body: {
    venue_id: venue.id, date: '2030-02-10', guests: 50, package: venue.packages[0].name, deposit: venue.deposit,
    cancellation_policy: venue.cancellation_policy, cancellation_days: venue.cancellation_days,
  } });
  assert.equal(venueBooking.status, 201, JSON.stringify(venueBooking.body));
  const service = testServices.find((item) => item.category === 'photography');
  const serviceBooking = await customer.request('/api/service-bookings', { method: 'POST', body: {
    service_id: service.id, service_name: service.name, description: service.description, vehicle_type: service.vehicle_type, decoration_package: service.decoration_package, date: '2030-02-10',
    price: service.price, start: service.start, end: service.end, cancellation_policy: service.cancellation_policy,
    cancellation_days: service.cancellation_days, venue_booking_id: venueBooking.body.booking.id,
  } });
  assert.equal(serviceBooking.status, 201, JSON.stringify(serviceBooking.body));
  assert.equal((await admin.request('/api/bootstrap')).body.testData.bookings, 2);

  const removed = await admin.request('/api/admin/test-data', { method: 'DELETE' });
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.deepEqual(removed.body.removed, { venues: 10, services: 10, bookings: 2 });
  assert.deepEqual(fixture.db.prepare('SELECT id FROM venues ORDER BY id').all().map((row) => row.id), realVenues);
  assert.equal(Number(fixture.db.prepare("SELECT COUNT(*) AS n FROM provider_services WHERE name LIKE '[تجربة]%'").get().n), 0);
  assert.equal(Number(fixture.db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n), 0);
  assert.equal(Number(fixture.db.prepare('SELECT COUNT(*) AS n FROM users').get().n), realUsers);
  assert.equal(fixture.db.prepare("SELECT 1 FROM users WHERE email LIKE 'test.%@ons.invalid'").get(), undefined);
  assert.equal((await admin.request('/api/bootstrap')).body.testData.active, false);
  assert.equal((await customer.request('/api/bootstrap')).status, 200);
  assert.equal((await owner.request('/api/bootstrap')).body.user?.email, undefined);
  // They can be made again afterwards.
  assert.equal((await admin.request('/api/admin/test-data', { method: 'POST', body: { password: 'TsQOMxNetHOu#7q' } })).status, 201);
});
