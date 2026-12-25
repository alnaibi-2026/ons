// One account must never act on another account's venue, booking, service or ticket by changing an id in the request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRiwaqApp } from '../server.js';

const PASSWORD = 'correct-horse-battery-2026';
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const BODY = {
  reason: 'تجربة', name: 'اسم مغيّر', message: 'رسالة', rating: 5, enabled: true, active: false, dates: ['2030-05-01'],
  start: '2030-05-01', end: '2030-05-02', reference: 'REF-1', amount: 1, decision: 'approve', price: 1, confirm: true,
};

async function setup(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-access-'));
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
        body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';');
        cookies.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
      }
      const data = await response.json().catch(() => ({}));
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
  return { app, register, admin };
}

/** Every method on every route: none may succeed, and the data must stay as it was. */
async function probe(request, routes) {
  const allowed = [];
  for (const route of routes) {
    for (const method of METHODS) {
      const result = await request(route, method === 'GET' ? undefined : BODY, method);
      if (result.status < 400) allowed.push(`${method} ${route} → ${result.status}`);
    }
  }
  return allowed;
}

test('an account cannot touch another account\'s venue, bookings, services or support tickets', async (t) => {
  const f = await setup(t);
  const db = f.app.db;
  const ownerA = await f.register('owner-a@example.test', 'owner');
  const ownerB = await f.register('owner-b@example.test', 'owner');
  const customerA = await f.register('customer-a@example.test', 'customer');
  const customerB = await f.register('customer-b@example.test', 'customer');
  const providerA = await f.register('provider-a@example.test', 'provider');
  const providerB = await f.register('provider-b@example.test', 'provider');

  // Owner A's venue and customer A's booking of it.
  const venueId = db.prepare("SELECT id FROM venues WHERE status='active' LIMIT 1").get().id;
  db.prepare('UPDATE venues SET owner_id=? WHERE id=?').run(ownerA.id, venueId);
  const venue = (await customerA.request('/api/bootstrap')).body.venues.find((item) => item.id === venueId);
  const booked = await customerA.request('/api/bookings', {
    venue_id: venue.id, date: '2030-03-01', guests: 5, package: venue.packages[0].name, deposit: venue.deposit,
    cancellation_policy: venue.cancellation_policy, cancellation_days: venue.cancellation_days, cancellation_allowed: venue.cancellation_allowed,
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  const bookingId = booked.body.booking?.id || db.prepare('SELECT id FROM bookings WHERE customer_id=?').get(customerA.id).id;

  // Provider A's service and customer A's booking of it.
  for (const provider of [providerA, providerB]) {
    assert.equal((await f.admin(`/api/admin/providers/${provider.id}`, { categories: ['photography'], approved: true }, 'PATCH')).status, 200);
  }
  const service = await f.admin(`/api/admin/providers/${providerA.id}/services`, {
    category: 'photography', name: 'تصوير أ', description: '', price: 50, start: '17:00', end: '20:00',
    cancellation_policy: 'non_refundable', cancellation_days: 1, active: true,
  });
  assert.equal(service.status, 201, JSON.stringify(service.body));
  const serviceRow = db.prepare('SELECT * FROM provider_services WHERE provider_id=?').get(providerA.id);
  const serviceBooked = await customerA.request('/api/service-bookings', {
    service_id: serviceRow.id, service_name: serviceRow.name, description: serviceRow.description, vehicle_type: serviceRow.vehicle_type,
    decoration_package: serviceRow.decoration_package, date: '2030-03-01', price: serviceRow.price, start: serviceRow.start, end: serviceRow.end,
    cancellation_policy: serviceRow.cancellation_policy, cancellation_days: serviceRow.cancellation_days,
  });
  assert.equal(serviceBooked.status, 201, JSON.stringify(serviceBooked.body));
  const serviceBookingId = db.prepare('SELECT id FROM service_bookings WHERE customer_id=?').get(customerA.id).id;

  // Customer A's support ticket about the booking.
  assert.ok((await customerA.request(`/api/bookings/${bookingId}/support`, { message: 'عندي سؤال عن الحجز' })).status < 400);
  const ticketId = db.prepare('SELECT id FROM support_tickets ORDER BY rowid DESC LIMIT 1').get().id;

  const snapshot = () => JSON.stringify({
    venue: db.prepare('SELECT * FROM venues WHERE id=?').get(venueId),
    booking: db.prepare('SELECT * FROM bookings WHERE id=?').get(bookingId),
    service: db.prepare('SELECT * FROM provider_services WHERE id=?').get(serviceRow.id),
    serviceBooking: db.prepare('SELECT * FROM service_bookings WHERE id=?').get(serviceBookingId),
    ticket: db.prepare('SELECT * FROM support_tickets WHERE id=?').get(ticketId),
    unavailable: db.prepare('SELECT COUNT(*) AS n FROM venue_unavailable_dates').get?.() ?? null,
  });
  const before = snapshot();

  const bookingActions = ['approve', 'reject', 'pay', 'thawani-checkout', 'thawani-verify', 'cancel', 'support', 'verify-payment', 'reject-payment',
    'refund', 'deposit-owner', 'deposit-review', 'record-refund', 'dispute', 'resolve-dispute'];
  const venueRoutes = [`/api/venues/${venueId}`, `/api/venues/${venueId}/unavailable-dates`, `/api/venues/${venueId}/unavailable-date-range`,
    `/api/venues/${venueId}/instant-booking`, `/api/venues/${venueId}/commission`, `/api/venues/${venueId}/image`, `/api/venues/${venueId}/media`,
    ...['submit', 'discard', 'approve', 'reject'].map((step) => `/api/venues/${venueId}/edit/${step}`)];
  const bookingRoutes = bookingActions.map((action) => `/api/bookings/${bookingId}/${action}`);
  const serviceBookingRoutes = ['approve', 'reject', 'pay', 'cancel', 'review', 'dispute', 'resolve-dispute', 'thawani-checkout', 'thawani-verify', 'refund']
    .map((action) => `/api/service-bookings/${serviceBookingId}/${action}`);
  const ticketRoutes = [`/api/support/${ticketId}/reply`, `/api/support/${ticketId}/resolve`];

  assert.deepEqual(await probe(ownerB.request, [...venueRoutes, ...bookingRoutes]), [], 'another owner');
  assert.deepEqual(await probe(customerB.request, [...bookingRoutes, `/api/bookings/${bookingId}/review-eligibility`, ...serviceBookingRoutes, ...ticketRoutes]), [], 'another customer');
  assert.deepEqual(await probe(providerB.request, [`/api/provider/services/${serviceRow.id}`, ...serviceBookingRoutes]), [], 'another provider');
  assert.deepEqual(await probe(customerA.request, [`/api/admin/users/${customerB.id}`, `/api/admin/users/${customerB.id}/password`,
    `/api/admin/provider-services/${serviceRow.id}/review`, '/api/admin/push/broadcast', '/api/admin/push/web-config', `/api/venues/${venueId}/commission`]), [], 'a customer on admin routes');
  assert.equal(snapshot(), before, 'nothing changed');

  // Their own accounts still can: the routes were refused because of who asked, not because they are broken.
  assert.equal((await ownerA.request(`/api/bookings/${bookingId}/approve`, {})).status, 200);
  assert.equal((await providerA.request(`/api/service-bookings/${serviceBookingId}/approve`, {})).status, 200);
});
