(() => {
  'use strict';
  if (window.__NG_MEMBER_GAME__) return;

  const cfg = window.__GUEST_TRIAL__ || {};
  const path = location.pathname;
  const kind = path.indexOf('/canada-trial') === 0 ? 'lottery'
    : path.indexOf('/flight-game') === 0 ? 'flight' : '';
  if (!kind) return;
  const option = cfg[kind];
  if (!option || !option.enabled) return;
  try {
    if (localStorage.getItem('ng_member_token')) return;
  } catch { /* 存储不可用时按游客处理 */ }

  const INITIAL_SCORE = Math.max(1, Math.min(1000000, Math.floor(Number(option.score) || 1000)));
  const STORE_KEY = 'ng_guest_trial_v1_' + kind;
  const GUEST_TOKEN = 'guest-trial:' + kind;
  const LOTTERY_API = '/api/lottery/draws';

  window.__NG_MEMBER_GAME__ = true;

  function readState() {
    try {
      const raw = sessionStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Number(parsed.score) === INITIAL_SCORE && Number.isFinite(Number(parsed.balance))) {
          return {
            score: INITIAL_SCORE,
            balance: Math.max(0, Math.round(Number(parsed.balance) * 100) / 100),
            bets: Array.isArray(parsed.bets) ? parsed.bets : [],
            history: Array.isArray(parsed.history) ? parsed.history : [],
            round: parsed.round || null,
            seq: Number(parsed.seq) || 1,
          };
        }
      }
    } catch { /* 重置游客状态 */ }
    return { score: INITIAL_SCORE, balance: INITIAL_SCORE, bets: [], history: [], round: null, seq: 1 };
  }

  let state = readState();
  function saveState() {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* 隐私模式忽略 */ }
  }
  function nextId(prefix) {
    const id = prefix + '-' + Date.now().toString(36) + '-' + (state.seq++).toString(36);
    saveState();
    return id;
  }
  function announce(balance) {
    try {
      window.dispatchEvent(new CustomEvent('ng-trial-balance-change', {
        detail: { scope: 'account', accountKey: GUEST_TOKEN, balance: Number(balance) },
      }));
    } catch { /* 忽略 */ }
  }
  function setBalance(value) {
    state.balance = Math.max(0, Math.round(Number(value) * 100) / 100);
    saveState();
    announce(state.balance);
    return state.balance;
  }

  function showGuestBanner() {
    if (document.getElementById('ngGuestTrialBanner')) return;
    const banner = document.createElement('div');
    banner.id = 'ngGuestTrialBanner';
    banner.setAttribute('role', 'status');
    // 文档流顶部条：不浮在投注区/聊天输入/底部导航之上，可随时关闭
    banner.style.cssText = 'position:relative;z-index:1;width:100%;box-sizing:border-box;'
      + 'padding:6px 12px;background:rgba(24,28,36,.94);color:#e8edf5;'
      + 'font-size:12px;line-height:1.5;display:flex;align-items:center;justify-content:center;'
      + 'gap:8px;flex-wrap:wrap;text-align:center;';
    const text = document.createElement('span');
    text.textContent = '游客体验模式 · 体验分 ' + INITIAL_SCORE + ' · 不计入排行榜与会员账户';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '登录会员';
    btn.style.cssText = 'border:0;border-radius:999px;padding:2px 10px;cursor:pointer;'
      + 'background:#20a53a;color:#fff;font-size:12px;font-weight:600;white-space:nowrap;';
    btn.onclick = () => {
      if (window.NGMember && typeof window.NGMember.openAuth === 'function') window.NGMember.openAuth();
      else location.href = '/home/';
    };
    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭提示');
    close.textContent = '×';
    close.style.cssText = 'border:0;background:transparent;color:#b9c2d0;font-size:16px;'
      + 'line-height:1;padding:0 2px;cursor:pointer;';
    close.onclick = () => { banner.remove(); try { sessionStorage.setItem('ng_guest_banner_dismissed', '1'); } catch {} };
    banner.append(text, btn, close);
    const mount = () => {
      if (!document.body) return;
      try { if (sessionStorage.getItem('ng_guest_banner_dismissed') === '1') return; } catch {}
      document.body.insertBefore(banner, document.body.firstChild);
    };
    if (document.body) mount();
    else document.addEventListener('DOMContentLoaded', mount, { once: true });
  }

  window.addEventListener('ng-member-change', (event) => {
    if (event && event.detail) location.reload();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === 'ng_member_token' && event.newValue) location.reload();
  });
  showGuestBanner();

  /* ---------------- 彩票（加拿大28）本地游客引擎 ---------------- */
  let drawsCache = null;
  let drawsAt = 0;
  async function fetchDraws(force = false) {
    if (!force && drawsCache && Date.now() - drawsAt < 15000) return drawsCache;
    const res = await fetch(LOTTERY_API + '?limit=200', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) throw new Error('开奖数据同步失败');
    const body = await res.json();
    const rows = Array.isArray(body.data) ? body.data : [];
    if (!rows.length) throw new Error('开奖数据为空');
    drawsCache = rows;
    drawsAt = Date.now();
    return rows;
  }

  function decorateLotteryBet(bet, room) {
    return Object.assign({}, bet, {
      game_id: 'canada28',
      room_id: room,
      issue_no: String(bet.issue),
    });
  }

  function lotteryReserve(payload) {
    const Core = window.NGCanadaCore;
    if (!Core) throw new Error('彩票规则尚未加载完成');
    if (!payload || payload.game !== 'canada28' || !payload.roundId) throw new Error('下注请求无效');
    const room = String(payload.room || '2.0');
    const next = Core.place(
      { balance: state.balance, bets: state.bets },
      payload.selections || [],
      String(payload.issue),
      String(payload.roundId),
      new Date().toISOString(),
      room
    );
    state.bets = next.bets;
    setBalance(next.balance);
    return Promise.resolve({
      ok: true,
      game_id: 'canada28',
      room_id: room,
      issue_no: String(payload.issue),
      balance: state.balance,
      bets: next.bets.filter(b => b.room === room).map(b => decorateLotteryBet(b, room)),
    });
  }

  function lotteryOrders(room) {
    const r = String(room || '2.0');
    return Promise.resolve({
      game_id: 'canada28',
      room_id: r,
      balance: state.balance,
      bets: state.bets.filter(b => b.room === r).map(b => decorateLotteryBet(b, r)),
    });
  }

  async function lotterySettle(payload) {
    const Core = window.NGCanadaCore;
    if (!Core || !payload || !payload.roundId) throw new Error('结算请求无效');
    const room = String(payload.room || '2.0');
    const prefix = String(payload.roundId) + ':';
    const target = state.bets.filter(b => b.id.indexOf(prefix) === 0 && b.status === 'pending');
    if (!target.length) {
      return {
        game_id: 'canada28', room_id: room, issue_no: '', balance: state.balance,
        bets: [], count: 0, payout: 0, net: 0, batches: [],
      };
    }
    const draws = await fetchDraws();
    const result = Core.settle({ balance: state.balance, bets: target }, draws);
    const byId = new Map(result.account.bets.map(b => [b.id, b]));
    state.bets = state.bets.map(b => byId.get(b.id) || b);
    setBalance(result.account.balance);
    const settled = result.account.bets.filter(b => b.status !== 'pending');
    return {
      game_id: 'canada28',
      room_id: room,
      issue_no: settled[0] ? String(settled[0].issue) : String(target[0].issue),
      balance: state.balance,
      count: result.count,
      payout: result.payout,
      net: result.net,
      bets: settled.map(b => decorateLotteryBet(b, room)),
      batches: result.batches.map(b => ({ issue: b.issue, room: b.room, batchId: b.batchId, bet: b.bet, win: b.win })),
    };
  }

  function lotteryCancel(payload) {
    const prefix = String(payload && payload.roundId ? payload.roundId + ':' : '');
    let refund = 0;
    state.bets = state.bets.filter(b => {
      if (prefix && b.id.indexOf(prefix) === 0 && b.status === 'pending') {
        refund += Number(b.amount) || 0;
        return false;
      }
      return true;
    });
    if (refund > 0) setBalance(state.balance + refund);
    return Promise.resolve({ ok: true, refund, balance: state.balance });
  }

  /* ---------------- 飞行员（CG飞行员）本地游客引擎 ---------------- */
  const WAIT_MS = 4000;
  const CRASH_MS = 3500;
  const GROWTH_MS = 6100;
  const MIN_CRASH = 1.00;
  const MAX_CRASH = 9.00;

  function crashAtFor(roundId) {
    let hash = 2166136261;
    for (let i = 0; i < roundId.length; i++) {
      hash ^= roundId.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const r = ((hash >>> 0) % 100000) / 100000;
    return Math.round((MIN_CRASH + Math.pow(r, 1.7) * (MAX_CRASH - MIN_CRASH)) * 100) / 100;
  }

  function makeRound(now, previous) {
    const seq = (previous ? Number(previous.seq) || 0 : 0) + 1;
    const id = 'g' + now.toString(36) + seq.toString(36);
    const crashAt = crashAtFor(id);
    return {
      id,
      seq,
      phase: 'waiting',
      startsAt: now + WAIT_MS,
      crashAt,
      endsAt: now + WAIT_MS + Math.round(GROWTH_MS * Math.log(crashAt)),
      crashedAt: now + WAIT_MS + Math.round(GROWTH_MS * Math.log(crashAt)) + CRASH_MS,
    };
  }

  function roundMultiplier(round, now) {
    if (!round) return 1;
    if (round.phase === 'waiting') return 1;
    if (round.phase === 'crashed') return round.crashAt;
    const elapsed = Math.max(0, now - round.startsAt);
    return Math.floor(Math.exp(elapsed / GROWTH_MS) * 100) / 100;
  }

  function advanceFlight(now) {
    if (!state.round) state.round = makeRound(now, null);
    let round = state.round;
    let changed = false;
    let guard = 0;
    while (guard++ < 24) {
      if (round.phase === 'waiting' && now >= round.startsAt) {
        round.phase = 'flying';
        changed = true;
      }
      if (round.phase === 'flying' && now >= round.endsAt) {
        round.phase = 'crashed';
        for (const order of state.bets) {
          if (order.game === 'flight' && order.status === 'PENDING' && order.issue === round.id) {
            order.status = 'CRASHED';
            order.multiplier = round.crashAt;
            order.payout = 0;
            order.time = now;
            state.history.unshift({
              id: order.id, type: 'crash', amount: order.amount, multiplier: round.crashAt,
              net: -order.amount, roundId: order.issue, index: order.panel, time: order.time,
            });
          }
        }
        state.history = state.history.slice(0, 120);
        changed = true;
      }
      if (round.phase === 'crashed' && now >= round.crashedAt) {
        round = makeRound(now, round);
        changed = true;
        continue;
      }
      break;
    }
    state.round = round;
    if (changed) saveState();
    return round;
  }

  function flightSnapshot() {
    const now = Date.now();
    const round = advanceFlight(now);
    const pending = state.bets.filter(b => b.game === 'flight' && b.status === 'PENDING');
    const draws = state.history
      .filter(h => h.type === 'crash' || h.type === 'cashout')
      .slice(0, 8)
      .map(h => ({ id: h.roundId, crashAt: h.multiplier }));
    if (!draws.length || draws[0].id !== round.id) {
      if (round.phase === 'crashed') draws.unshift({ id: round.id, crashAt: round.crashAt });
    }
    return {
      game_id: 'flight',
      room_id: 'default',
      serverNow: now,
      balance: state.balance,
      summary: {},
      draws,
      history: state.history.slice(0, 80).map(h => ({
        id: h.id,
        status: h.type === 'cashout' ? 'CASHED' : (h.type === 'refund' ? 'CANCELLED' : 'CRASHED'),
        amount: h.amount,
        multiplier: h.multiplier,
        payout: h.type === 'cashout' ? Math.round((h.amount + h.net) * 100) / 100 : (h.type === 'refund' ? h.amount : 0),
        issue: h.roundId,
        panel: h.index,
        time: h.time,
      })),
      pending: pending.map(o => ({ id: o.id, amount: o.amount, issue: o.issue, panel: o.panel, cashAt: o.cashAt })),
      round: {
        id: round.id,
        phase: round.phase,
        startsAt: round.startsAt,
        endsAt: round.endsAt,
        crashAt: round.crashAt,
      },
    };
  }

  function flightBet(payload) {
    if (!payload || payload.game !== 'flight' || payload.room !== 'default') throw new Error('下注请求无效');
    const now = Date.now();
    const round = advanceFlight(now);
    const amount = Math.round(Number(payload.amount) * 100) / 100;
    if (!Number.isFinite(amount) || amount < 1 || amount > 10000) throw new Error('请输入 1–10,000 的金额');
    if (amount > state.balance) throw new Error('体验分不足');
    if (round.phase !== 'waiting') throw new Error('当前回合已开始下注');
    const existing = state.bets.find(b => b.game === 'flight' && b.status === 'PENDING' && b.issue === round.id && b.panel === payload.panel);
    if (existing) return Promise.resolve({ duplicate: true, order: { id: existing.id, amount: existing.amount, issue: existing.issue, status: 'PENDING' } });
    const order = {
      id: nextId('fg'),
      game: 'flight',
      issue: round.id,
      panel: Number(payload.panel) || 0,
      amount,
      cashAt: payload.cashAt ? Number(payload.cashAt) : null,
      status: 'PENDING',
      multiplier: 0,
      payout: 0,
      time: now,
    };
    state.bets.push(order);
    setBalance(state.balance - amount);
    return Promise.resolve({ duplicate: false, order: { id: order.id, amount: order.amount, issue: order.issue, status: 'PENDING' } });
  }

  function flightAction(payload) {
    if (!payload || payload.game !== 'flight' || payload.room !== 'default' || !payload.orderId) throw new Error('操作请求无效');
    const now = Date.now();
    const round = advanceFlight(now);
    const order = state.bets.find(b => b.game === 'flight' && b.id === payload.orderId);
    if (!order || order.status !== 'PENDING') throw new Error('订单已结算');
    const action = String(payload.action || '');
    if (action === 'cancel') {
      if (round.phase !== 'waiting') throw new Error('回合已开始，无法撤销');
      order.status = 'CANCELLED';
      order.payout = order.amount;
      order.time = now;
      state.history.unshift({
        id: order.id, type: 'refund', amount: order.amount, multiplier: 1,
        net: 0, roundId: order.issue, index: order.panel, time: now,
      });
      state.history = state.history.slice(0, 120);
      setBalance(state.balance + order.amount);
      return Promise.resolve({ order: { id: order.id, status: 'CANCELLED', amount: order.amount, payout: order.amount } });
    }
    if (action === 'cashout') {
      if (round.phase !== 'flying' || round.id !== order.issue) throw new Error('当前无法兑现');
      const multiplier = roundMultiplier(round, now);
      if (multiplier > round.crashAt) throw new Error('已坠机，无法兑现');
      const payout = Math.round(order.amount * multiplier * 100) / 100;
      order.status = 'CASHED';
      order.multiplier = multiplier;
      order.payout = payout;
      order.time = now;
      state.history.unshift({
        id: order.id, type: 'cashout', amount: order.amount, multiplier,
        net: Math.round((payout - order.amount) * 100) / 100,
        roundId: order.issue, index: order.panel, time: now,
      });
      state.history = state.history.slice(0, 120);
      setBalance(state.balance + payout);
      return Promise.resolve({ order: { id: order.id, status: 'CASHED', amount: order.amount, payout, multiplier } });
    }
    throw new Error('未知操作');
  }

  window.NGMemberGame = Object.freeze({
    token: () => GUEST_TOKEN,
    balance: () => Promise.resolve({ ok: true, balance: state.balance, scope: 'guest' }),
    report: () => {},
    reserve: lotteryReserve,
    settle: lotterySettle,
    cancel: lotteryCancel,
    canadaOrders: lotteryOrders,
    settlementPaused: () => false,
    serverState: (game, room) => {
      if (game !== 'flight' || room !== 'default') return Promise.reject(new Error('请先登录会员账号'));
      return Promise.resolve(flightSnapshot());
    },
    speedDraw: () => Promise.reject(new Error('游客体验不支持该操作')),
    flightBet,
    flightAction,
  });
})();
