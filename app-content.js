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

// ---------- help center and contact page ----------

const HELP_TOPICS = [
  ['start', 'البدء والحساب'], ['booking', 'الحجز والدفع'], ['cancel', 'الإلغاء والاسترداد'],
  ['venues', 'إدارة القاعات'], ['services', 'الخدمات ومقدموها'], ['security', 'الخصوصية والأمان'],
];

function helpDetails(items) {
  return items.map((item) => `<details class="faq-item help-item" data-help-text="${h(`${item.question} ${item.answer}`.toLocaleLowerCase())}"><summary>${h(item.question)}</summary><p>${h(item.answer)}</p></details>`).join('');
}

/** Help articles and questions the admin chose for this account's group, with a search box. */
function renderHelpCenter() {
  const articles = (state.data?.helpArticles || []).filter((item) => item.active !== false);
  const faqs = (state.data?.faqs || []).filter((item) => item.active !== false);
  const groups = HELP_TOPICS.map(([key, label]) => [label, articles.filter((item) => item.topic === key)]).filter(([, items]) => items.length);
  const documents = typeof legalEntries === 'function' ? legalEntries('settings') : [];
  const sections = [
    ...groups.map(([label, items]) => `<article class="panel help-group"><h2>${h(label)}</h2>${helpDetails(items)}</article>`),
    faqs.length ? `<article class="panel help-group"><h2>الأسئلة الشائعة</h2>${helpDetails(faqs)}</article>` : '',
  ].filter(Boolean);
  return `${heading('مركز المساعدة', 'كيف نساعدك؟', 'ابحث في الشروحات أو تصفحها حسب الموضوع.')}
    <label class="help-search-field"><span class="visually-hidden">ابحث في مركز المساعدة</span><input type="search" data-help-search placeholder="ابحث في مركز المساعدة" /></label>
    <section class="help-groups">${sections.join('') || '<article class="panel empty-state"><strong>لا توجد شروحات بعد</strong><p>راسلنا من صفحة «اتصل بنا».</p></article>'}</section>
    <p class="help-no-results" hidden>لا توجد نتائج مطابقة. جرّب كلمة أخرى أو راسلنا.</p>
    <section class="help-footer-grid">
      <article class="panel settings-panel"><h2>لم تجد ما تبحث عنه؟</h2><button class="settings-row" data-page="contact"><span><strong>اتصل بنا</strong><small>البريد والهاتف ورسالة إلى فريق الدعم</small></span><b>←</b></button></article>
      ${documents.length ? `<article class="panel settings-panel"><h2>المستندات القانونية</h2>${legalSettingsRows()}</article>` : ''}
    </section>`;
}

/** The contact details the admin wrote, and the message form when it is on. */
function renderContactPage() {
  const contact = state.data?.contactInfo || {};
  const digits = (value) => String(value).replace(/[^\d+]/g, '');
  const entry = (item, href) => `<p>${item.label ? `<span>${h(item.label)}</span>` : ''}<a href="${h(href)}" dir="ltr">${h(item.value)}</a></p>`;
  const cards = [
    (contact.emails || []).length ? `<article class="panel contact-card"><h2>البريد الإلكتروني</h2>${contact.emails.map((item) => entry(item, `mailto:${item.value}`)).join('')}</article>` : '',
    (contact.phones || []).length ? `<article class="panel contact-card"><h2>الهاتف</h2>${contact.phones.map((item) => entry(item, `tel:${digits(item.value)}`)).join('')}</article>` : '',
    contact.whatsapp ? `<article class="panel contact-card"><h2>واتساب</h2>${entry({ value: contact.whatsapp }, `https://wa.me/${digits(contact.whatsapp).replace('+', '')}`)}</article>` : '',
    contact.address ? `<article class="panel contact-card"><h2>العنوان</h2><p>${h(contact.address)}</p></article>` : '',
    contact.hours ? `<article class="panel contact-card"><h2>أوقات العمل</h2><p>${h(contact.hours)}</p></article>` : '',
  ].filter(Boolean);
  const form = contact.form === false ? '' : `<article class="panel contact-card contact-message"><h2>أرسل رسالة</h2><p>يصلك الرد في الإشعارات وعلى بريدك.</p><button class="button button-primary" data-action="contact-us">اكتب رسالتك</button></article>`;
  return `${heading('اتصل بنا', 'نسعد بخدمتك', 'تواصل مع فريق أنس بالطريقة التي تناسبك.')}
    <section class="contact-grid">${cards.join('')}${form}${!cards.length && !form ? '<article class="panel empty-state"><strong>لم تُضف بيانات التواصل بعد</strong></article>' : ''}</section>
    <p><button class="button button-soft button-small" data-page="help">مركز المساعدة</button></p>`;
}

/** Filters the help center as the user types, without drawing the page again. */
function filterHelpCenter(input) {
  const query = String(input.value || '').trim().toLocaleLowerCase();
  let shown = 0;
  document.querySelectorAll('.help-item').forEach((item) => {
    const match = !query || item.dataset.helpText.includes(query);
    item.hidden = !match;
    if (match) shown += 1;
  });
  document.querySelectorAll('.help-group').forEach((group) => { group.hidden = !group.querySelector('.help-item:not([hidden])'); });
  const empty = document.querySelector('.help-no-results');
  if (empty) empty.hidden = shown > 0;
}
