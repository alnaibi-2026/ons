'use strict';

// The website side of the engagement features: messages and quotes, day and season prices, discount codes,
// trust badges, the family vote on favourites, the Hijri date, the event budget, calendar sync for owners,
// one request to several venues, recently viewed venues and inviting a friend.
// Uses app.js helpers (state, api, h, render, toast, run, openDialog…); its buttons carry data-ev.

// ---------- Hijri date ----------

const hijriFormat = (() => {
  try { return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return null; }
})();

/** The Hijri date of a Gregorian YYYY-MM-DD, or '' where the browser has no Hijri calendar. */
function hijriLabel(date) {
  if (!hijriFormat || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return '';
  try { return hijriFormat.format(new Date(`${date}T12:00:00`)); } catch { return ''; }
}

const hijriNote = (date) => (hijriLabel(date) ? ` <small class="hijri-date">(${h(hijriLabel(date))})</small>` : '');

// ---------- Day and season prices (the same rules as pricing-rules.js on the server) ----------

const PRICE_WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const round3 = (value) => Math.round(value * 1000) / 1000;

/** Rules in rials added to the package price; anything else (older percentages) counts as no rule. */
function readPricingRules(rules) {
  const source = rules && typeof rules === 'object' && rules.unit === 'amount' ? rules : {};
  const weekdays = Array.isArray(source.weekdays) && source.weekdays.length === 7 ? source.weekdays.map((value) => Number(value) || 0) : [0, 0, 0, 0, 0, 0, 0];
  const seasons = Array.isArray(source.seasons) ? source.seasons.filter((season) => season && season.from && season.to) : [];
  return { weekdays, seasons };
}

/** A package price on a date: the package price plus the season's amount, or else the weekday's; never below 1. */
function clientPriceForDate(basePrice, rules, date) {
  const base = Number(basePrice);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return { price: base, amount: 0, label: '' };
  const parsed = readPricingRules(rules);
  const season = parsed.seasons.find((item) => item.from <= date && date <= item.to);
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  const amount = season ? Number(season.amount) || 0 : parsed.weekdays[day];
  if (!amount) return { price: base, amount: 0, label: '' };
  return { price: Math.max(1, round3(base + amount)), amount, label: season ? season.name : PRICE_WEEKDAYS[day] };
}

const venueHasPriceRules = (venue) => {
  const parsed = readPricingRules(venue?.pricing_rules);
  return parsed.weekdays.some(Boolean) || parsed.seasons.some((season) => Number(season.amount));
};

// ---------- Booking form: date price and discount code ----------

function bookingDialogState() {
  const estimate = document.getElementById('booking-estimate');
  if (!estimate) return null;
  const venue = state.data.venues.find((item) => item.id === estimate.dataset.bookingVenue);
  if (!venue) return null;
  const market = state.data.markets.find((item) => item.code === venue.market_code);
  const packages = venue.packages?.length ? venue.packages : [{ name: 'الباقة الأساسية', price: venue.price }];
  const selected = packages.find((item) => item.name === document.getElementById('package-select')?.value) || packages[0];
  const date = document.querySelector('#app-dialog input[name="date"]')?.value || '';
  const dated = clientPriceForDate(selected.price, venue.pricing_rules, date);
  return { estimate, venue, market, date, packageName: selected.name, basePrice: Number(selected.price), ...dated };
}

/** Draws the estimate again for the chosen package and date, and checks the discount code once more when they change. */
function refreshBookingEstimate() {
  const current = bookingDialogState();
  if (!current) return;
  const promo = state.bookingPromo;
  const key = `${current.venue.id}|${current.packageName}|${current.date}|${current.price}`;
  const discount = promo && promo.key === key ? promo.discount : 0;
  current.estimate.innerHTML = bookingEstimate(current.venue, current.market, current.price,
    { basePrice: current.basePrice, amount: current.amount, label: current.label, discount, code: discount ? promo.code : '' });
  const status = document.getElementById('booking-calendar-status');
  if (status && current.date && !status.querySelector('.hijri-date')) status.insertAdjacentHTML('beforeend', hijriNote(current.date));
  if (promo && promo.key !== key && promo.code) void applyBookingPromo(promo.code, { quiet: true });
}

async function applyBookingPromo(code, { quiet = false } = {}) {
  const current = bookingDialogState();
  const status = document.getElementById('booking-promo-status');
  const typed = String(code || '').trim().toUpperCase();
  if (!current || !status) return;
  if (!typed) {
    state.bookingPromo = null;
    status.textContent = '';
    refreshBookingEstimate();
    return;
  }
  if (!current.date) {
    status.textContent = 'اختر التاريخ أولًا ثم طبّق الكود.';
    state.bookingPromo = { code: typed, key: '', discount: 0 };
    return;
  }
  const key = `${current.venue.id}|${current.packageName}|${current.date}|${current.price}`;
  state.bookingPromo = { code: typed, key, discount: 0 };
  status.textContent = 'جارٍ التحقق من الكود…';
  try {
    const result = await api('/api/promo/check', { method: 'POST', body: { venue_id: current.venue.id, price: current.price, date: current.date, code: typed } });
    if (state.bookingPromo?.key !== key) return;
    state.bookingPromo = { code: result.code, key, discount: Number(result.discount) };
    status.textContent = `طُبّق الكود${result.label ? ` «${result.label}»` : ''}: خصم ${money(result.discount, current.market?.currency_code)}.${result.note ? ` ${result.note}` : ''}`;
  } catch (error) {
    if (state.bookingPromo?.key !== key) return;
    state.bookingPromo = { code: '', key, discount: 0 };
    status.textContent = error.message;
    if (!quiet) document.getElementById('booking-promo-code')?.focus();
  }
  refreshBookingEstimate();
}

/** Adds the discount field and keeps the estimate in step with the calendar. Called from createBooking. */
function initializeBookingExtras(venue) {
  state.bookingPromo = null;
  const estimate = document.getElementById('booking-estimate');
  if (!estimate) return;
  if (!state.user?.is_guest) {
    estimate.insertAdjacentHTML('beforebegin', `<div class="form-field full booking-promo"><span>كود الخصم (اختياري)</span>
      <div class="booking-promo-row"><input id="booking-promo-code" maxlength="20" dir="ltr" autocomplete="off" autocapitalize="characters" aria-label="كود الخصم" />
      <button type="button" class="button button-soft button-small" data-ev="promo-apply">تطبيق</button></div>
      <p class="help-text" id="booking-promo-status" role="status"></p></div>`);
    document.getElementById('booking-promo-code').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      void applyBookingPromo(event.target.value);
    });
  }
  if (venueHasPriceRules(venue)) {
    estimate.insertAdjacentHTML('beforebegin', '<p class="help-text form-field full">يختلف سعر هذه القاعة حسب اليوم أو الموسم؛ يظهر السعر بعد اختيار التاريخ.</p>');
  }
  document.querySelector('#app-dialog .booking-calendar')?.addEventListener('click', () => setTimeout(refreshBookingEstimate, 0));
  refreshBookingEstimate();
}

