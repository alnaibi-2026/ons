// Chat between a customer and a venue owner or a service provider, price quotes inside it, and one request sent
// to several venues at once. Until the two have a confirmed, paid booking, messages are checked for contact details
// (contact-filter.js): a blocked message is not sent, the sender is warned, and the third attempt suspends their
// chat until the administrator restores it. Every blocked attempt is kept for the administrator to review.
import { randomBytes } from 'node:crypto';
import { CONTACT_REASON_LABELS, findContactDetails } from './contact-filter.js';

const MESSAGE_MAX = 1000;
const HOURLY_LIMIT = 60;
const STRIKE_LIMIT = 3;
const BULK_LIMIT = 3;
const RESPONSE_DAYS = 90;

export function ensureConversationSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('venue','provider')),
    customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    partner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    venue_id TEXT REFERENCES venues(id) ON DELETE CASCADE,
    subject_key TEXT NOT NULL,
    customer_read_at TEXT NOT NULL DEFAULT '',
    partner_read_at TEXT NOT NULL DEFAULT '',
    last_message_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(customer_id, subject_key)
  );
  CREATE INDEX IF NOT EXISTS conversations_partner ON conversations(partner_id, last_message_at);
  CREATE TABLE IF NOT EXISTS chat_messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK (kind IN ('text','request','quote','system')),
    body TEXT NOT NULL DEFAULT '',
    data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS chat_messages_conversation ON chat_messages(conversation_id, seq);
  CREATE INDEX IF NOT EXISTS chat_messages_sender ON chat_messages(sender_id, created_at);
  CREATE TABLE IF NOT EXISTS venue_quotes (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    guests INTEGER NOT NULL,
    package TEXT NOT NULL,
    price REAL NOT NULL CHECK (price > 0),
    note TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open','accepted','declined','withdrawn','expired')),
    booking_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS venue_quotes_open ON venue_quotes(status, expires_at);
  CREATE TABLE IF NOT EXISTS chat_flags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    reasons TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chat_restrictions (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    strikes INTEGER NOT NULL DEFAULT 0,
    suspended INTEGER NOT NULL DEFAULT 0 CHECK (suspended IN (0,1)),
    updated_at TEXT NOT NULL
  );`);
}

/**
 * venueDetails(venueId) returns the active venue with its packages and capacity; todayFor(venueId) its local date.
 * providerOf(providerId) returns { id, name } for an active provider with a visible service, or null.
 */
export function createConversations({ db, getNow, transaction, notify, notifyAdmins, audit, HttpError, venueDetails, todayFor, providerOf }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };
  const now = () => getNow().toISOString();
  const newId = (prefix) => `${prefix}-${randomBytes(6).toString('hex')}`;

  const restriction = (userId) => db.prepare('SELECT * FROM chat_restrictions WHERE user_id=?').get(userId) || { strikes: 0, suspended: 0 };

  /** Whether the two already have a confirmed, paid booking, after which they may share contact details. */
  function booked(conversation) {
    if (conversation.kind === 'venue') {
      return Boolean(db.prepare(`SELECT 1 FROM bookings b JOIN venues v ON v.id=b.venue_id WHERE b.customer_id=? AND v.owner_id=?
        AND b.status='confirmed' AND b.payment_status='paid' LIMIT 1`).get(conversation.customer_id, conversation.partner_id));
    }
    return Boolean(db.prepare(`SELECT 1 FROM service_bookings WHERE customer_id=? AND provider_id=? AND status='confirmed' AND payment_status='paid' LIMIT 1`)
      .get(conversation.customer_id, conversation.partner_id));
  }

  function sideOf(conversation, user) {
    if (conversation.customer_id === user.id && user.role === 'customer') return 'customer';
    if (conversation.partner_id === user.id && ((conversation.kind === 'venue' && user.role === 'owner') || (conversation.kind === 'provider' && user.role === 'provider'))) return 'partner';
    return '';
  }

  function load(id, user) {
    const conversation = db.prepare('SELECT * FROM conversations WHERE id=?').get(id);
    failIf(!conversation, 404, 'المحادثة غير موجودة.', 'not_found');
    const side = user.role === 'admin' ? 'admin' : sideOf(conversation, user);
    failIf(!side, 404, 'المحادثة غير موجودة.', 'not_found');
    return { conversation, side };
  }

  /** Throws when the sender may not write this message, and counts the attempt when it holds contact details. */
  function screen(user, conversation, body) {
    const text = String(body ?? '').trim();
    failIf(!text, 400, 'اكتب رسالتك.', 'empty_message');
    failIf(text.length > MESSAGE_MAX, 400, `الرسالة أطول من ${MESSAGE_MAX} حرف.`, 'message_too_long');
    const current = restriction(user.id);
    failIf(current.suspended, 403, 'أوقفت المحادثة في حسابك لتكرار محاولة مشاركة وسائل التواصل. راسل الإدارة من صفحة المساعدة.', 'chat_suspended');
    const hourAgo = new Date(getNow().getTime() - 3_600_000).toISOString();
    failIf(db.prepare('SELECT COUNT(*) AS n FROM chat_messages WHERE sender_id=? AND created_at>?').get(user.id, hourAgo).n >= HOURLY_LIMIT,
      429, 'أرسلت رسائل كثيرة خلال ساعة. انتظر قليلًا.', 'chat_rate_limited');
    if (conversation && booked(conversation)) return text;
    const recent = conversation
      ? db.prepare("SELECT body FROM chat_messages WHERE conversation_id=? AND sender_id=? AND kind='text' ORDER BY seq DESC LIMIT 4").all(conversation.id, user.id).map((row) => row.body).reverse()
      : [];
    const reasons = findContactDetails(text, recent);
    if (!reasons.length) return text;
    const strikes = current.strikes + 1;
    const suspended = strikes >= STRIKE_LIMIT;
    transaction(db, () => {
      db.prepare(`INSERT INTO chat_restrictions(user_id,strikes,suspended,updated_at) VALUES(?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET strikes=excluded.strikes,suspended=excluded.suspended,updated_at=excluded.updated_at`).run(user.id, strikes, suspended ? 1 : 0, now());
      db.prepare('INSERT INTO chat_flags(user_id,conversation_id,body,reasons,created_at) VALUES(?,?,?,?,?)')
        .run(user.id, conversation?.id || null, text.slice(0, 500), reasons.join(','), now());
      if (suspended) notifyAdmins(db, 'أوقفت المحادثة لحساب', `${user.name} · ${STRIKE_LIMIT} محاولات لمشاركة وسائل التواصل`);
    });
    const found = reasons.map((reason) => CONTACT_REASON_LABELS[reason]).join('، ');
    const message = suspended
      ? `لم تُرسل الرسالة لأنها تحتوي ${found}. هذه المحاولة الثالثة، فأوقفت المحادثة في حسابك حتى تراجعها الإدارة.`
      : strikes === 2
        ? `لم تُرسل الرسالة لأنها تحتوي ${found}. إنذار: المحاولة القادمة توقف المحادثة في حسابك.`
        : `لم تُرسل الرسالة لأنها تحتوي ${found}. لحمايتك، لا تُشارك وسائل التواصل قبل تأكيد الحجز والدفع، ويظهر التواصل المباشر بعده.`;
    throw new HttpError(422, message, 'contact_blocked');
  }

  function addMessage(conversation, senderId, kind, body, data = {}) {
    const at = now();
    db.prepare('INSERT INTO chat_messages(conversation_id,sender_id,kind,body,data,created_at) VALUES(?,?,?,?,?,?)')
      .run(conversation.id, senderId, kind, body, JSON.stringify(data), at);
    const readColumn = senderId === conversation.customer_id ? 'customer_read_at' : 'partner_read_at';
    db.prepare(`UPDATE conversations SET last_message_at=?,${readColumn}=? WHERE id=?`).run(at, at, conversation.id);
    return at;
  }

  function titleOf(conversation) {
    if (conversation.kind === 'venue') return db.prepare('SELECT name FROM venues WHERE id=?').get(conversation.venue_id)?.name || 'قاعة';
    return db.prepare('SELECT name FROM users WHERE id=?').get(conversation.partner_id)?.name || 'مقدم خدمة';
  }

  /** Tells the other side, once per unread run, so a long exchange does not send a notice per message. */
  function tell(conversation, senderId, summary, { email = false, whatsapp = false } = {}) {
    const toCustomer = senderId !== conversation.customer_id;
    const recipient = toCustomer ? conversation.customer_id : conversation.partner_id;
    const readAt = toCustomer ? conversation.customer_read_at : conversation.partner_read_at;
    const earlierUnread = db.prepare('SELECT 1 FROM chat_messages WHERE conversation_id=? AND sender_id=? AND created_at>? AND seq<(SELECT MAX(seq) FROM chat_messages WHERE conversation_id=?) LIMIT 1')
      .get(conversation.id, senderId, readAt || '', conversation.id);
    if (earlierUnread && !email) return;
    const from = toCustomer ? titleOf(conversation) : db.prepare('SELECT name FROM users WHERE id=?').get(conversation.customer_id)?.name || 'عميل';
    notify(db, recipient, `رسالة جديدة من ${from}`, summary.slice(0, 140), '', { email, whatsapp });
  }

  function openConversation(user, subject) {
    const key = subject.kind === 'venue' ? `venue:${subject.venue.id}` : `provider:${subject.provider.id}`;
    const existing = db.prepare('SELECT * FROM conversations WHERE customer_id=? AND subject_key=?').get(user.id, key);
    if (existing) return existing;
    const id = newId('CV');
    const at = now();
    db.prepare(`INSERT INTO conversations(id,kind,customer_id,partner_id,venue_id,subject_key,last_message_at,created_at) VALUES(?,?,?,?,?,?,?,?)`)
      .run(id, subject.kind, user.id, subject.kind === 'venue' ? subject.venue.owner_id : subject.provider.id, subject.kind === 'venue' ? subject.venue.id : null, key, at, at);
    return db.prepare('SELECT * FROM conversations WHERE id=?').get(id);
  }

  function subjectFor(body, user) {
    if (body.venue_id) {
      const venue = venueDetails(String(body.venue_id));
      failIf(!venue, 404, 'القاعة غير متاحة.', 'not_found');
      failIf(!venue.owner_id, 409, 'تدير المنصة هذه القاعة مباشرة. راسل الإدارة من صفحة المساعدة.', 'no_owner');
      failIf(venue.owner_id === user.id, 403, 'لا يمكنك مراسلة قاعتك.', 'own_venue');
      return { kind: 'venue', venue };
    }
    const provider = providerOf(String(body.provider_id || ''));
    failIf(!provider, 404, 'مقدم الخدمة غير متاح.', 'not_found');
    failIf(provider.id === user.id, 403, 'لا يمكنك مراسلة نفسك.', 'own_service');
    return { kind: 'provider', provider };
  }

  function readRequest(request, venue) {
    if (!request) return null;
    const date = String(request.date || '');
    failIf(!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= todayFor(venue.id), 400, 'اختر تاريخًا مستقبليًا للمناسبة.', 'invalid_date');
    const guests = Number(request.guests);
    failIf(!Number.isInteger(guests) || guests < 1 || guests > 100000, 400, 'اكتب عدد الضيوف.', 'invalid_guests');
    return { date, guests, budget: Number(request.budget) > 0 ? Number(request.budget) : 0 };
  }

  const requestText = (request) => `طلب عرض سعر: ${request.date} · ${request.guests} ضيف${request.budget ? ` · الميزانية ${request.budget}` : ''}`;

  function startOne(user, subject, text, request) {
    return transaction(db, () => {
      const conversation = openConversation(user, subject);
      if (request) addMessage(conversation, user.id, 'request', text, request);
      else addMessage(conversation, user.id, 'text', text);
      tell(conversation, user.id, request ? `${requestText(request)} · ${text}` : text, { email: Boolean(request) || !db.prepare('SELECT 1 FROM chat_messages WHERE conversation_id=? AND sender_id<>? LIMIT 1').get(conversation.id, user.id) });
      return conversation.id;
    });
  }

  // ---------- Views ----------

  function summaryFor(user) {
    if (!user?.id || user.is_guest || !['customer', 'owner', 'provider'].includes(user.role)) return { unread: 0 };
    const rows = listFor(user);
    return { unread: rows.filter((row) => row.unread).length };
  }

  function listFor(user) {
    const rows = user.role === 'customer'
      ? db.prepare('SELECT * FROM conversations WHERE customer_id=? ORDER BY last_message_at DESC LIMIT 200').all(user.id)
      : db.prepare('SELECT * FROM conversations WHERE partner_id=? AND kind=? ORDER BY last_message_at DESC LIMIT 200').all(user.id, user.role === 'owner' ? 'venue' : 'provider');
    return rows.map((row) => {
      const last = db.prepare('SELECT sender_id,kind,body,created_at FROM chat_messages WHERE conversation_id=? ORDER BY seq DESC LIMIT 1').get(row.id);
      const mine = user.role === 'customer' ? 'customer_read_at' : 'partner_read_at';
      return {
        id: row.id, kind: row.kind, venue_id: row.venue_id,
        title: user.role === 'customer' ? titleOf(row) : db.prepare('SELECT name FROM users WHERE id=?').get(row.customer_id)?.name || 'عميل',
        subtitle: user.role === 'customer' ? '' : titleOf(row),
        last: last ? { mine: last.sender_id === user.id, kind: last.kind, body: last.kind === 'quote' ? 'عرض سعر' : last.body.slice(0, 120), created_at: last.created_at } : null,
        unread: Boolean(last && last.sender_id !== user.id && last.created_at > row[mine]),
        last_message_at: row.last_message_at,
      };
    });
  }

  function quoteView(row) {
    return row ? { ...row, price: Number(row.price), guests: Number(row.guests), expired: row.status === 'open' && row.expires_at <= now() } : null;
  }

  function threadOf(conversation, side) {
    const messages = db.prepare('SELECT seq,sender_id,kind,body,data,created_at FROM chat_messages WHERE conversation_id=? ORDER BY seq DESC LIMIT 300')
      .all(conversation.id).reverse().map((row) => {
        const data = JSON.parse(row.data || '{}');
        return {
          seq: row.seq, kind: row.kind, body: row.body, created_at: row.created_at,
          from: row.sender_id === conversation.customer_id ? 'customer' : row.sender_id ? 'partner' : 'system',
          ...(row.kind === 'request' ? { request: data } : {}),
          ...(row.kind === 'quote' ? { quote: quoteView(db.prepare('SELECT * FROM venue_quotes WHERE id=?').get(data.quote_id)) } : {}),
        };
      });
    const venue = conversation.venue_id ? venueDetails(conversation.venue_id, { any: true }) : null;
    return {
      id: conversation.id, kind: conversation.kind, venue_id: conversation.venue_id,
      title: side === 'customer' ? titleOf(conversation) : db.prepare('SELECT name FROM users WHERE id=?').get(conversation.customer_id)?.name || 'عميل',
      subtitle: side === 'customer' ? '' : titleOf(conversation),
      side, booked: booked(conversation), messages,
      packages: side === 'partner' && venue ? venue.packages.map((item) => ({ name: item.name, price: item.price })) : undefined,
      capacity: venue ? venue.capacity : undefined,
      suspended: side !== 'admin' && Boolean(restriction(side === 'customer' ? conversation.customer_id : conversation.partner_id).suspended),
    };
  }

  // ---------- Quotes ----------

  /** An open quote the customer may book now; throws otherwise. */
  function quoteForBooking(quoteId, user, venueId) {
    const quote = db.prepare('SELECT * FROM venue_quotes WHERE id=?').get(String(quoteId || ''));
    failIf(!quote || quote.customer_id !== user.id || quote.venue_id !== venueId, 404, 'عرض السعر غير موجود.', 'quote_not_found');
    failIf(quote.status !== 'open', 409, 'لم يعد عرض السعر متاحًا.', 'quote_closed');
    failIf(quote.expires_at <= now(), 409, 'انتهت صلاحية عرض السعر. اطلب عرضًا جديدًا.', 'quote_expired');
    return { ...quote, price: Number(quote.price), guests: Number(quote.guests) };
  }

  function acceptQuote(quoteId, bookingId) {
    db.prepare("UPDATE venue_quotes SET status='accepted',booking_id=?,updated_at=? WHERE id=? AND status='open'").run(bookingId, now(), quoteId);
    const quote = db.prepare('SELECT conversation_id FROM venue_quotes WHERE id=?').get(quoteId);
    const conversation = db.prepare('SELECT * FROM conversations WHERE id=?').get(quote.conversation_id);
    addMessage(conversation, null, 'system', `حُجز عرض السعر · رقم الحجز ${bookingId}`);
  }

  function run() {
    db.prepare("UPDATE venue_quotes SET status='expired',updated_at=? WHERE status='open' AND expires_at<=?").run(now(), now());
  }

  /** How quickly an owner or provider answers: from new chats and booking requests over the last 90 days. */
  function responseStats(partnerId) {
    const since = new Date(getNow().getTime() - RESPONSE_DAYS * 86_400_000).toISOString();
    const hours = [];
    for (const conversation of db.prepare('SELECT id,customer_id FROM conversations WHERE partner_id=? AND last_message_at>?').all(partnerId, since)) {
      let waitingSince = '';
      for (const message of db.prepare('SELECT sender_id,created_at FROM chat_messages WHERE conversation_id=? AND created_at>? AND sender_id IS NOT NULL ORDER BY seq').all(conversation.id, since)) {
        if (message.sender_id === conversation.customer_id) waitingSince ||= message.created_at;
        else if (waitingSince) {
          hours.push((Date.parse(message.created_at) - Date.parse(waitingSince)) / 3_600_000);
          waitingSince = '';
        }
      }
      if (waitingSince && Date.parse(now()) - Date.parse(waitingSince) > 24 * 3_600_000) hours.push(Infinity);
    }
    for (const row of db.prepare(`SELECT b.created_at,b.responded_at FROM bookings b JOIN venues v ON v.id=b.venue_id
      WHERE v.owner_id=? AND b.created_at>? AND b.responded_at<>''`).all(partnerId, since)) {
      hours.push((Date.parse(row.responded_at) - Date.parse(row.created_at)) / 3_600_000);
    }
    if (!hours.length) return { count: 0, within24: 0, medianHours: null };
    const sorted = [...hours].sort((a, b) => a - b);
    return { count: hours.length, within24: hours.filter((value) => value <= 24).length / hours.length, medianHours: sorted[Math.floor(sorted.length / 2)] };
  }

  // ---------- Routes ----------

  async function handle({ method, pathname, user, readBody }) {
    if (!pathname.startsWith('/api/chat') && !pathname.startsWith('/api/quotes/') && !pathname.startsWith('/api/admin/chat')) return undefined;
    failIf(!user?.id || user.is_guest, 403, 'سجّل الدخول لتراسل القاعات ومقدمي الخدمات.', 'registration_required');

    if (pathname.startsWith('/api/admin/chat')) {
      failIf(user.role !== 'admin', 403, 'للإدارة فقط.', 'forbidden');
      if (method === 'GET' && pathname === '/api/admin/chat-flags') {
        const flags = db.prepare(`SELECT f.id,f.user_id,u.name,u.email,u.phone,f.conversation_id,f.body,f.reasons,f.created_at,COALESCE(r.strikes,0) AS strikes,COALESCE(r.suspended,0) AS suspended
          FROM chat_flags f JOIN users u ON u.id=f.user_id LEFT JOIN chat_restrictions r ON r.user_id=f.user_id ORDER BY f.id DESC LIMIT 300`).all()
          .map((row) => ({ ...row, suspended: Boolean(row.suspended), reasons: row.reasons.split(',').map((reason) => CONTACT_REASON_LABELS[reason] || reason) }));
        const suspended = db.prepare('SELECT r.user_id,u.name,r.strikes,r.updated_at FROM chat_restrictions r JOIN users u ON u.id=r.user_id WHERE r.suspended=1 ORDER BY r.updated_at DESC').all();
        return { status: 200, body: { flags, suspended } };
      }
      const restore = pathname.match(/^\/api\/admin\/chat-restrictions\/([A-Za-z0-9_-]+)$/);
      if (method === 'POST' && restore) {
        const target = db.prepare('SELECT id,name FROM users WHERE id=?').get(restore[1]);
        failIf(!target, 404, 'الحساب غير موجود.', 'not_found');
        db.prepare('UPDATE chat_restrictions SET strikes=0,suspended=0,updated_at=? WHERE user_id=?').run(now(), target.id);
        notify(db, target.id, 'أُعيدت المحادثة إلى حسابك', 'تذكير: لا تُشارك وسائل التواصل قبل تأكيد الحجز والدفع.');
        audit(db, user.id, `إعادة المحادثة لحساب ${target.name}`);
        return { status: 200, body: { ok: true } };
      }
      const read = pathname.match(/^\/api\/admin\/chat\/([A-Za-z0-9_-]+)$/);
      if (method === 'GET' && read) {
        const { conversation } = load(read[1], user);
        return { status: 200, body: { conversation: threadOf(conversation, 'admin') } };
      }
      return undefined;
    }

    failIf(!['customer', 'owner', 'provider'].includes(user.role), 403, 'المحادثة للعملاء وأصحاب القاعات ومقدمي الخدمات.', 'forbidden');

    if (method === 'GET' && pathname === '/api/chat') return { status: 200, body: { conversations: listFor(user), ...summaryFor(user) } };

    if (method === 'POST' && (pathname === '/api/chat' || pathname === '/api/chat/bulk')) {
      failIf(user.role !== 'customer', 403, 'يبدأ العميل المحادثة من صفحة القاعة أو الخدمة.', 'forbidden');
      const body = await readBody();
      if (pathname === '/api/chat') {
        const subject = subjectFor(body, user);
        const request = subject.kind === 'venue' ? readRequest(body.request, subject.venue) : null;
        const text = screen(user, db.prepare('SELECT * FROM conversations WHERE customer_id=? AND subject_key=?')
          .get(user.id, subject.kind === 'venue' ? `venue:${subject.venue.id}` : `provider:${subject.provider.id}`), body.body);
        const id = startOne(user, subject, text, request);
        return { status: 201, body: { id, conversation: threadOf(db.prepare('SELECT * FROM conversations WHERE id=?').get(id), 'customer') } };
      }
      const venueIds = [...new Set(Array.isArray(body.venue_ids) ? body.venue_ids.map(String) : [])];
      failIf(venueIds.length < 2 || venueIds.length > BULK_LIMIT, 400, `اختر من قاعتين إلى ${BULK_LIMIT} قاعات.`, 'invalid_bulk');
      const subjects = venueIds.map((venueId) => subjectFor({ venue_id: venueId }, user));
      const requests = subjects.map((subject) => readRequest(body.request, subject.venue));
      failIf(!requests[0], 400, 'حدد التاريخ وعدد الضيوف.', 'invalid_request');
      const text = screen(user, null, body.body);
      for (const subject of subjects) failIf(requests[0].guests > subject.venue.capacity, 400, `عدد الضيوف أكبر من سعة ${subject.venue.name} (${subject.venue.capacity}).`, 'invalid_capacity');
      const ids = subjects.map((subject, index) => startOne(user, subject, text, requests[index]));
      audit(db, user.id, `طلب عرض سعر من ${ids.length} قاعات`);
      return { status: 201, body: { ids } };
    }

    const thread = pathname.match(/^\/api\/chat\/([A-Za-z0-9_-]+)(?:\/(messages|quotes))?$/);
    if (thread) {
      const { conversation, side } = load(thread[1], user);
      if (method === 'GET' && !thread[2]) {
        db.prepare(`UPDATE conversations SET ${side === 'customer' ? 'customer_read_at' : 'partner_read_at'}=? WHERE id=?`).run(now(), conversation.id);
        return { status: 200, body: { conversation: threadOf(conversation, side) } };
      }
      if (method === 'POST' && thread[2] === 'messages') {
        const body = await readBody();
        const text = screen(user, conversation, body.body);
        transaction(db, () => {
          addMessage(conversation, user.id, 'text', text);
          tell(conversation, user.id, text);
        });
        return { status: 201, body: { conversation: threadOf(db.prepare('SELECT * FROM conversations WHERE id=?').get(conversation.id), side) } };
      }
      if (method === 'POST' && thread[2] === 'quotes') {
        failIf(side !== 'partner' || conversation.kind !== 'venue', 403, 'يرسل صاحب القاعة عرض السعر.', 'forbidden');
        const venue = venueDetails(conversation.venue_id);
        failIf(!venue, 409, 'القاعة غير منشورة حاليًا.', 'venue_unavailable');
        const body = await readBody();
        const date = String(body.date || '');
        failIf(!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= todayFor(venue.id), 400, 'اختر تاريخًا مستقبليًا.', 'invalid_date');
        const guests = Number(body.guests);
        failIf(!Number.isInteger(guests) || guests < 1 || guests > venue.capacity, 400, `عدد الضيوف بين 1 و${venue.capacity}.`, 'invalid_guests');
        const packageName = String(body.package || '').trim();
        failIf(!venue.packages.some((item) => item.name === packageName), 400, 'اختر إحدى باقات القاعة.', 'invalid_package');
        const price = Math.round(Number(body.price) * 100) / 100;
        failIf(!(price >= 1) || price > 1_000_000, 400, 'اكتب سعرًا صالحًا للعرض.', 'invalid_price');
        const days = Number(body.valid_days ?? 3);
        failIf(!Number.isInteger(days) || days < 1 || days > 14, 400, 'صلاحية العرض من يوم إلى 14 يومًا.', 'invalid_days');
        const note = String(body.note || '').trim().slice(0, 500);
        if (note) screen(user, conversation, note);
        const id = newId('QT');
        transaction(db, () => {
          db.prepare(`INSERT INTO venue_quotes(id,conversation_id,venue_id,customer_id,owner_id,date,guests,package,price,note,expires_at,status,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,'open',?,?)`).run(id, conversation.id, venue.id, conversation.customer_id, user.id, date, guests, packageName, price, note,
            new Date(getNow().getTime() + days * 86_400_000).toISOString(), now(), now());
          addMessage(conversation, user.id, 'quote', note, { quote_id: id });
          tell(conversation, user.id, `عرض سعر ${price} لـ ${date} · صالح ${days} أيام`, { email: true, whatsapp: true });
          audit(db, user.id, `عرض سعر ${id} لقاعة «${venue.name}» بـ ${price}`);
        });
        return { status: 201, body: { conversation: threadOf(db.prepare('SELECT * FROM conversations WHERE id=?').get(conversation.id), side) } };
      }
    }

    const quoteAction = pathname.match(/^\/api\/quotes\/([A-Za-z0-9_-]+)\/(withdraw|decline)$/);
    if (method === 'POST' && quoteAction) {
      const quote = db.prepare('SELECT * FROM venue_quotes WHERE id=?').get(quoteAction[1]);
      const allowed = quote && (quoteAction[2] === 'withdraw' ? quote.owner_id === user.id && user.role === 'owner' : quote.customer_id === user.id && user.role === 'customer');
      failIf(!allowed, 404, 'عرض السعر غير موجود.', 'not_found');
      failIf(quote.status !== 'open', 409, 'لم يعد العرض مفتوحًا.', 'quote_closed');
      const conversation = db.prepare('SELECT * FROM conversations WHERE id=?').get(quote.conversation_id);
      transaction(db, () => {
        db.prepare('UPDATE venue_quotes SET status=?,updated_at=? WHERE id=?').run(quoteAction[2] === 'withdraw' ? 'withdrawn' : 'declined', now(), quote.id);
        addMessage(conversation, null, 'system', quoteAction[2] === 'withdraw' ? 'سحب صاحب القاعة عرض السعر.' : 'اعتذر العميل عن عرض السعر.');
      });
      return { status: 200, body: { conversation: threadOf(db.prepare('SELECT * FROM conversations WHERE id=?').get(conversation.id), quoteAction[2] === 'withdraw' ? 'partner' : 'customer') } };
    }
    return undefined;
  }

  return { handle, summaryFor, quoteForBooking, acceptQuote, run, responseStats };
}
