(() => {
    'use strict';
    if (window.NGSiteIcon || window !== window.top)
        return;
    const query = new URLSearchParams(location.search);
    const requested = String(query.get('site') || '').trim();
    const storageKey = 'ng-site-favicon:v1:' + encodeURIComponent(requested || 'host');
    const fallback = document.querySelector('link[data-ng-line-icon]') ? '/default-favicon.svg' : '/static/home/img/default-favicon.svg';
    const lifetime = 12 * 60 * 60 * 1000;
    let source = '', confirmed = false, pending = null;
    function asset(value) {
        if (typeof value !== 'string' || !value.trim() || value.length > 2048)
            return '';
        try {
            const url = new URL(value, location.origin);
            return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
        }
        catch (_) {
            return '';
        }
    }
    function cached() {
        try {
            const value = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
            if (!value || value.version !== 1 || value.origin !== location.origin || value.context !== requested
                || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(value.id || '') || requested && value.id !== requested
                || !Number.isFinite(value.cachedAt) || Date.now() < value.cachedAt || Date.now() - value.cachedAt > lifetime)
                return '';
            return asset(value.href);
        }
        catch (_) {
            return '';
        }
    }
    function paint(value) {
        const href = asset(value);
        if (!href || !document.head)
            return;
        let icons = [...document.querySelectorAll('link[rel~="icon"]')];
        if (!icons.length) {
            const icon = document.createElement('link');
            icon.rel = 'icon';
            icon.dataset.ngSiteIcon = 'true';
            document.head.appendChild(icon);
            icons = [icon];
        }
        for (const icon of icons) {
            if (icon.href !== href)
                icon.href = href;
            if (icon.hasAttribute('type'))
                icon.removeAttribute('type');
            if (icon.hasAttribute('sizes'))
                icon.removeAttribute('sizes');
        }
    }
    function apply(payload) {
        const site = payload?.site || payload?.data || payload;
        const id = String(site?.id || site?.siteId || '').trim();
        if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id) || requested && requested !== id || site?.status && site.status !== 'RUNNING')
            return false;
        const href = asset(site.brandLogo?.favicon || site.appearance?.favicon || site.favicon || fallback);
        if (!href)
            return false;
        source = href;
        confirmed = true;
        paint(source);
        try {
            sessionStorage.setItem(storageKey, JSON.stringify({ version: 1, origin: location.origin, context: requested, id, href, cachedAt: Date.now() }));
        }
        catch (_) { }
        return true;
    }
    function sync() {
        if (!confirmed) {
            const configured = [...document.querySelectorAll('link[rel~="icon"]')].map(icon => asset(icon.getAttribute('href')))
                .find(href => href && !['/static/home/img/default-favicon.svg', '/default-favicon.svg'].includes(new URL(href).pathname));
            if (configured)
                source = configured;
        }
        paint(source || fallback);
    }
    function refresh() {
        if (pending)
            return pending;
        if (window.__NG_SITE_CONFIG__ && apply(window.__NG_SITE_CONFIG__))
            return Promise.resolve(true);
        if (window.NGAppShell?.getSite)
            return window.NGAppShell.getSite().then(apply).catch(() => false);
        if (document.querySelector('link[data-ng-line-icon]') || /^\/(?:speed28|flight-game)(?:\/|$)/.test(location.pathname)
            || document.querySelector('script[src*="/js/app-shell.js"],script[src*="/js/error-page.js"]'))
            return Promise.resolve(false);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const url = '/api/public/site-config' + (requested ? '?site=' + encodeURIComponent(requested) : '');
        pending = fetch(url, { credentials: 'omit', headers: { Accept: 'application/json' }, signal: controller.signal })
            .then(response => response.ok ? response.json() : null).then(apply).catch(() => false)
            .finally(() => { clearTimeout(timer); pending = null; });
        return pending;
    }
    window.NGSiteIcon = Object.freeze({ apply, refresh });
    source = cached();
    sync();
    window.addEventListener('ng-site-config-applied', event => apply(event.detail?.site || event.detail));
    window.addEventListener('pageshow', sync);
    if (document.head)
        new MutationObserver(sync).observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['rel', 'href', 'type', 'sizes'] });
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', refresh, { once: true });
    else
        void refresh();
})();
(() => {
    'use strict';
    if (window.NGMotion)
        return;
    const root = document.documentElement;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const interactiveSelector = 'button, a, [role="button"], [role="tab"], .go, .el-button';
    let pressTimer = 0;
    let pressedTarget = null;
    let cardTimer = 0, pressedCard = null;
    const running = new Set(), tweenFinishes = new Set();
    let legacyObserver = null;
    const nodeAnimations = new WeakMap();
    const cardSelector = '.card,.game-card,.collector-card,.gh-platform-card,.ng-hub-card,.ng-discover-card,.ng-category-card';
    const profiles = {
        original: { icon: [{ transform: 'none' }, { transform: 'scale(1.04)' }, { transform: 'none' }], enter: [{ opacity: 0, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], exit: 'scale(.985)', rank: 'scale(.995)', number: 'scale(1.02)', count: 420 },
        cosmic: { icon: [{ transform: 'none' }, { transform: 'rotate(4deg) scale(1.035)' }, { transform: 'none' }], enter: [{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], exit: 'scale(.97)', rank: 'scale(.985)', number: 'scale(1.03)', count: 480 },
        aurora: { icon: [{ transform: 'none' }, { transform: 'translateY(-1px) scale(1.025)' }, { transform: 'none' }], enter: [{ opacity: 0, transform: 'translateY(6px) scale(.995)' }, { opacity: 1, transform: 'none' }], exit: 'translateY(4px)', rank: 'translateX(3px)', number: 'translateY(-1px)', count: 460 },
        particles: { icon: [{ opacity: 1, transform: 'none' }, { opacity: .72, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], enter: [{ opacity: 0, transform: 'translateX(4px)' }, { opacity: 1, transform: 'none' }], exit: 'translateX(3px)', rank: 'translateX(-3px)', number: 'translateX(1px)', count: 360 },
        esports: { icon: [{ transform: 'none' }, { transform: 'translateY(-1px) rotate(-3deg)' }, { transform: 'none' }], enter: [{ opacity: 0, transform: 'translateX(-5px) scale(.99)' }, { opacity: 1, transform: 'none' }], exit: 'translateX(4px) scale(.99)', rank: 'translateX(4px)', number: 'translateY(-1px)', count: 300 },
        arcade: { icon: [{ transform: 'none' }, { transform: 'scale(1.05)' }, { transform: 'none' }], enter: [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], exit: 'scale(.96)', rank: 'scale(1.015)', number: 'scale(1.04)', count: 440 },
        gold: { icon: [{ transform: 'none' }, { transform: 'rotate(2deg) scale(1.02)' }, { transform: 'none' }], enter: [{ opacity: 0, transform: 'translateY(3px) scale(.995)' }, { opacity: 1, transform: 'none' }], exit: 'translateY(-3px) scale(.995)', rank: 'scale(.995)', number: 'scale(1.015)', count: 520 },
    };
    const profile = () => profiles[root.dataset.uiTheme] || profiles.original;
    function iconFeedback(control) {
        if (control.closest('.ng-bottom-nav'))
            return;
        if (control.closest('.ng-hub-grid--media'))
            return;
        const icon = control.querySelector('.ng-ai-icon,.ng-symbol-icon,.ng-community-icon,.ng-bottom-nav__icon,.ng-segmented-icon,.ng-category-card__icon,.nav-icon,[data-ng-symbol-slot],svg[aria-hidden="true"]');
        if (icon)
            animate(icon, profile().icon, { duration: 220 });
    }
    const enabled = () => !document.hidden && !reducedMotion.matches && root.dataset.motion !== 'off';
    function stop() {
        clearCardState();
        for (const animation of running)
            animation.cancel();
        running.clear();
        for (const finish of tweenFinishes)
            finish();
    }
    function animate(node, frames, options = {}) {
        if (!node?.isConnected || !enabled() || typeof node.animate !== 'function' || running.size >= 40)
            return null;
        nodeAnimations.get(node)?.cancel();
        const animation = node.animate(frames, { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)', ...options });
        nodeAnimations.set(node, animation);
        running.add(animation);
        const finished = () => { running.delete(animation); if (nodeAnimations.get(node) === animation)
            nodeAnimations.delete(node); };
        animation.finished.then(finished, finished);
        return animation;
    }
    function remove(node) {
        if (!node)
            return;
        node.inert = true;
        node.setAttribute('aria-hidden', 'true');
        node.style.pointerEvents = 'none';
        const animation = animate(node, surfaceFrames(node, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: profile().exit }]), { duration: 180 });
        if (!animation) {
            node.remove();
            return;
        }
        const finish = () => node.remove();
        animation.finished.then(finish, finish);
    }
    function surfaceFrames(node, frames) {
        const base = window.getComputedStyle?.(node)?.transform || 'none';
        return base === 'none' ? frames : frames.map(frame => ({ ...frame, transform: frame.transform === 'none' ? base : base + ' ' + frame.transform }));
    }
    function enter(node) {
        node?.getAnimations?.().filter(animation => animation.animationName?.startsWith('ng-panel-')).forEach(animation => animation.cancel());
        return animate(node, surfaceFrames(node, profile().enter));
    }
    function bindNavigation() { }
    function captureRank(scope) {
        const previous = new Map();
        for (const node of scope.querySelectorAll('[data-rank-key]')) {
            if (!node.dataset.rankKey || !node.getClientRects().length)
                continue;
            previous.set(node.dataset.rankKey, { rank: Number(node.dataset.rank), points: Number(node.dataset.points), top: node.getBoundingClientRect().top });
        }
        return previous;
    }
    function rankChanges(scope, previous) {
        if (!enabled() || !previous?.size)
            return;
        for (const node of scope.querySelectorAll('[data-rank-key]')) {
            node.querySelectorAll('.ng-rank-change').forEach(change => change.remove());
            const old = previous.get(node.dataset.rankKey), rank = Number(node.dataset.rank), points = Number(node.dataset.points);
            if (!old || !node.getClientRects().length || (old.rank === rank && old.points === points))
                continue;
            if (old.rank !== rank) {
                const label = node.querySelector('.ng-rank-no,.ng-rank-podium-name,.ng-identity-name');
                if (label) {
                    const change = document.createElement('span');
                    change.className = 'ng-rank-change';
                    change.dataset.direction = rank < old.rank ? 'up' : 'down';
                    change.textContent = rank < old.rank ? '↑' : '↓';
                    change.setAttribute('aria-label', `较上次${rank < old.rank ? '上升' : '下降'} ${Math.abs(rank - old.rank)} 名`);
                    label.appendChild(change);
                }
                const distance = Math.max(-80, Math.min(80, old.top - node.getBoundingClientRect().top));
                animate(node, [{ transform: `translateY(${distance}px) ${profile().rank}`, opacity: .65 }, { transform: 'none', opacity: 1 }], { duration: 240 });
            }
            const value = node.querySelector('[data-rank-value]');
            if (!value || old.points === points || !Number.isFinite(old.points) || !Number.isFinite(points) || tweenFinishes.size >= 12)
                continue;
            const finalText = value.textContent, started = performance.now();
            const feedback = profile();
            animate(value, [{ transform: 'none' }, { transform: feedback.number }, { transform: 'none' }], { duration: 240 });
            let frame = 0;
            const finish = () => { cancelAnimationFrame(frame); value.textContent = finalText; tweenFinishes.delete(finish); };
            tweenFinishes.add(finish);
            const tick = now => {
                const progress = Math.min(1, (now - started) / feedback.count);
                if (!enabled() || !value.isConnected || progress === 1) {
                    finish();
                    return;
                }
                const eased = root.dataset.uiTheme === 'particles' ? progress : 1 - (1 - progress) ** 3;
                const number = Math.round(old.points + (points - old.points) * eased);
                value.textContent = `${finalText.startsWith('+') && number > 0 ? '+' : ''}${number.toLocaleString('zh-CN')}`;
                frame = requestAnimationFrame(tick);
            };
            frame = requestAnimationFrame(tick);
        }
    }
    window.NGMotion = Object.freeze({ enabled, animate, enter, remove, bindNavigation, captureRank, rankChanges, profile: () => root.dataset.uiTheme in profiles ? root.dataset.uiTheme : 'original' });
    root.classList.add('ng-motion-ready');
    root.classList.toggle('ng-interaction-paused', document.hidden);
    const legacyAtmosphereSelector = '.wm,canvas#bg-particles,.ng-mobile-theme-atmosphere,.ng-theme-scene,.ng-theme-hero-art';
    let backgroundReady = null;
    function syncScene() {
        const ambient = document.querySelector?.('.ng-motion-ambient');
        if (!ambient)
            return;
        if (!enabled()) {
            window.NGVantaBackground?.sync();
            return;
        }
        if (window.NGVantaBackground) {
            void window.NGVantaBackground.sync();
            return;
        }
        if (!backgroundReady)
            backgroundReady = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = '/js/vanta-background.js?v=1-hecd2ed4c1051';
                script.defer = true;
                script.onload = resolve;
                script.onerror = () => { backgroundReady = null; script.remove(); reject(Error('BACKGROUND_MODULE_UNAVAILABLE')); };
                document.head.append(script);
            });
        backgroundReady.then(() => window.NGVantaBackground?.sync()).catch(() => { });
    }
    function retireLegacyAtmosphere(scope = document) {
        if (scope.matches?.(legacyAtmosphereSelector)) {
            scope.remove();
            return;
        }
        for (const legacy of scope.querySelectorAll(legacyAtmosphereSelector))
            legacy.remove();
    }
    function mount() {
        retireLegacyAtmosphere();
        if (window === window.top && !/^\/(?:speed28|canada-trial|flight-game|catalog-player-frame)/.test(location.pathname) && !document.querySelector('.ng-motion-ambient')) {
            const ambient = document.createElement('div');
            ambient.className = 'ng-motion-ambient';
            ambient.setAttribute('aria-hidden', 'true');
            document.body.prepend(ambient);
        }
        syncScene();
        if (!legacyObserver)
            legacyObserver = new MutationObserver(records => {
                for (const record of records) {
                    if (record.type === 'attributes') {
                        syncScene();
                        continue;
                    }
                    for (const node of record.addedNodes) {
                        if (node.nodeType === 1 && node.isConnected)
                            retireLegacyAtmosphere(node);
                    }
                }
            });
        legacyObserver.observe(document.body, { childList: true, subtree: true });
        legacyObserver.observe(root, { attributes: true, attributeFilter: ['data-ui-theme', 'data-theme', 'data-motion'] });
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', mount, { once: true });
    else
        mount();
    const syncMotionPreference = () => {
        root.classList.toggle('ng-motion-reduced', reducedMotion.matches);
        if (reducedMotion.matches)
            stop();
        syncScene();
    };
    const clearPressedState = () => {
        window.clearTimeout(pressTimer);
        pressTimer = 0;
        pressedTarget?.classList.remove('ng-interaction-pressed');
        pressedTarget = null;
    };
    function clearCardState() {
        window.clearTimeout(cardTimer);
        cardTimer = 0;
        pressedCard?.classList.remove('ng-motion-card-active');
        pressedCard = null;
    }
    syncMotionPreference();
    reducedMotion.addEventListener?.('change', syncMotionPreference);
    document.addEventListener('pointerover', event => {
        if (event.pointerType !== 'mouse')
            return;
        const control = event.target.closest?.(interactiveSelector);
        if (!control || control.contains(event.relatedTarget) || control.matches(':disabled,[aria-disabled="true"]'))
            return;
        iconFeedback(control);
    }, { passive: true });
    document.addEventListener('pointerdown', (event) => {
        clearPressedState();
        const target = event.target.closest?.(interactiveSelector);
        if (!target || target.matches(':disabled, [aria-disabled="true"]') || target.closest('.ng-bottom-nav'))
            return;
        if (target.closest('.ng-hub-grid--media'))
            return;
        pressedTarget = target;
        target.classList.add('ng-interaction-pressed');
        iconFeedback(target);
        clearCardState();
        if (event.pointerType !== 'mouse' && enabled()) {
            pressedCard = target.closest(cardSelector);
            pressedCard?.classList.add('ng-motion-card-active');
            if (pressedCard) {
                const travel = parseFloat(getComputedStyle(root).getPropertyValue('--ng-card-travel')) || 420;
                cardTimer = window.setTimeout(clearCardState, Math.min(620, Math.max(300, travel + 20)));
            }
        }
        pressTimer = window.setTimeout(clearPressedState, 160);
    }, { passive: true });
    document.addEventListener('pointerup', clearPressedState, { passive: true });
    const clearInteraction = () => { clearPressedState(); clearCardState(); };
    document.addEventListener('pointercancel', clearInteraction, { passive: true });
    window.addEventListener('blur', clearInteraction);
    window.addEventListener('pagehide', () => { clearPressedState(); stop(); legacyObserver?.disconnect(); window.NGVantaBackground?.dispose(); });
    window.addEventListener('pageshow', mount);
    window.addEventListener('ng-ui-motion-change', () => { if (!enabled())
        stop(); syncScene(); });
    window.addEventListener('ng-ui-skin-change', syncScene);
    document.addEventListener('keydown', event => {
        if (event.repeat || !['Enter', ' '].includes(event.key))
            return;
        const control = event.target.closest?.(interactiveSelector);
        if (!control || control.matches(':disabled,[aria-disabled="true"]'))
            return;
        iconFeedback(control);
    });
    for (const name of ['pageswap', 'pagereveal']) {
        window.addEventListener(name, event => {
            event.viewTransition?.ready?.catch(() => { });
            event.viewTransition?.finished?.catch(() => { });
        });
    }
    document.addEventListener('visibilitychange', () => {
        root.classList.toggle('ng-interaction-paused', document.hidden);
        if (document.hidden) {
            clearPressedState();
            stop();
        }
        syncScene();
    });
})();