/** What the booking request adds: the price seen for the date, and the applied code. */
function bookingPriceFields() {
  const current = bookingDialogState();
  if (!current || !current.date) return {};
  const promo = state.bookingPromo;
  const key = `${current.venue.id}|${current.packageName}|${current.date}|${current.price}`;
  return { price: current.price, ...(promo?.code && promo.key === key && promo.discount ? { promo_code: promo.code } : {}) };
}

// ---------- Trust badges ----------

const BADGE_LABELS = {
  verified: ['✓', 'قاعة موثقة', 'تحققت إدارة أنس من ترخيص القاعة وبياناتها'],
  quick: ['⚡', 'سريعة الرد', 'ترد على أغلب الطلبات والرسائل خلال 24 ساعة'],
  top: ['★', 'الأعلى تقييمًا', 'تقييمها 4.5 فأكثر من 5 تقييمات على الأقل'],
};

function venueBadgesMarkup(venue, { withResponse = false } = {}) {
  const badges = (venue.badges || []).filter((badge) => BADGE_LABELS[badge])
    .map((badge) => `<span class="trust-badge trust-${badge}" title="${h(BADGE_LABELS[badge][2])}">${BADGE_LABELS[badge][0]} ${BADGE_LABELS[badge][1]}</span>`).join('');
  const response = withResponse && venue.response_label ? `<span class="trust-badge trust-response">${icon('clock')} ${h(venue.response_label)}</span>` : '';
  return badges || response ? `<span class="trust-badges">${badges}${response}</span>` : '';
}

// ---------- Recently viewed ----------

const RECENT_KEY = 'ons.recentVenues';
function recentVenueIds() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((id) => typeof id === 'string').slice(0, 8); } catch { return []; }
}
function rememberViewedVenue(id) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentVenueIds().filter((item) => item !== id)].slice(0, 8))); } catch { /* private mode */ }
}
function recentlyViewedMarkup() {
  const venues = recentVenueIds().map((id) => state.data.venues.find((venue) => venue.id === id && venue.status === 'active')).filter(Boolean);
  if (!venues.length) return '';
  const currency = (venue) => state.data.markets.find((market) => market.code === venue.market_code)?.currency_code;
  return `<section class="recent-venues" aria-label="شاهدتها مؤخرًا"><h2>شاهدتها مؤخرًا</h2><div class="recent-venues-row">${venues.map((venue) => `<button type="button" class="recent-venue" data-action="venue-details" data-id="${h(venue.id)}">
    ${venue.image ? `<img src="${h(venue.image)}" alt="" loading="lazy" />` : `<span class="recent-venue-icon">${icon('building')}</span>`}
    <span><strong translate="no">${h(venue.name)}</strong><small>${h(venue.city || '')} · ${money(venue.price, currency(venue))}</small></span></button>`).join('')}</div></section>`;
}

// ---------- Family favourites ----------

function familySharePanel(venues) {
  if (state.user?.is_guest || state.user?.role !== 'customer') return '';
  const share = state.data.familyShare || { link: '', votes: {} };
  if (!share.link) {
    return `<section class="panel family-share"><div><h2>استشر عائلتك</h2><p class="help-text">أنشئ رابطًا لمفضلتك وأرسله لعائلتك؛ يصوت كل واحد على القاعات ويكتب رأيه دون حساب، وتصلك النتيجة هنا.</p></div>
      <button class="button button-primary" data-ev="family-share"${venues.length ? '' : ' disabled'}>إنشاء رابط للعائلة</button></section>`;
  }
  const rows = venues.map((venue) => {
    const entry = share.votes[venue.id];
    if (!entry) return `<li><strong translate="no">${h(venue.name)}</strong><small>لا أصوات بعد</small></li>`;
    const voters = entry.voters.slice(0, 6).map((voter) => `<span class="family-voter">${voter.vote > 0 ? '👍' : '👎'} ${h(voter.name)}${voter.comment ? `: «${h(voter.comment)}»` : ''}</span>`).join('');
    return `<li><strong translate="no">${h(venue.name)}</strong><span class="family-score">👍 ${number(entry.up)} · 👎 ${number(entry.down)}</span><div class="family-voters">${voters}</div></li>`;
  }).join('');
  const text = `ساعدوني أختار قاعة المناسبة؛ صوتوا من هنا: ${share.link}`;
  return `<section class="panel family-share"><div class="section-heading"><div><h2>رأي العائلة</h2><p>يرى من معه الرابط قاعاتك المفضلة فقط، ويصوت عليها.</p></div>
    <div class="family-share-actions"><a class="button button-primary button-small" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">إرسال عبر واتساب</a>
    <button class="button button-soft button-small" data-ev="family-copy">نسخ الرابط</button><button class="button button-soft button-small" data-ev="family-stop">إيقاف الرابط</button></div></div>
    <ul class="family-results">${rows || '<li>أضف قاعات إلى المفضلة ليصوت عليها أهلك.</li>'}</ul></section>`;
}

// ---------- Invite a friend ----------

