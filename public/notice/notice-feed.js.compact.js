(() => {
    'use strict';
    function create(options) {
        const { root, icons, state, escapeHtml, cleanText, safeUrl } = options;
        function richTextHtml(value, depth = 0) {
            const source = String(value ?? '').replace(/\r\n?/g, '\n').slice(0, 3000);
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
                    const href = safeUrl(markdown[2]);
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
                    const href = safeUrl(candidate.url);
                    html += href
                        ? `<a class="ng-rich-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(candidate.url)}</a>${escapeHtml(candidate.suffix)}`
                        : escapeHtml(raw);
                }
                cursor = index + raw.length;
            }
            appendText(source.slice(cursor));
            return depth === 0 && window.NGRichTextSecurity ? window.NGRichTextSecurity.sanitize(html) : html;
        }
        function dateLabel(value) {
            const parsed = new Date(value || '');
            if (Number.isNaN(parsed.getTime()))
                return '';
            return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(parsed);
        }
        function noticeAnchor(item, index) {
            const key = typeof item.id === 'string' && item.id.trim() ? item.id : 'legacy-' + index;
            let first = 2166136261, second = 5381;
            for (let i = 0; i < key.length; i++) {
                first = Math.imul(first ^ key.charCodeAt(i), 16777619);
                second = Math.imul(second, 33) ^ key.charCodeAt(i);
            }
            return 'notice-' + (first >>> 0).toString(36) + '-' + (second >>> 0).toString(36);
        }
        function noticeMediaUrl(value) {
            const link = safeUrl(value);
            if (!link)
                return '';
            const url = new URL(link);
            return /^https?:$/.test(url.protocol) && !url.username && !url.password ? link : '';
        }
        function noticeMedia(item) {
            const media = (Array.isArray(item.media) ? item.media : []).slice(0, 10).filter(value => value && typeof value === 'object').map(value => {
                const url = noticeMediaUrl(value.url);
                if (!url || !['image', 'video'].includes(value.type))
                    return null;
                return { ...value, url, poster: noticeMediaUrl(value.poster) };
            }).filter(Boolean);
            if (media.length)
                return media;
            const link = noticeMediaUrl(item.url);
            return link && /\.(?:png|jpe?g|webp|gif|avif)$/i.test(new URL(link).pathname) ? [{ type: 'image', url: link }] : [];
        }
        function noticeMediaSrcset(item, value) {
            if (item.animated === true || item.mimeType === 'image/gif' || /\.gif(?:[?#]|$)/i.test(item.url))
                return '';
            if (typeof value !== 'string')
                return '';
            const source = new URL(item.url);
            const stem = url => url.pathname.replace(/\.[a-z0-9]+$/i, '').replace(/-\d{1,5}$/, '');
            return value.split(',').slice(0, 12).map(entry => {
                const match = entry.trim().match(/^(\S+)\s+(\d{1,5})w$/);
                const url = match && Number(match[2]) > 0 ? noticeMediaUrl(match[1]) : '';
                if (!url)
                    return '';
                const candidate = new URL(url);
                if (/^\/api\/uploads\//.test(source.pathname) && (candidate.origin !== source.origin || stem(candidate) !== stem(source)))
                    return '';
                return url + ' ' + match[2] + 'w';
            }).filter(Boolean).join(', ');
        }
        function noticeMediaHtml(media, title) {
            if (!media.length)
                return '';
            return `<div class="ng-notice-post__media${media.length === 1 ? ' ng-notice-post__media--single' : ''}">${media.map((item, index) => {
                const validSize = Number.isSafeInteger(item.width) && Number.isSafeInteger(item.height) && item.width > 0 && item.height > 0 && item.width <= 32000 && item.height <= 32000;
                const width = validSize ? item.width : item.type === 'video' ? 16 : 4;
                const height = validSize ? item.height : item.type === 'video' ? 9 : 3;
                const size = `width="${width}" height="${height}"`;
                const ratio = Math.max(0.6, Math.min(2, width / height));
                const frame = `class="ng-notice-post__figure" style="--notice-media-ratio:${ratio}"`;
                if (item.type === 'video') {
                    return `<figure ${frame}><video class="ng-notice-post__video" src="${escapeHtml(item.url)}" ${size} controls playsinline preload="none"${item.poster ? ` poster="${escapeHtml(item.poster)}"` : ''} aria-label="${escapeHtml(title)}，视频 ${index + 1}">当前浏览器不支持视频播放。</video><p class="ng-notice-post__image-error" role="status" hidden>视频暂时无法播放，请稍后重试。</p></figure>`;
                }
                const srcset = noticeMediaSrcset(item, item.srcset);
                const avifSrcset = noticeMediaSrcset(item, item.avifSrcset);
                const sizes = '(max-width: 600px) 46vw, 320px';
                const imageFrame = 'class="ng-notice-post__figure ng-notice-post__figure--image" style="--notice-media-ratio:1"';
                return `<figure ${imageFrame}><a data-notice-photo href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="查看公告大图 ${index + 1}"><picture>${avifSrcset ? `<source type="image/webp" srcset="${escapeHtml(avifSrcset)}" sizes="${sizes}">` : ''}<img class="ng-notice-post__image" src="${escapeHtml(item.url)}" ${size}${srcset ? ` srcset="${escapeHtml(srcset)}" sizes="${sizes}"` : ''} alt="${escapeHtml(title)}，图片 ${index + 1}" decoding="async" referrerpolicy="no-referrer"></picture></a><p class="ng-notice-post__image-error" role="status" hidden>图片暂时无法加载</p></figure>`;
            }).join('')}</div>`;
        }
        let noticeLightbox = null;
        let noticeLightboxOrigin = null;
        let noticeLightboxPhotos = [];
        let noticeLightboxIndex = 0;
        let noticeLightboxScrollStyle = '';
        function closeNoticePhotos() { if (noticeLightbox?.open)
            noticeLightbox.close(); }
        function showNoticePhoto(index) {
            if (!noticeLightboxPhotos.length || !noticeLightbox)
                return;
            noticeLightboxIndex = Math.max(0, Math.min(index, noticeLightboxPhotos.length - 1));
            const link = noticeLightboxPhotos[noticeLightboxIndex];
            const image = noticeLightbox.querySelector('img');
            const canvas = noticeLightbox.querySelector('[data-notice-lightbox-image]');
            const zoom = noticeLightbox.querySelector('[data-notice-photo-zoom]');
            canvas.classList.remove('is-zoomed');
            canvas.scrollTop = canvas.scrollLeft = 0;
            zoom.textContent = '放大';
            zoom.setAttribute('aria-pressed', 'false');
            noticeLightbox.querySelector('[data-notice-photo-count]').textContent = `图片 ${noticeLightboxIndex + 1} / ${noticeLightboxPhotos.length}`;
            noticeLightbox.querySelector('[data-notice-photo-prev]').disabled = noticeLightboxIndex === 0;
            noticeLightbox.querySelector('[data-notice-photo-next]').disabled = noticeLightboxIndex === noticeLightboxPhotos.length - 1;
            noticeLightbox.querySelector('[data-notice-photo-original]').href = link.href;
            const status = noticeLightbox.querySelector('[role="status"]');
            status.textContent = '正在加载原图…';
            image.onload = () => { status.textContent = ''; };
            image.onerror = () => { status.textContent = '图片加载失败，可打开原图重试。'; };
            image.alt = link.querySelector('img')?.alt || '官方公告图片';
            image.src = link.href;
        }
        function openNoticePhotos(origin) {
            if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal)
                return false;
            const post = origin.closest('.ng-notice-post');
            const photos = post ? Array.from(post.querySelectorAll('a[data-notice-photo]')) : [];
            if (!photos.length)
                return false;
            if (!noticeLightbox) {
                noticeLightbox = document.createElement('dialog');
                noticeLightbox.className = 'ng-notice-lightbox';
                noticeLightbox.setAttribute('aria-label', '官方公告图片预览');
                noticeLightbox.innerHTML = '<div class="ng-notice-lightbox__bar"><span data-notice-photo-count></span><button type="button" class="ng-ai-close" data-notice-photo-close aria-label="关闭图片预览"></button></div><div class="ng-notice-lightbox__image" data-notice-lightbox-image><img alt="" decoding="async"></div><div class="ng-notice-lightbox__tools"><button type="button" data-notice-photo-prev aria-label="上一张图片">上一张</button><button type="button" data-notice-photo-zoom aria-pressed="false">放大</button><button type="button" data-notice-photo-next aria-label="下一张图片">下一张</button><a data-notice-photo-original target="_blank" rel="noopener noreferrer">查看原图</a><span class="ng-notice-lightbox__status" role="status"></span></div>';
                document.body.appendChild(noticeLightbox);
                noticeLightbox.querySelector('[data-notice-photo-close]').addEventListener('click', closeNoticePhotos);
                noticeLightbox.querySelector('[data-notice-photo-prev]').addEventListener('click', () => showNoticePhoto(noticeLightboxIndex - 1));
                noticeLightbox.querySelector('[data-notice-photo-next]').addEventListener('click', () => showNoticePhoto(noticeLightboxIndex + 1));
                noticeLightbox.querySelector('[data-notice-photo-zoom]').addEventListener('click', (event) => {
                    const canvas = noticeLightbox.querySelector('[data-notice-lightbox-image]');
                    const zoomed = canvas.classList.toggle('is-zoomed');
                    event.currentTarget.textContent = zoomed ? '适应屏幕' : '放大';
                    event.currentTarget.setAttribute('aria-pressed', String(zoomed));
                });
                noticeLightbox.addEventListener('keydown', (event) => {
                    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                        event.preventDefault();
                        showNoticePhoto(noticeLightboxIndex + (event.key === 'ArrowRight' ? 1 : -1));
                    }
                });
                const canvas = noticeLightbox.querySelector('[data-notice-lightbox-image]');
                let touch = null;
                canvas.addEventListener('touchstart', (event) => { touch = event.touches.length === 1 && !canvas.classList.contains('is-zoomed') ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null; }, { passive: true });
                canvas.addEventListener('touchend', (event) => {
                    if (!touch)
                        return;
                    const end = event.changedTouches[0], dx = end.clientX - touch.x, dy = end.clientY - touch.y;
                    touch = null;
                    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5)
                        showNoticePhoto(noticeLightboxIndex + (dx < 0 ? 1 : -1));
                }, { passive: true });
                canvas.addEventListener('touchcancel', () => { touch = null; }, { passive: true });
                noticeLightbox.addEventListener('click', (event) => { if (event.target === canvas || event.target === noticeLightbox)
                    closeNoticePhotos(); });
                noticeLightbox.addEventListener('close', () => {
                    document.documentElement.style.overflow = noticeLightboxScrollStyle;
                    const image = noticeLightbox.querySelector('img');
                    image.onload = image.onerror = null;
                    image.removeAttribute('src');
                    noticeLightboxPhotos = [];
                    if (noticeLightboxOrigin?.isConnected)
                        noticeLightboxOrigin.focus({ preventScroll: true });
                    noticeLightboxOrigin = null;
                });
            }
            noticeLightboxPhotos = photos;
            noticeLightboxOrigin = origin;
            noticeLightboxScrollStyle = document.documentElement.style.overflow;
            showNoticePhoto(photos.indexOf(origin));
            if (!noticeLightbox.open)
                noticeLightbox.showModal();
            document.documentElement.style.overflow = 'hidden';
            return true;
        }
        window.addEventListener('pagehide', closeNoticePhotos);
        function renderNotices(site) {
            closeNoticePhotos();
            pauseNoticeVideos();
            const items = (Array.isArray(site.announcements) ? site.announcements : [])
                .map((item, index) => ({ item, index }))
                .filter(({ item }) => item && typeof item === 'object' && item.enabled !== false)
                .sort((a, b) => (Number(a.item.sort) || 0) - (Number(b.item.sort) || 0) || a.index - b.index);
            if (!items.length) {
                state('empty', '暂无官方通知', '当前没有正在展示的站点公告，请稍后再来查看。');
                return;
            }
            root.innerHTML = `<div class="ng-notice-list ng-notice-feed">${items.map(({ item, index }) => {
                const title = cleanText(item.title, '官方通知');
                const content = cleanText(item.content || item.description || item.text);
                const published = [item.publishedAt, item.createdAt, item.updatedAt].find(value => dateLabel(value));
                const time = dateLabel(published);
                const link = safeUrl(item.url);
                const media = noticeMedia(item);
                const legacyImageLink = media.length === 1 && media[0].type === 'image' && media[0].url === link;
                return `<article id="${noticeAnchor(item, index)}" class="ng-notice-item ng-notice-post" aria-labelledby="notice-title-${index}"><div class="ng-notice-post__avatar" aria-hidden="true">${icons.notice}</div><div class="ng-notice-post__main"><div class="ng-notice-post__author"><h3 id="notice-title-${index}" class="ng-notice-post__title">${escapeHtml(title)}</h3><span class="ng-notice-post__badge">官方</span></div>${content ? `<p id="notice-text-${index}" class="ng-notice-post__text ng-rich-text" data-notice-text>${richTextHtml(content)}</p><button type="button" class="ng-notice-post__expand" data-notice-expand aria-expanded="false" aria-controls="notice-text-${index}" hidden>全文</button>` : ''}${noticeMediaHtml(media, title)}${time || link ? `<div class="ng-notice-post__footer">${time ? `<time datetime="${escapeHtml(new Date(published).toISOString())}">${escapeHtml(time)}</time>` : ''}${link ? `<a class="ng-notice-post__link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${legacyImageLink ? '查看原图' : '查看详情'} ${icons.arrow}</a>` : ''}</div>` : ''}</div></article>`;
            }).join('')}</div>`;
            bindNoticeFeed();
            if (/^#notice-[a-z0-9]+-[a-z0-9]+$/.test(window.location.hash)) {
                document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' });
            }
        }
        let noticeResizeObserver;
        function pauseNoticeVideos(except) {
            root.querySelectorAll('.ng-notice-post__video').forEach(video => { if (video !== except)
                video.pause(); });
        }
        function observeNoticeText() {
            noticeResizeObserver?.disconnect();
            const update = () => root.querySelectorAll('[data-notice-text]').forEach(text => {
                const button = text.nextElementSibling;
                const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
                button.hidden = text.scrollHeight <= lineHeight * 4 + 1;
            });
            if (window.ResizeObserver) {
                noticeResizeObserver = new ResizeObserver(update);
                root.querySelectorAll('[data-notice-text]').forEach(text => noticeResizeObserver.observe(text));
            }
            requestAnimationFrame(update);
        }
        function bindNoticeFeed() {
            observeNoticeText();
            root.querySelectorAll('a[data-notice-photo]').forEach((anchor) => {
                anchor.addEventListener('click', (event) => {
                    if (openNoticePhotos(anchor))
                        event.preventDefault();
                });
            });
            root.querySelectorAll('.ng-notice-post__image').forEach(image => {
                const failed = () => {
                    image.closest('a').hidden = true;
                    image.closest('figure').querySelector('.ng-notice-post__image-error').hidden = false;
                };
                image.addEventListener('error', failed, { once: true });
                if (image.complete && !image.naturalWidth)
                    failed();
            });
            root.querySelectorAll('.ng-notice-post__video').forEach(video => {
                video.addEventListener('play', () => pauseNoticeVideos(video));
                video.addEventListener('error', () => {
                    video.hidden = true;
                    video.closest('figure').querySelector('.ng-notice-post__image-error').hidden = false;
                }, { once: true });
            });
        }
        document.addEventListener('visibilitychange', () => { if (document.hidden)
            pauseNoticeVideos(); });
        window.addEventListener('pagehide', () => { pauseNoticeVideos(); noticeResizeObserver?.disconnect(); });
        window.addEventListener('pageshow', event => { if (event.persisted)
            observeNoticeText(); });
        return { render: renderNotices, pauseVideos: pauseNoticeVideos, disconnect: () => noticeResizeObserver?.disconnect() };
    }
    window.NGNoticeFeed = Object.freeze({ create });
})();
