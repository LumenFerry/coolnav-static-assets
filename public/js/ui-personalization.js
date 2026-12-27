(function () {
  'use strict';

  var ICONS = {
    hub: '<path d="M5 7h14M5 12h14M5 17h14"/>'
  };
  var scheduled = false;
  var renderFrame = 0;
  var observer = null;
  var destroyed = false;
  var RELEVANT_SELECTOR = '.fixed-area,.page-shell,header,#cardsScroll,.activity-hall-toggle,.service-float-btn';

  function icon(name) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || ICONS.hub) + '</svg>';
  }

  function config() {
    return window.__NG_SITE_CONFIG__ || {};
  }

  function appearance() {
    return config().appearance || {};
  }

  function hubItems() {
    return Array.from(document.querySelectorAll('.activity-hall-toggle,.service-float-btn'));
  }

  function syncHubAccessibility(open) {
    var collapsed = window.matchMedia('(max-width: 768px)').matches && document.body.classList.contains('ng-floating-hub-enabled') && !open;
    hubItems().forEach(function (item) {
      if (collapsed) {
        item.setAttribute('inert', '');
        item.setAttribute('aria-hidden', 'true');
        item.setAttribute('tabindex', '-1');
      } else {
        item.removeAttribute('inert');
        item.removeAttribute('aria-hidden');
        item.removeAttribute('tabindex');
      }
    });
  }

  function toggleHub(force) {
    var next = typeof force === 'boolean' ? force : !document.body.classList.contains('ng-action-hub-open');
    var wasOpen = document.body.classList.contains('ng-action-hub-open');
    var hadHubFocus = hubItems().includes(document.activeElement);
    document.body.classList.toggle('ng-action-hub-open', next);
    var toggle = document.querySelector('.ng-action-hub-toggle');
    if (toggle) toggle.setAttribute('aria-expanded', String(next));
    syncHubAccessibility(next);
    window.requestAnimationFrame(function () {
      if (next) hubItems().find(function (item) { return !item.disabled && !item.hasAttribute('inert'); })?.focus({ preventScroll: true });
      else if (wasOpen && hadHubFocus) toggle?.focus({ preventScroll: true });
    });
  }

  function mountFloatingHub() {
    var enabled = appearance().floatingHubEnabled !== false;
    var toggle = document.querySelector('.ng-action-hub-toggle');
    var top = document.querySelector('.ng-scroll-top');
    if (top) top.remove();
    if (!enabled) {
      if (toggle) toggle.remove();
      document.body.classList.remove('ng-floating-hub-enabled', 'ng-action-hub-open');
      syncHubAccessibility(false);
      return;
    }
    if (!toggle) {
      toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'ng-action-hub-toggle';
      toggle.setAttribute('aria-label', '展开快捷入口');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.innerHTML = icon('hub');
      toggle.addEventListener('click', function () { toggleHub(); });
      document.body.appendChild(toggle);
    }
    document.body.classList.add('ng-floating-hub-enabled');
    syncHubAccessibility(document.body.classList.contains('ng-action-hub-open'));
  }

  function applyPageSystem() {
    var root = document.documentElement;
    root.dataset.cardDensity = appearance().cardDensity === 'compact' ? 'compact' : 'comfortable';
    var cards = document.getElementById('cardsScroll');
    if (cards) cards.classList.add('ng-page-content');
    var shell = document.querySelector('.page-shell');
    if (shell) shell.classList.add('ng-page-skeleton');
  }

  function render() {
    renderFrame = 0;
    scheduled = false;
    if (destroyed) return;
    mountFloatingHub();
    applyPageSystem();
  }

  function schedule() {
    if (destroyed || scheduled) return;
    scheduled = true;
    renderFrame = window.requestAnimationFrame(render);
  }

  function onDocumentClick(event) {
    if (document.body.classList.contains('ng-action-hub-open') && !event.target.closest('.ng-action-hub-toggle,.activity-hall-toggle,.service-float-btn')) toggleHub(false);
  }

  function onResize() {
    syncHubAccessibility(document.body.classList.contains('ng-action-hub-open'));
  }

  function onVisibility() {
    document.documentElement.classList.toggle('ng-page-inactive', document.hidden);
  }

  function nodeNeedsRender(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.matches('.ng-motion-header,.ng-action-hub-toggle')) return false;
    return node.matches(RELEVANT_SELECTOR) || Boolean(node.querySelector(RELEVANT_SELECTOR));
  }

  function onMutations(records) {
    var relevant = records.some(function (record) {
      return Array.from(record.addedNodes).some(nodeNeedsRender) || Array.from(record.removedNodes).some(nodeNeedsRender);
    });
    if (relevant) schedule();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    observer?.disconnect();
    observer = null;
    if (renderFrame) window.cancelAnimationFrame(renderFrame);
    renderFrame = 0;
    scheduled = false;
    document.removeEventListener('click', onDocumentClick);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('ng-ui-skin-change', schedule);
    window.removeEventListener('ng-site-config-applied', schedule);
    document.removeEventListener('visibilitychange', onVisibility);
  }

  function start() {
    if (observer) return;
    destroyed = false;
    document.addEventListener('click', onDocumentClick);
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('ng-ui-skin-change', schedule);
    window.addEventListener('ng-site-config-applied', schedule);
    document.addEventListener('visibilitychange', onVisibility);
    observer = new MutationObserver(onMutations);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    onVisibility();
    render();
  }

  window.addEventListener('pagehide', destroy);
  window.addEventListener('pageshow', function (event) { if (event.persisted) start(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}());