function referralPanel() {
  if (state.user?.is_guest || state.user?.role !== 'customer') return '';
  const referral = state.referral;
  if (referral === undefined) {
    state.referral = null;
    void api('/api/account/referral').then((result) => {
      state.referral = result.referral;
      if (state.page === 'settings' && result.referral?.enabled) render();
    }).catch(() => { state.referral = { enabled: false }; });
    return '';
  }
  if (!referral?.enabled) return '';
  const text = `سجّل في أنس لحجز قاعات المناسبات، واحصل على خصم ${referral.amount} عند أول حجز: ${referral.link}`;
  const gifts = referral.gifts?.length
    ? `<ul class="referral-gifts">${referral.gifts.map((gift) => `<li><code dir="ltr">${h(gift.code)}</code> خصم ${money(gift.value, 'OMR')}${gift.ends_on ? ` · حتى ${dateLabel(gift.ends_on, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</li>`).join('')}</ul>` : '';
  return `<article class="panel settings-panel referral-panel"><h2>ادعُ صديقًا</h2>
    <p>عندما يسجل صديقك من رابطك ويكمل أول حجز مدفوع وتمر مناسبته، يحصل كل منكما على كود خصم بقيمة ${money(referral.amount, 'OMR')} صالح ${number(referral.valid_days)} يومًا.</p>
    <p class="referral-code">كودك: <code dir="ltr">${h(referral.code)}</code></p>
    <div class="referral-actions"><a class="button button-primary button-small" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">مشاركة عبر واتساب</a>
    <button class="button button-soft button-small" data-ev="referral-copy">نسخ الرابط</button></div>
    <p class="help-text">دعوت ${number(referral.invited)} · حصلت على ${number(referral.rewarded)} مكافأة</p>${gifts}</article>`;
}

// A link ?ref=CODE is kept for this visit, so the sign-up that follows carries it.
(() => {
  try {
    const code = new URLSearchParams(location.search).get('ref');
    if (code && /^[A-Za-z0-9]{4,12}$/.test(code)) sessionStorage.setItem('ons.ref', code.toUpperCase());
  } catch { /* storage may be blocked */ }
})();
function referralCodeFromLink() {
  try { return sessionStorage.getItem('ons.ref') || undefined; } catch { return undefined; }
}

// ---------- Event budget ----------

function eventBudgetMarkup(event) {
  const budget = event.budget;
  if (!budget) return '';
  const currency = event.booking.currency || 'OMR';
  const over = budget.total && budget.remaining < 0;
  const stat = (label, value, extra = '') => `<div${extra}><span>${label}</span><strong>${value}</strong></div>`;
  const rows = budget.items.map((item) => `<tr><td>${h(item.title)}${item.automatic ? ' <small class="cell-muted">تلقائي</small>' : ''}</td><td>${money(item.planned, currency)}</td><td>${money(item.paid, currency)}</td>
    <td>${item.automatic ? '' : `<button class="button button-soft button-small" data-ev="budget-edit" data-id="${h(item.id)}">تعديل</button> <button class="icon-button" data-ev="budget-delete" data-id="${h(item.id)}" aria-label="حذف ${h(item.title)}">×</button>`}</td></tr>`).join('');
  return `<section class="panel event-budget"><div class="section-heading"><div><h2>ميزانية المناسبة</h2><p>حدد ميزانيتك، وأضف بنودك مثل الفستان والهدايا والسفر؛ حجز القاعة والخدمات تُضاف تلقائيًا.</p></div></div>
    <form class="event-budget-total" data-ev-form="budget-total"><label><span>الميزانية الكلية</span><input name="total" type="number" min="0" step="0.5" value="${budget.total || ''}" placeholder="مثال: 3000" /></label><button class="button button-soft button-small" type="submit">حفظ</button></form>
    <div class="event-stats">${stat('الميزانية', budget.total ? money(budget.total, currency) : '—')}${stat('المخطط', money(budget.planned, currency))}${stat('المدفوع', money(budget.paid, currency))}${stat(over ? 'تجاوزت بـ' : 'المتبقي', budget.total ? money(Math.abs(budget.remaining), currency) : '—', over ? ' class="budget-over"' : '')}</div>
    ${budget.total ? `<progress max="${budget.total}" value="${Math.min(budget.planned, budget.total)}" aria-label="المخطط من الميزانية"></progress>` : ''}
    <div class="table-wrap"><table class="data-table"><thead><tr><th>البند</th><th>المتوقع</th><th>المدفوع</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <form class="event-budget-add" data-ev-form="budget-add"><input name="title" maxlength="80" minlength="2" required placeholder="بند جديد…" aria-label="اسم البند" /><input name="planned" type="number" min="0" step="0.5" placeholder="المتوقع" aria-label="المبلغ المتوقع" /><input name="paid" type="number" min="0" step="0.5" placeholder="المدفوع" aria-label="المبلغ المدفوع" /><button class="button button-soft button-small" type="submit">إضافة</button></form></section>`;
}

function applyBudget(result) {
  if (!state.customerEvent) return;
  state.customerEvent.budget = result.budget;
  if (state.page === 'customer-event') render();
}
const budgetRoute = (suffix = '') => `/api/customer/events/${encodeURIComponent(state.customerEvent.id)}/budget${suffix}`;

function openBudgetItem(item) {
  openDialog({
    title: 'تعديل البند', eyebrow: 'ميزانية المناسبة',
    body: `<div class="form-grid"><label class="form-field full"><span>البند</span><input name="title" maxlength="80" minlength="2" required value="${h(item.title)}" /></label>
      <label class="form-field"><span>المتوقع</span><input name="planned" type="number" min="0" step="0.5" value="${item.planned}" /></label>
      <label class="form-field"><span>المدفوع</span><input name="paid" type="number" min="0" step="0.5" value="${item.paid}" /></label></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const result = await api(budgetRoute(`/${encodeURIComponent(item.id)}`), { method: 'PATCH', body: { title: String(form.get('title') || ''), planned: Number(form.get('planned') || 0), paid: Number(form.get('paid') || 0) } });
      closeDialog();
      applyBudget(result);
    },
  });
}

// ---------- Messages ----------

const QUOTE_STATUSES = { open: 'مفتوح', accepted: 'حُجز', declined: 'اعتذر العميل', withdrawn: 'سحبه صاحب القاعة', expired: 'انتهت صلاحيته' };
state.chat = { list: null, thread: null, loading: false };

