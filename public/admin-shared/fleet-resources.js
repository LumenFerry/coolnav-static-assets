(function () {
  'use strict';
  var root = document.getElementById('fleetResources'); if (!root) return;
  var Auth = window.NGControlAuth, role = document.body.dataset.resourceRole === 'tenant' ? 'tenant' : 'master';
  if (!Auth || !(role === 'tenant' ? Auth.rawTenantSession() : Auth.masterSession())) { location.replace(role === 'tenant' ? '/site-admin/login.html' : '/control-center/login.html'); return; }
  var base = role === 'tenant' ? '/api/site-admin/resources' : '/api/admin/fleet/resources';
  var tabs = role === 'tenant' ? [['assets', '素材中心'], ['schedules', '内容排期']] : [['templates', '命名模板与克隆'], ['assets', '素材中心'], ['schedules', '内容排期']];
  var active = tabs[0][0], paging = { page: 1, pageSize: 25 }, query = {}, busy = false, generation = 0, controller, template = null, targets = null, code = '', drafts = {};
  var provisionAttempts = new WeakMap();
  var themes = { original: '原始 UI', cosmic: '星空宇宙', aurora: '极光幻境', particles: '数字未来', esports: '电竞竞技', arcade: '电玩娱乐', gold: '曜金旗舰', botanical: '松语鎏金', porcelain: '青瓷雅韵', ink: '水墨竹影', pearl: '月白流光', ocean: '深海蓝调' };
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function time(value) { return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'; }
  function button(action, label, id, extra) { return '<button class="button small" type="button" data-resource="' + esc(action) + '"' + (id ? ' data-id="' + esc(id) + '"' : '') + (extra || '') + '>' + esc(label) + '</button>'; }
  function field(name, label, value, type, extra) { return '<label class="field"><span>' + esc(label) + '</span><input name="' + esc(name) + '" value="' + esc(value) + '" type="' + (type || 'text') + '" ' + (extra || '') + '></label>'; }
  function area(name, label, value, extra) { return '<label class="field full"><span>' + esc(label) + '</span><textarea name="' + esc(name) + '" ' + (extra || '') + '>' + esc(value) + '</textarea></label>'; }
  function panel(title, value) { return '<section class="panel"><h2>' + esc(title) + '</h2>' + value + '</section>'; }
  function table(headers, rows) { return '<div class="table-wrap"><table class="data-table" data-table-productivity="manual"><thead><tr>' + headers.map(function (v) { return '<th scope="col">' + esc(v) + '</th>'; }).join('') + '</tr></thead><tbody>' + (rows.length ? rows.map(function (row) { return '<tr>' + row.map(function (v) { return '<td>' + v + '</td>'; }).join('') + '</tr>'; }).join('') : '<tr><td colspan="' + headers.length + '"><div class="empty-state">暂无真实记录</div></td></tr>') + '</tbody></table></div>'; }
  function pager(result) { return '<div class="fleet-ops-pager"><span>共 ' + result.total + ' 条 · 第 ' + result.page + ' 页</span>' + button('prev', '上一页', '', result.page <= 1 ? ' disabled' : '') + button('next', '下一页', '', result.page * result.pageSize >= result.total ? ' disabled' : '') + '</div>'; }
  function status(text, error) { var node = root.querySelector('[data-status]'); node.textContent = text; node.classList.toggle('fleet-ops-error', !!error); }
  function setBusy(value) { busy = value; root.setAttribute('aria-busy', String(value)); root.querySelectorAll('[data-mutation], [data-tab]').forEach(function (node) { node.disabled = value; }); }
  function request(path, options) { options = Object.assign({}, options || {}); if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) options.body = JSON.stringify(options.body); return Auth.request(role, base + path, options); }
  function body() { return root.querySelector('[data-body]'); }
  function saveDraft() { root.querySelectorAll('form[data-draft]').forEach(function (form) { drafts[form.dataset.draft] = Object.fromEntries(new FormData(form)); }); }
  function draft(key) { return drafts[key] || {}; }
  function select(name, label, values, value) { return '<label class="field"><span>' + esc(label) + '</span><select name="' + esc(name) + '">' + Object.keys(values).map(function (key) { return '<option value="' + esc(key) + '"' + (key === value ? ' selected' : '') + '>' + esc(values[key]) + '</option>'; }).join('') + '</select></label>'; }
  root.innerHTML = '<header class="fleet-ops-header"><div><h1>' + (role === 'tenant' ? '本站素材与排期' : '模板、素材与内容排期') + '</h1><p>真实持久化 · 站点隔离 · 冲突保护</p></div><a class="button" href="' + (role === 'tenant' ? '/site-admin/' : '/control-center/') + '">返回原后台</a></header><nav class="fleet-ops-tabs" role="tablist" aria-label="资源功能">' + tabs.map(function (tab) { return '<button class="button" type="button" role="tab" data-tab="' + tab[0] + '" aria-selected="false">' + tab[1] + '</button>'; }).join('') + '</nav><p class="fleet-ops-status" data-status role="status" aria-live="polite"></p><div class="fleet-ops-body" data-body></div>';
  async function load() {
    saveDraft(); var own = ++generation; if (controller) controller.abort(); controller = new AbortController();
    root.querySelectorAll('[data-tab]').forEach(function (node) { var selected = node.dataset.tab === active; node.setAttribute('aria-selected', String(selected)); node.tabIndex = selected ? 0 : -1; });
    status('正在读取…');
    try {
      var result = await request('/' + active + '?' + new URLSearchParams(Object.assign({}, paging, query)).toString(), { signal: controller.signal });
      if (own !== generation) return;
      body().innerHTML = active === 'templates' ? renderTemplates(result) : active === 'assets' ? renderAssets(result) : renderSchedules(result);
      var provisionForm = root.querySelector('[data-form="provision-template"]');
      if (provisionForm) {
        provisionForm.elements.navigationDomains.closest('label').insertAdjacentHTML('beforebegin', area('lineDomains', '备用入口主域名（可选，每行一个）', ''));
        provisionForm.elements.username.closest('label').insertAdjacentHTML('beforebegin', field('contact', '负责人联系方式（必填，不公开）', '', 'text', 'required maxlength="160" autocomplete="off"'));
      }
      setBusy(busy); status('已读取真实记录');
    } catch (error) { if (own === generation && error.name !== 'AbortError') status(error.message || '读取失败，原配置未变更', true); }
  }
  function renderTemplates(result) {
    var values = draft('create-template');
    return panel('从现有站点保存命名模板', '<p class="fleet-ops-note">仅复制公共文字、公告、轮播、弹窗与外观。站点账号、域名、机器人、会员、独立平台与客服联系不复制。旧官方模板继承和建站入口仍可使用。</p><form class="fleet-ops-form" data-form="create-template" data-draft="create-template">' + field('name', '模板名称', values.name, 'text', 'required maxlength="120"') + field('sourceCode', '来源站点标识（或下方 JSON）', values.sourceCode, 'text', 'maxlength="80"') + field('description', '说明', values.description, 'text', 'maxlength="1000"') + select('theme', '主题', themes, values.theme || 'original') + area('patch', '不选来源时输入公共配置 JSON', values.patch, 'data-json') + '<div class="full"><button class="button primary" data-mutation>保存模板 v1</button></div></form>') + panel('模板目录', '<form class="fleet-ops-toolbar" data-form="filter">' + field('query', '名称', query.query) + select('status', '状态', { ACTIVE: '使用中', ARCHIVED: '已归档', ALL: '全部' }, query.status || 'ACTIVE') + '<button class="button">筛选</button></form>' + table(['名称', '版本 / 主题', '状态', '来源 / 时间', '操作'], result.items.map(function (row) { return [esc(row.name) + '<br>' + esc(row.description), esc('v' + row.version + ' · ' + row.theme), esc(row.status), esc(row.sourceCode || '手动配置') + '<br>' + esc(time(row.updatedAt)), button('template', '查看与编辑', row.id)]; })) + pager(result)) + (template ? renderTemplate(template) : '');
  }
  function renderTemplate(row) {
    return panel(row.name + ' · v' + row.version, '<form class="fleet-ops-form" data-form="edit-template">' + field('name', '名称', row.name, 'text', 'required maxlength="120"') + field('description', '说明', row.description, 'text', 'maxlength="1000"') + select('theme', '主题', themes, Object.keys(themes).find(function (key) { return themes[key] === row.theme; })) + select('status', '状态', { ACTIVE: '使用中', ARCHIVED: '归档' }, row.status) + area('patch', '公共配置 JSON', JSON.stringify(row.patch, null, 2), 'required data-json') + '<div class="full"><button class="button primary" data-mutation>保存新版本</button></div></form><form class="fleet-ops-toolbar" data-form="restore-template">' + field('version', '恢复历史版本（生成新版本）', '', 'number', 'min="1" max="' + row.currentVersion + '" required') + '<button class="button" data-mutation>核对并恢复</button>' + button('template-versions', '查看版本历史', row.id) + '</form><form class="fleet-ops-form" data-form="apply-template">' + area('siteCodes', '应用到已有站点（每行一个）', '', 'required') + '<p class="fleet-ops-note full">生成现有分批配置预览；需要另行确认后才生效。只合并公共配置，不替换域名和独立数据。</p><div class="full"><button class="button" data-mutation>生成灰度预览</button></div></form><details><summary>使用本模板克隆新站点</summary><form class="fleet-ops-form" data-form="provision-template">' + field('siteId', '新站点标识（留空自动生成）', '', 'text', 'maxlength="80"') + field('siteName', '新站名称（可选）', '', 'text', 'maxlength="120"') + field('lineDomain', '新主入口域名', '', 'text', 'required maxlength="253"') + area('navigationDomains', '新导航域名（每行一个，最多 30）', '', 'required') + field('username', '新子后台账号（留空自动生成）', '', 'text', 'autocomplete="off"') + field('password', '新子后台密码（留空生成强密码）', '', 'password', 'autocomplete="new-password" minlength="12"') + '<p class="fleet-ops-note full">会真实创建独立站点和部署任务，请核对自有新域名，不会复制来源站点账号或绑定。</p><div class="full"><button class="button primary" data-mutation>确认并创建新站</button></div></form></details>' + button('close-template', '关闭详情'));
  }
  function renderAssets(result) {
    return panel('已校验素材上传', '<p class="fleet-ops-note">' + esc(result.note) + '。子后台可复用公共素材，仅能管理自己的上传；已有文件不被清理。</p><form class="fleet-ops-toolbar" data-form="upload">' + field('file', '图片 / MP4 / WebM 视频', '', 'file', 'required accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm"') + '<button class="button primary" data-mutation>上传并登记</button></form>') + panel('统一素材目录', '<form class="fleet-ops-toolbar" data-form="filter">' + field('query', '名称', query.query) + select('kind', '类型', { ALL: '全部', image: '图片', video: '视频' }, query.kind || 'ALL') + select('archived', '目录状态', { false: '可用素材', true: '已移出目录' }, query.archived || 'false') + '<button class="button">筛选</button></form>' + table(['预览', '名称', '归属', '大小 / 尺寸', '复用 / 管理'], result.items.map(function (asset) { return [asset.mimeType.indexOf('image/') === 0 ? '<a href="' + esc(asset.path) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(asset.path) + '" width="80" height="80" decoding="async" alt="' + esc(asset.name) + '" style="object-fit:contain"></a>' : '<a class="button small" href="' + esc(asset.path) + '" target="_blank" rel="noopener noreferrer">打开视频</a>', esc(asset.name) + '<br>' + esc(time(asset.createdAt)), esc(asset.scope === 'GLOBAL' ? '公共素材' : asset.websiteId || '已退役站点'), esc((Number(asset.bytes) / 1048576).toFixed(2) + ' MiB') + '<br>' + esc((asset.width || '—') + ' × ' + (asset.height || '—')), button('copy-asset', '复制引用路径', asset.path) + (asset.editable ? ' ' + button('rename-asset', '改名', asset.id) + ' ' + button(asset.archived ? 'restore-asset' : 'archive-asset', asset.archived ? '恢复目录' : '移出目录', asset.id, ' data-mutation') : '')]; })) + pager(result));
  }
  function renderSchedules(result) {
    var values = draft('schedule'), source = targets && targets.items || [];
    return panel('已有内容定时上下架', '<p class="fleet-ops-note">' + esc(result.note) + '。只改变选中内容的显示开关；当前文字或图片变更后自动报告冲突，不覆盖新内容。</p>' + (role === 'master' ? '<form class="fleet-ops-toolbar" data-form="targets">' + field('code', '站点标识', code, 'text', 'required maxlength="80"') + '<button class="button">读取可排期内容</button></form>' : button('targets', '读取本站可排期内容')) + (targets ? '<form class="fleet-ops-form" data-form="schedule" data-draft="schedule"><label class="field full"><span>选择已有内容</span><select name="target" required>' + source.map(function (item, index) { return '<option value="' + index + '"' + (String(index) === values.target ? ' selected' : '') + '>' + esc(({ banners: '轮播', announcements: '公告', homePopup: '首页弹窗', activities: '活动' })[item.section] + ' · ' + item.title + ' · ' + item.itemId) + '</option>'; }).join('') + '</select></label>' + select('enabled', '执行动作', { true: '上架', false: '下架' }, values.enabled || 'true') + field('scheduledAt', '执行时间（本机时区）', values.scheduledAt, 'datetime-local', 'required') + field('endsAt', '上架后的下线时间（可选）', values.endsAt, 'datetime-local') + '<div class="full"><button class="button primary" data-mutation' + (!source.length ? ' disabled' : '') + '>保存排期</button></div></form>' : '')) + panel('真实排期与执行记录', table(['站点 / 内容', '动作 / 状态', '计划时间', '完成 / 异常', '操作'], result.items.map(function (job) { return [esc(job.website.name) + '<br>' + esc(job.section + ' · ' + job.itemId), esc((job.enabled ? '上架' : '下架') + ' · ' + job.status), esc(time(job.scheduledAt)), esc(time(job.finishedAt)) + '<br>' + esc(job.errorCode || '—'), job.status === 'PENDING' ? button('cancel-schedule', '取消本组后续动作', job.groupId, ' data-mutation') : '—']; })) + pager(result));
  }
  async function readTargets() { targets = await request(role === 'tenant' ? '/targets' : '/sites/' + encodeURIComponent(code) + '/targets'); }
  root.addEventListener('submit', async function (event) {
    var form = event.target.closest('[data-form]'); if (!form) return; event.preventDefault(); if (busy) return;
    var values = Object.fromEntries(new FormData(form)), action = form.dataset.form;
    try {
      if (action === 'filter') { query = Object.fromEntries(Object.entries(values).filter(function (pair) { return pair[1] !== ''; })); paging.page = 1; await load(); return; }
      setBusy(true);
      if (action === 'create-template') { await request('/templates', { method: 'POST', body: { name: values.name, description: values.description, theme: values.theme, ...(String(values.sourceCode).trim() ? { sourceCode: String(values.sourceCode).trim() } : { patch: JSON.parse(values.patch) }) } }); delete drafts['create-template']; form.reset(); }
      else if (action === 'edit-template') { await request('/templates/' + template.id, { method: 'PATCH', body: { expectedVersion: template.currentVersion, name: values.name, description: values.description, status: values.status, theme: values.theme, patch: JSON.parse(values.patch) } }); template = await request('/templates/' + template.id); }
      else if (action === 'restore-template') { if (!confirm('恢复为历史内容并生成新版本？已有站点不会自动修改。')) return; await request('/templates/' + template.id, { method: 'PATCH', body: { expectedVersion: template.currentVersion, restoreVersion: Number(values.version) } }); template = await request('/templates/' + template.id); }
      else if (action === 'apply-template') { var preview = await request('/templates/' + template.id + '/preview', { method: 'POST', body: { version: template.version, requestKey: crypto.randomUUID(), selection: { siteCodes: String(values.siteCodes).split(/[\s,，]+/).filter(Boolean) }, canaryCount: 3, batchSize: 20 } }); var link = document.createElement('a'); link.className = 'button primary'; link.href = '/control-center/operations.html?job=' + encodeURIComponent(preview.id); link.textContent = '预览已保存：打开灰度任务并确认'; body().appendChild(link); status('已生成持久预览；尚未修改站点'); return; }
      else if (action === 'provision-template') {
        if (form.dataset.accepted) return status('原任务已受理，请查看任务进度；不会重复搭建');
        if (!confirm('确认使用这些新主域名创建独立星云站点？源站使用 HTTP/80，外部服务组、DNS 和 HTTPS 由运维配置。')) return;
        var payload = { confirmed:true,templateVersion:template.version,siteId:values.siteId,siteName:values.siteName,lineDomain:values.lineDomain,
          lineDomains:String(values.lineDomains || '').split(/[\s,，;；|]+/).filter(Boolean),navigationDomains:String(values.navigationDomains).split(/[\s,，;；|]+/).filter(Boolean),contact:values.contact,admin:{username:values.username,password:values.password} };
        var signature=JSON.stringify(payload), attempt=provisionAttempts.get(form);
        if(!attempt || attempt.signature!==signature){attempt={signature:signature,requestId:crypto.randomUUID()};provisionAttempts.set(form,attempt);}
        payload.requestId=attempt.requestId;
        status('正在只读核对域名与账号…');
        var checked=await Auth.request('master','/api/admin/site-control/provision/preview',{method:'POST',body:JSON.stringify({sites:[payload]})});
        if(!checked || checked.valid!==true)throw Error((checked?.rows || []).flatMap(function(r){return r.errors || [];}).join('；') || '核对未通过');
        var created=await request('/templates/'+template.id+'/provision',{method:'POST',timeoutMs:60000,body:payload});
        if(!created?.taskId)throw Error('未收到任务编号，请核对任务，勿重复搭建');
        form.elements.password.value='';form.dataset.accepted='true';provisionAttempts.delete(form);
        var receipt=document.createElement('section');receipt.className='panel';receipt.innerHTML='<h2>建站任务已受理</h2><p>任务号：'+esc(created.taskId)+'</p><p>新账号：'+esc(created.credentials?.username || '')+'</p><p>初始密码（仅本次显示）：<code>'+esc(created.credentials?.initialPassword || '未重新展示，请核对原任务')+'</code></p><a class="button" href="/control-center/#sites">回网站管理查看部署进度</a>';body().appendChild(receipt);status('任务已受理，不代表公网 HTTPS 已就绪；详情见部署结果');return;
      }
      else if (action === 'upload') { var file = values.file; if (!file || !file.size || file.size > 100 * 1024 * 1024) throw Error('请选择图片或视频，最大 100MB；图片仍以 20MB 为限'); var multipart = new FormData(); multipart.append('file', file); status('正在上传、校验并登记，请勿重复提交…'); await Auth.request(role, '/api/' + (role === 'tenant' ? 'site-admin' : 'admin') + '/upload?purpose=announcement-media', { method: 'POST', body: multipart, timeoutMs: /^video\//.test(file.type) ? 600000 : 120000 }); }
      else if (action === 'targets') { code = String(values.code).trim(); await readTargets(); }
      else if (action === 'schedule') { var target = targets.items[Number(values.target)]; if (!target) throw Error('请选择真实存在的内容'); await request(role === 'tenant' ? '/schedules' : '/sites/' + encodeURIComponent(code) + '/schedules', { method: 'POST', body: { requestKey: crypto.randomUUID(), section: target.section, itemId: target.itemId, enabled: values.enabled === 'true', scheduledAt: new Date(values.scheduledAt).toISOString(), ...(values.endsAt ? { endsAt: new Date(values.endsAt).toISOString() } : {}) } }); }
      await load(); status('操作已由服务器确认');
    } catch (error) { status(error.message || '操作失败，未报告成功', true); }
    finally { setBusy(false); }
  });
  root.addEventListener('click', async function (event) {
    var tab = event.target.closest('[data-tab]'); if (tab && !busy) { saveDraft(); active = tab.dataset.tab; query = {}; paging.page = 1; body().replaceChildren(); await load(); return; }
    var node = event.target.closest('[data-resource]'); if (!node || busy || node.disabled) return;
    var action = node.dataset.resource, id = node.dataset.id;
    try {
      if (action === 'prev' || action === 'next') { paging.page += action === 'prev' ? -1 : 1; await load(); return; }
      setBusy(true);
      if (action === 'template') template = await request('/templates/' + id);
      else if (action === 'close-template') template = null;
      else if (action === 'template-versions') { var versions = await request('/templates/' + id + '/versions?pageSize=100'); var detail = document.createElement('section'); detail.className = 'panel'; detail.innerHTML = '<h2>模板历史</h2>' + table(['版本', '名称', '操作者', '时间'], versions.items.map(function (v) { return [esc('v' + v.version), esc(v.name), esc(v.actorId), esc(time(v.createdAt))]; })); body().appendChild(detail); return; }
      else if (action === 'copy-asset') { if (!navigator.clipboard) throw Error('当前浏览器不支持自动复制，请打开素材后手动复制路径'); await navigator.clipboard.writeText(id); status('引用路径已复制，可粘贴到原内容后台使用'); return; }
      else if (action === 'rename-asset') { var name = prompt('素材名称（最多 120 字）'); if (name === null) return; await request('/assets/' + id, { method: 'PATCH', body: { name: name } }); }
      else if (action === 'archive-asset' || action === 'restore-asset') { if (action === 'archive-asset' && !confirm('只移出素材目录，不删除文件，所有已有引用仍可访问。继续？')) return; await request('/assets/' + id, { method: 'PATCH', body: { archived: action === 'archive-asset' } }); }
      else if (action === 'targets') await readTargets();
      else if (action === 'cancel-schedule') { if (!confirm('取消本组尚未执行的动作？已生效内容不撤回。')) return; await request('/schedules/' + id + '/cancel', { method: 'POST', body: { confirmed: true } }); }
      await load(); status('操作已确认');
    } catch (error) { status(error.message || '操作失败', true); }
    finally { setBusy(false); }
  });
  root.addEventListener('keydown', function (event) { if (!event.target.matches('[data-tab]') || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return; event.preventDefault(); var nodes = Array.from(root.querySelectorAll('[data-tab]')), index = nodes.indexOf(event.target), next = nodes[(index + (event.key === 'ArrowRight' ? 1 : -1) + nodes.length) % nodes.length]; next.focus(); next.click(); });
  window.addEventListener('pagehide', function () { generation++; if (controller) controller.abort(); });
  void load();
})();
