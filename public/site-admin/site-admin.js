(async function () {
  'use strict';

  var Data = window.NGControlData;
  var Auth = window.NGControlAuth;
  function ensurePanelLoader() {
    if (window.NGAdminPanelLoader) return Promise.resolve();
    // Recover a dependency missing from cached HTML during an incremental release.
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      var timer = setTimeout(function () { script.remove(); reject(new Error('功能模块加载超时')); }, 15000);
      script.src = '/admin-shared/admin-panel-loader.js?v=perf-20261001-r1-h9638144f42f0';
      script.onload = function () { clearTimeout(timer); window.NGAdminPanelLoader ? resolve() : reject(new Error('功能模块未就绪')); };
      script.onerror = function () { clearTimeout(timer); script.remove(); reject(new Error('功能模块加载失败')); };
      document.head.appendChild(script);
    });
  }
  var state;
  if (!Auth || !Auth.rawTenantSession()) { location.replace('/site-admin/login.html'); return; }
  try { await ensurePanelLoader(); state = await Data.bootstrapTenant({ deferPanels: true }); }
  catch (error) {
    if (!Auth.rawTenantSession() || (Auth.shouldReturnToLogin && Auth.shouldReturnToLogin('tenant', error))) {
      Auth && Auth.logoutTenant();
      location.replace('/site-admin/login.html?expired=1');
      return;
    }
    var startupError = document.getElementById('siteAdminApp');
    if (startupError) {
      startupError.replaceChildren();
      var errorPanel = document.createElement('section');
      errorPanel.className = 'panel empty-state admin-startup-error';
      var errorTitle = document.createElement('strong');
      errorTitle.textContent = '子后台数据暂时加载失败';
      var errorText = document.createElement('p');
      errorText.textContent = Auth.startupErrorMessage ? Auth.startupErrorMessage(error) : '暂时无法读取后台数据，登录状态未清除。请稍候重新加载。';
      var retryButton = document.createElement('button');
      retryButton.className = 'button primary';
      retryButton.type = 'button';
      retryButton.textContent = '重新加载';
      retryButton.addEventListener('click', function () { location.reload(); });
      errorPanel.append(errorTitle, errorText, retryButton);
      startupError.append(errorPanel);
    }
    return;
  }
  var access = Auth && Auth.tenantSession(state);
  var activeView = location.hash.replace('#', '') || 'dashboard';
  var toastTimer = 0;
  var siteNotificationPollTimer = 0;
  var announcementMediaEditor = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>'"]/g, function (char) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]; });
  }
  function fmt(value) { return Data.formatNumber(value); }
  var RECOMMENDATION_PLATFORM_REJECT_MESSAGE = '该平台不在推荐平台允许范围内，暂不支持上传。';
  var RECOMMENDATION_PLATFORM_BLOCK_MESSAGE = '该平台命中推荐平台黑名单，暂不支持上传。';
  function recommendationComparable(value) {
    return window.NGRecommendationPolicy ? window.NGRecommendationPolicy.recommendationComparable(value) : '';
  }
  function recommendationKeywords() {
    return (Array.isArray(site.recommendationKeywords) ? site.recommendationKeywords : []).map(function (item) { return String(item || '').trim(); }).filter(Boolean);
  }
  function recommendationBlockedKeywords() {
    return (Array.isArray(site.recommendationBlockedKeywords) ? site.recommendationBlockedKeywords : []).map(function (item) { return String(item || '').trim(); }).filter(Boolean);
  }
  function recommendationPlatformAllowed(name) {
    return Boolean(window.NGRecommendationPolicy && window.NGRecommendationPolicy.isAllowedRecommendationName(name, recommendationKeywords()));
  }
  function recommendationPlatformBlocked(platform) {
    if (!window.NGRecommendationPolicy) return true;
    if (window.NGRecommendationPolicy.isGlobalRecommendationName(platform.name)) return false;
    return Boolean(window.NGRecommendationPolicy.findRecommendationBlacklistKeyword([platform.name, platform.description, platform.ctaText, platform.tag].map(recommendationComparable).join(''), recommendationBlockedKeywords()));
  }
  function externalLink(value) {
    var raw = String(value || '').trim();
    if (!raw) return '';
    try {
      var parsed = new URL(raw);
      if (!/^https?:$/i.test(parsed.protocol) || parsed.username || parsed.password) return '';
      return parsed.toString();
    } catch (error) { return ''; }
  }

  if (!access) {
    location.replace('/site-admin/login.html');
    return;
  }

  var tenant = access.tenant;
  var site = access.site;
  var panels = window.NGAdminPanelLoader('tenant', {
    stats: { path: '/api/site-admin/stats', apply: function (value) {
      refreshAccess();
      if (!value.site || value.site.code !== site.id || !value.metadata) throw new Error('统计站点不匹配');
      site.analytics = value; site.stats = value.stats; site.trend = value.trend; site.sources = value.sources;
    } },
    links: { path: '/api/site-admin/link-health', apply: function (value) { refreshAccess(); site.linkHealth = Array.isArray(value) ? value : []; } },
    notifications: { path: '/api/site-admin/telegram-notifications', apply: function (value) { refreshAccess(); site.notifications = value; } },
  }, function (key) {
    if (key === '*') { panels.load(tenantPanelKeys(activeView)); return; }
    var page = document.querySelector('[data-page="' + activeView + '"]');
    if (!page) return;
    if (page.dataset.panelWaiting === 'true') renderPage(activeView);
    if (activeView === 'dashboard') {
      if (key === 'stats') {
        var visitCard = page.querySelector('[data-dashboard-visits]');
        if (visitCard) visitCard.innerHTML = dashboardVisits();
      }
      if (key === 'notifications') page.querySelectorAll('[data-panel-placeholder="notifications"]').forEach(function (node) { node.outerHTML = renderSiteNotifications(); });
    }
  });
  function tenantPanelKeys(view) { return view === 'dashboard' ? ['stats', 'notifications'] : view === 'analytics' ? ['stats', 'links'] : []; }
  function dashboardVisits() {
    return panels.status('stats') === 'ready' ? statCard('今日访问', fmt(site.stats.today), '仅当前网站', '访', '#fff5df', '#e79a22') : panels.placeholder('stats', '今日访问');
  }
  document.addEventListener('click', function (event) {
    var retry = event.target.closest('[data-panel-retry]');
    if (retry) panels.load([retry.dataset.panelRetry], true);
  });
  var titles = {
    dashboard: ['内容工作台', '管理当前网站可编辑的内容与品牌素材'],
    content: ['页面内容', '修改当前网站的标题、公告与基础文字'],
    platforms: ['推荐平台', '添加、修改或删除当前网站的推荐平台'],
    banners: ['轮播图管理', '维护首页轮播素材、状态与顺序'],
    brandLogo: ['导航站 Logo', '分别设置导航站日间与黑夜品牌 Logo'],
    lineBrand: ['线路站与图标', '设置线路检测页日间/黑夜 Logo 与浏览器 favicon'],
    homePopup: ['首页广告弹窗', '统一执行内容发布审核'],
    serviceContacts: ['在线客服', '维护客服展示与联系方式'],
    announcements: ['官方公告', '仅在消息中心展示，不同步到首页滚动公告'],
    scrollingAnnouncements: ['滚动公告文字', '独立设置首页单行滚动文字，与官方公告分开'],
    
    analytics: ['本站访问统计', '只查看当前账号所属网站的访问数据'],
    themeSettings: ['主题与显示', '设置当前网站主题、黑白模式与动效等级'],
    accountSecurity: ['账号安全', '修改当前子后台账号的登录密码'],
  };

  function showToast(message) {
    var toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.classList.remove('is-visible'); }, 2500);
  }
  function persist(message, options) {
    if (message) showToast('正在保存…');
    return Data.save(state, options).then(function (result) {
      window.dispatchEvent(new CustomEvent('admin:save-success'));
      try { window.localStorage.setItem('ng-site-config-updated', JSON.stringify({ siteId: site.id, updatedAt: Date.now() })); } catch (error) {}
      if (message) showToast(message);
      return result;
    }).catch(function (error) {
      showToast(error.message || '服务器保存失败');
      window.dispatchEvent(new CustomEvent('admin:save-error', { detail: { message: error.message || '服务器保存失败' } }));
      return Data.bootstrapTenant().then(function (nextState) {
        state = nextState;
        refreshAccess();
        renderAll();
        return null;
      }).catch(function () { return null; });
    });
  }
  function refreshAccess() {
    state = Data.load();
    var refreshed = Auth.tenantSession(state);
    if (refreshed) { tenant = refreshed.tenant; site = refreshed.site; }
    else { Auth.logoutTenant(); location.replace('/site-admin/login.html'); }
  }

  function sourceList() {
    var sources = Array.isArray(site.sources) ? site.sources : [];
    if (!sources.length) return '<div class="empty-state">今天暂无来源数据</div>';
    return '<div class="source-list">' + site.sources.map(function (source) { return '<div class="source-row"><span class="source-name">' + escapeHtml(source.name) + '</span><span class="mini-track"><i style="width:' + Number(source.value || 0) + '%;background:' + escapeHtml(source.color || '#3268f3') + '"></i></span><span class="source-value">' + Number(source.value || 0) + '%</span></div>'; }).join('') + '</div>';
  }

  function barChart() {
    var values = Array.isArray(site.trend) ? site.trend : [];
    var max = Math.max.apply(null, values.concat([1]));
    return '<div class="chart-area"><div class="bar-chart">' + values.map(function (value) { return '<div class="bar-group"><i class="bar" data-value="' + fmt(Number(value || 0)) + '" style="height:' + (Number(value || 0) > 0 ? Math.max(2, Math.round(Number(value || 0) / max * 100)) : 0) + '%"></i></div>'; }).join('') + '</div><div class="chart-labels"><span>13 天前</span><span>7 天前</span><span>今天</span></div></div>';
  }

  function statCard(label, value, foot, icon, wash, color) {
    return '<article class="stat-card" style="--card-wash:' + wash + ';--card-color:' + color + '"><div class="stat-head"><span>' + label + '</span><i class="stat-icon">' + icon + '</i></div><strong>' + value + '</strong><div class="stat-foot"><span class="trend-up">●</span>' + foot + '</div></article>';
  }

  function renderDashboard() {
    var visiblePlatforms = site.recommendedPlatforms.filter(function (item) { return item.enabled !== false; }).length;
    var visibleBanners = site.banners.filter(function (item) { return item.enabled !== false; }).length;
    return '<section class="tenant-hero"><div><span class="eyebrow">SITE CONTENT</span><h1>' + escapeHtml(site.name) + '</h1><p>推荐平台、轮播图、Logo、客服和页面文字统一维护</p></div><div class="online-orb"><strong>' + (visiblePlatforms + visibleBanners) + '</strong><span>展示内容</span></div></section><section class="stat-grid">' + statCard('推荐平台', visiblePlatforms, '导航站显示中', '荐', '#edf3ff', '#3268f3') + statCard('轮播图片', visibleBanners, '已启用素材', '图', '#f3efff', '#7255e9') + '<div data-dashboard-visits>' + dashboardVisits() + '</div>' + '</section><section class="grid-even"><article class="panel form-panel"><div class="panel-title"><strong>常用管理入口</strong><span>快速进入本站内容与数据</span></div><div class="content-shortcuts"><button class="button soft" data-view="platforms">推荐平台</button><button class="button soft" data-view="banners">轮播图</button><button class="button soft" data-view="brandLogo">导航站 Logo</button><button class="button soft" data-view="lineBrand">线路站与图标</button><button class="button soft" data-view="serviceContacts">在线客服</button><button class="button soft" data-view="analytics">访问统计</button></div></article><details class="panel form-panel tenant-permissions"><summary>本站权限 · 由总控分配</summary><div class="activity-list"><div class="activity-item"><span class="nav-icon">站</span><div class="activity-copy"><strong>可查看</strong><span>当前网站的访问量、来源、趋势和访问质量</span></div></div><div class="activity-item"><span class="nav-icon">禁</span><div class="activity-copy"><strong>不可操作</strong><span>主域名、子域名、线路和视频采集</span></div></div></div></details></section>';
  }

  function renderContent() {
    var c = site.content;
    return '<div class="page-tools"><div><h2>页面内容</h2><p>仅修改当前网站；滚动文字与官方公告请在各自菜单独立维护。</p></div><a class="button soft" href="' + escapeHtml(Data.tenantPreviewUrl(site, '/home/')) + '" target="_blank" rel="noopener noreferrer">预览导航站</a></div><article class="panel form-panel"><form id="tenantContentForm"><div class="form-grid"><div class="field"><label>浏览器标题</label><input name="siteTitle" value="' + escapeHtml(c.siteTitle) + '" required /></div><div class="field"><label>首页主标题</label><input name="heroTitle" value="' + escapeHtml(c.heroTitle) + '" required /></div><div class="field full"><label>首页副标题</label><input name="heroSubtitle" value="' + escapeHtml(c.heroSubtitle) + '" /></div></div><div class="form-actions"><button class="button" type="reset">取消修改</button><button class="button primary" type="submit">保存当前网站内容</button></div></form></article>';
  }

  function renderPlatforms() {
    var rows = site.recommendedPlatforms.slice().sort(Data.comparePlatforms);
    return '<div class="page-tools"><div><h2>推荐平台</h2><p>管理本站推荐平台的名称、图标、跳转链接、置顶、排序与显示状态；置顶优先，同为置顶按排序数字从小到大。</p></div><div class="tool-actions"><a class="button soft" href="' + escapeHtml(Data.tenantPreviewUrl(site, '/home/')) + '" target="_blank" rel="noopener noreferrer">预览导航站</a><button class="button primary" data-action="add-item" data-item-type="platform">＋ 添加平台</button></div></div><article class="panel"><div class="table-wrap"><table class="data-table"><thead><tr><th>平台</th><th>说明</th><th>跳转链接</th><th>标签</th><th>排序</th><th>状态</th><th>操作</th></tr></thead><tbody>' + rows.map(function (item) { return '<tr><td><div class="site-cell"><span class="asset-thumb"><img src="' + escapeHtml(item.logo || '/static/home/img/default-logo.svg') + '" alt="" /></span><span><strong>' + escapeHtml(item.name) + '</strong><span>' + escapeHtml(item.id) + '</span></span></div></td><td>' + escapeHtml(item.description || '—') + '</td><td class="link-cell">' + escapeHtml(item.url || '—') + '</td><td>' + escapeHtml(item.tag || '—') + '</td><td>' + (item.pinned === true ? '<span class="status active">置顶</span> ' : '') + Number(item.sort || 0) + '</td><td><span class="status ' + (item.enabled ? 'active' : 'disabled') + '">' + (item.enabled ? '显示中' : '已隐藏') + '</span></td><td><div class="row-actions"><button class="button small soft" data-action="edit-item" data-item-type="platform" data-item-id="' + escapeHtml(item.id) + '">修改</button><button class="button small danger" data-action="delete-item" data-item-type="platform" data-item-id="' + escapeHtml(item.id) + '">删除</button></div></td></tr>'; }).join('') + '</tbody></table></div>' + (rows.length ? '' : '<div class="empty-state"><strong>暂无推荐平台</strong>点击“添加平台”创建第一条内容。</div>') + '</article>';
  }



  function renderHomePopupEditor() {
    var popup = site.homePopup || {};
    var preview = popup.image || '/static/home/img/default-logo.svg';
    return '<article class="panel form-panel home-popup-editor"><form id="homePopupForm"><div class="panel-title" style="margin-bottom:18px"><strong>进入首页广告弹窗</strong><span>支持图片、可点击链接、**加粗**、[red]标红[/red]与展示频率；仅允许安全的 http/https 链接。</span></div><div class="form-grid"><label class="check-field full"><input name="enabled" type="checkbox" ' + (popup.enabled === true ? 'checked' : '') + ' />启用进入首页广告弹窗</label><div class="field"><label>弹窗模板</label><select name="template"><option value="notice" ' + (!popup.template || popup.template === 'notice' ? 'selected' : '') + '>公告通知</option><option value="image" ' + (popup.template === 'image' ? 'selected' : '') + '>图片海报</option><option value="reward" ' + (popup.template === 'reward' ? 'selected' : '') + '>奖励活动</option><option value="urgent" ' + (popup.template === 'urgent' ? 'selected' : '') + '>重要提醒</option></select></div><div class="field"><label>广告标题</label><input name="title" maxlength="120" value="' + escapeHtml(popup.title || '') + '" placeholder="例如：最新活动公告" /></div><div class="field"><label>标题颜色</label><div class="color-control"><input name="titleColor" type="color" value="' + escapeHtml(popup.titleColor || '#17233a') + '" /><input name="titleColorText" value="' + escapeHtml(popup.titleColor || '#17233a') + '" maxlength="7" aria-label="标题颜色十六进制值" /></div></div><div class="field full"><label>广告正文</label><textarea name="content" rows="5" maxlength="1200" placeholder="支持 [文字](https://example.com)、**加粗**、[red]标红[/red]">' + escapeHtml(popup.content || '') + '</textarea><span class="field-hint">正文支持 Markdown 链接、**加粗**、[red]标红[/red]；保存后链接可直接点击。</span></div><div class="field"><label>正文颜色</label><div class="color-control"><input name="textColor" type="color" value="' + escapeHtml(popup.textColor || '#5f6f87') + '" /><input name="textColorText" value="' + escapeHtml(popup.textColor || '#5f6f87') + '" maxlength="7" aria-label="正文颜色十六进制值" /></div></div><div class="field"><label>展示频率</label><select name="frequency"><option value="session" ' + (popup.frequency !== 'always' && popup.frequency !== 'daily' ? 'selected' : '') + '>每个浏览会话一次</option><option value="daily" ' + (popup.frequency === 'daily' ? 'selected' : '') + '>每位访客每天一次</option><option value="always" ' + (popup.frequency === 'always' ? 'selected' : '') + '>每次进入首页</option></select></div><div class="field full"><label>广告图片地址</label><input id="homePopupImageInput" name="image" value="' + escapeHtml(popup.image || '') + '" placeholder="https://... 或上传图片" /><span class="field-hint">建议使用 WebP、JPG 或 PNG；弹窗会完整显示图片，不裁剪。</span><label class="button small upload-button">上传广告图片<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-image-target="homePopupImageInput" data-preview-target="homePopupImagePreview" hidden /></label><div class="inline-image-preview home-popup-preview"><img id="homePopupImagePreview" src="' + escapeHtml(preview) + '" alt="首页广告弹窗图片预览" /></div></div><label class="check-field"><input name="closeOnBackdrop" type="checkbox" ' + (popup.closeOnBackdrop !== false ? 'checked' : '') + ' />点击弹窗外区域可关闭</label></div><div class="form-actions"><button class="button" type="reset">取消修改</button><button class="button primary" type="submit">保存首页弹窗</button></div></form></article>';
  }

  function renderBrandLogo() {
    var logo = site.brandLogo || {};
    var lightPreview = logo.light || '/static/home/img/default-logo.svg';
    var darkPreview = logo.dark || logo.light || '/static/home/img/default-logo.svg';
    return '<div class="page-tools"><div><h2>导航站 Logo</h2><p>日间与黑夜品牌素材独立维护，不再与轮播图和首页弹窗挤在同一页。</p></div><a class="button soft" href="' + escapeHtml(Data.tenantPreviewUrl(site, '/home/')) + '" target="_blank" rel="noopener noreferrer">预览导航站</a></div>' +
      '<article class="panel form-panel"><form id="logoForm"><div class="panel-title" style="margin-bottom:18px"><strong>品牌 Logo</strong><span>建议使用透明 PNG，日间与黑夜模式可分别配置</span></div><div class="logo-editor-grid"><div class="upload-card"><span class="upload-label">日间模式 Logo</span><div class="logo-preview light"><img id="lightLogoPreview" src="' + escapeHtml(lightPreview) + '" alt="日间 Logo 预览" /></div><div class="field"><label>图片地址</label><input id="lightLogoInput" name="light" value="' + escapeHtml(logo.light || '') + '" placeholder="https://... 或 /upload/logo.png" /></div><label class="button small upload-button">上传图片<input type="file" accept="image/png,image/jpeg,image/webp,image/avif" data-image-target="lightLogoInput" data-preview-target="lightLogoPreview" hidden /></label></div><div class="upload-card"><span class="upload-label">黑夜模式 Logo</span><div class="logo-preview dark"><img id="darkLogoPreview" src="' + escapeHtml(darkPreview) + '" alt="黑夜 Logo 预览" /></div><div class="field"><label>图片地址</label><input id="darkLogoInput" name="dark" value="' + escapeHtml(logo.dark || '') + '" placeholder="https://... 或 /upload/logo-dark.png" /></div><label class="button small upload-button">上传图片<input type="file" accept="image/png,image/jpeg,image/webp,image/avif" data-image-target="darkLogoInput" data-preview-target="darkLogoPreview" hidden /></label></div></div><div class="form-actions"><button class="button primary" type="submit">保存 Logo</button></div></form></article>';
  }

  function renderBanners() {
    var banners = site.banners || [];
    return '<div class="page-tools"><div><h2>轮播图管理</h2><p>维护首页轮播素材、排序与显示状态；可显式关联本站平台，使用平台当前链接跳转。</p></div><div class="tool-actions"><a class="button soft" href="' + escapeHtml(Data.tenantPreviewUrl(site, '/home/')) + '" target="_blank" rel="noopener noreferrer">预览导航站</a><button class="button primary" data-action="add-item" data-item-type="banner">＋ 添加轮播图</button></div></div>' +
      '<article class="panel"><header class="panel-head"><div class="panel-title"><strong>轮播素材</strong><span>当前共 ' + banners.length + ' 张</span></div></header><div class="banner-list">' + banners.map(function (banner) { return '<article class="banner-manage-card"><img src="' + escapeHtml(banner.image) + '" alt="" /><div><strong>' + escapeHtml(banner.title || '未命名轮播图') + '</strong><span>' + (banner.action && banner.action.type === 'platform' ? '关联本站平台跳转' : '仅展示图片') + '</span></div><span class="status ' + (banner.enabled ? 'active' : 'disabled') + '">' + (banner.enabled ? '显示中' : '已隐藏') + '</span><div class="row-actions"><button class="button small soft" data-action="edit-item" data-item-type="banner" data-item-id="' + escapeHtml(banner.id) + '">修改</button><button class="button small danger" data-action="delete-item" data-item-type="banner" data-item-id="' + escapeHtml(banner.id) + '">删除</button></div></article>'; }).join('') + (banners.length ? '' : '<div class="empty-state"><strong>暂无轮播图</strong>请添加至少一张首页轮播图。</div>') + '</div></article>';
  }

  function renderHomePopup() {
    return '<div class="page-tools"><div><h2>首页广告弹窗</h2><p>弹窗模板、图片、文案、颜色和频率集中在当前页面管理。</p></div><a class="button soft" href="' + escapeHtml(Data.tenantPreviewUrl(site, '/home/')) + '" target="_blank" rel="noopener noreferrer">预览导航站</a></div>' + renderHomePopupEditor();
  }

  function renderLineBrand() {
    var logo = site.brandLogo || {};
    var content = site.content || {};
    var favicon = escapeHtml(logo.favicon || '/static/home/img/default-favicon.svg');
    var lineLight = escapeHtml(content.lineLogoLight || '/static/home/img/default-favicon.svg');
    var lineDark = escapeHtml(content.lineLogoDark || content.lineLogoLight || '/static/home/img/default-favicon.svg');
    var preview = site.mainDomain ? '<a class="button soft" href="https://' + escapeHtml(site.mainDomain) + '/" target="_blank" rel="noopener noreferrer">预览线路站</a>' : '<span class="permission-scope">尚未绑定线路域名</span>';
    return '<div class="page-tools"><div><h2>线路站 Logo 与 favicon</h2><p>单独管理线路检测页品牌图标；保存后线路站和导航站浏览器标签同步更新。</p></div>' + preview + '</div><article class="panel form-panel line-brand-form"><form id="lineBrandForm"><div class="panel-title" style="margin-bottom:18px"><strong>线路检测页 Logo</strong><span>建议上传 1:1 透明 PNG；日间和黑夜模式可分别设置，黑夜 Logo 留空时沿用日间 Logo。</span></div><div class="logo-editor-grid line-logo-editor"><div class="upload-card"><span class="upload-label">线路站日间 Logo</span><div class="logo-preview light line-logo-preview"><img id="lineLightLogoPreview" src="' + lineLight + '" alt="线路站日间 Logo 预览" /></div><div class="field"><label>图片地址</label><input id="lineLightLogoInput" name="lineLight" value="' + escapeHtml(content.lineLogoLight || '') + '" placeholder="建议上传正方形透明图片" /></div><label class="button small upload-button">上传日间 Logo<input type="file" accept="image/png,image/jpeg,image/webp" data-image-target="lineLightLogoInput" data-preview-target="lineLightLogoPreview" hidden /></label></div><div class="upload-card"><span class="upload-label">线路站黑夜 Logo</span><div class="logo-preview dark line-logo-preview"><img id="lineDarkLogoPreview" src="' + lineDark + '" alt="线路站黑夜 Logo 预览" /></div><div class="field"><label>图片地址</label><input id="lineDarkLogoInput" name="lineDark" value="' + escapeHtml(content.lineLogoDark || '') + '" placeholder="深色背景下清晰的透明图片；留空则沿用日间 Logo" /></div><label class="button small upload-button">上传黑夜 Logo<input type="file" accept="image/png,image/jpeg,image/webp" data-image-target="lineDarkLogoInput" data-preview-target="lineDarkLogoPreview" hidden /></label></div></div><div class="panel-title line-logo-title"><strong>favicon 浏览器小图标</strong><span>用于线路站和导航站的浏览器标签、收藏夹与快捷方式。</span></div><div class="favicon-editor-row"><div class="favicon-preview"><img id="faviconPreview" src="' + favicon + '" alt="favicon 预览" /></div><div class="field"><label>favicon 图片地址</label><input id="faviconInput" name="favicon" value="' + favicon + '" placeholder="建议使用正方形 PNG 或 WebP" /><span class="field-hint">推荐 64×64 或 128×128，保存后无需重新部署线路站。</span></div><label class="button small upload-button">上传 favicon<input type="file" accept="image/png,image/jpeg,image/webp" data-image-target="faviconInput" data-preview-target="faviconPreview" hidden /></label></div><div class="form-actions"><button class="button primary" type="submit">保存线路站 Logo 与 favicon</button></div></form></article>';
  }

  function renderServiceContacts() {
    var rows = (site.services || []).slice().sort(function (a, b) { return Number(a.sort || 0) - Number(b.sort || 0); });
    var mode = (site.serviceSettings || {}).mode || 'sequence';
    return '<div class="page-tools"><div><h2>在线客服</h2><p>单独维护客服联系方式、在线状态、默认项与展示顺序。</p></div><a class="button soft" href="' + escapeHtml(Data.tenantPreviewUrl(site, '/home/')) + '" target="_blank" rel="noopener noreferrer">预览导航站</a></div>' +
      '<article class="panel"><header class="panel-head"><div class="panel-title"><strong>客服列表</strong><span>当前共 ' + rows.length + ' 个</span></div><div class="tool-actions"><form id="serviceModeForm" class="inline-form"><label>展示方式 <select name="mode"><option value="sequence" ' + (mode === 'sequence' ? 'selected' : '') + '>按顺序</option><option value="default" ' + (mode === 'default' ? 'selected' : '') + '>默认客服优先</option><option value="random" ' + (mode === 'random' ? 'selected' : '') + '>随机排序</option><option value="round-robin" ' + (mode === 'round-robin' ? 'selected' : '') + '>轮询排序</option></select></label><button class="button small soft" type="submit">保存方式</button></form><button class="button small primary" data-action="add-item" data-item-type="service">＋ 添加客服</button></div></header><div class="table-wrap"><table class="data-table"><thead><tr><th>客服</th><th>说明</th><th>联系方式</th><th>在线状态</th><th>排序</th><th>显示</th><th>操作</th></tr></thead><tbody>' + rows.map(function (service) { return '<tr><td><div class="site-cell"><span class="asset-thumb tool-thumb">' + (service.logo ? '<img src="' + escapeHtml(service.logo) + '" alt="" />' : escapeHtml((service.name || '客').slice(0, 1))) + '</span><span><strong>' + escapeHtml(service.name || '未命名客服') + (service.isDefault ? ' · 默认' : '') + '</strong><span>' + escapeHtml(service.id || '') + '</span></span></div></td><td>' + escapeHtml(service.subtitle || '—') + '</td><td class="link-cell">' + escapeHtml(service.link || service.contact || service.copyText || '—') + '</td><td>' + escapeHtml({ online: '在线', away: '暂离', offline: '离线' }[service.onlineStatus] || '在线') + '</td><td>' + Number(service.sort || 0) + '</td><td><span class="status ' + (service.enabled !== false ? 'active' : 'disabled') + '">' + (service.enabled !== false ? '显示中' : '已隐藏') + '</span></td><td><div class="row-actions"><button class="button small soft" data-action="edit-item" data-item-type="service" data-item-id="' + escapeHtml(service.id) + '">修改</button><button class="button small danger" data-action="delete-item" data-item-type="service" data-item-id="' + escapeHtml(service.id) + '">删除</button></div></td></tr>'; }).join('') + '</tbody></table></div>' + (rows.length ? '' : '<div class="empty-state"><strong>暂无在线客服</strong>点击“添加客服”创建第一条联系方式。</div>') + '</article>';
  }

  function renderScrollingAnnouncements() {
    return '<div class="page-tools"><div><h2>滚动公告文字</h2><p>仅显示在首页滚动条，与官方公告、首页弹窗及轮播图片分别设置。</p></div><a class="button soft" href="' + escapeHtml(Data.tenantPreviewUrl(site, '/home/')) + '" target="_blank" rel="noopener noreferrer">预览首页</a></div><article class="panel form-panel"><form id="scrollingAnnouncementForm"><div class="form-grid"><div class="field full"><label for="scrollingAnnouncementText">首页滚动文字</label><textarea id="scrollingAnnouncementText" name="announcement" maxlength="5000" rows="5" placeholder="每行一条滚动文字；留空不显示">' + escapeHtml(site.content.announcement || '') + '</textarea><span class="field-hint">每行作为独立文字轮换，不支持点击跳转。官方公告请在“官方公告”中发布，不会出现在滚动条中。</span></div></div><div class="form-actions"><button class="button" type="reset">取消修改</button><button class="button primary" type="submit">保存滚动公告文字</button></div></form></article>';
  }

  function renderAnnouncements() {
    var notices = (site.announcements || []).slice().sort(function (a, b) { return Number(a.sort || 0) - Number(b.sort || 0); });
    return '<div class="page-tools"><div><h2>官方公告</h2><p>仅在“消息中心 → 官方公告”中展示，不会出现在首页滚动条。</p></div><div class="tool-actions"><a class="button soft" href="' + escapeHtml(Data.tenantPreviewUrl(site, '/notice/')) + '" target="_blank" rel="noopener noreferrer">预览公告页</a><button class="button primary" data-action="add-item" data-item-type="notice">＋ 发布公告</button></div></div>' +
      '<article class="panel"><header class="panel-head"><div class="panel-title"><strong>已发布公告</strong><span>当前共 ' + notices.length + ' 条</span></div></header><div class="table-wrap"><table class="data-table"><thead><tr><th>标题 / 内容</th><th>展示位置</th><th>发布时间</th><th>排序</th><th>状态</th><th>操作</th></tr></thead><tbody>' + notices.map(function (notice) { return '<tr><td><strong>' + escapeHtml(notice.title || '官方公告') + '</strong><br><span>' + escapeHtml(notice.content || '—') + '</span>' + (announcementMediaSummary(notice.media) ? '<br><span class="announcement-media-count">' + escapeHtml(announcementMediaSummary(notice.media)) + '</span>' : '') + '</td><td>' + escapeHtml('消息中心') + '</td><td>' + escapeHtml(notice.publishedAt ? new Date(notice.publishedAt).toLocaleString('zh-CN', { hour12: false }) : '—') + '</td><td>' + Number(notice.sort || 0) + '</td><td><span class="status ' + (notice.enabled !== false ? 'active' : 'disabled') + '">' + (notice.enabled !== false ? '发布中' : '已隐藏') + '</span></td><td><div class="row-actions"><button class="button small soft" data-action="edit-item" data-item-type="notice" data-item-id="' + escapeHtml(notice.id) + '">修改</button><button class="button small danger" data-action="delete-item" data-item-type="notice" data-item-id="' + escapeHtml(notice.id) + '">删除</button></div></td></tr>'; }).join('') + '</tbody></table></div>' + (notices.length ? '' : '<div class="empty-state"><strong>暂无官方公告</strong>发布后会出现在消息中心，不会同步到首页滚动条。</div>') + '</article>';
  }

  function analyticsList(rows, emptyText) {
    rows = Array.isArray(rows) ? rows : [];
    if (!rows.length) return '<div class="empty-state">' + escapeHtml(emptyText || '暂无数据') + '</div>';
    function renderRows(items, offset) {
      return '<div class="rank-list">' + items.map(function (row, index) { return '<div class="rank-row"><b>' + (offset + index + 1) + '</b><span>' + escapeHtml(row.name || '未知') + (row.resource ? ' · ' + escapeHtml(row.resource) : '') + '</span><strong>' + fmt(row.count) + '</strong></div>'; }).join('') + '</div>';
    }
    return renderRows(rows.slice(0, 10), 0) + (rows.length > 10 ? '<details><summary>展开全部 ' + rows.length + ' 项</summary>' + renderRows(rows.slice(10), 10) + '</details>' : '');
  }

  function analyticsGroup(title, rows, emptyText) {
    rows = Array.isArray(rows) ? rows : [];
    var total = rows.reduce(function (sum, row) { return sum + Number(row.count || 0); }, 0);
    return '<div class="analytics-group"><span class="analytics-group-title">' + escapeHtml(title) + ' · 共 ' + fmt(total) + ' 次浏览</span>' + (rows.length ? '<div class="table-wrap"><table class="data-table" data-table-productivity="manual" style="min-width:0;table-layout:fixed"><thead><tr><th>分类</th><th>浏览量 PV</th><th>占比</th></tr></thead><tbody>' + rows.map(function (row) { return '<tr><td>' + escapeHtml(row.name || '未知') + '</td><td>' + fmt(row.count) + '</td><td>' + (total ? (Number(row.count || 0) / total * 100).toFixed(1) : '0.0') + '%</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty-state">' + escapeHtml(emptyText || '暂无数据') + '</div>') + '</div>';
  }

  function analyticsNotice(reports) {
    var dates = reports.map(function (row) { return row && row.metadata && row.metadata.generatedAt; }).filter(Boolean).sort();
    var time = dates.length ? new Date(dates[0]).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '待刷新';
    return '<article class="panel"><div class="panel-body"><strong>统计口径 · 北京时间（UTC+8）</strong><p>PV 为页面浏览次数；UV 按站点内 IP 去重，不等于账号或真实人数。活跃访客是最近 5 分钟访问过页面的去重 IP，不代表持续在线。</p><p>设备、系统、浏览器、地区和页面分布按本月 PV 统计；来源和小时分布按今日统计。已识别爬虫独立统计，不计入普通 PV/UV。设备由浏览器标识识别，历史记录不伪造型号；地区缺失显示未知。</p><span data-analytics-updated>数据截止：' + escapeHtml(time) + ' · 可见时每 60 秒刷新</span></div></article>';
  }

  function renderDomainStatus(rows) {
    rows = Array.isArray(rows) ? rows : [];
    if (!rows.length) return '<article class="panel"><header class="panel-head"><div class="panel-title"><strong>本站域名状态</strong><span>域名由总控统一管理，子后台仅可查看</span></div></header><div class="empty-state">暂未绑定域名</div></article>';
    return '<article class="panel"><header class="panel-head"><div class="panel-title"><strong>本站域名访问与状态</strong><span>访问量为真实埋点数据；源站响应不含 CDN 网络耗时；域名配置由总控统一管理</span></div><span class="permission-scope">只读</span></header><div class="table-wrap"><table class="data-table"><thead><tr><th>域名</th><th>用途</th><th>今日访问</th><th>本月访问</th><th>部署</th><th>HTTPS</th><th>源站响应</th><th>稳定性</th><th>最近异常</th></tr></thead><tbody>' + rows.map(function (item) {
      var deployed = item.deployStatus === 'DEPLOYED';
      return '<tr><td><strong>' + escapeHtml(item.domain) + '</strong></td><td>' + (item.kind === 'MAIN' ? '线路检测站' : '导航线路') + '</td><td><strong>' + fmt(item.todayVisits || 0) + '</strong></td><td>' + fmt(item.monthVisits || 0) + '</td><td><span class="status ' + (deployed ? 'active' : 'disabled') + '">' + escapeHtml({ DEPLOYED: '已部署', DEPLOYING: '部署中', FAILED: '失败', PENDING: '待部署' }[item.deployStatus] || item.deployStatus || '待检测') + '</span></td><td><span class="status ' + (item.httpsValid ? 'active' : 'disabled') + '">' + (item.httpsValid ? '有效' : '待检测') + '</span></td><td>' + (item.latencyMs == null ? '—' : Number(item.latencyMs) + ' ms') + '</td><td>' + (item.stability == null ? '—' : Number(item.stability).toFixed(0) + '%') + '</td><td class="link-cell">' + escapeHtml(item.lastError || '—') + '</td></tr>';
    }).join('') + '</tbody></table></div></article>';
  }

  function linkTypeText(type) {
    return { platform: '推荐平台', banner: '轮播图', service: '在线客服', announcement: '公告', popup: '首页弹窗' }[type] || '内容链接';
  }

  function linkStatusText(status) {
    return { HEALTHY: '正常', WARNING: '待复核', UNVERIFIED: '暂无法复核', RESTRICTED: '服务器受限（非失效）', OFFLINE: '已失效', RECOVERING: '恢复确认中' }[status] || '未检测';
  }

  function renderLinkHealth(rows) {
    rows = Array.isArray(rows) ? rows : [];
    var healthy = rows.filter(function (row) { return row.status === 'HEALTHY'; }).length;
    var warning = rows.filter(function (row) { return ['WARNING', 'RECOVERING', 'UNVERIFIED', 'RESTRICTED'].includes(row.status); }).length;
    var offline = rows.filter(function (row) { return row.status === 'OFFLINE'; }).length;
    var lastCheckedAt = rows.reduce(function (latest, row) {
      var time = Date.parse(row.checkedAt || '') || 0;
      return time > latest ? time : latest;
    }, 0);
    return '<article class="panel"><header class="panel-head"><div class="panel-title"><strong>内容链接巡检</strong><span>此处为服务器检测结果，不等同于浏览器访问；403 等受限结果不计入失效。明确失败需连续复核（平台 2 次、其他内容 3 次；5xx 均需 3 次）。</span></div><button class="button small primary" data-action="check-content-links">立即巡检</button></header>' +
      '<div class="panel-body"><div class="domain-metrics"><div class="metric-box"><span>正常</span><strong>' + healthy + ' 个</strong></div><div class="metric-box"><span>待复核/受限</span><strong>' + warning + ' 个</strong></div><div class="metric-box"><span>确定失效</span><strong>' + offline + ' 个</strong></div><div class="metric-box"><span>最近巡检</span><strong>' + (lastCheckedAt ? escapeHtml(new Date(lastCheckedAt).toLocaleString('zh-CN', { hour12: false })) : '尚未执行') + '</strong></div></div></div>' +
      (rows.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>内容</th><th>类型</th><th>状态</th><th>HTTP</th><th>响应</th><th>连续失败</th><th>最近检查</th><th>说明</th></tr></thead><tbody>' + rows.map(function (row) {
        var statusClassName = row.status === 'HEALTHY' ? 'active' : (row.status === 'OFFLINE' ? 'disabled' : 'warning');
        var url = externalLink(row.url);
        var visit = url ? '<a class="button small" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">打开原链接复核</a>' : '';
        var latency = ['RESTRICTED', 'UNVERIFIED'].includes(row.status) ? null : row.latencyMs;
        return '<tr><td><strong>' + escapeHtml(row.resourceName || '未命名内容') + '</strong></td><td>' + escapeHtml(linkTypeText(row.resourceType)) + '</td><td><span class="status ' + statusClassName + '">' + escapeHtml(linkStatusText(row.status)) + '</span></td><td>' + (row.statusCode || '—') + '</td><td>' + (latency == null ? '—' : Number(latency) + ' ms') + '</td><td>' + Number(row.failureStreak || 0) + '</td><td>' + escapeHtml(row.checkedAt ? new Date(row.checkedAt).toLocaleString('zh-CN', { hour12: false }) : '—') + '</td><td class="link-cell">' + escapeHtml(row.lastError || (row.status === 'RECOVERING' ? '需再次成功后恢复' : '—')) + visit + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty-state"><strong>尚无巡检记录</strong>点击“立即巡检”检测当前网站全部公开内容链接。</div>') + '</article>';
  }

  var analyticsRefreshing = false;
  var analyticsRefreshTimer = 0;
  var analyticsRefreshStopped = false;
  async function refreshAnalytics(manual) {
    if (analyticsRefreshing || analyticsRefreshStopped || document.hidden || (!manual && activeView !== 'analytics')) return;
    if (panels.status('stats') !== 'ready') { panels.load(['stats'], manual === true); return; }
    if (!manual && document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
    analyticsRefreshing = true;
    try {
      var response = await Auth.request('tenant', '/api/site-admin/stats', { timeoutMs: 30000 });
      if (!response.site || response.site.code !== site.id || !response.metadata) throw new Error('统计站点不匹配');
      site.analytics = response; site.stats = response.stats; site.trend = response.trend; site.sources = response.sources;
      if (activeView === 'analytics') {
        var currentSelect = document.activeElement && document.activeElement.id === 'analyticsSiteSelect';
        var opened = Array.from(document.querySelectorAll('[data-page="analytics"] details')).map(function (item) { return item.open; });
        renderPage('analytics');
        document.querySelectorAll('[data-page="analytics"] details').forEach(function (item, index) { item.open = Boolean(opened[index]); });
        if (currentSelect) document.getElementById('analyticsSiteSelect')?.focus();
      } else {
        var page = document.querySelector('[data-page="analytics"]'); if (page) page.dataset.stale = 'true';
      }
      if (manual) showToast('统计已刷新');
    } catch (error) {
      if (manual) showToast('统计暂时刷新失败，已保留上次数据');
      var status = document.querySelector('[data-analytics-updated]');
      if (status && !status.textContent.includes('刷新失败')) status.textContent += ' · 刷新失败，稍后重试';
    } finally { analyticsRefreshing = false; }
  }
  function scheduleAnalyticsRefresh() {
    clearTimeout(analyticsRefreshTimer);
    if (analyticsRefreshStopped) return;
    analyticsRefreshTimer = setTimeout(function () { refreshAnalytics(false).finally(scheduleAnalyticsRefresh); }, 60000);
  }
  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-action="refresh-statistics"]')) refreshAnalytics(true);
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && activeView === 'analytics') refreshAnalytics(false);
  });
  window.addEventListener('pagehide', function () { analyticsRefreshStopped = true; clearTimeout(analyticsRefreshTimer); });
  window.addEventListener('pageshow', function () { analyticsRefreshStopped = false; scheduleAnalyticsRefresh(); });
  scheduleAnalyticsRefresh();

  function renderAnalytics() {
    var change = Data.trafficChange(site.stats.today, site.stats.yesterday);
    var analytics = site.analytics || {};
    var conversions = analytics.conversions || {};
    var busyHours = (analytics.hourly || []).filter(function (row) { return Number(row.count || 0) > 0; }).sort(function (a, b) { return b.count - a.count; });
    return '<div class="page-tools"><div><h2>本站访问统计</h2><p>数据范围固定为“' + escapeHtml(site.name) + '”，页面、按钮、平台和客服均按中文业务名称展示。</p></div><div class="tool-actions"><button class="button" type="button" data-action="refresh-statistics">刷新统计</button><span class="permission-scope">仅本站数据</span></div></div>' +
      analyticsNotice([analytics]) +
      '<section class="stat-grid">' + statCard('今日浏览量', fmt(site.stats.today), change, '今', '#edf3ff', '#3268f3') + statCard('今日访客', fmt(site.stats.todayUsers), '北京时间 · 按本站 IP 去重', '客', '#ecf9f4', '#16a47a') + statCard('本月浏览量', fmt(site.stats.month), '当前自然月累计', '月', '#f3efff', '#7255e9') + statCard('近90天浏览量', fmt(site.stats.total), '保留窗口内的浏览次数', '总', '#fff5df', '#e79a22') + '</section>' +
      '<section class="stat-grid">' + statCard('本月独立访客', fmt(site.stats.users), '本月按本站 IP 去重', '独', '#edf3ff', '#3268f3') + statCard('近期活跃访客', fmt(site.stats.online), '5 分钟内按站点/IP 去重', '线', '#ecf9f4', '#16a47a') + statCard('本月关键点击', fmt(conversions.totalClicks), '点击次数 / PV ' + Number(conversions.clickRate || 0).toFixed(1) + '%', '点', '#f3efff', '#7255e9') + statCard('访问异常', fmt(site.stats.errors), '本月 4xx / 5xx 上报', '异', '#fff0f3', '#e3475c') + '</section>' +
      '<section class="stat-grid">' + statCard('推荐平台点击', fmt(conversions.platformClicks), '本月平台入口点击', '荐', '#edf3ff', '#3268f3') + statCard('在线客服点击', fmt(conversions.serviceClicks), '本月客服转化', '客', '#ecf9f4', '#16a47a') + statCard('历史轮播点击', fmt(conversions.bannerClicks), '功能停用前历史数据', '图', '#fff5df', '#e79a22') + '</section>' +
      renderDomainStatus(analytics.domains) +
      renderLinkHealth(site.linkHealth) +
      '<section class="grid-2"><article class="panel"><header class="panel-head"><div class="panel-title"><strong>访问趋势</strong><span>最近 14 天页面浏览</span></div><span class="status healthy">定时更新</span></header><div class="panel-body">' + barChart() + '</div></article><article class="panel"><header class="panel-head"><div class="panel-title"><strong>用户来源</strong><span>今日访问渠道占比</span></div></header><div class="panel-body">' + sourceList() + '</div></article></section>' +
      '<section class="grid-even"><article class="panel"><header class="panel-head"><div class="panel-title"><strong>热门页面</strong><span>本月页面浏览 · 已转换为中文栏目</span></div></header><div class="panel-body">' + analyticsList(analytics.pages, '暂无页面数据') + '</div></article><article class="panel"><header class="panel-head"><div class="panel-title"><strong>按钮、平台与客服点击</strong><span>本月关键操作 · 已转换为中文业务名称</span></div></header><div class="panel-body">' + analyticsList(analytics.events, '暂无点击数据') + '</div></article></section>' +
      '<section class="grid-even"><article class="panel"><header class="panel-head"><div class="panel-title"><strong>设备与浏览器</strong><span>本月浏览次数 PV · 包含未知终端</span></div></header><div class="panel-body">' + analyticsGroup('设备类型', analytics.devices, '暂无设备数据') + analyticsGroup('浏览器', analytics.browsers, '暂无浏览器数据') + '</div></article><article class="panel"><header class="panel-head"><div class="panel-title"><strong>系统与访问地区</strong><span>本月浏览次数 PV · 地区未上报时显示未知</span></div></header><div class="panel-body">' + analyticsGroup('操作系统', analytics.systems, '暂无系统数据') + analyticsGroup('访问地区', analytics.countries, '暂无地区数据') + '</div></article></section>' +
      '<section class="grid-even"><article class="panel"><header class="panel-head"><div class="panel-title"><strong>今日高峰时段</strong><span>按北京时间小时统计页面访问</span></div></header><div class="panel-body">' + analyticsList(busyHours, '今天暂无访问') + '</div></article><article class="panel"><header class="panel-head"><div class="panel-title"><strong>抓取异常与失效页面</strong><span>本月 404 与其他错误</span></div></header><div class="panel-body">' + analyticsList(analytics.crawlErrors, '暂无抓取异常') + '</div></article></section>';
  }

  function renderThemeSettings() {
    if (!document.querySelector('link[data-ng-theme-preview]')) {
      var previewStyles = document.createElement('link');
      previewStyles.rel = 'stylesheet';
      previewStyles.href = '/css/theme-preview.css?v=themes12-20261027-hd6168ee7c5df';
      previewStyles.dataset.ngThemePreview = 'true';
      document.head.appendChild(previewStyles);
    }
    var themes = [{ key: 'original', label: '原始 UI（兼容回退）' }, { key: 'cosmic', label: '星空宇宙' }, { key: 'aurora', label: '极光幻境' }, { key: 'particles', label: '数字未来' }, { key: 'esports', label: '电竞竞技' }, { key: 'arcade', label: '电玩娱乐' }, { key: 'gold', label: '曜金旗舰' }, { key: 'botanical', label: '松语鎏金' }, { key: 'porcelain', label: '青瓷雅韵' }, { key: 'ink', label: '水墨竹影' }, { key: 'pearl', label: '月白流光' }, { key: 'ocean', label: '深海蓝调' }];
    var themeAliases = { '原始 UI': 'original', '星空宇宙': 'cosmic', '极光幻境': 'aurora', '极光流体': 'aurora', '数字未来': 'particles', '科技粒子': 'particles', '电竞竞技': 'esports', '电玩娱乐': 'arcade', '曜金旗舰': 'gold', '松语鎏金': 'botanical', '青瓷雅韵': 'porcelain', '水墨竹影': 'ink', '月白流光': 'pearl', '深海蓝调': 'ocean', '未来网格': 'esports', '梦幻光影': 'gold', '博彩电玩风': 'arcade', '电竞科技风': 'esports', '赛博朋克风': 'esports', '高端商务风': 'gold', '极简风': 'original' };
    var appearance = site.appearance || {};
    var legacyThemeKeys = { grid: 'esports', dream: 'gold' };
    var selectedTheme = themeAliases[appearance.defaultTheme] || legacyThemeKeys[appearance.defaultTheme] || appearance.defaultTheme || themeAliases[site.theme] || 'original';
    var rawEnabled = Array.isArray(appearance.enabledThemes) ? appearance.enabledThemes : null;
    var enabled = rawEnabled ? rawEnabled.map(function (key) { return legacyThemeKeys[key] || key; }) : themes.map(function (item) { return item.key; });
    if (rawEnabled && rawEnabled.indexOf('grid') >= 0 && rawEnabled.indexOf('dream') >= 0 && enabled.indexOf('arcade') < 0) enabled.push('arcade');
    return '<div class="page-tools"><div><h2>主题与显示</h2><p>主题、黑白模式和动效集中管理；账号安全已拆分为独立页面。</p></div></div><section class="grid-even"><article class="panel form-panel"><form id="tenantSettingsForm"><div class="panel-title" style="margin-bottom:18px"><strong>网站显示信息</strong><span>12 套主题 × 白色 / 黑色模式</span></div><div class="form-grid"><div class="field full"><label>网站名称</label><input name="name" value="' + escapeHtml(site.name) + '" required /></div><div class="field"><label>默认 UI 皮肤</label><select name="theme">' + themes.map(function (item) { return '<option value="' + item.key + '" ' + (item.key === selectedTheme ? 'selected' : '') + '>' + item.label + '</option>'; }).join('') + '</select></div><div class="field"><label>默认黑白模式</label><select name="defaultMode"><option value="light" ' + (appearance.defaultMode !== 'dark' ? 'selected' : '') + '>白色模式</option><option value="dark" ' + (appearance.defaultMode === 'dark' ? 'selected' : '') + '>黑色模式</option></select></div><div class="field"><label>默认动效等级</label><select name="motionLevel"><option value="high" ' + (appearance.motionLevel === 'high' ? 'selected' : '') + '>高</option><option value="standard" ' + (!appearance.motionLevel || appearance.motionLevel === 'standard' ? 'selected' : '') + '>标准</option><option value="low" ' + (appearance.motionLevel === 'low' ? 'selected' : '') + '>低</option><option value="off" ' + (appearance.motionLevel === 'off' ? 'selected' : '') + '>关闭</option></select></div><div class="field"><label>平台卡片密度</label><select name="cardDensity"><option value="comfortable" ' + (appearance.cardDensity !== 'compact' ? 'selected' : '') + '>舒适</option><option value="compact" ' + (appearance.cardDensity === 'compact' ? 'selected' : '') + '>紧凑</option></select></div><label class="check-field"><input name="floatingHubEnabled" type="checkbox" ' + (appearance.floatingHubEnabled !== false ? 'checked' : '') + ' />手机端收纳悬浮入口</label><div class="field full"><label>后台可选皮肤</label><div class="form-grid">' + themes.map(function (item) { return '<label class="check-field"><input name="enabledThemes" type="checkbox" value="' + item.key + '" ' + (item.key === 'original' ? 'checked disabled' : enabled.indexOf(item.key) >= 0 ? 'checked' : '') + ' />' + item.label + '</label>'; }).join('') + '</div></div></div><div class="form-actions"><button class="button primary" type="submit">保存主题与显示设置</button></div></form></article><article class="panel form-panel"><div class="panel-title" style="margin-bottom:18px"><strong>实时视觉预览</strong><span>查看主题主视觉、卡片、按钮和悬浮入口的整体关系</span></div><div id="themeLivePreview" class="theme-live-preview ng-motion-preview" data-preview-theme="' + selectedTheme + '" data-preview-mode="' + (appearance.defaultMode === 'dark' ? 'dark' : 'light') + '">' + '<div class="theme-live-preview-copy"><strong>' + escapeHtml(site.name) + '</strong><span>主题主视觉与完整组件预览</span><div><i></i><i></i><i></i></div><button type="button">点击进入</button></div></div><div class="activity-list" style="margin-top:18px"><div class="activity-item"><span class="nav-icon">管</span><div class="activity-copy"><strong>仅后台允许更换</strong><span>访客端不显示主题选择器</span></div></div><div class="activity-item"><span class="nav-icon">退</span><div class="activity-copy"><strong>异常自动回退</strong><span>主题资源异常时回退原始 UI</span></div></div></div></article></section>';
  }

  function renderAccountSecurity() {
    return '<div class="page-tools"><div><h2>账号安全</h2><p>密码修改独立管理，成功后当前账号的其他旧登录状态会立即失效。</p></div></div><article class="panel form-panel"><form id="tenantPasswordForm" method="post" autocomplete="off"><div class="panel-title" style="margin-bottom:18px"><strong>修改登录密码</strong><span>仅影响当前子后台账号</span></div><div class="form-grid"><div class="field"><label>当前密码</label><input name="currentPassword" type="password" autocomplete="current-password" maxlength="200" required /></div><div class="field"><label>新密码</label><input name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required /><span class="field-hint">12 至 128 位，需包含大写字母、小写字母、数字、特殊字符中的至少三类。</span></div><div class="field full"><label>确认新密码</label><input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required /></div></div><div class="form-actions"><span class="field-hint">修改成功后当前账号的全部旧登录状态会立即失效。</span><button class="button primary" type="submit">修改登录密码</button></div></form></article>';
  }

  function renderSiteNotifications() {
    if (panels.status('notifications') !== 'ready') return panels.placeholder('notifications', '重要信息推送');
    var notification = site.notifications && typeof site.notifications === 'object' ? site.notifications : {};
    var recipient = notification.recipient || {};
    var recipientLabel = recipient.username ? '@' + String(recipient.username).replace(/^@/, '') : recipient.displayName || 'Telegram 使用人';
    var boundAt = notification.boundAt ? new Date(notification.boundAt).toLocaleString('zh-CN', { hour12: false }) : '';
    var availability = notification.botAvailable === false ? '<span class="status warning">机器人暂不可用</span>' : '<span class="status healthy">机器人已连接</span>';
    var telegramMark = '<span class="site-notification-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M20.8 3.3 2.9 10.2c-.8.3-.8 1.4.1 1.7l4.5 1.4 1.7 5.2c.2.7 1.1.9 1.6.4l2.5-2.4 4.6 3.4c.6.4 1.4.1 1.5-.6l2.7-15c.2-.7-.6-1.3-1.3-1Zm-2.2 3.2-8.1 7.3-.3 3-1.1-3.5 9.5-6.8Z"/></svg></span>';
    var body = notification.bound
      ? '<div class="site-notification-recipient">' + telegramMark + '<div><strong>' + escapeHtml(recipientLabel) + '</strong><span>绑定时间：' + escapeHtml(boundAt || '已绑定') + '</span></div><span class="permission-scope">仅本站</span></div><form id="siteNotificationForm"><div class="site-notification-options"><label class="check-field"><input name="enabled" type="checkbox" ' + (notification.enabled !== false ? 'checked' : '') + ' />启用重要信息推送</label><label class="check-field"><input name="dailySummaryEnabled" type="checkbox" ' + (notification.dailySummaryEnabled !== false ? 'checked' : '') + ' />每日访问量汇总</label><label class="check-field"><input name="anomalyEnabled" type="checkbox" ' + (notification.anomalyEnabled !== false ? 'checked' : '') + ' />异常与恢复提醒</label></div><div class="form-actions"><button class="button danger subtle" type="button" data-action="remove-site-bot-binding">解除绑定</button><button class="button soft" type="button" data-action="open-site-bot">更换使用人</button><button class="button primary" type="submit">保存推送设置</button></div></form>'
      : '<div class="site-notification-empty">' + telegramMark + '<div><strong>尚未绑定使用人</strong><span>点击后打开售卖机器人；在机器人中点击“开始”即可完成当前账号与当前导航站的绑定。</span></div></div><div class="form-actions"><span class="field-hint">绑定链接 10 分钟内有效且只能使用一次。</span><button class="button primary" type="button" data-action="open-site-bot">打开机器人并绑定</button></div>';
    var supportEnabled = notification.supportBotEnabled !== false;
    var supportOnline = notification.supportChatEnabled === true;
    var supportBlock = notification.bound
      ? '<div class="permission-banner site-notification-scope"><div><strong>悬浮在线客服：' + (!supportEnabled ? '已关闭' : supportOnline ? '已启用' : notification.supportChatAuthorized ? '待开启推送' : '待授权') + '</strong><span>' + (!supportEnabled ? '保留绑定与聊天记录，不影响数据机器人推送。' : supportOnline ? '访客消息与客服回复实时同步。' : '开启推送并完成客服授权后，前台显示在线客服入口。') + '</span></div><span class="permission-scope">' + (supportOnline ? 'ONLINE' : 'HIDDEN') + '</span></div><div class="form-actions"><button class="button ' + (!supportEnabled ? 'primary' : 'soft') + '" type="button" data-action="toggle-support-chat" aria-pressed="' + supportEnabled + '">' + (!supportEnabled ? '开启在线客服' : '关闭在线客服') + '</button><button class="button soft" type="button" data-action="open-support-bot" ' + (notification.supportBotAvailable === false || !supportEnabled ? 'disabled' : '') + '>' + (notification.supportChatAuthorized ? '重新授权客服机器人' : '启用悬浮在线客服') + '</button></div>'
      : '';
    return '<article class="panel form-panel site-notification-card"><div class="panel-title site-notification-title"><div><strong>重要信息推送</strong><span>每日访问汇总、异常与恢复提醒将发送给当前绑定使用人</span></div>' + availability + '</div><div class="permission-banner site-notification-scope"><div><strong>严格按导航站隔离</strong><span>这里只推送“' + escapeHtml(site.name) + '”的数据，不会包含其他导航站或总控数据。</span></div><span class="permission-scope">CURRENT SITE</span></div>' + body + supportBlock + '</article>';
  }

  function refreshSiteNotificationStatus(attempt) {
    window.clearTimeout(siteNotificationPollTimer);
    if (attempt > 24) return;
    siteNotificationPollTimer = window.setTimeout(function () {
      Auth.request('tenant', '/api/site-admin/telegram-notifications')
        .then(function (notification) {
          site.notifications = notification;
          if (notification.bound) {
            if (activeView === 'dashboard') renderPage('dashboard');
            showToast('Telegram 使用人已绑定，仅接收当前导航站信息');
            return;
          }
          refreshSiteNotificationStatus(attempt + 1);
        })
        .catch(function () { refreshSiteNotificationStatus(attempt + 1); });
    }, 2500);
  }

  function refreshSupportAuthorization(attempt) {
    window.clearTimeout(siteNotificationPollTimer);
    if (attempt > 24) return;
    siteNotificationPollTimer = window.setTimeout(function () {
      Auth.request('tenant', '/api/site-admin/telegram-notifications')
        .then(function (notification) {
          site.notifications = notification;
          if (activeView === 'dashboard') renderPage('dashboard');
          if (notification.supportChatAuthorized) {
            showToast(notification.supportChatEnabled ? '悬浮在线客服已启用' : '客服已授权');
            return;
          }
          refreshSupportAuthorization(attempt + 1);
        })
        .catch(function () { refreshSupportAuthorization(attempt + 1); });
    }, 2500);
  }

  function shell() {
    var navigation = [
      '<details class="side-group" open>',
      '<summary class="side-group-summary"><span class="side-group-icon">览</span><span class="side-group-copy"><strong>工作概览</strong><small>本站状态与快捷入口</small></span><span class="side-group-count">1</span><span class="side-group-arrow" aria-hidden="true">⌄</span></summary>',
      '<nav class="side-nav" aria-label="工作概览"><button class="nav-item is-active" data-view="dashboard"><span class="nav-icon">⌂</span><span class="nav-label">内容工作台</span></button></nav>',
      '</details>',
      '<details class="side-group">',
      '<summary class="side-group-summary"><span class="side-group-icon">入</span><span class="side-group-copy"><strong>入口内容</strong><small>推荐平台</small></span><span class="side-group-count">1</span><span class="side-group-arrow" aria-hidden="true">⌄</span></summary>',
      '<nav class="side-nav" aria-label="入口内容"><button class="nav-item" data-view="platforms"><span class="nav-icon">荐</span><span class="nav-label">推荐平台</span></button></nav>',
      '</details>',
      '<details class="side-group">',
      '<summary class="side-group-summary"><span class="side-group-icon">牌</span><span class="side-group-copy"><strong>品牌素材</strong><small>轮播、Logo 与线路形象</small></span><span class="side-group-count">3</span><span class="side-group-arrow" aria-hidden="true">⌄</span></summary>',
      '<nav class="side-nav" aria-label="品牌素材"><button class="nav-item" data-view="banners"><span class="nav-icon">图</span><span class="nav-label">轮播图管理</span></button><button class="nav-item" data-view="brandLogo"><span class="nav-icon">标</span><span class="nav-label">导航站 Logo</span></button><button class="nav-item" data-view="lineBrand"><span class="nav-icon">线</span><span class="nav-label">线路站与图标</span></button></nav>',
      '</details>',
      '<details class="side-group">',
      '<summary class="side-group-summary"><span class="side-group-icon">营</span><span class="side-group-copy"><strong>运营触达</strong><small>弹窗、客服与公告</small></span><span class="side-group-count">4</span><span class="side-group-arrow" aria-hidden="true">⌄</span></summary>',
      '<nav class="side-nav" aria-label="运营触达"><button class="nav-item" data-view="homePopup"><span class="nav-icon">窗</span><span class="nav-label">首页广告弹窗</span></button><button class="nav-item" data-view="serviceContacts"><span class="nav-icon">客</span><span class="nav-label">在线客服</span></button><button class="nav-item" data-view="scrollingAnnouncements"><span class="nav-icon">文</span><span class="nav-label">滚动公告文字</span></button><button class="nav-item" data-view="announcements"><span class="nav-icon">公</span><span class="nav-label">官方公告</span></button></nav>',
      '</details>',
      '<details class="side-group">',
      '<summary class="side-group-summary"><span class="side-group-icon">页</span><span class="side-group-copy"><strong>页面设置</strong><small>页面文案</small></span><span class="side-group-count">1</span><span class="side-group-arrow" aria-hidden="true">⌄</span></summary>',
      '<nav class="side-nav" aria-label="页面设置"><button class="nav-item" data-view="content"><span class="nav-icon">文</span><span class="nav-label">页面内容</span></button></nav>',
      '</details>',
      '<details class="side-group">',
      '<summary class="side-group-summary"><span class="side-group-icon">数</span><span class="side-group-copy"><strong>数据监控</strong><small>本站访问与来源趋势</small></span><span class="side-group-count">1</span><span class="side-group-arrow" aria-hidden="true">⌄</span></summary>',
      '<nav class="side-nav" aria-label="数据监控"><button class="nav-item" data-view="analytics"><span class="nav-icon">析</span><span class="nav-label">本站访问统计</span></button></nav>',
      '</details>',
      '<details class="side-group">',
      '<summary class="side-group-summary"><span class="side-group-icon">设</span><span class="side-group-copy"><strong>系统账号</strong><small>主题显示与账号安全</small></span><span class="side-group-count">2</span><span class="side-group-arrow" aria-hidden="true">⌄</span></summary>',
      '<nav class="side-nav" aria-label="系统账号"><a class="nav-item" href="/site-admin/operations.html"><span class="nav-icon">历</span><span class="nav-label">配置历史与审计</span></a><a class="nav-item" href="/site-admin/resources.html"><span class="nav-icon">资</span><span class="nav-label">素材中心与排期</span></a><button class="nav-item" data-view="themeSettings"><span class="nav-icon">色</span><span class="nav-label">主题与显示</span></button><button class="nav-item" data-view="accountSecurity"><span class="nav-icon">密</span><span class="nav-label">账号安全</span></button></nav>',
      '</details>'
    ].join('');
    return '<div class="app-shell"><aside class="sidebar" id="sidebar"><a class="brand" href="#dashboard"><span class="brand-mark">NG</span><span class="brand-copy"><strong>网站独立后台</strong><span>SITE ADMIN</span></span></a><p class="side-caption">本站管理</p><div class="side-groups" aria-label="子后台导航">' + navigation + '</div><div class="side-profile"><div class="side-profile-top"><span class="avatar">' + escapeHtml(tenant.displayName.slice(0,1)) + '</span><span class="profile-copy"><strong>' + escapeHtml(tenant.displayName) + '</strong><span>' + escapeHtml(site.shortName) + ' · 本站权限</span></span></div><button class="side-logout" type="button" data-action="logout-tenant">退出当前账号</button></div></aside><div class="mobile-backdrop" id="mobileBackdrop" hidden></div><section class="workspace"><header class="topbar"><div class="topbar-left"><button class="menu-toggle" id="menuToggle" aria-label="打开菜单" aria-controls="sidebar" aria-expanded="false">☰</button><div class="page-heading"><strong id="pageTitle">内容工作台</strong><span id="pageSubtitle">管理当前网站可编辑的内容与品牌素材</span></div></div><div class="top-actions"><a class="button primary" href="' + escapeHtml(Data.tenantPreviewUrl(site, '/home/')) + '" target="_blank" rel="noopener noreferrer">预览网站</a></div></header><main class="main-content"><section class="view is-active" data-page="dashboard"></section><section class="view" data-page="platforms"></section><section class="view" data-page="banners"></section><section class="view" data-page="brandLogo"></section><section class="view" data-page="lineBrand"></section><section class="view" data-page="homePopup"></section><section class="view" data-page="serviceContacts"></section><section class="view" data-page="scrollingAnnouncements"></section><section class="view" data-page="announcements"></section><section class="view" data-page="content"></section><section class="view" data-page="analytics"></section><section class="view" data-page="themeSettings"></section><section class="view" data-page="accountSecurity"></section></main></section></div>';
  }

  function pageRenderers() {
    return { dashboard: renderDashboard, platforms: renderPlatforms, banners: renderBanners, brandLogo: renderBrandLogo, lineBrand: renderLineBrand, homePopup: renderHomePopup, serviceContacts: renderServiceContacts, announcements: renderAnnouncements, scrollingAnnouncements: renderScrollingAnnouncements, content: renderContent,  analytics: renderAnalytics, themeSettings: renderThemeSettings, accountSecurity: renderAccountSecurity };
  }

  function prepareAnimatedImageInputs(root) {
    root.querySelectorAll('input[type="file"][accept*="image/"]').forEach(function (input) {
      if (!/image\/avif/i.test(input.accept || '')) input.accept = (input.accept ? input.accept + ',' : '') + 'image/avif';
      if (!/^(?:homePopupImageInput|itemImageInput|lightLogoInput|darkLogoInput|lineLightLogoInput|lineDarkLogoInput)$/.test(input.dataset.imageTarget || '')) return;
      if (!/image\/gif/i.test(input.accept || '')) input.accept += ',image/gif';
      if (!input.parentElement || input.parentElement.nextElementSibling?.dataset.animatedUploadHint) return;
      var hint = document.createElement('span');
      hint.className = 'field-hint'; hint.dataset.animatedUploadHint = 'true';
      hint.textContent = '支持 GIF 与动态 WebP，保留原动画；也支持静态 JPG、PNG、WebP、AVIF。单张不超过 20MB，动图无需转为静态图片。';
      input.parentElement.insertAdjacentElement('afterend', hint);
    });
  }

  function installContentActionFields(form, item, isPopup) {
    if (!form || form.querySelector('[name="actionPlatformId"]')) return;
    var action = item && item.action && item.action.type === 'platform' ? item.action : {};
    var platforms = Array.isArray(site.recommendedPlatforms) ? site.recommendedPlatforms : [];
    var options = '<option value="">仅展示，不跳转</option>';
    platforms.forEach(function (platform) {
      if (platform.enabled === false && platform.id !== action.platformId) return;
      options += '<option value="' + escapeHtml(platform.id) + '"' + (platform.id === action.platformId ? ' selected' : '') + '>' + escapeHtml(platform.name || platform.id) + (platform.enabled === false ? '（已停用）' : '') + '</option>';
    });
    if (action.platformId && !platforms.some(function (platform) { return platform.id === action.platformId; })) options += '<option value="' + escapeHtml(action.platformId) + '" selected>关联平台已移除（不会跳转）</option>';
    var grid = form.querySelector('.form-grid');
    if (!grid) return;
    grid.insertAdjacentHTML('beforeend', '<div class="field full"><label>活动跳转平台</label><select name="actionPlatformId">' + options + '</select><span class="field-hint">明确选择后才启用跳转，自动使用本站平台的当前链接；停用或删除平台后不再跳转。</span></div>' + (isPopup ? '<div class="field"><label>活动按钮文字</label><input name="actionLabel" maxlength="20" value="' + escapeHtml(action.label || '立即注册') + '" /></div>' : ''));
  }

  function contentActionFromForm(form) {
    var platformId = String(form.get('actionPlatformId') || '').trim();
    return platformId ? { type: 'platform', platformId: platformId, label: String(form.get('actionLabel') || '立即注册').trim().slice(0, 20) || '立即注册' } : null;
  }

  function clearImageInputVariants(imageInput) {
    if (!imageInput || !imageInput.form || !/^(?:image|logo|light|dark|lineLight|lineDark)$/.test(imageInput.name || '')) return;
    ['Srcset', 'AvifSrcset'].forEach(function (suffix) {
      var field = imageInput.form.querySelector('input[type="hidden"][name="' + imageInput.name + suffix + '"]');
      if (field) field.value = '';
    });
  }

  function renderPage(view) {
    var renderer = pageRenderers()[view];
    var page = document.querySelector('[data-page="' + view + '"]');
    if (!renderer || !page) return;
    var waiting = view === 'analytics' && tenantPanelKeys(view).filter(function (key) { return panels.status(key) !== 'ready'; });
    page.dataset.panelWaiting = waiting && waiting.length ? 'true' : 'false';
    if (waiting && waiting.length) {
      page.innerHTML = waiting.map(function (key) { return panels.placeholder(key, key === 'stats' ? '本站访问统计' : '链接状态'); }).join('');
      page.dataset.rendered = 'true'; page.dataset.stale = 'false'; return;
    }
    page.innerHTML = renderer();
    if (view === 'dashboard') page.insertAdjacentHTML('beforeend', renderSiteNotifications());
    page.dataset.rendered = 'true';
    page.dataset.stale = 'false';
    prepareAnimatedImageInputs(page);
    var popupForm = document.getElementById('homePopupForm');
    installContentActionFields(popupForm, site.homePopup, true);
    if (popupForm && !popupForm.querySelector('[name="imageSrcset"]')) {
      var popupSrcset = document.createElement('input');
      popupSrcset.type = 'hidden';
      popupSrcset.name = 'imageSrcset';
      popupSrcset.value = String((site.homePopup || {}).imageSrcset || '');
      popupForm.appendChild(popupSrcset);
    }
    if (popupForm && !popupForm.querySelector('[name="imageAvifSrcset"]')) {
      var popupAvifSrcset = document.createElement('input');
      popupAvifSrcset.type = 'hidden';
      popupAvifSrcset.name = 'imageAvifSrcset';
      popupAvifSrcset.value = String((site.homePopup || {}).imageAvifSrcset || '');
      popupForm.appendChild(popupAvifSrcset);
    }
  }

  function renderAll() {
    refreshAccess();
    var normalizedView = pageRenderers()[activeView] ? activeView : 'dashboard';
    document.querySelectorAll('.view').forEach(function (page) {
      if (page.dataset.page !== normalizedView && page.dataset.rendered === 'true') page.dataset.stale = 'true';
    });
    renderPage(normalizedView);
    setView(activeView, false);
  }
  function setView(view, updateHash) {
    var legacyViews = { appearance: 'brandLogo', service: 'serviceContacts', settings: 'themeSettings' };
    view = legacyViews[view] || view;
    if (!titles[view]) view = 'dashboard';
    activeView = view;
    var targetPage = document.querySelector('[data-page="' + view + '"]');
    if (targetPage && (targetPage.dataset.rendered !== 'true' || targetPage.dataset.stale === 'true')) renderPage(view);
    document.querySelectorAll('.view').forEach(function (page) { page.classList.toggle('is-active', page.dataset.page === view); });
    var activeNavItem = null;
    document.querySelectorAll('.nav-item').forEach(function (item) {
      var isActive = item.dataset.view === view;
      item.classList.toggle('is-active', isActive);
      item.setAttribute('aria-current', isActive ? 'page' : 'false');
      if (isActive) activeNavItem = item;
    });
    var activeGroup = activeNavItem && activeNavItem.closest('.side-group');
    if (activeGroup) {
      document.querySelectorAll('.side-group').forEach(function (group) { group.open = group === activeGroup; });
    }
    document.getElementById('pageTitle').textContent = titles[view][0];
    document.getElementById('pageSubtitle').textContent = titles[view][1];
    if (updateHash !== false) history.replaceState(null, '', location.pathname + location.search + '#' + view);
    document.getElementById('sidebar').classList.remove('is-open'); document.getElementById('mobileBackdrop').hidden = true;
    panels.load(tenantPanelKeys(view));
  }

  function itemCollection(type) {
    if (type === 'platform') return site.recommendedPlatforms;
    if (type === 'banner') return site.banners;
    if (type === 'service') return site.services;
    if (type === 'notice') return site.announcements;
    return [];
  }

  function findItem(type, id) {
    return itemCollection(type).find(function (item) { return item.id === id; }) || null;
  }

  function itemTypeLabel(type) {
    return { platform: '推荐平台', banner: '轮播图', service: '在线客服', notice: '官方公告' }[type] || '内容';
  }

  function announcementMediaSummary(media) {
    var items = Array.isArray(media) ? media : [];
    var images = items.filter(function (item) { return item && item.type === 'image'; }).length;
    var videos = items.filter(function (item) { return item && item.type === 'video'; }).length;
    return [images ? images + ' 张图片' : '', videos ? videos + ' 个视频' : ''].filter(Boolean).join(' · ');
  }

  function announcementMediaUrl(value) {
    var raw = String(value || '').trim();
    if (!raw || /[\u0000-\u0020\\]/.test(raw)) return '';
    if (/^\/(?!\/)/.test(raw)) return raw;
    try {
      var parsed = new URL(raw);
      return /^(https?:)$/.test(parsed.protocol) && !parsed.username && !parsed.password ? raw : '';
    } catch (error) { return ''; }
  }

  function announcementFileType(file) {
    var mime = String(file && file.type || '').toLowerCase();
    var type = /^image\/(jpeg|png|webp|avif|gif)$/.test(mime) ? 'image' : /^video\/(mp4|webm)$/.test(mime) ? 'video' : '';
    if (!type) throw new Error('请选择 JPG、PNG、WebP、AVIF、GIF 图片，或 MP4、WebM 视频');
    if (!Number.isFinite(file.size) || file.size <= 0) throw new Error('不能上传空文件');
    var limit = (type === 'video' ? 100 : 20) * 1024 * 1024;
    if (file.size > limit) throw new Error(type === 'video' ? '单个视频不能超过 100MB' : '单张图片不能超过 20MB');
    return type;
  }

  function announcementUploadedMedia(file, payload) {
    var type = announcementFileType(file);
    var url = announcementMediaUrl(payload && (payload.path || payload.url));
    if (!url) throw new Error('上传响应缺少有效的文件地址，请重新选择文件上传');
    var media = { type: type, url: url, mimeType: String(payload.mimeType || payload.mimetype || file.type || '') };
    ['width', 'height'].forEach(function (key) {
      if (Number.isFinite(Number(payload[key])) && Number(payload[key]) > 0) media[key] = Number(payload[key]);
    });
    // The server returns responsive candidates only when they preserve every
    // animation frame; GIF still remains on its original URL.
    if (type === 'image' && !/image\/gif/i.test(file.type)) {
      if (payload.srcset) media.srcset = String(payload.srcset);
      if (payload.avifSrcset) media.avifSrcset = String(payload.avifSrcset);
    }
    if (type === 'video' && announcementMediaUrl(payload.poster)) media.poster = announcementMediaUrl(payload.poster);
    return media;
  }

  function createAnnouncementMediaEditor(media) {
    return { busy: false, message: '', entries: (Array.isArray(media) ? media : []).map(function (item) { return { state: 'ready', media: Object.assign({}, item) }; }) };
  }

  function isCurrentAnnouncementMediaEditor(editor) {
    var form = document.getElementById('itemForm');
    var modal = document.getElementById('itemModal');
    return announcementMediaEditor === editor && !!editor && !!form && form.dataset.itemType === 'notice' && !!modal && !modal.hidden;
  }

  function announcementDraftError(content, editor) {
    if (!editor) return '请重新打开公告编辑器';
    if (editor.saving) return '公告正在保存，请等待服务器确认';
    if (editor.busy) return '媒体正在上传，请等待上传完成后保存';
    if (editor.entries.length > 10) return '每条公告最多添加 10 个图片或视频';
    if (editor.entries.some(function (entry) { return entry.state !== 'ready'; })) return '请先重新上传失败的文件，或将其移除后再保存';
    if (!String(content || '').trim() && !editor.entries.length) return '请填写公告正文，或至少添加一个图片 / 视频';
    return '';
  }

  function renderAnnouncementMedia() {
    var editor = announcementMediaEditor;
    var root = document.getElementById('announcementMediaEditor');
    var form = document.getElementById('itemForm');
    if (!root || !form || !editor || form.dataset.itemType !== 'notice') return;
    var list = root.querySelector('[data-announcement-media-list]');
    // Rerender only this media area, never the title/body or other editor fields.
    list.querySelectorAll('video').forEach(function (video) { video.pause(); });
    list.replaceChildren();
    editor.entries.forEach(function (entry, index) {
      var row = document.createElement('article'); row.className = 'announcement-media-item';
      var label = (entry.media && entry.media.type === 'video' || entry.file && /^video\//.test(entry.file.type) ? '视频' : '图片') + ' ' + (index + 1);
      var preview = document.createElement('div'); preview.className = 'announcement-media-preview';
      var media = entry.media || {};
      var url = announcementMediaUrl(media.url);
      if (entry.state === 'ready' && url) {
        var asset = document.createElement(media.type === 'video' ? 'video' : 'img');
        if (media.type === 'video') {
          asset.controls = true; asset.preload = 'metadata'; asset.playsInline = true;
          asset.setAttribute('aria-label', label + '预览');
          if (announcementMediaUrl(media.poster)) asset.poster = announcementMediaUrl(media.poster);
        } else { asset.alt = label + '预览'; asset.loading = 'eager'; asset.decoding = 'async'; }
        asset.addEventListener('error', function () { preview.textContent = '预览暂不可用，已上传的文件仍会保留'; }, { once: true });
        asset.src = url; preview.appendChild(asset);
      } else { preview.textContent = entry.state === 'uploading' ? '正在上传…' : entry.state === 'queued' ? '等待上传' : entry.state === 'failed' ? '上传未完成' : '预览暂不可用'; }
      var details = document.createElement('div'); details.className = 'announcement-media-details';
      var title = document.createElement('strong'); title.textContent = label; details.appendChild(title);
      if (entry.file) { var filename = document.createElement('span'); filename.className = 'announcement-media-filename'; filename.textContent = entry.file.name || '上传文件'; details.appendChild(filename); }
      if (entry.error) { var error = document.createElement('p'); error.className = 'announcement-media-error'; error.textContent = entry.error; details.appendChild(error); }
      var actions = document.createElement('div'); actions.className = 'announcement-media-actions';
      var controls = [['up', '上移', index === 0], ['down', '下移', index === editor.entries.length - 1], ['remove', '移除', false]];
      if (entry.state === 'failed') controls.unshift(['retry', '重新上传', false]);
      controls.forEach(function (control) {
        var button = document.createElement('button'); button.type = 'button'; button.className = 'button small ' + (control[0] === 'remove' ? 'danger' : 'soft');
        button.dataset.announcementMediaAction = control[0]; button.dataset.mediaIndex = String(index);
        button.textContent = control[1]; button.setAttribute('aria-label', control[1] + label); button.disabled = editor.busy || editor.saving || control[2]; actions.appendChild(button);
      });
      details.appendChild(actions); row.append(preview, details); list.appendChild(row);
    });
    if (!editor.entries.length) { var empty = document.createElement('p'); empty.className = 'announcement-media-empty'; empty.textContent = '还没有媒体。可以只写文字，也可以添加图片或视频。'; list.appendChild(empty); }
    root.querySelector('[data-announcement-media-count]').textContent = editor.entries.length + ' / 10';
    var status = root.querySelector('[data-announcement-media-status]'); status.textContent = editor.message;
    var fileInput = root.querySelector('input[type="file"]'); fileInput.disabled = editor.busy || editor.saving || editor.entries.length >= 10;
    form.querySelector('button[type="submit"]').disabled = editor.busy || editor.saving || editor.entries.some(function (entry) { return entry.state !== 'ready'; });
    root.setAttribute('aria-busy', editor.busy || editor.saving ? 'true' : 'false');
  }

  async function uploadAnnouncementEntries(editor, entries) {
    if (!isCurrentAnnouncementMediaEditor(editor) || editor.busy || editor.saving) return;
    editor.busy = true;
    for (var index = 0; index < entries.length; index += 1) {
      if (!isCurrentAnnouncementMediaEditor(editor)) return;
      var entry = entries[index]; entry.state = 'uploading'; entry.error = '';
      editor.message = '正在上传 ' + (index + 1) + ' / ' + entries.length + '，请等待完成后保存。'; renderAnnouncementMedia();
      try {
        var payload = await Auth.upload('tenant', entry.file, 'announcement-media');
        if (!isCurrentAnnouncementMediaEditor(editor)) return;
        entry.media = announcementUploadedMedia(entry.file, payload); entry.state = 'ready';
      } catch (error) {
        if (!isCurrentAnnouncementMediaEditor(editor)) return;
        entry.state = 'failed'; entry.error = (error && error.message || '上传未成功确认') + '。未自动重试；可移除，或手动重新上传（可能产生重复文件）。';
      }
    }
    if (!isCurrentAnnouncementMediaEditor(editor)) return;
    editor.busy = false;
    editor.message = editor.entries.some(function (entry) { return entry.state === 'failed'; }) ? '部分文件上传未完成，请重新上传或移除失败项；成功的文件已保留。' : '媒体已上传。请点击保存，才会发布到导航站。';
    renderAnnouncementMedia();
  }

  async function addAnnouncementFiles(files) {
    var editor = announcementMediaEditor;
    if (!isCurrentAnnouncementMediaEditor(editor) || editor.busy || editor.saving || !files.length) return;
    if (editor.entries.length + files.length > 10) { editor.message = '每条公告最多添加 10 个媒体，请减少选择数量。'; renderAnnouncementMedia(); return; }
    try { files.forEach(announcementFileType); }
    catch (error) { editor.message = error.message; renderAnnouncementMedia(); return; }
    var entries = files.map(function (file) { return { state: 'queued', file: file, error: '' }; });
    editor.entries = editor.entries.concat(entries);
    await uploadAnnouncementEntries(editor, entries);
  }

  function changeAnnouncementMedia(action, index) {
    var editor = announcementMediaEditor;
    if (!isCurrentAnnouncementMediaEditor(editor) || editor.busy || editor.saving || !Number.isInteger(index) || !editor.entries[index]) return;
    if (action === 'retry') {
      if (editor.entries[index].state === 'failed' && editor.entries[index].file) void uploadAnnouncementEntries(editor, [editor.entries[index]]);
      return;
    }
    if (action === 'remove') editor.entries.splice(index, 1);
    else {
      var target = action === 'up' ? index - 1 : action === 'down' ? index + 1 : -1;
      if (target < 0 || target >= editor.entries.length) return;
      var entry = editor.entries[index]; editor.entries[index] = editor.entries[target]; editor.entries[target] = entry;
    }
    editor.message = '媒体顺序和移除操作尚未保存；不会删除服务器原文件。'; renderAnnouncementMedia();
  }

  async function saveAnnouncementAndConfirm(form, message) {
    var editor = announcementMediaEditor;
    if (!isCurrentAnnouncementMediaEditor(editor) || editor.saving) return;
    editor.saving = true;
    var controls = Array.from(form.querySelectorAll('input, select, textarea, button')).map(function (control) { return { control: control, disabled: control.disabled }; });
    controls.forEach(function (item) { item.control.disabled = true; });
    form.setAttribute('aria-busy', 'true');
    editor.message = '正在保存公告，请等待服务器确认；此期间不能关闭或重复提交。'; renderAnnouncementMedia();
    var result;
    try { result = await persist(message); }
    catch (error) { showToast(error && error.message || '保存失败，请检查网络后重试'); result = null; }
    finally {
      if (isCurrentAnnouncementMediaEditor(editor)) {
        editor.saving = false;
        controls.forEach(function (item) { item.control.disabled = item.disabled; });
        form.removeAttribute('aria-busy');
      }
    }
    if (!isCurrentAnnouncementMediaEditor(editor)) return;
    if (result) { closeItemModal(); renderAll(); return; }
    editor.message = '保存未成功确认。文字和媒体草稿已保留，未自动重试；请核对后手动保存。'; renderAnnouncementMedia();
    var status = form.querySelector('[data-announcement-media-status]'); if (status) status.focus();
  }

  function openItemModal(type, id) {
    if (announcementMediaEditor && announcementMediaEditor.saving) { showToast('公告正在保存，请等待服务器确认'); return; }
    var item = findItem(type, id) || {};
    var form = document.getElementById('itemForm');
    var modal = document.getElementById('itemModal');
    var body = document.getElementById('itemModalBody');
    announcementMediaEditor = null;
    body.querySelectorAll('video').forEach(function (video) { video.pause(); });
    form.querySelector('button[type="submit"]').disabled = false;
    form.dataset.itemType = type;
    form.dataset.itemId = id || '';
    document.getElementById('itemModalTitle').textContent = (id ? '修改' : '添加') + itemTypeLabel(type);
    if (type === 'platform') {
      var currentTag = String(item.tag || '').trim();
      var currentBadgeType = !currentTag
        ? 'none'
        : (/官方|认证/.test(currentTag) || item.tagColor === 'verified'
            ? 'official'
            : (/热门|人气|热荐|热榜/.test(currentTag) || item.tagColor === 'hot' || item.tagColor === 'popularity' ? 'hot' : 'recommended'));
      body.innerHTML = '<div class="form-grid"><div class="field"><label>平台名称</label><input name="name" value="' + escapeHtml(item.name || '') + '" required /></div><div class="field"><label>卡片规格</label><div class="locked-control" aria-label="卡片规格固定为标准卡"><span class="locked-control-icon" aria-hidden="true"></span><span><strong>标准卡</strong><small>固定规格，不可调整</small></span></div></div><fieldset class="field full platform-badge-selector"><legend>角标样式</legend><div class="platform-badge-options"><label class="platform-badge-option platform-badge-option-none"><input type="radio" name="badgeType" value="none" ' + (currentBadgeType === 'none' ? 'checked' : '') + ' /><span class="admin-badge-preview admin-badge-preview-none">不显示</span><small>无角标</small></label><label class="platform-badge-option"><input type="radio" name="badgeType" value="hot" ' + (currentBadgeType === 'hot' ? 'checked' : '') + ' /><span class="admin-badge-preview admin-badge-preview-hot"><i aria-hidden="true"></i>热门</span><small>动态火焰</small></label><label class="platform-badge-option"><input type="radio" name="badgeType" value="recommended" ' + (currentBadgeType === 'recommended' ? 'checked' : '') + ' /><span class="admin-badge-preview admin-badge-preview-like"><i aria-hidden="true"></i>推荐</span><small>动态点赞</small></label><label class="platform-badge-option"><input type="radio" name="badgeType" value="official" ' + (currentBadgeType === 'official' ? 'checked' : '') + ' /><span class="admin-badge-preview admin-badge-preview-official"><i aria-hidden="true">V</i>官方</span><small>动态蓝 V</small></label></div><span class="field-hint">角标文字、颜色与动态效果均为固定规范，不支持自定义。</span></fieldset><div class="field"><label>按钮文字</label><input name="ctaText" maxlength="20" value="' + escapeHtml(item.ctaText || '点击进入') + '" /></div><div class="field full"><label>平台说明</label><input name="description" value="' + escapeHtml(item.description || '') + '" /></div><div class="field full"><label>跳转链接</label><input name="url" type="url" value="' + escapeHtml(item.url || '') + '" placeholder="https://... 或 http://..." /><span class="field-hint">支持带查询参数的完整 http/https 地址；优先使用 HTTPS。</span></div><div class="field full"><label>Logo 图片地址</label><input id="itemImageInput" name="logo" value="' + escapeHtml(item.logo || '') + '" /><label class="button small upload-button">上传 Logo<input type="file" accept="image/png,image/jpeg,image/webp" data-image-target="itemImageInput" data-preview-target="itemImagePreview" hidden /></label><div class="inline-image-preview"><img id="itemImagePreview" src="' + escapeHtml(item.logo || '/static/home/img/default-logo.svg') + '" alt="Logo 预览" /></div></div><div class="field"><label>排序</label><input name="sort" type="number" min="0" value="' + Number(item.sort != null ? item.sort : site.recommendedPlatforms.length + 1) + '" /></div><label class="check-field"><input name="pinned" type="checkbox" ' + (item.pinned === true ? 'checked' : '') + ' />置顶平台（优先显示）</label><label class="check-field"><input name="enabled" type="checkbox" ' + (item.enabled !== false ? 'checked' : '') + ' />在导航站显示</label></div>';
    }
    if (type === 'banner') {
      body.innerHTML = '<div class="form-grid"><div class="field full"><label>轮播图名称</label><input name="title" value="' + escapeHtml(item.title || '') + '" required /><span class="field-hint">保存时进行内容安全校验；默认仅展示图片，选择关联平台后才启用跳转。</span></div><div class="field full"><label>轮播图片地址</label><input id="itemImageInput" name="image" value="' + escapeHtml(item.image || '') + '" required /><span class="field-hint">推荐 1280×548 或同比例高清图，支持 JPG、PNG、静态/动态 WebP 与 GIF，单张不超过 20MB；前台会按图片真实比例展示。</span><label class="button small upload-button">上传轮播图片<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-image-target="itemImageInput" data-preview-target="itemImagePreview" hidden /></label><div class="inline-image-preview banner-preview"><img id="itemImagePreview" src="' + escapeHtml(item.image || '/reference-assets/ng-navigation-banner-animated-20260821.webp') + '" alt="轮播图预览" /></div></div><label class="check-field full"><input name="enabled" type="checkbox" ' + (item.enabled !== false ? 'checked' : '') + ' />在首页轮播中显示</label></div>';
    }
    if (type === 'service') {
      body.innerHTML = '<div class="form-grid"><div class="field"><label>客服名称</label><input name="name" value="' + escapeHtml(item.name || '') + '" required /></div><div class="field"><label>在线状态</label><select name="onlineStatus"><option value="online" ' + (item.onlineStatus !== 'away' && item.onlineStatus !== 'offline' ? 'selected' : '') + '>在线</option><option value="away" ' + (item.onlineStatus === 'away' ? 'selected' : '') + '>暂离</option><option value="offline" ' + (item.onlineStatus === 'offline' ? 'selected' : '') + '>离线</option></select></div><div class="field full"><label>说明文字</label><input name="subtitle" value="' + escapeHtml(item.subtitle || '') + '" /></div><div class="field full"><label>显示的联系方式</label><input name="contact" value="' + escapeHtml(item.contact || '') + '" placeholder="请输入联系方式" /></div><div class="field full"><label>跳转链接</label><input name="link" value="' + escapeHtml(item.link || '') + '" placeholder="填写联系方式或链接" /><span class="field-hint">保存时会进行安全校验；复制按钮始终保留。</span></div><div class="field full"><label>复制内容</label><input name="copyText" value="' + escapeHtml(item.copyText || '') + '" placeholder="点击“立即复制”时使用；留空则复制联系方式或链接" /></div><div class="field full"><label>客服图标地址</label><input id="itemImageInput" name="logo" value="' + escapeHtml(item.logo || '') + '" /><label class="button small upload-button">上传客服图标<input type="file" accept="image/png,image/jpeg,image/webp" data-image-target="itemImageInput" data-preview-target="itemImagePreview" hidden /></label><div class="inline-image-preview"><img id="itemImagePreview" src="' + escapeHtml(item.logo || '/reference-assets/ng50-service.webp') + '" alt="客服图标预览" /></div></div><div class="field"><label>启用时间</label><input name="activeFrom" type="datetime-local" value="' + escapeHtml(item.activeFrom || '') + '" /></div><div class="field"><label>停用时间</label><input name="activeTo" type="datetime-local" value="' + escapeHtml(item.activeTo || '') + '" /></div><div class="field"><label>排序</label><input name="sort" type="number" min="0" value="' + Number(item.sort != null ? item.sort : site.services.length + 1) + '" /></div><label class="check-field"><input name="isDefault" type="checkbox" ' + (item.isDefault ? 'checked' : '') + ' />设为默认客服</label><label class="check-field full"><input name="enabled" type="checkbox" ' + (item.enabled !== false ? 'checked' : '') + ' />在导航站显示</label></div>';
    }
    if (type === 'notice') {
      announcementMediaEditor = createAnnouncementMediaEditor(item.media);
      body.innerHTML = '<div class="form-grid"><div class="field full"><label for="announcementTitle">公告标题</label><input id="announcementTitle" name="title" maxlength="160" value="' + escapeHtml(item.title || '官方公告') + '" required /></div><div class="field full"><label for="announcementContent">公告正文</label><textarea id="announcementContent" name="content" rows="6" maxlength="3000" aria-describedby="announcementContentHint">' + escapeHtml(item.content || '') + '</textarea><span id="announcementContentHint" class="field-hint">支持纯文本、图文、图文视频，以及 [文字](https://...) 链接、**加粗**、[red]标红[/red]；已添加图片或视频时，正文可以留空。</span></div>'
        + '<section id="announcementMediaEditor" class="field full announcement-media-editor" aria-labelledby="announcementMediaTitle"><div class="announcement-media-heading"><strong id="announcementMediaTitle">图片与视频</strong><span data-announcement-media-count>0 / 10</span></div><label for="announcementMediaUpload">添加媒体（可多选）</label><input id="announcementMediaUpload" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm" aria-describedby="announcementMediaHint"><p id="announcementMediaHint" class="field-hint">最多 10 个。图片 ≤20MB，支持 GIF / 动态 WebP；视频 ≤100MB，支持 MP4 / WebM。上传完成后还需保存公告。</p><div class="announcement-media-list" data-announcement-media-list></div><p class="announcement-media-status" data-announcement-media-status role="status" aria-live="polite" tabindex="-1"></p></section>'
        + '<input name="placement" type="hidden" value="' + escapeHtml(item.placement || 'home') + '" /><div class="field full"><span class="field-hint">展示位置：消息中心 · 官方公告，不进入首页滚动条。</span></div><div class="field"><label for="announcementSort">排序</label><input id="announcementSort" name="sort" type="number" min="0" value="' + Number(item.sort != null ? item.sort : site.announcements.length + 1) + '" /></div><div class="field full"><label for="announcementUrl">详情跳转链接</label><input id="announcementUrl" name="url" value="' + escapeHtml(item.url || '') + '" placeholder="https://...，不跳转请留空" /><span class="field-hint">官方公告内容与链接保存时进行安全校验。</span></div><label class="check-field full"><input name="enabled" type="checkbox" ' + (item.enabled !== false ? 'checked' : '') + ' />发布并在前台展示</label></div>';
    }
    var responsivePrefix = type === 'banner' ? 'image' : 'logo';
    var responsiveField = document.createElement('input');
    responsiveField.type = 'hidden';
    responsiveField.name = responsivePrefix + 'Srcset';
    responsiveField.value = item[responsivePrefix + 'Srcset'] || '';
    body.appendChild(responsiveField);
    var avifResponsiveField = document.createElement('input');
    avifResponsiveField.type = 'hidden';
    avifResponsiveField.name = responsivePrefix + 'AvifSrcset';
    avifResponsiveField.value = item[responsivePrefix + 'AvifSrcset'] || '';
    body.appendChild(avifResponsiveField);
    prepareAnimatedImageInputs(body);
    if (type === 'banner') installContentActionFields(document.getElementById('itemForm'), item, false);
    modal.hidden = false;
    if (type === 'notice') renderAnnouncementMedia();
    body.querySelector('input')?.focus();
  }

  function closeItemModal() {
    if (announcementMediaEditor && announcementMediaEditor.saving) { showToast('公告正在保存，请等待服务器确认'); return false; }
    announcementMediaEditor = null;
    document.getElementById('itemModal').querySelectorAll('video').forEach(function (video) { video.pause(); });
    document.getElementById('itemModal').hidden = true;
    document.getElementById('itemForm').reset();
    document.getElementById('itemForm').querySelector('button[type="submit"]').disabled = false;
  }

  async function uploadImage(file, purpose) {
    if (!file) return '';
    if (!/^image\/(?:jpeg|png|webp|avif|gif)$/i.test(file.type || '')) throw new Error('只允许上传 JPG、PNG、WebP、AVIF 或 GIF 图片');
    if (file.size > 20 * 1024 * 1024) throw new Error('图片大小不能超过 20MB');
    var payload = await Auth.upload('tenant', file, purpose || 'general');
    var animated = payload.animated === true || file.type === 'image/gif';
    return { path: String(payload.path || payload.url || '').trim(), animated: animated, srcset: String(payload.srcset || '').trim(), avifSrcset: String(payload.avifSrcset || '').trim(), variants: payload.variants || [], avifVariants: payload.avifVariants || [] };
  }

  document.getElementById('siteAdminApp').innerHTML = shell();
  var topActions = document.querySelector('.top-actions');
  if (topActions) topActions.insertAdjacentHTML('afterbegin', '<button class="button soft site-bot-top-action" type="button" data-action="open-site-bot">打开机器人</button>');

  document.addEventListener('click', function (event) {
    var mediaAction = event.target.closest('[data-announcement-media-action]');
    if (mediaAction) { changeAnnouncementMedia(mediaAction.dataset.announcementMediaAction, Number(mediaAction.dataset.mediaIndex)); return; }
    var view = event.target.closest('[data-view]');
    if (view) { setView(view.dataset.view); return; }
    var action = event.target.closest('[data-action]');
    if (!action) return;
    if (action.dataset.action === 'open-site-bot') {
      action.disabled = true;
      var botWindow = window.open('about:blank', 'ng-site-notification-binding');
      if (botWindow) botWindow.opener = null;
      Auth.request('tenant', '/api/site-admin/telegram-notifications/bind-link', { method: 'POST', body: '{}' })
        .then(function (payload) {
          site.notifications = payload;
          if (botWindow) botWindow.location.replace(payload.bindUrl); else window.location.assign(payload.bindUrl);
          if (activeView === 'dashboard') renderPage('dashboard');
          showToast('已打开机器人，请在 10 分钟内点击开始完成绑定');
          refreshSiteNotificationStatus(1);
        })
        .catch(function (error) {
          if (botWindow) botWindow.close();
          showToast(error.message || '机器人暂时无法打开');
        })
        .finally(function () { action.disabled = false; });
      return;
    }
    if (action.dataset.action === 'toggle-support-chat') {
      action.disabled = true;
      var enableSupport = site.notifications && site.notifications.supportBotEnabled === false;
      Auth.request('tenant', '/api/site-admin/telegram-notifications/support-settings', { method: 'PUT', body: JSON.stringify({ enabled: !!enableSupport }) })
        .then(function (notification) {
          window.clearTimeout(siteNotificationPollTimer);
          site.notifications = notification;
          if (activeView === 'dashboard') renderPage('dashboard');
          showToast(notification.supportBotEnabled === false ? '在线客服已关闭，绑定已保留' : notification.supportChatEnabled ? '在线客服已开启' : '请完成推送与客服授权设置');
        })
        .catch(function (error) { showToast(error.message || '客服设置保存失败'); })
        .finally(function () { action.disabled = false; });
      return;
    }
    if (action.dataset.action === 'open-support-bot') {
      action.disabled = true;
      var supportWindow = window.open('about:blank', 'ng-site-support-binding');
      if (supportWindow) supportWindow.opener = null;
      Auth.request('tenant', '/api/site-admin/telegram-notifications/support-bind-link', { method: 'POST', body: '{}' })
        .then(function (payload) {
          site.notifications = Object.assign({}, site.notifications || {}, payload);
          if (supportWindow) supportWindow.location.replace(payload.supportBindUrl); else window.location.assign(payload.supportBindUrl);
          if (activeView === 'dashboard') renderPage('dashboard');
          showToast('已打开客服机器人，请使用当前绑定账号点击开始');
          refreshSupportAuthorization(1);
        })
        .catch(function (error) {
          if (supportWindow) supportWindow.close();
          showToast(error.message || '客服机器人暂时无法打开');
        })
        .finally(function () { action.disabled = false; });
      return;
    }
    if (action.dataset.action === 'remove-site-bot-binding') {
      if (!window.confirm('确定解除当前使用人与“' + site.name + '”的 Telegram 推送绑定吗？')) return;
      action.disabled = true;
      Auth.request('tenant', '/api/site-admin/telegram-notifications/binding', { method: 'DELETE' })
        .then(function (notification) {
          window.clearTimeout(siteNotificationPollTimer);
          site.notifications = notification;
          if (activeView === 'dashboard') renderPage('dashboard');
          showToast('已解除绑定，该使用人不会再收到本站推送');
        })
        .catch(function (error) { showToast(error.message || '解除绑定失败'); })
        .finally(function () { action.disabled = false; });
      return;
    }
    if (action.dataset.action === 'check-content-links') {
      action.disabled = true;
      showToast('正在巡检全部内容链接…');
      Auth.request('tenant', '/api/site-admin/link-health/check', { method: 'POST', body: '{}' })
        .then(function () { return Auth.request('tenant', '/api/site-admin/link-health'); })
        .then(function (rows) {
          site.linkHealth = Array.isArray(rows) ? rows : [];
          var page = document.querySelector('[data-page="analytics"]');
          if (page && activeView === 'analytics') renderPage('analytics'); else if (page) page.dataset.stale = 'true';
          showToast('内容链接巡检完成');
        })
        .catch(function (error) { showToast(error.message || '内容链接巡检失败'); })
        .finally(function () { action.disabled = false; });
      return;
    }
    if (action.dataset.action === 'add-item') openItemModal(action.dataset.itemType, '');
    if (action.dataset.action === 'edit-item') openItemModal(action.dataset.itemType, action.dataset.itemId);
    if (action.dataset.action === 'close-item-modal') closeItemModal();
    if (action.dataset.action === 'logout-tenant') {
      if (announcementMediaEditor && announcementMediaEditor.saving) { showToast('公告正在保存，请等待服务器确认后退出'); return; }
      if (!window.confirm('确定退出当前子后台账号吗？')) return;
      closeItemModal();
      action.disabled = true;
      Auth.endSession('tenant').then(function () { location.replace('/site-admin/login.html'); })
        .catch(function (error) { showToast(error.message || '退出失败，请重试'); })
        .finally(function () { action.disabled = false; });
      return;
    }
    if (action.dataset.action === 'delete-item') {
      var collection = itemCollection(action.dataset.itemType);
      var item = findItem(action.dataset.itemType, action.dataset.itemId);
      if (item && window.confirm('确定删除“' + (item.name || item.title || '这条内容') + '”吗？')) {
        var index = collection.indexOf(item);
        if (index >= 0) collection.splice(index, 1);
        Data.addActivity(state, site.id, '内容', tenant.displayName + '删除了' + itemTypeLabel(action.dataset.itemType));
        persist('已删除并同步到导航站');
        renderAll();
      }
    }
  });

  document.addEventListener('change', async function (event) {
    if (event.target.id === 'announcementMediaUpload') {
      var announcementFiles = Array.from(event.target.files || []);
      event.target.value = '';
      await addAnnouncementFiles(announcementFiles);
      return;
    }
    if (event.target.closest && event.target.closest('#tenantSettingsForm') && ['theme', 'defaultMode'].includes(event.target.name)) {
      var preview = document.getElementById('themeLivePreview');
      if (preview) {
        var previewForm = event.target.form;
        var previewData = new FormData(previewForm);
        var previewTheme = String(previewData.get('theme') || 'original');
        var previewMode = String(previewData.get('defaultMode') || 'light');
        preview.dataset.previewTheme = previewTheme;
        preview.dataset.previewMode = previewMode;
        preview.querySelectorAll('img,picture').forEach(function (image) { image.remove(); });
      }
      return;
    }
    var colorInput = event.target.closest('.color-control input[type="color"]');
    if (colorInput) {
      var colorText = colorInput.parentElement.querySelector('input[type="text"], input:not([type])');
      if (colorText) colorText.value = colorInput.value;
      return;
    }
    var fileInput = event.target.closest('input[type="file"][data-image-target]');
    if (!fileInput || !fileInput.files || !fileInput.files[0]) return;
    fileInput.disabled = true;
    try {
      showToast('正在上传图片…');
      var targetName = String(fileInput.dataset.imageTarget || '');
      var purpose = /ogImage|social/i.test(targetName) ? 'social' : /banner/i.test(targetName) || targetName === 'itemImageInput' && document.getElementById('itemForm').dataset.itemType === 'banner' ? 'banner' : /favicon/i.test(targetName) ? 'favicon' : /popup/i.test(targetName) ? 'popup' : 'logo';
      var uploaded = await uploadImage(fileInput.files[0], purpose);
      var imageUrl = uploaded.path;
      var target = document.getElementById(fileInput.dataset.imageTarget);
      if (target) {
        target.value = imageUrl;
        var hiddenName = target.name + 'Srcset';
        var hidden = target.form && target.form.querySelector('input[type="hidden"][name="' + hiddenName + '"]');
        if (!hidden && target.form) { hidden = document.createElement('input'); hidden.type = 'hidden'; hidden.name = hiddenName; target.form.appendChild(hidden); }
        if (hidden) hidden.value = uploaded.srcset;
        var avifHiddenName = target.name + 'AvifSrcset';
        var avifHidden = target.form && target.form.querySelector('input[type="hidden"][name="' + avifHiddenName + '"]');
        if (!avifHidden && target.form) { avifHidden = document.createElement('input'); avifHidden.type = 'hidden'; avifHidden.name = avifHiddenName; target.form.appendChild(avifHidden); }
        if (avifHidden) avifHidden.value = uploaded.avifSrcset;
      }
      var preview = fileInput.dataset.previewTarget ? document.getElementById(fileInput.dataset.previewTarget) : null;
      if (preview) preview.src = imageUrl + (imageUrl.indexOf('?') >= 0 ? '&' : '?') + 'v=' + Date.now();
      showToast(uploaded.animated ? '动图上传成功，已保留原动画，请点击保存' : '图片上传成功，请点击保存');
    } catch (error) {
      fileInput.value = '';
      showToast(error.message || '图片上传失败');
    } finally {
      fileInput.disabled = false;
    }
  });

  document.addEventListener('submit', function (event) {
    event.preventDefault();
    if (event.target.id === 'siteNotificationForm') {
      var notificationForm = new FormData(event.target);
      var notificationSubmit = event.target.querySelector('button[type="submit"]');
      notificationSubmit.disabled = true;
      Auth.request('tenant', '/api/site-admin/telegram-notifications', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: notificationForm.get('enabled') === 'on',
          dailySummaryEnabled: notificationForm.get('dailySummaryEnabled') === 'on',
          anomalyEnabled: notificationForm.get('anomalyEnabled') === 'on',
        }),
      }).then(function (notification) {
        site.notifications = notification;
        if (activeView === 'dashboard') renderPage('dashboard');
        showToast('当前导航站的推送设置已保存');
      }).catch(function (error) {
        showToast(error.message || '推送设置保存失败');
        notificationSubmit.disabled = false;
      });
      return;
    }
    if (event.target.id === 'tenantPasswordForm') {
      var passwordForm = new FormData(event.target);
      var currentPassword = String(passwordForm.get('currentPassword') || '');
      var newPassword = String(passwordForm.get('newPassword') || '');
      var confirmPassword = String(passwordForm.get('confirmPassword') || '');
      var submitButton = event.target.querySelector('button[type="submit"]');
      var groups = [/[a-z]/.test(newPassword), /[A-Z]/.test(newPassword), /\d/.test(newPassword), /[^A-Za-z0-9]/.test(newPassword)].filter(Boolean).length;
      if (newPassword.length < 12 || newPassword.length > 128) { showToast('新密码长度必须为 12 至 128 位'); return; }
      if (groups < 3) { showToast('新密码需包含大写、小写、数字、特殊字符中的至少三类'); return; }
      if (newPassword !== confirmPassword) { showToast('两次输入的新密码不一致'); return; }
      if (currentPassword === newPassword) { showToast('新密码不能与当前密码相同'); return; }
      submitButton.disabled = true;
      submitButton.textContent = '正在修改…';
      Auth.request('tenant', '/api/site-admin/auth/password', { method: 'PATCH', body: JSON.stringify({ currentPassword: currentPassword, newPassword: newPassword }) })
        .then(function () {
          event.target.reset();
          showToast('密码修改成功，即将重新登录');
          window.setTimeout(function () { Auth.logoutTenant(); location.replace('/site-admin/login.html?passwordChanged=1'); }, 900);
        })
        .catch(function (error) {
          showToast(error.message || '密码修改失败');
          submitButton.disabled = false;
          submitButton.textContent = '修改登录密码';
        });
      return;
    }
    if (event.target.id === 'itemForm') {
      var itemForm = new FormData(event.target);
      var itemType = event.target.dataset.itemType;
      var itemId = event.target.dataset.itemId;
      if (itemType === 'notice') {
        var noticeError = announcementDraftError(itemForm.get('content'), announcementMediaEditor);
        if (noticeError) {
          showToast(noticeError);
          if (announcementMediaEditor) { announcementMediaEditor.message = noticeError; renderAnnouncementMedia(); }
          var mediaStatus = document.querySelector('[data-announcement-media-status]');
          if (mediaStatus) mediaStatus.focus();
          return;
        }
      }
      var collection = itemCollection(itemType);
      var submittedPlatformName = itemType === 'platform' ? String(itemForm.get('name') || '').trim() : '';
      var submittedPlatform = itemType === 'platform' ? {
        name: submittedPlatformName,
        description: String(itemForm.get('description') || '').trim(),
        ctaText: String(itemForm.get('ctaText') || '').trim(),
        url: String(itemForm.get('url') || '').trim(),
      } : null;
      if (itemType === 'platform' && recommendationPlatformBlocked(submittedPlatform)) { showToast(RECOMMENDATION_PLATFORM_BLOCK_MESSAGE); return; }
      if (itemType === 'platform' && !recommendationPlatformAllowed(submittedPlatformName)) { showToast(RECOMMENDATION_PLATFORM_REJECT_MESSAGE); return; }
      var item = findItem(itemType, itemId);
      var isNew = !item;
      if (!item) {
        item = { id: itemType === 'notice' && itemId ? itemId : itemType + '-' + site.id + '-' + Date.now() };
        collection.push(item);
      }
      if (itemType === 'platform') {
        var platformUrlInput = String(itemForm.get('url') || '').trim();
        var platformUrl = externalLink(platformUrlInput);
        if (platformUrlInput && !platformUrl) { showToast('跳转链接必须是完整的 http:// 或 https:// 地址'); return; }
        var badgeType = String(itemForm.get('badgeType') || 'none');
        var badgePreset = {
          none: { tag: '', tagColor: '' },
          hot: { tag: '热门', tagColor: 'hot' },
          recommended: { tag: '推荐', tagColor: 'premium' },
          official: { tag: '官方', tagColor: 'verified' },
        }[badgeType];
        if (!badgePreset) { showToast('角标只能选择热门、推荐或官方'); return; }
        Object.assign(item, { name: submittedPlatformName, tag: badgePreset.tag, tagColor: badgePreset.tagColor, displayStyle: 'standard', pinned: itemForm.get('pinned') === 'on', ctaText: String(itemForm.get('ctaText') || '点击进入').trim().slice(0, 20) || '点击进入', description: String(itemForm.get('description') || '').trim(), url: platformUrl, logo: String(itemForm.get('logo') || '').trim(), logoSrcset: String(itemForm.get('logoSrcset') || '').trim(), logoAvifSrcset: String(itemForm.get('logoAvifSrcset') || '').trim(), sort: Number(itemForm.get('sort')) || 0, enabled: itemForm.get('enabled') === 'on' });
      }
      if (itemType === 'tool') {
        Object.assign(item, { name: String(itemForm.get('name') || '').trim(), group: String(itemForm.get('group') || 'other'), note: String(itemForm.get('note') || '').trim(), url: String(itemForm.get('url') || '').trim(), logo: String(itemForm.get('logo') || '').trim(), logoSrcset: String(itemForm.get('logoSrcset') || '').trim(), logoAvifSrcset: String(itemForm.get('logoAvifSrcset') || '').trim(), sort: Number(itemForm.get('sort')) || 0, enabled: itemForm.get('enabled') === 'on' });
      }
      if (itemType === 'banner') {
        Object.assign(item, { title: String(itemForm.get('title') || '').trim(), image: String(itemForm.get('image') || '').trim(), imageSrcset: String(itemForm.get('imageSrcset') || '').trim(), imageAvifSrcset: String(itemForm.get('imageAvifSrcset') || '').trim(), enabled: itemForm.get('enabled') === 'on' });
        delete item.url;
        var bannerAction = contentActionFromForm(itemForm);
        if (bannerAction) item.action = bannerAction; else delete item.action;
      }
      if (itemType === 'service') {
        if (itemForm.get('isDefault') === 'on') collection.forEach(function (service) { service.isDefault = false; });
        Object.assign(item, { name: String(itemForm.get('name') || '').trim(), subtitle: String(itemForm.get('subtitle') || '').trim(), contact: String(itemForm.get('contact') || '').trim(), link: String(itemForm.get('link') || '').trim(), copyText: String(itemForm.get('copyText') || '').trim(), logo: String(itemForm.get('logo') || '').trim(), logoSrcset: String(itemForm.get('logoSrcset') || '').trim(), logoAvifSrcset: String(itemForm.get('logoAvifSrcset') || '').trim(), onlineStatus: String(itemForm.get('onlineStatus') || 'online'), activeFrom: String(itemForm.get('activeFrom') || ''), activeTo: String(itemForm.get('activeTo') || ''), isDefault: itemForm.get('isDefault') === 'on', sort: Number(itemForm.get('sort')) || 0, enabled: itemForm.get('enabled') === 'on' });
      }
      if (itemType === 'notice') {
        Object.assign(item, { title: String(itemForm.get('title') || '官方公告').trim().slice(0, 160) || '官方公告', content: String(itemForm.get('content') || '').trim(), media: announcementMediaEditor.entries.map(function (entry) { return Object.assign({}, entry.media); }), placement: String(itemForm.get('placement') || 'home'), url: String(itemForm.get('url') || '').trim(), publishedAt: item.publishedAt || new Date().toISOString(), sort: Number(itemForm.get('sort')) || 0, enabled: itemForm.get('enabled') === 'on' });
      }
      Data.addActivity(state, site.id, '内容', tenant.displayName + (isNew ? '添加了' : '修改了') + itemTypeLabel(itemType));
      if (itemType === 'notice') {
        // A failed/uncertain save must keep this ID for an explicit retry, so
        // an already-committed new notice cannot be duplicated with a new ID.
        event.target.dataset.itemId = item.id;
        void saveAnnouncementAndConfirm(event.target, (isNew ? '已添加' : '已保存') + '并同步到导航站');
        return;
      }
      persist((isNew ? '已添加' : '已保存') + '并同步到导航站');
      closeItemModal();
      renderAll();
    }
    if (event.target.id === 'logoForm') {
      var logoForm = new FormData(event.target);
      site.brandLogo.light = String(logoForm.get('light') || '').trim();
      site.brandLogo.dark = String(logoForm.get('dark') || '').trim() || site.brandLogo.light;
      Data.addActivity(state, site.id, '品牌', tenant.displayName + '更新了导航站 Logo');
      persist('导航站 Logo 已同步');
      renderAll();
    }
    if (event.target.id === 'homePopupForm') {
      var homePopupForm = new FormData(event.target);
      var titleColor = String(homePopupForm.get('titleColorText') || homePopupForm.get('titleColor') || '').trim();
      var textColor = String(homePopupForm.get('textColorText') || homePopupForm.get('textColor') || '').trim();
      var popupEnabled = homePopupForm.get('enabled') === 'on';
      var popupTitle = String(homePopupForm.get('title') || '').trim();
      var popupContent = String(homePopupForm.get('content') || '').trim();
      var popupImage = String(homePopupForm.get('image') || '').trim();
      if (!/^#[0-9a-f]{6}$/i.test(titleColor) || !/^#[0-9a-f]{6}$/i.test(textColor)) { showToast('文字颜色必须是 #RRGGBB 格式'); return; }
      if (popupEnabled && !popupTitle && !popupContent && !popupImage) { showToast('启用弹窗后至少需要填写图片、标题或正文中的一项'); return; }
      site.homePopup = {
        id: String((site.homePopup && site.homePopup.id) || ('home-popup-' + site.id)),
        enabled: popupEnabled,
        title: popupTitle,
        content: popupContent,
        image: popupImage,
        imageSrcset: String(homePopupForm.get('imageSrcset') || '').trim(),
        imageAvifSrcset: String(homePopupForm.get('imageAvifSrcset') || '').trim(),
        titleColor: titleColor.toLowerCase(),
        textColor: textColor.toLowerCase(),
        template: ['notice', 'image', 'reward', 'urgent'].includes(String(homePopupForm.get('template'))) ? String(homePopupForm.get('template')) : 'notice',
        frequency: ['always', 'session', 'daily'].includes(String(homePopupForm.get('frequency'))) ? String(homePopupForm.get('frequency')) : 'session',
        closeOnBackdrop: homePopupForm.get('closeOnBackdrop') === 'on',
        ...(contentActionFromForm(homePopupForm) ? { action: contentActionFromForm(homePopupForm) } : {}),
      };
      Data.addActivity(state, site.id, '首页弹窗', tenant.displayName + '更新了进入首页广告弹窗');
      persist('首页广告弹窗已同步');
      renderAll();
    }
    if (event.target.id === 'lineBrandForm') {
      var lineBrandForm = new FormData(event.target);
      site.content = site.content || {};
      site.content.lineLogoLight = String(lineBrandForm.get('lineLight') || '').trim();
      site.content.lineLogoDark = String(lineBrandForm.get('lineDark') || '').trim();
      site.brandLogo.favicon = String(lineBrandForm.get('favicon') || '').trim() || '/static/home/img/default-favicon.svg';
      Data.addActivity(state, site.id, '品牌', tenant.displayName + '更新了线路站 Logo 与 favicon');
      persist('线路站 Logo 与 favicon 已同步');
      renderAll();
    }
    if (event.target.id === 'serviceModeForm') {
      var serviceModeForm = new FormData(event.target);
      site.serviceSettings.mode = String(serviceModeForm.get('mode') || 'sequence');
      Data.addActivity(state, site.id, '客服', tenant.displayName + '更新了客服展示方式');
      persist('客服展示方式已同步');
      renderAll();
    }
    if (event.target.id === 'scrollingAnnouncementForm') {
      site.content.announcement = String(new FormData(event.target).get('announcement') || '').trim();
      Data.addActivity(state, site.id, '滚动公告', tenant.displayName + '更新了首页滚动文字'); persist('滚动公告文字已保存', { scrollingAnnouncementEdit: true }); renderAll();
    }
    if (event.target.id === 'tenantContentForm') {
      var contentForm = new FormData(event.target);
      ['siteTitle','heroTitle','heroSubtitle'].forEach(function (key) { site.content[key] = String(contentForm.get(key) || '').trim(); });
      Data.addActivity(state, site.id, '内容', tenant.displayName + '更新了页面文字'); persist('当前网站内容已保存'); renderAll();
    }
    if (event.target.id === 'tenantSettingsForm') {
      var settings = new FormData(event.target);
      var themeNames = { original: '原始 UI', cosmic: '星空宇宙', aurora: '极光幻境', particles: '数字未来', esports: '电竞竞技', arcade: '电玩娱乐', gold: '曜金旗舰', botanical: '松语鎏金', porcelain: '青瓷雅韵', ink: '水墨竹影', pearl: '月白流光', ocean: '深海蓝调' };
      var selected = String(settings.get('theme') || 'original');
      var enabledThemes = settings.getAll('enabledThemes').map(String);
      if (enabledThemes.indexOf('original') < 0) enabledThemes.unshift('original');
      if (enabledThemes.indexOf(selected) < 0) enabledThemes.push(selected);
      site.name = String(settings.get('name') || '').trim();
      site.theme = themeNames[selected] || '原始 UI';
      site.appearance = { defaultTheme: selected, enabledThemes: enabledThemes, defaultMode: String(settings.get('defaultMode') || 'light') === 'dark' ? 'dark' : 'light', motionLevel: String(settings.get('motionLevel') || 'standard'), floatingHubEnabled: settings.get('floatingHubEnabled') === 'on', cardDensity: String(settings.get('cardDensity') || 'comfortable') === 'compact' ? 'compact' : 'comfortable', allowUserTheme: false, allowUserMotion: false };
      Data.addActivity(state, site.id, '主题', tenant.displayName + '更新了 UI 皮肤与动效策略'); persist('主题与基础设置已保存'); renderAll();
    }
  });

  document.addEventListener('input', function (event) {
    var imageInput = event.target && event.target.closest ? event.target.closest('#itemImageInput, #homePopupImageInput, #lightLogoInput, #darkLogoInput, #lineLightLogoInput, #lineDarkLogoInput') : null;
    clearImageInputVariants(imageInput);
  });

  document.getElementById('menuToggle').addEventListener('click', function () { document.getElementById('sidebar').classList.add('is-open'); document.getElementById('mobileBackdrop').hidden = false; });
  document.querySelectorAll('.side-group').forEach(function (group) {
    group.addEventListener('toggle', function () {
      if (!group.open) return;
      document.querySelectorAll('.side-group').forEach(function (other) { if (other !== group) other.open = false; });
    });
  });
  document.getElementById('mobileBackdrop').addEventListener('click', function (event) { document.getElementById('sidebar').classList.remove('is-open'); event.currentTarget.hidden = true; });
  document.getElementById('itemModal').addEventListener('click', function (event) { if (event.target === event.currentTarget) closeItemModal(); });
  window.addEventListener('hashchange', function () { setView(location.hash.replace('#','') || 'dashboard', false); });
  window.addEventListener('ng-control-data-change', function () { renderAll(); });
  window.addEventListener('pagehide', function () {
    window.clearTimeout(siteNotificationPollTimer);
    siteNotificationPollTimer = 0;
  });

  document.title = site.name + ' · 独立管理后台';
  renderAll();
})();
