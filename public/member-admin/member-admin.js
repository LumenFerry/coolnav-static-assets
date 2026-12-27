(() => {
  'use strict';
  if (window.__NG_ADMIN_PAGE__) return;
  window.__NG_ADMIN_PAGE__ = true;

  const API = (window.__NAV_CONFIG__ && window.__NAV_CONFIG__.API_BASE_URL) || '/api';
  const Auth = window.NGControlAuth;
  let identityCatalog = null;
  let rewardConfigBaseline = null;
  let redirecting = false;

  if (!Auth || !Auth.masterSession()) {
    redirectToLogin(false);
    return;
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  const $ = (id) => document.getElementById(id);

  async function controlLoginUrl(expired) {
    let target = new URL('/control-center/login.html', window.location.origin);
    try {
      const response = await fetch('/api/public/site-config', { headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'same-origin' });
      const payload = await response.json();
      const configured = new URL(String(payload.controlCenterUrl || ''));
      if (!response.ok || configured.protocol !== 'https:' || configured.username || configured.password || configured.pathname !== '/control-center/login.html') throw new Error('invalid control center URL');
      target = configured;
    } catch { /* Same-origin fallback remains valid on the control-center host. */ }
    target.searchParams.set('next', '/member-admin/');
    if (expired) target.searchParams.set('expired', '1');
    return target.href;
  }

  function redirectToLogin(expired = true) {
    if (redirecting) return;
    redirecting = true;
    Auth?.logoutMaster?.();
    controlLoginUrl(expired).then((url) => window.location.replace(url));
  }

  async function api(path, options = {}) {
    const { headers = {}, ...requestOptions } = options;
    const response = await fetch(API + path, {
      ...requestOptions,
      headers: { 'Content-Type': 'application/json', ...headers },
    });
    let payload = null;
    try { payload = await response.json(); } catch { /* empty */ }
    if (!response.ok) {
      if (response.status === 401) redirectToLogin();
      const error = new Error((payload && payload.message) || '请求失败');
      error.status = response.status;
      throw error;
    }
    return payload;
  }
  async function apiForm(path, body) {
    const response = await fetch(API + path, { method: 'POST', headers: authHeaders(), body });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.message || '上传失败');
    return payload;
  }
  function authHeaders() {
    const value = Auth.masterSession()?.token || '';
    return value ? { Authorization: 'Bearer ' + value } : {};
  }

  function panelFeedback(root, message, tone = '') {
    if (!root) return;
    let status = root.querySelector('[data-admin-feedback]');
    if (!status) {
      status = document.createElement('p');
      status.className = 'ng-admin-feedback';
      status.dataset.adminFeedback = '1';
      root.appendChild(status);
    }
    status.dataset.tone = tone;
    status.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    status.textContent = message;
    return status;
  }

  function loadFailure(id, error, retry) {
    if (error.status === 401) return;
    const status = panelFeedback($(id), error.message || '加载失败，请重试', 'error');
    if (!status) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ng-admin-status-btn';
    button.textContent = '重新加载';
    button.addEventListener('click', () => runAction(button, $(id), retry));
    status.append(' ', button);
  }

  async function runAction(button, root, task, lockFields = false) {
    if (button.dataset.pending === 'true') return;
    button.dataset.pending = 'true';
    button.setAttribute('aria-busy', 'true');
    const controls = [...new Set([button, ...(lockFields ? root.querySelectorAll('input,select,textarea,button') : [])])];
    const disabled = controls.map((control) => control.disabled);
    controls.forEach((control) => { control.disabled = true; });
    panelFeedback(root, '正在处理，请稍候…');
    try {
      const message = await task();
      if (typeof message === 'string') panelFeedback(root, message, 'success');
      else root.querySelector('[data-admin-feedback]:not([data-tone="error"])')?.remove();
    } catch (error) {
      if (error.status !== 401) panelFeedback(root, error.message || '操作失败，请重试', 'error');
    } finally {
      controls.forEach((control, index) => { control.disabled = disabled[index]; });
      delete button.dataset.pending;
      button.removeAttribute('aria-busy');
    }
  }

  function emptyTable(root, columns, message) {
    const body = root.querySelector('tbody');
    if (body && !body.children.length) {
      body.closest('table').classList.add('is-empty');
      body.innerHTML = '<tr><td class="ng-admin-empty" colspan="' + columns + '">' + esc(message) + '</td></tr>';
    }
  }

  async function loadAll() {
    ['ng-admin-overview', 'ng-admin-switches', 'ng-admin-rules', 'ng-admin-member-list', 'ng-admin-issue-list', 'ng-admin-reward-list', 'ng-admin-site-switches'].forEach((id) => {
      if ($(id) && !$(id).children.length) panelFeedback($(id), '正在加载…');
    });
    const switches = api('/admin/member-system/switches', { headers: authHeaders() });
    await Promise.allSettled([loadOverview(), loadSwitches(switches), loadRules(switches), loadIdentityConfig(), loadRewardConfig(), loadMembers(), loadIssues(), loadRewards(), loadSiteSwitches()]);
  }

  async function loadOverview() {
    try {
      const data = await api('/admin/member-system/overview', { headers: authHeaders() });
      $('ng-admin-overview').innerHTML = [
        ['会员总数', data.members], ['今日新增', data.todayNewMembers], ['活跃会话', data.activeSessions],
        ['彩票票数', data.tickets], ['奖励记录', data.rewards], ['进行中期次', data.activeIssues],
      ].map(([label, value]) => '<div class="ng-admin-stat"><strong>' + esc(value) + '</strong><span>' + label + '</span></div>').join('');
    } catch (error) {
      if (error.status !== 401) $('ng-admin-overview').innerHTML = '<div class="ng-admin-error show">' + esc(error.message || '概览加载失败') + '</div>';
    }
  }

  async function loadSwitches(prefetched) {
    try {
      const data = await (prefetched || api('/admin/member-system/switches', { headers: authHeaders() }));
      const box = $('ng-admin-switches');
      box.innerHTML = '';
      [['enabled', '会员系统'], ['rankEnabled', '战神榜'], ['lotteryEnabled', '每日彩票']].forEach(([key, label]) => {
        const item = document.createElement('label');
        item.className = 'ng-admin-switch';
        item.innerHTML = '<input type="checkbox" ' + (data[key] !== false ? 'checked' : '') + '> ' + label;
        item.querySelector('input').addEventListener('change', (event) => {
          const input = event.target;
          const patch = { enabled: data.enabled, rankEnabled: data.rankEnabled, lotteryEnabled: data.lotteryEnabled };
          patch[key] = input.checked;
          runAction(input, box, async () => {
            try { await api('/admin/member-system/switches', { method: 'PUT', headers: authHeaders(), body: JSON.stringify(patch) }); }
            catch (error) { input.checked = data[key] !== false; throw error; }
            await loadSwitches();
          }, true);
        });
        box.appendChild(item);
      });
    } catch (error) { loadFailure('ng-admin-switches', error, loadSwitches); }
  }

  async function loadRules(prefetched) {
    try {
      const data = await (prefetched || api('/admin/member-system/switches', { headers: authHeaders() }));
      const rules = data.rules || {};
      const labels = { pageview: '页面浏览', trial: '试玩', invite: '有效邀请', platform_click: '平台点击', post: '投稿（审核通过）' };
      const box = $('ng-admin-rules');
      box.innerHTML = Object.keys(labels).map((kind) => {
        const rule = rules[kind] || { points: 0, dailyCap: 0 };
        return '<div class="ng-admin-rule"><strong>' + labels[kind] + '</strong>' +
          '<label>单次积分 <input type="number" min="0" max="1000" data-kind="' + kind + '" data-field="points" value="' + esc(rule.points) + '"></label>' +
          '<label>每日上限 <input type="number" min="0" max="100000" data-kind="' + kind + '" data-field="dailyCap" value="' + esc(rule.dailyCap) + '"></label></div>';
      }).join('') + '<div class="ng-admin-actions"><button type="button" class="ng-admin-submit" id="ng-admin-rules-save">保存规则</button></div>';
      $('ng-admin-rules-save').addEventListener('click', (event) => {
        if (![...box.querySelectorAll('[data-kind]')].every((input) => input.reportValidity())) return;
        const patch = {};
        box.querySelectorAll('[data-kind]').forEach((input) => {
          patch[input.dataset.kind] = patch[input.dataset.kind] || {};
          patch[input.dataset.kind][input.dataset.field] = Number(input.value) || 0;
        });
        runAction(event.currentTarget, box, async () => {
          await api('/admin/member-system/rules', { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ rules: patch }) });
          return '规则已保存，影响后续计分';
        }, true);
      });
    } catch (error) { loadFailure('ng-admin-rules', error, loadRules); }
  }

  function selectOptions(items, selected) {
    return items.map(([value, label]) => '<option value="' + esc(value) + '" ' + (String(value) === String(selected) ? 'selected' : '') + '>' + esc(label) + '</option>').join('');
  }

  function frameEditorHtml(frame, isNew = false) {
    const style = {
      key: frame.key, name: frame.name, effect: frame.effect, primaryColor: frame.primaryColor,
      secondaryColor: frame.secondaryColor,
      assetUrl: frame.assetVersion > 0 ? '/api/public/identity/frames/' + encodeURIComponent(frame.key) + '?v=' + Number(frame.assetVersion) : frame.builtinAsset || null,
    };
    const preview = window.NGIdentity?.frameHtml({ level: 18, avatarInitial: '示', frame: frame.key, frameStyle: style }) || '';
    return '<article class="ng-identity-config-row ng-frame-config-row" data-frame-row data-original-key="' + (isNew ? '' : esc(frame.key)) + '">' +
      '<div class="ng-identity-config-preview">' + preview + '<strong>' + esc(frame.name) + '</strong><span>' + esc(frame.rarity || 'common') + '</span></div>' +
      '<div class="ng-identity-config-fields">' +
      '<label>唯一标识<input data-field="key" maxlength="40" value="' + esc(frame.key) + '" ' + (isNew ? '' : 'readonly') + '></label>' +
      '<label>显示名称<input data-field="name" maxlength="40" value="' + esc(frame.name) + '"></label>' +
      '<label>展示方式<input value="静态图片" disabled><input type="hidden" data-field="effect" value="none"></label>' +
      '<label>获取条件<select data-field="unlock">' + selectOptions([['LEVEL','等级达标自动获得'],['POSTS','投稿达标自动获得'],['TRIAL_POINTS','试玩积分达标自动获得'],['CHECK_INS','签到达标自动获得'],['VIP','VIP 达标自动获得'],['REWARD','榜单 / 彩票 / 活动奖励'],['ADMIN','管理员分配']], frame.unlock) + '</select></label>' +
      '<label>主色<input type="color" data-field="primaryColor" value="' + esc(frame.primaryColor || '#6f7cff') + '"></label>' +
      '<label>辅色<input type="color" data-field="secondaryColor" value="' + esc(frame.secondaryColor || '#6ce8ff') + '"></label>' +
      '<label>稀有度<input data-field="rarity" maxlength="20" value="' + esc(frame.rarity || 'common') + '"></label>' +
      '<label data-condition-for="LEVEL">最低等级<input type="number" min="1" max="999" data-field="minLevel" value="' + esc(frame.minLevel || 1) + '"></label>' +
      '<label data-condition-for="VIP">最低 VIP<input type="number" min="0" max="10" data-field="minVipLevel" value="' + esc(frame.minVipLevel || 0) + '"></label>' +
      '<label data-condition-for="POSTS">审核通过投稿<input type="number" min="0" max="1000000" data-field="minApprovedPosts" value="' + esc(frame.minApprovedPosts || 0) + '"></label>' +
      '<label data-condition-for="TRIAL_POINTS">试玩盈利积分<input type="number" min="0" max="2000000000" data-field="minTrialPoints" value="' + esc(frame.minTrialPoints || 0) + '"></label>' +
      '<label data-condition-for="CHECK_INS">累计签到天数<input type="number" min="0" max="100000" data-field="minCheckIns" value="' + esc(frame.minCheckIns || 0) + '"></label>' +
      '<label>排序<input type="number" min="-10000" max="10000" data-field="sortOrder" value="' + esc(frame.sortOrder || 0) + '"></label>' +
      '<label class="ng-admin-check"><input type="checkbox" data-field="enabled" ' + (frame.enabled !== false ? 'checked' : '') + '>启用</label>' +
      '</div><div class="ng-frame-asset-tools"><label class="ng-admin-status-btn ' + (isNew ? 'is-muted' : '') + '">' + (frame.assetVersion > 0 ? '替换透明头像框素材' : '上传透明头像框素材') + '<input type="file" data-frame-asset accept="image/jpeg,image/png,image/webp,image/avif" hidden ' + (isNew ? 'disabled' : '') + '></label><small>' + (isNew ? '新增配置保存后即可上传' : '自动压缩为 512×512 WebP，最大 4MB') + '</small><span role="status"></span></div>' +
      '</article>';
  }

  function badgeEditorHtml(badge, isNew = false) {
    const badgePreview = window.NGIdentity?.badgeHtml?.({
      ...badge,
      label: String(badge.label || badge.name).replace('{level}', '8'),
      assetUrl: badge.builtinAsset || null,
    }, { labeled: true }) || '<span>' + esc(String(badge.label || badge.name).replace('{level}', '8')) + '</span>';
    return '<article class="ng-identity-config-row ng-badge-config-row" data-badge-row data-original-key="' + (isNew ? '' : esc(badge.key)) + '">' +
      '<div class="ng-identity-config-preview">' + badgePreview + '<strong>' + esc(badge.name) + '</strong></div>' +
      '<div class="ng-identity-config-fields">' +
      '<label>唯一标识<input data-field="key" maxlength="40" value="' + esc(badge.key) + '" ' + (isNew ? '' : 'readonly') + '></label>' +
      '<label>管理名称<input data-field="name" maxlength="40" value="' + esc(badge.name) + '"></label>' +
      '<label>显示文本<input data-field="label" maxlength="40" value="' + esc(badge.label) + '"></label>' +
      '<label>视觉类型<select data-field="style">' + selectOptions([['member','会员蓝 V'],['vip','VIP'],['svip','SVIP'],['admin','管理员'],['official','官方认证'],['creator','主播/创作者'],['agent','代理'],['partner','合作伙伴'],['founder','创始会员'],['event','活动限定'],['special','特殊身份'],['achievement','成就']], badge.style) + '</select></label>' +
      '<label>获取条件<select data-field="unlock">' + selectOptions([['LEVEL','等级达标自动获得'],['POSTS','投稿达标自动获得'],['TRIAL_POINTS','试玩积分达标自动获得'],['CHECK_INS','签到达标自动获得'],['VIP','VIP 达标自动获得'],['REWARD','榜单 / 彩票 / 活动奖励'],['ADMIN','管理员分配']], badge.unlock || 'ADMIN') + '</select></label>' +
      '<label>主色<input type="color" data-field="primaryColor" value="' + esc(badge.primaryColor || '#6f7cff') + '"></label>' +
      '<label>辅色<input type="color" data-field="secondaryColor" value="' + esc(badge.secondaryColor || '#6ce8ff') + '"></label>' +
      '<label data-condition-for="LEVEL">最低等级<input type="number" min="1" max="999" data-field="minLevel" value="' + esc(badge.minLevel || 1) + '"></label>' +
      '<label data-condition-for="VIP">最低 VIP<input type="number" min="0" max="10" data-field="minVipLevel" value="' + esc(badge.minVipLevel || 0) + '"></label>' +
      '<label data-condition-for="POSTS">审核通过投稿<input type="number" min="0" max="1000000" data-field="minApprovedPosts" value="' + esc(badge.minApprovedPosts || 0) + '"></label>' +
      '<label data-condition-for="TRIAL_POINTS">试玩盈利积分<input type="number" min="0" max="2000000000" data-field="minTrialPoints" value="' + esc(badge.minTrialPoints || 0) + '"></label>' +
      '<label data-condition-for="CHECK_INS">累计签到天数<input type="number" min="0" max="100000" data-field="minCheckIns" value="' + esc(badge.minCheckIns || 0) + '"></label>' +
      '<label>排序<input type="number" min="-10000" max="10000" data-field="sortOrder" value="' + esc(badge.sortOrder || 0) + '"></label>' +
      '<label class="ng-admin-check"><input type="checkbox" data-field="enabled" ' + (badge.enabled !== false ? 'checked' : '') + '>启用</label>' +
      '</div></article>';
  }

  function bindIdentityConfig(root) {
    root.querySelectorAll('[data-frame-row], [data-badge-row]').forEach((row) => {
      const select = row.querySelector('[data-field="unlock"]');
      if (!select) return;
      const refresh = () => row.querySelectorAll('[data-condition-for]').forEach((field) => {
        field.hidden = field.dataset.conditionFor !== select.value;
      });
      if (!select.dataset.conditionBound) {
        select.dataset.conditionBound = '1';
        select.addEventListener('change', refresh);
      }
      refresh();
    });
    root.querySelectorAll('[data-frame-asset]:not([data-bound])').forEach((input) => {
      input.dataset.bound = '1';
      input.addEventListener('change', async () => {
      const file = input.files?.[0];
      const row = input.closest('[data-frame-row]');
      const key = row?.querySelector('[data-field="key"]')?.value.trim();
      const status = row?.querySelector('[role="status"]');
      if (!file || !key || input.disabled) return;
      if (file.size > 4 * 1024 * 1024) { status.textContent = '素材不能超过 4MB'; input.value = ''; return; }
      input.disabled = true; status.textContent = '正在压缩并上传…';
      try {
        const body = new FormData(); body.append('asset', file, file.name);
        await apiForm('/admin/member-system/identity-frames/' + encodeURIComponent(key) + '/asset', body);
        status.textContent = '素材已更新';
        await loadIdentityConfig();
      } catch (error) { status.textContent = error.message || '上传失败'; input.disabled = false; }
      });
    });
  }

  async function loadIdentityConfig() {
    const root = $('ng-admin-identity-config');
    if (!root) return;
    root.innerHTML = '<p class="ng-admin-hint">正在加载身份配置…</p>';
    try {
      identityCatalog = await api('/admin/member-system/identity-config', { headers: authHeaders() });
      const rules = identityCatalog.rules || {};
      const titles = Array.isArray(rules.titles) ? rules.titles.map((item) => item.level + ':' + item.title).join('\n') : '';
      root.innerHTML = '<section class="ng-identity-rule-editor"><h4>等级与展示规则</h4><div class="ng-identity-rule-grid">' +
        '<label>星星换太阳<input type="number" value="3" disabled aria-label="固定每三颗星星换一颗太阳"></label>' +
        '<label>太阳换皇冠<input type="number" value="3" disabled aria-label="固定每三颗太阳换一个皇冠"></label>' +
        '<label>每级成长值<input type="number" min="10" max="100000" data-rule="experiencePerLevel" value="' + esc(rules.experiencePerLevel || 100) + '"></label>' +
        '<label>最高等级<input type="number" value="45" disabled aria-label="满级固定为四个皇冠加三颗太阳"></label>' +
        '<label>昵称后展示标志<input type="number" value="1" disabled aria-label="昵称后固定只展示一个标志"></label>' +
        '<label>皇冠最多展示<input type="number" value="4" disabled aria-label="皇冠最多展示四个"></label>' +
        '<label class="ng-rule-titles">等级称号（每行“等级:称号”）<textarea data-rule="titles" rows="5">' + esc(titles) + '</textarea></label></div></section>' +
        '<section class="ng-identity-config-group"><div class="ng-admin-panel-head"><div><h4>静态头像框</h4><p class="ng-admin-hint">每个头像框均可配置等级、审核通过投稿、累计试玩盈利积分、签到、VIP 或活动奖励条件；达标后自动解锁并全站同步。</p></div><button type="button" class="ng-admin-status-btn" id="ng-admin-frame-add">新增头像框</button></div><div class="ng-identity-config-list" id="ng-admin-frame-list">' + identityCatalog.frames.map((frame) => frameEditorHtml(frame)).join('') + '</div></section>' +
        '<section class="ng-identity-config-group"><div class="ng-admin-panel-head"><div><h4>VIP 与静态昵称标识</h4><p class="ng-admin-hint">标识按服务端确认的等级、投稿、签到与已结算试玩盈利自动解锁；用户在“我的”中手动选择，昵称后固定只佩戴一个。</p></div><button type="button" class="ng-admin-status-btn" id="ng-admin-badge-add">新增标识</button></div><div class="ng-identity-config-list" id="ng-admin-badge-list">' + identityCatalog.badges.map((badge) => badgeEditorHtml(badge)).join('') + '</div></section><p class="ng-admin-save-state" id="ng-admin-identity-state"></p>';
      $('ng-admin-frame-add').addEventListener('click', () => {
        const key = 'frame_' + Date.now().toString(36);
        $('ng-admin-frame-list').insertAdjacentHTML('beforeend', frameEditorHtml({ key, name: '新头像框', effect: 'none', primaryColor: '#6f7cff', secondaryColor: '#6ce8ff', rarity: 'common', unlock: 'ADMIN', minLevel: 1, minVipLevel: 0, minApprovedPosts: 0, minTrialPoints: 0, minCheckIns: 0, enabled: true, sortOrder: (identityCatalog.frames.length + 1) * 10, assetVersion: 0 }, true));
        bindIdentityConfig(root);
      });
      $('ng-admin-badge-add').addEventListener('click', () => {
        const key = 'badge_' + Date.now().toString(36);
        $('ng-admin-badge-list').insertAdjacentHTML('beforeend', badgeEditorHtml({ key, name: '新昵称标识', label: '新身份', style: 'special', primaryColor: '#6f7cff', secondaryColor: '#6ce8ff', animated: false, unlock: 'ADMIN', minLevel: 1, minVipLevel: 0, minApprovedPosts: 0, minTrialPoints: 0, minCheckIns: 0, enabled: true, sortOrder: (identityCatalog.badges.length + 1) * 10 }, true));
      });
      bindIdentityConfig(root);
    } catch (error) { root.innerHTML = '<div class="ng-admin-error show">' + esc(error.message || '身份配置加载失败') + '</div>'; }
  }

  async function saveIdentityConfig() {
    const root = $('ng-admin-identity-config');
    const button = $('ng-admin-identity-save');
    const state = $('ng-admin-identity-state');
    if (!root || !identityCatalog) return;
    const numberRule = (name) => Number(root.querySelector('[data-rule="' + name + '"]')?.value) || 0;
    const titles = String(root.querySelector('[data-rule="titles"]')?.value || '').split(/\n+/).map((line) => {
      const match = line.trim().match(/^(\d{1,3})\s*[:：]\s*(.{1,20})$/);
      return match ? { level: Number(match[1]), title: match[2].trim() } : null;
    }).filter(Boolean);
    const read = (row, name) => row.querySelector('[data-field="' + name + '"]');
    const frames = [...root.querySelectorAll('[data-frame-row]')].map((row) => ({
      key: read(row,'key').value.trim().toLowerCase(), name: read(row,'name').value.trim(), effect: 'none',
      unlock: read(row,'unlock').value, primaryColor: read(row,'primaryColor').value, secondaryColor: read(row,'secondaryColor').value,
      rarity: read(row,'rarity').value.trim(), minLevel: Number(read(row,'minLevel').value), minVipLevel: Number(read(row,'minVipLevel').value),
      minApprovedPosts: Number(read(row,'minApprovedPosts').value), minTrialPoints: Number(read(row,'minTrialPoints').value), minCheckIns: Number(read(row,'minCheckIns').value),
      sortOrder: Number(read(row,'sortOrder').value), enabled: read(row,'enabled').checked,
    }));
    const badges = [...root.querySelectorAll('[data-badge-row]')].map((row) => ({
      key: read(row,'key').value.trim().toLowerCase(), name: read(row,'name').value.trim(), label: read(row,'label').value.trim(), style: read(row,'style').value,
      unlock: read(row,'unlock').value, minLevel: Number(read(row,'minLevel').value), minVipLevel: Number(read(row,'minVipLevel').value),
      minApprovedPosts: Number(read(row,'minApprovedPosts').value), minTrialPoints: Number(read(row,'minTrialPoints').value), minCheckIns: Number(read(row,'minCheckIns').value),
      primaryColor: read(row,'primaryColor').value, secondaryColor: read(row,'secondaryColor').value,
      sortOrder: Number(read(row,'sortOrder').value), animated: false, enabled: read(row,'enabled').checked,
    }));
    const payload = { version: Number(identityCatalog.version || 1), rules: {
      starsPerSun:3, sunsPerCrown:3, experiencePerLevel:numberRule('experiencePerLevel'),
      maxLevel:45, maxDisplayedBadges:1, maxRepeatedIcons:4, titles,
    }, frames, badges };
    button.disabled = true; if (state) state.textContent = '保存并校验中…';
    try {
      await api('/admin/member-system/identity-config', { method: 'PUT', headers: authHeaders(), body: JSON.stringify(payload) });
      if (state) state.textContent = '身份配置已保存并即时生效';
      await Promise.all([loadIdentityConfig(), loadRewardConfig()]);
    } catch (error) { if (state) state.textContent = error.message || '保存失败'; }
    finally { button.disabled = false; }
  }

  async function openMemberIdentity(memberId) {
    let dialog = document.querySelector('.ng-admin-identity-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'ng-admin-identity-dialog';
      dialog.innerHTML = '<div class="ng-admin-identity-dialog-body" aria-live="polite"></div>';
      dialog.addEventListener('click', (event) => { if (event.target === dialog || event.target.closest('[data-close-dialog]')) dialog.close(); });
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); dialog.close(); });
      document.body.append(dialog);
    }
    const body = dialog.querySelector('.ng-admin-identity-dialog-body');
    body.innerHTML = '<div class="ng-admin-dialog-loading">正在读取会员身份…</div>';
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open','');
    try {
      const data = await api('/admin/member-system/members/' + encodeURIComponent(memberId) + '/identity', { headers: authHeaders() });
      const member = data.member, catalog = data.catalog;
      const assigned = new Set(Array.isArray(member.identityBadgeKeys) ? member.identityBadgeKeys : []);
      const frameOptions = catalog.frames.filter((item) => item.enabled).sort((a,b) => a.sortOrder - b.sortOrder).map((item) => '<option value="' + esc(item.key) + '" ' + (item.key === member.avatarFrame ? 'selected' : '') + '>' + esc(item.name) + '</option>').join('');
      const badges = catalog.badges.filter((item) => item.enabled && !['member','vip','svip'].includes(item.key)).sort((a,b) => a.sortOrder - b.sortOrder);
      const badgeChoiceHtml = (badge) => window.NGIdentity?.badgeHtml?.({ ...badge, label: String(badge.label).replace('{level}', String(member.vipLevel || 1)), assetUrl: badge.builtinAsset || null }, { labeled: true }) || '<span>' + esc(String(badge.label).replace('{level}', String(member.vipLevel || 1))) + '</span>';
      body.innerHTML = '<form class="ng-admin-member-identity-form"><header><div><strong>会员身份设置</strong><span>' + esc(member.nickname) + ' · ' + esc(member.username) + '</span></div><button type="button" class="ng-admin-dialog-close" data-close-dialog aria-label="关闭"></button></header>' +
        '<div class="ng-admin-member-preview">' + (window.NGIdentity?.render(data.identity,{link:false}) || '') + '</div>' +
        '<div class="ng-admin-member-identity-grid">' +
        '<label>实际等级<input type="number" name="level" min="1" max="' + esc(catalog.rules.maxLevel) + '" value="' + esc(member.level || 1) + '"></label>' +
        '<label>VIP 类型<select name="vipType">' + selectOptions([['NONE','无 VIP'],['VIP','VIP'],['SVIP','SVIP']], member.vipType || 'NONE') + '</select></label>' +
        '<label>VIP 等级（1–10）<input type="number" name="vipLevel" min="0" max="10" value="' + esc(member.vipLevel || 0) + '"></label>' +
        '<label>佩戴头像框<select name="avatarFrame"><option value="">按规则自动选择</option>' + frameOptions + '</select></label>' +
        '<label class="ng-admin-wide">特殊称号<input name="specialTitle" maxlength="40" value="' + esc(member.specialTitle || '') + '" placeholder="留空表示不设置"></label>' +
        '<label class="ng-admin-wide">个性签名<textarea name="signature" maxlength="160" rows="3" placeholder="不含网址、联系方式或广告">' + esc(member.signature || '') + '</textarea></label>' +
        '<fieldset class="ng-admin-wide"><legend>管理员授予的可选标志（可授予多个，用户仅佩戴一个）</legend><div class="ng-admin-badge-choices">' + badges.map((badge) => '<label><input type="checkbox" name="identityBadgeKeys" value="' + esc(badge.key) + '" ' + (assigned.has(badge.key) ? 'checked' : '') + '>' + badgeChoiceHtml(badge) + '</label>').join('') + '</div></fieldset>' +
        '<label class="ng-admin-wide ng-admin-avatar-upload">替换会员头像<span>自动居中裁剪并进行 AI 审核，支持 JPG / PNG / WebP / AVIF，最大 5MB</span><input type="file" name="avatar" accept="image/jpeg,image/png,image/webp,image/avif"></label>' +
        '</div><p class="ng-admin-save-state" role="status"></p><footer><button type="button" class="ng-admin-status-btn is-muted" data-close-dialog>取消</button><button type="submit" class="ng-admin-submit">保存会员身份</button></footer></form>';
      const form = body.querySelector('form');
      const avatarInput = form.elements.avatar;
      const avatarLayer = body.querySelector('.ng-admin-member-preview [data-ng-layer="avatar"]');
      const originalAvatar = avatarLayer?.innerHTML || '';
      let previewObjectUrl = '';
      const releaseAvatarPreview = () => { if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl); previewObjectUrl = ''; };
      avatarInput?.addEventListener('change', () => {
        releaseAvatarPreview();
        const file = avatarInput.files?.[0];
        if (!avatarLayer) return;
        if (!file) { avatarLayer.innerHTML = originalAvatar; return; }
        previewObjectUrl = URL.createObjectURL(file);
        avatarLayer.innerHTML = '<img src="' + esc(previewObjectUrl) + '" alt="新头像预览">';
      });
      dialog.addEventListener('close', releaseAvatarPreview, { once:true });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const submit = form.querySelector('[type="submit"]'), status = form.querySelector('[role="status"]');
        const selectedBadges = [...form.querySelectorAll('[name="identityBadgeKeys"]:checked')].map((input) => input.value);
        const avatar = form.elements.avatar.files?.[0];
        if (avatar && avatar.size > 5 * 1024 * 1024) { status.textContent = '头像不能超过 5MB'; return; }
        const payload = {
          level:Number(form.elements.level.value), vipType:form.elements.vipType.value, vipLevel:Number(form.elements.vipLevel.value),
          avatarFrame:form.elements.avatarFrame.value, specialTitle:form.elements.specialTitle.value.trim(), signature:form.elements.signature.value.trim(), identityBadgeKeys:selectedBadges,
        };
        submit.disabled = true; status.textContent = '正在审核并保存…';
        try {
          await api('/admin/member-system/members/' + encodeURIComponent(memberId) + '/identity', { method:'PUT', headers:authHeaders(), body:JSON.stringify(payload) });
          if (avatar) { const upload = new FormData(); upload.append('avatar',avatar,avatar.name); await apiForm('/admin/member-system/members/' + encodeURIComponent(memberId) + '/avatar', upload); }
          status.textContent = '会员身份已保存并同步到全站';
          await loadMembers($('ng-admin-member-keyword').value.trim());
          window.setTimeout(() => dialog.close(), 500);
        } catch (error) { status.textContent = error.message || '保存失败'; submit.disabled = false; }
      });
    } catch (error) { body.innerHTML = '<div class="ng-admin-dialog-loading"><strong>会员身份加载失败</strong><span>' + esc(error.message || '请稍后重试') + '</span><button type="button" class="ng-admin-status-btn" data-close-dialog>关闭</button></div>'; }
  }

  async function loadMembers(keyword = '') {
    try {
      const data = await api('/admin/member-system/members?keyword=' + encodeURIComponent(keyword) + '&page=1', { headers: authHeaders() });
      const list = $('ng-admin-member-list');
      list.innerHTML = '<div class="ng-admin-table-wrap"><table class="ng-admin-table"><thead><tr><th>账号</th><th>昵称</th><th>等级 / VIP</th><th>头像框 / 称号</th><th>状态</th><th>注册时间</th><th>操作</th></tr></thead><tbody>' +
        data.items.map((member) => '<tr><td>' + esc(member.username) + '</td><td>' + esc(member.nickname) + '</td><td>Lv.' + esc(member.level || 1) + (member.vipType && member.vipType !== 'NONE' ? '<small class="ng-admin-member-vip">' + esc(member.vipType) + esc(member.vipLevel || 1) + '</small>' : '') + '</td><td>' + esc(member.avatarFrame || '自动') + (member.specialTitle ? '<small>' + esc(member.specialTitle) + '</small>' : '') + '</td><td>' + esc(member.status) + '</td><td>' + esc(String(member.createdAt).slice(0, 10)) + '</td><td><div class="ng-admin-row-actions"><button type="button" class="ng-admin-status-btn" data-member-identity="' + esc(member.id) + '">身份设置</button><button type="button" class="ng-admin-status-btn' + (member.status === 'ACTIVE' ? ' is-disable' : '') + '" data-member-status="' + esc(member.id) + '" data-next="' + (member.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE') + '">' + (member.status === 'ACTIVE' ? '禁用' : '启用') + '</button></div></td></tr>').join('') +
        '</tbody></table></div>';
      list.querySelectorAll('[data-member-identity]').forEach((button) => button.addEventListener('click', () => openMemberIdentity(button.dataset.memberIdentity)));
      emptyTable(list, 7, keyword ? '没有匹配的会员，请调整搜索条件' : '暂无会员');
      list.querySelectorAll('[data-member-status]').forEach((button) => {
        button.addEventListener('click', () => runAction(button, list, async () => {
          await api('/admin/member-system/members/' + encodeURIComponent(button.dataset.memberStatus) + '/status', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ status: button.dataset.next }) });
          await loadMembers(keyword);
        }));
      });
    } catch (error) { loadFailure('ng-admin-member-list', error, () => loadMembers(keyword)); }
  }

  async function loadIssues() {
    try {
      const data = await api('/admin/member-system/issues', { headers: authHeaders() });
      const list = $('ng-admin-issue-list');
      list.innerHTML = '<div class="ng-admin-table-wrap"><table class="ng-admin-table"><thead><tr><th>期次</th><th>状态</th><th>票数</th><th>开奖号码</th><th>开奖时间</th><th>操作</th></tr></thead><tbody>' +
        data.map((issue) => '<tr><td>' + esc(issue.dateKey) + '</td><td><span class="ng-admin-tag t-' + esc(String(issue.status).toLowerCase()) + '">' + esc(issue.status) + '</span></td><td>' + esc(issue._count.tickets) + '</td><td>' + esc((issue.drawResult || []).join(' ')) + '</td><td>' + esc(issue.drawAt ? String(issue.drawAt).slice(0, 19) : '-') + '</td><td>' +
          (issue.status !== 'DRAWN' ? '<button type="button" class="ng-admin-status-btn" data-issue-id="' + esc(issue.id) + '">手动开奖</button>' : '-') +
          '</td></tr>').join('') + '</tbody></table></div>';
      emptyTable(list, 6, '暂无彩票期次');
      list.querySelectorAll('[data-issue-id]').forEach((button) => {
        button.addEventListener('click', () => {
          if (!window.confirm('确认立即执行开奖？（幂等操作，同一期不会产生第二份结果）')) return;
          runAction(button, list, async () => {
            await api('/admin/member-system/issues/' + encodeURIComponent(button.dataset.issueId) + '/draw', { method: 'POST', headers: authHeaders() });
            await loadIssues();
          });
        });
      });
    } catch (error) { loadFailure('ng-admin-issue-list', error, loadIssues); }
  }

  async function loadSiteSwitches() {
    try {
      const data = await api('/admin/member-system/site-switches', { headers: authHeaders() });
      const box = document.getElementById('ng-admin-site-switches');
      if (!box) return;
      const rowHtml = (label, websiteId, item) => `
        <div class="ng-admin-rule">
          <strong>${esc(label)}</strong>
          <label><input type="checkbox" data-sw="${esc(websiteId)}" data-field="rankEnabled" ${item.rankEnabled !== false ? 'checked' : ''}> 战神榜</label>
          <label><input type="checkbox" data-sw="${esc(websiteId)}" data-field="lotteryEnabled" ${item.lotteryEnabled !== false ? 'checked' : ''}> 每日彩票</label>
        </div>`;
      box.innerHTML = rowHtml('主站', '', data.main) + data.sites.map((site) => rowHtml(site.name + '（' + site.code + '）', site.websiteId, site)).join('') +
        '<div class="ng-admin-actions"><button type="button" class="ng-admin-submit" id="ng-admin-switches-save">保存全部开关</button></div>';
      box.querySelectorAll('input[data-sw]').forEach((input) => {
        input.addEventListener('change', () => input.classList.add('dirty'));
      });
      const save = document.getElementById('ng-admin-switches-save');
      if (save) save.addEventListener('click', () => runAction(save, box, async () => {
        const changed = [...box.querySelectorAll('input[data-sw].dirty')];
        if (!changed.length) return '没有待保存的修改';
        const tasks = changed.map((input) => {
          const websiteId = input.dataset.sw || 'main';
          const patch = {};
          patch[input.dataset.field] = input.checked;
          return api('/admin/member-system/site-switches/' + encodeURIComponent(websiteId), { method: 'PUT', headers: authHeaders(), body: JSON.stringify(patch) });
        });
        const results = await Promise.allSettled(tasks);
        results.forEach((result, index) => { if (result.status === 'fulfilled') changed[index].classList.remove('dirty'); });
        const failed = results.filter((result) => result.status === 'rejected').length;
        if (failed) throw new Error(failed + ' 项未保存，其余已保存。未保存的修改已保留，请重试。');
        return '全部开关已保存';
      }, true));
    } catch (error) { loadFailure('ng-admin-site-switches', error, loadSiteSwitches); }
  }

  async function loadRewards() {
    try {
      const data = await api('/admin/member-system/rewards?limit=100', { headers: authHeaders() });
      const list = $('ng-admin-reward-list');
      const typeLabel = { BADGE: '徽章', CASH: '现金', PLATFORM_BONUS: '平台彩金', AVATAR_FRAME: '头像框' };
      const statusLabel = { CLAIMABLE: '待领取', SUBMITTED: '待审核', FULFILLED: '已发放', REJECTED: '已驳回', CLAIMED: '已到账' };
      const claim = (reward) => {
        const value = reward.claimData || {};
        if (reward.rewardType === 'CASH') return '<div>' + esc(value.account || '-') + '</div>' + (reward.hasQr ? '<button type="button" class="ng-admin-link ng-admin-qr-view" data-qr-reward="' + esc(reward.id) + '">查看收款二维码</button>' : '');
        if (reward.rewardType === 'PLATFORM_BONUS') return '<div>' + esc(value.platformName || '-') + '</div><small>' + esc(value.memberAccount || '-') + '</small>';
        return '-';
      };
      list.innerHTML = '<div class="ng-admin-table-wrap"><table class="ng-admin-table"><thead><tr><th>奖励类型</th><th>会员</th><th>奖励</th><th>提交资料</th><th>状态</th><th>时间</th><th>操作</th></tr></thead><tbody>' +
        data.map((reward) => '<tr><td>' + esc(typeLabel[reward.rewardType] || reward.rewardType) + '</td><td>' + esc(reward.member.nickname) + '（' + esc(reward.member.username) + '）</td><td>' + esc(reward.title) + '</td><td>' + claim(reward) + '</td><td><span class="ng-admin-tag t-' + esc(String(reward.status).toLowerCase()) + '">' + esc(statusLabel[reward.status] || reward.status) + '</span>' + (reward.reviewNote ? '<small class="ng-admin-review-note">' + esc(reward.reviewNote) + '</small>' : '') + '</td><td>' + esc(String(reward.createdAt).slice(0, 16)) + '</td><td>' + (reward.status === 'SUBMITTED' ? '<div class="ng-admin-row-actions"><button type="button" class="ng-admin-status-btn" data-review="FULFILLED" data-reward-id="' + esc(reward.id) + '">确认发放</button><button type="button" class="ng-admin-status-btn is-disable" data-review="REJECTED" data-reward-id="' + esc(reward.id) + '">驳回</button></div>' : '-') + '</td></tr>').join('') +
        '</tbody></table></div>';
      emptyTable(list, 7, '暂无奖励审核记录');
      list.querySelectorAll('[data-review]').forEach((button) => button.addEventListener('click', async () => {
        const action = button.dataset.review;
        let note = '';
        if (action === 'REJECTED') {
          note = window.prompt('请输入驳回原因，会员修改后可重新提交：') || '';
          if (!note.trim()) return;
        } else if (!window.confirm('确认该奖励已经实际发放？确认后会员将看到“已发放”。')) return;
        button.disabled = true;
        try {
          await api('/admin/member-system/rewards/' + encodeURIComponent(button.dataset.rewardId) + '/review', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action, note }) });
          await loadRewards();
        } catch (error) { window.alert(error.message || '审核失败'); button.disabled = false; }
      }));
      list.querySelectorAll('[data-qr-reward]').forEach((button) => button.addEventListener('click', async () => {
        button.disabled = true;
        const popup = window.open('', '_blank');
        if (popup) {
          popup.opener = null;
          popup.document.title = '正在读取收款二维码…';
          popup.document.body.textContent = '正在安全读取收款二维码…';
        }
        try {
          const response = await fetch(API + '/admin/member-system/rewards/' + encodeURIComponent(button.dataset.qrReward) + '/qr', { headers: authHeaders() });
          if (!response.ok) throw new Error('二维码读取失败');
          const url = URL.createObjectURL(await response.blob());
          if (popup) popup.location.replace(url);
          else window.alert('浏览器阻止了新窗口，请允许弹窗后重试');
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch (error) { popup?.close(); window.alert(error.message || '二维码读取失败'); }
        finally { button.disabled = false; }
      }));
    } catch (error) { loadFailure('ng-admin-reward-list', error, loadRewards); }
  }

  function rewardSlotHtml(group, position, rewards, frames) {
    const byType = Object.fromEntries((rewards || []).map((item) => [item.type, item]));
    const isLottery = group === 'lottery';
    const frameOptions = ['<option value="">请选择头像框</option>'].concat((frames || []).map((item) => '<option value="' + esc(item.key) + '" ' + (byType.AVATAR_FRAME?.frameKey === item.key ? 'selected' : '') + '>' + esc(item.name) + '</option>')).join('');
    const choice = (type, label, fieldLabel, control, enabled) =>
      '<div class="ng-reward-choice" data-reward-choice="' + type + '" data-active="' + (enabled ? 'true' : 'false') + '">' +
      '<label class="ng-reward-type"><input type="checkbox" data-reward-enabled="' + type + '" ' + (enabled ? 'checked' : '') + '> ' + label + '</label>' +
      '<label class="ng-reward-value">' + fieldLabel + control + '</label></div>';
    return '<div class="ng-reward-slot" data-group="' + esc(group) + '" data-position="' + esc(position) + '">' +
      '<div class="ng-reward-position"><strong>' + (isLottery ? '命中 ' + esc(position) + ' 个' : '第 ' + esc(position) + ' 名') + '</strong>' + (!isLottery ? '<button type="button" class="ng-reward-remove" aria-label="删除该名次">删除</button>' : '') + '</div>' +
      choice('CASH', '现金', '金额（CNY）', '<input inputmode="decimal" maxlength="20" data-reward-field="cash" value="' + esc(byType.CASH?.amount || '') + '" placeholder="例如 888">', Boolean(byType.CASH)) +
      choice('PLATFORM_BONUS', '平台彩金', '金额（元）', '<input inputmode="decimal" maxlength="20" data-reward-field="bonus" value="' + esc(byType.PLATFORM_BONUS?.amount || '') + '" placeholder="例如 88">', Boolean(byType.PLATFORM_BONUS)) +
      choice('AVATAR_FRAME', '头像框', '头像框类型', '<select data-reward-field="frame">' + frameOptions + '</select>', Boolean(byType.AVATAR_FRAME)) +
      choice('BADGE', '徽章', '徽章名称', '<input maxlength="80" data-reward-field="badge" value="' + esc(byType.BADGE?.title || '') + '" placeholder="输入徽章名称">', Boolean(byType.BADGE)) +
      '</div>';
  }

  async function loadRewardConfig() {
    const root = $('ng-admin-reward-config');
    if (!root) return;
    try {
      const data = await api('/admin/member-system/reward-config', { headers: authHeaders() });
      rewardConfigBaseline = data.plan;
      const labels = { week: '周榜奖品' };
      root.innerHTML = Object.keys(labels).map((period) => '<section class="ng-reward-group" data-reward-group="' + period + '"><div class="ng-reward-group-head"><h4>' + labels[period] + '</h4><button type="button" class="ng-admin-status-btn" data-add-rank="' + period + '">添加名次</button></div><div class="ng-reward-slots">' + (data.plan.rank[period] || []).map((slot) => rewardSlotHtml(period, slot.rank, slot.rewards, data.avatarFrames)).join('') + '</div></section>').join('') +
        '<section class="ng-reward-group" data-reward-group="lottery"><div class="ng-reward-group-head"><h4>每日彩票奖级</h4></div><div class="ng-reward-slots">' + [6, 5, 4].map((matched) => { const slot = (data.plan.lottery || []).find((item) => item.matched === matched); return rewardSlotHtml('lottery', matched, slot?.rewards || [], data.avatarFrames); }).join('') + '</div></section>' +
        '<div class="ng-admin-actions"><button type="button" class="ng-admin-submit" id="ng-admin-reward-save">保存奖励配置</button><span class="ng-admin-save-state" id="ng-admin-reward-state"></span></div>';
      root.querySelectorAll('[data-add-rank]').forEach((button) => button.addEventListener('click', () => {
        const section = root.querySelector('[data-reward-group="' + button.dataset.addRank + '"] .ng-reward-slots');
        const used = [...section.querySelectorAll('.ng-reward-slot')].map((row) => Number(row.dataset.position));
        const next = Array.from({ length: 10 }, (_, index) => index + 1).find((rank) => !used.includes(rank));
        if (!next) return window.alert('最多可配置前 10 名');
        section.insertAdjacentHTML('beforeend', rewardSlotHtml(button.dataset.addRank, next, [], data.avatarFrames));
        bindRewardRemovers(root);
        bindRewardChoices(root);
      }));
      bindRewardRemovers(root);
      bindRewardChoices(root);
      $('ng-admin-reward-save').addEventListener('click', () => saveRewardConfig(root));
    } catch (error) { root.innerHTML = '<div class="ng-admin-error show">' + esc(error.message || '奖励配置加载失败') + '</div>'; }
  }

  function bindRewardRemovers(root) {
    root.querySelectorAll('.ng-reward-remove:not([data-bound])').forEach((button) => {
      button.dataset.bound = '1';
      button.addEventListener('click', () => button.closest('.ng-reward-slot')?.remove());
    });
  }

  function bindRewardChoices(root) {
    root.querySelectorAll('[data-reward-enabled]:not([data-bound])').forEach((checkbox) => {
      checkbox.dataset.bound = '1';
      const sync = (focus) => {
        const choice = checkbox.closest('.ng-reward-choice');
        choice.dataset.active = checkbox.checked ? 'true' : 'false';
        const control = choice.querySelector('[data-reward-field]');
        control.disabled = !checkbox.checked;
        if (checkbox.checked && focus) control.focus();
      };
      checkbox.addEventListener('change', () => sync(true));
      sync(false);
    });
  }

  function rewardAmount(value, label) {
    if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(value) || Number(value) <= 0) {
      throw new Error(label + '必须为大于 0 的金额，最多两位小数');
    }
    return value;
  }

  function sameVisibleRewards(before, after) {
    const visible = (list) => (list || []).filter((item) => ['CASH', 'PLATFORM_BONUS', 'AVATAR_FRAME', 'BADGE'].includes(item.type))
      .map((item) => [item.type, item.type === 'BADGE' ? item.title : item.type === 'AVATAR_FRAME' ? item.frameKey : String(item.amount || '')])
      .sort((left, right) => left[0].localeCompare(right[0]));
    return JSON.stringify(visible(before)) === JSON.stringify(visible(after));
  }

  function collectRewardPlan(root) {
    if (!rewardConfigBaseline?.rank) throw new Error('奖励配置尚未加载，请刷新后重试');
    const plan = {
      rank: {
        day: JSON.parse(JSON.stringify(rewardConfigBaseline.rank.day || [])),
        week: [],
        month: JSON.parse(JSON.stringify(rewardConfigBaseline.rank.month || [])),
      },
      lottery: JSON.parse(JSON.stringify(rewardConfigBaseline.lottery || [])),
    };
    root.querySelectorAll('.ng-reward-slot').forEach((row) => {
      const rewards = [];
      const enabled = (type) => row.querySelector('[data-reward-enabled="' + type + '"]')?.checked;
      const field = (name) => row.querySelector('[data-reward-field="' + name + '"]');
      const location = row.dataset.group === 'lottery' ? '彩票命中 ' + row.dataset.position + ' 个' : '战神榜' + row.dataset.group + '第 ' + row.dataset.position + ' 名';
      if (enabled('CASH')) {
        const amount = rewardAmount(field('cash').value.trim(), location + '现金奖励');
        rewards.push({ type: 'CASH', amount, title: amount + ' 元现金奖励' });
      }
      if (enabled('PLATFORM_BONUS')) {
        const amount = rewardAmount(field('bonus').value.trim(), location + '平台彩金');
        rewards.push({ type: 'PLATFORM_BONUS', amount, title: amount + ' 元平台彩金' });
      }
      if (enabled('AVATAR_FRAME')) {
        const frame = field('frame').value;
        if (!frame) throw new Error(location + '请选择头像框');
        rewards.push({ type: 'AVATAR_FRAME', frameKey: frame, title: field('frame').selectedOptions[0].textContent });
      }
      if (enabled('BADGE')) {
        const badge = field('badge').value.trim();
        if (!badge) throw new Error(location + '请输入徽章名称');
        rewards.push({ type: 'BADGE', title: badge });
      }
      const position = Number(row.dataset.position);
      if (row.dataset.group === 'lottery') {
        const index = plan.lottery.findIndex((slot) => slot.matched === position);
        if (index >= 0 && sameVisibleRewards(plan.lottery[index].rewards, rewards)) return;
        if (!rewards.length) { if (index >= 0) plan.lottery.splice(index, 1); return; }
        const updated = { matched: position, rewards };
        if (index >= 0) plan.lottery[index] = updated;
        else plan.lottery.push(updated);
      } else if (rewards.length) plan.rank[row.dataset.group].push({ rank: position, rewards });
    });
    return plan;
  }

  async function saveRewardConfig(root) {
    const button = $('ng-admin-reward-save');
    const state = $('ng-admin-reward-state');
    try {
      const plan = collectRewardPlan(root);
      button.disabled = true; state.textContent = '保存中…';
      await api('/admin/member-system/reward-config', { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ plan }) });
      await loadRewardConfig();
      $('ng-admin-reward-state').textContent = '已保存，仅影响后续结算';
    } catch (error) { state.textContent = error.message || '保存失败'; button.disabled = false; }
  }

  $('ng-admin-member-search').addEventListener('click', () => loadMembers($('ng-admin-member-keyword').value.trim()));
  $('ng-admin-identity-save').addEventListener('click', saveIdentityConfig);
  $('ng-admin-issue-refresh').addEventListener('click', loadIssues);

  // 快速定位：展开目标所在的折叠面板并滚动到视图，短暂高亮便于识别
  document.querySelectorAll('#ng-admin-quick button[data-goto]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = $(button.dataset.goto);
      if (!target) return;
      const panel = target.closest('details');
      if (panel) panel.open = true;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      target.classList.add('ng-admin-flash');
      setTimeout(() => target.classList.remove('ng-admin-flash'), 1200);
    });
  });

  $('ng-admin-main').hidden = false;
  loadAll();
})();
