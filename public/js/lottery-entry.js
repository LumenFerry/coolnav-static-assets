(() => {
  'use strict';

  const ENTRY_ID = 'lottery-center-entry';
  const TRIAL_ENTRY_ID = 'trial-simulator-entry';
  const PANEL_ID = 'lottery-inline-panel';
  let frameObserver = null;

  function mountPanel() {
    let panel = document.getElementById(PANEL_ID);
    if (panel) return panel;

    const cardsScroll = document.getElementById('cardsScroll');
    if (!cardsScroll?.parentNode) return null;

    panel = document.createElement('section');
    panel.id = PANEL_ID;
    panel.className = 'section lottery-inline-panel';
    panel.hidden = true;
    panel.innerHTML = `
      <h2 class="pk16-category-title">开奖中心 / 数据中心</h2>
      <div class="lottery-inline-frame-shell">
        <div class="lottery-inline-loading" role="status">正在加载开奖数据...</div>
        <iframe
          class="lottery-inline-frame"
          title="开奖数据中心"
          data-src="/lottery/?embed=1&amp;ui=6#/overview"
          loading="lazy"
        ></iframe>
      </div>
    `;
    cardsScroll.parentNode.insertBefore(panel, cardsScroll.nextSibling);

    const frame = panel.querySelector('iframe');
    const loading = panel.querySelector('.lottery-inline-loading');
    frame.addEventListener('load', () => {
      if (!frame.getAttribute('src') || frame.getAttribute('src') === 'about:blank') return;
      loading.hidden = true;
      frame.classList.add('is-ready');

      try {
        const frameDocument = frame.contentDocument;
        frameDocument.documentElement.classList.add('lottery-embed');
        const contentRoot = frameDocument.querySelector('.lottery-shell') || frameDocument.body;
        let resizeFrameRequest = 0;
        const resizeFrame = () => {
          window.cancelAnimationFrame(resizeFrameRequest);
          resizeFrameRequest = window.requestAnimationFrame(() => {
            const bounds = contentRoot.getBoundingClientRect();
            const height = Math.max(bounds.height, contentRoot.scrollHeight, 120);
            const nextHeight = `${Math.ceil(height)}px`;
            if (frame.style.height !== nextHeight) frame.style.height = nextHeight;
          });
        };

        frameObserver?.disconnect();
        frameObserver = new ResizeObserver(resizeFrame);
        frameObserver.observe(contentRoot);
        resizeFrame();
      } catch {
        frame.style.height = '980px';
      }
    });

    return panel;
  }

  function ensureLotteryFrame(panel) {
    const frame = panel?.querySelector('.lottery-inline-frame');
    if (!frame || frame.getAttribute('src')) return frame;
    frame.src = frame.dataset.src;
    return frame;
  }

  function releaseLotteryFrame(panel) {
    const frame = panel?.querySelector('.lottery-inline-frame');
    const loading = panel?.querySelector('.lottery-inline-loading');
    frameObserver?.disconnect();
    frameObserver = null;
    if (!frame?.getAttribute('src')) return;
    if (loading) loading.hidden = false;
    frame.classList.remove('is-ready');
    frame.style.removeProperty('height');
    // Destroy the embedded document when the section closes. Its draw clocks,
    // refresh timers and observers otherwise continue indefinitely while the
    // iframe is hidden, causing duplicate requests and sustained CPU usage.
    frame.src = 'about:blank';
    frame.removeAttribute('src');
  }

  function closeLottery(panel, entry, nextEntry = null) {
    document.body.classList.remove('lottery-inline-mode');
    panel.hidden = true;
    releaseLotteryFrame(panel);
    const navigation = entry.parentElement;
    navigation.querySelectorAll('.category-button').forEach((button) => {
      const selected = button === nextEntry;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
    });
  }

  function openLottery(panel, entry) {
    const navigation = entry.parentElement;
    navigation.querySelectorAll('.category-button').forEach((button) => {
      button.classList.toggle('active', button === entry);
      button.setAttribute('aria-selected', button === entry ? 'true' : 'false');
    });

    document.body.classList.add('lottery-inline-mode');
    panel.hidden = false;
    const frame = ensureLotteryFrame(panel);

    // The category click is a real user gesture. Forward it synchronously to
    // the same-origin lottery frame so Safari/iOS can resume a previously
    // enabled AudioContext after reload or returning from the background.
    try { frame?.contentWindow?.__lotterySoundUnlock?.(); } catch { /* frame may still be loading */ }

  }

  function mountEntry() {
    const navigation = document.querySelector('.category-buttons');
    if (!navigation) return false;

    // Wait for the Vue home request to finish. Mutating the category list while
    // Vue is still inserting its keyed buttons can corrupt the list and remove
    // the recommendation entry on the next render.
    const nativeButtons = Array.from(navigation.querySelectorAll('.category-button'));
    const trialButton = nativeButtons.find((item) => item.textContent.trim() === '试玩模拟');
    const recommendationButton = nativeButtons.find((item) => item.textContent.trim() === '推荐平台');
    if (!trialButton || !recommendationButton || nativeButtons.length < 6) return false;

    const panel = mountPanel();
    if (!panel) return false;

    // Reuse the native fixed “开奖中心” slot instead of inserting a new child
    // into Vue's managed list. CSS order controls the visual placement.
    let button = document.getElementById(ENTRY_ID)
      || nativeButtons.find((item) => item.dataset.fixedCategory === 'lottery')
      || nativeButtons.find((item) => item.textContent.trim() === '开奖中心');
    if (!button) return false;

    button.id = ENTRY_ID;
    button.type = 'button';
    button.classList.add('fixed-primary-category');
    button.textContent = '开奖中心';
    button.dataset.fixedCategory = 'lottery';
    button.style.order = '1';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', PANEL_ID);
    button.setAttribute('aria-selected', 'false');
    trialButton.id = TRIAL_ENTRY_ID;
    trialButton.dataset.fixedCategory = 'trial';
    trialButton.classList.add('fixed-primary-category');
    trialButton.textContent = '试玩模拟';
    trialButton.style.order = '0';

    if (button.dataset.lotteryHandler !== 'bound') {
      button.dataset.lotteryHandler = 'bound';
      button.addEventListener('click', () => openLottery(panel, button));
      button.addEventListener('pointerenter', () => ensureLotteryFrame(panel), { once: true });
      button.addEventListener('focus', () => ensureLotteryFrame(panel), { once: true });
    }
    if (navigation.dataset.lotteryHandler !== 'bound') {
      navigation.dataset.lotteryHandler = 'bound';
      navigation.addEventListener('click', (event) => {
        const target = event.target.closest('.category-button');
        if (target && target !== button) closeLottery(panel, button, target);
      }, true);
    }

    return true;
  }

  if (!mountEntry()) {
    const observer = new MutationObserver(() => {
      if (mountEntry()) observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.setTimeout(() => observer.disconnect(), 15000);
  }
})();
