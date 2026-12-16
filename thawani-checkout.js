// Thawani's test environment. Real charges need a merchant account and a verified end-to-end run first.
const THAWANI_ORIGIN = 'https://uatcheckout.thawani.om';
const MINUTE_MS = 60_000;
const REUSE_MS = 20 * MINUTE_MS;
const HOLD_MS = 30 * MINUTE_MS;
const WATCH_MS = 48 * 60 * MINUTE_MS;
const SESSION_ID = /^[A-Za-z0-9_-]{8,200}$/;

export function ensureThawaniCheckoutSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS thawani_sessions (
    session_id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    checked_at TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS thawani_sessions_open ON thawani_sessions(checked_at) WHERE status='open';
  CREATE INDEX IF NOT EXISTS thawani_sessions_booking ON thawani_sessions(booking_id);`);
}

/** Hosted checkout for venue bookings. Only Thawani's own answer confirms a payment, never the browser's return. */
export function createThawaniCheckout({
  db, getNow, credentials, fetchImpl, transaction, confirmPayment, notifyAdmins, audit, log, HttpError,
}) {
  const starting = new Set();
  let reconciling = false;

  async function call(path, keys, body) {
    let response;
    try {
      response = await fetchImpl(`${THAWANI_ORIGIN}/api/v1${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'thawani-api-key': keys.secretKey },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new HttpError(502, 'تعذر الاتصال بخدمة ثواني. حاول مرة أخرى.', 'thawani_unreachable');
    }
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) {
      throw new HttpError(502, 'رفضت خدمة ثواني الطلب. حاول لاحقًا أو تواصل مع الإدارة.', 'thawani_rejected');
    }
    return result.data;
  }

  function requireCredentials() {
    const keys = credentials();
    if (!keys) throw new HttpError(409, 'احفظ مفاتيح ثواني التجريبية أولًا.', 'thawani_not_configured');
    return keys;
  }

  const age = (session) => getNow().getTime() - Date.parse(session.created_at);
  const payUrl = (sessionId, keys) => `${THAWANI_ORIGIN}/pay/${sessionId}?key=${encodeURIComponent(keys.publicKey)}`;
  const openSessions = (bookingId) => db.prepare("SELECT * FROM thawani_sessions WHERE booking_id=? AND status='open' ORDER BY created_at DESC").all(bookingId);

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
    const alert = (title) => {
      notifyAdmins(db, title, `${session.booking_id} · ${session.amount / 1000} OMR · ${session.session_id}`, '', { email: true });
      audit(db, null, `${title}: ${session.booking_id}`);
    };
    return transaction(db, () => {
      if (data.client_reference_id !== session.booking_id || Number(data.total_amount) !== session.amount) {
        if (settle('mismatch')) alert('دفعة ثواني لا تطابق الحجز وتحتاج مراجعة');
        return 'closed';
      }
      const booking = db.prepare('SELECT status,payment_status FROM bookings WHERE id=?').get(session.booking_id);
      const payable = booking?.status === 'awaiting_payment' && booking.payment_status === 'unpaid';
      if (settle(payable ? 'paid' : 'late')) {
        if (payable) confirmPayment(session.booking_id, session.session_id);
        else alert('وصلت دفعة ثواني لحجز لم يعد ينتظر الدفع؛ راجع إرجاعها');
      }
      const current = db.prepare('SELECT payment_status FROM bookings WHERE id=?').get(session.booking_id);
      return current?.payment_status === 'paid' ? 'paid' : 'closed';
    });
  }

  async function verify(bookingId) {
    const sessions = openSessions(bookingId);
    if (sessions.length) {
      const keys = requireCredentials();
      for (const session of sessions) if (await check(session, keys) === 'paid') return true;
    }
    return db.prepare('SELECT payment_status FROM bookings WHERE id=?').get(bookingId)?.payment_status === 'paid';
  }

  async function start(booking, origin) {
    if (booking.currency !== 'OMR') throw new HttpError(409, 'الدفع عبر ثواني متاح بالريال العُماني فقط.', 'thawani_currency');
    if (starting.has(booking.id)) throw new HttpError(409, 'يجري تجهيز صفحة الدفع. انتظر لحظات.', 'thawani_in_progress');
    starting.add(booking.id);
    try {
      const keys = requireCredentials();
      if (await verify(booking.id)) return { paid: true };
      const reusable = openSessions(booking.id).find((session) => age(session) < REUSE_MS);
      if (reusable) return { url: payUrl(reusable.session_id, keys) };
      const amount = Math.round(Number(booking.total) * 1000);
      const returnUrl = `${origin}/?payment=${encodeURIComponent(booking.id)}`;
      const data = await call('/checkout/session', keys, {
        client_reference_id: booking.id,
        mode: 'payment',
        products: [{ name: `Ons booking ${booking.id}`.slice(0, 40), quantity: 1, unit_amount: amount }],
        success_url: returnUrl,
        cancel_url: returnUrl,
        metadata: { booking_id: booking.id },
      });
      if (!SESSION_ID.test(data?.session_id || '')) throw new HttpError(502, 'لم تُنشئ ثواني صفحة دفع صالحة.', 'thawani_rejected');
      db.prepare('INSERT INTO thawani_sessions(session_id,booking_id,amount,created_at) VALUES(?,?,?,?)')
        .run(data.session_id, booking.id, amount, getNow().toISOString());
      return { url: payUrl(data.session_id, keys) };
    } finally {
      starting.delete(booking.id);
    }
  }

  /** Confirms payments whose customer never returned to the site. */
  async function reconcile() {
    if (reconciling) return;
    reconciling = true;
    try {
      db.prepare("UPDATE thawani_sessions SET status='closed' WHERE status='open' AND created_at<?")
        .run(new Date(getNow().getTime() - WATCH_MS).toISOString());
      const sessions = db.prepare("SELECT * FROM thawani_sessions WHERE status='open' ORDER BY checked_at LIMIT 20").all();
      if (!sessions.length) return;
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
    } catch (error) {
      log(`Thawani reconciliation skipped: ${error.code || error.message}`);
    } finally {
      reconciling = false;
    }
  }

  /** A customer on the payment page keeps the booking for a short while past its deadline. */
  const holds = (bookingId) => starting.has(bookingId) || openSessions(bookingId).some((session) => age(session) < HOLD_MS);
  const testConnection = async () => { await call('/checkout/session?limit=1&skip=0', requireCredentials()); };

  return { start, verify, reconcile, holds, testConnection };
}
