(() => {
    'use strict';
    if (!window.NGMemberGame?.serverState || window.NGMemberGame.settlementPaused('flight'))
        return;
    const WAIT_MS = 5000;
    const soundPreference = window.NGGameSound.create('flight');
    const BACKGROUND_MUSIC_URL = '/flight-game/assets/bg-music.mp3?v=1';
    const PLANE_FRAMES = Object.freeze([0, 1, 2, 1].map(index => `/flight-game/assets/plane-${index}.svg?v=1`));
    const PLANE_GEOMETRY = Object.freeze({ width: 150, height: 74, tailX: 12, tailY: 65, pivotX: .5, pivotY: .62 });
    let game, account, panels, starting = false;
    let walletEnabled = false, historyExpanded = false, lastActionAt = [0, 0];
    const app = document.getElementById('flightApp');
    const access = document.getElementById('accessState');
    const content = document.getElementById('gameContent');
    const stage = document.getElementById('stage');
    const multiplierNode = document.getElementById('multiplier');
    const roundStateNode = document.getElementById('roundState');
    const plane = document.getElementById('plane');
    const planeFrameNode = document.getElementById('planeFrame');
    const flightLine = document.getElementById('flightLine');
    const flightArea = document.getElementById('flightArea');
    const toast = document.getElementById('toast');
    let phase = 'waiting';
    let phaseStartedAt = Date.now();
    let crashAt = 1;
    let currentMultiplier = 1;
    let raf = 0;
    let toastTimer = 0;
    let lastRenderBucket = -1;
    let soundEnabled = soundPreference.enabled;
    const presentationKey = 'ng-flight-presentation:v1';
    const presentation = window.NGGame.load(presentationKey, {});
    let musicEnabled = presentation.music !== false;
    let animationEnabled = presentation.animation !== false;
    let detached = false;
    let ledgerView = 'history';
    let botTimer = 0;
    const flightAudio = window.NGFlightAudio || { create: () => ({ play() { }, stop() { } }), eventCues: () => [] };
    const effects = flightAudio.create({ canPlay: () => soundEnabled && soundPreference.activated && !document.hidden && !detached });
    const backgroundMusic = createAudio();
    let audioReady = false;
    let planeFrameIndex = -1;
    let lastMotionProgress = 0;
    let chartSize = null, chartResizeObserver = null;
    function persist() { game.saved(); return true; }
    async function change(action) {
        if (!walletEnabled)
            return;
        try {
            await action();
            persist();
            consumeEvents();
            renderStatic();
        }
        catch (error) {
            showToast(error.message);
            renderPanels();
        }
    }
    async function poll() {
        if (document.hidden || detached || !walletEnabled)
            return;
        try {
            await game.poll();
            updatePhase(Date.now());
            consumeEvents();
            renderStatic();
        }
        catch (error) {
            game.pauseAuto();
            showToast(error.message || '服务器连接暂不可用');
            renderPanels();
        }
    }
    function applyUnifiedBalance(data) {
        if (!walletEnabled || !data || !Number.isFinite(Number(data.balance)))
            return;
        game.setBalance(Number(data.balance));
        persist();
        renderStatic();
    }
    function consumeEvents() {
        const events = game.drain();
        flightAudio.eventCues(events).forEach(playCue);
        events.forEach(event => {
            if (event.type === 'insufficient')
                showToast('余额不足，已停止本组自动下注');
            if (event.type === 'cashout')
                showToast(`已在 ${event.multiplier.toFixed(2)}x 收取 ${window.NGGame.format(event.payout)} 积分`);
        });
    }
    function showToast(message) {
        toast.textContent = message;
        toast.hidden = false;
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => { toast.hidden = true; }, 2200);
    }
    backgroundMusic.volume = .1;
    backgroundMusic.loop = true;
    function createAudio() {
        const player = new Audio();
        player.preload = 'none';
        return player;
    }
    function prepareAudio() {
        if (audioReady)
            return;
        backgroundMusic.src = BACKGROUND_MUSIC_URL;
        audioReady = true;
    }
    function setPlaneFrame(index) {
        const next = Math.max(0, Math.min(PLANE_FRAMES.length - 1, Number(index) || 0));
        if (!planeFrameNode || next === planeFrameIndex)
            return;
        planeFrameIndex = next;
        planeFrameNode.src = PLANE_FRAMES[next];
    }
    function preloadPlaneFrames() {
        return Promise.all(PLANE_FRAMES.map((source) => new Promise((resolve) => {
            const image = new Image();
            image.onload = resolve;
            image.onerror = resolve;
            image.src = source;
        })));
    }
    function setBackgroundMusic(playing) {
        if (!playing) {
            backgroundMusic.pause();
            backgroundMusic.currentTime = 0;
            return;
        }
        if (!musicEnabled || !soundPreference.activated || document.hidden || detached)
            return;
        prepareAudio();
        backgroundMusic.play()?.catch?.(() => { });
    }
    function playCue(type) {
        effects.play(type);
    }
    function commitStake(index) {
        const input = document.querySelector(`[data-panel="${index}"] [data-stake]`);
        if (!panels[index].bet && !panels[index].auto) {
            if (!input.value.trim())
                throw Error('请输入下注金额');
            game.setAmount(index, input.value);
            input.value = panels[index].amount.toFixed(2);
        }
    }
    function updatePhase(now) {
        const next = account.round.phase, changed = phase !== next;
        phase = next;
        crashAt = account.round.crashAt;
        phaseStartedAt = next === 'waiting' ? account.round.createdAt : next === 'flying' ? game.times().flight : game.times().crash;
        currentMultiplier = game.multiplier(now);
        stage.classList.toggle('is-waiting', next === 'waiting');
        stage.classList.toggle('is-flying', next === 'flying');
        stage.classList.toggle('is-crashed', next === 'crashed');
        if (changed) {
            lastRenderBucket = -1;
            if (next === 'waiting') {
                lastMotionProgress = 0;
                setPlaneFrame(0);
            }
        }
        return changed;
    }
    function measureChart() {
        const bounds = flightLine.ownerSVGElement?.getBoundingClientRect();
        chartSize = { width: bounds?.width || stage.clientWidth || 600, height: bounds?.height || stage.clientHeight || 400, planeWidth: plane.offsetWidth || 98 };
        return chartSize;
    }
    function updateChart(progress) {
        const motion = Math.max(0, progress), climb = Math.min(1.5, motion);
        const motionX = 575 * (1 - Math.exp(-1.5 * climb)) + (motion > 1.5 ? Math.sin((motion - 1.5) * 1.6) * 7 : 0);
        const cruiseWave = motion > .66 ? Math.sin((climb - .66) * 4.1) * 24 + (motion > 1.5 ? Math.sin((motion - 1.5) * 2) * 8 : 0) : 0;
        const motionY = 392 - (310 * (1 - Math.exp(-4 * climb))) + cruiseWave;
        const size = chartSize || measureChart();
        const stageWidth = size.width, stageHeight = size.height;
        const planeWidth = size.planeWidth;
        const planeHeight = planeWidth * PLANE_GEOMETRY.height / PLANE_GEOMETRY.width;
        const pivotX = planeWidth * PLANE_GEOMETRY.pivotX;
        const pivotY = planeHeight * PLANE_GEOMETRY.pivotY;
        const climbRotation = Number((-7 * Math.min(1, motion / .72)).toFixed(2));
        const radians = climbRotation * Math.PI / 180;
        const dx = planeWidth * PLANE_GEOMETRY.tailX / PLANE_GEOMETRY.width - pivotX;
        const dy = planeHeight * PLANE_GEOMETRY.tailY / PLANE_GEOMETRY.height - pivotY;
        const rotatedTailX = pivotX + dx * Math.cos(radians) - dy * Math.sin(radians);
        const rotatedTailY = pivotY + dx * Math.sin(radians) + dy * Math.cos(radians);
        const xPixels = motionX / 600 * stageWidth;
        const yPixels = motionY / 400 * stageHeight;
        const bodyX = Math.max(-planeWidth * .08, Math.min(stageWidth - planeWidth * .65, xPixels - planeWidth * .38));
        const bodyY = Math.max(-planeHeight * .05, Math.min(stageHeight - planeHeight * 1.05, yPixels - planeHeight * .56));
        const rotatedRight = pivotX + (planeWidth - pivotX) * Math.cos(radians) - (planeHeight - pivotY) * Math.sin(radians);
        const rotatedLeft = pivotX - pivotX * Math.cos(radians) + pivotY * Math.sin(radians);
        const rotatedTop = pivotY + (planeWidth - pivotX) * Math.sin(radians) - pivotY * Math.cos(radians);
        const translatedX = Number(Math.max(6 - rotatedLeft, Math.min(stageWidth - 2 - rotatedRight, bodyX)).toFixed(2));
        const translatedY = Number(Math.max(2 - rotatedTop, Math.min(392 / 400 * stageHeight - rotatedTailY, bodyY)).toFixed(2));
        const x = (translatedX + rotatedTailX) / stageWidth * 600;
        const y = (translatedY + rotatedTailY) / stageHeight * 400;
        const c1x = 4 + (x - 4) * .36;
        const c2x = 4 + (x - 4) * .82;
        const c2y = Math.min(392, y + 55);
        const line = `M 4 392 C ${c1x.toFixed(2)} 392 ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`;
        flightLine.setAttribute('d', line);
        flightArea.setAttribute('d', `${line} L ${x.toFixed(2)} 400 L 4 400 Z`);
        plane.style.transformOrigin = `${pivotX}px ${pivotY}px`;
        plane.style.transform = `translate(${translatedX}px, ${translatedY}px) rotate(${climbRotation}deg)`;
    }
    function renderHistory() {
        const history = document.getElementById('history'), values = account.multipliers;
        const limit = historyExpanded ? 25 : 14;
        history.classList.toggle('is-expanded', historyExpanded);
        history.innerHTML = (values.length ? values.slice(0, limit).map(value => `<b data-high="${value >= 2}" data-jackpot="${value >= 10}">${Number(value).toFixed(2)}x</b>`).join('') : '<span class="fg-history-empty">完成首个回合后显示历史倍数</span>') +
            `<button type="button" data-history-more aria-label="${historyExpanded ? '收起历史倍数' : '展开历史倍数'}" aria-expanded="${historyExpanded}"></button>`;
    }
    function renderPanels() {
        document.querySelectorAll('.fg-bet-panel').forEach((element, index) => {
            const panel = panels[index], bet = panel.bet, locked = Boolean(bet || panel.auto);
            const action = element.querySelector('[data-action]'), strong = action.querySelector('strong'), label = action.querySelector('span');
            const input = element.querySelector('[data-stake]');
            const fold = element.querySelector('[data-panel-fold]');
            if (fold) {
                if (locked)
                    element.classList.remove('is-collapsed');
                fold.disabled = locked;
                fold.setAttribute('aria-expanded', String(!element.classList.contains('is-collapsed')));
            }
            element.querySelector('[data-manual]').classList.toggle('is-active', panel.mode === 'manual');
            element.querySelector('[data-manual]').setAttribute('aria-pressed', String(panel.mode === 'manual'));
            element.querySelector('[data-auto]').classList.toggle('is-active', panel.mode === 'auto');
            element.querySelector('[data-auto]').setAttribute('aria-pressed', String(panel.mode === 'auto'));
            element.querySelector('[data-auto-settings]').hidden = panel.mode !== 'auto';
            element.classList.toggle('is-auto-mode', panel.mode === 'auto');
            element.querySelector('[data-auto-enable]').checked = panel.auto;
            element.querySelector('[data-auto-enable]').disabled = !walletEnabled;
            element.querySelector('[data-auto-cash]').checked = panel.autoCash;
            element.querySelector('[data-auto-cash]').disabled = locked || !walletEnabled;
            const cash = element.querySelector('[data-cash-at]');
            if (document.activeElement !== cash)
                cash.value = panel.cashAt.toFixed(2);
            cash.disabled = locked || !panel.autoCash || !walletEnabled;
            if (locked)
                input.value = (bet?.amount || panel.amount).toFixed(2);
            input.disabled = locked || !walletEnabled;
            element.querySelectorAll('[data-value],[data-step]').forEach(button => { button.disabled = locked || !walletEnabled; });
            action.classList.toggle('is-queued', bet?.status === 'queued');
            action.classList.toggle('is-cashout', bet?.status === 'active');
            action.disabled = !walletEnabled || game.isBusy(index);
            action.dataset.intent = bet?.status === 'active' ? 'cashout' : bet?.status === 'queued' ? 'cancel' : 'queued';
            label.textContent = bet?.status === 'active' ? '收取' : bet?.status === 'queued' ? '取消' : '投注';
            strong.textContent = window.NGGame.format(bet ? bet.amount * (bet.status === 'active' ? currentMultiplier : 1) : panel.amount);
        });
    }
    let ledgerSignature = '';
    function renderLedger() {
        const ledger = document.getElementById('ledger'), rows = [];
        if (ledgerView === 'high') {
            [...account.multipliers].sort((a, b) => b - a).slice(0, 12).forEach((v, i) => rows.push({ name: '第 ' + (i + 1) + ' 名', amount: '—', multiple: v.toFixed(2) + 'x', payout: '—' }));
        }
        else if (ledgerView === 'history') {
            panels.filter(p => p.bet).forEach(p => { const b = p.bet; rows.push({ name: '我', own: true, amount: b.amount, multiple: b.status === 'active' ? '飞行中' : b.roundId === account.round.id ? '待起飞' : '下一轮', payout: '—' }); });
            account.history.filter(r => r.roundId === account.round.id).forEach(r => rows.push({ name: '我', own: true, amount: r.amount, multiple: r.type === 'cashout' ? r.multiplier.toFixed(2) + 'x' : '—', payout: r.type === 'cashout' ? r.amount + r.net : 0 }));
        }
        else {
            account.history.filter(r => r.roundId === account.lastSettledRoundId && r.roundId > 0).forEach(r => rows.push({ name: '我', own: true, amount: r.amount, multiple: r.type === 'cashout' ? r.multiplier.toFixed(2) + 'x' : '—', payout: r.type === 'cashout' ? r.amount + r.net : 0 }));
        }
        const signature = JSON.stringify([ledgerView, rows]);
        if (signature === ledgerSignature)
            return;
        ledgerSignature = signature;
        const fragment = document.createDocumentFragment();
        const header = document.createElement('div');
        header.className = 'fg-ledger-head';
        ['玩家', '投注积分', 'X', '赢奖积分'].forEach(label => { const cell = document.createElement('span'); cell.textContent = label; header.append(cell); });
        fragment.append(header);
        if (!rows.length) {
            const empty = document.createElement('p');
            empty.textContent = ledgerView === 'last' ? '上一回合没有你的下注记录。' : '完成首个回合后显示记录。';
            fragment.append(empty);
        }
        rows.forEach((r, i) => { const row = document.createElement('article'); row.className = 'fg-ledger-row' + (r.own ? ' fg-own-bet' : ''); const name = document.createElement('span'); name.className = 'fg-player-name'; const avatar = document.createElement('img'); avatar.src = '/flight-game/assets/avatars/av-' + ([1, 3, 4][i % 3]) + '.png?v=1'; avatar.alt = ''; avatar.width = 24; avatar.height = 24; name.append(avatar, document.createTextNode(r.name)); if (!r.own && ledgerView === 'history')
            name.title = '示例玩家，仅用于动画演示'; row.append(name); [r.amount, r.multiple, r.payout].forEach((value, index) => { const cell = document.createElement('span'); cell.textContent = typeof value === 'number' ? window.NGGame.format(value) : value; if (index === 2 && typeof value === 'number' && value > 0)
            cell.className = 'is-paid'; row.append(cell); }); fragment.append(row); });
        const note = document.createElement('p');
        note.className = 'fg-ledger-note';
        note.textContent = '服务器同步的真实订单；你的操作标为“我”。积分不可充值、提现。';
        fragment.append(note);
        ledger.replaceChildren(fragment);
    }
    function renderStatic() {
        document.getElementById('balance').textContent = window.NGGame.format(account.balance);
        renderHistory();
        renderPanels();
        renderBotAtmosphere();
        if (ledgerView !== 'history')
            renderLedger();
    }
    function renderBotAtmosphere() {
        if (document.hidden || detached)
            return;
        const summary = account.summary || {}, count = Number(summary.orders) || 0, cashed = Number(summary.cashed) || 0;
        document.getElementById('viewerCount').hidden = true;
        document.getElementById('betProgress').textContent = cashed + '/' + count;
        document.getElementById('betProgressBar').style.width = window.NGGame.clampPercent(cashed / Math.max(1, count) * 100) + '%';
        document.getElementById('totalWin').textContent = window.NGGame.format(summary.payout || 0);
        if (ledgerView === 'history')
            renderLedger();
    }
    function tick() {
        raf = 0;
        if (document.hidden || detached || !walletEnabled)
            return;
        const now = Date.now();
        game.advance(now);
        const changed = updatePhase(now);
        if (game.dirty) {
            persist();
            consumeEvents();
            renderStatic();
        }
        const elapsed = Math.max(0, now - phaseStartedAt);
        if (phase === 'waiting') {
            const left = Math.max(0, WAIT_MS - elapsed);
            multiplierNode.textContent = '';
            roundStateNode.textContent = left > 800 ? '等待下一回合' : '准备起飞';
            document.getElementById('countdownBar').style.width = `${window.NGGame.clampPercent(left / WAIT_MS * 100)}%`;
            updateChart(0);
            plane.style.opacity = '1';
        }
        else if (phase === 'flying') {
            multiplierNode.textContent = `${currentMultiplier.toFixed(2)}x`;
            roundStateNode.textContent = '';
            setPlaneFrame(animationEnabled ? Math.floor(elapsed / 85) % PLANE_FRAMES.length : 0);
            lastMotionProgress = elapsed / 5000;
            updateChart(lastMotionProgress);
            plane.style.opacity = '1';
        }
        else {
            multiplierNode.textContent = `${crashAt.toFixed(2)}x`;
            roundStateNode.textContent = '飞走了!';
            lastMotionProgress = Math.log(crashAt) * 6100 / 5000;
            updateChart(lastMotionProgress);
            const exit = Math.min(1, elapsed / 550);
            plane.style.transform += ` translate(${chartSize.width * exit}px,${-chartSize.height * .3 * exit}px)`;
            plane.style.opacity = String(1 - exit);
        }
        const strength = phase === 'flying' ? Math.min(1, elapsed / 850) : 0;
        const blend = Math.max(0, Math.min(1, (currentMultiplier - 1.9) / .2));
        stage.style.setProperty('--fg-blue-opacity', (strength * (1 - blend)).toFixed(3));
        stage.style.setProperty('--fg-purple-opacity', (strength * blend).toFixed(3));
        stage.dataset.glow = phase === 'waiting' ? 'none' : currentMultiplier >= 2 ? 'purple' : 'blue';
        const bucket = Math.floor(currentMultiplier * 20);
        if (changed || bucket !== lastRenderBucket) {
            lastRenderBucket = bucket;
            renderPanels();
            renderBotAtmosphere();
        }
        raf = window.requestAnimationFrame(tick);
    }
    function updateSoundButton() {
        for (const [id, enabled] of [['soundToggle', soundEnabled], ['musicToggle', musicEnabled], ['animationToggle', animationEnabled]]) {
            const toggle = document.getElementById(id);
            toggle.setAttribute('aria-pressed', String(enabled));
            toggle.querySelector('span').textContent = enabled ? '开启' : '关闭';
        }
    }
    function pauseEffects() {
        effects.stop();
    }
    function pauseSounds() { pauseEffects(); backgroundMusic.pause(); }
    function showGameInfo(kind) {
        const dialog = document.getElementById('gameInfo');
        const body = document.getElementById('gameInfoBody');
        document.getElementById('gameInfoTitle').textContent = kind === 'history' ? '我的投注记录' : kind === 'limits' ? '游戏限制' : '游戏玩法与规则';
        body.replaceChildren();
        const lines = kind === 'history' ? account.history.map(row => `${row.time} · ${window.NGGame.format(row.amount)} 积分 · ${row.type === 'cashout' ? '已收取' : row.type === 'refund' ? '已退回' : '飞走了'} ${row.multiplier.toFixed(2)}x · 净变化 ${window.NGGame.format(row.net)}`) : kind === 'limits' ? [
            '每组金额：1.00–10,000.00，最多两位小数。两组独立操作，共用当前试玩余额。',
            '自动兑现：1.01x–80.00x，最多两位小数。已有下注时不能修改该单的金额或兑现条件。',
            '积分没有现金价值，不提供充值、提现或兑换。',
        ] : [
            '等待起飞时点击投注参加当前回合；飞行中点击投注预约下一回合。起飞前可取消并退回原积分。',
            '飞行中点击收取，按实际处理时的倍数结算；到达结束倍数后不能再收取。',
            '切换自动页签不会下注。开启自动下注后按当前金额连续参加回合；关闭自动可取消本组未起飞的订单，已起飞的单仍按原回合结算。',
            '自动兑现只在目标倍数严格早于结束倍数时生效；动画延迟不会改变已确定的结算结果。',
            '隐藏或离开页面会停止后续自动下注。已录取订单和自动兑现继续由服务端执行；秒秒28、加拿大28与飞行员共用会员积分账户。',
        ];
        for (const text of lines.length ? lines : ['还没有你的投注记录。']) {
            const p = document.createElement('p');
            p.textContent = text;
            body.append(p);
        }
        dialog.showModal();
    }
    function bindEvents() {
        const activateMusic = event => {
            if (!event.isTrusted || event.target.closest?.('#musicToggle') || !musicEnabled || document.hidden || detached)
                return;
            if (backgroundMusic.paused)
                setBackgroundMusic(true);
        };
        document.addEventListener('click', activateMusic, { capture: true });
        document.addEventListener('keydown', activateMusic, { capture: true });
        document.getElementById('soundToggle').addEventListener('click', () => {
            soundEnabled = soundPreference.setEnabled(!soundEnabled);
            updateSoundButton();
            if (!soundEnabled)
                pauseEffects();
        });
        document.getElementById('musicToggle').addEventListener('click', () => {
            musicEnabled = !musicEnabled;
            window.NGGame.save(presentationKey, { music: musicEnabled, animation: animationEnabled });
            updateSoundButton();
            setBackgroundMusic(musicEnabled);
        });
        document.getElementById('animationToggle').addEventListener('click', () => {
            animationEnabled = !animationEnabled;
            window.NGGame.save(presentationKey, { music: musicEnabled, animation: animationEnabled });
            updateSoundButton();
        });
        document.getElementById('history').addEventListener('click', event => {
            if (event.target.closest('[data-history-more]')) {
                historyExpanded = !historyExpanded;
                renderHistory();
            }
        });
        const host = document.getElementById('betPanels');
        host.addEventListener('click', event => {
            const element = event.target.closest('.fg-bet-panel');
            if (!element)
                return;
            const index = Number(element.dataset.panel), panel = panels[index];
            const quick = event.target.closest('[data-value]'), step = event.target.closest('[data-step]');
            if (event.target.closest('[data-panel-fold]') && !panel.bet && !panel.auto) {
                element.classList.toggle('is-collapsed');
                renderPanels();
                return;
            }
            if (event.target.closest('[data-auto],[data-manual]')) {
                change(() => game.setMode(index, event.target.closest('[data-auto]') ? 'auto' : 'manual', Date.now()));
                return;
            }
            if ((quick || step) && !panel.bet && !panel.auto) {
                change(() => { const value = quick ? Number(quick.dataset.value) : Math.min(10000, Math.max(1, Number(element.querySelector('[data-stake]').value || panel.amount) + Number(step.dataset.step))); game.setAmount(index, value); element.querySelector('[data-stake]').value = panel.amount.toFixed(2); });
                return;
            }
            const action = event.target.closest('[data-action]');
            if (action) {
                const now = Date.now();
                if (now - lastActionAt[index] < 250)
                    return;
                lastActionAt[index] = now;
                change(async () => { const intent = action.dataset.intent; if (intent === 'queued')
                    commitStake(index); const result = await game.action(index, now, intent); if (result === 'cancel')
                    showToast('投注已取消，已停止本组自动下注');
                else if (result === 'queued')
                    showToast(account.round.phase === 'waiting' ? '投注成功' : '已排队等待下一回合');
                else if (result === 'cashout')
                    playCue('bet');
                else if (result === 'finished')
                    showToast('本轮已结束，未重复提交下注'); updatePhase(now); });
            }
        });
        host.addEventListener('change', event => {
            const element = event.target.closest('.fg-bet-panel');
            if (!element)
                return;
            const index = Number(element.dataset.panel);
            if (event.target.matches('[data-stake]'))
                change(() => commitStake(index));
            if (event.target.matches('[data-auto-enable]'))
                change(async () => { const enabled = event.target.checked; if (enabled)
                    commitStake(index); await game.setAuto(index, enabled, Date.now()); updatePhase(Date.now()); });
            if (event.target.matches('[data-auto-cash],[data-cash-at]'))
                change(() => game.setCash(index, element.querySelector('[data-auto-cash]').checked, element.querySelector('[data-cash-at]').value));
        });
        const menu = document.getElementById('gameMenu'), toggle = document.getElementById('menuToggle');
        const close = () => { menu.hidden = true; content.inert = false; toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); };
        toggle.addEventListener('click', () => { menu.hidden = false; content.inert = true; toggle.setAttribute('aria-expanded', 'true'); menu.querySelector('section [data-menu-close]').focus(); });
        menu.querySelectorAll('[data-menu-close]').forEach(button => button.addEventListener('click', close));
        menu.querySelectorAll('[data-game-info]').forEach(button => button.addEventListener('click', () => { close(); showGameInfo(button.dataset.gameInfo); }));
        const info = document.getElementById('gameInfo');
        document.getElementById('gameInfoClose').addEventListener('click', () => info.close());
        info.addEventListener('close', () => toggle.focus());
        menu.addEventListener('keydown', event => { if (event.key === 'Escape') {
            event.preventDefault();
            close();
        } if (event.key === 'Tab') {
            const items = [...menu.querySelectorAll('section button,section a')], first = items[0], last = items.at(-1);
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            }
            else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        } });
        document.querySelector('.fg-ledger nav').addEventListener('click', event => {
            const button = event.target.closest('[data-ledger]');
            if (!button)
                return;
            ledgerView = button.dataset.ledger;
            document.querySelectorAll('[data-ledger]').forEach(item => { item.classList.toggle('is-active', item === button); item.setAttribute('aria-pressed', String(item === button)); });
            renderLedger();
        });
        const suspend = () => {
            window.cancelAnimationFrame(raf);
            raf = 0;
            window.clearInterval(botTimer);
            botTimer = 0;
            pauseSounds();
            if (walletEnabled) {
                game.pauseAuto();
                game.advance(Date.now(), false);
                persist();
            }
        };
        document.addEventListener('visibilitychange', () => {
            if (document.hidden)
                suspend();
            else if (walletEnabled && !detached) {
                game.advance(Date.now(), false);
                updatePhase(Date.now());
                persist();
                consumeEvents();
                renderStatic();
                botTimer = window.setInterval(poll, 1000);
                if (!raf)
                    raf = window.requestAnimationFrame(tick);
            }
        });
        window.addEventListener('ng-trial-balance-change', event => applyUnifiedBalance(event.detail));
        window.addEventListener('pagehide', () => {
            suspend();
            detached = true;
            window.clearTimeout(toastTimer);
            chartResizeObserver?.disconnect();
            window.removeEventListener('resize', measureChart);
            chartSize = null;
            backgroundMusic.pause();
            backgroundMusic.removeAttribute('src');
            backgroundMusic.load();
            audioReady = false;
            walletEnabled = false;
        });
        window.addEventListener('pageshow', event => { if (event.persisted)
            window.location.reload(); });
    }
    async function start() {
        if (starting)
            return;
        starting = true;
        try {
            await window.NGGame.verifyN999();
            if (!window.NGFlightServerState || !document.querySelector('[data-auto-settings]'))
                throw Error('游戏资源已更新，请刷新页面后重试。');
            game = await window.NGFlightServerState.create();
            account = game.state;
            panels = account.panels;
            walletEnabled = true;
            preloadPlaneFrames();
            access.hidden = true;
            content.hidden = false;
            app.setAttribute('aria-busy', 'false');
            measureChart();
            if (window.ResizeObserver) {
                chartResizeObserver = new ResizeObserver(measureChart);
                chartResizeObserver.observe(stage);
                chartResizeObserver.observe(plane);
            }
            else
                window.addEventListener('resize', measureChart, { passive: true });
            document.querySelectorAll('[data-stake]').forEach((input, i) => { input.value = panels[i].amount.toFixed(2); });
            bindEvents();
            updateSoundButton();
            updatePhase(Date.now());
            renderStatic();
            renderBotAtmosphere();
            consumeEvents();
            window.NGRoomRealtime?.watch('flight', 'default', () => { void poll(); });
            botTimer = window.setInterval(poll, 1000);
            raf = window.requestAnimationFrame(tick);
        }
        catch (error) {
            walletEnabled = false;
            app.setAttribute('aria-busy', 'false');
            window.NGGame.showAccessError(access, error?.message);
        }
        finally {
            starting = false;
        }
    }
    window.addEventListener('ng-member-change', () => { if (game)
        location.reload();
    else
        start(); });
    start();
})();
