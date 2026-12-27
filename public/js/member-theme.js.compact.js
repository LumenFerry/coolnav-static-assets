(() => {
    'use strict';
    if (window.__NG_MEMBER_THEME__)
        return;
    window.__NG_MEMBER_THEME__ = true;
    const API = (window.__NAV_CONFIG__ && window.__NAV_CONFIG__.API_BASE_URL) || '/api';
    function apply(site) {
        if (!site)
            return;
        window.__NG_SITE_CONFIG__ = site;
        window.dispatchEvent(new CustomEvent('ng-site-config-applied', { detail: { site } }));
    }
    const cached = window.__NG_SITE_CONFIG__;
    if (cached) {
        apply(cached);
    }
    else {
        const siteCode = (window.__NAV_CONFIG__ && window.__NAV_CONFIG__.LINE_SITE_ID) || 'ng-official';
        fetch(API + '/public/site-config?site=' + encodeURIComponent(siteCode), { headers: { Accept: 'application/json' } })
            .then((response) => (response.ok ? response.json() : null))
            .then((site) => { if (site)
            apply(site); })
            .catch(() => { });
    }
})();
