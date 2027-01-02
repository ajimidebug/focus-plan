/* Keep the document bounded and the app navigation inside the visible viewport.
 * No touch interception, zoom restriction or replacement scrolling container. */
(function () {
  'use strict';
  if (!window.__MEMO_MODE) return;
  const nav = window.App?.framework ? document.querySelector('.app-bottom-nav') : document.getElementById('mobile-nav');
  if (!nav) return;
  const header = window.App?.framework ? document.querySelector('.app-topbar') : null;
  let frame = 0;
  const viewport = window.visualViewport;
  function layout() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      // At zoom > 1 the browser owns panning; don't counteract accessibility zoom.
      const normalScale = !viewport || Math.abs(viewport.scale - 1) < .01;
      const inset = normalScale && viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      nav.style.setProperty('--nav-inset', inset + 'px');
      document.documentElement.style.setProperty('--app-visible-height', (normalScale && viewport ? viewport.height : window.innerHeight) + 'px');
      document.documentElement.style.setProperty('--app-visible-top', (normalScale && viewport ? viewport.offsetTop : 0) + 'px');
      const height = nav.getBoundingClientRect().height;
      document.body.style.setProperty('--app-nav-room', height + inset + 16 + 'px');
      // Repair stale horizontal offsets after a resize / an old version update.
      // Local component scrollers are intentionally unaffected.
      if (normalScale && window.scrollX !== 0) window.scrollTo({ left: 0, top: window.scrollY, behavior: 'instant' });
    });
  }
  viewport?.addEventListener('resize', layout, { passive: true });
  viewport?.addEventListener('scroll', layout, { passive: true });
  window.addEventListener('resize', layout, { passive: true });
  window.addEventListener('pageshow', layout, { passive: true });
  // Header reflows only affect the wide record panel. They must not refresh
  // the navigation or keyboard viewport state during a dialog transition.
  function measureHeader() {
    if (header) document.body.style.setProperty('--wide-header-height', Math.ceil(header.getBoundingClientRect().height) + 'px');
  }
  if (header) {
    measureHeader();
    if (window.ResizeObserver) new ResizeObserver(measureHeader).observe(header);
    else window.addEventListener('resize', measureHeader, { passive: true });
  }
  if (window.ResizeObserver) new ResizeObserver(layout).observe(nav);
  layout();
})();
