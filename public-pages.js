const VENUE_PATH = /^\/venues\/([A-Za-z0-9_-]{1,80})$/;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export const venueIdFromPath = (pathname) => VENUE_PATH.exec(pathname)?.[1] || '';

function replaceOnce(html, pattern, value) {
  if (!pattern.test(html)) throw new Error(`index.html no longer matches ${pattern}.`);
  return html.replace(pattern, () => value);
}

/** The app page with the venue's public details in its metadata, for search engines and link previews. */
export function renderVenuePage(html, venue, { origin, platformName }) {
  const url = `${origin}/venues/${venue.id}`;
  const image = `${origin}${venue.image_path || '/ons-logo.jpg'}`;
  const place = [venue.city, venue.governorate].filter(Boolean).join('، ');
  const title = `${venue.name} — ${platformName}`;
  const summary = `${venue.type} في ${place} · حتى ${Number(venue.capacity)} ضيف · ابتداءً من ${Number(venue.price)} ${venue.currency_code}`;
  // Only public, approximate details: the exact location is shared after a confirmed booking.
  const data = {
    '@context': 'https://schema.org', '@type': 'EventVenue', name: venue.name, url, image,
    description: summary, maximumAttendeeCapacity: Number(venue.capacity),
    address: { '@type': 'PostalAddress', addressLocality: venue.city, addressRegion: venue.governorate, addressCountry: venue.market_code },
    ...(Number(venue.reviews) > 0
      ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(venue.rating), reviewCount: Number(venue.reviews) } } : {}),
  };
  const meta = [
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    ...Object.entries({
      'og:type': 'website', 'og:site_name': platformName, 'og:title': title, 'og:description': summary, 'og:url': url, 'og:image': image,
    }).map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}" />`),
    '<meta name="twitter:card" content="summary_large_image" />',
    `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ');
  let page = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>\n    ${meta}`);
  page = replaceOnce(page, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${escapeHtml(summary)}" />`);
  return replaceOnce(page, /<h1>حيث تبدأ حكاية الفرح<\/h1>\s*<p>[^<]*<\/p>/,
    `<h1>${escapeHtml(venue.name)}</h1>\n      <p>${escapeHtml(summary)}</p>`);
}

export function findPublicVenue(db, id) {
  return db.prepare(`SELECT v.id,v.name,v.type,v.city,v.governorate,v.capacity,v.price,v.rating,v.reviews,v.image_path,
    v.market_code,m.currency_code FROM venues v JOIN markets m ON m.code=v.market_code
    WHERE v.id=? AND v.status='active'`).get(id);
}

export function renderSitemap(db, origin) {
  const venues = db.prepare("SELECT id,updated_at FROM venues WHERE status='active' ORDER BY created_at LIMIT 50000").all();
  const entry = (location, modified = '') => `<url><loc>${escapeHtml(location)}</loc>${/^\d{4}-\d{2}-\d{2}/.test(modified || '') ? `<lastmod>${modified.slice(0, 10)}</lastmod>` : ''}</url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    [entry(`${origin}/`), ...venues.map((venue) => entry(`${origin}/venues/${venue.id}`, venue.updated_at))].join('\n')}\n</urlset>\n`;
}

// The API stays crawlable because search engines need it to render a venue page.
export const renderRobots = (origin) => `User-agent: *\nDisallow: /admin\n\nSitemap: ${origin}/sitemap.xml\n`;

export const LEGAL_TITLES = {
  'privacy-policy': 'سياسة الخصوصية',
  terms: 'الشروط والأحكام للمستخدم',
  'owner-terms': 'الشروط والأحكام لأصحاب القاعات',
  disclaimer: 'إخلاء المسؤولية',
};

export const LEGAL_TITLES_EN = {
  'privacy-policy': 'Privacy Policy',
  terms: 'Terms and Conditions',
  'owner-terms': 'Terms for Venue Owners and Service Providers',
  disclaimer: 'Disclaimer',
};

const LEGAL_PATH = /^\/legal\/([a-z-]{1,40})$/;
export const legalKeyFromPath = (pathname) => {
  const key = LEGAL_PATH.exec(pathname)?.[1] || '';
  return Object.hasOwn(LEGAL_TITLES, key) ? key : '';
};

/**
 * A plain public page for a legal document as the admin saved it, in Arabic
 * or English (?lang=en), so the stores and visitors have a fixed link.
 * Text is escaped, never run as HTML. English falls back to Arabic until written.
 */
export function renderLegalPage(key, document, { platformName, lang = 'ar' }) {
  const english = lang === 'en' && document?.sections_en?.length > 0;
  const sections = english ? document.sections_en : document?.sections || [];
  const updatedAt = english ? document.updated_at_en : document?.updated_at;
  const pageLang = english ? 'en' : 'ar';
  const heading = english ? LEGAL_TITLES_EN[key] : LEGAL_TITLES[key];
  const paragraphs = (text) => String(text ?? '').split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`).join('');
  const notice = lang === 'en' && !english ? '<p class="updated">The English version is not published yet; the Arabic text is shown.</p>' : '';
  const body = sections.length
    ? sections.map((section) => `<section><h2>${escapeHtml(section.heading)}</h2>${paragraphs(section.body)}</section>`).join('')
    : `<p>${pageLang === 'en' ? 'This document has not been published yet.' : 'لم تنشر الإدارة هذا المستند بعد.'}</p>`;
  const updated = /^\d{4}-\d{2}-\d{2}/.test(updatedAt || '')
    ? `<p class="updated">${pageLang === 'en' ? 'Last updated' : 'آخر تحديث'}: ${updatedAt.slice(0, 10)}</p>` : '';
  const switcher = lang === 'en'
    ? `<a href="/legal/${key}" lang="ar">العربية</a>` : `<a href="/legal/${key}?lang=en" lang="en">English</a>`;
  return `<!DOCTYPE html>
<html lang="${pageLang}" dir="${pageLang === 'en' ? 'ltr' : 'rtl'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(`${heading} · ${platformName}`)}</title>
<style>body{margin:0;background:#faf6f4;color:#38252d;font-family:system-ui,Tahoma,sans-serif;line-height:1.9}
main{max-width:760px;margin:0 auto;padding:32px 20px 64px}h1{color:#59172e;font-size:1.7rem}h2{font-size:1.15rem;margin-top:28px}
.updated{color:#83777a;font-size:.9rem}a{color:#59172e}nav{text-align:end}</style></head>
<body><main><nav>${switcher}</nav><h1>${escapeHtml(heading)}</h1>${notice}${updated}${body}<p><a href="/">${escapeHtml(platformName)}</a></p></main></body></html>`;
}