const chatTime = (iso) => new Intl.DateTimeFormat(window.onsI18n?.getLocale() || 'ar-OM', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Muscat' }).format(new Date(iso));

async function loadChatList() {
  const result = await api('/api/chat');
  state.chat.list = result.conversations;
  if (state.data) state.data.chat = { unread: result.unread };
  return result;
}

async function openChat(id) {
  state.chat.thread = (await api(`/api/chat/${encodeURIComponent(id)}`)).conversation;
  const row = state.chat.list?.find((item) => item.id === id);
  if (row) row.unread = false;
  if (state.data?.chat) state.data.chat.unread = (state.chat.list || []).filter((item) => item.unread).length;
  if (state.page !== 'messages') state.page = 'messages';
  render();
  scrollChatToEnd();
}

function scrollChatToEnd() {
  requestAnimationFrame(() => {
    const box = document.getElementById('chat-thread-body');
    if (box) box.scrollTop = box.scrollHeight;
  });
}

function quoteCardMarkup(quote, side) {
  if (!quote) return '<p class="help-text">عرض سعر غير متاح.</p>';
  const open = quote.status === 'open' && !quote.expired;
  const status = quote.status === 'open' && quote.expired ? QUOTE_STATUSES.expired : QUOTE_STATUSES[quote.status] || quote.status;
  const actions = !open ? '' : side === 'customer'
    ? `<button class="button button-primary button-small" data-ev="quote-book" data-id="${h(quote.id)}" data-venue="${h(quote.venue_id)}">احجز بهذا السعر</button><button class="button button-soft button-small" data-ev="quote-decline" data-id="${h(quote.id)}">اعتذار</button>`
    : side === 'partner' ? `<button class="button button-soft button-small" data-ev="quote-withdraw" data-id="${h(quote.id)}">سحب العرض</button>` : '';
  return `<div class="quote-card${open ? '' : ' closed'}"><strong>عرض سعر خاص · ${money(quote.price, 'OMR')}</strong>
    <dl><div><dt>التاريخ</dt><dd>${dateLabel(quote.date, { weekday: 'long', day: 'numeric', month: 'long' })}${hijriNote(quote.date)}</dd></div><div><dt>الضيوف</dt><dd>${number(quote.guests)}</dd></div><div><dt>الباقة</dt><dd>${h(quote.package)}</dd></div>
    <div><dt>${open ? 'صالح حتى' : 'الحالة'}</dt><dd>${open ? chatTime(quote.expires_at) : h(status)}</dd></div></dl>
    ${quote.note ? `<p>${h(quote.note)}</p>` : ''}<p class="help-text">السعر شامل الباقة قبل الضريبة. الحجز بعرض السعر يُقبل مباشرة.</p>${actions ? `<div class="quote-actions">${actions}</div>` : ''}</div>`;
}

function chatMessageMarkup(message, thread) {
  if (message.kind === 'system') return `<li class="chat-system">${h(message.body)}</li>`;
  const mine = message.from === (thread.side === 'customer' ? 'customer' : 'partner');
  const request = message.request ? `<div class="chat-request"><strong>طلب عرض سعر</strong><span>${dateLabel(message.request.date, { weekday: 'long', day: 'numeric', month: 'long' })}${hijriNote(message.request.date)} · ${number(message.request.guests)} ضيف${message.request.budget ? ` · الميزانية ${money(message.request.budget, 'OMR')}` : ''}</span></div>` : '';
  const body = message.kind === 'quote' ? quoteCardMarkup(message.quote, thread.side) : `${request}${message.body ? `<p>${h(message.body).replace(/\n/g, '<br>')}</p>` : ''}`;
  return `<li class="chat-message ${mine ? 'mine' : 'theirs'}">${body}<time datetime="${h(message.created_at)}">${chatTime(message.created_at)}</time></li>`;
}

function chatThreadBody(thread) {
  return `<ul class="chat-messages">${thread.messages.map((message) => chatMessageMarkup(message, thread)).join('')}</ul>`;
}

function chatListMarkup() {
  const list = state.chat.list || [];
  if (!list.length) {
    return `<p class="help-text chat-empty">${state.user.role === 'customer' ? 'لا محادثات بعد. افتح صفحة قاعة واضغط «راسل القاعة» أو «اطلب عرض سعر».' : 'لا رسائل بعد. تصلك هنا أسئلة العملاء وطلبات عروض الأسعار.'}</p>`;
  }
  return `<ul class="chat-list">${list.map((row) => `<li><button type="button" class="chat-list-item${state.chat.thread?.id === row.id ? ' active' : ''}${row.unread ? ' unread' : ''}" data-ev="chat-open" data-id="${h(row.id)}">
    <strong>${h(row.title)}</strong>${row.subtitle ? `<small>${h(row.subtitle)}</small>` : ''}<span>${row.last ? `${row.last.mine ? 'أنت: ' : ''}${h(row.last.body)}` : ''}</span>
    ${row.unread ? '<b class="chat-dot" aria-label="غير مقروءة"></b>' : ''}</button></li>`).join('')}</ul>`;
}

function renderMessagesPage() {
  if (state.user.is_guest) {
    return `${heading('تواصل داخل أنس', 'الرسائل', 'سجّل حسابًا لتراسل القاعات ومقدمي الخدمات.')}<article class="panel empty-state"><span>${icon('chat')}</span><strong>سجّل للمراسلة</strong><button class="button button-primary" data-ev="guest-register">إنشاء حساب</button></article>`;
  }
  if (!state.chat.list && !state.chat.loading) {
    state.chat.loading = true;
    void loadChatList().then(() => { if (state.page === 'messages') render(); }).catch((error) => toast(error.message, true)).finally(() => { state.chat.loading = false; });
  }
  const thread = state.chat.thread;
  const notice = '<p class="help-text chat-notice">للحفاظ على حقك، تبقى المحادثة والدفع داخل أنس. تُحجب أرقام الهواتف والروابط وحسابات التواصل حتى يُؤكد الحجز ويُدفع.</p>';
  const threadMarkup = !thread
    ? `<div class="chat-placeholder">${icon('chat')}<p>اختر محادثة من القائمة.</p></div>`
    : `<header class="chat-thread-header"><div><strong>${h(thread.title)}</strong>${thread.subtitle ? `<small>${h(thread.subtitle)}</small>` : ''}</div>
        ${thread.side === 'partner' && thread.kind === 'venue' ? '<button class="button button-primary button-small" data-ev="quote-send">إرسال عرض سعر</button>' : ''}
        ${thread.side === 'customer' && thread.kind === 'venue' && thread.venue_id ? `<button class="button button-soft button-small" data-action="venue-details" data-id="${h(thread.venue_id)}">صفحة القاعة</button>` : ''}</header>
      <div class="chat-thread-body" id="chat-thread-body">${chatThreadBody(thread)}</div>
      ${thread.suspended ? '<p class="chat-suspended">أوقفت المحادثة في حسابك لتكرار محاولة مشاركة وسائل التواصل. راسل الإدارة من صفحة المساعدة.</p>'
        : `<form class="chat-composer" data-ev-form="chat-send"><textarea name="body" maxlength="1000" rows="2" required placeholder="اكتب رسالتك…" aria-label="رسالتك">${h(state.chat.draft || '')}</textarea><button class="button button-primary" type="submit">إرسال</button></form>`}
      ${thread.booked ? '' : notice}`;
  return `${heading('تواصل داخل أنس', 'الرسائل', state.user.role === 'customer' ? 'اسأل القاعات واطلب عروض أسعار خاصة.' : 'رد على أسئلة العملاء وأرسل لهم عروض أسعار.')}
    <section class="chat-layout${thread ? ' has-thread' : ''}"><aside class="panel chat-sidebar" id="chat-list">${state.chat.list ? chatListMarkup() : '<p class="help-text" role="status">جارٍ التحميل…</p>'}</aside>
    <article class="panel chat-thread">${thread ? '<button class="button button-soft button-small chat-back" data-ev="chat-back">‹ المحادثات</button>' : ''}${threadMarkup}</article></section>`;
}

function venueChatButtons(venue) {
  if (!venue.owner_id || state.user?.role !== 'customer') return [];
  return [{ label: 'راسل القاعة', action: `chat-venue:${venue.id}` }, { label: 'اطلب عرض سعر', action: `quote-venue:${venue.id}` }];
}

function requestFields(capacity) {
  return `<label class="form-field"><span>تاريخ المناسبة <b>*</b></span><input name="date" type="date" min="${localFutureDate(1)}" required /></label>
    <label class="form-field"><span>عدد الضيوف <b>*</b></span><input name="guests" type="number" min="1" ${capacity ? `max="${capacity}"` : ''} required /></label>
    <label class="form-field"><span>ميزانيتك التقريبية (اختياري)</span><input name="budget" type="number" min="0" step="1" /></label>`;
}

function openStartChat(venue, withRequest) {
  if (state.user?.is_guest) return openGuestRegistration();
  openDialog({
    title: withRequest ? 'اطلب عرض سعر' : 'راسل القاعة',
    eyebrow: h(venue.name),
    body: `<div class="form-grid">${withRequest ? requestFields(venue.capacity) : ''}<label class="form-field full"><span>رسالتك <b>*</b></span><textarea name="body" maxlength="1000" required placeholder="${withRequest ? 'مثال: حفل زواج، نحتاج ضيافة وكوشة.' : 'اكتب سؤالك للقاعة.'}"></textarea></label>
      <p class="help-text form-field full">لا تكتب رقم هاتف أو بريدًا أو رابطًا؛ تُحجب قبل تأكيد الحجز ودفعه.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const request = withRequest ? { date: String(form.get('date')), guests: Number(form.get('guests')), budget: Number(form.get('budget') || 0) } : undefined;
      const result = await api('/api/chat', { method: 'POST', body: { venue_id: venue.id, body: String(form.get('body') || ''), ...(request ? { request } : {}) } });
      closeDialog();
      state.chat.list = null;
      state.chat.thread = result.conversation;
      state.page = 'messages';
      render();
      scrollChatToEnd();
      toast(withRequest ? 'أُرسل طلب عرض السعر. يصلك الرد هنا وبإشعار.' : 'أُرسلت رسالتك.');
    },
  });
}

function openProviderChat(providerId, serviceName) {
  if (state.user?.is_guest) return openGuestRegistration();
  openDialog({
    title: 'راسل مقدم الخدمة', eyebrow: h(serviceName || ''),
    body: `<div class="form-grid"><label class="form-field full"><span>رسالتك <b>*</b></span><textarea name="body" maxlength="1000" required></textarea></label><p class="help-text form-field full">تُحجب أرقام الهواتف والروابط قبل تأكيد الحجز ودفعه.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const result = await api('/api/chat', { method: 'POST', body: { provider_id: providerId, body: String(form.get('body') || '') } });
      closeDialog();
      state.chat.list = null;
      state.chat.thread = result.conversation;
      state.page = 'messages';
      render();
      scrollChatToEnd();
    },
  });
}

