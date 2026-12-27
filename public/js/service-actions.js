(() => {
  const state = { services: [], configured: false, greetingShown: false, soundPlayed: false };
  let syncQueued = false;
  let greetingTimer = 0;
  let greetingDismissTimer = 0;
  let greetingPositionFrame = 0;
  let greetingPositionBound = false;
  let greetingAudioContext = null;
  let soundUnlockInstalled = false;
  const GREETING_DELAY_MS = 10_000;
  const GREETING_VISIBLE_MS = 8_000;
  const greetingDueAt = Math.round(Number(window.performance?.timeOrigin) || Date.now()) + GREETING_DELAY_MS;

  function removeGreeting() {
    window.clearTimeout(greetingDismissTimer);
    greetingDismissTimer = 0;
    if (greetingPositionFrame) window.cancelAnimationFrame(greetingPositionFrame);
    greetingPositionFrame = 0;
    if (greetingPositionBound) {
      window.removeEventListener('resize', scheduleGreetingPosition);
      window.removeEventListener('scroll', scheduleGreetingPosition);
      window.visualViewport?.removeEventListener('resize', scheduleGreetingPosition);
      window.visualViewport?.removeEventListener('scroll', scheduleGreetingPosition);
      greetingPositionBound = false;
    }
    document.querySelector('.service-greeting')?.remove();
  }

  function getGreetingAnchor() {
    const hub = document.querySelector('.ng-action-hub-toggle:not([hidden])');
    if (hub && hub.getClientRects().length > 0) return hub;
    const service = document.querySelector('.service-float-btn:not([hidden])');
    if (service && !service.hasAttribute('inert') && service.getClientRects().length > 0) return service;
    return null;
  }

  function positionGreeting(greeting, toggle) {
    if (!greeting?.isConnected || !toggle?.isConnected) return;
    const button = toggle.getBoundingClientRect();
    const bubble = greeting.getBoundingClientRect();
    const gap = 11;
    const edge = 10;
    const leftRoom = button.left - gap - bubble.width;
    if (leftRoom >= edge) {
      greeting.dataset.placement = 'left';
      greeting.style.left = `${Math.round(leftRoom)}px`;
      greeting.style.top = `${Math.round(Math.max(edge, Math.min(innerHeight - bubble.height - edge, button.top + (button.height - bubble.height) / 2)))}px`;
      return;
    }
    greeting.dataset.placement = 'above';
    greeting.style.left = `${Math.round(Math.max(edge, Math.min(innerWidth - bubble.width - edge, button.right - bubble.width)))}px`;
    greeting.style.top = `${Math.round(Math.max(edge, button.top - bubble.height - gap))}px`;
  }

  function refreshGreetingPosition() {
    const greeting = document.querySelector('.service-greeting');
    const anchor = getGreetingAnchor();
    if (greeting && anchor) positionGreeting(greeting, anchor);
  }

  function scheduleGreetingPosition() {
    if (greetingPositionFrame) return;
    greetingPositionFrame = window.requestAnimationFrame(() => {
      greetingPositionFrame = 0;
      refreshGreetingPosition();
    });
  }

  function bindGreetingPosition() {
    if (greetingPositionBound) return;
    greetingPositionBound = true;
    window.addEventListener('resize', scheduleGreetingPosition, { passive: true });
    window.addEventListener('scroll', scheduleGreetingPosition, { passive: true });
    window.visualViewport?.addEventListener('resize', scheduleGreetingPosition, { passive: true });
    window.visualViewport?.addEventListener('scroll', scheduleGreetingPosition, { passive: true });
  }

  function getGreetingAudioContext() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    if (!greetingAudioContext || greetingAudioContext.state === 'closed') greetingAudioContext = new AudioContext();
    return greetingAudioContext;
  }

  async function unlockGreetingSound() {
    const context = getGreetingAudioContext();
    if (!context) return false;
    try {
      if (context.state === 'suspended') await context.resume();
      return context.state === 'running';
    } catch (_) {
      return false;
    }
  }

  function installGreetingSoundUnlock() {
    if (soundUnlockInstalled || state.soundPlayed) return;
    soundUnlockInstalled = true;
    const unlock = async () => {
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('keydown', unlock, true);
      soundUnlockInstalled = false;
      if (!getGreetingAnchor()) return;
      const ready = await unlockGreetingSound();
      if (ready && document.querySelector('.service-greeting') && !state.soundPlayed) playGreetingTone();
    };
    document.addEventListener('pointerdown', unlock, { once: true, capture: true, passive: true });
    document.addEventListener('keydown', unlock, { once: true, capture: true });
  }

  async function playGreetingTone() {
    if (state.soundPlayed || document.hidden) return state.soundPlayed;
    const context = getGreetingAudioContext();
    if (!context) return false;
    try {
      if (context.state === 'suspended') await context.resume();
      if (state.soundPlayed || document.hidden || context.state !== 'running') return state.soundPlayed;
      const gain = context.createGain();
      gain.connect(context.destination);
      const start = context.currentTime;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.085, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
      [740, 988].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(frequency, start + index * 0.105);
        oscillator.connect(gain);
        oscillator.start(start + index * 0.105);
        oscillator.stop(start + 0.28 + index * 0.105);
      });
      state.soundPlayed = true;
      window.setTimeout(() => {
        context.close().catch(() => {});
        if (greetingAudioContext === context) greetingAudioContext = null;
      }, 650);
      return true;
    } catch (_) {
      return false;
    }
  }

  function showGreeting() {
    if (state.greetingShown || document.hidden || state.services.length === 0) return false;
    const anchor = getGreetingAnchor();
    if (!anchor) return false;
    removeGreeting();
    const greeting = document.createElement('button');
    greeting.type = 'button';
    greeting.className = 'service-greeting';
    greeting.setAttribute('aria-label', anchor.classList.contains('ng-action-hub-toggle') ? '展开快捷入口' : '打开在线客服');
    greeting.innerHTML = '<span>嗨！有什么能帮助您？</span><b aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 11V6.5a1.5 1.5 0 0 1 3 0V10 4.8a1.5 1.5 0 0 1 3 0V10 6a1.5 1.5 0 0 1 3 0v4.5V8a1.5 1.5 0 0 1 3 0v5.5c0 4.4-2.6 7.5-7 7.5-3.8 0-6.2-2-7.4-5.4L3.7 13A1.6 1.6 0 0 1 6.6 11l1 1.8"/></svg></b>';
    greeting.addEventListener('click', () => {
      const currentAnchor = getGreetingAnchor() || anchor;
      currentAnchor.click();
      removeGreeting();
    });
    document.body.appendChild(greeting);
    positionGreeting(greeting, anchor);
    window.requestAnimationFrame(() => greeting.classList.add('is-visible'));
    state.greetingShown = true;
    bindGreetingPosition();
    greetingDismissTimer = window.setTimeout(removeGreeting, GREETING_VISIBLE_MS);
    installGreetingSoundUnlock();
    playGreetingTone().then((played) => {
      if (!played && greeting.isConnected) installGreetingSoundUnlock();
    });
    return true;
  }

  function scheduleGreeting(delay = Math.max(0, greetingDueAt - Date.now())) {
    if (state.greetingShown) return;
    if (greetingTimer) return;
    greetingTimer = window.setTimeout(() => {
      greetingTimer = 0;
      if (document.hidden) return;
      if (!showGreeting()) scheduleGreeting(750);
    }, delay);
  }

  function getLink(value) {
    const contact = String(value || '').trim();
    if (!contact || contact === '#') return '';
    if (/^wangwang:\/\/opt\?ua=\d{1,20},\d{1,20}$/i.test(contact)) return contact;
    if (/^(https?:\/\/|tg:\/\/|mailto:|tel:)/i.test(contact)) return contact;
    if (/^\/\//.test(contact)) return `${window.location.protocol}${contact}`;
    if (/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#].*)?$/i.test(contact)) return `https://${contact}`;
    return '';
  }

  function normalizeService(service, index) {
    const id = String(service?.id || `service-${index + 1}`);
    const isBuilderContact = service?.isBuilderContact === true || id === 'navigation-builder-contact';
    return {
      id,
      name: String(service?.name || '在线客服').trim(),
      subtitle: String(service?.subtitle || '').trim(),
      logo: String(service?.logo || '/reference-assets/ng50-service.webp').trim(),
      contact: String(service?.contact || service?.url || '').trim(),
      link: String(service?.link || '').trim(),
      copyText: String(service?.copyText || '').trim(),
      onlineStatus: String(service?.onlineStatus || 'online'),
      activeFrom: String(service?.activeFrom || ''),
      activeTo: String(service?.activeTo || ''),
      isDefault: service?.isDefault === true,
      sort: window.NGAppShell.serviceSortValue(service?.sort, index + 1),
      enabled: service?.enabled !== false,
      isBuilderContact,
      locked: isBuilderContact || service?.locked === true,
    };
  }

  function configuredServices(config) {
    return window.NGAppShell.orderServices(config).map(normalizeService);
  }

  function renderConfiguredServices() {
    if (!state.configured) return;
    const services = state.services;
    const toggle = document.querySelector('.service-float-btn');
    const panel = document.querySelector('.service-panel');

    if (toggle) {
      toggle.hidden = services.length === 0;
      toggle.classList.toggle('has-online', services.some((service) => service.onlineStatus === 'online'));
      const badge = toggle.querySelector('b');
      const count = String(services.length);
      if (badge && badge.textContent !== count) badge.textContent = count;
      toggle.setAttribute('aria-label', services.length ? `在线客服，共 ${services.length} 个` : '暂无在线客服');
      toggle.setAttribute('aria-controls', 'ngServicePanel');
      if (!toggle.hidden) scheduleGreeting();
    }
    if (!panel) {
      document.querySelector('.service-panel-backdrop')?.remove();
      toggle?.setAttribute('aria-expanded', 'false');
      return;
    }
    let backdrop = document.querySelector('.service-panel-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.className = 'service-panel-backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.addEventListener('click', () => {
        document.querySelector('.service-panel .service-panel-header > button')?.click();
      });
      panel.parentNode?.insertBefore(backdrop, panel);
    }
    panel.id = 'ngServicePanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '在线客服');
    panel.setAttribute('aria-modal', 'true');
    panel.dataset.serviceCount = String(services.length);
    toggle?.setAttribute('aria-expanded', String(!panel.hidden && getComputedStyle(panel).display !== 'none'));
    if (!services.length) {
      panel.remove();
      return;
    }

    const header = panel.querySelector('.service-panel-header');
    if (header && !header.querySelector('.service-panel-heading')) {
      const title = header.querySelector('strong');
      if (title) {
        const heading = document.createElement('span');
        heading.className = 'service-panel-heading';
        const summary = document.createElement('small');
        summary.className = 'service-live-summary';
        heading.append(title, summary);
        header.prepend(heading);
      }
    }
    const summary = panel.querySelector('.service-live-summary');
    if (summary) {
      const online = services.filter((service) => service.onlineStatus === 'online').length;
      const className = `service-live-summary ${online ? 'is-online' : 'is-away'}`;
      const text = online ? `${online} 位在线` : '可留言';
      if (summary.className !== className) summary.className = className;
      if (summary.textContent !== text) summary.textContent = text;
    }

    const fingerprint = JSON.stringify(services);
    if (panel.dataset.ngServices === fingerprint) return;
    panel.dataset.ngServices = fingerprint;
    panel.querySelectorAll('.service-item').forEach((item) => item.remove());
    services.forEach((service) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `service-item${service.isBuilderContact ? ' is-builder-contact' : ''}`;
      button.dataset.serviceId = service.id;
      button.dataset.serviceName = service.name;
      button.dataset.serviceStatus = ({ online: '在线', away: '暂离', offline: '离线' }[service.onlineStatus] || '在线');
      if (service.isBuilderContact) button.dataset.builderContact = 'true';
      const avatar = document.createElement('span');
      avatar.className = 'service-avatar';
      const image = document.createElement('img');
      image.src = service.logo;
      image.alt = service.name;
      image.loading = 'eager';
      image.decoding = 'async';
      const avatarStatus = document.createElement('i');
      avatarStatus.className = `service-avatar-status is-${service.onlineStatus}`;
      avatarStatus.setAttribute('aria-hidden', 'true');
      avatar.append(image, avatarStatus);
      const copy = document.createElement('span');
      copy.className = 'service-copy';
      const titleLine = document.createElement('span');
      titleLine.className = 'service-title-row';
      const name = document.createElement('strong');
      name.textContent = service.name;
      titleLine.append(name);
      if (service.isBuilderContact) {
        const role = document.createElement('b');
        role.className = 'service-role-badge';
        role.textContent = '推荐';
        titleLine.append(role);
      }
      const subtitle = document.createElement('small');
      subtitle.textContent = service.subtitle || '官方服务入口';
      copy.append(titleLine, subtitle);
      button.append(avatar, copy);
      panel.appendChild(button);
    });
  }

  function findService(button, index) {
    return state.services.find((service) => service.id === button.dataset.serviceId)
      || state.services.find((service) => service.name === button.querySelector('strong')?.textContent?.trim())
      || state.services[index]
      || null;
  }

  function syncActions() {
    renderConfiguredServices();
    document.querySelectorAll('.service-item').forEach((button, index) => {
      const service = findService(button, index);
      if (!service) return;
      const link = getLink(service.link || service.contact);
      const contact = link || String(service.copyText || service.contact || '').trim();
      const mode = link ? 'link' : 'copy';
      const label = link ? '联系' : '复制';
      button.dataset.contactMode = mode;
      button.dataset.contactValue = contact;
      button.dataset.contactLink = link;
      button.setAttribute('aria-label', `${service.name}，${button.dataset.serviceStatus || '在线'}，${link ? '打开联系方式' : '复制联系方式'}`);
      let action = button.querySelector('.service-action');
      if (!action) {
        action = document.createElement('em');
        action.className = 'service-action';
        action.setAttribute('aria-hidden', 'true');
        button.appendChild(action);
      }
      // Avoid retriggering the child-list observer forever when the label is
      // already correct. Assigning textContent, even to the same text, replaces
      // the text node and can starve all click handlers in a mutation loop.
      if (!action.classList.contains('is-done') && action.textContent !== label) {
        action.textContent = label;
      }
    });
  }

  function applyConfiguredServices() {
    const config = window.__NG_SITE_CONFIG__;
    if (!config) return false;
    state.configured = true;
    state.services = configuredServices(config);
    syncActions();
    return true;
  }

  function fallbackCopy(value) {
    const field = document.createElement('textarea');
    field.value = value;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    return copied;
  }

  async function copyContact(button) {
    const value = button.dataset.contactValue || '';
    if (!value || value === '#') return false;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else if (!fallbackCopy(value)) throw new Error('copy failed');
    } catch (_) {
      if (!fallbackCopy(value)) return false;
    }
    const action = button.querySelector('.service-action');
    if (action) {
      action.textContent = '已复制';
      action.classList.add('is-done');
      window.setTimeout(() => {
        action.classList.remove('is-done');
        action.textContent = '复制';
      }, 1400);
    }
    return true;
  }

  document.addEventListener('click', (event) => {
    if (event.target.closest('.ng-action-hub-toggle,.service-float-btn,.service-panel')) removeGreeting();
    const button = event.target.closest('.service-item');
    if (!button) return;
    if (typeof window.NGTrackEvent === 'function') window.NGTrackEvent('service-click', (button.dataset.serviceId || 'service') + '|' + (button.dataset.serviceName || '在线客服'));
    if (button.dataset.contactMode === 'link') {
      const link = button.dataset.contactLink;
      if (link) {
        event.preventDefault();
        event.stopImmediatePropagation();
        window.open(link, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    copyContact(button);
  }, true);

  const scheduleActions = () => {
    if (syncQueued) return;
    syncQueued = true;
    window.requestAnimationFrame(() => {
      syncQueued = false;
      syncActions();
    });
  };
  const observer = new MutationObserver(scheduleActions);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  const floatingStateObserver = new MutationObserver(() => {
    const greeting = document.querySelector('.service-greeting');
    const anchor = getGreetingAnchor();
    if (greeting && anchor) positionGreeting(greeting, anchor);
    else if (!state.greetingShown) scheduleGreeting();
  });
  if (document.body) floatingStateObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', () => {
    refreshGreetingPosition();
  }, { passive: true });
  window.visualViewport?.addEventListener('resize', refreshGreetingPosition, { passive: true });
  window.visualViewport?.addEventListener('scroll', refreshGreetingPosition, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      const greeting = document.querySelector('.service-greeting');
      const anchor = getGreetingAnchor();
      if (greeting && anchor) positionGreeting(greeting, anchor);
      else if (!state.greetingShown) scheduleGreeting();
    }
  });

  if (!applyConfiguredServices()) {
    fetch('/api/public/home', { credentials: 'same-origin' })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('request failed')))
      .then((payload) => {
        if (state.configured) return;
        state.services = configuredServices(payload);
        syncActions();
      })
      .catch(() => {});
  }
  window.addEventListener('ng-site-config-applied', applyConfiguredServices);
  installGreetingSoundUnlock();
  scheduleGreeting();
})();
