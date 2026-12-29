// The facilities catalog: the list venue owners tick in the venue form, with an English name for
// those who chose English. The administration adds, renames, hides, orders and deletes facilities,
// and can limit one to some venue types.
//
// A venue keeps its facilities as Arabic names in venues.features, as before; a name that is not
// in the catalog is the owner's own ("other facilities"). So renaming a facility renames it on every
// venue, hiding it keeps it on the venues that have it, and deleting it leaves it there as the
// owner's own text: nothing an owner chose is lost.

import { randomBytes } from 'node:crypto';

export const FACILITY_GROUPS = [
  ['spaces', 'القاعة والمساحات', 'Halls and spaces'],
  ['amenities', 'الخدمات والمرافق العامة', 'General amenities'],
  ['access', 'الوصول والمواقف', 'Access and parking'],
  ['tech', 'التجهيزات التقنية', 'Technical equipment'],
  ['comfort', 'الراحة والتكييف', 'Comfort and cooling'],
  ['hospitality', 'الضيافة والخدمات', 'Hospitality and services'],
];
const GROUP_KEYS = FACILITY_GROUPS.map(([key]) => key);

const OUTDOOR_TYPES = ['حديقة مناسبات', 'استراحة'];

// [group, Arabic, English, shown to owners, venue types (empty: every type)]
const DEFAULT_FACILITIES = [
  ['spaces', 'قاعة رجال', "Men's hall"],
  ['spaces', 'قاعة نسائية', "Women's hall"],
  ['spaces', 'قاعة مستقلة', 'Separate hall'],
  ['spaces', 'قاعة متعددة الاستخدام', 'Multi-purpose hall'],
  ['spaces', 'صالة استقبال', 'Reception lounge'],
  ['spaces', 'غرفة تجهيز العروس', 'Bridal dressing room'],
  ['spaces', 'غرفة كبار الشخصيات', 'VIP room'],
  ['spaces', 'مسرح', 'Stage'],
  ['spaces', 'ساحة رقص', 'Dance floor'],
  ['spaces', 'جلسات خارجية', 'Outdoor seating'],
  ['spaces', 'حديقة', 'Garden', true, OUTDOOR_TYPES],
  ['spaces', 'مسبح', 'Swimming pool', true, OUTDOOR_TYPES],
  ['spaces', 'منطقة أطفال', "Kids' area"],
  ['spaces', 'إطلالة بحرية', 'Sea view'],
  ['spaces', 'إطلالة جبلية', 'Mountain view'],
  ['amenities', 'دورات مياه', 'Restrooms'],
  ['amenities', 'دورات مياه منفصلة للرجال والنساء', "Separate men's and women's restrooms"],
  ['amenities', 'مصلى', 'Prayer room'],
  ['amenities', 'مصلى نساء', "Women's prayer room"],
  ['amenities', 'مكان للوضوء', 'Ablution area'],
  ['amenities', 'مطبخ', 'Kitchen'],
  ['amenities', 'مطبخ تحضير للضيافة', 'Catering prep kitchen'],
  ['amenities', 'غرفة تخزين', 'Storage room'],
  ['amenities', 'غرفة للسائقين والعاملين', "Staff and drivers' room"],
  ['access', 'مواقف سيارات', 'Parking'],
  ['access', 'مواقف واسعة', 'Spacious parking'],
  ['access', 'خدمة صف السيارات', 'Valet parking'],
  ['access', 'مدخل خاص للنساء', "Private women's entrance"],
  ['access', 'مدخل خاص للعروس', 'Private bridal entrance'],
  ['access', 'مناسب لذوي الإعاقة', 'Wheelchair accessible'],
  ['access', 'مصعد', 'Elevator'],
  ['tech', 'نظام صوتي', 'Sound system'],
  ['tech', 'إضاءة احترافية', 'Professional lighting'],
  ['tech', 'شاشة عرض', 'Display screen'],
  ['tech', 'جهاز عرض (بروجكتر)', 'Projector'],
  ['tech', 'ميكروفونات', 'Microphones'],
  ['tech', 'إنترنت لاسلكي (واي فاي)', 'Wi-Fi'],
  ['tech', 'بث مباشر', 'Live streaming'],
  ['tech', 'مولد كهرباء احتياطي', 'Backup generator'],
  ['comfort', 'تكييف مركزي', 'Central air conditioning'],
  ['comfort', 'تكييف للجلسات الخارجية', 'Outdoor cooling', true, OUTDOOR_TYPES],
  ['comfort', 'أثاث وطاولات', 'Furniture and tables'],
  ['comfort', 'كراسي فاخرة', 'Premium chairs'],
  ['hospitality', 'ضيافة', 'Hospitality'],
  ['hospitality', 'قهوة وتمر', 'Omani coffee and dates'],
  ['hospitality', 'خدمة تنظيف', 'Cleaning service'],
  ['hospitality', 'حراسة وأمن', 'Security'],
  // Services that providers on the platform offer; hidden so venues do not compete with them.
  ['hospitality', 'بوفيه', 'Buffet', false],
  ['hospitality', 'تنسيق ورود', 'Floral arrangement', false],
  ['hospitality', 'تصميم وديكور', 'Decoration', false],
  ['hospitality', 'تصوير', 'Photography', false],
  ['hospitality', 'فريق تنظيم', 'Event coordination team', false],
];

