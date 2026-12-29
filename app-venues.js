// Venue links, sharing, extra search filters and the approximate map. Loaded before app.js and uses its helpers.

const VENUE_CITY_CENTERS = {
  'مسقط': [23.588, 58.383], 'مطرح': [23.617, 58.565], 'السيب': [23.670, 58.189], 'بوشر': [23.554, 58.400], 'العامرات': [23.524, 58.499],
  'قريات': [23.264, 58.921], 'صلالة': [17.015, 54.092], 'طاقة': [17.037, 54.399], 'مرباط': [16.990, 54.690], 'خصب': [26.180, 56.248],
  'دبا': [25.617, 56.267], 'البريمي': [24.250, 55.790], 'نزوى': [22.933, 57.533], 'بهلاء': [22.964, 57.298], 'سمائل': [23.303, 57.980],
  'إزكي': [22.933, 57.766], 'أدم': [22.383, 57.527], 'صحار': [24.342, 56.730], 'شناص': [24.746, 56.467], 'صحم': [24.172, 56.889],
  'الخابورة': [23.983, 57.094], 'السويق': [23.849, 57.439], 'الرستاق': [23.391, 57.424], 'بركاء': [23.707, 57.886], 'المصنعة': [23.780, 57.640],
  'نخل': [23.395, 57.829], 'إبراء': [22.691, 58.533], 'بدية': [22.450, 58.800], 'صور': [22.567, 59.529], 'عبري': [23.226, 56.516],
  'هيماء': [19.959, 56.276], 'الدقم': [19.660, 57.700],
};
const VENUE_GOVERNORATE_CENTERS = {
  'محافظة مسقط': [23.588, 58.383], 'محافظة ظفار': [17.015, 54.092],
  'محافظة مسندم': [26.180, 56.248], 'محافظة البريمي': [24.250, 55.790],
  'محافظة الداخلية': [22.933, 57.533], 'محافظة شمال الباطنة': [24.342, 56.730],
  'محافظة جنوب الباطنة': [23.391, 57.424], 'محافظة شمال الشرقية': [22.691, 58.533],
  'محافظة جنوب الشرقية': [22.567, 59.529], 'محافظة الظاهرة': [23.226, 56.516],
  'محافظة الوسطى': [19.959, 56.276],
};

function linkedVenueId() {
  return /^\/venues\/([A-Za-z0-9_-]{1,80})$/.exec(window.location?.pathname || '')?.[1] || '';
}

function setVenueLink(venue) {
  window.history?.replaceState(null, '', `/venues/${encodeURIComponent(venue.id)}`);
  document.title = `${venue.name} — ${state.platformName}`;
}

function clearVenueLink() {
  if (!linkedVenueId()) return;
  window.history.replaceState(null, '', '/');
  document.title = appLanguage() === 'en' ? 'Ons — Venue Management Platform' : 'أنس — منصة لإدارة القاعات';
}

function openLinkedVenue(id) {
  const venue = state.data?.venues.find((item) => item.id === id);
  if (venue && state.user.role === 'customer') return openVenueDetails(venue);
  clearVenueLink();
  toast(state.user?.role === 'customer' ? 'هذه القاعة غير متاحة حاليًا.' : 'افتح رابط القاعة من حساب عميل أو كضيف.', true);
}

