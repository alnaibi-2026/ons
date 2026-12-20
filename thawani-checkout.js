const THAWANI_ORIGINS = { sandbox: 'https://uatcheckout.thawani.om', live: 'https://checkout.thawani.om' };
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const REUSE_MS = 20 * MINUTE_MS;
const HOLD_MS = 30 * MINUTE_MS;
const WATCH_MS = 2 * DAY_MS;
const REFUND_LOST_MS = 15 * MINUTE_MS;
const ALREADY_REFUNDED = 4301;
const SESSION_ID = /^[A-Za-z0-9_-]{8,200}$/;
const TABLES = { venue: 'bookings', service: 'service_bookings', package: 'package_orders' };
const RETURN_PARAMETERS = { venue: 'payment', service: 'service_payment', package: 'package_payment' };

export function ensureThawaniCheckoutSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS thawani_sessions (
    session_id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    checked_at TEXT NOT NULL DEFAULT ''
  );`);
  const columns = new Set(db.prepare('PRAGMA table_info(thawani_sessions)').all().map((column) => column.name));
  if (!columns.has('kind')) db.exec("ALTER TABLE thawani_sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'venue'");
  if (!columns.has('live')) db.exec('ALTER TABLE thawani_sessions ADD COLUMN live INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE INDEX IF NOT EXISTS thawani_sessions_open ON thawani_sessions(checked_at) WHERE status='open';
  CREATE INDEX IF NOT EXISTS thawani_sessions_booking ON thawani_sessions(booking_id);
  CREATE TABLE IF NOT EXISTS thawani_refunds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES thawani_sessions(session_id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','done','failed')),
    payment_id TEXT NOT NULL DEFAULT '',
    refund_id TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL,
    created_by TEXT,
    created_at TEXT NOT NULL,
    sent_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS thawani_refunds_single ON thawani_refunds(session_id) WHERE status<>'failed';`);
}

/**
 * Hosted checkout and refunds. Only Thawani's own answer confirms a payment or a refund, never the browser's return.
 * Sessions remember whether they were real, so switching modes never mixes test payments with real ones.
 */
