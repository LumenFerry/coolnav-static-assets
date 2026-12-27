(function () {
    'use strict';
    var siteId = new URLSearchParams(location.search).get('site') || 'ng-official';
    var observer = null;
    var applying = false;
    var configFingerprint = '';
    var bannerTimer = 0;
    var bannerIndex = 0;
    var bannerSlides = null;
    var bannerDots = null;
    var noticeTimer = 0;
    var noticeIndex = 0;
    var noticeFingerprint = '';
    var noticeViewport = null;
    var noticeResizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(function () {
        if (!stopped && !document.hidden && readSite())
            applyAnnouncements(readSite());
    }) : null;
    var visitTracked = false;
    var serverSite = null;
    var configPromise = null;
    var configController = null;
    var configRequestId = 0;
    var configPollTimer = 0;
    var lastConfigLoadedAt = 0;
    var configPollDelay = 60000;
    var stopped = false;
    var sectionActivated = false;
    var sectionApplyTimers = [];
    var platformLogoCarousel = null;
    var deferredImages = new Set();
    var deferredImageObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
            if (entry.isIntersecting)
                loadDeferredImage(entry.target);
        });
    }, { rootMargin: '240px 160px' }) : null;
    var bannerPreload = null;
    var bannerPreloadFingerprint = '';
    var homeReadyRetryTimer = 0;
    var homeReadyRetryStartedAt = null;
    var homeReadyRetryDelay = 180;
    var HOME_READY_RETRY_WINDOW_MS = 30000;
    var sectionLabels = { trial: '试玩模拟', lottery: '开奖中心', recommendations: '推荐平台', movies: '在线电影', adult: '深夜福利' };
    function readSite() {
        if (serverSite)
            return serverSite;
        return null;
    }
    function homeReady() {
        var navigation = document.querySelector('.category-buttons');
        var cardsScroll = document.getElementById('cardsScroll');
        if (!navigation || !cardsScroll)
            return false;
        return navigation.querySelectorAll('.category-button').length > 0
            && !cardsScroll.querySelector('.ng-home-loading-state');
    }
    function normalizeHomeShell() {
        var shell = document.querySelector('.page-shell');
        if (!shell)
            return;
        var header = shell.querySelector(':scope > .fixed-area > header, :scope > header');
        var carousel = shell.querySelector('.carousel');
        if (header)
            header.classList.add('site-header');
        if (carousel)
            carousel.classList.add('carousel-container');
    }
    function loadDeferredImage(image) {
        if (!image || !image.isConnected) {
            deferredImages.delete(image);
            deferredImageObserver?.unobserve(image);
            return;
        }
        var srcset = image.dataset.ngDeferredSrcset || '';
        var source = image.dataset.ngDeferredSrc || '';
        if (srcset)
            image.srcset = srcset;
        if (source)
            image.src = source;
        delete image.dataset.ngDeferredSrcset;
        delete image.dataset.ngDeferredSrc;
        deferredImages.delete(image);
        deferredImageObserver?.unobserve(image);
    }
    function assignImageSource(image, source, srcset, sizes, immediate) {
        var resolvedSource = source || '/static/home/img/default-logo.svg';
        image.decoding = 'async';
        image.loading = 'eager';
        image.fetchPriority = immediate ? 'auto' : 'low';
        if (sizes)
            image.sizes = sizes;
        if (immediate || !deferredImageObserver) {
            if (srcset)
                image.srcset = srcset;
            image.src = resolvedSource;
            return;
        }
        image.dataset.ngDeferredSrc = resolvedSource;
        if (srcset)
            image.dataset.ngDeferredSrcset = srcset;
        deferredImages.add(image);
        deferredImageObserver.observe(image);
    }
    function resumeDeferredImages() {
        if (!deferredImageObserver)
            return;
        deferredImages.forEach(function (image) {
            if (image.isConnected)
                deferredImageObserver.observe(image);
            else
                deferredImages.delete(image);
        });
    }
    function forgetDeferredImages(root) {
        if (!root)
            return;
        root.querySelectorAll('img[data-ng-deferred-src]').forEach(function (image) {
            deferredImageObserver?.unobserve(image);
            deferredImages.delete(image);
        });
    }
    function themeBannerAsset(source) {
        var url;
        try {
            url = new URL(source, location.href);
        }
        catch (_) {
            return null;
        }
        if (!/^https?:$/.test(url.protocol) || url.username || url.password)
            return null;
        var local = url.origin === location.origin;
        var supplied = /^\/api\/uploads\/1792188199272-a4947958(?:-\d{1,5})?\.(?:webp|avif|png|jpe?g)$/i.test(url.pathname)
            && (local || url.origin === 'https://n3.vk51r.top');
        var builtin = local && url.pathname === '/reference-assets/ng-navigation-banner-animated-20260821.webp';
        if (!supplied && !builtin)
            return null;
        var themes = ['original', 'cosmic', 'aurora', 'particles', 'esports', 'arcade', 'gold', 'botanical', 'porcelain', 'ink', 'pearl', 'ocean'];
        var root = document.documentElement;
        var theme = themes.indexOf(root.dataset.uiTheme) >= 0 ? root.dataset.uiTheme : 'original';
        var mode = root.dataset.theme === 'dark' ? 'dark' : 'light';
        var stem = '/reference-assets/ng-banner-' + theme + '-' + mode + '-ba878cde171de537';
        var width = theme === 'botanical' && mode === 'dark' ? 1916 : 1918;
        return { image: stem + '.webp', imageSrcset: stem + '-640.webp 640w, ' + stem + '.webp ' + width + 'w', imageAvifSrcset: '', width: width, height: width === 1916 ? 821 : 820 };
    }
    function preloadLeadBanner(site) {
        var banner = (site.banners || []).find(function (item) { return item && item.enabled !== false && item.image; });
        if (!banner || !document.head)
            return;
        banner = themeBannerAsset(banner.image) || banner;
        var avifSrcset = imageSrcsetForSource(banner.image, banner.imageAvifSrcset);
        var regularSrcset = imageSrcsetForSource(banner.image, banner.imageSrcset);
        var sizes = '(max-width: 768px) 100vw, 1600px';
        var responsive = !avifSrcset && !regularSrcset && !/\.gif(?:[?#]|$)/i.test(String(banner.image))
            ? window.NGResponsiveImages?.describe?.(banner.image) : null;
        if (responsive && responsive.srcset) {
            regularSrcset = responsive.srcset;
            sizes = '(max-width: 768px) 100vw, 1200px';
        }
        var fingerprint = JSON.stringify([banner.image, avifSrcset, regularSrcset, sizes]);
        if (fingerprint === bannerPreloadFingerprint)
            return;
        bannerPreloadFingerprint = fingerprint;
        bannerPreload?.remove();
        var link = document.createElement('link');
        link.rel = 'preload';
        link.as = 'image';
        link.href = banner.image;
        link.fetchPriority = 'high';
        link.imageSizes = sizes;
        if (avifSrcset) {
            link.type = 'image/webp';
            link.imageSrcset = avifSrcset;
        }
        else if (regularSrcset) {
            link.imageSrcset = regularSrcset;
        }
        link.dataset.ngLeadBannerPreload = 'true';
        document.head.appendChild(link);
        bannerPreload = link;
    }
    function syncPrimaryNavigationLayout() {
        var navigation = document.querySelector('.category-buttons');
        if (!navigation)
            return false;
        var buttons = Array.from(navigation.querySelectorAll('.category-button'));
        var layout = [
            ['trial', '试玩模拟'],
            ['lottery', '开奖中心'],
            ['recommendation', '推荐平台'],
            ['movies', '在线电影'],
            ['adult', '深夜福利'],
        ];
        var entries = layout.map(function (entry) {
            var role = entry[0];
            var label = entry[1];
            var button = buttons.find(function (candidate) {
                var text = candidate.textContent.trim();
                return candidate.dataset.fixedCategory === role || text === label;
            });
            return { role: role, label: label, button: button };
        });
        if (!entries.every(function (entry) { return Boolean(entry.button); }))
            return false;
        entries.forEach(function (entry, index) {
            entry.button.dataset.fixedCategory = entry.role;
            entry.button.style.order = String(index);
            entry.button.classList.toggle('fixed-primary-category', entry.role === 'trial' || entry.role === 'lottery');
            if (entry.role === 'movies' || entry.role === 'adult')
                entry.button.dataset.collectorType = entry.role;
            else
                delete entry.button.dataset.collectorType;
        });
        return true;
    }
    async function loadServerSite(force) {
        if (configPromise && !force)
            return configPromise;
        if (!force && lastConfigLoadedAt && Date.now() - lastConfigLoadedAt < 55000)
            return;
        if (force && configController)
            configController.abort();
        var controller = new AbortController();
        var requestId = ++configRequestId;
        configController = controller;
        configPromise = (async function () {
            var timeout = window.setTimeout(function () { controller.abort(); }, 8000);
            try {
                var requestOptions = {
                    cache: force ? 'no-store' : 'default',
                    credentials: 'same-origin',
                    signal: controller.signal,
                    headers: { Accept: 'application/json' }
                };
                var nextSite;
                if (window.NGAppShell) {
                    nextSite = await window.NGAppShell.getSite({ refresh: Boolean(lastConfigLoadedAt), force: Boolean(force) });
                }
                else {
                    var cacheBuster = force ? '&_=' + Date.now() : '';
                    var response = await fetch('/api/public/site-config?site=' + encodeURIComponent(siteId) + cacheBuster, requestOptions);
                    if (!response.ok)
                        return;
                    nextSite = await response.json();
                }
                if (controller.signal.aborted || requestId !== configRequestId || stopped || !nextSite || typeof nextSite !== 'object' || !nextSite.content)
                    return;
                serverSite = nextSite;
                lastConfigLoadedAt = Date.now();
                configPollDelay = 60000;
                preloadLeadBanner(serverSite);
                publishSite(serverSite);
                scheduleApply();
            }
            catch (error) {
                configPollDelay = Math.min(180000, Math.max(90000, configPollDelay * 1.5));
            }
            finally {
                window.clearTimeout(timeout);
            }
        })().finally(function () {
            if (requestId === configRequestId) {
                configPromise = null;
                configController = null;
            }
        });
        return configPromise;
    }
    function scheduleConfigPoll(delay) {
        window.clearTimeout(configPollTimer);
        if (stopped)
            return;
        configPollTimer = window.setTimeout(async function () {
            if (!document.hidden)
                await loadServerSite(false);
            scheduleConfigPoll(configPollDelay);
        }, Number(delay) || configPollDelay);
    }
    function publishSite(site) {
        if (!site)
            return;
        window.__NG_SITE_CONFIG__ = site;
        var nextFingerprint = JSON.stringify({ theme: site.theme, appearance: site.appearance, platforms: site.recommendedPlatforms, services: site.services || site.service, serviceSettings: site.serviceSettings, banners: site.banners, homePopup: site.homePopup, activitySettings: site.activitySettings, activities: site.activities, logo: site.brandLogo, announcements: site.announcements, observability: site.observability });
        if (nextFingerprint !== configFingerprint) {
            configFingerprint = nextFingerprint;
            window.dispatchEvent(new CustomEvent('ng-site-config-applied', { detail: { site: site } }));
        }
    }
    function analyticsPath() {
        var section = new URLSearchParams(location.search).get('section');
        return location.pathname + (section ? '?section=' + encodeURIComponent(section) : '');
    }
    function claimPageview(site, path) {
        var key = 'ng-pageview:' + String(site.id || '') + ':' + String(path || '/');
        var now = Date.now();
        var claims = window.__NG_PAGEVIEW_CLAIMS__ || (window.__NG_PAGEVIEW_CLAIMS__ = Object.create(null));
        if (now - Number(claims[key] || 0) < 3000)
            return false;
        try {
            if (now - Number(sessionStorage.getItem(key) || 0) < 3000)
                return false;
            sessionStorage.setItem(key, String(now));
        }
        catch (_) { }
        claims[key] = now;
        return true;
    }
    function trackVisit(site) {
        if (visitTracked || !site || !site.id)
            return;
        visitTracked = true;
        var path = analyticsPath();
        if (!claimPageview(site, path))
            return;
        var payload = JSON.stringify({ domain: location.host, referer: document.referrer || '', path: path, event: 'pageview' });
        fetch('/api/public/sites/' + encodeURIComponent(site.id) + '/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(function () { });
    }
    function trackEvent(event, resource, statusCode) {
        var site = readSite();
        if (!site || !site.id)
            return;
        var path = analyticsPath();
        if (event === 'pageview' && !claimPageview(site, path))
            return;
        var payload = JSON.stringify({ domain: location.host, referer: document.referrer || '', path: path, event: event, resource: String(resource || '').slice(0, 160), statusCode: Number(statusCode || 0) || undefined });
        fetch('/api/public/sites/' + encodeURIComponent(site.id) + '/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(function () { });
    }
    function safeLink(value) {
        var link = String(value || '').trim();
        if (!link || link === '#')
            return '#';
        if (/^wangwang:\/\/opt\?ua=\d{1,20},\d{1,20}$/i.test(link))
            return link;
        if (/^(https?:\/\/|tg:\/\/|mailto:|tel:)/i.test(link))
            return link;
        if (/^\/\//.test(link))
            return location.protocol + link;
        if (/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#].*)?$/i.test(link))
            return 'https://' + link;
        return '#';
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
    function applyLogo(site) {
        var logo = site.brandLogo || {};
        var dark = document.documentElement.dataset.theme === 'dark';
        var source = dark ? (logo.dark || logo.light) : (logo.light || logo.dark);
        document.querySelectorAll('.brand-logo').forEach(function (image) {
            if (!source) {
                image.hidden = true;
                image.classList.remove('is-configured');
                return;
            }
            if (image.getAttribute('src') !== source)
                image.setAttribute('src', source);
            image.hidden = false;
            image.classList.add('is-configured');
            image.setAttribute('alt', site.content.siteTitle || site.name);
            image.onerror = function () {
                image.hidden = true;
                image.classList.remove('is-configured');
            };
        });
    }
    function applyFavicon(site) {
        if (window.NGSiteIcon?.apply(site))
            return;
        var source = String((site.brandLogo && site.brandLogo.favicon) || '/static/home/img/default-favicon.svg').trim();
        var icon = document.querySelector('link[rel="icon"][data-ng-site-icon]') || document.querySelector('link[rel="icon"]');
        if (!icon) {
            icon = document.createElement('link');
            icon.rel = 'icon';
            document.head.appendChild(icon);
        }
        icon.dataset.ngSiteIcon = 'true';
        icon.removeAttribute('type');
        icon.removeAttribute('sizes');
        if (icon.getAttribute('href') !== source)
            icon.setAttribute('href', source);
    }
    function applyBanners(site) {
        var slides = document.querySelector('.carousel .slides');
        var dots = document.querySelector('.carousel .dots');
        if (!slides || !dots)
            return;
        var banners = (site.banners || []).filter(function (banner) { return banner.enabled !== false && banner.image; });
        if (!banners.length) {
            window.clearInterval(bannerTimer);
            bannerTimer = 0;
            bannerSlides = bannerDots = null;
            if (slides.dataset.ngBanners !== '[]') {
                slides.dataset.ngBanners = '[]';
                slides.innerHTML = '';
                dots.innerHTML = '';
            }
            dots.hidden = true;
            dots.setAttribute('aria-hidden', 'true');
            return;
        }
        var fingerprint = JSON.stringify(banners);
        var presentation = banners.map(function (banner) { return themeBannerAsset(banner.image); });
        var themeFingerprint = presentation.map(function (asset) { return asset ? asset.image : ''; }).join('|');
        if (slides.dataset.ngBanners !== fingerprint || slides.dataset.ngBannerTheme !== themeFingerprint || bannerSlides !== slides || bannerDots !== dots) {
            var preservedIndex = slides.dataset.ngBanners === fingerprint ? bannerIndex : 0;
            window.clearInterval(bannerTimer);
            bannerTimer = 0;
            bannerSlides = slides;
            bannerDots = dots;
            slides.dataset.ngBanners = fingerprint;
            slides.dataset.ngBannerTheme = themeFingerprint;
            var wrap = slides.closest('.carousel-wrap');
            if (wrap) {
                wrap.style.removeProperty('--ng-banner-ratio');
                delete wrap.dataset.ngBannerRatioLocked;
            }
            slides.innerHTML = '';
            dots.innerHTML = '';
            banners.forEach(function (banner, index) {
                var action = banner.action && banner.action.type === 'platform' ? banner.action : null;
                var targets = action && Array.isArray(site.recommendedPlatforms) ? site.recommendedPlatforms.filter(function (item) { return item && item.id === action.platformId; }) : [];
                var destination = targets.length === 1 && targets[0].enabled !== false ? safeLink(targets[0].url) : '';
                var link = document.createElement(destination ? 'a' : 'div');
                link.className = 'slide';
                if (destination) {
                    link.href = destination;
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    link.referrerPolicy = 'no-referrer';
                    link.setAttribute('aria-label', String(banner.title || '活动轮播图') + '，前往注册');
                    link.dataset.ngResourceType = 'banner';
                    link.dataset.ngResourceId = String(banner.id || 'banner-' + index);
                }
                var image = document.createElement('img');
                var bannerTitle = String(banner.title || '').trim();
                image.alt = bannerTitle && !/^\d+$/.test(bannerTitle) ? bannerTitle : (site.name + ' 首页轮播图 ' + (index + 1));
                var artwork = presentation[index] || banner;
                var bannerSrcset = imageSrcsetForSource(artwork.image, artwork.imageSrcset);
                var bannerAvifSrcset = imageSrcsetForSource(artwork.image, artwork.imageAvifSrcset);
                if (presentation[index]) {
                    image.width = artwork.width;
                    image.height = artwork.height;
                    image.style.objectFit = 'contain';
                }
                if (bannerSrcset) {
                    image.srcset = bannerSrcset;
                    image.sizes = '(max-width: 768px) 100vw, 1600px';
                }
                image.loading = 'eager';
                image.fetchPriority = index === 0 ? 'high' : 'low';
                image.decoding = 'async';
                image.addEventListener('load', function () {
                    if (index === bannerIndex)
                        updateBannerAspect(slides, image);
                });
                image.addEventListener('error', function () {
                    link.hidden = true;
                    link.setAttribute('aria-hidden', 'true');
                });
                if (!bannerSrcset && !/\.gif(?:[?#]|$)/i.test(String(artwork.image)) && window.NGResponsiveImages)
                    window.NGResponsiveImages.apply(image, artwork.image, '(max-width: 768px) 100vw, 1200px');
                else
                    image.src = artwork.image;
                if (bannerAvifSrcset) {
                    var picture = document.createElement('picture');
                    var avifSource = document.createElement('source');
                    avifSource.type = 'image/webp';
                    avifSource.srcset = bannerAvifSrcset;
                    avifSource.sizes = '(max-width: 768px) 100vw, 1600px';
                    picture.appendChild(avifSource);
                    picture.appendChild(image);
                    link.appendChild(picture);
                }
                else {
                    link.appendChild(image);
                }
                slides.appendChild(link);
                var dot = document.createElement('button');
                dot.type = 'button';
                dot.className = 'dot' + (index === 0 ? ' active' : '');
                dot.setAttribute('aria-label', '查看第 ' + (index + 1) + ' 张轮播图');
                dot.addEventListener('click', function () { setBanner(index, banners.length, slides, dots); });
                dots.appendChild(dot);
            });
            bannerIndex = Math.min(preservedIndex, banners.length - 1);
        }
        dots.hidden = banners.length <= 1;
        dots.setAttribute('aria-hidden', String(banners.length <= 1));
        setBanner(Math.min(bannerIndex, banners.length - 1), banners.length, slides, dots);
        if (banners.length > 1 && !document.hidden && !stopped) {
            if (!bannerTimer)
                bannerTimer = window.setInterval(function () { setBanner((bannerIndex + 1) % banners.length, banners.length, slides, dots); }, 5000);
        }
        else {
            window.clearInterval(bannerTimer);
            bannerTimer = 0;
        }
    }
    function setBanner(index, total, slides, dots) {
        bannerIndex = Math.max(0, Math.min(total - 1, index));
        slides.style.transform = 'translateX(-' + (bannerIndex * 100) + '%)';
        Array.from(dots.children).forEach(function (dot, dotIndex) {
            var active = dotIndex === bannerIndex;
            dot.classList.toggle('active', active);
            if (dot.tagName === 'BUTTON') {
                dot.type = 'button';
                if (!dot.getAttribute('aria-label'))
                    dot.setAttribute('aria-label', '查看第 ' + (dotIndex + 1) + ' 张轮播图');
                dot.setAttribute('aria-current', active ? 'true' : 'false');
            }
        });
        var activeSlide = slides.children[bannerIndex];
        var activeImage = activeSlide && activeSlide.querySelector('img');
        if (activeImage && activeImage.complete)
            updateBannerAspect(slides, activeImage);
    }
    function updateBannerAspect(slides, image) {
        var wrap = slides && slides.closest('.carousel-wrap');
        var width = Number(image && image.naturalWidth);
        var height = Number(image && image.naturalHeight);
        if (!wrap || !width || !height || wrap.dataset.ngBannerRatioLocked === 'true')
            return;
        wrap.style.setProperty('--ng-banner-ratio', width + ' / ' + height);
        wrap.dataset.ngBannerRatioLocked = 'true';
    }
    function platformsForSite(site) {
        return (Array.isArray(site.recommendedPlatforms) ? site.recommendedPlatforms : []).filter(function (item) { return item && item.enabled !== false; }).map(function (item, sourceIndex) {
            return { item: item, sourceIndex: sourceIndex };
        }).sort(function (a, b) {
            return Number(b.item.pinned === true) - Number(a.item.pinned === true)
                || Number(a.item.sort || 0) - Number(b.item.sort || 0)
                || a.sourceIndex - b.sourceIndex;
        }).map(function (entry) { return entry.item; });
    }
    function platformHasAnnouncement(site, item) {
        var popup = site && site.homePopup;
        return !!(item && item.enabled !== false && item.id && safeLink(item.url) === '#'
            && popup && popup.enabled === true
            && popup.id === 'platform-announcement-' + String(item.id)
            && (popup.title || popup.content || popup.image));
    }
    function openPlatformAnnouncement(site, item, event) {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        var currentSite = window.__NG_SITE_CONFIG__;
        var matches = currentSite && Array.isArray(currentSite.recommendedPlatforms)
            ? currentSite.recommendedPlatforms.filter(function (candidate) { return candidate && candidate.id === item.id; }) : [];
        if (!currentSite || currentSite.id !== site.id || matches.length !== 1
            || matches[0].name !== item.name || !platformHasAnnouncement(currentSite, matches[0]))
            return;
        trackEvent('platform-click', item.id + '|' + (item.name || '推荐平台'));
        window.__NG_HOME_POPUP_REQUESTED__ = true;
        window.dispatchEvent(new CustomEvent('ng-open-home-popup'));
    }
    function destroyPlatformLogoCarousel() {
        if (!platformLogoCarousel)
            return;
        forgetDeferredImages(platformLogoCarousel.root);
        platformLogoCarousel.dispose();
        platformLogoCarousel = null;
    }
    function platformLogoRepeatCount(viewportWidth, sequenceWidth) {
        var viewportPixels = Math.max(0, Number(viewportWidth) || 0);
        var sequencePixels = Math.max(1, Number(sequenceWidth) || 0);
        return Math.max(1, Math.ceil((viewportPixels + 1) / sequencePixels));
    }
    function applyPlatformLogoCarousel(site, platforms) {
        var anchor = document.querySelector('.notice-section');
        var section = currentSection();
        var items = platforms.filter(function (item) { return item && item.enabled !== false; });
        if (!anchor || !items.length || !['home', 'recommendations'].includes(section)) {
            destroyPlatformLogoCarousel();
            return;
        }
        var fingerprint = JSON.stringify([site.id, site.homePopup, items.map(function (item) { return [item.id, item.name, item.url, item.logo, item.logoSrcset]; })]);
        if (platformLogoCarousel && platformLogoCarousel.root.isConnected && platformLogoCarousel.fingerprint === fingerprint) {
            if (platformLogoCarousel.root.previousElementSibling !== anchor)
                anchor.insertAdjacentElement('afterend', platformLogoCarousel.root);
            return;
        }
        destroyPlatformLogoCarousel();
        var root = document.createElement('section');
        root.className = 'section ng-platform-logo-carousel';
        root.setAttribute('aria-label', '推荐平台快捷入口，可横向滚动');
        root.setAttribute('aria-roledescription', '轮播');
        var shell = document.createElement('div');
        shell.className = 'ng-platform-logo-shell';
        var viewport = document.createElement('div');
        viewport.className = 'ng-platform-logo-viewport';
        var track = document.createElement('div');
        track.className = 'ng-platform-logo-track';
        function createSequence(duplicate, repeatIndex) {
            var decorative = duplicate || repeatIndex > 0;
            var sequence = document.createElement('div');
            sequence.className = 'ng-platform-logo-sequence';
            if (decorative)
                sequence.setAttribute('aria-hidden', 'true');
            items.forEach(function (item, index) {
                var platformUrl = safeLink(item.url);
                var hasDestination = /^https?:\/\//i.test(platformUrl);
                var link = document.createElement(hasDestination ? 'a' : 'button');
                link.className = 'ng-platform-logo-link';
                if (hasDestination) {
                    link.href = safeLink(item.url);
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    link.setAttribute('aria-label', '打开' + String(item.name || '推荐平台'));
                }
                else {
                    link.type = 'button';
                    var hasAnnouncement = platformHasAnnouncement(site, item);
                    link.disabled = !hasAnnouncement;
                    link.classList.add(hasAnnouncement ? 'has-announcement' : 'is-coming-soon');
                    link.setAttribute('aria-label', String(item.name || '推荐平台') + (hasAnnouncement ? '，查看开业公告' : '，敬请期待'));
                    if (hasAnnouncement)
                        link.setAttribute('aria-haspopup', 'dialog');
                    link.title = '敬请期待';
                }
                link.dataset.platformId = String(item.id || 'platform-' + index);
                link.dataset.platformName = String(item.name || '');
                if (decorative)
                    link.tabIndex = -1;
                link.addEventListener('click', function (event) {
                    if (platformHasAnnouncement(site, item)) {
                        openPlatformAnnouncement(site, item, event);
                        return;
                    }
                    trackEvent('platform-click', (item.id || 'platform') + '|' + (item.name || '推荐平台'));
                });
                var image = document.createElement('img');
                image.alt = String(item.name || '推荐平台');
                image.width = 64;
                image.height = 64;
                image.draggable = false;
                var logoSrcset = imageSrcsetForSource(item.logo, item.logoSrcset);
                assignImageSource(image, item.logo, logoSrcset, '(max-width: 768px) 48px, 64px', !decorative && index < 6);
                image.addEventListener('error', function () {
                    image.removeAttribute('srcset');
                    if (!/default-logo\.svg(?:\?|$)/.test(image.src))
                        image.src = '/static/home/img/default-logo.svg';
                });
                link.appendChild(image);
                sequence.appendChild(link);
            });
            return sequence;
        }
        var groups = [false, true].map(function (duplicate) {
            var group = document.createElement('div');
            group.className = 'ng-platform-logo-group';
            if (duplicate) {
                group.setAttribute('aria-hidden', 'true');
                group.hidden = true;
            }
            group.appendChild(createSequence(duplicate, 0));
            track.appendChild(group);
            return group;
        });
        viewport.appendChild(track);
        shell.appendChild(viewport);
        root.appendChild(shell);
        anchor.insertAdjacentElement('afterend', root);
        var cleanup = [];
        var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        var state = { root: root, fingerprint: fingerprint, disposed: false, visible: true, hover: false, focus: false, touching: false, overflow: false, repeats: 1, width: 0, position: 0, last: 0, frame: 0, timer: 0, resumeAt: 0 };
        function listen(target, type, fn, options) { target.addEventListener(type, fn, options); cleanup.push(function () { target.removeEventListener(type, fn, options); }); }
        function canRun() {
            var motionLevel = document.documentElement.dataset.motion;
            return !state.disposed && root.isConnected && !stopped && !document.hidden && state.visible && state.overflow && !state.hover && !state.focus && !state.touching && !motion.matches && motionLevel !== 'off';
        }
        function tick(now) {
            state.frame = 0;
            if (!canRun())
                return;
            if (state.last)
                state.position += Math.min(now - state.last, 64) * 0.028;
            state.last = now;
            if (state.position >= state.width)
                state.position %= state.width;
            viewport.scrollLeft = state.position;
            state.frame = window.requestAnimationFrame(tick);
        }
        function sync() {
            window.cancelAnimationFrame(state.frame);
            window.clearTimeout(state.timer);
            state.frame = state.timer = 0;
            state.last = 0;
            if (!canRun())
                return;
            if (Date.now() < state.resumeAt) {
                state.timer = window.setTimeout(sync, state.resumeAt - Date.now());
                return;
            }
            state.position = viewport.scrollLeft;
            state.frame = window.requestAnimationFrame(tick);
        }
        function measure() {
            var sequence = groups[0].firstElementChild;
            var sequenceWidth = sequence ? sequence.getBoundingClientRect().width : 0;
            var repeats = platformLogoRepeatCount(viewport.clientWidth, sequenceWidth);
            if (state.repeats !== repeats) {
                groups.forEach(function (group, groupIndex) {
                    while (group.children.length < repeats)
                        group.appendChild(createSequence(groupIndex === 1, group.children.length));
                    while (group.children.length > repeats)
                        group.lastElementChild.remove();
                });
                state.repeats = repeats;
            }
            state.width = groups[0].getBoundingClientRect().width;
            state.overflow = state.width > 0;
            shell.classList.toggle('is-scrollable', state.overflow);
            groups[1].hidden = !state.overflow;
            if (state.width && state.position >= state.width)
                state.position %= state.width;
            sync();
        }
        listen(viewport, 'pointerenter', function (event) { if (event.pointerType === 'mouse') {
            state.hover = true;
            sync();
        } });
        listen(viewport, 'pointerleave', function (event) { if (event.pointerType === 'mouse') {
            state.hover = false;
            sync();
        } });
        listen(viewport, 'pointerdown', function () { state.touching = true; sync(); }, { passive: true });
        function endTouch() { if (state.touching) {
            state.touching = false;
            state.resumeAt = Date.now() + 3000;
            sync();
        } }
        listen(window, 'pointerup', endTouch, { passive: true });
        listen(window, 'pointercancel', endTouch, { passive: true });
        listen(viewport, 'wheel', function () { state.resumeAt = Date.now() + 3000; sync(); }, { passive: true });
        listen(viewport, 'focusin', function () { state.focus = true; sync(); });
        listen(viewport, 'focusout', function () { Promise.resolve().then(function () { state.focus = viewport.contains(document.activeElement); sync(); }); });
        listen(viewport, 'keydown', function (event) {
            if (!['ArrowLeft', 'ArrowRight'].includes(event.key))
                return;
            event.preventDefault();
            viewport.scrollLeft += (event.key === 'ArrowLeft' ? -1 : 1) * 80;
            state.resumeAt = Date.now() + 3000;
            sync();
        });
        listen(document, 'visibilitychange', sync);
        if (motion.addEventListener)
            listen(motion, 'change', sync);
        else {
            motion.addListener(sync);
            cleanup.push(function () { motion.removeListener(sync); });
        }
        var motionObserver = new MutationObserver(sync);
        motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
        cleanup.push(function () { motionObserver.disconnect(); });
        if (window.ResizeObserver) {
            var resizeObserver = new ResizeObserver(measure);
            resizeObserver.observe(viewport);
            cleanup.push(function () { resizeObserver.disconnect(); });
        }
        else
            listen(window, 'resize', measure);
        if (window.IntersectionObserver) {
            var visibilityObserver = new IntersectionObserver(function (entries) { state.visible = entries[0].isIntersecting; sync(); });
            visibilityObserver.observe(root);
            cleanup.push(function () { visibilityObserver.disconnect(); });
        }
        state.dispose = function () {
            state.disposed = true;
            window.cancelAnimationFrame(state.frame);
            window.clearTimeout(state.timer);
            cleanup.forEach(function (dispose) { dispose(); });
            root.remove();
        };
        platformLogoCarousel = state;
        measure();
    }
    function applyPlatforms(site, items) {
        var heading = document.querySelector('#cardsScroll .pk16-category-title');
        var grid = document.querySelector('#cardsScroll .card-grid');
        if (!heading || !grid || !/^推荐平台/.test(heading.textContent.trim()))
            return;
        if (heading.textContent !== '推荐平台 / 品质保障')
            heading.textContent = '推荐平台 / 品质保障';
        var fingerprint = JSON.stringify([items, site.homePopup]);
        var renderedPlatformCards = grid.querySelectorAll('[data-ng-resource-type="platform"]').length;
        var renderedEmpty = items.length === 0
            && grid.children.length === 1
            && grid.firstElementChild
            && grid.firstElementChild.classList.contains('empty');
        if (grid.dataset.ngPlatforms === fingerprint
            && (items.length ? renderedPlatformCards === items.length : renderedEmpty))
            return;
        grid.dataset.ngPlatforms = fingerprint;
        forgetDeferredImages(grid);
        grid.innerHTML = '';
        if (!items.length) {
            var empty = document.createElement('div');
            empty.className = 'empty';
            empty.textContent = '暂无推荐平台';
            grid.appendChild(empty);
            return;
        }
        items.forEach(function (item, index) {
            var platformUrl = safeLink(item.url);
            var hasDestination = platformUrl !== '#';
            var card = document.createElement(hasDestination ? 'a' : 'article');
            card.className = 'card card--standard';
            card.dataset.displayStyle = 'standard';
            card.dataset.ngResourceType = 'platform';
            card.dataset.ngResourceId = String(item.id || 'platform-' + (index + 1));
            card.dataset.ngResourceName = String(item.name || '推荐平台');
            card.dataset.ngResourceUrl = platformUrl;
            if (hasDestination) {
                card.href = platformUrl;
                card.target = '_blank';
                card.rel = 'noopener noreferrer';
                card.setAttribute('aria-label', String(item.name || '推荐平台') + '，进入平台');
                card.addEventListener('click', function () { trackEvent('platform-click', (item.id || 'platform') + '|' + (item.name || '推荐平台')); });
            }
            card.style.setProperty('--stagger', (index * 55) + 'ms');
            if (item.tag || item.tagColor) {
                var badge = document.createElement('span');
                var rawBadgeLabel = String(item.tag || '').trim();
                var isOfficialBadge = /官方|认证/.test(rawBadgeLabel) || item.tagColor === 'verified';
                var isHotBadge = !isOfficialBadge && (/热门|人气|热荐|热榜/.test(rawBadgeLabel) || item.tagColor === 'hot' || item.tagColor === 'popularity');
                var badgeLabel = isOfficialBadge ? '官方' : (isHotBadge ? '热门' : '推荐');
                var tagColor = isOfficialBadge ? 'verified' : (isHotBadge ? 'hot' : 'premium');
                var badgeEffect = isOfficialBadge ? ' badge-effect-verified' : (isHotBadge ? ' badge-effect-hot' : ' badge-effect-like');
                badge.className = 'card-rec-badge badge-color-' + tagColor + badgeEffect;
                badge.textContent = badgeLabel;
                card.appendChild(badge);
            }
            var image = document.createElement('img');
            image.className = 'avatar';
            image.width = 64;
            image.height = 64;
            var logoSrcset = imageSrcsetForSource(item.logo, item.logoSrcset);
            image.alt = item.name;
            assignImageSource(image, item.logo, logoSrcset, '(max-width: 768px) 54px, 68px', false);
            image.addEventListener('error', function () {
                image.removeAttribute('srcset');
                if (!/default-logo\.svg(?:\?|$)/.test(image.src))
                    image.src = '/static/home/img/default-logo.svg';
            });
            var meta = document.createElement('div');
            meta.className = 'meta';
            var name = document.createElement('div');
            name.className = 'title';
            name.textContent = item.name;
            var description = document.createElement('div');
            description.className = 'desc';
            description.textContent = item.description || '优质平台快捷入口';
            meta.append(name, description);
            var ratingValue = Number(item.rating != null ? item.rating : item.score);
            if (Number.isFinite(ratingValue) && ratingValue >= 0 && ratingValue <= 10) {
                var rating = document.createElement('div');
                rating.className = 'rating';
                rating.setAttribute('aria-label', '评分 ' + ratingValue.toFixed(1) + ' 分');
                var score = document.createElement('div');
                score.className = 'score';
                score.textContent = ratingValue.toFixed(1) + ' 分';
                rating.appendChild(score);
                meta.appendChild(rating);
            }
            var link = document.createElement(hasDestination ? 'span' : 'button');
            link.className = 'go';
            if (hasDestination) {
                link.setAttribute('aria-hidden', 'true');
                link.textContent = String(item.ctaText || '点击进入').trim().slice(0, 20) || '点击进入';
            }
            else {
                link.type = 'button';
                var hasAnnouncement = platformHasAnnouncement(site, item);
                link.disabled = !hasAnnouncement;
                link.classList.add(hasAnnouncement ? 'has-announcement' : 'is-coming-soon');
                link.setAttribute('aria-label', String(item.name || '推荐平台') + (hasAnnouncement ? '，查看开业公告' : '，敬请期待'));
                if (hasAnnouncement) {
                    link.setAttribute('aria-haspopup', 'dialog');
                    link.addEventListener('click', function (event) { openPlatformAnnouncement(site, item, event); });
                }
                link.textContent = '敬请期待';
            }
            card.append(image, meta, link);
            grid.appendChild(card);
        });
    }
    function setMeta(name, content, property) {
        var selector = property ? 'meta[property="' + name + '"]' : 'meta[name="' + name + '"]';
        var element = document.querySelector(selector);
        if (!content) {
            if (element)
                element.remove();
            return;
        }
        if (!element) {
            element = document.createElement('meta');
            element.setAttribute(property ? 'property' : 'name', name);
            document.head.appendChild(element);
        }
        element.setAttribute('content', content);
    }
    function currentSection() {
        var value = new URLSearchParams(location.search).get('section') || 'home';
        return value === 'home' || Object.prototype.hasOwnProperty.call(sectionLabels, value) ? value : 'home';
    }
    function applyPageIdentity(site) {
        var content = site.content || {};
        var section = currentSection();
        var baseTitle = content.siteTitle || site.name || "导航站";
        var nextTitle = section !== "home" ? sectionLabels[section] + "｜" + baseTitle : baseTitle;
        if (document.title !== nextTitle)
            document.title = nextTitle;
        var heading = document.getElementById("page-heading");
        if (heading && heading.textContent !== nextTitle)
            heading.textContent = nextTitle;
        setMeta("robots", "noindex, nofollow, noarchive, nosnippet, noimageindex");
        document.head.querySelectorAll('link[rel="canonical"], link[rel="sitemap"], script[type="application/ld+json"], meta[name="description"], meta[name="keywords"], meta[name="google-site-verification"], meta[name="baidu-site-verification"], meta[name="msvalidate.01"], meta[property^="og:"], meta[name^="twitter:"]').forEach(function (node) { node.remove(); });
    }
    function activateSectionFromUrl() {
        if (sectionActivated)
            return;
        var section = currentSection();
        if (section === 'home') {
            sectionActivated = true;
            return;
        }
        var label = sectionLabels[section];
        if (!label)
            return;
        var button = Array.from(document.querySelectorAll('.category-button')).find(function (item) {
            var text = item.textContent.trim();
            return text.indexOf(label) !== -1;
        });
        if (!button)
            return;
        sectionActivated = true;
        if (!button.classList.contains('active')) {
            button.click();
            window.setTimeout(scheduleApply, 80);
            window.setTimeout(scheduleApply, 260);
        }
    }
    function scrollingAnnouncements(site) {
        var raw = site.content && typeof site.content.announcement === 'string' ? site.content.announcement.replace(/\0/g, '').trim().slice(0, 5000) : '';
        var comparable = function (text) { return typeof text === 'string' ? text.replace(/\\r\\n|\\n|\r\n?|[\u2028\u2029]/g, '\n').replace(/\s+/g, ' ').trim() : ''; };
        if (raw && (Array.isArray(site.announcements) ? site.announcements : []).some(function (notice) {
            return notice && [notice.content, notice.title].some(function (text) { return comparable(text) && comparable(text) === comparable(raw); });
        }))
            return [];
        return raw.replace(/\\r\\n|\\n|\r\n?|[\u2028\u2029]/g, '\n').split('\n').map(function (line) { return line.replace(/\s+/g, ' ').trim(); }).filter(Boolean).slice(0, 100).map(function (content) { return { content: content }; });
    }
    function showNotice(notices, index, text, container) {
        noticeIndex = Math.max(0, Math.min(notices.length - 1, index));
        var notice = notices[noticeIndex];
        var label = String(notice.content || '').replace(/\s+/g, ' ').trim();
        var changed = text.textContent !== label || text.children.length;
        if (changed) {
            (text.getAnimations ? text.getAnimations() : []).forEach(function (animation) {
                if (animation.animationName === 'noticeTextScroll')
                    animation.currentTime = 0;
            });
            text.style.animationName = 'none';
            text.textContent = label;
        }
        var duration = Math.max(8, text.offsetWidth / 48).toFixed(2) + 's';
        if (text.style.getPropertyValue('--ng-notice-duration') !== duration)
            text.style.setProperty('--ng-notice-duration', duration);
        if (changed)
            text.style.animationName = '';
        text.onclick = null;
        container.dataset.noticeUrl = '';
        container.classList.remove('is-clickable');
        container.setAttribute('role', 'status');
        container.setAttribute('aria-label', '滚动公告：' + label);
        container.removeAttribute('title');
        container.tabIndex = -1;
        container.onclick = null;
        container.onkeydown = null;
    }
    function ensureAnnouncementBar(create) {
        var fixed = document.querySelector('.page-shell .fixed-area');
        if (!fixed)
            return null;
        var owned = fixed.querySelector('[data-ng-announcement-bridge]');
        var legacy = Array.from(fixed.querySelectorAll('.marquee-wrap')).find(function (wrap) { return !wrap.closest('[data-ng-announcement-bridge]'); });
        if (legacy && owned) {
            owned.remove();
            owned = null;
        }
        var section = legacy ? legacy.closest('.notice-section') : owned;
        var wrap = legacy || (owned && owned.querySelector('.marquee-wrap'));
        if (!wrap && create) {
            var before = fixed.querySelector('.ng-platform-logo-carousel, .nav-section');
            if (!before || before.parentElement !== fixed)
                return null;
            section = document.createElement('section');
            section.className = 'section notice-section';
            section.dataset.ngAnnouncementBridge = 'true';
            wrap = document.createElement('div');
            wrap.className = 'marquee-wrap compact no-badge';
            var marquee = document.createElement('div');
            marquee.className = 'marquee';
            var label = document.createElement('span');
            label.className = 'marquee-text';
            marquee.appendChild(label);
            wrap.appendChild(marquee);
            section.appendChild(wrap);
            fixed.insertBefore(section, before);
        }
        if (!wrap)
            return null;
        if (!wrap.dataset.ngScrollingAnnouncement) {
            wrap.dataset.ngScrollingAnnouncement = 'true';
            wrap.addEventListener('click', function (event) { event.preventDefault(); event.stopImmediatePropagation(); }, true);
            wrap.addEventListener('keydown', function (event) { if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopImmediatePropagation();
            } }, true);
        }
        wrap.removeAttribute('title');
        var container = wrap.querySelector('.marquee');
        var text = wrap.querySelector('.marquee-text');
        if (container && container !== noticeViewport) {
            noticeResizeObserver?.disconnect();
            noticeViewport = container;
            noticeResizeObserver?.observe(container);
        }
        if (text && !text.dataset.ngNoticeLoopBound) {
            text.dataset.ngNoticeLoopBound = 'true';
            text.addEventListener('animationiteration', function (event) {
                if (event.target !== text || event.animationName !== 'noticeTextScroll' || stopped || document.hidden)
                    return;
                var notices = scrollingAnnouncements(readSite() || {});
                if (notices.length > 1)
                    showNotice(notices, (noticeIndex + 1) % notices.length, text, container);
            });
        }
        return container && text ? { section: section, wrap: wrap, container: container, text: text } : null;
    }
    function applyAnnouncements(site) {
        var notices = scrollingAnnouncements(site);
        window.clearInterval(noticeTimer);
        noticeTimer = 0;
        var nodes = ensureAnnouncementBar(notices.length > 0);
        if (!nodes)
            return;
        var wrap = nodes.wrap, container = nodes.container, text = nodes.text;
        wrap.hidden = notices.length === 0;
        if (nodes.section)
            nodes.section.hidden = notices.length === 0;
        if (!notices.length) {
            if (text.textContent)
                text.textContent = '';
            text.onclick = null;
            noticeFingerprint = '[]';
            container.classList.remove('is-clickable');
            container.dataset.noticeUrl = '';
            container.tabIndex = -1;
            container.onclick = null;
            container.onkeydown = null;
            container.setAttribute('role', 'status');
            container.removeAttribute('aria-label');
            container.removeAttribute('title');
            return;
        }
        var fingerprint = JSON.stringify(notices);
        if (fingerprint !== noticeFingerprint) {
            noticeFingerprint = fingerprint;
            noticeIndex = 0;
        }
        showNotice(notices, Math.min(noticeIndex, notices.length - 1), text, container);
        if (notices.length > 1 && !document.hidden && !stopped) {
            if (window.getComputedStyle(text).animationName === 'none')
                noticeTimer = window.setInterval(function () { showNotice(notices, (noticeIndex + 1) % notices.length, text, container); }, 5000);
        }
    }
    function stopHomeReadyRetry(reset) {
        window.clearTimeout(homeReadyRetryTimer);
        homeReadyRetryTimer = 0;
        if (reset) {
            homeReadyRetryStartedAt = null;
            homeReadyRetryDelay = 180;
        }
    }
    function scheduleHomeReadyRetry() {
        if (stopped || document.hidden || homeReadyRetryTimer)
            return;
        var now = Date.now();
        if (homeReadyRetryStartedAt === null)
            homeReadyRetryStartedAt = now;
        var remaining = HOME_READY_RETRY_WINDOW_MS - (now - homeReadyRetryStartedAt);
        if (remaining <= 0)
            return;
        var delay = Math.min(homeReadyRetryDelay, remaining);
        homeReadyRetryDelay = Math.min(homeReadyRetryDelay * 2, 2000);
        homeReadyRetryTimer = window.setTimeout(function () {
            homeReadyRetryTimer = 0;
            scheduleApply();
        }, delay);
    }
    function stopCarouselTimers() {
        window.clearInterval(bannerTimer);
        window.clearInterval(noticeTimer);
        bannerTimer = noticeTimer = 0;
    }
    function apply() {
        if (stopped || applying)
            return;
        var site = readSite();
        if (!site || !site.content)
            return;
        try {
            applyPageIdentity(site);
        }
        catch (_) { }
        try {
            applyLogo(site);
        }
        catch (_) { }
        try {
            applyFavicon(site);
        }
        catch (_) { }
        try {
            normalizeHomeShell();
        }
        catch (_) { }
        try {
            syncPrimaryNavigationLayout();
        }
        catch (_) { }
        try {
            activateSectionFromUrl();
        }
        catch (_) { }
        if (!homeReady()) {
            scheduleHomeReadyRetry();
            return;
        }
        stopHomeReadyRetry(true);
        applying = true;
        try {
            publishSite(site);
            trackVisit(site);
            document.documentElement.dataset.siteId = site.id;
            try {
                applyBanners(site);
            }
            catch (_) { }
            try {
                applyAnnouncements(site);
            }
            catch (_) { }
            var platforms = platformsForSite(site);
            try {
                applyPlatformLogoCarousel(site, platforms);
            }
            catch (_) {
                destroyPlatformLogoCarousel();
            }
            try {
                applyPlatforms(site, platforms);
            }
            catch (_) { }
        }
        finally {
            applying = false;
        }
    }
    function scheduleApply() {
        if (stopped || scheduleApply.pending)
            return;
        scheduleApply.pending = true;
        scheduleApply.frame = window.requestAnimationFrame(function () {
            scheduleApply.pending = false;
            scheduleApply.frame = 0;
            apply();
        });
    }
    function scheduleSectionApplyRetries() {
        sectionApplyTimers.forEach(function (timer) { window.clearTimeout(timer); });
        sectionApplyTimers = [0, 90, 260, 700].map(function (delay) {
            return window.setTimeout(scheduleApply, delay);
        });
    }
    function mutationNeedsApply(records) {
        var selector = '.category-buttons, #cardsScroll, .carousel, .marquee-wrap';
        return records.some(function (record) {
            var target = record.target;
            if (target && target.nodeType === 1 && (target.matches(selector) || target.closest(selector)))
                return true;
            return Array.from(record.addedNodes || []).concat(Array.from(record.removedNodes || [])).some(function (node) {
                return node && node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector));
            });
        });
    }
    function syncBannerDotAccessibility() {
        document.querySelectorAll('.carousel .dots button').forEach(function (dot, index) {
            dot.type = 'button';
            if (!dot.getAttribute('aria-label'))
                dot.setAttribute('aria-label', '查看第 ' + (index + 1) + ' 张轮播图');
            dot.setAttribute('aria-current', dot.classList.contains('active') ? 'true' : 'false');
        });
    }
    function handlePageShow(event) {
        stopped = false;
        resumeDeferredImages();
        stopHomeReadyRetry(true);
        scheduleApply();
        observer?.observe(document.body, { childList: true, subtree: true });
        void loadServerSite(Boolean(event.persisted));
        scheduleConfigPoll(configPollDelay);
    }
    function handleVisibilityChange() {
        if (document.hidden) {
            stopHomeReadyRetry(true);
            stopCarouselTimers();
            return;
        }
        if (!document.hidden && !stopped) {
            void loadServerSite(false);
            scheduleConfigPoll(configPollDelay);
            scheduleApply();
        }
    }
    function handlePageHide(event) {
        stopped = true;
        noticeResizeObserver?.disconnect();
        noticeViewport = null;
        deferredImageObserver?.disconnect();
        window.cancelAnimationFrame(scheduleApply.frame || 0);
        scheduleApply.frame = 0;
        scheduleApply.pending = false;
        stopHomeReadyRetry(true);
        destroyPlatformLogoCarousel();
        stopCarouselTimers();
        window.clearTimeout(configPollTimer);
        sectionApplyTimers.forEach(function (timer) { window.clearTimeout(timer); });
        sectionApplyTimers = [];
        configController?.abort();
        if (event.persisted)
            return;
        observer?.disconnect();
    }
    loadServerSite(false);
    scheduleConfigPoll(configPollDelay);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('storage', function (event) { if (event.key === 'ng-site-config-updated')
        void loadServerSite(true); });
    observer = new MutationObserver(function (records) {
        syncBannerDotAccessibility();
        if (mutationNeedsApply(records))
            scheduleApply();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    syncBannerDotAccessibility();
    window.addEventListener('ng-control-data-change', scheduleApply);
    function refreshBannerAppearance() {
        if (stopped)
            return;
        if (readSite())
            preloadLeadBanner(readSite());
        scheduleApply();
    }
    window.addEventListener('ng-theme-change', refreshBannerAppearance);
    window.addEventListener('ng-ui-skin-change', refreshBannerAppearance);
    function syncPublicSection(section) {
        if (section !== 'home' && !Object.prototype.hasOwnProperty.call(sectionLabels, section))
            return;
        var previousSection = currentSection();
        var url = new URL(location.href);
        if (section === 'home')
            url.searchParams.delete('section');
        else
            url.searchParams.set('section', section);
        history.replaceState(null, '', url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + url.hash);
        if (serverSite && section !== previousSection)
            trackEvent('pageview', '');
        if (serverSite)
            applyPageIdentity(serverSite);
        scheduleSectionApplyRetries();
    }
    window.addEventListener('ng-section-change', function (event) {
        syncPublicSection(String(event.detail && event.detail.section || 'home'));
    });
    document.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('.category-button');
        if (!button)
            return;
        var text = button.textContent.trim();
        var section = Object.keys(sectionLabels).find(function (key) { return text.indexOf(sectionLabels[key]) !== -1; }) || 'home';
        syncPublicSection(section);
    }, true);
    window.NGTrackEvent = trackEvent;
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', scheduleApply);
    else
        scheduleApply();
})();
