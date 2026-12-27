(() => {
    'use strict';
    if (window.__NG_MEMBER_TRACK__)
        return;
    window.__NG_MEMBER_TRACK__ = true;
    let reported = {};
    function dayKey() {
        const shifted = new Date(Date.now() + 8 * 3600 * 1000);
        return shifted.toISOString().slice(0, 10);
    }
    function report(kind, refId) {
        if (!window.NGMember || !window.NGMember.getToken())
            return;
        const key = kind + ':' + refId;
        if (reported[key])
            return;
        reported[key] = true;
        window.NGMember.api('/member/activity', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + window.NGMember.getToken() },
            body: JSON.stringify({ kind, refId }),
        }).catch(() => { delete reported[key]; });
    }
    function trackPageview() {
        const path = location.pathname.replace(/\/$/, '') || '/';
        report('pageview', 'page:' + dayKey() + ':' + path);
    }
    function trackPlatformClicks() {
        document.addEventListener('click', (event) => {
            const card = event.target.closest?.('a[href], .card, [data-platform-id]');
            if (!card)
                return;
            const id = card.dataset?.platformId || card.getAttribute('data-site-id') || '';
            if (id)
                report('platform_click', 'click:' + String(id).slice(0, 60));
        }, true);
    }
    function trackTrial() {
    }
    window.addEventListener('ng-member-change', (event) => {
        if (event.detail) {
            reported = {};
            trackPageview();
        }
    });
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { trackPageview(); trackPlatformClicks(); trackTrial(); }, { once: true });
    }
    else {
        trackPageview();
        trackPlatformClicks();
        trackTrial();
    }
})();
