// Finds contact details in a chat message, so a customer and an owner or provider cannot move a booking off the
// platform before it is confirmed: phone numbers in any digits or spelled out, emails, links, social handles, and
// phrases that ask to be called. It cannot catch everything, so the platform also counts and reviews attempts.

const ARABIC_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };

// Spelled-out digits after normalizeArabic (ة→ه, أ/إ/آ→ا, ى→ي), in Arabic and English.
const DIGIT_WORDS = [
  ['صفر', 0], ['واحد', 1], ['وحده', 1], ['اثنين', 2], ['اثنان', 2], ['اتنين', 2], ['ثنين', 2],
  ['ثلاثه', 3], ['ثلاث', 3], ['تلاته', 3], ['اربعه', 4], ['اربع', 4], ['خمسه', 5], ['خمس', 5],
  ['سته', 6], ['ست', 6], ['سبعه', 7], ['سبع', 7], ['ثمانيه', 8], ['ثمان', 8], ['ثماني', 8], ['تمانيه', 8],
  ['تسعه', 9], ['تسع', 9],
  ['zero', 0], ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9],
];

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|om|me|io|app|link|ly|co)\b|wa\.me|t\.me|bit\.ly)/i;
const EMAIL = /[a-z0-9._%+-]+\s*(@|\(at\)|\[at\])\s*[a-z0-9-]+(\s*(\.|dot)\s*[a-z]{2,})+/i;
const MAIL_HOSTS = /\b(gmail|hotmail|outlook|yahoo|icloud)\b|جيميل|هوتميل/i;
const HANDLE = /(^|\s)@[a-z0-9_.]{3,}/i;
const SOCIAL = /whats\s*app|\bwhats\b|\bwa\b|telegram|instagram|\binsta\b|snap\s*chat|\bsnap\b|tik\s*tok|facebook|twitter|signal|imo\b|واتساب|واتس|وتساب|الواتس|تلغرام|تليجرام|تلجرام|انستغرام|انستقرام|انستا|سناب|تيك\s*توك|فيسبوك|فيس\s*بوك|تويتر|ايمو/i;
const ASK = /رقمي|رقم\s*(جوالي|هاتفي|تلفوني|موبايلي|الجوال|الهاتف|التلفون|تلفوني)|اعطني\s*رقم|عطني\s*رقم|ارسل\s*(لي\s*)?رقم|ابعث\s*(لي\s*)?رقم|كلمني|اتصل\s*(بي|علي)|تواصل\s*معي\s*(علي|خارج)|راسلني\s*علي|(?<![ا-ي])(علي|في|ع)\s*الخاص(?![ا-ي])|خارج\s*(المنصه|التطبيق|الموقع)|call\s*me|my\s*(number|phone)|text\s*me/i;

/** Arabic letters folded to one form, with tatweel and diacritics removed. */
export function normalizeArabic(text) {
  return String(text || '')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩۰-۹]/g, (digit) => ARABIC_DIGITS[digit]);
}

/** Spelled-out digits replaced by the digits themselves, so "تسعة اثنين" reads as "9 2". */
function wordsToDigits(text) {
  let result = ` ${text.toLowerCase()} `;
  for (const [word, digit] of DIGIT_WORDS) {
    result = result.replace(new RegExp(`(^|[^\\p{L}])(و)?${word}(?=[^\\p{L}]|$)`, 'gu'), `$1 ${digit} `);
  }
  return result;
}

// Dates, times and prices are numbers people need to write; they are taken out before counting digits.
const ALLOWED_NUMBERS = [
  /\b\d{4}-\d{1,2}-\d{1,2}\b/g,
  /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g,
  /\b\d{1,2}:\d{2}\b/g,
  /\b\d{1,6}[.,]\d{1,3}\b/g,
];

/** The longest run of digits, counting digits split by spaces, dashes, dots, brackets or plus signs. */
export function longestDigitRun(text) {
  let cleaned = text;
  for (const pattern of ALLOWED_NUMBERS) cleaned = cleaned.replace(pattern, ' ');
  let longest = 0;
  for (const chunk of cleaned.match(/[0-9][0-9\s\-_.()+/\\|*#]*[0-9]|[0-9]/g) || []) {
    longest = Math.max(longest, chunk.replace(/\D/g, '').length);
  }
  return longest;
}

/**
 * Whether a message holds contact details. `recent` is the sender's previous messages in the same conversation,
 * newest last, so a number sent in pieces is caught too. Returns the reasons, empty when the message is clean.
 */
export function findContactDetails(message, recent = []) {
  const normalized = normalizeArabic(message);
  const reasons = [];
  const digits = wordsToDigits(normalized);
  if (longestDigitRun(digits) >= 7) reasons.push('phone');
  if (EMAIL.test(normalized) || MAIL_HOSTS.test(normalized)) reasons.push('email');
  if (LINK.test(normalized)) reasons.push('link');
  if (HANDLE.test(normalized) || SOCIAL.test(normalized)) reasons.push('social');
  if (ASK.test(normalized)) reasons.push('request');
  if (!reasons.includes('phone')) {
    // Short messages that are mostly digits, joined with the ones just before: "9234" then "5678".
    const mostlyDigits = (text) => {
      const converted = wordsToDigits(normalizeArabic(text));
      const count = converted.replace(/\D/g, '').length;
      return count >= 2 && converted.replace(/[\d\s\-_.()+]/g, '').length <= 3;
    };
    if (mostlyDigits(message)) {
      const pieces = [];
      for (const previous of [...recent].reverse().slice(0, 4)) {
        if (!mostlyDigits(previous)) break;
        pieces.unshift(previous);
      }
      if (pieces.length && longestDigitRun(wordsToDigits(normalizeArabic([...pieces, message].join(' ')))) >= 7) reasons.push('phone');
    }
  }
  return [...new Set(reasons)];
}

export const CONTACT_REASON_LABELS = {
  phone: 'رقم هاتف',
  email: 'بريد إلكتروني',
  link: 'رابط',
  social: 'حساب تواصل اجتماعي أو واتساب',
  request: 'طلب التواصل خارج المنصة',
};
