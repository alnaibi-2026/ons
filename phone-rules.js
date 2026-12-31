/**
 * Phone numbers for the countries the platform runs in. Each active market accepts numbers with its own dialing code,
 * length and first digits, so switching a country on lets its people sign up with their own numbers.
 */

/** Dialing code, number of local digits and the digits a mobile number starts with, per market code. */
export const PHONE_RULES = {
  OM: { dial: '968', length: 8, starts: '79' },
  SA: { dial: '966', length: 9, starts: '5' },
  AE: { dial: '971', length: 9, starts: '5' },
  KW: { dial: '965', length: 8, starts: '569' },
  QA: { dial: '974', length: 8, starts: '3567' },
  BH: { dial: '973', length: 8, starts: '36' },
};

export const DEFAULT_PHONE_COUNTRIES = [{ country: 'OM', name: 'سلطنة عُمان', ...PHONE_RULES.OM }];

/** The active markets that have phone rules, Oman first. Oman alone when none is active. */
export function phoneCountriesFrom(db) {
  const rows = db.prepare("SELECT * FROM markets WHERE active=1 ORDER BY CASE code WHEN 'OM' THEN 0 ELSE 1 END, code").all();
  const countries = rows.map((row) => marketPhone(row)).filter(Boolean);
  return countries.length ? countries : DEFAULT_PHONE_COUNTRIES;
}

/** A market's phone rule: the one the administrator saved, else the ready one for its code; null when it has none. */
export function marketPhone(row) {
  const saved = row.phone_dial && Number(row.phone_length) && row.phone_starts
    ? { dial: String(row.phone_dial), length: Number(row.phone_length), starts: String(row.phone_starts) }
    : PHONE_RULES[row.code];
  return saved ? { country: row.code, name: row.name, ...saved } : null;
}

const localPattern = (country) => new RegExp(`^[${country.starts}]\\d{${country.length - 1}}$`);

/** A number in full international form, "+" and digits. Local digits get the first country's code. */
export function normalizePhoneFor(phone, countries = DEFAULT_PHONE_COUNTRIES) {
  let digits = String(phone || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return `+${digits.slice(1).replace(/\D/g, '')}`;
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;
  digits = digits.replace(/\D/g, '');
  for (const country of countries) {
    if (digits.startsWith(country.dial) && localPattern(country).test(digits.slice(country.dial.length))) return `+${digits}`;
  }
  const local = countries.find((country) => localPattern(country).test(digits));
  return local ? `+${local.dial}${digits}` : digits;
}

/** The country a full number belongs to, when it is a valid mobile number there. */
export function phoneCountryOf(phone, countries = DEFAULT_PHONE_COUNTRIES) {
  const value = String(phone || '');
  return countries.find((country) => value.startsWith(`+${country.dial}`) && localPattern(country).test(value.slice(country.dial.length + 1))) || null;
}

export const phoneValid = (phone, countries = DEFAULT_PHONE_COUNTRIES) => Boolean(phoneCountryOf(phone, countries));

/** What to type, in words: the length and first digits for one country, or a general line for several. */
export function phoneHint(countries = DEFAULT_PHONE_COUNTRIES) {
  if (countries.length !== 1) return 'أدخل رقم هاتف صحيحًا للدولة التي تختار رمزها.';
  const [country] = countries;
  return `أدخل رقم هاتف صحيحًا من ${country.length} أرقام يبدأ بـ ${[...country.starts].join(' أو ')}.`;
}
