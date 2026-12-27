(function () {
  'use strict';
  if (window.NGFleetObservation || /^\/(?:control-center|site-admin|member-admin)(?:\/|$)/.test(location.pathname)) return;
  window.NGFleetObservation = true;
  var observers = [], metrics = {}, errorType = null, reports = 0, stopped = false;
  var site = window.__NG_SITE_CONFIG__ || {}, enabled = site.observability && site.observability.enabled === true;
  var interactions = new Map(), interactionOverflow = false, interactionStart = Number(performance.interactionCount || 0);
  var cls = { max: 0, current: 0, start: 0, last: 0 };
  function observe(type, callback, extra) {
    if (!window.PerformanceObserver || !PerformanceObserver.supportedEntryTypes || !PerformanceObserver.supportedEntryTypes.includes(type)) return;
    try { var observer = new PerformanceObserver(callback); observer.observe(Object.assign({ type: type, buffered: true }, extra || {})); observers.push(observer); } catch (_) {}
  }
  observe('largest-contentful-paint', function (list) { list.getEntries().forEach(function (entry) { metrics.lcp = Math.min(120000, entry.startTime); }); });
  observe('layout-shift', function (list) { list.getEntries().forEach(function (entry) {
    if (entry.hadRecentInput) return;
    if (entry.startTime - cls.last > 1000 || entry.startTime - cls.start > 5000) { cls.current = 0; cls.start = entry.startTime; }
    cls.current += entry.value; cls.last = entry.startTime; cls.max = Math.max(cls.max, cls.current); metrics.cls = Math.min(10, cls.max);
  }); });
  observe('event', function (list) { list.getEntries().forEach(function (entry) {
    if (!entry.interactionId || interactionOverflow) return;
    if (!interactions.has(entry.interactionId) && interactions.size >= 500) { interactionOverflow = true; interactions.clear(); return; }
    interactions.set(entry.interactionId, Math.max(interactions.get(entry.interactionId) || 0, entry.duration));
  }); }, { durationThreshold: 40 });
  function route() {
    var path = location.pathname;
    var section = path === '/home/' ? new URLSearchParams(location.search).get('section') : '';
    if (section === 'movies' || section === 'adult') return section;
    if (path === '/home/' || path === '/') return 'home';
    var names = { '/discover/': 'discover', '/my/': 'my', '/notice/': 'notice', '/service-center/': 'service', '/lottery/': 'lottery', '/trial/': 'trial', '/stage/': 'stage', '/activity/': 'activity' };
    return names[path] || 'other';
  }
  function captureError(event) {
    if (reports >= 2 || errorType) return;
    // No message, stack, filename, resource URL, form values or identifiers.
    errorType = event.type === 'unhandledrejection' ? 'UNHANDLED_REJECTION' : event.target && event.target !== window ? 'RESOURCE_ERROR' : 'JS_ERROR';
  }
  window.addEventListener('error', captureError, true);
  window.addEventListener('unhandledrejection', captureError);
  function report() {
    if (!enabled || stopped || reports >= 2) return;
    var navigation = performance.getEntriesByType('navigation')[0];
    if (navigation) {
      metrics.ttfb = Math.max(0, Math.min(120000, navigation.responseStart - navigation.startTime));
      if (navigation.loadEventEnd > 0) metrics.load = Math.max(0, Math.min(120000, navigation.loadEventEnd - navigation.startTime));
    }
    if (!interactionOverflow && interactions.size) {
      var durations = Array.from(interactions.values()).sort(function (left, right) { return right - left; });
      var count = Number(performance.interactionCount || 0) - interactionStart || interactions.size;
      metrics.inp = Math.min(120000, durations[Math.min(durations.length - 1, Math.floor(count / 50))]);
    }
    var payload = { route: route(), theme: document.documentElement.dataset.uiTheme || 'original', mode: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      device: innerWidth <= 650 ? 'mobile' : innerWidth <= 1024 ? 'tablet' : 'desktop', metrics: Object.assign({}, metrics), error: errorType };
    reports += 1; errorType = null;
    fetch('/api/public/fleet-observation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), keepalive: true,
      credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error' }).catch(function () { /* Optional telemetry never retries or blocks the page. */ });
  }
  function stop() { stopped = true; observers.forEach(function (observer) { observer.disconnect(); }); window.removeEventListener('error', captureError, true); window.removeEventListener('unhandledrejection', captureError); }
  var timer = setTimeout(report, 10_000);
  window.addEventListener('ng-site-config-applied', function (event) { enabled = event.detail && event.detail.site && event.detail.site.observability && event.detail.site.observability.enabled === true; if (!enabled) { clearTimeout(timer); stop(); } });
  document.addEventListener('visibilitychange', function () { if (document.hidden) report(); });
  window.addEventListener('pagehide', function () { clearTimeout(timer); report(); stop(); }, { once: true });
})();
