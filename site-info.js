// What the administration controls about the platform's information pages: the legal documents
// (which ones exist, who sees them and where their links appear), the help center articles, and
// the contact details shown on the contact page.

import { randomBytes } from 'node:crypto';
import { escapeHtml, publicPageShell } from './seo-pages.js';
import { SUGGESTED_ABOUT, SUGGESTED_HELP, SUGGESTED_LEGAL } from './suggested-content.js';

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

// Each starter article carries its English text, shown to those who chose English.
const DEFAULT_HELP = [
  ['start', AUDIENCES, 'كيف أنشئ حسابًا في أنس؟', 'اضغط «إنشاء حساب» واكتب اسمك وبريدك أو رقم هاتفك وكلمة مرور. يمكنك تصفح القاعات والخدمات قبل التسجيل، ويُطلب الحساب عند إرسال أول طلب حجز.',
    'How do I create an Ons account?', 'Tap “Create account” and enter your name, your email or phone number, and a password. You can browse venues and services before signing up; you need an account when you send your first booking request.'],
  ['booking', ['visitor', 'customer'], 'متى يُؤكَّد حجزي؟', 'يُؤكَّد الحجز بعد موافقة صاحب القاعة وإتمام الدفع خلال المهلة الظاهرة في حجزك. تصلك رسالة وإشعار عند كل تغيير في حالة الحجز.',
    'When is my booking confirmed?', 'Your booking is confirmed once the venue owner approves it and you pay within the time shown in your booking. You get a message and a notification whenever its status changes.'],
  ['cancel', ['visitor', 'customer'], 'كيف يُسترد المبلغ عند الإلغاء؟', 'يُحسب المبلغ المسترد حسب سياسة الإلغاء الظاهرة في صفحة القاعة، ويُحوَّل إلى حساب الاسترداد البنكي الذي تحفظه في الإعدادات.',
    'How is my money refunded if I cancel?', 'The refund is worked out under the cancellation policy shown on the venue page, and it is transferred to the refund bank account you save in Settings.'],
  ['venues', ['visitor', 'owner'], 'كيف أغلق يومًا في تقويم قاعتي؟', 'من «التقويم» في لوحة صاحب القاعة اختر اليوم ثم «إغلاق اليوم». لا يستطيع العملاء طلب يوم مغلق.',
    'How do I close a day in my venue calendar?', 'In the venue owner dashboard open “Calendar”, choose the day, then “Close day”. Customers cannot request a closed day.'],
  ['services', ['visitor', 'provider'], 'كيف أفعّل خدمتي بعد الموافقة؟', 'من «خدماتي» افتح الخدمة وأكمل السعر والصور ثم فعّلها. تظهر الخدمة للعملاء بعد تفعيلها.',
    'How do I activate my service after approval?', 'In “My services” open the service, complete the price and photos, then activate it. Customers see the service once it is active.'],
];

/**
 * Icons the admin can put beside each part of the contact page. The website draws the SVG;
 * the app shows its own icon for the same key.
 */
