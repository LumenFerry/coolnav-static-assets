(() => {
    'use strict';
    const API_BASE = String(window.__NAV_CONFIG__?.API_BASE_URL || '/api').replace(/\/+$/, '');
    const PAGE_SIZE = 30;
    const shell = document.getElementById('gameHall');
    const access = document.getElementById('accessState');
    const content = document.getElementById('hallContent');
    const heroTitle = document.getElementById('heroTitle');
    const mainCategoryTabs = [...document.querySelectorAll('[data-trial-category]')];
    const platformView = document.getElementById('platformView');
    const featuredPlatforms = document.getElementById('featuredPlatforms');
    const featuredPlatformGrid = document.getElementById('featuredPlatformGrid');
    const platformGrid = document.getElementById('platformGrid');
    const platformStatus = document.getElementById('platformStatus');
    const platformSummary = document.getElementById('platformSummary');
    const gameView = document.getElementById('gameView');
    const platformName = document.getElementById('platformName');
    const catalogSummary = document.getElementById('catalogSummary');
    const gameGrid = document.getElementById('gameGrid');
    const catalogStatus = document.getElementById('catalogStatus');
    const searchForm = document.getElementById('catalogSearch');
    const keywordInput = document.getElementById('gameKeyword');
    const loadMoreButton = document.getElementById('loadMore');
    const player = document.getElementById('trialPlayer');
    const playerLoading = document.getElementById('playerLoading');
    const trialFrame = document.getElementById('trialFrame');
    const closePlayerButton = document.getElementById('closePlayer');
    const MAIN_CATEGORIES = Object.freeze({
        electronic: { label: '电子', title: '电子试玩', eyebrow: 'ELECTRONIC GAMES', description: '选择电子游戏平台，再进入对应游戏目录。' },
        lottery: { label: '彩票', title: '彩票试玩', eyebrow: 'LOTTERY TRIAL', description: '选择不同 28 玩法进入模拟体验。' },
        pilot: { label: '飞行员', title: '飞行员试玩', eyebrow: 'PILOT TRIAL', description: '进入CG飞行员试玩，把握回合节奏并及时收取。' }
    });
    const localGames = Object.freeze([
        { id: 'speed28', name: '秒秒28-2.0', mainCategory: 'lottery', category: '彩票试玩', description: '玩法矩阵、筹码选择与连续开奖', href: '/speed28/' },
        { id: 'canada', name: '加拿大28-2.0', mainCategory: 'lottery', category: '彩票试玩', description: '公开开奖结果、文字指令与多种模式', href: '/canada-trial/' },
        { id: 'flight', name: 'CG飞行员', mainCategory: 'pilot', category: '飞行员', description: '进入CG电子试玩，试玩额度与本站独立', href: 'https://preprod-avi-h5.ueeiw.com/?trial=1&lang=zh' }
    ]);
    const COVER_KEYS = new Set(['cg', 'pg', 'pp', 'cq9', 'wali', 'lg', 'wg', 'bbin', 'ap', 'ka', 'hb', 'jdb', 'mg', 'speed28', 'canada28', 'flight']);
    const PLATFORM_COVER_KEYS = Object.freeze({
        'CG电子': 'cg',
        'PG电子': 'pg',
        'PG2电子': 'pg',
        'PP电子': 'pp',
        'CQ9电子': 'cq9',
        '瓦利电子': 'wali',
        'LG电子': 'lg',
        'WG电子': 'wg',
        'BBIN电子': 'bbin',
        'AP电子': 'ap',
        'KA电子': 'ka',
        'HB电子': 'hb',
        'JDB电子': 'jdb',
        'MG电子': 'mg'
    });
    const GAME_COVER_KEYS = new Set(Object.values(PLATFORM_COVER_KEYS));
    const LOCAL_ROOM_OPTIONS = Object.freeze({
        canada: Object.freeze(['1.8', '1.88', '2.0', '2.8', '3.2']),
        speed28: Object.freeze(['2.0', '2.8', '3.2']),
    });
    const initialParams = new URLSearchParams(window.location.search);
    const siteParam = String(initialParams.get('site') || '').trim();
    let selectedPlatform = '';
    let activeMainCategory = 'electronic';
    const state = { cgTrial: null, categories: [], featuredGames: [], page: 1, total: 0, rendered: 0, keyword: '', loading: false, requestController: null, platformController: null, launchController: null, launchButton: null, returnFocus: null, returnScrollY: 0 };
    let playerInertState = [];
    let roomPickerCleanup = null;
    function readLocation() {
        const current = new URLSearchParams(window.location.search);
        const platform = String(current.get('platform') || '').trim();
        const requested = String(current.get('type') || '').trim().toLowerCase();
        selectedPlatform = platform === 'local' ? '' : platform;
        activeMainCategory = platform && platform !== 'local'
            ? 'electronic'
            : platform === 'local'
                ? 'lottery'
                : Object.prototype.hasOwnProperty.call(MAIN_CATEGORIES, requested) ? requested : 'electronic';
    }
    function apiFetch(path, options = {}, timeoutMs = 12000) {
        const controller = new AbortController();
        let timedOut = false;
        const timer = window.setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
        const signal = options.controller?.signal;
        const forwardAbort = () => controller.abort();
        if (signal?.aborted)
            controller.abort();
        else
            signal?.addEventListener('abort', forwardAbort, { once: true });
        const requestOptions = { ...options };
        delete requestOptions.controller;
        return fetch(`${API_BASE}${path}`, { cache: 'no-store', credentials: 'same-origin', ...requestOptions, signal: controller.signal, headers: { Accept: 'application/json', ...(options.headers || {}) } })
            .then(async (response) => {
            const payload = response.status === 204 ? {} : await response.json().catch((error) => {
                if (error?.name === 'AbortError')
                    throw error;
                if (response.ok)
                    throw new Error('服务器返回格式异常，请重试');
                return null;
            });
            if (!response.ok)
                throw new Error(payload?.message || `请求失败（HTTP ${response.status}）`);
            return payload;
        }).catch((error) => {
            if (timedOut)
                throw new Error('请求超时，请检查网络后重试。');
            throw error;
        }).finally(() => {
            window.clearTimeout(timer);
            signal?.removeEventListener('abort', forwardAbort);
        });
    }
    function siteHref(path) {
        return window.NGAppShell ? window.NGAppShell.siteAwareHref(path) : path;
    }
    function status(host, mode, message, retry) {
        host.className = `gh-catalog-status is-${mode}`;
        host.hidden = mode === 'ready';
        host.setAttribute('aria-busy', String(mode === 'loading'));
        if (host.hidden)
            return;
        host.replaceChildren();
        if (mode === 'loading') {
            const kind = host.dataset.statusKind;
            if (kind === 'platform' || kind === 'game') {
                const skeletons = document.createElement('div');
                skeletons.className = `gh-skeleton-grid gh-skeleton-grid--${kind}`;
                const count = kind === 'platform' ? 4 : 8;
                for (let index = 0; index < count; index += 1) {
                    const skeleton = document.createElement('span');
                    skeleton.className = 'gh-skeleton-card';
                    skeleton.setAttribute('aria-hidden', 'true');
                    skeletons.append(skeleton);
                }
                host.append(skeletons);
            }
            else {
                const spinner = document.createElement('span');
                spinner.className = 'gh-spinner';
                spinner.setAttribute('aria-hidden', 'true');
                host.append(spinner);
            }
        }
        const text = document.createElement('strong');
        text.textContent = message;
        host.append(text);
        if (mode === 'error' && retry) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = '重新加载';
            button.addEventListener('click', retry, { once: true });
            host.append(button);
        }
    }
    function platformHref(name) {
        const next = new URL('/game-hall/', window.location.origin);
        next.searchParams.set('type', 'electronic');
        next.searchParams.set('platform', name);
        if (siteParam)
            next.searchParams.set('site', siteParam);
        return `${next.pathname}${next.search}`;
    }
    function categoryHref(type) {
        const next = new URL('/game-hall/', window.location.origin);
        next.searchParams.set('type', type);
        if (siteParam)
            next.searchParams.set('site', siteParam);
        return `${next.pathname}${next.search}`;
    }
    function platformCoverKey(name) {
        return PLATFORM_COVER_KEYS[String(name || '').trim()] || 'cg';
    }
    function localCoverKey(game) {
        if (game.id === 'canada')
            return 'canada28';
        if (game.id === 'flight')
            return 'flight';
        return 'speed28';
    }
    function themeCoverAsset(requestedKey = 'cg') {
        const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
        const coverKey = COVER_KEYS.has(requestedKey) ? requestedKey : 'cg';
        const directory = '/trial-cover-assets/n999-casino-20261002';
        const root = `${directory}/trial-cover-${coverKey}-${mode}`;
        return {
            image: `${root}-1500.webp`,
            webp: `${root}-640.webp 640w, ${root}-960.webp 960w, ${root}-1500.webp 1500w`,
            avif: ''
        };
    }
    function themeCoverPicture(coverKey, eager = false) {
        const asset = themeCoverAsset(coverKey);
        const picture = document.createElement('picture');
        picture.className = 'gh-theme-cover';
        const isPlatformCover = GAME_COVER_KEYS.has(coverKey);
        picture.classList.toggle('is-game-art', isPlatformCover);
        picture.dataset.themeCover = '';
        picture.dataset.coverKey = coverKey;
        picture.setAttribute('aria-hidden', 'true');
        const avif = document.createElement('source');
        avif.type = 'image/webp';
        avif.srcset = asset.avif;
        avif.sizes = isPlatformCover
            ? '(max-width: 349px) calc(100vw - 18px), (max-width: 720px) calc(100vw - 24px), (max-width: 1068px) calc(50vw - 21px), 513px'
            : '(max-width: 620px) calc(100vw - 24px), 1040px';
        const webp = document.createElement('source');
        webp.type = 'image/webp';
        webp.srcset = asset.webp;
        webp.sizes = avif.sizes;
        const image = document.createElement('img');
        image.src = asset.image;
        image.alt = '';
        image.width = 1500;
        image.height = 522;
        image.loading = 'eager';
        image.decoding = 'async';
        if (eager)
            image.fetchPriority = 'high';
        image.setAttribute('aria-hidden', 'true');
        image.addEventListener('error', () => picture.classList.add('is-missing'), { once: true });
        picture.append(avif, webp, image);
        return picture;
    }
    function refreshThemeCovers() {
        for (const picture of document.querySelectorAll('[data-theme-cover]')) {
            const asset = themeCoverAsset(picture.dataset.coverKey);
            const avif = picture.querySelector('source[type="image/webp"]');
            const webp = picture.querySelector('source[type="image/webp"]');
            const image = picture.querySelector('img');
            if (avif)
                avif.srcset = asset.avif;
            if (webp)
                webp.srcset = asset.webp;
            if (image)
                image.src = asset.image;
            picture.classList.remove('is-missing');
        }
    }
    function roomPickerGame(game) {
        return game.id === 'canada' || game.id === 'speed28' ? game.id : '';
    }
    function roomPickerLabel(game, room) {
        return `${game.id === 'canada' ? '加拿大28' : '秒秒28'}–${room}`;
    }
    function openRoomPicker(game, returnFocus) {
        const key = roomPickerGame(game);
        const rooms = LOCAL_ROOM_OPTIONS[key];
        if (!rooms)
            return;
        roomPickerCleanup?.();
        const overlay = document.createElement('div');
        overlay.className = 'gh-room-picker';
        overlay.setAttribute('role', 'presentation');
        const backdrop = document.createElement('button');
        backdrop.type = 'button';
        backdrop.className = 'gh-room-picker-backdrop';
        backdrop.setAttribute('aria-label', '关闭倍场选择');
        const sheet = document.createElement('section');
        sheet.className = 'gh-room-picker-sheet';
        sheet.setAttribute('role', 'dialog');
        sheet.setAttribute('aria-modal', 'true');
        sheet.setAttribute('aria-labelledby', 'ghRoomPickerTitle');
        const heading = document.createElement('h2');
        heading.id = 'ghRoomPickerTitle';
        heading.textContent = '请选择要进入的游戏';
        const list = document.createElement('div');
        list.className = 'gh-room-picker-list';
        for (const room of rooms) {
            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'gh-room-option';
            option.dataset.room = room;
            const image = document.createElement('img');
            const asset = themeCoverAsset(key === 'canada' ? 'canada28' : 'speed28');
            image.src = asset.image;
            image.alt = '';
            image.width = 84;
            image.height = 84;
            image.loading = 'eager';
            image.decoding = 'async';
            const copy = document.createElement('span');
            copy.className = 'gh-room-option-copy';
            const name = document.createElement('strong');
            name.textContent = roomPickerLabel(game, room);
            copy.append(name);
            option.append(image, copy);
            option.addEventListener('click', () => {
                const target = new URL(game.href, window.location.origin);
                target.searchParams.set('room', room);
                roomPickerCleanup?.();
                window.location.assign(siteHref(`${target.pathname}${target.search}`));
            });
            list.append(option);
        }
        const close = () => roomPickerCleanup?.();
        backdrop.addEventListener('click', close);
        sheet.append(heading, list);
        overlay.append(backdrop, sheet);
        document.body.append(overlay);
        document.body.classList.add('gh-room-picker-open');
        const keydown = event => { if (event.key === 'Escape')
            close(); };
        document.addEventListener('keydown', keydown);
        roomPickerCleanup = () => {
            document.removeEventListener('keydown', keydown);
            overlay.remove();
            document.body.classList.remove('gh-room-picker-open');
            roomPickerCleanup = null;
            returnFocus?.focus?.({ preventScroll: true });
        };
    }
    function platformCard(category, index) {
        const link = document.createElement('a');
        link.className = 'gh-platform-card';
        link.href = platformHref(category.name);
        link.setAttribute('aria-label', `进入${category.name}游戏列表`);
        const cgHall = category.name === 'CG电子' && state.cgTrial?.enabled;
        if (cgHall) {
            link.dataset.cgHall = '';
            link.href = cgHallUrl() || platformHref(category.name);
            link.setAttribute('aria-label', '进入CG电子官方试玩大厅');
        }
        link.style.setProperty('--platform-index', String(index));
        const copy = document.createElement('div');
        copy.className = 'gh-platform-copy';
        const title = document.createElement('h3');
        title.textContent = category.name;
        const meta = document.createElement('p');
        meta.textContent = cgHall ? '官方试玩大厅' : `${Number(category.count || 0)} 款游戏`;
        const enter = document.createElement('em');
        enter.textContent = '进入 ›';
        copy.append(title, meta, enter);
        link.append(themeCoverPicture(platformCoverKey(category.name), index < 2), copy);
        return link;
    }
    function cgHallUrl() {
        if (state.cgTrial?.status !== 'ready')
            return '';
        const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
            || (navigator.maxTouchPoints > 1 && window.innerWidth <= 1024)
            || window.matchMedia('(max-width: 767px)').matches;
        const raw = mobile ? state.cgTrial.mobileURL : state.cgTrial.desktopURL;
        try {
            const url = new URL(raw);
            return typeof raw === 'string' && url.protocol === 'https:' && !url.username && !url.password ? raw : '';
        }
        catch (_) {
            return '';
        }
    }
    async function loadCgEntry() {
        try {
            const suffix = siteParam ? `?site=${encodeURIComponent(siteParam)}` : '';
            const payload = await apiFetch(`/public/cg-trial${suffix}`);
            state.cgTrial = payload?.enabled === false ? { enabled: false } : { ...payload, enabled: true };
        }
        catch (_) {
            state.cgTrial = { enabled: true, status: 'pending' };
        }
    }
    function renderCgHall() {
        showView(gameView);
        searchForm.hidden = true;
        loadMoreButton.hidden = true;
        gameGrid.classList.add('gh-game-grid--local');
        gameGrid.replaceChildren();
        const href = cgHallUrl();
        gameGrid.hidden = !href;
        catalogSummary.textContent = 'CG电子 · 官方试玩大厅';
        if (href) {
            gameGrid.append(platformCard({ name: 'CG电子' }, 0));
            status(catalogStatus, 'ready', '');
        }
        else {
            status(catalogStatus, 'error', 'CG 试玩入口暂未就绪，请稍后重试。', async () => {
                status(catalogStatus, 'loading', '正在检查试玩入口');
                await loadCgEntry();
                if (selectedPlatform === 'CG电子')
                    configureView();
            });
        }
    }
    function groupPlatforms(categories, featuredGames) {
        const byName = new Map();
        for (const item of categories) {
            const name = String(item?.name || '').trim();
            if (name && !byName.has(name))
                byName.set(name, item);
        }
        const featuredNames = new Set(['CG电子', ...featuredGames.map(game => String(game?.category || '').trim()).filter(Boolean)]);
        const featured = [], remaining = [];
        for (const [name, item] of byName)
            (featuredNames.has(name) ? featured : remaining).push(item);
        const cg = featured.findIndex(item => String(item.name).trim() === 'CG电子');
        if (cg > 0)
            featured.unshift(...featured.splice(cg, 1));
        return { featured, remaining };
    }
    function renderPlatforms() {
        const { featured, remaining } = groupPlatforms(state.categories, state.featuredGames);
        featuredPlatformGrid.replaceChildren(...featured.map(platformCard));
        featuredPlatforms.hidden = featured.length === 0;
        platformGrid.replaceChildren(...remaining.map(platformCard));
        platformGrid.hidden = !remaining.length;
        const emptyMessage = featured.length ? '当前平台已全部展示在热门区' : '暂无可用电子平台';
        platformSummary.textContent = remaining.length ? `${remaining.length} 个平台 · ${remaining.reduce((sum, item) => sum + Number(item.count || 0), 0)} 款游戏` : emptyMessage;
        status(platformStatus, remaining.length ? 'ready' : 'empty', remaining.length ? '平台目录已加载' : emptyMessage);
    }
    function gameCard(game) {
        const article = document.createElement('article');
        article.className = 'gh-game-card';
        const media = document.createElement('div');
        media.className = 'gh-game-media';
        const image = document.createElement('img');
        image.src = game.imagePath;
        image.alt = `${game.name}封面`;
        image.width = Number(game.imageWidth || 360);
        image.height = Number(game.imageHeight || 360);
        image.loading = 'eager';
        image.decoding = 'async';
        image.addEventListener('error', () => {
            image.hidden = true;
            media.classList.add('is-missing');
        }, { once: true });
        media.append(image);
        const body = document.createElement('div');
        body.className = 'gh-game-body';
        const name = document.createElement('strong');
        name.textContent = game.name;
        const action = document.createElement('button');
        action.className = 'gh-game-action';
        action.type = 'button';
        action.textContent = '开始试玩';
        action.dataset.gameId = String(game.id);
        action.addEventListener('click', () => launchGame(game, action));
        body.append(name, action);
        article.append(media, body);
        return article;
    }
    function localGameCard(game, index) {
        const link = document.createElement('a');
        link.className = 'gh-game-card gh-game-card--local';
        if (game.id === 'flight') {
            link.href = game.href;
            link.referrerPolicy = 'no-referrer';
            link.rel = 'noopener noreferrer';
        }
        else {
            link.href = siteHref(game.href);
        }
        link.setAttribute('aria-label', `进入${game.name}试玩`);
        if (roomPickerGame(game)) {
            link.setAttribute('aria-haspopup', 'dialog');
            link.addEventListener('click', event => { event.preventDefault(); openRoomPicker(game, link); });
        }
        link.dataset.localGame = game.id;
        link.style.setProperty('--platform-index', String(index));
        const copy = document.createElement('div');
        copy.className = 'gh-game-body';
        const title = document.createElement('h3');
        title.textContent = game.name;
        const description = document.createElement('p');
        description.textContent = game.description;
        const enter = document.createElement('em');
        enter.className = 'gh-game-action';
        enter.textContent = '进入试玩';
        copy.append(title, description, enter);
        link.append(themeCoverPicture(localCoverKey(game), true), copy);
        return link;
    }
    function renderLocalGames() {
        const keyword = state.keyword.toLowerCase();
        const items = localGames.filter((item) => item.mainCategory === activeMainCategory && (!keyword || `${item.name} ${item.description}`.toLowerCase().includes(keyword)));
        gameGrid.classList.add('gh-game-grid--local');
        gameGrid.replaceChildren(...items.map(localGameCard));
        gameGrid.hidden = !items.length;
        catalogSummary.textContent = `${MAIN_CATEGORIES[activeMainCategory].label} · ${items.length} 款结果`;
        status(catalogStatus, items.length ? 'ready' : 'empty', items.length ? '游戏已加载' : '当前搜索没有匹配的游戏');
        loadMoreButton.hidden = true;
    }
    async function loadCatalog({ reset = false } = {}) {
        if (activeMainCategory !== 'electronic') {
            renderLocalGames();
            return;
        }
        if (!selectedPlatform)
            return;
        gameGrid.classList.remove('gh-game-grid--local');
        if (state.loading && !reset)
            return;
        state.requestController?.abort();
        const controller = new AbortController();
        state.requestController = controller;
        state.loading = true;
        if (reset) {
            state.page = 1;
            state.total = 0;
            state.rendered = 0;
            gameGrid.replaceChildren();
            gameGrid.hidden = true;
        }
        if (reset) {
            loadMoreButton.hidden = true;
            status(catalogStatus, 'loading', '正在加载当前平台游戏');
        }
        else {
            status(catalogStatus, 'ready', '');
            loadMoreButton.hidden = false;
            loadMoreButton.disabled = true;
            loadMoreButton.textContent = '加载中…';
        }
        const query = new URLSearchParams({ page: String(state.page), pageSize: String(PAGE_SIZE), category: selectedPlatform });
        if (state.keyword)
            query.set('keyword', state.keyword);
        try {
            const payload = await apiFetch(`/public/trial-games?${query}`, { controller });
            if (controller.signal.aborted)
                return;
            const items = Array.isArray(payload?.items) ? payload.items : [];
            state.total = Number(payload?.total || 0);
            state.rendered += items.length;
            gameGrid.append(...items.map((item) => gameCard(item)));
            gameGrid.hidden = state.rendered === 0;
            catalogSummary.textContent = `${selectedPlatform} · ${state.total} 款结果`;
            status(catalogStatus, state.rendered ? 'ready' : 'empty', state.keyword ? '当前搜索没有匹配的游戏' : '当前平台暂无可用游戏');
            loadMoreButton.hidden = state.rendered === 0 || state.rendered >= state.total;
            loadMoreButton.disabled = false;
            loadMoreButton.textContent = '加载更多';
            state.page += 1;
        }
        catch (error) {
            if (error?.name !== 'AbortError') {
                if (state.rendered) {
                    status(catalogStatus, 'ready', '');
                    loadMoreButton.hidden = false;
                    loadMoreButton.disabled = false;
                    loadMoreButton.textContent = '重试加载';
                }
                else {
                    gameGrid.hidden = true;
                    status(catalogStatus, 'error', error?.message || '游戏加载失败', () => loadCatalog({ reset: true }));
                }
            }
        }
        finally {
            if (state.requestController === controller) {
                state.requestController = null;
                state.loading = false;
            }
        }
    }
    async function loadPlatforms() {
        state.platformController?.abort();
        const controller = new AbortController();
        state.platformController = controller;
        platformGrid.hidden = true;
        featuredPlatforms.hidden = true;
        status(platformStatus, 'loading', '正在加载游戏平台');
        try {
            const payload = await apiFetch('/public/trial-games?page=1&pageSize=1', { controller });
            if (controller.signal.aborted)
                return;
            state.categories = Array.isArray(payload?.categories)
                ? payload.categories.filter((item) => item && item.name && item.name !== 'PG2电子')
                : [];
            if (state.cgTrial?.enabled && !state.categories.some(item => item.name === 'CG电子'))
                state.categories.unshift({ name: 'CG电子' });
            state.featuredGames = Array.isArray(payload?.featured) ? payload.featured : [];
            renderPlatforms();
        }
        catch (error) {
            if (error?.name === 'AbortError')
                return;
            platformGrid.replaceChildren();
            platformGrid.hidden = true;
            featuredPlatforms.hidden = !state.cgTrial?.enabled;
            featuredPlatformGrid.replaceChildren(...(state.cgTrial?.enabled ? [platformCard({ name: 'CG电子' }, 0)] : []));
            platformSummary.textContent = '电子平台目录暂不可用';
            status(platformStatus, 'error', error?.message || '电子游戏平台加载失败', loadPlatforms);
        }
        finally {
            if (state.platformController === controller)
                state.platformController = null;
        }
    }
    function visitorId() {
        const key = 'ng-trial-hall-visitor:v1';
        try {
            const saved = localStorage.getItem(key);
            if (/^v_[a-z0-9_-]{12,40}$/i.test(saved || ''))
                return saved;
            const bytes = new Uint8Array(12);
            window.crypto.getRandomValues(bytes);
            const id = `v_${Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')}`;
            localStorage.setItem(key, id);
            return id;
        }
        catch (_) {
            return `v_${Date.now().toString(36)}${Math.floor(window.NGGame.random() * 1e8).toString(36)}`;
        }
    }
    function announce(message) {
        document.querySelector('.gh-toast')?.remove();
        const toast = document.createElement('div');
        toast.className = 'gh-toast';
        toast.setAttribute('role', 'status');
        toast.textContent = message;
        document.body.appendChild(toast);
        window.setTimeout(() => toast.remove(), 2600);
    }
    async function launchGame(game, button) {
        if (state.launchButton)
            return;
        const controller = new AbortController();
        state.launchController = controller;
        state.launchButton = button;
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        const action = button.matches('.gh-game-action') ? button : button.querySelector('.gh-game-action');
        if (action)
            action.textContent = '正在启动…';
        try {
            const payload = await apiFetch(`/public/trial-games/${encodeURIComponent(game.id)}/launch`, { method: 'POST', controller, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitorId: visitorId() }) }, 18000);
            if (controller.signal.aborted)
                return;
            if (!payload?.success || !payload?.data?.playUrl)
                throw new Error(payload?.message || '试玩启动失败，请稍后重试。');
            openPlayer(payload.data.playUrl, game.name, button);
        }
        catch (error) {
            if (error?.name !== 'AbortError')
                announce(error?.message || '试玩启动失败，请稍后重试。');
        }
        finally {
            if (state.launchButton === button)
                state.launchButton = null;
            if (state.launchController === controller)
                state.launchController = null;
            button.disabled = false;
            button.setAttribute('aria-busy', 'false');
            if (action)
                action.textContent = '开始试玩';
        }
    }
    function openPlayer(url, name, trigger) {
        closePlayer();
        let target;
        try {
            target = new URL(String(url || ''), window.location.origin);
            if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password)
                throw new Error('invalid protocol');
        }
        catch (_) {
            announce('试玩地址无效，请稍后重试。');
            return;
        }
        state.returnFocus = trigger;
        state.returnScrollY = window.scrollY;
        const title = name ? `${name}试玩` : '电子试玩';
        player.setAttribute('aria-label', title);
        trialFrame.title = title;
        closePlayerButton.setAttribute('aria-label', `关闭${title}`);
        playerLoading.hidden = false;
        trialFrame.classList.remove('is-loaded');
        player.hidden = false;
        playerInertState = [...document.body.children].filter(node => node !== player && !node.matches('script,style,link'))
            .map(node => ({ node, inert: node.inert }));
        playerInertState.forEach(({ node }) => { node.inert = true; });
        document.body.classList.add('gh-player-open', 'trial-game-open');
        document.body.style.top = `-${state.returnScrollY}px`;
        document.body.style.position = 'fixed';
        document.body.style.width = '100%';
        trialFrame.src = target.href;
        closePlayerButton.focus({ preventScroll: true });
    }
    function closePlayer() {
        if (player.hidden)
            return;
        trialFrame.src = 'about:blank';
        player.hidden = true;
        playerInertState.forEach(({ node, inert }) => { node.inert = inert; });
        playerInertState = [];
        document.body.classList.remove('gh-player-open', 'trial-game-open');
        document.body.style.removeProperty('top');
        document.body.style.removeProperty('position');
        document.body.style.removeProperty('width');
        window.scrollTo(0, state.returnScrollY);
        if (state.returnFocus?.isConnected)
            state.returnFocus.focus({ preventScroll: true });
        state.returnFocus = null;
    }
    function showView(view) {
        platformView.hidden = view !== platformView;
        gameView.hidden = view !== gameView;
    }
    function updateMainCategoryTabs() {
        for (const tab of mainCategoryTabs) {
            const selected = tab.dataset.trialCategory === activeMainCategory;
            tab.setAttribute('aria-selected', String(selected));
            tab.classList.toggle('is-active', selected);
            tab.tabIndex = selected ? 0 : -1;
        }
    }
    function configureView() {
        state.requestController?.abort();
        state.platformController?.abort();
        state.platformController = null;
        state.launchController?.abort();
        state.requestController = null;
        state.loading = false;
        state.keyword = '';
        keywordInput.value = '';
        searchForm.hidden = true;
        loadMoreButton.hidden = true;
        document.querySelector('.gh-breadcrumb').hidden = true;
        updateMainCategoryTabs();
        const main = MAIN_CATEGORIES[activeMainCategory];
        if (!selectedPlatform) {
            heroTitle.textContent = main.title;
            platformName.textContent = main.label;
            document.title = `${main.title} · ${window.__NG_SITE_CONFIG__?.name || '本站试玩'}`;
            if (activeMainCategory === 'electronic') {
                showView(platformView);
                return state.categories.length ? renderPlatforms() : loadPlatforms();
            }
            showView(gameView);
            return loadCatalog({ reset: true });
        }
        showView(gameView);
        searchForm.hidden = false;
        document.querySelector('.gh-breadcrumb').hidden = false;
        const label = selectedPlatform;
        heroTitle.textContent = label;
        platformName.textContent = label;
        keywordInput.placeholder = '搜索当前平台游戏';
        document.title = `${label} · 试玩大厅 · ${window.__NG_SITE_CONFIG__?.name || '本站试玩'}`;
        document.querySelector('.gh-breadcrumb a').href = categoryHref('electronic');
        if (selectedPlatform === 'CG电子' && state.cgTrial?.enabled)
            return renderCgHall();
        return loadCatalog({ reset: true });
    }
    function selectMainCategory(type, push = true) {
        if (!Object.prototype.hasOwnProperty.call(MAIN_CATEGORIES, type))
            return;
        selectedPlatform = '';
        activeMainCategory = type;
        if (push)
            window.history.pushState({ trialCategory: type }, '', categoryHref(type));
        configureView();
    }
    async function start() {
        content.hidden = true;
        gameView.hidden = true;
        player.hidden = true;
        try {
            const site = await window.NGGame.verifySite();
            await loadCgEntry();
            window.NGSiteIcon?.apply(site);
            access.hidden = true;
            content.hidden = false;
            shell.setAttribute('aria-busy', 'false');
            await configureView();
        }
        catch (error) {
            shell.setAttribute('aria-busy', 'false');
            window.NGGame.showAccessError(access, error?.message);
        }
    }
    searchForm.addEventListener('submit', (event) => { event.preventDefault(); state.keyword = keywordInput.value.trim(); loadCatalog({ reset: true }); });
    content.addEventListener('click', event => {
        const link = event.target.closest('[data-cg-hall]');
        if (link)
            link.href = cgHallUrl() || platformHref('CG电子');
    });
    keywordInput.addEventListener('search', () => { state.keyword = keywordInput.value.trim(); loadCatalog({ reset: true }); });
    loadMoreButton.addEventListener('click', () => loadCatalog());
    closePlayerButton.addEventListener('click', closePlayer);
    player.addEventListener('click', (event) => { if (event.target === player)
        closePlayer(); });
    trialFrame.addEventListener('load', () => { if (player.hidden || trialFrame.src === 'about:blank')
        return; playerLoading.hidden = true; trialFrame.classList.add('is-loaded'); });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !player.hidden)
        closePlayer(); });
    for (const tab of mainCategoryTabs) {
        tab.addEventListener('click', () => selectMainCategory(tab.dataset.trialCategory));
        tab.addEventListener('keydown', (event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
                return;
            event.preventDefault();
            const current = Math.max(0, mainCategoryTabs.indexOf(tab));
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? mainCategoryTabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + mainCategoryTabs.length) % mainCategoryTabs.length;
            mainCategoryTabs[next].focus();
            selectMainCategory(mainCategoryTabs[next].dataset.trialCategory);
        });
    }
    window.addEventListener('popstate', () => { readLocation(); configureView(); });
    window.addEventListener('ng-ui-skin-change', refreshThemeCovers);
    window.addEventListener('ng-theme-change', refreshThemeCovers);
    let resumeCatalog = false;
    let resumePlatforms = false;
    window.addEventListener('pagehide', () => {
        resumeCatalog = !!state.requestController;
        resumePlatforms = !!state.platformController;
        state.requestController?.abort();
        state.platformController?.abort();
        state.launchController?.abort();
        state.requestController = null;
        state.platformController = null;
        state.loading = false;
        closePlayer();
        trialFrame.src = 'about:blank';
    });
    window.addEventListener('pageshow', (event) => {
        if (!event.persisted)
            return;
        if (resumeCatalog && selectedPlatform)
            loadCatalog({ reset: state.rendered === 0 });
        else if (resumePlatforms && !selectedPlatform && activeMainCategory === 'electronic')
            loadPlatforms();
        resumeCatalog = false;
        resumePlatforms = false;
    });
    readLocation();
    start();
})();
