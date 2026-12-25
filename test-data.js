import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fail } from './http-error.js';
import { passwordProblems } from './password-policy.js';

/** Drawn sample pictures served from /samples (marked "صورة تجريبية"); JPEG so the app can show them too. */
export const SAMPLE_IMAGES = [...Array.from({ length: 10 }, (_, index) => `venue-${index + 1}.jpg`), ...Array.from({ length: 10 }, (_, index) => `service-${index + 1}.jpg`)];
const sampleSize = (name) => { try { return statSync(fileURLToPath(new URL(`./samples/${name}`, import.meta.url))).size; } catch { return 1; } };

/**
 * Sample venues and services for trying the site and the app before the real launch.
 * The administrator creates them with one button and removes them, with everything made on them, with another.
 * They belong to two test accounts whose password the administrator chooses, so the owner and provider sides can be tried too.
 */

const SETTING_KEY = 'test_data';
export const TEST_OWNER_EMAIL = 'test.owner@ons.invalid';
export const TEST_PROVIDER_EMAIL = 'test.provider@ons.invalid';
const TAG = '[تجربة]';

const VENUES = [
  ['قاعة الياسمين', 'محافظة مسقط', 'السيب', 'الموالح', 350, 450, 'قاعة مناسبات'],
  ['قصر اللؤلؤة', 'محافظة مسقط', 'بوشر', 'الخوير', 600, 1200, 'قصر أفراح'],
  ['قاعة النخيل', 'محافظة ظفار', 'صلالة', 'الحافة', 300, 380, 'قاعة مناسبات'],
  ['قاعة الريم', 'محافظة الداخلية', 'نزوى', 'فرق', 250, 300, 'قاعة مناسبات'],
  ['قاعة الصفاء', 'محافظة شمال الباطنة', 'صحار', 'الطريف', 400, 420, 'قاعة مناسبات'],
  ['استراحة الواحة', 'محافظة جنوب الباطنة', 'بركاء', 'الصومحان', 150, 200, 'استراحة'],
  ['قاعة الفيروز', 'محافظة شمال الشرقية', 'إبراء', 'اليحمدي', 220, 260, 'قاعة مناسبات'],
  ['قاعة المرجان', 'محافظة جنوب الشرقية', 'صور', 'العيجة', 280, 330, 'قاعة مناسبات'],
  ['قاعة الندى', 'محافظة البريمي', 'البريمي', 'الخضراء', 200, 240, 'قاعة مناسبات'],
  ['قاعة السحاب', 'محافظة الظاهرة', 'عبري', 'العراقي', 320, 350, 'قاعة مناسبات'],
];

const SERVICES = [
  ['photography', 'تصوير فوتوغرافي للأعراس', 'تصوير كامل الحفل مع ألبوم مطبوع.', 150],
  ['photography', 'تصوير فيديو سينمائي', 'فيديو مونتاج بجودة عالية وفيلم قصير للحفل.', 250],
  ['photography', 'تصوير جوي بالدرون', 'لقطات جوية للقاعة والزفة.', 120],
  ['hospitality', 'ضيافة القهوة والتمر', 'مقهوِجية وتقديم القهوة العمانية والتمر طوال الحفل.', 90],
  ['hospitality', 'بوفيه عشاء ١٠٠ شخص', 'بوفيه متكامل مع الحلويات والمشروبات.', 650],
  ['hospitality', 'ركن الحلويات والكيك', 'تنسيق طاولة حلويات وكيكة الحفل.', 180],
  ['hospitality', 'عصائر ومشروبات باردة', 'ركن عصائر طازجة طوال الحفل.', 110],
  ['wedding_cars', 'سيارة زفة فاخرة', 'سيارة فاخرة مع سائق وزينة كاملة.', 200, 'مرسيدس S-Class', 'زينة ورد طبيعي'],
  ['wedding_cars', 'سيارة كلاسيكية للعروسين', 'سيارة كلاسيكية للتصوير والزفة.', 170, 'سيارة كلاسيكية', 'زينة شرائط وورد'],
  ['wedding_cars', 'موكب زفة ٣ سيارات', 'ثلاث سيارات مزينة لموكب العروسين.', 420, 'دفع رباعي', 'زينة موحدة للموكب'],
];


