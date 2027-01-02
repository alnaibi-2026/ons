// Discount codes for venue bookings, and the referral programme that rewards them.
//  - Platform codes (made by the administrator, and referral rewards) come out of the platform's commission: the
//    owner is paid as if there were no discount, and a discount never exceeds the commission, so the platform never
//    pays out of pocket. The part the platform funds is stored on the booking as platform_discount, in total terms.
//  - Owner codes (made by an owner for their venues) lower the price; the commission is taken on the lower price.
// A code counts as used by every booking that holds it, except requests that ended without payment.
import { randomBytes } from 'node:crypto';

const CODE = /^[A-Z0-9-]{4,20}$/;
const USED = "(status IN ('pending','awaiting_payment','confirmed') OR (status='cancelled' AND payment_status IN ('paid','refunded')))";
const round2 = (value) => Math.round(Number(value) * 100) / 100;
const floor2 = (value) => Math.floor(Number(value) * 100 + 1e-9) / 100;
const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function ensurePromoSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS promo_codes (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL CHECK (kind IN ('percent','fixed')),
    value REAL NOT NULL CHECK (value > 0),
    max_discount REAL NOT NULL DEFAULT 0,
    min_price REAL NOT NULL DEFAULT 0,
    funded_by TEXT NOT NULL CHECK (funded_by IN ('platform','owner')),
    owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    venue_id TEXT REFERENCES venues(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    starts_on TEXT NOT NULL DEFAULT '',
    ends_on TEXT NOT NULL DEFAULT '',
    max_uses INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    source TEXT NOT NULL DEFAULT 'manual',
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS promo_codes_owner ON promo_codes(owner_id);
  CREATE TABLE IF NOT EXISTS referral_codes (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    code TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS referrals (
    referred_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    referrer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','rewarded')),
    booking_id TEXT,
    created_at TEXT NOT NULL,
    rewarded_at TEXT
  );
  CREATE INDEX IF NOT EXISTS referrals_referrer ON referrals(referrer_id);
  CREATE TABLE IF NOT EXISTS referral_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL DEFAULT 0,
    amount REAL NOT NULL DEFAULT 5,
    valid_days INTEGER NOT NULL DEFAULT 180
  );
  INSERT OR IGNORE INTO referral_settings(id) VALUES(1);`);
}

/**
 * The discount a code gives on a rental price before tax. taxRate and commissionRate are percentages.
 * Returns { discount, platformDiscount, total } or { error }.
 */
// Platform codes are paid from the platform's commission, so they cannot give more than the commission on a booking.
export const PLATFORM_NOT_HERE = 'هذا الكود من عروض منصة أنس، ولا يشمل هذه القاعة: خصومات المنصة تُدفع من عمولتها، ولا عمولة لها على حجوزات هذه القاعة.';
export const PLATFORM_CAPPED = 'خُفّض الخصم إلى الحد المتاح: خصومات منصة أنس تُدفع من عمولتها على الحجز، ولا تتجاوزها.';

export function discountFor(promo, { price, taxRate, commissionRate }) {
  const rental = Number(price);
  const fullTotal = round2(rental + round2(rental * taxRate / 100));
  let discount = promo.kind === 'percent' ? rental * promo.value / 100 : Number(promo.value);
  if (promo.kind === 'percent' && promo.max_discount > 0) discount = Math.min(discount, promo.max_discount);
  discount = Math.min(discount, rental - 1);
  if (!(floor2(discount) > 0)) return { error: 'سعر هذا الحجز لا يسمح بخصم.' };
  const wanted = floor2(discount);
  if (promo.funded_by === 'platform') {
    // The total falls by the discount plus its tax; that fall must fit in the commission on the full total.
    const room = (fullTotal * commissionRate / 100) / (1 + taxRate / 100);
    discount = Math.min(discount, room);
  }
  discount = floor2(discount);
  if (!(discount > 0)) return { error: PLATFORM_NOT_HERE };
  const discounted = round2(rental - discount);
  const total = round2(discounted + round2(discounted * taxRate / 100));
  return { discount, platformDiscount: promo.funded_by === 'platform' ? round2(fullTotal - total) : 0, total, capped: discount < wanted };
}

export function createPromoCodes({ db, getNow, transaction, notify, audit, HttpError, todayFor }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };
  const now = () => getNow().toISOString();
  const settings = () => db.prepare('SELECT * FROM referral_settings WHERE id=1').get();
  const usesOf = (id, userId) => Number(db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE promo_code_id=? AND ${USED}${userId ? ' AND customer_id=?' : ''}`)
    .get(...[id, userId].filter(Boolean)).n);
  const view = (row) => ({
    ...row, value: Number(row.value), max_discount: Number(row.max_discount), min_price: Number(row.min_price),
    max_uses: Number(row.max_uses), active: Boolean(row.active), uses: usesOf(row.id),
  });

  /**
   * Finds the code a customer typed and checks it fits this booking; throws with the reason when it does not.
   * Returns the code row and its discount.
   */
  function apply({ code, user, venue, price, taxRate, date }) {
    const typed = String(code || '').trim().toUpperCase();
    failIf(!CODE.test(typed), 400, 'اكتب كود خصم صالحًا.', 'invalid_promo');
    const promo = db.prepare('SELECT * FROM promo_codes WHERE code=?').get(typed);
    failIf(!promo || !promo.active, 404, 'كود الخصم غير صحيح أو متوقف.', 'promo_not_found');
    const today = todayFor(venue.id);
    failIf(promo.starts_on && today < promo.starts_on, 409, 'لم يبدأ العمل بهذا الكود بعد.', 'promo_not_started');
    failIf(promo.ends_on && today > promo.ends_on, 409, 'انتهت صلاحية كود الخصم.', 'promo_expired');
    failIf(promo.user_id && promo.user_id !== user.id, 403, 'هذا الكود خاص بحساب آخر.', 'promo_personal');
    failIf(promo.funded_by === 'owner' && promo.owner_id !== venue.owner_id, 409, 'هذا الكود لا يشمل هذه القاعة.', 'promo_other_venue');
    failIf(promo.venue_id && promo.venue_id !== venue.id, 409, 'هذا الكود لا يشمل هذه القاعة.', 'promo_other_venue');
    failIf(promo.min_price > 0 && price < promo.min_price, 409, `يعمل هذا الكود على الحجوزات من ${Number(promo.min_price)} فأكثر.`, 'promo_min_price');
    failIf(promo.max_uses > 0 && usesOf(promo.id) >= promo.max_uses, 409, 'نفدت مرات استخدام هذا الكود.', 'promo_used_up');
    failIf(usesOf(promo.id, user.id) > 0, 409, 'استخدمت هذا الكود من قبل.', 'promo_used');
    failIf(!isIsoDate(date), 400, 'اختر تاريخ الحجز أولًا.', 'invalid_date');
    const result = discountFor(promo, { price, taxRate, commissionRate: Number(venue.commission_rate ?? 10) });
    failIf(result.error, 409, result.error, 'promo_not_applicable');
    return { promo, ...result };
  }

  function readCode(body, current = {}) {
    const code = String(body.code ?? current.code ?? '').trim().toUpperCase();
    failIf(!CODE.test(code), 400, 'الكود من 4 إلى 20 حرفًا إنجليزيًا كبيرًا أو رقمًا أو شرطة.', 'invalid_promo');
    const kind = body.kind ?? current.kind;
    failIf(!['percent', 'fixed'].includes(kind), 400, 'اختر نوع الخصم: نسبة أو مبلغ.', 'invalid_promo');
    const value = Number(body.value ?? current.value);
    failIf(!(value > 0) || (kind === 'percent' && value > 90) || value > 100000, 400, kind === 'percent' ? 'النسبة بين 1 و90.' : 'اكتب مبلغ خصم صالحًا.', 'invalid_promo');
    const maxDiscount = Number(body.max_discount ?? current.max_discount ?? 0);
    const minPrice = Number(body.min_price ?? current.min_price ?? 0);
    const maxUses = Number(body.max_uses ?? current.max_uses ?? 0);
    failIf(!(maxDiscount >= 0) || !(minPrice >= 0) || !Number.isInteger(maxUses) || maxUses < 0 || maxUses > 100000, 400, 'حدود الكود غير صالحة.', 'invalid_promo');
    const startsOn = String(body.starts_on ?? current.starts_on ?? '');
    const endsOn = String(body.ends_on ?? current.ends_on ?? '');
    failIf((startsOn && !isIsoDate(startsOn)) || (endsOn && !isIsoDate(endsOn)) || (startsOn && endsOn && startsOn > endsOn), 400, 'تواريخ الكود غير صالحة.', 'invalid_promo');
    const label = String(body.label ?? current.label ?? '').trim().slice(0, 80);
    return { code, kind, value, max_discount: maxDiscount, min_price: minPrice, max_uses: maxUses, starts_on: startsOn, ends_on: endsOn, label };
  }

  function insert(fields, extra) {
    failIf(db.prepare('SELECT 1 FROM promo_codes WHERE code=?').get(fields.code), 409, 'هذا الكود مستخدم. اختر كودًا آخر.', 'promo_taken');
    const id = `PC-${randomBytes(6).toString('hex')}`;
    db.prepare(`INSERT INTO promo_codes(id,code,label,kind,value,max_discount,min_price,funded_by,owner_id,venue_id,user_id,starts_on,ends_on,max_uses,active,source,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?)`).run(id, fields.code, fields.label, fields.kind, fields.value, fields.max_discount, fields.min_price,
      extra.funded_by, extra.owner_id || null, extra.venue_id || null, extra.user_id || null, fields.starts_on, fields.ends_on, fields.max_uses,
      extra.source || 'manual', extra.created_by || null, now(), now());
    return id;
  }

  // ---------- Referrals ----------

  function referralCodeOf(userId) {
    const existing = db.prepare('SELECT code FROM referral_codes WHERE user_id=?').get(userId);
    if (existing) return existing.code;
    for (;;) {
      const code = randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
      if (!db.prepare('SELECT 1 FROM referral_codes WHERE code=?').get(code)) {
        db.prepare('INSERT INTO referral_codes(user_id,code,created_at) VALUES(?,?,?)').run(userId, code, now());
        return code;
      }
    }
  }

  /** Records who invited a new account; called at sign-up. An unknown or own code is ignored. */
  function recordReferral(newUserId, code) {
    const typed = String(code || '').trim().toUpperCase();
    if (!typed || !/^[A-Z0-9]{4,12}$/.test(typed) || !settings().enabled) return;
    const referrer = db.prepare('SELECT user_id FROM referral_codes WHERE code=?').get(typed);
    if (!referrer || referrer.user_id === newUserId) return;
    db.prepare('INSERT OR IGNORE INTO referrals(referred_id,referrer_id,created_at) VALUES(?,?,?)').run(newUserId, referrer.user_id, now());
  }

  function rewardCode(userId, amount, days, label) {
    let code;
    do code = `HADIYA-${randomBytes(3).toString('hex').toUpperCase()}`; while (db.prepare('SELECT 1 FROM promo_codes WHERE code=?').get(code));
    const ends = new Date(getNow().getTime() + days * 86_400_000).toISOString().slice(0, 10);
    insert({ code, kind: 'fixed', value: amount, max_discount: 0, min_price: 0, max_uses: 1, starts_on: '', ends_on: ends, label },
      { funded_by: 'platform', user_id: userId, source: 'referral' });
    return { code, ends };
  }

  /**
   * Rewards both people once the invited customer's first paid booking has taken place and was kept.
   * Waiting for the event day stops a book-then-cancel from earning a reward.
   */
  function run() {
    const config = settings();
    if (!config.enabled) return;
    const muscatToday = new Date(getNow().getTime() + 4 * 3_600_000).toISOString().slice(0, 10);
    const pending = db.prepare(`SELECT r.*,(SELECT b.id FROM bookings b
        WHERE b.customer_id=r.referred_id AND b.status='confirmed' AND b.payment_status='paid'
        AND b.date < ? ORDER BY b.date LIMIT 1) AS booking_id_found
      FROM referrals r WHERE r.status='pending'`).all(muscatToday);
    for (const row of pending) {
      if (!row.booking_id_found) continue;
      transaction(db, () => {
        const changed = db.prepare("UPDATE referrals SET status='rewarded',booking_id=?,rewarded_at=? WHERE referred_id=? AND status='pending'")
          .run(row.booking_id_found, now(), row.referred_id).changes;
        if (!changed) return;
        const amount = Number(config.amount);
        for (const [userId, label] of [[row.referrer_id, 'مكافأة دعوة صديق'], [row.referred_id, 'هدية الانضمام بدعوة']]) {
          const reward = rewardCode(userId, amount, Number(config.valid_days), label);
          notify(db, userId, 'وصلتك هدية من أنس', `كود خصم ${reward.code} بقيمة تصل إلى ${amount} على حجزك القادم · صالح حتى ${reward.ends}`, '', { email: true });
        }
        audit(db, null, `مكافأة دعوة: ${row.referrer_id} دعا ${row.referred_id}`);
      });
    }
  }

  function referralView(userId, origin) {
    const config = settings();
    if (!config.enabled) return { enabled: false };
    const code = referralCodeOf(userId);
    const counts = db.prepare("SELECT COUNT(*) AS invited,SUM(status='rewarded') AS rewarded FROM referrals WHERE referrer_id=?").get(userId);
    return {
      enabled: true, code, link: `${origin}/?ref=${code}`, amount: Number(config.amount), valid_days: Number(config.valid_days),
      invited: Number(counts.invited || 0), rewarded: Number(counts.rewarded || 0),
      gifts: db.prepare(`SELECT code,value,ends_on,label FROM promo_codes WHERE user_id=? AND active=1 AND source='referral' ORDER BY created_at DESC`).all(userId)
        .filter((gift) => !usesOf(db.prepare('SELECT id FROM promo_codes WHERE code=?').get(gift.code).id))
        .map((gift) => ({ ...gift, value: Number(gift.value) })),
    };
  }

  // ---------- Routes ----------

  async function handle({ method, pathname, user, readBody, origin }) {
    if (method === 'POST' && pathname === '/api/promo/check') {
      failIf(user?.role !== 'customer' || user.is_guest, 403, 'سجّل الدخول لاستخدام كود الخصم.', 'registration_required');
      const body = await readBody();
      const venue = db.prepare("SELECT * FROM venues WHERE id=? AND status='active'").get(String(body.venue_id || ''));
      failIf(!venue, 404, 'القاعة غير متاحة.', 'not_found');
      const market = db.prepare('SELECT tax FROM markets WHERE code=?').get(venue.market_code);
      const price = Number(body.price);
      failIf(!(price > 0), 400, 'اختر الباقة والتاريخ أولًا.', 'invalid_price');
      const result = apply({ code: body.code, user, venue, price, taxRate: Number(market?.tax || 0), date: body.date });
      return { status: 200, body: { code: result.promo.code, discount: result.discount, total: result.total, funded_by: result.promo.funded_by, label: result.promo.label, note: result.capped ? PLATFORM_CAPPED : '' } };
    }

    if (pathname === '/api/account/referral' && method === 'GET') {
      failIf(!user || user.is_guest || user.role === 'admin', 403, 'سجّل الدخول لترى رابط الدعوة.', 'forbidden');
      return { status: 200, body: { referral: referralView(user.id, origin) } };
    }

    if (pathname === '/api/admin/referral' && (method === 'GET' || method === 'PUT')) {
      failIf(user?.role !== 'admin', 403, 'للإدارة فقط.', 'forbidden');
      if (method === 'PUT') {
        const body = await readBody();
        const amount = Number(body.amount);
        const days = Number(body.valid_days);
        failIf(typeof body.enabled !== 'boolean' || !(amount > 0) || amount > 1000 || !Number.isInteger(days) || days < 7 || days > 730,
          400, 'المكافأة بين 0.1 و1000، والصلاحية بين 7 و730 يومًا.', 'invalid_referral');
        db.prepare('UPDATE referral_settings SET enabled=?,amount=?,valid_days=? WHERE id=1').run(body.enabled ? 1 : 0, amount, days);
        audit(db, user.id, `إعداد دعوة صديق: ${body.enabled ? 'مفعّل' : 'متوقف'} · ${amount} · ${days} يومًا`);
      }
      const counts = db.prepare("SELECT COUNT(*) AS invited,SUM(status='rewarded') AS rewarded FROM referrals").get();
      return { status: 200, body: { referral: { ...settings(), enabled: Boolean(settings().enabled), invited: Number(counts.invited || 0), rewarded: Number(counts.rewarded || 0) } } };
    }

    const scope = pathname.startsWith('/api/admin/promo-codes') ? 'admin' : pathname.startsWith('/api/owner/promo-codes') ? 'owner' : '';
    if (!scope) return undefined;
    failIf(user?.role !== scope, 403, scope === 'admin' ? 'للإدارة فقط.' : 'لأصحاب القاعات فقط.', 'forbidden');
    const base = `/api/${scope}/promo-codes`;
    const list = () => (scope === 'admin'
      ? db.prepare("SELECT p.*,v.name AS venue_name,u.name AS owner_name FROM promo_codes p LEFT JOIN venues v ON v.id=p.venue_id LEFT JOIN users u ON u.id=p.owner_id WHERE p.source<>'referral' ORDER BY p.created_at DESC").all()
      : db.prepare("SELECT p.*,v.name AS venue_name FROM promo_codes p LEFT JOIN venues v ON v.id=p.venue_id WHERE p.owner_id=? AND p.funded_by='owner' ORDER BY p.created_at DESC").all(user.id)).map(view);
    if (method === 'GET' && pathname === base) return { status: 200, body: { promoCodes: list() } };
    if (method === 'POST' && pathname === base) {
      const body = await readBody();
      const fields = readCode(body);
      let venueId = body.venue_id ? String(body.venue_id) : '';
      if (venueId) {
        const venue = db.prepare('SELECT id,owner_id FROM venues WHERE id=?').get(venueId);
        failIf(!venue || (scope === 'owner' && venue.owner_id !== user.id), 404, 'القاعة غير موجودة.', 'not_found');
      } else if (scope === 'owner') {
        failIf(!db.prepare('SELECT 1 FROM venues WHERE owner_id=?').get(user.id), 409, 'أضف قاعة أولًا.', 'no_venue');
        venueId = '';
      }
      const id = transaction(db, () => insert(fields, { funded_by: scope === 'admin' ? 'platform' : 'owner', owner_id: scope === 'owner' ? user.id : null, venue_id: venueId, created_by: user.id }));
      audit(db, user.id, `كود خصم جديد ${fields.code} (${fields.kind === 'percent' ? `${fields.value}%` : fields.value})`);
      return { status: 201, body: { id, promoCodes: list() } };
    }
    const item = pathname.match(new RegExp(`^${base}/([A-Za-z0-9_-]+)$`));
    if (item && method === 'PATCH') {
      const current = db.prepare('SELECT * FROM promo_codes WHERE id=?').get(item[1]);
      failIf(!current || (scope === 'owner' && current.owner_id !== user.id) || current.source === 'referral', 404, 'الكود غير موجود.', 'not_found');
      const body = await readBody();
      if (typeof body.active === 'boolean' && Object.keys(body).length === 1) {
        db.prepare('UPDATE promo_codes SET active=?,updated_at=? WHERE id=?').run(body.active ? 1 : 0, now(), current.id);
        audit(db, user.id, `${body.active ? 'تشغيل' : 'إيقاف'} كود الخصم ${current.code}`);
      } else {
        const fields = readCode({ ...body, code: current.code }, current);
        db.prepare(`UPDATE promo_codes SET label=?,kind=?,value=?,max_discount=?,min_price=?,starts_on=?,ends_on=?,max_uses=?,updated_at=? WHERE id=?`)
          .run(fields.label, fields.kind, fields.value, fields.max_discount, fields.min_price, fields.starts_on, fields.ends_on, fields.max_uses, now(), current.id);
        audit(db, user.id, `تعديل كود الخصم ${current.code}`);
      }
      return { status: 200, body: { promoCodes: list() } };
    }
    return undefined;
  }

  return { handle, apply, recordReferral, run, referralView };
}
