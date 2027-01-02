'use strict';

// The website side of the event features: the waiting list for taken dates, the services chosen with a
// venue request (event package), the event page's countdown, checklist and invitations, the owner's
// insights page, and venue videos. Uses app.js helpers (state, api, h, render, toast, run, openDialog…);
// its buttons carry data-ev so they never reach app.js's own click handler.

const EVENT_PLAN_LABELS = {
  held: 'بانتظار موافقة القاعة',
  sent: 'أُرسلت لمقدم الخدمة',
  failed: 'تعذر إرسالها',
  dropped: 'لم تُرسل',
};
const GUEST_RESPONSES = { pending: 'بانتظار الرد', yes: 'سيحضر', no: 'اعتذر' };
const VIDEO_STATUSES = { pending: 'بانتظار مراجعة الإدارة', approved: 'معتمد ويظهر للعملاء', rejected: 'مرفوض' };

const eventDaysUntil = (date) => Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${localFutureDate(0)}T12:00:00Z`)) / 86_400_000);

// ---------- Waiting list ----------

function customerWaitlistMarkup() {
  const entries = state.data?.waitlist || [];
  if (!entries.length) return '';
  const rows = entries.map((entry) => `<div class="activity-item waitlist-row"><span class="activity-text"><strong>${h(entry.venue)}</strong>
    <small><time datetime="${h(entry.date)}">${dateLabel(entry.date, { weekday: 'long', day: 'numeric', month: 'long' })}</time> · ${entry.status === 'notified' ? '<b class="waitlist-free">توفر الآن!</b>' : 'ننتظر أن يتوفر'}</small></span>
    <span class="waitlist-actions">${entry.status === 'notified' ? `<button class="button button-primary button-small" data-action="book-venue" data-id="${h(entry.venue_id)}">احجز الآن</button>` : ''}
    <button class="button button-soft button-small" data-ev="waitlist-leave" data-id="${h(entry.id)}">إلغاء الانتظار</button></span></div>`).join('');
  return `<section class="panel customer-waitlist"><div class="section-heading"><div><h2>قائمة الانتظار</h2><p>نبلغك بإشعار وبريد عندما يتوفر أحد هذه التواريخ. أول من يحجز يحصل عليه.</p></div></div><div class="activity-list">${rows}</div></section>`;
}

async function joinWaitlist(venueId, date) {
  if (state.user?.is_guest) return openGuestRegistration();
  const result = await api(`/api/venues/${encodeURIComponent(venueId)}/waitlist`, { method: 'POST', body: { date } });
  state.data.waitlist = result.waitlist;
  toast(`أضفناك إلى قائمة انتظار ${dateLabel(date, { day: 'numeric', month: 'long' })}. سنبلغك إذا توفر.`);
}

// ---------- Event package (services with the venue request) ----------

function initializeEventPackage(venue) {
  if (!Array.isArray(state.data.providerServices) || !state.data.providerServices.length) return;
  const calendar = document.querySelector('#app-dialog .booking-calendar');
  const dateInput = document.querySelector('#app-dialog input[name="date"]');
  if (!calendar || !dateInput) return;
  const section = document.createElement('section');
  section.className = 'form-field full event-package';
  section.id = 'event-package';
  section.innerHTML = '<span>أكمل مناسبتك (اختياري)</span><p class="help-text">اختر تاريخًا لعرض خدمات المناسبات المتاحة فيه.</p>';
  calendar.insertAdjacentElement('afterend', section);
  let shownDate = '';
  const load = async () => {
    const date = dateInput.value;
    if (!date || date === shownDate || !section.isConnected) return;
    shownDate = date;
    section.innerHTML = '<span>أكمل مناسبتك (اختياري)</span><p class="help-text" role="status">جارٍ البحث عن الخدمات المتاحة…</p>';
    const { unavailableProviderIds } = await api(`/api/service-availability?from=${encodeURIComponent(date)}&to=${encodeURIComponent(date)}`);
    if (dateInput.value !== date || !section.isConnected) return;
    const busy = new Set(unavailableProviderIds);
    const services = state.data.providerServices.filter((service) => service.booking_enabled !== false
      && service.provider_id !== state.user.id && !busy.has(service.provider_id));
    if (!services.length) {
      section.innerHTML = '<span>أكمل مناسبتك (اختياري)</span><p class="help-text">لا توجد خدمات متاحة في هذا التاريخ. يمكنك إضافتها لاحقًا من صفحة مناسبتي.</p>';
      return;
    }
    const groups = PROVIDER_CATEGORIES.map(([key, label]) => [label, services.filter((service) => service.category === key)]).filter(([, items]) => items.length);
    section.innerHTML = `<span>أكمل مناسبتك (اختياري)</span>
      <p class="help-text">اختر خدمات مع القاعة في طلب واحد. لا تُرسل لمقدميها إلا بعد موافقة صاحب القاعة، ثم يوافق كل مقدم ويُدفع له وحده.</p>
      ${groups.map(([label, items]) => `<fieldset class="event-package-group"><legend>${h(label)}</legend>${items.map((service) => `<label class="event-package-option">
        <input type="checkbox" data-event-service="${h(service.id)}" data-provider="${h(service.provider_id)}" data-price="${Number(service.price)}" />
        <span><strong>${h(service.name)}</strong><small>${h(service.provider_name || '')} · <span dir="ltr">${h(service.start)}–${h(service.end)}</span></small></span><b>${money(service.price, 'OMR')}</b></label>`).join('')}</fieldset>`).join('')}
      <p class="calculated-line" id="event-package-total" hidden></p>`;
  };
  section.addEventListener('change', (event) => {
    const box = event.target.closest('[data-event-service]');
    if (!box) return;
    // A provider takes one booking a day, so choosing one of their services rules out the others.
    if (box.checked) section.querySelectorAll(`[data-provider="${CSS.escape(box.dataset.provider)}"]`).forEach((other) => { if (other !== box) other.checked = false; });
    const chosen = [...section.querySelectorAll('[data-event-service]:checked')];
    const total = document.getElementById('event-package-total');
    total.hidden = !chosen.length;
    total.innerHTML = `<span>الخدمات المختارة (${number(chosen.length)})</span><span>${money(chosen.reduce((sum, item) => sum + Number(item.dataset.price), 0), 'OMR')}</span>`;
  });
  calendar.addEventListener('click', () => setTimeout(() => void load().catch((error) => toast(error.message, true)), 0));
}

const selectedEventServices = () => [...document.querySelectorAll('#app-dialog [data-event-service]:checked')].map((box) => box.dataset.eventService);

// ---------- Event page ----------

function eventCountdownMarkup(booking) {
  if (!['pending', 'awaiting_payment', 'confirmed'].includes(booking.status)) return '';
  const days = eventDaysUntil(booking.date);
  const text = days > 1 ? `${number(days)} يومًا` : days === 1 ? 'غدًا' : days === 0 ? 'اليوم' : 'انتهت المناسبة';
  return `<section class="panel event-countdown"><span>${days >= 0 ? 'باقي على مناسبتك' : ''}</span><strong>${text}</strong><small>${dateLabel(booking.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${typeof hijriLabel === 'function' && hijriLabel(booking.date) ? ` · ${h(hijriLabel(booking.date))}` : ''}</small></section>`;
}

function eventPlanMarkup(plan = []) {
  if (!plan.length) return '';
  return `<section class="panel event-plan"><div class="section-heading"><div><h2>باقة مناسبتك</h2><p>الخدمات التي اخترتها مع القاعة.</p></div></div><div class="activity-list">${plan.map((item) => `<div class="activity-item"><span class="activity-text"><strong>${h(item.service_name)}</strong><small>${h(item.provider_name || '')} · ${money(item.price, 'OMR')}</small>${item.reason && item.status !== 'sent' ? `<small class="event-plan-reason">${h(item.reason)}</small>` : ''}</span><span class="status event-plan-${h(item.status)}">${h(EVENT_PLAN_LABELS[item.status] || item.status)}</span></div>`).join('')}</div></section>`;
}

function eventTasksMarkup(event) {
  const tasks = event.tasks || [];
  const done = tasks.filter((task) => task.done).length;
  const today = localFutureDate(0);
  const items = tasks.map((task) => `<li class="event-task${task.done ? ' done' : ''}${!task.done && task.due_date && task.due_date < today ? ' overdue' : ''}">
    <label><input type="checkbox" data-ev="task-toggle" data-id="${h(task.id)}" ${task.done ? 'checked' : ''} /><span>${h(task.title)}</span></label>
    ${task.due_date ? `<small>${task.due_date < today && !task.done ? 'متأخرة · ' : ''}${dateLabel(task.due_date)}</small>` : ''}
    <button class="icon-button" type="button" data-ev="task-delete" data-id="${h(task.id)}" aria-label="حذف المهمة ${h(task.title)}">×</button></li>`).join('');
  return `<section class="panel event-tasks"><div class="section-heading"><div><h2>قائمة المهام</h2><p>${number(done)} من ${number(tasks.length)} مكتملة</p></div></div>
    <progress max="${Math.max(1, tasks.length)}" value="${done}" aria-label="تقدم المهام"></progress>
    <ul class="event-task-list">${items}</ul>
    <form class="event-task-add" data-ev-form="task-add"><input name="title" maxlength="100" required placeholder="أضف مهمة…" aria-label="مهمة جديدة" /><input name="due_date" type="date" aria-label="موعد المهمة" /><button class="button button-soft button-small" type="submit">إضافة</button></form></section>`;
}

function guestShareText(invitation, guest) {
  return `${guest.name}، ${invitation.hosts ? `${invitation.hosts} ` : ''}يتشرفون بدعوتك إلى ${invitation.title}.\nأكّد حضورك من هنا: ${guest.link}`;
}

function eventInvitationMarkup(event) {
  const booking = event.booking;
  const invitation = event.invitation;
  if (booking.status !== 'confirmed') {
    return `<section class="panel event-invitation"><h2>الدعوات الرقمية</h2><p class="help-text">بعد تأكيد حجز القاعة يمكنك إنشاء دعوة، وإرسال رابط لكل ضيف ليؤكد حضوره ويحصل على رمز دخول.</p></section>`;
  }
  if (!invitation) {
    return `<section class="panel event-invitation"><h2>الدعوات الرقمية</h2><p class="help-text">أنشئ دعوة، ثم أرسل لكل ضيف رابطه عبر واتساب. يؤكد الضيف حضوره، ويعرض رمز QR عند الباب.</p><button class="button button-primary" data-ev="invitation-edit">أنشئ دعوتك</button></section>`;
  }
  const t = invitation.totals;
  const stat = (label, value) => `<div><span>${label}</span><strong>${number(value)}</strong></div>`;
  const rows = invitation.guests.map((guest) => {
    const phone = guest.phone.replace(/^\+/, '');
    const whatsapp = `https://wa.me/${phone}?text=${encodeURIComponent(guestShareText(invitation, guest))}`;
    return `<tr><td><strong>${h(guest.name)}</strong>${guest.phone ? `<br><small dir="ltr">${h(guest.phone)}</small>` : ''}</td><td>${guest.response === 'yes' ? `${number(guest.attending)} / ` : ''}${number(guest.seats)}</td>
      <td><span class="status guest-${h(guest.response)}">${GUEST_RESPONSES[guest.response]}</span>${guest.checked_in_at ? '<br><small class="guest-in">دخل ✓</small>' : ''}</td>
      <td class="guest-actions"><a class="button button-soft button-small" href="${h(whatsapp)}" target="_blank" rel="noopener">واتساب</a>
      <button class="button button-soft button-small" data-ev="guest-copy" data-id="${h(guest.id)}">نسخ الرابط</button>
      <button class="button button-soft button-small" data-ev="guest-checkin" data-id="${h(guest.id)}">${guest.checked_in_at ? 'إلغاء الدخول' : 'تسجيل دخول'}</button>
      <button class="icon-button" data-ev="guest-delete" data-id="${h(guest.id)}" aria-label="حذف ${h(guest.name)}">×</button></td></tr>`;
  }).join('');
  return `<section class="panel event-invitation"><div class="section-heading"><div><h2>${h(invitation.title)}</h2><p>${h(invitation.hosts || 'الدعوات الرقمية')} · تصميم ${h(event.themes?.[invitation.theme] || invitation.theme)}</p></div>
    <div class="event-invitation-actions"><button class="button button-soft button-small" data-ev="invitation-edit">تعديل الدعوة</button><button class="button button-soft button-small" data-ev="door-copy">نسخ رابط الاستقبال</button><button class="button button-primary button-small" data-ev="guests-add">+ إضافة ضيوف</button></div></div>
    <div class="event-stats">${stat('المدعوون', t.guests)}${stat('سيحضرون', t.attending)}${stat('اعتذروا', t.no)}${stat('بانتظار الرد', t.pending)}${stat('دخلوا', t.checked_in)}</div>
    <p class="help-text">رابط الاستقبال لمن يقف على الباب: يفتحه في هاتفه مرة، ثم يمسح رمز كل ضيف بالكاميرا فيُسجَّل دخوله. لا تشاركه مع الضيوف.</p>
    ${rows ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>الضيف</th><th>الحضور</th><th>الحالة</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="help-text">لم تضف ضيوفًا بعد.</p>'}</section>`;
}

