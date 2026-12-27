(function () {
    'use strict';
    var DEFAULT_RECOMMENDATION_KEYWORDS = ['NG体育', '亿万', '赏金', '多多', '旺财', '新时代', '戴高乐', '西海岸', '问鼎', '巅峰', '凯旋', '无限', 'NG', 'C7', 'TOP1体育', '超凡', '星耀', '君临', '汇赢', '领航', '龙腾', '聚鑫汇', '鼎天', '28圈', '壹号', '征途', '非凡', '胜天', '豪门', '逐梦', '梦想', '先锋', '纵横'];
    var DEFAULT_RECOMMENDATION_BLOCKED_KEYWORDS = ['传奇', '傳奇', 'chuanqi'];
    var memory = emptyState();
    var saveChain = Promise.resolve();
    var saveRevision = 0;
    var acknowledgedContentRevisions = Object.create(null);
    var masterSiteRequests = Object.create(null);
    var masterBootstrapRequest = null;
    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }
    function platformBadgePriority(platform) {
        var color = String(platform && platform.tagColor || '').trim();
        if (color === 'hot' || color === 'popularity')
            return 0;
        if (color === 'premium')
            return 1;
        if (color === 'verified')
            return 2;
        return 3;
    }
    function emptyState() {
        return {
            version: 2,
            master: {
                name: '南宫集团站群总控',
                primaryDomain: '',
                autoRoute: true,
                alerts: true,
                account: { username: '', displayName: '超级管理员' },
                bt: { panelUrl: '', apiKey: '', apiAllowlist: '', rootBase: '', panelVersion: '', status: 'UNCONFIGURED' },
                recommendationKeywords: DEFAULT_RECOMMENDATION_KEYWORDS.slice(),
                recommendationBlockedKeywords: DEFAULT_RECOMMENDATION_BLOCKED_KEYWORDS.slice(),
            },
            sites: [],
            tenants: [],
            botBindings: {
                customerService: { people: null, sites: null },
                data: { people: null, sites: null },
                generatedAt: null,
            },
            activities: [],
        };
    }
    function comparePlatforms(a, b) {
        return Number(b.pinned === true) - Number(a.pinned === true)
            || (a.pinned === true ? 0 : platformBadgePriority(a) - platformBadgePriority(b))
            || Number(a.sort || 0) - Number(b.sort || 0);
    }
    function separateScrollingAnnouncement(site) {
        var raw = site.content && typeof site.content.announcement === 'string' ? site.content.announcement.replace(/\0/g, '').trim().slice(0, 5000) : '';
        var comparable = function (text) { return typeof text === 'string' ? text.replace(/\\r\\n|\\n|\r\n?|[\u2028\u2029]/g, '\n').replace(/\s+/g, ' ').trim() : ''; };
        return raw && (Array.isArray(site.announcements) ? site.announcements : []).some(function (notice) {
            return notice && [notice.content, notice.title].some(function (text) { return comparable(text) && comparable(text) === comparable(raw); });
        }) ? '' : raw;
    }
    function ensureSiteFeatures(site, index) {
        site = site || {};
        var suffix = site.id || String(index + 1);
        site.content = site.content || {};
        if (!Array.isArray(site.announcements))
            site.announcements = [];
        site.content.announcement = separateScrollingAnnouncement(site);
        site.announcements = site.announcements.map(function (notice, noticeIndex) {
            return Object.assign({ id: 'notice-' + suffix + '-' + (noticeIndex + 1), title: '官方公告', content: '', url: '', publishedAt: '', placement: 'home', enabled: true, sort: noticeIndex + 1 }, notice || {});
        });
        site.shortName = site.shortName || site.name || '网站';
        site.status = site.status || 'RUNNING';
        site.plan = site.plan || '旗舰版';
        var themeAliases = { '曜石蓝': '星空宇宙', '鎏金黑': '星空宇宙', '深海青': '数字未来', '博彩电玩风': '电玩娱乐', '电竞科技风': '电竞竞技', '赛博朋克风': '电竞竞技', '高端商务风': '曜金旗舰', '极简风': '原始 UI', '未来网格': '电竞竞技', '梦幻光影': '曜金旗舰' };
        site.theme = themeAliases[site.theme] || site.theme || '原始 UI';
        site.appearance = Object.assign({
            defaultTheme: ({ '原始 UI': 'original', '星空宇宙': 'cosmic', '极光幻境': 'aurora', '极光流体': 'aurora', '数字未来': 'particles', '科技粒子': 'particles', '电竞竞技': 'esports', '电玩娱乐': 'arcade', '曜金旗舰': 'gold', '松语鎏金': 'botanical', '青瓷雅韵': 'porcelain', '水墨竹影': 'ink', '月白流光': 'pearl', '深海蓝调': 'ocean' })[site.theme] || 'original',
            enabledThemes: ['original', 'cosmic', 'aurora', 'particles', 'esports', 'arcade', 'gold', 'botanical', 'porcelain', 'ink', 'pearl', 'ocean'],
            defaultMode: 'light',
            motionLevel: 'standard',
            allowUserTheme: false,
            allowUserMotion: false,
        }, site.appearance || {});
        site.appearance.allowUserTheme = false;
        site.appearance.allowUserMotion = false;
        if (!Array.isArray(site.appearance.enabledThemes))
            site.appearance.enabledThemes = ['original', 'cosmic', 'aurora', 'particles', 'esports', 'arcade', 'gold', 'botanical', 'porcelain', 'ink', 'pearl', 'ocean'];
        site.appearance.defaultTheme = ({ grid: 'esports', dream: 'gold' })[site.appearance.defaultTheme] || site.appearance.defaultTheme;
        var hadCompleteLegacyThemes = site.appearance.enabledThemes.indexOf('grid') >= 0 && site.appearance.enabledThemes.indexOf('dream') >= 0;
        site.appearance.enabledThemes = site.appearance.enabledThemes.map(function (key) { return ({ grid: 'esports', dream: 'gold' })[key] || key; });
        if (hadCompleteLegacyThemes && site.appearance.enabledThemes.indexOf('arcade') < 0)
            site.appearance.enabledThemes.push('arcade');
        site.mainDomain = site.mainDomain || '';
        site.createdAt = site.createdAt || new Date().toISOString().slice(0, 10);
        site.stats = Object.assign({ today: 0, yesterday: 0, month: 0, users: 0, bounce: 0, duration: '00:00', online: 0 }, site.stats || {});
        site.sources = Array.isArray(site.sources) ? site.sources : [];
        site.trend = Array.isArray(site.trend) ? site.trend : Array(14).fill(0);
        site.collectors = Array.isArray(site.collectors) ? site.collectors : [];
        if (!site.brandLogo)
            site.brandLogo = { light: '', dark: '', favicon: '/static/home/img/default-favicon.svg' };
        if (!site.brandLogo.favicon)
            site.brandLogo.favicon = '/static/home/img/default-favicon.svg';
        if (!Array.isArray(site.banners))
            site.banners = [];
        site.banners = site.banners.map(function (banner) {
            banner = Object.assign({}, banner || {});
            delete banner.url;
            return banner;
        });
        site.homePopup = Object.assign({
            id: 'home-popup-' + suffix,
            enabled: false,
            title: '',
            content: '',
            image: '',
            titleColor: '#17233a',
            textColor: '#5f6f87',
            frequency: 'session',
            closeOnBackdrop: true,
        }, site.homePopup || {});
        delete site.homePopup.url;
        delete site.homePopup.buttonText;
        if (!Array.isArray(site.recommendedPlatforms))
            site.recommendedPlatforms = [];
        site.recommendedPlatforms = site.recommendedPlatforms.map(function (platform) {
            platform = Object.assign({}, platform || {});
            var tag = String(platform.tag || '').trim();
            if (!tag) {
                platform.tag = '';
                platform.tagColor = '';
            }
            else if (/官方|认证/.test(tag) || platform.tagColor === 'verified') {
                platform.tag = '官方';
                platform.tagColor = 'verified';
            }
            else if (/热门|人气|热荐|热榜/.test(tag) || platform.tagColor === 'hot' || platform.tagColor === 'popularity') {
                platform.tag = '热门';
                platform.tagColor = 'hot';
            }
            else {
                platform.tag = '推荐';
                platform.tagColor = 'premium';
            }
            platform.displayStyle = 'standard';
            return platform;
        }).sort(comparePlatforms);
        if (!Array.isArray(site.services)) {
            site.services = site.service && (site.service.name || site.service.contact)
                ? [Object.assign({ id: 'service-' + suffix + '-legacy', enabled: true, sort: 1 }, site.service)]
                : [];
        }
        site.services = site.services.map(function (service, serviceIndex) {
            return Object.assign({
                id: 'service-' + suffix + '-' + (serviceIndex + 1),
                name: '在线客服',
                subtitle: '',
                contact: '',
                link: '',
                copyText: '',
                logo: '/reference-assets/ng50-service.webp',
                onlineStatus: 'online',
                activeFrom: '',
                activeTo: '',
                isDefault: serviceIndex === 0,
                enabled: true,
                sort: serviceIndex + 1,
            }, service || {});
        });
        site.serviceSettings = Object.assign({ mode: 'sequence' }, site.serviceSettings || {});
        site.activitySettings = Object.assign({
            enabled: false,
            title: '活动大厅',
            subtitle: '提交会员账号参与活动，审核结果将在这里通知',
        }, site.activitySettings || {});
        if (!Array.isArray(site.activities))
            site.activities = [];
        site.activities = site.activities.map(function (activity, activityIndex) {
            return Object.assign({
                id: 'activity-' + suffix + '-' + (activityIndex + 1),
                title: '',
                subtitle: '',
                description: '',
                rules: '',
                rewardText: '',
                startAt: '',
                endAt: '',
                enabled: true,
                sort: activityIndex + 1,
            }, activity || {});
        });
        delete site.seo;
        if (!site.mainDomainDeployment)
            site.mainDomainDeployment = { status: 'DEPLOYED', pageType: 'LINE_CHECK', rootPath: '', updatedAt: '' };
        if (!Array.isArray(site.lineDomains) || !site.lineDomains.length) {
            site.lineDomains = site.mainDomain ? [{ domain: site.mainDomain, primary: true, https: false, latency: 0, deployStatus: site.mainDomainDeployment.status }] : [];
        }
        if (!Array.isArray(site.lines))
            site.lines = [];
        site.lines.forEach(function (line) {
            if (!line.pageType || line.pageType === 'REDIRECT')
                line.pageType = 'NAVIGATION';
            if (!line.targetUrl)
                line.targetUrl = '/home/?site=' + encodeURIComponent(site.id || '');
            if (!line.deployStatus)
                line.deployStatus = 'DEPLOYED';
            if (!line.rootPath)
                line.rootPath = '';
        });
        return site;
    }
    function ensureSiteSummary(site) {
        site.stats = site.stats || {};
        site.sources = Array.isArray(site.sources) ? site.sources : [];
        site.trend = Array.isArray(site.trend) ? site.trend : [];
        site.lines = Array.isArray(site.lines) ? site.lines : [];
        site.lineDomains = Array.isArray(site.lineDomains) ? site.lineDomains : [];
        site.mainDomainDeployment = site.mainDomainDeployment || { status: 'PENDING' };
        return site;
    }
    function normalize(state) {
        state = state && typeof state === 'object' ? state : emptyState();
        state.version = 2;
        state.master = Object.assign(emptyState().master, state.master || {});
        state.master.account = Object.assign({ username: '', displayName: '超级管理员' }, state.master.account || {});
        state.master.bt = Object.assign(emptyState().master.bt, state.master.bt || {});
        state.master.recommendationKeywords = (Array.isArray(state.master.recommendationKeywords) ? state.master.recommendationKeywords : DEFAULT_RECOMMENDATION_KEYWORDS).map(function (item) { return String(item || '').trim().slice(0, 40); }).filter(function (item, index, rows) { return item && rows.findIndex(function (row) { return row.toLowerCase() === item.toLowerCase(); }) === index; }).slice(0, 200);
        state.master.recommendationBlockedKeywords = (Array.isArray(state.master.recommendationBlockedKeywords) ? state.master.recommendationBlockedKeywords : DEFAULT_RECOMMENDATION_BLOCKED_KEYWORDS).map(function (item) { return String(item || '').trim().slice(0, 40); }).filter(function (item, index, rows) { return item && rows.findIndex(function (row) { return row.toLowerCase() === item.toLowerCase(); }) === index; }).slice(0, 200);
        state.sites = Array.isArray(state.sites) ? state.sites.map(function (site, index) { return site && site.contentDeferred === true ? ensureSiteSummary(site) : ensureSiteFeatures(site, index); }) : [];
        state.tenants = Array.isArray(state.tenants) ? state.tenants : [];
        state.botBindings = Object.assign({}, emptyState().botBindings, state.botBindings || {});
        state.botBindings.customerService = Object.assign({}, emptyState().botBindings.customerService, state.botBindings.customerService || {});
        state.botBindings.data = Object.assign({}, emptyState().botBindings.data, state.botBindings.data || {});
        state.activities = Array.isArray(state.activities) ? state.activities : [];
        return state;
    }
    function load() {
        return memory;
    }
    function waitForBootstrapRetry(delay) {
        return new Promise(function (resolve) { window.setTimeout(resolve, delay); });
    }
    async function retryTransientBootstrap(request) {
        var lastError;
        for (var attempt = 0; attempt < 4; attempt += 1) {
            try {
                return await request();
            }
            catch (error) {
                lastError = error;
                var status = Number(error && error.status) || 0;
                if ((status && status < 500) || error && (error.noAutomaticRetry || error.name === 'AbortError') || attempt === 3)
                    throw error;
                await waitForBootstrapRetry(300 * Math.pow(2, attempt));
            }
        }
        throw lastError;
    }
    async function bootstrapMaster() {
        if (!window.NGControlAuth || !window.NGControlAuth.masterSession()) {
            var missing = new Error('请重新登录总控后台');
            missing.status = 401;
            missing.code = 'AUTH_REQUIRED';
            throw missing;
        }
        var identity = window.NGControlAuth.masterSession().token;
        if (masterBootstrapRequest && masterBootstrapRequest.identity === identity)
            return masterBootstrapRequest.promise;
        var entry = { identity: identity };
        entry.promise = retryTransientBootstrap(async function () {
            try {
                return await window.NGControlAuth.request('master', '/api/admin/control-state/bootstrap', { timeoutMs: 30000 });
            }
            catch (error) {
                if (Number(error && error.status) !== 404)
                    throw error;
                return window.NGControlAuth.request('master', '/api/admin/control-state', { timeoutMs: 60000 });
            }
        }).then(function (response) {
            var current = window.NGControlAuth.masterSession();
            if (!current || current.token !== identity)
                throw new Error('登录状态已变化，请重新打开后台');
            memory = normalize(response);
            acknowledgedContentRevisions = Object.create(null);
            masterSiteRequests = Object.create(null);
            return memory;
        }).finally(function () { if (masterBootstrapRequest === entry)
            masterBootstrapRequest = null; });
        masterBootstrapRequest = entry;
        return entry.promise;
    }
    function loadMasterSite(siteId) {
        var site = getSite(memory, siteId);
        if (!site)
            return Promise.reject(new Error('网站不存在，请刷新后重试'));
        if (site.contentDeferred !== true)
            return Promise.resolve(site);
        var session = window.NGControlAuth && window.NGControlAuth.masterSession();
        if (!session)
            return Promise.reject(new Error('请重新登录总控后台'));
        var identity = session.token, stateAtStart = memory;
        var existing = masterSiteRequests[siteId];
        if (existing && existing.identity === identity && existing.state === stateAtStart)
            return existing.promise;
        var entry = { identity: identity, state: stateAtStart };
        entry.promise = window.NGControlAuth.request('master', '/api/admin/control-state/sites/' + encodeURIComponent(siteId) + '/content', { timeoutMs: 30000 }).then(function (response) {
            var current = window.NGControlAuth.masterSession();
            if (!current || current.token !== identity || memory !== stateAtStart)
                throw new Error('当前页面或登录状态已变化，请重新打开');
            if (!response || response.id !== siteId || !response.contentRevision || !response.content || typeof response.content !== 'object' || Array.isArray(response.content))
                throw new Error('站点详情返回异常，未打开编辑表单');
            var content = clone(response.content);
            ['id', 'name', 'status', 'theme', 'mainDomain', 'createdAt', 'contentRevision', 'contentDeferred', 'lineDomains', 'lines', 'stats', 'sources', 'trend', 'analytics', 'template', 'recentDeployments'].forEach(function (key) { delete content[key]; });
            Object.assign(site, content, { name: response.name, theme: response.theme, contentRevision: response.contentRevision, contentDeferred: false });
            ensureSiteFeatures(site, memory.sites.indexOf(site));
            return site;
        }).finally(function () { if (masterSiteRequests[siteId] === entry)
            delete masterSiteRequests[siteId]; });
        masterSiteRequests[siteId] = entry;
        return entry.promise;
    }
    async function bootstrapTenant(options) {
        if (!window.NGControlAuth || !window.NGControlAuth.rawTenantSession()) {
            var missing = new Error('请重新登录独立子后台');
            missing.status = 401;
            missing.code = 'AUTH_REQUIRED';
            throw missing;
        }
        var initialSession = window.NGControlAuth.rawTenantSession();
        var responses = await retryTransientBootstrap(function () {
            return Promise.all([
                window.NGControlAuth.request('tenant', '/api/site-admin/content'),
                options && options.deferPanels ? Promise.resolve({}) : window.NGControlAuth.request('tenant', '/api/site-admin/stats', { timeoutMs: 30000 }),
                options && options.deferPanels ? Promise.resolve([]) : window.NGControlAuth.request('tenant', '/api/site-admin/link-health').catch(function () { return []; }),
                options && options.deferPanels ? Promise.resolve({}) : window.NGControlAuth.request('tenant', '/api/site-admin/telegram-notifications').catch(function () { return { bound: false, botAvailable: false, scope: 'CURRENT_SITE_ONLY' }; }),
            ]);
        });
        var content = responses[0];
        var analytics = responses[1];
        var linkHealth = Array.isArray(responses[2]) ? responses[2] : [];
        var notifications = responses[3] && typeof responses[3] === 'object' ? responses[3] : { bound: false, botAvailable: false, scope: 'CURRENT_SITE_ONLY' };
        var session = window.NGControlAuth.rawTenantSession();
        if (!session || session.token !== initialSession.token) {
            var changed = new Error('登录账号已变化，请刷新后重试');
            changed.status = 409;
            changed.code = 'SESSION_CHANGED';
            changed.noAutomaticRetry = true;
            throw changed;
        }
        var site = ensureSiteFeatures(Object.assign({}, content.content || {}, {
            id: content.code,
            name: content.name,
            mainDomain: content.mainDomain || '',
            navigationUrl: content.navigationUrl || '',
            theme: content.theme,
            contentRevision: content.contentRevision || '',
            stats: analytics.stats,
            trend: analytics.trend,
            sources: analytics.sources,
            analytics: analytics,
            linkHealth: linkHealth,
            notifications: notifications,
            recommendationKeywords: Array.isArray(content.recommendationKeywords) ? content.recommendationKeywords.slice() : DEFAULT_RECOMMENDATION_KEYWORDS.slice(),
            recommendationBlockedKeywords: Array.isArray(content.recommendationBlockedKeywords) ? content.recommendationBlockedKeywords.slice() : DEFAULT_RECOMMENDATION_BLOCKED_KEYWORDS.slice(),
        }), 0);
        var tenant = {
            id: session.user.id,
            username: session.user.username,
            password: '********',
            displayName: session.user.displayName || session.user.username,
            siteId: content.code,
            status: 'ACTIVE',
            lastLogin: '当前登录',
            createdAt: '',
        };
        memory = normalize({ version: 2, master: emptyState().master, sites: [site], tenants: [tenant], activities: [] });
        acknowledgedContentRevisions = Object.create(null);
        return memory;
    }
    function siteContent(site) {
        var copy = clone(site);
        delete copy.navigationUrl;
        ['id', 'name', 'status', 'theme', 'mainDomain', 'createdAt', 'contentRevision', 'expectedContentRevision', 'contentDeferred', 'lineDomains', 'lines', 'stats', 'sources', 'trend', 'analytics', 'linkHealth', 'notifications', 'template', 'recentDeployments', 'recommendationKeywords', 'recommendationBlockedKeywords'].forEach(function (key) { delete copy[key]; });
        delete copy.service;
        copy.content = copy.content || {};
        copy.content.announcement = separateScrollingAnnouncement(copy);
        return copy;
    }
    function save(state, options) {
        memory = normalize(state);
        window.dispatchEvent(new CustomEvent('ng-control-data-change', { detail: clone(memory) }));
        var snapshot = clone(memory);
        var scrollingAnnouncementEdit = options && options.scrollingAnnouncementEdit === true;
        var isTenant = location.pathname.indexOf('/site-admin/') === 0;
        var revision = ++saveRevision;
        var auth = window.NGControlAuth;
        var sessionAtSave = isTenant ? auth.rawTenantSession() : auth.masterSession();
        function sessionIdentity(session) {
            return session ? JSON.stringify([session.accessToken || session.token, session.user && session.user.id, session.user && session.user.siteCode]) : '';
        }
        var identity = sessionIdentity(sessionAtSave);
        function assertSameSession() {
            var current = isTenant ? auth.rawTenantSession() : auth.masterSession();
            if (!identity || sessionIdentity(current) !== identity)
                throw new Error('登录账号已变化，请刷新后重新保存');
        }
        function expectedRevision(site) {
            var original = String(site.contentRevision || '');
            var known = acknowledgedContentRevisions[site.id];
            return known && known.identity === identity && known.parents.indexOf(original) >= 0 ? known.current : original;
        }
        function acknowledgeRevision(site, response) {
            if (!response || typeof response.contentRevision !== 'string' || !response.contentRevision)
                return;
            var original = String(site.contentRevision || '');
            var known = acknowledgedContentRevisions[site.id];
            if (!known || known.identity !== identity || known.parents.indexOf(original) < 0)
                known = { identity: identity, parents: [original], current: original };
            if (known.parents.indexOf(response.contentRevision) < 0)
                known.parents.push(response.contentRevision);
            known.current = response.contentRevision;
            acknowledgedContentRevisions[site.id] = known;
            var local = (memory.sites || []).find(function (item) { return item.id === site.id; });
            if (local && known.parents.indexOf(String(local.contentRevision || '')) >= 0)
                local.contentRevision = response.contentRevision;
        }
        var operation = saveChain.catch(function () { }).then(async function () {
            assertSameSession();
            if (isTenant) {
                var site = snapshot.sites.find(function (item) { return item.id === sessionAtSave.user.siteCode; });
                if (!site)
                    throw new Error('所属网站不存在');
                var response = await window.NGControlAuth.request('tenant', '/api/site-admin/content', { method: 'PATCH', body: JSON.stringify({ name: site.name, theme: site.theme, content: siteContent(site), expectedContentRevision: expectedRevision(site), scrollingAnnouncementEdit: scrollingAnnouncementEdit === true }) });
                assertSameSession();
                acknowledgeRevision(site, response);
            }
            else {
                if (snapshot.sites.some(function (site) { return site.contentDeferred === true; }))
                    throw new Error('请使用对应设置的保存按钮；未加载的站点详情不可整站覆盖保存');
                snapshot.sites.forEach(function (site) { site.contentRevision = expectedRevision(site); });
                var saved = await window.NGControlAuth.request('master', '/api/admin/control-state', { method: 'PUT', body: JSON.stringify(snapshot) });
                assertSameSession();
                (saved.sites || []).forEach(function (response) {
                    var source = snapshot.sites.find(function (site) { return site.id === response.id; });
                    if (source)
                        acknowledgeRevision(source, response);
                });
                if (revision === saveRevision) {
                    memory = normalize(saved);
                    window.dispatchEvent(new CustomEvent('ng-control-data-change', { detail: clone(memory) }));
                }
            }
            assertSameSession();
            return memory;
        });
        saveChain = operation;
        return operation.catch(function (error) {
            window.dispatchEvent(new CustomEvent('ng-control-save-error', { detail: { message: error.message || '服务器保存失败' } }));
            throw error;
        });
    }
    function getSite(state, id) {
        return (state.sites || []).find(function (site) { return site.id === id; }) || null;
    }
    function addActivity(state, siteId, type, text) {
        var now = new Date();
        var time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
        state.activities.unshift({ time: time, type: type, text: text, siteId: siteId || '' });
        state.activities = state.activities.slice(0, 100);
    }
    function formatNumber(value) {
        return Number(value || 0).toLocaleString('zh-CN');
    }
    function trafficChange(today, yesterday) {
        today = Number(today);
        yesterday = Number(yesterday);
        if (!Number.isFinite(today) || !Number.isFinite(yesterday) || today < 0 || yesterday < 0)
            return '暂无可比数据';
        if (yesterday === 0)
            return today === 0 ? '今日与昨日均无访问' : '昨日无访问，不计算增幅';
        var percent = Math.round((today - yesterday) / yesterday * 1000) / 10;
        return '较昨日 ' + (percent > 0 ? '+' : '') + percent + '%';
    }
    function tenantPreviewUrl(site, pathname) {
        if (pathname !== '/home/' && pathname !== '/notice/')
            return '';
        try {
            var url = new URL(String(site.navigationUrl || ''));
            if (url.protocol !== 'https:' || url.username || url.password || url.port)
                return '';
            url.pathname = pathname;
            url.search = '?site=' + encodeURIComponent(site.id);
            url.hash = '';
            return url.href;
        }
        catch (_) {
            return '';
        }
    }
    window.NGControlData = {
        tenantPreviewUrl: tenantPreviewUrl,
        load: load,
        save: save,
        seed: emptyState,
        clone: clone,
        getSite: getSite,
        normalize: normalize,
        ensureSiteFeatures: ensureSiteFeatures,
        comparePlatforms: comparePlatforms,
        addActivity: addActivity,
        formatNumber: formatNumber,
        trafficChange: trafficChange,
        bootstrapMaster: bootstrapMaster,
        loadMasterSite: loadMasterSite,
        bootstrapTenant: bootstrapTenant,
        storageKey: 'server-database',
    };
})();
