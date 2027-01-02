// Calendar links for venue owners, so a date booked elsewhere is never booked twice:
//  - export: a private address (iCal) the owner adds to Google Calendar or the iPhone calendar, listing the
//    venue's bookings and closed days;
//  - import: the owner pastes their outside calendar's iCal address; every half hour its days are closed on Ons
//    (reason "external"), and days it no longer lists open again. Days with a booking on Ons are left alone.
// The import fetches only public https addresses, with a time and size limit.
import { randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const SYNC_MINUTES = 30;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_BYTES = 1_000_000;
const HORIZON_DAYS = 730;

export function ensureVenueCalendarSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS venue_calendars (
    venue_id TEXT PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
    export_token TEXT NOT NULL UNIQUE,
    import_url TEXT NOT NULL DEFAULT '',
    last_synced_at TEXT NOT NULL DEFAULT '',
    last_error TEXT NOT NULL DEFAULT '',
    imported_days INTEGER NOT NULL DEFAULT 0
  );`);
  const columns = new Set(db.prepare('PRAGMA table_info(venue_unavailable_dates)').all().map((column) => column.name));
  if (!columns.has('source')) db.exec("ALTER TABLE venue_unavailable_dates ADD COLUMN source TEXT NOT NULL DEFAULT ''");
}

/** Whether an address is private, loopback or otherwise not on the public internet. */
export function privateAddress(address) {
  const ip = address.replace(/^::ffff:/i, '');
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
}

const unfold = (text) => text.replace(/\r?\n[ \t]/g, '');
const dayOf = (value) => {
  const match = String(value).match(/(\d{4})(\d{2})(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
};
const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Every day an iCal file marks as taken, from `from` to the horizon. */
export function busyDays(ics, from) {
  const days = new Set();
  const until = addDays(from, HORIZON_DAYS);
  for (const block of unfold(ics).split(/BEGIN:VEVENT/).slice(1)) {
    const event = block.split(/END:VEVENT/)[0];
    if (/^STATUS:CANCELLED/m.test(event) || /^TRANSP:TRANSPARENT/m.test(event)) continue;
    const startLine = event.match(/^DTSTART([^:\n]*):([^\r\n]+)/m);
    if (!startLine) continue;
    const start = dayOf(startLine[2]);
    const endLine = event.match(/^DTEND([^:\n]*):([^\r\n]+)/m);
    const allDay = /VALUE=DATE(?!-)/.test(startLine[1]) || /^\d{8}$/.test(startLine[2].trim());
    let end = endLine ? dayOf(endLine[2]) : start;
    // An all-day event ends on the day after its last day; a timed one ends on its last day.
    if (allDay && endLine && end > start) end = addDays(end, -1);
    if (!start || !end || end < start) continue;
    for (let day = start < from ? from : start, guard = 0; day <= end && day <= until && guard < 400; day = addDays(day, 1), guard += 1) days.add(day);
  }
  return days;
}

const icsText = (value) => String(value).replace(/[\\;,]/g, (character) => `\\${character}`).replace(/\r?\n/g, '\\n');

export function createVenueCalendar({ db, getNow, HttpError, audit, todayFor, fetchImpl = globalThis.fetch, resolve = lookup }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };

  function linkOf(venueId) {
    let row = db.prepare('SELECT * FROM venue_calendars WHERE venue_id=?').get(venueId);
    if (!row) {
      db.prepare('INSERT INTO venue_calendars(venue_id,export_token) VALUES(?,?)').run(venueId, randomBytes(18).toString('base64url'));
      row = db.prepare('SELECT * FROM venue_calendars WHERE venue_id=?').get(venueId);
    }
    return row;
  }

  const view = (row, origin) => ({
    export_url: `${origin}/calendar/${row.export_token}.ics`, import_url: row.import_url,
    last_synced_at: row.last_synced_at, last_error: row.last_error, imported_days: Number(row.imported_days),
  });

  async function fetchCalendar(address) {
    const url = new URL(address);
    failIf(url.protocol !== 'https:', 400, 'يجب أن يبدأ الرابط بـ https.', 'invalid_calendar_url');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = isIP(host) ? [{ address: host }] : await resolve(host, { all: true });
    failIf(!addresses.length || addresses.some((item) => privateAddress(item.address)), 400, 'لا يمكن الوصول إلى هذا الرابط.', 'invalid_calendar_url');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url, { signal: controller.signal, redirect: 'error', headers: { Accept: 'text/calendar' } });
      failIf(!response.ok, 502, `رد التقويم الخارجي بخطأ (${response.status}).`, 'calendar_fetch_failed');
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        failIf(size > MAX_BYTES, 413, 'ملف التقويم أكبر من 1 ميغابايت.', 'calendar_too_large');
        chunks.push(value);
      }
      const text = Buffer.concat(chunks).toString('utf8');
      failIf(!text.includes('BEGIN:VCALENDAR'), 400, 'الرابط لا يعطي تقويمًا بصيغة iCal.', 'invalid_calendar');
      return text;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(502, error.name === 'AbortError' ? 'لم يرد التقويم الخارجي في الوقت المحدد.' : 'تعذر قراءة التقويم الخارجي.', 'calendar_fetch_failed');
    } finally {
      clearTimeout(timer);
    }
  }

  /** Brings one venue's outside calendar in: closes its days, reopens days it dropped. */
  async function sync(venueId) {
    const row = linkOf(venueId);
    if (!row.import_url) return;
    const at = getNow().toISOString();
    try {
      const today = todayFor(venueId);
      const days = busyDays(await fetchCalendar(row.import_url), today);
      const booked = new Set(db.prepare("SELECT date FROM bookings WHERE venue_id=? AND date>=? AND status IN ('pending','awaiting_payment','confirmed')").all(venueId, today).map((item) => item.date));
      const current = new Map(db.prepare('SELECT date,source FROM venue_unavailable_dates WHERE venue_id=? AND date>=?').all(venueId, today).map((item) => [item.date, item.source]));
      let imported = 0;
      db.exec('BEGIN');
      try {
        for (const [date, source] of current) {
          if (source === 'ical' && !days.has(date)) db.prepare("DELETE FROM venue_unavailable_dates WHERE venue_id=? AND date=? AND source='ical'").run(venueId, date);
        }
        for (const date of days) {
          if (booked.has(date)) continue;
          if (!current.has(date)) {
            db.prepare("INSERT INTO venue_unavailable_dates(venue_id,date,created_at,reason,note,source) VALUES(?,?,?,'external','تقويم خارجي','ical')").run(venueId, date, at);
          }
          if (!current.has(date) || current.get(date) === 'ical') imported += 1;
        }
        db.prepare("UPDATE venue_calendars SET last_synced_at=?,last_error='',imported_days=? WHERE venue_id=?").run(at, imported, venueId);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    } catch (error) {
      db.prepare('UPDATE venue_calendars SET last_synced_at=?,last_error=? WHERE venue_id=?').run(at, String(error.message).slice(0, 200), venueId);
    }
  }

  async function run() {
    const due = new Date(getNow().getTime() - SYNC_MINUTES * 60_000).toISOString();
    for (const row of db.prepare("SELECT c.venue_id FROM venue_calendars c JOIN venues v ON v.id=c.venue_id WHERE c.import_url<>'' AND c.last_synced_at<? AND v.status<>'inactive'").all(due)) {
      await sync(row.venue_id);
    }
  }

  async function handle({ method, pathname, user, readBody, origin }) {
    const match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/calendar-sync$/);
    if (!match) return undefined;
    const venue = db.prepare('SELECT id,name,owner_id FROM venues WHERE id=?').get(match[1]);
    failIf(!venue || !((user?.role === 'owner' && venue.owner_id === user.id) || user?.role === 'admin'), 404, 'القاعة غير موجودة.', 'not_found');
    if (method === 'GET') return { status: 200, body: { calendar: view(linkOf(venue.id), origin) } };
    if (method === 'PUT') {
      const body = await readBody();
      const address = String(body.import_url || '').trim().replace(/^webcal:\/\//i, 'https://');
      if (address) {
        let parsed;
        try { parsed = new URL(address); } catch { parsed = null; }
        failIf(!parsed || parsed.protocol !== 'https:' || address.length > 500, 400, 'الصق رابط تقويم iCal يبدأ بـ https.', 'invalid_calendar_url');
        await fetchCalendar(address);
      }
      linkOf(venue.id);
      db.prepare("UPDATE venue_calendars SET import_url=?,last_synced_at='',last_error='' WHERE venue_id=?").run(address, venue.id);
      if (address) await sync(venue.id);
      else db.prepare("DELETE FROM venue_unavailable_dates WHERE venue_id=? AND source='ical'").run(venue.id);
      audit(db, user.id, `${address ? 'ربط' : 'إلغاء ربط'} التقويم الخارجي لقاعة «${venue.name}»`);
      return { status: 200, body: { calendar: view(linkOf(venue.id), origin) } };
    }
    return undefined;
  }

  /** The owner's private calendar file. Returns false when the path is not ours. */
  function serveExport(req, res, pathname) {
    const match = pathname.match(/^\/calendar\/([A-Za-z0-9_-]{20,40})\.ics$/);
    if (!match) return false;
    const row = db.prepare('SELECT c.venue_id,v.name FROM venue_calendars c JOIN venues v ON v.id=c.venue_id WHERE c.export_token=?').get(match[1]);
    if (!row) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return true;
    }
    const since = addDays(todayFor(row.venue_id), -60);
    const stamp = getNow().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const compact = (date) => date.replace(/-/g, '');
    const events = [];
    for (const booking of db.prepare(`SELECT id,date,start,end,guests,status FROM bookings WHERE venue_id=? AND date>=?
      AND status IN ('pending','awaiting_payment','confirmed') ORDER BY date`).all(row.venue_id, since)) {
      const label = booking.status === 'confirmed' ? 'حجز مؤكد' : 'طلب حجز';
      events.push(['BEGIN:VEVENT', `UID:${booking.id}@ons-booking`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compact(booking.date)}`,
        `DTEND;VALUE=DATE:${compact(addDays(booking.date, 1))}`, `SUMMARY:${icsText(`${label} ${booking.id} · ${booking.guests} ضيف · ${booking.start}-${booking.end}`)}`,
        `STATUS:${booking.status === 'confirmed' ? 'CONFIRMED' : 'TENTATIVE'}`, 'END:VEVENT']);
    }
    for (const day of db.prepare("SELECT date,note FROM venue_unavailable_dates WHERE venue_id=? AND date>=? AND source<>'ical' ORDER BY date").all(row.venue_id, since)) {
      events.push(['BEGIN:VEVENT', `UID:closed-${row.venue_id}-${day.date}@ons-booking`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compact(day.date)}`,
        `DTEND;VALUE=DATE:${compact(addDays(day.date, 1))}`, `SUMMARY:${icsText(`مغلق${day.note ? ` · ${day.note}` : ''}`)}`, 'END:VEVENT']);
    }
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ons//Venue calendar//AR', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsText(`أنس · ${row.name}`)}`,
      ...events.flat(), 'END:VCALENDAR'].join('\r\n');
    res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=300', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }

  return { handle, run, serveExport };
}
