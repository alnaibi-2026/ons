import { createWriteStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { HttpError } from './http-error.js';

/**
 * Restoring a saved backup replaces every record on the site, so it happens in three steps, each confirmed by
 * the admin: the file is uploaded and checked, the admin reads what will change, then confirms with a typed
 * word and their password. The live database is copied aside first, and the file is swapped in only while the
 * server is stopped (on its next start), so no request writes to the database mid-swap.
 */

export const RESTORE_PHRASE = 'استرجاع';
export const MAX_RESTORE_BYTES = 512 * 1024 * 1024;
const UPLOAD_MINUTES = 30;
const REQUIRED_TABLES = ['users', 'venues', 'bookings', 'audit_log', 'platform_settings'];
// What the admin is shown for each copy, and the tables whose rows they would lose.
const COUNTED = [
  ['users', 'الحسابات'],
  ['venues', 'القاعات'],
  ['bookings', 'حجوزات القاعات'],
  ['service_bookings', 'حجوزات الخدمات'],
  ['payment_attempts', 'عمليات الدفع'],
  ['reviews', 'التقييمات'],
  ['support_tickets', 'رسائل الدعم'],
];

const fail = (message, code = 'invalid_backup') => { throw new HttpError(400, message, code); };

export function restorePaths(dataDirectory) {
  const folder = path.join(dataDirectory, 'restore');
  return {
    folder,
    upload: path.join(folder, 'upload.sqlite3'),
    uploadMeta: path.join(folder, 'upload.json'),
    pending: path.join(folder, 'pending.sqlite3'),
    pendingMeta: path.join(folder, 'pending.json'),
    backups: path.join(dataDirectory, 'backups'),
  };
}

function hasTable(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
}

function count(db, table) {
  return hasTable(db, table) ? Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n) : 0;
}

/** Each row's primary key (or rowid when a table has none), to tell which live rows are missing from a copy. */
function ids(db, table) {
  if (!hasTable(db, table)) return new Set();
  const key = db.prepare(`PRAGMA table_info(${table})`).all().filter((column) => column.pk).map((column) => column.name)[0] || 'rowid';
  return new Set(db.prepare(`SELECT "${key}" AS id FROM ${table}`).all().map((row) => String(row.id)));
}

/** Opens a copy and checks that it is a whole, healthy Ons database; returns what is in it. */
export function inspectCopy(file) {
  let copy;
  try {
    copy = new DatabaseSync(file, { readOnly: true });
    const check = Object.values(copy.prepare('PRAGMA quick_check').get())[0];
    if (check !== 'ok') fail('الملف تالف ولا يمكن استرجاعه.', 'corrupt_backup');
  } catch (error) {
    copy?.close();
    if (error instanceof HttpError) throw error;
    fail('الملف ليس قاعدة بيانات صالحة. اختر ملف نسخة احتياطية نزّلته من لوحة الإدارة.');
  }
  try {
    const missing = REQUIRED_TABLES.filter((table) => !hasTable(copy, table));
    if (missing.length) fail('هذا الملف ليس نسخة احتياطية من قاعدة بيانات أنس.', 'not_ons_backup');
    const admins = Number(copy.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1").get().n);
    if (!admins) fail('لا يوجد في هذه النسخة حساب مدير نشط، فلن تستطيع الدخول بعد استرجاعها.', 'no_admin_in_backup');
    const last = copy.prepare('SELECT MAX(created_at) AS at FROM audit_log').get().at
      || copy.prepare('SELECT MAX(created_at) AS at FROM bookings').get().at || '';
    return {
      lastActivity: last,
      counts: COUNTED.map(([table, label]) => ({ key: table, label, count: count(copy, table) })),
    };
  } finally {
    copy.close();
  }
}

/** What the live site has that the copy does not: these records would be gone after restoring. */
export function compareWithLive(db, file) {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    return COUNTED.map(([table, label]) => {
      const saved = ids(copy, table);
      let lost = 0;
      for (const id of ids(db, table)) if (!saved.has(id)) lost += 1;
      return { key: table, label, now: count(db, table), inCopy: count(copy, table), lost };
    });
  } finally {
    copy.close();
  }
}

