(() => {
    'use strict';
    if (window.NGIdentity)
        return;
    const HANDLE_PATTERN = /^p1_[A-Za-z0-9_-]{40,100}$/;
    const KEY_PATTERN = /^[a-z][a-z0-9_-]{1,39}$/;
    const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
    const BADGE_STYLES = new Set(['member', 'vip', 'svip', 'admin', 'official', 'creator', 'agent', 'partner', 'founder', 'event', 'special', 'achievement']);
    const BADGE_ASSETS = Object.freeze({
        member: 'member-blue-wing-static-v2', vip: 'vip-blue-crown-static-v2', svip: 'svip-sun-crown-static-v2',
        admin: 'admin-red-shield-static-v2', official: 'official-blue-check-static-v2', creator: 'creator-orchid-static-v2',
        agent: 'agent-emerald-leaf-static-v2', partner: 'partner-dragon-eye-static-v2', founder: 'founder-golden-throne-static-v2',
        event: 'event-aurora-butterfly-static-v2', special: 'special-prism-lotus-static-v2', achievement: 'dawn-sunflower-static-v2',
    });
    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const validHandle = (handle) => HANDLE_PATTERN.test(String(handle || ''));
    const safeClass = (value) => String(value || '').replace(/[^a-zA-Z0-9 _-]/g, '').trim();
    const safeText = (value, max = 80) => String(value || '').replace(/[\u0000-\u001f\u007f<>]/g, '').slice(0, max);
    const safeColor = (value, fallback) => COLOR_PATTERN.test(String(value || '')) ? String(value).toLowerCase() : fallback;
    const safeAvatarUrl = (value) => /^\/api\/public\/members\/p1_[A-Za-z0-9_-]{40,100}\/avatar\?v=\d+$/.test(String(value || '')) ? String(value) : '';
    const safeVisualAsset = (value) => {
        const source = String(value || '');
        return /^(?:\/api\/public\/identity\/frames\/[a-z][a-z0-9_-]{1,39}\?v=\d+|\/identity-assets\/(?:frames|rank|levels|ui|badges)\/[a-z0-9-]+\.(?:webp|avif))$/.test(source) ? source : '';
    };
    const assetPicture = (url, className, alt = '') => {
        const safe = safeVisualAsset(url);
        if (!safe)
            return '';
        return `<picture class="${esc(className)}" aria-hidden="${alt ? 'false' : 'true'}"><img src="${esc(safe)}" alt="${esc(alt)}" decoding="async"></picture>`;
    };
    let dialog = null;
    let dialogBody = null;
    let dialogTitle = null;
    let activeTrigger = null;
    let activeHandle = '';
    let activeRequest = null;
    let previousOverflow = '';
    const href = (handle) => {
        if (!validHandle(handle))
            return '';
        const path = '/member-profile/?p=' + encodeURIComponent(handle);
        return window.NGAppShell?.siteAwareHref?.(path) || path;
    };
    function frameStyle(identity) {
        const source = identity?.frameStyle && typeof identity.frameStyle === 'object' ? identity.frameStyle : {};
        const key = KEY_PATTERN.test(String(source.key || identity?.frame || '')) ? String(source.key || identity.frame) : 'starter';
        return {
            key,
            name: (safeText(source.name || '头像框', 40) || '头像框').replace(/动态/g, ''),
            effect: 'none',
            primaryColor: safeColor(source.primaryColor, '#6f7cff'),
            secondaryColor: safeColor(source.secondaryColor, '#6ce8ff'),
            assetUrl: safeVisualAsset(source.assetUrl),
        };
    }
    function frameHtml(identity) {
        const style = frameStyle(identity);
        const avatarUrl = safeAvatarUrl(identity?.avatarUrl);
        const initial = esc(safeText(identity?.avatarInitial || identity?.nickname || '会', 2) || '会');
        const css = `--ng-frame-primary:${style.primaryColor};--ng-frame-secondary:${style.secondaryColor}`;
        return `<span class="ng-identity-frame" data-ng-frame="${esc(style.key)}" data-ng-frame-effect="${esc(style.effect)}" style="${css}" title="${esc(style.name)}">
      <span class="ng-identity-avatar" data-ng-layer="avatar">${avatarUrl ? `<img src="${esc(avatarUrl)}" alt="" decoding="async">` : initial}</span>
      <span class="ng-identity-frame-art${style.assetUrl ? ' has-art' : ''}" data-ng-layer="frame" aria-hidden="true">${assetPicture(style.assetUrl, 'ng-identity-frame-picture')}</span>
    </span>`;
    }
    function badgeHtml(item, options = {}) {
        if (!item || typeof item !== 'object')
            return '';
        const label = safeText(item.label, 40);
        if (!label)
            return '';
        const style = BADGE_STYLES.has(String(item.style || '')) ? String(item.style) : 'special';
        const colors = `--ng-badge-primary:${safeColor(item.primaryColor, '#6f7cff')};--ng-badge-secondary:${safeColor(item.secondaryColor, '#6ce8ff')}`;
        const fallbackAsset = `/identity-assets/badges/${BADGE_ASSETS[style] || BADGE_ASSETS.special}.webp`;
        const art = assetPicture(item.assetUrl || fallbackAsset, 'ng-identity-badge__art');
        const title = safeText(item.name || label, 40);
        return `<span class="ng-identity-badge ng-identity-badge--${esc(style)}${options.labeled ? ' is-labeled' : ''}" style="${colors}" title="${esc(title)}" aria-label="${esc(title)}">${art}<span class="ng-identity-badge__label">${esc(label)}</span></span>`;
    }
    function repeatedIcon(count, kind, max) {
        const total = Math.max(0, Math.min(999, Math.trunc(Number(count) || 0)));
        if (!total)
            return '';
        const visible = Math.min(total, max);
        const icon = assetPicture(`/identity-assets/levels/${kind}.webp`, 'ng-level-icons__picture');
        return `<span class="ng-level-icons__group ng-level-icons__group--${kind}" aria-label="${kind === 'crown' ? '皇冠' : kind === 'sun' ? '太阳' : '星星'} ${total} 个">${Array.from({ length: visible }, () => `<i aria-hidden="true">${icon}</i>`).join('')}${total > visible ? `<b>×${total}</b>` : ''}</span>`;
    }
    function levelIconsHtml(identity, compact = false) {
        const icons = identity?.levelIcons && typeof identity.levelIcons === 'object' ? identity.levelIcons : {};
        const max = Math.max(1, Math.min(8, Math.trunc(Number(icons.maxRepeatedIcons) || 4)));
        return `<span class="ng-level-icons${compact ? ' is-compact' : ''}">${repeatedIcon(icons.crowns, 'crown', max)}${repeatedIcon(icons.suns, 'sun', max)}${repeatedIcon(icons.stars, 'star', max)}</span>`;
    }
    function render(identity, options = {}) {
        if (!identity || !href(identity.handle))
            return '';
        const name = esc(safeText(identity.nickname || '会员', 40) || '会员');
        const badges = Array.isArray(identity.badges) && options.badge !== false ? identity.badges.slice(0, 1).map((item) => badgeHtml(item)).join('') : '';
        const details = options.avatarOnly ? '' : `<span class="ng-identity-details"><span class="ng-identity-name-row"><span class="ng-identity-name">${name}</span>${badges}</span></span>`;
        const content = `${frameHtml(identity)}${details}`;
        const className = `ng-identity${options.avatarOnly ? ' ng-identity--avatar-only' : ''}${options.className ? ` ${safeClass(options.className)}` : ''}`;
        return options.link === false
            ? `<span class="${className}">${content}</span>`
            : `<a class="${className}" href="${esc(href(identity.handle))}" data-ng-profile-handle="${esc(identity.handle)}" aria-haspopup="dialog" aria-label="查看 ${name} 的公开资料">${content}</a>`;
    }
    function profileHtml(data) {
        const identity = data?.identity;
        if (!identity || !validHandle(identity.handle))
            throw new Error('资料暂不可用');
        const posts = Array.isArray(data.posts) ? data.posts : [];
        const frame = frameStyle(identity);
        const growth = identity.growth || {};
        const badges = Array.isArray(identity.badges) && identity.badges.length
            ? `<div class="ng-profile-dialog__identity-badges">${identity.badges.slice(0, 1).map((item) => badgeHtml(item, { labeled: true })).join('')}</div>`
            : '<p class="ng-profile-dialog__empty">暂未佩戴昵称标志</p>';
        const publicPosts = posts.length
            ? `<div class="ng-profile-dialog__posts">${posts.map((post) => `<article><p>${esc(post.excerpt || (post.hasMedia ? '媒体投稿' : '投稿'))}</p>${post.publishedAt ? `<time datetime="${esc(post.publishedAt)}">${esc(new Date(post.publishedAt).toLocaleDateString('zh-CN'))}</time>` : ''}</article>`).join('')}</div>`
            : '<p class="ng-profile-dialog__empty">暂时还没有公开投稿</p>';
        const current = Math.max(0, Number(growth.current) || 0);
        const target = Math.max(1, Number(growth.target) || 100);
        const remaining = Math.max(0, Number(growth.remaining) || 0);
        return `<section class="ng-profile-dialog__profile">
        <div class="ng-profile-dialog__cover" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="ng-profile-dialog__identity">${render(identity, { link: false })}
          <p class="ng-profile-dialog__signature">${esc(identity.signature || '这个人很低调，还没有填写个性签名。')}</p>
          <span>UID ${esc(identity.uid || 'NG-PRIVATE')} · ${esc(frame.name)}</span>
        </div>
      </section>
      <div class="ng-profile-dialog__content">
        <section class="ng-profile-dialog__level-card"><div class="ng-profile-dialog__level-top"><div>${levelIconsHtml(identity)}<strong>Lv.${esc(identity.level)} · ${esc(identity.levelTitle || '新星')}</strong></div><span>${remaining ? `距下一级 ${remaining.toLocaleString('zh-CN')}` : '当前阶段已完成'}</span></div><progress max="${target}" value="${Math.min(target, current)}" aria-label="等级成长进度"></progress><small>累计 ${Number(growth.total || 0).toLocaleString('zh-CN')} 成长值</small></section>
        <section class="ng-profile-dialog__section ng-profile-dialog__section--identity"><header><h3>当前昵称标志</h3><span>${Array.isArray(identity.badges) && identity.badges.length ? '已佩戴' : '未佩戴'}</span></header>${badges}</section>
        <section class="ng-profile-dialog__section ng-profile-dialog__section--posts"><header><h3>大舞台投稿</h3><span>${posts.length ? `${posts.length} 条公开内容` : '暂无内容'}</span></header>${publicPosts}</section>
        <p class="ng-profile-dialog__privacy"><span aria-hidden="true">✓</span>这里只展示用户主动公开的身份标志与投稿；账号、联系方式和积分余额不会公开。</p>
      </div>`;
    }
    function loadingHtml() {
        return `<div class="ng-profile-dialog__loading" role="status"><span class="ng-profile-dialog__spinner" aria-hidden="true"></span><strong>正在加载会员资料</strong><p>请稍候</p></div>`;
    }
    function errorHtml(message) {
        return `<div class="ng-profile-dialog__error" role="alert"><strong>资料暂时无法加载</strong><p>${esc(message || '请检查网络后重试')}</p><button type="button" class="ng-profile-dialog__retry">重新加载</button></div>`;
    }
    function ensureDialog() {
        if (dialog?.isConnected)
            return dialog;
        dialog = document.createElement('dialog');
        dialog.className = 'ng-profile-dialog';
        dialog.setAttribute('aria-labelledby', 'ng-profile-dialog-title');
        dialog.setAttribute('aria-describedby', 'ng-profile-dialog-description');
        dialog.innerHTML = `<div class="ng-profile-dialog__panel">
      <header class="ng-profile-dialog__head">
        <div><strong id="ng-profile-dialog-title">会员资料</strong><span id="ng-profile-dialog-description">公开身份名片</span></div>
        <button type="button" class="popup-close ng-profile-dialog__close ng-ai-close" aria-label="关闭会员资料"></button>
      </header>
      <div class="ng-profile-dialog__body" aria-live="polite"></div>
    </div>`;
        dialogBody = dialog.querySelector('.ng-profile-dialog__body');
        dialogTitle = dialog.querySelector('#ng-profile-dialog-title');
        dialog.querySelector('.ng-profile-dialog__close').addEventListener('click', closeProfile);
        dialog.addEventListener('cancel', (event) => { event.preventDefault(); closeProfile(); });
        dialog.addEventListener('click', (event) => { if (event.target === dialog)
            closeProfile(); });
        dialog.addEventListener('close', () => {
            activeRequest?.abort();
            activeRequest = null;
            document.body.classList.remove('ng-profile-dialog-open');
            document.body.style.overflow = previousOverflow;
            const restore = activeTrigger;
            const restoreHandle = activeHandle;
            activeTrigger = null;
            activeHandle = '';
            window.setTimeout(() => {
                const fallback = [...document.querySelectorAll('a.ng-identity[data-ng-profile-handle]')]
                    .find((node) => node.dataset.ngProfileHandle === restoreHandle);
                const target = restore?.isConnected ? restore : fallback;
                if (target?.isConnected)
                    target.focus({ preventScroll: true });
            }, 60);
        });
        document.body.appendChild(dialog);
        return dialog;
    }
    async function requestProfile(handle, signal) {
        const base = String((window.__NAV_CONFIG__ || {}).API_BASE_URL || '/api').replace(/\/$/, '');
        const response = await fetch(base + '/public/members/' + encodeURIComponent(handle), {
            headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store', signal
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) {
            const message = typeof data?.message === 'string' ? data.message : response.status === 404 ? '该用户资料不存在' : '内容暂时无法加载，请稍后重试';
            throw new Error(message);
        }
        return data;
    }
    async function loadProfile(handle) {
        activeRequest?.abort();
        const controller = new AbortController();
        activeRequest = controller;
        const timeout = window.setTimeout(() => controller.abort(), 15000);
        dialogBody.setAttribute('aria-busy', 'true');
        dialogBody.innerHTML = loadingHtml();
        dialogTitle.textContent = '会员资料';
        try {
            const data = await requestProfile(handle, controller.signal);
            if (controller !== activeRequest || !dialog?.open)
                return;
            dialogTitle.textContent = `${data.identity?.nickname || '会员'}的资料`;
            dialogBody.innerHTML = profileHtml(data);
            dialogBody.setAttribute('aria-busy', 'false');
            dialog.querySelector('.ng-profile-dialog__panel')?.scrollTo({ top: 0 });
        }
        catch (error) {
            if (controller !== activeRequest || !dialog?.open)
                return;
            const message = error?.name === 'AbortError' ? '连接超时，请检查网络后重试' : error?.message;
            dialogBody.innerHTML = errorHtml(message);
            dialogBody.setAttribute('aria-busy', 'false');
            dialogBody.querySelector('.ng-profile-dialog__retry')?.addEventListener('click', () => loadProfile(handle), { once: true });
        }
        finally {
            window.clearTimeout(timeout);
            if (activeRequest === controller)
                activeRequest = null;
        }
    }
    function openProfile(handle, trigger = document.activeElement) {
        if (!validHandle(handle))
            return false;
        ensureDialog();
        activeTrigger = trigger instanceof HTMLElement ? trigger : null;
        activeHandle = handle;
        if (!dialog.open) {
            previousOverflow = document.body.style.overflow;
            document.body.style.overflow = 'hidden';
            document.body.classList.add('ng-profile-dialog-open');
            if (typeof dialog.showModal === 'function')
                dialog.showModal();
            else
                dialog.setAttribute('open', '');
        }
        loadProfile(handle);
        return true;
    }
    function closeProfile() {
        if (!dialog?.open)
            return;
        if (typeof dialog.close === 'function')
            dialog.close();
        else {
            dialog.removeAttribute('open');
            dialog.dispatchEvent(new Event('close'));
        }
    }
    document.addEventListener('click', (event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
            return;
        const link = event.target.closest?.('a.ng-identity[data-ng-profile-handle]');
        if (!link || link.target === '_blank' || link.hasAttribute('download'))
            return;
        const handle = link.dataset.ngProfileHandle;
        if (!validHandle(handle))
            return;
        event.preventDefault();
        openProfile(handle, link);
    });
    window.NGIdentity = Object.freeze({ render, frameHtml, badgeHtml, levelIconsHtml, href, profileHtml, openProfile, closeProfile });
    window.dispatchEvent(new CustomEvent('ng-identity-ready', { detail: window.NGIdentity }));
})();
