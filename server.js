import { createHash, createHmac, randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { Configuration, SendApi } from 'hostinger-mail-api-sdk';
import { ensureEnterpriseSchema, handleEnterpriseApi } from './enterprise/enterprise.js';
import { createThawaniCredentialStore, ensureThawaniSchema } from './enterprise/thawani.js';
import { createAdminTwoFactor, ensureAdminTwoFactorSchema } from './admin-two-factor.js';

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
const MAX_OWNER_APPLICATION_IMAGES = 8;
const MAX_OWNER_APPLICATION_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_OWNER_APPLICATION_JSON_BYTES = MAX_JSON_BYTES
  + Math.ceil(MAX_OWNER_APPLICATION_IMAGES * MAX_OWNER_APPLICATION_IMAGE_BYTES * 4 / 3);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const REVIEW_CATEGORY_KEYS = ['staff_interaction', 'facilities_services', 'cleanliness', 'location', 'photo_accuracy', 'owner_response_time'];
const AD_PLACEMENTS = new Set(['search_top', 'search_inline', 'offers']);
const LEGAL_DOCUMENT_KEYS = new Set(['privacy-policy', 'terms', 'owner-terms', 'disclaimer']);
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
];

const INITIAL_VENUE_TYPES = ['قاعة مناسبات', 'قصر أفراح', 'حديقة مناسبات', 'استراحة'];

const INITIAL_VENUES = [
  { id: 'v1', name: 'قصر الياسمين', city: 'مسقط', area: 'العذيبة', capacity: 400, price: 420, rating: 4.9, reviews: 86, type: 'قصر أفراح', features: ['قاعة نسائية', 'مواقف واسعة', 'ضيافة'], market_code: 'OM' },
  { id: 'v2', name: 'قاعة اللؤلؤة', city: 'مسقط', area: 'بوشر', capacity: 220, price: 285, rating: 4.8, reviews: 54, type: 'قاعة مناسبات', features: ['مسرح', 'تجهيزات صوتية', 'قاعة مستقلة'], market_code: 'OM' },
  { id: 'v3', name: 'حدائق المرجان', city: 'صلالة', area: 'السعادة', capacity: 160, price: 190, rating: 4.7, reviews: 39, type: 'حديقة مناسبات', features: ['جلسات خارجية', 'تنسيق ورود', 'مواقف'], market_code: 'OM' },
  { id: 'v4', name: 'دار الصفوة', city: 'صحار', area: 'الهمبار', capacity: 280, price: 220, rating: 4.6, reviews: 27, type: 'قاعة مناسبات', features: ['قاعة متعددة الاستخدام', 'خدمات ضيافة'], market_code: 'OM' },
  { id: 'v5', name: 'روضة الوصال', city: 'مسقط', area: 'المعبيلة', capacity: 180, price: 160, rating: 4.5, reviews: 18, type: 'حديقة مناسبات', features: ['حديقة خاصة', 'إطلالة جميلة', 'منطقة أطفال'], market_code: 'OM' },
];

export class HttpError extends Error {
  constructor(status, message, code = 'request_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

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
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  return timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

function otpReceiptSecret() {
  return process.env.RIWAQ_OTP_SECRET || process.env.RIWAQ_ADMIN_PASSWORD || 'ons-otp-verification-v1';
}

function createOtpReceipt({ channel, identifier, code, expiresAt }) {
  const payload = Buffer.from(JSON.stringify({
    v: 1,
    channel,
    identifier,
    codeHash: hash(code),
    expiresAt,
  })).toString('base64url');
  const signature = createHmac('sha256', otpReceiptSecret()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function validateOtpReceipt(receipt, channel, identifier, code) {
  if (typeof receipt !== 'string') return false;
  const parts = receipt.split('.');
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  const expected = createHmac('sha256', otpReceiptSecret()).update(payload).digest('base64url');
  if (!secureEqual(signature, expected)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.v === 1
      && data.channel === channel
      && data.identifier === identifier
      && data.expiresAt > Math.floor(getNow().getTime() / 1000)
      && secureEqual(data.codeHash, hash(code));
  } catch {
    return false;
  }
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

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (/^968\d{8}$/.test(digits)) return `+${digits}`;
  if (/^\d{8}$/.test(digits)) return `+968${digits}`;
  return digits;
}

async function sendTwilioSms({ identifier, code, config, fetchImpl, allowDevelopmentCode }) {
  const { accountSid = '', authToken = '', fromNumber = '', messagingServiceSid = '' } = config;
  const hasConfiguration = Boolean(accountSid || authToken || fromNumber || messagingServiceSid);
  if (!hasConfiguration && allowDevelopmentCode) return { sent: false, development: true };
  if (!accountSid || !authToken || Boolean(fromNumber) === Boolean(messagingServiceSid)) {
    throw new HttpError(503, 'خدمة إرسال SMS غير مفعّلة. استخدم البريد الإلكتروني للتسجيل أو فعّل Twilio في إعدادات الاستضافة.', 'sms_not_configured');
  }
  if (!/^AC[0-9a-f]{32}$/i.test(accountSid)
      || (fromNumber && !/^\+[1-9]\d{7,14}$/.test(fromNumber))
      || (messagingServiceSid && !/^MG[0-9a-f]{32}$/i.test(messagingServiceSid))) {
    throw new HttpError(503, 'إعدادات Twilio غير صالحة. تحققي من معرّف الحساب والمرسل.', 'sms_configuration_error');
  }

  const form = new URLSearchParams({ To: identifier, Body: `رمز التحقق الخاص بك في أنس هو ${code}. صالح لمدة 10 دقائق.` });
  if (messagingServiceSid) form.set('MessagingServiceSid', messagingServiceSid);
  else form.set('From', fromNumber);
  let response;
  try {
    response = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new HttpError(502, 'تعذر الاتصال بخدمة إرسال SMS. حاول مرة أخرى.', 'sms_delivery_failed');
  }
  if (!response.ok) {
    throw new HttpError(502, 'رفضت خدمة SMS إرسال الرمز. تحقق من إعداد Twilio وحاول مرة أخرى.', 'sms_delivery_failed');
  }
  return { sent: true, development: false };
}

async function sendEmailOtp({ identifier, code, fetchImpl }) {
  const mailApiToken = String(process.env.HOSTINGER_MAIL_API_TOKEN || '').trim();
  const mailboxResourceId = String(process.env.HOSTINGER_MAILBOX_RESOURCE_ID || '').trim();
  if (mailApiToken && mailboxResourceId) {
    try {
      const configuration = new Configuration({ accessToken: mailApiToken });
      await new SendApi(configuration).sendEmail(mailboxResourceId, {
        to: [identifier],
        displayName: 'ONS',
        subject: 'رمز التحقق لتسجيل الدخول إلى أنس',
        text: `رمز التحقق هو ${code}. صالح لمدة 10 دقائق ولا تشارك الرمز مع أي شخص.`,
      });
      return { sent: true, development: false };
    } catch {
      throw new HttpError(502, 'رفضت خدمة بريد Hostinger إرسال رمز التحقق. حاول مرة أخرى.', 'email_delivery_failed');
    }
  }
  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPassword = String(process.env.SMTP_PASSWORD || '').trim();
  if (smtpHost && smtpUser && smtpPassword) {
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = process.env.SMTP_SECURE === undefined
      ? port === 465
      : process.env.SMTP_SECURE === 'true';
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port,
      secure,
      auth: { user: smtpUser, pass: smtpPassword },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
    });
    try {
      await transporter.sendMail({
        from: String(process.env.MAIL_FROM || smtpUser),
        to: identifier,
        subject: 'رمز التحقق لتسجيل الدخول إلى أنس',
        text: `رمز التحقق هو ${code}. صالح لمدة 10 دقائق ولا تشارك الرمز مع أي شخص.`,
      });
      return { sent: true, development: false };
    } catch {
      throw new HttpError(502, 'رفض خادم SMTP إرسال رمز التحقق. تحقق من إعدادات حساب البريد وحاول مرة أخرى.', 'email_delivery_failed');
    }
  }
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.RESEND_FROM || 'ONS <noreply@alaq.site>').trim();
  if (!apiKey) {
    throw new HttpError(503, 'خدمة إرسال البريد غير مفعّلة على الخادم. استخدم رقم الهاتف أو راجع إعداد مزود البريد.', 'email_not_configured');
  }
  const response = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [identifier],
      subject: 'رمز التحقق لتسجيل الدخول إلى أنس',
      text: `رمز التحقق هو ${code}. صالح لمدة 10 دقائق ولا تشارك الرمز مع أي شخص.`,
    }),
  });
  if (!response.ok) {
    throw new HttpError(502, 'رفض مزود البريد إرسال رمز التحقق. حاول مرة أخرى أو استخدم رقم الهاتف.', 'email_delivery_failed');
  }
  return { sent: true, development: false };
}

function validatePassword(password, minimum = 8) {
  if (typeof password !== 'string' || password.length < minimum || password.length > 200) {
    throw new HttpError(400, `يجب أن تتكون كلمة المرور من ${minimum} حروف على الأقل.`, 'invalid_password');
  }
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
    price: Number(booking.price),
    tax: Number(booking.tax),
    extra: Number(booking.extra),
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
    packages: Number(row.setup_complete) === 0
      ? []
      : Array.isArray(packages) && packages.length ? packages : defaultVenuePackages(row.price),
    image: row.image_path || '',
    is_featured: Boolean(row.is_featured),
    status: row.status,
  } : null;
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

