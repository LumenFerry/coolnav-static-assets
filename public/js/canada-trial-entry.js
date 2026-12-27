(() => {
  'use strict';

  const ENTRY_ID = 'unified-trial-entry';
  const ORDER = [
    ['recommendation', '推荐平台'],
    ['trial', '试玩大厅'],
    ['lottery', '开奖中心'],
    ['movies', '在线电影'],
    ['adult', '深夜福利'],
  ];
  let observer = null;
  let scheduled = false;


  function enabledFor(site) {
    return /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(String(site?.id || '').trim())
      && (!site.status || site.status === 'RUNNING');
  }

  function findButton(navigation, role, label) {
    return navigation.querySelector(`[data-fixed-category="${role}"]`)
      || Array.from(navigation.querySelectorAll('.category-button'))
        .find((button) => button.textContent.trim() === label)
      || (role === 'trial'
        ? Array.from(navigation.querySelectorAll('.category-button')).find((button) => button.textContent.trim() === '试玩模拟')
        : null);
  }

  function applyLayout() {
    scheduled = false;
    if (!document.body.classList.contains('ng-game-hall-enabled')) return false;
    const navigation = document.querySelector('.category-buttons');
    if (!navigation) return false;
    navigation.querySelectorAll('[data-fixed-category="tools"]').forEach((button) => button.remove());
    const entries = ORDER.map(([role, label]) => ({
      role,
      label,
      button: findButton(navigation, role, label),
    }));
    if (!entries.every((entry) => entry.button)) return false;

    entries.forEach(({ role, button }, index) => {
      button.dataset.fixedCategory = role;
      button.style.order = String(index);
      button.classList.toggle('fixed-primary-category', index < 2);
      if (role === 'trial') {
        button.id = ENTRY_ID;
        if (button.textContent.trim() !== '试玩大厅') button.textContent = '试玩大厅';
        button.setAttribute('aria-label', '打开本站试玩大厅');
      }
    });
    navigation.dataset.unifiedTrialLayout = '2-5';
    return true;
  }

  function scheduleLayout() {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(() => {
      scheduled = false;
      // Vue may replace the managed category list after the server config has
      // arrived. Rebind the current trial entry instead of retaining a
      // detached button whose original click handler can no longer run.
      if (document.body.classList.contains('ng-game-hall-enabled')) mount();
    });
  }

  function mount() {
    const navigation = document.querySelector('.category-buttons');
    if (!navigation) return false;
    const legacyEntry = document.getElementById('canada-trial-entry');
    if (legacyEntry) legacyEntry.remove();
    const entry = findButton(navigation, 'trial', '试玩大厅');
    if (!entry) return false;
    return applyLayout();
  }

  function disable() {
    observer?.disconnect();
    observer = null;
    const entry = document.getElementById(ENTRY_ID);
    if (entry) {
      entry.removeAttribute('id');
      entry.textContent = '试玩模拟';
      entry.setAttribute('aria-label', '打开试玩模拟');
    }
    document.body.classList.remove('ng-game-hall-enabled');
    document.querySelector('.category-buttons')?.removeAttribute('data-unified-trial-layout');
  }

  function start(site) {
    if (!enabledFor(site)) {
      disable();
      return;
    }
    document.body.classList.add('ng-game-hall-enabled');
    mount();
    observer?.disconnect();
    observer = new MutationObserver(scheduleLayout);
    observer.observe(document.body, { childList: true, subtree: true });
  }

  window.addEventListener('ng-site-config-applied', (event) => start(event.detail?.site));
  document.addEventListener('click', (event) => {
    if (!document.body.classList.contains('ng-game-hall-enabled')) return;
    const entry = event.target.closest?.(`#${ENTRY_ID}`);
    if (!entry) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    window.location.assign('/game-hall/');
  }, true);
  window.addEventListener('pagehide', () => observer?.disconnect(), { once: true });
  if (window.__NG_SITE_CONFIG__) start(window.__NG_SITE_CONFIG__);
})();
