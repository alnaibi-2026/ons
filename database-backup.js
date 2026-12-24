import { mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const NAME = /^riwaq-\d{4}-\d{2}-\d{2}\.sqlite3$/;

/**
 * Makes a checked copy of the live database right now and returns its bytes, for the admin to download.
 * The temporary file is private and removed before returning.
 */
export async function databaseSnapshot(db, directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = path.join(directory, `.download-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  try {
    await (await open(temporary, 'wx', 0o600)).close();
    db.prepare('VACUUM INTO ?').run(temporary);
    const copy = new DatabaseSync(temporary, { readOnly: true });
    try {
      const result = copy.prepare('PRAGMA quick_check').get();
      if (Object.values(result)[0] !== 'ok') throw new Error('The backup copy failed its integrity check.');
    } finally {
      copy.close();
    }
    return await readFile(temporary);
  } finally {
    await rm(temporary, { force: true });
  }
}

/**
 * Writes one consistent copy of the live database per day and keeps the latest ones.
 * The copy is checked before it replaces anything, so a failed run never removes a good backup.
 * Returns the new file name, or null when today's copy already exists.
 */
export async function backupDatabase(db, directory, { now = new Date(), keep = 7 } = {}) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const name = `riwaq-${now.toISOString().slice(0, 10)}.sqlite3`;
  const target = path.join(directory, name);
  if (await stat(target).catch(() => null)) return null;
  const temporary = path.join(directory, `.partial-${process.pid}-${Date.now()}`);
  try {
    // The copy holds account data: create it private before SQLite fills it.
    await (await open(temporary, 'wx', 0o600)).close();
    db.prepare('VACUUM INTO ?').run(temporary);
    const copy = new DatabaseSync(temporary, { readOnly: true });
    try {
      const result = copy.prepare('PRAGMA quick_check').get();
      if (Object.values(result)[0] !== 'ok') throw new Error('The backup copy failed its integrity check.');
    } finally {
      copy.close();
    }
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  const copies = (await readdir(directory)).filter((file) => NAME.test(file)).sort();
  for (const old of copies.slice(0, -keep)) await rm(path.join(directory, old), { force: true });
  return name;
}
