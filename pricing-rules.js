// A venue's price by date: an owner adds to or takes from the package price a fixed amount on some weekdays
// (Thursday and Friday dearer, quiet days cheaper) and in seasons (Eid, summer), for example +20 rials.
// A season covers its days instead of the weekday rule.
// The same calculation runs in the browser (app-engage.js) and the phone app (engage.dart): keep them equal.

export const WEEKDAY_NAMES = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const SEASON_LIMIT = 20;
const MAX_AMOUNT = 10_000;

const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
// Amounts keep up to three decimals (baisa); the same rounding runs on every side.
const round3 = (value) => Math.round(value * 1000) / 1000;
const validAmount = (value) => Number.isFinite(value) && Math.abs(value) <= MAX_AMOUNT;

export function emptyPricingRules() {
  return { unit: 'amount', weekdays: [0, 0, 0, 0, 0, 0, 0], seasons: [] };
}

/**
 * Stored rules read back, with anything malformed dropped. Rules saved before amounts replaced percentages
 * (no `unit`) are dropped too, so no old percentage is ever read as rials.
 */
export function parsePricingRules(value) {
  let raw = value;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw || '{}'); } catch { raw = {}; }
  }
  const rules = emptyPricingRules();
  if (raw?.unit !== 'amount') return rules;
  if (Array.isArray(raw.weekdays)) {
    rules.weekdays = rules.weekdays.map((_, day) => {
      const amount = Number(raw.weekdays[day]);
      return validAmount(amount) ? round3(amount) : 0;
    });
  }
  if (Array.isArray(raw.seasons)) {
    rules.seasons = raw.seasons.filter((season) => isIsoDate(season?.from) && isIsoDate(season?.to) && season.from <= season.to
      && validAmount(Number(season.amount)))
      .map((season) => ({ name: String(season.name || '').slice(0, 40), from: season.from, to: season.to, amount: round3(Number(season.amount)) }))
      .slice(0, SEASON_LIMIT);
  }
  return rules;
}

/** Checks rules an owner sends; `fail(message)` throws. Returns them in stored form. */
export function validatePricingRules(body, fail, today = '') {
  if (!body || typeof body !== 'object') fail('أرسل قواعد التسعير.');
  const weekdays = Array.isArray(body.weekdays) ? body.weekdays : [];
  if (weekdays.length !== 7) fail('حدد مبلغًا لكل يوم من أيام الأسبوع (صفر يعني السعر العادي).');
  const checkAmount = (value, label) => {
    const amount = Number(value ?? 0);
    if (!validAmount(amount)) fail(`مبلغ ${label} يجب أن يكون بين -${MAX_AMOUNT} و${MAX_AMOUNT}.`);
    return round3(amount);
  };
  const rules = { unit: 'amount', weekdays: weekdays.map((value, day) => checkAmount(value, WEEKDAY_NAMES[day])), seasons: [] };
  const seasons = Array.isArray(body.seasons) ? body.seasons : [];
  if (seasons.length > SEASON_LIMIT) fail(`الحد الأقصى ${SEASON_LIMIT} موسمًا.`);
  for (const season of seasons) {
    const name = String(season?.name || '').trim();
    if (name.length < 2 || name.length > 40) fail('اكتب اسمًا للموسم من حرفين إلى 40 حرفًا.');
    if (!isIsoDate(season.from) || !isIsoDate(season.to) || season.from > season.to) fail(`تواريخ موسم «${name}» غير صالحة.`);
    if (today && season.to < today) fail(`موسم «${name}» انتهى. احذفه أو غيّر تواريخه.`);
    const days = (Date.parse(`${season.to}T00:00:00Z`) - Date.parse(`${season.from}T00:00:00Z`)) / 86_400_000 + 1;
    if (days > 180) fail(`موسم «${name}» أطول من 180 يومًا.`);
    rules.seasons.push({ name, from: season.from, to: season.to, amount: checkAmount(season.amount, `موسم «${name}»`) });
  }
  rules.seasons.sort((a, b) => a.from.localeCompare(b.from));
  for (let index = 1; index < rules.seasons.length; index += 1) {
    if (rules.seasons[index].from <= rules.seasons[index - 1].to) {
      fail(`موسما «${rules.seasons[index - 1].name}» و«${rules.seasons[index].name}» متداخلان.`);
    }
  }
  return rules;
}

/** The rule that applies on a date: { amount, label }, with amount 0 when the normal price applies. */
export function ruleForDate(rules, date) {
  const parsed = parsePricingRules(rules);
  if (!isIsoDate(date)) return { amount: 0, label: '' };
  const season = parsed.seasons.find((item) => item.from <= date && date <= item.to);
  if (season) return { amount: season.amount, label: season.amount ? season.name : '' };
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  const amount = parsed.weekdays[day];
  return { amount, label: amount ? WEEKDAY_NAMES[day] : '' };
}

/** A package price on a date: the package price plus the day's or season's amount, never below 1. */
export function priceForDate(basePrice, rules, date) {
  const { amount, label } = ruleForDate(rules, date);
  const base = Number(basePrice);
  if (!amount) return { price: base, amount: 0, label: '' };
  return { price: Math.max(1, round3(base + amount)), amount, label };
}

export const hasPricingRules = (rules) => {
  const parsed = parsePricingRules(rules);
  return parsed.weekdays.some(Boolean) || parsed.seasons.some((season) => season.amount);
};

/** Columns that record how a booking's price came about: the rule, a quote, a discount code. */
export function ensureBookingPriceColumns(db) {
  const add = (table, columns) => {
    const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
    for (const [name, definition] of columns) if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  };
  add('venues', [['pricing_rules', "TEXT NOT NULL DEFAULT ''"]]);
  add('bookings', [
    ['base_price', 'REAL NOT NULL DEFAULT 0'],
    ['price_rule', "TEXT NOT NULL DEFAULT ''"],
    ['quote_id', "TEXT NOT NULL DEFAULT ''"],
    ['promo_code', "TEXT NOT NULL DEFAULT ''"],
    ['promo_code_id', "TEXT NOT NULL DEFAULT ''"],
    ['discount', 'REAL NOT NULL DEFAULT 0'],
    ['platform_discount', 'REAL NOT NULL DEFAULT 0'],
  ]);
}