async function shareVenue(venue) {
  const url = `${window.location.origin}/venues/${encodeURIComponent(venue.id)}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: venue.name, url });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('نُسخ رابط القاعة.');
  } catch {
    window.prompt('انسخ رابط القاعة:', url);
  }
}

function venueShareMarkup(venue) {
  const url = `${window.location?.origin || ''}/venues/${encodeURIComponent(venue.id)}`;
  return `<div class="venue-share"><button class="button button-soft button-small" type="button" data-action="share-venue" data-id="${h(venue.id)}">مشاركة الرابط</button><a class="button button-soft button-small" href="https://wa.me/?text=${encodeURIComponent(`${venue.name}\n${url}`)}" target="_blank" rel="noopener noreferrer">واتساب</a></div>`;
}

function extraSearchFields(venues, filters) {
  const features = [...new Set(venues.flatMap((venue) => venue.features || []))].sort((a, b) => a.localeCompare(b, 'ar'));
  return `<label><span>عدد الضيوف</span><input type="number" id="guests-search" min="1" step="1" value="${h(filters.guests || '')}" placeholder="أي عدد" /></label>
    <label><span>المرافق</span><select id="feature-search"><option value="">كل المرافق</option>${features.map((feature) => `<option value="${h(feature)}" ${filters.feature === feature ? 'selected' : ''}>${h(feature)}</option>`).join('')}</select></label>
    <label><span>طريقة التأكيد</span><select id="instant-search"><option value="">كل القاعات</option><option value="1" ${filters.instant === '1' ? 'selected' : ''}>تأكيد فوري فقط</option></select></label>
    <label><span>التقييم</span><select id="rating-search"><option value="">كل التقييمات</option>${[4, 3].map((rating) => `<option value="${rating}" ${String(filters.minRating || '') === String(rating) ? 'selected' : ''}>${rating === 4 ? '٤ نجوم فأكثر' : '٣ نجوم فأكثر'}</option>`).join('')}</select></label>`;
}

function readExtraFilters() {
  const guests = document.getElementById('guests-search').value;
  if (guests !== '' && (!Number.isInteger(Number(guests)) || Number(guests) < 1)) throw new Error('أدخل عدد ضيوف صالحًا.');
  return { guests, feature: document.getElementById('feature-search').value, minRating: document.getElementById('rating-search').value, instant: document.getElementById('instant-search').value };
}

function matchesExtraFilters(venue, filters) {
  return (!filters.guests || venue.capacity >= Number(filters.guests))
    && (!filters.feature || (venue.features || []).includes(filters.feature))
    && (!filters.minRating || (venue.reviews > 0 && venue.rating >= Number(filters.minRating)))
    && (!filters.instant || Boolean(venue.instant_booking));
}

/** Groups venues by wilaya, or by governorate when the wilaya has no known centre. */
function venueMapGroups(venues) {
  const groups = new Map();
  for (const venue of venues) {
    const label = VENUE_CITY_CENTERS[venue.city] ? venue.city : venue.governorate;
    const center = VENUE_CITY_CENTERS[venue.city] || VENUE_GOVERNORATE_CENTERS[venue.governorate];
    if (!center) continue;
    if (!groups.has(label)) groups.set(label, { label, center, venues: [] });
    groups.get(label).venues.push(venue);
  }
  return [...groups.values()];
}

function mapPoint([latitude, longitude], zoom) {
  const size = 256 * (2 ** zoom);
  const sin = Math.sin(latitude * Math.PI / 180);
  return { x: (longitude + 180) / 360 * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}

function openVenueMap() {
  const active = state.data.venues.filter((venue) => venue.status === 'active');
  const venues = state.discoveryResultIds === null ? active : active.filter((venue) => state.discoveryResultIds.includes(venue.id));
  const groups = venueMapGroups(venues);
  if (!groups.length) return toast('لا توجد قاعات لعرضها على الخريطة.', true);
  openDialog({
    title: 'القاعات على الخريطة',
    eyebrow: 'مواقع تقريبية حسب الولاية',
    wide: true,
    body: `<p class="help-text">تظهر القاعات عند مركز الولاية. يظهر الموقع الدقيق بعد تأكيد الحجز.</p>
      <div class="venue-map-controls"><button class="button button-soft button-small" type="button" data-venues-zoom="1" aria-label="تكبير الخريطة">+</button><button class="button button-soft button-small" type="button" data-venues-zoom="-1" aria-label="تصغير الخريطة">−</button></div>
      <div class="venue-map venues-map" id="venues-map"><div class="venue-map-tiles" id="venues-map-tiles"></div><div id="venues-map-markers"></div></div>
      <small class="venue-map-attribution">الخريطة © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a></small>
      <div id="venues-map-list" aria-live="polite"><p class="help-text">اختر ولاية لعرض قاعاتها.</p></div>`,
    buttons: [{ label: 'إغلاق', action: 'close' }],
  });
  initializeVenuesMap(groups);
}

function initializeVenuesMap(groups) {
  const map = document.getElementById('venues-map');
  const tiles = document.getElementById('venues-map-tiles');
  const markers = document.getElementById('venues-map-markers');
  const { width, height } = map.getBoundingClientRect();
  // Start with the closest zoom that shows every group.
  let zoom = 11;
  let bounds;
  do {
    const points = groups.map((group) => mapPoint(group.center, zoom));
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    bounds = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    if (bounds.right - bounds.left <= width - 90 && bounds.bottom - bounds.top <= height - 70) break;
    zoom -= 1;
  } while (zoom > 4);
  let center = { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 };
  let drag = null;

  const draw = () => {
    const left = center.x - width / 2;
    const top = center.y - height / 2;
    const count = 2 ** zoom;
    tiles.replaceChildren();
    for (let y = Math.max(0, Math.floor(top / 256)); y <= Math.min(count - 1, Math.floor((top + height) / 256)); y += 1) {
      for (let x = Math.floor(left / 256); x <= Math.floor((left + width) / 256); x += 1) {
        const image = document.createElement('img');
        image.src = `https://tile.openstreetmap.org/${zoom}/${((x % count) + count) % count}/${y}.png`;
        image.alt = '';
        image.referrerPolicy = 'strict-origin-when-cross-origin';
        image.draggable = false;
        image.style.left = `${x * 256 - left}px`;
        image.style.top = `${y * 256 - top}px`;
        tiles.append(image);
      }
    }
    markers.innerHTML = groups.map((group, index) => {
      const point = mapPoint(group.center, zoom);
      return `<button type="button" class="venues-map-marker" data-venues-group="${index}" style="left:${point.x - left}px;top:${point.y - top}px">${h(group.label)} · ${number(group.venues.length)}</button>`;
    }).join('');
  };

  map.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button')) return;
    drag = { x: event.clientX, y: event.clientY, center };
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener('pointermove', (event) => {
    if (!drag) return;
    center = { x: drag.center.x - (event.clientX - drag.x), y: drag.center.y - (event.clientY - drag.y) };
    draw();
  });
  for (const name of ['pointerup', 'pointercancel']) map.addEventListener(name, () => { drag = null; });
  markers.addEventListener('click', (event) => {
    const marker = event.target.closest('[data-venues-group]');
    if (!marker) return;
    const group = groups[Number(marker.dataset.venuesGroup)];
    document.getElementById('venues-map-list').innerHTML = `<h3>${h(group.label)}</h3><div class="venue-similar-grid">${group.venues.map(venueSummaryCard).join('')}</div>`;
  });
  document.querySelectorAll('[data-venues-zoom]').forEach((button) => button.addEventListener('click', () => {
    const next = Math.max(4, Math.min(15, zoom + Number(button.dataset.venuesZoom)));
    const scale = 2 ** (next - zoom);
    center = { x: center.x * scale, y: center.y * scale };
    zoom = next;
    draw();
  }));
  draw();
}

