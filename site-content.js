// Content the administration writes for the public site and the app: frequently asked
// questions, blog posts and the "why book with Ons" highlights on the home page.

import { randomBytes } from 'node:crypto';
import { escapeHtml, publicPageShell } from './seo-pages.js';
import { ALL_AUDIENCES, AUDIENCES, audienceOf, shownTo } from './site-info.js';

export const FAQ_CATEGORIES = [
  ['general', 'عام'],
  ['booking', 'الحجز والدفع'],
  ['owners', 'أصحاب القاعات'],
  ['providers', 'مقدمو الخدمات'],
];

export const HIGHLIGHT_ICONS = ['tag', 'calendar', 'shield', 'star', 'users', 'heart', 'check', 'support'];

// Each starter item carries its English text, shown to those who chose English.
const DEFAULT_HIGHLIGHTS = [
  ['tag', 'أسعار واضحة قبل الطلب', 'ترى سعر الباقة والتأمين والضريبة قبل أن ترسل طلبك، فلا مفاجآت عند الدفع.',
    'Clear prices before you book', 'You see the package price, security deposit and tax before you send your request, so there are no surprises at payment.'],
  ['calendar', 'توفر يحدّثه صاحب القاعة', 'الأيام المحجوزة والمغلقة تظهر في التقويم، ويرفض النظام أي حجز على يوم غير متاح.',
    'Availability kept current by the owner', 'Booked and closed days show on the calendar, and the system refuses any booking on an unavailable day.'],
  ['shield', 'دفع آمن وموثّق', 'ادفع بالبطاقة عبر بوابة دفع آمنة، أو بالتحويل البنكي مع رفع الإيصال لمراجعته.',
    'Secure, documented payment', 'Pay by card through a secure payment gateway, or by bank transfer with a receipt you upload for review.'],
  ['star', 'تقييمات من حجوزات حقيقية', 'لا يقيّم القاعة إلا عميل حجزها وانتهت مناسبته فيها.',
    'Reviews from real bookings', 'Only a customer who booked the venue and held their event there can review it.'],
];

const DEFAULT_FAQS = [
  ['booking', 'كيف أحجز قاعة عبر أنس؟', 'ابحث عن القاعة المناسبة، واختر التاريخ والباقة وعدد الضيوف، ثم أرسل طلب الحجز. بعد موافقة صاحب القاعة تُكمل الدفع خلال المهلة الظاهرة في حجزك. بعض القاعات تقبل الطلب فورًا وتنقلك للدفع مباشرة.',
    'How do I book a venue on Ons?', 'Find the right venue, choose the date, package and number of guests, then send a booking request. Once the venue owner approves it, complete the payment within the time shown in your booking. Some venues accept requests instantly and take you straight to payment.'],
  ['booking', 'ما طرق الدفع المتاحة؟', 'تظهر طرق الدفع المتاحة عند إتمام الحجز، مثل البطاقة البنكية عبر بوابة الدفع أو التحويل البنكي مع رفع الإيصال.',
    'What payment methods are available?', 'The available payment methods appear when you complete your booking, such as a bank card through the payment gateway or a bank transfer with an uploaded receipt.'],
  ['booking', 'هل يمكنني إلغاء الحجز؟', 'يعتمد الإلغاء على سياسة القاعة الظاهرة في صفحتها قبل الحجز. تجد زر الإلغاء في «حجوزاتي» إذا كان الحجز ما زال ضمن المدة المسموحة.',
    'Can I cancel my booking?', 'Cancellation follows the venue policy shown on its page before you book. You will find the cancel button in “My bookings” while the booking is still within the allowed period.'],
  ['owners', 'كيف أضيف قاعتي إلى أنس؟', 'سجّل حسابًا ثم قدّم «طلب صاحب قاعة» من الإعدادات مع بيانات القاعة والترخيص والصور. تراجع الإدارة الطلب، وبعد الموافقة تدير قاعتك وحجوزاتها من مساحة صاحب القاعة.',
    'How do I add my venue to Ons?', 'Create an account, then send a “Venue owner application” from Settings with the venue details, licence and photos. The administration reviews it, and once it is approved you manage your venue and its bookings from the venue owner workspace.'],
  ['general', 'كيف أتواصل مع فريق الدعم؟', 'من الإعدادات اختر «التواصل معنا» واكتب رسالتك، ويصلك الرد في الإشعارات وعلى بريدك الإلكتروني.',
    'How do I contact the support team?', 'In Settings choose “Contact us” and write your message. The reply reaches you in your notifications and by email.'],
];

