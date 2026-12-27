(function () {
    'use strict';
    window.NGAdminPanelLoader = function (role, definitions, changed) {
        var states = Object.create(null);
        var suspended = false;
        function sessionKey() {
            var auth = window.NGControlAuth;
            var session = role === 'master' ? auth.masterSession() : auth.rawTenantSession();
            return session ? JSON.stringify([session.token, session.user && session.user.id, session.user && session.user.siteCode]) : '';
        }
        function status(key) {
            var entry = states[key];
            if (entry && entry.status === 'ready' && entry.identity !== sessionKey()) {
                delete states[key];
                return 'idle';
            }
            return entry ? entry.status : 'idle';
        }
        function load(keys, retry) {
            keys.forEach(function (key) {
                var definition = definitions[key];
                if (!definition || suspended || status(key) === 'loading' || status(key) === 'ready' || status(key) === 'error' && !retry)
                    return;
                var identity = sessionKey();
                if (!identity)
                    return;
                var controller = new AbortController();
                var entry = states[key] = { status: 'loading', controller: controller, identity: identity };
                changed(key);
                window.NGControlAuth.request(role, definition.path, { signal: controller.signal, timeoutMs: 15000 }).then(function (value) {
                    if (suspended || states[key] !== entry)
                        return;
                    if (sessionKey() !== identity)
                        throw new Error('SESSION_CHANGED');
                    definition.apply(value);
                    entry.status = 'ready';
                }).catch(function () {
                    if (states[key] === entry)
                        entry.status = 'error';
                }).finally(function () {
                    if (suspended || states[key] !== entry)
                        return;
                    delete entry.controller;
                    changed(key);
                });
            });
        }
        function placeholder(key, label) {
            return '<section class="panel empty-state" data-panel-placeholder="' + key + '" role="status"><strong>' + label + '</strong><p>' +
                (status(key) === 'error' ? '暂时加载失败，未加载数据不代表零或正常。' : '正在加载，不影响其他页面操作…') + '</p>' +
                (status(key) === 'error' ? '<button class="button" type="button" data-panel-retry="' + key + '">重新加载</button>' : '') + '</section>';
        }
        window.addEventListener('pagehide', function () {
            suspended = true;
            Object.keys(states).forEach(function (key) {
                var entry = states[key];
                if (entry.controller) {
                    delete states[key];
                    entry.controller.abort();
                }
            });
        });
        window.addEventListener('pageshow', function (event) {
            if (event.persisted) {
                suspended = false;
                changed('*');
            }
        });
        return { status: status, load: load, placeholder: placeholder };
    };
})();
