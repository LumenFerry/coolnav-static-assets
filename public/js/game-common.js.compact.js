(() => {
    'use strict';
    const API_BASE = String(window.__NAV_CONFIG__?.API_BASE_URL || '/api').replace(/\/+$/, '');
    let verification = null;
    async function fetchJson(path, timeoutMs = 20000) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(`${API_BASE}${path}`, {
                cache: 'no-store',
                credentials: 'same-origin',
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            });
            if (!response.ok)
                throw new Error(`HTTP ${response.status}`);
            return await response.json();
        }
        finally {
            window.clearTimeout(timeout);
        }
    }
    async function verifySite() {
        if (!verification) {
            const shared = window.NGAppShell?.getSite;
            verification = (shared ? shared() : fetchJson('/public/site-config')).then((payload) => {
                const site = payload?.site || payload?.data || payload;
                if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(String(site?.id || '').trim()) || (site.status && site.status !== 'RUNNING')) {
                    throw new Error('当前导航站暂未开放试玩，请稍后重试。');
                }
                if (window.__NG_SITE_CONFIG__ !== site) {
                    window.__NG_SITE_CONFIG__ = site;
                    window.dispatchEvent(new CustomEvent('ng-site-config-applied', { detail: { site } }));
                }
                return site;
            }).catch((error) => {
                verification = null;
                throw error;
            });
        }
        return verification;
    }
    function random() {
        if (window.crypto?.getRandomValues) {
            const values = new Uint32Array(1);
            window.crypto.getRandomValues(values);
            return values[0] / 4294967296;
        }
        return Math.random();
    }
    function randomInt(min, max) {
        return Math.floor(random() * (max - min + 1)) + min;
    }
    const numberFormats = new Map();
    function format(value, digits = 2) {
        let formatter = numberFormats.get(digits);
        if (!formatter) {
            formatter = new Intl.NumberFormat('zh-CN', {
                minimumFractionDigits: digits,
                maximumFractionDigits: digits,
            });
            if (Number.isInteger(digits) && digits >= 0 && digits <= 20) {
                if (numberFormats.size >= 8)
                    numberFormats.delete(numberFormats.keys().next().value);
                numberFormats.set(digits, formatter);
            }
        }
        return formatter.format(Number(value) || 0);
    }
    function clampPercent(value, fallback = 0) {
        const numeric = Number(value);
        if (!Number.isFinite(numeric))
            return Math.min(100, Math.max(0, Number(fallback) || 0));
        return Math.min(100, Math.max(0, numeric));
    }
    function load(key, fallback) {
        try {
            const parsed = JSON.parse(localStorage.getItem(key) || 'null');
            return parsed && typeof parsed === 'object' ? parsed : JSON.parse(JSON.stringify(fallback));
        }
        catch {
            return JSON.parse(JSON.stringify(fallback));
        }
    }
    function save(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        }
        catch {
            return false;
        }
    }
    function showAccessError(host, message) {
        if (!host)
            return;
        host.hidden = false;
        host.classList.add('is-error');
        const title = document.createElement('strong');
        const detail = document.createElement('span');
        const back = document.createElement('a');
        title.textContent = '暂时无法打开游戏';
        detail.textContent = String(message || '站点验证失败，请稍后重试。');
        back.href = '/home/';
        back.textContent = '返回导航站';
        host.replaceChildren(title, detail, back);
    }
    window.NGGame = Object.freeze({
        verifySite,
        verifyN999: verifySite,
        fetchJson,
        random,
        randomInt,
        format,
        clampPercent,
        load,
        save,
        showAccessError,
    });
})();
