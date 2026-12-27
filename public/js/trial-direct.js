(() => {
  'use strict';

  const state = {
    vendors: [],
    activeVendor: '',
    pendingVendor: '',
    switchingVendor: false,
    launchPending: null,
    launchTimer: 0,
    syncing: false,
  };
  let trialReturnFocus = null;
  let trialKeydownHandler = null;
  let trialNoticeObserver = null;

  const nativeWindowOpen = window.open.bind(window);

  function isTrialActive() {
    const buttons = Array.from(document.querySelectorAll('.category-button'));
    const trialButton = document.querySelector('[data-fixed-category="trial"]')
      || document.getElementById('trial-simulator-entry')
      || buttons.find((button) => button.textContent.trim() === '试玩模拟');
    return Boolean(trialButton?.classList.contains('active'));
  }

  function categoryArticles() {
    return Array.from(document.querySelectorAll('.trial-category-grid .trial-category-card'));
  }

  function collectVendors() {
    const articles = categoryArticles();
    if (!articles.length) return;
    const vendors = articles.map((article) => ({
      name: article.querySelector('strong')?.textContent.trim() || '',
      image: article.querySelector('img')?.getAttribute('src') || '',
    })).filter((item) => item.name);
    if (vendors.length) state.vendors = vendors;
  }

  function selectVendor(name) {
    if (!name) return;
    if (!categoryArticles().length && state.activeVendor === name && !state.pendingVendor) return;
    state.activeVendor = name;

    const chooseFromCategoryView = () => {
      const match = categoryArticles().find((article) => article.querySelector('strong')?.textContent.trim() === name);
      if (!match) return false;
      state.pendingVendor = '';
      state.switchingVendor = false;
      match.querySelector('button')?.click();
      return true;
    };

    if (chooseFromCategoryView()) return;
    if (state.switchingVendor) return;
    state.pendingVendor = name;
    state.switchingVendor = true;
    const backButton = document.querySelector('.trial-page-head .ghost-action');
    if (backButton) {
      backButton.click();
      window.setTimeout(syncTrialView, 0);
      return;
    }
    state.switchingVendor = false;
  }

  function createVendorNav() {
    if (!state.vendors.length) return null;
    const nav = document.createElement('nav');
    nav.className = 'trial-vendor-nav ng-category-track';
    nav.setAttribute('aria-label', '试玩厂商分类');
    nav.setAttribute('role', 'tablist');

    state.vendors.forEach((vendor) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'trial-vendor-tab ng-category-item';
      button.dataset.vendor = vendor.name;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(vendor.name === state.activeVendor));
      button.classList.toggle('active', vendor.name === state.activeVendor);

      const label = document.createElement('span');
      label.className = 'trial-vendor-label';
      label.textContent = vendor.name;
      button.append(label);
      button.addEventListener('click', () => {
        selectVendor(vendor.name);
      });
      nav.append(button);
    });
    return nav;
  }

  function ensureVendorNav() {
    const section = document.querySelector('#cardsScroll .trial-section');
    const heading = section?.querySelector(':scope > .pk16-category-title');
    if (!section || !heading || !state.vendors.length) return;

    let shell = section.querySelector(':scope > .trial-vendor-shell');
    if (!shell) {
      shell = document.createElement('div');
      shell.className = 'trial-vendor-shell ng-category-rail';
      heading.insertAdjacentElement('afterend', shell);
    }
    const currentKey = state.vendors.map((item) => item.name).join('|');
    if (shell.dataset.key !== currentKey) {
      shell.dataset.key = currentKey;
      const nav = createVendorNav();
      shell.replaceChildren(nav);
    }
    shell.querySelectorAll('.trial-vendor-tab').forEach((button) => {
      const selected = button.dataset.vendor === state.activeVendor;
      if (button.classList.contains('active') !== selected) button.classList.toggle('active', selected);
      if (button.getAttribute('aria-selected') !== String(selected)) button.setAttribute('aria-selected', String(selected));
    });
  }

  function closeTrialGame() {
    const overlay = document.querySelector('.trial-game-overlay');
    if (!overlay) return;
    trialNoticeObserver?.disconnect();
    trialNoticeObserver = null;
    overlay.remove();
    document.body.classList.remove('trial-game-open');
    if (trialKeydownHandler) document.removeEventListener('keydown', trialKeydownHandler);
    trialKeydownHandler = null;
    if (trialReturnFocus?.isConnected) trialReturnFocus.focus({ preventScroll: true });
    trialReturnFocus = null;
  }

  function syncTrialNotice(overlay) {
    const source = document.querySelector('.marquee-text');
    const notice = overlay.querySelector('.trial-game-notice');
    const copies = notice?.querySelectorAll('.trial-game-notice-copy');
    if (!notice || !copies?.length) return;

    const content = source?.textContent?.trim() || '';
    notice.hidden = !content;
    notice.setAttribute('aria-label', content ? `公告：${content}` : '');
    copies.forEach((copy) => {
      if (copy.textContent !== content) copy.textContent = content;
    });

    trialNoticeObserver?.disconnect();
    trialNoticeObserver = null;
    if (!source) return;
    trialNoticeObserver = new MutationObserver(() => syncTrialNotice(overlay));
    trialNoticeObserver.observe(source, { childList: true, characterData: true, subtree: true });
  }

  function showTrialGame(playUrl, gameName) {
    closeTrialGame();
    trialReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overlay = document.createElement('div');
    overlay.className = 'trial-game-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', `${gameName || '在线试玩'}游戏窗口`);
    overlay.innerHTML = `
      <div class="trial-game-toolbar">
        <div class="trial-game-notice" role="status" aria-live="off" hidden>
          <div class="trial-game-notice-track">
            <span class="trial-game-notice-copy"></span>
            <span class="trial-game-notice-copy" aria-hidden="true"></span>
          </div>
        </div>
        <button class="trial-game-close" type="button" aria-label="关闭试玩游戏"></button>
      </div>
      <div class="trial-game-stage">
        <div class="trial-game-loading"><span></span><strong>游戏加载中</strong><small>正在连接试玩服务，请稍候…</small></div>
        <iframe title="在线试玩游戏" allow="autoplay; fullscreen; clipboard-read; clipboard-write; gamepad" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
      </div>`;
    syncTrialNotice(overlay);
    const frame = overlay.querySelector('iframe');
    const loading = overlay.querySelector('.trial-game-loading');
    frame.addEventListener('load', () => {
      loading.hidden = true;
      frame.classList.add('loaded');
    }, { once: true });
    const closeButton = overlay.querySelector('.trial-game-close');
    closeButton.addEventListener('click', closeTrialGame);
    document.body.append(overlay);
    document.body.classList.add('trial-game-open');
    frame.src = playUrl;
    trialKeydownHandler = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeTrialGame();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [closeButton, frame].filter((element) => element instanceof HTMLElement && !element.hidden);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', trialKeydownHandler);
    closeButton.focus({ preventScroll: true });
  }

  function rememberLaunch(button) {
    if (!button || button.closest('.trial-category-card')) return;
    const card = button.closest('.game-card');
    if (!card) return;
    window.clearTimeout(state.launchTimer);
    state.launchPending = {
      expiresAt: Date.now() + 20000,
      gameName: card.querySelector('strong')?.textContent.trim() || '在线试玩',
    };
    state.launchTimer = window.setTimeout(() => { state.launchPending = null; }, 20000);
  }

  window.open = function trialAwareWindowOpen(url, target, features) {
    const pending = state.launchPending;
    const href = typeof url === 'string' ? url.trim() : '';
    if (pending && Date.now() <= pending.expiresAt && isTrialActive() && /^https?:\/\//i.test(href)) {
      window.clearTimeout(state.launchTimer);
      state.launchPending = null;
      showTrialGame(href, pending.gameName);
      return { opener: null, closed: false };
    }
    return nativeWindowOpen(url, target, features);
  };

  function syncTrialView() {
    if (state.syncing) return;
    state.syncing = true;
    const active = isTrialActive();
    document.body.classList.toggle('trial-direct-mode', active);
    if (!active) {
      state.switchingVendor = false;
      state.pendingVendor = '';
      state.syncing = false;
      return;
    }

    collectVendors();

    if (state.pendingVendor && categoryArticles().length) {
      const requested = state.pendingVendor;
      state.syncing = false;
      selectVendor(requested);
      return;
    }

    const gameHeading = document.querySelector('#cardsScroll .trial-section > .pk16-category-title');
    const headingMatch = gameHeading?.textContent.trim().match(/^(.+电子)\s*\/\s*游戏列表$/);
    if (headingMatch) state.activeVendor = headingMatch[1];

    const title = document.querySelector('#cardsScroll .pk16-category-title');
    if (title && /^(游戏分类\s*\/\s*全部厂商|试玩模拟\s*\/\s*热门游戏)$/.test(title.textContent.trim())) {
      title.textContent = 'CG电子 / 在线试玩';
    } else if (title && /.+电子\s*\/\s*游戏列表$/.test(title.textContent.trim())) {
      title.textContent = title.textContent.trim().replace(/\s*\/\s*游戏列表$/, ' / 在线试玩');
    }

    ensureVendorNav();
    state.syncing = false;

    if (categoryArticles().length && state.vendors.length && !state.switchingVendor) {
      window.setTimeout(() => selectVendor(state.activeVendor || state.vendors[0].name), 0);
    }
  }

  function mutationTouchesTrialView(records) {
    const relevant = '.category-buttons, #cardsScroll, .trial-section';
    return records.some((record) => {
      const target = record.target;
      if (target instanceof Element && (
        target.matches('.category-buttons')
        || target.closest('.category-buttons')
        || target.matches('#cardsScroll .trial-section')
        || target.closest('#cardsScroll .trial-section')
      )) return true;
      return [...record.addedNodes, ...record.removedNodes].some((node) => (
        (node instanceof Element && node.matches(relevant))
        || (typeof node.querySelector === 'function' && Boolean(node.querySelector(relevant)))
      ));
    });
  }

  const observer = new MutationObserver((records) => {
    if (mutationTouchesTrialView(records)) syncTrialView();
  });
  function observeTrialView() {
    observer.observe(document.getElementById('app') || document.documentElement, { childList: true, subtree: true });
  }
  observeTrialView();
  document.addEventListener('click', (event) => {
    rememberLaunch(event.target.closest?.('.game-card button'));
    if (event.target.closest?.('.category-button, #trial-simulator-entry, #cardsScroll .trial-section button')) {
      window.setTimeout(syncTrialView, 0);
    }
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeTrialGame();
  });
  window.addEventListener('pagehide', () => observer.disconnect());
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    observeTrialView();
    syncTrialView();
  });
  syncTrialView();
})();
