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

// The home page sections in the order and with the titles the admin chose (admin → home page sections).
// Without saved settings the default order below is used.
const HOME_SECTION_DEFAULTS = [
  ['ads', 'إعلانات القاعات المعتمدة', 'تظهر هنا الإعلانات المعتمدة والفعّالة فقط.', 0],
  ['featured', 'قاعات مميزة', 'اختيارات مميزة من إدارة أنس.', 0],
  ['luxury', 'قاعات فاخرة', 'قصور وقاعات بتصنيف فاخر.', 0],
  ['offers', 'قاعات بها عروض', 'عروض سارية من أصحاب القاعات.', 0],
  ['newest', 'أحدث القاعات', 'أحدث القاعات المضافة إلى أنس.', 0],
  ['why', 'لماذا الحجز من أنس؟', '', 0],
  ['latest', 'أحدث الإضافات', 'قاعات انضمت مؤخرًا إلى أنس.', 4],
  ['governorates', 'تصفح حسب المحافظة', 'قاعات كل محافظة في صفحة واحدة.', 0],
  ['blog', 'من المدونة', 'نصائح لتنظيم مناسبتك.', 3],
  ['faq', 'الأسئلة الشائعة', '', 5],
  ['trust', 'كيف تحجز بثقة؟', 'بيانات التوفر والدفع يتحقق منها الخادم', 0],
];

function homeLayoutSections() {
  const saved = state.data?.homeLayout?.sections;
  if (Array.isArray(saved) && saved.length) return saved;
  return HOME_SECTION_DEFAULTS.map(([key, title, description, limit]) => ({ key, visible: true, title, description, limit }));
}

function homeSection(key) {
  return homeLayoutSections().find((section) => section.key === key)
    || { key, visible: true, title: '', description: '', limit: 0 };
}

/** The admin's text, in English when the user chose English and the admin wrote it. */
function homeText(item, field) {
  const english = window.onsI18n?.getLocale?.().startsWith('en');
  return (english && item?.[`${field}_en`]) || item?.[field] || '';
}

function renderWhyOns(section = homeSection('why')) {
  const items = state.data?.homeHighlights || [];
  if (!items.length) return '';
  return `<section class="home-section why-ons">${homeSectionHeading(homeText(section, 'title'), homeText(section, 'description'))}<div class="why-grid">${items.map((item) => `<div class="why-card"><span class="why-icon">${icon(HIGHLIGHT_ICON_MAP[item.icon] || 'check')}</span><strong translate="no">${h(homeText(item, 'title'))}</strong><p translate="no">${h(homeText(item, 'text'))}</p></div>`).join('')}</div></section>`;
}

function renderLatestVenues(activeVenues, section = homeSection('latest')) {
  const latest = [...activeVenues].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, section.limit || 4);
  if (!latest.length) return '';
  const title = homeText(section, 'title');
  return `<section class="customer-venue-section home-section">${homeSectionHeading(title, homeText(section, 'description'))}<div class="customer-discovery-grid" tabindex="0" aria-label="${h(title)}">${latest.map((venue, index) => venueCard(venue, index, true)).join('')}</div></section>`;
}

function renderGovernorateLinks(activeVenues, section = homeSection('governorates')) {
  const counts = new Map();
  for (const venue of activeVenues) if (HALL_GOVERNORATE_SLUGS[venue.governorate]) counts.set(venue.governorate, (counts.get(venue.governorate) || 0) + 1);
  if (!counts.size) return '';
  return `<section class="home-section">${homeSectionHeading(homeText(section, 'title'), homeText(section, 'description'), '<a class="panel-link" href="/halls">كل المحافظات</a>')}<div class="home-chips">${[...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => `<a class="home-chip" href="/halls/${HALL_GOVERNORATE_SLUGS[name]}">${h(name.replace('محافظة ', ''))} <small>${number(count)}</small></a>`).join('')}</div></section>`;
}