function serviceChatButton(service) {
  if (state.user?.role !== 'customer' || service.provider_id === state.user.id) return '';
  return `<button class="button button-soft button-small" data-ev="chat-provider" data-id="${h(service.provider_id)}" data-name="${h(service.name)}">راسل</button>`;
}

function bulkQuoteButton(venues) {
  const eligible = venues.filter((venue) => venue.owner_id && !isOwnVenue(venue));
  if (state.user?.role !== 'customer') return '';
  return `<button class="button button-soft" data-ev="bulk-quote" ${eligible.length < 2 ? 'disabled' : ''} title="يرسل طلبًا واحدًا لكل قاعة في المقارنة">اطلب عرض سعر من الكل</button>`;
}

function openBulkQuote() {
  if (state.user?.is_guest) return openGuestRegistration();
  const venues = state.compareVenueIds.map((id) => state.data.venues.find((venue) => venue.id === id))
    .filter((venue) => venue?.status === 'active' && venue.owner_id && !isOwnVenue(venue));
  if (venues.length < 2) return toast('أضف قاعتين على الأقل للمقارنة.', true);
  openDialog({
    title: 'طلب عرض سعر من عدة قاعات', eyebrow: venues.map((venue) => h(venue.name)).join(' · '),
    body: `<div class="form-grid">${requestFields(Math.min(...venues.map((venue) => venue.capacity)))}<label class="form-field full"><span>رسالتك <b>*</b></span><textarea name="body" maxlength="1000" required placeholder="صف مناسبتك وما تحتاجه."></textarea></label>
      <p class="help-text form-field full">يصل الطلب نفسه لكل قاعة في محادثة مستقلة، وتقارن العروض في صفحة الرسائل.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: `إرسال إلى ${number(venues.length)} قاعات`, className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      await api('/api/chat/bulk', { method: 'POST', body: { venue_ids: venues.map((venue) => venue.id), body: String(form.get('body') || ''), request: { date: String(form.get('date')), guests: Number(form.get('guests')), budget: Number(form.get('budget') || 0) } } });
      closeDialog();
      state.chat.list = null;
      state.chat.thread = null;
      state.page = 'messages';
      render();
      toast('أُرسل طلبك إلى القاعات. تصلك عروضها في الرسائل.');
    },
  });
}

function openQuoteForm(thread) {
  const lastRequest = [...thread.messages].reverse().find((message) => message.request)?.request;
  const packages = thread.packages || [];
  if (!packages.length) return toast('أضف باقة للقاعة أولًا.', true);
  openDialog({
    title: 'إرسال عرض سعر', eyebrow: h(thread.subtitle || thread.title),
    body: `<div class="form-grid"><label class="form-field"><span>التاريخ <b>*</b></span><input name="date" type="date" min="${localFutureDate(1)}" value="${h(lastRequest?.date || '')}" required /></label>
      <label class="form-field"><span>عدد الضيوف <b>*</b></span><input name="guests" type="number" min="1" ${thread.capacity ? `max="${thread.capacity}"` : ''} value="${h(lastRequest?.guests || '')}" required /></label>
      <label class="form-field"><span>الباقة</span><select name="package" id="quote-package">${packages.map((item) => `<option value="${h(item.name)}" data-price="${Number(item.price)}">${h(item.name)} · ${number(item.price)}</option>`).join('')}</select></label>
      <label class="form-field"><span>السعر الخاص (قبل الضريبة) <b>*</b></span><input name="price" id="quote-price" type="number" min="1" step="0.5" value="${Number(packages[0].price)}" required /></label>
      <label class="form-field"><span>صالح لمدة (أيام)</span><input name="valid_days" type="number" min="1" max="14" value="3" /></label>
      <label class="form-field full"><span>ملاحظة للعميل</span><textarea name="note" maxlength="500" placeholder="مثال: يشمل الضيافة والكوشة."></textarea></label>
      <p class="help-text form-field full">يحجز العميل بهذا السعر مباشرة خلال مدة الصلاحية، ويُحجز التاريخ عند دفعه. العمولة تُحسب كالمعتاد.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إرسال العرض', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const result = await api(`/api/chat/${encodeURIComponent(thread.id)}/quotes`, { method: 'POST', body: {
        date: String(form.get('date')), guests: Number(form.get('guests')), package: String(form.get('package')),
        price: Number(form.get('price')), valid_days: Number(form.get('valid_days') || 3), note: String(form.get('note') || ''),
      } });
      closeDialog();
      state.chat.thread = result.conversation;
      render();
      scrollChatToEnd();
      toast('أُرسل عرض السعر للعميل.');
    },
  });
  document.getElementById('quote-package')?.addEventListener('change', (event) => {
    const price = event.target.selectedOptions[0]?.dataset.price;
    if (price) document.getElementById('quote-price').value = price;
  });
}

