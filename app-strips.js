'use strict';

// The home page venue strips: they slide on by themselves, pause while the visitor uses them,
// and have arrows, dots and a "view all" button. The markup comes from renderCustomerVenueSection.
(() => {
  const AUTO_MS = 4500;
  const PAUSE_MS = 8000;
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const touched = new WeakMap();

  const isRtl = (strip) => getComputedStyle(strip).direction === 'rtl';
  const stepOf = (strip) => {
    const card = strip.firstElementChild;
    if (!card) return strip.clientWidth;
    return card.getBoundingClientRect().width + (parseFloat(getComputedStyle(strip).columnGap) || 14);
  };
  // In right-to-left pages scrollLeft runs from 0 down to a negative number, so use its size.
  const position = (strip) => Math.abs(strip.scrollLeft);
  const atEnd = (strip) => position(strip) + strip.clientWidth >= strip.scrollWidth - 4;
  const atStart = (strip) => position(strip) <= 4;

  function move(strip, direction) {
    const sign = isRtl(strip) ? -1 : 1;
    if (direction > 0 && atEnd(strip)) return strip.scrollTo({ left: 0, behavior: 'smooth' });
    if (direction < 0 && atStart(strip)) return strip.scrollTo({ left: sign * strip.scrollWidth, behavior: 'smooth' });
    strip.scrollBy({ left: direction * sign * stepOf(strip), behavior: 'smooth' });
  }

  function updateDots(strip) {
    const dots = strip.closest('[data-strip-section]')?.querySelectorAll('.strip-dots span') || [];
    if (!dots.length) return;
    const index = atEnd(strip) ? dots.length - 1 : Math.round(position(strip) / stepOf(strip));
    dots.forEach((dot, dotIndex) => dot.classList.toggle('active', dotIndex === Math.min(index, dots.length - 1)));
  }

  const stripIn = (target) => target?.closest?.('[data-strip-section]')?.querySelector('[data-strip]');

  document.addEventListener('scroll', (event) => {
    if (event.target instanceof Element && event.target.matches('[data-strip]')) updateDots(event.target);
  }, true);

  const pause = (event) => {
    const strip = stripIn(event.target);
    if (strip) touched.set(strip, Date.now());
  };
  for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) document.addEventListener(type, pause, { passive: true, capture: true });

  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-strip-move], [data-strip-toggle]');
    if (!button) return;
    const section = button.closest('[data-strip-section]');
    const strip = section?.querySelector('[data-strip]');
    if (!strip) return;
    if (button.dataset.stripMove) {
      move(strip, button.dataset.stripMove === 'next' ? 1 : -1);
      return;
    }
    const open = section.classList.toggle('expanded');
    button.textContent = open ? 'عرض أقل' : 'عرض الكل';
    button.setAttribute('aria-expanded', String(open));
    if (!open) section.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    queueFits();
  });

  // Arrows and dots only when the venues do not all fit; checked after each render and resize.
  let queued = false;
  const markFits = () => {
    queued = false;
    document.querySelectorAll('[data-strip]').forEach((strip) => {
      // A strip that is not laid out yet (hidden page, splash screen) has no width to judge by.
      if (!strip.clientWidth) return;
      strip.closest('[data-strip-section]')?.classList.toggle('fits', strip.scrollWidth <= strip.clientWidth + 4);
    });
  };
  const queueFits = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(markFits);
  };
  new MutationObserver(queueFits).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', queueFits);
  setInterval(markFits, 1000);

  setInterval(() => {
    if (document.hidden || reduceMotion?.matches) return;
    document.querySelectorAll('[data-strip]').forEach((strip) => {
      const section = strip.closest('[data-strip-section]');
      if (!section || section.classList.contains('expanded') || strip.scrollWidth <= strip.clientWidth + 4) return;
      if (Date.now() - (touched.get(strip) || 0) < PAUSE_MS || section.matches(':hover, :focus-within')) return;
      const box = strip.getBoundingClientRect();
      if (box.bottom < 0 || box.top > window.innerHeight) return;
      move(strip, 1);
    });
  }, AUTO_MS);
})();
