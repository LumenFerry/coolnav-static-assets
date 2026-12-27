(() => {
  'use strict';
  const state = { config: null, activities: [], receipts: [], statuses: [], selectedId: '', detailId: '' };
  let toggle;
  let backdrop;
  let applicationBackdrop;
  let applicationTrigger;
  let pageWasInert = false;
  let statusPollTimer = 0;
  let statusCheckPromise = null;
  let statusPollingEnabled = false;
  const standalonePage = document.body.hasAttribute('data-activity-page');
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>'"]/g, (char) => ({ '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;' }[char]));
  const siteCode = () => String(state.config?.id || '').replace(/[^a-z0-9-]/gi, '').slice(0,80);
  const storageKey = () => `ng_activity_receipts_${siteCode() || location.hostname}`;
  const activeNow = (item) => {
    const now = Date.now(); const from = item.startAt ? Date.parse(item.startAt) : 0; const to = item.endAt ? Date.parse(item.endAt) : 0;
    return item.enabled !== false && (!from || Number.isNaN(from) || from <= now) && (!to || Number.isNaN(to) || now <= to);
  };
  function loadReceipts() { try { state.receipts = JSON.parse(localStorage.getItem(storageKey()) || '[]').filter((item) => item?.token).slice(0,20); } catch { state.receipts = []; } }
  function saveReceipts() { try { localStorage.setItem(storageKey(), JSON.stringify(state.receipts.slice(0,20))); } catch {} }
  function api(path, options) {
    const joiner = path.includes('?') ? '&' : '?';
    const settings = Object.assign({}, options || {});
    settings.headers = Object.assign({ 'Content-Type':'application/json' }, settings.headers || {});
    const controller = new AbortController();
    const signal = settings.signal;
    const cancel = () => controller.abort();
    let timedOut = false;
    const timer = window.setTimeout(() => { timedOut = true; controller.abort(); }, 20000);
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
    settings.signal = controller.signal;
    return fetch(`/api${path}${joiner}site=${encodeURIComponent(siteCode())}`, Object.assign({ credentials:'same-origin', cache:'no-store' }, settings)).then(async (response) => {
      const payload = response.status === 204 ? {} : await response.json().catch((error) => {
        if (error?.name === 'AbortError') throw error;
        if (response.ok) throw new Error('服务器返回格式异常，请重试');
        return {};
      });
      if (!response.ok) throw new Error(response.status >= 500 ? '活动服务暂时不可用，请稍后再试。'
        : response.status === 429 ? '操作过于频繁，请稍等片刻后再试。'
        : Array.isArray(payload?.message) ? payload.message.join('；') : payload?.message || '操作失败，请稍后重试');
      return payload;
    }).catch((error) => {
      if (timedOut) throw new Error(settings.method === 'POST'
        ? '请求超时。如已提交申请，请先确认审核结果，避免重复提交。'
        : '请求超时，请检查网络后重试。');
      throw error;
    }).finally(() => { window.clearTimeout(timer); signal?.removeEventListener('abort', cancel); });
  }
  function giftIcon() { return window.NGAppShell?.symbolIcon('offer') || '<span data-ng-symbol-slot="offer" aria-hidden="true"></span>'; }
  function backIcon() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>'; }
  function arrowIcon() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>'; }
  function detailKeyFromUrl() {
    if (!standalonePage) return '';
    const value = String(new URLSearchParams(location.search).get('activity') || '').slice(0, 80);
    return value;
  }
  function detailUrl(id) {
    return `/offers/?activity=${encodeURIComponent(id)}`;
  }
  function coverPicture(item, title, eager = false) {
    const source = String(item?.image || '').trim();
    const image = source;
    const webp = String(item?.imageSrcset || '').trim();
    const avif = String(item?.imageAvifSrcset || '').trim();
    if (!image) return `<span class="activity-cover-placeholder" aria-hidden="true">${giftIcon()}</span>`;
    return `<picture>${avif ? `<source type="image/webp" srcset="${esc(avif)}" sizes="(max-width: 680px) calc(100vw - 28px), 880px">` : ''}${webp ? `<source type="image/webp" srcset="${esc(webp)}" sizes="(max-width: 680px) calc(100vw - 28px), 880px">` : ''}<img src="${esc(image)}" alt="${esc(title)}活动封面" width="1500" height="600" loading="eager" decoding="async"${eager ? ' fetchpriority="high"' : ''}></picture>`;
  }
  function activityCover(item, id, index) {
    const title = String(item?.title || '站内活动');
    const reward = String(item?.rewardText || '').trim();
    return `<article class="activity-cover-card"><a class="activity-cover-link" href="${detailUrl(id)}" data-activity-detail="${esc(id)}" aria-label="查看${esc(title)}详细规则">${coverPicture(item, title, index === 0)}<span class="activity-cover-shade" aria-hidden="true"></span><span class="activity-cover-copy"><span class="activity-cover-kicker">福利活动</span><strong>${esc(title)}</strong>${reward ? `<span class="activity-cover-reward">${esc(reward)}</span>` : ''}<span class="activity-cover-cta">查看详情${arrowIcon()}</span></span></a></article>`;
  }
  function detailClaimButton(id) {
    return `<button class="activity-apply-button activity-detail-claim" type="button" data-activity-id="${esc(id)}">申请领取</button>`;
  }
  function detailHtml(id) {
    const item = state.activities.find((row) => row.id === id);
    if (!item) return '';
    const title = String(item.title || '站内活动');
    const description = String(item.description || item.subtitle || '请阅读活动规则后提交领取申请。').trim();
    const rules = String(item.rules || '活动资格和奖励以本站后台审核结果为准。').trim();
    const time = item.startAt || item.endAt ? `<p class="activity-detail-time"><strong>活动时间</strong><span>${item.startAt ? esc(item.startAt.replace('T',' ')) : '现在'} 至 ${item.endAt ? esc(item.endAt.replace('T',' ')) : '长期有效'}</span></p>` : '';
    return `<section class="activity-detail" aria-labelledby="activityDetailTitle"><button class="activity-detail-back" type="button" data-activity-detail-back>${backIcon()}<span>活动列表</span></button><div class="activity-detail-hero">${coverPicture(item, title, true)}<span class="activity-cover-shade" aria-hidden="true"></span><span class="activity-detail-hero-copy"><span>福利活动</span><h2 id="activityDetailTitle" tabindex="-1">${esc(title)}</h2>${item.rewardText ? `<strong>${esc(item.rewardText)}</strong>` : ''}</span></div><div class="activity-detail-sections"><section><h3>活动说明</h3><p>${esc(description)}</p></section><section><h3>活动规则</h3><div class="activity-detail-rules">${esc(rules)}</div></section>${time}</div><footer class="activity-detail-actions">${detailClaimButton(id)}</footer></section>`;
  }
  function recommendationPlatforms() {
    const seen = new Set();
    return (Array.isArray(state.config?.recommendedPlatforms) ? state.config.recommendedPlatforms : []).reduce((rows, item) => {
      const id = String(item?.id || '').trim().slice(0, 120);
      const name = String(item?.name || '').trim().slice(0, 160);
      if (!id || !name || item?.enabled === false || seen.has(id)) return rows;
      seen.add(id);
      rows.push({ id, name });
      return rows;
    }, []);
  }
  function platformField() {
    const platforms = recommendationPlatforms();
    const placeholder = platforms.length ? '请选择参与活动的平台' : '当前暂无可选推荐平台';
    return `<label>选择平台（必填）<select name="platformId" required aria-label="选择参与活动的平台"><option value="" selected disabled>${placeholder}</option>${platforms.map((item) => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select></label>`;
  }
  function mount() {
    if (new URLSearchParams(location.search).has('embed') || toggle) return;
    toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'activity-hall-toggle'; toggle.hidden = true; toggle.setAttribute('aria-label','打开活动大厅'); toggle.setAttribute('aria-expanded','false'); toggle.setAttribute('aria-controls','activityHallPanel'); toggle.innerHTML = '<span aria-hidden="true">' + giftIcon() + '</span><b hidden>0</b>';
    backdrop = document.createElement('div'); backdrop.className = 'activity-hall-backdrop'; backdrop.hidden = true; backdrop.setAttribute('aria-hidden','true'); backdrop.innerHTML = standalonePage
      ? '<section id="activityHallPanel" class="activity-hall-panel activity-hall-panel--page" role="region" aria-label="优惠活动"><div class="activity-hall-body"></div></section>'
      : '<section id="activityHallPanel" class="activity-hall-panel" role="dialog" aria-modal="true" aria-labelledby="activityHallTitle"><header class="activity-hall-head"><div class="activity-hall-title"><strong id="activityHallTitle">活动大厅</strong><span>提交会员账号参与活动</span></div><button class="activity-hall-close" type="button" aria-label="关闭活动大厅"></button></header><div class="activity-hall-body"></div></section>';
    applicationBackdrop = document.createElement('div'); applicationBackdrop.className = 'activity-application-backdrop'; applicationBackdrop.hidden = true; applicationBackdrop.setAttribute('aria-hidden','true'); applicationBackdrop.innerHTML = '<section id="activityApplicationDialog" class="activity-application-panel" role="dialog" aria-modal="true" aria-labelledby="activityApplicationTitle" aria-describedby="activityApplicationSubtitle"><header class="activity-application-head"><div class="activity-application-title"><strong id="activityApplicationTitle">填写申请信息</strong><span id="activityApplicationSubtitle">请选择平台并填写会员账号</span></div><button class="activity-application-close" type="button" aria-label="关闭申请信息"></button></header><div class="activity-application-body"></div></section>';
    document.body.append(toggle, backdrop, applicationBackdrop);
    toggle.addEventListener('click', openHall);
    backdrop.addEventListener('click', (event) => { if (event.target === backdrop || event.target.closest('.activity-hall-close')) closeHall(); });
    backdrop.addEventListener('click', onHallClick);
    applicationBackdrop.addEventListener('click', (event) => { if (event.target === applicationBackdrop || event.target.closest('.activity-application-close')) closeApplication(); });
    applicationBackdrop.addEventListener('submit', onSubmit);
  }
  function applyConfig() {
    const config = window.__NG_SITE_CONFIG__; if (!config) return;
    state.config = config;
    const settings = config.activitySettings || {};
    state.activities = (Array.isArray(config.activities) ? config.activities : []).filter(activeNow).sort((a,b) => Number(a.sort || 0) - Number(b.sort || 0));
    const requestedDetail = detailKeyFromUrl();
    state.detailId = state.activities.some((item) => item.id === requestedDetail) ? requestedDetail : '';
    mount(); loadReceipts();
    if (backdrop) backdrop.dataset.activityTemplate = ['cards','compact','spotlight'].includes(settings.template) ? settings.template : 'cards';
    const enabled = settings.enabled === true && state.activities.length > 0;
    statusPollingEnabled = enabled;
    if (toggle) { toggle.hidden = standalonePage || !enabled; document.body.classList.toggle('theme-has-activity', enabled); }
    if (standalonePage) {
      statusPollingEnabled = enabled;
      if (backdrop?.hidden) void openHall();
      if (enabled) {
        void checkStatuses();
        startStatusPolling();
      } else stopStatusPolling();
      return;
    }
    if (!enabled && backdrop && !backdrop.hidden) closeHall();
    if (enabled) {
      void checkStatuses();
      startStatusPolling();
    } else stopStatusPolling();
  }
  function checkStatuses() {
    if (statusCheckPromise) return statusCheckPromise;
    statusCheckPromise = (async () => {
      if (!state.config || !state.receipts.length) { updateBadge(); return; }
      const results = await Promise.all(state.receipts.map((item) => api(`/public/activity-submissions/${encodeURIComponent(item.token)}`).catch(() => null)));
      state.statuses = results.filter(Boolean); updateBadge();
      if (backdrop && !backdrop.hidden && (!applicationBackdrop || applicationBackdrop.hidden)) renderHall();
    })().finally(() => { statusCheckPromise = null; });
    return statusCheckPromise;
  }
  function stopStatusPolling() {
    window.clearInterval(statusPollTimer);
    statusPollTimer = 0;
  }
  function startStatusPolling() {
    stopStatusPolling();
    if (!statusPollingEnabled || document.hidden) return;
    statusPollTimer = window.setInterval(() => { void checkStatuses(); }, 60000);
  }
  function updateBadge() {
    if (!toggle) return;
    const count = state.statuses.filter((item) => item.notificationUnread).length;
    const badge = toggle.querySelector('b'); badge.hidden = count === 0; badge.textContent = String(Math.min(count,99));
    toggle.setAttribute('aria-label', count ? `活动大厅，有 ${count} 条审核通知` : '打开活动大厅');
  }
  function noticeHtml() {
    const rows = state.statuses.slice().sort((a,b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    if (!rows.length) return '';
    return '<section class="activity-notice-list"><strong>我的申请与审核通知</strong>' + rows.map((row) => {
      const label = row.status === 'APPROVED' ? '审核通过' : row.status === 'REJECTED' ? '审核未通过' : '等待审核';
      const cls = row.status === 'APPROVED' ? ' is-approved' : row.status === 'REJECTED' ? ' is-rejected' : '';
      return `<article class="activity-notice${cls}"><strong>${esc(row.activityTitle)} · ${label}</strong><span>${row.platformName ? `参与平台：${esc(row.platformName)}<br>` : ''}会员账号：${esc(row.memberAccount)}${row.reviewRemark ? `<br>审核说明：${esc(row.reviewRemark)}` : ''}</span></article>`;
    }).join('') + '</section>';
  }
  function pageHeadingHtml() {
    return `<section class="activity-page-filter"><div class="activity-page-filter__title"><span>ACTIVITIES</span><strong>活动精选</strong><small>${state.activities.length} 项可查看</small></div></section>`;
  }
  function renderHall() {
    if (!backdrop || !state.config) return;
    const settings = state.config.activitySettings || {};
    const title = backdrop.querySelector('.activity-hall-title strong');
    const subtitle = backdrop.querySelector('.activity-hall-title span');
    if (title) title.textContent = settings.title || '活动大厅';
    if (subtitle) subtitle.textContent = settings.subtitle || '提交会员账号参与活动，审核结果将在这里通知';
    const detail = state.detailId ? detailHtml(state.detailId) : '';
    if (detail) {
      backdrop.querySelector('.activity-hall-body').innerHTML = detail;
      return;
    }
    const cards = state.activities.map((item, index) => activityCover(item, item.id, index)).join('');
    const heading = standalonePage ? pageHeadingHtml() : '';
    backdrop.querySelector('.activity-hall-body').innerHTML = heading + noticeHtml() + (cards ? `<section class="activity-card-list">${cards}</section>` : '<div class="activity-empty">当前暂无活动</div>');
  }
  function renderApplication() {
    if (!applicationBackdrop) return false;
    const selected = state.activities.find((item) => item.id === state.selectedId);
    const form = selected
      ? `<form class="activity-apply-form" aria-label="${esc(selected.title)}申请信息"><input type="hidden" name="activityId" value="${esc(selected.id)}">${platformField()}<label>会员账号（必填）<input name="memberAccount" minlength="3" maxlength="120" autocomplete="username" placeholder="请输入参与活动的会员账号" required></label><label>申请备注（选填）<textarea name="note" maxlength="1000" placeholder="可填写充值时间、活动说明等便于审核的信息"></textarea></label><span class="activity-form-note">提交后由本站后台审核；审核通过或驳回后，本入口会显示站内通知。</span><span class="activity-feedback" role="status" aria-live="polite"></span><button class="activity-submit-button" type="submit">提交审核</button></form>`
      : '';
    if (!form) return false;
    applicationBackdrop.querySelector('.activity-application-title strong').textContent = '填写申请信息';
    applicationBackdrop.querySelector('.activity-application-title span').textContent = selected.title;
    applicationBackdrop.querySelector('.activity-application-body').innerHTML = form;
    return true;
  }
  function openApplication(trigger, selectedId) {
    state.selectedId = selectedId;
    if (!renderApplication()) { state.selectedId = ''; return; }
    applicationTrigger = trigger;
    applicationBackdrop.hidden = false;
    applicationBackdrop.removeAttribute('aria-hidden');
    document.body.classList.add('activity-application-open');
    const firstField = applicationBackdrop.querySelector('.activity-application-body select, .activity-application-body input, .activity-application-body textarea, .activity-application-body button');
    firstField?.focus({ preventScroll:true });
    backdrop.inert = true;
    backdrop.setAttribute('aria-hidden','true');
  }
  function closeApplication(restoreFocus = true) {
    if (!applicationBackdrop || applicationBackdrop.hidden) return;
    const trigger = applicationTrigger;
    applicationBackdrop.hidden = true;
    applicationBackdrop.setAttribute('aria-hidden','true');
    applicationBackdrop.querySelector('.activity-application-body').replaceChildren();
    document.body.classList.remove('activity-application-open');
    backdrop.inert = false;
    backdrop.removeAttribute('aria-hidden');
    applicationTrigger = null;
    state.selectedId = '';
    if (restoreFocus && trigger?.isConnected) trigger.focus({ preventScroll:true });
  }
  function trapModalFocus(event, container) {
    if (event.key !== 'Tab' || !container || container.hidden) return;
    const focusable = [...container.querySelectorAll('button:not([disabled]),select:not([disabled]),input:not([disabled]),textarea:not([disabled]),[href],[tabindex]:not([tabindex="-1"])')].filter((item) => !item.hidden && item.getAttribute('aria-hidden') !== 'true');
    if (!focusable.length) return;
    const first = focusable[0]; const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  function focusDetailTarget(id) {
    const target = [...(backdrop?.querySelectorAll('[data-activity-detail]') || [])].find((item) => item.dataset.activityDetail === id);
    target?.focus({ preventScroll:true });
  }
  function openDetail(_trigger, id, updateHistory = true) {
    const valid = state.activities.some((item) => item.id === id);
    if (!valid) return;
    state.detailId = id;
    if (standalonePage && updateHistory) history.pushState({ ngActivityDetail:id }, '', detailUrl(id));
    renderHall();
    backdrop?.querySelector('#activityDetailTitle')?.focus({ preventScroll:true });
    backdrop?.querySelector('.activity-hall-body')?.scrollTo({ top:0, behavior:'auto' });
  }
  function closeDetail(restoreFocus = true, updateHistory = true) {
    const previousId = state.detailId;
    if (!previousId) return;
    if (standalonePage && updateHistory && history.state?.ngActivityDetail) {
      history.back();
      return;
    }
    state.detailId = '';
    if (standalonePage && updateHistory) history.replaceState(null, '', '/offers/');
    renderHall();
    if (restoreFocus) focusDetailTarget(previousId);
  }
  async function openHall() {
    const page = document.querySelector('.page-shell');
    pageWasInert = Boolean(page?.inert);
    if (page) page.inert = true;
    backdrop.hidden = false; backdrop.removeAttribute('aria-hidden'); toggle?.setAttribute('aria-expanded','true'); document.body.classList.add('activity-hall-open'); state.selectedId = ''; renderHall();
    (backdrop.querySelector('.activity-hall-close') || backdrop.querySelector('[data-activity-detail]'))?.focus({ preventScroll:true });
    if (typeof window.NGTrackEvent === 'function') window.NGTrackEvent('activity-hall-open','hall|活动大厅');
    await checkStatuses(); renderHall();
    const unread = state.statuses.filter((row) => row.notificationUnread);
    await Promise.all(unread.map((row) => { const receipt = state.receipts.find((item) => item.id === row.id); return receipt ? api(`/public/activity-submissions/${encodeURIComponent(receipt.token)}/read`, { method:'POST', body:'{}' }).catch(() => null) : null; }));
    state.statuses.forEach((row) => { row.notificationUnread = false; }); updateBadge();
  }
  function closeHall() {
    if (!backdrop || backdrop.hidden) return;
    if (standalonePage) {
      location.assign('/discover/');
      return;
    }
    const page = document.querySelector('.page-shell');
    closeApplication(false);
    backdrop.hidden = true;
    backdrop.setAttribute('aria-hidden','true');
    toggle?.setAttribute('aria-expanded','false');
    document.body.classList.remove('activity-hall-open');
    state.detailId = '';
    if (page && !pageWasInert) page.inert = false;
    pageWasInert = false;
    toggle?.focus({ preventScroll:true });
  }
  function onHallClick(event) {
    const detailBack = event.target.closest('[data-activity-detail-back]');
    if (detailBack) {
      closeDetail();
      return;
    }
    const detailLink = event.target.closest('[data-activity-detail]');
    if (detailLink) {
      event.preventDefault();
      openDetail(detailLink, detailLink.dataset.activityDetail || '');
      return;
    }
    const button = event.target.closest('.activity-apply-button'); if (!button) return;
    openApplication(button, button.dataset.activityId || '');
  }
  async function onSubmit(event) {
    if (!event.target.matches('.activity-apply-form')) return;
    event.preventDefault(); const form = event.target; const button = form.querySelector('.activity-submit-button'); const feedback = form.querySelector('.activity-feedback'); const data = new FormData(form);
    if (button.disabled) return;
    button.disabled = true; button.textContent = '正在提交…'; feedback.textContent = '';
    try {
      const result = await api('/public/activity-submissions', { method:'POST', body: JSON.stringify({ activityId:data.get('activityId'), platformId:data.get('platformId'), memberAccount:data.get('memberAccount'), note:data.get('note') }) });
      if (typeof result?.id !== 'string' || !result.id.trim() || typeof result?.trackingToken !== 'string' || !result.trackingToken.trim()) {
        throw new Error('提交结果暂未确认，请先联系本站客服核实，避免重复提交。');
      }
      state.receipts.unshift({ id:result.id, token:result.trackingToken }); state.receipts = state.receipts.slice(0,20); saveReceipts();
      const currentForm = form.isConnected && applicationBackdrop.contains(form);
      if (currentForm) closeApplication(false);
      await checkStatuses(); renderHall();
      if (currentForm && !backdrop.hidden && applicationBackdrop.hidden) {
        (backdrop.querySelector('.activity-detail-claim') || backdrop.querySelector('.activity-hall-close'))?.focus({ preventScroll:true });
      }
    } catch (error) { feedback.textContent = error.message || '提交失败，请稍后重试'; button.disabled = false; button.textContent = '提交审核'; }
  }
  document.addEventListener('keydown', (event) => {
    if (applicationBackdrop && !applicationBackdrop.hidden) trapModalFocus(event, applicationBackdrop);
    else if (backdrop && !backdrop.hidden && !standalonePage) trapModalFocus(event, backdrop);
    if (event.key !== 'Escape') return;
    if (applicationBackdrop && !applicationBackdrop.hidden) closeApplication();
    else if (backdrop && !backdrop.hidden && !standalonePage) closeHall();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once:true }); else mount();
  window.addEventListener('ng-site-config-applied', applyConfig);
  window.addEventListener('popstate', () => {
    if (!standalonePage || !state.config) return;
    const requested = detailKeyFromUrl();
    const previous = state.detailId;
    const valid = state.activities.some((item) => item.id === requested);
    state.detailId = valid ? requested : '';
    renderHall();
    if (state.detailId) backdrop?.querySelector('#activityDetailTitle')?.focus({ preventScroll:true });
    else if (previous) focusDetailTarget(previous);
  });
  window.addEventListener('ng-ui-skin-change', () => { if (backdrop && !backdrop.hidden) renderHall(); });
  window.addEventListener('ng-theme-change', () => { if (backdrop && !backdrop.hidden) renderHall(); });
  if (!window.__NG_SITE_CONFIG__) window.setTimeout(applyConfig, 120); else applyConfig();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopStatusPolling();
    else if (statusPollingEnabled) { void checkStatuses(); startStatusPolling(); }
  });
  window.addEventListener('pagehide', stopStatusPolling);
  window.addEventListener('pageshow', startStatusPolling);
})();
