// Waiting lists for taken dates: a customer asks to hear when a venue's date frees up, and everyone
// waiting is told at once when it does (a rejected, cancelled or expired booking, or an owner opening
// the date). The first to book gets it; the others go back to waiting if it is taken again.
import { randomBytes } from 'node:crypto';

const ACTIVE_LIMIT = 20;

export function ensureWaitlistSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS venue_waitlist (
    id TEXT PRIMARY KEY,
    venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('waiting','notified','booked','cancelled','expired')),
    created_at TEXT NOT NULL,
    notified_at TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE(venue_id, customer_id, date)
  );
  CREATE INDEX IF NOT EXISTS venue_waitlist_open ON venue_waitlist(status, date);`);
}

/**
 * isAvailable(venueId, date) says whether the venue can be booked that day now; todayFor(venueId) is the
 * venue's date in its market's time zone.
 */
export function createWaitlist({ db, getNow, transaction, notify, audit, HttpError, isAvailable, todayFor }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };
  const now = () => getNow().toISOString();
  const select = `SELECT w.id,w.venue_id,v.name AS venue,w.date,w.status,w.created_at,w.notified_at FROM venue_waitlist w
    JOIN venues v ON v.id=w.venue_id`;

  /** The customer's open entries, for the bootstrap and their bookings page. */
  function listFor(customerId) {
    return db.prepare(`${select} WHERE w.customer_id=? AND w.status IN ('waiting','notified') ORDER BY w.date,w.created_at`).all(customerId);
  }

  /** How many customers wait for each of the venue's coming dates. */
  function demand(venueId, from) {
    return db.prepare(`SELECT date,COUNT(*) AS waiting FROM venue_waitlist WHERE venue_id=? AND date>=?
      AND status IN ('waiting','notified') GROUP BY date ORDER BY waiting DESC,date LIMIT 20`).all(venueId, from);
  }

  /** Tells waiting customers about freed dates, and closes entries that were booked or whose day has passed. */
  function run() {
    const open = db.prepare(`SELECT w.*,v.name AS venue,v.status AS venue_status FROM venue_waitlist w JOIN venues v ON v.id=w.venue_id
      WHERE w.status IN ('waiting','notified')`).all();
    for (const entry of open) {
      transaction(db, () => {
        const current = db.prepare('SELECT status FROM venue_waitlist WHERE id=?').get(entry.id);
        if (!current || !['waiting', 'notified'].includes(current.status)) return;
        const set = (status, extra = '') => db.prepare(`UPDATE venue_waitlist SET status=?,updated_at=?${extra} WHERE id=?`)
          .run(status, now(), ...(extra ? [now()] : []), entry.id);
        if (entry.date <= todayFor(entry.venue_id) || entry.venue_status !== 'active') return set('expired');
        const booked = db.prepare(`SELECT 1 FROM bookings WHERE venue_id=? AND customer_id=? AND date=?
          AND status IN ('pending','awaiting_payment','confirmed')`).get(entry.venue_id, entry.customer_id, entry.date);
        if (booked) return set('booked');
        const available = isAvailable(entry.venue_id, entry.date);
        if (current.status === 'waiting' && available) {
          set('notified', ',notified_at=?');
          notify(db, entry.customer_id, 'توفر التاريخ الذي تنتظره', `${entry.venue} · ${entry.date} · احجزه الآن قبل غيرك`, '', { email: true, whatsapp: true });
        } else if (current.status === 'notified' && !available) {
          // Someone else took it first: keep waiting for the next time it frees up.
          set('waiting');
        }
      });
    }
  }

  /** Handles the waiting-list routes; returns the response, or undefined when the route is not ours. */
  async function handle({ method, pathname, user, readBody }) {
    if (method === 'GET' && pathname === '/api/customer/waitlist') {
      failIf(user?.role !== 'customer' || user.is_guest, 403, 'قائمة الانتظار للعملاء المسجلين.', 'forbidden');
      return { status: 200, body: { waitlist: listFor(user.id) } };
    }
    const join = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/waitlist$/);
    if (method === 'POST' && join) {
      failIf(user?.role !== 'customer', 403, 'قائمة الانتظار للعملاء.', 'forbidden');
      failIf(user.is_guest, 403, 'سجّل الدخول أو أنشئ حسابًا لتنضم إلى قائمة الانتظار.', 'registration_required');
      const venue = db.prepare("SELECT id,name,owner_id FROM venues WHERE id=? AND status='active'").get(join[1]);
      failIf(!venue, 404, 'القاعة غير متاحة.', 'not_found');
      failIf(venue.owner_id === user.id, 403, 'لا يمكنك انتظار موعد في قاعتك.', 'own_venue');
      const { date } = await readBody();
      failIf(typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= todayFor(venue.id), 400, 'اختر تاريخًا مستقبليًا.', 'invalid_date');
      failIf(isAvailable(venue.id, date), 409, 'هذا التاريخ متاح الآن، فاحجزه مباشرة.', 'date_available');
      const entry = transaction(db, () => {
        const existing = db.prepare('SELECT id,status FROM venue_waitlist WHERE venue_id=? AND customer_id=? AND date=?').get(venue.id, user.id, date);
        if (existing && ['waiting', 'notified'].includes(existing.status)) return existing.id;
        const active = db.prepare("SELECT COUNT(*) AS n FROM venue_waitlist WHERE customer_id=? AND status IN ('waiting','notified')").get(user.id).n;
        failIf(active >= ACTIVE_LIMIT, 409, `يمكنك انتظار ${ACTIVE_LIMIT} موعدًا كحد أقصى. ألغِ موعدًا لا تحتاجه.`, 'waitlist_limit');
        if (existing) {
          db.prepare("UPDATE venue_waitlist SET status='waiting',notified_at=NULL,created_at=?,updated_at=? WHERE id=?").run(now(), now(), existing.id);
          return existing.id;
        }
        const id = `WL-${randomBytes(6).toString('hex')}`;
        db.prepare("INSERT INTO venue_waitlist(id,venue_id,customer_id,date,status,created_at,updated_at) VALUES(?,?,?,?,'waiting',?,?)")
          .run(id, venue.id, user.id, date, now(), now());
        audit(db, user.id, `انتظار تاريخ ${date} في قاعة «${venue.name}»`);
        return id;
      });
      return { status: 201, body: { entry: db.prepare(`${select} WHERE w.id=?`).get(entry), waitlist: listFor(user.id) } };
    }
    const leave = pathname.match(/^\/api\/waitlist\/([A-Za-z0-9_-]+)$/);
    if (method === 'DELETE' && leave) {
      failIf(user?.role !== 'customer', 403, 'قائمة الانتظار للعملاء.', 'forbidden');
      const entry = db.prepare('SELECT id FROM venue_waitlist WHERE id=? AND customer_id=?').get(leave[1], user.id);
      failIf(!entry, 404, 'لم يُعثر على الموعد في قائمة انتظارك.', 'not_found');
      db.prepare("UPDATE venue_waitlist SET status='cancelled',updated_at=? WHERE id=?").run(now(), entry.id);
      return { status: 200, body: { waitlist: listFor(user.id) } };
    }
    return undefined;
  }

  return { handle, run, listFor, demand };
}
