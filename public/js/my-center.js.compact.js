(() => {
    'use strict';
    if (window.__NG_MY_CENTER__)
        return;
    window.__NG_MY_CENTER__ = true;
    const { request: api } = window.NGCommunity;
    let renderSequence = 0;
    let identityDialog = null;
    let identityDialogState = null;
    let identityDialogTrigger = null;
    let identityDialogPreviousOverflow = '';
    let midnightTimer = 0;
    const balanceDay = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    let renderedDay = balanceDay();
    function scheduleBalanceReset() {
        clearTimeout(midnightTimer);
        const next = Date.parse(balanceDay() + 'T00:00:00+08:00') + 86400000;
        midnightTimer = setTimeout(() => {
            if (!document.hidden) {
                renderedDay = balanceDay();
                void syncMemberProfile().catch(() => { });
            }
            scheduleBalanceReset();
        }, Math.max(10, next - Date.now() + 100));
    }
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && renderedDay !== balanceDay()) {
            renderedDay = balanceDay();
            void syncMemberProfile().catch(() => { });
        }
    });
    window.addEventListener('pagehide', () => clearTimeout(midnightTimer));
    window.addEventListener('pageshow', scheduleBalanceReset);
    scheduleBalanceReset();
    const $ = (id) => document.getElementById(id);
    const CHINESE_NICKNAME_RE = /^\p{Script=Han}{1,20}$/u;
    const NICKNAME_NUMBER_RE = /[\p{N}零〇一二三四五六七八九十百千万亿兆壹壱弌贰貳貮弍弐叁參叄叅参弎亖肆伍陆陸柒桼漆捌玖拾什佰仟阡萬億两兩俩倆幺廿卄廾卅丗卌皕洞拐勾]/u;
    const CHINESE_NICKNAME_ERROR = '昵称只能使用 1–20 个中文汉字，不能包含字母、数字、空格或符号；中文数字、财务大写及数字变体也不可使用';
    function esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    }
    function validChineseNickname(value) {
        const normalized = String(value ?? '').trim().normalize('NFKC');
        return Array.from(normalized).length <= 20 && CHINESE_NICKNAME_RE.test(normalized) && !NICKNAME_NUMBER_RE.test(normalized);
    }
    function fmtDate(value) {
        if (!value)
            return '-';
        const date = new Date(value);
        return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', { hour12: false }) : '—';
    }
    function avatarChar(member) {
        const name = member?.nickname || member?.username || '?';
        return Array.from(name)[0] || '?';
    }
    async function syncMemberProfile() {
        if (window.NGMember?.syncProfile) {
            await window.NGMember.syncProfile();
            return;
        }
        await load();
    }
    function acquisitionCopy(item, unlockedText) {
        const unlock = item?.unlock || {};
        const condition = String(unlock.condition || '完成指定条件后自动获得');
        if (item?.unlocked !== false)
            return `${condition} · ${unlockedText}`;
        const current = Math.max(0, Number(unlock.current) || 0);
        const target = Math.max(0, Number(unlock.target) || 0);
        const remaining = Math.max(0, Number(unlock.remaining) || 0);
        if (!unlock.automatic || !target)
            return condition;
        return `${condition} · 当前 ${current.toLocaleString('zh-CN')} / ${target.toLocaleString('zh-CN')}，还差 ${remaining.toLocaleString('zh-CN')}`;
    }
    function choiceLabel(item, fallback) {
        return String(item?.name || item?.label || item?.key || fallback || '未命名').slice(0, 40);
    }
    function choiceVisual(kind, identity, item) {
        if (kind === 'badge') {
            if (!item?.key)
                return '<span class="ng-my-badge-none ng-my-choice-visual" aria-hidden="true">无</span>';
            return window.NGIdentity?.badgeHtml?.(item) || `<span class="ng-my-choice-visual-fallback" aria-hidden="true">标</span>`;
        }
        return window.NGIdentity?.frameHtml({ ...(identity || {}), frame: item?.key, frameStyle: item }) || '<span class="ng-my-choice-visual-fallback" aria-hidden="true">框</span>';
    }
    function choiceStatus(kind, item, selected) {
        if (item?.unlocked === false)
            return acquisitionCopy(item, '暂未解锁');
        if (selected)
            return identityDialogState && String(item?.key || '') !== identityDialogState.originalKey ? '已选择，确认后佩戴' : '当前佩戴';
        return kind === 'badge' && !item?.key ? '隐藏昵称后的标识' : '点击选择，确认后同步全站';
    }
    function choiceOptionMarkup(kind, identity, item, selectedKey) {
        const key = String(item?.key || '');
        const selected = key === String(selectedKey || '');
        const locked = item?.unlocked === false;
        const dataAttribute = kind === 'badge'
            ? (key ? `data-badge="${esc(key)}"` : 'data-badge=""')
            : `data-frame="${esc(key)}"`;
        return `<button type="button" class="ng-my-choice-option${selected ? ' is-selected' : ''}${locked ? ' is-locked' : ''}" ${dataAttribute} data-identity-choice="${esc(key)}" role="radio" aria-checked="${selected ? 'true' : 'false'}" aria-label="${esc(choiceLabel(item, kind === 'badge' ? '不佩戴' : '头像框'))}"${locked ? ' disabled' : ''}>${choiceVisual(kind, identity, item)}<span class="ng-my-choice-option-copy"><strong>${esc(choiceLabel(item, kind === 'badge' && !key ? '不佩戴' : '头像框'))}</strong><small>${esc(choiceStatus(kind, item, selected))}</small></span><span class="ng-my-choice-option-mark" aria-hidden="true">✓</span></button>`;
    }
    function updateIdentityChoiceSelection() {
        if (!identityDialog || !identityDialogState)
            return;
        const choices = Array.from(identityDialog.querySelectorAll('[data-identity-choice]:not(:disabled)'));
        const tabStop = choices.find(button => String(button.dataset.identityChoice || '') === String(identityDialogState.selectedKey || '')) || choices[0];
        identityDialog.querySelectorAll('[data-identity-choice]').forEach((button) => {
            const selected = String(button.dataset.identityChoice || '') === String(identityDialogState.selectedKey || '');
            button.classList.toggle('is-selected', selected);
            button.setAttribute('aria-checked', selected ? 'true' : 'false');
            button.tabIndex = button === tabStop ? 0 : -1;
            const item = identityDialogState.items.find((candidate) => String(candidate?.key || '') === String(button.dataset.identityChoice || ''));
            const status = button.querySelector('small');
            if (status)
                status.textContent = choiceStatus(identityDialogState.kind, item, selected);
        });
    }
    function renderIdentityChoiceDialog() {
        if (!identityDialog || !identityDialogState)
            return;
        const { kind, identity, items, selectedKey } = identityDialogState;
        const options = identityDialog.querySelector('[data-identity-choice-options]');
        if (!options)
            return;
        options.innerHTML = items.length
            ? items.map((item) => choiceOptionMarkup(kind, identity, item, selectedKey)).join('')
            : '<p class="ng-my-identity-empty">暂无可选择的项目</p>';
        updateIdentityChoiceSelection();
    }
    function closeIdentityChooser() {
        if (!identityDialog)
            return;
        if (typeof identityDialog.close === 'function' && identityDialog.open)
            identityDialog.close();
        else if (identityDialog.hasAttribute('open')) {
            identityDialog.removeAttribute('open');
            identityDialog.dispatchEvent(new Event('close'));
        }
    }
    function ensureIdentityDialog() {
        if (identityDialog?.isConnected)
            return identityDialog;
        identityDialog = document.createElement('dialog');
        identityDialog.className = 'ng-my-identity-dialog';
        identityDialog.setAttribute('aria-labelledby', 'ng-my-identity-dialog-title');
        identityDialog.setAttribute('aria-describedby', 'ng-my-identity-dialog-description');
        identityDialog.innerHTML = `<form class="ng-my-identity-dialog__panel"><header class="ng-my-identity-dialog__head"><div><strong id="ng-my-identity-dialog-title">选择佩戴</strong><span id="ng-my-identity-dialog-description">选择后点击确认，立即同步全站身份展示</span></div><button type="button" class="popup-close ng-ai-close ng-my-identity-dialog__close" data-identity-close aria-label="关闭选择佩戴"></button></header><div class="ng-my-identity-dialog__options" data-identity-choice-options role="radiogroup" aria-label="身份装扮选项"></div><p class="ng-my-identity-dialog__status" data-identity-choice-status role="status" aria-live="polite"></p><footer class="ng-my-identity-dialog__footer"><button type="button" class="ng-community-button" data-identity-close>取消</button><button type="button" class="ng-community-button ng-community-button--primary" data-identity-confirm>确认佩戴</button></footer></form>`;
        identityDialog.addEventListener('submit', (event) => { event.preventDefault(); });
        const closeButtons = identityDialog.querySelectorAll('[data-identity-close]');
        closeButtons.forEach((button) => button.addEventListener('click', closeIdentityChooser));
        identityDialog.querySelector('[data-identity-confirm]')?.addEventListener('click', () => { void confirmIdentityChoice(); });
        identityDialog.addEventListener('click', (event) => {
            if (event.target === identityDialog) {
                closeIdentityChooser();
                return;
            }
            const option = event.target.closest?.('[data-identity-choice]');
            if (!option || option.disabled || !identityDialogState)
                return;
            identityDialogState.selectedKey = String(option.dataset.identityChoice || '');
            updateIdentityChoiceSelection();
        });
        identityDialog.addEventListener('cancel', (event) => { event.preventDefault(); closeIdentityChooser(); });
        identityDialog.addEventListener('keydown', (event) => {
            if (!event.target.matches('[data-identity-choice]') || !identityDialogState || identityDialogState.busy)
                return;
            if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(event.key))
                return;
            const choices = Array.from(identityDialog.querySelectorAll('[data-identity-choice]:not(:disabled)'));
            if (!choices.length)
                return;
            event.preventDefault();
            const index = choices.indexOf(event.target);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1
                : (index + (event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1) + choices.length) % choices.length;
            choices[next].click();
            choices[next].focus({ preventScroll: true });
            choices[next].scrollIntoView({ block: 'nearest' });
        });
        identityDialog.addEventListener('close', () => {
            document.body.classList.remove('ng-my-identity-dialog-open');
            document.body.style.overflow = identityDialogPreviousOverflow;
            const trigger = identityDialogTrigger;
            identityDialogTrigger = null;
            identityDialogState = null;
            window.setTimeout(() => { if (trigger?.isConnected)
                trigger.focus({ preventScroll: true }); }, 60);
        });
        document.body.append(identityDialog);
        return identityDialog;
    }
    function openIdentityChooser(kind, member, identity, items, token, trigger) {
        const dialog = ensureIdentityDialog();
        const safeItems = (Array.isArray(items) ? items : []).slice();
        if (kind === 'badge')
            safeItems.unshift({ key: '', name: '不佩戴', label: '不佩戴', unlocked: true });
        const selectedKey = kind === 'badge'
            ? String(safeItems.find((item) => item?.displayed)?.key || '')
            : String(safeItems.find((item) => item?.equipped)?.key || identity?.frame || member?.avatarFrame || '');
        identityDialogState = { kind, member, identity, items: safeItems, token, selectedKey, originalKey: selectedKey, busy: false };
        identityDialogTrigger = trigger instanceof HTMLElement ? trigger : null;
        dialog.querySelector('#ng-my-identity-dialog-title').textContent = kind === 'badge' ? '选择昵称标识' : '选择头像框';
        dialog.querySelector('#ng-my-identity-dialog-description').textContent = kind === 'badge'
            ? '昵称标识只能佩戴一个，确认后同步到全站身份展示'
            : '选择已解锁的头像框，确认后同步到全站身份展示';
        dialog.querySelector('[data-identity-choice-status]').textContent = '';
        dialog.querySelectorAll('[data-identity-close], [data-identity-confirm]').forEach((button) => { button.disabled = false; });
        dialog.querySelector('[data-identity-confirm]').textContent = '确认佩戴';
        renderIdentityChoiceDialog();
        identityDialogPreviousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        document.body.classList.add('ng-my-identity-dialog-open');
        if (typeof dialog.showModal === 'function' && !dialog.open)
            dialog.showModal();
        else
            dialog.setAttribute('open', '');
    }
    async function confirmIdentityChoice() {
        const state = identityDialogState;
        if (!state || state.busy)
            return;
        const selected = state.items.find((item) => String(item?.key || '') === String(state.selectedKey || ''));
        if (!selected || selected.unlocked === false)
            return;
        state.busy = true;
        const confirm = identityDialog.querySelector('[data-identity-confirm]');
        const cancelButtons = identityDialog.querySelectorAll('[data-identity-close]');
        const status = identityDialog.querySelector('[data-identity-choice-status]');
        if (confirm) {
            confirm.disabled = true;
            confirm.textContent = '同步中…';
        }
        cancelButtons.forEach((button) => { button.disabled = true; });
        if (status)
            status.textContent = '正在同步全站身份展示…';
        const isBadge = state.kind === 'badge';
        try {
            await api(isBadge ? '/member/identity/badge' : '/member/identity/frame', {
                method: 'PATCH', headers: { Authorization: 'Bearer ' + state.token },
                body: JSON.stringify(isBadge ? { badge: state.selectedKey } : { frame: state.selectedKey }),
            });
            window.NGToast?.(isBadge
                ? (state.selectedKey ? '昵称标志已佩戴，并同步到全站身份展示' : '昵称标志已取消佩戴')
                : '头像框已佩戴，并同步到全站身份展示', 'success');
            closeIdentityChooser();
            await syncMemberProfile();
        }
        catch (error) {
            state.busy = false;
            if (confirm) {
                confirm.disabled = false;
                confirm.textContent = '确认佩戴';
            }
            cancelButtons.forEach((button) => { button.disabled = false; });
            if (status)
                status.textContent = error?.message || '切换失败，请稍后重试';
        }
    }
    function openProfileEditor(member, token) {
        let dialog = document.querySelector('.ng-my-edit-dialog');
        if (!dialog) {
            dialog = document.createElement('dialog');
            dialog.className = 'ng-my-edit-dialog';
            dialog.setAttribute('aria-labelledby', 'ng-my-edit-title');
            dialog.innerHTML = `<form class="ng-my-edit-form"><div class="ng-my-edit-head"><div class="ng-my-edit-heading"><strong id="ng-my-edit-title">编辑会员资料</strong><span>昵称、签名与头像将经过 AI 内容审核</span></div><button type="button" class="popup-close ng-ai-close ng-my-edit-close" data-close aria-label="关闭编辑资料"></button></div><div class="ng-my-avatar-editor"><span class="ng-my-avatar-preview" aria-label="头像与头像框叠加预览"></span><label class="ng-community-button">选择头像<input name="avatar" type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden></label><span>头像图片在下层，当前头像框在上层叠加；支持 JPG、PNG、WebP、AVIF，最大 5MB</span></div><label>昵称<span>仅限 1–20 个中文汉字，不可包含字母、数字、空格或符号</span><input name="nickname" maxlength="20" inputmode="text" autocomplete="nickname" required></label><label>个性签名<span>最多 160 字，不可包含网址、联系方式或广告导流内容</span><textarea name="signature" maxlength="160" rows="3" placeholder="写一句属于你的个性签名"></textarea></label><p role="status"></p><footer><button type="button" class="ng-community-button" data-close>取消</button><button type="submit" class="ng-community-button ng-community-button--primary">保存并审核</button></footer></form>`;
            document.body.append(dialog);
            dialog.addEventListener('click', (event) => { if (event.target === dialog || event.target.closest('[data-close]'))
                dialog.close(); });
            dialog.addEventListener('cancel', (event) => { event.preventDefault(); dialog.close(); });
        }
        const form = dialog.querySelector('form'), status = form.querySelector('[role="status"]');
        const preview = form.querySelector('.ng-my-avatar-preview');
        let objectUrl = '';
        const releasePreview = () => { if (objectUrl)
            URL.revokeObjectURL(objectUrl); objectUrl = ''; };
        const avatarUrl = /^\/api\/public\/members\/p1_[A-Za-z0-9_-]{40,100}\/avatar\?v=\d+$/.test(String(member.identity?.avatarUrl || '')) ? member.identity.avatarUrl : '';
        const framedPreview = window.NGIdentity?.frameHtml(member.identity || { avatarInitial: avatarChar(member) }) || '';
        preview.classList.toggle('is-fallback', !framedPreview);
        preview.innerHTML = framedPreview || (avatarUrl ? `<img src="${esc(avatarUrl)}" alt="">` : esc(avatarChar(member)));
        const avatarLayer = () => preview.querySelector('[data-ng-layer="avatar"]') || preview;
        const showAvatar = (src = '') => { avatarLayer().innerHTML = src ? `<img src="${esc(src)}" alt="">` : esc(avatarChar(member)); };
        form.elements.nickname.value = member.nickname || '';
        form.elements.signature.value = member.signature || member.identity?.signature || '';
        form.elements.avatar.value = '';
        form.elements.avatar.onchange = () => {
            releasePreview();
            const file = form.elements.avatar.files[0];
            if (!file) {
                showAvatar(avatarUrl);
                return;
            }
            objectUrl = URL.createObjectURL(file);
            showAvatar(objectUrl);
        };
        dialog.addEventListener('close', releasePreview, { once: true });
        status.textContent = '';
        form.onsubmit = async (event) => {
            event.preventDefault();
            const button = form.querySelector('[type="submit"]'), nickname = form.elements.nickname.value.trim(), signature = form.elements.signature.value.trim(), avatar = form.elements.avatar.files[0];
            if (!nickname) {
                status.textContent = '请填写昵称';
                return;
            }
            if (!validChineseNickname(nickname)) {
                status.textContent = CHINESE_NICKNAME_ERROR;
                return;
            }
            if (signature.length > 160) {
                status.textContent = '个性签名不能超过 160 字';
                return;
            }
            if (avatar && avatar.size > 5 * 1024 * 1024) {
                status.textContent = '头像图片不能超过 5MB';
                return;
            }
            button.disabled = true;
            status.textContent = '正在进行 AI 审核…';
            try {
                if (nickname !== member.nickname || signature !== String(member.signature || ''))
                    await api('/member/profile', { method: 'PATCH', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify({ nickname, signature }) });
                if (avatar) {
                    const body = new FormData();
                    body.append('avatar', avatar, avatar.name);
                    const response = await fetch(((window.__NAV_CONFIG__ || {}).API_BASE_URL || '/api') + '/member/avatar', { method: 'POST', headers: { Accept: 'application/json', Authorization: 'Bearer ' + token }, body });
                    const result = await response.json().catch(() => null);
                    if (response.status === 401)
                        window.NGMember?.expireSession?.(token);
                    if (!response.ok)
                        throw new Error(typeof result?.message === 'string' ? result.message : '头像保存失败，请稍后重试');
                }
                status.textContent = '审核通过，资料已更新';
                window.NGToast?.('会员资料已更新并同步到全站', 'success');
                window.setTimeout(() => { releasePreview(); dialog.close(); void syncMemberProfile(); }, 450);
            }
            catch (error) {
                status.textContent = error?.message || '保存失败，请稍后重试';
            }
            finally {
                button.disabled = false;
            }
        };
        if (typeof dialog.showModal === 'function')
            dialog.showModal();
        else
            dialog.setAttribute('open', '');
    }
    function identitySectionMarkup(kind, identity, items, member) {
        const isBadge = kind === 'badge';
        const available = Array.isArray(items) ? items : [];
        const current = isBadge
            ? available.find((item) => item?.displayed) || null
            : available.find((item) => item?.equipped) || available.find((item) => String(item?.key || '') === String(identity?.frame || member?.avatarFrame || '')) || null;
        const fallback = isBadge ? { key: '', name: '不佩戴', unlocked: true } : null;
        const displayItem = current || fallback;
        const label = isBadge ? '昵称标识' : '头像框';
        const description = isBadge ? '昵称标识 · 只能佩戴一个，点击选择并同步全站' : '静态头像框 · 达标后自动解锁，点击佩戴并全站同步';
        const currentName = current ? choiceLabel(current, label) : (isBadge ? '不佩戴' : '默认头像框');
        const currentStatus = current ? '当前佩戴' : (isBadge ? '隐藏昵称后的标识' : '当前使用默认样式');
        return `<div class="ng-my-${isBadge ? 'unlock' : 'frame'}-wall"><div class="ng-my-choice-head"><span class="ng-my-badge-wall-label">${description}</span><button type="button" class="ng-community-button ng-community-button--primary ng-my-choice-open" data-open-identity-chooser="${kind}">选择佩戴</button></div><div class="ng-my-choice-current">${choiceVisual(kind, identity, displayItem)}<span class="ng-my-choice-current-copy"><strong>${esc(currentName)}</strong><small>${esc(currentStatus)} · 点击按钮更换</small></span></div></div>`;
    }
    async function load() {
        const sequence = ++renderSequence;
        const panel = $('ng-my-panel');
        if (!panel)
            return;
        window.NGCommunity.state(panel, 'loading', '正在加载账户信息', '请稍候');
        if (!window.NGMember) {
            render(null, sequence);
            return;
        }
        const hadToken = Boolean(window.NGMember.getToken());
        let member;
        try {
            member = await window.NGMember.fetchProfile();
        }
        catch (error) {
            if (sequence !== renderSequence)
                return;
            if (hadToken && window.NGMember.getToken()) {
                document.body.classList.remove('ng-my-center-pending');
                window.NGCommunity.state(panel, 'error', '账户信息暂不可用', '请检查网络后重试。', load);
                return;
            }
            member = null;
        }
        if (sequence === renderSequence)
            render(member, sequence);
    }
    async function render(member, sequence) {
        const panel = $('ng-my-panel');
        if (!panel)
            return;
        document.body.classList.remove('ng-my-center-pending');
        document.body.classList.toggle('ng-my-center-guest', !member);
        if (!member) {
            panel.innerHTML = `
        <div class="ng-my-card ng-my-login-tip">
          <strong>登录后查看会员身份与积分</strong>
          <div class="ng-my-guest-actions"><button type="button" class="ng-community-button ng-community-button--primary" id="ng-my-login-btn">登录 / 注册</button></div>
        </div>`;
            panel.setAttribute('aria-busy', 'false');
            $('ng-my-login-btn').addEventListener('click', () => window.NGMember?.openAuth());
            return;
        }
        const token = window.NGMember.getToken();
        const headers = { Authorization: 'Bearer ' + token };
        const results = await Promise.allSettled([
            api('/member/trial/balance', { headers }), api('/member/notifications?page=1', { headers }), api('/member/rank/rewards', { headers })
        ]);
        if (sequence !== renderSequence || token !== window.NGMember.getToken())
            return;
        const game = results[0].status === 'fulfilled' ? results[0].value : null;
        const unread = results[1].status === 'fulfilled' ? Number(results[1].value.unread) || 0 : 0;
        const identity = member.identity;
        const rewards = results[2].status === 'fulfilled' && Array.isArray(results[2].value) ? results[2].value : [];
        const pendingRewards = rewards.filter(reward => reward.status !== 'CLAIMED').length;
        const frames = Array.isArray(identity?.availableFrames) ? identity.availableFrames.filter((frame) => frame && /^[a-z][a-z0-9_-]{1,39}$/.test(String(frame.key || ''))) : [];
        const identityBadges = Array.isArray(identity?.availableBadges) ? identity.availableBadges.filter((badge) => badge && /^[a-z][a-z0-9_-]{1,39}$/.test(String(badge.key || ''))) : [];
        const growth = identity?.growth || {};
        const sources = growth.sources || {};
        const streak = Math.max(0, Number(member.checkIn?.streak) || 0);
        panel.innerHTML = `
      <div class="ng-my-card">
        <div class="ng-my-profile">
          ${window.NGIdentity?.render(identity, { className: 'ng-my-public-identity' }) || `<span class="ng-my-avatar" aria-hidden="true">${esc(avatarChar(member))}</span>`}
          <div class="ng-my-meta">
            <strong>${esc(member.nickname || '会员')}</strong>
            <span>点击头像或昵称可查看公开资料</span>
          </div>
          <div class="ng-my-profile-tools"><button type="button" class="ng-community-button" id="ng-my-profile-edit">编辑昵称 / 头像</button><button type="button" class="ng-my-logout ng-community-button" id="ng-my-logout">退出登录</button></div>
        </div>
        <div class="ng-my-growth"><div class="ng-my-level-summary">${window.NGIdentity?.levelIconsHtml?.(identity) || ''}<span>等级成长 · ${esc(identity?.levelTitle || '新星')} Lv.${esc(identity?.level || 1)}</span></div><progress max="${esc(growth.target || 100)}" value="${esc(growth.current || 0)}" aria-label="距离下一等级的成长进度"></progress><small>${esc(growth.label || '签到、投稿与互动累积成长')} · 累计 ${Number(growth.total || 0).toLocaleString('zh-CN')} 成长值</small><div class="ng-my-growth-sources"><span>签到 ${Number(sources.checkIns || 0)} 天</span><span>审核通过投稿 ${Number(sources.approvedPosts || 0)} 篇</span><span>收到互动 ${Number(sources.interactions || 0)} 次</span><span>累计试玩盈利 ${Number(sources.trialPoints || 0).toLocaleString('zh-CN')} 积分</span></div></div>
        <div class="ng-my-checkin"><div><strong>每日试玩积分</strong><span>每天北京时间零点重置为 100,000，昨日余额不结转</span><small class="ng-my-streak">${streak ? `已连续签到 ${streak} 天` : '今日签到，开启连续成长'} · 签到不额外加分 · 连签 7 / 30 天解锁纪念徽章</small></div><button type="button" class="ng-community-button ng-community-button--primary" id="ng-my-checkin" ${member.checkIn?.status === 'CLAIMED' ? 'disabled' : ''}>${member.checkIn?.status === 'CLAIMED' ? '今日已签到' : '每日签到'}</button></div>
        <div class="ng-my-details">
          <div class="ng-my-detail"><b>当前可用积分</b><span>${Number(game?.balance ?? member.balance ?? 0).toLocaleString('zh-CN')}</span></div>
          <div class="ng-my-detail"><b>今日净赢</b><span style="color:${game && game.todayDelta >= 0 ? 'var(--success,#12a06a)' : 'var(--danger,#e54861)'}">${game ? Number(game.todayDelta || 0).toLocaleString('zh-CN') : '-'}</span></div>
          <div class="ng-my-detail"><b>今日局数</b><span>${game ? esc(game.todayRounds) + ' / ' + esc(game.dailyRoundCap) : '—'}</span></div>
        </div>
        ${identitySectionMarkup('badge', identity, identityBadges, member)}
        ${identitySectionMarkup('frame', identity, frames, member)}
        <details class="ng-my-account-details"><summary>账户信息</summary><div class="ng-my-account-content"><span>注册时间：${esc(fmtDate(member.createdAt))}</span><span>最近登录：${esc(fmtDate(member.lastLoginAt))}</span></div></details>
        <div class="ng-my-actions">
          <a class="ng-my-action ng-community-button" href="${esc(window.NGAppShell.siteAwareHref('/daily-lottery/'))}">我的彩票</a>
          <a class="ng-my-action ng-community-button" href="${esc(window.NGAppShell.siteAwareHref('/rank/'))}">战神榜${pendingRewards > 0 ? '<i class="ng-my-unread">' + pendingRewards + '</i>' : ''}</a>
          <a class="ng-my-action ng-community-button" href="${esc(window.NGAppShell.siteAwareHref('/notice/?tab=system'))}">消息中心${unread ? '<i class="ng-my-unread">' + unread + '</i>' : ''}</a>
          <button type="button" class="ng-my-action ng-community-button" id="ng-my-security">修改密码 / 密保</button>
        </div>
        ${results.some(result => result.status === 'rejected') ? '<p class="ng-my-data-note" role="status">部分账户数据暂时无法加载，可稍后刷新重试。</p>' : ''}
      </div>`;
        panel.setAttribute('aria-busy', 'false');
        $('ng-my-checkin').addEventListener('click', async (event) => {
            const button = event.currentTarget;
            if (button.disabled)
                return;
            button.disabled = true;
            button.textContent = '签到中…';
            try {
                const result = await api('/member/check-in', { method: 'POST', headers });
                window.NGToast?.(result.alreadyClaimed ? '今日已签到' : result.milestone ? `签到成功，解锁「${result.milestone}」` : `签到成功，连续签到 ${result.streak || 1} 天`, 'success');
                await syncMemberProfile();
            }
            catch (error) {
                button.disabled = false;
                button.textContent = '每日签到';
                window.NGToast?.(error.message || '签到失败，请稍后重试', 'error');
            }
        });
        $('ng-my-profile-edit')?.addEventListener('click', () => openProfileEditor(member, token));
        panel.querySelectorAll('[data-open-identity-chooser]').forEach((button) => button.addEventListener('click', () => {
            const kind = button.dataset.openIdentityChooser === 'badge' ? 'badge' : 'frame';
            openIdentityChooser(kind, member, identity, kind === 'badge' ? identityBadges : frames, token, button);
        }));
        $('ng-my-logout').addEventListener('click', async () => {
            const ok = window.NGConfirm ? await window.NGConfirm('退出后需要重新登录才能参与游戏与开奖。', { title: '退出登录' }) : window.confirm('确认退出当前登录？');
            if (!ok)
                return;
            if (window.NGMember.logout)
                await window.NGMember.logout().catch(() => undefined);
            window.location.reload();
        });
        const securityBtn = $('ng-my-security');
        if (securityBtn)
            securityBtn.addEventListener('click', () => {
                window.NGMember.openAuth('security');
            });
    }
    window.addEventListener('ng-member-change', (event) => {
        if (event.detail)
            load();
        else {
            renderSequence++;
            render(null, renderSequence);
        }
    });
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', load, { once: true });
    else
        load();
})();
