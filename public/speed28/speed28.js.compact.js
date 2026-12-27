(() => {
    'use strict';
    if (!window.NGMemberGame?.serverState || window.NGMemberGame.settlementPaused('speed28'))
        return;
    const Core = window.NGSpeed28Core, Store = window.NGSpeed28Store;
    const GUIDE_KEY = 'ng-speed28:guide:v2:n999-mx';
    const soundPreference = window.NGGameSound.create('speed28');
    const SOUND_URLS = Object.freeze({ bet: '/game-audio/reference/bet.mp3?v=1', button: '/game-audio/reference/button.mp3?v=1', chip: '/game-audio/reference/speed28-chip.mp3?v=1', close: '/game-audio/reference/speed28-close.mp3?v=1', money: '/game-audio/reference/money.mp3?v=1', ready: '/game-audio/reference/before-prized.mp3?v=1', drawing: '/game-audio/reference/prizing.mp3?v=1', win: '/game-audio/reference/prized.mp3?v=1', lose: '/game-audio/reference/unprize.mp3?v=1' });
    const $ = id => document.getElementById(id), selections = new Map(), soundPlayers = new Map();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const roomParam = new URLSearchParams(window.location.search).get('room');
    let currentRoom = Core.normalizeRoom(roomParam);
    let account = { balance: 0, history: [] }, stake = 5, rounds = '1', remaining = 0;
    let running = false, drawing = false, starting = false, resetting = false, animationEnabled = !reducedMotion.matches, soundEnabled = soundPreference.enabled;
    let fastMode = false, fastActive = false, fastPaused = false, fastTotal = 0, fastRecords = [], fastNet = 0;
    let historyMode = 'bets', prizeDismissed = false, returnToSettings = false, needsIntro = false;
    let autoTimer = 0, toastTimer = 0, winTimer = 0, guideTimer = 0, rollTimer = 0, revealTimer = 0;
    let finishAnimation = null, runVersion = 0, initialized = false, initializing = false, detached = false, lastCue = { name: '', at: 0 };
    let renderedHistory = null, renderedDraws = null, renderedHistoryMode = null;
    let realtime = null, accountRefresh = null;
    const busy = () => running || drawing || starting || resetting;
    const selectionLocked = () => busy() || (fastActive && remaining > 0);
    const format = (n, digits = 2) => window.NGGame.format(n, digits);
    function editNumericDraft(value, key, replace, maxDigits) {
        if (key === 'clear')
            return '';
        if (key === 'backspace')
            return value.slice(0, -1);
        if (!/^\d$/.test(key))
            return value;
        const next = ((replace ? '' : value) + key).replace(/^0+(?=\d)/, '');
        return next.length <= maxDigits ? next : value;
    }
    function prepareNumericDialog(dialogId, inputId, max) {
        const dialog = $(dialogId), input = $(inputId), pad = document.createElement('div');
        const confirm = dialog.querySelector('button[value="confirm"]');
        pad.className = 's28-number-pad';
        pad.setAttribute('aria-label', '数字键盘');
        const apply = key => {
            input.value = editNumericDraft(input.value, key, input.dataset.replace === 'true', String(max).length);
            input.dataset.replace = 'false';
            confirm.disabled = !/^\d+$/.test(input.value) || Number(input.value) < 1 || Number(input.value) > max;
        };
        for (const key of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'confirm', '0', 'backspace']) {
            if (key === 'confirm') {
                pad.append(confirm);
                continue;
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.key = key;
            button.textContent = key === 'clear' ? '清空' : key === 'backspace' ? '⌫' : key;
            if (key === 'backspace')
                button.setAttribute('aria-label', '删除上一位');
            pad.append(button);
        }
        pad.addEventListener('click', event => { const key = event.target.closest('[data-key]'); if (key)
            apply(key.dataset.key); });
        dialog.addEventListener('keydown', event => {
            if (event.ctrlKey || event.metaKey || event.altKey)
                return;
            const key = /^\d$/.test(event.key) ? event.key : event.key === 'Backspace' ? 'backspace' : event.key === 'Delete' ? 'clear' : null;
            if (key) {
                event.preventDefault();
                apply(key);
            }
        });
        input.addEventListener('paste', event => {
            event.preventDefault();
            const value = event.clipboardData?.getData('text').trim();
            if (!/^\d{1,5}$/.test(value || '') || Number(value) < 1 || Number(value) > max)
                return;
            input.value = String(Number(value));
            input.dataset.replace = 'false';
            confirm.disabled = false;
        });
        dialog.querySelector('.s28-dialog-actions').before(pad);
    }
    function openNumericDialog(dialogId, inputId) {
        const dialog = $(dialogId);
        dialog.returnValue = '';
        $(inputId).value = '';
        $(inputId).dataset.replace = 'true';
        dialog.querySelector('button[value="confirm"]').disabled = true;
        openDialog(dialogId);
    }
    function showToast(message) {
        $('toast').textContent = message;
        $('toast').hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2400);
    }
    function renderBalls(result) {
        if (!result) {
            $('resultBalls').innerHTML = '<span>暂无开奖记录</span>';
            return;
        }
        $('resultBalls').innerHTML = `<b>${result.numbers[0]}</b><i>+</i><b>${result.numbers[1]}</b><i>+</i><b>${result.numbers[2]}</b><i>=</i><strong>${result.sum}</strong><em>（${result.shape || result.combination}）</em>`;
    }
    function formatOdds(rate) { return Number(rate).toFixed(2).replace(/\.?(0+)$/, ''); }
    function roomTitle(room) { return `秒秒28-${room}`; }
    function roomRuleText() { return `当前为 ${currentRoom} 倍场；所有玩法赔率按 ${currentRoom}/2.0 比例缩放，13/14 特殊局按当前倍场同步计算。`; }
    function updateGuideUI() {
        const rate = key => formatOdds(Core.oddsFor(key, currentRoom));
        const set = (id, text) => { const node = $(id); if (node)
            node.textContent = text; };
        set('s28GuideClassification', `三球各为 0–9：总和 14–27 为大、0–13 为小；按总和奇偶判单/双；大/小/单/双赔率 ${rate('大')} 倍，极小/极大赔率 ${rate('极大')} 倍。`);
        set('s28GuideRelation', `龙/虎/豹按和值除以 3 的余数分别为 0/1/2 判定，赔率 ${rate('龙')} 倍。豹子 ${rate('豹子')} 倍、对子 ${rate('对子')} 倍、顺子 ${rate('顺子')} 倍；顺子包含 890、901 及其排列。`);
        set('s28GuideSpecial', `开 13 时小、单命中返还 ${formatOdds(Core.specialRateForRoom(currentRoom))} 倍，小单回本；开 14 时大、双命中返还 ${formatOdds(Core.specialRateForRoom(currentRoom))} 倍，大双回本。所有倍数均含投入积分；新规则仅用于新开奖，历史记录和余额不重算。`);
    }
    function buildRoomSwitcher() {
        const host = $('roomSwitcher');
        if (!host || host.childElementCount)
            return;
        Core.ROOMS.forEach(room => { const button = document.createElement('button'); button.type = 'button'; button.dataset.room = room; button.textContent = `${room}倍场`; button.setAttribute('aria-label', `切换到秒秒28 ${room} 倍场`); host.append(button); });
        host.addEventListener('click', event => { const button = event.target.closest('[data-room]'); if (button && !selectionLocked()) {
            setRoom(button.dataset.room);
            $('roomDialog').close();
        } });
    }
    function updateRoomUI({ announce = true } = {}) {
        document.title = roomTitle(currentRoom);
        $('gameTitle').textContent = roomTitle(currentRoom);
        window.NGTrialPresence?.start('speed28', currentRoom);
        document.querySelectorAll('#roomSwitcher [data-room]').forEach(button => { const active = button.dataset.room === currentRoom; button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active)); });
        const summary = $('roomRuleSummary');
        if (summary)
            summary.textContent = roomRuleText();
        document.querySelectorAll('[data-pick]').forEach(button => { const rate = Core.oddsFor(button.dataset.pick, currentRoom), small = button.querySelector('small'); if (small && Number.isFinite(rate))
            small.textContent = `1:${formatOdds(rate)}`; button.dataset.odds = String(rate); });
        updateGuideUI();
        if (announce)
            showToast(`已切换到 ${currentRoom} 倍场，未提交的选择已清空。`);
    }
    function setRoom(room) {
        const next = Core.normalizeRoom(room);
        if (next === currentRoom)
            return;
        currentRoom = next;
        Store.setRoom(next);
        realtime?.setRoom(next);
        account = { balance: account.balance, history: [], draws: [] };
        selections.clear();
        rounds = '1';
        fastMode = false;
        renderedHistory = null;
        const url = new URL(window.location.href);
        url.searchParams.set('room', currentRoom);
        window.history.replaceState({}, '', url);
        updateRoomUI({ announce: true });
        renderBalls(account.history.find(item => Core.normalizeRoom(item.room) === currentRoom));
        render();
        playCue('button');
        refreshAccount().catch(error => showToast(error.message));
    }
    function renderHistory() {
        if (renderedHistory === account.history && renderedDraws === account.draws && renderedHistoryMode === historyMode)
            return;
        renderedHistory = account.history;
        renderedDraws = account.draws;
        renderedHistoryMode = historyMode;
        const log = $('drawLog');
        log.replaceChildren();
        const visibleHistory = historyMode === 'draws' ? (account.draws || []) : account.history.filter(item => Core.normalizeRoom(item.room) === currentRoom);
        if (!visibleHistory.length) {
            const p = document.createElement('p');
            p.textContent = `还没有 ${currentRoom} 倍场开奖记录，选择玩法后可开始。`;
            log.append(p);
            return;
        }
        visibleHistory.forEach(item => {
            const row = document.createElement('article'), title = document.createElement('b'), net = document.createElement('strong'), detail = document.createElement('span');
            title.textContent = `${item.numbers.join(' + ')} = ${item.sum}`;
            net.textContent = historyMode === 'draws' ? (item.shape || item.combination || item.label) : `${item.net >= 0 ? '+' : ''}${format(item.net)}`;
            net.classList.toggle('is-win', item.net >= 0);
            detail.textContent = `${currentRoom}倍场 · ${item.label || item.shape || item.combination} · ${item.time}${historyMode === 'draws' || item.total == null ? '' : ` · 投入 ${format(item.total, 0)} / 返还 ${format(item.payout)}`}`;
            row.append(title, net, detail);
            log.append(row);
        });
    }
    function renderFastPanel() {
        const panel = $('fastPanel');
        if (!panel)
            return;
        panel.hidden = !fastActive;
        $('gameContent').classList.toggle('is-fast-active', fastActive);
        if (!fastActive)
            return;
        $('fastTotal').textContent = String(fastTotal);
        $('fastRemaining').textContent = String(Math.max(remaining, 0));
        $('fastNet').textContent = `${fastNet > 0 ? '+' : ''}${format(fastNet)}`;
        $('fastNet').parentElement.dataset.sign = fastNet > 0 ? 'positive' : fastNet < 0 ? 'negative' : 'zero';
        const pause = $('fastPause');
        pause.textContent = running ? '暂停' : fastPaused ? '继续连开' : '已完成';
        pause.classList.toggle('is-resume', fastPaused);
        pause.disabled = (!running && drawing) || (!running && !fastPaused);
        $('fastConfirmRemaining').textContent = String(Math.max(remaining, 0));
        $('fastConfirmOk').disabled = drawing;
        const list = $('fastResults');
        list.replaceChildren();
        if (!fastRecords.length && !drawing) {
            const empty = document.createElement('p');
            empty.textContent = '等待开奖';
            list.append(empty);
            return;
        }
        for (const record of fastRecords) {
            const row = document.createElement('article');
            row.className = 's28-fast-result-row';
            const balls = document.createElement('div');
            balls.className = 's28-fast-result-balls';
            record.numbers.forEach((number, index) => {
                const ball = document.createElement('b');
                ball.textContent = String(number);
                balls.append(ball);
                if (index < 2) {
                    const plus = document.createElement('i');
                    plus.textContent = '+';
                    balls.append(plus);
                }
            });
            const equals = document.createElement('i');
            equals.textContent = '=';
            balls.append(equals);
            const total = document.createElement('strong');
            total.textContent = String(record.sum);
            balls.append(total);
            const label = document.createElement('em');
            label.textContent = `（${record.shape || record.combination}）`;
            balls.append(label);
            const net = document.createElement('strong');
            net.className = 's28-fast-result-net';
            net.textContent = `${record.net >= 0 ? '+' : ''}${format(record.net)}`;
            net.classList.toggle('is-win', record.net >= 0);
            row.append(balls, net);
            list.append(row);
        }
        if (drawing) {
            const row = document.createElement('article');
            row.className = 's28-fast-result-row is-pending';
            row.innerHTML = '<div class="s28-fast-result-balls"><b>·</b><i>+</i><b>·</b><i>+</i><b>·</b><i>=</i><strong>·</strong></div><span>开奖中</span>';
            list.append(row);
        }
        list.replaceChildren(...[...list.children].reverse());
        list.scrollTop = 0;
    }
    function render() {
        $('balance').textContent = format(account.balance);
        const total = [...selections.values()].reduce((sum, item) => sum + item.amount, 0);
        $('summary').replaceChildren(document.createTextNode('已投'));
        const count = document.createElement('b'), amount = document.createElement('b');
        count.textContent = String(selections.size * Number(rounds));
        amount.textContent = format(total * Number(rounds), 0);
        $('summary').append(count, document.createTextNode('单，共'), amount, document.createTextNode('分'));
        $('startDraw').disabled = selectionLocked();
        $('startDraw').textContent = drawing ? '开奖中' : running ? '连开中' : '立即开奖';
        $('startDraw').classList.toggle('is-drawing', drawing);
        $('gameContent').setAttribute('aria-busy', String(busy()));
        document.querySelectorAll('#options button,#chips button,#rounds button,#clearBets,#resetBalance,#playStyle,#gameTitle,#roomSwitcher button').forEach(button => { button.disabled = selectionLocked(); });
        $('slotPlay').disabled = selectionLocked() || !selections.size;
        $('clearBets').disabled = selectionLocked();
        document.querySelectorAll('[data-pick]').forEach(button => {
            const selected = selections.get(button.dataset.pick);
            button.classList.toggle('is-selected', Boolean(selected));
            button.setAttribute('aria-pressed', String(Boolean(selected)));
            button.dataset.count = selected ? `¥${format(selected.amount, 0)}` : '';
        });
        document.querySelectorAll('[data-stake]').forEach(button => { const selected = Number(button.dataset.stake) === stake; button.classList.toggle('is-active', selected); button.setAttribute('aria-pressed', String(selected)); });
        const custom = ![1, 5, 10, 20, 50, 100].includes(stake);
        $('customStake').classList.toggle('is-active', custom);
        $('customStake').textContent = custom ? format(stake, 0) : '自定义';
        $('customStake').setAttribute('aria-label', `自定义筹码，当前每次选择 ${stake} 分`);
        document.querySelectorAll('[data-rounds]').forEach(button => { const selected = button.dataset.rounds === 'fast' ? fastMode : button.dataset.rounds === rounds; button.classList.toggle('is-active', selected); button.setAttribute('aria-pressed', String(selected)); });
        const customRound = !['1', '5', '10', '20'].includes(rounds);
        $('customRounds').classList.toggle('is-active', customRound);
        $('customRounds').textContent = customRound ? `连开${rounds}期` : '自定义连开';
        $('customRounds').setAttribute('aria-pressed', String(customRound));
        $('autoProgress').hidden = !(running && (remaining > 1 || rounds !== '1'));
        $('autoProgressLabel').textContent = drawing ? `本期处理中，队列剩余 ${remaining} 期` : `还剩 ${remaining} 期`;
        $('stopAuto').disabled = !running;
        renderFastPanel();
        renderHistory();
        updateRoomUI({ announce: false });
    }
    function pauseAudio() { soundPlayers.forEach(player => { player.pause(); player.currentTime = 0; }); }
    function playCue(name) {
        if (!soundEnabled || !soundPreference.activated || document.hidden || detached)
            return;
        if (lastCue.name === name && performance.now() - lastCue.at < 55)
            return;
        lastCue = { name, at: performance.now() };
        try {
            if (!soundPlayers.has(name)) {
                const player = new Audio(SOUND_URLS[name]);
                player.preload = 'none';
                player.volume = .45;
                soundPlayers.set(name, player);
            }
            const player = soundPlayers.get(name);
            player.pause();
            player.currentTime = 0;
            player.play()?.catch?.(() => { });
        }
        catch { }
    }
    function updatePrizeAccess() {
        $('speedApp').inert = !$('drawOverlay').hidden || !$('winOverlay').hidden;
        $('drawOverlay').inert = !$('winOverlay').hidden;
    }
    function closePrizeLayers() { clearTimeout(winTimer); $('drawOverlay').hidden = true; $('winOverlay').hidden = true; updatePrizeAccess(); }
    function dismissOutcome() { clearTimeout(winTimer); $('winOverlay').hidden = true; updatePrizeAccess(); if (!$('drawOverlay').hidden && !busy())
        $('slotPlay').focus(); }
    function showOutcome(record) {
        if (fastActive || prizeDismissed)
            return;
        if (!animationEnabled || document.hidden || detached)
            return;
        const won = record.payout > 0;
        $('outcomeImage').src = won ? '/speed28/assets/prize-bg-win.webp?v=1' : '/speed28/assets/prize-bg-failed.webp?v=1';
        $('outcomeImage').alt = won ? '本期中奖返还' : '本期未中奖';
        $('winAmount').hidden = !won;
        $('winAmount').textContent = format(Math.max(0, record.payout));
        $('winBack').hidden = won;
        $('winOverlay').classList.toggle('is-failed', !won);
        $('winOverlay').hidden = false;
        updatePrizeAccess();
        $('winClose').focus({ preventScroll: true });
        clearTimeout(winTimer);
        winTimer = running && remaining > 0 ? setTimeout(dismissOutcome, 600) : 0;
    }
    function setSlotReels(result) {
        if (!result)
            return;
        const values = [...result.numbers, result.sum];
        document.querySelectorAll('#slotReels b,#slotReels strong').forEach((node, index) => { node.textContent = String(values[index]); });
    }
    function runDrawAnimation(duration = 3000, result = null) {
        finishAnimation?.();
        closePrizeLayers();
        prizeDismissed = false;
        if (fastActive) {
            playCue('drawing');
            return new Promise(resolve => { finishAnimation = () => { clearTimeout(revealTimer); revealTimer = 0; finishAnimation = null; resolve(); }; revealTimer = setTimeout(() => finishAnimation?.(), 260); });
        }
        if (!animationEnabled || reducedMotion.matches || document.hidden || detached)
            return Promise.resolve();
        $('drawOverlay').hidden = false;
        updatePrizeAccess();
        $('drawClose').focus({ preventScroll: true });
        $('resultBalls').classList.add('is-rolling');
        document.querySelector('.s28-slot-machine').classList.remove('is-settled');
        let frame = 0;
        const roll = () => { document.querySelectorAll('#slotReels b,#slotReels strong').forEach((node, index) => { node.textContent = String((frame + index * 3) % (index === 3 ? 28 : 10)); }); frame++; };
        return new Promise(resolve => {
            finishAnimation = () => {
                clearInterval(rollTimer);
                clearTimeout(revealTimer);
                rollTimer = 0;
                revealTimer = 0;
                $('resultBalls').classList.remove('is-rolling');
                setSlotReels(result);
                document.querySelector('.s28-slot-machine').classList.add('is-settled');
                finishAnimation = null;
                resolve();
            };
            const rollReels = () => { roll(); rollTimer = setInterval(roll, 82); playCue('drawing'); revealTimer = setTimeout(() => { setSlotReels(result); clearInterval(rollTimer); rollTimer = 0; revealTimer = setTimeout(() => finishAnimation?.(), 240); }, Math.max(duration - 240, 80)); };
            if (needsIntro) {
                needsIntro = false;
                playCue('ready');
                revealTimer = setTimeout(rollReels, 1944);
            }
            else
                rollReels();
        });
    }
    function stopAuto(notify = true) {
        clearTimeout(autoTimer);
        autoTimer = 0;
        running = false;
        if (fastActive && remaining > 0)
            fastPaused = true;
        else {
            remaining = 0;
            fastPaused = false;
        }
        render();
        if (notify)
            showToast(drawing ? '已停止后续连开，当前已提交的一期正常结算。' : '连续开奖已停止。');
    }
    function cancelFastRun() {
        if (drawing)
            return;
        clearTimeout(autoTimer);
        autoTimer = 0;
        runVersion++;
        running = false;
        fastPaused = false;
        remaining = 0;
        fastActive = false;
        finishAnimation?.();
        closePrizeLayers();
        render();
        playCue('button');
        showToast('已取消剩余极速连开订单。');
    }
    async function refreshAccount() {
        const room = currentRoom;
        if (accountRefresh?.room === room)
            return accountRefresh.promise;
        const task = (async () => {
            const latest = await Store.read();
            if (room !== currentRoom || detached)
                return;
            if (latest === account)
                return;
            if (latest.revision >= (account.revision || 0))
                account = latest;
            render();
            if (!drawing)
                renderBalls(account.draws?.[0] || account.history.find(item => Core.normalizeRoom(item.room) === currentRoom));
        })().finally(() => { if (accountRefresh?.promise === task)
            accountRefresh = null; });
        accountRefresh = { room, promise: task };
        return task;
    }
    async function syncUnifiedBalance(data, { force = false } = {}) {
        if (busy() && !force)
            return;
        const unified = data && Number.isFinite(Number(data.balance)) ? data : await window.NGMemberGame?.balance();
        if (!unified)
            throw Error('统一积分账户暂时无法连接，请稍后重试');
        if (busy() && !force)
            return;
        const latest = await Store.syncBalance(Number(unified.balance));
        if (latest === account)
            return;
        account = latest;
        render();
    }
    async function scheduleNext(version) {
        autoTimer = 0;
        if (!running || remaining <= 0 || version !== runVersion)
            return;
        drawing = true;
        render();
        try {
            const bets = Core.snapshot(selections, currentRoom);
            const id = crypto.randomUUID();
            const outcome = await Store.draw(bets, id, currentRoom), numbers = outcome.record.numbers;
            account = outcome.account;
            remaining = Math.max(0, remaining - 1);
            if (version !== runVersion || detached)
                return;
            await runDrawAnimation(3000, outcome.record);
            if (version !== runVersion || detached)
                return;
            renderBalls(outcome.record);
            render();
            if (fastActive) {
                fastRecords.push(outcome.record);
                fastNet += outcome.record.net;
                renderFastPanel();
            }
            pauseAudio();
            if (!fastActive)
                playCue(outcome.record.payout > 0 ? 'win' : 'lose');
            showOutcome(outcome.record);
            if (!document.hidden && !fastActive && !animationEnabled)
                showToast(`本期 ${numbers.join('+')}=${outcome.record.sum}，净${outcome.record.net >= 0 ? '增' : '减'} ${format(Math.abs(outcome.record.net))} 积分`);
        }
        catch (error) {
            stopAuto(false);
            finishAnimation?.();
            closePrizeLayers();
            if (!detached)
                showToast(error.message || '本期未完成，请重试');
        }
        finally {
            drawing = false;
            if (!remaining) {
                running = false;
                fastPaused = false;
            }
            render();
        }
        if (!running || version !== runVersion)
            return;
        if (remaining <= 0) {
            stopAuto(false);
            return;
        }
        render();
        autoTimer = setTimeout(() => scheduleNext(version), fastActive ? 320 : 760);
    }
    async function startDraws(useFast = false) {
        if (selectionLocked() || document.hidden || detached)
            return;
        playCue('button');
        if (!selections.size)
            return showToast('请先下注哦');
        let locked;
        try {
            locked = Core.snapshot(selections, currentRoom);
        }
        catch (error) {
            showToast(error.message || '当前下注组合超出本局结算上限');
            return;
        }
        starting = true;
        render();
        try {
            await syncUnifiedBalance(null, { force: true });
        }
        catch (error) {
            starting = false;
            render();
            showToast(error.message || '统一积分同步失败，请重试');
            return;
        }
        starting = false;
        if (document.hidden || detached) {
            render();
            return;
        }
        const total = locked.reduce((sum, item) => sum + item.amount, 0);
        if (total > account.balance) {
            render();
            showToast('统一账户积分不足，请减少选择。');
            return;
        }
        fastMode = useFast;
        if (fastMode) {
            fastActive = true;
            fastPaused = false;
            fastTotal = Number(rounds);
            fastRecords = [];
            fastNet = 0;
        }
        else {
            fastActive = false;
            fastPaused = false;
        }
        running = true;
        remaining = Number(rounds);
        needsIntro = !useFast;
        scheduleNext(++runVersion);
    }
    function openDialog(id) {
        clearTimeout(guideTimer);
        const dialog = $(id);
        if (!dialog.open && !document.hidden && !detached) {
            dialog.returnValue = '';
            dialog.showModal();
        }
    }
    function updateAnimationButton() {
        $('animationToggle').setAttribute('aria-pressed', String(animationEnabled));
        $('animationToggle').setAttribute('aria-label', animationEnabled ? '关闭开奖动画' : '开启开奖动画');
        const image = $('animationToggle').querySelector('img');
        image.src = `/speed28/assets/animal-${animationEnabled ? 'front' : 'back'}.png?v=1`;
        image.alt = animationEnabled ? '动画开启' : '动画关闭';
    }
    function updateSoundButton() {
        $('soundToggle').setAttribute('aria-pressed', String(soundEnabled));
        $('soundToggle').setAttribute('aria-label', soundEnabled ? '关闭提示音' : '开启提示音');
    }
    function bindEvents() {
        prepareNumericDialog('roundDialog', 'roundInput', 100);
        prepareNumericDialog('stakeDialog', 'stakeInput', 10000);
        $('options').addEventListener('click', event => {
            const button = event.target.closest('[data-pick]');
            if (!button || selectionLocked())
                return;
            const total = [...selections.values()].reduce((sum, item) => sum + item.amount, 0);
            if (total + stake > account.balance)
                return showToast('所选积分超过余额，请减少选择。');
            const key = button.dataset.pick, amount = (selections.get(key)?.amount || 0) + stake;
            if (amount > Core.limitFor(key) || total + stake > 300000)
                return showToast(`超出本期玩法限额（${key}最多 ${format(Core.limitFor(key), 0)} 分）`);
            selections.set(key, { amount });
            playCue('bet');
            render();
        });
        $('chips').addEventListener('click', event => { const button = event.target.closest('[data-stake]'); if (!button || selectionLocked())
            return; stake = Number(button.dataset.stake); playCue('chip'); render(); });
        $('rounds').addEventListener('click', event => {
            const button = event.target.closest('[data-rounds]');
            if (!button || selectionLocked())
                return;
            if (button.dataset.rounds === 'fast') {
                if (Number(rounds) <= 1)
                    return showToast('请选择连开期数!');
                startDraws(true);
                return;
            }
            else {
                rounds = rounds === button.dataset.rounds ? '1' : button.dataset.rounds;
                if (rounds === '1')
                    fastMode = false;
            }
            playCue('button');
            render();
        });
        $('customRounds').addEventListener('click', () => { if (!selectionLocked())
            openNumericDialog('roundDialog', 'roundInput'); });
        $('roundDialog').addEventListener('close', () => { if ($('roundDialog').returnValue !== 'confirm' || selectionLocked())
            return; const value = Number($('roundInput').value); if (!Number.isInteger(value) || value < 1 || value > 100)
            return showToast('请输入 1–100 之间的整数期数'); rounds = String(value); if (value === 1)
            fastMode = false; render(); });
        $('clearBets').addEventListener('click', () => { if (!selectionLocked()) {
            selections.clear();
            rounds = '1';
            fastMode = false;
            playCue('button');
            render();
        } });
        $('startDraw').addEventListener('click', () => startDraws(false));
        $('stopAuto').addEventListener('click', () => { playCue('button'); stopAuto(); });
        $('fastPause').addEventListener('click', () => {
            if (!fastActive)
                return;
            playCue('button');
            if (running) {
                stopAuto(false);
                showToast('极速连开已暂停，可继续或退出。');
            }
            else if (fastPaused && remaining > 0 && !drawing) {
                fastPaused = false;
                running = true;
                render();
                scheduleNext(++runVersion);
            }
        });
        $('fastClose').addEventListener('click', () => {
            if (!fastActive)
                return;
            if (remaining > 0 || drawing) {
                stopAuto(false);
                $('fastConfirmRemaining').textContent = String(remaining);
                openDialog('fastConfirmDialog');
            }
            else {
                fastActive = false;
                render();
                playCue('button');
            }
        });
        $('fastConfirmDialog').addEventListener('close', () => {
            if ($('fastConfirmDialog').returnValue === 'confirm')
                cancelFastRun();
        });
        $('soundToggle').addEventListener('click', () => { soundEnabled = soundPreference.setEnabled(!soundEnabled); updateSoundButton(); if (soundEnabled)
            playCue('button');
        else
            pauseAudio(); });
        $('animationToggle').addEventListener('click', () => { animationEnabled = !animationEnabled; updateAnimationButton(); if (!animationEnabled) {
            finishAnimation?.();
            closePrizeLayers();
        } });
        $('menuToggle').addEventListener('click', () => { playCue('button'); openDialog('settingsDialog'); });
        $('gameTitle').addEventListener('click', () => { if (!selectionLocked())
            openDialog('roomDialog'); });
        $('roomClose').addEventListener('click', () => $('roomDialog').close());
        $('settingsClose').addEventListener('click', () => { $('settingsDialog').close(); playCue('button'); });
        $('guideToggle').addEventListener('click', () => { returnToSettings = true; playCue('button'); $('settingsDialog').close(); openDialog('guideOverlay'); });
        $('guideClose').addEventListener('click', () => { $('guideOverlay').close(); playCue('button'); });
        $('guideOverlay').addEventListener('close', () => { try {
            localStorage.setItem(GUIDE_KEY, 'seen');
        }
        catch { } if (returnToSettings) {
            returnToSettings = false;
            openDialog('settingsDialog');
        } });
        function openHistory(mode) { historyMode = mode; renderedHistory = null; renderHistory(); $('historyTitle').textContent = mode === 'bets' ? '下注记录（最近50期）' : '历史开奖（当前倍场）'; returnToSettings = true; $('settingsDialog').close(); openDialog('historyDialog'); }
        $('historyToggle').addEventListener('click', () => openHistory('bets'));
        $('drawHistoryToggle').addEventListener('click', () => openHistory('draws'));
        $('historyClose').addEventListener('click', () => { $('historyDialog').close(); playCue('button'); });
        $('historyDialog').addEventListener('close', () => { if (returnToSettings) {
            returnToSettings = false;
            openDialog('settingsDialog');
        } });
        $('winClose').addEventListener('click', () => { playCue('close'); dismissOutcome(); });
        $('winBack').addEventListener('click', () => { playCue('close'); dismissOutcome(); });
        $('drawClose').addEventListener('click', () => { playCue('close'); prizeDismissed = true; closePrizeLayers(); $('startDraw').focus({ preventScroll: true }); });
        $('slotPlay').addEventListener('click', () => { if (!selectionLocked()) {
            closePrizeLayers();
            startDraws(false);
        } });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !$('winOverlay').hidden) {
                event.preventDefault();
                dismissOutcome();
            }
            else if (event.key === 'Escape' && !$('drawOverlay').hidden) {
                event.preventDefault();
                prizeDismissed = true;
                closePrizeLayers();
                $('startDraw').focus({ preventScroll: true });
            }
            else if (event.key === 'Tab' && (!$('winOverlay').hidden || !$('drawOverlay').hidden)) {
                const layer = $('winOverlay').hidden ? $('drawOverlay') : $('winOverlay'), nodes = [...layer.querySelectorAll('button:not(:disabled)')].filter(n => !n.hidden), first = nodes[0], last = nodes.at(-1);
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last?.focus();
                }
                else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first?.focus();
                }
            }
        });
        $('playStyle').addEventListener('change', () => {
            playCue('button');
            selections.clear();
            rounds = '1';
            fastMode = false;
            render();
            showToast('玩法切换，下注筹码已重置!');
            const category = $('playStyle').value;
            document.querySelectorAll('[data-pick]').forEach(button => {
                const key = button.dataset.pick;
                const group = /^\d+$/.test(key) ? 'numbers' : 'all';
                button.hidden = category !== group;
            });
            document.querySelector('.s28-board').scrollTop = 0;
        });
        $('resetBalance').setAttribute('aria-label', '刷新统一积分');
        $('resetBalance').addEventListener('click', async () => { if (selectionLocked())
            return; resetting = true; render(); playCue('money'); try {
            await syncUnifiedBalance(null, { force: true });
            showToast('统一积分已同步。');
        }
        catch (error) {
            showToast(error.message || '同步失败，请稍后重试');
        }
        finally {
            resetting = false;
            render();
        } });
        $('customStake').addEventListener('click', () => { if (!selectionLocked()) {
            playCue('button');
            openNumericDialog('stakeDialog', 'stakeInput');
        } });
        $('stakeDialog').addEventListener('close', () => {
            if ($('stakeDialog').returnValue !== 'confirm' || selectionLocked())
                return;
            const value = Number($('stakeInput').value);
            if (!Number.isInteger(value) || value < 1 || value > 10000)
                return showToast('请输入 1–10,000 之间的整数积分。');
            stake = value;
            playCue('button');
            render();
            showToast(`每次选择 ${format(stake, 0)} 积分。`);
        });
        document.querySelectorAll('.s28-dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target !== dialog)
                return;
            const r = dialog.getBoundingClientRect();
            if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
                dialog.close('cancel');
        }));
        document.addEventListener('click', event => {
            const button = event.target.closest('button,.s28-settings-list a');
            if (!button || button.disabled || button.matches('[data-pick],[data-stake],#winClose,#winBack,#drawClose,#startDraw,#slotPlay,#resetBalance,#soundToggle'))
                return;
            playCue('button');
        }, true);
        document.querySelectorAll('.s28-prize-stage img,.s28-win img,.s28-banner img').forEach(image => image.addEventListener('error', () => {
            if (image.closest('.s28-banner'))
                image.hidden = true;
            else {
                finishAnimation?.();
                closePrizeLayers();
            }
            showToast('图片暂时无法加载，玩法与结算仍可使用。');
        }));
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                stopAuto(false);
                finishAnimation?.();
                closePrizeLayers();
                pauseAudio();
                clearTimeout(guideTimer);
            }
            else
                refreshAccount().catch(error => showToast(error.message));
        });
        window.addEventListener('storage', event => { if (event.key === 'ng-speed28:v1:n999-mx' && !detached)
            refreshAccount().catch(error => showToast(error.message)); });
        window.addEventListener('ng-trial-balance-change', event => { if (!detached)
            syncUnifiedBalance(event.detail).catch(() => { }); });
        window.addEventListener('pagehide', () => {
            detached = true;
            runVersion++;
            stopAuto(false);
            finishAnimation?.();
            pauseAudio();
            closePrizeLayers();
            clearTimeout(toastTimer);
            clearTimeout(guideTimer);
            $('toast').hidden = true;
            document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close('cancel'));
        });
        window.addEventListener('pageshow', event => { if (event.persisted) {
            detached = false;
            refreshAccount().catch(error => showToast(error.message));
        } });
        reducedMotion.addEventListener('change', event => { if (event.matches) {
            animationEnabled = false;
            updateAnimationButton();
            finishAnimation?.();
            closePrizeLayers();
        } });
    }
    async function start() {
        if (initializing)
            return;
        initializing = true;
        $('speedApp').setAttribute('aria-busy', 'true');
        $('accessState').classList.remove('is-error');
        try {
            await window.NGGame.verifyN999();
            account = await Store.read();
            const unified = await window.NGMemberGame?.balance();
            if (!unified)
                throw Error('统一积分账户暂时无法连接，请稍后重试');
            account = await Store.syncBalance(unified.balance);
            if (!initialized) {
                Core.NUMBER_ODDS.forEach((rate, i) => { const button = document.createElement('button'), small = document.createElement('small'); button.type = 'button'; button.dataset.pick = String(i); button.dataset.odds = String(rate); button.hidden = true; button.append(document.createTextNode(String(i))); button.append(small); $('options').append(button); });
                buildRoomSwitcher();
                updateRoomUI({ announce: false });
                bindEvents();
                initialized = true;
            }
            render();
            renderBalls(account.history.find(item => Core.normalizeRoom(item.room) === currentRoom));
            updateAnimationButton();
            updateSoundButton();
            $('accessState').hidden = true;
            $('gameContent').hidden = false;
            try {
                if (localStorage.getItem(GUIDE_KEY) !== 'seen')
                    guideTimer = setTimeout(() => { if (!busy())
                        openDialog('guideOverlay'); }, 260);
            }
            catch { }
        }
        catch (error) {
            $('gameContent').hidden = true;
            window.NGGame.showAccessError($('accessState'), error.message);
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.textContent = '重试';
            retry.addEventListener('click', start);
            $('accessState').append(retry);
        }
        finally {
            initializing = false;
            $('speedApp').setAttribute('aria-busy', 'false');
        }
    }
    window.addEventListener('ng-member-change', () => { runVersion++; stopAuto(false); account = { balance: 0, history: [], draws: [] }; if (initialized)
        render(); start(); });
    setInterval(() => { if (initialized && !busy() && !document.hidden && !detached)
        refreshAccount().catch(() => { }); }, 2000);
    realtime = window.NGRoomRealtime?.watch('speed28', currentRoom, () => { if (initialized && !busy() && !detached)
        refreshAccount().catch(() => { }); });
    start();
})();
