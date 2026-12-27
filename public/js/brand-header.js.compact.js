(() => {
    'use strict';
    if (window.NGBrandHeader || new URLSearchParams(location.search).has('embed'))
        return;
    const pagePath = location.pathname.replace(/\/+$/, '') || '/';
    if (['/speed28', '/canada-trial', '/flight-game'].includes(pagePath))
        return;
    const FALLBACK_TITLE = '南宫集团';
    const DEFAULT_LOGOS = Object.freeze({
        light: '/reference-assets/ng-brand-light-animated.webp',
        dark: '/reference-assets/ng-brand-dark-animated.webp'
    });
    let site = null;
    let pendingSite = null;
    let header = null;
    let memberLoad = null;
    let siteResolved = false;
    let fallbackTimer = 0;
    const cachedAppearance = window.NGShellBootstrap?.read?.() || null;
    function safeAsset(value) {
        if (typeof value !== 'string' || !value.trim())
            return '';
        try {
            const url = new URL(value, location.origin);
            return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
        }
        catch (_) {
            return '';
        }
    }
    function brandTitle(config) {
        return [config?.content?.siteTitle, config?.name].find(value => typeof value === 'string' && value.trim() &&
            !/(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\b|\/))/i.test(value))?.trim() || FALLBACK_TITLE;
    }
    const resourceLoads = new Map();
    function assetKey(value) {
        const url = new URL(value, location.origin);
        return url.origin === location.origin ? url.pathname.replace(/\.js\.compact\.js$/, '.js') : '';
    }
    function ensureResource(path, style = false) {
        const key = assetKey(path);
        if (resourceLoads.has(key))
            return resourceLoads.get(key);
        const selector = style ? 'link[rel="stylesheet"]' : 'script[src]';
        const tag = [...document.querySelectorAll(selector)].find(node => !node.dataset.ngBrandFailed && assetKey(style ? node.href : node.src) === key);
        if (tag && (style && tag.sheet || key === '/js/auth-transport.js' && window.NGAuthTransport || key === '/js/member-auth.js' && window.NGMember))
            return Promise.resolve();
        const load = new Promise((resolve, reject) => {
            const node = tag || document.createElement(style ? 'link' : 'script');
            let settled = false;
            const finish = error => {
                if (settled)
                    return;
                settled = true;
                clearTimeout(timer);
                node.removeEventListener('load', ready);
                node.removeEventListener('error', failed);
                if (error) {
                    node.dataset.ngBrandFailed = '1';
                    if (!tag)
                        node.remove();
                    reject(error);
                }
                else
                    resolve();
            };
            const ready = () => finish();
            const failed = () => finish(new Error('会员组件加载失败'));
            const timer = setTimeout(() => finish(new Error('会员组件加载超时')), 12000);
            node.addEventListener('load', ready, { once: true });
            node.addEventListener('error', failed, { once: true });
            if (!tag) {
                if (style) {
                    node.rel = 'stylesheet';
                    node.href = path;
                }
                else {
                    node.src = path;
                    node.defer = true;
                }
                document.head.appendChild(node);
            }
        }).catch(error => { resourceLoads.delete(key); throw error; });
        resourceLoads.set(key, load);
        return load;
    }
    function prepareMemberAuth() {
        if (window.NGMember) {
            window.dispatchEvent(new CustomEvent('ng-brand-header-ready'));
            return Promise.resolve(window.NGMember.refresh?.());
        }
        if (!memberLoad)
            memberLoad = Promise.all([
                ensureResource('/css/member-auth.css?v=1-h2dd87e3df739', true),
                ensureResource('/js/auth-transport.js?v=clock-20260930-h04c0355bebd7').then(() => ensureResource('/js/member-auth.js?v=vtlazy-20261222-r1')),
            ]).then(() => {
                window.dispatchEvent(new CustomEvent('ng-brand-header-ready'));
                return window.NGMember?.refresh?.();
            }).catch(() => {
                memberLoad = null;
            });
        return memberLoad;
    }
    function defaultLogo(mode) {
        return new URL(DEFAULT_LOGOS[mode === 'dark' ? 'dark' : 'light'], location.origin).href;
    }
    function render() {
        if (!header)
            return;
        const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
        const displaySite = site || cachedAppearance;
        const logo = displaySite?.brandLogo || {};
        const configuredSrc = safeAsset(logo[mode] || logo[mode === 'dark' ? 'light' : 'dark']);
        const useConfigured = Boolean(configuredSrc && imageFailedConfigured(header.querySelector('.brand-logo')) !== configuredSrc);
        const src = useConfigured ? configuredSrc : defaultLogo(mode);
        const image = header.querySelector('.brand-logo');
        const name = header.querySelector('.ng-brand-header__name');
        const title = brandTitle(displaySite);
        name.textContent = title;
        image.alt = title;
        image.dataset.logoMode = useConfigured ? 'configured' : 'default';
        image.dataset.configuredSrc = configuredSrc;
        const appearanceReady = siteResolved || Boolean(cachedAppearance);
        image.hidden = !appearanceReady;
        name.hidden = appearanceReady;
        if (appearanceReady) {
            if (window.NGResponsiveImages)
                window.NGResponsiveImages.apply(image, src, '(max-width: 720px) 189px, 252px');
            else if (image.src !== src)
                image.src = src;
        }
        image.classList.toggle('is-configured', useConfigured);
    }
    function imageFailedConfigured(image) {
        return image?.dataset.failedConfiguredSrc || '';
    }
    function installLoadingWatchdogs() {
        document.querySelectorAll('[data-ng-loading-watchdog]').forEach((root) => {
            if (root.dataset.ngLoadingWatchdogArmed === '1')
                return;
            root.dataset.ngLoadingWatchdogArmed = '1';
            const requested = Number(root.dataset.ngLoadingTimeout || 18000);
            const timeout = Math.min(30000, Math.max(16000, Number.isFinite(requested) ? requested : 18000));
            window.setTimeout(() => {
                if (!root.isConnected || root.hidden || root.closest('[hidden]') || root.getAttribute('aria-busy') !== 'true')
                    return;
                root.setAttribute('aria-busy', 'false');
                const title = root.dataset.ngLoadingTitle || '内容暂时无法加载';
                const message = root.dataset.ngLoadingMessage || '连接等待时间过长，请重新加载。';
                root.innerHTML = `<div class="ng-load-recovery" role="alert"><strong>${title}</strong><p>${message}</p><button type="button">重新加载</button></div>`;
                root.querySelector('button')?.addEventListener('click', () => location.reload(), { once: true });
            }, timeout);
        });
    }
    function mount() {
        if (header?.isConnected)
            return;
        header = document.querySelector('[data-ng-shell-header]') || document.querySelector('[data-ng-brand-header], .page-shell > .fixed-area > header, .page-shell > header');
        if (!header)
            return;
        header.classList.add('ng-brand-header', 'site-header');
        header.setAttribute('aria-label', '站点品牌');
        let row = header.querySelector(':scope > .nav');
        if (!row) {
            row = document.createElement('div');
            row.className = 'nav';
            header.prepend(row);
        }
        row.classList.add('ng-brand-header__row');
        let brand = row.querySelector('.brand');
        if (!brand) {
            brand = document.createElement('div');
            brand.className = 'brand';
            row.prepend(brand);
        }
        let image = brand.querySelector('.brand-logo');
        if (!image) {
            image = document.createElement('img');
            image.className = 'brand-logo';
            image.hidden = true;
            brand.prepend(image);
        }
        image.decoding = 'async';
        image.fetchPriority = 'high';
        image.loading = 'eager';
        let name = brand.querySelector('.ng-brand-header__name');
        if (!name) {
            name = document.createElement('span');
            name.className = 'ng-brand-header__name';
            name.textContent = FALLBACK_TITLE;
            brand.append(name);
        }
        image.addEventListener('error', () => {
            if (image.dataset.logoMode === 'configured' && image.dataset.configuredSrc) {
                image.dataset.failedConfiguredSrc = image.dataset.configuredSrc;
                render();
                return;
            }
            image.hidden = true;
            name.hidden = false;
        });
        image.addEventListener('load', () => {
            if (image.dataset.logoMode === 'configured')
                delete image.dataset.failedConfiguredSrc;
            image.hidden = image.naturalWidth === 0;
            name.hidden = image.naturalWidth > 0;
        });
        let atmosphere = header.querySelector('.ng-motion-header');
        if (!atmosphere) {
            atmosphere = document.createElement('div');
            atmosphere.className = 'ng-motion-header';
            atmosphere.setAttribute('aria-hidden', 'true');
            header.append(atmosphere);
        }
        render();
        window.dispatchEvent(new CustomEvent('ng-brand-header-ready'));
    }
    function apply(config) {
        if (!config)
            return;
        if (!window.NGAppShell) {
            pendingSite = config;
            return;
        }
        if (!window.NGAppShell.isTargetSite(config))
            return;
        pendingSite = null;
        site = config;
        siteResolved = true;
        clearTimeout(fallbackTimer);
        mount();
        render();
        prepareMemberAuth();
    }
    window.NGBrandHeader = Object.freeze({ prepareMemberAuth });
    window.addEventListener('ng-site-config-applied', event => apply(event.detail?.site || event.detail));
    window.addEventListener('ng-ui-skin-change', render);
    window.addEventListener('ng-theme-change', render);
    new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-ui-theme'] });
    function syncSite() {
        if (!window.NGAppShell)
            return;
        const current = window.__NG_SITE_CONFIG__ || pendingSite;
        if (current)
            apply(current);
        window.NGAppShell.getSite().then(apply).catch(() => {
            siteResolved = true;
            clearTimeout(fallbackTimer);
            render();
        });
    }
    function start() {
        if (!siteResolved && !fallbackTimer)
            fallbackTimer = setTimeout(() => {
                siteResolved = true;
                render();
            }, 4000);
        mount();
        installLoadingWatchdogs();
        if (!header) {
            const observer = new MutationObserver(() => { mount(); if (header)
                observer.disconnect(); });
            observer.observe(document.body, { childList: true, subtree: true });
            setTimeout(() => observer.disconnect(), 15000);
        }
        syncSite();
    }
    document.addEventListener('DOMContentLoaded', syncSite, { once: true });
    window.addEventListener('pageshow', syncSite);
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', start, { once: true });
    else
        start();
})();
