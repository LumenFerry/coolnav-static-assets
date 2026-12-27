(() => {
  'use strict';
  let booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    /* ENTRY_THEME_LEGACY_START */
    (() => {
        'use strict';
        const version = 'ai-b2454ee075f2', sourceVersion = 'ai-b2454ee075f2', keys = ["lottery", "trial", "home", "discover", "member", "service", "movie", "night", "music", "notice", "stage", "offer", "builder", "pilot", "overview", "robot", "history", "trend", "missing", "dragon", "telegram", "security", "copy", "search", "retry", "share", "login", "close", "rank", "arrow", "check", "heart", "comment", "camera", "upload", "edit"], flags = { "original": "333133133333131333331333333331331333", "cosmic": "131333333313313331333133133313313333", "aurora": "131113111111131311111111111131111113", "particles": "131333313333331313333313333331313313", "esports": "111111111111111111111111111111111111", "arcade": "111131331111111311111111111111111111", "gold": "333333333333331333331311333333313333", "botanical": "331333333313333333333333333333331113", "porcelain": "333313333333331333333331331133311333", "ink": "333333333333333333333333333333333333", "pearl": "333333333133331333331313333131311333", "ocean": "113133331333331333333313313331131313" };
        if (window.NGThemeImages?.version === version)
            return;
        function describe(value) { let u; try {
            u = new URL(value, location.href);
        }
        catch (_) {
            return null;
        } if (u.origin !== location.origin || u.username || u.password || u.hash || u.search !== '?v=' + sourceVersion)
            return null; const m = u.pathname.match(/^\/theme-detail\/([a-z]+)\/icon-([a-z-]+)\.webp$/); if (!m || !Object.prototype.hasOwnProperty.call(flags, m[1]))
            return null; const i = keys.indexOf(m[2]); if (i < 0)
            return null; const bits = +flags[m[1]][i], srcset = [64, 96].filter((_, j) => bits & (1 << j)).map(w => u.origin + u.pathname.replace('.webp', '-' + w + '.webp') + '?v=' + version + ' ' + w + 'w').concat(u.href + ' 144w').join(', '); return { src: u.href, srcset, width: 144, height: 144 }; }
        window.NGThemeImages = Object.freeze({ version, describe });
    })();
    (() => {
        'use strict';
        const SESSION_KEY = 'ng_color_mode_override';
        const SITE_HINT_STORAGE_KEY = 'ng-shell-site-hint:v1';
        const UI_THEMES = new Set(['original', 'cosmic', 'aurora', 'particles', 'esports', 'arcade', 'gold', 'botanical', 'porcelain', 'ink', 'pearl', 'ocean']);
        const DARK = 'dark';
        const LIGHT = 'light';
        const PUBLIC_UI_HREF = '/css/public-ui.css?v=79-hfcca542bb939';
        const boundFrames = new WeakSet();
        function normalizedSkin(value) {
            const key = String(value || '').trim().toLowerCase();
            return UI_THEMES.has(key) ? key : '';
        }
        function readCachedSkin() {
            const requestedSite = new URLSearchParams(location.search).get('site')?.trim() || '';
            const read = (getStorage) => {
                try {
                    const hint = JSON.parse(getStorage().getItem(SITE_HINT_STORAGE_KEY) || 'null');
                    if (requestedSite && hint?.id !== requestedSite)
                        return '';
                    return normalizedSkin(hint?.appearance?.defaultTheme || hint?.theme);
                }
                catch (_) {
                    return '';
                }
            };
            return read(() => sessionStorage) || read(() => localStorage);
        }
        function bootstrapSkin() {
            const root = document.documentElement;
            let serverSkin = '';
            try {
                serverSkin = normalizedSkin(getComputedStyle(root).getPropertyValue('--ng-site-skin'));
            }
            catch (_) { }
            const skin = serverSkin || readCachedSkin() || normalizedSkin(root.dataset.uiTheme) || 'original';
            root.dataset.uiTheme = skin;
            root.classList.toggle('ng-skin-active', skin !== 'original');
        }
        function syncDocumentTheme(doc, sourceDocument) {
            if (!doc?.documentElement || !sourceDocument?.documentElement)
                return;
            if (doc.documentElement.dataset.ngGameFixedAppearance
                || /^\/(?:control-center|site-admin)(?:\/|$)/.test(doc.location?.pathname || ''))
                return;
            const parentRoot = sourceDocument.documentElement;
            const root = doc.documentElement;
            root.dataset.theme = parentRoot.dataset.theme === DARK ? DARK : LIGHT;
            root.dataset.uiTheme = parentRoot.dataset.uiTheme || 'original';
            root.dataset.motion = parentRoot.dataset.motion || 'standard';
            root.style.colorScheme = root.dataset.theme;
            root.classList.toggle('ng-skin-active', root.dataset.uiTheme !== 'original');
            let base = doc.getElementById('ng-public-ui-base')
                || Array.from(doc.querySelectorAll('link[rel="stylesheet"]')).find((item) => {
                    try {
                        return new URL(item.href, doc.baseURI).pathname === '/css/public-ui.css';
                    }
                    catch (_) {
                        return false;
                    }
                });
            if (!base) {
                base = doc.createElement('link');
                base.id = 'ng-public-ui-base';
                base.rel = 'stylesheet';
                base.href = PUBLIC_UI_HREF;
                doc.head.appendChild(base);
            }
            else if (new URL(base.href, doc.baseURI).href !== new URL(PUBLIC_UI_HREF, doc.baseURI).href) {
                base.href = PUBLIC_UI_HREF;
            }
            doc.getElementById('ng-active-skin-stylesheet')?.remove();
            const source = sourceDocument.querySelector('link[data-ng-design-system]');
            let system = doc.querySelector('link[data-ng-design-system]');
            if (source && !system) {
                system = doc.createElement('link');
                system.rel = 'stylesheet';
                system.dataset.ngDesignSystem = '';
                system.href = source.href;
                doc.head.appendChild(system);
            }
        }
        function syncFrameTheme(frame) {
            try {
                syncDocumentTheme(frame.contentDocument, document);
            }
            catch (_) { }
        }
        function syncEmbeddedTheme() {
            if (window.parent === window)
                return;
            try {
                syncDocumentTheme(document, window.parent.document);
            }
            catch (_) { }
        }
        function bindFrame(frame) {
            if (!(frame instanceof HTMLIFrameElement) || boundFrames.has(frame))
                return;
            boundFrames.add(frame);
            frame.addEventListener('load', () => syncFrameTheme(frame));
            syncFrameTheme(frame);
        }
        function bindFrames(root = document) {
            if (root instanceof HTMLIFrameElement)
                bindFrame(root);
            root.querySelectorAll?.('iframe').forEach(bindFrame);
        }
        function syncFrames() {
            document.querySelectorAll('iframe').forEach(syncFrameTheme);
        }
        function automaticMode() {
            try {
                return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? DARK : LIGHT;
            }
            catch (_) {
                return LIGHT;
            }
        }
        function readSavedMode() {
            try {
                sessionStorage.removeItem(SESSION_KEY);
            }
            catch (_) {
                return '';
            }
            return '';
        }
        function fixedLightMode() {
            return document.documentElement.dataset.fixedColorMode === LIGHT;
        }
        function savedMode() {
            return fixedLightMode() ? LIGHT : automaticMode();
        }
        function syncThemeColor(mode) {
            const root = document.documentElement;
            const token = getComputedStyle(root).getPropertyValue('--ng-theme-color').trim();
            document.querySelector('meta[name="theme-color"]')?.setAttribute('content', token || (mode === DARK ? '#08111f' : '#2f6bff'));
        }
        function applyMode(mode, persist = false) {
            const fixed = fixedLightMode();
            const next = fixed ? LIGHT : mode === DARK ? DARK : LIGHT;
            document.documentElement.dataset.theme = next;
            document.documentElement.style.colorScheme = next;
            syncThemeColor(next);
            if (persist && !fixed) {
                try {
                    sessionStorage.setItem(SESSION_KEY, next);
                }
                catch (_) { }
            }
            syncFrames();
            window.dispatchEvent(new CustomEvent('ng-theme-change', { detail: { mode: next } }));
        }
        function mount() {
            if (!document.body)
                return;
            if (new URLSearchParams(location.search).has('embed')) {
                applyMode(savedMode());
                const connectParent = () => {
                    try {
                        window.parent.addEventListener('ng-theme-change', syncEmbeddedTheme);
                        window.parent.addEventListener('ng-ui-skin-change', syncEmbeddedTheme);
                    }
                    catch (_) { }
                    syncEmbeddedTheme();
                };
                const disconnectParent = () => {
                    try {
                        window.parent.removeEventListener('ng-theme-change', syncEmbeddedTheme);
                        window.parent.removeEventListener('ng-ui-skin-change', syncEmbeddedTheme);
                    }
                    catch (_) { }
                };
                window.addEventListener('pageshow', connectParent);
                window.addEventListener('pagehide', disconnectParent);
                connectParent();
                return;
            }
            const observer = new MutationObserver((records) => {
                records.forEach((record) => record.addedNodes.forEach((node) => {
                    bindFrames(node);
                }));
            });
            const observeFrames = () => {
                observer.observe(document.body, { childList: true, subtree: true });
                bindFrames();
            };
            window.addEventListener('pagehide', () => observer.disconnect());
            window.addEventListener('pageshow', observeFrames);
            observeFrames();
        }
        bootstrapSkin();
        applyMode(savedMode());
        window.NGThemeToggle = Object.freeze({
            applyMode,
            automaticMode,
            current: () => document.documentElement.dataset.theme === DARK ? DARK : LIGHT,
            hasSavedMode: () => Boolean(readSavedMode()),
        });
        const syncAutomaticMode = () => applyMode(automaticMode());
        const systemPreference = window.matchMedia?.('(prefers-color-scheme: dark)');
        if (systemPreference?.addEventListener)
            systemPreference.addEventListener('change', syncAutomaticMode);
        else
            systemPreference?.addListener?.(syncAutomaticMode);
        window.addEventListener('load', () => syncThemeColor(savedMode()), { once: true });
        window.addEventListener('pageshow', syncAutomaticMode);
        document.addEventListener('visibilitychange', () => { if (!document.hidden)
            syncAutomaticMode(); });
        window.addEventListener('ng-ui-skin-change', () => { syncThemeColor(savedMode()); syncFrames(); });
        if (document.readyState === 'loading')
            document.addEventListener('DOMContentLoaded', mount, { once: true });
        else
            mount();
    })();
    (() => {
        if (window !== window.top || !document.head)
            return;
        try {
            const context = String(new URLSearchParams(location.search).get('site') || '').trim();
            const value = JSON.parse(sessionStorage.getItem('ng-site-favicon:v1:' + encodeURIComponent(context || 'host')) || 'null');
            if (!value || value.version !== 1 || value.origin !== location.origin || value.context !== context
                || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(value.id || '') || context && value.id !== context
                || !Number.isFinite(value.cachedAt) || Date.now() < value.cachedAt || Date.now() - value.cachedAt > 12 * 60 * 60 * 1000
                || typeof value.href !== 'string' || value.href.length > 2048)
                return;
            const url = new URL(value.href, location.origin);
            if (!/^https?:$/.test(url.protocol) || url.username || url.password)
                return;
            for (const icon of document.querySelectorAll('link[rel~="icon"]')) {
                if (icon.href !== url.href)
                    icon.href = url.href;
                icon.removeAttribute('type');
                icon.removeAttribute('sizes');
            }
        }
        catch (_) { }
    })();
    (() => {
        'use strict';
        if (window.NGShellBootstrap || window !== window.top)
            return;
        const query = new URLSearchParams(location.search);
        const path = location.pathname.replace(/\/+$/, '') || '/';
        if (query.has('embed') || /^\/(?:control-center|site-admin|speed28|canada-trial|flight-game)(?:\/|$)/.test(path))
            return;
        if (!new Set(['/', '/home', '/lottery', '/game-hall', '/discover', '/service-center', '/service', '/member-profile', '/rank', '/daily-lottery', '/notice', '/notifications', '/stage', '/offers', '/media', '/movies', '/adult']).has(path))
            return;
        // Cross-document View Transitions stay disabled on public pages: a target
        // page without this opt-in aborts the transition and raises an unhandled
        // InvalidStateError. Keep only the rejection guards for legacy cached pages.
        for (const eventName of ['pageswap', 'pagereveal'])
            window.addEventListener(eventName, event => {
                for (const promise of ['ready', 'finished', 'updateCallbackDone'])
                    event.viewTransition?.[promise]?.catch(() => { });
            });
        const themes = new Set(['original', 'cosmic', 'aurora', 'particles', 'esports', 'arcade', 'gold', 'botanical', 'porcelain', 'ink', 'pearl', 'ocean']);
        const requested = String(query.get('site') || '').trim();
        const key = 'ng-shell-appearance:v1:' + encodeURIComponent(requested || 'host');
        const lifetime = 12 * 60 * 60 * 1000;
        const items = Object.freeze([
            { key: 'lottery', label: '开奖', href: '/lottery/' },
            { key: 'trial', label: '试玩', href: '/game-hall/' },
            { key: 'home', label: '主页', href: '/home/' },
            { key: 'discover', label: '发现', href: '/discover/' },
            { key: 'camera', label: '短视频', href: '/short-videos/' }
        ]);
        const criticalDockArtwork = { "/theme-icons-ai/arcade/discover.webp": ["a3d3e610167eb740", 256, 256, [96, 192]], "/theme-icons-ai/arcade/home.webp": ["96acd1eb4b894bd8", 256, 256, [96, 192]], "/theme-icons-ai/arcade/lottery.webp": ["1c3d007170cfbe85", 256, 256, [96, 192]], "/theme-icons-ai/arcade/service.webp": ["097b96bb7ad801ae", 256, 256, [96, 192]], "/theme-icons-ai/arcade/trial.webp": ["cebdfcec1ee3922f", 256, 256, [96, 192]], "/theme-icons-ai/aurora/discover.webp": ["bdc025d772f0b24c", 256, 256, [96, 192]], "/theme-icons-ai/aurora/home.webp": ["4465d41202029262", 256, 256, [96, 192]], "/theme-icons-ai/aurora/lottery.webp": ["c4a037ec7a59c92e", 256, 256, [96, 192]], "/theme-icons-ai/aurora/service.webp": ["4c71eed1e9761854", 256, 256, [96, 192]], "/theme-icons-ai/aurora/trial.webp": ["c5086582cdd0f457", 256, 256, [96, 192]], "/theme-icons-ai/cosmic/discover.webp": ["be151b7fbd25229c", 256, 256, [96, 192]], "/theme-icons-ai/cosmic/home.webp": ["53320fb24c8ddbe4", 256, 256, [96, 192]], "/theme-icons-ai/cosmic/lottery.webp": ["71fa43270cc5e636", 256, 256, [96, 192]], "/theme-icons-ai/cosmic/service.webp": ["67ffc96cca41d7c7", 256, 256, [96, 192]], "/theme-icons-ai/cosmic/trial.webp": ["e2d394ac89311728", 256, 256, [96, 192]], "/theme-icons-ai/esports/discover.webp": ["3047f90625a01030", 256, 256, [96, 192]], "/theme-icons-ai/esports/home.webp": ["d4439b2795de9bfd", 256, 256, [96, 192]], "/theme-icons-ai/esports/lottery.webp": ["93253f1402a69fb1", 256, 256, [96, 192]], "/theme-icons-ai/esports/service.webp": ["cc56c1e411f49bce", 256, 256, [96, 192]], "/theme-icons-ai/esports/trial.webp": ["730215acfd7cc826", 256, 256, [96, 192]], "/theme-icons-ai/gold/discover.webp": ["132eb2202031bbd1", 256, 256, [96, 192]], "/theme-icons-ai/gold/home.webp": ["28db508d01bc41a2", 256, 256, [96, 192]], "/theme-icons-ai/gold/lottery.webp": ["e04f4b55b92d4b0f", 256, 256, [96, 192]], "/theme-icons-ai/gold/service.webp": ["6ed3858bf3457d00", 256, 256, [96, 192]], "/theme-icons-ai/gold/trial.webp": ["ee1502f78561d4b8", 256, 256, [96, 192]], "/theme-icons-ai/original/discover.webp": ["9374206e9c6ecec5", 256, 256, [96, 192]], "/theme-icons-ai/original/home.webp": ["bee00a6fa7d3db26", 256, 256, [96, 192]], "/theme-icons-ai/original/lottery.webp": ["9c873e61209a31b4", 256, 256, [96, 192]], "/theme-icons-ai/original/service.webp": ["311c365de717757a", 256, 256, [96, 192]], "/theme-icons-ai/original/trial.webp": ["b08dc1e2f80eea73", 256, 256, [96, 192]], "/theme-icons-ai/particles/discover.webp": ["177bff390d277c48", 256, 256, [96, 192]], "/theme-icons-ai/particles/home.webp": ["bf9aac4acd87655f", 256, 256, [96, 192]], "/theme-icons-ai/particles/lottery.webp": ["766d965327d3435d", 256, 256, [96, 192]], "/theme-icons-ai/particles/service.webp": ["89a2fe7be4454c93", 256, 256, [96, 192]], "/theme-icons-ai/particles/trial.webp": ["71d6272ac13fab24", 256, 256, [96, 192]] };
        const clean = value => typeof value === 'string' ? value.trim().slice(0, 120) : '';
        function asset(value) {
            if (typeof value !== 'string' || value.length > 2048 || !value.trim())
                return '';
            try {
                const url = new URL(value, location.origin);
                return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
            }
            catch (_) {
                return '';
            }
        }
        function read() {
            try {
                const value = JSON.parse(sessionStorage.getItem(key) || 'null');
                if (!value || value.version !== 1 || value.origin !== location.origin || value.context !== requested
                    || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(value.id || '') || requested && value.id !== requested
                    || !Number.isFinite(value.cachedAt) || Date.now() < value.cachedAt || Date.now() - value.cachedAt > lifetime)
                    return null;
                return { id: value.id, name: clean(value.title), brandLogo: { light: asset(value.brandLogo?.light), dark: asset(value.brandLogo?.dark) }, theme: themes.has(value.theme) ? value.theme : '', artwork: value.artwork };
            }
            catch (_) {
                return null;
            }
        }
        function remember(site) {
            const id = clean(site?.id || site?.siteId);
            if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id) || requested && id !== requested || site?.status && site.status !== 'RUNNING')
                return;
            if (!site.brandLogo && !site.name && !site.content?.siteTitle)
                return;
            const theme = clean(site.appearance?.defaultTheme || site.theme);
            const title = clean(site.content?.siteTitle || site.name);
            const brandLogo = { light: asset(site.brandLogo?.light), dark: asset(site.brandLogo?.dark) }, artwork = Object.create(null);
            const sources = ['light', 'dark'].map(mode => brandLogo[mode] || '/reference-assets/ng-brand-' + mode + '-animated.webp').concat(items.map(item => '/theme-detail/' + (themes.has(theme) ? theme : 'original') + '/icon-' + (item.key === 'service' ? 'member' : item.key) + '.webp?v=ai-b2454ee075f2'));
            for (const source of sources) {
                const description = window.NGResponsiveImages?.describe?.(source);
                if (description?.srcset)
                    artwork[new URL(source, location.origin).href] = description.srcset;
            }
            const value = { version: 1, origin: location.origin, context: requested, id, title, brandLogo, theme: themes.has(theme) ? theme : '', artwork, cachedAt: Date.now() };
            try {
                sessionStorage.setItem(key, JSON.stringify(value));
            }
            catch (_) { }
        }
        function href(value) {
            const url = new URL(value, location.origin);
            if (requested)
                url.searchParams.set('site', requested);
            return url.pathname + url.search;
        }
        function paintImage(image, source, sizes, appearance) {
            const url = new URL(source, location.origin);
            const builtIn = url.origin === location.origin && criticalDockArtwork[url.pathname];
            const builtInSrcset = builtIn ? builtIn[3].map(width => '/responsive-assets/' + builtIn[0] + '-' + width + '.webp ' + width + 'w').concat(builtIn[3].includes(builtIn[1]) ? [] : [url.href + ' ' + builtIn[1] + 'w']).join(', ') : '';
            const themed = typeof window === 'undefined' ? null : window.NGThemeImages?.describe(source);
            const srcset = themed?.srcset || appearance?.artwork?.[url.href] || builtInSrcset;
            if (typeof srcset === 'string' && srcset.length <= 2048 && srcset.split(',').every(entry => {
                const match = entry.trim().match(/^(\S+) (\d{2,4})w$/);
                if (!match)
                    return false;
                try {
                    const candidate = new URL(match[1], location.origin);
                    return candidate.origin === location.origin && !candidate.username && !candidate.password && (candidate.href === url.href || /^\/responsive-assets\/[a-f0-9]{16}-\d{2,4}\.webp$/.test(candidate.pathname) || !!themed?.srcset.split(', ').includes(candidate.href + ' ' + match[2] + 'w'));
                }
                catch (_) {
                    return false;
                }
            })) {
                image.sizes = sizes;
                image.srcset = srcset;
                image.addEventListener('error', () => {
                    if (!image.hasAttribute('srcset'))
                        return;
                    image.removeAttribute('srcset');
                    image.removeAttribute('sizes');
                    image.src = source;
                }, { once: true });
            }
            image.src = source;
        }
        function activeKey() {
            const section = (query.get('section') || '').toLowerCase();
            if (path.startsWith('/lottery') || section === 'lottery')
                return 'lottery';
            if (['/media', '/movies', '/adult', '/music'].some(prefix => path.startsWith(prefix)) || ['movies', 'adult', 'music'].includes(section))
                return 'discover';
            if (path.startsWith('/game-hall'))
                return 'trial';
            if (path.startsWith('/short-videos'))
                return 'camera';
            if (path.startsWith('/service-center') || path.startsWith('/member-profile'))
                return 'discover';
            if (['/rank', '/daily-lottery', '/notifications', '/service', '/discover', '/notice', '/stage', '/offers'].some(prefix => path.startsWith(prefix)) || section === 'offers')
                return 'discover';
            return 'home';
        }
        function prepareMember() {
            const started = Date.now();
            let requestedLoad = false;
            return new Promise((resolve, reject) => {
                const check = () => {
                    if (window.NGMember) {
                        resolve();
                        return;
                    }
                    if (!requestedLoad && window.NGBrandHeader?.prepareMemberAuth) {
                        requestedLoad = true;
                        window.NGBrandHeader.prepareMemberAuth().then(check, reject);
                        return;
                    }
                    if (Date.now() - started >= 12000) {
                        reject(new Error('会员组件暂时无法加载'));
                        return;
                    }
                    setTimeout(check, 50);
                };
                check();
            });
        }
        function mount() {
            if (!document.body)
                return;
            const appearance = read();
            const theme = themes.has(document.documentElement.dataset.uiTheme) ? document.documentElement.dataset.uiTheme : 'original';
            let header = document.querySelector('[data-ng-shell-header]');
            if (!header?.firstElementChild) {
                header ||= document.createElement('header');
                header.className = 'ng-brand-header site-header';
                header.dataset.ngBrandHeader = '';
                header.dataset.ngShellHeader = '';
                header.setAttribute('aria-label', '站点品牌');
                header.innerHTML = '<div class="nav ng-brand-header__row"><div class="brand"><img class="brand-logo" hidden alt="" decoding="sync" fetchpriority="high"><span class="ng-brand-header__name"></span></div><button class="ng-member-entry" data-ng-shell-auth-placeholder type="button"><span class="ng-member-entry__visual" aria-hidden="true"></span><span class="ng-member-badge">登录/注册</span></button></div>';
                document.body.prepend(header);
                const image = header.querySelector('.brand-logo');
                const name = header.querySelector('.ng-brand-header__name');
                const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
                const source = appearance && (appearance.brandLogo[mode] || appearance.brandLogo[mode === 'dark' ? 'light' : 'dark'] || '/reference-assets/ng-brand-' + mode + '-animated.webp');
                name.textContent = appearance?.name || '导航站';
                if (source) {
                    paintImage(image, source, '(max-width: 720px) 189px, 252px', appearance);
                    image.alt = name.textContent;
                    image.hidden = false;
                    name.hidden = true;
                    image.addEventListener('error', () => { image.hidden = true; name.hidden = false; }, { once: true });
                }
                header.querySelector('[data-ng-shell-auth-placeholder]').addEventListener('click', async (event) => {
                    const button = event.currentTarget;
                    if (button.disabled)
                        return;
                    button.disabled = true;
                    button.setAttribute('aria-busy', 'true');
                    try {
                        await prepareMember();
                        if (window.NGMember?.getToken?.())
                            location.assign(href('/service-center/'));
                        else
                            window.NGMember?.openAuth?.();
                    }
                    catch (_) {
                        button.title = '暂时无法打开，请稍后重试';
                    }
                    finally {
                        button.disabled = false;
                        button.removeAttribute('aria-busy');
                    }
                });
            }
            if (!document.querySelector('.ng-bottom-nav')) {
                const nav = document.createElement('nav');
                nav.className = 'ng-bottom-nav';
                nav.setAttribute('aria-label', '主要功能');
                nav.dataset.iconTheme = theme;
                for (const item of items) {
                    const link = document.createElement('a');
                    link.className = 'ng-bottom-nav__item' + (item.key === 'home' ? ' ng-bottom-nav__item--home' : '');
                    link.href = href(item.href);
                    link.dataset.shellNav = item.key;
                    if (activeKey() === item.key)
                        link.setAttribute('aria-current', 'page');
                    const icon = document.createElement('span');
                    icon.className = 'ng-bottom-nav__icon ng-ai-icon--ready';
                    icon.dataset.shellIcon = item.key;
                    const image = document.createElement('img');
                    image.className = 'ng-ai-icon__image';
                    image.dataset.ngAiIcon = item.key === 'service' ? 'member' : item.key;
                    image.dataset.ngAiTheme = theme;
                    paintImage(image, '/theme-detail/' + (themes.has(theme) ? theme : 'original') + '/icon-' + (item.key === 'service' ? 'member' : item.key) + '.webp?v=ai-b2454ee075f2', '48px', appearance);
                    image.alt = '';
                    image.decoding = 'sync';
                    icon.append(image);
                    const label = document.createElement('span');
                    label.className = 'ng-bottom-nav__label';
                    label.textContent = item.label;
                    link.append(icon, label);
                    nav.append(link);
                }
                document.body.append(nav);
            }
            document.body.classList.add('ng-shell-bootstrap-ready', 'ng-app-shell-ready', 'ng-app-shell-' + activeKey());
        }
        window.NGShellBootstrap = Object.freeze({ read, remember, mount });
        if (document.body)
            mount();
        else {
            const observer = new MutationObserver(() => {
                if (!document.body)
                    return;
                observer.disconnect();
                mount();
            });
            observer.observe(document.documentElement, { childList: true });
        }
    })();
    
    /* ENTRY_THEME_LEGACY_END */
  }
  let link = document.querySelector('link[data-ng-theme-hint]');
  if (!link && !document.querySelector('script[data-ng-home-theme]')) { boot(); return; }
  const href = '/api/public/site-config?line_theme=secure-1&appearance_css=1';
  const root = document.documentElement;
  const key = 'ng-home-theme-hint:v1';
  const themes = new Set(['original', 'cosmic', 'aurora', 'particles', 'esports', 'arcade', 'gold', 'botanical', 'porcelain', 'ink', 'pearl', 'ocean']);
  const motions = new Set(['high', 'standard', 'low', 'off']);
  const explicit = new URLSearchParams(location.search).has('site');
  let cached = null;
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (!explicit && value?.version === 1 && value.origin === location.origin
      && value.href === href && themes.has(value.theme) && motions.has(value.motion)
      && Number.isFinite(value.at) && Date.now() >= value.at && Date.now() - value.at < 30_000) cached = value;
  } catch (_) { /* Storage denial keeps the original first-visit stylesheet. */ }

  function remember(theme, motion) {
    if (explicit || !themes.has(theme) || !motions.has(motion)) return;
    try { sessionStorage.setItem(key, JSON.stringify({ version: 1, origin: location.origin, href, theme, motion, at: Date.now() })); } catch (_) {}
  }
  function confirmed(site) {
    const theme = site?.appearance?.defaultTheme || site?.theme;
    const motion = site?.appearance?.motionLevel || 'standard';
    if (!themes.has(theme) || !motions.has(motion)) return false;
    if (cached && site === window.__NG_SITE_CONFIG__) {
      root.style.removeProperty('--ng-site-skin');
      root.style.removeProperty('--ng-site-motion');
    }
    remember(theme, motion);
    return true;
  }
  function loaded() {
    link.media = 'all';
    if (cached) {
      root.style.removeProperty('--ng-site-skin');
      root.style.removeProperty('--ng-site-motion');
    }
    const css = getComputedStyle(root);
    const theme = css.getPropertyValue('--ng-site-skin').trim();
    const motion = css.getPropertyValue('--ng-site-motion').trim();
    if (!cached) boot();
    if (!themes.has(theme) || !motions.has(motion)) return;
    if (window.__NG_SITE_CONFIG__) { confirmed(window.__NG_SITE_CONFIG__); return; }
    remember(theme, motion);
    if (cached) {
      root.dataset.uiTheme = theme;
      root.classList.toggle('ng-skin-active', theme !== 'original');
      if (window.NGThemePresets) window.NGThemePresets.configure({ theme, appearance: { defaultTheme: theme, motionLevel: motion } });
      else root.dataset.motion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'off' : motion;
      window.dispatchEvent(new CustomEvent('ng-ui-skin-change', { detail: { theme } }));
    }
  }
  function connect() {
    link = link || document.querySelector('link[data-ng-theme-hint]');
    if (!link) return false;
    link.addEventListener('load', loaded, { once: true });
    link.addEventListener('error', () => { if (!cached) boot(); }, { once: true });
    if (cached) link.media = 'print';
    return true;
  }
  if (!connect()) {
    const observer = new MutationObserver(() => { if (connect()) observer.disconnect(); });
    observer.observe(document.head, { childList: true });
  }
  window.addEventListener('ng-site-config-applied', event => confirmed(event.detail?.site));
  if (cached) {
    root.style.setProperty('--ng-site-skin', cached.theme);
    root.style.setProperty('--ng-site-motion', cached.motion);
    boot();
  }
})();


