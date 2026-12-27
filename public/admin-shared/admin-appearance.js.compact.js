(() => {
    'use strict';
    if (window.__NG_ADMIN_APPEARANCE__)
        return;
    window.__NG_ADMIN_APPEARANCE__ = true;
    const SITE_HINT_KEY = 'ng-shell-site-hint:v1';
    const MASTER_SESSION_KEY = 'ng-master-auth-v2';
    const TENANT_SESSION_KEY = 'ng-tenant-auth-v2';
    const THEMES = new Set(['original', 'cosmic', 'aurora', 'particles', 'esports', 'arcade', 'gold', 'botanical', 'porcelain', 'ink', 'pearl', 'ocean']);
    const ALIASES = {
        original: 'original', minimal: 'original', '原始 ui': 'original', '原始ui': 'original', '极简风': 'original',
        cosmic: 'cosmic', '星空宇宙': 'cosmic', '曜石蓝': 'cosmic', '鏏金黑': 'cosmic',
        aurora: 'aurora', '极光流体': 'aurora', '极光幻境': 'aurora',
        particles: 'particles', digital: 'particles', '科技粒子': 'particles', '数字未来': 'particles',
        esports: 'esports', 'esports-tech': 'esports', '电竞竞技': 'esports', '电竞科技风': 'esports',
        arcade: 'arcade', 'casino-arcade': 'arcade', '电玩娱乐': 'arcade', '博彩电玩风': 'arcade',
        gold: 'gold', botanical: 'botanical', '松语鎏金': 'botanical', porcelain: 'porcelain', '青瓷雅韵': 'porcelain', ink: 'ink', '水墨竹影': 'ink', pearl: 'pearl', '月白流光': 'pearl', ocean: 'ocean', '深海蓝调': 'ocean', 'luxury-business': 'gold', '曜金旗舰': 'gold', '松语鎏金': 'botanical', '青瓷雅韵': 'porcelain', '水墨竹影': 'ink', '月白流光': 'pearl', '深海蓝调': 'ocean', '高端商务风': 'gold',
    };
    function normalizeTheme(value) {
        const key = String(value || '').trim().toLowerCase();
        const normalized = ALIASES[key] || key;
        return THEMES.has(normalized) ? normalized : 'original';
    }
    const PREVIEW_THEME = new URLSearchParams(location.search).get('uiTheme');
    const fixedOriginal = /^\/(?:control-center|site-admin)(?:\/|$)/.test(location.pathname);
    const systemMode = window.matchMedia?.('(prefers-color-scheme: dark)');
    let confirmedTheme = '';
    function safeStorage(storageName, key) {
        try {
            return window[storageName].getItem(key) || '';
        }
        catch (_) {
            return '';
        }
    }
    function readJson(storageName, key) {
        try {
            return JSON.parse(safeStorage(storageName, key) || 'null');
        }
        catch (_) {
            return null;
        }
    }
    function cachedTheme() {
        if (PREVIEW_THEME)
            return normalizeTheme(PREVIEW_THEME);
        for (const storageName of ['sessionStorage', 'localStorage']) {
            const hint = readJson(storageName, SITE_HINT_KEY);
            const session = readJson('sessionStorage', TENANT_SESSION_KEY) || readJson('sessionStorage', MASTER_SESSION_KEY);
            const requestedSite = new URLSearchParams(location.search).get('site') || session?.user?.siteCode || window.__NAV_CONFIG__?.LINE_SITE_ID;
            if (requestedSite && hint?.id && hint.id !== requestedSite)
                continue;
            const value = hint?.appearance?.defaultTheme || hint?.theme;
            if (value)
                return normalizeTheme(value);
        }
        return normalizeTheme(document.documentElement.dataset.uiTheme);
    }
    function apply(theme = cachedTheme()) {
        const root = document.documentElement;
        const nextTheme = fixedOriginal ? 'original' : normalizeTheme(theme);
        const nextMode = fixedOriginal ? 'light' : (systemMode?.matches ? 'dark' : 'light');
        confirmedTheme = nextTheme;
        root.dataset.uiTheme = nextTheme;
        root.dataset.theme = nextMode;
        root.style.colorScheme = nextMode;
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta)
            meta.content = getComputedStyle(root).getPropertyValue('--admin-browser-color').trim() || (nextMode === 'dark' ? '#0f1725' : '#f4f7fb');
        window.dispatchEvent(new CustomEvent('ng-admin-appearance-change', {
            detail: { theme: nextTheme, mode: nextMode },
        }));
    }
    function sessionSiteCode() {
        const tenant = readJson('sessionStorage', TENANT_SESSION_KEY);
        const master = readJson('sessionStorage', MASTER_SESSION_KEY);
        return String(tenant?.user?.siteCode || master?.user?.siteCode || window.__NAV_CONFIG__?.LINE_SITE_ID || 'ng-official').trim();
    }
    async function refreshFromSite() {
        if (fixedOriginal || PREVIEW_THEME)
            return;
        try {
            const siteCode = sessionSiteCode();
            const response = await fetch(`/api/public/site-config?site=${encodeURIComponent(siteCode)}`, {
                credentials: 'same-origin',
                headers: { Accept: 'application/json' },
            });
            if (!response.ok)
                return;
            const site = await response.json();
            const theme = site?.appearance?.defaultTheme || site?.theme;
            if (theme)
                apply(theme);
        }
        catch (_) {
        }
    }
    apply();
    window.NGAdminAppearance = Object.freeze({ apply, normalizeTheme });
    const syncMode = () => apply(confirmedTheme || cachedTheme());
    if (systemMode?.addEventListener)
        systemMode.addEventListener('change', syncMode);
    else
        systemMode?.addListener?.(syncMode);
    window.addEventListener('pageshow', syncMode);
    window.addEventListener('load', syncMode, { once: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden)
        syncMode(); });
    window.addEventListener('ng-site-config-applied', (event) => {
        const site = event.detail?.site;
        apply(PREVIEW_THEME || site?.appearance?.defaultTheme || site?.theme);
    });
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', refreshFromSite, { once: true });
    else
        refreshFromSite();
})();