export const CONTACT_ICONS = {
  mail: ['بريد', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'],
  at: ['علامة @', '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>'],
  phone: ['هاتف', '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>'],
  mobile: ['جوال', '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>'],
  headset: ['دعم فني', '<path d="M3 14v-2a9 9 0 0 1 18 0v2"/><rect x="2" y="14" width="5" height="6" rx="2"/><rect x="17" y="14" width="5" height="6" rx="2"/>'],
  whatsapp: ['واتساب', '<path d="M3 21l1.6-4.7A9 9 0 1 1 8 19.6z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-1.8-.9-.8.8a4 4 0 0 1-2.3-2.3l.8-.8-.9-1.8z"/>'],
  chat: ['محادثة', '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'],
  pin: ['موقع', '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'],
  building: ['مبنى', '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M10 21v-3h4v3"/>'],
  map: ['خريطة', '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>'],
  clock: ['ساعة', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'],
  calendar: ['تقويم', '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'],
  info: ['معلومة', '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'],
};
/** The parts of the contact page that carry an icon, with the one each starts with. */
export const CONTACT_ICON_SLOTS = { emails: 'mail', phones: 'phone', whatsapp: 'whatsapp', address: 'pin', hours: 'clock' };

export const contactIconSvg = (key, size = 20) => (CONTACT_ICONS[key]
  ? `<svg class="contact-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CONTACT_ICONS[key][1]}</svg>`
  : '');

const DEFAULT_CONTACT = { emails: [], phones: [], whatsapp: '', address: '', hours: '', form: true, social: [], icons: { ...CONTACT_ICON_SLOTS } };

/**
 * The social accounts the admin can link from the contact page: the hosts a link may point to,
 * the brand colour, and a 24×24 icon drawn in currentColor (the app ships the same icons as pictures).
 */
export const SOCIAL_PLATFORMS = [
  { key: 'instagram', label: 'إنستغرام', label_en: 'Instagram', hosts: ['instagram.com'], color: '#D6336C', ink: '#fff',
    icon: '<rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.2" cy="6.8" r="1.3" fill="currentColor"/>' },
  { key: 'x', label: 'إكس (تويتر)', label_en: 'X (Twitter)', hosts: ['x.com', 'twitter.com'], color: '#111111', ink: '#fff',
    icon: '<path d="M4.5 4h4.2l10.8 16h-4.2z" fill="currentColor"/><path d="M19 4.2 5 19.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' },
  { key: 'tiktok', label: 'تيك توك', label_en: 'TikTok', hosts: ['tiktok.com'], color: '#111111', ink: '#fff',
    icon: '<path d="M14 3.5v11a3.7 3.7 0 1 1-3.7-3.7" fill="none" stroke="#25F4EE" stroke-width="2.6" stroke-linecap="round" transform="translate(-0.8 0.6)"/><path d="M14 3.5v11a3.7 3.7 0 1 1-3.7-3.7M14 3.5c.4 2.7 2.3 4.4 5 4.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>' },
  { key: 'snapchat', label: 'سناب شات', label_en: 'Snapchat', hosts: ['snapchat.com'], color: '#FFFC00', ink: '#111',
    icon: '<path d="M12 3.2c3.2 0 5.3 2.4 5.3 5.5v2.1l1.7-.6c.7 0 1 .8.4 1.2-.8.6-2 .9-2.1 1.4.6 1.8 2 3 3.7 3.4-.3.8-1.6 1-2.5 1.2-.3.6-.2 1.3-.9 1.3-1 0-1.7-.3-2.7.2-.9.5-1.7 1.4-2.9 1.4s-2-.9-2.9-1.4c-1-.5-1.7-.2-2.7-.2-.7 0-.6-.7-.9-1.3-.9-.2-2.2-.4-2.5-1.2 1.7-.4 3.1-1.6 3.7-3.4-.1-.5-1.3-.8-2.1-1.4-.6-.4-.3-1.2.4-1.2l1.7.6V8.7c0-3.1 2.1-5.5 5.3-5.5z" fill="#fff" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>' },
  { key: 'facebook', label: 'فيسبوك', label_en: 'Facebook', hosts: ['facebook.com', 'fb.com'], color: '#1877F2', ink: '#fff',
    icon: '<path d="M13.4 21v-7.6h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.6-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.1H8v3h2.4V21z" fill="currentColor"/>' },
  { key: 'youtube', label: 'يوتيوب', label_en: 'YouTube', hosts: ['youtube.com', 'youtu.be'], color: '#FF0000', ink: '#fff',
    icon: '<rect x="2.5" y="5.5" width="19" height="13" rx="4" fill="currentColor"/><path d="M10 9v6l5.2-3z" fill="#FF0000"/>' },
  { key: 'linkedin', label: 'لينكدإن', label_en: 'LinkedIn', hosts: ['linkedin.com'], color: '#0A66C2', ink: '#fff',
    icon: '<circle cx="6.5" cy="6.3" r="1.8" fill="currentColor"/><rect x="4.9" y="9.4" width="3.2" height="9.8" fill="currentColor"/><path d="M10.4 9.4h3v1.4c.5-.9 1.6-1.7 3.2-1.7 3.1 0 3.5 2 3.5 4.5v5.6h-3.1v-4.9c0-1.2 0-2.6-1.6-2.6s-1.9 1.2-1.9 2.5v5h-3.1z" fill="currentColor"/>' },
  { key: 'telegram', label: 'تيليجرام', label_en: 'Telegram', hosts: ['t.me', 'telegram.me'], color: '#229ED9', ink: '#fff',
    icon: '<path d="M3.2 11.4 19.9 4.6c.8-.3 1.5.2 1.3 1.3l-2.8 13.4c-.2 1-.8 1.2-1.6.8l-4.4-3.2-2.1 2c-.2.2-.5.4-.9.4l.3-4.5 8.2-7.4c.4-.3-.1-.5-.6-.2L7.2 13.6 2.9 12.3c-.9-.3-.9-.9.3-.9z" fill="currentColor"/>' },
];

/** A social account's icon in its brand circle, for the server-built pages and the website. */
export function socialBadge(platform, size = 44) {
  return `<span class="social-badge" style="background:${platform.color};color:${platform.ink};width:${size}px;height:${size}px"><svg viewBox="0 0 24 24" width="${Math.round(size * 0.55)}" height="${Math.round(size * 0.55)}" aria-hidden="true">${platform.icon}</svg></span>`;
}

/** The visible accounts with a link, in the platforms' order, with what is needed to draw them. */
export function shownSocialLinks(contact) {
  const saved = new Map((contact.social || []).filter((item) => item.visible && item.url).map((item) => [item.key, item.url]));
  return SOCIAL_PLATFORMS.filter((platform) => saved.has(platform.key)).map((platform) => ({ ...platform, url: saved.get(platform.key) }));
}

/** The "about us" page. The admin rewrites it, adds or removes sections, or hides the page. */
const DEFAULT_ABOUT = SUGGESTED_ABOUT;

export function loadAboutPage(db) {
  const row = db.prepare("SELECT value FROM site_info WHERE key='about'").get();
  return { ...DEFAULT_ABOUT, ...(row ? parse(row.value, {}) : {}) };
}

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
  // English versions, shown to those who chose English; empty means Arabic only.
  for (const column of ['question_en', 'answer_en']) {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('help_articles') WHERE name=?").get(column)) {
      db.exec(`ALTER TABLE help_articles ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
    }
  }
  if (!hadHelp) {
    const now = new Date().toISOString();
    const insert = db.prepare('INSERT INTO help_articles(id,topic,question,answer,audience,position,active,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)');
    DEFAULT_HELP.forEach(([topic, audience, question, answer], index) => insert.run(`HELP-${randomBytes(6).toString('hex')}`,
      topic, question, answer, JSON.stringify(audience), index, now, now));
  }
  // Starter articles the admin left as written get their English text, here and in older databases.
  const helpEnglish = db.prepare(`UPDATE help_articles SET question_en=?,answer_en=? WHERE question=? AND answer=? AND question_en='' AND answer_en=''`);
  DEFAULT_HELP.forEach(([, , question, answer, questionEn, answerEn]) => helpEnglish.run(questionEn, answerEn, question, answer));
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
  const about = loadAboutPage(db).active ? [['/about', 'من نحن']] : [];
  return [...about, ...db.prepare("SELECT document_key,title,audience,placements FROM legal_documents WHERE active=1 ORDER BY position,created_at").all()
    .filter((row) => shownTo(row.audience, 'visitor') && list(row.placements).includes('footer'))
    .map((row) => [`/legal/${row.document_key}`, row.title || row.document_key])];
}

export function loadContactInfo(db) {
  const row = db.prepare("SELECT value FROM site_info WHERE key='contact'").get();
  const saved = row ? parse(row.value, {}) : {};
  return { ...DEFAULT_CONTACT, ...saved, icons: { ...CONTACT_ICON_SLOTS, ...(saved.icons || {}) } };
}

const PAGE_CSS = `
.help-search{width:100%;max-width:520px;padding:12px 14px;border:1px solid #e3d6d2;border-radius:12px;font:inherit;margin:6px 0 4px}
.faq-group{margin-top:26px}.faq-group h2{font-size:1.2rem;color:#59172e;margin:0 0 10px}
details{background:#fff;border:1px solid #eee3e1;border-radius:14px;margin-bottom:10px;padding:0 16px}
summary{cursor:pointer;font-weight:700;padding:14px 0;list-style-position:inside}details p{margin:0 0 14px;color:#4b3a41;white-space:pre-line}
.contact-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;margin-top:18px}
.contact-card{background:#fff;border:1px solid #eee3e1;border-radius:16px;padding:16px;min-width:0}.contact-card h2{font-size:1rem;color:#59172e;margin:0 0 8px;display:flex;align-items:center;gap:8px}
.contact-icon{flex:0 0 auto;width:34px;height:34px;padding:7px;border-radius:50%;background:#f8f0ee;color:#59172e;box-sizing:border-box}
.contact-card p{margin:6px 0;white-space:pre-line}.contact-card a{color:#59172e;font-weight:700}
.contact-card .contact-label{display:block;color:#7a6a70;font-size:.85rem;margin-bottom:2px}
.contact-card a[dir=ltr]{display:inline-block;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;vertical-align:bottom}
.social-row{display:flex;flex-wrap:wrap;gap:12px;margin-top:8px}.social-row a{display:flex;flex-direction:column;align-items:center;gap:6px;color:#38252d;font-size:.8rem;text-decoration:none;font-weight:600}
.social-badge{display:inline-grid;place-items:center;border-radius:50%;box-shadow:0 4px 12px #350b1b22;transition:transform .2s}.social-row a:hover .social-badge{transform:translateY(-3px) scale(1.05)}
.about-section{background:#fff;border:1px solid #eee3e1;border-radius:16px;padding:18px;margin-top:14px}.about-section h2{color:#59172e;font-size:1.1rem;margin:0 0 6px}.about-section p{margin:0;white-space:pre-line;line-height:1.9}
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
    return db.prepare('SELECT id,topic,question,answer,question_en,answer_en,audience,position,active FROM help_articles ORDER BY position,created_at').all()
      .filter((row) => key === null || (row.active && shownTo(row.audience, key)))
      .map((row) => ({ ...row, audience: list(row.audience), active: Boolean(row.active) }));
  };

  function bootstrap(user) {
    const admin = user?.role === 'admin';
    const contact = loadContactInfo(db);
    const about = loadAboutPage(db);
    return {
      helpArticles: helpArticles(user),
      // Hidden accounts stay with the admin; everyone else gets only the ones to show.
      contactInfo: admin ? contact : { ...contact, social: shownSocialLinks(contact).map(({ key, url }) => ({ key, url, visible: true })) },
      // The site draws the chosen icons from this, so the drawings live in one place.
      contactIcons: Object.fromEntries(Object.entries(CONTACT_ICONS).map(([key, [label]]) => [key, { label, svg: contactIconSvg(key) }])),
      socialPlatforms: SOCIAL_PLATFORMS,
      aboutPage: admin || about.active ? about : null,
      homeLayout: loadHomeLayout(db),
    };
  }

  // A link must be https and point at the platform it is saved under, so a hidden link cannot lead elsewhere.
  function readSocial(value) {
    failIf(value !== undefined && !Array.isArray(value), 400, 'حسابات التواصل الاجتماعي غير صالحة.', 'invalid_social');
    const seen = new Set();
    return (value || []).flatMap((item) => {
      failIf(!item || typeof item !== 'object', 400, 'حسابات التواصل الاجتماعي غير صالحة.', 'invalid_social');
      const platform = SOCIAL_PLATFORMS.find((entry) => entry.key === item.key);
      failIf(!platform || seen.has(item.key), 400, 'حساب تواصل اجتماعي غير معروف.', 'invalid_social');
      seen.add(item.key);
      let raw = text(item.url ?? '', `رابط ${platform.label}`, { min: 0, max: 300 });
      if (!raw) return [];
      if (!/^[a-z]+:\/\//i.test(raw)) raw = `https://${raw}`;
      let url;
      try { url = new URL(raw); } catch { url = null; }
      const host = url?.hostname.toLowerCase().replace(/^www\./, '');
      failIf(!url || url.protocol !== 'https:' || url.username || url.password
        || !platform.hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)),
      400, `رابط ${platform.label} يجب أن يبدأ بـ https://${platform.hosts[0]}/`, 'invalid_social');
      return [{ key: platform.key, url: url.href, visible: item.visible !== false }];
    });
  }

  function readAbout(body) {
    failIf(!body || typeof body !== 'object', 400, 'بيانات صفحة «من نحن» غير صالحة.', 'invalid_about');
    failIf(!Array.isArray(body.sections) || body.sections.length > 8, 400, 'أضف ٨ أقسام كحد أقصى.', 'invalid_about');
    return {
      active: body.active !== false,
      title: text(body.title, 'عنوان الصفحة', { min: 2, max: 80 }),
      title_en: text(body.title_en ?? '', 'العنوان بالإنجليزية', { min: 0, max: 80 }),
      intro: text(body.intro ?? '', 'المقدمة', { min: 0, max: 1500 }),
      intro_en: text(body.intro_en ?? '', 'المقدمة بالإنجليزية', { min: 0, max: 1500 }),
      sections: body.sections.map((section) => {
        failIf(!section || typeof section !== 'object', 400, 'قسم غير صالح.', 'invalid_about');
        return {
          title: text(section.title, 'عنوان القسم', { min: 2, max: 80 }),
          body: text(section.body, 'نص القسم', { min: 2, max: 2000 }),
          title_en: text(section.title_en ?? '', 'عنوان القسم بالإنجليزية', { min: 0, max: 80 }),
          body_en: text(section.body_en ?? '', 'نص القسم بالإنجليزية', { min: 0, max: 2000 }),
        };
      }),
    };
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
    const questionEn = text(body.question_en ?? '', 'السؤال بالإنجليزية', { min: 0, max: 200 });
    const answerEn = text(body.answer_en ?? '', 'الجواب بالإنجليزية', { min: 0, max: 4000 });
    failIf(Boolean(questionEn) !== Boolean(answerEn), 400, 'اكتب السؤال والجواب بالإنجليزية معًا، أو اتركهما فارغين.', 'invalid_text');
    return {
      topic,
      question: text(body.question, 'السؤال', { min: 5, max: 200 }),
      answer: text(body.answer, 'الجواب', { min: 5, max: 4000 }),
      question_en: questionEn,
      answer_en: answerEn,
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
      social: readSocial(body.social),
      icons: Object.fromEntries(Object.entries(CONTACT_ICON_SLOTS).map(([slot, fallback]) => {
        const chosen = body.icons?.[slot] ?? fallback;
        failIf(chosen !== 'none' && !Object.hasOwn(CONTACT_ICONS, chosen), 400, 'اختر أيقونة من القائمة.', 'invalid_contact');
        return [slot, chosen];
      })),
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
      && pathname !== '/api/admin/contact-info' && pathname !== '/api/admin/home-layout' && pathname !== '/api/admin/about-page'
      && pathname !== '/api/admin/suggested-content') return undefined;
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
      db.prepare('INSERT INTO help_articles(id,topic,question,answer,question_en,answer_en,audience,position,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, article.topic, article.question, article.answer, article.question_en, article.answer_en, JSON.stringify(article.audience), position, article.active ? 1 : 0, now(), now());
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
        db.prepare('UPDATE help_articles SET topic=?,question=?,answer=?,question_en=?,answer_en=?,audience=?,active=?,updated_at=? WHERE id=?')
          .run(article.topic, article.question, article.answer, article.question_en, article.answer_en, JSON.stringify(article.audience), article.active ? 1 : 0, now(), row.id);
        audit(db, user.id, `تعديل سؤال في مركز المساعدة: ${article.question}`);
        return { status: 200, body: { id: row.id } };
      }
      if (method === 'DELETE' && !match[2]) {
        db.prepare('DELETE FROM help_articles WHERE id=?').run(row.id);
        audit(db, user.id, `حذف سؤال من مركز المساعدة: ${row.question}`);
        return { status: 200, body: { ok: true } };
      }
    }

    // Fills a page with the suggested text in suggested-content.js. The admin confirms first; the legal
    // documents and the about page are replaced, and help questions are added only when not there yet.
    if (method === 'POST' && pathname === '/api/admin/suggested-content') {
      const { target } = await readBody();
      if (SUGGESTED_LEGAL[target]) {
        failIf(!db.prepare('SELECT 1 FROM legal_documents WHERE document_key=?').get(target), 404, 'المستند غير موجود.', 'not_found');
        db.prepare('UPDATE legal_documents SET sections=?,updated_at=?,updated_by=? WHERE document_key=?')
          .run(JSON.stringify(SUGGESTED_LEGAL[target]), now(), user.id, target);
        audit(db, user.id, `تعبئة المستند القانوني «${target}» بالنص المقترح`);
        return { status: 200, body: { sections: SUGGESTED_LEGAL[target].length } };
      }
      if (target === 'about') {
        db.prepare(`INSERT INTO site_info(key,value,updated_at) VALUES('about',?,?)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).run(JSON.stringify(SUGGESTED_ABOUT), now());
        audit(db, user.id, 'تعبئة صفحة «من نحن» بالنص المقترح');
        return { status: 200, body: { aboutPage: SUGGESTED_ABOUT } };
      }
      failIf(target !== 'help', 400, 'اختر صفحة صالحة.', 'invalid_target');
      const have = new Set(db.prepare('SELECT question FROM help_articles').all().map((row) => row.question.trim()));
      const insert = db.prepare('INSERT INTO help_articles(id,topic,question,answer,audience,position,active,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)');
      let position = Number(db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next FROM help_articles').get().next);
      let added = 0;
      transaction(db, () => {
        for (const [topic, audience, question, answer] of SUGGESTED_HELP) {
          if (have.has(question)) continue;
          insert.run(`HELP-${randomBytes(6).toString('hex')}`, topic, question, answer, JSON.stringify(audience), position++, now(), now());
          added += 1;
        }
      });
      audit(db, user.id, `إضافة ${added} من الأسئلة المقترحة إلى مركز المساعدة`);
      return { status: 200, body: { added } };
    }

    if (method === 'PUT' && pathname === '/api/admin/home-layout') {
      const layout = readHomeLayout(await readBody());
      db.prepare(`INSERT INTO site_info(key,value,updated_at) VALUES('home',?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).run(JSON.stringify(layout), now());
      audit(db, user.id, 'تحديث ترتيب أقسام الصفحة الرئيسية');
      return { status: 200, body: { homeLayout: loadHomeLayout(db) } };
    }
    if (method === 'PUT' && pathname === '/api/admin/about-page') {
      const about = readAbout(await readBody());
      db.prepare(`INSERT INTO site_info(key,value,updated_at) VALUES('about',?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).run(JSON.stringify(about), now());
      audit(db, user.id, about.active ? 'تحديث صفحة «من نحن»' : 'إخفاء صفحة «من نحن»');
      return { status: 200, body: { aboutPage: about } };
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
      const lines = (items, href) => items.map((item) => `<p>${item.label ? `<span class="contact-label">${escapeHtml(item.label)}</span>` : ''}<a href="${href(item.value)}" dir="ltr" title="${escapeHtml(item.value)}">${escapeHtml(item.value)}</a></p>`).join('');
      const digits = (value) => value.replace(/[^\d+]/g, '');
      const title = (slot, label) => `<h2>${contactIconSvg(contact.icons[slot])}<span>${label}</span></h2>`;
      const cards = [
        contact.emails.length ? `<div class="contact-card">${title('emails', 'البريد الإلكتروني')}${lines(contact.emails, (value) => `mailto:${escapeHtml(value)}`)}</div>` : '',
        contact.phones.length ? `<div class="contact-card">${title('phones', 'الهاتف')}${lines(contact.phones, (value) => `tel:${escapeHtml(digits(value))}`)}</div>` : '',
        contact.whatsapp ? `<div class="contact-card">${title('whatsapp', 'واتساب')}<p><a href="https://wa.me/${escapeHtml(digits(contact.whatsapp).replace('+', ''))}" dir="ltr" rel="noopener">${escapeHtml(contact.whatsapp)}</a></p></div>` : '',
        contact.address ? `<div class="contact-card">${title('address', 'العنوان')}<p>${escapeHtml(contact.address)}</p></div>` : '',
        contact.hours ? `<div class="contact-card">${title('hours', 'أوقات العمل')}<p>${escapeHtml(contact.hours)}</p></div>` : '',
      ].filter(Boolean);
      const social = shownSocialLinks(contact);
      if (social.length) {
        cards.push(`<div class="contact-card" style="grid-column:1/-1"><h2>تابعنا</h2><div class="social-row">${social.map((platform) => `<a href="${escapeHtml(platform.url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(platform.label)}">${socialBadge(platform)}<span>${escapeHtml(platform.label)}</span></a>`).join('')}</div></div>`);
      }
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
    if (pathname === '/about' || pathname === '/about/') {
      const about = loadAboutPage(db);
      if (!about.active) return null;
      const body = `<h1>${escapeHtml(about.title)}</h1>${about.intro ? `<p class="lead" style="white-space:pre-line">${escapeHtml(about.intro)}</p>` : ''}
${about.sections.map((section) => `<section class="about-section"><h2>${escapeHtml(section.title)}</h2><p>${escapeHtml(section.body)}</p></section>`).join('')}
<div class="cta-box"><span>لديك سؤال أو اقتراح؟</span><a class="cta" href="/contact">اتصل بنا</a></div>`;
      return {
        status: 200,
        html: publicPageShell({
          origin, platformName, footerLinks, title: about.title, url: `${origin}/about`, body, extraCss: PAGE_CSS,
          description: (about.intro || `تعرّف على ${platformName}.`).slice(0, 160),
          crumbs: [['الرئيسية', `${origin}/`], [about.title, `${origin}/about`]],
        }),
      };
    }
    return null;
  }

  const sitemapPaths = () => [...(loadAboutPage(db).active ? ['/about'] : []), '/contact', ...(helpArticles(null).some((row) => row.active && row.audience.includes('visitor')) ? ['/help'] : [])];

  return { handle, bootstrap, renderPage, sitemapPaths };
}
