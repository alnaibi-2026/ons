// The aspects customers score when they review a venue or a service, managed by the administrator.
// Each review keeps the scores it was given under the aspects' ids, so adding, renaming or hiding an
// aspect later never changes a review already written: it shows the aspects it was scored on, by
// their current names, and its overall rating stays what it was.
import { randomBytes } from 'node:crypto';

export const REVIEW_SCOPES = { venue: 'القاعات', service: 'الخدمات' };

// The venue aspects keep the ids reviews were stored under before this list could be edited.
const DEFAULT_CRITERIA = [
  ['venue', 'staff_interaction', 'الموظفين والتعامل', 'Staff and hospitality'],
  ['venue', 'facilities_services', 'المرافق والخدمات', 'Facilities and services'],
  ['venue', 'cleanliness', 'النظافة', 'Cleanliness'],
  ['venue', 'location', 'الموقع', 'Location'],
  ['venue', 'photo_accuracy', 'مطابقة الصور للواقع', 'Photos match reality'],
  ['venue', 'owner_response_time', 'سرعة استجابة صاحب القاعة', 'Owner response time'],
  ['service', 'punctuality', 'الالتزام بالموعد', 'Punctuality'],
  ['service', 'quality', 'جودة الخدمة', 'Quality of service'],
  ['service', 'courtesy', 'التعامل', 'Courtesy'],
  ['service', 'as_described', 'مطابقة الخدمة للوصف', 'Matches the description'],
];

const REVIEW_TABLES = { venue: 'reviews', service: 'service_reviews' };

export function ensureReviewCriteriaSchema(db) {
  const created = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='review_criteria'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS review_criteria (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL CHECK (scope IN ('venue','service')),
    label TEXT NOT NULL,
    label_en TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  // Service reviews were a single star rating; their aspects' scores are kept beside it from now on.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('service_reviews') WHERE name='criteria'").get()) {
    db.exec("ALTER TABLE service_reviews ADD COLUMN criteria TEXT NOT NULL DEFAULT '{}'");
  }
  if (created) {
    const at = new Date().toISOString();
    const insert = db.prepare('INSERT INTO review_criteria(id,scope,label,label_en,active,position,created_at,updated_at) VALUES(?,?,?,?,1,?,?,?)');
    DEFAULT_CRITERIA.forEach(([scope, id, label, labelEn], position) => insert.run(id, scope, label, labelEn, position, at, at));
  }
}

const usedCount = (db, row) => db.prepare(`SELECT COUNT(*) AS n FROM ${REVIEW_TABLES[row.scope]}
  WHERE json_valid(criteria) AND json_type(criteria, ?) IS NOT NULL`).get(`$."${row.id}"`).n;

/** Every aspect, hidden ones included so older reviews can still name theirs; the admin also sees how often each was scored. */
export function loadReviewCriteria(db, { withCounts = false } = {}) {
  return db.prepare('SELECT id,scope,label,label_en,active,position FROM review_criteria ORDER BY scope,position,created_at').all()
    .map((row) => ({ ...row, active: Boolean(row.active), ...(withCounts ? { used: usedCount(db, row) } : {}) }));
}

/**
 * Checks a new review's scores against the aspects shown now, and returns them with the overall rating (their
 * average). Scores for aspects that are not shown are dropped. Returns null when the scope has no aspects shown.
 */
export function scoreReview(db, scope, given, fail) {
  const keys = db.prepare('SELECT id FROM review_criteria WHERE scope=? AND active=1 ORDER BY position,created_at').all(scope).map((row) => row.id);
  if (!keys.length) return null;
  if (!given || typeof given !== 'object' || Array.isArray(given) || keys.some((key) => !Object.hasOwn(given, key))) {
    fail(400, 'قيّم كل البنود المطلوبة.', 'invalid_review_criteria');
  }
  const criteria = Object.fromEntries(keys.map((key) => {
    const score = Number(given[key]);
    if (!Number.isInteger(score) || score < 1 || score > 5) fail(400, 'يجب أن يكون كل تقييم بين نجمة وخمس نجوم.', 'invalid_review_criteria');
    return [key, score];
  }));
  const rating = Math.round(Object.values(criteria).reduce((sum, score) => sum + score, 0) / keys.length);
  return { criteria, rating };
}

