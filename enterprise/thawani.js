import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const credentialTable = (live) => (live ? 'thawani_live_credentials' : 'thawani_sandbox_credentials');

export function ensureThawaniSchema(db) {
  for (const live of [false, true]) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${credentialTable(live)} (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      iv TEXT NOT NULL,
      tag TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
  }
}

export const isThawaniEncryptionKey = (value) => typeof value === 'string'
  && /^[A-Za-z0-9+/]{43}=$/.test(value) && Buffer.from(value, 'base64').toString('base64') === value;

export function createThawaniCredentialStore(db, masterKey, HttpError, { live = false } = {}) {
  const table = credentialTable(live);
  function encryptionKey() {
    if (typeof masterKey !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(masterKey)) {
      throw new HttpError(503, 'يجب إعداد مفتاح تشفير ثواني على الخادم أولاً.', 'thawani_encryption_key_missing');
    }
    const key = Buffer.from(masterKey, 'base64');
    if (key.length !== 32 || key.toString('base64') !== masterKey) {
      throw new HttpError(503, 'مفتاح تشفير ثواني غير صالح.', 'thawani_encryption_key_invalid');
    }
    return key;
  }

  function read() {
    const row = db.prepare(`SELECT iv,tag,ciphertext,updated_at FROM ${table} WHERE id=1`).get();
    if (!row) return null;
    const key = encryptionKey();
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(row.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(row.tag, 'base64'));
      const plaintext = Buffer.concat([decipher.update(Buffer.from(row.ciphertext, 'base64')), decipher.final()]);
      return { ...JSON.parse(plaintext.toString('utf8')), updated_at: row.updated_at };
    } catch {
      throw new HttpError(503, 'تعذر فتح إعدادات ثواني؛ تحقق من مفتاح التشفير على الخادم.', 'thawani_credentials_unavailable');
    }
  }

  function status() {
    const row = db.prepare(`SELECT updated_at FROM ${table} WHERE id=1`).get();
    if (row) read();
    return { configured: Boolean(row), encryption_configured: isThawaniEncryptionKey(masterKey), updated_at: row?.updated_at || null };
  }

  function save(publicKey, secretKey, now) {
    const key = encryptionKey();
    if (db.prepare(`SELECT 1 FROM ${table} WHERE id=1`).get()) read();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ publicKey, secretKey }), 'utf8'), cipher.final()]);
    db.prepare(`INSERT INTO ${table}(id,iv,tag,ciphertext,updated_at)
      VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      iv=excluded.iv,tag=excluded.tag,ciphertext=excluded.ciphertext,updated_at=excluded.updated_at`)
      .run(iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64'), now);
  }

  return { status, save, read };
}
