(() => {
  'use strict';
  const siteName = document.querySelector('[data-error-site-name]');
  document.querySelector('[data-error-back]')?.addEventListener('click', () => history.length > 1 ? history.back() : location.assign('/home/'));

  fetch('/api/public/site-config', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then((response) => response.ok ? response.json() : null)
    .then((site) => {
      if (!site) return;
      window.__NG_SITE_CONFIG__ = site;
      const name = String(site.name || site.content?.siteName || '官方导航站').trim();
      if (siteName) siteName.textContent = name;
      document.title = `页面不存在｜${name}`;
      window.dispatchEvent(new CustomEvent('ng-site-config-applied', { detail: { site } }));
    })
    .catch(() => { /* The recovery page remains usable when the API is unavailable. */ });
})();
