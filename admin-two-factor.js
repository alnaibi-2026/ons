import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';

export function ensureAdminTwoFactorSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS admin_two_factor (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    ciphertext TEXT NOT NULL,
    iv TEXT NOT NULL,
    tag TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
    pending_session TEXT NOT NULL DEFAULT '',
    pending_expires INTEGER NOT NULL DEFAULT 0,
    last_counter INTEGER NOT NULL DEFAULT -1
  );
  CREATE TABLE IF NOT EXISTS admin_recovery_codes (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    PRIMARY KEY (user_id, code_hash)
  );`);
}

export function createAdminTwoFactor(db, masterKey, HttpError, clock) {
  const configured = typeof masterKey === 'string'
    && /^[A-Za-z0-9+/]{43}=$/.test(masterKey)
    && Buffer.from(masterKey, 'base64').toString('base64') === masterKey;
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const nowSeconds = () => Math.floor(clock().getTime() / 1000);
  const normalizeCode = (value) => typeof value === 'string' ? value.replace(/[\s-]/g, '').toUpperCase() : '';

  function key() {
    if (!configured) throw new HttpError(503, 'يجب إعداد مفتاح تشفير التحقق بخطوتين على الخادم أولًا.', 'two_factor_key_missing');
    return Buffer.from(masterKey, 'base64');
  }

  function encrypt(secret) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key(), iv);
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return [ciphertext.toString('base64'), iv.toString('base64'), cipher.getAuthTag().toString('base64')];
  }

  function decrypt(row) {
    const encryptionKey = key();
    try {
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(row.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(row.tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(row.ciphertext, 'base64')), decipher.final()]).toString('utf8');
    } catch {
      throw new HttpError(503, 'تعذر فتح مفتاح التحقق بخطوتين. راجع مفتاح التشفير على الخادم.', 'two_factor_key_invalid');
    }
  }

  function counter(row, token) {
    if (!/^\d{6}$/.test(token)) return null;
    const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(decrypt(row)), digits: 6, period: 30, algorithm: 'SHA1' });
    const timestamp = clock().getTime();
    const delta = totp.validate({ token, timestamp, window: 1 });
    return delta === null ? null : Math.floor(timestamp / 30000) + delta;
  }

  function status(userId) {
    const row = db.prepare('SELECT enabled FROM admin_two_factor WHERE user_id=?').get(userId);
    return { enabled: Boolean(row?.enabled), encryption_configured: configured };
  }

  async function begin(user, sessionTokenHash) {
    const existing = db.prepare('SELECT enabled FROM admin_two_factor WHERE user_id=?').get(user.id);
    if (existing?.enabled) throw new HttpError(409, 'التحقق بخطوتين مفعّل بالفعل.', 'two_factor_enabled');
    const secret = new OTPAuth.Secret({ size: 20 });
    const totp = new OTPAuth.TOTP({ issuer: 'Ons', label: user.email, secret, digits: 6, period: 30, algorithm: 'SHA1' });
    const encrypted = encrypt(secret.base32);
    const qr = await QRCode.toDataURL(totp.toString(), { errorCorrectionLevel: 'M', margin: 2 });
    const changed = db.prepare(`INSERT INTO admin_two_factor(user_id,ciphertext,iv,tag,pending_session,pending_expires)
      VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET ciphertext=excluded.ciphertext,
      iv=excluded.iv,tag=excluded.tag,pending_session=excluded.pending_session,pending_expires=excluded.pending_expires
      WHERE admin_two_factor.enabled=0`).run(user.id, ...encrypted, sessionTokenHash, nowSeconds() + 600);
    if (!changed.changes) throw new HttpError(409, 'التحقق بخطوتين مفعّل بالفعل.', 'two_factor_enabled');
    return { secret: secret.base32, qr };
  }

  function activate(userId, sessionTokenHash, input) {
    const row = db.prepare('SELECT * FROM admin_two_factor WHERE user_id=?').get(userId);
    if (!row || row.enabled || row.pending_session !== sessionTokenHash || row.pending_expires <= nowSeconds()) {
      throw new HttpError(409, 'انتهت جلسة إعداد التحقق. ابدأ الإعداد مجددًا.', 'two_factor_setup_expired');
    }
    const value = counter(row, normalizeCode(input));
    if (value === null) throw new HttpError(400, 'رمز التحقق غير صحيح.', 'invalid_two_factor_code');
    const codes = Array.from({ length: 10 }, () => randomBytes(10).toString('hex').toUpperCase());
    db.exec('BEGIN IMMEDIATE');
    try {
      const changed = db.prepare(`UPDATE admin_two_factor SET enabled=1,pending_session='',pending_expires=0,last_counter=?
        WHERE user_id=? AND enabled=0 AND pending_session=? AND pending_expires>?`).run(value, userId, sessionTokenHash, nowSeconds());
      if (!changed.changes) throw new HttpError(409, 'تغير إعداد التحقق. ابدأ الإعداد مجددًا.', 'two_factor_setup_expired');
      const insert = db.prepare('INSERT INTO admin_recovery_codes(user_id,code_hash) VALUES(?,?)');
      for (const code of codes) insert.run(userId, digest(code));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return codes.map((code) => code.match(/.{1,5}/g).join('-'));
  }

  function consume(userId, input) {
    const row = db.prepare('SELECT * FROM admin_two_factor WHERE user_id=? AND enabled=1').get(userId);
    if (!row) return false;
    const token = normalizeCode(input);
    if (/^[A-F0-9]{20}$/.test(token)) {
      return Boolean(db.prepare('DELETE FROM admin_recovery_codes WHERE user_id=? AND code_hash=?').run(userId, digest(token)).changes);
    }
    const value = counter(row, token);
    if (value === null) return false;
    return Boolean(db.prepare('UPDATE admin_two_factor SET last_counter=? WHERE user_id=? AND enabled=1 AND last_counter<?')
      .run(value, userId, value).changes);
  }

  function disable(userId) {
    db.prepare('DELETE FROM admin_recovery_codes WHERE user_id=?').run(userId);
    db.prepare('DELETE FROM admin_two_factor WHERE user_id=?').run(userId);
  }

  return { status, begin, activate, consume, disable };
}
