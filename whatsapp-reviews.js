import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

import { HttpError, fail, failIf } from './http-error.js';

/**
 * WhatsApp messages through Meta's WhatsApp Cloud API. Only the administrator connects the number; the access token is
 * stored encrypted. The administrator edits a library of message templates here, sends each to Meta for approval and
 * chooses which run automatically: review requests, thanks for a booking, event reminders, package renewal reminders,
 * and offers sent by hand to the people who agreed to receive them. Review requests go by email when WhatsApp is off.
 */

const GRAPH = 'https://graph.facebook.com/v21.0';
const SEND_FROM_HOUR = '10:00';
const SEND_UNTIL_HOUR = '21:00';
const REVIEW_DAYS = 5;
const BATCH = 30;

/** Equal without leaking timing; compared as bytes, so text of the same length in other scripts cannot throw. */
function sameBytes(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** What each kind of message is for, and the values it is sent with, in order: {{1}}, {{2}}, ... */
export const TEMPLATE_PURPOSES = {
  otp: {
    label: 'رمز التحقق', category: 'AUTHENTICATION', automatic: true,
    when: 'عند التسجيل أو الدخول برقم الهاتف، وعند توثيق رقم الهاتف. يصل خلال ثوانٍ مع زر «نسخ الرمز».',
    variables: ['رمز التحقق'],
    sample: ['123456'],
    name: 'ons_verification_code',
    // Meta writes authentication messages itself; this text only shows the administrator what arrives.
    body: '{{1}} هو رمز التحقق الخاص بك. لأمانك، لا تشاركه مع أحد.\nينتهي هذا الرمز خلال 10 دقائق.',
  },
  review: {
    label: 'طلب تقييم', category: 'UTILITY', automatic: true,
    when: 'في اليوم التالي للمناسبة، من الساعة 10 صباحًا، مرة واحدة لكل حجز لم يُقيَّم.',
    variables: ['اسم العميل', 'القاعة أو الخدمة', 'رابط التقييم'],
    sample: ['سارة', 'قاعة اللؤلؤة', 'https://ons-booking.com/?review=B-1001'],
    name: 'ons_review_request',
    body: 'مرحبًا {{1}}، شكرًا لاختيارك {{2}} عبر أنس.\nيسعدنا تقييمك لتجربتك، ويستغرق دقيقة واحدة من هذا الرابط:\n{{3}}\nرأيك يساعد غيرك على الاختيار.',
  },
  thanks: {
    label: 'شكر بعد تأكيد الحجز', category: 'UTILITY', automatic: true,
    when: 'بعد تأكيد الحجز ودفعه مباشرة.',
    variables: ['اسم العميل', 'القاعة أو الخدمة', 'تاريخ المناسبة'],
    sample: ['سارة', 'قاعة اللؤلؤة', '2027-01-15'],
    name: 'ons_booking_thanks',
    body: 'مرحبًا {{1}}، شكرًا لحجزك {{2}} عبر أنس.\nتأكد حجزك ليوم {{3}}، وتجد تفاصيله كاملة في حسابك.\nنتمنى لك مناسبة سعيدة.',
  },
  booking_reminder: {
    label: 'تذكير بموعد المناسبة', category: 'UTILITY', automatic: true,
    when: 'قبل المناسبة بيوم، من الساعة 10 صباحًا.',
    variables: ['اسم العميل', 'القاعة أو الخدمة', 'تاريخ المناسبة', 'وقت البداية'],
    sample: ['سارة', 'قاعة اللؤلؤة', '2027-01-15', '18:00'],
    name: 'ons_booking_reminder',
    body: 'مرحبًا {{1}}، نذكّرك بموعد حجزك في {{2}} يوم {{3}} الساعة {{4}}.\nللاستفسار تواصل معنا من حسابك في أنس.',
  },
  partner_request: {
    label: 'طلب حجز جديد لصاحب القاعة أو مقدم الخدمة', category: 'UTILITY', automatic: true,
    when: 'عند وصول طلب حجز جديد على قاعة صاحب القاعة أو خدمة مقدم الخدمة. الطلب الذي يصل ليلًا يُرسل الساعة 10 صباحًا.',
    variables: ['اسم الشريك', 'القاعة أو الخدمة', 'تاريخ المناسبة'],
    sample: ['أحمد', 'قاعة اللؤلؤة', '2027-01-15'],
    name: 'ons_new_booking_request',
    body: 'مرحبًا {{1}}، وصلك طلب حجز جديد في أنس على {{2}} ليوم {{3}}.\nراجع الطلب ورد عليه من حسابك في موقع أنس أو تطبيقه قبل انتهاء المهلة.',
  },
  partner_confirmed: {
    label: 'تأكيد الحجز لصاحب القاعة أو مقدم الخدمة', category: 'UTILITY', automatic: true,
    when: 'بعد أن يدفع العميل ويتأكد الحجز.',
    variables: ['اسم الشريك', 'القاعة أو الخدمة', 'تاريخ المناسبة', 'اسم العميل'],
    sample: ['أحمد', 'قاعة اللؤلؤة', '2027-01-15', 'سارة'],
    name: 'ons_partner_booking_confirmed',
    body: 'مرحبًا {{1}}، تأكد حجز {{2}} ليوم {{3}} باسم العميل {{4}} بعد إتمام الدفع.\nتجد تفاصيل الحجز كاملة في حسابك في أنس.',
  },
  renewal_reminder: {
    label: 'تذكير الشريك بتجديد الباقة', category: 'UTILITY', automatic: true,
    when: 'قبل انتهاء الإعلان أو الاشتراك أو رسوم التسجيل بالمدة المحددة في «الباقات والاشتراكات».',
    variables: ['اسم الشريك', 'اسم الباقة', 'تاريخ الانتهاء', 'رابط التجديد'],
    sample: ['أحمد', 'اشتراك شهري', '2027-01-31', 'https://ons-booking.com/?renew=PO-1'],
    name: 'ons_renewal_reminder',
    body: 'مرحبًا {{1}}، تنتهي «{{2}}» في أنس يوم {{3}}.\nجدّدها من هذا الرابط حتى لا يتوقف ظهورك:\n{{4}}\nشكرًا لشراكتك معنا.',
  },
  important: {
    label: 'إشعار مهم يحتاج متابعة', category: 'UTILITY', automatic: true,
    when: 'مع الرسائل المهمة للعميل وصاحب القاعة ومقدم الخدمة: قبول الطلب أو رفضه، والإيصالات، والإلغاء والاسترداد، وتغيير الموعد، والاعتراضات، ورد الدعم، والمستحقات، وقرارات الإدارة. تصل بين 10 صباحًا و9 مساءً، ومعها بريد إلكتروني.',
    variables: ['اسم المستلم', 'عنوان الإشعار', 'التفاصيل'],
    sample: ['سارة', 'وافق صاحب القاعة على طلبك', 'قاعة اللؤلؤة · B-1001 · أتمم الدفع خلال 24 ساعة'],
    name: 'ons_important_update',
    body: 'مرحبًا {{1}}، لديك إشعار مهم في أنس: {{2}}\nالتفاصيل: {{3}}\nافتح حسابك في موقع أنس أو تطبيقه لمتابعته.',
  },
  promotion: {
    label: 'إعلان وعروض', category: 'MARKETING', automatic: false,
    when: 'يدويًا من هذه الصفحة، فقط لمن وافق على استلام العروض.',
    variables: ['اسم المستلم'],
    sample: ['سارة'],
    name: 'ons_offer',
    body: 'مرحبًا {{1}}، لدينا في أنس عروض جديدة على القاعات وخدمات المناسبات لهذا الموسم.\nتصفحها الآن من موقع أنس أو تطبيقه.\nلإيقاف هذه الرسائل عدّل إعدادات حسابك.',
  },
  notice: {
    label: 'إشعار خدمي', category: 'UTILITY', automatic: false,
    when: 'يدويًا من هذه الصفحة، لمجموعة أو حسابات تختارها، لأمور تخص حساباتهم وخدمتهم في أنس لا للتسويق.',
    variables: ['اسم المستلم'],
    sample: ['أحمد'],
    name: 'ons_account_notice',
    body: 'مرحبًا {{1}}، نود إعلامك بتحديث يخص حسابك في أنس: أُضيفت صفحة الباقات والتجديد إلى حسابك.\nللتفاصيل افتح حسابك في موقع أنس أو تطبيقه.',
  },
};
/** Templates the administrator sends by hand, to a group or to chosen accounts. */
export const MANUAL_PURPOSES = Object.keys(TEMPLATE_PURPOSES).filter((purpose) => !TEMPLATE_PURPOSES[purpose].automatic);
/** Who is in each group. Every account is also a customer; owners and providers count by any of their roles. */
export const AUDIENCES = {
  customers: "u.role='customer'",
  owners: "(u.role='owner' OR EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='owner'))",
  providers: "(u.role='provider' OR EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='provider'))",
  partners: "(u.role IN ('owner','provider') OR EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id=u.id))",
  all: '1=1',
};
const MAX_CHOSEN = 500;

/** How far a message has got, so a late "delivered" never overwrites "read". */
const STATUS_RANK = { accepted: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

/** Why Meta did not deliver a message, in words the administrator can act on. */
const FAILURE_REASONS = {
  131049: 'امتنعت Meta عن التسليم للحد من الرسائل التي يتلقاها هذا المستخدم من الشركات. يتكرر مع الأرقام الجديدة ومع من لم يراسل رقم المنصة من قبل، ويخف مع تفاعل الناس.',
  131026: 'الرقم لا يستقبل الرسالة: غير مسجل في واتساب، أو لم يوافق على شروط واتساب الحديثة، أو نسخة التطبيق قديمة.',
  131050: 'أوقف المستلم استلام الرسائل التسويقية من الشركات في واتساب.',
  131047: 'مرّت أكثر من 24 ساعة على آخر رسالة من المستلم، فلا تُرسل إلا القوالب المعتمدة.',
  131042: 'مشكلة في الدفع بحساب Meta: تحقق من وسيلة الدفع في إعدادات الفوترة.',
  131031: 'حساب واتساب للأعمال مقيّد أو موقوف. راجع Business Support Home.',
  131048: 'أوقفت Meta الإرسال مؤقتًا لأن رسائل كثيرة أُبلغ عنها أو حُظرت. خفّف الإرسال.',
  131056: 'أُرسلت رسائل كثيرة إلى الرقم نفسه في وقت قصير. حاول بعد قليل.',
  131021: 'لا يمكن الإرسال إلى رقم المنصة نفسه.',
  130472: 'الرقم ضمن تجربة من Meta تمنع بعض رسائل التسويق.',
  132015: 'القالب موقوف مؤقتًا من Meta بسبب جودته.',
  132016: 'القالب معطّل من Meta بسبب جودته.',
  131000: 'خطأ عام من Meta. حاول لاحقًا.',
};

export function ensureWhatsAppSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS whatsapp_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    iv TEXT NOT NULL,
    tag TEXT NOT NULL,
    ciphertext TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    display_phone TEXT NOT NULL DEFAULT '',
    verified_name TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS review_requests (
    booking_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('venue','service')),
    channel TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('sent','failed','skipped')),
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    PRIMARY KEY (booking_id, kind)
  );
  CREATE TABLE IF NOT EXISTS whatsapp_templates (
    id TEXT PRIMARY KEY,
    purpose TEXT NOT NULL,
    name TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'ar',
    body TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    enabled_at TEXT NOT NULL DEFAULT '',
    meta_id TEXT NOT NULL DEFAULT '',
    meta_status TEXT NOT NULL DEFAULT 'draft',
    meta_reason TEXT NOT NULL DEFAULT '',
    submitted_body TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (name, language)
  );
  CREATE TABLE IF NOT EXISTS whatsapp_sends (
    purpose TEXT NOT NULL,
    ref_id TEXT NOT NULL,
    user_id TEXT,
    template_id TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('queued','sent','failed','skipped')),
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (purpose, ref_id)
  );
  CREATE INDEX IF NOT EXISTS whatsapp_sends_queue ON whatsapp_sends(status, created_at) WHERE status='queued';
  CREATE TABLE IF NOT EXISTS whatsapp_broadcasts (
    id TEXT PRIMARY KEY,
    template_id TEXT NOT NULL,
    audience TEXT NOT NULL,
    recipients INTEGER NOT NULL DEFAULT 0,
    created_by TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id TEXT PRIMARY KEY,
    purpose TEXT NOT NULL DEFAULT '',
    ref_id TEXT NOT NULL DEFAULT '',
    template_name TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'accepted' CHECK (status IN ('accepted','sent','delivered','read','failed')),
    error_code TEXT NOT NULL DEFAULT '',
    error_detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS whatsapp_messages_recent ON whatsapp_messages(created_at);
  CREATE TABLE IF NOT EXISTS whatsapp_optins (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    opted_in INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );`);
  if (!db.prepare("SELECT 1 FROM pragma_table_info('whatsapp_settings') WHERE name='webhook_event_at'").get()) {
    db.exec("ALTER TABLE whatsapp_settings ADD COLUMN webhook_event_at TEXT NOT NULL DEFAULT ''");
  }
  // The title and details an important message is sent with.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('whatsapp_sends') WHERE name='payload'").get()) {
    db.exec("ALTER TABLE whatsapp_sends ADD COLUMN payload TEXT NOT NULL DEFAULT ''");
  }
  // Meta sends a business account's reports only to apps that account is subscribed to.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('whatsapp_settings') WHERE name='webhook_subscribed_at'").get()) {
    db.exec("ALTER TABLE whatsapp_settings ADD COLUMN webhook_subscribed_at TEXT NOT NULL DEFAULT ''");
    db.exec("ALTER TABLE whatsapp_settings ADD COLUMN webhook_subscribe_error TEXT NOT NULL DEFAULT ''");
  }
}


/** Meta wants the number in international form without "+". Omani numbers saved as 8 digits get 968. */
export function whatsappNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (/^[79]\d{7}$/.test(digits)) return `968${digits}`;
  if (/^00\d{10,15}$/.test(digits)) return digits.slice(2);
  return /^\d{10,15}$/.test(digits) ? digits : '';
}

/**
 * Checks a template body against Meta's rules for the values this purpose is sent with:
 * {{1}} to {{n}} each used, none missing or extra, no value at the very start or end, and no two values side by side.
 */
export function templateProblem(purpose, body) {
  const definition = TEMPLATE_PURPOSES[purpose];
  const text = String(body || '');
  // Meta fixes the wording of verification codes, so only the code itself is checked.
  if (definition.category === 'AUTHENTICATION') return text.includes('{{1}}') ? '' : 'أضف {{1}} (رمز التحقق) في النص.';
  if (text.trim().length < 10) return 'اكتب نص الرسالة.';
  if (text.length > 1024) return 'نص الرسالة أطول من 1024 حرفًا.';
  const used = [...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => Number(match[1]));
  const expected = definition.variables.length;
  for (let number = 1; number <= expected; number += 1) {
    if (!used.includes(number)) return `أضف {{${number}}} (${definition.variables[number - 1]}) في النص.`;
  }
  const extra = used.find((number) => number < 1 || number > expected);
  if (extra) return `هذا القالب يقبل من {{1}} إلى {{${expected}}} فقط.`;
  if (/^\s*\{\{/.test(text) || /\}\}\s*$/.test(text)) return 'لا تبدأ الرسالة أو تنتهي بمتغير؛ تشترط Meta وجود نص قبله وبعده.';
  if (/\}\}\s*\{\{/.test(text)) return 'افصل بين المتغيرات بكلمات؛ لا تضعها متجاورة.';
  if (/\n{3,}/.test(text)) return 'لا تترك أكثر من سطر فارغ متتالٍ.';
  return '';
}

export function createWhatsAppReviews({
  db, getNow, masterKey, fetchImpl = globalThis.fetch, sendEmail, publicUrl, localDateTime, audit, log,
}) {
  const newId = (prefix) => `${prefix}-${randomBytes(6).toString('hex').toUpperCase()}`;
  const stamp = () => getNow().toISOString();
  const muscat = (now = getNow()) => localDateTime('Asia/Muscat', now);
  const dayAfter = (isoDate, days) => new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

  // The ready-made templates, added once and then edited by the administrator.
  for (const [purpose, definition] of Object.entries(TEMPLATE_PURPOSES)) {
    const id = definition.automatic ? purpose : `${purpose}-default`;
    db.prepare(`INSERT OR IGNORE INTO whatsapp_templates(id,purpose,name,language,body,enabled,enabled_at,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(id, purpose, definition.name, 'ar', definition.body, purpose === 'review' ? 1 : 0,
      purpose === 'review' ? stamp() : '', stamp(), stamp());
  }

  function encryptionKey() {
    const key = typeof masterKey === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(masterKey) ? Buffer.from(masterKey, 'base64') : null;
    failIf(!key || key.length !== 32, 503, 'يجب إعداد مفتاح التشفير على الخادم أولًا (نفس مفتاح ثواني).', 'encryption_key_missing');
    // A separate key derived for WhatsApp, so the Thawani key is never used directly here.
    return Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), 'ons-whatsapp-credentials', 32));
  }

  function read() {
    const row = db.prepare('SELECT * FROM whatsapp_settings WHERE id=1').get();
    if (!row) return null;
    try {
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(row.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(row.tag, 'base64'));
      const plain = Buffer.concat([decipher.update(Buffer.from(row.ciphertext, 'base64')), decipher.final()]);
      return { ...JSON.parse(plain.toString('utf8')), enabled: Boolean(row.enabled), display_phone: row.display_phone,
        verified_name: row.verified_name, updated_at: row.updated_at };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      fail(503, 'تعذر فتح إعدادات واتساب؛ تحقق من مفتاح التشفير على الخادم.', 'whatsapp_credentials_unavailable');
    }
  }
  const readQuietly = () => { try { return read(); } catch { return null; } };

  const templateRow = (id) => db.prepare('SELECT * FROM whatsapp_templates WHERE id=?').get(id);
  const presentTemplate = (row) => ({
    ...row,
    enabled: Boolean(row.enabled),
    label: TEMPLATE_PURPOSES[row.purpose]?.label || row.purpose,
    category: TEMPLATE_PURPOSES[row.purpose]?.category || 'UTILITY',
    automatic: Boolean(TEMPLATE_PURPOSES[row.purpose]?.automatic),
    when: TEMPLATE_PURPOSES[row.purpose]?.when || '',
    variables: TEMPLATE_PURPOSES[row.purpose]?.variables || [],
    edited: row.meta_status !== 'draft' && row.submitted_body !== '' && row.submitted_body !== row.body,
  });

  function status() {
    const row = db.prepare('SELECT enabled,display_phone,verified_name,updated_at FROM whatsapp_settings WHERE id=1').get();
    const settings = row ? readQuietly() : null;
    const counts = db.prepare('SELECT channel,status,COUNT(*) AS count FROM review_requests GROUP BY channel,status').all();
    const sends = db.prepare('SELECT purpose,status,COUNT(*) AS count FROM whatsapp_sends GROUP BY purpose,status').all();
    const broadcasts = db.prepare(`SELECT b.*,t.name AS template_name,
        (SELECT COUNT(*) FROM whatsapp_sends s WHERE s.ref_id LIKE b.id || ':%' AND s.status='sent') AS sent,
        (SELECT COUNT(*) FROM whatsapp_sends s WHERE s.ref_id LIKE b.id || ':%' AND s.status='failed') AS failed,
        (SELECT COUNT(*) FROM whatsapp_sends s WHERE s.ref_id LIKE b.id || ':%' AND s.status='skipped') AS skipped,
        (SELECT COUNT(*) FROM whatsapp_sends s WHERE s.ref_id LIKE b.id || ':%' AND s.status='queued') AS queued
      FROM whatsapp_broadcasts b LEFT JOIN whatsapp_templates t ON t.id=b.template_id ORDER BY b.created_at DESC LIMIT 20`).all();
    // How many each group reaches: offers only those who agreed, notices everyone with a phone number.
    const audiences = Object.fromEntries(MANUAL_PURPOSES.map((purpose) => [purpose,
      Object.fromEntries(Object.keys(AUDIENCES).map((key) => [key, audience(key, purpose).length]))]));
    const optedIn = db.prepare('SELECT user_id FROM whatsapp_optins WHERE opted_in=1').all().map((item) => item.user_id);
    const since = new Date(getNow().getTime() - 30 * 86_400_000).toISOString();
    return {
      webhook: {
        url: webhookUrl(),
        verify_token: settings?.verify_token || '',
        configured: Boolean(settings?.app_secret),
        last_event_at: db.prepare('SELECT webhook_event_at FROM whatsapp_settings WHERE id=1').get()?.webhook_event_at || '',
        ...db.prepare('SELECT webhook_subscribed_at AS subscribed_at, webhook_subscribe_error AS subscribe_error FROM whatsapp_settings WHERE id=1').get(),
      },
      delivery: db.prepare('SELECT status,COUNT(*) AS count FROM whatsapp_messages WHERE created_at>=? GROUP BY status').all(since),
      messages: db.prepare(`SELECT id,purpose,template_name,phone,status,error_code,error_detail,created_at,updated_at
        FROM whatsapp_messages ORDER BY created_at DESC LIMIT 50`).all()
        .map((item) => ({ ...item, id: undefined, phone: item.phone ? `•••• ${item.phone.slice(-4)}` : '' })),
      connected: Boolean(settings),
      enabled: Boolean(row?.enabled),
      display_phone: row?.display_phone || '',
      verified_name: row?.verified_name || '',
      phone_number_id: settings?.phone_number_id || '',
      waba_id: settings?.waba_id || '',
      updated_at: row?.updated_at || null,
      email_fallback: Boolean(sendEmail),
      codes_ready: codesReady(),
      sent: counts,
      sends,
      broadcasts,
      audiences,
      opted_in: optedIn,
      templates: db.prepare('SELECT * FROM whatsapp_templates ORDER BY purpose IN (\'promotion\',\'notice\'), purpose, created_at, id').all().map(presentTemplate),
    };
  }

  async function graph(pathname, token, body, method = body ? 'POST' : 'GET') {
    let response;
    try {
      response = await fetchImpl(`${GRAPH}/${pathname}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      fail(502, 'تعذر الاتصال بخدمة واتساب من Meta.', 'whatsapp_unreachable');
    }
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const reason = String(result?.error?.error_user_msg || result?.error?.message || '').replace(/\s+/g, ' ').slice(0, 200);
      log(`WhatsApp refused ${method}: HTTP ${response.status}${reason ? `, ${reason}` : ''}`);
      fail(502, `رفضت Meta الطلب${reason ? `: ${reason}` : '.'}`, 'whatsapp_rejected');
    }
    return result;
  }

  function sealSecrets(secrets) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(secrets), 'utf8'), cipher.final()]);
    return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
  }

  // ---------- delivery reports (webhook) ----------

  const webhookUrl = () => `${publicUrl()}/api/whatsapp/webhook`;

  /**
   * Saves the app secret Meta signs delivery reports with, and makes the verify token Meta asks for once when the
   * webhook is set up. Both stay encrypted with the access token.
   */
  async function saveWebhook(body, actorId) {
    const current = read();
    failIf(!current, 409, 'اربط رقم واتساب أولًا.', 'whatsapp_not_connected');
    const appSecret = String(body.app_secret ?? '').trim() || current.app_secret || '';
    failIf(!/^[a-f0-9]{32}$/i.test(appSecret), 400, 'الرمز السري للتطبيق (App secret) 32 حرفًا من 0-9 وa-f. تجده في إعدادات التطبيق ← الإعدادات الأساسية.', 'invalid_app_secret');
    const verifyToken = current.verify_token || randomBytes(18).toString('base64url');
    const { iv, tag, ciphertext } = sealSecrets({ ...current, app_secret: appSecret.toLowerCase(), verify_token: verifyToken,
      enabled: undefined, display_phone: undefined, verified_name: undefined, updated_at: undefined });
    db.prepare('UPDATE whatsapp_settings SET iv=?,tag=?,ciphertext=?,updated_at=? WHERE id=1').run(iv, tag, ciphertext, stamp());
    audit(db, actorId, 'حفظ إعدادات تقارير تسليم رسائل واتساب');
    await subscribeApp();
    return status();
  }

  /**
   * Subscribes the business account to this app, without which Meta delivers the messages but never reports on
   * them. Remembers the outcome for the admin page instead of failing the save.
   */
  async function subscribeApp() {
    const settings = requireConnection();
    let error = '';
    if (!settings.waba_id) error = 'أضف معرّف حساب واتساب للأعمال (WABA ID) من «تعديل الربط»، ثم أعد المحاولة.';
    else {
      try { await graph(`${encodeURIComponent(settings.waba_id)}/subscribed_apps`, settings.access_token, {}); } catch (cause) { error = cause.message; }
    }
    db.prepare('UPDATE whatsapp_settings SET webhook_subscribed_at=?,webhook_subscribe_error=? WHERE id=1')
      .run(error ? '' : stamp(), error.slice(0, 300));
    return status();
  }

  /** Meta's one-time check when the webhook is saved there: echo the challenge only for our verify token. */
  function webhookChallenge(params) {
    const settings = readQuietly();
    const token = String(params.get('hub.verify_token') || '');
    if (params.get('hub.mode') !== 'subscribe' || !settings?.verify_token || !sameBytes(token, settings.verify_token)) return null;
    return String(params.get('hub.challenge') || '').slice(0, 200);
  }

  function failureReason(error) {
    const code = Number(error?.code);
    const known = FAILURE_REASONS[code];
    const detail = String(error?.error_data?.details || error?.message || error?.title || '').replace(/\s+/g, ' ').slice(0, 200);
    return known || detail || 'تعذر التسليم.';
  }

  /** A signed report from Meta: each message's progress, and why one failed. Returns false when the signature is wrong. */
  function webhook(raw, headers) {
    const settings = readQuietly();
    if (!settings?.app_secret) return false;
    const given = String(headers['x-hub-signature-256'] || '');
    const expected = `sha256=${createHmac('sha256', settings.app_secret).update(raw, 'utf8').digest('hex')}`;
    if (!sameBytes(given, expected)) return false;
    let payload;
    try { payload = JSON.parse(raw); } catch { return true; }
    const now = stamp();
    db.prepare('UPDATE whatsapp_settings SET webhook_event_at=? WHERE id=1').run(now);
    for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
      for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
        for (const report of Array.isArray(change?.value?.statuses) ? change.value.statuses : []) {
          const id = String(report?.id || '').slice(0, 200);
          const state = String(report?.status || '');
          if (!id || !(state in STATUS_RANK) || state === 'accepted') continue;
          const row = db.prepare('SELECT * FROM whatsapp_messages WHERE id=?').get(id);
          if (!row || STATUS_RANK[state] <= STATUS_RANK[row.status]) continue;
          const error = state === 'failed' ? (Array.isArray(report.errors) ? report.errors[0] : null) : null;
          const reason = error ? failureReason(error) : '';
          db.prepare('UPDATE whatsapp_messages SET status=?,error_code=?,error_detail=?,updated_at=? WHERE id=?')
            .run(state, error ? String(error.code || '').slice(0, 20) : '', reason, now, id);
          if (state !== 'failed' || !row.ref_id) continue;
          // What the platform thought was sent is now known to have failed.
          db.prepare("UPDATE whatsapp_sends SET status='failed',detail=?,updated_at=? WHERE purpose=? AND ref_id=?")
            .run(reason.slice(0, 200), now, row.purpose, row.ref_id);
          if (row.purpose === 'review') {
            const [kind, bookingId] = row.ref_id.split(':');
            db.prepare("UPDATE review_requests SET status='failed',detail=? WHERE booking_id=? AND kind=?").run(reason.slice(0, 200), bookingId || '', kind || '');
          }
        }
      }
    }
    return true;
  }

  /** Checks the number (and the business account, when given) with Meta before saving, so a wrong token or id is caught at once. */
  async function connect(body, actorId) {
    const current = readQuietly();
    const phoneNumberId = String(body.phone_number_id ?? '').trim();
    failIf(!/^\d{5,30}$/.test(phoneNumberId), 400, 'معرّف رقم الهاتف (Phone number ID) أرقام فقط.', 'invalid_phone_number_id');
    const wabaId = String(body.waba_id ?? current?.waba_id ?? '').trim();
    failIf(wabaId && !/^\d{5,30}$/.test(wabaId), 400, 'معرّف حساب واتساب للأعمال (WhatsApp Business Account ID) أرقام فقط.', 'invalid_waba_id');
    const token = String(body.access_token ?? '').trim() || current?.access_token || '';
    failIf(!/^[A-Za-z0-9_\-.|]{20,1000}$/.test(token), 400, 'أدخل رمز الوصول الدائم (Access token).', 'invalid_access_token');
    const info = await graph(`${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`, token);
    if (wabaId) await graph(`${encodeURIComponent(wabaId)}?fields=id,name`, token);
    const { iv, tag, ciphertext } = sealSecrets({ phone_number_id: phoneNumberId, waba_id: wabaId, access_token: token,
      app_secret: current?.app_secret || '', verify_token: current?.verify_token || '' });
    db.prepare(`INSERT INTO whatsapp_settings(id,iv,tag,ciphertext,enabled,display_phone,verified_name,updated_at)
      VALUES(1,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET iv=excluded.iv,tag=excluded.tag,ciphertext=excluded.ciphertext,
      enabled=excluded.enabled,display_phone=excluded.display_phone,verified_name=excluded.verified_name,updated_at=excluded.updated_at`)
      .run(iv, tag, ciphertext, body.enabled === false ? 0 : 1,
        String(info?.display_phone_number || '').slice(0, 40), String(info?.verified_name || '').slice(0, 120), stamp());
    audit(db, actorId, `ربط رقم واتساب ${info?.display_phone_number || phoneNumberId}`);
    // Templates the administrator already made in WhatsApp Manager with the same names are picked up at once.
    if (wabaId) await syncTemplates().catch((error) => log(`WhatsApp template sync failed: ${error.code || error.message}`));
    return status();
  }

  function setEnabled(enabled, actorId) {
    const changed = db.prepare('UPDATE whatsapp_settings SET enabled=?,updated_at=? WHERE id=1').run(enabled ? 1 : 0, stamp());
    failIf(!changed.changes, 409, 'اربط رقم واتساب أولًا.', 'whatsapp_not_connected');
    audit(db, actorId, `${enabled ? 'تشغيل' : 'إيقاف'} رسائل واتساب`);
    return status();
  }

  function disconnect(actorId) {
    db.prepare('DELETE FROM whatsapp_settings WHERE id=1').run();
    audit(db, actorId, 'إلغاء ربط رقم واتساب');
    return status();
  }

  // ---------- templates ----------

  function requireConnection({ business = false } = {}) {
    const settings = read();
    failIf(!settings, 409, 'اربط رقم واتساب أولًا.', 'whatsapp_not_connected');
    failIf(business && !settings.waba_id, 409, 'أضف معرّف حساب واتساب للأعمال (WABA ID) في «تعديل الربط» أولًا.', 'waba_id_missing');
    return settings;
  }

  function saveTemplate(id, body, actorId) {
    const existing = id ? templateRow(id) : null;
    failIf(id && !existing, 404, 'القالب غير موجود.', 'not_found');
    const purpose = existing?.purpose || (MANUAL_PURPOSES.includes(body.purpose) ? body.purpose : 'promotion');
    const name = String(body.name ?? existing?.name ?? '').trim();
    failIf(!/^[a-z][a-z0-9_]{0,511}$/.test(name), 400, 'اسم القالب بأحرف إنجليزية صغيرة وأرقام وشرطة سفلية فقط، ويبدأ بحرف.', 'invalid_template_name');
    const language = String(body.language ?? existing?.language ?? 'ar').trim();
    failIf(!/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language), 400, 'رمز لغة القالب غير صالح (مثل ar أو en_US).', 'invalid_template_language');
    const text = String(body.body ?? existing?.body ?? '').replace(/\r\n/g, '\n').trim();
    const problem = templateProblem(purpose, text);
    failIf(problem, 400, problem, 'invalid_template_body');
    const clash = db.prepare('SELECT id FROM whatsapp_templates WHERE name=? AND language=? AND id<>?').get(name, language, existing?.id || '');
    failIf(clash, 409, 'يوجد قالب آخر بالاسم واللغة نفسيهما.', 'template_name_taken');
    const enabled = TEMPLATE_PURPOSES[purpose].automatic && typeof body.enabled === 'boolean' ? body.enabled : Boolean(existing?.enabled);
    const now = stamp();
    if (!existing) {
      const newTemplateId = newId('TPL');
      db.prepare(`INSERT INTO whatsapp_templates(id,purpose,name,language,body,enabled,created_at,updated_at) VALUES(?,?,?,?,?,0,?,?)`)
        .run(newTemplateId, purpose, name, language, text, now, now);
      audit(db, actorId, `إنشاء قالب واتساب ${name}`);
      return presentTemplate(templateRow(newTemplateId));
    }
    // Meta never renames a template: a new name or language is a new template there.
    const renamed = name !== existing.name || language !== existing.language;
    db.prepare(`UPDATE whatsapp_templates SET name=?,language=?,body=?,enabled=?,enabled_at=?,
      meta_id=?,meta_status=?,meta_reason=?,submitted_body=?,updated_at=? WHERE id=?`)
      .run(name, language, text, enabled ? 1 : 0, enabled && !existing.enabled ? now : existing.enabled_at,
        renamed ? '' : existing.meta_id, renamed ? 'draft' : existing.meta_status, renamed ? '' : existing.meta_reason,
        renamed ? '' : existing.submitted_body, now, existing.id);
    audit(db, actorId, `تعديل قالب واتساب ${name}`);
    return presentTemplate(templateRow(existing.id));
  }

  function setTemplateEnabled(id, enabled, actorId) {
    const existing = templateRow(id);
    failIf(!existing, 404, 'القالب غير موجود.', 'not_found');
    failIf(!TEMPLATE_PURPOSES[existing.purpose].automatic, 400, 'قوالب الإعلانات تُرسل يدويًا فقط.', 'manual_template');
    db.prepare('UPDATE whatsapp_templates SET enabled=?,enabled_at=?,updated_at=? WHERE id=?')
      .run(enabled ? 1 : 0, enabled && !existing.enabled ? stamp() : existing.enabled_at, stamp(), id);
    audit(db, actorId, `${enabled ? 'تشغيل' : 'إيقاف'} الإرسال التلقائي لقالب ${existing.name}`);
    return presentTemplate(templateRow(id));
  }

  function deleteTemplate(id, actorId) {
    const existing = templateRow(id);
    failIf(!existing, 404, 'القالب غير موجود.', 'not_found');
    failIf(!MANUAL_PURPOSES.includes(existing.purpose), 400, 'القوالب الأساسية تُعدَّل أو تُوقف ولا تُحذف.', 'template_required');
    failIf(db.prepare('SELECT COUNT(*) AS count FROM whatsapp_templates WHERE purpose=?').get(existing.purpose).count <= 1, 409,
      'أبقِ قالبًا واحدًا على الأقل من هذا النوع.', 'template_required');
    db.prepare('DELETE FROM whatsapp_templates WHERE id=?').run(id);
    audit(db, actorId, `حذف قالب واتساب ${existing.name}`);
    return { deleted: true };
  }

  /** Sends the template to Meta for approval, or its new text when Meta already has it. */
  async function submitTemplate(id, actorId) {
    const settings = requireConnection({ business: true });
    const existing = templateRow(id);
    failIf(!existing, 404, 'القالب غير موجود.', 'not_found');
    const definition = TEMPLATE_PURPOSES[existing.purpose];
    // Authentication templates have no text of their own: Meta adds the security note, the expiry and a copy button.
    const components = definition.category === 'AUTHENTICATION'
      ? [{ type: 'BODY', add_security_recommendation: true }, { type: 'FOOTER', code_expiration_minutes: 10 },
        { type: 'BUTTONS', buttons: [{ type: 'OTP', otp_type: 'COPY_CODE' }] }]
      : [{ type: 'BODY', text: existing.body, example: { body_text: [definition.sample] } }];
    let metaId = existing.meta_id;
    let metaStatus = 'PENDING';
    if (metaId) {
      await graph(encodeURIComponent(metaId), settings.access_token, { components });
    } else {
      const created = await graph(`${encodeURIComponent(settings.waba_id)}/message_templates`, settings.access_token, {
        name: existing.name, language: existing.language, category: definition.category, components,
      });
      metaId = String(created?.id || '');
      metaStatus = String(created?.status || 'PENDING').toUpperCase();
    }
    db.prepare(`UPDATE whatsapp_templates SET meta_id=?,meta_status=?,meta_reason='',submitted_body=body,updated_at=? WHERE id=?`)
      .run(metaId, metaStatus, stamp(), id);
    audit(db, actorId, `إرسال قالب واتساب ${existing.name} لاعتماد Meta`);
    return presentTemplate(templateRow(id));
  }

  /** Reads every template's approval state from Meta. */
  async function syncTemplates() {
    const settings = requireConnection({ business: true });
    const found = [];
    let next = `${encodeURIComponent(settings.waba_id)}/message_templates?fields=id,name,status,language,rejected_reason&limit=200`;
    for (let page = 0; next && page < 5; page += 1) {
      const result = await graph(next, settings.access_token);
      found.push(...(Array.isArray(result?.data) ? result.data : []));
      const after = result?.paging?.cursors?.after;
      next = result?.paging?.next && after
        ? `${encodeURIComponent(settings.waba_id)}/message_templates?fields=id,name,status,language,rejected_reason&limit=200&after=${encodeURIComponent(after)}` : '';
    }
    for (const row of db.prepare('SELECT * FROM whatsapp_templates').all()) {
      const match = found.find((item) => item.name === row.name && item.language === row.language);
      if (!match) {
        if (row.meta_status !== 'draft') db.prepare("UPDATE whatsapp_templates SET meta_status='missing',meta_id='',updated_at=? WHERE id=?").run(stamp(), row.id);
        continue;
      }
      const reason = match.rejected_reason && match.rejected_reason !== 'NONE' ? String(match.rejected_reason).slice(0, 200) : '';
      db.prepare(`UPDATE whatsapp_templates SET meta_id=?,meta_status=?,meta_reason=?,
        submitted_body=CASE WHEN submitted_body='' THEN body ELSE submitted_body END,updated_at=? WHERE id=?`)
        .run(String(match.id || ''), String(match.status || '').toUpperCase().slice(0, 30), reason, stamp(), row.id);
    }
    return status();
  }

  /** Sends one template and keeps Meta's message id, so delivery reports can say what became of it. */
  async function sendTemplate(settings, template, to, values, track = {}) {
    const result = await graph(`${encodeURIComponent(settings.phone_number_id)}/messages`, settings.access_token, {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: template.name,
        language: { code: template.language },
        components: TEMPLATE_PURPOSES[template.purpose]?.category === 'AUTHENTICATION'
          // The code goes in the text and again behind the copy button.
          ? [{ type: 'body', parameters: [{ type: 'text', text: String(values[0]) }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(values[0]) }] }]
          : [{ type: 'body', parameters: values.map((value) => ({ type: 'text', text: String(value ?? '').slice(0, 300) || '-' })) }],
      },
    });
    const id = String(result?.messages?.[0]?.id || '').slice(0, 200);
    if (id) {
      const now = stamp();
      db.prepare(`INSERT OR IGNORE INTO whatsapp_messages(id,purpose,ref_id,template_name,phone,status,created_at,updated_at)
        VALUES(?,?,?,?,?,'accepted',?,?)`).run(id, track.purpose || template.purpose || '', track.refId || '', template.name || '', to, now, now);
    }
    return result;
  }

  /** True when verification codes can go out on WhatsApp: the number is on and Meta approved the code template. */
  function codesReady() {
    const row = db.prepare('SELECT enabled FROM whatsapp_settings WHERE id=1').get();
    return Boolean(row?.enabled) && Boolean(automaticTemplate('otp')) && Boolean(readQuietly());
  }

  /** Sends a verification code. The caller has already limited how often a number and an address may ask. */
  async function sendCode(phone, code) {
    const settings = readQuietly();
    const template = automaticTemplate('otp');
    failIf(!settings?.enabled || !template, 409, 'إرسال رموز التحقق عبر واتساب غير متاح حاليًا. استخدم البريد الإلكتروني.', 'whatsapp_codes_unavailable');
    const to = whatsappNumber(phone);
    failIf(!to, 400, 'أدخل رقم هاتف صحيحًا.', 'invalid_phone');
    await sendTemplate(settings, template, to, [code], { purpose: 'otp' });
    return { sent: true };
  }

  async function sendTest(phone, templateId, actorId) {
    const settings = requireConnection();
    const template = templateRow(templateId || 'review');
    failIf(!template, 404, 'القالب غير موجود.', 'not_found');
    const to = whatsappNumber(phone);
    failIf(!to, 400, 'أدخل رقم هاتف صحيحًا للتجربة.', 'invalid_phone');
    await sendTemplate(settings, template, to, TEMPLATE_PURPOSES[template.purpose].sample, { purpose: 'test' });
    audit(db, actorId, `إرسال رسالة واتساب تجريبية (${template.name})`);
    return { ok: true };
  }

  // ---------- offers ----------

  /** Active accounts with a WhatsApp number in a group; offers reach only those who agreed to receive them. */
  function audience(key, purpose, chosenIds = null) {
    const where = chosenIds ? `u.id IN (SELECT value FROM json_each(?))` : AUDIENCES[key];
    const consent = purpose === 'promotion' ? 'JOIN whatsapp_optins o ON o.user_id=u.id AND o.opted_in=1' : '';
    return db.prepare(`SELECT u.id,u.name,u.phone FROM users u ${consent}
      WHERE u.active=1 AND u.role<>'admin' AND u.phone<>'' AND ${where}`).all(...(chosenIds ? [JSON.stringify(chosenIds)] : []))
      .filter((user) => whatsappNumber(user.phone));
  }

  /** Queues a hand-sent template for a group, or for accounts the administrator picked one by one. */
  function broadcast(id, body, actorId) {
    requireConnection();
    const template = templateRow(id);
    failIf(!template || !MANUAL_PURPOSES.includes(template.purpose), 404, 'اختر قالب إعلان أو إشعار.', 'not_found');
    failIf(template.meta_status !== 'APPROVED', 409, 'لم تعتمد Meta هذا القالب بعد. أرسله للاعتماد ثم حدّث الحالة.', 'template_not_approved');
    const chosen = Array.isArray(body.user_ids) ? [...new Set(body.user_ids.map(String))] : null;
    failIf(chosen && (!chosen.length || chosen.length > MAX_CHOSEN), 400, `اختر من حساب واحد إلى ${MAX_CHOSEN} حساب.`, 'invalid_recipients');
    failIf(!chosen && !AUDIENCES[body.audience], 400, 'اختر من تصلهم الرسالة.', 'invalid_audience');
    const recipients = audience(body.audience, template.purpose, chosen);
    failIf(!recipients.length, 409, template.purpose === 'promotion'
      ? 'لا يوجد بين المختارين من وافق على استلام العروض ولديه رقم هاتف.'
      : 'لا يوجد بين المختارين حساب نشط لديه رقم هاتف.', 'empty_audience');
    const broadcastId = newId('WB');
    const now = stamp();
    const label = chosen ? 'chosen' : body.audience;
    const queue = db.prepare(`INSERT INTO whatsapp_sends(purpose,ref_id,user_id,template_id,phone,status,created_at,updated_at)
      VALUES(?,?,?,?,?,'queued',?,?)`);
    db.exec('BEGIN');
    try {
      db.prepare('INSERT INTO whatsapp_broadcasts(id,template_id,audience,recipients,created_by,created_at) VALUES(?,?,?,?,?,?)')
        .run(broadcastId, template.id, label, recipients.length, actorId, now);
      for (const user of recipients) queue.run(template.purpose, `${broadcastId}:${user.id}`, user.id, template.id, whatsappNumber(user.phone), now, now);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    audit(db, actorId, `رسالة واتساب ${template.name} إلى ${recipients.length} مستلم`);
    return { id: broadcastId, recipients: recipients.length, left_out: chosen ? chosen.length - recipients.length : 0 };
  }

  function setOptIn(user, enabled) {
    failIf(!user || user.is_guest, 401, 'سجّل الدخول أولًا.', 'registration_required');
    db.prepare(`INSERT INTO whatsapp_optins(user_id,opted_in,updated_at) VALUES(?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET opted_in=excluded.opted_in,updated_at=excluded.updated_at`).run(user.id, enabled ? 1 : 0, stamp());
    if (!enabled) {
      db.prepare("UPDATE whatsapp_sends SET status='skipped',detail='opted out',updated_at=? WHERE user_id=? AND purpose='promotion' AND status='queued'").run(stamp(), user.id);
    }
    audit(db, user.id, `${enabled ? 'الموافقة على' : 'إيقاف'} عروض واتساب`);
    return { whatsapp_offers: Boolean(enabled) };
  }

  const optedIn = (userId) => Boolean(db.prepare('SELECT opted_in FROM whatsapp_optins WHERE user_id=?').get(userId)?.opted_in);

  // ---------- automatic messages ----------

  const reviewLink = (kind, id) => `${publicUrl()}/?review=${kind === 'service' ? 'service:' : ''}${encodeURIComponent(id)}`;

  /** A template that may go out by itself: switched on and approved by Meta. */
  const automaticTemplate = (purpose) => {
    const row = templateRow(purpose);
    return row?.enabled && row.meta_status === 'APPROVED' ? row : null;
  };

  const bookingQuery = (where) => `SELECT b.id,b.date,b.start,b.updated_at,'venue' AS kind,u.id AS user_id,u.name AS customer_name,u.email,u.phone,
      v.name AS item_name FROM bookings b JOIN users u ON u.id=b.customer_id JOIN venues v ON v.id=b.venue_id
      WHERE b.status='confirmed' AND b.payment_status='paid' AND u.active=1 AND ${where}
    UNION ALL SELECT b.id,b.date,b.start,b.updated_at,'service' AS kind,u.id AS user_id,u.name AS customer_name,u.email,u.phone,
      s.name AS item_name FROM service_bookings b JOIN users u ON u.id=b.customer_id JOIN provider_services s ON s.id=b.service_id
      WHERE b.status='confirmed' AND b.payment_status='paid' AND u.active=1 AND ${where}`;

  /** Bookings that ended yesterday or earlier, still inside the review window, with no review and no request yet. */
  function dueReviews(today) {
    const earliest = dayAfter(today, -(REVIEW_DAYS - 1));
    const venues = db.prepare(`SELECT b.id,b.date,'venue' AS kind,u.name AS customer_name,u.email,u.phone,v.name AS item_name
      FROM bookings b JOIN users u ON u.id=b.customer_id JOIN venues v ON v.id=b.venue_id
      LEFT JOIN reviews r ON r.booking_id=b.id
      LEFT JOIN review_requests q ON q.booking_id=b.id AND q.kind='venue'
      WHERE b.status='confirmed' AND b.payment_status='paid' AND b.date<? AND b.date>=? AND r.booking_id IS NULL AND q.booking_id IS NULL
        AND u.active=1 ORDER BY b.date LIMIT 20`).all(today, earliest);
    const services = db.prepare(`SELECT b.id,b.date,'service' AS kind,u.name AS customer_name,u.email,u.phone,s.name AS item_name
      FROM service_bookings b JOIN users u ON u.id=b.customer_id JOIN provider_services s ON s.id=b.service_id
      LEFT JOIN service_reviews r ON r.booking_id=b.id
      LEFT JOIN review_requests q ON q.booking_id=b.id AND q.kind='service'
      WHERE b.status='confirmed' AND b.payment_status='paid' AND b.date<? AND b.date>=? AND r.booking_id IS NULL AND q.booking_id IS NULL
        AND u.active=1 ORDER BY b.date LIMIT 20`).all(today, earliest);
    return [...venues, ...services];
  }

  async function sendReviews(whatsapp, today) {
    const template = templateRow('review');
    if (!template?.enabled) return;
    const usable = whatsapp && template.meta_status === 'APPROVED' ? template : null;
    const record = db.prepare('INSERT OR IGNORE INTO review_requests(booking_id,kind,channel,status,detail,created_at) VALUES(?,?,?,?,?,?)');
    for (const item of dueReviews(today)) {
      const link = reviewLink(item.kind, item.id);
      const to = whatsappNumber(item.phone);
      // Claimed first, so a restart or a parallel run never sends twice.
      if (!record.run(item.id, item.kind, usable && to ? 'whatsapp' : 'email', 'sent', '', stamp()).changes) continue;
      try {
        if (usable && to) {
          await sendTemplate(whatsapp, usable, to, [item.customer_name || 'عميلنا', item.item_name, link], { purpose: 'review', refId: `${item.kind}:${item.id}` });
        } else if (sendEmail && item.email && !/\.(local|invalid)$/.test(item.email)) {
          await sendEmail({
            to: item.email,
            subject: `كيف كانت تجربتك مع ${item.item_name}؟`,
            text: `مرحبًا ${item.customer_name || ''}،\n\nشكرًا لحجزك ${item.item_name} عبر أنس. رأيك يساعد غيرك على الاختيار، ويستغرق دقيقة واحدة:\n${link}\n\nيمكنك التقييم خلال خمسة أيام من موعد المناسبة.\n\nفريق أنس`,
          });
        } else {
          db.prepare("UPDATE review_requests SET status='skipped',channel='',detail='no channel' WHERE booking_id=? AND kind=?").run(item.id, item.kind);
        }
      } catch (error) {
        db.prepare("UPDATE review_requests SET status='failed',detail=? WHERE booking_id=? AND kind=?")
          .run(String(error.code || error.message).slice(0, 200), item.id, item.kind);
        log(`Review request for ${item.kind} ${item.id} failed: ${error.code || error.message}`);
      }
    }
  }

  /** Claims one message, sends it and records the outcome. A message already claimed is never sent again. */
  async function deliver(settings, template, purpose, refId, userId, phone, values) {
    const to = whatsappNumber(phone);
    const now = stamp();
    const claimed = db.prepare(`INSERT OR IGNORE INTO whatsapp_sends(purpose,ref_id,user_id,template_id,phone,status,detail,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(purpose, refId, userId, template.id, to, to ? 'sent' : 'skipped', to ? '' : 'no phone', now, now);
    if (!claimed.changes || !to) return;
    try {
      await sendTemplate(settings, template, to, values, { purpose, refId });
    } catch (error) {
      db.prepare("UPDATE whatsapp_sends SET status='failed',detail=?,updated_at=? WHERE purpose=? AND ref_id=?")
        .run(String(error.code || error.message).slice(0, 200), stamp(), purpose, refId);
      log(`WhatsApp ${purpose} for ${refId} failed: ${error.code || error.message}`);
    }
  }

  const unsent = (purpose, refId) => !db.prepare('SELECT 1 FROM whatsapp_sends WHERE purpose=? AND ref_id=?').get(purpose, refId);

  async function sendThanks(settings) {
    const template = automaticTemplate('thanks');
    if (!template) return;
    const today = muscat().slice(0, 10);
    // Only bookings confirmed after the template was switched on, so turning it on never thanks old bookings.
    const rows = db.prepare(`${bookingQuery('b.date>=? AND b.updated_at>=?')} LIMIT 60`).all(today, template.enabled_at, today, template.enabled_at);
    for (const item of rows.filter((row) => unsent('thanks', `${row.kind}:${row.id}`)).slice(0, BATCH)) {
      await deliver(settings, template, 'thanks', `${item.kind}:${item.id}`, item.user_id, item.phone, [item.customer_name || 'عميلنا', item.item_name, item.date]);
    }
  }

  async function sendBookingReminders(settings, today) {
    const template = automaticTemplate('booking_reminder');
    if (!template) return;
    const tomorrow = dayAfter(today, 1);
    const rows = db.prepare(`${bookingQuery('b.date=?')} LIMIT 200`).all(tomorrow, tomorrow);
    for (const item of rows.filter((row) => unsent('booking_reminder', `${row.kind}:${row.id}`)).slice(0, BATCH)) {
      await deliver(settings, template, 'booking_reminder', `${item.kind}:${item.id}`, item.user_id, item.phone,
        [item.customer_name || 'عميلنا', item.item_name, item.date, item.start || '-']);
    }
  }

  /** Venue and service bookings with the partner who receives them: the venue owner or the service provider. */
  const partnerQuery = (where) => `SELECT b.id,b.date,'venue' AS kind,p.id AS user_id,p.name AS partner_name,p.phone,c.name AS customer_name,
      v.name AS item_name FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN users p ON p.id=v.owner_id JOIN users c ON c.id=b.customer_id
      WHERE p.active=1 AND b.id NOT LIKE 'pending-%' AND ${where}
    UNION ALL SELECT b.id,b.date,'service' AS kind,p.id AS user_id,p.name AS partner_name,p.phone,c.name AS customer_name,
      b.service_name AS item_name FROM service_bookings b JOIN users p ON p.id=b.provider_id JOIN users c ON c.id=b.customer_id
      WHERE p.active=1 AND ${where}`;

  async function sendPartnerRequests(settings) {
    const template = automaticTemplate('partner_request');
    if (!template) return;
    // New requests from the last two days, made after the template was switched on, so turning it on never sends old ones.
    const twoDaysAgo = new Date(getNow().getTime() - 2 * 86_400_000).toISOString();
    const since = template.enabled_at > twoDaysAgo ? template.enabled_at : twoDaysAgo;
    const where = "b.status IN ('pending','awaiting_payment','confirmed') AND b.created_at>=?";
    const rows = db.prepare(`${partnerQuery(where)} LIMIT 200`).all(since, since);
    for (const item of rows.filter((row) => unsent('partner_request', `${row.kind}:${row.id}`)).slice(0, BATCH)) {
      await deliver(settings, template, 'partner_request', `${item.kind}:${item.id}`, item.user_id, item.phone,
        [item.partner_name || 'شريكنا', item.item_name, item.date]);
    }
  }

  async function sendPartnerConfirmations(settings) {
    const template = automaticTemplate('partner_confirmed');
    if (!template) return;
    const today = muscat().slice(0, 10);
    const where = "b.status='confirmed' AND b.payment_status='paid' AND b.date>=? AND b.updated_at>=?";
    const rows = db.prepare(`${partnerQuery(where)} LIMIT 200`).all(today, template.enabled_at, today, template.enabled_at);
    for (const item of rows.filter((row) => unsent('partner_confirmed', `${row.kind}:${row.id}`)).slice(0, BATCH)) {
      await deliver(settings, template, 'partner_confirmed', `${item.kind}:${item.id}`, item.user_id, item.phone,
        [item.partner_name || 'شريكنا', item.item_name, item.date, item.customer_name || 'العميل']);
    }
  }

  async function sendRenewalReminders(settings, today) {
    const template = automaticTemplate('renewal_reminder');
    if (!template) return;
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='package_orders'").get();
    if (!exists) return;
    const reminderDays = Number(JSON.parse(db.prepare("SELECT value FROM platform_settings WHERE key='owner_packages'").get()?.value || '{}')
      .renewal_reminder_days) || 7;
    const rows = db.prepare(`SELECT o.id,o.kind,o.package_name,o.ends_on,u.id AS user_id,u.name,u.phone FROM package_orders o
      JOIN users u ON u.id=o.owner_id WHERE o.status='active' AND o.ends_on<>'' AND o.ends_on>=? AND o.ends_on<=? AND u.active=1
      AND NOT EXISTS (SELECT 1 FROM package_orders r WHERE r.renews_order_id=o.id AND r.status='active') LIMIT 100`)
      .all(today, dayAfter(today, reminderDays));
    for (const item of rows.filter((row) => unsent('renewal_reminder', row.id)).slice(0, BATCH)) {
      await deliver(settings, template, 'renewal_reminder', item.id, item.user_id, item.phone,
        [item.name || 'شريكنا', item.kind === 'registration' ? 'رسوم التسجيل' : item.package_name, item.ends_on, `${publicUrl()}/?renew=${encodeURIComponent(item.id)}`]);
    }
  }

  async function sendQueuedOffers(settings) {
    const rows = db.prepare(`SELECT s.*,u.name,u.active,o.opted_in,t.name AS template_name,t.language,t.meta_status FROM whatsapp_sends s
      JOIN users u ON u.id=s.user_id LEFT JOIN whatsapp_optins o ON o.user_id=s.user_id LEFT JOIN whatsapp_templates t ON t.id=s.template_id
      WHERE s.purpose IN (${MANUAL_PURPOSES.map(() => '?').join(',')}) AND s.status='queued' ORDER BY s.created_at LIMIT ?`).all(...MANUAL_PURPOSES, BATCH);
    for (const item of rows) {
      const mark = (state, detail = '') => db.prepare('UPDATE whatsapp_sends SET status=?,detail=?,updated_at=? WHERE purpose=? AND ref_id=? AND status=\'queued\'')
        .run(state, detail, stamp(), item.purpose, item.ref_id);
      if (!item.active) { mark('skipped', 'inactive'); continue; }
      if (item.purpose === 'promotion' && !item.opted_in) { mark('skipped', 'opted out'); continue; }
      if (item.meta_status !== 'APPROVED') { mark('skipped', 'template not approved'); continue; }
      // Claimed before sending, so a restart never sends the same offer twice.
      if (!mark('sent').changes) continue;
      try {
        await sendTemplate(settings, { name: item.template_name, language: item.language }, item.phone, [item.name || 'عميلنا'], { purpose: item.purpose, refId: item.ref_id });
      } catch (error) {
        db.prepare("UPDATE whatsapp_sends SET status='failed',detail=?,updated_at=? WHERE purpose=? AND ref_id=?")
          .run(String(error.code || error.message).slice(0, 200), stamp(), item.purpose, item.ref_id);
      }
    }
  }

  /** Puts an important message in line for the person's WhatsApp, when its template is switched on and they have a number. */
  function queueImportant(userId, title, detail) {
    const template = templateRow('important');
    if (!template?.enabled) return false;
    const user = db.prepare('SELECT phone FROM users WHERE id=? AND active=1').get(userId);
    const to = whatsappNumber(user?.phone);
    if (!to) return false;
    // Meta refuses line breaks and long runs of spaces inside a value.
    const clean = (text, max) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, max) || '-';
    const now = stamp();
    db.prepare(`INSERT INTO whatsapp_sends(purpose,ref_id,user_id,template_id,phone,status,detail,payload,created_at,updated_at)
      VALUES('important',?,?,?,?,'queued','',?,?,?)`).run(`N-${randomBytes(9).toString('hex')}`, userId, template.id, to,
      JSON.stringify([clean(title, 120), clean(detail, 400)]), now, now);
    return true;
  }

  async function sendImportant(settings) {
    const template = automaticTemplate('important');
    if (!template) return;
    const rows = db.prepare(`SELECT s.*,u.name,u.active FROM whatsapp_sends s JOIN users u ON u.id=s.user_id
      WHERE s.purpose='important' AND s.status='queued' ORDER BY s.created_at LIMIT ?`).all(BATCH);
    const oldest = new Date(getNow().getTime() - 2 * 86_400_000).toISOString();
    for (const item of rows) {
      const mark = (state, detail = '') => db.prepare("UPDATE whatsapp_sends SET status=?,detail=?,updated_at=? WHERE purpose='important' AND ref_id=? AND status='queued'")
        .run(state, detail, stamp(), item.ref_id);
      if (!item.active) { mark('skipped', 'inactive'); continue; }
      // News older than two days has been read in the account or by email already.
      if (item.created_at < oldest) { mark('skipped', 'expired'); continue; }
      // Claimed before sending, so a restart never sends the same message twice.
      if (!mark('sent').changes) continue;
      let values = [];
      try { values = JSON.parse(item.payload || '[]'); } catch { values = []; }
      try {
        await sendTemplate(settings, template, item.phone, [item.name || 'عميلنا', values[0] || '-', values[1] || '-'], { purpose: 'important', refId: item.ref_id });
      } catch (error) {
        db.prepare("UPDATE whatsapp_sends SET status='failed',detail=?,updated_at=? WHERE purpose='important' AND ref_id=?")
          .run(String(error.code || error.message).slice(0, 200), stamp(), item.ref_id);
        log(`WhatsApp important message ${item.ref_id} failed: ${error.code || error.message}`);
      }
    }
  }

  let running = false;
  async function run() {
    if (running) return;
    const local = muscat();
    // Never at night: messages go out between ten in the morning and nine in the evening, Oman time.
    const clock = local.slice(11, 16);
    if (clock < SEND_FROM_HOUR || clock >= SEND_UNTIL_HOUR) return;
    const today = local.slice(0, 10);
    running = true;
    try {
      let settings = null;
      try { settings = read(); } catch (error) { log(`WhatsApp settings unavailable: ${error.code || error.message}`); }
      const whatsapp = settings?.enabled ? settings : null;
      await sendReviews(whatsapp, today);
      if (!whatsapp) return;
      await sendThanks(whatsapp);
      await sendPartnerRequests(whatsapp);
      await sendPartnerConfirmations(whatsapp);
      await sendBookingReminders(whatsapp, today);
      await sendRenewalReminders(whatsapp, today);
      await sendImportant(whatsapp);
      await sendQueuedOffers(whatsapp);
    } finally {
      running = false;
    }
  }

  async function handle({ method, pathname, user, readBody }) {
    if (pathname === '/api/account/whatsapp-offers' && method === 'PUT') {
      const body = await readBody();
      return { status: 200, body: setOptIn(user, body.enabled === true) };
    }
    if (!pathname.startsWith('/api/admin/whatsapp')) return null;
    failIf(!user || user.role !== 'admin', 403, 'لا تملك صلاحية تنفيذ هذا الإجراء.', 'forbidden');
    if (pathname === '/api/admin/whatsapp' && method === 'GET') return { status: 200, body: status() };
    if (pathname === '/api/admin/whatsapp' && method === 'PUT') return { status: 200, body: await connect(await readBody(), user.id) };
    if (pathname === '/api/admin/whatsapp' && method === 'DELETE') return { status: 200, body: disconnect(user.id) };
    if (pathname === '/api/admin/whatsapp/enabled' && method === 'PUT') {
      const body = await readBody();
      return { status: 200, body: setEnabled(body.enabled === true, user.id) };
    }
    if (pathname === '/api/admin/whatsapp/test' && method === 'POST') {
      const body = await readBody();
      return { status: 200, body: await sendTest(body.phone, body.template_id, user.id) };
    }
    if (pathname === '/api/admin/whatsapp/templates/sync' && method === 'POST') return { status: 200, body: await syncTemplates() };
    if (pathname === '/api/admin/whatsapp/webhook' && method === 'PUT') return { status: 200, body: await saveWebhook(await readBody(), user.id) };
    if (pathname === '/api/admin/whatsapp/webhook/subscribe' && method === 'POST') return { status: 200, body: await subscribeApp() };
    if (pathname === '/api/admin/whatsapp/templates' && method === 'POST') {
      return { status: 201, body: { template: saveTemplate(null, await readBody(), user.id) } };
    }
    let match = pathname.match(/^\/api\/admin\/whatsapp\/templates\/([A-Za-z0-9_-]+)$/);
    if (match && method === 'PATCH') return { status: 200, body: { template: saveTemplate(match[1], await readBody(), user.id) } };
    if (match && method === 'DELETE') return { status: 200, body: deleteTemplate(match[1], user.id) };
    match = pathname.match(/^\/api\/admin\/whatsapp\/templates\/([A-Za-z0-9_-]+)\/(enabled|submit|broadcast)$/);
    if (match && method === 'PUT' && match[2] === 'enabled') {
      const body = await readBody();
      return { status: 200, body: { template: setTemplateEnabled(match[1], body.enabled === true, user.id) } };
    }
    if (match && method === 'POST' && match[2] === 'submit') return { status: 200, body: { template: await submitTemplate(match[1], user.id) } };
    if (match && method === 'POST' && match[2] === 'broadcast') return { status: 201, body: broadcast(match[1], await readBody(), user.id) };
    return null;
  }

  return { handle, run, status, optedIn, codesReady, sendCode, webhook, webhookChallenge, queueImportant };
}