function venueSummaryCard(item) {
  return `<button class="venue-similar-card" type="button" data-action="venue-details" data-id="${h(item.id)}">${item.image ? `<img src="${h(item.image)}" alt="" loading="lazy" />` : '<span class="venue-similar-placeholder">⌂</span>'}<span><strong>${h(item.name)}</strong><small>${h(item.city)} · ${h(item.type)}</small><b>${money(item.price, state.data.markets.find((market) => market.code === item.market_code)?.currency_code)}</b></span></button>`;
}

// ---------- facilities picker in the venue form ----------

const FACILITY_GROUP_LABELS = {
  spaces: 'القاعة والمساحات', amenities: 'الخدمات والمرافق العامة', access: 'الوصول والمواقف',
  tech: 'التجهيزات التقنية', comfort: 'الراحة والتكييف', hospitality: 'الضيافة والخدمات',
};

/**
 * The facilities checklist, grouped and searchable. An owner sees what the administration shows for the
 * venue type, plus anything the venue already has (marked when it is no longer offered); the admin sees all.
 * Names outside the catalog go in the "other facilities" box.
 */
function renderFacilityPicker(selected = []) {
  const catalog = state.data?.facilities || [];
  const known = new Set(catalog.map((item) => item.name));
  const chosen = new Set(selected);
  const others = selected.filter((name) => !known.has(name));
  const groups = Object.entries(FACILITY_GROUP_LABELS).map(([key, label]) => {
    const items = catalog.filter((item) => item.group === key);
    if (!items.length) return '';
    return `<details class="facility-group" data-facility-group${items.some((item) => chosen.has(item.name)) ? ' open' : ''}><summary>${h(label)} <small data-group-count></small></summary><div class="facility-options">${items.map((item) => `<label class="facility-option" data-facility-option data-active="${item.active}" data-kept="${chosen.has(item.name)}" data-types="${h(JSON.stringify(item.venue_types || []))}" data-search-text="${h(`${item.name} ${item.name_en || ''}`.toLocaleLowerCase())}"><input type="checkbox" name="facility" value="${h(item.name)}" ${chosen.has(item.name) ? 'checked' : ''} /><span>${h(item.name)}</span><small class="facility-note" data-facility-note hidden></small></label>`).join('')}</div></details>`;
  }).join('');
  return `<fieldset class="form-field full facility-picker" data-facility-picker><legend>المرافق والتجهيزات <small data-facility-count></small></legend>
    ${catalog.length ? `<input type="search" class="facility-search" data-facility-search placeholder="ابحث عن مرفق…" aria-label="ابحث عن مرفق" />${groups}` : ''}
    <label class="facility-other"><span>مرافق أخرى (اختياري، افصل بينها بفاصلة)</span><input name="features_other" value="${h(others.join('، '))}" /></label></fieldset>`;
}

