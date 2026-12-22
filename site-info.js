// What the administration controls about the platform's information pages: the legal documents
// (which ones exist, who sees them and where their links appear), the help center articles, and
// the contact details shown on the contact page.

import { randomBytes } from 'node:crypto';
import { escapeHtml, publicPageShell } from './seo-pages.js';

/** Who an item is shown to. "visitor" is anyone not signed in. */
export const AUDIENCES = ['visitor', 'customer', 'owner', 'provider'];
export const ALL_AUDIENCES = JSON.stringify(AUDIENCES);

/** Where a legal document's link appears. */
export const LEGAL_PLACEMENTS = ['signup', 'settings', 'footer', 'booking'];

export const HELP_TOPICS = [
  ['start', 'البدء والحساب'],
  ['booking', 'الحجز والدفع'],
  ['cancel', 'الإلغاء والاسترداد'],
  ['venues', 'إدارة القاعات'],
  ['services', 'الخدمات ومقدموها'],
  ['security', 'الخصوصية والأمان'],
];

const BUILTIN_DOCUMENTS = [
  ['privacy-policy', 'سياسة الخصوصية', 'Privacy Policy', AUDIENCES, ['signup', 'settings', 'footer']],
  ['terms', 'الشروط والأحكام للمستخدم', 'Terms and Conditions', ['visitor', 'customer'], ['signup', 'settings', 'footer']],
  ['owner-terms', 'الشروط والأحكام لأصحاب القاعات', 'Terms for Venue Owners and Service Providers', ['visitor', 'owner', 'provider'], ['settings', 'footer']],
  ['disclaimer', 'إخلاء المسؤولية', 'Disclaimer', ['visitor', 'customer'], ['booking', 'settings']],
];

const DEFAULT_HELP = [
  ['start', AUDIENCES, 'كيف أنشئ حسابًا في أنس؟', 'اضغط «إنشاء حساب» واكتب اسمك وبريدك أو رقم هاتفك وكلمة مرور. يمكنك تصفح القاعات والخدمات قبل التسجيل، ويُطلب الحساب عند إرسال أول طلب حجز.'],
  ['booking', ['visitor', 'customer'], 'متى يُؤكَّد حجزي؟', 'يُؤكَّد الحجز بعد موافقة صاحب القاعة وإتمام الدفع خلال المهلة الظاهرة في حجزك. تصلك رسالة وإشعار عند كل تغيير في حالة الحجز.'],
  ['cancel', ['visitor', 'customer'], 'كيف يُسترد المبلغ عند الإلغاء؟', 'يُحسب المبلغ المسترد حسب سياسة الإلغاء الظاهرة في صفحة القاعة، ويُحوَّل إلى حساب الاسترداد البنكي الذي تحفظه في الإعدادات.'],
  ['venues', ['visitor', 'owner'], 'كيف أغلق يومًا في تقويم قاعتي؟', 'من «التقويم» في لوحة صاحب القاعة اختر اليوم ثم «إغلاق اليوم». لا يستطيع العملاء طلب يوم مغلق.'],
  ['services', ['visitor', 'provider'], 'كيف أفعّل خدمتي بعد الموافقة؟', 'من «خدماتي» افتح الخدمة وأكمل السعر والصور ثم فعّلها. تظهر الخدمة للعملاء بعد تفعيلها.'],
];

const DEFAULT_CONTACT = { emails: [], phones: [], whatsapp: '', address: '', hours: '', form: true };

/**
 * The home page sections in their default order: key, title, description, and how many items it
 * shows (0 = not a list the admin sizes). "trust" and "governorates" exist on the website only.
 */
