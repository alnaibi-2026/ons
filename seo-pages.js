// Public landing pages for search engines: venues by governorate, by occasion, or both
// (/halls, /halls/muscat, /halls/weddings, /halls/muscat/weddings). Built on the server
// from published venues only, so a crawler reads them without running the app.

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export const SEO_GOVERNORATES = [
  ['muscat', 'محافظة مسقط', 'مسقط'],
  ['dhofar', 'محافظة ظفار', 'ظفار'],
  ['musandam', 'محافظة مسندم', 'مسندم'],
  ['buraimi', 'محافظة البريمي', 'البريمي'],
  ['dakhiliyah', 'محافظة الداخلية', 'الداخلية'],
  ['north-batinah', 'محافظة شمال الباطنة', 'شمال الباطنة'],
  ['south-batinah', 'محافظة جنوب الباطنة', 'جنوب الباطنة'],
  ['north-sharqiyah', 'محافظة شمال الشرقية', 'شمال الشرقية'],
  ['south-sharqiyah', 'محافظة جنوب الشرقية', 'جنوب الشرقية'],
  ['dhahirah', 'محافظة الظاهرة', 'الظاهرة'],
  ['wusta', 'محافظة الوسطى', 'الوسطى'],
].map(([slug, name, short]) => ({ slug, name, short }));

export const PUBLIC_PAGE_CSS = `*{box-sizing:border-box}body{margin:0;background:#faf6f4;color:#38252d;font-family:system-ui,Tahoma,sans-serif;line-height:1.7}
a{color:#59172e}header{background:#59172e;color:#fff}header .bar{max-width:1120px;margin:0 auto;padding:14px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px}
header a{color:#fff;text-decoration:none;font-weight:700}header .book{background:#e1c186;color:#38252d;padding:8px 16px;border-radius:10px}
nav.top{display:flex;align-items:center;gap:16px;flex-wrap:wrap}nav.top a:not(.book){font-weight:600;opacity:.9}
@media (max-width:600px){nav.top{gap:10px;font-size:.85rem}nav.top a:not(.book){display:none}}
main{max-width:1120px;margin:0 auto;padding:20px 20px 56px}nav.crumbs{font-size:.85rem;color:#83777a}nav.crumbs a{color:#83777a}
h1{color:#59172e;font-size:1.8rem;margin:10px 0 6px}.lead{margin:0 0 6px;color:#5b4b51}.count{margin:0 0 20px;color:#83777a;font-size:.95rem}
.grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px}
.card a{display:block;height:100%;background:#fff;border:1px solid #eee3e1;border-radius:16px;overflow:hidden;text-decoration:none;color:inherit}
.card a:hover{border-color:#c9a3ad}.card img,.no-image{display:block;width:100%;height:170px;object-fit:cover;background:#efe6e3}
.no-image{display:grid;place-items:center;font-size:2.4rem;color:#b9a7ab}.body{padding:12px 14px 14px}
h3{margin:0 0 2px;font-size:1.05rem}.place{margin:0;color:#83777a;font-size:.85rem}.meta{display:flex;flex-wrap:wrap;gap:6px 12px;margin:8px 0;font-size:.85rem}
.instant{background:#e8f6ee;color:#17623a;border-radius:999px;padding:0 8px;font-weight:700}.price{margin:0 0 10px}.price strong{color:#59172e}
.cta{display:inline-block;background:#59172e;color:#fff;border-radius:10px;padding:6px 14px;font-size:.9rem;font-weight:700}
.empty{background:#fff;border:1px solid #eee3e1;border-radius:16px;padding:20px}
section.links{margin-top:36px}section.links h2{font-size:1.1rem;margin:0 0 10px}.chips{display:flex;flex-wrap:wrap;gap:8px}
.chips a{background:#fff;border:1px solid #eee3e1;border-radius:999px;padding:5px 12px;text-decoration:none;font-size:.9rem}
footer{text-align:center;color:#83777a;font-size:.85rem;padding:24px}
`;

/** The shared frame of the server-built public pages: metadata, header, breadcrumbs and footer. */
const DEFAULT_FOOTER_LINKS = [['/legal/privacy-policy', 'سياسة الخصوصية'], ['/legal/terms', 'الشروط والأحكام']];

