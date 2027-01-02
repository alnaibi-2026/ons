// A venue's price by date: an owner raises or lowers the package price on some weekdays (Thursday and Friday
// dearer, quiet days cheaper) and in seasons (Eid, summer). A season covers its days instead of the weekday rule.
// The same calculation runs in the browser (app-engage.js) and the phone app (pricing_rules.dart): keep them equal.

export const WEEKDAY_NAMES = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const SEASON_LIMIT = 20;
const MIN_PERCENT = -50;
const MAX_PERCENT = 100;

const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export function emptyPricingRules() {
  return { weekdays: [0, 0, 0, 0, 0, 0, 0], seasons: [] };
}

/** Stored rules read back, with anything malformed dropped. */
export function parsePricingRules(value) {
  let raw = value;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw || '{}'); } catch { raw = {}; }
  }
  const rules = emptyPricingRules();
  if (Array.isArray(raw?.weekdays)) {
    rules.weekdays = rules.weekdays.map((_, day) => {
      const percent = Number(raw.weekdays[day]);
      return Number.isInteger(percent) && percent >= MIN_PERCENT && percent <= MAX_PERCENT ? percent : 0;
    });
  }
  if (Array.isArray(raw?.seasons)) {
    rules.seasons = raw.seasons.filter((season) => isIsoDate(season?.from) && isIsoDate(season?.to) && season.from <= season.to
      && Number.isInteger(Number(season.percent)))
      .map((season) => ({ name: String(season.name || '').slice(0, 40), from: season.from, to: season.to, percent: Number(season.percent) }))
      .slice(0, SEASON_LIMIT);
  }
  return rules;
}

/** Checks rules an owner sends; `fail(message)` throws. Returns them in stored form. */
export function validatePricingRules(body, fail, today = '') {
  if (!body || typeof body !== 'object') fail('أرسل قواعد التسعير.');
  const weekdays = Array.isArray(body.weekdays) ? body.weekdays : [];
  if (weekdays.length !== 7) fail('حدد نسبة لكل يوم من أيام الأسبوع (صفر يعني السعر العادي).');
  const checkPercent = (value, label) => {
    const percent = Number(value);
    if (!Number.isInteger(percent) || percent < MIN_PERCENT || percent > MAX_PERCENT) {
      fail(`نسبة ${label} يجب أن تكون عددًا صحيحًا بين ${MIN_PERCENT} و${MAX_PERCENT}.`);
    }
    return percent;
  };
  const rules = { weekdays: weekdays.map((value, day) => checkPercent(value, WEEKDAY_NAMES[day])), seasons: [] };
  const seasons = Array.isArray(body.seasons) ? body.seasons : [];
  if (seasons.length > SEASON_LIMIT) fail(`الحد الأقصى ${SEASON_LIMIT} موسمًا.`);
  for (const season of seasons) {
    const name = String(season?.name || '').trim();
    if (name.length < 2 || name.length > 40) fail('اكتب اسمًا للموسم من حرفين إلى 40 حرفًا.');
    if (!isIsoDate(season.from) || !isIsoDate(season.to) || season.from > season.to) fail(`تواريخ موسم «${name}» غير صالحة.`);
    if (today && season.to < today) fail(`موسم «${name}» انتهى. احذفه أو غيّر تواريخه.`);
    const days = (Date.parse(`${season.to}T00:00:00Z`) - Date.parse(`${season.from}T00:00:00Z`)) / 86_400_000 + 1;
    if (days > 180) fail(`موسم «${name}» أطول من 180 يومًا.`);
    rules.seasons.push({ name, from: season.from, to: season.to, percent: checkPercent(season.percent, `موسم «${name}»`) });
  }
  rules.seasons.sort((a, b) => a.from.localeCompare(b.from));
  for (let index = 1; index < rules.seasons.length; index += 1) {
    if (rules.seasons[index].from <= rules.seasons[index - 1].to) {
      fail(`موسما «${rules.seasons[index - 1].name}» و«${rules.seasons[index].name}» متداخلان.`);
    }
  }
  return rules;
}

/** The rule that applies on a date: { percent, label }, with percent 0 when the normal price applies. */
export function ruleForDate(rules, date) {
  const parsed = parsePricingRules(rules);
  if (!isIsoDate(date)) return { percent: 0, label: '' };
  const season = parsed.seasons.find((item) => item.from <= date && date <= item.to);
  if (season) return { percent: season.percent, label: season.percent ? season.name : '' };
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  const percent = parsed.weekdays[day];
  return { percent, label: percent ? WEEKDAY_NAMES[day] : '' };
}

/** A package price on a date, rounded to the nearest whole unit so prices stay readable. */
export function priceForDate(basePrice, rules, date) {
  const { percent, label } = ruleForDate(rules, date);
  const base = Number(basePrice);
  if (!percent) return { price: base, percent: 0, label: '' };
  return { price: Math.max(1, Math.round(base * (100 + percent) / 100)), percent, label };
}

export const hasPricingRules = (rules) => {
  const parsed = parsePricingRules(rules);
  return parsed.weekdays.some(Boolean) || parsed.seasons.some((season) => season.percent);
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
