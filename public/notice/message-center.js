(() => {
  'use strict';
  if (window.__NG_MESSAGE_CENTER__) return;
  window.__NG_MESSAGE_CENTER__ = true;

  const API = window.__NAV_CONFIG__?.API_BASE_URL || '/api';
  const CATEGORIES = ['official', 'winning', 'interaction', 'system'];
  const LABELS = { official: '官方公告', winning: '中奖通知', interaction: '互动消息', system: '系统通知' };
  const PRIORITIES = { normal: '普通', important: '重要', high: '高优先级' };
  const $ = (id) => document.getElementById(id);
  let current = CATEGORIES.includes(new URLSearchParams(location.search).get('tab')) ? new URLSearchParams(location.search).get('tab') : 'official';
  let page = 1;
  let total = 0;
  let requestSequence = 0;
  let officialSeen = false;

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const token = () => window.NGMember?.getToken?.() || '';
  function fmtTime(value) {
    const date = new Date(value || '');
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  }
  function safeTarget(value) {
    const path = String(value || '');
    return /^\/(?!\/)[^\u0000-\u001f]*$/.test(path) ? path : '';
  }
  async function api(path, options = {}) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const auth = token();
    if (auth) headers.Authorization = 'Bearer ' + auth;
    try {
      const response = await fetch(API + path, { ...options, headers, credentials: 'same-origin', signal: controller.signal });
      let payload = null;
      try { payload = await response.json(); } catch (_) { /* empty response */ }
      if (!response.ok) {
        if (response.status === 401 && auth) window.NGMember?.expireSession?.(auth);
        const error = new Error(response.status === 401 ? '登录已失效，请重新登录' : payload?.message || '请求失败，请稍后重试');
        error.status = response.status;
        throw error;
      }
      return payload;
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('连接超时，请检查网络后重试');
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }
  function badgeValue(value) { const count = Math.max(0, Number(value) || 0); return count > 99 ? '99+' : String(count); }
  function applyCounts(counts = {}) {
    const unread = Math.max(0, Number(counts.unread) || 0);
    $('ng-message-total').textContent = unread ? `${unread} 条未读消息` : '消息均已读';
    CATEGORIES.forEach((category) => {
      const badge = document.querySelector(`[data-message-badge="${category}"]`);
      const count = Math.max(0, Number(counts[category]) || 0);
      if (!badge) return;
      badge.textContent = count ? badgeValue(count) : '';
      badge.hidden = count < 1;
    });
    $('ng-message-all-read').hidden = unread < 1;
    const currentUnread = Math.max(0, Number(counts[current]) || 0);
    $('ng-message-category-read').hidden = currentUnread < 1;
  }
  async function loadSummary() {
    if (!token()) {
      applyCounts({});
      $('ng-message-total').textContent = '登录后查看个人消息';
      return null;
    }
    try {
      const counts = await api('/member/notifications/summary');
      applyCounts(counts);
      return counts;
    } catch (_) {
      $('ng-message-total').textContent = '未读状态暂不可用';
      return null;
    }
  }
  function actorHtml(item) {
    if (item.actor && window.NGIdentity) return `<div class="ng-message-actor">${window.NGIdentity.render(item.actor, { className: 'ng-message-public-identity' })}</div>`;
    const name = item.data?.actorName;
    return name ? `<span class="ng-message-actor">${esc(name)}</span>` : '';
  }
  function rewardHtml(item) {
    if (!item.reward) return '';
    const status = item.reward.status === 'CLAIMED' ? '已领取' : item.reward.status === 'EXPIRED' ? '已过期' : '待领取';
    return `<div class="ng-message-reward"><strong>${esc(item.reward.title || '中奖奖励')}</strong> · ${esc(status)}${item.reward.detail ? `<br>${esc(item.reward.detail)}` : ''}</div>`;
  }
  function itemHtml(item) {
    const priority = ['normal', 'important', 'high'].includes(item.priority) ? item.priority : 'normal';
    const target = safeTarget(item.targetUrl);
    const action = item.reward?.status === 'CLAIMED' ? '查看详情' : item.actionLabel;
    return `<article class="ng-message-item ${item.readAt ? 'is-read' : 'is-unread'} ${priority === 'high' ? 'is-high' : ''}" data-message-id="${esc(item.id)}"${target ? ` data-message-target="${esc(target)}"` : ''} tabindex="0" role="link" aria-label="${esc(item.title)}">
      <span class="ng-message-item__state" aria-hidden="true"></span>
      <div class="ng-message-item__main">
        <div class="ng-message-item__head"><strong>${esc(item.title)}</strong>${priority !== 'normal' ? `<span class="ng-message-priority">${esc(PRIORITIES[priority])}</span>` : ''}</div>
        ${item.content ? `<p>${esc(item.content)}</p>` : ''}
        ${rewardHtml(item)}
        <div class="ng-message-item__meta">${actorHtml(item)}<time datetime="${esc(item.createdAt || '')}">${esc(fmtTime(item.createdAt))}</time>${target ? `<span class="ng-message-action">${esc(action || '查看详情')}</span>` : ''}</div>
      </div>
      <span class="ng-message-item__arrow" aria-hidden="true">›</span>
    </article>`;
  }
  function loginState() {
    $('ng-message-category-summary').textContent = `${LABELS[current]} · 登录后查看`;
    $('ng-message-list').innerHTML = '<div class="ng-message-login"><strong>登录后查看个人消息</strong>中奖结果、评论回复与系统提醒会安全保存在这里。<button type="button" id="ng-message-login">登录 / 注册</button></div>';
    $('ng-message-login').addEventListener('click', () => window.NGMember?.openAuth?.());
  }
  function bindItems() {
    $('ng-message-list').querySelectorAll('[data-message-id]').forEach((node) => {
      if (node.dataset.bound === '1') return;
      node.dataset.bound = '1';
      const open = async () => {
        if (node.dataset.opening === '1') return;
        node.dataset.opening = '1';
        const target = safeTarget(node.dataset.messageTarget);
        if (node.classList.contains('is-unread')) {
          await api('/member/notifications/' + encodeURIComponent(node.dataset.messageId) + '/read', { method: 'POST' }).catch(() => undefined);
          node.classList.remove('is-unread');
          node.classList.add('is-read');
        }
        if (target) location.assign(window.NGAppShell?.siteAwareHref?.(target) || target);
        else { node.dataset.opening = ''; await Promise.all([loadSummary(), loadMessages()]); }
      };
      node.addEventListener('click', (event) => {
        if (event.target.closest('a')) {
          if (node.classList.contains('is-unread')) api('/member/notifications/' + encodeURIComponent(node.dataset.messageId) + '/read', { method: 'POST' }).catch(() => undefined);
          return;
        }
        if (!event.target.closest('button')) open();
      });
      node.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
    });
    const more = $('ng-message-more');
    if (more) more.addEventListener('click', () => { page += 1; loadMessages(true); });
  }
  async function loadMessages(append = false) {
    if (current === 'official') return;
    if (!token()) { loginState(); return; }
    const sequence = ++requestSequence;
    const list = $('ng-message-list');
    list.setAttribute('aria-busy', 'true');
    if (!append) list.innerHTML = '<div class="ng-message-state">正在加载消息，请稍候…</div>';
    try {
      const data = await api(`/member/notifications?category=${encodeURIComponent(current)}&page=${page}&limit=20`);
      if (sequence !== requestSequence) return;
      total = Number(data.total) || 0;
      applyCounts(data.counts || {});
      $('ng-message-category-summary').textContent = `${LABELS[current]} · 共 ${total} 条${data.counts?.[current] ? ` · ${data.counts[current]} 条未读` : ''}`;
      const rows = Array.isArray(data.items) ? data.items.map(itemHtml).join('') : '';
      if (append) {
        list.querySelector('#ng-message-more')?.remove();
        list.querySelector('.ng-message-list')?.insertAdjacentHTML('beforeend', rows);
      } else list.innerHTML = rows ? `<div class="ng-message-list">${rows}</div>` : '<div class="ng-message-state">当前分类暂无消息</div>';
      if (page * 20 < total) list.insertAdjacentHTML('beforeend', '<button type="button" class="ng-message-more" id="ng-message-more">加载更多</button>');
      bindItems();
    } catch (error) {
      if (sequence === requestSequence) {
        list.innerHTML = `<div class="ng-message-state"><strong>${esc(error.message || '消息加载失败')}</strong><button type="button" id="ng-message-retry">重新加载</button></div>`;
        $('ng-message-retry')?.addEventListener('click', () => loadMessages());
      }
    } finally {
      if (sequence === requestSequence) list.setAttribute('aria-busy', 'false');
    }
  }
  async function markAll(category) {
    if (!token()) return;
    const button = category === 'all' ? $('ng-message-all-read') : $('ng-message-category-read');
    button.disabled = true;
    try {
      await api('/member/notifications/read-all', { method: 'POST', body: JSON.stringify({ category }) });
      await Promise.all([loadSummary(), current === 'official' ? Promise.resolve() : loadMessages()]);
    } finally { button.disabled = false; }
  }
  async function show(category, updateUrl = true) {
    current = CATEGORIES.includes(category) ? category : 'official';
    page = 1;
    requestSequence += 1;
    document.querySelectorAll('[data-message-tab]').forEach((tab) => {
      const active = tab.dataset.messageTab === current;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    const official = current === 'official';
    $('ng-message-official').hidden = !official;
    $('ng-message-personal').hidden = official;
    if (updateUrl) {
      const url = new URL(location.href);
      url.searchParams.set('tab', current);
      if (!official) url.hash = '';
      history.replaceState(null, '', url);
    }
    const counts = await loadSummary();
    if (official) {
      $('ng-message-category-summary').textContent = `${LABELS.official}${counts?.official ? ` · ${counts.official} 条未读` : ' · 已查看'}`;
      if (token() && counts?.official && !officialSeen) {
        officialSeen = true;
        await api('/member/notifications/read-all', { method: 'POST', body: JSON.stringify({ category: 'official' }) }).catch(() => undefined);
        await loadSummary();
        $('ng-message-category-summary').textContent = '官方公告 · 已查看';
      }
    } else await loadMessages();
  }

  document.querySelectorAll('[data-message-tab]').forEach((tab) => tab.addEventListener('click', () => show(tab.dataset.messageTab)));
  $('ng-message-category-read').addEventListener('click', () => markAll(current));
  $('ng-message-all-read').addEventListener('click', () => markAll('all'));
  window.addEventListener('popstate', () => show(new URLSearchParams(location.search).get('tab') || 'official', false));
  window.addEventListener('ng-member-change', () => { officialSeen = false; show(current, false); });
  show(current, false);
})();