export const HOME_SECTIONS = [
  ['ads', 'إعلانات القاعات المعتمدة', 'تظهر هنا الإعلانات المعتمدة والفعّالة فقط.', 0],
  ['featured', 'قاعات مميزة', 'اختيارات مميزة من إدارة أنس.', 0],
  ['luxury', 'قاعات فاخرة', 'قصور وقاعات بتصنيف فاخر.', 0],
  ['offers', 'قاعات بها عروض', 'عروض سارية من أصحاب القاعات.', 0],
  ['newest', 'أحدث القاعات', 'أحدث القاعات المضافة إلى أنس.', 0],
  ['why', 'لماذا الحجز من أنس؟', '', 0],
  ['latest', 'أحدث الإضافات', 'قاعات انضمت مؤخرًا إلى أنس.', 4],
  ['governorates', 'تصفح حسب المحافظة', 'قاعات كل محافظة في صفحة واحدة.', 0],
  ['blog', 'من المدونة', 'نصائح لتنظيم مناسبتك.', 3],
  ['faq', 'الأسئلة الشائعة', '', 5],
  ['trust', 'كيف تحجز بثقة؟', 'بيانات التوفر والدفع يتحقق منها الخادم', 0],
];
const DEFAULT_BANNER = { eyebrow: 'منصة الحجز في عُمان', title: 'لمناسبتك الحلوة… لقينا لك المكان.', subtitle: '', eyebrow_en: '', title_en: '', subtitle_en: '' };

/** The home page as the admin arranged it; sections the admin never saw are added in their default place. */
export function loadHomeLayout(db) {
  const row = db.prepare("SELECT value FROM site_info WHERE key='home'").get();
  const saved = row ? parse(row.value, {}) : {};
  const savedSections = Array.isArray(saved.sections) ? saved.sections : [];
  const defaults = Object.fromEntries(HOME_SECTIONS.map(([key, title, description, limit]) => [key, {
    key, visible: true, title, description, title_en: '', description_en: '', limit,
  }]));
  const sections = savedSections.filter((item) => defaults[item?.key]).map((item) => ({ ...defaults[item.key], ...item, limit: defaults[item.key].limit ? item.limit : 0 }));
  HOME_SECTIONS.forEach(([key], index) => {
    if (sections.some((item) => item.key === key)) return;
    const before = HOME_SECTIONS.slice(0, index).map(([previous]) => previous);
    const after = sections.findLastIndex((item) => before.includes(item.key));
    sections.splice(after + 1, 0, defaults[key]);
  });
  return { banner: { ...DEFAULT_BANNER, ...(saved.banner || {}) }, sections };
}

const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const list = (text) => { const value = parse(text, []); return Array.isArray(value) ? value : []; };

/** "visitor", a role, or null for the administration (which sees everything). */
export function audienceOf(user) {
  if (!user || user.is_guest || !user.id) return 'visitor';
  return user.role === 'admin' ? null : user.role;
}

/** Whether an item saved with this audience list is shown to this audience key (null = admin). */
export const shownTo = (audience, key) => key === null || list(audience).includes(key);