function eventPlannerMarkup(event) {
  return `${eventCountdownMarkup(event.booking)}${eventPlanMarkup(event.plan)}${typeof eventBudgetMarkup === 'function' ? eventBudgetMarkup(event) : ''}${eventTasksMarkup(event)}${eventInvitationMarkup(event)}`;
}

const eventRoute = (suffix = '') => `/api/customer/events/${encodeURIComponent(state.customerEvent.id)}${suffix}`;
function applyEventExtras(result) {
  const event = state.customerEvent;
  if (!event) return;
  Object.assign(event, { plan: result.plan, tasks: result.tasks, invitation: result.invitation, themes: result.themes, budget: result.budget });
  if (state.page === 'customer-event') render();
}

function openInvitationEditor() {
  const event = state.customerEvent;
  const current = event.invitation || {};
  const themes = Object.entries(event.themes || {}).map(([key, label]) => `<option value="${h(key)}" ${current.theme === key ? 'selected' : ''}>${h(label)}</option>`).join('');
  openDialog({
    title: current.id ? 'تعديل الدعوة' : 'إنشاء الدعوة',
    eyebrow: `${h(event.booking.venue)} · ${dateLabel(event.booking.date)}`,
    body: `<div class="form-grid">${renderFormField('عنوان الدعوة', 'title', current.title || 'حفل زفاف', { max: 80 })}
      <label class="form-field"><span>أصحاب الدعوة</span><input name="hosts" maxlength="120" value="${h(current.hosts || '')}" placeholder="مثال: عائلة الأحمد" /></label>
      <label class="form-field"><span>التصميم</span><select name="theme">${themes}</select></label>
      <label class="form-field full"><span>نص الدعوة</span><textarea name="message" maxlength="600" placeholder="يسعدنا حضوركم ومشاركتنا فرحتنا.">${h(current.message || '')}</textarea></label>
      <p class="help-text form-field full">يظهر للضيف التاريخ والوقت واسم القاعة وموقعها على الخريطة.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const result = await api(eventRoute('/invitation'), { method: 'PUT', body: Object.fromEntries(['title', 'hosts', 'message', 'theme'].map((key) => [key, String(form.get(key) || '')])) });
      closeDialog();
      applyEventExtras(result);
      toast('حُفظت الدعوة.');
    },
  });
}

function openGuestsForm() {
  openDialog({
    title: 'إضافة ضيوف',
    eyebrow: h(state.customerEvent.invitation.title),
    body: `<div class="form-grid"><label class="form-field full"><span>ضيف في كل سطر: الاسم، رقم الهاتف، عدد المقاعد</span>
      <textarea name="guests" rows="8" required placeholder="سالم أحمد، 96891234567، 2&#10;مريم، 96899887766"></textarea></label>
      <p class="help-text form-field full">الهاتف وعدد المقاعد اختياريان (المقاعد 1 إن لم تُكتب). يُرسل لكل ضيف رابطه من زر واتساب بجانب اسمه.</p></div>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'إضافة', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const guests = String(form.get('guests') || '').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
        const [name, phone = '', seats = ''] = line.split(/[,،]/).map((part) => part.trim());
        return { name, phone, seats: seats ? Number(seats) : 1 };
      });
      if (!guests.length) throw new Error('اكتب ضيفًا واحدًا على الأقل.');
      const result = await api(eventRoute('/invitation/guests'), { method: 'POST', body: { guests } });
      closeDialog();
      applyEventExtras(result);
      toast(`أُضيف ${number(guests.length)} ضيف.`);
    },
  });
}

