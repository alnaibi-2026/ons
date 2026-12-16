// Map used by owners to set a venue's exact location. Loaded before app.js and uses its helpers.

function venueLocationPickerMarkup(venue, idPrefix = 'venue', registration = false) {
  const id = (name) => `${idPrefix}-${name}`;
  const coordinates = registration
    ? `<input id="${id('latitude')}" name="latitude" type="hidden" value="${h(venue?.latitude ?? '')}" /><input id="${id('longitude')}" name="longitude" type="hidden" value="${h(venue?.longitude ?? '')}" /><input id="${id('map-url')}" name="map_url" type="hidden" value="" /><p class="venue-location-status" id="${id('location-status')}" role="status">حرّك الخريطة وحدد موقع القاعة بالضغط على النقطة المطلوبة.</p>`
    : `<div class="venue-coordinates"><label class="form-field"><span>خط العرض</span><input id="${id('latitude')}" name="latitude" type="number" step="any" min="-90" max="90" value="${h(venue?.latitude ?? '')}" placeholder="اختر الموقع من الخريطة" /></label><label class="form-field"><span>خط الطول</span><input id="${id('longitude')}" name="longitude" type="number" step="any" min="-180" max="180" value="${h(venue?.longitude ?? '')}" placeholder="اختر الموقع من الخريطة" /></label></div>`;
  const instructions = registration
    ? 'اضغط على الخريطة لتحديد موقع القاعة بدقة، أو اسحب الخريطة حتى تصبح العلامة فوق موقعها.'
    : 'اضغط على الموقع أو اسحب الخريطة لوضع العلامة، أو أدخل الإحداثيات يدويًا.';
  return `<section class="venue-location-picker full form-field${registration ? ' owner-registration-map' : ''}"><div class="venue-map-heading"><div><strong>موقع القاعة على الخريطة</strong><small>${instructions}</small></div></div><div class="venue-map-controls"><button class="button button-soft button-small" type="button" data-map-zoom="1" aria-label="تكبير الخريطة">+</button><button class="button button-soft button-small" type="button" data-map-zoom="-1" aria-label="تصغير الخريطة">−</button></div><div class="venue-map" id="${id('location-map')}" role="application" aria-label="اختيار موقع القاعة على خريطة مفتوحة"><div class="venue-map-tiles" id="${id('map-tiles')}"></div><span class="venue-map-pin" aria-hidden="true">⌖</span></div>${coordinates}<small class="venue-map-attribution">الخريطة © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a></small></section>`;
}

