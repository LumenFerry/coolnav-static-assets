(() => {
    'use strict';
    const BETTING_CLOSE_SECONDS = 30;
    const soundPreference = window.NGGameSound.create('canada28');
    const SOUND_URLS = Object.freeze({
        draw: '/canada-trial/assets/draw-ding.mp3?v=1',
        bet: '/game-audio/reference/bet.mp3?v=1',
        win: '/canada-trial/assets/win-money.mp3?v=1',
    });
    const API_BASE = String(window.__NAV_CONFIG__?.LOTTERY_API_BASE_URL || window.__NAV_CONFIG__?.API_BASE_URL || '/api').replace(/\/+$/, '');
    const Core = window.NGCanadaCore, Store = window.NGCanadaStore;
    const VALID_SELECTIONS = Core.selections;
    const roomParam = new URLSearchParams(window.location.search).get('room');
    let currentRoom = Core.normalizeRoom(roomParam);
    let roomEpoch = 0, ordersSignature = '';
    let ordersSequence = 0;
    let memberCredential = window.NGMemberGame?.token() || '';
    Store.setRoom(currentRoom);
    const context = () => ({ room: currentRoom, epoch: roomEpoch, token: window.NGMemberGame?.token() || '' });
    const isCurrent = ctx => ctx.room === currentRoom && ctx.epoch === roomEpoch && ctx.token === (window.NGMemberGame?.token() || '') && !detached;
    const app = document.getElementById('canadaTrialApp');
    const accessState = document.getElementById('accessState');
    const trialContent = document.getElementById('trialContent');
    const modal = document.getElementById('betModal');
    const quickModal = document.getElementById('quickModal');
    const guideModal = document.getElementById('guideModal');
    const roomSettings = document.getElementById('roomSettings');
    const modalBody = document.getElementById('betModalBody');
    const scratchPanel = document.getElementById('scratchPanel');
    const scratchCanvas = document.getElementById('scratchCanvas');
    const toast = document.getElementById('trialToast');
    const winLayer = document.getElementById('winLayer');
    let settlementTimer = 0;
    let winSoundTimer = 0, balanceRefreshing = false;
    const state = {
        authorized: false,
        draws: [],
        countdown: 0,
        nextDrawAt: '',
        timeZone: 'Asia/Shanghai',
        source: '',
        refreshing: false,
        scratchMode: false,
        scratchRevealed: false,
        scratchRevealedIssue: '',
        soundEnabled: soundPreference.enabled,
        account: Core.normalizeAccount(null),
        submitting: false, settling: false, available: false, syncedAt: 0, deadline: 0,
        selections: new Map(),
    };
    let refreshTimer = 0;
    let countdownTimer = 0;
    let presenceTimer = 0, presenceController = null, presenceCounts = null, roomReturn = null;
    let toastTimer = 0;
    let activeController = null;
    let nextZeroRefreshAt = 0;
    const soundPlayers = new Map();
    let previousIssue = '';
    let scratchDrawing = false;
    const scratchRevealRatio = .65;
    let scratchLastPoint = null;
    let scratchCheckTimer = 0;
    let scratchPreparedIssue = '';
    let detached = false, initialized = false, revealTimer = 0, activeModalReturn = null, winReturn = null, lastCue = { name: '', at: 0 };
    let sharedMessages = [], sharedName = '', chatSignature = '', systemMessages = [];
    let deferredSettlement = null;
    let chatScrollFrame = 0, chatRenderFrame = 0;
    let drawSource = null, drawSignature = '', historyDraws = null, historyZone = '', currentDrawSignature = '', oddsRoom = '', presenceSignature = '';
    let chatWindow = [], followFrame = 0, followingUntil = 0;
    const numberFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
    const balanceFormatter = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const activity = window.NGTrialActivity.create('canada28', document.getElementById('trialActivity'), (items, name, events, envelope) => {
        if (envelope && (envelope.game_id !== 'canada28' || envelope.room_id !== currentRoom))
            return;
        sharedMessages = items;
        sharedName = name;
        systemMessages = events;
        if (envelope?.presence?.game_id === 'canada28' && envelope.presence.room_id === currentRoom) {
            presenceCounts = { [currentRoom]: envelope.presence.count };
            renderRoomPresence();
        }
        if (envelope?.state)
            applyRoomState(envelope.state);
        scheduleBets();
        updateCountdown();
        const next = JSON.stringify(items.filter(row => !row.isBot).map(row => [row.id, row.selections]));
        if (envelope && ordersSignature !== next) {
            ordersSignature = next;
            const ctx = context();
            clearTimeout(settlementTimer);
            settlementTimer = setTimeout(() => { if (isCurrent(ctx))
                void settlePendingBets(); }, 250);
        }
    }, currentRoom);
    const normalizeDraw = Core.normalizeDraw;
    function issueAfter(issue) {
        const raw = String(issue || '');
        if (!/^\d+$/.test(raw))
            return '--';
        try {
            return String(BigInt(raw) + 1n);
        }
        catch {
            return String(Number(raw) + 1);
        }
    }
    function formatNumber(value) {
        return numberFormatter.format(Number(value) || 0);
    }
    function formatBalance(value) {
        return balanceFormatter.format(Number(value) || 0);
    }
    function formatOdds(value) { return Number(value).toFixed(2).replace(/\.?(0+)$/, ''); }
    function roomTitle(room) { return `加拿大28-${room}`; }
    function roomRuleText() { return `${currentRoom} 倍场独立规则；所有赔率含本金，无返水。服务端按同用户、同倍场、同一期全部已录取订单累计校验与结算。`; }
    function specialRuleText() {
        if (currentRoom === '1.8')
            return '开13时命中的小、单返还1.8倍；开14时命中的大、双返还1.8倍；命中组合回本。';
        if (currentRoom === '1.88')
            return '开13/14时，命中的大小单双按当期全部玩法总额计算：≤50,000返还1.88倍，>50,000返还1.8倍；命中组合回本。';
        if (currentRoom === '2.0')
            return '开13时命中的小、单返还1.6倍；开14时命中的大、双返还1.6倍；命中组合回本。';
        if (currentRoom === '2.8')
            return '当期大小单双合计≥50,000按2.7倍；组合合计≥30,000按5.9倍。开13/14或对子/顺子/豹子时，仅命中的大小单双和组合回本；其他玩法正常赔付。';
        return '三球含0或9时，命中的大小单双和组合回本；开13/14时，命中的大小单双、组合和对子回本。仅出现对子/顺子/豹子而未触发上述条件时，大小单双和组合正常赔付。';
    }
    function updateOddsUI() {
        if (oddsRoom === currentRoom)
            return;
        oddsRoom = currentRoom;
        document.title = roomTitle(currentRoom);
        window.NGTrialPresence?.start('canada28', currentRoom);
        renderRoomPresence();
        const guideTitle = document.getElementById('guideRoomTitle');
        if (guideTitle)
            guideTitle.textContent = `${roomTitle(currentRoom)} 玩法规则`;
        document.querySelectorAll('#roomSwitcher [data-room]').forEach(button => { const active = button.dataset.room === currentRoom; button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active)); });
        const summary = document.getElementById('roomRuleSummary');
        if (summary) {
            const span = summary.querySelector('span');
            if (span)
                span.textContent = roomRuleText();
            else
                summary.textContent = roomRuleText();
        }
        document.querySelectorAll('[data-selection]').forEach(button => { const rate = Core.oddsFor(button.dataset.selection, currentRoom), small = button.querySelector('small'); if (small && Number.isFinite(rate)) {
            small.textContent = `1:${formatOdds(rate)}`;
            small.dataset.originalLabel = small.textContent;
        } button.dataset.odds = String(rate); });
        const rate = key => formatOdds(Core.oddsFor(key, currentRoom));
        const setGuide = (id, text) => { const node = document.querySelector(`#${id} span`); if (node)
            node.textContent = text; };
        setGuide('guideSize', `和值 0–13 为小，14–27 为大，赔率 ${rate('大')} 倍。`);
        setGuide('guideParity', `和值为单数或双数，赔率 ${rate('单')} 倍。`);
        setGuide('guideCombo', `大单、小双为 ${rate('大单')} 倍；大双、小单为 ${rate('大双')} 倍。`);
        setGuide('guideExtreme', `和值 0–5 为极小，22–27 为极大，赔率 ${rate('极大')} 倍。`);
        setGuide('guideRelation', `按和值除以 3 的余数判定：余 0 为龙，余 1 为虎，余 2 为豹；均为 ${rate('龙')} 倍。`);
        setGuide('guideShape', `豹子 ${rate('豹子')} 倍、对子 ${rate('对子')} 倍、顺子 ${rate('顺子')} 倍；顺子包含 890、901 及其排列。`);
        setGuide('guideSpecial', specialRuleText() + ' 所有倍数均含本金。无返水。新订单使用新规则，已录取旧订单不追溯改赔。');
        const definition = window.NGCanadaRules.DEFINITIONS[currentRoom], limit = pick => formatNumber(Core.limitFor(pick, currentRoom));
        setGuide('guideLimits', `当期总注${formatNumber(definition.total)}；大小单双各${limit('大')}；组合各${limit('大双')}；极大/极小各${limit('极大')}；对子${limit('对子')}；顺子${limit('顺子')}；豹子${limit('豹子')}；龙/虎/豹各${limit('龙')}。数字0/27各1,000，1/26各2,000，2/25各5,000，其余各10,000。单期最高含本金返还1,000,000。`);
        setGuide('guideNumbers', Array.from({ length: 14 }, (_, i) => `${String(i).padStart(2, '0')}/${27 - i}：${rate(String(i))}倍`).join('；') + '。');
    }
    function buildRoomSwitcher() {
        const host = document.getElementById('roomSwitcher');
        if (!host || host.childElementCount)
            return;
        Core.ROOMS.forEach(room => { const button = document.createElement('button'); button.type = 'button'; button.dataset.room = room; button.textContent = `${room}倍场`; button.setAttribute('aria-label', `切换到加拿大28 ${room} 倍场`); host.append(button); });
        host.addEventListener('click', event => { const button = event.target.closest('[data-room]'); if (button && !state.submitting && !state.settling) {
            const next = Core.normalizeRoom(button.dataset.room);
            setRoomSwitcher(false);
            if (next !== currentRoom)
                void switchRoom(next);
        } });
    }
    async function switchRoom(next) {
        roomEpoch++;
        activity.stop();
        window.NGTrialPresence?.stop();
        activeController?.abort();
        presenceController?.abort();
        presenceController = null;
        clearTimeout(settlementTimer);
        clearTimeout(winSoundTimer);
        stopSounds();
        closeWinLayer();
        document.querySelectorAll('.ct-bill-detail-modal').forEach(node => node.remove());
        document.body.classList.remove('ct-bill-detail-open');
        currentRoom = next;
        Store.setRoom(next);
        state.account = Core.normalizeAccount({ balance: 0, bets: [] });
        state.draws = [];
        state.available = false;
        state.deadline = 0;
        state.countdown = 0;
        state.refreshing = false;
        state.settling = false;
        state.submitting = false;
        sharedMessages = [];
        systemMessages = [];
        sharedName = '';
        chatSignature = '';
        ordersSignature = '';
        presenceCounts = null;
        deferredSettlement = null;
        previousIssue = '';
        scratchPreparedIssue = '';
        state.scratchRevealed = false;
        state.scratchRevealedIssue = '';
        state.selections.clear();
        drawSource = null;
        drawSignature = '';
        historyDraws = null;
        currentDrawSignature = '';
        oddsRoom = '';
        presenceSignature = '';
        chatWindow = [];
        state.visibleBets = 20;
        state.closedIssue = '';
        cancelAnimationFrame(followFrame);
        followFrame = 0;
        followingUntil = 0;
        document.getElementById('chatScroll').scrollTo({ top: 0, behavior: 'instant' });
        document.getElementById('commandInput').value = '';
        activity.setRoom(next);
        const url = new URL(window.location.href);
        url.searchParams.set('room', next);
        window.history.replaceState({}, '', url);
        resetModalSelections();
        updateOddsUI();
        render();
        const ctx = context();
        if (!ctx.token)
            return;
        try {
            await syncServerOrders(ctx);
            if (!isCurrent(ctx))
                return;
            if (!state.authorized) {
                await verifySite();
                if (!isCurrent(ctx))
                    return;
                accessState.hidden = true;
                trialContent.hidden = false;
                app.removeAttribute('aria-busy');
                startTimers();
            }
            renderWallet();
            renderBets();
            void activity.start();
            await refreshDraws({ quiet: true });
            void refreshPresence();
            showToast(`已切换到 ${next} 倍场，未提交的选择已清空。`);
        }
        catch {
            if (isCurrent(ctx))
                showToast('新房间尚未同步，请刷新重试。');
        }
    }
    function accountChanged() { const credential = window.NGMemberGame?.token() || ''; if (credential === memberCredential)
        return; memberCredential = credential; void switchRoom(currentRoom); }
    function setRoomSwitcher(open) {
        document.getElementById('roomSwitcher').hidden = !open;
        document.getElementById('roomToggle').setAttribute('aria-expanded', String(open));
    }
    function renderRoomPresence() {
        const count = presenceCounts?.[currentRoom], valid = Number.isSafeInteger(count) && count >= 0;
        const signature = currentRoom + ':' + (valid ? count : '--');
        if (signature === presenceSignature)
            return;
        presenceSignature = signature;
        const title = document.getElementById('gameTitle'), marker = title.querySelector('i');
        title.textContent = roomTitle(currentRoom) + ' (' + (valid ? count : '--') + ')';
        if (marker)
            title.append(marker);
        document.getElementById('roomMemberCount').textContent = valid ? `当前 ${count} 人在线 ›` : '人数暂未同步 ›';
    }
    async function refreshPresence() {
        if (detached || document.hidden || presenceController)
            return;
        const ctx = context(), controller = new AbortController();
        presenceController = controller;
        const timeout = setTimeout(() => controller.abort(), 8000);
        try {
            const response = await fetch('/api/public/trial-activity/presence?game=canada28&room=' + encodeURIComponent(ctx.room), { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
            if (!response.ok)
                throw Error('presence');
            const payload = await response.json();
            if (isCurrent(ctx) && payload.game_id === 'canada28' && payload.room_id === ctx.room)
                presenceCounts = payload.counts;
        }
        catch {
            if (isCurrent(ctx))
                presenceCounts = null;
        }
        finally {
            clearTimeout(timeout);
            if (presenceController === controller)
                presenceController = null;
            if (isCurrent(ctx))
                renderRoomPresence();
        }
    }
    function openRoomSettings() {
        setMorePanel(false);
        setRoomSwitcher(false);
        roomReturn = document.activeElement;
        roomSettings.hidden = false;
        syncModalState();
        updateSoundButton();
        document.getElementById('closeRoomSettings').focus({ preventScroll: true });
        void refreshPresence();
    }
    function closeRoomSettings() {
        roomSettings.hidden = true;
        syncModalState();
        roomReturn?.focus?.({ preventScroll: true });
    }
    function setMorePage(page) {
        document.querySelectorAll('[data-more-page]').forEach(node => { node.hidden = Number(node.dataset.morePage) !== page; });
        document.querySelectorAll('[data-more-to]').forEach(node => node.setAttribute('aria-pressed', String(Number(node.dataset.moreTo) === page)));
    }
    function formatCountdown(value) {
        const seconds = Math.max(0, Math.floor(Number(value) || 0));
        const minutes = Math.floor(seconds / 60);
        return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    }
    function drawOutcomes(draw) { return new Set([String(draw.sum), draw.size, draw.parity, draw.combination, draw.extreme, draw.dragonTiger, draw.shape].filter(Boolean)); }
    function showWinLayer(amount) {
        if (!winLayer || !(amount > 0))
            return;
        document.getElementById('winAmount').textContent = `+${formatNumber(amount)}`;
        if (winLayer.hidden)
            winReturn = document.activeElement;
        winLayer.hidden = false;
        syncModalState();
        document.body.classList.add('ct-modal-open');
        window.requestAnimationFrame(() => document.getElementById('closeWinLayer')?.focus({ preventScroll: true }));
    }
    function closeWinLayer() {
        if (!winLayer)
            return;
        winLayer.hidden = true;
        syncModalState();
        winReturn?.focus?.({ preventScroll: true });
        if (!topModal())
            document.body.classList.remove('ct-modal-open');
    }
    function concealedDrawIssue() {
        if (!state.scratchMode)
            return '';
        const issues = [state.draws[0]?.issue, ...systemMessages.filter(event => event?.id?.endsWith(':result')).map(event => event.id.split(':')[0])]
            .map(value => String(value || '')).filter(value => /^\d{1,24}$/.test(value));
        const newest = issues.reduce((latest, issue) => !latest || BigInt(issue) > BigInt(latest) ? issue : latest, '');
        return newest && !(state.scratchRevealed && state.scratchRevealedIssue === newest) ? newest : '';
    }
    function presentSettlement(result) {
        if (!document.hidden && result.net > 0)
            showWinLayer(result.net);
        window.clearTimeout(winSoundTimer);
        if (result.payout > 0 && !document.hidden && !detached) {
            winSoundTimer = window.setTimeout(() => playCue('win'), 1000);
        }
        showToast(result.payout > 0 ? '结算完成，返还 ' + formatNumber(result.payout) + ' 积分' : '本期试玩记录已完成结算。');
    }
    function presentDeferredSettlement() {
        if (!deferredSettlement || concealedDrawIssue() === deferredSettlement.issue)
            return;
        const result = deferredSettlement;
        deferredSettlement = null;
        presentSettlement(result);
    }
    async function settlePendingBets(draws = state.draws) {
        if (state.settling)
            return;
        const ctx = context();
        state.settling = true;
        let result;
        try {
            const backgroundSettled = await syncServerOrders(ctx);
            if (!isCurrent(ctx))
                return;
            const drawn = new Set(draws.map(d => String(d.issue))), periods = new Map();
            for (const bet of state.account.bets)
                if (bet.room === ctx.room && bet.status === 'pending' && drawn.has(bet.issue) && bet.ruleVersion === Core.ruleVersionFor(bet.room))
                    periods.set(bet.room + ':' + bet.issue, bet);
            const visibleSettled = backgroundSettled.filter(b => b.room === currentRoom);
            result = { count: visibleSettled.length, payout: visibleSettled.reduce((n, b) => n + b.payout, 0), net: visibleSettled.reduce((n, b) => n + b.payout - b.amount, 0), batches: visibleSettled.map(b => ({ issue: b.issue })) };
            for (const bet of periods.values()) {
                const batchId = bet.id.slice(0, bet.id.lastIndexOf(':'));
                const settled = await window.NGMemberGame.settle({ game: 'canada28', room: bet.room, ruleVersion: bet.ruleVersion, roundId: 'c:' + bet.room.replace('.', '_') + ':' + bet.issue + ':' + batchId });
                if (!isCurrent(ctx) || settled.game_id !== 'canada28' || settled.room_id !== ctx.room || settled.issue_no !== bet.issue || settled.bets.some(b => b.room !== ctx.room || b.issue !== bet.issue))
                    return;
                const saved = await Store.update(account => { const final = new Map(settled.bets.map(b => [b.id, b])); return { ...account, balance: settled.balance, bets: account.bets.map(b => final.get(b.id) || b) }; });
                if (!isCurrent(ctx))
                    return;
                state.account = saved;
                if (bet.room === currentRoom) {
                    result.count += settled.count;
                    result.payout += settled.payout;
                    result.net += settled.net;
                    result.batches.push(...settled.batches);
                }
            }
            if (!isCurrent(ctx))
                return;
            renderWallet();
            renderBets();
            if (!result.count)
                return;
            const concealedIssue = concealedDrawIssue();
            if (result.batches?.some(batch => batch.issue === concealedIssue))
                deferredSettlement = { issue: concealedIssue, net: result.net, payout: result.payout };
            else
                presentSettlement(result);
        }
        catch {
            if (isCurrent(ctx))
                showToast('服务端订单同步失败，已录取订单仍会由服务端结算。');
        }
        finally {
            if (isCurrent(ctx))
                state.settling = false;
        }
    }
    async function syncServerOrders(ctx = context()) {
        const sequence = ++ordersSequence;
        const data = await window.NGMemberGame.canadaOrders(ctx.room);
        if (!isCurrent(ctx))
            throw Error('房间已切换');
        if (sequence !== ordersSequence)
            return [];
        if (data?.game_id !== 'canada28' || data.room_id !== ctx.room || !Array.isArray(data.bets) || data.bets.some(b => b.room !== ctx.room || b.room_id !== ctx.room || b.game_id !== 'canada28' || b.issue_no !== b.issue) || !Number.isFinite(Number(data.balance)))
            throw Error('服务端订单作用域不匹配');
        const pending = new Set(state.account.bets.filter(b => b.status === 'pending').map(b => b.id));
        const completed = data.bets.filter(b => pending.has(b.id) && b.status !== 'pending');
        const saved = await Store.update(account => sequence === ordersSequence ? ({ ...account, balance: Number(data.balance), bets: data.bets }) : account);
        if (!isCurrent(ctx))
            throw Error('房间已切换');
        if (sequence !== ordersSequence)
            return [];
        state.account = saved;
        return completed;
    }
    function animateDrawResult() {
        const targets = [document.querySelector('.ct-latest'), scratchPanel];
        targets.forEach((target) => target?.classList.remove('is-revealing'));
        void document.body.offsetWidth;
        targets.forEach((target) => target?.classList.add('is-revealing'));
        window.clearTimeout(revealTimer);
        revealTimer = window.setTimeout(() => targets.forEach((target) => target?.classList.remove('is-revealing')), 900);
    }
    async function fetchJson(path, timeoutMs = 10000) {
        activeController?.abort();
        const controller = new AbortController();
        activeController = controller;
        const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(`${API_BASE}${path}`, {
                cache: 'no-store',
                credentials: 'same-origin',
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            });
            if (!response.ok)
                throw new Error(`HTTP ${response.status}`);
            return await response.json();
        }
        finally {
            window.clearTimeout(timeout);
            if (activeController === controller)
                activeController = null;
        }
    }
    async function verifySite() {
        const payload = await fetchJson('/public/site-config', 20000);
        const site = payload?.site || payload?.data || payload;
        const allowed = /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(String(site?.id || '').trim())
            && (!site.status || site.status === 'RUNNING');
        if (!allowed)
            throw new Error('当前导航站暂未开放试玩，请稍后重试。');
        state.authorized = true;
        window.NGSiteIcon?.apply(site);
    }
    function applyRoomState(payload) {
        if (payload?.game_id !== 'canada28' || payload.room_id !== currentRoom || !Array.isArray(payload.data) || payload.data.some(row => row.game_id !== 'canada28' || row.room_id !== currentRoom || row.issue_no !== String(row.issue)))
            throw Error('房间开奖作用域不一致');
        const signature = payload.data === drawSource ? drawSignature : JSON.stringify(payload.data);
        const seen = new Set(), draws = signature === drawSignature ? state.draws : payload.data.map(row => normalizeDraw(row)).filter(draw => draw && !seen.has(draw.issue) && Boolean(seen.add(draw.issue))).sort((a, b) => BigInt(a.issue) > BigInt(b.issue) ? -1 : 1);
        if (!draws.length || payload.issue_no !== issueAfter(draws[0].issue))
            throw Error('房间期号不一致');
        const prior = String(state.draws[0]?.issue || '');
        if (prior && BigInt(draws[0].issue) < BigInt(prior))
            return;
        drawSource = payload.data;
        drawSignature = signature;
        if (['CLOSED', 'DRAWING'].includes(payload.status))
            state.closedIssue = payload.issue_no;
        const precise = Date.parse(payload.nextDrawAt) - Date.parse(payload.serverNow);
        const deadline = Date.now() + Math.max(0, Math.min(3600000, Number.isFinite(precise) ? precise : Math.max(0, Number(payload.countdownSeconds) || 0) * 1000)) - 100;
        state.deadline = prior === draws[0].issue && state.deadline ? Math.min(state.deadline, deadline) : deadline;
        state.draws = draws;
        state.syncedAt = Date.now();
        state.available = payload.available === true && payload.meta?.stale !== true && payload.meta?.verification?.status !== 'mismatch';
        state.nextDrawAt = String(payload.nextDrawAt || '');
        state.timeZone = String(payload.meta?.timeZone || 'Asia/Shanghai');
        state.source = String(payload.meta?.source || '本站开奖服务');
        if (state.deadline > Date.now())
            nextZeroRefreshAt = 0;
        renderCurrentDraw();
        renderHistory();
        updateCountdown();
        if (modal.hidden)
            document.getElementById('betModalIssue').textContent = `第 ${nextIssue()} 期`;
        if (prior && prior !== draws[0].issue) {
            playCue('draw');
            animateDrawResult();
            const ctx = context();
            clearTimeout(settlementTimer);
            settlementTimer = setTimeout(() => { if (isCurrent(ctx))
                void settlePendingBets(); }, 760);
        }
    }
    async function refreshDraws({ quiet = false } = {}) {
        if (!state.authorized || state.refreshing || detached || document.hidden)
            return;
        const ctx = context();
        state.refreshing = true;
        document.getElementById('refreshDraws')?.setAttribute('aria-busy', 'true');
        try {
            const payload = await fetchJson('/public/trial-activity/state?game=canada28&room=' + encodeURIComponent(ctx.room));
            if (!isCurrent(ctx))
                return;
            applyRoomState(payload);
            renderBets();
            await settlePendingBets();
        }
        catch (error) {
            if (!isCurrent(ctx))
                return;
            state.available = false;
            currentDrawSignature = '';
            updateCountdown();
            if (detached)
                return;
            document.getElementById('sourceState').textContent = '同步暂时受阻';
            document.getElementById('sourceState').style.color = 'var(--ct-danger)';
            if (!quiet)
                showToast('开奖数据同步失败，请稍后重试。');
        }
        finally {
            if (isCurrent(ctx)) {
                state.refreshing = false;
                document.getElementById('refreshDraws')?.removeAttribute('aria-busy');
            }
        }
    }
    function updateCountdown() {
        const countdown = document.getElementById('countdown');
        if (!countdown)
            return;
        state.countdown = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
        countdown.textContent = formatCountdown(state.countdown);
        countdown.dateTime = `PT${Math.max(0, Math.floor(state.countdown))}S`;
        const scratchCountdown = document.getElementById('scratchCountdown');
        if (scratchCountdown) {
            scratchCountdown.textContent = countdown.textContent;
            scratchCountdown.dateTime = countdown.dateTime;
        }
        const offline = !state.available || Date.now() - state.syncedAt > 30000 || navigator.onLine === false;
        const closed = offline || roundClosed();
        const badge = document.getElementById('closeBadge');
        const status = document.getElementById('bettingState');
        badge.textContent = offline ? '待同步' : closed ? '封盘中' : '可下注';
        badge.classList.toggle('is-closed', closed);
        status.textContent = offline ? '数据未同步，请刷新后操作' : closed ? '等待下一期开放' : '第 ' + nextIssue() + ' 期可下注';
        document.querySelector('#commandForm > button').disabled = closed || state.submitting;
        const input = document.getElementById('commandInput');
        input.disabled = closed;
        input.placeholder = offline ? '开奖数据同步中' : closed ? '封盘中禁止下注' : '输入文字指令下注';
        document.getElementById('deskBet').disabled = closed || state.submitting;
        document.getElementById('quickBet').disabled = closed || state.submitting;
        updateSelectionSummary();
        updateQuickConfirm();
    }
    function nextIssue() {
        return issueAfter(state.draws[0]?.issue);
    }
    function roundClosed() { return state.closedIssue === nextIssue() || state.countdown <= BETTING_CLOSE_SECONDS || systemMessages.some(message => message.id === nextIssue() + ':closed'); }
    function renderBallSequence(host, draw) {
        if (!host || !draw)
            return;
        host.replaceChildren();
        draw.balls.forEach((number, index) => {
            const ball = document.createElement('b');
            ball.textContent = String(number);
            host.appendChild(ball);
            const symbol = document.createElement('i');
            symbol.textContent = index === 2 ? '=' : '+';
            host.appendChild(symbol);
        });
        const sum = document.createElement('strong');
        sum.textContent = String(draw.sum);
        host.appendChild(sum);
    }
    function prepareScratch() {
        if (detached || !state.scratchMode || !scratchCanvas || scratchPanel.hidden)
            return;
        const balls = document.getElementById('scratchBalls');
        if (state.scratchRevealed) {
            scratchCanvas.hidden = true;
            balls?.style.removeProperty('visibility');
            return;
        }
        scratchCanvas.hidden = false;
        const rect = scratchCanvas.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1)
            return;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio);
        const issue = String(state.draws[0]?.issue || '');
        const sameCard = Boolean(issue && scratchPreparedIssue === issue);
        if (sameCard && scratchCanvas.width === width && scratchCanvas.height === height) {
            balls?.style.removeProperty('visibility');
            return;
        }
        let mask = null;
        if (sameCard) {
            mask = document.createElement('canvas');
            mask.width = scratchCanvas.width;
            mask.height = scratchCanvas.height;
            mask.getContext('2d').drawImage(scratchCanvas, 0, 0);
        }
        window.clearTimeout(scratchCheckTimer);
        scratchCheckTimer = 0;
        scratchDrawing = false;
        scratchLastPoint = null;
        scratchCanvas.width = width;
        scratchCanvas.height = height;
        scratchCanvas.style.pointerEvents = 'auto';
        scratchCanvas.hidden = false;
        const context = scratchCanvas.getContext('2d', { willReadFrequently: true });
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.globalCompositeOperation = 'source-over';
        if (mask)
            context.drawImage(mask, 0, 0, rect.width, rect.height);
        else {
            context.fillStyle = '#b7b5c7';
            context.fillRect(0, 0, rect.width, rect.height);
            context.fillStyle = '#f7f6fc';
            context.font = `500 ${Math.max(10, Math.min(12, rect.width / 20))}px sans-serif`;
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillText(issue ? '已有结果请刮开涂层' : '等待开奖结果', rect.width / 2, Math.max(18, rect.height * .3));
        }
        context.globalCompositeOperation = 'destination-out';
        scratchPreparedIssue = issue;
        balls?.style.removeProperty('visibility');
    }
    function scratchCoverage(context) {
        const pixels = context.getImageData(0, 0, scratchCanvas.width, scratchCanvas.height).data;
        let transparent = 0;
        let sampled = 0;
        for (let index = 3; index < pixels.length; index += 4) {
            sampled += 1;
            if (pixels[index] < 32)
                transparent += 1;
        }
        return sampled ? transparent / sampled : 0;
    }
    function scratchAt(event) {
        if (detached || !state.scratchMode || scratchCanvas.hidden || !scratchDrawing || scratchCanvas.style.pointerEvents === 'none')
            return;
        const rect = scratchCanvas.getBoundingClientRect();
        const context = scratchCanvas.getContext('2d');
        const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        context.lineWidth = 40;
        context.lineCap = 'round';
        context.lineJoin = 'round';
        context.beginPath();
        if (scratchLastPoint) {
            context.moveTo(scratchLastPoint.x, scratchLastPoint.y);
            context.lineTo(point.x, point.y);
            context.stroke();
        }
        else {
            context.arc(point.x, point.y, 20, 0, Math.PI * 2);
            context.fill();
        }
        scratchLastPoint = point;
        if (!scratchCheckTimer)
            scratchCheckTimer = window.setTimeout(checkScratchCompletion, 100);
    }
    function checkScratchCompletion() {
        window.clearTimeout(scratchCheckTimer);
        scratchCheckTimer = 0;
        if (detached || !state.scratchMode || state.scratchRevealed || scratchCanvas.hidden)
            return;
        if (scratchCoverage(scratchCanvas.getContext('2d')) >= scratchRevealRatio)
            revealScratch();
    }
    function revealScratch() {
        window.clearTimeout(scratchCheckTimer);
        scratchCheckTimer = 0;
        scratchDrawing = false;
        scratchLastPoint = null;
        state.scratchRevealed = true;
        state.scratchRevealedIssue = String(state.draws[0]?.issue || '');
        const context = scratchCanvas?.getContext('2d');
        if (context)
            context.clearRect(0, 0, scratchCanvas.width, scratchCanvas.height);
        if (scratchCanvas) {
            scratchCanvas.style.pointerEvents = 'none';
            scratchCanvas.hidden = true;
        }
        const balls = document.getElementById('scratchBalls');
        balls?.setAttribute('aria-hidden', 'false');
        balls?.style.removeProperty('visibility');
        renderBets();
        presentDeferredSettlement();
    }
    function soundPlayer(name) {
        if (!SOUND_URLS[name])
            return null;
        if (!soundPlayers.has(name)) {
            const player = new Audio(SOUND_URLS[name]);
            player.preload = 'auto';
            player.volume = name === 'win' ? .78 : .54;
            soundPlayers.set(name, player);
        }
        return soundPlayers.get(name);
    }
    async function refreshBalance() {
        if (balanceRefreshing || state.submitting || state.settling || detached)
            return;
        balanceRefreshing = true;
        const ctx = context();
        const button = document.getElementById('resetBalance');
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        try {
            const unified = await window.NGMemberGame.balance();
            if (!unified || !Number.isFinite(Number(unified.balance)))
                throw Error('统一积分账户暂时无法连接');
            if (!isCurrent(ctx))
                return;
            const saved = await Store.syncBalance(Number(unified.balance));
            if (!isCurrent(ctx))
                return;
            state.account = saved;
            renderWallet();
            showToast('统一积分已同步。');
        }
        catch (error) {
            if (!detached)
                showToast(error.message || '同步失败，请稍后重试');
        }
        finally {
            balanceRefreshing = false;
            button.disabled = false;
            button.removeAttribute('aria-busy');
        }
    }
    function playCue(name) {
        if (!SOUND_URLS[name] || !state.soundEnabled || !soundPreference.activated || document.hidden || detached)
            return;
        if (lastCue.name === name && performance.now() - lastCue.at < 55)
            return;
        lastCue = { name, at: performance.now() };
        const player = soundPlayer(name);
        if (!player)
            return;
        try {
            player.pause();
            player.currentTime = 0;
            player.play()?.catch?.(() => { });
        }
        catch { }
    }
    function renderCurrentDraw() {
        const draw = state.draws[0];
        const signature = JSON.stringify([draw, state.source, state.scratchMode, state.scratchRevealed, state.scratchRevealedIssue]);
        if (signature === currentDrawSignature)
            return;
        currentDrawSignature = signature;
        if (!draw) {
            for (const id of ['currentIssue', 'nextIssue', 'scratchNextIssue', 'scratchIssue'])
                document.getElementById(id).textContent = '--';
            for (const id of ['currentBalls', 'scratchBalls'])
                document.getElementById(id).replaceChildren();
            return;
        }
        document.getElementById('currentIssue').textContent = draw.issue;
        document.getElementById('nextIssue').textContent = nextIssue();
        document.getElementById('scratchNextIssue').textContent = nextIssue();
        document.getElementById('scratchIssue').textContent = draw.issue;
        renderBallSequence(document.getElementById('currentBalls'), draw);
        renderBallSequence(document.getElementById('scratchBalls'), draw);
        const outcomes = drawOutcomes(draw);
        const tags = [...outcomes].filter((item) => !/^\d+$/.test(item) && item !== draw.combination).slice(0, 4);
        const tagHost = document.getElementById('currentTags');
        tagHost.replaceChildren();
        [draw.combination, ...tags].filter(Boolean).forEach((label) => {
            const tag = document.createElement('span');
            tag.textContent = label;
            tagHost.appendChild(tag);
        });
        const source = document.getElementById('sourceState');
        source.replaceChildren();
        const liveDot = document.createElement('i');
        liveDot.setAttribute('aria-hidden', 'true');
        source.append(liveDot, document.createTextNode(state.source ? ' 已同步' : ' 本站开奖'));
        source.removeAttribute('style');
        if (previousIssue && previousIssue !== draw.issue) {
            state.scratchRevealed = false;
            state.scratchRevealedIssue = '';
            if (state.scratchMode)
                document.getElementById('scratchBalls').style.visibility = 'hidden';
            if (state.scratchMode)
                window.requestAnimationFrame(prepareScratch);
        }
        document.getElementById('scratchBalls')?.setAttribute('aria-hidden', String(state.scratchMode && !state.scratchRevealed));
        previousIssue = draw.issue;
        presentDeferredSettlement();
    }
    function renderWallet() {
        document.getElementById('balance').textContent = formatBalance(state.account.balance);
        const roomBets = state.account.bets.filter(bet => Core.normalizeRoom(bet.room) === currentRoom);
        document.getElementById('pendingCount').textContent = String(roomBets.filter((bet) => bet.status === 'pending').length);
        document.getElementById('wonCount').textContent = String(roomBets.filter((bet) => bet.status === 'won').length);
    }
    function updateChatJump() {
        chatScrollFrame = 0;
        const scroller = document.getElementById('chatScroll');
        document.getElementById('jumpToLatest').hidden = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 48;
    }
    function scheduleChatJump() {
        if (!chatScrollFrame && !detached)
            chatScrollFrame = window.requestAnimationFrame(updateChatJump);
    }
    function scheduleBets() {
        if (!chatRenderFrame && !detached)
            chatRenderFrame = requestAnimationFrame(() => { chatRenderFrame = 0; if (!detached)
                renderBets(); });
    }
    function renderBets({ showOlder = false, follow = false } = {}) {
        cancelAnimationFrame(chatRenderFrame);
        chatRenderFrame = 0;
        const host = document.getElementById('betList');
        const empty = document.getElementById('betEmpty');
        let messages = window.NGCanadaChat.messages(sharedMessages, state.account.bets, state.draws, sharedName, systemMessages, { concealedIssue: concealedDrawIssue(), room: currentRoom });
        const scroller = document.getElementById('chatScroll'), initial = !chatSignature;
        const atBottom = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 48 || performance.now() < followingUntil;
        const reading = !initial && !atBottom && !follow;
        if (reading && chatWindow.length) {
            const retained = new Map(chatWindow.map(row => [row.key, row]));
            for (const row of messages)
                retained.set(row.key, row);
            messages = [...retained.values()].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0) || a.key.localeCompare(b.key));
            const start = messages.findIndex(row => row.key === chatWindow[0].key);
            if (start >= 0)
                state.visibleBets = Math.min(250, Math.max(state.visibleBets || 20, messages.length - start));
        }
        const visible = messages.slice(-Math.min(250, state.visibleBets || 20));
        const signature = JSON.stringify(visible);
        if (signature === chatSignature)
            return;
        const top = reading ? scroller.getBoundingClientRect().top : 0;
        const first = reading ? [...host.children].find(node => node.getBoundingClientRect().bottom > top) : null;
        const anchor = first ? { key: first.dataset.messageKey, top: first.getBoundingClientRect().top } : null;
        empty.hidden = visible.length > 0;
        document.getElementById('loadMoreBets').hidden = visible.length >= messages.length || visible.length >= 250;
        chatSignature = signature;
        chatWindow = visible;
        window.NGCanadaChat.reconcile(host, visible, { loadBill: activity.loadBill, animate: !initial && !showOlder });
        if (follow || initial || atBottom && !showOlder)
            followLatest(initial);
        else if (anchor) {
            const node = [...host.children].find(n => n.dataset.messageKey === anchor.key);
            if (node)
                scroller.scrollTop += node.getBoundingClientRect().top - anchor.top;
        }
        scheduleChatJump();
    }
    function followLatest(immediate = false) {
        const scroller = document.getElementById('chatScroll');
        if (immediate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            scroller.scrollTop = scroller.scrollHeight;
            followingUntil = 0;
            return;
        }
        followingUntil = performance.now() + 240;
        if (followFrame)
            return;
        const step = () => {
            followFrame = 0;
            if (detached)
                return;
            const gap = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
            if (gap > 1 && performance.now() < followingUntil) {
                scroller.scrollTop += Math.max(1, gap * .35);
                followFrame = requestAnimationFrame(step);
            }
            else {
                scroller.scrollTop = scroller.scrollHeight;
                followingUntil = 0;
                scheduleChatJump();
            }
        };
        followFrame = requestAnimationFrame(step);
    }
    function formatDrawTime(draw) {
        const sourceValue = window.NGDateTime?.sourceTime(draw?.time, '');
        if (sourceValue)
            return sourceValue;
        return window.NGDateTime?.formatTime(draw?.drawAt, { timeZone: state.timeZone }) || '--:--:--';
    }
    function renderHistory() {
        if (historyDraws === state.draws && historyZone === state.timeZone)
            return;
        historyDraws = state.draws;
        historyZone = state.timeZone;
        const host = document.getElementById('drawHistory');
        host.replaceChildren();
        state.draws.slice(0, 30).forEach((draw) => {
            const item = document.createElement('div');
            item.className = 'ct-history-item';
            const issue = document.createElement('strong');
            issue.className = 'ct-history-issue';
            issue.textContent = draw.issue;
            const time = document.createElement('time');
            time.className = 'ct-history-time';
            time.dateTime = draw.drawAt;
            time.textContent = formatDrawTime(draw);
            const balls = document.createElement('span');
            balls.className = 'ct-history-balls';
            draw.balls.forEach((number) => {
                const ball = document.createElement('b');
                ball.textContent = String(number);
                balls.appendChild(ball);
            });
            const sum = document.createElement('strong');
            sum.textContent = String(draw.sum);
            balls.appendChild(sum);
            const outcome = document.createElement('em');
            outcome.textContent = draw.combination || `${draw.sum >= 14 ? '大' : '小'}${draw.sum % 2 ? '单' : '双'}`;
            balls.appendChild(outcome);
            item.append(issue, time, balls);
            host.appendChild(item);
        });
    }
    function render() {
        updateOddsUI();
        renderCurrentDraw();
        renderWallet();
        renderBets();
        renderHistory();
        updateCountdown();
        if (modal.hidden)
            document.getElementById('betModalIssue').textContent = `第 ${nextIssue()} 期`;
    }
    function showToast(message) {
        window.clearTimeout(toastTimer);
        toast.textContent = String(message || '操作已完成');
        toast.hidden = false;
        toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3600);
    }
    function canBet() {
        updateCountdown();
        if (!state.authorized || !state.draws.length || !state.available || detached || document.hidden || Date.now() - state.syncedAt > 30000 || navigator.onLine === false) {
            showToast('开奖数据尚未就绪，请稍后再试。');
            return false;
        }
        if (roundClosed()) {
            showToast('本期已封盘，请等待下一期开放。');
            return false;
        }
        return true;
    }
    async function placeBets(requests) {
        if (state.submitting || !canBet())
            return false;
        const ctx = context();
        state.submitting = true;
        updateCountdown();
        document.getElementById('commandForm').setAttribute('aria-busy', 'true');
        document.getElementById('confirmBet').setAttribute('aria-busy', 'true');
        const issue = nextIssue(), batchId = crypto.randomUUID();
        const total = requests.reduce((sum, item) => sum + Number(item.amount || 0), 0), roomKey = currentRoom.replace('.', '_'), roundId = 'c:' + roomKey + ':' + issue + ':' + batchId;
        let reservedOnServer = false;
        try {
            Core.validatePotential(requests, ctx.room);
            const unified = await window.NGMemberGame.balance();
            if (!unified)
                throw Error('统一积分账户暂时无法连接');
            if (!isCurrent(ctx))
                return false;
            const saved = await Store.syncBalance(unified.balance);
            if (!isCurrent(ctx))
                return false;
            state.account = saved;
            await window.NGMemberGame.reserve({ game: 'canada28', room: ctx.room, issue, ruleVersion: Core.ruleVersionFor(ctx.room), roundId, bet: total, selections: requests });
            reservedOnServer = true;
            if (!isCurrent(ctx))
                return false;
            await syncServerOrders(ctx);
            if (!isCurrent(ctx))
                return false;
            renderWallet();
            renderBets({ follow: true });
            void activity.refresh();
            showToast('第 ' + issue + ' 期已记录 ' + requests.length + ' 项下注。');
            return true;
        }
        catch (error) {
            if (reservedOnServer) {
                showToast('服务端已录取下注，本机同步暂未完成，请刷新核对，不要重复提交。');
                return true;
            }
            showToast(error.message || '下注未录取，请重试');
            return false;
        }
        finally {
            if (isCurrent(ctx)) {
                state.submitting = false;
                document.getElementById('commandForm').removeAttribute('aria-busy');
                document.getElementById('confirmBet').removeAttribute('aria-busy');
                updateCountdown();
            }
        }
    }
    function buildNumberOptions() {
        const host = document.getElementById('numberOptions');
        Array.from({ length: 28 }, (_, number) => number).forEach((number) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.selection = String(number);
            const label = document.createElement('span');
            label.textContent = String(number);
            const odds = document.createElement('small');
            odds.textContent = formatOdds(Core.oddsFor(String(number), currentRoom));
            button.append(label, odds);
            host.appendChild(button);
        });
    }
    function resetModalSelections() {
        state.selections.clear();
        modal.querySelectorAll('[data-selection]').forEach((button) => {
            button.classList.remove('is-selected');
            delete button.dataset.amountSelected;
            const small = button.querySelector('small');
            if (small)
                small.textContent = small.dataset.originalLabel || small.textContent;
        });
    }
    function updateSelectionSummary() {
        const summary = document.getElementById('selectionSummary');
        const confirm = document.getElementById('confirmBet');
        const total = [...state.selections.values()].reduce((sum, amount) => sum + amount, 0);
        summary.textContent = `已投 ${state.selections.size} 单，共 ${formatNumber(total)} 积分`;
        confirm.disabled = !state.selections.size || state.submitting || !state.available || state.countdown <= BETTING_CLOSE_SECONDS;
    }
    function openModal(mode) {
        if (!canBet())
            return;
        resetModalSelections();
        modal.dataset.mode = mode === 'numbers' ? 'numbers' : 'basic';
        modal.querySelectorAll('[data-bet-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.betMode === modal.dataset.mode)));
        modal.dataset.issue = nextIssue();
        activeModalReturn = document.activeElement;
        modal.hidden = false;
        positionBetPanel();
        syncModalState();
        document.body.classList.add('ct-modal-open');
        document.getElementById('betModalTitle').textContent = mode === 'numbers' ? '快投玩法' : '桌投玩法';
        document.getElementById('betModalIssue').textContent = `第 ${nextIssue()} 期`;
        updateSelectionSummary();
        window.requestAnimationFrame(() => {
            const target = modal.querySelector(`[data-option-group="${mode === 'numbers' ? 'numbers' : 'basic'}"]`);
            modalBody.scrollTop = 0;
            target?.querySelector('button')?.focus({ preventScroll: true });
        });
    }
    function positionBetPanel() {
        if (modal.hidden)
            return;
        const height = window.visualViewport?.height || window.innerHeight;
        const width = Math.min(540, app.getBoundingClientRect().width);
        modal.style.setProperty('--ct-bet-top', Math.max(0, height - width * 1.32) + 'px');
    }
    function updateQuickConfirm() {
        const button = document.getElementById('confirmQuick');
        if (!button)
            return;
        const commands = Core.parseCommands(document.getElementById('quickCommand').value);
        button.disabled = !commands?.length || state.submitting || !state.available || roundClosed();
        button.setAttribute('aria-busy', String(state.submitting));
    }
    function openQuick() {
        if (!canBet())
            return;
        activeModalReturn = document.activeElement;
        quickModal.dataset.issue = nextIssue();
        document.getElementById('quickCommand').value = '';
        quickModal.hidden = false;
        syncModalState();
        updateQuickConfirm();
        quickModal.querySelector('.ct-quick-input button').focus({ preventScroll: true });
    }
    function closeQuick() {
        quickModal.hidden = true;
        syncModalState();
        activeModalReturn?.focus?.({ preventScroll: true });
    }
    function buildQuickKeyboard() {
        const make = (key, label, selection) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.quickKey = key;
            const title = document.createElement('span');
            title.textContent = label;
            button.append(title);
            if (selection) {
                const odds = document.createElement('small');
                odds.textContent = formatOdds(Core.oddsFor(selection, currentRoom));
                button.append(odds);
            }
            if (/^\d$/.test(key))
                button.className = 'is-digit';
            if (['clear', 'space', 'backspace'].includes(key))
                button.className = 'is-tool';
            if (key === 'backspace')
                button.setAttribute('aria-label', '删除最后一个字');
            return button;
        };
        const strip = document.getElementById('quickNumberStrip');
        for (let n = 0; n < 28; n++)
            strip.append(make('pick:' + n, String(n), String(n)));
        const rows = [['clear', '豹子', '顺子', '对子', 'backspace'], ['大', '1', '2', '3', '大单'], ['小', '4', '5', '6', '大双'], ['单', '7', '8', '9', '小单'], ['双', '极大', '0', '极小', '小双'], ['space', '龙', '虎', '豹', 'confirm']];
        const keyboard = document.getElementById('quickKeyboard');
        for (const key of rows.flat()) {
            const selection = VALID_SELECTIONS.has(key) && !/^\d$/.test(key), labels = { clear: '取消下注', space: '空格', backspace: '⌫', confirm: '确认下注' };
            const button = make(selection ? 'pick:' + key : key, labels[key] || key, selection ? key : null);
            if (key === 'confirm') {
                button.id = 'confirmQuick';
                button.className = 'is-confirm';
                button.disabled = true;
            }
            keyboard.append(button);
        }
        quickModal.addEventListener('click', async (event) => {
            const close = event.target.closest('[data-close-quick]');
            if (close) {
                closeQuick();
                return;
            }
            const arrow = event.target.closest('[data-scroll-numbers]');
            if (arrow) {
                strip.scrollBy({ left: Number(arrow.dataset.scrollNumbers) * strip.clientWidth * .8, behavior: 'smooth' });
                return;
            }
            const button = event.target.closest('[data-quick-key]');
            if (!button || state.submitting)
                return;
            const input = document.getElementById('quickCommand'), key = button.dataset.quickKey;
            if (key === 'confirm') {
                if (quickModal.dataset.issue !== nextIssue()) {
                    closeQuick();
                    showToast('期号已变化，请重新打开面板确认');
                    return;
                }
                const commands = Core.parseCommands(input.value);
                if (!commands?.length)
                    return;
                if (await placeBets(commands))
                    closeQuick();
                updateQuickConfirm();
                return;
            }
            input.value = Core.editQuickCommand(input.value, key);
            input.scrollLeft = input.scrollWidth;
            updateQuickConfirm();
        });
        quickModal.addEventListener('keydown', event => {
            if (event.ctrlKey || event.metaKey || event.altKey || state.submitting || (event.key === ' ' && event.target.tagName === 'BUTTON'))
                return;
            const key = /^\d$/.test(event.key) ? event.key : event.key === 'Backspace' ? 'backspace' : event.key === 'Delete' ? 'clear' : event.key === ' ' ? 'space' : null;
            if (!key)
                return;
            event.preventDefault();
            const input = document.getElementById('quickCommand');
            input.value = Core.editQuickCommand(input.value, key);
            updateQuickConfirm();
        });
    }
    function closeModal() {
        modal.hidden = true;
        syncModalState();
        if (guideModal.hidden && winLayer.hidden)
            document.body.classList.remove('ct-modal-open');
        activeModalReturn?.focus?.({ preventScroll: true });
        resetModalSelections();
    }
    function openGuide() {
        activeModalReturn = document.activeElement;
        guideModal.hidden = false;
        syncModalState();
        document.body.classList.add('ct-modal-open');
        guideModal.querySelector('[data-close-guide]')?.focus({ preventScroll: true });
    }
    function closeGuide() {
        guideModal.hidden = true;
        syncModalState();
        if (modal.hidden && winLayer.hidden)
            document.body.classList.remove('ct-modal-open');
        activeModalReturn?.focus?.({ preventScroll: true });
    }
    function setMorePanel(open) {
        const panel = document.getElementById('morePanel');
        const toggle = document.getElementById('moreButton');
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.classList.toggle('is-active', open);
        document.querySelector('.ct-footer').classList.toggle('is-more-open', open);
        if (open) {
            setRoomSwitcher(false);
            setMorePage(0);
        }
    }
    function showDrawTools() {
        setMorePanel(false);
        const historyPanel = document.getElementById('historyPanel');
        const historyToggle = document.getElementById('historyToggle');
        historyPanel.hidden = false;
        historyToggle.setAttribute('aria-expanded', 'true');
        historyToggle.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    function handleMoreAction(action) {
        if (!roomSettings.hidden)
            closeRoomSettings();
        if (action === 'rank' || action === 'daily-lottery') {
            window.location.assign(action === 'rank' ? '/rank/' : '/daily-lottery/');
            return;
        }
        if (action === 'service') {
            window.location.href = '/service/';
            return;
        }
        if (action === 'rules') {
            setMorePanel(false);
            openGuide();
            return;
        }
        if (action === 'chase') {
            setMorePanel(false);
            openModal('basic');
            showToast('可选择多个玩法，三款试玩共用会员积分，匿名动态全站共享。');
            return;
        }
        if (action === 'verify') {
            const draw = state.draws[0];
            showToast(draw ? concealedDrawIssue() === draw.issue ? '本期结果咪牌中，刮开或直接显示后可校验。' : `第 ${draw.issue} 期：${draw.balls.join('+')}=${draw.sum}，数据已完成格式校验。` : '开奖数据尚未就绪。');
            return;
        }
        if (action === 'road' || action === 'stats') {
            window.location.assign('/lottery/#/' + (action === 'road' ? 'trend' : 'missing'));
            return;
        }
        if (action === 'chase-record') {
            setMorePanel(false);
            document.getElementById('betList').scrollIntoView({ block: 'center' });
            showToast('新规则订单由服务端保存，旧版记录保留在原浏览器。');
            return;
        }
        showDrawTools();
    }
    function toggleScratchMode() {
        state.scratchMode = !state.scratchMode;
        if (state.scratchMode && !state.scratchRevealed)
            document.getElementById('scratchBalls').style.visibility = 'hidden';
        scratchPanel.hidden = !state.scratchMode;
        trialContent.classList.toggle('ct-scratch-mode', state.scratchMode);
        const toggle = document.getElementById('scratchToggle');
        toggle.setAttribute('aria-pressed', String(state.scratchMode));
        toggle.setAttribute('aria-label', state.scratchMode ? '返回常规模式' : '切换刮奖模式');
        const label = toggle.querySelector('.ct-mode-label');
        if (label)
            label.textContent = state.scratchMode ? '常规' : '刮奖';
        if (state.scratchMode)
            window.requestAnimationFrame(prepareScratch);
        document.getElementById('scratchBalls')?.setAttribute('aria-hidden', String(state.scratchMode && !state.scratchRevealed));
        renderBets();
        presentDeferredSettlement();
    }
    function updateSoundButton() {
        const toggle = document.getElementById('soundToggle');
        toggle.setAttribute('aria-pressed', String(state.soundEnabled));
        toggle.setAttribute('aria-label', state.soundEnabled ? '关闭开奖提示音' : '开启开奖提示音');
        toggle.textContent = state.soundEnabled ? '开奖提示音：开启' : '开奖提示音：关闭';
        document.getElementById('roomSoundToggle').setAttribute('aria-checked', String(state.soundEnabled));
    }
    function toggleSound() {
        state.soundEnabled = soundPreference.setEnabled(!state.soundEnabled);
        updateSoundButton();
        if (!state.soundEnabled)
            stopSounds();
    }
    function resizeScratch() {
        if (state.scratchMode)
            window.requestAnimationFrame(prepareScratch);
    }
    function topModal() { return !winLayer.hidden ? winLayer : !guideModal.hidden ? guideModal : !quickModal.hidden ? quickModal : !modal.hidden ? modal : !roomSettings.hidden ? roomSettings : null; }
    function syncModalState() {
        const top = topModal();
        app.inert = Boolean(top);
        [modal, quickModal, guideModal, winLayer, roomSettings].forEach(node => { node.inert = Boolean(top && node !== top); });
        document.body.classList.toggle('ct-modal-open', Boolean(top));
    }
    function bindEvents() {
        document.getElementById('roomToggle').addEventListener('click', () => setRoomSwitcher(document.getElementById('roomSwitcher').hidden));
        document.getElementById('closeRoomSettings').addEventListener('click', closeRoomSettings);
        document.getElementById('roomMembers').addEventListener('click', () => { void refreshPresence(); showToast('人数来自本房间实时在线心跳；为保护隐私，不公开在线成员身份。'); });
        document.getElementById('roomSoundToggle').addEventListener('click', toggleSound);
        const roomApps = document.getElementById('roomAppGrid');
        ['service', 'rank', 'daily-lottery', 'trend', 'rules', 'chase-record'].forEach(action => { const original = document.querySelector(`#morePanel [data-more-action="${action}"]`); roomApps.append(original.cloneNode(true)); });
        roomApps.addEventListener('click', event => { const button = event.target.closest('[data-more-action]'); if (button)
            handleMoreAction(button.dataset.moreAction); });
        document.getElementById('collapseMore').addEventListener('click', () => setMorePanel(false));
        document.querySelectorAll('[data-more-to]').forEach(button => button.addEventListener('click', () => setMorePage(Number(button.dataset.moreTo))));
        document.getElementById('chatScroll').addEventListener('scroll', scheduleChatJump, { passive: true });
        for (const event of ['wheel', 'touchstart', 'pointerdown'])
            document.getElementById('chatScroll').addEventListener(event, () => { cancelAnimationFrame(followFrame); followFrame = 0; followingUntil = 0; }, { passive: true });
        document.getElementById('jumpToLatest').addEventListener('click', () => {
            state.visibleBets = 20;
            renderBets({ follow: true });
            followLatest();
            scheduleChatJump();
        });
        window.addEventListener('resize', scheduleChatJump);
        window.addEventListener('resize', positionBetPanel);
        window.visualViewport?.addEventListener('resize', positionBetPanel);
        document.getElementById('commandForm').addEventListener('submit', async (event) => {
            event.preventDefault();
            const input = document.getElementById('commandInput');
            const commands = Core.parseCommands(input.value);
            if (!commands || !commands.length) {
                showToast('每项都需填写数量，例如：大100、120单、13点2 或 大单:10|小单:10。');
                return;
            }
            if (await placeBets(commands))
                input.value = '';
        });
        document.getElementById('deskBet').addEventListener('click', () => { openModal('basic'); });
        document.getElementById('quickBet').addEventListener('click', () => { openQuick(); });
        document.getElementById('creditButton').addEventListener('click', () => { showToast('当前使用会员统一试玩积分，不涉及真实资金。'); });
        document.getElementById('moreButton').addEventListener('click', (event) => { setMorePanel(event.currentTarget.getAttribute('aria-expanded') !== 'true'); });
        document.getElementById('morePanel').addEventListener('click', (event) => {
            const button = event.target.closest('[data-more-action]');
            if (button)
                handleMoreAction(button.dataset.moreAction);
        });
        document.getElementById('menuButton').addEventListener('click', openRoomSettings);
        document.getElementById('scratchToggle').addEventListener('click', () => { toggleScratchMode(); });
        document.getElementById('soundToggle').addEventListener('click', toggleSound);
        document.getElementById('deskGuide').addEventListener('click', openGuide);
        document.getElementById('customChipToggle').addEventListener('click', () => { const field = document.getElementById('customChipField'); field.hidden = !field.hidden; document.getElementById('customChipToggle').setAttribute('aria-expanded', String(!field.hidden)); if (!field.hidden)
            document.getElementById('betAmount').focus(); });
        modal.querySelectorAll('[data-bet-mode]').forEach(button => button.addEventListener('click', () => { if (state.submitting)
            return; modal.dataset.mode = button.dataset.betMode; modal.querySelectorAll('[data-bet-mode]').forEach(item => item.setAttribute('aria-pressed', String(item === button))); modalBody.scrollTop = 0; }));
        document.getElementById('resetScratch').addEventListener('click', async () => {
            await refreshDraws({ quiet: true });
            state.scratchRevealed = false;
            state.scratchRevealedIssue = '';
            scratchPreparedIssue = '';
            document.getElementById('scratchBalls').style.visibility = 'hidden';
            prepareScratch();
            document.getElementById('scratchBalls')?.setAttribute('aria-hidden', 'true');
            renderBets();
        });
        document.getElementById('revealScratch').addEventListener('click', revealScratch);
        scratchCanvas.addEventListener('pointerdown', (event) => {
            scratchDrawing = true;
            scratchLastPoint = null;
            scratchCanvas.setPointerCapture?.(event.pointerId);
            scratchAt(event);
        });
        scratchCanvas.addEventListener('pointermove', scratchAt);
        const endScratch = () => { scratchDrawing = false; scratchLastPoint = null; checkScratchCompletion(); };
        scratchCanvas.addEventListener('pointerup', endScratch);
        scratchCanvas.addEventListener('pointercancel', endScratch);
        scratchCanvas.addEventListener('lostpointercapture', endScratch);
        guideModal.querySelectorAll('[data-close-guide]').forEach((button) => button.addEventListener('click', closeGuide));
        document.getElementById('historyToggle').addEventListener('click', (event) => {
            const panel = document.getElementById('historyPanel');
            const expanded = event.currentTarget.getAttribute('aria-expanded') === 'true';
            event.currentTarget.setAttribute('aria-expanded', String(!expanded));
            panel.hidden = expanded;
        });
        modal.querySelectorAll('[data-close-modal]').forEach((button) => button.addEventListener('click', closeModal));
        modal.addEventListener('click', (event) => {
            const option = event.target.closest('[data-selection]');
            if (!option)
                return;
            const selection = String(option.dataset.selection || '');
            if (!VALID_SELECTIONS.has(selection))
                return;
            const amount = Number(document.getElementById('betAmount').value);
            if (!Number.isInteger(amount) || amount < 1 || amount > 100000) {
                showToast('请输入 1–100,000 的积分。');
                return;
            }
            if (state.submitting)
                return;
            const selected = (state.selections.get(selection) || 0) + amount;
            const already = state.account.bets.filter(b => b.room === currentRoom && b.issue === nextIssue() && b.selection === selection).reduce((n, b) => n + b.amount, 0);
            if (selected + already > Core.limitFor(selection, currentRoom)) {
                showToast(`本期${selection}限额 ${formatNumber(Core.limitFor(selection, currentRoom))} 积分`);
                return;
            }
            if ([...state.selections.values()].reduce((n, v) => n + v, 0) + amount > state.account.balance) {
                showToast('所选积分超过余额');
                return;
            }
            state.selections.set(selection, selected);
            option.classList.add('is-selected');
            option.dataset.amountSelected = formatNumber(selected);
            playCue('bet');
            updateSelectionSummary();
        });
        document.querySelectorAll('[data-amount]').forEach((button) => button.addEventListener('click', () => {
            document.querySelectorAll('[data-amount]').forEach((item) => item.classList.toggle('is-active', item === button));
            document.getElementById('betAmount').value = button.dataset.amount;
        }));
        document.getElementById('betAmount').addEventListener('input', () => {
            document.querySelectorAll('[data-amount]').forEach((item) => item.classList.toggle('is-active', item.dataset.amount === document.getElementById('betAmount').value));
        });
        document.getElementById('clearModalBets').addEventListener('click', () => {
            resetModalSelections();
            updateSelectionSummary();
        });
        document.getElementById('confirmBet').addEventListener('click', async () => {
            if (modal.dataset.issue !== nextIssue()) {
                closeModal();
                showToast('期号已变化，请重新打开面板确认');
                return;
            }
            const requests = [...state.selections].map(([selection, amount]) => ({ selection, amount }));
            if (await placeBets(requests))
                closeModal();
        });
        document.getElementById('closeWinLayer').addEventListener('click', closeWinLayer);
        document.getElementById('refreshDraws').addEventListener('click', () => { void refreshDraws(); void refreshBalance(); });
        document.getElementById('resetBalance').addEventListener('click', refreshBalance);
        document.getElementById('loadMoreBets').addEventListener('click', () => { state.visibleBets = (state.visibleBets || 20) + 20; renderBets({ showOlder: true }); });
        document.getElementById('retryAccess').addEventListener('click', initialize);
        document.addEventListener('keydown', (event) => {
            const top = topModal();
            if (event.key === 'Tab' && top) {
                const nodes = [...top.querySelectorAll('button:not(:disabled),input:not(:disabled),a[href],[tabindex="0"]')].filter(n => n.getClientRects().length);
                if (!nodes.length) {
                    event.preventDefault();
                    return;
                }
                event.preventDefault();
                const index = nodes.indexOf(document.activeElement);
                nodes[(index + (event.shiftKey ? -1 : 1) + nodes.length) % nodes.length].focus();
            }
            if (event.key !== 'Escape')
                return;
            if (top) {
                event.preventDefault();
                if (top === winLayer)
                    closeWinLayer();
                else if (top === guideModal)
                    closeGuide();
                else if (top === quickModal)
                    closeQuick();
                else if (top === roomSettings)
                    closeRoomSettings();
                else
                    closeModal();
            }
            else if (!document.getElementById('morePanel').hidden)
                setMorePanel(false);
            else if (!document.getElementById('roomSwitcher').hidden) {
                setRoomSwitcher(false);
                document.getElementById('roomToggle').focus();
            }
        });
        window.addEventListener('storage', async (event) => {
            if (event.key === 'ng_member_token') {
                accountChanged();
                return;
            }
            if (event.key !== 'ng-canada-room-pulse:v3' || detached)
                return;
            const ctx = context();
            try {
                if (JSON.parse(event.newValue)?.key !== Store.key())
                    return;
                const saved = await Store.read();
                if (isCurrent(ctx)) {
                    state.account = saved;
                    renderWallet();
                    renderBets();
                }
            }
            catch { }
        });
        window.addEventListener('ng-member-change', () => { if (!detached)
            accountChanged(); });
        window.addEventListener('ng-trial-balance-change', async (event) => {
            if (detached || state.submitting || state.settling || !Number.isFinite(Number(event.detail?.balance)))
                return;
            const ctx = context();
            try {
                const saved = await Store.syncBalance(event.detail.balance);
                if (isCurrent(ctx)) {
                    state.account = saved;
                    renderWallet();
                }
            }
            catch { }
        });
        window.addEventListener('online', () => refreshDraws({ quiet: true }));
        window.addEventListener('resize', resizeScratch, { passive: true });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                stopSounds();
                activeController?.abort();
            }
            else {
                state.available = false;
                updateCountdown();
                refreshDraws({ quiet: true });
            }
        });
    }
    function startTimers() {
        window.clearInterval(refreshTimer);
        window.clearInterval(countdownTimer);
        window.clearInterval(presenceTimer);
        void refreshPresence();
        presenceTimer = window.setInterval(refreshPresence, 20000);
        countdownTimer = window.setInterval(() => {
            if (document.hidden || !state.authorized)
                return;
            updateCountdown();
            if (state.countdown === 0 && !state.refreshing && Date.now() >= nextZeroRefreshAt) {
                nextZeroRefreshAt = Date.now() + 5000;
                refreshDraws({ quiet: true });
            }
        }, 1000);
        refreshTimer = window.setInterval(() => {
            if (!document.hidden && navigator.onLine !== false)
                refreshDraws({ quiet: true });
        }, 12000);
    }
    function stopSounds() { window.clearTimeout(winSoundTimer); soundPlayers.forEach(player => { player.pause(); player.currentTime = 0; }); }
    function cleanup() {
        roomEpoch++;
        detached = true;
        state.available = false;
        activity.stop();
        window.NGTrialPresence?.stop();
        state.refreshing = false;
        state.settling = false;
        state.submitting = false;
        window.cancelAnimationFrame(chatScrollFrame);
        chatScrollFrame = 0;
        window.cancelAnimationFrame(chatRenderFrame);
        chatRenderFrame = 0;
        window.cancelAnimationFrame(followFrame);
        followFrame = 0;
        followingUntil = 0;
        window.clearInterval(refreshTimer);
        window.clearInterval(countdownTimer);
        window.clearInterval(presenceTimer);
        presenceController?.abort();
        presenceController = null;
        window.clearTimeout(toastTimer);
        window.clearTimeout(settlementTimer);
        window.clearTimeout(revealTimer);
        window.clearTimeout(scratchCheckTimer);
        scratchCheckTimer = 0;
        scratchDrawing = false;
        scratchLastPoint = null;
        activeController?.abort();
        stopSounds();
    }
    async function initialize() {
        updateSoundButton();
        if (!initialized) {
            initialized = true;
            buildNumberOptions();
            buildQuickKeyboard();
            buildRoomSwitcher();
            modal.querySelectorAll('[data-selection]').forEach(button => { const small = button.querySelector('small'); if (small) {
                small.textContent = `1:${formatOdds(Core.oddsFor(button.dataset.selection, currentRoom))}`;
                small.dataset.originalLabel = small.textContent;
            } });
            updateOddsUI();
            bindEvents();
        }
        detached = false;
        accessState.classList.remove('is-error');
        document.getElementById('retryAccess').hidden = true;
        accessState.querySelector('strong').textContent = '正在验证站点并同步开奖数据';
        const ctx = context();
        try {
            state.account = Core.normalizeAccount({ balance: 0, bets: [] });
            const unified = await window.NGMemberGame?.balance();
            if (!unified)
                throw Error('统一积分账户暂时无法连接，请稍后重试');
            if (!isCurrent(ctx))
                return;
            await syncServerOrders(ctx);
            if (!isCurrent(ctx))
                return;
            await verifySite();
            if (!isCurrent(ctx))
                return;
            void activity.start();
            updateCountdown();
            accessState.hidden = true;
            trialContent.hidden = false;
            app.removeAttribute('aria-busy');
            renderWallet();
            renderBets();
            startTimers();
            await refreshDraws();
        }
        catch (error) {
            accessState.classList.add('is-error');
            document.getElementById('retryAccess').hidden = false;
            accessState.querySelector('strong').textContent = error?.name === 'AbortError'
                ? '站点验证超时，请检查网络后刷新。'
                : String(error?.message || '页面暂时无法使用。');
            app.removeAttribute('aria-busy');
        }
    }
    window.addEventListener('pagehide', cleanup);
    window.addEventListener('pageshow', event => { if (event.persisted) {
        detached = false;
        state.available = false;
        void switchRoom(currentRoom);
        startTimers();
    } });
    initialize();
})();
