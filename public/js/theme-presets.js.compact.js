(function () {
    'use strict';
    var themes = [
        { key: 'original', label: '原始 UI' },
        { key: 'cosmic', label: '星空宇宙' },
        { key: 'aurora', label: '极光幻境' },
        { key: 'particles', label: '数字未来' },
        { key: 'esports', label: '电竞竞技' },
        { key: 'arcade', label: '电玩娱乐' },
        { key: 'gold', label: '曜金旗舰' }, { key: 'botanical', label: '松语鎏金' }, { key: 'porcelain', label: '青瓷雅韵' }, { key: 'ink', label: '水墨竹影' }, { key: 'pearl', label: '月白流光' }, { key: 'ocean', label: '深海蓝调' },
    ];
    var aliases = {
        '原始 UI': 'original', '原始UI': 'original', original: 'original', minimal: 'original', '极简风': 'original',
        '星空宇宙': 'cosmic', cosmic: 'cosmic', '曜石蓝': 'cosmic', '鎏金黑': 'cosmic',
        '极光流体': 'aurora', '极光幻境': 'aurora', aurora: 'aurora',
        '科技粒子': 'particles', '数字未来': 'particles', particles: 'particles', digital: 'particles',
        '电竞竞技': 'esports', esports: 'esports', '电竞科技风': 'esports', 'esports-tech': 'esports',
        '电玩娱乐': 'arcade', arcade: 'arcade', '博彩电玩风': 'arcade', 'casino-arcade': 'arcade',
        botanical: 'botanical', porcelain: 'porcelain', ink: 'ink', pearl: 'pearl', ocean: 'ocean',
        '曜金旗舰': 'gold', '松语鎏金': 'botanical', '青瓷雅韵': 'porcelain', '水墨竹影': 'ink', '月白流光': 'pearl', '深海蓝调': 'ocean', gold: 'gold', '高端商务风': 'gold', 'luxury-business': 'gold',
        '未来网格': 'esports', grid: 'esports', '赛博朋克风': 'esports', cyberpunk: 'esports',
        '梦幻光影': 'gold', dream: 'gold',
    };
    var motionLevels = ['high', 'standard', 'low', 'off'];
    var state = { appearance: {}, theme: 'original', motion: 'standard' };
    var switchTimer = 0;
    if (typeof location === 'object' && document.documentElement) {
        var suitePath = String(location.pathname || '').replace(/\/+$/, '') || '/';
        document.documentElement.dataset.ngThemePage = suitePath === '/rank' ? 'rank'
            : suitePath === '/discover' ? 'discover'
                : ['/service-center', '/member-profile', '/service'].indexOf(suitePath) >= 0 ? 'member'
                    : ['/stage', '/notice', '/notifications', '/daily-lottery'].indexOf(suitePath) >= 0 ? 'community' : 'home';
    }
    function normalizeTheme(value) {
        return aliases[String(value || '').trim()] || 'original';
    }
    function normalizeMotion(value) {
        var motion = String(value || '').trim().toLowerCase();
        return motionLevels.indexOf(motion) >= 0 ? motion : 'standard';
    }
    function enabledThemes(appearance) {
        var raw = Array.isArray(appearance.enabledThemes) ? appearance.enabledThemes : null;
        var input = raw ? raw.map(normalizeTheme) : themes.map(function (item) { return item.key; });
        if (raw && raw.indexOf('grid') >= 0 && raw.indexOf('dream') >= 0 && input.indexOf('arcade') < 0)
            input.push('arcade');
        var enabled = themes.map(function (item) { return item.key; }).filter(function (key) { return key === 'original' || input.indexOf(key) >= 0; });
        return enabled.length ? enabled : ['original'];
    }
    function automaticMotion(value) {
        var requested = normalizeMotion(value);
        if (requested === 'off')
            return 'off';
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
            return 'off';
        return requested;
    }
    function updateMeta() {
        var root = document.documentElement;
        var color = getComputedStyle(root).getPropertyValue('--ng-theme-color').trim();
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta && color)
            meta.setAttribute('content', color);
    }
    function commitTheme(next) {
        state.theme = next;
        var root = document.documentElement;
        var changed = root.dataset.uiTheme !== next;
        root.dataset.uiTheme = next;
        root.classList.toggle('ng-skin-active', next !== 'original');
        if (changed) {
            root.classList.add('ng-theme-switching');
            if (switchTimer)
                window.clearTimeout(switchTimer);
            switchTimer = window.setTimeout(function () {
                root.classList.remove('ng-theme-switching');
                switchTimer = 0;
            }, 420);
        }
        updateMeta();
        window.dispatchEvent(new CustomEvent('ng-ui-skin-change', { detail: { theme: next } }));
        return next;
    }
    function applyTheme(value) {
        var enabled = enabledThemes(state.appearance);
        var requested = normalizeTheme(value);
        var next = enabled.indexOf(requested) >= 0 ? requested : normalizeTheme(state.appearance.defaultTheme);
        if (enabled.indexOf(next) < 0)
            next = 'original';
        document.querySelectorAll('#ng-active-skin-stylesheet,#ng-active-skin-stylesheet-pending').forEach(function (link) { link.remove(); });
        return commitTheme(next);
    }
    function applyMotion(value) {
        var requested = normalizeMotion(value);
        state.motion = requested;
        var effective = automaticMotion(requested);
        document.documentElement.dataset.motion = effective;
        document.documentElement.classList.toggle('ng-reduce-motion', effective === 'off');
        window.dispatchEvent(new CustomEvent('ng-ui-motion-change', {
            detail: { requested: requested, effective: effective },
        }));
        return effective;
    }
    function configure(site) {
        site = site || {};
        var appearance = site.appearance && typeof site.appearance === 'object' ? site.appearance : {};
        state.appearance = {
            defaultTheme: normalizeTheme(appearance.defaultTheme || site.theme || 'original'),
            enabledThemes: enabledThemes(appearance),
            defaultMode: appearance.defaultMode === 'dark' ? 'dark' : 'light',
            allowUserTheme: false,
            allowUserMotion: false,
            motionLevel: normalizeMotion(appearance.motionLevel || 'standard'),
        };
        try {
            localStorage.removeItem('ng_ui_theme');
            localStorage.removeItem('ng_motion_level');
        }
        catch (_) { }
        applyTheme(state.appearance.defaultTheme);
        applyMotion(state.appearance.motionLevel);
        loadObservation(site);
    }
    var observationChoice = Math.random(), observationLoading = false;
    function loadObservation(site) {
        if (/^\/(?:control-center|site-admin|member-admin)(?:\/|$)/.test(location.pathname))
            return;
        var config = site && site.observability;
        if (!config || !config.enabled || observationChoice >= Math.min(0.1, Number(config.sampleRate) || 0) || observationLoading || window.NGFleetObservation)
            return;
        observationLoading = true;
        var load = function () {
            var script = document.createElement('script');
            script.src = '/js/fleet-observation.js?v=1-hb5ecc869cd04';
            script.onerror = function () { observationLoading = false; script.remove(); };
            document.head.appendChild(script);
        };
        if (window.requestIdleCallback)
            window.requestIdleCallback(load, { timeout: 3000 });
        else
            setTimeout(load, 1000);
    }
    document.addEventListener('visibilitychange', function () {
        document.documentElement.classList.toggle('ng-page-hidden', document.hidden);
    });
    window.addEventListener('ng-site-config-applied', function (event) { configure(event.detail && event.detail.site); });
    function syncMotion() { applyMotion(state.motion); }
    ['(prefers-reduced-motion: reduce)'].forEach(function (query) {
        var preference = window.matchMedia && window.matchMedia(query);
        if (preference && preference.addEventListener)
            preference.addEventListener('change', syncMotion);
        else if (preference && preference.addListener)
            preference.addListener(syncMotion);
    });
    window.addEventListener('error', function (event) {
        if (/theme|skin|animation/i.test(String(event && event.message || ''))) {
            applyMotion('off');
        }
    });
    window.NGThemePresets = Object.freeze({
        normalize: normalizeTheme,
        themes: themes.slice(),
        configure: configure,
        current: function () { return { theme: state.theme, motion: document.documentElement.dataset.motion || 'standard' }; },
    });
    var bootTheme = normalizeTheme(document.documentElement.dataset.uiTheme || 'original');
    var bootMotion = document.documentElement.dataset.motion || 'standard';
    try {
        bootMotion = getComputedStyle(document.documentElement).getPropertyValue('--ng-site-motion').trim() || bootMotion;
    }
    catch (_) { }
    configure(window.__NG_SITE_CONFIG__ || { theme: bootTheme, appearance: { defaultTheme: bootTheme, motionLevel: bootMotion } });
})();
