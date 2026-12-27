(() => {
    'use strict';
    if (window.__NG_SITE_ADMIN_MEMBER__)
        return;
    window.__NG_SITE_ADMIN_MEMBER__ = true;
    function authRequest(path, options = {}) {
        const Auth = window.NGControlAuth;
        if (!Auth)
            return Promise.reject(new Error('auth-unavailable'));
        return Auth.request('tenant', path, options);
    }
    function mountPanel() {
        const panel = document.createElement('div');
        panel.id = 'ng-site-member-features';
        panel.innerHTML = `
      <div class="ng-smf-panel" id="ng-smf-panel">
        <h3>会员奖励功能</h3>
        <label class="ng-smf-switch"><input type="checkbox" id="ng-smf-rank" checked> 战神榜</label>
        <label class="ng-smf-switch"><input type="checkbox" id="ng-smf-lottery" checked> 每日彩票</label>
        <p class="ng-smf-note">关闭后立即停止新参与，已产生的会员数据与奖励记录保留。</p>
        <button type="button" class="ng-smf-save" id="ng-smf-save">保存开关</button>
        <span class="ng-smf-status" id="ng-smf-status"></span>
      </div>`;
        document.body.appendChild(panel);
        loadState();
    }
    async function loadState() {
        try {
            const data = await authRequest('/api/site-admin/member-features');
            const rank = document.getElementById('ng-smf-rank');
            const lottery = document.getElementById('ng-smf-lottery');
            if (rank)
                rank.checked = data.rankEnabled !== false;
            if (lottery)
                lottery.checked = data.lotteryEnabled !== false;
        }
        catch { }
    }
    document.addEventListener('click', (event) => {
        if (event.target.closest('#ng-smf-save')) {
            const rank = document.getElementById('ng-smf-rank')?.checked;
            const lottery = document.getElementById('ng-smf-lottery')?.checked;
            authRequest('/api/site-admin/member-features', {
                method: 'PUT',
                body: JSON.stringify({ rankEnabled: rank, lotteryEnabled: lottery }),
            }).then((data) => {
                const status = document.getElementById('ng-smf-status');
                if (status)
                    status.textContent = '已保存：战神榜 ' + (data.rankEnabled ? '开启' : '关闭') + ' · 每日彩票 ' + (data.lotteryEnabled ? '开启' : '关闭');
            }).catch(() => {
                const status = document.getElementById('ng-smf-status');
                if (status)
                    status.textContent = '保存失败，请确认已登录子后台';
            });
        }
    });
    function injectMenu() {
        const candidates = document.querySelectorAll('.nav-item, .side-nav button, .menu-item, [data-view]');
        if (!candidates.length)
            return;
        const first = candidates[0];
        const menu = document.createElement('button');
        menu.type = 'button';
        menu.className = first.className;
        menu.textContent = '会员功能';
        menu.addEventListener('click', () => {
            const panel = document.getElementById('ng-smf-panel');
            if (panel)
                panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
        });
        first.parentElement?.appendChild(menu);
    }
    const styles = document.createElement('style');
    styles.textContent = `
    .ng-smf-panel { position:fixed; right:16px; bottom:16px; z-index:9900; width:min(320px,90vw); padding:16px; display:none; border:1px solid rgba(47,123,255,.3); border-radius:16px; background:var(--card,#fff); box-shadow:0 20px 50px rgba(16,24,40,.2); }
    .ng-smf-panel h3 { margin:0 0 10px; font-size:15px; }
    .ng-smf-switch { display:flex; gap:8px; align-items:center; margin:8px 0; font-size:13px; font-weight:700; }
    .ng-smf-note { color:var(--muted,#667085); font-size:11px; line-height:1.5; }
    .ng-smf-save { min-height:36px; padding:0 18px; color:#fff; font-weight:800; border-radius:10px; border:0; background:linear-gradient(110deg,#2f6bff,#68a4ff); cursor:pointer; }
    .ng-smf-status { display:block; margin-top:8px; color:var(--success,#12a06a); font-size:12px; }
  `;
    document.head.appendChild(styles);
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', () => { injectMenu(); mountPanel(); }, { once: true });
    else {
        injectMenu();
        mountPanel();
    }
})();