export function publicPageShell({ origin, platformName, title, description, url, crumbs = [], data = [], body, noindex = false, image = '', type = 'website', extraCss = '', footerLinks = DEFAULT_FOOTER_LINKS }) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(`${title} | ${platformName}`)}</title>
<meta name="description" content="${escapeHtml(description)}">
${noindex ? '<meta name="robots" content="noindex, follow">\n' : ''}<link rel="canonical" href="${escapeHtml(url)}">
<meta property="og:type" content="${type}"><meta property="og:site_name" content="${escapeHtml(platformName)}">
<meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(url)}"><meta property="og:image" content="${escapeHtml(`${origin}${image || '/ons-logo.jpg'}`)}">
<link rel="icon" href="/ons-logo.jpg">
${data.length ? `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n` : ''}<style>
${PUBLIC_PAGE_CSS}${extraCss}</style></head>
<body><header><div class="bar"><a href="/">${escapeHtml(platformName)}</a><nav class="top"><a href="/halls">القاعات</a><a href="/blog">المدونة</a><a href="/faq">الأسئلة الشائعة</a><a href="/help">المساعدة</a><a class="book" href="/">ابحث واحجز</a></nav></div></header>
<main>${crumbs.length ? `<nav class="crumbs">${crumbs.map(([name, item], index) => (index === crumbs.length - 1 ? escapeHtml(name) : `<a href="${escapeHtml(item.replace(origin, '') || '/')}">${escapeHtml(name)}</a>`)).join(' › ')}</nav>` : ''}
${body}
</main><footer>${escapeHtml(platformName)} · ${[['/faq', 'الأسئلة الشائعة'], ['/help', 'مركز المساعدة'], ['/contact', 'اتصل بنا'], ['/blog', 'المدونة'], ...footerLinks]
    .map(([href, label]) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`).join(' · ')}</footer></body></html>`;
}

const words = (venue) => [venue.name, venue.type, ...venue.features].join(' ');

// Which venues suit each occasion. Venues carry no occasion field, so this reads the
// type, name and facilities the owner entered; most event halls suit several occasions.
export const SEO_OCCASIONS = [
  {
    slug: 'weddings', title: 'قاعات أفراح', noun: 'الأفراح والأعراس',
    intro: 'قصور وقاعات أفراح تستقبل حفلات الزفاف والأعراس، مع قاعات نسائية وضيافة ومواقف.',
    matches: (venue) => /أفراح|فرح|عرس|زفاف|قصر|مناسبات|نسائي/.test(words(venue)),
  },
  {
    slug: 'engagement', title: 'قاعات ملكة وخطوبة', noun: 'الملكة والخطوبة',
    intro: 'أماكن مناسبة لحفلات الملكة والخطوبة والعقد، من القاعات الصغيرة إلى المتوسطة.',
    matches: (venue) => /خطوب|ملكة|ملچة|عقد قران/.test(words(venue)) || (venue.capacity <= 300 && /قاعة|استراحة|حديقة|مناسبات/.test(words(venue))),
  },
  {
    slug: 'graduation', title: 'قاعات حفلات تخرج', noun: 'حفلات التخرج',
    intro: 'قاعات بمسرح أو منصة وتجهيزات صوتية تناسب حفلات التخرج والتكريم.',
    matches: (venue) => /تخرج|تكريم|مسرح|منصة|صوت|شاشة|مناسبات/.test(words(venue)),
  },
  {
    slug: 'conferences', title: 'قاعات مؤتمرات واجتماعات', noun: 'المؤتمرات والاجتماعات',
    intro: 'قاعات تصلح للمؤتمرات والاجتماعات وفعاليات الشركات، بشاشات وتجهيزات صوتية.',
    matches: (venue) => /مؤتمر|اجتماع|شركات|ندوة|محاضر|شاشة|عرض|صوت|مسرح/.test(words(venue)),
  },
  {
    slug: 'private-parties', title: 'أماكن حفلات خاصة', noun: 'الحفلات الخاصة والعائلية',
    intro: 'استراحات وحدائق وقاعات صغيرة للتجمعات العائلية وأعياد الميلاد والحفلات الخاصة.',
    matches: (venue) => /استراحة|حديقة|مزرعة|شاليه|عائلي|ميلاد/.test(words(venue)) || venue.capacity <= 150,
  },
];

const SEO_PATH = /^\/halls(?:\/([a-z-]{1,40}))?(?:\/([a-z-]{1,40}))?\/?$/;

/** The governorate and occasion a /halls path names, or null when it is not such a page. */
export function seoPageFromPath(pathname) {
  const match = SEO_PATH.exec(pathname);
  if (!match) return null;
  const [, first = '', second = ''] = match;
  const governorate = SEO_GOVERNORATES.find((item) => item.slug === first) || null;
  const occasion = SEO_OCCASIONS.find((item) => item.slug === (governorate ? second : first)) || null;
  if ((first && !governorate && !occasion) || (second && (!governorate || !occasion))) return { notFound: true };
  return { governorate, occasion };
}

const seoPath = (governorate, occasion) => ['/halls', governorate?.slug, occasion?.slug].filter(Boolean).join('/');

function loadVenues(db) {
  return db.prepare(`SELECT v.id,v.name,v.type,v.city,v.governorate,v.capacity,v.price,v.rating,v.reviews,v.image_path,
      v.features,v.is_featured,v.instant_booking,m.currency_code
    FROM venues v JOIN markets m ON m.code=v.market_code WHERE v.status='active' AND v.market_code='OM'`).all()
    .map((row) => {
      let features = [];
      try { features = JSON.parse(row.features || '[]'); } catch { features = []; }
      return {
        ...row, features: Array.isArray(features) ? features.map(String) : [],
        capacity: Number(row.capacity), price: Number(row.price), rating: Number(row.rating), reviews: Number(row.reviews),
      };
    });
}

function pickVenues(venues, governorate, occasion) {
  return venues
    .filter((venue) => (!governorate || venue.governorate === governorate.name) && (!occasion || occasion.matches(venue)))
    .sort((a, b) => Number(b.is_featured) - Number(a.is_featured)
      || (b.reviews > 0) - (a.reviews > 0) || b.rating - a.rating || b.reviews - a.reviews || a.name.localeCompare(b.name, 'ar'));
}

/** Every /halls page that has at least one venue, for the sitemap. */
export function seoSitemapPaths(db) {
  const venues = loadVenues(db);
  const paths = venues.length ? ['/halls'] : [];
  for (const governorate of [null, ...SEO_GOVERNORATES]) {
    for (const occasion of [null, ...SEO_OCCASIONS]) {
      if ((governorate || occasion) && pickVenues(venues, governorate, occasion).length) paths.push(seoPath(governorate, occasion));
    }
  }
  return paths;
}

function headingFor(governorate, occasion) {
  if (governorate && occasion) return `${occasion.title} في ${governorate.short}`;
  if (governorate) return `قاعات ومناسبات في ${governorate.short}`;
  if (occasion) return `${occasion.title} في عُمان`;
  return 'قاعات المناسبات في عُمان';
}

/** "3 أماكن", "11 مكانًا", "مكان واحد": Arabic counted nouns. */
function places(count, adjective = '') {
  const [one, two, few, many] = adjective
    ? ['مكان واحد منشور', 'مكانان منشوران', 'أماكن منشورة', 'مكانًا منشورًا']
    : ['مكان واحد', 'مكانان', 'أماكن', 'مكانًا'];
  if (count === 1) return one;
  if (count === 2) return two;
  return `${count} ${count <= 10 ? few : many}`;
}

function money(amount, currency) {
  return `${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${currency === 'OMR' ? 'ر.ع.' : escapeHtml(currency)}`;
}

function venueCard(venue, origin) {
  const image = venue.image_path
    ? `<img src="${escapeHtml(venue.image_path)}" alt="${escapeHtml(venue.name)}" loading="lazy" width="400" height="240">`
    : '<span class="no-image" aria-hidden="true">⌂</span>';
  const rating = venue.reviews > 0 ? `<span>★ ${venue.rating.toFixed(1)} (${venue.reviews})</span>` : '';
  const instant = Number(venue.instant_booking) ? '<span class="instant">⚡ تأكيد فوري</span>' : '';
  return `<li class="card"><a href="${escapeHtml(`${origin}/venues/${venue.id}`)}">${image}<div class="body">
<h3>${escapeHtml(venue.name)}</h3>
<p class="place">${escapeHtml(venue.type)} · ${escapeHtml([...new Set([venue.city, venue.governorate.replace('محافظة ', '')])].filter(Boolean).join('، '))}</p>
<p class="meta"><span>حتى ${venue.capacity} ضيف</span>${rating}${instant}</p>
<p class="price">ابتداءً من <strong>${money(venue.price, venue.currency_code)}</strong></p>
<span class="cta">التفاصيل والحجز</span></div></a></li>`;
}

/** The HTML of one /halls page, and whether it has venues (empty pages are kept out of search). */
export function renderSeoPage(db, page, { origin, platformName, footerLinks }) {
  const { governorate, occasion } = page;
  const venues = pickVenues(loadVenues(db), governorate, occasion);
  const heading = headingFor(governorate, occasion);
  const where = governorate ? governorate.short : 'سلطنة عُمان';
  const description = venues.length
    ? `${places(venues.length)} ${occasion ? `لـ${occasion.noun}` : 'للمناسبات'} في ${where}: قارن الأسعار والسعة والتقييمات واحجز مباشرة عبر ${platformName}.`
    : `لا توجد أماكن منشورة حاليًا ${occasion ? `لـ${occasion.noun} ` : ''}في ${where} على ${platformName}.`;
  const url = `${origin}${seoPath(governorate, occasion)}`;
  const crumbs = [['الرئيسية', `${origin}/`], ['القاعات', `${origin}/halls`]];
  if (governorate) crumbs.push([governorate.short, `${origin}${seoPath(governorate, null)}`]);
  if (occasion) crumbs.push([occasion.title, url]);
  const data = [
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(([name, item], index) => ({ '@type': 'ListItem', position: index + 1, name, item })),
    },
    ...(venues.length ? [{
      '@context': 'https://schema.org', '@type': 'ItemList', name: heading,
      itemListElement: venues.slice(0, 50).map((venue, index) => ({ '@type': 'ListItem', position: index + 1, url: `${origin}/venues/${venue.id}`, name: venue.name })),
    }] : []),
  ];
  const otherOccasions = SEO_OCCASIONS.filter((item) => item !== occasion)
    .map((item) => `<a href="${seoPath(governorate, item)}">${escapeHtml(item.title)}${governorate ? ` في ${escapeHtml(governorate.short)}` : ''}</a>`).join('');
  const otherGovernorates = SEO_GOVERNORATES.filter((item) => item !== governorate)
    .map((item) => `<a href="${seoPath(item, occasion)}">${escapeHtml(occasion ? `${occasion.title} في ${item.short}` : item.short)}</a>`).join('');
  const intro = occasion ? occasion.intro : 'تصفح القاعات والقصور والاستراحات المنشورة على المنصة، وقارن بينها ثم احجز مباشرة.';
  const list = venues.length
    ? `<ul class="grid">${venues.map((venue) => venueCard(venue, origin)).join('')}</ul>`
    : `<p class="empty">لا توجد أماكن منشورة هنا حاليًا. جرّب محافظة أو مناسبة أخرى، أو <a href="/">ابحث في كل القاعات</a>.</p>`;
  const body = `<h1>${escapeHtml(heading)}</h1><p class="lead">${escapeHtml(intro)}</p>
<p class="count">${venues.length ? `${places(venues.length, true)} · الأسعار تبدأ من الباقة الأساسية` : ''}</p>
${list}
<section class="links"><h2>${governorate ? `مناسبات أخرى في ${escapeHtml(governorate.short)}` : 'حسب المناسبة'}</h2><div class="chips">${otherOccasions}${occasion ? `<a href="${seoPath(governorate, null)}">كل القاعات${governorate ? ` في ${escapeHtml(governorate.short)}` : ''}</a>` : ''}</div></section>
<section class="links"><h2>${occasion ? `${escapeHtml(occasion.title)} في محافظات أخرى` : 'حسب المحافظة'}</h2><div class="chips">${otherGovernorates}</div></section>`;
  const html = publicPageShell({
    origin, platformName, footerLinks, title: heading, description, url, crumbs, data, body, noindex: !venues.length,
    image: venues.find((venue) => venue.image_path)?.image_path,
  });
  return { html, hasVenues: venues.length > 0 };
}
