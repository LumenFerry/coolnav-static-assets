(function () {
    'use strict';
    if (window.__NG_POPUP_VISIT_RUNTIME__)
        return;
    window.__NG_POPUP_VISIT_RUNTIME__ = true;
    var RUNTIME = '12';
    var current = null;
    var activeFingerprint = '';
    var seenVisits = Object.create(null);
    var returnFocus = null;
    var mediaToken = 0;
    window.__NG_POPUP_RUNTIME_VERSION__ = RUNTIME;
    var CSS = `
    :host{all:initial;--popup-surface:#fff;--popup-ink:#17233a;--popup-muted:#52627d;--popup-overlay:rgba(20,28,48,.4);--popup-shadow:rgba(12,20,40,.2);position:fixed;inset:0;z-index:max(var(--ng-layer-modal,220),calc(var(--ng-layer-support,320) + 1));display:grid;place-items:center;width:100%;height:100vh;height:100dvh;padding:max(10px,env(safe-area-inset-top,0px)) max(10px,env(safe-area-inset-right,0px)) max(10px,env(safe-area-inset-bottom,0px)) max(10px,env(safe-area-inset-left,0px));font-family:Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:var(--ng-ink,var(--popup-ink));color-scheme:light;box-sizing:border-box}
    :host([data-mode="dark"]){--popup-surface:#101b30;--popup-ink:#edf3ff;--popup-muted:#bdcbe1;--popup-overlay:rgba(3,8,22,.72);--popup-shadow:rgba(0,0,0,.4);color-scheme:dark}
    *,*::before,*::after{box-sizing:border-box}
    .backdrop{position:absolute;inset:0;background:var(--popup-overlay);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
    .card{position:relative;isolation:isolate;display:flex;flex-direction:column;width:min(520px,100%);max-height:min(88dvh,780px);overflow:hidden;border:1px solid var(--ng-line,#d6dfef);border-radius:24px;background:var(--ng-panel-solid,var(--popup-surface));box-shadow:0 30px 80px var(--popup-shadow)}
    .card:focus{outline:none}
    .close{position:absolute;z-index:8;top:14px;right:14px;display:flex;align-items:center;justify-content:center;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border:1px solid color-mix(in srgb,var(--ng-ink,var(--popup-ink)) 12%,var(--ng-panel-solid,var(--popup-surface)));border-radius:50%;background:color-mix(in srgb,var(--ng-panel-solid,var(--popup-surface)) 96%,var(--ng-ink,var(--popup-ink)) 4%);color:color-mix(in srgb,var(--ng-ink,var(--popup-ink)) 82%,var(--ng-panel-solid,var(--popup-surface)));font-size:0;line-height:0;cursor:pointer;box-shadow:0 1px 2px color-mix(in srgb,var(--ng-ink,var(--popup-ink)) 6%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 24%,transparent);-webkit-tap-highlight-color:transparent;transition:background-color .16s ease,border-color .16s ease,color .16s ease,box-shadow .16s ease,transform .16s ease}
    .close::before{content:"";display:block;flex:0 0 18px;width:18px;height:18px;background:currentColor;-webkit-mask:url('/static/home/img/close-solid.svg') center/contain no-repeat;mask:url('/static/home/img/close-solid.svg') center/contain no-repeat;pointer-events:none}
    @media(hover:hover) and (pointer:fine){.close:hover{border-color:color-mix(in srgb,var(--ng-accent,#2f6bff) 32%,var(--ng-panel-solid,var(--popup-surface)));color:var(--ng-accent,#2f6bff);background:color-mix(in srgb,var(--ng-panel-solid,var(--popup-surface)) 94%,var(--ng-accent,#2f6bff) 6%)}}
    .action:hover{opacity:.9}
    .close:active{transform:scale(.94)}.action:active{transform:translateY(1px)}
    .close:focus-visible{outline:2px solid var(--ng-accent,var(--primary,#2f6bff));outline-offset:3px}.action:focus-visible{outline:3px solid var(--ng-accent,var(--primary,#2f6bff));outline-offset:3px}
    .media{position:relative;flex:0 0 auto;width:100%;aspect-ratio:1280/548;max-height:40dvh;overflow:hidden;background:color-mix(in srgb,var(--ng-panel-solid,var(--popup-surface)) 94%,var(--ng-accent,#2f6bff))}
    .media[hidden]{display:none}
    .media.is-loading::before{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 20%,color-mix(in srgb,#fff 48%,transparent) 43%,transparent 66%);transform:translateX(-100%);animation:media-loading 1.6s ease-in-out infinite;animation-play-state:var(--ng-motion-play-state,running)}
    .media.is-loading::after{content:"图片加载中";position:absolute;inset:auto 0 18px;text-align:center;color:var(--ng-muted,var(--popup-muted));font-size:12px;font-weight:700;letter-spacing:.08em}
    .media.is-failed::after{content:"图片暂时无法加载";position:absolute;inset:0;display:grid;place-items:center;padding:24px;color:var(--ng-muted,var(--popup-muted));font-size:14px;letter-spacing:.02em}
    picture{display:block;width:100%;height:100%}
    img{display:block;width:100%;height:100%;max-height:40dvh;object-fit:contain;object-position:center;transition:opacity .18s ease}
    .media.is-loading img,.media.is-failed img{opacity:0}
    .body{min-height:0;overflow:auto;padding:26px 30px 28px;overscroll-behavior:contain;scrollbar-width:thin}
    .media[hidden]+.body{padding-top:70px}
    h2{margin:0 0 16px;text-align:center;color:var(--popup-title,var(--ng-ink,var(--popup-ink)));font-size:clamp(24px,3.4vw,30px);font-weight:700;line-height:1.3;letter-spacing:.02em;text-wrap:balance;overflow-wrap:anywhere}
    p{margin:0;color:var(--popup-text,var(--ng-ink,var(--popup-ink)));font-size:16px;font-weight:400;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere;text-align:left}
    .ng-rich-link{color:var(--ng-accent,#2f6bff);font-weight:700;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;overflow-wrap:anywhere}
    .ng-rich-red{color:#c62828;font-weight:700}
    :host([data-mode="dark"]) h2{color:color-mix(in srgb,var(--popup-title,var(--popup-ink)) 28%,var(--ng-ink,var(--popup-ink)))}
    :host([data-mode="dark"]) p{color:color-mix(in srgb,var(--popup-text,var(--popup-ink)) 28%,var(--ng-ink,var(--popup-ink)))}
    .ng-rich-link:focus-visible{outline:2px solid var(--ng-accent,#2f6bff);outline-offset:3px;border-radius:3px}
    p.is-collapsed{max-height:9em;overflow:hidden}
    .expand{display:inline-flex;align-items:center;min-height:44px;margin-top:4px;padding:0 2px;border:0;background:transparent;color:var(--ng-accent,#2f6bff);font:700 13px/1.4 Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;cursor:pointer}
    .expand[hidden]{display:none}
    .action{display:flex;align-items:center;justify-content:center;width:100%;min-height:52px;margin-top:22px;padding:12px 24px;border:1px solid var(--ng-line,#d6dfef);border-radius:12px;background:var(--ng-button,var(--primary,#2f6bff));color:var(--ng-on-accent,#fff);text-decoration:none;font:700 16px/1.4 Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;cursor:pointer;transition:opacity .18s ease,transform .18s ease;overflow-wrap:anywhere}
    .action[hidden]{display:none}
    @media(max-width:560px),(max-height:560px){.card{max-height:calc(100dvh - max(10px,env(safe-area-inset-top,0px)) - max(10px,env(safe-area-inset-bottom,0px)))}.media,img{max-height:36dvh}.body{padding:22px 20px 22px}h2{margin:0 0 13px;font-size:24px}p{font-size:14px;line-height:1.8}p.is-collapsed{max-height:5.4em}.action{min-height:48px}}
    @media(prefers-reduced-motion:no-preference){.card{animation:enter var(--ng-motion-panel,200ms) cubic-bezier(.2,.8,.2,1);animation-play-state:var(--ng-motion-play-state,running)}@keyframes enter{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}@keyframes media-loading{to{transform:translateX(100%)}}}
    @media(prefers-reduced-motion:reduce){.close,.action{transition:none}}
  `;
    function isHomePage() {
        return /\/home\/?$/.test(location.pathname) && !new URLSearchParams(location.search).has('section');
    }
    function safeLink(value) {
        try {
            var url = new URL(String(value || '').trim());
            return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
        }
        catch (_) {
            return '';
        }
    }
    function contentAction(site, value) {
        if (!value || value.type !== 'platform' || typeof value.platformId !== 'string')
            return null;
        var platforms = Array.isArray(site && site.recommendedPlatforms) ? site.recommendedPlatforms : [];
        var matches = platforms.filter(function (item) { return item && item.id === value.platformId; });
        if (matches.length !== 1 || matches[0].enabled === false)
            return null;
        var url = safeLink(matches[0].url);
        return url ? { url: url, label: String(value.label || '立即注册').trim().slice(0, 20) || '立即注册' } : null;
    }
    function safeImage(value) {
        var raw = String(value || '').trim();
        if (/^\/(?:api\/uploads|reference-assets|static|assets|game-images)\/[a-zA-Z0-9._~!$&'()+,;=:@%/-]+$/.test(raw) && raw.indexOf('..') < 0)
            return raw;
        return safeLink(raw);
    }
    function safeSrcset(value, extension) {
        var ext = extension === 'avif' ? 'avif' : 'webp';
        return String(value || '').split(',').map(function (entry) {
            var pattern = new RegExp('^(\\/api\\/uploads\\/[a-zA-Z0-9._~!$&\\\'()+;=:@%/-]+\\.' + ext + ')\\s+(\\d{2,4})w$', 'i');
            var match = entry.trim().match(pattern);
            return match && match[1].indexOf('..') < 0 ? match[1] + ' ' + match[2] + 'w' : '';
        }).filter(Boolean).join(', ');
    }
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));
    }
    function safeRichHref(value) {
        try {
            const url = new URL(String(value || '').trim(), location.href);
            return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
        }
        catch (_) {
            return '';
        }
    }
    function richTextHtml(value, depth = 0) {
        const source = String(value ?? '').replace(/\r\n?/g, '\n').slice(0, 1200);
        if (!source)
            return '';
        if (depth > 4)
            return escapeHtml(source).replace(/\n/g, '<br>');
        const pattern = /(?:\[[^\]\n]{1,240}\]\((?:https?:\/\/|\/)[^\s)<>]+\)|(?:\[red\]|<red>)[\s\S]{1,600}?(?:\[\/red\]|<\/red>)|\*\*[^*\n]{1,600}\*\*|__[^_\n]{1,600}__|https?:\/\/[^\s<>"']+)/gi;
        let html = '';
        let cursor = 0;
        const appendText = (text) => { html += escapeHtml(text).replace(/\n/g, '<br>'); };
        const trimUrl = (raw) => {
            let url = raw;
            let suffix = '';
            while (url && /[.,!?;:，。！？；：、）》】\]}]$/.test(url)) {
                suffix = url.slice(-1) + suffix;
                url = url.slice(0, -1);
            }
            return { url, suffix };
        };
        for (const match of source.matchAll(pattern)) {
            const raw = match[0];
            const index = match.index ?? 0;
            appendText(source.slice(cursor, index));
            const markdown = raw.match(/^\[([^\]\n]{1,240})\]\(((?:https?:\/\/|\/)[^\s)<>]+)\)$/i);
            const red = raw.match(/^(?:\[red\]|<red>)([\s\S]*?)(?:\[\/red\]|<\/red>)$/i);
            const bold = raw.match(/^(?:\*\*|__)([\s\S]*?)(?:\*\*|__)$/);
            if (markdown) {
                const href = safeRichHref(markdown[2]);
                html += href
                    ? `<a class="ng-rich-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${richTextHtml(markdown[1], depth + 1)}</a>`
                    : escapeHtml(raw);
            }
            else if (red) {
                html += `<span class="ng-rich-red">${richTextHtml(red[1], depth + 1)}</span>`;
            }
            else if (bold) {
                html += `<strong>${richTextHtml(bold[1], depth + 1)}</strong>`;
            }
            else {
                const candidate = trimUrl(raw);
                const href = safeRichHref(candidate.url);
                html += href
                    ? `<a class="ng-rich-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(candidate.url)}</a>${escapeHtml(candidate.suffix)}`
                    : escapeHtml(raw);
            }
            cursor = index + raw.length;
        }
        appendText(source.slice(cursor));
        return depth === 0 && window.NGRichTextSecurity ? window.NGRichTextSecurity.sanitize(html) : html;
    }
    function imageSrcsetForSource(source, value) {
        var raw = String(value || '').trim();
        if (!raw || !String(source || '').trim() || /\.gif(?:[?#]|$)/i.test(String(source || '')))
            return '';
        try {
            var imageUrl = new URL(source, location.href);
            // 仅 /api/uploads/ 原图有配套 srcset；/asset/ 等新上传图片不得沿用旧 srcset，否则旧图会抢占新图
            if (!/^\/api\/uploads\//.test(imageUrl.pathname))
                return '';
            var stem = function (url) { return url.pathname.replace(/\.[a-z0-9]+$/i, '').replace(/-\d{1,5}$/, ''); };
            return raw.split(',').map(function (entry) {
                var match = entry.trim().match(/^(\S+)\s+(\d+(?:\.\d+)?[wx])$/);
                if (!match)
                    return '';
                var candidate = new URL(match[1], location.href);
                return candidate.origin === imageUrl.origin && stem(candidate) === stem(imageUrl) ? entry.trim() : '';
            }).filter(Boolean).join(', ');
        }
        catch (_) {
            return '';
        }
    }
    function hash(value) {
        var result = 2166136261;
        String(value || '').split('').forEach(function (character) { result ^= character.charCodeAt(0); result = Math.imul(result, 16777619); });
        return (result >>> 0).toString(36);
    }
    function read(storage, key) { try {
        return window[storage].getItem(key);
    }
    catch (_) {
        return 'unavailable';
    } }
    function write(storage, key, value) { try {
        window[storage].setItem(key, value);
    }
    catch (_) { } }
    function dayKey() {
        var now = new Date();
        return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    }
    function visitKey(site) { return 'ngv12-popup-visit:' + String(site.id || location.host); }
    function dailyKey(site, popup, fingerprint) {
        return 'ngv12-popup:' + String(site.id || 'site') + ':' + popup.id + ':' + hash(fingerprint);
    }
    function shouldShow(site, popup, fingerprint) {
        var key = visitKey(site), stored = read('sessionStorage', key);
        if (seenVisits[key] || stored === 'seen')
            return false;
        if (stored === 'unavailable') {
            var navigation = performance.getEntriesByType('navigation')[0];
            var internal = false;
            try {
                internal = new URL(document.referrer).origin === location.origin;
            }
            catch (_) { }
            if (internal || (navigation && navigation.type === 'back_forward'))
                return false;
        }
        return popup.frequency !== 'daily' || read('localStorage', dailyKey(site, popup, fingerprint)) !== dayKey();
    }
    function markShown(site, popup, fingerprint) {
        var key = visitKey(site);
        seenVisits[key] = true;
        write('sessionStorage', key, 'seen');
        if (popup.frequency === 'daily')
            write('localStorage', dailyKey(site, popup, fingerprint), dayKey());
    }
    function syncMode(host) {
        host.dataset.mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    }
    function createView(action) {
        var host = document.createElement('ng-home-popup-v12');
        host.setAttribute('role', 'presentation');
        syncMode(host);
        var themeObserver = new MutationObserver(function () { syncMode(host); });
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        var shadow = host.attachShadow({ mode: 'closed' });
        var style = document.createElement('style');
        style.textContent = CSS;
        var backdrop = document.createElement('div');
        backdrop.className = 'backdrop';
        var card = document.createElement('article');
        card.className = 'card';
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-modal', 'true');
        card.setAttribute('aria-labelledby', 'ng-popup-title');
        card.tabIndex = -1;
        var close = document.createElement('button');
        close.className = 'close';
        close.type = 'button';
        close.setAttribute('aria-label', '关闭广告弹窗');
        var media = document.createElement('div');
        media.className = 'media';
        media.hidden = true;
        var picture = document.createElement('picture');
        var avif = document.createElement('source');
        avif.type = 'image/webp';
        var image = document.createElement('img');
        image.alt = '';
        image.width = 480;
        image.height = 270;
        picture.append(avif, image);
        media.appendChild(picture);
        var body = document.createElement('div');
        body.className = 'body';
        var title = document.createElement('h2');
        title.id = 'ng-popup-title';
        var content = document.createElement('p');
        content.id = 'ng-popup-copy';
        var expand = document.createElement('button');
        expand.className = 'expand';
        expand.type = 'button';
        expand.textContent = '展开全文';
        expand.hidden = true;
        expand.setAttribute('aria-controls', content.id);
        expand.setAttribute('aria-expanded', 'false');
        var acknowledge = document.createElement(action ? 'a' : 'button');
        acknowledge.className = 'action';
        if (action) {
            acknowledge.href = action.url;
            acknowledge.target = '_blank';
            acknowledge.rel = 'noopener noreferrer';
            acknowledge.referrerPolicy = 'no-referrer';
            acknowledge.textContent = action.label;
        }
        else {
            acknowledge.type = 'button';
            acknowledge.textContent = '我知道了';
        }
        body.append(title, content, expand, acknowledge);
        card.append(close, media, body);
        shadow.append(style, backdrop, card);
        close.addEventListener('click', closePopup);
        backdrop.addEventListener('click', function () { if (host.dataset.closeOnBackdrop === 'true')
            closePopup(); });
        acknowledge.addEventListener('click', closePopup);
        expand.addEventListener('click', function () {
            var expanded = expand.getAttribute('aria-expanded') === 'true';
            expand.setAttribute('aria-expanded', String(!expanded));
            expand.textContent = expanded ? '展开全文' : '收起正文';
            content.classList.toggle('is-collapsed', expanded);
        });
        host.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                closePopup();
                return;
            }
            if (event.key !== 'Tab')
                return;
            var list = Array.from(shadow.querySelectorAll('button:not(:disabled),a[href]')).filter(function (node) { return !node.hidden && node.getClientRects().length > 0; });
            var first = list[0], last = list[list.length - 1];
            if (event.shiftKey && (shadow.activeElement === first || shadow.activeElement === card)) {
                event.preventDefault();
                last.focus();
            }
            else if (!event.shiftKey && shadow.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });
        document.body.appendChild(host);
        return { host: host, shadow: shadow, themeObserver: themeObserver, card: card, close: close, media: media, avif: avif, image: image, title: title, content: content, expand: expand, acknowledge: acknowledge };
    }
    function syncContentDisclosure(view) {
        if (!view || view.content.hidden) {
            if (view)
                view.expand.hidden = true;
            return;
        }
        var compact = matchMedia('(max-width:560px),(max-height:560px)').matches;
        var lines = compact ? 3 : 5;
        var lineHeight = parseFloat(getComputedStyle(view.content).lineHeight) || 28;
        var needsDisclosure = view.content.scrollHeight > lineHeight * lines + 1;
        view.expand.hidden = !needsDisclosure;
        if (!needsDisclosure)
            view.content.classList.remove('is-collapsed');
        else if (view.expand.getAttribute('aria-expanded') !== 'true')
            view.content.classList.add('is-collapsed');
    }
    function resetMedia(view) {
        if (!view)
            return;
        mediaToken += 1;
        view.image.onload = null;
        view.image.onerror = null;
        view.image.removeAttribute('src');
        view.image.removeAttribute('srcset');
        view.image.removeAttribute('sizes');
        view.avif.removeAttribute('srcset');
        view.avif.removeAttribute('sizes');
        view.media.classList.remove('is-loading', 'is-failed');
        view.media.style.removeProperty('aspect-ratio');
        view.media.hidden = true;
    }
    function applyMedia(view, popup) {
        resetMedia(view);
        if (!popup.image)
            return;
        var request = ++mediaToken;
        view.media.hidden = false;
        view.media.classList.add('is-loading');
        var reveal = function () {
            if (request !== mediaToken || !view.image.naturalWidth)
                return;
            view.media.style.aspectRatio = view.image.naturalWidth + ' / ' + view.image.naturalHeight;
            view.media.classList.remove('is-loading', 'is-failed');
        };
        var fail = function () {
            if (request !== mediaToken)
                return;
            view.image.onload = null;
            view.image.onerror = null;
            view.image.removeAttribute('src');
            view.image.removeAttribute('srcset');
            view.image.removeAttribute('sizes');
            view.avif.removeAttribute('srcset');
            view.avif.removeAttribute('sizes');
            view.media.classList.remove('is-loading');
            view.media.classList.add('is-failed');
        };
        view.image.onload = reveal;
        view.image.onerror = fail;
        view.image.loading = 'eager';
        view.image.decoding = 'async';
        view.image.alt = popup.title || '首页广告图片';
        if (popup.imageAvifSrcset) {
            view.avif.srcset = popup.imageAvifSrcset;
            view.avif.sizes = '(max-width:560px) calc(100vw - 20px), 520px';
        }
        if (popup.imageSrcset) {
            view.image.srcset = popup.imageSrcset;
            view.image.sizes = '(max-width:560px) calc(100vw - 20px), 520px';
        }
        view.image.src = popup.image;
        if (view.image.complete && view.image.naturalWidth)
            requestAnimationFrame(reveal);
        var renderProbe = function () {
            if (request !== mediaToken || !view.media.classList.contains('is-loading'))
                return;
            if (view.image.naturalWidth && view.image.naturalHeight) {
                reveal();
                return;
            }
            setTimeout(renderProbe, 120);
        };
        requestAnimationFrame(renderProbe);
    }
    function closePopup() {
        if (!current)
            return;
        hidePopup();
        if (returnFocus && typeof returnFocus.focus === 'function') {
            try {
                returnFocus.focus({ preventScroll: true });
            }
            catch (_) { }
        }
        returnFocus = null;
    }
    function hidePopup() {
        if (!current)
            return;
        if (current.resizeHandler)
            removeEventListener('resize', current.resizeHandler);
        current.themeObserver.disconnect();
        resetMedia(current);
        if (window.NGMotion)
            window.NGMotion.remove(current.host);
        else
            current.host.remove();
        current = null;
        document.body.classList.remove('ngv10-popup-open', 'ng-announcement-v7-open', 'ng-popup-v12-open');
    }
    function normalize(site) {
        var raw = site && site.homePopup && typeof site.homePopup === 'object' ? site.homePopup : {};
        var image = safeImage(raw.image);
        return {
            enabled: raw.enabled === true,
            id: String(raw.id || 'home-popup').slice(0, 80),
            title: String(raw.title || '').trim().slice(0, 120),
            content: String(raw.content || '').trim().slice(0, 1200),
            image: image,
            imageSrcset: imageSrcsetForSource(image, safeSrcset(raw.imageSrcset, 'webp')),
            imageAvifSrcset: imageSrcsetForSource(image, safeSrcset(raw.imageAvifSrcset, 'avif')),
            titleColor: /^#[0-9a-f]{6}$/i.test(String(raw.titleColor || '')) ? String(raw.titleColor).toLowerCase() : '#17233a',
            textColor: /^#[0-9a-f]{6}$/i.test(String(raw.textColor || '')) ? String(raw.textColor).toLowerCase() : '#17233a',
            frequency: ['always', 'session', 'daily'].includes(raw.frequency) ? raw.frequency : 'session',
            closeOnBackdrop: raw.closeOnBackdrop !== false,
            action: contentAction(site, raw.action),
        };
    }
    function apply(site, options) {
        var popup = normalize(site || {});
        if ((!isHomePage() && !(options && options.force)) || !popup.enabled || (!popup.image && !popup.title && !popup.content)) {
            hidePopup();
            return;
        }
        var fingerprint = JSON.stringify(popup);
        if (current && fingerprint === activeFingerprint)
            return;
        if (!(options && options.force) && !shouldShow(site || {}, popup, fingerprint)) {
            hidePopup();
            return;
        }
        hidePopup();
        var view = createView(popup.action);
        current = view;
        activeFingerprint = fingerprint;
        returnFocus = document.activeElement;
        markShown(site || {}, popup, fingerprint);
        view.host.dataset.closeOnBackdrop = String(popup.closeOnBackdrop);
        view.host.style.setProperty('--popup-title', popup.titleColor);
        view.host.style.setProperty('--popup-text', popup.textColor);
        view.title.innerHTML = richTextHtml(popup.title);
        view.title.hidden = !popup.title;
        view.content.innerHTML = richTextHtml(popup.content);
        view.content.hidden = !popup.content;
        view.content.classList.remove('is-collapsed');
        view.expand.hidden = true;
        view.expand.setAttribute('aria-expanded', 'false');
        view.expand.textContent = '展开全文';
        applyMedia(view, popup);
        document.body.classList.add('ng-popup-v12-open');
        view.resizeHandler = function () { requestAnimationFrame(function () { if (current === view)
            syncContentDisclosure(view); }); };
        addEventListener('resize', view.resizeHandler, { passive: true });
        requestAnimationFrame(function () { syncContentDisclosure(view); try {
            view.card.focus({ preventScroll: true });
        }
        catch (_) { } });
    }
    addEventListener('ng-site-config-applied', function (event) { apply(event.detail && event.detail.site); });
    addEventListener('ng-open-home-popup', function () { window.__NG_HOME_POPUP_REQUESTED__ = false; apply(window.__NG_SITE_CONFIG__ || {}, { force: true }); });
    addEventListener('popstate', function () { apply(window.__NG_SITE_CONFIG__ || {}); });
    addEventListener('pagehide', hidePopup);
    if (window.__NG_HOME_POPUP_REQUESTED__ === true) {
        window.__NG_HOME_POPUP_REQUESTED__ = false;
        apply(window.__NG_SITE_CONFIG__ || {}, { force: true });
    }
    if (window.__NG_SITE_CONFIG__)
        apply(window.__NG_SITE_CONFIG__);
})();
