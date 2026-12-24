import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * OMPAY (TruePay) card payments on OMPAY's hosted page, with the same shape as the Thawani checkout so the rest of
 * the server can use either. Only OMPAY's own status inquiry confirms a payment or a refund, never the browser's
 * return or a webhook's body: a webhook only tells us which transaction to ask about.
 *
 * - The owner's or provider's share can be split to their own OMPAY settlement account when the payment is made.
 * - A refund goes back to the card through OMPAY. A deposit is held in the platform account and is returned by
 *   bank transfer, so the deposit part of a refund is recorded with the transfer reference instead.
 */

const API_ORIGINS = { sandbox: 'https://api.sandbox.truepay.ompay.om', live: 'https://api.truepay.ompay.om' };
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
// OMPAY closes a hosted payment left unpaid for six minutes, so a page is reused only within five.
const REUSE_MS = 5 * MINUTE_MS;
const HOLD_MS = 30 * MINUTE_MS;
const WATCH_MS = 2 * DAY_MS;
const REFUND_LOST_MS = 30 * MINUTE_MS;
const SIGNATURE_AGE_S = 5 * 60;
const TRANSACTION_ID = /^[A-Za-z0-9_-]{8,100}$/;
export const SETTLEMENT_ID = /^sba_[A-Za-z0-9]{6,80}$/;
const TABLES = { venue: 'bookings', service: 'service_bookings', package: 'package_orders' };
const RETURN_PARAMETERS = { venue: 'payment', service: 'service_payment', package: 'package_payment' };

export function ensureOmpayCheckoutSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS ompay_transactions (
    transaction_id TEXT PRIMARY KEY,
    reference TEXT NOT NULL UNIQUE,
    booking_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'venue',
    amount INTEGER NOT NULL,
    split_account TEXT NOT NULL DEFAULT '',
    split_amount INTEGER NOT NULL DEFAULT 0,
    redirect_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    live INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    checked_at TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS ompay_transactions_open ON ompay_transactions(checked_at) WHERE status='open';
  CREATE INDEX IF NOT EXISTS ompay_transactions_booking ON ompay_transactions(booking_id);
  CREATE TABLE IF NOT EXISTS ompay_refunds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id TEXT NOT NULL REFERENCES ompay_transactions(transaction_id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    card_amount INTEGER NOT NULL DEFAULT 0,
    transfer_amount INTEGER NOT NULL DEFAULT 0,
    transfer_reference TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','done','failed')),
    refund_transaction_id TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL,
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ompay_refunds_single ON ompay_refunds(transaction_id) WHERE status<>'failed';
  -- The OMPAY settlement account a venue's or a provider's share is paid into.
  CREATE TABLE IF NOT EXISTS ompay_payees (
    kind TEXT NOT NULL CHECK (kind IN ('venue','provider')),
    subject_id TEXT NOT NULL,
    settlement_id TEXT NOT NULL,
    updated_by TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (kind, subject_id)
  );`);
}

const baisa = (omr) => Math.round(Number(omr) * 1000);
const omr = (amount) => Number((amount / 1000).toFixed(3));
const muscatDay = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat' }).format(date);

export function createOmpayCheckout({
  db, getNow, live = false, credentials, fetchImpl, transaction, confirmPayment, applyRefund, notifyAdmins, audit, log, HttpError,
  splitFor = () => null,
}) {
  const origin = API_ORIGINS[live ? 'live' : 'sandbox'];
  const mode = live ? 1 : 0;
  const starting = new Set();
  let reconciling = false;

  async function call(path, keys, body, { method = body ? 'POST' : 'GET', timeout = 15_000 } = {}) {
    let response;
    try {
      response = await fetchImpl(`${origin}/api/v1${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'OMPAY-API-Key': keys.publicKey, 'OMPAY-API-Secret': keys.secretKey },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      const error = new HttpError(502, 'تعذر الاتصال ببوابة OMPAY. حاول مرة أخرى.', 'ompay_unreachable');
      error.unknown = true;
      throw error;
    }
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) {
      // OMPAY's own code and message say why; they carry no card or key data.
      const code = String(result?.error || '').slice(0, 60);
      const reason = String(result?.message || result?.data?.error_message || '').replace(/\s+/g, ' ').slice(0, 300);
      log(`OMPAY refused ${method} ${path.split('?')[0]}: HTTP ${response.status}${code ? `, ${code}` : ''}${reason ? `, ${reason}` : ''}`);
      const error = new HttpError(502, code === 'MERCHANT_CAPABILITY_DISABLED'
        ? 'هذه الخدمة غير مفعّلة في حساب OMPAY. اطلب من OMPAY تفعيلها.'
        : 'رفضت بوابة OMPAY الطلب. حاول لاحقًا أو تواصل مع الإدارة.', 'ompay_rejected');
      // A clear 4xx refusal means nothing happened; a server error or unreadable answer leaves the outcome unknown.
      error.refused = response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429;
      error.unknown = !error.refused;
      error.ompayCode = code;
      throw error;
    }
    return result.data;
  }

  function requireCredentials() {
    const keys = credentials();
    if (!keys) throw new HttpError(409, 'احفظ مفاتيح OMPAY أولًا.', 'ompay_not_configured');
    return keys;
  }

  const age = (timestamp) => getNow().getTime() - Date.parse(timestamp);
  const openTransactions = (bookingId) => db.prepare("SELECT * FROM ompay_transactions WHERE booking_id=? AND status='open' AND live=? ORDER BY created_at DESC").all(bookingId, mode);
  const paymentState = (row) => db.prepare(`SELECT status,payment_status FROM ${TABLES[row.kind]} WHERE id=?`).get(row.booking_id);

  function alert(title, row, amount = row.amount) {
    notifyAdmins(db, title, `${row.booking_id} · ${amount / 1000} OMR · OMPAY ${row.transaction_id}`, '', { email: true });
    audit(db, null, `${title}: ${row.booking_id}`);
  }

  /** Asks OMPAY for the transaction's status and applies it. Returns 'paid', 'open' or 'closed'. */
  async function check(row, keys) {
    const data = await call('/transactions/inquiry', keys, { transaction_id: row.transaction_id });
    const timestamp = getNow().toISOString();
    const status = String(data?.status || '').toUpperCase();
    const settle = (next) => db.prepare("UPDATE ompay_transactions SET status=?,checked_at=? WHERE transaction_id=? AND status IN ('open','closed')")
      .run(next, timestamp, row.transaction_id).changes > 0;
    if (status === 'FAILED') {
      // A payment the bank never answered can still be confirmed later; a webhook then brings it back here.
      settle('closed');
      return 'closed';
    }
    if (status !== 'SUCCESSFUL') {
      db.prepare('UPDATE ompay_transactions SET checked_at=? WHERE transaction_id=?').run(timestamp, row.transaction_id);
      return 'open';
    }
    return transaction(db, () => {
      if (data.reference_number !== row.reference || baisa(data.amount) !== row.amount || String(data.currency || 'OMR') !== 'OMR') {
        if (settle('mismatch')) alert('دفعة OMPAY لا تطابق الحجز وتحتاج مراجعة', row);
        return 'closed';
      }
      const booking = paymentState(row);
      const payable = booking?.status === 'awaiting_payment' && booking.payment_status === 'unpaid';
      if (settle(payable ? 'paid' : 'late')) {
        if (payable) confirmPayment(row.kind, row.booking_id, row.transaction_id);
        else alert('وصلت دفعة OMPAY لحجز لم يعد ينتظر الدفع؛ راجع إرجاعها', row);
      }
      return paymentState(row)?.payment_status === 'paid' ? 'paid' : 'closed';
    });
  }

  async function verify(kind, bookingId) {
    const rows = openTransactions(bookingId);
    if (rows.length) {
      const keys = requireCredentials();
      for (const row of rows) if (await check(row, keys) === 'paid') return true;
    }
    return paymentState({ kind, booking_id: bookingId })?.payment_status === 'paid';
  }

  async function start({ kind, id, total, currency }, siteOrigin) {
    if (currency !== 'OMR') throw new HttpError(409, 'الدفع عبر OMPAY متاح بالريال العُماني فقط.', 'ompay_currency');
    if (starting.has(id)) throw new HttpError(409, 'يجري تجهيز صفحة الدفع. انتظر لحظات.', 'ompay_in_progress');
    starting.add(id);
    try {
      const keys = requireCredentials();
      if (await verify(kind, id)) return { paid: true };
      const reusable = openTransactions(id).find((row) => row.redirect_url && age(row.created_at) < REUSE_MS);
      if (reusable) return { url: reusable.redirect_url };
      const amount = baisa(total);
      // Each attempt needs its own reference: OMPAY refuses a reference it has seen before.
      const reference = `${id}-${randomBytes(3).toString('hex')}`.slice(0, 60);
      const share = splitFor(kind, id, amount / 1000);
      const split = share && SETTLEMENT_ID.test(share.account) && baisa(share.amount) > 0 && baisa(share.amount) < amount
        ? { account: share.account, amount: baisa(share.amount) } : null;
      const data = await call('/transactions/bank-hosted', keys, {
        amount: omr(amount),
        currency: 'OMR',
        return_url: `${siteOrigin}/?${RETURN_PARAMETERS[kind]}=${encodeURIComponent(id)}`,
        reference_number: reference,
        additional_data: { booking_id: id, kind },
        ...(split ? { split: [{ settlement_bank_identifier: split.account, amount: omr(split.amount) }] } : {}),
      });
      const url = String(data?.redirect_url || '');
      if (!TRANSACTION_ID.test(data?.transaction_id || '') || !url.startsWith(`${origin}/`)) {
        throw new HttpError(502, 'لم تُنشئ OMPAY صفحة دفع صالحة.', 'ompay_rejected');
      }
      db.prepare(`INSERT INTO ompay_transactions(transaction_id,reference,booking_id,kind,amount,split_account,split_amount,redirect_url,created_at,live)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).run(data.transaction_id, reference, id, kind, amount, split?.account || '', split?.amount || 0, url, getNow().toISOString(), mode);
      return { url };
    } finally {
      starting.delete(id);
    }
  }

  // ---------- refunds ----------

  const refundRow = (id) => db.prepare(`SELECT r.*,t.booking_id,t.kind,t.status AS payment_state,t.amount AS paid_amount
    FROM ompay_refunds r JOIN ompay_transactions t ON t.transaction_id=r.transaction_id WHERE r.id=?`).get(id);

  function settleRefund(id, status, refundTransactionId = '') {
    transaction(db, () => {
      const row = refundRow(id);
      const changed = db.prepare("UPDATE ompay_refunds SET status=?,refund_transaction_id=CASE WHEN ?<>'' THEN ? ELSE refund_transaction_id END,updated_at=? WHERE id=? AND status='processing'")
        .run(status, String(refundTransactionId), String(refundTransactionId), getNow().toISOString(), id);
      if (!changed.changes) return;
      if (status === 'failed') {
        alert('لم يكتمل إرجاع مبلغ إلى البطاقة عبر OMPAY ويحتاج مراجعة', row, row.card_amount);
        return;
      }
      const references = [refundTransactionId || row.refund_transaction_id ? `OMPAY ${refundTransactionId || row.refund_transaction_id}` : '', row.transfer_reference].filter(Boolean);
      applyRefund({
        kind: row.kind, bookingId: row.booking_id, amount: row.amount / 1000, reference: references.join(' · ').slice(0, 200),
        reason: row.reason, actorId: row.created_by, unapplied: row.payment_state !== 'paid',
        toCard: row.card_amount / 1000, byTransfer: row.transfer_amount / 1000,
      });
    });
  }

  /**
   * Returns money for a payment: `amount` (OMR, default all of it) of which `deposit` is the part held as a
   * deposit. The deposit part is returned by bank transfer and needs its reference; the rest goes back to the card.
   */
  async function refund(transactionId, { amount, deposit = 0, reason, actorId, reference }) {
    const row = db.prepare("SELECT * FROM ompay_transactions WHERE transaction_id=? AND live=? AND status IN ('paid','late','mismatch')").get(transactionId, mode);
    if (!row) throw new HttpError(404, 'لا توجد دفعة OMPAY قابلة للاسترداد.', 'ompay_payment_missing');
    const requested = amount === undefined ? row.amount : baisa(amount);
    if (!(requested > 0) || requested > row.amount) throw new HttpError(400, 'مبلغ الاسترداد غير صالح.', 'invalid_refund_amount');
    const transferAmount = Math.min(requested, Math.max(0, baisa(deposit)));
    const cardAmount = requested - transferAmount;
    const transferReference = String(reference ?? '').trim();
    if (transferAmount && (transferReference.length < 2 || transferReference.length > 100)) {
      throw new HttpError(400, `اكتب مرجع التحويل البنكي لمبلغ التأمين (${transferAmount / 1000} OMR).`, 'refund_reference_required');
    }
    const active = db.prepare("SELECT status FROM ompay_refunds WHERE transaction_id=? AND status<>'failed'").get(transactionId);
    if (active) throw new HttpError(409, active.status === 'done' ? 'سبق استرداد هذه الدفعة.' : 'الاسترداد قيد المعالجة لدى OMPAY.', 'refund_in_progress');
    const keys = cardAmount ? requireCredentials() : null;
    const timestamp = getNow().toISOString();
    const id = Number(db.prepare(`INSERT INTO ompay_refunds(transaction_id,amount,card_amount,transfer_amount,transfer_reference,reason,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(transactionId, requested, cardAmount, transferAmount, transferAmount ? transferReference : '',
      String(reason || '').slice(0, 500), actorId, timestamp, timestamp).lastInsertRowid);
    if (!cardAmount) {
      settleRefund(id, 'done');
      return { status: 'done' };
    }
    // On the day of the payment some banks only accept a void of the whole amount.
    const sameDay = muscatDay(new Date(row.checked_at || row.created_at)) === muscatDay(getNow());
    const reverse = sameDay && cardAmount === row.amount;
    try {
      const data = await call(`/transactions/${encodeURIComponent(transactionId)}/${reverse ? 'reverse' : 'refund'}`, keys,
        reverse ? { reason: 'CUSTOMER_REQUEST' } : { amount: omr(cardAmount) });
      const refundId = String(data?.refund_transaction_id || data?.reversal_transaction_id || data?.transaction_id || '').slice(0, 100);
      const state = String(data?.refund_status || data?.reversal_status || data?.status || '').toUpperCase();
      if (data?.refunded === true || data?.reversed === true || state === 'SUCCESSFUL') {
        settleRefund(id, 'done', refundId);
        return { status: 'done' };
      }
      if (state === 'FAILED') {
        settleRefund(id, 'failed', refundId);
        throw new HttpError(502, 'رفض البنك إرجاع المبلغ إلى البطاقة. راجع OMPAY ثم أعد المحاولة.', 'ompay_refund_failed');
      }
      db.prepare('UPDATE ompay_refunds SET refund_transaction_id=?,updated_at=? WHERE id=?').run(refundId, getNow().toISOString(), id);
      return { status: 'processing' };
    } catch (error) {
      if (error.refused) {
        settleRefund(id, 'failed');
        throw new HttpError(502, 'رفضت OMPAY إرجاع المبلغ إلى البطاقة، ولم يُخصم شيء. راجع حساب OMPAY ثم أعد المحاولة.', 'ompay_refund_failed');
      }
      if (error.unknown) return { status: 'processing' };
      throw error;
    }
  }

  /** Asks OMPAY what became of a refund whose answer never arrived. */
  async function checkRefund(row, keys) {
    if (row.refund_transaction_id) {
      const data = await call(`/transactions/${encodeURIComponent(row.refund_transaction_id)}`, keys);
      const state = String(data?.status || '').toUpperCase();
      if (state === 'SUCCESSFUL') return settleRefund(row.id, 'done', row.refund_transaction_id);
      if (state === 'FAILED') return settleRefund(row.id, 'failed', row.refund_transaction_id);
    } else {
      const data = await call(`/transactions/${encodeURIComponent(row.transaction_id)}`, keys);
      const items = Array.isArray(data?.refund_summary?.refunds) ? data.refund_summary.refunds : [];
      const found = items.find((item) => baisa(item.amount) === row.card_amount && Date.parse(item.created_at || 0) >= Date.parse(row.created_at) - MINUTE_MS);
      if (found) {
        const state = String(found.status || '').toUpperCase();
        const refundId = String(found.transaction_id || found.id || '');
        if (state === 'SUCCESSFUL') return settleRefund(row.id, 'done', refundId);
        if (state === 'FAILED') return settleRefund(row.id, 'failed', refundId);
        db.prepare('UPDATE ompay_refunds SET refund_transaction_id=? WHERE id=?').run(refundId, row.id);
        return undefined;
      }
    }
    if (age(row.created_at) > REFUND_LOST_MS) settleRefund(row.id, 'failed');
    return undefined;
  }

  const paidSession = (bookingId) => {
    const row = db.prepare("SELECT * FROM ompay_transactions WHERE booking_id=? AND live=? AND status='paid'").get(bookingId, mode);
    return row ? { ...row, session_id: row.transaction_id, gateway: 'ompay' } : undefined;
  };
  const owns = (transactionId) => Boolean(db.prepare('SELECT 1 FROM ompay_transactions WHERE transaction_id=?').get(transactionId));
  const refundOf = (transactionId) => db.prepare('SELECT status FROM ompay_refunds WHERE transaction_id=? ORDER BY id DESC').get(transactionId)?.status || '';
  const refundInProgress = (bookingId) => Boolean(db.prepare(`SELECT 1 FROM ompay_refunds r JOIN ompay_transactions t ON t.transaction_id=r.transaction_id
    WHERE t.booking_id=? AND t.status='paid' AND r.status='processing'`).get(bookingId));

  /** Payments collected through OMPAY in the current mode, with the state of their refund, for administrators. */
  const payments = () => db.prepare(`SELECT t.transaction_id AS session_id,t.booking_id,t.kind,t.status,t.amount/1000.0 AS amount,t.checked_at AS paid_at,
      t.split_amount/1000.0 AS split_amount,'ompay' AS gateway,
      COALESCE(r.status,'') AS refund_status,COALESCE(r.amount/1000.0,0) AS refund_amount
    FROM ompay_transactions t LEFT JOIN ompay_refunds r ON r.transaction_id=t.transaction_id AND r.status<>'failed'
    WHERE t.live=? AND t.status IN ('paid','late','mismatch') ORDER BY t.checked_at DESC`).all(mode);

  /** Confirms payments whose customer never returned to the site, and refunds whose answer was lost. */
  async function reconcile() {
    if (reconciling) return;
    reconciling = true;
    try {
      db.prepare("UPDATE ompay_transactions SET status='closed' WHERE status='open' AND created_at<?")
        .run(new Date(getNow().getTime() - WATCH_MS).toISOString());
      const rows = db.prepare("SELECT * FROM ompay_transactions WHERE status='open' AND live=? AND created_at<? ORDER BY checked_at LIMIT 20")
        .all(mode, new Date(getNow().getTime() - MINUTE_MS).toISOString());
      const refunds = db.prepare(`SELECT r.*,t.booking_id FROM ompay_refunds r JOIN ompay_transactions t ON t.transaction_id=r.transaction_id
        WHERE r.status='processing' AND t.live=? AND r.updated_at<? ORDER BY r.updated_at LIMIT 20`)
        .all(mode, new Date(getNow().getTime() - MINUTE_MS).toISOString());
      if (!rows.length && !refunds.length) return;
      const keys = requireCredentials();
      for (const row of rows) {
        try {
          await check(row, keys);
        } catch (error) {
          db.prepare('UPDATE ompay_transactions SET checked_at=? WHERE transaction_id=?').run(getNow().toISOString(), row.transaction_id);
          log(`OMPAY check failed for ${row.booking_id}: ${error.code || error.message}`);
        }
      }
      for (const row of refunds) {
        db.prepare('UPDATE ompay_refunds SET updated_at=? WHERE id=?').run(getNow().toISOString(), row.id);
        try {
          await checkRefund(row, keys);
        } catch (error) {
          log(`OMPAY refund check failed for ${row.booking_id}: ${error.code || error.message}`);
        }
      }
    } catch (error) {
      log(`OMPAY reconciliation skipped: ${error.code || error.message}`);
    } finally {
      reconciling = false;
    }
  }

  /**
   * A webhook from OMPAY. Its signature is checked with our key and secret, then the transaction it names is
   * looked up with OMPAY directly; the body itself is never trusted. Returns false when the signature is wrong.
   */
  async function webhook(raw, headers) {
    const keys = credentials();
    if (!keys) return false;
    const parts = Object.fromEntries(String(headers['ompay-signature'] || '').split(',').map((part) => part.trim().split('=')));
    const t = String(parts.t || '');
    const fresh = /^\d{1,12}$/.test(t) && Math.abs(getNow().getTime() / 1000 - Number(t)) <= SIGNATURE_AGE_S;
    const expected = createHmac('sha256', keys.secretKey).update(`${t}.${keys.publicKey}.${raw}`).digest('hex');
    const given = Buffer.from(String(parts.v1 || ''));
    if (!fresh || given.length !== expected.length || !timingSafeEqual(given, Buffer.from(expected))) return false;
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      return true;
    }
    const type = String(event?.type || '');
    const transactionId = String(event?.data?.transaction_id || '');
    const original = String(event?.data?.original_transaction_id || '');
    try {
      if (type.startsWith('payment.') && TRANSACTION_ID.test(transactionId)) {
        const row = db.prepare("SELECT * FROM ompay_transactions WHERE transaction_id=? AND live=? AND status IN ('open','closed')").get(transactionId, mode);
        if (row) await check(row, keys);
      } else if ((type.startsWith('refund.') || type.startsWith('reversal.')) && TRANSACTION_ID.test(original)) {
        const row = db.prepare(`SELECT r.* FROM ompay_refunds r JOIN ompay_transactions t ON t.transaction_id=r.transaction_id
          WHERE r.transaction_id=? AND r.status='processing' AND t.live=?`).get(original, mode);
        if (row) {
          if (!row.refund_transaction_id && TRANSACTION_ID.test(transactionId)) {
            db.prepare('UPDATE ompay_refunds SET refund_transaction_id=? WHERE id=?').run(transactionId, row.id);
            row.refund_transaction_id = transactionId;
          }
          await checkRefund(row, keys);
        }
      }
    } catch (error) {
      // OMPAY retries a webhook that is not answered with 2xx, and reconciliation catches up anyway.
      log(`OMPAY webhook ${type} not applied yet: ${error.code || error.message}`);
    }
    return true;
  }

  /** A customer on the payment page keeps the booking for a short while past its deadline. */
  const holds = (bookingId) => starting.has(bookingId) || openTransactions(bookingId).some((row) => age(row.created_at) < HOLD_MS);
  const testConnection = async () => { await call('/transactions?limit=1', requireCredentials()); };
  /** Points OMPAY's webhooks at this site. */
  const registerWebhook = async (url) => call('/webhooks', requireCredentials(), { url, enabled: true }, { method: 'PUT' });

  return {
    gateway: 'ompay', start, verify, reconcile, holds, testConnection, registerWebhook, refund, paidSession, owns, refundOf, refundInProgress, payments, webhook,
  };
}