/** Saves an uploaded body to the restore folder, refusing anything larger than the limit or not SQLite. */
export async function receiveUpload(req, dataDirectory) {
  const paths = restorePaths(dataDirectory);
  await mkdir(paths.folder, { recursive: true, mode: 0o700 });
  await rm(paths.upload, { force: true });
  await rm(paths.uploadMeta, { force: true });
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_RESTORE_BYTES) fail('حجم الملف أكبر من المسموح (512 ميغابايت).', 'backup_too_large');
  await (await open(paths.upload, 'wx', 0o600)).close();
  let size = 0;
  try {
    await new Promise((resolve, reject) => {
      const out = createWriteStream(paths.upload, { flags: 'w', mode: 0o600 });
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_RESTORE_BYTES) {
          req.destroy();
          out.destroy();
          reject(new HttpError(400, 'حجم الملف أكبر من المسموح (512 ميغابايت).', 'backup_too_large'));
        }
      });
      req.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      req.pipe(out);
    });
    if (size < 100) fail('الملف فارغ أو غير مكتمل.');
    const head = await readFile(paths.upload).then((bytes) => bytes.subarray(0, 16).toString('latin1'));
    if (head !== 'SQLite format 3\0') fail('الملف ليس قاعدة بيانات صالحة. اختر ملف نسخة احتياطية نزّلته من لوحة الإدارة.');
    return { paths, size };
  } catch (error) {
    await rm(paths.upload, { force: true });
    throw error;
  }
}

export async function saveUploadMeta(paths, meta) {
  await writeFile(paths.uploadMeta, JSON.stringify(meta), { mode: 0o600 });
}

/** The checked upload waiting for the admin's confirmation, or null when there is none or it has expired. */
export async function readUpload(dataDirectory, now = new Date()) {
  const paths = restorePaths(dataDirectory);
  const meta = await readFile(paths.uploadMeta, 'utf8').then(JSON.parse).catch(() => null);
  if (!meta || !(await stat(paths.upload).catch(() => null))) return null;
  if (now - new Date(meta.uploadedAt) > UPLOAD_MINUTES * 60 * 1000) {
    await discardUpload(dataDirectory);
    return null;
  }
  return { paths, meta };
}

export async function discardUpload(dataDirectory) {
  const paths = restorePaths(dataDirectory);
  await rm(paths.upload, { force: true });
  await rm(paths.uploadMeta, { force: true });
}

/** Marks the checked upload as the database to use from the next start. */
export async function queueRestore(paths, meta) {
  await rename(paths.upload, paths.pending);
  await writeFile(paths.pendingMeta, JSON.stringify(meta), { mode: 0o600 });
  await rm(paths.uploadMeta, { force: true });
}

/**
 * Runs before the database is opened. When a restore is queued, the current database file (and its WAL files)
 * is moved into the backups folder and the queued copy takes its place. Returns what happened, or null.
 */
export async function applyPendingRestore(dataDirectory, dbFile, now = new Date()) {
  const paths = restorePaths(dataDirectory);
  if (!(await stat(paths.pending).catch(() => null))) return null;
  const meta = await readFile(paths.pendingMeta, 'utf8').then(JSON.parse).catch(() => ({}));
  try {
    inspectCopy(paths.pending);
  } catch (error) {
    // A copy that no longer opens is set aside rather than started on.
    await rename(paths.pending, `${paths.pending}.rejected-${now.getTime()}`).catch(() => {});
    await rm(paths.pendingMeta, { force: true });
    return { applied: false, error: error.message, meta };
  }
  await mkdir(paths.backups, { recursive: true, mode: 0o700 });
  const replaced = `replaced-${now.toISOString().slice(0, 16).replace(/[:T]/g, '-')}.sqlite3`;
  for (const suffix of ['', '-wal', '-shm']) {
    if (await stat(`${dbFile}${suffix}`).catch(() => null)) await rename(`${dbFile}${suffix}`, path.join(paths.backups, `${replaced}${suffix}`));
  }
  await rename(paths.pending, dbFile);
  await rm(paths.pendingMeta, { force: true });
  return { applied: true, replaced, meta };
}
