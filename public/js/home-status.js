(() => {
  'use strict';
  document.addEventListener('ng-home-load-error', () => {
    let status = document.getElementById('ng-home-load-status');
    if (!status) {
      status = document.createElement('section');
      status.id = 'ng-home-load-status';
      status.className = 'ng-shell-status';
      status.setAttribute('role', 'alert');
      const message = document.createElement('span');
      message.textContent = '首页数据暂时无法加载，请检查网络后重试。';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = '重新加载';
      retry.addEventListener('click', () => { retry.disabled = true; location.reload(); });
      status.append(message, retry);
      document.body.append(status);
    }
  });

  // This watchdog adds no requests. The normal config fetch and its retries
  // still own the data; only the recommendation area gets an inline fallback.
  const app = document.getElementById('app');
  if (!app) return;
  let fallback, loading, observer, frame = 0, timer = 0;
  let originalDisplay = '', originalPriority = '';

  function clearFallback() {
    fallback?.remove();
    fallback = null;
    if (loading?.style.getPropertyValue('display') === 'none' &&
        loading.style.getPropertyPriority('display') === 'important') {
      if (originalDisplay) loading.style.setProperty('display', originalDisplay, originalPriority);
      else loading.style.removeProperty('display');
    }
    loading = null;
  }

  function check() {
    frame = 0;
    const heading = app.querySelector('#cardsScroll .pk16-category-title');
    const area = heading?.parentElement;
    if (!area || !/^推荐平台(?:\s*\/\s*品质保障)?$/.test(heading.textContent.trim())) {
      clearFallback();
      return;
    }
    const grid = area.querySelector(':scope > .card-grid');
    // An authoritative empty result is not a failure. The bridge uses the same
    // stamped grid for a configured list, including sites with no enabled items.
    if (grid?.hasAttribute('data-ng-platforms') && grid.childElementCount > 0) {
      clearFallback();
      observer?.disconnect();
      observer = null;
      return;
    }
    if (!fallback || fallback.parentElement !== area) {
      clearFallback();
      fallback = document.createElement('div');
      fallback.className = 'empty ng-recommendation-unavailable';
      const text = document.createElement('span');
      text.setAttribute('role', 'status');
      text.textContent = '推荐内容暂时无法加载。';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = '重试';
      retry.setAttribute('aria-label', '重新加载推荐内容');
      retry.style.minHeight = '44px';
      retry.style.marginInlineStart = '0.75em';
      retry.style.paddingInline = '0.75em';
      retry.addEventListener('click', () => { retry.disabled = true; location.reload(); }, { once: true });
      fallback.append(text, retry);
      // Keep the framework-owned loading element and grid in place. A late
      // response can still complete the ordinary render without a reload.
      heading.after(fallback);
    }
    const pending = area.querySelector(':scope > .ng-home-loading-state');
    if (pending && pending !== loading) {
      loading = pending;
      originalDisplay = loading.style.getPropertyValue('display');
      originalPriority = loading.style.getPropertyPriority('display');
      loading.style.setProperty('display', 'none', 'important');
    }
  }

  function startWatchdog() {
    timer = window.setTimeout(() => {
      timer = 0;
      observer = new MutationObserver(() => {
        if (!frame) frame = window.requestAnimationFrame(check);
      });
      observer.observe(app, { childList: true, subtree: true });
      check();
    }, 10000);
  }

  startWatchdog();
  window.addEventListener('pagehide', () => {
    window.clearTimeout(timer);
    window.cancelAnimationFrame(frame);
    frame = 0;
    observer?.disconnect();
    observer = null;
    clearFallback();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) startWatchdog();
  });
})();
