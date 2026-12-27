(() => {
    'use strict';
    if (window.__NG_MEMBER_AUTH__)
        return;
    window.__NG_MEMBER_AUTH__ = true;
    const API = (window.__NAV_CONFIG__ && window.__NAV_CONFIG__.API_BASE_URL) || '/api';
    const TOKEN_KEY = 'ng_member_token';
    const PROFILE_KEY = 'ng_member_profile';
    const INVITE_CODE_RE = /^(?:[A-Z0-9_-]{8}|[a-f0-9]{16})$/;
    const CHINESE_NICKNAME_RE = /^\p{Script=Han}{1,20}$/u;
    const NICKNAME_NUMBER_RE = /[\p{N}零〇一二三四五六七八九十百千万亿兆壹壱弌贰貳貮弍弐叁參叄叅参弎亖肆伍陆陸柒桼漆捌玖拾什佰仟阡萬億两兩俩倆幺廿卄廾卅丗卌皕洞拐勾]/u;
    const CHINESE_NICKNAME_ERROR = '昵称只能使用 1–20 个中文汉字，不能包含字母、数字、空格或符号；中文数字、财务大写及数字变体也不可使用';
    let overlay = null;
    let pendingResolve = null;
    let profilePromise = null;
    let identityPromise = null;
    let authTrigger = null;
    let previousOverflow = '';
    let loginNotice = '';
    const captchaRefreshers = Object.create(null);
    const captchaStates = Object.create(null);
    function api(path, options = {}) {
        const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
        const authorization = String(headers.Authorization || headers.authorization || '');
        const authToken = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
        return fetch(API + path, {
            ...options,
            headers,
        }).then(async (response) => {
            let payload = null;
            try {
                payload = await response.json();
            }
            catch { }
            if (!response.ok) {
                if (response.status === 401 && authToken)
                    expireSession(authToken);
                const error = new Error((payload && payload.message) || '请求失败，请稍后重试');
                error.status = response.status;
                throw error;
            }
            if (path === '/member/captcha' && payload && Number.isSafeInteger(payload.expiresAt)) {
                const serverTime = Date.parse(response.headers.get('Date') || '');
                payload.captchaLifetimeMs = Number.isFinite(serverTime)
                    ? Math.max(0, Math.min(120000, payload.expiresAt - serverTime)) : 120000;
            }
            return payload;
        });
    }
    function getToken() { try {
        return localStorage.getItem(TOKEN_KEY) || '';
    }
    catch {
        return '';
    } }
    function setSession(payload) {
        loginNotice = '';
        try {
            if (payload && payload.accessToken) {
                localStorage.setItem(TOKEN_KEY, payload.accessToken);
                localStorage.setItem(PROFILE_KEY, JSON.stringify(payload.member || {}));
            }
            else {
                localStorage.removeItem(TOKEN_KEY);
                localStorage.removeItem(PROFILE_KEY);
            }
        }
        catch { }
        profilePromise = null;
        window.NGAuthTransport?.watch('member', getToken(), API + '/member/session-events');
        window.dispatchEvent(new CustomEvent('ng-member-change', { detail: payload ? payload.member : null }));
    }
    function expireSession(token) {
        if (!token || token !== getToken())
            return false;
        setSession(null);
        queueMicrotask(() => { void refreshEntry(); });
        return true;
    }
    function cachedProfile() {
        try {
            return JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
        }
        catch {
            return null;
        }
    }
    window.addEventListener('ng-session-revoked', event => {
        if (!expireSession(event.detail?.token))
            return;
        loginNotice = event.detail?.message || '登录已失效，请重新登录。';
        if (overlay && !overlay.classList.contains('hidden'))
            openAuth('login');
    });
    window.addEventListener('storage', event => {
        if (event.key !== TOKEN_KEY)
            return;
        profilePromise = null;
        window.NGAuthTransport?.watch('member', getToken(), API + '/member/session-events');
        void refreshEntry();
    });
    window.NGAuthTransport?.watch('member', getToken(), API + '/member/session-events');
    function ensureIdentityRenderer() {
        if (window.NGIdentity?.frameHtml)
            return Promise.resolve(window.NGIdentity);
        if (!document.querySelector('link[href^="/css/member-identity.css"]')) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = '/css/member-identity.css?v=identity-layer-contract-h622c68bcb860';
            document.head.appendChild(link);
        }
        if (identityPromise)
            return identityPromise;
        identityPromise = new Promise((resolve, reject) => {
            let script = document.querySelector('script[src^="/js/member-identity.js"]');
            const timer = window.setTimeout(() => reject(new Error('会员身份组件加载超时')), 12000);
            const done = () => {
                window.clearTimeout(timer);
                if (window.NGIdentity?.frameHtml)
                    resolve(window.NGIdentity);
                else
                    reject(new Error('会员身份组件不可用'));
            };
            const failed = () => {
                window.clearTimeout(timer);
                reject(new Error('会员身份组件加载失败'));
            };
            if (script) {
                script.addEventListener('load', done, { once: true });
                script.addEventListener('error', failed, { once: true });
                queueMicrotask(() => { if (window.NGIdentity?.frameHtml)
                    done(); });
                return;
            }
            script = document.createElement('script');
            script.src = '/js/member-identity.js?v=vtlazy-20261222-r1';
            script.addEventListener('load', done, { once: true });
            script.addEventListener('error', failed, { once: true });
            document.head.appendChild(script);
        }).then((renderer) => {
            renderCachedEntries();
            return renderer;
        }).catch((error) => {
            identityPromise = null;
            throw error;
        });
        return identityPromise;
    }
    async function fetchProfile() {
        if (profilePromise)
            return profilePromise;
        const pending = (async () => {
            const token = getToken();
            if (!token)
                return null;
            try {
                const member = await api('/member/me', { headers: { Authorization: 'Bearer ' + token } });
                try {
                    localStorage.setItem(PROFILE_KEY, JSON.stringify(member));
                }
                catch { }
                return member;
            }
            catch (error) {
                if (error?.status === 401)
                    expireSession(token);
                return cachedProfile();
            }
        })();
        profilePromise = pending;
        try {
            return await pending;
        }
        finally {
            if (profilePromise === pending)
                profilePromise = null;
        }
    }
    async function syncProfile() {
        profilePromise = null;
        const member = await fetchProfile();
        window.dispatchEvent(new CustomEvent('ng-member-change', { detail: member }));
        return member;
    }
    function validChineseNickname(value) {
        const normalized = String(value ?? '').trim().normalize('NFKC');
        return Array.from(normalized).length <= 20 && CHINESE_NICKNAME_RE.test(normalized) && !NICKNAME_NUMBER_RE.test(normalized);
    }
    function buildOverlay() {
        if (overlay)
            return overlay;
        overlay = document.createElement('div');
        overlay.className = 'ng-auth-overlay hidden';
        overlay.innerHTML = `
      <div class="ng-auth-card" role="dialog" aria-modal="true" aria-label="会员登录">
        <button type="button" class="ng-auth-close" aria-label="关闭"></button>
        <h2 class="ng-auth-title">会员中心</h2>
        <p class="ng-auth-sub">登录后可查看个人消息、参与互动和管理账号</p>
        <div class="ng-auth-tabs" role="tablist">
          <button type="button" class="ng-auth-tab active" data-ng-auth-tab="login">登录</button>
          <button type="button" class="ng-auth-tab" data-ng-auth-tab="register">注册</button>
        </div>
        <div class="ng-auth-pane active" data-ng-auth-pane="login">
          <label class="ng-auth-field"><span>账号</span><input id="ngAuthLoginName" maxlength="20" placeholder="5–20 位字母、数字或下划线" autocomplete="username"></label>
          <label class="ng-auth-field"><span>密码</span><input id="ngAuthLoginPass" type="password" maxlength="72" placeholder="8–72 位，含字母和数字" autocomplete="current-password"></label>
          <div class="ng-auth-captcha">
            <label class="ng-auth-field"><span>验证码：<b id="ngAuthLoginQuestion" role="button" tabindex="0" aria-label="刷新图形验证码">点击刷新</b></span><input id="ngAuthLoginCaptcha" inputmode="text" autocomplete="off" autocapitalize="characters" maxlength="6" placeholder="图中 6 位字符"></label>
            <button type="button" id="ngAuthLoginRefresh" style="margin-top:17px">刷新</button>
          </div>
          <div class="ng-auth-success" id="ngAuthLoginSuccess" role="status"></div>
          <div class="ng-auth-error" id="ngAuthLoginError" role="alert"></div>
          <button type="button" class="ng-auth-submit" id="ngAuthLoginSubmit">登录</button>
          <button type="button" class="ng-auth-recover-link" id="ngAuthRecoverLink">忘记密码</button>
        </div>
        <div class="ng-auth-pane" data-ng-auth-pane="register">
          <label class="ng-auth-field"><span>账号（登录名）</span><input id="ngAuthRegName" maxlength="20" placeholder="字母开头，5–20 位字母、数字或下划线" autocomplete="username"></label>
          <label class="ng-auth-field"><span>昵称（仅限 1–20 个中文汉字），不可含中文数字或数字变体</span><input id="ngAuthRegNick" maxlength="20" inputmode="text" autocomplete="nickname" placeholder="例如：南宫嘉雨"></label>
          <label class="ng-auth-field"><span>密码</span><input id="ngAuthRegPass" type="password" maxlength="72" placeholder="8–72 位，含字母和数字" autocomplete="new-password"></label>
          <label class="ng-auth-field"><span>确认密码</span><input id="ngAuthRegConfirm" type="password" maxlength="72" placeholder="再次输入密码" autocomplete="new-password"></label>
          <details class="ng-auth-optional"><summary>设置密保（可选）</summary><div class="ng-auth-field"><span>找回密码时使用</span>
            <div class="ng-auth-options" id="ngAuthRegSecurityQuestion" role="radiogroup" aria-label="密保问题">
              <button type="button" class="ng-auth-option is-selected" data-value="">暂不设置</button>
              <button type="button" class="ng-auth-option" data-value="你童年居住的城市是？">你童年居住的城市是？</button>
              <button type="button" class="ng-auth-option" data-value="你第一所学校的名称是？">你第一所学校的名称是？</button>
              <button type="button" class="ng-auth-option" data-value="你最喜欢的食物是？">你最喜欢的食物是？</button>
              <button type="button" class="ng-auth-option" data-value="你第一份工作的城市是？">你第一份工作的城市是？</button>
            </div>
          </div>
          <label class="ng-auth-field" id="ngAuthRegAnswerWrap" style="display:none"><span>密保答案</span><input id="ngAuthRegAnswer" maxlength="40" placeholder="1–40 个字符"></label></details>
          <div class="ng-auth-captcha">
            <label class="ng-auth-field"><span>验证码：<b id="ngAuthRegQuestion" role="button" tabindex="0" aria-label="刷新图形验证码">点击刷新</b></span><input id="ngAuthRegCaptcha" inputmode="text" autocomplete="off" autocapitalize="characters" maxlength="6" placeholder="图中 6 位字符"></label>
            <button type="button" id="ngAuthRegRefresh" style="margin-top:17px">刷新</button>
          </div>
          <div class="ng-auth-error" id="ngAuthRegError" role="alert"></div>
          <button type="button" class="ng-auth-submit" id="ngAuthRegSubmit">注册</button>
        </div>
        <div class="ng-auth-pane" data-ng-auth-pane="security">
          <div id="ngAuthSecurityGuest" style="display:none">
            <p class="ng-auth-hint">登录后可在此修改密码与密保问题。</p>
            <button type="button" class="ng-auth-submit" id="ngAuthSecurityLogin">去登录</button>
          </div>
          <div id="ngAuthSecurityForm" style="display:none">
            <label class="ng-auth-field"><span>当前密码</span><input id="ngAuthSecCurrent" type="password" maxlength="72" autocomplete="current-password"></label>
            <label class="ng-auth-field"><span>新密码</span><input id="ngAuthSecNew" type="password" maxlength="72" placeholder="8–72 位，含字母和数字，不改可留空" autocomplete="new-password"></label>
            <label class="ng-auth-field"><span>确认新密码</span><input id="ngAuthSecConfirm" type="password" maxlength="72" autocomplete="new-password"></label>
            <details class="ng-auth-optional"><summary>修改密保（可选）</summary><div class="ng-auth-field"><span>不修改则保持当前设置</span>
              <div class="ng-auth-options" id="ngAuthSecQuestion" role="radiogroup" aria-label="密保问题">
                <button type="button" class="ng-auth-option is-selected" data-value="">保持当前密保不变</button>
                <button type="button" class="ng-auth-option" data-value="你童年居住的城市是？">你童年居住的城市是？</button>
                <button type="button" class="ng-auth-option" data-value="你第一所学校的名称是？">你第一所学校的名称是？</button>
                <button type="button" class="ng-auth-option" data-value="你最喜欢的食物是？">你最喜欢的食物是？</button>
                <button type="button" class="ng-auth-option" data-value="你第一份工作的城市是？">你第一份工作的城市是？</button>
              </div>
            </div>
            <label class="ng-auth-field" id="ngAuthSecAnswerWrap" style="display:none"><span>密保答案</span><input id="ngAuthSecAnswer" maxlength="40" placeholder="1–40 个字符"></label></details>
            <div class="ng-auth-error" id="ngAuthSecError" role="alert"></div>
            <div class="ng-auth-success" id="ngAuthSecSuccess" role="status"></div>
            <button type="button" class="ng-auth-submit" id="ngAuthSecSubmit">保存修改</button>
          </div>
        </div>
        <div class="ng-auth-pane" data-ng-auth-pane="recover">
          <div id="ngAuthRecoverStep1">
            <label class="ng-auth-field"><span>账号</span><input id="ngAuthRecoverName" maxlength="20" placeholder="需要找回的账号"></label>
            <div class="ng-auth-captcha">
              <label class="ng-auth-field"><span>验证码：<b id="ngAuthRecoverQuestion" role="button" tabindex="0" aria-label="刷新图形验证码">点击刷新</b></span><input id="ngAuthRecoverCaptcha" inputmode="text" autocomplete="off" autocapitalize="characters" maxlength="6" placeholder="图中 6 位字符"></label>
              <button type="button" id="ngAuthRecoverRefresh" style="margin-top:17px">刷新</button>
            </div>
            <div class="ng-auth-error" id="ngAuthRecoverError" role="alert"></div>
            <button type="button" class="ng-auth-submit" id="ngAuthRecoverNext">下一步</button>
          </div>
          <div id="ngAuthRecoverStep2" style="display:none">
            <div class="ng-auth-recover-question" id="ngAuthRecoverQuestionText"></div>
            <label class="ng-auth-field"><span>密保答案</span><input id="ngAuthRecoverAnswer" maxlength="40" placeholder="回答注册时设置的密保问题"></label>
            <label class="ng-auth-field"><span>新密码</span><input id="ngAuthRecoverNewPass" type="password" maxlength="72" placeholder="8–72 位，含字母和数字"></label>
            <label class="ng-auth-field"><span>确认新密码</span><input id="ngAuthRecoverConfirm" type="password" maxlength="72" placeholder="再次输入新密码"></label>
            <div class="ng-auth-error" id="ngAuthRecoverError2" role="alert"></div>
            <div class="ng-auth-success" id="ngAuthRecoverSuccess" role="status"></div>
            <button type="button" class="ng-auth-submit" id="ngAuthRecoverReset">重置密码</button>
          </div>
        </div>
      </div>
    `;
        document.body.appendChild(overlay);
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay)
                closeAuth();
        });
        overlay.querySelector('.ng-auth-close').addEventListener('click', closeAuth);
        overlay.querySelectorAll('[data-ng-auth-tab]').forEach((tab) => {
            tab.setAttribute('role', 'tab');
            tab.id = 'ng-auth-tab-' + tab.dataset.ngAuthTab;
            tab.setAttribute('aria-controls', 'ng-auth-pane-' + tab.dataset.ngAuthTab);
            tab.addEventListener('click', () => switchTab(tab.dataset.ngAuthTab));
            tab.addEventListener('keydown', event => {
                const tabs = [...overlay.querySelectorAll('[data-ng-auth-tab]')];
                const index = tabs.indexOf(tab);
                const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : -1;
                if (next < 0)
                    return;
                event.preventDefault();
                tabs[next].focus();
                tabs[next].click();
            });
        });
        overlay.querySelectorAll('[data-ng-auth-pane]').forEach(pane => {
            pane.id = 'ng-auth-pane-' + pane.dataset.ngAuthPane;
            pane.setAttribute('role', 'tabpanel');
            const tab = overlay.querySelector('[data-ng-auth-tab="' + pane.dataset.ngAuthPane + '"]');
            if (tab)
                pane.setAttribute('aria-labelledby', tab.id);
            else
                pane.setAttribute('aria-label', pane.dataset.ngAuthPane === 'recover' ? '忘记密码' : '账户安全设置');
        });
        document.addEventListener('keydown', event => {
            if (overlay.classList.contains('hidden') || event.isComposing || event.keyCode === 229)
                return;
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closeAuth();
                return;
            }
            if (event.key !== 'Tab')
                return;
            const items = [...overlay.querySelectorAll('button, input, select, a[href], summary, [tabindex]')]
                .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length);
            const first = items[0], last = items[items.length - 1], active = document.activeElement;
            if (!items.includes(active) || active === (event.shiftKey ? first : last)) {
                event.preventDefault();
                (event.shiftKey ? last : first)?.focus();
            }
        }, true);
        overlay.addEventListener('keydown', event => {
            if (event.key === 'Enter' && !event.defaultPrevented && !event.repeat && !event.isComposing && event.keyCode !== 229
                && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.target.matches('input')) {
                const pane = event.target.closest('.ng-auth-pane.active');
                const submit = pane && [...pane.querySelectorAll('.ng-auth-submit:not(:disabled)')].find(node => node.getClientRects().length);
                if (submit) {
                    event.preventDefault();
                    submit.click();
                }
            }
        });
        bindOptionGroup('ngAuthRegSecurityQuestion', 'ngAuthRegAnswerWrap');
        bindCaptcha('Login');
        bindCaptcha('Reg');
        bindCaptcha('Recover');
        overlay.querySelector('#ngAuthLoginSubmit').addEventListener('click', submitLogin);
        overlay.querySelector('#ngAuthRecoverLink').addEventListener('click', () => switchTab('recover'));
        overlay.querySelector('#ngAuthRegSubmit').addEventListener('click', submitRegister);
        overlay.querySelector('#ngAuthRecoverNext').addEventListener('click', recoverNext);
        overlay.querySelector('#ngAuthRecoverReset').addEventListener('click', recoverReset);
        overlay.querySelector('#ngAuthSecurityLogin').addEventListener('click', () => switchTab('login'));
        bindOptionGroup('ngAuthSecQuestion', 'ngAuthSecAnswerWrap');
        overlay.querySelector('#ngAuthSecSubmit').addEventListener('click', submitSecurity);
        return overlay;
    }
    function switchTab(name) {
        const focusedPane = overlay.contains(document.activeElement) ? document.activeElement.closest('[data-ng-auth-pane]') : null;
        overlay.querySelector('.ng-auth-card').dataset.ngAuthMode = name;
        overlay.querySelectorAll('[data-ng-auth-tab]').forEach((tab) => {
            tab.classList.toggle('active', tab.dataset.ngAuthTab === name);
            tab.setAttribute('aria-selected', String(tab.dataset.ngAuthTab === name));
            tab.tabIndex = tab.dataset.ngAuthTab === name ? 0 : -1;
        });
        overlay.querySelectorAll('[data-ng-auth-pane]').forEach((pane) => pane.classList.toggle('active', pane.dataset.ngAuthPane === name));
        if (name === 'recover')
            overlay.querySelector('#ngAuthRecoverStep1').style.display = 'block', overlay.querySelector('#ngAuthRecoverStep2').style.display = 'none';
        if (name === 'security') {
            const loggedIn = Boolean(getToken());
            overlay.querySelector('#ngAuthSecurityGuest').style.display = loggedIn ? 'none' : 'block';
            overlay.querySelector('#ngAuthSecurityForm').style.display = loggedIn ? 'block' : 'none';
            overlay.querySelector('.ng-auth-error.show')?.classList.remove('show');
            overlay.querySelector('.ng-auth-success.show')?.classList.remove('show');
        }
        overlay.querySelector('.ng-auth-error.show')?.classList.remove('show');
        overlay.querySelector('.ng-auth-success.show')?.classList.remove('show');
        if (focusedPane && focusedPane.dataset.ngAuthPane !== name || name === 'recover' || name === 'security') {
            const pane = overlay.querySelector('[data-ng-auth-pane="' + name + '"]');
            [...pane.querySelectorAll('input:not([type="hidden"]):not(:disabled), select:not(:disabled), button:not(:disabled)')]
                .find(node => node.getClientRects().length)?.focus({ preventScroll: true });
        }
        void activateCaptcha(name);
    }
    function bindOptionGroup(id, answerWrapId) {
        const group = overlay.querySelector('#' + id);
        if (!group)
            return;
        group.addEventListener('click', (event) => {
            const option = event.target.closest('.ng-auth-option');
            if (!option)
                return;
            group.querySelectorAll('.ng-auth-option').forEach((node) => node.classList.toggle('is-selected', node === option));
            group.dataset.value = option.dataset.value || '';
            const wrap = overlay.querySelector('#' + answerWrapId);
            if (wrap)
                wrap.style.display = option.dataset.value ? 'block' : 'none';
        });
    }
    function optionValue(id) {
        const group = overlay.querySelector('#' + id);
        return group ? (group.dataset.value || '') : '';
    }
    function bindCaptcha(suffix) {
        const state = captchaStates[suffix] = { ready: false, submitting: false, generation: 0 };
        const question = overlay.querySelector('#ngAuth' + suffix + 'Question');
        const refresh = () => {
            if (state.submitting)
                return Promise.resolve(false);
            if (state.pending)
                return state.pending;
            if (state.disabled) {
                state.disabled = false;
                const box = question.closest('.ng-auth-captcha');
                if (box)
                    box.style.display = '';
            }
            invalidateCaptcha(suffix);
            const generation = ++state.generation, controller = state.controller = new AbortController();
            state.wall = Date.now();
            state.monotonic = performance.now();
            question.textContent = '加载中…';
            question.setAttribute('aria-busy', 'true');
            const timeout = setTimeout(() => controller.abort(), 10000);
            state.pending = api('/member/captcha', { method: 'POST', cache: 'no-store', signal: controller.signal }).then(payload => {
                if (generation !== state.generation || controller.signal.aborted)
                    return false;
                if (payload?.disabled) {
                    state.disabled = true;
                    state.ready = false;
                    state.lifetime = 0;
                    const box = question.closest('.ng-auth-captcha');
                    if (box)
                        box.style.display = 'none';
                    return true;
                }
                const lifetime = Math.min(300000, Number(payload?.captchaLifetimeMs ?? 300000)) - 5000;
                if (typeof payload?.image !== 'string' || payload.image.length > 48000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(payload.image)
                    || typeof payload.token !== 'string' || !payload.token || !Number.isSafeInteger(payload.expiresAt)
                    || !Number.isFinite(lifetime) || lifetime <= 0)
                    throw new Error('验证码响应无效');
                state.lifetime = lifetime;
                state.ready = true;
                const image = document.createElement('img');
                image.src = payload.image;
                image.alt = '安全验证码：6 位字母或数字，点击刷新';
                image.width = 228;
                image.height = 72;
                question.replaceChildren(image);
                overlay.dataset['captcha' + suffix] = payload.token;
                if (!captchaFresh(suffix))
                    throw new Error('验证码已过期');
                return true;
            }).catch(() => {
                if (generation !== state.generation)
                    return false;
                invalidateCaptcha(suffix);
                question.textContent = '加载失败，点此重试';
                return false;
            }).finally(() => {
                clearTimeout(timeout);
                if (generation !== state.generation)
                    return;
                state.pending = null;
                state.controller = null;
                question.removeAttribute('aria-busy');
                updateCaptchaControls(suffix);
                armCaptcha(suffix);
            });
            updateCaptchaControls(suffix);
            return state.pending;
        };
        captchaRefreshers[suffix] = refresh;
        question.addEventListener('click', refresh);
        question.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            refresh();
        } });
        overlay.querySelector('#ngAuth' + suffix + 'Refresh').addEventListener('click', refresh);
        updateCaptchaControls(suffix);
    }
    function refreshCaptcha(suffix) {
        return captchaRefreshers[suffix] ? captchaRefreshers[suffix]() : Promise.resolve();
    }
    function invalidateCaptcha(suffix) {
        const state = captchaStates[suffix];
        if (!state)
            return;
        clearTimeout(state.timer);
        state.timer = null;
        state.ready = false;
        delete overlay.dataset['captcha' + suffix];
        overlay.querySelector('#ngAuth' + suffix + 'Captcha').value = '';
    }
    function captchaFresh(suffix) {
        const state = captchaStates[suffix];
        if (!state?.ready || !overlay.dataset['captcha' + suffix])
            return false;
        const wall = Date.now() - state.wall, elapsed = performance.now() - state.monotonic;
        return wall >= 0 && elapsed >= 0 && Math.abs(wall - elapsed) < 5000 && Math.max(wall, elapsed) < state.lifetime;
    }
    function updateCaptchaControls(suffix) {
        const state = captchaStates[suffix], loading = Boolean(state.pending), submitting = state.submitting;
        const disabled = Boolean(state.disabled);
        overlay.querySelector('#ngAuth' + suffix + 'Refresh').disabled = !disabled && (loading || submitting);
        overlay.querySelector('#ngAuth' + suffix + 'Captcha').disabled = !disabled && (loading || submitting || !state.ready);
        overlay.querySelector('#ngAuth' + suffix + (suffix === 'Recover' ? 'Next' : 'Submit')).disabled = !disabled && (loading || submitting || !state.ready);
    }
    function armCaptcha(suffix) {
        const state = captchaStates[suffix];
        clearTimeout(state.timer);
        state.timer = null;
        const active = { login: 'Login', register: 'Reg', recover: 'Recover' }[overlay.querySelector('.ng-auth-card').dataset.ngAuthMode];
        if (!state.ready || state.disabled || state.submitting || active !== suffix || document.hidden || overlay.classList.contains('hidden'))
            return;
        state.timer = setTimeout(() => {
            if (document.hidden || overlay.classList.contains('hidden') || state.submitting)
                return;
            const hadAnswer = Boolean(overlay.querySelector('#ngAuth' + suffix + 'Captcha').value);
            void refreshCaptcha(suffix);
            if (hadAnswer)
                showError('ngAuth' + suffix + 'Error', '验证码已更新，请重新输入答案');
        }, Math.max(1, state.lifetime - (performance.now() - state.monotonic)));
    }
    function activateCaptcha(name) {
        for (const state of Object.values(captchaStates)) {
            clearTimeout(state.timer);
            state.timer = null;
        }
        const suffix = { login: 'Login', register: 'Reg', recover: 'Recover' }[name];
        if (!suffix || document.hidden || overlay.classList.contains('hidden'))
            return Promise.resolve(false);
        if (captchaStates[suffix]?.disabled || !captchaFresh(suffix))
            return refreshCaptcha(suffix);
        armCaptcha(suffix);
        return Promise.resolve(true);
    }
    function pauseCaptchas() {
        for (const [suffix, state] of Object.entries(captchaStates)) {
            clearTimeout(state.timer);
            state.timer = null;
            if (state.disabled || !state.pending)
                continue;
            ++state.generation;
            state.controller?.abort();
            state.controller = null;
            state.pending = null;
            invalidateCaptcha(suffix);
            overlay.querySelector('#ngAuth' + suffix + 'Question').removeAttribute('aria-busy');
            updateCaptchaControls(suffix);
        }
    }
    function captchaSubmitting(suffix, submitting) {
        const state = captchaStates[suffix];
        state.submitting = submitting;
        clearTimeout(state.timer);
        state.timer = null;
        updateCaptchaControls(suffix);
    }
    async function captchaAnswer(suffix) {
        const state = captchaStates[suffix];
        if (state?.disabled)
            return '-';
        if (state.submitting || state.pending) {
            showError('ngAuth' + suffix + 'Error', '安全验证正在加载，请稍候');
            return null;
        }
        if (!captchaFresh(suffix)) {
            await refreshCaptcha(suffix);
            showError('ngAuth' + suffix + 'Error', state.ready ? '验证码已更新，请重新输入答案' : '验证码加载失败，请点击刷新重试');
            return null;
        }
        const answer = overlay.querySelector('#ngAuth' + suffix + 'Captcha').value.trim().normalize('NFKC').toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(answer)) {
            showError('ngAuth' + suffix + 'Error', '请输入图中 6 位字母或数字');
            return null;
        }
        return answer;
    }
    function showError(id, message) {
        const node = overlay.querySelector('#' + id);
        node.textContent = message;
        node.classList.add('show');
    }
    function clearErrors() {
        overlay.querySelectorAll('.ng-auth-error').forEach((node) => node.classList.remove('show'));
    }
    function busy(button, flag, label) {
        button.disabled = flag;
        button.setAttribute('aria-busy', String(flag));
        if (label)
            button.textContent = label;
    }
    async function submitLogin() {
        clearErrors();
        const username = overlay.querySelector('#ngAuthLoginName').value.trim();
        const password = overlay.querySelector('#ngAuthLoginPass').value;
        if (captchaStates.Login.submitting)
            return;
        const captcha = await captchaAnswer('Login');
        if (captcha === null || captchaStates.Login.submitting)
            return;
        const captchaToken = overlay.dataset.captchaLogin || '';
        if (!username || !password || !captcha)
            return showError('ngAuthLoginError', '请填写完整信息');
        const button = overlay.querySelector('#ngAuthLoginSubmit');
        captchaSubmitting('Login', true);
        busy(button, true, '登录中…');
        try {
            const payload = await api('/member/login', { method: 'POST', body: JSON.stringify({ username, password, captcha, captchaToken }) });
            invalidateCaptcha('Login');
            captchaSubmitting('Login', false);
            setSession(payload);
            busy(button, false, '登录');
            overlay.querySelector('#ngAuthLoginPass').value = '';
            overlay.querySelector('#ngAuthLoginCaptcha').value = '';
            closeAuth();
            void refreshEntry();
        }
        catch (error) {
            showError('ngAuthLoginError', error.message);
            invalidateCaptcha('Login');
            captchaSubmitting('Login', false);
            busy(button, false, '登录');
            if (!overlay.classList.contains('hidden'))
                await refreshCaptcha('Login');
        }
    }
    async function submitRegister() {
        clearErrors();
        const username = overlay.querySelector('#ngAuthRegName').value.trim();
        const nickname = overlay.querySelector('#ngAuthRegNick').value.trim();
        const inviteParam = new URLSearchParams(window.location?.search || '').get('invite') || '';
        const inviteCode = INVITE_CODE_RE.test(inviteParam) ? inviteParam : '';
        const password = overlay.querySelector('#ngAuthRegPass').value;
        const confirmation = overlay.querySelector('#ngAuthRegConfirm').value;
        const securityQuestion = optionValue('ngAuthRegSecurityQuestion');
        const securityAnswer = overlay.querySelector('#ngAuthRegAnswer').value.trim();
        if (captchaStates.Reg.submitting)
            return;
        const captcha = await captchaAnswer('Reg');
        if (captcha === null || captchaStates.Reg.submitting)
            return;
        const captchaToken = overlay.dataset.captchaReg || '';
        if (!username || !nickname || !password || !confirmation || !captcha)
            return showError('ngAuthRegError', '请填写完整信息');
        if (!validChineseNickname(nickname))
            return showError('ngAuthRegError', CHINESE_NICKNAME_ERROR);
        if (password !== confirmation)
            return showError('ngAuthRegError', '两次输入的密码不一致');
        const button = overlay.querySelector('#ngAuthRegSubmit');
        captchaSubmitting('Reg', true);
        busy(button, true, '注册中…');
        try {
            await api('/member/register', { method: 'POST', body: JSON.stringify({ username, nickname, password, confirmation, securityQuestion, securityAnswer, inviteCode, captcha, captchaToken }) });
            invalidateCaptcha('Reg');
            captchaSubmitting('Reg', false);
            busy(button, false, '注册');
            switchTab('login');
            overlay.querySelector('#ngAuthLoginName').value = username;
            overlay.querySelector('#ngAuthLoginPass').value = password;
            overlay.querySelector('#ngAuthLoginCaptcha').value = '';
            const success = overlay.querySelector('#ngAuthLoginSuccess');
            success.textContent = '注册成功，账号和密码已自动填入，请完成验证码后登录';
            success.classList.add('show');
            ['ngAuthRegName', 'ngAuthRegNick', 'ngAuthRegPass', 'ngAuthRegConfirm', 'ngAuthRegAnswer', 'ngAuthRegCaptcha'].forEach((id) => { overlay.querySelector('#' + id).value = ''; });
            await refreshCaptcha('Login');
            overlay.querySelector('#ngAuthLoginCaptcha').focus({ preventScroll: true });
        }
        catch (error) {
            showError('ngAuthRegError', error.message);
            invalidateCaptcha('Reg');
            captchaSubmitting('Reg', false);
            busy(button, false, '注册');
            if (!overlay.classList.contains('hidden'))
                await refreshCaptcha('Reg');
        }
    }
    let recoverTicket = '';
    async function recoverNext() {
        clearErrors();
        const username = overlay.querySelector('#ngAuthRecoverName').value.trim();
        if (captchaStates.Recover.submitting)
            return;
        const captcha = await captchaAnswer('Recover');
        if (captcha === null || captchaStates.Recover.submitting)
            return;
        const captchaToken = overlay.dataset.captchaRecover || '';
        if (!username || !captcha)
            return showError('ngAuthRecoverError', '请填写完整信息');
        const button = overlay.querySelector('#ngAuthRecoverNext');
        captchaSubmitting('Recover', true);
        busy(button, true, '查询中…');
        try {
            const payload = await api('/member/recover', { method: 'POST', body: JSON.stringify({ username, captcha, captchaToken }) });
            invalidateCaptcha('Recover');
            captchaSubmitting('Recover', false);
            recoverTicket = payload.ticket;
            overlay.querySelector('#ngAuthRecoverQuestionText').textContent = '密保问题：' + payload.securityQuestion;
            overlay.querySelector('#ngAuthRecoverStep1').style.display = 'none';
            overlay.querySelector('#ngAuthRecoverStep2').style.display = 'block';
            busy(button, false, '下一步');
        }
        catch (error) {
            showError('ngAuthRecoverError', error.message);
            invalidateCaptcha('Recover');
            captchaSubmitting('Recover', false);
            busy(button, false, '下一步');
            if (!overlay.classList.contains('hidden'))
                await refreshCaptcha('Recover');
        }
    }
    async function recoverReset() {
        clearErrors();
        const username = overlay.querySelector('#ngAuthRecoverName').value.trim();
        const answer = overlay.querySelector('#ngAuthRecoverAnswer').value.trim();
        const newPassword = overlay.querySelector('#ngAuthRecoverNewPass').value;
        const confirmation = overlay.querySelector('#ngAuthRecoverConfirm').value;
        if (!answer || !newPassword)
            return showError('ngAuthRecoverError2', '请填写完整信息');
        if (newPassword !== confirmation)
            return showError('ngAuthRecoverError2', '两次输入的新密码不一致');
        const button = overlay.querySelector('#ngAuthRecoverReset');
        busy(button, true, '提交中…');
        try {
            await api('/member/recover/reset', { method: 'POST', body: JSON.stringify({ username, ticket: recoverTicket, answer, newPassword, confirmation }) });
            overlay.querySelector('#ngAuthRecoverSuccess').textContent = '密码重置成功，请切换到登录页登录';
            overlay.querySelector('#ngAuthRecoverSuccess').classList.add('show');
            busy(button, false, '重置密码');
        }
        catch (error) {
            showError('ngAuthRecoverError2', error.message);
            busy(button, false, '重置密码');
        }
    }
    async function submitSecurity() {
        clearErrors();
        const token = getToken();
        if (!token)
            return;
        const currentPassword = overlay.querySelector('#ngAuthSecCurrent').value;
        const newPassword = overlay.querySelector('#ngAuthSecNew').value;
        const confirmation = overlay.querySelector('#ngAuthSecConfirm').value;
        const question = optionValue('ngAuthSecQuestion');
        const answer = overlay.querySelector('#ngAuthSecAnswer').value.trim();
        if (!currentPassword)
            return showError('ngAuthSecError', '请输入当前密码');
        if (newPassword && newPassword !== confirmation)
            return showError('ngAuthSecError', '两次输入的新密码不一致');
        if (question && !answer)
            return showError('ngAuthSecError', '请输入密保答案');
        const button = overlay.querySelector('#ngAuthSecSubmit');
        busy(button, true, '保存中…');
        try {
            if (newPassword) {
                await api('/member/password', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify({ oldPassword: currentPassword, newPassword, confirmation }) });
            }
            if (question) {
                await api('/member/security', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify({ currentPassword, securityQuestion: question, securityAnswer: answer }) });
            }
            const success = overlay.querySelector('#ngAuthSecSuccess');
            success.textContent = '账户安全信息已更新';
            success.classList.add('show');
            busy(button, false, '保存修改');
        }
        catch (error) {
            showError('ngAuthSecError', error.message);
            busy(button, false, '保存修改');
        }
    }
    function openAuth(initialTab = 'login') {
        buildOverlay();
        if (overlay.classList.contains('hidden')) {
            authTrigger = document.activeElement;
            previousOverflow = document.body.style.overflow;
            document.body.style.overflow = 'hidden';
        }
        overlay.classList.remove('hidden');
        const requestedTab = ['login', 'register', 'recover', 'security'].includes(initialTab) ? initialTab : 'login';
        switchTab(requestedTab);
        if (requestedTab === 'login' && loginNotice)
            showError('ngAuthLoginError', loginNotice);
        const focusTarget = {
            login: '#ngAuthLoginName',
            register: '#ngAuthRegName',
            recover: '#ngAuthRecoverName',
            security: getToken() ? '#ngAuthSecCurrent' : '#ngAuthSecurityLogin',
        }[requestedTab];
        overlay.querySelector(focusTarget)?.focus({ preventScroll: true });
    }
    function closeAuth() {
        pauseCaptchas();
        if (!overlay || overlay.classList.contains('hidden'))
            return;
        overlay?.classList.add('hidden');
        document.body.style.overflow = previousOverflow;
        if (authTrigger?.isConnected)
            authTrigger.focus({ preventScroll: true });
        resolveOpen(null);
    }
    function resolveOpen(value) {
        if (pendingResolve) {
            const resolve = pendingResolve;
            pendingResolve = null;
            resolve(value);
        }
    }
    const standaloneGamePaths = new Set(['/canada-trial', '/speed28', '/flight-game']);
    function isStandaloneGamePage() {
        return standaloneGamePaths.has(location.pathname.replace(/\/+$/, '') || '/');
    }
    function entryButton() {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ng-member-entry';
        button.innerHTML = '<span class="ng-member-entry__visual" aria-hidden="true"></span><span class="ng-member-badge"></span>';
        const token = getToken();
        renderEntry(button, token ? cachedProfile() : null, Boolean(token));
        button.addEventListener('click', () => {
            if (!getToken()) {
                openAuth();
                return;
            }
            const target = window.NGAppShell?.siteAwareHref?.('/service-center/') || '/service-center/';
            window.location.assign(target);
        });
        return button;
    }
    function injectHeaderEntry() {
        if (document.body?.dataset?.ngMemberChrome === 'custom')
            return;
        if (isStandaloneGamePage()) {
            document.querySelectorAll('.ng-member-entry').forEach((button) => button.remove());
            return;
        }
        const candidates = [document.querySelector('[data-ng-shell-header] .ng-brand-header__row'), document.querySelector('.page-shell .nav'), document.querySelector('.ng-brand-header__row'), document.querySelector('header.site-header')];
        for (const host of candidates) {
            if (!host)
                continue;
            const preview = host.querySelector('[data-ng-shell-auth-placeholder]');
            if (preview) {
                const focused = document.activeElement === preview;
                const entry = entryButton();
                preview.replaceWith(entry);
                if (focused)
                    entry.focus({ preventScroll: true });
                return;
            }
            if (host.querySelector('.ng-member-entry'))
                return;
            const button = document.querySelector('.ng-member-entry') || entryButton();
            button.style.removeProperty('position');
            button.style.removeProperty('top');
            button.style.removeProperty('right');
            button.style.removeProperty('z-index');
            if (host.classList.contains('ng-brand-header__row'))
                host.appendChild(button);
            else {
                host.style.display = 'flex';
                host.style.alignItems = 'center';
                host.style.gap = '8px';
                let spacer = host.querySelector('[data-ng-member-spacer]');
                if (!spacer) {
                    spacer = document.createElement('span');
                    spacer.dataset.ngMemberSpacer = 'true';
                    spacer.style.flex = '1';
                    host.appendChild(spacer);
                }
                host.appendChild(button);
            }
            return;
        }
        if (!document.querySelector('.ng-member-entry')) {
            const button = entryButton();
            button.style.position = 'fixed';
            button.style.top = '12px';
            button.style.right = '12px';
            button.style.zIndex = '9000';
            document.body.appendChild(button);
        }
    }
    function renderEntry(button, member, authenticated) {
        const label = button.querySelector('.ng-member-badge');
        const visual = button.querySelector('.ng-member-entry__visual');
        const nickname = member ? (member.nickname || member.username || '会员') : '';
        const visibleName = nickname || (authenticated ? '会员' : '登录/注册');
        if (label)
            label.textContent = visibleName;
        if (visual) {
            visual.replaceChildren();
            if (authenticated) {
                if (member?.identity && window.NGIdentity?.frameHtml) {
                    visual.innerHTML = window.NGIdentity.frameHtml(member.identity);
                }
                else {
                    visual.textContent = Array.from(visibleName)[0] || '会';
                    if (member?.identity)
                        void ensureIdentityRenderer().catch(() => { });
                }
            }
        }
        button.classList.toggle('is-member', authenticated);
        button.classList.toggle('is-auth-pending', authenticated && !member);
        button.setAttribute('aria-label', authenticated
            ? (member ? `进入我的，当前用户${nickname}` : '进入我的，登录状态确认中')
            : '登录或注册');
        button.title = authenticated ? (member ? `进入我的 · ${nickname}` : '进入我的') : '登录 / 注册';
    }
    function renderCachedEntries() {
        const token = getToken();
        const member = token ? cachedProfile() : null;
        document.querySelectorAll('.ng-member-entry').forEach((button) => renderEntry(button, member, Boolean(token)));
    }
    function refreshEntry() {
        renderCachedEntries();
        return fetchProfile().then((member) => {
            const authenticated = Boolean(getToken());
            document.querySelectorAll('.ng-member-entry').forEach((button) => renderEntry(button, member, authenticated));
            return member;
        });
    }
    function whenReady(run) {
        if (document.readyState === 'loading')
            document.addEventListener('DOMContentLoaded', run, { once: true });
        else
            run();
    }
    whenReady(() => {
        if (!document.querySelector('link[href^="/css/member-auth.css"]')) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = '/css/member-auth.css?v=1-h2dd87e3df739';
            document.head.appendChild(link);
        }
        injectHeaderEntry();
        refreshEntry();
    });
    window.addEventListener('ng-brand-header-ready', () => {
        injectHeaderEntry();
        void refreshEntry();
    });
    window.addEventListener('pagehide', closeAuth);
    document.addEventListener('visibilitychange', () => {
        if (!overlay)
            return;
        if (document.hidden)
            pauseCaptchas();
        else if (!overlay.classList.contains('hidden'))
            void activateCaptcha(overlay.querySelector('.ng-auth-card').dataset.ngAuthMode);
    });
    window.addEventListener('pageshow', (event) => {
        if (event.persisted)
            closeAuth();
        injectHeaderEntry();
        void refreshEntry();
    });
    window.addEventListener('ng-identity-ready', renderCachedEntries);
    window.addEventListener('storage', (event) => {
        if (event.key !== TOKEN_KEY && event.key !== PROFILE_KEY)
            return;
        profilePromise = null;
        injectHeaderEntry();
        void refreshEntry();
    });
    window.NGMember = {
        getToken,
        getProfile: cachedProfile,
        fetchProfile,
        syncProfile,
        refresh: refreshEntry,
        openAuth,
        closeAuth,
        setSession,
        expireSession,
        requireLogin() {
            if (getToken())
                return Promise.resolve(getToken());
            openAuth();
            return new Promise((resolve, reject) => {
                pendingResolve = (value) => {
                    if (value && value.accessToken)
                        resolve(value.accessToken);
                    else if (value === null && getToken())
                        resolve(getToken());
                    else
                        reject(new Error('请先登录'));
                };
            });
        },
        api,
        logout() {
            const token = getToken();
            return api('/member/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } })
                .finally(() => { setSession(null); refreshEntry(); });
        },
    };
})();
