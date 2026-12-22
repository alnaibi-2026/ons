import { randomUUID } from 'node:crypto';

const HOUR_MS = 60 * 60 * 1000;
const RETRY_MINUTES = [1, 5, 30, 120];
const SEND_TIMEOUT_MS = 30_000;
const REMINDER_HOUR = '09';
/** After an event, owners may object to the deposit and customers to the booking for this long. */
export const SETTLEMENT_HOURS = 48;
const LAST_CALL_HOURS = 24;
const DISPUTE_COLUMNS = [['dispute_status', "TEXT NOT NULL DEFAULT ''"], ['dispute_reason', "TEXT NOT NULL DEFAULT ''"],
  ['dispute_resolution', "TEXT NOT NULL DEFAULT ''"], ['disputed_at', "TEXT NOT NULL DEFAULT ''"]];

export function ensureBookingLifecycleSchema(db) {
  for (const [table, definitions] of [
    ['bookings', [['deadline', "TEXT NOT NULL DEFAULT ''"], ['reminded', 'INTEGER NOT NULL DEFAULT 0'],
      // deposit_notice: 0 = owner not told yet, 1 = told the event ended, 2 = told the last day started.
      ['deposit_notice', 'INTEGER NOT NULL DEFAULT 0'], ['deposit_notice_at', "TEXT NOT NULL DEFAULT ''"],
      ['refund_auto', 'INTEGER NOT NULL DEFAULT 0'], ...DISPUTE_COLUMNS]],
    ['service_bookings', [['deadline', "TEXT NOT NULL DEFAULT ''"], ['reminded', 'INTEGER NOT NULL DEFAULT 0'],
      ['cancellation_reason', "TEXT NOT NULL DEFAULT ''"], ['refund_status', "TEXT NOT NULL DEFAULT ''"],
      ['refund_reference', "TEXT NOT NULL DEFAULT ''"], ...DISPUTE_COLUMNS]],
  ]) {
    const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
    for (const [name, definition] of definitions) {
      if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
    db.exec(`CREATE INDEX IF NOT EXISTS ${table}_deadline ON ${table}(deadline)
      WHERE status IN ('pending','awaiting_payment') AND deadline<>''`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS email_outbox (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS email_outbox_due ON email_outbox(next_attempt_at);`);
}

/** Booking deadlines, event reminders and the durable email queue. */
export function createBookingLifecycle({
  db, getNow, loadSettings, localDateTime, transaction, notify, notifyAdmins, audit, sendEmail, publicUrl, log, isHeld = () => false,
}) {
  const paymentsInProgress = new Set();
  let draining = false;

  const after = (hours) => new Date(getNow().getTime() + hours * HOUR_MS).toISOString();
  const responseDeadline = () => after(loadSettings(db).owner_response_hours);
  const paymentDeadline = () => after(loadSettings(db).payment_hours);

  // Open requests created before deadlines existed get a full period from the first start.
  // Past events are left alone so nobody is emailed about them.
  function backfillDeadlines() {
    const today = localDateTime('Asia/Muscat', getNow()).slice(0, 10);
    for (const table of ['bookings', 'service_bookings']) {
      const update = db.prepare(`UPDATE ${table} SET deadline=? WHERE status=? AND deadline='' AND date>=?`);
      update.run(responseDeadline(), 'pending', today);
      update.run(paymentDeadline(), 'awaiting_payment', today);
    }
  }

  function dueBookings() {
    const current = getNow();
    const iso = current.toISOString();
    const passed = (row) => row.deadline <= iso
      || `${row.date}T${row.start}:00` <= localDateTime(row.time_zone, current);
    return {
      venues: db.prepare(`SELECT b.id,b.status,b.date,b.start,b.deadline,b.customer_id,v.name,v.owner_id,m.time_zone
        FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN markets m ON m.code=v.market_code
        WHERE b.status IN ('pending','awaiting_payment') AND b.deadline<>'' AND b.payment_status='unpaid'
          AND b.payment_review_status<>'pending_review'`).all()
        .filter((row) => passed(row) && !paymentsInProgress.has(row.id) && !isHeld(row.id)),
      services: db.prepare(`SELECT id,status,date,start,deadline,customer_id,provider_id,service_name AS name,
        'Asia/Muscat' AS time_zone FROM service_bookings
        WHERE status IN ('pending','awaiting_payment') AND deadline<>'' AND payment_status='unpaid'`).all()
        .filter((row) => passed(row) && !isHeld(row.id)),
    };
  }

  function expire() {
    const due = dueBookings();
    if (!due.venues.length && !due.services.length) return;
    const timestamp = getNow().toISOString();
    transaction(db, () => {
      for (const [table, rows] of [['bookings', due.venues], ['service_bookings', due.services]]) {
        const update = db.prepare(`UPDATE ${table} SET status='cancelled',cancellation_reason=?,updated_at=? WHERE id=? AND status=?`);
        for (const row of rows) {
          const isVenue = table === 'bookings';
          const reason = row.status === 'pending'
            ? (isVenue ? 'انتهت مهلة رد صاحب القاعة' : 'انتهت مهلة رد مقدم الخدمة')
            : 'انتهت مهلة الدفع';
          if (!update.run(reason, timestamp, row.id, row.status).changes) continue;
          const detail = isVenue ? `${row.name} · ${row.date} · ${row.id}` : `${row.name} · ${row.date}`;
          notify(db, row.customer_id, `أُلغي طلبك: ${reason}`, detail, 'notify_customer_status', { email: true });
          const seller = isVenue ? row.owner_id : row.provider_id;
          if (seller) {
            notify(db, seller, `أُلغي طلب حجز: ${reason}`, detail,
              isVenue ? 'notify_owner_booking' : '', { email: true });
          } else {
            notifyAdmins(db, `أُلغي طلب حجز: ${reason}`, detail, 'notify_admin_new_booking', { email: true });
          }
          audit(db, null, `إلغاء تلقائي للطلب ${row.id}: ${reason}`);
        }
      }
    });
  }

  function remind() {
    const current = getNow();
    const rows = [
      ...db.prepare(`SELECT 'bookings' AS source,b.id,b.date,b.start,b.customer_id,v.name,v.owner_id AS seller_id,m.time_zone
        FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN markets m ON m.code=v.market_code
        WHERE b.status='confirmed' AND b.reminded=0`).all(),
      ...db.prepare(`SELECT 'service_bookings' AS source,id,date,start,customer_id,service_name AS name,
        provider_id AS seller_id,'Asia/Muscat' AS time_zone FROM service_bookings
        WHERE status='confirmed' AND reminded=0`).all(),
    ].filter((row) => {
      const local = localDateTime(row.time_zone, current);
      const tomorrow = new Date(Date.parse(`${local.slice(0, 10)}T00:00:00Z`) + 24 * HOUR_MS).toISOString().slice(0, 10);
      return row.date === tomorrow && local.slice(11, 13) >= REMINDER_HOUR;
    });
    if (!rows.length) return;
    transaction(db, () => {
      for (const row of rows) {
        if (!db.prepare(`UPDATE ${row.source} SET reminded=1 WHERE id=? AND reminded=0 AND status='confirmed'`).run(row.id).changes) continue;
        const detail = `${row.name} · ${row.date} · ${row.start}`;
        notify(db, row.customer_id, 'تذكير: مناسبتك غدًا', detail, 'notify_customer_status', { email: true });
        if (row.seller_id) {
          notify(db, row.seller_id, 'تذكير: لديك حجز غدًا', detail,
            row.source === 'bookings' ? 'notify_owner_booking' : '', { email: true });
        }
      }
    });
  }

  /** Tells owners their time to object started and is about to end, then releases deposits nobody objected to. */
  function settleDeposits() {
    const current = getNow();
    const hasEnded = (row, hoursAgo) => localDateTime(row.time_zone, new Date(current.getTime() - hoursAgo * HOUR_MS)) >= `${row.date}T${row.end}:00`;
    const rows = db.prepare(`SELECT b.id,b.date,b.end,b.customer_id,b.currency,b.deposit,b.rental_refund,b.deposit_notice,b.deposit_notice_at,v.name,v.owner_id,m.time_zone
      FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN markets m ON m.code=v.market_code
      WHERE b.status='confirmed' AND b.payment_status='paid' AND b.deposit>0 AND b.deposit_status='awaiting_owner'`).all()
      .filter((row) => hasEnded(row, 0));
    if (!rows.length) return;
    const timestamp = current.toISOString();
    const tellOwner = (row, title, detail) => {
      if (row.owner_id) notify(db, row.owner_id, title, detail, 'notify_owner_booking', { email: true });
      else notifyAdmins(db, title, detail, '', { email: true });
    };
    const advance = db.prepare("UPDATE bookings SET deposit_notice=?,deposit_notice_at=? WHERE id=? AND deposit_notice=? AND deposit_status='awaiting_owner'");
    for (const row of rows) {
      const detail = `${row.name} · ${row.date} · ${row.id}`;
      transaction(db, () => {
        if (row.deposit_notice < 2 && hasEnded(row, SETTLEMENT_HOURS - LAST_CALL_HOURS)) {
          if (advance.run(2, timestamp, row.id, row.deposit_notice).changes) {
            tellOwner(row, `بقيت ${LAST_CALL_HOURS} ساعة للاعتراض على التأمين`, `${detail} · بعدها يعود التأمين للعميل`);
          }
        } else if (row.deposit_notice === 0) {
          if (advance.run(1, timestamp, row.id, 0).changes) {
            tellOwner(row, 'انتهت المناسبة: عاين القاعة', `${detail} · لديك ${SETTLEMENT_HOURS} ساعة للاعتراض على التأمين`);
          }
        } else if (row.deposit_notice === 2 && hasEnded(row, SETTLEMENT_HOURS)
          // The host may have been asleep: the owner always gets the full last day after its alert.
          && current.getTime() - Date.parse(row.deposit_notice_at) >= LAST_CALL_HOURS * HOUR_MS) {
          const due = Math.round((row.deposit + row.rental_refund) * 100) / 100;
          const released = db.prepare(`UPDATE bookings SET deposit_status='refund_due',refund_due=?,refund_status='due',refund_auto=1,updated_at=?
            WHERE id=? AND deposit_status='awaiting_owner' AND status='confirmed' AND payment_status='paid'`).run(due, timestamp, row.id);
          if (!released.changes) return;
          const amount = `${row.id} · ${due} ${row.currency}`;
          notify(db, row.customer_id, 'تقرر إرجاع التأمين', `${amount} · لم يعترض صاحب القاعة خلال المهلة`, 'notify_customer_status', { email: true });
          tellOwner(row, 'انتهت مهلة الاعتراض على التأمين', `${amount} · يعود المبلغ للعميل`);
          if (!loadSettings(db).auto_deposit_refund) notifyAdmins(db, 'التأمين بانتظار الإرجاع', amount, '', { email: true });
          audit(db, null, `انتهاء مهلة الاعتراض على تأمين ${row.id}؛ المستحق إرجاعه ${due}`);
        }
      });
    }
  }

  function queueEmail(userId, subject, detail) {
    if (!sendEmail || !loadSettings(db).notify_email) return;
    const timestamp = getNow().toISOString();
    db.prepare('INSERT INTO email_outbox(id,user_id,subject,body,next_attempt_at,created_at) VALUES(?,?,?,?,?,?)')
      .run(randomUUID(), userId, subject, detail, timestamp, timestamp);
  }

  async function deliver(row) {
    const user = db.prepare('SELECT name,email,active FROM users WHERE id=?').get(row.user_id);
    // Demo and deleted accounts use .local addresses, and phone-only accounts .invalid ones: neither receives mail.
    if (!user?.active || /\.(local|invalid)$/.test(user.email)) return;
    const platform = loadSettings(db).platform_name;
    let timer;
    try {
      await Promise.race([
        sendEmail({
          to: user.email,
          subject: `${row.subject} — ${platform}`,
          text: `مرحبًا ${user.name}،\n\n${row.subject}\n${row.body}\n${publicUrl ? `\nلمتابعة التفاصيل: ${publicUrl}\n` : ''}\nفريق ${platform}`,
        }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), SEND_TIMEOUT_MS); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function drainEmails() {
    if (!sendEmail || draining) return;
    draining = true;
    try {
      const due = db.prepare('SELECT * FROM email_outbox WHERE next_attempt_at<=? ORDER BY created_at LIMIT 20')
        .all(getNow().toISOString());
      for (const row of due) {
        // Claim the row before sending so an overlapping process does not send it too.
        const retryMinutes = RETRY_MINUTES[row.attempts] ?? RETRY_MINUTES.at(-1);
        const retryAt = new Date(getNow().getTime() + retryMinutes * 60_000).toISOString();
        if (!db.prepare('UPDATE email_outbox SET attempts=attempts+1,next_attempt_at=? WHERE id=? AND attempts=?')
          .run(retryAt, row.id, row.attempts).changes) continue;
        try {
          await deliver(row);
          db.prepare('DELETE FROM email_outbox WHERE id=?').run(row.id);
        } catch (error) {
          const final = row.attempts >= RETRY_MINUTES.length;
          if (final) db.prepare('DELETE FROM email_outbox WHERE id=?').run(row.id);
          log(`Booking email ${row.id} failed (${error.code || error.message})${final ? '; giving up' : '; will retry'}.`);
        }
      }
    } finally {
      draining = false;
    }
  }

  async function runDueWork() {
    expire();
    remind();
    settleDeposits();
    await drainEmails();
  }

  return { responseDeadline, paymentDeadline, backfillDeadlines, expire, queueEmail, runDueWork, paymentsInProgress };
}
