// Trust badges on venue cards, and how quickly the owner usually answers:
//  - verified: the administrator checked the venue's licence and visited or confirmed it;
//  - quick: the owner answered at least 80% of new chats and booking requests within 24 hours (at least 3 of them
//    in the last 90 days);
//  - top: rated 4.5 or more from at least 5 reviews of real bookings.

export const BADGE_LABELS = { verified: 'قاعة موثّقة', quick: 'سريع الرد', top: 'الأعلى تقييمًا' };

export function ensureVenueBadgeSchema(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(venues)').all().map((column) => column.name));
  if (!columns.has('verified')) db.exec('ALTER TABLE venues ADD COLUMN verified INTEGER NOT NULL DEFAULT 0');
  const bookingColumns = new Set(db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name));
  if (!bookingColumns.has('responded_at')) db.exec("ALTER TABLE bookings ADD COLUMN responded_at TEXT NOT NULL DEFAULT ''");
}

/** "Usually answers within an hour", from the median answer time in hours. */
export function responseLabel(medianHours) {
  if (medianHours === null || medianHours === undefined || !Number.isFinite(medianHours)) return '';
  if (medianHours <= 1) return 'يرد عادةً خلال ساعة';
  if (medianHours <= 6) return 'يرد عادةً خلال ساعات';
  if (medianHours <= 24) return 'يرد عادةً خلال يوم';
  return 'يرد عادةً خلال أيام';
}

export function createVenueBadges({ db, HttpError, audit, responseStats }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };

  /** Adds badges and response_label to each venue; one look per owner. */
  function decorateVenues(venues) {
    const byOwner = new Map();
    for (const venue of venues || []) {
      const badges = [];
      if (Number(venue.verified)) badges.push('verified');
      let stats = null;
      if (venue.owner_id) {
        if (!byOwner.has(venue.owner_id)) byOwner.set(venue.owner_id, responseStats(venue.owner_id));
        stats = byOwner.get(venue.owner_id);
        if (stats.count >= 3 && stats.within24 >= 0.8) badges.push('quick');
      }
      if (Number(venue.rating) >= 4.5 && Number(venue.reviews) >= 5) badges.push('top');
      venue.verified = Boolean(Number(venue.verified));
      venue.badges = badges;
      venue.response_label = stats && stats.count >= 3 ? responseLabel(stats.medianHours) : '';
    }
    return venues;
  }

  async function handle({ method, pathname, user, readBody }) {
    const match = pathname.match(/^\/api\/admin\/venues\/([A-Za-z0-9_-]+)\/verified$/);
    if (!match || method !== 'PUT') return undefined;
    failIf(user?.role !== 'admin', 403, 'للإدارة فقط.', 'forbidden');
    const venue = db.prepare('SELECT id,name FROM venues WHERE id=?').get(match[1]);
    failIf(!venue, 404, 'القاعة غير موجودة.', 'not_found');
    const { verified } = await readBody();
    failIf(typeof verified !== 'boolean', 400, 'حدد حالة التوثيق.', 'invalid_verified');
    db.prepare('UPDATE venues SET verified=?,updated_at=? WHERE id=?').run(verified ? 1 : 0, new Date().toISOString(), venue.id);
    audit(db, user.id, `${verified ? 'توثيق' : 'إلغاء توثيق'} القاعة «${venue.name}»`);
    return { status: 200, body: { verified } };
  }

  return { decorateVenues, handle };
}
