(() => {
  'use strict';
  const root = document.getElementById('ng-profile-content');
  if (!root) return;
  const handle = new URLSearchParams(location.search).get('p') || '';
  if (!/^p1_[A-Za-z0-9_-]{40,100}$/.test(handle)) {
    window.NGCommunity.state(root, 'empty', '资料不存在', '请从榜单或大舞台打开用户资料。');
    return;
  }
  window.NGCommunity.state(root, 'loading', '正在加载公开资料', '请稍候');
  window.NGCommunity.request('/public/members/' + encodeURIComponent(handle)).then((data) => {
    if (!data?.identity) throw new Error('资料暂不可用');
    document.title = `${data.identity.nickname} · 会员资料`;
    root.innerHTML = window.NGIdentity.profileHtml(data);
    root.setAttribute('aria-busy', 'false');
  }).catch((error) => window.NGCommunity.state(root, 'error', '资料暂时无法加载', error.message || '请稍后重试', () => location.reload()));
})();
