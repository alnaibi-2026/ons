// The customer's event, around one venue booking:
//  - an event package: services chosen with the venue request wait until the owner accepts it, and are
//    then sent to their providers as ordinary service requests linked to the booking;
//  - a checklist with a countdown;
//  - digital invitations: one link per guest to answer, a QR code to show at the door, and a reception
//    link the customer gives whoever checks guests in.
// Guest pages are plain HTML with forms, so they work in any phone browser without the app.
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { escapeHtml } from './seo-pages.js';

const PLAN_LIMIT = 8;
const GUEST_LIMIT = 500;
const TASK_LIMIT = 60;
const ACTIVE = ['pending', 'awaiting_payment', 'confirmed'];
export const INVITATION_THEMES = { classic: 'كلاسيكي', floral: 'زهري', gold: 'ذهبي', night: 'ليلي' };

// [title, days before the event]; the venue is already booked, so its task starts done.
const DEFAULT_TASKS = [
  ['حجز القاعة', 0, true],
  ['تحديد الميزانية', 60],
  ['إعداد قائمة الضيوف', 45],
  ['حجز التصوير', 40],
  ['حجز الضيافة والبوفيه', 30],
  ['حجز الكوشة والزينة', 30],
  ['إرسال الدعوات', 21],
  ['تجهيز ملابس المناسبة', 14],
  ['متابعة تأكيد الحضور', 7],
  ['تأكيد المواعيد مع مقدمي الخدمات', 3],
  ['تجهيز رابط الاستقبال لمن يستقبل الضيوف', 1],
];

