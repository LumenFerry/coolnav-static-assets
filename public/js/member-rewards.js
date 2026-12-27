(() => {
  'use strict';
  if (window.NGMemberRewards) return;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const apiBase = () => (window.__NAV_CONFIG__?.API_BASE_URL || '/api');
  const labels = { BADGE: '徽章奖励', CASH: '现金奖励', PLATFORM_BONUS: '平台彩金', AVATAR_FRAME: '头像框奖励' };
  const statuses = { CLAIMABLE: '待领取', SUBMITTED: '资料已提交，等待审核', FULFILLED: '已发放', REJECTED: '资料未通过，请修改后重新提交', CLAIMED: '已到账' };
  let activeModal = null;

  function action(reward) {
    if (reward.status === 'SUBMITTED') return '<span class="ng-member-reward-status is-pending">待审核</span>';
    if (reward.status === 'FULFILLED') return '<span class="ng-member-reward-status is-done">已发放</span>';
    if (reward.status === 'CLAIMED') return '<span class="ng-member-reward-status is-done">已到账</span>';
    if (reward.rewardType === 'AVATAR_FRAME') return '<span class="ng-member-reward-status is-done">已发到会员账户</span>';
    const text = reward.status === 'REJECTED' ? '修改领取资料' : reward.rewardType === 'CASH' ? '提交收款资料' : reward.rewardType === 'PLATFORM_BONUS' ? '填写平台账户' : '领取徽章';
    return `<button type="button" class="ng-member-reward-action ng-community-button ng-community-button--primary" data-member-reward="${esc(reward.id)}">${text}</button>`;
  }

  function row(reward) {
    const payload = reward.rewardPayload || {};
    const amount = payload.amount ? `<span class="ng-member-reward-amount">${esc(payload.amount)} 元</span>` : '';
    const note = reward.status === 'REJECTED' && reward.reviewNote ? `<div class="ng-member-reward-note">驳回原因：${esc(reward.reviewNote)}</div>` : '';
    return `<div class="ng-member-reward-row" data-reward-row="${esc(reward.id)}"><div class="ng-member-reward-copy"><small>${esc(labels[reward.rewardType] || '奖励')}</small><strong>${esc(reward.title)}</strong>${amount}<span>${esc(reward.detail || '')}</span>${note}</div>${action(reward)}</div>`;
  }

  async function json(path, options = {}) {
    const authToken = window.NGMember.getToken();
    const response = await fetch(apiBase() + path, {
      ...options,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken, ...(options.headers || {}) },
    });
    const payload = await response.json().catch(() => null);
    if (response.status === 401) window.NGMember?.expireSession?.(authToken);
    if (!response.ok || payload === null) throw new Error(typeof payload?.message === 'string' ? payload.message : response.status === 401 ? '登录已失效，请重新登录' : '提交失败，请稍后重试');
    return payload;
  }

  function close() {
    if (!activeModal) return;
    const { node, previous, overflow, onKey } = activeModal;
    activeModal = null;
    if (onKey) document.removeEventListener('keydown', onKey);
    if (window.NGMotion) window.NGMotion.remove(node);
    else node.remove();
    document.body.style.overflow = overflow;
    previous?.focus?.();
  }

  async function open(reward, onComplete, trigger) {
    if (reward.rewardType === 'BADGE') {
      trigger.disabled = true;
      try {
        await json('/member/rewards/' + encodeURIComponent(reward.id) + '/submit', { method: 'POST', body: '{}' });
        window.NGToast?.('奖励已到账', 'success');
        await window.NGMember?.refresh?.();
        onComplete?.();
      } catch (error) { trigger.disabled = false; window.NGToast?.(error.message || '领取失败', 'error'); }
      return;
    }
    close();
    const overlay = document.createElement('div');
    overlay.className = 'ng-member-reward-overlay';
    overlay.innerHTML = `<section class="ng-member-reward-modal" role="dialog" aria-modal="true" aria-labelledby="ngRewardTitle"><button type="button" class="ng-member-reward-close" aria-label="关闭"></button><div class="ng-member-reward-modal-head"><small>${esc(labels[reward.rewardType] || '领取奖励')}</small><h2 id="ngRewardTitle">${esc(reward.title)}</h2><p>${reward.rewardType === 'CASH' ? '填写收款账户并上传对应收款二维码，提交后由总控审核发放。' : '平台仅可选择当前推荐平台页面正在显示的平台，提交后由总控审核发放。'}</p></div><form class="ng-member-reward-form"><div class="ng-member-reward-fields"></div><button type="submit" class="ng-community-button ng-community-button--primary ng-member-reward-submit">确认提交</button><p class="ng-member-reward-feedback" role="status"></p></form></section>`;
    document.body.appendChild(overlay);
    const fields = overlay.querySelector('.ng-member-reward-fields');
    if (reward.rewardType === 'CASH') {
      fields.innerHTML = '<label>收款账户<input name="account" maxlength="120" autocomplete="off" placeholder="请输入收款账户或收款人信息" required></label><label>收款二维码<input name="qr" type="file" accept="image/jpeg,image/png,image/webp" required><small>支持 JPG、PNG、WebP，最大 5MB；系统会自动压缩。</small></label>';
    } else {
      fields.innerHTML = '<label>推荐平台<select name="platformId" required><option value="">正在加载平台…</option></select></label><label>平台会员账户<input name="memberAccount" maxlength="120" autocomplete="off" placeholder="请输入该平台会员账户" required></label>';
      try {
        const data = await json('/member/rewards/platforms');
        const select = fields.querySelector('select');
        select.innerHTML = '<option value="">请选择推荐平台</option>' + (data.items || []).map((item) => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('');
        if (!data.items?.length) select.innerHTML = '<option value="">当前没有可领取彩金的平台</option>';
      } catch (error) { fields.querySelector('select').innerHTML = '<option value="">平台加载失败，请关闭后重试</option>'; }
    }
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event) => { if (event.key === 'Escape') close(); };
    activeModal = { node: overlay, previous: trigger, overflow, onKey };
    overlay.querySelector('.ng-member-reward-close').addEventListener('click', close);
    overlay.addEventListener('click', (event) => { if (event.target === overlay) close(); });
    document.addEventListener('keydown', onKey);
    overlay.querySelector('input,select')?.focus();
    overlay.querySelector('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('.ng-member-reward-submit');
      const feedback = form.querySelector('.ng-member-reward-feedback');
      if (button.disabled) return;
      button.disabled = true; button.textContent = '提交中…'; feedback.textContent = '';
      try {
        let body;
        if (reward.rewardType === 'CASH') {
          const file = form.elements.qr.files?.[0];
          if (!file) throw new Error('请选择收款二维码');
          const data = new FormData(); data.append('file', file);
          const authToken = window.NGMember.getToken();
          const upload = await fetch(apiBase() + '/member/rewards/qr-upload', { method: 'POST', headers: { Authorization: 'Bearer ' + authToken, Accept: 'application/json' }, body: data });
          const uploaded = await upload.json().catch(() => null);
          if (upload.status === 401) window.NGMember?.expireSession?.(authToken);
          if (!upload.ok || !uploaded?.token) throw new Error(uploaded?.message || '二维码上传失败');
          body = { account: form.elements.account.value.trim(), qrToken: uploaded.token };
        } else {
          body = { platformId: form.elements.platformId.value, memberAccount: form.elements.memberAccount.value.trim() };
        }
        await json('/member/rewards/' + encodeURIComponent(reward.id) + '/submit', { method: 'POST', body: JSON.stringify(body) });
        window.NGToast?.('领取资料已提交，请等待审核', 'success');
        close(); onComplete?.();
      } catch (error) { feedback.textContent = error.message || '提交失败，请重试'; button.disabled = false; button.textContent = '确认提交'; }
    });
  }

  function bind(root, rewards, onComplete) {
    const map = new Map((rewards || []).map((reward) => [String(reward.id), reward]));
    root.querySelectorAll('[data-member-reward]').forEach((button) => button.addEventListener('click', () => {
      const reward = map.get(button.dataset.memberReward);
      if (reward) open(reward, onComplete, button);
    }));
  }

  window.NGMemberRewards = Object.freeze({ row, bind, close, statuses });
})();