async function copyText(value, message) {
  try {
    await navigator.clipboard.writeText(value);
    toast(message);
  } catch {
    window.prompt('انسخ الرابط:', value);
  }
}

// ---------- Owner insights ----------

async function loadOwnerInsights(venueId = state.ownerInsights?.venueId || '') {
  const view = { userId: state.user.id, venueId, loading: true, error: '', data: null };
  state.ownerInsights = view;
  render();
  try {
    view.data = await api(`/api/owner/insights${venueId ? `?venue_id=${encodeURIComponent(venueId)}` : ''}`);
  } catch (error) {
    view.error = error.message;
  }
  view.loading = false;
  if (state.ownerInsights === view && state.page === 'owner-insights') render();
}

/** One series of bars in the brand colour, each labelled with its value and its tooltip. */
function insightBars(items, value, label, format = (item) => number(value(item))) {
  const max = Math.max(1, ...items.map(value));
  return `<div class="insight-bars" role="list">${items.map((item) => `<div class="insight-bar" role="listitem" title="${h(`${label(item)}: ${format(item)}`)}">
    <span class="insight-bar-value">${format(item)}</span><span class="insight-bar-track"><i style="height:${Math.round((value(item) / max) * 100)}%"></i></span><span class="insight-bar-label">${h(label(item))}</span></div>`).join('')}</div>`;
}