/** Shows the facilities allowed for the chosen venue type, filters by the search box and keeps the counts current. */
function bindFacilityPicker(root, typeSelect) {
  const picker = root?.querySelector('[data-facility-picker]');
  if (!picker) return;
  const admin = state.user?.role === 'admin';
  const search = picker.querySelector('[data-facility-search]');
  const update = () => {
    const type = typeSelect?.value || '';
    const query = String(search?.value || '').trim().toLocaleLowerCase();
    picker.querySelectorAll('[data-facility-option]').forEach((option) => {
      const input = option.querySelector('input');
      const types = JSON.parse(option.dataset.types || '[]');
      const offered = option.dataset.active === 'true' && (!types.length || types.includes(type));
      const kept = option.dataset.kept === 'true';
      // A facility this type no longer offers is unticked, unless the venue already had it.
      if (!admin && !offered && !kept) input.checked = false;
      const note = option.querySelector('[data-facility-note]');
      const noteText = offered ? '' : admin ? (option.dataset.active === 'true' ? 'لنوع قاعة آخر' : 'مخفي عن الملاك') : 'لم يعد متاحًا للاختيار';
      note.textContent = noteText;
      note.hidden = !noteText;
      option.hidden = (!admin && !offered && !kept) || (query && !option.dataset.searchText.includes(query));
    });
    picker.querySelectorAll('[data-facility-group]').forEach((group) => {
      const options = [...group.querySelectorAll('[data-facility-option]')];
      group.hidden = options.every((option) => option.hidden);
      const count = options.filter((option) => option.querySelector('input').checked).length;
      group.querySelector('[data-group-count]').textContent = count ? `(${count})` : '';
      if (query && !group.hidden) group.open = true;
    });
    const total = picker.querySelectorAll('[data-facility-option] input:checked').length;
    picker.querySelector('[data-facility-count]').textContent = total ? `اخترت ${total}` : '';
  };
  picker.addEventListener('change', update);
  search?.addEventListener('input', update);
  typeSelect?.addEventListener('change', update);
  update();
}

/** The ticked facilities and the owner's own, as the venue's feature list. */
function readFacilityPicker(form) {
  const ticked = form.getAll('facility').map(String);
  const others = String(form.get('features_other') || '').split(/[,،]/).map((item) => item.trim()).filter(Boolean);
  return [...new Set([...ticked, ...others])];
}
