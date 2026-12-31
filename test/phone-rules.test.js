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