function renderOwnerInsights() {
  const header = heading('لأصحاب القاعات', 'الإحصاءات والأسعار', 'نسب الإشغال وأكثر الأيام طلبًا واقتراحات للأسعار حسب الموسم.');
  const view = state.ownerInsights;
  if (!view || view.userId !== state.user.id) {
    queueMicrotask(() => void loadOwnerInsights(''));
    return `${header}<div class="panel calendar-status" role="status">جارٍ تحميل الإحصاءات…</div>`;
  }
  if (view.loading) return `${header}<div class="panel calendar-status" role="status">جارٍ تحميل الإحصاءات…</div>`;
  if (view.error) return `${header}<div class="panel calendar-status" role="alert">${h(view.error)} <button class="button button-soft button-small" data-ev="insights-retry">إعادة المحاولة</button></div>`;
  const { venues, insights } = view.data;
  if (!venues.length) return `${header}<article class="panel empty-state"><strong>لا توجد قاعات بعد</strong><p>تظهر الإحصاءات بعد إضافة قاعتك.</p></article>`;
  const picker = venues.length > 1 ? `<label class="form-field insight-venue-picker"><span>القاعة</span><select data-ev-change="insights-venue"><option value="">كل القاعات</option>${venues.map((venue) => `<option value="${h(venue.id)}" ${venue.id === view.venueId ? 'selected' : ''}>${h(venue.name)}</option>`).join('')}</select></label>` : '';
  const tips = { raise: '▲', offer: '▼', weekday: '◷', season: '☀', lead: '⏳', info: 'ℹ' };
  const sections = insights.map((item) => {
    const waiting = item.waitlist.reduce((sum, row) => sum + row.waiting, 0);
    return `<section class="panel owner-insights">${insights.length > 1 ? `<h2>${h(item.venue)}</h2>` : ''}
      <div class="event-stats">
        <div><span>قبول الطلبات (6 أشهر)</span><strong>${number(item.funnel.acceptance)}%</strong></div>
        <div><span>الطلبات (6 أشهر)</span><strong>${number(item.funnel.requests)}</strong></div>
        <div><span>يحجزون قبل المناسبة بـ</span><strong>${item.lead_days === null ? '—' : `${number(item.lead_days)} يومًا`}</strong></div>
        <div><span>عملاء في قائمة الانتظار</span><strong>${number(waiting)}</strong></div></div>
      <h3>اقتراحات</h3><ul class="insight-tips">${item.suggestions.map((tip) => `<li class="insight-tip-${h(tip.kind)}"><b aria-hidden="true">${tips[tip.kind] || '•'}</b> ${h(tip.text)}</li>`).join('')}</ul>
      <div class="insight-grid">
        <div><h3>الإشغال في الأشهر القادمة</h3>${insightBars(item.upcoming, (month) => month.occupancy, (month) => month.label, (month) => `${number(month.occupancy)}%`)}<p class="help-text">نسبة الأيام المحجوزة من الأيام المفتوحة للحجز.</p></div>
        <div><h3>أكثر الأيام طلبًا</h3>${insightBars(item.weekdays, (day) => day.bookings, (day) => day.label)}<p class="help-text">الطلبات غير المرفوضة خلال السنة الماضية والقادمة.</p></div>
        <div class="insight-wide"><h3>الحجوزات المؤكدة في آخر 12 شهرًا</h3>${insightBars(item.past, (month) => month.bookings, (month) => month.label)}</div></div>
      ${item.waitlist.length ? `<h3>تواريخ عليها انتظار</h3><div class="activity-list">${item.waitlist.map((row) => `<div class="activity-item"><span class="activity-text"><strong>${dateLabel(row.date, { weekday: 'long', day: 'numeric', month: 'long' })}</strong></span><span>${number(row.waiting)} عميل</span></div>`).join('')}</div>` : ''}
      <p class="help-text">الاقتراحات إرشادية ولا تغير أسعارك. تعدّل الأسعار من «إدارة القاعات».</p></section>`;
  }).join('');
  return `${header}${picker}${sections}`;
}

