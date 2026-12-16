import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createRiwaqApp } from '../server.js';

const PASSWORD = 'correct-horse-battery-2026';

test('admin reports count every booking by Oman month and compare the same days', async (t) => {
  const app = await createRiwaqApp({
    adminEmail: 'admin@example.test', adminPassword: PASSWORD, clock: () => new Date('2026-03-10T08:00:00Z'),
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => app.server.close(resolve)));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const customer = app.db.prepare("SELECT id FROM users WHERE role='customer'").get().id;
  const [first, second] = app.db.prepare('SELECT id,name FROM venues ORDER BY id').all();
  let number = 0;
  const book = (createdAt, status, venue = first, currency = 'OMR') => app.db.prepare(`INSERT INTO bookings(id,customer_id,venue_id,date,start,end,guests,package,price,tax,total,currency,status,payment_status,created_at,updated_at)
    VALUES(?,?,?,'2026-06-01','17:00','23:00',10,'p',100,0,100,?,?,?,?,?)`)
    .run(`T-${number += 1}`, customer, venue.id, currency, status, status === 'confirmed' ? 'paid' : 'unpaid', createdAt, createdAt);
  book('2026-02-28T21:00:00.000Z', 'confirmed'); // 1 March in Oman
  book('2026-03-05T08:00:00.000Z', 'confirmed', second);
  book('2026-03-05T08:00:00.000Z', 'confirmed', second, 'AED');
  book('2026-02-03T08:00:00.000Z', 'confirmed');
  book('2026-02-20T08:00:00.000Z', 'cancelled'); // later than the 10th, so outside the comparison
  for (let index = 0; index < 310; index += 1) book('2025-05-05T08:00:00.000Z', 'rejected');

  assert.equal((await fetch(`${base}/api/reports`)).status, 401);
  const login = await fetch(`${base}/api/admin/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-ons-panel': 'admin' },
    body: JSON.stringify({ email: 'admin@example.test', password: PASSWORD }),
  });
  const cookie = login.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
  const report = await (await fetch(`${base}/api/reports`, { headers: { cookie, 'x-ons-panel': 'admin' } })).json();
  assert.equal(report.summary.bookings, 315);
  assert.equal(report.monthly.length, 12);
  assert.deepEqual(report.monthly.at(-1), { month: '2026-03', bookings: 3, paid: 200 });
  assert.deepEqual(report.monthly.at(-2), { month: '2026-02', bookings: 2, paid: 100 });
  assert.deepEqual(report.previous, { bookings: 1, paid: 100 });
  assert.deepEqual(report.paid, [{ currency: 'OMR', amount: 300 }, { currency: 'AED', amount: 100 }]);
  assert.deepEqual(report.periods[3].statuses, { cancelled: 1, confirmed: 4 });
  assert.equal(report.periods[12].statuses.rejected, 310);
  assert.deepEqual(new Set(report.periods[12].top_venues.map((venue) => `${venue.name}:${venue.bookings}`)), new Set([`${first.name}:2`, `${second.name}:2`]));

  const font = await fetch(`${base}/fonts/plex-arabic-400.woff2`);
  assert.equal(font.status, 200);
  assert.equal(font.headers.get('content-type'), 'font/woff2');
});

test('admin lists are paged and the dashboard renders without figures', async () => {
  const source = await readFile(new URL('../admin/admin.js', import.meta.url), 'utf8');
  const context = vm.createContext({ setTimeout });
  vm.runInContext(source.slice(0, source.indexOf("document.addEventListener('click'")), context);
  const run = (code) => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context));
  assert.deepEqual(run('[0, 1, 9, 45, 3940].map((n) => axisTicks(n).at(-1))'), [1, 1, 10, 60, 4000]);
  vm.runInContext('globalThis.items = Array.from({ length: 45 }, (_, i) => i); state.listPages.x = 3;', context);
  assert.deepEqual(run("paginate('x', items).items"), [40, 41, 42, 43, 44]);
  vm.runInContext('state.listPages.x = 9;', context);
  assert.equal(run("paginate('x', items).items").length, 5);
  assert.equal(run("paginate('y', [1]).pager"), '');
  assert.match(run('comparison(5, 0, 0)'), /الفترة نفسها/);
  assert.doesNotMatch(run('comparison(5, 0, 0)'), /%/);
  vm.runInContext("state.data = { markets: [], venues: [], bookings: [], users: [], counts: {} }; state.summary = {}; state.reports = {};", context);
  assert.match(run('overview()'), /لا توجد مهام عاجلة/);
  vm.runInContext("state.reports = { currency: 'OMR', monthly: [{ month: '2026-03', bookings: 0, paid: 0 }], periods: {} };", context);
  assert.doesNotMatch(run('overview()'), /NaN|undefined/);
});
