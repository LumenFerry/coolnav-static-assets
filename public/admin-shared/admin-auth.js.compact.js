(function () {
    'use strict';
    var MASTER_KEY = 'ng-master-auth-v2';
    var TENANT_KEY = 'ng-tenant-auth-v2';
    var pendingLogouts = {};
    var renewal = null;
    var lastInteraction = Date.now();
    var renewalTimer = null;
    var approvalLoader = null;
    var failureSessions = new WeakMap();
    function sessionRequired() {
        var error = new Error('请重新登录当前后台');
        error.code = 'AUTH_REQUIRED';
        error.status = 401;
        return error;
    }
    function shouldReturnToLogin(role, error) {
        var current = role === 'tenant' ? rawTenantSession() : masterSession();
        if (!current)
            return true;
        var code = error && (error.code || error.payload && error.payload.code);
        var terminal = ['AUTH_REQUIRED', 'TOKEN_INVALID', 'SESSION_EXPIRED', 'SESSION_REPLACED', 'SESSION_REVOKED',
            'ACCOUNT_DISABLED', 'CREDENTIALS_CHANGED', 'DEVICE_CONTEXT_CHANGED', 'DEVICE_NOT_REGISTERED', 'DEVICE_REVOKED', 'DEVICE_EXPIRED', 'DEVICE_MISMATCH'];
        if (![401, 403].includes(Number(error && error.status)) || !terminal.includes(code))
            return false;
        var expected = error && typeof error === 'object' ? failureSessions.get(error) : null;
        return !expected || current.token === expected.token || sameLogin(current.token, expected.token);
    }
    function startupErrorMessage(error) {
        if (error && error.code === 'CDN_VERIFICATION_REQUIRED')
            return 'CDN 安全验证暂未完成，登录状态已保留。请刷新页面后重试；提交操作不会自动重发。';
        if (error && error.code === 'SESSION_CHANGED')
            return '当前标签页的登录账号已发生变化，请重新加载；不会清除新账号的登录。';
        if (error && error.code === 'INVALID_API_RESPONSE')
            return '接口返回了非预期内容，可能是网络或安全验证页面。登录状态未清除，请稍候重新加载。';
        if (Number(error && error.status) === 403)
            return '请求被访问策略拒绝，登录状态未清除。请核对当前管理网络和账号权限后重试。';
        return '暂时无法读取后台数据，登录状态未清除。' + String(error && error.message || '请稍候重新加载。').slice(0, 180);
    }
    function deviceApproval(payload, role) {
        if (!payload || payload.deviceApprovalRequired !== true)
            return Promise.resolve(payload);
        if (payload.accessToken || typeof payload.preauthToken !== 'string' || !Number.isFinite(payload.expiresIn)
            || payload.expiresIn < 1 || payload.expiresIn > 300)
            return Promise.reject(new Error('设备审批响应异常'));
        if (!approvalLoader)
            approvalLoader = new Promise(function (resolve, reject) {
                var remaining = 2;
                var timeout = window.setTimeout(function () { reject(new Error('设备审批组件加载超时，请刷新重试')); }, 15000);
                function ready() { if (--remaining === 0) {
                    window.clearTimeout(timeout);
                    window.NGDeviceApproval ? resolve() : reject(new Error('设备审批组件不可用'));
                } }
                var style = document.createElement('link');
                style.rel = 'stylesheet';
                style.href = '/admin-shared/device-approval.css?v=20261022-devices-h099b92664cd0';
                var script = document.createElement('script');
                script.src = '/admin-shared/device-approval.js?v=20261022-devices-hfce4c8b30643';
                script.onload = ready;
                style.onload = ready;
                style.onerror = function () { reject(new Error('设备审批样式加载失败，请刷新重试')); };
                script.onerror = function () { reject(new Error('设备审批组件加载失败，请刷新重试')); };
                document.head.append(style, script);
            }).catch(function (error) { approvalLoader = null; throw error; });
        return approvalLoader.then(function () {
            var prefix = role === 'tenant' ? '/api/site-admin/auth/device/' : '/api/auth/device/';
            return window.NGDeviceApproval.run({ expiresIn: payload.expiresIn, request: function (action, body) {
                    return jsonRequest(prefix + action, { method: 'POST', body: JSON.stringify(body) }, payload.preauthToken);
                } });
        });
    }
    function read(key) {
        try {
            return JSON.parse(sessionStorage.getItem(key) || 'null');
        }
        catch (error) {
            return null;
        }
    }
    function write(key, value) {
        try {
            sessionStorage.setItem(key, JSON.stringify(value));
        }
        catch (error) {
            throw new Error('浏览器存储不可用，请允许本站存储后重新登录');
        }
        watchSessions();
        return value;
    }
    function masterSession() {
        var session = read(MASTER_KEY);
        return session && session.token && ['ADMIN', 'MASTER', 'SUPER_ADMIN'].includes(String(session.user && session.user.role || '')) ? session : null;
    }
    function rawTenantSession() {
        var session = read(TENANT_KEY);
        return session && session.token && session.user && session.user.role === 'SITE_ADMIN' ? session : null;
    }
    function tenantSession(state) {
        var session = rawTenantSession();
        if (!session)
            return null;
        var siteCode = String(session.user.siteCode || '');
        var site = window.NGControlData.getSite(state, siteCode);
        var tenant = (state.tenants || []).find(function (item) { return item.username === session.user.username; });
        return site && tenant ? { tenant: tenant, site: site } : null;
    }
    function isAnnouncementVideoUpload(url, options, multipart) {
        if (!multipart || String(options.method || '').toUpperCase() !== 'POST' || !/^\/api\/(?:site-admin|admin)\/upload\?purpose=announcement-media$/.test(String(url)))
            return false;
        var file = options.body.get('file');
        return !!file && /^video\/(?:mp4|webm)$/i.test(file.type || '') && file.size > 0 && file.size <= 100 * 1024 * 1024;
    }
    async function jsonRequest(url, options, token) {
        options = options || {};
        var multipart = typeof FormData !== 'undefined' && options.body instanceof FormData;
        var headers = Object.assign(multipart ? {} : { 'Content-Type': 'application/json' }, options.headers || {});
        if (token)
            headers.Authorization = 'Bearer ' + token;
        var controller = new AbortController();
        var forwardAbort = function () { controller.abort(); };
        if (options.signal && options.signal.aborted)
            controller.abort();
        if (options.signal)
            options.signal.addEventListener('abort', forwardAbort, { once: true });
        var timeoutLimit = isAnnouncementVideoUpload(url, options, multipart) ? 600000 : 120000;
        var requestedTimeout = Number(options.timeoutMs);
        var timeout = Number.isFinite(requestedTimeout) && requestedTimeout > 0
            ? Math.min(timeoutLimit, Math.max(1000, requestedTimeout)) : (multipart ? 120000 : 15000);
        var fetchOptions = Object.assign({}, options, { headers: headers, cache: 'no-store', signal: controller.signal });
        delete fetchOptions.timeoutMs;
        var timer = window.setTimeout(function () { controller.abort(); }, timeout);
        var response, payload;
        try {
            response = await fetch(url, fetchOptions);
            payload = response.status === 204 ? {} : await response.json().catch(function (error) {
                if (error && error.name === 'AbortError')
                    throw error;
                var invalid = new Error('服务器返回格式异常，请稍后重试');
                invalid.status = response.status;
                invalid.code = 'INVALID_API_RESPONSE';
                invalid.noAutomaticRetry = true;
                throw invalid;
            });
        }
        catch (error) {
            if (error.name === 'AbortError' && !(options.signal && options.signal.aborted))
                throw new Error('请求超时，请检查网络后重试');
            throw error;
        }
        finally {
            window.clearTimeout(timer);
            if (options.signal)
                options.signal.removeEventListener('abort', forwardAbort);
        }
        if (!response.ok) {
            var message = payload && typeof payload === 'object' ? payload.message : '';
            if (Array.isArray(message))
                message = message.filter(function (item) { return typeof item === 'string'; }).join('；');
            var error = new Error(response.status >= 500 ? '服务器暂时不可用，请稍后重试' : (typeof message === 'string' && message ? message : '服务器请求失败'));
            error.status = response.status;
            error.payload = payload;
            throw error;
        }
        return payload;
    }
    async function loginMaster(username, password, captcha, captchaToken, totpCode) {
        var payload = await jsonRequest('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: username, password: password, captcha: captcha, captchaToken: captchaToken, totpCode: totpCode || undefined }) });
        payload = await deviceApproval(payload, 'master');
        if (!validLogin(payload, ['ADMIN', 'MASTER', 'SUPER_ADMIN']))
            throw new Error('登录响应异常，请稍后重试');
        return write(MASTER_KEY, { role: 'MASTER', token: payload.accessToken, user: payload.user, signedInAt: Date.now() });
    }
    async function loginTenant(username, password, captcha, captchaToken) {
        var payload = await jsonRequest('/api/site-admin/auth/login', { method: 'POST', body: JSON.stringify({ username: username, password: password, captcha: captcha, captchaToken: captchaToken }) });
        payload = await deviceApproval(payload, 'tenant');
        if (!validLogin(payload, ['SITE_ADMIN']))
            throw new Error('登录响应异常，请稍后重试');
        return write(TENANT_KEY, { role: 'SITE_ADMIN', token: payload.accessToken, user: payload.user, signedInAt: Date.now() });
    }
    function validLogin(payload, roles) {
        return payload && typeof payload.accessToken === 'string' && payload.accessToken.trim()
            && payload.user && roles.includes(String(payload.user.role || ''));
    }
    async function captcha(role, signal) {
        var url = role === 'tenant' ? '/api/site-admin/auth/captcha' : '/api/auth/captcha';
        var payload = await jsonRequest(url, { signal: signal, timeoutMs: 10000 });
        if (!payload || typeof payload.token !== 'string' || !payload.token.trim()
            || typeof payload.image !== 'string' || payload.image.length > 48000
            || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(payload.image))
            throw new Error('安全验证加载失败，请点击刷新');
        return payload;
    }
    function request(role, url, options) {
        if (role === 'master' && url !== '/api/auth/renew') {
            var expected = masterSession();
            if (!expected)
                return authenticatedRequest(role, url, options);
            return renewMasterIfNeeded().catch(function (error) {
                if (!masterSession())
                    throw error;
            }).then(function () { assertSameSession(role, expected); return authenticatedRequest(role, url, options); });
        }
        return authenticatedRequest(role, url, options);
    }
    function authenticatedRequest(role, url, options) {
        var session = role === 'tenant' ? rawTenantSession() : masterSession();
        if (!session)
            return Promise.reject(sessionRequired());
        return jsonRequest(url, options, session.token).then(function (payload) {
            assertSameSession(role, session);
            return payload;
        }, function (error) {
            assertSameSession(role, session);
            if (error && typeof error === 'object')
                failureSessions.set(error, session);
            throw error;
        });
    }
    function tokenClaims(token) {
        try {
            return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        }
        catch (error) {
            return null;
        }
    }
    function renewMasterIfNeeded() {
        var session = masterSession(), claims = tokenClaims(session?.token || '');
        if (!claims || document.hidden || Date.now() - lastInteraction > 5 * 60 * 1000
            || !Number.isFinite(claims.exp) || claims.exp * 1000 <= Date.now() || claims.exp * 1000 - Date.now() > 5 * 60 * 1000)
            return Promise.resolve();
        if (Number.isFinite(claims.sessionStartedAt) && claims.exp >= claims.sessionStartedAt + 8 * 3600)
            return Promise.resolve();
        if (renewal?.token === session.token)
            return renewal.promise;
        var operation = jsonRequest('/api/auth/renew', { method: 'POST', body: '{}', timeoutMs: 10000 }, session.token)
            .then(function (payload) {
            assertSameSession('master', session, false);
            var next = tokenClaims(payload?.accessToken || '');
            if (!next || next.sub !== claims.sub || next.jti !== claims.jti || next.cnf?.jkt !== claims.cnf?.jkt || next.exp <= claims.exp)
                throw new Error('登录续期响应无效');
            write(MASTER_KEY, Object.assign({}, session, { token: payload.accessToken }));
        }).finally(function () { if (renewal?.token === session.token)
            renewal = null; });
        renewal = { token: session.token, promise: operation };
        return operation;
    }
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (name) {
        document.addEventListener(name, function () { lastInteraction = Date.now(); }, { passive: true });
    });
    function startRenewalTimer() {
        if (renewalTimer)
            return;
        renewalTimer = setInterval(function () { renewMasterIfNeeded().catch(function () { }); }, 30000);
    }
    window.addEventListener('pagehide', function () { clearInterval(renewalTimer); renewalTimer = null; });
    window.addEventListener('pageshow', startRenewalTimer);
    startRenewalTimer();
    function sameLogin(left, right) {
        var a = tokenClaims(left || ''), b = tokenClaims(right || '');
        return !!(a?.jti && a?.sub && a?.cnf?.jkt && a.jti === b?.jti && a.sub === b?.sub
            && a.role === b?.role && a.cnf.jkt === b?.cnf?.jkt);
    }
    function assertSameSession(role, expected, allowRenewal) {
        var current = role === 'tenant' ? rawTenantSession() : masterSession();
        if (!current || (current.token !== expected.token && !(allowRenewal !== false && sameLogin(current.token, expected.token)))) {
            var error = new Error('登录账号已变化，请刷新后重试');
            error.code = 'SESSION_CHANGED';
            error.status = 409;
            error.noAutomaticRetry = true;
            throw error;
        }
    }
    async function upload(role, file, purpose) {
        if (!file)
            throw new Error('请选择上传文件');
        var body = new FormData();
        body.append('file', file, file.name || 'upload');
        var endpoint = role === 'tenant' ? '/api/site-admin/upload' : '/api/admin/upload';
        var url = endpoint + '?purpose=' + encodeURIComponent(purpose || 'general');
        var options = { method: 'POST', body: body };
        if (isAnnouncementVideoUpload(url, options, true))
            options.timeoutMs = 600000;
        var result = await request(role, url, options);
        if (!result || typeof result !== 'object' || !String(result.path || result.url || '').trim())
            throw new Error('上传响应缺少文件地址，请重试');
        return result;
    }
    function logoutMaster() { sessionStorage.removeItem(MASTER_KEY); window.NGAuthTransport?.unwatch('master'); }
    function logoutTenant() { sessionStorage.removeItem(TENANT_KEY); window.NGAuthTransport?.unwatch('tenant'); }
    function watchSessions() {
        window.NGAuthTransport?.watch('master', masterSession()?.token, '/api/auth/session-events');
        window.NGAuthTransport?.watch('tenant', rawTenantSession()?.token, '/api/site-admin/auth/session-events');
    }
    window.addEventListener('ng-session-revoked', function (event) {
        var token = event.detail?.token;
        var terminalForSession = ['SESSION_REPLACED', 'SESSION_REVOKED', 'ACCOUNT_DISABLED', 'CREDENTIALS_CHANGED', 'DEVICE_CONTEXT_CHANGED',
            'DEVICE_NOT_REGISTERED', 'DEVICE_REVOKED', 'DEVICE_EXPIRED', 'DEVICE_MISMATCH'].includes(event.detail?.code);
        var belongs = function (current) { return current && (current === token || (terminalForSession && sameLogin(current, token))); };
        var tenant = belongs(rawTenantSession()?.token);
        if (!token || (!tenant && !belongs(masterSession()?.token)))
            return;
        if (tenant)
            logoutTenant();
        else
            logoutMaster();
        window.alert(event.detail.message);
        location.replace(tenant ? '/site-admin/login.html' : '/control-center/login.html');
    });
    watchSessions();
    function endSession(role) {
        var tenant = role === 'tenant';
        var session = tenant ? rawTenantSession() : masterSession();
        if (!session)
            return Promise.resolve();
        if (pendingLogouts[role] && pendingLogouts[role].token === session.token)
            return pendingLogouts[role].promise;
        var operation = jsonRequest(tenant ? '/api/site-admin/auth/logout' : '/api/auth/logout', { method: 'POST', body: '{}' }, session.token)
            .catch(function (error) { if (error.status !== 401)
            throw error; })
            .then(function () {
            assertSameSession(role, session);
            if (tenant)
                logoutTenant();
            else
                logoutMaster();
        })
            .finally(function () {
            if (pendingLogouts[role] && pendingLogouts[role].promise === operation)
                delete pendingLogouts[role];
        });
        pendingLogouts[role] = { token: session.token, promise: operation };
        return operation;
    }
    window.NGControlAuth = {
        masterSession: masterSession,
        tenantSession: tenantSession,
        rawTenantSession: rawTenantSession,
        shouldReturnToLogin: shouldReturnToLogin,
        startupErrorMessage: startupErrorMessage,
        loginMaster: loginMaster,
        loginTenant: loginTenant,
        captcha: captcha,
        request: request,
        upload: upload,
        logoutMaster: logoutMaster,
        logoutTenant: logoutTenant,
        endSession: endSession,
    };
})();
