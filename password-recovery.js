const WINDOW_MS = 15 * 60_000;
const MAX_CODES = 5;

/** Limits how many codes one address can receive, which also bounds how many guesses an attacker gets. */
export function createCodeLimiter(getNow, HttpError, maxCodes = MAX_CODES, windowMs = WINDOW_MS, refusal = null) {
  const requests = new Map();
  return (key) => {
    const time = getNow().getTime();
    if (requests.size > 10_000) {
      for (const [entry, times] of requests) if (time - times.at(-1) >= windowMs) requests.delete(entry);
    }
    const recent = (requests.get(key) || []).filter((entry) => time - entry < windowMs);
    if (recent.length >= maxCodes) {
      throw new HttpError(429, refusal?.message || 'طلبت رموزًا كثيرة. انتظر ربع ساعة ثم أعد المحاولة.', refusal?.code || 'otp_rate_limited');
    }
    requests.set(key, [...recent, time]);
  };
}

/** Accounts that may reset a password, by email or by a proven phone number. Administrators cannot: that would bypass two-factor sign-in. */
export const findRecoverableUser = (db, identifier, channel = 'email') => (channel === 'phone'
  ? db.prepare("SELECT id FROM users WHERE phone=? AND phone_verified=1 AND active=1 AND role<>'admin'").get(identifier)
  : db.prepare("SELECT id FROM users WHERE email=? AND active=1 AND role<>'admin'").get(identifier));

export async function resetPassword({ db, email, channel = 'email', code, newPassword, getNow, hash, secureEqual, passwordHash, transaction, audit, HttpError }) {
  const identifierHash = hash(`reset:${email}`);
  const invalid = () => new HttpError(400, 'رمز التحقق غير صحيح أو منتهي. اطلب رمزًا جديدًا.', 'invalid_verification_code');
  if (!/^\d{6}$/.test(code)) throw invalid();
  const record = db.prepare(`SELECT * FROM verification_codes WHERE channel=? AND identifier_hash=?
    AND expires_at>? ORDER BY created_at DESC LIMIT 1`).get(channel, identifierHash, Math.floor(getNow().getTime() / 1000));
  if (!record) throw invalid();
  if (record.attempts >= 5) throw new HttpError(429, 'تجاوزت محاولات رمز التحقق. اطلب رمزًا جديدًا.', 'otp_attempts');
  if (!secureEqual(hash(code), record.code_hash)) {
    db.prepare('UPDATE verification_codes SET attempts=attempts+1 WHERE id=?').run(record.id);
    throw invalid();
  }
  const user = findRecoverableUser(db, email, channel);
  if (!user) throw invalid();
  const passwordHashValue = await passwordHash(newPassword);
  transaction(db, () => {
    // Deleting the code first makes it single-use even when two requests race.
    if (!db.prepare('DELETE FROM verification_codes WHERE id=?').run(record.id).changes) throw invalid();
    db.prepare(`UPDATE users SET password_hash=?${channel === 'email' ? ',email_verified=1' : ''} WHERE id=?`).run(passwordHashValue, user.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
    audit(db, user.id, channel === 'phone' ? 'استعادة كلمة المرور برمز واتساب' : 'استعادة كلمة المرور عبر البريد');
  });
}