// ---------- Venue videos ----------

function venueVideosMarkup(venue) {
  const videos = (venue.videos || []).filter((video) => !video.status || video.status === 'approved');
  if (!videos.length) return '';
  return `<section class="venue-detail-block"><h3>فيديوهات القاعة</h3><div class="venue-videos">${videos.map((video) => `<figure><video src="${h(video.path)}" controls playsinline preload="metadata"></video><figcaption>${h(video.name)}</figcaption></figure>`).join('')}</div></section>`;
}

function openVenueVideos(venue) {
  const videos = venue.videos || [];
  const list = videos.map((video) => `<div class="activity-item"><span class="activity-text"><strong>${h(video.name)}</strong><small>${h(VIDEO_STATUSES[video.status] || '')}${video.reason ? ` · ${h(video.reason)}` : ''}</small></span>
    <span><a class="button button-soft button-small" href="${h(video.path)}" target="_blank" rel="noopener">مشاهدة</a> <button class="button button-soft button-small" type="button" data-ev="video-delete" data-venue-id="${h(venue.id)}" data-id="${h(video.id)}">حذف</button></span></div>`).join('');
  openDialog({
    title: 'فيديوهات القاعة',
    eyebrow: h(venue.name),
    body: `<div class="form-grid">${list ? `<div class="activity-list form-field full">${list}</div>` : '<p class="help-text form-field full">لا توجد فيديوهات بعد.</p>'}
      <label class="form-field full"><span>فيديو قصير بصيغة MP4 (حتى 60 ميغابايت)</span><input name="video" type="file" accept="video/mp4,video/quicktime" required /></label>
      <p class="help-text form-field full">حتى 5 فيديوهات لكل قاعة. تراجع الإدارة الفيديو قبل ظهوره للعملاء. يُفضّل أقل من دقيقة.</p>
      <p class="help-text form-field full" id="video-upload-status" role="status"></p></div>`,
    buttons: [{ label: 'إغلاق', action: 'close' }, { label: 'رفع الفيديو', className: 'button-primary', submit: true, action: 'submit' }],
    onSubmit: async (form) => {
      const file = form.get('video');
      if (!(file instanceof File) || !file.size) throw new Error('اختر ملف فيديو.');
      if (file.size > 60 * 1024 * 1024) throw new Error('حجم الفيديو أكبر من 60 ميغابايت.');
      document.getElementById('video-upload-status').textContent = 'جارٍ رفع الفيديو…';
      state.csrf ||= readCookie('riwaq_csrf');
      const response = await fetch(`/api/venues/${encodeURIComponent(venue.id)}/videos?name=${encodeURIComponent(file.name.replace(/\.[^.]+$/, ''))}`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'video/mp4', 'X-CSRF-Token': state.csrf || '' }, body: file,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'تعذر رفع الفيديو.');
      closeDialog();
      await refresh({ keepPage: true, message: state.user.role === 'admin' ? 'أُضيف الفيديو.' : 'رُفع الفيديو، ويظهر للعملاء بعد مراجعة الإدارة.' });
    },
  });
}

