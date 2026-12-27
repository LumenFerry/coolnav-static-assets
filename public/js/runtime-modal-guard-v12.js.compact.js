(() => {
    'use strict';
    const supersededSelectors = [
        '.popup-overlay',
        '.collector-detail-overlay',
        '.ng-home-popup',
        '.ngpv4-overlay',
        '.ngpl4-overlay',
        '.ngpl5-overlay',
        '.ngv10p-overlay',
        '.ngv10-popup',
        '.ng-announcement-v7',
        '.ng-announcement-v8',
        '.ng-announcement-v9',
    ];
    const supersededSelector = supersededSelectors.join(',');
    window.__NG_RUNTIME_MODAL_GUARD_V12__ = true;
    const suppression = document.createElement('style');
    suppression.id = 'ng-superseded-popup-suppression-v12';
    suppression.textContent = `${supersededSelector}{display:none!important;visibility:hidden!important;pointer-events:none!important}`;
    document.head.appendChild(suppression);
    window.__NG_UI_RUNTIME_VERSION__ = '12';
    function releaseMedia(root) {
        root.querySelectorAll?.('video, audio').forEach((media) => {
            try {
                media.pause();
            }
            catch (_) { }
            try {
                media.removeAttribute('src');
                media.querySelectorAll('source').forEach((source) => source.remove());
                media.load();
            }
            catch (_) { }
        });
    }
    function removeLegacyPopups() {
        document.querySelectorAll(supersededSelector).forEach((popup) => {
            releaseMedia(popup);
            popup.remove();
        });
        document.body?.classList.remove('collector-detail-open', 'ng-home-popup-open', 'ngpl5-open', 'ngpv4-open', 'ngv10p-open', 'ngv10-popup-open', 'ng-announcement-v9-open');
    }
    function removeLegacyWithin(node) {
        if (!(node instanceof HTMLElement))
            return false;
        const popups = [];
        if (node.matches(supersededSelector))
            popups.push(node);
        node.querySelectorAll(supersededSelector).forEach((popup) => popups.push(popup));
        popups.forEach((popup) => {
            releaseMedia(popup);
            popup.remove();
        });
        return popups.length > 0;
    }
    function collectorType(button) {
        if (!(button instanceof HTMLElement))
            return '';
        const declared = String(button.dataset.collectorType || '').trim();
        if (declared === 'movies' || declared === 'adult')
            return declared;
        const label = String(button.textContent || '').replace(/\s+/g, '');
        if (label.includes('在线影院'))
            return 'movies';
        if (label.includes('深夜福利'))
            return 'adult';
        return '';
    }
    function announcementTarget(trigger) {
        const raw = String(trigger.querySelector('.marquee')?.dataset.noticeUrl || '').trim();
        if (!raw)
            return '';
        try {
            const url = new URL(raw);
            return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
        }
        catch (_) {
            return '';
        }
    }
    document.addEventListener('click', (event) => {
        const categoryButton = event.target.closest?.('.category-button');
        const type = collectorType(categoryButton);
        if (type) {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            removeLegacyPopups();
            window.dispatchEvent(new CustomEvent('ng-open-catalog-v12', { detail: { type } }));
            return;
        }
        const trigger = event.target.closest?.('.marquee-wrap');
        if (!trigger)
            return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        removeLegacyPopups();
        const announcementUrl = announcementTarget(trigger);
        if (announcementUrl) {
            window.open(announcementUrl, '_blank', 'noopener,noreferrer');
            return;
        }
        window.__NG_HOME_POPUP_REQUESTED__ = true;
        window.dispatchEvent(new CustomEvent('ng-open-home-popup'));
    }, true);
    function start() {
        if (!document.body)
            return;
        removeLegacyPopups();
        document.addEventListener('play', (event) => {
            const active = event.target;
            if (!(active instanceof HTMLMediaElement))
                return;
            document.querySelectorAll('audio,video').forEach((media) => {
                if (media === active)
                    return;
                if (media.id === 'musicAudio') {
                    try {
                        media.pause();
                    }
                    catch (_) { }
                    return;
                }
                try {
                    media.pause();
                    media.muted = true;
                }
                catch (_) { }
                if (media.tagName === 'AUDIO' || media.closest('.popup-overlay,.collector-detail-overlay,.ng-home-popup,.ngpv4-overlay,.ngpl4-overlay,.ngpl5-overlay,.ngv10p-overlay')) {
                    try {
                        media.removeAttribute('src');
                        media.querySelectorAll('source').forEach((source) => source.remove());
                        media.load();
                    }
                    catch (_) { }
                }
            });
        }, true);
        const observer = new MutationObserver((records) => {
            let removed = false;
            records.forEach((record) => {
                record.addedNodes.forEach((node) => {
                    if (removeLegacyWithin(node))
                        removed = true;
                });
            });
            if (!removed)
                return;
            document.body.classList.remove('collector-detail-open', 'ng-home-popup-open', 'ngpl5-open', 'ngpv4-open', 'ngv10p-open', 'ngv10-popup-open', 'ng-announcement-v9-open');
            queueMicrotask(removeLegacyPopups);
        });
        observer.observe(document.body, { childList: true, subtree: true });
        window.addEventListener('pagehide', () => observer.disconnect());
        window.addEventListener('pageshow', (event) => {
            if (!event.persisted)
                return;
            removeLegacyPopups();
            observer.observe(document.body, { childList: true, subtree: true });
        });
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', start, { once: true });
    else
        start();
})();