function initializeVenueMapPicker(venue, idPrefix = 'venue', registration = false) {
  const id = (name) => `${idPrefix}-${name}`;
  const map = document.getElementById(id('location-map'));
  const tiles = document.getElementById(id('map-tiles'));
  const latitudeField = document.getElementById(id('latitude'));
  const longitudeField = document.getElementById(id('longitude'));
  if (!map || !tiles || !latitudeField || !longitudeField) return;
  if (map.dataset.initialized === 'true') return;
  map.dataset.initialized = 'true';

  const cityCenters = VENUE_CITY_CENTERS;
  const governorateCenters = VENUE_GOVERNORATE_CENTERS;
  let zoom = 13;
  const cityField = document.getElementById(`${idPrefix}-city`);
  const governorateField = document.getElementById(`${idPrefix}-governorate`);
  const locationStatus = registration ? document.getElementById(id('location-status')) : null;
  const mapUrlField = registration ? document.getElementById(id('map-url')) : null;
  const locationCenter = () => cityCenters[cityField?.value]
    || governorateCenters[governorateField?.value]
    || cityCenters['مسقط'];
  let hasSelection = Boolean(latitudeField.value && longitudeField.value);
  let center = venue?.latitude !== null && venue?.latitude !== undefined
    && venue?.longitude !== null && venue?.longitude !== undefined
    ? [venue.latitude, venue.longitude]
    : (cityCenters[venue?.city || cityField?.value] || locationCenter());
  let pointerStart = null;
  const clampLatitude = (value) => Math.max(-85.05112878, Math.min(85.05112878, value));
  const project = ([latitude, longitude]) => {
    const worldSize = 256 * (2 ** zoom);
    const sin = Math.sin(clampLatitude(latitude) * Math.PI / 180);
    return {
      x: (longitude + 180) / 360 * worldSize,
      y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * worldSize,
    };
  };
  const unproject = ({ x, y }) => {
    const worldSize = 256 * (2 ** zoom);
    const longitude = x / worldSize * 360 - 180;
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / worldSize))) * 180 / Math.PI;
    return [clampLatitude(latitude), longitude];
  };
  const chooseLocation = (coordinates) => {
    center = coordinates;
    latitudeField.value = coordinates[0].toFixed(6);
    longitudeField.value = coordinates[1].toFixed(6);
    hasSelection = true;
    if (registration) {
      const [latitude, longitude] = [latitudeField.value, longitudeField.value];
      mapUrlField.value = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
      locationStatus.textContent = `تم تحديد الموقع: ${latitude}, ${longitude}`;
      locationStatus.classList.add('selected');
    }
    renderTiles();
  };
  const syncCoordinates = () => {
    if (!latitudeField.value || !longitudeField.value) return;
    const latitude = Number(latitudeField.value);
    const longitude = Number(longitudeField.value);
    if (Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
      && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180) {
      center = [latitude, longitude];
      renderTiles();
    }
  };
  const renderTiles = () => {
    const { width, height } = map.getBoundingClientRect();
    if (!width || !height) return;
    const centerPixel = project(center);
    const left = centerPixel.x - width / 2;
    const top = centerPixel.y - height / 2;
    const firstX = Math.floor(left / 256);
    const lastX = Math.floor((left + width) / 256);
    const firstY = Math.max(0, Math.floor(top / 256));
    const lastY = Math.min((2 ** zoom) - 1, Math.floor((top + height) / 256));
    tiles.replaceChildren();
    for (let tileY = firstY; tileY <= lastY; tileY += 1) {
      for (let tileX = firstX; tileX <= lastX; tileX += 1) {
        const wrappedX = ((tileX % (2 ** zoom)) + (2 ** zoom)) % (2 ** zoom);
        const image = document.createElement('img');
        image.src = `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${tileY}.png`;
        image.alt = '';
        image.width = 256;
        image.height = 256;
        image.referrerPolicy = 'strict-origin-when-cross-origin';
        image.draggable = false;
        image.style.left = `${tileX * 256 - left}px`;
        image.style.top = `${tileY * 256 - top}px`;
        tiles.append(image);
      }
    }
  };

  map.addEventListener('pointerdown', (event) => {
    pointerStart = { x: event.clientX, y: event.clientY, center: project(center), moved: false };
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener('pointermove', (event) => {
    if (!pointerStart) return;
    const deltaX = event.clientX - pointerStart.x;
    const deltaY = event.clientY - pointerStart.y;
    if (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3) pointerStart.moved = true;
    if (pointerStart.moved) {
      tiles.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
      map.querySelector('.venue-map-pin').style.translate = `${-deltaX}px ${-deltaY}px`;
    }
  });
  map.addEventListener('pointerup', (event) => {
    if (!pointerStart) return;
    const deltaX = event.clientX - pointerStart.x;
    const deltaY = event.clientY - pointerStart.y;
    const { width, height, left, top } = map.getBoundingClientRect();
    const point = pointerStart.moved
      ? { x: pointerStart.center.x - deltaX, y: pointerStart.center.y - deltaY }
      : { x: pointerStart.center.x + event.clientX - left - width / 2, y: pointerStart.center.y + event.clientY - top - height / 2 };
    pointerStart = null;
    tiles.style.transform = '';
    map.querySelector('.venue-map-pin').style.translate = '';
    chooseLocation(unproject(point));
  });
  map.addEventListener('pointercancel', () => {
    pointerStart = null;
    tiles.style.transform = '';
    map.querySelector('.venue-map-pin').style.translate = '';
  });
  latitudeField.addEventListener('input', syncCoordinates);
  longitudeField.addEventListener('input', syncCoordinates);
  if (registration && cityField) {
    cityField.addEventListener('change', () => {
      if (hasSelection) return;
      center = locationCenter();
      renderTiles();
    });
  }
  if (registration && governorateField) {
    governorateField.addEventListener('change', () => {
      if (hasSelection) return;
      center = locationCenter();
      renderTiles();
    });
  }
  map.parentElement.querySelectorAll('[data-map-zoom]').forEach((button) => {
    button.addEventListener('click', () => {
      zoom = Math.max(3, Math.min(18, zoom + Number(button.dataset.mapZoom)));
      renderTiles();
    });
  });
  renderTiles();
  window.addEventListener('resize', renderTiles, { once: true });
}
