import { createHash, randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureEnterpriseSchema, handleEnterpriseApi } from './enterprise/enterprise.js';
import { createThawaniCredentialStore, ensureThawaniSchema, isThawaniEncryptionKey } from './enterprise/thawani.js';
import { HttpError, failIf as httpErrorIf } from './http-error.js';
import { ADMIN_PASSWORD_MINIMUM, passwordProblems } from './password-policy.js';
import { sendEmail, sendEmailOtp } from './messaging.js';
import { DEFAULT_PHONE_COUNTRIES, PHONE_RULES, normalizePhoneFor, phoneCountriesFrom, phoneHint, phoneValid } from './phone-rules.js';
import { backupDatabase, databaseSnapshot } from './database-backup.js';
import {
  applyPendingRestore, compareWithLive, discardUpload, inspectCopy, queueRestore, readUpload, receiveUpload, RESTORE_PHRASE, restorePaths, saveUploadMeta,
} from './database-restore.js';
import { createSchema, dbTransaction, migrateProviderCategoryConstraints } from './database-schema.js';
import { createThawaniCheckout, ensureThawaniCheckoutSchema } from './thawani-checkout.js';
import { createOmpayCheckout, ensureOmpayCheckoutSchema, SETTLEMENT_ID } from './ompay-checkout.js';
import { createServiceReview, ensureServiceReviewSchema, serviceForAdmin, serviceForProvider } from './service-review.js';
import {
  findPublicVenue, legalKeyFromPath, renderAccountDeletionPage, renderLegalPage, renderRobots, renderSitemap, renderVenuePage, venueIdFromPath,
} from './public-pages.js';
import { renderSeoPage, seoPageFromPath, seoSitemapPaths } from './seo-pages.js';
import { createSiteContent, ensureSiteContentSchema } from './site-content.js';
import { assertFacilitiesAllowed, createFacilities, ensureFacilitiesSchema, loadFacilities, renameVenueTypeInFacilities } from './venue-facilities.js';
import { createReviewCriteria, ensureReviewCriteriaSchema, loadReviewCriteria, scoreReview } from './review-criteria.js';
import { createLaunchReset } from './launch-reset.js';
import { createWaitlist, ensureWaitlistSchema } from './venue-waitlist.js';
import { createEventPlanner, ensureEventPlannerSchema } from './event-planner.js';
import { createOwnerInsights } from './owner-insights.js';
import { createVenueVideos, ensureVenueVideosSchema } from './venue-videos.js';
import { createSiteInfo, ensureSiteInfoSchema, legalDocumentsFor, legalFooterLinks } from './site-info.js';
import { createCodeLimiter, findRecoverableUser, resetPassword } from './password-recovery.js';
import { loadPeriodReport } from './admin-report.js';
import { SETTLEMENT_HOURS, createBookingLifecycle, ensureBookingLifecycleSchema } from './booking-lifecycle.js';
import { createAdminTwoFactor, ensureAdminTwoFactorSchema } from './admin-two-factor.js';
import { AD_IMAGE_BODY_LIMIT, createOwnerPackages, ensureOwnerPackagesSchema } from './owner-packages.js';
import { createTestData, SAMPLE_IMAGES } from './test-data.js';
import { AUDIENCES as PUSH_AUDIENCES, createWhatsAppReviews, ensureWhatsAppSchema } from './whatsapp-reviews.js';
import { createFirebasePush, readWebPushConfig } from './firebase-push.js';
import { ensureBookingPriceColumns, parsePricingRules, priceForDate, validatePricingRules } from './pricing-rules.js';
import { createPromoCodes, ensurePromoSchema } from './promo-codes.js';
import { createConversations, ensureConversationSchema } from './conversations.js';
import { createFamilyFavorites, ensureFamilyFavoritesSchema } from './family-favorites.js';
import { createVenueCalendar, ensureVenueCalendarSchema } from './venue-calendar.js';
import { createVenueBadges, ensureVenueBadgeSchema } from './venue-badges.js';

export { HttpError };

const scrypt = promisify(scryptCallback);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
// The admin panel is a separate web app: it signs in at /api/admin/login, uses its own
// cookies and must send this header, so admin sessions never work on the public site
// and public sessions never work in the panel.
const PANEL_HEADER = 'x-ons-panel';
const COOKIE_NAMES = {
  public: { session: 'riwaq_session', csrf: 'riwaq_csrf' },
  admin: { session: 'riwaq_admin_session', csrf: 'riwaq_admin_csrf' },
};

function sessionScope(req) {
  return req.headers[PANEL_HEADER] === 'admin' ? 'admin' : 'public';
}
const MAX_JSON_BYTES = 48 * 1024;
const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;
// Venue photos are shrunk before they are sent; this stops an older app or a script storing camera originals.
const MAX_VENUE_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const MAX_OWNER_APPLICATION_IMAGES = 8;
const MAX_OWNER_APPLICATION_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_OWNER_APPLICATION_JSON_BYTES = MAX_JSON_BYTES
  + Math.ceil(MAX_OWNER_APPLICATION_IMAGES * MAX_OWNER_APPLICATION_IMAGE_BYTES * 4 / 3);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const AD_PLACEMENTS = new Set(['search_top', 'search_inline', 'offers']);
const PAYMENT_GATEWAY_PROVIDERS = new Set(['thawani', 'custom']);
let PROVIDER_CATEGORIES = new Set(['photography', 'hospitality', 'wedding_cars']);

const OMAN_GOVERNORATES = {
  'محافظة مسقط': ['مسقط', 'مطرح', 'العامرات', 'بوشر', 'السيب', 'قريات'],
  'محافظة ظفار': ['صلالة', 'طاقة', 'مرباط', 'رخيوت', 'ثمريت', 'ضلكوت', 'المزيونة', 'مقشن', 'شليم وجزر الحلانيات', 'سدح'],
  'محافظة مسندم': ['خصب', 'دبا', 'بخا', 'مدحاء'],
  'محافظة البريمي': ['البريمي', 'محضة', 'السنينة'],
  'محافظة الداخلية': ['نزوى', 'بهلاء', 'منح', 'الحمراء', 'أدم', 'إزكي', 'سمائل', 'بدبد', 'الجبل الأخضر'],
  'محافظة شمال الباطنة': ['صحار', 'شناص', 'لوى', 'صحم', 'الخابورة', 'السويق'],
  'محافظة جنوب الباطنة': ['الرستاق', 'العوابي', 'المصنعة', 'بركاء', 'نخل', 'وادي المعاول'],
  'محافظة شمال الشرقية': ['إبراء', 'المضيبي', 'بدية', 'القابل', 'وادي بني خالد', 'دماء والطائيين', 'سناو'],
  'محافظة جنوب الشرقية': ['صور', 'الكامل والوافي', 'جعلان بني بوحسن', 'جعلان بني بوعلي', 'مصيرة'],
  'محافظة الظاهرة': ['عبري', 'ينقل', 'ضنك'],
  'محافظة الوسطى': ['هيماء', 'محوت', 'الدقم', 'الجازر'],
};

const OMAN_WILAYAS = Object.values(OMAN_GOVERNORATES).flat();

const INITIAL_MARKETS = [
  { code: 'OM', name: 'سلطنة عُمان', currency_code: 'OMR', symbol: 'ر.ع.', tax: 5, time_zone: 'Asia/Muscat', cities: OMAN_WILAYAS, active: 1 },
  { code: 'SA', name: 'المملكة العربية السعودية', currency_code: 'SAR', symbol: 'ر.س.', tax: 15, time_zone: 'Asia/Riyadh', cities: ['الرياض', 'جدة', 'الدمام', 'مكة المكرمة'], active: 0 },
  { code: 'AE', name: 'الإمارات العربية المتحدة', currency_code: 'AED', symbol: 'د.إ.', tax: 5, time_zone: 'Asia/Dubai', cities: ['دبي', 'أبوظبي', 'الشارقة'], active: 0 },
  { code: 'KW', name: 'دولة الكويت', currency_code: 'KWD', symbol: 'د.ك.', tax: 0, time_zone: 'Asia/Kuwait', cities: ['مدينة الكويت', 'حولي', 'الفروانية', 'الأحمدي', 'الجهراء', 'مبارك الكبير'], active: 0 },
  { code: 'QA', name: 'دولة قطر', currency_code: 'QAR', symbol: 'ر.ق.', tax: 0, time_zone: 'Asia/Qatar', cities: ['الدوحة', 'الريان', 'الوكرة', 'الخور'], active: 0 },
  { code: 'BH', name: 'مملكة البحرين', currency_code: 'BHD', symbol: 'د.ب.', tax: 10, time_zone: 'Asia/Bahrain', cities: ['المنامة', 'المحرق', 'الرفاع', 'مدينة عيسى'], active: 0 },
];

const INITIAL_VENUE_TYPES = ['قاعة مناسبات', 'قصر أفراح', 'حديقة مناسبات', 'استراحة'];

const INITIAL_VENUES = [
  { id: 'v1', name: 'قصر الياسمين', city: 'مسقط', area: 'العذيبة', capacity: 400, price: 420, rating: 4.9, reviews: 86, type: 'قصر أفراح', features: ['قاعة نسائية', 'مواقف واسعة', 'ضيافة'], market_code: 'OM' },
  { id: 'v2', name: 'قاعة اللؤلؤة', city: 'مسقط', area: 'بوشر', capacity: 220, price: 285, rating: 4.8, reviews: 54, type: 'قاعة مناسبات', features: ['مسرح', 'تجهيزات صوتية', 'قاعة مستقلة'], market_code: 'OM' },
  { id: 'v3', name: 'حدائق المرجان', city: 'صلالة', area: 'السعادة', capacity: 160, price: 190, rating: 4.7, reviews: 39, type: 'حديقة مناسبات', features: ['جلسات خارجية', 'تنسيق ورود', 'مواقف'], market_code: 'OM' },
  { id: 'v4', name: 'دار الصفوة', city: 'صحار', area: 'الهمبار', capacity: 280, price: 220, rating: 4.6, reviews: 27, type: 'قاعة مناسبات', features: ['قاعة متعددة الاستخدام', 'خدمات ضيافة'], market_code: 'OM' },
  { id: 'v5', name: 'روضة الوصال', city: 'مسقط', area: 'المعبيلة', capacity: 180, price: 160, rating: 4.5, reviews: 18, type: 'حديقة مناسبات', features: ['حديقة خاصة', 'إطلالة جميلة', 'منطقة أطفال'], market_code: 'OM' },
];

function now() {
  return new Date().toISOString();
}

function randomId(bytes = 18) {
  return randomBytes(bytes).toString('base64url');
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

function secureEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  // Compared as bytes: a non-Latin character is several bytes, so equal text lengths can still differ here.
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function secureCookieAttribute() {
  return process.env.NODE_ENV === 'production' ? '; Secure' : '';
}

function expiredSessionCookies(scope = 'public') {
  const secure = secureCookieAttribute();
  const names = COOKIE_NAMES[scope];
  return [
    `${names.session}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`,
    `${names.csrf}=; SameSite=Strict; Path=/; Max-Age=0${secure}`,
  ];
}

function slugId(prefix) {
  return `${prefix}-${Date.now()}-${randomBytes(3).toString('hex')}`;
}

function asPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    created_at: user.created_at,
    phone: user.phone || '',
    email_verified: Boolean(user.email_verified),
    phone_verified: Boolean(user.phone_verified),
  };
}

function safeJson(text, fallback = []) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function masculinizeArabic(value) {
  if (typeof value === 'string') {
    return [
      ['اختاري', 'اختر'], ['اكتبي', 'اكتب'], ['سجّلي', 'سجّل'], ['سجلي', 'سجل'],
      ['أدخلي', 'أدخل'], ['أضيفي', 'أضف'], ['حدّدي', 'حدّد'], ['حددي', 'حدد'],
      ['أكملي', 'أكمل'], ['تابعي', 'تابع'], ['تأكدي', 'تأكد'], ['تحققي', 'تحقق'],
      ['فعّلي', 'فعّل'], ['أوقفي', 'أوقف'], ['احذفي', 'احذف'], ['ارفعي', 'ارفع'],
      ['احجزي', 'احجز'], ['أنشئي', 'أنشئ'], ['انشئي', 'أنشئ'], ['راجعي', 'راجع'],
      ['حاولي', 'حاول'], ['أرسلي', 'أرسل'], ['استخدمي', 'استخدم'], ['استبدلي', 'استبدل'],
      ['تواصلي', 'تواصل'], ['اطلعي', 'اطلع'], ['اضغطي', 'اضغط'], ['اسحبي', 'اسحب'],
      ['انتظري', 'انتظر'], ['ابحثي', 'ابحث'], ['ابدئي', 'ابدأ'], ['اذهبي', 'اذهب'],
      ['عدّلي', 'عدّل'], ['أكّدي', 'أكّد'], ['أكدي', 'أكد'], ['أرفقي', 'أرفق'],
      ['حدّثي', 'حدّث'], ['افصلي', 'افصل'], ['اتركيه', 'اتركه'], ['تبدئي', 'تبدأ'],
      ['تحجزين', 'تحجز'], ['تحكمي', 'تحكم'], ['تقرأين', 'تقرأ'], ['حرّري', 'حرّر'],
      ['احفظيها', 'احفظها'], ['كوني', 'كن'], ['تملكين', 'تملك'], ['تحتاجين', 'تحتاج'],
      ['تستطيعين', 'تستطيع'],
      ['لا تتجاوزي', 'لا تتجاوز'], ['لا ترسلي', 'لا ترسل'], ['لا تعتمدي', 'لا تعتمد'],
      ['أعيدي', 'أعد'],
      ['لم تضيفي', 'لم تضف'], ['لم تحفظي', 'لم تحفظ'], ['ليس لديكِ', 'ليس لديك'],
      ['لديكِ', 'لديك'], ['حسابكِ', 'حسابك'], ['عودتكِ', 'عودتك'], ['اختياراتكِ', 'اختياراتك'],
      ['أنتِ', 'أنت'], ['لكِ', 'لك'],
    ].reduce((text, [feminine, masculine]) => text.replaceAll(feminine, masculine), value);
  }
  if (Array.isArray(value)) return value.map(masculinizeArabic);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, masculinizeArabic(item)]));
  }
  return value;
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((part) => {
    const index = part.indexOf('=');
    if (index < 0) return ['', ''];
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try {
      return [key, decodeURIComponent(value)];
    } catch {
      return [key, ''];
    }
  }).filter(([key]) => key));
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

/** A market's phone rule from the admin form: the dialing code, the number of local digits and the digits a mobile starts with. */
function validateMarketPhone(body, market) {
  const given = ['phone_dial', 'phone_length', 'phone_starts'].some((key) => body[key] !== undefined);
  if (!given) return { dial: market.phone_dial || '', length: Number(market.phone_length) || 0, starts: market.phone_starts || '' };
  const dial = String(body.phone_dial || '').replace(/\D/g, '');
  const length = Number(body.phone_length);
  const starts = [...new Set(String(body.phone_starts || '').replace(/\D/g, ''))].join('');
  httpErrorIf(!/^\d{1,4}$/.test(dial), 400, 'رمز الاتصال الدولي من 1 إلى 4 أرقام، مثل 965.', 'invalid_phone_dial');
  httpErrorIf(!Number.isInteger(length) || length < 6 || length > 12, 400, 'عدد أرقام الهاتف بين 6 و12.', 'invalid_phone_length');
  httpErrorIf(!starts, 400, 'اكتب الأرقام التي يبدأ بها رقم الجوال، مثل 569.', 'invalid_phone_starts');
  return { dial, length, starts };
}

/** A local number with the dialing code chosen beside it, in full form; the number alone when no code came with it. */
function withDial(phone, dial) {
  const code = String(dial || '').replace(/\D/g, '');
  const digits = String(phone || '').replace(/\D/g, '');
  return code && digits && !String(phone).trim().startsWith('+') ? `+${code}${digits}` : phone;
}

/** A number in full international form, read with the active countries' rules (Oman's when none is given). */
function normalizePhone(phone, countries = DEFAULT_PHONE_COUNTRIES) {
  return normalizePhoneFor(phone, countries);
}

function validatePassword(password, minimum = 8) {
  if (typeof password !== 'string' || password.length < minimum || password.length > 200) {
    throw new HttpError(400, `يجب أن تتكون كلمة المرور من ${minimum} حروف على الأقل.`, 'invalid_password');
  }
}

/**
 * A password someone is choosing now: long enough, mixed, and not easy to guess.
 * Administrators need at least ADMIN_PASSWORD_MINIMUM characters whatever the platform setting is.
 */
function validateNewPassword(password, minimum, { admin = false, email = '', phone = '', name = '' } = {}) {
  const length = admin ? Math.max(minimum, ADMIN_PASSWORD_MINIMUM) : minimum;
  validatePassword(password, length);
  const problems = passwordProblems(password, { minimum: length, email, phone, name });
  httpErrorIf(problems.length, 400, `كلمة المرور ضعيفة: ${problems.join('، و')}.`, 'weak_password');
}

function validateText(value, label, { min = 1, max = 160 } = {}) {
  if (typeof value !== 'string') throw new HttpError(400, `أدخل ${label}.`, 'invalid_input');
  const text = value.trim();
  if (text.length < min || text.length > max) throw new HttpError(400, `تحقق من ${label}.`, 'invalid_input');
  return text;
}

function parseJsonArray(value, label, maxItems = 12) {
  if (!Array.isArray(value) || value.length > maxItems) throw new HttpError(400, `قائمة ${label} غير صالحة.`, 'invalid_input');
  return value.map((item) => validateText(item, label, { max: 80 }));
}

function todayInTimeZone(timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day}`;
}

function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function formatBooking(booking, includeCommission = true) {
  const { commission_rate: commissionRate, ...publicBooking } = booking;
  return {
    ...publicBooking,
    guests: Number(booking.guests),
    total: Number(booking.total),
    cash_deposit: Number(booking.cash_deposit || 0),
    price: Number(booking.price),
    tax: Number(booking.tax),
    extra: Number(booking.extra),
    base_price: Number(booking.base_price || 0),
    discount: Number(booking.discount || 0),
    platform_discount: Number(booking.platform_discount || 0),
    ...(!includeCommission || commissionRate === null || commissionRate === undefined
      ? {}
      : { commission_rate: Number(commissionRate) }),
    review_criteria: booking.review_criteria ? safeJson(booking.review_criteria, {}) : {},
  };
}

function defaultVenuePackages(price) {
  const basePrice = Number(price);
  return [
    { name: 'الباقة الأساسية', price: basePrice, includes: ['استخدام القاعة'] },
    { name: 'الباقة الذهبية', price: Number((basePrice * 1.35).toFixed(2)), includes: ['استخدام القاعة', 'تنسيق الطاولات', 'ضيافة أساسية'] },
    { name: 'الباقة الملكية', price: Number((basePrice * 1.8).toFixed(2)), includes: ['استخدام القاعة', 'تنسيق فاخر', 'ضيافة مميزة', 'منسق مناسبة'] },
  ];
}

function validateVenuePackages(value, basePrice) {
  if (value === undefined) return defaultVenuePackages(basePrice);
  httpErrorIf(!Array.isArray(value) || value.length < 1 || value.length > 5, 400, 'أضف من باقة واحدة إلى خمس باقات.', 'invalid_packages');
  const packages = value.map((item) => {
    httpErrorIf(!item || typeof item !== 'object' || Array.isArray(item), 400, 'بيانات إحدى الباقات غير صالحة.', 'invalid_packages');
    const name = validateText(item.name, 'اسم الباقة', { min: 2, max: 60 });
    const price = Number(item.price);
    httpErrorIf(!Number.isFinite(price) || price < 1 || price > 1_000_000, 400, 'سعر الباقة غير صالح.', 'invalid_package_price');
    const includes = item.includes === undefined ? [] : parseJsonArray(item.includes, 'محتويات الباقة', 15);
    const services = item.included_services;
    httpErrorIf(services !== undefined && (!services || typeof services !== 'object' || Array.isArray(services)
      || Object.entries(services).some(([key, value]) => !PROVIDER_CATEGORIES.has(key) || typeof value !== 'boolean')),
    400, 'حالة خدمات الباقة غير صالحة.', 'invalid_package_services');
    return { name, price: Number(price.toFixed(2)), includes, ...(services === undefined ? {} : { included_services: services }) };
  });
  httpErrorIf(new Set(packages.map((item) => item.name.toLocaleLowerCase('ar'))).size !== packages.length,
    400, 'يجب أن تكون أسماء الباقات مختلفة.', 'duplicate_package');
  return packages;
}

function validateVenueTimes(start, end) {
  httpErrorIf(typeof start !== 'string' || typeof end !== 'string'
    || !TIME_PATTERN.test(start) || !TIME_PATTERN.test(end) || end <= start,
  400, 'حدد وقت دخول وخروج صالحين في اليوم نفسه.', 'invalid_venue_time');
  return { start, end };
}

function validateVenueDeposit(value) {
  const amount = typeof value === 'number' ? value : NaN;
  httpErrorIf(!Number.isFinite(amount) || amount < 0 || amount > 1_000_000
    || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6,
  400, 'أدخل مبلغ تأمين بين صفر ومليون بمنزلتين عشريتين كحد أقصى.', 'invalid_deposit');
  return Math.round(amount * 100) / 100;
}

function validateCancellationPolicy(policy, days) {
  httpErrorIf(!['non_refundable', 'deadline'].includes(policy), 400, 'اختر سياسة إلغاء صالحة.', 'invalid_cancellation_policy');
  httpErrorIf(!Number.isSafeInteger(days) || days < 1 || days > 365, 400, 'حدد عدد أيام بين 1 و365.', 'invalid_cancellation_policy');
  return { policy, days };
}

/** Venue policy items the admin manages (children, pets, cancellation, ...), in display order. */
function loadVenuePolicyItems(db, { includeInactive = false } = {}) {
  return db.prepare(`SELECT id,label_ar,label_en,kind,system_key,position,active FROM venue_policy_items
    ${includeInactive ? '' : 'WHERE active=1'} ORDER BY position,created_at`).all()
    .map((item) => ({ ...item, system_key: item.system_key || '', active: Boolean(item.active) }));
}

/**
 * Checks the owner's answers to the policy items: {itemId: {allowed: boolean, days?: number}}.
 * The cancellation item is not stored with the answers; it becomes the venue's refund policy.
 * With required, every active item needs an answer (signup); otherwise missing items are left out.
 */
function validatePolicyAnswers(db, raw, { required = false } = {}) {
  httpErrorIf(raw !== undefined && (typeof raw !== 'object' || raw === null || Array.isArray(raw)),
    400, 'إجابات سياسات القاعة غير صالحة.', 'invalid_policy_answers');
  const input = raw || {};
  const answers = {};
  let cancellation = null;
  for (const item of loadVenuePolicyItems(db)) {
    const answer = input[item.id];
    if (answer === undefined || answer === null) {
      httpErrorIf(required, 400, `أجب عن بند «${item.label_ar}» في سياسات القاعة.`, 'policy_answer_required');
      continue;
    }
    httpErrorIf(typeof answer !== 'object' || typeof answer.allowed !== 'boolean',
      400, `اختر نعم أو لا لبند «${item.label_ar}».`, 'invalid_policy_answers');
    let days = null;
    if (item.kind === 'yes_no_days' && answer.allowed) {
      days = Number(answer.days);
      httpErrorIf(!Number.isSafeInteger(days) || days < 1 || days > 365,
        400, `حدد عدد الأيام لبند «${item.label_ar}» بين 1 و365.`, 'invalid_policy_days');
    }
    if (item.system_key === 'cancellation') {
      cancellation = answer.allowed ? { policy: 'deadline', days } : { policy: 'non_refundable', days: 1 };
    } else {
      answers[item.id] = { allowed: answer.allowed, days };
    }
  }
  return { answers, cancellation };
}

function localDateTime(timeZone, date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

function bookingHasEnded(booking, timeZone, date) {
  return localDateTime(timeZone, date) >= `${booking.date}T${booking.end}:00`;
}

/** Dues become payable, and objections close, once this much time has passed since the event ended. */
function settlementWindowClosed(booking, timeZone, date) {
  return bookingHasEnded(booking, timeZone, new Date(date.getTime() - SETTLEMENT_HOURS * 60 * 60 * 1000));
}

/**
 * Dues wait for the administrator's payout hold, never less than the customer's objection window.
 * `holdDays` comes from the platform settings (payout_hold_days).
 */
const duesHeld = (booking, timeZone, date, holdDays = 2) => {
  const holdHours = Math.max(SETTLEMENT_HOURS, Number(holdDays) * 24 || 0);
  return booking.status === 'confirmed'
    && (booking.dispute_status === 'open' || !bookingHasEnded(booking, timeZone, new Date(date.getTime() - holdHours * 60 * 60 * 1000)));
};

function venueFromRow(row) {
  const packages = safeJson(row?.packages, []);
  return row ? {
    ...row,
    capacity: Number(row.capacity),
    price: Number(row.price),
    setup_complete: row.setup_complete === undefined ? true : Boolean(Number(row.setup_complete)),
    deposit: Number(row.deposit),
    commission_rate: Number(row.commission_rate ?? 10),
    rating: Number(row.rating),
    reviews: Number(row.reviews),
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
    features: safeJson(row.features),
    policy_answers: safeJson(row.policy_answers, {}) || {},
    packages: Number(row.setup_complete) === 0
      ? []
      : Array.isArray(packages) && packages.length ? packages : defaultVenuePackages(row.price),
    image: row.image_path || '',
    is_featured: Boolean(row.is_featured),
    instant_booking: Boolean(Number(row.instant_booking || 0)),
    pricing_rules: parsePricingRules(row.pricing_rules),
    status: row.status,
  } : null;
}

const BLOCKED_DAY_REASONS = ['', 'external', 'maintenance', 'private', 'other'];

/** Reads the optional reason and note an owner gives when closing days. */
function blockedDayDetails(body = {}) {
  const reason = body.reason === undefined || body.reason === null ? '' : String(body.reason);
  httpErrorIf(!BLOCKED_DAY_REASONS.includes(reason), 400, 'سبب الإغلاق غير صالح.', 'invalid_block_reason');
  httpErrorIf(body.note !== undefined && body.note !== null && typeof body.note !== 'string', 400, 'الملاحظة غير صالحة.', 'invalid_block_note');
  const note = String(body.note || '').trim();
  httpErrorIf(note.length > 120, 400, 'الملاحظة طويلة، بحد أقصى ١٢٠ حرفًا.', 'invalid_block_note');
  return { reason, note };
}

function nextVenueNumber(db) {
  const latest = Number(db.prepare(`SELECT MAX(CAST(SUBSTR(venue_number,5) AS INTEGER)) AS number
    FROM venues WHERE venue_number GLOB 'ONS-[0-9]*'`).get().number) || 0;
  return `ONS-${String(latest + 1).padStart(6, '0')}`;
}

function validateVenueCoordinates(latitudeValue, longitudeValue) {
  const latitudeMissing = latitudeValue === undefined || latitudeValue === null || latitudeValue === '';
  const longitudeMissing = longitudeValue === undefined || longitudeValue === null || longitudeValue === '';
  httpErrorIf(latitudeMissing !== longitudeMissing, 400, 'حدد خط العرض وخط الطول معًا.', 'invalid_coordinates');
  if (latitudeMissing) return { latitude: null, longitude: null };
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  httpErrorIf(!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180,
  400, 'إحداثيات موقع القاعة غير صالحة.', 'invalid_coordinates');
  return { latitude, longitude };
}

function validateOwnerApplication(application = {}, countries = DEFAULT_PHONE_COUNTRIES) {
  const requiredFields = [
    'owner_type', 'owner_full_name', 'owner_phone', 'bank_name', 'bank_account_number', 'bank_alias',
    'account_holder_english', 'venue_name_ar', 'venue_name_en', 'property_email', 'license_number',
    'contact_phone_1', 'property_type', 'country', 'governorate', 'city', 'village', 'venue_area',
    'rooms', 'bathrooms', 'amenities',
  ];
  for (const field of requiredFields) {
    httpErrorIf(application[field] === undefined || String(application[field]).trim() === '',
      400, 'أكمل جميع حقول طلب صاحب القاعة الإجبارية.', 'owner_application_incomplete');
  }
  httpErrorIf(!['company', 'individual'].includes(application.owner_type), 400, 'نوع المالك غير صالح.', 'invalid_owner_type');
  const ownerFullName = String(application.owner_full_name).trim();
  httpErrorIf(ownerFullName.split(/\s+/).length < 3, 400, 'اكتب الاسم الثلاثي للمالك.', 'invalid_owner_name');
  const ownerPhone = normalizePhone(withDial(application.owner_phone, application.owner_phone_dial), countries);
  httpErrorIf(!phoneValid(ownerPhone, countries), 400, 'رقم هاتف المالك غير صالح.', 'invalid_owner_phone');
  const coordinates = validateVenueCoordinates(application.latitude, application.longitude);
  httpErrorIf(coordinates.latitude === null, 400, 'حدد موقع القاعة على الخريطة.', 'owner_location_required');
  const propertyEmail = normalizeEmail(application.property_email);
  httpErrorIf(!EMAIL_PATTERN.test(propertyEmail) || propertyEmail.length > 254, 400, 'البريد الإلكتروني للعقار غير صالح.', 'invalid_property_email');
  const venueArea = Number(application.venue_area);
  const rooms = Number(application.rooms);
  const bathrooms = Number(application.bathrooms);
  httpErrorIf(!Number.isFinite(venueArea) || venueArea < 1, 400, 'مساحة القاعة غير صالحة.', 'invalid_venue_area');
  httpErrorIf(!Number.isSafeInteger(rooms) || rooms < 0, 400, 'عدد الغرف غير صالح.', 'invalid_rooms');
  httpErrorIf(!Number.isSafeInteger(bathrooms) || bathrooms < 1, 400, 'عدد دورات المياه غير صالح.', 'invalid_bathrooms');
  const bankIban = String(application.bank_iban || '').trim().replace(/\s+/g, '').toUpperCase();
  httpErrorIf(bankIban && !/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(bankIban), 400, 'رقم الآيبان غير صالح.', 'invalid_iban');
  return {
    owner_type: application.owner_type,
    owner_full_name: ownerFullName,
    phone: ownerPhone,
    bank_name: validateText(application.bank_name, 'اسم البنك', { min: 2, max: 120 }),
    bank_account_number: validateText(application.bank_account_number, 'رقم الحساب البنكي', { min: 3, max: 80 }),
    bank_alias: validateText(application.bank_alias, 'الاسم المستعار', { min: 2, max: 120 }),
    bank_iban: bankIban,
    account_holder_english: validateText(application.account_holder_english, 'اسم صاحب الحساب بالإنجليزية', { min: 2, max: 120 }),
    venue_name_ar: validateText(application.venue_name_ar, 'اسم القاعة بالعربية', { min: 2, max: 120 }),
    venue_name_en: validateText(application.venue_name_en, 'اسم القاعة بالإنجليزية', { min: 2, max: 120 }),
    venue_description_ar: String(application.venue_description_ar || '').trim().slice(0, 2000),
    venue_description_en: String(application.venue_description_en || '').trim().slice(0, 2000),
    property_email: propertyEmail,
    license_number: validateText(application.license_number, 'رقم الترخيص', { min: 2, max: 80 }),
    contact_phone_1: validateText(application.contact_phone_1, 'رقم التواصل 1', { min: 8, max: 30 }),
    contact_phone_2: String(application.contact_phone_2 || '').trim().slice(0, 30),
    property_type: validateText(application.property_type, 'نوع العقار', { min: 2, max: 80 }),
    country: validateText(application.country, 'الدولة', { min: 2, max: 80 }),
    governorate: validateText(application.governorate, 'المحافظة', { min: 2, max: 80 }),
    city: validateText(application.city, 'المدينة', { min: 2, max: 80 }),
    village: validateText(application.village, 'القرية', { min: 2, max: 80 }),
    map_url: `https://www.openstreetmap.org/?mlat=${coordinates.latitude}&mlon=${coordinates.longitude}#map=16/${coordinates.latitude}/${coordinates.longitude}`,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    venue_area: venueArea,
    rooms,
    bathrooms,
    amenities: validateText(application.amenities, 'المرافق الأخرى', { min: 2, max: 1000 }),
  };
}

function validateOwnerApplicationImages(images = []) {
  httpErrorIf(!Array.isArray(images) || images.length > MAX_OWNER_APPLICATION_IMAGES,
    400, `يمكن إرفاق ${MAX_OWNER_APPLICATION_IMAGES} صور كحد أقصى.`, 'owner_application_image_limit');
  return images.map((image) => {
    const parsed = typeof image?.data_url === 'string'
      ? image.data_url.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/)
      : null;
    httpErrorIf(!parsed, 400, 'اختر صور JPEG أو PNG أو WebP صالحة.', 'invalid_owner_application_image');
    const content = Buffer.from(parsed[2], 'base64');
    httpErrorIf(!content.length || content.length > MAX_OWNER_APPLICATION_IMAGE_BYTES,
      413, 'يجب ألا يتجاوز حجم كل صورة 2 ميغابايت.', 'owner_application_image_too_large');
    const extension = { jpeg: 'jpg', png: 'png', webp: 'webp' }[parsed[1]];
    const mimeType = `image/${parsed[1]}`;
    const signatures = {
      jpg: content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff,
      png: content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      webp: content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP',
    };
    httpErrorIf(!signatures[extension], 400, 'محتوى الصورة لا يطابق نوع الملف.', 'invalid_owner_application_image');
    const name = validateText(path.basename(String(image.name || '').replaceAll('\\', '/')), 'اسم الصورة', { max: 120 });
    return { name, mimeType, extension, content };
  });
}

// Every non-admin account can act as a customer; owner and provider access needs a primary role or an approved one.
function userRoles(db, userId, primaryRole) {
  if (primaryRole === 'admin') return ['admin'];
  return [...new Set([primaryRole, 'customer', ...db.prepare('SELECT role FROM user_roles WHERE user_id=? ORDER BY role').all(userId).map((row) => row.role)])];
}

/** Prefix and first number of the account numbers for each role. */
export const ACCOUNT_CODE_RULES = { customer: ['C', 10001], owner: ['H', 20001], provider: ['S', 30001] };

/**
 * Gives a number to every active account for its main role, and to every role the administrator granted,
 * in the order they were made. Owners and providers waiting for approval get theirs once approved.
 */
function syncAccountCodes(db, now = new Date()) {
  const missing = db.prepare(`SELECT id AS user_id, role, created_at AS since, rowid AS position FROM users u
      WHERE u.role IN ('customer','owner','provider') AND u.active=1
        AND NOT EXISTS (SELECT 1 FROM account_codes c WHERE c.user_id=u.id AND c.role=u.role)
    UNION ALL
    SELECT r.user_id, r.role, r.granted_at, r.rowid + 1000000000 FROM user_roles r JOIN users u ON u.id=r.user_id
      WHERE u.role<>'admin' AND NOT EXISTS (SELECT 1 FROM account_codes c WHERE c.user_id=r.user_id AND c.role=r.role)
    ORDER BY since, position`).all();
  if (!missing.length) return;
  const next = db.prepare('SELECT MAX(number) AS number FROM account_codes WHERE role=?');
  const insert = db.prepare('INSERT OR IGNORE INTO account_codes(user_id,role,number,code,created_at) VALUES(?,?,?,?,?)');
  dbTransaction(db, () => {
    for (const row of missing) {
      const [prefix, first] = ACCOUNT_CODE_RULES[row.role];
      const number = Math.max(Number(next.get(row.role).number || 0) + 1, first);
      insert.run(row.user_id, row.role, number, `${prefix}-${number}`, now.toISOString());
    }
  });
}

/** An account's numbers by role, e.g. { customer: 'C-10001', owner: 'H-20003' }. */
function accountCodesOf(db, userId) {
  return Object.fromEntries(db.prepare('SELECT role,code FROM account_codes WHERE user_id=? ORDER BY role').all(userId).map((row) => [row.role, row.code]));
}

function hasUserRole(db, userId, primaryRole, role) {
  return userRoles(db, userId, primaryRole).includes(role);
}

// SQL condition for a users row aliased as "u".
const PROVIDER_ACCOUNT = `(u.role='provider' OR (u.role<>'admin' AND EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role='provider')))`;

// Services stay hidden from customers until the provider has a commission row.
function approveProviderCommission(db, userId) {
  db.prepare('INSERT OR IGNORE INTO provider_commissions(provider_id,rate) VALUES(?,10)').run(userId);
}

function validateProviderApplication(application, countries = DEFAULT_PHONE_COUNTRIES) {
  httpErrorIf(!application || typeof application !== 'object' || Array.isArray(application), 400, 'أكمل جميع حقول طلب مقدم الخدمة الإجبارية.', 'provider_application_incomplete');
  const requiredFields = ['provider_full_name','provider_phone','provider_service_type','provider_bank_name','provider_bank_account_number','provider_bank_alias','provider_account_holder_english','has_commercial_record'];
  for (const field of requiredFields) {
    httpErrorIf(application[field] === undefined || String(application[field]).trim() === '', 400, 'أكمل جميع حقول طلب مقدم الخدمة الإجبارية.', 'provider_application_incomplete');
  }
  const fullName = validateText(application.provider_full_name, 'اسم مقدم الخدمة الثلاثي', { min: 5, max: 120 });
  httpErrorIf(fullName.split(/\s+/).length < 3, 400, 'اكتب الاسم الثلاثي لمقدم الخدمة.', 'invalid_provider_name');
  const providerPhone = normalizePhone(withDial(application.provider_phone, application.provider_phone_dial), countries);
  httpErrorIf(!phoneValid(providerPhone, countries), 400, 'رقم هاتف مقدم الخدمة غير صالح.', 'invalid_provider_phone');
  httpErrorIf(!PROVIDER_CATEGORIES.has(application.provider_service_type), 400, 'اختر نوع خدمة صالحًا.', 'invalid_provider_service_type');
  const hasCommercialRecord = application.has_commercial_record === 'yes';
  httpErrorIf(application.has_commercial_record !== 'yes' && application.has_commercial_record !== 'no',
    400, 'اختر هل تمتلك سجلًا تجاريًا.', 'invalid_commercial_record_answer');
  const commercialRecordNumber = validateText(application.commercial_record_number || '', 'رقم السجل التجاري', { min: hasCommercialRecord ? 2 : 0, max: 80 });
  httpErrorIf(hasCommercialRecord && !commercialRecordNumber, 400, 'رقم السجل التجاري إلزامي عند الإجابة بنعم.', 'commercial_record_number_required');
  const bankIban = String(application.provider_bank_iban || '').trim().replace(/\s+/g, '').toUpperCase();
  httpErrorIf(bankIban && !/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(bankIban), 400, 'رقم الآيبان غير صالح.', 'invalid_iban');
  return {
    full_name: fullName,
    phone: providerPhone,
    service_type: application.provider_service_type,
    bank_name: validateText(application.provider_bank_name, 'اسم البنك', { min: 2, max: 120 }),
    bank_account_number: validateText(application.provider_bank_account_number, 'رقم الحساب البنكي', { min: 3, max: 80 }),
    bank_alias: validateText(application.provider_bank_alias, 'الاسم المستعار', { min: 2, max: 120 }),
    bank_iban: bankIban,
    account_holder_english: validateText(application.provider_account_holder_english, 'اسم صاحب الحساب بالإنجليزية', { min: 2, max: 120 }),
    has_commercial_record: hasCommercialRecord,
    commercial_record_number: commercialRecordNumber,
  };
}

function saveProviderApplication(db, userId, application, createdAt) {
  db.prepare(`INSERT INTO provider_applications(
      id,user_id,provider_full_name,phone,service_type,bank_name,bank_account_number,bank_alias,bank_iban,
      account_holder_english,has_commercial_record,commercial_record_number,status,created_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'pending',?)
    ON CONFLICT(user_id) DO UPDATE SET
      provider_full_name=excluded.provider_full_name,phone=excluded.phone,service_type=excluded.service_type,
      bank_name=excluded.bank_name,bank_account_number=excluded.bank_account_number,bank_alias=excluded.bank_alias,
      bank_iban=excluded.bank_iban,account_holder_english=excluded.account_holder_english,
      has_commercial_record=excluded.has_commercial_record,commercial_record_number=excluded.commercial_record_number,
      status='pending',rejection_reason='',created_at=excluded.created_at,reviewed_at=NULL`).run(
    randomId(), userId, application.full_name, application.phone, application.service_type,
    application.bank_name, application.bank_account_number, application.bank_alias, application.bank_iban,
    application.account_holder_english, application.has_commercial_record ? 1 : 0, application.commercial_record_number, createdAt,
  );
}

function inferOmanGovernorate(wilaya) {
  return Object.entries(OMAN_GOVERNORATES).find(([, wilayas]) => wilayas.includes(wilaya))?.[0] || '';
}

function validateVenueLocation(marketCode, governorateValue, cityValue) {
  const city = validateText(cityValue, 'الولاية', { max: 100 });
  if (marketCode !== 'OM') {
    return { governorate: governorateValue ? validateText(governorateValue, 'المحافظة', { max: 100 }) : '', city };
  }
  const inferred = inferOmanGovernorate(city);
  const governorate = governorateValue
    ? validateText(governorateValue, 'المحافظة', { max: 100 })
    : inferred;
  httpErrorIf(!Object.hasOwn(OMAN_GOVERNORATES, governorate), 400, 'اختر محافظة عُمانية من القائمة.', 'invalid_governorate');
  httpErrorIf(!OMAN_GOVERNORATES[governorate].includes(city), 400, 'الولاية لا تتبع المحافظة المحددة.', 'invalid_wilaya');
  return { governorate, city };
}

function validateVenuePromotion(body, existing = null) {
  httpErrorIf(body.is_featured !== undefined && typeof body.is_featured !== 'boolean', 400, 'اختيار الإعلان غير صالح.', 'invalid_featured');
  const isFeatured = body.is_featured === undefined ? Boolean(existing?.is_featured) : body.is_featured === true;
  const offerTitleValue = body.offer_title === undefined ? existing?.offer_title || '' : String(body.offer_title).trim();
  const offerTitle = offerTitleValue ? validateText(offerTitleValue, 'عنوان العرض', { max: 120 }) : '';
  const offerDescriptionValue = body.offer_description === undefined ? existing?.offer_description || '' : String(body.offer_description).trim();
  const offerDescription = offerTitle && offerDescriptionValue
    ? validateText(offerDescriptionValue, 'تفاصيل العرض', { max: 500 })
    : '';
  const existingExpiry = existing?.offer_expires_at || '';
  const offerExpiresAt = offerTitle
    ? String(body.offer_expires_at === undefined ? existingExpiry : body.offer_expires_at).trim()
    : '';
  if (offerExpiresAt) {
    httpErrorIf(!isIsoDate(offerExpiresAt)
      || (offerExpiresAt <= todayInTimeZone('Asia/Muscat') && offerExpiresAt !== existingExpiry),
    400, 'تاريخ انتهاء العرض يجب أن يكون مستقبليًا.', 'invalid_offer_expiry');
  }
  return { isFeatured, offerTitle, offerDescription, offerExpiresAt };
}

function seedInitialData(db) {
  const insertMarket = db.prepare(`INSERT OR IGNORE INTO markets(code,name,currency_code,symbol,tax,time_zone,cities,active) VALUES(?,?,?,?,?,?,?,?)`);
  for (const market of INITIAL_MARKETS) {
    insertMarket.run(market.code, market.name, market.currency_code, market.symbol, market.tax, market.time_zone, JSON.stringify(market.cities), market.active);
  }
  db.prepare('UPDATE markets SET cities=? WHERE code=?').run(JSON.stringify(OMAN_WILAYAS), 'OM');
  // The ready phone rules fill markets that have none yet; the administrator can change them later.
  const fillPhone = db.prepare("UPDATE markets SET phone_dial=?,phone_length=?,phone_starts=? WHERE code=? AND phone_dial=''");
  for (const [code, rule] of Object.entries(PHONE_RULES)) fillPhone.run(rule.dial, rule.length, rule.starts, code);
  const legacyVenues = db.prepare("SELECT id,city FROM venues WHERE governorate=''").all();
  const setGovernorate = db.prepare('UPDATE venues SET governorate=? WHERE id=?');
  for (const venue of legacyVenues) {
    const governorate = inferOmanGovernorate(venue.city);
    if (governorate) setGovernorate.run(governorate, venue.id);
  }
  const count = db.prepare('SELECT COUNT(*) AS count FROM venues').get().count;
  // After the launch reset the table is empty on purpose: the samples are for a brand-new database only.
  if (Number(count) > 0 || db.prepare("SELECT 1 FROM platform_settings WHERE key='launch_reset_at'").get()) return;
  const insertVenue = db.prepare(`INSERT INTO venues(id,venue_number,governorate,name,city,area,capacity,price,rating,reviews,type,features,market_code,owner_id,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,'active',?,?)`);
  const timestamp = now();
  for (const venue of INITIAL_VENUES) {
    insertVenue.run(venue.id, nextVenueNumber(db), inferOmanGovernorate(venue.city), venue.name, venue.city, venue.area, venue.capacity, venue.price, venue.rating, venue.reviews, venue.type, JSON.stringify(venue.features), venue.market_code, timestamp, timestamp);
  }
}

/** Takes the built-in sample venues off the public site once; an administrator can still publish them again. */
function hideSampleVenues(db) {
  if (db.prepare("SELECT 1 FROM platform_settings WHERE key='sample_venues_hidden'").get()) return;
  const samples = db.prepare("SELECT id FROM venues WHERE id IN (SELECT value FROM json_each(?)) OR id LIKE 'demo-hall-%'")
    .all(JSON.stringify(INITIAL_VENUES.map((venue) => venue.id)));
  dbTransaction(db, () => {
    for (const { id } of samples) {
      // The sample scores were never given by customers: keep only what real reviews add up to.
      db.prepare(`UPDATE venues SET status='inactive',is_featured=0,updated_at=?,
        rating=COALESCE((SELECT ROUND(AVG(rating),1) FROM reviews WHERE venue_id=venues.id),0),
        reviews=(SELECT COUNT(*) FROM reviews WHERE venue_id=venues.id) WHERE id=?`).run(now(), id);
    }
    db.prepare("INSERT INTO platform_settings(key,value,updated_at) VALUES('sample_venues_hidden','true',?)").run(now());
  });
}

async function passwordHash(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

async function passwordMatches(password, storedHash) {
  const [algorithm, saltHex, digestHex] = String(storedHash).split('$');
  if (algorithm !== 'scrypt' || !/^[0-9a-f]{32}$/i.test(saltHex) || !/^[0-9a-f]{128}$/i.test(digestHex)) return false;
  const derived = await scrypt(password, Buffer.from(saltHex, 'hex'), 64);
  return secureEqual(derived.toString('hex'), digestHex);
}

async function seedAdmin(db, { adminEmail, adminPassword, log }) {
  db.prepare(`UPDATE users SET name='مدير النظام' WHERE role='admin' AND name='مديرة النظام'`).run();
  const existing = db.prepare(`SELECT id FROM users WHERE role='admin' LIMIT 1`).get();
  if (existing) return null;
  const email = normalizeEmail(adminEmail || process.env.RIWAQ_ADMIN_EMAIL || 'admin@riwaq.local');
  if (!EMAIL_PATTERN.test(email)) throw new Error('RIWAQ_ADMIN_EMAIL is invalid.');
  const configured = adminPassword ?? process.env.RIWAQ_ADMIN_PASSWORD;
  if (configured) validatePassword(configured);
  const password = configured || randomId(18);
  const id = randomId();
  db.prepare(`INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)`).run(
    id,
    'مدير النظام',
    email,
    await passwordHash(password),
    'admin',
    now(),
  );
  if (!configured) log(`Ons bootstrap admin: ${email}\nOne-time password: ${password}\nKeep this password private; it is not saved in a file.`);
  else log(`Ons bootstrap admin created for ${email}.`);
  return { email, password: configured ? null : password };
}

async function seedDemoAccounts(db, log) {
  // After the launch reset the platform is live: no demo accounts or demo hall come back on restart.
  if (db.prepare("SELECT 1 FROM platform_settings WHERE key='launch_reset_at'").get()) return {};
  const demoUsers = [
    { email: 'demo.owner@riwaq.local', name: 'صاحب القاعه التجريبي', role: 'owner' },
    { email: 'demo.customer@riwaq.local', name: 'العميل التجريبي', role: 'customer' },
    ...(process.env.NODE_ENV !== 'production' || process.env.RIWAQ_ALLOW_DEMO_PROVIDER === 'true' ? [
      { email: 'demo.provider@riwaq.local', name: 'مقدم الخدمات التجريبي', role: 'provider' },
    ] : []),
  ];
  const accounts = {};

  for (const demo of demoUsers) {
    let account = db.prepare('SELECT id,role,active,name FROM users WHERE email=?').get(demo.email);
    if (!account) {
      const password = randomId(18);
      const id = randomId();
      db.prepare('INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)').run(
        id, demo.name, demo.email, await passwordHash(password), demo.role, now(),
      );
      account = { id, role: demo.role };
      if (process.env.NODE_ENV === 'production') log(`Ons demo ${demo.role} account created.`);
      else log(`Ons demo ${demo.role}: ${demo.email}\nOne-time password: ${password}\nKeep this password private; it is not saved in a file.`);
    }
    if (account.role !== demo.role) {
      throw new Error(`The reserved demo account ${demo.email} has an unexpected role.`);
    }
    if (demo.role === 'owner' && account.name === 'صاحبة القاعة التجريبية') {
      db.prepare('UPDATE users SET name=? WHERE id=?').run(demo.name, account.id);
    }
    if (demo.role === 'customer' && account.name === 'المستخدمة التجريبية') {
      db.prepare('UPDATE users SET name=? WHERE id=?').run(demo.name, account.id);
    }
    if (!account.active) db.prepare('UPDATE users SET active=1 WHERE id=?').run(account.id);
    accounts[demo.role] = account.id;
  }

  const ownerId = accounts.owner;
  if (!db.prepare('SELECT 1 FROM venues WHERE owner_id=? LIMIT 1').get(ownerId)) {
    const id = `demo-hall-${ownerId}`;
    const timestamp = now();
    db.prepare(`INSERT INTO venues(id,venue_number,governorate,name,city,area,capacity,price,rating,reviews,type,features,market_code,owner_id,status,image_path,is_featured,offer_title,offer_description,offer_expires_at,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, nextVenueNumber(db), 'محافظة مسقط', 'قاعة أنس التجريبية', 'بوشر', 'القرم', 280, 320, 4.9, 24, 'قاعة مناسبات',
      JSON.stringify(['قاعة واسعة', 'مواقف مجانية', 'تنسيق مناسبات']), 'OM', ownerId, 'active', '/hall-hero.svg', 1,
      'عرض ترحيبي', 'خصم خاص على الحجوزات المبكرة؛ تواصل مع القاعة لمعرفة التفاصيل.', '', timestamp, timestamp,
    );
  }
  db.prepare(`UPDATE venues SET name='قاعة أنس التجريبية'
    WHERE owner_id=? AND id=? AND name IN ('قاعة ألق التجريبية','قاعة رِواق التجريبية','قاعة رواق التجريبية')`).run(ownerId, `demo-hall-${ownerId}`);
  db.prepare(`UPDATE venues SET is_featured=1,offer_title='عرض ترحيبي',
      offer_description='خصم خاص على الحجوزات المبكرة؛ تواصل مع القاعة لمعرفة التفاصيل.'
    WHERE owner_id=? AND name='قاعة أنس التجريبية' AND offer_title=''`).run(ownerId);
  db.prepare(`UPDATE venues SET offer_description=REPLACE(offer_description,'تواصلي مع القاعة','تواصل مع القاعة')
    WHERE owner_id=? AND name='قاعة أنس التجريبية'`).run(ownerId);
  db.prepare(`UPDATE venues SET
    bank_name=CASE WHEN bank_name='' THEN 'بنك مسقط التجريبي' ELSE bank_name END,
    bank_account_name=CASE WHEN bank_account_name IN ('','شركة ألق التجريبية','شركة رِواق التجريبية','شركة رواق التجريبية')
      THEN 'شركة أنس التجريبية' ELSE bank_account_name END,
    bank_iban=CASE WHEN bank_iban='' THEN 'OM12TEST000000000000000001' ELSE bank_iban END
    WHERE owner_id=? AND id=? AND name='قاعة أنس التجريبية'`).run(ownerId, `demo-hall-${ownerId}`);
  const admin = db.prepare(`SELECT id,role FROM users WHERE role='admin' AND active=1 ORDER BY created_at LIMIT 1`).get();
  if (!admin) throw new Error('A demo administrator account is not available.');
  accounts.admin = admin.id;
  return accounts;
}

function seedVenueTypes(db) {
  const insert = db.prepare('INSERT OR IGNORE INTO venue_types(name,position,created_at) VALUES(?,?,?)');
  const existing = new Map(db.prepare('SELECT name,active,deleted FROM venue_types').all().map((row) => [row.name, row]));
  const venueTypes = db.prepare("SELECT DISTINCT type FROM venues WHERE TRIM(type)<>'' ORDER BY type").all()
    .map((row) => row.type);
  let position = db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next_position FROM venue_types').get().next_position;
  for (const name of [...INITIAL_VENUE_TYPES, ...venueTypes]) {
    const type = String(name || '').trim();
    if (!type) continue;
    const current = existing.get(type);
    if (current) {
      if (current.deleted && venueTypes.includes(type)) {
        db.prepare('UPDATE venue_types SET active=1,deleted=0 WHERE name=?').run(type);
        current.active = 1;
        current.deleted = 0;
      }
      continue;
    }
    insert.run(type, position, now());
    existing.set(type, { name: type, active: 1, deleted: 0 });
    position += 1;
  }
}

function requireRole(user, roles) {
  httpErrorIf(!roles.includes(user.role), 403, 'لا تملك صلاحية تنفيذ هذا الإجراء.', 'forbidden');
}

/**
 * The legal documents this user may see (all of them, hidden ones too, for the administration).
 * sections/updated_at are the Arabic text; sections_en/updated_at_en the English. An empty list means not written yet.
 */
function loadLegalDocuments(db, user = null) {
  return legalDocumentsFor(db, user, masculinizeArabic);
}

const DEFAULT_PLATFORM_SETTINGS = {
  platform_name: 'أنس',
  support_email: 'support@riwaq.local',
  default_language: 'ar',
  timezone: 'Asia/Muscat',
  allow_registration: true,
  require_email_verification: false,
  require_phone_verification: false,
  // Sign-up and sign-in with a phone number and a WhatsApp code, once Meta approves the code template.
  phone_signup: true,
  maintenance_mode: false,
  auto_approve_venues: false,
  auto_approve_bookings: false,
  allow_guest_checkout: false,
  allow_cancellations: true,
  cancellation_window_days: 0,
  owner_response_hours: 48,
  payment_hours: 24,
  service_booking_enabled: true,
  session_days: 7,
  login_attempt_limit: 8,
  password_min_length: 12,
  notify_admin_new_booking: true,
  notify_admin_new_venue: true,
  notify_admin_support: true,
  notify_owner_booking: true,
  notify_customer_status: true,
  notify_email: true,
  thawani_checkout: false,
  // Separate switch, so a test-mode choice never turns on real charges.
  thawani_live_checkout: false,
  // Which gateway takes card payments: 'thawani' or 'ompay'. The two switches above turn card payments on.
  card_gateway: 'thawani',
  // Days after an event before its dues can be paid out; at least the 48-hour objection window.
  payout_hold_days: 2,
  // The platform account bulk payout files are drawn from.
  payout_debit_account: '',
  payout_debit_name: '',
  payout_narration: 'Ons payout',
  max_provider_portfolio_images: 12,
  max_provider_upload_mb: 10,
};

function loadPlatformSettings(db) {
  const row = db.prepare("SELECT value FROM platform_settings WHERE key='platform'").get();
  const saved = row ? JSON.parse(row.value) : {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid platform settings data.');
  const activation = db.prepare("SELECT value FROM platform_settings WHERE key='platform_confirmed'").get();
  const confirmed = activation ? JSON.parse(activation.value) : [];
  if (!Array.isArray(confirmed)) throw new Error('Invalid platform settings confirmation data.');
  const allowed = new Set(['password_min_length', 'max_provider_portfolio_images', 'max_provider_upload_mb', ...confirmed]);
  return {
    ...DEFAULT_PLATFORM_SETTINGS,
    ...Object.fromEntries(Object.entries(saved).filter(([key]) => allowed.has(key))),
  };
}

function effectiveCancellationDays(policy, days, settings) {
  return policy === 'deadline' ? Math.max(days, settings.cancellation_window_days) : days;
}

function loadVenueTypes(db) {
  return db.prepare('SELECT name,active FROM venue_types WHERE deleted=0 ORDER BY position')
    .all().map((row) => ({ name: row.name, active: Boolean(row.active) }));
}

function loadPaymentGateways(db, user) {
  if (user.role !== 'admin') return [];
  return db.prepare('SELECT id,name,provider,active,created_at,updated_at FROM payment_gateways ORDER BY created_at,id')
    .all().map((row) => ({ ...row, active: Boolean(row.active) }));
}

function validateVenueType(db, value) {
  const type = validateText(value, 'نوع القاعة', { max: 80 });
  httpErrorIf(!db.prepare('SELECT 1 FROM venue_types WHERE name=? AND active=1 AND deleted=0').get(type),
    400, 'نوع القاعة غير معتمد من الإدارة.', 'invalid_venue_type');
  return type;
}

function jsonResponse(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function startSession(db, userId, scope = 'public', sessionRole = '', userAgent = '') {
  const sessionId = randomId(32);
  const csrf = randomId(24);
  const ttlSeconds = loadPlatformSettings(db).session_days * 24 * 60 * 60;
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const secure = secureCookieAttribute();
  const names = COOKIE_NAMES[scope];
  const account = db.prepare('SELECT role FROM users WHERE id=?').get(userId);
  httpErrorIf(!account, 404, 'الحساب غير موجود.', 'user_not_found');
  const activeRole = sessionRole || account.role;
  httpErrorIf(!hasUserRole(db, userId, account.role, activeRole), 403, 'لم تتم الموافقة على هذا الدور.', 'role_not_granted');
  db.prepare(`INSERT INTO sessions(token_hash,user_id,session_role,csrf_hash,expires_at,created_at,display_id,user_agent) VALUES(?,?,?,?,?,?,?,?)`).run(
    hash(sessionId),
    userId,
    activeRole,
    hash(csrf),
    expiresAt,
    now(),
    randomId(16),
    scope === 'admin' ? String(userAgent).slice(0, 256) : '',
  );
  return {
    csrf,
    cookies: [
      `${names.session}=${encodeURIComponent(sessionId)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttlSeconds}${secure}`,
      `${names.csrf}=${encodeURIComponent(csrf)}; SameSite=Strict; Path=/; Max-Age=${ttlSeconds}${secure}`,
    ],
  };
}

function authenticate(db, req) {
  const scope = sessionScope(req);
  const cookie = parseCookies(req.headers.cookie)[COOKIE_NAMES[scope].session];
  if (!cookie || cookie.length > 100) throw new HttpError(401, 'انتهت الجلسة. سجّل الدخول مجددًا.', 'unauthorized');
  const session = db.prepare(`SELECT s.token_hash,s.user_id,s.session_role,s.csrf_hash,s.expires_at,u.id,u.name,u.email,u.role,u.active,u.created_at
    FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(hash(cookie));
  if (!session || session.expires_at <= Math.floor(Date.now() / 1000) || !session.active) {
    if (session) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(session.token_hash);
    throw new HttpError(401, 'انتهت الجلسة. سجّل الدخول مجددًا.', 'unauthorized');
  }
  const activeRole = session.session_role || session.role;
  if (!hasUserRole(db, session.id, session.role, activeRole)
    || ((activeRole === 'admin') !== (scope === 'admin'))) {
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(session.token_hash);
    throw new HttpError(401, 'انتهت الجلسة. سجّل الدخول مجددًا.', 'unauthorized');
  }
  return { session, user: asPublicUser({ ...session, role: activeRole }), scope };
}

function verifyCsrf(req, session, scope = 'public') {
  const token = req.headers['x-csrf-token'];
  const csrfCookie = parseCookies(req.headers.cookie)[COOKIE_NAMES[scope].csrf];
  httpErrorIf(typeof token !== 'string' || !csrfCookie || !secureEqual(token, csrfCookie) || !secureEqual(hash(token), session.csrf_hash), 403, 'انتهت صلاحية حماية الطلب. أعد تحميل الصفحة.', 'csrf_error');
}

const LOGIN_ADDRESS_ATTEMPT_LIMIT = 40;
// Wrong passwords for one account from every device together, so guessing from many addresses is stopped too.
const LOGIN_ACCOUNT_ATTEMPT_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The visitor's address. Behind the host's proxy the socket is the proxy, which appends
 * the real address as the last X-Forwarded-For entry; earlier entries can be forged.
 */
function clientAddress(req) {
  const socketAddress = req.socket?.remoteAddress || 'local';
  const proxied = /^(?:127\.|::1$|::ffff:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|::ffff:10\.|::ffff:192\.168\.|f[cd])/i.test(socketAddress);
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map((item) => item.trim()).filter(Boolean).at(-1);
  return proxied && forwarded && forwarded.length <= 64 ? forwarded : socketAddress;
}

/**
 * For the family vote and guest reply pages. The secret code in their address is what lets someone act, and
 * in-app browsers (WhatsApp's among them) post these forms with "Origin: null", so that is accepted; an origin
 * naming another site is still refused.
 */
function verifyFormOrigin(req) {
  if (req.headers.origin === 'null') return;
  verifyOrigin(req);
}

function verifyOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new HttpError(403, 'مصدر الطلب غير صالح.', 'invalid_origin');
  }
  const expectedHost = req.headers.host;
  if (!expectedHost || parsed.host !== expectedHost || !['http:', 'https:'].includes(parsed.protocol)) {
    throw new HttpError(403, 'رُفض طلب عابر للمواقع.', 'invalid_origin');
  }
}

/** A request body exactly as sent, for checking a signature over it. */
async function readRawBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    httpErrorIf(size > limit, 413, 'حجم الطلب أكبر من المسموح.', 'payload_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJson(req, limit = MAX_JSON_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'حجم الطلب أكبر من الحد المسموح.', 'payload_too_large');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'صيغة الطلب غير صالحة.', 'invalid_json');
  }
}

function saveAudit(db, actorId, action) {
  db.prepare('INSERT INTO audit_log(actor_id,action,created_at) VALUES(?,?,?)').run(actorId || null, action.slice(0, 300), now());
}

function persistNotification(db, userId, title, detail) {
  db.prepare('INSERT INTO notifications(id,user_id,title,detail,created_at) VALUES(?,?,?,?,?)').run(slugId('N'), userId, title.slice(0, 120), detail.slice(0, 500), now());
}

function providerProfileOf(db, userId) {
  const row = db.prepare('SELECT bio,governorates,updated_at FROM provider_profiles WHERE user_id=?').get(userId);
  return { bio: row?.bio || '', governorates: safeJson(row?.governorates, []) || [], updated_at: row?.updated_at || '' };
}

/** One entry per provider customers can book: who they are, where they work and how customers rated them. */
function loadServiceProviders(db) {
  return db.prepare(`SELECT u.id,u.name,COALESCE(pp.bio,'') AS bio,COALESCE(pp.governorates,'[]') AS governorates,
      (SELECT AVG(r.rating) FROM service_reviews r JOIN service_bookings b ON b.id=r.booking_id WHERE b.provider_id=u.id AND r.status='approved') AS rating,
      (SELECT COUNT(*) FROM service_reviews r JOIN service_bookings b ON b.id=r.booking_id WHERE b.provider_id=u.id AND r.status='approved') AS reviews,
      (SELECT COUNT(*) FROM service_bookings b WHERE b.provider_id=u.id AND b.status='confirmed') AS bookings_count
    FROM users u LEFT JOIN provider_profiles pp ON pp.user_id=u.id
    WHERE u.active=1 AND EXISTS (SELECT 1 FROM provider_services s WHERE s.provider_id=u.id AND s.active=1)`).all()
    .map((row) => ({
      ...row,
      governorates: safeJson(row.governorates, []) || [],
      rating: row.rating === null ? 0 : Math.round(Number(row.rating) * 10) / 10,
      reviews: Number(row.reviews),
      bookings_count: Number(row.bookings_count),
    }));
}

function createOwnerVenueDraft(db, application, createdAt = now()) {
  if (db.prepare('SELECT 1 FROM venues WHERE owner_id=? LIMIT 1').get(application.user_id)) return null;
  const media = db.prepare(`SELECT id,name,path,mime_type,size,created_at FROM owner_application_media
    WHERE application_id=? ORDER BY created_at,id`).all(application.id);
  const venueId = `v-${randomId(12)}`;
  const features = application.amenities.split(/[,،]/).map((item) => item.trim()).filter(Boolean);
  const policy = safeJson(application.policy_answers, {}) || {};
  const cancellation = policy.cancellation || { policy: 'non_refundable', days: 1 };
  db.prepare(`INSERT INTO venues(
    id,venue_number,license_number,governorate,name,city,area,capacity,price,packages,latitude,longitude,
    type,features,market_code,owner_id,status,image_path,setup_complete,bank_name,bank_account_name,bank_iban,created_at,updated_at,
    policy_answers,cancellation_policy,cancellation_days,bank_account_number
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    venueId, nextVenueNumber(db), application.license_number, application.governorate,
    application.venue_name_ar, application.city, application.village, 1, 1, '[]',
    application.latitude, application.longitude, application.property_type, JSON.stringify(features),
    'OM', application.user_id, 'review', media[0]?.path || null, 0,
    application.bank_name, application.account_holder_english, application.bank_iban, createdAt, createdAt,
    JSON.stringify(policy.answers || {}), cancellation.policy, cancellation.days,
    String(application.bank_account_number || '').replace(/[\s-]+/g, ''),
  );
  const insertMedia = db.prepare(`INSERT INTO venue_media(id,venue_id,kind,name,path,mime_type,size,created_at)
    VALUES(?,?,'image',?,?,?,?,?)`);
  for (const image of media) {
    insertMedia.run(randomId(), venueId, image.name, image.path, image.mime_type, image.size, image.created_at);
  }
  return venueId;
}

function syncOwnerApplicationVenueMedia(db, venueId) {
  const venue = db.prepare('SELECT owner_id FROM venues WHERE id=?').get(venueId);
  if (!venue?.owner_id) return;
  const application = db.prepare("SELECT id FROM owner_applications WHERE user_id=? AND status='approved' ORDER BY reviewed_at DESC LIMIT 1").get(venue.owner_id);
  if (!application) return;
  const venueRow = db.prepare('SELECT name,image_path FROM venues WHERE id=?').get(venueId);
  const media = db.prepare(`SELECT name,path,mime_type,size,created_at FROM venue_media
    WHERE venue_id=? AND kind='image' ORDER BY created_at,id`).all(venueId);
  const insertMedia = db.prepare(`INSERT OR IGNORE INTO owner_application_media(
    id,application_id,name,path,mime_type,size,created_at
  ) VALUES(?,?,?,?,?,?,?)`);
  if (venueRow?.image_path) {
    const coverMime = venueRow.image_path.endsWith('.webp') ? 'image/webp'
      : venueRow.image_path.endsWith('.jpg') || venueRow.image_path.endsWith('.jpeg') ? 'image/jpeg'
        : 'image/png';
    insertMedia.run(randomId(), application.id, `${venueRow.name || 'صورة الغلاف'}`,
      venueRow.image_path, coverMime, 1, now());
  }
  for (const image of media) {
    insertMedia.run(randomId(), application.id, image.name, image.path, image.mime_type, image.size, image.created_at);
  }
}

function reconcileApprovedOwnerApplications(db) {
  const applications = db.prepare(`SELECT a.*,u.active AS user_active
    FROM owner_applications a JOIN users u ON u.id=a.user_id
    WHERE a.status='approved' ORDER BY a.reviewed_at,a.created_at,a.id`).all();
  dbTransaction(db, () => {
    for (const application of applications) {
      db.prepare('INSERT OR IGNORE INTO user_roles(user_id,role,granted_at) VALUES(?, ?, ?)')
        .run(application.user_id, 'owner', application.reviewed_at || application.created_at);
      const venueId = createOwnerVenueDraft(db, application, application.reviewed_at || application.created_at);
      if (venueId) syncOwnerApplicationVenueMedia(db, venueId);
      else {
        const venue = db.prepare('SELECT id FROM venues WHERE owner_id=? LIMIT 1').get(application.user_id);
        if (venue) syncOwnerApplicationVenueMedia(db, venue.id);
      }
    }
  });
}

async function saveOwnerApplicationImages(db, uploadsDirectory, applicationId, images, createdAt, persistApplication = () => applicationId) {
  const existingImageCount = db.prepare('SELECT COUNT(*) AS count FROM owner_application_media WHERE application_id=?').get(applicationId).count;
  httpErrorIf(existingImageCount + images.length > MAX_OWNER_APPLICATION_IMAGES,
    400, `يمكن إرفاق ${MAX_OWNER_APPLICATION_IMAGES} صور كحد أقصى للطلب.`, 'owner_application_image_limit');
  const savedImages = [];
  try {
    if (images.length) {
      await mkdir(uploadsDirectory, { recursive: true, mode: 0o700 });
      for (const image of images) {
        const filename = `${randomBytes(20).toString('hex')}.${image.extension}`;
        await writeFile(path.join(uploadsDirectory, filename), image.content, { flag: 'wx', mode: 0o600 });
        savedImages.push({
          id: randomId(), application_id: applicationId,
          name: image.name, path: `/media/${filename}`, mime_type: image.mimeType,
          size: image.content.length, created_at: createdAt,
        });
      }
    }
    const savedApplicationId = dbTransaction(db, () => {
      const savedApplicationId = persistApplication();
      const insertMedia = db.prepare(`INSERT INTO owner_application_media(
        id,application_id,name,path,mime_type,size,created_at
      ) VALUES(?,?,?,?,?,?,?)`);
      for (const image of savedImages) {
        insertMedia.run(image.id, savedApplicationId, image.name, image.path, image.mime_type, image.size, image.created_at);
      }
      return savedApplicationId;
    });
    return {
      applicationId: savedApplicationId,
      media: savedImages.map(({ application_id, ...image }) => image),
    };
  } catch (error) {
    for (const image of savedImages) {
      try {
        await unlink(path.join(uploadsDirectory, path.basename(image.path)));
      } catch (cleanupError) {
        console.error('Unable to remove an owner application image after a failed save:', cleanupError);
      }
    }
    throw error;
  }
}

async function insertOwnerApplication(db, userId, application, createdAt, images = [], uploadsDirectory = '') {
  const existing = db.prepare('SELECT id FROM owner_applications WHERE user_id=?').get(userId);
  const applicationId = existing?.id || randomId();
  return saveOwnerApplicationImages(db, uploadsDirectory, applicationId, images, createdAt, () => {
    db.prepare(`INSERT INTO owner_applications(
      id,user_id,owner_type,owner_full_name,phone,bank_name,bank_account_number,bank_alias,bank_iban,
      account_holder_english,venue_name_ar,venue_name_en,venue_description_ar,venue_description_en,property_email,
      license_number,contact_phone_1,contact_phone_2,property_type,country,governorate,city,village,map_url,
      latitude,longitude,venue_area,rooms,bathrooms,amenities,policy_answers,status,created_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET
      owner_type=excluded.owner_type,owner_full_name=excluded.owner_full_name,phone=excluded.phone,
      bank_name=excluded.bank_name,bank_account_number=excluded.bank_account_number,bank_alias=excluded.bank_alias,
      bank_iban=excluded.bank_iban,account_holder_english=excluded.account_holder_english,
      venue_name_ar=excluded.venue_name_ar,venue_name_en=excluded.venue_name_en,
      venue_description_ar=excluded.venue_description_ar,venue_description_en=excluded.venue_description_en,
      property_email=excluded.property_email,license_number=excluded.license_number,
      contact_phone_1=excluded.contact_phone_1,contact_phone_2=excluded.contact_phone_2,
      property_type=excluded.property_type,country=excluded.country,governorate=excluded.governorate,
      city=excluded.city,village=excluded.village,map_url=excluded.map_url,
      latitude=excluded.latitude,longitude=excluded.longitude,venue_area=excluded.venue_area,
      rooms=excluded.rooms,bathrooms=excluded.bathrooms,amenities=excluded.amenities,
      policy_answers=excluded.policy_answers,status='pending',rejection_reason='',created_at=excluded.created_at,reviewed_at=NULL`).run(
      applicationId, userId, application.owner_type, application.owner_full_name, application.phone,
      application.bank_name, application.bank_account_number, application.bank_alias, application.bank_iban,
      application.account_holder_english, application.venue_name_ar, application.venue_name_en,
      application.venue_description_ar, application.venue_description_en, application.property_email,
      application.license_number, application.contact_phone_1, application.contact_phone_2,
      application.property_type, application.country, application.governorate, application.city,
      application.village, application.map_url, application.latitude, application.longitude,
      application.venue_area, application.rooms, application.bathrooms, application.amenities,
      JSON.stringify(application.policy_answers || { answers: {}, cancellation: null }), 'pending', createdAt,
    );
    return db.prepare('SELECT id FROM owner_applications WHERE user_id=?').get(userId).id;
  });
}

function validateUnavailableDateRange(body, today, allowToday = false) {
  const start = typeof body.start === 'string' ? body.start : '';
  const end = typeof body.end === 'string' ? body.end : '';
  httpErrorIf(typeof body.blocked !== 'boolean', 400, 'حدد حالة إشغال الفترة.', 'invalid_availability');
  httpErrorIf(!isIsoDate(start) || !isIsoDate(end) || start > end
    || (body.blocked && (allowToday ? start < today : start <= today)),
  400, allowToday ? 'اختر فترة تواريخ صالحة؛ لا يمكن حجب الأيام الماضية.' : 'اختر فترة تواريخ صالحة؛ يجب أن يكون الحجب في المستقبل.', 'invalid_date_range');
  const startTime = Date.parse(`${start}T00:00:00.000Z`);
  const days = (Date.parse(`${end}T00:00:00.000Z`) - startTime) / 86400000 + 1;
  httpErrorIf(days > 366, 400, 'الحد الأقصى للفترة ٣٦٦ يومًا.', 'date_range_too_long');
  return { start, end, startTime, days, blocked: body.blocked };
}

function validateCustomerSearchRange(start, end, today) {
  httpErrorIf(!isIsoDate(start) || !isIsoDate(end) || start <= today || end < start,
    400, 'اختر فترة حجز مستقبلية صالحة.', 'invalid_date_range');
  const startTime = Date.parse(`${start}T00:00:00.000Z`);
  const days = (Date.parse(`${end}T00:00:00.000Z`) - startTime) / 86400000 + 1;
  httpErrorIf(days > 366, 400, 'الحد الأقصى لفترة البحث ٣٦٦ يومًا.', 'date_range_too_long');
  return { start, end, days };
}

function applyUnavailableDateRange(db, range, { findConflicts, insertDate, deleteDates }) {
  return dbTransaction(db, () => {
    if (!range.blocked) return { changed: Number(deleteDates().changes) };
    const conflicts = findConflicts().map((row) => row.date);
    if (conflicts.length) return { conflicts };
    let changed = 0;
    for (let day = 0; day < range.days; day++) {
      const date = new Date(range.startTime + day * 86400000).toISOString().slice(0, 10);
      changed += Number(insertDate(date).changes);
    }
    return { changed };
  });
}

function findVenue(db, id) {
  const row = db.prepare(`SELECT * FROM venues WHERE id=?`).get(id);
  return venueFromRow(row);
}

const VENUE_EDIT_FIELDS = [
  'name', 'governorate', 'city', 'area', 'type', 'capacity', 'price', 'deposit',
  'cancellation_policy', 'cancellation_days', 'booking_start', 'booking_end',
  'packages', 'latitude', 'longitude', 'features', 'policies', 'offer_title',
  'offer_description', 'offer_expires_at', 'bank_name', 'bank_account_name', 'bank_iban',
  'bank_account_number', 'image_path', 'setup_complete', 'policy_answers',
];

function venueEditSnapshot(db, venue) {
  const fields = Object.fromEntries(VENUE_EDIT_FIELDS.map((key) => [key, venue[key]]));
  const media = db.prepare(`SELECT id,venue_id,kind,name,path,mime_type,size,created_at FROM venue_media
    WHERE venue_id=? ORDER BY created_at,id`).all(venue.id).map((item) => ({ ...item, size: Number(item.size) }));
  return { owner_id: venue.owner_id, status: venue.status, market_code: venue.market_code, fields, media };
}

function loadVenueEdit(db, venueId) {
  const row = db.prepare('SELECT * FROM venue_edit_drafts WHERE venue_id=?').get(venueId);
  return row ? { ...row, base: JSON.parse(row.base_json), draft: JSON.parse(row.draft_json) } : null;
}

function venueEditView(venue, edit) {
  return edit ? { ...venue, ...edit.draft.fields, image: edit.draft.fields.image_path || '' } : venue;
}

function stageVenueEditInTransaction(db, venueId, user, update, uploadPath = '', uploadToken = '') {
  const venue = findVenue(db, venueId);
  httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
  assertVenueAccess(user, venue);
  if (uploadToken) {
    httpErrorIf(!db.prepare('SELECT 1 FROM venue_edit_uploads WHERE id=? AND venue_id=? AND owner_id=?').get(uploadToken, venueId, user.id),
      409, 'أُلغيت عملية رفع الملف؛ أعد المحاولة.', 'venue_upload_cancelled');
  }
  const edit = loadVenueEdit(db, venueId);
  httpErrorIf(edit && edit.owner_id !== user.id, 409, 'تغير مالك القاعة؛ لا يمكن تعديل الطلب.', 'venue_edit_owner_changed');
  const base = edit ? edit.base : venueEditSnapshot(db, venue);
  const draft = edit ? edit.draft : JSON.parse(JSON.stringify(base));
  update(draft);
  const revision = randomId();
  db.prepare(`INSERT INTO venue_edit_drafts(venue_id,owner_id,status,revision,base_json,draft_json,updated_at)
    VALUES(?,?,'editing',?,?,?,?) ON CONFLICT(venue_id) DO UPDATE SET
    status='editing',revision=excluded.revision,draft_json=excluded.draft_json,updated_at=excluded.updated_at`)
    .run(venueId, user.id, revision, JSON.stringify(base), JSON.stringify(draft), now());
  if (uploadPath) db.prepare('INSERT INTO venue_draft_uploads(path,venue_id,owner_id) VALUES(?,?,?)').run(uploadPath, venueId, user.id);
  if (uploadToken) db.prepare('DELETE FROM venue_edit_uploads WHERE id=?').run(uploadToken);
  return { draft, revision };
}

function stageVenueEdit(db, venueId, user, update, uploadPath = '', uploadToken = '') {
  return dbTransaction(db, () => stageVenueEditInTransaction(db, venueId, user, update, uploadPath, uploadToken));
}

function beginVenueUpload(db, venueId, user) {
  if (user.role !== 'owner') return '';
  return dbTransaction(db, () => {
    const venue = findVenue(db, venueId);
    httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
    assertVenueAccess(user, venue);
    if (ownerNeedsVenueEdit(db, user, venue)) stageVenueEditInTransaction(db, venueId, user, () => {});
    const token = randomId();
    db.prepare('INSERT INTO venue_edit_uploads(id,venue_id,owner_id) VALUES(?,?,?)').run(token, venueId, user.id);
    return token;
  });
}

const VENUE_BANK_FIELDS = ['bank_name', 'bank_account_name', 'bank_iban', 'bank_account_number'];

/** Whether a pending venue edit changes where the owner is paid. */
function venueBankChanged(edit) {
  return VENUE_BANK_FIELDS.some((key) => (edit.draft.fields[key] ?? '') !== (edit.base.fields[key] ?? edit.draft.fields[key] ?? ''));
}

/** A bank account number: digits only, or empty when the venue is paid by IBAN. */
function venueAccountNumber(value, fallback) {
  if (value === undefined) return fallback;
  const number = String(value || '').trim().replace(/[\s-]+/g, '');
  httpErrorIf(Boolean(number) && !/^\d{6,20}$/.test(number), 400, 'رقم الحساب البنكي يتكون من 6 إلى 20 رقمًا.', 'invalid_account_number');
  return number;
}

function ownerNeedsVenueEdit(db, user, venue) {
  return user.role === 'owner' && (venue.status !== 'review' || Boolean(loadVenueEdit(db, venue.id)));
}

function assertVenueAccess(user, venue) {
  if (user.role === 'admin') return;
  if (user.role === 'owner' && venue?.owner_id === user.id) return;
  throw new HttpError(403, 'لا تملك صلاحية إدارة هذه القاعة.', 'forbidden');
}

/** Live mode owes nothing for a card payment that was simulated or made in a gateway's test environment. */
const collectedOnly = (live) => (live ? `AND (EXISTS (SELECT 1 FROM thawani_sessions s WHERE s.booking_id=b.id AND s.live=1 AND s.status='paid')
  OR EXISTS (SELECT 1 FROM ompay_transactions o WHERE o.booking_id=b.id AND o.live=1 AND o.status='paid')
  OR (b.payment_method='bank_transfer' AND b.transfer_to='platform'))` : '');
/** The part of a booking's price OMPAY already paid into the owner's or provider's own account when it was made. */
const gatewayShare = (kind) => `COALESCE((SELECT o.split_amount FROM ompay_transactions o WHERE o.booking_id=b.id AND o.kind='${kind}' AND o.status='paid' LIMIT 1),0)`;

/** What the platform still owes venue owners. Transfers made to the venue's own account (before 2027-01) are not owed again. */
/**
 * What the owner earns from a venue booking: the rental kept after refunds, less commission. A discount the
 * platform funds (platform_discount) is added back first, so the owner is paid as if there were no discount.
 */
function venueOwnerNet(booking) {
  const total = Number(booking.total);
  const rental = Number((total - Number(booking.rental_refund || 0)).toFixed(2));
  const funded = Number(booking.platform_discount || 0);
  const gross = total > 0 && funded > 0 ? Number((rental * (total + funded) / total).toFixed(2)) : rental;
  return Number((gross - Number((gross * booking.commission_rate / 100).toFixed(2))).toFixed(2));
}

function loadVenuePayoutBalances(db, user, currentTime = new Date(), live = false) {
  if (!['admin', 'owner'].includes(user.role)) return [];
  const ownerFilter = user.role === 'admin' ? 'WHERE v.owner_id IS NOT NULL' : 'WHERE v.owner_id=?';
  const ownerArgs = user.role === 'admin' ? [] : [user.id];
  return db.prepare(`SELECT v.id AS venue_id,v.name AS venue,v.owner_id,u.name AS owner,
      v.bank_name,v.bank_account_name,v.bank_iban,v.bank_account_number,m.currency_code AS currency,
      COALESCE((SELECT SUM(p.amount) FROM owner_payouts p
        WHERE p.venue_id=v.id AND p.owner_id=v.owner_id),0) AS transferred
    FROM venues v JOIN users u ON u.id=v.owner_id JOIN markets m ON m.code=v.market_code
    ${ownerFilter} ORDER BY v.name COLLATE NOCASE`).all(...ownerArgs).map((row) => {
    const bookings = db.prepare(`SELECT b.*,m.time_zone,${gatewayShare('venue')} AS gateway_share FROM bookings b
      JOIN venues v ON v.id=b.venue_id JOIN markets m ON m.code=v.market_code
      WHERE b.venue_id=? AND NOT (b.payment_method='bank_transfer' AND b.transfer_to<>'platform') AND b.payment_status IN ('paid','refunded') ${collectedOnly(live)}`).all(row.venue_id);
    let held = 0;
    const holdDays = loadPlatformSettings(db).payout_hold_days;
    const earned = Math.round(bookings.reduce((sum, booking) => {
      const eligible = booking.status === 'confirmed' && booking.payment_status === 'paid';
      // A paid booking the customer cancelled keeps whatever rental the cancellation policy did not return.
      const retainedCancellation = booking.status === 'cancelled' && booking.payment_status === 'paid';
      if (!eligible && !retainedCancellation) return sum;
      const net = venueOwnerNet(booking);
      // A share OMPAY paid to the owner at payment time is not owed again, nor are its later refunds: OMPAY takes
      // those back from the same account.
      const due = booking.gateway_share > 0 ? 0 : net;
      if (duesHeld(booking, booking.time_zone, currentTime, holdDays)) held += due;
      return sum + due;
    }, 0) * 100) / 100;
    held = Math.round(held * 100) / 100;
    const transferred = Math.round(Number(row.transferred) * 100) / 100;
    return {
      ...row,
      earned,
      held,
      transferred,
      remaining: Math.round((earned - held - transferred) * 100) / 100,
    };
  });
}

function loadOwnerPayouts(db, user) {
  if (!['admin', 'owner'].includes(user.role)) return [];
  const ownerFilter = user.role === 'admin' ? '' : 'WHERE p.owner_id=?';
  const ownerArgs = user.role === 'admin' ? [] : [user.id];
  return db.prepare(`SELECT p.id,p.venue_id,p.owner_id,v.name AS venue,u.name AS owner,
      p.amount,p.currency,p.transfer_date,p.reference,p.created_at
    FROM owner_payouts p JOIN venues v ON v.id=p.venue_id JOIN users u ON u.id=p.owner_id
    ${ownerFilter} ORDER BY p.transfer_date DESC,p.created_at DESC LIMIT 500`).all(...ownerArgs)
    .map((row) => ({ ...row, amount: Number(row.amount) }));
}

function loadServiceBalances(db, user, currentTime = new Date(), live = false) {
  if (!['provider', 'admin'].includes(user.role)) return [];
  const bookings = db.prepare(`SELECT b.*,u.name AS provider_name FROM service_bookings b
    JOIN users u ON u.id=b.provider_id
    WHERE b.payment_status='paid' AND NOT (b.refund_status='due' AND b.status='cancelled') AND b.status IN ('confirmed','cancelled') ${collectedOnly(live)}
    AND ${gatewayShare('service')}=0
    ${user.role === 'provider' ? 'AND b.provider_id=?' : ''}`).all(...(user.role === 'provider' ? [user.id] : []));
  const balances = new Map();
  for (const booking of bookings) {
    if (booking.status !== 'cancelled' && !bookingHasEnded(booking, 'Asia/Muscat', currentTime)) continue;
    let balance = balances.get(booking.provider_id);
    if (!balance) {
      balance = { provider_id: booking.provider_id, provider_name: booking.provider_name, gross_cents: 0, commission_cents: 0, held_cents: 0 };
      balances.set(booking.provider_id, balance);
    }
    const cents = Math.round((booking.price - booking.refund_amount) * 100);
    const commission = Math.round(cents * booking.commission_rate / 100);
    balance.gross_cents += cents;
    balance.commission_cents += commission;
    if (duesHeld(booking, 'Asia/Muscat', currentTime, loadPlatformSettings(db).payout_hold_days)) balance.held_cents += cents - commission;
  }
  const account = db.prepare('SELECT bank_name,bank_iban,bank_account_number,account_holder_english AS bank_account_name FROM provider_applications WHERE user_id=?');
  const transferred = db.prepare(`SELECT provider_id,SUM(amount_cents) AS total FROM service_payouts
    ${user.role === 'provider' ? 'WHERE provider_id=?' : ''} GROUP BY provider_id`)
    .all(...(user.role === 'provider' ? [user.id] : []));
  const transferredByProvider = new Map(transferred.map((row) => [row.provider_id, Number(row.total)]));
  return [...balances.values()].map((balance) => {
    const paid = transferredByProvider.get(balance.provider_id) || 0;
    const net = balance.gross_cents - balance.commission_cents;
    return { provider_id: balance.provider_id, provider_name: balance.provider_name,
      ...(user.role === 'admin' ? account.get(balance.provider_id) : {}),
      gross: balance.gross_cents / 100, commission: balance.commission_cents / 100,
      net: net / 100, held: balance.held_cents / 100,
      transferred: paid / 100, remaining: (net - balance.held_cents - paid) / 100 };
  });
}

function loadServicePayouts(db, user) {
  if (!['provider', 'admin'].includes(user.role)) return [];
  return db.prepare(`SELECT p.id,p.provider_id,u.name AS provider_name,p.amount_cents,p.reference,p.transfer_date,p.created_at
    FROM service_payouts p JOIN users u ON u.id=p.provider_id
    ${user.role === 'provider' ? 'WHERE p.provider_id=?' : ''}
    ORDER BY p.created_at DESC,p.id DESC LIMIT 500`)
    .all(...(user.role === 'provider' ? [user.id] : []))
    .map(({ amount_cents, ...payout }) => ({ ...payout, amount: amount_cents / 100 }));
}

// A date a customer asked to move to stays held until the owner answers.
function bookingsConflict(db, venueId, date, start, end, ignoreId = '') {
  return Boolean(db.prepare(`SELECT 1 FROM bookings WHERE venue_id=? AND id<>?
    AND status IN ('pending','awaiting_payment','confirmed') AND ? < end AND ? > start
    AND (date=? OR (reschedule_status='pending' AND reschedule_date=?)) LIMIT 1`)
    .get(venueId, ignoreId, start, end, date, date));
}

/** The owner's date-change answer: 0 when not allowed, otherwise the days before the event a request must come. */
function venueRescheduleDays(db, venue) {
  const item = db.prepare("SELECT id FROM venue_policy_items WHERE system_key='reschedule' AND active=1").get();
  const answers = typeof venue.policy_answers === 'string' ? safeJson(venue.policy_answers, {}) : venue.policy_answers;
  const answer = item && answers ? answers[item.id] : null;
  return answer?.allowed ? Math.max(1, Number(answer.days) || 1) : 0;
}

function isVenueDateBlocked(db, venueId, date) {
  return Boolean(db.prepare('SELECT 1 FROM venue_unavailable_dates WHERE venue_id=? AND date=?').get(venueId, date));
}

/** Cheap fingerprint of what an open page shows, so pages reload their data only when something happened. */
function loadDataVersion(db, user) {
  const latest = (table, where = '', ...args) => Object.values(db.prepare(`SELECT COUNT(*) AS total,COALESCE(MAX(${table === 'notifications' ? 'created_at' : 'updated_at'}),'') AS latest
    FROM ${table} ${where}`).get(...args)).join('@');
  const [venueFilter, serviceFilter] = {
    admin: ['', ''],
    owner: ['WHERE venue_id IN (SELECT id FROM venues WHERE owner_id=?)', 'WHERE 0'],
    provider: ['WHERE 0', 'WHERE provider_id=?'],
  }[user.role] || ['WHERE customer_id=?', 'WHERE customer_id=?'];
  const args = (filter) => (filter.includes('?') ? [user.id] : []);
  return [
    latest('bookings', venueFilter, ...args(venueFilter)),
    latest('service_bookings', serviceFilter, ...args(serviceFilter)),
    latest('notifications', 'WHERE user_id=?', user.id),
  ].join('|');
}

function loadBootstrap(db, user, currentTime = new Date(), live = false) {
  if (user.role === 'owner') {
    const application = db.prepare("SELECT * FROM owner_applications WHERE user_id=? AND status='approved'").get(user.id);
    if (application && !db.prepare('SELECT 1 FROM venues WHERE owner_id=? LIMIT 1').get(user.id)) {
      dbTransaction(db, () => createOwnerVenueDraft(db, application));
    }
    const ownedVenue = db.prepare('SELECT id FROM venues WHERE owner_id=? LIMIT 1').get(user.id);
    if (ownedVenue) syncOwnerApplicationVenueMedia(db, ownedVenue.id);
  }
  const venueFilter = user.role === 'admin'
    ? ['', []]
    : user.role === 'owner'
      ? ['WHERE owner_id=?', [user.id]]
      : user.role === 'provider'
        ? ['WHERE 0', []]
        : [`WHERE status='active'`, []];
  const venueRows = db.prepare(`SELECT * FROM venues ${venueFilter[0]} ORDER BY created_at DESC`).all(...venueFilter[1]);
  const venueIds = venueRows.map((venue) => venue.id);
  const confirmedVenueIds = user.role === 'customer'
    ? new Set(db.prepare(`SELECT DISTINCT venue_id FROM bookings
        WHERE customer_id=? AND status='confirmed' AND payment_status='paid'`).all(user.id).map((row) => row.venue_id))
    : null;
  const mediaRows = venueIds.length
    ? db.prepare(`SELECT id,venue_id,kind,name,path,mime_type,size,created_at FROM venue_media
        WHERE venue_id IN (${venueIds.map(() => '?').join(',')}) ORDER BY created_at`).all(...venueIds)
    : [];
  const mediaByVenue = new Map();
  for (const media of mediaRows) {
    const items = mediaByVenue.get(media.venue_id) || [];
    items.push({ ...media, size: Number(media.size) });
    mediaByVenue.set(media.venue_id, items);
  }
  const blockedDateRows = user.role === 'owner' && venueIds.length
    ? db.prepare(`SELECT venue_id,date,reason,note FROM venue_unavailable_dates WHERE venue_id IN (${venueIds.map(() => '?').join(',')}) ORDER BY date`).all(...venueIds)
    : [];
  const blockedDatesByVenue = new Map();
  for (const row of blockedDateRows) {
    const dates = blockedDatesByVenue.get(row.venue_id) || [];
    dates.push({ date: row.date, reason: row.reason || '', note: row.note || '' });
    blockedDatesByVenue.set(row.venue_id, dates);
  }
  // Completed bookings per venue, for the "most booked" sort.
  const bookingCounts = new Map(venueIds.length
    ? db.prepare(`SELECT venue_id,COUNT(*) AS count FROM bookings WHERE status='confirmed' AND payment_status='paid'
        AND venue_id IN (${venueIds.map(() => '?').join(',')}) GROUP BY venue_id`).all(...venueIds).map((row) => [row.venue_id, Number(row.count)])
    : []);
  const venues = venueRows.map((row) => {
    let venue = venueFromRow(row);
    const edit = ['owner', 'admin'].includes(user.role) ? loadVenueEdit(db, row.id) : null;
    if (user.role === 'owner' && edit && edit.owner_id === user.id) venue = venueEditView(venue, edit);
    if (user.role === 'customer') {
      delete venue.commission_rate;
      venue.cancellation_days = effectiveCancellationDays(venue.cancellation_policy, venue.cancellation_days, loadPlatformSettings(db));
      venue.cancellation_allowed = loadPlatformSettings(db).allow_cancellations;
      if (!confirmedVenueIds.has(row.id)) {
        venue.latitude = null;
        venue.longitude = null;
        venue.area = '';
      }
    }
    // Customers transfer to the platform's account (bootstrap's transferAccount), never to the venue's.
    if (user.role === 'customer') {
      for (const field of ['bank_name', 'bank_account_name', 'bank_iban', 'bank_account_number']) delete venue[field];
    }
    return {
      ...venue,
      // Attachments hold the municipal licence: only the venue's owner and the admin see them.
      media: (user.role === 'owner' && edit && edit.owner_id === user.id ? edit.draft.media : (mediaByVenue.get(row.id) || []))
        .filter((item) => item.kind === 'image' || user.role === 'admin' || (user.role === 'owner' && row.owner_id === user.id)),
      ...(user.role === 'owner' && edit && edit.owner_id === user.id
        ? { edit_status: edit.status, edit_revision: edit.revision } : {}),
      ...(['owner', 'admin'].includes(user.role) && db.prepare('SELECT 1 FROM venue_edit_uploads WHERE venue_id=?').get(row.id)
        ? { upload_in_progress: true } : {}),
      ...(user.role === 'admin' && edit?.status === 'editing' ? { edit_in_progress: { revision: edit.revision } } : {}),
      ...(user.role === 'admin' && edit?.status === 'pending'
        ? { pending_edit: { revision: edit.revision, fields: edit.draft.fields, media: edit.draft.media } } : {}),
      bookings_count: bookingCounts.get(row.id) || 0,
      ...(user.role === 'owner' ? {
        blocked_dates: (blockedDatesByVenue.get(row.id) || []).map((item) => item.date),
        blocked_details: blockedDatesByVenue.get(row.id) || [],
      } : {}),
    };
  });
  const bookingQuery = user.role === 'admin'
    ? `SELECT b.*,u.name AS customer,u.email AS customer_email,v.name AS venue,v.city,v.area,v.owner_id,
         r.rating,r.criteria AS review_criteria,r.message AS review,r.created_at AS reviewed_at
       FROM bookings b JOIN users u ON u.id=b.customer_id JOIN venues v ON v.id=b.venue_id
       LEFT JOIN reviews r ON r.booking_id=b.id ORDER BY b.created_at DESC LIMIT 300`
    : user.role === 'owner'
      ? `SELECT b.*,u.name AS customer,u.email AS customer_email,v.name AS venue,v.city,v.area,v.owner_id,
           r.rating,r.criteria AS review_criteria,r.message AS review,r.created_at AS reviewed_at
         FROM bookings b JOIN users u ON u.id=b.customer_id JOIN venues v ON v.id=b.venue_id
         LEFT JOIN reviews r ON r.booking_id=b.id WHERE v.owner_id=? ORDER BY b.created_at DESC LIMIT 300`
      : `SELECT b.*,u.name AS customer,u.email AS customer_email,v.name AS venue,v.city,
           CASE WHEN b.status='confirmed' AND b.payment_status='paid' THEN v.area ELSE '' END AS area,v.owner_id,
           CASE WHEN b.status='confirmed' AND b.payment_status='paid' THEN v.latitude ELSE NULL END AS venue_latitude,
           CASE WHEN b.status='confirmed' AND b.payment_status='paid' THEN v.longitude ELSE NULL END AS venue_longitude,
           NULL AS commission_rate,
           r.rating,r.criteria AS review_criteria,r.message AS review,r.created_at AS reviewed_at
         FROM bookings b JOIN users u ON u.id=b.customer_id JOIN venues v ON v.id=b.venue_id
         LEFT JOIN reviews r ON r.booking_id=b.id WHERE b.customer_id=? ORDER BY b.created_at DESC LIMIT 300`;
  const bookingArgs = user.role === 'admin' ? [] : [user.id];
  const bookings = db.prepare(bookingQuery).all(...bookingArgs)
    .map((booking) => formatBooking(booking, user.role !== 'customer'));
  const markets = db.prepare(user.role === 'admin'
    ? 'SELECT * FROM markets ORDER BY code'
    : 'SELECT * FROM markets WHERE active=1 ORDER BY code').all()
    .map((market) => ({
      ...market,
      tax: Number(market.tax),
      cities: safeJson(market.cities),
      governorates: market.code === 'OM'
        ? OMAN_GOVERNORATES
        : { 'المدن المتاحة': safeJson(market.cities) },
      active: Boolean(market.active),
    }));
  const favorites = user.role === 'customer'
    ? db.prepare('SELECT venue_id FROM favorites WHERE customer_id=?').all(user.id).map((row) => row.venue_id)
    : [];
  const notifications = db.prepare(`SELECT id,title,detail,read,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 30`).all(user.id)
    .map((item) => ({
      ...item,
      title: masculinizeArabic(item.title),
      detail: masculinizeArabic(item.detail),
      read: Boolean(item.read),
    }));
  const supportTickets = user.role === 'admin'
    ? db.prepare(`SELECT t.*,u.name AS customer FROM support_tickets t JOIN users u ON u.id=t.customer_id ORDER BY t.created_at DESC LIMIT 300`).all()
    : user.role === 'customer'
      ? db.prepare(`SELECT t.*,u.name AS customer FROM support_tickets t JOIN users u ON u.id=t.customer_id WHERE t.customer_id=? ORDER BY t.created_at DESC`).all(user.id)
      : [];
  const contactMessages = user.role === 'admin'
    ? db.prepare(`SELECT m.id,NULL AS booking_id,m.customer_id,m.message,m.status,m.created_at,m.resolved_at,m.reply,m.replied_at,u.name AS customer
        FROM contact_messages m JOIN users u ON u.id=m.customer_id ORDER BY m.created_at DESC LIMIT 300`).all()
    : user.role === 'customer'
      ? db.prepare(`SELECT id,NULL AS booking_id,customer_id,message,status,created_at,resolved_at,reply,replied_at,? AS customer
          FROM contact_messages WHERE customer_id=? ORDER BY created_at DESC`).all(user.name, user.id)
      : [];
  const codes = new Map();
  if (user.role === 'admin') {
    for (const row of db.prepare('SELECT user_id,role,code FROM account_codes').all()) {
      codes.set(row.user_id, { ...codes.get(row.user_id), [row.role]: row.code });
    }
  }
  // Every account, so the administrator can page through and search all of them.
  const sessionCounts = new Map(user.role === 'admin'
    ? db.prepare('SELECT user_id,COUNT(*) AS n FROM sessions GROUP BY user_id').all().map((row) => [row.user_id, Number(row.n)]) : []);
  const grantedRoles = new Map();
  if (user.role === 'admin') {
    for (const row of db.prepare('SELECT user_id,role FROM user_roles ORDER BY role').all()) grantedRoles.set(row.user_id, [...(grantedRoles.get(row.user_id) || []), row.role]);
  }
  const users = user.role === 'admin'
    ? db.prepare(`SELECT id,name,email,phone,role,active,email_verified,phone_verified,created_at FROM users ORDER BY created_at DESC,rowid DESC`).all().map((row) => ({
        ...row,
        codes: codes.get(row.id) || {},
        roles: row.role === 'admin' ? ['admin'] : [...new Set([row.role, 'customer', ...(grantedRoles.get(row.id) || [])])],
        active: Boolean(row.active),
        email_verified: Boolean(row.email_verified),
        phone_verified: Boolean(row.phone_verified),
        session_count: sessionCounts.get(row.id) || 0,
      }))
    : [];
  const audit = user.role === 'admin'
    ? db.prepare(`SELECT a.id,a.actor_id,a.action,a.created_at,u.name AS actor FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 200`).all()
      .map((item) => ({ ...item, action: masculinizeArabic(item.action) }))
    : [];
  const today = localDateTime('Asia/Muscat', currentTime).slice(0, 10);
  const ads = user.role === 'admin'
    ? db.prepare(`SELECT a.*,v.name AS venue_name,v.status AS venue_status FROM ads a
        JOIN venues v ON v.id=a.venue_id ORDER BY a.created_at DESC`).all()
    : user.role === 'customer'
      ? db.prepare(`SELECT a.*,v.name AS venue_name FROM ads a
          JOIN venues v ON v.id=a.venue_id
          WHERE a.status='active' AND a.starts_on<=? AND a.ends_on>=? AND v.status='active'
          ORDER BY a.created_at DESC`).all(today, today)
      : [];
  const counts = {
    open_support: user.role === 'admin'
      ? Number(db.prepare(`SELECT COUNT(*) AS n FROM support_tickets WHERE status='open'`).get().n)
        + Number(db.prepare(`SELECT COUNT(*) AS n FROM contact_messages WHERE status='open'`).get().n)
      : 0,
    users: user.role === 'admin' ? Number(db.prepare('SELECT COUNT(*) AS n FROM users').get().n) : 0,
    ...(user.role === 'owner' ? { owner_open_bookings: db.prepare(`SELECT COUNT(*) AS n FROM bookings b
      JOIN venues v ON v.id=b.venue_id WHERE v.owner_id=? AND b.status IN ('pending','awaiting_payment')`).get(user.id).n } : {}),
  };
  const paymentAttempts = user.role === 'admin'
    ? db.prepare(`SELECT * FROM payment_attempts ORDER BY created_at DESC LIMIT 300`).all()
    : [];
  const payoutBalances = loadVenuePayoutBalances(db, user, currentTime, live);
  const ownerPayouts = loadOwnerPayouts(db, user);
  const serviceBalances = loadServiceBalances(db, user, currentTime, live);
  const servicePayouts = loadServicePayouts(db, user);
  const ownerApplications = user.role === 'admin'
    ? db.prepare(`SELECT a.*,u.name AS account_name,u.email AS account_email,u.active AS account_active
        FROM owner_applications a JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC`).all()
    : [];
  if (ownerApplications.length) {
    const applicationIds = ownerApplications.map((application) => application.id);
    for (const application of ownerApplications) {
      const venue = db.prepare('SELECT id FROM venues WHERE owner_id=? LIMIT 1').get(application.user_id);
      if (venue) syncOwnerApplicationVenueMedia(db, venue.id);
    }
    const mediaRows = db.prepare(`SELECT id,application_id,name,path,mime_type,size,created_at
      FROM owner_application_media WHERE application_id IN (${applicationIds.map(() => '?').join(',')})
      ORDER BY created_at,id`).all(...applicationIds);
    const mediaByApplication = new Map();
    for (const media of mediaRows) {
      const items = mediaByApplication.get(media.application_id) || [];
      items.push({ ...media, size: Number(media.size) });
      mediaByApplication.set(media.application_id, items);
    }
    for (const application of ownerApplications) {
      const applicationMedia = mediaByApplication.get(application.id) || [];
      const venue = db.prepare('SELECT id FROM venues WHERE owner_id=? LIMIT 1').get(application.user_id);
      if (venue) {
        const venueMedia = db.prepare(`SELECT id,venue_id,name,path,mime_type,size,created_at FROM venue_media
          WHERE venue_id=? AND kind='image' ORDER BY created_at,id`).all(venue.id)
          .map((media) => ({ ...media, size: Number(media.size) }));
        const knownPaths = new Set(applicationMedia.map((media) => media.path));
        for (const media of venueMedia) {
          if (!knownPaths.has(media.path)) applicationMedia.push(media);
        }
      }
      application.media = applicationMedia;
    }
  }
  const providerApplications = user.role === 'admin'
    ? db.prepare(`SELECT a.*,u.name AS account_name,u.email AS account_email,u.active AS account_active
        FROM provider_applications a JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC`).all()
    : [];
  return {
    user, venues, bookings, markets, venueTypes: loadVenueTypes(db), favorites, notifications, ads,
    servicePricingVersion: 1,
    paymentGateways: loadPaymentGateways(db, user),
    supportTickets: [...supportTickets, ...contactMessages].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    users, audit, ownerApplications, providerApplications, counts, paymentAttempts, payoutBalances, ownerPayouts, serviceBalances, servicePayouts,
    providerCategories: user.role === 'provider'
      ? db.prepare('SELECT category FROM provider_categories WHERE user_id=? ORDER BY category').all(user.id).map((row) => row.category)
      : user.role === 'admin'
        ? db.prepare('SELECT user_id,category FROM provider_categories ORDER BY category').all()
      : [],
    providerServices: user.role === 'provider'
      ? db.prepare('SELECT * FROM provider_services WHERE provider_id=? ORDER BY created_at DESC').all(user.id).map((service) => serviceForProvider(db, service))
      : user.role === 'admin'
        ? db.prepare(`SELECT s.*,u.name AS provider_name,u.email AS provider_email,u.active AS provider_active
            FROM provider_services s JOIN users u ON u.id=s.provider_id
            ORDER BY s.created_at DESC LIMIT 500`).all().map((service) => serviceForAdmin(db, service))
      : user.role === 'customer'
        ? db.prepare(`SELECT s.id,s.provider_id,s.category,s.name,s.description,s.vehicle_type,s.decoration_package,s.price,s.start,s.end,
            s.cancellation_policy,s.cancellation_days,u.name AS provider_name,
            (SELECT AVG(r.rating) FROM service_reviews r JOIN service_bookings b ON b.id=r.booking_id
              WHERE b.provider_id=s.provider_id AND r.status='approved') AS rating
          FROM provider_services s JOIN users u ON u.id=s.provider_id
          JOIN provider_commissions c ON c.provider_id=s.provider_id
          JOIN provider_categories pc ON pc.user_id=s.provider_id AND pc.category=s.category
          WHERE s.active=1 AND u.active=1 ORDER BY s.created_at DESC`).all()
          .map((service) => ({
            ...service,
            cancellation_days: effectiveCancellationDays(service.cancellation_policy, service.cancellation_days, loadPlatformSettings(db)),
            cancellation_allowed: loadPlatformSettings(db).allow_cancellations,
            booking_enabled: loadPlatformSettings(db).service_booking_enabled,
          }))
        : [],
    providerPortfolio: user.role === 'provider'
      ? db.prepare('SELECT id,service_id,name,path,mime_type,size,status,rejection_reason,created_at,reviewed_at FROM provider_portfolio_media WHERE provider_id=? ORDER BY created_at DESC').all(user.id)
      : user.role === 'admin'
        ? db.prepare(`SELECT m.*,u.name AS provider_name,s.name AS service_name
            FROM provider_portfolio_media m JOIN users u ON u.id=m.provider_id
            LEFT JOIN provider_services s ON s.id=m.service_id
            ORDER BY m.created_at DESC LIMIT 500`).all()
      : user.role === 'customer'
        ? db.prepare(`SELECT m.id,m.provider_id,m.service_id,m.name,m.path,m.mime_type,m.size,m.created_at
            FROM provider_portfolio_media m JOIN users u ON u.id=m.provider_id
            WHERE m.status='approved' AND u.active=1 ORDER BY m.created_at DESC`).all()
        : [],
    providerProfile: user.role === 'provider' ? providerProfileOf(db, user.id) : undefined,
    serviceProviders: user.role === 'customer' ? loadServiceProviders(db) : undefined,
    serviceReviews: user.role === 'customer'
      ? db.prepare(`SELECT r.booking_id AS id,b.provider_id,b.service_name,r.rating,r.criteria,r.message,r.created_at,u.name AS customer
          FROM service_reviews r JOIN service_bookings b ON b.id=r.booking_id JOIN users u ON u.id=b.customer_id
          JOIN users p ON p.id=b.provider_id
          WHERE r.status='approved' AND p.active=1 ORDER BY r.created_at DESC LIMIT 600`).all()
        .map((review) => ({ ...review, criteria: safeJson(review.criteria, {}) || {}, customer: String(review.customer || '').trim().split(/\s+/)[0] || 'عميل' }))
      : undefined,
    serviceReviewModeration: user.role === 'admin'
      ? db.prepare(`SELECT r.*,b.service_id,b.service_name,b.provider_id,u.name AS customer_name,p.name AS provider_name
          FROM service_reviews r JOIN service_bookings b ON b.id=r.booking_id
          JOIN users u ON u.id=b.customer_id JOIN users p ON p.id=b.provider_id
          ORDER BY r.created_at DESC LIMIT 500`).all().map((review) => ({ ...review, criteria: safeJson(review.criteria, {}) || {} }))
      : [],
    providerUnavailableDates: user.role === 'provider'
      ? db.prepare('SELECT date FROM provider_unavailable_dates WHERE provider_id=? ORDER BY date').all(user.id).map((row) => row.date)
      : [],
    providerCommissions: user.role === 'admin'
      ? db.prepare(`SELECT u.id,u.name,u.email,u.phone,u.active,c.rate,
          (SELECT COUNT(*) FROM provider_services s WHERE s.provider_id=u.id) AS services_count,
          (SELECT COUNT(*) FROM provider_services s WHERE s.provider_id=u.id AND s.active=1) AS active_services_count
          FROM users u LEFT JOIN provider_commissions c ON c.provider_id=u.id
          WHERE ${PROVIDER_ACCOUNT} ORDER BY u.name`).all().map((row) => ({ ...row, active: Boolean(row.active), rate: row.rate === null ? null : Number(row.rate) }))
      : [],
    serviceBookings: ['admin', 'customer', 'provider'].includes(user.role)
      ? db.prepare(`SELECT b.*,p.name AS provider_name,u.name AS customer_name,r.rating,r.message AS review,
          v.name AS linked_venue_name,vb.status AS linked_venue_status
          FROM service_bookings b JOIN users p ON p.id=b.provider_id JOIN users u ON u.id=b.customer_id
          LEFT JOIN bookings vb ON vb.id=b.venue_booking_id
          LEFT JOIN venues v ON v.id=vb.venue_id
          LEFT JOIN service_reviews r ON r.booking_id=b.id
          ${user.role === 'admin' ? '' : user.role === 'provider' ? 'WHERE b.provider_id=?' : 'WHERE b.customer_id=?'}
          ORDER BY b.created_at DESC LIMIT 300`).all(...(user.role === 'admin' ? [] : [user.id]))
        .map((booking) => {
          // A provider sees that a receipt is under review, not the customer's receipt.
          if (user.role === 'provider') return { ...booking, payment_receipt: '' };
          if (user.role !== 'customer') return booking;
          const { commission_rate: _commission, ...visible } = booking;
          return visible;
        })
      : [],
    legalDocuments: loadLegalDocuments(db, user),
    platformSettings: user.role === 'admin' ? loadPlatformSettings(db) : undefined,
    providerCategoryTypes: loadProviderCategoryTypes(db),
    venuePolicyItems: loadVenuePolicyItems(db, { includeInactive: user.role === 'admin' }),
  };
}

/** Figures for the admin dashboard, counted over every venue booking (the bootstrap list is capped). Months follow Oman time. */
function loadReports(db, now) {
  const summary = db.prepare(`SELECT COUNT(*) AS bookings,
    SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
    SUM(CASE WHEN status='awaiting_payment' THEN 1 ELSE 0 END) AS awaiting_payment,
    SUM(CASE WHEN status='confirmed' THEN 1 ELSE 0 END) AS confirmed,
    SUM(CASE WHEN payment_status='paid' THEN total ELSE 0 END) AS paid_total
    FROM bookings`).get();
  const currency = db.prepare("SELECT currency_code FROM markets ORDER BY code='OM' DESC, code LIMIT 1").get()?.currency_code || 'OMR';
  const paid = db.prepare("SELECT currency,SUM(total) AS amount FROM bookings WHERE payment_status='paid' GROUP BY currency ORDER BY currency=? DESC,currency").all(currency);
  const today = new Date(now.getTime() + 4 * 3600000);
  const monthKey = (back) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
  const month = "strftime('%Y-%m',created_at,'+4 hours')";
  const totals = `COUNT(*) AS bookings,COALESCE(SUM(CASE WHEN payment_status='paid' AND currency=? THEN total ELSE 0 END),0) AS paid`;
  const byMonth = new Map(db.prepare(`SELECT ${month} AS month,${totals} FROM bookings WHERE ${month}>=? GROUP BY 1`)
    .all(currency, monthKey(11)).map((row) => [row.month, row]));
  const monthly = Array.from({ length: 12 }, (_, index) => {
    const key = monthKey(11 - index);
    return { month: key, bookings: byMonth.get(key)?.bookings || 0, paid: byMonth.get(key)?.paid || 0 };
  });
  // Same days of last month, so a month that has just started is not compared with a full one.
  const previous = db.prepare(`SELECT ${totals} FROM bookings WHERE ${month}=? AND CAST(strftime('%d',created_at,'+4 hours') AS INTEGER)<=?`)
    .get(currency, monthKey(1), today.getUTCDate());
  const periods = Object.fromEntries([3, 6, 12].map((months) => {
    const from = monthKey(months - 1);
    return [months, {
      statuses: Object.fromEntries(db.prepare(`SELECT status,COUNT(*) AS n FROM bookings WHERE ${month}>=? GROUP BY status`).all(from).map((row) => [row.status, row.n])),
      top_venues: db.prepare(`SELECT v.name,COUNT(*) AS bookings FROM bookings b JOIN venues v ON v.id=b.venue_id
        WHERE ${month.replace('created_at', 'b.created_at')}>=? AND b.status NOT IN ('rejected','cancelled')
        GROUP BY v.id ORDER BY bookings DESC,v.name LIMIT 5`).all(from),
    }];
  }));
  return { summary, currency, paid, monthly, previous, periods };
}

const PANEL_FILES = {
  '/admin': ['admin/index.html', 'text/html; charset=utf-8'],
  '/admin/': ['admin/index.html', 'text/html; charset=utf-8'],
  '/admin/admin.css': ['admin/admin.css', 'text/css; charset=utf-8'],
  '/admin/admin.js': ['admin/admin.js', 'text/javascript; charset=utf-8'],
  '/admin/write-excel-file.min.js': ['node_modules/write-excel-file/bundle/write-excel-file.min.js', 'text/javascript; charset=utf-8'],
};

// Pages link their scripts and styles with ?v=<hash of the file>, worked out once per file per start,
// so a changed file always gets a new address and browsers can keep the rest without asking again.
const assetVersions = new Map();
function assetVersion(link) {
  if (!assetVersions.has(link)) {
    assetVersions.set(link, readFile(path.join(ROOT, link.slice(1)))
      .then((bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 10))
      .catch(() => ''));
  }
  return assetVersions.get(link);
}

const VERSIONED_LINK = /((?:src|href)=")(\/[a-z0-9/._-]+\.(?:js|css))\?v=[^"]*"/gi;
async function withAssetVersions(contents) {
  const html = contents.toString('utf8');
  const links = [...new Set([...html.matchAll(VERSIONED_LINK)].map((match) => match[2]))];
  const versions = new Map(await Promise.all(links.map(async (link) => [link, await assetVersion(link)])));
  return Buffer.from(html.replace(VERSIONED_LINK, (whole, start, link) => (versions.get(link) ? `${start}${link}?v=${versions.get(link)}"` : whole)));
}

function renderStaticFile(res, pathname, host = '', versioned = false) {
  const adminHost = (process.env.RIWAQ_ADMIN_HOST || '').trim().toLowerCase();
  const onAdminHost = Boolean(adminHost) && host.toLowerCase() === adminHost;
  const files = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/index.html': ['index.html', 'text/html; charset=utf-8'],
    '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
    '/app-i18n.js': ['app-i18n.js', 'text/javascript; charset=utf-8'],
    '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
    '/app-venues.js': ['app-venues.js', 'text/javascript; charset=utf-8'],
    '/app-content.js': ['app-content.js', 'text/javascript; charset=utf-8'],
    '/app-account.js': ['app-account.js', 'text/javascript; charset=utf-8'],
    '/app-map-picker.js': ['app-map-picker.js', 'text/javascript; charset=utf-8'],
    '/app-legal.js': ['app-legal.js', 'text/javascript; charset=utf-8'],
    '/app-strips.js': ['app-strips.js', 'text/javascript; charset=utf-8'],
    '/app-events.js': ['app-events.js', 'text/javascript; charset=utf-8'],
    '/app-engage.js': ['app-engage.js', 'text/javascript; charset=utf-8'],
    ...Object.fromEntries(['arabic-400', 'arabic-600', 'latin-400', 'latin-600'].map((name) => [`/fonts/plex-${name}.woff2`, [`fonts/plex-${name}.woff2`, 'font/woff2']])),
    '/hall-hero.svg': ['hall-hero.svg', 'image/svg+xml; charset=utf-8'],
    '/ons-logo.jpg': ['ons-logo.jpg', 'image/jpeg'],
    '/ons-logo-transparent.png': ['ons-logo-transparent.png', 'image/png'],
    ...Object.fromEntries(SAMPLE_IMAGES.map((name) => [`/samples/${name}`, [`samples/${name}`, 'image/jpeg']])),
    '/OneSignalSDKWorker.js': ['OneSignalSDKWorker.js', 'application/javascript; charset=utf-8'],
    '/push-sw.js': ['push-sw.js', 'application/javascript; charset=utf-8'],
  };
  // With RIWAQ_ADMIN_HOST set, the panel lives only on that host (served at "/");
  // without it, it is served at /admin on the main host.
  let file;
  if (onAdminHost) file = pathname === '/' || pathname === '/index.html' ? PANEL_FILES['/admin'] : PANEL_FILES[pathname] || files[pathname];
  else if (!adminHost) file = PANEL_FILES[pathname] || files[pathname];
  else file = files[pathname];
  if (!file) return false;
  readFile(path.join(ROOT, file[0])).then((contents) => (file[1].startsWith('text/html') ? withAssetVersions(contents) : contents)).then((contents) => {
    const headers = {
      'Content-Type': file[1],
      'Content-Length': contents.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (file[1] === 'font/woff2') headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    // Scripts and styles are linked with ?v=<release>, so a new release gets a new address:
    // browsers may keep a versioned copy for good instead of asking again on every page.
    if (versioned && /^text\/(javascript|css)/.test(file[1])) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    if (file[1].startsWith('image/')) headers['Cache-Control'] = 'public, max-age=86400';
    if (/^\/(push-sw|OneSignalSDKWorker)\.js$/.test(pathname)) headers['Service-Worker-Allowed'] = '/';
    res.writeHead(200, headers);
    res.end(contents);
  }).catch((error) => {
    console.error('Unable to serve the application file:', error.message);
    jsonResponse(res, 500, { error: 'تعذر تحميل ملفات التطبيق.', code: 'static_file_error' });
  });
  return true;
}

function seedProviderCategoryTypes(db) {
  const insert = db.prepare(`INSERT OR IGNORE INTO provider_category_types(key,name,active,position,commission_rate,created_at) VALUES(?,?,?,?,?,?)`);
  const timestamp = new Date().toISOString();
  [['photography','التصوير'],['hospitality','الضيافة'],['wedding_cars','تأجير وتزيين السيارات']].forEach(([key,name], position) => {
    insert.run(key, name, 1, position, 10, timestamp);
  });
  const keys = db.prepare('SELECT key FROM provider_category_types WHERE active=1').all().map((row) => row.key);
  PROVIDER_CATEGORIES = new Set(keys);
}

function loadProviderCategoryTypes(db) {
  return db.prepare('SELECT key,name,active,position,commission_rate FROM provider_category_types ORDER BY position,key')
    .all().map((row) => ({ ...row, active: Boolean(row.active) }));
}

function makeDefaultAdminError() {
  return new HttpError(500, 'تعذر إنشاء حساب المسؤول الأول. راجع إعداد RIWAQ_ADMIN_EMAIL.', 'bootstrap_error');
}

export async function createRiwaqApp({
  dbPath = ':memory:',
  uploadsDirectory = path.join(ROOT, 'uploads'),
  adminEmail,
  adminPassword,
  log = () => {},
  clock = () => new Date(),
  verificationCodeSender,
  publicUrl = process.env.RIWAQ_PUBLIC_URL || '',
  firebaseServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT || '',
  firebaseFetch = fetch,
  emailSender = process.env.NODE_ENV === 'production' ? sendEmail : null,
  hideSamples = process.env.NODE_ENV === 'production',
  paymentProvider,
  thawaniEncryptionKey = process.env.RIWAQ_THAWANI_ENCRYPTION_KEY,
  thawaniFetch = fetch,
  ompayFetch = fetch,
  whatsappFetch = fetch,
  livePayments = process.env.RIWAQ_PAYMENT_MODE === 'thawani',
  enterpriseEnabled = process.env.RIWAQ_ENTERPRISE_ENABLED === 'true',
  adminTwoFactorKey = process.env.RIWAQ_ADMIN_2FA_KEY,
  // Where restore uploads and backups live; an in-memory database (tests) gets a private temporary folder.
  dataDirectory = dbPath === ':memory:' ? path.join(tmpdir(), `ons-data-${process.pid}-${randomBytes(4).toString('hex')}`) : path.dirname(dbPath),
  // Called once a restore is queued: the server stops so the copy is swapped in on the next start.
  onRestoreReady = () => {},
  // What applyPendingRestore did before this start, to record it in the restored database's activity log.
  restoredInfo = null,
} = {}) {
  const db = new DatabaseSync(dbPath);
  let restoring = false;
  try {
    db.function('ons_booking_search', { deterministic: true }, (value, query) => value.toLocaleLowerCase('ar').includes(query) ? 1 : 0);
    createSchema(db);
    ensureEnterpriseSchema(db);
    ensureThawaniSchema(db);
    ensureThawaniCheckoutSchema(db);
    ensureOmpayCheckoutSchema(db);
    ensureAdminTwoFactorSchema(db);
    ensureOwnerPackagesSchema(db);
    ensureWhatsAppSchema(db);
    ensureSiteContentSchema(db);
    ensureSiteInfoSchema(db);
    ensureBookingLifecycleSchema(db);
    migrateProviderCategoryConstraints(db);
    ensureServiceReviewSchema(db);
    const categoryColumns = db.prepare("PRAGMA table_info(provider_category_types)").all();
    if (!categoryColumns.some((column) => column.name === 'commission_rate')) {
      db.exec('ALTER TABLE provider_category_types ADD COLUMN commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100)');
    }
  } catch (error) {
    db.close();
    throw error;
  }
  if (restoredInfo?.applied) {
    saveAudit(db, null, `استُرجعت قاعدة البيانات من نسخة احتياطية (آخر نشاط فيها ${String(restoredInfo.meta?.lastActivity || '').slice(0, 16)})؛ البيانات التي كانت قبلها محفوظة باسم ${restoredInfo.meta?.safety || restoredInfo.replaced}`);
  }
  seedInitialData(db);
  ensureFacilitiesSchema(db);
  ensureReviewCriteriaSchema(db);
  ensureWaitlistSchema(db);
  ensureEventPlannerSchema(db);
  ensureVenueVideosSchema(db);
  ensureBookingPriceColumns(db);
  ensurePromoSchema(db);
  ensureConversationSchema(db);
  ensureFamilyFavoritesSchema(db);
  ensureVenueCalendarSchema(db);
  ensureVenueBadgeSchema(db);
  seedProviderCategoryTypes(db);
  reconcileApprovedOwnerApplications(db);
  const adminCredentials = await seedAdmin(db, { adminEmail, adminPassword, log }).catch((error) => {
    db.close();
    throw makeDefaultAdminError();
  });
  let demoAccounts;
  const isDemoAccount = (userId) => Object.values(demoAccounts || {}).includes(userId);
  try {
    demoAccounts = await seedDemoAccounts(db, log);
    if (hideSamples) hideSampleVenues(db);
    seedVenueTypes(db);
    syncAccountCodes(db, clock());
  } catch (error) {
    db.close();
    throw error;
  }
  const payment = livePayments ? new ThawaniOnlyProvider() : paymentProvider || new TestPaymentProvider();
  const platformCollects = livePayments || payment instanceof TestPaymentProvider;
  const thawaniCredentials = createThawaniCredentialStore(db, thawaniEncryptionKey, HttpError, { live: livePayments });
  const thawaniSetting = livePayments ? 'thawani_live_checkout' : 'thawani_checkout';
  const ompayCredentials = createThawaniCredentialStore(db, thawaniEncryptionKey, HttpError, { live: livePayments, prefix: 'ompay', label: 'OMPAY' });
  const GATEWAY_NAMES = { thawani: 'ثواني', ompay: 'OMPAY' };
  const activeGateway = () => (loadPlatformSettings(db).card_gateway === 'ompay' ? 'ompay' : 'thawani');
  const gatewayCredentials = (key) => (key === 'ompay' ? ompayCredentials : thawaniCredentials);
  const adminTwoFactor = createAdminTwoFactor(db, adminTwoFactorKey, HttpError, clock);
  const loginAttempts = new Map();
  const twoFactorAttempts = new Map();
  // Phones and browsers get notifications straight from Firebase, with no third party in between.
  const firebase = createFirebasePush({ serviceAccount: firebaseServiceAccount, fetchImpl: firebaseFetch, now: () => clock().getTime(), log });
  const pushConfigured = firebase.enabled;
  /** What browsers need to get a notification token: set by the admin, and only once Firebase can send. */
  const webPushConfig = () => {
    if (!firebase.enabled) return null;
    const row = db.prepare("SELECT value FROM platform_settings WHERE key='firebase_web'").get();
    try { return row ? JSON.parse(row.value) : null; } catch { return null; }
  };
  const NO_DEVICE = 'لا يوجد جهاز مشترك في الإشعارات لهذا الحساب: يجب أن يسجّل المستخدم الدخول في التطبيق أو الموقع ويسمح بالإشعارات.';
  const deliverVerificationCode = verificationCodeSender || (async ({ channel, identifier, code, purpose }) => {
    // Phone codes go on WhatsApp, from the number connected in the admin panel.
    if (channel === 'phone') return whatsapp.sendCode(identifier, code);
    if (process.env.NODE_ENV !== 'production' && process.env.RIWAQ_SHOW_DEV_OTP === 'true') {
      console.log(`Ons verification code for ${identifier}: ${code}`);
      return { sent: false, development: true };
    }
    if (process.env.NODE_ENV !== 'production' && !process.env.RESEND_API_KEY) {
      console.log(`Ons verification code for ${identifier}: ${code}`);
      return { sent: false, development: true };
    }
    return sendEmailOtp({ identifier, code, purpose, fetchImpl: globalThis.fetch });
  });

  /**
   * Sends one notification to every phone and browser of these accounts, through Firebase.
   * Devices whose app or permission was removed are forgotten; other failures are kept on the device for the administrator.
   */
  async function deliverPush(userIds, title, detail) {
    const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).map(String))];
    const outcome = { phones: 0, delivered: 0, problems: [] };
    if (firebase.enabled && ids.length) {
      const tokens = [];
      for (let index = 0; index < ids.length; index += 500) {
        const part = ids.slice(index, index + 500);
        tokens.push(...db.prepare(`SELECT d.token FROM push_devices d JOIN users u ON u.id=d.user_id
          WHERE u.active=1 AND d.user_id IN (${part.map(() => '?').join(',')})`).all(...part).map((row) => row.token));
      }
      outcome.phones = tokens.length;
      try {
        const results = await firebase.send(tokens, title, detail, { link: publicUrl || '' });
        const at = getNow().toISOString();
        for (const result of results) {
          if (result.ok) {
            outcome.delivered += 1;
            db.prepare("UPDATE push_devices SET last_sent_at=?,last_error='' WHERE token=?").run(at, result.token);
          } else if (result.stale) {
            db.prepare('DELETE FROM push_devices WHERE token=?').run(result.token);
          } else {
            db.prepare('UPDATE push_devices SET last_error=? WHERE token=?').run(result.error, result.token);
            outcome.problems.push(result.error);
          }
        }
      } catch (error) {
        outcome.problems.push(error.message);
      }
    }
    return outcome;
  }

  function createNotification(dbConnection, userId, title, detail, setting = '', { email = false, whatsapp: important = false } = {}) {
    if (setting && !loadPlatformSettings(dbConnection)[setting]) return;
    persistNotification(dbConnection, userId, title, detail);
    if (email) lifecycle.queueEmail(userId, title, detail);
    // Messages that need the person to act, or that concern their money or booking, reach WhatsApp as well.
    if (important) {
      try { whatsapp.queueImportant(userId, title, detail); } catch (error) { log(`WhatsApp queue failed for user ${userId}: ${error.message}`); }
    }
    if (!pushConfigured) return;
    if (dbConnection.prepare('SELECT push_enabled FROM users WHERE id=?').get(userId)?.push_enabled === 0) return;
    queueMicrotask(() => {
      void deliverPush(userId, title.slice(0, 120), detail.slice(0, 500))
        .then((outcome) => { if (outcome.problems.length) log(`Push failed for user ${userId}: ${outcome.problems[0]}`); })
        .catch((error) => log(`Push failed for user ${userId}: ${error.message}`));
    });
  }

  function notifyAdmins(dbConnection, title, detail, setting = '', options = {}) {
    if (setting && !loadPlatformSettings(dbConnection)[setting]) return;
    for (const admin of dbConnection.prepare(`SELECT id FROM users WHERE role='admin' AND active=1`).all()) {
      createNotification(dbConnection, admin.id, title, detail, '', options);
    }
  }

  function getNow() {
    return clock();
  }

  const lifecycle = createBookingLifecycle({
    db, getNow, loadSettings: loadPlatformSettings, localDateTime, transaction: dbTransaction,
    notify: createNotification, notifyAdmins, audit: saveAudit, sendEmail: emailSender,
    publicUrl: process.env.RIWAQ_PUBLIC_URL || '', log, isHeld: (bookingId) => cards.holds(bookingId),
  });
  const confirmCardPayment = (gateway) => (kind, bookingId, reference) => (kind === 'package'
    ? packages.confirmPayment(bookingId, reference)
    : kind === 'service'
    ? confirmServicePayment(bookingId, reference)
    : confirmVenuePayment(bookingId, { reference, paymentMethod: 'bank_card', providerName: `${GATEWAY_NAMES[gateway]}${livePayments ? '' : ' (بيئة الاختبار)'}` }));
  const thawani = createThawaniCheckout({
    db, getNow, live: livePayments, credentials: thawaniCredentials.read, fetchImpl: thawaniFetch, transaction: dbTransaction,
    confirmPayment: confirmCardPayment('thawani'),
    applyRefund: applyThawaniRefund,
    notifyAdmins, audit: saveAudit, log, HttpError,
  });
  const ompay = createOmpayCheckout({
    db, getNow, live: livePayments, credentials: ompayCredentials.read, fetchImpl: ompayFetch, transaction: dbTransaction,
    confirmPayment: confirmCardPayment('ompay'),
    applyRefund: applyThawaniRefund,
    notifyAdmins, audit: saveAudit, log, HttpError,
    splitFor: ompaySplit,
  });
  /**
   * Card payments through whichever gateway the admin chose. A payment, a refund or a check always goes to the
   * gateway that took the payment, so switching gateways never strands a payment made through the other one.
   */
  const cards = {
    start: (order, siteOrigin) => (activeGateway() === 'ompay' ? ompay : thawani).start(order, siteOrigin),
    verify: async (kind, id) => (await ompay.verify(kind, id).catch((error) => { if (activeGateway() === 'ompay') throw error; return false; }))
      || thawani.verify(kind, id).catch((error) => { if (activeGateway() === 'thawani') throw error; return false; }),
    paidSession: (bookingId) => thawani.paidSession(bookingId) || ompay.paidSession(bookingId),
    refund: (sessionId, options) => (ompay.owns(sessionId) ? ompay : thawani).refund(sessionId, options),
    refundOf: (sessionId) => (ompay.owns(sessionId) ? ompay : thawani).refundOf(sessionId),
    refundInProgress: (bookingId) => thawani.refundInProgress(bookingId) || ompay.refundInProgress(bookingId),
    holds: (bookingId) => thawani.holds(bookingId) || ompay.holds(bookingId),
    payments: () => [...thawani.payments().map((item) => ({ ...item, gateway: 'thawani' })), ...ompay.payments()]
      .sort((a, b) => String(b.paid_at).localeCompare(String(a.paid_at))),
    reconcile: async () => {
      if (thawaniCredentials.status().configured) await thawani.reconcile();
      if (ompayCredentials.status().configured) await ompay.reconcile();
    },
  };
  /** The owner's or provider's share, paid by OMPAY into their own settlement account when the admin linked one. */
  function ompaySplit(kind, id) {
    if (kind === 'venue') {
      const booking = db.prepare(`SELECT b.total,b.commission_rate,b.platform_discount,p.settlement_id FROM bookings b
        JOIN ompay_payees p ON p.kind='venue' AND p.subject_id=b.venue_id WHERE b.id=?`).get(id);
      if (!booking) return null;
      return { account: booking.settlement_id, amount: venueOwnerNet({ ...booking, rental_refund: 0 }) };
    }
    if (kind === 'service') {
      const booking = db.prepare(`SELECT b.price,b.commission_rate,p.settlement_id FROM service_bookings b
        JOIN ompay_payees p ON p.kind='provider' AND p.subject_id=b.provider_id WHERE b.id=?`).get(id);
      if (!booking) return null;
      const cents = Math.round(booking.price * 100);
      return { account: booking.settlement_id, amount: (cents - Math.round(cents * booking.commission_rate / 100)) / 100 };
    }
    return null;
  }
  lifecycle.backfillDeadlines();
  // Bookings made before date changes were tied to the policy take the venue's current answer, once.
  for (const row of db.prepare(`SELECT b.id,v.policy_answers FROM bookings b JOIN venues v ON v.id=b.venue_id WHERE b.reschedule_days<0`).all()) {
    db.prepare('UPDATE bookings SET reschedule_days=? WHERE id=?').run(venueRescheduleDays(db, row), row.id);
  }
  const serviceReview = createServiceReview({
    db, getNow, transaction: dbTransaction, notify: createNotification, notifyAdmins, audit: saveAudit, HttpError,
  });
  const packages = createOwnerPackages({
    db, getNow, today: () => localDateTime('Asia/Muscat', getNow()).slice(0, 10), transaction: dbTransaction, uploadsDirectory,
    notify: createNotification, notifyAdmins, audit: saveAudit, thawani: () => cards, livePayments,
    thawaniEnabled: () => Boolean(loadPlatformSettings(db)[thawaniSetting]),
    publicOrigin: (host) => publicOrigin(host), contact: (userId) => customerContact(userId),
  });
  const testData = createTestData({
    db, getNow, transaction: dbTransaction, passwordHash, nextVenueNumber, randomId, audit: saveAudit, livePayments: () => livePayments,
  });
  const whatsapp = createWhatsAppReviews({
    db, getNow, masterKey: thawaniEncryptionKey, fetchImpl: whatsappFetch, sendEmail: emailSender,
    publicUrl: () => String(process.env.RIWAQ_PUBLIC_URL || '').replace(/\/$/, ''), localDateTime, audit: saveAudit, log,
  });
  const content = createSiteContent({
    db, getNow, transaction: dbTransaction, audit: saveAudit, HttpError,
    saveCover: (dataUrl) => packages.saveImage(dataUrl, { label: 'صورة المقال', maxBytes: 5 * 1024 * 1024, missingCode: 'invalid_cover', invalidCode: 'invalid_cover' }),
  });
  const siteInfo = createSiteInfo({ db, getNow, transaction: dbTransaction, audit: saveAudit, HttpError });
  const facilities = createFacilities({ db, getNow, transaction: dbTransaction, audit: saveAudit, HttpError });
  const reviewCriteria = createReviewCriteria({ db, getNow, transaction: dbTransaction, audit: saveAudit, HttpError });
  const launchReset = createLaunchReset({ db, getNow, transaction: dbTransaction, audit: saveAudit, HttpError, passwordMatches, dataDirectory, uploadsDirectory, log });
  const venueToday = (venueId) => {
    const zone = db.prepare('SELECT m.time_zone FROM venues v JOIN markets m ON m.code=v.market_code WHERE v.id=?').get(venueId)?.time_zone || 'Asia/Muscat';
    return localDateTime(zone, getNow()).slice(0, 10);
  };
  const venueDateOpen = (venueId, date) => {
    const venue = db.prepare('SELECT booking_start,booking_end FROM venues WHERE id=?').get(venueId);
    return Boolean(venue) && !isVenueDateBlocked(db, venueId, date) && !bookingsConflict(db, venueId, date, venue.booking_start, venue.booking_end);
  };
  const waitlist = createWaitlist({
    db, getNow, transaction: dbTransaction, notify: (...args) => createNotification(...args), audit: saveAudit, HttpError,
    isAvailable: venueDateOpen, todayFor: venueToday,
  });
  const planner = createEventPlanner({
    db, getNow, transaction: dbTransaction, notify: (...args) => createNotification(...args), audit: saveAudit, HttpError,
    bookService: (request) => bookHeldService(request),
    servicesOpen: () => Boolean(loadPlatformSettings(db).service_booking_enabled) && platformCollects,
    localNow: (zone) => localDateTime(zone, getNow()),
    secureCookies: process.env.NODE_ENV === 'production', verifyOrigin: verifyFormOrigin,
  });
  const insights = createOwnerInsights({ db, HttpError, todayFor: venueToday, demand: (venueId, from) => waitlist.demand(venueId, from) });
  const promos = createPromoCodes({
    db, getNow, transaction: dbTransaction, notify: (...args) => createNotification(...args), audit: saveAudit, HttpError, todayFor: venueToday,
  });
  const activeVenue = (venueId, { any = false } = {}) => {
    const row = db.prepare(`SELECT * FROM venues WHERE id=?${any ? '' : " AND status='active'"}`).get(venueId);
    return row ? venueFromRow(row) : null;
  };
  const conversations = createConversations({
    db, getNow, transaction: dbTransaction, notify: (...args) => createNotification(...args), notifyAdmins: (...args) => notifyAdmins(...args),
    audit: saveAudit, HttpError, venueDetails: activeVenue, todayFor: venueToday,
    providerOf: (providerId) => db.prepare(`SELECT u.id,u.name FROM users u WHERE u.id=? AND u.active=1
      AND EXISTS (SELECT 1 FROM provider_services s WHERE s.provider_id=u.id AND s.active=1)`).get(providerId) || null,
  });
  const family = createFamilyFavorites({
    db, getNow, notify: (...args) => createNotification(...args), HttpError, verifyOrigin: verifyFormOrigin,
    secureCookies: process.env.NODE_ENV === 'production',
    money: (amount, currency) => `${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${currency === 'OMR' ? 'ر.ع.' : currency}`,
    venueList: (ids) => ids.map((id) => activeVenue(id)).filter(Boolean).map((venue) => ({
      ...venue, currency: db.prepare('SELECT currency_code FROM markets WHERE code=?').get(venue.market_code)?.currency_code || 'OMR',
    })),
  });
  const calendars = createVenueCalendar({ db, getNow, HttpError, audit: saveAudit, todayFor: venueToday });
  const badges = createVenueBadges({ db, HttpError, audit: saveAudit, responseStats: (partnerId) => conversations.responseStats(partnerId) });
  const videos = createVenueVideos({
    db, getNow, audit: saveAudit, notify: (...args) => createNotification(...args), notifyAdmins: (...args) => notifyAdmins(...args),
    HttpError, uploadsDirectory, viewer: (req) => mediaViewer(req),
  });

  /** The signed-in user behind a media request (public or admin panel), or null. */
  function mediaViewer(req) {
    for (const scope of ['admin', 'public']) {
      if (!parseCookies(req.headers.cookie)[COOKIE_NAMES[scope].session]) continue;
      try {
        return authenticate(db, { headers: { ...req.headers, [PANEL_HEADER]: scope === 'admin' ? 'admin' : '' } }).user;
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 401) throw error;
      }
    }
    return null;
  }

  /** Records a service request and tells the provider (and the customer when it is accepted at once). Call inside a transaction. */
  function insertServiceBooking({ service, customerId, date, venueBookingId, settings }) {
    const id = randomId();
    const cancellationDays = effectiveCancellationDays(service.cancellation_policy, service.cancellation_days, settings);
    const created = getNow().toISOString();
    db.prepare(`INSERT INTO service_bookings(id,service_id,provider_id,customer_id,venue_booking_id,service_name,service_description,category,vehicle_type,decoration_package,date,start,end,
      price,commission_rate,cancellation_policy,cancellation_days,status,payment_status,created_at,updated_at,cancellation_allowed,deadline)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'unpaid',?,?,?,?)`).run(id, service.id, service.provider_id, customerId,
      venueBookingId || null, service.name, service.description, service.category, service.vehicle_type, service.decoration_package, date, service.start, service.end, service.price,
      service.category_commission_rate, service.cancellation_policy, cancellationDays, settings.auto_approve_bookings ? 'awaiting_payment' : 'pending', created, created, settings.allow_cancellations ? 1 : 0,
      settings.auto_approve_bookings ? lifecycle.paymentDeadline() : lifecycle.responseDeadline());
    createNotification(db, service.provider_id, 'طلب حجز خدمة جديد', settings.auto_approve_bookings
      ? `${service.name} · ${date}`
      : `${service.name} · ${date} · يرجى الرد خلال ${settings.owner_response_hours} ساعة`, '', { email: true });
    if (settings.auto_approve_bookings && settings.notify_customer_status) {
      createNotification(db, customerId, 'قُبل طلب الخدمة تلقائيًا', `${service.name} · يمكنك الآن إتمام الدفع خلال ${settings.payment_hours} ساعة`, '', { email: true, whatsapp: true });
    }
    return id;
  }

  /** Sends a service held in an event package once its venue was accepted; throws an HttpError when it cannot go. */
  function bookHeldService({ customerId, serviceId, date, venueBookingId, price }) {
    const settings = loadPlatformSettings(db);
    httpErrorIf(!settings.service_booking_enabled || !platformCollects, 409, 'حجز الخدمات متوقف حاليًا.', 'service_booking_disabled');
    return dbTransaction(db, () => {
      const service = db.prepare(`SELECT s.*,ct.commission_rate AS category_commission_rate FROM provider_services s JOIN users u ON u.id=s.provider_id
        JOIN provider_categories pc ON pc.user_id=s.provider_id AND pc.category=s.category
        JOIN provider_category_types ct ON ct.key=s.category
        JOIN provider_commissions c ON c.provider_id=s.provider_id
        WHERE s.id=? AND s.active=1 AND u.active=1`).get(serviceId);
      httpErrorIf(!service, 404, 'لم تعد الخدمة متاحة.', 'not_found');
      httpErrorIf(Number(service.price) !== Number(price), 409, 'تغير سعر الخدمة منذ اخترتها.', 'service_changed');
      httpErrorIf(`${date}T${service.start}:00` <= localDateTime('Asia/Muscat', getNow()), 409, 'فات موعد الخدمة.', 'invalid_date');
      httpErrorIf(db.prepare('SELECT 1 FROM provider_unavailable_dates WHERE provider_id=? AND date=?').get(service.provider_id, date)
        || db.prepare("SELECT 1 FROM service_bookings WHERE provider_id=? AND date=? AND status IN ('pending','awaiting_payment','confirmed')").get(service.provider_id, date),
      409, 'حُجز مقدم الخدمة في هذا اليوم.', 'date_unavailable');
      return insertServiceBooking({ service, customerId, date, venueBookingId, settings });
    });
  }
  /** Owners tick only the facilities the administration shows for the venue type; the admin is not limited. */
  const checkFacilities = (user, features, type, previous = []) => {
    if (user.role !== 'owner') return;
    assertFacilitiesAllowed(db, features, type, previous, (message) => { throw new HttpError(400, message, 'facility_not_allowed'); });
  };
  const customerContact = (userId) => db.prepare('SELECT name,email,phone FROM users WHERE id=?').get(userId);
  /** Active accounts in a group, or picked by name, that have not turned phone notifications off. */
  const pushAudience = (key, chosenIds = null) => db.prepare(`SELECT u.id FROM users u
    WHERE u.active=1 AND u.role<>'admin' AND u.push_enabled=1 AND ${chosenIds ? 'u.id IN (SELECT value FROM json_each(?))' : PUSH_AUDIENCES[key]}`)
    .all(...(chosenIds ? [JSON.stringify(chosenIds)] : []));
  const providerPayoutAccountOf = (userId) => db.prepare(`SELECT bank_name,account_holder_english AS account_name,
    bank_account_number AS account_number,bank_iban AS iban FROM provider_applications WHERE user_id=? AND status='approved'`).get(userId) || null;
  const pendingPayoutRequestOf = (userId) => db.prepare(`SELECT id,bank_name,account_name,account_number,iban,created_at
    FROM payout_account_requests WHERE user_id=? AND status='pending'`).get(userId) || null;
  const lastPayoutRequestOf = (userId) => db.prepare(`SELECT status,reason,reviewed_at FROM payout_account_requests
    WHERE user_id=? AND status IN ('approved','rejected') ORDER BY reviewed_at DESC,rowid DESC LIMIT 1`).get(userId) || null;
  const maskAccount = (number) => (String(number).length > 4 ? `•••• ${String(number).slice(-4)}` : String(number));
  const validatePayoutAccount = (body) => {
    const accountNumber = String(body.account_number || '').trim().replace(/[\s-]+/g, '');
    httpErrorIf(!/^\d{6,20}$/.test(accountNumber), 400, 'رقم الحساب البنكي يتكون من 6 إلى 20 رقمًا.', 'invalid_account_number');
    const iban = String(body.iban || '').trim().replace(/\s+/g, '').toUpperCase();
    httpErrorIf(iban && !/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(iban), 400, 'رقم الآيبان غير صالح.', 'invalid_iban');
    return {
      bank_name: validateText(body.bank_name, 'اسم البنك', { min: 2, max: 120 }),
      account_name: validateText(body.account_name, 'اسم صاحب الحساب', { min: 2, max: 120 }),
      account_number: accountNumber,
      iban,
    };
  };
  const refundAccountOf = (userId) => db.prepare('SELECT bank_name,account_name,account_number,iban,updated_at FROM customer_refund_accounts WHERE user_id=?').get(userId) || null;
  const limitCodes = createCodeLimiter(getNow, HttpError);
  // Every WhatsApp code costs money, so one address may ask for only so many, whatever the numbers.
  const limitPhoneCodes = createCodeLimiter(getNow, HttpError, 15);
  // A day's ceiling as well: one account gets at most five codes a day, so slow guessing over weeks gets nowhere.
  const limitCodesDaily = createCodeLimiter(getNow, HttpError, 5, DAY_MS,
    { message: 'طلبت رموزًا كثيرة اليوم لهذا الحساب. أعد المحاولة غدًا.', code: 'otp_daily_limit' });
  // And all WhatsApp codes together, so many devices asking for many numbers cannot run up the bill.
  const limitPhoneCodesAll = createCodeLimiter(getNow, HttpError, Number(process.env.RIWAQ_WHATSAPP_DAILY_CODES) || 1000, DAY_MS,
    { message: 'إرسال رموز واتساب متوقف مؤقتًا. استخدم البريد الإلكتروني أو أعد المحاولة لاحقًا.', code: 'whatsapp_codes_paused' });
  const phoneCodesReady = () => whatsapp.codesReady();
  const phoneSignupOpen = (current) => Boolean(current.phone_signup) && phoneCodesReady();
  const phoneRequired = (current) => Boolean(current.require_phone_verification) && phoneCodesReady();
  // Numbers are checked against the countries switched on in the markets settings.
  const phoneCountriesNow = () => phoneCountriesFrom(db);
  const validPhoneNow = (phone) => phoneValid(phone, phoneCountriesNow());

  /** Checks a code sent to this email or number; counts a wrong try. Returns the stored code row. */
  function matchCode(channel, identifier, code) {
    httpErrorIf(!/^\d{6}$/.test(String(code || '')), 400, 'رمز التحقق مكوّن من 6 أرقام.', 'invalid_verification_code');
    const record = db.prepare('SELECT * FROM verification_codes WHERE channel=? AND identifier_hash=? AND expires_at>? ORDER BY created_at DESC LIMIT 1')
      .get(channel, hash(`${channel}:${identifier}`), Math.floor(getNow().getTime() / 1000));
    httpErrorIf(!record, 400, 'رمز التحقق منتهي أو غير موجود. اطلب رمزًا جديدًا.', 'otp_not_found');
    httpErrorIf(record.attempts >= 5, 429, 'تجاوزت محاولات رمز التحقق. اطلب رمزًا جديدًا.', 'otp_attempts');
    if (!secureEqual(hash(String(code)), record.code_hash)) {
      db.prepare('UPDATE verification_codes SET attempts=attempts+1 WHERE id=?').run(record.id);
      throw new HttpError(400, 'رمز التحقق غير صحيح.', 'invalid_verification_code');
    }
    return record;
  }

  /** A number proven by a code now belongs to this account: other accounts that only typed it lose it. */
  function claimPhone(userId, phone) {
    db.prepare("UPDATE users SET phone='',phone_verified=0,phone_verified_at='' WHERE phone=? AND id<>? AND phone_verified=0").run(phone, userId);
    db.prepare('UPDATE users SET phone=?,phone_verified=1,phone_verified_at=? WHERE id=?').run(phone, getNow().toISOString(), userId);
    db.prepare("DELETE FROM verification_codes WHERE channel='phone' AND identifier_hash=?").run(hash(`phone:${phone}`));
  }
  const verifiedPhoneOwner = (phone, exceptId = '') => db.prepare('SELECT id FROM users WHERE phone=? AND phone_verified=1 AND active=1 AND id<>?').get(phone, exceptId);
  const publicOrigin = (host) => (process.env.RIWAQ_PUBLIC_URL || `http://${host}`).replace(/\/$/, '');

  /** The platform's bank account that every transfer goes to, as the admin entered it under packages; null until then. */
  const platformTransferAccount = () => {
    const saved = packages.loadSettings();
    return saved.bank_name && saved.bank_account_name && saved.bank_iban
      ? { bank_name: saved.bank_name, bank_account_name: saved.bank_account_name, bank_iban: saved.bank_iban } : null;
  };

  /** Checks a transfer receipt sent as a data URL and keeps it privately; returns its /media path. */
  async function saveTransferReceipt(dataUrl) {
    const parsed = typeof dataUrl === 'string' ? dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/) : null;
    httpErrorIf(!parsed, 400, 'يجب إرفاق صورة إيصال التحويل بصيغة JPEG أو PNG أو WebP.', 'receipt_required');
    const content = Buffer.from(parsed[2], 'base64');
    httpErrorIf(!content.length || content.length > MAX_RECEIPT_BYTES, 400, 'صورة الإيصال غير صالحة أو تتجاوز ١٠ ميغابايت.', 'invalid_receipt');
    const signatures = {
      jpeg: content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff,
      png: content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      webp: content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP',
    };
    httpErrorIf(!signatures[parsed[1]], 400, 'محتوى صورة الإيصال لا يطابق نوع الملف.', 'invalid_receipt');
    const receiptPath = `/media/${randomBytes(20).toString('hex')}.${{ jpeg: 'jpg', png: 'png', webp: 'webp' }[parsed[1]]}`;
    await mkdir(uploadsDirectory, { recursive: true, mode: 0o700 });
    await writeFile(path.join(uploadsDirectory, receiptPath.slice('/media/'.length)), content, { flag: 'wx', mode: 0o600 });
    return receiptPath;
  }
  const noTransferAccount = 'لم تضف الإدارة حساب التحويل بعد. ادفع بالبطاقة أو تواصل معنا.';

  /** Marks an awaiting booking as paid and tells everyone involved. Call inside a transaction. */
  function confirmVenuePayment(bookingId, { reference, paymentMethod, providerName, actorId = null }) {
    const timestamp = getNow().toISOString();
    const changed = db.prepare(`UPDATE bookings SET status='confirmed',payment_status='paid',provider_reference=?,payment_method=?,payment_receipt='',
      payment_review_status='',payment_review_reason='',updated_at=?
      WHERE id=? AND status='awaiting_payment' AND payment_status='unpaid'`).run(reference, paymentMethod, timestamp, bookingId);
    httpErrorIf(!changed.changes, 409, 'الحجز لم يصل إلى مرحلة الدفع أو سبق دفعه.', 'invalid_booking_state');
    const booking = db.prepare('SELECT b.*,v.name AS venue,v.owner_id FROM bookings b JOIN venues v ON v.id=b.venue_id WHERE b.id=?').get(bookingId);
    db.prepare(`INSERT INTO payment_attempts(id,booking_id,provider,status,amount,currency,provider_reference,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(slugId('PAY'), bookingId, paymentMethod, 'paid', Number(booking.total), booking.currency, reference, timestamp, timestamp);
    const detail = `${booking.venue} · ${booking.date} · ${bookingId}`;
    if (booking.owner_id) createNotification(db, booking.owner_id, 'تم التحقق من الدفع', detail, 'notify_owner_booking', { email: true });
    createNotification(db, booking.customer_id, 'تأكد حجزك', detail, 'notify_customer_status', { email: true });
    notifyAdmins(db, 'تم تأكيد الدفع والحجز', `${booking.venue} · ${bookingId}`);
    saveAudit(db, actorId, `تأكيد دفع ${bookingId} عبر ${providerName} · ${paymentMethod}`);
    return db.prepare('SELECT * FROM bookings WHERE id=?').get(bookingId);
  }

  /** Marks an awaiting service booking as paid. Call inside a transaction. */
  function confirmServicePayment(id, reference, actorId = null) {
    const changed = db.prepare(`UPDATE service_bookings SET status='confirmed',payment_status='paid',payment_reference=?,updated_at=?
      WHERE id=? AND status='awaiting_payment' AND payment_status='unpaid'`).run(reference, getNow().toISOString(), id);
    httpErrorIf(!changed.changes, 409, 'لا يمكن دفع هذا الحجز الآن.', 'invalid_booking_state');
    const booking = db.prepare('SELECT * FROM service_bookings WHERE id=?').get(id);
    const detail = `${booking.service_name} · ${booking.date}`;
    createNotification(db, booking.provider_id, livePayments ? 'تأكد حجز الخدمة' : 'تأكد حجز الخدمة تجريبيًا', detail, '', { email: true });
    createNotification(db, booking.customer_id, 'تأكد حجز الخدمة', detail, 'notify_customer_status', { email: true });
    if (!actorId) saveAudit(db, null, `تأكيد دفع حجز خدمة ${id} عبر ثواني`);
  }

  /**
   * Records money returned for a card payment: by bank transfer (Thawani) or to the card
   * (OMPAY). `toCard` and `byTransfer` split the amount when OMPAY sent part of it. Called inside a transaction.
   */
  function applyThawaniRefund({ kind, bookingId, amount, reference, reason, actorId, unapplied, toCard = 0, byTransfer = amount - toCard }) {
    const how = toCard > 0 && byTransfer > 0 ? `${toCard} OMR إلى البطاقة و${Number(byTransfer.toFixed(3))} OMR بتحويل بنكي`
      : toCard > 0 ? 'إلى البطاقة' : 'بتحويل بنكي';
    const timestamp = getNow().toISOString();
    if (kind === 'package') {
      saveAudit(db, actorId, `استرداد ${amount} OMR ${how} لطلب الباقة ${bookingId}: ${reason} · ${reference}`);
      return;
    }
    const table = kind === 'service' ? 'service_bookings' : 'bookings';
    const booking = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(bookingId);
    // A payment that arrived too late never changed its booking, so returning it does not either.
    if (!unapplied && kind === 'service' && booking.status === 'confirmed' && booking.refund_status === 'due') {
      db.prepare("UPDATE service_bookings SET refund_status='recorded',refund_reference=?,updated_at=? WHERE id=?").run(reference, timestamp, bookingId);
    } else if (!unapplied && kind === 'service') {
      db.prepare(`UPDATE service_bookings SET status='cancelled',payment_status='refunded',refund_amount=?,refund_status='recorded',refund_reference=?,
        dispute_status=CASE WHEN dispute_status='open' THEN 'resolved' ELSE dispute_status END,
        cancellation_reason=CASE WHEN status='cancelled' THEN cancellation_reason ELSE ? END,updated_at=? WHERE id=?`)
        .run(amount, reference, reason, timestamp, bookingId);
      if (booking.status !== 'cancelled') createNotification(db, booking.provider_id, 'ألغت الإدارة حجز خدمة', `${booking.service_name} · ${booking.date} · ${reason}`, '', { email: true, whatsapp: true });
    } else if (!unapplied && booking.refund_status === 'due') {
      db.prepare("UPDATE bookings SET refund_status='recorded',refund_reference=?,updated_at=? WHERE id=?").run(reference, timestamp, bookingId);
    } else if (!unapplied) {
      db.prepare(`UPDATE bookings SET payment_status='refunded',status='cancelled',cancellation_reason=?,refund_status='recorded',refund_reference=?,
        refund_due=0,rental_refund=0,
        dispute_status=CASE WHEN dispute_status='open' THEN 'resolved' ELSE dispute_status END,updated_at=? WHERE id=?`)
        .run(reason, reference, timestamp, bookingId);
      db.prepare("UPDATE payment_attempts SET status='refunded',updated_at=? WHERE booking_id=?").run(timestamp, bookingId);
      const venue = db.prepare('SELECT name,owner_id FROM venues WHERE id=?').get(booking.venue_id);
      if (venue?.owner_id) createNotification(db, venue.owner_id, 'ألغت الإدارة حجزًا', `${bookingId} · ${venue.name} · ${booking.date} · ${reason}`, 'notify_owner_booking', { email: true, whatsapp: true });
    }
    if (booking) {
      createNotification(db, booking.customer_id, toCard > 0 && !(byTransfer > 0) ? 'أعدنا المبلغ المسترد إلى بطاقتك' : toCard > 0 ? 'أعدنا المبلغ المسترد' : 'حوّلنا المبلغ المسترد إلى حسابك البنكي',
        `${kind === 'service' ? booking.service_name : bookingId} · ${amount} OMR ${how} · المرجع ${reference} · قد يستغرق ظهوره أيامًا حسب البنك`, 'notify_customer_status', { email: true });
    }
    saveAudit(db, actorId, `استرداد ${amount} OMR ${how} للحجز ${bookingId}: ${reason} · ${reference}`);
  }

  /** A customer's objection holds the seller's dues until an administrator decides. Both run inside a transaction. */
  function openDispute(user, table, booking, timeZone, seller, label, reason) {
    requireRole(user, ['customer']);
    httpErrorIf(booking.customer_id !== user.id, 403, 'هذا الحجز لا يخصك.', 'forbidden');
    const currentTime = getNow();
    httpErrorIf(booking.status !== 'confirmed' || booking.payment_status !== 'paid' || (booking.payment_method === 'bank_transfer' && booking.transfer_to !== 'platform'),
      409, 'الاعتراض متاح للحجوزات المؤكدة والمدفوعة عبر المنصة.', 'dispute_not_allowed');
    httpErrorIf(booking.dispute_status, 409, 'سبق تسجيل اعتراض على هذا الحجز.', 'duplicate_dispute');
    httpErrorIf(localDateTime(timeZone, currentTime) < `${booking.date}T${booking.start}:00`, 409, 'يمكن الاعتراض بعد بدء المناسبة.', 'dispute_too_early');
    httpErrorIf(settlementWindowClosed(booking, timeZone, currentTime), 409, `انتهت مهلة الاعتراض بعد ${SETTLEMENT_HOURS} ساعة من المناسبة.`, 'dispute_expired');
    const text = validateText(reason, 'سبب الاعتراض', { min: 10, max: 1000 });
    db.prepare(`UPDATE ${table} SET dispute_status='open',dispute_reason=?,disputed_at=?,updated_at=? WHERE id=?`)
      .run(text, currentTime.toISOString(), currentTime.toISOString(), booking.id);
    notifyAdmins(db, 'اعتراض عميل ينتظر قرارك', label, '', { email: true });
    if (seller) createNotification(db, seller, 'اعترض العميل على الحجز', `${label} · المستحقات موقوفة حتى قرار الإدارة`, '', { email: true, whatsapp: true });
    createNotification(db, booking.customer_id, 'استلمنا اعتراضك', `${label} · ستراجعه الإدارة`);
    saveAudit(db, user.id, `اعتراض عميل على ${booking.id}`);
  }

  /** Returns the amount the administrator grants the customer, at most `max`. */
  function resolveDispute(user, table, booking, max, currency, seller, label, body) {
    requireRole(user, ['admin']);
    httpErrorIf(booking.dispute_status !== 'open' || booking.status !== 'confirmed' || booking.payment_status !== 'paid',
      409, 'لا يوجد اعتراض ينتظر القرار.', 'dispute_not_open');
    const { amount } = body;
    httpErrorIf(typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > max + 1e-8
      || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6, 400, `أدخل مبلغًا بين صفر و${max}.`, 'invalid_dispute_amount');
    const resolution = validateText(body.reason, 'قرار الإدارة', { min: 5, max: 500 });
    db.prepare(`UPDATE ${table} SET dispute_status='resolved',dispute_resolution=?,updated_at=? WHERE id=?`)
      .run(resolution, getNow().toISOString(), booking.id);
    const outcome = amount > 0 ? `يُعاد للعميل ${amount} ${currency}` : 'لا مبلغ مستحق للعميل';
    createNotification(db, booking.customer_id, 'صدر قرار الإدارة في اعتراضك', `${label} · ${outcome} · ${resolution}`, 'notify_customer_status', { email: true, whatsapp: true });
    if (seller) createNotification(db, seller, 'صدر قرار الإدارة في اعتراض العميل', `${label} · ${outcome} · ${resolution}`, '', { email: true, whatsapp: true });
    saveAudit(db, user.id, `قرار اعتراض ${booking.id}: ${outcome}؛ ${resolution}`);
    return amount;
  }

  function assertReviewEligibility(bookingId, customerId, venueId) {
    const booking = db.prepare(`SELECT b.date,b.end,b.venue_id,m.time_zone,v.status AS venue_status
      FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN markets m ON m.code=v.market_code
      WHERE b.id=? AND b.customer_id=? AND b.status='confirmed' AND b.payment_status='paid'`)
      .get(bookingId, customerId);
    httpErrorIf(!booking || (venueId && booking.venue_id !== venueId) || booking.venue_status !== 'active',
      403, 'لا يمكن تقييم قاعة إلا بعد تأكيد حجزك المدفوع.', 'review_not_allowed');
    const currentTime = getNow();
    httpErrorIf(!bookingHasEnded(booking, booking.time_zone, currentTime),
      409, 'لا يمكن تقييم القاعة قبل انتهاء موعد الحجز ووقت الخروج.', 'review_too_early');
    const deadlineDate = new Date(Date.parse(`${booking.date}T00:00:00Z`) + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    httpErrorIf(localDateTime(booking.time_zone, currentTime) >= `${deadlineDate}T${booking.end}:00`,
      409, 'انتهت مهلة تقييم القاعة؛ التقييم متاح لمدة خمسة أيام بعد انتهاء الحجز.', 'review_expired');
  }

  async function renderPublicPage(res, pathname, host, search = new URLSearchParams()) {
    const origin = publicOrigin(host);
    const send = (status, type, contents) => {
      res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Content-Length': Buffer.byteLength(contents), 'Cache-Control': 'no-cache' });
      res.end(contents);
      return true;
    };
    if (pathname === '/robots.txt') return send(200, 'text/plain', renderRobots(origin));
    if (pathname === '/sitemap.xml') return send(200, 'application/xml', renderSitemap(db, origin, [...seoSitemapPaths(db), ...content.sitemapPaths(), ...siteInfo.sitemapPaths()]));
    if (pathname === '/delete-account') {
      const settings = loadPlatformSettings(db);
      return send(200, 'text/html', renderAccountDeletionPage({
        platformName: settings.platform_name,
        supportEmail: settings.support_email.endsWith('.local') ? '' : settings.support_email,
        lang: search.get('lang') === 'en' ? 'en' : 'ar',
      }));
    }
    const legalKey = legalKeyFromPath(pathname);
    if (legalKey) {
      // A hidden document has no public page; who sees its links is chosen by the admin.
      const document = loadLegalDocuments(db, { id: 'public-page', role: 'admin' })[legalKey];
      if (!document?.active) return false;
      const settings = loadPlatformSettings(db);
      return send(200, 'text/html', renderLegalPage(legalKey, document, {
        platformName: settings.platform_name, lang: search.get('lang') === 'en' ? 'en' : 'ar',
      }));
    }
    const pageOptions = { origin, platformName: loadPlatformSettings(db).platform_name, footerLinks: legalFooterLinks(db) };
    const contentPage = content.renderPage(pathname, pageOptions) || siteInfo.renderPage(pathname, pageOptions);
    if (contentPage) {
      if (loadPlatformSettings(db).maintenance_mode) return send(503, 'text/html', await readFile(path.join(ROOT, 'index.html'), 'utf8'));
      if (contentPage.status === 404) return false;
      return send(200, 'text/html', contentPage.html);
    }
    const seoPage = seoPageFromPath(pathname);
    if (seoPage) {
      const settings = loadPlatformSettings(db);
      if (settings.maintenance_mode) return send(503, 'text/html', await readFile(path.join(ROOT, 'index.html'), 'utf8'));
      if (seoPage.notFound) return false;
      return send(200, 'text/html', renderSeoPage(db, seoPage, { origin, platformName: settings.platform_name, footerLinks: legalFooterLinks(db) }).html);
    }
    const venueId = venueIdFromPath(pathname);
    if (!venueId) return false;
    const html = await readFile(path.join(ROOT, 'index.html'), 'utf8');
    const settings = loadPlatformSettings(db);
    if (settings.maintenance_mode) return send(503, 'text/html', html);
    const venue = findPublicVenue(db, venueId);
    return send(venue ? 200 : 404, 'text/html', venue ? renderVenuePage(html, venue, { origin, platformName: settings.platform_name }) : html);
  }

  async function handleApi(req, res, url) {
    const { pathname } = url;
    const method = req.method || 'GET';
    const settings = loadPlatformSettings(db);
    lifecycle.expire();

    if (settings.maintenance_mode && pathname !== '/api/public-config' && pathname !== '/api/admin/login') {
      let isAdmin = false;
      if (sessionScope(req) === 'admin') {
        try {
          isAdmin = authenticate(db, req).user.role === 'admin';
        } catch (error) {
          if (!(error instanceof HttpError) || error.status !== 401) throw error;
        }
      }
      httpErrorIf(!isAdmin, 503, 'الموقع في وضع الصيانة حاليًا. يرجى المحاولة لاحقًا.', 'maintenance_mode');
    }

    // OMPAY's webhook: signed with our own key and secret, and only ever a prompt to ask OMPAY for the status.
    if (method === 'POST' && pathname === '/api/ompay/webhook') {
      const raw = await readRawBody(req, 64 * 1024);
      const accepted = await ompay.webhook(raw, req.headers);
      return jsonResponse(res, accepted ? 200 : 401, accepted ? { ok: true } : { error: 'invalid signature', code: 'invalid_signature' });
    }

    // Meta's WhatsApp delivery reports: a one-time check of our verify token, then signed reports of each message.
    if (pathname === '/api/whatsapp/webhook' && method === 'GET') {
      const challenge = whatsapp.webhookChallenge(url.searchParams);
      res.writeHead(challenge === null ? 403 : 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(challenge ?? 'forbidden');
    }
    if (pathname === '/api/whatsapp/webhook' && method === 'POST') {
      const raw = await readRawBody(req, 512 * 1024);
      const accepted = whatsapp.webhook(raw, req.headers);
      return jsonResponse(res, accepted ? 200 : 401, accepted ? { ok: true } : { error: 'invalid signature', code: 'invalid_signature' });
    }

    if (method === 'GET' && pathname === '/api/public-config') {
      return jsonResponse(res, 200, {
        firebasePush: firebase.enabled,
        webPush: webPushConfig(),
        phoneSignup: phoneSignupOpen(settings),
        phoneVerificationRequired: phoneRequired(settings),
        whatsappCodes: phoneCodesReady(),
        phoneCountries: phoneCountriesNow(),
        maintenanceMode: settings.maintenance_mode,
        passwordMinLength: settings.password_min_length,
        platformName: settings.platform_name,
        supportEmail: settings.support_email.endsWith('.local') ? '' : settings.support_email,
        defaultLanguage: settings.default_language,
        demoAccountsEnabled: process.env.NODE_ENV !== 'production'
          || process.env.RIWAQ_ALLOW_DEMO_ACCOUNTS === 'true',
        demoProviderEnabled: process.env.NODE_ENV === 'production'
          ? process.env.RIWAQ_ALLOW_DEMO_ACCOUNTS === 'true'
            && process.env.RIWAQ_ALLOW_DEMO_PROVIDER === 'true'
          : false,
        phoneLoginEnabled: false,
        venuePolicyItems: loadVenuePolicyItems(db),
        // Links under the sign-up form: shown documents for visitors that the admin placed there.
        signupDocuments: Object.entries(loadLegalDocuments(db, null)).filter(([, item]) => item.placements.includes('signup'))
          .map(([key, item]) => ({ key, title: item.title, title_en: item.title_en })),
      });
    }

    if (method === 'GET' && pathname === '/api/legal-documents') {
      let viewer = null;
      if (parseCookies(req.headers.cookie)[COOKIE_NAMES[sessionScope(req)].session]) {
        try {
          viewer = authenticate(db, req).user;
        } catch (error) {
          if (!(error instanceof HttpError) || error.status !== 401) throw error;
        }
      }
      return jsonResponse(res, 200, { documents: loadLegalDocuments(db, viewer) });
    }

    if (method === 'POST' && pathname === '/api/auth/otp/request') {
      const body = await readJson(req);
      const channel = body.channel;
      httpErrorIf(!['email', 'phone'].includes(channel), 400, 'اختر البريد الإلكتروني أو رقم الهاتف.', 'invalid_channel');
      // "phone" proves a number for an email sign-up or for an account's settings.
      const purpose = ['login', 'register', 'verify', 'reset', 'phone'].includes(body.purpose) ? body.purpose : 'login';
      httpErrorIf(purpose === 'register' && !settings.allow_registration, 403, 'إنشاء الحسابات متوقف حاليًا.', 'registration_disabled');
      httpErrorIf(purpose === 'phone' && channel !== 'phone', 400, 'اختر رقم الهاتف.', 'invalid_channel');
      if (channel === 'phone') {
        httpErrorIf(!phoneCodesReady(), 409, 'إرسال رموز التحقق عبر واتساب غير متاح حاليًا. استخدم البريد الإلكتروني.', 'whatsapp_codes_unavailable');
        httpErrorIf(purpose !== 'phone' && !settings.phone_signup, 403, 'التسجيل والدخول برقم الهاتف متوقف حاليًا. استخدم البريد الإلكتروني.', 'phone_signup_disabled');
        const phone = normalizePhone(body.identifier, phoneCountriesNow());
        httpErrorIf(!validPhoneNow(phone), 400, phoneHint(phoneCountriesNow()), 'invalid_phone');
        if (purpose === 'register' || purpose === 'phone') {
          httpErrorIf(verifiedPhoneOwner(phone), 409, 'هذا الرقم موثّق في حساب آخر. سجّل الدخول به بدلًا من ذلك.', 'phone_exists');
        }
        // The email a phone sign-up must give is checked before the code goes out, so a taken one is caught early.
        if (purpose === 'register' && body.email !== undefined) {
          const email = normalizeEmail(body.email);
          httpErrorIf(!EMAIL_PATTERN.test(email) || email.length > 254 || /\.(invalid|local)$/.test(email),
            400, 'أدخل بريدًا إلكترونيًا صالحًا.', 'invalid_email');
          httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=?').get(email), 409, 'يوجد حساب بهذا البريد بالفعل. سجّل الدخول به أو استخدم بريدًا آخر.', 'email_exists');
        }
        if (purpose === 'login' || purpose === 'verify') {
          httpErrorIf(db.prepare('SELECT 1 FROM users WHERE phone=? AND phone_verified=1 AND active=0').get(phone)
            && !verifiedPhoneOwner(phone), 403, 'تم تعطيل حسابك. الرجاء مراسلة الإدارة للمساعدة.', 'account_disabled');
        }
        limitPhoneCodes(`address:${clientAddress(req)}`);
        limitPhoneCodesAll('all');
      }
      const identifier = channel === 'phone' ? normalizePhone(body.identifier, phoneCountriesNow()) : normalizeEmail(body.identifier);
      if (purpose === 'register' && channel === 'email') {
        httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=? AND active=1').get(identifier),
          409, 'يوجد حساب مسجل بهذا البريد بالفعل. سجّل الدخول بدلاً من إنشاء حساب جديد.', 'email_exists');
      }
      if ((purpose === 'login' || purpose === 'verify') && channel === 'email') {
        httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=? AND active=0').get(identifier),
          403, 'تم تعطيل حسابك. الرجاء مراسلة الإدارة للمساعدة.', 'account_disabled');
      }
      httpErrorIf(channel === 'email' && (!EMAIL_PATTERN.test(identifier) || identifier.length > 254),
        400, 'أدخل بريدًا إلكترونيًا صالحًا.', 'invalid_email');
      limitCodes(identifier);
      limitCodesDaily(identifier);
      // The answer is the same whether or not the address has an account.
      if (purpose === 'reset' && !findRecoverableUser(db, identifier, channel)) return jsonResponse(res, 200, { sent: true, channel, expires_in: 600 });
      const identifierHash = hash(`${purpose === 'reset' ? 'reset' : channel}:${identifier}`);
      db.prepare('DELETE FROM verification_codes WHERE identifier_hash=? AND channel=?').run(identifierHash, channel);
      const code = String(randomInt(100000, 1000000));
      const codeHash = hash(code);
      const now = getNow();
      const verificationId = randomId();
      db.prepare(`INSERT INTO verification_codes(id,channel,identifier_hash,code_hash,purpose,attempts,expires_at,created_at)
        VALUES(?,?,?,?,?,?,?,?)`).run(verificationId, channel, identifierHash, codeHash, ['reset', 'phone'].includes(purpose) ? 'verify' : purpose, 0, Math.floor(now.getTime() / 1000) + 600, now.toISOString());
      let delivery;
      try {
        delivery = await deliverVerificationCode({ channel, identifier, code, purpose });
      } catch (error) {
        db.prepare('DELETE FROM verification_codes WHERE id=?').run(verificationId);
        throw error;
      }
      const response = { sent: delivery?.sent ?? true, channel, expires_in: 600 };
      if (delivery?.development) response.dev_code = code;
      return jsonResponse(res, 200, response);
    }

    if (method === 'POST' && pathname === '/api/auth/password/reset') {
      const body = await readJson(req);
      // A forgotten password comes back by an email code, or by a WhatsApp code to a proven phone number.
      const byPhone = body.channel === 'phone';
      httpErrorIf(byPhone && !phoneSignupOpen(settings), 403, 'التسجيل والدخول برقم الهاتف متوقف حاليًا. استخدم البريد الإلكتروني.', 'phone_signup_disabled');
      const identifier = byPhone ? normalizePhone(body.identifier, phoneCountriesNow()) : normalizeEmail(body.identifier);
      validateNewPassword(body.new_password, settings.password_min_length, byPhone ? { phone: identifier } : { email: identifier });
      await resetPassword({
        db, email: identifier, channel: byPhone ? 'phone' : 'email', code: String(body.code || '').trim(), newPassword: body.new_password, getNow,
        hash, secureEqual, passwordHash, transaction: dbTransaction, audit: saveAudit, HttpError,
      });
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/auth/otp/verify') {
      const body = await readJson(req);
      const channel = body.channel;
      const identifier = channel === 'email' ? normalizeEmail(body.identifier) : normalizePhone(body.identifier, phoneCountriesNow());
      const identifierHash = hash(`${channel}:${identifier}`);
      const code = String(body.code || '').trim();
      httpErrorIf(!['email', 'phone'].includes(channel), 400, 'اختر البريد الإلكتروني أو رقم الهاتف.', 'invalid_channel');
      httpErrorIf(channel === 'phone' && !phoneSignupOpen(settings), 403, 'التسجيل والدخول برقم الهاتف متوقف حاليًا. استخدم البريد الإلكتروني.', 'phone_signup_disabled');
      httpErrorIf(!/^\d{6}$/.test(code), 400, 'رمز التحقق مكوّن من 6 أرقام.', 'invalid_verification_code');
      if (channel === 'email') {
        httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=? AND active=0').get(identifier),
          403, 'تم تعطيل حسابك. الرجاء مراسلة الإدارة للمساعدة.', 'account_disabled');
      }
      const record = db.prepare(`SELECT * FROM verification_codes WHERE channel=? AND identifier_hash=? AND expires_at>? ORDER BY created_at DESC LIMIT 1`)
        .get(channel, identifierHash, Math.floor(getNow().getTime() / 1000));
      httpErrorIf(!record, 400, 'رمز التحقق منتهي أو غير موجود. اطلب رمزًا جديدًا.', 'otp_not_found');
      httpErrorIf(record.attempts >= 5, 429, 'تجاوزت محاولات رمز التحقق. اطلب رمزًا جديدًا.', 'otp_attempts');
      if (!secureEqual(hash(code), record.code_hash)) {
        db.prepare('UPDATE verification_codes SET attempts=attempts+1 WHERE id=?').run(record.id);
        throw new HttpError(400, 'رمز التحقق غير صحيح.', 'invalid_verification_code');
      }
      // Only a number someone has already proven signs in to an account; a number merely typed at sign-up does not.
      let user = channel === 'email'
        ? db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(identifier)
        : db.prepare('SELECT * FROM users WHERE phone=? AND phone_verified=1 AND active=1').get(identifier);
      if (user) {
        httpErrorIf(user.role === 'admin', 403, 'حساب المدير يسجّل الدخول من لوحة الإدارة فقط.', 'admin_panel_only');
        if (body.role) {
          httpErrorIf(!['customer', 'owner', 'provider'].includes(body.role), 400, 'اختر نوع حساب صالحًا.', 'invalid_role');
          httpErrorIf(!hasUserRole(db, user.id, user.role, body.role), 403, 'نوع الحساب لا يطابق حسابك المسجل أو لم تتم الموافقة عليه.', 'role_mismatch');
        }
        db.prepare('DELETE FROM verification_codes WHERE identifier_hash=? AND channel=?').run(identifierHash, channel);
        if (channel === 'email') db.prepare('UPDATE users SET email_verified=1 WHERE id=?').run(user.id);
        user = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
        const activeRole = body.role || user.role;
        const session = startSession(db, user.id, 'public', activeRole);
        saveAudit(db, user.id, `تسجيل دخول بالتحقق عبر ${channel}`);
        return jsonResponse(res, 200, {
          user: { ...asPublicUser({ ...user, role: activeRole }), roles: userRoles(db, user.id, user.role) },
          csrf: session.csrf, verified: true,
        }, { 'Set-Cookie': session.cookies });
      }
      return jsonResponse(res, 200, { verified: true, channel, identifier, new_account: true });
    }

    if (method === 'POST' && pathname === '/api/auth/otp/register') {
      httpErrorIf(!settings.allow_registration, 403, 'إنشاء الحسابات متوقف حاليًا.', 'registration_disabled');
      const body = await readJson(req, MAX_OWNER_APPLICATION_JSON_BYTES);
      const channel = body.channel;
      const identifier = channel === 'email' ? normalizeEmail(body.identifier) : normalizePhone(body.identifier, phoneCountriesNow());
      const code = String(body.code || '').trim();
      httpErrorIf(!['email', 'phone'].includes(channel), 400, 'اختر البريد الإلكتروني أو رقم الهاتف.', 'invalid_channel');
      httpErrorIf(channel === 'phone' && !phoneSignupOpen(settings), 403, 'التسجيل والدخول برقم الهاتف متوقف حاليًا. استخدم البريد الإلكتروني.', 'phone_signup_disabled');
      httpErrorIf(!/^\d{6}$/.test(code), 400, 'رمز التحقق مكوّن من 6 أرقام.', 'invalid_verification_code');
      const identifierHash = hash(`${channel}:${identifier}`);
      const record = db.prepare(`SELECT * FROM verification_codes WHERE channel=? AND identifier_hash=? AND expires_at>? ORDER BY created_at DESC LIMIT 1`)
        .get(channel, identifierHash, Math.floor(getNow().getTime() / 1000));
      httpErrorIf(!record, 400, 'رمز التحقق غير صحيح أو منتهي. اطلب رمزًا جديدًا.', 'invalid_verification_code');
      httpErrorIf(record.attempts >= 5, 429, 'تجاوزت محاولات رمز التحقق. اطلب رمزًا جديدًا.', 'otp_attempts');
      if (!secureEqual(hash(code), record.code_hash)) {
        db.prepare('UPDATE verification_codes SET attempts=attempts+1 WHERE id=?').run(record.id);
        throw new HttpError(400, 'رمز التحقق غير صحيح.', 'invalid_verification_code');
      }
      const name = validateText(body.name, 'الاسم', { min: 2, max: 80 });
      httpErrorIf(!['customer', 'owner', 'provider'].includes(body.role), 400, 'اختر نوع حساب صالحًا.', 'invalid_role');
      let ownerApplication = null;
      let ownerApplicationImages = [];
      let providerApplication = null;
      if (body.role === 'owner' && body.application) {
        ownerApplication = validateOwnerApplication(body.application, phoneCountriesNow());
        ownerApplication.policy_answers = validatePolicyAnswers(db, body.application.policy_answers, { required: true });
        ownerApplicationImages = validateOwnerApplicationImages(body.application.images || []);
      }
      if (body.role === 'provider' && body.application) {
        providerApplication = validateProviderApplication(body.application, phoneCountriesNow());
      }
      let phone = '';
      let phoneProven = channel === 'phone';
      if (channel === 'email') {
        if (body.phone !== undefined && String(body.phone).trim()) {
          phone = normalizePhone(body.phone, phoneCountriesNow());
          httpErrorIf(!validPhoneNow(phone), 400, phoneHint(phoneCountriesNow()), 'invalid_phone');
          httpErrorIf(verifiedPhoneOwner(phone), 409, 'هذا الرقم موثّق في حساب آخر.', 'phone_exists');
          // A WhatsApp code proves the number; without one it is kept but not verified.
          if (body.phone_code) {
            matchCode('phone', phone, String(body.phone_code).trim());
            phoneProven = true;
          }
        }
        httpErrorIf(phoneRequired(settings) && !phoneProven, 400, 'أضف رقم هاتفك ووثّقه بالرمز الذي يصلك على واتساب.', 'phone_verification_required');
      }
      const id = randomId();
      // Someone who signs up by phone may skip the password; the account then gets a long random one.
      const password = typeof body.password === 'string' ? body.password : randomId(24);
      if (typeof body.password === 'string') {
        validateNewPassword(password, loadPlatformSettings(db).password_min_length,
          { email: channel === 'email' ? identifier : '', phone: channel === 'phone' ? identifier : phone, name });
      }
      const secret = await passwordHash(password);
      const created = getNow().toISOString();
      // A phone sign-up still gives an email address, so the account has one in its details and in exports.
      const email = channel === 'email' ? identifier : normalizeEmail(body.email);
      if (channel === 'phone') {
        httpErrorIf(!EMAIL_PATTERN.test(email) || email.length > 254 || /\.(invalid|local)$/.test(email),
          400, 'أدخل بريدًا إلكترونيًا صالحًا.', 'invalid_email');
        httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=?').get(email), 409, 'يوجد حساب بهذا البريد بالفعل. سجّل الدخول به أو استخدم بريدًا آخر.', 'email_exists');
        phone = identifier;
      }
      httpErrorIf(channel === 'email' && db.prepare('SELECT 1 FROM users WHERE email=?').get(email), 409, 'يوجد حساب بهذا البريد بالفعل.', 'email_exists');
      httpErrorIf(channel === 'phone' && verifiedPhoneOwner(phone), 409, 'هذا الرقم موثّق في حساب آخر. سجّل الدخول به بدلًا من ذلك.', 'phone_exists');
      try {
        db.prepare(`INSERT INTO users(id,name,email,password_hash,role,active,phone,email_verified,phone_verified,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, name, email, secret, body.role, (ownerApplication || providerApplication) ? 0 : 1, phoneProven ? '' : phone, channel === 'email' ? 1 : 0, 0, created);
        if (phoneProven) claimPhone(id, phone);
      } catch (error) {
        if (String(error.message).includes('UNIQUE constraint failed')) {
          throw new HttpError(409, channel === 'email' ? 'يوجد حساب بهذا البريد بالفعل.' : 'يوجد حساب بهذا الرقم بالفعل.', channel === 'email' ? 'email_exists' : 'phone_exists');
        }
        throw error;
      }
      if (body.role === 'owner' && ownerApplication) {
        await insertOwnerApplication(db, id, ownerApplication, created, ownerApplicationImages, uploadsDirectory);
        saveAudit(db, id, 'إرسال طلب تسجيل صاحب قاعة وبانتظار موافقة الإدارة');
        notifyAdmins(db, 'طلب انضمام صاحب قاعة جديد', ownerApplication.venue_name_ar);
        return jsonResponse(res, 201, { pending_approval: true, user: asPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)), verified: true });
      }
      if (body.role === 'provider' && providerApplication) {
        saveProviderApplication(db, id, providerApplication, created);
        notifyAdmins(db, 'طلب انضمام مقدم خدمة جديد', providerApplication.full_name);
        saveAudit(db, id, 'إرسال طلب تسجيل مقدم خدمة وبانتظار موافقة الإدارة');
        return jsonResponse(res, 201, { pending_approval: true, user: asPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)), verified: true });
      }
      db.prepare('DELETE FROM verification_codes WHERE identifier_hash=? AND channel=?').run(identifierHash, channel);
      saveAudit(db, id, `إنشاء حساب ${body.role} عبر ${channel}`);
      if (body.role === 'customer') promos.recordReferral(id, body.ref);
      const user = asPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id));
      const session = startSession(db, id);
      return jsonResponse(res, 201, { user, csrf: session.csrf, verified: true }, { 'Set-Cookie': session.cookies });
    }

    if (method === 'GET' && pathname === '/api/auth/oauth/google') {
      const url = process.env.RIWAQ_GOOGLE_OAUTH_URL;
      httpErrorIf(!url, 503, 'تسجيل Google غير مهيأ بعد.', 'oauth_not_configured');
      return res.writeHead(302, { Location: url }).end();
    }
    if (method === 'GET' && pathname === '/api/auth/oauth/apple') {
      const url = process.env.RIWAQ_APPLE_OAUTH_URL;
      httpErrorIf(!url, 503, 'تسجيل Apple غير مهيأ بعد.', 'oauth_not_configured');
      return res.writeHead(302, { Location: url }).end();
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      httpErrorIf(!settings.allow_registration, 403, 'إنشاء الحسابات متوقف حاليًا.', 'registration_disabled');
      httpErrorIf(settings.require_email_verification, 403, 'يجب التحقق من البريد الإلكتروني قبل إنشاء الحساب.', 'email_verification_required');
      httpErrorIf(phoneRequired(settings), 403, 'أضف رقم هاتفك ووثّقه بالرمز الذي يصلك على واتساب.', 'phone_verification_required');
      const body = await readJson(req);
      const name = validateText(body.name, 'الاسم', { min: 2, max: 80 });
      const email = normalizeEmail(body.email);
      httpErrorIf(!EMAIL_PATTERN.test(email) || email.length > 254, 400, 'أدخل بريدًا إلكترونيًا صالحًا.', 'invalid_email');
      const phone = body.phone === undefined || body.phone === '' ? '' : normalizePhone(body.phone, phoneCountriesNow());
      if (body.phone !== undefined && body.phone !== '' && !validPhoneNow(phone)) {
        httpErrorIf(true, 400, phoneHint(phoneCountriesNow()), 'invalid_phone');
      }
      validateNewPassword(body.password, loadPlatformSettings(db).password_min_length, { email, phone, name });
      httpErrorIf(!['customer', 'owner', 'provider'].includes(body.role), 400, 'اختر نوع حساب صالحًا.', 'invalid_role');
      httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=?').get(email), 409, 'يوجد حساب بهذا البريد بالفعل.', 'email_exists');
      if (phone) httpErrorIf(db.prepare('SELECT 1 FROM users WHERE phone=?').get(phone), 409, 'يوجد حساب بهذا الرقم بالفعل.', 'phone_exists');
      const id = randomId();
      const secret = await passwordHash(body.password);
      const created = getNow().toISOString();
      try {
        db.prepare('INSERT INTO users(id,name,email,password_hash,role,phone,email_verified,phone_verified,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
          .run(id, name, email, secret, body.role, phone, 0, 0, created);
      } catch (error) {
        if (String(error.message).includes('UNIQUE constraint failed')) throw new HttpError(409, 'يوجد حساب بهذا البريد بالفعل.', 'email_exists');
        throw error;
      }
      saveAudit(db, id, `إنشاء حساب ${body.role}`);
      promos.recordReferral(id, body.ref);
      const user = asPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id));
      const session = startSession(db, id);
      return jsonResponse(res, 201, { user, csrf: session.csrf }, { 'Set-Cookie': session.cookies });
    }

    async function passwordLogin(adminPanel) {
      const body = await readJson(req);
      const email = normalizeEmail(body.email);
      const address = clientAddress(req);
      const key = `${adminPanel ? 'admin:' : ''}${address}:${email.slice(0, 254)}`;
      // One address trying many accounts (password spraying) is limited as well as one account.
      const addressKey = `address:${address}`;
      const time = Date.now();
      const recent = (entry) => time - entry < 15 * 60 * 1000;
      const attempts = (loginAttempts.get(key) || []).filter(recent);
      const addressAttempts = (loginAttempts.get(addressKey) || []).filter(recent);
      // Customers may type their verified phone number instead of the email.
      const phone = !adminPanel && !EMAIL_PATTERN.test(email) && validPhoneNow(normalizePhone(body.email, phoneCountriesNow())) ? normalizePhone(body.email, phoneCountriesNow()) : '';
      const identity = phone || (EMAIL_PATTERN.test(email) ? email : '');
      const accountKey = identity ? `account:${adminPanel ? 'admin:' : ''}${identity}` : '';
      const accountAttempts = accountKey ? (loginAttempts.get(accountKey) || []).filter(recent) : [];
      httpErrorIf(attempts.length >= settings.login_attempt_limit || addressAttempts.length >= LOGIN_ADDRESS_ATTEMPT_LIMIT,
        429, 'محاولات دخول كثيرة. انتظر قليلًا ثم أعد المحاولة.', 'rate_limited');
      httpErrorIf(accountAttempts.length >= LOGIN_ACCOUNT_ATTEMPT_LIMIT, 429,
        'أُوقف الدخول إلى هذا الحساب ربع ساعة بعد محاولات كثيرة خاطئة. يمكنك استعادة كلمة المرور من «نسيت كلمة المرور».', 'account_rate_limited');
      const failed = (target) => {
        attempts.push(time);
        loginAttempts.set(key, attempts);
        addressAttempts.push(time);
        loginAttempts.set(addressKey, addressAttempts);
        if (!accountKey) return;
        accountAttempts.push(time);
        loginAttempts.set(accountKey, accountAttempts);
        // The owner hears of it once, when the account is held.
        if (target && accountAttempts.length === LOGIN_ACCOUNT_ATTEMPT_LIMIT) {
          createNotification(db, target.id, 'محاولات دخول خاطئة إلى حسابك',
            'جرّب أحدهم كلمات مرور خاطئة كثيرة على حسابك، فأوقفنا الدخول إليه ربع ساعة. إن لم تكن أنت فغيّر كلمة المرور.', '', { email: true });
          saveAudit(db, target.id, 'إيقاف الدخول مؤقتًا بعد محاولات خاطئة كثيرة');
        }
      };
      const inactiveUser = EMAIL_PATTERN.test(email)
        ? db.prepare('SELECT id,role,active,email FROM users WHERE email=? AND active=0').get(email)
        : phone && !verifiedPhoneOwner(phone) ? db.prepare('SELECT id FROM users WHERE phone=? AND phone_verified=1 AND active=0').get(phone) : null;
      if (inactiveUser && !adminPanel) {
        throw new HttpError(403, 'تم تعطيل حسابك. الرجاء مراسلة الإدارة للمساعدة.', 'account_disabled');
      }
      const user = EMAIL_PATTERN.test(email) ? db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(email)
        : phone ? db.prepare('SELECT * FROM users WHERE phone=? AND phone_verified=1 AND active=1').get(phone) : null;
      const valid = user ? await passwordMatches(String(body.password || ''), user.password_hash) : false;
      if (valid && !adminPanel && body.role) {
        httpErrorIf(!['customer', 'owner', 'provider'].includes(body.role), 400, 'اختر نوع حساب صالحًا.', 'invalid_role');
        httpErrorIf(!hasUserRole(db, user.id, user.role, body.role), 403, 'نوع الحساب لا يطابق حسابك المسجل أو لم تتم الموافقة عليه.', 'role_mismatch');
      }
      // Wrong-panel accounts get the same error as bad credentials on the admin panel.
      if (!valid || (adminPanel && user.role !== 'admin')) {
        failed(user);
        throw new HttpError(401, 'البريد أو كلمة المرور غير صحيحة.', 'invalid_credentials');
      }
      httpErrorIf(!adminPanel && user.role === 'admin', 403, 'حساب المدير يسجّل الدخول من لوحة الإدارة فقط.', 'admin_panel_only');
      if (adminPanel && adminTwoFactor.status(user.id).enabled) {
        if (!body.two_factor_code) return jsonResponse(res, 202, { two_factor_required: true });
        if (!adminTwoFactor.consume(user.id, body.two_factor_code)) {
          failed(user);
          throw new HttpError(401, 'رمز التحقق أو رمز الاسترداد غير صحيح.', 'invalid_two_factor_code');
        }
      }
      loginAttempts.delete(key);
      if (accountKey) loginAttempts.delete(accountKey);
      const activeRole = !adminPanel && body.role ? body.role : user.role;
      const session = startSession(db, user.id, adminPanel ? 'admin' : 'public', activeRole, req.headers['user-agent'] || '');
      saveAudit(db, user.id, adminPanel ? 'تسجيل الدخول إلى لوحة الإدارة' : 'تسجيل الدخول');
      return jsonResponse(res, 200, {
        user: { ...asPublicUser({ ...user, role: activeRole }), roles: userRoles(db, user.id, user.role) },
        csrf: session.csrf,
      }, { 'Set-Cookie': session.cookies });
    }

    if (method === 'POST' && pathname === '/api/auth/login') return passwordLogin(false);
    if (method === 'POST' && pathname === '/api/admin/login') return passwordLogin(true);

    if (method === 'POST' && pathname === '/api/admin/demo-login') {
      httpErrorIf(process.env.RIWAQ_ALLOW_DEMO_ADMIN !== 'true' || process.env.NODE_ENV === 'production', 403, 'دخول المدير التجريبي غير مفعّل.', 'demo_admin_disabled');
      const user = db.prepare('SELECT * FROM users WHERE id=?').get(demoAccounts.admin);
      httpErrorIf(!user || user.role !== 'admin' || !user.active, 503, 'حساب التجربة لهذا الدور غير متاح.', 'demo_account_unavailable');
      httpErrorIf(adminTwoFactor.status(user.id).enabled, 403, 'استخدم تسجيل الدخول المعتاد لإكمال التحقق بخطوتين.', 'two_factor_required');
      const session = startSession(db, user.id, 'admin', '', req.headers['user-agent'] || '');
      saveAudit(db, user.id, 'دخول تجريبي إلى لوحة الإدارة');
      return jsonResponse(res, 200, { user: asPublicUser(user), csrf: session.csrf }, { 'Set-Cookie': session.cookies });
    }

    if (method === 'POST' && pathname === '/api/auth/demo-login') {
      const body = await readJson(req);
      httpErrorIf(body.role === 'admin', 403, 'حساب المدير يسجّل الدخول من لوحة الإدارة فقط.', 'admin_panel_only');
      httpErrorIf(!['owner', 'customer', 'provider'].includes(body.role), 400, 'اختر أحد أدوار التجربة المتاحة.', 'invalid_demo_role');
      httpErrorIf(process.env.NODE_ENV === 'production'
        && process.env.RIWAQ_ALLOW_DEMO_ACCOUNTS !== 'true',
        403, 'حسابات التجربة غير مفعّلة في هذا الموقع.', 'demo_accounts_disabled');
      const localProviderDemo = process.env.NODE_ENV !== 'production'
        && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      const productionProviderDemo = process.env.NODE_ENV === 'production'
        && process.env.RIWAQ_ALLOW_DEMO_PROVIDER === 'true';
      httpErrorIf(body.role === 'provider' && !localProviderDemo && !productionProviderDemo,
        403, 'حساب مقدم الخدمات التجريبي غير مفعّل في هذا الموقع.', 'demo_provider_disabled');
      const demoUserId = demoAccounts[body.role];
      let user = db.prepare('SELECT * FROM users WHERE id=?').get(demoUserId);
      if (body.role === 'customer' && user && !user.active && user.email === `deleted+${user.id}@invalid.local`) {
        const demoEmail = 'demo.customer@riwaq.local';
        const emailConflict = db.prepare('SELECT 1 FROM users WHERE email=? AND id<>?').get(demoEmail, user.id);
        httpErrorIf(emailConflict, 503, 'حساب التجربة لهذا الدور غير متاح.', 'demo_account_unavailable');
        db.prepare(`UPDATE users SET name='العميل التجريبي',email=?,password_hash=?,active=1 WHERE id=?`)
          .run(demoEmail, randomId(64), user.id);
        user = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
      }
      httpErrorIf(!user || user.role !== body.role, 503, 'حساب التجربة لهذا الدور غير متاح.', 'demo_account_unavailable');
      httpErrorIf(!user.active, 503, 'حساب التجربة لهذا الدور غير متاح.', 'demo_account_unavailable');
      const session = startSession(db, user.id);
      saveAudit(db, user.id, 'دخول تجريبي');
      return jsonResponse(res, 200, { user: asPublicUser(user), csrf: session.csrf }, { 'Set-Cookie': session.cookies });
    }

    const guestRequested = req.headers['x-ons-guest'] === '1';
    const guestReadAllowed = method === 'GET' && (
      ['/api/bootstrap', '/api/availability', '/api/service-availability'].includes(pathname)
      || /^\/api\/venues\/[A-Za-z0-9_-]+\/(?:availability|reviews)$/.test(pathname)
      || /^\/api\/services\/[A-Za-z0-9_-]+\/availability$/.test(pathname)
    );
    httpErrorIf(guestRequested && !guestReadAllowed, 403, 'سجّل الدخول أو أنشئ حسابًا لإكمال هذا الإجراء.', 'registration_required');
    const { user, session, scope } = guestRequested
      ? { user: { id: null, name: 'ضيف', email: '', role: 'customer', is_guest: true }, session: null, scope: 'public' }
      : authenticate(db, req);
    if (!guestRequested && user.id === demoAccounts.customer) user.is_demo = true;
    if (method !== 'GET' && method !== 'HEAD') verifyCsrf(req, session, scope);

    if (pathname.startsWith('/api/admin/two-factor/')) {
      requireRole(user, ['admin']);
      httpErrorIf(method !== 'POST', 405, 'طريقة الطلب غير مدعومة.', 'method_not_allowed');
      const attempts = (twoFactorAttempts.get(user.id) || []).filter((entry) => Date.now() - entry < 15 * 60 * 1000);
      httpErrorIf(attempts.length >= 8, 429, 'محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.', 'rate_limited');
      const body = await readJson(req);
      const account = db.prepare('SELECT password_hash FROM users WHERE id=? AND active=1').get(user.id);
      if (pathname.endsWith('/setup') || pathname.endsWith('/disable')) {
        if (!account || !await passwordMatches(String(body.password || ''), account.password_hash)) {
          attempts.push(Date.now());
          twoFactorAttempts.set(user.id, attempts);
          throw new HttpError(401, 'كلمة المرور غير صحيحة.', 'invalid_credentials');
        }
      }
      if (pathname === '/api/admin/two-factor/setup') {
        return jsonResponse(res, 200, await adminTwoFactor.begin(user, session.token_hash));
      }
      if (pathname === '/api/admin/two-factor/enable') {
        let recoveryCodes;
        try {
          recoveryCodes = adminTwoFactor.activate(user.id, session.token_hash, body.code);
        } catch (error) {
          if (error instanceof HttpError && error.code === 'invalid_two_factor_code') {
            attempts.push(Date.now());
            twoFactorAttempts.set(user.id, attempts);
          }
          throw error;
        }
        twoFactorAttempts.delete(user.id);
        db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, session.token_hash);
        saveAudit(db, user.id, 'تفعيل التحقق بخطوتين للمدير');
        return jsonResponse(res, 200, { recovery_codes: recoveryCodes });
      }
      if (pathname === '/api/admin/two-factor/disable') {
        const disabled = dbTransaction(db, () => {
          if (!adminTwoFactor.consume(user.id, body.code)) return false;
          adminTwoFactor.disable(user.id);
          db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, session.token_hash);
          saveAudit(db, user.id, 'إيقاف التحقق بخطوتين للمدير');
          return true;
        });
        if (!disabled) {
          attempts.push(Date.now());
          twoFactorAttempts.set(user.id, attempts);
          throw new HttpError(401, 'رمز التحقق أو رمز الاسترداد غير صحيح.', 'invalid_two_factor_code');
        }
        twoFactorAttempts.delete(user.id);
        return jsonResponse(res, 200, { ok: true });
      }
      throw new HttpError(404, 'المسار غير موجود.', 'not_found');
    }

    // A fresh copy of the whole database, made and checked at the moment of the press, for the admin to keep
    // off the server. It holds account data, so it is never cached and every download is logged.
    if (method === 'POST' && pathname === '/api/admin/database-backup') {
      requireRole(user, ['admin']);
      const bytes = await databaseSnapshot(db, path.join(dataDirectory, 'backups'));
      saveAudit(db, user.id, 'تنزيل نسخة احتياطية من قاعدة البيانات');
      const stamp = getNow().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      res.writeHead(200, {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Length': bytes.length,
        'Content-Disposition': `attachment; filename="ons-backup-${stamp}.sqlite3"`,
        'Cache-Control': 'no-store',
      });
      res.end(bytes);
      return;
    }

    // Restoring a backup, step 1 of 3: upload the file. It is checked and compared with the live data, and
    // nothing changes yet. The upload waits 30 minutes for the admin's confirmation.
    if (method === 'POST' && pathname === '/api/admin/database-restore/upload') {
      requireRole(user, ['admin']);
      const { paths, size } = await receiveUpload(req, dataDirectory);
      let summary;
      let changes;
      try {
        summary = inspectCopy(paths.upload);
        changes = compareWithLive(db, paths.upload);
      } catch (error) {
        await discardUpload(dataDirectory);
        throw error;
      }
      const token = randomId(24);
      await saveUploadMeta(paths, { token, by: user.id, uploadedAt: getNow().toISOString(), size, lastActivity: summary.lastActivity });
      saveAudit(db, user.id, 'رفع نسخة احتياطية لمراجعتها قبل الاسترجاع (لم يتغير شيء بعد)');
      return jsonResponse(res, 200, { token, size, lastActivity: summary.lastActivity, changes, phrase: RESTORE_PHRASE });
    }
    if (method === 'POST' && pathname === '/api/admin/database-restore/cancel') {
      requireRole(user, ['admin']);
      await discardUpload(dataDirectory);
      saveAudit(db, user.id, 'إلغاء استرجاع نسخة احتياطية');
      return jsonResponse(res, 200, { ok: true });
    }
    // Step 3 of 3: the typed word and the admin's password. The live database is copied aside, the site stops
    // taking requests, and the server restarts on the uploaded copy.
    if (method === 'POST' && pathname === '/api/admin/database-restore/confirm') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const upload = await readUpload(dataDirectory, getNow());
      httpErrorIf(!upload || typeof body.token !== 'string' || !secureEqual(body.token, upload.meta.token), 409,
        'انتهت مهلة هذه النسخة أو أُلغيت. ارفع الملف من جديد.', 'restore_expired');
      httpErrorIf(upload.meta.by !== user.id, 403, 'رفع هذه النسخة مدير آخر.', 'restore_other_admin');
      httpErrorIf(body.understood !== true, 400, 'أكّد أنك قرأت ما سيحدث.', 'restore_not_understood');
      httpErrorIf(String(body.phrase || '').trim() !== RESTORE_PHRASE, 400, `اكتب كلمة «${RESTORE_PHRASE}» كما هي للتأكيد.`, 'restore_phrase');
      const stored = db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id);
      if (!(await passwordMatches(String(body.password || ''), stored?.password_hash))) {
        saveAudit(db, user.id, 'محاولة استرجاع نسخة احتياطية بكلمة مرور خاطئة');
        throw new HttpError(401, 'كلمة المرور غير صحيحة.', 'invalid_password');
      }
      restoring = true;
      try {
        const stamp = getNow().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        const safety = `before-restore-${stamp}.sqlite3`;
        const bytes = await databaseSnapshot(db, restorePaths(dataDirectory).backups);
        await writeFile(path.join(restorePaths(dataDirectory).backups, safety), bytes, { mode: 0o600 });
        saveAudit(db, user.id, `تأكيد استرجاع نسخة احتياطية؛ حُفظت البيانات السابقة باسم ${safety}`);
        await queueRestore(upload.paths, { by: user.id, confirmedAt: getNow().toISOString(), lastActivity: upload.meta.lastActivity, safety });
        jsonResponse(res, 200, { ok: true, safety });
      } catch (error) {
        restoring = false;
        throw error;
      }
      setTimeout(onRestoreReady, 500);
      return;
    }

    const adminSessionMatch = pathname.match(/^\/api\/admin\/sessions\/([A-Za-z0-9_-]+)$/);
    if (method === 'DELETE' && adminSessionMatch) {
      requireRole(user, ['admin']);
      const target = db.prepare(`SELECT token_hash FROM sessions WHERE user_id=? AND display_id=?
        AND (session_role='admin' OR session_role='') AND expires_at>?`)
        .get(user.id, adminSessionMatch[1], Math.floor(Date.now() / 1000));
      httpErrorIf(!target, 404, 'الجلسة غير موجودة.', 'session_not_found');
      httpErrorIf(target.token_hash === session.token_hash, 400, 'استخدم تسجيل الخروج لإنهاء جلستك الحالية.', 'current_session');
      dbTransaction(db, () => {
        db.prepare('DELETE FROM sessions WHERE token_hash=? AND user_id=?').run(target.token_hash, user.id);
        saveAudit(db, user.id, 'إنهاء جلسة مدير أخرى');
      });
      return jsonResponse(res, 200, { ok: true });
    }

    if (enterpriseEnabled && pathname.startsWith('/api/enterprise/')) {
      await handleEnterpriseApi({
        req, res, url, db, user, jsonResponse, readJson, getNow, randomId, saveAudit,
        validateText, dbTransaction, requireRole, HttpError, httpErrorIf,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/thawani/test') {
      requireRole(user, ['admin']);
      await thawani.testConnection();
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/admin/thawani/refund') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const sessionId = validateText(body.session_id, 'الدفعة', { max: 200 });
      const reason = validateText(body.reason, 'سبب الاسترداد', { min: 5, max: 250 });
      httpErrorIf(cards.payments().some((item) => item.session_id === sessionId && item.status === 'paid'),
        409, 'استرد هذه الدفعة من تفاصيل الحجز.', 'refund_from_booking');
      return jsonResponse(res, 200, await cards.refund(sessionId, { reason, actorId: user.id, reference: body.reference }));
    }

    if (pathname === '/api/admin/ompay/credentials' || pathname === '/api/admin/ompay/test' || pathname === '/api/admin/ompay/webhook') {
      requireRole(user, ['admin']);
      const ompayStatus = () => ({
        ...ompayCredentials.status(), live: livePayments, setting: thawaniSetting, enabled: settings[thawaniSetting],
        active: activeGateway() === 'ompay', webhook_url: `${publicOrigin(req.headers.host)}/api/ompay/webhook`,
      });
      if (method === 'GET' && pathname === '/api/admin/ompay/credentials') return jsonResponse(res, 200, ompayStatus());
      if (method === 'POST' && pathname === '/api/admin/ompay/test') {
        await ompay.testConnection();
        return jsonResponse(res, 200, { ok: true });
      }
      if (method === 'POST' && pathname === '/api/admin/ompay/webhook') {
        await ompay.registerWebhook(ompayStatus().webhook_url);
        saveAudit(db, user.id, 'ربط إشعارات OMPAY بالموقع');
        return jsonResponse(res, 200, ompayStatus());
      }
      if (method === 'PUT' && pathname === '/api/admin/ompay/credentials') {
        const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
        const secure = loopback || req.socket.encrypted || String(req.headers.origin || '').startsWith('https://');
        httpErrorIf(!secure, 403, 'يجب استخدام اتصال آمن لإعداد مفاتيح OMPAY.', 'secure_connection_required');
        const body = await readJson(req);
        httpErrorIf(!body || typeof body !== 'object' || Array.isArray(body), 400, 'صيغة الطلب غير صالحة.', 'invalid_input');
        const apiKey = validateText(body.api_key, 'API Key', { min: 8, max: 300 });
        const apiSecret = validateText(body.api_secret, 'API Secret', { min: 8, max: 300 });
        httpErrorIf(/\s/.test(apiKey) || /\s/.test(apiSecret), 400, 'صيغة المفاتيح غير صالحة.', 'invalid_input');
        ompayCredentials.save(apiKey, apiSecret, getNow().toISOString());
        saveAudit(db, user.id, livePayments ? 'حفظ مفاتيح OMPAY الحقيقية' : 'حفظ مفاتيح OMPAY التجريبية');
        return jsonResponse(res, 200, ompayStatus());
      }
    }

    // The OMPAY settlement account a venue's or a provider's share is paid into at payment time.
    const ompayPayeeMatch = pathname.match(/^\/api\/admin\/ompay\/payees\/(venue|provider)\/([A-Za-z0-9_-]+)$/);
    if (method === 'PUT' && ompayPayeeMatch) {
      requireRole(user, ['admin']);
      const [, kind, subjectId] = ompayPayeeMatch;
      httpErrorIf(kind === 'venue' ? !db.prepare('SELECT 1 FROM venues WHERE id=?').get(subjectId)
        : !db.prepare("SELECT 1 FROM users WHERE id=?").get(subjectId), 404, kind === 'venue' ? 'القاعة غير موجودة.' : 'مقدم الخدمة غير موجود.', 'not_found');
      const body = await readJson(req);
      const settlementId = String(body.settlement_id ?? '').trim();
      httpErrorIf(settlementId && !SETTLEMENT_ID.test(settlementId), 400, 'رقم حساب التسوية في OMPAY يبدأ بـ sba_ ثم حروف وأرقام إنجليزية، كما يظهر في لوحة OMPAY.', 'invalid_settlement_id');
      if (settlementId) {
        db.prepare(`INSERT INTO ompay_payees(kind,subject_id,settlement_id,updated_by,updated_at) VALUES(?,?,?,?,?)
          ON CONFLICT(kind,subject_id) DO UPDATE SET settlement_id=excluded.settlement_id,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
          .run(kind, subjectId, settlementId, user.id, getNow().toISOString());
      } else {
        db.prepare('DELETE FROM ompay_payees WHERE kind=? AND subject_id=?').run(kind, subjectId);
      }
      saveAudit(db, user.id, settlementId ? `ربط ${kind === 'venue' ? 'القاعة' : 'مقدم الخدمة'} ${subjectId} بحساب التسوية ${settlementId} في OMPAY`
        : `إلغاء ربط ${kind === 'venue' ? 'القاعة' : 'مقدم الخدمة'} ${subjectId} بحساب OMPAY`);
      return jsonResponse(res, 200, { settlement_id: settlementId });
    }

    if (pathname === '/api/admin/thawani/credentials') {
      requireRole(user, ['admin']);
      const thawaniStatus = () => ({
        ...thawaniCredentials.status(), live: livePayments, setting: thawaniSetting, enabled: settings[thawaniSetting],
        // Payments confirmed by the old simulation look paid but no money was ever collected for them.
        simulated_paid: !livePayments ? 0 : db.prepare(`SELECT
          (SELECT COUNT(*) FROM bookings b WHERE b.payment_status='paid' AND b.payment_method<>'bank_transfer'
            AND NOT EXISTS (SELECT 1 FROM thawani_sessions s WHERE s.booking_id=b.id AND s.live=1 AND s.status='paid')
            AND NOT EXISTS (SELECT 1 FROM ompay_transactions t WHERE t.booking_id=b.id AND t.live=1 AND t.status='paid'))
          + (SELECT COUNT(*) FROM service_bookings b WHERE b.payment_status='paid' AND b.payment_method<>'bank_transfer'
            AND NOT EXISTS (SELECT 1 FROM thawani_sessions s WHERE s.booking_id=b.id AND s.live=1 AND s.status='paid')
            AND NOT EXISTS (SELECT 1 FROM ompay_transactions t WHERE t.booking_id=b.id AND t.live=1 AND t.status='paid')) AS n`).get().n,
      });
      if (method === 'GET') return jsonResponse(res, 200, thawaniStatus());
      if (method === 'PUT') {
        const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
        // The host ends TLS in front of the app; a browser page sends an https Origin only when it was served over HTTPS.
        const secure = loopback || req.socket.encrypted || String(req.headers.origin || '').startsWith('https://');
        httpErrorIf(!secure, 403, 'يجب استخدام اتصال آمن لإعداد مفاتيح ثواني.', 'secure_connection_required');
        const body = await readJson(req);
        httpErrorIf(!body || typeof body !== 'object' || Array.isArray(body), 400, 'صيغة الطلب غير صالحة.', 'invalid_input');
        const publicKey = validateText(body.public_key, 'المفتاح العام', { min: 1, max: 500 });
        const secretKey = validateText(body.secret_key, 'المفتاح السري', { min: 1, max: 500 });
        httpErrorIf(/[\r\n]/.test(publicKey) || /[\r\n]/.test(secretKey), 400, 'صيغة المفاتيح غير صالحة.', 'invalid_input');
        thawaniCredentials.save(publicKey, secretKey, getNow().toISOString());
        saveAudit(db, user.id, livePayments ? 'حفظ مفاتيح ثواني الحقيقية' : 'حفظ مفاتيح ثواني التجريبية');
        return jsonResponse(res, 200, thawaniStatus());
      }
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      db.prepare('DELETE FROM sessions WHERE token_hash=?').run(session.token_hash);
      saveAudit(db, user.id, 'تسجيل الخروج');
      return jsonResponse(res, 200, { ok: true }, {
        'Set-Cookie': expiredSessionCookies(scope),
      });
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      return jsonResponse(res, 200, { user: { ...user, roles: userRoles(db, user.id, db.prepare('SELECT role FROM users WHERE id=?').get(user.id).role) } });
    }

    if (method === 'POST' && pathname === '/api/auth/role') {
      httpErrorIf(user.role === 'admin', 403, 'لا يمكن تبديل دور حساب المدير من هنا.', 'admin_panel_only');
      const body = await readJson(req);
      httpErrorIf(!['customer', 'owner', 'provider'].includes(body.role), 400, 'اختر مساحة صالحة.', 'invalid_role');
      const account = db.prepare('SELECT role FROM users WHERE id=?').get(user.id);
      httpErrorIf(!hasUserRole(db, user.id, account.role, body.role), 403, 'لم تتم الموافقة على هذا الدور.', 'role_not_granted');
      db.prepare('UPDATE sessions SET session_role=? WHERE token_hash=?').run(body.role, session.token_hash);
      return jsonResponse(res, 200, {
        user: { ...asPublicUser({ ...user, role: body.role }), roles: userRoles(db, user.id, account.role) },
        csrf: req.headers['x-csrf-token'],
      });
    }

    if (pathname === '/api/customer/owner-application') {
      requireRole(user, ['customer']);
      if (method === 'GET') {
        const application = db.prepare(`SELECT id,status,rejection_reason,created_at,reviewed_at
          FROM owner_applications WHERE user_id=?`).get(user.id) || null;
        const accountRole = db.prepare('SELECT role FROM users WHERE id=?').get(user.id).role;
        const imageCount = application
          ? db.prepare('SELECT COUNT(*) AS count FROM owner_application_media WHERE application_id=?').get(application.id).count
          : 0;
        return jsonResponse(res, 200, { application, imageCount, ownerRoleAvailable: hasUserRole(db, user.id, accountRole, 'owner') });
      }
      if (method === 'POST') {
        const body = await readJson(req, MAX_OWNER_APPLICATION_JSON_BYTES);
        const existing = db.prepare('SELECT status FROM owner_applications WHERE user_id=?').get(user.id);
        httpErrorIf(existing?.status === 'pending', 409, 'طلبك قيد المراجعة بالفعل.', 'owner_application_pending');
        httpErrorIf(existing?.status === 'approved' || hasUserRole(db, user.id, db.prepare('SELECT role FROM users WHERE id=?').get(user.id).role, 'owner'),
          409, 'تمت الموافقة على حسابك كصاحب قاعة بالفعل.', 'owner_already_approved');
        const application = validateOwnerApplication(body.application || body, phoneCountriesNow());
        application.policy_answers = validatePolicyAnswers(db, (body.application || body).policy_answers, { required: true });
        const images = validateOwnerApplicationImages(body.application?.images || []);
        const createdAt = getNow().toISOString();
        await insertOwnerApplication(db, user.id, application, createdAt, images, uploadsDirectory);
        dbTransaction(db, () => {
          saveAudit(db, user.id, 'إرسال طلب صاحب قاعة من حساب العميل');
          notifyAdmins(db, 'طلب انضمام صاحب قاعة جديد', application.venue_name_ar);
        });
        return jsonResponse(res, 201, {
          application: db.prepare('SELECT id,status,rejection_reason,created_at,reviewed_at FROM owner_applications WHERE user_id=?').get(user.id),
        });
      }
    }

    if (pathname === '/api/customer/provider-application' && ['GET', 'POST'].includes(method)) {
      requireRole(user, ['customer']);
      const current = () => db.prepare(`SELECT id,status,rejection_reason,created_at,reviewed_at
        FROM provider_applications WHERE user_id=?`).get(user.id) || null;
      const account = db.prepare('SELECT role FROM users WHERE id=?').get(user.id);
      const providerRoleAvailable = Boolean(account) && hasUserRole(db, user.id, account.role, 'provider');
      if (method === 'GET') return jsonResponse(res, 200, { application: current(), providerRoleAvailable });
      const body = await readJson(req);
      httpErrorIf(isDemoAccount(user.id), 403, 'سجّل الدخول أو أنشئ حسابًا لتقديم الطلب.', 'registration_required');
      httpErrorIf(providerRoleAvailable, 409, 'حسابك معتمد كمقدم خدمة بالفعل.', 'provider_already_approved');
      httpErrorIf(current()?.status === 'pending', 409, 'طلبك قيد المراجعة بالفعل.', 'provider_application_pending');
      const application = validateProviderApplication(body.application, phoneCountriesNow());
      dbTransaction(db, () => {
        saveProviderApplication(db, user.id, application, getNow().toISOString());
        saveAudit(db, user.id, 'إرسال طلب مقدم خدمة من حساب قائم');
        notifyAdmins(db, 'طلب انضمام مقدم خدمة جديد', application.full_name);
      });
      return jsonResponse(res, 201, { application: current() });
    }

    if (method === 'POST' && pathname === '/api/customer/owner-application/images') {
      requireRole(user, ['customer']);
      const application = db.prepare('SELECT id,status FROM owner_applications WHERE user_id=?').get(user.id);
      httpErrorIf(!application || !['pending', 'rejected'].includes(application.status),
        409, 'لا يوجد طلب قيد المراجعة يمكن إرفاق الصور به.', 'owner_application_not_editable');
      const body = await readJson(req, MAX_OWNER_APPLICATION_JSON_BYTES);
      const images = validateOwnerApplicationImages(body.images || []);
      httpErrorIf(!images.length, 400, 'اختر صورة واحدة على الأقل للرفع.', 'owner_application_images_required');
      const saved = await saveOwnerApplicationImages(db, uploadsDirectory, application.id, images, getNow().toISOString());
      return jsonResponse(res, 201, { media: saved.media });
    }

    if (method === 'GET' && pathname === '/api/changes') return jsonResponse(res, 200, { version: loadDataVersion(db, user) });

    if (pathname === '/api/customer/refund-account' && ['GET', 'PUT'].includes(method)) {
      requireRole(user, ['customer']);
      if (method === 'PUT') {
        const body = await readJson(req);
        const accountNumber = String(body.account_number || '').trim().replace(/\s+/g, '');
        httpErrorIf(!/^\d{6,20}$/.test(accountNumber), 400, 'رقم الحساب البنكي يتكون من 6 إلى 20 رقمًا.', 'invalid_account_number');
        const iban = String(body.iban || '').trim().replace(/\s+/g, '').toUpperCase();
        httpErrorIf(iban && !/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(iban), 400, 'رقم الآيبان غير صالح.', 'invalid_iban');
        const account = {
          bank_name: validateText(body.bank_name, 'اسم البنك', { min: 2, max: 120 }),
          account_name: validateText(body.account_name, 'اسم صاحب الحساب', { min: 2, max: 120 }),
          account_number: accountNumber,
          iban,
        };
        db.prepare(`INSERT INTO customer_refund_accounts(user_id,bank_name,account_name,account_number,iban,updated_at) VALUES(?,?,?,?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET bank_name=excluded.bank_name,account_name=excluded.account_name,
          account_number=excluded.account_number,iban=excluded.iban,updated_at=excluded.updated_at`)
          .run(user.id, account.bank_name, account.account_name, account.account_number, account.iban, getNow().toISOString());
        saveAudit(db, user.id, 'تحديث حساب استرداد المبالغ');
      }
      return jsonResponse(res, 200, { refund_account: refundAccountOf(user.id) });
    }

    if (method === 'PUT' && pathname === '/api/provider/profile') {
      requireRole(user, ['provider']);
      const body = await readJson(req);
      const bio = validateText(body.bio ?? '', 'النبذة', { min: 0, max: 600 });
      httpErrorIf(!Array.isArray(body.governorates) || body.governorates.length > Object.keys(OMAN_GOVERNORATES).length
        || body.governorates.some((item) => !Object.hasOwn(OMAN_GOVERNORATES, String(item))),
      400, 'اختر المحافظات من القائمة.', 'invalid_governorate');
      const governorates = Object.keys(OMAN_GOVERNORATES).filter((item) => body.governorates.includes(item));
      db.prepare(`INSERT INTO provider_profiles(user_id,bio,governorates,updated_at) VALUES(?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET bio=excluded.bio,governorates=excluded.governorates,updated_at=excluded.updated_at`)
        .run(user.id, bio, JSON.stringify(governorates), getNow().toISOString());
      saveAudit(db, user.id, 'تحديث ملف مقدم الخدمة للعملاء');
      return jsonResponse(res, 200, { profile: providerProfileOf(db, user.id) });
    }

    if (method === 'PUT' && pathname === '/api/account/push') {
      httpErrorIf(user.is_guest, 403, 'سجّل الدخول لتفعيل الإشعارات.', 'guest_account');
      const body = await readJson(req);
      httpErrorIf(typeof body.enabled !== 'boolean', 400, 'اختر تفعيل الإشعارات أو إيقافها.', 'invalid_push_setting');
      db.prepare('UPDATE users SET push_enabled=? WHERE id=?').run(body.enabled ? 1 : 0, user.id);
      saveAudit(db, user.id, body.enabled ? 'تفعيل إشعارات الهاتف' : 'إيقاف إشعارات الهاتف');
      return jsonResponse(res, 200, { push_enabled: body.enabled });
    }

    if (method === 'PUT' && pathname === '/api/account/phone') {
      httpErrorIf(user.is_guest, 403, 'سجّل الدخول أولًا.', 'guest_account');
      const body = await readJson(req);
      const phone = normalizePhone(body.phone, phoneCountriesNow());
      httpErrorIf(!validPhoneNow(phone), 400, phoneHint(phoneCountriesNow()), 'invalid_phone');
      httpErrorIf(verifiedPhoneOwner(phone, user.id), 409, 'هذا الرقم موثّق في حساب آخر.', 'phone_exists');
      matchCode('phone', phone, String(body.code || '').trim());
      dbTransaction(db, () => {
        claimPhone(user.id, phone);
        saveAudit(db, user.id, 'توثيق رقم الهاتف عبر واتساب');
      });
      return jsonResponse(res, 200, { user: asPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(user.id)) });
    }

    if (pathname === '/api/account/push/devices' && ['POST', 'DELETE'].includes(method)) {
      httpErrorIf(user.is_guest, 403, 'سجّل الدخول لتفعيل الإشعارات.', 'guest_account');
      const body = await readJson(req);
      const token = String(body.token || '');
      httpErrorIf(!/^[A-Za-z0-9:_-]{20,4096}$/.test(token), 400, 'رمز الجهاز غير صالح.', 'invalid_push_token');
      if (method === 'DELETE') {
        db.prepare('DELETE FROM push_devices WHERE token=? AND user_id=?').run(token, user.id);
        return jsonResponse(res, 200, { ok: true });
      }
      const platform = ['ios', 'web'].includes(body.platform) ? body.platform : 'android';
      const device = String(body.device || '').replace(/[\u0000-\u001f]/g, '').slice(0, 80);
      const appVersion = String(body.app_version || '').replace(/[^0-9A-Za-z.+-]/g, '').slice(0, 20);
      const at = getNow().toISOString();
      dbTransaction(db, () => {
        // A phone belongs to whoever signed in on it last.
        db.prepare('DELETE FROM push_devices WHERE token=? AND user_id<>?').run(token, user.id);
        db.prepare(`INSERT INTO push_devices(token,user_id,platform,device,app_version,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?)
          ON CONFLICT(token) DO UPDATE SET platform=excluded.platform,device=excluded.device,app_version=excluded.app_version,last_seen_at=excluded.last_seen_at`)
          .run(token, user.id, platform, device, appVersion, at, at);
        // Keep the latest ten phones of an account.
        db.prepare(`DELETE FROM push_devices WHERE user_id=? AND token NOT IN
          (SELECT token FROM push_devices WHERE user_id=? ORDER BY last_seen_at DESC,rowid DESC LIMIT 10)`).run(user.id, user.id);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/admin/push/devices') {
      requireRole(user, ['admin']);
      httpErrorIf(!pushConfigured, 409, 'أضف إعدادات Firebase في الاستضافة أولًا.', 'push_not_configured');
      const target = db.prepare('SELECT id,name,push_enabled FROM users WHERE id=?').get(String(new URL(req.url, 'http://local').searchParams.get('user_id') || ''));
      httpErrorIf(!target, 404, 'الحساب غير موجود.', 'not_found');
      const devices = db.prepare('SELECT platform,device,app_version,last_seen_at,last_sent_at,last_error FROM push_devices WHERE user_id=? ORDER BY last_seen_at DESC').all(target.id)
        .map((row) => ({ type: { ios: 'iOSPush', web: 'WebPush' }[row.platform] || 'AndroidPush', enabled: true, device: row.device, app_version: row.app_version,
          last_seen_at: row.last_seen_at, last_sent_at: row.last_sent_at, error: row.last_error }));
      return jsonResponse(res, 200, { name: target.name, push_enabled: target.push_enabled !== 0, devices });
    }

    // The web app settings browsers use to get a token; they are public, so the admin pastes them here.
    if (pathname === '/api/admin/push/web-config' && ['PUT', 'DELETE'].includes(method)) {
      requireRole(user, ['admin']);
      httpErrorIf(!firebase.enabled, 409, 'أضف إعدادات Firebase في الاستضافة أولًا.', 'push_not_configured');
      if (method === 'DELETE') {
        db.prepare("DELETE FROM platform_settings WHERE key='firebase_web'").run();
        saveAudit(db, user.id, 'إيقاف إشعارات المتصفح');
        return jsonResponse(res, 200, { web: false });
      }
      const body = await readJson(req);
      const read = readWebPushConfig(body.config, body.vapid_key, firebase.projectId);
      httpErrorIf(read.problem === 'other_project', 400, `هذه الإعدادات لمشروع Firebase آخر. افتح المشروع ${firebase.projectId} وانسخ إعدادات تطبيق الويب منه.`, 'web_push_other_project');
      httpErrorIf(read.problem === 'android_app', 400, 'هذه إعدادات تطبيق أندرويد. أضف تطبيق ويب (</>) في Firebase وانسخ إعداداته.', 'web_push_android');
      httpErrorIf(read.problem, 400, `تحقق مما نسخته: ${read.fields?.map((key) => (key === 'vapidKey' ? 'مفتاح Web Push' : key)).join('، ')}.`, 'web_push_invalid');
      db.prepare(`INSERT INTO platform_settings(key,value,updated_at) VALUES('firebase_web',?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).run(JSON.stringify(read.config), getNow().toISOString());
      saveAudit(db, user.id, 'ربط إشعارات المتصفح بـ Firebase');
      return jsonResponse(res, 200, { web: true });
    }

    if (method === 'POST' && pathname === '/api/admin/push/broadcast') {
      requireRole(user, ['admin']);
      httpErrorIf(!pushConfigured, 409, 'أضف إعدادات Firebase في الاستضافة أولًا.', 'push_not_configured');
      const body = await readJson(req);
      const title = validateText(body.title, 'عنوان الإشعار', { min: 2, max: 80 });
      const message = validateText(body.message, 'نص الإشعار', { min: 2, max: 300 });
      const chosen = Array.isArray(body.user_ids) ? [...new Set(body.user_ids.map(String))] : null;
      httpErrorIf(chosen && (!chosen.length || chosen.length > 500), 400, 'اختر من حساب واحد إلى 500 حساب.', 'invalid_recipients');
      httpErrorIf(!chosen && !Object.hasOwn(PUSH_AUDIENCES, String(body.audience)), 400, 'اختر من يصلهم الإشعار.', 'invalid_audience');
      const recipients = pushAudience(body.audience, chosen);
      httpErrorIf(!recipients.length, 409, 'لا يوجد بين المختارين حساب نشط مفعّل للإشعارات.', 'empty_audience');
      const createdAt = getNow().toISOString();
      httpErrorIf(Boolean(db.prepare('SELECT 1 FROM push_broadcasts WHERE title=? AND message=? AND created_at>?')
        .get(title, message, new Date(getNow().getTime() - 60_000).toISOString())),
      409, 'أُرسل هذا الإشعار قبل لحظات.', 'duplicate_broadcast');
      const id = slugId('PUSH');
      dbTransaction(db, () => {
        db.prepare('INSERT INTO push_broadcasts(id,title,message,audience,recipients,created_by,created_at) VALUES(?,?,?,?,?,?,?)')
          .run(id, title, message, chosen ? 'chosen' : body.audience, recipients.length, user.id, createdAt);
        for (const recipient of recipients) persistNotification(db, recipient.id, title, message);
        saveAudit(db, user.id, `إشعار هاتف «${title}» إلى ${recipients.length} مستلم`);
      });
      void (async () => {
        try {
          let delivered = 0;
          const problems = [];
          for (let index = 0; index < recipients.length; index += 2000) {
            const outcome = await deliverPush(recipients.slice(index, index + 2000).map((item) => item.id), title, message);
            delivered += outcome.delivered;
            problems.push(...outcome.problems);
          }
          if (delivered) {
            db.prepare("UPDATE push_broadcasts SET status='sent',delivered=?,error=? WHERE id=?").run(delivered, String(problems[0] || '').slice(0, 200), id);
          } else {
            db.prepare("UPDATE push_broadcasts SET status='failed',delivered=0,error=? WHERE id=?").run(String(problems[0] || NO_DEVICE).slice(0, 200), id);
          }
        } catch (failure) {
          log(`Push broadcast ${id} failed: ${failure.message}`);
          db.prepare("UPDATE push_broadcasts SET status='failed',error=? WHERE id=?").run(String(failure.message).slice(0, 200), id);
        }
      })();
      return jsonResponse(res, 201, { id, recipients: recipients.length, left_out: chosen ? chosen.length - recipients.length : 0 });
    }

    if (pathname === '/api/provider/payout-account' && ['GET', 'PUT', 'DELETE'].includes(method)) {
      requireRole(user, ['provider']);
      const current = providerPayoutAccountOf(user.id);
      httpErrorIf(!current, 409, 'لا يوجد طلب تسجيل مقبول لمقدم الخدمة.', 'provider_application_missing');
      if (method === 'PUT') {
        const account = validatePayoutAccount(await readJson(req));
        httpErrorIf(['bank_name', 'account_name', 'account_number', 'iban'].every((key) => account[key] === current[key]),
          400, 'هذا هو حسابك الحالي نفسه.', 'payout_account_unchanged');
        dbTransaction(db, () => {
          db.prepare("UPDATE payout_account_requests SET status='cancelled',reviewed_at=? WHERE user_id=? AND status='pending'")
            .run(getNow().toISOString(), user.id);
          db.prepare(`INSERT INTO payout_account_requests(id,user_id,bank_name,account_name,account_number,iban,status,created_at)
            VALUES(?,?,?,?,?,?,'pending',?)`).run(slugId('PAYACC'), user.id, account.bank_name, account.account_name,
            account.account_number, account.iban, getNow().toISOString());
          notifyAdmins(db, 'طلب تغيير الحساب البنكي لمقدم خدمة', user.name);
          saveAudit(db, user.id, 'طلب تغيير الحساب البنكي لاستلام المستحقات');
        });
      } else if (method === 'DELETE') {
        db.prepare("UPDATE payout_account_requests SET status='cancelled',reviewed_at=? WHERE user_id=? AND status='pending'")
          .run(getNow().toISOString(), user.id);
        saveAudit(db, user.id, 'إلغاء طلب تغيير الحساب البنكي');
      }
      return jsonResponse(res, 200, { payout_account: providerPayoutAccountOf(user.id), request: pendingPayoutRequestOf(user.id), last: lastPayoutRequestOf(user.id) });
    }

    let payoutRequestMatch = pathname.match(/^\/api\/admin\/payout-account-requests\/([A-Za-z0-9_-]+)\/(approve|reject)$/);
    if (method === 'POST' && payoutRequestMatch) {
      requireRole(user, ['admin']);
      const [, requestId, action] = payoutRequestMatch;
      const body = await readJson(req);
      const reason = action === 'reject' ? validateText(body.reason, 'سبب الرفض', { min: 2, max: 300 }) : '';
      dbTransaction(db, () => {
        const request = db.prepare("SELECT * FROM payout_account_requests WHERE id=? AND status='pending'").get(requestId);
        httpErrorIf(!request, 409, 'لم يعد الطلب بانتظار المراجعة.', 'payout_request_changed');
        if (action === 'approve') {
          db.prepare(`UPDATE provider_applications SET bank_name=?,account_holder_english=?,bank_account_number=?,bank_iban=?
            WHERE user_id=?`).run(request.bank_name, request.account_name, request.account_number, request.iban, request.user_id);
          createNotification(db, request.user_id, 'تم اعتماد حسابك البنكي الجديد', `${request.bank_name} · ${maskAccount(request.account_number)}`, '', { email: true, whatsapp: true });
        } else {
          createNotification(db, request.user_id, 'رُفض طلب تغيير الحساب البنكي', reason, '', { email: true, whatsapp: true });
        }
        db.prepare('UPDATE payout_account_requests SET status=?,reason=?,reviewed_at=?,reviewed_by=? WHERE id=?')
          .run(action === 'approve' ? 'approved' : 'rejected', reason, getNow().toISOString(), user.id, request.id);
        saveAudit(db, user.id, `${action === 'approve' ? 'اعتماد' : 'رفض'} تغيير الحساب البنكي لمقدم خدمة`);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    payoutRequestMatch = pathname.match(/^\/api\/admin\/provider-payout-account\/([A-Za-z0-9_-]+)$/);
    if (method === 'PUT' && payoutRequestMatch) {
      requireRole(user, ['admin']);
      const providerId = payoutRequestMatch[1];
      httpErrorIf(!providerPayoutAccountOf(providerId), 404, 'لم يُعثر على مقدم الخدمة.', 'not_found');
      const account = validatePayoutAccount(await readJson(req));
      dbTransaction(db, () => {
        db.prepare(`UPDATE provider_applications SET bank_name=?,account_holder_english=?,bank_account_number=?,bank_iban=?
          WHERE user_id=?`).run(account.bank_name, account.account_name, account.account_number, account.iban, providerId);
        db.prepare("UPDATE payout_account_requests SET status='cancelled',reviewed_at=?,reviewed_by=? WHERE user_id=? AND status='pending'")
          .run(getNow().toISOString(), user.id, providerId);
        createNotification(db, providerId, 'حدّثت الإدارة حسابك البنكي لاستلام المستحقات', `${account.bank_name} · ${maskAccount(account.account_number)}`, '', { email: true, whatsapp: true });
        saveAudit(db, user.id, 'تعديل الحساب البنكي لمقدم خدمة');
      });
      return jsonResponse(res, 200, { payout_account: providerPayoutAccountOf(providerId) });
    }

    if (method === 'GET' && pathname === '/api/bootstrap') {
      // New accounts and newly approved owners and providers get their numbers here.
      syncAccountCodes(db, getNow());
      const roles = user.is_guest ? ['customer'] : userRoles(db, user.id, db.prepare('SELECT role FROM users WHERE id=?').get(user.id).role);
      const loaded = loadBootstrap(db, user, getNow(), livePayments);
      packages.decorateVenues(loaded.venues);
      videos.decorateVenues(loaded.venues, user);
      badges.decorateVenues(loaded.venues);
      if (user.role === 'customer') packages.decorateServices(loaded.providerServices);
      return jsonResponse(res, 200, {
        ...loaded,
        ...packages.bootstrap(user),
        ...content.bootstrap(user),
        ...siteInfo.bootstrap(user),
        facilities: loadFacilities(db, { withCounts: user.role === 'admin' }),
        reviewCriteria: loadReviewCriteria(db, { withCounts: user.role === 'admin' }),
        waitlist: user.role === 'customer' && !user.is_guest ? waitlist.listFor(user.id) : undefined,
        chat: user.is_guest ? undefined : conversations.summaryFor(user),
        familyShare: user.role === 'customer' && !user.is_guest ? family.forCustomer(user.id, publicOrigin(req.headers.host)) : undefined,
        transferAccount: user.role === 'customer' ? platformTransferAccount() : undefined,
        pendingVideos: user.role === 'admin' ? videos.pending() : undefined,
        whatsapp: user.role === 'admin' ? whatsapp.status() : undefined,
        testData: user.role === 'admin' ? testData.status() : undefined,
        version: loadDataVersion(db, user),
        pushAdmin: user.role === 'admin' ? {
          configured: pushConfigured,
          firebase: firebase.enabled,
          project: firebase.projectId,
          web: Boolean(webPushConfig()),
          audiences: Object.fromEntries(Object.keys(PUSH_AUDIENCES).map((key) => [key, pushAudience(key).length])),
          broadcasts: db.prepare('SELECT id,title,message,audience,recipients,delivered,status,error,created_at FROM push_broadcasts ORDER BY created_at DESC,rowid DESC LIMIT 20').all(),
        } : undefined,
        user: { ...user, roles, codes: user.is_guest ? {} : accountCodesOf(db, user.id), push_enabled: user.is_guest ? false : db.prepare('SELECT push_enabled FROM users WHERE id=?').get(user.id)?.push_enabled !== 0, whatsapp_offers: !user.is_guest && user.role !== 'admin' ? whatsapp.optedIn(user.id) : undefined },
        paymentMode: livePayments ? 'live' : 'sandbox',
        thawaniCheckout: settings[thawaniSetting],
        thawaniPayments: user.role === 'admin' ? cards.payments() : undefined,
        ompayPayees: user.role === 'admin' ? db.prepare('SELECT kind,subject_id,settlement_id FROM ompay_payees').all() : undefined,
        cardGateway: { key: activeGateway(), name: GATEWAY_NAMES[activeGateway()] },
        refundAccount: user.role === 'customer' && !user.is_guest ? refundAccountOf(user.id) : undefined,
        payoutHoldDays: user.is_guest ? undefined : settings.payout_hold_days,
        payoutAccount: user.role === 'provider' ? providerPayoutAccountOf(user.id) : undefined,
        payoutAccountRequest: user.role === 'provider' ? pendingPayoutRequestOf(user.id) : undefined,
        payoutAccountLast: user.role === 'provider' ? lastPayoutRequestOf(user.id) : undefined,
        payoutAccountRequests: user.role === 'admin'
          ? db.prepare(`SELECT r.id,r.user_id,u.name AS provider,r.bank_name,r.account_name,r.account_number,r.iban,r.created_at,
              a.bank_name AS current_bank_name,a.account_holder_english AS current_account_name,
              a.bank_account_number AS current_account_number,a.bank_iban AS current_iban
            FROM payout_account_requests r JOIN users u ON u.id=r.user_id LEFT JOIN provider_applications a ON a.user_id=r.user_id
            WHERE r.status='pending' ORDER BY r.created_at`).all()
          : undefined,
        refundAccounts: user.role === 'admin'
          ? db.prepare('SELECT user_id,bank_name,account_name,account_number,iban,updated_at FROM customer_refund_accounts').all()
          : undefined,
        adminTwoFactor: user.role === 'admin' ? adminTwoFactor.status(user.id) : undefined,
        adminSessions: user.role === 'admin' ? db.prepare(`SELECT display_id, user_agent, created_at, expires_at,
          token_hash=? AS is_current FROM sessions WHERE user_id=? AND (session_role='admin' OR session_role='')
          AND expires_at>? ORDER BY created_at DESC`).all(session.token_hash, user.id, Math.floor(Date.now() / 1000)) : undefined,
      });
    }

    const customerEventMatch = pathname.match(/^\/api\/customer\/events\/([A-Za-z0-9_-]+)$/);
    if (method === 'GET' && customerEventMatch) {
      requireRole(user, ['customer']);
      const booking = db.prepare(`SELECT b.id,b.customer_id,b.venue_id,b.date,b.start,b.end,b.status,b.payment_status,b.payment_review_status,
        b.total,b.currency,b.created_at,b.guests,v.name AS venue FROM bookings b JOIN venues v ON v.id=b.venue_id
        WHERE b.id=? AND b.customer_id=?`).get(customerEventMatch[1], user.id);
      httpErrorIf(!booking, 404, 'حجز القاعة غير موجود.', 'not_found');
      const services = db.prepare(`SELECT b.id,b.service_name,b.date,b.start,b.end,b.price,b.status,b.payment_status,b.payment_review_status,
        b.cancellation_policy,b.cancellation_days,p.name AS provider_name FROM service_bookings b JOIN users p ON p.id=b.provider_id
        WHERE b.venue_booking_id=? AND b.customer_id=? ORDER BY b.created_at DESC,b.id DESC`)
        .all(booking.id, user.id);
      return jsonResponse(res, 200, { booking, services, ...planner.eventExtras(booking, publicOrigin(req.headers.host)) });
    }

    if (method === 'PUT' && pathname === '/api/admin/settings') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const current = loadPlatformSettings(db);
      const next = { ...current };
      const textFields = {
        platform_name: { min: 2, max: 80 },
        support_email: { min: 3, max: 254 },
        timezone: { min: 2, max: 80 },
      };
      for (const [key, limits] of Object.entries(textFields)) {
        if (Object.prototype.hasOwnProperty.call(body, key)) {
          next[key] = validateText(body[key], key === 'support_email' ? 'البريد الداعم' : key === 'timezone' ? 'المنطقة الزمنية' : 'اسم المنصة', limits);
        }
      }
      if (Object.hasOwn(body, 'payout_debit_account')) {
        const account = String(body.payout_debit_account ?? '').replace(/\s+/g, '');
        httpErrorIf(account && !/^\d{6,20}$/.test(account), 400, 'رقم حساب الخصم يتكون من 6 إلى 20 رقمًا.', 'invalid_setting');
        next.payout_debit_account = account;
      }
      if (Object.hasOwn(body, 'payout_debit_name')) {
        const name = String(body.payout_debit_name ?? '').trim();
        httpErrorIf(name.length > 120, 400, 'اسم حساب الخصم أطول من 120 حرفًا.', 'invalid_setting');
        next.payout_debit_name = name;
      }
      if (Object.hasOwn(body, 'payout_narration')) {
        const narration = String(body.payout_narration ?? '').trim();
        // Banks accept plain Latin text in the transfer details.
        httpErrorIf(!/^[A-Za-z0-9 .,\-\/]{2,35}$/.test(narration), 400, 'وصف التحويل من 2 إلى 35 حرفًا إنجليزيًا أو رقمًا.', 'invalid_setting');
        next.payout_narration = narration;
      }
      httpErrorIf(next.support_email && !EMAIL_PATTERN.test(normalizeEmail(next.support_email)), 400, 'أدخل بريدًا داعمًا صالحًا.', 'invalid_support_email');
      next.support_email = normalizeEmail(next.support_email);
      if (Object.prototype.hasOwnProperty.call(body, 'default_language')) {
        httpErrorIf(!['ar', 'en'].includes(body.default_language), 400, 'اختر لغة افتراضية صالحة.', 'invalid_language');
        next.default_language = body.default_language;
      }
      const booleanFields = [
        'allow_registration', 'require_email_verification', 'require_phone_verification', 'phone_signup', 'maintenance_mode',
        'auto_approve_venues', 'auto_approve_bookings', 'allow_guest_checkout', 'allow_cancellations',
        'service_booking_enabled', 'notify_admin_new_booking', 'notify_admin_new_venue', 'notify_admin_support',
        'notify_owner_booking', 'notify_customer_status', 'notify_email', 'thawani_checkout', 'thawani_live_checkout',
      ];
      for (const key of booleanFields) {
        if (Object.prototype.hasOwnProperty.call(body, key)) {
          httpErrorIf(typeof body[key] !== 'boolean', 400, `قيمة إعداد ${key} غير صالحة.`, 'invalid_setting');
          next[key] = body[key];
        }
      }
      for (const [key, min, max, integer] of [
        ['cancellation_window_days', 0, 365, true],
        ['owner_response_hours', 1, 720, true],
        ['payment_hours', 1, 720, true],
        ['session_days', 1, 90, true],
        ['login_attempt_limit', 3, 30, true],
        ['password_min_length', 8, 32, true],
        ['max_provider_portfolio_images', 1, 100, true],
        ['max_provider_upload_mb', 1, 100, true],
        ['payout_hold_days', 2, 60, true],
      ]) {
        if (Object.prototype.hasOwnProperty.call(body, key)) {
          const value = body[key];
          httpErrorIf(typeof value !== 'number' || !Number.isFinite(value)
            || (integer && !Number.isInteger(value)) || value < min || value > max,
          400, 'أدخل قيمة إعداد صالحة.', 'invalid_setting');
          next[key] = value;
        }
      }
      if (Object.hasOwn(body, 'card_gateway')) {
        httpErrorIf(!Object.hasOwn(GATEWAY_NAMES, body.card_gateway), 400, 'اختر بوابة دفع صالحة.', 'invalid_setting');
        next.card_gateway = body.card_gateway;
      }
      // Card payments switch on only for a gateway whose keys are saved, and stay on only if the next one has them too.
      const gatewayName = GATEWAY_NAMES[next.card_gateway] || GATEWAY_NAMES.thawani;
      const gatewayReady = gatewayCredentials(next.card_gateway).status().configured;
      for (const key of ['thawani_checkout', 'thawani_live_checkout']) {
        const switchedOn = next[key] && (!current[key] || next.card_gateway !== current.card_gateway);
        httpErrorIf(switchedOn && (key !== thawaniSetting || !gatewayReady),
          409, key === thawaniSetting ? `احفظ مفاتيح ${gatewayName} أولًا.` : 'هذا الخيار لا يخص وضع الدفع الحالي.', 'thawani_not_configured');
      }
      const previousConfirmation = db.prepare("SELECT value FROM platform_settings WHERE key='platform_confirmed'").get();
      const confirmed = previousConfirmation ? JSON.parse(previousConfirmation.value) : [];
      if (!Array.isArray(confirmed)) throw new Error('Invalid platform settings confirmation data.');
      const confirmedKeys = [...new Set([...confirmed, ...Object.keys(body).filter((key) => Object.hasOwn(DEFAULT_PLATFORM_SETTINGS, key))])];
      dbTransaction(db, () => {
        const save = db.prepare(`INSERT INTO platform_settings(key,value,updated_at) VALUES(?,?,?)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`);
        save.run('platform', JSON.stringify(next), getNow().toISOString());
        save.run('platform_confirmed', JSON.stringify(confirmedKeys), getNow().toISOString());
        saveAudit(db, user.id, 'تحديث إعدادات المنصة');
      });
      return jsonResponse(res, 200, { settings: next });
    }

    if (method === 'POST' && pathname === '/api/admin/provider-categories') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const name = validateText(body.name, 'اسم التخصص', { min: 2, max: 80 });
      const key = String(body.key || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
      const finalKey = key || randomId(8).toLowerCase();
      httpErrorIf(db.prepare('SELECT 1 FROM provider_category_types WHERE key=?').get(finalKey), 409, 'هذا التخصص موجود بالفعل.', 'category_exists');
      const position = db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next_position FROM provider_category_types').get().next_position;
      db.prepare(`INSERT INTO provider_category_types(key,name,active,position,commission_rate,created_at) VALUES(?,?,?,?,?,?)`)
        .run(finalKey, name, body.active === false ? 0 : 1, position, 10, getNow().toISOString());
      seedProviderCategoryTypes(db);
      saveAudit(db, user.id, `إضافة تخصص مقدم خدمات ${name}`);
      return jsonResponse(res, 201, { key: finalKey });
    }

    const providerCategoryMatch = pathname.match(/^\/api\/admin\/provider-categories\/([A-Za-z0-9_-]+)$/);
    if (providerCategoryMatch && ['PATCH', 'DELETE'].includes(method)) {
      requireRole(user, ['admin']);
      const key = providerCategoryMatch[1];
      const existing = db.prepare('SELECT * FROM provider_category_types WHERE key=?').get(key);
      httpErrorIf(!existing, 404, 'التخصص غير موجود.', 'not_found');
      if (method === 'DELETE') {
        httpErrorIf(db.prepare('SELECT 1 FROM provider_categories WHERE category=? LIMIT 1').get(key)
          || db.prepare('SELECT 1 FROM provider_services WHERE category=? LIMIT 1').get(key),
        409, 'لا يمكن حذف تخصص مرتبط بمقدم أو خدمة.', 'category_in_use');
        db.prepare('DELETE FROM provider_category_types WHERE key=?').run(key);
        seedProviderCategoryTypes(db);
        saveAudit(db, user.id, `حذف تخصص مقدم خدمات ${existing.name}`);
        return jsonResponse(res, 200, { ok: true });
      }
      const body = await readJson(req);
      const name = Object.prototype.hasOwnProperty.call(body, 'name')
        ? validateText(body.name, 'اسم التخصص', { min: 2, max: 80 }) : existing.name;
      let active = Boolean(existing.active);
      if (Object.prototype.hasOwnProperty.call(body, 'active')) {
        httpErrorIf(typeof body.active !== 'boolean', 400, 'حالة التخصص غير صالحة.', 'invalid_status');
        active = body.active;
      }
      let commissionRate = Number(existing.commission_rate ?? 10);
      if (Object.prototype.hasOwnProperty.call(body, 'commission_rate')) {
        commissionRate = Number(body.commission_rate);
        httpErrorIf(!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 100,
          400, 'نسبة العمولة يجب أن تكون بين 0 و100.', 'invalid_commission');
      }
      db.prepare('UPDATE provider_category_types SET name=?,active=?,commission_rate=? WHERE key=?')
        .run(name, active ? 1 : 0, commissionRate, key);
      seedProviderCategoryTypes(db);
      saveAudit(db, user.id, `تحديث تخصص مقدم خدمات ${name}`);
      return jsonResponse(res, 200, { ok: true });
    }

    const providerApplicationMatch = pathname.match(/^\/api\/admin\/provider-applications\/([A-Za-z0-9_-]+)\/(approve|reject)$/);
    if (providerApplicationMatch) {
      requireRole(user, ['admin']);
      const [, applicationId, decision] = providerApplicationMatch;
      const application = db.prepare(`SELECT a.*,u.email,u.name,u.role,u.active FROM provider_applications a JOIN users u ON u.id=a.user_id WHERE a.id=?`).get(applicationId);
      httpErrorIf(!application, 404, 'طلب مقدم الخدمة غير موجود.', 'provider_application_not_found');
      httpErrorIf(application.status !== 'pending', 409, 'تمت مراجعة هذا الطلب مسبقًا.', 'provider_application_reviewed');
      if (decision === 'reject') {
        const body = await readJson(req);
        const reason = validateText(body.reason || '', 'سبب رفض الطلب', { min: 3, max: 500 });
        db.prepare(`UPDATE provider_applications SET status='rejected',rejection_reason=?,reviewed_at=? WHERE id=?`)
          .run(reason, getNow().toISOString(), applicationId);
        if (application.role === 'provider') db.prepare('UPDATE users SET active=0 WHERE id=?').run(application.user_id);
        createNotification(db, application.user_id, 'تم رفض طلب انضمام مقدم الخدمة', reason, '', { email: true, whatsapp: true });
        saveAudit(db, user.id, `رفض طلب مقدم الخدمة ${application.provider_full_name}`);
        return jsonResponse(res, 200, { ok: true, status: 'rejected' });
      }
      dbTransaction(db, () => {
        db.prepare(`UPDATE provider_applications SET status='approved',rejection_reason='',reviewed_at=? WHERE id=?`)
          .run(getNow().toISOString(), applicationId);
        if (application.role === 'provider') db.prepare('UPDATE users SET active=1,name=? WHERE id=?').run(application.provider_full_name, application.user_id);
        else db.prepare('INSERT OR IGNORE INTO user_roles(user_id,role,granted_at) VALUES(?,?,?)')
          .run(application.user_id, 'provider', getNow().toISOString());
        db.prepare('INSERT OR IGNORE INTO provider_categories(user_id,category) VALUES(?,?)')
          .run(application.user_id, application.service_type);
        approveProviderCommission(db, application.user_id);
        createNotification(db, application.user_id, 'تمت الموافقة على طلب انضمامك', 'يمكنك الآن إضافة خدماتك وإدارة طلباتها.', '', { email: true, whatsapp: true });
        saveAudit(db, user.id, `وافق على طلب مقدم الخدمة ${application.provider_full_name}`);
      });
      return jsonResponse(res, 200, { ok: true, status: 'approved' });
    }

    const ownerApplicationMatch = pathname.match(/^\/api\/admin\/owner-applications\/([A-Za-z0-9_-]+)\/(approve|reject)$/);
    if (ownerApplicationMatch) {
      requireRole(user, ['admin']);
      const [, applicationId, decision] = ownerApplicationMatch;
      const application = db.prepare(`SELECT a.*,u.email,u.name,u.role,u.active FROM owner_applications a JOIN users u ON u.id=a.user_id WHERE a.id=?`).get(applicationId);
      httpErrorIf(!application, 404, 'طلب المالك غير موجود.', 'owner_application_not_found');
      httpErrorIf(application.status !== 'pending', 409, 'تمت مراجعة هذا الطلب مسبقًا.', 'owner_application_reviewed');
      if (decision === 'reject') {
        const body = await readJson(req);
        const reason = validateText(body.reason || '', 'سبب رفض الطلب', { min: 3, max: 500 });
        db.prepare(`UPDATE owner_applications SET status='rejected',rejection_reason=?,reviewed_at=? WHERE id=?`)
          .run(reason, getNow().toISOString(), applicationId);
        if (application.role === 'owner') db.prepare('UPDATE users SET active=0 WHERE id=?').run(application.user_id);
        createNotification(db, application.user_id, 'تم رفض طلب انضمام صاحب القاعة', reason, '', { email: true, whatsapp: true });
        saveAudit(db, user.id, `رفض طلب صاحب القاعة ${application.venue_name_ar}`);
        return jsonResponse(res, 200, { ok: true, status: 'rejected' });
      }
      dbTransaction(db, () => {
        db.prepare(`UPDATE owner_applications SET status='approved',rejection_reason='',reviewed_at=? WHERE id=?`)
          .run(getNow().toISOString(), applicationId);
        if (application.role === 'owner') db.prepare('UPDATE users SET active=1 WHERE id=?').run(application.user_id);
        db.prepare('INSERT OR IGNORE INTO user_roles(user_id,role,granted_at) VALUES(? ,?,?)')
          .run(application.user_id, 'owner', getNow().toISOString());
        createOwnerVenueDraft(db, application, getNow().toISOString());
        createNotification(db, application.user_id, 'تمت الموافقة على طلب انضمامك', 'يمكنك الآن استكمال بيانات القاعة وإرسالها للنشر.', '', { email: true, whatsapp: true });
        saveAudit(db, user.id, `وافق على طلب صاحب القاعة ${application.owner_full_name}`);
      });
      return jsonResponse(res, 200, { ok: true, status: 'approved' });
    }

    if (method === 'POST' && pathname === '/api/admin/users') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const name = validateText(body.name, 'اسم المستخدم', { min: 2, max: 100 });
      const email = normalizeEmail(body.email);
      httpErrorIf(!EMAIL_PATTERN.test(email) || email.length > 254, 400, 'أدخل بريدًا إلكترونيًا صالحًا.', 'invalid_email');
      httpErrorIf(!['customer', 'owner', 'provider', 'admin'].includes(body.role), 400, 'اختر دورًا صالحًا للحساب.', 'invalid_role');
      validateNewPassword(body.password, loadPlatformSettings(db).password_min_length, { admin: body.role === 'admin', email, name });
      httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=?').get(email), 409, 'يوجد حساب بهذا البريد بالفعل.', 'email_exists');
      const id = randomId();
      const passwordHashValue = await passwordHash(body.password);
      db.prepare(`INSERT INTO users(id,name,email,password_hash,role,active,created_at)
        VALUES(?,?,?,?,?,?,?)`).run(id, name, email, passwordHashValue, body.role, body.active === false ? 0 : 1, getNow().toISOString());
      if (body.role === 'provider') approveProviderCommission(db, id);
      saveAudit(db, user.id, `إنشاء حساب ${body.role} ${email}`);
      return jsonResponse(res, 201, { id });
    }

    const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([A-Za-z0-9_-]+)$/);
    if (method === 'PATCH' && adminUserMatch) {
      requireRole(user, ['admin']);
      const target = db.prepare('SELECT * FROM users WHERE id=?').get(adminUserMatch[1]);
      httpErrorIf(!target, 404, 'الحساب غير موجود.', 'user_not_found');
      const body = await readJson(req);
      const name = Object.prototype.hasOwnProperty.call(body, 'name')
        ? validateText(body.name, 'اسم المستخدم', { min: 2, max: 100 }) : target.name;
      const email = Object.prototype.hasOwnProperty.call(body, 'email') ? normalizeEmail(body.email) : target.email;
      httpErrorIf(!EMAIL_PATTERN.test(email) || email.length > 254, 400, 'أدخل بريدًا إلكترونيًا صالحًا.', 'invalid_email');
      const role = Object.prototype.hasOwnProperty.call(body, 'role') ? body.role : target.role;
      httpErrorIf(!['customer', 'owner', 'provider', 'admin'].includes(role), 400, 'اختر دورًا صالحًا للحساب.', 'invalid_role');
      httpErrorIf(target.id === user.id && role !== 'admin', 400, 'لا يمكن تغيير دور حسابك الإداري.', 'cannot_change_self_role');
      let active = Boolean(target.active);
      if (Object.prototype.hasOwnProperty.call(body, 'active')) {
        httpErrorIf(typeof body.active !== 'boolean', 400, 'حالة الحساب غير صالحة.', 'invalid_active');
        httpErrorIf(target.id === user.id && !body.active, 400, 'لا يمكن تعطيل حسابك الإداري.', 'cannot_deactivate_self');
        active = body.active;
      }
      const emailVerified = Object.prototype.hasOwnProperty.call(body, 'email_verified')
        ? Boolean(body.email_verified) : Boolean(target.email_verified);
      const phoneVerified = Object.prototype.hasOwnProperty.call(body, 'phone_verified')
        ? Boolean(body.phone_verified) : Boolean(target.phone_verified);
      const phone = Object.prototype.hasOwnProperty.call(body, 'phone')
        ? validateText(body.phone, 'رقم الهاتف', { min: 0, max: 30 })
        : target.phone;
      httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=? AND id<>?').get(email, target.id), 409, 'يوجد حساب بهذا البريد بالفعل.', 'email_exists');
      dbTransaction(db, () => {
        db.prepare(`UPDATE users SET name=?,email=?,phone=?,role=?,active=?,email_verified=?,phone_verified=? WHERE id=?`)
          .run(name, email, phone, role, active ? 1 : 0, emailVerified ? 1 : 0, phoneVerified ? 1 : 0, target.id);
        if (!active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
        if (role === 'provider' && target.role !== 'provider') approveProviderCommission(db, target.id);
        saveAudit(db, user.id, `تحديث حساب ${email}`);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'DELETE' && adminUserMatch) {
      requireRole(user, ['admin']);
      const target = db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(adminUserMatch[1]);
      httpErrorIf(!target, 404, 'الحساب غير موجود.', 'user_not_found');
      httpErrorIf(target.id === user.id, 400, 'لا يمكن حذف حساب المدير الحالي.', 'cannot_delete_self');
      httpErrorIf(target.role === 'admin', 400, 'لا يمكن حذف حساب مدير آخر من هذه الصفحة.', 'cannot_delete_admin');
      dbTransaction(db, () => {
        db.prepare('DELETE FROM favorites WHERE customer_id=?').run(target.id);
        db.prepare('DELETE FROM notifications WHERE user_id=?').run(target.id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
        db.prepare(`UPDATE users SET name='حساب محذوف',email=?,password_hash=?,active=0,phone='',phone_verified=0,phone_verified_at='' WHERE id=?`)
          .run(`deleted+${target.id}@invalid.local`, randomId(64), target.id);
        db.prepare(`UPDATE venues SET status='inactive' WHERE owner_id=?`).run(target.id);
        db.prepare(`UPDATE provider_services SET active=0 WHERE provider_id=?`).run(target.id);
        saveAudit(db, user.id, `حذف حساب ${target.email}`);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    const adminUserSessionsMatch = pathname.match(/^\/api\/admin\/users\/([A-Za-z0-9_-]+)\/sessions$/);
    if (method === 'DELETE' && adminUserSessionsMatch) {
      requireRole(user, ['admin']);
      const target = db.prepare('SELECT id,email FROM users WHERE id=?').get(adminUserSessionsMatch[1]);
      httpErrorIf(!target, 404, 'الحساب غير موجود.', 'user_not_found');
      httpErrorIf(target.id === user.id, 400, 'لا يمكن إنهاء جلستك من صفحة الحسابات.', 'cannot_revoke_self');
      dbTransaction(db, () => {
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
        saveAudit(db, user.id, `إنهاء جلسات الحساب ${target.email}`);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'PUT' && pathname === '/api/provider/categories') {
      requireRole(user, ['provider']);
      const body = await readJson(req);
      httpErrorIf(!Array.isArray(body.categories) || body.categories.length > PROVIDER_CATEGORIES.size
        || body.categories.some((category) => !PROVIDER_CATEGORIES.has(category))
        || new Set(body.categories).size !== body.categories.length,
      400, 'اختر أنواع خدمات صالحة دون تكرار.', 'invalid_provider_categories');
      dbTransaction(db, () => {
        db.prepare('DELETE FROM provider_categories WHERE user_id=?').run(user.id);
        const insert = db.prepare('INSERT INTO provider_categories(user_id,category) VALUES(?,?)');
        for (const category of body.categories) insert.run(user.id, category);
        saveAudit(db, user.id, 'تحديث أنواع خدمات مقدم المناسبات');
      });
      return jsonResponse(res, 200, { ok: true });
    }

    const providerServiceMatch = pathname.match(/^\/api\/provider\/services(?:\/([A-Za-z0-9_-]+))?$/);
    if (providerServiceMatch && ((method === 'POST' && !providerServiceMatch[1]) || (method === 'PATCH' && providerServiceMatch[1]))) {
      requireRole(user, ['provider']);
      const body = await readJson(req);
      const existing = providerServiceMatch[1]
        ? db.prepare('SELECT * FROM provider_services WHERE id=? AND provider_id=?').get(providerServiceMatch[1], user.id)
        : null;
      httpErrorIf(providerServiceMatch[1] && !existing, 404, 'الخدمة غير موجودة.', 'not_found');
      httpErrorIf(!PROVIDER_CATEGORIES.has(body.category)
        || !db.prepare('SELECT 1 FROM provider_categories WHERE user_id=? AND category=?').get(user.id, body.category),
      400, 'اختر نوعًا من أنواع خدماتك المحددة.', 'invalid_provider_category');
      const name = validateText(body.name, 'اسم الخدمة', { min: 2, max: 100 });
      const description = validateText(body.description ?? '', 'وصف الخدمة', { min: 0, max: 500 });
      httpErrorIf(body.category === 'wedding_cars' && !(String(body.vehicle_type ?? '').trim() && String(body.decoration_package ?? '').trim()),
        400, 'أدخل نوع السيارة وباقة الزينة لخدمات السيارات.', 'vehicle_details_required');
      const vehicleType = body.category === 'wedding_cars'
        ? validateText(body.vehicle_type, 'نوع السيارة', { min: 1, max: 100 }) : '';
      const decorationPackage = body.category === 'wedding_cars'
        ? validateText(body.decoration_package, 'باقة الزينة', { min: 1, max: 100 }) : '';
      const price = typeof body.price === 'number' ? body.price : NaN;
      httpErrorIf(!Number.isFinite(price) || price <= 0 || price > 1000000
        || Math.abs(price * 100 - Math.round(price * 100)) > 1e-6,
      400, 'أدخل سعرًا موجبًا بمنزلتين عشريتين كحد أقصى.', 'invalid_service_price');
      const times = validateVenueTimes(body.start ?? existing?.start, body.end ?? existing?.end);
      const cancellation = validateCancellationPolicy(
        body.cancellation_policy ?? existing?.cancellation_policy,
        body.cancellation_days ?? existing?.cancellation_days,
      );
      const active = typeof body.active === 'boolean' ? body.active : existing ? Boolean(existing.active) : null;
      httpErrorIf(typeof active !== 'boolean', 400, 'حالة الخدمة غير صالحة.', 'invalid_service_status');
      if (active && !existing?.active && !(existing && existing.review_status !== 'approved' && existing.requested_active)) {
        packages.requireRegistration(user.id, 'provider');
      }
      const id = existing?.id || randomId();
      const review = serviceReview.submit({
        providerId: user.id, existing, id, active,
        fields: {
          category: body.category, name, description, vehicle_type: vehicleType, decoration_package: decorationPackage, price,
          start: times.start, end: times.end, cancellation_policy: cancellation.policy, cancellation_days: cancellation.days,
        },
        commissionRate: db.prepare('SELECT rate FROM provider_commissions WHERE provider_id=?').get(user.id)?.rate ?? 10,
      });
      return jsonResponse(res, existing ? 200 : 201, {
        service: serviceReview.forProvider(db.prepare('SELECT * FROM provider_services WHERE id=?').get(id)),
        review,
      });
    }

    const serviceReviewMatch = pathname.match(/^\/api\/admin\/provider-services\/([A-Za-z0-9_-]+)\/review$/);
    if (method === 'POST' && serviceReviewMatch) {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      httpErrorIf(!['approve', 'reject'].includes(body.decision), 400, 'اختر الاعتماد أو الرفض.', 'invalid_decision');
      const reason = body.decision === 'reject' ? validateText(body.reason, 'سبب الرفض', { min: 3, max: 300 }) : '';
      serviceReview.decide({ serviceId: serviceReviewMatch[1], approve: body.decision === 'approve', reason, actorId: user.id });
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'PUT' && pathname === '/api/provider/unavailable-date-range') {
      requireRole(user, ['provider']);
      const body = await readJson(req);
      const range = validateUnavailableDateRange(body, localDateTime('Asia/Muscat', getNow()).slice(0, 10), true);
      const findConflicts = db.prepare(`SELECT DISTINCT date FROM service_bookings WHERE provider_id=? AND date>=? AND date<=?
        AND status IN ('pending','awaiting_payment','confirmed') ORDER BY date`);
      const insert = db.prepare('INSERT OR IGNORE INTO provider_unavailable_dates(provider_id,date) VALUES(?,?)');
      const remove = db.prepare('DELETE FROM provider_unavailable_dates WHERE provider_id=? AND date>=? AND date<=?');
      const result = applyUnavailableDateRange(db, range, {
        findConflicts: () => findConflicts.all(user.id, range.start, range.end),
        insertDate: (date) => insert.run(user.id, date),
        deleteDates: () => remove.run(user.id, range.start, range.end),
      });
      if (result.conflicts) {
        return jsonResponse(res, 409, { error: 'لم تُحجب الفترة لوجود حجوزات في الأيام التالية.', code: 'date_range_has_bookings', conflictDates: result.conflicts });
      }
      saveAudit(db, user.id, `${range.blocked ? 'إغلاق' : 'إتاحة'} فترة خدمات من ${range.start} إلى ${range.end}`);
      return jsonResponse(res, 200, { start: range.start, end: range.end, blocked: range.blocked, changed: result.changed });
    }

    if (method === 'PUT' && pathname === '/api/provider/unavailable-dates') {
      requireRole(user, ['provider']);
      const body = await readJson(req);
      httpErrorIf(typeof body.date !== 'string' || !isIsoDate(body.date)
        || body.date < localDateTime('Asia/Muscat', getNow()).slice(0, 10)
        || typeof body.blocked !== 'boolean',
      400, 'اختر يومًا مستقبليًا وحالة توفر صالحة.', 'invalid_date');
      dbTransaction(db, () => {
        httpErrorIf(body.blocked && db.prepare(`SELECT 1 FROM service_bookings WHERE provider_id=? AND date=?
          AND status IN ('pending','awaiting_payment','confirmed')`).get(user.id, body.date),
        409, 'لا يمكن إغلاق يوم عليه حجز قائم.', 'date_in_use');
        if (body.blocked) db.prepare('INSERT OR IGNORE INTO provider_unavailable_dates(provider_id,date) VALUES(?,?)').run(user.id, body.date);
        else db.prepare('DELETE FROM provider_unavailable_dates WHERE provider_id=? AND date=?').run(user.id, body.date);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/provider/portfolio') {
      requireRole(user, ['provider']);
      const settings = loadPlatformSettings(db);
      const maxImages = Number(settings.max_provider_portfolio_images || 12);
      const maxBytes = Number(settings.max_provider_upload_mb || 10) * 1024 * 1024;
      const body = await readJson(req, Math.ceil(maxBytes * 1.5) + 32 * 1024);
      const parsed = typeof body.data_url === 'string'
        ? body.data_url.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/)
        : null;
      httpErrorIf(!parsed, 400, 'اختر صورة JPEG أو PNG أو WebP صالحة.', 'invalid_image');
      const content = Buffer.from(parsed[2], 'base64');
      httpErrorIf(!content.length || content.length > maxBytes, 413, `يجب ألا يتجاوز حجم الصورة ${settings.max_provider_upload_mb} ميغابايت.`, 'image_too_large');
      const mimeExtension = { jpeg: 'jpg', png: 'png', webp: 'webp' }[parsed[1]];
      const signatures = {
        jpg: content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff,
        png: content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
        webp: content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP',
      };
      httpErrorIf(!signatures[mimeExtension], 400, 'محتوى الصورة لا يطابق نوع الملف.', 'invalid_image');
      const count = db.prepare("SELECT COUNT(*) AS n FROM provider_portfolio_media WHERE provider_id=? AND status!='rejected'").get(user.id).n;
      httpErrorIf(count >= maxImages, 400, `الحد الأقصى هو ${maxImages} صور أعمال.`, 'portfolio_limit');
      const serviceId = typeof body.service_id === 'string' && body.service_id
        ? body.service_id : null;
      if (serviceId) {
        httpErrorIf(!db.prepare('SELECT 1 FROM provider_services WHERE id=? AND provider_id=?').get(serviceId, user.id),
          400, 'الخدمة غير موجودة ضمن حسابك.', 'invalid_service');
      }
      await mkdir(uploadsDirectory, { recursive: true, mode: 0o700 });
      const filename = `${randomBytes(20).toString('hex')}.${mimeExtension}`;
      await writeFile(path.join(uploadsDirectory, filename), content, { flag: 'wx', mode: 0o600 });
      const id = randomId();
      const safeName = validateText(path.basename(String(body.name || '').replaceAll('\\', '/')), 'اسم الصورة', { max: 120 });
      db.prepare(`INSERT INTO provider_portfolio_media(id,provider_id,service_id,name,path,mime_type,size,status,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`)
        .run(id, user.id, serviceId, safeName, `/media/${filename}`, `image/${parsed[1]}`, content.length, 'pending', getNow().toISOString());
      saveAudit(db, user.id, 'رفع صورة أعمال بانتظار موافقة الإدارة');
      return jsonResponse(res, 201, { id, status: 'pending' });
    }

    const providerPortfolioDeleteMatch = pathname.match(/^\/api\/provider\/portfolio\/([A-Za-z0-9_-]+)$/);
    if (method === 'DELETE' && providerPortfolioDeleteMatch) {
      requireRole(user, ['provider']);
      const item = db.prepare('SELECT * FROM provider_portfolio_media WHERE id=? AND provider_id=?').get(providerPortfolioDeleteMatch[1], user.id);
      httpErrorIf(!item, 404, 'الصورة غير موجودة.', 'not_found');
      db.prepare('DELETE FROM provider_portfolio_media WHERE id=?').run(item.id);
      saveAudit(db, user.id, 'حذف صورة أعمال');
      return jsonResponse(res, 200, { ok: true });
    }

    const adminPortfolioReviewMatch = pathname.match(/^\/api\/admin\/provider-portfolio\/([A-Za-z0-9_-]+)\/(approve|reject)$/);
    if (method === 'POST' && adminPortfolioReviewMatch) {
      requireRole(user, ['admin']);
      const [, id, action] = adminPortfolioReviewMatch;
      const body = await readJson(req);
      const item = db.prepare('SELECT * FROM provider_portfolio_media WHERE id=?').get(id);
      httpErrorIf(!item, 404, 'الصورة غير موجودة.', 'not_found');
      if (action === 'reject') {
        const reason = validateText(body.reason ?? '', 'سبب الرفض', { min: 3, max: 500 });
        db.prepare("UPDATE provider_portfolio_media SET status='rejected',rejection_reason=?,reviewed_at=? WHERE id=?")
          .run(reason, getNow().toISOString(), id);
      } else {
        db.prepare("UPDATE provider_portfolio_media SET status='approved',rejection_reason='',reviewed_at=? WHERE id=?")
          .run(getNow().toISOString(), id);
      }
      createNotification(db, item.provider_id, action === 'approve' ? 'اعتمدت الإدارة صورة من أعمالك' : 'رفضت الإدارة صورة من أعمالك', action === 'approve' ? item.name : body.reason,
          '', action === 'approve' ? {} : { email: true, whatsapp: true });
      saveAudit(db, user.id, `${action === 'approve' ? 'اعتماد' : 'رفض'} صورة أعمال مقدم خدمة`);
      return jsonResponse(res, 200, { ok: true });
    }

    const adminReviewMatch = pathname.match(/^\/api\/admin\/service-reviews\/([A-Za-z0-9_-]+)\/(approve|reject)$/);
    if (method === 'POST' && adminReviewMatch) {
      requireRole(user, ['admin']);
      const [, bookingId, action] = adminReviewMatch;
      const body = await readJson(req);
      const review = db.prepare('SELECT * FROM service_reviews WHERE booking_id=?').get(bookingId);
      httpErrorIf(!review, 404, 'التقييم غير موجود.', 'not_found');
      if (action === 'reject') {
        const reason = validateText(body.reason ?? '', 'سبب الرفض', { min: 3, max: 500 });
        db.prepare("UPDATE service_reviews SET status='rejected',rejection_reason=? WHERE booking_id=?").run(reason, bookingId);
      } else {
        db.prepare("UPDATE service_reviews SET status='approved',rejection_reason='' WHERE booking_id=?").run(bookingId);
      }
      saveAudit(db, user.id, `${action === 'approve' ? 'اعتماد' : 'رفض'} تقييم خدمة`);
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/service-availability') {
      requireRole(user, ['customer']);
      const range = validateCustomerSearchRange(
        url.searchParams.get('from') || '',
        url.searchParams.get('to') || '',
        todayInTimeZone('Asia/Muscat'),
      );
      let unavailableProviderIds = db.prepare(`SELECT provider_id,COUNT(*) AS unavailable_days FROM (
        SELECT provider_id,date FROM provider_unavailable_dates WHERE date>=? AND date<=?
        UNION
        SELECT provider_id,date FROM service_bookings WHERE date>=? AND date<=?
          AND status IN ('pending','awaiting_payment','confirmed')
      ) GROUP BY provider_id`).all(range.start, range.end, range.start, range.end)
        .filter((row) => row.unavailable_days >= range.days)
        .map((row) => row.provider_id);
      if (user.is_guest) {
        const visibleProviders = new Set(db.prepare(`SELECT DISTINCT s.provider_id FROM provider_services s
          JOIN users u ON u.id=s.provider_id
          JOIN provider_commissions c ON c.provider_id=s.provider_id
          JOIN provider_categories pc ON pc.user_id=s.provider_id AND pc.category=s.category
          WHERE s.active=1 AND u.active=1`).all().map((row) => row.provider_id));
        unavailableProviderIds = unavailableProviderIds.filter((id) => visibleProviders.has(id));
      }
      return jsonResponse(res, 200, { unavailableProviderIds });
    }

    const serviceAvailability = pathname.match(/^\/api\/services\/([A-Za-z0-9_-]+)\/availability$/);
    if (method === 'GET' && serviceAvailability) {
      requireRole(user, ['customer']);
      const date = url.searchParams.get('date');
      httpErrorIf(!date || !isIsoDate(date), 400, 'اختر تاريخًا صالحًا.', 'invalid_date');
      const service = db.prepare(`SELECT s.* FROM provider_services s JOIN users u ON u.id=s.provider_id
        JOIN provider_commissions c ON c.provider_id=s.provider_id
        JOIN provider_categories pc ON pc.user_id=s.provider_id AND pc.category=s.category
        WHERE s.id=? AND s.active=1 AND u.active=1`).get(serviceAvailability[1]);
      httpErrorIf(!service, 404, 'الخدمة غير متاحة.', 'not_found');
      const unavailable = `${date}T${service.start}:00` <= localDateTime('Asia/Muscat', getNow())
        || Boolean(db.prepare('SELECT 1 FROM provider_unavailable_dates WHERE provider_id=? AND date=?').get(service.provider_id, date))
        || Boolean(db.prepare(`SELECT 1 FROM service_bookings WHERE provider_id=? AND date=?
          AND status IN ('pending','awaiting_payment','confirmed')`).get(service.provider_id, date));
      return jsonResponse(res, 200, { available: !unavailable });
    }

    if (method === 'POST' && pathname === '/api/service-bookings') {
      requireRole(user, ['customer']);
      httpErrorIf(!settings.service_booking_enabled, 403, 'حجز الخدمات متوقف حاليًا.', 'service_booking_disabled');
      httpErrorIf(isDemoAccount(user.id), 403, 'سجّل الدخول أو أنشئ حسابًا قبل إجراء الحجز.', 'registration_required');
      httpErrorIf(!platformCollects, 409, 'حجز الخدمات غير متاح مع مزود الدفع الحالي.', 'simulation_only');
      const body = await readJson(req);
      httpErrorIf(typeof body.service_id !== 'string' || typeof body.date !== 'string' || !isIsoDate(body.date)
        || (body.venue_booking_id !== undefined && typeof body.venue_booking_id !== 'string'),
        400, 'اختر خدمة وتاريخًا صالحين.', 'invalid_input');
      let id;
      dbTransaction(db, () => {
        const service = db.prepare(`SELECT s.*,ct.commission_rate AS category_commission_rate FROM provider_services s JOIN users u ON u.id=s.provider_id
          JOIN provider_categories pc ON pc.user_id=s.provider_id AND pc.category=s.category
          JOIN provider_category_types ct ON ct.key=s.category
          JOIN provider_commissions c ON c.provider_id=s.provider_id
          WHERE s.id=? AND s.active=1 AND u.active=1`).get(body.service_id);
        httpErrorIf(!service, 404, 'الخدمة غير متاحة.', 'not_found');
        httpErrorIf(service.provider_id === user.id, 403, 'لا يمكنك حجز خدمتك الخاصة.', 'own_service');
        const cancellationDays = effectiveCancellationDays(service.cancellation_policy, service.cancellation_days, settings);
        httpErrorIf(!settings.allow_cancellations && body.cancellation_allowed !== false, 409, 'الإلغاء غير متاح لهذا الحجز. حدّث الصفحة وراجع الشروط.', 'cancellation_policy_changed');
        httpErrorIf(settings.allow_cancellations && body.cancellation_allowed === false, 409, 'تغيرت شروط الإلغاء. حدّث الصفحة وراجعها.', 'cancellation_policy_changed');
        httpErrorIf(body.service_name !== service.name || body.description !== service.description || body.vehicle_type !== service.vehicle_type
          || body.decoration_package !== service.decoration_package
          || body.price !== service.price || body.start !== service.start || body.end !== service.end
          || body.cancellation_policy !== service.cancellation_policy || body.cancellation_days !== cancellationDays,
        409, 'تغيرت تفاصيل الخدمة. حدّث الصفحة وراجعها.', 'service_changed');
        httpErrorIf(`${body.date}T${service.start}:00` <= localDateTime('Asia/Muscat', getNow()), 400, 'اختر وقتًا مستقبليًا.', 'invalid_date');
        if (body.venue_booking_id) {
          const venueBooking = db.prepare("SELECT date FROM bookings WHERE id=? AND customer_id=? AND status IN ('pending','awaiting_payment','confirmed')").get(body.venue_booking_id, user.id);
          httpErrorIf(!venueBooking || venueBooking.date !== body.date, 400, 'اختر حجز قاعة يخصك في نفس التاريخ.', 'invalid_venue_booking');
        }
        httpErrorIf(db.prepare('SELECT 1 FROM provider_unavailable_dates WHERE provider_id=? AND date=?').get(service.provider_id, body.date)
          || db.prepare("SELECT 1 FROM service_bookings WHERE provider_id=? AND date=? AND status IN ('pending','awaiting_payment','confirmed')").get(service.provider_id, body.date),
        409, 'مقدم الخدمة غير متاح في هذا اليوم.', 'date_unavailable');
        id = insertServiceBooking({ service, customerId: user.id, date: body.date, venueBookingId: body.venue_booking_id, settings });
      });
      return jsonResponse(res, 201, { id, status: settings.auto_approve_bookings ? 'awaiting_payment' : 'pending' });
    }

    const servicePaymentMatch = pathname.match(/^\/api\/service-bookings\/([A-Za-z0-9_-]+)\/(thawani-checkout|thawani-verify|refund)$/);
    if (method === 'POST' && servicePaymentMatch) {
      const [, id, action] = servicePaymentMatch;
      const body = await readJson(req);
      const booking = db.prepare('SELECT * FROM service_bookings WHERE id=?').get(id);
      httpErrorIf(!booking, 404, 'حجز الخدمة غير موجود.', 'not_found');
      if (action === 'refund') {
        requireRole(user, ['admin']);
        const reason = validateText(body.reason, 'سبب الاسترداد', { min: 5, max: 250 });
        httpErrorIf(booking.payment_status !== 'paid' || (booking.status === 'cancelled' && booking.refund_status !== 'due'),
          409, 'لا يوجد مبلغ قابل للاسترداد لهذا الحجز.', 'refund_not_allowed');
        httpErrorIf(booking.refund_status === 'recorded', 409, 'سبق استرداد هذه الدفعة.', 'refund_not_allowed');
        // Granted after an objection: part of the price goes back and the booking stays confirmed.
        const granted = booking.status === 'confirmed' && booking.refund_status === 'due';
        const paid = cards.paidSession(id);
        if (paid) return jsonResponse(res, 200, await cards.refund(paid.session_id, { ...(granted ? { amount: booking.refund_amount } : {}), reason, actorId: user.id, reference: body.reference }));
        if (booking.transfer_to === 'platform') {
          // Paid into the platform's account: the admin sends it back by transfer and records its reference.
          const reference = validateText(body.reference, 'مرجع التحويل', { min: 2, max: 100 });
          const amount = booking.refund_status === 'due' ? Number(booking.refund_amount) : Number(booking.price);
          dbTransaction(db, () => {
            if (granted || booking.status === 'cancelled') {
              db.prepare("UPDATE service_bookings SET refund_status='recorded',refund_reference=?,updated_at=? WHERE id=?").run(reference, getNow().toISOString(), id);
            } else {
              db.prepare(`UPDATE service_bookings SET status='cancelled',payment_status='refunded',refund_amount=price,refund_status='recorded',refund_reference=?,
                dispute_status=CASE WHEN dispute_status='open' THEN 'resolved' ELSE dispute_status END,cancellation_reason=?,updated_at=? WHERE id=?`)
                .run(reference, reason, getNow().toISOString(), id);
              createNotification(db, booking.provider_id, 'ألغت الإدارة حجز خدمة', `${booking.service_name} · ${booking.date} · ${reason}`, '', { email: true, whatsapp: true });
            }
            createNotification(db, booking.customer_id, 'حوّلنا المبلغ المسترد إلى حسابك البنكي', `${booking.service_name} · ${amount} OMR · المرجع ${reference}`, 'notify_customer_status', { email: true, whatsapp: true });
            saveAudit(db, user.id, `استرداد حجز الخدمة ${id} بتحويل بنكي: ${amount} OMR · ${reference}`);
          });
          return jsonResponse(res, 200, { status: 'recorded' });
        }
        if (granted) {
          db.prepare("UPDATE service_bookings SET refund_status='recorded',updated_at=? WHERE id=?").run(getNow().toISOString(), id);
          createNotification(db, booking.customer_id, 'سُجل إرجاع تجريبي', `${booking.service_name} · ${booking.refund_amount} OMR · لا تحويل حقيقي`, 'notify_customer_status');
          saveAudit(db, user.id, `تسجيل إرجاع تجريبي لحجز الخدمة ${id}: ${booking.refund_amount} OMR`);
          return jsonResponse(res, 200, { status: 'recorded' });
        }
        db.prepare(`UPDATE service_bookings SET status='cancelled',payment_status='refunded',refund_amount=price,
          dispute_status=CASE WHEN dispute_status='open' THEN 'resolved' ELSE dispute_status END,cancellation_reason=?,updated_at=? WHERE id=?`)
          .run(reason, getNow().toISOString(), id);
        createNotification(db, booking.customer_id, 'تم تسجيل استرداد الحجز', `${booking.service_name} · ${reason}`, 'notify_customer_status', { email: true, whatsapp: true });
        createNotification(db, booking.provider_id, 'ألغت الإدارة حجز خدمة', `${booking.service_name} · ${booking.date} · ${reason}`, '', { email: true, whatsapp: true });
        saveAudit(db, user.id, `استرداد حجز الخدمة ${id}: ${reason}`);
        return jsonResponse(res, 200, { status: 'recorded' });
      }
      requireRole(user, ['customer']);
      httpErrorIf(booking.customer_id !== user.id, 403, 'هذا الحجز لا يخصك.', 'forbidden');
      if (action === 'thawani-verify') return jsonResponse(res, 200, { paid: await cards.verify('service', id) });
      httpErrorIf(!settings[thawaniSetting], 409, 'الدفع بالبطاقة غير مفعّل.', 'thawani_disabled');
      httpErrorIf(booking.status !== 'awaiting_payment' || booking.payment_review_status === 'pending_review'
        || `${booking.date}T${booking.start}:00` <= localDateTime('Asia/Muscat', getNow()),
      409, 'لا يمكن دفع هذا الحجز الآن.', 'invalid_booking_state');
      return jsonResponse(res, 200, await cards.start({ kind: 'service', id, total: booking.price, currency: 'OMR', customer: customerContact(user.id) }, publicOrigin(req.headers.host)));
    }

    const serviceBookingMatch = pathname.match(/^\/api\/service-bookings\/([A-Za-z0-9_-]+)\/(approve|reject|pay|cancel|review|dispute|resolve-dispute|verify-payment|reject-payment)$/);
    if (method === 'POST' && serviceBookingMatch) {
      const [, id, action] = serviceBookingMatch;
      // A bank transfer carries its receipt picture in the body, as base64 (a third larger than the file).
      const body = await readJson(req, action === 'pay' ? Math.ceil(MAX_RECEIPT_BYTES * 1.4) + 32 * 1024 : MAX_JSON_BYTES);
      if (action === 'pay' && body.payment_method === 'bank_transfer') {
        requireRole(user, ['customer']);
        const before = db.prepare('SELECT * FROM service_bookings WHERE id=?').get(id);
        httpErrorIf(!before, 404, 'حجز الخدمة غير موجود.', 'not_found');
        httpErrorIf(before.customer_id !== user.id, 403, 'هذا الحجز لا يخصك.', 'forbidden');
        const payable = (row) => row.status === 'awaiting_payment' && row.payment_status === 'unpaid' && row.payment_review_status !== 'pending_review'
          && `${row.date}T${row.start}:00` > localDateTime('Asia/Muscat', getNow());
        httpErrorIf(!payable(before), 409, 'لا يمكن دفع هذا الحجز الآن.', 'invalid_booking_state');
        httpErrorIf(!platformTransferAccount(), 409, noTransferAccount, 'bank_details_missing');
        const receiptPath = await saveTransferReceipt(body.receipt_data_url);
        dbTransaction(db, () => {
          const current = db.prepare('SELECT * FROM service_bookings WHERE id=?').get(id);
          httpErrorIf(!payable(current), 409, 'لا يمكن دفع هذا الحجز الآن.', 'invalid_booking_state');
          db.prepare(`UPDATE service_bookings SET payment_method='bank_transfer',payment_receipt=?,payment_review_status='pending_review',payment_review_reason='',
            transfer_to='platform',updated_at=? WHERE id=?`).run(receiptPath, getNow().toISOString(), id);
          db.prepare('INSERT OR IGNORE INTO booking_receipts(path,booking_id,created_at) VALUES(?,?,?)').run(receiptPath, id, getNow().toISOString());
          notifyAdmins(db, 'إيصال تحويل ينتظر المراجعة', `${current.service_name} · ${id} · ${current.price} OMR`, '', { email: true });
          saveAudit(db, user.id, `رفع إيصال تحويل لحجز الخدمة ${id}`);
        });
        return jsonResponse(res, 200, { ok: true });
      }
      dbTransaction(db, () => {
        const booking = db.prepare('SELECT * FROM service_bookings WHERE id=?').get(id);
        httpErrorIf(!booking, 404, 'حجز الخدمة غير موجود.', 'not_found');
        const localNow = localDateTime('Asia/Muscat', getNow());
        if (action === 'approve' || action === 'reject') {
          requireRole(user, ['provider']);
          httpErrorIf(booking.provider_id !== user.id, 403, 'هذا الحجز لا يخصك.', 'forbidden');
          httpErrorIf(booking.status !== 'pending' || `${booking.date}T${booking.start}:00` <= localNow,
            409, 'لا يمكن اتخاذ قرار لهذا الطلب الآن.', 'invalid_booking_state');
          db.prepare('UPDATE service_bookings SET status=?,deadline=?,updated_at=? WHERE id=?')
            .run(action === 'approve' ? 'awaiting_payment' : 'rejected', action === 'approve' ? lifecycle.paymentDeadline() : '', getNow().toISOString(), id);
          createNotification(db, booking.customer_id, action === 'approve' ? 'قُبل طلب الخدمة' : 'رُفض طلب الخدمة',
            action === 'approve' ? `${booking.service_name} · أتمم الدفع خلال ${settings.payment_hours} ساعة` : booking.service_name, 'notify_customer_status', { email: true, whatsapp: true });
        } else if (action === 'verify-payment' || action === 'reject-payment') {
          requireRole(user, ['admin']);
          httpErrorIf(booking.payment_method !== 'bank_transfer' || booking.payment_review_status !== 'pending_review' || booking.status !== 'awaiting_payment',
            409, 'لا يوجد إيصال تحويل ينتظر المراجعة.', 'receipt_not_pending');
          if (action === 'verify-payment') {
            confirmServicePayment(id, `${livePayments ? 'BT' : 'TST'}-${randomBytes(6).toString('hex').toUpperCase()}`, user.id);
            db.prepare("UPDATE service_bookings SET payment_review_status='approved',payment_review_reason='' WHERE id=?").run(id);
          } else {
            const reason = validateText(body.reason, 'سبب رفض الإيصال', { min: 5, max: 500 });
            db.prepare(`UPDATE service_bookings SET payment_review_status='rejected',payment_review_reason=?,deadline=?,updated_at=? WHERE id=?`)
              .run(reason, lifecycle.paymentDeadline(), getNow().toISOString(), id);
            createNotification(db, booking.customer_id, 'يرجى إعادة رفع إيصال التحويل', `${booking.service_name} · ${reason} · المهلة ${settings.payment_hours} ساعة`, 'notify_customer_status', { email: true, whatsapp: true });
          }
        } else if (action === 'pay') {
          requireRole(user, ['customer']);
          httpErrorIf(booking.customer_id !== user.id, 403, 'هذا الحجز لا يخصك.', 'forbidden');
          httpErrorIf(booking.payment_review_status === 'pending_review', 409, 'إيصال التحويل قيد مراجعة الإدارة.', 'receipt_pending');
          httpErrorIf(livePayments || settings[thawaniSetting], 409, 'الدفع بالبطاقة يتم عبر صفحة الدفع الآمنة. حدّث الصفحة وحاول مجددًا.', 'use_thawani');
          httpErrorIf(!(payment instanceof TestPaymentProvider), 409, 'الدفع التجريبي غير متاح.', 'simulation_only');
          httpErrorIf(booking.status !== 'awaiting_payment' || `${booking.date}T${booking.start}:00` <= localNow,
            409, 'لا يمكن دفع هذا الحجز الآن.', 'invalid_booking_state');
          const result = payment.confirm({ bookingId: id, amount: booking.price, currency: 'OMR', paymentMethod: 'bank_card' });
          httpErrorIf(result.status !== 'paid', 502, 'تعذر الدفع التجريبي.', 'payment_failed');
          confirmServicePayment(id, result.reference, user.id);
        } else if (action === 'cancel') {
          requireRole(user, ['customer']);
          httpErrorIf(booking.customer_id !== user.id, 403, 'هذا الحجز لا يخصك.', 'forbidden');
          httpErrorIf(!booking.cancellation_allowed, 409, 'الإلغاء غير متاح وفق الشروط التي عُرضت عند الحجز.', 'cancellation_disabled');
          httpErrorIf(!['pending', 'awaiting_payment', 'confirmed'].includes(booking.status)
            || `${booking.date}T${booking.start}:00` <= localNow,
          409, 'لا يمكن إلغاء هذا الحجز الآن.', 'invalid_booking_state');
          httpErrorIf(cards.refundInProgress(id), 409, 'يجري إرجاع مبلغ هذا الحجز عبر بوابة الدفع.', 'refund_in_progress');
          httpErrorIf(booking.payment_review_status === 'pending_review', 409, 'إيصال تحويلك قيد مراجعة الإدارة؛ يمكنك الإلغاء بعد قرارها.', 'receipt_pending');
          const days = (Date.parse(`${booking.date}T00:00:00Z`) - Date.parse(`${localNow.slice(0, 10)}T00:00:00Z`)) / 86400000;
          const refund = booking.payment_status === 'paid' && booking.cancellation_policy === 'deadline' && days >= booking.cancellation_days
            ? booking.price : 0;
          // Money collected by Thawani stays "paid" until an administrator returns it.
          const due = Boolean(refund && (cards.paidSession(id) || booking.transfer_to === 'platform'));
          db.prepare("UPDATE service_bookings SET status='cancelled',payment_status=?,refund_amount=?,refund_status=?,updated_at=? WHERE id=?")
            .run(refund && !due ? 'refunded' : booking.payment_status, refund, due ? 'due' : '', getNow().toISOString(), id);
          if (due) {
            notifyAdmins(db, 'حجز خدمة ملغي بانتظار إرجاع المبلغ', `${booking.service_name} · ${booking.date} · ${refund} OMR`, '', { email: true });
            createNotification(db, booking.customer_id, 'سُجل طلب استرداد مبلغك', `${booking.service_name} · ${refund} OMR · بانتظار الإدارة`, 'notify_customer_status');
          }
          createNotification(db, booking.provider_id, 'أُلغي حجز خدمة', `${booking.service_name} · ${booking.date}`, '', { email: true, whatsapp: true });
        } else if (action === 'dispute') {
          openDispute(user, 'service_bookings', booking, 'Asia/Muscat', booking.provider_id, `${booking.service_name} · ${booking.date}`, body.reason);
        } else if (action === 'resolve-dispute') {
          const amount = resolveDispute(user, 'service_bookings', booking, booking.price, 'OMR', booking.provider_id, `${booking.service_name} · ${booking.date}`, body);
          if (amount > 0) {
            httpErrorIf(cards.refundInProgress(id), 409, 'يجري إرجاع مبلغ هذا الحجز عبر بوابة الدفع.', 'refund_in_progress');
            db.prepare("UPDATE service_bookings SET refund_amount=?,refund_status='due' WHERE id=?").run(amount, id);
          }
        } else {
          requireRole(user, ['customer']);
          httpErrorIf(booking.customer_id !== user.id || booking.status !== 'confirmed' || booking.payment_status !== 'paid',
            403, 'لا يمكنك تقييم هذا الحجز.', 'review_not_allowed');
          httpErrorIf(!bookingHasEnded(booking, 'Asia/Muscat', getNow()), 409, 'لا يمكن تقييم الخدمة قبل انتهائها.', 'review_too_early');
          const deadline = new Date(Date.parse(`${booking.date}T00:00:00Z`) + 5 * 86400000).toISOString().slice(0, 10);
          httpErrorIf(localNow >= `${deadline}T${booking.end}:00`, 409, 'انتهت مهلة التقييم بعد خمسة أيام.', 'review_expired');
          // Scored on the service aspects shown now; an app from before they existed sends one overall star.
          const scored = body.criteria === undefined ? null
            : scoreReview(db, 'service', body.criteria, (status, message, code) => { throw new HttpError(status, message, code); });
          const rating = scored ? scored.rating : body.rating;
          httpErrorIf(!Number.isInteger(rating) || rating < 1 || rating > 5, 400, 'اختر تقييمًا من نجمة إلى خمس نجوم.', 'invalid_rating');
          const message = validateText(body.message ?? '', 'التعليق', { min: 0, max: 500 });
          httpErrorIf(db.prepare('SELECT 1 FROM service_reviews WHERE booking_id=?').get(id), 409, 'سبق تقييم هذا الحجز.', 'duplicate_review');
          db.prepare('INSERT INTO service_reviews(booking_id,rating,criteria,message,status,rejection_reason,created_at) VALUES(?,?,?,?,?,?,?)')
            .run(id, rating, JSON.stringify(scored?.criteria || {}), message, 'pending', '', getNow().toISOString());
          createNotification(db, booking.provider_id, 'أُرسل تقييم لخدمتك بانتظار الاعتماد', booking.service_name);
        }
        saveAudit(db, user.id, `حجز خدمة ${id}: ${action}`);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    const adminProviderMatch = pathname.match(/^\/api\/admin\/providers\/([A-Za-z0-9_-]+)$/);
    if (method === 'PATCH' && adminProviderMatch) {
      requireRole(user, ['admin']);
      const target = db.prepare(`SELECT u.* FROM users u WHERE u.id=? AND ${PROVIDER_ACCOUNT}`).get(adminProviderMatch[1]);
      httpErrorIf(!target, 404, 'مقدم الخدمات غير موجود.', 'not_found');
      const body = await readJson(req);
      dbTransaction(db, () => {
        if (Object.prototype.hasOwnProperty.call(body, 'categories')) {
          httpErrorIf(!Array.isArray(body.categories) || body.categories.length > PROVIDER_CATEGORIES.size
            || body.categories.some((category) => !PROVIDER_CATEGORIES.has(category))
            || new Set(body.categories).size !== body.categories.length,
            400, 'اختر أنواع خدمات صالحة دون تكرار.', 'invalid_provider_categories');
          db.prepare('DELETE FROM provider_categories WHERE user_id=?').run(target.id);
          const insert = db.prepare('INSERT INTO provider_categories(user_id,category) VALUES(?,?)');
          for (const category of body.categories) insert.run(target.id, category);
        }
        if (Object.prototype.hasOwnProperty.call(body, 'rate')) {
          httpErrorIf(typeof body.rate !== 'number' || !Number.isFinite(body.rate) || body.rate < 0 || body.rate > 100,
            400, 'أدخل نسبة عمولة بين صفر و100.', 'invalid_commission');
          db.prepare(`INSERT INTO provider_commissions(provider_id,rate) VALUES(?,?)
            ON CONFLICT(provider_id) DO UPDATE SET rate=excluded.rate`).run(target.id, body.rate);
          db.prepare(`UPDATE provider_category_types SET commission_rate=?
            WHERE key IN (SELECT category FROM provider_categories WHERE user_id=?)`)
            .run(body.rate, target.id);
        }
        if (body.approved === true) approveProviderCommission(db, target.id);
        if (Object.prototype.hasOwnProperty.call(body, 'active')) {
          httpErrorIf(typeof body.active !== 'boolean', 400, 'حالة مقدم الخدمة غير صالحة.', 'invalid_status');
          db.prepare('UPDATE users SET active=? WHERE id=?').run(body.active ? 1 : 0, target.id);
          if (!body.active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
        }
        saveAudit(db, user.id, `تحديث مقدم الخدمات ${target.email}`);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    const adminProviderServicesMatch = pathname.match(/^\/api\/admin\/providers\/([A-Za-z0-9_-]+)\/services(?:\/([A-Za-z0-9_-]+))?$/);
    if (adminProviderServicesMatch && ['POST', 'PATCH', 'DELETE'].includes(method)) {
      requireRole(user, ['admin']);
      const providerId = adminProviderServicesMatch[1];
      const serviceId = adminProviderServicesMatch[2];
      const provider = db.prepare(`SELECT u.id,u.name,u.email FROM users u WHERE u.id=? AND ${PROVIDER_ACCOUNT}`).get(providerId);
      httpErrorIf(!provider, 404, 'مقدم الخدمات غير موجود.', 'not_found');

      if (method === 'DELETE') {
        httpErrorIf(!serviceId, 400, 'معرّف الخدمة مطلوب.', 'invalid_service');
        const existing = db.prepare('SELECT id,name FROM provider_services WHERE id=? AND provider_id=?').get(serviceId, providerId);
        httpErrorIf(!existing, 404, 'الخدمة غير موجودة.', 'not_found');
        httpErrorIf(db.prepare('SELECT 1 FROM service_bookings WHERE service_id=? LIMIT 1').get(serviceId),
          409, 'على هذه الخدمة حجوزات سابقة، فلا يمكن حذفها. عطّلها لتختفي عن العملاء.', 'service_has_bookings');
        dbTransaction(db, () => {
          db.prepare('DELETE FROM provider_service_edits WHERE service_id=?').run(serviceId);
          db.prepare('DELETE FROM provider_services WHERE id=?').run(serviceId);
          saveAudit(db, user.id, `حذف خدمة مقدم المناسبات ${existing.name}`);
        });
        return jsonResponse(res, 200, { ok: true });
      }

      const body = await readJson(req);
      const existing = serviceId
        ? db.prepare('SELECT * FROM provider_services WHERE id=? AND provider_id=?').get(serviceId, providerId)
        : null;
      httpErrorIf(serviceId && !existing, 404, 'الخدمة غير موجودة.', 'not_found');
      httpErrorIf(method === 'POST' && serviceId, 400, 'معرّف الخدمة غير صالح للإنشاء.', 'invalid_service');

      const category = body.category ?? existing?.category;
      httpErrorIf(!PROVIDER_CATEGORIES.has(category)
        || !db.prepare('SELECT 1 FROM provider_categories WHERE user_id=? AND category=?').get(providerId, category),
      400, 'اختر نوعًا من تخصصات مقدم الخدمة المحددة.', 'invalid_provider_category');
      const name = validateText(body.name ?? existing?.name, 'اسم الخدمة', { min: 2, max: 100 });
      const description = validateText(body.description ?? existing?.description ?? '', 'وصف الخدمة', { min: 0, max: 500 });
      httpErrorIf(category === 'wedding_cars' && !(String(body.vehicle_type ?? existing?.vehicle_type ?? '').trim()
        && String(body.decoration_package ?? existing?.decoration_package ?? '').trim()),
      400, 'أدخل نوع السيارة وباقة الزينة لخدمات السيارات.', 'vehicle_details_required');
      const vehicleType = category === 'wedding_cars'
        ? validateText(body.vehicle_type ?? existing?.vehicle_type ?? '', 'نوع السيارة', { min: 1, max: 100 }) : '';
      const decorationPackage = category === 'wedding_cars'
        ? validateText(body.decoration_package ?? existing?.decoration_package ?? '', 'باقة الزينة', { min: 1, max: 100 }) : '';
      const price = typeof body.price === 'number' ? body.price : existing?.price;
      httpErrorIf(!Number.isFinite(price) || price <= 0 || price > 1000000
        || Math.abs(price * 100 - Math.round(price * 100)) > 1e-6,
      400, 'أدخل سعرًا موجبًا بمنزلتين عشريتين كحد أقصى.', 'invalid_service_price');
      const times = validateVenueTimes(body.start ?? existing?.start, body.end ?? existing?.end);
      const cancellation = validateCancellationPolicy(
        body.cancellation_policy ?? existing?.cancellation_policy,
        body.cancellation_days ?? existing?.cancellation_days,
      );
      const active = typeof body.active === 'boolean' ? body.active : existing ? Boolean(existing.active) : true;
      const id = existing?.id || randomId();
      const now = getNow().toISOString();

      dbTransaction(db, () => {
        if (existing) {
          // What the administrator writes is approved by writing it.
          db.prepare(`UPDATE provider_services SET category=?,name=?,description=?,vehicle_type=?,decoration_package=?,price=?,start=?,end=?,
            cancellation_policy=?,cancellation_days=?,active=?,review_status='approved',review_note='',requested_active=?,updated_at=? WHERE id=? AND provider_id=?`)
            .run(category, name, description, vehicleType, decorationPackage, price, times.start, times.end,
              cancellation.policy, cancellation.days, active ? 1 : 0, active ? 1 : 0, now, id, providerId);
        } else {
          db.prepare(`INSERT INTO provider_services(id,provider_id,category,name,description,vehicle_type,decoration_package,price,start,end,
            cancellation_policy,cancellation_days,active,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .run(id, providerId, category, name, description, vehicleType, decorationPackage, price, times.start, times.end,
              cancellation.policy, cancellation.days, active ? 1 : 0, now, now);
        }
        saveAudit(db, user.id, `${existing ? 'تحديث' : 'إضافة'} خدمة مقدم المناسبات ${name}`);
      });
      return jsonResponse(res, existing ? 200 : 201, {
        service: db.prepare('SELECT * FROM provider_services WHERE id=?').get(id),
      });
    }

    const providerCommissionMatch = pathname.match(/^\/api\/admin\/provider-commissions\/([A-Za-z0-9_-]+)$/);
    if (method === 'PUT' && providerCommissionMatch) {
      requireRole(user, ['admin']);
      const target = db.prepare(`SELECT u.id FROM users u WHERE u.id=? AND u.active=1 AND ${PROVIDER_ACCOUNT}`).get(providerCommissionMatch[1]);
      httpErrorIf(!target, 404, 'مقدم الخدمات غير موجود.', 'not_found');
      const body = await readJson(req);
      httpErrorIf(typeof body.rate !== 'number' || !Number.isFinite(body.rate) || body.rate < 0 || body.rate > 100
        || Math.abs(body.rate * 100 - Math.round(body.rate * 100)) > 1e-6,
      400, 'أدخل نسبة عمولة بين صفر و100.', 'invalid_commission');
      db.prepare(`INSERT INTO provider_commissions(provider_id,rate) VALUES(?,?)
        ON CONFLICT(provider_id) DO UPDATE SET rate=excluded.rate`).run(target.id, body.rate);
      db.prepare(`UPDATE provider_category_types SET commission_rate=?
        WHERE key IN (SELECT category FROM provider_categories WHERE user_id=?)`)
        .run(body.rate, target.id);
      saveAudit(db, user.id, `تحديث عمولة مقدم المناسبات ${target.id}`);
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/account/password') {
      const body = await readJson(req);
      const currentPassword = body.current_password;
      const newPassword = body.new_password;
      httpErrorIf(typeof currentPassword !== 'string' || currentPassword.length < 1 || currentPassword.length > 200,
        400, 'أدخل كلمة المرور الحالية.', 'invalid_current_password');
      validateNewPassword(newPassword, loadPlatformSettings(db).password_min_length,
        { admin: user.role === 'admin', email: user.email, phone: user.phone, name: user.name });
      httpErrorIf(currentPassword === newPassword, 400, 'اختر كلمة مرور جديدة مختلفة عن الحالية.', 'password_unchanged');
      const account = db.prepare('SELECT password_hash FROM users WHERE id=? AND active=1').get(user.id);
      httpErrorIf(!account || !(await passwordMatches(currentPassword, account.password_hash)),
        400, 'كلمة المرور الحالية غير صحيحة.', 'invalid_current_password');
      const passwordHashValue = await passwordHash(newPassword);
      dbTransaction(db, () => {
        db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHashValue, user.id);
        db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, session.token_hash);
        saveAudit(db, user.id, 'تغيير كلمة المرور');
      });
      return jsonResponse(res, 200, { ok: true });
    }

    const adminPasswordResetMatch = pathname.match(/^\/api\/admin\/users\/([A-Za-z0-9_-]+)\/password$/);
    if (method === 'POST' && adminPasswordResetMatch) {
      requireRole(user, ['admin']);
      const target = db.prepare('SELECT id,email,phone,name,role FROM users WHERE id=?').get(adminPasswordResetMatch[1]);
      httpErrorIf(!target, 404, 'الحساب غير موجود.', 'user_not_found');
      httpErrorIf(target.id === user.id, 400, 'استخدم خيار تغيير كلمة المرور لحسابك.', 'cannot_reset_own_password');
      const body = await readJson(req);
      validateNewPassword(body.new_password, loadPlatformSettings(db).password_min_length,
        { admin: target.role === 'admin', email: target.email, phone: target.phone, name: target.name });
      const passwordHashValue = await passwordHash(body.new_password);
      dbTransaction(db, () => {
        db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHashValue, target.id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
        saveAudit(db, user.id, `إعادة تعيين كلمة مرور الحساب ${target.email}`);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    if (pathname === '/api/admin/venue-policy-items' || pathname.startsWith('/api/admin/venue-policy-items/')) {
      requireRole(user, ['admin']);
      const itemId = pathname.split('/')[4] || '';
      const readItem = (body, existing) => {
        const labelAr = validateText(body.label_ar ?? existing?.label_ar, 'نص البند بالعربية', { min: 2, max: 120 });
        const labelEn = validateText(body.label_en ?? existing?.label_en ?? '', 'نص البند بالإنجليزية', { min: 0, max: 120 });
        // The cancellation and date-change items always ask for days: their answers set the deadlines.
        const kind = existing?.system_key ? existing.kind : body.kind ?? existing?.kind;
        httpErrorIf(!['yes_no', 'yes_no_days'].includes(kind), 400, 'نوع البند غير صالح.', 'invalid_policy_kind');
        const position = body.position === undefined ? existing?.position : Number(body.position);
        httpErrorIf(position !== undefined && (!Number.isSafeInteger(position) || position < 0 || position > 1000),
          400, 'ترتيب البند غير صالح.', 'invalid_position');
        httpErrorIf(body.active !== undefined && typeof body.active !== 'boolean', 400, 'حالة البند غير صالحة.', 'invalid_active');
        const active = body.active === undefined ? existing?.active ?? 1 : body.active ? 1 : 0;
        httpErrorIf(existing?.system_key && !active, 400, 'هذا البند مرتبط بالإلغاء أو تغيير الموعد ولا يمكن إيقافه.', 'system_policy_item');
        return { labelAr, labelEn, kind, position, active };
      };
      if (method === 'POST' && !itemId) {
        const item = readItem(await readJson(req));
        const id = `vp-${randomId(10)}`;
        const position = item.position ?? Number(db.prepare('SELECT COALESCE(MAX(position),0)+1 AS n FROM venue_policy_items').get().n);
        const at = getNow().toISOString();
        db.prepare(`INSERT INTO venue_policy_items(id,label_ar,label_en,kind,system_key,position,active,created_at,updated_at)
          VALUES(?,?,?,?,NULL,?,?,?,?)`).run(id, item.labelAr, item.labelEn, item.kind, position, item.active, at, at);
        saveAudit(db, user.id, `إضافة بند سياسة القاعات «${item.labelAr}»`);
        return jsonResponse(res, 201, { id, items: loadVenuePolicyItems(db, { includeInactive: true }) });
      }
      const existing = itemId ? db.prepare('SELECT * FROM venue_policy_items WHERE id=?').get(itemId) : null;
      httpErrorIf(itemId && !existing, 404, 'البند غير موجود.', 'not_found');
      if (method === 'PATCH' && existing) {
        const item = readItem(await readJson(req), existing);
        db.prepare('UPDATE venue_policy_items SET label_ar=?,label_en=?,kind=?,position=?,active=?,updated_at=? WHERE id=?')
          .run(item.labelAr, item.labelEn, item.kind, item.position, item.active, getNow().toISOString(), existing.id);
        saveAudit(db, user.id, `تعديل بند سياسة القاعات «${item.labelAr}»`);
        return jsonResponse(res, 200, { items: loadVenuePolicyItems(db, { includeInactive: true }) });
      }
      if (method === 'DELETE' && existing) {
        httpErrorIf(Boolean(existing.system_key), 400, 'هذا البند مرتبط بالإلغاء أو تغيير الموعد ولا يمكن حذفه؛ يمكنك تعديل نصه فقط.', 'system_policy_item');
        db.prepare('DELETE FROM venue_policy_items WHERE id=?').run(existing.id);
        saveAudit(db, user.id, `حذف بند سياسة القاعات «${existing.label_ar}»`);
        return jsonResponse(res, 200, { items: loadVenuePolicyItems(db, { includeInactive: true }) });
      }
      throw new HttpError(405, 'الطريقة غير مدعومة.', 'method_not_allowed');
    }

    if (method === 'POST' && pathname === '/api/venue-types') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const name = validateText(body.name, 'نوع القاعة', { min: 2, max: 80 });
      const existing = db.prepare('SELECT name,deleted FROM venue_types WHERE name=?').get(name);
      httpErrorIf(existing && !existing.deleted, 409, 'نوع القاعة موجود مسبقًا.', 'venue_type_exists');
      if (existing) {
        const position = db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next_position FROM venue_types').get().next_position;
        db.prepare('UPDATE venue_types SET active=1,deleted=0,position=? WHERE name=?').run(position, existing.name);
      } else {
        const position = db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next_position FROM venue_types').get().next_position;
        db.prepare('INSERT INTO venue_types(name,position,created_at) VALUES(?,?,?)').run(name, position, getNow().toISOString());
      }
      saveAudit(db, user.id, `إضافة نوع قاعة «${name}»`);
      return jsonResponse(res, 201, { name, venueTypes: loadVenueTypes(db) });
    }

    if (method === 'PATCH' && pathname === '/api/venue-types') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const currentName = validateText(body.current_name, 'نوع القاعة', { max: 80 });
      const current = db.prepare('SELECT name,active,deleted FROM venue_types WHERE name=?').get(currentName);
      httpErrorIf(!current || current.deleted, 404, 'نوع القاعة غير موجود.', 'venue_type_not_found');
      httpErrorIf(body.active !== undefined && typeof body.active !== 'boolean',
        400, 'حالة نوع القاعة غير صالحة.', 'invalid_venue_type_status');
      httpErrorIf(body.name === undefined && body.active === undefined,
        400, 'حدد الاسم الجديد أو حالة النوع.', 'empty_venue_type_update');
      const name = body.name === undefined ? current.name : validateText(body.name, 'نوع القاعة', { min: 2, max: 80 });
      const active = body.active === undefined ? Boolean(current.active) : body.active;
      const duplicate = name === current.name
        ? null
        : db.prepare('SELECT 1 FROM venue_types WHERE name=?').get(name);
      httpErrorIf(duplicate, 409, 'اسم نوع القاعة مستخدم مسبقًا.', 'venue_type_exists');
      const renamed = name !== current.name;
      const statusChanged = active !== Boolean(current.active);
      if (current.active && !active) {
        const activeCount = db.prepare('SELECT COUNT(*) AS count FROM venue_types WHERE active=1 AND deleted=0').get().count;
        httpErrorIf(activeCount <= 1, 409, 'يجب إبقاء نوع واحد ظاهر على الأقل.', 'last_active_venue_type');
      }

      if (renamed || statusChanged) {
        dbTransaction(db, () => {
          if (renamed) {
            db.prepare('UPDATE venue_types SET name=? WHERE name=?').run(name, current.name);
            db.prepare('UPDATE venues SET type=? WHERE type=?').run(name, current.name);
            renameVenueTypeInFacilities(db, current.name, name);
          }
          if (statusChanged) db.prepare('UPDATE venue_types SET active=? WHERE name=?').run(active ? 1 : 0, name);
        });
        const action = renamed
          ? `تعديل نوع القاعة «${current.name}» إلى «${name}»`
          : `${active ? 'إظهار' : 'إخفاء'} نوع القاعة «${name}»`;
        saveAudit(db, user.id, action);
      }
      return jsonResponse(res, 200, { venueTypes: loadVenueTypes(db) });
    }

    if (method === 'DELETE' && pathname === '/api/venue-types') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const name = validateText(body.name, 'نوع القاعة', { max: 80 });
      const type = db.prepare('SELECT name,active FROM venue_types WHERE name=? AND deleted=0').get(name);
      httpErrorIf(!type, 404, 'نوع القاعة غير موجود.', 'venue_type_not_found');
      const usageCount = db.prepare('SELECT COUNT(*) AS count FROM venues WHERE type=?').get(type.name).count;
      httpErrorIf(usageCount > 0, 409,
        'لا يمكن حذف نوع مستخدم في قاعات. غيّر أنواع تلك القاعات أولًا أو أخفِ هذا النوع.', 'venue_type_in_use');
      if (type.active) {
        const activeCount = db.prepare('SELECT COUNT(*) AS count FROM venue_types WHERE active=1 AND deleted=0').get().count;
        httpErrorIf(activeCount <= 1, 409, 'يجب إبقاء نوع واحد ظاهر على الأقل.', 'last_active_venue_type');
      }
      db.prepare('UPDATE venue_types SET active=0,deleted=1 WHERE name=?').run(type.name);
      saveAudit(db, user.id, `حذف نوع القاعة «${type.name}»`);
      return jsonResponse(res, 200, { venueTypes: loadVenueTypes(db) });
    }

    if (method === 'POST' && pathname === '/api/payment-gateways') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const name = validateText(body.name, 'اسم بوابة الدفع', { min: 2, max: 80 });
      httpErrorIf(!PAYMENT_GATEWAY_PROVIDERS.has(body.provider),
        400, 'نوع بوابة الدفع غير مدعوم.', 'invalid_payment_gateway_provider');
      httpErrorIf(body.active !== undefined && typeof body.active !== 'boolean',
        400, 'حالة بوابة الدفع غير صالحة.', 'invalid_payment_gateway_status');
      httpErrorIf(db.prepare('SELECT 1 FROM payment_gateways WHERE name=?').get(name),
        409, 'بوابة الدفع موجودة مسبقًا.', 'payment_gateway_exists');
      const id = randomBytes(16).toString('hex');
      const timestamp = getNow().toISOString();
      db.prepare(`INSERT INTO payment_gateways(id,name,provider,active,created_at,updated_at)
        VALUES(?,?,?,?,?,?)`).run(id, name, body.provider, body.active ? 1 : 0, timestamp, timestamp);
      saveAudit(db, user.id, `إضافة بوابة الدفع «${name}»`);
      return jsonResponse(res, 201, { paymentGateways: loadPaymentGateways(db, user) });
    }

    if (method === 'PATCH' && pathname === '/api/payment-gateways') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const id = validateText(body.id, 'بوابة الدفع', { max: 80 });
      const current = db.prepare('SELECT id,name,provider,active FROM payment_gateways WHERE id=?').get(id);
      httpErrorIf(!current, 404, 'بوابة الدفع غير موجودة.', 'payment_gateway_not_found');
      httpErrorIf(body.active !== undefined && typeof body.active !== 'boolean',
        400, 'حالة بوابة الدفع غير صالحة.', 'invalid_payment_gateway_status');
      httpErrorIf(body.name === undefined && body.provider === undefined && body.active === undefined,
        400, 'حدد بيانات بوابة الدفع المطلوب تعديلها.', 'empty_payment_gateway_update');
      const name = body.name === undefined
        ? current.name
        : validateText(body.name, 'اسم بوابة الدفع', { min: 2, max: 80 });
      const provider = body.provider === undefined ? current.provider : body.provider;
      httpErrorIf(!PAYMENT_GATEWAY_PROVIDERS.has(provider),
        400, 'نوع بوابة الدفع غير مدعوم.', 'invalid_payment_gateway_provider');
      const active = body.active === undefined ? Boolean(current.active) : body.active;
      const duplicate = name === current.name
        ? null
        : db.prepare('SELECT 1 FROM payment_gateways WHERE name=? AND id<>?').get(name, id);
      httpErrorIf(duplicate, 409, 'اسم بوابة الدفع مستخدم مسبقًا.', 'payment_gateway_exists');
      if (name !== current.name || provider !== current.provider || active !== Boolean(current.active)) {
        db.prepare(`UPDATE payment_gateways SET name=?,provider=?,active=?,updated_at=? WHERE id=?`)
          .run(name, provider, active ? 1 : 0, getNow().toISOString(), id);
        saveAudit(db, user.id, `تعديل بوابة الدفع «${current.name}»`);
      }
      return jsonResponse(res, 200, { paymentGateways: loadPaymentGateways(db, user) });
    }

    if (method === 'DELETE' && pathname === '/api/payment-gateways') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const id = validateText(body.id, 'بوابة الدفع', { max: 80 });
      const gateway = db.prepare('SELECT name FROM payment_gateways WHERE id=?').get(id);
      httpErrorIf(!gateway, 404, 'بوابة الدفع غير موجودة.', 'payment_gateway_not_found');
      db.prepare('DELETE FROM payment_gateways WHERE id=?').run(id);
      saveAudit(db, user.id, `حذف بوابة الدفع «${gateway.name}»`);
      return jsonResponse(res, 200, { paymentGateways: loadPaymentGateways(db, user) });
    }

    if (method === 'POST' && pathname === '/api/service-payouts') {
      requireRole(user, ['admin']);
      httpErrorIf(!platformCollects, 409, 'تسويات الخدمات غير متاحة مع مزود الدفع الحالي.', 'simulation_only');
      const body = await readJson(req);
      const providerId = validateText(body.provider_id, 'مقدم الخدمة', { max: 80 });
      const reference = validateText(body.reference, 'مرجع التحويل', { min: 2, max: 100 });
      const amount = typeof body.amount === 'number' ? body.amount : NaN;
      httpErrorIf(!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000
        || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6,
      400, 'أدخل مبلغًا موجبًا صالحًا بمنزلتين عشريتين كحد أقصى.', 'invalid_payout_amount');
      const cents = Math.round(amount * 100);
      const payout = dbTransaction(db, () => {
        const provider = db.prepare(`SELECT u.id,u.name FROM users u WHERE u.id=? AND ${PROVIDER_ACCOUNT}`).get(providerId);
        httpErrorIf(!provider, 404, 'مقدم الخدمة غير موجود.', 'payout_provider_not_found');
        httpErrorIf(db.prepare('SELECT 1 FROM service_payouts WHERE provider_id=? AND reference=? COLLATE NOCASE').get(providerId, reference),
          409, 'هذا المرجع مسجل مسبقًا لمقدم الخدمة.', 'duplicate_payout_reference');
        const currentTime = getNow();
        const balance = loadServiceBalances(db, user, currentTime, livePayments).find((item) => item.provider_id === providerId);
        httpErrorIf(!balance || cents > Math.round(balance.remaining * 100),
          409, 'المبلغ يتجاوز الرصيد المتبقي لمقدم الخدمة.', 'payout_amount_exceeds_balance');
        const id = slugId('SERVICE-PAYOUT');
        const transferDate = localDateTime('Asia/Muscat', currentTime).slice(0, 10);
        const createdAt = currentTime.toISOString();
        db.prepare(`INSERT INTO service_payouts(id,provider_id,amount_cents,reference,transfer_date,created_by,created_at)
          VALUES(?,?,?,?,?,?,?)`).run(id, providerId, cents, reference, transferDate, user.id, createdAt);
        saveAudit(db, user.id, `${livePayments ? 'تسجيل تحويل' : 'تسجيل تحويل تجريبي'} لمقدم الخدمة «${provider.name}» بمبلغ ${amount} OMR`);
        if (livePayments) persistNotification(db, providerId, 'سُجل تحويل مستحقاتك', `${amount} OMR · المرجع ${reference}`);
        else persistNotification(db, providerId, 'تحويل تجريبي مسجل', 'سُجل تحويل تجريبي؛ لا توجد تحويلات مالية حقيقية.');
        return { id, provider_id: providerId, provider_name: provider.name, amount: cents / 100, reference, transfer_date: transferDate, created_at: createdAt };
      });
      return jsonResponse(res, 201, { payout });
    }

    // One bank bulk file paid many owners and providers: record all of it, or none of it.
    if (method === 'POST' && pathname === '/api/admin/payout-batch') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const reference = validateText(body.reference, 'مرجع دفعة التحويل', { min: 2, max: 100 });
      const transferDate = String(body.transfer_date || '').trim();
      httpErrorIf(!isIsoDate(transferDate) || transferDate > localDateTime('Asia/Muscat', getNow()).slice(0, 10),
        400, 'تاريخ التحويل غير صالح أو يقع في المستقبل.', 'invalid_transfer_date');
      const items = Array.isArray(body.items) ? body.items : [];
      httpErrorIf(!items.length || items.length > 500, 400, 'اختر من 1 إلى 500 تحويل.', 'invalid_payout_batch');
      const seen = new Set();
      const parsed = items.map((item) => {
        const kind = item?.kind;
        const id = typeof item?.id === 'string' ? item.id : '';
        httpErrorIf(!['venue', 'provider'].includes(kind) || !/^[A-Za-z0-9_-]{1,80}$/.test(id) || seen.has(`${kind}:${id}`),
          400, 'بيانات دفعة التحويل غير صالحة.', 'invalid_payout_batch');
        seen.add(`${kind}:${id}`);
        const amount = item.amount;
        httpErrorIf(typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000
          || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6,
        400, 'أدخل مبلغًا موجبًا صالحًا بمنزلتين عشريتين كحد أقصى.', 'invalid_payout_amount');
        return { kind, id, amount: Math.round(amount * 100) / 100 };
      });
      httpErrorIf(parsed.some((item) => item.kind === 'provider') && !platformCollects,
        409, 'تسويات الخدمات غير متاحة مع مزود الدفع الحالي.', 'simulation_only');
      const result = dbTransaction(db, () => {
        const currentTime = getNow();
        const createdAt = currentTime.toISOString();
        const venueBalances = new Map(loadVenuePayoutBalances(db, user, currentTime, livePayments).map((item) => [item.venue_id, item]));
        const serviceBalances = new Map(loadServiceBalances(db, user, currentTime, livePayments).map((item) => [item.provider_id, item]));
        let total = 0;
        for (const item of parsed) {
          if (item.kind === 'venue') {
            const balance = venueBalances.get(item.id);
            httpErrorIf(!balance, 404, 'القاعة غير موجودة أو لا ترتبط بصاحب قاعة.', 'payout_venue_not_found');
            httpErrorIf(!balance.bank_name || !balance.bank_account_name || !(balance.bank_iban || balance.bank_account_number),
              409, `أكمل بيانات الحساب البنكي لقاعة «${balance.venue}» قبل تسجيل التحويل.`, 'payout_bank_details_missing');
            httpErrorIf(item.amount > balance.remaining + 1e-8, 409, `مبلغ «${balance.venue}» يتجاوز الرصيد المتبقي.`, 'payout_amount_exceeds_balance');
            db.prepare(`INSERT INTO owner_payouts(id,venue_id,owner_id,amount,currency,transfer_date,reference,created_by,created_at)
              VALUES(?,?,?,?,?,?,?,?,?)`).run(slugId('PAYOUT'), item.id, balance.owner_id, item.amount, balance.currency, transferDate, reference, user.id, createdAt);
            createNotification(db, balance.owner_id, 'سُجل تحويل مستحقاتك', `${balance.venue} · ${item.amount} ${balance.currency} · المرجع ${reference}`, 'notify_owner_booking', { email: true, whatsapp: true });
          } else {
            const balance = serviceBalances.get(item.id);
            httpErrorIf(!balance, 404, 'مقدم الخدمة غير موجود.', 'payout_provider_not_found');
            httpErrorIf(db.prepare('SELECT 1 FROM service_payouts WHERE provider_id=? AND reference=? COLLATE NOCASE').get(item.id, reference),
              409, `هذا المرجع مسجل مسبقًا لمقدم الخدمة «${balance.provider_name}».`, 'duplicate_payout_reference');
            httpErrorIf(Math.round(item.amount * 100) > Math.round(balance.remaining * 100),
              409, `مبلغ «${balance.provider_name}» يتجاوز الرصيد المتبقي.`, 'payout_amount_exceeds_balance');
            db.prepare(`INSERT INTO service_payouts(id,provider_id,amount_cents,reference,transfer_date,created_by,created_at)
              VALUES(?,?,?,?,?,?,?)`).run(slugId('SERVICE-PAYOUT'), item.id, Math.round(item.amount * 100), reference, transferDate, user.id, createdAt);
            createNotification(db, item.id, 'سُجل تحويل مستحقاتك', `${item.amount} OMR · المرجع ${reference}`, '', { email: true, whatsapp: true });
          }
          total += item.amount;
        }
        total = Math.round(total * 100) / 100;
        saveAudit(db, user.id, `تسجيل دفعة تحويل ${reference}: ${parsed.length} تحويل بمجموع ${total}`);
        return { count: parsed.length, total };
      });
      return jsonResponse(res, 201, result);
    }

    if (method === 'POST' && pathname === '/api/owner-payouts') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const venueId = validateText(body.venue_id, 'القاعة', { max: 80 });
      const requestedAmount = Number(body.amount);
      httpErrorIf(!Number.isFinite(requestedAmount) || requestedAmount <= 0 || requestedAmount > 1_000_000_000
        || Math.abs(requestedAmount * 100 - Math.round(requestedAmount * 100)) > 1e-6,
      400, 'أدخل مبلغًا موجبًا صالحًا بمنزلتين عشريتين كحد أقصى.', 'invalid_payout_amount');
      const amount = Math.round(requestedAmount * 100) / 100;
      const transferDate = String(body.transfer_date || '').trim();
      httpErrorIf(!isIsoDate(transferDate) || transferDate > todayInTimeZone('Asia/Muscat'),
        400, 'تاريخ التحويل غير صالح أو يقع في المستقبل.', 'invalid_transfer_date');
      const reference = validateText(body.reference, 'مرجع التحويل', { min: 2, max: 100 });
      const venue = db.prepare(`SELECT v.id,v.name,v.owner_id,v.bank_name,v.bank_account_name,v.bank_iban,m.currency_code AS currency
        FROM venues v JOIN markets m ON m.code=v.market_code WHERE v.id=? AND v.owner_id IS NOT NULL`).get(venueId);
      httpErrorIf(!venue, 404, 'القاعة غير موجودة أو لا ترتبط بصاحب قاعة.', 'payout_venue_not_found');
      httpErrorIf(!venue.bank_name || !venue.bank_account_name || !venue.bank_iban,
        409, 'أكمل بيانات الحساب البنكي لصاحب القاعة قبل تسجيل التحويل.', 'payout_bank_details_missing');

      const payout = dbTransaction(db, () => {
        const balance = loadVenuePayoutBalances(db, user, getNow(), livePayments).find((item) => item.venue_id === venue.id);
        httpErrorIf(!balance || amount > balance.remaining + 1e-8,
          409, 'مبلغ التحويل يتجاوز الرصيد المتبقي المستحق لهذه القاعة.', 'payout_amount_exceeds_balance');
        const id = slugId('PAYOUT');
        const createdAt = getNow().toISOString();
        db.prepare(`INSERT INTO owner_payouts(id,venue_id,owner_id,amount,currency,transfer_date,reference,created_by,created_at)
          VALUES(?,?,?,?,?,?,?,?,?)`).run(
          id, venue.id, venue.owner_id, amount, venue.currency, transferDate, reference, user.id, createdAt,
        );
        saveAudit(db, user.id, `تسجيل تحويل مستحقات قاعة «${venue.name}» بمبلغ ${amount} ${venue.currency}`);
        return db.prepare(`SELECT p.id,p.venue_id,p.owner_id,v.name AS venue,u.name AS owner,
            p.amount,p.currency,p.transfer_date,p.reference,p.created_at
          FROM owner_payouts p JOIN venues v ON v.id=p.venue_id JOIN users u ON u.id=p.owner_id WHERE p.id=?`)
          .get(id);
      });
      return jsonResponse(res, 201, { payout: { ...payout, amount: Number(payout.amount) } });
    }

    const legalDocumentMatch = pathname.match(/^\/api\/legal-documents\/([a-z0-9-]{1,40})$/);
    if (method === 'PUT' && legalDocumentMatch) {
      requireRole(user, ['admin']);
      const documentKey = legalDocumentMatch[1];
      httpErrorIf(!db.prepare('SELECT 1 FROM legal_documents WHERE document_key=?').get(documentKey), 404, 'المستند المطلوب غير موجود.', 'not_found');
      const body = await readJson(req);
      httpErrorIf(body.lang !== undefined && !['ar', 'en'].includes(body.lang), 400, 'لغة المستند غير صالحة.', 'invalid_language');
      const english = body.lang === 'en';
      const arabicText = (value) => (english ? value : masculinizeArabic(value));
      httpErrorIf(!Array.isArray(body.sections) || body.sections.length < 1 || body.sections.length > 30,
        400, 'يجب أن يحتوي المستند على بند واحد على الأقل وبحد أقصى 30 بندًا.', 'invalid_legal_document');
      const sections = body.sections.map((section) => {
        httpErrorIf(!section || typeof section !== 'object' || Array.isArray(section),
          400, 'صيغة أحد بنود المستند غير صالحة.', 'invalid_legal_document');
        return {
          heading: arabicText(validateText(section.heading, 'عنوان البند', { max: 160 })),
          body: arabicText(validateText(section.body, 'نص البند', { max: 5000 })),
        };
      });
      httpErrorIf(sections.reduce((length, section) => length + section.heading.length + section.body.length, 0) > 9000,
        400, 'إجمالي نص المستند يتجاوز الحد المسموح.', 'invalid_legal_document');
      const updatedAt = getNow().toISOString();
      if (english) {
        db.prepare(`INSERT INTO legal_documents(document_key,sections,updated_at,updated_by,sections_en,updated_at_en)
          VALUES(?,'[]',?,?,?,?) ON CONFLICT(document_key) DO UPDATE SET
          sections_en=excluded.sections_en,updated_at_en=excluded.updated_at_en,updated_by=excluded.updated_by`)
          .run(documentKey, updatedAt, user.id, JSON.stringify(sections), updatedAt);
      } else {
        db.prepare(`INSERT INTO legal_documents(document_key,sections,updated_at,updated_by)
          VALUES(?,?,?,?) ON CONFLICT(document_key) DO UPDATE SET
          sections=excluded.sections,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
          .run(documentKey, JSON.stringify(sections), updatedAt, user.id);
      }
      saveAudit(db, user.id, `تحديث المستند القانوني «${documentKey}»${english ? ' بالإنجليزية' : ''}`);
      return jsonResponse(res, 200, {
        document: { key: documentKey, lang: english ? 'en' : 'ar', sections, updated_at: updatedAt },
      });
    }

    if (method === 'GET' && pathname === '/api/owner/bookings') {
      requireRole(user, ['owner']);
      const search = (url.searchParams.get('search') || '').trim().toLocaleLowerCase('ar');
      const status = url.searchParams.get('status') || 'all';
      const pageText = url.searchParams.get('page') || '1';
      httpErrorIf(search.length > 120, 400, 'نص البحث طويل جدًا.', 'invalid_search');
      httpErrorIf(!['all', 'action_required', 'pending', 'awaiting_payment', 'confirmed', 'rejected', 'cancelled'].includes(status),
        400, 'حالة الحجز غير صالحة.', 'invalid_status');
      httpErrorIf(!/^[1-9]\d{0,5}$/.test(pageText), 400, 'رقم الصفحة غير صالح.', 'invalid_page');
      const actionRequired = "(b.status='pending' OR (b.payment_method='bank_transfer' AND b.payment_review_status='pending_review' AND b.transfer_to<>'platform') OR (b.status='confirmed' AND b.reschedule_status='pending'))";
      const where = ['v.owner_id=?'];
      const args = [user.id];
      if (status === 'action_required') where.push(actionRequired);
      else if (status !== 'all') { where.push('b.status=?'); args.push(status); }
      if (search) {
        where.push("ons_booking_search(b.id || ' ' || v.name || ' ' || u.name || ' ' || COALESCE(u.email,''), ?)=1");
        args.push(search);
      }
      const from = `FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN users u ON u.id=b.customer_id WHERE ${where.join(' AND ')}`;
      const total = db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args).n;
      const actionCount = db.prepare(`SELECT COUNT(*) AS n FROM bookings b JOIN venues v ON v.id=b.venue_id
        WHERE v.owner_id=? AND ${actionRequired}`).get(user.id).n;
      const pageSize = 50;
      const page = Math.min(Number(pageText), Math.max(1, Math.ceil(total / pageSize)));
      const bookings = db.prepare(`SELECT b.*,u.name AS customer,u.email AS customer_email,v.name AS venue,v.city,v.area,v.owner_id,
          r.rating,r.criteria AS review_criteria,r.message AS review,r.created_at AS reviewed_at
        FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN users u ON u.id=b.customer_id
        LEFT JOIN reviews r ON r.booking_id=b.id WHERE ${where.join(' AND ')}
        ORDER BY b.created_at DESC,b.id DESC LIMIT ? OFFSET ?`)
        .all(...args, pageSize, (page - 1) * pageSize).map((booking) => formatBooking(booking));
      return jsonResponse(res, 200, { bookings, total, actionCount, page, pageSize });
    }

    if (method === 'GET' && pathname === '/api/owner/report') {
      requireRole(user, ['owner']);
      const start = url.searchParams.get('start') || '';
      const end = url.searchParams.get('end') || '';
      const venueId = url.searchParams.get('venue_id') || '';
      const pageText = url.searchParams.get('page') || '1';
      httpErrorIf((start && !isIsoDate(start)) || (end && !isIsoDate(end)) || (start && end && start > end),
        400, 'تحقق من نطاق تواريخ المناسبات.', 'invalid_date_range');
      httpErrorIf(!/^[1-9]\d{0,5}$/.test(pageText), 400, 'رقم الصفحة غير صالح.', 'invalid_page');
      if (venueId) {
        httpErrorIf(!db.prepare('SELECT 1 FROM venues WHERE id=? AND owner_id=?').get(venueId, user.id),
          404, 'القاعة غير موجودة أو لا تتبع حسابك.', 'not_found');
      }
      const where = ['v.owner_id=?'];
      const args = [user.id];
      if (venueId) { where.push('b.venue_id=?'); args.push(venueId); }
      if (start) { where.push('b.date>=?'); args.push(start); }
      if (end) { where.push('b.date<=?'); args.push(end); }
      const from = `FROM bookings b JOIN venues v ON v.id=b.venue_id WHERE ${where.join(' AND ')}`;
      const counts = db.prepare(`SELECT COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN b.status='pending' THEN 1 ELSE 0 END),0) AS pending,
        COALESCE(SUM(CASE WHEN b.status='confirmed' AND b.payment_status='paid' THEN 1 ELSE 0 END),0) AS confirmed_paid
        ${from}`).get(...args);
      // Date-change requests need an answer whatever period the report shows.
      counts.reschedules = db.prepare(`SELECT COUNT(*) AS n FROM bookings b JOIN venues v ON v.id=b.venue_id
        WHERE v.owner_id=? AND b.status='confirmed' AND b.reschedule_status='pending'`).get(user.id).n;
      // A discount the platform funds is paid to the owner, so it counts in the owner's gross.
      const kept = '((b.total-b.rental_refund)*(b.total+b.platform_discount)/b.total)';
      const currencies = db.prepare(`SELECT b.currency,COUNT(*) AS count,SUM(b.total+b.platform_discount) AS gross,
          SUM(${kept}*b.commission_rate/100) AS commission,
          SUM(${kept}*(1-b.commission_rate/100)) AS estimated_net
        ${from} AND b.status='confirmed' AND b.payment_status='paid'
        GROUP BY b.currency ORDER BY b.currency`).all(...args);
      const page = Number(pageText);
      const pageSize = 50;
      const bookings = db.prepare(`SELECT b.*,u.name AS customer,u.email AS customer_email,v.name AS venue,v.city,v.area,v.owner_id,
          r.rating,r.criteria AS review_criteria,r.message AS review,r.created_at AS reviewed_at
        FROM bookings b JOIN venues v ON v.id=b.venue_id JOIN users u ON u.id=b.customer_id
        LEFT JOIN reviews r ON r.booking_id=b.id WHERE ${where.join(' AND ')}
        ORDER BY b.created_at DESC,b.id DESC LIMIT ? OFFSET ?`)
        .all(...args, pageSize, (page - 1) * pageSize).map((booking) => formatBooking(booking));
      return jsonResponse(res, 200, { counts, currencies, bookings, page, pageSize });
    }

    if (method === 'GET' && pathname === '/api/owner/calendar') {
      requireRole(user, ['owner']);
      const month = url.searchParams.get('month') || '';
      httpErrorIf(!/^\d{4}-\d{2}$/.test(month) || !isIsoDate(`${month}-01`), 400, 'اختر شهرًا صالحًا.', 'invalid_month');
      const start = `${month}-01`;
      const end = `${month}-31`;
      const bookings = db.prepare(`SELECT b.*,u.name AS customer,u.email AS customer_email,v.name AS venue,v.city,v.area,v.owner_id,
          r.rating,r.criteria AS review_criteria,r.message AS review,r.created_at AS reviewed_at
        FROM venues v JOIN bookings b ON b.venue_id=v.id JOIN users u ON u.id=b.customer_id
        LEFT JOIN reviews r ON r.booking_id=b.id
        WHERE v.owner_id=? AND b.date>=? AND b.date<=? AND b.status IN ('pending','awaiting_payment','confirmed')
        ORDER BY b.date,b.start,b.id`).all(user.id, start, end).map((booking) => formatBooking(booking));
      const blockedDates = db.prepare(`SELECT d.date,d.reason,d.note,v.id AS venue_id,v.name AS venue
        FROM venues v JOIN venue_unavailable_dates d ON d.venue_id=v.id
        WHERE v.owner_id=? AND d.date>=? AND d.date<=?
        ORDER BY d.date,v.name,v.id`).all(user.id, start, end);
      return jsonResponse(res, 200, { month, bookings, blockedDates });
    }

    if (method === 'GET' && pathname === '/api/availability') {
      requireRole(user, ['customer']);
      const date = url.searchParams.get('date') || '';
      const from = url.searchParams.get('from') || '';
      const to = url.searchParams.get('to') || '';
      let range;
      if (date) {
        httpErrorIf(from || to, 400, 'استخدم تاريخًا واحدًا أو فترة، وليس الاثنين معًا.', 'invalid_date_range');
        httpErrorIf(!isIsoDate(date) || date <= todayInTimeZone('Asia/Muscat'), 400, 'اختر تاريخًا مستقبليًا صالحًا.', 'invalid_date');
        range = { start: date, end: date, days: 1 };
      } else {
        range = validateCustomerSearchRange(from, to, todayInTimeZone('Asia/Muscat'));
      }
      const unavailableDates = db.prepare(`SELECT venue_id,date FROM bookings
        WHERE date>=? AND date<=? AND status IN ('pending','awaiting_payment','confirmed')
        UNION
        SELECT venue_id,reschedule_date FROM bookings WHERE reschedule_status='pending'
          AND reschedule_date>=? AND reschedule_date<=? AND status='confirmed'
        UNION
        SELECT venue_id,date FROM venue_unavailable_dates WHERE date>=? AND date<=?`)
        .all(range.start, range.end, range.start, range.end, range.start, range.end);
      const datesByVenue = new Map();
      for (const row of unavailableDates) {
        if (!datesByVenue.has(row.venue_id)) datesByVenue.set(row.venue_id, new Set());
        datesByVenue.get(row.venue_id).add(row.date);
      }
      let unavailableVenueIds = [...datesByVenue]
        .filter(([, unavailable]) => unavailable.size >= range.days)
        .map(([venueId]) => venueId);
      if (user.is_guest) {
        const visibleVenues = new Set(db.prepare("SELECT id FROM venues WHERE status='active'").all().map((row) => row.id));
        unavailableVenueIds = unavailableVenueIds.filter((id) => visibleVenues.has(id));
      }
      return jsonResponse(res, 200, { unavailableVenueIds });
    }

    const venueAvailabilityMatch = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/availability$/);
    if (method === 'GET' && venueAvailabilityMatch) {
      requireRole(user, ['customer']);
      const venue = findVenue(db, venueAvailabilityMatch[1]);
      httpErrorIf(!venue || venue.status !== 'active', 404, 'القاعة غير متاحة.', 'not_found');
      const date = url.searchParams.get('date') || '';
      if (date) {
        const market = db.prepare('SELECT * FROM markets WHERE code=? AND active=1').get(venue.market_code);
        httpErrorIf(!market || !isIsoDate(date) || date <= todayInTimeZone(market.time_zone),
          400, 'اختر تاريخًا مستقبليًا صالحًا.', 'invalid_date');
        const available = !isVenueDateBlocked(db, venue.id, date)
          && !bookingsConflict(db, venue.id, date, venue.booking_start, venue.booking_end);
        return jsonResponse(res, 200, { venue_id: venue.id, date, available });
      }
      const month = url.searchParams.get('month') || '';
      httpErrorIf(!/^\d{4}-\d{2}$/.test(month) || !isIsoDate(`${month}-01`), 400, 'اختر شهرًا صالحًا.', 'invalid_month');
      const [year, monthNumber] = month.split('-').map(Number);
      const nextMonth = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
      const unavailableDates = new Set(db.prepare(`SELECT DISTINCT date FROM bookings
        WHERE venue_id=? AND date>=? AND date<? AND status IN ('pending','awaiting_payment','confirmed')
        UNION SELECT reschedule_date FROM bookings WHERE venue_id=? AND reschedule_status='pending' AND status='confirmed'
          AND reschedule_date>=? AND reschedule_date<?`)
        .all(venue.id, `${month}-01`, nextMonth, venue.id, `${month}-01`, nextMonth).map((row) => row.date));
      for (const row of db.prepare('SELECT date FROM venue_unavailable_dates WHERE venue_id=? AND date>=? AND date<?')
        .all(venue.id, `${month}-01`, nextMonth)) unavailableDates.add(row.date);
      return jsonResponse(res, 200, { venue_id: venue.id, month, unavailableDates: [...unavailableDates].sort() });
    }

    if (method === 'PATCH' && pathname === '/api/account/profile') {
      requireRole(user, ['customer']);
      const body = await readJson(req);
      const name = validateText(body.name, 'الاسم', { min: 2, max: 80 });
      db.prepare('UPDATE users SET name=? WHERE id=? AND active=1').run(name, user.id);
      saveAudit(db, user.id, 'تحديث المعلومات الشخصية');
      return jsonResponse(res, 200, { user: { ...user, name } });
    }

    const venueCommissionMatch = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/commission$/);
    if (method === 'PATCH' && venueCommissionMatch) {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const rate = Number(body.commission_rate);
      httpErrorIf(!Number.isFinite(rate) || rate < 0 || rate > 100, 400, 'نسبة العمولة يجب أن تكون بين 0 و100.', 'invalid_commission');
      const venue = db.prepare('SELECT id,name FROM venues WHERE id=?').get(venueCommissionMatch[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      db.prepare('UPDATE venues SET commission_rate=?,updated_at=? WHERE id=?')
        .run(rate, getNow().toISOString(), venue.id);
      saveAudit(db, user.id, `تعديل عمولة القاعة «${venue.name}» إلى ${rate}%`);
      return jsonResponse(res, 200, {
        venue: venueFromRow(db.prepare('SELECT * FROM venues WHERE id=?').get(venue.id)),
      });
    }

    if (method === 'POST' && pathname === '/api/account/delete') {
      requireRole(user, ['customer']);
      const body = await readJson(req);
      httpErrorIf(body.confirm !== true, 400, 'أكّد حذف الحساب للمتابعة.', 'confirmation_required');
      httpErrorIf([demoAccounts?.owner, demoAccounts?.provider].includes(user.id), 403, 'لا يمكن حذف حساب التجربة.', 'demo_account');
      const today = localDateTime('Asia/Muscat', getNow()).slice(0, 10);
      httpErrorIf(db.prepare(`SELECT 1 FROM bookings b JOIN venues v ON v.id=b.venue_id
          WHERE v.owner_id=? AND b.date>=? AND b.status IN ('pending','awaiting_payment','confirmed') LIMIT 1`).get(user.id, today)
        || db.prepare(`SELECT 1 FROM service_bookings WHERE provider_id=? AND date>=?
          AND status IN ('pending','awaiting_payment','confirmed') LIMIT 1`).get(user.id, today),
      409, 'لديك حجوزات قائمة من عملاء. أنهِها أو تواصل مع الدعم قبل حذف الحساب.', 'active_customer_bookings');
      saveAudit(db, user.id, 'حذف حساب العميل');
      dbTransaction(db, () => {
        db.prepare('DELETE FROM favorites WHERE customer_id=?').run(user.id);
        db.prepare('DELETE FROM notifications WHERE user_id=?').run(user.id);
        db.prepare('DELETE FROM push_devices WHERE user_id=?').run(user.id);
        db.prepare(`UPDATE users SET name='حساب محذوف',email=?,password_hash=?,active=0,phone='',phone_verified=0,phone_verified_at='' WHERE id=?`)
          .run(`deleted+${user.id}@invalid.local`, randomId(64), user.id);
        db.prepare(`UPDATE venues SET status='inactive' WHERE owner_id=?`).run(user.id);
        db.prepare('UPDATE provider_services SET active=0 WHERE provider_id=?').run(user.id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
      });
      return jsonResponse(res, 200, { ok: true }, {
        'Set-Cookie': expiredSessionCookies(),
      });
    }

    if (method === 'POST' && pathname === '/api/notifications/read') {
      db.prepare('UPDATE notifications SET read=1 WHERE user_id=?').run(user.id);
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/contact') {
      requireRole(user, ['customer', 'owner', 'provider']);
      const body = await readJson(req);
      const message = validateText(body.message, 'رسالة التواصل', { min: 10, max: 1000 });
      const id = slugId('MSG');
      const createdAt = getNow().toISOString();
      db.prepare('INSERT INTO contact_messages(id,customer_id,message,created_at) VALUES(?,?,?,?)')
        .run(id, user.id, message, createdAt);
      notifyAdmins(db, 'رسالة تواصل جديدة', `${id} · ${user.name}`, 'notify_admin_support');
      saveAudit(db, user.id, `رسالة تواصل ${id}`);
      return jsonResponse(res, 201, { id });
    }

    // Sample venues and services for trying the site before launch, made and removed by the admin.
    if (pathname === '/api/admin/test-data' && ['POST', 'DELETE'].includes(method)) {
      requireRole(user, ['admin']);
      if (method === 'DELETE') return jsonResponse(res, 200, testData.remove(user.id));
      const body = await readJson(req);
      return jsonResponse(res, 201, { testData: await testData.create(user.id, body.password) });
    }

    const extension = await packages.handle({ method, pathname, user, readBody: (limit) => readJson(req, limit), host: req.headers.host })
      || await whatsapp.handle({ method, pathname, user, readBody: () => readJson(req) })
      || await content.handle({ method, pathname, user, readBody: (limit) => readJson(req, limit) })
      || await siteInfo.handle({ method, pathname, user, readBody: () => readJson(req) })
      || await facilities.handle({ method, pathname, user, readBody: () => readJson(req) })
      || await reviewCriteria.handle({ method, pathname, user, readBody: () => readJson(req) })
      || await launchReset.handle({ method, pathname, user, readBody: () => readJson(req) })
      || await waitlist.handle({ method, pathname, user, readBody: () => readJson(req) })
      || await planner.handle({ method, pathname, user, readBody: () => readJson(req), origin: publicOrigin(req.headers.host) })
      || insights.handle({ method, pathname, user, searchParams: url.searchParams })
      || await videos.handle({ method, pathname, user, req, searchParams: url.searchParams, readBody: () => readJson(req) })
      || await promos.handle({ method, pathname, user, readBody: () => readJson(req), origin: publicOrigin(req.headers.host) })
      || await conversations.handle({ method, pathname, user, readBody: () => readJson(req) })
      || await family.handle({ method, pathname, user, origin: publicOrigin(req.headers.host) })
      || await calendars.handle({ method, pathname, user, readBody: () => readJson(req), origin: publicOrigin(req.headers.host) })
      || await badges.handle({ method, pathname, user, readBody: () => readJson(req) });
    if (extension) return jsonResponse(res, extension.status, extension.body);

    if (method === 'POST' && pathname === '/api/ads') {
      requireRole(user, ['admin']);
      const body = await readJson(req, AD_IMAGE_BODY_LIMIT);
      const venueId = validateText(body.venue_id, 'القاعة', { max: 80 });
      const venue = db.prepare('SELECT id,status FROM venues WHERE id=?').get(venueId);
      const title = validateText(body.title, 'عنوان الإعلان', { max: 120 });
      const description = String(body.description || '').trim();
      const placement = String(body.placement || '');
      const startsOn = String(body.starts_on || '');
      const endsOn = String(body.ends_on || '');
      const status = String(body.status || 'active');
      const today = todayInTimeZone('Asia/Muscat');
      httpErrorIf(description.length > 500, 400, 'وصف الإعلان طويل جداً.', 'invalid_ad');
      httpErrorIf(!venue || venue.status !== 'active', 400, 'اختر قاعة منشورة للإعلان.', 'invalid_ad_venue');
      httpErrorIf(!AD_PLACEMENTS.has(placement), 400, 'موضع الإعلان غير صالح.', 'invalid_ad_placement');
      httpErrorIf(!['active', 'paused'].includes(status), 400, 'حالة الإعلان غير صالحة.', 'invalid_ad_status');
      httpErrorIf(!isIsoDate(startsOn) || !isIsoDate(endsOn) || startsOn < today || endsOn < startsOn || (status === 'active' && endsOn < today), 400, 'تحقق من فترة الإعلان.', 'invalid_ad_dates');
      const imagePath = body.image_data_url ? await packages.saveAdImage(body.image_data_url) : '';
      const id = slugId('AD');
      const now = new Date().toISOString();
      db.prepare(`INSERT INTO ads (id,venue_id,title,description,placement,starts_on,ends_on,status,image_path,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, venueId, title, description, placement, startsOn, endsOn, status, imagePath, now, now);
      saveAudit(db, user.id, `إنشاء إعلان ${id}`);
      return jsonResponse(res, 201, { ad: db.prepare(`SELECT a.*,v.name AS venue_name,v.status AS venue_status FROM ads a JOIN venues v ON v.id=a.venue_id WHERE a.id=?`).get(id) });
    }

    const adMatch = pathname.match(/^\/api\/ads\/([A-Za-z0-9_-]+)$/);
    if (adMatch && ['PATCH', 'DELETE'].includes(method)) {
      requireRole(user, ['admin']);
      const existing = db.prepare('SELECT * FROM ads WHERE id=?').get(adMatch[1]);
      httpErrorIf(!existing, 404, 'الإعلان غير موجود.', 'ad_not_found');
      if (method === 'DELETE') {
        db.prepare('DELETE FROM ads WHERE id=?').run(existing.id);
        saveAudit(db, user.id, `حذف إعلان ${existing.id}`);
        return jsonResponse(res, 200, { ok: true });
      }

      const body = await readJson(req, AD_IMAGE_BODY_LIMIT);
      const venueId = validateText(body.venue_id ?? existing.venue_id, 'القاعة', { max: 80 });
      const venue = db.prepare('SELECT id,status FROM venues WHERE id=?').get(venueId);
      const title = validateText(body.title ?? existing.title, 'عنوان الإعلان', { max: 120 });
      const description = String(body.description ?? existing.description).trim();
      const placement = String(body.placement ?? existing.placement);
      const startsOn = String(body.starts_on ?? existing.starts_on);
      const endsOn = String(body.ends_on ?? existing.ends_on);
      const status = String(body.status ?? existing.status);
      const today = todayInTimeZone('Asia/Muscat');
      httpErrorIf(description.length > 500, 400, 'وصف الإعلان طويل جداً.', 'invalid_ad');
      httpErrorIf(!venue, 400, 'القاعة المحددة غير موجودة.', 'invalid_ad_venue');
      httpErrorIf(!AD_PLACEMENTS.has(placement), 400, 'موضع الإعلان غير صالح.', 'invalid_ad_placement');
      httpErrorIf(!['active', 'paused'].includes(status), 400, 'حالة الإعلان غير صالحة.', 'invalid_ad_status');
      httpErrorIf(!isIsoDate(startsOn) || !isIsoDate(endsOn) || endsOn < startsOn || (startsOn < today && startsOn !== existing.starts_on) || (status === 'active' && (venue.status !== 'active' || endsOn < today)), 400, 'تحقق من القاعة وفترة الإعلان.', 'invalid_ad_dates');
      // A new picture replaces the old one; remove_image takes it away.
      const imagePath = body.image_data_url ? await packages.saveAdImage(body.image_data_url) : body.remove_image === true ? '' : existing.image_path;
      db.prepare(`UPDATE ads SET venue_id=?,title=?,description=?,placement=?,starts_on=?,ends_on=?,status=?,image_path=?,updated_at=? WHERE id=?`)
        .run(venueId, title, description, placement, startsOn, endsOn, status, imagePath || '', new Date().toISOString(), existing.id);
      db.prepare('UPDATE package_orders SET image_path=? WHERE ad_id=?').run(imagePath || '', existing.id);
      saveAudit(db, user.id, `تحديث إعلان ${existing.id}`);
      return jsonResponse(res, 200, { ad: db.prepare(`SELECT a.*,v.name AS venue_name,v.status AS venue_status FROM ads a JOIN venues v ON v.id=a.venue_id WHERE a.id=?`).get(existing.id) });
    }

    if (method === 'POST' && pathname === '/api/venues') {
      requireRole(user, ['admin', 'owner']);
      const body = await readJson(req);
      httpErrorIf(user.role === 'owner' && body.is_featured !== undefined, 403, 'تمييز القاعات متاح لمدير الموقع فقط.', 'admin_only');
      httpErrorIf(user.role === 'owner' && ['license_number', 'change_policy', 'installment_details'].some((key) => body[key] !== undefined),
        403, 'بيانات الترخيص وسياسات العرض متاحة لمدير الموقع فقط.', 'admin_only');
      const name = validateText(body.name, 'اسم القاعة', { max: 120 });
      const location = validateVenueLocation(body.market_code || 'OM', body.governorate, body.city);
      const { city, governorate } = location;
      const area = validateText(body.area, 'المنطقة', { min: 2, max: 120 });
      const type = validateVenueType(db, body.type);
      const licenseNumber = user.role === 'admin'
        ? validateText(body.license_number ?? '', 'رقم الترخيص', { min: 0, max: 80 }) : '';
      const policies = validateText(body.policies ?? '', 'سياسات القاعة', { min: 0, max: 2000 });
      const changePolicy = user.role === 'admin'
        ? validateText(body.change_policy ?? '', 'سياسة تعديل الحجز', { min: 0, max: 1000 }) : '';
      const installmentDetails = user.role === 'admin'
        ? validateText(body.installment_details ?? '', 'معلومات التقسيط', { min: 0, max: 500 }) : '';
      const coordinates = validateVenueCoordinates(body.latitude, body.longitude);
      const capacity = Number(body.capacity);
      const price = Number(body.price);
      const deposit = body.deposit === undefined ? 0 : validateVenueDeposit(body.deposit);
      const policyAnswers = validatePolicyAnswers(db, body.policy_answers);
      const cancellation = policyAnswers.cancellation
        || validateCancellationPolicy(body.cancellation_policy ?? 'non_refundable', body.cancellation_days ?? 1);
      const bookingTimes = validateVenueTimes(body.booking_start, body.booking_end);
      const packages = validateVenuePackages(body.packages, price);
      const startingPrice = body.packages === undefined ? price : Math.min(...packages.map((item) => item.price));
      const promotion = validateVenuePromotion(body);
      const bankName = typeof body.bank_name === 'string' ? validateText(body.bank_name, 'اسم البنك', { min: 2, max: 120 }) : '';
      const bankAccountName = typeof body.bank_account_name === 'string' ? validateText(body.bank_account_name, 'اسم صاحب الحساب', { min: 2, max: 120 }) : '';
      const bankIban = typeof body.bank_iban === 'string' ? body.bank_iban.trim().replace(/\s+/g, '').toUpperCase() : '';
      httpErrorIf(Boolean(bankIban) && !/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(bankIban), 400, 'رقم IBAN غير صالح.', 'invalid_iban');
      const bankAccountNumber = venueAccountNumber(body.bank_account_number, '');
      if (user.role === 'owner') {
        httpErrorIf(!bankName || !bankAccountName || !bankIban, 400, 'بيانات البنك والحساب مطلوبة لصاحب القاعه.', 'bank_details_required');
      }
      httpErrorIf(!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 20000, 400, 'سعة القاعة غير صالحة.', 'invalid_capacity');
      httpErrorIf(!Number.isFinite(price) || price < 1 || price > 1_000_000, 400, 'سعر القاعة غير صالح.', 'invalid_price');
      const features = parseJsonArray(body.features || [], 'المرافق', 40);
      checkFacilities(user, features, type);
      const market = db.prepare('SELECT code FROM markets WHERE code=? AND active=1').get(body.market_code || 'OM');
      httpErrorIf(!market, 400, 'السوق غير مفعّل.', 'market_inactive');
      const id = `v-${randomId(12)}`;
      const status = user.role === 'admin'
        ? (body.status === 'inactive' ? 'inactive' : 'active')
        : settings.auto_approve_venues ? 'active' : 'review';
      db.prepare(`INSERT INTO venues(id,venue_number,license_number,governorate,name,city,area,capacity,price,deposit,cancellation_policy,cancellation_days,booking_start,booking_end,packages,latitude,longitude,type,features,policies,change_policy,installment_details,market_code,owner_id,status,is_featured,offer_title,offer_description,offer_expires_at,bank_name,bank_account_name,bank_iban,created_at,updated_at,policy_answers,bank_account_number)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        id, nextVenueNumber(db), licenseNumber, governorate, name, city, area, capacity, startingPrice, deposit, cancellation.policy, cancellation.days, bookingTimes.start, bookingTimes.end, JSON.stringify(packages), coordinates.latitude, coordinates.longitude, type, JSON.stringify(features), policies, changePolicy, installmentDetails, market.code,
        user.role === 'owner' ? user.id : null, status, promotion.isFeatured ? 1 : 0, promotion.offerTitle,
        promotion.offerDescription, promotion.offerExpiresAt, bankName, bankAccountName, bankIban, getNow().toISOString(), getNow().toISOString(),
        JSON.stringify(policyAnswers.answers), bankAccountNumber,
      );
      saveAudit(db, user.id, `تسجيل قاعة «${name}»`);
      notifyAdmins(db, 'طلب قاعة جديد', `${name} · ${city}`, 'notify_admin_new_venue');
      return jsonResponse(res, 201, { venue: venueFromRow(db.prepare('SELECT * FROM venues WHERE id=?').get(id)) });
    }

    let match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)$/);
    if (method === 'PATCH' && match) {
      requireRole(user, ['admin', 'owner']);
      let venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      const body = await readJson(req);
      venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      const needsEdit = ownerNeedsVenueEdit(db, user, venue);
      const publishedFeatures = venue.features || [];
      if (needsEdit) venue = venueEditView(venue, loadVenueEdit(db, venue.id));
      if (user.role === 'owner' && Number(venue.setup_complete) === 0) {
        httpErrorIf(body.capacity === undefined || body.price === undefined || body.packages === undefined,
          400, 'أكمل السعة والسعر والباقات قبل حفظ بيانات القاعة.', 'venue_setup_incomplete');
      }
      httpErrorIf(user.role === 'owner' && body.is_featured !== undefined, 403, 'تمييز القاعات متاح لمدير الموقع فقط.', 'admin_only');
      httpErrorIf(user.role === 'owner' && ['license_number', 'change_policy', 'installment_details'].some((key) => body[key] !== undefined),
        403, 'بيانات الترخيص وسياسات العرض متاحة لمدير الموقع فقط.', 'admin_only');
      const name = body.name === undefined ? venue.name : validateText(body.name, 'اسم القاعة', { max: 120 });
      const city = body.city === undefined ? venue.city : validateText(body.city, 'الولاية', { max: 100 });
      const governorate = body.governorate === undefined
        ? (body.city === undefined ? venue.governorate || inferOmanGovernorate(city) : inferOmanGovernorate(city) || venue.governorate)
        : body.governorate;
      const location = body.governorate !== undefined || body.city !== undefined
        ? validateVenueLocation(venue.market_code, governorate, city)
        : { governorate: venue.governorate, city };
      const area = body.area === undefined ? venue.area : validateText(body.area, 'المنطقة', { min: 2, max: 120 });
      const type = body.type === undefined || body.type === venue.type ? venue.type : validateVenueType(db, body.type);
      const licenseNumber = user.role === 'admin' && body.license_number !== undefined
        ? validateText(body.license_number, 'رقم الترخيص', { min: 0, max: 80 }) : venue.license_number;
      const policies = body.policies === undefined
        ? venue.policies : validateText(body.policies, 'سياسات القاعة', { min: 0, max: 2000 });
      const changePolicy = user.role === 'admin' && body.change_policy !== undefined
        ? validateText(body.change_policy, 'سياسة تعديل الحجز', { min: 0, max: 1000 }) : venue.change_policy;
      const installmentDetails = user.role === 'admin' && body.installment_details !== undefined
        ? validateText(body.installment_details, 'معلومات التقسيط', { min: 0, max: 500 }) : venue.installment_details;
      const capacity = body.capacity === undefined ? venue.capacity : Number(body.capacity);
      const price = body.price === undefined ? venue.price : Number(body.price);
      const deposit = body.deposit === undefined ? venue.deposit : validateVenueDeposit(body.deposit);
      const answered = body.policy_answers === undefined ? null : validatePolicyAnswers(db, body.policy_answers);
      const policyAnswers = answered ? { ...(venue.policy_answers || {}), ...answered.answers } : (venue.policy_answers || {});
      const cancellation = answered?.cancellation
        || validateCancellationPolicy(body.cancellation_policy ?? venue.cancellation_policy, body.cancellation_days ?? venue.cancellation_days);
      const bookingTimes = validateVenueTimes(
        body.booking_start === undefined ? venue.booking_start : body.booking_start,
        body.booking_end === undefined ? venue.booking_end : body.booking_end,
      );
      const packages = body.packages === undefined ? venue.packages : validateVenuePackages(body.packages, price);
      const startingPrice = body.packages === undefined ? price : Math.min(...packages.map((item) => item.price));
      const features = body.features === undefined ? venue.features : parseJsonArray(body.features, 'المرافق', 40);
      if (body.features !== undefined || type !== venue.type) checkFacilities(user, features, type, [...publishedFeatures, ...(venue.features || [])]);
      const coordinates = validateVenueCoordinates(
        body.latitude === undefined ? venue.latitude : body.latitude,
        body.longitude === undefined ? venue.longitude : body.longitude,
      );
      const promotion = validateVenuePromotion(body, venue);
      const bankName = body.bank_name === undefined ? venue.bank_name : validateText(body.bank_name, 'اسم البنك', { min: 2, max: 120 });
      const bankAccountName = body.bank_account_name === undefined ? venue.bank_account_name : validateText(body.bank_account_name, 'اسم صاحب الحساب', { min: 2, max: 120 });
      const bankIban = body.bank_iban === undefined
        ? venue.bank_iban
        : String(body.bank_iban).trim().replace(/\s+/g, '').toUpperCase();
      httpErrorIf(Boolean(bankIban) && !/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(bankIban), 400, 'رقم IBAN غير صالح.', 'invalid_iban');
      const bankAccountNumber = venueAccountNumber(body.bank_account_number, venue.bank_account_number || '');
      if (user.role === 'owner') {
        httpErrorIf(!bankName || !bankAccountName || !bankIban, 400, 'بيانات البنك والحساب مطلوبة لصاحب القاعه.', 'bank_details_required');
      }
      httpErrorIf(!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 20000, 400, 'سعة القاعة غير صالحة.', 'invalid_capacity');
      httpErrorIf(!Number.isFinite(price) || price < 1 || price > 1_000_000, 400, 'سعر القاعة غير صالح.', 'invalid_price');
      let ownerId = venue.owner_id;
      let status = venue.status;
      if (user.role === 'admin') {
        if (body.owner_id !== undefined) {
          httpErrorIf((body.owner_id || null) !== venue.owner_id && Boolean(loadVenueEdit(db, venue.id)),
            409, 'ألغِ طلب تعديلات القاعة قبل تغيير مالكها.', 'venue_edit_pending');
          const newOwner = body.owner_id
            ? db.prepare('SELECT id,role FROM users WHERE id=? AND active=1').get(body.owner_id) : null;
          httpErrorIf(body.owner_id && !(newOwner && hasUserRole(db, newOwner.id, newOwner.role, 'owner')), 400, 'حساب مالك القاعة غير صالح.', 'invalid_owner');
          ownerId = body.owner_id || null;
        }
        httpErrorIf(body.status === 'active' && venue.status !== 'active' && Boolean(loadVenueEdit(db, venue.id)),
          409, 'توجد تعديلات لم تكتمل مراجعتها؛ راجعها قبل نشر القاعة.', 'venue_edit_pending');
        httpErrorIf(body.status === 'active' && venue.status !== 'active'
          && Boolean(db.prepare('SELECT 1 FROM venue_edit_uploads WHERE venue_id=?').get(venue.id)),
        409, 'انتظر اكتمال رفع ملفات القاعة قبل نشرها.', 'venue_upload_in_progress');
        if (body.status === 'active' && Number(venue.setup_complete) === 0) {
          throw new HttpError(409, 'أكمل بيانات القاعة قبل نشرها.', 'venue_setup_incomplete');
        }
        if (['active', 'inactive', 'review'].includes(body.status)) status = body.status;
      } else if (venue.status === 'review') {
        status = 'review';
      }
      const setupComplete = user.role === 'owner' && Number(venue.setup_complete) === 0
        ? 1 : Number(venue.setup_complete ?? 1);
      if (needsEdit) {
        const edit = stageVenueEdit(db, venue.id, user, (draft) => Object.assign(draft.fields, {
          name, governorate: location.governorate, city: location.city, area, type, capacity,
          price: startingPrice, deposit, cancellation_policy: cancellation.policy, cancellation_days: cancellation.days,
          booking_start: bookingTimes.start, booking_end: bookingTimes.end, packages,
          latitude: coordinates.latitude, longitude: coordinates.longitude, features, policies, policy_answers: policyAnswers,
          offer_title: promotion.offerTitle, offer_description: promotion.offerDescription, offer_expires_at: promotion.offerExpiresAt,
          bank_name: bankName, bank_account_name: bankAccountName, bank_iban: bankIban, bank_account_number: bankAccountNumber,
          setup_complete: Boolean(setupComplete),
        }));
        saveAudit(db, user.id, `تعديل بيانات قاعة «${name}» بانتظار الإرسال`);
        return jsonResponse(res, 200, { venue: venueEditView(venue, edit), edit_revision: edit.revision });
      }
      db.prepare(`UPDATE venues SET license_number=?,governorate=?,name=?,city=?,area=?,type=?,capacity=?,price=?,deposit=?,cancellation_policy=?,cancellation_days=?,booking_start=?,booking_end=?,packages=?,latitude=?,longitude=?,features=?,policies=?,change_policy=?,installment_details=?,owner_id=?,status=?,setup_complete=?,
        is_featured=?,offer_title=?,offer_description=?,offer_expires_at=?,bank_name=?,bank_account_name=?,bank_iban=?,bank_account_number=?,policy_answers=?,updated_at=? WHERE id=?`)
        .run(licenseNumber, location.governorate, name, location.city, area, type, capacity, startingPrice, deposit, cancellation.policy, cancellation.days, bookingTimes.start, bookingTimes.end, JSON.stringify(packages), coordinates.latitude, coordinates.longitude, JSON.stringify(features), policies, changePolicy, installmentDetails, ownerId, status, setupComplete,
          promotion.isFeatured ? 1 : 0, promotion.offerTitle, promotion.offerDescription, promotion.offerExpiresAt, bankName, bankAccountName, bankIban, bankAccountNumber, JSON.stringify(policyAnswers), getNow().toISOString(), venue.id);
      if (user.role === 'owner') syncOwnerApplicationVenueMedia(db, venue.id);
      saveAudit(db, user.id, `تحديث قاعة «${name}»`);
      return jsonResponse(res, 200, { venue: venueFromRow(db.prepare('SELECT * FROM venues WHERE id=?').get(venue.id)) });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/edit\/(submit|discard|approve|reject)$/);
    if (method === 'POST' && match) {
      const action = match[2];
      requireRole(user, ['submit', 'discard'].includes(action) ? ['owner'] : ['admin']);
      const body = await readJson(req);
      const revision = validateText(body.revision, 'إصدار التعديلات', { max: 100 });
      const reason = action === 'reject' ? validateText(body.reason, 'سبب الرفض', { min: 2, max: 500 }) : '';
      dbTransaction(db, () => {
        const venue = findVenue(db, match[1]);
        httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
        if (user.role === 'owner') assertVenueAccess(user, venue);
        const edit = loadVenueEdit(db, venue.id);
        httpErrorIf(!edit || edit.revision !== revision, 409, 'تغيرت التعديلات. حدّث الصفحة وحاول مجددًا.', 'venue_edit_changed');
        httpErrorIf(action !== 'reject' && edit.owner_id !== venue.owner_id, 409, 'تغير مالك القاعة؛ لا يمكن اعتماد التعديلات.', 'venue_edit_owner_changed');
        if (action === 'submit') {
          if (venue.status !== 'active') packages.requireRegistration(user.id, 'owner');
          httpErrorIf(edit.status !== 'editing', 409, 'أُرسلت التعديلات للمراجعة بالفعل.', 'venue_edit_changed');
          httpErrorIf(Boolean(db.prepare('SELECT 1 FROM venue_edit_uploads WHERE venue_id=?').get(venue.id)),
            409, 'انتظر اكتمال رفع الملفات قبل إرسال التعديلات.', 'venue_upload_in_progress');
          db.prepare("UPDATE venue_edit_drafts SET status='pending',updated_at=? WHERE venue_id=?").run(getNow().toISOString(), venue.id);
          notifyAdmins(db, venueBankChanged(edit) ? 'تغيير الحساب البنكي لقاعة للمراجعة' : 'تعديلات قاعة للمراجعة', venue.name);
          saveAudit(db, user.id, `إرسال تعديلات قاعة «${venue.name}» للمراجعة`);
        } else if (action === 'discard') {
          db.prepare('DELETE FROM venue_edit_uploads WHERE venue_id=?').run(venue.id);
          db.prepare('DELETE FROM venue_edit_drafts WHERE venue_id=?').run(venue.id);
          saveAudit(db, user.id, `إلغاء تعديلات قاعة «${venue.name}»`);
        } else {
          httpErrorIf(action === 'approve' && edit.status !== 'pending', 409, 'لم تعد التعديلات جاهزة للمراجعة.', 'venue_edit_changed');
          if (action === 'approve') {
            // Drafts saved before policy answers existed have none; treat them as unchanged.
            if (edit.base.fields.policy_answers === undefined) edit.base.fields.policy_answers = venue.policy_answers;
            if (edit.draft.fields.policy_answers === undefined) edit.draft.fields.policy_answers = venue.policy_answers;
            if (edit.base.fields.bank_account_number === undefined) edit.base.fields.bank_account_number = venue.bank_account_number;
            if (edit.draft.fields.bank_account_number === undefined) edit.draft.fields.bank_account_number = venue.bank_account_number;
            httpErrorIf(JSON.stringify(venueEditSnapshot(db, venue)) !== JSON.stringify(edit.base), 409,
              'تغيرت بيانات القاعة المنشورة منذ إرسال التعديلات. ارفض الطلب واطلب من المالك إعادة إرساله.', 'venue_edit_conflict');
            const values = VENUE_EDIT_FIELDS.map((key) => {
              const value = edit.draft.fields[key];
              return ['features', 'packages', 'policy_answers'].includes(key) ? JSON.stringify(value) : key === 'setup_complete' ? Number(value) : value;
            });
            db.prepare(`UPDATE venues SET ${VENUE_EDIT_FIELDS.map((key) => `${key}=?`).join(',')},updated_at=? WHERE id=?`)
              .run(...values, getNow().toISOString(), venue.id);
            db.prepare('DELETE FROM venue_media WHERE venue_id=?').run(venue.id);
            const insertMedia = db.prepare(`INSERT INTO venue_media(id,venue_id,kind,name,path,mime_type,size,created_at)
              VALUES(?,?,?,?,?,?,?,?)`);
            for (const media of edit.draft.media) {
              insertMedia.run(media.id, venue.id, media.kind, media.name, media.path, media.mime_type, media.size, media.created_at);
            }
            const paths = [edit.draft.fields.image_path, ...edit.draft.media.map((item) => item.path)].filter(Boolean);
            const publishUpload = db.prepare('UPDATE venue_draft_uploads SET published=1 WHERE path=? AND venue_id=? AND owner_id=?');
            for (const mediaPath of paths) publishUpload.run(mediaPath, venue.id, edit.owner_id);
            const oldPaths = [edit.base.fields.image_path, ...edit.base.media.filter((item) => item.kind === 'image').map((item) => item.path)].filter(Boolean);
            for (const oldPath of oldPaths.filter((item) => !paths.includes(item))) {
              const stillUsed = db.prepare(`SELECT 1 FROM venues v LEFT JOIN venue_media m
                ON m.venue_id=v.id AND m.kind='image' AND m.path=?
                WHERE v.owner_id=? AND (v.image_path=? OR m.id IS NOT NULL) LIMIT 1`).get(oldPath, edit.owner_id, oldPath);
              if (!stillUsed) db.prepare('DELETE FROM owner_application_media WHERE path=? AND application_id IN (SELECT id FROM owner_applications WHERE user_id=?)')
                .run(oldPath, edit.owner_id);
            }
            syncOwnerApplicationVenueMedia(db, venue.id);
            createNotification(db, edit.owner_id, venueBankChanged(edit) ? 'تم اعتماد تعديلات القاعة وحسابها البنكي' : 'تم اعتماد تعديلات القاعة', venue.name);
          } else {
            if (db.prepare('SELECT 1 FROM users WHERE id=?').get(edit.owner_id)) {
              createNotification(db, edit.owner_id, 'رُفضت تعديلات القاعة', `${venue.name} · ${reason}`, '', { email: true, whatsapp: true });
            }
          }
          db.prepare('DELETE FROM venue_edit_uploads WHERE venue_id=?').run(venue.id);
          db.prepare('DELETE FROM venue_edit_drafts WHERE venue_id=?').run(venue.id);
          saveAudit(db, user.id, `${action === 'approve' ? 'اعتماد' : 'رفض'} تعديلات قاعة «${venue.name}»`);
        }
      });
      return jsonResponse(res, 200, { ok: true });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/uploads\/cancel$/);
    if (method === 'POST' && match) {
      requireRole(user, ['admin', 'owner']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      db.prepare('DELETE FROM venue_edit_uploads WHERE venue_id=?').run(venue.id);
      saveAudit(db, user.id, `إلغاء رفع ملفات قاعة «${venue.name}»`);
      return jsonResponse(res, 200, { ok: true });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/unavailable-date-range$/);
    if (method === 'PUT' && match) {
      requireRole(user, ['admin', 'owner']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      const body = await readJson(req);
      const range = validateUnavailableDateRange(body, todayInTimeZone('Asia/Muscat'));
      const details = blockedDayDetails(body);
      const findConflicts = db.prepare(`SELECT DISTINCT date FROM bookings WHERE venue_id=? AND date>=? AND date<=?
        AND status IN ('pending','awaiting_payment','confirmed') ORDER BY date`);
      const insert = db.prepare(`INSERT INTO venue_unavailable_dates(venue_id,date,created_at,reason,note) VALUES(?,?,?,?,?)
        ON CONFLICT(venue_id,date) DO UPDATE SET reason=excluded.reason,note=excluded.note
        WHERE reason<>excluded.reason OR note<>excluded.note`);
      const remove = db.prepare('DELETE FROM venue_unavailable_dates WHERE venue_id=? AND date>=? AND date<=?');
      const createdAt = getNow().toISOString();
      const result = applyUnavailableDateRange(db, range, {
        findConflicts: () => findConflicts.all(venue.id, range.start, range.end),
        insertDate: (date) => insert.run(venue.id, date, createdAt, details.reason, details.note),
        deleteDates: () => remove.run(venue.id, range.start, range.end),
      });
      if (result.conflicts) {
        return jsonResponse(res, 409, { error: 'لم تُحجب الفترة لوجود حجوزات في الأيام التالية.', code: 'date_range_has_bookings', conflictDates: result.conflicts });
      }
      saveAudit(db, user.id, `${range.blocked ? 'إغلاق' : 'إتاحة'} الفترة ${range.start} إلى ${range.end} لقاعة «${venue.name}»`);
      return jsonResponse(res, 200, { venue_id: venue.id, start: range.start, end: range.end, blocked: range.blocked, changed: result.changed });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/unavailable-dates$/);
    if (method === 'PUT' && match) {
      requireRole(user, ['admin', 'owner']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      const body = await readJson(req);
      const date = typeof body.date === 'string' ? body.date : '';
      httpErrorIf(typeof body.blocked !== 'boolean', 400, 'حدد حالة إشغال التاريخ.', 'invalid_availability');
      httpErrorIf(!isIsoDate(date) || (body.blocked && date <= todayInTimeZone('Asia/Muscat')), 400, 'اختر تاريخًا مستقبليًا صالحًا.', 'invalid_date');
      const details = blockedDayDetails(body);
      dbTransaction(db, () => {
        if (body.blocked) {
          httpErrorIf(Boolean(db.prepare(`SELECT 1 FROM bookings WHERE venue_id=? AND date=?
            AND status IN ('pending','awaiting_payment','confirmed') LIMIT 1`).get(venue.id, date)),
          409, 'لا يمكن إغلاق تاريخ له طلب حجز قائم.', 'date_has_booking');
          db.prepare(`INSERT INTO venue_unavailable_dates(venue_id,date,created_at,reason,note) VALUES(?,?,?,?,?)
            ON CONFLICT(venue_id,date) DO UPDATE SET reason=excluded.reason,note=excluded.note
        WHERE reason<>excluded.reason OR note<>excluded.note`)
            .run(venue.id, date, getNow().toISOString(), details.reason, details.note);
        } else {
          db.prepare('DELETE FROM venue_unavailable_dates WHERE venue_id=? AND date=?').run(venue.id, date);
        }
      });
      saveAudit(db, user.id, `${body.blocked ? 'إغلاق' : 'إتاحة'} تاريخ ${date} لقاعة «${venue.name}»`);
      return jsonResponse(res, 200, { venue_id: venue.id, date, blocked: body.blocked, ...(body.blocked ? details : {}) });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/instant-booking$/);
    if (method === 'PUT' && match) {
      requireRole(user, ['admin', 'owner']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      const body = await readJson(req);
      httpErrorIf(typeof body.enabled !== 'boolean', 400, 'حدد تشغيل التأكيد الفوري أو إيقافه.', 'invalid_instant_booking');
      db.prepare('UPDATE venues SET instant_booking=?,updated_at=? WHERE id=?').run(body.enabled ? 1 : 0, getNow().toISOString(), venue.id);
      saveAudit(db, user.id, `${body.enabled ? 'تشغيل' : 'إيقاف'} التأكيد الفوري لقاعة «${venue.name}»`);
      return jsonResponse(res, 200, { venue_id: venue.id, instant_booking: body.enabled });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/(?:image|media\/([A-Za-z0-9_-]+))$/);
    if (method === 'DELETE' && match) {
      requireRole(user, ['admin', 'owner']);
      let venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      const body = match[2] ? null : await readJson(req);
      venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      if (ownerNeedsVenueEdit(db, user, venue)) {
        let imagePath;
        const edit = stageVenueEdit(db, venue.id, user, (draft) => {
          if (match[2]) {
            const image = draft.media.find((item) => item.id === match[2] && item.kind === 'image');
            httpErrorIf(!image, 404, 'لم يُعثر على الصورة.', 'not_found');
            imagePath = image.path;
          } else {
            httpErrorIf(!draft.fields.image_path, 404, 'لا توجد صورة غلاف.', 'not_found');
            httpErrorIf(body.image_path !== draft.fields.image_path, 409, 'تغيرت صورة الغلاف. حدّث الصفحة وحاول مجددًا.', 'image_changed');
            imagePath = draft.fields.image_path;
          }
          if (draft.fields.image_path === imagePath) draft.fields.image_path = null;
          draft.media = draft.media.filter((item) => item.kind !== 'image' || item.path !== imagePath);
        });
        saveAudit(db, user.id, `طلب حذف صورة من قاعة «${venue.name}»`);
        return jsonResponse(res, 200, { ok: true, path: imagePath, edit_revision: edit.revision });
      }
      let imagePath;
      if (match[2]) {
        const image = db.prepare("SELECT path FROM venue_media WHERE id=? AND venue_id=? AND kind='image'").get(match[2], venue.id);
        httpErrorIf(!image, 404, 'لم يُعثر على الصورة.', 'not_found');
        imagePath = image.path;
      } else {
        httpErrorIf(!venue.image_path, 404, 'لا توجد صورة غلاف.', 'not_found');
        httpErrorIf(body.image_path !== venue.image_path, 409, 'تغيرت صورة الغلاف. حدّث الصفحة وحاول مجددًا.', 'image_changed');
        imagePath = venue.image_path;
      }
      dbTransaction(db, () => {
        db.prepare('UPDATE venues SET image_path=NULL,updated_at=? WHERE id=? AND image_path=?')
          .run(getNow().toISOString(), venue.id, imagePath);
        db.prepare("DELETE FROM venue_media WHERE venue_id=? AND kind='image' AND path=?").run(venue.id, imagePath);
        if (venue.owner_id && !db.prepare(`SELECT 1 FROM venues v LEFT JOIN venue_media m
          ON m.venue_id=v.id AND m.kind='image' AND m.path=?
          WHERE v.owner_id=? AND (v.image_path=? OR m.id IS NOT NULL) LIMIT 1`)
          .get(imagePath, venue.owner_id, imagePath)) {
          db.prepare('DELETE FROM owner_application_media WHERE path=? AND application_id IN (SELECT id FROM owner_applications WHERE user_id=?)')
            .run(imagePath, venue.owner_id);
        }
        saveAudit(db, user.id, `حذف صورة من قاعة «${venue.name}»`);
      });
      return jsonResponse(res, 200, { ok: true, path: imagePath });
    }

    // The admin removes a licence or other attachment (duplicates, wrong files) from a venue.
    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/attachments\/([A-Za-z0-9_-]+)$/);
    if (method === 'DELETE' && match) {
      requireRole(user, ['admin']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      // A pending owner edit carries its own copy of the files; deleting now would be undone or block its approval.
      httpErrorIf(Boolean(loadVenueEdit(db, venue.id)), 409, 'توجد تعديلات من المالك لم تُراجع بعد؛ راجعها أولًا ثم احذف المرفق.', 'venue_edit_pending');
      const attachment = db.prepare("SELECT id,name FROM venue_media WHERE id=? AND venue_id=? AND kind='attachment'").get(match[2], venue.id);
      httpErrorIf(!attachment, 404, 'لم يُعثر على المرفق.', 'not_found');
      db.prepare('DELETE FROM venue_media WHERE id=?').run(attachment.id);
      saveAudit(db, user.id, `حذف المرفق «${attachment.name}» من قاعة «${venue.name}»`);
      return jsonResponse(res, 200, { ok: true });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/attachments\/([A-Za-z0-9_-]+)\/to-gallery$/);
    if (method === 'POST' && match) {
      requireRole(user, ['admin']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      httpErrorIf(Boolean(loadVenueEdit(db, venue.id)), 409, 'توجد تعديلات من المالك لم تُراجع بعد؛ راجعها أولًا ثم انقل المرفق.', 'venue_edit_pending');
      const attachment = db.prepare("SELECT id,name,path,mime_type FROM venue_media WHERE id=? AND venue_id=? AND kind='attachment'").get(match[2], venue.id);
      httpErrorIf(!attachment, 404, 'لم يُعثر على المرفق.', 'not_found');
      httpErrorIf(!String(attachment.mime_type).startsWith('image/'), 400, 'يمكن نقل الصور فقط إلى صور القاعة.', 'not_an_image');
      const images = db.prepare("SELECT COUNT(*) AS n FROM venue_media WHERE venue_id=? AND kind='image'").get(venue.id).n;
      httpErrorIf(images >= 30, 400, 'الحد الأقصى هو 30 صورة إضافية للقاعة.', 'media_limit');
      db.prepare("UPDATE venue_media SET kind='image' WHERE id=?").run(attachment.id);
      saveAudit(db, user.id, `نقل «${attachment.name}» إلى صور قاعة «${venue.name}»`);
      return jsonResponse(res, 200, { ok: true });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/image$/);
    if (method === 'POST' && match) {
      requireRole(user, ['admin', 'owner']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      const uploadToken = beginVenueUpload(db, venue.id, user);
      try {
        const body = await readJson(req, Math.ceil(MAX_UPLOAD_BYTES * 1.5) + 100);
        const parsed = typeof body.data_url === 'string'
          ? body.data_url.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/)
          : null;
        httpErrorIf(!parsed, 400, 'اختر صورة JPEG أو PNG أو WebP صالحة.', 'invalid_image');
        const mimeExtension = { jpeg: 'jpg', png: 'png', webp: 'webp' }[parsed[1]];
        const content = Buffer.from(parsed[2], 'base64');
        httpErrorIf(!content.length || content.length > MAX_VENUE_PHOTO_BYTES, 413, 'حجم الصورة أكبر من 10 ميغابايت.', 'image_too_large');
        const signatures = {
          jpg: content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff,
          png: content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
          webp: content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP',
        };
        httpErrorIf(!signatures[mimeExtension], 400, 'محتوى الصورة لا يطابق نوع الملف.', 'invalid_image');
        await mkdir(uploadsDirectory, { recursive: true, mode: 0o700 });
        const filename = `${randomBytes(20).toString('hex')}.${mimeExtension}`;
        await writeFile(path.join(uploadsDirectory, filename), content, { flag: 'wx', mode: 0o600 });
        const imagePath = `/media/${filename}`;
        let edit;
        try {
          const currentVenue = findVenue(db, venue.id);
          httpErrorIf(!currentVenue, 404, 'لم يُعثر على القاعة.', 'not_found');
          assertVenueAccess(user, currentVenue);
          httpErrorIf(uploadToken && !db.prepare('SELECT 1 FROM venue_edit_uploads WHERE id=? AND venue_id=? AND owner_id=?')
            .get(uploadToken, venue.id, user.id), 409, 'أُلغيت عملية رفع الملف؛ أعد المحاولة.', 'venue_upload_cancelled');
          if (ownerNeedsVenueEdit(db, user, currentVenue)) {
            edit = stageVenueEdit(db, venue.id, user, (draft) => { draft.fields.image_path = imagePath; }, imagePath, uploadToken);
          } else {
            db.prepare('UPDATE venues SET image_path=?,updated_at=? WHERE id=?').run(imagePath, getNow().toISOString(), venue.id);
          }
        } catch (error) {
          await unlink(path.join(uploadsDirectory, filename));
          throw error;
        }
        if (edit) return jsonResponse(res, 201, { image: imagePath, edit_revision: edit.revision });
        syncOwnerApplicationVenueMedia(db, venue.id);
        saveAudit(db, user.id, `تحديث صورة قاعة «${venue.name}»`);
        return jsonResponse(res, 201, { image: imagePath });
      } finally {
        if (uploadToken) db.prepare('DELETE FROM venue_edit_uploads WHERE id=?').run(uploadToken);
      }
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/media$/);
    if (method === 'POST' && match) {
      requireRole(user, ['admin', 'owner']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      assertVenueAccess(user, venue);
      const uploadToken = beginVenueUpload(db, venue.id, user);
      try {
        const body = await readJson(req, Math.ceil(MAX_UPLOAD_BYTES * 1.5) + 32 * 1024);
        const parsed = typeof body.data_url === 'string'
          ? body.data_url.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/)
          : null;
        httpErrorIf(!parsed, 400, 'اختر صورة JPEG أو PNG أو WebP أو ملف PDF صالحًا.', 'invalid_media');
        const content = Buffer.from(parsed[2], 'base64');
        const mimeType = parsed[1];
        const kind = body.kind;
        const mimeExtension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[mimeType];
        httpErrorIf(!content.length || content.length > MAX_UPLOAD_BYTES, 413, 'حجم الملف يتجاوز الحد المسموح للرفع.', 'media_too_large');
        httpErrorIf(kind === 'image' && content.length > MAX_VENUE_PHOTO_BYTES, 413, 'حجم الصورة أكبر من 10 ميغابايت.', 'media_too_large');
        httpErrorIf(
          (kind === 'image' && !mimeType.startsWith('image/'))
            || (kind === 'attachment' && !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(mimeType))
            || !['image', 'attachment'].includes(kind),
          400,
          'نوع المرفق لا يتوافق مع الملف المحدد.',
          'invalid_media_kind',
        );
        const signatures = {
          'image/jpeg': content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff,
          'image/png': content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
          'image/webp': content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP',
          'application/pdf': content.toString('ascii', 0, 5) === '%PDF-',
        };
        httpErrorIf(!signatures[mimeType], 400, 'محتوى الملف لا يطابق نوعه.', 'invalid_media');
        const safeName = validateText(path.basename(String(body.name || '').replaceAll('\\', '/')), 'اسم الملف', { max: 120 });
        await mkdir(uploadsDirectory, { recursive: true, mode: 0o700 });
        const filename = `${randomBytes(20).toString('hex')}.${mimeExtension}`;
        const mediaPath = `/media/${filename}`;
        await writeFile(path.join(uploadsDirectory, filename), content, { flag: 'wx', mode: 0o600 });
        const media = {
          id: randomId(),
          venue_id: venue.id,
          kind,
          name: safeName,
          path: mediaPath,
          mime_type: mimeType,
          size: content.length,
          created_at: getNow().toISOString(),
        };
        let edit;
        try {
          const currentVenue = findVenue(db, venue.id);
          httpErrorIf(!currentVenue, 404, 'لم يُعثر على القاعة.', 'not_found');
          assertVenueAccess(user, currentVenue);
          httpErrorIf(uploadToken && !db.prepare('SELECT 1 FROM venue_edit_uploads WHERE id=? AND venue_id=? AND owner_id=?')
            .get(uploadToken, venue.id, user.id), 409, 'أُلغيت عملية رفع الملف؛ أعد المحاولة.', 'venue_upload_cancelled');
          if (ownerNeedsVenueEdit(db, user, currentVenue)) {
            edit = stageVenueEdit(db, venue.id, user, (draft) => {
              httpErrorIf(draft.media.filter((item) => item.kind === kind).length >= 30, 400,
                kind === 'image' ? 'الحد الأقصى هو 30 صورة إضافية للقاعة.' : 'الحد الأقصى هو 30 مرفقًا للقاعة.', 'media_limit');
              draft.media.push(media);
            }, mediaPath, uploadToken);
          } else {
            const mediaCount = db.prepare('SELECT COUNT(*) AS n FROM venue_media WHERE venue_id=? AND kind=?').get(venue.id, kind).n;
            httpErrorIf(mediaCount >= 30, 400,
              kind === 'image' ? 'الحد الأقصى هو 30 صورة إضافية للقاعة.' : 'الحد الأقصى هو 30 مرفقًا للقاعة.', 'media_limit');
            db.prepare(`INSERT INTO venue_media(id,venue_id,kind,name,path,mime_type,size,created_at)
              VALUES(?,?,?,?,?,?,?,?)`).run(
              media.id, media.venue_id, media.kind, media.name, media.path, media.mime_type, media.size, media.created_at,
            );
            syncOwnerApplicationVenueMedia(db, venue.id);
          }
        } catch (error) {
          await unlink(path.join(uploadsDirectory, filename));
          throw error;
        }
        saveAudit(db, user.id, `إضافة مرفق إلى قاعة «${venue.name}»`);
        return jsonResponse(res, 201, { media, ...(edit ? { edit_revision: edit.revision } : {}) });
      } finally {
        if (uploadToken) db.prepare('DELETE FROM venue_edit_uploads WHERE id=?').run(uploadToken);
      }
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/pricing-rules$/);
    if (method === 'PUT' && match) {
      requireRole(user, ['owner', 'admin']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue, 404, 'القاعة غير موجودة.', 'not_found');
      assertVenueAccess(user, venue);
      const body = await readJson(req);
      const rules = validatePricingRules(body, (message) => { throw new HttpError(400, message, 'invalid_pricing_rules'); }, venueToday(venue.id));
      // Price rules apply at once, like closing days: they change only requests made from now on.
      db.prepare('UPDATE venues SET pricing_rules=?,updated_at=? WHERE id=?').run(JSON.stringify(rules), getNow().toISOString(), venue.id);
      saveAudit(db, user.id, `تعديل أسعار الأيام والمواسم لقاعة «${venue.name}»`);
      return jsonResponse(res, 200, { pricing_rules: rules });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/favorite$/);
    if (method === 'POST' && match) {
      requireRole(user, ['customer']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue || venue.status !== 'active', 404, 'القاعة غير متاحة.', 'not_found');
      const existing = db.prepare('SELECT 1 FROM favorites WHERE customer_id=? AND venue_id=?').get(user.id, venue.id);
      if (existing) db.prepare('DELETE FROM favorites WHERE customer_id=? AND venue_id=?').run(user.id, venue.id);
      else db.prepare('INSERT INTO favorites(customer_id,venue_id,created_at) VALUES(?,?,?)').run(user.id, venue.id, getNow().toISOString());
      return jsonResponse(res, 200, { favorite: !existing });
    }

    match = pathname.match(/^\/api\/bookings\/([A-Za-z0-9_-]+)\/review-eligibility$/);
    if (method === 'GET' && match) {
      requireRole(user, ['customer']);
      assertReviewEligibility(match[1], user.id);
      return jsonResponse(res, 200, { ok: true });
    }

    match = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/reviews$/);
    if (method === 'GET' && match) {
      requireRole(user, ['customer']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue || venue.status !== 'active', 404, 'القاعة غير متاحة.', 'not_found');
      const reviews = db.prepare(`SELECT rating,criteria,message,created_at FROM reviews
        WHERE venue_id=? ORDER BY created_at DESC LIMIT 10`).all(venue.id).map((review) => ({
        ...review,
        rating: Number(review.rating),
        criteria: safeJson(review.criteria, {}),
      }));
      return jsonResponse(res, 200, { reviews });
    }
    if (method === 'POST' && match) {
      requireRole(user, ['customer']);
      const venue = findVenue(db, match[1]);
      httpErrorIf(!venue || venue.status !== 'active', 404, 'القاعة غير متاحة.', 'not_found');
      const body = await readJson(req);
      const bookingId = validateText(body.booking_id, 'رقم الحجز', { max: 32 });
      const scored = scoreReview(db, 'venue', body.criteria, (status, message, code) => { throw new HttpError(status, message, code); });
      httpErrorIf(!scored, 409, 'تقييم القاعات غير متاح حاليًا.', 'review_criteria_missing');
      const { criteria, rating } = scored;
      const message = body.message === undefined ? '' : validateText(body.message, 'التعليق', { min: 0, max: 500 });
      const created = getNow().toISOString();
      dbTransaction(db, () => {
        assertReviewEligibility(bookingId, user.id, venue.id);
        try {
          db.prepare('INSERT INTO reviews(booking_id,customer_id,venue_id,rating,criteria,message,created_at) VALUES(?,?,?,?,?,?,?)')
            .run(bookingId, user.id, venue.id, rating, JSON.stringify(criteria), message, created);
        } catch (error) {
          if (String(error.message).includes('UNIQUE constraint failed')) throw new HttpError(409, 'أُضيف تقييم لهذا الحجز بالفعل.', 'duplicate_review');
          throw error;
        }
        const aggregate = db.prepare('SELECT ROUND(AVG(rating),1) AS rating,COUNT(*) AS count FROM reviews WHERE venue_id=?').get(venue.id);
        db.prepare('UPDATE venues SET rating=?,reviews=?,updated_at=? WHERE id=?').run(aggregate.rating, aggregate.count, created, venue.id);
        const owners = db.prepare('SELECT owner_id FROM venues WHERE id=?').get(venue.id);
        if (owners.owner_id) createNotification(db, owners.owner_id, 'تقييم جديد لقاعة', `${venue.name} · ${rating}/5`);
        notifyAdmins(db, 'تقييم عميل جديد', `${venue.name} · ${rating}/5`);
        saveAudit(db, user.id, `تقييم القاعة «${venue.name}» (${rating}/5)`);
      });
      return jsonResponse(res, 201, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/bookings') {
      requireRole(user, ['customer']);
      httpErrorIf(isDemoAccount(user.id), 403, 'سجّل الدخول أو أنشئ حسابًا قبل إجراء الحجز.', 'registration_required');
      const body = await readJson(req);
      const venue = findVenue(db, validateText(body.venue_id, 'القاعة', { max: 80 }));
      httpErrorIf(!venue || venue.status !== 'active', 404, 'القاعة غير متاحة للحجز.', 'venue_unavailable');
      httpErrorIf(venue.owner_id === user.id, 403, 'لا يمكنك حجز قاعتك الخاصة.', 'own_venue');
      const market = db.prepare('SELECT * FROM markets WHERE code=? AND active=1').get(venue.market_code);
      httpErrorIf(!market, 400, 'سوق القاعة متوقف حاليًا.', 'market_inactive');
      // A quote from the owner fixes the date, guests, package and price; otherwise the customer chooses them.
      const quote = body.quote_id ? conversations.quoteForBooking(body.quote_id, user, venue.id) : null;
      httpErrorIf(quote && body.promo_code, 409, 'لا يُجمع كود الخصم مع عرض السعر الخاص.', 'promo_with_quote');
      const date = quote ? quote.date : typeof body.date === 'string' ? body.date : '';
      httpErrorIf(!isIsoDate(date) || date <= todayInTimeZone(market.time_zone), 400, 'اختر تاريخًا مستقبليًا للمناسبة.', 'invalid_date');
      httpErrorIf((body.start !== undefined && body.start !== venue.booking_start)
        || (body.end !== undefined && body.end !== venue.booking_end),
      409, 'أوقات الحجز المحددة من صاحب القاعة مختلفة. حدّث الصفحة وحاول مجددًا.', 'booking_time_changed');
      const guests = quote ? quote.guests : Number(body.guests);
      httpErrorIf(!Number.isSafeInteger(guests) || guests < 1 || guests > venue.capacity, 400, `لا تتجاوز السعة المتاحة (${venue.capacity} ضيفًا).`, 'invalid_capacity');
      const packageName = quote ? quote.package : validateText(body.package || 'الباقة الأساسية', 'الباقة', { max: 60 });
      const selectedPackage = venue.packages.find((item) => item.name === packageName);
      httpErrorIf(!selectedPackage && !quote, 400, 'اختر إحدى الباقات المتاحة لهذه القاعة.', 'invalid_package');
      const basePrice = selectedPackage ? Number(selectedPackage.price) : quote.price;
      const dated = quote ? { price: quote.price, label: 'عرض سعر خاص' } : priceForDate(basePrice, venue.pricing_rules, date);
      const price = dated.price;
      // The customer saw a price for this date; if the owner changed the rules since, they review it again.
      httpErrorIf(!quote && body.price !== undefined && Number(body.price) !== price, 409, 'تغير سعر الباقة لهذا التاريخ. حدّث الصفحة وراجع السعر.', 'price_changed');
      const extra = 0;
      const cancellationDays = effectiveCancellationDays(venue.cancellation_policy, venue.cancellation_days, settings);
      httpErrorIf(!settings.allow_cancellations && body.cancellation_allowed !== false, 409, 'الإلغاء غير متاح لهذا الحجز. حدّث الصفحة وراجع الشروط.', 'cancellation_policy_changed');
      httpErrorIf(settings.allow_cancellations && body.cancellation_allowed === false, 409, 'تغيرت شروط الإلغاء. حدّث الصفحة وراجعها.', 'cancellation_policy_changed');
      httpErrorIf((body.deposit ?? 0) !== venue.deposit, 409, 'تغير مبلغ التأمين. حدّث الصفحة وراجع الإجمالي قبل الحجز.', 'deposit_changed');
      httpErrorIf(cancellationDays !== venue.cancellation_days && (body.cancellation_policy !== venue.cancellation_policy
        || body.cancellation_days !== cancellationDays),
      409, 'تغيرت سياسة الإلغاء أو لم تُراجع. حدّث الصفحة قبل الحجز.', 'cancellation_policy_changed');
      // The deposit is paid in cash to the owner, so the platform charges the rental only and keeps the deposit for display.
      // A discount code is checked again inside the transaction, so two bookings cannot use its last place.
      const priced = (discountCode) => {
        if (!discountCode) {
          const tax = Number((price * Number(market.tax) / 100).toFixed(2));
          return { tax, total: Number((price + extra + tax).toFixed(2)), discount: 0, platformDiscount: 0, promo: null };
        }
        const applied = promos.apply({ code: discountCode, user, venue, price, taxRate: Number(market.tax), date });
        const discounted = Number((price - applied.discount).toFixed(2));
        return { tax: Number((discounted * Number(market.tax) / 100).toFixed(2)), total: applied.total, discount: applied.discount, platformDiscount: applied.platformDiscount, promo: applied.promo };
      };
      const promoCode = typeof body.promo_code === 'string' ? body.promo_code.trim() : '';
      const { tax, total } = priced(promoCode);
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
      // The platform setting accepts every request; an owner may also accept their own venue's at once.
      // A booking from the owner's own quote needs no second answer from them.
      const instant = Boolean(settings.auto_approve_bookings || venue.instant_booking || quote);
      const plannedServices = planner.checkPlan(user, body.services, date);
      let booking;
      dbTransaction(db, () => {
        if (isVenueDateBlocked(db, venue.id, date)) throw new HttpError(409, 'القاعة غير متاحة في هذا التاريخ. اختر يومًا آخر.', 'date_unavailable');
        if (bookingsConflict(db, venue.id, date, venue.booking_start, venue.booking_end)) throw new HttpError(409, 'يتعارض الموعد مع حجز قائم. اختر موعدًا آخر.', 'booking_conflict');
        const pricing = priced(promoCode);
        httpErrorIf(pricing.total !== total, 409, 'تغير خصم الكود. حدّث الصفحة وأعد المحاولة.', 'promo_changed');
        const created = getNow().toISOString();
        const seq = Number(db.prepare(`INSERT INTO bookings(id,customer_id,venue_id,date,start,end,guests,package,price,extra,tax,total,cash_deposit,cancellation_policy,cancellation_days,currency,commission_rate,status,payment_status,note,created_at,updated_at,cancellation_allowed,deadline,reschedule_days)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'unpaid',?,?,?,?,?,?)`).run(
          `pending-${randomId(12)}`, user.id, venue.id, date, venue.booking_start, venue.booking_end, guests, packageName, price, extra, tax, total, venue.deposit, venue.cancellation_policy, cancellationDays, market.currency_code, venue.commission_rate, instant ? 'awaiting_payment' : 'pending', note, created, created, settings.allow_cancellations ? 1 : 0,
          instant ? lifecycle.paymentDeadline() : lifecycle.responseDeadline(), venueRescheduleDays(db, venue),
        ).lastInsertRowid);
        const id = `RW-${String(seq).padStart(4, '0')}`;
        db.prepare('UPDATE bookings SET id=? WHERE seq=?').run(id, seq);
        db.prepare('UPDATE bookings SET base_price=?,price_rule=?,quote_id=?,promo_code=?,promo_code_id=?,discount=?,platform_discount=? WHERE id=?')
          .run(basePrice, dated.label || '', quote?.id || '', pricing.promo?.code || '', pricing.promo?.id || '', pricing.discount, pricing.platformDiscount, id);
        if (quote) conversations.acceptQuote(quote.id, id);
        booking = db.prepare(`SELECT b.*,u.name AS customer,v.name AS venue FROM bookings b JOIN users u ON u.id=b.customer_id JOIN venues v ON v.id=b.venue_id WHERE b.id=?`).get(id);
        const owner = db.prepare('SELECT owner_id FROM venues WHERE id=?').get(venue.id);
        if (owner?.owner_id && settings.notify_owner_booking) createNotification(db, owner.owner_id, 'طلب حجز جديد على قاعتك', instant
          ? `${id} · ${venue.name} · ${date}`
          : `${id} · ${venue.name} · ${date} · يرجى الرد خلال ${settings.owner_response_hours} ساعة`, '', { email: true });
        if (settings.notify_admin_new_booking) notifyAdmins(db, 'طلب حجز جديد', `${id} · ${venue.name}`, '', { email: !owner?.owner_id });
        if (instant && settings.notify_customer_status) {
          createNotification(db, user.id, 'قُبل طلب الحجز تلقائيًا', `${id} · ${venue.name} · أتمم الدفع خلال ${settings.payment_hours} ساعة`, '', { email: true, whatsapp: true });
        }
        saveAudit(db, user.id, `طلب حجز ${id} · ${venue.name}`);
        planner.holdPlan(id, user.id, plannedServices);
      });
      if (plannedServices.length && instant) planner.run();
      return jsonResponse(res, 201, { booking: formatBooking(booking, false), plan: plannedServices.length });
    }

    match = pathname.match(/^\/api\/bookings\/([A-Za-z0-9_-]+)\/(approve|reject|pay|thawani-checkout|thawani-verify|cancel|support|verify-payment|reject-payment|refund|record-refund|dispute|resolve-dispute|reschedule|reschedule-approve|reschedule-reject)$/);
    if (match) {
      const [, bookingId, action] = match;
      const booking = db.prepare(`SELECT b.*,v.name AS venue,v.owner_id,v.market_code,v.bank_name,v.bank_account_name,v.bank_iban,u.name AS customer FROM bookings b
        JOIN venues v ON v.id=b.venue_id JOIN users u ON u.id=b.customer_id WHERE b.id=?`).get(bookingId);
      httpErrorIf(!booking, 404, 'لم يُعثر على الحجز.', 'not_found');
      if (action === 'dispute' || action === 'resolve-dispute') {
        const body = await readJson(req);
        const result = dbTransaction(db, () => {
          const current = db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id);
          const label = `${current.id} · ${booking.venue}`;
          if (action === 'dispute') {
            const market = db.prepare('SELECT time_zone FROM markets WHERE code=?').get(booking.market_code);
            openDispute(user, 'bookings', current, market.time_zone, booking.owner_id, label, body.reason);
          } else {
            const amount = resolveDispute(user, 'bookings', current, Number(current.total), current.currency, booking.owner_id, label, body);
            if (amount > 0) {
              httpErrorIf(cards.refundInProgress(current.id), 409, 'يجري إرجاع مبلغ هذا الحجز عبر بوابة الدفع.', 'refund_in_progress');
              const due = Number((amount + (current.refund_status === 'due' ? current.refund_due : 0)).toFixed(2));
              db.prepare("UPDATE bookings SET rental_refund=?,refund_due=?,refund_status='due' WHERE id=?").run(amount, due, current.id);
            }
          }
          return db.prepare('SELECT * FROM bookings WHERE id=?').get(current.id);
        });
        return jsonResponse(res, 200, { booking: formatBooking(result, user.role !== 'customer') });
      }
      if (action === 'record-refund') {
        requireRole(user, ['admin']);
        const body = await readJson(req);
        const paidOnline = cards.paidSession(booking.id);
        // A gateway refunds a payment once; anything granted after that is returned by hand and recorded with its reference.
        const returnedBefore = Boolean(paidOnline) && cards.refundOf(paidOnline.session_id) === 'done';
        // A transfer to the platform's account is returned by a real transfer too.
        const byHand = returnedBefore || booking.transfer_to === 'platform';
        if (paidOnline && !returnedBefore) {
          const current = db.prepare('SELECT refund_status,refund_due FROM bookings WHERE id=?').get(booking.id);
          httpErrorIf(current.refund_status !== 'due' || current.refund_due <= 0, 409, 'لا يوجد مبلغ ينتظر الإرجاع.', 'invalid_refund_state');
          return jsonResponse(res, 200, await cards.refund(paidOnline.session_id, { amount: current.refund_due, reason: `Ons settlement ${booking.id}`, actorId: user.id, reference: body.reference }));
        }
        const result = dbTransaction(db, () => {
          const current = db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id);
          httpErrorIf(current.payment_status !== 'paid', 409, 'لا يوجد مبلغ مدفوع لهذا الحجز.', 'refund_not_allowed');
          httpErrorIf(cards.refundInProgress(current.id), 409, 'يجري إرجاع مبلغ هذا الحجز عبر بوابة الدفع.', 'refund_in_progress');
          httpErrorIf(current.refund_status !== 'due' || current.refund_due <= 0, 409, 'لا يوجد مبلغ ينتظر تسجيل الإرجاع.', 'invalid_refund_state');
          const reference = validateText(body.reference, 'مرجع التسجيل', { min: 2, max: 100 });
          db.prepare("UPDATE bookings SET refund_status='recorded',refund_reference=?,updated_at=? WHERE id=?").run(reference, getNow().toISOString(), current.id);
          createNotification(db, current.customer_id, returnedBefore ? 'أُعيد لك مبلغ إضافي' : byHand ? 'حوّلنا المبلغ المسترد إلى حسابك البنكي' : 'سُجل إرجاع تجريبي',
            `${current.id} · ${current.refund_due} ${current.currency} · ${byHand ? `المرجع ${reference}` : 'لا تحويل حقيقي'}`, 'notify_customer_status',
          byHand ? { email: true, whatsapp: true } : {});
          saveAudit(db, user.id, `${byHand ? 'تسجيل إرجاع يدوي' : 'تسجيل إرجاع تجريبي'} ${current.id}: ${current.refund_due} ${current.currency} · ${reference}`);
          return db.prepare('SELECT * FROM bookings WHERE id=?').get(current.id);
        });
        return jsonResponse(res, 200, { booking: formatBooking(result, true) });
      }
      if (action === 'approve' || action === 'reject') {
        requireRole(user, ['admin', 'owner']);
        assertVenueAccess(user, { id: booking.venue_id, owner_id: booking.owner_id });
        httpErrorIf(booking.status !== 'pending', 409, 'الطلب لم يعد بانتظار الموافقة.', 'invalid_booking_state');
        const body = await readJson(req);
        if (action === 'approve') {
          dbTransaction(db, () => {
            httpErrorIf(isVenueDateBlocked(db, booking.venue_id, booking.date), 409, 'القاعة أغلقت هذا التاريخ؛ تعذر قبول الطلب.', 'date_unavailable');
            httpErrorIf(bookingsConflict(db, booking.venue_id, booking.date, booking.start, booking.end, booking.id), 409, 'الموعد لم يعد متاحًا؛ راجع التقويم.', 'booking_conflict');
            const approved = db.prepare(`UPDATE bookings SET status='awaiting_payment',deadline=?,updated_at=?,responded_at=? WHERE id=? AND status='pending'`)
              .run(lifecycle.paymentDeadline(), getNow().toISOString(), getNow().toISOString(), booking.id);
            httpErrorIf(!approved.changes, 409, 'الطلب لم يعد بانتظار الموافقة.', 'invalid_booking_state');
            createNotification(db, booking.customer_id, 'وافق صاحب القاعة على طلبك', `${booking.venue} · ${booking.id} · أتمم الدفع خلال ${settings.payment_hours} ساعة`, 'notify_customer_status', { email: true, whatsapp: true });
            saveAudit(db, user.id, `الموافقة على ${booking.id}؛ بانتظار الدفع`);
          });
        } else {
          const reason = validateText(body.reason, 'سبب الرفض', { min: 5, max: 500 });
          const rejected = db.prepare(`UPDATE bookings SET status='rejected',rejection_reason=?,updated_at=?,responded_at=? WHERE id=? AND status='pending'`).run(reason, getNow().toISOString(), getNow().toISOString(), booking.id);
          httpErrorIf(!rejected.changes, 409, 'الطلب لم يعد بانتظار الموافقة.', 'invalid_booking_state');
          createNotification(db, booking.customer_id, 'تعذر قبول طلب الحجز', `${booking.venue} · ${reason}`, 'notify_customer_status', { email: true, whatsapp: true });
          saveAudit(db, user.id, `رفض ${booking.id}: ${reason}`);
        }
        return jsonResponse(res, 200, { booking: formatBooking(db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id)) });
      }
      if (action === 'verify-payment') {
        requireRole(user, ['admin', 'owner']);
        assertVenueAccess(user, { id: booking.venue_id, owner_id: booking.owner_id });
        httpErrorIf(user.role === 'owner' && booking.transfer_to === 'platform', 403, 'تراجع الإدارة إيصالات التحويل إلى حساب المنصة.', 'forbidden');
        httpErrorIf(booking.payment_method !== 'bank_transfer' || booking.payment_review_status !== 'pending_review' || !booking.payment_receipt,
          409, 'لا يوجد إيصال تحويل ينتظر المراجعة.', 'receipt_not_pending');
        const verified = dbTransaction(db, () => {
          const reference = `${livePayments ? 'BT' : 'TST'}-${randomBytes(6).toString('hex').toUpperCase()}`;
          db.prepare(`UPDATE bookings SET status='confirmed',payment_status='paid',payment_review_status='approved',payment_review_reason='',provider_reference=?,updated_at=? WHERE id=?`)
            .run(reference, getNow().toISOString(), booking.id);
          db.prepare(`INSERT INTO payment_attempts(id,booking_id,provider,status,amount,currency,provider_reference,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?)`).run(slugId('PAY'), booking.id, 'bank_transfer', 'paid', Number(booking.total), booking.currency, reference, getNow().toISOString(), getNow().toISOString());
          createNotification(db, booking.customer_id, 'تم قبول إيصال التحويل', `${booking.venue} · ${booking.date} · تأكد الحجز`, 'notify_customer_status', { email: true });
          if (booking.transfer_to === 'platform' && booking.owner_id) {
            createNotification(db, booking.owner_id, 'تأكد حجز مدفوع بتحويل', `${booking.id} · ${booking.venue} · ${booking.date} · يُضاف صافيه إلى مستحقاتك`, 'notify_owner_booking', { email: true, whatsapp: true });
          }
          saveAudit(db, user.id, `قبول إيصال تحويل للحجز ${booking.id}`);
          return db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id);
        });
        return jsonResponse(res, 200, { booking: formatBooking(verified) });
      }
      if (action === 'reject-payment') {
        requireRole(user, ['admin', 'owner']);
        assertVenueAccess(user, { id: booking.venue_id, owner_id: booking.owner_id });
        httpErrorIf(user.role === 'owner' && booking.transfer_to === 'platform', 403, 'تراجع الإدارة إيصالات التحويل إلى حساب المنصة.', 'forbidden');
        httpErrorIf(booking.payment_method !== 'bank_transfer' || booking.payment_review_status !== 'pending_review',
          409, 'لا يوجد إيصال تحويل ينتظر المراجعة.', 'receipt_not_pending');
        const body = await readJson(req);
        const reason = validateText(body.reason, 'سبب رفض الإيصال', { min: 5, max: 500 });
        const rejected = dbTransaction(db, () => {
          db.prepare(`UPDATE bookings SET payment_status='unpaid',payment_review_status='rejected',payment_review_reason=?,deadline=?,updated_at=? WHERE id=?`)
            .run(reason, lifecycle.paymentDeadline(), getNow().toISOString(), booking.id);
          createNotification(db, booking.customer_id, 'يرجى إعادة رفع إيصال التحويل', `${booking.venue} · ${reason} · المهلة ${settings.payment_hours} ساعة`, 'notify_customer_status', { email: true, whatsapp: true });
          saveAudit(db, user.id, `رفض إيصال تحويل للحجز ${booking.id}: ${reason}`);
          return db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id);
        });
        return jsonResponse(res, 200, { booking: formatBooking(rejected) });
      }
      if (action === 'refund') {
        requireRole(user, ['admin']);
        const body = await readJson(req);
        const current = db.prepare('SELECT status,payment_status,refund_status FROM bookings WHERE id=?').get(booking.id);
        const paidOnline = cards.paidSession(booking.id);
        httpErrorIf(current.payment_status !== 'paid', 409, 'لا يمكن استرداد حجز غير مدفوع.', 'refund_not_allowed');
        httpErrorIf(current.refund_status, 409, 'لهذا الحجز مبلغ إرجاع مقرر أو مسجل مسبقًا.', 'refund_not_allowed');
        const reason = validateText(body.reason, 'سبب الاسترداد', { min: 5, max: 500 });
        if (paidOnline) return jsonResponse(res, 200, await cards.refund(paidOnline.session_id, { reason, actorId: user.id, reference: body.reference }));
        if (booking.transfer_to === 'platform') {
          // Paid into the platform's account: the admin sends it back by transfer and records its reference.
          const reference = validateText(body.reference, 'مرجع التحويل', { min: 2, max: 100 });
          const refunded = dbTransaction(db, () => {
            const changed = db.prepare(`UPDATE bookings SET payment_status='refunded',status='cancelled',refund_status='recorded',refund_reference=?,
              dispute_status=CASE WHEN dispute_status='open' THEN 'resolved' ELSE dispute_status END,cancellation_reason=?,updated_at=?
              WHERE id=? AND payment_status='paid' AND refund_status=''`).run(reference, reason, getNow().toISOString(), booking.id);
            httpErrorIf(!changed.changes, 409, 'تغيرت حالة الحجز؛ حدّث الصفحة.', 'invalid_booking_state');
            db.prepare(`UPDATE payment_attempts SET status='refunded',updated_at=? WHERE booking_id=?`).run(getNow().toISOString(), booking.id);
            createNotification(db, booking.customer_id, 'حوّلنا المبلغ المسترد إلى حسابك البنكي', `${booking.id} · ${booking.total} ${booking.currency} · المرجع ${reference}`, 'notify_customer_status', { email: true, whatsapp: true });
            if (booking.owner_id) createNotification(db, booking.owner_id, 'ألغت الإدارة حجزًا', `${booking.id} · ${booking.venue} · ${booking.date} · ${reason}`, 'notify_owner_booking', { email: true, whatsapp: true });
            saveAudit(db, user.id, `استرداد الحجز ${booking.id} بتحويل بنكي: ${reason} · ${reference}`);
            return db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id);
          });
          return jsonResponse(res, 200, { booking: formatBooking(refunded) });
        }
        if (typeof payment.refund === 'function') {
          await payment.refund({
            bookingId: booking.id,
            reference: booking.provider_reference,
            amount: Number(booking.total),
            currency: booking.currency,
            reason,
          });
        }
        db.prepare(`UPDATE bookings SET payment_status='refunded',status='cancelled',
          dispute_status=CASE WHEN dispute_status='open' THEN 'resolved' ELSE dispute_status END,cancellation_reason=?,updated_at=? WHERE id=?`)
          .run(reason, getNow().toISOString(), booking.id);
        db.prepare(`UPDATE payment_attempts SET status='refunded',updated_at=? WHERE booking_id=?`).run(getNow().toISOString(), booking.id);
        createNotification(db, booking.customer_id, 'تم تسجيل استرداد الحجز', `${booking.id} · ${reason}`, 'notify_customer_status', { email: true, whatsapp: true });
        saveAudit(db, user.id, `استرداد الحجز ${booking.id}: ${reason}`);
        return jsonResponse(res, 200, { booking: formatBooking(db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id)) });
      }
      if (action === 'thawani-checkout' || action === 'thawani-verify') {
        requireRole(user, ['customer']);
        httpErrorIf(booking.customer_id !== user.id, 403, 'لا يمكن دفع حجز لحساب آخر.', 'forbidden');
        if (action === 'thawani-verify') return jsonResponse(res, 200, { paid: await cards.verify('venue', booking.id) });
        httpErrorIf(!settings[thawaniSetting], 409, 'الدفع بالبطاقة غير مفعّل.', 'thawani_disabled');
        httpErrorIf(booking.status !== 'awaiting_payment' || booking.payment_status !== 'unpaid' || booking.payment_review_status === 'pending_review',
          409, 'الحجز لم يصل إلى مرحلة الدفع أو سبق دفعه.', 'invalid_booking_state');
        return jsonResponse(res, 200, await cards.start({ kind: 'venue', id: booking.id, total: booking.total, currency: booking.currency, customer: customerContact(user.id) }, publicOrigin(req.headers.host)));
      }
      if (action === 'pay') {
        requireRole(user, ['customer']);
        httpErrorIf(booking.customer_id !== user.id, 403, 'لا يمكن دفع حجز لحساب آخر.', 'forbidden');
        // A bank transfer carries its receipt picture in the body, as base64 (a third larger than the file).
        const body = await readJson(req, Math.ceil(MAX_RECEIPT_BYTES * 1.4) + 32 * 1024);
        const paymentMethod = body.payment_method
          ? validateText(body.payment_method, 'طريقة الدفع', { max: 40 })
          : 'bank_card';
        httpErrorIf(!['bank_card', 'digital_wallet', 'apple_pay', 'samsung_pay', 'bank_transfer'].includes(paymentMethod),
          400, 'طريقة الدفع غير مدعومة.', 'invalid_payment_method');
        httpErrorIf((livePayments || settings[thawaniSetting]) && paymentMethod !== 'bank_transfer', 409, 'الدفع بالبطاقة يتم عبر صفحة الدفع الآمنة. حدّث الصفحة وحاول مجددًا.', 'use_thawani');
        const currentBeforePayment = db.prepare(`SELECT * FROM bookings WHERE id=?`).get(booking.id);
        httpErrorIf(currentBeforePayment.status !== 'awaiting_payment' || currentBeforePayment.payment_status !== 'unpaid', 409, 'الحجز لم يصل إلى مرحلة الدفع أو سبق دفعه.', 'invalid_booking_state');
        httpErrorIf(currentBeforePayment.payment_review_status === 'pending_review', 409, 'إيصال التحويل قيد مراجعة الإدارة.', 'receipt_pending');
        let receiptPath = '';
        if (paymentMethod === 'bank_transfer') {
          httpErrorIf(!platformTransferAccount(), 409, noTransferAccount, 'bank_details_missing');
          receiptPath = await saveTransferReceipt(body.receipt_data_url);
        }
        let result = null;
        if (paymentMethod !== 'bank_transfer') {
          // A charge in progress must not lose its booking to the payment deadline.
          lifecycle.paymentsInProgress.add(booking.id);
          try {
            result = await payment.confirm({ bookingId: currentBeforePayment.id, amount: Number(currentBeforePayment.total), currency: currentBeforePayment.currency, paymentMethod });
          } finally {
            lifecycle.paymentsInProgress.delete(booking.id);
          }
        }
        if (paymentMethod !== 'bank_transfer') {
          httpErrorIf(!result || result.status !== 'paid' || !result.reference, 502, 'لم يؤكد مزود الدفع نجاح العملية.', 'payment_failed');
        }
        const paid = dbTransaction(db, () => {
          const current = db.prepare(`SELECT * FROM bookings WHERE id=?`).get(booking.id);
          httpErrorIf(current.status !== 'awaiting_payment' || current.payment_status !== 'unpaid', 409, 'الحجز لم يصل إلى مرحلة الدفع أو سبق دفعه.', 'invalid_booking_state');
          if (paymentMethod === 'bank_transfer') {
            db.prepare(`UPDATE bookings SET payment_method=?,payment_receipt=?,payment_review_status='pending_review',payment_review_reason='',provider_reference='',
              transfer_to='platform',updated_at=? WHERE id=?`).run(paymentMethod, receiptPath, getNow().toISOString(), current.id);
            db.prepare('INSERT OR IGNORE INTO booking_receipts(path,booking_id,created_at) VALUES(?,?,?)').run(receiptPath, current.id, getNow().toISOString());
            db.prepare(`INSERT INTO payment_attempts(id,booking_id,provider,status,amount,currency,provider_reference,created_at,updated_at)
              VALUES(?,?,?,?,?,?,?,?,?)`).run(slugId('PAY'), current.id, 'bank_transfer', 'pending', Number(current.total), current.currency, '', getNow().toISOString(), getNow().toISOString());
            notifyAdmins(db, 'إيصال تحويل ينتظر المراجعة', `${booking.venue} · ${current.id} · ${current.total} ${current.currency}`, '', { email: true });
            saveAudit(db, user.id, `رفع إيصال تحويل للحجز ${current.id}`);
            return db.prepare('SELECT * FROM bookings WHERE id=?').get(current.id);
          }
          httpErrorIf(!result || result.status !== 'paid' || !result.reference, 502, 'لم يؤكد مزود الدفع نجاح العملية.', 'payment_failed');
          return confirmVenuePayment(current.id, { reference: result.reference, paymentMethod, providerName: payment.name, actorId: user.id });
        });
        return jsonResponse(res, 200, { booking: formatBooking(paid, false), payment_mode: payment.name });
      }
      if (action === 'cancel') {
        requireRole(user, ['customer']);
        httpErrorIf(booking.customer_id !== user.id, 403, 'لا يمكن إلغاء حجز لحساب آخر.', 'forbidden');
        httpErrorIf(!booking.cancellation_allowed, 409, 'الإلغاء غير متاح وفق الشروط التي عُرضت عند الحجز.', 'cancellation_disabled');
        // A paid booking is cancelled under the policy the customer accepted: the rental comes back only when the owner
        // allows refunds and enough days are left.
        if (booking.status === 'confirmed' && booking.payment_status === 'paid') {
          httpErrorIf(cards.refundInProgress(booking.id), 409, 'يجري إرجاع مبلغ هذا الحجز عبر بوابة الدفع.', 'refund_in_progress');
          httpErrorIf(booking.refund_status, 409, 'لهذا الحجز مبلغ إرجاع مقرر أو مسجل مسبقًا.', 'refund_not_allowed');
          const market = db.prepare('SELECT time_zone FROM markets WHERE code=?').get(booking.market_code);
          const localNow = localDateTime(market.time_zone, getNow());
          httpErrorIf(localNow >= `${booking.date}T${booking.start}:00`, 409, 'لا يمكن إلغاء الحجز بعد بدء الموعد.', 'cancellation_too_late');
          const days = (Date.parse(`${booking.date}T00:00:00Z`) - Date.parse(`${localNow.slice(0, 10)}T00:00:00Z`)) / 86400000;
          const rentalRefund = booking.cancellation_policy === 'deadline' && days >= booking.cancellation_days
            ? Number(booking.total) : 0;
          const refundDue = rentalRefund;
          dbTransaction(db, () => {
            const changed = db.prepare(`UPDATE bookings SET status='cancelled',cancellation_reason='إلغاء بطلب العميل',
              refund_status=?,refund_due=?,rental_refund=?,updated_at=?
              WHERE id=? AND status='confirmed' AND payment_status='paid' AND refund_status=''`)
              .run(refundDue > 0 ? 'due' : '', refundDue, rentalRefund, getNow().toISOString(), booking.id);
            httpErrorIf(!changed.changes, 409, 'تغيرت حالة الحجز؛ حدّث الصفحة.', 'invalid_booking_state');
            if (refundDue > 0) {
              notifyAdmins(db, livePayments ? 'حجز ملغي بانتظار إرجاع المبلغ' : 'إلغاء حجز بانتظار الإرجاع التجريبي', `${booking.id} · ${refundDue} ${booking.currency}`, '', { email: livePayments });
            } else {
              notifyAdmins(db, 'ألغى العميل حجزًا مدفوعًا دون استرداد', `${booking.id} · ${booking.venue}`);
            }
            if (booking.owner_id) createNotification(db, booking.owner_id, 'ألغى العميل الحجز', `${booking.id} · ${booking.venue} · ${booking.date}`, 'notify_owner_booking', { email: true, whatsapp: true });
            createNotification(db, booking.customer_id, refundDue > 0 ? livePayments ? 'سُجل طلب استرداد مبلغك' : 'سُجل طلب إرجاع تجريبي' : 'أُلغي حجزك',
              refundDue > 0 ? `${booking.id} · ${refundDue} ${booking.currency} · بانتظار الإدارة` : `${booking.id} · لا يُسترد الإيجار وفق سياسة الإلغاء`, 'notify_customer_status');
            saveAudit(db, user.id, `إلغاء ${booking.id}؛ ${livePayments ? 'المبلغ' : 'الإرجاع التجريبي'} المستحق ${refundDue}`);
          });
          return jsonResponse(res, 200, { ok: true, refund_due: refundDue });
        }
        httpErrorIf(!['pending', 'awaiting_payment'].includes(booking.status) || booking.payment_status === 'paid', 409, 'يتطلب إلغاء هذا الحجز مراجعة الإدارة وسياسة الاسترداد.', 'cancellation_review_required');
        httpErrorIf(booking.payment_review_status === 'pending_review', 409, 'إيصال تحويلك قيد مراجعة الإدارة؛ يمكنك الإلغاء بعد قرارها.', 'receipt_pending');
        db.prepare(`UPDATE bookings SET status='cancelled',cancellation_reason='إلغاء بطلب العميل',updated_at=? WHERE id=?`).run(getNow().toISOString(), booking.id);
        if (booking.owner_id) createNotification(db, booking.owner_id, 'طلب العميل إلغاء حجز', `${booking.id} · ${booking.venue} · ${booking.date}`, 'notify_owner_booking', { email: true, whatsapp: true });
        notifyAdmins(db, 'طلب العميل إلغاء حجز', `${booking.id} · ${booking.venue}`);
        saveAudit(db, user.id, `إلغاء الحجز ${booking.id}`);
        return jsonResponse(res, 200, { ok: true });
      }
      if (action === 'reschedule') {
        requireRole(user, ['customer']);
        httpErrorIf(booking.customer_id !== user.id, 403, 'لا يمكن تغيير موعد حجز لحساب آخر.', 'forbidden');
        const body = await readJson(req);
        const venue = findVenue(db, booking.venue_id);
        const allowedDays = booking.reschedule_days >= 0 ? booking.reschedule_days : venueRescheduleDays(db, venue);
        httpErrorIf(!allowedDays, 409, 'لا تسمح سياسة القاعة بتغيير موعد الحجز.', 'reschedule_not_allowed');
        httpErrorIf(booking.status !== 'confirmed' || booking.payment_status !== 'paid' || booking.refund_status,
          409, 'يمكن طلب تغيير الموعد لحجز مؤكد ومدفوع فقط.', 'invalid_booking_state');
        httpErrorIf(booking.reschedule_status === 'pending', 409, 'لديك طلب تغيير موعد ينتظر رد صاحب القاعة.', 'reschedule_pending');
        httpErrorIf(booking.reschedule_count > 0, 409, 'غُيّر موعد هذا الحجز من قبل؛ يُسمح بتغيير واحد فقط.', 'reschedule_used');
        const market = db.prepare('SELECT time_zone FROM markets WHERE code=?').get(booking.market_code);
        const localNow = localDateTime(market.time_zone, getNow());
        const daysLeft = (Date.parse(`${booking.date}T00:00:00Z`) - Date.parse(`${localNow.slice(0, 10)}T00:00:00Z`)) / 86400000;
        httpErrorIf(daysLeft < allowedDays, 409, `يُطلب تغيير الموعد قبل ${allowedDays} يوم على الأقل من المناسبة.`, 'reschedule_too_late');
        const date = typeof body.date === 'string' ? body.date : '';
        httpErrorIf(!isIsoDate(date) || date <= localNow.slice(0, 10) || date === booking.date, 400, 'اختر تاريخًا مستقبليًا جديدًا.', 'invalid_date');
        httpErrorIf(!venue || venue.status !== 'active', 409, 'القاعة غير متاحة حاليًا.', 'venue_unavailable');
        const services = db.prepare(`SELECT id FROM service_bookings WHERE venue_booking_id=? AND customer_id=?
          AND status IN ('pending','awaiting_payment','confirmed')`).all(booking.id, user.id);
        // Linked services keep their own date: the customer confirms they read each provider's policy and accept that.
        httpErrorIf(services.length && body.accept_services !== true, 409,
          'لديك خدمات مرتبطة بهذا الحجز في التاريخ الحالي. راجع سياساتها وأكد أنك تتحمل تغيير موعدها.', 'services_ack_required');
        dbTransaction(db, () => {
          httpErrorIf(isVenueDateBlocked(db, booking.venue_id, date), 409, 'القاعة غير متاحة في هذا التاريخ. اختر يومًا آخر.', 'date_unavailable');
          httpErrorIf(bookingsConflict(db, booking.venue_id, date, booking.start, booking.end, booking.id), 409, 'يتعارض الموعد مع حجز قائم. اختر موعدًا آخر.', 'booking_conflict');
          const changed = db.prepare(`UPDATE bookings SET reschedule_status='pending',reschedule_date=?,reschedule_reason='',
            reschedule_deadline=?,updated_at=? WHERE id=? AND status='confirmed' AND reschedule_status<>'pending' AND reschedule_count=0`)
            .run(date, lifecycle.responseDeadline(), getNow().toISOString(), booking.id);
          httpErrorIf(!changed.changes, 409, 'تغيرت حالة الحجز؛ حدّث الصفحة.', 'invalid_booking_state');
          const detail = `${booking.id} · ${booking.venue} · ${booking.date} ← ${date} · يرجى الرد خلال ${settings.owner_response_hours} ساعة`;
          if (booking.owner_id) createNotification(db, booking.owner_id, 'طلب تغيير موعد حجز', detail, 'notify_owner_booking', { email: true, whatsapp: true });
          notifyAdmins(db, 'طلب تغيير موعد حجز', detail, '', { email: !booking.owner_id });
          saveAudit(db, user.id, `طلب تغيير موعد ${booking.id} إلى ${date}${services.length ? ` مع ${services.length} خدمة مرتبطة` : ''}`);
        });
        return jsonResponse(res, 200, { booking: formatBooking(db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id), false) });
      }
      if (action === 'reschedule-approve' || action === 'reschedule-reject') {
        requireRole(user, ['admin', 'owner']);
        assertVenueAccess(user, { id: booking.venue_id, owner_id: booking.owner_id });
        httpErrorIf(booking.reschedule_status !== 'pending' || booking.status !== 'confirmed', 409, 'لا يوجد طلب تغيير موعد ينتظر الرد.', 'reschedule_not_pending');
        const body = await readJson(req);
        const now = getNow().toISOString();
        if (action === 'reschedule-approve') {
          const market = db.prepare('SELECT time_zone FROM markets WHERE code=?').get(booking.market_code);
          const localNow = localDateTime(market.time_zone, getNow());
          httpErrorIf(booking.reschedule_date <= localNow.slice(0, 10) || localNow >= `${booking.date}T${booking.start}:00`,
            409, 'فات وقت الموافقة على هذا الطلب.', 'reschedule_too_late');
          dbTransaction(db, () => {
            httpErrorIf(isVenueDateBlocked(db, booking.venue_id, booking.reschedule_date), 409, 'القاعة أغلقت التاريخ الجديد؛ تعذر قبول الطلب.', 'date_unavailable');
            httpErrorIf(bookingsConflict(db, booking.venue_id, booking.reschedule_date, booking.start, booking.end, booking.id), 409, 'التاريخ الجديد لم يعد متاحًا؛ راجع التقويم.', 'booking_conflict');
            const changed = db.prepare(`UPDATE bookings SET reschedule_from=date,date=reschedule_date,reschedule_date='',
              reschedule_status='approved',reschedule_count=reschedule_count+1,reminded=0,updated_at=?
              WHERE id=? AND reschedule_status='pending' AND status='confirmed'`).run(now, booking.id);
            httpErrorIf(!changed.changes, 409, 'لا يوجد طلب تغيير موعد ينتظر الرد.', 'reschedule_not_pending');
            // Services stay on the old date under their providers' policies, so they no longer belong to this booking.
            const unlinked = db.prepare(`UPDATE service_bookings SET venue_booking_id=NULL,updated_at=? WHERE venue_booking_id=?`).run(now, booking.id).changes;
            createNotification(db, booking.customer_id, 'وافق صاحب القاعة على تغيير الموعد',
              `${booking.venue} · ${booking.id} · ${booking.date} ← ${booking.reschedule_date}${unlinked ? ' · خدماتك المرتبطة باقية على موعدها السابق' : ''}`,
              'notify_customer_status', { email: true, whatsapp: true });
            saveAudit(db, user.id, `الموافقة على تغيير موعد ${booking.id} من ${booking.date} إلى ${booking.reschedule_date}`);
          });
        } else {
          const reason = validateText(body.reason, 'سبب الرفض', { min: 5, max: 500 });
          const changed = db.prepare(`UPDATE bookings SET reschedule_status='rejected',reschedule_reason=?,reschedule_date='',updated_at=?
            WHERE id=? AND reschedule_status='pending'`).run(reason, now, booking.id);
          httpErrorIf(!changed.changes, 409, 'لا يوجد طلب تغيير موعد ينتظر الرد.', 'reschedule_not_pending');
          createNotification(db, booking.customer_id, 'تعذر تغيير موعد الحجز', `${booking.venue} · ${booking.id} · ${reason} · يبقى موعدك ${booking.date}`, 'notify_customer_status', { email: true, whatsapp: true });
          saveAudit(db, user.id, `رفض تغيير موعد ${booking.id}: ${reason}`);
        }
        return jsonResponse(res, 200, { booking: formatBooking(db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id)) });
      }
      if (action === 'support') {
        requireRole(user, ['customer']);
        httpErrorIf(booking.customer_id !== user.id, 403, 'يمكن ربط طلب الدعم بحجوزاتك فقط.', 'forbidden');
        const body = await readJson(req);
        const message = validateText(body.message, 'رسالة الدعم', { min: 10, max: 1000 });
        const id = slugId('SUP');
        db.prepare(`INSERT INTO support_tickets(id,booking_id,customer_id,message,created_at) VALUES(?,?,?,?,?)`).run(id, booking.id, user.id, message, getNow().toISOString());
        notifyAdmins(db, 'طلب دعم جديد', `${id} · الحجز ${booking.id}`, 'notify_admin_support');
        saveAudit(db, user.id, `طلب دعم ${id} للحجز ${booking.id}`);
        return jsonResponse(res, 201, { id });
      }
    }

    match = pathname.match(/^\/api\/support\/([A-Za-z0-9_-]+)\/reply$/);
    if (method === 'POST' && match) {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const reply = validateText(body.reply, 'الرد', { min: 2, max: 2000 });
      const table = db.prepare('SELECT 1 FROM support_tickets WHERE id=?').get(match[1]) ? 'support_tickets'
        : db.prepare('SELECT 1 FROM contact_messages WHERE id=?').get(match[1]) ? 'contact_messages' : '';
      httpErrorIf(!table, 404, 'الرسالة غير موجودة.', 'not_found');
      const now = getNow().toISOString();
      const resolve = body.resolve !== false;
      let ticket;
      dbTransaction(db, () => {
        db.prepare(`UPDATE ${table} SET reply=?,replied_at=?${resolve ? ",status='resolved',resolved_at=COALESCE(resolved_at,?)" : ''} WHERE id=?`)
          .run(...(resolve ? [reply, now, now, match[1]] : [reply, now, match[1]]));
        ticket = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(match[1]);
        const about = ticket.booking_id ? `بخصوص الحجز ${ticket.booking_id}` : 'على رسالتك';
        createNotification(db, ticket.customer_id, `ردّ فريق الدعم ${about}`, reply, '', { email: true, whatsapp: true });
        saveAudit(db, user.id, `الرد على رسالة الدعم ${match[1]}`);
      });
      return jsonResponse(res, 200, { id: ticket.id, reply: ticket.reply, replied_at: ticket.replied_at, status: ticket.status });
    }

    match = pathname.match(/^\/api\/support\/([A-Za-z0-9_-]+)\/resolve$/);
    if (method === 'POST' && match) {
      requireRole(user, ['admin']);
      const resolvedAt = getNow().toISOString();
      const bookingTicket = db.prepare(`UPDATE support_tickets SET status='resolved',resolved_at=? WHERE id=? AND status='open'`)
        .run(resolvedAt, match[1]);
      const contactMessage = bookingTicket.changes ? null : db.prepare(`UPDATE contact_messages SET status='resolved',resolved_at=? WHERE id=? AND status='open'`)
        .run(resolvedAt, match[1]);
      httpErrorIf(!bookingTicket.changes && !contactMessage?.changes, 404, 'طلب الدعم غير موجود أو تمت معالجته.', 'not_found');
      saveAudit(db, user.id, `معالجة طلب الدعم ${match[1]}`);
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'PATCH' && pathname === '/api/notifications/read') {
      db.prepare('UPDATE notifications SET read=1 WHERE user_id=?').run(user.id);
      return jsonResponse(res, 200, { ok: true });
    }

    // The administrator adds a country: it starts switched off, ready to be checked and turned on.
    if (method === 'POST' && pathname === '/api/markets') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      const code = String(body.code || '').trim().toUpperCase();
      httpErrorIf(!/^[A-Z]{2}$/.test(code), 400, 'رمز الدولة حرفان إنجليزيان، مثل KW.', 'invalid_market_code');
      httpErrorIf(db.prepare('SELECT 1 FROM markets WHERE code=?').get(code), 409, 'هذه الدولة موجودة في القائمة.', 'market_exists');
      const name = validateText(body.name, 'اسم الدولة', { min: 2, max: 60 });
      const currency = String(body.currency_code || '').trim().toUpperCase();
      httpErrorIf(!/^[A-Z]{3}$/.test(currency), 400, 'رمز العملة ثلاثة أحرف إنجليزية، مثل KWD.', 'invalid_currency');
      const symbol = validateText(body.symbol, 'رمز العملة', { min: 1, max: 10 });
      const tax = Number(body.tax || 0);
      httpErrorIf(!Number.isFinite(tax) || tax < 0 || tax > 50, 400, 'قيمة الضريبة غير صالحة.', 'invalid_tax');
      const timeZone = String(body.time_zone || '').trim();
      let zoneValid = /^[A-Za-z_]+\/[A-Za-z_]+$/.test(timeZone);
      try { if (zoneValid) new Intl.DateTimeFormat('en', { timeZone }); } catch { zoneValid = false; }
      httpErrorIf(!zoneValid, 400, 'المنطقة الزمنية غير صالحة، مثل Asia/Kuwait.', 'invalid_time_zone');
      const cities = String(body.cities || '').split(/[\n،,]/).map((city) => city.trim()).filter(Boolean).slice(0, 30);
      httpErrorIf(!cities.length, 400, 'أضف مدينة واحدة على الأقل.', 'cities_required');
      const phone = validateMarketPhone(body, {});
      httpErrorIf(!phone.dial, 400, 'أدخل رمز الاتصال الدولي للدولة وعدد أرقام الهاتف وبدايتها.', 'phone_rule_required');
      db.prepare(`INSERT INTO markets(code,name,currency_code,symbol,tax,time_zone,cities,active,phone_dial,phone_length,phone_starts)
        VALUES(?,?,?,?,?,?,?,0,?,?,?)`).run(code, name, currency, symbol, tax, timeZone, JSON.stringify(cities), phone.dial, phone.length, phone.starts);
      saveAudit(db, user.id, `إضافة دولة ${name}`);
      return jsonResponse(res, 201, { ok: true, code });
    }

    match = pathname.match(/^\/api\/markets\/([A-Z]{2})$/);
    if (method === 'PATCH' && match) {
      requireRole(user, ['admin']);
      const market = db.prepare('SELECT * FROM markets WHERE code=?').get(match[1]);
      httpErrorIf(!market, 404, 'السوق غير موجود.', 'not_found');
      const body = await readJson(req);
      const tax = body.tax === undefined ? Number(market.tax) : Number(body.tax);
      httpErrorIf(!Number.isFinite(tax) || tax < 0 || tax > 50, 400, 'قيمة الضريبة غير صالحة.', 'invalid_tax');
      const active = body.active === undefined ? market.active : (body.active ? 1 : 0);
      const symbol = body.symbol === undefined ? market.symbol : validateText(body.symbol, 'رمز العملة', { max: 10 });
      const cities = body.cities === undefined ? safeJson(market.cities) : parseJsonArray(body.cities, 'المدن', 30);
      const phone = validateMarketPhone(body, market);
      db.prepare('UPDATE markets SET tax=?,active=?,symbol=?,cities=?,phone_dial=?,phone_length=?,phone_starts=? WHERE code=?')
        .run(tax, active, symbol, JSON.stringify(cities), phone.dial, phone.length, phone.starts, market.code);
      saveAudit(db, user.id, `تحديث إعدادات سوق ${market.name}`);
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/reports/period') {
      requireRole(user, ['admin']);
      return jsonResponse(res, 200, loadPeriodReport(db, {
        from: url.searchParams.get('from') || '', to: url.searchParams.get('to') || '', live: livePayments, HttpError,
      }));
    }

    if (method === 'GET' && pathname === '/api/reports') {
      requireRole(user, ['admin']);
      return jsonResponse(res, 200, loadReports(db, getNow()));
    }

    throw new HttpError(404, 'المسار المطلوب غير موجود.', 'not_found');
  }

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://www.gstatic.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org https://*.tile.openstreetmap.org; connect-src 'self' https://firebaseinstallations.googleapis.com https://fcmregistrations.googleapis.com https://fcm.googleapis.com; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    const productionMode = process.env.NODE_ENV === 'production';
    if (productionMode) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (restoring) {
      // Between the confirmation and the restart nothing may write to the database that is being replaced.
      return jsonResponse(res, 503, { error: 'يُسترجع الموقع من نسخة احتياطية الآن، ويعود خلال لحظات.', code: 'restoring' }, { 'Retry-After': '30' });
    }
    try {
      const host = String(req.headers.host || '');
      const allowedHosts = new Set((process.env.RIWAQ_ALLOWED_HOSTS || '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean));
      const hostAllowed = productionMode
        ? allowedHosts.has(host.toLowerCase())
        : /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host);
      httpErrorIf(!hostAllowed, 403, 'اسم المضيف غير مسموح.', 'invalid_host');
      const url = new URL(req.url || '/', `http://${host}`);
      // Pages opened on another allowed name (the old domain, or www) move to the main address.
      // The API keeps answering on every name, so installed apps and payment callbacks still work.
      const canonical = productionMode && process.env.RIWAQ_PUBLIC_URL ? new URL(process.env.RIWAQ_PUBLIC_URL) : null;
      if (canonical && host.toLowerCase() !== canonical.host.toLowerCase()
        && host.toLowerCase() !== (process.env.RIWAQ_ADMIN_HOST || '').trim().toLowerCase()
        && (req.method === 'GET' || req.method === 'HEAD') && !url.pathname.startsWith('/api/')) {
        res.writeHead(301, { Location: `${canonical.origin}${url.pathname}${url.search}`, 'Cache-Control': 'public, max-age=3600' });
        return res.end();
      }
      if (renderStaticFile(res, url.pathname, host, url.searchParams.has('v'))) return;
      if (await planner.page(req, res, url, publicOrigin(host))) return;
      if (await family.page(req, res, url, publicOrigin(host))) return;
      if ((req.method === 'GET' || req.method === 'HEAD') && calendars.serveExport(req, res, url.pathname)) return;
      if (url.pathname.startsWith('/media/') && await videos.serve(req, res, url.pathname)) return;
      const isAdminHost = host.toLowerCase() === (process.env.RIWAQ_ADMIN_HOST || '').trim().toLowerCase();
      if (req.method === 'GET' && !isAdminHost && await renderPublicPage(res, url.pathname, host, url.searchParams)) return;
      if (url.pathname.startsWith('/media/')) {
        const filename = url.pathname.slice('/media/'.length);
        httpErrorIf(!/^[a-f0-9]{40}\.(?:jpg|png|webp|pdf)$/.test(filename), 404, 'الملف غير موجود.', 'not_found');
        const draftUpload = db.prepare('SELECT * FROM venue_draft_uploads WHERE path=? AND published=0').get(url.pathname);
        const licence = draftUpload ? null
          : db.prepare("SELECT venue_id FROM venue_media WHERE path=? AND kind='attachment' LIMIT 1").get(url.pathname);
        const receiptOwner = draftUpload || licence ? null : packages.receiptOwner(url.pathname);
        const bookingReceipt = draftUpload || licence || receiptOwner ? null
          : db.prepare(`SELECT b.customer_id,CASE WHEN b.transfer_to='platform' THEN NULL ELSE v.owner_id END AS owner_id FROM booking_receipts r
            JOIN bookings b ON b.id=r.booking_id JOIN venues v ON v.id=b.venue_id WHERE r.path=?`).get(url.pathname)
            || db.prepare(`SELECT b.customer_id,NULL AS owner_id FROM booking_receipts r JOIN service_bookings b ON b.id=r.booking_id WHERE r.path=?`).get(url.pathname);
        const privateFile = Boolean(draftUpload || licence || receiptOwner || bookingReceipt);
        if (privateFile) {
          let authorized = false;
          for (const scope of ['admin', 'public']) {
            if (!parseCookies(req.headers.cookie)[COOKIE_NAMES[scope].session]) continue;
            try {
              const { user: viewer } = authenticate(db, { headers: { ...req.headers, [PANEL_HEADER]: scope === 'admin' ? 'admin' : '' } });
              const current = receiptOwner || bookingReceipt ? null : findVenue(db, (draftUpload || licence).venue_id);
              const owner = viewer.role === 'owner' && current?.owner_id === viewer.id;
              const receiptViewer = bookingReceipt && (viewer.id === bookingReceipt.customer_id
                || (viewer.role === 'owner' && bookingReceipt.owner_id && viewer.id === bookingReceipt.owner_id));
              if (viewer.role === 'admin' || (receiptOwner && viewer.id === receiptOwner) || receiptViewer
                || (owner && (!draftUpload || viewer.id === draftUpload.owner_id))) {
                authorized = true;
                break;
              }
            } catch (error) {
              if (!(error instanceof HttpError) || error.status !== 401) throw error;
            }
          }
          httpErrorIf(!authorized, 404, 'الملف غير موجود.', 'not_found');
        }
        const content = await readFile(path.join(uploadsDirectory, filename)).catch(() => null);
        if (!content) throw new HttpError(404, 'الملف غير موجود.', 'not_found');
        const type = filename.endsWith('.png') ? 'image/png' : filename.endsWith('.webp') ? 'image/webp' : filename.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': content.length, 'Cache-Control': privateFile ? 'private, no-store' : 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
        res.end(content);
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') verifyOrigin(req);
        return await handleApi(req, res, url);
      }
      throw new HttpError(404, 'الصفحة غير موجودة.', 'not_found');
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status >= 500) console.error('Ons request failed:', error.stack || error.message);
      if (!res.headersSent) jsonResponse(res, status, {
        error: status === 500 ? 'حدث خطأ داخلي. أعد المحاولة.' : error.message,
        code: error instanceof HttpError ? error.code : 'internal_error',
      });
      else res.destroy();
    }
  });

  let lifecycleTimer;
  // Payments are checked first so a paid booking is never expired.
  const processDueWork = async () => {
    await cards.reconcile();
    await lifecycle.runDueWork();
    planner.run();
    waitlist.run();
    packages.remindRenewals();
    conversations.run();
    promos.run();
    family.run();
    await calendars.run();
    await whatsapp.run();
  };
  const runDueWork = () => processDueWork().catch((error) => console.error('Scheduled booking work failed:', error));
  server.on('listening', () => {
    void runDueWork();
    lifecycleTimer = setInterval(runDueWork, 30_000);
    lifecycleTimer.unref();
  });
  server.on('close', () => clearInterval(lifecycleTimer));

  return { server, db, adminCredentials, demoAccounts, paymentProvider: payment, runDueWork: processDueWork, serviceReview };
}

export class HttpPaymentProvider {
  constructor({ name = 'مزود دفع خارجي', createUrl, apiKey, refundUrl }) {
    if (!createUrl || !apiKey) throw new Error('External payment provider requires RIWAQ_PAYMENT_CREATE_URL and RIWAQ_PAYMENT_API_KEY.');
    this.name = name;
    this.createUrl = createUrl;
    this.apiKey = apiKey;
    this.refundUrl = refundUrl;
  }

  async confirm({ bookingId, amount, currency, paymentMethod }) {
    const response = await fetch(this.createUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ bookingId, amount, currency, paymentMethod }),
    });
    if (!response.ok) throw new Error(`Payment provider returned HTTP ${response.status}.`);
    const result = await response.json();
    return result.status === 'paid' && result.reference ? result : null;
  }

  async refund({ bookingId, reference, amount, currency, reason }) {
    if (!this.refundUrl) throw new Error('External payment provider requires RIWAQ_PAYMENT_REFUND_URL.');
    const response = await fetch(this.refundUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ bookingId, reference, amount, currency, reason }),
    });
    if (!response.ok) throw new Error(`Refund provider returned HTTP ${response.status}.`);
  }
}

/** Live mode: money is only ever collected on Thawani's page, so nothing else may confirm a payment. */
class ThawaniOnlyProvider {
  name = 'ثواني';

  confirm() {
    throw new HttpError(409, 'الدفع بالبطاقة يتم عبر صفحة الدفع الآمنة. حدّث الصفحة وحاول مجددًا.', 'use_thawani');
  }
}

export class TestPaymentProvider {
  name = 'محاكاة الدفع المحلية';

  confirm({ bookingId, amount, currency, paymentMethod }) {
    if (!bookingId || !Number.isFinite(amount) || !currency) throw new Error('Invalid sandbox payment request.');
    if (!['bank_card', 'digital_wallet', 'apple_pay', 'samsung_pay', 'bank_transfer'].includes(paymentMethod)) throw new Error('Invalid sandbox payment method.');
    return { status: 'paid', reference: `TST-${randomBytes(6).toString('hex').toUpperCase()}` };
  }
}

function validateProductionConfiguration() {
  if (process.env.NODE_ENV !== 'production') return;

  const allowedHosts = new Set((process.env.RIWAQ_ALLOWED_HOSTS || '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean));
  if (!allowedHosts.size) throw new Error('RIWAQ_ALLOWED_HOSTS must contain the public host name in production.');

  let publicUrl;
  try {
    publicUrl = new URL(process.env.RIWAQ_PUBLIC_URL || '');
  } catch {
    throw new Error('RIWAQ_PUBLIC_URL must be a valid HTTPS origin in production.');
  }
  if (publicUrl.protocol !== 'https:' || publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash
    || !allowedHosts.has(publicUrl.host.toLowerCase())) {
    throw new Error('RIWAQ_PUBLIC_URL must be an HTTPS origin included in RIWAQ_ALLOWED_HOSTS.');
  }

  if (!process.env.RIWAQ_ADMIN_EMAIL || !EMAIL_PATTERN.test(process.env.RIWAQ_ADMIN_EMAIL)
    || process.env.RIWAQ_ADMIN_EMAIL.toLowerCase().endsWith('.local')) {
    throw new Error('Set a valid, non-local RIWAQ_ADMIN_EMAIL in production.');
  }
  if (!process.env.RIWAQ_ADMIN_PASSWORD || process.env.RIWAQ_ADMIN_PASSWORD.length < 16
    || process.env.RIWAQ_ADMIN_PASSWORD.length > 200) {
    throw new Error('Set a unique RIWAQ_ADMIN_PASSWORD of at least 16 characters in production.');
  }
  if (process.env.RIWAQ_SHOW_DEV_OTP === 'true' || process.env.RIWAQ_ALLOW_DEMO_ADMIN === 'true') {
    throw new Error('Development OTP output and demo administrator login must be disabled in production.');
  }
  if (!['sandbox', 'thawani'].includes(process.env.RIWAQ_PAYMENT_MODE)) {
    throw new Error('RIWAQ_PAYMENT_MODE must be sandbox (no real charges) or thawani (real charges) in production.');
  }
  if (process.env.RIWAQ_PAYMENT_MODE === 'thawani' && !isThawaniEncryptionKey(process.env.RIWAQ_THAWANI_ENCRYPTION_KEY)) {
    throw new Error('RIWAQ_THAWANI_ENCRYPTION_KEY must be 32 random bytes in base64 when RIWAQ_PAYMENT_MODE is thawani.');
  }
  // Shared demo logins never run next to real payments, even if a switch was left on; the site still starts.
  if (process.env.RIWAQ_PAYMENT_MODE === 'thawani') {
    for (const name of ['RIWAQ_ALLOW_DEMO_ACCOUNTS', 'RIWAQ_ALLOW_DEMO_PROVIDER']) {
      if (process.env[name] !== 'true') continue;
      console.warn(`${name} is ignored: demo accounts stay off while real payments are on.`);
      process.env[name] = 'false';
    }
  }
  if (!process.env.RIWAQ_DATA_DIR || !path.isAbsolute(process.env.RIWAQ_DATA_DIR)
    || !process.env.RIWAQ_UPLOADS_DIR || !path.isAbsolute(process.env.RIWAQ_UPLOADS_DIR)) {
    throw new Error('Set absolute persistent RIWAQ_DATA_DIR and RIWAQ_UPLOADS_DIR paths in production.');
  }
}

export async function start() {
  validateProductionConfiguration();
  let paymentProvider;
  if (process.env.RIWAQ_PAYMENT_MODE === 'external') {
    httpErrorIf(!process.env.RIWAQ_PAYMENT_CREATE_URL, 1, 'RIWAQ_PAYMENT_CREATE_URL is required in external payment mode.', 'missing_payment_create_url');
    httpErrorIf(!process.env.RIWAQ_PAYMENT_API_KEY, 1, 'RIWAQ_PAYMENT_API_KEY is required in external payment mode.', 'missing_payment_api_key');
    paymentProvider = new HttpPaymentProvider({
      name: 'مزود الدفع الخارجي',
      createUrl: process.env.RIWAQ_PAYMENT_CREATE_URL,
      refundUrl: process.env.RIWAQ_PAYMENT_REFUND_URL,
      apiKey: process.env.RIWAQ_PAYMENT_API_KEY,
    });
  }
  const dataDirectory = path.resolve(ROOT, process.env.RIWAQ_DATA_DIR || 'data');
  const uploadsDirectory = path.resolve(ROOT, process.env.RIWAQ_UPLOADS_DIR || 'uploads');
  await mkdir(dataDirectory, { recursive: true, mode: 0o700 });
  const dbFile = path.join(dataDirectory, 'riwaq.sqlite3');
  const restoredInfo = await applyPendingRestore(dataDirectory, dbFile);
  if (restoredInfo?.applied) console.log(`Database restored from a backup; the previous database is in backups/${restoredInfo.replaced}`);
  if (restoredInfo && !restoredInfo.applied) console.error('A queued restore was set aside:', restoredInfo.error);
  let stop = () => {};
  const { server, db } = await createRiwaqApp({
    dbPath: dbFile,
    dataDirectory,
    restoredInfo,
    // The hosting starts the app again after it exits, and that start swaps the copy in.
    onRestoreReady: () => {
      console.log('Restore confirmed: stopping so the next start uses the backup.');
      stop();
      setTimeout(() => process.exit(0), 1500);
    },
    uploadsDirectory,
    log: console.log,
    paymentProvider,
  });
  const host = process.env.RIWAQ_HOST || process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  const port = Number(process.env.PORT || process.env.RIWAQ_PORT || 4173);
  httpErrorIf(!Number.isSafeInteger(port) || port < 1 || port > 65535, 1, 'RIWAQ_PORT must be a valid TCP port.');
  server.listen(port, host, () => {
    console.log(`Ons is listening on ${host}:${port}`);
    console.log(`Payment mode: ${{ external: 'external', thawani: 'Thawani live (real charges)' }[process.env.RIWAQ_PAYMENT_MODE] || 'sandbox (no real charges)'}.`);
  });
  const backup = () => backupDatabase(db, path.join(dataDirectory, 'backups'))
    .then((name) => { if (name) console.log(`Database backup saved: ${name}`); })
    .catch((error) => console.error('Database backup failed:', error.message));
  backup();
  const backupTimer = setInterval(backup, 60 * 60 * 1000);
  backupTimer.unref();
  const close = () => {
    clearInterval(backupTimer);
    server.close(() => db.close());
  };
  stop = close;
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch((error) => {
    console.error('Unable to start Ons:', error.message);
    process.exitCode = 1;
  });
}