// Names owners wrote before the catalog existed, moved once to the catalog name they mean.
const FACILITY_ALIASES = {
  'حمام': 'دورات مياه', 'حمامات': 'دورات مياه', 'دورة مياه': 'دورات مياه',
  'صالة': 'صالة استقبال', 'غرفة تجهيز': 'غرفة تجهيز العروس', 'غرفة العروس': 'غرفة تجهيز العروس',
  'مواقف': 'مواقف سيارات', 'مواقف مجانية': 'مواقف سيارات',
  'تجهيزات صوتية': 'نظام صوتي', 'خدمات ضيافة': 'ضيافة', 'حديقة خاصة': 'حديقة',
  'واي فاي': 'إنترنت لاسلكي (واي فاي)', 'مكيف': 'تكييف مركزي', 'تكييف': 'تكييف مركزي',
};

const list = (value) => { try { const parsed = JSON.parse(value || '[]'); return Array.isArray(parsed) ? parsed : []; } catch { return []; } };
const uniqueNames = (names) => [...new Set(names)];

/** Rewrites facility names on every venue and pending venue edit; `rename(name)` returns the new name or ''. */
function rewriteVenueFeatures(db, rename) {
  for (const row of db.prepare('SELECT id,features FROM venues').all()) {
    const before = list(row.features);
    const after = uniqueNames(before.map((name) => rename(name) || name));
    if (JSON.stringify(after) !== JSON.stringify(before)) db.prepare('UPDATE venues SET features=? WHERE id=?').run(JSON.stringify(after), row.id);
  }
  const drafts = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='venue_edit_drafts'").get()
    ? db.prepare('SELECT venue_id,draft_json FROM venue_edit_drafts').all() : [];
  for (const row of drafts) {
    let draft;
    try { draft = JSON.parse(row.draft_json); } catch { continue; }
    const before = Array.isArray(draft?.fields?.features) ? draft.fields.features : null;
    if (!before) continue;
    const after = uniqueNames(before.map((name) => rename(name) || name));
    if (JSON.stringify(after) === JSON.stringify(before)) continue;
    draft.fields.features = after;
    db.prepare('UPDATE venue_edit_drafts SET draft_json=? WHERE venue_id=?').run(JSON.stringify(draft), row.venue_id);
  }
}