function validateOwnerApplication(application = {}) {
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
  const ownerPhone = normalizePhone(application.owner_phone);
  httpErrorIf(!/^\+968\d{8}$/.test(ownerPhone), 400, 'رقم هاتف المالك العُماني غير صالح.', 'invalid_owner_phone');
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

function hasUserRole(db, userId, primaryRole, role) {
  return primaryRole === role || Boolean(db.prepare('SELECT 1 FROM user_roles WHERE user_id=? AND role=?').get(userId, role));
}

function userRoles(db, userId, primaryRole) {
  return [...new Set([primaryRole, ...db.prepare('SELECT role FROM user_roles WHERE user_id=? ORDER BY role').all(userId).map((row) => row.role)])];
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

function migrateUserRoles(db) {
  const schema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get().sql;
  const oldConstraint = /CHECK\s*\(\s*role\s+IN\s*\(\s*'admin'\s*,\s*'owner'\s*,\s*'customer'\s*\)\s*\)/i;
  const newConstraint = /CHECK\s*\(\s*role\s+IN\s*\(\s*'admin'\s*,\s*'owner'\s*,\s*'customer'\s*,\s*'provider'\s*\)\s*\)/i;
  if (newConstraint.test(schema)) return;
  if (!oldConstraint.test(schema)) throw new Error('Unsupported users role constraint; migration was not performed.');
  const tableName = /^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:"users"|`users`|\[users\]|users)(?=\s*\()/i;
  if (!tableName.test(schema)) throw new Error('Unsupported users table definition; migration was not performed.');
  const replacement = schema.replace(tableName, 'CREATE TABLE users_role_migration')
    .replace(oldConstraint, "CHECK (role IN ('admin', 'owner', 'customer', 'provider'))");
  const objects = db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='users' AND type IN ('index','trigger') AND sql IS NOT NULL").all();
  const columns = db.prepare('PRAGMA table_xinfo(users)').all()
    .filter((column) => column.hidden === 0)
    .map((column) => `"${column.name.replaceAll('"', '""')}"`).join(',');
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Existing database contains foreign key errors; migration was not performed.');
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    dbTransaction(db, () => {
      db.exec(replacement);
      db.exec(`INSERT INTO users_role_migration (${columns}) SELECT ${columns} FROM users`);
      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_role_migration RENAME TO users');
      for (const object of objects) db.exec(object.sql);
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Users migration would violate foreign keys.');
    });
  } finally {
    db.exec('PRAGMA foreign_keys=ON');
  }
}

function createSchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'owner', 'customer', 'provider')),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS owner_applications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      owner_type TEXT NOT NULL,
      owner_full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      bank_account_number TEXT NOT NULL,
      bank_alias TEXT NOT NULL,
      bank_iban TEXT NOT NULL DEFAULT '',
      account_holder_english TEXT NOT NULL,
      venue_name_ar TEXT NOT NULL,
      venue_name_en TEXT NOT NULL,
      venue_description_ar TEXT NOT NULL DEFAULT '',
      venue_description_en TEXT NOT NULL DEFAULT '',
      property_email TEXT NOT NULL DEFAULT '',
      license_number TEXT NOT NULL,
      contact_phone_1 TEXT NOT NULL,
      contact_phone_2 TEXT NOT NULL DEFAULT '',
      property_type TEXT NOT NULL,
      country TEXT NOT NULL,
      governorate TEXT NOT NULL,
      city TEXT NOT NULL,
      village TEXT NOT NULL,
      map_url TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      venue_area REAL NOT NULL,
      rooms INTEGER NOT NULL,
      bathrooms INTEGER NOT NULL,
      amenities TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS owner_application_media (
      id TEXT PRIMARY KEY,
      application_id TEXT NOT NULL REFERENCES owner_applications(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL CHECK (size > 0),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS owner_application_media_application
      ON owner_application_media(application_id, created_at);

    CREATE TABLE IF NOT EXISTS provider_applications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      provider_full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      service_type TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      bank_account_number TEXT NOT NULL,
      bank_alias TEXT NOT NULL,
      bank_iban TEXT NOT NULL DEFAULT '',
      account_holder_english TEXT NOT NULL,
      has_commercial_record INTEGER NOT NULL CHECK (has_commercial_record IN (0,1)),
      commercial_record_number TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_role TEXT NOT NULL DEFAULT '',
      csrf_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS user_roles (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner', 'provider')),
      granted_at TEXT NOT NULL,
      PRIMARY KEY (user_id, role)
    );

    CREATE TABLE IF NOT EXISTS markets (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      currency_code TEXT NOT NULL,
      symbol TEXT NOT NULL,
      tax REAL NOT NULL DEFAULT 0 CHECK (tax >= 0 AND tax <= 50),
      time_zone TEXT NOT NULL,
      cities TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS venues (
      id TEXT PRIMARY KEY,
      venue_number TEXT NOT NULL DEFAULT '',
      license_number TEXT NOT NULL DEFAULT '',
      governorate TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      area TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity > 0),
      price REAL NOT NULL CHECK (price > 0),
      setup_complete INTEGER NOT NULL DEFAULT 1 CHECK (setup_complete IN (0, 1)),
      booking_start TEXT NOT NULL DEFAULT '17:00',
      booking_end TEXT NOT NULL DEFAULT '23:00',
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      packages TEXT NOT NULL DEFAULT '[]',
      latitude REAL,
      longitude REAL,
      rating REAL NOT NULL DEFAULT 0 CHECK (rating >= 0 AND rating <= 5),
      reviews INTEGER NOT NULL DEFAULT 0 CHECK (reviews >= 0),
      type TEXT NOT NULL,
      features TEXT NOT NULL DEFAULT '[]',
      policies TEXT NOT NULL DEFAULT '',
      change_policy TEXT NOT NULL DEFAULT '',
      installment_details TEXT NOT NULL DEFAULT '',
      market_code TEXT NOT NULL REFERENCES markets(code),
      owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'review', 'inactive')),
      image_path TEXT,
      is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1)),
      offer_title TEXT NOT NULL DEFAULT '',
      offer_description TEXT NOT NULL DEFAULT '',
      offer_expires_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS venues_owner ON venues(owner_id);
    CREATE INDEX IF NOT EXISTS venues_market_status ON venues(market_code, status);

    CREATE TABLE IF NOT EXISTS venue_types (
      name TEXT PRIMARY KEY COLLATE NOCASE,
      position INTEGER NOT NULL UNIQUE,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_gateways (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      provider TEXT NOT NULL CHECK (provider IN ('thawani', 'custom')),
      active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS venue_media (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('image', 'attachment')),
      name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL CHECK (size > 0),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS venue_media_venue ON venue_media(venue_id, created_at);

    CREATE TABLE IF NOT EXISTS venue_edit_drafts (
      venue_id TEXT PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('editing', 'pending')),
      revision TEXT NOT NULL,
      base_json TEXT NOT NULL,
      draft_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS venue_draft_uploads (
      path TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1))
    );
    CREATE TABLE IF NOT EXISTS venue_edit_uploads (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL REFERENCES users(id),
      venue_id TEXT NOT NULL REFERENCES venues(id),
      date TEXT NOT NULL,
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      guests INTEGER NOT NULL CHECK (guests > 0),
      package TEXT NOT NULL,
      price REAL NOT NULL CHECK (price > 0),
      extra REAL NOT NULL DEFAULT 0 CHECK (extra >= 0),
      tax REAL NOT NULL CHECK (tax >= 0),
      total REAL NOT NULL CHECK (total > 0),
      currency TEXT NOT NULL,
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      status TEXT NOT NULL CHECK (status IN ('pending', 'awaiting_payment', 'confirmed', 'rejected', 'cancelled')),
      payment_status TEXT NOT NULL CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
      provider_reference TEXT,
      rejection_reason TEXT,
      cancellation_reason TEXT,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bookings_customer ON bookings(customer_id, created_at);
    CREATE INDEX IF NOT EXISTS bookings_venue_date ON bookings(venue_id, date, start, end);

    CREATE TABLE IF NOT EXISTS venue_unavailable_dates (
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (venue_id, date)
    );
    CREATE INDEX IF NOT EXISTS venue_unavailable_date ON venue_unavailable_dates(date);

    CREATE TABLE IF NOT EXISTS ads (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      placement TEXT NOT NULL CHECK (placement IN ('search_top', 'search_inline', 'offers')),
      starts_on TEXT NOT NULL,
      ends_on TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'paused')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ads_placement_status_dates ON ads(placement,status,starts_on,ends_on);
    CREATE INDEX IF NOT EXISTS ads_venue ON ads(venue_id);

    CREATE TABLE IF NOT EXISTS favorites (
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (customer_id, venue_id)
    );

    CREATE TABLE IF NOT EXISTS reviews (
      booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      criteria TEXT NOT NULL DEFAULT '{}',
      message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      customer_id TEXT NOT NULL REFERENCES users(id),
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS support_status ON support_tickets(status, created_at);

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES users(id),
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS contact_customer ON contact_messages(customer_id, created_at);

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      detail TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, read, created_at);

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id TEXT REFERENCES users(id),
      action TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS legal_documents (
      document_key TEXT PRIMARY KEY CHECK (document_key IN ('privacy-policy','terms','owner-terms','disclaimer')),
      sections TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS payment_attempts (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','paid','failed','refunded')),
      amount REAL NOT NULL CHECK (amount >= 0),
      currency TEXT NOT NULL,
      provider_reference TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS owner_payouts (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id),
      owner_id TEXT NOT NULL REFERENCES users(id),
      amount REAL NOT NULL CHECK (amount > 0),
      currency TEXT NOT NULL,
      transfer_date TEXT NOT NULL,
      reference TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS owner_payouts_venue_owner ON owner_payouts(venue_id, owner_id, transfer_date);
    CREATE INDEX IF NOT EXISTS owner_payouts_owner ON owner_payouts(owner_id, transfer_date);

    CREATE TABLE IF NOT EXISTS verification_codes (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL CHECK (channel IN ('email','phone')),
      identifier_hash TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('login','register','verify')),
      attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS verification_codes_lookup ON verification_codes(channel,identifier_hash,expires_at);

    CREATE TABLE IF NOT EXISTS provider_category_types (
      key TEXT PRIMARY KEY COLLATE NOCASE,
      name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      position INTEGER NOT NULL UNIQUE,
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS provider_categories (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      PRIMARY KEY (user_id, category)
    );
    CREATE TABLE IF NOT EXISTS provider_services (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES users(id),
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      vehicle_type TEXT NOT NULL DEFAULT '',
      decoration_package TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL CHECK (price > 0),
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      cancellation_policy TEXT NOT NULL CHECK (cancellation_policy IN ('non_refundable', 'deadline')),
      cancellation_days INTEGER NOT NULL CHECK (cancellation_days BETWEEN 1 AND 365),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS provider_services_owner ON provider_services(provider_id);
    CREATE TABLE IF NOT EXISTS provider_unavailable_dates (
      provider_id TEXT NOT NULL REFERENCES users(id),
      date TEXT NOT NULL,
      PRIMARY KEY (provider_id, date)
    );
    CREATE TABLE IF NOT EXISTS provider_commissions (
      provider_id TEXT PRIMARY KEY REFERENCES users(id),
      rate REAL NOT NULL CHECK (rate >= 0 AND rate <= 100)
    );
    CREATE TABLE IF NOT EXISTS provider_portfolio_media (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      service_id TEXT REFERENCES provider_services(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL CHECK (size > 0),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS provider_portfolio_provider ON provider_portfolio_media(provider_id,status);
    CREATE TABLE IF NOT EXISTS service_bookings (
      id TEXT PRIMARY KEY,
      service_id TEXT NOT NULL REFERENCES provider_services(id),
      provider_id TEXT NOT NULL REFERENCES users(id),
      customer_id TEXT NOT NULL REFERENCES users(id),
      venue_booking_id TEXT REFERENCES bookings(id),
      service_name TEXT NOT NULL,
      service_description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      vehicle_type TEXT NOT NULL DEFAULT '',
      decoration_package TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL,
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      price REAL NOT NULL,
      commission_rate REAL NOT NULL,
      cancellation_policy TEXT NOT NULL,
      cancellation_days INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','awaiting_payment','confirmed','rejected','cancelled')),
      payment_status TEXT NOT NULL CHECK (payment_status IN ('unpaid','paid','refunded')),
      payment_reference TEXT NOT NULL DEFAULT '',
      refund_amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS service_bookings_provider_date
      ON service_bookings(provider_id,date) WHERE status IN ('pending','awaiting_payment','confirmed');
    CREATE INDEX IF NOT EXISTS service_bookings_venue_booking
      ON service_bookings(venue_booking_id,customer_id);
    CREATE TABLE IF NOT EXISTS service_reviews (
      booking_id TEXT PRIMARY KEY REFERENCES service_bookings(id),
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS service_payouts (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES users(id),
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      reference TEXT NOT NULL COLLATE NOCASE,
      transfer_date TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      UNIQUE (provider_id, reference)
    );
  `);
  migrateUserRoles(db);
  const sessionColumns = new Set(db.prepare('PRAGMA table_info(sessions)').all().map((column) => column.name));
  if (!sessionColumns.has('session_role')) db.exec("ALTER TABLE sessions ADD COLUMN session_role TEXT NOT NULL DEFAULT ''");
  if (!sessionColumns.has('display_id')) db.exec("ALTER TABLE sessions ADD COLUMN display_id TEXT NOT NULL DEFAULT ''");
  if (!sessionColumns.has('user_agent')) db.exec("ALTER TABLE sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT ''");
  db.exec("UPDATE sessions SET display_id=lower(hex(randomblob(16))) WHERE display_id=''");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS sessions_display_id ON sessions(display_id) WHERE display_id<>''");
  for (const [table, definitions] of [
    ['owner_applications', [
      ['property_email', "TEXT NOT NULL DEFAULT ''"],
    ]],
  ]) {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
      const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
      for (const [name, definition] of definitions) {
        if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      }
    }
  }
  for (const table of ['provider_services', 'service_bookings']) {
    const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
    for (const column of ['vehicle_type', 'decoration_package']) {
      if (!columns.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
    }
    for (const table of ['bookings', 'service_bookings']) {
      const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
      if (!columns.has('cancellation_allowed')) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN cancellation_allowed INTEGER NOT NULL DEFAULT 1 CHECK (cancellation_allowed IN (0,1))`);
      }
    }
    if (table === 'provider_services' && !columns.has('commission_rate')) {
      db.exec('ALTER TABLE provider_services ADD COLUMN commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100)');
      db.exec(`UPDATE provider_services SET commission_rate=COALESCE(
        (SELECT rate FROM provider_commissions WHERE provider_commissions.provider_id=provider_services.provider_id),10
      )`);
    }
    const serviceBookingColumns = new Set(db.prepare('PRAGMA table_info(service_bookings)').all().map((column) => column.name));
    if (!serviceBookingColumns.has('service_description')) {
      db.exec("ALTER TABLE service_bookings ADD COLUMN service_description TEXT NOT NULL DEFAULT ''");
    }
  }
  const serviceReviewColumns = new Set(db.prepare('PRAGMA table_info(service_reviews)').all().map((column) => column.name));
  if (!serviceReviewColumns.has('status')) {
    db.exec("ALTER TABLE service_reviews ADD COLUMN status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected'))");
  }
  if (!serviceReviewColumns.has('rejection_reason')) {
    db.exec("ALTER TABLE service_reviews ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT ''");
  }
  db.exec('DROP TABLE IF EXISTS booking_messages');
  db.prepare(`DELETE FROM notifications WHERE title='رسالة جديدة عن حجزك'`).run();
  const venueTypeColumnNames = new Set(db.prepare('PRAGMA table_info(venue_types)').all().map((column) => column.name));
  if (!venueTypeColumnNames.has('active')) {
    db.exec('ALTER TABLE venue_types ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))');
  }
  if (!venueTypeColumnNames.has('deleted')) {
    db.exec('ALTER TABLE venue_types ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1))');
  }
  const userColumnNames = new Set(db.prepare('PRAGMA table_info(users)').all().map((column) => column.name));
  if (!userColumnNames.has('phone')) {
    db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
  }
  if (!userColumnNames.has('email_verified')) {
    db.exec("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0,1))");
  }
  if (!userColumnNames.has('phone_verified')) {
    db.exec("ALTER TABLE users ADD COLUMN phone_verified INTEGER NOT NULL DEFAULT 0 CHECK (phone_verified IN (0,1))");
  }
  const venueColumns = db.prepare('PRAGMA table_info(venues)').all();
  if (!venueColumns.some((column) => column.name === 'governorate')) {
    db.exec("ALTER TABLE venues ADD COLUMN governorate TEXT NOT NULL DEFAULT ''");
  }
  const bookingColumnNames = new Set(db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name));
  for (const [name, definition] of [
    ['deposit', 'REAL NOT NULL DEFAULT 0 CHECK (deposit >= 0)'],
    ['deposit_status', "TEXT NOT NULL DEFAULT ''"],
    ['damage_claim', 'REAL NOT NULL DEFAULT 0 CHECK (damage_claim >= 0)'],
    ['damage_reason', "TEXT NOT NULL DEFAULT ''"],
    ['damage_awarded', 'REAL NOT NULL DEFAULT 0 CHECK (damage_awarded >= 0)'],
    ['refund_due', 'REAL NOT NULL DEFAULT 0 CHECK (refund_due >= 0)'],
    ['refund_status', "TEXT NOT NULL DEFAULT ''"],
    ['refund_reference', "TEXT NOT NULL DEFAULT ''"],
    ['cancellation_policy', "TEXT NOT NULL DEFAULT 'non_refundable'"],
    ['cancellation_days', 'INTEGER NOT NULL DEFAULT 1'],
    ['rental_refund', 'REAL NOT NULL DEFAULT 0 CHECK (rental_refund >= 0)'],
  ]) {
    if (!bookingColumnNames.has(name)) db.exec(`ALTER TABLE bookings ADD COLUMN ${name} ${definition}`);
  }
  if (!bookingColumnNames.has('payment_method')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_method TEXT NOT NULL DEFAULT ''");
  }
  if (!bookingColumnNames.has('payment_receipt')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_receipt TEXT NOT NULL DEFAULT ''");
  }
  if (!bookingColumnNames.has('payment_review_status')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_review_status TEXT NOT NULL DEFAULT ''");
  }
  if (!bookingColumnNames.has('payment_review_reason')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_review_reason TEXT NOT NULL DEFAULT ''");
  }
  if (!bookingColumnNames.has('commission_rate')) {
    db.exec("ALTER TABLE bookings ADD COLUMN commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100)");
    db.exec(`UPDATE bookings SET commission_rate=COALESCE(
      (SELECT commission_rate FROM venues WHERE venues.id=bookings.venue_id),10
    )`);
  }
  const venueColumnNames = new Set(db.prepare('PRAGMA table_info(venues)').all().map((column) => column.name));
  for (const [name, definition] of [
    ['venue_number', "TEXT NOT NULL DEFAULT ''"],
    ['license_number', "TEXT NOT NULL DEFAULT ''"],
    ['policies', "TEXT NOT NULL DEFAULT ''"],
    ['change_policy', "TEXT NOT NULL DEFAULT ''"],
    ['installment_details', "TEXT NOT NULL DEFAULT ''"],
    ['packages', "TEXT NOT NULL DEFAULT '[]'"],
    ['booking_start', "TEXT NOT NULL DEFAULT '17:00'"],
    ['booking_end', "TEXT NOT NULL DEFAULT '23:00'"],
    ['deposit', 'REAL NOT NULL DEFAULT 0 CHECK (deposit >= 0)'],
    ['cancellation_policy', "TEXT NOT NULL DEFAULT 'non_refundable'"],
    ['cancellation_days', 'INTEGER NOT NULL DEFAULT 1'],
    ['commission_rate', 'REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100)'],
    ['latitude', 'REAL'],
    ['longitude', 'REAL'],
    ['is_featured', 'INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1))'],
    ['offer_title', "TEXT NOT NULL DEFAULT ''"],
    ['offer_description', "TEXT NOT NULL DEFAULT ''"],
    ['offer_expires_at', "TEXT NOT NULL DEFAULT ''"],
    ['bank_name', "TEXT NOT NULL DEFAULT ''"],
    ['bank_account_name', "TEXT NOT NULL DEFAULT ''"],
    ['bank_iban', "TEXT NOT NULL DEFAULT ''"],
    ['setup_complete', 'INTEGER NOT NULL DEFAULT 1 CHECK (setup_complete IN (0, 1))'],
  ]) {
    if (!venueColumnNames.has(name)) db.exec(`ALTER TABLE venues ADD COLUMN ${name} ${definition}`);
  }
  let venueNumber = Number(db.prepare(`SELECT MAX(CAST(SUBSTR(venue_number,5) AS INTEGER)) AS number
    FROM venues WHERE venue_number GLOB 'ONS-[0-9]*'`).get().number) || 0;
  const assignVenueNumber = db.prepare('UPDATE venues SET venue_number=? WHERE id=?');
  for (const row of db.prepare("SELECT id FROM venues WHERE venue_number='' ORDER BY created_at,id").all()) {
    venueNumber += 1;
    assignVenueNumber.run(`ONS-${String(venueNumber).padStart(6, '0')}`, row.id);
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS venues_number_unique ON venues(venue_number) WHERE venue_number <> ''");
  if (!venueColumnNames.has('commission_rate')) {
    const hasLegacyPlanTables = db.prepare(`SELECT COUNT(*) AS count FROM sqlite_master
      WHERE type='table' AND name IN ('subscriptions','subscription_plans')`).get().count === 2;
    if (hasLegacyPlanTables) {
      db.exec(`UPDATE venues SET commission_rate=COALESCE(
        (SELECT p.commission_rate FROM subscriptions s
         JOIN subscription_plans p ON p.plan=s.plan WHERE s.owner_id=venues.owner_id),
        10
      )`);
    } else if (userColumnNames.has('commission_rate')) {
      db.exec(`UPDATE venues SET commission_rate=COALESCE(
        (SELECT u.commission_rate FROM users u WHERE u.id=venues.owner_id),10
      )`);
    }
  }
  db.exec('DROP TABLE IF EXISTS subscriptions; DROP TABLE IF EXISTS subscription_plans;');
  const reviewColumnNames = new Set(db.prepare('PRAGMA table_info(reviews)').all().map((column) => column.name));
  if (!reviewColumnNames.has('criteria')) db.exec("ALTER TABLE reviews ADD COLUMN criteria TEXT NOT NULL DEFAULT '{}'");
}

function seedInitialData(db) {
  const insertMarket = db.prepare(`INSERT OR IGNORE INTO markets(code,name,currency_code,symbol,tax,time_zone,cities,active) VALUES(?,?,?,?,?,?,?,?)`);
  for (const market of INITIAL_MARKETS) {
    insertMarket.run(market.code, market.name, market.currency_code, market.symbol, market.tax, market.time_zone, JSON.stringify(market.cities), market.active);
  }
  db.prepare('UPDATE markets SET cities=? WHERE code=?').run(JSON.stringify(OMAN_WILAYAS), 'OM');
  const legacyVenues = db.prepare("SELECT id,city FROM venues WHERE governorate=''").all();
  const setGovernorate = db.prepare('UPDATE venues SET governorate=? WHERE id=?');
  for (const venue of legacyVenues) {
    const governorate = inferOmanGovernorate(venue.city);
    if (governorate) setGovernorate.run(governorate, venue.id);
  }
  const count = db.prepare('SELECT COUNT(*) AS count FROM venues').get().count;
  if (Number(count) > 0) return;
  const insertVenue = db.prepare(`INSERT INTO venues(id,venue_number,governorate,name,city,area,capacity,price,rating,reviews,type,features,market_code,owner_id,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,'active',?,?)`);
  const timestamp = now();
  for (const venue of INITIAL_VENUES) {
    insertVenue.run(venue.id, nextVenueNumber(db), inferOmanGovernorate(venue.city), venue.name, venue.city, venue.area, venue.capacity, venue.price, venue.rating, venue.reviews, venue.type, JSON.stringify(venue.features), venue.market_code, timestamp, timestamp);
  }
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

function httpErrorIf(condition, status, message, code = 'request_error') {
  if (condition) throw new HttpError(status, message, code);
}

function requireRole(user, roles) {
  httpErrorIf(!roles.includes(user.role), 403, 'لا تملك صلاحية تنفيذ هذا الإجراء.', 'forbidden');
}

function loadLegalDocuments(db) {
  return Object.fromEntries(db.prepare('SELECT document_key,sections,updated_at FROM legal_documents').all()
    .map((row) => [row.document_key, { sections: masculinizeArabic(safeJson(row.sections)), updated_at: row.updated_at }]));
}

const DEFAULT_PLATFORM_SETTINGS = {
  platform_name: 'أنس',
  support_email: 'support@riwaq.local',
  default_language: 'ar',
  timezone: 'Asia/Muscat',
  allow_registration: true,
  require_email_verification: false,
  require_phone_verification: false,
  maintenance_mode: false,
  auto_approve_venues: false,
  auto_approve_bookings: false,
  allow_guest_checkout: false,
  allow_cancellations: true,
  cancellation_window_days: 0,
  service_booking_enabled: true,
  session_days: 7,
  login_attempt_limit: 8,
  password_min_length: 12,
  notify_admin_new_booking: true,
  notify_admin_new_venue: true,
  notify_admin_support: true,
  notify_owner_booking: true,
  notify_customer_status: true,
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

function dbTransaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = callback();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function createOwnerVenueDraft(db, application, createdAt = now()) {
  if (db.prepare('SELECT 1 FROM venues WHERE owner_id=? LIMIT 1').get(application.user_id)) return null;
  const media = db.prepare(`SELECT id,name,path,mime_type,size,created_at FROM owner_application_media
    WHERE application_id=? ORDER BY created_at,id`).all(application.id);
  const venueId = `v-${randomId(12)}`;
  const features = application.amenities.split(/[,،]/).map((item) => item.trim()).filter(Boolean);
  db.prepare(`INSERT INTO venues(
    id,venue_number,license_number,governorate,name,city,area,capacity,price,packages,latitude,longitude,
    type,features,market_code,owner_id,status,image_path,setup_complete,bank_name,bank_account_name,bank_iban,created_at,updated_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    venueId, nextVenueNumber(db), application.license_number, application.governorate,
    application.venue_name_ar, application.city, application.village, 1, 1, '[]',
    application.latitude, application.longitude, application.property_type, JSON.stringify(features),
    'OM', application.user_id, 'review', media[0]?.path || null, 0,
    application.bank_name, application.account_holder_english, application.bank_iban, createdAt, createdAt,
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
      latitude,longitude,venue_area,rooms,bathrooms,amenities,status,created_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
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
      status='pending',rejection_reason='',created_at=excluded.created_at,reviewed_at=NULL`).run(
      applicationId, userId, application.owner_type, application.owner_full_name, application.phone,
      application.bank_name, application.bank_account_number, application.bank_alias, application.bank_iban,
      application.account_holder_english, application.venue_name_ar, application.venue_name_en,
      application.venue_description_ar, application.venue_description_en, application.property_email,
      application.license_number, application.contact_phone_1, application.contact_phone_2,
      application.property_type, application.country, application.governorate, application.city,
      application.village, application.map_url, application.latitude, application.longitude,
      application.venue_area, application.rooms, application.bathrooms, application.amenities,
      'pending', createdAt,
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
  'image_path', 'setup_complete',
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

function ownerNeedsVenueEdit(db, user, venue) {
  return user.role === 'owner' && (venue.status !== 'review' || Boolean(loadVenueEdit(db, venue.id)));
}

function assertVenueAccess(user, venue) {
  if (user.role === 'admin') return;
  if (user.role === 'owner' && venue?.owner_id === user.id) return;
  throw new HttpError(403, 'لا تملك صلاحية إدارة هذه القاعة.', 'forbidden');
}

function loadVenuePayoutBalances(db, user, currentTime = new Date()) {
  if (!['admin', 'owner'].includes(user.role)) return [];
  const ownerFilter = user.role === 'admin' ? 'WHERE v.owner_id IS NOT NULL' : 'WHERE v.owner_id=?';
  const ownerArgs = user.role === 'admin' ? [] : [user.id];
  return db.prepare(`SELECT v.id AS venue_id,v.name AS venue,v.owner_id,u.name AS owner,
      v.bank_name,v.bank_account_name,v.bank_iban,m.currency_code AS currency,
      COALESCE((SELECT SUM(ROUND(b.total - ROUND(b.total * b.commission_rate / 100, 2), 2))
        FROM bookings b WHERE b.venue_id=v.id AND b.deposit=0 AND b.status='confirmed' AND b.payment_status='paid'),0) AS legacy_earned,
      COALESCE((SELECT SUM(p.amount) FROM owner_payouts p
        WHERE p.venue_id=v.id AND p.owner_id=v.owner_id),0) AS transferred
    FROM venues v JOIN users u ON u.id=v.owner_id JOIN markets m ON m.code=v.market_code
    ${ownerFilter} ORDER BY v.name COLLATE NOCASE`).all(...ownerArgs).map((row) => {
    const bookings = db.prepare(`SELECT b.*,m.time_zone FROM bookings b
      JOIN venues v ON v.id=b.venue_id JOIN markets m ON m.code=v.market_code
      WHERE b.venue_id=? AND b.deposit>0 AND b.payment_status IN ('paid','refunded')`).all(row.venue_id);
    const earned = Math.round(bookings.reduce((sum, booking) => {
      const eligible = booking.status === 'confirmed' && booking.payment_status === 'paid'
        && bookingHasEnded(booking, booking.time_zone, currentTime);
      const retainedCancellation = booking.status === 'cancelled';
      if (!eligible && !retainedCancellation) return sum;
      const rental = Number((booking.total - booking.deposit - booking.rental_refund).toFixed(2));
      const net = Number((rental - Number((rental * booking.commission_rate / 100).toFixed(2))).toFixed(2));
      return sum + net + (eligible ? Number(booking.damage_awarded) : 0);
    }, Number(row.legacy_earned)) * 100) / 100;
    const transferred = Math.round(Number(row.transferred) * 100) / 100;
    const { legacy_earned: _legacyEarned, ...publicRow } = row;
    return {
      ...publicRow,
      earned,
      transferred,
      remaining: Math.round((earned - transferred) * 100) / 100,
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

function loadServiceBalances(db, user, currentTime = new Date()) {
  if (!['provider', 'admin'].includes(user.role)) return [];
  const bookings = db.prepare(`SELECT b.*,u.name AS provider_name FROM service_bookings b
    JOIN users u ON u.id=b.provider_id
    WHERE b.payment_status='paid' AND b.status IN ('confirmed','cancelled')
    ${user.role === 'provider' ? 'AND b.provider_id=?' : ''}`).all(...(user.role === 'provider' ? [user.id] : []));
  const balances = new Map();
  for (const booking of bookings) {
    if (booking.status !== 'cancelled' && !bookingHasEnded(booking, 'Asia/Muscat', currentTime)) continue;
    let balance = balances.get(booking.provider_id);
    if (!balance) {
      balance = { provider_id: booking.provider_id, provider_name: booking.provider_name, gross_cents: 0, commission_cents: 0 };
      balances.set(booking.provider_id, balance);
    }
    const cents = Math.round(booking.price * 100);
    balance.gross_cents += cents;
    balance.commission_cents += Math.round(cents * booking.commission_rate / 100);
  }
  const transferred = db.prepare(`SELECT provider_id,SUM(amount_cents) AS total FROM service_payouts
    ${user.role === 'provider' ? 'WHERE provider_id=?' : ''} GROUP BY provider_id`)
    .all(...(user.role === 'provider' ? [user.id] : []));
  const transferredByProvider = new Map(transferred.map((row) => [row.provider_id, Number(row.total)]));
  return [...balances.values()].map((balance) => {
    const paid = transferredByProvider.get(balance.provider_id) || 0;
    const net = balance.gross_cents - balance.commission_cents;
    return { provider_id: balance.provider_id, provider_name: balance.provider_name,
      gross: balance.gross_cents / 100, commission: balance.commission_cents / 100,
      net: net / 100, transferred: paid / 100, remaining: (net - paid) / 100 };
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

function bookingsConflict(db, venueId, date, start, end, ignoreId = '') {
  return Boolean(db.prepare(`SELECT 1 FROM bookings WHERE venue_id=? AND date=? AND id<>?
    AND status IN ('pending','awaiting_payment','confirmed') AND ? < end AND ? > start LIMIT 1`)
    .get(venueId, date, ignoreId, start, end));
}

function isVenueDateBlocked(db, venueId, date) {
  return Boolean(db.prepare('SELECT 1 FROM venue_unavailable_dates WHERE venue_id=? AND date=?').get(venueId, date));
}

function loadBootstrap(db, user, currentTime = new Date()) {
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
    ? db.prepare(`SELECT venue_id,date FROM venue_unavailable_dates WHERE venue_id IN (${venueIds.map(() => '?').join(',')}) ORDER BY date`).all(...venueIds)
    : [];
  const blockedDatesByVenue = new Map();
  for (const row of blockedDateRows) {
    const dates = blockedDatesByVenue.get(row.venue_id) || [];
    dates.push(row.date);
    blockedDatesByVenue.set(row.venue_id, dates);
  }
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
    if (user.is_guest) {
      delete venue.bank_name;
      delete venue.bank_account_name;
      delete venue.bank_iban;
    }
    return {
      ...venue,
      media: (user.role === 'owner' && edit && edit.owner_id === user.id ? edit.draft.media : (mediaByVenue.get(row.id) || []))
        .filter((item) => !user.is_guest || item.kind === 'image'),
      ...(user.role === 'owner' && edit && edit.owner_id === user.id
        ? { edit_status: edit.status, edit_revision: edit.revision } : {}),
      ...(['owner', 'admin'].includes(user.role) && db.prepare('SELECT 1 FROM venue_edit_uploads WHERE venue_id=?').get(row.id)
        ? { upload_in_progress: true } : {}),
      ...(user.role === 'admin' && edit?.status === 'editing' ? { edit_in_progress: { revision: edit.revision } } : {}),
      ...(user.role === 'admin' && edit?.status === 'pending'
        ? { pending_edit: { revision: edit.revision, fields: edit.draft.fields, media: edit.draft.media } } : {}),
      ...(user.role === 'owner' ? { blocked_dates: blockedDatesByVenue.get(row.id) || [] } : {}),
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
    ? db.prepare(`SELECT m.id,NULL AS booking_id,m.customer_id,m.message,m.status,m.created_at,m.resolved_at,u.name AS customer
        FROM contact_messages m JOIN users u ON u.id=m.customer_id ORDER BY m.created_at DESC LIMIT 300`).all()
    : user.role === 'customer'
      ? db.prepare(`SELECT id,NULL AS booking_id,customer_id,message,status,created_at,resolved_at,? AS customer
          FROM contact_messages WHERE customer_id=? ORDER BY created_at DESC`).all(user.name, user.id)
      : [];
  const users = user.role === 'admin'
    ? db.prepare(`SELECT id,name,email,phone,role,active,email_verified,phone_verified,created_at FROM users ORDER BY created_at DESC LIMIT 500`).all().map((row) => ({
        ...row,
        roles: userRoles(db, row.id, row.role),
        active: Boolean(row.active),
        email_verified: Boolean(row.email_verified),
        phone_verified: Boolean(row.phone_verified),
        session_count: Number(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').get(row.id).n),
      }))
    : [];
  const audit = user.role === 'admin'
    ? db.prepare(`SELECT a.id,a.actor_id,a.action,a.created_at,u.name AS actor FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 200`).all()
      .map((item) => ({ ...item, action: masculinizeArabic(item.action) }))
    : [];
  const today = todayInTimeZone('Asia/Muscat');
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
  const payoutBalances = loadVenuePayoutBalances(db, user, currentTime);
  const ownerPayouts = loadOwnerPayouts(db, user);
  const serviceBalances = loadServiceBalances(db, user, currentTime);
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
      ? db.prepare('SELECT * FROM provider_services WHERE provider_id=? ORDER BY created_at DESC').all(user.id)
      : user.role === 'admin'
        ? db.prepare(`SELECT s.*,u.name AS provider_name,u.email AS provider_email,u.active AS provider_active
            FROM provider_services s JOIN users u ON u.id=s.provider_id
            ORDER BY s.created_at DESC LIMIT 500`).all()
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
    serviceReviewModeration: user.role === 'admin'
      ? db.prepare(`SELECT r.*,b.service_id,b.service_name,b.provider_id,u.name AS customer_name,p.name AS provider_name
          FROM service_reviews r JOIN service_bookings b ON b.id=r.booking_id
          JOIN users u ON u.id=b.customer_id JOIN users p ON p.id=b.provider_id
          ORDER BY r.created_at DESC LIMIT 500`).all()
      : [],
    providerUnavailableDates: user.role === 'provider'
      ? db.prepare('SELECT date FROM provider_unavailable_dates WHERE provider_id=? ORDER BY date').all(user.id).map((row) => row.date)
      : [],
    providerCommissions: user.role === 'admin'
      ? db.prepare(`SELECT u.id,u.name,u.email,u.phone,u.active,c.rate,
          (SELECT COUNT(*) FROM provider_services s WHERE s.provider_id=u.id) AS services_count,
          (SELECT COUNT(*) FROM provider_services s WHERE s.provider_id=u.id AND s.active=1) AS active_services_count
          FROM users u LEFT JOIN provider_commissions c ON c.provider_id=u.id
          WHERE u.role='provider' ORDER BY u.name`).all().map((row) => ({ ...row, active: Boolean(row.active), rate: row.rate === null ? null : Number(row.rate) }))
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
          if (user.role !== 'customer') return booking;
          const { commission_rate: _commission, ...visible } = booking;
          return visible;
        })
      : [],
    legalDocuments: loadLegalDocuments(db),
    platformSettings: user.role === 'admin' ? loadPlatformSettings(db) : undefined,
    providerCategoryTypes: loadProviderCategoryTypes(db),
  };
}

const PANEL_FILES = {
  '/admin': ['admin/index.html', 'text/html; charset=utf-8'],
  '/admin/': ['admin/index.html', 'text/html; charset=utf-8'],
  '/admin/admin.css': ['admin/admin.css', 'text/css; charset=utf-8'],
  '/admin/admin.js': ['admin/admin.js', 'text/javascript; charset=utf-8'],
  '/admin/write-excel-file.min.js': ['node_modules/write-excel-file/bundle/write-excel-file.min.js', 'text/javascript; charset=utf-8'],
};

function renderStaticFile(res, pathname, host = '') {
  const adminHost = (process.env.RIWAQ_ADMIN_HOST || '').trim().toLowerCase();
  const onAdminHost = Boolean(adminHost) && host.toLowerCase() === adminHost;
  const files = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/index.html': ['index.html', 'text/html; charset=utf-8'],
    '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
    '/app-i18n.js': ['app-i18n.js', 'text/javascript; charset=utf-8'],
    '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
    '/hall-hero.svg': ['hall-hero.svg', 'image/svg+xml; charset=utf-8'],
    '/ons-logo.jpg': ['ons-logo.jpg', 'image/jpeg'],
    '/ons-logo-transparent.png': ['ons-logo-transparent.png', 'image/png'],
    '/OneSignalSDKWorker.js': ['OneSignalSDKWorker.js', 'application/javascript; charset=utf-8'],
  };
  // With RIWAQ_ADMIN_HOST set, the panel lives only on that host (served at "/");
  // without it, it is served at /admin on the main host.
  let file;
  if (onAdminHost) file = pathname === '/' || pathname === '/index.html' ? PANEL_FILES['/admin'] : PANEL_FILES[pathname] || files[pathname];
  else if (!adminHost) file = PANEL_FILES[pathname] || files[pathname];
  else file = files[pathname];
  if (!file) return false;
  readFile(path.join(ROOT, file[0])).then((contents) => {
    const headers = {
      'Content-Type': file[1],
      'Content-Length': contents.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (pathname === '/OneSignalSDKWorker.js') headers['Service-Worker-Allowed'] = '/';
    res.writeHead(200, headers);
    res.end(contents);
  }).catch((error) => {
    console.error('Unable to serve the application file:', error.message);
    jsonResponse(res, 500, { error: 'تعذر تحميل ملفات التطبيق.', code: 'static_file_error' });
  });
  return true;
}

function migrateProviderCategoryConstraints(db) {
  const schemas = db.prepare(`SELECT name,sql FROM sqlite_master WHERE type='table' AND name IN ('provider_categories','provider_services')`).all();
  const needsMigration = schemas.some((row) => /category.*CHECK|CHECK.*category/i.test(row.sql || ''));
  if (!needsMigration) return;
  db.exec('PRAGMA foreign_keys=OFF');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE provider_categories_dynamic (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      PRIMARY KEY (user_id, category)
    )`);
    db.exec('INSERT INTO provider_categories_dynamic(user_id,category) SELECT user_id,category FROM provider_categories');
    db.exec('DROP TABLE provider_categories');
    db.exec('ALTER TABLE provider_categories_dynamic RENAME TO provider_categories');

    db.exec(`CREATE TABLE provider_services_dynamic (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES users(id),
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      vehicle_type TEXT NOT NULL DEFAULT '',
      decoration_package TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL CHECK (price > 0),
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      cancellation_policy TEXT NOT NULL CHECK (cancellation_policy IN ('non_refundable', 'deadline')),
      cancellation_days INTEGER NOT NULL CHECK (cancellation_days BETWEEN 1 AND 365),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    db.exec(`INSERT INTO provider_services_dynamic(id,provider_id,category,name,description,vehicle_type,decoration_package,price,commission_rate,start,end,cancellation_policy,cancellation_days,active,created_at,updated_at)
      SELECT id,provider_id,category,name,description,COALESCE(vehicle_type,''),COALESCE(decoration_package,''),price,
        COALESCE((SELECT rate FROM provider_commissions WHERE provider_commissions.provider_id=provider_services.provider_id),10),
        start,end,cancellation_policy,cancellation_days,active,created_at,updated_at
      FROM provider_services`);
    db.exec('DROP TABLE provider_services');
    db.exec('ALTER TABLE provider_services_dynamic RENAME TO provider_services');
    db.exec('CREATE INDEX IF NOT EXISTS provider_services_owner ON provider_services(provider_id)');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys=ON');
  }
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
  twilioConfig = {
    accountSid: process.env.TWILIO_ACCOUNT_SID || '',
    authToken: process.env.TWILIO_AUTH_TOKEN || '',
    fromNumber: process.env.TWILIO_FROM_NUMBER || '',
    messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID || '',
  },
  twilioFetch = fetch,
  oneSignalConfig = {
    appId: process.env.ONESIGNAL_APP_ID || '',
    apiKey: process.env.ONESIGNAL_REST_API_KEY || '',
    publicUrl: process.env.RIWAQ_PUBLIC_URL || '',
  },
  oneSignalFetch = fetch,
  paymentProvider,
  thawaniEncryptionKey = process.env.RIWAQ_THAWANI_ENCRYPTION_KEY,
  adminTwoFactorKey = process.env.RIWAQ_ADMIN_2FA_KEY,
} = {}) {
  const db = new DatabaseSync(dbPath);
  try {
    db.function('ons_booking_search', { deterministic: true }, (value, query) => value.toLocaleLowerCase('ar').includes(query) ? 1 : 0);
    createSchema(db);
    ensureEnterpriseSchema(db);
    ensureThawaniSchema(db);
    ensureAdminTwoFactorSchema(db);
    migrateProviderCategoryConstraints(db);
    const categoryColumns = db.prepare("PRAGMA table_info(provider_category_types)").all();
    if (!categoryColumns.some((column) => column.name === 'commission_rate')) {
      db.exec('ALTER TABLE provider_category_types ADD COLUMN commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100)');
    }
  } catch (error) {
    db.close();
    throw error;
  }
  seedInitialData(db);
  seedProviderCategoryTypes(db);
  reconcileApprovedOwnerApplications(db);
  const adminCredentials = await seedAdmin(db, { adminEmail, adminPassword, log }).catch((error) => {
    db.close();
    throw makeDefaultAdminError();
  });
  let demoAccounts;
  try {
    demoAccounts = await seedDemoAccounts(db, log);
    seedVenueTypes(db);
  } catch (error) {
    db.close();
    throw error;
  }
  const payment = paymentProvider || new TestPaymentProvider();
  const thawaniCredentials = createThawaniCredentialStore(db, thawaniEncryptionKey, HttpError);
  const adminTwoFactor = createAdminTwoFactor(db, adminTwoFactorKey, HttpError, clock);
  const loginAttempts = new Map();
  const twoFactorAttempts = new Map();
  const oneSignalAppId = String(oneSignalConfig.appId || '').trim();
  const oneSignalApiKey = String(oneSignalConfig.apiKey || '').trim();
  const oneSignalEnabled = Boolean(oneSignalApiKey)
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(oneSignalAppId);
  if ((oneSignalAppId || oneSignalApiKey) && !oneSignalEnabled) {
    log('OneSignal push disabled: set a valid ONESIGNAL_APP_ID and ONESIGNAL_REST_API_KEY.');
  }
  const deliverVerificationCode = verificationCodeSender || (async ({ channel, identifier, code }) => {
    if (channel === 'phone') {
      return sendTwilioSms({
        identifier,
        code,
        config: twilioConfig,
        fetchImpl: twilioFetch,
        allowDevelopmentCode: process.env.RIWAQ_SHOW_DEV_OTP === 'true',
      });
    }
    if (process.env.NODE_ENV !== 'production' && process.env.RIWAQ_SHOW_DEV_OTP === 'true') {
      console.log(`Ons verification code for ${identifier}: ${code}`);
      return { sent: false, development: true };
    }
    if (process.env.NODE_ENV !== 'production' && !process.env.RESEND_API_KEY) {
      console.log(`Ons verification code for ${identifier}: ${code}`);
      return { sent: false, development: true };
    }
    return sendEmailOtp({ identifier, code, fetchImpl: globalThis.fetch });
  });

  async function sendOneSignalPush(userId, title, detail) {
    const body = {
      app_id: oneSignalAppId,
      include_aliases: { external_id: [userId] },
      target_channel: 'push',
      headings: { ar: title },
      contents: { ar: detail },
    };
    if (oneSignalConfig.publicUrl) body.url = oneSignalConfig.publicUrl;
    const response = await oneSignalFetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Key ${oneSignalApiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`OneSignal returned HTTP ${response.status}.`);
  }

  function createNotification(dbConnection, userId, title, detail, setting = '') {
    if (setting && !loadPlatformSettings(dbConnection)[setting]) return;
    persistNotification(dbConnection, userId, title, detail);
    if (!oneSignalEnabled) return;
    queueMicrotask(() => {
      void sendOneSignalPush(userId, title.slice(0, 120), detail.slice(0, 500))
        .catch((error) => log(`OneSignal push failed for user ${userId}: ${error.message}`));
    });
  }

  function notifyAdmins(dbConnection, title, detail, setting = '') {
    if (setting && !loadPlatformSettings(dbConnection)[setting]) return;
    for (const admin of dbConnection.prepare(`SELECT id FROM users WHERE role='admin' AND active=1`).all()) {
      createNotification(dbConnection, admin.id, title, detail);
    }
  }

  function getNow() {
    return clock();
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

  async function handleApi(req, res, url) {
    const { pathname } = url;
    const method = req.method || 'GET';
    const settings = loadPlatformSettings(db);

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

    if (method === 'GET' && pathname === '/api/public-config') {
      return jsonResponse(res, 200, {
        oneSignalAppId: oneSignalEnabled ? oneSignalAppId : '',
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
      });
    }

    if (method === 'GET' && pathname === '/api/legal-documents') {
      return jsonResponse(res, 200, { documents: loadLegalDocuments(db) });
    }

    if (method === 'POST' && pathname === '/api/auth/otp/request') {
      const body = await readJson(req);
      const channel = body.channel;
      httpErrorIf(channel === 'phone', 400, 'التسجيل والتحقق متاحان عبر البريد الإلكتروني فقط.', 'email_only');
      const purpose = ['login', 'register', 'verify'].includes(body.purpose) ? body.purpose : 'login';
      httpErrorIf(channel !== 'email', 400, 'التسجيل والتحقق متاحان عبر البريد الإلكتروني فقط.', 'email_only');
      httpErrorIf(purpose === 'register' && !settings.allow_registration, 403, 'إنشاء الحسابات متوقف حاليًا.', 'registration_disabled');
      const identifier = normalizeEmail(body.identifier);
      if (purpose === 'register') {
        httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=? AND active=1').get(identifier),
          409, 'يوجد حساب مسجل بهذا البريد بالفعل. سجّل الدخول بدلاً من إنشاء حساب جديد.', 'email_exists');
      }
      if (purpose !== 'register') {
        httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=? AND active=0').get(identifier),
          403, 'تم تعطيل حسابك. الرجاء مراسلة الإدارة للمساعدة.', 'account_disabled');
      }
      httpErrorIf(channel === 'email' && (!EMAIL_PATTERN.test(identifier) || identifier.length > 254),
        400, 'أدخل بريدًا إلكترونيًا صالحًا.', 'invalid_email');
      httpErrorIf(channel === 'phone' && !/^\+968\d{8}$/.test(identifier),
        400, 'أدخل 8 أرقام عمانية فقط؛ يضاف رمز الدولة +968 تلقائياً.', 'invalid_phone');
      const identifierHash = hash(`${channel}:${identifier}`);
      db.prepare('DELETE FROM verification_codes WHERE identifier_hash=? AND channel=?').run(identifierHash, channel);
      const code = String(randomInt(100000, 1000000));
      const codeHash = hash(code);
      const now = getNow();
      const verificationId = randomId();
      db.prepare(`INSERT INTO verification_codes(id,channel,identifier_hash,code_hash,purpose,attempts,expires_at,created_at)
        VALUES(?,?,?,?,?,?,?,?)`).run(verificationId, channel, identifierHash, codeHash, purpose, 0, Math.floor(now.getTime() / 1000) + 600, now.toISOString());
      let delivery;
      try {
        delivery = await deliverVerificationCode({ channel, identifier, code });
      } catch (error) {
        db.prepare('DELETE FROM verification_codes WHERE id=?').run(verificationId);
        throw error;
      }
      const response = { sent: delivery?.sent ?? true, channel, expires_in: 600 };
      if (delivery?.development) response.dev_code = code;
      response.otp_receipt = createOtpReceipt({
        channel,
        identifier,
        code,
        expiresAt: Math.floor(now.getTime() / 1000) + 600,
      });
      return jsonResponse(res, 200, response);
    }

    if (method === 'POST' && pathname === '/api/auth/otp/verify') {
      const body = await readJson(req);
      const channel = body.channel;
      const identifier = channel === 'email' ? normalizeEmail(body.identifier) : normalizePhone(body.identifier);
      const identifierHash = hash(`${channel}:${identifier}`);
      const code = String(body.code || '').trim();
      httpErrorIf(channel !== 'email', 400, 'التسجيل والتحقق متاحان عبر البريد الإلكتروني فقط.', 'email_only');
      httpErrorIf(!/^\d{6}$/.test(code), 400, 'رمز التحقق مكوّن من 6 أرقام.', 'invalid_verification_code');
      if (channel === 'email') {
        httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=? AND active=0').get(identifier),
          403, 'تم تعطيل حسابك. الرجاء مراسلة الإدارة للمساعدة.', 'account_disabled');
      }
      if (validateOtpReceipt(body.otp_receipt, channel, identifier, code)) {
        db.prepare('DELETE FROM verification_codes WHERE identifier_hash=? AND channel=?').run(identifierHash, channel);
        let verifiedUser = channel === 'email'
          ? db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(identifier)
          : db.prepare('SELECT * FROM users WHERE phone=? AND active=1').get(identifier);
        if (verifiedUser) {
          httpErrorIf(verifiedUser.role === 'admin', 403, 'حساب المدير يسجّل الدخول من لوحة الإدارة فقط.', 'admin_panel_only');
          if (body.role) {
            httpErrorIf(!['customer', 'owner', 'provider'].includes(body.role), 400, 'اختر نوع حساب صالحًا.', 'invalid_role');
            httpErrorIf(!hasUserRole(db, verifiedUser.id, verifiedUser.role, body.role), 403, 'نوع الحساب لا يطابق حسابك المسجل أو لم تتم الموافقة عليه.', 'role_mismatch');
          }
          if (channel === 'email') db.prepare('UPDATE users SET email_verified=1 WHERE id=?').run(verifiedUser.id);
          else db.prepare('UPDATE users SET phone_verified=1 WHERE id=?').run(verifiedUser.id);
          verifiedUser = db.prepare('SELECT * FROM users WHERE id=?').get(verifiedUser.id);
          const activeRole = body.role || verifiedUser.role;
          const session = startSession(db, verifiedUser.id, 'public', activeRole);
          saveAudit(db, verifiedUser.id, `تسجيل دخول بالتحقق عبر ${channel}`);
          return jsonResponse(res, 200, {
            user: { ...asPublicUser({ ...verifiedUser, role: activeRole }), roles: userRoles(db, verifiedUser.id, verifiedUser.role) },
            csrf: session.csrf, verified: true,
          }, { 'Set-Cookie': session.cookies });
        }
        return jsonResponse(res, 200, { verified: true, channel, identifier, new_account: true });
      }
      const record = db.prepare(`SELECT * FROM verification_codes WHERE channel=? AND identifier_hash=? AND expires_at>? ORDER BY created_at DESC LIMIT 1`)
        .get(channel, identifierHash, Math.floor(getNow().getTime() / 1000));
      httpErrorIf(!record, 400, 'رمز التحقق منتهي أو غير موجود. اطلب رمزًا جديدًا.', 'otp_not_found');
      httpErrorIf(record.attempts >= 5, 429, 'تجاوزت محاولات رمز التحقق. اطلب رمزًا جديدًا.', 'otp_attempts');
      if (!secureEqual(hash(code), record.code_hash)) {
        db.prepare('UPDATE verification_codes SET attempts=attempts+1 WHERE id=?').run(record.id);
        throw new HttpError(400, 'رمز التحقق غير صحيح.', 'invalid_verification_code');
      }
      let user = channel === 'email'
        ? db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(identifier)
        : db.prepare('SELECT * FROM users WHERE phone=? AND active=1').get(identifier);
      if (user) {
        httpErrorIf(user.role === 'admin', 403, 'حساب المدير يسجّل الدخول من لوحة الإدارة فقط.', 'admin_panel_only');
        if (body.role) {
          httpErrorIf(!['customer', 'owner', 'provider'].includes(body.role), 400, 'اختر نوع حساب صالحًا.', 'invalid_role');
          httpErrorIf(!hasUserRole(db, user.id, user.role, body.role), 403, 'نوع الحساب لا يطابق حسابك المسجل أو لم تتم الموافقة عليه.', 'role_mismatch');
        }
        db.prepare('DELETE FROM verification_codes WHERE identifier_hash=? AND channel=?').run(identifierHash, channel);
        if (channel === 'email') db.prepare('UPDATE users SET email_verified=1 WHERE id=?').run(user.id);
        else db.prepare('UPDATE users SET phone_verified=1 WHERE id=?').run(user.id);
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
      const identifier = channel === 'email' ? normalizeEmail(body.identifier) : normalizePhone(body.identifier);
      const code = String(body.code || '').trim();
      httpErrorIf(channel !== 'email', 400, 'التسجيل والتحقق متاحان عبر البريد الإلكتروني فقط.', 'email_only');
      httpErrorIf(!/^\d{6}$/.test(code), 400, 'رمز التحقق مكوّن من 6 أرقام.', 'invalid_verification_code');
      const identifierHash = hash(`${channel}:${identifier}`);
      if (validateOtpReceipt(body.otp_receipt, channel, identifier, code)) {
        db.prepare('DELETE FROM verification_codes WHERE identifier_hash=? AND channel=?').run(identifierHash, channel);
      } else {
        const record = db.prepare(`SELECT * FROM verification_codes WHERE channel=? AND identifier_hash=? AND expires_at>? ORDER BY created_at DESC LIMIT 1`)
          .get(channel, identifierHash, Math.floor(getNow().getTime() / 1000));
        httpErrorIf(!record, 400, 'رمز التحقق غير صحيح أو منتهي. اطلب رمزًا جديدًا.', 'invalid_verification_code');
        httpErrorIf(record.attempts >= 5, 429, 'تجاوزت محاولات رمز التحقق. اطلب رمزًا جديدًا.', 'otp_attempts');
        if (!secureEqual(hash(code), record.code_hash)) {
          db.prepare('UPDATE verification_codes SET attempts=attempts+1 WHERE id=?').run(record.id);
          throw new HttpError(400, 'رمز التحقق غير صحيح.', 'invalid_verification_code');
        }
      }
      const name = validateText(body.name, 'الاسم', { min: 2, max: 80 });
      httpErrorIf(!['customer', 'owner', 'provider'].includes(body.role), 400, 'اختر نوع حساب صالحًا.', 'invalid_role');
      let ownerApplication = null;
      let ownerApplicationImages = [];
      let providerApplication = null;
      if (body.role === 'owner' && body.application) {
        ownerApplication = validateOwnerApplication(body.application);
        ownerApplicationImages = validateOwnerApplicationImages(body.application.images || []);
      }
      if (body.role === 'provider' && body.application) {
        const application = body.application;
        const requiredFields = ['provider_full_name','provider_phone','provider_service_type','provider_bank_name','provider_bank_account_number','provider_bank_alias','provider_account_holder_english','has_commercial_record'];
        for (const field of requiredFields) {
          httpErrorIf(application[field] === undefined || String(application[field]).trim() === '', 400, 'أكمل جميع حقول طلب مقدم الخدمة الإجبارية.', 'provider_application_incomplete');
        }
        const fullName = validateText(application.provider_full_name, 'اسم مقدم الخدمة الثلاثي', { min: 5, max: 120 });
        httpErrorIf(fullName.split(/\s+/).length < 3, 400, 'اكتب الاسم الثلاثي لمقدم الخدمة.', 'invalid_provider_name');
        const providerPhone = normalizePhone(application.provider_phone);
        httpErrorIf(!/^\+968\d{8}$/.test(providerPhone), 400, 'رقم هاتف مقدم الخدمة العُماني غير صالح.', 'invalid_provider_phone');
        httpErrorIf(!PROVIDER_CATEGORIES.has(application.provider_service_type), 400, 'اختر نوع خدمة صالحًا.', 'invalid_provider_service_type');
        const hasCommercialRecord = application.has_commercial_record === 'yes';
        httpErrorIf(application.has_commercial_record !== 'yes' && application.has_commercial_record !== 'no',
          400, 'اختر هل تمتلك سجلًا تجاريًا.', 'invalid_commercial_record_answer');
        const commercialRecordNumber = validateText(application.commercial_record_number || '', 'رقم السجل التجاري', { min: hasCommercialRecord ? 2 : 0, max: 80 });
        httpErrorIf(hasCommercialRecord && !commercialRecordNumber, 400, 'رقم السجل التجاري إلزامي عند الإجابة بنعم.', 'commercial_record_number_required');
        const bankIban = String(application.provider_bank_iban || '').trim().replace(/\s+/g, '').toUpperCase();
        httpErrorIf(bankIban && !/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(bankIban), 400, 'رقم الآيبان غير صالح.', 'invalid_iban');
        providerApplication = {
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
      let phone = '';
      if (channel === 'email') {
        if (body.phone !== undefined && String(body.phone).trim()) {
          phone = normalizePhone(body.phone);
          httpErrorIf(!/^\+968\d{8}$/.test(phone),           400, 'أدخل 8 أرقام عمانية فقط؛ يضاف رمز الدولة +968 تلقائياً.', 'invalid_phone');
          httpErrorIf(db.prepare('SELECT 1 FROM users WHERE phone=?').get(phone), 409, 'يوجد حساب بهذا الرقم بالفعل.', 'phone_exists');
        }
      }
      const id = randomId();
      const password = typeof body.password === 'string' ? body.password : randomId(24);
      validatePassword(password, loadPlatformSettings(db).password_min_length);
      const secret = await passwordHash(password);
      const created = getNow().toISOString();
      const email = channel === 'email' ? identifier : `${randomId(12)}@phone.invalid`;
      if (channel === 'phone') phone = identifier;
      httpErrorIf(channel === 'email' && db.prepare('SELECT 1 FROM users WHERE email=?').get(email), 409, 'يوجد حساب بهذا البريد بالفعل.', 'email_exists');
      httpErrorIf(channel === 'phone' && db.prepare('SELECT 1 FROM users WHERE phone=?').get(phone), 409, 'يوجد حساب بهذا الرقم بالفعل.', 'phone_exists');
      try {
        db.prepare(`INSERT INTO users(id,name,email,password_hash,role,active,phone,email_verified,phone_verified,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, name, email, secret, body.role, (ownerApplication || providerApplication) ? 0 : 1, phone, channel === 'email' ? 1 : 0, channel === 'phone' || (channel === 'email' && phone) ? 1 : 0, created);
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
        db.prepare(`INSERT INTO provider_applications(
          id,user_id,provider_full_name,phone,service_type,bank_name,bank_account_number,bank_alias,bank_iban,
          account_holder_english,has_commercial_record,commercial_record_number,status,created_at
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
          randomId(), id, providerApplication.full_name, providerApplication.phone, providerApplication.service_type,
          providerApplication.bank_name, providerApplication.bank_account_number, providerApplication.bank_alias,
          providerApplication.bank_iban, providerApplication.account_holder_english,
          providerApplication.has_commercial_record ? 1 : 0, providerApplication.commercial_record_number,
          'pending', created,
        );
        saveAudit(db, id, 'إرسال طلب تسجيل مقدم خدمة وبانتظار موافقة الإدارة');
        notifyAdmins(db, 'طلب انضمام مقدم خدمة جديد', providerApplication.full_name);
        return jsonResponse(res, 201, { pending_approval: true, user: asPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)), verified: true });
      }
      db.prepare('DELETE FROM verification_codes WHERE identifier_hash=? AND channel=?').run(identifierHash, channel);
      saveAudit(db, id, `إنشاء حساب ${body.role} عبر ${channel}`);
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
      const body = await readJson(req);
      const name = validateText(body.name, 'الاسم', { min: 2, max: 80 });
      const email = normalizeEmail(body.email);
      httpErrorIf(!EMAIL_PATTERN.test(email) || email.length > 254, 400, 'أدخل بريدًا إلكترونيًا صالحًا.', 'invalid_email');
      const phone = body.phone === undefined || body.phone === '' ? '' : normalizePhone(body.phone);
      if (body.phone !== undefined && body.phone !== '' && !/^\+968\d{8}$/.test(phone)) {
        httpErrorIf(true, 400, 'أدخل 8 أرقام عمانية فقط؛ يضاف رمز الدولة +968 تلقائياً.', 'invalid_phone');
      }
      validatePassword(body.password, loadPlatformSettings(db).password_min_length);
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
      const user = asPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id));
      const session = startSession(db, id);
      return jsonResponse(res, 201, { user, csrf: session.csrf }, { 'Set-Cookie': session.cookies });
    }

    async function passwordLogin(adminPanel) {
      const body = await readJson(req);
      const email = normalizeEmail(body.email);
      const key = `${adminPanel ? 'admin:' : ''}${req.socket.remoteAddress || 'local'}:${email.slice(0, 254)}`;
      const time = Date.now();
      const attempts = (loginAttempts.get(key) || []).filter((entry) => time - entry < 15 * 60 * 1000);
      httpErrorIf(attempts.length >= settings.login_attempt_limit, 429, 'محاولات دخول كثيرة. انتظر قليلًا ثم أعد المحاولة.', 'rate_limited');
      const inactiveUser = EMAIL_PATTERN.test(email)
        ? db.prepare('SELECT id,role,active,email FROM users WHERE email=? AND active=0').get(email)
        : null;
      if (inactiveUser && !adminPanel) {
        throw new HttpError(403, 'تم تعطيل حسابك. الرجاء مراسلة الإدارة للمساعدة.', 'account_disabled');
      }
      const user = EMAIL_PATTERN.test(email) ? db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(email) : null;
      const valid = user ? await passwordMatches(String(body.password || ''), user.password_hash) : false;
      if (valid && !adminPanel && body.role) {
        httpErrorIf(!['customer', 'owner', 'provider'].includes(body.role), 400, 'اختر نوع حساب صالحًا.', 'invalid_role');
        httpErrorIf(!hasUserRole(db, user.id, user.role, body.role), 403, 'نوع الحساب لا يطابق حسابك المسجل أو لم تتم الموافقة عليه.', 'role_mismatch');
      }
      // Wrong-panel accounts get the same error as bad credentials on the admin panel.
      if (!valid || (adminPanel && user.role !== 'admin')) {
        attempts.push(time);
        loginAttempts.set(key, attempts);
        throw new HttpError(401, 'البريد أو كلمة المرور غير صحيحة.', 'invalid_credentials');
      }
      httpErrorIf(!adminPanel && user.role === 'admin', 403, 'حساب المدير يسجّل الدخول من لوحة الإدارة فقط.', 'admin_panel_only');
      if (adminPanel && adminTwoFactor.status(user.id).enabled) {
        if (!body.two_factor_code) return jsonResponse(res, 202, { two_factor_required: true });
        if (!adminTwoFactor.consume(user.id, body.two_factor_code)) {
          attempts.push(time);
          loginAttempts.set(key, attempts);
          throw new HttpError(401, 'رمز التحقق أو رمز الاسترداد غير صحيح.', 'invalid_two_factor_code');
        }
      }
      loginAttempts.delete(key);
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
      httpErrorIf(process.env.RIWAQ_ALLOW_DEMO_ADMIN !== 'true', 403, 'دخول المدير التجريبي غير مفعّل.', 'demo_admin_disabled');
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

    if (pathname.startsWith('/api/enterprise/')) {
      await handleEnterpriseApi({
        req, res, url, db, user, jsonResponse, readJson, getNow, randomId, saveAudit,
        validateText, dbTransaction, requireRole, HttpError, httpErrorIf,
      });
      return;
    }

    if (pathname === '/api/admin/thawani/sandbox') {
      requireRole(user, ['admin']);
      if (method === 'GET') return jsonResponse(res, 200, thawaniCredentials.status());
      if (method === 'PUT') {
        const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
        httpErrorIf(!loopback && !req.socket.encrypted, 403, 'يجب استخدام اتصال آمن لإعداد مفاتيح ثواني.', 'secure_connection_required');
        const body = await readJson(req);
        httpErrorIf(!body || typeof body !== 'object' || Array.isArray(body), 400, 'صيغة الطلب غير صالحة.', 'invalid_input');
        const publicKey = validateText(body.public_key, 'المفتاح العام التجريبي', { min: 1, max: 500 });
        const secretKey = validateText(body.secret_key, 'المفتاح السري التجريبي', { min: 1, max: 500 });
        httpErrorIf(/[\r\n]/.test(publicKey) || /[\r\n]/.test(secretKey), 400, 'صيغة المفاتيح غير صالحة.', 'invalid_input');
        thawaniCredentials.save(publicKey, secretKey, getNow().toISOString());
        saveAudit(db, user.id, 'حفظ مفاتيح ثواني التجريبية');
        return jsonResponse(res, 200, thawaniCredentials.status());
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
        const application = validateOwnerApplication(body.application || body);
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

    if (method === 'GET' && pathname === '/api/bootstrap') {
      return jsonResponse(res, 200, {
        ...loadBootstrap(db, user, getNow()),
        adminTwoFactor: user.role === 'admin' ? adminTwoFactor.status(user.id) : undefined,
        adminSessions: user.role === 'admin' ? db.prepare(`SELECT display_id, user_agent, created_at, expires_at,
          token_hash=? AS is_current FROM sessions WHERE user_id=? AND (session_role='admin' OR session_role='')
          AND expires_at>? ORDER BY created_at DESC`).all(session.token_hash, user.id, Math.floor(Date.now() / 1000)) : undefined,
      });
    }

    const customerEventMatch = pathname.match(/^\/api\/customer\/events\/([A-Za-z0-9_-]+)$/);
    if (method === 'GET' && customerEventMatch) {
      requireRole(user, ['customer']);
      const booking = db.prepare(`SELECT b.id,b.customer_id,b.venue_id,b.date,b.start,b.end,b.status,b.payment_status,
        b.total,b.currency,v.name AS venue FROM bookings b JOIN venues v ON v.id=b.venue_id
        WHERE b.id=? AND b.customer_id=?`).get(customerEventMatch[1], user.id);
      httpErrorIf(!booking, 404, 'حجز القاعة غير موجود.', 'not_found');
      const services = db.prepare(`SELECT b.id,b.service_name,b.date,b.start,b.end,b.price,b.status,b.payment_status,
        p.name AS provider_name FROM service_bookings b JOIN users p ON p.id=b.provider_id
        WHERE b.venue_booking_id=? AND b.customer_id=? ORDER BY b.created_at DESC,b.id DESC`)
        .all(booking.id, user.id);
      return jsonResponse(res, 200, { booking, services });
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
      httpErrorIf(next.support_email && !EMAIL_PATTERN.test(normalizeEmail(next.support_email)), 400, 'أدخل بريدًا داعمًا صالحًا.', 'invalid_support_email');
      next.support_email = normalizeEmail(next.support_email);
      if (Object.prototype.hasOwnProperty.call(body, 'default_language')) {
        httpErrorIf(!['ar', 'en'].includes(body.default_language), 400, 'اختر لغة افتراضية صالحة.', 'invalid_language');
        next.default_language = body.default_language;
      }
      const booleanFields = [
        'allow_registration', 'require_email_verification', 'require_phone_verification', 'maintenance_mode',
        'auto_approve_venues', 'auto_approve_bookings', 'allow_guest_checkout', 'allow_cancellations',
        'service_booking_enabled', 'notify_admin_new_booking', 'notify_admin_new_venue', 'notify_admin_support',
        'notify_owner_booking', 'notify_customer_status',
      ];
      for (const key of booleanFields) {
        if (Object.prototype.hasOwnProperty.call(body, key)) {
          httpErrorIf(typeof body[key] !== 'boolean', 400, `قيمة إعداد ${key} غير صالحة.`, 'invalid_setting');
          next[key] = body[key];
        }
      }
      for (const [key, min, max, integer] of [
        ['cancellation_window_days', 0, 365, true],
        ['session_days', 1, 90, true],
        ['login_attempt_limit', 3, 30, true],
        ['password_min_length', 8, 32, true],
        ['max_provider_portfolio_images', 1, 100, true],
        ['max_provider_upload_mb', 1, 100, true],
      ]) {
        if (Object.prototype.hasOwnProperty.call(body, key)) {
          const value = body[key];
          httpErrorIf(typeof value !== 'number' || !Number.isFinite(value)
            || (integer && !Number.isInteger(value)) || value < min || value > max,
          400, 'أدخل قيمة إعداد صالحة.', 'invalid_setting');
          next[key] = value;
        }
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
        db.prepare('UPDATE users SET active=0 WHERE id=?').run(application.user_id);
        createNotification(db, application.user_id, 'تم رفض طلب انضمام مقدم الخدمة', reason);
        saveAudit(db, user.id, `رفض طلب مقدم الخدمة ${application.provider_full_name}`);
        return jsonResponse(res, 200, { ok: true, status: 'rejected' });
      }
      dbTransaction(db, () => {
        db.prepare(`UPDATE provider_applications SET status='approved',rejection_reason='',reviewed_at=? WHERE id=?`)
          .run(getNow().toISOString(), applicationId);
        db.prepare('UPDATE users SET active=1,name=? WHERE id=?').run(application.provider_full_name, application.user_id);
        db.prepare('INSERT OR IGNORE INTO provider_categories(user_id,category) VALUES(?,?)')
          .run(application.user_id, application.service_type);
        db.prepare(`INSERT OR IGNORE INTO provider_commissions(provider_id,rate) VALUES(?,10)`)
          .run(application.user_id);
        createNotification(db, application.user_id, 'تمت الموافقة على طلب انضمامك', 'يمكنك الآن إضافة خدماتك وإدارة طلباتها.');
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
        if (application.role !== 'customer') db.prepare('UPDATE users SET active=0 WHERE id=?').run(application.user_id);
        createNotification(db, application.user_id, 'تم رفض طلب انضمام صاحب القاعة', reason);
        saveAudit(db, user.id, `رفض طلب صاحب القاعة ${application.venue_name_ar}`);
        return jsonResponse(res, 200, { ok: true, status: 'rejected' });
      }
      dbTransaction(db, () => {
        db.prepare(`UPDATE owner_applications SET status='approved',rejection_reason='',reviewed_at=? WHERE id=?`)
          .run(getNow().toISOString(), applicationId);
        db.prepare('UPDATE users SET active=1 WHERE id=?').run(application.user_id);
        db.prepare('INSERT OR IGNORE INTO user_roles(user_id,role,granted_at) VALUES(? ,?,?)')
          .run(application.user_id, 'owner', getNow().toISOString());
        createOwnerVenueDraft(db, application, getNow().toISOString());
        createNotification(db, application.user_id, 'تمت الموافقة على طلب انضمامك', 'يمكنك الآن استكمال بيانات القاعة وإرسالها للنشر.');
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
      validatePassword(body.password, loadPlatformSettings(db).password_min_length);
      httpErrorIf(db.prepare('SELECT 1 FROM users WHERE email=?').get(email), 409, 'يوجد حساب بهذا البريد بالفعل.', 'email_exists');
      const id = randomId();
      const passwordHashValue = await passwordHash(body.password);
      db.prepare(`INSERT INTO users(id,name,email,password_hash,role,active,created_at)
        VALUES(?,?,?,?,?,?,?)`).run(id, name, email, passwordHashValue, body.role, body.active === false ? 0 : 1, getNow().toISOString());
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
        db.prepare(`UPDATE users SET name='حساب محذوف',email=?,password_hash=?,active=0 WHERE id=?`)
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
      const id = existing?.id || randomId();
      const updated = getNow().toISOString();
      if (existing) {
        db.prepare(`UPDATE provider_services SET category=?,name=?,description=?,vehicle_type=?,decoration_package=?,price=?,start=?,end=?,
          cancellation_policy=?,cancellation_days=?,active=?,updated_at=? WHERE id=? AND provider_id=?`)
          .run(body.category, name, description, vehicleType, decorationPackage, price, times.start, times.end, cancellation.policy, cancellation.days,
            body.active ? 1 : 0, updated, id, user.id);
      } else {
        const legacyRate = db.prepare('SELECT rate FROM provider_commissions WHERE provider_id=?').get(user.id)?.rate ?? 10;
        db.prepare(`INSERT INTO provider_services(id,provider_id,category,name,description,vehicle_type,decoration_package,price,commission_rate,start,end,
          cancellation_policy,cancellation_days,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(id, user.id, body.category, name, description, vehicleType, decorationPackage, price, legacyRate, times.start, times.end,
            cancellation.policy, cancellation.days, body.active ? 1 : 0, updated, updated);
      }
      saveAudit(db, user.id, `حفظ خدمة مقدم المناسبات ${id}`);
      return jsonResponse(res, existing ? 200 : 201, { service: db.prepare('SELECT * FROM provider_services WHERE id=?').get(id) });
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
      createNotification(db, item.provider_id, action === 'approve' ? 'اعتمدت الإدارة صورة من أعمالك' : 'رفضت الإدارة صورة من أعمالك', action === 'approve' ? item.name : body.reason);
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
      httpErrorIf(user.id === demoAccounts.customer, 403, 'سجّل الدخول أو أنشئ حسابًا قبل إجراء الحجز.', 'registration_required');
      httpErrorIf(!(payment instanceof TestPaymentProvider), 409, 'حجز الخدمات متاح بالدفع التجريبي فقط.', 'simulation_only');
      const body = await readJson(req);
      httpErrorIf(typeof body.service_id !== 'string' || typeof body.date !== 'string' || !isIsoDate(body.date)
        || (body.venue_booking_id !== undefined && typeof body.venue_booking_id !== 'string'),
        400, 'اختر خدمة وتاريخًا صالحين.', 'invalid_input');
      const id = randomId();
      dbTransaction(db, () => {
        const service = db.prepare(`SELECT s.*,ct.commission_rate AS category_commission_rate FROM provider_services s JOIN users u ON u.id=s.provider_id
          JOIN provider_categories pc ON pc.user_id=s.provider_id AND pc.category=s.category
          JOIN provider_category_types ct ON ct.key=s.category
          WHERE s.id=? AND s.active=1 AND u.active=1`).get(body.service_id);
        httpErrorIf(!service, 404, 'الخدمة غير متاحة.', 'not_found');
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
        const created = getNow().toISOString();
        db.prepare(`INSERT INTO service_bookings(id,service_id,provider_id,customer_id,venue_booking_id,service_name,service_description,category,vehicle_type,decoration_package,date,start,end,
          price,commission_rate,cancellation_policy,cancellation_days,status,payment_status,created_at,updated_at,cancellation_allowed)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'unpaid',?,?,?)`).run(id, service.id, service.provider_id, user.id,
          body.venue_booking_id || null, service.name, service.description, service.category, service.vehicle_type, service.decoration_package, body.date, service.start, service.end, service.price,
          service.category_commission_rate, service.cancellation_policy, cancellationDays, settings.auto_approve_bookings ? 'awaiting_payment' : 'pending', created, created, settings.allow_cancellations ? 1 : 0);
        createNotification(db, service.provider_id, 'طلب حجز خدمة جديد', `${service.name} · ${body.date}`);
        if (settings.auto_approve_bookings && settings.notify_customer_status) {
          createNotification(db, user.id, 'قُبل طلب الخدمة تلقائيًا', `${service.name} · يمكنك الآن إتمام الدفع`);
        }
      });
      return jsonResponse(res, 201, { id, status: settings.auto_approve_bookings ? 'awaiting_payment' : 'pending' });
    }

    const serviceBookingMatch = pathname.match(/^\/api\/service-bookings\/([A-Za-z0-9_-]+)\/(approve|reject|pay|cancel|review)$/);
    if (method === 'POST' && serviceBookingMatch) {
      const [, id, action] = serviceBookingMatch;
      const body = await readJson(req);
      dbTransaction(db, () => {
        const booking = db.prepare('SELECT * FROM service_bookings WHERE id=?').get(id);
        httpErrorIf(!booking, 404, 'حجز الخدمة غير موجود.', 'not_found');
        const localNow = localDateTime('Asia/Muscat', getNow());
        if (action === 'approve' || action === 'reject') {
          requireRole(user, ['provider']);
          httpErrorIf(booking.provider_id !== user.id, 403, 'هذا الحجز لا يخصك.', 'forbidden');
          httpErrorIf(booking.status !== 'pending' || `${booking.date}T${booking.start}:00` <= localNow,
            409, 'لا يمكن اتخاذ قرار لهذا الطلب الآن.', 'invalid_booking_state');
          db.prepare('UPDATE service_bookings SET status=?,updated_at=? WHERE id=?')
            .run(action === 'approve' ? 'awaiting_payment' : 'rejected', getNow().toISOString(), id);
          createNotification(db, booking.customer_id, action === 'approve' ? 'قُبل طلب الخدمة' : 'رُفض طلب الخدمة', booking.service_name, 'notify_customer_status');
        } else if (action === 'pay') {
          requireRole(user, ['customer']);
          httpErrorIf(booking.customer_id !== user.id, 403, 'هذا الحجز لا يخصك.', 'forbidden');
          httpErrorIf(!(payment instanceof TestPaymentProvider), 409, 'الدفع التجريبي غير متاح.', 'simulation_only');
          httpErrorIf(booking.status !== 'awaiting_payment' || `${booking.date}T${booking.start}:00` <= localNow,
            409, 'لا يمكن دفع هذا الحجز الآن.', 'invalid_booking_state');
          const result = payment.confirm({ bookingId: id, amount: booking.price, currency: 'OMR', paymentMethod: 'bank_card' });
          httpErrorIf(result.status !== 'paid', 502, 'تعذر الدفع التجريبي.', 'payment_failed');
          db.prepare("UPDATE service_bookings SET status='confirmed',payment_status='paid',payment_reference=?,updated_at=? WHERE id=?")
            .run(result.reference, getNow().toISOString(), id);
          createNotification(db, booking.provider_id, 'تأكد حجز الخدمة تجريبيًا', booking.service_name);
        } else if (action === 'cancel') {
          requireRole(user, ['customer']);
          httpErrorIf(booking.customer_id !== user.id, 403, 'هذا الحجز لا يخصك.', 'forbidden');
          httpErrorIf(!booking.cancellation_allowed, 409, 'الإلغاء غير متاح وفق الشروط التي عُرضت عند الحجز.', 'cancellation_disabled');
          httpErrorIf(!['pending', 'awaiting_payment', 'confirmed'].includes(booking.status)
            || `${booking.date}T${booking.start}:00` <= localNow,
          409, 'لا يمكن إلغاء هذا الحجز الآن.', 'invalid_booking_state');
          const days = (Date.parse(`${booking.date}T00:00:00Z`) - Date.parse(`${localNow.slice(0, 10)}T00:00:00Z`)) / 86400000;
          const refund = booking.payment_status === 'paid' && booking.cancellation_policy === 'deadline' && days >= booking.cancellation_days
            ? booking.price : 0;
          db.prepare("UPDATE service_bookings SET status='cancelled',payment_status=?,refund_amount=?,updated_at=? WHERE id=?")
            .run(refund ? 'refunded' : booking.payment_status, refund, getNow().toISOString(), id);
          createNotification(db, booking.provider_id, 'أُلغي حجز خدمة', booking.service_name);
        } else {
          requireRole(user, ['customer']);
          httpErrorIf(booking.customer_id !== user.id || booking.status !== 'confirmed' || booking.payment_status !== 'paid',
            403, 'لا يمكنك تقييم هذا الحجز.', 'review_not_allowed');
          httpErrorIf(!bookingHasEnded(booking, 'Asia/Muscat', getNow()), 409, 'لا يمكن تقييم الخدمة قبل انتهائها.', 'review_too_early');
          const deadline = new Date(Date.parse(`${booking.date}T00:00:00Z`) + 5 * 86400000).toISOString().slice(0, 10);
          httpErrorIf(localNow >= `${deadline}T${booking.end}:00`, 409, 'انتهت مهلة التقييم بعد خمسة أيام.', 'review_expired');
          httpErrorIf(!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5, 400, 'اختر تقييمًا من نجمة إلى خمس نجوم.', 'invalid_rating');
          const message = validateText(body.message ?? '', 'التعليق', { min: 0, max: 500 });
          httpErrorIf(db.prepare('SELECT 1 FROM service_reviews WHERE booking_id=?').get(id), 409, 'سبق تقييم هذا الحجز.', 'duplicate_review');
          db.prepare('INSERT INTO service_reviews(booking_id,rating,message,status,rejection_reason,created_at) VALUES(?,?,?,?,?,?)')
            .run(id, body.rating, message, 'pending', '', getNow().toISOString());
          createNotification(db, booking.provider_id, 'أُرسل تقييم لخدمتك بانتظار الاعتماد', booking.service_name);
        }
        saveAudit(db, user.id, `حجز خدمة ${id}: ${action}`);
      });
      return jsonResponse(res, 200, { ok: true });
    }

    const adminProviderMatch = pathname.match(/^\/api\/admin\/providers\/([A-Za-z0-9_-]+)$/);
    if (method === 'PATCH' && adminProviderMatch) {
      requireRole(user, ['admin']);
      const target = db.prepare("SELECT * FROM users WHERE id=? AND role='provider'").get(adminProviderMatch[1]);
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
      const provider = db.prepare("SELECT id,name,email FROM users WHERE id=? AND role='provider'").get(providerId);
      httpErrorIf(!provider, 404, 'مقدم الخدمات غير موجود.', 'not_found');

      if (method === 'DELETE') {
        httpErrorIf(!serviceId, 400, 'معرّف الخدمة مطلوب.', 'invalid_service');
        const existing = db.prepare('SELECT id,name FROM provider_services WHERE id=? AND provider_id=?').get(serviceId, providerId);
        httpErrorIf(!existing, 404, 'الخدمة غير موجودة.', 'not_found');
        dbTransaction(db, () => {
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
          db.prepare(`UPDATE provider_services SET category=?,name=?,description=?,vehicle_type=?,decoration_package=?,price=?,start=?,end=?,
            cancellation_policy=?,cancellation_days=?,active=?,updated_at=? WHERE id=? AND provider_id=?`)
            .run(category, name, description, vehicleType, decorationPackage, price, times.start, times.end,
              cancellation.policy, cancellation.days, active ? 1 : 0, now, id, providerId);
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
      const target = db.prepare("SELECT id FROM users WHERE id=? AND role='provider' AND active=1").get(providerCommissionMatch[1]);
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
      validatePassword(newPassword, loadPlatformSettings(db).password_min_length);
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
      const target = db.prepare('SELECT id,email FROM users WHERE id=?').get(adminPasswordResetMatch[1]);
      httpErrorIf(!target, 404, 'الحساب غير موجود.', 'user_not_found');
      httpErrorIf(target.id === user.id, 400, 'استخدم خيار تغيير كلمة المرور لحسابك.', 'cannot_reset_own_password');
      const body = await readJson(req);
      validatePassword(body.new_password, loadPlatformSettings(db).password_min_length);
      const passwordHashValue = await passwordHash(body.new_password);
      dbTransaction(db, () => {
        db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHashValue, target.id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
        saveAudit(db, user.id, `إعادة تعيين كلمة مرور الحساب ${target.email}`);
      });
      return jsonResponse(res, 200, { ok: true });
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
      httpErrorIf(!(payment instanceof TestPaymentProvider), 409, 'تسويات الخدمات متاحة بالمحاكاة فقط.', 'simulation_only');
      const body = await readJson(req);
      const providerId = validateText(body.provider_id, 'مقدم الخدمة', { max: 80 });
      const reference = validateText(body.reference, 'المرجع التجريبي', { min: 2, max: 100 });
      const amount = typeof body.amount === 'number' ? body.amount : NaN;
      httpErrorIf(!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000
        || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6,
      400, 'أدخل مبلغًا موجبًا صالحًا بمنزلتين عشريتين كحد أقصى.', 'invalid_payout_amount');
      const cents = Math.round(amount * 100);
      const payout = dbTransaction(db, () => {
        const provider = db.prepare("SELECT id,name FROM users WHERE id=? AND role='provider'").get(providerId);
        httpErrorIf(!provider, 404, 'مقدم الخدمة غير موجود.', 'payout_provider_not_found');
        httpErrorIf(db.prepare('SELECT 1 FROM service_payouts WHERE provider_id=? AND reference=? COLLATE NOCASE').get(providerId, reference),
          409, 'هذا المرجع التجريبي مسجل مسبقًا لمقدم الخدمة.', 'duplicate_payout_reference');
        const currentTime = getNow();
        const balance = loadServiceBalances(db, user, currentTime).find((item) => item.provider_id === providerId);
        httpErrorIf(!balance || cents > Math.round(balance.remaining * 100),
          409, 'المبلغ يتجاوز الرصيد التجريبي المتبقي لمقدم الخدمة.', 'payout_amount_exceeds_balance');
        const id = slugId('SERVICE-PAYOUT');
        const transferDate = localDateTime('Asia/Muscat', currentTime).slice(0, 10);
        const createdAt = currentTime.toISOString();
        db.prepare(`INSERT INTO service_payouts(id,provider_id,amount_cents,reference,transfer_date,created_by,created_at)
          VALUES(?,?,?,?,?,?,?)`).run(id, providerId, cents, reference, transferDate, user.id, createdAt);
        saveAudit(db, user.id, `تسجيل تحويل تجريبي لمقدم الخدمة «${provider.name}» بمبلغ ${amount} OMR`);
        persistNotification(db, providerId, 'تحويل تجريبي مسجل', 'سُجل تحويل تجريبي؛ لا توجد تحويلات مالية حقيقية.');
        return { id, provider_id: providerId, provider_name: provider.name, amount: cents / 100, reference, transfer_date: transferDate, created_at: createdAt };
      });
      return jsonResponse(res, 201, { payout });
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
        const balance = loadVenuePayoutBalances(db, user, getNow()).find((item) => item.venue_id === venue.id);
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

    const legalDocumentMatch = pathname.match(/^\/api\/legal-documents\/([a-z-]+)$/);
    if (method === 'PUT' && legalDocumentMatch) {
      requireRole(user, ['admin']);
      const documentKey = legalDocumentMatch[1];
      httpErrorIf(!LEGAL_DOCUMENT_KEYS.has(documentKey), 404, 'المستند المطلوب غير موجود.', 'not_found');
      const body = await readJson(req);
      httpErrorIf(!Array.isArray(body.sections) || body.sections.length < 1 || body.sections.length > 30,
        400, 'يجب أن يحتوي المستند على بند واحد على الأقل وبحد أقصى 30 بندًا.', 'invalid_legal_document');
      const sections = body.sections.map((section) => {
        httpErrorIf(!section || typeof section !== 'object' || Array.isArray(section),
          400, 'صيغة أحد بنود المستند غير صالحة.', 'invalid_legal_document');
        return {
          heading: masculinizeArabic(validateText(section.heading, 'عنوان البند', { max: 160 })),
          body: masculinizeArabic(validateText(section.body, 'نص البند', { max: 5000 })),
        };
      });
      httpErrorIf(sections.reduce((length, section) => length + section.heading.length + section.body.length, 0) > 9000,
        400, 'إجمالي نص المستند يتجاوز الحد المسموح.', 'invalid_legal_document');
      const updatedAt = getNow().toISOString();
      db.prepare(`INSERT INTO legal_documents(document_key,sections,updated_at,updated_by)
        VALUES(?,?,?,?) ON CONFLICT(document_key) DO UPDATE SET
        sections=excluded.sections,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
        .run(documentKey, JSON.stringify(sections), updatedAt, user.id);
      saveAudit(db, user.id, `تحديث المستند القانوني «${documentKey}»`);
      return jsonResponse(res, 200, {
        document: { key: documentKey, sections, updated_at: updatedAt },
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
      const actionRequired = "(b.status='pending' OR (b.payment_method='bank_transfer' AND b.payment_review_status='pending_review'))";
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
      const currencies = db.prepare(`SELECT b.currency,COUNT(*) AS count,SUM(b.total) AS gross,
          SUM((b.total-b.deposit-b.rental_refund)*b.commission_rate/100) AS commission,
          SUM((b.total-b.deposit-b.rental_refund)*(1-b.commission_rate/100)+b.damage_awarded) AS estimated_net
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
      const blockedDates = db.prepare(`SELECT d.date,v.id AS venue_id,v.name AS venue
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
        SELECT venue_id,date FROM venue_unavailable_dates WHERE date>=? AND date<=?`)
        .all(range.start, range.end, range.start, range.end);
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
        WHERE venue_id=? AND date>=? AND date<? AND status IN ('pending','awaiting_payment','confirmed')`)
        .all(venue.id, `${month}-01`, nextMonth).map((row) => row.date));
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
      saveAudit(db, user.id, 'حذف حساب العميل');
      dbTransaction(db, () => {
        db.prepare('DELETE FROM favorites WHERE customer_id=?').run(user.id);
        db.prepare('DELETE FROM notifications WHERE user_id=?').run(user.id);
        db.prepare(`UPDATE users SET name='حساب محذوف',email=?,password_hash=?,active=0 WHERE id=?`)
          .run(`deleted+${user.id}@invalid.local`, randomId(64), user.id);
        db.prepare(`UPDATE venues SET status='inactive' WHERE owner_id=?`).run(user.id);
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
      requireRole(user, ['customer']);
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

    if (method === 'POST' && pathname === '/api/ads') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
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
      const id = slugId('AD');
      const now = new Date().toISOString();
      db.prepare(`INSERT INTO ads (id,venue_id,title,description,placement,starts_on,ends_on,status,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, venueId, title, description, placement, startsOn, endsOn, status, now, now);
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

      const body = await readJson(req);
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
      db.prepare(`UPDATE ads SET venue_id=?,title=?,description=?,placement=?,starts_on=?,ends_on=?,status=?,updated_at=? WHERE id=?`)
        .run(venueId, title, description, placement, startsOn, endsOn, status, new Date().toISOString(), existing.id);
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
      const cancellation = validateCancellationPolicy(body.cancellation_policy ?? 'non_refundable', body.cancellation_days ?? 1);
      const bookingTimes = validateVenueTimes(body.booking_start, body.booking_end);
      const packages = validateVenuePackages(body.packages, price);
      const startingPrice = body.packages === undefined ? price : Math.min(...packages.map((item) => item.price));
      const promotion = validateVenuePromotion(body);
      const bankName = typeof body.bank_name === 'string' ? validateText(body.bank_name, 'اسم البنك', { min: 2, max: 120 }) : '';
      const bankAccountName = typeof body.bank_account_name === 'string' ? validateText(body.bank_account_name, 'اسم صاحب الحساب', { min: 2, max: 120 }) : '';
      const bankIban = typeof body.bank_iban === 'string' ? body.bank_iban.trim().replace(/\s+/g, '').toUpperCase() : '';
      httpErrorIf(Boolean(bankIban) && !/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(bankIban), 400, 'رقم IBAN غير صالح.', 'invalid_iban');
      if (user.role === 'owner') {
        httpErrorIf(!bankName || !bankAccountName || !bankIban, 400, 'بيانات البنك والحساب مطلوبة لصاحب القاعه.', 'bank_details_required');
      }
      httpErrorIf(!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 20000, 400, 'سعة القاعة غير صالحة.', 'invalid_capacity');
      httpErrorIf(!Number.isFinite(price) || price < 1 || price > 1_000_000, 400, 'سعر القاعة غير صالح.', 'invalid_price');
      const features = parseJsonArray(body.features || [], 'الخدمات');
      const market = db.prepare('SELECT code FROM markets WHERE code=? AND active=1').get(body.market_code || 'OM');
      httpErrorIf(!market, 400, 'السوق غير مفعّل.', 'market_inactive');
      const id = `v-${randomId(12)}`;
      const status = user.role === 'admin'
        ? (body.status === 'inactive' ? 'inactive' : 'active')
        : settings.auto_approve_venues ? 'active' : 'review';
      db.prepare(`INSERT INTO venues(id,venue_number,license_number,governorate,name,city,area,capacity,price,deposit,cancellation_policy,cancellation_days,booking_start,booking_end,packages,latitude,longitude,type,features,policies,change_policy,installment_details,market_code,owner_id,status,is_featured,offer_title,offer_description,offer_expires_at,bank_name,bank_account_name,bank_iban,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        id, nextVenueNumber(db), licenseNumber, governorate, name, city, area, capacity, startingPrice, deposit, cancellation.policy, cancellation.days, bookingTimes.start, bookingTimes.end, JSON.stringify(packages), coordinates.latitude, coordinates.longitude, type, JSON.stringify(features), policies, changePolicy, installmentDetails, market.code,
        user.role === 'owner' ? user.id : null, status, promotion.isFeatured ? 1 : 0, promotion.offerTitle,
        promotion.offerDescription, promotion.offerExpiresAt, bankName, bankAccountName, bankIban, getNow().toISOString(), getNow().toISOString(),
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
      const cancellation = validateCancellationPolicy(body.cancellation_policy ?? venue.cancellation_policy, body.cancellation_days ?? venue.cancellation_days);
      const bookingTimes = validateVenueTimes(
        body.booking_start === undefined ? venue.booking_start : body.booking_start,
        body.booking_end === undefined ? venue.booking_end : body.booking_end,
      );
      const packages = body.packages === undefined ? venue.packages : validateVenuePackages(body.packages, price);
      const startingPrice = body.packages === undefined ? price : Math.min(...packages.map((item) => item.price));
      const features = body.features === undefined ? venue.features : parseJsonArray(body.features, 'الخدمات');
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
          httpErrorIf((body.owner_id || null) !== venue.owner_id && Boolean(db.prepare(`SELECT 1 FROM bookings
            WHERE venue_id=? AND deposit>0 AND (status IN ('pending','awaiting_payment','confirmed')
              OR (status='cancelled' AND payment_status='paid')) LIMIT 1`).get(venue.id)),
          409, 'لا يمكن تغيير مالك القاعة لوجود حجوزات تأمين أو تسويات مرتبطة بالمالك الحالي.', 'venue_has_deposit_bookings');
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
          latitude: coordinates.latitude, longitude: coordinates.longitude, features, policies,
          offer_title: promotion.offerTitle, offer_description: promotion.offerDescription, offer_expires_at: promotion.offerExpiresAt,
          bank_name: bankName, bank_account_name: bankAccountName, bank_iban: bankIban, setup_complete: Boolean(setupComplete),
        }));
        saveAudit(db, user.id, `تعديل بيانات قاعة «${name}» بانتظار الإرسال`);
        return jsonResponse(res, 200, { venue: venueEditView(venue, edit), edit_revision: edit.revision });
      }
      db.prepare(`UPDATE venues SET license_number=?,governorate=?,name=?,city=?,area=?,type=?,capacity=?,price=?,deposit=?,cancellation_policy=?,cancellation_days=?,booking_start=?,booking_end=?,packages=?,latitude=?,longitude=?,features=?,policies=?,change_policy=?,installment_details=?,owner_id=?,status=?,setup_complete=?,
        is_featured=?,offer_title=?,offer_description=?,offer_expires_at=?,bank_name=?,bank_account_name=?,bank_iban=?,updated_at=? WHERE id=?`)
        .run(licenseNumber, location.governorate, name, location.city, area, type, capacity, startingPrice, deposit, cancellation.policy, cancellation.days, bookingTimes.start, bookingTimes.end, JSON.stringify(packages), coordinates.latitude, coordinates.longitude, JSON.stringify(features), policies, changePolicy, installmentDetails, ownerId, status, setupComplete,
          promotion.isFeatured ? 1 : 0, promotion.offerTitle, promotion.offerDescription, promotion.offerExpiresAt, bankName, bankAccountName, bankIban, getNow().toISOString(), venue.id);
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
          httpErrorIf(edit.status !== 'editing', 409, 'أُرسلت التعديلات للمراجعة بالفعل.', 'venue_edit_changed');
          httpErrorIf(Boolean(db.prepare('SELECT 1 FROM venue_edit_uploads WHERE venue_id=?').get(venue.id)),
            409, 'انتظر اكتمال رفع الملفات قبل إرسال التعديلات.', 'venue_upload_in_progress');
          db.prepare("UPDATE venue_edit_drafts SET status='pending',updated_at=? WHERE venue_id=?").run(getNow().toISOString(), venue.id);
          notifyAdmins(db, 'تعديلات قاعة للمراجعة', venue.name);
          saveAudit(db, user.id, `إرسال تعديلات قاعة «${venue.name}» للمراجعة`);
        } else if (action === 'discard') {
          db.prepare('DELETE FROM venue_edit_uploads WHERE venue_id=?').run(venue.id);
          db.prepare('DELETE FROM venue_edit_drafts WHERE venue_id=?').run(venue.id);
          saveAudit(db, user.id, `إلغاء تعديلات قاعة «${venue.name}»`);
        } else {
          httpErrorIf(action === 'approve' && edit.status !== 'pending', 409, 'لم تعد التعديلات جاهزة للمراجعة.', 'venue_edit_changed');
          if (action === 'approve') {
            httpErrorIf(JSON.stringify(venueEditSnapshot(db, venue)) !== JSON.stringify(edit.base), 409,
              'تغيرت بيانات القاعة المنشورة منذ إرسال التعديلات. ارفض الطلب واطلب من المالك إعادة إرساله.', 'venue_edit_conflict');
            const values = VENUE_EDIT_FIELDS.map((key) => {
              const value = edit.draft.fields[key];
              return ['features', 'packages'].includes(key) ? JSON.stringify(value) : key === 'setup_complete' ? Number(value) : value;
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
            createNotification(db, edit.owner_id, 'تم اعتماد تعديلات القاعة', venue.name);
          } else {
            if (db.prepare('SELECT 1 FROM users WHERE id=?').get(edit.owner_id)) {
              createNotification(db, edit.owner_id, 'رُفضت تعديلات القاعة', `${venue.name} · ${reason}`);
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
      const findConflicts = db.prepare(`SELECT DISTINCT date FROM bookings WHERE venue_id=? AND date>=? AND date<=?
        AND status IN ('pending','awaiting_payment','confirmed') ORDER BY date`);
      const insert = db.prepare('INSERT OR IGNORE INTO venue_unavailable_dates(venue_id,date,created_at) VALUES(?,?,?)');
      const remove = db.prepare('DELETE FROM venue_unavailable_dates WHERE venue_id=? AND date>=? AND date<=?');
      const createdAt = getNow().toISOString();
      const result = applyUnavailableDateRange(db, range, {
        findConflicts: () => findConflicts.all(venue.id, range.start, range.end),
        insertDate: (date) => insert.run(venue.id, date, createdAt),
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
      dbTransaction(db, () => {
        if (body.blocked) {
          httpErrorIf(Boolean(db.prepare(`SELECT 1 FROM bookings WHERE venue_id=? AND date=?
            AND status IN ('pending','awaiting_payment','confirmed') LIMIT 1`).get(venue.id, date)),
          409, 'لا يمكن إغلاق تاريخ له طلب حجز قائم.', 'date_has_booking');
          db.prepare('INSERT OR IGNORE INTO venue_unavailable_dates(venue_id,date,created_at) VALUES(?,?,?)')
            .run(venue.id, date, getNow().toISOString());
        } else {
          db.prepare('DELETE FROM venue_unavailable_dates WHERE venue_id=? AND date=?').run(venue.id, date);
        }
      });
      saveAudit(db, user.id, `${body.blocked ? 'إغلاق' : 'إتاحة'} تاريخ ${date} لقاعة «${venue.name}»`);
      return jsonResponse(res, 200, { venue_id: venue.id, date, blocked: body.blocked });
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
        httpErrorIf(!content.length || content.length > MAX_UPLOAD_BYTES, 413, 'حجم الصورة يتجاوز الحد المسموح للرفع.', 'image_too_large');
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
      httpErrorIf(!body.criteria || typeof body.criteria !== 'object' || Array.isArray(body.criteria)
        || Object.keys(body.criteria).length !== REVIEW_CATEGORY_KEYS.length
        || REVIEW_CATEGORY_KEYS.some((key) => !Object.hasOwn(body.criteria, key)),
      400, 'أكمل تقييم جميع الجوانب الستة.', 'invalid_review_criteria');
      const criteria = Object.fromEntries(REVIEW_CATEGORY_KEYS.map((key) => {
        const score = Number(body.criteria[key]);
        httpErrorIf(!Number.isInteger(score) || score < 1 || score > 5, 400, 'يجب أن يكون كل تقييم بين نجمة وخمس نجوم.', 'invalid_review_criteria');
        return [key, score];
      }));
      const rating = Math.round(Object.values(criteria).reduce((sum, score) => sum + score, 0) / REVIEW_CATEGORY_KEYS.length);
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
      httpErrorIf(user.id === demoAccounts.customer, 403, 'سجّل الدخول أو أنشئ حسابًا قبل إجراء الحجز.', 'registration_required');
      const body = await readJson(req);
      const venue = findVenue(db, validateText(body.venue_id, 'القاعة', { max: 80 }));
      httpErrorIf(!venue || venue.status !== 'active', 404, 'القاعة غير متاحة للحجز.', 'venue_unavailable');
      const market = db.prepare('SELECT * FROM markets WHERE code=? AND active=1').get(venue.market_code);
      httpErrorIf(!market, 400, 'سوق القاعة متوقف حاليًا.', 'market_inactive');
      const date = typeof body.date === 'string' ? body.date : '';
      httpErrorIf(!isIsoDate(date) || date <= todayInTimeZone(market.time_zone), 400, 'اختر تاريخًا مستقبليًا للمناسبة.', 'invalid_date');
      httpErrorIf((body.start !== undefined && body.start !== venue.booking_start)
        || (body.end !== undefined && body.end !== venue.booking_end),
      409, 'أوقات الحجز المحددة من صاحب القاعة مختلفة. حدّث الصفحة وحاول مجددًا.', 'booking_time_changed');
      const guests = Number(body.guests);
      httpErrorIf(!Number.isSafeInteger(guests) || guests < 1 || guests > venue.capacity, 400, `لا تتجاوز السعة المتاحة (${venue.capacity} ضيفًا).`, 'invalid_capacity');
      const packageName = validateText(body.package || 'الباقة الأساسية', 'الباقة', { max: 60 });
      const selectedPackage = venue.packages.find((item) => item.name === packageName);
      httpErrorIf(!selectedPackage, 400, 'اختر إحدى الباقات المتاحة لهذه القاعة.', 'invalid_package');
      const price = selectedPackage.price;
      const extra = 0;
      const tax = Number((price * Number(market.tax) / 100).toFixed(2));
      const cancellationDays = effectiveCancellationDays(venue.cancellation_policy, venue.cancellation_days, settings);
      httpErrorIf(!settings.allow_cancellations && body.cancellation_allowed !== false, 409, 'الإلغاء غير متاح لهذا الحجز. حدّث الصفحة وراجع الشروط.', 'cancellation_policy_changed');
      httpErrorIf(settings.allow_cancellations && body.cancellation_allowed === false, 409, 'تغيرت شروط الإلغاء. حدّث الصفحة وراجعها.', 'cancellation_policy_changed');
      httpErrorIf((body.deposit ?? 0) !== venue.deposit, 409, 'تغير مبلغ التأمين. حدّث الصفحة وراجع الإجمالي قبل الحجز.', 'deposit_changed');
      httpErrorIf((venue.deposit > 0 || cancellationDays !== venue.cancellation_days) && (body.cancellation_policy !== venue.cancellation_policy
        || body.cancellation_days !== cancellationDays),
      409, 'تغيرت سياسة الإلغاء أو لم تُراجع. حدّث الصفحة قبل الحجز.', 'cancellation_policy_changed');
      httpErrorIf(venue.deposit > 0 && !(payment instanceof TestPaymentProvider), 409, 'حجوزات التأمين متاحة في وضع المحاكاة فقط.', 'deposit_simulation_only');
      const total = Number((price + extra + tax + venue.deposit).toFixed(2));
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
      let booking;
      dbTransaction(db, () => {
        if (isVenueDateBlocked(db, venue.id, date)) throw new HttpError(409, 'القاعة غير متاحة في هذا التاريخ. اختر يومًا آخر.', 'date_unavailable');
        if (bookingsConflict(db, venue.id, date, venue.booking_start, venue.booking_end)) throw new HttpError(409, 'يتعارض الموعد مع حجز قائم. اختر موعدًا آخر.', 'booking_conflict');
        const created = getNow().toISOString();
        const seq = Number(db.prepare(`INSERT INTO bookings(id,customer_id,venue_id,date,start,end,guests,package,price,extra,tax,total,deposit,cancellation_policy,cancellation_days,currency,commission_rate,status,payment_status,note,created_at,updated_at,cancellation_allowed)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'unpaid',?,?,?,?)`).run(
          `pending-${randomId(12)}`, user.id, venue.id, date, venue.booking_start, venue.booking_end, guests, packageName, price, extra, tax, total, venue.deposit, venue.cancellation_policy, cancellationDays, market.currency_code, venue.commission_rate, settings.auto_approve_bookings ? 'awaiting_payment' : 'pending', note, created, created, settings.allow_cancellations ? 1 : 0,
        ).lastInsertRowid);
        const id = `RW-${String(seq).padStart(4, '0')}`;
        db.prepare('UPDATE bookings SET id=? WHERE seq=?').run(id, seq);
        booking = db.prepare(`SELECT b.*,u.name AS customer,v.name AS venue FROM bookings b JOIN users u ON u.id=b.customer_id JOIN venues v ON v.id=b.venue_id WHERE b.id=?`).get(id);
        const owner = db.prepare('SELECT owner_id FROM venues WHERE id=?').get(venue.id);
        if (owner?.owner_id && settings.notify_owner_booking) createNotification(db, owner.owner_id, 'طلب حجز جديد على قاعتك', `${id} · ${venue.name}`);
        if (settings.notify_admin_new_booking) notifyAdmins(db, 'طلب حجز جديد', `${id} · ${venue.name}`);
        if (settings.auto_approve_bookings && settings.notify_customer_status) {
          createNotification(db, user.id, 'قُبل طلب الحجز تلقائيًا', `${id} · يمكنك الآن إتمام الدفع`);
        }
        saveAudit(db, user.id, `طلب حجز ${id} · ${venue.name}`);
      });
      return jsonResponse(res, 201, { booking: formatBooking(booking, false) });
    }

    match = pathname.match(/^\/api\/bookings\/([A-Za-z0-9_-]+)\/(approve|reject|pay|cancel|support|verify-payment|reject-payment|refund|deposit-owner|deposit-review|record-refund)$/);
    if (match) {
      const [, bookingId, action] = match;
      const booking = db.prepare(`SELECT b.*,v.name AS venue,v.owner_id,v.market_code,v.bank_name,v.bank_account_name,v.bank_iban,u.name AS customer FROM bookings b
        JOIN venues v ON v.id=b.venue_id JOIN users u ON u.id=b.customer_id WHERE b.id=?`).get(bookingId);
      httpErrorIf(!booking, 404, 'لم يُعثر على الحجز.', 'not_found');
      if (['deposit-owner', 'deposit-review', 'record-refund'].includes(action)) {
        const body = await readJson(req);
        const market = db.prepare('SELECT time_zone FROM markets WHERE code=?').get(booking.market_code);
        const result = dbTransaction(db, () => {
          const current = db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id);
          httpErrorIf(!current.deposit || current.payment_status !== 'paid', 409, 'لا يوجد تأمين مدفوع لهذا الحجز.', 'deposit_not_available');
          if (action === 'deposit-owner') {
            requireRole(user, ['owner', 'admin']);
            assertVenueAccess(user, { id: booking.venue_id, owner_id: booking.owner_id });
            httpErrorIf(user.role === 'admin' && booking.owner_id, 403, 'قرار المعاينة لصاحب القاعة.', 'owner_only');
            httpErrorIf(current.status !== 'confirmed' || !bookingHasEnded(current, market.time_zone, getNow())
              || current.deposit_status !== 'awaiting_owner', 409, 'التأمين ليس بانتظار قرار صاحب القاعة بعد انتهاء الحجز.', 'invalid_deposit_state');
            httpErrorIf(!['approve', 'object'].includes(body.decision), 400, 'اختر الموافقة أو الاعتراض.', 'invalid_deposit_decision');
            const claim = body.decision === 'object' ? validateVenueDeposit(body.amount) : 0;
            httpErrorIf(body.decision === 'object' && (claim <= 0 || claim > current.deposit), 400, 'يجب أن يكون مبلغ الضرر موجبًا ولا يتجاوز التأمين.', 'invalid_damage_amount');
            const reason = body.decision === 'object' ? validateText(body.reason, 'سبب الاعتراض', { min: 5, max: 500 }) : '';
            db.prepare(`UPDATE bookings SET deposit_status=?,damage_claim=?,damage_reason=?,refund_due=?,refund_status=?,updated_at=? WHERE id=?`)
              .run(body.decision === 'approve' ? 'refund_due' : 'disputed', claim, reason,
                body.decision === 'approve' ? current.deposit : 0, body.decision === 'approve' ? 'due' : '', getNow().toISOString(), current.id);
            notifyAdmins(db, body.decision === 'approve' ? 'التأمين بانتظار الإرجاع التجريبي' : 'اعتراض على التأمين', current.id);
            createNotification(db, current.customer_id, body.decision === 'approve' ? 'وافق صاحب القاعة على إرجاع التأمين' : 'اعترض صاحب القاعة على التأمين', `${current.id} · ${body.decision === 'approve' ? 'بانتظار الإدارة' : 'بانتظار مراجعة الإدارة'}`, 'notify_customer_status');
            saveAudit(db, user.id, `قرار تأمين ${current.id}: ${body.decision} ${claim}`);
          } else if (action === 'deposit-review') {
            requireRole(user, ['admin']);
            httpErrorIf(current.status !== 'confirmed' || current.deposit_status !== 'disputed', 409, 'لا يوجد اعتراض ينتظر المراجعة.', 'invalid_deposit_state');
            const awarded = validateVenueDeposit(body.amount);
            httpErrorIf(awarded > current.damage_claim, 400, 'لا يتجاوز الخصم مبلغ الاعتراض.', 'invalid_damage_amount');
            const refund = Number((current.deposit - awarded).toFixed(2));
            const reason = validateText(body.reason, 'قرار الإدارة', { min: 5, max: 500 });
            db.prepare(`UPDATE bookings SET deposit_status=?,damage_awarded=?,refund_due=?,refund_status=?,updated_at=? WHERE id=?`)
              .run(refund ? 'refund_due' : 'settled', awarded, refund, refund ? 'due' : '', getNow().toISOString(), current.id);
            createNotification(db, current.customer_id, 'راجعت الإدارة التأمين', `${current.id} · خصم ${awarded} ${current.currency}؛ ${reason}`, 'notify_customer_status');
            if (booking.owner_id) createNotification(db, booking.owner_id, 'راجعت الإدارة اعتراض التأمين', `${current.id} · المبلغ المعتمد ${awarded} ${current.currency}`, 'notify_owner_booking');
            saveAudit(db, user.id, `مراجعة تأمين ${current.id}: خصم ${awarded}؛ ${reason}`);
          } else {
            requireRole(user, ['admin']);
            httpErrorIf(current.refund_status !== 'due' || current.refund_due <= 0, 409, 'لا يوجد مبلغ ينتظر تسجيل الإرجاع.', 'invalid_refund_state');
            const reference = validateText(body.reference, 'مرجع التسجيل التجريبي', { min: 2, max: 100 });
            db.prepare(`UPDATE bookings SET refund_status='recorded',refund_reference=?,deposit_status='settled',updated_at=? WHERE id=?`)
              .run(reference, getNow().toISOString(), current.id);
            createNotification(db, current.customer_id, 'سُجل إرجاع تجريبي', `${current.id} · ${current.refund_due} ${current.currency} · لا تحويل حقيقي`, 'notify_customer_status');
            saveAudit(db, user.id, `تسجيل إرجاع تجريبي ${current.id}: ${current.refund_due} ${current.currency} · ${reference}`);
          }
          return db.prepare('SELECT * FROM bookings WHERE id=?').get(current.id);
        });
        return jsonResponse(res, 200, { booking: formatBooking(result, user.role !== 'customer') });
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
            db.prepare(`UPDATE bookings SET status='awaiting_payment',updated_at=? WHERE id=? AND status='pending'`).run(getNow().toISOString(), booking.id);
            createNotification(db, booking.customer_id, 'وافق صاحب القاعه على طلبك', `يمكنك الآن إتمام الدفع · ${booking.id}`, 'notify_customer_status');
            saveAudit(db, user.id, `الموافقة على ${booking.id}؛ بانتظار الدفع`);
          });
        } else {
          const reason = validateText(body.reason, 'سبب الرفض', { min: 5, max: 500 });
          db.prepare(`UPDATE bookings SET status='rejected',rejection_reason=?,updated_at=? WHERE id=? AND status='pending'`).run(reason, getNow().toISOString(), booking.id);
          createNotification(db, booking.customer_id, 'تعذر قبول طلب الحجز', `${booking.venue} · ${reason}`, 'notify_customer_status');
          saveAudit(db, user.id, `رفض ${booking.id}: ${reason}`);
        }
        return jsonResponse(res, 200, { booking: formatBooking(db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id)) });
      }
      if (action === 'verify-payment') {
        requireRole(user, ['admin', 'owner']);
        assertVenueAccess(user, { id: booking.venue_id, owner_id: booking.owner_id });
        httpErrorIf(booking.payment_method !== 'bank_transfer' || booking.payment_review_status !== 'pending_review' || !booking.payment_receipt,
          409, 'لا يوجد إيصال تحويل ينتظر المراجعة.', 'receipt_not_pending');
        const verified = dbTransaction(db, () => {
          const reference = `TST-${randomBytes(6).toString('hex').toUpperCase()}`;
          db.prepare(`UPDATE bookings SET status='confirmed',payment_status='paid',payment_review_status='approved',payment_review_reason='',provider_reference=?,updated_at=? WHERE id=?`)
            .run(reference, getNow().toISOString(), booking.id);
          db.prepare(`INSERT INTO payment_attempts(id,booking_id,provider,status,amount,currency,provider_reference,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?)`).run(slugId('PAY'), booking.id, 'bank_transfer', 'paid', Number(booking.total), booking.currency, reference, getNow().toISOString(), getNow().toISOString());
          createNotification(db, booking.customer_id, 'تم قبول إيصال التحويل', `${booking.venue} · تأكد الحجز`, 'notify_customer_status');
          saveAudit(db, user.id, `قبول إيصال تحويل للحجز ${booking.id}`);
          return db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id);
        });
        return jsonResponse(res, 200, { booking: formatBooking(verified) });
      }
      if (action === 'reject-payment') {
        requireRole(user, ['admin', 'owner']);
        assertVenueAccess(user, { id: booking.venue_id, owner_id: booking.owner_id });
        httpErrorIf(booking.payment_method !== 'bank_transfer' || booking.payment_review_status !== 'pending_review',
          409, 'لا يوجد إيصال تحويل ينتظر المراجعة.', 'receipt_not_pending');
        const body = await readJson(req);
        const reason = validateText(body.reason, 'سبب رفض الإيصال', { min: 5, max: 500 });
        const rejected = dbTransaction(db, () => {
          db.prepare(`UPDATE bookings SET payment_status='unpaid',payment_review_status='rejected',payment_review_reason=?,updated_at=? WHERE id=?`)
            .run(reason, getNow().toISOString(), booking.id);
          createNotification(db, booking.customer_id, 'يرجى إعادة رفع إيصال التحويل', `${booking.venue} · ${reason}`, 'notify_customer_status');
          saveAudit(db, user.id, `رفض إيصال تحويل للحجز ${booking.id}: ${reason}`);
          return db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id);
        });
        return jsonResponse(res, 200, { booking: formatBooking(rejected) });
      }
      if (action === 'refund') {
        requireRole(user, ['admin']);
        httpErrorIf(booking.deposit > 0, 409, 'استخدم تسوية التأمين أو إلغاء العميل لهذا الحجز.', 'deposit_refund_requires_settlement');
        httpErrorIf(booking.payment_status !== 'paid', 409, 'لا يمكن استرداد حجز غير مدفوع.', 'refund_not_allowed');
        const body = await readJson(req);
        const reason = validateText(body.reason, 'سبب الاسترداد', { min: 5, max: 500 });
        if (typeof payment.refund === 'function') {
          await payment.refund({
            bookingId: booking.id,
            reference: booking.provider_reference,
            amount: Number(booking.total),
            currency: booking.currency,
            reason,
          });
        }
        db.prepare(`UPDATE bookings SET payment_status='refunded',status='cancelled',cancellation_reason=?,updated_at=? WHERE id=?`)
          .run(reason, getNow().toISOString(), booking.id);
        db.prepare(`UPDATE payment_attempts SET status='refunded',updated_at=? WHERE booking_id=?`).run(getNow().toISOString(), booking.id);
        createNotification(db, booking.customer_id, 'تم تسجيل استرداد الحجز', `${booking.id} · ${reason}`, 'notify_customer_status');
        saveAudit(db, user.id, `استرداد الحجز ${booking.id}: ${reason}`);
        return jsonResponse(res, 200, { booking: formatBooking(db.prepare('SELECT * FROM bookings WHERE id=?').get(booking.id)) });
      }
      if (action === 'pay') {
        requireRole(user, ['customer']);
        httpErrorIf(booking.customer_id !== user.id, 403, 'لا يمكن دفع حجز لحساب آخر.', 'forbidden');
        const body = await readJson(req);
        const paymentMethod = body.payment_method
          ? validateText(body.payment_method, 'طريقة الدفع', { max: 40 })
          : 'bank_card';
        httpErrorIf(!['bank_card', 'digital_wallet', 'apple_pay', 'samsung_pay', 'bank_transfer'].includes(paymentMethod),
          400, 'طريقة الدفع غير مدعومة.', 'invalid_payment_method');
        httpErrorIf(booking.deposit > 0 && (!(payment instanceof TestPaymentProvider) || paymentMethod === 'bank_transfer'),
          409, 'حجز التأمين متاح بالدفع التجريبي فقط؛ التحويل البنكي غير متاح حتى إعداد حساب الإدارة.', 'deposit_payment_unavailable');
        const currentBeforePayment = db.prepare(`SELECT * FROM bookings WHERE id=?`).get(booking.id);
        httpErrorIf(currentBeforePayment.status !== 'awaiting_payment' || currentBeforePayment.payment_status !== 'unpaid', 409, 'الحجز لم يصل إلى مرحلة الدفع أو سبق دفعه.', 'invalid_booking_state');
        let receiptPath = '';
        if (paymentMethod === 'bank_transfer') {
          httpErrorIf(!booking.bank_name || !booking.bank_account_name || !booking.bank_iban, 409, 'لم تضيف القاعة بيانات حساب بنكي للتحويل.', 'bank_details_missing');
          const parsed = typeof body.receipt_data_url === 'string'
            ? body.receipt_data_url.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/)
            : null;
          httpErrorIf(!parsed, 400, 'يجب إرفاق صورة إيصال التحويل بصيغة JPEG أو PNG أو WebP.', 'receipt_required');
          const content = Buffer.from(parsed[2], 'base64');
          httpErrorIf(!content.length || content.length > MAX_UPLOAD_BYTES, 400, 'صورة الإيصال غير صالحة أو تتجاوز ١٠ ميغابايت.', 'invalid_receipt');
          const signatures = {
            jpeg: content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff,
            png: content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
            webp: content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP',
          };
          httpErrorIf(!signatures[parsed[1]], 400, 'محتوى صورة الإيصال لا يطابق نوع الملف.', 'invalid_receipt');
          const extension = { jpeg: 'jpg', png: 'png', webp: 'webp' }[parsed[1]];
          receiptPath = `/media/${randomBytes(20).toString('hex')}.${extension}`;
          await mkdir(uploadsDirectory, { recursive: true, mode: 0o700 });
          await writeFile(path.join(uploadsDirectory, receiptPath.slice('/media/'.length)), content, { flag: 'wx', mode: 0o600 });
        }
        const result = paymentMethod === 'bank_transfer'
          ? null
          : await payment.confirm({ bookingId: currentBeforePayment.id, amount: Number(currentBeforePayment.total), currency: currentBeforePayment.currency, paymentMethod });
        if (paymentMethod !== 'bank_transfer') {
          httpErrorIf(!result || result.status !== 'paid' || !result.reference, 502, 'لم يؤكد مزود الدفع نجاح العملية.', 'payment_failed');
        }
        const paid = dbTransaction(db, () => {
          const current = db.prepare(`SELECT * FROM bookings WHERE id=?`).get(booking.id);
          httpErrorIf(current.status !== 'awaiting_payment' || current.payment_status !== 'unpaid', 409, 'الحجز لم يصل إلى مرحلة الدفع أو سبق دفعه.', 'invalid_booking_state');
          if (paymentMethod === 'bank_transfer') {
            db.prepare(`UPDATE bookings SET payment_method=?,payment_receipt=?,payment_review_status='pending_review',payment_review_reason='',provider_reference='',updated_at=? WHERE id=?`)
              .run(paymentMethod, receiptPath, getNow().toISOString(), current.id);
            db.prepare(`INSERT INTO payment_attempts(id,booking_id,provider,status,amount,currency,provider_reference,created_at,updated_at)
              VALUES(?,?,?,?,?,?,?,?,?)`).run(slugId('PAY'), current.id, 'bank_transfer', 'pending', Number(current.total), current.currency, '', getNow().toISOString(), getNow().toISOString());
            const owner = db.prepare('SELECT owner_id FROM venues WHERE id=?').get(current.venue_id);
            if (owner?.owner_id) createNotification(db, owner.owner_id, 'وصل إيصال تحويل وينتظر المراجعة', `${booking.venue} · ${current.id}`, 'notify_owner_booking');
            notifyAdmins(db, 'إيصال تحويل ينتظر المراجعة', `${booking.venue} · ${current.id}`);
            saveAudit(db, user.id, `رفع إيصال تحويل للحجز ${current.id}`);
            return db.prepare('SELECT * FROM bookings WHERE id=?').get(current.id);
          }
          httpErrorIf(!result || result.status !== 'paid' || !result.reference, 502, 'لم يؤكد مزود الدفع نجاح العملية.', 'payment_failed');
          db.prepare(`UPDATE bookings SET status='confirmed',payment_status='paid',provider_reference=?,payment_method=?,payment_receipt=?,deposit_status=CASE WHEN deposit>0 THEN 'awaiting_owner' ELSE '' END,updated_at=? WHERE id=? AND status='awaiting_payment' AND payment_status='unpaid'`)
            .run(result.reference, paymentMethod, receiptPath, getNow().toISOString(), current.id);
          db.prepare(`INSERT INTO payment_attempts(id,booking_id,provider,status,amount,currency,provider_reference,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?)`).run(slugId('PAY'), current.id, paymentMethod, 'paid', Number(current.total), current.currency, result.reference, getNow().toISOString(), getNow().toISOString());
          const owner = db.prepare('SELECT owner_id FROM venues WHERE id=?').get(current.venue_id);
          if (owner?.owner_id) createNotification(db, owner.owner_id, 'تم التحقق من الدفع', `${booking.venue} · ${current.id}`, 'notify_owner_booking');
          notifyAdmins(db, 'تم تأكيد الدفع والحجز', `${booking.venue} · ${current.id}`);
          saveAudit(db, user.id, `تأكيد دفع ${current.id} عبر ${payment.name} · ${paymentMethod}`);
          return db.prepare('SELECT * FROM bookings WHERE id=?').get(current.id);
        });
        return jsonResponse(res, 200, { booking: formatBooking(paid, false), payment_mode: payment.name });
      }
      if (action === 'cancel') {
        requireRole(user, ['customer']);
        httpErrorIf(booking.customer_id !== user.id, 403, 'لا يمكن إلغاء حجز لحساب آخر.', 'forbidden');
        httpErrorIf(!booking.cancellation_allowed, 409, 'الإلغاء غير متاح وفق الشروط التي عُرضت عند الحجز.', 'cancellation_disabled');
        if (booking.deposit > 0 && booking.status === 'confirmed' && booking.payment_status === 'paid') {
          const market = db.prepare('SELECT time_zone FROM markets WHERE code=?').get(booking.market_code);
          const localNow = localDateTime(market.time_zone, getNow());
          httpErrorIf(localNow >= `${booking.date}T${booking.start}:00`, 409, 'لا يمكن إلغاء الحجز بعد بدء الموعد.', 'cancellation_too_late');
          const days = (Date.parse(`${booking.date}T00:00:00Z`) - Date.parse(`${localNow.slice(0, 10)}T00:00:00Z`)) / 86400000;
          const rentalRefund = booking.cancellation_policy === 'deadline' && days >= booking.cancellation_days
            ? Number((booking.total - booking.deposit).toFixed(2)) : 0;
          const refundDue = Number((booking.deposit + rentalRefund).toFixed(2));
          dbTransaction(db, () => {
            const changed = db.prepare(`UPDATE bookings SET status='cancelled',cancellation_reason='إلغاء بطلب العميل',
              deposit_status='refund_due',refund_status='due',refund_due=?,rental_refund=?,updated_at=?
              WHERE id=? AND status='confirmed' AND payment_status='paid' AND deposit_status='awaiting_owner'`)
              .run(refundDue, rentalRefund, getNow().toISOString(), booking.id);
            httpErrorIf(!changed.changes, 409, 'تغيرت حالة الحجز؛ حدّث الصفحة.', 'invalid_booking_state');
            notifyAdmins(db, 'إلغاء حجز وتأمين بانتظار الإرجاع التجريبي', `${booking.id} · ${refundDue} ${booking.currency}`);
            if (booking.owner_id) createNotification(db, booking.owner_id, 'ألغى العميل الحجز', `${booking.id} · ${booking.venue}`, 'notify_owner_booking');
            createNotification(db, booking.customer_id, 'سُجل طلب إرجاع تجريبي', `${booking.id} · ${refundDue} ${booking.currency} · بانتظار الإدارة`, 'notify_customer_status');
            saveAudit(db, user.id, `إلغاء ${booking.id}؛ الإرجاع التجريبي المستحق ${refundDue}`);
          });
          return jsonResponse(res, 200, { ok: true });
        }
        httpErrorIf(!['pending', 'awaiting_payment'].includes(booking.status) || booking.payment_status === 'paid', 409, 'يتطلب إلغاء هذا الحجز مراجعة الإدارة وسياسة الاسترداد.', 'cancellation_review_required');
        db.prepare(`UPDATE bookings SET status='cancelled',cancellation_reason='إلغاء بطلب العميل',updated_at=? WHERE id=?`).run(getNow().toISOString(), booking.id);
        if (booking.owner_id) createNotification(db, booking.owner_id, 'طلب العميل إلغاء حجز', `${booking.id} · ${booking.venue}`, 'notify_owner_booking');
        notifyAdmins(db, 'طلب العميل إلغاء حجز', `${booking.id} · ${booking.venue}`);
        saveAudit(db, user.id, `إلغاء الحجز ${booking.id}`);
        return jsonResponse(res, 200, { ok: true });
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
      db.prepare('UPDATE markets SET tax=?,active=?,symbol=?,cities=? WHERE code=?').run(tax, active, symbol, JSON.stringify(cities), market.code);
      saveAudit(db, user.id, `تحديث إعدادات سوق ${market.name}`);
      return jsonResponse(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/reports') {
      requireRole(user, ['admin']);
      const summary = db.prepare(`SELECT COUNT(*) AS bookings,
        SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status='awaiting_payment' THEN 1 ELSE 0 END) AS awaiting_payment,
        SUM(CASE WHEN status='confirmed' THEN 1 ELSE 0 END) AS confirmed,
        SUM(CASE WHEN payment_status='paid' THEN total ELSE 0 END) AS paid_total
        FROM bookings`).get();
      return jsonResponse(res, 200, { summary });
    }

    throw new HttpError(404, 'المسار المطلوب غير موجود.', 'not_found');
  }

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://cdn.onesignal.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org https://*.tile.openstreetmap.org; connect-src 'self' https://api.onesignal.com https://*.onesignal.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    const productionMode = process.env.NODE_ENV === 'production';
    if (productionMode) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const host = String(req.headers.host || '');
      const allowedHosts = new Set((process.env.RIWAQ_ALLOWED_HOSTS || '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean));
      const hostAllowed = productionMode
        ? allowedHosts.has(host.toLowerCase())
        : /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host);
      httpErrorIf(!hostAllowed, 403, 'اسم المضيف غير مسموح.', 'invalid_host');
      const url = new URL(req.url || '/', `http://${host}`);
      if (renderStaticFile(res, url.pathname, host)) return;
      if (url.pathname.startsWith('/media/')) {
        const filename = url.pathname.slice('/media/'.length);
        httpErrorIf(!/^[a-f0-9]{40}\.(?:jpg|png|webp|pdf)$/.test(filename), 404, 'الملف غير موجود.', 'not_found');
        const draftUpload = db.prepare('SELECT * FROM venue_draft_uploads WHERE path=? AND published=0').get(url.pathname);
        if (draftUpload) {
          let authorized = false;
          for (const scope of ['admin', 'public']) {
            if (!parseCookies(req.headers.cookie)[COOKIE_NAMES[scope].session]) continue;
            try {
              const { user: viewer } = authenticate(db, { headers: { ...req.headers, [PANEL_HEADER]: scope === 'admin' ? 'admin' : '' } });
              const current = findVenue(db, draftUpload.venue_id);
              if (viewer.role === 'admin' || (viewer.role === 'owner' && current?.owner_id === viewer.id && viewer.id === draftUpload.owner_id)) {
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
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': content.length, 'Cache-Control': draftUpload ? 'private, no-store' : 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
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

  return { server, db, adminCredentials, demoAccounts, paymentProvider: payment };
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
  if (process.env.RIWAQ_PAYMENT_MODE !== 'sandbox') {
    throw new Error('Production payment mode must remain sandbox until a verified provider integration is ready.');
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
  const { server, db } = await createRiwaqApp({
    dbPath: path.join(dataDirectory, 'riwaq.sqlite3'),
    uploadsDirectory,
    log: console.log,
    paymentProvider,
  });
  const host = process.env.RIWAQ_HOST || process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  const port = Number(process.env.PORT || process.env.RIWAQ_PORT || 4173);
  httpErrorIf(!Number.isSafeInteger(port) || port < 1 || port > 65535, 1, 'RIWAQ_PORT must be a valid TCP port.');
  server.listen(port, host, () => {
    console.log(`Ons is listening on ${host}:${port}`);
    console.log(`Payment mode: ${process.env.RIWAQ_PAYMENT_MODE === 'external' ? 'external' : 'sandbox (no real charges)'}.`);
  });
  const close = () => server.close(() => db.close());
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch((error) => {
    console.error('Unable to start Ons:', error.message);
    process.exitCode = 1;
  });
}
