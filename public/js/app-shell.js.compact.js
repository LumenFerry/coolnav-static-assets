(() => {
    'use strict';
    const SITE_HINT_STORAGE_KEY = 'ng-shell-site-hint:v1';
    const FULLSCREEN_EXPERIENCE_PATHS = new Set(['/speed28/', '/canada-trial/', '/flight-game/']);
    const prefetchedDocuments = new Set();
    const ICONS = Object.freeze({
        media: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13.5" rx="4.2" fill="currentColor" opacity=".18"/><rect x="4.3" y="6.7" width="15.4" height="11" rx="3.1" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m10 9.4 5 2.8-5 2.9Z" fill="currentColor"/><path d="M8.3 3.5h7.4M5.5 20.5h13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="18.1" cy="8.2" r=".9" fill="currentColor" opacity=".72"/></svg>',
        trial: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.3 8.2h9.4a4.8 4.8 0 0 1 4.5 6.5l-1 2.8a2.7 2.7 0 0 1-4.7.8l-1.2-1.5H9.7l-1.2 1.5a2.7 2.7 0 0 1-4.7-.8l-1-2.8a4.8 4.8 0 0 1 4.5-6.5Z" fill="currentColor" opacity=".18"/><path d="M7.3 9h9.4a4.1 4.1 0 0 1 3.9 5.4l-.9 2.7a2 2 0 0 1-3.5.6L14.9 16H9.1l-1.3 1.7a2 2 0 0 1-3.5-.6l-.9-2.7A4.1 4.1 0 0 1 7.3 9Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 11.6v4m-2-2h4m5.8-.8h.01m2 2h.01M8.5 8 6.7 5.7m8.8 2.3 1.8-2.3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
        home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.2 11.2 8.8-7.4 8.8 7.4v8.2c0 .8-.6 1.4-1.4 1.4H4.6c-.8 0-1.4-.6-1.4-1.4Z" fill="currentColor" opacity=".2"/><path d="m3.7 11.1 8.3-7 8.3 7v8.3c0 .6-.5 1.1-1.1 1.1H4.8c-.6 0-1.1-.5-1.1-1.1Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 20.5v-6h6v6M8.2 10.7h7.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m12 6.8.8 1.3 1.5.3-1.1 1 .2 1.5-1.4-.7-1.4.7.2-1.5-1.1-1 1.5-.3Z" fill="currentColor"/></svg>',
        discover: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="currentColor" opacity=".16"/><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m16.6 7.4-2.5 6.7-6.7 2.5 2.5-6.7Z" fill="currentColor" opacity=".32" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M12 2.2v1.4M12 20.4v1.4M2.2 12h1.4M20.4 12h1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
        service: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5V11a7.5 7.5 0 0 1 15 0v1.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M5 11.5H4a2.3 2.3 0 0 0-2.3 2.3v2.1A2.3 2.3 0 0 0 4 18.2h2.3v-6.7Zm14 0h1a2.3 2.3 0 0 1 2.3 2.3v2.1a2.3 2.3 0 0 1-2.3 2.3h-2.3v-6.7Z" fill="currentColor" opacity=".2" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M18.2 18c-.4 2-2.3 3-5.2 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><rect x="10.3" y="19.7" width="3.4" height="2.1" rx="1.05" fill="currentColor"/><path d="M8.4 12.8c.7.6 1.5.9 2.4.9s1.7-.3 2.4-.9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
        member: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 21v-2a8 8 0 0 1 16 0v2Z" fill="currentColor" opacity=".18" stroke="currentColor" stroke-width="1.8"/></svg>',
        movie: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 10h17M7 6l2 4m3-4 2 4m3-4 2 4" stroke="currentColor" stroke-width="1.5"/></svg>',
        moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 15.2A8 8 0 0 1 8.8 4.5 8 8 0 1 0 19.5 15.2Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m17.5 4 .5 1.4 1.5.6-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.6Z" fill="currentColor"/></svg>',
        music: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17V6l10-2v11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><ellipse cx="6.5" cy="17.5" rx="2.5" ry="2" fill="none" stroke="currentColor" stroke-width="1.8"/><ellipse cx="16.5" cy="15.5" rx="2.5" ry="2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
        notice: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 14V8l10-4v14L5 14Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m15 8 4-1v8l-4-1M7 15l1 5h4l-2-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
        stage: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19h18M5 19v-7a7 7 0 0 1 14 0v7M8 19v-3h8v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m12 6 .8 1.7 1.8.2-1.3 1.3.3 1.8-1.6-.8-1.6.8.3-1.8-1.3-1.3 1.8-.2Z" fill="currentColor"/></svg>',
        lottery: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3m-2.6-6.4-2.1 2.1M7.7 16.3l-2.1 2.1m12.8 0-2.1-2.1M7.7 7.7 5.6 5.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
        offer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h16v11H4Zm-1-4h18v4H3Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 5v15M12 5c-2.5 0-4.5-1.2-4.5-2.4C7.5 1.5 9.5 2 12 5Zm0 0c2.5 0 4.5-1.2 4.5-2.4C16.5 1.5 14.5 2 12 5Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
        builder: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" fill="currentColor" opacity=".14"/><rect x="3.8" y="4.8" width="16.4" height="14.4" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4 8.5h16M8 12h3v3H8Zm5 0h3v3h-3ZM8 17h8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.4" cy="6.7" r=".7" fill="currentColor"/></svg>',
        telegram: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 4.2 17.8 19c-.2 1-1.1 1.3-2 .8l-4.1-3-2 1.9c-.2.2-.4.4-.8.4l.3-4.2 7.6-6.9c.3-.3-.1-.5-.5-.2l-9.4 5.9-4.1-1.3c-.9-.3-.9-.9.2-1.3l16-6.2c.7-.3 1.4.2 1.1 1.3Z" fill="currentColor"/></svg>',
        copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V6.2C16 5 15 4 13.8 4H6.2C5 4 4 5 4 6.2v7.6C4 15 5 16 6.2 16H8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
        arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        retry: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.2 8.4A7 7 0 0 1 18.5 9M17.8 15.6A7 7 0 0 1 5.5 15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
    });
    const NAV_GLYPHS = Object.freeze({
        camera: '<rect x="7" y="8" width="18" height="16" rx="3"/><path d="M7 13h18M10 8l3 5m3-5 3 5m3-5 3 5m-11 3 6 3-6 3Z"/>',
        lottery: '<circle cx="16" cy="16" r="7.5"/><circle cx="16" cy="16" r="2.7"/><path d="M16 8.5v3m0 9v3M8.5 16h3m9 0h3m-2.2-5.3-2.1 2.1m-6.4 6.4-2.1 2.1m10.6 0-2.1-2.1m-6.4-6.4-2.1-2.1"/>',
        media: '<rect x="10" y="11" width="12" height="9" rx="2.4"/><path d="m14.3 13.4 4.1 2.1-4.1 2.2Z" fill="currentColor" stroke="none"/><path d="M12.3 8.5h7.4"/>',
        trial: '<path d="M11.2 12.1h9.6c2.9 0 4.8 2.7 3.9 5.2l-.8 2.2c-.6 1.8-3 2.2-4.2.7l-1.1-1.4h-5.2l-1.1 1.4c-1.2 1.5-3.6 1.1-4.2-.7l-.8-2.2c-.9-2.5 1-5.2 3.9-5.2Z"/><path d="M12.7 14.5v3.2m-1.6-1.6h3.2m5.4-.7h.01m2 2h.01"/>',
        home: '<path d="m8.5 15.1 7.5-6.2 7.5 6.2v7.2c0 .6-.5 1.1-1.1 1.1H9.6c-.6 0-1.1-.5-1.1-1.1Z"/><path d="M13.5 23.4v-5.2h5v5.2M12.7 14.7h6.6"/>',
        discover: '<circle cx="16" cy="16" r="8.1"/><path d="m20 12-2.2 5.8-5.8 2.2 2.2-5.8Z"/><circle cx="16" cy="16" r="1.2" fill="currentColor" stroke="none"/>',
        service: '<path d="M9.4 17.5v-2.1a6.6 6.6 0 0 1 13.2 0v2.1"/><path d="M9.8 17h-.9c-1 0-1.8.8-1.8 1.8v1.5c0 1 .8 1.8 1.8 1.8h1.7V17Zm12.4 0h.9c1 0 1.8.8 1.8 1.8v1.5c0 1-.8 1.8-1.8 1.8h-1.7V17ZM21.8 22c-.5 1.5-2 2.2-4.3 2.2"/><rect x="15.7" y="23.1" width="3.2" height="1.8" rx=".9" fill="currentColor" stroke="none"/>'
    });
    const NAV_FRAMES = Object.freeze({
        original: '<circle cx="16" cy="16" r="13" fill="currentColor" opacity=".08"/><circle cx="16" cy="16" r="12.2"/><path d="M8 6.5h3M21 25.5h3"/>',
        cosmic: '<ellipse cx="16" cy="16" rx="14" ry="8.8" transform="rotate(-24 16 16)"/><circle cx="16" cy="16" r="10.8" fill="currentColor" opacity=".08"/><circle cx="5.4" cy="20.9" r="1.5" fill="currentColor" stroke="none"/><path d="m23.8 5.4.7 1.5 1.6.5-1.6.7-.5 1.6-.7-1.6-1.6-.5 1.6-.7Z" fill="currentColor" stroke="none"/>',
        aurora: '<path d="M4.2 18.8C8.8 7.4 14 5.2 27.3 8.6M4.7 23.7c7.5 3.8 17.1 2.4 23-6.3"/><path d="M8 7.2c5.2-3 12.8-2.7 17.1.7" opacity=".52"/><circle cx="6.2" cy="15.9" r="1.4" fill="currentColor" stroke="none"/>',
        particles: '<path d="M7 4h7M4 7v7M25 4h-7M28 7v7M7 28h7M4 25v-7M25 28h-7M28 25v-7"/><path d="M8.5 8.5h15v15h-15Z" opacity=".45"/><circle cx="4" cy="16" r="1.3" fill="currentColor" stroke="none"/><circle cx="28" cy="16" r="1.3" fill="currentColor" stroke="none"/>',
        esports: '<path d="m16 3.8 12 5-2.1 13.6L16 28.2 6.1 22.4 4 8.8Z"/><path d="m7.1 10.5 8.9-3.8 8.9 3.8-1.5 9.7-7.4 4.3-7.4-4.3Z" opacity=".48"/><path d="M5.4 8.4h5M21.6 23.6h5"/>',
        arcade: '<path d="M7 4h18v3h3v18h-3v3H7v-3H4V7h3Z"/><path d="M8 8h16v16H8Z" opacity=".44"/><path d="M4 12h4m16 8h4M12 4v4m8 16v4"/><rect x="4" y="4" width="3" height="3" fill="currentColor" stroke="none"/><rect x="25" y="25" width="3" height="3" fill="currentColor" stroke="none"/>',
        gold: '<path d="m16 3 4 4 5.7-.7-.7 5.7 4 4-4 4 .7 5.7-5.7-.7-4 4-4-4-5.7.7L7 20l-4-4 4-4-.7-5.7L12 7Z"/><circle cx="16" cy="16" r="9.3" opacity=".5"/><path d="m16 4.7 1.1 2.4 2.7.3-2 1.8.6 2.6-2.4-1.3-2.4 1.3.6-2.6-2-1.8 2.7-.3Z" fill="currentColor" stroke="none"/>',
        botanical: '<path d="M5 25C10 15 17 6 27 5M8 21l-3-7 7 2M15 13l-2-7 7 2M20 25l6-5-7-1"/>',
        porcelain: '<path d="M7 3h18l4 4v18l-4 4H7l-4-4V7ZM8 8h16v16H8Z"/>',
        ink: '<path d="M5 3v26M27 3v26M3 9h5M24 22h5M5 15l8-6M27 16l-8 7"/>',
        pearl: '<circle cx="16" cy="16" r="13"/><path d="M5 10c8-8 18-4 23 5M6 24c8 5 16 3 22-5" opacity=".4"/>',
        ocean: '<path d="M3 19c7-12 16 12 26-3M4 25c9-8 15 6 24-3M5 8c6-5 15-5 22 0"/>'
    });
    let activeAssetTheme = '';
    let siteThemeResolved = false;
    function normalizedTheme(value) {
        const key = stringValue(value).toLowerCase();
        return Object.prototype.hasOwnProperty.call(NAV_FRAMES, key) ? key : '';
    }
    function siteTheme(site) {
        return normalizedTheme(site?.appearance?.defaultTheme || site?.theme);
    }
    function currentTheme() {
        if (activeAssetTheme)
            return activeAssetTheme;
        const value = stringValue(document.documentElement.dataset.uiTheme).toLowerCase();
        return Object.prototype.hasOwnProperty.call(NAV_FRAMES, value) ? value : 'original';
    }
    const AI_ICON_KEYS = new Set(["lottery", "trial", "home", "discover", "member", "service", "movie", "night", "music", "notice", "stage", "offer", "builder", "pilot", "overview", "robot", "history", "trend", "missing", "dragon", "telegram", "security", "copy", "search", "retry", "share", "login", "close", "rank", "arrow", "check", "heart", "comment", "camera", "upload", "edit"]);
    const AI_ICON_ALIASES = Object.freeze({ moon: 'night', media: 'movie' });
    function normalizedIconKey(key) {
        const value = AI_ICON_ALIASES[key] || key;
        return AI_ICON_KEYS.has(value) ? value : 'home';
    }
    function iconAssetPath(key, theme = currentTheme()) {
        const safeKey = normalizedIconKey(key);
        const safeTheme = Object.prototype.hasOwnProperty.call(NAV_FRAMES, theme) ? theme : 'original';
        return `/theme-detail/${safeTheme}/icon-${safeKey}.webp?v=ai-b2454ee075f2`;
    }
    function navIcon(key, theme = currentTheme()) {
        const frame = NAV_FRAMES[theme] || NAV_FRAMES.original;
        const glyph = NAV_GLYPHS[key] || NAV_GLYPHS.home;
        return `<svg class="ng-shell-nav-art ng-shell-nav-art--${theme}" viewBox="0 0 32 32" aria-hidden="true"><g class="ng-shell-nav-art__frame" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">${frame}</g><g class="ng-shell-nav-art__glyph" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${glyph}</g></svg>`;
    }
    function aiIcon(key, fallback = ICONS[key] || ICONS.discover, theme = currentTheme()) {
        const safeTheme = Object.prototype.hasOwnProperty.call(NAV_FRAMES, theme) ? theme : 'original';
        return `<img class="ng-ai-icon__image" data-ng-ai-icon="${normalizedIconKey(key)}" data-ng-ai-theme="${safeTheme}" ${responsiveAttributes(iconAssetPath(key, safeTheme), '48px')} alt="" decoding="async"><span class="ng-ai-icon__fallback" aria-hidden="true">${fallback}</span>`;
    }
    function responsiveAttributes(src, sizes) {
        const asset = window.NGThemeImages?.describe(src) || window.NGResponsiveImages?.describe(src);
        return `${asset ? `srcset="${asset.srcset}" sizes="${sizes}" ` : ''}src="${src}"`;
    }
    function bindAiIcon(image) {
        if (!image || image.dataset.ngAiBound === '1')
            return;
        image.dataset.ngAiBound = '1';
        const host = image.parentElement;
        if (host && !image.complete)
            host.classList.add('ng-ai-icon--pending');
        const ready = () => {
            if (!host)
                return;
            host.classList.remove('ng-ai-icon--failed', 'ng-ai-icon--pending');
            host.classList.add('ng-ai-icon--ready');
        };
        const failed = () => {
            if (image.hasAttribute?.('srcset')) {
                image.removeAttribute('srcset');
                image.removeAttribute('sizes');
                image.src = image.getAttribute('src');
                return;
            }
            if (!host)
                return;
            host.classList.remove('ng-ai-icon--ready', 'ng-ai-icon--pending');
            host.classList.add('ng-ai-icon--failed');
        };
        image.addEventListener('load', ready);
        image.addEventListener('error', failed);
        if (image.complete)
            (image.naturalWidth ? ready : failed)();
    }
    function refreshAiIcons(root = document) {
        const theme = currentTheme();
        root.querySelectorAll('[data-ng-ai-icon]').forEach((image) => {
            image.dataset.ngAiTheme = theme;
            if (image.closest?.('[data-shell-icon="service"]'))
                image.dataset.ngAiIcon = 'member';
            const next = iconAssetPath(image.dataset.ngAiIcon, theme);
            if (window.NGResponsiveImages && image.getAttribute('src') !== next)
                window.NGResponsiveImages.apply(image, next, '48px');
            if (new URL(image.src, window.location.origin).href !== new URL(next, window.location.origin).href) {
                image.parentElement?.classList.remove('ng-ai-icon--failed', 'ng-ai-icon--ready');
                image.parentElement?.classList.add('ng-ai-icon--pending');
                image.dataset.ngAiBound = '';
                image.src = next;
            }
            bindAiIcon(image);
        });
    }
    const NAV_ITEMS = Object.freeze([
        { key: 'lottery', label: '开奖', href: '/lottery/' },
        { key: 'trial', label: '试玩', href: '/game-hall/' },
        { key: 'home', label: '主页', href: '/home/' },
        { key: 'discover', label: '发现', href: '/discover/' },
        { key: 'camera', label: '短视频', href: '/short-videos/' }
    ]);
    const NAV_DEFAULTS = Object.freeze({
        labels: Object.fromEntries(NAV_ITEMS.map((item) => [item.key, item.label])),
        visible: Object.fromEntries(NAV_ITEMS.map((item) => [item.key, true])),
        hrefs: Object.fromEntries(NAV_ITEMS.map((item) => [item.key, item.href]))
    });
    function resolveNavConfig(site) {
        const cfg = {
            labels: Object.assign({}, NAV_DEFAULTS.labels),
            visible: Object.assign({}, NAV_DEFAULTS.visible),
            hrefs: Object.assign({}, NAV_DEFAULTS.hrefs)
        };
        const tpl = site && site.templateConfig;
        const rawLabels = site && (site.navLabels || (tpl && tpl.navLabels));
        const rawVisible = tpl && tpl.navVisible;
        const rawHrefs = tpl && tpl.navHrefs;
        if (rawLabels && typeof rawLabels === 'object') {
            for (const key of Object.keys(cfg.labels)) {
                const v = typeof rawLabels[key] === 'string' ? rawLabels[key].trim() : '';
                if (v) cfg.labels[key] = v.slice(0, 12);
            }
        }
        if (rawVisible && typeof rawVisible === 'object') {
            for (const key of Object.keys(cfg.visible)) {
                if (Object.prototype.hasOwnProperty.call(rawVisible, key)) cfg.visible[key] = rawVisible[key] !== false;
            }
        }
        if (rawHrefs && typeof rawHrefs === 'object') {
            for (const key of Object.keys(cfg.hrefs)) {
                const v = typeof rawHrefs[key] === 'string' ? rawHrefs[key].trim() : '';
                if (/^\/[a-zA-Z0-9_\-/]*(\?[a-zA-Z0-9_\-=&%]+)?$/.test(v) && v.indexOf('..') < 0 && v.indexOf('//') !== 0) cfg.hrefs[key] = v;
            }
        }
        if (Object.keys(cfg.visible).every((key) => !cfg.visible[key])) cfg.visible.home = true;
        return cfg;
    }
    function syncNavLabels(site) {
        const nav = document.querySelector('.ng-bottom-nav');
        if (!nav)
            return;
        const cfg = resolveNavConfig(site);
        nav.querySelectorAll('[data-shell-nav]').forEach((link) => {
            const key = link.dataset.shellNav;
            link.style.display = cfg.visible[key] === false ? 'none' : '';
            const label = link.querySelector('.ng-bottom-nav__label');
            if (label)
                label.textContent = cfg.labels[key] || label.textContent;
            const href = cfg.hrefs[key];
            if (href) {
                const resolved = siteAwareHref(href);
                if (link.getAttribute('href') !== resolved)
                    link.setAttribute('href', resolved);
            }
        });
    }
    const SYMBOL_KEYS = new Set(["lottery", "trial", "home", "discover", "member", "service", "movie", "night", "music", "notice", "stage", "offer", "builder", "pilot", "overview", "robot", "history", "trend", "missing", "dragon", "telegram", "security", "copy", "search", "retry", "share", "login", "close", "rank", "arrow", "check", "heart", "comment", "camera", "upload", "edit"]);
    const SYMBOL_ALIASES = Object.freeze({ moon: 'night', media: 'movie', electronic: 'trial' });
    const boundSymbolImages = new WeakSet();
    function symbolMode() {
        return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    }
    function symbolKey(key) {
        const normalized = SYMBOL_ALIASES[key] || key;
        return SYMBOL_KEYS.has(normalized) ? normalized : 'discover';
    }
    function symbolAssetPath(key, theme = currentTheme()) {
        const safeTheme = normalizedTheme(theme) || 'original';
        return `/theme-detail/${safeTheme}/icon-${symbolKey(key)}.webp?v=ai-b2454ee075f2`;
    }
    function symbolIcon(key, fallback = ICONS[key] || ICONS.discover) {
        const name = symbolKey(key);
        const source = siteThemeResolved ? ` ${responsiveAttributes(symbolAssetPath(name), '(max-width:480px) 48px,56px')}` : '';
        return `<span class="ng-theme-symbol" aria-hidden="true"><img class="ng-theme-symbol__image" data-ng-symbol="${name}" data-ng-symbol-theme="${currentTheme()}" data-ng-symbol-mode="${symbolMode()}"${source} width="256" height="256" alt="" decoding="async"><span class="ng-theme-symbol__fallback">${fallback}</span></span>`;
    }
    function refreshSymbols(root = document) {
        root.querySelectorAll('[data-ng-symbol-slot]').forEach((slot) => {
            if (slot.querySelector('[data-ng-symbol]'))
                return;
            slot.innerHTML = symbolIcon(slot.dataset.ngSymbolSlot);
        });
        root.querySelectorAll('[data-ng-symbol]').forEach((image) => {
            const host = image.parentElement;
            if (!siteThemeResolved)
                return;
            if (!boundSymbolImages.has(image)) {
                boundSymbolImages.add(image);
                image.addEventListener('load', () => {
                    host.classList.toggle('is-ready', image.naturalWidth > 0);
                    host.classList.remove('is-failed');
                });
                image.addEventListener('error', () => {
                    if (image.hasAttribute?.('srcset')) {
                        image.removeAttribute('srcset');
                        image.removeAttribute('sizes');
                        image.src = image.getAttribute('src');
                        return;
                    }
                    host.classList.remove('is-ready');
                    host.classList.add('is-failed');
                });
            }
            image.dataset.ngSymbolTheme = currentTheme();
            image.dataset.ngSymbolMode = symbolMode();
            const next = symbolAssetPath(image.dataset.ngSymbol);
            if (window.NGResponsiveImages && image.getAttribute('src') !== next)
                window.NGResponsiveImages.apply(image, next, '(max-width:480px) 48px,56px');
            if (image.getAttribute('src') !== next) {
                host.classList.remove('is-ready', 'is-failed');
                image.src = next;
            }
            if (image.complete) {
                host.classList.toggle('is-ready', image.naturalWidth > 0);
                host.classList.toggle('is-failed', image.naturalWidth === 0);
            }
        });
    }
    const PUBLIC_ICONS = Object.freeze({ ...ICONS, rank: ICONS.trial });
    const THEMED_ICONS = Object.freeze(Object.defineProperties({}, Object.fromEntries(Object.keys(PUBLIC_ICONS).map((key) => [key, {
            enumerable: true,
            get: () => SYMBOL_KEYS.has(SYMBOL_ALIASES[key] || key) ? symbolIcon(key, PUBLIC_ICONS[key]) : PUBLIC_ICONS[key]
        }]))));
    let symbolObserver = null;
    function installSymbols() {
        if (isFullscreenExperience())
            return;
        if (symbolObserver)
            return;
        let queued = false;
        let active = true;
        const scopes = new Set();
        const queue = (scope = document) => {
            if (!active)
                return;
            scopes.add(scope?.nodeType ? scope : document);
            if (queued)
                return;
            queued = true;
            queueMicrotask(() => {
                queued = false;
                if (!active) {
                    scopes.clear();
                    return;
                }
                const roots = [...scopes];
                scopes.clear();
                if (roots.includes(document))
                    refreshSymbols();
                else
                    for (const node of roots)
                        if (node.isConnected && !roots.some(parent => parent !== node && parent.contains(node)))
                            refreshSymbols(node);
            });
        };
        const observer = symbolObserver = new MutationObserver((records) => {
            for (const record of records) {
                if (record.type === 'attributes') {
                    queue();
                    break;
                }
                for (const node of record.addedNodes)
                    if (node.nodeType === 1 && (node.matches('[data-ng-symbol], [data-ng-symbol-slot], .ng-theme-symbol') || node.querySelector('[data-ng-symbol], [data-ng-symbol-slot]')))
                        queue(node.parentElement || document);
            }
        });
        const observe = () => observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-theme', 'data-ui-theme'] });
        observe();
        window.addEventListener('pagehide', () => { active = false; scopes.clear(); observer.disconnect(); });
        window.addEventListener('pageshow', event => { if (event.persisted) {
            active = true;
            observe();
            queue();
        } });
        window.addEventListener('ng-theme-change', queue);
        window.addEventListener('ng-ui-skin-change', (event) => {
            activeAssetTheme = normalizedTheme(event.detail?.theme) || activeAssetTheme;
            queue();
        });
        refreshSymbols();
    }
    let sitePromise = null;
    function stringValue(value) {
        return typeof value === 'string' ? value.trim() : '';
    }
    function isTargetSite(site) {
        const id = stringValue(site && (site.id || site.siteId));
        return /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id)
            && (!site.status || site.status === 'RUNNING');
    }
    function matchesRequestedSite(site) {
        const requested = stringValue(new URLSearchParams(window.location.search).get('site'));
        return !requested || stringValue(site?.id || site?.siteId) === requested;
    }
    const serviceOrderCache = new Map();
    function serviceSortValue(value, fallback = 0) {
        const number = value === null || value === undefined || value === '' ? NaN : Number(value);
        return Number.isFinite(number) ? number : fallback;
    }
    function orderServices(site) {
        const source = Array.isArray(site?.services) ? site.services : site?.service ? [site.service] : [];
        const now = Date.now();
        const entries = source.map((item, index) => ({ item, index, sort: serviceSortValue(item?.sort, index + 1) }))
            .filter(({ item }) => {
            if (!item || typeof item !== 'object' || item.enabled === false)
                return false;
            const from = Date.parse(item.activeFrom), to = Date.parse(item.activeTo);
            return (!Number.isFinite(from) || from <= now) && (!Number.isFinite(to) || to >= now);
        });
        const builder = ({ item }) => item.isBuilderContact === true || item.id === 'navigation-builder-contact';
        const compare = (a, b) => a.sort - b.sort || a.index - b.index;
        const fixed = entries.filter(builder).sort(compare);
        let regular = entries.filter(entry => !builder(entry)).sort(compare);
        const mode = site?.serviceSettings?.mode || 'sequence';
        if (mode === 'default')
            regular.sort((a, b) => Number(b.item.isDefault === true) - Number(a.item.isDefault === true) || compare(a, b));
        if ((mode === 'random' || mode === 'round-robin') && regular.length > 1) {
            const scope = String(site?.id || site?.siteId || window.location.host);
            const fingerprint = JSON.stringify([mode, regular.map(entry => [entry.item.id, entry.index, entry.sort])]);
            let saved = serviceOrderCache.get(scope);
            if (!saved || saved.fingerprint !== fingerprint) {
                if (mode === 'random') {
                    for (let i = regular.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [regular[i], regular[j]] = [regular[j], regular[i]];
                    }
                }
                else {
                    const key = 'ng-service-round-robin:' + encodeURIComponent(scope);
                    let start = 0;
                    try {
                        start = Math.max(0, Math.trunc(serviceSortValue(sessionStorage.getItem(key), 0))) % regular.length;
                        sessionStorage.setItem(key, String((start + 1) % regular.length));
                    }
                    catch (_) { }
                    regular = regular.slice(start).concat(regular.slice(0, start));
                }
                saved = { fingerprint, indexes: regular.map(entry => entry.index) };
                serviceOrderCache.set(scope, saved);
                if (serviceOrderCache.size > 20)
                    serviceOrderCache.delete(serviceOrderCache.keys().next().value);
            }
            else {
                const current = new Map(regular.map(entry => [entry.index, entry]));
                regular = saved.indexes.map(index => current.get(index));
            }
        }
        return fixed.concat(regular).map(entry => entry.item);
    }
    function cacheSiteHint(site) {
        if (!isTargetSite(site))
            return;
        window.NGShellBootstrap?.remember?.(site);
        const hint = {
            id: stringValue(site.id || site.siteId),
            mainDomain: stringValue(site.mainDomain),
            theme: normalizedTheme(site.theme),
            appearance: { defaultTheme: normalizedTheme(site?.appearance?.defaultTheme) },
            cachedAt: Date.now()
        };
        const serialized = JSON.stringify(hint);
        try {
            sessionStorage.setItem(SITE_HINT_STORAGE_KEY, serialized);
        }
        catch (_) { }
        try {
            localStorage.setItem(SITE_HINT_STORAGE_KEY, serialized);
        }
        catch (_) { }
    }
    function readCachedSiteHint() {
        const read = (getStorage) => {
            try {
                const hint = JSON.parse(getStorage().getItem(SITE_HINT_STORAGE_KEY) || 'null');
                if (!(hint && isTargetSite(hint) && matchesRequestedSite(hint)))
                    return null;
                let serverSkin = '';
                try {
                    serverSkin = normalizedTheme(getComputedStyle(document.documentElement).getPropertyValue('--ng-site-skin'));
                }
                catch (_) { }
                return serverSkin ? { ...hint, theme: serverSkin, appearance: { ...hint.appearance, defaultTheme: serverSkin } } : hint;
            }
            catch (_) {
                return null;
            }
        };
        return read(() => sessionStorage) || read(() => localStorage);
    }
    function publishSite(site) {
        if (!site || !isTargetSite(site))
            return null;
        window.__NG_SITE_CONFIG__ = site;
        cacheSiteHint(site);
        window.dispatchEvent(new CustomEvent('ng-site-config-applied', { detail: { site } }));
        return site;
    }
    function apiUrl() {
        const query = new URLSearchParams(window.location.search);
        const explicit = stringValue(query.get('site'));
        return `/api/public/site-config${explicit ? `?site=${encodeURIComponent(explicit)}` : ''}`;
    }
    function getSite({ refresh = false, force = false } = {}) {
        if (!refresh && !force && window.__NG_SITE_CONFIG__ && isTargetSite(window.__NG_SITE_CONFIG__) && matchesRequestedSite(window.__NG_SITE_CONFIG__)) {
            return Promise.resolve(window.__NG_SITE_CONFIG__);
        }
        if (sitePromise)
            return sitePromise;
        sitePromise = new Promise((resolve, reject) => {
            let settled = false;
            let activeController = null;
            const finish = (value, error) => {
                if (settled)
                    return;
                settled = true;
                activeController?.abort();
                window.removeEventListener('ng-site-config-applied', onApplied);
                window.removeEventListener('pagehide', onPageHide);
                clearTimeout(waitTimer);
                error ? reject(error) : resolve(value);
            };
            const onApplied = (event) => {
                const site = event.detail && event.detail.site ? event.detail.site : event.detail;
                if (isTargetSite(site))
                    finish(site);
            };
            const onPageHide = () => finish(null, new DOMException('Page left', 'AbortError'));
            window.addEventListener('ng-site-config-applied', onApplied);
            window.addEventListener('pagehide', onPageHide);
            const waitTimer = window.setTimeout(async () => {
                const controller = new AbortController();
                activeController = controller;
                const timeout = window.setTimeout(() => controller.abort(), 15000);
                try {
                    const response = await fetch(apiUrl(), { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: force ? 'no-store' : 'default', signal: controller.signal });
                    if (!response.ok)
                        throw new Error(`站点配置请求失败 (${response.status})`);
                    const payload = await response.json();
                    const site = payload && payload.site ? payload.site : payload;
                    if (!isTargetSite(site))
                        throw new Error('当前站点未启用新版入口');
                    finish(publishSite(site));
                }
                catch (error) {
                    finish(null, error);
                }
                finally {
                    clearTimeout(timeout);
                }
            }, 0);
        }).finally(() => { sitePromise = null; });
        return sitePromise;
    }
    function siteAwareHref(path) {
        const next = new URL(path, window.location.origin);
        const site = new URLSearchParams(window.location.search).get('site');
        if (site)
            next.searchParams.set('site', site);
        return `${next.pathname}${next.search}${next.hash}`;
    }
    function currentSection() {
        return new URLSearchParams(window.location.search).get('section') || '';
    }
    function activeKey() {
        const path = window.location.pathname.toLowerCase();
        const section = currentSection().toLowerCase();
        if (path.startsWith('/lottery') || section === 'lottery')
            return 'lottery';
        if (path.startsWith('/media') || path.startsWith('/movies') || path.startsWith('/adult') || path.startsWith('/music') || ['movies', 'adult', 'music'].includes(section))
            return 'discover';
        if (path.startsWith('/game-hall') || path.startsWith('/speed28') || path.startsWith('/canada-trial') || path.startsWith('/flight-game'))
            return 'trial';
        if (path.startsWith('/short-videos'))
            return 'camera';
        if (path.startsWith('/service-center') || path.startsWith('/member-profile'))
            return 'discover';
        if (path.startsWith('/rank') || path.startsWith('/daily-lottery') || path.startsWith('/notifications') || path.startsWith('/service'))
            return 'discover';
        if (path.startsWith('/discover') || path.startsWith('/notice') || path.startsWith('/stage') || path.startsWith('/offers') || section === 'offers')
            return 'discover';
        return 'home';
    }
    function isFullscreenExperience() {
        const path = window.location.pathname.toLowerCase().replace(/\/+$/, '/') || '/';
        return FULLSCREEN_EXPERIENCE_PATHS.has(path);
    }
    function track(site, action, target) {
        if (!site || !(site.id || site.siteId))
            return;
        if (typeof window.NGTrackEvent === 'function') {
            window.NGTrackEvent(action, target);
            return;
        }
        const path = `${window.location.pathname}${window.location.search}`.slice(0, 500);
        if (action === 'pageview') {
            const key = `ng-pageview:${site.id || site.siteId}:${path}`;
            const now = Date.now();
            const claims = window.__NG_PAGEVIEW_CLAIMS__ || (window.__NG_PAGEVIEW_CLAIMS__ = Object.create(null));
            if (now - Number(claims[key] || 0) < 3000)
                return;
            claims[key] = now;
        }
        fetch(`/api/public/sites/${encodeURIComponent(site.id || site.siteId)}/visit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            keepalive: true,
            body: JSON.stringify({
                domain: window.location.host,
                referer: document.referrer || '',
                path,
                event: action,
                resource: String(target || '').slice(0, 160)
            })
        }).catch(() => { });
    }
    function openLegacyOffer() {
        if (window.location.pathname !== '/home/' || currentSection() !== 'offers')
            return;
        let tries = 0;
        const tryOpen = () => {
            const button = document.querySelector('.activity-hall-toggle');
            if (button) {
                button.click();
                return;
            }
            tries += 1;
            if (tries < 50)
                window.setTimeout(tryOpen, 200);
        };
        tryOpen();
    }
    function refreshNavArtwork(nav) {
        if (!nav)
            return;
        const theme = currentTheme();
        if (nav.dataset.iconTheme === theme && nav.querySelector('[data-ng-ai-icon]')) {
            refreshAiIcons(nav);
            return;
        }
        nav.dataset.iconTheme = theme;
        nav.querySelectorAll('[data-shell-icon]').forEach((node) => {
            const key = node.dataset.shellIcon;
            node.innerHTML = aiIcon(key === 'service' ? 'member' : key, navIcon(key, theme), theme);
        });
        refreshAiIcons(nav);
    }
    function applyActiveKey(nav, key) {
        if (!nav || !NAV_ITEMS.some((item) => item.key === key))
            return;
        nav.querySelectorAll('[data-shell-nav]').forEach((link) => {
            if (link.dataset.shellNav === key)
                link.setAttribute('aria-current', 'page');
            else
                link.removeAttribute('aria-current');
        });
    }
    function prefetchDocument(href) {
        const target = new URL(href, window.location.href);
        if (target.origin !== window.location.origin || target.href === window.location.href || prefetchedDocuments.has(target.href))
            return;
        prefetchedDocuments.add(target.href);
        const prefetch = document.createElement('link');
        prefetch.rel = 'prefetch';
        prefetch.as = 'document';
        prefetch.href = target.href;
        document.head.appendChild(prefetch);
    }
    function installNavigationWarmup(nav) {
        const connection = navigator.connection;
        if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || ''))
            return;
        const warmLink = (event) => {
            const link = event.target.closest?.('[data-shell-nav]');
            if (link)
                prefetchDocument(link.href);
        };
        nav.addEventListener('pointerover', warmLink, { passive: true });
        nav.addEventListener('focusin', warmLink, { passive: true });
        nav.addEventListener('touchstart', warmLink, { passive: true });
    }
    let supportChatSite = null;
    let supportChatAssets = null;
    function removeSupportChat() {
        supportChatSite = null;
        window.NGSupportChat?.unmount?.();
    }
    function mountSupportChat(site) {
        supportChatSite = site;
        if (!site || isFullscreenExperience()) {
            removeSupportChat();
            return;
        }
        if (window.NGSupportChat?.mount) {
            window.NGSupportChat.mount(site);
            return;
        }
        if (!supportChatAssets) {
            supportChatAssets = new Promise((resolve, reject) => {
                if (!document.getElementById('ng-support-chat-styles')) {
                    const styles = document.createElement('link');
                    styles.id = 'ng-support-chat-styles';
                    styles.rel = 'stylesheet';
                    styles.href = '/css/support-chat.css?v=1-h4e2477e1190c';
                    document.head.appendChild(styles);
                }
                const script = document.createElement('script');
                script.src = '/js/support-chat.js?v=vtlazy-20261222-r1';
                script.defer = true;
                script.addEventListener('load', resolve, { once: true });
                script.addEventListener('error', reject, { once: true });
                document.head.appendChild(script);
            }).catch(() => { supportChatAssets = null; });
        }
        supportChatAssets.then(() => {
            if (supportChatSite && !isFullscreenExperience())
                window.NGSupportChat?.mount?.(supportChatSite);
        });
    }
    let navigationSite = null;
    let shellPageTracked = false;
    function mount(site) {
        if (!document.body || !isTargetSite(site))
            return;
        document.getElementById('ng-shell-status')?.remove();
        cacheSiteHint(site);
        activeAssetTheme = siteTheme(site) || currentTheme();
        siteThemeResolved = true;
        refreshSymbols();
        if (isFullscreenExperience()) {
            removeSupportChat();
            document.body.classList.add('ng-fullscreen-experience');
            document.querySelector('.ng-bottom-nav')?.remove();
            document.body.classList.remove('ng-app-shell-ready', 'ng-app-shell-trial');
            track(site, 'pageview', 'fullscreen-experience');
            return;
        }
        document.body.classList.remove('ng-fullscreen-experience');
        navigationSite = site;
        const selected = activeKey();
        const navCfg = resolveNavConfig(site);
        let nav = document.querySelector('.ng-bottom-nav');
        if (!nav) {
            nav = document.createElement('nav');
            nav.className = 'ng-bottom-nav';
            nav.setAttribute('aria-label', '主要功能');
            nav.innerHTML = NAV_ITEMS.filter((item) => navCfg.visible[item.key] !== false).map((item) => {
                const current = selected === item.key;
                return `<a class="ng-bottom-nav__item${item.key === 'home' ? ' ng-bottom-nav__item--home' : ''}" href="${siteAwareHref(navCfg.hrefs[item.key])}" data-shell-nav="${item.key}"${current ? ' aria-current="page"' : ''}><span class="ng-bottom-nav__icon" data-shell-icon="${item.key}">${aiIcon(item.key === 'service' ? 'member' : item.key, navIcon(item.key))}</span><span class="ng-bottom-nav__label">${navCfg.labels[item.key]}</span></a>`;
            }).join('');
            document.body.appendChild(nav);
        }
        if (nav.dataset.shellBound !== '1') {
            nav.dataset.shellBound = '1';
            nav.addEventListener('click', (event) => {
                const link = event.target.closest('[data-shell-nav]');
                if (!link)
                    return;
                track(navigationSite, 'section-view', link.querySelector('.ng-bottom-nav__label')?.textContent || link.dataset.shellNav);
                if (!event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                    const destination = new URL(link.href, window.location.href);
                    if (destination.pathname === window.location.pathname && destination.search === window.location.search && destination.hash === window.location.hash) {
                        event.preventDefault();
                        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                        return;
                    }
                    applyActiveKey(nav, link.dataset.shellNav);
                    document.documentElement.dataset.ngShellNavigating = 'true';
                    window.setTimeout(() => { delete document.documentElement.dataset.ngShellNavigating; }, 3500);
                }
            });
            installNavigationWarmup(nav);
            window.addEventListener('ng-ui-skin-change', (event) => {
                activeAssetTheme = normalizedTheme(event.detail?.theme) || activeAssetTheme;
                refreshNavArtwork(nav);
                refreshAiIcons(document);
            });
        }
        applyActiveKey(nav, selected);
        syncNavLabels(site);
        window.NGMotion?.bindNavigation();
        refreshNavArtwork(nav);
        document.body.classList.add('ng-app-shell-ready', `ng-app-shell-${selected}`);
        mountSupportChat(site);
        if (window.location.pathname === '/' || window.location.pathname.startsWith('/home'))
            document.body.classList.add('ng-app-shell-home');
        openLegacyOffer();
        if (!shellPageTracked) {
            shellPageTracked = true;
            track(site, 'pageview', '');
        }
    }
    function start() {
        if (!document.body)
            return;
        installSymbols();
        window.addEventListener('ng-site-config-applied', (event) => {
            const site = event.detail?.site || event.detail;
            if (isTargetSite(site))
                mount(site);
        });
        const cachedHint = readCachedSiteHint();
        if (cachedHint)
            activeAssetTheme = siteTheme(cachedHint) || currentTheme();
        window.NGShellBootstrap?.mount?.();
        const showFailure = () => {
            if (!document.body)
                return;
            if (document.querySelector('.ng-bottom-nav') || document.getElementById('ng-shell-status'))
                return;
            const status = document.createElement('div');
            status.id = 'ng-shell-status';
            status.className = 'ng-shell-status';
            status.setAttribute('role', 'status');
            const message = document.createElement('span');
            message.textContent = '导航配置暂时无法加载';
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.textContent = '重新连接';
            retry.addEventListener('click', async () => {
                if (retry.disabled)
                    return;
                retry.disabled = true;
                retry.setAttribute('aria-busy', 'true');
                try {
                    mount(await getSite());
                }
                catch (_) {
                    message.textContent = '连接失败，请检查网络后重试';
                }
                finally {
                    retry.disabled = false;
                    retry.removeAttribute('aria-busy');
                }
            });
            status.append(message, retry);
            document.body.prepend(status);
        };
        getSite().then(mount).catch(showFailure);
    }
    window.NGAppShell = Object.freeze({
        icons: THEMED_ICONS,
        getSite,
        publishSite,
        orderServices,
        serviceSortValue,
        siteAwareHref,
        track,
        isTargetSite,
        navIcon,
        aiIcon,
        iconAssetPath,
        refreshAiIcons,
        symbolIcon,
        symbolAssetPath,
        refreshSymbols
    });
    if (document.body)
        start();
    else
        document.addEventListener('DOMContentLoaded', start, { once: true });
})();
(function () {
    'use strict';
    if (typeof document === 'undefined' || !document.documentElement || !document.documentElement.hasAttribute || !document.head || !document.createElement || typeof window.addEventListener !== 'function' || window.NGThemeDetail)
        return;
    var urls = { "original": "/theme-detail/original/theme.css?v=ai-h1c9c8a73b5ec", "cosmic": "/theme-detail/cosmic/theme.css?v=ai-h376631c27beb", "aurora": "/theme-detail/aurora/theme.css?v=ai-h0e8efb8015d7", "particles": "/theme-detail/particles/theme.css?v=ai-h56f416c2b7e5", "esports": "/theme-detail/esports/theme.css?v=ai-hb02bcd07551e", "arcade": "/theme-detail/arcade/theme.css?v=ai-haf3a1c1cfb7c", "gold": "/theme-detail/gold/theme.css?v=ai-hee60e040ea8e", "botanical": "/theme-detail/botanical/theme.css?v=ai-h4a1489556050", "porcelain": "/theme-detail/porcelain/theme.css?v=ai-heec002a4ce04", "ink": "/theme-detail/ink/theme.css?v=ai-hb8cec52cba8c", "pearl": "/theme-detail/pearl/theme.css?v=ai-hed3b767ed8ed", "ocean": "/theme-detail/ocean/theme.css?v=ai-hb791163bd7cc" };
    var root = document.documentElement, active = null, pending = null, timer = 0;
    function removePending() {
        if (timer)
            window.clearTimeout(timer);
        timer = 0;
        if (pending) {
            pending.onload = pending.onerror = null;
            pending.remove();
            pending = null;
        }
    }
    function allowed() {
        return !root.hasAttribute('data-ng-game-fixed-appearance') && root.dataset.uiLayout !== 'game' && !(document.body && document.body.classList.contains('ng-fullscreen-experience'));
    }
    function sync() {
        var key = root.dataset.uiTheme;
        if (!allowed() || !Object.prototype.hasOwnProperty.call(urls, key)) {
            removePending();
            if (active)
                active.remove();
            active = null;
            delete root.dataset.themeDetailReady;
            return;
        }
        if (active && active.dataset.themeDetail === key || pending && pending.dataset.themeDetail === key)
            return;
        removePending();
        delete root.dataset.themeDetailError;
        var link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = urls[key];
        link.dataset.themeDetail = key;
        pending = link;
        function failed() {
            if (pending !== link)
                return;
            removePending();
            root.dataset.themeDetailError = '1';
            if (active && active.dataset.themeDetail !== key) {
                active.remove();
                active = null;
                delete root.dataset.themeDetailReady;
            }
        }
        link.onerror = failed;
        link.onload = function () {
            if (pending !== link || root.dataset.uiTheme !== key || !allowed()) {
                if (pending === link)
                    removePending();
                else
                    link.remove();
                return;
            }
            if (timer)
                window.clearTimeout(timer);
            timer = 0;
            pending = null;
            link.onload = link.onerror = null;
            if (active)
                active.remove();
            active = link;
            delete root.dataset.themeDetailError;
            root.dataset.themeDetailReady = key;
        };
        timer = window.setTimeout(failed, 7000);
        document.head.appendChild(link);
    }
    window.NGThemeDetail = Object.freeze({ refresh: sync });
    window.addEventListener('ng-ui-skin-change', sync);
    window.addEventListener('ng-site-config-applied', sync);
    if (typeof MutationObserver === 'function')
        new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-ui-theme', 'data-ui-layout', 'data-ng-game-fixed-appearance'] });
    if (window.__NG_SITE_CONFIG__ || window.NGThemePresets)
        sync();
})();