export function ensureFacilitiesSchema(db) {
  const existed = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='facilities'").get());
  db.exec(`CREATE TABLE IF NOT EXISTS facilities (
    id TEXT PRIMARY KEY,
    group_key TEXT NOT NULL,
    name TEXT NOT NULL UNIQUE,
    name_en TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    venue_types TEXT NOT NULL DEFAULT '[]',
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  if (existed) return;
  const now = new Date().toISOString();
  const insert = db.prepare('INSERT INTO facilities(id,group_key,name,name_en,active,venue_types,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)');
  DEFAULT_FACILITIES.forEach(([group, name, nameEn, shown = true, types = []], index) =>
    insert.run(`FAC-${randomBytes(6).toString('hex')}`, group, name, nameEn, shown ? 1 : 0, JSON.stringify(types), index, now, now));
  // The first time only: old spellings become the catalog name, so they show in English and in the form.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='venues'").get()) {
    rewriteVenueFeatures(db, (name) => FACILITY_ALIASES[String(name).trim()] || '');
  }
}

const present = (row, counts) => ({
  id: row.id, group: row.group_key, name: row.name, name_en: row.name_en, active: Boolean(row.active),
  venue_types: list(row.venue_types), position: row.position, ...(counts ? { venues: counts.get(row.name) || 0 } : {}),
});

/** Every facility in order; the administration also gets how many venues use each. */
export function loadFacilities(db, { withCounts = false } = {}) {
  let counts = null;
  if (withCounts) {
    counts = new Map();
    for (const row of db.prepare('SELECT features FROM venues').all()) for (const name of uniqueNames(list(row.features))) counts.set(name, (counts.get(name) || 0) + 1);
  }
  return db.prepare('SELECT * FROM facilities ORDER BY position,created_at').all().map((row) => present(row, counts));
}

/**
 * An owner may tick only facilities the administration shows for this venue type. One the venue
 * already had stays allowed even after it is hidden, so saving the form never drops it by surprise.
 */
export function assertFacilitiesAllowed(db, features, type, previous = [], fail) {
  const kept = new Set(previous);
  for (const name of features) {
    const row = db.prepare('SELECT name,active,venue_types FROM facilities WHERE name=?').get(name);
    if (!row || kept.has(name)) continue;
    const types = list(row.venue_types);
    if (!row.active) fail(`المرفق «${name}» غير متاح للاختيار.`);
    if (types.length && !types.includes(type)) fail(`المرفق «${name}» غير متاح لنوع القاعة «${type}».`);
  }
}

/** A renamed venue type keeps its facilities. */
export function renameVenueTypeInFacilities(db, from, to) {
  for (const row of db.prepare('SELECT id,venue_types FROM facilities').all()) {
    const types = list(row.venue_types);
    if (types.includes(from)) db.prepare('UPDATE facilities SET venue_types=? WHERE id=?').run(JSON.stringify(uniqueNames(types.map((item) => (item === from ? to : item)))), row.id);
  }
}

export function createFacilities({ db, getNow, transaction, audit, HttpError }) {
  const failIf = (condition, status, message, code = 'invalid_facility') => { if (condition) throw new HttpError(status, message, code); };
  const text = (value, label, { min = 1, max = 80 } = {}) => {
    failIf(value !== undefined && value !== null && typeof value !== 'string', 400, `${label} غير صالح.`);
    const result = String(value ?? '').trim().replace(/\s+/g, ' ');
    failIf(result.length < min || result.length > max, 400, min > 0 && !result.length ? `اكتب ${label}.` : `${label} يجب أن يكون بين ${min} و${max} حرفًا.`);
    return result;
  };
  const now = () => getNow().toISOString();

  function read(body, current = null) {
    const group = String(body.group ?? current?.group_key ?? '');
    failIf(!GROUP_KEYS.includes(group), 400, 'اختر مجموعة صالحة للمرفق.');
    const name = text(body.name ?? current?.name, 'اسم المرفق', { min: 2 });
    failIf(/[,،]/.test(name), 400, 'لا يحتوي اسم المرفق على فاصلة.');
    const nameEn = text(body.name_en ?? current?.name_en ?? '', 'الاسم بالإنجليزية', { min: 0 });
    const typesValue = body.venue_types ?? list(current?.venue_types);
    failIf(!Array.isArray(typesValue), 400, 'أنواع القاعات غير صالحة.');
    const known = new Set(db.prepare('SELECT name FROM venue_types WHERE deleted=0').all().map((row) => row.name));
    const types = uniqueNames(typesValue.map(String));
    failIf(types.some((type) => !known.has(type)), 400, 'اختر أنواع قاعات موجودة.');
    const active = body.active === undefined ? (current ? Boolean(current.active) : true) : body.active === true;
    const clash = db.prepare('SELECT id FROM facilities WHERE name=? AND id<>?').get(name, current?.id || '');
    failIf(clash, 409, 'يوجد مرفق بهذا الاسم.', 'facility_exists');
    return { group, name, name_en: nameEn, venue_types: types, active };
  }

  /** Handles /api/admin/facilities routes; returns the response, or undefined when the route is not ours. */
  async function handle({ method, pathname, user, readBody }) {
    if (!pathname.startsWith('/api/admin/facilities')) return undefined;
    failIf(user?.role !== 'admin', 403, 'هذا الإجراء للإدارة فقط.', 'forbidden');
    const done = () => ({ status: 200, body: { facilities: loadFacilities(db, { withCounts: true }) } });

    if (method === 'POST' && pathname === '/api/admin/facilities') {
      const item = read(await readBody());
      const position = Number(db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next FROM facilities').get().next);
      db.prepare('INSERT INTO facilities(id,group_key,name,name_en,active,venue_types,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(`FAC-${randomBytes(6).toString('hex')}`, item.group, item.name, item.name_en, item.active ? 1 : 0, JSON.stringify(item.venue_types), position, now(), now());
      audit(db, user.id, `إضافة مرفق «${item.name}»`);
      return { ...done(), status: 201 };
    }
    const match = pathname.match(/^\/api\/admin\/facilities\/([A-Za-z0-9_-]+)(\/move)?$/);
    if (!match) return undefined;
    const row = db.prepare('SELECT * FROM facilities WHERE id=?').get(match[1]);
    failIf(!row, 404, 'المرفق غير موجود.', 'not_found');

    if (method === 'POST' && match[2]) {
      const { direction } = await readBody();
      failIf(!['up', 'down'].includes(direction), 400, 'اتجاه الترتيب غير صالح.');
      const ids = db.prepare('SELECT id FROM facilities ORDER BY position,created_at').all().map((item) => item.id);
      const index = ids.indexOf(row.id);
      const target = index + (direction === 'up' ? -1 : 1);
      if (target >= 0 && target < ids.length) [ids[index], ids[target]] = [ids[target], ids[index]];
      transaction(db, () => ids.forEach((id, position) => db.prepare('UPDATE facilities SET position=? WHERE id=?').run(position, id)));
      return done();
    }
    if (method === 'PATCH' && !match[2]) {
      const item = read(await readBody(), row);
      transaction(db, () => {
        db.prepare('UPDATE facilities SET group_key=?,name=?,name_en=?,active=?,venue_types=?,updated_at=? WHERE id=?')
          .run(item.group, item.name, item.name_en, item.active ? 1 : 0, JSON.stringify(item.venue_types), now(), row.id);
        if (item.name !== row.name) rewriteVenueFeatures(db, (name) => (name === row.name ? item.name : ''));
        audit(db, user.id, item.name !== row.name ? `تعديل المرفق «${row.name}» إلى «${item.name}»` : `تعديل المرفق «${item.name}»`);
      });
      return done();
    }
    if (method === 'DELETE' && !match[2]) {
      // Venues that ticked it keep the name as their own text.
      db.prepare('DELETE FROM facilities WHERE id=?').run(row.id);
      audit(db, user.id, `حذف المرفق «${row.name}»`);
      return done();
    }
    return undefined;
  }

  return { handle };
}