// ---------- Actions ----------

document.addEventListener('click', (event) => {
  const target = event.target.closest?.('[data-ev]');
  if (!target || target.matches('input[type="checkbox"]')) return;
  const { ev, id } = target.dataset;
  const event_ = state.customerEvent;
  const guest = () => event_?.invitation?.guests.find((item) => item.id === id);
  switch (ev) {
    case 'waitlist-join': return void run(() => joinWaitlist(target.dataset.venueId, target.dataset.date));
    case 'waitlist-leave': return void run(async () => {
      state.data.waitlist = (await api(`/api/waitlist/${encodeURIComponent(id)}`, { method: 'DELETE' })).waitlist;
      render();
    });
    case 'task-delete': return void run(async () => applyEventExtras(await api(eventRoute(`/tasks/${encodeURIComponent(id)}`), { method: 'DELETE' })));
    case 'invitation-edit': return openInvitationEditor();
    case 'guests-add': return openGuestsForm();
    case 'door-copy': return void copyText(event_.invitation.door_link, 'نُسخ رابط الاستقبال. أرسله لمن يستقبل الضيوف فقط.');
    case 'guest-copy': return guest() && void copyText(guestShareText(event_.invitation, guest()), 'نُسخت الدعوة مع رابط الضيف.');
    case 'guest-checkin': return guest() && void run(async () => applyEventExtras(await api(eventRoute(`/invitation/guests/${encodeURIComponent(id)}`), { method: 'PATCH', body: { checked_in: !guest().checked_in_at } })));
    case 'guest-delete': return guest() && confirmAction('حذف الضيف', `ستُلغى دعوة ${guest().name} ولن يعمل رابطه.`, 'حذف', async () => applyEventExtras(await api(eventRoute(`/invitation/guests/${encodeURIComponent(id)}`), { method: 'DELETE' })));
    case 'insights-retry': return void loadOwnerInsights();
    case 'venue-videos': {
      const venue = state.data.venues.find((item) => item.id === id);
      return venue && openVenueVideos(venue);
    }
    case 'video-delete': return void run(async () => {
      await api(`/api/venues/${encodeURIComponent(target.dataset.venueId)}/videos/${encodeURIComponent(id)}`, { method: 'DELETE' });
      closeDialog();
      await refresh({ keepPage: true, message: 'حُذف الفيديو.' });
    });
    default:
  }
});

document.addEventListener('change', (event) => {
  const box = event.target.closest?.('[data-ev="task-toggle"]');
  if (box) {
    void run(async () => applyEventExtras(await api(eventRoute(`/tasks/${encodeURIComponent(box.dataset.id)}`), { method: 'PATCH', body: { done: box.checked } })));
    return;
  }
  if (event.target.matches?.('[data-ev-change="insights-venue"]')) void loadOwnerInsights(event.target.value);
});

document.addEventListener('submit', (event) => {
  if (event.target.dataset?.evForm !== 'task-add') return;
  event.preventDefault();
  const form = new FormData(event.target);
  void run(async () => applyEventExtras(await api(eventRoute('/tasks'), { method: 'POST', body: { title: String(form.get('title') || ''), due_date: String(form.get('due_date') || '') } })));
});
