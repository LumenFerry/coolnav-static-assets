(() => {
  'use strict';
  if (window.__NG_RANK_PAGE__) return;
  window.__NG_RANK_PAGE__ = true;

  const { request: api, number: formatNumber } = window.NGCommunity;
  let view = 'current';
  let refreshTimer = null;
  let rankCountdownTimer = null;
  let pageActive = true;
  let loaded = false;
  let boardSequence = 0;
  let prizeView = 'current';
  let prizeState = 'loading';
  let prizeBoardStatus = 'PENDING';
  let currentPrizes = [];
  let listExpanded = false;
  let lastBoardKey = '', lastBoardSignature = '';
  let lastPrizeSignature = '';
  const rankMarkup = new WeakMap();
  const rankKey = item => String(item.identity?.handle || '');
  const viewNames = { current: '本期实时榜', previous: '上期战神榜' };

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  const $ = (id) => document.getElementById(id);

  function stopRankCountdown() {
    if (rankCountdownTimer) clearInterval(rankCountdownTimer);
    rankCountdownTimer = null;
  }

  function startRankCountdown(periodLabel, endValue) {
    stopRankCountdown();
    const end = Date.parse(endValue || '');
    const target = $('ng-rank-period-state');
    if (!Number.isFinite(end)) {
      target.textContent = `${periodLabel} · 实时榜单 · 定榜时间同步中`;
      return;
    }
    const tick = () => {
      if (!pageActive || document.hidden || view !== 'current') return;
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      if (seconds <= 0) {
        target.textContent = `${periodLabel} · 实时榜单 · 等待定榜结算`;
        stopRankCountdown();
        return;
      }
      const days = Math.floor(seconds / 86400);
      const hours = String(Math.floor((seconds % 86400) / 3600)).padStart(2, '0');
      const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
      const remainingSeconds = String(seconds % 60).padStart(2, '0');
      target.textContent = `${periodLabel} · 实时榜单 · 距离定榜 ${days ? `${days}天 ` : ''}${hours}:${minutes}:${remainingSeconds}`;
    };
    tick();
    rankCountdownTimer = setInterval(tick, 1000);
  }

  function setState(kind, message) {
    const emptyTitle = view === 'previous' ? '上期暂无已公布的战神榜' : '本期暂无上榜记录';
    window.NGCommunity.state($('ng-rank-state'), kind, { loading: '正在加载榜单', empty: emptyTitle, error: '榜单暂时无法加载' }[kind], message, kind === 'error' ? () => loadBoard() : null);
  }

  function prizeRows() {
    const rows = currentPrizes.filter((item) => Number.isInteger(Number(item?.rank)) && Number(item.rank) >= 1 && Number(item.rank) <= 10)
      .sort((left, right) => Number(left.rank) - Number(right.rank))
      .map((item) => ({ ...item, from: Number(item.rank), to: Number(item.rank) }));
    const fourthToTenth = Array.from({ length: 7 }, (_, index) => rows.find((item) => item.from === index + 4));
    const amount = fourthToTenth[0]?.rewards?.[0]?.amount;
    const sameCash = fourthToTenth.every((item) => item && item.rewards?.length === 1 && item.rewards[0].type === 'CASH' &&
      Number(item.rewards[0].amount) > 0 && Number(item.rewards[0].amount) === Number(amount));
    if (!sameCash) return rows;
    return rows.filter((item) => item.from < 4 || item.from > 10).concat({ ...fourthToTenth[0], from: 4, to: 10 })
      .sort((left, right) => left.from - right.from);
  }

  function renderPrizeRules() {
    const signature = JSON.stringify([prizeView, prizeState, prizeBoardStatus, currentPrizes]);
    if (signature === lastPrizeSignature) return;
    lastPrizeSignature = signature;
    const previous = prizeView === 'previous';
    $('ng-rank-rules-label').textContent = previous ? '上期结榜奖励' : '本期奖励规则';
    $('ng-rank-prize-title').textContent = previous ? '上期结榜奖励' : '本期奖励规则';
    $('ng-rank-prize-period').textContent = previous
      ? '上期战神榜 · 仅展示已正式结榜的实际奖品'
      : '本期实时榜 · 奖励以结榜时的后台配置为准';
    const list = $('ng-rank-prize-list');
    if (prizeState === 'loading') {
      list.innerHTML = `<div class="ng-rank-prize-state" role="status">正在读取${previous ? '上期结榜奖励' : '本期奖励规则'}…</div>`;
      return;
    }
    if (prizeState === 'error') {
      list.innerHTML = '<div class="ng-rank-prize-state" role="alert">奖励规则暂无法加载。<button type="button" id="ng-rank-prize-retry">重新加载</button></div>';
      $('ng-rank-prize-retry').addEventListener('click', () => loadBoard(true));
      return;
    }
    const rows = prizeRows();
    if (!rows.length) {
      const message = previous
        ? prizeBoardStatus === 'PENDING' ? '上期暂无结榜记录，暂无已确认奖品。' : '上期已结榜，暂无已公布的名次奖品。'
        : '本期暂未配置名次奖励。';
      list.innerHTML = `<div class="ng-rank-prize-state">${message}</div>`;
      return;
    }
    list.innerHTML = rows.map((item) => {
      const rewards = Array.isArray(item.rewards) ? item.rewards : [];
      const primary = rewards.find((reward) => reward.type === 'CASH') || rewards.find((reward) => reward.type === 'PLATFORM_BONUS') || rewards[0];
      const extra = rewards.filter((reward) => reward !== primary);
      const place = item.from === item.to ? `第 ${item.from} 名` : `第 ${item.from}–${item.to} 名`;
      const reward = primary?.type === 'CASH' ? `${esc(primary.amount)} <small>CNY</small>`
        : primary?.type === 'PLATFORM_BONUS' ? `${esc(primary.amount)} <small>元彩金</small>`
          : esc(primary?.title || item.prizeName || '本期奖励');
      const detail = item.from === item.to ? `${viewNames[prizeView]}第 ${item.from} 名奖励` : `${viewNames[prizeView]}第 ${item.from} 至 ${item.to} 名奖励`;
      return `<div class="ng-rank-prize-card"><span class="ng-rank-prize-place">${place}</span><strong class="ng-rank-prize-value">${reward}</strong><span class="ng-rank-prize-detail">${detail}</span>${extra.length ? `<ul class="ng-rank-prize-extra">${extra.map((reward) => `<li>${esc(reward.title || '')}</li>`).join('')}</ul>` : ''}</div>`;
    }).join('') + `<p class="ng-rank-prize-note">现金与彩金奖励需提交收款资料并由后台人工审核发放；其他奖励按其类型领取。${previous ? '上述为上期已结榜奖品。' : '最终奖品以结榜时配置为准。'}</p>`;
  }

  function openPrizeRules() {
    renderPrizeRules();
    const dialog = $('ng-rank-prize-dialog');
    if (dialog.open) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.open = true;
    $('ng-rank-rules-close').focus();
  }

  function closePrizeRules() {
    const dialog = $('ng-rank-prize-dialog');
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.open = false;
    $('ng-rank-rules-open').focus();
  }

  async function loadBoard(silent = false) {
    const sequence = ++boardSequence;
    const requestedView = view;
    if (!silent || prizeView !== requestedView) {
      prizeView = requestedView;
      prizeState = 'loading';
      prizeBoardStatus = 'PENDING';
      currentPrizes = [];
      renderPrizeRules();
    }
    if (!silent) {
      setState('loading', requestedView === 'previous' ? '正在读取上期已结算周榜，请稍候' : '正在整理本期试玩积分，请稍候');
      $('ng-rank-podium').hidden = true;
      $('ng-rank-list').innerHTML = '';
    }
    renderMine(sequence, requestedView);
    try {
      const data = await api('/public/rank/board?period=week&limit=50' + (requestedView === 'previous' ? '&view=previous' : ''));
      if (sequence !== boardSequence || !pageActive) return;
      if (!Array.isArray(data?.items)) throw new Error('榜单数据暂不可用，请重试');
      prizeView = requestedView;
      prizeBoardStatus = String(data.status || 'PENDING');
      currentPrizes = Array.isArray(data.prizes) ? data.prizes : [];
      prizeState = 'ready';
      renderPrizeRules();
      const periodLabel = String(data.periodKey || '').trim() || (requestedView === 'previous' ? '上期' : '本期');
      if (requestedView === 'previous') {
        stopRankCountdown();
        $('ng-rank-period-state').textContent = `${periodLabel} · ${data.status === 'PENDING' ? '尚无正式结榜记录' : '上期已结算周榜'}`;
      } else {
        startRankCountdown(periodLabel, data.window?.end);
      }
      if (!data.items.length) {
        lastBoardKey = ''; lastBoardSignature = '';
        $('ng-rank-podium').hidden = true;
        $('ng-rank-list').innerHTML = '';
        listExpanded = false;
        setState('empty', requestedView === 'previous'
          ? '仅展示上一期正式结算的周榜；暂无已公布记录。'
          : '参与试玩后，符合条件的积分记录将在这里展示。');
        return;
      }
      $('ng-rank-state').innerHTML = '';
      $('ng-rank-state').hidden = true;
      $('ng-rank-state').setAttribute('aria-busy', 'false');
      const boardKey = `${requestedView}:${periodLabel}`;
      const signature = JSON.stringify(data.items);
      if (silent && boardKey === lastBoardKey && signature === lastBoardSignature) return;
      const previous = silent && boardKey === lastBoardKey ? window.NGMotion?.captureRank($('ng-rank-board')) : null;
      renderPodium(data.items.slice(0, 3), requestedView);
      renderList(data.items.slice(3, 50));
      window.NGMotion?.rankChanges($('ng-rank-board'), previous);
      lastBoardKey = boardKey; lastBoardSignature = signature;
    } catch (error) {
      if (sequence !== boardSequence || !pageActive) return;
      lastBoardKey = ''; lastBoardSignature = '';
      prizeView = requestedView;
      prizeState = 'error';
      prizeBoardStatus = 'PENDING';
      currentPrizes = [];
      stopRankCountdown();
      renderPrizeRules();
      setState('error', error.message || '榜单数据异常，请稍后重试');
    }
  }

  function renderPodium(top, requestedView) {
    const podium = $('ng-rank-podium');
    const visualOrder = top.length === 3 ? [top[1], top[0], top[2]] : top;
    const places = {
      1: { className: 'is-first', title: '冠军', asset: 'first', primary: '#f4c44e', secondary: '#fff1a8' },
      2: { className: 'is-second', title: '亚军', asset: 'second', primary: '#c6d3e3', secondary: '#7ea8df' },
      3: { className: 'is-third', title: '季军', asset: 'third', primary: '#dd9865', secondary: '#ffbc84' }
    };
    podium.dataset.count = String(top.length);
    podium.setAttribute('aria-label', `${viewNames[requestedView]}前三名，共 ${top.length} 人`);
    reconcileRankMarkup(podium, visualOrder.map((item) => {
      const rank = Number(item.rank);
      const place = places[rank] || { className: '', title: `第 ${esc(item.rank)} 名`, asset: 'third' };
      const points = Number(item.points) || 0;
      const profit = `${points > 0 ? '+' : ''}${formatNumber(points)}`;
      const rankIdentity = item.identity && place.asset ? {
        ...item.identity,
        frame: `rank-${place.asset}-v4`,
        frameStyle: {
          key: `rank-${place.asset}-v4`,
          name: `${place.title}专属头像框`,
          effect: 'none',
          primaryColor: place.primary,
          secondaryColor: place.secondary,
          assetUrl: `/identity-assets/rank/frame-${place.asset}-static-v2.webp`
        }
      } : item.identity;
      return `
        <article class="ng-rank-podium-card ${place.className}" data-rank-key="${esc(rankKey(item))}" data-rank="${esc(item.rank)}" data-points="${points}" aria-label="${place.title}，${esc(item.nickname)}，净盈利 ${profit} 积分">
          <div class="ng-rank-podium-plaque">
            <div class="ng-rank-podium-identity">${window.NGIdentity?.render(rankIdentity) || `<span class="ng-rank-podium-name">${esc(item.nickname)}</span>`}</div>
            <span class="ng-rank-podium-points"><small>净盈利</small><strong data-rank-value>${profit}</strong><em>积分</em></span>
          </div>
          <span class="ng-rank-pedestal-art" aria-hidden="true"><img src="/identity-assets/rank/pedestal-${place.asset}-static-v2.webp" alt="" loading="eager" decoding="async">
          </span>
        </article>`;
    }).join(''));
    podium.hidden = false;
  }

  function renderList(items) {
    const list = $('ng-rank-list');
    const row = (item) => `
      <div class="ng-rank-row${item.isMine ? ' is-mine' : ''}" data-rank-key="${esc(rankKey(item))}" data-rank="${esc(item.rank)}" data-points="${Number(item.points) || 0}">
        <span class="ng-rank-no">${esc(item.rank)}</span>
        <span class="ng-rank-name">${window.NGIdentity?.render(item.identity) || esc(item.nickname)}${item.isMine ? '（我）' : ''}</span>
        <span class="ng-rank-points"><span data-rank-value>${formatNumber(item.points)}</span><small>净盈利积分</small></span>
      </div>`;
    const visible = items.filter((item) => Number(item.rank) <= 10);
    const extra = items.filter((item) => Number(item.rank) > 10);
    reconcileRankMarkup(list, visible.map(row).join('') + (extra.length
      ? `<div class="ng-rank-extra" id="ng-rank-extra" hidden>${extra.map(row).join('')}</div><button type="button" class="ng-rank-more" id="ng-rank-more" aria-controls="ng-rank-extra" aria-expanded="false">查看更多（${extra.length} 人）</button>`
      : ''));
    if (!extra.length) { listExpanded = false; return; }
    const more = $('ng-rank-more');
    const extraList = $('ng-rank-extra');
    function syncExpansion() {
      extraList.hidden = !listExpanded;
      more.setAttribute('aria-expanded', String(listExpanded));
      more.textContent = listExpanded ? '收起' : `查看更多（${extra.length} 人）`;
    }
    if (!more.dataset.rankToggleBound) {
      more.dataset.rankToggleBound = 'true';
      more.addEventListener('click', () => { listExpanded = !listExpanded; syncExpansion(); });
    }
    syncExpansion();
  }

  // Reuse unchanged public-handle rows and their identity/focus/listeners.
  // Only changed content is replaced; rank/point changes patch existing nodes.
  function reconcileRankMarkup(container, markup) {
    const template = document.createElement?.('template');
    if (!template?.content) { container.innerHTML = markup; return; }
    template.innerHTML = markup;
    const key = node => node.dataset.rankKey || node.id || node.dataset.rank || '';
    const current = new Map(Array.from(container.children).map(node => [key(node), node]));
    const wanted = [];
    for (const next of template.content.children) {
      let old = current.get(key(next));
      if (next.id === 'ng-rank-extra') {
        if (!old) old = next.cloneNode(false);
        reconcileRankMarkup(old, next.innerHTML);
        wanted.push(old);
        continue;
      }
      const shape = next.cloneNode(true);
      shape.removeAttribute('data-rank'); shape.removeAttribute('data-points');
      if (next.dataset.rankKey) shape.removeAttribute('aria-label');
      shape.querySelectorAll('[data-rank-value],.ng-rank-no').forEach(value => { value.textContent = ''; });
      const signature = shape.outerHTML;
      if (old && rankMarkup.get(old) === signature) {
        for (const attribute of ['data-rank', 'data-points', 'aria-label']) {
          if (next.hasAttribute(attribute)) old.setAttribute(attribute, next.getAttribute(attribute));
        }
        for (const selector of ['[data-rank-value]', '.ng-rank-no']) {
          const source = next.querySelector(selector), target = old.querySelector(selector);
          if (source && target && source.textContent !== target.textContent) target.textContent = source.textContent;
        }
      } else {
        old = next;
        rankMarkup.set(old, signature);
      }
      wanted.push(old);
    }
    for (const [index, node] of wanted.entries()) {
      if (container.children[index] !== node) container.insertBefore(node, container.children[index] || null);
    }
    for (const node of Array.from(container.children)) if (!wanted.includes(node)) node.remove();
  }

  async function renderMine(sequence, requestedView) {
    const section = $('ng-rank-mine');
    const body = $('ng-rank-mine-body');
    const profile = window.NGMember ? window.NGMember.getProfile() : null;
    if (!window.NGMember || !window.NGMember.getToken() || !profile) {
      section.hidden = false;
      $('ng-rank-rewards').hidden = true;
      body.innerHTML = `<div class="ng-rank-mine-card ng-rank-mine-card--guest"><div class="ng-rank-mine-main"><h3>我的${requestedView === 'previous' ? '上期' : '本期'}排名</h3><strong class="ng-rank-mine-placement">登录后查看</strong></div><div class="ng-rank-mine-side"><span class="ng-rank-mine-progress">登录后查看${requestedView === 'previous' ? '上期已结算周榜名次' : '本期名次与已结算投注进度'}</span><button type="button" class="ng-community-button ng-community-button--primary" id="ng-rank-login-btn">立即登录</button></div></div>`;
      $('ng-rank-login-btn').addEventListener('click', () => window.NGMember?.openAuth());
      return;
    }
    try {
      const mine = await api('/member/rank/mine?period=week' + (requestedView === 'previous' ? '&view=previous' : ''), { headers: { Authorization: 'Bearer ' + window.NGMember.getToken() } });
      if (sequence !== boardSequence || !pageActive) return;
      section.hidden = false;
      let progress;
      let placement;
      if (requestedView === 'previous') {
        progress = mine.status === 'PENDING' ? '上期尚无正式结榜记录' : '仅展示上期正式结算的周榜结果';
        placement = mine.me?.rank ? `第 ${esc(mine.me.rank)} 名`
          : mine.status === 'PENDING' ? '暂无结榜记录'
            : Number(mine.me?.settledRounds) >= 1 ? '未进入前十名' : '上期未参赛';
      } else {
        const settled = Number(mine.me?.settledRounds);
        const required = Number(mine.me?.requiredRounds);
        const knownProgress = Number.isInteger(settled) && settled >= 0 && Number.isInteger(required) && required >= 1;
        progress = !knownProgress ? '已结算投注进度暂不可用'
          : settled < required ? `完成 ${required} 笔已结算投注后参与排名（${settled}/${required}）`
            : `已完成 ${settled} 笔已结算投注，参与本期排名`;
        placement = mine.me?.rank ? `第 ${esc(mine.me.rank)} 名` : '暂未上榜';
      }
      body.innerHTML = `
        <div class="ng-rank-mine-card">
          <div class="ng-rank-mine-main"><h3>我的${requestedView === 'previous' ? '上期' : '本期'}排名</h3><strong class="ng-rank-mine-placement">${placement}</strong><span class="ng-rank-mine-name">${esc(profile.nickname || profile.username)}</span></div>
          <div class="ng-rank-mine-side"><span class="ng-rank-mine-progress">${esc(progress)}</span><span class="ng-rank-mine-score">${esc(mine.periodKey || '')}${requestedView === 'previous' && mine.status === 'PENDING' ? '' : ` · ${requestedView === 'previous' ? '上期' : '本期'}净盈利 ${formatNumber(mine.me?.points || 0)} 积分`}</span></div>
        </div>`;
    } catch {
      if (sequence !== boardSequence || !pageActive) return;
      section.hidden = false;
      window.NGCommunity.state(body, 'error', '个人排名暂不可用', '请稍后重新加载', () => renderMine(boardSequence, view));
    }
    loadRewards();
  }

  async function loadRewards() {
    const token = window.NGMember?.getToken?.();
    if (!token) return;
    try {
      const rewards = await api('/member/rank/rewards', { headers: { Authorization: 'Bearer ' + token } });
      if (token !== window.NGMember?.getToken?.() || !pageActive) return;
      const section = $('ng-rank-rewards');
      if (!rewards.length) { section.hidden = true; return; }
      section.hidden = false;
      const root = $('ng-rank-rewards-body');
      root.innerHTML = rewards.map((reward) => window.NGMemberRewards.row(reward)).join('');
      window.NGMemberRewards.bind(root, rewards, loadRewards);
    } catch {
      $('ng-rank-rewards').hidden = true;
    }
  }

  function scheduleRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (pageActive && !document.hidden) loadBoard(true);
      if (pageActive) scheduleRefresh();
    }, 60_000);
  }

  document.querySelectorAll('.ng-rank-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      if (view === tab.dataset.view) return;
      document.querySelectorAll('.ng-rank-tab').forEach((node) => {
        node.classList.toggle('active', node === tab);
        node.setAttribute('aria-selected', String(node === tab));
        node.tabIndex = node === tab ? 0 : -1;
      });
      $('ng-rank-board').setAttribute('aria-labelledby', tab.id);
      view = tab.dataset.view;
      listExpanded = false;
      stopRankCountdown();
      loadBoard();
    });
    tab.addEventListener('keydown', event => {
      const tabs = [...document.querySelectorAll('.ng-rank-tab')];
      const index = tabs.indexOf(tab);
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault(); tabs[next].focus(); tabs[next].click();
    });
  });

  $('ng-rank-rules-open').addEventListener('click', openPrizeRules);
  $('ng-rank-rules-close').addEventListener('click', closePrizeRules);
  $('ng-rank-prize-dialog').addEventListener('click', (event) => { if (event.target === $('ng-rank-prize-dialog')) closePrizeRules(); });
  $('ng-rank-prize-dialog').addEventListener('cancel', (event) => { event.preventDefault(); closePrizeRules(); });

  window.addEventListener('ng-member-change', () => {
    if (loaded) loadBoard();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopRankCountdown();
    else if (loaded) loadBoard(true);
  });
  window.addEventListener('pagehide', () => { pageActive = false; boardSequence++; if (refreshTimer) clearTimeout(refreshTimer); stopRankCountdown(); });
  window.addEventListener('pageshow', event => { if (event.persisted) { pageActive = true; loadBoard(true); scheduleRefresh(); } });

  loadBoard();
  loaded = true;
  scheduleRefresh();
})();
