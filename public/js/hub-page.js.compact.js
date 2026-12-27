(() => {
    'use strict';
    const root = document.querySelector('[data-ng-hub]');
    if (!root || !window.NGAppShell)
        return;
    const type = root.dataset.ngHub;
    const icons = window.NGAppShell.icons;
    function renderHeaderIcons() {
        document.querySelectorAll('[data-hub-header-icon]').forEach((node) => {
            const key = node.dataset.hubHeaderIcon || 'discover';
            node.innerHTML = icons[key] || icons.discover;
        });
    }
    const CARD_SETS = Object.freeze({
        media: [
            { title: '在线电影', description: '找片与观看', action: '进入片库', icon: 'movie', tone: 'violet', href: '/movies/' },
            { title: '深夜福利', description: '18 岁以上专区', action: '进入专区', icon: 'moon', tone: 'rose', href: '/adult/', ageGated: true }
        ],
        discover: [
            { title: '我的', description: '账户信息与个人服务', action: '进入我的', icon: 'member', tone: 'blue', href: '/service-center/', memberEntry: true },
            { title: '消息中心', description: '公告与个人消息', icon: 'notice', tone: 'blue', href: '/notice/', messageEntry: true },
            { title: '大舞台', description: '用户投稿', icon: 'stage', tone: 'violet', href: '/stage/' },
            { title: '优惠大厅', description: '当前活动与优惠', icon: 'offer', tone: 'amber', href: '/offers/', activityEntry: true }
        ]
    });
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
    }
    function cleanText(value, fallback = '') {
        const text = typeof value === 'string' ? value.trim() : '';
        return text || fallback;
    }
    function safeUrl(value) {
        const raw = cleanText(value);
        if (!raw)
            return '';
        try {
            const url = new URL(raw, window.location.origin);
            if (/^wangwang:\/\/opt\?ua=\d{1,20},\d{1,20}$/i.test(raw))
                return raw;
            if (!['http:', 'https:', 'tg:', 'mailto:', 'tel:'].includes(url.protocol) || url.username || url.password)
                return '';
            return url.href;
        }
        catch (_) {
            return '';
        }
    }
    function cardHtml(item, index, cardType = type) {
        const rawHref = cleanText(item.href);
        const external = item.external === true || /^https?:\/\//i.test(rawHref);
        const href = external ? safeUrl(rawHref) : window.NGAppShell.siteAwareHref(rawHref);
        const icon = item.memberEntry ? (window.NGAppShell.aiIcon?.('member', icons.member) || icons.member) : icons[item.icon] || icons.discover;
        const featureClass = cardType === 'media' && index === 0 ? ' ng-category-card--feature' : '';
        const age = item.ageGated ? ' data-age-gated="true"' : '';
        const badge = item.ageGated || item.adultContent ? '<span class="ng-category-card__badge">18+</span>' : '';
        const action = item.action || '查看频道';
        const externalAttrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
        const messageEntry = item.messageEntry ? ' data-message-entry="true"' : '';
        return `<a class="ng-category-card${featureClass}" data-tone="${item.tone}" href="${escapeHtml(href || '#')}" data-hub-target="${escapeHtml(item.title)}"${messageEntry}${age}${externalAttrs}>${badge}${item.messageEntry ? '<i data-message-entry-badge hidden></i>' : ''}<span class="ng-category-card__icon">${icon}</span><span class="ng-category-card__copy"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p><span class="ng-category-card__action">${escapeHtml(action)}${icons.arrow}</span></span><span class="ng-category-card__arrow" aria-hidden="true">${icons.arrow}</span></a>`;
    }
    function renderCards(items) {
        if (type !== 'discover') {
            root.innerHTML = `<div class="ng-hub-grid ng-hub-grid--${type}">${items.map((item, index) => cardHtml(item, index)).join('')}</div>`;
            return;
        }
        const services = [
            ...items.filter(item => !item.activityEntry),
            ...CARD_SETS.media,
            ...items.filter(item => item.activityEntry)
        ];
        root.closest?.('.ng-hub-section')?.setAttribute('aria-labelledby', 'discoverMediaTitle');
        root.innerHTML = `<section class="ng-hub-section" id="discoverMedia" aria-labelledby="discoverMediaTitle"><div class="ng-hub-section-head"><div><h2 id="discoverMediaTitle">发现服务</h2></div></div><div class="ng-hub-grid ng-hub-grid--media">${services.map((item, index) => cardHtml(item, index, 'discover-services')).join('')}</div></section>`;
        updateMessageEntryBadge();
    }
    let activitySite = null;
    let activityBoundaryTimer = 0;
    function renderDiscover(site = activitySite) {
        activitySite = site;
        clearTimeout(activityBoundaryTimer);
        const now = Date.now();
        const activities = (Array.isArray(site?.activities) ? site.activities : [])
            .filter(item => item && typeof item === 'object' && item.enabled !== false);
        const hasActivities = site?.activitySettings?.enabled === true && activities.some(item => {
            const from = Date.parse(item.startAt || ''), to = Date.parse(item.endAt || '');
            return (!Number.isFinite(from) || from <= now) && (!Number.isFinite(to) || now <= to);
        });
        renderCards(CARD_SETS.discover.filter(item => !item.activityEntry || hasActivities));
        if (site?.activitySettings?.enabled === true) {
            const boundaries = activities.flatMap(item => [Date.parse(item.startAt || ''), Date.parse(item.endAt || '') + 1])
                .filter(at => Number.isFinite(at) && at > now);
            if (boundaries.length)
                activityBoundaryTimer = window.setTimeout(() => renderDiscover(), Math.min(2147483647, Math.min(...boundaries) - now));
        }
    }
    async function updateMessageEntryBadge() {
        const badge = root.querySelector('[data-message-entry-badge]');
        if (!badge)
            return;
        let token = '';
        try {
            token = localStorage.getItem('ng_member_token') || '';
        }
        catch (_) { }
        if (!token) {
            badge.hidden = true;
            return;
        }
        try {
            const api = window.__NAV_CONFIG__?.API_BASE_URL || '/api';
            const response = await fetch(api + '/member/notifications/summary', { headers: { Authorization: 'Bearer ' + token }, credentials: 'same-origin' });
            if (response.status === 401)
                window.NGMember?.expireSession?.(token);
            if (!response.ok)
                throw new Error('summary unavailable');
            const summary = await response.json();
            const unread = Math.max(0, Number(summary?.unread) || 0);
            badge.textContent = unread > 99 ? '99+' : String(unread);
            badge.hidden = unread < 1;
        }
        catch (_) {
            badge.hidden = true;
        }
    }
    function state(kind, title, description) {
        const retry = kind === 'error' ? '<button type="button" data-hub-retry>重新加载</button>' : '';
        const stateKey = type === 'service' ? 'service' : 'notice';
        const artwork = kind === 'error' ? icons.retry : window.NGAppShell.aiIcon(stateKey, icons[stateKey]);
        root.innerHTML = `<div class="ng-hub-state"><div class="ng-hub-state__inner"><div class="ng-hub-state__icon${kind === 'error' ? ' ng-hub-state__icon--plain' : ''}">${artwork}</div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(description)}</p>${retry}</div></div>`;
        window.NGAppShell.refreshAiIcons(root);
    }
    let noticeFeed = type === 'notice' ? window.NGNoticeFeed?.create({
        root, icons, state, escapeHtml, cleanText, safeUrl,
    }) : null;
    let noticeModulePromise;
    async function ensureNoticeFeed() {
        if (noticeFeed)
            return noticeFeed;
        if (!window.NGNoticeFeed) {
            if (!noticeModulePromise)
                noticeModulePromise = new Promise((resolve, reject) => {
                    const script = document.createElement('script');
                    const timer = window.setTimeout(() => { script.remove(); reject(new Error('公告模块加载超时，请重试')); }, 10000);
                    script.src = '/notice/notice-feed.js?v=vtlazy-20261222-r1';
                    script.onload = () => { window.clearTimeout(timer); resolve(); };
                    script.onerror = () => { window.clearTimeout(timer); script.remove(); reject(new Error('公告模块加载失败，请重试')); };
                    document.head.appendChild(script);
                }).catch(error => { noticeModulePromise = null; throw error; });
            await noticeModulePromise;
        }
        if (!window.NGNoticeFeed?.create)
            throw new Error('公告模块加载失败，请刷新后重试');
        noticeFeed = window.NGNoticeFeed.create({ root, icons, state, escapeHtml, cleanText, safeUrl });
        return noticeFeed;
    }
    function serviceLink(item) {
        const raw = [item.url, item.link, item.telegramUrl, item.customerServiceUrl, item.value, item.contact]
            .map(value => cleanText(value)).find(value => /^(?:https?:\/\/|tg:\/\/|wangwang:\/\/|mailto:|tel:)/i.test(value) && safeUrl(value));
        return raw ? safeUrl(raw) : '';
    }
    function serviceName(item, index) {
        return cleanText(item.name || item.title || item.label, index === 0 ? '在线客服' : `客服 ${index + 1}`);
    }
    function serviceLogoUrl(item) {
        const link = safeUrl(item.logo);
        if (!link)
            return '';
        const url = new URL(link);
        if (!/^https?:$/.test(url.protocol))
            return '';
        if (url.origin === window.location.origin && url.pathname === '/reference-assets/ng50-service.webp')
            return '';
        return link;
    }
    function restoreServiceIcon(event) {
        const image = event.target;
        if (!image?.matches?.('[data-service-logo]'))
            return;
        const avatar = image.closest('.ng-service-card__avatar');
        if (!avatar)
            return;
        avatar.classList.remove('ng-service-card__avatar--custom');
        avatar.innerHTML = avatar.dataset.serviceIcon === 'builder' ? icons.builder : icons.service;
        window.NGAppShell.refreshSymbols?.(avatar);
    }
    function renderServices(site) {
        const sourceItems = window.NGAppShell.orderServices(site);
        const items = sourceItems.map((item, index) => {
            const name = serviceName(item, index);
            const technical = /搭建|技术|开发|代码|服务器/.test(name);
            const official = /官方|在线客服|客服中心/.test(name) || (!technical && index === 0);
            return { item, name, technical, official };
        });
        if (!items.length) {
            state('empty', '暂无客服配置', '当前站点还没有启用客服入口，请留意官方通知。');
            return;
        }
        root.innerHTML = `<div class="ng-service-list">${items.map(({ item, name, technical, official }) => {
            const description = cleanText(item.description || item.subtitle || item.remark, '为您提供咨询与问题处理服务');
            const link = serviceLink(item);
            const account = cleanText(item.copyText || item.account || item.username || item.contact || item.value || link);
            const actions = [
                link ? `<a class="ng-service-action ng-service-action--open" href="${escapeHtml(link)}" ${/^https?:/i.test(link) ? 'target="_blank" rel="noopener noreferrer"' : ''} data-service-open="${escapeHtml(name)}">立即咨询</a>` : '',
                account ? `<button class="ng-service-action ng-service-action--copy${link ? ' ng-service-action--icon-copy' : ''}" type="button" data-service-copy="${escapeHtml(account)}"${link ? ' aria-label="复制联系方式" title="复制联系方式"' : ''}>${icons.copy}${link ? '' : '<span class="ng-service-action__label">立即复制</span>'}</button>` : ''
            ].filter(Boolean).join('');
            const logo = serviceLogoUrl(item);
            const avatarContent = logo
                ? `<img class="ng-service-card__logo" data-service-logo src="${escapeHtml(logo)}" alt="${escapeHtml(name)} Logo" width="54" height="54" decoding="async">`
                : technical ? icons.builder : icons.service;
            const status = ['online', 'away', 'offline'].includes(item.onlineStatus) ? item.onlineStatus : '';
            const statusLabel = status === 'online' ? '在线' : status === 'away' ? '暂离' : status === 'offline' ? '离线' : '状态以回复为准';
            const telegramChannel = /^(?:tg:|https?:\/\/(?:www\.)?t\.me\/)/i.test(link || '') || /telegram/i.test(`${name} ${description}`);
            const channel = telegramChannel
                ? `<span class="ng-service-card__channel">${icons.telegram}<b>Telegram 官方渠道</b></span>`
                : '<span class="ng-service-card__channel"><b>本站官方渠道</b></span>';
            return `<article class="ng-service-card${official ? ' ng-service-card--primary' : ''}" data-service-status="${status || 'unknown'}"><div class="ng-service-card__avatar${logo ? ' ng-service-card__avatar--custom' : ''}" data-service-icon="${technical ? 'builder' : 'service'}">${avatarContent}</div><div class="ng-service-card__meta"><div class="ng-service-card__title"><h2>${escapeHtml(name)}</h2><span class="ng-service-card__status"><i aria-hidden="true"></i>${escapeHtml(statusLabel)}</span></div>${channel}</div>${actions ? `<div class="ng-service-card__actions">${actions}</div>` : ''}</article>`;
        }).join('')}</div><aside class="ng-service-security" role="note"><span>${window.NGAppShell.symbolIcon('security')}</span><p><strong>防仿冒提示</strong>请认准本站公布的联系方式。官方不会主动索要密码、验证码或远程控制权限。</p></aside>`;
    }
    function adultConfirmed() {
        try {
            return sessionStorage.getItem('ng-adult-confirmed:v1') === '1';
        }
        catch (_) {
            return false;
        }
    }
    function openAgeGate(target) {
        document.querySelector('.ng-age-gate')?.remove();
        const dialog = document.createElement('div');
        dialog.className = 'ng-age-gate';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'ngAgeGateTitle');
        dialog.innerHTML = `<div class="ng-age-gate__panel"><span class="ng-age-gate__icon">${icons.moon}</span><h2 id="ngAgeGateTitle">年龄确认</h2><p>深夜专区仅向已满 18 周岁的访客开放。</p><div><button type="button" data-age-cancel>暂不进入</button><button type="button" data-age-confirm>我已满 18 周岁</button></div></div>`;
        document.body.appendChild(dialog);
        const inertState = [...document.body.children].filter(node => node !== dialog && !node.matches('script,style,link'))
            .map(node => ({ node, inert: node.inert }));
        inertState.forEach(({ node }) => { node.inert = true; });
        document.body.classList.add('ng-age-gate-open');
        const close = () => {
            dialog.remove();
            inertState.forEach(({ node, inert }) => { node.inert = inert; });
            document.body.classList.remove('ng-age-gate-open');
            target.focus({ preventScroll: true });
        };
        dialog.querySelector('[data-age-cancel]').addEventListener('click', close);
        dialog.addEventListener('click', (event) => { if (event.target === dialog)
            close(); });
        dialog.querySelector('[data-age-confirm]').addEventListener('click', () => {
            try {
                sessionStorage.setItem('ng-adult-confirmed:v1', '1');
            }
            catch (_) { }
            close();
            window.location.assign(target.href);
        });
        dialog.addEventListener('keydown', (event) => {
            if (event.key === 'Escape')
                close();
            if (event.key === 'Tab') {
                const first = dialog.querySelector('[data-age-cancel]');
                const last = dialog.querySelector('[data-age-confirm]');
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                }
                else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        });
        dialog.querySelector('[data-age-confirm]').focus({ preventScroll: true });
    }
    function toast(message) {
        document.querySelector('.ng-hub-toast')?.remove();
        const node = document.createElement('div');
        node.className = 'ng-hub-toast';
        node.setAttribute('role', 'status');
        node.textContent = message;
        document.body.appendChild(node);
        window.setTimeout(() => node.remove(), 2200);
    }
    async function copyText(value) {
        try {
            if (navigator.clipboard && window.isSecureContext)
                await navigator.clipboard.writeText(value);
            else {
                const input = document.createElement('textarea');
                input.value = value;
                input.style.position = 'fixed';
                input.style.opacity = '0';
                document.body.appendChild(input);
                input.select();
                try {
                    if (!document.execCommand('copy'))
                        throw new Error('clipboard unavailable');
                }
                finally {
                    input.remove();
                }
            }
            toast('联系方式已复制');
        }
        catch (_) {
            toast('复制失败，请长按联系方式复制');
        }
    }
    async function loadDynamic() {
        noticeFeed?.pauseVideos();
        noticeFeed?.disconnect();
        root.setAttribute('aria-busy', 'true');
        root.innerHTML = '<div class="ng-hub-grid"><div class="ng-hub-skeleton"></div><div class="ng-hub-skeleton"></div></div>';
        try {
            const site = await window.NGAppShell.getSite();
            renderHeaderIcons();
            if (type === 'notice') {
                (await ensureNoticeFeed()).render(site);
            }
            else
                renderServices(site);
        }
        catch (error) {
            state('error', '内容加载失败', error && error.message ? error.message : '网络暂时不可用，请重新加载。');
        }
        finally {
            root.removeAttribute('aria-busy');
        }
    }
    root.addEventListener('error', restoreServiceIcon, true);
    root.addEventListener('click', (event) => {
        const expand = event.target.closest('[data-notice-expand]');
        if (expand) {
            const expanded = expand.getAttribute('aria-expanded') !== 'true';
            const text = document.getElementById(expand.getAttribute('aria-controls'));
            text.classList.toggle('is-expanded', expanded);
            expand.setAttribute('aria-expanded', String(expanded));
            expand.textContent = expanded ? '收起' : '全文';
            if (!expanded && text.getBoundingClientRect().top < 0)
                text.closest('article').scrollIntoView({ block: 'start', behavior: 'instant' });
            return;
        }
        const ageTarget = event.target.closest('[data-age-gated="true"]');
        if (ageTarget && !adultConfirmed()) {
            event.preventDefault();
            openAgeGate(ageTarget);
            return;
        }
        const retry = event.target.closest('[data-hub-retry]');
        if (retry) {
            loadDynamic();
            return;
        }
        const copy = event.target.closest('[data-service-copy]');
        if (copy) {
            copyText(copy.dataset.serviceCopy || '');
            return;
        }
        const target = event.target.closest('[data-hub-target], [data-service-open]');
        if (target) {
            const action = target.dataset.serviceOpen ? 'service-click' : 'section-view';
            window.NGAppShell.getSite().then((site) => window.NGAppShell.track(site, action, target.dataset.hubTarget || target.dataset.serviceOpen)).catch(() => { });
        }
    });
    if (CARD_SETS[type]) {
        renderHeaderIcons();
        if (type === 'discover') {
            renderDiscover(null);
            window.NGAppShell.getSite().then(site => {
                if (window.NGAppShell.isTargetSite(site))
                    renderDiscover(site);
            }).catch(() => { });
        }
        else
            renderCards(CARD_SETS[type]);
    }
    else
        loadDynamic();
    if (type === 'service')
        window.addEventListener('ng-site-config-applied', event => {
            const site = event.detail?.site || event.detail;
            if (window.NGAppShell.isTargetSite(site))
                renderServices(site);
        });
    if (type === 'discover') {
        window.addEventListener('ng-member-change', updateMessageEntryBadge);
        window.addEventListener('ng-site-config-applied', event => {
            const site = event.detail?.site || event.detail;
            if (window.NGAppShell.isTargetSite(site))
                renderDiscover(site);
        });
        window.addEventListener('pagehide', () => clearTimeout(activityBoundaryTimer));
        window.addEventListener('pageshow', event => { if (event.persisted)
            renderDiscover(); });
        document.addEventListener('visibilitychange', () => { if (!document.hidden)
            renderDiscover(); });
    }
})();
