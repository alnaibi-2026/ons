import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backupDatabase } from '../database-backup.js';
import { createRiwaqApp } from '../server.js';

test('daily database backup is restorable, runs once per day and keeps seven copies', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-backup-'));
  const db = new DatabaseSync(path.join(directory, 'live.sqlite3'));
  t.after(async () => {
    db.close();
    await rm(directory, { recursive: true, force: true });
  });
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE items(id INTEGER); INSERT INTO items VALUES (1),(2)');
  const backups = path.join(directory, 'backups');
  const day = (number) => new Date(Date.UTC(2030, 0, number, 5));
  assert.equal(await backupDatabase(db, backups, { now: day(1) }), 'riwaq-2030-01-01.sqlite3');
  assert.equal(await backupDatabase(db, backups, { now: day(1) }), null);
  const copy = new DatabaseSync(path.join(backups, 'riwaq-2030-01-01.sqlite3'), { readOnly: true });
  assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM items').get().n, 2);
  copy.close();
  await writeFile(path.join(backups, 'notes.txt'), 'kept');
  for (let number = 2; number <= 9; number += 1) await backupDatabase(db, backups, { now: day(number) });
  const files = (await readdir(backups)).sort();
  assert.deepEqual(files, ['notes.txt', ...[3, 4, 5, 6, 7, 8, 9].map((number) => `riwaq-2030-01-0${number}.sqlite3`)]);
});

test('production hides sample venues once, clears sample ratings and keeps real venues', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ons-samples-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const open = (hideSamples) => createRiwaqApp({
    dbPath: path.join(directory, 'test.sqlite3'), uploadsDirectory: path.join(directory, 'uploads'),
    adminEmail: 'admin@example.test', adminPassword: 'correct-horse-battery-2026', hideSamples,
  });
  const statuses = (app) => Object.fromEntries(app.db.prepare('SELECT id,status FROM venues').all().map((row) => [row.id, row.status]));
  let app = await open(false);
  assert.ok(Object.values(statuses(app)).every((status) => status === 'active'));
  const columns = app.db.prepare('PRAGMA table_info(venues)').all().map((column) => column.name);
  app.db.exec(`INSERT INTO venues(${columns.join(',')}) SELECT ${columns.map((name) => (name === 'id' ? "'v-real'" : name === 'venue_number' ? "'ONS-REAL'" : name)).join(',')} FROM venues WHERE id='v1'`);
  app.db.close();

  app = await open(true);
  const after = statuses(app);
  assert.equal(after['v-real'], 'active');
  assert.ok(Object.entries(after).every(([id, status]) => id === 'v-real' || status === 'inactive'));
  assert.deepEqual({ ...app.db.prepare("SELECT rating,reviews FROM venues WHERE id='v1'").get() }, { rating: 0, reviews: 0 });
  app.db.prepare("UPDATE venues SET status='active' WHERE id='v1'").run();
  app.db.close();

  app = await open(true);
  assert.equal(statuses(app).v1, 'active', 'an administrator decision is not undone by a restart');
  app.db.close();
});
