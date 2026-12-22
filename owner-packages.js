import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { HttpError } from './http-error.js';

/**
 * Paid packages for venue owners and service providers: ad slots, subscriptions that feature a venue and rank it higher,
 * and a one-time registration fee. The administrator sets every name, duration and price.
 * Orders are paid through Thawani (activated by Thawani's own answer) or by bank transfer (activated by the admin).
 */

export const AD_PLACEMENTS = ['search_top', 'search_inline', 'offers'];
/** Where a service provider's ad can appear: the top of the customers' event services page. */
export const SERVICE_AD_PLACEMENTS = ['services_top'];
const PACKAGE_KINDS = ['ad', 'subscription'];
/** Who a package is sold to: venue owners (for a venue) or service providers (for a service). */
const PACKAGE_AUDIENCES = ['owner', 'provider'];
const SETTINGS_KEY = 'owner_packages';
const DEFAULT_SETTINGS = {
  registration_fee: 0, registration_roles: ['owner', 'provider'], registration_days: 0, renewal_reminder_days: 7,
  bank_name: '', bank_account_name: '', bank_iban: '',
};
/** An order can be renewed from this many days before it ends until this many days after. */
const RENEW_BEFORE_DAYS = 30;
const RENEW_AFTER_DAYS = 60;
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const MAX_AD_IMAGE_BYTES = 5 * 1024 * 1024;
/** Request size for a JSON body that carries a picture as base64 (a third larger than the file). */
export const imageBodyLimit = (bytes) => Math.ceil(bytes * 1.4) + 32 * 1024;
export const AD_IMAGE_BODY_LIMIT = imageBodyLimit(MAX_AD_IMAGE_BYTES);
const DAY_MS = 24 * 60 * 60 * 1000;

