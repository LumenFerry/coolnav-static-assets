(() => {
  'use strict';
  if (window.__NG_LOTTERY_PAGE__) return;
  window.__NG_LOTTERY_PAGE__ = true;

  const { request: api } = window.NGCommunity;
  let refreshTimer = null;
  let countdownTimer = null;
  let pageActive = true;
  let joining = false;
  let loadingIssue = false;
  let currentIssue = null;
  let issueLoadFailed = false;
  let issueSignature = '';
  let ticketDates = new Set();
  let ticketState = 'loading';
  let ticketRequestId = 0;
  let historyRows = [];
  let historyExpanded = false;
  let taskRequestId = 0;
  let taskSignature = '';
  let taskClaimingKey = '';
  let inviteLinkBusy = false;
  let currentTasks = null;
  const messageParams = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const messageTarget = { issue: messageParams.get('issue') || '', reward: messageParams.get('reward') || '' };

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  const $ = (id) => document.getElementById(id);

  function openPrizeDialog() {
    const dialog = $('ng-lottery-prizes-dialog');
    if (dialog.open) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.open = true;
    $('ng-lottery-prizes-close').focus();
  }

  function closePrizeDialog() {
    const dialog = $('ng-lottery-prizes-dialog');
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.open = false;
    $('ng-lottery-prizes-open').focus();
  }

  const STATUS_LABEL = { OPEN: '参与中', CLOSED: '已封盘', DRAWN: '已开奖', FAILED: '开奖延迟' };
  const STATUS_CLASS = { OPEN: '', CLOSED: 'is-closed', DRAWN: 'is-drawn', FAILED: 'is-failed' };

  function focusMessageTicket() {
    if (!messageTarget.issue && !messageTarget.reward) return;
    const selector = messageTarget.reward
      ? `[data-lottery-reward="${CSS.escape(messageTarget.reward)}"]`
      : `[data-lottery-issue="${CSS.escape(messageTarget.issue)}"]`;
    const target = document.querySelector(selector);
    if (!target) return;
    target.classList.add('is-message-target');
    target.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function fmtCountdown(seconds) {
    if (seconds <= 0) return '00:00:00';
    const h = String(Math.floor(seconds / 3600)).padStart(2, '0');
    const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
    const s = String(seconds % 60).padStart(2, '0');
    return h + ':' + m + ':' + s;
  }

  function ballsHtml(numbers, hitSet) {
    return '<div class="ng-lottery-numbers">' + (numbers || []).map((number) =>
      '<span class="ng-lottery-ball' + (hitSet && hitSet.has(Number(number)) ? ' is-hit' : '') + '">' + esc(number) + '</span>').join('') + '</div>';
  }

  async function loadIssue() {
    if (loadingIssue || joining || !pageActive) return;
    loadingIssue = true;
    issueLoadFailed = false;
    if (!issueSignature) window.NGCommunity.state($('ng-lottery-hero'), 'loading', '正在加载本期信息', '请稍候');
    try {
      const issue = await api('/public/lottery-daily/issue');
      if (!pageActive) return;
      if (!issue || !STATUS_LABEL[issue.status] || !Number.isFinite(Date.parse(issue.closeAt)) || !Number.isFinite(Date.parse(issue.drawAt))) throw new Error('期次信息暂时不可用，请重试');
      currentIssue = issue;
      const signature = JSON.stringify([issue.dateKey, issue.status, issue.closeAt, issue.drawAt, issue.numbers]);
      if (signature !== issueSignature) { renderIssue(issue); issueSignature = signature; }
    } catch (error) {
      if (!pageActive) return;
      issueLoadFailed = true;
      issueSignature = '';
      clearInterval(countdownTimer);
      window.NGCommunity.state($('ng-lottery-hero'), 'error', '期次暂时无法加载', error.message || '请检查网络后重试', loadIssue);
      updateFreeTicketCard();
    } finally { loadingIssue = false; $('ng-lottery-hero').setAttribute('aria-busy', 'false'); }
  }

  function renderIssue(issue) {
    const hero = $('ng-lottery-hero');
    const statusLabel = STATUS_LABEL[issue.status] || issue.status;
    let action = '';
    if (issue.status === 'OPEN') {
      action = '<button type="button" class="ng-lottery-join ng-community-button ng-community-button--primary" id="ng-lottery-join">立即参与</button><p class="ng-lottery-tip" id="ng-lottery-join-tip" role="status">登录后即可免费参与，参与资格以账户状态为准</p>';
    } else if (issue.status === 'CLOSED') {
      action = '<p class="ng-lottery-tip">本期已封盘，等待 ' + new Date(issue.drawAt).toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' }) + '（北京时间）开奖</p>';
    } else if (issue.status === 'DRAWN') {
      action = '<p class="ng-lottery-tip">本期已开奖，请在“我的彩票”查看中奖状态与奖励领取方式。</p>';
    } else {
      action = '<p class="ng-lottery-tip">开奖数据延迟，系统将自动重试，请稍后再看</p>';
    }
    hero.innerHTML = `
      <div class="ng-lottery-date">第 ${esc(issue.dateKey)} 期 · 每日 22:05 开奖（北京时间）</div>
      <span class="ng-lottery-status ${STATUS_CLASS[issue.status] || ''}">${esc(statusLabel)}</span>
      <div class="ng-lottery-countdown"><span id="ng-lottery-countdown">--:--:--</span><small id="ng-lottery-countdown-label">加载中</small></div>
      ${issue.status === 'DRAWN' && Array.isArray(issue.numbers) ? ballsHtml(issue.numbers) : ''}
      ${action}
    `;
    startCountdown(issue);
    const join = $('ng-lottery-join');
    if (join) join.addEventListener('click', joinLottery);
    updateJoinState();
  }

  function updateJoinState() {
    const button = $('ng-lottery-join');
    if (button && currentIssue) {
      const closed = currentIssue.status !== 'OPEN' || Date.now() >= Date.parse(currentIssue.closeAt);
      const joined = ticketDates.has(currentIssue.dateKey);
      const checking = Boolean(window.NGMember?.getToken?.()) && ticketState !== 'ready';
      button.disabled = joining || joined || closed || checking;
      button.textContent = joining ? '参与中…' : joined ? '本期已参与' : closed ? '本期已封盘' : checking ? '正在核实参与记录…' : '立即参与';
      const tip = $('ng-lottery-join-tip');
      if (joined && tip) tip.textContent = '号码已保存，可在下方“我的彩票”中查看';
    }
    updateFreeTicketCard();
  }

  function updateFreeTicketCard() {
    const card = $('ng-lottery-daily-card');
    const status = $('ng-lottery-daily-status');
    const action = $('ng-lottery-daily-action');
    const progress = $('ng-lottery-daily-progress');
    if (!card || !status || !action || !progress) return;
    const token = window.NGMember?.getToken?.();
    const joined = Boolean(currentIssue && ticketDates.has(currentIssue.dateKey));
    const closed = Boolean(currentIssue && (currentIssue.status !== 'OPEN' || Date.now() >= Date.parse(currentIssue.closeAt)));
    progress.hidden = !token || ticketState !== 'ready' || !currentIssue;
    progress.value = joined ? 1 : 0;
    card.setAttribute('aria-busy', String(!currentIssue || (Boolean(token) && ticketState === 'loading')));
    if (!currentIssue) {
      status.textContent = issueLoadFailed ? '本期期次暂时无法加载，请在上方重试。' : '正在同步本期期次…';
      action.textContent = issueLoadFailed ? '暂不可参与' : '加载中';
      action.disabled = true;
    } else if (!token) {
      status.textContent = closed ? '本期已结束，登录后可查看我的彩票。' : '登录后可免费参与，今日参与状态以账户记录为准。';
      action.textContent = closed ? '本期已结束' : '登录后免费参与';
      action.disabled = closed || joining;
    } else if (ticketState === 'error') {
      status.textContent = '今日参与记录暂时无法核实，请重新加载后再参与。';
      action.textContent = '重新核实记录';
      action.disabled = false;
    } else if (ticketState !== 'ready') {
      status.textContent = '正在核实今日免费彩票领取记录…';
      action.textContent = '核实中…';
      action.disabled = true;
    } else if (joined) {
      status.textContent = '今日免费彩票已领取（1 / 1），号码可在“我的彩票”查看。';
      action.textContent = '今日已领取';
      action.disabled = true;
    } else if (closed) {
      status.textContent = '今日免费彩票未领取，本期已封盘或开奖。';
      action.textContent = '本期已结束';
      action.disabled = true;
    } else {
      status.textContent = '今日免费彩票尚未领取（0 / 1），每位会员每天可免费参与一次。';
      action.textContent = joining ? '参与中…' : '立即免费参与';
      action.disabled = joining;
    }
  }

  function startCountdown(issue) {
    if (countdownTimer) clearInterval(countdownTimer);
    const tick = () => {
      const now = Date.now();
      const closeMs = new Date(issue.closeAt).getTime();
      const drawMs = new Date(issue.drawAt).getTime();
      const label = $('ng-lottery-countdown-label');
      const box = $('ng-lottery-countdown');
      if (!box || !label) { if (countdownTimer) clearInterval(countdownTimer); return; }
      if (issue.status === 'DRAWN') {
        box.textContent = new Date(issue.drawAt).toLocaleTimeString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' });
        label.textContent = '开奖时间（北京时间）';
        if (countdownTimer) clearInterval(countdownTimer);
      } else if (issue.status === 'OPEN' && now < closeMs) {
        box.textContent = fmtCountdown(Math.max(0, Math.floor((closeMs - now) / 1000)));
        label.textContent = '距封盘';
      } else if (now < drawMs) {
        box.textContent = fmtCountdown(Math.max(0, Math.floor((drawMs - now) / 1000)));
        label.textContent = '距开奖';
      } else {
        box.textContent = '等待开奖';
        label.textContent = '数据源同步中';
      }
      updateJoinState();
    };
    countdownTimer = setInterval(tick, 1000);
    tick();
  }

  async function joinLottery() {
    if (joining) return;
    const button = $('ng-lottery-join');
    if (!button || button.disabled) return;
    joining = true;
    updateJoinState();
    let token = window.NGMember ? window.NGMember.getToken() : '';
    if (!token) {
      try {
        token = await window.NGMember.requireLogin();
      } catch {
        joining = false;
        updateJoinState();
        return;
      }
    }
    button.disabled = true;
    button.textContent = '参与中…';
    try {
      const result = await api('/member/lottery-daily/join', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
      ticketDates.add(result.ticket?.dateKey || currentIssue.dateKey);
      ticketState = 'ready';
      button.textContent = '已参与';
      const tip = $('ng-lottery-join-tip');
      if (tip) tip.textContent = '你的号码已保存，等待 22:05 开奖';
      if (result.ticket && result.ticket.numbers) {
        const wrap = document.createElement('div');
        wrap.innerHTML = ballsHtml(result.ticket.numbers);
        button.parentNode.insertBefore(wrap.firstChild, button.nextSibling);
      }
      loadMemberPanels();
    } catch (error) {
      button.disabled = false;
      button.textContent = '立即参与';
      const tip = $('ng-lottery-join-tip');
      if (tip) tip.textContent = error.message || '参与失败，请稍后重试';
    } finally {
      joining = false;
      updateJoinState();
    }
  }

  async function renderMyTickets() {
    const requestId = ++ticketRequestId;
    const token = window.NGMember?.getToken?.();
    const section = $('my-tickets');
    const body = $('ng-lottery-my-body');
    if (!token) {
      ticketDates.clear();
      ticketState = 'guest';
      updateJoinState();
      section.hidden = false;
      body.innerHTML = '<div class="ng-lottery-login-tip"><span>登录后查看票券与奖励</span><button type="button" class="ng-community-button" id="ng-lottery-login-btn">登录查看</button></div>';
      $('ng-lottery-login-btn').addEventListener('click', () => window.NGMember?.openAuth());
      return;
    }
    if (ticketState !== 'ready') ticketState = 'loading';
    updateJoinState();
    try {
      const tickets = await api('/member/lottery-daily/tickets', { headers: { Authorization: 'Bearer ' + token } });
      if (requestId !== ticketRequestId || token !== window.NGMember?.getToken?.() || !pageActive) return;
      if (!Array.isArray(tickets)) throw new Error('票券信息暂不可用');
      ticketDates = new Set(tickets.filter(ticket => ticket.source === 'daily' || ticket.refId === 'daily').map(ticket => ticket.dateKey));
      ticketState = 'ready';
      updateJoinState();
      section.hidden = false;
      if (!tickets.length) {
        body.innerHTML = '<div class="ng-lottery-empty">还没有参与记录，快去领一张吧</div>';
        return;
      }
      const ticketStatus = { PENDING: '待开奖', HIT: '已中奖', MISS: '未中奖' };
      const allRewards = tickets.flatMap((ticket) => ticket.rewards || (ticket.reward ? [ticket.reward] : []));
      body.innerHTML = tickets.map((ticket) => {
        const drawn = ticket.issueStatus === 'DRAWN' && Array.isArray(ticket.drawResult) && ticket.drawResult.length;
        const hitSet = drawn ? new Set(ticket.drawResult.map(Number)) : null;
        const rewards = ticket.rewards || (ticket.reward ? [ticket.reward] : []);
        const targetReward = rewards.find((reward) => reward.id === messageTarget.reward) || rewards[0];
        return `
          <div class="ng-lottery-ticket" data-lottery-issue="${esc(ticket.dateKey)}"${targetReward?.id ? ` data-lottery-reward="${esc(targetReward.id)}"` : ''}>
            <div class="ng-lottery-ticket-head">
              <strong>${esc(ticket.dateKey)} 期</strong>
              <span>${esc(rewards.length && rewards.every((reward) => ['CLAIMED', 'FULFILLED'].includes(reward.status)) ? '奖励已处理' : ticketStatus[ticket.status] || ticket.status)}${ticket.matched >= 4 ? ' · 命中 ' + esc(ticket.matched) + ' 个' : ''}</span>
            </div>
            ${ballsHtml(ticket.numbers, hitSet)}
            ${drawn ? '<div class="ng-lottery-ticket-meta">本期开奖：' + esc(ticket.drawResult.join(', ')) + '</div>' : ''}
            ${ticket.status === 'HIT' ? `<div class="ng-lottery-ticket-reward-list">${rewards.length ? rewards.map((reward) => window.NGMemberRewards.row(reward)).join('') : '<div class="ng-lottery-ticket-reward"><span>中奖奖励处理中，请稍后刷新</span></div>'}</div>` : ''}
          </div>`;
      }).join('');
      window.NGMemberRewards?.bind(body, allRewards, renderMyTickets);
      requestAnimationFrame(focusMessageTicket);
    } catch {
      if (requestId !== ticketRequestId || token !== window.NGMember?.getToken?.() || !pageActive) return;
      ticketState = 'error';
      updateJoinState();
      section.hidden = false;
      window.NGCommunity.state(body, 'error', '票券暂时无法加载', '请稍后重新加载', renderMyTickets);
    }
  }

  async function renderTasks() {
    const body = $('ng-lottery-tasks-body');
    const token = window.NGMember?.getToken?.();
    const requestId = ++taskRequestId;
    if (!token) {
      currentTasks = null;
      taskSignature = '';
      body.innerHTML = '<div class="ng-lottery-login-tip">登录后查看今日有效试玩与邀请进度，并领取达标的额外彩票。<button type="button" class="ng-community-button ng-community-button--primary" data-lottery-task-login>登录 / 注册</button></div>';
      return;
    }
    if (!taskSignature) body.innerHTML = '<div class="ng-lottery-empty" role="status">正在核实今日任务进度…</div>';
    try {
      const data = await api('/member/lottery-daily/tasks', { headers: { Authorization: 'Bearer ' + token } });
      if (requestId !== taskRequestId || token !== window.NGMember?.getToken?.() || !pageActive) return;
      if (!data || !data.play || !data.invite || !Array.isArray(data.invite.milestones)) throw new Error('任务进度暂不可用');
      currentTasks = data;
      const signature = JSON.stringify(data);
      if (signature === taskSignature) return;
      taskSignature = signature;
      const open = data.issueStatus === 'OPEN';
      const playRequired = Math.max(1, Number(data.play.required) || 10);
      const playCount = Math.max(0, Number(data.play.count) || 0);
      const playValue = Math.min(playRequired, playCount);
      const playAction = data.play.claimed
        ? '<button type="button" class="ng-community-button" disabled>已领取额外彩票</button>'
        : !open
          ? '<button type="button" class="ng-community-button" disabled>本期已结束</button>'
          : data.play.eligible
            ? '<button type="button" class="ng-community-button ng-community-button--primary" data-lottery-task-claim="play">领取额外彩票</button>'
            : '<a class="ng-community-button" href="' + esc(window.NGAppShell?.siteAwareHref?.('/game-hall/') || '/game-hall/') + '">去完成试玩</a>';
      const milestones = [...data.invite.milestones].sort((left, right) => Number(left.required) - Number(right.required));
      const qualified = Math.max(0, Number(data.invite.qualified) || 0);
      const highest = Math.max(1, ...milestones.map((item) => Number(item.required) || 0));
      const inviteCode = /^(?:[A-Z0-9_-]{8}|[a-f0-9]{16})$/.test(String(data.inviteCode || '')) ? data.inviteCode : '';
      const milestoneHtml = milestones.map((item) => {
        const required = Math.max(1, Number(item.required) || 1);
        const remaining = Math.max(0, Number(item.remaining) || 0);
        const action = item.claimed ? '<span class="ng-lottery-task-done">已领取</span>'
          : open && item.eligible
            ? '<button type="button" class="ng-community-button ng-community-button--primary" data-lottery-task-claim="invite" data-lottery-milestone="' + esc(required) + '">领 1 张</button>'
            : '<span class="ng-lottery-task-remaining">' + (open ? '还差 ' + esc(remaining) + ' 人' : '本期已结束') + '</span>';
        return '<div class="ng-lottery-task-milestone"><strong>' + esc(required) + ' 人</strong><small>达标领 1 张</small>' + action + '</div>';
      }).join('');
      body.innerHTML = '<div class="ng-lottery-task-grid">' +
        '<article class="ng-lottery-task-card"><div class="ng-lottery-card-heading"><div><span class="ng-lottery-card-eyebrow">每日试玩任务</span><h4>完成 ' + esc(playRequired) + ' 次有效试玩回合</h4></div><span class="ng-lottery-card-count">额外 1 张</span></div>' +
        '<progress max="' + esc(playRequired) + '" value="' + esc(playValue) + '" aria-label="今日有效试玩进度"></progress>' +
        '<p class="ng-lottery-task-copy">' + esc(playCount) + ' / ' + esc(playRequired) + ' 次 · 仅统计今日发起且已结算的试玩积分回合，撤单或未结算回合不计入。</p><div class="ng-lottery-task-actions">' + playAction + '</div></article>' +
        '<article class="ng-lottery-task-card"><div class="ng-lottery-card-heading"><div><span class="ng-lottery-card-eyebrow">每日邀请任务</span><h4>今日合格邀请，解锁额外彩票</h4></div><span class="ng-lottery-card-count">' + esc(milestones.length) + ' 档</span></div>' +
        '<progress max="' + esc(highest) + '" value="' + esc(Math.min(highest, qualified)) + '" aria-label="今日合格邀请进度"></progress>' +
        '<p class="ng-lottery-task-copy">今日合格邀请 ' + esc(qualified) + ' 人。新会员须通过你的链接今日注册，并在今日发起且已结算 ' + esc(playRequired) + ' 次有效试玩回合。</p>' +
        '<div class="ng-lottery-task-milestones">' + milestoneHtml + '</div><div class="ng-lottery-task-actions"><button type="button" class="ng-community-button" data-lottery-invite-copy>' + (inviteCode ? '复制邀请链接' : '生成并复制邀请链接') + '</button></div></article>' +
        '</div><p class="ng-lottery-task-message" role="status"></p>';
    } catch (error) {
      if (requestId !== taskRequestId || token !== window.NGMember?.getToken?.() || !pageActive) return;
      currentTasks = null;
      taskSignature = '';
      window.NGCommunity.state(body, 'error', '任务进度暂时无法加载', error.message || '请稍后重试', renderTasks);
    }
  }

  async function claimTask(kind, milestone, button) {
    const token = window.NGMember?.getToken?.();
    const key = kind === 'play' ? 'play' : 'invite:' + milestone;
    if (!token || taskClaimingKey || (kind !== 'play' && (kind !== 'invite' || ![1, 6, 16].includes(milestone)))) return;
    taskClaimingKey = key;
    button.disabled = true;
    const message = $('ng-lottery-tasks-body').querySelector('.ng-lottery-task-message');
    if (message) message.textContent = '正在领取额外彩票…';
    try {
      const payload = kind === 'play' ? { kind: 'play' } : { kind: 'invite', milestone };
      const result = await api('/member/lottery-daily/claim-task', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(payload),
      });
      if (!result?.ticket || !Array.isArray(result.ticket.numbers) || result.ticket.numbers.length !== 6) throw new Error('领票结果暂时无法确认，请刷新后核实');
      taskSignature = '';
      taskClaimingKey = '';
      window.NGToast?.('额外彩票已领取，号码可在“我的彩票”查看', 'success');
      await Promise.all([renderTasks(), renderMyTickets()]);
    } catch (error) {
      taskClaimingKey = '';
      if (token !== window.NGMember?.getToken?.() || !pageActive) return;
      button.disabled = false;
      if (message) message.textContent = error.message || '领取失败，请稍后重试';
    }
  }

  async function copyInviteLink(button) {
    if (inviteLinkBusy || !currentTasks) return;
    const token = window.NGMember?.getToken?.();
    if (!token) return;
    inviteLinkBusy = true;
    button.disabled = true;
    const message = $('ng-lottery-tasks-body').querySelector('.ng-lottery-task-message');
    if (message) message.textContent = '正在准备邀请链接…';
    try {
      let code = String(currentTasks.inviteCode || '');
      if (!code) {
        const result = await api('/member/lottery-daily/invite-code', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
        code = String(result?.inviteCode || '');
      }
      if (!/^(?:[A-Z0-9_-]{8}|[a-f0-9]{16})$/.test(code)) throw new Error('邀请链接暂时无法生成，请稍后重试');
      if (currentTasks) {
        currentTasks.inviteCode = code;
        taskSignature = JSON.stringify(currentTasks);
      }
      button.textContent = '复制邀请链接';
      const url = new URL('/daily-lottery/', location.origin);
      url.searchParams.set('invite', code);
      if (window.navigator?.clipboard?.writeText) {
        await window.navigator.clipboard.writeText(url.href);
        if (message) message.textContent = '邀请链接已复制；新会员通过该链接注册后才会计入你的邀请任务。';
        window.NGToast?.('邀请链接已复制', 'success');
      } else if (message) {
        message.textContent = '请手动复制邀请链接：' + url.href;
      }
    } catch (error) {
      if (message) message.textContent = error.message || '复制失败，请稍后重试';
    } finally {
      inviteLinkBusy = false;
      if (button.isConnected) button.disabled = false;
    }
  }

  async function renderPrizes() {
    const body = $('ng-lottery-prizes-body');
    try {
      const data = await api('/public/lottery-daily/prizes');
      if (!pageActive) return;
      if (!data || !Array.isArray(data.prizes)) throw new Error('奖品配置暂不可用');
      const note = $('ng-lottery-prizes').querySelector('.ng-lottery-card-note');
      if (typeof data.note === 'string' && data.note.trim()) note.textContent = data.note.trim();
      if (!data.prizes.length) {
        window.NGCommunity.state(body, 'empty', '暂未配置奖品', '请以开奖时的后台配置为准');
        return;
      }
      body.innerHTML = '<div class="ng-lottery-prize-grid">' + data.prizes.map((prize) => {
        const matched = Number(prize.matched);
        const tier = matched === 6 ? '一等奖' : matched === 5 ? '二等奖' : matched === 4 ? '三等奖' : '奖项';
        const summary = String(prize.summary || '').trim() || (Array.isArray(prize.rewards) ? prize.rewards.map((reward) => reward.title).filter(Boolean).join(' + ') : '');
        return '<article class="ng-lottery-prize-card"><span class="ng-lottery-prize-mark" aria-hidden="true">' + esc(tier === '奖项' ? '奖' : tier.slice(0, 1)) + '</span>' +
          '<strong>' + esc(tier) + '</strong><span class="ng-lottery-prize-summary">' + esc(summary || '奖励待配置') + '</span>' +
          '<small>' + (Number.isInteger(matched) && matched > 0 ? '命中 ' + esc(matched) + ' 个号码' : '以开奖结果为准') + '</small></article>';
      }).join('') + '</div>';
    } catch (error) {
      if (!pageActive) return;
      window.NGCommunity.state(body, 'error', '奖品配置暂时无法加载', error.message || '请稍后重试', renderPrizes);
    }
  }

  async function renderWinners() {
    const section = $('ng-lottery-winners');
    const body = $('ng-lottery-winners-body');
    try {
      const data = await api('/public/lottery-daily/recent-winners');
      if (!pageActive) return;
      if (!data || !Array.isArray(data.winners)) throw new Error('获奖名单暂不可用');
      section.hidden = false;
      $('ng-lottery-winners-count').textContent = '近 ' + esc(data.days || 7) + ' 天 · ' + data.winners.length + ' 条';
      if (!data.winners.length) {
        window.NGCommunity.state(body, 'empty', '近 7 天暂无获奖记录', '开奖后如有获奖会员，将在这里展示');
        return;
      }
      body.innerHTML = data.winners.map((winner) => {
        const tier = Number(winner.tier);
        const tierLabel = tier === 1 ? '一等奖' : tier === 2 ? '二等奖' : tier === 3 ? '三等奖' : '获奖';
        const name = winner.identity && window.NGIdentity
          ? window.NGIdentity.render(winner.identity, { className: 'ng-lottery-winner-identity' })
          : '<strong>' + esc(winner.nickname || '会员') + '</strong>';
        const numbers = Array.isArray(winner.numbers) ? winner.numbers.join(' · ') : '';
        return '<article class="ng-lottery-winner-row">' +
          '<span class="ng-lottery-winner-tier" aria-label="' + esc(tierLabel) + '">' + esc(Number.isInteger(tier) && tier >= 1 && tier <= 3 ? tier : '奖') + '</span>' +
          '<div class="ng-lottery-winner-main"><div class="ng-lottery-winner-name">' + name + '</div>' +
          '<small>' + esc(winner.dateKey || '开奖日期待同步') + (numbers ? ' · 号码 ' + esc(numbers) : '') + '</small></div>' +
          '<span class="ng-lottery-winner-award">' + esc(tierLabel) + '</span></article>';
      }).join('');
    } catch (error) {
      if (!pageActive) return;
      section.hidden = false;
      window.NGCommunity.state(body, 'error', '获奖名单暂时无法加载', error.message || '请稍后重试', renderWinners);
    }
  }

  function renderHistoryRows() {
    const body = $('ng-lottery-history-body');
    const toggle = $('ng-lottery-history-toggle');
    const visible = historyExpanded ? historyRows : historyRows.slice(0, 7);
    body.innerHTML = visible.map((entry) => {
      const numbers = Array.isArray(entry.drawResult) ? entry.drawResult.join(' · ') : '';
      return '<div class="ng-lottery-history-row"><time class="ng-lottery-history-date">' + esc(entry.dateKey) + '</time>' +
        '<span class="ng-lottery-history-nums">' + esc(numbers) + '</span>' +
        '<span class="ng-lottery-history-meta">中奖 ' + esc(entry.winnerCount) + ' 注</span></div>';
    }).join('');
    toggle.hidden = historyRows.length <= 7;
    toggle.setAttribute('aria-expanded', String(historyExpanded));
    toggle.textContent = historyExpanded ? '收起至最近 7 期' : '查看更多 · 共 ' + historyRows.length + ' 期';
  }

  async function renderHistory() {
    const body = $('ng-lottery-history-body');
    const toggle = $('ng-lottery-history-toggle');
    try {
      const data = await api('/public/lottery-daily/history?limit=30');
      if (!pageActive) return;
      if (!Array.isArray(data)) throw new Error('开奖历史暂不可用');
      historyRows = data;
      if (!data.length) {
        toggle.hidden = true;
        window.NGCommunity.state(body, 'empty', '暂无往期开奖', '本期结算完成后将显示开奖历史');
        return;
      }
      renderHistoryRows();
    } catch (error) {
      if (!pageActive) return;
      toggle.hidden = true;
      window.NGCommunity.state(body, 'error', '开奖历史暂时无法加载', error.message || '请稍后重试', renderHistory);
    }
  }

  function scheduleRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (pageActive && !document.hidden) { loadIssue(); loadMemberPanels(); loadPublicPanels(); }
      if (pageActive) scheduleRefresh();
    }, 30_000);
  }

  function loadMemberPanels() {
    renderMyTickets();
    renderTasks();
  }

  function loadPublicPanels() {
    renderPrizes();
    renderWinners();
    renderHistory();
  }

  $('ng-lottery-daily-action').addEventListener('click', () => {
    if (ticketState === 'error') renderMyTickets();
    else joinLottery();
  });
  $('ng-lottery-history-toggle').addEventListener('click', () => {
    historyExpanded = !historyExpanded;
    renderHistoryRows();
  });
  $('ng-lottery-prizes-open').addEventListener('click', openPrizeDialog);
  $('ng-lottery-prizes-close').addEventListener('click', closePrizeDialog);
  $('ng-lottery-prizes-dialog').addEventListener('click', (event) => {
    if (event.target === $('ng-lottery-prizes-dialog')) closePrizeDialog();
  });
  $('ng-lottery-prizes-dialog').addEventListener('close', () => $('ng-lottery-prizes-open').focus());
  $('ng-lottery-tasks-body').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.hasAttribute('data-lottery-task-login')) window.NGMember?.openAuth();
    else if (button.hasAttribute('data-lottery-invite-copy')) copyInviteLink(button);
    else if (button.hasAttribute('data-lottery-task-claim')) claimTask(button.dataset.lotteryTaskClaim, Number(button.dataset.lotteryMilestone), button);
  });
  window.addEventListener('ng-member-change', () => {
    ticketState = 'loading';
    ticketDates.clear();
    currentTasks = null;
    taskSignature = '';
    updateJoinState();
    loadMemberPanels();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { loadIssue(); loadMemberPanels(); loadPublicPanels(); }
  });
  window.addEventListener('pagehide', () => {
    pageActive = false;
    if (refreshTimer) clearTimeout(refreshTimer);
    if (countdownTimer) clearInterval(countdownTimer);
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) { pageActive = true; issueSignature = ''; loadIssue(); loadMemberPanels(); loadPublicPanels(); scheduleRefresh(); }
  });

  loadIssue();
  loadMemberPanels();
  loadPublicPanels();
  scheduleRefresh();
})();
