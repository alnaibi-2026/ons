const DAY_MS = 24 * 60 * 60 * 1000;
const OMAN_OFFSET_MS = 4 * 60 * 60 * 1000;
const MAX_DAYS = 731;
const MAX_ROWS = 10_000;
const DAILY_BREAKDOWN_DAYS = 62;

const round = (amount) => Math.round(amount * 100) / 100;
const omanTime = (timestamp) => new Date(Date.parse(timestamp) + OMAN_OFFSET_MS).toISOString();
const when = (timestamp) => ({ day: omanTime(timestamp).slice(0, 10), time: omanTime(timestamp).slice(11, 16) });
const validDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
  && new Date(value).toISOString().startsWith(value);

/** Every operation between two Oman days (both included), with totals and a daily or monthly breakdown. */
export function loadPeriodReport(db, { from, to, live, HttpError }) {
  if (!validDay(from) || !validDay(to) || from > to) throw new HttpError(400, 'اختر تاريخ بداية ونهاية صالحين.', 'invalid_period');
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  if (days > MAX_DAYS) throw new HttpError(400, 'أقصى مدة للتقرير سنتان.', 'invalid_period');
  const start = new Date(Date.parse(from) - OMAN_OFFSET_MS).toISOString();
  const end = new Date(Date.parse(to) + DAY_MS - OMAN_OFFSET_MS).toISOString();
  const mode = live ? 1 : 0;
  const read = (type, sql, ...extra) => db.prepare(sql).all(start, end, ...extra).map((row) => ({ type, ...row }));

  const operations = [
    ...read('venue_booking', `SELECT b.created_at AS at,b.id AS reference,v.name AS subject,u.name AS party,b.total AS amount,b.currency,b.status
      FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN users u ON u.id=b.customer_id WHERE b.created_at>=? AND b.created_at<?`),
    ...read('service_booking', `SELECT b.created_at AS at,b.id AS reference,b.service_name AS subject,u.name AS party,b.price AS amount,'OMR' AS currency,b.status
      FROM service_bookings b JOIN users u ON u.id=b.customer_id WHERE b.created_at>=? AND b.created_at<?`),
    // In live mode a simulated or test payment from the time before is listed, but it is not money.
    ...read('payment', `SELECT p.created_at AS at,p.booking_id AS reference,v.name AS subject,u.name AS party,p.amount,p.currency,p.provider AS status,
        p.provider<>'bank_transfer' AND NOT EXISTS (SELECT 1 FROM thawani_sessions s WHERE s.booking_id=p.booking_id AND s.live=1 AND s.status='paid') AS simulated
      FROM payment_attempts p JOIN bookings b ON b.id=p.booking_id JOIN venues v ON v.id=b.venue_id JOIN users u ON u.id=b.customer_id
      WHERE p.status IN ('paid','refunded') AND p.created_at>=? AND p.created_at<?`)
      .map(({ simulated, ...row }) => (live && simulated ? { ...row, type: 'simulated_payment' } : row)),
    ...read('payment', `SELECT s.checked_at AS at,s.booking_id AS reference,b.service_name AS subject,u.name AS party,s.amount/1000.0 AS amount,'OMR' AS currency,'thawani' AS status
      FROM thawani_sessions s JOIN service_bookings b ON b.id=s.booking_id JOIN users u ON u.id=b.customer_id
      WHERE s.checked_at>=? AND s.checked_at<? AND s.kind='service' AND s.status='paid' AND s.live=?`, mode),
    ...read('refund', `SELECT r.updated_at AS at,s.booking_id AS reference,COALESCE(v.name,sb.service_name,'') AS subject,COALESCE(u.name,'') AS party,
        r.amount/1000.0 AS amount,'OMR' AS currency,'thawani' AS status
      FROM thawani_refunds r JOIN thawani_sessions s ON s.session_id=r.session_id
      LEFT JOIN bookings b ON b.id=s.booking_id LEFT JOIN venues v ON v.id=b.venue_id LEFT JOIN service_bookings sb ON sb.id=s.booking_id
      LEFT JOIN users u ON u.id=COALESCE(b.customer_id,sb.customer_id)
      WHERE r.updated_at>=? AND r.updated_at<? AND r.status='done' AND s.live=?`, mode),
    ...read('payout', `SELECT p.created_at AS at,p.reference,v.name AS subject,u.name AS party,p.amount,p.currency,'' AS status
      FROM owner_payouts p JOIN venues v ON v.id=p.venue_id JOIN users u ON u.id=p.owner_id WHERE p.created_at>=? AND p.created_at<?`),
    ...read('payout', `SELECT p.created_at AS at,p.reference,'' AS subject,u.name AS party,p.amount_cents/100.0 AS amount,'OMR' AS currency,'' AS status
      FROM service_payouts p JOIN users u ON u.id=p.provider_id WHERE p.created_at>=? AND p.created_at<?`),
    ...read('account', `SELECT created_at AS at,'' AS reference,email AS subject,name AS party,NULL AS amount,'' AS currency,role AS status
      FROM users WHERE created_at>=? AND created_at<? AND role<>'admin'`),
    ...read('dispute', `SELECT b.disputed_at AS at,b.id AS reference,v.name AS subject,u.name AS party,NULL AS amount,'' AS currency,b.dispute_status AS status
      FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN users u ON u.id=b.customer_id WHERE b.disputed_at>=? AND b.disputed_at<?`),
    ...read('dispute', `SELECT b.disputed_at AS at,b.id AS reference,b.service_name AS subject,u.name AS party,NULL AS amount,'' AS currency,b.dispute_status AS status
      FROM service_bookings b JOIN users u ON u.id=b.customer_id WHERE b.disputed_at>=? AND b.disputed_at<?`),
    ...read('support', `SELECT t.created_at AS at,t.id AS reference,t.booking_id AS subject,u.name AS party,NULL AS amount,'' AS currency,t.status
      FROM support_tickets t JOIN users u ON u.id=t.customer_id WHERE t.created_at>=? AND t.created_at<?`),
    ...read('support', `SELECT m.created_at AS at,m.id AS reference,'' AS subject,u.name AS party,NULL AS amount,'' AS currency,m.status
      FROM contact_messages m JOIN users u ON u.id=m.customer_id WHERE m.created_at>=? AND m.created_at<?`),
  ].sort((a, b) => b.at.localeCompare(a.at))
    .map(({ at, amount, ...row }) => ({ ...row, ...when(at), amount: amount === null ? null : round(Number(amount)) }));

  const grouping = days > DAILY_BREAKDOWN_DAYS ? 'month' : 'day';
  const groupOf = (day) => (grouping === 'month' ? day.slice(0, 7) : day);
  const add = (group, row) => {
    const entry = group[row.type] ||= { count: 0, amounts: {} };
    entry.count += 1;
    if (row.amount !== null) entry.amounts[row.currency] = round((entry.amounts[row.currency] || 0) + row.amount);
  };
  const totals = {};
  const breakdown = new Map();
  for (let day = Date.parse(from); day <= Date.parse(to); day += DAY_MS) {
    const key = groupOf(new Date(day).toISOString().slice(0, 10));
    if (!breakdown.has(key)) breakdown.set(key, {});
  }
  for (const row of operations) {
    add(totals, row);
    add(breakdown.get(groupOf(row.day)), row);
  }
  const activity = db.prepare(`SELECT a.created_at AS at,a.action,COALESCE(u.name,'') AS actor FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.created_at>=? AND a.created_at<? ORDER BY a.id DESC LIMIT ?`).all(start, end, MAX_ROWS + 1)
    .map(({ at, ...row }) => ({ ...row, ...when(at) }));
  return {
    from, to, grouping, totals,
    breakdown: [...breakdown].map(([key, values]) => ({ key, ...values })),
    operations: operations.slice(0, MAX_ROWS),
    activity: activity.slice(0, MAX_ROWS),
    truncated: operations.length > MAX_ROWS || activity.length > MAX_ROWS,
  };
}
