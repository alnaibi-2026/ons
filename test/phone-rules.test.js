import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createRiwaqApp } from '../server.js';
import { PHONE_RULES, normalizePhoneFor, phoneCountriesFrom, phoneHint, phoneValid } from '../phone-rules.js';

const oman = { country: 'OM', name: 'عُمان', ...PHONE_RULES.OM };
const saudi = { country: 'SA', name: 'السعودية', ...PHONE_RULES.SA };

test('numbers follow each active country: its code, its length and its first digits', () => {
  assert.equal(normalizePhoneFor('9123 4567', [oman]), '+96891234567');
  assert.equal(normalizePhoneFor('96891234567', [oman]), '+96891234567');
  assert.equal(normalizePhoneFor('0096891234567', [oman]), '+96891234567');
  assert.equal(normalizePhoneFor('512345678', [oman, saudi]), '+966512345678');
  assert.equal(normalizePhoneFor('966512345678', [oman, saudi]), '+966512345678');
  assert.equal(phoneValid('+96891234567', [oman]), true);
  assert.equal(phoneValid('+96881234567', [oman]), false, 'Omani mobiles start with 7 or 9');
  assert.equal(phoneValid('+966512345678', [oman]), false, 'Saudi numbers only once Saudi Arabia is on');
  assert.equal(phoneValid('+966512345678', [oman, saudi]), true);
  assert.equal(phoneValid('+96651234567', [oman, saudi]), false, 'Saudi mobiles have 9 digits');
  assert.equal(phoneHint([oman]), 'أدخل رقم هاتف صحيحًا من 8 أرقام يبدأ بـ 7 أو 9.');
  assert.equal(phoneHint([saudi]), 'أدخل رقم هاتف صحيحًا من 9 أرقام يبدأ بـ 5.');
  assert.match(phoneHint([oman, saudi]), /للدولة التي تختار رمزها/);
});

test('the public settings list the active countries, and switching one on accepts its numbers', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-phone-'));
  const app = await createRiwaqApp({
    dbPath: path.join(directory, 'db.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: 'TsBirxOlrE2c#7q', log: () => {}, emailSender: async () => {},
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    app.server.close();
    app.db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const config = async () => (await fetch(`${base}/api/public-config`)).json();
  assert.deepEqual((await config()).phoneCountries.map((item) => [item.country, item.dial, item.length]), [['OM', '968', 8]]);
  app.db.prepare("UPDATE markets SET active=1 WHERE code='SA'").run();
  assert.deepEqual((await config()).phoneCountries.map((item) => item.country), ['OM', 'SA'], 'Oman first, then the others');
  assert.deepEqual(phoneCountriesFrom(app.db).map((item) => item.dial), ['968', '966']);
  app.db.prepare("UPDATE markets SET active=0").run();
  assert.deepEqual((await config()).phoneCountries.map((item) => item.country), ['OM'], 'Oman when none is on');
});

test('the administrator adds a country with its own phone rule, and edits an existing one', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-markets-'));
  const password = 'TsBirxOlrE2c#7q';
  const app = await createRiwaqApp({
    dbPath: path.join(directory, 'db.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: password, log: () => {}, emailSender: async () => {},
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    app.server.close();
    app.db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const cookies = new Map();
  let csrf = '';
  const admin = async (route, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await fetch(`${base}${route}`, {
      method,
      headers: {
        origin: base, 'content-type': 'application/json', 'x-csrf-token': csrf, 'x-ons-panel': 'admin',
        cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '),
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
  assert.equal((await admin('/api/admin/login', { email: 'admin@example.test', password })).status, 200);

  const seeded = app.db.prepare("SELECT code,active,phone_dial,phone_length FROM markets WHERE code IN ('KW','QA','BH') ORDER BY code").all();
  assert.deepEqual(seeded.map((row) => [row.code, row.active, row.phone_dial, row.phone_length]),
    [['BH', 0, '973', 8], ['KW', 0, '965', 8], ['QA', 0, '974', 8]], 'the Gulf countries are listed, switched off');

  const jordan = { code: 'jo', name: 'الأردن', currency_code: 'jod', symbol: 'د.أ.', tax: 16, time_zone: 'Asia/Amman',
    cities: 'عمّان\nإربد، الزرقاء', phone_dial: '962', phone_length: 9, phone_starts: '77' };
  assert.equal((await admin('/api/markets', { ...jordan, time_zone: 'Mars/Base' })).body.code, 'invalid_time_zone');
  assert.equal((await admin('/api/markets', { ...jordan, phone_dial: '' })).body.code, 'invalid_phone_dial');
  assert.equal((await admin('/api/markets', { ...jordan, code: 'OM' })).status, 409);
  const added = await admin('/api/markets', jordan);
  assert.equal(added.status, 201, JSON.stringify(added.body));
  const row = app.db.prepare("SELECT * FROM markets WHERE code='JO'").get();
  assert.equal(row.active, 0, 'a new country starts switched off');
  assert.deepEqual(JSON.parse(row.cities), ['عمّان', 'إربد', 'الزرقاء']);
  assert.deepEqual([row.currency_code, row.phone_dial, row.phone_length, row.phone_starts], ['JOD', '962', 9, '7']);

  assert.equal((await admin('/api/markets/JO', { active: true }, 'PATCH')).status, 200);
  const config = await (await fetch(`${base}/api/public-config`)).json();
  assert.deepEqual(config.phoneCountries.map((item) => [item.country, item.dial, item.length]), [['OM', '968', 8], ['JO', '962', 9]]);
  assert.equal(phoneValid('+962771234567', phoneCountriesFrom(app.db)), true);

  assert.equal((await admin('/api/markets/JO', { phone_dial: '962', phone_length: 3, phone_starts: '7' }, 'PATCH')).body.code, 'invalid_phone_length');
  assert.equal((await admin('/api/markets/JO', { phone_dial: '962', phone_length: 10, phone_starts: '79' }, 'PATCH')).status, 200);
  assert.deepEqual(phoneCountriesFrom(app.db).find((item) => item.country === 'JO').length, 10);
});
