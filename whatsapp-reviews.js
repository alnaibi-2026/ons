import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

import { HttpError } from './http-error.js';

/**
 * WhatsApp review requests through Meta's WhatsApp Cloud API. Only the administrator connects the number; the access token
 * is stored encrypted. The day after an event the customer gets the approved template with three values:
 * {{1}} the customer's name, {{2}} the venue or service, {{3}} the link to rate it. Without WhatsApp the request goes by email.
 */

const GRAPH = 'https://graph.facebook.com/v21.0';
const SEND_FROM_HOUR = '10:00';
const REVIEW_DAYS = 5;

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
  );`);
}

const fail = (status, message, code) => { throw new HttpError(status, message, code); };
const failIf = (condition, status, message, code) => { if (condition) fail(status, message, code); };

/** Meta wants the number in international form without "+". Omani numbers saved as 8 digits get 968. */
export function whatsappNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (/^[79]\d{7}$/.test(digits)) return `968${digits}`;
  return /^\d{10,15}$/.test(digits) ? digits : '';
}

export function createWhatsAppReviews({
  db, getNow, masterKey, fetchImpl = globalThis.fetch, sendEmail, publicUrl, localDateTime, audit, log,
}) {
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

  function status() {
    const row = db.prepare('SELECT enabled,display_phone,verified_name,updated_at FROM whatsapp_settings WHERE id=1').get();
    let settings = null;
    try { settings = row ? read() : null; } catch { settings = null; }
    const counts = db.prepare(`SELECT channel,status,COUNT(*) AS count FROM review_requests GROUP BY channel,status`).all();
    return {
      connected: Boolean(settings),
      enabled: Boolean(row?.enabled),
      display_phone: row?.display_phone || '',
      verified_name: row?.verified_name || '',
      template_name: settings?.template_name || '',
      language: settings?.language || 'ar',
      phone_number_id: settings?.phone_number_id || '',
      updated_at: row?.updated_at || null,
      email_fallback: Boolean(sendEmail),
      sent: counts,
    };
  }

  async function graph(pathname, token, body) {
    let response;
    try {
      response = await fetchImpl(`${GRAPH}/${pathname}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      fail(502, 'تعذر الاتصال بخدمة واتساب من Meta.', 'whatsapp_unreachable');
    }
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const reason = String(result?.error?.message || '').replace(/\s+/g, ' ').slice(0, 200);
      log(`WhatsApp refused ${body ? 'POST' : 'GET'}: HTTP ${response.status}${reason ? `, ${reason}` : ''}`);
      fail(502, `رفضت Meta الطلب${reason ? `: ${reason}` : '.'}`, 'whatsapp_rejected');
    }
    return result;
  }

  /** Checks the number with Meta before saving, so a wrong token or id is caught at once. */
  async function connect(body, actorId) {
    const current = (() => { try { return read(); } catch { return null; } })();
    const phoneNumberId = String(body.phone_number_id ?? '').trim();
    failIf(!/^\d{5,30}$/.test(phoneNumberId), 400, 'معرّف رقم الهاتف (Phone number ID) أرقام فقط.', 'invalid_phone_number_id');
    const token = String(body.access_token ?? '').trim() || current?.access_token || '';
    failIf(!/^[A-Za-z0-9_\-.|]{20,1000}$/.test(token), 400, 'أدخل رمز الوصول الدائم (Access token).', 'invalid_access_token');
    const templateName = String(body.template_name ?? '').trim();
    failIf(!/^[a-z0-9_]{1,512}$/.test(templateName), 400, 'اسم القالب بأحرف إنجليزية صغيرة وأرقام وشرطة سفلية فقط.', 'invalid_template_name');
    const language = String(body.language ?? 'ar').trim();
    failIf(!/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language), 400, 'رمز لغة القالب غير صالح (مثل ar أو en_US).', 'invalid_template_language');
    const info = await graph(`${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`, token);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify({
      phone_number_id: phoneNumberId, access_token: token, template_name: templateName, language,
    }), 'utf8'), cipher.final()]);
    db.prepare(`INSERT INTO whatsapp_settings(id,iv,tag,ciphertext,enabled,display_phone,verified_name,updated_at)
      VALUES(1,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET iv=excluded.iv,tag=excluded.tag,ciphertext=excluded.ciphertext,
      enabled=excluded.enabled,display_phone=excluded.display_phone,verified_name=excluded.verified_name,updated_at=excluded.updated_at`)
      .run(iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64'), body.enabled === false ? 0 : 1,
        String(info?.display_phone_number || '').slice(0, 40), String(info?.verified_name || '').slice(0, 120), getNow().toISOString());
    audit(db, actorId, `ربط رقم واتساب ${info?.display_phone_number || phoneNumberId}`);
    return status();
  }

  function setEnabled(enabled, actorId) {
    const changed = db.prepare('UPDATE whatsapp_settings SET enabled=?,updated_at=? WHERE id=1').run(enabled ? 1 : 0, getNow().toISOString());
    failIf(!changed.changes, 409, 'اربط رقم واتساب أولًا.', 'whatsapp_not_connected');
    audit(db, actorId, `${enabled ? 'تشغيل' : 'إيقاف'} رسائل التقييم عبر واتساب`);
    return status();
  }

  function disconnect(actorId) {
    db.prepare('DELETE FROM whatsapp_settings WHERE id=1').run();
    audit(db, actorId, 'إلغاء ربط رقم واتساب');
    return status();
  }

  async function sendTemplate(settings, to, values) {
    return graph(`${encodeURIComponent(settings.phone_number_id)}/messages`, settings.access_token, {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: settings.template_name,
        language: { code: settings.language },
        components: [{ type: 'body', parameters: values.map((value) => ({ type: 'text', text: String(value).slice(0, 300) })) }],
      },
    });
  }

  async function sendTest(phone, actorId) {
    const settings = read();
    failIf(!settings, 409, 'اربط رقم واتساب أولًا.', 'whatsapp_not_connected');
    const to = whatsappNumber(phone);
    failIf(!to, 400, 'أدخل رقم هاتف صحيحًا للتجربة.', 'invalid_phone');
    await sendTemplate(settings, to, ['عميل أنس', 'قاعة تجريبية', `${publicUrl()}/`]);
    audit(db, actorId, 'إرسال رسالة واتساب تجريبية');
    return { ok: true };
  }

  const reviewLink = (kind, id) => `${publicUrl()}/?review=${kind === 'service' ? 'service:' : ''}${encodeURIComponent(id)}`;

  /** Bookings that ended yesterday or earlier, still inside the review window, with no review and no request yet. */
  function dueRequests(now) {
    const today = localDateTime('Asia/Muscat', now).slice(0, 10);
    const earliest = new Date(Date.parse(`${today}T00:00:00Z`) - (REVIEW_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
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

  let running = false;
  async function run() {
    if (running) return;
    const now = getNow();
    // Never at night: requests go out from ten in the morning, Oman time.
    if (localDateTime('Asia/Muscat', now).slice(11, 16) < SEND_FROM_HOUR) return;
    running = true;
    try {
      let settings = null;
      try { settings = read(); } catch (error) { log(`WhatsApp settings unavailable: ${error.code || error.message}`); }
      const whatsapp = settings?.enabled ? settings : null;
      const record = db.prepare(`INSERT OR IGNORE INTO review_requests(booking_id,kind,channel,status,detail,created_at) VALUES(?,?,?,?,?,?)`);
      for (const item of dueRequests(now)) {
        const link = reviewLink(item.kind, item.id);
        const to = whatsappNumber(item.phone);
        const stamp = getNow().toISOString();
        // Claimed first, so a restart or a parallel run never sends twice.
        if (!record.run(item.id, item.kind, whatsapp && to ? 'whatsapp' : 'email', 'sent', '', stamp).changes) continue;
        try {
          if (whatsapp && to) {
            await sendTemplate(whatsapp, to, [item.customer_name || 'عميلنا', item.item_name, link]);
          } else if (sendEmail && item.email) {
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
    } finally {
      running = false;
    }
  }

  async function handle({ method, pathname, user, readBody }) {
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
      return { status: 200, body: await sendTest(body.phone, user.id) };
    }
    return null;
  }

  return { handle, run, status };
}