function bookQuote(quoteId, venueId) {
  const venue = state.data.venues.find((item) => item.id === venueId);
  const quote = state.chat.thread?.messages.find((message) => message.quote?.id === quoteId)?.quote;
  if (!venue || !quote) return toast('القاعة غير متاحة حاليًا.', true);
  const market = state.data.markets.find((item) => item.code === venue.market_code);
  openDialog({
    title: 'احجز بعرض السعر', eyebrow: h(venue.name),
    body: `<div class="booking-confirmation-summary"><dl><div><dt>التاريخ</dt><dd>${dateLabel(quote.date, { weekday: 'long', day: 'numeric', month: 'long' })}${hijriNote(quote.date)}</dd></div><div><dt>الضيوف</dt><dd>${number(quote.guests)}</dd></div><div><dt>الباقة</dt><dd>${h(quote.package)}</dd></div></dl></div>
      <div class="calculated-summary">${bookingEstimate(venue, market, quote.price)}</div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'تأكيد الحجز', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async () => {
      const result = await api('/api/bookings', { method: 'POST', body: {
        venue_id: venue.id, quote_id: quote.id, deposit: Number(venue.deposit || 0), start: venue.booking_start, end: venue.booking_end,
        cancellation_policy: venue.cancellation_policy, cancellation_days: venue.cancellation_days, cancellation_allowed: venue.cancellation_allowed,
      } });
      closeDialog();
      state.chat.thread = null;
      state.chat.list = null;
      state.page = 'my-bookings';
      await refresh({ keepPage: true, message: result.booking.status === 'awaiting_payment' ? 'حُجز عرض السعر. أكمل الدفع لتثبيت التاريخ.' : 'أُرسل طلب الحجز.' });
    },
  });
}

// Keeps the unread count fresh, and the open conversation too while its page is showing.
let chatPollTicks = 0;
setInterval(() => {
  if (!state.user || state.user.is_guest || !state.data || !['customer', 'owner', 'provider'].includes(state.user.role) || document.hidden) return;
  chatPollTicks += 1;
  const onPage = state.page === 'messages';
  if (!onPage && chatPollTicks % 4) return;
  void (async () => {
    const before = state.data.chat?.unread || 0;
    await loadChatList();
    if (onPage && state.page === 'messages') {
      const list = document.getElementById('chat-list');
      if (list) list.innerHTML = chatListMarkup();
      const thread = state.chat.thread;
      if (thread) {
        const fresh = (await api(`/api/chat/${encodeURIComponent(thread.id)}`)).conversation;
        if (state.chat.thread?.id !== fresh.id) return;
        const grew = fresh.messages.length !== thread.messages.length || JSON.stringify(fresh.messages.at(-1)) !== JSON.stringify(thread.messages.at(-1));
        state.chat.thread = fresh;
        const box = document.getElementById('chat-thread-body');
        if (box && grew) {
          const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
          box.innerHTML = chatThreadBody(fresh);
          if (atEnd) box.scrollTop = box.scrollHeight;
        }
        const row = state.chat.list?.find((item) => item.id === fresh.id);
        if (row) row.unread = false;
        state.data.chat.unread = state.chat.list.filter((item) => item.unread).length;
      }
    }
    if ((state.data.chat?.unread || 0) !== before) renderNavigation();
  })().catch(() => { /* the next tick tries again */ });
}, 15_000);

// ---------- Owner tools: prices, calendar sync, discount codes ----------

function ownerVenueToolButtons(venue) {
  if (!['owner', 'admin'].includes(state.user?.role)) return '';
  return `<button class="action-button" data-ev="pricing-rules" data-id="${h(venue.id)}" aria-label="أسعار الأيام والمواسم" title="أسعار الأيام والمواسم">${icon('percent')}</button>
    <button class="action-button" data-ev="calendar-sync" data-id="${h(venue.id)}" aria-label="ربط التقويم الخارجي" title="ربط التقويم الخارجي">${icon('globe')}</button>`;
}

const seasonRow = (season = {}) => `<div class="season-row"><input name="season_name" maxlength="40" placeholder="اسم الموسم (مثال: عيد الفطر)" value="${h(season.name || '')}" aria-label="اسم الموسم" />
  <input name="season_from" type="date" value="${h(season.from || '')}" aria-label="من" /><input name="season_to" type="date" value="${h(season.to || '')}" aria-label="إلى" />
  <input name="season_amount" type="number" min="-10000" max="10000" step="0.5" value="${h(season.amount ?? '')}" placeholder="ر.ع" aria-label="المبلغ بالريال" /><button type="button" class="icon-button" data-ev="season-remove" aria-label="حذف الموسم">×</button></div>`;

function openPricingRules(venue) {
  const rules = readPricingRules(venue.pricing_rules);
  const order = [6, 0, 1, 2, 3, 4, 5];
  const today = localFutureDate(0);
  openDialog({
    title: 'أسعار الأيام والمواسم', eyebrow: h(venue.name), wide: true,
    body: `<p class="help-text">اكتب المبلغ بالريال الذي يُضاف إلى سعر كل باقة أو يُخصم منه. صفر يعني السعر العادي. مثال: 20 يزيد السعر 20 ريالًا، و-15 يخفضه 15 ريالًا. يطبق على الطلبات الجديدة فورًا.</p>
      <fieldset class="weekday-prices"><legend>أيام الأسبوع (ر.ع)</legend>${order.map((day) => `<label><span>${PRICE_WEEKDAYS[day]}</span><input name="w${day}" type="number" min="-10000" max="10000" step="0.5" value="${rules.weekdays[day]}" /></label>`).join('')}</fieldset>
      <fieldset class="season-prices"><legend>المواسم (تتقدم على أيام الأسبوع)</legend><div id="season-rows">${rules.seasons.filter((season) => season.to >= today).map(seasonRow).join('')}</div>
      <button type="button" class="button button-soft button-small" data-ev="season-add">+ موسم</button></fieldset>
      <p class="help-text">مثال: باقة ${money(venue.price, 'OMR')} يوم الخميس ${rules.weekdays[4] ? `${rules.weekdays[4] > 0 ? '+' : '−'} ${money(Math.abs(rules.weekdays[4]), 'OMR')} ` : ''}= ${money(clientPriceForDate(venue.price, venue.pricing_rules, nextWeekday(4)).price, 'OMR')}.</p>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const weekdays = [0, 1, 2, 3, 4, 5, 6].map((day) => Number(form.get(`w${day}`) || 0));
      const names = form.getAll('season_name');
      const froms = form.getAll('season_from');
      const tos = form.getAll('season_to');
      const amounts = form.getAll('season_amount');
      const seasons = names.map((name, index) => ({ name: String(name).trim(), from: String(froms[index]), to: String(tos[index]), amount: Number(amounts[index] || 0) }))
        .filter((season) => season.name || season.from || season.to);
      const result = await api(`/api/venues/${encodeURIComponent(venue.id)}/pricing-rules`, { method: 'PUT', body: { weekdays, seasons } });
      venue.pricing_rules = result.pricing_rules;
      closeDialog();
      toast('حُفظت الأسعار، وتطبق على الطلبات الجديدة.');
    },
  });
}