/** Adds the column when an older database lacks it. */
function addColumn(db, table, column) {
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`).get(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  }
}

export function ensureSiteContentSchema(db) {
  const has = (table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
  const hadFaqs = has('faqs');
  const hadHighlights = has('home_highlights');
  db.exec(`
    CREATE TABLE IF NOT EXISTS faqs (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL DEFAULT 'general',
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS blog_posts (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      excerpt TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      cover_path TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
      published_at TEXT,
      author_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS blog_published ON blog_posts(status, published_at);
    CREATE TABLE IF NOT EXISTS home_highlights (
      id TEXT PRIMARY KEY,
      icon TEXT NOT NULL DEFAULT 'check',
      title TEXT NOT NULL,
      text TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0
    );
  `);
  // Who each question is shown to: visitors, customers, venue owners and service providers.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('faqs') WHERE name='audience'").get()) {
    db.exec(`ALTER TABLE faqs ADD COLUMN audience TEXT NOT NULL DEFAULT '${ALL_AUDIENCES}'`);
  }
  // English versions, shown to those who chose English; empty means Arabic only.
  ['question_en', 'answer_en'].forEach((column) => addColumn(db, 'faqs', column));
  ['title_en', 'text_en'].forEach((column) => addColumn(db, 'home_highlights', column));
  // Starter content, written once when the tables first appear; the admin edits or deletes it.
  const now = new Date().toISOString();
  if (!hadFaqs) {
    const insert = db.prepare('INSERT INTO faqs(id,category,question,answer,position,active,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?)');
    DEFAULT_FAQS.forEach(([category, question, answer], index) => insert.run(`FAQ-${randomBytes(6).toString('hex')}`, category, question, answer, index, now, now));
  }
  // Starter questions the admin left as written get their English text, here and in older databases.
  const faqEnglish = db.prepare(`UPDATE faqs SET question_en=?,answer_en=? WHERE question=? AND answer=? AND question_en='' AND answer_en=''`);
  DEFAULT_FAQS.forEach(([, question, answer, questionEn, answerEn]) => faqEnglish.run(questionEn, answerEn, question, answer));
  if (!hadHighlights) {
    const insert = db.prepare('INSERT INTO home_highlights(id,icon,title,text,position) VALUES(?,?,?,?,?)');
    DEFAULT_HIGHLIGHTS.forEach(([icon, title, text], index) => insert.run(`HL-${randomBytes(6).toString('hex')}`, icon, title, text, index));
  }
  const highlightEnglish = db.prepare(`UPDATE home_highlights SET title_en=?,text_en=? WHERE title=? AND text=? AND title_en='' AND text_en=''`);
  DEFAULT_HIGHLIGHTS.forEach(([, title, text, titleEn, textEn]) => highlightEnglish.run(titleEn, textEn, title, text));
}

const MAX_COVER_BYTES = 5 * 1024 * 1024;
export const COVER_BODY_LIMIT = Math.ceil(MAX_COVER_BYTES * 1.4) + 256 * 1024;

/** A URL-safe slug that keeps Arabic letters: "قاعات الأفراح في مسقط" → "قاعات-الأفراح-في-مسقط". */
export function slugify(value) {
  return String(value || '').normalize('NFC').trim().toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/** Plain text with blank-line paragraphs, "## " headings and "- " lists, escaped into HTML. */
export function renderPostBody(body) {
  return String(body || '').replace(/\r\n/g, '\n').split(/\n{2,}/).map((block) => {
    const lines = block.split('\n').filter((line) => line.trim());
    if (!lines.length) return '';
    if (lines.length === 1 && /^##\s+/.test(lines[0])) return `<h2>${escapeHtml(lines[0].replace(/^##\s+/, ''))}</h2>`;
    if (lines.every((line) => /^[-•]\s+/.test(line))) return `<ul>${lines.map((line) => `<li>${escapeHtml(line.replace(/^[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    return `<p>${lines.map(escapeHtml).join('<br>')}</p>`;
  }).join('\n');
}

const BLOG_CSS = `
.posts{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:18px}
.post-card a{display:block;height:100%;background:#fff;border:1px solid #eee3e1;border-radius:16px;overflow:hidden;text-decoration:none;color:inherit}
.post-card a:hover{border-color:#c9a3ad}.post-card img,.post-card .no-image{display:block;width:100%;height:180px;object-fit:cover;background:#efe6e3}
.post-card .body p{margin:6px 0 0;color:#5b4b51;font-size:.95rem}.date{color:#83777a;font-size:.85rem}
article.post{max-width:760px}article.post .cover{width:100%;max-height:420px;object-fit:cover;border-radius:16px;margin:8px 0 18px}
article.post h2{color:#59172e;font-size:1.3rem;margin:26px 0 8px}article.post p,article.post li{font-size:1.05rem}
.faq-group{margin-top:26px}.faq-group h2{font-size:1.2rem;color:#59172e;margin:0 0 10px}
details{background:#fff;border:1px solid #eee3e1;border-radius:14px;margin-bottom:10px;padding:0 16px}
summary{cursor:pointer;font-weight:700;padding:14px 0;list-style-position:inside}details p{margin:0 0 14px;color:#4b3a41;white-space:pre-line}
.cta-box{margin-top:32px;background:#fff;border:1px solid #eee3e1;border-radius:16px;padding:18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
`;

function formatDate(value) {
  return /^\d{4}-\d{2}-\d{2}/.test(value || '')
    ? new Date(`${value.slice(0, 10)}T12:00:00Z`).toLocaleDateString('ar-OM', { year: 'numeric', month: 'long', day: 'numeric', numberingSystem: 'latn' })
    : '';
}

export function createSiteContent({ db, getNow, transaction, saveCover, audit, HttpError }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };
  const text = (value, label, { min = 1, max = 200 } = {}) => {
    failIf(value !== undefined && value !== null && typeof value !== 'string', 400, `${label} غير صالح.`, 'invalid_text');
    const result = String(value ?? '').trim();
    failIf(result.length < min || result.length > max, 400, min > 0 && !result.length ? `اكتب ${label}.` : `${label} يجب أن يكون بين ${min} و${max} حرفًا.`, 'invalid_text');
    return result;
  };
  const now = () => getNow().toISOString();

  /** The questions this audience sees (null = the administration, which sees all of them). */
  const faqs = (key = 'visitor') => db.prepare('SELECT id,category,question,answer,question_en,answer_en,audience,position,active FROM faqs ORDER BY position,created_at').all()
    .filter((row) => key === null || (row.active && shownTo(row.audience, key)))
    .map((row) => ({ ...row, audience: JSON.parse(row.audience || '[]'), active: Boolean(row.active) }));
  const highlights = () => db.prepare('SELECT id,icon,title,text,title_en,text_en FROM home_highlights ORDER BY position,id').all();
  const postSummary = (row) => ({
    id: row.id, slug: row.slug, title: row.title, excerpt: row.excerpt, cover_path: row.cover_path,
    status: row.status, published_at: row.published_at, created_at: row.created_at, updated_at: row.updated_at,
  });
  const publishedPosts = (limit = 100) => db.prepare(`SELECT * FROM blog_posts WHERE status='published' ORDER BY published_at DESC,created_at DESC LIMIT ?`).all(limit);
  const findPublished = (slug) => db.prepare(`SELECT * FROM blog_posts WHERE slug=? AND status='published'`).get(slug);

  function bootstrap(user) {
    const admin = user.role === 'admin';
    return {
      faqs: faqs(audienceOf(user)),
      homeHighlights: highlights(),
      blogPosts: admin
        ? db.prepare('SELECT * FROM blog_posts ORDER BY COALESCE(published_at,created_at) DESC LIMIT 300').all().map((row) => ({ ...postSummary(row), body: row.body }))
        : publishedPosts(20).map(postSummary),
    };
  }

  function uniqueSlug(wanted, exceptId = '') {
    const base = slugify(wanted) || `post-${randomBytes(3).toString('hex')}`;
    let slug = base;
    for (let n = 2; db.prepare('SELECT 1 FROM blog_posts WHERE slug=? AND id<>?').get(slug, exceptId); n += 1) slug = `${base}-${n}`;
    return slug;
  }

  function readFaq(body) {
    const category = String(body.category || 'general');
    failIf(!FAQ_CATEGORIES.some(([key]) => key === category), 400, 'اختر تصنيفًا صالحًا للسؤال.', 'invalid_category');
    const audience = body.audience === undefined ? AUDIENCES : body.audience;
    failIf(!Array.isArray(audience) || !audience.length || audience.some((item) => !AUDIENCES.includes(item)),
      400, 'اختر فئة واحدة على الأقل يظهر لها السؤال.', 'invalid_audience');
    const questionEn = text(body.question_en ?? '', 'السؤال بالإنجليزية', { min: 0, max: 200 });
    const answerEn = text(body.answer_en ?? '', 'الجواب بالإنجليزية', { min: 0, max: 3000 });
    failIf(Boolean(questionEn) !== Boolean(answerEn), 400, 'اكتب السؤال والجواب بالإنجليزية معًا، أو اتركهما فارغين.', 'invalid_text');
    return {
      category, question: text(body.question, 'السؤال', { min: 5, max: 200 }), answer: text(body.answer, 'الجواب', { min: 5, max: 3000 }),
      question_en: questionEn, answer_en: answerEn,
      audience: AUDIENCES.filter((item) => audience.includes(item)), active: body.active !== false,
    };
  }

  async function savePost(user, id, body) {
    const existing = id ? db.prepare('SELECT * FROM blog_posts WHERE id=?').get(id) : null;
    failIf(id && !existing, 404, 'المقال غير موجود.', 'not_found');
    const title = text(body.title, 'عنوان المقال', { min: 5, max: 140 });
    const excerpt = text(body.excerpt ?? '', 'الملخص', { min: 0, max: 300 });
    const content = text(body.body, 'نص المقال', { min: 30, max: 40000 });
    const status = body.status === 'published' ? 'published' : 'draft';
    failIf(body.slug !== undefined && body.slug !== '' && !slugify(body.slug), 400, 'رابط المقال غير صالح.', 'invalid_slug');
    const slug = uniqueSlug(body.slug || existing?.slug || title, existing?.id || '');
    let cover = existing?.cover_path || '';
    if (body.remove_cover === true) cover = '';
    if (body.cover_data_url) cover = await saveCover(body.cover_data_url);
    const time = now();
    const publishedAt = status === 'published' ? (existing?.published_at || time) : null;
    const postId = existing?.id || `POST-${randomBytes(6).toString('hex')}`;
    transaction(db, () => {
      if (existing) {
        db.prepare(`UPDATE blog_posts SET slug=?,title=?,excerpt=?,body=?,cover_path=?,status=?,published_at=?,updated_at=? WHERE id=?`)
          .run(slug, title, excerpt, content, cover, status, publishedAt, time, postId);
      } else {
        db.prepare(`INSERT INTO blog_posts(id,slug,title,excerpt,body,cover_path,status,published_at,author_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
          .run(postId, slug, title, excerpt, content, cover, status, publishedAt, user.id, time, time);
      }
      audit(db, user.id, `${existing ? 'تعديل' : 'إضافة'} مقال «${title}»${status === 'published' ? ' (منشور)' : ' (مسودة)'}`);
    });
    return postSummary(db.prepare('SELECT * FROM blog_posts WHERE id=?').get(postId));
  }

  /** Handles the content routes; returns the response body, or undefined when the route is not ours. */
  async function handle({ method, pathname, user, readBody }) {
    let match = pathname.match(/^\/api\/blog\/([^/]{1,240})$/);
    if (method === 'GET' && match) {
      let slug = '';
      try { slug = decodeURIComponent(match[1]); } catch { slug = ''; }
      const post = findPublished(slug);
      failIf(!post, 404, 'المقال غير موجود.', 'not_found');
      return { status: 200, body: { post: { ...postSummary(post), body: post.body } } };
    }
    if (!pathname.startsWith('/api/admin/faqs') && !pathname.startsWith('/api/admin/blog') && pathname !== '/api/admin/home-highlights') return undefined;
    failIf(user.role !== 'admin', 403, 'هذا الإجراء للإدارة فقط.', 'forbidden');

    if (method === 'POST' && pathname === '/api/admin/faqs') {
      const faq = readFaq(await readBody());
      const id = `FAQ-${randomBytes(6).toString('hex')}`;
      const position = Number(db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next FROM faqs').get().next);
      db.prepare('INSERT INTO faqs(id,category,question,answer,question_en,answer_en,audience,position,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, faq.category, faq.question, faq.answer, faq.question_en, faq.answer_en, JSON.stringify(faq.audience), position, faq.active ? 1 : 0, now(), now());
      audit(db, user.id, `إضافة سؤال شائع: ${faq.question}`);
      return { status: 201, body: { id } };
    }
    match = pathname.match(/^\/api\/admin\/faqs\/([A-Za-z0-9_-]+)(\/move)?$/);
    if (match) {
      const row = db.prepare('SELECT * FROM faqs WHERE id=?').get(match[1]);
      failIf(!row, 404, 'السؤال غير موجود.', 'not_found');
      if (method === 'POST' && match[2]) {
        const { direction } = await readBody();
        failIf(!['up', 'down'].includes(direction), 400, 'اتجاه الترتيب غير صالح.', 'invalid_direction');
        const list = db.prepare('SELECT id FROM faqs ORDER BY position,created_at').all().map((item) => item.id);
        const index = list.indexOf(row.id);
        const target = index + (direction === 'up' ? -1 : 1);
        if (target >= 0 && target < list.length) [list[index], list[target]] = [list[target], list[index]];
        transaction(db, () => list.forEach((faqId, position) => db.prepare('UPDATE faqs SET position=? WHERE id=?').run(position, faqId)));
        return { status: 200, body: { ok: true } };
      }
      if (method === 'PATCH' && !match[2]) {
        const faq = readFaq(await readBody());
        db.prepare('UPDATE faqs SET category=?,question=?,answer=?,question_en=?,answer_en=?,audience=?,active=?,updated_at=? WHERE id=?')
          .run(faq.category, faq.question, faq.answer, faq.question_en, faq.answer_en, JSON.stringify(faq.audience), faq.active ? 1 : 0, now(), row.id);
        audit(db, user.id, `تعديل سؤال شائع: ${faq.question}`);
        return { status: 200, body: { id: row.id } };
      }
      if (method === 'DELETE' && !match[2]) {
        db.prepare('DELETE FROM faqs WHERE id=?').run(row.id);
        audit(db, user.id, `حذف سؤال شائع: ${row.question}`);
        return { status: 200, body: { ok: true } };
      }
    }

    if (method === 'POST' && pathname === '/api/admin/blog') {
      return { status: 201, body: { post: await savePost(user, '', await readBody(COVER_BODY_LIMIT)) } };
    }
    match = pathname.match(/^\/api\/admin\/blog\/([A-Za-z0-9_-]+)$/);
    if (match && method === 'PATCH') return { status: 200, body: { post: await savePost(user, match[1], await readBody(COVER_BODY_LIMIT)) } };
    if (match && method === 'DELETE') {
      const row = db.prepare('SELECT title FROM blog_posts WHERE id=?').get(match[1]);
      failIf(!row, 404, 'المقال غير موجود.', 'not_found');
      db.prepare('DELETE FROM blog_posts WHERE id=?').run(match[1]);
      audit(db, user.id, `حذف مقال «${row.title}»`);
      return { status: 200, body: { ok: true } };
    }

    if (method === 'PUT' && pathname === '/api/admin/home-highlights') {
      const { items } = await readBody();
      failIf(!Array.isArray(items) || !items.length || items.length > 8, 400, 'أضف من نقطة إلى ٨ نقاط.', 'invalid_highlights');
      const clean = items.map((item) => {
        failIf(!item || typeof item !== 'object', 400, 'بيانات النقطة غير صالحة.', 'invalid_highlights');
        failIf(!HIGHLIGHT_ICONS.includes(item.icon), 400, 'اختر أيقونة صالحة.', 'invalid_highlights');
        const titleEn = text(item.title_en ?? '', 'عنوان النقطة بالإنجليزية', { min: 0, max: 60 });
        const textEn = text(item.text_en ?? '', 'وصف النقطة بالإنجليزية', { min: 0, max: 200 });
        failIf(Boolean(titleEn) !== Boolean(textEn), 400, 'اكتب عنوان النقطة ووصفها بالإنجليزية معًا، أو اتركهما فارغين.', 'invalid_highlights');
        return { icon: item.icon, title: text(item.title, 'عنوان النقطة', { min: 2, max: 60 }), text: text(item.text, 'وصف النقطة', { min: 5, max: 200 }), title_en: titleEn, text_en: textEn };
      });
      transaction(db, () => {
        db.prepare('DELETE FROM home_highlights').run();
        const insert = db.prepare('INSERT INTO home_highlights(id,icon,title,text,title_en,text_en,position) VALUES(?,?,?,?,?,?,?)');
        clean.forEach((item, index) => insert.run(`HL-${randomBytes(6).toString('hex')}`, item.icon, item.title, item.text, item.title_en, item.text_en, index));
        audit(db, user.id, 'تحديث قسم «لماذا الحجز من أنس»');
      });
      return { status: 200, body: { items: highlights() } };
    }
    return undefined;
  }

  // ---------- public pages ----------

  const BLOG_PATH = /^\/blog(?:\/([^/]{1,240}))?\/?$/;

  /** The /faq, /blog and /blog/<slug> pages, or null when the path is not one of them. */
  function renderPage(pathname, { origin, platformName, footerLinks }) {
    if (pathname === '/faq' || pathname === '/faq/') {
      const groups = FAQ_CATEGORIES.map(([key, label]) => [label, faqs().filter((item) => item.category === key)]).filter(([, items]) => items.length);
      const all = groups.flatMap(([, items]) => items);
      const body = `<h1>الأسئلة الشائعة</h1><p class="lead">إجابات عن أكثر ما يسأل عنه العملاء وأصحاب القاعات ومقدمو الخدمات في ${escapeHtml(platformName)}.</p>
${groups.length ? groups.map(([label, items]) => `<section class="faq-group"><h2>${escapeHtml(label)}</h2>${items.map((item) => `<details><summary>${escapeHtml(item.question)}</summary><p>${escapeHtml(item.answer)}</p></details>`).join('')}</section>`).join('') : '<p class="empty">لم تُنشر أسئلة بعد.</p>'}
<div class="cta-box"><span>لم تجد إجابتك؟ ابحث في مركز المساعدة أو راسل فريق الدعم.</span><a class="cta" href="/contact">اتصل بنا</a></div>`;
      return {
        status: 200,
        html: publicPageShell({
          origin, platformName, footerLinks, title: 'الأسئلة الشائعة', url: `${origin}/faq`, body, extraCss: BLOG_CSS, noindex: !all.length,
          description: `إجابات عن الحجز والدفع والإلغاء وتسجيل القاعات على ${platformName}.`,
          crumbs: [['الرئيسية', `${origin}/`], ['الأسئلة الشائعة', `${origin}/faq`]],
          data: all.length ? [{
            '@context': 'https://schema.org', '@type': 'FAQPage',
            mainEntity: all.map((item) => ({ '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer } })),
          }] : [],
        }),
      };
    }
    const match = BLOG_PATH.exec(pathname);
    if (!match) return null;
    if (!match[1]) {
      const posts = publishedPosts(200);
      const body = `<h1>مدونة ${escapeHtml(platformName)}</h1><p class="lead">أفكار ونصائح لتنظيم مناسبتك واختيار القاعة والخدمات المناسبة.</p>
${posts.length ? `<ul class="posts">${posts.map((post) => `<li class="post-card"><a href="/blog/${encodeURIComponent(post.slug)}">${post.cover_path ? `<img src="${escapeHtml(post.cover_path)}" alt="" loading="lazy">` : '<span class="no-image" aria-hidden="true">✎</span>'}<div class="body"><span class="date">${escapeHtml(formatDate(post.published_at))}</span><h3>${escapeHtml(post.title)}</h3>${post.excerpt ? `<p>${escapeHtml(post.excerpt)}</p>` : ''}</div></a></li>`).join('')}</ul>` : '<p class="empty">لا توجد مقالات منشورة بعد.</p>'}`;
      return {
        status: 200,
        html: publicPageShell({
          origin, platformName, footerLinks, title: `مدونة ${platformName}`, url: `${origin}/blog`, body, extraCss: BLOG_CSS, noindex: !posts.length,
          description: `مقالات ونصائح عن تنظيم المناسبات واختيار القاعات في عُمان من ${platformName}.`,
          crumbs: [['الرئيسية', `${origin}/`], ['المدونة', `${origin}/blog`]],
        }),
      };
    }
    let slug = '';
    try { slug = decodeURIComponent(match[1]); } catch { return { status: 404, html: '' }; }
    const post = findPublished(slug);
    if (!post) return { status: 404, html: '' };
    const url = `${origin}/blog/${encodeURIComponent(post.slug)}`;
    const others = publishedPosts(4).filter((item) => item.id !== post.id).slice(0, 3);
    const description = post.excerpt || String(post.body).replace(/^##\s+/gm, '').replace(/\s+/g, ' ').slice(0, 155);
    const body = `<article class="post"><span class="date">${escapeHtml(formatDate(post.published_at))}</span><h1>${escapeHtml(post.title)}</h1>
${post.cover_path ? `<img class="cover" src="${escapeHtml(post.cover_path)}" alt="">` : ''}
${renderPostBody(post.body)}
<div class="cta-box"><span>جاهز تختار قاعة مناسبتك؟</span><a class="cta" href="/halls">تصفح القاعات</a></div></article>
${others.length ? `<section class="links"><h2>مقالات أخرى</h2><div class="chips">${others.map((item) => `<a href="/blog/${encodeURIComponent(item.slug)}">${escapeHtml(item.title)}</a>`).join('')}</div></section>` : ''}`;
    return {
      status: 200,
      html: publicPageShell({
        origin, platformName, footerLinks, title: post.title, url, body, extraCss: BLOG_CSS, type: 'article', image: post.cover_path, description,
        crumbs: [['الرئيسية', `${origin}/`], ['المدونة', `${origin}/blog`], [post.title, url]],
        data: [{
          '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, description, url,
          datePublished: post.published_at, dateModified: post.updated_at,
          ...(post.cover_path ? { image: `${origin}${post.cover_path}` } : {}),
          publisher: { '@type': 'Organization', name: platformName },
        }],
      }),
    };
  }

  const sitemapPaths = () => [
    ...(faqs().length ? ['/faq'] : []),
    ...(publishedPosts(1).length ? ['/blog'] : []),
    ...publishedPosts(1000).map((post) => `/blog/${encodeURIComponent(post.slug)}`),
  ];

  return { handle, bootstrap, renderPage, sitemapPaths };
}