function renderBlogPreview(section = homeSection('blog')) {
  const posts = (state.data?.blogPosts || []).filter((post) => post.status === 'published').slice(0, section.limit || 3);
  if (!posts.length) return '';
  return `<section class="home-section">${homeSectionHeading(homeText(section, 'title'), homeText(section, 'description'), '<a class="panel-link" href="/blog">كل المقالات</a>')}<div class="blog-preview">${posts.map((post) => `<a class="blog-card" href="/blog/${encodeURIComponent(post.slug)}">${post.cover_path ? `<img src="${h(post.cover_path)}" alt="" loading="lazy" />` : '<span class="blog-card-empty" aria-hidden="true">✎</span>'}<span class="blog-card-body"><strong>${h(post.title)}</strong>${post.excerpt ? `<small>${h(post.excerpt)}</small>` : ''}</span></a>`).join('')}</div></section>`;
}

function renderFaqPreview(section = homeSection('faq')) {
  const items = (state.data?.faqs || []).filter((item) => item.active !== false).slice(0, section.limit || 5);
  if (!items.length) return '';
  return `<section class="home-section">${homeSectionHeading(homeText(section, 'title'), homeText(section, 'description'), '<button class="panel-link" type="button" data-page="help">كل الأسئلة</button>')}<div class="faq-list">${items.map((item) => faqDetails(item)).join('')}</div></section>`;
}

/** One content section of the home page by key; venue lists and ads are drawn by the discovery page. */
function renderHomeSection(section, activeVenues, advertisedVenueIds = new Set()) {
  switch (section.key) {
    case 'why': return renderWhyOns(section);
    // Advertised venues already have their own place at the top, so they are not repeated here.
    case 'latest': return renderLatestVenues(activeVenues.filter((venue) => !advertisedVenueIds.has(venue.id)), section);
    case 'governorates': return renderGovernorateLinks(activeVenues, section);
    case 'blog': return renderBlogPreview(section);
    case 'faq': return renderFaqPreview(section);
    default: return '';
  }
}

// ---------- help center and contact page ----------

const HELP_TOPICS = [
  ['start', 'البدء والحساب'], ['booking', 'الحجز والدفع'], ['cancel', 'الإلغاء والاسترداد'],
  ['venues', 'إدارة القاعات'], ['services', 'الخدمات ومقدموها'], ['security', 'الخصوصية والأمان'],
];

/**
 * A question and its answer, in English when the admin wrote it. The text is the admin's own,
 * so the word-by-word UI dictionary leaves it alone (translate="no") rather than mixing languages.
 */
function faqDetails(item, extraClass = '') {
  const question = homeText(item, 'question');
  const answer = homeText(item, 'answer');
  const search = extraClass ? ` data-help-text="${h(`${item.question} ${item.answer} ${item.question_en || ''} ${item.answer_en || ''}`.toLocaleLowerCase())}"` : '';
  return `<details class="faq-item${extraClass}"${search}><summary translate="no">${h(question)}</summary><p translate="no">${h(answer)}</p></details>`;
}