export function createTestData({ db, getNow, transaction, passwordHash, nextVenueNumber, randomId, audit, livePayments }) {
  /** The saved ids, plus any venue or service the test accounts added themselves while trying the site. */
  const load = () => {
    const row = db.prepare('SELECT value FROM platform_settings WHERE key=?').get(SETTING_KEY);
    let data = null;
    try { data = row ? JSON.parse(row.value) : null; } catch { data = null; }
    if (!data) return null;
    const ownVenues = db.prepare('SELECT id FROM venues WHERE owner_id=?').all(data.owner_id).map((venue) => venue.id);
    const ownServices = db.prepare('SELECT id FROM provider_services WHERE provider_id=?').all(data.provider_id).map((service) => service.id);
    return {
      ...data,
      venue_ids: [...new Set([...data.venue_ids, ...ownVenues])],
      service_ids: [...new Set([...data.service_ids, ...ownServices])],
    };
  };

  const placeholders = (values) => values.map(() => '?').join(',');

  function bookingIds(data) {
    const venueBookings = data.venue_ids.length
      ? db.prepare(`SELECT id FROM bookings WHERE venue_id IN (${placeholders(data.venue_ids)})`).all(...data.venue_ids).map((row) => row.id) : [];
    const serviceBookings = db.prepare(`SELECT id FROM service_bookings WHERE provider_id=?
      ${data.service_ids.length ? `OR service_id IN (${placeholders(data.service_ids)})` : ''}
      ${venueBookings.length ? `OR venue_booking_id IN (${placeholders(venueBookings)})` : ''}`)
      .all(data.provider_id, ...data.service_ids, ...venueBookings).map((row) => row.id);
    return { venueBookings, serviceBookings };
  }

  /** What the admin page shows: whether sample data exists, and how much was made on it. */
  function status() {
    const data = load();
    if (!data) return { active: false };
    const { venueBookings, serviceBookings } = bookingIds(data);
    return {
      active: true, created_at: data.created_at, venues: data.venue_ids.length, services: data.service_ids.length,
      bookings: venueBookings.length + serviceBookings.length, owner_email: TEST_OWNER_EMAIL, provider_email: TEST_PROVIDER_EMAIL,
    };
  }

  async function create(actorId, password) {
    if (load()) fail(409, 'البيانات التجريبية موجودة. احذفها أولًا لإنشائها من جديد.', 'test_data_exists');
    if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
      fail(400, 'اختر كلمة مرور للحسابات التجريبية من 10 أحرف على الأقل.', 'invalid_password');
    }
    const problems = passwordProblems(password, { minimum: 10 });
    if (problems.length) fail(400, `كلمة المرور ضعيفة: ${problems.join('، و')}.`, 'weak_password');
    const taken = db.prepare('SELECT 1 FROM users WHERE email IN (?,?) LIMIT 1').get(TEST_OWNER_EMAIL, TEST_PROVIDER_EMAIL);
    if (taken) fail(409, 'حسابات التجربة موجودة من قبل. احذف البيانات التجريبية أولًا.', 'test_data_exists');
    const hash = await passwordHash(password);
    return transaction(db, () => {
      const timestamp = getNow().toISOString();
      const ownerId = randomId();
      const providerId = randomId();
      const insertUser = db.prepare('INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)');
      insertUser.run(ownerId, `${TAG} صاحب قاعات`, TEST_OWNER_EMAIL, hash, 'owner', timestamp);
      insertUser.run(providerId, `${TAG} مقدم خدمات`, TEST_PROVIDER_EMAIL, hash, 'provider', timestamp);

      const types = new Set(db.prepare('SELECT name FROM venue_types WHERE active=1 AND deleted=0').all().map((row) => row.name));
      const fallbackType = [...types][0] || 'قاعة مناسبات';
      const insertVenue = db.prepare(`INSERT INTO venues(id,venue_number,governorate,name,city,area,capacity,price,type,features,packages,
          market_code,owner_id,status,image_path,policies,bank_name,bank_account_name,bank_iban,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,'OM',?,'active',?,?,?,?,?,?,?)`);
      const venueIds = VENUES.map(([name, governorate, city, area, capacity, price, type], index) => {
        const id = `test-venue-${randomId(6)}`;
        insertVenue.run(id, nextVenueNumber(db), governorate, `${TAG} ${name}`, city, area, capacity, price, types.has(type) ? type : fallbackType,
          JSON.stringify(['مواقف مجانية', 'تكييف مركزي', index % 2 ? 'قسم نساء منفصل' : 'إضاءة وصوتيات']),
          JSON.stringify([
            { name: 'الباقة الأساسية', price, includes: ['القاعة', 'الكراسي والطاولات'] },
            { name: 'الباقة الكاملة', price: price + 150, includes: ['القاعة', 'الكوشة', 'الضيافة'] },
          ]),
          ownerId, `/samples/venue-${index + 1}.jpg`, 'قاعة تجريبية لاختبار الموقع قبل الإطلاق، وأي حجز عليها للتجربة فقط.',
          'بنك تجريبي', 'حساب تجريبي', 'OM00TEST0000000000000001', timestamp, timestamp);
        return id;
      });

      const categories = [...new Set(SERVICES.map(([category]) => category))];
      for (const category of categories) db.prepare('INSERT OR IGNORE INTO provider_categories(user_id,category) VALUES(?,?)').run(providerId, category);
      db.prepare('INSERT OR IGNORE INTO provider_commissions(provider_id,rate) VALUES(?,10)').run(providerId);
      db.prepare(`INSERT INTO provider_profiles(user_id,bio,governorates,updated_at) VALUES(?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET bio=excluded.bio,governorates=excluded.governorates,updated_at=excluded.updated_at`)
        .run(providerId, 'مقدم خدمات تجريبي لاختبار الموقع قبل الإطلاق.', '[]', timestamp);
      const insertService = db.prepare(`INSERT INTO provider_services(id,provider_id,category,name,description,vehicle_type,decoration_package,price,
          start,end,cancellation_policy,cancellation_days,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'16:00','23:00','deadline',3,1,?,?)`);
      // Each service gets its own approved picture in the provider's portfolio.
      const insertPicture = db.prepare(`INSERT INTO provider_portfolio_media(id,provider_id,service_id,name,path,mime_type,size,status,created_at,reviewed_at)
        VALUES(?,?,?,?,?,'image/jpeg',?,'approved',?,?)`);
      const serviceIds = SERVICES.map(([category, name, description, price, vehicle = '', decoration = ''], index) => {
        const id = `test-service-${randomId(6)}`;
        insertService.run(id, providerId, category, `${TAG} ${name}`, description, vehicle, decoration, price, timestamp, timestamp);
        const picture = `service-${index + 1}.jpg`;
        insertPicture.run(`test-media-${randomId(6)}`, providerId, id, picture, `/samples/${picture}`, sampleSize(picture), timestamp, timestamp);
        return id;
      });

      const data = { owner_id: ownerId, provider_id: providerId, venue_ids: venueIds, service_ids: serviceIds, created_at: timestamp };
      db.prepare('INSERT INTO platform_settings(key,value,updated_at) VALUES(?,?,?)').run(SETTING_KEY, JSON.stringify(data), timestamp);
      audit(db, actorId, `إنشاء بيانات تجريبية: ${venueIds.length} قاعات و${serviceIds.length} خدمات`);
      return status();
    });
  }

  // ---------- removal ----------

  const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((row) => row.name);
  const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;
  const chunks = (values, size = 400) => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size));

  /**
   * Deletes the rows of a table whose column holds one of the values, after first deleting or clearing
   * every row of another table that points at them, so the foreign keys never block the delete.
   */
  function purge(table, column, values, depth = 0) {
    const unique = [...new Set(values.filter((value) => value !== null && value !== undefined))];
    if (!unique.length) return 0;
    if (depth > 10) fail(500, 'تعذر حذف البيانات التجريبية لارتباطها ببيانات كثيرة.', 'test_data_too_deep');
    for (const child of tables()) {
      for (const key of db.prepare("SELECT * FROM pragma_foreign_key_list(?)").all(child)) {
        if (key.table !== table) continue;
        const target = key.to || db.prepare("SELECT name FROM pragma_table_info(?) WHERE pk=1").get(table)?.name || 'rowid';
        const targets = target === column ? unique : chunks(unique).flatMap((part) => db.prepare(
          `SELECT ${quote(target)} AS value FROM ${quote(table)} WHERE ${quote(column)} IN (${placeholders(part)})`).all(...part).map((row) => row.value));
        if (!targets.length || (child === table && key.from === column)) continue;
        if (String(key.on_delete).toUpperCase() === 'SET NULL') {
          for (const part of chunks(targets)) db.prepare(`UPDATE ${quote(child)} SET ${quote(key.from)}=NULL WHERE ${quote(key.from)} IN (${placeholders(part)})`).run(...part);
        } else {
          purge(child, key.from, targets, depth + 1);
        }
      }
    }
    let deleted = 0;
    for (const part of chunks(unique)) deleted += db.prepare(`DELETE FROM ${quote(table)} WHERE ${quote(column)} IN (${placeholders(part)})`).run(...part).changes;
    return deleted;
  }

  /** Rows that name a test booking without a foreign key: payment attempts, Thawani sessions, review requests. */
  function purgeLooseReferences(ids) {
    if (!ids.length) return;
    for (const table of tables()) {
      const columns = db.prepare("SELECT name FROM pragma_table_info(?)").all(table).map((row) => row.name);
      for (const column of ['booking_id', 'venue_booking_id', 'service_booking_id']) {
        if (!columns.includes(column) || ['bookings', 'service_bookings'].includes(table)) continue;
        purge(table, column, ids);
      }
    }
  }

  function remove(actorId) {
    const data = load();
    if (!data) fail(404, 'لا توجد بيانات تجريبية.', 'test_data_missing');
    return transaction(db, () => {
      const { venueBookings, serviceBookings } = bookingIds(data);
      const paid = [
        ...(venueBookings.length ? db.prepare(`SELECT id FROM bookings WHERE payment_status='paid' AND id IN (${placeholders(venueBookings)})`).all(...venueBookings) : []),
        ...(serviceBookings.length ? db.prepare(`SELECT id FROM service_bookings WHERE payment_status='paid' AND id IN (${placeholders(serviceBookings)})`).all(...serviceBookings) : []),
      ];
      // Money really paid on a test booking has to go back to the customer before its record goes.
      if (livePayments() && paid.length) {
        fail(409, `على البيانات التجريبية ${paid.length} حجوزات مدفوعة بمبالغ حقيقية. ألغها وأرجع المبالغ ثم احذف.`, 'test_data_paid');
      }
      purgeLooseReferences([...venueBookings, ...serviceBookings]);
      purge('service_bookings', 'id', serviceBookings);
      purge('bookings', 'id', venueBookings);
      const venues = purge('venues', 'id', data.venue_ids);
      const services = purge('provider_services', 'id', data.service_ids);
      purge('users', 'id', [data.owner_id, data.provider_id]);
      db.prepare('DELETE FROM platform_settings WHERE key=?').run(SETTING_KEY);
      audit(db, actorId, `حذف البيانات التجريبية: ${venues} قاعات و${services} خدمات و${venueBookings.length + serviceBookings.length} حجوزات`);
      return { removed: { venues, services, bookings: venueBookings.length + serviceBookings.length } };
    });
  }

  return { status, create, remove };
}