export function createThawaniCheckout({
  db, getNow, live = false, credentials, fetchImpl, transaction, confirmPayment, applyRefund, notifyAdmins, audit, log, HttpError,
}) {
  const origin = THAWANI_ORIGINS[live ? 'live' : 'sandbox'];
  const mode = live ? 1 : 0;
  const starting = new Set();
  let reconciling = false;

  async function call(path, keys, body, timeout = 10_000) {
    let response;
    try {
      response = await fetchImpl(`${origin}/api/v1${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'thawani-api-key': keys.secretKey },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new HttpError(502, 'تعذر الاتصال بخدمة ثواني. حاول مرة أخرى.', 'thawani_unreachable');
    }
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) {
      // Thawani's own reason (description) says why; it carries no card or key data.
      const reason = String(result?.description || result?.message || '').replace(/\s+/g, ' ').slice(0, 300);
      log(`Thawani refused ${body ? 'POST' : 'GET'} ${path.split('?')[0]}: HTTP ${response.status}, code ${Number(result?.code) || 'none'}${reason ? `, reason: ${reason}` : ''}`);
      const error = new HttpError(502, 'رفضت خدمة ثواني الطلب. حاول لاحقًا أو تواصل مع الإدارة.', 'thawani_rejected');
      // A clear refusal means nothing happened; a server error or unreadable answer leaves the outcome unknown.
      error.refused = result?.success === false && response.status >= 400 && response.status < 500 && response.status !== 408;
      error.thawaniCode = Number(result?.code) || 0;
      throw error;
    }
    return result.data;
  }

  function requireCredentials() {
    const keys = credentials();
    if (!keys) throw new HttpError(409, 'احفظ مفاتيح ثواني أولًا.', 'thawani_not_configured');
    return keys;
  }

  const age = (timestamp) => getNow().getTime() - Date.parse(timestamp);
  const payUrl = (sessionId, keys) => `${origin}/pay/${sessionId}?key=${encodeURIComponent(keys.publicKey)}`;
  const openSessions = (bookingId) => db.prepare("SELECT * FROM thawani_sessions WHERE booking_id=? AND status='open' AND live=? ORDER BY created_at DESC").all(bookingId, mode);
  const paymentState = (session) => db.prepare(`SELECT status,payment_status FROM ${TABLES[session.kind]} WHERE id=?`).get(session.booking_id);

  function alert(title, session, amount = session.amount) {
    notifyAdmins(db, title, `${session.booking_id} · ${amount / 1000} OMR · ${session.session_id}`, '', { email: true });
    audit(db, null, `${title}: ${session.booking_id}`);
  }

  /** Returns 'paid', 'open' or 'closed'. */
  async function check(session, keys) {
    const data = await call(`/checkout/session/${session.session_id}`, keys);
    const timestamp = getNow().toISOString();
    const settle = (status) => db.prepare("UPDATE thawani_sessions SET status=?,checked_at=? WHERE session_id=? AND status='open'")
      .run(status, timestamp, session.session_id).changes > 0;
    if (data?.payment_status === 'cancelled') {
      settle('closed');
      return 'closed';
    }
    if (data?.payment_status !== 'paid') {
      db.prepare('UPDATE thawani_sessions SET checked_at=? WHERE session_id=?').run(timestamp, session.session_id);
      return 'open';
    }
    return transaction(db, () => {
      if (data.client_reference_id !== session.booking_id || Number(data.total_amount) !== session.amount) {
        if (settle('mismatch')) alert('دفعة ثواني لا تطابق الحجز وتحتاج مراجعة', session);
        return 'closed';
      }
      const booking = paymentState(session);
      const payable = booking?.status === 'awaiting_payment' && booking.payment_status === 'unpaid';
      if (settle(payable ? 'paid' : 'late')) {
        if (payable) confirmPayment(session.kind, session.booking_id, session.session_id);
        else alert('وصلت دفعة ثواني لحجز لم يعد ينتظر الدفع؛ راجع إرجاعها', session);
      }
      return paymentState(session)?.payment_status === 'paid' ? 'paid' : 'closed';
    });
  }

  async function verify(kind, bookingId) {
    const sessions = openSessions(bookingId);
    if (sessions.length) {
      const keys = requireCredentials();
      for (const session of sessions) if (await check(session, keys) === 'paid') return true;
    }
    return paymentState({ kind, booking_id: bookingId })?.payment_status === 'paid';
  }

  async function start({ kind, id, total, currency, customer }, siteOrigin) {
    if (currency !== 'OMR') throw new HttpError(409, 'الدفع عبر ثواني متاح بالريال العُماني فقط.', 'thawani_currency');
    if (starting.has(id)) throw new HttpError(409, 'يجري تجهيز صفحة الدفع. انتظر لحظات.', 'thawani_in_progress');
    starting.add(id);
    try {
      const keys = requireCredentials();
      if (await verify(kind, id)) return { paid: true };
      const reusable = openSessions(id).find((session) => age(session.created_at) < REUSE_MS);
      if (reusable) return { url: payUrl(reusable.session_id, keys) };
      const amount = Math.round(Number(total) * 1000);
      const returnUrl = `${siteOrigin}/?${RETURN_PARAMETERS[kind]}=${encodeURIComponent(id)}`;
      const data = await call('/checkout/session', keys, {
        client_reference_id: id,
        mode: 'payment',
        products: [{ name: `Ons ${kind === 'package' ? 'package' : 'booking'} ${id}`.slice(0, 40), quantity: 1, unit_amount: amount }],
        success_url: returnUrl,
        cancel_url: returnUrl,
        metadata: {
          booking_id: id,
          ...(live ? { customer_name: customer.name, customer_email: customer.email, customer_phone: customer.phone || '' } : {}),
        },
      });
      if (!SESSION_ID.test(data?.session_id || '')) throw new HttpError(502, 'لم تُنشئ ثواني صفحة دفع صالحة.', 'thawani_rejected');
      db.prepare('INSERT INTO thawani_sessions(session_id,booking_id,amount,created_at,kind,live) VALUES(?,?,?,?,?,?)')
        .run(data.session_id, id, amount, getNow().toISOString(), kind, mode);
      return { url: payUrl(data.session_id, keys) };
    } finally {
      starting.delete(id);
    }
  }

  // ---------- refunds ----------

  const succeeded = (item) => String(item?.status || '').toLowerCase() === 'successful';
  const refundsOf = (payment) => (Array.isArray(payment?.refunds) ? payment.refunds : []);
  const refundRow = (id) => db.prepare(`SELECT r.*,s.booking_id,s.kind,s.status AS session_status,s.amount AS session_amount
    FROM thawani_refunds r JOIN thawani_sessions s ON s.session_id=r.session_id WHERE r.id=?`).get(id);

  /** A refund needs the payment's own id, which is only listed under the session's invoice. */
  async function findPayment(session, keys) {
    const { invoice } = await call(`/checkout/session/${session.session_id}`, keys) || {};
    // Sources disagree on whether the first page is 1 or 0.
    for (const page of invoice ? [1, 0] : []) {
      const payments = await call(`/payments?limit=20&skip=${page}&checkout_invoice=${encodeURIComponent(invoice)}`, keys)
        .catch((error) => { if (page && error.refused) return []; throw error; });
      const payment = (Array.isArray(payments) ? payments : [])
        .find((item) => succeeded(item) && (session.status === 'mismatch' || Number(item.amount) === session.amount));
      if (payment?.payment_id) return payment;
    }
    throw new HttpError(502, 'لم نجد عملية الدفع لدى ثواني. راجعها في بوابة ثواني.', 'thawani_payment_missing');
  }

  function settleRefund(id, status, { refundId = '', amount } = {}) {
    transaction(db, () => {
      const row = refundRow(id);
      const actual = Number(amount) || row.amount;
      const changed = db.prepare("UPDATE thawani_refunds SET status=?,refund_id=?,amount=?,updated_at=? WHERE id=? AND status='processing'")
        .run(status, String(refundId), actual, getNow().toISOString(), id);
      if (!changed.changes) return;
      if (status === 'failed') {
        alert('لم يكتمل استرداد عبر ثواني ويحتاج إعادة المحاولة', row, row.amount);
        return;
      }
      if (actual !== row.amount) alert('أعادت ثواني مبلغًا يختلف عن المطلوب؛ راجع العملية', row, actual);
      applyRefund({
        kind: row.kind, bookingId: row.booking_id, amount: actual / 1000, reference: String(refundId) || row.payment_id,
        reason: row.reason, actorId: row.created_by, unapplied: row.session_status !== 'paid',
      });
    });
  }

  function settleFrom(id, refund) {
    if (succeeded(refund)) settleRefund(id, 'done', { refundId: refund.refund_id, amount: refund.amount });
    else if (String(refund?.status || '').toLowerCase() === 'failed') settleRefund(id, 'failed', { refundId: refund.refund_id });
  }

  /** Asks Thawani what became of a refund whose answer never arrived. */
  async function checkRefund(row, keys) {
    if (row.sent_at) {
      const refund = refundsOf(await call(`/payments/${encodeURIComponent(row.payment_id)}`, keys)).at(-1);
      if (refund) return settleFrom(row.id, refund);
    }
    if (age(row.sent_at || row.created_at) > REFUND_LOST_MS) settleRefund(row.id, 'failed');
  }

  /** Sends money back to the customer's card. `amount` is in OMR; without it the whole payment is returned. */
  async function refund(sessionId, { amount, reason, actorId }) {
    const keys = requireCredentials();
    const session = db.prepare("SELECT * FROM thawani_sessions WHERE session_id=? AND live=? AND status IN ('paid','late','mismatch')").get(sessionId, mode);
    if (!session) throw new HttpError(404, 'لا توجد دفعة ثواني قابلة للاسترداد.', 'thawani_payment_missing');
    let requested = amount === undefined ? session.amount : Math.round(Number(amount) * 1000);
    if (!(requested > 0) || requested > session.amount) throw new HttpError(400, 'مبلغ الاسترداد غير صالح.', 'invalid_refund_amount');
    if (requested < session.amount && age(session.checked_at) < DAY_MS) {
      throw new HttpError(409, 'الاسترداد الجزئي متاح بعد 24 ساعة من الدفع؛ قبلها تعيد ثواني المبلغ كاملًا.', 'thawani_partial_refund_early');
    }
    const active = db.prepare("SELECT status FROM thawani_refunds WHERE session_id=? AND status<>'failed'").get(sessionId);
    if (active) {
      throw new HttpError(409, active.status === 'done' ? 'سبق استرداد هذه الدفعة.' : 'الاسترداد قيد المعالجة لدى ثواني.', 'refund_in_progress');
    }
    // Claimed before the first request, so a double click or a restart cannot send a second refund.
    const timestamp = getNow().toISOString();
    const id = Number(db.prepare('INSERT INTO thawani_refunds(session_id,amount,reason,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(sessionId, requested, reason, actorId, timestamp, timestamp).lastInsertRowid);
    let payment;
    try {
      payment = await findPayment(session, keys);
      if (session.status === 'mismatch') requested = Number(payment.amount);
      const returned = refundsOf(payment).filter(succeeded).reduce((sum, item) => sum + Number(item.amount), 0)
        || (payment.refunded === true ? Number(payment.amount) : 0);
      if (returned >= requested) {
        settleRefund(id, 'done', { refundId: refundsOf(payment).at(-1)?.refund_id, amount: returned });
        return { status: 'done' };
      }
      if (returned || refundsOf(payment).some((item) => !succeeded(item) && String(item.status).toLowerCase() !== 'failed')) {
        throw new HttpError(409, 'لهذه الدفعة استرداد سابق من بوابة ثواني. أكمله من هناك.', 'thawani_refund_exists');
      }
    } catch (error) {
      db.prepare("DELETE FROM thawani_refunds WHERE id=? AND status='processing' AND sent_at=''").run(id);
      throw error;
    }
    db.prepare('UPDATE thawani_refunds SET payment_id=?,amount=?,sent_at=? WHERE id=?').run(String(payment.payment_id), requested, getNow().toISOString(), id);
    try {
      settleFrom(id, await call('/refunds', keys, {
        payment_id: String(payment.payment_id), amount: requested, reason: reason.slice(0, 250), metadata: { booking_id: session.booking_id },
      }, 30_000));
    } catch (error) {
      if (error.refused && error.thawaniCode !== ALREADY_REFUNDED) {
        db.prepare("UPDATE thawani_refunds SET status='failed',updated_at=? WHERE id=? AND status='processing'").run(getNow().toISOString(), id);
        throw new HttpError(502, 'رفضت ثواني الاسترداد، ولم يتغير الحجز. راجع الدفعة في بوابة ثواني.', 'thawani_refund_rejected');
      }
      if (!['thawani_unreachable', 'thawani_rejected'].includes(error.code)) throw error;
      log(`Thawani refund outcome unknown for ${session.booking_id}; it will be checked again.`);
    }
    const { status } = refundRow(id);
    if (status === 'failed') throw new HttpError(502, 'لم تُكمل ثواني الاسترداد، ولم يتغير الحجز. حاول مجددًا.', 'thawani_refund_rejected');
    return { status };
  }

  const paidSession = (bookingId) => db.prepare("SELECT * FROM thawani_sessions WHERE booking_id=? AND live=? AND status='paid'").get(bookingId, mode);
  const refundOf = (sessionId) => db.prepare('SELECT status FROM thawani_refunds WHERE session_id=? ORDER BY id DESC').get(sessionId)?.status || '';
  const refundInProgress = (bookingId) => Boolean(db.prepare(`SELECT 1 FROM thawani_refunds r JOIN thawani_sessions s ON s.session_id=r.session_id
    WHERE s.booking_id=? AND s.status='paid' AND r.status='processing'`).get(bookingId));

  /** Payments collected through Thawani in the current mode, with the state of their refund, for administrators. */
  const payments = () => db.prepare(`SELECT s.session_id,s.booking_id,s.kind,s.status,s.amount/1000.0 AS amount,s.checked_at AS paid_at,
      COALESCE(r.status,'') AS refund_status,COALESCE(r.amount/1000.0,0) AS refund_amount
    FROM thawani_sessions s LEFT JOIN thawani_refunds r ON r.session_id=s.session_id AND r.status<>'failed'
    WHERE s.live=? AND s.status IN ('paid','late','mismatch') ORDER BY s.checked_at DESC`).all(mode);

  /** Confirms payments whose customer never returned to the site, and refunds whose answer was lost. */
  async function reconcile() {
    if (reconciling) return;
    reconciling = true;
    try {
      db.prepare("UPDATE thawani_sessions SET status='closed' WHERE status='open' AND created_at<?")
        .run(new Date(getNow().getTime() - WATCH_MS).toISOString());
      const sessions = db.prepare("SELECT * FROM thawani_sessions WHERE status='open' AND live=? ORDER BY checked_at LIMIT 20").all(mode);
      const refunds = db.prepare(`SELECT r.*,s.booking_id FROM thawani_refunds r JOIN thawani_sessions s ON s.session_id=r.session_id
        WHERE r.status='processing' AND s.live=? AND r.updated_at<? ORDER BY r.updated_at LIMIT 20`)
        .all(mode, new Date(getNow().getTime() - MINUTE_MS).toISOString());
      if (!sessions.length && !refunds.length) return;
      const keys = requireCredentials();
      for (const session of sessions) {
        try {
          await check(session, keys);
        } catch (error) {
          // Move it back in the queue so one bad session cannot starve the others.
          db.prepare('UPDATE thawani_sessions SET checked_at=? WHERE session_id=?').run(getNow().toISOString(), session.session_id);
          log(`Thawani check failed for ${session.booking_id}: ${error.code || error.message}`);
        }
      }
      for (const row of refunds) {
        db.prepare('UPDATE thawani_refunds SET updated_at=? WHERE id=?').run(getNow().toISOString(), row.id);
        try {
          await checkRefund(row, keys);
        } catch (error) {
          log(`Thawani refund check failed for ${row.booking_id}: ${error.code || error.message}`);
        }
      }
    } catch (error) {
      log(`Thawani reconciliation skipped: ${error.code || error.message}`);
    } finally {
      reconciling = false;
    }
  }

  /** A customer on the payment page keeps the booking for a short while past its deadline. */
  const holds = (bookingId) => starting.has(bookingId) || openSessions(bookingId).some((session) => age(session.created_at) < HOLD_MS);
  const testConnection = async () => { await call('/checkout/session?limit=1&skip=0', requireCredentials()); };

  return { start, verify, reconcile, holds, testConnection, refund, paidSession, refundOf, refundInProgress, payments };
}
