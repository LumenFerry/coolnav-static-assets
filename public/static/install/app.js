(function () {
    'use strict';

    var env = window.__ENV__ || { ok: false, items: [] };
    var step = 1;
    var envOk = !!env.ok;

    
    var dbState = {
        driver: 'sqlite',
        tested: false,
        testedFor: null,
        signature: ''
    };

    var $ = function (id) { return document.getElementById(id); };
    var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
    var esc = function (s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    };
    function icon(name) { return '<span class="uk-icon" uk-icon="icon: ' + name + '"></span>'; }
    function refreshIcons(root) {
        if (window.UIkit && UIkit.icon) { UIkit.update(root || document.body, 'update'); }
    }
    function post(url, data) {
        var body = new URLSearchParams();
        Object.keys(data).forEach(function (k) {
            var v = data[k];
            if (v && typeof v === 'object') {
                // 扁平化：db.driver -> db_driver，规避 PHP 内置服务器对嵌套表单的解析问题
                Object.keys(v).forEach(function (sk) { body.append(k + '_' + sk, v[sk]); });
            } else {
                body.append(k, v == null ? '' : v);
            }
        });
        return fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString()
        }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        });
    }
    function busy(btn, on, text) {
        if (on) {
            btn.dataset.label = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = icon('loader') + ' ' + (text || '处理中…');
        } else {
            btn.disabled = false;
            if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
        }
        refreshIcons(btn);
    }

    /* ---------- 环境检测 ---------- */
    var rewriteOk = false; // 伪静态探测结果，强校验门槛

    function envRow(name, require, current, ok, required) {
        var isRequired = required !== false;
        var labelClass = ok ? 'uk-label-success' : (isRequired ? 'uk-label-danger' : 'uk-label-warning');
        var labelText = ok ? '正常' : (isRequired ? '异常' : '建议');
        var el = document.createElement('tr');
        el.innerHTML =
            '<td>' + esc(name) + '</td>' +
            '<td>' + esc(require) + '</td>' +
            '<td>' + esc(current) + '</td>' +
            '<td class="uk-text-right"><span class="uk-label ' + labelClass + '">' + labelText + '</span></td>';
        return el;
    }
    var hasPdoAdvice = false;
    function refreshEnvTip() {
        var tip = $('envTip');
        tip.hidden = false;
        var allOk = envOk && rewriteOk;
        var advice = hasPdoAdvice
            ? ' 建议开启 PDO 驱动扩展（pdo_sqlite / pdo_mysql）以优先使用 PDO 驱动，非强制，可继续安装。'
            : '';
        tip.className = 'panel-alert ' + (allOk ? (hasPdoAdvice ? 'warn' : 'ok') : 'fail');
        var msg = allOk
            ? (advice ? '必需环境项已通过，点击「下一步」继续。' + advice : '全部环境项检测通过，点击「下一步」继续。')
            : (!rewriteOk
                ? '伪静态未生效：请配置 Web 服务器将请求重写到 public/index.php（隐藏 index.php），否则安装无法继续。'
                : '部分必需环境项未通过，请先修复后刷新页面重试。');
        tip.innerHTML = icon(allOk && !hasPdoAdvice ? 'check-circle' : 'warning') + '<span>' + msg + '</span>';
        refreshIcons(tip);
    }
    function renderEnv(data) {
        var grid = $('envGrid');
        grid.innerHTML = '';
        hasPdoAdvice = false;
        data.items.forEach(function (it) {
            var required = it.required !== false;
            if (!required && !it.ok) hasPdoAdvice = true;
            grid.appendChild(envRow(it.name, it.require, it.current, it.ok, required));
        });
        // 伪静态占位行，异步填充
        var rwRow = envRow('URL 伪静态', '已生效（隐藏 index.php）', '检测中…', false, true);
        rwRow.id = 'envRewriteRow';
        grid.appendChild(rwRow);
        refreshEnvTip();
        refreshIcons(grid);
        probeRewrite(rwRow);
    }

    function probeRewrite(row) {
        fetch('/install/checkRewrite', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
            .then(function (r) {
                var ct = r.headers.get('content-type') || '';
                if (!r.ok || ct.indexOf('json') === -1) throw new Error('non-json');
                return r.json();
            })
            .then(function (res) {
                rewriteOk = !!(res && res.ok && res.rewrite !== false);
                var cur = rewriteOk ? '已生效' : '未生效';
                var newRow = envRow('URL 伪静态', '已生效（隐藏 index.php）', cur, rewriteOk);
                row.parentNode.replaceChild(newRow, row);
                refreshIcons(newRow);
                refreshEnvTip();
            })
            .catch(function () {
                rewriteOk = false;
                var newRow = envRow('URL 伪静态', '已生效（隐藏 index.php）', '未生效', false);
                row.parentNode.replaceChild(newRow, row);
                refreshIcons(newRow);
                refreshEnvTip();
            });
    }
    renderEnv(env);

    /* ---------- PDO 驱动优先选择（建议开启，不强制） ---------- */
    var pdoDrivers = env.pdo_drivers || [];
    function driverReady(driver) { return pdoDrivers.indexOf(driver) !== -1; }
    function applyPdoHints() {
        var sqliteHint = $('dbChoiceSqliteHint');
        var mysqlHint = $('dbChoiceMysqlHint');
        if (sqliteHint) sqliteHint.textContent = driverReady('sqlite')
            ? '轻量零配置，PDO 驱动可用，推荐'
            : '建议开启 pdo_sqlite 扩展（非强制）';
        if (mysqlHint) mysqlHint.textContent = driverReady('mysql')
            ? 'PDO 驱动可用，适合生产环境'
            : '建议开启 pdo_mysql 扩展（非强制）';
    }
    var preferredDriver = env.preferred_driver || (driverReady('sqlite') ? 'sqlite' : (driverReady('mysql') ? 'mysql' : 'sqlite'));

    /* ---------- 步骤切换 ---------- */
    function showStep(n) {
        step = n;
        $$('.step-panel').forEach(function (p) { p.hidden = Number(p.getAttribute('data-panel')) !== n; });
        $$('.astep').forEach(function (a) {
            var s = Number(a.getAttribute('data-step'));
            a.classList.toggle('active', s === n);
            a.classList.toggle('done', s < n);
        });
        $('btnPrev').hidden = n === 1 || n === 4;
        $('btnNext').hidden = n >= 3;
        $('btnInstall').hidden = n !== 3;
        $('footStep').textContent = n === 4 ? '安装完成' : ('第 ' + n + ' 步 / 共 4 步');
        var panel = qs('[data-panel="' + n + '"]');
        if (panel) {
            panel.style.animation = 'none';
            void panel.offsetWidth;
            panel.style.animation = '';
        }
    }
    function qs(sel) { return document.querySelector(sel); }

    $('btnNext').addEventListener('click', function () {
        if (step === 1) {
            if (!envOk || !rewriteOk) {
                var tip = $('envTip');
                tip.hidden = false;
                tip.className = 'panel-alert fail';
                tip.innerHTML = icon('warning') + '<span>' +
                    (!rewriteOk ? '伪静态未生效，请先配置 Web 服务器重写规则（隐藏 index.php）后再继续。' : '环境未全部通过，无法继续安装。') +
                    '</span>';
                refreshIcons(tip);
                return;
            }
        }
        // 步骤2：必须完成当前驱动的配置且测试连接通过，才能继续
        if (step === 2) {
            if (!validateDbConfig()) return;
            if (!dbState.tested || dbState.testedFor !== dbState.driver || dbState.signature !== dbSignature()) {
                setResult('dbResult', '请先点击「测试连接」并确认通过，才能进入下一步', 'fail');
                return;
            }
        }
        if (step < 3) showStep(step + 1);
    });
    $('btnPrev').addEventListener('click', function () { if (step > 1) showStep(step - 1); });

    /* ---------- 数据库配置 ---------- */
    var DB_INPUTS = ['db_file', 'db_host', 'db_port', 'db_name', 'db_charset', 'db_user', 'db_pass'];

    // 当前驱动唯一真源
    function currentDriver() { return dbState.driver; }

    // 切换驱动：更新状态 + 切换表单 + 使测试结果失效
    function selectDriver(driver) {
        dbState.driver = driver;
        $$('.db-choice').forEach(function (c) {
            c.classList.toggle('active', c.getAttribute('data-driver') === driver);
        });
        $('cfg-sqlite').hidden = driver !== 'sqlite';
        $('cfg-mysql').hidden = driver !== 'mysql';
        applyPdoHints();
        invalidateDbTest();
        if (typeof driverReady === 'function' && !driverReady(driver)) {
            setResult('dbResult', '建议开启 ' + (driver === 'sqlite' ? 'pdo_sqlite' : 'pdo_mysql') +
                ' 扩展以优先使用 PDO 驱动（非强制，测试连接时会给出具体结果）', 'warn');
        }
    }
    $$('.db-choice').forEach(function (c) {
        c.addEventListener('click', function () { selectDriver(c.getAttribute('data-driver')); });
    });

    // 配置签名：任一字段变化都会改变签名，用于判定测试是否已过期
    function collectDb() {
        var driver = currentDriver();
        var db = { driver: driver };
        if (driver === 'sqlite') {
            db.file = $('db_file').value.trim();
        } else {
            db.host = $('db_host').value.trim();
            db.port = $('db_port').value.trim();
            db.name = $('db_name').value.trim();
            db.charset = $('db_charset').value.trim() || 'utf8mb4';
            db.user = $('db_user').value.trim();
            db.pass = $('db_pass').value;
        }
        return db;
    }
    function dbSignature() {
        return JSON.stringify(collectDb());
    }
    function invalidateDbTest() {
        dbState.tested = false;
        dbState.testedFor = null;
        dbState.signature = '';
        setResult('dbResult', '', '');
    }
    DB_INPUTS.forEach(function (id) {
        var el = $(id);
        if (el) {
            el.addEventListener('input', invalidateDbTest);
            el.addEventListener('change', invalidateDbTest);
        }
    });

    /* ---------- 管理后台路径 ---------- */
    var ADMIN_RESERVED = ['admin', 'index', 'install', 'static', 'api', 'runtime', 'config', 'database', 'vendor', 'app', 'public', 'uploads'];
    function normalizeAdminPath(v) {
        return String(v || '').trim().replace(/^\/+|\/+$/g, '');
    }
    function validateAdminPath(v) {
        var p = normalizeAdminPath(v);
        if (!p) return '请填写管理后台路径';
        if (!/^[A-Za-z0-9_-]+$/.test(p)) return '后台路径仅支持字母、数字、下划线、中划线';
        if (p.length > 32) return '后台路径不能超过 32 个字符';
        if (ADMIN_RESERVED.indexOf(p.toLowerCase()) !== -1) return '该路径为系统保留字，请更换';
        return '';
    }
    (function initAdminPath() {
        var input = $('admin_path');
        if (!input) return;
        var preview = $('adminPathPreview');
        input.addEventListener('input', function () {
            if (preview) preview.textContent = normalizeAdminPath(input.value) || 'admin';
        });
    })();

    // 配置完整性校验（按当前驱动分别校验）
    function validateDbConfig() {
        var db = collectDb();
        if (db.driver === 'mysql') {
            if (!db.host) { setResult('dbResult', '请填写数据库主机地址', 'fail'); return false; }
            if (!db.port || !/^\d+$/.test(db.port)) { setResult('dbResult', '请填写正确的数据库端口', 'fail'); return false; }
            if (!db.name) { setResult('dbResult', '请填写数据库名', 'fail'); return false; }
            if (!db.user) { setResult('dbResult', '请填写数据库用户名', 'fail'); return false; }
        }
        // SQLite 允许空路径（使用默认）
        return true;
    }

    function setResult(id, msg, type) {
        var el = $(id);
        el.textContent = msg;
        el.className = 'inline-result' + (type ? ' ' + type : '');
    }

    $('btnTestDb').addEventListener('click', function () {
        var btn = this;
        if (!validateDbConfig()) return;
        var driver = currentDriver();
        var signature = dbSignature();
        setResult('dbResult', '正在测试连接…', '');
        busy(btn, true, '测试中…');
        post('/install/testDb', { db: collectDb() })
            .then(function (res) {
                setResult('dbResult', res.msg, res.ok ? 'ok' : 'fail');
                if (res.ok) {
                    // 只有测试时的驱动/配置与当前一致，才记为已通过
                    if (currentDriver() === driver && dbSignature() === signature) {
                        dbState.tested = true;
                        dbState.testedFor = driver;
                        dbState.signature = signature;
                    }
                } else {
                    invalidateDbTest();
                }
            })
            .catch(function (e) { setResult('dbResult', '请求失败：' + e.message, 'fail'); invalidateDbTest(); })
            .finally(function () { busy(btn, false); });
    });

    /* ---------- 执行安装 ---------- */
    $('btnInstall').addEventListener('click', function () {
        var btn = this;
        // 安装前再次确认数据库已测试通过且配置未变更
        if (!dbState.tested || dbState.testedFor !== dbState.driver || dbState.signature !== dbSignature()) {
            showStep(2);
            setResult('dbResult', '数据库配置已变更或未测试，请重新测试连接', 'fail');
            return;
        }
        var name = $('site_name').value.trim();
        var adminPath = normalizeAdminPath($('admin_path').value);
        var user = $('admin_user').value.trim();
        var pass = $('admin_pass').value;
        var pass2 = $('admin_pass2').value;
        var card = ($('license_card') ? $('license_card').value.trim() : '').toUpperCase().replace(/[\s-]+/g, '');

        setResult('siteResult', '', '');
        if (!name) { return setResult('siteResult', '请填写站点名称', 'fail'); }
        var pathErr = validateAdminPath(adminPath);
        if (pathErr) { return setResult('siteResult', pathErr, 'fail'); }
        if (!user) { return setResult('siteResult', '请填写管理员账号', 'fail'); }
        if (pass.length < 6) { return setResult('siteResult', '管理员密码至少 6 位', 'fail'); }
        if (pass !== pass2) { return setResult('siteResult', '两次输入的密码不一致', 'fail'); }
        if (!/^KK[A-Z2-9]{16}$/.test(card)) { return setResult('siteResult', '请填写正确的程序授权卡密', 'fail'); }

        setResult('siteResult', '正在验证授权并安装，请稍候…', '');
        busy(btn, true, '安装中…');

        post('/install/doInstall', {
            db: collectDb(),
            site: {
                name: name,
                admin_path: adminPath,
                admin_user: user,
                admin_nick: $('admin_nick').value.trim() || '管理员',
                admin_pass: pass
            },
            license_card: card
        })
            .then(function (res) {
                if (!res.ok) { return setResult('siteResult', res.msg, 'fail'); }
                $('sumSite').textContent = name;
                $('sumAdminPath').textContent = '/' + adminPath;
                $('sumAdmin').textContent = user;
                $('sumDb').textContent = currentDriver() === 'sqlite' ? 'SQLite' : 'MySQL';
                if ($('sumLicense')) $('sumLicense').textContent = (res.license && res.license.bind_domain) || installDomain();
                $('doneMsg').textContent = res.msg || '酷客导航已成功安装，现在可以开始使用了。';
                var doneAdmin = $('doneAdminBtn');
                if (doneAdmin) doneAdmin.href = '/' + (normalizeAdminPath($('admin_path').value) || 'admin');
                showStep(4);
            })
            .catch(function (e) { setResult('siteResult', '请求失败：' + e.message, 'fail'); })
            .finally(function () { busy(btn, false); });
    });

    function installDomain() {
        return (location.hostname || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    }
    if ($('installDomain')) $('installDomain').textContent = installDomain();

    refreshIcons();
    selectDriver(preferredDriver);
    showStep(1);
})();
