(function () {
    'use strict';
    var AP = window.__ADMIN_PATH__ || 'admin';
    var API = '/' + AP + '/api/';
    var APP_VERSION = (document.querySelector('meta[name="coolnav-version"]') || {}).content || '';
    var $ = function (id) { return document.getElementById(id); };
    var esc = function (s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    };
    var state = { view: '', cache: {}, search: {}, booted: false, pages: {}, enabledPlugins: null, viewOwners: {},
        subsiteMode: !!window.__SUBSITE_MODE__, subsiteMenus: [] };
    // ==================== 后台菜单统一配置（唯一数据源） ====================
    // 4 组：概览 / 内容 / 扩展 / 系统。分组标题 + 平铺菜单项，桌面侧栏与移动抽屉共用。
    // plugin 非空表示该项由插件提供，仅当 bootstrap 返回该插件时显示；留空为核心菜单，始终显示。
    // 其余已启用插件菜单由 bootstrap 自动兜底归入「扩展」。
    var MENU_CONFIG = [
        { group: '概览', items: [
            { view: 'dashboard', title: '控制台', icon: 'home' },
            { view: 'visit', title: '访问统计', icon: 'bolt', plugin: 'visit' },
            { view: 'app-jump', title: '点击记录', icon: 'history', plugin: 'app_jump' }
        ]},
        { group: '内容', items: [
            { view: 'site', title: '站点管理', icon: 'bookmark' },
            { view: 'member', title: '用户管理', icon: 'users' },
            { view: 'ct-announcements', title: '公告管理', icon: 'bell' },
            { view: 'ct-banners', title: '幻灯卡片', icon: 'image' },
            { view: 'ct-popup', title: '公告弹窗', icon: 'future' },
            { view: 'ct-categories', title: '应用分类', icon: 'grid' },
            { view: 'ct-platforms', title: '应用链接', icon: 'link' },
            { view: 'ct-services', title: '悬浮客服', icon: 'lifesaver' }
        ]},
        { group: '扩展', items: [
            { view: 'plugin', title: '插件管理', icon: 'nut' },
            { view: 'games', title: '游戏模拟器', icon: 'play', plugin: 'games' },
            { view: 'movies', title: '在线影院', icon: 'album', plugin: 'movies' },
            { view: 'adult', title: '深夜福利', icon: 'heart', plugin: 'adult' },
            { view: 'video', title: '短视频', icon: 'tv', plugin: 'video' },
            { view: 'image-optimizer', title: '图片上传压缩', icon: 'image', plugin: 'image_optimizer' }
        ]},
        { group: '系统', items: [
            { view: 'admin', title: '管理员', icon: 'users' },
            { view: 'log', title: '操作日志', icon: 'history' },
            { view: 'license', title: '程序授权', icon: 'unlock' },
            { view: 'update', title: '程序更新', icon: 'download' }
        ]}
    ];
    var pluginViews = {}; // view -> { name, title }，由 bootstrap 动态注册（无专用页插件的通用详情）
    var VIEWS_ORDER = [];
    MENU_CONFIG.forEach(function (g) { g.items.forEach(function (m) { VIEWS_ORDER.push(m.view); }); });

    // bootstrap 完成前一律视为未启用，避免未开启插件的菜单先闪现
    function pluginEnabled(name) { return !name || (state.enabledPlugins !== null && !!state.enabledPlugins[name]); }
    function viewOwner(view) { return state.viewOwners[view] || ''; }
    function viewUrl(view) { return '/' + AP + (view === 'dashboard' ? '' : '/' + view); }
    function knownView(v) { return VIEWS_ORDER.indexOf(v) >= 0 || !!pluginViews[v]; }
    function viewFromPath() {
        var seg = location.pathname.replace(/\/+$/, '').split('/');
        var last = seg[seg.length - 1];
        return knownView(last) ? last : 'dashboard';
    }

    function ui() { return window.UIkit; }
    function refresh(root) { if (ui() && ui().update) ui().update(root || document.body, 'update'); }
    function icon(n, r) { return '<span uk-icon="icon: ' + n + (r ? '; ratio: ' + r : '') + '"></span>'; }
    function api(path, data, cb, err) {
        var url = API + path;
        var opt = { method: 'GET', headers: { 'X-Requested-With': 'XMLHttpRequest' } };
        if (data) {
            opt.method = 'POST';
            opt.headers['Content-Type'] = 'application/x-www-form-urlencoded';
            var body = new URLSearchParams();
            Object.keys(data).forEach(function (k) { body.append(k, data[k] == null ? '' : data[k]); });
            opt.body = body.toString();
        }
        var phase = 'net';
        fetch(url, opt)
            .then(function (r) {
                if (r.redirected && /\/login(?:[/?#]|$)/.test(r.url)) {
                    return { ok: false, msg: '登录已过期，请重新登录后台' };
                }
                if (r.status === 401 || r.status === 403) {
                    return { ok: false, msg: '无权限访问该接口（HTTP ' + r.status + '），请重新登录' };
                }
                return r.text().then(function (txt) {
                    try { return JSON.parse(txt); }
                    catch (e) { return { ok: false, msg: '接口返回异常' + (r.status ? '（HTTP ' + r.status + '）' : '') }; }
                });
            })
            .then(function (res) {
                phase = 'cb';
                if (res && res.ok) cb(res);
                else (err || function (x) { toast(x && x.msg || '请求失败', 'danger'); })(res || {});
            })
            .catch(function (e) {
                if (phase === 'cb') {
                    if (window.console && console.error) console.error('[admin api] callback error:', e);
                    toast('页面渲染错误：' + (e && e.message ? e.message : String(e)), 'danger');
                    return;
                }
                var payload = { ok: false, msg: '网络错误：' + (e && e.message ? e.message : '请求中断') };
                (err || function () { toast(payload.msg, 'danger'); })(payload);
            });
    }
    /** FormData 上传请求（图片上传用），沿用 api 的返回契约 */
    function apiForm(path, formData, cb, err) {
        fetch(API + path, { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body: formData })
            .then(function (r) { return r.json(); })
            .then(function (res) { if (res && res.ok) cb(res); else (err || function (x) { toast((x && (x.msg || x.message)) || '请求失败', 'danger'); })(res || {}); })
            .catch(function (e) { (err || function () { toast('网络错误：' + e.message, 'danger'); })({}); });
    }
    function toast(msg, status) {
        if (!ui()) { alert(msg); return; }
        ui().notification({ message: msg, status: status || 'success', pos: 'top-right', timeout: 2800 });
    }
    // ============ 静默更新校验：进入后台后异步检测一次，有新版本仅提示，不阻塞界面 ============
    var silentUpdateRequested = false;
    function silentUpdateCheck() {
        if (state.subsiteMode || silentUpdateRequested) return;
        silentUpdateRequested = true;
        var key = 'kk_silent_update_tag';
        var notified = '';
        try { notified = sessionStorage.getItem(key) || ''; } catch (e) {}
        setTimeout(function () {
            var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 4000);
            var opt = { method: 'GET', headers: { 'X-Requested-With': 'XMLHttpRequest' } };
            if (ctrl) opt.signal = ctrl.signal;
            fetch(API + 'update/silent-check', opt)
                .then(function (r) { return r.json(); })
                .then(function (res) {
                    clearTimeout(timer);
                    if (!res || !res.ok || !res.has_update) return;
                    var tag = (res.current || APP_VERSION) + '->' + (res.latest || '');
                    if (notified === tag) return;
                    notified = tag;
                    try { sessionStorage.setItem(key, tag); } catch (e) {}
                    if (ui()) {
                        ui().notification({
                            message: '当前系统已有最新版本，请前往程序更新进行更新系统',
                            status: 'warning', pos: 'top-right', timeout: 6000
                        });
                    }
                })
                .catch(function () { clearTimeout(timer); });
        }, 500);
    }
    function modal(title, html, opts) {
        var dlg = $('admModal') ? $('admModal').querySelector('.uk-modal-dialog') : null;
        if (dlg) dlg.style.width = (opts && opts.width) ? opts.width : '';
        $('admModalTitle').textContent = title;
        $('admModalBody').innerHTML = html;
        refresh($('admModalBody'));
        ui().modal($('admModal')).show();
    }
    function closeModal() {
        ui().modal($('admModal')).hide();
        var dlg = $('admModal') ? $('admModal').querySelector('.uk-modal-dialog') : null;
        if (dlg) { setTimeout(function () { if (!$('admModal').classList.contains('uk-open')) dlg.style.width = ''; }, 350); }
    }

    // ============ 统一长任务弹窗进度条（采集 / 补期 / 导入 / 资源初始化） ============
    var taskState = { running: false, taskId: '', timer: null, startedAt: 0, onDone: null };

    function fmtDuration(sec) {
        sec = Math.max(0, Math.floor(sec || 0));
        var m = Math.floor(sec / 60), s = sec % 60;
        return (m > 0 ? m + ' 分 ' : '') + s + ' 秒';
    }
    function taskStatusLabel(st) {
        return st === 'success' ? '<span class="uk-label uk-label-success">已完成</span>'
            : (st === 'canceled' ? '<span class="uk-label uk-label-warning">已取消</span>'
            : (st === 'failed' ? '<span class="uk-label uk-label-danger">失败</span>' : '<span class="uk-label">进行中</span>'));
    }
    function renderTaskProgress(t) {
        var bar = $('tkBar'); if (!bar) return;
        bar.value = t.percent || 0;
        var pct = $('tkPct'); if (pct) pct.textContent = (t.percent || 0) + '%';
        var stage = $('tkStage'); if (stage) stage.innerHTML = taskStatusLabel(t.status) + ' ' + esc(t.cancel_flag && !t.done ? '正在取消…' : (t.stage || ''));
        var msg = $('tkMsg'); if (msg) msg.textContent = t.message || '';
        var step = $('tkStep'); if (step) step.textContent = (t.current_step || 0) + ' / ' + (t.total_steps || 0);
        var items = $('tkItems'); if (items) items.textContent = t.items || 0;
        var nw = $('tkNew'); if (nw) nw.textContent = t.new_count || 0;
        var upd = $('tkUpd'); if (upd) upd.textContent = t.update_count || 0;
        var fail = $('tkFail'); if (fail) fail.textContent = t.fail_count || 0;
        var el = $('tkElapsed'); if (el) el.textContent = '已用时 ' + fmtDuration((Date.now() - taskState.startedAt) / 1000);
        var cancel = $('tkCancel');
        if (cancel) { cancel.disabled = t.done; cancel.hidden = !!t.done; }
        var close = $('tkClose'); if (close) close.textContent = t.done ? '完成' : '后台继续';
    }
    function showTaskModal(title, t) {
        var html = '<div class="uk-text-small uk-text-muted" id="tkTitle">' + esc(title || t.title || '采集任务') + '</div>' +
            '<div class="uk-margin-small-top"><progress class="uk-progress" id="tkBar" value="0" max="100"></progress></div>' +
            '<div class="uk-flex uk-flex-between uk-text-small uk-margin-small-top">' +
            '<span id="tkStage"></span><span class="uk-text-bold" id="tkPct">0%</span></div>' +
            '<div id="tkMsg" class="uk-text-small uk-text-meta uk-margin-small-top uk-text-break"></div>' +
            '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-3@s uk-margin-top" uk-grid>' +
            '<div><div class="uk-background-muted uk-border-rounded uk-padding-small"><div class="uk-text-meta uk-text-small">步骤</div><div class="uk-text-bold" id="tkStep">0 / 0</div></div></div>' +
            '<div><div class="uk-background-muted uk-border-rounded uk-padding-small"><div class="uk-text-meta uk-text-small">条数</div><div class="uk-text-bold" id="tkItems">0</div></div></div>' +
            '<div><div class="uk-background-muted uk-border-rounded uk-padding-small"><div class="uk-text-meta uk-text-small">新增</div><div class="uk-text-bold" id="tkNew">0</div></div></div>' +
            '<div><div class="uk-background-muted uk-border-rounded uk-padding-small"><div class="uk-text-meta uk-text-small">更新</div><div class="uk-text-bold" id="tkUpd">0</div></div></div>' +
            '<div><div class="uk-background-muted uk-border-rounded uk-padding-small"><div class="uk-text-meta uk-text-small">失败</div><div class="uk-text-bold" id="tkFail">0</div></div></div>' +
            '</div>' +
            '<div class="uk-margin-top uk-flex uk-flex-wrap uk-flex-middle">' +
            '<button type="button" class="uk-button uk-button-danger uk-button-small" id="tkCancel">取消任务</button>' +
            '<button type="button" class="uk-button uk-button-default uk-button-small uk-margin-small-left" id="tkClose">后台继续</button>' +
            '<span class="uk-text-meta uk-text-small uk-margin-small-left" id="tkElapsed"></span></div>';
        modal('采集进度 · ' + (title || t.title || '任务'), html);
        renderTaskProgress(t);
        var cancel = $('tkCancel');
        if (cancel) cancel.onclick = function () {
            cancel.disabled = true; cancel.textContent = '正在取消…';
            api('collect/cancel', { task_id: taskState.taskId }, function () {
                toast('已发送取消指令，等待当前分片结束');
                pollTaskStep();
            }, function (x) { toast((x && x.msg) || '取消失败', 'danger'); cancel.disabled = false; cancel.textContent = '取消任务'; });
        };
        var close = $('tkClose');
        if (close) close.onclick = function () {
            closeModal();
            if (taskState.running) toast('任务已在后台继续，可点「查看进度」重新打开');
        };
    }
    function finishTask(t) {
        if (taskState.timer) { clearTimeout(taskState.timer); taskState.timer = null; }
        taskState.running = false;
        renderTaskProgress(t);
        if (t.status === 'success') toast(t.message || '任务已完成');
        else if (t.status === 'canceled') toast('任务已取消', 'warning');
        else toast(t.message || '任务失败', 'danger');
        var cb = taskState.onDone;
        taskState.onDone = null;
        if (cb) { try { cb(t); } catch (e) {} }
    }
    function pollTaskStep() {
        if (!taskState.taskId) return;
        var id = taskState.taskId;
        api('collect/step', { task_id: id }, function (res) {
            var t = res && res.task;
            if (!t || taskState.taskId !== id) return;
            if ($('tkBar')) renderTaskProgress(t);
            if (t.done) { finishTask(t); return; }
            taskState.timer = setTimeout(pollTaskStep, 120);
        }, function (x) {
            if (taskState.taskId !== id) return;
            if (taskState.timer) { clearTimeout(taskState.timer); taskState.timer = null; }
            taskState.running = false;
            if ($('tkMsg')) $('tkMsg').textContent = '进度请求失败：' + ((x && x.msg) || '网络错误');
            toast((x && x.msg) || '采集进度请求失败', 'danger');
        });
    }
    function runTask(title, kind, params, onDone) {
        if (taskState.running) {
            toast('已有采集任务进行中，请等待完成或先取消', 'warning');
            showTaskModal(title, { title: title, stage: '进行中', status: 'running', percent: 0, current_step: 0, total_steps: 0, done: false });
            return;
        }
        var payload = Object.assign({ kind: kind }, params || {});
        api('collect/start', payload, function (res) {
            var t = res && res.task;
            if (!t) return;
            taskState.running = true;
            taskState.taskId = t.task_id;
            taskState.startedAt = Date.now();
            taskState.onDone = onDone || null;
            showTaskModal(title, t);
            pollTaskStep();
        }, function (x) {
            toast((x && x.msg) || '无法启动采集任务', 'danger');
        });
    }
    function openTaskProgress() {
        api('collect/status', null, function (res) {
            var t = res && res.latest;
            if (!t) { toast('暂无采集任务记录'); return; }
            taskState.taskId = t.task_id;
            taskState.startedAt = t.create_time ? new Date(t.create_time.replace(/-/g, '/')).getTime() : Date.now();
            taskState.onDone = null;
            showTaskModal(t.title, t);
            if (!t.done) { taskState.running = true; pollTaskStep(); }
            else {
                var c = $('tkCancel'); if (c) c.hidden = true;
                var cl = $('tkClose'); if (cl) cl.textContent = '关闭';
            }
        });
    }

    var TITLES = {};
    MENU_CONFIG.forEach(function (g) { g.items.forEach(function (m) { TITLES[m.view] = m.title; }); });

    /** 顶栏标题与浏览器标签标题统一跟随当前视图，避免停留在模板初始文案 */
    function setTitle(view) {
        var title = TITLES[view] || view || '';
        var el = $('admTitle');
        if (el) el.textContent = title;
        document.title = title + ' - 管理后台';
    }

    function switchView(view, push) {
        if (state.subsiteMode) {
            if (!state.subsiteMenus.length) { view = 'dashboard'; }
            else if (state.subsiteMenus.indexOf(view) < 0) {
                view = state.subsiteMenus.indexOf('dashboard') >= 0 ? 'dashboard' : state.subsiteMenus[0];
            }
        } else if (state.enabledPlugins !== null && !pluginEnabled(viewOwner(view))) view = 'dashboard';
        if (VIEWS_ORDER.indexOf(view) < 0) view = 'dashboard';
        state.view = view;
        setTitle(view);
        var links = document.querySelectorAll('[data-view]');
        for (var i = 0; i < links.length; i++) {
            var li = links[i].parentNode;
            if (li && li.tagName === 'LI') li.classList.toggle('uk-active', links[i].getAttribute('data-view') === view);
        }
        if (push !== false && location.pathname !== viewUrl(view)) {
            history.pushState({ view: view }, '', viewUrl(view));
        }
        if (ui() && ui().offcanvas && $('admOff')) ui().offcanvas($('admOff')).hide();
        var content = $('admContent');
        content.innerHTML = '<div class="uk-text-center uk-padding-large"><span uk-spinner="ratio: 2"></span></div>';
        var loader = VIEWS[view];
        if (loader) {
            loader(content);
        } else if (pluginViews[view]) {
            renderPluginView(content, pluginViews[view]);
        } else {
            content.innerHTML = placeholder('模块不存在');
        }
        refresh(content);
    }

    function bindNavLinks() {
        document.addEventListener('click', function (e) {
            var a = e.target.closest ? e.target.closest('[data-view]') : null;
            if (a) { e.preventDefault(); switchView(a.getAttribute('data-view'), true); return; }
            var d = e.target.closest ? e.target.closest('[data-detail]') : null;
            if (d) { e.preventDefault(); openPluginDetail(d.getAttribute('data-detail')); }
        });
        window.addEventListener('popstate', function () {
            switchView(viewFromPath(), false);
        });
    }

    /** 用 bootstrap 结果统一渲染桌面侧栏 / 移动抽屉 / 顶栏下拉；MENU_CONFIG 是唯一顺序与样式来源 */
    function applyBootstrap(res) {
        var menus = res.menus || {};
        state.adminTemplate = res.adminTemplate || {};
        state.pages = res.pages || {};
        state.viewOwners = res.viewOwners || {};
        if (state.subsiteMode || res.subsite) {
            state.subsiteMode = true;
            state.subsiteMenus = (res.subsiteInfo && res.subsiteInfo.menus) || [];
            state.enabledPlugins = res.enabledPlugins || {};
            pluginViews = {};
            renderAllMenus(menus.sidebar || [], []);
            if (ui() && ui().update) ui().update(document.body, 'update');
            return;
        }
        pluginViews = {};
        var side = menus.sidebar || [];
        var top = menus.topbar || [];
        // 已启用插件：以 bootstrap 下发的 enabledPlugins 为准，兼容旧版仅返回菜单的情况
        var enabled = {};
        if (res.enabledPlugins && typeof res.enabledPlugins === 'object') {
            Object.keys(res.enabledPlugins).forEach(function (k) { if (res.enabledPlugins[k]) enabled[k] = true; });
        } else {
            side.concat(top).forEach(function (m) { if (m.plugin) enabled[m.plugin] = true; });
        }
        state.enabledPlugins = enabled;
        // 注册插件独立页：仅已启用插件的页面进入视图索引
        Object.keys(state.pages).forEach(function (v) {
            var pg = state.pages[v];
            if (!pluginEnabled(pg.plugin || viewOwner(v))) return;
            TITLES[v] = TITLES[v] || pg.title || v;
            if (VIEWS_ORDER.indexOf(v) < 0) VIEWS_ORDER.push(v);
        });
        side.concat(top).forEach(function (m) {
            var v = m.view || m.id;
            if (!v || !pluginEnabled(m.plugin || viewOwner(v))) return;
            if (!VIEWS[v] && !state.pages[v]) pluginViews[v] = { name: m.plugin, title: m.title || TITLES[v] || v, icon: m.icon || 'nut' };
            TITLES[v] = TITLES[v] || m.title || v;
            if (knownView(v) && VIEWS_ORDER.indexOf(v) < 0) VIEWS_ORDER.push(v);
        });
        renderAllMenus(side, top);
        if (ui() && ui().update) ui().update(document.body, 'update');
    }

    /** 按 MENU_CONFIG 一次性重建两处侧栏，分组/顺序/图标/标题完全一致 */
    function renderAllMenus(side, top) {
        if (state.subsiteMode) {
            var allowed = state.subsiteMenus || [];
            var order = ['概览', '内容', '扩展', '系统'];
            var sgroups = order.map(function (name) {
                return { group: name, items: (side || []).filter(function (m) {
                    var v = m.view || m.id;
                    return v && allowed.indexOf(v) >= 0 && (m.group || '扩展') === name;
                }) };
            }).filter(function (g) { return g.items.length; });
            (side || []).forEach(function (m) {
                var v = m.view || m.id;
                var gn = m.group || '扩展';
                if (!v || allowed.indexOf(v) < 0 || order.indexOf(gn) >= 0) return;
                var target = null;
                sgroups.forEach(function (g) { if (g.group === gn) target = g; });
                if (!target) { target = { group: gn, items: [] }; sgroups.push(target); }
                target.items.push(m);
            });
            sgroups.forEach(function (g) { g.items.forEach(function (m) {
                var v = m.view || m.id;
                TITLES[v] = m.title || TITLES[v] || v;
                if (VIEWS_ORDER.indexOf(v) < 0) VIEWS_ORDER.push(v);
            }); });
            renderSidebar('admNav', sgroups, false);
            renderSidebar('admNavMobile', sgroups, true);
            injectTopMenus(top || []);
            setTitle(state.view);
            return;
        }
        var groups = MENU_CONFIG.map(function (g) {
            return { group: g.group, badge: g.badge, desc: g.desc, items: g.items.filter(function (m) {
                return pluginEnabled(m.plugin || viewOwner(m.view));
            }) };
        }).filter(function (g) { return g.items.length; });
        // 兜底：bootstrap 返回但配置表未列出的插件菜单归入「扩展」，保证不漏项（同样受启用状态约束）
        var known = {};
        groups.forEach(function (g) { g.items.forEach(function (m) { known[m.view] = true; }); });
        var extra = (side || []).filter(function (m) {
            var v = m.view || m.id;
            return v && !known[v] && pluginEnabled(m.plugin || viewOwner(v));
        });
        if (extra.length) {
            var ext = null;
            groups.forEach(function (g) { if (g.group === '扩展') ext = g; });
            if (!ext) { ext = { group: '扩展', items: [] }; groups.splice(Math.max(0, groups.length - 1), 0, ext); }
            extra.forEach(function (m) {
                var v = m.view || m.id;
                ext.items.push({ view: v, title: m.title || v, icon: m.icon || 'nut', plugin: m.plugin || '' });
                TITLES[v] = TITLES[v] || m.title || v;
                if (!VIEWS[v] && !state.pages[v]) pluginViews[v] = { name: m.plugin, title: m.title || v, icon: m.icon || 'nut' };
                if (VIEWS_ORDER.indexOf(v) < 0) VIEWS_ORDER.push(v);
            });
        }
        renderSidebar('admNav', groups, false);
        renderSidebar('admNavMobile', groups, true);
        injectTopMenus(top || []);
        setTitle(state.view);
    }

    function renderSidebar(ulId, groups, mobile) {
        var ul = $(ulId);
        if (!ul) return;
        var html = '';
        groups.forEach(function (g, gi) {
            if (gi > 0) html += mobile ? '<li class="uk-width-1-1 uk-nav-divider"></li>' : '<li class="uk-nav-divider"></li>';
            html += mobile ? '<li class="uk-width-1-1 uk-nav-header">' + esc(g.group) + '</li>' : '<li class="uk-nav-header">' + esc(g.group) + '</li>';
            g.items.forEach(function (m) {
                var v = m.view || m.id;
                var ico = m.icon || 'nut';
                var title = esc(m.title || TITLES[v] || v);
                var owner = m.plugin || viewOwner(v);
                var plug = owner ? ' data-plugin-menu="' + esc(owner) + '"' : '';
                if (mobile) {
                    html += '<li data-group="' + esc(g.group) + '"' + plug + '><a href="' + viewUrl(v) + '" class="uk-flex uk-flex-column uk-flex-middle" data-view="' + esc(v) + '"><span uk-icon="icon: ' + esc(ico) + '; ratio: 1.2"></span><span>' + title + '</span></a></li>';
                } else {
                    html += '<li data-group="' + esc(g.group) + '"' + plug + '><a href="' + viewUrl(v) + '" class="uk-flex uk-flex-middle" data-view="' + esc(v) + '"><span class="uk-margin-small-right" uk-icon="icon: ' + esc(ico) + '"></span>' + title + '</a></li>';
                }
            });
        });
        if (mobile) {
            html += '<li class="uk-width-1-1 uk-nav-divider"></li>' +
                '<li class="uk-width-1-1"><a href="/" target="_blank" class="uk-flex uk-flex-column uk-flex-middle"><span uk-icon="icon: home; ratio: 1.2"></span><span>查看前台</span></a></li>' +
                '<li class="uk-width-1-1"><a href="/' + AP + '/logout" class="uk-flex uk-flex-column uk-flex-middle"><span uk-icon="icon: forward; ratio: 1.2"></span><span>退出登录</span></a></li>';
        }
        ul.innerHTML = html;
        var cur = ul.querySelector('[data-view="' + state.view + '"]');
        if (cur && cur.parentNode) cur.parentNode.classList.add('uk-active');
        if (ui() && ui().update) ui().update(ul, 'update');
    }

    function injectTopMenus(items) {
        var dd = document.querySelector('#admNavTop');
        if (!dd) return;
        items.forEach(function (m) {
            var v = m.view || m.id;
            if (!v || !pluginEnabled(m.plugin || viewOwner(v)) || dd.querySelector('[data-view="' + v + '"]')) return;
            var a = document.createElement('a');
            a.href = viewUrl(v);
            a.setAttribute('data-view', v);
            a.innerHTML = '<span class="uk-margin-small-right" uk-icon="icon: ' + esc(m.icon || 'nut') + '"></span>' + esc(m.title || v);
            var divider = dd.querySelector('.uk-nav-divider');
            if (divider) dd.insertBefore(a, divider); else dd.appendChild(a);
        });
    }

    /** 插件独立配置页映射：有独立页的插件从插件管理入口直接进入完整配置页 */
    function pluginConfigView(name) {
        var v = '';
        Object.keys(state.pages || {}).forEach(function (k) {
            var pg = state.pages[k];
            if (pg && pg.plugin === name) v = k;
        });
        if (!v && name === 'multi_node') v = 'multi-node';
        if (!v && name === 'sqlite_to_mysql') v = 'sqlite-to-mysql';
        return v;
    }

    /** 统一插件配置入口：优先跳转独立配置页，否则打开字段配置弹窗 */
    function gotoPluginConfig(name, title) {
        var v = pluginConfigView(name);
        if (v && pluginEnabled(viewOwner(v) || name)) { switchView(v, true); return; }
        if (PLUGIN_FIELDS[name] || !v) { openPluginConfig(name, title || name); return; }
        toast('请先启用「' + (title || name) + '」插件，再进入配置页', 'warning');
    }

    /** 插件视图通用渲染：详情 + 配置入口 + 状态 */
    function renderPluginView(el, pv) {
        api('plugin/detail', { name: pv.name }, function (res) {
            var d = res.detail || {}, dt = d.detail || {};
            var feats = (dt.features || []).map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('');
            var menuRows = (d.menus || []).map(function (m) {
                return [m.title, (m.target === 'topbar' ? '顶栏' : '侧栏') + ' · ' + (m.group || '')];
            });
            var body = '<div class="uk-flex uk-flex-middle uk-flex-wrap uk-margin-bottom">' +
                '<span class="uk-margin-right" uk-icon="icon: ' + esc(d.icon || 'nut') + '; ratio: 2"></span>' +
                '<div><h3 class="uk-margin-remove">' + esc(d.title) + '</h3><div class="uk-text-meta">v' + esc(d.version) + ' · ' + esc(d.name) + ' · ' + label(d.enabled, '已启用', '未启用') + '</div></div></div>' +
                '<p>' + esc(dt.intro || d.description) + '</p>' +
                (feats ? '<h4 class="uk-margin-top">功能特性</h4><ul class="uk-list uk-list-bullet">' + feats + '</ul>' : '') +
                (menuRows.length ? '<h4 class="uk-margin-top">注册菜单</h4>' + kvGrid(menuRows, { cls: 'uk-child-width-1-2' }) : '') +
                (dt.docs ? '<div class="uk-text-meta uk-margin-top">文档：' + esc(dt.docs) + '</div>' : '') +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="pvCfg">' + icon('settings') + ' 配置插件</button> ' +
                '<button class="uk-button uk-button-default" id="pvDetail">' + icon('info') + ' 详细信息</button></div>';
            el.innerHTML = card('插件详情', body);
            refresh(el);
            $('pvCfg').onclick = function () { gotoPluginConfig(d.name, d.title); };
            $('pvDetail').onclick = function () { openPluginDetail(d.name); };
            // 有前台入口的插件（内容类）额外提供「打开前台」按钮
            api('plugin/config', { name: d.name }, function (cr) {
                var fp = (cr.config || {}).front_path || '';
                if (!fp) return;
                var a = document.createElement('a');
                a.className = 'uk-button uk-button-default uk-margin-small-left';
                a.href = fp.charAt(0) === '/' ? fp : ('/' + fp);
                a.target = '_blank';
                a.innerHTML = icon('link') + ' 打开前台';
                $('pvCfg').parentNode.appendChild(a);
            }, function () {});
            // 在线影院：数据源状态 + 已注册接口 + 连通测试
            if (pv.name === 'movies') renderMoviePanel(el);
        }, function (x) { el.innerHTML = placeholder((x && x.msg) || '加载失败'); });
    }

    /** 在线影院插件面板：数据源状态、接口清单、连通测试 */
    function renderMoviePanel(el) {
        api('movie/overview', null, function (res) {
            var o = res || {};
            var srcRows = [];
            var sources = o.sources || {};
            Object.keys(sources).forEach(function (k) {
                var s = sources[k] || {};
                var tag = (k === o.current ? '<span class="uk-label uk-label-success">主源</span> ' : '') + (k === o.backup ? '<span class="uk-label">备用</span> ' : '');
                srcRows.push([tag + esc(s.name || k), esc(s.url || '')]);
            });
            var apiRows = (o.apis || []).map(function (a) { return [a.method || 'GET', esc(a.path) + ' · ' + esc(a.desc || '')]; });
            var check = o.api_check || {};
            var body = '<div class="uk-margin-top">' +
                '<div class="uk-flex uk-flex-middle uk-margin-small-bottom"><h4 class="uk-margin-remove">数据源</h4>' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-small-left" id="mvTest">' + icon('bolt') + ' 测试连通</button></div>' +
                kvGrid(srcRows, { cls: 'uk-child-width-1-1', raw: true, rawLabel: true }) +
                '<h4 class="uk-margin-top">已注册接口</h4>' +
                (apiRows.length ? kvGrid(apiRows, { cls: 'uk-child-width-1-1', raw: true, rawLabel: true }) : '<div class="uk-text-meta">暂无</div>') +
                '<div class="uk-margin-top uk-text-small">接口冲突校验：' + (check.ok ? '<span class="uk-text-success">通过</span>' : '<span class="uk-text-danger">' + esc(check.msg || '冲突') + '</span>') + '</div>' +
                '<div id="mvTestResult" class="uk-margin-small-top"></div></div>';
            var box = document.createElement('div');
            box.innerHTML = body;
            el.appendChild(box);
            refresh(el);
            $('mvTest').onclick = function () {
                var btn = this; btn.disabled = true;
                $('mvTestResult').innerHTML = '<div class="uk-text-muted">测试中…</div>';
                api('movie/source-test', null, function (r) {
                    var result = (r && r.result) || {};
                    var rows = (result.sources || []).map(function (s) {
                        return [esc(s.name) + (s.ok ? ' <span class="uk-label uk-label-success">可用</span>' : ' <span class="uk-label uk-label-danger">不可用</span>'),
                            (s.ok ? '共 ' + s.total + ' 条 · ' + esc(s.sample || '') : esc(s.error || '无响应'))];
                    });
                    $('mvTestResult').innerHTML = kvGrid(rows, { cls: 'uk-child-width-1-1', raw: true, rawLabel: true });
                    btn.disabled = false;
                }, function (x) {
                    $('mvTestResult').innerHTML = '<div class="uk-text-danger">' + esc((x && x.msg) || '测试失败') + '</div>';
                    btn.disabled = false;
                });
            };
        }, function () {});
    }

    /** 插件详情弹窗 */
    function openPluginDetail(name) {
        api('plugin/detail', { name: name }, function (res) {
            var d = res.detail || {}, dt = d.detail || {};
            var rows = [['名称', d.title], ['标识', d.name], ['版本', 'v' + d.version], ['状态', d.enabled ? '已启用' : '未启用'], ['分组', d.group], ['描述', d.description], ['简介', dt.intro], ['文档', dt.docs]];
            var body = infoTable(rows.filter(function (r) { return r[1]; })) +
                ((dt.features || []).length ? '<h4 class="uk-margin-top">功能特性</h4><ul class="uk-list uk-list-bullet">' + dt.features.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' : '') +
                '<div class="uk-margin-top uk-flex uk-flex-right">' +
                '<button type="button" class="uk-button uk-button-default uk-margin-small-right" onclick="UIkit.modal(document.getElementById(\'admModal\')).hide()">关闭</button>' +
                ((PLUGIN_FIELDS[name] || pluginConfigView(name)) ? '<button type="button" class="uk-button uk-button-primary" id="detailCfg">配置</button>' : '') + '</div>';
            modal('插件详细 · ' + d.title, body);
            if ($('detailCfg')) $('detailCfg').onclick = function () { closeModal(); gotoPluginConfig(name, d.title); };
        });
    }

    function placeholder(text) {
        return '<div class="uk-placeholder uk-text-center">' + icon('info', 2) + '<p class="uk-text-muted">' + esc(text) + '</p></div>';
    }
    function card(head, body, extraBtn) {
        return '<div class="uk-card uk-card-default">' +
            '<div class="uk-card-header uk-flex uk-flex-middle">' +
            '<h3 class="uk-card-title uk-margin-remove">' + head + '</h3>' +
            (extraBtn ? '<div class="uk-margin-auto-left">' + extraBtn + '</div>' : '') +
            '</div>' +
            '<div class="uk-card-body">' + body + '</div></div>';
    }
    function label(on, textOn, textOff) {
        return '<span class="uk-label ' + (on ? 'uk-label-success' : 'uk-label') + '">' + esc(on ? (textOn || '启用') : (textOff || '停用')) + '</span>';
    }
    function barRows(items, max, labelFn, valFn) {
        return items.map(function (t) {
            var val = valFn(t);
            var pct = Math.max(1, Math.round(val / max * 100));
            return '<div class="uk-margin-small"><div class="uk-flex uk-flex-between uk-text-small"><span>' + esc(labelFn(t)) + '</span><span class="uk-text-bold">' + esc(val) + '</span></div>' +
                '<progress class="uk-progress uk-margin-small-top" value="' + pct + '" max="100"></progress></div>';
        }).join('');
    }

    /* ===== 数据可视化：SVG 图表（颜色跟随 UIkit 语义类 currentColor） ===== */
    function lineChart(series, labels, opts) {
        opts = opts || {};
        var W = 720, H = 240, padL = 36, padR = 16, padT = 16, padB = 30;
        var iw = W - padL - padR, ih = H - padT - padB, n = labels.length;
        var max = 1;
        series.forEach(function (s) { s.data.forEach(function (v) { if (v > max) max = v; }); });
        var x = function (i) { return padL + (n <= 1 ? iw / 2 : i * iw / (n - 1)); };
        var y = function (v) { return padT + ih - (v / max * ih); };
        var grid = '';
        for (var g = 0; g <= 4; g++) {
            var gy = padT + ih - g * ih / 4;
            grid += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy + '" stroke="currentColor" stroke-opacity=".12"/>' +
                '<text x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="11" fill="currentColor" opacity=".6">' + Math.round(max * g / 4) + '</text>';
        }
        var paths = '', dots = '', areas = '';
        series.forEach(function (s, si) {
            var pts = s.data.map(function (v, i) { return x(i) + ',' + y(v); });
            if (!pts.length) return;
            var d = 'M' + pts.join(' L');
            var color = s.color || 'var(--uk-primary, #39f)';
            if (s.area) {
                areas += '<path d="' + d + ' L' + x(n - 1) + ',' + (padT + ih) + ' L' + x(0) + ',' + (padT + ih) + ' Z" fill="' + color + '" fill-opacity=".12"/>';
            }
            paths += '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
            s.data.forEach(function (v, i) {
                dots += '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="3" fill="' + color + '"><title>' + esc(labels[i]) + ' · ' + esc(s.name) + ': ' + v + '</title></circle>';
            });
        });
        var xlabels = labels.map(function (lb, i) {
            if (n > 12 && i % 2 === 1) return '';
            return '<text x="' + x(i) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="11" fill="currentColor" opacity=".6">' + esc(lb) + '</text>';
        }).join('');
        var legend = series.map(function (s) {
            return '<span class="uk-margin-small-right"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + (s.color || '#39f') + '"></span> ' + esc(s.name) + '</span>';
        }).join('');
        return '<div class="uk-text-small uk-text-muted uk-margin-small-bottom">' + legend + '</div>' +
            '<div class="uk-overflow-auto"><svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="趋势图">' +
            grid + areas + paths + dots + xlabels + '</svg></div>';
    }

    function donutChart(items, opts) {
        opts = opts || {};
        var total = items.reduce(function (a, b) { return a + b.count; }, 0);
        if (!total) return '<p class="uk-text-muted">暂无数据</p>';
        var palette = ['#39f', '#1e87f0', '#32d296', '#faa05a', '#f0506e', '#8e43e7', '#5bc8fa', '#a0aec0'];
        var R = 70, r = 46, cx = 90, cy = 90, acc = -Math.PI / 2;
        var arcs = '', legend = '';
        items.forEach(function (it, i) {
            var frac = it.count / total, ang = frac * Math.PI * 2, end = acc + ang;
            var color = palette[i % palette.length];
            var x1 = cx + R * Math.cos(acc), y1 = cy + R * Math.sin(acc);
            var x2 = cx + R * Math.cos(end), y2 = cy + R * Math.sin(end);
            var xi1 = cx + r * Math.cos(end), yi1 = cy + r * Math.sin(end);
            var xi2 = cx + r * Math.cos(acc), yi2 = cy + r * Math.sin(acc);
            var large = ang > Math.PI ? 1 : 0;
            arcs += '<path d="M' + x1 + ',' + y1 + ' A' + R + ',' + R + ' 0 ' + large + ' 1 ' + x2 + ',' + y2 + ' L' + xi1 + ',' + yi1 + ' A' + r + ',' + r + ' 0 ' + large + ' 0 ' + xi2 + ',' + yi2 + ' Z" fill="' + color + '"><title>' + esc(it.name) + ': ' + it.count + ' (' + Math.round(frac * 100) + '%)</title></path>';
            legend += '<div class="uk-flex uk-flex-between uk-text-small uk-margin-small"><span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + color + '"></span> ' + esc(it.name) + '</span><span class="uk-text-bold">' + it.count + ' · ' + Math.round(frac * 100) + '%</span></div>';
            acc = end;
        });
        return '<div class="uk-flex-middle" uk-grid><div class="uk-width-auto"><svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-label="占比图">' + arcs +
            '<text x="90" y="86" text-anchor="middle" font-size="22" font-weight="700" fill="currentColor">' + total + '</text>' +
            '<text x="90" y="106" text-anchor="middle" font-size="11" fill="currentColor" opacity=".6">合计</text></svg></div>' +
            '<div class="uk-width-expand">' + legend + '</div></div>';
    }

    function columnChart(items, opts) {
        var max = 1; items.forEach(function (it) { if (it.pv > max) max = it.pv; });
        var W = 720, H = 200, padL = 8, padB = 26, padT = 8, n = items.length;
        var bw = (W - padL * 2) / n;
        var bars = items.map(function (it, i) {
            var h = it.pv / max * (H - padB - padT);
            var bx = padL + i * bw, by = H - padB - h;
            return '<rect x="' + (bx + 1) + '" y="' + by + '" width="' + Math.max(1, bw - 3) + '" height="' + Math.max(1, h) + '" rx="2" fill="currentColor" fill-opacity=".75"><title>' + esc(it.label || it.hour) + ' 时 · PV ' + it.pv + '</title></rect>' +
                (n <= 12 || i % 2 === 0 ? '<text x="' + (bx + bw / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10" fill="currentColor" opacity=".6">' + esc(it.label || it.hour) + '</text>' : '');
        }).join('');
        return '<div class="uk-overflow-auto"><svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" role="img" aria-label="时段分布">' + bars + '</svg></div>';
    }
    /** 键值信息网格：UIkit 原生 uk-grid，手机单列、平板两列、桌面按需 */
    function kvGrid(rows, opts) {
        opts = opts || {};
        var cls = opts.cls || 'uk-child-width-1-1 uk-child-width-1-2@s uk-child-width-1-3@m';
        var raw = !!opts.raw;
        var rawLabel = !!opts.rawLabel;
        return '<div class="uk-grid-small adm-kv ' + cls + '" uk-grid>' + rows.map(function (r) {
            var label = rawLabel ? r[0] : esc(r[0]);
            var val = raw ? r[1] : esc(r[1]);
            return '<div><div class="uk-background-muted uk-border-rounded uk-padding-small">' +
                '<div class="uk-text-meta uk-text-small">' + label + '</div>' +
                '<div class="uk-text-bold uk-margin-small-top">' + val + '</div>' +
                '</div></div>';
        }).join('') + '</div>';
    }
    function infoTable(rows) {
        return kvGrid(rows, { cls: 'uk-child-width-1-1 uk-child-width-1-2@s' });
    }
    function table(head, body, empty, colspan) {
        return '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small uk-table-hover uk-table-middle"><thead><tr>' + head + '</tr></thead><tbody>' +
            (body || '<tr><td class="uk-text-center" colspan="' + (colspan || 9) + '">' + esc(empty || '暂无数据') + '</td></tr>') + '</tbody></table></div>';
    }

    /* ---------- 通用分页组件：每页数量选择（含「全部」）+ 页码 + 跳转 ---------- */
    var PAGER_SIZES = [20, 50, 100, 200, 500, 0];

    function pagerHtml(opts) {
        var total = Math.max(0, Number(opts.total) || 0);
        var limit = opts.limit === 0 ? 0 : Math.max(1, Number(opts.limit) || 20);
        var pages = limit > 0 ? Math.max(1, Math.ceil(total / limit)) : 1;
        var page = Math.min(pages, Math.max(1, Number(opts.page) || 1));
        var id = opts.id || 'admPager';
        var sizes = opts.sizes || PAGER_SIZES;
        var sel = '<select class="uk-select uk-form-small" data-pg-size style="width:auto;min-width:96px">' +
            sizes.map(function (s) {
                return '<option value="' + s + '"' + (s === limit ? ' selected' : '') + '>' + (s === 0 ? '全部' : s + ' 条/页') + '</option>';
            }).join('') + '</select>';
        var btns = '';
        btns += '<button class="uk-button uk-button-default uk-button-small" data-pg="1"' + (page <= 1 ? ' disabled' : '') + '>首页</button>';
        btns += '<button class="uk-button uk-button-default uk-button-small" data-pg="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>';
        var from = Math.max(1, page - 2), to = Math.min(pages, page + 2);
        if (from > 1) btns += '<span class="uk-text-meta">…</span>';
        for (var i = from; i <= to; i++) {
            btns += '<button class="uk-button uk-button-small ' + (i === page ? 'uk-button-primary' : 'uk-button-default') + '" data-pg="' + i + '">' + i + '</button>';
        }
        if (to < pages) btns += '<span class="uk-text-meta">…</span>';
        btns += '<button class="uk-button uk-button-default uk-button-small" data-pg="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + '>下一页</button>';
        btns += '<button class="uk-button uk-button-default uk-button-small" data-pg="' + pages + '"' + (page >= pages ? ' disabled' : '') + '>末页</button>';
        var jump = pages > 1
            ? '<input class="uk-input uk-form-small" type="number" min="1" max="' + pages + '" value="' + page + '" data-pg-input style="width:64px">' +
              '<button class="uk-button uk-button-default uk-button-small" data-pg-jump>跳转</button>'
            : '';
        return '<div class="uk-flex uk-flex-middle uk-flex-wrap adm-pager" id="' + id + '" style="gap:6px">' +
            '<span class="uk-text-meta">共 ' + total + ' 条</span>' +
            '<label class="uk-text-meta">每页 ' + sel + '</label>' +
            (limit === 0
                ? '<span class="uk-text-meta">显示全部</span>'
                : '<span class="uk-text-meta">' + page + ' / ' + pages + ' 页</span>' + btns + jump) +
            '</div>';
    }

    function bindPager(scope, opts) {
        var box = (scope && scope.querySelector) ? scope.querySelector('#' + opts.id) : document.getElementById(opts.id);
        if (!box) return;
        var sel = box.querySelector('[data-pg-size]');
        if (sel) sel.onchange = function () { opts.onChange(1, Number(this.value)); };
        var btns = box.querySelectorAll('[data-pg]');
        for (var i = 0; i < btns.length; i++) btns[i].onclick = function () {
            if (this.disabled) return;
            opts.onChange(Number(this.getAttribute('data-pg')), opts.limit);
        };
        var input = box.querySelector('[data-pg-input]');
        var jumpBtn = box.querySelector('[data-pg-jump]');
        function doJump() {
            if (!input) return;
            var pages = opts.limit > 0 ? Math.max(1, Math.ceil((opts.total || 0) / opts.limit)) : 1;
            opts.onChange(Math.min(pages, Math.max(1, Number(input.value) || 1)), opts.limit);
        }
        if (jumpBtn) jumpBtn.onclick = doJump;
        if (input) input.onkeydown = function (e) { if (e.key === 'Enter') doJump(); };
    }

    /**
     * 客户端分页：all 为已加载的全量数组，state={page,limit}（limit=0 显示全部）
     * render(slice, pagerMarkup, total) 负责渲染列表与分页条
     */
    function localPager(all, state, opts) {
        if (!Array.isArray(all)) all = (all && Array.isArray(all.list)) ? all.list : [];
        var total = all.length;
        var limit = state.limit === 0 ? 0 : Math.max(1, Number(state.limit) || 20);
        var pages = limit > 0 ? Math.max(1, Math.ceil(total / limit)) : 1;
        state.page = Math.min(pages, Math.max(1, Number(state.page) || 1));
        var slice = limit > 0 ? all.slice((state.page - 1) * limit, state.page * limit) : all;
        var markup = pagerHtml({ id: opts.id, total: total, page: state.page, limit: limit });
        opts.render(slice, markup, total);
        bindPager(document, {
            id: opts.id, total: total, page: state.page, limit: limit,
            onChange: function (p, l) { state.page = p; state.limit = l; localPager(all, state, opts); }
        });
    }

    var VIEWS = {};

    VIEWS.dashboard = function (el) {
        function dashTable(title, head, rows, empty, cols) {
            return '<div class="uk-card uk-card-default uk-card-small"><div class="uk-card-body">' +
                '<h3 class="uk-card-title uk-margin-small-bottom">' + esc(title) + '</h3>' +
                '<table class="uk-table uk-table-divider uk-table-small uk-table-hover">' +
                '<thead><tr>' + head + '</tr></thead>' +
                '<tbody>' + (rows || ('<tr><td colspan="' + (cols || 2) + '" class="uk-text-center uk-text-meta">' + esc(empty || '暂无数据') + '</td></tr>')) + '</tbody>' +
                '</table></div></div>';
        }
        api('dashboard', null, function (res) {
            var d = res.data || res;
            var info = d.info || {}, v = d.visit || {}, c = d.counts || {}, y = d.yesterday || {}, lic = d.license || {};
            function delta(now, prev) {
                now = now || 0; prev = prev || 0;
                var dlt = prev ? Math.round((now - prev) / prev * 100) : (now ? 100 : 0);
                var cls = dlt > 0 ? 'uk-text-success' : (dlt < 0 ? 'uk-text-danger' : 'uk-text-muted');
                return '<span class="' + cls + ' uk-text-small">' + (dlt > 0 ? '+' : '') + dlt + '% 较昨日</span>';
            }
            var stats = '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
                statCard('bolt', v.todayPv || 0, '今日访问 PV', 'primary', delta(v.todayPv, y.pv)) +
                statCard('users', v.todayUv || 0, '今日访客 UV', 'secondary', delta(v.todayUv, y.uv)) +
                statCard('eye', v.total || 0, '累计访问', 'primary') +
                statCard('bookmark', c.site || 0, '站点总数', 'secondary') + '</div>';

            var infoPairs = [
                ['程序名称', info.name || '酷客导航'], ['当前版本', info.version ? 'v' + info.version : '—'],
                ['授权状态', lic.licensed ? '已授权' : '未授权'],
                ['授权域名', lic.bind_domain || '—'],
                ['授权到期', lic.expires_at ? (lic.expires_at + (lic.days_left != null ? '（剩余 ' + lic.days_left + ' 天）' : '')) : (lic.licensed ? '永久' : '—')],
                ['程序作者', info.author || '铮泓'], ['联系邮箱', info.email || 'cn-unk@outlook.com'],
                ['PHP 版本', info.php || ''], ['框架版本', 'ThinkPHP ' + (info.thinkphp || '')],
                ['已启用插件', c.plugin || 0], ['管理员数', c.admin || 0],
                ['运行环境', d.envOk ? '正常' : '部分项异常']
            ];
            function infoTable(title, pairs) {
                var body = pairs.map(function (r) {
                    return '<tr><td class="uk-table-shrink">' + esc(r[0]) + '</td>' +
                        '<td class="uk-table-expand uk-text-wrap">' + esc(r[1]) + '</td></tr>';
                }).join('');
                return '<div><h4 class="uk-text-bold uk-margin-small-bottom">' + esc(title) + '</h4>' +
                    '<table class="uk-table uk-table-divider uk-table-small uk-table-hover">' +
                    '<thead><tr><th class="uk-table-shrink">项目</th><th class="uk-table-expand">内容</th></tr></thead>' +
                    '<tbody>' + body + '</tbody></table></div>';
            }
            var half = Math.ceil(infoPairs.length / 2);
            var systemCard = '<div class="uk-card uk-card-default uk-card-small"><div class="uk-card-body">' +
                '<div class="uk-flex uk-flex-middle uk-flex-wrap uk-margin-small-bottom">' +
                '<h3 class="uk-card-title uk-margin-remove">系统状态</h3>' +
                '<span class="uk-label uk-margin-small-left ' + (lic.licensed ? 'uk-label-success' : 'uk-label-warning') + '">' + (lic.licensed ? '已授权' : '未授权') + '</span>' +
                '<a href="#" data-view="license" class="uk-button uk-button-default uk-button-small uk-margin-auto-left uk-flex-none">' + (lic.licensed ? '查看授权' : '立即激活') + '</a>' +
                '</div>' +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m" uk-grid>' +
                infoTable('基本信息', infoPairs.slice(0, half)) +
                infoTable('运行环境', infoPairs.slice(half)) +
                '</div></div></div>';

            var trendRows = (d.trend || []).map(function (t) {
                return '<tr><td class="uk-text-wrap">' + esc(t.date) + '</td><td class="uk-table-shrink uk-text-right">' + esc(t.pv || 0) + '</td><td class="uk-table-shrink uk-text-right">' + esc(t.uv || 0) + '</td></tr>';
            }).join('');
            var regRows = (d.regions || []).map(function (r) {
                return '<tr><td class="uk-table-expand uk-text-wrap">' + esc(r.name) + '</td><td class="uk-table-shrink uk-text-right">' + esc(r.count || 0) + '</td></tr>';
            }).join('');
            var hourRows = (d.hourly || []).filter(function (h) { return h.pv > 0; }).map(function (h) {
                return '<tr><td>' + esc(h.label) + ':00</td><td class="uk-table-shrink uk-text-right">' + esc(h.pv) + '</td></tr>';
            }).join('');
            el.innerHTML = stats +
                '<div class="uk-margin-top">' + systemCard + '</div>' +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                '<div>' + dashTable('近 7 天访问趋势', '<th class="uk-table-expand">日期</th><th class="uk-table-shrink uk-text-right">PV</th><th class="uk-table-shrink uk-text-right">UV</th>', trendRows, '暂无数据', 3) + '</div>' +
                '<div>' + dashTable('访客地区分布', '<th class="uk-table-expand">地区</th><th class="uk-table-shrink uk-text-right">访客</th>', regRows, '暂无数据', 2) + '</div>' +
                '</div>' +
                '<div class="uk-margin-top">' + dashTable('今日各时段 PV', '<th class="uk-table-expand">时段</th><th class="uk-table-shrink uk-text-right">PV</th>', hourRows, '今日暂无访问', 2) + '</div>';
            bindViewLinks(el);
            refresh(el);
        });
    };
    function statCard(ico, num, label, color, footer) {
        color = color || 'primary';
        return '<div><div class="uk-card uk-card-default uk-card-body uk-card-hover">' +
            '<div class="uk-flex uk-flex-between uk-flex-middle">' +
            '<div><div class="uk-heading-medium uk-margin-remove uk-text-bold">' + esc(num) + '</div>' +
            '<div class="uk-text-meta">' + esc(label) + '</div></div>' +
            '<span class="uk-icon-button uk-background-' + color + ' uk-light" uk-icon="icon: ' + ico + '"></span>' +
            '</div>' + (footer ? '<div class="uk-margin-small-top">' + footer + '</div>' : '') +
            '</div></div>';
    }
    function bindViewLinks(el) {
        var as = el.querySelectorAll('[data-view]');
        for (var i = 0; i < as.length; i++) {
            as[i].addEventListener('click', function (e) { e.preventDefault(); switchView(this.getAttribute('data-view')); });
        }
    }

    /* ===== 会员体系管理（融入唯一后台，走后台 session 鉴权） ===== */
    /* ===== 会员体系管理（融入唯一后台，走后台 session 鉴权） ===== */
    VIEWS.member = function (el) {
        var page = 1, limit = 20, keyword = '', tab = 'list';
        var rewardPage = 1, rewardLimit = 20;
        function statsHtml(o) {
            var cards = [
                ['会员总数', o.members || o.memberCount || o.total || 0], ['今日新增', o.todayNewMembers || o.todayNew || 0],
                ['活跃会话', o.activeSessions || o.activeCount || 0], ['进行中期次', o.activeIssues || 0]
            ];
            return '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' + cards.map(function (c) {
                return '<div><div class="uk-card uk-card-default uk-card-small uk-card-body"><div class="uk-text-meta">' + esc(c[0]) + '</div><div class="uk-h3 uk-margin-remove-top uk-margin-small-bottom">' + esc(c[1]) + '</div></div></div>';
            }).join('') + '</div>';
        }
        function tabBar() {
            var tabs = [['list', '会员列表'], ['rewards', '奖励审核']];
            return '<div class="uk-margin-top"><ul class="uk-tab">' + tabs.map(function (t) {
                return '<li' + (tab === t[0] ? ' class="uk-active"' : '') + '><a href="#" data-mtab="' + t[0] + '">' + t[1] + '</a></li>';
            }).join('') + '</ul></div>';
        }
        function bindTabs() {
            var as = el.querySelectorAll('[data-mtab]');
            for (var i = 0; i < as.length; i++) as[i].onclick = function (e) {
                e.preventDefault(); tab = this.getAttribute('data-mtab'); render();
            };
        }
        function statusOf(m) { return m.status === 'ACTIVE' || m.status === 1 || m.status === true; }
        function render() {
            api('member/overview', null, function (ov) {
                var head = statsHtml(ov || {}) + tabBar();
                if (tab === 'rewards') { el.innerHTML = head; renderRewards(); return; }
                el.innerHTML = head + '<div id="mListBox" class="uk-text-center uk-padding-small"><span uk-spinner></span></div>';
                renderList();
            }, function () {
                el.innerHTML = '<div class="uk-alert-danger" uk-alert><p>会员数据加载失败，请刷新重试</p></div>';
            });
        }
        function renderList() {
            api('member/list', { keyword: keyword, page: page, limit: limit }, function (res) {
                var list = res.items || res.list || [];
                var rows = list.map(function (m) {
                    var nm = m.nickname || m.username || ('会员' + m.id);
                    var avatar = m.avatar ? '<img src="' + esc(m.avatar) + '" style="width:30px;height:30px;border-radius:50%;object-fit:cover;vertical-align:middle">' : '<span style="display:inline-block;width:30px;height:30px;line-height:30px;text-align:center;border-radius:50%;background:#eef3ff;color:#2f6bff;vertical-align:middle">' + esc(String(nm).slice(0, 1)) + '</span>';
                    var on = statusOf(m);
                    return '<tr><td>' + esc(m.id) + '</td><td>' + avatar + ' <b class="uk-margin-small-left">' + esc(m.username || nm) + '</b>' + (m.nickname && m.nickname !== m.username ? '<div class="uk-text-meta">' + esc(m.nickname) + '</div>' : '') + '</td>' +
                        '<td>' + esc(m.level || 1) + (m.vip ? ' <span class="uk-badge">VIP</span>' : '') + '</td>' +
                        '<td>' + esc(m.points != null ? m.points : (m.experience || 0)) + '</td>' +
                        '<td>' + label(on) + '</td>' +
                        '<td><div class="uk-button-group"><a href="#" class="uk-button uk-button-text uk-button-small" data-mact="identity" data-id="' + m.id + '">身份</a>' +
                        '<a href="#" class="uk-button uk-button-text uk-button-small" data-mact="toggle" data-id="' + m.id + '" data-status="' + esc(m.status) + '">' + (on ? '停用' : '启用') + '</a></div></td></tr>';
                }).join('');
                var total = res.total || 0;
                var box = $('mListBox');
                if (!box) return;
                box.className = '';
                box.innerHTML = '<div class="uk-flex uk-flex-middle uk-flex-wrap uk-margin-bottom adm-toolbar"><div class="uk-search uk-search-default" style="width:260px"><span uk-search-icon></span><input class="uk-search-input" id="mKeyword" placeholder="搜索账号/昵称" value="' + esc(keyword) + '"></div>' +
                    '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-left" id="mSearch">搜索</button>' +
                    '<div class="uk-margin-auto-left uk-text-meta">共 ' + total + ' 位会员</div></div>' +
                    table('<th>ID</th><th>账号</th><th>等级</th><th>积分</th><th>状态</th><th>操作</th>', rows, '暂无会员', 6) +
                    '<div class="uk-margin-top">' + pagerHtml({ id: 'memberPager', total: total, page: page, limit: limit }) + '</div>';
                bindTabs();
                $('mSearch').onclick = function () { keyword = $('mKeyword').value.trim(); page = 1; render(); };
                $('mKeyword').onkeydown = function (e) { if (e.key === 'Enter') { keyword = this.value.trim(); page = 1; render(); } };
                bindPager(el, {
                    id: 'memberPager', total: total, page: page, limit: limit,
                    onChange: function (p, l) { page = p; limit = l; renderList(); }
                });
                var acts = el.querySelectorAll('[data-mact]');
                for (var i = 0; i < acts.length; i++) acts[i].onclick = function (e) {
                    e.preventDefault();
                    var id = this.getAttribute('data-id');
                    if (this.getAttribute('data-mact') === 'toggle') {
                        var next = statusOf({ status: this.getAttribute('data-status') }) ? 'DISABLED' : 'ACTIVE';
                        api('member/status', { id: id, status: next }, function (r) { toast(r.msg || '已保存'); render(); });
                    } else memberIdentityForm(id);
                };
            });
        }
        function memberIdentityForm(id) {
            api('member/identity?id=' + encodeURIComponent(id), null, function (res) {
                var d = res.data || res;
                var html = '<form class="uk-form-stacked" onsubmit="return false">' +
                    '<div class="uk-grid-small uk-child-width-1-2" uk-grid>' +
                    '<div><div class="uk-margin"><label class="uk-form-label">等级</label><div class="uk-form-controls"><input class="uk-input" id="miLevel" type="number" min="1" max="60" value="' + esc(d.level || 1) + '"></div></div></div>' +
                    '<div><div class="uk-margin"><label class="uk-form-label">VIP 等级</label><div class="uk-form-controls"><input class="uk-input" id="miVip" type="number" min="0" max="10" value="' + esc(d.vip || 0) + '"></div></div></div></div>' +
                    '<div class="uk-margin"><label class="uk-form-label">头像框</label><div class="uk-form-controls"><input class="uk-input" id="miFrame" value="' + esc(d.frameKey || d.avatarFrame || '') + '" placeholder="如 vip_frame"></div></div>' +
                    '<div class="uk-margin"><label class="uk-form-label">徽章</label><div class="uk-form-controls"><input class="uk-input" id="miBadge" value="' + esc(d.badge || '') + '" placeholder="如 vip"></div></div>' +
                    '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="miSave">保存</button></div></form>';
                modal('编辑会员身份 #' + id, html);
                $('miSave').onclick = function () {
                    api('member/identity-save', { id: id, level: $('miLevel').value, vip: $('miVip').value, frameKey: $('miFrame').value.trim(), badge: $('miBadge').value.trim() },
                        function (r) { toast(r.msg || '已保存'); closeModal(); render(); });
                };
            });
        }
        function renderRewards() {
            api('member/rewards', { page: rewardPage, limit: rewardLimit }, function (res) {
                var list = res.list || [], total = res.total || 0;
                var rows = list.map(function (r) {
                    var pending = String(r.status || '').toUpperCase() === 'PENDING';
                    return '<tr><td>' + esc(r.id) + '</td><td>' + esc(r.memberName || r.member_id || '-') + '</td><td>' + esc(r.title || r.type || '') + '</td>' +
                        '<td>' + esc(r.status || 'PENDING') + '</td><td>' + esc(r.create_time || '') + '</td>' +
                        '<td>' + (pending ? '<div class="uk-button-group"><a href="#" class="uk-button uk-button-text uk-button-small" data-ract="approve" data-id="' + r.id + '">通过</a><a href="#" class="uk-button uk-button-text uk-button-small uk-text-danger" data-ract="reject" data-id="' + r.id + '">拒绝</a></div>' : '-') + '</td></tr>';
                }).join('');
                var box = $('mRewardsBox');
                if (!box) { el.insertAdjacentHTML('beforeend', '<div id="mRewardsBox"></div>'); box = $('mRewardsBox'); }
                box.innerHTML = card('奖励审核', table('<th>ID</th><th>会员</th><th>奖励</th><th>状态</th><th>时间</th><th>操作</th>', rows, '暂无待审奖励', 6) +
                    pagerHtml({ id: 'rewardPager', total: total, page: rewardPage, limit: rewardLimit }));
                bindTabs();
                bindPager(box, {
                    id: 'rewardPager', total: total, page: rewardPage, limit: rewardLimit,
                    onChange: function (p, l) { rewardPage = p; rewardLimit = l; renderRewards(); }
                });
                var acts = box.querySelectorAll('[data-ract]');
                for (var i = 0; i < acts.length; i++) acts[i].onclick = function (e) {
                    e.preventDefault();
                    api('member/reward-review', { id: this.getAttribute('data-id'), action: this.getAttribute('data-ract') }, function (r) { toast(r.msg || '已审核'); render(); });
                };
            });
        }
        render();
    };

    VIEWS.site = function (el) {
        var pState = { page: 1, limit: 20 }, kw = '', tplList = [], globalTpl = 'original', siteList = [];
        var SITE_TABS = [
            { key: 'main', title: '站点与多站点' },
            { key: 'profile', title: '站点信息' },
            { key: 'template', title: '模板管理' }
        ];
        var curTab = 'main';
        function renderRows() {
            var filtered = kw ? siteList.filter(function (s) {
                return (String(s.title || '') + ' ' + String(s.code || '') + ' ' + String(s.domains || '') + ' ' + String(s.template_label || '') + ' ' + String(s.description || '')).toLowerCase().indexOf(kw) !== -1;
            }) : siteList;
            localPager(filtered, pState, {
                id: 'sitePager',
                render: function (slice, pagerMarkup) {
                    var area = $('siteListArea');
                    if (!area) return;
                    var rowsHtml = slice.map(function (s) {
                        var thumb = s.icon ? '<img src="' + esc(s.icon) + '" style="width:28px;height:28px;object-fit:cover;border-radius:6px;border:1px solid #e5e7eb;vertical-align:middle">' : '';
                        var defTag = s.is_default ? ' <span class="uk-label uk-label-success uk-margin-small-left">默认</span>' : '';
                        var ovTag = s.has_overrides ? ' <span class="uk-label uk-margin-small-left">独立内容</span>' : '';
                        var tplTag = s.template ? esc(s.template_label) + '<div class="uk-text-meta">独立绑定</div>' : '<span class="uk-text-meta">跟随全局（' + esc(s.template_label) + '）</span>';
                        var domains = s.domains ? esc(String(s.domains).split(',').join(', ')) : '<span class="uk-text-meta">未绑定（由默认站承接）</span>';
                        return '<tr>' +
                            '<td>' + thumb + ' <b class="uk-margin-small-left">' + esc(s.title) + '</b>' + defTag + ovTag + (s.description ? '<div class="uk-text-meta">' + esc(s.description) + '</div>' : '') + '</td>' +
                            '<td><code>' + esc(s.code || ('#' + s.id)) + '</code></td>' +
                            '<td style="max-width:240px;word-break:break-all">' + domains + '</td>' +
                            '<td>' + tplTag + '</td>' +
                            '<td>' + esc(s.clicks || 0) + '</td>' +
                            '<td>' + label(s.status) + '</td>' +
                            '<td><div class="uk-button-group uk-flex-wrap">' +
                            '<a href="#" class="uk-button uk-button-text uk-button-small" data-act="edit" data-id="' + s.id + '">编辑</a>' +
                            '<a href="' + esc(s.preview_url) + '" target="_blank" rel="noopener" class="uk-button uk-button-text uk-button-small">预览</a>' +
                            (s.is_default ? '' : '<a href="#" class="uk-button uk-button-text uk-button-small" data-act="default" data-id="' + s.id + '">设为默认</a>') +
                            '<a href="#" class="uk-button uk-button-text uk-button-small uk-text-danger" data-act="del" data-id="' + s.id + '">删除</a></div></td>' +
                            '</tr>';
                    }).join('');
                    area.innerHTML = card('站点列表', table('<th>站点</th><th>标识</th><th>绑定域名</th><th>模板</th><th>点击</th><th>状态</th><th>操作</th>', rowsHtml, '暂无站点，点击「新增站点」开始', 7) + pagerMarkup);
                    refresh(area);
                    var acts = area.querySelectorAll('[data-act]');
                    for (var i = 0; i < acts.length; i++) {
                        acts[i].onclick = function (e) {
                            e.preventDefault();
                            var id = this.getAttribute('data-id'), act = this.getAttribute('data-act');
                            var item = siteList.filter(function (x) { return x.id == id; })[0];
                            if (!item) return;
                            if (act === 'edit') siteForm(item);
                            else if (act === 'default') api('site/default', { id: id }, function (r) { toast(r.msg); load($('siteTabPane')); });
                            else confirmDelete('删除站点「' + item.title + '」？', function () { api('site/delete', { id: id }, function (r) { toast(r.msg); load($('siteTabPane')); }); });
                        };
                    }
                }
            });
        }
        function renderTabs() {
            var tabs = SITE_TABS.map(function (t) {
                return '<li class="' + (t.key === curTab ? 'uk-active' : '') + '"><a href="#" data-site-tab="' + t.key + '">' + esc(t.title) + '</a></li>';
            }).join('');
            el.innerHTML = '<ul class="uk-tab" uk-tab>' + tabs + '</ul><div id="siteTabPane" class="uk-margin-top"></div>';
            refresh(el);
            var links = el.querySelectorAll('[data-site-tab]');
            for (var i = 0; i < links.length; i++) {
                links[i].onclick = function (e) {
                    e.preventDefault();
                    curTab = this.getAttribute('data-site-tab');
                    renderTabs();
                    renderTab();
                };
            }
        }
        function renderTab() {
            var pane = $('siteTabPane');
            if (!pane) return;
            if (curTab === 'main') load(pane);
            else if (curTab === 'profile') renderProfile(pane);
            else if (curTab === 'template') renderTemplateView(pane, 'site');
        }
        /** 站点信息：品牌 Logo + 站点文案 + 站点参数 + SEO 关键词，唯一入口 */
        function renderProfile(pane) {
            pane.innerHTML = '<div class="uk-text-center uk-padding-small"><span uk-spinner></span></div>';
            api('site/profile', null, function (res) {
                var d = res || {};
                var imgField = function (key, label, hint, dir) {
                    return '<div><div class="uk-margin"><label class="uk-form-label">' + label + '</label><div class="uk-form-controls">' +
                        '<div class="uk-flex uk-flex-middle uk-flex-wrap"><input class="uk-input" data-k="' + key + '" value="' + esc(d[key] || '') + '" placeholder="留空则使用默认图片">' +
                        galleryBtn(key, '[data-k="' + key + '"]', dir || 'site') + '</div>' +
                        (hint ? '<div class="uk-text-meta uk-margin-small-top">' + esc(hint) + '</div>' : '') +
                        galleryPreview(key, d[key] || '') + '</div></div></div>';
                };
                pane.innerHTML = card('站点信息', '<form class="uk-form-stacked" onsubmit="return false">' +
                    '<div class="uk-grid-small uk-child-width-1-2@m" uk-grid>' +
                    '<div><div class="uk-margin"><label class="uk-form-label">站点名称</label><div class="uk-form-controls"><input class="uk-input" data-k="site_name" value="' + esc(d.site_name || '') + '" placeholder="前台标题与站点名称"></div></div></div>' +
                    '<div><div class="uk-margin"><label class="uk-form-label">站点关键词</label><div class="uk-form-controls"><input class="uk-input" data-k="site_keywords" value="' + esc(d.site_keywords || '') + '" placeholder="多个关键词用英文逗号分隔"></div></div></div></div>' +
                    '<div class="uk-margin"><label class="uk-form-label">站点描述 / 公告文案</label><div class="uk-form-controls"><textarea class="uk-textarea" rows="2" data-k="site_desc" placeholder="用于页面描述与首页滚动公告">' + esc(d.site_desc || '') + '</textarea></div></div>' +
                    '<div class="uk-grid-small uk-child-width-1-2@m" uk-grid>' +
                    imgField('light', '浅色 Logo', '浅色模式显示的品牌 Logo') +
                    imgField('dark', '深色 Logo', '深色模式显示的品牌 Logo') +
                    '</div>' +
                    imgField('favicon', '站点图标', '浏览器标签页图标') +
                    (d.domain_guard_on ? '<div class="uk-margin"><label class="uk-form-label">跳转到落地链接</label><div class="uk-form-controls">' +
                        '<textarea class="uk-textarea" rows="3" data-k="landing_urls" placeholder="每行一个完整 http/https 落地导航链接，留空则不跳转">' + esc(d.landing_urls || '') + '</textarea>' +
                        '<div class="uk-text-meta uk-margin-small-top">域名防封跳转插件已启用；规定入口域名与中转策略请在插件管理中配置。</div></div></div>' : '') +
                    '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="btnSaveProfile">保存站点信息</button></div></form>');
                refresh(pane);
                bindGalleryButtons(pane);
                $('btnSaveProfile').onclick = function () {
                    var out = {};
                    var fields = pane.querySelectorAll('[data-k]');
                    for (var i = 0; i < fields.length; i++) out[fields[i].getAttribute('data-k')] = fields[i].value.trim();
                    api('site/profile-save', out, function (r) { toast(r.msg); renderProfile(pane); });
                };
            });
        }
        function load(pane) {
            api('site/list', null, function (res) {
                siteList = res.list || [];
                tplList = res.templates || [];
                globalTpl = res.globalTemplate || 'original';
                var hint = '解析规则：<code>?site=标识</code> 优先，其次按访问域名匹配「绑定域名」，均未命中时使用默认站点。' +
                    '站点可独立绑定 12 套模板，并按需覆盖站点标题、公告、Logo 或幻灯片/推荐平台等内容；留空则继承全局内容。当前全局模板：<b>' + esc(globalTpl) + '</b>。';
                pane.innerHTML = '<div class="uk-alert uk-alert-primary" uk-alert><p style="margin:0">' + hint + '</p></div>' +
                    '<div class="uk-flex uk-flex-middle uk-flex-wrap adm-toolbar uk-margin-bottom"><button class="uk-button uk-button-primary uk-button-small" id="btnAddSite">' + icon('plus') + ' 新增站点</button>' +
                    '<div class="uk-margin-auto-left"><input id="siteSearch" class="uk-input uk-form-small" style="width:240px" placeholder="搜索名称 / 标识 / 域名" value="' + esc(kw) + '"></div></div>' +
                    '<div id="siteListArea"></div>';
                refresh(pane);
                $('btnAddSite').onclick = function () { siteForm(null); };
                $('siteSearch').oninput = function () { kw = this.value.trim().toLowerCase(); pState.page = 1; renderRows(); };
                renderRows();
            });
        }
        function siteForm(item) {
            var tplOpts = '<option value="">跟随全局模板</option>' + tplList.map(function (t) {
                return '<option value="' + esc(t.name) + '"' + (item && item.template === t.name ? ' selected' : '') + '>' + esc(t.label) + ' (' + esc(t.name) + ')' + (t.isGlobal ? ' · 全局默认' : '') + '</option>';
            }).join('');
            var html = '<form class="uk-form-stacked" onsubmit="return false">' +
                '<div class="uk-grid-small uk-child-width-1-2" uk-grid>' +
                '<div><div class="uk-margin"><label class="uk-form-label">站点名称</label><div class="uk-form-controls"><input class="uk-input" id="f_title" value="' + esc(item ? item.title : '') + '" placeholder="如：主站 / 备用线路站"></div></div></div>' +
                '<div><div class="uk-margin"><label class="uk-form-label">站点标识（?site=）</label><div class="uk-form-controls"><input class="uk-input" id="f_code" value="' + esc(item ? (item.code || '') : '') + '" placeholder="如：main，留空自动生成"></div></div></div></div>' +
                '<div class="uk-margin"><label class="uk-form-label">绑定域名（逗号或换行分隔，支持端口与 *. 通配）</label><div class="uk-form-controls"><textarea class="uk-textarea" rows="2" id="f_domains" placeholder="如：example.com, *.backup.com:8000；留空则由默认站点承接">' + esc(item ? (item.domains || '') : '') + '</textarea></div></div>' +
                '<div class="uk-grid-small uk-child-width-1-2" uk-grid>' +
                '<div><div class="uk-margin"><label class="uk-form-label">绑定模板</label><div class="uk-form-controls"><select class="uk-select" id="f_template">' + tplOpts + '</select></div></div></div>' +
                '<div><div class="uk-margin"><label class="uk-form-label">状态</label><div class="uk-form-controls"><select class="uk-select" id="f_status"><option value="1"' + (!item || item.status ? ' selected' : '') + '>启用</option><option value="0"' + (item && !item.status ? ' selected' : '') + '>停用</option></select></div></div></div></div>' +
                '<div class="uk-grid-small uk-child-width-1-2" uk-grid>' +
                '<div><div class="uk-margin"><label class="uk-form-label">设为默认站点</label><div class="uk-form-controls"><select class="uk-select" id="f_is_default"><option value="0"' + (item && item.is_default ? '' : ' selected') + '>否</option><option value="1"' + (item && item.is_default ? ' selected' : '') + '>是</option></select></div></div></div>' +
                '<div><div class="uk-margin"><label class="uk-form-label">排序</label><div class="uk-form-controls"><input class="uk-input" id="f_sort" type="number" value="' + (item ? item.sort : 0) + '"></div></div></div></div>' +
                '<div class="uk-margin"><label class="uk-form-label">备注描述</label><div class="uk-form-controls"><input class="uk-input" id="f_desc" value="' + esc(item ? item.description : '') + '" placeholder="仅后台可见"></div></div>' +
                '<div class="uk-grid-small uk-child-width-1-2" uk-grid>' +
                '<div><div class="uk-margin"><label class="uk-form-label">图标 URL</label><div class="uk-form-controls"><div class="uk-flex uk-flex-middle"><input class="uk-input" id="f_icon" value="' + esc(item ? item.icon : '') + '" placeholder="可选">' + galleryBtn('f_icon', '#f_icon', 'site') + '</div>' + galleryPreview('f_icon', item ? item.icon : '') + '</div></div></div>' +
                '<div><div class="uk-margin"><label class="uk-form-label">展示图（可选）</label><div class="uk-form-controls"><div class="uk-flex uk-flex-middle"><input class="uk-input" id="f_image" value="' + esc(item ? item.image : '') + '" placeholder="站点卡片展示大图">' + galleryBtn('f_image', '#f_image', 'site') + '</div>' + galleryPreview('f_image', item ? item.image : '') + '</div></div></div></div>' +
                '<div class="uk-margin"><label class="uk-form-label">内容覆盖 JSON（高级，留空继承全局）</label><div class="uk-form-controls"><textarea class="uk-textarea" rows="5" id="f_config" placeholder=\'{"title":"站点标题","notice":"站点公告","logo":"/api/uploads/xxx.webp"}\'>' + esc(item ? (item.config || '') : '') + '</textarea>' +
                '<div class="uk-text-meta uk-text-small">可覆盖：title / notice / subtitle / logo / favicon / content / brandLogo / banners / recommendedPlatforms / services / announcements / homePopup / categories。' +
                ' <a href="#" id="btnConfigSample">填入示例</a></div></div></div>' +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="btnSaveSite">保存</button> <button class="uk-button uk-button-default" id="btnCancelSite">取消</button></div></form>';
            modal(item ? '编辑站点' : '新增站点', html);
            bindGalleryButtons($('admModalBody'));
            $('btnCancelSite').onclick = closeModal;
            if ($('btnConfigSample')) $('btnConfigSample').onclick = function (e) {
                e.preventDefault();
                $('f_config').value = JSON.stringify({ title: item ? item.title : '新站点', notice: '欢迎访问本站', logo: '' }, null, 2);
            };
            $('btnSaveSite').onclick = function () {
                var cfgVal = $('f_config').value.trim();
                if (cfgVal) {
                    try { JSON.parse(cfgVal); } catch (err) { toast('内容覆盖 JSON 格式错误'); return; }
                }
                var data = {
                    id: item ? item.id : 0, title: $('f_title').value.trim(), code: $('f_code').value.trim(),
                    domains: $('f_domains').value, template: $('f_template').value, status: $('f_status').value,
                    is_default: $('f_is_default').value, sort: $('f_sort').value, description: $('f_desc').value.trim(),
                    icon: $('f_icon').value.trim(), image: $('f_image').value.trim(), config: cfgVal
                };
                api('site/save', data, function (r) { toast(r.msg); closeModal(); load($('siteTabPane')); });
            };
        }
        renderTabs();
        renderTab();
    };

    /* ===== 前台内容管理：幻灯卡片 / 应用分类 / 应用链接 / 悬浮客服 / 公告 / 弹窗 / Logo / 文案 / 设置 ===== */
    var CONTENT_FIELDS = {
        categories: [
            { key: 'name', label: '分类名称', type: 'text' },
            { key: 'titlePrimary', label: '主页主标题', type: 'text', hint: '前台主页分类标题前半部分' },
            { key: 'titleSecondary', label: '主页副标题', type: 'text', hint: '前台主页分类标题后半部分' },
            { key: 'visible', label: '显示', type: 'switch' }
        ],
        banners: [
            { key: 'title', label: '标题', type: 'text', hint: '幻灯片标题（可留空）' },
            { key: 'image', label: '图片地址', type: 'text', hint: '/api/uploads/... 或完整 URL' },
            { key: 'sort', label: '排序', type: 'number' },
            { key: 'enabled', label: '启用', type: 'switch' }
        ],
        platforms: [
            { key: 'name', label: '平台名称', type: 'text' },
            { key: 'url', label: '跳转网址', type: 'text', hint: 'http(s):// 开头' },
            { key: 'logo', label: 'Logo 地址', type: 'text', hint: '/api/uploads/... 或完整 URL' },
            { key: 'description', label: '描述', type: 'text' },
            { key: 'tag', label: '角标文字', type: 'text', hint: '如：推荐 / 热门 / 官方' },
            { key: 'tagColor', label: '角标配色', type: 'select', options: [['premium', '高级金'], ['hot', '热门红'], ['official', '官方蓝'], ['', '默认']] },
            { key: 'ctaText', label: '按钮文字', type: 'text', hint: '如：点击进入' },
            { key: 'pinned', label: '置顶', type: 'switch' },
            { key: 'sort', label: '排序', type: 'number' },
            { key: 'enabled', label: '启用', type: 'switch' }
        ],
        services: [
            { key: 'name', label: '名称', type: 'text' },
            { key: 'subtitle', label: '副标题', type: 'text' },
            { key: 'contact', label: '联系方式', type: 'text', hint: '链接或账号' },
            { key: 'link', label: '跳转链接', type: 'text' },
            { key: 'copyText', label: '复制文本', type: 'text', hint: '点击复制的内容' },
            { key: 'logo', label: '图标地址', type: 'text' },
            { key: 'onlineStatus', label: '在线状态', type: 'select', options: [['online', '在线'], ['offline', '离线'], ['busy', '忙碌']] },
            { key: 'sort', label: '排序', type: 'number' },
            { key: 'enabled', label: '启用', type: 'switch' }
        ],
        announcements: [
            { key: 'title', label: '标题', type: 'text' },
            { key: 'content', label: '内容', type: 'textarea' },
            { key: 'url', label: '链接', type: 'text', hint: '可选' },
            { key: 'placement', label: '展示位置', type: 'select', options: [['home', '首页'], ['all', '全站']] },
            { key: 'sort', label: '排序', type: 'number' },
            { key: 'enabled', label: '启用', type: 'switch' }
        ],
        popup: [
            { key: 'enabled', label: '启用弹窗', type: 'switch' },
            { key: 'title', label: '标题', type: 'text' },
            { key: 'content', label: '内容', type: 'textarea' },
            { key: 'image', label: '图片地址', type: 'text' },
            { key: 'template', label: '模板', type: 'select', options: [['notice', '公告'], ['image', '图片']] },
            { key: 'frequency', label: '显示频率', type: 'select', options: [['session', '每次会话'], ['once', '仅一次'], ['always', '每次打开']] },
            { key: 'closeOnBackdrop', label: '点遮罩关闭', type: 'switch' },
            { key: 'titleColor', label: '标题颜色', type: 'text' },
            { key: 'textColor', label: '正文颜色', type: 'text' }
        ],
        brand: [
            { key: 'light', label: '浅色 Logo', type: 'text', hint: '/reference-assets/...' },
            { key: 'dark', label: '深色 Logo', type: 'text' },
            { key: 'favicon', label: '站点图标', type: 'text' }
        ],
        content: [
            { key: 'siteTitle', label: '站点标题', type: 'text' },
            { key: 'heroTitle', label: '主标题', type: 'text' },
            { key: 'heroSubtitle', label: '副标题', type: 'text' },
            { key: 'announcement', label: '公告文案', type: 'textarea' }
        ],
        settings: [
            { key: 'title', label: '站点名称', type: 'text' },
            { key: 'notice', label: '公告文案', type: 'textarea', hint: '首页顶部滚动公告' }
        ]
    };
    var CONTENT_LIST_LABEL = {
        categories: function (x) { return x.name || x.titlePrimary || '(未命名)'; },
        banners: function (x) { return x.title || x.image || '(未命名)'; },
        platforms: function (x) { return x.name || '(未命名)'; },
        services: function (x) { return x.name || '(未命名)'; },
        announcements: function (x) { return x.title || '(未命名)'; }
    };
    // 9 个内容分区的标题 / 图标 / 说明（唯一数据源，供菜单与页面共用）
    var CONTENT_META = {
        categories: { title: '应用分类', icon: 'grid', desc: '对应前台主页分类，修改名称与主副标题后主页实时生效' },
        banners: { title: '幻灯卡片', icon: 'image', desc: '首页轮播卡片，可增删、排序与启停' },
        platforms: { title: '应用链接', icon: 'link', desc: '导航站应用链接，维护名称、网址、Logo 与角标' },
        services: { title: '悬浮客服', icon: 'lifesaver', desc: '悬浮客服入口，配置联系方式、跳转与在线状态' },
        announcements: { title: '公告管理', icon: 'bell', desc: '站内公告，设置展示位置与启停' },
        popup: { title: '公告弹窗', icon: 'future', desc: '首页公告弹窗，配置模板、频率与显示样式' },
        brand: { title: '品牌 Logo', icon: 'uikit', desc: '导航站浅色/深色 Logo 与站点图标' },
        content: { title: '站点文案', icon: 'file', desc: '站点标题、主副标题与公告文案' },
        settings: { title: '站点参数', icon: 'settings', desc: '站点基础参数与首页滚动公告' }
    };

    /** 前台内容渲染工厂：fixedKey 为空=聚合页(tab)，否则固定展示单个分区；paneId 可指定挂载容器（供站点管理复用） */
    function makeContentView(fixedKey, paneId) {
    paneId = paneId || 'contentPane';
    return function (el) {
        var sections = [];
        var active = fixedKey || 'banners';
        var pagerState = { page: 1, limit: 20 };

        function overview(cb) {
            api('content/overview', null, function (res) {
                sections = res.sections || [];
                if (!sections.some(function (s) { return s.key === active; })) active = sections.length ? sections[0].key : '';
                cb(res);
            });
        }

        function render() {
            if (!sections.length) {
                el.innerHTML = placeholder('未检测到前台内容数据，请先在站点数据导入中载入');
                return;
            }
            if (fixedKey) {
                // 独立页：不显示 tab，直接给出单个分区的标题与说明
                var cur = sections.filter(function (s) { return s.key === active; })[0] || {};
                var meta = CONTENT_META[active] || {};
                el.innerHTML = '<div class="uk-flex uk-flex-middle uk-margin-bottom">' +
                    '<span class="uk-margin-small-right" uk-icon="icon: ' + esc(meta.icon || 'file') + '; ratio: 1.5"></span>' +
                    '<div><h3 class="uk-margin-remove">' + esc(cur.label || meta.title || active) + '</h3>' +
                    '<div class="uk-text-meta">' + esc(meta.desc || '本站前台展示内容') + '</div></div></div>' +
                    '<div id="' + paneId + '"></div>';
                refresh(el);
                loadSection();
                return;
            }
            var tabs = sections.map(function (s) {
                return '<li class="' + (s.key === active ? 'uk-active' : '') + '"><a href="#" data-tab="' + s.key + '">' + esc(s.label) +
                    ' <span class="uk-badge">' + s.count + '</span></a></li>';
            }).join('');
            el.innerHTML = '<ul class="uk-tab" uk-tab>' + tabs + '</ul>' +
                '<div id="' + paneId + '" class="uk-margin-top"></div>';
            refresh(el);
            var tabLinks = el.querySelectorAll('[data-tab]');
            for (var i = 0; i < tabLinks.length; i++) {
                tabLinks[i].onclick = function (e) {
                    e.preventDefault();
                    active = this.getAttribute('data-tab');
                    pagerState.page = 1;
                    render();
                };
            }
            loadSection();
        }

        function loadSection() {
            var pane = $(paneId);
            if (!pane) return;
            var sec = sections.filter(function (s) { return s.key === active; })[0] || {};
            pane.innerHTML = '<div class="uk-text-center uk-padding-small"><span uk-spinner></span></div>';
            api('content/section', { key: active }, function (res) {
                var isObj = !!res.object;
                var data = res.data || [];
                if (isObj) {
                    renderObject(pane, data);
                } else {
                    renderList(pane, sec, data);
                }
            });
        }

        function renderList(pane, sec, list) {
            var labelFn = CONTENT_LIST_LABEL[active] || function (x) { return x.name || x.title || x.id; };
            var indexed = list.map(function (x, i) { return Object.assign({}, x, { _idx: i }); });
            var selected = {};
            function selectedIds() {
                return Object.keys(selected).filter(function (k) { return !!selected[k]; });
            }
            function syncBatchBar() {
                var bar = $('contentBatchBar');
                if (!bar) return;
                var ids = selectedIds();
                bar.innerHTML = ids.length
                    ? '<span class="uk-text-meta uk-margin-small-right">已选 ' + ids.length + ' 项</span>' +
                      '<button type="button" class="uk-button uk-button-default uk-button-small" data-batch="enable">启用</button> ' +
                      '<button type="button" class="uk-button uk-button-default uk-button-small" data-batch="disable">停用</button> ' +
                      (active === 'platforms'
                        ? '<button type="button" class="uk-button uk-button-default uk-button-small" data-batch="pin">置顶</button> ' +
                          '<button type="button" class="uk-button uk-button-default uk-button-small" data-batch="unpin">取消置顶</button> '
                        : '') +
                      '<button type="button" class="uk-button uk-button-default uk-button-small uk-text-danger" data-batch="delete">删除</button>'
                    : '';
                refresh(bar);
                var btns = bar.querySelectorAll('[data-batch]');
                for (var i = 0; i < btns.length; i++) {
                    btns[i].onclick = function () {
                        var act = this.getAttribute('data-batch'), ids = selectedIds();
                        if (!ids.length) return;
                        if (act === 'delete' && !window.confirm('确定删除选中的 ' + ids.length + ' 项吗？此操作不可恢复。')) return;
                        api('content/batch', { key: active, ids: JSON.stringify(ids), action: act }, function (r) {
                            toast(r.msg); selected = {}; loadSection(); overview(function () { });
                        });
                    };
                }
            }
            var isCat = active === 'categories';
            function rowActions(idx) {
                return '<td class="uk-text-right"><div class="uk-flex uk-flex-middle uk-flex-right uk-flex-nowrap">' +
                    '<a href="#" class="uk-button uk-button-text uk-button-small" data-act="edit" data-idx="' + idx + '">编辑</a>' +
                    (isCat ? '' :
                    '<a href="#" class="uk-button uk-button-text uk-button-small uk-margin-small-left" data-act="up" data-idx="' + idx + '" title="上移"><span class="uk-hidden@s">上移</span><span class="uk-visible@s">' + icon('arrow-up') + '</span></a>' +
                    '<a href="#" class="uk-button uk-button-text uk-button-small uk-margin-small-left" data-act="down" data-idx="' + idx + '" title="下移"><span class="uk-hidden@s">下移</span><span class="uk-visible@s">' + icon('arrow-down') + '</span></a>' +
                    '<a href="#" class="uk-button uk-button-text uk-button-small uk-text-danger uk-margin-small-left" data-act="del" data-idx="' + idx + '">删除</a>') +
                    '</div></td>';
            }
            function rowHtml(x) {
                var idx = x._idx;
                var ck = '<td class="uk-text-center"><input class="uk-checkbox" type="checkbox" data-ck="' + esc(x.id) + '"' + (selected[x.id] ? ' checked' : '') + '></td>';
                if (isCat) {
                    var catSub = [x.titlePrimary, x.titleSecondary].filter(Boolean).join(' / ');
                    return '<tr>' +
                        '<td class="uk-text-center">' + (idx + 1) + '</td>' +
                        '<td><b>' + esc(labelFn(x)) + '</b></td>' +
                        '<td>' + esc(catSub || '-') + '</td>' +
                        '<td>' + (x.visible ? '<span class="uk-label uk-label-success">显示</span>' : '<span class="uk-label">隐藏</span>') + '</td>' +
                        rowActions(idx) + '</tr>';
                }
                var thumb = x.logo || x.image || '';
                var thumbHtml = thumb ? '<img src="' + esc(thumb) + '" style="width:34px;height:34px;object-fit:cover;border-radius:6px;vertical-align:middle;margin-right:6px">' : '';
                var sub = x.description || x.subtitle || x.tag || '';
                return '<tr>' + ck +
                    '<td class="uk-text-center">' + (idx + 1) + (x.pinned ? '<div class="uk-text-meta">置顶</div>' : '') + '</td>' +
                    '<td>' + thumbHtml + '<b>' + esc(labelFn(x)) + '</b>' + (sub ? '<div class="uk-text-meta">' + esc(sub) + '</div>' : '') + '</td>' +
                    '<td>' + (x.url || x.link ? '<a href="' + esc(x.url || x.link) + '" target="_blank">' + icon('link') + '</a>' : (x.slug ? '<code>' + esc(x.slug) + '</code>' : '<span class="uk-text-meta">-</span>')) + '</td>' +
                    '<td>' + label(x.enabled != null ? x.enabled : x.visible) + '</td>' +
                    rowActions(idx) + '</tr>';
            }
            localPager(indexed, pagerState, {
                id: 'contentPager',
                render: function (slice, pagerMarkup) {
                    pane.innerHTML = '<div class="uk-flex uk-flex-middle uk-flex-wrap adm-toolbar uk-margin-bottom">' +
                        (isCat ? '' : '<button class="uk-button uk-button-primary uk-button-small" id="btnAddContent">' + icon('plus') + ' 新增' + esc(sec.label) + '</button>' +
                        '<span id="contentBatchBar" class="uk-margin-small-left"></span>') +
                        '<div class="uk-margin-auto-left uk-text-meta">' + (isCat ? '与前台主页分类一一对应' : '上移/下移调整排序') + '</div></div>' +
                        card(sec.label + '列表', table(isCat
                            ? '<th>排序</th><th>分类名称</th><th>主页标题</th><th>显示</th><th class="uk-text-right">操作</th>'
                            : '<th class="uk-table-shrink"><input class="uk-checkbox" type="checkbox" id="ckAllContent" title="全选本页"></th><th>排序</th><th>名称</th><th>链接</th><th>状态</th><th class="uk-text-right">操作</th>',
                            slice.map(rowHtml).join(''), '暂无' + sec.label, isCat ? 5 : 6) + pagerMarkup);
                    refresh(pane);
                    if (!isCat) {
                        $('btnAddContent').onclick = function () { openItemForm(null, list); };
                        var ckAll = $('ckAllContent');
                        var cks = pane.querySelectorAll('[data-ck]');
                        ckAll.onchange = function () {
                            for (var i = 0; i < cks.length; i++) {
                                cks[i].checked = ckAll.checked;
                                selected[cks[i].getAttribute('data-ck')] = ckAll.checked;
                            }
                            syncBatchBar();
                        };
                        for (var i = 0; i < cks.length; i++) {
                            cks[i].onchange = function () {
                                selected[this.getAttribute('data-ck')] = this.checked;
                                var allChecked = true;
                                for (var j = 0; j < cks.length; j++) { if (!cks[j].checked) { allChecked = false; break; } }
                                ckAll.checked = cks.length > 0 && allChecked;
                                syncBatchBar();
                            };
                        }
                        syncBatchBar();
                    }
                    var acts = pane.querySelectorAll('[data-act]');
                    for (var i = 0; i < acts.length; i++) {
                        acts[i].onclick = function (e) {
                            e.preventDefault();
                            var idx = parseInt(this.getAttribute('data-idx'), 10);
                            var act = this.getAttribute('data-act');
                            var item = list[idx];
                            if (act === 'edit') openItemForm(item, list);
                            else if (act === 'del') confirmDelete('删除「' + labelFn(item) + '」？', function () {
                                api('content/itemDelete', { key: active, id: item.id }, function (r) { toast(r.msg); loadSection(); overview(function () {}); });
                            });
                            else if (act === 'up' || act === 'down') {
                                var j = act === 'up' ? idx - 1 : idx + 1;
                                if (j < 0 || j >= list.length) return;
                                var ordered = list.map(function (o) { return Object.assign({}, o); });
                                var itemA = ordered[idx], itemB = ordered[j];
                                var pinA = !!itemA.pinned, pinB = !!itemB.pinned;
                                ordered[idx] = itemB; ordered[j] = itemA;
                                // 跨置顶边界时同步交换置顶标记，保证移动立即生效
                                if (active === 'platforms' && pinA !== pinB) {
                                    ordered[idx].pinned = pinA;
                                    ordered[j].pinned = pinB;
                                }
                                var order = ordered.map(function (it) {
                                    var o = { id: it.id };
                                    if (active === 'platforms') o.pinned = !!it.pinned;
                                    return o;
                                });
                                api('content/itemReorder', { key: active, order: JSON.stringify(order) }, function () {
                                    toast('已调整排序'); loadSection();
                                });
                            }
                        };
                    }
                }
            });
        }

        function renderObject(pane, data) {
            var defs = CONTENT_FIELDS[active] || [];
            var sec = sections.filter(function (s) { return s.key === active; })[0] || {};
            var form = defs.map(function (f) {
                var v = data[f.key];
                if (f.type === 'switch') {
                    var onText = active === 'categories' && f.key === 'visible' ? '显示' : '启用';
                    var offText = active === 'categories' && f.key === 'visible' ? '隐藏' : '停用';
                    return '<div class="uk-margin"><label class="uk-form-label">' + esc(f.label) + '</label><div class="uk-form-controls"><select class="uk-select" data-k="' + f.key + '">' +
                        '<option value="1"' + (v ? ' selected' : '') + '>' + onText + '</option><option value="0"' + (!v ? ' selected' : '') + '>' + offText + '</option></select></div></div>';
                } else if (f.type === 'select') {
                    var opts = f.options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(v) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
                    return '<div class="uk-margin"><label class="uk-form-label">' + esc(f.label) + '</label><div class="uk-form-controls"><select class="uk-select" data-k="' + f.key + '">' + opts + '</select></div></div>';
                } else if (f.type === 'textarea') {
                    return '<div class="uk-margin"><label class="uk-form-label">' + esc(f.label) + '</label><div class="uk-form-controls"><textarea class="uk-textarea" rows="3" data-k="' + f.key + '">' + esc(v != null ? v : '') + '</textarea>' + (f.hint ? '<div class="uk-text-meta">' + esc(f.hint) + '</div>' : '') + '</div></div>';
                } else {
                    var gal = isImageField(f) ? galleryBtn(f.key) : '';
                    return '<div class="uk-margin"><label class="uk-form-label">' + esc(f.label) + '</label><div class="uk-form-controls"><div class="uk-flex uk-flex-middle uk-flex-wrap"><input class="uk-input" type="' + (f.type === 'number' ? 'number' : 'text') + '" data-k="' + f.key + '" value="' + esc(v != null ? v : '') + '">' + gal + '</div>' + (f.hint ? '<div class="uk-text-meta">' + esc(f.hint) + '</div>' : '') + '</div></div>';
                }
            }).join('');
            pane.innerHTML = card(sec.label + '设置', '<form class="uk-form-stacked" onsubmit="return false">' +
                '<div class="uk-grid-small uk-child-width-1-2@m" uk-grid>' + form + '</div>' +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="btnSaveObj">保存' + esc(sec.label) + '</button></div></form>');
            refresh(pane);
            bindGalleryButtons(pane);
            var preview = (data.image || data.logo || data.light || data.favicon || '');
            if (preview) {
                var box = document.createElement('div');
                box.className = 'uk-margin-top';
                box.innerHTML = '<div class="uk-text-meta uk-margin-small-bottom">当前图片预览</div><img src="' + esc(preview) + '" style="max-width:240px;max-height:120px;border-radius:8px">';
                var cardBody = pane.querySelector('.uk-card-body');
                if (cardBody) cardBody.appendChild(box);
            }
            $('btnSaveObj').onclick = function () {
                var out = {};
                var fields = pane.querySelectorAll('[data-k]');
                for (var i = 0; i < fields.length; i++) {
                    var f = fields[i], k = f.getAttribute('data-k');
                    var def = defs.filter(function (d) { return d.key === k; })[0] || {};
                    if (def.type === 'switch') out[k] = f.value === '1';
                    else if (def.type === 'number') out[k] = parseInt(f.value, 10) || 0;
                    else out[k] = f.value;
                }
                api('content/objectSave', { key: active, data: JSON.stringify(out) }, function (r) { toast(r.msg); loadSection(); });
            };
        }

        function openItemForm(item, list) {
            var defs = CONTENT_FIELDS[active] || [];
            var sec = sections.filter(function (s) { return s.key === active; })[0] || {};
            var form = defs.map(function (f) {
                var v = item ? item[f.key] : (f.key === 'sort' ? list.length : (f.type === 'switch' ? f.key !== 'pinned' : (f.type === 'number' ? 0 : '')));
                if (f.type === 'switch') {
                    var onText = active === 'categories' && f.key === 'visible' ? '显示' : '启用';
                    var offText = active === 'categories' && f.key === 'visible' ? '隐藏' : '停用';
                    return '<div class="uk-margin"><label class="uk-form-label">' + esc(f.label) + '</label><div class="uk-form-controls"><select class="uk-select" data-k="' + f.key + '">' +
                        '<option value="1"' + (v ? ' selected' : '') + '>' + onText + '</option><option value="0"' + (!v ? ' selected' : '') + '>' + offText + '</option></select></div></div>';
                } else if (f.type === 'select') {
                    var opts = f.options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(v) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
                    return '<div class="uk-margin"><label class="uk-form-label">' + esc(f.label) + '</label><div class="uk-form-controls"><select class="uk-select" data-k="' + f.key + '">' + opts + '</select></div></div>';
                } else if (f.type === 'textarea') {
                    return '<div class="uk-margin"><label class="uk-form-label">' + esc(f.label) + '</label><div class="uk-form-controls"><textarea class="uk-textarea" rows="3" data-k="' + f.key + '">' + esc(v != null ? v : '') + '</textarea></div></div>';
                } else {
                    var gal = isImageField(f) ? galleryBtn(f.key) : '';
                    var prev = isImageField(f)
                        ? '<div class="uk-margin-small-top" data-preview-field="' + esc(f.key) + '">' + (v ? '<img src="' + esc(v) + '" alt="" style="max-width:180px;max-height:100px;border-radius:6px;border:1px solid #e5e7eb">' : '<span class="uk-text-meta">未设置图片</span>') + '</div>'
                        : '';
                    return '<div class="uk-margin"><label class="uk-form-label">' + esc(f.label) + '</label><div class="uk-form-controls"><div class="uk-flex uk-flex-middle uk-flex-wrap"><input class="uk-input" type="' + (f.type === 'number' ? 'number' : 'text') + '" data-k="' + f.key + '" value="' + esc(v != null ? v : '') + '">' + gal + '</div>' + (f.hint ? '<div class="uk-text-meta">' + esc(f.hint) + '</div>' : '') + prev + '</div></div>';
                }
            }).join('');
            modal((item ? '编辑' : '新增') + sec.label, '<form class="uk-form-stacked" onsubmit="return false">' +
                '<div class="uk-grid-small uk-child-width-1-2@m" uk-grid>' + form + '</div>' +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="btnSaveItem">保存</button> <button class="uk-button uk-button-default" id="btnCancelItem">取消</button></div></form>');
            bindGalleryButtons($('admModalBody'));
            $('btnCancelItem').onclick = closeModal;
            $('btnSaveItem').onclick = function () {
                var out = item ? JSON.parse(JSON.stringify(item)) : {};
                var fields = $('admModalBody').querySelectorAll('[data-k]');
                for (var i = 0; i < fields.length; i++) {
                    var f = fields[i], k = f.getAttribute('data-k');
                    var def = defs.filter(function (d) { return d.key === k; })[0] || {};
                    if (def.type === 'switch') out[k] = f.value === '1';
                    else if (def.type === 'number') out[k] = parseInt(f.value, 10) || 0;
                    else out[k] = f.value;
                }
                api('content/itemSave', { key: active, item: JSON.stringify(out) }, function (r) {
                    toast(r.msg); closeModal(); loadSection(); overview(function () {});
                });
            };
        }

        overview(function () { render(); });
    };
    }
    // 聚合页（原「前台内容」tab 形式）保留，供总览入口使用
    VIEWS.content = makeContentView(null);
    // 内容分区独立页：view 名与 section key 一致，菜单与路由据此直达
    VIEWS['ct-categories'] = makeContentView('categories');
    VIEWS['ct-banners'] = makeContentView('banners');
    /* ===== 应用链接专用页：一键导入（弹窗配置/编辑/排序）+ 紧凑列表 + 移动端卡片 ===== */
    var PL_ICONS = null, PL_ICON_MAP = null, PL_ICON_PENDING = null, PL_ICON_FETCH = null;
    function loadPlatformIcons(cb) {
        if (PL_ICONS) { cb(PL_ICONS); return; }
        if (!PL_ICON_FETCH) {
            PL_ICON_FETCH = fetch('/static/platform-icons/index.json', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
                .then(function (r) { return r.json(); })
                .then(function (j) {
                    PL_ICONS = (j && j.icons) || [];
                    PL_ICON_MAP = {};
                    PL_ICONS.forEach(function (ic) { PL_ICON_MAP[ic.key] = ic; });
                    return PL_ICONS;
                })
                .catch(function () { PL_ICONS = []; PL_ICON_MAP = {}; return PL_ICONS; });
        }
        PL_ICON_FETCH.then(function (list) { cb(list); });
    }
    function plIconByUrl(url) {
        if (!PL_ICONS || !url) return null;
        var host = '';
        try { host = (new URL(url, location.origin)).hostname.toLowerCase(); } catch (e) { host = String(url).toLowerCase(); }
        host = host.replace(/^www\./, '');
        for (var i = 0; i < PL_ICONS.length; i++) {
            var ds = PL_ICONS[i].domains || [];
            for (var j = 0; j < ds.length; j++) {
                var d = String(ds[j]).toLowerCase();
                if (host === d || host.slice(-(d.length + 1)) === '.' + d) return PL_ICONS[i];
            }
        }
        return null;
    }
    function plIconByName(name) {
        if (!PL_ICONS || !name) return null;
        var n = String(name).trim().toLowerCase().replace(/\s+/g, '');
        if (!n) return null;
        var i, k, ic, al;
        for (i = 0; i < PL_ICONS.length; i++) {
            ic = PL_ICONS[i];
            if (String(ic.name).toLowerCase().replace(/\s+/g, '') === n || String(ic.key).toLowerCase() === n) return ic;
        }
        for (i = 0; i < PL_ICONS.length; i++) {
            ic = PL_ICONS[i];
            al = ic.aliases || [];
            for (k = 0; k < al.length; k++) if (String(al[k]).toLowerCase().replace(/\s+/g, '') === n) return ic;
        }
        var best = null, bestLen = 0;
        for (i = 0; i < PL_ICONS.length; i++) {
            ic = PL_ICONS[i];
            var names = [String(ic.name).toLowerCase()].concat((ic.aliases || []).map(function (x) { return String(x).toLowerCase(); }));
            for (k = 0; k < names.length; k++) {
                var nm = names[k].replace(/\s+/g, '');
                if (nm.length >= 2 && n.indexOf(nm) >= 0 && nm.length > bestLen) { best = ic; bestLen = nm.length; }
            }
        }
        return best;
    }
    function plIconKeyOfUrl(url) {
        if (!url || !PL_ICONS) return '';
        for (var i = 0; i < PL_ICONS.length; i++) if (PL_ICONS[i].url === url) return PL_ICONS[i].key;
        return '';
    }
    function renderPlatformIconGrid(gridId, q, onPick) {
        var grid = $(gridId); if (!grid) return;
        loadPlatformIcons(function (icons) {
            var nq = String(q || '').trim().toLowerCase();
            var list = icons.filter(function (ic) {
                if (!nq) return true;
                var hay = (ic.name + ' ' + ic.key + ' ' + (ic.aliases || []).join(' ') + ' ' + (ic.domains || []).join(' ')).toLowerCase();
                return hay.indexOf(nq) >= 0;
            });
            if (!list.length) { grid.innerHTML = '<div class="uk-text-center uk-text-meta uk-padding-small">没有匹配的图标，可点上方「从图库选择」</div>'; return; }
            grid.innerHTML = '<div class="pl-ico-grid">' + list.map(function (ic) {
                return '<button type="button" class="pl-ico-cell" data-ico-url="' + esc(ic.url) + '" title="' + esc(ic.name) + '">' +
                    '<img src="' + esc(ic.url) + '" alt="' + esc(ic.name) + '" loading="lazy">' +
                    '<span>' + esc(ic.name) + '</span></button>';
            }).join('') + '</div>';
            var cells = grid.querySelectorAll('[data-ico-url]');
            for (var i = 0; i < cells.length; i++) cells[i].onclick = function () {
                if (onPick) onPick(this.getAttribute('data-ico-url'));
            };
        });
    }
    function openPlatformIconPicker(onPick) {
        var modalEl = $('platIconPicker');
        if (!modalEl) { openGalleryPicker(onPick); return; }
        PL_ICON_PENDING = onPick;
        var qEl = $('pipQ');
        if (qEl) qEl.value = '';
        var pick = function (url) { ui().modal(modalEl).hide(); if (PL_ICON_PENDING) PL_ICON_PENDING(url); };
        renderPlatformIconGrid('pipGrid', '', pick);
        if (qEl) qEl.oninput = function () { renderPlatformIconGrid('pipGrid', this.value, pick); };
        var gal = $('pipGallery');
        if (gal) gal.onclick = function () { ui().modal(modalEl).hide(); openGalleryPicker(function (url) { if (PL_ICON_PENDING) PL_ICON_PENDING(url); }); };
        ui().modal(modalEl).show();
    }

    VIEWS['ct-platforms'] = function (el) {
        var S = { list: [], q: '', page: 1, limit: 20, sel: {} };
        el.innerHTML = '<div class="uk-text-center uk-padding-small"><span uk-spinner></span></div>';

        function load() {
            api('content/section', { key: 'platforms' }, function (res) {
                S.list = res.data || [];
                render();
            });
        }
        function filtered() {
            var q = S.q.trim().toLowerCase();
            if (!q) return S.list.slice();
            return S.list.filter(function (x) {
                return (String(x.name || '') + ' ' + String(x.url || '')).toLowerCase().indexOf(q) >= 0;
            });
        }
        function selIds() { return Object.keys(S.sel).filter(function (k) { return !!S.sel[k]; }); }
        function isOn(x) { return x.enabled !== false && x.enabled != 0 && x.enabled !== '0'; }

        function render() {
            var enabledCount = S.list.filter(isOn).length;
            var pinnedCount = S.list.filter(function (x) { return !!x.pinned; }).length;
            el.innerHTML = '<div class="uk-flex uk-flex-middle uk-flex-wrap pl-bar">' +
                '<button type="button" class="uk-button uk-button-primary uk-button-small" id="plImport">' + icon('cloud-upload') + ' 一键导入</button>' +
                '<button type="button" class="uk-button uk-button-default uk-button-small" id="plAdd">' + icon('plus') + ' 新增</button>' +
                '<span id="plBatch" class="pl-batch"></span>' +
                '<span class="uk-text-meta pl-stat">共 ' + S.list.length + ' · 启用 ' + enabledCount + ' · 置顶 ' + pinnedCount + '</span>' +
                '<div class="uk-margin-auto-left pl-search"><input class="uk-input uk-form-small" id="plQ" type="search" placeholder="搜索名称 / 链接" value="' + esc(S.q) + '"></div>' +
                '</div><div id="plBox"></div>';
            refresh(el);
            $('plImport').onclick = openPlatformImport;
            $('plAdd').onclick = function () { openPlatformForm(null); };
            var qt = null;
            $('plQ').oninput = function () {
                clearTimeout(qt);
                var v = this.value;
                qt = setTimeout(function () { S.q = v; S.page = 1; renderBody(); }, 150);
            };
            renderBody();
            syncBatch();
        }

        function syncBatch() {
            var bar = $('plBatch'); if (!bar) return;
            var ids = selIds();
            bar.innerHTML = ids.length
                ? '<span class="uk-text-meta">已选 ' + ids.length + '</span>' +
                  '<button type="button" class="uk-button uk-button-default uk-button-small" data-batch="enable">启用</button>' +
                  '<button type="button" class="uk-button uk-button-default uk-button-small" data-batch="disable">停用</button>' +
                  '<button type="button" class="uk-button uk-button-default uk-button-small" data-batch="pin">置顶</button>' +
                  '<button type="button" class="uk-button uk-button-default uk-button-small" data-batch="unpin">取消置顶</button>' +
                  '<button type="button" class="uk-button uk-button-default uk-button-small uk-text-danger" data-batch="delete">删除</button>'
                : '';
            refresh(bar);
            var btns = bar.querySelectorAll('[data-batch]');
            for (var i = 0; i < btns.length; i++) btns[i].onclick = function () {
                var act = this.getAttribute('data-batch'), ids = selIds();
                if (!ids.length) return;
                if (act === 'delete' && !window.confirm('确定删除选中的 ' + ids.length + ' 项吗？此操作不可恢复。')) return;
                api('content/batch', { key: 'platforms', ids: JSON.stringify(ids), action: act }, function (r) {
                    toast(r.msg || '已处理'); S.sel = {}; load();
                });
            };
        }

        function thumb(x) {
            var url = x.logo || '';
            if (url) return '<img class="pl-thumb" src="' + esc(url) + '" alt="" loading="lazy">';
            var ch = (String(x.name || '?').trim().charAt(0) || '?').toUpperCase();
            return '<span class="pl-thumb pl-thumb-ph">' + esc(ch) + '</span>';
        }
        function tagHtml(x) { return x.tag ? '<span class="uk-label pl-tag">' + esc(x.tag) + '</span>' : ''; }
        function pinHtml(x) { return x.pinned ? '<span class="pl-pin">顶</span>' : ''; }

        function tableRow(x, absIdx) {
            var on = isOn(x), id = esc(x.id);
            return '<tr data-id="' + id + '"' + (on ? '' : ' class="pl-row-off"') + '>' +
                '<td class="uk-table-shrink"><input class="uk-checkbox" type="checkbox" data-ck="' + id + '"' + (S.sel[x.id] ? ' checked' : '') + '></td>' +
                '<td class="uk-table-shrink uk-text-meta">' + (absIdx + 1) + '</td>' +
                '<td class="pl-cell-main"><div class="pl-main" data-pact="edit" data-id="' + id + '">' + thumb(x) +
                    '<div class="pl-main-txt"><div class="pl-name">' + pinHtml(x) + esc(x.name || '未命名') + tagHtml(x) + '</div>' +
                    '<div class="pl-url">' + esc(x.url || '') + '</div></div></div></td>' +
                '<td class="uk-table-shrink pl-col-sort"><button type="button" class="pl-mini" data-pact="up" data-id="' + id + '" title="上移">' + icon('arrow-up') + '</button>' +
                    '<button type="button" class="pl-mini" data-pact="down" data-id="' + id + '" title="下移">' + icon('arrow-down') + '</button></td>' +
                '<td class="uk-table-shrink"><a href="#" class="pl-state ' + (on ? 'on' : 'off') + '" data-pact="toggle" data-id="' + id + '">' + (on ? '启用' : '停用') + '</a></td>' +
                '<td class="uk-table-shrink uk-text-right pl-ops">' +
                    '<a href="#" class="pl-op" data-pact="edit" data-id="' + id + '">编辑</a>' +
                    '<a href="#" class="pl-op uk-text-danger" data-pact="del" data-id="' + id + '">删除</a>' +
                '</td></tr>';
        }
        function cardHtml(x, absIdx) {
            var on = isOn(x), id = esc(x.id);
            return '<div class="pl-card' + (on ? '' : ' pl-off') + '" data-id="' + id + '">' +
                '<input class="uk-checkbox pl-card-ck" type="checkbox" data-ck="' + id + '"' + (S.sel[x.id] ? ' checked' : '') + '>' +
                '<div class="pl-card-main" data-pact="edit" data-id="' + id + '">' + thumb(x) +
                    '<div class="pl-card-txt"><div class="pl-card-name">' + pinHtml(x) + esc(x.name || '未命名') + tagHtml(x) + '</div>' +
                    '<div class="pl-card-url">' + esc(x.url || '') + '</div></div>' +
                    '<span class="pl-card-state ' + (on ? 'on' : 'off') + '" data-pact="toggle" data-id="' + id + '">' + (on ? '启用' : '停用') + '</span></div>' +
                '<div class="pl-card-op">' +
                    '<button type="button" class="pl-mini" data-pact="up" data-id="' + id + '" title="上移">' + icon('arrow-up') + '</button>' +
                    '<button type="button" class="pl-mini" data-pact="down" data-id="' + id + '" title="下移">' + icon('arrow-down') + '</button>' +
                '</div></div>';
        }

        function renderBody() {
            var box = $('plBox'); if (!box) return;
            var all = filtered();
            var total = all.length;
            var limit = S.limit === 0 ? 0 : S.limit;
            var pages = limit > 0 ? Math.max(1, Math.ceil(total / limit)) : 1;
            if (S.page > pages) S.page = pages;
            if (S.page < 1) S.page = 1;
            var slice = limit > 0 ? all.slice((S.page - 1) * limit, S.page * limit) : all;
            var offset = limit > 0 ? (S.page - 1) * limit : 0;
            var emptyTip = S.q ? '没有匹配「' + esc(S.q) + '」的应用链接' : '暂无应用链接，点击右上角「一键导入」批量上架';

            var tableHtml = '<div class="pl-table-wrap"><table class="uk-table uk-table-small uk-table-divider uk-table-middle pl-table">' +
                '<thead><tr>' +
                '<th class="uk-table-shrink"><input class="uk-checkbox" type="checkbox" id="plCkAll" title="全选本页"></th>' +
                '<th class="uk-table-shrink">#</th>' +
                '<th>应用（图标 / 名称 / 链接）</th>' +
                '<th class="uk-table-shrink pl-col-sort">排序</th>' +
                '<th class="uk-table-shrink">状态</th>' +
                '<th class="uk-table-shrink uk-text-right">操作</th>' +
                '</tr></thead><tbody>' +
                (slice.map(function (x, i) { return tableRow(x, offset + i); }).join('') ||
                    '<tr><td colspan="6" class="uk-text-center uk-text-meta uk-padding">' + emptyTip + '</td></tr>') +
                '</tbody></table></div>';
            var cardsHtml = '<div class="pl-cards">' + (slice.map(function (x, i) { return cardHtml(x, offset + i); }).join('') ||
                '<div class="uk-text-center uk-text-meta uk-padding-small">' + emptyTip + '</div>') + '</div>';
            box.innerHTML = '<div class="uk-card uk-card-default pl-card-box">' + tableHtml + cardsHtml +
                '<div class="pl-pager">' + pagerHtml({ id: 'plPager', total: total, page: S.page, limit: limit, sizes: [20, 50, 100, 0] }) + '</div></div>';
            refresh(box);
            bindPager(box, {
                id: 'plPager', total: total, page: S.page, limit: limit,
                onChange: function (p, l) { S.page = p; S.limit = l; renderBody(); }
            });

            var ckAll = $('plCkAll');
            var cks = box.querySelectorAll('[data-ck]');
            if (ckAll) ckAll.onchange = function () {
                for (var i = 0; i < cks.length; i++) {
                    cks[i].checked = ckAll.checked;
                    S.sel[cks[i].getAttribute('data-ck')] = ckAll.checked;
                }
                syncBatch();
            };
            for (var i = 0; i < cks.length; i++) cks[i].onchange = function () {
                S.sel[this.getAttribute('data-ck')] = this.checked;
                syncBatch();
            };
            var acts = box.querySelectorAll('[data-pact]');
            for (var j = 0; j < acts.length; j++) acts[j].onclick = function (e) {
                e.preventDefault(); e.stopPropagation();
                var act = this.getAttribute('data-pact');
                var id = this.getAttribute('data-id');
                var idx = -1;
                for (var k = 0; k < S.list.length; k++) { if (String(S.list[k].id) === String(id)) { idx = k; break; } }
                if (idx < 0) return;
                var item = S.list[idx];
                if (act === 'edit') { openPlatformForm(item); return; }
                if (act === 'del') {
                    confirmDelete('删除「' + (item.name || '未命名') + '」？', function () {
                        api('content/itemDelete', { key: 'platforms', id: item.id }, function (r) { toast(r.msg || '已删除'); load(); });
                    });
                    return;
                }
                if (act === 'toggle') {
                    var toOn = !isOn(item);
                    api('content/batch', { key: 'platforms', ids: JSON.stringify([item.id]), action: toOn ? 'enable' : 'disable' }, function () {
                        toast(toOn ? '已启用' : '已停用'); load();
                    });
                    return;
                }
                if (act === 'up' || act === 'down') {
                    var j2 = act === 'up' ? idx - 1 : idx + 1;
                    if (j2 < 0 || j2 >= S.list.length) { toast(act === 'up' ? '已经是第一个' : '已经是最后一个', 'warning'); return; }
                    var ordered = S.list.map(function (o) { return Object.assign({}, o); });
                    var a = ordered[idx], b = ordered[j2];
                    ordered[idx] = b; ordered[j2] = a;
                    if (!!a.pinned !== !!b.pinned) { ordered[idx].pinned = !!a.pinned; ordered[j2].pinned = !!b.pinned; }
                    var order = ordered.map(function (it) { return { id: it.id, pinned: !!it.pinned }; });
                    api('content/itemReorder', { key: 'platforms', order: JSON.stringify(order) }, function () { toast('已调整排序'); load(); });
                }
            };
        }

        /* ---------- 新增 / 编辑单条应用链接 ---------- */
        function openPlatformForm(item) {
            var isNew = !item;
            var d = item ? Object.assign({}, item) : { enabled: true, pinned: false, sort: S.list.length };
            var logoSrc = d.logo || '';
            var html = '<form class="uk-form-stacked pl-form" onsubmit="return false">' +
                '<div class="pl-form-grid">' +
                '<div><label class="uk-form-label">平台名称</label><input class="uk-input uk-form-small" id="pfName" value="' + esc(d.name || '') + '" maxlength="60"></div>' +
                '<div><label class="uk-form-label">跳转链接</label><input class="uk-input uk-form-small" id="pfUrl" value="' + esc(d.url || '') + '" placeholder="https://"></div>' +
                '<div class="pl-form-full"><label class="uk-form-label">平台图标</label>' +
                    '<div class="pl-logo-row"><span id="pfPrev" class="pl-logo-prev">' + (logoSrc ? '<img src="' + esc(logoSrc) + '" alt="">' : '<span class="pl-thumb pl-thumb-ph">?</span>') + '</span>' +
                    '<input class="uk-input uk-form-small" id="pfLogo" value="' + esc(logoSrc) + '" placeholder="点右侧按钮从素材库选择，或粘贴图片地址">' +
                    '<button type="button" class="uk-button uk-button-small uk-button-default" id="pfPickIcon">' + icon('image') + ' 选平台图标</button>' +
                    '<button type="button" class="uk-button uk-button-small uk-button-default" id="pfPickGal">图库</button>' +
                    '<button type="button" class="uk-button uk-button-small uk-button-primary" id="pfUpload">' + icon('upload') + ' 上传</button></div>' +
                    '<div class="uk-text-meta">「选平台图标」内置常见平台图标素材，点一下即可套用</div></div>' +
                '<div><label class="uk-form-label">角标文字</label><input class="uk-input uk-form-small" id="pfTag" value="' + esc(d.tag || '') + '" placeholder="如：推荐 / 热门"></div>' +
                '<div><label class="uk-form-label">角标配色</label><select class="uk-select uk-form-small" id="pfTagColor">' +
                    [['', '默认'], ['premium', '高级金'], ['hot', '热门红'], ['official', '官方蓝']].map(function (o) {
                        return '<option value="' + o[0] + '"' + (String(d.tagColor || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
                    }).join('') + '</select></div>' +
                '<div><label class="uk-form-label">按钮文字</label><input class="uk-input uk-form-small" id="pfCta" value="' + esc(d.ctaText || '') + '" placeholder="如：点击进入"></div>' +
                '<div><label class="uk-form-label">排序（越小越靠前）</label><input class="uk-input uk-form-small" type="number" id="pfSort" value="' + esc(d.sort != null ? d.sort : 0) + '"></div>' +
                '<div class="pl-form-full"><label class="uk-form-label">描述</label><input class="uk-input uk-form-small" id="pfDesc" value="' + esc(d.description || '') + '"></div>' +
                '<div><label class="uk-form-label">置顶</label><div><label class="pl-check"><input class="uk-checkbox" type="checkbox" id="pfPinned"' + (d.pinned ? ' checked' : '') + '> 置顶优先显示</label></div></div>' +
                '<div><label class="uk-form-label">状态</label><div><label class="pl-check"><input class="uk-checkbox" type="checkbox" id="pfEnabled"' + (isOn(d) ? ' checked' : '') + '> 启用</label></div></div>' +
                '</div>' +
                '<div class="uk-margin-top uk-flex uk-flex-middle uk-flex-wrap pl-form-foot">' +
                '<button type="button" class="uk-button uk-button-primary uk-button-small" id="pfSave">保存</button>' +
                '<button type="button" class="uk-button uk-button-default uk-button-small" id="pfCancel">取消</button>' +
                (isNew ? '' : '<button type="button" class="uk-button uk-button-default uk-button-small uk-text-danger uk-margin-auto-left" id="pfDel">删除此平台</button>') +
                '</div></form>';
            modal(isNew ? '新增应用链接' : '编辑应用链接', html, { width: 'min(700px, 96vw)' });
            function setLogo(url) {
                $('pfLogo').value = url || '';
                $('pfPrev').innerHTML = url ? '<img src="' + esc(url) + '" alt="">' : '<span class="pl-thumb pl-thumb-ph">?</span>';
            }
            $('pfLogo').oninput = function () { setLogo(this.value.trim()); };
            $('pfPickIcon').onclick = function () { openPlatformIconPicker(function (url) { setLogo(url); }); };
            $('pfPickGal').onclick = function () { openGalleryPicker(function (url) { setLogo(url); }); };
            $('pfUpload').onclick = function () {
                var picker = document.createElement('input');
                picker.type = 'file';
                picker.accept = 'image/jpeg,image/png,image/webp,image/avif,image/gif';
                picker.style.display = 'none';
                document.body.appendChild(picker);
                picker.onchange = function () {
                    if (!picker.files || !picker.files[0]) { picker.remove(); return; }
                    var fd = new FormData();
                    fd.append('file', picker.files[0]);
                    fd.append('dir', 'common');
                    toast('正在上传…');
                    apiForm('image/upload', fd, function (res) {
                        setLogo(res.path || res.url || ''); toast('上传成功'); picker.remove();
                    }, function (err) {
                        toast((err && (err.msg || err.message)) || '上传失败', 'danger'); picker.remove();
                    });
                };
                picker.click();
            };
            $('pfCancel').onclick = closeModal;
            if ($('pfDel')) $('pfDel').onclick = function () {
                confirmDelete('删除「' + (d.name || '未命名') + '」？', function () {
                    api('content/itemDelete', { key: 'platforms', id: d.id }, function (r) { toast(r.msg || '已删除'); closeModal(); load(); });
                });
            };
            $('pfSave').onclick = function () {
                var name = $('pfName').value.trim();
                var url = $('pfUrl').value.trim();
                if (!url || !/^https?:\/\//i.test(url)) { toast('跳转链接需以 http:// 或 https:// 开头', 'danger'); return; }
                if (!name) name = url.replace(/^https?:\/\//i, '').split('/')[0];
                var out = Object.assign({}, d, {
                    name: name, url: url, logo: $('pfLogo').value.trim(),
                    tag: $('pfTag').value.trim(), tagColor: $('pfTagColor').value,
                    ctaText: $('pfCta').value.trim(), description: $('pfDesc').value.trim(),
                    sort: parseInt($('pfSort').value, 10) || 0,
                    pinned: $('pfPinned').checked, enabled: $('pfEnabled').checked
                });
                api('content/itemSave', { key: 'platforms', item: JSON.stringify(out) }, function (r) {
                    toast(r.msg || '保存成功'); closeModal(); load();
                });
            };
            refresh($('admModalBody'));
        }

        /* ---------- 一键导入：粘贴 → 解析识别 → 弹窗内配置编辑 → 一键上架 ---------- */
        function openPlatformImport() {
            var rows = [];
            var html = '<div class="pl-imp">' +
                '<div class="pl-imp-tabs" id="plImpTabs">' +
                '<button type="button" class="pl-imp-tab on" data-itab="text">' + icon('pencil') + ' 粘贴链接导入</button>' +
                '<button type="button" class="pl-imp-tab" data-itab="remote">' + icon('link') + ' 同系统 / 接口导入</button>' +
                '</div>' +
                '<div id="plImpPaneText">' +
                '<textarea class="uk-textarea pl-imp-ta" id="plImpText" rows="4" placeholder="每行一条，支持以下写法（自动识别平台名称与图标）：&#10;抖音 https://www.douyin.com&#10;PG电子|https://www.pgsoft.com|1&#10;https://www.bbin.com&#10;1. 腾讯视频 https://v.qq.com"></textarea>' +
                '<div class="uk-flex uk-flex-middle uk-flex-wrap pl-imp-tools">' +
                '<button type="button" class="uk-button uk-button-secondary uk-button-small" id="plImpParse">' + icon('bolt') + ' 解析并识别</button>' +
                '<button type="button" class="uk-button uk-button-default uk-button-small" id="plImpClear">清空</button>' +
                '<span class="uk-text-meta" id="plImpHint">粘贴链接后点「解析并识别」，可识别平台名并自动匹配图标</span>' +
                '</div>' +
                '</div>' +
                '<div id="plImpPaneRemote" hidden>' +
                '<div class="pl-imp-src">' +
                '<input class="uk-input pl-imp-src-url" id="plSrcUrl" placeholder="对方站点地址，如 https://www.example.com">' +
                '<select class="uk-select pl-imp-src-ep" id="plSrcEp">' +
                '<option value="auto">自动检测（同系统优先）</option>' +
                '<option value="site-config">同系统 · 站点配置接口</option>' +
                '<option value="home">同系统 · 首页数据接口</option>' +
                '<option value="custom">自定义 / 已知接口</option>' +
                '</select>' +
                '<button type="button" class="uk-button uk-button-secondary" id="plSrcDetect">' + icon('bolt') + ' 检测并拉取</button>' +
                '</div>' +
                '<input class="uk-input uk-form-small pl-imp-src-custom" id="plSrcCustom" placeholder="接口路径或完整地址，如 /api/public/site-config 或 https://example.com/api/platforms" hidden>' +
                '<div class="uk-text-meta pl-imp-src-tip">先检测对方站点是否为同系统（酷客导航）或已知兼容接口；检测通过后自动把对方的平台链接拉取到下方列表，可改名称 / 图标 / 顺序后再一键上架</div>' +
                '<div id="plSrcResult"></div>' +
                '</div>' +
                '<div id="plImpListWrap" class="pl-imp-wrap" hidden>' +
                '<div class="pl-imp-head"><span>#</span><span>图标</span><span>平台名称</span><span>链接</span><span>顺序</span><span></span></div>' +
                '<div id="plImpList" class="pl-imp-list"></div>' +
                '</div>' +
                '<div class="pl-imp-opts uk-flex uk-flex-middle uk-flex-wrap">' +
                '<label class="uk-text-small">重复链接 <select class="uk-select uk-form-small" id="plImpMode"><option value="merge">更新已有</option><option value="skip">跳过</option></select></label>' +
                '<label class="uk-text-small">排序 <select class="uk-select uk-form-small" id="plImpOrder"><option value="front">按输入顺序排最前</option><option value="end">按输入顺序追加末尾</option></select></label>' +
                '</div>' +
                '<div class="uk-flex uk-flex-middle uk-flex-wrap pl-imp-foot">' +
                '<button type="button" class="uk-button uk-button-primary" id="plImpSubmit" disabled>一键上架</button>' +
                '<button type="button" class="uk-button uk-button-default" id="plImpCancel">取消</button>' +
                '<span class="uk-text-meta" id="plImpErr"></span>' +
                '</div></div>';
            modal('一键导入平台', html, { width: 'min(1040px, 96vw)' });
            var ta = $('plImpText'), wrap = $('plImpListWrap'), listEl = $('plImpList');
            var hint = $('plImpHint'), submit = $('plImpSubmit');

            function renderRows() {
                wrap.hidden = !rows.length;
                submit.disabled = !rows.length;
                submit.textContent = rows.length ? ('一键上架 ' + rows.length + ' 个平台') : '一键上架';
                listEl.innerHTML = rows.map(function (r, i) {
                    var ch = (String(r.name || '?').trim().charAt(0) || '?').toUpperCase();
                    return '<div class="pl-imp-row" data-i="' + i + '">' +
                        '<span class="pl-imp-no">' + (i + 1) + '</span>' +
                        '<button type="button" class="pl-imp-ico" data-ipick="' + i + '" title="点击选择平台图标">' +
                            (r.logo ? '<img src="' + esc(r.logo) + '" alt="">' : '<span class="pl-thumb-ph">' + esc(ch) + '</span>') + '</button>' +
                        '<input class="uk-input uk-form-small pl-imp-name" data-if="name" data-i="' + i + '" value="' + esc(r.name || '') + '" placeholder="平台名称">' +
                        '<input class="uk-input uk-form-small pl-imp-url" data-if="url" data-i="' + i + '" value="' + esc(r.url || '') + '" placeholder="https://">' +
                        '<span class="pl-imp-ord">' +
                            '<button type="button" class="pl-mini" data-imove="-1" data-i="' + i + '" title="上移">' + icon('arrow-up') + '</button>' +
                            '<button type="button" class="pl-mini" data-imove="1" data-i="' + i + '" title="下移">' + icon('arrow-down') + '</button>' +
                        '</span>' +
                        '<button type="button" class="pl-mini uk-text-danger pl-imp-rm" data-irm="' + i + '" title="移除">' + icon('trash') + '</button>' +
                        '</div>';
                }).join('');
                refresh(listEl);
                var icos = listEl.querySelectorAll('[data-ipick]');
                for (var i = 0; i < icos.length; i++) icos[i].onclick = function () {
                    var idx = parseInt(this.getAttribute('data-ipick'), 10);
                    openPlatformIconPicker(function (url) { if (rows[idx]) { rows[idx].logo = url; renderRows(); } });
                };
                var ins = listEl.querySelectorAll('[data-if]');
                for (var j = 0; j < ins.length; j++) {
                    ins[j].oninput = function () {
                        var idx = parseInt(this.getAttribute('data-i'), 10), f = this.getAttribute('data-if');
                        if (rows[idx]) rows[idx][f] = this.value;
                    };
                    ins[j].onblur = function () {
                        var idx = parseInt(this.getAttribute('data-i'), 10), f = this.getAttribute('data-if');
                        if (!rows[idx] || rows[idx].logo) return;
                        var ic = f === 'name' ? plIconByName(rows[idx].name) : plIconByUrl(rows[idx].url);
                        if (!ic && f === 'name') ic = plIconByUrl(rows[idx].url);
                        if (!ic && f === 'url') ic = plIconByName(rows[idx].name);
                        if (ic) { rows[idx].logo = ic.url; renderRows(); }
                    };
                }
                var mv = listEl.querySelectorAll('[data-imove]');
                for (var k = 0; k < mv.length; k++) mv[k].onclick = function () {
                    var idx = parseInt(this.getAttribute('data-i'), 10), dir = parseInt(this.getAttribute('data-imove'), 10);
                    var j2 = idx + dir;
                    if (j2 < 0 || j2 >= rows.length) return;
                    var tmp = rows[idx]; rows[idx] = rows[j2]; rows[j2] = tmp;
                    renderRows();
                };
                var rms = listEl.querySelectorAll('[data-irm]');
                for (var m = 0; m < rms.length; m++) rms[m].onclick = function () {
                    rows.splice(parseInt(this.getAttribute('data-irm'), 10), 1);
                    renderRows();
                };
            }

            function parseInput() {
                loadPlatformIcons(function () {
                    var lines = String(ta.value || '').split(/\r?\n/);
                    var out = [], hasSort = false;
                    lines.forEach(function (raw, li) {
                        var line = String(raw || '').trim();
                        if (!line || line.charAt(0) === '#') return;
                        var explicitOrder = null;
                        var m = line.match(/^(\d{1,4})\s*[\.、\)\]]\s+/);
                        if (m) { explicitOrder = parseInt(m[1], 10); line = line.slice(m[0].length).trim(); }
                        var url = '', name = '';
                        var mu = line.match(/https?:\/\/[^\s|,，;；]+/i);
                        if (mu) {
                            url = mu[0];
                            name = (line.slice(0, mu.index) + ' ' + line.slice(mu.index + url.length)).trim();
                        } else {
                            var parts = line.split(/\s+/);
                            var last = parts[parts.length - 1];
                            if (parts.length > 1 && /^[a-z0-9-]+(\.[a-z0-9-]+)+([\/?#].*)?$/i.test(last)) {
                                url = 'https://' + last;
                                name = parts.slice(0, -1).join(' ');
                            } else if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([\/?#].*)?$/i.test(line)) {
                                url = 'https://' + line;
                            }
                        }
                        if (!url) return;
                        name = name.replace(/^[|,，:：\-\s]+|[|,，:：\s]+$/g, '').trim();
                        var sortVal = explicitOrder;
                        if (/[|,，]/.test(name)) {
                            var segs = name.split(/[|,，]+/).map(function (s) { return s.trim(); }).filter(Boolean);
                            if (segs.length) {
                                name = segs[0];
                                if (segs.length > 1 && /^\d+$/.test(segs[1])) sortVal = parseInt(segs[1], 10);
                            }
                        }
                        var ic = plIconByUrl(url) || plIconByName(name);
                        if (!name && ic) name = ic.name;
                        out.push({ name: name || '', url: url, logo: ic ? ic.url : '', _ord: sortVal, _seq: li });
                        if (sortVal != null) hasSort = true;
                    });
                    if (hasSort) {
                        out.sort(function (a, b) {
                            var oa = a._ord == null ? 1e9 : a._ord, ob = b._ord == null ? 1e9 : b._ord;
                            return (oa - ob) || (a._seq - b._seq);
                        });
                    }
                    var truncated = out.length > 300;
                    rows = out.slice(0, 300);
                    hint.textContent = rows.length
                        ? ('已解析 ' + rows.length + ' 条' + (truncated ? '（超出 300 条的部分已截断）' : '，可点图标更换、改名称或调整顺序'))
                        : '未识别到有效链接，请检查格式（需包含 https:// 开头的链接）';
                    renderRows();
                });
            }

            $('plImpParse').onclick = parseInput;
            $('plImpClear').onclick = function () { ta.value = ''; rows = []; hint.textContent = '粘贴链接后点「解析并识别」'; $('plImpErr').textContent = ''; renderRows(); };
            $('plImpCancel').onclick = closeModal;

            /* ---- 分支：同系统 / 已知接口 检测拉取 ---- */
            var tabs = $('plImpTabs').querySelectorAll('[data-itab]');
            function switchTab(name) {
                for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('on', tabs[i].getAttribute('data-itab') === name);
                $('plImpPaneText').hidden = name !== 'text';
                $('plImpPaneRemote').hidden = name !== 'remote';
                $('plImpErr').textContent = '';
            }
            for (var ti = 0; ti < tabs.length; ti++) tabs[ti].onclick = function () { switchTab(this.getAttribute('data-itab')); };
            $('plSrcEp').onchange = function () {
                var isCustom = this.value === 'custom';
                $('plSrcCustom').hidden = !isCustom;
                if (isCustom) $('plSrcCustom').focus();
            };
            var srcBtn = $('plSrcDetect'), srcRes = $('plSrcResult');
            function srcState(cls, msg) {
                srcRes.innerHTML = '<div class="pl-src-state ' + cls + '">' + msg + '</div>';
                refresh(srcRes);
            }
            function detectSource() {
                var site = $('plSrcUrl').value.trim();
                var ep = $('plSrcEp').value;
                var custom = $('plSrcCustom').value.trim();
                if (!site) { toast('请输入对方站点地址', 'warning'); $('plSrcUrl').focus(); return; }
                if (ep === 'custom' && !custom) { toast('请填写自定义接口路径或完整地址', 'warning'); $('plSrcCustom').focus(); return; }
                srcBtn.disabled = true;
                srcState('loading', '<span uk-spinner ratio="0.7"></span> 正在检测接口并拉取平台…');
                api('content/platformDetect', { url: site, endpoint: ep, custom: custom }, function (r) {
                    srcBtn.disabled = false;
                    var d = r.data || {};
                    var items = d.items || [];
                    if (!items.length) {
                        srcState('err', icon('warning') + ' 检测通过，但对方站点未返回可导入的平台链接');
                        return;
                    }
                    loadPlatformIcons(function () {
                        rows = items.slice(0, 300).map(function (it) {
                            var ic = it.logo ? null : (plIconByUrl(it.url) || plIconByName(it.name));
                            return {
                                name: it.name || '', url: it.url || '', logo: it.logo || (ic ? ic.url : ''),
                                description: it.description || '', tag: it.tag || '',
                                tagColor: it.tagColor || '', ctaText: it.ctaText || '',
                                _srcLogo: it.logo || ''
                            };
                        });
                        $('plImpErr').textContent = '';
                        hint.textContent = '已从「' + ((d.system && d.system.name) || '接口') + '」拉取 ' + rows.length + ' 条' + (d.truncated ? '（超出 300 条的部分已截断）' : '，可修改后一键上架');
                        renderRows();
                        localizeRemoteLogos(String(d.endpoint || site), d);
                    });
                }, function (err) {
                    srcBtn.disabled = false;
                    srcState('err', icon('close') + ' 检测未通过：' + esc((err && (err.msg || err.message)) || '请检查站点地址或接口是否正确'));
                });
            }
            srcBtn.onclick = detectSource;
            $('plSrcUrl').onkeydown = $('plSrcCustom').onkeydown = function (e) {
                if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); detectSource(); }
            };

            /* 检测通过后：把对方的远端图标下载到本站，失败则保留原地址 */
            var srcBusy = false;
            function localizeRemoteLogos(referer, d) {
                var base = '检测通过：' + esc((d.system && d.system.name) || '兼容接口') + ' · 识别到 ' + rows.length + ' 个平台' +
                    (d.site_name ? ' · ' + esc(d.site_name) : '') +
                    '<div class="pl-src-ep">' + esc(d.endpoint || '') + '</div>';
                var urls = [], seen = {};
                rows.forEach(function (row) {
                    var src = row._srcLogo || '';
                    if (/^https?:\/\//i.test(src) && src.indexOf(location.origin + '/') !== 0 && !seen[src]) { seen[src] = true; urls.push(src); }
                });
                if (!urls.length) {
                    srcBusy = false;
                    srcState('ok', icon('check') + ' ' + base);
                    return;
                }
                var chunks = [];
                for (var i = 0; i < urls.length; i += 20) chunks.push(urls.slice(i, i + 20));
                var local = {}, done = 0, ci = 0;
                srcBusy = true;
                function step() {
                    if (ci >= chunks.length) {
                        srcBusy = false;
                        rows.forEach(function (row) {
                            var src = row._srcLogo || '';
                            if (src && local[src]) row.logo = local[src];
                        });
                        renderRows();
                        var okN = 0;
                        urls.forEach(function (u) { if (local[u]) okN++; });
                        srcState('ok', icon('check') + ' ' + base +
                            '<div class="pl-src-ico">图标已下载到本地 ' + okN + ' 个' +
                            (urls.length - okN > 0 ? '，' + (urls.length - okN) + ' 个下载失败（保留远端地址）' : '') + '</div>');
                        return;
                    }
                    srcState('loading', '<span uk-spinner ratio="0.7"></span> 检测通过，正在把对方图标下载到本地… ' + done + '/' + urls.length);
                    var chunk = chunks[ci];
                    api('content/platformLogoFetch', { urls: JSON.stringify(chunk), referer: referer }, function (res) {
                        var m = (res.data && res.data.map) || {};
                        Object.keys(m).forEach(function (k) { local[k] = m[k]; });
                        done += chunk.length;
                        ci++;
                        rows.forEach(function (row) { var src = row._srcLogo || ''; if (src && local[src]) row.logo = local[src]; });
                        renderRows();
                        step();
                    }, function () {
                        done += chunk.length;
                        ci++;
                        step();
                    });
                }
                step();
            }
            submit.onclick = function () {
                if (!rows.length) return;
                if (srcBusy) { toast('图标正在下载到本地，请稍候…', 'warning'); return; }
                var items = rows.map(function (r) {
                    var it = { name: String(r.name || '').trim(), url: String(r.url || '').trim(), logo: String(r.logo || '').trim() };
                    if (r.description) it.description = String(r.description);
                    if (r.tag) it.tag = String(r.tag);
                    if (r.tagColor) it.tagColor = String(r.tagColor);
                    if (r.ctaText) it.ctaText = String(r.ctaText);
                    return it;
                });
                submit.disabled = true;
                $('plImpErr').textContent = '';
                api('content/platformImport', {
                    items: JSON.stringify(items),
                    mode: $('plImpMode').value,
                    order: $('plImpOrder').value
                }, function (res) {
                    toast(res.msg || '上架成功');
                    closeModal();
                    if (res.errors && res.errors.length) {
                        setTimeout(function () { toast('有 ' + res.errors.length + ' 行未导入：' + res.errors[0], 'warning'); }, 500);
                    }
                    S.page = 1;
                    load();
                }, function (err) {
                    submit.disabled = false;
                    $('plImpErr').textContent = (err && err.msg) || '上架失败，请重试';
                    toast((err && err.msg) || '上架失败', 'danger');
                });
            };
            renderRows();
        }

        load();
    };
    VIEWS['ct-services'] = makeContentView('services');
    VIEWS['ct-announcements'] = makeContentView('announcements');
    VIEWS['ct-popup'] = makeContentView('popup');
    VIEWS['ct-brand'] = makeContentView('brand');
    VIEWS['ct-copy'] = makeContentView('content');
    VIEWS['ct-settings'] = makeContentView('settings');

    var PLUGIN_FIELDS = {
        image_optimizer: [
            { key: 'enabled', label: '启用上传压缩', type: 'switch', hint: '开启后所有后台图片与会员头像上传后自动压缩转 WebP' },
            { key: 'convert_to_webp', label: '自动转为 WebP', type: 'switch', hint: '关闭则仅压缩并覆盖原格式' },
            { key: 'quality', label: 'WebP 质量', type: 'select', options: [['60', '60（极致压缩）'], ['70', '70（高压缩）'], ['78', '78（推荐）'], ['85', '85（高清）'], ['92', '92（近无损）']], hint: '默认 78，兼顾画质与体积' },
            { key: 'max_width', label: '最大宽度(px)', type: 'text', hint: '超过则等比缩小，默认 1600' },
            { key: 'max_height', label: '最大高度(px)', type: 'text', hint: '超过则等比缩小，默认 1600' },
            { key: 'strip_metadata', label: '清除元数据', type: 'switch', hint: '移除 EXIF / ICC / GPS 等信息，进一步减小体积' },
            { key: 'compress_webp', label: '再压缩已有 WebP', type: 'switch', hint: '对已有 WebP 也执行有损压缩（仅在体积有收益时覆盖）' },
            { key: 'skip_animated', label: '跳过多帧动图', type: 'switch', hint: '保留 GIF / 动态 WebP 动画，不做静态化' },
            { key: 'keep_original', label: '保留原图文件', type: 'switch', hint: '默认关闭，转 WebP 后删除源文件；开启则同时保留原图' },
            { key: 'skip_dirs', label: '批量转换排除目录', type: 'text', hint: '逗号分隔的相对路径前缀，如 static/uikit,static/admin' }
        ],
        visit: [
            { key: 'record_region', label: '记录访客地区', type: 'switch', hint: '关闭后不再查询 IP 库，地区留空' }
        ],
        app_jump: [
            { key: 'record_region', label: '记录 IP 归属地', type: 'switch', hint: '开启后通过离线 IP 库补全省市与运营商' },
            { key: 'record_internal', label: '记录站内应用入口', type: 'switch', hint: '开启后点击站内频道/游戏入口也记录；关闭则只记录外链应用' },
            { key: 'dedupe_ms', label: '重复点击去抖(ms)', type: 'text', hint: '同一访客在短时间内重复点击同一应用只记一条，默认 800，0 为不去重' }
        ],
        ipdb: [
            { key: 'auto_cache', label: '自动缓存数据库', type: 'switch', hint: '首次查询后缓存解析文件，提升速度' },
            { key: 'language', label: '地区语言', type: 'select', options: [['zh-CN', '简体中文'], ['en', 'English']], hint: '地区名称显示语言' }
        ],
        perf: [
            { key: 'driver', label: '调度微服务 v1.1', type: 'switch', hint: '总开关：关闭后所有已挂载任务立即停止调度，状态保留' },
            { key: 'driver_auto', label: '随流量自动心跳', type: 'switch', hint: '每次页面/接口响应后在预算内推进一个到期任务（无需 cron）' },
            { key: 'driver_min_interval', label: '心跳最小间隔(秒)', type: 'text', hint: '两次自动心跳的最小间隔，默认 20，防抖降载' },
            { key: 'driver_budget_ms', label: '单次预算(毫秒)', type: 'text', hint: '单次心跳的时间预算，默认 1500，超时即停' },
            { key: 'driver_per_tick', label: '单次任务数', type: 'text', hint: '一次心跳最多执行的任务数，默认 1' },
            { key: 'opcache', label: 'Opcode 加速', type: 'switch', hint: '开启后可将核心 PHP 文件预热到 Zend OPcache（需已安装扩展）' },
            { key: 'query_cache', label: '查询缓存', type: 'switch', hint: '缓存插件列表与配置读取，降低数据库查询' },
            { key: 'cache_ttl', label: '缓存有效期', type: 'select', options: [['60', '1 分钟'], ['300', '5 分钟'], ['900', '15 分钟'], ['3600', '1 小时']], hint: '查询缓存的存活时间（秒）' }
        ],
        redis_driver: [
            { key: 'host', label: 'Redis 主机', type: 'text', hint: '默认 127.0.0.1；必须安装 PHP redis 扩展并连通才可开启插件' },
            { key: 'port', label: '端口', type: 'text', hint: '默认 6379' },
            { key: 'password', label: '密码', type: 'text', hint: '未设置密码请留空' },
            { key: 'db', label: '数据库编号', type: 'text', hint: '默认 0' },
            { key: 'timeout', label: '连接超时(秒)', type: 'text', hint: '默认 1.5' },
            { key: 'prefix', label: '缓存键前缀', type: 'text', hint: '默认 coolnav:，清理缓存时只删除本前缀下的键' },
            { key: 'cache_enabled', label: '启用 Redis 查询缓存', type: 'switch', hint: '开启后性能驱动查询缓存自动走 Redis；故障自动降级回本地缓存' },
            { key: 'stats_enabled', label: '记录命中统计', type: 'switch', hint: '写入 kk_redis_stat 日统计表，供性能驱动查看命中率' }
        ],
        cc: [
            { key: 'mode', label: '防御方式', type: 'select', options: [['challenge', 'JS 浏览器挑战（推荐）'], ['verify', '验证码挑战'], ['ban', '超限直接封禁']], hint: '触发防御后对访客执行的动作' },
            { key: 'rate_limit', label: '请求上限', type: 'select', options: [['30', '30 次'], ['60', '60 次'], ['120', '120 次'], ['300', '300 次']], hint: '单个 IP 在窗口内超过该次数即触发防御' },
            { key: 'window', label: '统计窗口', type: 'select', options: [['30', '30 秒'], ['60', '1 分钟'], ['120', '2 分钟'], ['300', '5 分钟']], hint: '频率统计的时间窗口（秒）' },
            { key: 'ban_seconds', label: '封禁时长', type: 'select', options: [['300', '5 分钟'], ['600', '10 分钟'], ['1800', '30 分钟'], ['3600', '1 小时']], hint: '触发封禁后的自动解封时间（秒）' },
            { key: 'ua_check', label: 'UA 检测', type: 'switch', hint: '拦截空 User-Agent 与常见脚本工具请求' },
            { key: 'exclude_static', label: '放行静态资源', type: 'switch', hint: '跳过 js/css/图片等静态文件的频率统计' },
            { key: 'cookie_ttl', label: '验证有效期', type: 'select', options: [['1800', '30 分钟'], ['3600', '1 小时'], ['21600', '6 小时'], ['86400', '1 天']], hint: '浏览器通过验证后的免验证时长（秒）' },
            { key: 'whitelist', label: '白名单 IP', type: 'textarea', hint: '每行一个 IP 或 IPv4/IPv6 CIDR，# 开头为注释；白名单不受任何防御限制' }
        ],
        lottery: [
            { key: 'timeout', label: '请求超时', type: 'select', options: [['8', '8 秒'], ['12', '12 秒'], ['20', '20 秒'], ['30', '30 秒']], hint: '官方统一出口（app.eit.cc）抓取超时时间（秒），无需客户端配置代理' },
            { key: 'history_limit', label: '统计样本数', type: 'select', options: [['50', '近 50 期'], ['100', '近 100 期'], ['200', '近 200 期']], hint: '和值走势与频率统计使用的历史期数' },
            { key: 'guest_trial_enabled', label: '彩票游客体验', type: 'switch', hint: '开启后未登录游客可直接进入体验，不计入排行榜等用户体系' },
            { key: 'guest_trial_score', label: '游客体验分', type: 'text', hint: '游客初始体验分，默认 1000，仅本机会话有效' }
        ],
        captcha: [
            { key: 'type', label: '验证码类型', type: 'select', options: [['math', '算术题（a+b=?）'], ['digit', '纯数字'], ['alpha', '字母数字混合']], hint: '算术题兼容性最好；字符类型防机器识别更强' },
            { key: 'length', label: '字符长度', type: 'select', options: [['3', '3 位'], ['4', '4 位'], ['5', '5 位'], ['6', '6 位']], hint: '仅后台/CC 验证生效；前台会员登录固定 6 位字符' },
            { key: 'lines', label: '干扰线数量', type: 'select', options: [['0', '无'], ['3', '3 条'], ['6', '6 条'], ['10', '10 条']], hint: '干扰线越多越难被识别，但也会影响人工辨认' },
            { key: 'noise', label: '噪点数量', type: 'select', options: [['0', '无'], ['80', '少量'], ['160', '适中'], ['300', '较多']], hint: '图片随机噪点数量' },
            { key: 'require_login', label: '登录强制验证', type: 'switch', hint: '关闭后登录无需输入验证码（插件需保持开启）' },
            { key: 'ttl', label: '有效期', type: 'select', options: [['0', '用完即失效'], ['60', '1 分钟'], ['300', '5 分钟'], ['600', '10 分钟']], hint: '验证码生成后多久内有效，超时需重新获取' }
        ],
        games: [
            { key: 'front_path', label: '前台入口', type: 'text', hint: '试玩大厅前台路径，默认 /game-hall/' },
            { key: 'page_size', label: '每页数量', type: 'select', options: [['12', '12 个'], ['24', '24 个'], ['48', '48 个']], hint: '试玩大厅游戏列表每页展示数量' },
            { key: 'show_local', label: '本地试玩', type: 'switch', hint: '是否展示本地彩票/飞行员模拟体验入口' },
            { key: 'flight_guest_enabled', label: '飞行员游客体验', type: 'switch', hint: '开启后未登录游客可直接进入体验，不计入排行榜等用户体系' },
            { key: 'flight_guest_score', label: '飞行员体验分', type: 'text', hint: '游客初始体验分，默认 1000，仅本机会话有效' }
        ],
        movies: [
            { key: 'front_path', label: '前台入口', type: 'text', hint: '影视前台路径，默认 /movies/' },
            { key: 'source', label: '主数据源', type: 'select', options: [['ffzy', '非凡资源'], ['lzi', '量子资源']], hint: '采集接口主源，主源失败自动切备用源' },
            { key: 'backup_source', label: '备用数据源', type: 'select', options: [['lzi', '量子资源'], ['ffzy', '非凡资源']], hint: '主源不可用时自动降级到备用源' },
            { key: 'allow_fallback', label: '自动降级', type: 'switch', hint: '主源失败时是否自动切换备用源' },
            { key: 'type_id', label: '采集分类ID', type: 'text', hint: '只取该分类ID，留空取全部。可在下方独立页「采集分类」中一键填入' },
            { key: 'cache_ttl', label: '缓存时间(秒)', type: 'text', hint: '列表与详情缓存秒数，0 为不缓存，默认 600' },
            { key: 'timeout', label: '请求超时(秒)', type: 'text', hint: '采集接口请求超时时间，默认 12 秒' },
            { key: 'per_page', label: '每页数量', type: 'select', options: [['12', '12 部'], ['20', '20 部'], ['24', '24 部'], ['48', '48 部']], hint: '接口默认返回的影片数量（前端仍可自行指定 pageSize）' },
            { key: 'show_rank', label: '榜单展示', type: 'switch', hint: '是否在前台展示热门影片榜单' }
        ],
        adult: [
            { key: 'front_path', label: '前台入口', type: 'text', hint: '成人专区前台路径，默认 /adult/' },
            { key: 'age_gate', label: '成年提示', type: 'switch', hint: '进入前向用户展示成年确认提示' },
            { key: 'page_size', label: '每页数量', type: 'select', options: [['12', '12 条'], ['24', '24 条'], ['48', '48 条']], hint: '内容列表每页展示数量' },
            { key: 'aggregator_on', label: '官方API聚合', type: 'switch', hint: '接口地址固定为 https://app.eit.cc/api/v1（无需配置），开启后仅从官方授权出口采集' },
            { key: 'origin_sync', label: '采集同步回源站', type: 'switch', hint: '每次采集前后同步一次 app 站返回的回源站配置' },
            { key: 'playback_fallback', label: '播放授权兜底', type: 'switch', hint: 'app 站出口受限时回退官方播放授权上游（仅播放授权，数据仍走 app 站）' },
            { key: 'cache_ttl', label: '缓存时间(秒)', type: 'text', hint: '列表与分类缓存秒数，默认 300' }
        ],
        video: [
            { key: 'front_path', label: '前台入口', type: 'text', hint: '短视频前台路径，默认 /short-videos/' },
            { key: 'page_size', label: '每页数量', type: 'select', options: [['10', '10 条'], ['20', '20 条'], ['40', '40 条']], hint: '视频信息流每页加载数量' },
            { key: 'autoplay', label: '自动播放', type: 'switch', hint: '前台信息流是否自动播放视频' },
            { key: 'aggregator_on', label: '启用官方接口', type: 'switch', hint: '接口地址固定为 https://app.eit.cc/api/v1（无需配置），关闭后停止向官方接口采集' },
            { key: 'age_gate', label: '成年访问确认', type: 'switch', hint: '前台按站点合规要求展示年龄确认' },
            { key: 'cache_ttl', label: '缓存秒数', type: 'text', hint: '官方接口缓存时间，默认 300 秒' }
        ],
        domain_guard: [
            { key: 'entry_domains', label: '规定入口域名', type: 'textarea', hint: '每行一个 Host，支持 *.example.com 与端口（如 nav.example.com:8000）；只有这些域名访问 /go 才会跳转，# 开头为注释' },
            { key: 'landing_urls', label: '落地导航链接', type: 'textarea', hint: '每行一个完整链接（http/https），允许多个；按下方策略选择其中一个' },
            { key: 'mode', label: '落地选择策略', type: 'select', options: [['random', '随机选择'], ['speed', '并发测速择优（最快）']], hint: '从多个落地链接中挑选目标的方式' },
            { key: 'delay_mode', label: '延迟方式', type: 'select', options: [['random', '随机延迟'], ['speed', '测速延迟（基准 + 实测耗时）'], ['none', '不延迟']], hint: '创建 about:blank 后等待多久再执行跳转' },
            { key: 'delay_min', label: '随机延迟下限(ms)', type: 'text', hint: '随机延迟的最小值，默认 300' },
            { key: 'delay_max', label: '随机延迟上限(ms)', type: 'text', hint: '随机延迟的最大值，默认 1200' },
            { key: 'speed_timeout', label: '测速超时(ms)', type: 'text', hint: '并发测速单个链接的最大等待时间，默认 1500' },
            { key: 'speed_base_ms', label: '测速延迟基准(ms)', type: 'text', hint: '测速延迟模式下额外等待的基准毫秒，默认 400' },
            { key: 'speed_max_ms', label: '测速延迟上限(ms)', type: 'text', hint: '测速延迟模式的最大等待毫秒，默认 3000' },
            { key: 'blank_mode', label: 'about:blank 方式', type: 'select', options: [['popup', '新窗口创建（推荐，落地页无 Referer）'], ['self', '当前标签创建']], hint: '先同步创建 about:blank 文档，延迟结束后再在其中跳转' },
            { key: 'auto_open', label: '打开入口页自动中转', type: 'switch', hint: '开启后进入 /go 立即尝试创建 about:blank；若被浏览器拦截则显示按钮手动触发' },
            { key: 'badge_text', label: '中转页提示文案', type: 'text', hint: '入口页显示的标题，默认「正在为您安全转入导航…」' }
        ],
        automation: [
            { key: 'allow_ip', label: 'IP白名单', type: 'text', hint: '允许触发定时链接的 IP，逗号分隔，留空不限制' },
            { key: 'movie_source', label: '采集源', type: 'select', options: [['all', '两个源'], ['ffzy', '非凡资源'], ['lzi', '量子资源']], hint: '自动化影院采集使用的数据源' },
            { key: 'movie_pages', label: '每次采集页数', type: 'text', hint: '每次执行每源采集页数，默认 2 页（约 40 条）' },
            { key: 'min_interval', label: '全局最小间隔(秒)', type: 'text', hint: '两次触发的最小间隔，0 为不限制' },
            { key: 'log_keep_days', label: '日志保留(天)', type: 'text', hint: '执行日志保留天数，默认 7 天' }
        ],
        multi_node: [
            { key: 'blob_images', label: '图片 BLOB 共享', type: 'switch', hint: '开启后上传图片写入共享数据库，各节点按内容哈希读取，实现多节点强一致' },
            { key: 'local_cache', label: '节点本地缓存', type: 'switch', hint: '开启后已读取的共享图片在节点本地留一份不可变缓存，减少数据库读取' },
            { key: 'max_blob_mb', label: '单图最大体积(MB)', type: 'text', hint: '允许写入共享库的单张图片大小上限，默认 2，最大 8' }
        ]
    };

    function pluginCfgFormHtml(name, cfg, formId) {
        var fields = PLUGIN_FIELDS[name] || [];
        if (!fields.length) return '<div class="uk-placeholder uk-text-center">该插件暂无可配置项</div>';
        return '<form class="uk-form-stacked" id="' + esc(formId || 'pluginCfgForm') + '">' +
            fields.map(function (f) {
                var h = '<div class="uk-margin"><label class="uk-form-label">' + esc(f.label) + '</label><div class="uk-form-controls">';
                if (f.type === 'switch') {
                    var on = String(cfg[f.key] || 0) === '1' || cfg[f.key] === true;
                    h += '<div class="uk-button-group" data-cfg="' + esc(f.key) + '" data-type="switch">' +
                        '<button type="button" class="uk-button uk-button-small ' + (on ? 'uk-button-primary' : 'uk-button-default') + '" data-val="1">开启</button>' +
                        '<button type="button" class="uk-button uk-button-small ' + (!on ? 'uk-button-primary' : 'uk-button-default') + '" data-val="0">关闭</button></div>';
                } else if (f.type === 'select') {
                    h += '<select class="uk-select" data-cfg="' + esc(f.key) + '" data-type="select">' +
                        f.options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(cfg[f.key] || '') === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
                } else if (f.type === 'textarea') {
                    h += '<textarea class="uk-textarea" rows="4" data-cfg="' + esc(f.key) + '" data-type="textarea">' + esc(cfg[f.key] || '') + '</textarea>';
                } else {
                    h += '<input class="uk-input" type="text" data-cfg="' + esc(f.key) + '" data-type="text" value="' + esc(cfg[f.key] || '') + '">';
                }
                h += '</div>';
                if (f.hint) h += '<div class="uk-text-meta uk-margin-small-top">' + esc(f.hint) + '</div>';
                return h + '</div>';
            }).join('') + '</form>';
    }

    function bindCfgSwitches(f) {
        if (!f) return;
        var grps = f.querySelectorAll('[data-type="switch"]');
        for (var i = 0; i < grps.length; i++) {
            (function (g) {
                var bs = g.querySelectorAll('button');
                for (var j = 0; j < bs.length; j++) {
                    bs[j].onclick = function () {
                        for (var k = 0; k < bs.length; k++) { bs[k].classList.remove('uk-button-primary'); bs[k].classList.add('uk-button-default'); }
                        this.classList.add('uk-button-primary');
                    };
                }
            })(grps[i]);
        }
    }

    function readCfgForm(f) {
        var out = {};
        if (!f) return out;
        var nodes = f.querySelectorAll('[data-cfg]');
        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i], key = n.getAttribute('data-cfg'), type = n.getAttribute('data-type');
            if (type === 'switch') {
                var active = n.querySelector('.uk-button-primary');
                out[key] = active ? (active.getAttribute('data-val') === '1' ? 1 : 0) : 0;
            } else {
                out[key] = n.value;
            }
        }
        return out;
    }

    function openPluginConfig(name, title) {
        api('plugin/config', { name: name }, function (res) {
            var cfg = res.config || {};
            var body = pluginCfgFormHtml(name, cfg, 'pluginCfgForm');
            var perfExtra = '';
            if (name === 'perf') {
                perfExtra = '<div class="uk-alert-primary uk-margin-top" uk-alert><p>调度微服务 v1.1 开启后自动运行，无需手动操作；实时执行日志请在「性能驱动」独立页查看。</p></div>' +
                    '<div class="uk-margin-top" id="perfStatusBox"><div class="uk-text-center uk-text-muted"><span uk-spinner></span></div></div>' +
                    '<div class="uk-margin-top uk-flex uk-flex-middle uk-flex-wrap">' +
                    '<button type="button" class="uk-button uk-button-small uk-button-primary uk-margin-small-right" id="perfWarmup">预热 Opcode</button>' +
                    '<button type="button" class="uk-button uk-button-small uk-button-default uk-margin-small-right" id="perfReset">清空 Opcode</button>' +
                    '<button type="button" class="uk-button uk-button-small uk-button-default" id="perfClearCache">清理运行时缓存</button></div>';
            }
            var lotteryExtra = '';
            if (name === 'lottery') {
                lotteryExtra = '<div class="uk-margin-top" id="lotteryProxyTestBox"></div>' +
                    '<div class="uk-margin-small-top uk-flex uk-flex-middle uk-flex-wrap">' +
                    '<button type="button" class="uk-button uk-button-small uk-button-primary" id="lotteryProxyTest">' + icon('bolt') + ' 测试连接</button>' +
                    '<span class="uk-text-meta uk-margin-small-left">按当前填写的配置测试，无需先保存。默认直连使用本机服务器 IP。</span></div>';
            }
            var guardExtra = '';
            if (name === 'domain_guard') {
                guardExtra = '<div class="uk-margin-top" id="guardEntryBox"></div>';
            }
            var redisExtra = '';
            if (name === 'redis_driver') {
                redisExtra = '<div class="uk-margin-top uk-flex uk-flex-middle uk-flex-wrap">' +
                    '<button type="button" class="uk-button uk-button-small uk-button-primary uk-margin-small-right" id="redisTestBtn">' + icon('bolt') + ' 测试连接</button>' +
                    '<span class="uk-text-meta">按当前填写的配置测试，无需先保存。未安装 PHP redis 扩展时无法开启插件。</span></div>' +
                    '<div class="uk-margin-small-top" id="redisTestBox"></div>';
            }
            modal('配置 · ' + title, body + perfExtra + lotteryExtra + guardExtra + redisExtra + '<div class="uk-flex uk-flex-right uk-margin-top">' +
                '<button type="button" class="uk-button uk-button-default uk-margin-small-right" onclick="UIkit.modal(document.getElementById(\'admModal\')).hide()">取消</button>' +
                '<button type="button" class="uk-button uk-button-primary" id="pluginCfgSave">保存配置</button></div>');

            var form = $('pluginCfgForm');
            if (name === 'domain_guard') {
                var entryArea = form ? form.querySelector('[data-cfg="entry_domains"]') : null;
                var box = $('guardEntryBox');
                function renderGuardEntries() {
                    if (!box || !entryArea) return;
                    var lines = String(entryArea.value || '').split(/\r?\n/).map(function (s) { return s.trim(); })
                        .filter(function (s) { return s && s.charAt(0) !== '#'; });
                    var rows = lines.map(function (host) {
                        var u = host.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
                        var href = (/^https?:\/\//i.test(host) ? host : (location.protocol + '//' + u)) + '/go';
                        return '<div class="uk-margin-small-top uk-text-small"><a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(href) + '</a></div>';
                    }).join('');
                    box.innerHTML = '<h4 class="uk-margin-remove">入口地址预览</h4>' +
                        '<div class="uk-text-meta">在浏览器用对应入口域名访问以下地址，即可触发 about:blank 中转跳转</div>' +
                        (rows || '<div class="uk-text-meta uk-margin-small-top">尚未填写入口域名</div>');
                    refresh(box);
                }
                if (entryArea) {
                    entryArea.addEventListener('input', renderGuardEntries);
                    renderGuardEntries();
                }
            }
            bindCfgSwitches(form);
            $('pluginCfgSave').onclick = function () {
                var out = readCfgForm(form);
                api('plugin/configSave', { name: name, config: JSON.stringify(out) }, function (r) { toast(r.msg); closeModal(); });
            };
            if (name === 'perf') {
                loadPerfStatus('perfStatusBox', true);
                $('perfWarmup').onclick = function () { perfAction('perf/warmup', this, 'perfStatusBox', true); };
                $('perfReset').onclick = function () { perfAction('perf/reset', this, 'perfStatusBox', true); };
                $('perfClearCache').onclick = function () { perfAction('perf/clearCache', this, 'perfStatusBox', true); };
            }
            if (name === 'lottery') {
                $('lotteryProxyTest').onclick = function () {
                    var btn = this, old = btn.innerHTML, box = $('lotteryProxyTestBox');
                    var cfg = readCfgForm(form);
                    btn.disabled = true; btn.innerHTML = '测试中…';
                    box.innerHTML = '<div class="uk-text-center uk-text-muted"><span uk-spinner></span> 正在连接官方接口…</div>';
                    var params = { proxy_enabled: cfg.proxy_enabled || 0, proxy_type: cfg.proxy_type || 'http', proxy_host: cfg.proxy_host || '', proxy_port: cfg.proxy_port || '', proxy_user: cfg.proxy_user || '', proxy_pass: cfg.proxy_pass || '', timeout: cfg.timeout || 12 };
                    api('lottery/proxy-test', params, function (r) {
                        var d = r.result || r || {};
                        var color = d.ok ? 'uk-alert-success' : 'uk-alert-warning';
                        box.innerHTML = '<div class="uk-alert ' + color + '" uk-alert><p><b>' + esc(d.msg || '测试完成') + '</b></p>' +
                            '<p class="uk-text-small uk-text-muted">代理：' + esc(d.proxy || '-') + ' · 状态：' + esc(d.status || '-') +
                            ' · 耗时：' + esc(d.elapsed || 0) + 's' + (d.exit_ip ? ' · 出口 IP：' + esc(d.exit_ip) : '') +
                            (d.draw_no ? ' · 期号：' + esc(d.draw_no) : '') + '</p></div>';
                        UIkit.update(box);
                        btn.disabled = false; btn.innerHTML = old;
                    }, function (x) {
                        box.innerHTML = '<div class="uk-alert uk-alert-danger" uk-alert><p>' + esc((x && x.msg) || '测试失败') + '</p></div>';
                        UIkit.update(box);
                        btn.disabled = false; btn.innerHTML = old;
                    });
                };
            }
            if (name === 'redis_driver') {
                $('redisTestBtn').onclick = function () {
                    var btn = this, old = btn.innerHTML, box = $('redisTestBox');
                    var cfg = readCfgForm(form);
                    btn.disabled = true; btn.innerHTML = '测试中…';
                    box.innerHTML = '<div class="uk-text-center uk-text-muted"><span uk-spinner></span> 正在连接 Redis…</div>';
                    api('redis/test', { config: JSON.stringify(cfg) }, function (r) {
                        box.innerHTML = '<div class="uk-alert uk-alert-success" uk-alert><p>' + esc(r.msg || '连接成功') + '</p></div>';
                        refresh(box);
                        btn.disabled = false; btn.innerHTML = old;
                    }, function (x) {
                        box.innerHTML = '<div class="uk-alert uk-alert-danger" uk-alert><p>' + esc((x && x.msg) || '连接失败') + '</p></div>';
                        refresh(box);
                        btn.disabled = false; btn.innerHTML = old;
                    });
                };
            }
        });
    }

    function perfBadge(on, text, warn) {
        var cls = on ? 'perf-badge-ok' : (warn ? 'perf-badge-warn' : 'perf-badge-off');
        return '<span class="perf-badge ' + cls + '">' + esc(text) + '</span>';
    }

    /** 渲染性能状态。boxId 让配置弹窗与独立页各自刷新、互不干扰；compact 用于弹窗精简显示 */
    function loadPerfStatus(boxId, compact) {
        var box = $(boxId || 'perfStatusBox');
        if (!box) return;
        api('perf/status', null, function (res) {
            box.classList.remove('perf-loading');
            var o = res.opcache || {}, q = res.query_cache || {}, info = res.info || {};
            var rd = res.redis || {}, ri = rd.info || {}, rc = rd.config || {}, rs = (rd.stats && rd.stats.summary) || {};
            var rHit = Number((rd.stats && rd.stats.hit_rate) || 0);
            var kb = function (b) { return b ? (Math.round(b / 1024) + ' KB') : '0 KB'; };
            var mb = function (b) { return b ? (b >= 1048576 ? (Math.round(b / 1048576 * 10) / 10) + ' MB' : Math.round(b / 1024) + ' KB') : '0 KB'; };
            var used = info.memory_used || 0, free = info.memory_free || 0, total = used + free;
            var memPct = total ? Math.min(100, Math.round(used / total * 100)) : 0;
            var hit = Number(info.hit_rate || 0);
            var rows = [
                ['插件状态', perfBadge(res.plugin_on, res.plugin_on ? '运行中' : '未开启')],
                ['Zend OPcache 扩展', perfBadge(o.available, o.available ? '已安装' : '未安装')],
                ['Opcode 缓存', perfBadge(o.enabled, o.enabled ? '已启用' : '未启用')],
                ['CLI Opcode', perfBadge(o.cli, o.cli ? '已启用' : '未启用')],
                ['Opcode 加速开关', perfBadge(o.accel_on, o.accel_on ? '开启' : '关闭')],
                ['查询缓存', perfBadge(q.on, q.on ? '开启' : '关闭')],
                ['缓存有效期', esc(q.ttl) + ' 秒'],
                ['PHP redis 扩展', perfBadge(rd.extension, rd.extension ? '已安装' : '未安装')],
                ['Redis 驱动插件', perfBadge(rd.plugin_on, rd.plugin_on ? '已开启' : '未开启')],
                ['Redis 连接', perfBadge(ri.connected, ri.connected ? '已连通' : '未连通')],
                ['性能联动', perfBadge(rd.linked, rd.linked ? 'Redis 高速缓存生效中' : '本地缓存')]
            ];
            var tips = [];
            if (o.available && !o.enabled) tips.push('<div>当前 SAPI 未启用 Opcode 缓存（如 CLI 环境 opcache.enable_cli=0），部署到 Web SAPI 后生效；可先开启扩展与上方加速开关。</div>');
            if (!rd.extension) tips.push('<div>Redis 驱动需先安装并启用 PHP redis 扩展（phpredis），否则开启插件会启动失败。</div>');
            if (ri.error) tips.push('<div class="uk-text-danger">Redis：' + esc(ri.error) + '</div>');
            var tipHtml = tips.length ? '<div class="perf-tips">' + tips.join('') + '</div>' : '';
            var statusHtml = rows.map(function (r) {
                return '<div class="perf-status-item"><div class="perf-status-key">' + esc(r[0]) + '</div><div class="perf-status-val">' + r[1] + '</div></div>';
            }).join('');
            var metric = function (label, value, foot, pct) {
                return '<div class="perf-metric"><div class="perf-metric-label">' + esc(label) + '</div>' +
                    '<div class="perf-metric-value">' + value + '</div>' +
                    (foot ? '<div class="perf-metric-foot">' + foot + '</div>' : '') +
                    (pct != null ? '<progress class="uk-progress" value="' + esc(Math.min(100, Math.max(0, pct))) + '" max="100"></progress>' : '') +
                    '</div>';
            };
            var metrics = compact ? '' : '<div class="perf-metrics">' +
                metric('缓存命中率', esc(hit) + '%', '脚本缓存命中占比', hit) +
                metric('已缓存脚本', esc(info.cached_scripts || 0) + ' <span class="uk-text-small">个</span>', 'Zend OPcache 已缓存文件') +
                metric('命中 / 未命中', esc(info.hits || 0) + ' <span class="uk-text-small">/ ' + esc(info.misses || 0) + '</span>', 'Opcode 请求统计') +
                metric('内存占用', esc(kb(used)), esc(kb(total)) + ' 总量 · ' + esc(memPct) + '%', memPct) +
                '</div>';
            var redisCard = compact ? '' :
                '<div class="uk-card uk-card-default perf-section">' +
                '<div class="perf-section-head"><div class="perf-section-title">' + icon('bolt') + '<div><h4>Redis 驱动 · 性能联动</h4><div class="perf-section-sub">查询缓存高速后端与近 7 日命中统计，故障时自动降级本地缓存</div></div></div>' +
                perfBadge(rd.linked, rd.linked ? 'Redis 生效中' : '本地缓存') +
                '</div><div class="perf-section-body"><div class="perf-metrics">' +
                metric('Redis 命中率（近 7 日）', esc(rHit) + '%', '命中 ' + esc(rs.hits || 0) + ' · 未命中 ' + esc(rs.misses || 0), rHit) +
                metric('Redis 内存占用', esc(mb(ri.used_memory)), esc(rc.host || '-') + ':' + esc(rc.port || '-') + ' · db' + esc(rc.db || 0)) +
                metric('当前键数 / 客户端', esc(ri.keys || 0) + ' <span class="uk-text-small">/ ' + esc(ri.connected_clients || 0) + '</span>', '仅统计本程序前缀键') +
                metric('命中 / 写入（近 7 日）', esc(rs.hits || 0) + ' <span class="uk-text-small">/ ' + esc(rs.sets || 0) + '</span>', '删除 ' + esc(rs.deletes || 0) + ' · 错误 ' + esc(rs.errors || 0)) +
                '</div></div></div>';
            box.innerHTML = (compact ? '' : metrics +
                '<div class="uk-card uk-card-default perf-section">' +
                '<div class="perf-section-head"><div class="perf-section-title">' + icon('grid') + '<div><h4>运行状态</h4><div class="perf-section-sub">插件、PHP 扩展与缓存开关的实时检测结果</div></div></div>' +
                perfBadge(res.plugin_on, res.plugin_on ? '运行中' : '未开启') +
                '</div><div class="perf-section-body"><div class="perf-status-grid">' + statusHtml + '</div>' + tipHtml + '</div></div>') +
                (compact ? '<div class="perf-status-grid">' + statusHtml + '</div>' + tipHtml : '') +
                redisCard;
            refresh(box);
        }, function (x) {
            box.classList.remove('perf-loading');
            box.innerHTML = '<div class="uk-alert-danger" uk-alert><p>' + esc((x && x.msg) || '性能状态读取失败，请确认插件已开启') + '</p></div>';
            refresh(box);
        });
    }

    /** 性能驱动：仿终端实时日志窗口。插件启用即由中间件/cron 自动微服务运行，页面只做日志呈现，无任何手动操作。 */
    var perfTermTimer = null;
    var perfTermBooted = false;
    var perfTermFollow = true;         // 是否跟随最新日志；用户上滑查看历史时自动暂停
    var perfTermPending = 0;           // 暂停跟随时累计的新日志条数
    var perfTermProgramScroll = false; // 程序化滚动标志，避免 scroll 事件误判为用户操作
    var perfTermLastSig = '';          // 上一次最后一条日志指纹，用于计算新增条数
    function perfTermColor(level) {
        return level === 'ok' ? 'ok' : (level === 'fail' ? 'err' : (level === 'skip' ? 'warn' : 'info'));
    }
    function perfTermSig(l) {
        return (l.create_time || '') + '|' + (l.job_key || '') + '|' + (l.status || '') + '|' + String(l.result || '').slice(0, 60);
    }
    function perfTermHideJump() {
        var j = $('perfTermJump');
        if (j) j.style.display = 'none';
    }
    function perfTermShowJump(n) {
        var j = $('perfTermJump');
        if (!j) return;
        j.textContent = '↓ ' + (n > 0 ? n + ' 条新日志' : '回到底部');
        j.style.display = 'block';
    }
    function perfTermScrollToBottom() {
        var body = $('perfTermBody');
        if (!body) return;
        perfTermProgramScroll = true;
        body.scrollTop = body.scrollHeight;
        perfTermFollow = true;
        perfTermPending = 0;
        perfTermHideJump();
        setTimeout(function () { perfTermProgramScroll = false; }, 0);
    }
    function perfTermOnScroll() {
        var body = $('perfTermBody');
        if (!body || perfTermProgramScroll) return;
        var dist = body.scrollHeight - body.scrollTop - body.clientHeight;
        if (dist <= 40) {
            // 用户已滚回底部附近：恢复自动跟随
            perfTermFollow = true;
            perfTermPending = 0;
            perfTermHideJump();
        } else {
            // 用户主动上滑查看历史：暂停自动下滑
            perfTermFollow = false;
        }
    }
    function loadPerfTerminal() {
        var box = $('perfTermBody');
        if (!box) { if (perfTermTimer) { clearInterval(perfTermTimer); perfTermTimer = null; perfTermBooted = false; } return; }
        api('perf/driverLog', { limit: 200 }, function (res) {
            var body = $('perfTermBody');
            if (!body) return;
            var list = res.list || [];
            var head = $('perfTermHead');
            if (head) {
                head.textContent = 'v' + esc(res.version || '1.1') +
                    ' · 任务 ' + esc(res.mounted || 0) + '（启用 ' + esc(res.enabled || 0) + '）' +
                    ' · 累计 ' + esc(res.runs || 0) + ' 次 / 失败 ' + esc(res.fails || 0) +
                    ' · 自动心跳 ' + (res.auto ? '开' : '关');
            }
            var state = $('perfTermState');
            if (state) state.textContent = res.driver_on ? '运行中' : '未开启';
            // 接口按 id 倒序（最新在前）：旧的最新日志在新列表中后移了几位，就是新增了几条
            var added = 0;
            if (list.length) {
                var sig = perfTermSig(list[0]);
                if (perfTermLastSig && sig !== perfTermLastSig) {
                    var idx = -1;
                    for (var i = 0; i < list.length; i++) {
                        if (perfTermSig(list[i]) === perfTermLastSig) { idx = i; break; }
                    }
                    added = idx >= 0 ? idx : list.length;
                }
                perfTermLastSig = sig;
            } else {
                perfTermLastSig = '';
            }
            var prevScroll = body.scrollTop; // 全量替换会重置滚动位置，非跟随状态需恢复
            if (!list.length) {
                body.innerHTML = '<div class="perf-term-line"><span class="perf-term-muted">暂无执行记录</span></div>';
            } else {
                // 日志按 id 倒序返回（最新在前），这里反转成「旧→新」，让最新日志落在底部供自动下滑跟随
                body.innerHTML = list.slice().reverse().map(function (l) {
                    var lv = String(l.status || 'info').toLowerCase();
                    var col = perfTermColor(lv);
                    var tag = { ok: 'OK', fail: 'FAIL', skip: 'SKIP', info: 'INFO' }[lv] || lv.toUpperCase();
                    var time = esc(l.create_time || '');
                    var job = esc(l.job_key || '');
                    var msg = esc(l.result || '');
                    var meta = [];
                    if (l.plugin) meta.push('来源 ' + esc(l.plugin));
                    if (l.trigger) meta.push('触发 ' + esc(l.trigger));
                    if (l.duration_ms !== undefined && l.duration_ms !== null) meta.push('耗时 ' + esc(l.duration_ms) + 'ms');
                    return '<div class="perf-term-line perf-term-' + col + '">' +
                        '<span class="perf-term-time">' + time + '</span> ' +
                        '<span class="perf-term-tag">' + tag + '</span> ' +
                        '<span class="perf-term-job">' + job + '</span>  ' +
                        '<span class="perf-term-msg">' + msg + '</span>' +
                        (meta.length ? '<span class="perf-term-meta">' + meta.join(' · ') + '</span>' : '') +
                        '</div>';
                }).join('');
            }
            // 自动下滑：跟随最新日志；用户上滑查看历史时保持位置并提示新增条数
            perfTermProgramScroll = true;
            if (perfTermFollow) {
                body.scrollTop = body.scrollHeight;
                perfTermHideJump();
            } else {
                body.scrollTop = prevScroll;
                if (added > 0) {
                    perfTermPending += added;
                    perfTermShowJump(perfTermPending);
                }
            }
            setTimeout(function () { perfTermProgramScroll = false; }, 0);
        });
        if (!perfTermBooted) {
            perfTermBooted = true;
            if (perfTermTimer) clearInterval(perfTermTimer);
            perfTermTimer = setInterval(loadPerfTerminal, 3000);
        }
    }
    function perfAction(path, btn, boxId, compact) {
        var old = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = '处理中…';
        api(path, null, function (r) {
            toast(r.msg);
            btn.disabled = false;
            btn.innerHTML = old;
            loadPerfStatus(boxId, compact);
        }, function (x) {
            toast((x && x.msg) || '操作失败', 'danger');
            btn.disabled = false;
            btn.innerHTML = old;
        });
    }

    function redisAction(path, btn) {
        var old = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = '处理中…';
        api(path, null, function (r) {
            toast(r.msg || '操作完成');
            btn.disabled = false;
            btn.innerHTML = old;
            if ($('perfPageStatusBox')) loadPerfStatus('perfPageStatusBox');
        }, function (x) {
            toast((x && x.msg) || '操作失败', 'danger');
            btn.disabled = false;
            btn.innerHTML = old;
        });
    }

    function hasMenuFor(name) {
        return !!(state.menuPlugins && state.menuPlugins[name]);
    }

    function pluginIcon(name, file) { return esc(file || ('/static/admin/icons/' + (name || 'visit') + '.webp')); }

    // ============ 公共图库：CMS 式分类浏览 / 搜索 / 图片选择器 ============
    var galleryState = { category: '', q: '', page: 1, size: 24, pick: null };
    var galleryPath = function () { return '/' + AP + '/api/gallery/'; };

    /** 图片选择器：openGalleryPicker(function(url){ ... }) */
    function openGalleryPicker(onPick) {
        galleryState.pick = onPick;
        galleryState.category = ''; galleryState.q = ''; galleryState.page = 1;
        var body = $('galleryPickerBody');
        if (!body) return;
        body.innerHTML = '<div class="uk-flex uk-flex-between uk-flex-wrap uk-margin-bottom">' +
            '<div class="uk-search uk-search-default uk-width-medium"><span uk-search-icon></span>' +
            '<input class="uk-search-input" id="gpQ" placeholder="搜索图片名称" autocomplete="off"></div>' +
            '<button class="uk-button uk-button-default uk-button-small" id="gpSync">同步云端</button></div>' +
            '<div id="gpCats" class="uk-margin-small-bottom"></div>' +
            '<div id="gpGrid"></div><div id="gpPages" class="uk-margin-top"></div>';
        refresh(body);
        $('gpQ').oninput = function () { galleryState.q = this.value.trim(); galleryState.page = 1; gpLoad(); };
        $('gpSync').onclick = function () { api('gallery/sync', null, function (r) { toast((r && r.msg) || '同步完成'); gpLoadCats(); gpLoad(); }); };
        gpLoadCats(); gpLoad();
        ui().modal($('galleryPicker')).show();
    }
    function gpLoadCats() {
        api('gallery/categories', null, function (res) {
            var cats = res.categories || [];
            var html = '<button class="uk-button uk-button-small ' + (galleryState.category === '' ? 'uk-button-primary' : 'uk-button-default') + '" data-cat="">全部 (' + (res.total || 0) + ')</button>';
            cats.forEach(function (c) {
                html += ' <button class="uk-button uk-button-small ' + (galleryState.category === c.category_key ? 'uk-button-primary' : 'uk-button-default') + '" data-cat="' + esc(c.category_key) + '">' + esc(c.name) + ' (' + c.count + ')</button>';
            });
            $('gpCats').innerHTML = html;
            var btns = $('gpCats').querySelectorAll('[data-cat]');
            for (var i = 0; i < btns.length; i++) btns[i].onclick = function () {
                galleryState.category = this.getAttribute('data-cat'); galleryState.page = 1; gpLoadCats(); gpLoad();
            };
        });
    }
    function gpLoad() {
        var grid = $('gpGrid'); if (!grid) return;
        grid.innerHTML = '<div class="uk-text-center uk-padding-small"><span uk-spinner="ratio: 1.5"></span></div>';
        var data = { page: galleryState.page, size: galleryState.size };
        if (galleryState.category) data.category = galleryState.category;
        if (galleryState.q) data.q = galleryState.q;
        api('gallery/images', data, function (res) {
            var items = res.items || [];
            if (!items.length) { grid.innerHTML = placeholder('没有找到图片'); $('gpPages').innerHTML = ''; return; }
            grid.innerHTML = '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-3@s uk-child-width-1-4@m uk-grid" uk-grid>' + items.map(function (im) {
                return '<div><button class="uk-button uk-button-default uk-width-1-1 uk-padding-remove gp-item" data-src="' + esc(im.src) + '" data-id="' + esc(im.image_id) + '" title="' + esc(im.title) + '">' +
                    '<img src="' + esc(im.src) + '" alt="' + esc(im.title) + '" style="width:100%;height:110px;object-fit:cover;display:block">' +
                    '<div class="uk-text-small uk-text-truncate uk-padding-small uk-padding-remove-horizontal" style="padding:6px 8px">' + esc(im.title) + '</div></button></div>';
            }).join('') + '</div>';
            refresh(grid);
            var els = grid.querySelectorAll('.gp-item');
            for (var i = 0; i < els.length; i++) els[i].onclick = function () {
                if (galleryState.pick) galleryState.pick(this.getAttribute('data-src'));
                ui().modal($('galleryPicker')).hide();
            };
            $('gpPages').innerHTML = pagerHtml({ id: 'gpPager', total: res.total || 0, page: res.page || galleryState.page, limit: galleryState.size });
            bindPager($('galleryPicker'), {
                id: 'gpPager', total: res.total || 0, page: res.page || galleryState.page, limit: galleryState.size,
                onChange: function (p, l) { galleryState.page = p; galleryState.size = l; gpLoad(); }
            });
        });
    }

    /** 判断字段是否为图片地址字段 */
    function isImageField(f) {
        var k = (f.key || '').toLowerCase();
        if (['image', 'logo', 'light', 'dark', 'favicon', 'cover', 'thumb', 'icon', 'avatar'].indexOf(k) >= 0) return true;
        var hint = (f.hint || '');
        return /图片|图标|Logo|封面|地址/.test(hint);
    }
    /** 依据 data 属性解析图片字段对应的输入框 */
    function resolveImageInput(root, el) {
        var target = el.getAttribute('data-gallery-target') || el.getAttribute('data-upload-target');
        if (target) return root.querySelector(target);
        var key = el.getAttribute('data-gallery-field') || el.getAttribute('data-upload-field') || '';
        return root.querySelector('[data-k="' + key + '"]') || root.querySelector('#' + key);
    }
    /** 把图片地址回填到输入框并刷新预览 */
    function applyImageValue(root, input, url) {
        if (!input) return;
        input.value = url;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        var key = input.getAttribute('data-k') || input.id || '';
        var box = root.querySelector('[data-preview-field="' + key + '"]');
        if (box) box.innerHTML = url ? '<img src="' + esc(url) + '" style="max-width:180px;max-height:100px;border-radius:6px;border:1px solid #e5e7eb">' : '<span class="uk-text-meta">未设置图片</span>';
    }
    /** 给字段输入框追加「上传图片 / 从图库选择」按钮 */
    function bindGalleryButtons(root) {
        var picks = root.querySelectorAll('[data-gallery-field]');
        for (var i = 0; i < picks.length; i++) picks[i].onclick = function () {
            var input = resolveImageInput(root, this);
            openGalleryPicker(function (url) { applyImageValue(root, input, url); });
        };
        var ups = root.querySelectorAll('[data-upload-field]');
        for (var j = 0; j < ups.length; j++) ups[j].onclick = function () {
            var input = resolveImageInput(root, this);
            if (!input) { toast('未找到图片输入框'); return; }
            var picker = document.createElement('input');
            picker.type = 'file';
            picker.accept = 'image/jpeg,image/png,image/webp,image/avif,image/gif';
            picker.style.display = 'none';
            document.body.appendChild(picker);
            picker.onchange = function () {
                if (!picker.files || !picker.files[0]) { picker.remove(); return; }
                var fd = new FormData();
                fd.append('file', picker.files[0]);
                fd.append('dir', this.getAttribute('data-upload-dir') || 'common');
                toast('正在上传…');
                apiForm('image/upload', fd, function (res) {
                    applyImageValue(root, input, res.path || res.url || '');
                    toast('上传成功');
                    picker.remove();
                }, function (err) { toast((err && (err.msg || err.message)) || '上传失败', 'danger'); picker.remove(); });
            }.bind(this);
            picker.click();
        };
    }
    /** 图片字段按钮组：上传 + 图库选择 */
    function galleryBtn(key, selector, dir) {
        var target = selector || ('[data-k="' + key + '"]');
        var attr = ' data-gallery-field="' + esc(key) + '" data-gallery-target="' + esc(target) + '"';
        var uattr = ' data-upload-field="' + esc(key) + '" data-upload-target="' + esc(target) + '" data-upload-dir="' + esc(dir || 'common') + '"';
        return ' <button type="button" class="uk-button uk-button-small uk-button-primary"' + uattr + '>' + icon('upload') + ' 上传图片</button>' +
            ' <button type="button" class="uk-button uk-button-small uk-button-default"' + attr + '>' + icon('image') + ' 从图库选择</button>';
    }
    /** 图片地址实时预览 */
    function galleryPreview(key, value) {
        return '<div class="adm-img-preview" data-preview-field="' + esc(key) + '" style="margin-top:8px">' +
            (value ? '<img src="' + esc(value) + '" style="max-width:180px;max-height:100px;border-radius:6px;border:1px solid #e5e7eb">' : '<span class="uk-text-meta">未设置图片</span>') + '</div>';
    }

    VIEWS.gallery = function (el) {
        var g = { category: '', q: '', page: 1, size: 24 };
        var catCache = [];
        el.innerHTML = '<div id="galStatsCards" class="uk-grid-small uk-child-width-1-3 uk-margin-bottom" uk-grid></div>' +
            '<div class="uk-flex uk-flex-between uk-flex-middle uk-margin-bottom uk-flex-wrap">' +
            '<div><h3 class="uk-margin-remove">公共图库</h3><div class="uk-text-meta">云端同步的图标与图片素材，可在任意图片字段点选使用</div></div>' +
            '<div class="uk-flex uk-flex-wrap">' +
            '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-right" id="galUpload">' + icon('plus') + ' 上传图片</button>' +
            '<button class="uk-button uk-button-default uk-button-small" id="galSync">' + icon('refresh') + ' 同步云端</button></div></div>' +
            '<div class="uk-grid-small uk-child-width-1-2@m uk-margin-bottom" uk-grid>' +
            '<div><div class="uk-search uk-search-default uk-width-1-1"><span uk-search-icon></span><input class="uk-search-input" id="galQ" placeholder="搜索图片名称" autocomplete="off"></div></div>' +
            '<div><div id="galStats" class="uk-text-meta uk-flex uk-flex-middle uk-height-1-1"></div></div></div>' +
            '<div id="galCats" class="uk-margin-bottom"></div><div id="galGrid"></div><div id="galPages" class="uk-margin-top"></div>';
        refresh(el);
        $('galSync').onclick = function () { api('gallery/sync', null, function (r) { toast((r && r.msg) || '同步完成'); loadCats(); loadGrid(); }); };
        $('galUpload').onclick = function () {
            var catOpts = '<option value="upload">upload</option>' + catCache.map(function (c) {
                return '<option value="' + esc(c.category_key) + '">' + esc(c.name) + '</option>';
            }).join('');
            modal('上传图片到公共图库',
                '<form id="galUploadForm" class="uk-form-stacked">' +
                '<div class="uk-margin"><label class="uk-form-label">分类</label><div class="uk-form-controls"><select class="uk-select" name="category">' + catOpts + '</select></div></div>' +
                '<div class="uk-margin"><label class="uk-form-label">图片文件</label><div class="uk-form-controls"><input class="uk-input" type="file" name="file" accept="image/*" required></div>' +
                '<div class="uk-text-meta uk-margin-small-top">自动沿用全站上传安全校验与 WebP 压缩</div></div>' +
                '<div class="uk-flex uk-flex-right"><button type="button" class="uk-button uk-button-default uk-margin-small-right" id="galUpCancel">取消</button>' +
                '<button type="submit" class="uk-button uk-button-primary" id="galUpSubmit">上传</button></div></form>');
            $('galUpCancel').onclick = closeModal;
            $('galUploadForm').onsubmit = function (e) {
                e.preventDefault();
                $('galUpSubmit').disabled = true;
                apiForm('gallery/upload', new FormData(this), function (r) {
                    closeModal(); toast(r.msg || '上传成功', 'success'); loadCats(); loadGrid();
                }, function (x) {
                    $('galUpSubmit').disabled = false;
                    toast((x && (x.msg || x.message)) || '上传失败', 'danger');
                });
            };
        };
        $('galQ').oninput = function () { g.q = this.value.trim(); g.page = 1; loadGrid(); };
        function loadCats() {
            api('gallery/categories', null, function (res) {
                var cats = res.categories || [];
                catCache = cats;
                $('galStats').textContent = '共 ' + (res.total || 0) + ' 张图片 · ' + cats.length + ' 个分类';
                $('galStatsCards').innerHTML =
                    statCard('image', res.total || 0, '图库图片', 'primary') +
                    statCard('list', cats.length, '分类数', 'secondary') +
                    statCard('check', cats.reduce(function (a, c) { return a + (Number(c.count) || 0); }, 0), '已归类', 'secondary');
                refresh($('galStatsCards'));
                var html = '<button class="uk-button uk-button-small ' + (g.category === '' ? 'uk-button-primary' : 'uk-button-default') + '" data-cat="">全部</button>';
                cats.forEach(function (c) {
                    html += ' <button class="uk-button uk-button-small ' + (g.category === c.category_key ? 'uk-button-primary' : 'uk-button-default') + '" data-cat="' + esc(c.category_key) + '">' + esc(c.name) + ' (' + c.count + ')</button>';
                });
                $('galCats').innerHTML = html;
                var bs = $('galCats').querySelectorAll('[data-cat]');
                for (var i = 0; i < bs.length; i++) bs[i].onclick = function () { g.category = this.getAttribute('data-cat'); g.page = 1; loadCats(); loadGrid(); };
            });
        }
        function loadGrid() {
            var grid = $('galGrid');
            grid.innerHTML = '<div class="uk-text-center uk-padding-small"><span uk-spinner="ratio: 2"></span></div>';
            var d = { page: g.page, size: g.size };
            if (g.category) d.category = g.category;
            if (g.q) d.q = g.q;
            api('gallery/images', d, function (res) {
                var items = res.items || [];
                if (!items.length) { grid.innerHTML = placeholder('没有找到图片，可上传或点击「同步云端」拉取'); $('galPages').innerHTML = ''; return; }
                grid.innerHTML = '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-3@s uk-child-width-1-4@m uk-child-width-1-6@l uk-grid" uk-grid>' + items.map(function (im) {
                    var upload = String(im.local_path || '').indexOf('/gallery/upload/') === 0;
                    return '<div><div class="uk-card uk-card-default uk-card-small">' +
                        '<div class="gal-thumb" style="background-image:url(' + esc(im.src) + ')" title="' + esc(im.title) + '" data-gal-detail="' + Number(im.id) + '"></div>' +
                        '<div class="uk-card-footer uk-text-small uk-flex uk-flex-between uk-flex-middle">' +
                        '<span class="uk-text-truncate" title="' + esc(im.title) + '">' + esc(im.title) + '</span>' +
                        (upload ? '<button class="uk-button uk-button-text uk-button-small" data-gal-del="' + Number(im.id) + '">删除</button>' : '') +
                        '</div></div></div>';
                }).join('') + '</div>';
                refresh(grid);
                var details = grid.querySelectorAll('[data-gal-detail]');
                for (var i = 0; i < details.length; i++) details[i].onclick = function () {
                    var id = Number(this.getAttribute('data-gal-detail'));
                    var im = items.find(function (x) { return Number(x.id) === id; });
                    if (!im) return;
                    modal('图片详情', '<div class="uk-text-center uk-margin-small-bottom"><img src="' + esc(im.src) + '" alt="' + esc(im.title) + '" style="max-width:100%;max-height:320px"></div>' +
                        '<table class="uk-table uk-table-divider uk-table-small"><tbody>' +
                        '<tr><th class="uk-table-shrink">标题</th><td>' + esc(im.title) + '</td></tr>' +
                        '<tr><th>分类</th><td>' + esc(im.category) + '</td></tr>' +
                        '<tr><th>本地路径</th><td class="uk-text-break">' + esc(im.local_path || '-') + '</td></tr>' +
                        '<tr><th>云端地址</th><td class="uk-text-break">' + esc(im.url || '-') + '</td></tr>' +
                        '<tr><th>校验</th><td class="uk-text-meta">' + esc(im.sha256 || '-') + '</td></tr>' +
                        '</tbody></table>');
                };
                var dels = grid.querySelectorAll('[data-gal-del]');
                for (var j = 0; j < dels.length; j++) dels[j].onclick = function (e) {
                    e.stopPropagation();
                    var id = Number(this.getAttribute('data-gal-del'));
                    confirmDelete('从公共图库删除这张图片？', function () {
                        api('gallery/delete', { id: id }, function (r) { toast(r.msg || '已删除', 'success'); loadCats(); loadGrid(); });
                    });
                };
                $('galPages').innerHTML = pagerHtml({ id: 'galPager', total: res.total || 0, page: res.page || g.page, limit: g.size });
                bindPager(el, {
                    id: 'galPager', total: res.total || 0, page: res.page || g.page, limit: g.size,
                    onChange: function (p, l) { g.page = p; g.size = l; loadGrid(); }
                });
            });
        }
        loadCats(); loadGrid();
    };

    VIEWS.plugin = function (el) {
        var pState = { page: 1, limit: 20 };
        api('plugin/list', null, function (res) {
            var list = res.list || [];
            function cardHtml(p) {
                var meta = 'v' + esc(p.version) + ' · ' + esc(p.name) + (pluginConfigView(p.name) ? ' · 独立配置页' : '');
                var cfgBtn = '<button class="uk-button uk-button-small uk-button-default" data-config="' + esc(p.name) + '" data-title="' + esc(p.title) + '">' + icon('settings') + ' 配置</button>';
                return '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-flex uk-flex-middle">' +
                    '<img class="uk-margin-right" src="' + pluginIcon(p.name, p.icon_file) + '" onerror="this.onerror=null;this.src=\'/static/admin/icons/visit.webp\'" alt="" width="40" height="40" style="border-radius:10px;object-fit:cover;box-shadow:0 2px 8px rgba(0,0,0,.1)"><div><h4 class="uk-margin-remove">' + esc(p.title) + '</h4><div class="uk-text-meta">' + meta + '</div></div></div>' +
                    '<p class="uk-text-small uk-text-muted">' + esc(p.description) + '</p>' +
                    '<div class="uk-flex uk-flex-between uk-flex-middle uk-flex-wrap">' +
                    '<div class="uk-button-group" data-plugin="' + esc(p.name) + '">' +
                    '<button class="uk-button uk-button-small ' + (p.enabled ? 'uk-button-primary' : 'uk-button-default') + '" data-val="1">开</button>' +
                    '<button class="uk-button uk-button-small ' + (!p.enabled ? 'uk-button-primary' : 'uk-button-default') + '" data-val="0">关</button></div>' +
                    '<div class="uk-button-group">' + cfgBtn +
                    '<button class="uk-button uk-button-small uk-button-default" data-detail="' + esc(p.name) + '">' + icon('info') + ' 详细</button>' +
                    '</div></div></div></div>';
            }
            localPager(list, pState, {
                id: 'pluginPager',
                render: function (slice, pagerMarkup) {
                    var cards = slice.map(cardHtml).join('');
                    el.innerHTML = (cards ? '<div class="uk-grid-small uk-child-width-1-3@m uk-child-width-1-2@s" uk-grid>' + cards + '</div>' : placeholder('暂无插件')) + pagerMarkup;
                    refresh(el);
                    var groups = el.querySelectorAll('[data-plugin]');
                    for (var i = 0; i < groups.length; i++) {
                        var btns = groups[i].querySelectorAll('button');
                        for (var j = 0; j < btns.length; j++) {
                            btns[j].onclick = function () {
                                var g = this.parentNode;
                                var name = g.getAttribute('data-plugin');
                                var on = this.getAttribute('data-val') === '1';
                                var all = g.querySelectorAll('button');
                                for (var k = 0; k < all.length; k++) { all[k].classList.remove('uk-button-primary'); all[k].classList.add('uk-button-default'); }
                                this.classList.add('uk-button-primary');
                                api('plugin/toggle', { name: name, enabled: on ? 1 : 0 }, function (r) { toast(r.msg); });
                            };
                        }
                    }
                    var cfgBtns = el.querySelectorAll('[data-config]');
                    for (var m = 0; m < cfgBtns.length; m++) {
                        cfgBtns[m].onclick = function () {
                            gotoPluginConfig(this.getAttribute('data-config'), this.getAttribute('data-title'));
                        };
                    }
                }
            });
            // 进入插件页自动执行一次全量自检（无手动按钮）；仅异常时提示
            if (!pState.checked) {
                pState.checked = true;
                api('plugin/self-check', {}, function (r) {
                    var res = r && r.data ? r.data : r;
                    if (!res || res.ok) return;
                    var steps = (res.steps || []).filter(function (s) { return /失败|异常|未通过|缺失/.test(s); });
                    toast('自动自检发现异常：' + ((res.failed || []).join('、') || '插件') + (steps.length ? '（' + steps.slice(-2).join('；') + '）' : ''));
                });
            }
        });
    };

    function renderTemplateView(el, refreshView) {
        var tplPager = { page: 1, limit: 12 };
        var atplPager = { page: 1, limit: 20 };
        var NAV_LABEL_DEFS = [
            { key: 'lottery', label: '开奖', href: '/lottery/' },
            { key: 'trial', label: '试玩', href: '/game-hall/' },
            { key: 'home', label: '主页', href: '/home/' },
            { key: 'discover', label: '发现', href: '/discover/' },
            { key: 'camera', label: '短视频', href: '/short-videos/' }
        ];
        function openTemplateConfig(name) {
            api('template/config', { name: name }, function (res) {
                var labels = res.navLabels || {};
                var visible = res.navVisible || {};
                var hrefs = res.navHrefs || {};
                var primary = res.primaryColor || '';
                var rows = NAV_LABEL_DEFS.map(function (it) {
                    var show = visible[it.key] !== false;
                    return '<tr>' +
                        '<td class="uk-text-nowrap"><b>' + esc(it.label) + '</b></td>' +
                        '<td><input class="uk-input uk-form-small" data-nav-key="' + it.key + '" value="' + esc(labels[it.key] || '') + '" placeholder="默认：' + esc(it.label) + '"></td>' +
                        '<td><select class="uk-select uk-form-small" data-nav-visible="' + it.key + '"><option value="1"' + (show ? ' selected' : '') + '>显示</option><option value="0"' + (!show ? ' selected' : '') + '>隐藏</option></select></td>' +
                        '<td><input class="uk-input uk-form-small" data-nav-href="' + it.key + '" value="' + esc(hrefs[it.key] || '') + '" placeholder="默认：' + esc(it.href) + '"></td>' +
                        '</tr>';
                }).join('');
                modal('模板配置',
                    '<p class="uk-text-meta uk-margin-remove-top">模板：' + esc(name) + ' · 仅对该模板生效；文字与跳转地址留空恢复默认，至少保留一个底栏入口。</p>' +
                    '<form class="uk-form-stacked" onsubmit="return false">' +
                    '<h4 class="uk-heading-divider">底栏入口</h4>' +
                    '<div class="uk-overflow-auto"><table class="uk-table uk-table-small uk-table-divider uk-table-middle">' +
                    '<thead><tr><th class="uk-text-nowrap">入口</th><th style="width:170px">文字</th><th style="width:110px">显示</th><th>跳转地址</th></tr></thead>' +
                    '<tbody>' + rows + '</tbody></table></div>' +
                    '<h4 class="uk-heading-divider">主题主色</h4>' +
                    '<div class="uk-flex uk-flex-middle uk-flex-wrap">' +
                    '<input class="uk-input" style="width:130px" type="color" id="tplPrimaryColor" data-custom="' + (primary ? '1' : '0') + '" value="' + esc(primary || '#245fce') + '">' +
                    '<button type="button" class="uk-button uk-button-default uk-button-small uk-margin-small-left" id="btnResetTplColor">恢复模板默认</button>' +
                    '<span class="uk-text-meta uk-margin-small-left" id="tplPrimaryHint">' + (primary ? esc(primary) : '使用模板默认主色') + '</span>' +
                    '</div>' +
                    '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="btnSaveTplConfig">保存配置</button> ' +
                    '<button class="uk-button uk-button-default" id="btnCancelTplConfig">取消</button></div></form>');
                $('btnCancelTplConfig').onclick = closeModal;
                $('tplPrimaryColor').oninput = function () {
                    this.setAttribute('data-custom', '1');
                    $('tplPrimaryHint').textContent = this.value.toUpperCase();
                };
                $('btnResetTplColor').onclick = function () {
                    $('tplPrimaryColor').setAttribute('data-custom', '0');
                    $('tplPrimaryHint').textContent = '使用模板默认主色';
                };
                $('btnSaveTplConfig').onclick = function () {
                    var body = $('admModalBody');
                    var out = {}, vis = {}, hs = {};
                    function collect(attr, target, transform) {
                        var fields = body.querySelectorAll('[' + attr + ']');
                        for (var i = 0; i < fields.length; i++) {
                            target[fields[i].getAttribute(attr)] = transform ? transform(fields[i]) : fields[i].value.trim();
                        }
                    }
                    collect('data-nav-key', out);
                    collect('data-nav-visible', vis, function (f) { return f.value === '1'; });
                    collect('data-nav-href', hs);
                    var onCount = 0;
                    Object.keys(vis).forEach(function (k) { if (vis[k]) onCount++; });
                    if (!onCount) { toast('至少保留一个底栏入口', 'danger'); return; }
                    var colorInput = $('tplPrimaryColor');
                    var color = colorInput.getAttribute('data-custom') === '1' ? colorInput.value : '';
                    api('template/config-save', {
                        name: name,
                        navLabels: JSON.stringify(out),
                        navVisible: JSON.stringify(vis),
                        navHrefs: JSON.stringify(hs),
                        primaryColor: color
                    }, function (r) {
                        toast(r.msg); closeModal(); renderTemplateView(el, refreshView);
                    });
                };
            });
        }
        function skinCard(t) {
            var cur = !!t.active;
            var s = (t.swatch && t.swatch.light) || {};
            function swatch(key, text) {
                return '<div class="uk-width-1-4"><div class="uk-border-rounded" style="height:26px;background:' + esc(s[key] || '#e0e0e0') + '"></div>' +
                    '<div class="uk-text-meta uk-text-small uk-text-center">' + text + '</div></div>';
            }
            var preview = '<div class="uk-grid-small uk-flex-middle uk-grid" uk-grid>' +
                swatch('page', '背景') + swatch('panel', '面板') + swatch('accent', '主色') + swatch('button', '按钮') + '</div>';
            return '<div><div class="uk-card uk-card-default uk-card-hover uk-card-small' + (cur ? ' uk-box-shadow-medium' : '') + '">' +
                '<div class="uk-card-body">' +
                '<div class="uk-flex uk-flex-between uk-flex-middle uk-margin-small-bottom">' +
                '<span class="uk-text-bold">' + esc(t.title || t.label || t.name) + '</span>' +
                (cur ? '<span class="uk-label uk-label-success">当前使用</span>' : '') + '</div>' +
                preview +
                '<div class="uk-text-meta uk-text-small uk-margin-small-top">标识：' + esc(t.name) + ' · v' + esc(t.version) + (t.has_assets === false ? ' · 缺少贴图' : '') + '</div>' +
                '</div>' +
                '<div class="uk-card-footer uk-flex uk-flex-between uk-flex-middle">' +
                '<button class="uk-button uk-button-text uk-button-small" data-tpl-config="' + esc(t.name) + '">配置</button>' +
                '<div class="uk-flex uk-flex-middle">' +
                (cur ? '<span class="uk-text-meta">正在使用</span>' : '<button class="uk-button uk-button-primary uk-button-small" data-tpl="' + esc(t.name) + '">切换</button>') +
                '<a class="uk-button uk-button-text uk-button-small uk-margin-small-left" href="/?preview=' + esc(t.name) + '" target="_blank" rel="noopener">预览</a>' +
                '</div></div></div></div>';
        }
        function renderAdmin(list) {
            var rows = list.map(function (t) {
                return '<tr><td>' + esc(t.name) + '</td><td>' + esc(t.title) + '</td><td>' + esc(t.version) + '</td>' +
                    '<td>' + label(t.active, '使用中', '未启用') + '</td>' +
                    '<td>' + (t.active ? '<span class="uk-text-meta">当前使用</span>' : '<a href="#" data-atpl="' + esc(t.name) + '">切换</a>') + '</td></tr>';
            }).join('');
            return table('<th>标识</th><th>名称</th><th>版本</th><th>状态</th><th>操作</th>', rows, '暂无后台模板', 5);
        }
        api('template/list', null, function (res) {
            api('adminTemplate/list', null, function (ar) {
                var front = res.list || [], admin = ar.list || [];
                el.innerHTML = card('前端模板', '<p class="uk-text-meta uk-text-small">共 ' + front.length + ' 套模板，点击「切换」即时生效，前台预览将同步更新。</p><div id="tplFrontGrid"></div>') +
                    '<div class="uk-margin-top">' + card('后台模板', '<div id="tplAdminTable"></div>') + '</div>';
                localPager(front, tplPager, {
                    id: 'tplFrontPager',
                    render: function (slice, pagerMarkup) {
                        var box = $('tplFrontGrid');
                        if (!box) return;
                        box.innerHTML = slice.length
                            ? '<div class="uk-grid-small uk-child-width-1-2@s uk-child-width-1-3@m uk-grid-match" uk-grid>' + slice.map(skinCard).join('') + '</div>'
                            : placeholder('暂无前端模板');
                        box.innerHTML += pagerMarkup;
                        refresh(el);
                    }
                });
                localPager(admin, atplPager, {
                    id: 'tplAdminPager',
                    render: function (slice, pagerMarkup) {
                        var box = $('tplAdminTable');
                        if (!box) return;
                        box.innerHTML = renderAdmin(slice) + pagerMarkup;
                        refresh(el);
                    }
                });
                var as = el.querySelectorAll('[data-tpl]');
                for (var i = 0; i < as.length; i++) {
                    as[i].onclick = function (e) { e.preventDefault(); api('template/activate', { name: this.getAttribute('data-tpl') }, function (r) { toast(r.msg); switchView(refreshView || 'site'); }); };
                }
                var cs = el.querySelectorAll('[data-tpl-config]');
                for (var c = 0; c < cs.length; c++) {
                    cs[c].onclick = function (e) { e.preventDefault(); openTemplateConfig(this.getAttribute('data-tpl-config')); };
                }
                var ats = el.querySelectorAll('[data-atpl]');
                for (var j = 0; j < ats.length; j++) {
                    ats[j].onclick = function (e) { e.preventDefault(); api('adminTemplate/activate', { name: this.getAttribute('data-atpl') }, function (r) { toast(r.msg); switchView(refreshView || 'site'); }); };
                }
            });
        });
    }
    VIEWS.template = function (el) { renderTemplateView(el, 'template'); };

    VIEWS.visit = function (el) {
        var state = { page: 1, limit: 20, keyword: '', date: '' };
        function delta(now, prev) {
            now = now || 0; prev = prev || 0;
            var d = prev ? Math.round((now - prev) / prev * 100) : (now ? 100 : 0);
            var cls = d > 0 ? 'uk-text-success' : (d < 0 ? 'uk-text-danger' : 'uk-text-muted');
            return '<span class="' + cls + ' uk-text-small">' + (d > 0 ? '+' : '') + d + '% 较昨日</span>';
        }
        function metricCards(rows) {
            return '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
                rows.map(function (r) {
                    return '<div><div class="uk-card uk-card-default uk-card-small uk-card-body">' +
                        '<div class="uk-text-meta">' + esc(r[0]) + '</div>' +
                        '<div class="uk-h3 uk-margin-remove-top uk-margin-small-bottom">' + esc(r[1]) + '</div>' +
                        (r[2] ? '<div class="uk-text-meta">' + r[2] + '</div>' : '') +
                        '</div></div>';
                }).join('') + '</div>';
        }
        function statTable(title, head, body, empty, cols) {
            return '<div class="uk-card uk-card-default uk-card-small"><div class="uk-card-body">' +
                '<h3 class="uk-card-title uk-margin-small-bottom">' + esc(title) + '</h3>' +
                '<table class="uk-table uk-table-divider uk-table-small uk-table-hover">' +
                '<thead><tr>' + head + '</tr></thead>' +
                '<tbody>' + (body || '<tr><td colspan="' + (cols || 2) + '" class="uk-text-center uk-text-meta">' + esc(empty || '暂无数据') + '</td></tr>') + '</tbody>' +
                '</table></div></div>';
        }
        function distTable(title, colName, rows) {
            var body = (rows || []).map(function (r) {
                return '<tr><td class="uk-table-expand uk-text-wrap">' + esc(r.name) + '</td>' +
                    '<td class="uk-table-shrink uk-text-right">' + esc(r.count) + '</td></tr>';
            }).join('');
            return statTable(title,
                '<th class="uk-table-expand">' + esc(colName) + '</th><th class="uk-table-shrink uk-text-right">次数</th>',
                body, '暂无数据', 2);
        }
        var detailRows = [];
        function cut(s, n) {
            s = String(s == null ? '' : s);
            return s.length > n ? s.slice(0, n) + '…' : s;
        }
        function openVisitDetail(r) {
            var loc = [r.country, r.province, r.city].filter(Boolean).join(' · ') || '-';
            var pairs = [
                ['时间', r.create_time || '-'],
                ['IP', r.ip || '-'],
                ['地区', loc],
                ['运营商', r.isp || '-'],
                ['访问页面', r.page || '-'],
                ['来源', r.referer || '直接访问'],
                ['线路', r.cdnp || '直连'],
                ['User-Agent', r.ua || '-']
            ];
            modal('访问详情', '<table class="uk-table uk-table-divider uk-table-small"><tbody>' +
                pairs.map(function (p) {
                    return '<tr><th class="uk-table-shrink uk-text-nowrap">' + esc(p[0]) + '</th>' +
                        '<td class="uk-text-wrap">' + esc(p[1]) + '</td></tr>';
                }).join('') + '</tbody></table>');
        }
        function loadLogs() {
            var box = $('visitLogsBox');
            if (!box) return;
            var qs = 'page=' + state.page + '&limit=' + state.limit +
                '&keyword=' + encodeURIComponent(state.keyword) + '&date=' + encodeURIComponent(state.date);
            api('visit/logs?' + qs, null, function (res) {
                var rows = res.rows || [], total = res.total || 0;
                var page = res.page || 1, limit = res.limit != null ? res.limit : state.limit;
                detailRows = rows;
                var body = rows.map(function (r) {
                    var loc = [r.province, r.city].filter(Boolean).join(' · ') || r.country || '';
                    var t = String(r.create_time || '-');
                    return '<tr data-visit-id="' + esc(r.id) + '">' +
                        '<td class="uk-text-nowrap uk-text-meta"><span class="uk-hidden@s">' + esc(cut(t.slice(5), 11)) + '</span><span class="uk-visible@s">' + esc(t) + '</span></td>' +
                        '<td class="uk-text-nowrap">' + esc(r.ip || '-') +
                        (loc ? '<div class="uk-text-meta"><span class="uk-hidden@s">' + esc(cut(loc, 10)) + '</span><span class="uk-visible@s">' + esc(loc) + '</span></div>' : '') + '</td>' +
                        '<td class="uk-visible@s uk-text-nowrap">' + esc(r.isp || '-') + '</td>' +
                        '<td class="uk-text-wrap"><span class="uk-hidden@s">' + esc(cut(r.page || '-', 20)) + '</span><span class="uk-visible@s">' + esc(cut(r.page || '-', 46)) + '</span></td>' +
                        '<td class="uk-visible@s uk-text-wrap">' + esc(cut(r.referer || '直接访问', 40)) + '</td>' +
                        '<td class="uk-visible@s uk-text-nowrap">' + esc(r.cdnp || '直连') + '</td>' +
                        '</tr>';
                }).join('');
                box.innerHTML = '<table class="uk-table uk-table-divider uk-table-small uk-table-hover uk-table-middle">' +
                    '<thead><tr><th class="uk-table-shrink">时间</th><th class="uk-table-shrink">IP / 地区</th>' +
                    '<th class="uk-visible@s">运营商</th><th class="uk-table-expand">访问页面</th>' +
                    '<th class="uk-visible@s">来源</th><th class="uk-visible@s uk-table-shrink">线路</th></tr></thead>' +
                    '<tbody>' + (body || '<tr><td colspan="6" class="uk-text-center uk-text-meta">暂无访问记录</td></tr>') + '</tbody></table>' +
                    '<div class="uk-text-meta uk-margin-small-top uk-hidden@s">点击任意一行查看完整详情</div>' +
                    '<div class="uk-margin-top">' + pagerHtml({ id: 'visitPager', total: total, page: page, limit: limit }) + '</div>';
                refresh(box);
                bindPager(box, {
                    id: 'visitPager', total: total, page: page, limit: limit,
                    onChange: function (p, l) { state.page = p; state.limit = l; loadLogs(); }
                });
            });
        }
        api('visit/overview', null, function (res) {
            var v = res.overview || {}, y = res.yesterday || {}, trend = res.trend || [];
            var regions = res.regions || [], hourly = res.hourly || [], referers = res.referers || [];
            var isps = res.isps || [], pages = res.pages || [];
            var metrics = metricCards([
                ['今日 PV', v.todayPv || 0, delta(v.todayPv, y.pv)],
                ['今日 UV', v.todayUv || 0, delta(v.todayUv, y.uv)],
                ['累计访问', v.total || 0],
                ['昨日 PV', y.pv || 0]
            ]);
            var trendBody = trend.map(function (t) {
                return '<tr><td class="uk-table-expand uk-text-wrap">' + esc(t.date) + '</td>' +
                    '<td class="uk-table-shrink uk-text-right">' + esc(t.pv) + '</td>' +
                    '<td class="uk-table-shrink uk-text-right">' + esc(t.uv) + '</td></tr>';
            }).join('');
            var hourBody = hourly.filter(function (h) { return h.pv > 0; }).map(function (h) {
                return '<tr><td class="uk-table-expand uk-text-wrap">' + esc(h.label) + ':00</td>' +
                    '<td class="uk-table-shrink uk-text-right">' + esc(h.pv) + '</td></tr>';
            }).join('');
            el.innerHTML = metrics +
                '<div class="uk-margin-top"><div class="uk-card uk-card-default">' +
                '<div class="uk-card-header uk-flex uk-flex-middle uk-flex-nowrap">' +
                '<div class="uk-width-expand"><h3 class="uk-card-title uk-margin-remove">访问明细</h3></div>' +
                '<div class="uk-width-auto"><button type="button" class="uk-button uk-button-small uk-button-default uk-text-danger" id="visitClear">' + icon('trash') + ' 清空日志</button></div>' +
                '</div><div class="uk-card-body">' +
                '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-bottom">' +
                '<div class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-input uk-form-small" id="visitKeyword" type="text" placeholder="搜索 IP / 地区 / 页面 / 来源" value="' + esc(state.keyword) + '" style="width:auto;min-width:220px"></div>' +
                '<div class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-input uk-form-small" id="visitDate" type="date" value="' + esc(state.date) + '" style="width:auto;min-width:140px"></div>' +
                '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-right uk-margin-small-bottom" id="visitSearch">' + icon('search') + ' 筛选</button>' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-small-bottom" id="visitReset">重置</button>' +
                '</div><div id="visitLogsBox"></div></div></div></div>' +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                '<div>' + statTable('近 7 天趋势',
                    '<th class="uk-table-expand">日期</th><th class="uk-table-shrink uk-text-right">PV</th><th class="uk-table-shrink uk-text-right">UV</th>',
                    trendBody, '暂无数据', 3) + '</div>' +
                '<div>' + statTable('今日各时段 PV',
                    '<th class="uk-table-expand">时段</th><th class="uk-table-shrink uk-text-right">PV</th>',
                    hourBody, '今日暂无数据', 2) + '</div></div>' +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                '<div>' + distTable('地区分布', '地区', regions) + '</div>' +
                '<div>' + distTable('来源分布', '来源', referers) + '</div></div>' +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                '<div>' + distTable('运营商', '运营商', isps) + '</div>' +
                '<div>' + distTable('热门页面', '页面', pages) + '</div></div>';
            refresh(el);
            $('visitLogsBox').addEventListener('click', function (e) {
                var tr = e.target.closest ? e.target.closest('tr[data-visit-id]') : null;
                if (!tr) return;
                var id = tr.getAttribute('data-visit-id');
                for (var i = 0; i < detailRows.length; i++) {
                    if (String(detailRows[i].id) === id) { openVisitDetail(detailRows[i]); break; }
                }
            });
            $('visitSearch').onclick = function () {
                state.keyword = $('visitKeyword').value.trim();
                state.date = $('visitDate').value.trim();
                state.page = 1;
                loadLogs();
            };
            $('visitKeyword').onkeydown = function (e) { if (e.key === 'Enter') $('visitSearch').click(); };
            $('visitReset').onclick = function () {
                state = { page: 1, limit: state.limit, keyword: '', date: '' };
                $('visitKeyword').value = '';
                $('visitDate').value = '';
                loadLogs();
            };
            $('visitClear').onclick = function () {
                confirmDelete('确定清空全部访问统计记录？此操作不可恢复。', function () {
                    api('visit/clear', { days: 0 }, function (r) { toast(r.msg); VIEWS.visit(el); });
                });
            };
            loadLogs();
        });
    };

    VIEWS['app-jump'] = function (el) {
        var TYPES = {
            platform: '推荐平台', game: '游戏', movie: '影视', adult: '福利',
            video: '短视频', site: '站点', link: '链接'
        };
        var TYPE_OPTIONS = [['', '全部类型'], ['platform', '推荐平台'], ['game', '游戏'], ['movie', '影视'], ['adult', '福利'], ['video', '短视频'], ['site', '站点'], ['link', '链接']];
        var state = { page: 1, limit: 20, keyword: '', app_type: '', date: '' };
        var detailRows = [];
        function typeName(t) { return TYPES[t] || t || '其他'; }
        function cut(s, n) {
            s = String(s == null ? '' : s);
            return s.length > n ? s.slice(0, n) + '…' : s;
        }
        function delta(now, prev) {
            now = now || 0; prev = prev || 0;
            var d = prev ? Math.round((now - prev) / prev * 100) : (now ? 100 : 0);
            var cls = d > 0 ? 'uk-text-success' : (d < 0 ? 'uk-text-danger' : 'uk-text-muted');
            return '<span class="' + cls + ' uk-text-small">' + (d > 0 ? '+' : '') + d + '% 较昨日</span>';
        }
        function metricCards(rows) {
            return '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
                rows.map(function (r) {
                    return '<div><div class="uk-card uk-card-default uk-card-small uk-card-body">' +
                        '<div class="uk-text-meta">' + esc(r[0]) + '</div>' +
                        '<div class="uk-h3 uk-margin-remove-top uk-margin-small-bottom">' + esc(r[1]) + '</div>' +
                        (r[2] ? '<div class="uk-text-meta">' + r[2] + '</div>' : '') +
                        '</div></div>';
                }).join('') + '</div>';
        }
        function statTable(title, head, body, empty, cols) {
            return '<div class="uk-card uk-card-default uk-card-small"><div class="uk-card-body">' +
                '<h3 class="uk-card-title uk-margin-small-bottom">' + esc(title) + '</h3>' +
                '<table class="uk-table uk-table-divider uk-table-small uk-table-hover">' +
                '<thead><tr>' + head + '</tr></thead>' +
                '<tbody>' + (body || '<tr><td colspan="' + (cols || 2) + '" class="uk-text-center uk-text-meta">' + esc(empty || '暂无数据') + '</td></tr>') + '</tbody>' +
                '</table></div></div>';
        }
        function distTable(title, colName, rows) {
            var body = (rows || []).map(function (r) {
                return '<tr><td class="uk-table-expand uk-text-wrap">' + esc(r.name) + '</td>' +
                    '<td class="uk-table-shrink uk-text-right">' + esc(r.count) + '</td></tr>';
            }).join('');
            return statTable(title,
                '<th class="uk-table-expand">' + esc(colName) + '</th><th class="uk-table-shrink uk-text-right">次数</th>',
                body, '暂无数据', 2);
        }
        function openJumpDetail(r) {
            var loc = [r.country, r.province, r.city].filter(Boolean).join(' · ') || '-';
            var dev = [r.device, r.browser, r.os].filter(Boolean).join(' / ') || '-';
            var who = r.member_id ? ('会员 ' + r.member_id) : (r.visitor_key ? ('访客 ' + r.visitor_key) : '-');
            var pairs = [
                ['时间', r.create_time || '-'],
                ['应用名称', r.app_name || '-'],
                ['应用类型', typeName(r.app_type)],
                ['目标链接', r.app_url || '-'],
                ['资源 ID', r.resource_id || '-'],
                ['IP', r.ip || '-'],
                ['地区', loc],
                ['运营商', r.isp || '-'],
                ['入口域名', r.entry_host || '-'],
                ['来源页', r.page || '-'],
                ['Referer', r.referer || '直接访问'],
                ['设备 / 浏览器', dev],
                ['用户', who],
                ['线路', r.cdnp || '直连'],
                ['屏幕', r.screen || '-'],
                ['User-Agent', r.ua || '-']
            ];
            modal('点击详情', '<table class="uk-table uk-table-divider uk-table-small"><tbody>' +
                pairs.map(function (p) {
                    return '<tr><th class="uk-table-shrink uk-text-nowrap">' + esc(p[0]) + '</th>' +
                        '<td class="uk-text-wrap">' + esc(p[1]) + '</td></tr>';
                }).join('') + '</tbody></table>');
        }
        function renderLogs(d) {
            d = d || {};
            var rows = d.rows || [], total = d.total || 0;
            var page = d.page || 1, limit = d.limit != null ? d.limit : state.limit;
            detailRows = rows;
            var body = rows.map(function (r) {
                var loc = [r.province, r.city].filter(Boolean).join(' · ') || r.country || '';
                var t = String(r.create_time || '-');
                var dev = [r.device, r.browser].filter(Boolean).join(' / ');
                var who = r.member_id ? ('会员 ' + r.member_id.slice(0, 12)) : (r.visitor_key ? ('访客 ' + r.visitor_key.slice(0, 10)) : '-');
                return '<tr data-aj-id="' + esc(r.id) + '">' +
                    '<td class="uk-text-nowrap uk-text-meta"><span class="uk-hidden@s">' + esc(cut(t.slice(5), 5)) + '</span><span class="uk-visible@s">' + esc(t) + '</span></td>' +
                    '<td class="uk-text-wrap"><b><span class="uk-hidden@s">' + esc(cut(r.app_name || '-', 8)) + '</span><span class="uk-visible@s">' + esc(cut(r.app_name || '-', 20)) + '</span></b>' + (r.app_type ? ' <span class="uk-label uk-visible@s">' + esc(typeName(r.app_type)) + '</span>' : '') + '</td>' +
                    '<td class="uk-visible@s uk-text-wrap">' + esc(cut(r.app_url || '-', 36)) + '</td>' +
                    '<td class="uk-text-wrap"><span class="uk-hidden@s">' + esc(cut(r.ip || '-', 10)) + '</span><span class="uk-visible@s">' + esc(r.ip || '-') + '</span>' + (loc ? '<div class="uk-text-meta uk-visible@s">' + esc(loc) + '</div>' : '') + '</td>' +
                    '<td class="uk-visible@s uk-text-nowrap">' + esc(cut(r.entry_host || '-', 16)) + '</td>' +
                    '<td class="uk-visible@s uk-text-wrap">' + esc(cut(r.page || '-', 36)) + '</td>' +
                    '<td class="uk-visible@s uk-text-nowrap">' + esc(cut(dev || '-', 12)) + '</td>' +
                    '<td class="uk-visible@s uk-text-nowrap">' + esc(cut(who, 10)) + '</td>' +
                    '</tr>';
            }).join('');
            var box = $('ajLogsBox');
            if (!box) return;
            box.innerHTML = '<table class="uk-table uk-table-divider uk-table-small uk-table-hover uk-table-middle uk-width-1-1">' +
                '<thead><tr><th class="uk-table-shrink">时间</th><th class="uk-table-shrink">应用</th>' +
                '<th class="uk-visible@s">目标链接</th><th class="uk-table-shrink">IP / 地区</th>' +
                '<th class="uk-visible@s uk-table-shrink">入口域名</th><th class="uk-visible@s uk-table-shrink">来源页</th>' +
                '<th class="uk-visible@s uk-table-shrink">设备 / 浏览器</th><th class="uk-visible@s uk-table-shrink">用户</th></tr></thead>' +
                '<tbody>' + (body || '<tr><td colspan="8" class="uk-text-center uk-text-meta">暂无点击记录</td></tr>') + '</tbody></table>' +
                '<div class="uk-text-meta uk-margin-small-top uk-hidden@s">点击任意一行查看完整详情</div>' +
                '<div class="uk-margin-top">' + pagerHtml({ id: 'ajPager', total: total, page: page, limit: limit }) + '</div>';
            refresh(box);
            bindPager(box, {
                id: 'ajPager', total: total, page: page, limit: limit,
                onChange: function (p, l) { state.page = p; state.limit = l; loadLogs(); }
            });
        }
        function loadLogs() {
            var qs = 'page=' + state.page + '&limit=' + state.limit +
                '&keyword=' + encodeURIComponent(state.keyword) +
                '&app_type=' + encodeURIComponent(state.app_type) +
                '&date=' + encodeURIComponent(state.date);
            api('app-jump/logs?' + qs, null, function (res) { renderLogs(res.logs || {}); });
        }
        api('app-jump/logs?page=1&limit=' + state.limit, null, function (res) {
            var s = res.stats || {}, y = s.yesterday || {}, trend = s.trend || [], hourly = s.hourly || [];
            var metrics = metricCards([
                ['今日点击', s.todayPv || 0, delta(s.todayPv, y.pv)],
                ['今日点击 IP', s.todayUv || 0, delta(s.todayUv, y.uv)],
                ['累计点击', s.total || 0],
                ['昨日点击', y.pv || 0]
            ]);
            var trendBody = trend.map(function (t) {
                return '<tr><td class="uk-table-expand uk-text-wrap">' + esc(t.date) + '</td>' +
                    '<td class="uk-table-shrink uk-text-right">' + esc(t.pv) + '</td>' +
                    '<td class="uk-table-shrink uk-text-right">' + esc(t.uv) + '</td></tr>';
            }).join('');
            var hourBody = hourly.filter(function (h) { return h.pv > 0; }).map(function (h) {
                return '<tr><td class="uk-table-expand uk-text-wrap">' + esc(h.label) + ':00</td>' +
                    '<td class="uk-table-shrink uk-text-right">' + esc(h.pv) + '</td></tr>';
            }).join('');
            var typeRows = (s.types || []).map(function (r) {
                return { name: typeName(r.name), count: r.count };
            });

            el.innerHTML = metrics +
                '<div class="uk-margin-top"><div class="uk-card uk-card-default">' +
                '<div class="uk-card-header uk-flex uk-flex-middle uk-flex-nowrap">' +
                '<div class="uk-width-expand"><h3 class="uk-card-title uk-margin-remove">点击明细</h3></div>' +
                '<div class="uk-width-auto"><button type="button" class="uk-button uk-button-small uk-button-default uk-text-danger" id="ajClear">' + icon('trash') + ' 清空日志</button></div>' +
                '</div><div class="uk-card-body">' +
                '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-bottom">' +
                '<div class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-input uk-form-small" id="ajKeyword" type="text" placeholder="搜索应用 / 链接 / IP / 来源页" value="' + esc(state.keyword) + '" style="width:auto;min-width:220px"></div>' +
                '<div class="uk-margin-small-right uk-margin-small-bottom"><select class="uk-select uk-form-small" id="ajType" style="width:auto;min-width:120px">' +
                TYPE_OPTIONS.map(function (o) {
                    return '<option value="' + o[0] + '"' + (state.app_type === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
                }).join('') + '</select></div>' +
                '<div class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-input uk-form-small" id="ajDate" type="date" value="' + esc(state.date) + '" style="width:auto;min-width:140px"></div>' +
                '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-right uk-margin-small-bottom" id="ajSearch">' + icon('search') + ' 筛选</button>' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-small-bottom" id="ajReset">重置</button>' +
                '</div><div id="ajLogsBox"></div></div></div></div>' +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                '<div>' + statTable('近 7 天趋势',
                    '<th class="uk-table-expand">日期</th><th class="uk-table-shrink uk-text-right">PV</th><th class="uk-table-shrink uk-text-right">UV</th>',
                    trendBody, '暂无数据', 3) + '</div>' +
                '<div>' + statTable('今日各时段 PV',
                    '<th class="uk-table-expand">时段</th><th class="uk-table-shrink uk-text-right">PV</th>',
                    hourBody, '今日暂无数据', 2) + '</div></div>' +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                '<div>' + distTable('热门应用', '应用', s.topApps) + '</div>' +
                '<div>' + distTable('应用类型', '类型', typeRows) + '</div></div>' +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                '<div>' + distTable('地区分布', '地区', s.regions) + '</div>' +
                '<div>' + distTable('入口域名', '入口域名', s.entryHosts) + '</div></div>' +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                '<div>' + distTable('设备分布', '设备', s.devices) + '</div>' +
                '<div>' + distTable('浏览器分布', '浏览器', s.browsers) + '</div></div>';
            refresh(el);
            $('ajLogsBox').addEventListener('click', function (e) {
                var tr = e.target.closest ? e.target.closest('tr[data-aj-id]') : null;
                if (!tr) return;
                var id = tr.getAttribute('data-aj-id');
                for (var i = 0; i < detailRows.length; i++) {
                    if (String(detailRows[i].id) === id) { openJumpDetail(detailRows[i]); break; }
                }
            });
            $('ajSearch').onclick = function () {
                state.keyword = $('ajKeyword').value.trim();
                state.app_type = $('ajType').value;
                state.date = $('ajDate').value.trim();
                state.page = 1;
                loadLogs();
            };
            $('ajKeyword').onkeydown = function (e) { if (e.key === 'Enter') $('ajSearch').click(); };
            $('ajReset').onclick = function () {
                state = { page: 1, limit: state.limit, keyword: '', app_type: '', date: '' };
                $('ajKeyword').value = '';
                $('ajType').value = '';
                $('ajDate').value = '';
                loadLogs();
            };
            $('ajClear').onclick = function () {
                confirmDelete('确定清空全部点击记录？此操作不可恢复。', function () {
                    api('app-jump/clear', { days: 0 }, function (r) { toast(r.msg || '已清空'); VIEWS['app-jump'](el); });
                });
            };
            renderLogs(res.logs || {});
        });
    };

    VIEWS['image-optimizer'] = function (el) {
        var running = false;
        function fmt(n) { return (n / 1048576).toFixed(2) + ' MB'; }
        function load() {
            api('image-optimizer/stats', null, function (res) {
                var d = res.stats || {};
                var ext = d.count || {}, bytes = d.bytes || {};
                var order = ['webp', 'png', 'jpg', 'avif', 'gif', 'jpeg', 'bmp', 'tif', 'tiff'];
                var rows = order.filter(function (k) { return ext[k]; }).map(function (k) {
                    return '<tr><td><b>' + esc(k.toUpperCase()) + '</b></td><td>' + ext[k] + '</td><td>' + fmt(bytes[k] || 0) + '</td></tr>';
                }).join('');
                var g = d.imagick || {};
                var fmtList = Object.keys(g.formats || {}).map(function (k) {
                    return '<span class="uk-label uk-margin-small-right">' + esc(k) + (g.formats[k] ? ' ✓' : ' ✗') + '</span>';
                }).join('');
                el.innerHTML =
                    '<div class="uk-grid-small uk-child-width-1-3@s uk-margin-bottom" uk-grid>' +
                    statCard('image', d.totalFiles || 0, '图片总数', 'primary') +
                    statCard('bolt', fmt(d.totalBytes || 0), '当前总占用', 'secondary') +
                    statCard('refresh', d.pendingFiles || 0, '待转换/压缩图片', 'primary') + '</div>' +
                    card('ImageMagick 扩展强制校验',
                        '<div class="uk-flex uk-flex-middle uk-flex-wrap">' +
                        '<span class="uk-label ' + (g.ok ? 'uk-label-success' : 'uk-label-danger') + '">' + (g.ok ? '已满足' : '缺失') + '</span>' +
                        '<span class="uk-text-meta uk-margin-small-left">' + esc(g.version || g.guide || '未检测到扩展') + '</span></div>' +
                        (g.ok ? '<div class="uk-margin-small-top">' + fmtList + '</div>' : '<div class="uk-alert uk-alert-danger uk-margin-top">' + esc(g.guide || '') + '</div>') +
                        '<div class="uk-text-meta uk-margin-small-top">PHP ' + esc(g.phpVersion || '') + ' · ' + esc(g.phpBuild || '') + '；未安装扩展时全部图片上传与转换均被阻止。</div>') +
                    '<div class="uk-margin-top">' + card('存量图片格式分布',
                        '<div class="uk-overflow-auto">' + table('<th>格式</th><th>数量</th><th>体积</th>', rows, '暂无图片', 3) + '</div>') + '</div>' +
                    '<div class="uk-margin-top">' + card('全站 WebP 转换与路径同步',
                        '<p class="uk-text-meta">按后台配置逐批转换为 WebP 并压缩；同步网页、脚本与数据库中的本地图片路径（外链图片不受影响）。大站建议分批执行，可随时中断后继续。</p>' +
                        '<div class="uk-flex uk-flex-middle uk-flex-wrap">' +
                        '<button type="button" class="uk-button uk-button-primary uk-margin-small-right" id="ioStart">' + icon('bolt') + ' 一键转换并同步路径</button>' +
                        '<button type="button" class="uk-button uk-button-default uk-margin-small-right" id="ioSync">仅同步路径引用</button>' +
                        '<button type="button" class="uk-button uk-button-default" id="ioRefresh">刷新统计</button></div>' +
                        '<div id="ioProgress" class="uk-margin-top" hidden><div class="uk-text-small uk-margin-small-bottom" id="ioProgressText">准备中…</div>' +
                        '<progress class="uk-progress" id="ioProgressBar" value="0" max="100"></progress></div>' +
                        '<div id="ioResult" class="uk-margin-small-top"></div>') + '</div>';
                refresh(el);
                $('ioRefresh').onclick = load;
                $('ioSync').onclick = function () {
                    if (running) return;
                    $('ioResult').innerHTML = '<div class="uk-text-meta">同步中…</div>';
                    api('image-optimizer/sync', {}, function (r) {
                        $('ioResult').innerHTML = '<div class="uk-alert uk-alert-success">已同步 ' + (r.files || 0) + ' 个文件、' + (r.dbRows || 0) + ' 条数据库记录</div>';
                        load();
                    }, function (res) { $('ioResult').innerHTML = '<div class="uk-alert uk-alert-danger">' + esc((res && res.msg) || '同步失败') + '</div>'; });
                };
                $('ioStart').onclick = function () {
                    if (running) return;
                    running = true;
                    $('ioStart').disabled = true;
                    $('ioProgress').hidden = false;
                    $('ioResult').innerHTML = '';
                    var offset = 0, limit = 40, total = d.pendingFiles || 0, done = 0, saved = 0, failed = 0, syncDone = false;
                    function step() {
                        api('image-optimizer/batch', { offset: offset, limit: limit, sync: 0 }, function (r) {
                            done += r.done || 0; saved += r.saved || 0; failed += r.failed || 0;
                            total = r.total || total;
                            var pct = total ? Math.min(100, Math.round((offset + limit) / total * 100)) : 100;
                            $('ioProgressBar').value = pct;
                            $('ioProgressText').textContent = '已处理 ' + Math.min(offset + limit, total) + ' / ' + total + ' 张，节省 ' + fmt(saved) + '，失败 ' + failed;
                            if (!r.finished) { offset += limit; step(); return; }
                            $('ioProgressText').textContent = '转换完成，正在同步本地路径引用…';
                            api('image-optimizer/sync', {}, function (s) {
                                running = false;
                                $('ioProgress').hidden = true;
                                $('ioStart').disabled = false;
                                syncDone = true;
                                $('ioResult').innerHTML = '<div class="uk-alert uk-alert-success">转换完成：处理 ' + done + ' 张，节省 ' + fmt(saved) + '；同步 ' + (s.files || 0) + ' 个文件、' + (s.dbRows || 0) + ' 条数据库记录' + (failed ? '，失败 ' + failed + ' 张' : '') + '</div>';
                                load();
                            }, function (res) {
                                running = false; $('ioStart').disabled = false; $('ioProgress').hidden = true;
                                $('ioResult').innerHTML = '<div class="uk-alert uk-alert-warning">转换完成，但路径同步失败：' + esc((res && res.msg) || '未知错误') + '，可点「仅同步路径引用」重试</div>';
                            });
                        }, function (res) {
                            running = false; $('ioStart').disabled = false; $('ioProgress').hidden = true;
                            $('ioResult').innerHTML = '<div class="uk-alert uk-alert-danger">' + esc((res && res.msg) || '转换失败') + '</div>';
                        });
                    }
                    step();
                };
            });
        }
        load();
    };

    VIEWS.admin = function (el) {
        var pState = { page: 1, limit: 20 };
        function load() {
            api('admin/list', null, function (res) {
                var list = res.list || [];
                function rowHtml(a) {
                    return '<tr><td>' + esc(a.id) + '</td><td><b>' + esc(a.username) + '</b></td><td>' + esc(a.nickname) + '</td>' +
                        '<td>' + label(a.status, '正常', '禁用') + '</td>' +
                        '<td>' + esc(a.last_login_time || '-') + '</td><td>' + esc(a.last_login_ip || '-') + '</td>' +
                        '<td><div class="uk-button-group"><a href="#" class="uk-button uk-button-text uk-button-small" data-act="edit" data-id="' + a.id + '">编辑</a>' + (list.length > 1 ? '<a href="#" class="uk-button uk-button-text uk-button-small uk-text-danger" data-act="del" data-id="' + a.id + '">删除</a>' : '') + '</div></td></tr>';
                }
                el.innerHTML = '<div class="uk-margin-bottom"><button class="uk-button uk-button-primary uk-button-small" id="btnAddAdmin">' + icon('plus') + ' 新增管理员</button></div>' +
                    '<div id="adminListArea"></div>';
                refresh(el);
                $('btnAddAdmin').onclick = function () { adminForm(null); };
                localPager(list, pState, {
                    id: 'adminPager',
                    render: function (slice, pagerMarkup) {
                        var area = $('adminListArea');
                        area.innerHTML = card('管理员列表', table('<th>ID</th><th>账号</th><th>昵称</th><th>状态</th><th>最后登录</th><th>登录IP</th><th>操作</th>', slice.map(rowHtml).join(''), '暂无管理员', 7) + pagerMarkup);
                        refresh(area);
                        var acts = area.querySelectorAll('[data-act]');
                        for (var i = 0; i < acts.length; i++) {
                            acts[i].onclick = function (e) {
                                e.preventDefault();
                                var id = this.getAttribute('data-id');
                                var item = list.filter(function (x) { return x.id == id; })[0];
                                if (this.getAttribute('data-act') === 'edit') adminForm(item);
                                else confirmDelete('删除管理员「' + item.username + '」？', function () { api('admin/delete', { id: id }, function (r) { toast(r.msg); load(); }); });
                            };
                        }
                    }
                });
            });
        }
        function adminForm(item) {
            var html = '<form class="uk-form-stacked" onsubmit="return false">' +
                '<div class="uk-margin"><label class="uk-form-label">账号</label><div class="uk-form-controls"><input class="uk-input" id="a_user" value="' + esc(item ? item.username : '') + '"></div></div>' +
                '<div class="uk-margin"><label class="uk-form-label">昵称</label><div class="uk-form-controls"><input class="uk-input" id="a_nick" value="' + esc(item ? item.nickname : '') + '"></div></div>' +
                '<div class="uk-margin"><label class="uk-form-label">密码' + (item ? '（留空不修改）' : '') + '</label><div class="uk-form-controls"><input class="uk-input" id="a_pass" type="password" placeholder="至少 6 位"></div></div>' +
                '<div class="uk-margin"><label class="uk-form-label">状态</label><div class="uk-form-controls"><select class="uk-select" id="a_status"><option value="1"' + (!item || item.status ? ' selected' : '') + '>正常</option><option value="0"' + (item && !item.status ? ' selected' : '') + '>禁用</option></select></div></div>' +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="btnSaveAdmin">保存</button></div></form>';
            modal(item ? '编辑管理员' : '新增管理员', html);
            $('btnSaveAdmin').onclick = function () {
                api('admin/save', { id: item ? item.id : 0, username: $('a_user').value.trim(), nickname: $('a_nick').value.trim(), password: $('a_pass').value, status: $('a_status').value },
                    function (r) { toast(r.msg); closeModal(); load(); });
            };
        }
        load();
    };

    VIEWS.security = function (el) {
        var pBans = { page: 1, limit: 20 }, pLocks = { page: 1, limit: 20 }, pFails = { page: 1, limit: 20 };
        function load() {
            api('ban/list', null, function (res) {
                var bans = res.bans || [], locks = res.locks || [], fails = res.fails || [];
                el.innerHTML =
                    '<div class="uk-flex uk-flex-middle uk-flex-wrap adm-toolbar uk-margin-bottom"><span class="uk-text-small uk-text-muted">登录失败 5 次封禁 IP 30 分钟；30 分钟内 5 个 IP 失败锁定账号 60 分钟。</span><button class="uk-button uk-button-default uk-button-small uk-margin-auto-left" id="btnCdnRefresh">' + icon('refresh') + ' 更新 CDN IP 段</button></div>' +
                    card('IP 封禁列表', '<div id="secBanArea"></div>') +
                    '<div class="uk-margin-top">' + card('账号锁定', '<div id="secLockArea"></div>') + '</div>' +
                    '<div class="uk-margin-top">' + card('登录记录', '<div id="secFailArea"></div>') + '</div>';
                refresh(el);
                $('btnCdnRefresh').onclick = function () { api('cdn/refresh', {}, function (r) { toast(r.msg); }); };
                function bindUnban(scope) {
                    var ub = scope.querySelectorAll('[data-unban]');
                    for (var i = 0; i < ub.length; i++) ub[i].onclick = function (e) { e.preventDefault(); api('ban/unbanIp', { ip: this.getAttribute('data-unban') }, function (r) { toast(r.msg); load(); }); };
                    var ul = scope.querySelectorAll('[data-unlock]');
                    for (var j = 0; j < ul.length; j++) ul[j].onclick = function (e) { e.preventDefault(); api('ban/unlockAdmin', { id: this.getAttribute('data-unlock') }, function (r) { toast(r.msg); load(); }); };
                }
                localPager(bans, pBans, {
                    id: 'secBanPager',
                    render: function (slice, pagerMarkup) {
                        var area = $('secBanArea');
                        area.innerHTML = table('<th>IP</th><th>原因</th><th>到期时间</th><th>操作</th>', slice.map(function (b) {
                            return '<tr><td>' + esc(b.ip) + '</td><td>' + esc(b.reason) + '</td><td>' + esc(new Date(b.expire_time * 1000).toLocaleString()) + '</td><td><a href="#" data-unban="' + esc(b.ip) + '">解除</a></td></tr>';
                        }).join(''), '暂无封禁', 4) + pagerMarkup;
                        bindUnban(area);
                    }
                });
                localPager(locks, pLocks, {
                    id: 'secLockPager',
                    render: function (slice, pagerMarkup) {
                        var area = $('secLockArea');
                        area.innerHTML = table('<th>管理员</th><th>原因</th><th>到期时间</th><th>操作</th>', slice.map(function (l) {
                            return '<tr><td>#' + esc(l.admin_id) + '</td><td>' + esc(l.reason) + '</td><td>' + esc(new Date(l.expire_time * 1000).toLocaleString()) + '</td><td><a href="#" data-unlock="' + l.admin_id + '">解除</a></td></tr>';
                        }).join(''), '暂无锁定', 4) + pagerMarkup;
                        bindUnban(area);
                    }
                });
                localPager(fails, pFails, {
                    id: 'secFailPager',
                    render: function (slice, pagerMarkup) {
                        $('secFailArea').innerHTML = table('<th>IP</th><th>账号</th><th>结果</th><th>时间</th>', slice.map(function (f) {
                            return '<tr><td>' + esc(f.ip) + '</td><td>' + esc(f.username) + '</td><td>' + label(f.success, '成功', '失败') + '</td><td>' + esc(f.create_time) + '</td></tr>';
                        }).join(''), '暂无记录', 4) + pagerMarkup;
                    }
                });
            });
        }
        load();
    };

    VIEWS['upload-security'] = function (el) {
        var ugLogPager = { page: 1, limit: 20 };
        function load() {
            api('upload-guard/overview?limit=0', null, function (res) {
                var c = res.config || {}, profiles = res.profiles || [], logs = res.logs || [];
                el.innerHTML =
                    '<div class="uk-flex uk-flex-middle uk-flex-wrap adm-toolbar uk-margin-bottom">' +
                    '<span class="uk-text-small uk-text-muted">全局上传前置守卫已启用：扩展名+MIME+魔数双重校验、危险载荷扫描、Imagick 重编码去元数据、上传目录禁止脚本执行、审计日志。</span>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-auto-left" id="btnUgClear">' + icon('trash') + ' 清空日志</button></div>' +
                    card('全局上限（不可超过程序硬上限）',
                        '<form id="ugForm" class="uk-grid-small" uk-grid>' +
                        '<div class="uk-width-1-4@s"><label class="uk-form-label">单文件上限 (MB)</label><input class="uk-input" type="number" name="max_file_mb" min="1" max="' + esc(c.max_file_mb) + '" step="0.5" value="' + esc(c.max_file_mb) + '"></div>' +
                        '<div class="uk-width-1-4@s"><label class="uk-form-label">单次总量上限 (MB)</label><input class="uk-input" type="number" name="max_total_mb" min="1" max="' + esc(c.max_total_mb) + '" step="0.5" value="' + esc(c.max_total_mb) + '"></div>' +
                        '<div class="uk-width-1-4@s"><label class="uk-form-label">单次文件数上限</label><input class="uk-input" type="number" name="max_files" min="1" max="' + esc(c.max_files) + '" value="' + esc(c.max_files) + '"></div>' +
                        '<div class="uk-width-1-4@s"><label class="uk-form-label">单 IP 每分钟请求数</label><input class="uk-input" type="number" name="rate_per_min" min="20" max="600" value="' + esc(c.rate_per_min) + '"></div>' +
                        '<div class="uk-width-1-1"><button class="uk-button uk-button-primary uk-button-small" type="submit">' + icon('check') + ' 保存上传限制</button></div>' +
                        '</form>') +
                    '<div class="uk-margin-top">' + card('各场景允许类型', table(
                        '<th>场景</th><th>类别</th><th>单文件上限</th><th>允许扩展名</th><th>重编码</th>',
                        profiles.map(function (p) {
                            return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.kind) + '</td><td>' + esc(p.max_file_mb) + ' MB</td><td>' + esc((p.extensions || []).join(', ')) + '</td><td>' + label(p.reencode, '是', '否') + '</td></tr>';
                        }).join(''), '暂无配置', 5)) + '</div>' +
                    '<div class="uk-margin-top">' + card('最近上传审计日志', '<div id="ugLogBox"></div>') + '</div>';
                localPager(logs, ugLogPager, {
                    id: 'ugLogPager',
                    render: function (slice, pagerMarkup) {
                        var box = $('ugLogBox');
                        if (!box) return;
                        box.innerHTML = table(
                            '<th>时间</th><th>事件</th><th>场景/原因</th><th>文件</th><th>大小</th><th>IP</th>',
                            slice.map(function (l) {
                                return '<tr><td class="uk-text-nowrap uk-text-meta">' + esc(l.time) + '</td><td>' + label(l.event === 'accept', l.event || '-', l.event || '-') + '</td><td>' + esc(l.profile || l.reason || l.message || '-') + '</td><td class="uk-text-meta">' + esc(l.name || l.url || '-') + '</td><td>' + (l.size ? esc(Math.round(l.size / 1024)) + ' KB' : '-') + '</td><td class="uk-text-meta">' + esc(l.ip || '-') + '</td></tr>';
                            }).join(''), '暂无记录', 6) + pagerMarkup;
                    }
                });
                var form = $('ugForm');
                form.onsubmit = function (e) {
                    e.preventDefault();
                    var fd = new FormData(form), body = {};
                    fd.forEach(function (v, k) { body[k] = v; });
                    api('upload-guard/config-save', body, function (r) { toast(r.msg); load(); });
                };
                $('btnUgClear').onclick = function () {
                    api('upload-guard/clear-log', {}, function (r) { toast(r.msg); load(); });
                };
            });
        }
        load();
    };

    VIEWS['multi-node'] = function (el) {
        var importing = false;
        var importLines = [];
        var pollTimer = null;
        function fmt(n) {
            n = Number(n || 0);
            return n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : Math.round(n / 1024) + ' KB';
        }
        function schedule(phase) {
            if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
            // 停留在独立页时每 3 秒自触发一次响应，推动自动入库与缓存预热直至完成
            if (phase && phase !== 'done') {
                pollTimer = setTimeout(function () {
                    if (state.view === 'multi-node') load();
                }, 3000);
            }
        }
        function load() {
            if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
            api('multi-node/overview', null, function (res) {
                if (res.db_supported === false) {
                    el.innerHTML =
                        card('多节点服务 · 当前数据库不支持',
                            '<div class="uk-alert uk-alert-warning" uk-alert>' +
                            '<p class="uk-margin-remove">当前程序连接的是 <strong>SQLite</strong> 单文件数据库，无法供多台云服务器共享，因此多节点服务已禁用、自动同步不会启动。</p>' +
                            '</div>' +
                            '<p class="uk-text-small uk-text-muted">解决方法：先开启「SQLite转MySQL」插件，把当前 SQLite 数据（含图片 BLOB）完整迁移到 MySQL，并切换 .env 连接后，再回来开启多节点服务。</p>' +
                            '<div class="uk-flex uk-flex-wrap">' +
                            '<button class="uk-button uk-button-primary uk-button-small" data-view="sqlite-to-mysql">' + icon('server') + ' 前往 SQLite转MySQL</button>' +
                            '<button class="uk-button uk-button-default uk-button-small uk-margin-small-left" id="mnDbRefresh">' + icon('refresh') + ' 重新检测</button></div>') +
                        '<div class="uk-margin-top">' + card('多节点服务说明',
                            '<ul class="uk-list uk-list-bullet uk-text-small uk-margin-remove">' +
                            '<li>多节点服务要求所有服务器连接同一个集中式 MySQL 数据库；SQLite 只能单机使用。</li>' +
                            '<li>迁移到 MySQL 后，开启插件即自动启用图片 BLOB 共享与本地缓存，节点编号自动生成，首次响应后自动入库并预热缓存。</li>' +
                            '<li>已接入性能驱动：文件锁、时间/数量预算、间隔节流与哈希集合缓存，防止并发与数据库压力过大。</li>' +
                            '</ul>') + '</div>';
                    $('mnDbRefresh').onclick = function () { load(); };
                    refresh(el);
                    return;
                }
                var s = res.stats || {}, a = res.auto || {}, c = s.config || {}, blob = s.blob || {}, cache = s.cache || {};
                var budget = a.budget || {}, dirs = s.import_dirs || [];
                var dirOpts = dirs.map(function (d) {
                    return '<option value="' + esc(d) + '">' + esc(d) + '</option>';
                }).join('');
                function ts(v) { return v ? new Date(v * 1000).toLocaleString('zh-CN', { hour12: false }) : '—'; }
                el.innerHTML =
                    '<div class="uk-flex uk-flex-middle uk-flex-wrap adm-toolbar uk-margin-bottom">' +
                    '<span class="uk-text-small uk-text-muted">开启插件即自动启动图片 BLOB 共享与本节点缓存；节点编号自动生成且互不冲突，首次响应后自动入库并预热缓存，无需手动。</span>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-auto-left" id="mnRefresh">' + icon('refresh') + ' 刷新</button>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-left" id="mnClearCache">' + icon('trash') + ' 清理本节点缓存</button></div>' +
                    '<div class="uk-grid-small uk-child-width-1-2@s uk-child-width-1-3@m" uk-grid>' +
                    '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">本节点自动编号</div><div class="uk-h4 uk-margin-remove uk-text-truncate" title="' + esc(a.node_id || s.node_id || '') + '">' + esc(a.node_id || s.node_id || '-') + '</div><div class="uk-text-meta">随机生成，永久固定</div></div></div>' +
                    '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">自动同步状态</div><div class="uk-h4 uk-margin-remove">' + esc(a.phase_label || '待启动') + '</div><div class="uk-text-meta">进度 ' + esc(a.progress || 0) + '% · 已运行 ' + esc(a.runs || 0) + ' 次</div></div></div>' +
                    '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">性能驱动防护</div><div class="uk-h4 uk-margin-remove">' + label(budget.perf_enabled, '已接入', '保守降级') + '</div><div class="uk-text-meta">单步 ' + esc(budget.max_seconds || 0.15) + 's / ' + esc(budget.max_files || 8) + ' 张</div></div></div>' +
                    '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">图片 BLOB 共享</div><div class="uk-h4 uk-margin-remove">' + label(s.blob_enabled, '自动启动', '未启用') + '</div></div></div>' +
                    '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">数据库图片库</div><div class="uk-h4 uk-margin-remove">' + esc(blob.files || 0) + ' 张</div><div class="uk-text-meta">' + fmt(blob.bytes) + '</div></div></div>' +
                    '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">本节点本地缓存</div><div class="uk-h4 uk-margin-remove">' + esc(cache.files || 0) + ' 张</div><div class="uk-text-meta">' + fmt(cache.bytes) + '</div></div></div>' +
                    '</div>' +
                    '<div class="uk-margin-top">' + card('自动入库与缓存预热',
                        '<div class="uk-progress uk-margin-small-bottom"><div class="uk-progress-bar" style="width:' + esc(a.progress || 0) + '%"></div></div>' +
                        '<div class="uk-grid-small uk-text-small uk-child-width-1-2@s" uk-grid>' +
                        '<div><div class="uk-text-meta">累计自动入库</div><div>' + esc(a.imported_total || 0) + ' 张 / 存量 ' + esc(a.total_files || 0) + ' 张</div></div>' +
                        '<div><div class="uk-text-meta">累计缓存预热</div><div>' + esc(a.warmed_total || 0) + ' 张 · 当前本地 ' + esc(a.cached_files || cache.files || 0) + ' 张</div></div>' +
                        '<div><div class="uk-text-meta">首次自运行</div><div>' + ts(a.first_run_at) + '</div></div>' +
                        '<div><div class="uk-text-meta">最近自运行</div><div>' + ts(a.last_run_at) + '</div></div>' +
                        '</div>' +
                        '<div class="uk-text-meta uk-margin-small-top">首次响应后自动启动，每次响应续跑一小批（带文件锁与间隔节流），接入性能驱动按预算分片执行，防止并发与数据库压力过大。' + (a.last_error ? ' 最近异常：' + esc(a.last_error) : '') + '</div>') + '</div>' +
                    '<div class="uk-margin-top">' + card('共享设置',
                        '<form id="mnForm" class="uk-grid-small" uk-grid>' +
                        '<div class="uk-width-1-3@s"><label class="uk-form-label">图片 BLOB 共享</label><select class="uk-select" name="blob_images">' +
                        '<option value="0"' + (Number(c.blob_images) ? '' : ' selected') + '>关闭（沿用本地文件）</option>' +
                        '<option value="1"' + (Number(c.blob_images) ? ' selected' : '') + '>开启（上传自动入库）</option></select></div>' +
                        '<div class="uk-width-1-3@s"><label class="uk-form-label">本节点本地缓存</label><select class="uk-select" name="local_cache">' +
                        '<option value="1"' + (Number(c.local_cache) === 0 ? '' : ' selected') + '>开启（推荐）</option>' +
                        '<option value="0"' + (Number(c.local_cache) === 0 ? ' selected' : '') + '>关闭（每次读库）</option></select></div>' +
                        '<div class="uk-width-1-4@s"><label class="uk-form-label">单图入库上限 (MB)</label><input class="uk-input" type="number" name="max_blob_mb" min="0.1" max="8" step="0.1" value="' + esc(c.max_blob_mb || 2) + '"></div>' +
                        '<div class="uk-width-1-1"><button class="uk-button uk-button-primary uk-button-small" type="submit">' + icon('check') + ' 保存设置</button></div>' +
                        '</form>') + '</div>' +
                    '<div class="uk-margin-top">' + card('手动补跑（可选）',
                        '<div class="uk-text-small uk-text-muted uk-margin-small-bottom">正常情况下无需操作，节点响应后会自动分片入库；此处仅用于需要立即补跑某个目录时。</div>' +
                        '<div class="uk-flex uk-flex-wrap uk-flex-middle">' +
                        '<select class="uk-select uk-form-width-large uk-margin-small-right" id="mnImportDir">' + dirOpts + '</select>' +
                        '<button class="uk-button uk-button-default uk-button-small" id="mnImportBtn"' + (importing ? ' disabled' : '') + '>' + icon('upload') + ' 立即补跑</button>' +
                        '<span class="uk-text-meta uk-margin-small-left" id="mnImportState">' + (importing ? '导入中...' : '') + '</span></div>' +
                        (importLines.length ? '<div class="uk-margin-small-top uk-text-meta">' + importLines.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '</div>' : '')) + '</div>' +
                    '<div class="uk-margin-top">' + card('部署说明',
                        '<ul class="uk-list uk-list-bullet uk-text-small uk-margin-remove">' +
                        '<li>多节点必须连接同一个集中式数据库（MySQL/PostgreSQL）；SQLite 为单机文件库，不适合多机共享。</li>' +
                        '<li>开启插件后自动启用「图片 BLOB 共享」与「本节点本地缓存」，并在每台服务器首次响应后自动入库存量图片、预热本地缓存。</li>' +
                        '<li>每台服务器首次运行时自动生成随机节点编号（如 nd-xxxxxx-xxxxxxxxxx），本地固定保存，不写入共享配置，互不冲突。</li>' +
                        '<li>后台新上传的图片经上传安全守卫与 WebP 重编码即时入库并返回 <code>/asset/{sha256}.webp</code>，所有节点按内容哈希本地不可变缓存，无需节点间同步。</li>' +
                        '<li>已接入性能驱动：开启时用缓存保存已入库哈希集合并放宽单步预算，关闭时自动降级为保守预算，配合文件锁与间隔节流防止炸崩。</li>' +
                        '</ul>') + '</div>';
                $('mnRefresh').onclick = function () { load(); };
                $('mnClearCache').onclick = function () {
                    api('multi-node/cache-clear', {}, function (r) { toast(r.msg); load(); });
                };
                $('mnForm').onsubmit = function (e) {
                    e.preventDefault();
                    var fd = new FormData($('mnForm')), body = {};
                    fd.forEach(function (v, k) { body[k] = v; });
                    api('multi-node/config-save', body, function (r) { toast(r.msg); load(); });
                };
                $('mnImportBtn').onclick = function () {
                    if (importing) return;
                    var dir = $('mnImportDir').value;
                    importing = true;
                    $('mnImportBtn').disabled = true;
                    function step(offset) {
                        api('multi-node/import', { dir: dir, offset: offset, limit: 40 }, function (r) {
                            if (!r.ok) {
                                importing = false;
                                toast(r.msg);
                                load();
                                return;
                            }
                            var res = r.result || {};
                            importLines.unshift(res.dir + ' 偏移 ' + res.offset + '：导入 ' + res.imported + ' 张，跳过 ' + res.skipped + ' 张');
                            importLines = importLines.slice(0, 12);
                            if (!res.done && res.scanned > 0) {
                                if ($('mnImportState')) $('mnImportState').textContent = '已扫描 ' + (res.offset + res.scanned) + ' / ' + (res.total || '?');
                                step(res.offset + res.scanned);
                            } else {
                                importing = false;
                                toast('导入完成：本次新增 ' + res.imported + ' 张');
                                load();
                            }
                        }, function () {
                            importing = false;
                            load();
                        });
                    }
                    step(0);
                };
                schedule(a.phase);
            }, function (res) {
                if (res && String(res.msg || '').indexOf('未开启') >= 0) {
                    el.innerHTML = card('多节点服务',
                        '<p class="uk-text-small uk-text-muted">多节点服务插件当前为关闭状态。开启后可使用图片 BLOB 跨节点共享、内容哈希缓存与存量图片导入。</p>' +
                        '<button class="uk-button uk-button-primary uk-button-small" id="mnEnable">' + icon('check') + ' 开启多节点服务</button>');
                    $('mnEnable').onclick = function () {
                        api('plugin/toggle', { name: 'multi_node', enabled: 1 }, function (r) {
                            toast(r.msg);
                            load();
                        });
                    };
                    refresh(el);
                } else {
                    toast((res && res.msg) || '加载失败', 'danger');
                }
            });
        }
        load();
    };

    VIEWS['sqlite-to-mysql'] = function (el) {
        var timer = null, migrating = false, lastCfg = null, lastOverview = null, testMsg = '';
        var smBackupPager = { page: 1, limit: 20 };
        function fmt(n) {
            n = Number(n || 0);
            return n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : (n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : Math.round(n / 1024) + ' KB');
        }
        function ts(v) { return v ? new Date(v * 1000).toLocaleString('zh-CN', { hour12: false }) : '—'; }
        function stopTimer() { if (timer) { clearTimeout(timer); timer = null; } }
        function readForm() {
            var f = $('smForm');
            if (!f) return {};
            var fd = new FormData(f), body = {};
            fd.forEach(function (v, k) { body[k] = v; });
            return body;
        }
        function load() {
            stopTimer();
            api('sqlite-to-mysql/overview', null, function (res) {
                if (state.view !== 'sqlite-to-mysql') return;
                if (!res.ok) { toast(res.msg || '加载失败', 'danger'); return; }
                lastOverview = res;
                render(res, true);
            }, function () { toast('加载失败', 'danger'); });
        }
        function render(res, auto) {
            var st = res.state || {}, c = res.config || {}, budget = res.budget || {}, tables = res.tables || [];
            var backups = res.backups || [];
            lastCfg = c;
            var toolbar = '<div class="uk-flex uk-flex-middle uk-flex-wrap adm-toolbar uk-margin-bottom">' +
                '<span class="uk-text-small uk-text-muted">把当前 SQLite 数据（含全部表、索引与图片 BLOB）完整迁移到 MySQL，校验后一键切换 .env；这是开启「多节点服务」的前置步骤。</span>' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-auto-left" id="smRefresh">' + icon('refresh') + ' 刷新</button></div>';

            if (!res.plugin_enabled) {
                el.innerHTML = toolbar + card('SQLite转MySQL',
                    '<p class="uk-text-small uk-text-muted">当前数据库：' + esc(res.is_sqlite ? 'SQLite' : 'MySQL') + '。插件默认关闭，开启后可执行目标库连接测试、分批迁移、一致性校验与 .env 一键切换（含自动备份与回滚）。</p>' +
                    '<button class="uk-button uk-button-primary uk-button-small" id="smEnable">' + icon('check') + ' 开启 SQLite转MySQL 插件</button>');
                $('smEnable').onclick = function () {
                    api('plugin/toggle', { name: 'sqlite_to_mysql', enabled: 1 }, function (r) { toast(r.msg); load(); });
                };
                $('smRefresh').onclick = load;
                refresh(el);
                return;
            }

            if (!res.is_sqlite) {
                el.innerHTML = toolbar + card('当前已切换到 MySQL',
                    '<div class="uk-alert uk-alert-success" uk-alert><p class="uk-margin-remove">程序当前已使用 MySQL 数据库，无需再次迁移。现在可以前往「多节点服务」开启跨节点图片共享。</p></div>' +
                    '<div class="uk-flex uk-flex-wrap">' +
                    '<button class="uk-button uk-button-primary uk-button-small" data-view="multi-node">' + icon('server') + ' 前往多节点服务</button>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-left" id="smRollback">' + icon('history') + ' 回滚 .env 到 SQLite</button></div>' +
                    (backups.length ? '<div class="uk-margin-small-top uk-text-meta">可用备份：' + backups.map(function (b) { return esc(b.name) + '（' + esc(b.time) + '）'; }).join('、') + '</div>' : ''));
                $('smRollback').onclick = function () {
                    if (!confirm('确定恢复最近一份 .env 备份并切回 SQLite 吗？恢复后需重启 PHP 服务，且 MySQL 中的新数据需重新迁移才会生效。')) return;
                    api('sqlite-to-mysql/rollback-env', { confirm: 1 }, function (r) { toast(r.msg, r.ok ? 'success' : 'danger'); load(); });
                };
                $('smRefresh').onclick = load;
                refresh(el);
                return;
            }

            var pct = st.phase === 'done' ? 100 : Math.round((Number(st.table_index || 0) / Math.max(1, tables.length)) * 100);
            var phaseLabel = st.phase === 'done' ? '迁移完成，待校验与切换' : (st.phase === 'migrating' ? '正在分批迁移' : (st.phase === 'ready' ? '待开始' : esc(st.phase || '待开始')));
            var tableRows = tables.map(function (t) {
                var same = Number(t.target_rows) === Number(t.rows);
                return '<tr><td>' + esc(t.name) + '</td><td>' + esc(t.rows) + '</td><td>' + esc(t.target_rows || 0) + '</td><td>' + label(same, '一致', '待迁移') + '</td></tr>';
            }).join('');

            el.innerHTML = toolbar +
                '<div class="uk-grid-small uk-child-width-1-2@s uk-child-width-1-4@m" uk-grid>' +
                '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">当前数据库</div><div class="uk-h4 uk-margin-remove">SQLite</div><div class="uk-text-meta">' + esc(res.source_file || '') + '</div></div></div>' +
                '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">源数据规模</div><div class="uk-h4 uk-margin-remove">' + tables.length + ' 张表 / ' + esc(res.source_rows || 0) + ' 行</div><div class="uk-text-meta">' + fmt(res.source_bytes) + '</div></div></div>' +
                '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">目标 MySQL</div><div class="uk-h4 uk-margin-remove">' + label(res.target_ok, '已连通', '待配置') + '</div><div class="uk-text-meta">' + esc((c.host || '') + ':' + (c.port || '') + '/' + (c.dbname || '未填写')) + '</div></div></div>' +
                '<div><div class="uk-card uk-card-default uk-card-body"><div class="uk-text-meta">性能驱动防护</div><div class="uk-h4 uk-margin-remove">' + label(budget.perf_enabled, '已接入', '保守降级') + '</div><div class="uk-text-meta">单步 ' + esc(budget.max_seconds || 0.6) + 's / ' + esc(budget.max_rows || 50) + ' 行</div></div></div>' +
                '</div>' +
                '<div class="uk-margin-top">' + card('① 目标 MySQL 连接配置',
                    '<form id="smForm" class="uk-grid-small" uk-grid>' +
                    '<div class="uk-width-1-4@s"><label class="uk-form-label">主机地址</label><input class="uk-input" name="host" value="' + esc(c.host || '127.0.0.1') + '"></div>' +
                    '<div class="uk-width-1-5@s"><label class="uk-form-label">端口</label><input class="uk-input" name="port" value="' + esc(c.port || '3306') + '"></div>' +
                    '<div class="uk-width-1-3@s"><label class="uk-form-label">数据库名（需先创建）</label><input class="uk-input" name="dbname" value="' + esc(c.dbname || '') + '" placeholder="coolnav"></div>' +
                    '<div class="uk-width-1-4@s"><label class="uk-form-label">用户名</label><input class="uk-input" name="user" value="' + esc(c.user || '') + '"></div>' +
                    '<div class="uk-width-1-4@s"><label class="uk-form-label">密码' + (c.has_password ? '（已保存，留空沿用）' : '') + '</label><input class="uk-input" type="password" name="password" autocomplete="new-password" placeholder="' + (c.has_password ? '已保存' : 'MySQL 密码') + '"></div>' +
                    '<div class="uk-width-1-5@s"><label class="uk-form-label">字符集</label><select class="uk-select" name="charset"><option value="utf8mb4"' + (c.charset === 'utf8' ? '' : ' selected') + '>utf8mb4</option><option value="utf8"' + (c.charset === 'utf8' ? ' selected' : '') + '>utf8</option></select></div>' +
                    '<div class="uk-width-1-5@s"><label class="uk-form-label">表前缀</label><input class="uk-input" name="prefix" value="' + esc(c.prefix || 'kk_') + '"></div>' +
                    '<div class="uk-width-1-1 uk-flex uk-flex-wrap">' +
                    '<button class="uk-button uk-button-default uk-button-small" type="button" id="smTest">' + icon('bolt') + ' 测试连接</button>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-left" type="button" id="smSave">' + icon('check') + ' 保存配置</button>' +
                    '<span class="uk-text-meta uk-margin-small-left" id="smTestMsg">' + esc(testMsg) + '</span></div>' +
                    '</form>') + '</div>' +
                '<div class="uk-margin-top">' + card('② 迁移进度与执行',
                    '<div class="uk-progress uk-margin-small-bottom"><div class="uk-progress-bar" style="width:' + pct + '%"></div></div>' +
                    '<div class="uk-grid-small uk-text-small uk-child-width-1-2@s uk-child-width-1-4@m" uk-grid>' +
                    '<div><div class="uk-text-meta">当前阶段</div><div>' + phaseLabel + '</div></div>' +
                    '<div><div class="uk-text-meta">表进度</div><div>' + esc(st.table_index || 0) + ' / ' + tables.length + ' 张</div></div>' +
                    '<div><div class="uk-text-meta">累计迁移</div><div>' + esc(st.rows || 0) + ' 行 / ' + fmt(st.bytes) + '</div></div>' +
                    '<div><div class="uk-text-meta">执行次数 / 最近</div><div>' + esc(st.runs || 0) + ' 次 · ' + ts(st.updated_at) + '</div></div>' +
                    '</div>' +
                    (st.last_error ? '<div class="uk-alert uk-alert-danger uk-margin-small-top" uk-alert><p class="uk-margin-remove">' + esc(st.last_error) + '</p></div>' : '') +
                    '<div class="uk-flex uk-flex-wrap uk-margin-small-top">' +
                    '<button class="uk-button uk-button-default uk-button-small" id="smSchema">' + icon('settings') + ' 创建目标表结构</button>' +
                    '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-left" id="smMigrate"' + (st.phase === 'done' || migrating ? ' disabled' : '') + '>' + icon('play') + ' ' + (migrating ? '迁移中...' : (st.phase === 'migrating' ? '继续迁移' : '开始迁移')) + '</button>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-left" id="smVerify">' + icon('check') + ' 校验数据</button>' +
                    '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-left" id="smSwitch">' + icon('server') + ' 切换到 MySQL</button>' +
                    '</div>' +
                    '<div class="uk-flex uk-flex-wrap uk-margin-small-top">' +
                    '<button class="uk-button uk-button-text uk-button-small" id="smReset">重置进度</button>' +
                    '<button class="uk-button uk-button-text uk-button-small uk-margin-small-left uk-text-danger" id="smClear">清空目标同名表重迁</button>' +
                    '</div>' +
                    '<div class="uk-text-meta uk-margin-small-top">迁移按响应分片自动推进，使用文件锁、时间预算与断点续跑；含图片 BLOB 的表使用更小批次，接入性能驱动自适应预算。切换前会自动校验行数与抽样内容，并备份原 .env。</div>') + '</div>' +
                '<div class="uk-margin-top">' + card('表数据对照', table(
                    '<th>表名</th><th>SQLite 行数</th><th>MySQL 行数</th><th>状态</th>',
                    tableRows, '暂无表', 4)) + '</div>' +
                '<div class="uk-margin-top">' + card('.env 备份与回滚', '<div id="smBackupBox"></div>') + '</div>' +
                '<div class="uk-margin-top">' + card('操作说明',
                    '<ol class="uk-list uk-list-decimal uk-text-small uk-margin-remove">' +
                    '<li>在 MySQL 中先创建空数据库并授权（需要 CREATE / ALTER / INDEX / SELECT / INSERT / UPDATE / DELETE 权限）。</li>' +
                    '<li>填写目标连接并「测试连接」，通过后「保存配置」，再点「创建目标表结构」。</li>' +
                    '<li>点「开始迁移」，页面会按响应分片自动推进直到完成；刷新页面也不会丢失进度（源文件指纹绑定）。</li>' +
                    '<li>点「校验数据」确认行数与抽样内容一致，再点「切换到 MySQL」：系统自动备份 .env 并写入新连接。</li>' +
                    '<li>刷新后台并重启 PHP 服务，确认站点正常后，前往「多节点服务」开启插件即可使用跨节点图片共享。</li>' +
                    '</ol>') + '</div>';

            localPager(backups, smBackupPager, {
                id: 'smBackupPager',
                render: function (slice, pagerMarkup) {
                    var bb = $('smBackupBox');
                    if (!bb) return;
                    bb.innerHTML = table(
                        '<th>备份文件</th><th>时间</th><th>大小</th><th>操作</th>',
                        slice.map(function (b) {
                            return '<tr><td>' + esc(b.name) + '</td><td>' + esc(b.time) + '</td><td>' + fmt(b.size) + '</td><td><button class="uk-button uk-button-default uk-button-mini" data-rollback="' + esc(b.name) + '">恢复</button></td></tr>';
                        }).join(''), '暂无备份', 4) + pagerMarkup;
                }
            });

            $('smRefresh').onclick = load;
            $('smTest').onclick = function () {
                api('sqlite-to-mysql/test-connection', readForm(), function (r) {
                    testMsg = r.msg || '';
                    $('smTestMsg').textContent = testMsg;
                    toast(testMsg, r.ok ? 'success' : 'danger');
                });
            };
            $('smSave').onclick = function () {
                api('sqlite-to-mysql/config-save', readForm(), function (r) {
                    toast(r.msg, r.ok ? 'success' : 'danger');
                    load();
                });
            };
            $('smSchema').onclick = function () {
                api('sqlite-to-mysql/create-schema', readForm(), function (r) { toast(r.msg || '完成', r.ok ? 'success' : 'danger'); load(); });
            };
            $('smMigrate').onclick = function () {
                if (migrating) return;
                migrating = true;
                $('smMigrate').disabled = true;
                step();
            };
            $('smVerify').onclick = function () {
                api('sqlite-to-mysql/verify', {}, function (r) { toast(r.msg || '校验完成', r.ok ? 'success' : 'danger'); });
            };
            $('smSwitch').onclick = function () {
                if (!confirm('确认已迁移完成并切换到 MySQL？切换后程序将立即连接 MySQL，原 .env 会自动备份可回滚。')) return;
                api('sqlite-to-mysql/switch-env', Object.assign({ confirm: 1 }, readForm()), function (r) { toast(r.msg || '切换完成', r.ok ? 'success' : 'danger'); load(); });
            };
            $('smReset').onclick = function () {
                api('sqlite-to-mysql/reset-state', {}, function (r) { toast(r.msg); load(); });
            };
            $('smClear').onclick = function () {
                if (!confirm('确定清空 MySQL 目标库中与当前 SQLite 同名的全部表数据并重新迁移吗？此操作只影响目标 MySQL 库。')) return;
                api('sqlite-to-mysql/clear-target', Object.assign({ confirm: 1 }, readForm()), function (r) { toast(r.msg || '完成', r.ok ? 'success' : 'danger'); load(); });
            };
            var rb = el.querySelectorAll('[data-rollback]');
            for (var i = 0; i < rb.length; i++) {
                rb[i].onclick = function () {
                    var name = this.getAttribute('data-rollback');
                    if (!confirm('确定从 ' + name + ' 恢复 .env 吗？恢复后需重启 PHP 服务。')) return;
                    api('sqlite-to-mysql/rollback-env', { confirm: 1, name: name }, function (r) { toast(r.msg, r.ok ? 'success' : 'danger'); load(); });
                };
            }
            refresh(el);
            if (auto && !migrating && res.state && res.state.phase === 'migrating' && res.plugin_enabled) {
                timer = setTimeout(step, 2500);
            }
        }
        function step() {
            api('sqlite-to-mysql/migrate-batch', readForm(), function (r) {
                if (!r.ok) {
                    migrating = false;
                    toast(r.msg || '迁移出错', 'danger');
                    load();
                    return;
                }
                if (r.done) {
                    migrating = false;
                    toast('迁移完成，请点击「校验数据」后切换数据库', 'success');
                    load();
                    return;
                }
                api('sqlite-to-mysql/overview', null, function (o) {
                    if (o.ok && state.view === 'sqlite-to-mysql') render(o, false);
                });
                timer = setTimeout(step, 250);
            }, function () {
                migrating = false;
                load();
            });
        }
        load();
    };

    VIEWS.log = function (el) {
        var state = { page: 1, limit: 20, module: '', keyword: '', date: '' };
        var auState = { page: 1, limit: 20, task: '', status: '', keyword: '' };
        el.innerHTML = '<ul class="uk-tab">' +
            '<li class="uk-active" id="logTabOps"><a href="#">操作日志</a></li>' +
            '<li id="logTabAuto"><a href="#">自动化执行日志</a></li>' +
            '</ul><div id="logPaneOps"></div><div id="logPaneAuto" hidden></div>';
        function switchTab(name) {
            var isOps = name === 'ops';
            $('logTabOps').classList.toggle('uk-active', isOps);
            $('logTabAuto').classList.toggle('uk-active', !isOps);
            $('logPaneOps').hidden = !isOps;
            $('logPaneAuto').hidden = isOps;
            if (isOps) load(); else loadAuto();
        }
        $('logTabOps').onclick = function (e) { e.preventDefault(); switchTab('ops'); };
        $('logTabAuto').onclick = function (e) { e.preventDefault(); switchTab('auto'); };

        function distTable(title, colName, rows, labelFn) {
            var body = (rows || []).map(function (r) {
                return '<tr><td>' + esc(labelFn(r)) + '</td><td class="uk-text-right">' + esc(r.cnt) + '</td></tr>';
            }).join('');
            return '<div class="uk-card uk-card-default uk-card-small"><div class="uk-card-body">' +
                '<h3 class="uk-card-title uk-margin-small-bottom">' + esc(title) + '</h3>' +
                '<table class="uk-table uk-table-divider uk-table-small uk-table-hover">' +
                '<thead><tr><th class="uk-table-expand">' + esc(colName) + '</th><th class="uk-table-shrink uk-text-right">次数</th></tr></thead>' +
                '<tbody>' + (body || '<tr><td colspan="2" class="uk-text-center uk-text-meta">暂无数据</td></tr>') + '</tbody>' +
                '</table></div></div>';
        }
        function metricCards(rows) {
            return '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
                rows.map(function (r) {
                    return '<div><div class="uk-card uk-card-default uk-card-small uk-card-body">' +
                        '<div class="uk-text-meta">' + esc(r[0]) + '</div>' +
                        '<div class="uk-h3 uk-margin-remove-top uk-margin-small-bottom">' + esc(r[1]) + '</div>' +
                        '</div></div>';
                }).join('') + '</div>';
        }

        function load() {
            var pane = $('logPaneOps');
            var qs = 'page=' + state.page + '&limit=' + state.limit + '&module=' + encodeURIComponent(state.module) +
                '&keyword=' + encodeURIComponent(state.keyword) + '&date=' + encodeURIComponent(state.date);
            api('log/list?' + qs, null, function (res) {
                var list = res.list || [], stats = res.stats || {}, modules = res.modules || [];
                var total = res.total || 0;
                var rows = list.map(function (r) {
                    return '<tr>' +
                        '<td class="uk-text-nowrap uk-text-meta">' + esc(r.create_time) + '</td>' +
                        '<td class="uk-text-nowrap">' + esc(r.admin_nick || r.admin_user || '系统') + '</td>' +
                        '<td class="uk-text-nowrap"><span class="uk-label">' + esc(r.module) + '</span></td>' +
                        '<td>' + esc(r.action) + '</td>' +
                        '<td>' + esc(r.target || '-') + '</td>' +
                        '<td class="uk-text-meta">' + esc(r.detail || '-') + '</td>' +
                        '<td class="uk-text-nowrap">' + esc(r.ip || '-') + (r.region ? '（' + esc(r.region) + '）' : '') + '</td>' +
                        '</tr>';
                }).join('');
                var modOpts = modules.map(function (m) {
                    return '<option value="' + esc(m) + '"' + (state.module === m ? ' selected' : '') + '>' + esc(m) + '</option>';
                }).join('');
                var metrics = metricCards([
                    ['累计操作', stats.total || 0],
                    ['今日操作', stats.today || 0],
                    ['涉及模块', modules.length],
                    ['操作人', (stats.by_admin || []).length]
                ]);
                var filters = '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-bottom">' +
                    '<div class="uk-margin-small-right uk-margin-small-bottom"><select class="uk-select uk-form-small" id="logModule" style="width:auto;min-width:130px"><option value="">全部模块</option>' + modOpts + '</select></div>' +
                    '<div class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-input uk-form-small" id="logKeyword" type="text" placeholder="搜索目标/详情/操作人" value="' + esc(state.keyword) + '" style="width:auto;min-width:200px"></div>' +
                    '<div class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-input uk-form-small" id="logDate" type="date" value="' + esc(state.date) + '" style="width:auto;min-width:140px"></div>' +
                    '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-right uk-margin-small-bottom" id="logSearch">' + icon('search') + ' 筛选</button>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-bottom" id="logReset">重置</button>' +
                    '</div>';
                var body = table('<th>时间</th><th>操作人</th><th>模块</th><th>动作</th><th>目标</th><th>详情</th><th>IP（地区）</th>', rows, '暂无操作记录', 7) +
                    '<div class="uk-margin-top">' + pagerHtml({ id: 'logPager', total: total, page: state.page, limit: state.limit }) + '</div>';
                pane.innerHTML = metrics +
                    '<div class="uk-margin-top"><div class="uk-card uk-card-default">' +
                    '<div class="uk-card-header uk-flex uk-flex-middle uk-flex-nowrap">' +
                    '<div class="uk-width-expand"><h3 class="uk-card-title uk-margin-remove">操作明细</h3></div>' +
                    '<div class="uk-width-auto"><button type="button" class="uk-button uk-button-small uk-button-default uk-text-danger" id="logClear">' + icon('trash') + ' 清空日志</button></div>' +
                    '</div><div class="uk-card-body">' + filters + body + '</div></div></div>' +
                    '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                    '<div>' + distTable('模块分布', '模块', stats.by_module || [], function (r) { return r.module; }) + '</div>' +
                    '<div>' + distTable('操作人统计', '操作人', stats.by_admin || [], function (r) { return r.admin_nick || r.admin_user || '系统'; }) + '</div>' +
                    '</div>';
                refresh(pane);
                $('logModule').onchange = function () { state.module = this.value; state.page = 1; load(); };
                $('logSearch').onclick = function () { state.keyword = $('logKeyword').value.trim(); state.date = $('logDate').value.trim(); state.page = 1; load(); };
                $('logKeyword').onkeydown = function (e) { if (e.key === 'Enter') $('logSearch').click(); };
                $('logReset').onclick = function () { state = { page: 1, limit: state.limit, module: '', keyword: '', date: '' }; load(); };
                bindPager(pane, {
                    id: 'logPager', total: total, page: state.page, limit: state.limit,
                    onChange: function (p, l) { state.page = p; state.limit = l; load(); }
                });
                $('logClear').onclick = function () { confirmDelete('确定清空全部操作日志？此操作不可恢复。', function () { api('log/clear', {}, function (r) { toast(r.msg); state.page = 1; load(); }); }); };
            });
        }

        function loadAuto() {
            var pane = $('logPaneAuto');
            var qs = 'page=' + auState.page + '&limit=' + auState.limit +
                '&task=' + encodeURIComponent(auState.task) +
                '&status=' + encodeURIComponent(auState.status) +
                '&keyword=' + encodeURIComponent(auState.keyword);
            api('automation/log?' + qs, null, function (res) {
                var list = (res && res.list) || [];
                var total = res && res.total != null ? res.total : list.length;
                var titles = (res && res.titles) || {};
                var tasks = (res && res.tasks) || [];
                var stats = (res && res.stats) || {};
                var rows = list.map(function (r) {
                    var t = r.task || '';
                    var st = r.status === 'ok' ? '<span class="uk-label uk-label-success">成功</span>'
                        : (r.status === 'fail' ? '<span class="uk-label uk-label-danger">失败</span>' : '<span class="uk-label">跳过</span>');
                    return '<tr>' +
                        '<td class="uk-text-nowrap uk-text-meta">' + esc(r.create_time || '') + '</td>' +
                        '<td>' + esc(titles[t] || t) + (titles[t] ? '<div class="uk-text-meta">' + esc(t) + '</div>' : '') + '</td>' +
                        '<td class="uk-text-nowrap">' + st + (r.trigger ? '<div class="uk-text-meta">' + esc(r.trigger) + '</div>' : '') + '</td>' +
                        '<td class="uk-text-nowrap uk-text-meta">' + esc(r.duration_ms || 0) + ' ms</td>' +
                        '<td class="uk-text-meta">' + esc(r.result || '') + '</td>' +
                        '<td class="uk-text-nowrap">' + esc(r.ip || '-') + (r.region ? '（' + esc(r.region) + '）' : '') + '</td>' +
                        '</tr>';
                }).join('');
                var filters = '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-bottom">' +
                    '<div class="uk-margin-small-right uk-margin-small-bottom"><select class="uk-select uk-form-small" id="auLogTask" style="width:auto;min-width:150px"><option value="">全部任务</option>' + tasks.map(function (t) {
                        return '<option value="' + esc(t) + '"' + (auState.task === t ? ' selected' : '') + '>' + esc(titles[t] || t) + '</option>';
                    }).join('') + '</select></div>' +
                    '<div class="uk-margin-small-right uk-margin-small-bottom"><select class="uk-select uk-form-small" id="auLogStatus" style="width:auto;min-width:104px">' +
                    [['', '全部状态'], ['ok', '成功'], ['fail', '失败'], ['skip', '跳过']].map(function (o) {
                        return '<option value="' + o[0] + '"' + (auState.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
                    }).join('') + '</select></div>' +
                    '<div class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-input uk-form-small" id="auLogKeyword" type="text" placeholder="搜索结果/任务/IP" value="' + esc(auState.keyword) + '" style="width:auto;min-width:180px"></div>' +
                    '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-right uk-margin-small-bottom" id="auLogSearch">' + icon('search') + ' 筛选</button>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right uk-margin-small-bottom" id="auLogRefresh">' + icon('refresh') + ' 刷新</button>' +
                    '<button class="uk-button uk-button-small uk-button-default uk-text-danger uk-margin-small-bottom" id="auLogClear">' + icon('trash') + ' 清空</button>' +
                    '</div>';
                var metrics = metricCards([
                    ['累计执行', stats.total || 0],
                    ['成功', stats.ok || 0],
                    ['失败', stats.fail || 0],
                    ['跳过', stats.skip || 0]
                ]);
                var body = table('<th>时间</th><th>任务</th><th>状态</th><th>耗时</th><th>结果</th><th>来源IP（地区）</th>', rows, '暂无自动化执行记录', 6) +
                    '<div class="uk-margin-top">' + pagerHtml({
                        id: 'auLogPager', total: total,
                        page: res && res.page ? res.page : auState.page,
                        limit: res && res.limit != null ? res.limit : auState.limit
                    }) + '</div>';
                pane.innerHTML = metrics + '<div class="uk-margin-top">' + card('自动化任务执行明细', filters + body) + '</div>';
                refresh(pane);
                $('auLogTask').onchange = function () { auState.task = this.value; auState.page = 1; loadAuto(); };
                $('auLogStatus').onchange = function () { auState.status = this.value; auState.page = 1; loadAuto(); };
                $('auLogSearch').onclick = function () { auState.keyword = $('auLogKeyword').value.trim(); auState.page = 1; loadAuto(); };
                $('auLogKeyword').onkeydown = function (e) { if (e.key === 'Enter') $('auLogSearch').click(); };
                $('auLogRefresh').onclick = function () { loadAuto(); };
                $('auLogClear').onclick = function () {
                    confirmDelete('确定清空全部自动化执行日志？此操作不可恢复。', function () {
                        api('automation/logClear', {}, function (r) { toast(r.msg || '已清空'); auState.page = 1; loadAuto(); });
                    });
                };
                bindPager(pane, {
                    id: 'auLogPager', total: total, page: auState.page, limit: auState.limit,
                    onChange: function (p, l) { auState.page = p; auState.limit = l; loadAuto(); }
                });
            }, function (x) {
                pane.innerHTML = placeholder((x && x.msg) || '自动化执行日志读取失败');
            });
        }
        load();
    };

    /** 程序升级：一个按钮 + 一条进度条，后端串行完成检查/下载/校验/安装，完成后自动刷新 */
    VIEWS.update = function (el) {
        var timer = null, polls = 0, busy = false;
        var stopPoll = function () { if (timer) { clearTimeout(timer); timer = null; } };

        var setProgress = function (p) {
            var box = $('upProgressBox'), bar = $('upBar'), pct = $('upPct'), stage = $('upStage'), msg = $('upMsg');
            if (!box) return;
            box.hidden = false;
            if (bar) bar.value = p.percent || 0;
            if (pct) pct.textContent = (p.percent || 0) + '%';
            if (stage) stage.innerHTML = '<span class="uk-label ' +
                (p.status === 'failed' ? 'uk-label-danger' : (p.status === 'success' ? 'uk-label-success' : '')) + '">' +
                esc(p.stage || '升级中') + '</span>';
            if (msg) msg.textContent = p.message || '';
        };
        var resetBtn = function () {
            busy = false;
            var btn = $('upOneClick');
            if (btn) { btn.disabled = false; btn.textContent = '立即升级'; }
        };
        var poll = function () {
            stopPoll();
            polls++;
            api('update/progress', null, function (p) {
                setProgress(p);
                if (p.done) {
                    if (p.status === 'failed') {
                        toast(p.message || '升级失败', 'danger');
                        resetBtn();
                        return;
                    }
                    toast(p.message || '升级完成，正在刷新页面');
                    setTimeout(function () { location.reload(); }, 500);
                    return;
                }
                if (polls < 360) timer = setTimeout(poll, 700);
                else { toast('升级等待超时，请刷新页面查看状态', 'warning'); resetBtn(); }
            }, function () {
                // 覆盖安装期间当前 PHP 文件可能短暂不可用，继续轮询直到进度文件就绪
                if (polls < 360) timer = setTimeout(poll, 1200);
                else { toast('升级状态读取超时，请刷新页面查看', 'warning'); resetBtn(); }
            });
        };
        var startUpgrade = function () {
            if (busy) return;
            busy = true;
            polls = 0;
            var btn = $('upOneClick');
            if (btn) { btn.disabled = true; btn.textContent = '升级中…'; }
            setProgress({ percent: 1, stage: '准备升级', message: '正在启动后台升级任务…', status: 'running' });
            api('update/upgrade', {}, function (r) {
                if (r.progress) setProgress(r.progress);
                poll();
            }, function (x) {
                toast((x && x.msg) || '启动升级失败', 'danger');
                resetBtn();
            });
        };
        var render = function (info) {
            var cur = info.current || APP_VERSION;
            var latest = info.latest || cur;
            var hasUpdate = !!info.has_update;
            var badge = hasUpdate
                ? '<span class="uk-label uk-label-warning">发现新版本 v' + esc(latest) + '</span>'
                : '<span class="uk-label uk-label-success">已是最新版本</span>';
            el.innerHTML = card('程序升级',
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-3@m" uk-grid>' +
                '<div><div class="uk-text-meta uk-text-small">当前版本</div><div class="uk-text-large uk-text-bold">v' + esc(cur) + '</div></div>' +
                '<div><div class="uk-text-meta uk-text-small">官方版本</div><div class="uk-text-large uk-text-bold">v' + esc(latest) + '</div></div>' +
                '<div><div class="uk-text-meta uk-text-small">状态</div><div class="uk-margin-small-top">' + badge + '</div></div>' +
                '</div>' +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="upOneClick" type="button">' + icon('upload') + ' 立即升级</button></div>' +
                '<div id="upProgressBox" class="uk-margin-top" hidden>' +
                '<progress class="uk-progress" id="upBar" value="0" max="100"></progress>' +
                '<div class="uk-flex uk-flex-between uk-text-small uk-margin-small-top"><span id="upStage"></span><span class="uk-text-bold" id="upPct">0%</span></div>' +
                '<div id="upMsg" class="uk-text-meta uk-text-small uk-margin-small-top uk-text-break"></div></div>' +
                (info.error ? '<div class="uk-alert-warning uk-margin-top" uk-alert><p>' + esc(info.error) + '</p></div>' : '')) +
                '<div class="uk-margin-top">' + card('更新日志', '<div id="upLogBox">' + placeholder('加载中…') + '</div>') + '</div>';
            refresh(el);
            var btn = $('upOneClick');
            if (btn) btn.onclick = startUpgrade;
            var logBox = $('upLogBox');
            if (logBox) {
                api('update/log', null, function (r) {
                    var items = (r && r.items) || [];
                    var sig = !!(r && r.signature_valid);
                    var head = '<div class="uk-alert-' + (sig ? 'success' : 'warning') + '" uk-alert><p>' +
                        (sig ? '官方更新日志 Ed25519 签名校验通过' : '当前展示本地缓存日志' +
                            (r && r.error ? '（' + esc(r.error) + '）' : '')) + '</p></div>';
                    logBox.innerHTML = head + (items.length
                        ? '<ul class="uk-list uk-list-divider uk-list-large">' + items.slice(0, 20).map(function (c) {
                            var list = (c.changes || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
                            return '<li><div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-small-bottom">' +
                                '<span class="uk-label">v' + esc(c.version) + '</span>' +
                                '<span class="uk-text-meta uk-margin-small-left">' + esc(c.date || '') + '</span></div>' +
                                (list ? '<ul class="uk-list uk-list-bullet uk-text-small">' + list + '</ul>' : '') + '</li>';
                        }).join('') + '</ul>'
                        : placeholder('暂无官方更新日志'));
                }, function () { logBox.innerHTML = placeholder('加载更新日志失败'); });
            }
        };
        api('update/progress', null, function (p) {
            if (p && p.status === 'running') {
                busy = true;
                var btn0 = $('upOneClick');
                if (btn0) { btn0.disabled = true; btn0.textContent = '升级中…'; }
                setProgress(p);
                poll();
            } else {
                api('update/info', null, function (res) { render(res); }, function (x) {
                    el.innerHTML = placeholder((x && x.msg) || '加载失败');
                });
            }
        }, function () {
            api('update/info', null, function (res) { render(res); }, function (x) {
                el.innerHTML = placeholder((x && x.msg) || '加载失败');
            });
        });
    };

    VIEWS.license = function (el) {
        var STATUS_TEXT = {
            active: '已授权', unlicensed: '未授权', expired: '已过期',
            domain_mismatch: '域名不匹配', invalid: '凭据异常'
        };
        var render = function (d) {
            var ok = !!d.licensed;
            var badge = '<span class="uk-label ' + (ok ? 'uk-label-success' : 'uk-label-warning') + '">' +
                esc(STATUS_TEXT[d.status] || d.status || '未授权') + '</span>';
            var rows = [
                ['授权状态', badge],
                ['绑定域名', esc(d.bind_domain || '—')],
                ['当前域名', esc(d.current_domain || d.domain || '—')],
                ['授权卡密', esc(d.key_mask || '—')],
                ['授权到期', esc(d.expires_at ? (d.expires_at + (d.days_left != null ? '（剩余 ' + d.days_left + ' 天）' : '')) : (ok ? '永久授权' : '—'))],
                ['激活时间', esc(d.bound_at ? new Date(d.bound_at * 1000).toLocaleString('zh-CN') : '—')],
                ['最近校验', esc(d.checked_at ? new Date(d.checked_at * 1000).toLocaleString('zh-CN') : '—')],
                ['官方签名', esc(d.signature_valid ? '校验通过' : '未校验')]
            ];
            var statusCard = card('授权信息', kvGrid(rows, { raw: true, cls: 'uk-child-width-1-1 uk-child-width-1-2@m' }) +
                '<div class="uk-margin-top uk-alert-' + (ok ? 'success' : 'warning') + '" uk-alert><p>' +
                esc(ok ? '程序已获得官方授权，当前域名与授权卡密匹配。' : (d.reason || '尚未激活授权，请在下方输入授权卡密完成激活。')) +
                '</p></div>');
            var form = '<form class="uk-form-stacked" onsubmit="return false">' +
                '<div class="uk-margin"><label class="uk-form-label" for="licCard">授权卡密</label>' +
                '<div class="uk-form-controls"><input class="uk-input" id="licCard" type="text" placeholder="KK-XXXX-XXXX-XXXX-XXXX" autocomplete="off"></div>' +
                '<div class="uk-text-meta uk-margin-small-top">输入官方授权卡密后将验证并绑定当前域名 <code>' + esc(d.current_domain || d.domain || '') + '</code>。</div></div>' +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="licActivate" type="button">' + icon('check') + ' 验证并激活</button></div>' +
                '</form>';
            var help = '<ul class="uk-list uk-list-divider uk-text-small">' +
                '<li>卡密格式：<code>KK-XXXX-XXXX-XXXX-XXXX</code>，由官方签发。</li>' +
                '<li>域名按小写、去端口与 <code>www.</code> 前缀归一；首次激活即绑定当前域名。</li>' +
                '<li>授权凭据经官方 Ed25519 签名后保存在本地 <code>data/license.json</code>，升级程序时自动保留。</li>' +
                '<li>官方校验地址：<code>' + esc(d.verify_url || 'https://app.eit.cc/api/v1/license/verify') + '</code></li>' +
                '</ul>';
            el.innerHTML = statusCard +
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m uk-margin-top" uk-grid>' +
                '<div>' + card('激活与绑定', form) + '</div>' +
                '<div>' + card('授权说明', help) + '</div>' +
                '</div>';
            refresh(el);
            var btn = $('licActivate');
            if (btn) {
                btn.onclick = function () {
                    var cardKey = ($('licCard').value || '').trim();
                    if (!cardKey) { toast('请输入授权卡密', 'danger'); return; }
                    btn.disabled = true; btn.textContent = '验证中…';
                    api('license/activate', { card_key: cardKey }, function (r) {
                        btn.disabled = false; btn.innerHTML = icon('check') + ' 验证并激活';
                        $('licCard').value = '';
                        toast(r.msg || '授权成功');
                        api('license/info', null, function (res) { render(res); });
                    }, function (x) {
                        btn.disabled = false; btn.innerHTML = icon('check') + ' 验证并激活';
                        toast((x && x.msg) || '授权校验失败', 'danger');
                    });
                };
            }
        };
        api('license/info', null, render, function (x) {
            el.innerHTML = placeholder('加载授权信息失败：' + ((x && x.msg) || '未知错误'));
        });
    };

    VIEWS.about = function (el) {
        api('dashboard', null, function (res) {
            var d = res.data || res;
            var info = d.info || {};
            var rows = [
                ['程序名称', info.name || '酷客导航'], ['当前版本', info.version ? 'v' + info.version : '—'],
                ['程序作者', info.author || '铮泓'], ['联系邮箱', info.email || 'cn-unk@outlook.com'],
                ['PHP 版本', info.php || ''], ['框架版本', 'ThinkPHP ' + (info.thinkphp || '')],
                ['运行环境', d.envOk ? '全部正常' : '部分项异常']
            ];
            var body = infoTable(rows) + '<div class="uk-alert-primary uk-margin-top" uk-alert><p>酷客导航 ' + esc(info.version || APP_VERSION) + ' · 简洁好用的网址导航系统。作者 ' + esc(info.author || '铮泓') + '（' + esc(info.email || 'cn-unk@outlook.com') + '）。</p></div>';
            el.innerHTML = card('程序信息', body);
            refresh(el);
        });
    };

    /** CC 防御独立页：纯 UIkit 原生指标卡 + 实线表格 + 完整分页（含「全部」） */
    VIEWS.cc = function (el) {
        var pLogs = { page: 1, limit: 20 }, pBans = { page: 1, limit: 20 };
        function metricCards(rows) {
            return '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
                rows.map(function (r) {
                    return '<div><div class="uk-card uk-card-default uk-card-small uk-card-body">' +
                        '<div class="uk-text-meta">' + esc(r[0]) + '</div>' +
                        '<div class="uk-h3 uk-margin-remove-top uk-margin-small-bottom">' + esc(r[1]) + '</div>' +
                        (r[2] ? '<div class="uk-text-meta">' + r[2] + '</div>' : '') +
                        '</div></div>';
                }).join('') + '</div>';
        }
        function statTable(title, head, body, empty, cols, tbodyId) {
            return '<div class="uk-card uk-card-default uk-card-small"><div class="uk-card-body">' +
                '<h3 class="uk-card-title uk-margin-small-bottom">' + esc(title) + '</h3>' +
                '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small uk-table-hover">' +
                '<thead><tr>' + head + '</tr></thead>' +
                '<tbody' + (tbodyId ? ' id="' + tbodyId + '"' : '') + '>' +
                (body || (tbodyId ? '' : '<tr><td colspan="' + (cols || 2) + '" class="uk-text-center uk-text-meta">' + esc(empty || '暂无数据') + '</td></tr>')) +
                '</tbody></table></div></div></div>';
        }
        function loadBans() {
            api('cc/bans?page=' + pBans.page + '&limit=' + pBans.limit, null, function (bres) {
                var rowsBox = $('ccBanRows'), box = $('ccBanBox');
                if (!rowsBox || !box) return;
                var list = bres.list || [];
                rowsBox.innerHTML = list.length ? list.map(function (b) {
                    var expire = Number(b.expire_time) > 0 ? esc(new Date(b.expire_time * 1000).toLocaleString('zh-CN')) : '-';
                    return '<tr><td>' + esc(b.ip || '') + '</td><td class="uk-text-wrap uk-hidden@s">' + esc(b.reason || '') +
                        '</td><td>' + expire + '</td><td class="uk-text-right"><button class="uk-button uk-button-text uk-button-small" data-unban="' +
                        esc(b.ip || '') + '">解封</button></td></tr>';
                }).join('') : '<tr><td colspan="4" class="uk-text-center uk-text-meta">当前没有封禁 IP</td></tr>';
                box.innerHTML = pagerHtml({ id: 'ccBanPager', total: Number(bres.total || 0), page: Number(bres.page || pBans.page), limit: Number(bres.limit != null ? bres.limit : pBans.limit) });
                var bs = box.querySelectorAll('[data-unban]');
                for (var i = 0; i < bs.length; i++) {
                    bs[i].onclick = function () {
                        var ip = this.getAttribute('data-unban');
                        api('cc/unban', { ip: ip }, function (r) { toast(r.msg); load(); });
                    };
                }
                bindPager(el, {
                    id: 'ccBanPager', total: Number(bres.total || 0), page: Number(bres.page || pBans.page),
                    limit: Number(bres.limit != null ? bres.limit : pBans.limit),
                    onChange: function (p, l) { pBans.page = p; pBans.limit = l; loadBans(); }
                });
            });
        }
        var load = function () {
            api('cc/status?page=' + pLogs.page + '&limit=' + pLogs.limit, null, function (res) {
                var s = res || {}, cfg = s.config || {};
                var modeText = cfg.mode === 'verify' ? '验证码挑战' : (cfg.mode === 'ban' ? '超限直接封禁' : 'JS 浏览器挑战');
                var metrics = [
                    ['插件状态', s.plugin_on ? '运行中' : '未开启'],
                    ['今日拦截', Number(s.today_blocked || 0) + ' 次'],
                    ['近 1 小时请求', Number(s.hour_hits || 0) + ' 次'],
                    ['当前封禁 IP', Number(s.banned || 0) + ' 个'],
                    ['防御方式', modeText],
                    ['频率阈值', Number(cfg.rate_limit || 60) + ' 次 / ' + Number(cfg.window || 60) + ' 秒'],
                    ['封禁时长', Number(cfg.ban_seconds || 600) + ' 秒'],
                    ['UA 检测', String(cfg.ua_check) === '1' ? '开启' : '关闭']
                ];
                var reasons = s.reasons || [];
                var top = s.top || [];
                el.innerHTML = metricCards(metrics) +
                    '<div class="uk-margin-top uk-flex uk-flex-wrap">' +
                    '<button class="uk-button uk-button-primary uk-margin-small-right uk-margin-small-bottom" id="ccCfg">配置防御</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-right uk-margin-small-bottom" id="ccRefresh">刷新</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-right uk-margin-small-bottom" id="ccClear">清空日志</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-bottom" id="ccDetail">详细信息</button></div>' +
                    '<div class="uk-margin-top uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m" uk-grid>' +
                    '<div>' + statTable('今日拦截原因',
                        '<th class="uk-table-expand">原因</th><th class="uk-table-shrink uk-text-right">次数</th>',
                        reasons.map(function (r) { return '<tr><td>' + esc(r.reason) + '</td><td class="uk-text-right">' + Number(r.cnt || 0) + '</td></tr>'; }).join(''),
                        '今日暂无拦截', 2) + '</div>' +
                    '<div>' + statTable('高频 IP（近 1 小时）',
                        '<th class="uk-table-expand">IP</th><th class="uk-table-shrink uk-text-right">请求</th>',
                        top.map(function (t) { return '<tr><td>' + esc(t.ip) + '</td><td class="uk-text-right">' + Number(t.cnt || 0) + '</td></tr>'; }).join(''),
                        '近 1 小时暂无高频请求', 2) + '</div></div>' +
                    '<div class="uk-margin-top">' + statTable('最近拦截',
                        '<th class="uk-table-shrink">时间</th><th class="uk-table-shrink">IP</th><th class="uk-table-shrink">方法</th><th class="uk-table-expand">路径</th><th class="uk-table-shrink">原因</th>',
                        '', '暂无拦截记录', 5, 'ccLogRows') +
                    '<div id="ccLogBox"></div></div>' +
                    '<div class="uk-margin-top">' + statTable('封禁列表',
                        '<th class="uk-table-shrink">IP</th><th class="uk-table-expand uk-hidden@s">原因</th><th class="uk-table-shrink">到期时间</th><th class="uk-table-shrink uk-text-right">操作</th>',
                        '', '当前没有封禁 IP', 4, 'ccBanRows') +
                    '<div id="ccBanBox"><div class="uk-text-center uk-text-muted"><span uk-spinner></span></div></div></div>';
                refresh(el);
                $('ccCfg').onclick = function () { openPluginConfig('cc', 'CC防御'); };
                $('ccRefresh').onclick = load;
                $('ccClear').onclick = function () { confirmDelete('确定清空全部 CC 拦截日志？', function () { api('cc/clearLogs', {}, function (r) { toast(r.msg); load(); }); }); };
                $('ccDetail').onclick = function () { openPluginDetail('cc'); };
                var rowsBox = $('ccLogRows'), box = $('ccLogBox');
                var list = s.latest || [];
                rowsBox.innerHTML = list.length ? list.map(function (r) {
                    return '<tr><td>' + esc(r.create_time || '') + '</td><td>' + esc(r.ip || '') + '</td><td>' + esc(r.method || '') +
                        '</td><td class="uk-text-wrap">' + esc(r.url || '') + '</td><td>' + esc(r.reason || '') + '</td></tr>';
                }).join('') : '<tr><td colspan="5" class="uk-text-center uk-text-meta">暂无拦截记录</td></tr>';
                box.innerHTML = pagerHtml({ id: 'ccLogPager', total: Number(s.latest_total || 0), page: Number(s.latest_page || pLogs.page), limit: Number(s.latest_limit != null ? s.latest_limit : pLogs.limit) });
                bindPager(el, {
                    id: 'ccLogPager', total: Number(s.latest_total || 0), page: Number(s.latest_page || pLogs.page),
                    limit: Number(s.latest_limit != null ? s.latest_limit : pLogs.limit),
                    onChange: function (p, l) { pLogs.page = p; pLogs.limit = l; load(); }
                });
                loadBans();
            }, function (x) {
                el.innerHTML = placeholder((x && x.msg) || 'CC 防御状态读取失败，请确认插件已开启');
            });
        };
        load();
    };

    /** 验证码插件独立页：状态指标 / 预览与校验 / 配置说明（纯 UIkit 原生） */
    VIEWS.captcha = function (el) {
        function metricCards(rows) {
            return '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
                rows.map(function (r) {
                    return '<div><div class="uk-card uk-card-default uk-card-small uk-card-body">' +
                        '<div class="uk-text-meta">' + esc(r[0]) + '</div>' +
                        '<div class="uk-h3 uk-margin-remove-top uk-margin-small-bottom">' + r[1] + '</div>' +
                        (r[2] ? '<div class="uk-text-meta">' + r[2] + '</div>' : '') +
                        '</div></div>';
                }).join('') + '</div>';
        }
        function statTable(title, head, body, empty, cols) {
            return '<div class="uk-card uk-card-default uk-card-small"><div class="uk-card-body">' +
                '<h3 class="uk-card-title uk-margin-small-bottom">' + esc(title) + '</h3>' +
                '<table class="uk-table uk-table-divider uk-table-small uk-table-hover">' +
                '<thead><tr>' + head + '</tr></thead>' +
                '<tbody>' + (body || '<tr><td colspan="' + (cols || 2) + '" class="uk-text-center uk-text-meta">' + esc(empty || '暂无数据') + '</td></tr>') + '</tbody>' +
                '</table></div></div>';
        }
        function loadPreview() {
            var box = $('capPreview');
            if (!box) return;
            box.innerHTML = '<span uk-spinner></span>';
            api('captcha/preview', null, function (res) {
                if (res.image) {
                    box.innerHTML = '<img src="' + res.image + '" alt="验证码" class="uk-border-rounded">';
                } else {
                    box.innerHTML = '<div class="uk-alert-primary" uk-alert><p>当前环境不支持图片验证码，题目：' + esc(res.text || '') + '</p></div>';
                }
            }, function (x) { box.innerHTML = '<span class="uk-text-danger uk-text-small">' + esc((x && x.msg) || '生成失败') + '</span>'; });
        }

        function load() {
            api('captcha/status', null, function (res) {
                var s = res || {}, cfg = s.config || {};
                var metrics = [
                    ['插件状态', label(s.plugin_on, '已开启', '未开启'), '验证码服务总开关'],
                    ['后台登录', label(s.enabled, '强制验证', '免验证'), '管理员登录校验策略'],
                    ['验证码类型', esc(cfg.type_text || '算术题'), '字符长度 ' + esc(cfg.length || 4) + ' 位'],
                    ['干扰强度', esc(cfg.lines || 0) + ' 线 / ' + esc(cfg.noise || 0) + ' 点', '有效期 ' + (Number(cfg.ttl) > 0 ? esc(cfg.ttl) + ' 秒' : '用完即失效')],
                    ['图片支持', label(s.gd, 'GD 可用', 'GD 不可用'), '不可用时自动降级算术题']
                ];
                var configRows = [
                    ['验证码类型', esc(cfg.type_text || '算术题')],
                    ['字符长度', esc(cfg.length || 4) + ' 位'],
                    ['干扰线 / 噪点', esc(cfg.lines || 0) + ' 条 / ' + esc(cfg.noise || 0) + ' 点'],
                    ['有效期', Number(cfg.ttl) > 0 ? esc(cfg.ttl) + ' 秒' : '用完即失效'],
                    ['图片生成', s.gd ? 'GD 图形验证码' : '算术题降级模式'],
                    ['后台登录校验', s.enabled ? '强制验证' : '免验证'],
                    ['作用范围', '后台登录 / 前台会员登录、注册、找回共用同一套配置']
                ].map(function (r) {
                    return '<tr><td class="uk-table-expand uk-text-wrap">' + r[0] + '</td><td class="uk-text-right uk-text-wrap">' + r[1] + '</td></tr>';
                }).join('');
                var body = metricCards(metrics) +
                    '<div class="uk-margin-top">' + statTable('实时预览与校验测试',
                        '<th>验证码</th><th>换一张</th><th>输入答案</th><th>校验</th><th>结果</th>',
                        '<tr>' +
                        '<td><div id="capPreview"><span uk-spinner></span></div></td>' +
                        '<td><button class="uk-button uk-button-default uk-button-small" id="capRefresh" title="换一张">' + icon('refresh') + ' 换一张</button></td>' +
                        '<td><input class="uk-input uk-form-small uk-form-width-small" id="capInput" type="text" inputmode="numeric" autocomplete="off" placeholder="输入答案"></td>' +
                        '<td><button class="uk-button uk-button-primary uk-button-small" id="capVerify">验证</button></td>' +
                        '<td id="capResult" class="uk-text-small"></td>' +
                        '</tr>', '暂无', 5) + '</div>' +
                    '<div class="uk-margin-top">' + statTable('当前生效配置', '<th class="uk-table-expand">配置项</th><th class="uk-table-shrink uk-text-right">值</th>', configRows, '暂无配置', 2) + '</div>' +
                    '<div class="uk-margin-top uk-flex uk-flex-wrap">' +
                    '<button class="uk-button uk-button-primary uk-margin-small-right uk-margin-small-bottom" id="capCfg">' + icon('settings') + ' 配置验证码</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-bottom" id="capRefresh2">' + icon('refresh') + ' 刷新状态</button></div>';
                el.innerHTML = body;
                refresh(el);
                $('capCfg').onclick = function () { openPluginConfig('captcha', '验证码'); };
                $('capRefresh').onclick = loadPreview;
                $('capRefresh2').onclick = load;
                $('capVerify').onclick = function () {
                    var v = $('capInput').value.trim();
                    var r = $('capResult');
                    if (!v) { r.className = 'uk-text-small uk-text-danger'; r.textContent = '请输入答案'; return; }
                    api('captcha/verify', { captcha: v }, function () {
                        r.className = 'uk-text-small uk-text-success'; r.textContent = '验证通过'; loadPreview(); $('capInput').value = '';
                    }, function (x) {
                        r.className = 'uk-text-small uk-text-danger'; r.textContent = (x && x.msg) || '验证失败'; loadPreview(); $('capInput').value = '';
                    });
                };
                $('capInput').onkeydown = function (e) { if (e.key === 'Enter') $('capVerify').click(); };
                loadPreview();
            }, function (x) {
                el.innerHTML = placeholder((x && x.msg) || '验证码状态读取失败，请确认插件已开启');
            });
        }
        load();
    };

    /** 游戏模拟器独立页：官方接口 / 开始采集 / 分类 / 预览 / 采集日志 */
    VIEWS.games = function (el) {
        var gmPager = { page: 1, limit: 20 };
        var gmPreviewPager = { page: 1, limit: 20 };
        function loadOverview() {
            var box = $('gmOverview');
            if (!box) return;
            api('game/collect-status', null, function (res) {
                var s = res || {};
                var rows = [
                    ['官方接口', s.api_base || 'https://app.eit.cc/api/v1/games'],
                    ['本地游戏', (s.total || 0) + ' 款'],
                    ['游戏分类', (s.categories || 0) + ' 个'],
                    ['插件状态', s.enabled ? '已开启' : '未开启'],
                    ['最近采集', s.last_collect || '尚未采集'],
                    ['前台接口', '/api/public/trial-games']
                ];
                var actions = '<div class="uk-flex uk-flex-wrap uk-margin-small-top">' +
                    '<button class="uk-button uk-button-primary" id="gmCollectBtn">' + icon('bolt') + ' 开始采集</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-left" id="gmSeedBtn">' + icon('download') + ' 导入默认数据</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-left" id="gmAssetBtn">' + icon('image') + ' 初始化图片资源</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-left" id="gmTaskBtn">' + icon('clock') + ' 查看进度</button>' +
                    '</div>' +
                    '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-3@s uk-margin-top" uk-grid>' +
                    '<div><label class="uk-form-label uk-text-small">采集页数（每页 200 条）</label>' +
                    '<input class="uk-input" id="gmPages" type="number" min="1" max="40" value="8"></div></div>' +
                    '<div id="gmCollectMsg" class="uk-text-small uk-text-meta uk-margin-small-top"></div>';
                box.innerHTML = kvGrid(rows, { cls: 'uk-child-width-1-1 uk-child-width-1-2@m', list: true }) + actions;
                var msg = $('gmCollectMsg');
                var refreshAll = function (t) {
                    if (msg) msg.textContent = (t && t.message) || '';
                    loadOverview(); loadCats(); loadPreview(); loadLog();
                };
                var btn = $('gmCollectBtn');
                if (btn) btn.onclick = function () {
                    runTask('官方游戏目录采集', 'game', { pages: parseInt($('gmPages').value, 10) || 8, page_size: 200 }, refreshAll);
                };
                var seed = $('gmSeedBtn');
                if (seed) seed.onclick = function () {
                    runTask('导入默认游戏数据', 'game_seed', {}, refreshAll);
                };
                var asset = $('gmAssetBtn');
                if (asset) asset.onclick = function () {
                    runTask('初始化 app 站图片资源', 'asset_seed', {}, refreshAll);
                };
                var taskBtn = $('gmTaskBtn');
                if (taskBtn) taskBtn.onclick = openTaskProgress;
            }, function (x) {
                box.innerHTML = placeholder((x && x.msg) || '游戏模拟器状态读取失败，请确认插件已开启');
            });
        }
        function loadCats() {
            var box = $('gmCats');
            if (!box) return;
            api('game/preview', { limit: 1 }, function (res) {
                var cats = (res && res.categories) || [];
                box.innerHTML = cats.length ? '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-3@s uk-child-width-1-4@m" uk-grid>' +
                    cats.map(function (c) {
                        return '<div><div class="uk-background-muted uk-border-rounded uk-padding-small uk-text-center">' +
                            '<div class="uk-text-bold uk-text-small">' + esc(c.name) + '</div>' +
                            '<div class="uk-text-meta uk-text-small uk-margin-small-top">' + (c.count || 0) + ' 款</div></div></div>';
                    }).join('') + '</div>' : placeholder('暂无分类');
                refresh(box);
            }, function () { box.innerHTML = placeholder('分类加载失败'); });
        }
        function loadPreview() {
            var box = $('gmPreview');
            if (!box) return;
            api('game/preview', { limit: 0 }, function (res) {
                var items = (res && res.items) || [];
                if (!items.length) {
                    box.innerHTML = placeholder('暂无游戏数据，点击「开始采集」或「导入默认数据」');
                    return;
                }
                localPager(items, gmPreviewPager, {
                    id: 'gmPreviewPager',
                    render: function (slice, pagerMarkup) {
                        box.innerHTML = '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-3@s uk-child-width-1-4@m" uk-grid>' +
                            slice.map(function (it) {
                                var img = it.imagePath ? '<img src="' + esc(it.imagePath) + '" alt="" style="width:100%;height:110px;object-fit:cover;border-radius:4px;">' : '';
                                return '<div><div class="uk-card uk-card-default uk-card-small">' + img +
                                    '<div class="uk-card-body uk-padding-small"><div class="uk-text-small uk-text-bold">' + esc(it.name) + '</div>' +
                                    '<div class="uk-text-meta uk-text-small">' + esc(it.category || '') + ' · ' + esc(it.origin_id || '') + '</div></div></div></div>';
                            }).join('') + '</div>' +
                            '<div class="uk-text-meta uk-margin-small-top">本地合计 ' + ((res && res.total) || items.length) + ' 款</div>' + pagerMarkup;
                        refresh(box);
                    }
                });
            }, function () { box.innerHTML = placeholder('预览加载失败'); });
        }
        function loadLog() {
            var box = $('gmLog');
            if (!box) return;
            api('game/collect-log', { limit: 0 }, function (res) {
                var rows = (res && res.items) || res || [];
                localPager(rows, gmPager, {
                    id: 'gmLogPager',
                    render: function (slice, pagerMarkup) {
                        box.innerHTML = table('<th>时间</th><th>来源</th><th>页</th><th>条数</th><th>新增/更新</th><th>结果</th><th>说明</th>',
                            slice.map(function (r) {
                                return '<tr><td>' + esc(r.create_time || '') + '</td><td>' + esc(r.source || '') + '</td><td>' +
                                    esc(r.page_start || 1) + '-' + esc(r.page_end || 1) + '</td><td>' + esc(r.items || 0) +
                                    '</td><td>' + esc(r.new_count || 0) + ' / ' + esc(r.update_count || 0) + '</td><td>' +
                                    label(r.result === 'success', '成功', '失败') + '</td><td>' + esc(r.message || '') + '</td></tr>';
                            }).join(''), '暂无采集日志', 7) + pagerMarkup;
                    }
                });
            }, function () { box.innerHTML = placeholder('日志加载失败'); });
        }
        el.innerHTML = '<div id="gmOverview"><div class="uk-text-center uk-padding-large"><span uk-spinner="ratio: 2"></span></div></div>' +
            card('开始采集',
                '<div class="uk-text-meta uk-text-small">插件从官方 API 站 https://app.eit.cc/api/v1/games 拉取电子试玩目录并入库，前台经 /api/public/trial-games 获取。</div>' +
                '<h4 class="uk-margin-top">采集日志</h4><div id="gmLog"><span uk-spinner></span></div>') +
            card('采集分类', '<div id="gmCats"><span uk-spinner></span></div>') +
            card('数据预览', '<div id="gmPreview"><span uk-spinner></span></div>');
        loadOverview(); loadCats(); loadPreview(); loadLog();
    };

    /** 在线影院独立页：数据源状态 / 连通测试 / 采集分类 / 接口清单 / 数据预览 */
    VIEWS.movies = function (el) {
        var mvLogPager = { page: 1, limit: 20 };
        var mvPreviewPager = { page: 1, limit: 20 };
        function srcTag(k, o) {
            var t = (k === o.current ? '<span class="uk-label uk-label-success">主源</span> ' : '') + (k === o.backup ? '<span class="uk-label">备用</span> ' : '');
            return t;
        }
        function loadOverview() {
            api('movie/overview', null, function (res) {
                var o = res || {};
                var srcRows = [];
                Object.keys(o.sources || {}).forEach(function (k) {
                    var s = o.sources[k] || {};
                    srcRows.push([srcTag(k, o) + esc(s.name || k), esc(s.url || '')]);
                });
                var apiRows = (o.apis || []).map(function (a) {
                    return [esc(a.method || 'GET'), esc(a.path) + ' · ' + esc(a.desc || '')];
                });
                var check = o.api_check || {};
                var body = card('运行状态',
                    '<div class="uk-margin-bottom">' +
                    kvGrid([
                        ['插件状态', label(true, '已开启', '未开启')],
                        ['主数据源', esc((o.sources || {})[o.current] && o.sources[o.current].name || o.current || '-')],
                        ['备用数据源', esc((o.sources || {})[o.backup] && o.sources[o.backup].name || o.backup || '-')],
                        ['缓存时间', Number(o.cache_ttl) > 0 ? esc(o.cache_ttl) + ' 秒' : '不缓存'],
                        ['接口冲突校验', check.ok ? '<span class="uk-text-success">通过</span>' : '<span class="uk-text-danger">' + esc(check.msg || '冲突') + '</span>']
                    ], { raw: true, cls: 'uk-child-width-1-1 uk-child-width-1-2@s uk-child-width-1-3@m' }) +
                    '</div><h4 class="uk-margin-top">数据源</h4>' + kvGrid(srcRows, { cls: 'uk-child-width-1-1', raw: true, rawLabel: true }) +
                    '<h4 class="uk-margin-top">已注册接口</h4>' +
                    (apiRows.length ? kvGrid(apiRows, { cls: 'uk-child-width-1-1', raw: true, rawLabel: true }) : '<div class="uk-text-meta">暂无</div>') +
                    '<div class="uk-margin-top uk-flex uk-flex-wrap">' +
                    '<button class="uk-button uk-button-primary uk-margin-small-right uk-margin-small-bottom" id="mvCfg">' + icon('settings') + ' 配置插件</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-right uk-margin-small-bottom" id="mvTest">' + icon('bolt') + ' 测试连通</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-bottom" id="mvOpen">' + icon('link') + ' 打开前台</button>' +
                    '</div><div id="mvTestResult" class="uk-margin-small-top"></div>');
                var ov = $('mvOverview');
                if (ov) { ov.innerHTML = body; refresh(ov); } else { el.innerHTML = body; refresh(el); }
                $('mvCfg').onclick = function () { openPluginConfig('movies', '在线影院'); };
                $('mvOpen').onclick = function () { window.open('/movies/', '_blank'); };
                $('mvTest').onclick = function () {
                    var btn = this; btn.disabled = true;
                    $('mvTestResult').innerHTML = '<div class="uk-text-muted">测试中…</div>';
                    api('movie/source-test', null, function (r) {
                        var result = (r && r.result) || {};
                        var rows = (result.sources || []).map(function (s) {
                            return [esc(s.name) + (s.ok ? ' <span class="uk-label uk-label-success">可用</span>' : ' <span class="uk-label uk-label-danger">不可用</span>'),
                                (s.ok ? '共 ' + s.total + ' 条 · ' + esc(s.sample || '') : esc(s.error || '无响应'))];
                        });
                        $('mvTestResult').innerHTML = kvGrid(rows, { cls: 'uk-child-width-1-1' });
                        btn.disabled = false;
                    }, function (x) {
                        $('mvTestResult').innerHTML = '<div class="uk-text-danger">' + esc((x && x.msg) || '测试失败') + '</div>';
                        btn.disabled = false;
                    });
                };
            }, function (x) {
                var ov = $('mvOverview');
                var ph = placeholder((x && x.msg) || '影院状态读取失败，请确认插件已开启');
                if (ov) ov.innerHTML = ph; else el.innerHTML = ph;
            });
        }

        function loadCats() {
            var box = $('mvCats');
            if (!box) return;
            box.innerHTML = '<span uk-spinner></span>';
            api('movie/categories', null, function (res) {
                var list = (res && res.list) || [];
                if (!list.length) { box.innerHTML = '<span class="uk-text-meta">未取到分类，可手动填写分类ID</span>'; return; }
                box.innerHTML = '<div class="uk-flex uk-flex-wrap">' + list.map(function (c) {
                    return '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right uk-margin-small-bottom" data-cat="' + esc(c.id) + '">' + esc(c.name) + ' <span class="uk-text-meta">(' + esc(c.id) + ')</span></button>';
                }).join('') + '</div><div class="uk-text-meta uk-margin-small-top">来源：' + esc((res && res.sourceName) || '') + ' · 点击分类可复制ID用于配置</div>';
                var btns = box.querySelectorAll('[data-cat]');
                for (var i = 0; i < btns.length; i++) {
                    btns[i].onclick = function () {
                        var id = this.getAttribute('data-cat');
                        var ta = $('mvCatId');
                        if (ta) { ta.value = id; ta.focus(); }
                        toast('已填入分类ID ' + id + '，点「配置插件」保存到采集分类ID');
                    };
                }
            }, function (x) {
                box.innerHTML = '<span class="uk-text-danger uk-text-small">' + esc((x && x.msg) || '分类读取失败') + '</span>';
            });
        }

        function loadCollectStatus() {
            var box = $('mvCollectStatus');
            if (!box) return;
            api('movie/collect-status', null, function (res) {
                var o = res || {};
                var rows = (o.sources || []).map(function (s) {
                    return [esc(s.name || s.key), esc(s.count || 0) + ' 条', esc(s.last_time || '未采集')];
                });
                box.innerHTML = kvGrid(rows, { cls: 'uk-child-width-1-1 uk-child-width-1-3@s' }) +
                    '<div class="uk-text-meta uk-margin-small-top">采集库合计 ' + esc(o.total || 0) + ' 条 · 前台列表与详情优先读取采集库</div>';
                refresh(box);
            }, function () { box.innerHTML = '<div class="uk-text-meta">采集状态读取失败</div>'; });
        }

        function loadCollectLog() {
            var box = $('mvCollectLog');
            if (!box) return;
            api('movie/collect-log', { limit: 0 }, function (res) {
                var list = (res && res.list) || [];
                localPager(list, mvLogPager, {
                    id: 'mvLogPager',
                    render: function (slice, pagerMarkup) {
                        if (!slice.length) { box.innerHTML = '<div class="uk-text-meta">暂无采集记录</div>'; return; }
                        var rows = slice.map(function (l) {
                            var tag = l.result === 'success' ? '<span class="uk-label uk-label-success">成功</span>'
                                : (l.result === 'partial' ? '<span class="uk-label uk-label-warning">部分</span>' : '<span class="uk-label uk-label-danger">失败</span>');
                            return [esc(l.create_time || ''), tag + ' ' + esc(l.source || ''),
                                esc(l.page_start || '') + '-' + esc(l.page_end || ''),
                                esc(l.items || 0) + ' 条',
                                '<span class="uk-text-success">+' + esc(l.new_count || 0) + '</span> / ' + esc(l.update_count || 0),
                                esc(l.message || '')];
                        });
                        box.innerHTML = '<div class="uk-overflow-auto"><table class="uk-table uk-table-small uk-table-divider adm-log-table"><thead><tr>' +
                            '<th>时间</th><th>数据源</th><th>页</th><th>条数</th><th>新增/更新</th><th>结果</th></tr></thead><tbody>' +
                            rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
                            '</tbody></table></div>' + pagerMarkup;
                    }
                });
            }, function () { box.innerHTML = '<div class="uk-text-meta">采集日志读取失败</div>'; });
        }

        function bindCollect() {
            var btn = $('mvCollectBtn');
            if (!btn) return;
            btn.onclick = function () {
                var sel = $('mvCollectSource');
                var source = sel.value;
                var sourceName = sel.selectedOptions[0].text;
                var pages = Math.max(1, Math.min(1000, parseInt($('mvCollectPages').value, 10) || 20));
                runTask('在线影院采集 · ' + sourceName, 'movie', { source: source, pages: pages }, function () {
                    loadCollectStatus(); loadCollectLog(); loadPreview(); loadOverview();
                });
            };
            var tb = $('mvTaskBtn');
            if (tb) tb.onclick = openTaskProgress;
        }

        function loadPreview() {
            var box = $('mvPreview');
            if (!box) return;
            box.innerHTML = '<span uk-spinner></span>';
            fetch('/api/public/collectors/movies?page=' + mvPreviewPager.page + '&pageSize=' + mvPreviewPager.limit)
                .then(function (r) { return r.json(); }).then(function (d) {
                if (!d || !d.ok || !(d.items || []).length) { box.innerHTML = '<div class="uk-text-meta">暂无数据（采集接口可能不可用）</div>'; return; }
                var cards = d.items.map(function (it) {
                    var cover = it.cover ? '<img src="' + esc(it.cover) + '" alt="" style="width:100%;height:150px;object-fit:cover;border-radius:6px 6px 0 0;">' : '';
                    return '<div><div class="uk-card uk-card-default uk-card-small">' + cover +
                        '<div class="uk-card-body uk-padding-small"><div class="uk-text-small uk-text-bold">' + esc(it.title) + '</div>' +
                        '<div class="uk-text-meta">' + esc(it.category || '') + ' · ' + esc(it.year || '') + ' · ' + esc(it.remarks || '') + '</div></div></div></div>';
                }).join('');
                var total = d.total || 0, page = d.page || mvPreviewPager.page;
                box.innerHTML = '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-3@s" uk-grid>' + cards + '</div>' +
                    '<div class="uk-text-meta uk-margin-small-top">当前源：' + esc(d.sourceName || d.source || '-') + ' · 共 ' + total + ' 部 · 实时采集数据</div>' +
                    pagerHtml({ id: 'mvPreviewPager', total: total, page: page, limit: mvPreviewPager.limit, sizes: [20, 50, 100, 0] });
                refresh(box);
                bindPager(box, {
                    id: 'mvPreviewPager', total: total, page: page, limit: mvPreviewPager.limit,
                    onChange: function (p, l) { mvPreviewPager.page = p; mvPreviewPager.limit = l; loadPreview(); }
                });
            }).catch(function () { box.innerHTML = '<div class="uk-text-danger uk-text-small">预览加载失败</div>'; });
        }

        el.innerHTML = '<div id="mvOverview"><div class="uk-text-center uk-padding-large"><span uk-spinner="ratio: 2"></span></div></div>' +
            card('开始采集',
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-3@s" uk-grid>' +
                '<div><label class="uk-form-label uk-text-small">数据源</label>' +
                '<select class="uk-select" id="mvCollectSource">' +
                '<option value="all">两个源都采集</option>' +
                '<option value="ffzy">非凡资源</option>' +
                '<option value="lzi">量子资源</option></select></div>' +
                '<div><label class="uk-form-label uk-text-small">采集页数（每页 20 条）</label>' +
                '<input class="uk-input" id="mvCollectPages" type="number" min="1" max="1000" value="20"></div>' +
                '<div class="uk-flex uk-flex-bottom"><button class="uk-button uk-button-primary" id="mvCollectBtn">' + icon('bolt') + ' 开始采集</button>' +
                '<button class="uk-button uk-button-default uk-margin-small-left" id="mvTaskBtn">' + icon('clock') + ' 查看进度</button></div>' +
                '</div>' +
                '<div id="mvCollectStatus" class="uk-margin-small-top"></div>' +
                '<h4 class="uk-margin-top">采集日志</h4><div id="mvCollectLog"></div>') +
            card('采集分类', '<div class="uk-text-muted uk-text-small uk-margin-bottom">当前主源首页出现的分类，点击后把ID复制到下方输入框，再到配置里粘贴到「采集分类ID」。</div>' +
                '<input class="uk-input uk-form-width-small uk-margin-small-bottom" id="mvCatId" type="text" placeholder="分类ID">' +
                '<div id="mvCats"><span uk-spinner></span></div>') +
            card('数据预览', '<div id="mvPreview"><span uk-spinner></span></div>');
        loadOverview();
        loadCats();
        loadPreview();
        loadCollectStatus();
        loadCollectLog();
        bindCollect();
    };

    /** 深夜福利独立页：官方 API 回源站同步 / 采集 / 接口清单 / 采集日志 */
    /** 短视频：通用插件详情 + 配置 + 前台入口（公开数据源为空目录，管理侧以配置为主） */
    VIEWS.video = function (el) {
        var vdLogPager = { page: 1, limit: 20 };
        var g = { page: 1, size: 20, q: '', category: '' };
        var cfgCache = {};
        function loadItems() {
            var box = $('vdItems');
            if (!box) return;
            box.innerHTML = '<div class="uk-text-center uk-padding-small"><span uk-spinner="ratio: 2"></span></div>';
            var d = { page: g.page, size: g.size };
            if (g.q) d.q = g.q;
            if (g.category) d.category = g.category;
            api('video/items', d, function (res) {
                var items = res.items || [];
                var body = items.map(function (r) {
                    var cover = r.cover ? '<img src="/admin5115/api/adult/cover/' + Number(r.id) + '?table=short_video" alt="" width="44" height="44" loading="eager" decoding="async" referrerpolicy="no-referrer">' : '-';
                    return '<tr>' +
                        '<td class="uk-table-shrink">' + cover + '</td>' +
                        '<td class="uk-table-expand uk-text-wrap">' + esc(r.title || r.video_id) + '</td>' +
                        '<td class="uk-table-shrink uk-text-meta uk-text-small uk-hidden@m">' + esc(r.video_id || '') + '</td>' +
                        '<td class="uk-table-shrink uk-text-small">' + esc(r.category || '-') + '</td>' +
                        '<td class="uk-table-shrink uk-text-small uk-hidden@s">' + esc(r.play_from || '-') + '</td>' +
                        '<td class="uk-table-shrink uk-text-meta uk-text-small uk-hidden@s">' + esc((r.updated_at || r.collect_time || '').slice(0, 16)) + '</td>' +
                        '<td class="uk-table-shrink uk-text-nowrap">' +
                        '<button class="uk-button uk-button-text uk-button-small" data-vd-open="' + esc(r.video_id) + '">查看</button>' +
                        '<button class="uk-button uk-button-text uk-button-small uk-margin-small-left" data-vd-del="' + Number(r.id) + '">删除</button>' +
                        '</td></tr>';
                }).join('');
                box.innerHTML = '<div class="uk-overflow-auto">' + table(
                    '<th class="uk-table-shrink">封面</th><th class="uk-table-expand">标题</th>' +
                    '<th class="uk-table-shrink uk-hidden@m">ID</th><th class="uk-table-shrink">分类</th>' +
                    '<th class="uk-table-shrink uk-hidden@s">来源</th><th class="uk-table-shrink uk-hidden@s">更新时间</th>' +
                    '<th class="uk-table-shrink">操作</th>',
                    body, '暂无本地缓存，点击「采集一次」从官方接口拉取', 7) + '</div>' +
                    pagerHtml({ id: 'vdItemPager', total: res.total || 0, page: res.page || g.page, limit: g.size });
                bindPager(el, {
                    id: 'vdItemPager', total: res.total || 0, page: res.page || g.page, limit: g.size,
                    onChange: function (p, l) { g.page = p; g.size = l; loadItems(); }
                });
                var opens = box.querySelectorAll('[data-vd-open]');
                for (var i = 0; i < opens.length; i++) opens[i].onclick = function () {
                    window.open((cfgCache.front_path || '/short-videos/') + '?id=' + encodeURIComponent(this.getAttribute('data-vd-open')), '_blank');
                };
                var dels = box.querySelectorAll('[data-vd-del]');
                for (var j = 0; j < dels.length; j++) dels[j].onclick = function () {
                    var id = Number(this.getAttribute('data-vd-del'));
                    confirmDelete('删除这条本地缓存？官方源数据不受影响。', function () {
                        api('video/item-delete', { id: id }, function (r) { toast(r.msg || '已删除', 'success'); load(); });
                    });
                };
            }, function (x) {
                box.innerHTML = placeholder((x && x.msg) || '库存列表读取失败');
            });
        }
        function load() {
            api('video/overview', null, function (o) {
                var cfg = o.config || {}, last = o.last || {}, logs = o.log || [], st = o.stats || {};
                cfgCache = cfg;
                el.innerHTML =
                    '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m uk-margin-bottom" uk-grid>' +
                    statCard('play', st.total || o.total || 0, '本地缓存', 'primary') +
                    statCard('check', st.playable || o.playable || 0, '可播放', 'secondary') +
                    statCard('image', st.with_cover || 0, '有封面', 'secondary') +
                    statCard('list', st.categories || 0, '分类数', 'secondary') + '</div>' +
                    card('短视频插件',
                        kvGrid([
                            ['官方聚合接口', esc(cfg.aggregator || 'https://app.eit.cc/api/v1')],
                            ['前台入口', esc(cfg.front_path || '/short-videos/')],
                            ['每页数量', esc(cfg.page_size || '20') + ' 条'],
                            ['缓存时间', esc(cfg.cache_ttl || 300) + ' 秒'],
                            ['最近采集', last.create_time ? esc(last.create_time) + ' · ' + esc(last.message || '') : '尚未采集']
                        ], { raw: true, cls: 'uk-child-width-1-1 uk-child-width-1-2@m' }) +
                        '<div class="uk-margin-top uk-flex uk-flex-wrap">' +
                        '<button class="uk-button uk-button-primary uk-margin-small-right uk-margin-small-bottom" id="vdInit">' + icon('settings') + ' 初始化配置</button>' +
                        '<button class="uk-button uk-button-default uk-margin-small-right uk-margin-small-bottom" id="vdCollect">' + icon('refresh') + ' 采集一次</button>' +
                        '<button class="uk-button uk-button-default uk-margin-small-right uk-margin-small-bottom" id="vdCfg">' + icon('settings') + ' 插件设置</button>' +
                        '<button class="uk-button uk-button-default uk-margin-small-bottom" id="vdOpen">' + icon('link') + ' 打开前台</button>' +
                        '</div>') +
                    '<div class="uk-margin-top">' + card('本地内容库存',
                        '<div class="uk-grid-small uk-margin-bottom" uk-grid>' +
                        '<div class="uk-width-expand"><div class="uk-search uk-search-default uk-width-1-1"><span uk-search-icon></span>' +
                        '<input class="uk-search-input" id="vdQ" placeholder="搜索标题或视频 ID" value="' + esc(g.q) + '" autocomplete="off"></div></div>' +
                        '<div class="uk-width-small"><select class="uk-select" id="vdCat"><option value="">全部分类</option></select></div>' +
                        '</div><div id="vdItems"></div>') + '</div>' +
                    '<div class="uk-margin-top">' + card('采集日志', '<div id="vdLog"></div>') + '</div>';
                refresh(el);
                var catSel = $('vdCat');
                if (catSel) {
                    (res_cats(o) || []).forEach(function (c) {
                        var opt = document.createElement('option');
                        opt.value = c; opt.textContent = c;
                        if (c === g.category) opt.selected = true;
                        catSel.appendChild(opt);
                    });
                    catSel.onchange = function () { g.category = this.value; g.page = 1; loadItems(); };
                }
                var qInput = $('vdQ');
                if (qInput) qInput.oninput = function () { g.q = this.value.trim(); g.page = 1; loadItems(); };
                loadItems();
                var logBox = $('vdLog');
                localPager(logs, vdLogPager, {
                    id: 'vdLogPager',
                    render: function (slice, pagerMarkup) {
                        if (!logBox) return;
                        var body = slice.map(function (l) {
                            return '<tr><td>' + esc(l.create_time || '') + '</td><td>' + esc(l.result || '') + '</td><td>' + esc(l.message || '') + '</td></tr>';
                        }).join('');
                        logBox.innerHTML = table('<th>时间</th><th>结果</th><th>说明</th>', body, '暂无采集记录', 3) + pagerMarkup;
                    }
                });
                $('vdInit').onclick = function () { api('video/init', {}, function (r) { toast(r.msg || '初始化完成'); load(); }); };
                $('vdCollect').onclick = function () {
                    $('vdCollect').disabled = true;
                    api('video/collect', { pages: 1 }, function (r) {
                        toast(r.message || '采集完成', 'success'); load();
                    }, function (r) { toast((r && r.message) || '采集失败', 'danger'); load(); });
                };
                $('vdCfg').onclick = function () { openPluginConfig('video', '短视频'); };
                $('vdOpen').onclick = function () { window.open(cfg.front_path || '/short-videos/', '_blank'); };
            });
        }
        function res_cats(o) { return (o.stats && o.stats.categories_list) || []; }
        load();
    };

    VIEWS.adult = function (el) {
        var adLogPager = { page: 1, limit: 20 };
        var ag = { page: 1, size: 20, q: '', category: '', source: '' };
        function loadItems() {
            var box = $('adItems');
            if (!box) return;
            box.innerHTML = '<div class="uk-text-center uk-padding-small"><span uk-spinner="ratio: 2"></span></div>';
            var d = { page: ag.page, size: ag.size };
            if (ag.q) d.q = ag.q;
            if (ag.category) d.category = ag.category;
            if (ag.source) d.source = ag.source;
            api('adult/items', d, function (res) {
                var items = res.items || [];
                var body = items.map(function (r) {
                    var cover = r.cover ? '<img src="/admin5115/api/adult/cover/' + Number(r.id) + '" alt="" width="44" height="44" loading="eager" decoding="async" referrerpolicy="no-referrer">' : '-';
                    return '<tr>' +
                        '<td class="uk-table-shrink">' + cover + '</td>' +
                        '<td class="uk-table-expand uk-text-wrap">' + esc(r.title || r.vod_id) + '</td>' +
                        '<td class="uk-table-shrink uk-text-meta uk-text-small uk-hidden@m">' + esc(r.vod_id || '') + '</td>' +
                        '<td class="uk-table-shrink uk-text-small">' + esc(r.category || '-') + '</td>' +
                        '<td class="uk-table-shrink uk-text-small uk-hidden@s">' + esc(r.source || '-') + '</td>' +
                        '<td class="uk-table-shrink uk-text-meta uk-text-small uk-hidden@s">' + esc((r.collect_time || '').slice(0, 16)) + '</td>' +
                        '<td class="uk-table-shrink uk-text-nowrap"><button class="uk-button uk-button-text uk-button-small" data-ad-del="' + Number(r.id) + '">删除</button></td>' +
                        '</tr>';
                }).join('');
                box.innerHTML = '<div class="uk-grid-small uk-margin-bottom" uk-grid>' +
                    '<div class="uk-width-expand"><div class="uk-search uk-search-default uk-width-1-1"><span uk-search-icon></span>' +
                    '<input class="uk-search-input" id="adQ" placeholder="搜索标题或 ID" value="' + esc(ag.q) + '" autocomplete="off"></div></div>' +
                    '<div class="uk-width-small"><select class="uk-select" id="adCat"><option value="">全部分类</option>' +
                    (res.categories || []).map(function (c) { return '<option value="' + esc(c) + '"' + (c === ag.category ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
                    '</select></div>' +
                    '<div class="uk-width-small"><select class="uk-select" id="adSrc"><option value="">全部来源</option>' +
                    (res.sources || []).map(function (s) { return '<option value="' + esc(s) + '"' + (s === ag.source ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
                    '</select></div></div>' +
                    '<div class="uk-overflow-auto">' + table(
                        '<th class="uk-table-shrink">封面</th><th class="uk-table-expand">标题</th>' +
                        '<th class="uk-table-shrink uk-hidden@m">ID</th><th class="uk-table-shrink">分类</th>' +
                        '<th class="uk-table-shrink uk-hidden@s">来源</th><th class="uk-table-shrink uk-hidden@s">采集时间</th>' +
                        '<th class="uk-table-shrink">操作</th>',
                        body, '暂无本地缓存，点击「同步并采集」拉取', 7) + '</div>' +
                    pagerHtml({ id: 'adItemPager', total: res.total || 0, page: res.page || ag.page, limit: ag.size });
                bindPager(el, {
                    id: 'adItemPager', total: res.total || 0, page: res.page || ag.page, limit: ag.size,
                    onChange: function (p, l) { ag.page = p; ag.size = l; loadItems(); }
                });
                $('adQ').oninput = function () { ag.q = this.value.trim(); ag.page = 1; loadItems(); };
                $('adCat').onchange = function () { ag.category = this.value; ag.page = 1; loadItems(); };
                $('adSrc').onchange = function () { ag.source = this.value; ag.page = 1; loadItems(); };
                var dels = box.querySelectorAll('[data-ad-del]');
                for (var i = 0; i < dels.length; i++) dels[i].onclick = function () {
                    var id = Number(this.getAttribute('data-ad-del'));
                    confirmDelete('删除这条本地缓存？官方源数据不受影响。', function () {
                        api('adult/item-delete', { id: id }, function (r) { toast(r.msg || '已删除', 'success'); loadOverview(); loadItems(); });
                    });
                };
            }, function (x) { box.innerHTML = placeholder((x && x.msg) || '库存列表读取失败'); });
        }
        function loadOverview() {
            api('adult/overview', null, function (o) {
                var origin = o.origin || {};
                var status = o.status || {};
                var apiRows = (o.apis || []).map(function (a) {
                    return [esc(a.method || 'GET'), esc(a.path) + ' · ' + esc(a.desc || '')];
                });
                var ovBox = $('adOverview');
                if (!ovBox) return;
                ovBox.innerHTML = card('运行状态',
                    kvGrid([
                        ['官方聚合接口', esc(o.aggregator || '-')],
                        ['当前回源站', origin.k ? esc(origin.name || origin.k) + ' (' + esc(origin.k) + ' · ' + esc(origin.status || '-') + ')' : '-'],
                        ['回源地址', esc(origin.url || '-')],
                        ['本地采集库', Number(status.total || 0) + ' 条'],
                        ['可见分类', (o.categories || []).length + ' 个'],
                        ['最近采集', status.last ? esc(status.last.create_time) + ' · ' + esc(status.last.source) + ' · ' + Number(status.last.items || 0) + ' 条' : '尚未采集']
                    ], { raw: true, cls: 'uk-child-width-1-1 uk-child-width-1-2@m' }) +
                    '<h4 class="uk-margin-top">已注册接口</h4>' +
                    (apiRows.length ? kvGrid(apiRows, { cls: 'uk-child-width-1-1', raw: true, rawLabel: true }) : '<div class="uk-text-meta">暂无</div>') +
                    '<div class="uk-margin-top uk-flex uk-flex-wrap">' +
                    '<button class="uk-button uk-button-default uk-margin-small-right uk-margin-small-bottom" id="adCfg">' + icon('settings') + ' 配置插件</button>' +
                    '<button class="uk-button uk-button-primary uk-margin-small-right uk-margin-small-bottom" id="adSync">' + icon('refresh') + ' 同步回源站</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-bottom" id="adOpen">' + icon('link') + ' 打开前台</button>' +
                    '</div>');
                $('adCfg').onclick = function () { openPluginConfig('adult', '深夜福利'); };
                $('adOpen').onclick = function () { window.open('/adult/', '_blank'); };
                $('adSync').onclick = function () {
                    api('adult/sync-origin', {}, function (r) {
                        toast('已同步回源站：' + ((r.origin && r.origin.k) || '-'));
                        loadOverview();
                    });
                };
                bindCollect();
                loadLog();
            });
        }
        function loadLog() {
            api('adult/collect-log', { limit: 0 }, function (res) {
                var rows = Array.isArray(res) ? res : ((res && res.list) || []);
                var box = $('adLog');
                if (!box) return;
                localPager(rows, adLogPager, {
                    id: 'adLogPager',
                    render: function (slice, pagerMarkup) {
                        if (!slice.length) { box.innerHTML = '<div class="uk-text-meta">暂无采集记录</div>'; return; }
                        box.innerHTML = '<div class="uk-overflow-auto"><table class="uk-table uk-table-small uk-table-divider"><thead><tr>' +
                            '<th class="uk-table-shrink">时间</th><th class="uk-table-shrink uk-hidden@s">回源站</th>' +
                            '<th class="uk-table-shrink">条数</th><th class="uk-table-shrink uk-hidden@s">新增/更新</th>' +
                            '<th class="uk-table-expand uk-text-wrap">结果</th></tr></thead><tbody>' +
                            slice.map(function (r) {
                                return '<tr><td class="uk-text-nowrap">' + esc(r.create_time || '') + '</td>' +
                                    '<td class="uk-hidden@s">' + esc(r.source || '') + '</td>' +
                                    '<td class="uk-text-nowrap">' + Number(r.items || 0) + '</td>' +
                                    '<td class="uk-text-nowrap uk-hidden@s">' + Number(r.new_count || 0) + ' / ' + Number(r.update_count || 0) + '</td>' +
                                    '<td class="uk-text-wrap">' + esc(r.result || '') +
                                    (r.message ? '<span class="uk-hidden@s"> · ' + esc(r.message) + '</span>' : '') + '</td></tr>';
                            }).join('') + '</tbody></table></div>' + pagerMarkup;
                    }
                });
            });
        }
        function bindCollect() {
            var btn = $('adCollectBtn'), btnAll = $('adCollectAllBtn');
            if (!btn) return;
            var run = function (pages, sourceBtn) {
                btn.disabled = true;
                if (btnAll) btnAll.disabled = true;
                $('adMsg').innerHTML = '<div class="uk-text-muted">正在同步回源站并采集…</div>';
                api('adult/collect', {
                    page: parseInt(($('adPage') && $('adPage').value) || '1', 10) || 1,
                    pages: pages,
                    type: parseInt(($('adType') && $('adType').value) || '0', 10) || 0
                }, function (r) {
                    btn.disabled = false;
                    if (btnAll) btnAll.disabled = false;
                    toast('采集完成：' + Number(r.items || 0) + ' 条 / ' + Number(r.pages_done || 0) + ' 页（新增 ' + Number(r.new || 0) + '），回源站 ' + ((r.origin && r.origin.k) || '-'));
                    var remote = Number(r.total_remote || 0) > 0
                        ? '，官方库存 ' + Number(r.total_remote) + ' 条 / ' + Number(r.pagecount || 0) + ' 页（每页 ' + Number(r.page_size || 20) + ' 条）' : '';
                    loadOverview();
                    $('adMsg').innerHTML = '<div class="uk-text-success">已同步回源站 ' + esc((r.origin && r.origin.k) || '-') +
                        '，采集 ' + Number(r.items || 0) + ' 条 / ' + Number(r.pages_done || 0) + ' 页，新增 ' + Number(r.new || 0) +
                        '，更新 ' + Number(r.updated || 0) + remote + '</div>';
                }, function (x) {
                    btn.disabled = false;
                    if (btnAll) btnAll.disabled = false;
                    $('adMsg').innerHTML = '<div class="uk-text-danger">' + esc(x && x.msg || '采集失败') + '</div>';
                });
            };
            btn.onclick = function () {
                run(parseInt(($('adPages') && $('adPages').value) || '2', 10) || 2, btn);
            };
            if (btnAll) {
                btnAll.onclick = function () {
                    run(0, btnAll);
                };
            }
        }
        el.innerHTML = '<div id="adOverview"><div class="uk-text-center uk-padding-large"><span uk-spinner="ratio: 2"></span></div></div>' +
            card('开始采集（每次自动同步 app.eit.cc 回源站）',
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-3@s" uk-grid>' +
                '<div><label class="uk-form-label uk-text-small">起始页</label><input class="uk-input" id="adPage" type="number" min="1" value="1"></div>' +
                '<div><label class="uk-form-label uk-text-small">采集页数（官方每页固定 20 条）</label><input class="uk-input" id="adPages" type="number" min="1" max="100" value="2"></div>' +
                '<div><label class="uk-form-label uk-text-small">分类ID（0 为默认）</label><input class="uk-input" id="adType" type="number" min="0" value="0"></div>' +
                '</div><div class="uk-margin-small-top uk-flex uk-flex-wrap">' +
                '<button class="uk-button uk-button-primary uk-margin-small-right uk-margin-small-bottom" id="adCollectBtn">' + icon('bolt') + ' 同步并采集</button>' +
                '<button class="uk-button uk-button-default uk-margin-small-bottom" id="adCollectAllBtn">' + icon('refresh') + ' 采集全部（自动翻页）</button>' +
                '</div>' +
                '<div id="adMsg" class="uk-margin-small-top"></div>') +
            card('本地内容库存', '<div id="adItems"></div>') +
            card('采集日志', '<div id="adLog"><span uk-spinner></span></div>');
        loadOverview();
        loadItems();
    };

    /** 自动化任务独立页：GET 执行链接 / 随机密钥 / 任务开关 / 配置 / 执行日志 */
    VIEWS.automation = function (el) {
        var auLogState = { page: 1, limit: 20, task: '', status: '', keyword: '' };
        var auTaskPager = { page: 1, limit: 20 };
        function copyText(text) {
            var done = function () { toast('已复制到剪贴板'); };
            var fallback = function () {
                var ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败，请手动选中复制', 'danger'); }
                document.body.removeChild(ta);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(done).catch(fallback);
            } else { fallback(); }
        }

        function loadLog() {
            var box = $('auLog');
            if (!box) return;
            var qs = 'page=' + auLogState.page + '&limit=' + auLogState.limit +
                '&task=' + encodeURIComponent(auLogState.task) +
                '&status=' + encodeURIComponent(auLogState.status) +
                '&keyword=' + encodeURIComponent(auLogState.keyword);
            api('automation/log?' + qs, null, function (res) {
                var list = (res && res.list) || [];
                var total = res && res.total != null ? res.total : list.length;
                var titles = (res && res.titles) || {};
                var tasks = (res && res.tasks) || [];
                var stats = (res && res.stats) || {};
                var rows = list.map(function (l) {
                    var t = l.task || '';
                    var st = l.status === 'ok' ? '<span class="uk-label uk-label-success">成功</span>'
                        : (l.status === 'fail' ? '<span class="uk-label uk-label-danger">失败</span>' : '<span class="uk-label">跳过</span>');
                    return [esc(l.create_time || ''),
                        esc(titles[t] || t) + (titles[t] ? '<div class="uk-text-meta">' + esc(t) + '</div>' : ''),
                        st + ' · ' + esc(l.trigger || ''), esc(l.duration_ms || 0) + ' ms', esc(l.result || ''), esc(l.ip || '')];
                });
                var filters = '<div class="uk-margin-small-bottom uk-flex uk-flex-wrap uk-flex-middle">' +
                    '<select class="uk-select uk-form-small uk-margin-small-right uk-margin-small-bottom" id="auLogTask" style="width:auto;min-width:150px">' +
                    '<option value="">全部任务</option>' + tasks.map(function (t) {
                        return '<option value="' + esc(t) + '"' + (auLogState.task === t ? ' selected' : '') + '>' + esc(titles[t] || t) + '</option>';
                    }).join('') + '</select>' +
                    '<select class="uk-select uk-form-small uk-margin-small-right uk-margin-small-bottom" id="auLogStatus" style="width:auto;min-width:100px">' +
                    [['', '全部状态'], ['ok', '成功'], ['fail', '失败'], ['skip', '跳过']].map(function (o) {
                        return '<option value="' + o[0] + '"' + (auLogState.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
                    }).join('') + '</select>' +
                    '<input class="uk-input uk-form-small uk-margin-small-right uk-margin-small-bottom" id="auLogKeyword" type="text" placeholder="搜索结果/任务/IP" value="' + esc(auLogState.keyword) + '" style="width:auto;min-width:180px">' +
                    '<button class="uk-button uk-button-small uk-button-primary uk-margin-small-right uk-margin-small-bottom" id="auLogSearch">' + icon('search') + ' 筛选</button>' +
                    '<button class="uk-button uk-button-small uk-button-default uk-margin-small-right uk-margin-small-bottom" id="auLogRefresh">' + icon('refresh') + ' 刷新</button>' +
                    '<button class="uk-button uk-button-small uk-button-default uk-margin-small-bottom" id="auLogClear">' + icon('trash') + ' 清空</button>' +
                    '<span class="uk-text-meta uk-margin-small-left uk-margin-small-bottom">累计 ' + esc(stats.total || 0) +
                    ' 条（成功 ' + esc(stats.ok || 0) + ' / 失败 ' + esc(stats.fail || 0) + ' / 跳过 ' + esc(stats.skip || 0) + '）</span>' +
                    '</div>';
                var tableHtml = rows.length
                    ? '<div class="uk-overflow-auto"><table class="uk-table uk-table-small uk-table-divider adm-log-table"><thead><tr>' +
                      '<th>时间</th><th>任务</th><th>状态</th><th>耗时</th><th>结果</th><th>来源IP</th></tr></thead><tbody>' +
                      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
                      '</tbody></table></div>'
                    : '<div class="uk-text-meta">暂无符合条件的执行记录，可先点「立即执行」或等待定时任务触发</div>';
                box.innerHTML = filters + tableHtml + pagerHtml({
                    id: 'auLogPager', total: total,
                    page: res && res.page ? res.page : auLogState.page,
                    limit: res && res.limit != null ? res.limit : auLogState.limit
                });
                $('auLogTask').onchange = function () { auLogState.task = this.value; auLogState.page = 1; loadLog(); };
                $('auLogStatus').onchange = function () { auLogState.status = this.value; auLogState.page = 1; loadLog(); };
                $('auLogSearch').onclick = function () { auLogState.keyword = $('auLogKeyword').value.trim(); auLogState.page = 1; loadLog(); };
                $('auLogKeyword').onkeydown = function (e) { if (e.key === 'Enter') $('auLogSearch').click(); };
                $('auLogRefresh').onclick = function () { loadLog(); };
                $('auLogClear').onclick = function () {
                    confirmDelete('确定清空全部自动化执行日志？此操作不可恢复。', function () {
                        api('automation/logClear', {}, function (r) { toast(r.msg || '已清空'); auLogState.page = 1; load(); });
                    });
                };
                bindPager(box, {
                    id: 'auLogPager', total: total, page: auLogState.page, limit: auLogState.limit,
                    onChange: function (p, l) { auLogState.page = p; auLogState.limit = l; loadLog(); }
                });
            }, function () { box.innerHTML = '<div class="uk-text-danger uk-text-small">日志读取失败</div>'; });
        }

        function loadRecentTasks() {
            var box = $('auTasks');
            if (!box) return;
            api('collect/status', { recent_limit: 0 }, function (res) {
                var list = (res && res.recent) || [];
                var assets = res && res.assets;
                var head = assets ? '<div class="uk-text-meta uk-text-small uk-margin-small-bottom">app 站图片资源：' +
                    esc(assets.total || 0) + ' 个（缺失 ' + esc(assets.missing || 0) + '）· 游戏封面 ' + esc(assets.covers || 0) + ' 张 · ' +
                    '<button class="uk-button uk-button-link uk-text-small" id="auAssetInit">立即初始化</button></div>' : '';
                if (!list.length) { box.innerHTML = head + '<div class="uk-text-meta">暂无前台采集任务，可在「游戏模拟器」「在线影院」「彩票开奖」中发起</div>'; return; }
                localPager(list, auTaskPager, {
                    id: 'auTaskPager',
                    render: function (slice, pagerMarkup) {
                        var rows = slice.map(function (t) {
                            var bar = '<div class="uk-flex uk-flex-middle"><progress class="uk-progress uk-margin-remove" value="' + (t.percent || 0) + '" max="100" style="width:96px"></progress>' +
                                '<span class="uk-text-meta uk-text-small uk-margin-small-left">' + (t.percent || 0) + '%</span></div>';
                            return [esc(t.create_time || ''), esc(t.title || ''), taskStatusLabel(t.status), bar,
                                '<button class="uk-button uk-button-small uk-button-default" data-task="' + esc(t.task_id) + '">查看进度</button>'];
                        });
                        box.innerHTML = head + '<div class="uk-overflow-auto"><table class="uk-table uk-table-small uk-table-divider adm-log-table"><thead><tr>' +
                            '<th>时间</th><th>任务</th><th>状态</th><th>进度</th><th>操作</th></tr></thead><tbody>' +
                            rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
                            '</tbody></table></div>' + pagerMarkup;
                    }
                });
                refresh(box);
                var init = $('auAssetInit');
                if (init) init.onclick = function () { runTask('初始化 app 站图片资源', 'asset_seed', {}, loadRecentTasks); };
                var btns = box.querySelectorAll('[data-task]');
                for (var i = 0; i < btns.length; i++) {
                    btns[i].onclick = function () {
                        var id = this.getAttribute('data-task');
                        api('collect/status', { task_id: id }, function (r) {
                            var t = r && r.task; if (!t) return;
                            taskState.taskId = t.task_id;
                            taskState.startedAt = t.create_time ? new Date(t.create_time.replace(/-/g, '/')).getTime() : Date.now();
                            taskState.onDone = loadRecentTasks;
                            showTaskModal(t.title, t);
                            if (!t.done) { taskState.running = true; pollTaskStep(); }
                            else { var c = $('tkCancel'); if (c) c.hidden = true; var cl = $('tkClose'); if (cl) cl.textContent = '关闭'; }
                        });
                    };
                }
            }, function () { box.innerHTML = '<div class="uk-text-meta">任务列表读取失败</div>'; });
        }

        function load() {
            api('automation/overview', null, function (o) {
                var stats = o.stats || {};
                var taskRows = (o.tasks || []).map(function (t) {
                    var sw = '<button class="uk-button uk-button-small ' + (t.enabled ? 'uk-button-primary' : 'uk-button-default') + '" data-toggle="' + esc(t.name) + '" data-on="' + (t.enabled ? 0 : 1) + '">' + (t.enabled ? '已启用' : '已停用') + '</button>';
                    var acts = '<button class="uk-button uk-button-small uk-button-default" data-run="' + esc(t.name) + '">立即执行</button> ' +
                        '<button class="uk-button uk-button-small uk-button-default" data-copy="' + esc(t.link) + '">复制链接</button>';
                    return ['<strong>' + esc(t.title) + '</strong><div class="uk-text-meta">' + esc(t.desc) + '</div>',
                        sw, esc(t.interval ? t.interval + ' 秒' : '不限'), esc(t.last_time), acts];
                });
                var body = card('定时执行链接',
                    '<div class="uk-text-muted uk-text-small uk-margin-bottom">' +
                    '通过 GET 请求触发，随机密钥校验；宝塔面板「计划任务 → 访问 URL」或 crontab 每 1 分钟执行一次即可无人值守。</div>' +
                    '<label class="uk-form-label uk-text-small">全部任务链接</label>' +
                    '<div class="uk-flex uk-flex-wrap adm-link-row">' +
                    '<input class="uk-input uk-width-expand@m" id="auLink" readonly value="' + esc(o.link || '') + '">' +
                    '<button class="uk-button uk-button-primary uk-margin-small-left@m" id="auCopy">' + icon('link') + ' 复制链接</button>' +
                    '<button class="uk-button uk-button-default uk-margin-small-left@m" id="auRotate">' + icon('bolt') + ' 重置密钥</button>' +
                    '</div>' +
                    '<div class="uk-text-meta uk-margin-small-top">执行密钥：<code>' + esc(o.token || '') + '</code> · 累计执行 ' + esc(stats.total || 0) +
                    ' 次（成功 ' + esc(stats.ok || 0) + ' / 失败 ' + esc(stats.fail || 0) + ' / 跳过 ' + esc(stats.skip || 0) + '）</div>' +
                    '<h4 class="uk-margin-top">宝塔面板 / crontab 命令</h4>' +
                    '<pre class="uk-margin-remove adm-pre">' + esc(o.crontab || '') + '</pre>' +
                    '<div class="uk-text-meta uk-margin-small-top">密钥即执行权限，请勿外泄；怀疑泄露时点「重置密钥」，旧链接立即失效。</div>') +
                    card('任务清单',
                        '<div class="uk-overflow-auto"><table class="uk-table uk-table-small uk-table-divider"><thead><tr>' +
                        '<th>任务</th><th>开关</th><th>防抖间隔</th><th>上次执行</th><th>操作</th></tr></thead><tbody>' +
                        taskRows.map(function (r) { return '<tr><td>' + r.join('</td><td>') + '</td></tr>'; }).join('') +
                        '</tbody></table></div>') +
                    card('自动化配置',
                        '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-3@m" uk-grid>' +
                        '<div><label class="uk-form-label uk-text-small">影院采集源</label><select class="uk-select" id="auSource">' +
                        '<option value="all"' + (o.movie_source === 'all' ? ' selected' : '') + '>两个源都采集</option>' +
                        '<option value="ffzy"' + (o.movie_source === 'ffzy' ? ' selected' : '') + '>非凡资源</option>' +
                        '<option value="lzi"' + (o.movie_source === 'lzi' ? ' selected' : '') + '>量子资源</option></select></div>' +
                        '<div><label class="uk-form-label uk-text-small">每次每源采集页数</label><input class="uk-input" id="auPages" type="number" min="1" max="20" value="' + esc(o.movie_pages || 2) + '"></div>' +
                        '<div><label class="uk-form-label uk-text-small">全局最小间隔(秒)</label><input class="uk-input" id="auMin" type="number" min="0" max="3600" value="' + esc(o.min_interval || 0) + '"></div>' +
                        '<div><label class="uk-form-label uk-text-small">日志保留(天)</label><input class="uk-input" id="auKeep" type="number" min="1" max="365" value="' + esc(o.log_keep_days || 7) + '"></div>' +
                        '<div class="uk-width-1-1@m"><label class="uk-form-label uk-text-small">IP 白名单（逗号分隔，留空不限）</label><input class="uk-input" id="auIp" type="text" placeholder="如 127.0.0.1,1.2.3.4/24" value="' + esc(o.allow_ip || '') + '"></div>' +
                        '</div><div class="uk-margin-top"><button class="uk-button uk-button-primary" id="auSave">' + icon('settings') + ' 保存配置</button></div>') +
                    card('前台采集任务（进度可续看）', '<div id="auTasks"><span uk-spinner></span></div>') +
                    card('执行日志', '<div id="auLog"><span uk-spinner></span></div>');
                el.innerHTML = body;
                refresh(el);
                loadLog();
                $('auCopy').onclick = function () { copyText($('auLink').value); };
                $('auRotate').onclick = function () {
                    if (!confirm('重置后旧的执行链接会立即失效，确定继续？')) return;
                    api('automation/rotate', null, function (r) { toast(r.msg || '密钥已重置'); load(); });
                };
                $('auSave').onclick = function () {
                    api('automation/configSave', {
                        movie_source: $('auSource').value,
                        movie_pages: $('auPages').value,
                        min_interval: $('auMin').value,
                        log_keep_days: $('auKeep').value,
                        allow_ip: $('auIp').value
                    }, function (r) { toast(r.msg || '配置已保存'); load(); });
                };
                var tgls = el.querySelectorAll('[data-toggle]');
                for (var i = 0; i < tgls.length; i++) {
                    tgls[i].onclick = function () {
                        var btn = this;
                        btn.disabled = true;
                        api('automation/toggle', { task: btn.getAttribute('data-toggle'), enabled: btn.getAttribute('data-on') },
                            function (r) { toast(r.msg || '已更新'); load(); },
                            function (x) { toast((x && x.msg) || '操作失败', 'danger'); btn.disabled = false; });
                    };
                }
                var cpys = el.querySelectorAll('[data-copy]');
                for (var j = 0; j < cpys.length; j++) {
                    cpys[j].onclick = function () { copyText(this.getAttribute('data-copy')); };
                }
                var runs = el.querySelectorAll('[data-run]');
                for (var k = 0; k < runs.length; k++) {
                    runs[k].onclick = function () {
                        var name = this.getAttribute('data-run');
                        runTask('自动化任务 · ' + name, 'automation', { task: name }, function () { load(); });
                    };
                }
                loadRecentTasks();
            }, function (x) { el.innerHTML = placeholder((x && x.msg) || '自动化任务插件未开启或加载失败'); });
        }
        load();
    };

    /** IP 数据库独立页：查询 IPv4 归属地 */
    VIEWS.ipdb = function (el) {
        var ipdbPager = { page: 1, limit: 20 }, ipdbHisPager = { page: 1, limit: 20 };
        function metricCards(rows) {
            return '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
                rows.map(function (r) {
                    return '<div><div class="uk-card uk-card-default uk-card-small uk-card-body">' +
                        '<div class="uk-text-meta">' + esc(r[0]) + '</div>' +
                        '<div class="uk-h3 uk-margin-remove-top uk-margin-small-bottom">' + esc(r[1]) + '</div>' +
                        (r[2] ? '<div class="uk-text-meta">' + r[2] + '</div>' : '') +
                        '</div></div>';
                }).join('') + '</div>';
        }
        function fmtSize(n) {
            n = Number(n || 0);
            return n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B');
        }
        function loadStats() {
            api('ipdb/stats', null, function (res) {
                var db = (res && res.db) || {}, recent = (res && res.recent) || [];
                var state = !db.available ? (db.needs_unpack ? '待解压' : '缺失') : '就绪';
                var mBox = $('ipdbMetrics');
                if (mBox) mBox.innerHTML = metricCards([
                    ['本地库状态', state, db.available ? '离线查询可用' : '首次查询时自动解压'],
                    ['IP 段数', Number(db.range_count || 0).toLocaleString('zh-CN'), 'IPv4 索引区间'],
                    ['字典条目', Number(db.dict_count || 0).toLocaleString('zh-CN'), '归属地文本字典'],
                    ['库文件大小', fmtSize(db.size), '压缩包 ' + fmtSize(db.xz_size)]
                ]);
                var hBox = $('ipdbHistory'), hRows = $('ipdbHisRows');
                if (hBox && hRows) {
                    localPager(recent, ipdbHisPager, {
                        id: 'ipdbHisPager',
                        render: function (slice, pagerMarkup) {
                            hRows.innerHTML = slice.length ? slice.map(function (r) {
                                return '<tr><td>' + esc(r.time || '') + '</td><td><b>' + esc(r.ip) + '</b></td>' +
                                    '<td class="uk-table-expand uk-text-wrap">' + esc(r.location || (r.found ? '-' : '未命中')) + '</td>' +
                                    '<td class="uk-hidden@s">' + esc(r.isp || '-') + '</td>' +
                                    '<td>' + label(!!r.found, '命中', '未命中') + '</td></tr>';
                            }).join('') : '<tr><td colspan="5" class="uk-text-center uk-text-meta">查询 IP 后自动记录（最多保留 30 条）</td></tr>';
                            hBox.innerHTML = pagerMarkup;
                        }
                    });
                }
                refresh(el);
            });
        }
        function rowsHtml(list) {
            return list.map(function (r) {
                if (!r.valid) {
                    return '<tr><td>' + esc(r.ip) + '</td><td class="uk-text-danger" colspan="10">IP 格式不正确，仅支持 IPv4</td></tr>';
                }
                if (!r.found) {
                    return '<tr><td>' + esc(r.ip) + '</td><td class="uk-text-muted" colspan="10">未在数据库中找到该 IP 段</td></tr>';
                }
                var i = r.info || {};
                var loc = [i.country, i.province, i.city, i.district].filter(Boolean).join(' · ');
                return '<tr>' +
                    '<td><b>' + esc(r.ip) + '</b></td>' +
                    '<td>' + esc(loc || '-') + '</td>' +
                    '<td>' + esc(i.isp || '-') + '</td>' +
                    '<td>' + esc(i.country_code || '-') + '</td>' +
                    '<td>' + esc(i.timezone || '-') + '</td>' +
                    '<td>' + esc(i.zip_code || '-') + '</td>' +
                    '<td>' + esc(i.latitude || '-') + ', ' + esc(i.longitude || '-') + '</td>' +
                    '<td class="uk-text-meta">' + esc(i.start_ip || '-') + ' ~ ' + esc(i.end_ip || '-') + '</td>' +
                    '</tr>';
            }).join('');
        }
        function runQuery() {
            var raw = $('ipdbIps').value.trim();
            if (!raw) { toast('请输入 IP 地址', 'warning'); return; }
            var btn = $('ipdbGo');
            var old = btn.textContent;
            btn.disabled = true; btn.textContent = '查询中…';
            el.querySelector('#ipdbResult').innerHTML = '<div class="uk-text-center uk-padding-small"><span uk-spinner="ratio: 2"></span></div>';
            api('ipdb/query', { ips: raw }, function (res) {
                var list = res.list || [];
                $('ipdbCount').textContent = '共 ' + (res.total || list.length) + ' 条结果';
                loadStats();
                var box = el.querySelector('#ipdbResult');
                localPager(list, ipdbPager, {
                    id: 'ipdbPager',
                    render: function (slice, pagerMarkup) {
                        if (!box) return;
                        box.innerHTML = slice.length
                            ? '<div class="uk-overflow-auto">' + table(
                                '<th>IP</th><th>归属地</th><th>运营商</th><th>国家码</th><th>时区</th><th>邮编</th><th>纬度,经度</th><th>IP 段</th>',
                                rowsHtml(slice), '暂无结果', 8) + '</div>' + pagerMarkup
                            : placeholder('没有匹配的结果');
                        refresh(box);
                    }
                });
                btn.disabled = false; btn.textContent = old;
            }, function (x) {
                el.querySelector('#ipdbResult').innerHTML = placeholder((x && x.msg) || '查询失败，请确认插件已开启');
                btn.disabled = false; btn.textContent = old;
            });
        }
        el.innerHTML =
            '<div id="ipdbMetrics"><div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
            '<div><div class="uk-card uk-card-default uk-card-small uk-card-body"><div class="uk-text-meta">本地库状态</div><div class="uk-h3 uk-margin-remove-top"><span uk-spinner="ratio: 1.5"></span></div></div></div>' +
            '</div></div>' +
            '<div class="uk-margin-top uk-card uk-card-default">' +
            '<div class="uk-card-header"><h3 class="uk-card-title uk-margin-remove">' + icon('location') + ' IP 归属地查询</h3></div>' +
            '<div class="uk-card-body">' +
            '<div class="uk-margin"><label class="uk-form-label">IP 地址</label>' +
            '<div class="uk-form-controls"><textarea class="uk-textarea" id="ipdbIps" rows="3" placeholder="输入 IPv4 地址，多个用空格、逗号或换行分隔（最多 50 个）"></textarea>' +
            '<div class="uk-text-meta uk-margin-small-top">离线查询，不依赖外网；支持一次查询多个 IP。</div></div></div>' +
            '<div class="uk-flex uk-flex-wrap uk-margin-top">' +
            '<button class="uk-button uk-button-primary uk-margin-small-right" id="ipdbGo">' + icon('search') + ' 查询</button>' +
            '<button class="uk-button uk-button-default uk-margin-small-right" id="ipdbCfg">' + icon('settings') + ' 配置</button>' +
            '<button class="uk-button uk-button-default" id="ipdbDetail">' + icon('info') + ' 详细</button>' +
            '</div></div></div>' +
            '<div class="uk-margin-top uk-card uk-card-default uk-card-small"><div class="uk-card-body">' +
            '<h3 class="uk-card-title uk-margin-small-bottom">查询结果 <span class="uk-text-meta" id="ipdbCount"></span></h3>' +
            '<div id="ipdbResult">' + placeholder('输入 IP 地址后点击查询') + '</div></div></div>' +
            '<div class="uk-margin-top uk-card uk-card-default uk-card-small"><div class="uk-card-body">' +
            '<h3 class="uk-card-title uk-margin-small-bottom">最近查询历史</h3>' +
            '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small uk-table-hover">' +
            '<thead><tr><th class="uk-table-shrink">时间</th><th class="uk-table-shrink">IP</th><th class="uk-table-expand">归属地</th>' +
            '<th class="uk-table-shrink uk-hidden@s">运营商</th><th class="uk-table-shrink">结果</th></tr></thead>' +
            '<tbody id="ipdbHisRows"></tbody></table></div><div id="ipdbHistory"></div></div></div>';
        refresh(el);
        loadStats();
        $('ipdbGo').onclick = runQuery;
        $('ipdbIps').onkeydown = function (e) {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runQuery(); }
        };
        $('ipdbCfg').onclick = function () { openPluginConfig('ipdb', 'IP数据库'); };
        $('ipdbDetail').onclick = function () { openPluginDetail('ipdb'); };
    };

    /** 性能驱动独立页：仿终端实时日志（插件启用即自动微服务运行，无需手动操作） */
    VIEWS.perf = function (el) {
        perfTermBooted = false;
        perfTermFollow = true;
        perfTermPending = 0;
        perfTermLastSig = '';
        el.innerHTML = '<div class="perf-page">' +
            '<div class="perf-term">' +
            '<div class="perf-term-topbar">' +
            '<span class="perf-term-name">调度日志</span>' +
            '<span class="perf-term-state" id="perfTermState">—</span>' +
            '</div>' +
            '<div class="perf-term-head" id="perfTermHead">正在连接…</div>' +
            '<div class="perf-term-body" id="perfTermBody"><div class="perf-term-line"><span class="perf-term-muted">正在读取日志…</span></div></div>' +
            '<button class="perf-term-jump" id="perfTermJump" type="button" style="display:none">回到底部</button>' +
            '</div>' +
            '</div>';
        refresh(el);
        var termBody = $('perfTermBody');
        if (termBody) termBody.onscroll = perfTermOnScroll;
        var termJump = $('perfTermJump');
        if (termJump) termJump.onclick = perfTermScrollToBottom;
        loadPerfTerminal();
    };

    /** 彩票开奖：经 app.eit.cc 官方代理对接 BCLC Keno，转换为加拿大28（PC28） */
    VIEWS.lottery = function (el) {
        var ST = { type: 'canada28', data: null };
        var lotteryDrawPager = { page: 1, limit: 20 };
        function ball(n, cls) {
            return '<span class="uk-label uk-label-' + (cls || 'primary') + '" style="font-size:15px;min-width:34px;padding:8px 10px;text-align:center;display:inline-block">' + esc(n) + '</span>';
        }
        function resultBox(latest) {
            if (!latest) return placeholder('暂无开奖数据，点击「刷新开奖」从官方接口获取最新一期');
            var nums = latest.nums || [];
            var src = nums.map(function (n) { return ball(n, 'default'); }).join('');
            var bs = latest.big_small === '大' ? 'danger' : 'primary';
            var oe = latest.odd_even === '单' ? 'warning' : 'secondary';
            return '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m" uk-grid>' +
                '<div>' +
                    '<div class="uk-flex uk-flex-middle uk-flex-wrap uk-margin-small-bottom"><span class="uk-text-meta uk-margin-right">期号</span><b>' + esc(latest.draw_no) + '</b><span class="uk-text-meta uk-margin-small-left">' + esc(latest.display_date) + '</span></div>' +
                    '<div class="uk-text-meta uk-margin-small-bottom">官方 Keno 20 球（升序）</div>' +
                    '<div class="uk-flex uk-flex-wrap adm-balls">' + src + '</div>' +
                    '<div class="uk-text-meta uk-margin-top">BONUS ' + esc(latest.bonus) + '</div>' +
                '</div>' +
                '<div>' +
                    '<div class="uk-text-meta uk-margin-small-bottom">A / B / C 三数字 → 和值</div>' +
                    '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-small-bottom adm-balls">' +
                        ball(latest.ball_a, 'primary') + '<span class="uk-text-meta uk-margin-small-right">+</span>' +
                        ball(latest.ball_b, 'primary') + '<span class="uk-text-meta uk-margin-small-right">+</span>' +
                        ball(latest.ball_c, 'primary') + '<span class="uk-text-meta uk-margin-small-right">=</span>' +
                        '<span class="uk-label uk-label-success" style="font-size:22px;padding:10px 18px">' + esc(latest.result) + '</span>' +
                    '</div>' +
                    '<div class="uk-margin-small-top">' +
                        '<span class="uk-label uk-label-' + bs + ' uk-margin-small-right">' + esc(latest.big_small) + '</span>' +
                        '<span class="uk-label uk-label-' + oe + ' uk-margin-small-right">' + esc(latest.odd_even) + '</span>' +
                        '<span class="uk-label">' + esc(latest.pattern || '普通') + '</span>' +
                    '</div>' +
                    '<div class="uk-text-meta uk-margin-small-top">数据源 ' + esc(latest.source || 'official') + ' · 官方统一出口 app.eit.cc（回源 BCLC 官方记录）</div>' +
                '</div>' +
            '</div>';
        }
        function autoCard(a) {
            a = a || {};
            var on = !!a.enabled;
            var badge = on ? '<span class="uk-label uk-label-success">已开启</span>' : '<span class="uk-label">已关闭</span>';
            var gapMin = Math.round((a.gap || 0) / 60);
            var body = '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
                '<div><div class="uk-text-meta">自动补期</div><div class="uk-margin-small-top">' + badge + '</div></div>' +
                '<div><div class="uk-text-meta">目标期数</div><div class="uk-text-bold uk-text-large">' + esc(a.target || 0) + ' 期</div></div>' +
                '<div><div class="uk-text-meta">库内期数</div><div class="uk-text-bold uk-text-large">' + esc(a.current || 0) + ' 期</div></div>' +
                '<div><div class="uk-text-meta">上次补期</div><div class="uk-text-small uk-margin-small-top">' + esc(a.last_text || '从未') + '</div></div>' +
                '</div>';
            if (a.last_msg) body += '<div class="uk-text-meta uk-margin-small-top">' + esc(a.last_msg) + '</div>';
            body += '<div class="uk-text-meta uk-margin-small-top">目标期数是最低保障线；低于目标自动补齐，期号中断自动填补，新开奖实时入库。每 ' + gapMin + ' 分钟检查一次。</div>';
            return card('自动补期 · 动态补期（每 ' + gapMin + ' 分钟检查一次）', body);
        }
        function statsBox(st) {
            var cards = '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m" uk-grid>' +
                statCard('history', st.total || 0, '统计期数', 'primary') +
                statCard('chart', st.avg || 0, '平均和值', 'secondary') +
                statCard('arrow-up', st.big || 0, '大（14-27）', 'danger') +
                statCard('arrow-down', st.small || 0, '小（0-13）', 'primary') + '</div>';
            var dist = (st.trend || []).slice(-50);
            var chart = dist.length ? lineChart([{ name: '和值', data: dist.map(function (t) { return t.result; }), color: '#1e87f0', area: true }], dist.map(function (t) { return t.no; })) : '<p class="uk-text-muted">暂无走势数据</p>';
            return cards + '<div class="uk-margin-top">' + card('和值走势（近 ' + dist.length + ' 期）', chart) + '</div>';
        }
        function drawsTable(draws) {
            var rows = (draws || []).map(function (d) {
                return '<tr>' +
                    '<td><b>' + esc(d.draw_no) + '</b></td>' +
                    '<td>' + esc(d.display_date) + '</td>' +
                    '<td class="uk-text-meta">' + esc((d.nums || []).join(' ')) + '</td>' +
                    '<td>' + [d.ball_a, d.ball_b, d.ball_c].map(function (n) { return esc(n); }).join(' + ') + '</td>' +
                    '<td class="uk-text-bold">' + esc(d.result) + '</td>' +
                    '<td><span class="uk-label ' + (d.big_small === '大' ? 'uk-label-danger' : 'uk-label-primary') + '">' + esc(d.big_small) + '</span></td>' +
                    '<td><span class="uk-label ' + (d.odd_even === '单' ? 'uk-label-warning' : 'uk-label-secondary') + '">' + esc(d.odd_even) + '</span></td>' +
                    '<td>' + esc(d.pattern || '-') + '</td>' +
                    '<td class="uk-text-meta">' + esc(d.source || '-') + '</td>' +
                    '</tr>';
            }).join('');
            return table('<th>期号</th><th>开奖时间</th><th>官方 20 球</th><th>A+B+C</th><th>和值</th><th>大小</th><th>单双</th><th>形态</th><th>来源</th>', rows, '暂无历史记录', 9);
        }
        function render() {
            el.innerHTML =
                '<div class="uk-alert-warning" uk-alert><a class="uk-alert-close" uk-close></a><p><b>声明：</b>' + esc(ST.data && ST.data.disclaimer ? ST.data.disclaimer : '仅用于公开数据查询与展示，禁止用于任何违法行为；请远离中国地区使用，中国地区可能无法使用接口。') + '</p></div>' +
                '<div class="uk-card uk-card-default">' +
                '<div class="uk-card-header uk-flex uk-flex-middle uk-flex-wrap">' +
                '<h3 class="uk-card-title uk-margin-remove">' + icon('star') + ' 彩票开奖 · 加拿大28</h3>' +
                '<div class="uk-margin-auto-left uk-flex uk-flex-wrap adm-actions">' +
                '<select class="uk-select uk-width-auto" id="lotteryType">' + ((ST.data && ST.data.types) || []).map(function (t) {
                    return '<option value="' + esc(t.code) + '"' + (t.code === ST.type ? ' selected' : '') + '>' + esc(t.name) + '</option>';
                }).join('') + '</select>' +
                '<button class="uk-button uk-button-primary uk-button-small" id="lotteryRefresh">' + icon('refresh') + ' 刷新开奖</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="lotteryFillAll">' + icon('download') + ' 手动补期</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="lotteryAuto">' + icon('clock') + ' 自动补期</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="lotteryHistory">' + icon('history') + ' 补录历史</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="lotteryCalc">' + icon('cog') + ' 算法验算</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="lotteryCfg">' + icon('settings') + ' 代理配置</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="lotteryProgress">' + icon('clock') + ' 查看进度</button>' +
                '</div></div>' +
                '<div class="uk-card-body"><div id="lotteryLatest">' + (ST.data ? resultBox(ST.data.latest) : '<div class="uk-text-center uk-padding-small"><span uk-spinner="ratio: 2"></span></div>') + '</div></div>' +
                '</div>' +
                '<div id="lotteryAutoCard" class="uk-margin-top">' + (ST.data && ST.data.auto ? autoCard(ST.data.auto) : '') + '</div>' +
                '<div id="lotteryStats" class="uk-margin-top">' + (ST.data ? statsBox(ST.data.stats) : '') + '</div>' +
                '<div class="uk-margin-top">' + card('历史开奖记录（库内共 ' + ((ST.data && ST.data.auto) ? ST.data.auto.current : ((ST.data && ST.data.draws) ? ST.data.draws.length : '-')) + ' 期）', '<div id="lotteryDraws"></div>') + '</div>';
            refresh(el);
            if (ST.data) localPager(ST.data.draws || [], lotteryDrawPager, {
                id: 'lotteryDrawPager',
                render: function (slice, pagerMarkup) {
                    var box = $('lotteryDraws');
                    if (box) box.innerHTML = drawsTable(slice) + pagerMarkup;
                }
            });
            if (!ST.data) load();
            $('lotteryRefresh').onclick = doRefresh;
            $('lotteryFillAll').onclick = openFillAll;
            $('lotteryAuto').onclick = openAuto;
            $('lotteryHistory').onclick = openHistory;
            $('lotteryCalc').onclick = openCalc;
            $('lotteryCfg').onclick = function () { openPluginConfig('lottery', '彩票开奖'); };
            $('lotteryProgress').onclick = openTaskProgress;
            $('lotteryType').onchange = function () { ST.type = this.value; ST.data = null; load(); };
        }
        function load() {
            api('lottery/overview', { type: ST.type, limit: 0 }, function (res) {
                ST.data = res;
                render();
            }, function (x) {
                el.innerHTML = '<div class="uk-alert-danger" uk-alert><p>' + esc((x && x.msg) || '彩票开奖插件未开启或加载失败') + '</p></div>';
            });
        }
        function doRefresh() {
            var btn = $('lotteryRefresh');
            var old = btn.innerHTML;
            btn.disabled = true; btn.innerHTML = '获取中…';
            api('lottery/refresh', { type: ST.type }, function (res) {
                toast(res.msg || '已刷新', 'success');
                ST.data = null; load();
                btn.disabled = false; btn.innerHTML = old;
            }, function (x) {
                toast((x && x.msg) || '刷新失败', 'danger');
                btn.disabled = false; btn.innerHTML = old;
            });
        }
        function openCalc() {
            var html = '<p class="uk-text-small uk-text-muted">输入官方 Keno 20 个开奖号码（1-80，逗号/空格分隔），按公开算法复算 A/B/C 与和值。仅做验算，不写入数据库。</p>' +
                '<textarea class="uk-textarea" id="calcNums" rows="3" placeholder="例：5,14,17,35,41,42,43,45,46,49,50,51,52,53,64,68,70,76,78,79"></textarea>' +
                '<div id="calcResult" class="uk-margin-top"></div>' +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="calcGo">' + icon('cog') + ' 验算</button></div>';
            modal('算法验算', html);
            $('calcGo').onclick = function () {
                api('lottery/calculate', { nums: $('calcNums').value }, function (res) {
                    var r = res.result || {};
                    $('calcResult').innerHTML = '<div class="uk-card uk-card-muted uk-card-body">' +
                        '<div>升序号码：' + esc((r.sorted || []).join(' ')) + '</div>' +
                        '<div class="uk-margin-small-top">A + B + C = <b>' + esc((r.balls || []).join(' + ')) + '</b> = <b>' + esc(r.result) + '</b></div>' +
                        '<div class="uk-margin-small-top">' + esc(r.big_small) + ' · ' + esc(r.odd_even) + ' · ' + esc(r.pattern) + '</div></div>';
                    refresh($('calcResult'));
                }, function (x) { $('calcResult').innerHTML = '<div class="uk-alert-danger" uk-alert><p>' + esc((x && x.msg) || '验算失败') + '</p></div>'; });
            };
        }
        function openHistory() {
            var html = '<p class="uk-text-small uk-text-muted">经 app.eit.cc 官方代理（回源 BCLC 官方历史接口）补录往期开奖。官方按期号存储，单次最多补录 300 期；可重复操作，已存在期次会自动更新。</p>' +
                '<ul class="uk-tab" uk-tab>' +
                '<li class="uk-active"><a href="#">补录最近 10 期</a></li>' +
                '<li><a href="#">按起止期号补录</a></li></ul>' +
                '<ul class="uk-switcher uk-margin">' +
                '<li><div class="uk-margin"><label class="uk-form-label">期数</label>' +
                '<select class="uk-select" id="histCount"><option value="10">近 10 期</option><option value="5">近 5 期</option><option value="1">近 1 期</option></select></div>' +
                '<button class="uk-button uk-button-primary" id="histRecentGo">' + icon('download') + ' 补录最近</button></li>' +
                '<li><div class="uk-grid-small uk-child-width-1-2" uk-grid>' +
                '<div><label class="uk-form-label">起始期号</label><input class="uk-input" id="histFrom" placeholder="如 3521300"></div>' +
                '<div><label class="uk-form-label">结束期号</label><input class="uk-input" id="histTo" placeholder="如 3521399"></div></div>' +
                '<div class="uk-margin"><label class="uk-form-label">单次上限</label><select class="uk-select" id="histMax">' +
                '<option value="50">50 期</option><option value="100" selected>100 期</option><option value="200">200 期</option><option value="300">300 期</option></select></div>' +
                '<button class="uk-button uk-button-primary" id="histRangeGo">' + icon('download') + ' 补录该区间</button></li></ul>' +
                '<div id="histResult" class="uk-margin-top"></div>';
            modal('补录历史开奖', html);
            function showErr(x) {
                $('histResult').innerHTML = '<div class="uk-alert-danger" uk-alert><p>' + esc((x && x.msg) || '补录失败') + '</p></div>';
                refresh($('histResult'));
            }
            function afterTask(t) {
                $('histResult').innerHTML = '<div class="uk-alert-' + (t.status === 'success' ? 'success' : 'warning') + '" uk-alert><p>' + esc(t.message || '补录结束') + '</p></div>';
                refresh($('histResult'));
                ST.data = null; load();
            }
            $('histRecentGo').onclick = function () {
                runTask('补录最近历史开奖', 'lottery_recent', { type: ST.type, count: $('histCount').value }, afterTask);
            };
            $('histRangeGo').onclick = function () {
                var from = $('histFrom').value.trim(), to = $('histTo').value.trim();
                if (!/^\d+$/.test(from) || !/^\d+$/.test(to)) { showErr({ msg: '期号需为纯数字' }); return; }
                runTask('按期号补录历史开奖', 'lottery_range', { type: ST.type, from_no: from, to_no: to, max: $('histMax').value }, afterTask);
            };
        }
        function openFillAll() {
            var cur = (ST.data && ST.data.auto) ? ST.data.auto.current : 0;
            var html = '<p class="uk-text-small uk-text-muted">一次性把开奖库补齐到指定总期数。官方单次最多 200 期，系统自动分批拉取、按期号去重，已存在期次会更新。目标期数越大耗时越长。</p>' +
                '<div class="uk-margin"><label class="uk-form-label">目标总期数</label>' +
                '<select class="uk-select" id="fillTarget">' +
                '<option value="100">100 期</option><option value="200">200 期</option><option value="500" selected>500 期</option>' +
                '<option value="1000">1000 期</option><option value="2000">2000 期</option></select></div>' +
                '<div class="uk-text-meta uk-margin-small-bottom">当前库内 ' + esc(cur) + ' 期</div>' +
                '<button class="uk-button uk-button-primary" id="fillGo">' + icon('download') + ' 开始补期</button>' +
                '<div id="fillResult" class="uk-margin-top"></div>';
            modal('手动补期', html);
            function afterTask(t) {
                $('fillResult').innerHTML = '<div class="uk-alert-' + (t.status === 'success' ? 'success' : 'warning') + '" uk-alert><p>' + esc(t.message || '补期结束') + '</p></div>';
                refresh($('fillResult'));
                ST.data = null; load();
            }
            $('fillGo').onclick = function () {
                runTask('手动补期', 'lottery_backfill', { type: ST.type, target: $('fillTarget').value, fill_gaps: 1 }, afterTask);
            };
        }
        function openAuto() {
            api('lottery/auto-backfill', { action: 'status', type: ST.type }, function (res) {
                var a = res.status || {};
                var html = '<p class="uk-text-small uk-text-muted">动态补期：开启后每次打开概览页时检查——低于目标期数自动补齐，期号中断（缺期）自动填补，最新开奖实时入库。目标期数是最低保障线，不会裁掉已有多余数据。两次检查之间至少间隔设定秒数，避免频繁请求官方接口。</p>' +
                    '<div class="uk-margin"><label class="uk-form-label">自动补期</label><div class="uk-button-group" id="autoSwitch">' +
                    '<button type="button" class="uk-button uk-button-small ' + (a.enabled ? 'uk-button-primary' : 'uk-button-default') + '" data-val="1">开启</button>' +
                    '<button type="button" class="uk-button uk-button-small ' + (!a.enabled ? 'uk-button-primary' : 'uk-button-default') + '" data-val="0">关闭</button></div></div>' +
                    '<div class="uk-grid-small uk-child-width-1-2" uk-grid>' +
                    '<div><label class="uk-form-label">目标期数</label><select class="uk-select" id="autoN">' +
                    [100, 200, 500, 1000, 2000].map(function (n) { return '<option value="' + n + '"' + (n === (a.target || 500) ? ' selected' : '') + '>' + n + ' 期</option>'; }).join('') + '</select></div>' +
                    '<div><label class="uk-form-label">补期间隔</label><select class="uk-select" id="autoGap">' +
                    [[300, '5 分钟'], [600, '10 分钟'], [1800, '30 分钟'], [3600, '1 小时']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === (a.gap || 300) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div></div>' +
                    '<div class="uk-margin-top uk-flex uk-flex-wrap">' +
                    '<button class="uk-button uk-button-primary uk-margin-small-right" id="autoSave">' + icon('check') + ' 保存设置</button>' +
                    '<button class="uk-button uk-button-default" id="autoRun">' + icon('play') + ' 立即补期</button></div>' +
                    '<div id="autoResult" class="uk-margin-top"></div>';
                modal('自动补期', html);
                var sw = $('autoSwitch');
                var bs = sw.querySelectorAll('button');
                for (var i = 0; i < bs.length; i++) {
                    (function (b) { b.onclick = function () {
                        for (var k = 0; k < bs.length; k++) { bs[k].classList.remove('uk-button-primary'); bs[k].classList.add('uk-button-default'); }
                        b.classList.add('uk-button-primary');
                    }; })(bs[i]);
                }
                function show(res) {
                    $('autoResult').innerHTML = '<div class="uk-alert-success" uk-alert><p>' + esc(res.msg || '操作完成') + '</p></div>';
                    refresh($('autoResult')); ST.data = null; load();
                }
                function fail(x) {
                    $('autoResult').innerHTML = '<div class="uk-alert-danger" uk-alert><p>' + esc((x && x.msg) || '操作失败') + '</p></div>';
                    refresh($('autoResult'));
                }
                function enabledVal() { var act = sw.querySelector('.uk-button-primary'); return act ? act.getAttribute('data-val') : '0'; }
                $('autoSave').onclick = function () {
                    api('lottery/auto-backfill', { action: 'set', type: ST.type, enabled: enabledVal(), n: $('autoN').value, gap: $('autoGap').value }, show, fail);
                };
                $('autoRun').onclick = function () {
                    runTask('自动补期立即执行', 'lottery_backfill', { type: ST.type, target: $('autoN').value, fill_gaps: 1 }, function (t) {
                        $('autoResult').innerHTML = '<div class="uk-alert-' + (t.status === 'success' ? 'success' : 'warning') + '" uk-alert><p>' + esc(t.message || '补期结束') + '</p></div>';
                        refresh($('autoResult'));
                        api('lottery/auto-backfill', { action: 'set', type: ST.type, enabled: enabledVal(), n: $('autoN').value, gap: $('autoGap').value }, function () {}, function () {});
                        ST.data = null; load();
                    });
                };
            }, function (x) { toast((x && x.msg) || '读取状态失败', 'danger'); });
        }
        render();
    };

    // ==================== 大舞台动态管理 ====================
    VIEWS.stage = function (el) {
        var S = { tab: 'posts', status: '', keyword: '', page: 1, limit: 20, cStatus: '', cKeyword: '', cPage: 1 };
        var OV = {};
        function stBadge(st) {
            var map = { PENDING: '待审核', APPROVED: '已通过', REJECTED: '未通过' };
            var cls = st === 'APPROVED' ? 'uk-label-success' : (st === 'REJECTED' ? 'uk-label-danger' : 'uk-label-warning');
            return '<span class="uk-label ' + cls + '">' + esc(map[st] || st || '') + '</span>';
        }
        function fmtTime(s) { return s ? String(s).replace('T', ' ').slice(0, 19) : ''; }
        function renderStats() {
            var box = $('stStats'); if (!box) return;
            var cards = [
                ['投稿总数', OV.posts_total || 0], ['待审核投稿', OV.posts_pending || 0],
                ['已通过投稿', OV.posts_approved || 0], ['评论总数', OV.comments_total || 0],
                ['待审核评论', OV.comments_pending || 0], ['点赞数', OV.likes_total || 0],
                ['媒体文件', OV.media_total || 0]
            ];
            box.innerHTML = '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m uk-child-width-1-7@xl" uk-grid>' +
                cards.map(function (c) {
                    return '<div><div class="uk-card uk-card-default uk-card-body uk-padding-small uk-text-center">' +
                        '<div class="uk-text-large uk-text-bold">' + esc(c[1]) + '</div>' +
                        '<div class="uk-text-meta">' + esc(c[0]) + '</div></div></div>';
                }).join('') + '</div>';
            refresh(box);
        }
        function renderTabs() {
            var box = $('stTabs'); if (!box) return;
            var tabs = [['posts', '投稿审核'], ['comments', '评论审核'], ['config', '投稿与审核配置']];
            box.innerHTML = '<ul class="uk-tab" uk-tab>' + tabs.map(function (t) {
                return '<li class="' + (S.tab === t[0] ? 'uk-active' : '') + '"><a href="#" data-st-tab="' + t[0] + '">' + esc(t[1]) + '</a></li>';
            }).join('') + '</ul>';
            var links = box.querySelectorAll('[data-st-tab]');
            for (var i = 0; i < links.length; i++) {
                links[i].onclick = function (e) {
                    e.preventDefault(); S.tab = this.getAttribute('data-st-tab'); renderTabs(); renderBody();
                };
            }
            refresh(box);
        }
        function loadOverview() {
            api('stage/overview', null, function (res) { OV = res.data || {}; renderStats(); });
        }
        function loadPosts() {
            var area = $('stBody'); if (!area) return;
            area.innerHTML = '<div class="uk-text-center uk-padding"><span uk-spinner></span> 加载中…</div>';
            api('stage/posts', { status: S.status, keyword: S.keyword, page: S.page, limit: S.limit }, function (res) {
                var d = res.data || {}, rows = d.items || [];
                var head = '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-bottom" style="gap:8px">' +
                    '<select class="uk-select uk-width-auto" id="stStatus">' +
                    [['', '全部状态'], ['PENDING', '待审核'], ['APPROVED', '已通过'], ['REJECTED', '未通过']].map(function (o) {
                        return '<option value="' + o[0] + '"' + (S.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
                    }).join('') + '</select>' +
                    '<input class="uk-input uk-width-auto" id="stKeyword" style="min-width:200px" placeholder="搜索内容 / 作者 / ID" value="' + esc(S.keyword) + '">' +
                    '<button class="uk-button uk-button-primary" id="stSearch">查询</button>' +
                    '</div>';
                var body = table('<th>动态</th><th>作者</th><th>状态</th><th>互动</th><th>时间</th><th>操作</th>',
                    rows.map(function (p) {
                        var txt = String(p.content || '').replace(/\s+/g, ' ');
                        if (txt.length > 90) txt = txt.slice(0, 90) + '…';
                        var thumb = p.cover_url ? '<img src="' + esc(p.cover_url) + '" style="width:44px;height:44px;object-fit:cover;border-radius:6px;margin-right:8px;vertical-align:middle">' : '';
                        var act = '<div class="uk-button-group uk-flex-wrap">' +
                            (p.status !== 'APPROVED' ? '<button class="uk-button uk-button-text uk-button-small" data-act="approve" data-id="' + esc(p.post_id) + '">通过</button>' : '') +
                            (p.status !== 'REJECTED' ? '<button class="uk-button uk-button-text uk-button-small" data-act="reject" data-id="' + esc(p.post_id) + '">驳回</button>' : '') +
                            '<button class="uk-button uk-button-text uk-button-small" data-act="detail" data-id="' + esc(p.post_id) + '">详情</button>' +
                            '<button class="uk-button uk-button-text uk-button-small" data-act="pin" data-id="' + esc(p.post_id) + '">' + (p.pinned ? '取消置顶' : '置顶') + '</button>' +
                            '<button class="uk-button uk-button-text uk-button-small uk-text-danger" data-act="del" data-id="' + esc(p.post_id) + '">删除</button></div>';
                        return '<tr>' +
                            '<td style="max-width:380px">' + thumb + '<div style="display:inline-block;vertical-align:middle;max-width:300px;overflow-wrap:anywhere">' +
                            (txt ? esc(txt) : '<span class="uk-text-meta">（媒体投稿）</span>') +
                            '<div class="uk-text-meta">' + esc(p.post_id) + (p.media_count ? ' · ' + p.media_count + ' 个媒体' : '') + (p.pinned ? ' · 已置顶' : '') + '</div></div></td>' +
                            '<td>' + esc(p.author_name || '投稿人') + (p.anonymous ? ' <span class="uk-label">匿名</span>' : '') +
                            '<div class="uk-text-meta">' + esc(p.source || 'web') + '</div></td>' +
                            '<td>' + stBadge(p.status) + (p.review_note ? '<div class="uk-text-meta">' + esc(p.review_note) + '</div>' : '') + '</td>' +
                            '<td>赞 ' + esc(p.like_count || 0) + '<br>评 ' + esc(p.comment_count || 0) + '</td>' +
                            '<td class="uk-text-small">' + esc(fmtTime(p.create_time)) + '</td>' +
                            '<td>' + act + '</td></tr>';
                    }).join(''),
                    '暂无投稿记录', 6);
                var total = d.total || 0;
                var pager = pagerHtml({ id: 'stPager', total: total, page: S.page, limit: S.limit, sizes: [20, 50, 100, 0] });
                area.innerHTML = card('投稿列表', head + body + pager);
                refresh(area);
                bindPager(area, {
                    id: 'stPager', total: total, page: S.page, limit: S.limit,
                    onChange: function (p, l) { S.page = p; S.limit = l; loadPosts(); }
                });
                $('stSearch').onclick = function () { S.keyword = $('stKeyword').value.trim(); S.page = 1; loadPosts(); };
                $('stStatus').onchange = function () { S.status = this.value; S.page = 1; loadPosts(); };
                var acts = area.querySelectorAll('[data-act]');
                for (var i = 0; i < acts.length; i++) {
                    acts[i].onclick = function (e) {
                        e.preventDefault();
                        var id = this.getAttribute('data-id'), act = this.getAttribute('data-act');
                        if (act === 'approve') api('stage/review', { post_id: id, status: 'APPROVED' }, function (r) { toast(r.msg); loadPosts(); loadOverview(); });
                        else if (act === 'reject') api('stage/review', { post_id: id, status: 'REJECTED' }, function (r) { toast(r.msg); loadPosts(); loadOverview(); });
                        else if (act === 'pin') api('stage/pin', { post_id: id, pinned: this.textContent === '置顶' ? 1 : 0 }, function (r) { toast(r.msg); loadPosts(); }.bind(this));
                        else if (act === 'detail') postDetail(id);
                        else if (act === 'del') confirmDelete('确认删除这条动态及其媒体、点赞和评论？', function () {
                            api('stage/delete', { post_id: id }, function (r) { toast(r.msg); loadPosts(); loadOverview(); });
                        });
                    }.bind(acts[i]);
                }
            });
        }
        function postDetail(id) {
            modal('动态详情', '<div class="uk-text-center uk-padding"><span uk-spinner></span></div>');
            api('stage/detail', { post_id: id }, function (res) {
                var d = res.data || {}, p = d.post || {}, media = d.media || [], cs = d.comments || [];
                var html = '<div class="uk-margin-small"><b>状态：</b>' + stBadge(p.status) +
                    ' <b class="uk-margin-small-left">作者：</b>' + esc(p.author_name || '') +
                    ' <b class="uk-margin-small-left">时间：</b>' + esc(fmtTime(p.create_time)) + '</div>' +
                    '<div class="uk-margin-small uk-text-break">' + esc(p.content || '（媒体投稿）') + '</div>' +
                    (p.review_note ? '<div class="uk-alert uk-alert-warning"><p>' + esc(p.review_note) + '</p></div>' : '') +
                    '<h5>媒体（' + media.length + '）</h5>' +
                    (media.length ? '<div class="uk-grid-small" uk-grid>' + media.map(function (m) {
                        var view = m.kind === 'video'
                            ? '<video controls preload="none" src="' + esc(m.url) + '" style="max-width:100%;max-height:180px"></video>'
                            : '<img src="' + esc(m.url) + '" style="width:100%;max-height:160px;object-fit:cover;border-radius:6px">';
                        return '<div class="uk-width-1-3@s"><div class="uk-card uk-card-default uk-card-body uk-padding-small">' + view +
                            '<div class="uk-margin-small-top uk-flex uk-flex-between uk-text-meta"><span>' + esc(m.kind) + ' #' + esc(m.media_index) + '</span>' +
                            '<a href="#" data-st-delmedia="' + esc(m.media_index) + '" class="uk-text-danger">删除</a></div></div></div>';
                    }).join('') + '</div>' : '<p class="uk-text-meta">无媒体</p>') +
                    '<h5>评论（' + cs.length + '）</h5>' +
                    (cs.length ? cs.map(function (c) {
                        return '<div class="uk-margin-small uk-text-small">' + stBadge(c.status) + ' <b>' + esc(c.display_name) + '</b>：' + esc(c.content) + '</div>';
                    }).join('') : '<p class="uk-text-meta">暂无评论</p>') +
                    '<div class="uk-margin-top uk-flex uk-flex-wrap" style="gap:8px">' +
                    '<input class="uk-input uk-width-auto" id="stEditAuthor" style="max-width:160px" placeholder="作者名" value="' + esc(p.author_name || '') + '">' +
                    '<button class="uk-button uk-button-primary uk-button-small" id="stSavePost">保存修改</button>' +
                    '<button class="uk-button uk-button-default uk-button-small" id="stCloseDetail">关闭</button></div>';
                $('admModalBody').innerHTML = html;
                refresh($('admModalBody'));
                $('stCloseDetail').onclick = closeModal;
                $('stSavePost').onclick = function () {
                    api('stage/save', { post_id: id, author_name: $('stEditAuthor').value.trim() }, function (r) { toast(r.msg); closeModal(); loadPosts(); });
                };
                var dels = $('admModalBody').querySelectorAll('[data-st-delmedia]');
                for (var i = 0; i < dels.length; i++) {
                    dels[i].onclick = function (e) {
                        e.preventDefault();
                        var idx = this.getAttribute('data-st-delmedia');
                        api('stage/media-delete', { post_id: id, index: idx }, function (r) { toast(r.msg); postDetail(id); loadPosts(); loadOverview(); });
                    };
                }
            });
        }
        function loadComments() {
            var area = $('stBody'); if (!area) return;
            area.innerHTML = '<div class="uk-text-center uk-padding"><span uk-spinner></span> 加载中…</div>';
            api('stage/comments', { status: S.cStatus, keyword: S.cKeyword, page: S.cPage, limit: S.limit }, function (res) {
                var d = res.data || {}, rows = d.items || [];
                var head = '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-bottom" style="gap:8px">' +
                    '<select class="uk-select uk-width-auto" id="stCStatus">' +
                    [['', '全部状态'], ['PENDING', '待审核'], ['APPROVED', '已通过'], ['REJECTED', '未通过']].map(function (o) {
                        return '<option value="' + o[0] + '"' + (S.cStatus === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
                    }).join('') + '</select>' +
                    '<input class="uk-input uk-width-auto" id="stCKeyword" style="min-width:200px" placeholder="搜索评论 / 会员 / 动态ID" value="' + esc(S.cKeyword) + '">' +
                    '<button class="uk-button uk-button-primary" id="stCSearch">查询</button></div>';
                var body = table('<th>评论内容</th><th>会员</th><th>动态</th><th>状态</th><th>时间</th><th>操作</th>',
                    rows.map(function (c) {
                        return '<tr><td style="max-width:320px;overflow-wrap:anywhere">' + esc(c.content) + '</td>' +
                            '<td>' + esc(c.display_name || '') + '</td>' +
                            '<td><code>' + esc(c.post_id) + '</code></td>' +
                            '<td>' + stBadge(c.status) + '</td>' +
                            '<td class="uk-text-small">' + esc(fmtTime(c.create_time)) + '</td>' +
                            '<td><div class="uk-button-group uk-flex-wrap">' +
                            (c.status !== 'APPROVED' ? '<button class="uk-button uk-button-text uk-button-small" data-cact="approve" data-id="' + esc(c.comment_id) + '">通过</button>' : '') +
                            (c.status !== 'REJECTED' ? '<button class="uk-button uk-button-text uk-button-small" data-cact="reject" data-id="' + esc(c.comment_id) + '">驳回</button>' : '') +
                            '<button class="uk-button uk-button-text uk-button-small uk-text-danger" data-cact="del" data-id="' + esc(c.comment_id) + '">删除</button></div></td></tr>';
                    }).join(''), '暂无评论', 6);
                var total = d.total || 0;
                var pager = pagerHtml({ id: 'stCPager', total: total, page: S.cPage, limit: S.limit, sizes: [20, 50, 100, 0] });
                area.innerHTML = card('评论列表', head + body + pager);
                refresh(area);
                bindPager(area, {
                    id: 'stCPager', total: total, page: S.cPage, limit: S.limit,
                    onChange: function (p, l) { S.cPage = p; S.limit = l; loadComments(); }
                });
                $('stCSearch').onclick = function () { S.cKeyword = $('stCKeyword').value.trim(); S.cPage = 1; loadComments(); };
                $('stCStatus').onchange = function () { S.cStatus = this.value; S.cPage = 1; loadComments(); };
                var acts = area.querySelectorAll('[data-cact]');
                for (var i = 0; i < acts.length; i++) {
                    acts[i].onclick = function (e) {
                        e.preventDefault();
                        var id = this.getAttribute('data-id'), act = this.getAttribute('data-cact');
                        if (act === 'approve') api('stage/comment-review', { comment_id: id, status: 'APPROVED' }, function (r) { toast(r.msg); loadComments(); loadOverview(); });
                        else if (act === 'reject') api('stage/comment-review', { comment_id: id, status: 'REJECTED' }, function (r) { toast(r.msg); loadComments(); loadOverview(); });
                        else if (act === 'del') confirmDelete('确认删除这条评论？', function () {
                            api('stage/comment-delete', { comment_id: id }, function (r) { toast(r.msg); loadComments(); loadOverview(); });
                        });
                    };
                }
            });
        }
        function renderConfig() {
            var area = $('stBody'); if (!area) return;
            var c = OV.config || {}, sample = (OV.bot_link_sample || {}).submissionUrl || '';
            var toggle = function (key, title, desc) {
                return '<div class="uk-margin-small uk-flex uk-flex-between uk-flex-middle">' +
                    '<div><b>' + esc(title) + '</b><div class="uk-text-meta">' + esc(desc) + '</div></div>' +
                    '<label><input class="uk-toggle" type="checkbox" data-cfg="' + key + '"' + (c[key] ? ' checked' : '') + '></label></div>';
            };
            var input = function (key, title, type, help) {
                return '<label class="uk-margin-small">' + esc(title) +
                    '<input class="uk-input" type="' + type + '" data-cfg="' + key + '" value="' + esc(c[key] == null ? '' : c[key]) + '">' +
                    (help ? '<span class="uk-text-meta">' + esc(help) + '</span>' : '') + '</label>';
            };
            area.innerHTML = card('投稿与审核配置',
                '<div class="uk-grid-small uk-child-width-1-1 uk-child-width-1-2@m" uk-grid>' +
                '<div>' +
                toggle('web_submission_enabled', '网站投稿', '允许会员通过网页发布图文/视频动态') +
                toggle('bot_submission_enabled', '机器人投稿', '允许通过 Telegram 投稿机器人提交动态') +
                toggle('like_enabled', '点赞互动', '允许访客与会员为动态点赞') +
                toggle('comment_enabled', '评论互动', '允许会员发表评论并进入审核队列') +
                toggle('auto_approve', '投稿自动通过', '关闭时由机器人敏感词审核后进入待审队列，需后台确认') +
                toggle('comment_auto_approve', '评论自动通过', '关闭时评论需后台审核后展示') +
                '</div><div>' +
                input('bot_username', '投稿机器人用户名', 'text', '不含 @，链接样例：' + sample) +
                input('daily_limit', '每会员每日投稿上限', 'number', '防止刷屏，默认 5') +
                input('max_media', '单条投稿最多媒体数', 'number', '默认 10，最多 1 个视频') +
                input('max_file_mb', '单文件上限（MB）', 'number', '默认 25') +
                input('max_total_mb', '单条总大小上限（MB）', 'number', '默认 50') +
                input('sensitive_words', '敏感词（逗号分隔）', 'text', '命中后进入人工复核队列') +
                '</div></div>' +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" id="stSaveCfg">保存配置</button> ' +
                '<a class="uk-button uk-button-default" href="/stage/index.html" target="_blank" rel="noopener">打开大舞台前台</a></div>');
            refresh(area);
            $('stSaveCfg').onclick = function () {
                var patch = {};
                var nodes = area.querySelectorAll('[data-cfg]');
                for (var i = 0; i < nodes.length; i++) {
                    var n = nodes[i];
                    patch[n.getAttribute('data-cfg')] = n.type === 'checkbox' ? (n.checked ? 1 : 0) : n.value;
                }
                api('stage/config-save', { config: JSON.stringify(patch) }, function (r) {
                    toast(r.msg); OV.config = (r.data || {}).config || patch; loadOverview();
                });
            };
        }
        function renderBody() {
            if (S.tab === 'posts') loadPosts();
            else if (S.tab === 'comments') loadComments();
            else renderConfig();
        }
        el.innerHTML = '<div id="stStats" class="uk-margin-bottom"></div><div id="stTabs" class="uk-margin-bottom"></div><div id="stBody"></div>';
        renderTabs();
        loadOverview();
        renderBody();
    };

    function confirmDelete(text, onYes) {
        var html = '<p>' + esc(text) + '</p><div class="uk-margin-top"><button class="uk-button uk-button-danger" id="btnConfirmYes">确认删除</button> <button class="uk-button uk-button-default" id="btnConfirmNo">取消</button></div>';
        modal('确认操作', html);
        $('btnConfirmYes').onclick = function () { closeModal(); onYes(); };
        $('btnConfirmNo').onclick = closeModal;
    }

    // ==================== 多分站控制（插件 multi_subsite，强制 MySQL） ====================
    VIEWS['multi-subsite'] = function (el) {
        var P = 'multi-subsite/';
        var S = { tab: 'sites', data: null, admins: [], logs: [], tokens: [], scopes: [], tokenPlain: '', editId: 0, editAdminId: 0 };
        function fmt(s) { return s ? String(s).replace('T', ' ').slice(0, 19) : '—'; }
        function escHtml(v) { return esc(v); }
        function req(path, data, cb, err) { api(P + path, data, cb, err); }
        function btNodes() { return ((S.data && S.data.btConfig && S.data.btConfig.nodes) || []); }
        function btNodeName(id) {
            if (!id) return '默认节点';
            var hit = btNodes().filter(function (n) { return String(n.id) === String(id); })[0];
            return hit ? hit.name : String(id);
        }
        function menuOptions(selected, allMenus) {
            var cur = {};
            String(selected || '').split(',').forEach(function (x) { if (x) cur[x] = true; });
            var groups = {};
            (allMenus || []).forEach(function (m) {
                if (!groups[m.group]) groups[m.group] = [];
                groups[m.group].push(m);
            });
            var html = '';
            Object.keys(groups).forEach(function (g) {
                html += '<div class="uk-margin-small"><div class="uk-text-small uk-text-bold uk-text-muted uk-margin-small-bottom">' + esc(g) + '</div><div class="uk-flex uk-flex-wrap">';
                groups[g].forEach(function (m) {
                    html += '<label class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-checkbox" type="checkbox" name="msMenu" value="' + esc(m.view) + '"' + (cur[m.view] ? ' checked' : '') + '> ' + esc(m.title) + '</label>';
                });
                html += '</div></div>';
            });
            return html;
        }
        function selectedMenus() {
            var out = [];
            var nodes = document.querySelectorAll('input[name="msMenu"]:checked');
            for (var i = 0; i < nodes.length; i++) out.push(nodes[i].value);
            return out.join(',');
        }
        function tabs() {
            var items = [
                ['sites', '分站列表'], ['admins', '分站管理员'],
                ['domains', '域名与到期'], ['tokens', 'API 令牌'], ['logs', '操作日志']
            ];
            var html = '<ul class="uk-tab uk-margin-bottom" uk-tab>';
            items.forEach(function (t) {
                html += '<li' + (S.tab === t[0] ? ' class="uk-active"' : '') + '><a href="#" data-ms-tab="' + t[0] + '">' + t[1] + '</a></li>';
            });
            return html + '</ul>';
        }
        function bindTabs() {
            var nodes = document.querySelectorAll('[data-ms-tab]');
            for (var i = 0; i < nodes.length; i++) {
                nodes[i].onclick = function (e) {
                    e.preventDefault();
                    S.tab = this.getAttribute('data-ms-tab');
                    render();
                };
            }
        }
        function load() {
            req('overview', null, function (r) {
                S.data = r;
                req('api-tokens', null, function (t) {
                    S.tokens = t.tokens || []; S.scopes = t.scopes || [];
                    render();
                }, function () { render(); });
            }, function (r) {
                el.innerHTML = card('多分站控制',
                    '<div class="uk-alert-danger" uk-alert><p>' + esc((r && r.msg) || '加载失败') + '</p></div>' +
                    '<p class="uk-text-small uk-text-muted">请确认已登录主站后台；本插件强制使用 MySQL 数据库，且需先在「插件管理」中开启「多分站控制」。</p>' +
                    '<button class="uk-button uk-button-default uk-button-small" id="msRetryLoad">' + icon('refresh') + ' 重试</button>');
                var retry = $('msRetryLoad');
                if (retry) retry.onclick = load;
                refresh(el);
            });
        }
        function statusLabel(row) {
            if (Number(row.status) !== 1) return '<span class="uk-label uk-label-danger">停用</span>';
            if (row.expired) return '<span class="uk-label uk-label-warning">已到期</span>';
            return '<span class="uk-label uk-label-success">启用</span>';
        }
        function renderSites() {
            var d = S.data || {};
            var rows = d.list || [];
            var sum = d.summary || {};
            var h = '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-4@m uk-margin-bottom" uk-grid>' +
                '<div><div class="uk-card uk-card-default uk-card-body uk-text-center"><div class="uk-text-large uk-text-bold">' + (sum.total || 0) + '</div><div class="uk-text-small uk-text-muted">分站总数</div></div></div>' +
                '<div><div class="uk-card uk-card-default uk-card-body uk-text-center"><div class="uk-text-large uk-text-bold">' + (sum.enabled || 0) + '</div><div class="uk-text-small uk-text-muted">启用中</div></div></div>' +
                '<div><div class="uk-card uk-card-default uk-card-body uk-text-center"><div class="uk-text-large uk-text-bold">' + (sum.expired || 0) + '</div><div class="uk-text-small uk-text-muted">已到期</div></div></div>' +
                '<div><div class="uk-card uk-card-default uk-card-body uk-text-center"><div class="uk-text-large uk-text-bold">' + (sum.provisioned || 0) + '</div><div class="uk-text-small uk-text-muted">已开通宝塔站点</div></div></div></div>';
            h += '<div class="uk-margin-bottom uk-flex uk-flex-wrap uk-flex-middle">' +
                '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-right" id="msAdd">' + icon('plus') + ' 新建站点</button>' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" id="msSyncAll">' + icon('server') + ' 全节点同步（' + (d.syncNodes ? Object.keys(d.syncNodes).length : 0) + ' 个节点）</button>' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" id="msSslBatch">' + icon('lock') + ' 批量申请/续签 SSL</button>' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" id="msExpireTick">' + icon('refresh') + ' 立即检查到期</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="msReload">' + icon('refresh') + ' 刷新</button></div>';
            if (!d.btEnabled) {
                h += '<div class="uk-alert-warning" uk-alert><p>「宝塔面板对接」插件未开启，无法一键自动开通分站。' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-left" data-view="bt-panel">前往宝塔面板对接</button></p></div>';
            } else if (!d.btConfigured) {
                h += '<div class="uk-alert-warning" uk-alert><p>「宝塔面板对接」插件尚未完成面板配置，一键开通前请先配置面板地址与鉴权密钥。' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-left" data-view="bt-panel">前往宝塔面板对接</button></p></div>';
            }
            if (!rows.length) {
                h += '<div class="uk-alert-primary" uk-alert><p>还没有分站。点击「新建分站」创建，并在「宝塔面板对接」配置面板后可一键自动开通建站。</p></div>';
            } else {
                h += '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small uk-table-middle"><thead><tr>' +
                    '<th>站点 / 标识</th><th>类型 / 数据源</th><th>绑定域名</th><th>后台路径</th><th>到期时间</th><th>管理员</th><th>宝塔</th><th>状态</th><th>操作</th></tr></thead><tbody>';
                rows.forEach(function (r) {
                    var domains = (Array.isArray(r.domain_list) ? r.domain_list : []).map(function (x) {
                        var st = Number(x.status) === 1 ? '' : ' (停用)';
                        return '<div class="uk-text-small">' + esc(x.domain) + (x.expire_at ? ' <span class="uk-text-muted">至 ' + esc(fmt(x.expire_at)) + '</span>' : '') + st + '</div>';
                    }).join('');
                    var isSub = String(r.site_type || 'main') === 'sub';
                    var typeCell = isSub
                        ? '<span class="uk-label">分站</span><div class="uk-text-small uk-text-muted uk-margin-small-top">独立库 ' + esc(r.db_name || '—') + (r.db_ready === false ? ' <span class="uk-text-danger">(库缺失)</span>' : '') + '</div>'
                        : '<span class="uk-label uk-label-success">主站</span><div class="uk-text-small uk-text-muted uk-margin-small-top">共享主站数据</div>';
                    h += '<tr><td><strong>' + esc(r.name) + '</strong><div class="uk-text-small uk-text-muted">' + esc(r.code) + '</div></td>' +
                        '<td>' + typeCell + '</td>' +
                        '<td>' + (domains || esc(r.domains)) + '</td>' +
                        '<td><code>/' + esc(r.admin_path) + '</code></td>' +
                        '<td class="uk-text-small">' + esc(fmt(r.expire_at)) + '</td>' +
                        '<td class="uk-text-small">' + (r.admin_count || 0) + ' 个</td>' +
                        '<td class="uk-text-small">' + (function () {
                            var ns = (d.nodeSync && d.nodeSync[r.id]) || [];
                            if (!ns.length) return Number(r.bt_site_id) > 0 ? '站点 #' + esc(r.bt_site_id) : '未开通';
                            return ns.map(function (x) {
                                return '<div>' + esc(x.node_name || x.node_id) + '：' +
                                    (x.synced ? '<span class="uk-text-success">#' + esc(x.bt_site_id) + '</span>' : '<span class="uk-text-muted">未开通</span>') +
                                    (x.last_error ? ' <span class="uk-text-danger" title="' + esc(x.last_error) + '">异常</span>' : '') + '</div>';
                            }).join('');
                        })() + '</td>' +
                        '<td>' + statusLabel(r) + '</td><td>' +
                        '<div class="uk-flex uk-flex-wrap">' +
                        '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-ms-edit="' + r.id + '">编辑</button>' +
                        '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-right" data-ms-prov="' + r.id + '">一键开通</button>' +
                        '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-ms-adm="' + r.id + '">管理员</button>' +
                        '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-ms-domain="' + r.id + '">域名</button>' +
                        (Number(r.status) === 1
                            ? '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-ms-off="' + r.id + '">停用</button>'
                            : '<button class="uk-button uk-button-success uk-button-small uk-margin-small-right" data-ms-on="' + r.id + '">启用</button>') +
                        '<button class="uk-button uk-button-danger uk-button-small" data-ms-del="' + r.id + '">删除</button>' +
                        '</div></td></tr>';
                });
                h += '</tbody></table></div>';
            }
            return h;
        }
        function bindSites() {
            $('msAdd').onclick = function () { openSubsiteForm(0); };
            $('msReload').onclick = load;
            $('msSyncAll').onclick = function () {
                var b = $('msSyncAll'); b.disabled = true;
                req('sync-all', null, function (r) {
                    b.disabled = false; toast(r.msg); load();
                }, function (r) { b.disabled = false; toast((r && r.msg) || '全节点同步失败', 'danger'); });
            };
            $('msSslBatch').onclick = function () {
                var b = $('msSslBatch'); b.disabled = true;
                req('ssl-batch', { ids: '', force: 1 }, function (r) {
                    b.disabled = false; toast(r.msg); load();
                }, function (r) { b.disabled = false; toast((r && r.msg) || 'SSL 处理失败', 'danger'); });
            };
            $('msExpireTick').onclick = function () {
                req('expire-tick', null, function (r) { toast(r.msg); load(); });
            };
            document.querySelectorAll('[data-ms-edit]').forEach(function (b) {
                b.onclick = function () { openSubsiteForm(Number(b.getAttribute('data-ms-edit'))); };
            });
            document.querySelectorAll('[data-ms-prov]').forEach(function (b) {
                b.onclick = function () {
                    var id = Number(b.getAttribute('data-ms-prov'));
                    b.disabled = true;
                    req('provision', { id: id }, function (r) {
                        b.disabled = false;
                        toast(r.msg || '开通完成');
                        load();
                    }, function (r) { b.disabled = false; toast((r && r.msg) || '开通失败', 'danger'); });
                };
            });
            document.querySelectorAll('[data-ms-adm]').forEach(function (b) {
                b.onclick = function () { S.tab = 'admins'; S.editAdminId = 0; S.admins = []; render(); openAdminForm(Number(b.getAttribute('data-ms-adm')), 0); };
            });
            document.querySelectorAll('[data-ms-domain]').forEach(function (b) {
                b.onclick = function () { S.tab = 'domains'; S.editId = Number(b.getAttribute('data-ms-domain')); render(); };
            });
            document.querySelectorAll('[data-ms-off],[data-ms-on]').forEach(function (b) {
                b.onclick = function () {
                    var on = b.hasAttribute('data-ms-on');
                    req('status', { id: Number(b.getAttribute(on ? 'data-ms-on' : 'data-ms-off')), status: on ? 1 : 0 },
                        function (r) { toast(r.msg); load(); });
                };
            });
            document.querySelectorAll('[data-ms-del]').forEach(function (b) {
                b.onclick = function () {
                    confirmDelete('确认删除该分站？关联管理员与令牌将一并删除，宝塔站点不会自动删除。', function () {
                        req('remove', { id: Number(b.getAttribute('data-ms-del')) }, function (r) { toast(r.msg); load(); });
                    });
                };
            });
        }
        function openSubsiteForm(id) {
            var row = (S.data.list || []).filter(function (x) { return Number(x.id) === id; })[0] || {};
            var menus = S.data.menus || [];
            var defMenus = (S.data.defaultMenus || []).join(',');
            var tplOpts = '<option value="">继承全局模板</option>' + (S.data.templates || []).map(function (t) {
                return '<option value="' + esc(t.name) + '"' + (row.template === t.name ? ' selected' : '') + '>' + esc(t.label) + '</option>';
            }).join('');
            var isEdit = !!id;
            var syncNodeCount = (S.data && S.data.syncNodes) ? Object.keys(S.data.syncNodes).length : btNodes().length;
            var curType = String(row.site_type || 'main') === 'sub' ? 'sub' : 'main';
            var typeField = isEdit
                ? '<div class="uk-width-1-1"><label class="uk-form-label">站点类型</label>' +
                  '<div class="uk-text-small">' + (curType === 'sub'
                      ? '<span class="uk-label">分站</span> 独立数据库 <code>' + esc(row.db_name || '—') + '</code>（数据与主站完全隔离）'
                      : '<span class="uk-label uk-label-success">主站</span> 共享主站公共数据') + '</div>' +
                  '<div class="uk-text-meta">站点类型与数据源在创建时确定，创建后不可更改。</div></div>'
                : '<div class="uk-width-1-1"><label class="uk-form-label">站点类型（创建后不可更改）</label>' +
                  '<div class="uk-flex uk-flex-wrap">' +
                  '<label class="uk-margin-right uk-margin-small-bottom"><input class="uk-radio" type="radio" name="site_type" value="main" checked> <strong>主站</strong> · 共享主站公共数据</label>' +
                  '<label class="uk-margin-small-bottom"><input class="uk-radio" type="radio" name="site_type" value="sub"> <strong>分站</strong> · 独立 MySQL 数据库（自动建库建表并初始化数据）</label>' +
                  '</div><div class="uk-text-meta">主站与主站共用同一套公共数据；分站会在 MySQL 中单独创建一个数据库（命名规则：主库名_s_标识），该站点前台与后台的数据全部读写自己的库，互不影响。</div></div>';
            var html = '<form class="uk-form-stacked" id="msForm">' +
                '<div class="uk-grid-small" uk-grid>' +
                typeField +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">站点名称</label><input class="uk-input" name="name" value="' + esc(row.name || '') + '" required></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">站点标识（留空自动生成，分站独立库名按它生成）</label><input class="uk-input" name="code" value="' + esc(row.code || '') + '"></div>' +
                '<div class="uk-width-1-1"><label class="uk-form-label">绑定域名（多个用逗号或换行分隔，支持 * 通配与端口）</label><textarea class="uk-textarea" rows="2" name="domains" required>' + esc(row.domains || '') + '</textarea></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">后台路径（可与其他分站/主站重复，按域名区分）</label><input class="uk-input" name="admin_path" value="' + esc(row.admin_path || 'admin5115') + '"></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">分站到期时间（留空永不过期）</label><input class="uk-input" type="datetime-local" name="expire_at" value="' + esc(String(row.expire_at || '').slice(0, 16).replace(' ', 'T')) + '"></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">绑定模板</label><select class="uk-select" name="template">' + tplOpts + '</select></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">目录模式</label><select class="uk-select" name="dir_mode">' +
                '<option value="shared"' + (row.dir_mode !== 'independent' ? ' selected' : '') + '>共享主站目录（推荐）</option>' +
                '<option value="independent"' + (row.dir_mode === 'independent' ? ' selected' : '') + '>宝塔独立站点目录</option></select></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">宝塔面板节点（自动同步）</label>' +
                '<div class="uk-input uk-form-disabled">全部已启用节点（' + syncNodeCount + ' 个）</div>' +
                '<div class="uk-text-meta">创建、改域名、启停、SSL 会自动同步到「宝塔面板对接」里的所有启用节点；新增节点后自动补建全部站点。所有节点程序接入同一 MySQL 主库，数据天然一致。</div></div>' +
                '<div class="uk-width-1-1"><label class="uk-form-label">站点内容覆盖 JSON（可选，继承全局导航内容）</label><textarea class="uk-textarea" rows="2" name="site_config" placeholder=\'{"title":"自定义标题"}\'>' + esc(row.site_config || '') + '</textarea></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">状态</label><select class="uk-select" name="status"><option value="1"' + (Number(row.status) !== 0 ? ' selected' : '') + '>启用</option><option value="0"' + (Number(row.status) === 0 ? ' selected' : '') + '>停用</option></select></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">备注</label><input class="uk-input" name="remark" value="' + esc(row.remark || '') + '"></div>' +
                '<div class="uk-width-1-1"><label class="uk-form-label">分站后台功能菜单（默认全部勾选；分站后台只能看到本分站独立数据库里的数据，与主站完全隔离）</label>' +
                menuOptions(row.menus && row.menus.length ? row.menus.join(',') : defMenus, menus) + '</div>' +
                '</div><div class="uk-margin-top"><button class="uk-button uk-button-primary" type="submit" id="msSubmit">' + (id ? '保存站点' : '创建站点') + '</button><span class="uk-text-meta uk-margin-small-left" id="msSubmitHint"></span></div></form>';
            modal(id ? '编辑站点 - ' + row.name : '新建站点', html);
            $('msForm').onsubmit = function (e) {
                e.preventDefault();
                var fd = new FormData($('msForm'));
                var payload = { id: id, menus: selectedMenus() };
                fd.forEach(function (v, k) { payload[k] = v; });
                if (!payload.site_type) payload.site_type = curType;
                var btn = $('msSubmit'), hint = $('msSubmitHint');
                if (btn && btn.disabled) return;
                if (btn) btn.disabled = true;
                if (!id && payload.site_type === 'sub' && hint) hint.textContent = '正在创建独立数据库并初始化数据，请稍候…';
                req('save', payload, function (r) {
                    closeModal(); toast(r.msg); load();
                }, function (r) {
                    if (btn) btn.disabled = false;
                    if (hint) hint.textContent = '';
                    toast((r && r.msg) || '保存失败', 'danger');
                });
            };
            refresh($('msForm'));
        }
        function renderAdmins() {
            var opts = '<option value="0">选择分站</option>' + (S.data.list || []).map(function (r) {
                return '<option value="' + r.id + '"' + (S.editId === Number(r.id) ? ' selected' : '') + '>' + esc(r.name) + '（' + esc(r.code) + '）</option>';
            }).join('');
            var h = '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-bottom">' +
                '<select class="uk-select uk-width-auto uk-margin-small-right" id="msAdmSub">' + opts + '</select>' +
                '<button class="uk-button uk-button-primary uk-button-small" id="msAdmAdd"' + (S.editId ? '' : ' disabled') + '>' + icon('plus') + ' 新增分站管理员</button></div>';
            if (!S.editId) {
                h += '<div class="uk-alert-primary" uk-alert><p>请先选择一个分站。不同分站允许使用完全相同的管理员账号与密码，按访问域名隔离。</p></div>';
            } else if (!S.admins.length) {
                h += '<div class="uk-alert-warning" uk-alert><p>该分站尚未创建独立管理员，分站后台无法登录。</p></div>';
            } else {
                h += '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small"><thead><tr><th>账号</th><th>昵称</th><th>菜单</th><th>状态</th><th>最近登录</th><th>操作</th></tr></thead><tbody>';
                S.admins.forEach(function (a) {
                    var menus = a.menus ? String(a.menus).split(',') : [];
                    h += '<tr><td><strong>' + esc(a.username) + '</strong></td><td>' + esc(a.nickname) + '</td>' +
                        '<td class="uk-text-small">' + (menus.length ? esc(menus.join('、')) : '<span class="uk-text-muted">继承分站菜单</span>') + '</td>' +
                        '<td>' + label(Number(a.status) === 1, '启用', '停用') + '</td>' +
                        '<td class="uk-text-small">' + esc(fmt(a.last_login_time)) + ' / ' + esc(a.last_login_ip || '—') + '</td>' +
                        '<td><button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-adm-edit="' + a.id + '">编辑</button>' +
                        '<button class="uk-button uk-button-danger uk-button-small" data-adm-del="' + a.id + '">删除</button></td></tr>';
                });
                h += '</tbody></table></div>';
            }
            return h;
        }
        function loadAdmins() {
            if (!S.editId) { S.admins = []; render(); return; }
            req('admin-list', { id: S.editId }, function (r) { S.admins = r.admins || []; render(); });
        }
        function openAdminForm(subsiteId, adminId) {
            var row = S.admins.filter(function (x) { return Number(x.id) === adminId; })[0] || {};
            var menus = (S.data && S.data.menus) || [];
            var html = '<form class="uk-form-stacked" id="admForm"><div class="uk-grid-small" uk-grid>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">管理员账号</label><input class="uk-input" name="username" value="' + esc(row.username || '') + '" required></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">昵称</label><input class="uk-input" name="nickname" value="' + esc(row.nickname || '') + '"></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">' + (adminId ? '新密码（留空不修改）' : '密码（至少 6 位）') + '</label><input class="uk-input" type="password" name="password"' + (adminId ? '' : ' required') + '></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">状态</label><select class="uk-select" name="status"><option value="1"' + (Number(row.status) !== 0 ? ' selected' : '') + '>启用</option><option value="0"' + (Number(row.status) === 0 ? ' selected' : '') + '>停用</option></select></div>' +
                '<div class="uk-width-1-1"><label class="uk-form-label">个人菜单覆盖（留空继承分站菜单）</label>' + menuOptions(row.menus || '', menus) + '</div>' +
                '</div><div class="uk-margin-top"><button class="uk-button uk-button-primary" type="submit">保存管理员</button></div></form>';
            modal(adminId ? '编辑分站管理员' : '新增分站管理员', html);
            $('admForm').onsubmit = function (e) {
                e.preventDefault();
                var fd = new FormData($('admForm'));
                var payload = { id: subsiteId, admin_id: adminId, menus: selectedMenus() };
                fd.forEach(function (v, k) { payload[k] = v; });
                req('admin-save', payload, function (r) { closeModal(); toast(r.msg); loadAdmins(); });
            };
            refresh($('admForm'));
        }
        function bindAdmins() {
            $('msAdmSub').onchange = function () { S.editId = Number(this.value); S.admins = []; loadAdmins(); };
            if ($('msAdmAdd')) $('msAdmAdd').onclick = function () { openAdminForm(S.editId, 0); };
            document.querySelectorAll('[data-adm-edit]').forEach(function (b) {
                b.onclick = function () { openAdminForm(S.editId, Number(b.getAttribute('data-adm-edit'))); };
            });
            document.querySelectorAll('[data-adm-del]').forEach(function (b) {
                b.onclick = function () {
                    confirmDelete('确认删除该分站管理员？', function () {
                        req('admin-delete', { id: S.editId, admin_id: Number(b.getAttribute('data-adm-del')) },
                            function (r) { toast(r.msg); loadAdmins(); });
                    });
                };
            });
        }
        function renderDomains() {
            var opts = '<option value="0">选择分站</option>' + (S.data.list || []).map(function (r) {
                return '<option value="' + r.id + '"' + (S.editId === Number(r.id) ? ' selected' : '') + '>' + esc(r.name) + '</option>';
            }).join('');
            var h = '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-bottom">' +
                '<select class="uk-select uk-width-auto uk-margin-small-right" id="msDomSub">' + opts + '</select>' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" id="msRenew">续期并恢复启用</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="msSync">同步前台站点</button></div>';
            var row = (S.data.list || []).filter(function (x) { return Number(x.id) === S.editId; })[0];
            if (!row) {
                h += '<div class="uk-alert-primary" uk-alert><p>请先选择分站，在此管理每个域名的独立到期时间与分站总到期时间。</p></div>';
            } else {
                h += card('分站总到期：' + esc(fmt(row.expire_at)) + ' · ' + (row.expired ? '已到期' : '正常'),
                    '<div class="uk-flex uk-flex-wrap uk-flex-middle">' +
                    '<input class="uk-input uk-width-auto uk-margin-small-right" type="datetime-local" id="msRenewTime" value="' + esc(String(row.expire_at || '').slice(0, 16).replace(' ', 'T')) + '">' +
                    '<span class="uk-text-small uk-text-muted">留空表示永不过期；续期会同时恢复已到期停用的域名</span></div>');
                var drows = row.domain_list || [];
                h += '<div class="uk-overflow-auto uk-margin-top"><table class="uk-table uk-table-divider uk-table-small"><thead><tr><th>域名</th><th>独立到期时间</th><th>状态</th><th>操作</th></tr></thead><tbody>';
                drows.forEach(function (d) {
                    h += '<tr><td><code>' + esc(d.domain) + '</code></td><td class="uk-text-small">' + esc(fmt(d.expire_at)) + '</td>' +
                        '<td>' + label(Number(d.status) === 1, '生效', '停用') + '</td>' +
                        '<td><button class="uk-button uk-button-default uk-button-small" data-dom-edit="' + esc(d.domain) + '">设置到期</button></td></tr>';
                });
                h += '</tbody></table></div>';
            }
            return h;
        }
        function bindDomains() {
            $('msDomSub').onchange = function () { S.editId = Number(this.value); render(); };
            if ($('msRenew')) $('msRenew').onclick = function () {
                var t = $('msRenewTime') ? $('msRenewTime').value : '';
                req('renew', { id: S.editId, expire_at: t }, function (r) { toast(r.msg); load(); });
            };
            if ($('msSync')) $('msSync').onclick = function () {
                req('sync-site', { id: S.editId }, function (r) { toast(r.msg); });
            };
            document.querySelectorAll('[data-dom-edit]').forEach(function (b) {
                b.onclick = function () {
                    var dom = b.getAttribute('data-dom-edit');
                    modal('设置域名到期 - ' + dom,
                        '<form class="uk-form-stacked" id="domForm"><label class="uk-form-label">到期时间（留空永不过期）</label>' +
                        '<input class="uk-input" type="datetime-local" name="expire_at">' +
                        '<div class="uk-margin-top"><button class="uk-button uk-button-primary" type="submit">保存</button></div></form>');
                    $('domForm').onsubmit = function (e) {
                        e.preventDefault();
                        req('domain-expire', { id: S.editId, domain: dom, expire_at: $('domForm').expire_at.value },
                            function (r) { closeModal(); toast(r.msg); load(); });
                    };
                };
            });
        }
        function renderTokens() {
            var scopeOpts = (S.scopes || []).map(function (s) {
                return '<label class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-checkbox" type="checkbox" name="msScope" value="' + esc(s.scope) + '" checked> ' + esc(s.scope) + '</label>';
            }).join('');
            var h = '<div class="uk-alert-primary" uk-alert><p>外部自动建站程序必须携带非空令牌调用开放 API（<code>Authorization: Bearer &lt;token&gt;</code> 或 <code>X-Subsite-Token</code>）。令牌明文仅签发时显示一次，数据库只保存 SHA-256 哈希。</p></div>';
            if (S.tokenPlain) {
                h += '<div class="uk-alert-success" uk-alert><p class="uk-text-bold">新令牌（仅显示一次，请立即保存）：</p>' +
                    '<code class="uk-text-break" id="msTokenPlain">' + esc(S.tokenPlain) + '</code> ' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-left" id="msTokenCopy">复制</button></div>';
            }
            h += '<div class="uk-card uk-card-default uk-card-body uk-margin-bottom"><form class="uk-form-stacked" id="msTokenForm">' +
                '<div class="uk-grid-small" uk-grid>' +
                '<div class="uk-width-1-3@m"><label class="uk-form-label">令牌名称</label><input class="uk-input" name="name" placeholder="例如：自动建站程序" required></div>' +
                '<div class="uk-width-1-3@m"><label class="uk-form-label">到期时间（留空永不过期）</label><input class="uk-input" type="datetime-local" name="expire_at"></div>' +
                '<div class="uk-width-1-1"><label class="uk-form-label">权限范围</label><div class="uk-flex uk-flex-wrap">' +
                '<label class="uk-margin-small-right uk-margin-small-bottom"><input class="uk-checkbox" type="checkbox" name="msScope" value="*" checked> <strong>*</strong> 全部权限</label>' + scopeOpts + '</div></div>' +
                '</div><div class="uk-margin-top"><button class="uk-button uk-button-primary uk-button-small" type="submit">' + icon('plus') + ' 签发令牌</button></div></form></div>';
            if (!(S.tokens || []).length) {
                h += '<div class="uk-alert-primary" uk-alert><p>尚未签发开放 API 令牌。</p></div>';
            } else {
                h += '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small uk-table-middle"><thead><tr>' +
                    '<th>名称</th><th>权限范围</th><th>状态</th><th>到期</th><th>最近使用</th><th>操作</th></tr></thead><tbody>';
                S.tokens.forEach(function (t) {
                    h += '<tr><td><strong>' + esc(t.name) + '</strong><div class="uk-text-meta">#' + esc(t.id) + '</div></td>' +
                        '<td class="uk-text-small">' + esc((t.scopes || []).join(', ') || '—') + '</td>' +
                        '<td>' + label(Number(t.active) === 1, '有效', (Number(t.status) === 0 ? '已吊销' : '已过期')) + '</td>' +
                        '<td class="uk-text-small">' + esc(t.expire_at ? fmt(t.expire_at) : '永不过期') + '</td>' +
                        '<td class="uk-text-small">' + esc(fmt(t.last_use_time)) + '<div class="uk-text-meta">' + esc(t.last_use_ip || '') + '</div></td>' +
                        '<td>' + (Number(t.status) === 1 ? '<button class="uk-button uk-button-danger uk-button-small" data-ms-tokdel="' + t.id + '">吊销</button>' : '—') + '</td></tr>';
                });
                h += '</tbody></table></div>';
            }
            h += '<div class="uk-card uk-card-default uk-card-body uk-margin-top"><div class="uk-text-small uk-text-bold uk-margin-small-bottom">调用示例</div>' +
                '<pre><code>curl -X POST "https://你的主站域名/api/open/subsite/bootstrap" \\\n' +
                '  -H "Authorization: Bearer &lt;你的令牌&gt;" \\\n' +
                '  -H "Content-Type: application/json" \\\n' +
                '  -d \'{"name":"示例分站","code":"demo01","domains":"demo.example.com","site_type":"sub","bt_node_id":"","ip":"1.2.3.4","admin_username":"demo","admin_password":"change-me"}\'</code></pre>' +
                '<div class="uk-text-meta">bt_node_id 留空使用默认节点，也可填「宝塔面板对接 → 节点管理」中的节点 ID 指定面板。可用接口：list / info / create / domains / admin / provision / ssl / dns / bootstrap，详见插件清单。</div></div>';
            return h;
        }
        function bindTokens() {
            var f = $('msTokenForm');
            if (f) f.onsubmit = function (e) {
                e.preventDefault();
                var nodes = document.querySelectorAll('input[name="msScope"]:checked');
                var scopes = [];
                for (var i = 0; i < nodes.length; i++) scopes.push(nodes[i].value);
                if (scopes.indexOf('*') >= 0) scopes = ['*'];
                req('api-token-create', {
                    name: f.name.value, expire_at: f.expire_at.value, scopes: scopes.join(',')
                }, function (r) {
                    S.tokenPlain = (r.token && r.token.token) || '';
                    toast(r.msg); load();
                });
            };
            var cp = $('msTokenCopy');
            if (cp) cp.onclick = function () {
                var v = $('msTokenPlain');
                if (!v) return;
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(v.textContent).then(function () { toast('已复制'); });
                } else { toast('请手动选中复制'); }
            };
            document.querySelectorAll('[data-ms-tokdel]').forEach(function (b) {
                b.onclick = function () {
                    confirmDelete('确认吊销该 API 令牌？外部程序将立即无法调用开放接口。', function () {
                        req('api-token-revoke', { id: Number(b.getAttribute('data-ms-tokdel')) }, function (r) {
                            toast(r.msg); load();
                        });
                    });
                };
            });
        }
        function renderLogs() {
            if (!S.logs.length) return '<div class="uk-alert-primary" uk-alert><p>暂无分站操作日志。</p></div>';
            return '<div class="uk-flex uk-flex-middle uk-margin-bottom"><button class="uk-button uk-button-default uk-button-small" id="msLogReload">' + icon('refresh') + ' 刷新日志</button></div>' +
                '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small"><thead><tr><th>时间</th><th>分站</th><th>类型</th><th>动作</th><th>结果</th><th>详情</th></tr></thead><tbody>' +
                S.logs.map(function (l) {
                    return '<tr><td class="uk-text-small">' + esc(fmt(l.create_time)) + '</td><td>' + esc(l.subsite_id) + '</td><td>' + esc(l.type) + '</td>' +
                        '<td>' + esc(l.action) + '</td><td>' + label(Number(l.ok) === 1, '成功', '失败') + '</td>' +
                        '<td class="uk-text-small uk-text-break uk-table-expand">' + esc(l.message) + '</td></tr>';
                }).join('') + '</tbody></table></div>';
        }
        function render() {
            if (!S.data) { el.innerHTML = '<div class="uk-text-center uk-padding-large"><span uk-spinner="ratio: 2"></span></div>'; return; }
            var body = '';
            if (S.tab === 'sites') body = renderSites();
            else if (S.tab === 'admins') body = renderAdmins();
            else if (S.tab === 'domains') body = renderDomains();
            else if (S.tab === 'tokens') body = renderTokens();
            else body = renderLogs();
            el.innerHTML = tabs() + body;
            bindTabs();
            if (S.tab === 'sites') bindSites();
            else if (S.tab === 'admins') bindAdmins();
            else if (S.tab === 'domains') bindDomains();
            else if (S.tab === 'tokens') bindTokens();
            else {
                $('msLogReload').onclick = function () {
                    req('logs', null, function (r) { S.logs = r.logs || []; render(); });
                };
            }
            refresh(el);
        }
        req('logs', null, function (r) { S.logs = r.logs || []; });
        load();
    };

    // ==================== 宝塔面板对接（独立插件 bt_panel，多节点版） ====================
    VIEWS['bt-panel'] = function (el) {
        var P = 'bt-panel/';
        var S = { tab: 'nodes', data: null, health: [], activeNodeId: '', sites: [], logs: [], sitesLoaded: false, testResult: null };
        function fmt(s) { return s ? String(s).replace('T', ' ').slice(0, 19) : '—'; }
        function cfg() { return (S.data && S.data.config) || {}; }
        function nodeById(id) {
            return ((S.data && S.data.config && S.data.config.nodes) || []).filter(function (n) { return String(n.id) === String(id); })[0] || null;
        }
        function healthById(id) {
            return (S.health || []).filter(function (n) { return String(n.id) === String(id); })[0] || null;
        }
        function req(path, data, cb, err) {
            var payload = data === null || data === undefined ? null : Object.assign({}, data);
            if (payload && S.activeNodeId) payload.node_id = S.activeNodeId;
            api(P + path, payload, cb, err);
        }
        function tabs() {
            var items = [['nodes', '节点管理'], ['config', '面板接入'], ['sites', '站点管理'], ['logs', '操作日志']];
            var html = '<ul class="uk-tab uk-margin-bottom" uk-tab>';
            items.forEach(function (t) {
                html += '<li' + (S.tab === t[0] ? ' class="uk-active"' : '') + '><a href="#" data-btp-tab="' + t[0] + '">' + t[1] + '</a></li>';
            });
            return html + '</ul>';
        }
        function bindTabs() {
            var nodes = document.querySelectorAll('[data-btp-tab]');
            for (var i = 0; i < nodes.length; i++) {
                nodes[i].onclick = function (e) {
                    e.preventDefault();
                    S.tab = this.getAttribute('data-btp-tab');
                    render();
                    if (S.tab === 'sites' && !S.sitesLoaded) loadSites();
                };
            }
        }
        function load() {
            req('overview', null, function (r) {
                S.data = r;
                S.health = r.health || [];
                S.logs = r.logs || [];
                var ns = (r.config && r.config.nodes) || [];
                if (!S.activeNodeId || !nodeById(S.activeNodeId)) {
                    S.activeNodeId = (r.config && r.config.default_node) || (ns[0] && ns[0].id) || '';
                }
                render();
            }, function (x) {
                el.innerHTML = card('宝塔面板对接',
                    '<div class="uk-alert-danger" uk-alert><p>' + esc((x && x.msg) || '加载失败') + '</p></div>' +
                    '<p class="uk-text-small uk-text-muted">请先在「插件管理」中启用「宝塔面板对接」插件。</p>');
                refresh(el);
            });
        }
        function renderStatus() {
            var d = S.data || {};
            var c = cfg();
            var okCount = (S.health || []).filter(function (n) { return !!n.ok; }).length;
            return card('面板连接状态',
                '<div class="uk-grid-small uk-child-width-1-2 uk-child-width-1-3@m" uk-grid>' +
                '<div><div class="uk-text-small uk-text-muted">已配置节点</div><div>' + esc((c.node_count || (c.nodes || []).length) || 0) + ' 个（健康 ' + okCount + '）</div></div>' +
                '<div><div class="uk-text-small uk-text-muted">统一数据库</div><div>' + label(!!d.unified_db, 'MySQL · 已联通', '非 MySQL · 不可用') + '</div></div>' +
                '<div><div class="uk-text-small uk-text-muted">多节点服务</div><div>' + label(!!d.multi_node, '已开启', '未开启') + '</div></div>' +
                '<div><div class="uk-text-small uk-text-muted">多分站联动</div><div>' + label(!!d.subsiteEnabled, '已开启', '未开启') + '</div></div>' +
                '<div><div class="uk-text-small uk-text-muted">PHP cURL</div><div>' + label(!!d.curl, '可用', '不可用') + '</div></div>' +
                '<div><div class="uk-text-small uk-text-muted">当前操作节点</div><div>' + esc((nodeById(S.activeNodeId) || {}).name || '—') + '</div></div>' +
                '</div>');
        }
        function renderNodes() {
            var h = '<div class="uk-margin-bottom uk-flex uk-flex-wrap">' +
                '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-right" id="btpAddNode">' + icon('plus') + ' 新增面板节点</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="btpHealthReload">' + icon('refresh') + ' 探测全部节点</button></div>';
            var list = (S.data && S.data.config && S.data.config.nodes) || [];
            if (!list.length) return h + '<div class="uk-alert-primary" uk-alert><p>暂无面板节点，请点击「新增面板节点」添加。</p></div>';
            h += '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small uk-table-middle"><thead><tr>' +
                '<th>节点</th><th>面板地址</th><th>鉴权</th><th>连接状态</th><th>操作</th></tr></thead><tbody>';
            list.forEach(function (n) {
                var he = healthById(n.id) || {};
                var status = he.ok
                    ? label(true, '正常 · ' + (he.version || '宝塔面板'), '正常')
                    : label(false, '异常', (he.msg || '未探测'));
                h += '<tr><td><strong>' + esc(n.name) + '</strong>' +
                    (n.is_default ? ' <span class="uk-label uk-label-success">默认</span>' : '') +
                    (Number(n.enabled) !== 1 ? ' <span class="uk-label">停用</span>' : '') + '</td>' +
                    '<td class="uk-text-small"><code>' + esc(n.panel_url || '—') + '</code></td>' +
                    '<td class="uk-text-small">' + esc(n.auth_mode === 'api_key' ? 'API Key' : (n.auth_mode === 'user_pass' ? '账号密码' : '未设置')) + '</td>' +
                    '<td class="uk-text-small">' + status + '</td>' +
                    '<td><div class="uk-flex uk-flex-wrap">' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-btp-ntest="' + esc(n.id) + '">测试</button>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-btp-ncfg="' + esc(n.id) + '">配置</button>' +
                    (!n.is_default ? '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-btp-ndef="' + esc(n.id) + '">设默认</button>' : '') +
                    '<button class="uk-button uk-button-danger uk-button-small" data-btp-ndel="' + esc(n.id) + '">删除</button>' +
                    '</div></td></tr>';
            });
            return h + '</tbody></table></div>';
        }
        function bindNodes() {
            $('btpAddNode').onclick = function () { openNodeForm(null); };
            $('btpHealthReload').onclick = function () {
                api(P + 'node-health?force=1', null, function (r) {
                    S.health = r.health || [];
                    toast('已完成全节点健康探测');
                    render();
                }, function (x) { toast((x && x.msg) || '探测失败', 'danger'); });
            };
            document.querySelectorAll('[data-btp-ntest]').forEach(function (b) {
                b.onclick = function () {
                    var id = b.getAttribute('data-btp-ntest');
                    b.disabled = true; b.textContent = '测试中…';
                    api(P + 'node-test', { id: id }, function (r) {
                        toast((r && r.msg) || '连接成功');
                        load();
                    }, function (x) { toast((x && x.msg) || '连接失败', 'danger'); load(); });
                };
            });
            document.querySelectorAll('[data-btp-ncfg]').forEach(function (b) {
                b.onclick = function () { S.activeNodeId = b.getAttribute('data-btp-ncfg'); S.tab = 'config'; S.testResult = null; render(); };
            });
            document.querySelectorAll('[data-btp-ndef]').forEach(function (b) {
                b.onclick = function () {
                    api(P + 'node-default', { id: b.getAttribute('data-btp-ndef') }, function (r) {
                        toast(r.msg); S.activeNodeId = (r.config && r.config.default_node) || S.activeNodeId; load();
                    }, function (x) { toast((x && x.msg) || '切换失败', 'danger'); });
                };
            });
            document.querySelectorAll('[data-btp-ndel]').forEach(function (b) {
                b.onclick = function () {
                    var id = b.getAttribute('data-btp-ndel');
                    confirmDelete('确认删除宝塔面板节点 ' + esc(id) + '？分站归属会自动回落到默认节点。', function () {
                        api(P + 'node-delete', { id: id }, function (r) {
                            toast(r.msg); S.activeNodeId = (r.config && r.config.default_node) || ''; load();
                        }, function (x) { toast((x && x.msg) || '删除失败', 'danger'); });
                    });
                };
            });
        }
        function nodeFormHtml(n, formId) {
            n = n || { enabled: 1, php_version: '84', timeout: 15, ssl_auto: 0 };
            return '<form class="uk-form-stacked" id="' + formId + '"><div class="uk-grid-small" uk-grid>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">节点名称</label><input class="uk-input" name="name" value="' + esc(n.name || '') + '" placeholder="如：主节点 / 香港节点" required></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">状态</label><select class="uk-select" name="enabled"><option value="1"' + (Number(n.enabled) !== 0 ? ' selected' : '') + '>启用</option><option value="0"' + (Number(n.enabled) === 0 ? ' selected' : '') + '>停用</option></select></div>' +
                '<div class="uk-width-1-1"><label class="uk-form-label">面板地址（含安全入口）</label><input class="uk-input" name="panel_url" value="' + esc(n.panel_url || '') + '" placeholder="https://服务器IP:端口/安全入口" required></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">面板 API Key（推荐）</label><input class="uk-input" type="password" name="api_key" value="" placeholder="' + esc(n.api_key_set ? ('已配置 ' + n.api_key + '，留空不修改') : '宝塔面板 API 密钥') + '" autocomplete="new-password"></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">或面板账号（账号密码模式）</label><input class="uk-input" name="bt_user" value="' + esc(n.bt_user || '') + '" autocomplete="off"></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">或面板密码</label><input class="uk-input" type="password" name="bt_pass" value="" placeholder="' + esc(n.bt_pass_set ? '已配置，留空不修改' : '面板密码') + '" autocomplete="new-password"></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">主站网站目录（共享目录模式必填）</label><input class="uk-input" name="site_dir" value="' + esc(n.site_dir || '') + '" placeholder="/www/wwwroot/主站目录"></div>' +
                '<div class="uk-width-1-3@s"><label class="uk-form-label">默认 PHP 版本</label><input class="uk-input" name="php_version" value="' + esc(n.php_version || '84') + '" placeholder="84"></div>' +
                '<div class="uk-width-1-3@s"><label class="uk-form-label">请求超时（秒）</label><input class="uk-input" type="number" min="5" max="60" name="timeout" value="' + esc(n.timeout || 15) + '"></div>' +
                '<div class="uk-width-1-3@s"><label class="uk-form-label">分站开通时自动申请 SSL</label><select class="uk-select" name="ssl_auto"><option value="0"' + (Number(n.ssl_auto) !== 1 ? ' selected' : '') + '>关闭</option><option value="1"' + (Number(n.ssl_auto) === 1 ? ' selected' : '') + '>开启</option></select></div>' +
                '<div class="uk-width-1-1"><label><input class="uk-checkbox" type="checkbox" name="is_default" value="1"' + (n.is_default ? ' checked' : '') + '> 设为默认节点（分站未指定节点时使用）</label></div>' +
                '</div><div class="uk-margin-top"><button class="uk-button uk-button-primary uk-button-small" type="submit">保存节点</button></div></form>';
        }
        function bindNodeForm(formId, extra) {
            var form = $(formId);
            form.onsubmit = function (e) {
                e.preventDefault();
                var fd = new FormData(form);
                var payload = Object.assign({}, extra || {});
                fd.forEach(function (v, k) { payload[k] = v; });
                api(P + 'node-save', payload, function (r) {
                    closeModal();
                    toast(r.msg);
                    S.activeNodeId = (r.config && r.config.default_node) || S.activeNodeId;
                    load();
                }, function (x) { toast((x && x.msg) || '保存失败', 'danger'); });
            };
            refresh(form);
        }
        function openNodeForm(node) {
            modal(node ? ('编辑节点 - ' + (node.name || node.id)) : '新增宝塔面板节点', nodeFormHtml(node, 'btpModalNodeForm'));
            bindNodeForm('btpModalNodeForm', node ? { id: node.id } : {});
        }
        function renderConfig() {
            var n = nodeById(S.activeNodeId) || cfg();
            var h = renderStatus();
            var resHtml = '';
            if (S.testResult) {
                var tr = S.testResult;
                resHtml = tr.ok
                    ? '<div class="uk-alert-success" uk-alert><p>连接成功' + (tr.version ? '：宝塔面板 ' + esc(tr.version) : '') + (tr.system ? '（' + esc(tr.system) + '）' : '') + '</p></div>'
                    : '<div class="uk-alert-danger" uk-alert><p>' + esc(tr.msg || '连接失败') + '</p></div>';
            }
            h += card('面板接入配置 · ' + (n.name || '当前节点'),
                resHtml + nodeFormHtml(n, 'btpForm') +
                '<div class="uk-margin-top uk-flex uk-flex-wrap">' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" type="button" id="btpTest">测试当前节点</button>' +
                '<button class="uk-button uk-button-default uk-button-small" type="button" id="btpReload">刷新状态</button>' +
                '</div>');
            return h;
        }
        function bindConfig() {
            bindNodeForm('btpForm', S.activeNodeId ? { id: S.activeNodeId } : {});
            $('btpTest').onclick = function () {
                var b = this;
                b.disabled = true;
                b.textContent = '测试中…';
                req('test', null, function (r) {
                    S.testResult = { ok: true, version: r.version || '', system: r.system || '' };
                    render();
                }, function (x) {
                    S.testResult = { ok: false, msg: (x && x.msg) || '连接失败' };
                    render();
                });
            };
            $('btpReload').onclick = load;
        }
        function loadSites() {
            req('sites', null, function (r) {
                S.sites = r.sites || [];
                S.sitesLoaded = true;
                if (S.tab === 'sites') render();
            }, function (x) {
                S.sites = [];
                S.sitesLoaded = true;
                if (S.tab === 'sites') render();
                toast((x && x.msg) || '读取站点失败', 'danger');
            });
        }
        function renderSites() {
            var ns = (S.data && S.data.config && S.data.config.nodes) || [];
            var selector = '<select class="uk-select uk-width-auto" id="btpNodeSelect">';
            ns.forEach(function (n) {
                selector += '<option value="' + esc(n.id) + '"' + (String(n.id) === String(S.activeNodeId) ? ' selected' : '') + '>' + esc(n.name) + (n.is_default ? '（默认）' : '') + '</option>';
            });
            selector += '</select>';
            var h = '<div class="uk-margin-bottom uk-flex uk-flex-wrap uk-flex-middle">' +
                '<span class="uk-text-small uk-text-muted uk-margin-small-right">操作节点</span>' + selector +
                '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-left uk-margin-small-right" id="btpAddSite">' + icon('plus') + ' 新建站点</button>' +
                '<button class="uk-button uk-button-default uk-button-small" id="btpReloadSites">' + icon('refresh') + ' 刷新站点</button></div>';
            if (!S.sitesLoaded) return h + '<div class="uk-text-center uk-padding"><span uk-spinner="ratio: 2"></span></div>';
            if (!S.sites.length) return h + '<div class="uk-alert-primary" uk-alert><p>该节点暂无站点，可点击「新建站点」创建一个。</p></div>';
            h += '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small uk-table-middle"><thead><tr>' +
                '<th>ID</th><th>站点 / 绑定域名</th><th>目录</th><th>PHP</th><th>状态</th><th>操作</th></tr></thead><tbody>';
            S.sites.forEach(function (s) {
                var doms = (s.domains || []).map(function (d) { return '<div><code>' + esc(d) + '</code></div>'; }).join('');
                h += '<tr><td>' + esc(s.id) + '</td><td>' + (doms || esc(s.name)) + '</td>' +
                    '<td class="uk-text-small"><code>' + esc(s.path) + '</code></td>' +
                    '<td class="uk-text-small">' + esc(s.php_version || '—') + '</td>' +
                    '<td>' + label(!!s.running, '运行中', '已停止') + '</td><td>' +
                    '<div class="uk-flex uk-flex-wrap">' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-btp-dom="' + esc(s.id) + '">绑定域名</button>' +
                    '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-btp-ssl="' + esc(s.id) + '">申请SSL</button>' +
                    (s.running
                        ? '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" data-btp-stop="' + esc(s.id) + '">停用</button>'
                        : '<button class="uk-button uk-button-success uk-button-small uk-margin-small-right" data-btp-start="' + esc(s.id) + '">启用</button>') +
                    '<button class="uk-button uk-button-danger uk-button-small" data-btp-del="' + esc(s.id) + '">删除</button>' +
                    '</div></td></tr>';
            });
            return h + '</tbody></table></div>';
        }
        function findSite(id) {
            return S.sites.filter(function (x) { return Number(x.id) === Number(id); })[0] || { id: id, name: '#' + id, domains: [] };
        }
        function openAddSite() {
            var c = nodeById(S.activeNodeId) || cfg();
            var html = '<form class="uk-form-stacked" id="btpSiteForm"><div class="uk-grid-small" uk-grid>' +
                '<div class="uk-width-1-1"><label class="uk-form-label">绑定域名（多个用换行或逗号分隔）</label><textarea class="uk-textarea" rows="2" name="domains" required></textarea></div>' +
                '<div class="uk-width-1-1"><label class="uk-form-label">网站目录（留空自动使用主站目录下的域名子目录）</label><input class="uk-input" name="path" placeholder="' + esc((c.site_dir || '/www/wwwroot') + '/example.com') + '"></div>' +
                '<div class="uk-width-1-2@s"><label class="uk-form-label">PHP 版本</label><input class="uk-input" name="php_version" value="' + esc(c.php_version || '84') + '"></div>' +
                '</div><div class="uk-margin-top"><button class="uk-button uk-button-primary" type="submit">创建站点</button></div></form>';
            modal('新建宝塔站点', html);
            $('btpSiteForm').onsubmit = function (e) {
                e.preventDefault();
                var fd = new FormData($('btpSiteForm'));
                var payload = {};
                fd.forEach(function (v, k) { payload[k] = v; });
                req('site-add', payload, function (r) {
                    closeModal();
                    toast(r.msg);
                    S.sitesLoaded = false;
                    render();
                    loadSites();
                }, function (x) { toast((x && x.msg) || '创建站点失败', 'danger'); });
            };
            refresh($('btpSiteForm'));
        }
        function openDomains(site) {
            var html = '<form class="uk-form-stacked" id="btpDomForm"><label class="uk-form-label">新增域名（多个用换行或逗号分隔）</label>' +
                '<textarea class="uk-textarea" rows="2" name="domains" required></textarea>' +
                '<div class="uk-text-small uk-text-muted uk-margin-small-top">当前已绑定：' + esc((site.domains || []).join('、') || '—') + '</div>' +
                '<div class="uk-margin-top"><button class="uk-button uk-button-primary" type="submit">保存绑定</button></div></form>';
            modal('绑定域名 - ' + (site.name || ('#' + site.id)), html);
            $('btpDomForm').onsubmit = function (e) {
                e.preventDefault();
                req('site-domains', { id: site.id, domains: $('btpDomForm').domains.value }, function (r) {
                    closeModal();
                    toast(r.msg);
                    S.sitesLoaded = false;
                    render();
                    loadSites();
                }, function (x) { toast((x && x.msg) || '绑定域名失败', 'danger'); });
            };
            refresh($('btpDomForm'));
        }
        function bindSites() {
            $('btpNodeSelect').onchange = function () { S.activeNodeId = this.value; S.sitesLoaded = false; render(); loadSites(); };
            $('btpAddSite').onclick = openAddSite;
            $('btpReloadSites').onclick = function () { S.sitesLoaded = false; render(); loadSites(); };
            document.querySelectorAll('[data-btp-dom]').forEach(function (b) {
                b.onclick = function () { openDomains(findSite(b.getAttribute('data-btp-dom'))); };
            });
            document.querySelectorAll('[data-btp-ssl]').forEach(function (b) {
                b.onclick = function () {
                    var id = b.getAttribute('data-btp-ssl');
                    confirmDelete('确认为站点 #' + id + ' 申请 Let\'s Encrypt 免费 SSL 证书？', function () {
                        req('site-ssl', { id: id }, function (r) { toast(r.msg); S.sitesLoaded = false; render(); loadSites(); },
                            function (x) { toast((x && x.msg) || 'SSL 申请失败', 'danger'); });
                    });
                };
            });
            document.querySelectorAll('[data-btp-start],[data-btp-stop]').forEach(function (b) {
                b.onclick = function () {
                    var on = b.hasAttribute('data-btp-start');
                    var id = b.getAttribute(on ? 'data-btp-start' : 'data-btp-stop');
                    req('site-status', { id: id, enable: on ? 1 : 0 }, function (r) { toast(r.msg); S.sitesLoaded = false; render(); loadSites(); },
                        function (x) { toast((x && x.msg) || '操作失败', 'danger'); });
                };
            });
            document.querySelectorAll('[data-btp-del]').forEach(function (b) {
                b.onclick = function () {
                    var id = b.getAttribute('data-btp-del');
                    confirmDelete('确认删除宝塔站点 #' + id + '？站点目录与数据库文件不会自动删除，可在面板回收站恢复站点配置。', function () {
                        req('site-delete', { id: id }, function (r) { toast(r.msg); S.sitesLoaded = false; render(); loadSites(); },
                            function (x) { toast((x && x.msg) || '删除失败', 'danger'); });
                    });
                };
            });
        }
        function renderLogs() {
            var h = '<div class="uk-margin-bottom"><button class="uk-button uk-button-default uk-button-small" id="btpLogReload">' + icon('refresh') + ' 刷新日志</button></div>';
            if (!S.logs.length) return h + '<div class="uk-alert-primary" uk-alert><p>暂无操作日志。</p></div>';
            h += '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small"><thead><tr><th>时间</th><th>动作</th><th>结果</th><th>详情</th></tr></thead><tbody>';
            S.logs.forEach(function (l) {
                h += '<tr><td class="uk-text-small">' + esc(fmt(l.create_time)) + '</td><td>' + esc(l.action) + '</td>' +
                    '<td>' + label(Number(l.ok) === 1, '成功', '失败') + '</td>' +
                    '<td class="uk-text-small uk-text-break uk-table-expand">' + esc(l.message) + '</td></tr>';
            });
            return h + '</tbody></table></div>';
        }
        function bindLogs() {
            $('btpLogReload').onclick = function () {
                req('logs', null, function (r) { S.logs = r.logs || []; render(); });
            };
        }
        function render() {
            if (!S.data) { el.innerHTML = '<div class="uk-text-center uk-padding-large"><span uk-spinner="ratio: 2"></span></div>'; return; }
            var body = '';
            if (S.tab === 'nodes') body = renderStatus() + renderNodes();
            else if (S.tab === 'config') body = renderConfig();
            else if (S.tab === 'sites') body = renderSites();
            else body = renderLogs();
            el.innerHTML = tabs() + body;
            bindTabs();
            if (S.tab === 'nodes') bindNodes();
            else if (S.tab === 'config') bindConfig();
            else if (S.tab === 'sites') bindSites();
            else bindLogs();
            refresh(el);
        }
        load();
    };

    // ==================== 域名解析（插件 domain_dns，Cloudflare 重点） ====================
    VIEWS['domain-dns'] = function (el) {
        var P = 'domain-dns/';
        var S = { tab: 'config', data: null, zones: [], zoneId: '', records: [], logs: [], testResult: null };
        function fmt(s) { return s ? String(s).replace('T', ' ').slice(0, 19) : '—'; }
        function req(path, data, cb, err) { api(P + path, data, cb, err); }
        function tabs() {
            var items = [['config', '服务商接入'], ['zones', 'Zone 与记录'], ['bulk', '批量解析'], ['logs', '操作日志']];
            var html = '<ul class="uk-tab uk-margin-bottom" uk-tab>';
            items.forEach(function (t) {
                html += '<li' + (S.tab === t[0] ? ' class="uk-active"' : '') + '><a href="#" data-dns-tab="' + t[0] + '">' + t[1] + '</a></li>';
            });
            return html + '</ul>';
        }
        function bindTabs() {
            document.querySelectorAll('[data-dns-tab]').forEach(function (a) {
                a.onclick = function (e) {
                    e.preventDefault();
                    S.tab = a.getAttribute('data-dns-tab');
                    if (S.tab === 'zones' && !S.zones.length) loadZones(); else render();
                };
            });
        }
        function load() {
            req('overview', null, function (r) {
                S.data = r; S.logs = r.logs || [];
                render();
            }, function (r) {
                el.innerHTML = card('域名解析',
                    '<div class="uk-alert-danger" uk-alert><p>' + esc((r && r.msg) || '加载失败') + '</p></div>' +
                    '<p class="uk-text-small uk-text-muted">请确认已登录主站后台，且「插件管理」中已开启「域名解析」插件。</p>');
            });
        }
        function loadZones(cb) {
            req('zones', null, function (r) { S.zones = r.zones || []; if (cb) cb(); else render(); },
                function (r) { toast((r && r.msg) || '读取 Zone 失败', 'danger'); });
        }
        function loadRecords(zoneId, cb) {
            req('records', { zone_id: zoneId }, function (r) { S.records = r.records || []; if (cb) cb(); else render(); },
                function (r) { toast((r && r.msg) || '读取记录失败', 'danger'); });
        }
        function renderConfig() {
            var cfg = (S.data && S.data.config) || {};
            var cat = cfg.catalog || [];
            var provOpts = cat.map(function (p) {
                return '<option value="' + esc(p.id) + '"' + (cfg.provider === p.id ? ' selected' : '') + '>' +
                    esc(p.name) + (p.ready ? '' : '（预留）') + '</option>';
            }).join('');
            var h = '<div class="uk-card uk-card-default uk-card-body">' +
                '<form class="uk-form-stacked" id="dnsCfgForm"><div class="uk-grid-small" uk-grid>' +
                '<div class="uk-width-1-2@m"><label class="uk-form-label">DNS 服务商</label><select class="uk-select" name="provider">' + provOpts + '</select></div>' +
                '<div class="uk-width-1-3@m"><label class="uk-form-label">Cloudflare 凭证（API Token / Global API Key）</label>' +
                '<input class="uk-input" type="password" name="api_token" placeholder="' + (cfg.cloudflare && cfg.cloudflare.api_token_set ? '已设置，留空保持不变' : 'cfut_/cfat_ 令牌或 cfk_ 全局密钥') + '"></div>' +
                '<div class="uk-width-1-3@m"><label class="uk-form-label">Cloudflare 账户邮箱（仅 cfk_ 全局密钥需填）</label>' +
                '<input class="uk-input" type="email" name="email" value="' + esc((cfg.cloudflare && cfg.cloudflare.email) || '') + '" placeholder="Cloudflare 登录邮箱"></div>' +
                '<div class="uk-width-1-3@m"><label class="uk-form-label">默认解析类型</label><select class="uk-select" name="default_mode">' +
                '<option value="a"' + (cfg.default_mode !== 'cname' ? ' selected' : '') + '>多个 A 记录（多个 IPv4）</option>' +
                '<option value="cname"' + (cfg.default_mode === 'cname' ? ' selected' : '') + '>单个 CNAME 记录</option></select></div>' +
                '</div><div class="uk-grid-small uk-margin-small-top" uk-grid>' +
                '<div class="uk-width-2-3@m" id="dnsModeA"><label class="uk-form-label">默认解析 IPv4（支持多个 A 记录）</label>' +
                '<textarea class="uk-textarea" rows="2" name="default_ips" placeholder="每行一个 IPv4，或用逗号分隔，例如 1.2.3.4 与 5.6.7.8">' +
                esc((cfg.default_ips && cfg.default_ips.length ? cfg.default_ips.join('\n') : (cfg.default_ip || ''))) + '</textarea></div>' +
                '<div class="uk-width-2-3@m" id="dnsModeCname" style="display:none"><label class="uk-form-label">默认解析 CNAME 目标（单个域名）</label>' +
                '<input class="uk-input" name="default_cname" value="' + esc(cfg.default_cname || '') + '" placeholder="例如 cdn.example.com"></div>' +
                '<div class="uk-width-1-6@m"><label class="uk-form-label">默认 TTL（1 为自动）</label>' +
                '<input class="uk-input" type="number" name="default_ttl" value="' + esc(cfg.default_ttl != null ? cfg.default_ttl : 1) + '"></div>' +
                '<div class="uk-width-1-6@m"><label class="uk-form-label">Cloudflare 代理</label><select class="uk-select" name="proxied">' +
                '<option value="0"' + (Number(cfg.proxied) !== 1 ? ' selected' : '') + '>关闭（灰云）</option>' +
                '<option value="1"' + (Number(cfg.proxied) === 1 ? ' selected' : '') + '>开启（橙云）</option></select></div>' +
                '</div><div class="uk-margin-top uk-flex uk-flex-wrap">' +
                '<button class="uk-button uk-button-primary uk-button-small uk-margin-small-right" type="submit">保存配置</button>' +
                '<button class="uk-button uk-button-default uk-button-small" type="button" id="dnsTest">' + icon('bolt') + ' 测试连接</button></div></form></div>';
            h += '<div class="uk-margin-top"><div class="uk-text-small uk-text-bold uk-margin-small-bottom">已就绪服务商</div>' +
                '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small"><thead><tr><th>服务商</th><th>状态</th><th>说明</th></tr></thead><tbody>' +
                cat.map(function (p) {
                    return '<tr><td>' + esc(p.name) + '</td><td>' + label(p.ready, '已就绪', '预留') + '</td><td class="uk-text-small uk-text-muted">' + esc(p.desc) + '</td></tr>';
                }).join('') + '</tbody></table></div></div>';
            if (S.testResult) {
                h += '<div class="uk-alert-' + (S.testResult.ok ? 'success' : 'danger') + ' uk-margin-top" uk-alert><p>' + esc(S.testResult.msg) +
                    (S.testResult.zone_count != null ? '，共 ' + esc(S.testResult.zone_count) + ' 个 Zone' : '') + '</p></div>';
            }
            return h;
        }
        function bindConfig() {
            var f = $('dnsCfgForm');
            function syncMode() {
                var cname = f.default_mode.value === 'cname';
                if ($('dnsModeA')) $('dnsModeA').style.display = cname ? 'none' : '';
                if ($('dnsModeCname')) $('dnsModeCname').style.display = cname ? '' : 'none';
            }
            if (f) {
                f.default_mode.onchange = syncMode;
                syncMode();
                f.onsubmit = function (e) {
                    e.preventDefault();
                    req('config-save', {
                        provider: f.provider.value, api_token: f.api_token.value, email: f.email.value,
                        default_mode: f.default_mode.value,
                        default_ips: f.default_ips.value, default_cname: f.default_cname.value,
                        default_ttl: f.default_ttl.value, proxied: f.proxied.value
                    }, function (r) { toast(r.msg); load(); });
                };
            }
            var t = $('dnsTest');
            if (t) t.onclick = function () {
                t.disabled = true;
                req('test', null, function (r) { S.testResult = r; t.disabled = false; render(); },
                    function (r) { S.testResult = r; t.disabled = false; render(); });
            };
        }
        function renderZones() {
            var h = '<div class="uk-flex uk-flex-wrap uk-flex-middle uk-margin-bottom">' +
                '<select class="uk-select uk-width-auto uk-margin-small-right" id="dnsZoneSel"><option value="">选择 DNS Zone</option>' +
                S.zones.map(function (z) {
                    return '<option value="' + esc(z.id) + '"' + (S.zoneId === z.id ? ' selected' : '') + '>' + esc(z.name) + ' (' + esc(z.status) + ')</option>';
                }).join('') + '</select>' +
                '<button class="uk-button uk-button-default uk-button-small uk-margin-small-right" id="dnsZoneReload">' + icon('refresh') + ' 刷新 Zone</button>' +
                '</div>';
            if (!S.zones.length) {
                h += '<div class="uk-alert-primary" uk-alert><p>还没有读取到 Zone，请先在「服务商接入」填写 API Token 并测试连接。</p></div>';
                return h;
            }
            if (!S.zoneId) return h;
            h += '<div class="uk-card uk-card-default uk-card-body uk-margin-bottom"><form class="uk-form-stacked" id="dnsRecForm">' +
                '<div class="uk-grid-small" uk-grid>' +
                '<div class="uk-width-1-6@m"><label class="uk-form-label">类型</label><select class="uk-select" name="type">' +
                ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS', 'CAA'].map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></div>' +
                '<div class="uk-width-1-3@m"><label class="uk-form-label">主机名（@ 或子域名，也支持完整域名）</label><input class="uk-input" name="name" placeholder="@ 或 www" required></div>' +
                '<div class="uk-width-1-3@m"><label class="uk-form-label">记录值</label><input class="uk-input" name="content" required></div>' +
                '<div class="uk-width-1-6@m"><label class="uk-form-label">TTL</label><input class="uk-input" type="number" name="ttl" value="1"></div>' +
                '</div><div class="uk-margin-top"><button class="uk-button uk-button-primary uk-button-small" type="submit">' + icon('plus') + ' 添加记录</button></div></form></div>';
            if (!S.records.length) {
                h += '<div class="uk-alert-primary" uk-alert><p>该 Zone 暂无 DNS 记录。</p></div>';
            } else {
                h += '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small"><thead><tr>' +
                    '<th>类型</th><th>名称</th><th>内容</th><th>TTL</th><th>代理</th><th>操作</th></tr></thead><tbody>' +
                    S.records.map(function (r) {
                        return '<tr><td>' + esc(r.type) + '</td><td>' + esc(r.name) + '</td><td class="uk-text-break">' + esc(r.content) + '</td>' +
                            '<td>' + esc(r.ttl) + '</td><td>' + label(!!r.proxied, '已代理', '仅 DNS') + '</td>' +
                            '<td><button class="uk-button uk-button-danger uk-button-small" data-dns-del="' + esc(r.id) + '" data-dns-name="' + esc(r.name) + '">删除</button></td></tr>';
                    }).join('') + '</tbody></table></div>';
            }
            return h;
        }
        function bindZones() {
            var sel = $('dnsZoneSel');
            if (sel) sel.onchange = function () {
                S.zoneId = sel.value;
                if (S.zoneId) loadRecords(S.zoneId); else { S.records = []; render(); }
            };
            var rel = $('dnsZoneReload');
            if (rel) rel.onclick = function () { loadZones(); };
            var f = $('dnsRecForm');
            if (f) f.onsubmit = function (e) {
                e.preventDefault();
                req('record-add', {
                    zone_id: S.zoneId, type: f.type.value, name: f.name.value,
                    content: f.content.value, ttl: f.ttl.value, proxied: Number(S.data.config.proxied) === 1 ? 1 : 0
                }, function (r) { toast(r.msg); loadRecords(S.zoneId); });
            };
            document.querySelectorAll('[data-dns-del]').forEach(function (b) {
                b.onclick = function () {
                    var id = b.getAttribute('data-dns-del'), nm = b.getAttribute('data-dns-name');
                    confirmDelete('确认删除 DNS 记录 ' + nm + '？', function () {
                        req('record-delete', { zone_id: S.zoneId, record_id: id, domain: nm }, function (r) {
                            toast(r.msg); loadRecords(S.zoneId);
                        });
                    });
                };
            });
        }
        function renderBulk() {
            var cfg = (S.data && S.data.config) || {};
            return '<div class="uk-card uk-card-default uk-card-body"><form class="uk-form-stacked" id="dnsBulkForm">' +
                '<div class="uk-form-label">批量域名（每行一个，或用逗号分隔）</div>' +
                '<textarea class="uk-textarea" rows="5" name="domains" placeholder="sub1.example.com\nsub2.example.com" required></textarea>' +
                '<div class="uk-grid-small uk-margin-top" uk-grid>' +
                '<div class="uk-width-1-2@m"><label class="uk-form-label">解析目标（A 可多个 IPv4；CNAME 单个域名；留空用默认：' +
                esc(cfg.default_mode === 'cname' ? (cfg.default_cname || '未设置') : ((cfg.default_ips && cfg.default_ips.join(', ')) || cfg.default_ip || '未设置')) + '）</label>' +
                '<input class="uk-input" name="ip" placeholder="留空使用默认解析目标"></div>' +
                '<div class="uk-width-1-2@m"><label class="uk-form-label">Cloudflare 代理</label><select class="uk-select" name="proxied">' +
                '<option value="">跟随默认配置</option><option value="0">关闭（灰云）</option><option value="1">开启（橙云）</option></select></div>' +
                '</div><div class="uk-margin-top"><button class="uk-button uk-button-primary uk-button-small" type="submit">' + icon('bolt') + ' 一键添加解析</button></div></form></div>';
        }
        function bindBulk() {
            var f = $('dnsBulkForm');
            if (f) f.onsubmit = function (e) {
                e.preventDefault();
                var d = { domains: f.domains.value, ip: f.ip.value };
                if (f.proxied.value !== '') d.proxied = f.proxied.value;
                req('auto-resolve', d, function (r) { toast(r.msg); load(); }, function (r) { toast((r && r.msg) || '解析失败', 'danger'); });
            };
        }
        function renderLogs() {
            if (!S.logs.length) return '<div class="uk-alert-primary" uk-alert><p>暂无解析操作日志。</p></div>';
            return '<div class="uk-flex uk-flex-middle uk-margin-bottom"><button class="uk-button uk-button-default uk-button-small" id="dnsLogReload">' + icon('refresh') + ' 刷新日志</button></div>' +
                '<div class="uk-overflow-auto"><table class="uk-table uk-table-divider uk-table-small"><thead><tr>' +
                '<th>时间</th><th>服务商</th><th>动作</th><th>域名</th><th>结果</th><th>详情</th></tr></thead><tbody>' +
                S.logs.map(function (l) {
                    return '<tr><td class="uk-text-small">' + esc(fmt(l.create_time)) + '</td><td>' + esc(l.provider) + '</td>' +
                        '<td>' + esc(l.action) + '</td><td>' + esc(l.domain || '—') + '</td>' +
                        '<td>' + label(Number(l.ok) === 1, '成功', '失败') + '</td>' +
                        '<td class="uk-text-small uk-text-break uk-table-expand">' + esc(l.message) + '</td></tr>';
                }).join('') + '</tbody></table></div>';
        }
        function render() {
            if (!S.data) { el.innerHTML = '<div class="uk-text-center uk-padding-large"><span uk-spinner="ratio: 2"></span></div>'; return; }
            var body = '';
            if (S.tab === 'config') body = renderConfig();
            else if (S.tab === 'zones') body = renderZones();
            else if (S.tab === 'bulk') body = renderBulk();
            else body = renderLogs();
            el.innerHTML = tabs() + body;
            bindTabs();
            if (S.tab === 'config') bindConfig();
            else if (S.tab === 'zones') bindZones();
            else if (S.tab === 'bulk') bindBulk();
            else if ($('dnsLogReload')) $('dnsLogReload').onclick = function () {
                req('logs', null, function (r) { S.logs = r.logs || []; render(); });
            };
            refresh(el);
        }
        load();
    };

    bindNavLinks();
    // 先渲染核心菜单兜底（bootstrap 失败也能看到完整分组），成功后 applyBootstrap 会按插件启用状态重渲染
    renderAllMenus([], []);
    // 再拉 bootstrap（插件菜单 + 后台模板），注入后再渲染视图，保证动态 view 可被识别
    api('bootstrap', null, function (res) {
        try { applyBootstrap(res); } catch (e) { /* 菜单注入失败不影响主流程 */ }
        switchView(viewFromPath(), false);
        silentUpdateCheck();
    }, function () {
        switchView(viewFromPath(), false); // bootstrap 失败也能进后台
        silentUpdateCheck();
    });
})();
