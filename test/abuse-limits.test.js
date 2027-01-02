import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createRiwaqApp } from '../server.js';

const PASSWORD = 'TsBirxOlrE2c#7q';

async function start(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-limits-'));
  const time = { now: new Date('2030-01-01T06:00:00Z') };
  const app = await createRiwaqApp({
    dbPath: path.join(directory, 'db.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: PASSWORD, log: () => {}, emailSender: async () => {},
    verificationCodeSender: async () => {}, clock: () => new Date(time.now),
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    app.server.close();
    app.db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const post = async (route, body, address = '203.0.113.1') => {
    const response = await fetch(`${base}${route}`, {
      method: 'POST',
      headers: { origin: base, 'content-type': 'application/json', 'x-forwarded-for': address },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  return { app, time, post };
}

test('wrong passwords from many addresses hold one account for a quarter hour, and tell its owner once', async (t) => {
  const { app, post } = await start(t);
  const email = 'target@example.test';
  assert.equal((await post('/api/auth/register', { name: 'حساب اختبار', email, password: PASSWORD, role: 'customer' })).status, 201);
  for (let index = 0; index < 20; index += 1) {
    const result = await post('/api/auth/login', { email, password: 'Wrong#Pass9x' }, `198.51.100.${index + 1}`);
    assert.equal(result.status, 401, `attempt ${index + 1}`);
  }
  const held = await post('/api/auth/login', { email, password: PASSWORD }, '192.0.2.50');
  assert.equal(held.status, 429);
  assert.equal(held.body.code, 'account_rate_limited');
  const user = app.db.prepare('SELECT id FROM users WHERE email=?').get(email);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE user_id=? AND title LIKE 'محاولات دخول خاطئة%'").get(user.id).count, 1);
  assert.equal((await post('/api/auth/login', { email: 'other@example.test', password: 'Wrong#Pass9x' }, '192.0.2.51')).status, 401,
    'other accounts are not held');
});

test('one account gets at most five codes a day, even spread across quarter hours', async (t) => {
  const { time, post } = await start(t);
  const email = 'daily@example.test';
  assert.equal((await post('/api/auth/register', { name: 'حساب اختبار', email, password: PASSWORD, role: 'customer' })).status, 201);
  for (let index = 0; index < 5; index += 1) {
    const result = await post('/api/auth/otp/request', { channel: 'email', identifier: email, purpose: 'reset' });
    assert.equal(result.status, 200, `code ${index + 1}: ${JSON.stringify(result.body)}`);
    time.now = new Date(time.now.getTime() + 16 * 60_000);
  }
  const refused = await post('/api/auth/otp/request', { channel: 'email', identifier: email, purpose: 'reset' });
  assert.equal(refused.status, 429);
  assert.equal(refused.body.code, 'otp_daily_limit');
  time.now = new Date(time.now.getTime() + 24 * 60 * 60_000);
  assert.equal((await post('/api/auth/otp/request', { channel: 'email', identifier: email, purpose: 'reset' })).status, 200, 'the next day it works again');
});

test('a protection token in non-Latin letters is refused, not an internal error', async (t) => {
  const { app } = await start(t);
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const response = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'حساب اختبار', email: 'token@example.test', password: PASSWORD, role: 'customer' }),
  });
  assert.equal(response.status, 201);
  const { csrf } = await response.json();
  const cookie = response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ');
  const send = (token) => fetch(`${base}/api/auth/logout`, {
    method: 'POST', headers: { origin: base, cookie, 'x-csrf-token': token, 'content-type': 'application/json' }, body: '{}',
  });
  // Same number of letters as the real token, but each accented letter is two bytes.
  const forged = await send('é'.repeat(csrf.length));
  assert.equal(forged.status, 403);
  assert.equal((await forged.json()).code, 'csrf_error');
});
