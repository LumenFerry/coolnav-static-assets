(() => {
    'use strict';
    const API_BASE = String(window.__NAV_CONFIG__?.API_BASE_URL || '/api').replace(/\/$/, '');
    const PANEL_ID = 'collectorCatalogPanel';
    const AGE_KEY = 'ng_adult_age_confirmed';
    const CACHE_TTL = 30000;
    const PLAYER_RUNTIME_VERSION = '12';
    const DESKTOP_PAGE_SIZE = 20;
    const COMPACT_PAGE_SIZE = 20;
    const COMPACT_GRID_QUERY = '(max-width: 620px)';
    function preferredPageSize() {
        return window.matchMedia(COMPACT_GRID_QUERY).matches ? COMPACT_PAGE_SIZE : DESKTOP_PAGE_SIZE;
    }
    const state = {
        type: '', page: 1, pageSize: preferredPageSize(), keyword: '', category: '', renderedType: '', renderedCategory: '',
        payload: null, requestId: 0, detailController: null,
        detailHost: null, openingDetailId: '', playerFrame: null, playerFrameReady: false, playerFailed: false, pendingEpisode: null, detailCleanup: null,
    };
    const catalogCache = new Map();
    const catalogRequests = new Map();
    const catalogControllers = new Map();
    const preconnectedOrigins = new Set();
    let coverObserver = null;
    let coverCleanup = null;
    function retiredCatalogCategory(type, category) {
        return type === 'adult' && String(category || '').replace(/\s+/g, '') === '短视频';
    }
    function visibleCatalogPayload(type, payload) {
        if (type !== 'adult')
            return payload;
        return { ...payload,
            items: (Array.isArray(payload.items) ? payload.items : []).filter(item => !retiredCatalogCategory(type, item?.category)),
            categories: (Array.isArray(payload.categories) ? payload.categories : []).filter(category => !retiredCatalogCategory(type, category)),
        };
    }
    function viewStorageKey(type = state.type) {
        return `ng:catalog:view:${new URLSearchParams(location.search).get('site') || location.host}:${type}`;
    }
    function saveCatalogView() {
        try {
            sessionStorage.setItem(viewStorageKey(), JSON.stringify({ page: state.page, category: state.category, keyword: state.keyword }));
        }
        catch (_) { }
    }
    function restoreCatalogView() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(viewStorageKey()) || 'null');
            if (!saved || typeof saved !== 'object')
                return;
            state.page = Number.isSafeInteger(saved.page) && saved.page > 0 && saved.page <= 10000 ? saved.page : 1;
            state.category = typeof saved.category === 'string' ? saved.category.slice(0, 120) : '';
            state.keyword = typeof saved.keyword === 'string' ? saved.keyword.slice(0, 120) : '';
            if (retiredCatalogCategory(state.type, state.category)) {
                state.category = '';
                state.page = 1;
            }
        }
        catch (_) { }
    }
    let detailEscapeHandler = null;
    let detailReturnFocus = null;
    let pageSizeResizeTimer = 0;
    let playerInterfaceWarmed = false;
    let playerHlsWarmed = false;
    window.__NG_CATALOG_RUNTIME_VERSION__ = PLAYER_RUNTIME_VERSION;
    window.__NG_CATALOG_V12__ = true;
    function preconnectCatalogMedia(items) {
        for (const item of Array.isArray(items) ? items : []) {
            if (preconnectedOrigins.size >= 2)
                break;
            let origin = '';
            try {
                origin = new URL(item?.cover || '', location.href).origin;
            }
            catch (_) { }
            if (!origin || origin === location.origin || preconnectedOrigins.has(origin))
                continue;
            preconnectedOrigins.add(origin);
            const link = document.createElement('link');
            link.rel = 'preconnect';
            link.href = origin;
            link.crossOrigin = 'anonymous';
            document.head.appendChild(link);
        }
    }
    function trackPlayback(event, type, detail) {
        if (typeof window.NGTrackEvent === 'function') {
            window.NGTrackEvent(event, `${type || 'movies'}|${String(detail || '').slice(0, 120)}`);
        }
    }
    function make(tag, className, value = '') {
        const node = document.createElement(tag);
        if (className)
            node.className = className;
        if (value)
            node.textContent = value;
        return node;
    }
    function browserPlaybackEpisode(episode, index) {
        const url = String(episode?.url || '');
        return {
            label: episode?.label || `第${String(index + 1).padStart(2, '0')}集`,
            url,
            delivery: 'browser',
            provider: /^tmplayer:[A-Za-z0-9_-]{16,128}$/.test(url) ? 'bkplayer' : '',
        };
    }
    function showCatalogNotice(message) {
        const panel = document.getElementById(PANEL_ID);
        const shell = panel?.querySelector(':scope > .collector-catalog-shell');
        if (!shell)
            return;
        let notice = panel.querySelector('.collector-refresh-notice');
        if (!notice) {
            notice = make('div', 'collector-refresh-notice');
            notice.setAttribute('role', 'alert');
            shell.insertBefore(notice, shell.querySelector(':scope > .collector-results'));
        }
        notice.textContent = message || '操作失败，请稍后重试';
        window.setTimeout(() => notice.isConnected && notice.remove(), 5000);
    }
    async function request(path, options = {}) {
        const controller = new AbortController();
        const forwardAbort = () => controller.abort();
        if (options.signal?.aborted)
            controller.abort();
        options.signal?.addEventListener?.('abort', forwardAbort, { once: true });
        const timer = window.setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetch(`${API_BASE}${path}`, {
                credentials: 'same-origin',
                cache: 'no-store',
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            });
            const payload = response.status === 204 ? {} : await response.json().catch((error) => {
                if (error?.name === 'AbortError')
                    throw error;
                if (response.ok)
                    throw new Error('服务器返回格式异常，请重试');
                return {};
            });
            if (!response.ok)
                throw new Error(payload.message || '内容加载失败');
            return payload;
        }
        catch (error) {
            if (error?.name === 'AbortError' && !options.signal?.aborted)
                throw new Error('内容接口响应超时，请重新加载');
            throw error;
        }
        finally {
            window.clearTimeout(timer);
            options.signal?.removeEventListener?.('abort', forwardAbort);
        }
    }
    function catalogQuery(type, page = 1, pageSize = state.pageSize, keyword = '', category = '') {
        const params = new URLSearchParams({ page, pageSize });
        if (keyword)
            params.set('keyword', keyword);
        if (category)
            params.set('category', category);
        if (type === 'adult')
            params.set('age', '1');
        return params;
    }
    function catalogKey(type, page = 1, pageSize = state.pageSize, keyword = '', category = '') {
        return `${type === 'adult' ? 'adult-library-v2' : type}|${catalogQuery(type, page, pageSize, keyword, category).toString()}`;
    }
    function cachedCatalog(key) {
        let cached = catalogCache.get(key);
        if (!cached) {
            try {
                const saved = JSON.parse(sessionStorage.getItem(viewStorageKey() + ':payload') || 'null');
                if (saved?.key === key && saved.cachedAt <= Date.now() && Date.now() - saved.cachedAt < CACHE_TTL
                    && Array.isArray(saved.payload?.items) && saved.payload.items.length <= 100)
                    cached = saved;
            }
            catch (_) { }
        }
        if (!cached || Date.now() - cached.cachedAt >= CACHE_TTL) {
            catalogCache.delete(key);
            return null;
        }
        return cached.payload;
    }
    function fetchCatalog(type, page = 1, pageSize = state.pageSize, keyword = '', category = '', force = false) {
        const key = catalogKey(type, page, pageSize, keyword, category);
        const cached = force ? null : cachedCatalog(key);
        if (cached)
            return Promise.resolve(cached);
        if (catalogRequests.has(key))
            return catalogRequests.get(key);
        const params = catalogQuery(type, page, pageSize, keyword, category);
        const controller = new AbortController();
        catalogControllers.set(key, controller);
        const pending = request(`/public/collectors/${type}?${params.toString()}`, { signal: controller.signal })
            .then((payload) => {
            const cached = { payload, cachedAt: Date.now() };
            catalogCache.set(key, cached);
            try {
                const saved = JSON.stringify({ key, ...cached });
                if (saved.length < 160000)
                    sessionStorage.setItem(viewStorageKey(type) + ':payload', saved);
            }
            catch (_) { }
            while (catalogCache.size > 30)
                catalogCache.delete(catalogCache.keys().next().value);
            return payload;
        })
            .finally(() => {
            if (catalogControllers.get(key) === controller) {
                catalogRequests.delete(key);
                catalogControllers.delete(key);
            }
        });
        catalogRequests.set(key, pending);
        return pending;
    }
    function mountPanel() {
        let panel = document.getElementById(PANEL_ID);
        if (panel)
            return panel;
        const standaloneRoot = document.querySelector('[data-catalog-root]');
        const cards = document.getElementById('cardsScroll');
        if (!standaloneRoot && !cards?.parentNode)
            return null;
        panel = document.createElement('section');
        panel.id = PANEL_ID;
        panel.className = 'collector-catalog-panel';
        panel.hidden = true;
        if (standaloneRoot)
            standaloneRoot.appendChild(panel);
        else
            cards.parentNode.insertBefore(panel, cards.nextSibling);
        return panel;
    }
    function emptyView(title, description, kind = 'empty') {
        const empty = make('div', 'collector-empty');
        const visual = make('div', `collector-empty-icon is-${kind}`);
        visual.setAttribute('aria-hidden', 'true');
        empty.append(visual, make('h3', '', title), make('p', '', description));
        return empty;
    }
    function renderAgeGate(panel) {
        setCatalogRefreshing(panel, false);
        panel.setAttribute('aria-busy', 'false');
        panel.replaceChildren();
        const shell = make('div', 'collector-catalog-shell');
        const gate = make('div', 'collector-age-gate');
        gate.append(make('div', 'collector-age-icon', '18+'));
        gate.append(make('h3', '', '请先确认年龄'));
        gate.append(make('p', '', '本分类仅面向年满 18 周岁的成年人。确认前不会请求内容、封面或播放地址。请遵守所在地法律法规并理性浏览。'));
        const actions = make('div', 'collector-age-actions');
        const leave = make('button', 'is-quiet', '返回影音');
        leave.type = 'button';
        leave.addEventListener('click', () => location.assign('/media/'));
        const confirm = make('button', '', '我已年满 18 周岁');
        confirm.type = 'button';
        confirm.addEventListener('click', () => {
            localStorage.setItem(AGE_KEY, '1');
            loadCatalog();
        });
        actions.append(leave, confirm);
        gate.appendChild(actions);
        shell.appendChild(gate);
        panel.append(catalogHeading(), shell);
    }
    function renderLoading(panel) {
        setCatalogRefreshing(panel, false);
        panel.setAttribute('aria-busy', 'true');
        const shell = make('div', 'collector-catalog-shell');
        shell.setAttribute('role', 'status');
        shell.setAttribute('aria-label', '正在加载影片');
        const skeleton = make('div', 'collector-grid collector-skeleton-grid');
        skeleton.setAttribute('aria-hidden', 'true');
        for (let index = 0; index < 6; index += 1) {
            const card = make('div', 'collector-card collector-skeleton-card');
            card.append(make('div', 'collector-cover'), make('div', 'collector-skeleton-copy'));
            skeleton.appendChild(card);
        }
        shell.appendChild(skeleton);
        panel.replaceChildren(catalogHeading(), shell);
    }
    function cardDisplayTitle(value) {
        const title = String(value || '').replace(/\s+/g, ' ').trim();
        const matchup = title.match(/(?:联赛|杯赛|比赛)\s+(.+?\s*(?:VS|vs|Vs|对阵)\s*.+)$/);
        if (!matchup?.[1])
            return title || '未命名内容';
        return matchup[1].replace(/\s*(?:VS|vs|Vs|对阵)\s*/g, ' VS ');
    }
    function normalizedCardStatus(item) {
        const remarks = String(item?.remarks || '').replace(/\s+/g, ' ').trim();
        const updated = remarks.match(/更新(?:至|第)?\s*0*(\d+)\s*集/i);
        const episodeCount = Number(item?.episodeCount);
        if (updated) {
            const current = Math.max(1, Number(updated[1]));
            return { badge: `更新至 ${current} 集`, episodeText: '' };
        }
        const badge = /^(?:正片|HD|4K|完结|连载中)$/i.test(remarks) ? remarks : '';
        return {
            badge,
            episodeText: Number.isFinite(episodeCount) && episodeCount > 0 ? `${Math.floor(episodeCount)} 集` : '',
        };
    }
    function detailHref(id, source) {
        const url = new URL(location.href);
        url.searchParams.set('detail', String(id));
        if (source) url.searchParams.set('source', String(source));
        else url.searchParams.delete('source');
        return `${url.pathname}${url.search}${url.hash}`;
    }
    function cardFor(item) {
        const card = make('a', 'collector-card');
        card.href = detailHref(item.id, item.source);
        card.setAttribute('aria-label', `查看 ${item.title || '内容'}`);
        const cover = make('div', 'collector-cover');
        if (item.cover) {
            const image = document.createElement('img');
            image.dataset.coverSrc = item.cover;
            if (item.thumbnailUrl) {
                try {
                    const thumb = new URL(item.thumbnailUrl, location.origin);
                    if (thumb.origin === location.origin && /^\/api\/public\/collectors\/(movies|adult)\//.test(thumb.pathname)) {
                        thumb.searchParams.set('size', window.devicePixelRatio > 1 ? '320' : '160');
                        thumb.searchParams.set('wait', '1');
                        image.dataset.coverSrc = thumb.href;
                        image.dataset.coverFallback = item.cover;
                    }
                }
                catch (_) { }
            }
            image.alt = item.title || '';
            image.loading = 'eager';
            image.decoding = 'async';
            image.fetchPriority = 'low';
            image.referrerPolicy = 'no-referrer';
            image.addEventListener('load', () => cover.classList.add('is-ready'));
            image.addEventListener('error', () => {
                const fallback = image.dataset.coverFallback;
                if (fallback) {
                    delete image.dataset.coverFallback;
                    image.src = fallback;
                    return;
                }
                image.remove();
                cover.classList.add('is-empty');
            });
            cover.appendChild(image);
        }
        else {
            cover.classList.add('is-empty');
        }
        const status = normalizedCardStatus(item);
        if (status.badge)
            cover.appendChild(make('span', 'collector-remarks', status.badge));
        const copy = make('div', 'collector-card-copy');
        const title = make('strong', '', cardDisplayTitle(item.title));
        title.title = item.title || '未命名内容';
        copy.append(title);
        copy.append(make('span', '', [item.category, item.year, status.episodeText].filter(Boolean).join(' · ') || '点击查看'));
        card.append(cover, copy);
        card.addEventListener('click', (event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            openDetail(item.id, { trigger: card, source: item.source });
        }, true);
        return card;
    }
    function observeCatalogCovers(panel) {
        coverObserver?.disconnect();
        coverCleanup?.();
        const connection = navigator.connection || {};
        const limit = connection.saveData || /^(slow-2g|2g|3g)$/.test(connection.effectiveType || '') ? 2 : 4;
        const queue = [], active = new Map();
        let disposed = false;
        const drain = () => {
            if (disposed)
                return;
            while (active.size < limit && queue.length) {
                const image = queue.shift();
                if (!image.isConnected || !image.dataset.coverSrc)
                    continue;
                const done = () => {
                    image.removeEventListener('load', done);
                    image.removeEventListener('error', done);
                    active.delete(image);
                    drain();
                };
                active.set(image, done);
                image.addEventListener('load', done);
                image.addEventListener('error', done);
                image.src = image.dataset.coverSrc;
                delete image.dataset.coverSrc;
            }
        };
        coverCleanup = () => {
            disposed = true;
            queue.length = 0;
            for (const [image, done] of active) {
                image.removeEventListener('load', done);
                image.removeEventListener('error', done);
            }
            active.clear();
        };
        const load = (image) => {
            if (!image.dataset.coverSrc)
                return;
            queue.push(image);
            drain();
        };
        const images = panel.querySelectorAll('img[data-cover-src]');
        if (!('IntersectionObserver' in window)) {
            images.forEach(load);
            return;
        }
        coverObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting)
                    return;
                load(entry.target);
                coverObserver.unobserve(entry.target);
            });
        }, { rootMargin: '240px 0px' });
        images.forEach((image) => coverObserver.observe(image));
    }
    function toolbarFor(_payload) {
        const toolbar = make('form', 'collector-toolbar');
        const input = document.createElement('input');
        input.type = 'search';
        input.maxLength = 120;
        input.placeholder = '搜索片名或演员';
        input.value = state.keyword;
        input.setAttribute('aria-label', '搜索内容');
        const button = make('button', '', '搜索');
        button.type = 'submit';
        toolbar.append(input, button);
        const search = (event) => {
            event.preventDefault();
            state.keyword = input.value.trim().slice(0, 120);
            state.page = 1;
            loadCatalog();
        };
        toolbar.addEventListener('submit', search);
        input.addEventListener('search', search);
        return toolbar;
    }
    function revealActiveCategory(behavior = 'smooth') {
        window.requestAnimationFrame(() => {
            const active = document.querySelector(`#${PANEL_ID} .collector-category-tab.is-active`);
            active?.scrollIntoView({ behavior, block: 'nearest', inline: 'center' });
        });
    }
    function syncCategorySelection(scope, category) {
        scope?.querySelectorAll?.('.collector-category-tab').forEach((button) => {
            const selected = (button.dataset.category || '') === category;
            button.classList.toggle('is-active', selected);
            button.setAttribute('aria-selected', selected ? 'true' : 'false');
            button.tabIndex = selected ? 0 : -1;
        });
    }
    function setCatalogRefreshing(panel, refreshing) {
        panel.classList.toggle('is-refreshing', refreshing);
        if (refreshing)
            panel.setAttribute('aria-busy', 'true');
        else
            panel.removeAttribute('aria-busy');
        const shell = panel.querySelector(':scope > .collector-catalog-shell');
        let indicator = shell?.querySelector(':scope > .collector-refresh-indicator');
        if (refreshing && shell && !indicator) {
            indicator = make('div', 'collector-refresh-indicator');
            indicator.setAttribute('role', 'status');
            indicator.setAttribute('aria-label', '正在更新内容');
            shell.prepend(indicator);
        }
        else if (!refreshing) {
            indicator?.remove();
        }
    }
    function categoryFilters(payload) {
        const region = make('nav', 'collector-category-filters ng-category-rail');
        region.setAttribute('aria-label', '视频分类筛选');
        const list = make('div', 'collector-category-list ng-category-track');
        list.setAttribute('role', 'tablist');
        list.setAttribute('aria-label', '左右滑动查看更多视频分类');
        const categoryAliases = new Map([
            ['韩国剧', '韩剧'], ['日本剧', '日剧'], ['台剧', '台湾剧'], ['香港剧', '港剧'], ['记录片', '纪录片'],
        ]);
        const adultCategory = /(?:伦理|三级|写真|成人|无码|有码|激情|色情)/i;
        const seenLabels = new Set();
        const categories = ['', ...(payload.categories || [])].filter((category) => {
            if (retiredCatalogCategory(state.type, category))
                return false;
            if (state.type === 'movies' && adultCategory.test(String(category)))
                return false;
            const label = categoryAliases.get(category) || category || '全部';
            if (seenLabels.has(label))
                return false;
            seenLabels.add(label);
            return true;
        });
        categories.forEach((category) => {
            const selected = category === state.category;
            const button = make('button', `collector-category-tab ng-category-item${selected ? ' is-active' : ''}`);
            button.type = 'button';
            button.setAttribute('role', 'tab');
            button.setAttribute('aria-selected', selected ? 'true' : 'false');
            const labelText = categoryAliases.get(category) || category || '全部';
            button.setAttribute('aria-label', `${labelText}分类`);
            button.title = labelText;
            button.dataset.category = category;
            button.append(make('span', 'collector-category-label', labelText));
            button.addEventListener('click', async () => {
                if (state.category === category) {
                    revealActiveCategory();
                    return;
                }
                state.category = category;
                state.page = 1;
                syncCategorySelection(region, category);
                await loadCatalog();
                revealActiveCategory();
            });
            list.appendChild(button);
        });
        region.append(list);
        return region;
    }
    function catalogHeading() {
        if (document.body.dataset.catalogPage)
            return document.createDocumentFragment();
        const heading = make('div', 'collector-page-heading section');
        const title = make('h2', 'pk16-category-title collector-page-title', state.type === 'adult' ? '深夜福利 / 限时精选' : '在线电影 / 海量片库');
        heading.append(title);
        return heading;
    }
    function catalogResults(payload) {
        const results = make('div', 'collector-results');
        if (!payload.enabled) {
            results.appendChild(emptyView('分类暂未开放', '请管理员在后台“采集配置”中启用此来源并执行一次采集。', 'disabled'));
        }
        else if (!payload.items?.length) {
            results.appendChild(emptyView('暂时没有内容', '采集源已经启用，请管理员执行一次采集；如已采集，可尝试清空搜索条件。'));
        }
        else {
            const grid = make('div', 'collector-grid');
            payload.items.forEach((item) => grid.appendChild(cardFor(item)));
            results.appendChild(grid);
            const totalPages = Math.max(1, Math.ceil(payload.total / payload.pageSize));
            const pagination = make('nav', 'collector-pagination');
            pagination.setAttribute('aria-label', '影视列表分页');
            const previous = make('button', 'collector-page-previous', '上一页');
            previous.type = 'button';
            previous.disabled = state.page <= 1;
            previous.addEventListener('click', () => { state.page -= 1; loadCatalog(true); });
            const next = make('button', 'collector-page-next', '下一页');
            next.type = 'button';
            next.disabled = state.page >= totalPages;
            next.addEventListener('click', () => { state.page += 1; loadCatalog(true); });
            pagination.appendChild(previous);
            const pageNumbers = make('div', 'collector-page-numbers');
            const pages = [];
            if (totalPages <= 7) {
                for (let page = 1; page <= totalPages; page += 1)
                    pages.push(page);
            }
            else {
                pages.push(1);
                const start = Math.max(2, Math.min(state.page - 2, totalPages - 4));
                const end = Math.min(totalPages - 1, start + 4);
                if (start > 2)
                    pages.push('ellipsis');
                for (let page = start; page <= end; page += 1)
                    pages.push(page);
                if (end < totalPages - 1)
                    pages.push('ellipsis');
                pages.push(totalPages);
            }
            pages.forEach((page) => {
                if (page === 'ellipsis') {
                    pageNumbers.appendChild(make('span', 'collector-page-ellipsis', '…'));
                    return;
                }
                const pageButton = make('button', `collector-page-number${page === state.page ? ' is-current' : ''}`, String(page));
                pageButton.type = 'button';
                pageButton.setAttribute('aria-label', `第 ${page} 页`);
                if (page === state.page)
                    pageButton.setAttribute('aria-current', 'page');
                pageButton.addEventListener('click', () => { state.page = page; loadCatalog(true); });
                pageNumbers.appendChild(pageButton);
            });
            const pageSummary = make('span', 'collector-page-summary', `${state.page} / ${totalPages}`);
            pageSummary.setAttribute('aria-label', `第 ${state.page} 页，共 ${totalPages} 页`);
            pageSummary.setAttribute('aria-current', 'page');
            pagination.append(pageNumbers, pageSummary, next);
            const pageJump = make('form', 'collector-page-jump');
            const pageInput = document.createElement('input');
            pageInput.type = 'number';
            pageInput.min = '1';
            pageInput.max = String(totalPages);
            pageInput.inputMode = 'numeric';
            pageInput.setAttribute('aria-label', '跳转页码');
            pageInput.placeholder = '页码';
            const pageSubmit = make('button', '', '跳转');
            pageSubmit.type = 'submit';
            pageJump.append(pageInput, pageSubmit);
            pageJump.addEventListener('submit', (event) => {
                event.preventDefault();
                const page = Math.min(totalPages, Math.max(1, Math.floor(Number(pageInput.value) || 1)));
                state.page = page;
                loadCatalog(true);
            });
            pagination.appendChild(pageJump);
            results.appendChild(pagination);
        }
        return results;
    }
    function renderCatalog(panel, payload) {
        const categorySignature = JSON.stringify(payload.categories || []);
        let shell = panel.querySelector(':scope > .collector-catalog-shell');
        const reuseShell = shell?.dataset.collectorType === state.type;
        if (!reuseShell) {
            shell = make('div', 'collector-catalog-shell');
            shell.dataset.collectorType = state.type;
            shell.dataset.categorySignature = categorySignature;
            shell.append(categoryFilters(payload), toolbarFor(payload), catalogResults(payload));
            panel.replaceChildren(catalogHeading(), shell);
        }
        else {
            if (shell.dataset.categorySignature !== categorySignature) {
                shell.querySelector(':scope > .collector-category-filters')?.replaceWith(categoryFilters(payload));
                shell.dataset.categorySignature = categorySignature;
            }
            const nextResults = catalogResults(payload);
            const previousResults = shell.querySelector(':scope > .collector-results');
            if (previousResults)
                previousResults.replaceWith(nextResults);
            else
                shell.appendChild(nextResults);
        }
        state.renderedType = state.type;
        state.renderedCategory = state.category;
        syncCategorySelection(shell, state.category);
        setCatalogRefreshing(panel, false);
        revealActiveCategory('auto');
        observeCatalogCovers(panel);
    }
    async function loadCatalog(scroll = false, force = false) {
        const panel = mountPanel();
        if (!panel || !state.type)
            return;
        const nextPageSize = preferredPageSize();
        if (state.pageSize !== nextPageSize) {
            state.pageSize = nextPageSize;
            state.page = 1;
        }
        const requestId = ++state.requestId;
        const type = state.type;
        const page = state.page;
        const keyword = state.keyword;
        const category = state.category;
        const key = catalogKey(type, page, state.pageSize, keyword, category);
        for (const [pendingKey, controller] of catalogControllers) {
            if (pendingKey === key)
                continue;
            controller.abort();
            catalogControllers.delete(pendingKey);
            catalogRequests.delete(pendingKey);
        }
        const cached = force ? null : cachedCatalog(key);
        const shell = panel.querySelector(':scope > .collector-catalog-shell');
        const keepCurrentView = shell?.dataset.collectorType === type;
        if (!cached && !keepCurrentView)
            renderLoading(panel);
        else if (!cached) {
            syncCategorySelection(panel, category);
            setCatalogRefreshing(panel, true);
        }
        try {
            const payload = visibleCatalogPayload(type, cached || await fetchCatalog(type, page, state.pageSize, keyword, category, force));
            if (requestId !== state.requestId || state.type !== type)
                return;
            if (payload.requiresAgeConfirmation)
                return renderAgeGate(panel);
            if (category && Array.isArray(payload.categories) && !payload.categories.includes(category)) {
                state.category = '';
                state.page = 1;
                return loadCatalog(scroll);
            }
            state.payload = payload;
            saveCatalogView();
            preconnectCatalogMedia(payload.items);
            renderCatalog(panel, payload);
            const detailId = new URL(location.href).searchParams.get('detail');
            if (detailId && !state.detailHost)
                void openDetail(detailId, { syncUrl: false });
            if (scroll)
                panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        catch (error) {
            if (requestId !== state.requestId)
                return;
            setCatalogRefreshing(panel, false);
            if (keepCurrentView) {
                state.category = state.renderedCategory;
                syncCategorySelection(panel, state.category);
                showCatalogNotice(error.message || '内容更新失败，请稍后重试');
                return;
            }
            panel.replaceChildren();
            const shell = make('div', 'collector-catalog-shell');
            const failed = emptyView('加载失败', error.message || '请稍后重试', 'error');
            const retry = make('button', 'collector-retry', '重新加载');
            retry.type = 'button';
            retry.addEventListener('click', () => loadCatalog(false, true));
            failed.appendChild(retry);
            shell.appendChild(failed);
            panel.append(catalogHeading(), shell);
        }
    }
    function stopCompetingMedia(activeMedia = null) {
        window.dispatchEvent(new CustomEvent('ng-exclusive-media-start', { detail: { kind: 'video' } }));
        document.querySelectorAll('audio, video').forEach((media) => {
            if (media === activeMedia)
                return;
            try {
                media.pause();
            }
            catch (_) { }
            if (media.id === 'musicAudio')
                return;
            try {
                media.muted = true;
            }
            catch (_) { }
            const obsoleteShell = media.closest('.popup-overlay,.collector-detail-overlay,.ng-home-popup,.ngpv4-overlay,.ngpl5-overlay,.ngv10p-overlay');
            if (!obsoleteShell && media.tagName !== 'AUDIO')
                return;
            try {
                media.removeAttribute('src');
                media.querySelectorAll('source').forEach((source) => source.remove());
                media.load();
            }
            catch (_) { }
        });
    }
    function cleanupStalePlayerOverlays() {
        const staleRoots = new Set(document.querySelectorAll('.ngv10p-overlay,.ngpl5-overlay,.ngpv4-overlay,.collector-detail-overlay,.popup-overlay,.ng-home-popup'));
        document.querySelectorAll('.popup-modal').forEach((node) => {
            staleRoots.add(node.closest('.popup-overlay,.collector-detail-overlay,.ng-home-popup') || node);
        });
        staleRoots.forEach((overlay) => {
            overlay.querySelectorAll('video, audio').forEach((media) => {
                try {
                    media.pause();
                }
                catch (_) { }
                try {
                    media.removeAttribute('src');
                    media.querySelectorAll('source').forEach((source) => source.remove());
                    media.load();
                }
                catch (_) { }
            });
            overlay.dispatchEvent(new Event('ng-player-destroy'));
            overlay.remove();
        });
    }
    const PLAYER_V12_CSS = `
    /* Global dialog rules cannot cross this closed shadow root. Use the solid
       theme anchor here, never the translucent page-card surface tokens. */
    :host{all:initial;--player-panel:var(--ng-panel-solid,#fff);--player-text:var(--ng-ink,var(--text,#101828));--player-muted:var(--ng-muted,var(--muted,#667085));--player-line:var(--ng-line,var(--line,#e4eaf2));--player-accent:var(--ng-accent,var(--primary,#2f6bff));--player-control:var(--ng-control,var(--player-panel));--player-hover:var(--ng-control-hover,var(--player-panel));--player-soft:color-mix(in srgb,var(--player-panel) 94%,var(--player-accent) 6%);position:fixed;inset:0;z-index:220;color:var(--player-text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
    *{box-sizing:border-box}button{font:inherit}button:focus-visible{outline:3px solid var(--ng-focus-ring,var(--player-accent));outline-offset:2px}
    .overlay{position:fixed;inset:0;display:grid;place-items:center;padding:max(16px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));background:var(--ng-modal-overlay,rgba(2,7,20,.68))}
    .dialog{width:min(1180px,calc(100vw - 32px));height:min(720px,calc(100dvh - 32px));min-height:460px;display:grid;grid-template-columns:minmax(0,1fr) 360px;overflow:hidden;border:1px solid var(--player-line);border-radius:24px;background:var(--ng-surface-decor),var(--player-panel);box-shadow:var(--ng-shadow,var(--shadow,0 24px 64px rgba(0,0,0,.24)))}
    .player-pane{min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--player-panel)}
    .head{min-height:86px;padding:18px 22px;display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid var(--player-line);background:var(--ng-surface-decor),var(--player-panel)}
    .heading{min-width:0}.kicker{display:block;margin-bottom:5px;color:var(--player-accent);font-size:13px;font-weight:800;letter-spacing:.08em}.player-title{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:20px;font-weight:800}
    .close{position:relative;display:flex;flex:0 0 44px;width:44px;height:44px;min-width:44px;min-height:44px;align-items:center;justify-content:center;padding:0;border:1px solid color-mix(in srgb,var(--player-text) 12%,var(--player-panel));border-radius:50%;background:color-mix(in srgb,var(--player-panel) 96%,var(--player-text) 4%);color:color-mix(in srgb,var(--player-text) 82%,var(--player-panel));font-size:0;line-height:0;cursor:pointer;box-shadow:0 1px 2px color-mix(in srgb,var(--player-text) 6%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 24%,transparent);-webkit-tap-highlight-color:transparent;transition:background-color .16s ease,border-color .16s ease,color .16s ease,box-shadow .16s ease,transform .16s ease}
    .close::before{content:"";display:block;flex:0 0 18px;width:18px;height:18px;background:currentColor;-webkit-mask:url('/static/home/img/close-solid.svg') center/contain no-repeat;mask:url('/static/home/img/close-solid.svg') center/contain no-repeat;pointer-events:none}
    @media(hover:hover) and (pointer:fine){.close:hover{border-color:color-mix(in srgb,var(--player-accent) 32%,var(--player-panel));color:var(--player-accent);background:color-mix(in srgb,var(--player-panel) 94%,var(--player-accent) 6%)}}
    .close:active{transform:scale(.94)}
    .close:focus-visible{outline:2px solid var(--player-accent);outline-offset:3px}
    .frame-wrap{position:relative;min-height:0;flex:1 1 auto;background:#000}.frame{display:block;width:100%;height:100%;border:0;background:#000}
    .note{min-height:46px;padding:12px 20px;display:flex;align-items:center;color:var(--player-muted);background:var(--player-panel);font-size:13px;border-top:1px solid var(--player-line)}
    .info{min-width:0;min-height:0;overflow:auto;padding:22px;background:var(--player-panel);scrollbar-width:thin;scrollbar-color:var(--player-line) transparent}
    .overview{display:grid;grid-template-columns:76px minmax(0,1fr);gap:15px;align-items:center;padding-bottom:20px;border-bottom:1px solid var(--player-line)}
    .poster{width:76px;aspect-ratio:2/3;overflow:hidden;border-radius:13px;border:1px solid var(--player-line);background:var(--player-soft)}.poster img{width:100%;height:100%;display:block;object-fit:cover}.poster.empty:after{content:"暂无封面";height:100%;display:grid;place-items:center;padding:6px;text-align:center;color:var(--player-muted);font-size:11px}
    h3,h4,p{margin:0}h3{font-size:24px;line-height:1.25;overflow-wrap:anywhere}.meta{display:flex;flex-wrap:wrap;gap:7px;margin-top:11px}.meta span{padding:5px 9px;border:1px solid var(--player-line);border-radius:999px;color:var(--player-muted);font-size:12px;overflow-wrap:anywhere}
    .section{margin-top:20px;padding:18px;border:1px solid var(--player-line);border-radius:17px;background:var(--player-soft)}.section-title{font-size:16px}.row{display:grid;grid-template-columns:48px minmax(0,1fr);gap:10px;margin-top:13px}.label{color:var(--player-accent);font-size:13px;font-weight:800}.description{color:var(--player-muted);font-size:13px;line-height:1.75;overflow-wrap:anywhere}
    .episode-head{display:flex;align-items:center;justify-content:space-between;gap:12px}.count{color:var(--player-muted);font-size:12px}.episodes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin-top:14px}.episode,.more{min-height:42px;padding:8px;border:1px solid var(--player-line);border-radius:12px;background:var(--player-control);color:var(--player-text);cursor:pointer;overflow-wrap:anywhere}.episode:hover,.more:hover{border-color:var(--player-accent);background:var(--player-hover)}.episode.active{border-color:var(--player-accent);background:var(--ng-button,var(--player-accent));color:var(--ng-on-accent,#fff)}.more{width:100%;margin-top:11px}.empty-copy{margin-top:13px;color:var(--player-muted);font-size:13px}
    @media(max-width:900px){.overlay{align-items:center;padding:8px max(8px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left))}.dialog{width:min(620px,calc(100vw - 16px));height:auto;max-height:calc(100dvh - 16px);min-height:0;display:block;overflow:auto;border-radius:20px}.player-pane{min-height:0}.head{position:sticky;top:0;z-index:3;min-height:72px;padding:12px 14px}.player-title{font-size:17px}.close{flex-basis:44px;width:44px;height:44px}.frame-wrap{height:auto;aspect-ratio:16/9;flex:none}.frame{position:absolute;inset:0}.note{min-height:40px;padding:10px 14px}.info{overflow:visible;padding:16px}.overview{grid-template-columns:62px minmax(0,1fr)}.poster{width:62px}h3{font-size:20px}.section{margin-top:14px;padding:14px}.episodes{grid-template-columns:repeat(4,minmax(0,1fr))}}
    @media(max-width:430px){.episodes{grid-template-columns:repeat(3,minmax(0,1fr))}.dialog{border-radius:17px}.overlay{place-items:center}.info{padding:13px}.section{padding:13px}}
    @media(max-height:620px) and (min-width:901px){.dialog{height:calc(100dvh - 16px);min-height:0}.head{min-height:68px;padding:10px 18px}.note{min-height:38px;padding:8px 16px}}
    @media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}.close{transition:none}}
  `;
    function closeDetail({ restoreUrl = true } = {}) {
        state.openingDetailId = '';
        state.detailController?.abort();
        state.detailController = null;
        try {
            state.playerFrame?.contentWindow?.postMessage({ source: 'ng-player-v12', action: 'destroy' }, location.origin);
        }
        catch (_) { }
        if (typeof state.detailCleanup === 'function')
            state.detailCleanup();
        state.detailCleanup = null;
        state.playerFrame = null;
        state.playerFrameReady = false;
        state.playerFailed = false;
        state.pendingEpisode = null;
        if (window.NGMotion)
            window.NGMotion.remove(state.detailHost);
        else
            state.detailHost?.remove();
        state.detailHost = null;
        cleanupStalePlayerOverlays();
        document.body.classList.remove('ng-player-v12-open', 'ngv10p-open', 'ngpv4-open');
        if (detailEscapeHandler)
            document.removeEventListener('keydown', detailEscapeHandler);
        detailEscapeHandler = null;
        if (detailReturnFocus?.isConnected)
            detailReturnFocus.focus({ preventScroll: true });
        detailReturnFocus = null;
        if (restoreUrl) {
            const url = new URL(location.href);
            if (url.searchParams.has('detail') || url.searchParams.has('source')) {
                url.searchParams.delete('detail');
                url.searchParams.delete('source');
                history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
            }
        }
    }
    async function renderDetail(item, trigger = null) {
        closeDetail({ restoreUrl: false });
        cleanupStalePlayerOverlays();
        const host = document.createElement('ng-catalog-player-v12');
        const shadow = host.attachShadow({ mode: 'closed' });
        const style = document.createElement('style');
        style.textContent = PLAYER_V12_CSS;
        const overlay = make('div', 'overlay');
        const dialog = make('section', 'dialog');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        const playerPane = make('div', 'player-pane');
        const head = make('header', 'head');
        const heading = make('div', 'heading');
        heading.append(make('span', 'kicker', state.type === 'adult' ? '深夜福利' : '在线影院'), make('div', 'player-title', item.title || '在线播放'));
        const close = make('button', 'close');
        close.type = 'button';
        close.setAttribute('aria-label', '关闭播放页面');
        close.addEventListener('click', closeDetail);
        head.append(heading, close);
        const frameWrap = make('div', 'frame-wrap');
        const frame = document.createElement('iframe');
        frame.className = 'frame';
        frame.src = '/catalog-player-frame-v12.html?v=bkplayer-20261222-r1';
        if (/\.m3u8(?:$|[?#])/i.test(String(item.episodes?.[0]?.url || '')))
            frame.src += '&format=hls';
        frame.title = `${item.title || '影片'}播放器`;
        frame.loading = 'eager';
        frame.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
        const note = make('div', 'note', '正在初始化独立播放组件…');
        note.setAttribute('role', 'status');
        note.setAttribute('aria-live', 'polite');
        frameWrap.appendChild(frame);
        playerPane.append(head, frameWrap, note);
        const info = make('aside', 'info');
        const overview = make('section', 'overview');
        const poster = make('div', 'poster');
        if (item.cover) {
            const image = document.createElement('img');
            const listedItem = state.payload?.items?.find((entry) => String(entry.id) === String(item.id));
            let thumbnail = '';
            if (listedItem?.thumbnailUrl) {
                try {
                    const url = new URL(listedItem.thumbnailUrl, location.origin);
                    if (url.origin === location.origin && /^\/api\/public\/collectors\/(movies|adult)\//.test(url.pathname)) {
                        url.searchParams.set('size', window.devicePixelRatio > 1 ? '320' : '160');
                        url.searchParams.set('wait', '1');
                        thumbnail = url.href;
                    }
                }
                catch (_) { }
            }
            let usingThumbnail = Boolean(thumbnail);
            image.src = thumbnail || item.cover;
            image.alt = `${item.title || '影片'}封面`;
            image.loading = 'eager';
            image.decoding = 'async';
            image.fetchPriority = 'low';
            image.referrerPolicy = 'no-referrer';
            image.addEventListener('error', () => {
                if (usingThumbnail) {
                    usingThumbnail = false;
                    image.src = item.cover;
                    return;
                }
                poster.replaceChildren();
                poster.classList.add('empty');
            });
            poster.appendChild(image);
        }
        else
            poster.classList.add('empty');
        const overviewCopy = make('div', 'overview-copy');
        const title = make('h3', '', item.title || '未命名内容');
        const meta = make('div', 'meta');
        const metaValues = [item.category, item.year, item.area, item.remarks].filter(Boolean);
        (metaValues.length ? metaValues : ['在线播放']).forEach((value) => meta.appendChild(make('span', '', value)));
        overviewCopy.append(title, meta);
        overview.append(poster, overviewCopy);
        info.appendChild(overview);
        const details = make('section', 'section');
        details.appendChild(make('h4', 'section-title', '影片信息'));
        if (item.actor) {
            const actor = make('div', 'row');
            actor.append(make('span', 'label', '主演'), make('p', 'description', item.actor));
            details.appendChild(actor);
        }
        const summary = make('div', 'row');
        summary.append(make('span', 'label', '简介'), make('p', 'description', item.description || '暂无详细简介'));
        details.appendChild(summary);
        info.appendChild(details);
        const episodeSection = make('section', 'section');
        const episodeHead = make('div', 'episode-head');
        const episodeGrid = make('div', 'episodes');
        const playableEpisodes = (item.episodes || []).map((episode, index) => ({
            ...browserPlaybackEpisode(episode, index),
            catalog: { type: state.type, id: item.id, episode: index, age: state.type === 'adult' ? '1' : '' },
        }));
        const buttons = [];
        const sendEpisode = (episode, index) => {
            if (state.pendingEpisode === episode && !state.playerFailed)
                return;
            state.playerFailed = false;
            state.pendingEpisode = episode;
            buttons.forEach((button, buttonIndex) => button.classList.toggle('active', buttonIndex === index));
            note.textContent = `正在准备播放：${episode.label || '当前剧集'}`;
            stopCompetingMedia(null);
            if (state.playerFrameReady && frame.contentWindow) {
                frame.contentWindow.postMessage({ source: 'ng-player-v12', action: 'play', episode }, location.origin);
            }
            trackPlayback('video_play_request', state.type, String(episode.label || '播放'));
            trackPlayback('video_start', state.type, String(episode.label || '播放'));
        };
        playableEpisodes.forEach((episode, index) => {
            const button = make('button', 'episode', episode.label);
            button.type = 'button';
            if (index >= 12)
                button.hidden = true;
            button.addEventListener('click', () => sendEpisode(episode, index));
            episodeGrid.appendChild(button);
            buttons.push(button);
        });
        episodeHead.append(make('h4', 'section-title', '选集播放'), make('span', 'count', `${buttons.length} 集`));
        episodeSection.append(episodeHead, episodeGrid);
        if (!buttons.length)
            episodeSection.appendChild(make('div', 'empty-copy', '暂时没有可播放的剧集'));
        if (buttons.length > 12) {
            const more = make('button', 'more', `更多剧集（${buttons.length - 12}）`);
            more.type = 'button';
            more.setAttribute('aria-expanded', 'false');
            more.addEventListener('click', () => {
                const expanded = more.getAttribute('aria-expanded') === 'true';
                more.setAttribute('aria-expanded', String(!expanded));
                buttons.slice(12).forEach((button) => { button.hidden = expanded; });
                more.textContent = expanded ? `更多剧集（${buttons.length - 12}）` : '收起剧集';
            });
            episodeSection.appendChild(more);
        }
        info.appendChild(episodeSection);
        dialog.append(playerPane, info);
        overlay.appendChild(dialog);
        shadow.append(style, overlay);
        detailReturnFocus = trigger?.isConnected ? trigger : document.activeElement instanceof HTMLElement ? document.activeElement : null;
        state.detailHost = host;
        state.playerFrame = frame;
        state.playerFrameReady = false;
        const onMessage = (event) => {
            if (event.origin !== location.origin || event.source !== frame.contentWindow || event.data?.source !== 'ng-player-v12-frame')
                return;
            if (event.data.action === 'ready') {
                state.playerFrameReady = true;
                if (state.pendingEpisode)
                    frame.contentWindow.postMessage({ source: 'ng-player-v12', action: 'play', episode: state.pendingEpisode }, location.origin);
            }
            else if (event.data.action === 'playing') {
                state.playerFailed = false;
                note.textContent = state.pendingEpisode ? `正在播放：${state.pendingEpisode.label}` : '正在播放';
            }
            else if (event.data.action === 'embedded') {
                note.textContent = '正在请求 BKPlayer 自动播放…';
            }
            else if (event.data.action === 'autoplay-blocked') {
                note.textContent = '浏览器限制了自动播放，请点击播放器中的播放按钮';
            }
            else if (event.data.action === 'retrying') {
                state.playerFailed = false;
                note.textContent = '正在重新连接播放线路…';
            }
            else if (event.data.action === 'error') {
                state.playerFailed = true;
                note.textContent = event.data.message || '当前播放线路暂不可用';
                trackPlayback('video_error', state.type, 'playback-failed');
            }
            else if (event.data.action === 'first-frame') {
                const elapsed = Math.max(0, Math.min(120000, Number(event.data.elapsedMs) || 0));
                trackPlayback('video_first_frame', state.type, `${elapsed < 2000 ? 'fast' : elapsed < 5000 ? 'normal' : 'slow'}|${elapsed}ms`);
            }
            else if (event.data.action === 'buffering') {
                trackPlayback('video_buffering', state.type, 'waiting');
            }
            else if (event.data.action === 'source-switch') {
                trackPlayback('video_source_switch', state.type, 'backup');
            }
        };
        window.addEventListener('message', onMessage);
        state.detailCleanup = () => window.removeEventListener('message', onMessage);
        overlay.addEventListener('click', (event) => { if (event.target === overlay)
            closeDetail(); });
        host.addEventListener('keydown', (event) => {
            if (event.key !== 'Tab')
                return;
            const focusable = Array.from(shadow.querySelectorAll('button:not([disabled]):not([hidden]),iframe,[href]'))
                .filter((node) => !node.closest('[hidden]'));
            if (!focusable.length)
                return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && shadow.activeElement === first) {
                event.preventDefault();
                last.focus();
            }
            else if (!event.shiftKey && shadow.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });
        detailEscapeHandler = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeDetail();
            }
        };
        document.addEventListener('keydown', detailEscapeHandler);
        document.body.classList.add('ng-player-v12-open');
        document.body.appendChild(host);
        window.NGMotion?.enter(dialog);
        close.focus({ preventScroll: true });
        if (playableEpisodes[0])
            window.requestAnimationFrame(() => host.isConnected && sendEpisode(playableEpisodes[0], 0));
    }
    async function openDetail(id, { syncUrl = true, trigger = null, source = '' } = {}) {
        const normalizedId = String(id || '').trim();
        // 刷新或前进后退恢复时，source 从 URL 读取；卡片点击时由调用方传入
        if (!source) source = new URL(location.href).searchParams.get('source') || '';
        if (!normalizedId || state.openingDetailId === normalizedId || state.detailHost)
            return;
        state.openingDetailId = normalizedId;
        if (!playerInterfaceWarmed) {
            playerInterfaceWarmed = true;
            const preload = document.createElement('link');
            preload.rel = 'preload';
            preload.as = 'script';
            preload.href = '/vendor/mayi-artplayer/artplayer-5.3.0.min.js?v=1-h54ffaf7598b9';
            document.head.appendChild(preload);
        }
        const controller = new AbortController();
        state.detailController?.abort();
        state.detailController = controller;
        if (syncUrl)
            history.pushState(history.state, '', detailHref(normalizedId, source));
        try {
            const detailQuery = new URLSearchParams();
            if (state.type === 'adult') detailQuery.set('age', '1');
            if (source) detailQuery.set('source', String(source));
            const detailQs = detailQuery.toString();
            const item = await request(`/public/collectors/${state.type}/${encodeURIComponent(normalizedId)}${detailQs ? '?' + detailQs : ''}`, { signal: controller.signal });
            if (state.detailController !== controller || controller.signal.aborted)
                return;
            if (retiredCatalogCategory(state.type, item.category)) {
                state.detailController = null;
                state.openingDetailId = '';
                const target = new URL('/short-videos/', location.origin);
                target.searchParams.set('video', String(item.id || normalizedId));
                const site = new URLSearchParams(location.search).get('site');
                if (site && /^[A-Za-z0-9_-]{1,80}$/.test(site))
                    target.searchParams.set('site', site);
                location.assign(target.href);
                return;
            }
            if (/\.m3u8(?:$|[?#])/i.test(String(item.episodes?.[0]?.url || '')) && !playerHlsWarmed) {
                playerHlsWarmed = true;
                const preload = document.createElement('link');
                preload.rel = 'preload';
                preload.as = 'script';
                preload.href = '/vendor/hls-1.5.18.min.js';
                document.head.appendChild(preload);
            }
            state.detailController = null;
            state.openingDetailId = '';
            await renderDetail(item, trigger);
        }
        catch (error) {
            if (state.detailController !== controller || controller.signal.aborted)
                return;
            state.detailController = null;
            if (state.openingDetailId === normalizedId)
                state.openingDetailId = '';
            if (syncUrl)
                closeDetail();
            showCatalogNotice(error.message || '无法读取详情');
        }
    }
    function closeCatalog() {
        state.type = '';
        state.requestId += 1;
        catalogControllers.forEach((controller) => controller.abort());
        catalogControllers.clear();
        catalogRequests.clear();
        document.body.classList.remove('collector-catalog-mode');
        const panel = document.getElementById(PANEL_ID);
        if (panel)
            panel.hidden = true;
        closeDetail();
    }
    function openCatalog(type, button) {
        const panel = mountPanel();
        if (!panel)
            return;
        if (state.type && state.type !== type) {
            catalogControllers.forEach((controller) => controller.abort());
            catalogControllers.clear();
            catalogRequests.clear();
        }
        state.type = type;
        window.dispatchEvent(new CustomEvent('ng-section-change', { detail: { section: type } }));
        state.page = 1;
        state.pageSize = preferredPageSize();
        state.keyword = '';
        state.category = '';
        restoreCatalogView();
        document.body.classList.remove('lottery-inline-mode', 'trial-direct-mode');
        document.body.classList.add('collector-catalog-mode');
        panel.hidden = false;
        const navigation = button?.closest('.category-buttons');
        navigation?.querySelectorAll('.category-button').forEach((item) => {
            const active = item === button;
            item.classList.toggle('active', active);
            item.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        loadCatalog(false);
    }
    function syncCategories() {
        const navigation = document.querySelector('.category-buttons');
        if (!navigation)
            return false;
        let matched = 0;
        navigation.querySelectorAll('.category-button').forEach((button) => {
            const label = button.textContent.trim();
            if (label === '在线电影' || button.dataset.collectorType === 'movies') {
                button.dataset.collectorType = 'movies';
                matched += 1;
            }
            else if (label === '深夜福利') {
                button.dataset.collectorType = 'adult';
                matched += 1;
            }
        });
        return matched >= 2;
    }
    function categoryButtonFor(type) {
        return Array.from(document.querySelectorAll('.category-button')).find((button) => {
            if (button.dataset.collectorType === type)
                return true;
            const label = String(button.textContent || '').replace(/\s+/g, '');
            return type === 'movies' ? label.includes('在线影院') : label.includes('深夜福利');
        }) || null;
    }
    window.addEventListener('ng-open-catalog-v12', (event) => {
        const type = event.detail?.type;
        if (type !== 'movies' && type !== 'adult')
            return;
        const button = categoryButtonFor(type);
        if (button)
            openCatalog(type, button);
    });
    document.addEventListener('click', (event) => {
        const button = event.target.closest('.category-button');
        if (!button)
            return;
        const type = button.dataset.collectorType;
        if (type) {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            openCatalog(type, button);
        }
        else if (state.type) {
            closeCatalog();
        }
    }, true);
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape')
        closeDetail(); });
    window.addEventListener('popstate', () => {
        const id = new URL(location.href).searchParams.get('detail');
        if (!id)
            closeDetail({ restoreUrl: false });
        else if (state.type && !state.detailHost)
            void openDetail(id, { syncUrl: false });
    });
    window.addEventListener('pagehide', () => {
        closeDetail({ restoreUrl: false });
        coverObserver?.disconnect();
        coverCleanup?.();
        saveCatalogView();
        state.requestId += 1;
        catalogControllers.forEach((controller) => controller.abort());
        catalogControllers.clear();
        catalogRequests.clear();
        window.clearTimeout(pageSizeResizeTimer);
    });
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) {
            const panel = document.getElementById(PANEL_ID);
            if (panel)
                observeCatalogCovers(panel);
        }
        if (event.persisted && state.type && document.getElementById(PANEL_ID)?.getAttribute('aria-busy') === 'true')
            loadCatalog();
    });
    window.addEventListener('resize', () => {
        window.clearTimeout(pageSizeResizeTimer);
        pageSizeResizeTimer = window.setTimeout(() => {
            const nextPageSize = preferredPageSize();
            if (nextPageSize === state.pageSize)
                return;
            state.pageSize = nextPageSize;
            state.page = 1;
            const panel = document.getElementById(PANEL_ID);
            if (!state.type || !panel || panel.hidden)
                return;
            loadCatalog(false);
        }, 140);
    }, { passive: true });
    const standaloneType = document.body.dataset.catalogPage;
    if (standaloneType === 'movies' || standaloneType === 'adult') {
        openCatalog(standaloneType, null);
    }
    else {
        const observer = new MutationObserver(() => {
            if (syncCategories())
                observer.disconnect();
        });
        if (!syncCategories())
            observer.observe(document.documentElement, { childList: true, subtree: true });
    }
})();