function helpDetails(items) {
  return items.map((item) => faqDetails(item, ' help-item')).join('');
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
  const entry = (item, href) => `<p>${item.label ? `<span>${h(item.label)}</span>` : ''}<a href="${h(href)}" dir="ltr" title="${h(item.value)}">${h(item.value)}</a></p>`;
  // The icon drawings come from the server, which checked the admin's choice against them.
  const icons = state.data?.contactIcons || {};
  const title = (slot, label) => `<h2>${icons[contact.icons?.[slot]]?.svg || ''}<span>${h(label)}</span></h2>`;
  const cards = [
    (contact.emails || []).length ? `<article class="panel contact-card">${title('emails', 'البريد الإلكتروني')}${contact.emails.map((item) => entry(item, `mailto:${item.value}`)).join('')}</article>` : '',
    (contact.phones || []).length ? `<article class="panel contact-card">${title('phones', 'الهاتف')}${contact.phones.map((item) => entry(item, `tel:${digits(item.value)}`)).join('')}</article>` : '',
    contact.whatsapp ? `<article class="panel contact-card">${title('whatsapp', 'واتساب')}${entry({ value: contact.whatsapp }, `https://wa.me/${digits(contact.whatsapp).replace('+', '')}`)}</article>` : '',
    contact.address ? `<article class="panel contact-card">${title('address', 'العنوان')}<p>${h(contact.address)}</p></article>` : '',
    contact.hours ? `<article class="panel contact-card">${title('hours', 'أوقات العمل')}<p>${h(contact.hours)}</p></article>` : '',
  ].filter(Boolean);
  const social = socialLinks();
  if (social.length) {
    cards.push(`<article class="panel contact-card contact-social"><h2>تابعنا</h2><div class="social-row">${social.map((platform) => `<a href="${h(platform.url)}" target="_blank" rel="noopener noreferrer" aria-label="${h(homeText(platform, 'label'))}">${socialBadge(platform)}<span>${h(homeText(platform, 'label'))}</span></a>`).join('')}</div></article>`);
  }
  const form = contact.form === false ? '' : `<article class="panel contact-card contact-message"><h2>أرسل رسالة</h2><p>يصلك الرد في الإشعارات وعلى بريدك.</p><button class="button button-primary" data-action="contact-us">اكتب رسالتك</button></article>`;
  return `${heading('اتصل بنا', 'نسعد بخدمتك', 'تواصل مع فريق أنس بالطريقة التي تناسبك.')}
    <section class="contact-grid">${cards.join('')}${form}${!cards.length && !form ? '<article class="panel empty-state"><strong>لم تُضف بيانات التواصل بعد</strong></article>' : ''}</section>
    <p class="contact-more"><button class="button button-soft button-small" data-page="help">مركز المساعدة</button>${state.data?.aboutPage ? '<button class="button button-soft button-small" data-page="about">من نحن</button>' : ''}</p>`;
}

/** The social accounts the admin chose to show, with their icons, in the platforms' order. */
function socialLinks() {
  const saved = new Map((state.data?.contactInfo?.social || []).filter((item) => item.visible !== false && item.url).map((item) => [item.key, item.url]));
  return (state.data?.socialPlatforms || []).filter((platform) => saved.has(platform.key)).map((platform) => ({ ...platform, url: saved.get(platform.key) }));
}

// The icons are fixed drawings sent by the server, not anything a user typed.
function socialBadge(platform, size = 46) {
  const icon = Math.round(size * 0.55);
  return `<span class="social-badge" style="background:${h(platform.color)};color:${h(platform.ink)};width:${size}px;height:${size}px"><svg viewBox="0 0 24 24" width="${icon}" height="${icon}" aria-hidden="true">${platform.icon}</svg></span>`;
}

function renderAboutPage() {
  const about = state.data?.aboutPage;
  if (!about) return '<article class="panel empty-state"><strong>هذه الصفحة غير متاحة الآن</strong></article>';
  const social = socialLinks();
  return `${heading('تعرّف على أنس', homeText(about, 'title'), '')}
    ${homeText(about, 'intro') ? `<article class="panel about-intro"><p>${h(homeText(about, 'intro'))}</p></article>` : ''}
    <section class="about-grid">${(about.sections || []).map((section, index) => `<article class="panel about-section"><span class="about-number">${index + 1}</span><h2>${h(homeText(section, 'title'))}</h2><p>${h(homeText(section, 'body'))}</p></article>`).join('')}</section>
    ${social.length ? `<article class="panel about-social"><h2>تابعنا</h2><div class="social-row">${social.map((platform) => `<a href="${h(platform.url)}" target="_blank" rel="noopener noreferrer" aria-label="${h(homeText(platform, 'label'))}">${socialBadge(platform, 42)}</a>`).join('')}</div></article>` : ''}
    <p class="contact-more"><button class="button button-primary button-small" data-page="contact">اتصل بنا</button><button class="button button-soft button-small" data-page="help">مركز المساعدة</button></p>`;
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
