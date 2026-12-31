// Numbers for a venue owner: how full the coming months are, which days and months are asked for,
// how requests end, how far ahead customers book, who waits for taken dates, and plain suggestions
// for seasonal pricing drawn from those numbers. Read-only; nothing here changes a price by itself.

const WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const HELD = "('pending','awaiting_payment','confirmed')";

const monthKey = (date) => date.slice(0, 7);
const shiftMonth = (month, offset) => {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
};
const daysIn = (month) => {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
};
export const monthLabel = (month) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** todayFor(venueId) is the venue's date in its market; demand(venueId, from) the waiting list per date. */
export function createOwnerInsights({ db, HttpError, todayFor, demand }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };

  function venueInsights(venue) {
    const today = todayFor(venue.id);
    const thisMonth = monthKey(today);
    const bookedDates = new Set(db.prepare(`SELECT DISTINCT date FROM bookings WHERE venue_id=? AND date>? AND status IN ${HELD}`)
      .all(venue.id, today).map((row) => row.date));
    const blockedDates = new Set(db.prepare('SELECT date FROM venue_unavailable_dates WHERE venue_id=? AND date>?').all(venue.id, today).map((row) => row.date));

    const upcoming = Array.from({ length: 6 }, (_, index) => {
      const month = shiftMonth(thisMonth, index);
      const first = index === 0 ? Number(today.slice(8, 10)) + 1 : 1;
      const dates = Array.from({ length: Math.max(0, daysIn(month) - first + 1) }, (_, day) => `${month}-${String(first + day).padStart(2, '0')}`);
      const booked = dates.filter((date) => bookedDates.has(date)).length;
      const blocked = dates.filter((date) => blockedDates.has(date) && !bookedDates.has(date)).length;
      const open = dates.length - blocked;
      return { month, label: monthLabel(month), days: dates.length, booked, blocked, occupancy: percent(booked, open) };
    });

    const yearAgo = `${shiftMonth(thisMonth, -11)}-01`;
    const pastRows = db.prepare(`SELECT substr(date,1,7) AS month,COUNT(*) AS bookings,COALESCE(SUM(price),0) AS revenue FROM bookings
      WHERE venue_id=? AND status='confirmed' AND date>=? AND date<=? GROUP BY month`).all(venue.id, yearAgo, today);
    const past = Array.from({ length: 12 }, (_, index) => {
      const month = shiftMonth(thisMonth, index - 11);
      const row = pastRows.find((item) => item.month === month);
      return { month, label: monthLabel(month), bookings: row ? Number(row.bookings) : 0, revenue: row ? Number(Number(row.revenue).toFixed(3)) : 0 };
    });

    // Weekdays of every request that was not refused, over the last year and what is booked ahead.
    const weekdayCounts = Array(7).fill(0);
    for (const row of db.prepare(`SELECT date FROM bookings WHERE venue_id=? AND date>=? AND status IN ${HELD}`).all(venue.id, yearAgo)) {
      weekdayCounts[new Date(`${row.date}T12:00:00Z`).getUTCDay()] += 1;
    }
    const weekdays = WEEKDAYS.map((label, day) => ({ day, label, bookings: weekdayCounts[day] }));

    const since = new Date(Date.parse(`${today}T00:00:00Z`) - 180 * 86_400_000).toISOString();
    const funnel = db.prepare(`SELECT COUNT(*) AS requests,
        SUM(status='confirmed') AS confirmed, SUM(status='rejected') AS rejected, SUM(status='cancelled') AS cancelled,
        SUM(status IN ('pending','awaiting_payment')) AS open
      FROM bookings WHERE venue_id=? AND created_at>=?`).get(venue.id, since);
    const lead = db.prepare(`SELECT AVG(julianday(date)-julianday(substr(created_at,1,10))) AS days FROM bookings
      WHERE venue_id=? AND status='confirmed' AND created_at>=?`).get(venue.id, since).days;
    const waiting = demand(venue.id, today);

    return {
      venue_id: venue.id, venue: venue.name, price: Number(venue.price), today, upcoming, past, weekdays,
      funnel: {
        requests: Number(funnel.requests || 0), confirmed: Number(funnel.confirmed || 0), rejected: Number(funnel.rejected || 0),
        cancelled: Number(funnel.cancelled || 0), open: Number(funnel.open || 0),
        acceptance: percent(Number(funnel.confirmed || 0), Number(funnel.requests || 0) - Number(funnel.open || 0)),
      },
      lead_days: lead === null || lead === undefined ? null : Math.round(Number(lead)),
      waitlist: waiting,
      suggestions: suggestionsFor({ upcoming, past, weekdays, waiting, lead }),
    };
  }

  function suggestionsFor({ upcoming, past, weekdays, waiting, lead }) {
    const tips = [];
    for (const month of upcoming.slice(0, 4)) {
      if (month.days >= 7 && month.occupancy >= 70) {
        tips.push({ kind: 'raise', text: `الطلب مرتفع في ${month.label} (${month.occupancy}% محجوز). يمكنك رفع سعر الأيام المتبقية فيه 10–15%.` });
      } else if (month.days >= 14 && month.occupancy < 20 && upcoming.indexOf(month) <= 2) {
        tips.push({ kind: 'offer', text: `الإشغال منخفض في ${month.label} (${month.occupancy}%). جرّب عرضًا أو خصمًا لهذا الشهر لجذب الحجوزات.` });
      }
    }
    const busyDates = waiting.filter((row) => row.waiting >= 2);
    if (busyDates.length) {
      tips.push({ kind: 'raise', text: `${busyDates.length === 1 ? 'تاريخ واحد' : `${busyDates.length} تواريخ`} عليها عملاء في قائمة الانتظار، أقربها ${busyDates.map((row) => row.date).sort()[0]}. هذا دليل على طلب يفوق المتاح في تلك الفترة.` });
    }
    const ranked = [...weekdays].sort((a, b) => b.bookings - a.bookings);
    const total = weekdays.reduce((sum, day) => sum + day.bookings, 0);
    if (total >= 5 && ranked[0].bookings >= 2 * Math.max(1, ranked[3].bookings)) {
      tips.push({ kind: 'weekday', text: `أكثر الأيام طلبًا: ${ranked[0].label} و${ranked[1].label}. سعر أعلى لها وأقل لبقية الأسبوع يوزع الحجوزات.` });
    }
    const peak = [...past].sort((a, b) => b.bookings - a.bookings)[0];
    if (peak && peak.bookings >= 3) {
      tips.push({ kind: 'season', text: `أعلى شهر حجوزات في السنة الماضية كان ${peak.label} (${peak.bookings} حجوزات). جهّز أسعار موسمه القادم مبكرًا.` });
    }
    if (lead !== null && lead !== undefined && Number(lead) >= 45) {
      tips.push({ kind: 'lead', text: `يحجز عملاؤك قبل المناسبة بنحو ${Math.round(Number(lead))} يومًا، فحدّث الأسعار والعروض قبل ذلك بوقت كافٍ.` });
    }
    if (!tips.length) tips.push({ kind: 'info', text: 'لا توجد بيانات كافية لاقتراحات بعد. تظهر الاقتراحات مع زيادة الحجوزات.' });
    return tips;
  }

  /** Handles GET /api/owner/insights; returns the response, or undefined when the route is not ours. */
  function handle({ method, pathname, user, searchParams }) {
    if (method !== 'GET' || pathname !== '/api/owner/insights') return undefined;
    failIf(user?.role !== 'owner', 403, 'هذه الإحصاءات لأصحاب القاعات.', 'forbidden');
    const venues = db.prepare("SELECT id,name,price FROM venues WHERE owner_id=? AND status<>'deleted' ORDER BY created_at").all(user.id);
    const venueId = searchParams.get('venue_id') || '';
    const chosen = venueId ? venues.filter((venue) => venue.id === venueId) : venues;
    failIf(venueId && !chosen.length, 404, 'القاعة غير موجودة.', 'not_found');
    return { status: 200, body: { venues: venues.map(({ id, name }) => ({ id, name })), insights: chosen.map(venueInsights) } };
  }

  return { handle };
}