export function ensureSiteInfoSchema(db) {
  const old = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='legal_documents'").get()?.sql || '';
  if (!old || /CHECK\s*\(\s*document_key\s+IN/i.test(old)) {
    // The first version allowed only four fixed documents; rebuild it so the admin can add more.
    db.exec(`CREATE TABLE legal_documents_next (
      document_key TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      title_en TEXT NOT NULL DEFAULT '',
      audience TEXT NOT NULL DEFAULT '${ALL_AUDIENCES}',
      placements TEXT NOT NULL DEFAULT '["settings","footer"]',
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      position INTEGER NOT NULL DEFAULT 0,
      builtin INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0, 1)),
      sections TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT '',
      sections_en TEXT NOT NULL DEFAULT '[]',
      updated_at_en TEXT NOT NULL DEFAULT '',
      updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT ''
    )`);
    if (old) {
      const columns = db.prepare("SELECT name FROM pragma_table_info('legal_documents')").all().map((row) => row.name);
      const english = columns.includes('sections_en') ? 'sections_en,updated_at_en' : "'[]',''";
      db.exec(`INSERT INTO legal_documents_next(document_key,sections,updated_at,sections_en,updated_at_en,updated_by)
        SELECT document_key,sections,updated_at,${english},updated_by FROM legal_documents`);
      db.exec('DROP TABLE legal_documents');
    }
    db.exec('ALTER TABLE legal_documents_next RENAME TO legal_documents');
    const now = new Date().toISOString();
    const seed = db.prepare(`INSERT INTO legal_documents(document_key,title,title_en,audience,placements,active,position,builtin,created_at)
      VALUES(?,?,?,?,?,1,?,1,?) ON CONFLICT(document_key) DO UPDATE SET title=excluded.title,title_en=excluded.title_en,
      audience=excluded.audience,placements=excluded.placements,position=excluded.position,builtin=1,created_at=excluded.created_at`);
    BUILTIN_DOCUMENTS.forEach(([key, title, titleEn, audience, placements], index) => seed.run(key, title, titleEn,
      JSON.stringify(audience), JSON.stringify(placements), index, now));
  }

  const hadHelp = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='help_articles'").get());
  db.exec(`
    CREATE TABLE IF NOT EXISTS help_articles (
      id TEXT PRIMARY KEY,
      topic TEXT NOT NULL DEFAULT 'start',
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      audience TEXT NOT NULL DEFAULT '${ALL_AUDIENCES}',
      position INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS site_info (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
  `);
  if (!hadHelp) {
    const now = new Date().toISOString();
    const insert = db.prepare('INSERT INTO help_articles(id,topic,question,answer,audience,position,active,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)');
    DEFAULT_HELP.forEach(([topic, audience, question, answer], index) => insert.run(`HELP-${randomBytes(6).toString('hex')}`,
      topic, question, answer, JSON.stringify(audience), index, now, now));
  }
}

/** The legal documents this user may see, keyed by document key, with their settings. */
export function legalDocumentsFor(db, user, masculinize = (value) => value) {
  const key = audienceOf(user);
  return Object.fromEntries(db.prepare(`SELECT * FROM legal_documents ORDER BY position,created_at,document_key`).all()
    .filter((row) => key === null || (row.active && shownTo(row.audience, key)))
    .map((row) => {
      const arabic = masculinize(list(row.sections));
      const english = list(row.sections_en);
      return [row.document_key, {
        title: row.title || row.document_key,
        title_en: row.title_en || '',
        audience: list(row.audience),
        placements: list(row.placements),
        active: Boolean(row.active),
        builtin: Boolean(row.builtin),
        position: row.position,
        sections: arabic,
        updated_at: arabic.length ? row.updated_at : '',
        sections_en: english,
        updated_at_en: english.length ? row.updated_at_en : '',
      }];
    }));
}

/** Footer links for the public pages: active documents for visitors placed in the footer. */
export function legalFooterLinks(db) {
  return db.prepare("SELECT document_key,title,audience,placements FROM legal_documents WHERE active=1 ORDER BY position,created_at").all()
    .filter((row) => shownTo(row.audience, 'visitor') && list(row.placements).includes('footer'))
    .map((row) => [`/legal/${row.document_key}`, row.title || row.document_key]);
}

export function loadContactInfo(db) {
  const row = db.prepare("SELECT value FROM site_info WHERE key='contact'").get();
  return { ...DEFAULT_CONTACT, ...(row ? parse(row.value, {}) : {}) };
}

const PAGE_CSS = `
.help-search{width:100%;max-width:520px;padding:12px 14px;border:1px solid #e3d6d2;border-radius:12px;font:inherit;margin:6px 0 4px}
.faq-group{margin-top:26px}.faq-group h2{font-size:1.2rem;color:#59172e;margin:0 0 10px}
details{background:#fff;border:1px solid #eee3e1;border-radius:14px;margin-bottom:10px;padding:0 16px}
summary{cursor:pointer;font-weight:700;padding:14px 0;list-style-position:inside}details p{margin:0 0 14px;color:#4b3a41;white-space:pre-line}
.contact-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;margin-top:18px}
.contact-card{background:#fff;border:1px solid #eee3e1;border-radius:16px;padding:16px}.contact-card h2{font-size:1rem;color:#59172e;margin:0 0 8px}
.contact-card p{margin:4px 0;white-space:pre-line}.contact-card a{color:#59172e;font-weight:700}
.cta-box{margin-top:32px;background:#fff;border:1px solid #eee3e1;border-radius:16px;padding:18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
`;

export function createSiteInfo({ db, getNow, transaction, audit, HttpError }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };
  const text = (value, label, { min = 1, max = 200 } = {}) => {
    failIf(value !== undefined && value !== null && typeof value !== 'string', 400, `${label} غير صالح.`, 'invalid_text');
    const result = String(value ?? '').trim();
    failIf(result.length < min || result.length > max, 400, min > 0 && !result.length ? `اكتب ${label}.` : `${label} يجب أن يكون بين ${min} و${max} حرفًا.`, 'invalid_text');
    return result;
  };
  const choices = (value, allowed, label, { min = 1 } = {}) => {
    failIf(!Array.isArray(value), 400, `اختر ${label}.`, 'invalid_choice');
    const picked = allowed.filter((item) => value.includes(item));
    failIf(picked.length !== new Set(value).size || picked.length < min, 400, `اختر ${label}.`, 'invalid_choice');
    return picked;
  };
  const now = () => getNow().toISOString();

  const helpArticles = (user) => {
    const key = audienceOf(user);
    return db.prepare('SELECT id,topic,question,answer,audience,position,active FROM help_articles ORDER BY position,created_at').all()
      .filter((row) => key === null || (row.active && shownTo(row.audience, key)))
      .map((row) => ({ ...row, audience: list(row.audience), active: Boolean(row.active) }));
  };

  function bootstrap(user) {
    return { helpArticles: helpArticles(user), contactInfo: loadContactInfo(db), homeLayout: loadHomeLayout(db) };
  }

  function readLegalMeta(body) {
    return {
      title: text(body.title, 'عنوان المستند', { min: 3, max: 120 }),
      title_en: text(body.title_en ?? '', 'العنوان بالإنجليزية', { min: 0, max: 120 }),
      audience: choices(body.audience, AUDIENCES, 'فئة واحدة على الأقل يظهر لها المستند'),
      placements: choices(body.placements ?? [], LEGAL_PLACEMENTS, 'أماكن ظهور صالحة', { min: 0 }),
      active: body.active !== false,
    };
  }

  function readHelp(body) {
    const topic = String(body.topic || 'start');
    failIf(!HELP_TOPICS.some(([key]) => key === topic), 400, 'اختر قسمًا صالحًا.', 'invalid_topic');
    return {
      topic,
      question: text(body.question, 'السؤال', { min: 5, max: 200 }),
      answer: text(body.answer, 'الجواب', { min: 5, max: 4000 }),
      audience: choices(body.audience, AUDIENCES, 'فئة واحدة على الأقل يظهر لها السؤال'),
      active: body.active !== false,
    };
  }

  function readContact(body) {
    const entries = (value, label, check) => {
      failIf(value !== undefined && !Array.isArray(value), 400, `${label} غير صالحة.`, 'invalid_contact');
      failIf((value || []).length > 6, 400, `أضف ٦ عناوين كحد أقصى في ${label}.`, 'invalid_contact');
      return (value || []).map((item) => {
        failIf(!item || typeof item !== 'object', 400, `${label} غير صالحة.`, 'invalid_contact');
        const entry = { label: text(item.label ?? '', 'الوصف', { min: 0, max: 60 }), value: text(item.value, label, { min: 3, max: 120 }) };
        failIf(!check(entry.value), 400, `«${entry.value}» غير صالح في ${label}.`, 'invalid_contact');
        return entry;
      });
    };
    const phone = (value) => /^\+?[\d\s-]{6,20}$/.test(value);
    const whatsapp = text(body.whatsapp ?? '', 'رقم واتساب', { min: 0, max: 20 });
    failIf(whatsapp && !phone(whatsapp), 400, 'رقم واتساب غير صالح.', 'invalid_contact');
    return {
      emails: entries(body.emails, 'البريد الإلكتروني', (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)),
      phones: entries(body.phones, 'أرقام الهاتف', phone),
      whatsapp,
      address: text(body.address ?? '', 'العنوان', { min: 0, max: 300 }),
      hours: text(body.hours ?? '', 'أوقات العمل', { min: 0, max: 300 }),
      form: body.form !== false,
    };
  }

  function readHomeLayout(body) {
    failIf(!body || !Array.isArray(body.sections) || !body.banner || typeof body.banner !== 'object', 400, 'بيانات الصفحة الرئيسية غير صالحة.', 'invalid_home');
    const keys = HOME_SECTIONS.map(([key]) => key);
    failIf(body.sections.length !== keys.length || keys.some((key) => body.sections.filter((item) => item?.key === key).length !== 1),
      400, 'يجب أن تحتوي القائمة على كل الأقسام مرة واحدة.', 'invalid_home');
    const limits = Object.fromEntries(HOME_SECTIONS.map(([key, , , limit]) => [key, limit]));
    const sections = body.sections.map((item) => {
      const limit = Number(item.limit);
      failIf(limits[item.key] && (!Number.isInteger(limit) || limit < 1 || limit > 12), 400, 'عدد العناصر في القسم من ١ إلى ١٢.', 'invalid_home');
      return {
        key: item.key,
        visible: item.visible !== false,
        title: text(item.title, 'عنوان القسم', { min: 2, max: 80 }),
        description: text(item.description ?? '', 'وصف القسم', { min: 0, max: 200 }),
        title_en: text(item.title_en ?? '', 'العنوان بالإنجليزية', { min: 0, max: 80 }),
        description_en: text(item.description_en ?? '', 'الوصف بالإنجليزية', { min: 0, max: 200 }),
        limit: limits[item.key] ? limit : 0,
      };
    });
    const banner = Object.fromEntries(Object.keys(DEFAULT_BANNER).map((key) => [key,
      text(body.banner[key] ?? '', 'نص البانر', { min: key === 'title' ? 5 : 0, max: key.startsWith('subtitle') ? 200 : 100 })]));
    return { banner, sections };
  }

  function move(table, idColumn, id, direction) {
    failIf(!['up', 'down'].includes(direction), 400, 'اتجاه الترتيب غير صالح.', 'invalid_direction');
    const order = db.prepare(`SELECT ${idColumn} AS id FROM ${table} ORDER BY position,created_at`).all().map((item) => item.id);
    const index = order.indexOf(id);
    const target = index + (direction === 'up' ? -1 : 1);
    if (target >= 0 && target < order.length) [order[index], order[target]] = [order[target], order[index]];
    transaction(db, () => order.forEach((itemId, position) => db.prepare(`UPDATE ${table} SET position=? WHERE ${idColumn}=?`).run(position, itemId)));
  }

  /** Handles the admin routes for these pages; returns the response, or undefined when the route is not ours. */
  async function handle({ method, pathname, user, readBody }) {
    if (!pathname.startsWith('/api/admin/legal-documents') && !pathname.startsWith('/api/admin/help-articles')
      && pathname !== '/api/admin/contact-info' && pathname !== '/api/admin/home-layout') return undefined;
    failIf(user.role !== 'admin', 403, 'هذا الإجراء للإدارة فقط.', 'forbidden');

    if (method === 'POST' && pathname === '/api/admin/legal-documents') {
      const meta = readLegalMeta(await readBody());
      const key = `doc-${randomBytes(4).toString('hex')}`;
      const position = Number(db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next FROM legal_documents').get().next);
      db.prepare(`INSERT INTO legal_documents(document_key,title,title_en,audience,placements,active,position,builtin,updated_by,created_at)
        VALUES(?,?,?,?,?,?,?,0,?,?)`).run(key, meta.title, meta.title_en, JSON.stringify(meta.audience), JSON.stringify(meta.placements),
        meta.active ? 1 : 0, position, user.id, now());
      audit(db, user.id, `إضافة مستند قانوني «${meta.title}»`);
      return { status: 201, body: { key } };
    }
    let match = pathname.match(/^\/api\/admin\/legal-documents\/([a-z0-9-]{1,40})(\/move)?$/);
    if (match) {
      const row = db.prepare('SELECT * FROM legal_documents WHERE document_key=?').get(match[1]);
      failIf(!row, 404, 'المستند غير موجود.', 'not_found');
      if (method === 'POST' && match[2]) {
        move('legal_documents', 'document_key', row.document_key, (await readBody()).direction);
        return { status: 200, body: { ok: true } };
      }
      if (method === 'PATCH' && !match[2]) {
        const meta = readLegalMeta(await readBody());
        db.prepare('UPDATE legal_documents SET title=?,title_en=?,audience=?,placements=?,active=?,updated_by=? WHERE document_key=?')
          .run(meta.title, meta.title_en, JSON.stringify(meta.audience), JSON.stringify(meta.placements), meta.active ? 1 : 0, user.id, row.document_key);
        audit(db, user.id, `تعديل إعدادات المستند القانوني «${meta.title}»${meta.active ? '' : ' (مخفي)'}`);
        return { status: 200, body: { key: row.document_key } };
      }
      if (method === 'DELETE' && !match[2]) {
        failIf(row.builtin, 409, 'هذا من المستندات الأساسية ولا يُحذف، ويمكنك إخفاؤه بدلًا من ذلك.', 'builtin_document');
        db.prepare('DELETE FROM legal_documents WHERE document_key=?').run(row.document_key);
        audit(db, user.id, `حذف المستند القانوني «${row.title}»`);
        return { status: 200, body: { ok: true } };
      }
    }

    if (method === 'POST' && pathname === '/api/admin/help-articles') {
      const article = readHelp(await readBody());
      const id = `HELP-${randomBytes(6).toString('hex')}`;
      const position = Number(db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next FROM help_articles').get().next);
      db.prepare('INSERT INTO help_articles(id,topic,question,answer,audience,position,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(id, article.topic, article.question, article.answer, JSON.stringify(article.audience), position, article.active ? 1 : 0, now(), now());
      audit(db, user.id, `إضافة سؤال في مركز المساعدة: ${article.question}`);
      return { status: 201, body: { id } };
    }
    match = pathname.match(/^\/api\/admin\/help-articles\/([A-Za-z0-9_-]+)(\/move)?$/);
    if (match) {
      const row = db.prepare('SELECT * FROM help_articles WHERE id=?').get(match[1]);
      failIf(!row, 404, 'السؤال غير موجود.', 'not_found');
      if (method === 'POST' && match[2]) {
        move('help_articles', 'id', row.id, (await readBody()).direction);
        return { status: 200, body: { ok: true } };
      }
      if (method === 'PATCH' && !match[2]) {
        const article = readHelp(await readBody());
        db.prepare('UPDATE help_articles SET topic=?,question=?,answer=?,audience=?,active=?,updated_at=? WHERE id=?')
          .run(article.topic, article.question, article.answer, JSON.stringify(article.audience), article.active ? 1 : 0, now(), row.id);
        audit(db, user.id, `تعديل سؤال في مركز المساعدة: ${article.question}`);
        return { status: 200, body: { id: row.id } };
      }
      if (method === 'DELETE' && !match[2]) {
        db.prepare('DELETE FROM help_articles WHERE id=?').run(row.id);
        audit(db, user.id, `حذف سؤال من مركز المساعدة: ${row.question}`);
        return { status: 200, body: { ok: true } };
      }
    }

    if (method === 'PUT' && pathname === '/api/admin/home-layout') {
      const layout = readHomeLayout(await readBody());
      db.prepare(`INSERT INTO site_info(key,value,updated_at) VALUES('home',?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).run(JSON.stringify(layout), now());
      audit(db, user.id, 'تحديث ترتيب أقسام الصفحة الرئيسية');
      return { status: 200, body: { homeLayout: loadHomeLayout(db) } };
    }
    if (method === 'PUT' && pathname === '/api/admin/contact-info') {
      const contact = readContact(await readBody());
      db.prepare(`INSERT INTO site_info(key,value,updated_at) VALUES('contact',?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).run(JSON.stringify(contact), now());
      audit(db, user.id, 'تحديث بيانات «اتصل بنا»');
      return { status: 200, body: { contactInfo: contact } };
    }
    return undefined;
  }

  // ---------- public pages ----------

  /** The /help and /contact pages, or null when the path is not one of them. */
  function renderPage(pathname, { origin, platformName, footerLinks }) {
    if (pathname === '/help' || pathname === '/help/') {
      const articles = helpArticles(null).filter((row) => row.active && row.audience.includes('visitor'));
      const groups = HELP_TOPICS.map(([key, label]) => [label, articles.filter((item) => item.topic === key)]).filter(([, items]) => items.length);
      const body = `<h1>مركز المساعدة</h1><p class="lead">شروحات قصيرة لاستخدام ${escapeHtml(platformName)}: الحساب والحجز والدفع والإلغاء.</p>
${groups.length ? groups.map(([label, items]) => `<section class="faq-group"><h2>${escapeHtml(label)}</h2>${items.map((item) => `<details><summary>${escapeHtml(item.question)}</summary><p>${escapeHtml(item.answer)}</p></details>`).join('')}</section>`).join('') : '<p class="empty">لم تُضف شروحات بعد.</p>'}
<div class="cta-box"><span>لم تجد ما تبحث عنه؟</span><a class="cta" href="/contact">اتصل بنا</a></div>`;
      return {
        status: 200,
        html: publicPageShell({
          origin, platformName, footerLinks, title: 'مركز المساعدة', url: `${origin}/help`, body, extraCss: PAGE_CSS, noindex: !articles.length,
          description: `مساعدة في استخدام ${platformName}: إنشاء الحساب والحجز والدفع والإلغاء.`,
          crumbs: [['الرئيسية', `${origin}/`], ['مركز المساعدة', `${origin}/help`]],
        }),
      };
    }
    if (pathname === '/contact' || pathname === '/contact/') {
      const contact = loadContactInfo(db);
      const lines = (items, href) => items.map((item) => `<p>${item.label ? `${escapeHtml(item.label)}: ` : ''}<a href="${href(item.value)}" dir="ltr">${escapeHtml(item.value)}</a></p>`).join('');
      const digits = (value) => value.replace(/[^\d+]/g, '');
      const cards = [
        contact.emails.length ? `<div class="contact-card"><h2>البريد الإلكتروني</h2>${lines(contact.emails, (value) => `mailto:${escapeHtml(value)}`)}</div>` : '',
        contact.phones.length ? `<div class="contact-card"><h2>الهاتف</h2>${lines(contact.phones, (value) => `tel:${escapeHtml(digits(value))}`)}</div>` : '',
        contact.whatsapp ? `<div class="contact-card"><h2>واتساب</h2><p><a href="https://wa.me/${escapeHtml(digits(contact.whatsapp).replace('+', ''))}" dir="ltr" rel="noopener">${escapeHtml(contact.whatsapp)}</a></p></div>` : '',
        contact.address ? `<div class="contact-card"><h2>العنوان</h2><p>${escapeHtml(contact.address)}</p></div>` : '',
        contact.hours ? `<div class="contact-card"><h2>أوقات العمل</h2><p>${escapeHtml(contact.hours)}</p></div>` : '',
      ].filter(Boolean);
      const body = `<h1>اتصل بنا</h1><p class="lead">يسعد فريق ${escapeHtml(platformName)} بالرد على أسئلتك واقتراحاتك.</p>
${cards.length ? `<div class="contact-grid">${cards.join('')}</div>` : ''}
${contact.form ? `<div class="cta-box"><span>يمكنك أيضًا إرسال رسالة من حسابك، ويصلك الرد في الإشعارات وعلى بريدك.</span><a class="cta" href="/">افتح الموقع وأرسل رسالة</a></div>` : ''}
${!cards.length && !contact.form ? '<p class="empty">لم تُضف بيانات التواصل بعد.</p>' : ''}`;
      return {
        status: 200,
        html: publicPageShell({
          origin, platformName, footerLinks, title: 'اتصل بنا', url: `${origin}/contact`, body, extraCss: PAGE_CSS,
          description: `طرق التواصل مع فريق ${platformName}.`,
          crumbs: [['الرئيسية', `${origin}/`], ['اتصل بنا', `${origin}/contact`]],
        }),
      };
    }
    return null;
  }

  const sitemapPaths = () => ['/contact', ...(helpArticles(null).some((row) => row.active && row.audience.includes('visitor')) ? ['/help'] : [])];

  return { handle, bootstrap, renderPage, sitemapPaths };
}
