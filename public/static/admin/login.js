(function () {
    'use strict';
    var adminPath = window.__ADMIN_PATH__ || 'admin';
    var needCaptcha = !!window.__NEED_CAPTCHA__;
    var $ = function (id) { return document.getElementById(id); };
    var form = $('loginForm');
    var btn = $('btnLogin');
    var msg = $('loginMsg');
    var captchaField = $('captchaField');
    var captchaImg = $('captchaImg');

    function refreshIcons(root) { if (window.UIkit && UIkit.update) UIkit.update(root || document.body, 'update'); }
    function setMsg(text, ok) {
        msg.hidden = false;
        msg.className = 'uk-alert ' + (ok ? 'uk-alert-success' : 'uk-alert-danger');
        msg.innerHTML = '<p>' + text + '</p>';
        refreshIcons(msg);
    }
    function clearMsg() { msg.hidden = true; msg.innerHTML = ''; }
    function refreshCaptcha() { captchaImg.src = '/api/captcha?t=' + Date.now(); }
    function showCaptcha(show) {
        needCaptcha = show;
        captchaField.hidden = !show;
        if (show) refreshCaptcha();
        refreshIcons(captchaField);
    }
    captchaImg.addEventListener('click', refreshCaptcha);
    if (needCaptcha) showCaptcha(true);

    form.addEventListener('submit', function (e) {
        e.preventDefault();
        clearMsg();
        var username = $('username').value.trim();
        var password = $('password').value;
        if (!username) { setMsg('请输入管理员账号', false); $('username').focus(); return; }
        if (!password) { setMsg('请输入登录密码', false); $('password').focus(); return; }
        if (needCaptcha && !$('captcha').value.trim()) { setMsg('请输入人机验证结果', false); $('captcha').focus(); return; }

        var body = new URLSearchParams();
        body.append('username', username);
        body.append('password', password);
        if (needCaptcha) body.append('captcha', $('captcha').value.trim());

        btn.disabled = true;
        btn.textContent = '登录中…';
        fetch('/' + adminPath + '/loginPost', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString()
        })
            .then(function (r) { return r.json(); })
            .then(function (res) {
                if (res.ok) {
                    setMsg(res.msg || '登录成功', true);
                    window.location.href = res.url || ('/' + adminPath);
                } else {
                    setMsg(res.msg || '登录失败', false);
                    if (res.captcha || res.needCaptcha) { showCaptcha(true); $('captcha').value = ''; }
                    btn.disabled = false;
                    btn.textContent = '登 录';
                }
            })
            .catch(function (err) {
                setMsg('请求失败：' + err.message, false);
                btn.disabled = false;
                btn.textContent = '登 录';
            });
    });
    var forgotLink = $('forgotLink');
    if (forgotLink && window.UIkit) {
        forgotLink.addEventListener('click', function (e) {
            e.preventDefault();
            UIkit.modal($('forgotModal')).show();
        });
    }
    refreshIcons();
})();