function nextWeekday(day) {
  const date = new Date();
  date.setDate(date.getDate() + ((day - date.getDay() + 7) % 7 || 7));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function openCalendarSync(venue) {
  const { calendar } = await api(`/api/venues/${encodeURIComponent(venue.id)}/calendar-sync`);
  const synced = calendar.last_synced_at ? `آخر مزامنة: ${chatTime(calendar.last_synced_at)} · ${number(calendar.imported_days)} يومًا مشغولًا` : '';
  openDialog({
    title: 'ربط التقويم', eyebrow: h(venue.name),
    body: `<div class="form-grid"><div class="form-field full"><span>رابط تقويم أنس (للتصدير)</span><div class="booking-promo-row"><input readonly dir="ltr" value="${h(calendar.export_url)}" aria-label="رابط التصدير" /><button type="button" class="button button-soft button-small" data-ev="calendar-copy" data-url="${h(calendar.export_url)}">نسخ</button></div>
      <p class="help-text">أضفه في تقويم Google أو Apple أو Outlook لترى حجوزات أنس وأيام الإغلاق هناك. لا تشاركه مع أحد.</p></div>
      <label class="form-field full"><span>استيراد من تقويم آخر (iCal)</span><input name="import_url" dir="ltr" type="url" maxlength="500" placeholder="https://calendar.google.com/calendar/ical/....ics" value="${h(calendar.import_url || '')}" /></label>
      <p class="help-text form-field full">تصبح أيام المواعيد في ذلك التقويم مشغولة في أنس، ويُحدَّث كل 30 دقيقة. اترك الحقل فارغًا لإلغاء الربط.</p>
      ${calendar.last_error ? `<p class="form-error form-field full">تعذرت آخر مزامنة: ${h(calendar.last_error)}</p>` : synced ? `<p class="help-text form-field full">${synced}</p>` : ''}</div>`,
    buttons: [{ label: 'إغلاق', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const result = await api(`/api/venues/${encodeURIComponent(venue.id)}/calendar-sync`, { method: 'PUT', body: { import_url: String(form.get('import_url') || '').trim() } });
      closeDialog();
      toast(result.calendar.import_url ? `رُبط التقويم: ${number(result.calendar.imported_days)} يومًا مشغولًا.` : 'أُلغي ربط التقويم الخارجي.');
    },
  });
}

function renderOwnerPromos() {
  if (!state.ownerPromos && !state.ownerPromosLoading) {
    state.ownerPromosLoading = true;
    void api('/api/owner/promo-codes').then((result) => { state.ownerPromos = result.promoCodes; if (state.page === 'owner-promos') render(); })
      .catch((error) => toast(error.message, true)).finally(() => { state.ownerPromosLoading = false; });
  }
  const list = state.ownerPromos;
  const rows = (list || []).map((promo) => `<tr><td><code dir="ltr">${h(promo.code)}</code>${promo.label ? `<br><small>${h(promo.label)}</small>` : ''}</td>
    <td>${promo.kind === 'percent' ? `${number(promo.value)}%${promo.max_discount ? ` (حتى ${money(promo.max_discount, 'OMR')})` : ''}` : money(promo.value, 'OMR')}</td>
    <td>${h(promo.venue_name || 'كل قاعاتي')}</td><td>${number(promo.uses)}${promo.max_uses ? ` / ${number(promo.max_uses)}` : ''}</td>
    <td>${promo.starts_on || promo.ends_on ? `${promo.starts_on ? dateLabel(promo.starts_on) : '—'} ← ${promo.ends_on ? dateLabel(promo.ends_on) : '—'}` : 'دائم'}</td>
    <td><button class="button button-small ${promo.active ? 'button-soft' : 'button-primary'}" data-ev="promo-toggle" data-id="${h(promo.id)}" data-active="${promo.active ? '1' : ''}">${promo.active ? 'إيقاف' : 'تشغيل'}</button></td></tr>`).join('');
  return `${heading('عروضك للعملاء', 'أكواد الخصم', 'أنشئ كودًا يخفض سعر قاعاتك؛ يكتبه العميل عند الحجز. الخصم من سعر الإيجار قبل الضريبة، وتحسب العمولة على المبلغ بعد الخصم.', '<button class="button button-primary" data-ev="promo-new">+ كود جديد</button>')}
    <article class="panel">${!list ? '<p class="help-text" role="status">جارٍ التحميل…</p>' : rows ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>الكود</th><th>الخصم</th><th>القاعة</th><th>الاستخدام</th><th>الفترة</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="help-text">لا أكواد بعد.</p>'}</article>`;
}

function openOwnerPromoForm() {
  const venues = state.data.venues.filter((venue) => venue.owner_id === state.user.id);
  openDialog({
    title: 'كود خصم جديد', eyebrow: 'أكواد الخصم',
    body: `<div class="form-grid"><label class="form-field"><span>الكود <b>*</b></span><input name="code" dir="ltr" required minlength="4" maxlength="20" pattern="[A-Za-z0-9-]{4,20}" placeholder="EID25" /></label>
      <label class="form-field"><span>وصف قصير</span><input name="label" maxlength="80" placeholder="خصم العيد" /></label>
      <label class="form-field"><span>النوع</span><select name="kind"><option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت</option></select></label>
      <label class="form-field"><span>القيمة <b>*</b></span><input name="value" type="number" min="0.1" step="0.1" required /></label>
      <label class="form-field"><span>أقصى خصم للنسبة (0 = بلا حد)</span><input name="max_discount" type="number" min="0" step="1" value="0" /></label>
      <label class="form-field"><span>أقل سعر للحجز</span><input name="min_price" type="number" min="0" step="1" value="0" /></label>
      <label class="form-field"><span>عدد مرات الاستخدام (0 = بلا حد)</span><input name="max_uses" type="number" min="0" step="1" value="0" /></label>
      <label class="form-field"><span>القاعة</span><select name="venue_id"><option value="">كل قاعاتي</option>${venues.map((venue) => `<option value="${h(venue.id)}">${h(venue.name)}</option>`).join('')}</select></label>
      <label class="form-field"><span>يبدأ في</span><input name="starts_on" type="date" /></label><label class="form-field"><span>ينتهي في</span><input name="ends_on" type="date" /></label>
      <p class="help-text form-field full">يستخدم كل عميل الكود مرة واحدة، ولا يُجمع مع عروض الأسعار الخاصة.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إنشاء', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const value = (name) => String(form.get(name) || '');
      const result = await api('/api/owner/promo-codes', { method: 'POST', body: {
        code: value('code').toUpperCase(), label: value('label'), kind: value('kind'), value: Number(value('value')), max_discount: Number(value('max_discount') || 0),
        min_price: Number(value('min_price') || 0), max_uses: Number(value('max_uses') || 0), venue_id: value('venue_id'), starts_on: value('starts_on'), ends_on: value('ends_on'),
      } });
      state.ownerPromos = result.promoCodes;
      closeDialog();
      render();
      toast('أُنشئ الكود. شاركه مع عملائك.');
    },
  });
}

// ---------- Pages and links ----------

iconPaths.chat = '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/>';
allPages.messages = renderMessagesPage;
allPages['owner-promos'] = renderOwnerPromos;
for (const role of ['customer', 'owner', 'provider']) {
  const links = roles[role].links;
  const after = { customer: 'service-bookings', owner: 'owner-bookings', provider: 'provider-bookings' }[role];
  links.splice(links.findIndex(([id]) => id === after) + 1, 0, ['messages', 'الرسائل', 'chat']);
}
roles.owner.links.splice(roles.owner.links.findIndex(([id]) => id === 'owner-insights') + 1, 0, ['owner-promos', 'أكواد الخصم', 'percent']);

/** Dialog buttons from venue details. Returns true when handled. */
function handleEngageDialogAction(type, id) {
  const venue = () => state.data?.venues.find((item) => item.id === id);
  if (type === 'chat-venue' || type === 'quote-venue') {
    if (!venue()) return toast('القاعة غير موجودة.', true) || true;
    openStartChat(venue(), type === 'quote-venue');
    return true;
  }
  return false;
}

document.addEventListener('click', (event) => {
  const target = event.target.closest?.('[data-ev]');
  if (!target) return;
  const { ev, id } = target.dataset;
  const venue = () => state.data.venues.find((item) => item.id === id);
  switch (ev) {
    case 'guest-register': return openGuestRegistration();
    case 'promo-apply': return void applyBookingPromo(document.getElementById('booking-promo-code')?.value);
    case 'family-share': return void run(async () => {
      state.data.familyShare = (await api('/api/favorites/share', { method: 'POST', body: {} })).familyShare;
      render();
    });
    case 'family-copy': return void copyText(state.data.familyShare.link, 'نُسخ رابط المفضلة. أرسله لعائلتك.');
    case 'family-stop': return confirmAction('إيقاف رابط العائلة', 'لن يعمل الرابط الحالي، وتُحذف الأصوات. يمكنك إنشاء رابط جديد لاحقًا.', 'إيقاف', async () => {
      state.data.familyShare = (await api('/api/favorites/share', { method: 'DELETE' })).familyShare;
      render();
    });
    case 'referral-copy': return void copyText(state.referral.link, 'نُسخ رابط الدعوة.');
    case 'budget-delete': return void run(async () => applyBudget(await api(budgetRoute(`/${encodeURIComponent(id)}`), { method: 'DELETE' })));
    case 'budget-edit': {
      const item = state.customerEvent?.budget?.items.find((entry) => entry.id === id && !entry.automatic);
      return item && openBudgetItem(item);
    }
    case 'chat-open': return void run(() => openChat(id));
    case 'chat-back':
      state.chat.thread = null;
      return render();
    case 'chat-provider': return openProviderChat(id, target.dataset.name);
    case 'bulk-quote': return openBulkQuote();
    case 'quote-send': return state.chat.thread && openQuoteForm(state.chat.thread);
    case 'quote-book': return bookQuote(id, target.dataset.venue);
    case 'quote-decline':
    case 'quote-withdraw': return confirmAction(ev === 'quote-decline' ? 'الاعتذار عن العرض' : 'سحب عرض السعر', ev === 'quote-decline' ? 'لن تتمكن من الحجز بهذا العرض بعد الاعتذار.' : 'لن يتمكن العميل من الحجز بهذا العرض.', 'تأكيد', async () => {
      state.chat.thread = (await api(`/api/quotes/${encodeURIComponent(id)}/${ev === 'quote-decline' ? 'decline' : 'withdraw'}`, { method: 'POST', body: {} })).conversation;
      render();
      scrollChatToEnd();
    });
    case 'pricing-rules': return venue() && openPricingRules(venue());
    case 'season-add': return document.getElementById('season-rows')?.insertAdjacentHTML('beforeend', seasonRow());
    case 'season-remove': return target.closest('.season-row')?.remove();
    case 'calendar-sync': return venue() && void run(() => openCalendarSync(venue()));
    case 'calendar-copy': return void copyText(target.dataset.url, 'نُسخ رابط التقويم.');
    case 'promo-new': return openOwnerPromoForm();
    case 'promo-toggle': return void run(async () => {
      state.ownerPromos = (await api(`/api/owner/promo-codes/${encodeURIComponent(id)}`, { method: 'PATCH', body: { active: !target.dataset.active } })).promoCodes;
      render();
    });
    default:
  }
});

document.addEventListener('input', (event) => {
  if (event.target.matches?.('[data-ev-form="chat-send"] textarea')) state.chat.draft = event.target.value;
});

document.addEventListener('submit', (event) => {
  const kind = event.target.dataset?.evForm;
  if (!['chat-send', 'budget-total', 'budget-add'].includes(kind)) return;
  event.preventDefault();
  const form = new FormData(event.target);
  if (kind === 'chat-send') {
    const thread = state.chat.thread;
    const body = String(form.get('body') || '').trim();
    if (!thread || !body) return;
    void run(async () => {
      state.chat.thread = (await api(`/api/chat/${encodeURIComponent(thread.id)}/messages`, { method: 'POST', body: { body } })).conversation;
      state.chat.draft = '';
      render();
      scrollChatToEnd();
      document.querySelector('[data-ev-form="chat-send"] textarea')?.focus();
    });
    return;
  }
  if (kind === 'budget-total') {
    void run(async () => applyBudget(await api(budgetRoute(), { method: 'PUT', body: { total: Number(form.get('total') || 0) } })));
    return;
  }
  void run(async () => applyBudget(await api(budgetRoute(), { method: 'POST', body: { title: String(form.get('title') || ''), planned: Number(form.get('planned') || 0), paid: Number(form.get('paid') || 0) } })));
});
