// Rules for a password someone chooses (sign-up, change, reset, or an account made by the administrator).
// Existing passwords keep working: these rules apply only when a new one is set.

const SYMBOL = /[!-/:-@[-`{-~]/;
const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890'];
const COMMON = ['password', 'passwd', 'qwerty', 'azerty', 'admin', 'welcome', 'letmein', 'iloveyou', 'monkey', 'dragon', 'master',
  'sunshine', 'princess', 'football', 'baseball', 'superman', 'batman', 'trustno1', 'abc123', 'login', 'secret', 'changeme',
  'onsbooking', 'riwaq', 'alaq'];
// Letters people swap in to look clever: P@ssw0rd is still "password".
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };

/** Four or more characters in a row, up or down the alphabet, the digits or a keyboard row (abcd, 4321, qwer). */
function hasRun(text) {
  const lower = text.toLowerCase();
  for (let i = 0; i + 4 <= lower.length; i += 1) {
    const part = lower.slice(i, i + 4);
    const codes = [...part].map((c) => c.charCodeAt(0));
    const alnum = /^[a-z]{4}$|^\d{4}$/.test(part);
    if (alnum && codes.every((code, k) => !k || code - codes[k - 1] === 1)) return true;
    if (alnum && codes.every((code, k) => !k || codes[k - 1] - code === 1)) return true;
    const reversed = [...part].reverse().join('');
    if (KEYBOARD_ROWS.some((row) => row.includes(part) || row.includes(reversed))) return true;
  }
  return false;
}

/**
 * What is wrong with a new password, in words a customer understands; empty when it is fine.
 * `about` holds the account's own details, which must not appear in the password.
 */
export function passwordProblems(password, { minimum = 8, email = '', phone = '', name = '' } = {}) {
  const value = String(password ?? '');
  const missing = [];
  if (!/[A-Z]/.test(value)) missing.push('حرف إنجليزي كبير (A-Z)');
  if (!/[a-z]/.test(value)) missing.push('حرف إنجليزي صغير (a-z)');
  if (!/\d/.test(value)) missing.push('رقم');
  if (!SYMBOL.test(value)) missing.push('رمز مثل ! @ # $ %');
  const problems = [];
  if (value.length < minimum) problems.push(`يجب أن تكون ${minimum} ${minimum > 10 ? 'حرفًا' : 'أحرف'} على الأقل`);
  if (missing.length) problems.push(`ينقصها: ${missing.join('، ')}`);
  if (/(.)\1{3}/u.test(value)) problems.push('فيها حرف أو رقم مكرر أربع مرات متتالية (مثل 1111)');
  if (hasRun(value)) problems.push('فيها تسلسل سهل مثل 1234 أو abcd أو qwer');
  const plain = value.toLowerCase().replace(/[013457@$!]/g, (c) => LEET[c] || c);
  const word = COMMON.find((item) => plain.includes(item) || value.toLowerCase().includes(item));
  if (word) problems.push('فيها كلمة مشهورة وسهلة التخمين');
  // Each part of the email name (sara.ali → sara, ali) and of the account name, and the phone number.
  const own = [...String(email).toLowerCase().split('@')[0].split(/[^a-z0-9]+/), ...String(name).toLowerCase().split(/\s+/)]
    .filter((part) => /^[a-z0-9]{4,}$/.test(part) || /^[a-z]{3}$/.test(part));
  const digits = String(phone).replace(/\D/g, '').slice(-8);
  if (own.some((part) => value.toLowerCase().includes(part)) || (digits.length === 8 && value.includes(digits))) {
    problems.push('فيها اسمك أو بريدك أو رقم هاتفك');
  }
  return problems;
}

/** Administrators guard the whole platform, so their passwords are longer. */
export const ADMIN_PASSWORD_MINIMUM = 12;
