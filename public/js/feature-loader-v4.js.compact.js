(() => {
    'use strict';
    const loadedScripts = new Set();
    const loadedStyles = new Set();
    const pendingScripts = new Map();
    const pendingStyles = new Map();
    let primaryNavigationSequence = 0;
    let pendingFeatureButton = null;
    const RESOURCE_TIMEOUT_MS = 15000;
    const PRIMARY_NAV_LAYOUT = [
        ['trial', '试玩模拟'],
        ['lottery', '开奖中心'],
        ['recommendation', '推荐平台'],
        ['movies', '在线电影'],
        ['adult', '深夜福利'],
    ];
    const features = {
        lottery: { script: '/js/lottery-entry.js?v=17-h1fdecd957582' },
        trial: { script: '/js/trial-direct.js?v=22-20261223-embed', style: '/css/trial-brand-effects.css?v=3-hf48af2a4f9b5' },
        movies: { script: '/js/catalog-entry-v12.js?v=vtlazy-20261222-r1', style: '/css/catalog-list-v12.css?v=15-h7f6c3f3dbd1a' },
        adult: { script: '/js/catalog-entry-v12.js?v=vtlazy-20261222-r1', style: '/css/catalog-list-v12.css?v=15-h7f6c3f3dbd1a' },
    };
    function syncPrimaryNavigationLayout() {
        const navigation = document.querySelector('.category-buttons');
        if (!navigation)
            return false;
        let buttons = Array.from(navigation.querySelectorAll('.category-button'));
        const layout = PRIMARY_NAV_LAYOUT.slice();
        const entries = layout.map(([role, label]) => ({
            role,
            label,
            button: buttons.find((candidate) => candidate.dataset.fixedCategory === role)
                || buttons.find((candidate) => candidate.textContent.trim() === label),
        }));
        if (!entries.every((entry) => entry.button))
            return false;
        entries.forEach(({ role, button }, index) => {
            button.dataset.fixedCategory = role;
            button.style.order = String(index);
            button.classList.toggle('fixed-primary-category', role === 'trial' || role === 'lottery');
            if (role === 'movies' || role === 'adult')
                button.dataset.collectorType = role;
            else
                delete button.dataset.collectorType;
        });
        return true;
    }
    function startPrimaryNavigationSync() {
        if (syncPrimaryNavigationLayout())
            return;
        const observer = new MutationObserver(() => {
            if (syncPrimaryNavigationLayout())
                observer.disconnect();
        });
        observer.observe(document.body, { childList: true, subtree: true });
        window.setTimeout(() => observer.disconnect(), 15000);
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startPrimaryNavigationSync, { once: true });
    }
    else {
        startPrimaryNavigationSync();
    }
    function announceLoadError(message) {
        let status = document.getElementById('ng-feature-loader-status');
        if (!status) {
            status = document.createElement('div');
            status.id = 'ng-feature-loader-status';
            status.className = 'ng-feature-loader-status';
            status.setAttribute('role', 'alert');
            status.setAttribute('aria-live', 'assertive');
            document.body.appendChild(status);
        }
        status.textContent = message || '功能暂时加载失败，请稍后重试。';
        status.hidden = false;
        window.clearTimeout(status._hideTimer);
        status._hideTimer = window.setTimeout(() => { status.hidden = true; }, 4200);
    }
    function loadStyle(href) {
        if (!href || loadedStyles.has(href))
            return Promise.resolve();
        if (pendingStyles.has(href))
            return pendingStyles.get(href);
        const pending = new Promise((resolve, reject) => {
            const link = document.createElement('link');
            let settled = false;
            const finish = (error) => {
                if (settled)
                    return;
                settled = true;
                window.clearTimeout(timeout);
                pendingStyles.delete(href);
                if (error) {
                    link.remove();
                    reject(error);
                }
                else {
                    loadedStyles.add(href);
                    resolve();
                }
            };
            const timeout = window.setTimeout(() => finish(new Error(`功能样式加载超时：${href.split('?')[0]}`)), RESOURCE_TIMEOUT_MS);
            link.rel = 'stylesheet';
            link.href = href;
            link.dataset.ngFeatureStyle = href;
            link.onload = () => finish();
            link.onerror = () => finish(new Error(`功能样式加载失败：${href.split('?')[0]}`));
            document.head.appendChild(link);
        });
        pendingStyles.set(href, pending);
        return pending;
    }
    function loadScript(src) {
        if (!src || loadedScripts.has(src))
            return Promise.resolve();
        if (pendingScripts.has(src))
            return pendingScripts.get(src);
        const pending = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            let settled = false;
            const finish = (error) => {
                if (settled)
                    return;
                settled = true;
                window.clearTimeout(timeout);
                pendingScripts.delete(src);
                if (error) {
                    script.remove();
                    reject(error);
                }
                else {
                    loadedScripts.add(src);
                    resolve();
                }
            };
            const timeout = window.setTimeout(() => finish(new Error(`功能资源加载超时：${src.split('?')[0]}`)), RESOURCE_TIMEOUT_MS);
            script.src = src;
            script.defer = true;
            script.dataset.ngFeatureScript = src;
            script.onload = () => finish();
            script.onerror = () => finish(new Error(`功能资源加载失败：${src.split('?')[0]}`));
            document.body.appendChild(script);
        });
        pendingScripts.set(src, pending);
        return pending;
    }
    function ensureFeature(name) {
        const feature = features[name];
        if (!feature || feature.preloaded)
            return Promise.resolve();
        return Promise.all([loadStyle(feature.style), loadStyle(feature.isolatedStyle), loadScript(feature.script)]);
    }
    function featureReady(feature) {
        return loadedScripts.has(feature.script)
            && (!feature.style || loadedStyles.has(feature.style))
            && (!feature.isolatedStyle || loadedStyles.has(feature.isolatedStyle));
    }
    function featureFromButton(button) {
        const explicit = button.dataset.fixedCategory || button.dataset.collectorType || '';
        if (features[explicit])
            return explicit;
        return ({
            '试玩模拟': 'trial',
            '开奖中心': 'lottery',
            '在线电影': 'movies',
            '深夜福利': 'adult',
        })[button.textContent.trim()] || '';
    }
    document.addEventListener('click', async (event) => {
        const button = event.target.closest?.('.category-button');
        if (!button)
            return;
        const activationSequence = ++primaryNavigationSequence;
        if (pendingFeatureButton && pendingFeatureButton !== button) {
            pendingFeatureButton.removeAttribute('aria-busy');
        }
        const featureName = featureFromButton(button);
        const feature = features[featureName];
        if (!feature || feature.preloaded || featureReady(feature))
            return;
        event.preventDefault();
        event.stopImmediatePropagation();
        pendingFeatureButton = button;
        button.setAttribute('aria-busy', 'true');
        try {
            await ensureFeature(featureName);
            button.removeAttribute('aria-busy');
            if (pendingFeatureButton === button)
                pendingFeatureButton = null;
            if (activationSequence !== primaryNavigationSequence)
                return;
            button.click();
        }
        catch (error) {
            button.removeAttribute('aria-busy');
            if (pendingFeatureButton === button)
                pendingFeatureButton = null;
            if (activationSequence !== primaryNavigationSequence)
                return;
            announceLoadError(error.message || '功能暂时加载失败，请稍后重试。');
            window.dispatchEvent(new CustomEvent('ng-feature-load-error', { detail: { feature: featureName, message: error.message } }));
        }
    }, true);
    function applyOptionalFeatures(site) {
        if (!site || typeof site !== 'object')
            return;
        const tasks = [];
        const siteId = String(site.id || '').trim().toLowerCase();
        if (/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(siteId) && (!site.status || site.status === 'RUNNING')) {
            tasks.push(loadStyle('/css/canada-trial-entry.css?v=4-hafc0ea4bf010'));
            tasks.push(loadScript('/js/canada-trial-entry.js?v=6-he7829a314ec8'));
        }
        const activities = Array.isArray(site.activities) ? site.activities : [];
        if (site.activitySettings?.enabled === true && activities.some((item) => item?.enabled !== false)) {
            tasks.push(loadStyle('/css/activity-hall.css?v=12-h2dc4e6e6028f'));
            tasks.push(loadScript('/js/activity-hall.js?v=vtlazy-20261222-r1'));
        }
        const services = Array.isArray(site.services) ? site.services : [];
        if (services.some((item) => item?.enabled !== false) || site.service?.name || site.service?.contact) {
            tasks.push(loadScript('/js/service-actions.js?v=vtlazy-20261222-r1'));
        }
        return Promise.allSettled(tasks);
    }
    const initialFeature = () => {
        const section = new URLSearchParams(location.search).get('section') || '';
        return features[section] ? section : '';
    };
    const scheduleInitialFeature = () => {
        const name = initialFeature();
        if (!name)
            return;
        const run = () => ensureFeature(name).catch((error) => announceLoadError(error.message));
        if (document.readyState === 'loading')
            document.addEventListener('DOMContentLoaded', run, { once: true });
        else
            run();
    };
    let pendingOptionalSite = null;
    let optionalTimer = 0;
    const scheduleOptionalFeatures = (site) => {
        pendingOptionalSite = site;
        if (optionalTimer)
            return;
        optionalTimer = window.setTimeout(() => {
            optionalTimer = 0;
            const nextSite = pendingOptionalSite;
            pendingOptionalSite = null;
            applyOptionalFeatures(nextSite);
        }, 0);
    };
    window.addEventListener('ng-site-config-applied', (event) => scheduleOptionalFeatures(event.detail?.site));
    if (window.__NG_SITE_CONFIG__)
        scheduleOptionalFeatures(window.__NG_SITE_CONFIG__);
    scheduleInitialFeature();
})();
