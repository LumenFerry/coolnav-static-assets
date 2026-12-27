(() => {
  'use strict';
  if (window.__NG_UI_ACCESSIBILITY__) return;
  window.__NG_UI_ACCESSIBILITY__ = true;
  let sequence = 0;
  const passwords = new WeakSet();
  const errors = new WeakMap();
  const messageId = () => {
    let id;
    do { id = 'ui-field-' + (++sequence); } while (document.getElementById(id));
    return id;
  };
  function describe(field, node) {
    const ids = new Set((field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    ids.add(node.id); field.setAttribute('aria-describedby', [...ids].join(' '));
  }
  function enhancePassword(input) {
    if (passwords.has(input) || input.hidden || input.closest('[data-password-control]')) return;
    passwords.add(input);
    const wrapper = document.createElement('span');
    wrapper.className = 'ui-password-field'; wrapper.dataset.passwordControl = '';
    input.before(wrapper); wrapper.append(input);
    const toggle = document.createElement('button');
    toggle.type = 'button'; toggle.className = 'ui-password-toggle';
    toggle.setAttribute('aria-label', '显示密码'); toggle.setAttribute('aria-pressed', 'false');
    toggle.title = '显示密码';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true'); icon.setAttribute('focusable', 'false');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const eye = 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z';
    const eyeOff = 'M3 3l18 18 M10.6 10.6a2 2 0 0 0 2.8 2.8 M9.9 5.2A11 11 0 0 1 12 5c6.5 0 10 7 10 7a18 18 0 0 1-3.1 3.8 M6.4 6.4A21 21 0 0 0 2 12s3.5 7 10 7a12 12 0 0 0 5.6-1.4';
    path.setAttribute('d', eye); icon.append(path); toggle.append(icon);
    wrapper.append(toggle);
    const hint = document.createElement('span'); hint.className = 'ui-password-hint'; hint.id = messageId(); hint.hidden = true;
    wrapper.after(hint); describe(input, hint);
    toggle.addEventListener('click', () => {
      const { selectionStart, selectionEnd, selectionDirection } = input;
      const show = input.type === 'password'; input.type = show ? 'text' : 'password';
      path.setAttribute('d', show ? eyeOff : eye);
      toggle.title = show ? '隐藏密码' : '显示密码'; toggle.setAttribute('aria-label', toggle.title); toggle.setAttribute('aria-pressed', String(show));
      input.focus({ preventScroll:true });
      if (selectionStart !== null && selectionEnd !== null) input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    });
    let caps = false;
    function update(event) {
      if (event?.getModifierState) caps = event.getModifierState('CapsLock');
      const parts = [];
      if (caps) parts.push('大写锁定已开启');
      if (input.autocomplete === 'new-password' && input.value) {
        const classes = [/[a-z]/,/[A-Z]/,/\d/,/[^\w]/].filter(re=>re.test(input.value)).length;
        parts.push('密码强度：' + (input.value.length >= 12 && classes >= 3 ? '强' : input.value.length >= 8 && classes >= 2 ? '中' : '弱') + '（最终要求以服务器校验为准）');
      }
      hint.textContent = parts.join(' · '); hint.hidden = !parts.length;
    }
    input.addEventListener('keyup', update); input.addEventListener('input', update);
    input.addEventListener('blur', () => { caps = false; update(); });
  }
  function scan(root) {
    if (!(root instanceof Element) && root !== document) return;
    if (root instanceof HTMLInputElement && root.type === 'password') enhancePassword(root);
    root.querySelectorAll?.('input[type="password"]').forEach(enhancePassword);
    const fields = [...root.querySelectorAll('.field')];
    const owner = root.closest?.('.field');
    if (owner) fields.push(owner);
    fields.forEach(container => {
      const labels = [...container.children].filter(node => node.tagName === 'LABEL' && !node.hasAttribute('for'));
      const controls = [...container.querySelectorAll('input:not([type="hidden"]),select,textarea')].filter(node => node.closest('.field') === container);
      if (labels.length !== 1 || controls.length !== 1) return;
      const field = controls[0], label = labels[0];
      if (label.contains(field) || field.labels?.length || field.hasAttribute('aria-label') || field.hasAttribute('aria-labelledby')) return;
      if (!field.id) field.id = messageId();
      label.htmlFor = field.id;
    });
  }
  document.addEventListener('invalid', event => {
    const field = event.target;
    if (!field.matches?.('input,select,textarea') || !field.validationMessage) return;
    let message = errors.get(field);
    if (!message) {
      message = document.createElement('span'); message.className = 'ui-field-message'; message.id = messageId();
      (field.closest('.ui-password-field') || field).after(message); errors.set(field, message); describe(field, message);
    }
    message.textContent = field.validationMessage; message.hidden = false; field.setAttribute('aria-invalid', 'true');
  }, true);
  function clearValidError(event) {
    const field = event.target, message = errors.get(field);
    if (message && field.validity.valid) { message.hidden = true; field.removeAttribute('aria-invalid'); }
  }
  document.addEventListener('input', clearValidError);
  document.addEventListener('change', clearValidError);
  document.addEventListener('reset', event => {
    window.setTimeout(() => {
      if (event.defaultPrevented) return;
      event.target.querySelectorAll('input,select,textarea').forEach(field => {
        const message = errors.get(field);
        if (message) { message.hidden = true; field.removeAttribute('aria-invalid'); }
      });
    });
  });
  function mountNetworkStatus() {
    if (typeof window.fetch !== 'function' || typeof AbortController !== 'function') return;
    const banner = document.createElement('div'); banner.className = 'ui-network-status'; banner.setAttribute('role','status'); banner.hidden = true;
    const label = document.createElement('span'); label.textContent = '暂时连不上本站。如有未提交内容，请保留当前页面。';
    const close = document.createElement('button'); close.type = 'button'; close.textContent = '收起'; close.setAttribute('aria-label','收起网络提示');
    banner.append(label,close); document.body.append(banner);
    let active = true, dismissed = false, delay = null, pending = null, nextCheck = 0;
    function cancelCheck() {
      if (delay !== null) window.clearTimeout(delay);
      delay = null;
      if (!pending) return;
      const { controller, timeout } = pending;
      pending = null;
      window.clearTimeout(timeout);
      controller.abort();
    }
    function sync() {
      if (!active) return;
      if (navigator.onLine !== false) {
        cancelCheck(); dismissed = false; nextCheck = 0; banner.hidden = true;
        return;
      }
      // The browser's offline signal is a hint, not a verdict. Filter brief
      // network switches, then use an existing read-only same-site endpoint.
      if (dismissed || document.hidden || pending || delay !== null || performance.now() < nextCheck) return;
      delay = window.setTimeout(probe, 700);
    }
    function probe() {
      delay = null;
      if (!active || dismissed || document.hidden || navigator.onLine !== false) return;
      const controller = new AbortController(), check = { controller, timeout: null };
      pending = check;
      const finish = reachable => {
        if (pending !== check) return; // Ignore a result from before a network or page change.
        pending = null; window.clearTimeout(check.timeout);
        nextCheck = performance.now() + 12000;
        if (!active || dismissed || navigator.onLine !== false) return;
        banner.hidden = reachable;
      };
      check.timeout = window.setTimeout(() => { finish(false); controller.abort(); }, 3200);
      try {
        // An HTTP error still means the site answered. Do not describe it as
        // being offline or interfere with the page's own request error UI.
        window.fetch('/api/public/auth-clock', {
          method:'GET', mode:'same-origin', cache:'no-store', credentials:'omit',
          redirect:'manual', referrerPolicy:'no-referrer', signal:controller.signal,
        }).then(response => finish(response.type !== 'error'), () => finish(false));
      } catch { finish(false); }
    }
    close.addEventListener('click', () => { dismissed = true; banner.hidden = true; cancelCheck(); });
    window.addEventListener('offline',sync); window.addEventListener('online',sync);
    window.addEventListener('pagehide',() => { active = false; cancelCheck(); });
    window.addEventListener('pageshow',() => { active = true; sync(); });
    document.addEventListener('visibilitychange',() => { if (!document.hidden) sync(); });
    sync();
  }
  function mount() {
    let viewportFrame = 0;
    const syncViewport = () => {
      cancelAnimationFrame(viewportFrame);
      viewportFrame = requestAnimationFrame(() => document.documentElement.style.setProperty('--ui-viewport-height', (window.visualViewport?.height || innerHeight) + 'px'));
    };
    window.visualViewport?.addEventListener('resize',syncViewport); window.addEventListener('resize',syncViewport); syncViewport();
    scan(document);
    const main = document.querySelector('main, .main-content');
    if (main && !document.querySelector('.ui-skip-link')) {
      if (!main.id) main.id = messageId();
      const skip = document.createElement('a'); skip.className = 'ui-skip-link';
      skip.href = '#' + main.id; skip.textContent = '跳到主要内容';
      skip.addEventListener('click', event => {
        event.preventDefault();
        // Do not alter URL hashes used by admin tabs and public page routers.
        if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
        main.focus({ preventScroll: true }); main.scrollIntoView({ block: 'start' });
      });
      document.body.prepend(skip);
    }
    const observer = new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(scan)));
    const observe = () => { observer.observe(document.body, { childList:true, subtree:true }); scan(document); };
    observe(); window.addEventListener('pagehide', () => observer.disconnect()); window.addEventListener('pageshow', observe);
    mountNetworkStatus();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true}); else mount();
})();
