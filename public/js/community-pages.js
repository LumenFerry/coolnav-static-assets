(() => {
  'use strict';
  if (!document.body.classList.contains('ng-community-page')) return;
  const shell = window.NGAppShell || Object.freeze({
    siteAwareHref: path => path,
    symbolIcon: () => '',
    refreshSymbols: () => {}
  });
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const number = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString('zh-CN') : '—';
  const pages = [
    ['/rank/', '战神榜', 'trial'], ['/daily-lottery/', '每日彩票', 'lottery'],
    ['/service-center/', '我的', 'overview'], ['/service/', '客服', 'service']
  ];
  const path = location.pathname.replace(/\/index\.html$/, '/').replace(/\/?$/, '/');
  document.querySelectorAll('[data-community-nav]').forEach(nav => {
    nav.innerHTML = pages.map(([href, label, icon]) => `<a href="${esc(shell.siteAwareHref(href))}"${path === href ? ' aria-current="page"' : ''}><span class="ng-community-icon" aria-hidden="true" data-community-icon="${icon}"></span><span>${label}</span></a>`).join('');
  });
  function refreshIcons() {
    document.querySelectorAll('[data-community-icon]').forEach(node => { node.innerHTML = shell.symbolIcon(node.dataset.communityIcon); });
    shell.refreshSymbols(document);
  }
  document.querySelectorAll('[data-community-link]').forEach(link => { link.href = shell.siteAwareHref(link.getAttribute('href')); });
  refreshIcons();
  window.addEventListener('ng-ui-skin-change', refreshIcons);
  window.addEventListener('ng-theme-change', refreshIcons);

  async function request(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const { headers, signal, ...rest } = options;
    const requestHeaders = { Accept: 'application/json', ...(rest.body ? { 'Content-Type': 'application/json' } : {}), ...headers };
    const authorization = String(requestHeaders.Authorization || requestHeaders.authorization || '');
    const authToken = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const response = await fetch(((window.__NAV_CONFIG__ || {}).API_BASE_URL || '/api') + path, {
        ...rest, headers: requestHeaders, signal: controller.signal
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data === null) {
        if (response.status === 401 && authToken) window.NGMember?.expireSession?.(authToken);
        const message = typeof data?.message === 'string' ? data.message : '内容暂时无法加载，请稍后重试';
        const error = new Error(response.status === 401 ? '登录已失效，请重新登录' : message);
        error.status = response.status;
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('连接超时，请检查网络后重试');
      throw error;
    } finally { clearTimeout(timeout); signal?.removeEventListener?.('abort', onAbort); }
  }
  function state(root, kind, title, message, retry) {
    root.hidden = false;
    root.setAttribute('aria-busy', String(kind === 'loading'));
    root.dataset.ngLoadState = kind;
    root.innerHTML = `<div class="ng-community-state ng-community-state--${esc(kind)}" role="status">${kind === 'loading' ? '' : `<span class="ng-community-icon" aria-hidden="true">${shell.symbolIcon(kind === 'error' ? 'retry' : 'overview')}</span>`}<strong>${esc(title)}</strong><p>${esc(message)}</p>${retry ? '<button type="button" class="ng-community-button">重新加载</button>' : ''}</div>`;
    if (retry) root.querySelector('button').addEventListener('click', retry, { once: true });
    shell.refreshSymbols(root);
  }
  window.NGCommunity = Object.freeze({ esc, number, request, state });
})();
