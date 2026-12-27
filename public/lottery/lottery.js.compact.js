(() => {
    'use strict';
    if (new URLSearchParams(window.location.search).has('embed')) {
        document.documentElement.classList.add('lottery-embed');
    }
    const app = document.getElementById('lotteryApp');
    const sourceBadge = document.getElementById('sourceBadge');
    const toast = document.getElementById('toast');
    const config = window.__NAV_CONFIG__ || {};
    const apiBase = String(config.LOTTERY_API_BASE_URL || config.API_BASE_URL || '/api').replace(/\/+$/, '');
    const allowedRoutes = new Set(['overview', 'robot', 'history', 'trend', 'missing', 'dragon']);
    const numberKeys = Array.from({ length: 28 }, (_, index) => String(index).padStart(2, '0'));
    const groupKeys = ['大', '小', '单', '双'];
    const combinationKeys = ['小单', '小双', '大单', '大双'];
    const shapeKeys = ['极小', '极大', '对子', '顺子', '豹子', '杂六'];
    const relationKeys = ['龙', '虎', '合', '中', '小边', '大边'];
    const robotCategories = [
        { key: 'kill-combination', name: '杀组合', shortName: '杀组合', count: 148, mode: 'kill', values: ['大单', '大双', '小单', '小双'] },
        { key: 'double-combination', name: '组合预测', shortName: '组合', count: 172, mode: 'double', values: ['大单', '大双', '小单', '小双'] },
        { key: 'sum-four', name: '和值预测', shortName: '和值', count: 188, mode: 'sum-four', values: Array.from({ length: 28 }, (_, index) => String(index).padStart(2, '0')) },
        { key: 'size-parity', name: '大小单双', shortName: '大小单双', count: 156, mode: 'size-parity', values: ['大', '小', '单', '双'] },
    ];
    const robotNamePrefixes = ['追风', '星河', '晚风', '青柠', '北辰', '南巷', '山海', '清茶', '云端', '月影', '晨光', '孤舟', '飞羽', '墨白', '听雨', '逐梦', '深蓝', '柚子', '微光', '晴空', '长街', '半夏', '初见', '小满'];
    const robotNameSuffixes = ['小队长', '观察员', '研究所', '玩家', '日记', '先生', '同学', '老K', '阿泽', '小七', '大勇', '小宇', '小海', '小林', '小周', '可乐', '橙子', '小虎', '飞哥', '琪琪', '沐沐', '拾光', '不熬夜', '慢慢来', '好运来', '看趋势', '懂一点', '随手记', '大白', '小满'];
    const savedScratchEnabled = readBoolean('lottery-scratch');
    const scratchRevealRatio = .65;
    const notificationSoundUrl = '/canada-trial/assets/draw-ding.mp3?v=1';
    const state = {
        route: routeFromHash(),
        draws: [],
        countdownSeconds: 0,
        nextDrawAt: null,
        drawMeta: null,
        statsMeta: null,
        dragonMeta: null,
        error: '',
        ancillaryError: '',
        loading: true,
        refreshing: false,
        manualRefreshing: false,
        lastRefreshAt: 0,
        omission: {},
        today: {},
        ballOmission: {},
        dragons: [],
        trendPeriod: 50,
        missingMode: 'overall',
        dragonFilter: 'all',
        historyPage: 1,
        pageSize: 20,
        robotCategory: 'kill-combination',
        robotPage: 1,
        robotPageSize: 10,
        selectedRobotIndex: null,
        historyFilters: { issue: '', dateFrom: '', dateTo: '', min: '', max: '', combination: '', shape: '' },
        historyMoreOpen: null,
        soundEnabled: readBoolean('lottery-sound'),
        scratchEnabled: savedScratchEnabled,
        scratchActive: savedScratchEnabled,
        scratchedIssue: '',
        scratchTrailIssue: '',
        scratchTrail: [],
    };
    let audioContext = null;
    let fallbackNotificationAudio = null;
    let notificationBufferPromise = null;
    let notificationSource = null;
    let notificationGeneration = 0;
    let disposeScratch = null;
    let toastTimer = null;
    let filterTimer = null;
    let drawSyncTimer = null;
    let drawSyncWaitingIssue = '';
    let drawSyncRetryCount = 0;
    let lastNotifiedIssue = '';
    let pendingNotificationIssue = '';
    let audioUnlockPromise = null;
    const activeRequests = new Set();
    let pageActive = true;
    let ancillaryPromise = null;
    let ancillaryLoadedAt = 0;
    let ancillaryWanted = false;
    let ancillaryObserver = null;
    let countdownDeadline = 0;
    const clockNow = () => performance.now();
    function routeFromHash() {
        const route = location.hash.replace(/^#\/?/, '').split('?')[0] || 'overview';
        return allowedRoutes.has(route) ? route : 'overview';
    }
    function readBoolean(key) {
        try {
            return localStorage.getItem(key) === '1';
        }
        catch {
            return false;
        }
    }
    function writeBoolean(key, value) {
        try {
            localStorage.setItem(key, value ? '1' : '0');
        }
        catch { }
    }
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
        })[character]);
    }
    function formatTime(value) {
        if (value == null || typeof value === 'boolean' || !String(value).trim() || Number(value) <= 0)
            return '--';
        return window.NGDateTime?.formatDateTime(value, { timeZone: state.drawMeta?.timeZone || 'Asia/Shanghai' }) || '--';
    }
    function setLiveClock(payload) {
        const seconds = Number(payload.countdownSeconds);
        state.countdownSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
        countdownDeadline = clockNow() + state.countdownSeconds * 1000;
        state.nextDrawAt = formatTime(payload.nextDrawAt) === '--' ? null : payload.nextDrawAt;
    }
    function remainingCountdown() {
        return Math.max(0, Math.ceil((countdownDeadline - clockNow()) / 1000));
    }
    function countdownText() {
        return state.countdownSeconds > 0 ? formatCountdown(state.countdownSeconds) : '同步下一期中…';
    }
    function nextDrawText() {
        const formatted = formatTime(state.nextDrawAt);
        return formatted === '--' ? '待数据源提供' : formatted;
    }
    function drawVerificationText(draw) {
        const label = draw?.sourceVerified === true ? '换算校验通过' : draw?.sourceVerified === false ? '换算结果异常' : '单流数据';
        return state.drawMeta?.stale ? label + '（缓存）' : label;
    }
    function formatCountdown(total) {
        const seconds = Math.max(0, Number(total) || 0);
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const rest = seconds % 60;
        return hours
            ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
            : `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
    }
    async function fetchJson(path, timeoutMs = 10000) {
        const controller = new AbortController();
        activeRequests.add(controller);
        const timer = window.setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(`${apiBase}${path}`, { cache: 'no-store', headers: { Accept: 'application/json' }, signal: controller.signal });
            if (!response.ok)
                throw new Error(`HTTP ${response.status}`);
            return await response.json();
        }
        finally {
            window.clearTimeout(timer);
            activeRequests.delete(controller);
        }
    }
    async function applySiteTheme() {
        if (window.NGAppShell)
            return;
        try {
            const home = await fetchJson('/public/home', 6000);
            const theme = home?.activeTheme;
            if (!theme)
                return;
            const root = document.documentElement;
            const assignColor = (property, value) => {
                if (value && window.CSS?.supports?.('color', String(value)))
                    root.style.setProperty(property, String(value));
            };
            assignColor('--primary', theme.primaryColor);
            assignColor('--primary-strong', theme.primaryColor);
            assignColor('--page-bg', theme.backgroundColor);
            assignColor('--card', theme.cardColor);
            assignColor('--panel', theme.cardColor);
            assignColor('--text', theme.textColor);
        }
        catch { }
    }
    function compareIssues(left, right) {
        const first = String(left || '');
        const second = String(right || '');
        if (!first || !second)
            return first.localeCompare(second);
        if (/^\d+$/.test(first) && /^\d+$/.test(second)) {
            try {
                const firstNumber = BigInt(first);
                const secondNumber = BigInt(second);
                return firstNumber === secondNumber ? 0 : firstNumber > secondNumber ? 1 : -1;
            }
            catch { }
        }
        return first.localeCompare(second, 'zh-CN', { numeric: true });
    }
    function wasIssueNotified(issue) {
        if (!issue || lastNotifiedIssue === issue)
            return true;
        try {
            const key = 'lottery-last-sound-issue';
            if (localStorage.getItem(key) === issue) {
                lastNotifiedIssue = issue;
                return true;
            }
        }
        catch { }
        return false;
    }
    function markIssueNotified(issue) {
        if (!issue)
            return;
        try {
            localStorage.setItem('lottery-last-sound-issue', issue);
        }
        catch { }
        lastNotifiedIssue = issue;
    }
    async function playIssueNotificationOnce(issue) {
        if (!state.soundEnabled || document.hidden || !issue)
            return;
        const notify = async () => {
            if (!state.soundEnabled || document.hidden || wasIssueNotified(issue))
                return false;
            const played = await playNotification();
            if (played) {
                markIssueNotified(issue);
                if (pendingNotificationIssue === issue)
                    pendingNotificationIssue = '';
            }
            else {
                pendingNotificationIssue = issue;
            }
            return played;
        };
        try {
            if (navigator.locks?.request)
                return await navigator.locks.request('lottery-issue-sound', notify);
            const leaseKey = 'lottery-sound-lease';
            const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            try {
                const current = JSON.parse(localStorage.getItem(leaseKey) || 'null');
                if (current?.issue === issue && Date.now() - Number(current.at || 0) < 3000)
                    return false;
                localStorage.setItem(leaseKey, JSON.stringify({ issue, token, at: Date.now() }));
                const claimed = JSON.parse(localStorage.getItem(leaseKey) || 'null');
                if (claimed?.token !== token)
                    return false;
                const played = await notify();
                const latest = JSON.parse(localStorage.getItem(leaseKey) || 'null');
                if (latest?.token === token)
                    localStorage.removeItem(leaseKey);
                return played;
            }
            catch {
                return await notify();
            }
        }
        catch {
            return await notify();
        }
    }
    async function refreshLive({ quiet = false, scheduled = false } = {}) {
        if (state.refreshing || !pageActive)
            return;
        state.refreshing = true;
        if (!quiet)
            render();
        else
            updateRefreshControls();
        const previousIssue = state.draws[0]?.issue || '';
        const previousError = state.error;
        let issueChanged = false;
        let refreshSucceeded = false;
        let incomingIssue = '';
        try {
            const payload = await fetchJson('/lottery/draws?limit=500', 30000);
            if (!pageActive)
                return;
            const incoming = Array.isArray(payload.data) ? payload.data : [];
            const candidateIssue = incoming[0]?.issue || '';
            if (previousIssue && candidateIssue && compareIssues(candidateIssue, previousIssue) < 0) {
                incomingIssue = previousIssue;
                state.error = '';
                state.loading = false;
                state.lastRefreshAt = Date.now();
                refreshSucceeded = true;
                return;
            }
            state.draws = incoming;
            state.drawMeta = payload.meta || null;
            setLiveClock(payload);
            state.error = '';
            state.loading = false;
            state.lastRefreshAt = Date.now();
            incomingIssue = candidateIssue;
            issueChanged = Boolean(incomingIssue && previousIssue && compareIssues(incomingIssue, previousIssue) > 0);
            refreshSucceeded = true;
            if (issueChanged && state.scratchEnabled) {
                state.scratchedIssue = '';
                state.scratchActive = true;
                state.scratchTrailIssue = incomingIssue;
                state.scratchTrail = [];
            }
            if (previousIssue && issueChanged) {
                void playIssueNotificationOnce(incomingIssue);
            }
        }
        catch (error) {
            if (!pageActive)
                return;
            state.error = state.draws.length ? '实时同步暂时中断，正在展示最近一次可用数据。' : '开奖数据暂时无法获取，请稍后重试。';
            state.loading = false;
        }
        finally {
            state.refreshing = false;
            if (!pageActive) {
                clearDrawSyncTimer();
            }
            else if (quiet && !issueChanged && previousError === state.error)
                updateLiveIndicators();
            else
                render();
            if (!pageActive)
                return;
            if (scheduled || drawSyncWaitingIssue)
                handleScheduledDrawResult(incomingIssue, refreshSucceeded);
            else if (refreshSucceeded)
                scheduleNextDrawSync();
        }
    }
    function clearDrawSyncTimer() {
        if (drawSyncTimer)
            window.clearTimeout(drawSyncTimer);
        drawSyncTimer = null;
    }
    function scheduleNextDrawSync() {
        clearDrawSyncTimer();
        if (document.hidden || !state.draws.length)
            return;
        const delay = Math.max(0, countdownDeadline - clockNow());
        drawSyncWaitingIssue = '';
        drawSyncRetryCount = 0;
        if (delay <= 500) {
            beginRealtimeDrawSync();
            return;
        }
        drawSyncTimer = window.setTimeout(beginRealtimeDrawSync, delay + 250);
    }
    function beginRealtimeDrawSync() {
        clearDrawSyncTimer();
        if (document.hidden || !state.draws.length)
            return;
        if (!drawSyncWaitingIssue) {
            drawSyncWaitingIssue = state.draws[0]?.issue || '';
            drawSyncRetryCount = 0;
        }
        if (state.refreshing) {
            drawSyncTimer = window.setTimeout(beginRealtimeDrawSync, 250);
            return;
        }
        refreshLive({ quiet: true, scheduled: true });
    }
    function handleScheduledDrawResult(incomingIssue, refreshSucceeded) {
        if (refreshSucceeded && incomingIssue && drawSyncWaitingIssue && incomingIssue !== drawSyncWaitingIssue) {
            drawSyncWaitingIssue = '';
            drawSyncRetryCount = 0;
            scheduleNextDrawSync();
            return;
        }
        drawSyncRetryCount += 1;
        const retryDelay = drawSyncRetryCount <= 20 ? 1000 : drawSyncRetryCount <= 40 ? 2000 : 5000;
        clearDrawSyncTimer();
        if (!document.hidden)
            drawSyncTimer = window.setTimeout(beginRealtimeDrawSync, retryDelay);
    }
    async function refreshAncillary() {
        if (!pageActive)
            return;
        if (ancillaryPromise)
            return ancillaryPromise;
        ancillaryPromise = loadAncillary().finally(() => { ancillaryPromise = null; });
        return ancillaryPromise;
    }
    async function loadAncillary() {
        const results = await Promise.allSettled([
            fetchJson('/lottery/statistics'),
            fetchJson('/lottery/dragons'),
        ]);
        if (!pageActive)
            return;
        let failures = 0;
        if (results[0].status === 'fulfilled') {
            state.omission = results[0].value.omission || {};
            state.today = results[0].value.today || {};
            state.ballOmission = results[0].value.balls || {};
            state.statsMeta = results[0].value.meta || null;
        }
        else
            failures += 1;
        if (results[1].status === 'fulfilled') {
            state.dragons = Array.isArray(results[1].value.data) ? results[1].value.data : [];
            state.dragonMeta = results[1].value.meta || null;
        }
        else
            failures += 1;
        state.ancillaryError = failures ? '部分统计模块暂时未能更新，稍后将自动重试。' : '';
        ancillaryLoadedAt = Date.now();
        render();
    }
    function observeAncillary() {
        ancillaryObserver?.disconnect();
        const request = () => {
            ancillaryWanted = true;
            if (Date.now() - ancillaryLoadedAt > 55000)
                void refreshAncillary();
        };
        if (state.route === 'missing' || state.route === 'dragon') {
            request();
            return;
        }
        const summary = app.querySelector('.summary-grid');
        if (!summary)
            return;
        if (!('IntersectionObserver' in window)) {
            request();
            return;
        }
        ancillaryObserver = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                ancillaryObserver.disconnect();
                request();
            }
        }, { rootMargin: '180px' });
        ancillaryObserver.observe(summary);
    }
    async function refreshAll() {
        if (state.manualRefreshing)
            return;
        state.manualRefreshing = true;
        try {
            await refreshLive();
            await refreshAncillary();
        }
        finally {
            state.manualRefreshing = false;
            render();
        }
    }
    function updateSourceBadge() {
        const stale = Boolean(state.drawMeta?.stale || state.statsMeta?.stale);
        const ok = state.draws.length > 0 && !state.error && !stale;
        const verification = state.drawMeta?.verification?.status;
        const label = state.loading || state.refreshing ? '数据同步中' : state.error ? (state.draws.length ? '显示最近数据' : '等待重连') : stale ? '显示最近数据' : ok && verification === 'verified' ? '双流已校验' : ok ? '数据正常' : '暂无开奖数据';
        sourceBadge.className = `source-badge${ok ? ' ok' : stale ? ' stale' : ''}`;
        if (sourceBadge.textContent.trim() !== label)
            sourceBadge.innerHTML = `<i aria-hidden="true"></i> ${label}`;
    }
    function updateRefreshControls() {
        const busy = state.refreshing || state.manualRefreshing;
        document.querySelectorAll('[data-action="refresh"]').forEach((button) => {
            button.disabled = busy;
            button.setAttribute('aria-busy', String(busy));
            if (button.classList.contains('lottery-refresh'))
                button.textContent = busy ? '更新中…' : '刷新数据';
        });
    }
    function updateLiveIndicators() {
        updateRefreshControls();
        updateSourceBadge();
        const countdown = document.getElementById('countdownValue');
        const nextDraw = document.getElementById('nextDrawValue');
        const syncState = document.getElementById('syncStateValue');
        const updatedTime = document.getElementById('updatedTimeValue');
        state.countdownSeconds = remainingCountdown();
        if (countdown)
            countdown.textContent = countdownText();
        if (nextDraw)
            nextDraw.textContent = nextDrawText();
        if (syncState)
            syncState.textContent = state.error ? '自动重连中' : drawVerificationText(state.draws[0]);
        if (updatedTime)
            updatedTime.textContent = formatTime(state.drawMeta?.fetchedAt);
    }
    function render() {
        updateSourceBadge();
        document.querySelectorAll('[data-route]').forEach((link) => {
            const selected = link.dataset.route === state.route;
            link.classList.toggle('active', selected);
            link.setAttribute('aria-selected', String(selected));
            if (selected)
                link.setAttribute('aria-current', 'page');
            else
                link.removeAttribute('aria-current');
        });
        const navigation = document.querySelector('.main-nav');
        const activeNavigation = navigation?.querySelector(`[data-route="${state.route}"]`);
        if (navigation && activeNavigation) {
            window.requestAnimationFrame(() => {
                const targetLeft = activeNavigation.offsetLeft - ((navigation.clientWidth - activeNavigation.offsetWidth) / 2);
                navigation.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
            });
        }
        if (state.loading && !state.draws.length)
            return;
        const views = {
            overview: renderOverview,
            robot: renderRobotPrediction,
            history: renderHistory,
            trend: renderTrend,
            missing: renderMissing,
            dragon: renderDragon,
        };
        disposeScratch?.();
        disposeScratch = null;
        app.innerHTML = views[state.route]();
        observeAncillary();
        if (state.route === 'trend')
            window.requestAnimationFrame(drawTrendCanvas);
        if (state.scratchActive)
            window.requestAnimationFrame(initScratchCard);
        if (state.route === 'robot' && state.selectedRobotIndex != null) {
            window.requestAnimationFrame(() => {
                positionRobotModal();
                window.requestAnimationFrame(drawRobotHistoryChart);
            });
        }
    }
    function pageHead(title, description, controls = '') {
        return `<div class="page-head lottery-page-heading"><div class="lottery-page-heading__copy"><h2 class="lottery-page-heading__title">${escapeHtml(title)}</h2><p class="lottery-page-heading__description">${escapeHtml(description)}</p></div>${controls ? `<div class="head-controls">${controls}</div>` : ''}</div>`;
    }
    function errorBanners() {
        return [state.error, state.ancillaryError]
            .filter(Boolean)
            .map((message) => `<div class="error-banner"><span>${escapeHtml(message)}</span><button class="button" data-action="refresh">立即重试</button></div>`)
            .join('');
    }
    function drawCard() {
        const draw = state.draws[0];
        if (!draw)
            return '<div class="panel empty-state">暂无可展示的开奖数据</div>';
        const balls = Array.isArray(draw.balls) && draw.balls.length === 3 ? draw.balls : ['--', '--', '--'];
        const tags = [draw.size, draw.parity, draw.shape, draw.extreme, draw.dragonTiger, draw.edge].filter(Boolean);
        const sourceTime = state.drawMeta?.fetchedAt;
        const concealed = state.scratchActive;
        const kenoNumbers = Array.isArray(draw.kenoNumbers) ? draw.kenoNumbers : [];
        const verificationText = drawVerificationText(draw);
        return `
      <section class="draw-card ${state.scratchActive ? 'scratch-active' : ''}" id="currentDraw">
        <div class="draw-top">
          <div class="draw-heading">本期开奖</div>
          <div class="draw-actions">
            <button class="button sound-toggle ${state.soundEnabled ? 'active' : ''}" data-action="sound" aria-pressed="${state.soundEnabled}" aria-label="提示音，当前${state.soundEnabled ? '已开启' : '已关闭'}">提示音</button>
            <button class="button scratch-toggle ${state.scratchEnabled ? 'active' : ''}" data-action="reveal" aria-pressed="${state.scratchEnabled}" aria-label="咪牌，当前${state.scratchEnabled ? '已开启' : '已关闭'}">咪牌</button>
          </div>
        </div>
        <div class="draw-issue">第 ${escapeHtml(draw.issue)} 期 <span class="status-pill">${concealed ? '待刮开' : '已开奖'}</span></div>
        <div class="draw-main">
          <div>
            <div class="draw-scratch-zone">
              <div class="number-expression" aria-label="${concealed ? '开奖号码已被涂层覆盖' : `开奖号码 ${balls.join(' 加 ')} 等于 ${draw.sum}`}">
                <span class="draw-ball ball-a">${escapeHtml(balls[0])}</span><span class="operator">+</span>
                <span class="draw-ball ball-b">${escapeHtml(balls[1])}</span><span class="operator">+</span>
                <span class="draw-ball ball-c">${escapeHtml(balls[2])}</span><span class="operator">=</span>
                <span class="sum-ball">${escapeHtml(String(draw.sum).padStart(2, '0'))}</span>
              </div>
              ${concealed ? '<canvas id="scratchCanvas" class="scratch-canvas" aria-label="刮奖涂层，按住并滑动可刮开"></canvas>' : ''}
            </div>
            <div class="result-strip"><strong class="result-main">${concealed ? '—' : escapeHtml(draw.combination)}</strong><span class="countdown">倒计时：<strong id="countdownValue">${countdownText()}</strong></span></div>
            <div class="tags">${tags.map((tag) => `<span class="tag">${concealed ? '—' : escapeHtml(tag)}</span>`).join('')}</div>
            ${kenoNumbers.length ? `<div class="keno-trace"><div><strong>原始 Keno 20 球</strong><span>${concealed ? '咪牌结束后显示' : escapeHtml(verificationText)}</span></div>${concealed ? '<div class="keno-concealed">原始号码已隐藏</div>' : `<div class="keno-number-list">${kenoNumbers.map((number) => `<i>${number}</i>`).join('')}</div>`}</div>` : ''}
          </div>
          <div class="meta-grid">
            <div class="meta-box"><span>开奖时间</span><strong>${escapeHtml(`${draw.date} ${draw.time}`)}</strong></div>
            <div class="meta-box"><span>双流校验</span><strong id="syncStateValue">${state.error ? '自动重连中' : escapeHtml(verificationText)}</strong></div>
            <div class="meta-box"><span>下期开奖</span><strong id="nextDrawValue">${nextDrawText()}</strong></div>
            <div class="meta-box"><span>更新时间</span><strong id="updatedTimeValue">${formatTime(sourceTime)}</strong></div>
          </div>
        </div>
      </section>`;
    }
    function initScratchCard() {
        disposeScratch?.();
        disposeScratch = null;
        const canvas = document.getElementById('scratchCanvas');
        const zone = canvas?.closest('.draw-scratch-zone');
        if (!canvas || !zone)
            return;
        const bounds = zone.getBoundingClientRect();
        const width = Math.max(1, bounds.width);
        const height = Math.max(90, bounds.height);
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context)
            return;
        context.scale(ratio, ratio);
        const currentIssue = state.draws[0]?.issue || '';
        if (state.scratchTrailIssue !== currentIssue) {
            state.scratchTrailIssue = currentIssue;
            state.scratchTrail = [];
        }
        const coating = context.createLinearGradient(0, 0, width, height);
        coating.addColorStop(0, '#9ca5b1');
        coating.addColorStop(.28, '#e5e9ee');
        coating.addColorStop(.52, '#aab2bc');
        coating.addColorStop(.74, '#f0f2f5');
        coating.addColorStop(1, '#929ba7');
        context.fillStyle = coating;
        context.fillRect(0, 0, width, height);
        context.strokeStyle = 'rgba(255,255,255,.25)';
        context.lineWidth = 1;
        for (let x = -height; x < width; x += 18) {
            context.beginPath();
            context.moveTo(x, 0);
            context.lineTo(x + height, height);
            context.stroke();
        }
        context.fillStyle = 'rgba(48,56,68,.86)';
        context.textAlign = 'center';
        context.font = '900 20px system-ui';
        context.fillText('南宫集团', width / 2, height / 2 - 5);
        context.font = '600 12px system-ui';
        context.fillStyle = 'rgba(48,56,68,.66)';
        context.fillText('相信品牌的力量', width / 2, height / 2 + 22);
        let scratching = false;
        let lastPoint = null;
        const scratchPoint = (point, previousPoint = null, withFlecks = true) => {
            const x = point.x * width;
            const y = point.y * height;
            const pressure = point.pressure > 0 ? point.pressure : .5;
            const strokeWidth = 22 + pressure * 18;
            context.save();
            context.globalCompositeOperation = 'destination-out';
            context.globalAlpha = 1;
            context.strokeStyle = '#000';
            context.fillStyle = '#000';
            context.lineCap = 'round';
            context.lineJoin = 'round';
            context.lineWidth = strokeWidth;
            context.beginPath();
            if (previousPoint) {
                context.moveTo(previousPoint.x * width, previousPoint.y * height);
                context.lineTo(x, y);
                context.stroke();
            }
            else {
                context.arc(x, y, strokeWidth / 2, 0, Math.PI * 2);
                context.fill();
            }
            if (withFlecks) {
                for (let index = 0; index < 5; index += 1) {
                    const angle = Math.random() * Math.PI * 2;
                    const distance = strokeWidth * (.25 + Math.random() * .38);
                    const fleckSize = 1.5 + Math.random() * 3.5;
                    context.globalAlpha = .55 + Math.random() * .4;
                    context.beginPath();
                    context.arc(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance, fleckSize, 0, Math.PI * 2);
                    context.fill();
                }
            }
            context.restore();
            return point;
        };
        let replayPoint = null;
        state.scratchTrail.forEach((point) => {
            if (point.start)
                replayPoint = null;
            replayPoint = scratchPoint(point, replayPoint, false);
        });
        const erase = (event, start = false, canvasBounds = canvas.getBoundingClientRect()) => {
            const point = {
                x: Math.max(0, Math.min(1, (event.clientX - canvasBounds.left) / Math.max(1, canvasBounds.width))),
                y: Math.max(0, Math.min(1, (event.clientY - canvasBounds.top) / Math.max(1, canvasBounds.height))),
                pressure: event.pressure > 0 ? event.pressure : .5,
                start,
            };
            state.scratchTrail.push(point);
            if (state.scratchTrail.length > 4000)
                state.scratchTrail.splice(0, state.scratchTrail.length - 4000);
            lastPoint = scratchPoint(point, start ? null : lastPoint, true);
        };
        let completionCheckTimer = 0;
        let revealTimer = 0;
        const finishScratch = () => {
            if (!state.scratchActive || canvas.classList.contains('is-cleared'))
                return;
            window.clearTimeout(completionCheckTimer);
            canvas.classList.add('is-cleared');
            revealTimer = window.setTimeout(() => {
                if (!canvas.isConnected || !pageActive || state.draws[0]?.issue !== currentIssue || !state.scratchActive)
                    return;
                state.scratchedIssue = currentIssue;
                state.scratchActive = false;
                state.scratchTrail = [];
                render();
            }, 260);
        };
        const checkScratchCompletion = () => {
            if (completionCheckTimer || !state.scratchActive || canvas.classList.contains('is-cleared'))
                return;
            completionCheckTimer = window.setTimeout(() => {
                completionCheckTimer = 0;
                if (!canvas.isConnected || !state.scratchActive || canvas.classList.contains('is-cleared'))
                    return;
                if (scratchedRatio(context, width, height) >= scratchRevealRatio)
                    finishScratch();
            }, 100);
        };
        disposeScratch = () => {
            scratching = false;
            window.clearTimeout(completionCheckTimer);
            window.clearTimeout(revealTimer);
        };
        canvas.onpointerdown = (event) => {
            scratching = true;
            lastPoint = null;
            canvas.setPointerCapture(event.pointerId);
            erase(event, true);
            checkScratchCompletion();
        };
        canvas.onpointermove = (event) => {
            if (!scratching)
                return;
            const coalescedEvents = event.getCoalescedEvents?.();
            const samples = coalescedEvents?.length ? coalescedEvents : [event];
            const canvasBounds = canvas.getBoundingClientRect();
            samples.forEach((sample) => erase(sample, false, canvasBounds));
            checkScratchCompletion();
        };
        canvas.onpointerup = () => {
            scratching = false;
            lastPoint = null;
            window.clearTimeout(completionCheckTimer);
            completionCheckTimer = 0;
            if (scratchedRatio(context, width, height) >= scratchRevealRatio)
                finishScratch();
        };
        canvas.onpointercancel = () => { scratching = false; lastPoint = null; };
    }
    function scratchedRatio(context, width, height) {
        const pixels = context.getImageData(0, 0, width * Math.min(2, window.devicePixelRatio || 1), height * Math.min(2, window.devicePixelRatio || 1)).data;
        let transparent = 0;
        let sampled = 0;
        for (let index = 3; index < pixels.length; index += 4) {
            sampled += 1;
            if (pixels[index] < 24)
                transparent += 1;
        }
        return sampled ? transparent / sampled : 0;
    }
    function summaryCards() {
        const values = state.draws.map((draw) => Number(draw.sum)).filter(Number.isFinite);
        const average = values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1) : '--';
        const todayCount = Number(state.today['大'] || 0) + Number(state.today['小'] || 0);
        const maxOmission = numberKeys.reduce((best, key) => Number(state.omission[key] || 0) > best.value ? { key, value: Number(state.omission[key]) } : best, { key: '--', value: 0 });
        const ongoing = state.dragons.filter((item) => item.status === '进行中').length;
        return `<div class="summary-grid">
      <article class="stat-card"><span>已载入历史</span><strong>${state.draws.length} 期</strong><small>当前最多展示 500 期</small></article>
      <article class="stat-card"><span>今日已开</span><strong>${todayCount || '--'} 期</strong><small>今日开奖统计</small></article>
      <article class="stat-card"><span>近期开奖均值</span><strong>${average}</strong><small>基于当前载入样本</small></article>
      <article class="stat-card"><span>最大遗漏 / 进行中长龙</span><strong>${escapeHtml(maxOmission.key)} · ${maxOmission.value}期</strong><small>${ongoing} 条长龙正在延续</small></article>
    </div>`;
    }
    function dataEnginePanel() {
        const latest = state.draws[0] || {};
        const rawReady = Array.isArray(latest.kenoNumbers) && latest.kenoNumbers.length === 20;
        const verified = latest.sourceVerified === true;
        const statsFallback = Boolean(state.statsMeta?.fallback);
        const dragonFallback = Boolean(state.dragonMeta?.fallback);
        return `<section class="engine-panel" aria-label="开奖数据引擎状态">
      <article><span>原始数据流</span><strong>${rawReady ? 'Keno 20球完整' : '等待原始数据'}</strong><small>${rawReady ? '可追溯当期换算过程' : '保留PC28开奖结果'}</small></article>
      <article><span>PC28 换算</span><strong>${verified ? '双流校验通过' : latest.sourceVerified === false ? '发现数据差异' : '单流运行'}</strong><small>${verified ? '三球与原始Keno一致' : '系统将持续自动校验'}</small></article>
      <article><span>统计引擎</span><strong>${statsFallback || dragonFallback ? '本地计算已接管' : '实时数据正常'}</strong><small>${statsFallback || dragonFallback ? '外部模块异常时仍可继续统计' : '遗漏、ABC球与长龙正常'}</small></article>
    </section>`;
    }
    function renderOverview() {
        const busy = state.refreshing || state.manualRefreshing;
        return `${pageHead('加拿大开奖中心', '最新开奖 · 历史走势 · 数据统计', `<button class="button lottery-refresh" data-action="refresh" aria-label="刷新开奖数据" aria-busy="${busy}"${busy ? ' disabled' : ''}>${busy ? '更新中…' : '刷新数据'}</button>`)}
      ${errorBanners()}${drawCard()}${dataEnginePanel()}${summaryCards()}
      ${renderTablePanel('最近 8 期开奖', state.draws.slice(0, 8))}`;
    }
    function issueSeed(issue) {
        let value = 2166136261;
        for (const character of String(issue || '0')) {
            value ^= character.charCodeAt(0);
            value = Math.imul(value, 16777619);
        }
        return value >>> 0;
    }
    function robotSeed(categoryIndex, robotIndex, issue) {
        let value = ((categoryIndex + 1) * 1000003 + (robotIndex + 1) * 7919 + issueSeed(issue) * 37) >>> 0;
        value ^= value << 13;
        value ^= value >>> 17;
        value ^= value << 5;
        return value >>> 0;
    }
    function nextIssue(issue) {
        const value = String(issue || '').trim();
        if (!/^\d+$/.test(value))
            return '下一期';
        try {
            return String(BigInt(value) + 1n);
        }
        catch {
            return '下一期';
        }
    }
    function predictionForSeed(category, seed) {
        let picks = [];
        if (category.mode === 'kill') {
            picks = [category.values[seed % category.values.length]];
            return { display: `排除：${picks[0]}`, picks };
        }
        else if (category.mode === 'double') {
            const first = seed % category.values.length;
            const second = (first + 1 + ((seed >>> 3) % (category.values.length - 1))) % category.values.length;
            picks = [category.values[first], category.values[second]];
        }
        else if (category.mode === 'sum-four') {
            const step = [3, 5, 9, 11][(seed >>> 4) % 4];
            const first = seed % category.values.length;
            picks = Array.from({ length: 4 }, (_, offset) => category.values[(first + offset * step) % category.values.length]);
        }
        else {
            picks = [['大', '小'][seed % 2], ['单', '双'][(seed >>> 1) % 2]];
        }
        return { display: picks.join(' · '), picks };
    }
    function robotHistory(category, categoryIndex, robotIndex) {
        return state.draws.slice(0, 500).map((draw) => {
            const seed = robotSeed(categoryIndex, robotIndex, draw.issue);
            const prediction = predictionForSeed(category, seed);
            const sum = Number(draw.sum);
            const sumResult = Number.isFinite(sum) ? String(sum).padStart(2, '0') : '--';
            const combination = String(draw.combination || `${draw.size || ''}${draw.parity || ''}` || '--');
            const hit = category.mode === 'kill'
                ? combination !== prediction.picks[0]
                : category.mode === 'size-parity'
                    ? combination === prediction.picks.join('')
                    : category.mode === 'sum-four'
                        ? prediction.picks.includes(sumResult)
                        : prediction.picks.includes(combination);
            return {
                issue: String(draw.issue || '--'),
                prediction: prediction.display,
                balls: Array.isArray(draw.balls) ? draw.balls.slice(0, 3) : [],
                sum: Number.isFinite(sum) ? sum : '--',
                combination,
                hit,
            };
        });
    }
    function robotProfile(category, categoryIndex, robotIndex) {
        const predictionIssue = nextIssue(state.draws[0]?.issue);
        const seed = robotSeed(categoryIndex, robotIndex, predictionIssue);
        const prefix = robotNamePrefixes[robotIndex % robotNamePrefixes.length];
        const suffix = robotNameSuffixes[Math.floor(robotIndex / robotNamePrefixes.length) % robotNameSuffixes.length];
        const name = `${prefix}${suffix}`;
        const prediction = predictionForSeed(category, seed);
        const fullHistory = robotHistory(category, categoryIndex, robotIndex);
        const history = fullHistory.slice(0, 10);
        const hits = fullHistory.filter((row) => row.hit).length;
        const recentHits = history.filter((row) => row.hit).length;
        const streak = fullHistory.findIndex((row) => !row.hit);
        const chronological = [...fullHistory].reverse();
        const bucketSize = Math.max(1, Math.ceil(chronological.length / 10));
        let runningHits = 0;
        const trendValues = [];
        chronological.forEach((row, index) => {
            if (row.hit)
                runningHits += 1;
            if ((index + 1) % bucketSize === 0 || index === chronological.length - 1) {
                trendValues.push(Math.round((runningHits / (index + 1)) * 1000) / 10);
            }
        });
        return {
            name,
            robotIndex,
            prediction: prediction.display,
            initial: name.slice(-1),
            hue: seed % 360,
            activeMinutes: seed % 18,
            hits,
            recentHits,
            sampleSize: fullHistory.length,
            accuracy: fullHistory.length ? Math.round((hits / fullHistory.length) * 1000) / 10 : 0,
            streak: streak === -1 ? fullHistory.length : streak,
            trendValues,
            history,
        };
    }
    function renderRobotModal(category, profile) {
        return `<div class="robot-modal-layer">
      <button class="robot-modal-backdrop" type="button" data-action="robot-close" aria-label="关闭预测详情"></button>
      <section class="robot-modal" role="dialog" aria-modal="true" aria-labelledby="robotModalTitle">
        <header class="robot-modal-head">
          <div class="robot-avatar" style="--robot-hue:${profile.hue}">${escapeHtml(profile.initial)}<i></i></div>
          <div><div><strong id="robotModalTitle">${escapeHtml(profile.name)}</strong><span>预测员</span></div><small>${escapeHtml(category.name)} · 当前排名 #${profile.rank} · 近 ${profile.sampleSize} 期统计</small></div>
          <button type="button" class="robot-modal-close" data-action="robot-close" aria-label="关闭"></button>
        </header>
        <div class="robot-modal-body">
          <div class="robot-modal-stats"><span>当前预测<strong>${escapeHtml(profile.prediction)}</strong></span><span>近 ${profile.sampleSize} 期准确率<strong>${profile.accuracy}%</strong></span><span>近 ${profile.sampleSize} 期命中<strong>${profile.hits}/${profile.sampleSize}</strong></span></div>
          <section class="robot-history-chart"><div><strong>近 ${profile.sampleSize} 期预测走势</strong><span>累计准确率</span></div><canvas id="robotHistoryChart" data-values="${profile.trendValues.join(',')}" data-sample-size="${profile.sampleSize}" aria-label="${escapeHtml(profile.name)}近${profile.sampleSize}期预测准确率走势图"></canvas></section>
          ${category.mode === 'kill' ? '<p class="robot-rule-note"><strong>杀组合规则：</strong>预测项代表要排除的组合，实际开奖不是该组合即为“杀中”。</p>' : ''}
          <section class="robot-history-table"><div><strong>近 10 期真实预测结果</strong><span>由近到远</span></div><div class="table-wrap" tabindex="0" aria-label="近十期预测结果，可横向滚动"><table><thead><tr><th>期号</th><th>预测</th><th>开奖结果</th><th>状态</th></tr></thead><tbody>${profile.history.map((row) => `<tr><td>${escapeHtml(row.issue)}</td><td><strong>${escapeHtml(row.prediction)}</strong></td><td><div class="robot-draw-result"><span class="mini-balls">${row.balls.map((ball) => `<i class="mini-ball">${escapeHtml(ball)}</i>`).join('<b>+</b>')}</span><small>和值 ${escapeHtml(row.sum)} · ${escapeHtml(row.combination)}</small></div></td><td>${row.hit ? `<span class="status-pill">${category.mode === 'kill' ? '杀中' : '命中'}</span>` : `<span class="robot-miss">${category.mode === 'kill' ? '未杀中' : '未中'}</span>`}</td></tr>`).join('')}</tbody></table></div></section>
        </div>
      </section>
    </div>`;
    }
    function drawRobotHistoryChart() {
        const canvas = document.getElementById('robotHistoryChart');
        if (!canvas)
            return;
        const values = String(canvas.dataset.values || '').split(',').map(Number).filter(Number.isFinite);
        if (!values.length)
            return;
        const sampleSize = Math.max(values.length, Number(canvas.dataset.sampleSize) || values.length);
        const bounds = canvas.getBoundingClientRect();
        const width = Math.max(280, bounds.width);
        const height = 190;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        const context = canvas.getContext('2d');
        context.scale(ratio, ratio);
        context.clearRect(0, 0, width, height);
        const padding = { left: 34, right: 16, top: 16, bottom: 28 };
        const chartWidth = width - padding.left - padding.right;
        const chartHeight = height - padding.top - padding.bottom;
        context.font = '10px system-ui';
        context.textAlign = 'right';
        [0, 50, 100].forEach((value) => {
            const y = padding.top + chartHeight - (value / 100) * chartHeight;
            context.beginPath();
            context.moveTo(padding.left, y);
            context.lineTo(width - padding.right, y);
            context.strokeStyle = 'rgba(47,123,255,.12)';
            context.lineWidth = 1;
            context.stroke();
            context.fillStyle = '#667085';
            context.fillText(`${value}%`, padding.left - 6, y + 3);
        });
        const points = values.map((value, index) => ({
            x: padding.left + (index / Math.max(1, values.length - 1)) * chartWidth,
            y: padding.top + chartHeight - (value / 100) * chartHeight,
        }));
        const gradient = context.createLinearGradient(0, padding.top, 0, padding.top + chartHeight);
        gradient.addColorStop(0, 'rgba(47,107,255,.24)');
        gradient.addColorStop(1, 'rgba(47,107,255,.02)');
        context.beginPath();
        context.moveTo(points[0].x, padding.top + chartHeight);
        points.forEach((point) => context.lineTo(point.x, point.y));
        context.lineTo(points[points.length - 1].x, padding.top + chartHeight);
        context.closePath();
        context.fillStyle = gradient;
        context.fill();
        context.beginPath();
        points.forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
        context.strokeStyle = '#2f6bff';
        context.lineWidth = 2.5;
        context.stroke();
        points.forEach((point, index) => {
            context.beginPath();
            context.arc(point.x, point.y, 3, 0, Math.PI * 2);
            context.fillStyle = '#fff';
            context.fill();
            context.strokeStyle = '#2f6bff';
            context.lineWidth = 2;
            context.stroke();
            context.fillStyle = '#667085';
            context.textAlign = 'center';
            context.fillText(String(Math.round(((index + 1) / values.length) * sampleSize)), point.x, height - 9);
        });
    }
    function positionRobotModal() {
        const layer = document.querySelector('.robot-modal-layer');
        if (!layer)
            return;
        try {
            const embedded = Boolean(window.frameElement);
            const hostWindow = embedded ? window.parent : window;
            const frameTop = embedded ? window.frameElement.getBoundingClientRect().top : -window.scrollY;
            layer.style.top = `${Math.max(8, -frameTop + 12)}px`;
            layer.style.height = `${Math.max(480, hostWindow.innerHeight - 24)}px`;
        }
        catch {
            layer.style.top = `${window.scrollY + 12}px`;
            layer.style.height = `${Math.max(480, window.innerHeight - 24)}px`;
        }
    }
    function renderRobotPrediction() {
        const categoryIndex = Math.max(0, robotCategories.findIndex((item) => item.key === state.robotCategory));
        const category = robotCategories[categoryIndex];
        const pageCount = Math.max(1, Math.ceil(category.count / state.robotPageSize));
        state.robotPage = Math.min(state.robotPage, pageCount);
        const start = (state.robotPage - 1) * state.robotPageSize;
        const end = Math.min(category.count, start + state.robotPageSize);
        const sortedProfiles = Array.from({ length: category.count }, (_, index) => robotProfile(category, categoryIndex, index))
            .sort((left, right) => right.accuracy - left.accuracy || right.streak - left.streak || left.robotIndex - right.robotIndex)
            .map((profile, index) => ({ ...profile, rank: index + 1 }));
        const profiles = sortedProfiles.slice(start, end);
        const currentIssue = state.draws[0]?.issue;
        const upcomingIssue = nextIssue(currentIssue);
        const selectedProfile = state.selectedRobotIndex == null ? null : sortedProfiles.find((profile) => profile.robotIndex === state.selectedRobotIndex);
        return `<section class="robot-prediction-page">
      <div class="robot-lab-head">
        <div><div class="robot-lab-title"><strong>预测广场</strong><span>热门预测</span></div><p>4 个预测项目，根据近 500 期真实开奖准确率实时排序。</p></div>
        <div class="robot-lab-stats"><span><b>${robotCategories.length}</b> 个项目</span><span><b>近 ${state.draws.length} 期</b> 真实开奖排序</span><span><b>${escapeHtml(upcomingIssue)}</b> 预测期号</span></div>
      </div>
      <div class="robot-category-tabs ng-category-rail">
        <div class="robot-category-track ng-category-track" role="tablist" aria-label="预测分类">
          ${robotCategories.map((item) => `<button type="button" role="tab" aria-selected="${item.key === category.key}" class="robot-category-tab ng-category-item${item.key === category.key ? ' active' : ''}" data-robot-category="${item.key}"><strong>${item.shortName}</strong></button>`).join('')}
        </div>
      </div>
      <div class="robot-section-head"><div><strong>${category.name}</strong><span>第 ${state.robotPage}/${pageCount} 页</span></div><small>按准确率从高到低 · 每页 10 个预测员</small></div>
      <div class="robot-grid">
        ${profiles.map((profile) => `<button type="button" class="robot-card" data-robot-index="${profile.robotIndex}" aria-label="查看${escapeHtml(profile.name)}近10期预测结果">
          <div class="robot-avatar" style="--robot-hue:${profile.hue}">${escapeHtml(profile.initial)}<i></i></div>
          <div class="robot-identity"><strong>${escapeHtml(profile.name)}</strong><span>${profile.activeMinutes ? `${profile.activeMinutes} 分钟前活跃` : '刚刚活跃'}</span></div>
          <div class="robot-pick"><span>本期预测</span><strong>${escapeHtml(profile.prediction)}</strong></div>
          <div class="robot-record"><span>排名 <b>#${profile.rank}</b></span><span>准确率 <b>${profile.accuracy}%</b></span><span>近 ${profile.sampleSize} 期 <b>${profile.hits}/${profile.sampleSize}</b></span></div>
        </button>`).join('')}
      </div>
      <div class="robot-pagination">
        <button class="button" data-action="robot-prev" ${state.robotPage <= 1 ? 'disabled' : ''}>上一页</button>
        <span>第 ${state.robotPage} / ${pageCount} 页</span>
        <button class="button primary" data-action="robot-next" ${state.robotPage >= pageCount ? 'disabled' : ''}>下一页</button>
      </div>
    </section>${selectedProfile ? renderRobotModal(category, selectedProfile) : ''}`;
    }
    function renderTablePanel(title, rows) {
        return `<section class="panel recent-draw-panel"><div class="panel-head"><h2>${escapeHtml(title)}</h2></div>${drawRecentTable(rows)}</section>`;
    }
    function drawRecentTable(rows) {
        if (!rows.length)
            return '<div class="empty-state">没有符合条件的开奖记录</div>';
        return `<div class="table-wrap" tabindex="0" aria-label="最近 8 期开奖表"><table><thead><tr><th>期号</th><th>号码</th><th>和值</th><th>组合</th></tr></thead><tbody>${rows.map((draw) => `<tr>
      <td><strong>${escapeHtml(draw.issue)}</strong></td>
      <td><span class="mini-balls">${(draw.balls || []).map((ball) => `<i class="mini-ball">${escapeHtml(ball)}</i>`).join('<b>+</b>')}</span></td>
      <td><span class="result-chip">${escapeHtml(draw.sum)}</span></td><td>${escapeHtml(draw.combination)}</td>
    </tr>`).join('')}</tbody></table></div>`;
    }
    function drawTable(rows, history = false) {
        if (!rows.length)
            return '<div class="empty-state">没有符合条件的开奖记录</div>';
        return `<div class="table-wrap" tabindex="0" aria-label="开奖记录表，可横向滚动"><table><thead><tr>
      <th>期号</th>${history ? '<th>日期</th>' : ''}<th>号码</th><th>和值</th><th>组合</th><th>形态</th><th>龙虎</th><th>边数</th><th>开奖时间</th>
    </tr></thead><tbody>${rows.map((draw) => `<tr>
      <td><strong>${escapeHtml(draw.issue)}</strong></td>${history ? `<td>${escapeHtml(draw.date)}</td>` : ''}
      <td><span class="mini-balls">${(draw.balls || []).map((ball) => `<i class="mini-ball">${escapeHtml(ball)}</i>`).join('<b>+</b>')}</span></td>
      <td><span class="result-chip">${escapeHtml(draw.sum)}</span></td><td>${escapeHtml(draw.combination)}</td><td>${escapeHtml(draw.shape)}</td>
      <td>${escapeHtml(draw.dragonTiger || '--')}</td><td>${escapeHtml(draw.edge || '--')}</td><td>${escapeHtml(draw.time)}</td>
    </tr>`).join('')}</tbody></table></div>`;
    }
    function filteredHistory() {
        const filters = state.historyFilters;
        return state.draws.filter((draw) => {
            if (filters.issue && !String(draw.issue).includes(filters.issue.trim()))
                return false;
            if (filters.dateFrom && draw.date < filters.dateFrom)
                return false;
            if (filters.dateTo && draw.date > filters.dateTo)
                return false;
            if (filters.min !== '' && Number(draw.sum) < Number(filters.min))
                return false;
            if (filters.max !== '' && Number(draw.sum) > Number(filters.max))
                return false;
            if (filters.combination && draw.combination !== filters.combination)
                return false;
            if (filters.shape && draw.shape !== filters.shape)
                return false;
            return true;
        });
    }
    function renderHistory() {
        const filtered = filteredHistory();
        const pageCount = Math.max(1, Math.ceil(filtered.length / state.pageSize));
        state.historyPage = Math.min(state.historyPage, pageCount);
        const pageRows = filtered.slice((state.historyPage - 1) * state.pageSize, state.historyPage * state.pageSize);
        const f = state.historyFilters;
        const advancedActive = f.max !== '' || f.combination !== '' || f.shape !== '';
        const showAdvanced = state.historyMoreOpen === null ? advancedActive : state.historyMoreOpen;
        return `${pageHead('历史开奖', '按期号、日期、和值、组合和形态筛选当前已载入记录。', `<button class="button primary" data-action="export">导出筛选结果</button>`)}
      ${errorBanners()}
      <section class="panel"><div class="panel-head"><h2>筛选条件</h2><button class="button" data-action="reset-filters">重置</button></div><div class="panel-body"><div class="filters">
        ${filterInput('issue', '期号', 'text', f.issue, '输入完整或部分期号')}
        ${filterInput('dateFrom', '开始日期', 'date', f.dateFrom)}
        ${filterInput('dateTo', '结束日期', 'date', f.dateTo)}
        ${filterInput('min', '最小和值', 'number', f.min, '0', '0', '27')}
      </div><details class="history-more-filters" ${showAdvanced ? 'open' : ''}><summary>更多筛选${advancedActive ? '<span>已启用</span>' : ''}</summary><div class="filters">
        ${filterInput('max', '最大和值', 'number', f.max, '27', '0', '27')}
        ${filterSelect('combination', '四组合', f.combination, combinationKeys)}
        ${filterSelect('shape', '形态', f.shape, ['对子', '顺子', '豹子', '杂六'])}
      </div></details></div></section>
      <section class="panel"><div class="panel-head"><h2>开奖记录</h2><span>共 ${filtered.length} 条 · 第 ${state.historyPage}/${pageCount} 页</span></div>${drawTable(pageRows, true)}
        <div class="pagination"><button class="button" data-action="history-prev" ${state.historyPage <= 1 ? 'disabled' : ''}>上一页</button><button class="button" data-action="history-next" ${state.historyPage >= pageCount ? 'disabled' : ''}>下一页</button></div>
      </section>`;
    }
    function filterInput(key, label, type, value, placeholder = '', min = '', max = '') {
        return `<div class="field"><label for="filter-${key}">${label}</label><input id="filter-${key}" type="${type}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" ${min !== '' ? `min="${min}"` : ''} ${max !== '' ? `max="${max}"` : ''} data-filter="${key}" /></div>`;
    }
    function filterSelect(key, label, value, options) {
        return `<div class="field"><label for="filter-${key}">${label}</label><select id="filter-${key}" data-filter="${key}"><option value="">全部</option>${options.map((option) => `<option value="${escapeHtml(option)}" ${value === option ? 'selected' : ''}>${escapeHtml(option)}</option>`).join('')}</select></div>`;
    }
    function renderTrend() {
        const periodButtons = [20, 30, 50, 100].map((period) => `<button class="period-button ${state.trendPeriod === period ? 'active' : ''}" data-period="${period}">${period}期</button>`).join('');
        const sample = state.draws.slice(0, state.trendPeriod);
        return `${pageHead('开奖走势', '和值折线、大小单双、四组合及特殊形态分布。', periodButtons)}${errorBanners()}
      <section class="panel"><div class="panel-head"><h2>和值走势 · 最近 ${sample.length} 期</h2><span>拖动页面宽度时图表自动适配</span></div><div class="chart-shell"><canvas id="trendCanvas" aria-label="和值走势图"></canvas></div></section>
      <div class="distribution-grid">
        ${distributionPanel('组合分布', combinationKeys, sample, (draw) => draw.combination)}
        ${distributionPanel('形态分布', ['杂六', '对子', '顺子', '豹子'], sample, (draw) => draw.shape)}
      </div>`;
    }
    function distributionPanel(title, keys, sample, selector) {
        const values = keys.map((key) => ({ key, count: sample.filter((item) => selector(item) === key).length }));
        const max = Math.max(1, ...values.map((item) => item.count));
        return `<section class="panel"><div class="panel-head"><h2>${title}</h2><span>${sample.length} 期样本</span></div><div class="panel-body bar-list">${values.map((item) => `<div class="bar-row"><strong>${item.key}</strong><span class="bar-track"><i style="--bar-width:${(item.count / max) * 100}%"></i></span><b>${item.count}</b></div>`).join('')}</div></section>`;
    }
    function drawTrendCanvas() {
        const canvas = document.getElementById('trendCanvas');
        if (!canvas)
            return;
        const draws = state.draws.slice(0, state.trendPeriod).reverse();
        const bounds = canvas.getBoundingClientRect();
        const width = Math.max(320, bounds.width);
        const height = 330;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        const context = canvas.getContext('2d');
        context.scale(ratio, ratio);
        context.clearRect(0, 0, width, height);
        const padding = { left: 42, right: 18, top: 22, bottom: 38 };
        const chartWidth = width - padding.left - padding.right;
        const chartHeight = height - padding.top - padding.bottom;
        context.font = '11px system-ui';
        context.textAlign = 'right';
        context.fillStyle = '#607391';
        context.strokeStyle = 'rgba(47,123,255,.12)';
        context.lineWidth = 1;
        for (let value = 0; value <= 30; value += 5) {
            const y = padding.top + chartHeight - (value / 30) * chartHeight;
            context.beginPath();
            context.moveTo(padding.left, y);
            context.lineTo(width - padding.right, y);
            context.stroke();
            context.fillText(String(value), padding.left - 8, y + 4);
        }
        if (draws.length < 2)
            return;
        const point = (draw, index) => ({
            x: padding.left + (index / (draws.length - 1)) * chartWidth,
            y: padding.top + chartHeight - (Number(draw.sum) / 30) * chartHeight,
        });
        const points = draws.map(point);
        const gradient = context.createLinearGradient(0, padding.top, 0, padding.top + chartHeight);
        gradient.addColorStop(0, 'rgba(47,123,255,.24)');
        gradient.addColorStop(1, 'rgba(47,123,255,.01)');
        context.beginPath();
        context.moveTo(points[0].x, padding.top + chartHeight);
        points.forEach((item) => context.lineTo(item.x, item.y));
        context.lineTo(points[points.length - 1].x, padding.top + chartHeight);
        context.closePath();
        context.fillStyle = gradient;
        context.fill();
        context.beginPath();
        points.forEach((item, index) => index ? context.lineTo(item.x, item.y) : context.moveTo(item.x, item.y));
        context.strokeStyle = '#2f7bff';
        context.lineWidth = 2.5;
        context.stroke();
        points.forEach((item, index) => {
            context.beginPath();
            context.arc(item.x, item.y, 3, 0, Math.PI * 2);
            context.fillStyle = '#fff';
            context.fill();
            context.strokeStyle = '#2f7bff';
            context.lineWidth = 2;
            context.stroke();
            const step = Math.max(1, Math.ceil(draws.length / 9));
            if (index % step === 0 || index === draws.length - 1) {
                context.save();
                context.translate(item.x, height - 15);
                context.rotate(-0.42);
                context.fillStyle = '#607391';
                context.textAlign = 'right';
                context.fillText(String(draws[index].issue).slice(-4), 0, 0);
                context.restore();
            }
        });
    }
    function renderMissing() {
        const controls = `<div class="segmented" aria-label="统计类型">
      ${[['overall', '综合遗漏'], ['balls', '球位遗漏'], ['today', '今日已开']].map(([key, label]) => `<button class="${state.missingMode === key ? 'active' : ''}" data-missing-mode="${key}">${label}</button>`).join('')}
    </div>`;
        let content = '';
        if (state.missingMode === 'balls')
            content = renderBallOmission();
        else if (state.missingMode === 'today')
            content = renderStatisticsGroups(state.today, '今日出现次数');
        else
            content = renderStatisticsGroups(state.omission, '遗漏期数');
        return `${pageHead('遗漏与已开统计', `当前第 ${state.draws[0]?.issue || '--'} 期，遗漏数以“期”为单位。`, controls)}${errorBanners()}${content}`;
    }
    function renderStatisticsGroups(data, unit) {
        if (!Object.keys(data).length)
            return '<div class="panel empty-state">统计数据暂时不可用</div>';
        return [
            omissionPanel('和值', numberKeys, data, unit),
            omissionPanel('大小单双', groupKeys, data, unit),
            omissionPanel('四组合', combinationKeys, data, unit),
            omissionPanel('龙虎与边数', relationKeys, data, unit),
            omissionPanel('特殊形态', shapeKeys, data, unit),
        ].join('');
    }
    function omissionPanel(title, keys, data, unit) {
        const values = keys.map((key) => Number(data[key] || 0));
        const threshold = Math.max(8, ...values) * 0.68;
        return `<section class="panel"><div class="panel-head"><h2>${title}</h2><span>${keys.length} 项 · ${unit}</span></div><div class="panel-body"><div class="omission-grid">${keys.map((key) => {
            const value = Number(data[key] || 0);
            return `<div class="omission-item ${value >= threshold && value > 0 ? 'hot' : ''}"><span>${escapeHtml(key)}</span><strong>${value}<small>${unit === '遗漏期数' ? '期' : '次'}</small></strong></div>`;
        }).join('')}</div></div></section>`;
    }
    function renderBallOmission() {
        if (!Object.keys(state.ballOmission).length)
            return '<div class="panel empty-state">球位遗漏数据暂时不可用</div>';
        return `<div class="ball-groups">${['a', 'b', 'c'].map((prefix, index) => {
            const keys = [...Array.from({ length: 10 }, (_, number) => `${prefix}${number}`), `${prefix}大`, `${prefix}小`, `${prefix}单`, `${prefix}双`, `${prefix}小单`, `${prefix}小双`, `${prefix}大单`, `${prefix}大双`];
            return omissionPanel(`${['A', 'B', 'C'][index]} 球`, keys, state.ballOmission, '遗漏期数');
        }).join('')}</div>`;
    }
    function renderDragon() {
        const filtered = state.dragons.filter((item) => state.dragonFilter === 'all' || item.status === state.dragonFilter);
        const controls = `<div class="segmented" aria-label="长龙状态筛选">${[['进行中', '进行中'], ['已结束', '已结束'], ['all', '全部']].map(([key, label]) => `<button class="${state.dragonFilter === key ? 'active' : ''}" data-dragon-filter="${key}">${label}</button>`).join('')}</div>`;
        return `${pageHead('长龙检测', '循环、交替、ABB 与赔率循环状态统一展示。', controls)}${errorBanners()}
      <section class="panel"><div class="panel-head"><h2>长龙列表 · ${filtered.length} 条</h2><span>状态值已做兼容归一化</span></div>${filtered.length ? `<div class="table-wrap" tabindex="0" aria-label="长龙数据表，可横向滚动"><table><thead><tr><th>类型</th><th>内容</th><th>状态</th><th>连续期数</th><th>当前期号</th><th>序列</th><th>预计</th><th>等级</th></tr></thead><tbody>${filtered.map((item) => `<tr><td>${escapeHtml(item.type)}</td><td>${escapeHtml(item.content)}</td><td>${item.status === '进行中' ? '<span class="status-pill">进行中</span>' : '已结束'}</td><td><strong>${item.count}</strong></td><td>${escapeHtml(item.current || '--')}</td><td><span class="sequence">${String(item.sequence || '').split(/\s+/).filter(Boolean).slice(0, 12).map((part) => `<i>${escapeHtml(part)}</i>`).join('')}</span></td><td>${escapeHtml(item.expected || '--')}</td><td>${item.count >= 8 ? '极端' : item.count >= 5 ? '热门' : '普通'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-state">当前筛选条件下没有长龙记录</div>'}</section>`;
    }
    function showToast(message) {
        const text = String(message || '').trim();
        if (!text) {
            window.clearTimeout(toastTimer);
            toast.textContent = '';
            toast.classList.remove('show');
            return;
        }
        toast.textContent = text;
        toast.classList.add('show');
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2400);
    }
    function getAudioContext() {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass)
            return null;
        audioContext ||= new AudioContextClass();
        return audioContext;
    }
    function getFallbackNotificationAudio() {
        if (!fallbackNotificationAudio) {
            fallbackNotificationAudio = new Audio(notificationSoundUrl);
            fallbackNotificationAudio.preload = 'none';
            fallbackNotificationAudio.volume = .54;
            fallbackNotificationAudio.setAttribute('playsinline', '');
        }
        return fallbackNotificationAudio;
    }
    function notificationBuffer() {
        if (!notificationBufferPromise) {
            notificationBufferPromise = fetch(notificationSoundUrl, { signal: AbortSignal.timeout(8000) })
                .then(response => {
                if (!response.ok)
                    throw new Error('开奖提示音加载失败');
                return response.arrayBuffer();
            })
                .then(buffer => audioContext.decodeAudioData(buffer))
                .catch(error => { notificationBufferPromise = null; throw error; });
        }
        return notificationBufferPromise;
    }
    function stopNotification() {
        notificationGeneration += 1;
        notificationSource?.stop();
        notificationSource = null;
        fallbackNotificationAudio?.pause();
    }
    async function playFallbackNotification() {
        const media = getFallbackNotificationAudio();
        if (!media)
            return false;
        try {
            media.pause();
            media.currentTime = 0;
            await media.play();
            return true;
        }
        catch {
            return false;
        }
    }
    async function unlockNotificationAudio() {
        if (audioUnlockPromise)
            return audioUnlockPromise;
        audioUnlockPromise = (async () => {
            try {
                const context = getAudioContext();
                if (!context)
                    return false;
                if (context.state === 'suspended')
                    await context.resume();
                if (context.state !== 'running')
                    return false;
                const source = context.createBufferSource();
                source.buffer = context.createBuffer(1, 1, 22050);
                source.connect(context.destination);
                source.start(0);
                return true;
            }
            catch {
                return false;
            }
            finally {
                audioUnlockPromise = null;
            }
        })();
        return audioUnlockPromise;
    }
    async function playNotification() {
        const generation = notificationGeneration;
        const canPlay = () => generation === notificationGeneration && pageActive && !document.hidden && state.soundEnabled;
        try {
            if (!canPlay())
                return false;
            if (!await unlockNotificationAudio())
                return canPlay() && playFallbackNotification();
            const buffer = await notificationBuffer();
            if (!canPlay())
                return false;
            notificationSource?.stop();
            const source = audioContext.createBufferSource();
            const gain = audioContext.createGain();
            gain.gain.value = .54;
            source.buffer = buffer;
            source.connect(gain);
            gain.connect(audioContext.destination);
            source.onended = () => {
                source.disconnect();
                gain.disconnect();
                if (notificationSource === source)
                    notificationSource = null;
            };
            notificationSource = source;
            source.start();
            return true;
        }
        catch {
            return canPlay() && playFallbackNotification();
        }
    }
    async function handleSoundUnlockGesture() {
        if (!state.soundEnabled)
            return;
        const unlocked = await unlockNotificationAudio();
        if ((unlocked || !getAudioContext()) && pendingNotificationIssue)
            void playIssueNotificationOnce(pendingNotificationIssue);
    }
    Object.defineProperty(window, '__lotterySoundUnlock', {
        configurable: true,
        value: handleSoundUnlockGesture,
    });
    function exportCsv() {
        const rows = filteredHistory();
        if (!rows.length)
            return showToast('没有可导出的记录');
        const headers = ['期号', '日期', '时间', 'A', 'B', 'C', '和值', '组合', '形态', '龙虎', '边数'];
        const csvRows = rows.map((draw) => [draw.issue, draw.date, draw.time, ...(draw.balls || []), draw.sum, draw.combination, draw.shape, draw.dragonTiger, draw.edge]);
        const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
        const blob = new Blob([`\ufeff${[headers, ...csvRows].map((row) => row.map(escapeCsv).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `lottery-history-${new Date().toISOString().slice(0, 10)}.csv`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    app.addEventListener('click', async (event) => {
        const filterSummary = event.target?.closest?.('summary');
        if (filterSummary?.parentElement?.classList?.contains('history-more-filters')) {
            state.historyMoreOpen = !filterSummary.parentElement.open;
            return;
        }
        const button = event.target.closest('button');
        if (!button)
            return;
        if (button.dataset.action === 'robot-close') {
            state.selectedRobotIndex = null;
            render();
            return;
        }
        if (button.dataset.robotIndex !== undefined) {
            state.selectedRobotIndex = Number(button.dataset.robotIndex);
            render();
            return;
        }
        if (button.dataset.action === 'refresh')
            refreshAll();
        if (button.dataset.action === 'sound') {
            state.soundEnabled = !state.soundEnabled;
            writeBoolean('lottery-sound', state.soundEnabled);
            if (state.soundEnabled) {
                const played = await playNotification();
                showToast(played ? '提示音已开启' : '浏览器暂未允许播放，请再次点击页面后重试');
            }
            else {
                pendingNotificationIssue = '';
                stopNotification();
                showToast('提示音已关闭');
            }
            render();
        }
        if (button.dataset.action === 'reveal') {
            state.scratchEnabled = !state.scratchEnabled;
            state.scratchActive = state.scratchEnabled;
            state.scratchTrailIssue = state.draws[0]?.issue || '';
            state.scratchTrail = [];
            if (state.scratchEnabled)
                state.scratchedIssue = '';
            writeBoolean('lottery-scratch', state.scratchEnabled);
            render();
        }
        if (button.dataset.action === 'reset-filters') {
            state.historyFilters = { issue: '', dateFrom: '', dateTo: '', min: '', max: '', combination: '', shape: '' };
            state.historyMoreOpen = false;
            state.historyPage = 1;
            render();
        }
        if (button.dataset.action === 'history-prev') {
            state.historyPage = Math.max(1, state.historyPage - 1);
            render();
        }
        if (button.dataset.action === 'history-next') {
            state.historyPage += 1;
            render();
        }
        if (button.dataset.action === 'robot-prev') {
            state.robotPage = Math.max(1, state.robotPage - 1);
            render();
        }
        if (button.dataset.action === 'robot-next') {
            state.robotPage += 1;
            render();
        }
        if (button.dataset.action === 'export')
            exportCsv();
        if (button.dataset.robotCategory) {
            state.robotCategory = button.dataset.robotCategory;
            state.robotPage = 1;
            state.selectedRobotIndex = null;
            render();
        }
        if (button.dataset.period) {
            state.trendPeriod = Number(button.dataset.period);
            render();
        }
        if (button.dataset.missingMode) {
            state.missingMode = button.dataset.missingMode;
            render();
        }
        if (button.dataset.dragonFilter) {
            state.dragonFilter = button.dataset.dragonFilter;
            render();
        }
    });
    app.addEventListener('change', (event) => {
        const input = event.target.closest('[data-filter]');
        if (!input)
            return;
        state.historyFilters[input.dataset.filter] = input.value;
        state.historyPage = 1;
        render();
    });
    app.addEventListener('input', (event) => {
        const input = event.target.closest('[data-filter]');
        if (!input)
            return;
        state.historyFilters[input.dataset.filter] = input.value;
        state.historyPage = 1;
        window.clearTimeout(filterTimer);
        filterTimer = window.setTimeout(render, 180);
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && state.selectedRobotIndex != null) {
            state.selectedRobotIndex = null;
            render();
            return;
        }
    });
    window.addEventListener('hashchange', () => {
        state.route = routeFromHash();
        state.selectedRobotIndex = null;
        state.scratchActive = state.route === 'overview'
            && state.scratchEnabled
            && state.draws[0]?.issue !== state.scratchedIssue;
        render();
        app.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    let layoutFrame = 0, chartLayoutWanted = false;
    function scheduleLayout(charts = true) {
        if (!pageActive || document.hidden)
            return;
        chartLayoutWanted = chartLayoutWanted || charts;
        if (layoutFrame)
            return;
        layoutFrame = window.requestAnimationFrame(() => {
            layoutFrame = 0;
            const redraw = chartLayoutWanted;
            chartLayoutWanted = false;
            if (!pageActive || document.hidden)
                return;
            if (redraw && state.route === 'trend')
                drawTrendCanvas();
            if (redraw && state.scratchActive)
                initScratchCard();
            if (state.route === 'robot' && state.selectedRobotIndex != null) {
                positionRobotModal();
                if (redraw)
                    drawRobotHistoryChart();
            }
        });
    }
    window.addEventListener('resize', () => scheduleLayout());
    try {
        if (window.parent !== window) {
            window.parent.addEventListener('scroll', () => {
                if (state.route === 'robot' && state.selectedRobotIndex != null)
                    scheduleLayout(false);
            }, { passive: true });
        }
    }
    catch { }
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            window.clearInterval(countdownInterval);
            window.clearInterval(ancillaryInterval);
            clearDrawSyncTimer();
            stopNotification();
            return;
        }
        if (!pageActive)
            return;
        startIntervals();
        if (drawSyncWaitingIssue)
            beginRealtimeDrawSync();
        else if (Date.now() - state.lastRefreshAt > 5000)
            refreshLive({ quiet: true });
        else
            scheduleNextDrawSync();
    });
    ['pointerdown', 'touchend', 'keydown'].forEach((eventName) => {
        document.addEventListener(eventName, handleSoundUnlockGesture, { capture: true, passive: true });
    });
    window.addEventListener('storage', (event) => {
        if (event.key === 'lottery-last-sound-issue' && event.newValue) {
            lastNotifiedIssue = event.newValue;
            if (pendingNotificationIssue === event.newValue)
                pendingNotificationIssue = '';
        }
    });
    let countdownInterval = null;
    let ancillaryInterval = null;
    function startIntervals() {
        window.clearInterval(countdownInterval);
        window.clearInterval(ancillaryInterval);
        countdownInterval = window.setInterval(() => {
            if (document.hidden || !pageActive)
                return;
            state.countdownSeconds = remainingCountdown();
            const countdown = document.getElementById('countdownValue');
            if (countdown)
                countdown.textContent = countdownText();
            if (state.countdownSeconds === 0 && state.draws.length && !drawSyncWaitingIssue)
                beginRealtimeDrawSync();
        }, 1000);
        ancillaryInterval = window.setInterval(() => { if (ancillaryWanted && !document.hidden && pageActive)
            refreshAncillary(); }, 60000);
    }
    window.addEventListener('pagehide', () => {
        pageActive = false;
        window.cancelAnimationFrame(layoutFrame);
        layoutFrame = 0;
        chartLayoutWanted = false;
        window.clearInterval(countdownInterval);
        window.clearInterval(ancillaryInterval);
        clearDrawSyncTimer();
        ancillaryObserver?.disconnect();
        activeRequests.forEach(controller => controller.abort());
        disposeScratch?.();
        stopNotification();
        audioContext?.suspend().catch(() => { });
    });
    window.addEventListener('pageshow', event => {
        if (!event.persisted)
            return;
        pageActive = true;
        startIntervals();
        refreshLive({ quiet: true });
        observeAncillary();
    });
    startIntervals();
    applySiteTheme();
    refreshLive();
})();