export function ensureEventPlannerSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS event_plan_items (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    customer_id TEXT NOT NULL REFERENCES users(id),
    service_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    service_name TEXT NOT NULL,
    price REAL NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('held','sent','failed','dropped')),
    reason TEXT NOT NULL DEFAULT '',
    service_booking_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS event_plan_items_booking ON event_plan_items(booking_id);
  CREATE INDEX IF NOT EXISTS event_plan_items_held ON event_plan_items(status);
  CREATE TABLE IF NOT EXISTS event_tasks (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    due_date TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0,1)),
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS event_tasks_booking ON event_tasks(booking_id, position);
  CREATE TABLE IF NOT EXISTS event_task_lists (booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE);
  CREATE TABLE IF NOT EXISTS event_budgets (
    booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
    total REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS event_budget_items (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    planned REAL NOT NULL DEFAULT 0,
    paid REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS event_budget_items_booking ON event_budget_items(booking_id);
  CREATE TABLE IF NOT EXISTS event_invitations (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    hosts TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    theme TEXT NOT NULL DEFAULT 'classic',
    door_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS invitation_guests (
    id TEXT PRIMARY KEY,
    invitation_id TEXT NOT NULL REFERENCES event_invitations(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    seats INTEGER NOT NULL DEFAULT 1 CHECK (seats BETWEEN 1 AND 20),
    token TEXT NOT NULL UNIQUE,
    response TEXT NOT NULL DEFAULT 'pending' CHECK (response IN ('pending','yes','no')),
    attending INTEGER NOT NULL DEFAULT 0,
    responded_at TEXT,
    checked_in_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS invitation_guests_invitation ON invitation_guests(invitation_id, created_at);`);
}

const token = (bytes = 18) => randomBytes(bytes).toString('base64url');
const addDays = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * bookService({ customerId, serviceId, date, venueBookingId, price }) sends one held service as a service request
 * (it runs its own transaction and throws an HttpError when the service cannot be booked); servicesOpen() says
 * whether customers may book services now; now(timeZone) is the local "YYYY-MM-DDTHH:MM:SS" there.
 */
export function createEventPlanner({ db, getNow, transaction, notify, audit, HttpError, bookService, servicesOpen, localNow, secureCookies, verifyOrigin }) {
  const failIf = (condition, status, message, code = 'invalid_event') => { if (condition) throw new HttpError(status, message, code); };
  const now = () => getNow().toISOString();
  const text = (value, label, { min = 1, max = 120 } = {}) => {
    failIf(value !== undefined && value !== null && typeof value !== 'string', 400, `${label} غير صالح.`);
    const result = String(value ?? '').trim().replace(/[ \t]+/g, ' ');
    failIf(result.length < min, 400, `اكتب ${label}.`);
    failIf(result.length > max, 400, `${label} أطول من ${max} حرفًا.`);
    return result;
  };

  // ---------- Event package ----------

  const serviceRow = (serviceId) => db.prepare(`SELECT s.* FROM provider_services s JOIN users u ON u.id=s.provider_id
    JOIN provider_categories pc ON pc.user_id=s.provider_id AND pc.category=s.category
    JOIN provider_category_types ct ON ct.key=s.category
    JOIN provider_commissions c ON c.provider_id=s.provider_id
    WHERE s.id=? AND s.active=1 AND u.active=1`).get(serviceId);
  const providerBusy = (providerId, date) => Boolean(db.prepare('SELECT 1 FROM provider_unavailable_dates WHERE provider_id=? AND date=?').get(providerId, date)
    || db.prepare("SELECT 1 FROM service_bookings WHERE provider_id=? AND date=? AND status IN ('pending','awaiting_payment','confirmed')").get(providerId, date));

  /** Checks the services chosen with a venue request; returns them for holdPlan. Call before the booking's transaction. */
  function checkPlan(user, serviceIds, date) {
    if (serviceIds === undefined || serviceIds === null) return [];
    failIf(!Array.isArray(serviceIds) || serviceIds.some((id) => typeof id !== 'string'), 400, 'قائمة الخدمات غير صالحة.', 'invalid_plan');
    const ids = [...new Set(serviceIds)];
    if (!ids.length) return [];
    failIf(ids.length > PLAN_LIMIT, 400, `يمكن اختيار ${PLAN_LIMIT} خدمات كحد أقصى مع القاعة.`, 'invalid_plan');
    failIf(!servicesOpen(), 409, 'حجز الخدمات غير متاح حاليًا؛ احجز القاعة وحدها.', 'service_booking_disabled');
    const providers = new Set();
    return ids.map((id) => {
      const service = serviceRow(id);
      failIf(!service, 404, 'إحدى الخدمات المختارة لم تعد متاحة. حدّث الصفحة.', 'service_unavailable');
      failIf(service.provider_id === user.id, 403, 'لا يمكنك حجز خدمتك الخاصة.', 'own_service');
      failIf(providers.has(service.provider_id), 400, `اخترت أكثر من خدمة من «${service.name}» ومقدمها؛ مقدم الخدمة يُحجز مرة واحدة في اليوم.`, 'invalid_plan');
      providers.add(service.provider_id);
      failIf(providerBusy(service.provider_id, date), 409, `«${service.name}» غير متاحة في هذا التاريخ.`, 'service_unavailable');
      return service;
    });
  }

  /** Keeps the services with the new venue booking. Runs inside the booking's transaction. */
  function holdPlan(bookingId, customerId, services) {
    const insert = db.prepare(`INSERT INTO event_plan_items(id,booking_id,customer_id,service_id,provider_id,service_name,price,status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,'held',?,?)`);
    for (const service of services) insert.run(`EP-${token(8)}`, bookingId, customerId, service.id, service.provider_id, service.name, service.price, now(), now());
  }

  /** Sends held services once the owner accepts the venue, and drops them when the venue request ends. */
  function run() {
    const items = db.prepare(`SELECT i.*,b.status AS booking_status,b.date,v.name AS venue FROM event_plan_items i
      JOIN bookings b ON b.id=i.booking_id JOIN venues v ON v.id=b.venue_id WHERE i.status='held' ORDER BY i.created_at`).all();
    for (const item of items) {
      const set = (status, extra = {}) => db.prepare('UPDATE event_plan_items SET status=?,reason=?,service_booking_id=?,updated_at=? WHERE id=? AND status=\'held\'')
        .run(status, extra.reason || '', extra.serviceBookingId || null, now(), item.id);
      if (['rejected', 'cancelled'].includes(item.booking_status)) {
        set('dropped', { reason: 'انتهى طلب القاعة قبل قبوله، فلم يُرسل طلب الخدمة.' });
        continue;
      }
      if (!['awaiting_payment', 'confirmed'].includes(item.booking_status)) continue;
      try {
        const serviceBookingId = bookService({ customerId: item.customer_id, serviceId: item.service_id, date: item.date, venueBookingId: item.booking_id, price: item.price });
        set('sent', { serviceBookingId });
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        set('failed', { reason: error.message });
        notify(db, item.customer_id, 'تعذر إرسال خدمة من باقة مناسبتك', `${item.service_name} · ${item.venue} · ${error.message} اختر بديلًا من صفحة مناسبتي.`, '', { email: true, whatsapp: true });
      }
    }
  }

  const planOf = (bookingId) => db.prepare(`SELECT i.id,i.service_id,i.service_name,i.price,i.status,i.reason,i.service_booking_id,p.name AS provider_name
    FROM event_plan_items i LEFT JOIN users p ON p.id=i.provider_id WHERE i.booking_id=? ORDER BY i.rowid`).all(bookingId);

  /** What the venue owner sees with a request: the services waiting for their answer. */
  const heldServices = (bookingId) => db.prepare("SELECT service_name FROM event_plan_items WHERE booking_id=? AND status='held' ORDER BY created_at").all(bookingId).map((row) => row.service_name);

  // ---------- Checklist ----------

  function tasksOf(booking) {
    if (ACTIVE.includes(booking.status) && !db.prepare('SELECT 1 FROM event_task_lists WHERE booking_id=?').get(booking.id)) {
      transaction(db, () => {
        if (db.prepare('SELECT 1 FROM event_task_lists WHERE booking_id=?').get(booking.id)) return;
        db.prepare('INSERT INTO event_task_lists(booking_id) VALUES(?)').run(booking.id);
        const created = booking.created_at?.slice(0, 10) || now().slice(0, 10);
        const insert = db.prepare('INSERT INTO event_tasks(id,booking_id,title,due_date,done,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)');
        DEFAULT_TASKS.forEach(([title, days, done], position) => {
          // A task whose time has passed when the venue was booked is due today rather than in the past.
          const due = days ? [addDays(booking.date, -days), created].sort().at(-1) : '';
          insert.run(`ET-${token(8)}`, booking.id, title, due, done ? 1 : 0, position, now(), now());
        });
      });
    }
    return db.prepare('SELECT id,title,due_date,done FROM event_tasks WHERE booking_id=? ORDER BY position,created_at').all(booking.id)
      .map((task) => ({ ...task, done: Boolean(task.done) }));
  }

  // ---------- Invitations ----------

  const invitationOf = (bookingId) => db.prepare('SELECT * FROM event_invitations WHERE booking_id=?').get(bookingId);
  const guestsOf = (invitationId) => db.prepare(`SELECT id,name,phone,seats,token,response,attending,responded_at,checked_in_at FROM invitation_guests
    WHERE invitation_id=? ORDER BY rowid`).all(invitationId);
  const totals = (guests) => ({
    guests: guests.length,
    seats: guests.reduce((sum, guest) => sum + guest.seats, 0),
    yes: guests.filter((guest) => guest.response === 'yes').length,
    no: guests.filter((guest) => guest.response === 'no').length,
    pending: guests.filter((guest) => guest.response === 'pending').length,
    attending: guests.reduce((sum, guest) => sum + (guest.response === 'yes' ? guest.attending : 0), 0),
    checked_in: guests.filter((guest) => guest.checked_in_at).length,
  });

  function invitationView(booking, origin) {
    const invitation = invitationOf(booking.id);
    if (!invitation) return null;
    const guests = guestsOf(invitation.id).map((guest) => ({ ...guest, link: `${origin}/invite/${guest.token}` }));
    return {
      id: invitation.id, title: invitation.title, hosts: invitation.hosts, message: invitation.message, theme: invitation.theme,
      door_link: `${origin}/door/access/${invitation.id}/${invitation.door_key}`, guests, totals: totals(guests),
    };
  }

  // ---------- Budget ----------

  /**
   * The event's budget: the total the customer sets, their own lines (dress, gifts, travel…), and lines the platform
   * fills in by itself from the venue booking and the services booked for the event.
   */
  function budgetOf(booking) {
    const row = db.prepare('SELECT total FROM event_budgets WHERE booking_id=?').get(booking.id);
    const paidVenue = booking.payment_status === 'paid' && ['confirmed', 'cancelled'].includes(booking.status);
    const automatic = [{ id: 'venue', title: `حجز القاعة ${booking.id}`, planned: Number(booking.total), paid: paidVenue ? Number(booking.total) - Number(booking.rental_refund || 0) : 0, automatic: true }];
    for (const service of db.prepare(`SELECT id,service_name,price,status,payment_status,refund_amount FROM service_bookings
      WHERE venue_booking_id=? AND customer_id=? AND status IN ('pending','awaiting_payment','confirmed') ORDER BY created_at`).all(booking.id, booking.customer_id)) {
      automatic.push({ id: service.id, title: service.service_name, planned: Number(service.price), paid: service.payment_status === 'paid' ? Number(service.price) - Number(service.refund_amount || 0) : 0, automatic: true });
    }
    const own = db.prepare('SELECT id,title,planned,paid FROM event_budget_items WHERE booking_id=? ORDER BY created_at,rowid').all(booking.id)
      .map((item) => ({ ...item, planned: Number(item.planned), paid: Number(item.paid), automatic: false }));
    const items = [...automatic, ...own];
    const round = (value) => Math.round(value * 100) / 100;
    const planned = round(items.reduce((sum, item) => sum + item.planned, 0));
    const paid = round(items.reduce((sum, item) => sum + item.paid, 0));
    const total = Number(row?.total || 0);
    return { total, planned, paid, remaining: total ? round(total - planned) : null, items };
  }

  const amount = (value, label) => {
    const result = Math.round(Number(value ?? 0) * 100) / 100;
    failIf(!Number.isFinite(result) || result < 0 || result > 10_000_000, 400, `${label} غير صالح.`, 'invalid_budget');
    return result;
  };

  /** The planner parts of /api/customer/events/:id. */
  function eventExtras(booking, origin) {
    return { plan: planOf(booking.id), tasks: tasksOf(booking), invitation: invitationView(booking, origin), themes: INVITATION_THEMES, budget: budgetOf(booking) };
  }

  function readGuest(body, current = {}) {
    const name = text(body.name ?? current.name, 'اسم الضيف', { min: 2, max: 80 });
    const phone = String(body.phone ?? current.phone ?? '').replace(/[\s()-]/g, '');
    failIf(phone && !/^\+?\d{7,15}$/.test(phone), 400, 'رقم هاتف الضيف غير صالح.', 'invalid_guest');
    const seats = Number(body.seats ?? current.seats ?? 1);
    failIf(!Number.isInteger(seats) || seats < 1 || seats > 20, 400, 'عدد المقاعد للضيف بين 1 و20.', 'invalid_guest');
    return { name, phone, seats };
  }

  /** Handles the customer's event routes; returns the response, or undefined when the route is not ours. */
  async function handle({ method, pathname, user, readBody, origin }) {
    const match = pathname.match(/^\/api\/customer\/events\/([A-Za-z0-9_-]+)\/(tasks|invitation|budget)(?:\/(guests))?(?:\/([A-Za-z0-9_-]+))?$/);
    if (!match) return undefined;
    failIf(user?.role !== 'customer' || user.is_guest, 403, 'هذه الصفحة للعميل صاحب الحجز.', 'forbidden');
    const [, bookingId, area, guestsPath, itemId] = match;
    const booking = db.prepare('SELECT * FROM bookings WHERE id=? AND customer_id=?').get(bookingId, user.id);
    failIf(!booking, 404, 'حجز القاعة غير موجود.', 'not_found');
    const done = (status = 200) => ({ status, body: eventExtras(booking, origin) });

    if (area === 'budget') {
      failIf(guestsPath, 404, 'المسار غير موجود.', 'not_found');
      if (method === 'PUT' && !itemId) {
        const body = await readBody();
        db.prepare(`INSERT INTO event_budgets(booking_id,total,updated_at) VALUES(?,?,?)
          ON CONFLICT(booking_id) DO UPDATE SET total=excluded.total,updated_at=excluded.updated_at`).run(booking.id, amount(body.total, 'مبلغ الميزانية'), now());
        return done();
      }
      if (method === 'POST' && !itemId) {
        const body = await readBody();
        failIf(db.prepare('SELECT COUNT(*) AS n FROM event_budget_items WHERE booking_id=?').get(booking.id).n >= 60, 409, 'يمكن إضافة 60 بندًا كحد أقصى.', 'budget_limit');
        db.prepare('INSERT INTO event_budget_items(id,booking_id,title,planned,paid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
          .run(`EB-${token(8)}`, booking.id, text(body.title, 'اسم البند', { min: 2, max: 80 }), amount(body.planned, 'المبلغ المتوقع'), amount(body.paid, 'المبلغ المدفوع'), now(), now());
        return done(201);
      }
      const item = itemId && db.prepare('SELECT * FROM event_budget_items WHERE id=? AND booking_id=?').get(itemId, booking.id);
      failIf(itemId && !item, 404, 'البند غير موجود.', 'not_found');
      if (method === 'PATCH' && item) {
        const body = await readBody();
        db.prepare('UPDATE event_budget_items SET title=?,planned=?,paid=?,updated_at=? WHERE id=?').run(
          body.title === undefined ? item.title : text(body.title, 'اسم البند', { min: 2, max: 80 }),
          body.planned === undefined ? item.planned : amount(body.planned, 'المبلغ المتوقع'),
          body.paid === undefined ? item.paid : amount(body.paid, 'المبلغ المدفوع'), now(), item.id);
        return done();
      }
      if (method === 'DELETE' && item) {
        db.prepare('DELETE FROM event_budget_items WHERE id=?').run(item.id);
        return done();
      }
      return undefined;
    }

    if (area === 'tasks') {
      failIf(guestsPath, 404, 'المسار غير موجود.', 'not_found');
      tasksOf(booking);
      if (method === 'POST' && !itemId) {
        const body = await readBody();
        const title = text(body.title, 'المهمة', { min: 2, max: 100 });
        const due = String(body.due_date || '');
        failIf(due && !/^\d{4}-\d{2}-\d{2}$/.test(due), 400, 'تاريخ المهمة غير صالح.');
        failIf(db.prepare('SELECT COUNT(*) AS n FROM event_tasks WHERE booking_id=?').get(booking.id).n >= TASK_LIMIT, 409, `يمكن إضافة ${TASK_LIMIT} مهمة كحد أقصى.`, 'task_limit');
        const position = db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next FROM event_tasks WHERE booking_id=?').get(booking.id).next;
        db.prepare('INSERT INTO event_tasks(id,booking_id,title,due_date,done,position,created_at,updated_at) VALUES(?,?,?,?,0,?,?,?)')
          .run(`ET-${token(8)}`, booking.id, title, due, position, now(), now());
        return done(201);
      }
      const task = itemId && db.prepare('SELECT * FROM event_tasks WHERE id=? AND booking_id=?').get(itemId, booking.id);
      failIf(itemId && !task, 404, 'المهمة غير موجودة.', 'not_found');
      if (method === 'PATCH' && task) {
        const body = await readBody();
        const title = body.title === undefined ? task.title : text(body.title, 'المهمة', { min: 2, max: 100 });
        const isDone = body.done === undefined ? task.done : (body.done === true ? 1 : 0);
        db.prepare('UPDATE event_tasks SET title=?,done=?,updated_at=? WHERE id=?').run(title, isDone, now(), task.id);
        return done();
      }
      if (method === 'DELETE' && task) {
        db.prepare('DELETE FROM event_tasks WHERE id=?').run(task.id);
        return done();
      }
      return undefined;
    }

    // Invitations go out for a confirmed event only, so no guest is invited to a date that may fall through.
    if (method === 'PUT' && !guestsPath && !itemId) {
      failIf(booking.status !== 'confirmed', 409, 'تُنشأ الدعوة بعد تأكيد حجز القاعة.', 'booking_not_confirmed');
      const body = await readBody();
      const current = invitationOf(booking.id);
      const title = text(body.title ?? current?.title, 'عنوان الدعوة', { min: 2, max: 80 });
      const hosts = text(body.hosts ?? current?.hosts ?? '', 'أسماء أصحاب الدعوة', { min: 0, max: 120 });
      const message = String(body.message ?? current?.message ?? '').trim();
      failIf(message.length > 600, 400, 'نص الدعوة أطول من 600 حرف.');
      const theme = String(body.theme ?? current?.theme ?? 'classic');
      failIf(!Object.hasOwn(INVITATION_THEMES, theme), 400, 'اختر تصميمًا من القائمة.');
      if (current) {
        db.prepare('UPDATE event_invitations SET title=?,hosts=?,message=?,theme=?,updated_at=? WHERE id=?').run(title, hosts, message, theme, now(), current.id);
      } else {
        db.prepare('INSERT INTO event_invitations(id,booking_id,title,hosts,message,theme,door_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
          .run(`IN-${token(8)}`, booking.id, title, hosts, message, theme, token(), now(), now());
        audit(db, user.id, `إنشاء دعوة لمناسبة الحجز ${booking.id}`);
      }
      return done(current ? 200 : 201);
    }
    const invitation = invitationOf(booking.id);
    failIf(!invitation, 404, 'أنشئ الدعوة أولًا.', 'invitation_missing');
    if (method === 'POST' && guestsPath && !itemId) {
      failIf(booking.status !== 'confirmed', 409, 'لا تُضاف الدعوات إلا لمناسبة مؤكدة.', 'booking_not_confirmed');
      const body = await readBody();
      const list = Array.isArray(body.guests) ? body.guests : [body];
      failIf(!list.length || list.length > 100, 400, 'أضف من ضيف واحد إلى 100 ضيف في المرة.', 'invalid_guest');
      const guests = list.map((item) => readGuest(item && typeof item === 'object' ? item : {}));
      const count = db.prepare('SELECT COUNT(*) AS n FROM invitation_guests WHERE invitation_id=?').get(invitation.id).n;
      failIf(count + guests.length > GUEST_LIMIT, 409, `الحد الأقصى ${GUEST_LIMIT} دعوة للمناسبة.`, 'guest_limit');
      transaction(db, () => {
        const insert = db.prepare('INSERT INTO invitation_guests(id,invitation_id,name,phone,seats,token,created_at) VALUES(?,?,?,?,?,?,?)');
        for (const guest of guests) insert.run(`IG-${token(8)}`, invitation.id, guest.name, guest.phone, guest.seats, token(), now());
      });
      return done(201);
    }
    const guest = guestsPath && itemId && db.prepare('SELECT * FROM invitation_guests WHERE id=? AND invitation_id=?').get(itemId, invitation.id);
    failIf(guestsPath && itemId && !guest, 404, 'الضيف غير موجود.', 'not_found');
    if (method === 'PATCH' && guest) {
      const body = await readBody();
      const next = readGuest(body, guest);
      const checkedIn = body.checked_in === undefined ? guest.checked_in_at : (body.checked_in === true ? guest.checked_in_at || now() : null);
      // Fewer seats than a guest already confirmed would leave them over the limit; their answer counts down too.
      const attending = guest.response === 'yes' ? Math.min(guest.attending, next.seats) : guest.attending;
      db.prepare('UPDATE invitation_guests SET name=?,phone=?,seats=?,attending=?,checked_in_at=? WHERE id=?')
        .run(next.name, next.phone, next.seats, attending, checkedIn, guest.id);
      return done();
    }
    if (method === 'DELETE' && guest) {
      db.prepare('DELETE FROM invitation_guests WHERE id=?').run(guest.id);
      return done();
    }
    return undefined;
  }

  // ---------- Guest pages ----------

  const guestByToken = (value) => /^[A-Za-z0-9_-]{20,40}$/.test(value || '') ? db.prepare(`SELECT g.*,i.title,i.hosts,i.message,i.theme,i.door_key,i.id AS invitation_id,
      b.date,b.start,b.end,b.status AS booking_status,v.name AS venue,v.city,v.governorate,v.area,v.latitude,v.longitude,m.time_zone
    FROM invitation_guests g JOIN event_invitations i ON i.id=g.invitation_id JOIN bookings b ON b.id=i.booking_id
    JOIN venues v ON v.id=b.venue_id JOIN markets m ON m.code=v.market_code WHERE g.token=?`).get(value) : null;
  const eventOver = (guest) => guest.booking_status !== 'confirmed' || `${guest.date}T${guest.end > guest.start ? guest.end : '23:59'}:00` < localNow(guest.time_zone);
  const dateText = (date) => new Intl.DateTimeFormat('ar-OM', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`));
  const THEME_STYLES = {
    classic: ['#faf6f4', '#59172e', '#ffffff', '#38252d'],
    floral: ['#fdf1f4', '#b03a5b', '#ffffff', '#4a2430'],
    gold: ['#fbf6ea', '#8a6a1f', '#fffdf7', '#3d3220'],
    night: ['#1d1a2b', '#e2c98f', '#2a2640', '#f3eee2'],
  };
  function shell(title, body, theme = 'classic') {
    const [background, accent, card, ink] = THEME_STYLES[theme] || THEME_STYLES.classic;
    return `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>body{margin:0;background:${background};color:${ink};font-family:system-ui,Tahoma,sans-serif;line-height:1.8}
main{max-width:520px;margin:0 auto;padding:28px 18px 56px}.card{background:${card};border-radius:18px;padding:24px;box-shadow:0 6px 24px rgba(0,0,0,.08);text-align:center}
h1{color:${accent};font-size:1.6rem;margin:.2em 0}.hosts{font-weight:600}.message{white-space:pre-line}.meta{margin:18px 0;padding:14px;border-top:1px solid ${accent}33;border-bottom:1px solid ${accent}33}
.meta p{margin:4px 0}a{color:${accent}}button,.button{display:inline-block;border:0;border-radius:12px;padding:12px 22px;margin:6px;font:inherit;font-weight:700;cursor:pointer;background:${accent};color:${card};text-decoration:none}
.soft{background:transparent;color:${accent};border:2px solid ${accent}}select{font:inherit;padding:8px;border-radius:10px}.note{opacity:.8;font-size:.92rem}
.qr img{width:240px;max-width:80%;background:#fff;padding:10px;border-radius:12px}.ok{color:#1d7a46;font-weight:700}.warn{color:#b3261e;font-weight:700}
.stats{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}.stats div{background:${accent}14;border-radius:12px;padding:10px 14px}</style></head>
<body><main>${body}</main></body></html>`;
  }
  const send = (res, status, html, headers = {}) => {
    // The site sends no referrer, so a browser would post this page's forms with "Origin: null" and the origin check
    // would refuse them. same-origin keeps the address (and its token) from other sites.
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html), 'Cache-Control': 'no-store',
      'Referrer-Policy': 'same-origin', ...headers });
    res.end(html);
    return true;
  };
  const redirect = (res, location, headers = {}) => { res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', ...headers }); res.end(); return true; };
  const missing = (res) => send(res, 404, shell('الدعوة غير موجودة', '<div class="card"><h1>الرابط غير صالح</h1><p>لم نجد هذه الدعوة. تأكد من الرابط مع صاحب الدعوة.</p></div>'));
  async function readForm(req) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      failIf(raw.length > 4096, 413, 'الطلب أكبر من المسموح.', 'payload_too_large');
    }
    return new URLSearchParams(raw);
  }
  const doorCookie = (req) => {
    const pair = String(req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith('ons_door='));
    return pair ? decodeURIComponent(pair.slice('ons_door='.length)) : '';
  };
  const atDoor = (req, guest) => doorCookie(req) === `${guest.invitation_id}.${guest.door_key}`;

  async function invitePage(res, guest, origin) {
    const place = [guest.area, guest.city, guest.governorate].filter(Boolean).join('، ');
    const map = Number.isFinite(Number(guest.latitude)) && guest.latitude !== null && Number(guest.latitude) !== 0
      ? `<p><a href="https://www.google.com/maps?q=${Number(guest.latitude)},${Number(guest.longitude)}" rel="noopener">موقع القاعة على الخريطة</a></p>` : '';
    let answer = '';
    if (eventOver(guest)) {
      answer = '<p class="note">انتهت هذه المناسبة أو أُلغيت.</p>';
    } else if (guest.response === 'yes') {
      const qr = await QRCode.toDataURL(`${origin}/door/${guest.token}`, { errorCorrectionLevel: 'M', margin: 1, width: 480 });
      answer = `<p class="ok">أكدت حضورك${guest.attending > 1 ? ` مع ${guest.attending - 1} مرافق` : ''}. ننتظرك!</p>
        <div class="qr"><img src="${qr}" alt="رمز الدخول"></div><p class="note">اعرض هذا الرمز عند الباب. احتفظ بالرابط لتفتحه يوم المناسبة.</p>
        <form method="post"><input type="hidden" name="answer" value="no"><button class="soft" type="submit">لن أستطيع الحضور</button></form>`;
    } else {
      const seats = Array.from({ length: guest.seats }, (_, index) => `<option value="${index + 1}">${index + 1}</option>`).join('');
      answer = `${guest.response === 'no' ? '<p class="note">سجلنا اعتذارك. يمكنك تغيير ردك.</p>' : '<p>هل ستحضر؟</p>'}
        <form method="post"><input type="hidden" name="answer" value="yes">${guest.seats > 1 ? `<p><label>عدد الحضور <select name="attending">${seats}</select></label></p>` : ''}<button type="submit">سأحضر</button></form>
        ${guest.response === 'no' ? '' : '<form method="post"><input type="hidden" name="answer" value="no"><button class="soft" type="submit">أعتذر عن الحضور</button></form>'}`;
    }
    return send(res, 200, shell(guest.title, `<div class="card"><p class="note">دعوة خاصة إلى ${escapeHtml(guest.name)}</p><h1>${escapeHtml(guest.title)}</h1>
      ${guest.hosts ? `<p class="hosts">${escapeHtml(guest.hosts)}</p>` : ''}${guest.message ? `<p class="message">${escapeHtml(guest.message)}</p>` : ''}
      <div class="meta"><p><b>${escapeHtml(dateText(guest.date))}</b></p><p dir="ltr">${escapeHtml(guest.start)} – ${escapeHtml(guest.end)}</p>
      <p>${escapeHtml(guest.venue)}${place ? ` · ${escapeHtml(place)}` : ''}</p>${map}</div>${answer}</div>`, guest.theme));
  }

  function doorPage(res, guest, req, justChecked = false) {
    if (!atDoor(req, guest)) {
      return send(res, 200, shell('رمز دعوة', '<div class="card"><h1>رمز دعوة</h1><p>هذا رمز الدخول لمناسبة. يتحقق منه من يستقبل الضيوف بعد فتح رابط الاستقبال.</p></div>', guest.theme));
    }
    const status = guest.response !== 'yes' ? '<p class="warn">لم يؤكد هذا الضيف حضوره.</p>'
      : guest.checked_in_at && justChecked ? '<p class="ok">سُجّل دخوله الآن ✓</p>'
      : guest.checked_in_at ? `<p class="warn">دخل سابقًا الساعة ${escapeHtml(new Date(guest.checked_in_at).toLocaleTimeString('ar-OM', { hour: '2-digit', minute: '2-digit', timeZone: guest.time_zone }))}.</p>`
      : '<p class="ok">دعوة صالحة ✓</p>';
    const action = guest.checked_in_at ? '' : '<form method="post"><button type="submit">تسجيل الدخول</button></form>';
    return send(res, 200, shell('الاستقبال', `<div class="card"><p class="note">${escapeHtml(guest.title)}</p><h1>${escapeHtml(guest.name)}</h1>
      <p>الحضور المؤكد: ${guest.response === 'yes' ? guest.attending : 0} من ${guest.seats}</p>${status}${action}</div>`, guest.theme));
  }

  /** Serves /invite/… and /door/… (pages and their forms); returns true when it answered. */
  async function page(req, res, url, origin) {
    const { pathname } = url;
    const method = req.method || 'GET';
    if (!pathname.startsWith('/invite/') && !pathname.startsWith('/door/')) return false;
    if (!['GET', 'HEAD', 'POST'].includes(method)) return false;
    if (method === 'POST') verifyOrigin(req);
    const access = pathname.match(/^\/door\/access\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)$/);
    if (access && method !== 'POST') {
      const invitation = db.prepare(`SELECT i.*,b.date FROM event_invitations i JOIN bookings b ON b.id=i.booking_id WHERE i.id=? AND i.door_key=?`).get(access[1], access[2]);
      if (!invitation) return missing(res);
      const stats = totals(guestsOf(invitation.id));
      const cookie = `ons_door=${encodeURIComponent(`${invitation.id}.${invitation.door_key}`)}; Path=/door; Max-Age=${3 * 86_400}; HttpOnly; SameSite=Lax${secureCookies ? '; Secure' : ''}`;
      return send(res, 200, shell('وضع الاستقبال', `<div class="card"><h1>وضع الاستقبال مفعّل</h1><p>${escapeHtml(invitation.title)} · <bdi>${escapeHtml(invitation.date)}</bdi></p>
        <p>امسح رمز كل ضيف بكاميرا هذا الهاتف، فتفتح صفحته هنا وتسجل دخوله.</p>
        <div class="stats"><div>المؤكدون<br><b>${stats.attending}</b></div><div>دخلوا<br><b>${stats.checked_in}</b></div><div>بانتظار الرد<br><b>${stats.pending}</b></div></div></div>`, invitation.theme), { 'Set-Cookie': cookie });
    }
    const match = pathname.match(/^\/(invite|door)\/([A-Za-z0-9_-]+)$/);
    if (!match) return missing(res);
    const guest = guestByToken(match[2]);
    if (!guest) return missing(res);
    if (match[1] === 'invite') {
      if (method === 'POST') {
        const form = await readForm(req);
        if (!eventOver(guest)) {
          const answer = form.get('answer') === 'yes' ? 'yes' : 'no';
          const attending = answer === 'yes' ? Math.min(guest.seats, Math.max(1, Number.parseInt(form.get('attending') || '1', 10) || 1)) : 0;
          db.prepare('UPDATE invitation_guests SET response=?,attending=?,responded_at=? WHERE id=?').run(answer, attending, now(), guest.id);
        }
        return redirect(res, `/invite/${guest.token}`);
      }
      return invitePage(res, guest, origin);
    }
    if (method === 'POST') {
      await readForm(req);
      if (!atDoor(req, guest)) return doorPage(res, guest, req);
      if (guest.response === 'yes' && !guest.checked_in_at && !eventOver(guest)) {
        db.prepare('UPDATE invitation_guests SET checked_in_at=? WHERE id=? AND checked_in_at IS NULL').run(now(), guest.id);
      }
      return redirect(res, `/door/${guest.token}?done=1`);
    }
    return doorPage(res, guest, req, url.searchParams.get('done') === '1');
  }

  return { checkPlan, holdPlan, run, heldServices, eventExtras, handle, page };
}