export function createReviewCriteria({ db, getNow, transaction, audit, HttpError }) {
  const failIf = (condition, status, message, code = 'invalid_review_criterion') => { if (condition) throw new HttpError(status, message, code); };
  const text = (value, label, { min = 1, max = 60 } = {}) => {
    failIf(value !== undefined && value !== null && typeof value !== 'string', 400, `${label} غير صالح.`);
    const result = String(value ?? '').trim().replace(/\s+/g, ' ');
    failIf(result.length < min || result.length > max, 400, min > 0 && !result.length ? `اكتب ${label}.` : `${label} يجب أن يكون بين ${min} و${max} حرفًا.`);
    return result;
  };
  const now = () => getNow().toISOString();
  const activeCount = (scope, except = '') => db.prepare('SELECT COUNT(*) AS n FROM review_criteria WHERE scope=? AND active=1 AND id<>?').get(scope, except).n;

  function read(body, current = null) {
    const scope = String(body.scope ?? current?.scope ?? '');
    failIf(!Object.hasOwn(REVIEW_SCOPES, scope), 400, 'اختر هل البند للقاعات أم للخدمات.');
    failIf(current && scope !== current.scope, 400, 'لا يُنقل البند بين القاعات والخدمات؛ أضف بندًا جديدًا بدلًا منه.');
    const label = text(body.label ?? current?.label, 'اسم البند', { min: 2 });
    const labelEn = text(body.label_en ?? current?.label_en ?? '', 'الاسم بالإنجليزية', { min: 0 });
    const active = body.active === undefined ? (current ? Boolean(current.active) : true) : body.active === true;
    const clash = db.prepare('SELECT id FROM review_criteria WHERE scope=? AND label=? AND id<>?').get(scope, label, current?.id || '');
    failIf(clash, 409, 'يوجد بند بهذا الاسم.', 'review_criterion_exists');
    // A venue review is scored on its aspects alone, so at least one stays; services fall back to one overall star.
    failIf(scope === 'venue' && !active && !activeCount('venue', current?.id || ''), 409,
      'يبقى بند واحد على الأقل ظاهرًا في تقييم القاعات.', 'last_venue_criterion');
    return { scope, label, label_en: labelEn, active };
  }

  /** Handles /api/admin/review-criteria routes; returns the response, or undefined when the route is not ours. */
  async function handle({ method, pathname, user, readBody }) {
    if (!pathname.startsWith('/api/admin/review-criteria')) return undefined;
    failIf(user?.role !== 'admin', 403, 'هذا الإجراء للإدارة فقط.', 'forbidden');
    const done = (status = 200) => ({ status, body: { reviewCriteria: loadReviewCriteria(db, { withCounts: true }) } });

    if (method === 'POST' && pathname === '/api/admin/review-criteria') {
      const item = read(await readBody());
      const position = Number(db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next FROM review_criteria WHERE scope=?').get(item.scope).next);
      db.prepare('INSERT INTO review_criteria(id,scope,label,label_en,active,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
        .run(`RC-${randomBytes(6).toString('hex')}`, item.scope, item.label, item.label_en, item.active ? 1 : 0, position, now(), now());
      audit(db, user.id, `إضافة بند تقييم ${REVIEW_SCOPES[item.scope]} «${item.label}»`);
      return done(201);
    }
    const match = pathname.match(/^\/api\/admin\/review-criteria\/([A-Za-z0-9_-]+)(\/move)?$/);
    if (!match) return undefined;
    const row = db.prepare('SELECT * FROM review_criteria WHERE id=?').get(match[1]);
    failIf(!row, 404, 'البند غير موجود.', 'not_found');

    if (method === 'POST' && match[2]) {
      const { direction } = await readBody();
      failIf(!['up', 'down'].includes(direction), 400, 'اتجاه الترتيب غير صالح.');
      const ids = db.prepare('SELECT id FROM review_criteria WHERE scope=? ORDER BY position,created_at').all(row.scope).map((item) => item.id);
      const index = ids.indexOf(row.id);
      const target = index + (direction === 'up' ? -1 : 1);
      if (target >= 0 && target < ids.length) [ids[index], ids[target]] = [ids[target], ids[index]];
      transaction(db, () => ids.forEach((id, position) => db.prepare('UPDATE review_criteria SET position=? WHERE id=?').run(position, id)));
      return done();
    }
    if (method === 'PATCH' && !match[2]) {
      const item = read(await readBody(), row);
      db.prepare('UPDATE review_criteria SET label=?,label_en=?,active=?,updated_at=? WHERE id=?')
        .run(item.label, item.label_en, item.active ? 1 : 0, now(), row.id);
      audit(db, user.id, item.label !== row.label ? `تعديل بند التقييم «${row.label}» إلى «${item.label}»` : `تعديل بند التقييم «${item.label}»`);
      return done();
    }
    if (method === 'DELETE' && !match[2]) {
      // Reviews scored on it keep showing it by name, so a used aspect is hidden, never removed.
      failIf(usedCount(db, row) > 0, 409, 'هذا البند مستخدم في تقييمات سابقة، فلا يُحذف. أخفِه بدلًا من ذلك.', 'review_criterion_used');
      failIf(row.scope === 'venue' && row.active && !activeCount('venue', row.id), 409,
        'يبقى بند واحد على الأقل ظاهرًا في تقييم القاعات.', 'last_venue_criterion');
      db.prepare('DELETE FROM review_criteria WHERE id=?').run(row.id);
      audit(db, user.id, `حذف بند التقييم «${row.label}»`);
      return done();
    }
    return undefined;
  }

  return { handle };
}
