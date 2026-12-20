// Home page sections built from content the administration writes: "why book with Ons",
// the latest venues, governorate links, the newest blog posts and a few questions.

const HIGHLIGHT_ICON_MAP = { tag: 'tag', calendar: 'calendar', shield: 'key', star: 'star', users: 'users', heart: 'heart', check: 'check', support: 'headset' };

const HALL_GOVERNORATE_SLUGS = {
  'محافظة مسقط': 'muscat', 'محافظة ظفار': 'dhofar', 'محافظة مسندم': 'musandam', 'محافظة البريمي': 'buraimi',
  'محافظة الداخلية': 'dakhiliyah', 'محافظة شمال الباطنة': 'north-batinah', 'محافظة جنوب الباطنة': 'south-batinah',
  'محافظة شمال الشرقية': 'north-sharqiyah', 'محافظة جنوب الشرقية': 'south-sharqiyah', 'محافظة الظاهرة': 'dhahirah', 'محافظة الوسطى': 'wusta',
};

function homeSectionHeading(title, description, link = '') {
  return `<div class="section-heading"><div><h2>${h(title)}</h2>${description ? `<p>${h(description)}</p>` : ''}</div>${link}</div>`;
}

function renderWhyOns() {
  const items = state.data?.homeHighlights || [];
  if (!items.length) return '';
  return `<section class="home-section why-ons">${homeSectionHeading('لماذا الحجز من أنس؟', '')}<div class="why-grid">${items.map((item) => `<div class="why-card"><span class="why-icon">${icon(HIGHLIGHT_ICON_MAP[item.icon] || 'check')}</span><strong>${h(item.title)}</strong><p>${h(item.text)}</p></div>`).join('')}</div></section>`;
}

function renderLatestVenues(activeVenues) {
  const latest = [...activeVenues].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, 4);
  if (!latest.length) return '';
  return `<section class="customer-venue-section home-section">${homeSectionHeading('أحدث الإضافات', 'قاعات انضمت مؤخرًا إلى أنس.')}<div class="customer-discovery-grid" tabindex="0" aria-label="أحدث الإضافات">${latest.map((venue, index) => venueCard(venue, index, true)).join('')}</div></section>`;
}

function renderGovernorateLinks(activeVenues) {
  const counts = new Map();
  for (const venue of activeVenues) if (HALL_GOVERNORATE_SLUGS[venue.governorate]) counts.set(venue.governorate, (counts.get(venue.governorate) || 0) + 1);
  if (!counts.size) return '';
  return `<section class="home-section">${homeSectionHeading('تصفح حسب المحافظة', 'قاعات كل محافظة في صفحة واحدة.', '<a class="panel-link" href="/halls">كل المحافظات</a>')}<div class="home-chips">${[...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => `<a class="home-chip" href="/halls/${HALL_GOVERNORATE_SLUGS[name]}">${h(name.replace('محافظة ', ''))} <small>${number(count)}</small></a>`).join('')}</div></section>`;
}

function renderBlogPreview() {
  const posts = (state.data?.blogPosts || []).filter((post) => post.status === 'published').slice(0, 3);
  if (!posts.length) return '';
  return `<section class="home-section">${homeSectionHeading('من المدونة', 'نصائح لتنظيم مناسبتك.', '<a class="panel-link" href="/blog">كل المقالات</a>')}<div class="blog-preview">${posts.map((post) => `<a class="blog-card" href="/blog/${encodeURIComponent(post.slug)}">${post.cover_path ? `<img src="${h(post.cover_path)}" alt="" loading="lazy" />` : '<span class="blog-card-empty" aria-hidden="true">✎</span>'}<span class="blog-card-body"><strong>${h(post.title)}</strong>${post.excerpt ? `<small>${h(post.excerpt)}</small>` : ''}</span></a>`).join('')}</div></section>`;
}

function renderFaqPreview() {
  const items = (state.data?.faqs || []).filter((item) => item.active !== false).slice(0, 5);
  if (!items.length) return '';
  return `<section class="home-section">${homeSectionHeading('الأسئلة الشائعة', '', '<a class="panel-link" href="/faq">كل الأسئلة</a>')}<div class="faq-list">${items.map((item) => `<details class="faq-item"><summary>${h(item.question)}</summary><p>${h(item.answer)}</p></details>`).join('')}</div></section>`;
}

/** The content sections under the search results on the customer home page. */
function renderHomeSections(activeVenues, advertisedVenueIds = new Set()) {
  // Advertised venues already have their own place at the top, so they are not repeated here.
  return `${renderWhyOns()}${renderLatestVenues(activeVenues.filter((venue) => !advertisedVenueIds.has(venue.id)))}${renderGovernorateLinks(activeVenues)}${renderBlogPreview()}${renderFaqPreview()}`;
}
