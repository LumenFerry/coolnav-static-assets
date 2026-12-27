(() => {
    'use strict';
    if (window.__NG_GAME_APPEARANCE__)
        return;
    window.__NG_GAME_APPEARANCE__ = true;
    const SITE_HINT_KEY = 'ng-shell-site-hint:v1';
    const MODE_KEY = 'ng_color_mode_override';
    const THEMES = new Set(['original', 'cosmic', 'aurora', 'particles', 'esports', 'arcade', 'gold', 'botanical', 'porcelain', 'ink', 'pearl', 'ocean']);
    const THEME_COLORS = Object.freeze({
        original: { light: '#f4f8ff', dark: '#0d1726' },
        cosmic: { light: '#f3f2ff', dark: '#090d29' },
        aurora: { light: '#f2fcfb', dark: '#071d25' },
        particles: { light: '#edf7fc', dark: '#05172a' },
        esports: { light: '#fff5f8', dark: '#100919' },
        arcade: { light: '#fff8fb', dark: '#190a29' },
        gold: { light: '#faf7f1', dark: '#17130e' },
        botanical: { light: '#f4f5eb', dark: '#13241d' },
        porcelain: { light: '#eff6f3', dark: '#14272a' },
        ink: { light: '#f4f3ef', dark: '#1b2220' },
        pearl: { light: '#f8f5fa', dark: '#211d2c' },
        ocean: { light: '#edf5f8', dark: '#102331' },
    });
    let currentSite = null;
    let refreshPromise = null;
    function normalizedTheme(value) {
        const key = String(value || '').trim().toLowerCase();
        return THEMES.has(key) ? key : '';
    }
    function automaticMode() {
        try {
            return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        }
        catch {
            return 'light';
        }
    }
    function savedMode() {
        return automaticMode();
    }
    function readHint() {
        const requestedSite = new URLSearchParams(location.search).get('site')?.trim() || '';
        const read = (storage) => {
            try {
                const value = JSON.parse(storage.getItem(SITE_HINT_KEY) || 'null');
                return value && typeof value === 'object' && (!requestedSite || value.id === requestedSite) ? value : null;
            }
            catch {
                return null;
            }
        };
        try {
            return read(sessionStorage) || read(localStorage);
        }
        catch {
            return null;
        }
    }
    function siteTheme(site) {
        return normalizedTheme(site?.appearance?.defaultTheme || site?.theme);
    }
    function apply(site = currentSite) {
        const root = document.documentElement;
        const fixedTheme = normalizedTheme(root.dataset.ngGameFixedAppearance);
        const fixedMode = root.dataset.ngGameFixedMode === 'dark' || root.dataset.ngGameFixedMode === 'light'
            ? root.dataset.ngGameFixedMode
            : '';
        const theme = fixedTheme || siteTheme(site) || normalizedTheme(root.dataset.uiTheme) || 'original';
        const mode = fixedMode || savedMode();
        root.dataset.uiTheme = theme;
        root.dataset.theme = mode;
        root.style.colorScheme = mode;
        const meta = document.querySelector('meta[name="theme-color"]');
        const gameThemeColor = fixedTheme && /^#[0-9a-f]{6}$/i.test(root.dataset.ngGameThemeColor || '')
            ? root.dataset.ngGameThemeColor
            : THEME_COLORS[theme][mode];
        if (meta)
            meta.setAttribute('content', gameThemeColor);
        window.dispatchEvent(new CustomEvent('ng-game-appearance-change', { detail: { theme, mode } }));
        return { theme, mode };
    }
    function cacheHint(site) {
        const theme = siteTheme(site);
        if (!theme)
            return;
        const hint = {
            id: String(site.id || site.siteId || ''),
            mainDomain: String(site.mainDomain || ''),
            theme,
            appearance: { defaultTheme: theme },
            cachedAt: Date.now(),
        };
        const value = JSON.stringify(hint);
        try {
            sessionStorage.setItem(SITE_HINT_KEY, value);
        }
        catch { }
        try {
            localStorage.setItem(SITE_HINT_KEY, value);
        }
        catch { }
    }
    function siteConfigUrl() {
        const site = new URLSearchParams(location.search).get('site');
        return `/api/public/site-config${site ? `?site=${encodeURIComponent(site)}` : ''}`;
    }
    function refresh() {
        if (refreshPromise)
            return refreshPromise;
        refreshPromise = (async () => {
            const controller = new AbortController();
            const timer = window.setTimeout(() => controller.abort(), 8000);
            try {
                const response = await fetch(siteConfigUrl(), {
                    credentials: 'same-origin',
                    headers: { Accept: 'application/json' },
                    signal: controller.signal,
                });
                if (!response.ok)
                    return apply();
                const payload = await response.json();
                const site = payload?.site || payload;
                if (!site || !siteTheme(site))
                    return apply();
                currentSite = site;
                cacheHint(site);
                return apply(site);
            }
            catch {
                return apply();
            }
            finally {
                window.clearTimeout(timer);
            }
        })().finally(() => { refreshPromise = null; });
        return refreshPromise;
    }
    currentSite = readHint();
    apply(currentSite);
    const explicitSite = new URLSearchParams(location.search).get('site')?.trim();
    if (!normalizedTheme(document.documentElement.dataset.ngGameFixedAppearance) || explicitSite)
        void refresh();
    window.addEventListener('ng-site-config-applied', (event) => {
        const site = event.detail?.site;
        if (!site || !siteTheme(site))
            return;
        currentSite = site;
        cacheHint(site);
        apply(site);
    });
    window.addEventListener('pageshow', (event) => {
        currentSite = readHint() || currentSite;
        apply(currentSite);
        if (event.persisted)
            void refresh();
    });
    window.addEventListener('storage', (event) => {
        if (event.key !== SITE_HINT_KEY && event.key !== MODE_KEY)
            return;
        currentSite = readHint() || currentSite;
        apply(currentSite);
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden)
            apply(currentSite);
    });
    const systemPreference = window.matchMedia?.('(prefers-color-scheme: dark)');
    const syncSystemMode = () => apply(currentSite);
    if (systemPreference?.addEventListener)
        systemPreference.addEventListener('change', syncSystemMode);
    else
        systemPreference?.addListener?.(syncSystemMode);
    window.NGGameAppearance = Object.freeze({ apply, refresh, current: () => apply(currentSite) });
})();
