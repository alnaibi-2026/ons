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
