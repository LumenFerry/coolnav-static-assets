(() => {
    'use strict';
    if (window.__NG_MEMBER_GAME__)
        return;
    window.__NG_MEMBER_GAME__ = true;
    const API = (window.__NAV_CONFIG__ && window.__NAV_CONFIG__.API_BASE_URL) || '/api';
    const pending = new Map();
    const reservations = new Map();
    let balanceRead = null;
    let balanceEpoch = 0;
    function invalidateBalanceRead() { balanceEpoch++; balanceRead = null; }
    let flushing = false;
    let retryTimer = null;
    let channel = null;
    let midnightTimer = 0;
    const balanceDay = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    function scheduleBalanceReset() {
        clearTimeout(midnightTimer);
        const next = Date.parse(balanceDay() + 'T00:00:00+08:00') + 86400000;
        midnightTimer = setTimeout(() => { if (!document.hidden)
            balance(); scheduleBalanceReset(); }, Math.max(10, next - Date.now() + 100));
    }
    function openChannel() {
        if (channel || !('BroadcastChannel' in window))
            return;
        try {
            channel = new BroadcastChannel('ng-unified-trial-balance');
            channel.onmessage = (event) => {
                const detail = event.data;
                if (detail?.scope === 'account' && detail.accountKey === accountKey() && Number.isFinite(Number(detail.balance)))
                    window.dispatchEvent(new CustomEvent('ng-trial-balance-change', { detail: { scope: 'account', balance: Number(detail.balance) } }));
            };
        }
        catch {
            channel = null;
        }
    }
    openChannel();
    function token() {
        try {
            return localStorage.getItem('ng_member_token') || '';
        }
        catch {
            return '';
        }
    }
    function accountKey() {
        const raw = token();
        if (!raw) return '';
        // 会员令牌为随机不透明串（非 JWT），用稳定摘要派生同账户跨标签同步键
        let hash = 2166136261;
        for (let i = 0; i < raw.length; i++) {
            hash ^= raw.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(36);
    }
    function announce(data) {
        if (!data || !Number.isFinite(Number(data.balance)))
            return data;
        const detail = { scope: 'account', accountKey: accountKey(), balance: Number(data.balance), dayKey: data.balanceDayKey || balanceDay() };
        window.dispatchEvent(new CustomEvent('ng-trial-balance-change', { detail }));
        try {
            channel?.postMessage(detail);
        }
        catch { }
        try {
            localStorage.setItem('ng_trial_balance_pulse', JSON.stringify({ ...detail, at: Date.now() }));
        }
        catch { }
        return data;
    }
    async function request(path, payload, attempts = 4) {
        if (!payload)
            return performRequest(path, payload, attempts);
        invalidateBalanceRead();
        try {
            return await performRequest(path, payload, attempts);
        }
        finally {
            invalidateBalanceRead();
        }
    }
    async function performRequest(path, payload, attempts) {
        const authToken = token();
        if (!authToken)
            throw new Error('请先登录会员账号');
        let lastError;
        for (let attempt = 0; attempt < attempts; attempt++) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 12000);
            try {
                if (authToken !== token()) {
                    const error = Error('登录账户已变化');
                    error.retryable = false;
                    throw error;
                }
                const response = await fetch(API + path, {
                    method: payload ? 'POST' : 'GET', signal: controller.signal,
                    headers: { ...(payload ? { 'Content-Type': 'application/json' } : {}), Authorization: 'Bearer ' + authToken },
                    ...(payload ? { body: JSON.stringify(payload) } : {}),
                });
                const body = await response.json().catch(() => ({}));
                if (response.status === 401) {
                    if (body.code === 'DEVICE_PROOF_INVALID') {
                        const error = Error(body.message || '设备请求校验失败，请重试');
                        error.retryable = false;
                        throw error;
                    }
                    window.NGMember?.expireSession?.(authToken);
                    const error = new Error('登录已失效，请重新登录');
                    error.status = 401;
                    error.retryable = false;
                    throw error;
                }
                if (authToken !== token()) {
                    const error = Error('登录账户已变化');
                    error.retryable = false;
                    throw error;
                }
                if (response.ok) {
                    const expectedRoom = payload?.room || new URL(path, location.origin).searchParams.get('room');
                    if (expectedRoom && (body.room_id !== expectedRoom || body.game_id !== (payload?.game || new URL(path, location.origin).searchParams.get('game') || 'canada28'))) {
                        const error = Error('服务端返回的房间不匹配');
                        error.retryable = false;
                        throw error;
                    }
                    return announce(body);
                }
                if (response.status < 500 && response.status !== 429) {
                    const error = new Error(body.message || '统一积分账户操作失败');
                    error.retryable = false;
                    throw error;
                }
                lastError = new Error(body.message || '统一积分账户暂时繁忙');
            }
            catch (error) {
                lastError = error;
            }
            finally {
                clearTimeout(timer);
            }
            if (lastError?.retryable === false)
                break;
            if (attempt + 1 < attempts)
                await new Promise(resolve => setTimeout(resolve, Math.min(8000, 800 * 2 ** attempt)));
        }
        throw lastError || new Error('统一积分账户暂时无法连接');
    }
    async function flush() {
        if (flushing || !pending.size)
            return;
        flushing = true;
        let retryDelay = 0;
        try {
            for (const [key, entry] of pending) {
                if (entry.authToken !== token()) {
                    pending.delete(key);
                    continue;
                }
                if (entry.attempts >= 4)
                    continue;
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 12000);
                invalidateBalanceRead();
                try {
                    const response = await fetch(API + '/member/trial/settle', {
                        method: 'POST', signal: controller.signal,
                        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + entry.authToken },
                        body: JSON.stringify(entry.payload),
                    });
                    if (response.status === 401) {
                        pending.clear();
                        window.NGMember?.expireSession?.(entry.authToken);
                        window.NGToast?.('登录已失效，本局积分未同步', 'error');
                        return;
                    }
                    if (response.ok) {
                        pending.delete(key);
                        const data = await response.json().catch(() => ({}));
                        if (entry.authToken === token() && data.room_id === entry.payload.room && data.game_id === entry.payload.game)
                            announce(data);
                        continue;
                    }
                    if (response.status < 500 && response.status !== 429) {
                        pending.delete(key);
                        window.NGToast?.('本局积分未同步，请检查试玩状态', 'error');
                        continue;
                    }
                }
                catch { }
                finally {
                    clearTimeout(timer);
                    invalidateBalanceRead();
                }
                entry.attempts++;
                if (entry.attempts >= 4) {
                    window.NGToast?.('试玩积分暂未同步，请保持本页打开，网络恢复后将重试', 'error');
                    continue;
                }
                retryDelay = Math.max(retryDelay, Math.min(30000, 2000 * 2 ** (entry.attempts - 1)));
            }
        }
        catch {
            window.NGToast?.('试玩积分暂未同步，请稍后重试', 'error');
        }
        finally {
            flushing = false;
            if (retryDelay && pending.size) {
                clearTimeout(retryTimer);
                retryTimer = setTimeout(flush, retryDelay);
            }
        }
    }
    function report(payload) {
        if (!token() || !payload || !payload.roundId)
            return;
        const key = payload.game + ':' + payload.room + ':' + payload.roundId;
        if (pending.has(key))
            return;
        pending.set(key, { payload, authToken: token(), attempts: 0 });
        setTimeout(flush, 0);
    }
    async function reserve(payload) {
        if (!payload?.roundId)
            throw new Error('回合信息无效');
        const key = payload.game + ':' + payload.room + ':' + payload.roundId;
        if (!reservations.has(key))
            reservations.set(key, request('/member/trial/reserve', payload).finally(() => reservations.delete(key)));
        return reservations.get(key);
    }
    async function settle(payload) {
        if (!payload?.roundId)
            throw new Error('回合信息无效');
        const key = payload.game + ':' + payload.room + ':' + payload.roundId;
        if (reservations.has(key))
            await reservations.get(key);
        return request('/member/trial/settle', payload);
    }
    async function cancel(payload) {
        if (!payload?.roundId)
            throw new Error('回合信息无效');
        const key = payload.game + ':' + payload.room + ':' + payload.roundId;
        if (reservations.has(key))
            await reservations.get(key);
        return request('/member/trial/cancel', payload);
    }
    document.addEventListener('visibilitychange', () => {
        if (document.hidden || !pending.size || !navigator.onLine)
            return;
        for (const entry of pending.values())
            if (entry.attempts >= 4)
                entry.attempts = 0;
        flush();
    });
    async function balance() {
        const authToken = token(), epoch = balanceEpoch, day = balanceDay();
        if (!authToken)
            return null;
        if (balanceRead?.authToken === authToken && balanceRead.epoch === epoch && balanceRead.day === day)
            return balanceRead.promise;
        const entry = { authToken, epoch, day, promise: null };
        entry.promise = request('/member/trial/balance').catch(() => null).finally(() => {
            if (balanceRead === entry)
                balanceRead = null;
        });
        balanceRead = entry;
        return entry.promise;
    }
    window.addEventListener('storage', (event) => {
        if (event.key !== 'ng_trial_balance_pulse' || !event.newValue)
            return;
        try {
            const detail = JSON.parse(event.newValue);
            if (detail?.scope === 'account' && detail.accountKey === accountKey() && Number.isFinite(Number(detail.balance)))
                window.dispatchEvent(new CustomEvent('ng-trial-balance-change', { detail: { scope: 'account', balance: Number(detail.balance) } }));
        }
        catch { }
    });
    function installGate() {
        if (document.body.dataset.ngGameGateInstalled)
            return;
        document.body.dataset.ngGameGateInstalled = '1';
        const hasToken = Boolean(token());
        if (hasToken) {
            installBalanceBubble();
            return;
        }
        const gate = document.createElement('div');
        gate.className = 'ng-game-gate';
        gate.innerHTML = `
      <div class="ng-game-gate-card" role="dialog" aria-modal="true" aria-labelledby="ngGameGateTitle" aria-describedby="ngGameGateDescription">
        <span class="ng-game-gate-icon" aria-hidden="true"></span>
        <span class="ng-game-gate-kicker">会员试玩</span>
        <strong id="ngGameGateTitle">登录后开始试玩</strong>
        <p id="ngGameGateDescription">登录即可进入游戏；试玩积分每天北京时间零点重置为 100,000，昨日余额不结转。</p>
        <div class="ng-game-gate-actions">
          <button type="button" class="ng-game-gate-login">登录 / 注册</button>
          <a class="ng-game-gate-home" href="/home/">返回导航站</a>
        </div>
      </div>`;
        document.body.appendChild(gate);
        const openLogin = () => {
            if (window.NGMember)
                window.NGMember.openAuth();
            else
                window.location.href = '/home/';
        };
        gate.querySelector('.ng-game-gate-login').addEventListener('click', openLogin);
        const releaseOnMemberChange = (event) => { if (event.detail)
            release(); };
        const release = () => {
            gate.remove();
            window.removeEventListener('ng-member-change', releaseOnMemberChange);
            window.removeEventListener('storage', releaseIfAuthenticated);
            window.removeEventListener('pageshow', releaseIfAuthenticated);
            installBalanceBubble();
        };
        const releaseIfAuthenticated = () => { if (token())
            release(); };
        window.addEventListener('ng-member-change', releaseOnMemberChange);
        window.addEventListener('storage', releaseIfAuthenticated);
        window.addEventListener('pageshow', releaseIfAuthenticated);
        gate.querySelector('.ng-game-gate-login').focus({ preventScroll: true });
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', installGate, { once: true });
    else
        installGate();
    function installBalanceBubble() {
        if (!token() || window.__NG_UNIFIED_BALANCE_POLL__)
            return;
        window.__NG_UNIFIED_BALANCE_POLL__ = setInterval(() => { if (!document.hidden)
            balance(); }, 15000);
        scheduleBalanceReset();
        balance();
    }
    function suspend() {
        clearTimeout(midnightTimer);
        if (window.__NG_UNIFIED_BALANCE_POLL__)
            clearInterval(window.__NG_UNIFIED_BALANCE_POLL__);
        window.__NG_UNIFIED_BALANCE_POLL__ = null;
        clearTimeout(retryTimer);
        retryTimer = null;
        try {
            channel?.close();
        }
        catch { }
        channel = null;
    }
    function resume(event) {
        if (event && !event.persisted)
            return;
        openChannel();
        if (token())
            installBalanceBubble();
        if (pending.size && navigator.onLine) {
            for (const entry of pending.values())
                if (entry.attempts >= 4)
                    entry.attempts = 0;
            flush();
        }
    }
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', resume);
    const canadaOrders = room => request('/member/trial/canada-orders?room=' + encodeURIComponent(room));
    const settlementPaused = game => !['canada28', 'speed28', 'flight'].includes(game);
    const serverState = (game, room) => request('/member/trial/server/state?game=' + encodeURIComponent(game) + '&room=' + encodeURIComponent(room), null, 1);
    const speedDraw = payload => request('/member/trial/server/speed28/draw', payload);
    const flightBet = payload => request('/member/trial/server/flight/bet', payload);
    const flightAction = payload => request('/member/trial/server/flight/action', payload);
    window.NGMemberGame = Object.freeze({ report, reserve, settle, cancel, balance, token, canadaOrders, settlementPaused, serverState, speedDraw, flightBet, flightAction });
})();