export function ensureOwnerPackagesSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS owner_packages (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('ad','subscription')),
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    placement TEXT NOT NULL DEFAULT '',
    duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 730),
    price REAL NOT NULL CHECK (price >= 0),
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS package_orders (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('ad','subscription','registration')),
    package_id TEXT,
    package_name TEXT NOT NULL,
    placement TEXT NOT NULL DEFAULT '',
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    owner_role TEXT NOT NULL DEFAULT 'owner',
    venue_id TEXT REFERENCES venues(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    price REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'OMR',
    duration_days INTEGER NOT NULL DEFAULT 0,
    starts_on TEXT NOT NULL DEFAULT '',
    ends_on TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment','active','cancelled','rejected')),
    payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','pending_review','paid','waived')),
    payment_method TEXT NOT NULL DEFAULT '',
    receipt_path TEXT NOT NULL DEFAULT '',
    review_reason TEXT NOT NULL DEFAULT '',
    reference TEXT NOT NULL DEFAULT '',
    ad_id TEXT,
    paid_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS package_orders_owner ON package_orders(owner_id, created_at);
  CREATE INDEX IF NOT EXISTS package_orders_venue ON package_orders(venue_id, kind, status);
  CREATE INDEX IF NOT EXISTS package_orders_receipt ON package_orders(receipt_path) WHERE receipt_path<>'';`);
  const columns = new Set(db.prepare('PRAGMA table_info(package_orders)').all().map((column) => column.name));
  // renews_order_id: the order this one continues. reminded_at: when the owner was told it is about to end.
  if (!columns.has('renews_order_id')) db.exec("ALTER TABLE package_orders ADD COLUMN renews_order_id TEXT NOT NULL DEFAULT ''");
  if (!columns.has('reminded_at')) db.exec("ALTER TABLE package_orders ADD COLUMN reminded_at TEXT NOT NULL DEFAULT ''");
  if (!columns.has('image_path')) db.exec("ALTER TABLE package_orders ADD COLUMN image_path TEXT NOT NULL DEFAULT ''");
  // service_id: the provider's service a provider package is bought for (venue_id stays empty).
  if (!columns.has('service_id')) db.exec("ALTER TABLE package_orders ADD COLUMN service_id TEXT NOT NULL DEFAULT ''");
  const packageColumns = new Set(db.prepare('PRAGMA table_info(owner_packages)').all().map((column) => column.name));
  if (!packageColumns.has('audience')) db.exec("ALTER TABLE owner_packages ADD COLUMN audience TEXT NOT NULL DEFAULT 'owner'");
  db.exec("CREATE INDEX IF NOT EXISTS package_orders_service ON package_orders(service_id, kind, status) WHERE service_id<>''");
  const adColumns = new Set(db.prepare('PRAGMA table_info(ads)').all().map((column) => column.name));
  if (adColumns.size && !adColumns.has('image_path')) db.exec("ALTER TABLE ads ADD COLUMN image_path TEXT NOT NULL DEFAULT ''");
  db.exec("CREATE INDEX IF NOT EXISTS package_orders_renews ON package_orders(renews_order_id) WHERE renews_order_id<>''");
}

const fail = (status, message, code) => { throw new HttpError(status, message, code); };
const failIf = (condition, status, message, code) => { if (condition) fail(status, message, code); };

function text(value, label, { min = 1, max = 160 } = {}) {
  const result = String(value ?? '').trim();
  failIf(result.length < min || result.length > max, 400, `${label} غير صالح.`, 'validation_error');
  return result;
}

const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const addDays = (isoDate, days) => new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const money = (value) => Math.round(Number(value) * 1000) / 1000;

export function createOwnerPackages({
  db, getNow, today, transaction, uploadsDirectory, notify, notifyAdmins, audit, thawani, livePayments,
  thawaniEnabled, publicOrigin, contact,
}) {
  const newId = (prefix) => `${prefix}-${randomBytes(6).toString('hex').toUpperCase()}`;

  function loadSettings() {
    const row = db.prepare('SELECT value FROM platform_settings WHERE key=?').get(SETTINGS_KEY);
    const saved = row ? JSON.parse(row.value) : {};
    return { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}) };
  }

  function saveSettings(body, actorId) {
    const fee = Number(body.registration_fee);
    failIf(!Number.isFinite(fee) || fee < 0 || fee > 10000 || Math.abs(fee * 1000 - Math.round(fee * 1000)) > 1e-6,
      400, 'أدخل رسوم تسجيل صحيحة (صفر لإيقافها).', 'invalid_registration_fee');
    const roles = Array.isArray(body.registration_roles) ? [...new Set(body.registration_roles)] : DEFAULT_SETTINGS.registration_roles;
    failIf(roles.some((role) => !['owner', 'provider'].includes(role)), 400, 'اختر من يدفع رسوم التسجيل.', 'invalid_registration_roles');
    const registrationDays = Number(body.registration_days ?? 0);
    failIf(!Number.isInteger(registrationDays) || registrationDays < 0 || registrationDays > 730, 400,
      'مدة رسوم التسجيل بالأيام بين 0 (مرة واحدة) و730.', 'invalid_registration_days');
    const reminderDays = Number(body.renewal_reminder_days ?? DEFAULT_SETTINGS.renewal_reminder_days);
    failIf(!Number.isInteger(reminderDays) || reminderDays < 1 || reminderDays > 30, 400,
      'التذكير بالتجديد بين يوم و30 يومًا قبل الانتهاء.', 'invalid_reminder_days');
    const iban = String(body.bank_iban ?? '').replace(/\s+/g, '').toUpperCase();
    failIf(iban && !/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(iban) && !/^\d{6,30}$/.test(iban), 400, 'رقم الحساب أو الآيبان غير صالح.', 'invalid_iban');
    const settings = {
      registration_fee: money(fee),
      registration_roles: roles,
      registration_days: registrationDays,
      renewal_reminder_days: reminderDays,
      bank_name: text(body.bank_name ?? '', 'اسم البنك', { min: 0, max: 120 }),
      bank_account_name: text(body.bank_account_name ?? '', 'اسم صاحب الحساب', { min: 0, max: 120 }),
      bank_iban: iban,
    };
    db.prepare(`INSERT INTO platform_settings(key,value,updated_at) VALUES(?,?,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).run(SETTINGS_KEY, JSON.stringify(settings), getNow().toISOString());
    audit(db, actorId, `تحديث إعدادات الباقات ورسوم التسجيل (${settings.registration_fee} OMR)`);
    return settings;
  }

  // ---------- catalog ----------

  function validatePackage(body, existing) {
    const kind = String(body.kind ?? existing?.kind ?? '');
    failIf(!PACKAGE_KINDS.includes(kind), 400, 'نوع الباقة غير صالح.', 'invalid_package_kind');
    const audience = String(body.audience ?? existing?.audience ?? 'owner');
    failIf(!PACKAGE_AUDIENCES.includes(audience), 400, 'اختر لمن الباقة: أصحاب القاعات أو مقدمو الخدمات.', 'invalid_package_audience');
    const placements = audience === 'provider' ? SERVICE_AD_PLACEMENTS : AD_PLACEMENTS;
    const placement = kind === 'ad' ? String(body.placement ?? existing?.placement ?? '') : '';
    failIf(kind === 'ad' && !placements.includes(placement), 400, 'اختر موضع ظهور الإعلان.', 'invalid_ad_placement');
    const duration = Number(body.duration_days ?? existing?.duration_days);
    failIf(!Number.isInteger(duration) || duration < 1 || duration > 730, 400, 'المدة بالأيام بين 1 و730.', 'invalid_package_duration');
    const price = Number(body.price ?? existing?.price);
    failIf(!Number.isFinite(price) || price < 0 || price > 100000 || Math.abs(price * 1000 - Math.round(price * 1000)) > 1e-6,
      400, 'أدخل سعرًا صحيحًا للباقة.', 'invalid_package_price');
    const sortOrder = Number(body.sort_order ?? existing?.sort_order ?? 0);
    failIf(!Number.isInteger(sortOrder) || Math.abs(sortOrder) > 10000, 400, 'ترتيب الباقة غير صالح.', 'invalid_package_order');
    const active = typeof body.active === 'boolean' ? body.active : existing ? Boolean(existing.active) : true;
    return {
      kind, audience, placement, duration_days: duration, price: money(price), sort_order: sortOrder, active: active ? 1 : 0,
      name: text(body.name ?? existing?.name, 'اسم الباقة', { min: 2, max: 80 }),
      description: text(body.description ?? existing?.description ?? '', 'وصف الباقة', { min: 0, max: 400 }),
    };
  }

  function createPackage(body, actorId) {
    const values = validatePackage(body);
    const id = newId('PKG');
    const now = getNow().toISOString();
    db.prepare(`INSERT INTO owner_packages(id,kind,audience,name,description,placement,duration_days,price,active,sort_order,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, values.kind, values.audience, values.name, values.description, values.placement, values.duration_days,
      values.price, values.active, values.sort_order, now, now);
    audit(db, actorId, `إنشاء باقة «${values.name}»`);
    return db.prepare('SELECT * FROM owner_packages WHERE id=?').get(id);
  }

  function updatePackage(id, body, actorId) {
    const existing = db.prepare('SELECT * FROM owner_packages WHERE id=?').get(id);
    failIf(!existing, 404, 'الباقة غير موجودة.', 'not_found');
    // Kind and audience are fixed once the package exists, so its orders keep meaning the same thing.
    const values = validatePackage({ ...body, kind: existing.kind, audience: existing.audience }, existing);
    db.prepare(`UPDATE owner_packages SET name=?,description=?,placement=?,duration_days=?,price=?,active=?,sort_order=?,updated_at=? WHERE id=?`)
      .run(values.name, values.description, values.placement, values.duration_days, values.price, values.active, values.sort_order,
        getNow().toISOString(), id);
    audit(db, actorId, `تعديل باقة «${values.name}»`);
    return db.prepare('SELECT * FROM owner_packages WHERE id=?').get(id);
  }

  /** A package that was ever ordered is only switched off, so its orders keep their history. */
  function deletePackage(id, actorId) {
    const existing = db.prepare('SELECT * FROM owner_packages WHERE id=?').get(id);
    failIf(!existing, 404, 'الباقة غير موجودة.', 'not_found');
    const used = db.prepare('SELECT 1 FROM package_orders WHERE package_id=? LIMIT 1').get(id);
    if (used) db.prepare('UPDATE owner_packages SET active=0,updated_at=? WHERE id=?').run(getNow().toISOString(), id);
    else db.prepare('DELETE FROM owner_packages WHERE id=?').run(id);
    audit(db, actorId, `${used ? 'إيقاف' : 'حذف'} باقة «${existing.name}»`);
    return { deleted: !used };
  }

  // ---------- registration fee ----------

  /** The registration that is valid today, the one that lasts longest. A waived or one-time fee has no end date. */
  const currentRegistration = (userId) => db.prepare(`SELECT * FROM package_orders WHERE owner_id=? AND kind='registration'
    AND status='active' AND payment_status IN ('paid','waived') AND starts_on<=? AND (ends_on='' OR ends_on>=?)
    ORDER BY ends_on='' DESC, ends_on DESC LIMIT 1`).get(userId, today(), today());
  const registrationPaid = (userId) => Boolean(currentRegistration(userId));
  const registeredBefore = (userId) => Boolean(db.prepare(`SELECT 1 FROM package_orders WHERE owner_id=? AND kind='registration'
    AND status='active' AND payment_status IN ('paid','waived') LIMIT 1`).get(userId));

  /**
   * Partners who were already working before the fee was switched on are not charged. Once a partner has paid,
   * a fee with a validity period has to be renewed when it ends.
   */
  function registrationDue(userId, role) {
    const settings = loadSettings();
    if (!(settings.registration_fee > 0) || !settings.registration_roles.includes(role) || registrationPaid(userId)) return false;
    if (registeredBefore(userId)) return true;
    if (role === 'owner') return !db.prepare("SELECT 1 FROM venues WHERE owner_id=? AND status='active' LIMIT 1").get(userId);
    return !db.prepare('SELECT 1 FROM provider_services WHERE provider_id=? AND active=1 LIMIT 1').get(userId);
  }

  function requireRegistration(userId, role) {
    failIf(registrationDue(userId, role), 402,
      `ادفع رسوم التسجيل (${loadSettings().registration_fee} ر.ع.) من «${role === 'provider' ? 'الباقات والرسوم' : 'الباقات والإعلانات'}» قبل النشر.`, 'registration_fee_required');
  }

  /** Waives the fee for good, or for a number of days (then it has to be paid or waived again). */
  function waiveRegistration(targetId, actorId, body = {}) {
    const target = db.prepare('SELECT id,name,role FROM users WHERE id=?').get(targetId);
    failIf(!target, 404, 'الحساب غير موجود.', 'not_found');
    failIf(registrationPaid(targetId), 409, 'رسوم التسجيل مدفوعة أو معفاة مسبقًا.', 'registration_already_paid');
    const days = Number(body.days ?? 0);
    failIf(!Number.isInteger(days) || days < 0 || days > 3650, 400, 'مدة الإعفاء بالأيام بين 0 (دائم) و3650.', 'invalid_waiver_days');
    const reason = text(body.reason ?? '', 'سبب الإعفاء', { min: 0, max: 300 });
    const now = getNow().toISOString();
    const id = newId('PO');
    const endsOn = days > 0 ? addDays(today(), days - 1) : '';
    db.prepare(`INSERT INTO package_orders(id,kind,package_name,owner_id,owner_role,price,duration_days,starts_on,ends_on,status,payment_status,
      payment_method,review_reason,paid_at,created_at,updated_at)
      VALUES(?,'registration','رسوم التسجيل',?,?,0,?,?,?,'active','waived','waived',?,?,?,?)`)
      .run(id, targetId, target.role, days, today(), endsOn, reason, now, now, now);
    notify(db, targetId, 'أُعفيت من رسوم التسجيل', endsOn ? `حتى ${endsOn}. يمكنك نشر قاعتك أو خدماتك الآن.` : 'يمكنك نشر قاعتك أو خدماتك الآن.');
    audit(db, actorId, `إعفاء ${target.name} من رسوم التسجيل${endsOn ? ` حتى ${endsOn}` : ''}`);
    return { ok: true, order: orderRow(id) };
  }

  /** Changes how long a waiver lasts: 0 makes it permanent. */
  function updateWaiver(id, body, actorId) {
    const order = orderRow(id);
    failIf(!order || order.kind !== 'registration' || order.payment_status !== 'waived' || order.status !== 'active', 404,
      'الإعفاء غير موجود أو أُلغي.', 'not_found');
    const days = Number(body.days ?? 0);
    failIf(!Number.isInteger(days) || days < 0 || days > 3650, 400, 'مدة الإعفاء بالأيام بين 0 (دائم) و3650.', 'invalid_waiver_days');
    const startsOn = order.starts_on || today();
    const endsOn = days > 0 ? addDays(startsOn, days - 1) : '';
    failIf(endsOn && endsOn < today(), 400, 'المدة تنتهي قبل اليوم. اختر مدة أطول أو ألغِ الإعفاء.', 'invalid_waiver_days');
    const reason = body.reason === undefined ? order.review_reason : text(body.reason, 'سبب الإعفاء', { min: 0, max: 300 });
    db.prepare('UPDATE package_orders SET duration_days=?,starts_on=?,ends_on=?,review_reason=?,reminded_at=\'\',updated_at=? WHERE id=?')
      .run(days, startsOn, endsOn, reason, getNow().toISOString(), id);
    audit(db, actorId, `تعديل إعفاء رسوم التسجيل ${id}: ${endsOn ? `حتى ${endsOn}` : 'دائم'}`);
    return orderRow(id);
  }

  // ---------- orders ----------

  const orderRow = (id) => db.prepare('SELECT * FROM package_orders WHERE id=?').get(id);

  function createOrder(user, body, renews = null, imagePath = '') {
    failIf(!['owner', 'provider'].includes(user.role), 403, 'الباقات متاحة لأصحاب القاعات ومقدمي الخدمات.', 'forbidden');
    const now = getNow().toISOString();
    if (body.kind === 'registration') {
      const settings = loadSettings();
      failIf(!(settings.registration_fee > 0) || !settings.registration_roles.includes(user.role), 409, 'لا توجد رسوم تسجيل مطلوبة.', 'registration_not_required');
      const current = currentRegistration(user.id);
      // A fee with a validity period can be renewed in its last days; the renewal starts the day after it ends.
      failIf(current && (!current.ends_on || current.ends_on > addDays(today(), RENEW_BEFORE_DAYS)), 409,
        'رسوم التسجيل مدفوعة وسارية.', 'registration_already_paid');
      const open = db.prepare(`SELECT * FROM package_orders WHERE owner_id=? AND kind='registration' AND status='awaiting_payment'`).get(user.id);
      if (open) return open;
      const id = newId('PO');
      db.prepare(`INSERT INTO package_orders(id,kind,package_name,owner_id,owner_role,price,duration_days,renews_order_id,created_at,updated_at)
        VALUES(?,'registration','رسوم التسجيل',?,?,?,?,?,?,?)`).run(id, user.id, user.role, settings.registration_fee,
        settings.registration_days, current?.id || '', now, now);
      audit(db, user.id, `طلب ${current ? 'تجديد' : 'دفع'} رسوم التسجيل ${id}`);
      return orderRow(id);
    }
    const pack = db.prepare('SELECT * FROM owner_packages WHERE id=? AND active=1 AND audience=?').get(String(body.package_id || ''), user.role);
    failIf(!pack, 404, 'الباقة غير متاحة.', 'package_not_found');
    // An owner buys a package for one of their published venues, a provider for one of their running services.
    const provider = user.role === 'provider';
    const target = provider
      ? db.prepare('SELECT id,name,active,provider_id FROM provider_services WHERE id=?').get(String(body.service_id || ''))
      : db.prepare('SELECT id,name,status,owner_id FROM venues WHERE id=?').get(String(body.venue_id || ''));
    if (provider) {
      failIf(!target || target.provider_id !== user.id, 403, 'اختر خدمة من خدماتك.', 'forbidden');
      failIf(!target.active, 409, 'يمكن طلب الباقات لخدمة مفعّلة فقط.', 'service_not_active');
    } else {
      failIf(!target || target.owner_id !== user.id, 403, 'اختر قاعة من قاعاتك.', 'forbidden');
      failIf(target.status !== 'active', 409, 'يمكن الإعلان عن قاعة منشورة فقط.', 'venue_not_active');
    }
    const venue = provider ? null : target;
    const service = provider ? target : null;
    const startsOn = String(body.starts_on || today());
    failIf(!isIsoDate(startsOn) || startsOn < today() || startsOn > addDays(today(), 180), 400,
      'اختر تاريخ بداية من اليوم وحتى 180 يومًا.', 'invalid_package_start');
    const endsOn = addDays(startsOn, pack.duration_days - 1);
    if (pack.kind === 'subscription') {
      failIf(Boolean(db.prepare(`SELECT 1 FROM package_orders WHERE ${provider ? 'service_id' : 'venue_id'}=? AND kind='subscription' AND status='active'
        AND starts_on<=? AND ends_on>=? LIMIT 1`).get(target.id, endsOn, startsOn)), 409,
      `${provider ? 'للخدمة' : 'للقاعة'} اشتراك فعّال يتداخل مع هذه الفترة. اختر بداية بعد انتهائه.`, 'subscription_overlap');
    }
    const title = text(body.title ?? target.name, 'عنوان الإعلان', { min: 2, max: 120 });
    const id = newId('PO');
    db.prepare(`INSERT INTO package_orders(id,kind,package_id,package_name,placement,owner_id,owner_role,venue_id,service_id,title,price,duration_days,
      starts_on,ends_on,renews_order_id,image_path,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, pack.kind, pack.id, pack.name, pack.placement, user.id, user.role, venue?.id || null, service?.id || '', title, pack.price, pack.duration_days,
        startsOn, endsOn, renews?.id || '', pack.kind === 'ad' ? (imagePath || renews?.image_path || '') : '', now, now);
    audit(db, user.id, `${renews ? 'تجديد' : 'طلب'} باقة «${pack.name}» ${provider ? 'لخدمة' : 'لقاعة'} «${target.name}» (${id})`);
    if (!(pack.price > 0)) {
      transaction(db, () => activate(id, { method: 'free', reference: '', actorId: user.id }));
    }
    return orderRow(id);
  }

  /** Turns a paid order on. Call inside a transaction. */
  function activate(id, { method, reference = '', actorId = null }) {
    const order = orderRow(id);
    if (!order || order.status !== 'awaiting_payment') return false;
    const now = getNow().toISOString();
    let { starts_on: startsOn, ends_on: endsOn } = order;
    if (order.kind === 'registration') {
      // A fee with a validity period runs from today, or from the day after the registration it renews.
      const renewed = order.renews_order_id ? orderRow(order.renews_order_id) : null;
      startsOn = renewed?.ends_on && renewed.ends_on >= today() ? addDays(renewed.ends_on, 1) : today();
      endsOn = order.duration_days > 0 ? addDays(startsOn, order.duration_days - 1) : '';
    } else if (startsOn < today()) {
      // Paid after its planned start: the owner still gets the whole period.
      startsOn = today();
      endsOn = addDays(startsOn, order.duration_days - 1);
    }
    let adId = null;
    // A venue ad goes into the ads list; a service ad is shown straight from its order.
    if (order.kind === 'ad' && order.venue_id) {
      adId = `AD-${randomBytes(6).toString('hex').toUpperCase()}`;
      db.prepare(`INSERT INTO ads (id,venue_id,title,description,placement,starts_on,ends_on,status,image_path,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,'active',?,?,?)`).run(adId, order.venue_id, order.title, '', order.placement, startsOn, endsOn, order.image_path || '', now, now);
    }
    db.prepare(`UPDATE package_orders SET status='active',payment_status=?,payment_method=?,reference=?,starts_on=?,ends_on=?,ad_id=?,
      paid_at=?,review_reason='',updated_at=? WHERE id=?`)
      .run(method === 'free' ? 'waived' : 'paid', method, String(reference), startsOn, endsOn, adId, now, now, id);
    const label = order.kind === 'registration' ? 'رسوم التسجيل' : `باقة «${order.package_name}»`;
    notify(db, order.owner_id, `تم تفعيل ${label}`, order.kind === 'registration'
      ? 'يمكنك الآن إرسال قاعتك أو خدماتك للنشر.' : `${order.title} · من ${startsOn} إلى ${endsOn}`);
    if (method !== 'free') notifyAdmins(db, 'دفعة باقة جديدة', `${order.package_name} · ${order.price} OMR · ${id}`);
    audit(db, actorId, `تفعيل ${label} (${id}) · ${method}`);
    return true;
  }

  /** The order that continues this one, if the owner already asked for it. */
  const renewalOf = (id) => db.prepare(`SELECT * FROM package_orders WHERE renews_order_id=? AND status IN ('awaiting_payment','active')
    ORDER BY created_at DESC LIMIT 1`).get(id);

  /** Why an order cannot be renewed, or '' when it can. */
  function renewBlock(order) {
    if (order.status !== 'active' || !order.ends_on) return 'not_renewable';
    if (order.ends_on > addDays(today(), RENEW_BEFORE_DAYS) || order.ends_on < addDays(today(), -RENEW_AFTER_DAYS)) return 'not_in_window';
    if (renewalOf(order.id)) return 'already_renewed';
    if (order.kind === 'registration') {
      const settings = loadSettings();
      if (!(settings.registration_fee > 0) || !(settings.registration_days > 0) || !settings.registration_roles.includes(order.owner_role)) return 'not_renewable';
      const latest = db.prepare(`SELECT id FROM package_orders WHERE owner_id=? AND kind='registration' AND status='active'
        ORDER BY ends_on='' DESC, ends_on DESC LIMIT 1`).get(order.owner_id);
      return latest?.id === order.id ? '' : 'not_renewable';
    }
    const pack = db.prepare('SELECT active FROM owner_packages WHERE id=?').get(order.package_id);
    if (!pack?.active) return 'package_unavailable';
    // Only the newest order of this package for this venue or service offers renewal.
    const newer = db.prepare(`SELECT 1 FROM package_orders WHERE ${order.service_id ? 'service_id' : 'venue_id'}=? AND package_id=?
      AND status IN ('awaiting_payment','active') AND id<>? AND created_at>? LIMIT 1`)
      .get(order.service_id || order.venue_id, order.package_id, order.id, order.created_at);
    return newer ? 'already_renewed' : '';
  }

  /** Orders the same package again for the same venue, starting the day after this one ends. */
  function renewOrder(user, id) {
    const order = ownOrder(user, id);
    const open = renewalOf(order.id);
    if (open?.status === 'awaiting_payment') return open;
    const block = renewBlock(order);
    failIf(block === 'package_unavailable', 409, 'هذه الباقة لم تعد متاحة. اختر باقة أخرى.', 'package_unavailable');
    failIf(block === 'already_renewed', 409, 'جدّدت هذه الباقة مسبقًا.', 'already_renewed');
    failIf(block, 409, `يمكن التجديد خلال ${RENEW_BEFORE_DAYS} يومًا قبل الانتهاء.`, 'not_renewable');
    if (order.kind === 'registration') return createOrder(user, { kind: 'registration' });
    const startsOn = order.ends_on >= today() ? addDays(order.ends_on, 1) : today();
    return createOrder(user, { package_id: order.package_id, venue_id: order.venue_id, service_id: order.service_id, starts_on: startsOn, title: order.title }, order);
  }

  /** Tells owners, in the app and by email, that a package or a registration fee ends soon. */
  function remindRenewals() {
    const settings = loadSettings();
    const until = addDays(today(), settings.renewal_reminder_days);
    const due = db.prepare(`SELECT * FROM package_orders o WHERE status='active' AND ends_on<>'' AND ends_on>=? AND ends_on<=?
      AND reminded_at='' AND NOT EXISTS (SELECT 1 FROM package_orders r WHERE r.renews_order_id=o.id AND r.status='active')
      ORDER BY ends_on LIMIT 50`).all(today(), until);
    let sent = 0;
    for (const order of due) {
      if (renewBlock(order) && renewBlock(order) !== 'already_renewed') {
        db.prepare('UPDATE package_orders SET reminded_at=? WHERE id=?').run(getNow().toISOString(), order.id);
        continue;
      }
      const label = order.kind === 'registration' ? 'رسوم التسجيل' : `باقة «${order.package_name}»`;
      notify(db, order.owner_id, `تنتهي ${label} قريبًا`, `تنتهي يوم ${order.ends_on}. جدّدها من «الباقات» حتى لا يتوقف ظهورك.`,
        'notify_owner_booking', { email: true });
      db.prepare('UPDATE package_orders SET reminded_at=? WHERE id=?').run(getNow().toISOString(), order.id);
      sent += 1;
    }
    return sent;
  }

  function ownOrder(user, id) {
    const order = orderRow(id);
    failIf(!order || order.owner_id !== user.id, 404, 'الطلب غير موجود.', 'not_found');
    return order;
  }

  async function startCheckout(user, id, host) {
    const order = ownOrder(user, id);
    failIf(order.status !== 'awaiting_payment' || order.payment_status !== 'unpaid', 409, 'هذا الطلب لا ينتظر الدفع.', 'invalid_order_state');
    failIf(!thawaniEnabled(), 409, 'الدفع بالبطاقة غير مفعّل حاليًا. استخدم التحويل البنكي.', 'thawani_disabled');
    return thawani().start({ kind: 'package', id: order.id, total: order.price, currency: order.currency, customer: contact(user.id) }, publicOrigin(host));
  }

  async function verifyCheckout(user, id) {
    const order = ownOrder(user, id);
    const paid = await thawani().verify('package', order.id);
    return { paid: paid || ['paid', 'waived'].includes(orderRow(id).payment_status) };
  }

  /** Saves a picture sent as a data URL under /media, after checking that its bytes really are that kind of image. */
  async function saveImage(dataUrl, { label, maxBytes, missingCode = 'image_required', invalidCode = 'invalid_image' }) {
    const parsed = typeof dataUrl === 'string' ? dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/) : null;
    failIf(!parsed, 400, `أرفق ${label} بصيغة JPEG أو PNG أو WebP.`, missingCode);
    const content = Buffer.from(parsed[2], 'base64');
    failIf(!content.length || content.length > maxBytes, 400, `${label} غير صالحة أو تتجاوز ${Math.round(maxBytes / 1024 / 1024)} ميغابايت.`, invalidCode);
    const signatures = {
      jpeg: content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff,
      png: content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      webp: content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP',
    };
    failIf(!signatures[parsed[1]], 400, `محتوى ${label} لا يطابق نوع الملف.`, invalidCode);
    const mediaPath = `/media/${randomBytes(20).toString('hex')}.${{ jpeg: 'jpg', png: 'png', webp: 'webp' }[parsed[1]]}`;
    await mkdir(uploadsDirectory, { recursive: true, mode: 0o700 });
    await writeFile(path.join(uploadsDirectory, mediaPath.slice('/media/'.length)), content, { flag: 'wx', mode: 0o600 });
    return mediaPath;
  }

  const saveAdImage = (dataUrl) => saveImage(dataUrl, { label: 'صورة الإعلان', maxBytes: MAX_AD_IMAGE_BYTES, missingCode: 'invalid_ad_image', invalidCode: 'invalid_ad_image' });

  /** The owner adds or changes the picture of an ad that is waiting for payment or still running. */
  async function setOrderImage(user, id, dataUrl) {
    const order = ownOrder(user, id);
    failIf(order.kind !== 'ad', 400, 'الصورة للإعلانات فقط.', 'invalid_order_state');
    failIf(!['awaiting_payment', 'active'].includes(order.status) || (order.status === 'active' && order.ends_on < today()), 409,
      'هذا الإعلان منتهٍ أو ملغى.', 'invalid_order_state');
    const imagePath = dataUrl ? await saveAdImage(dataUrl) : '';
    db.prepare('UPDATE package_orders SET image_path=?,updated_at=? WHERE id=?').run(imagePath, getNow().toISOString(), order.id);
    if (order.ad_id) db.prepare('UPDATE ads SET image_path=?,updated_at=? WHERE id=?').run(imagePath, getNow().toISOString(), order.ad_id);
    audit(db, user.id, `${imagePath ? 'تغيير' : 'حذف'} صورة الإعلان ${order.id}`);
    return orderRow(order.id);
  }

  async function uploadReceipt(user, id, dataUrl) {
    const order = ownOrder(user, id);
    failIf(order.status !== 'awaiting_payment' || order.payment_status !== 'unpaid', 409, 'هذا الطلب لا ينتظر الدفع.', 'invalid_order_state');
    const settings = loadSettings();
    failIf(!settings.bank_iban, 409, 'لم تضف الإدارة حساب التحويل بعد. ادفع بالبطاقة أو تواصل معنا.', 'bank_details_missing');
    const receiptPath = await saveImage(dataUrl, {
      label: 'صورة إيصال التحويل', maxBytes: MAX_RECEIPT_BYTES, missingCode: 'receipt_required', invalidCode: 'invalid_receipt',
    });
    const changed = db.prepare(`UPDATE package_orders SET payment_status='pending_review',payment_method='bank_transfer',receipt_path=?,
      review_reason='',updated_at=? WHERE id=? AND status='awaiting_payment' AND payment_status='unpaid'`)
      .run(receiptPath, getNow().toISOString(), order.id);
    failIf(!changed.changes, 409, 'تغيرت حالة الطلب. حدّث الصفحة.', 'invalid_order_state');
    notifyAdmins(db, 'إيصال تحويل باقة للمراجعة', `${order.package_name} · ${order.price} OMR · ${order.id}`);
    audit(db, user.id, `رفع إيصال تحويل للطلب ${order.id}`);
    return orderRow(order.id);
  }

  function cancelOwnOrder(user, id) {
    const order = ownOrder(user, id);
    failIf(order.status !== 'awaiting_payment' || order.payment_status === 'pending_review', 409,
      'لا يمكن إلغاء طلب مدفوع أو قيد المراجعة.', 'invalid_order_state');
    failIf(thawani().holds(order.id), 409, 'يجري الدفع لهذا الطلب الآن. انتظر لحظات.', 'payment_in_progress');
    db.prepare("UPDATE package_orders SET status='cancelled',updated_at=? WHERE id=?").run(getNow().toISOString(), order.id);
    audit(db, user.id, `إلغاء طلب الباقة ${order.id}`);
    return orderRow(order.id);
  }

  function reviewReceipt(id, action, reason, actorId) {
    return transaction(db, () => {
      const order = orderRow(id);
      failIf(!order, 404, 'الطلب غير موجود.', 'not_found');
      failIf(order.status !== 'awaiting_payment' || order.payment_status !== 'pending_review', 409, 'لا يوجد إيصال ينتظر المراجعة.', 'receipt_not_pending');
      if (action === 'approve') {
        activate(id, { method: 'bank_transfer', reference: order.receipt_path, actorId });
      } else {
        db.prepare(`UPDATE package_orders SET payment_status='unpaid',review_reason=?,updated_at=? WHERE id=?`)
          .run(reason, getNow().toISOString(), id);
        notify(db, order.owner_id, 'رُفض إيصال تحويل الباقة', `${order.package_name} · ${reason}`);
        audit(db, actorId, `رفض إيصال الطلب ${id}: ${reason}`);
      }
      return orderRow(id);
    });
  }

  /** Stops a running ad or subscription early. Any refund is made from the Thawani portal or by transfer. */
  function stopOrder(id, reason, actorId) {
    return transaction(db, () => {
      const order = orderRow(id);
      failIf(!order, 404, 'الطلب غير موجود.', 'not_found');
      // A paid registration fee stays; a waiver can be taken back.
      failIf(order.kind === 'registration' && order.payment_status !== 'waived', 409, 'رسوم التسجيل المدفوعة لا تُوقف.', 'invalid_order_state');
      failIf(order.status !== 'active' && order.status !== 'awaiting_payment', 409, 'الطلب منتهٍ أو ملغى.', 'invalid_order_state');
      if (order.ad_id) db.prepare('DELETE FROM ads WHERE id=?').run(order.ad_id);
      db.prepare("UPDATE package_orders SET status='cancelled',review_reason=?,updated_at=? WHERE id=?").run(reason, getNow().toISOString(), id);
      notify(db, order.owner_id, order.kind === 'registration' ? 'ألغت الإدارة إعفاءك من رسوم التسجيل' : 'أوقفت الإدارة باقتك',
        order.kind === 'registration' ? `${reason} · ادفع الرسوم من صفحة الباقات قبل نشر قاعة أو خدمة جديدة.` : `${order.package_name} · ${reason}`);
      audit(db, actorId, `إيقاف الطلب ${id}: ${reason}`);
      return orderRow(id);
    });
  }

  // ---------- what clients see ----------

  /** Venues with a running subscription are featured and shown first. */
  function decorateVenues(venues) {
    if (!Array.isArray(venues) || !venues.length) return venues;
    const day = today();
    const promoted = new Set(db.prepare(`SELECT venue_id FROM package_orders WHERE kind='subscription' AND status='active'
      AND starts_on<=? AND ends_on>=?`).all(day, day).map((row) => row.venue_id));
    for (const venue of venues) {
      if (!promoted.has(venue.id)) continue;
      venue.promoted = true;
      venue.is_featured = true;
    }
    return venues;
  }

  /** Services with a running subscription are featured, and their providers listed first. */
  function decorateServices(services) {
    if (!Array.isArray(services) || !services.length) return services;
    const day = today();
    const promoted = new Set(db.prepare(`SELECT service_id FROM package_orders WHERE kind='subscription' AND status='active'
      AND service_id<>'' AND starts_on<=? AND ends_on>=?`).all(day, day).map((row) => row.service_id));
    for (const service of services) {
      if (promoted.has(service.id)) service.promoted = true;
    }
    return services;
  }

  /** Running ads for providers' services, for the customers' event services page. */
  function serviceAds() {
    const day = today();
    return db.prepare(`SELECT o.id,o.title,o.image_path,o.placement,o.service_id,s.provider_id,s.category,s.name AS service_name,u.name AS provider_name
      FROM package_orders o JOIN provider_services s ON s.id=o.service_id JOIN users u ON u.id=s.provider_id
      JOIN provider_commissions c ON c.provider_id=s.provider_id
      JOIN provider_categories pc ON pc.user_id=s.provider_id AND pc.category=s.category
      WHERE o.kind='ad' AND o.status='active' AND o.service_id<>'' AND o.starts_on<=? AND o.ends_on>=? AND s.active=1 AND u.active=1
      ORDER BY o.paid_at DESC, o.id`).all(day, day);
  }

  function bootstrap(user) {
    if (user && user.role === 'customer') return { serviceAds: serviceAds() };
    if (!user || user.is_guest || !['owner', 'provider', 'admin'].includes(user.role)) return {};
    const settings = loadSettings();
    const catalog = (user.role === 'admin'
      ? db.prepare('SELECT * FROM owner_packages ORDER BY audience,kind,sort_order,price').all()
      : db.prepare('SELECT * FROM owner_packages WHERE active=1 AND audience=? ORDER BY kind,sort_order,price').all(user.role))
      .map((row) => ({ ...row, active: Boolean(row.active) }));
    const orders = user.role === 'admin'
      ? db.prepare(`SELECT o.*,u.name AS owner_name,u.email AS owner_email,v.name AS venue_name,s.name AS service_name FROM package_orders o
          JOIN users u ON u.id=o.owner_id LEFT JOIN venues v ON v.id=o.venue_id LEFT JOIN provider_services s ON s.id=o.service_id
          ORDER BY o.created_at DESC LIMIT 500`).all()
      : db.prepare(`SELECT o.*,v.name AS venue_name,s.name AS service_name FROM package_orders o LEFT JOIN venues v ON v.id=o.venue_id
          LEFT JOIN provider_services s ON s.id=o.service_id
          WHERE o.owner_id=? ORDER BY o.created_at DESC`).all(user.id)
        .map((order) => ({ ...order, can_renew: !renewBlock(order) }));
    return {
      ownerPackages: catalog,
      packageOrders: orders,
      packageSettings: {
        ...(user.role === 'admin' ? settings : {
          registration_fee: settings.registration_fee, registration_days: settings.registration_days, bank_name: settings.bank_name,
          bank_account_name: settings.bank_account_name, bank_iban: settings.bank_iban,
        }),
        registration_due: user.role === 'admin' ? false : registrationDue(user.id, user.role),
        card_payments: thawaniEnabled(),
        today: today(),
      },
    };
  }

  /** Package receipts are private to their owner and the admin. */
  const receiptOwner = (mediaPath) => db.prepare('SELECT owner_id FROM package_orders WHERE receipt_path=? LIMIT 1').get(mediaPath)?.owner_id || null;

  // ---------- routes ----------

  async function handle({ method, pathname, user, readBody, host }) {
    if (pathname === '/api/admin/package-settings' && method === 'PUT') {
      requireAdmin(user);
      return { status: 200, body: { settings: saveSettings(await readBody(), user.id) } };
    }
    if (pathname === '/api/admin/packages' && method === 'POST') {
      requireAdmin(user);
      return { status: 201, body: { package: createPackage(await readBody(), user.id) } };
    }
    let match = pathname.match(/^\/api\/admin\/packages\/([A-Za-z0-9_-]+)$/);
    if (match && ['PATCH', 'DELETE'].includes(method)) {
      requireAdmin(user);
      if (method === 'DELETE') return { status: 200, body: deletePackage(match[1], user.id) };
      return { status: 200, body: { package: updatePackage(match[1], await readBody(), user.id) } };
    }
    match = pathname.match(/^\/api\/admin\/package-orders\/([A-Za-z0-9_-]+)\/(approve|reject|stop)$/);
    if (match && method === 'POST') {
      requireAdmin(user);
      const body = await readBody();
      const reason = match[2] === 'approve' ? '' : text(body.reason, 'السبب', { min: 2, max: 300 });
      const order = match[2] === 'stop' ? stopOrder(match[1], reason, user.id) : reviewReceipt(match[1], match[2], reason, user.id);
      return { status: 200, body: { order } };
    }
    match = pathname.match(/^\/api\/admin\/users\/([A-Za-z0-9_-]+)\/registration-waiver$/);
    if (match && method === 'POST') {
      requireAdmin(user);
      const body = await readBody();
      return { status: 200, body: transaction(db, () => waiveRegistration(match[1], user.id, body || {})) };
    }
    match = pathname.match(/^\/api\/admin\/package-orders\/([A-Za-z0-9_-]+)\/waiver$/);
    if (match && method === 'PATCH') {
      requireAdmin(user);
      return { status: 200, body: { order: updateWaiver(match[1], (await readBody()) || {}, user.id) } };
    }
    if (pathname === '/api/package-orders' && method === 'POST') {
      requirePartner(user);
      const body = await readBody(AD_IMAGE_BODY_LIMIT);
      const imagePath = body?.image_data_url ? await saveAdImage(body.image_data_url) : '';
      return { status: 201, body: { order: createOrder(user, body, null, imagePath) } };
    }
    match = pathname.match(/^\/api\/package-orders\/([A-Za-z0-9_-]+)\/image$/);
    if (match && method === 'PUT') {
      requirePartner(user);
      const body = await readBody(AD_IMAGE_BODY_LIMIT);
      return { status: 200, body: { order: await setOrderImage(user, match[1], body?.image_data_url || '') } };
    }
    match = pathname.match(/^\/api\/package-orders\/([A-Za-z0-9_-]+)\/renew$/);
    if (match && method === 'POST') {
      requirePartner(user);
      return { status: 201, body: { order: renewOrder(user, match[1]) } };
    }
    match = pathname.match(/^\/api\/package-orders\/([A-Za-z0-9_-]+)\/(thawani-checkout|thawani-verify|receipt|cancel)$/);
    if (match && method === 'POST') {
      requirePartner(user);
      // A receipt photo can be several megabytes.
      const body = await readBody(match[2] === 'receipt' ? imageBodyLimit(MAX_RECEIPT_BYTES) : undefined);
      if (match[2] === 'thawani-checkout') return { status: 200, body: await startCheckout(user, match[1], host) };
      if (match[2] === 'thawani-verify') return { status: 200, body: await verifyCheckout(user, match[1]) };
      if (match[2] === 'receipt') return { status: 200, body: { order: await uploadReceipt(user, match[1], body.receipt_data_url) } };
      return { status: 200, body: { order: cancelOwnOrder(user, match[1]) } };
    }
    return null;
  }

  function requireAdmin(user) {
    failIf(!user || user.role !== 'admin', 403, 'لا تملك صلاحية تنفيذ هذا الإجراء.', 'forbidden');
  }

  function requirePartner(user) {
    failIf(!user || user.is_guest, 401, 'سجّل الدخول أولًا.', 'registration_required');
    failIf(!['owner', 'provider'].includes(user.role), 403, 'الباقات متاحة لأصحاب القاعات ومقدمي الخدمات.', 'forbidden');
  }

  return {
    handle, bootstrap, decorateVenues, decorateServices, activate, remindRenewals, saveAdImage, saveImage, requireRegistration, registrationDue, receiptOwner, loadSettings,
    confirmPayment: (orderId, reference) => activate(orderId, { method: 'bank_card', reference }),
  };
}
