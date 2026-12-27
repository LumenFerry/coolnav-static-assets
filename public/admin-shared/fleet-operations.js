(function () {
  'use strict';
  var root = document.getElementById('fleetOperations');
  if (!root) return;
  var Auth = window.NGControlAuth;
  var role = document.body.dataset.operationRole === 'tenant' ? 'tenant' : 'master';
  var session = Auth && (role === 'tenant' ? Auth.rawTenantSession() : Auth.masterSession());
  if (!session) { location.replace(role === 'tenant' ? '/site-admin/login.html' : '/control-center/login.html'); return; }
  var base = role === 'tenant' ? '/api/site-admin/operations' : '/api/admin/fleet/operations';
  var tabs = role === 'tenant' ? [['versions', '配置历史'], ['audit', '操作审计']] : [['health', '健康监控'], ['sites', '分页站点'], ['jobs', '分批配置'], ['versions', '配置历史'], ['audit', '操作审计'], ['metrics', '性能观测'], ['backups', '备份验证'], ['settings', '保护设置']];
  var initialJob = role === 'master' ? new URLSearchParams(location.search).get('job') || '' : '';
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(initialJob)) initialJob = '';
  var active = initialJob ? 'jobs' : tabs[0][0], generation = 0, controller = null, busy = false, timer = 0, jobId = initialJob, code = '', revision = '', draft = null;
  var paging = { page: 1, pageSize: 25 }, query = {}, settings = null;
  var formDraft = { name: '', siteCodes: '', allRunning: false, content: '', canaryCount: 3, batchSize: 20, scheduledAt: '' };
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]; }); }
  function date(value) { return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'; }
  function num(value) { return value == null ? '待采样' : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 }); }
  function button(action, text, data, extra) { return '<button type="button" class="button small" data-ops="' + esc(action) + '"' + (data ? ' data-id="' + esc(data) + '"' : '') + (extra || '') + '>' + esc(text) + '</button>'; }
  function json(value) { return '<pre class="fleet-ops-json">' + esc(JSON.stringify(value, null, 2)) + '</pre>'; }
  function request(path, options) {
    options = Object.assign({}, options || {});
    if (options.body && typeof options.body === 'object') options.body = JSON.stringify(options.body);
    return Auth.request(role, base + path, options);
  }
  function status(message, error) { var node = root.querySelector('[data-status]'); node.textContent = message || ''; node.classList.toggle('fleet-ops-error', !!error); }
  function setBusy(value) { busy = value; root.setAttribute('aria-busy', String(value)); root.querySelectorAll('[data-mutation], [data-tab]').forEach(function (node) { node.disabled = value; }); }
  function table(headers, rows) { return '<div class="table-wrap"><table class="data-table" data-table-productivity="manual"><thead><tr>' + headers.map(function (header) { return '<th scope="col">' + esc(header) + '</th>'; }).join('') + '</tr></thead><tbody>' + (rows.length ? rows.join('') : '<tr><td colspan="' + headers.length + '"><div class="empty-state">暂无真实记录</div></td></tr>') + '</tbody></table></div>'; }
  function row(values) { return '<tr>' + values.map(function (value) { return '<td>' + value + '</td>'; }).join('') + '</tr>'; }
  function pager(result) { return '<div class="fleet-ops-pager"><span>共 ' + num(result.total) + ' 条 · 第 ' + result.page + ' 页</span>' + button('prev', '上一页', '', result.page <= 1 ? ' disabled' : '') + button('next', '下一页', '', result.page * result.pageSize >= result.total ? ' disabled' : '') + '</div>'; }
  function panel(title, content) { return '<section class="panel"><h2>' + esc(title) + '</h2>' + content + '</section>'; }
  function field(name, label, value, type, extra) { return '<label class="field"><span>' + esc(label) + '</span><input name="' + esc(name) + '" type="' + (type || 'text') + '" value="' + esc(value) + '" ' + (extra || '') + '></label>'; }
  function check(name, label, value) { return '<label class="field"><span>' + esc(label) + '</span><input name="' + esc(name) + '" type="checkbox"' + (value ? ' checked' : '') + '></label>'; }
  function main() { return root.querySelector('[data-body]'); }
  root.innerHTML = '<header class="fleet-ops-header"><div><h1>' + (role === 'tenant' ? '本站配置历史与审计' : '站群运维中心') + '</h1><p>真实记录 · 分页加载 · 配置冲突保护</p></div><a class="button" href="' + (role === 'tenant' ? '/site-admin/' : '/control-center/') + '">返回原后台</a></header><nav class="fleet-ops-tabs" role="tablist" aria-label="运维功能">' + tabs.map(function (tab) { return '<button class="button" type="button" role="tab" aria-selected="false" data-tab="' + tab[0] + '">' + esc(tab[1]) + '</button>'; }).join('') + '</nav><p class="fleet-ops-status" data-status role="status" aria-live="polite"></p><div class="fleet-ops-body" data-body></div>';
  function readDraft() {
    var form = root.querySelector('[data-form="job"]');
    if (!form) return;
    Array.from(form.elements).forEach(function (input) { if (input.name) formDraft[input.name] = input.type === 'checkbox' ? input.checked : input.value; });
  }
  function queryString() { return '?' + new URLSearchParams(Object.assign({}, paging, query)).toString(); }
  async function load() {
    clearTimeout(timer); readDraft();
    var own = ++generation;
    if (controller) controller.abort();
    controller = new AbortController();
    root.querySelectorAll('[data-tab]').forEach(function (node) { var selected = node.dataset.tab === active; node.setAttribute('aria-selected', String(selected)); node.tabIndex = selected ? 0 : -1; });
    status('正在读取…');
    try {
      var result, content;
      if (active === 'health') {
        result = await request('/health', { signal: controller.signal });
        var host = result.server && result.server.data || {}, db = result.database || {};
        var metrics = [['运行站点', result.sites.RUNNING || 0], ['数据库连接', db.connections], ['锁等待', db.lockWait], ['过期探测', result.checks.stale], ['未探测域名', result.checks.unchecked], ['主机 CPU %', host.hostCpuPercent], ['API 单核 CPU %', host.apiCpuOneCorePercent], ['Load 1m', host.load && host.load[0]], ['API RSS MiB', host.apiMemory && host.apiMemory.rss / 1048576], ['可用内存 GiB', host.freeMemory && host.freeMemory / 1073741824], ['可用磁盘 GiB', host.diskFree && host.diskFree / 1073741824], ['事件循环 P99 ms', host.eventLoopP99Ms]];
        content = panel('站群与服务', '<p class="fleet-ops-note">数据库：' + esc(result.dependencies.database) + ' · 缓存：' + esc(result.dependencies.cache) + '。新监控上线后需要至少两个采样周期才能显示主机 CPU。过期探测不作为当前在线证明。</p><div class="fleet-ops-grid">' + metrics.map(function (metric) { return '<div class="fleet-ops-metric"><span>' + esc(metric[0]) + '</span><strong>' + num(metric[1]) + '</strong></div>'; }).join('') + '</div><p>数据时间：' + esc(date(result.generatedAt)) + '</p>') + panel('请求与容量边界', '<p>近 60 分钟真实请求 ' + num(result.http.requests) + ' 次，5xx ' + num(result.http.errors) + ' 次，平均 ' + num(result.http.averageMs) + ' ms。</p><p class="fleet-ops-note">10,000 站是架构目标，不是当前生产容量已经通过压力验证的声明。观测采样率 ' + num(result.browserSampling.sampleRate * 100) + '%，保护性丢弃 ' + num(result.browserSampling.droppedSamples) + ' 条。</p>');
      } else if (active === 'sites') {
        result = await Auth.request(role, '/api/admin/fleet/sites' + queryString(), { signal: controller.signal });
        content = panel('站点分页目录', '<form class="fleet-ops-toolbar" data-form="filter"><input name="query" value="' + esc(query.query || '') + '" aria-label="站点搜索" placeholder="站点标识、名称或域名"><button class="button" type="submit">搜索</button></form>' + table(['站点', '状态', '域名', '健康域名', '主线路', '配置'], result.items.map(function (site) { return row([esc(site.name) + '<br>' + esc(site.code), esc(site.status), num(site.domainHealth.total), num(site.domainHealth.healthy), esc(site.mainDomain || '—'), button('site-versions', '配置历史', site.code)]); })) + pager(result));
      } else if (active === 'jobs') {
        result = await request(jobId ? '/jobs/' + encodeURIComponent(jobId) + queryString() : '/jobs' + queryString(), { signal: controller.signal });
        content = jobId ? renderJob(result) : renderJobs(result);
      } else if (active === 'versions') {
        content = panel('配置历史', (role === 'master' ? '<form class="fleet-ops-toolbar" data-form="code"><input name="code" value="' + esc(code) + '" pattern="[A-Za-z0-9._-]+" maxlength="80" aria-label="站点标识" placeholder="输入站点标识"><button class="button" type="submit">读取本站历史</button></form>' : '') + '<p class="fleet-ops-note">每条记录保存修改前的可编辑配置。回滚不改变域名、账号、机器人绑定或会员数据，并重新校验当前内容规则。</p>');
        if (role === 'tenant' || code) {
          result = await request(versionPath() + queryString(), { signal: controller.signal }); revision = result.current.revision;
          content += panel(result.current.name + ' · ' + result.current.code, table(['修改时间', '操作者', '原因', '字段', '操作'], result.items.map(function (version) { return row([esc(date(version.createdAt)), esc(version.actorId), esc(version.reason), esc((version.changedKeys || []).join('、')), button('version-detail', '查看', version.id) + ' ' + button('rollback', '恢复该版本', version.id, ' data-mutation')]); })) + pager(result));
        }
      } else if (active === 'audit') {
        result = await request('/audit' + queryString(), { signal: controller.signal });
        content = panel('操作审计', '<form class="fleet-ops-toolbar" data-form="filter"><input name="actorId" value="' + esc(query.actorId || '') + '" placeholder="操作者 ID（可选）" aria-label="操作者 ID"><input name="statusCode" type="number" min="100" max="599" value="' + esc(query.statusCode || '') + '" placeholder="状态码（可选）" aria-label="状态码"><button class="button" type="submit">筛选</button></form><p class="fleet-ops-note">默认最近 7 天；IP 已脱敏，不读取请求正文、Cookie 或 Token。本站账号只能查看本站日志。</p>' + table(['时间', '操作者', '角色', '请求', '结果', 'IP / 请求号'], result.items.map(function (audit) { return row([esc(date(audit.createdAt)), esc(audit.actorId || '匿名'), esc(audit.actorRole || '—'), esc(audit.method + ' ' + audit.path), num(audit.statusCode), esc(audit.ip || '—') + '<br>' + esc(audit.requestId || '')]); })) + pager(result));
      } else if (active === 'metrics') {
        result = await request('/observations' + queryString(), { signal: controller.signal });
        content = panel('真实性能与错误观测', '<form class="fleet-ops-toolbar" data-form="filter"><select name="kind" aria-label="指标类型">' + [['SERVER', '主机与进程'], ['HTTP', '后端请求'], ['FRONTEND', '前端采样']].map(function (item) { return '<option value="' + item[0] + '"' + ((query.kind || 'SERVER') === item[0] ? ' selected' : '') + '>' + item[1] + '</option>'; }).join('') + '</select><input name="siteCode" value="' + esc(query.siteCode || '') + '" aria-label="限定站点" placeholder="站点标识（前端指标）"><button class="button" type="submit">筛选</button></form><p class="fleet-ops-note">新观测没有历史回填或模拟值。前端指标经过采样，不能当作访问量/账单统计。</p>' + table(['时间', '范围', '类型 / 路由', '测量值'], result.items.map(function (observation) { return row([esc(date(observation.bucket)), esc(observation.scope), esc(observation.kind) + '<br>' + esc(observation.route), json(observation.data)]); })) + pager(result));
      } else if (active === 'backups') {
        result = await request('/backups' + queryString(), { signal: controller.signal });
        content = panel('自动备份及隔离恢复验证', '<p class="fleet-ops-note">' + esc(result.note) + '。异地备份尚未配置。仅 VERIFIED 表示实际通过隔离恢复；COMPLETED 只表示备份完成。</p>' + table(['开始', '状态', '大小 MiB', '恢复验证', '错误分类'], result.items.map(function (backup) { return row([esc(date(backup.startedAt)), esc(backup.status), num(Number(backup.bytes) / 1048576), esc(date(backup.verifiedAt)), esc(backup.errorCode || '—')]); })) + pager(result));
      } else if (active === 'settings') {
        settings = await request('/settings', { signal: controller.signal }); content = renderSettings(settings);
      }
      if (own !== generation) return;
      main().innerHTML = content;
      setBusy(busy);
      status('已读取真实数据');
      if (active === 'jobs' && jobId && ['PENDING', 'RUNNING'].includes(result.operation.status) && !document.hidden) timer = setTimeout(load, 5_000);
    } catch (error) { if (own === generation && error.name !== 'AbortError') { status(error.message || '读取失败，原配置未变更', true); if (!main().children.length) main().innerHTML = button('reload', '重新加载'); } }
  }
  function versionPath() { return role === 'tenant' ? '/versions' : '/sites/' + encodeURIComponent(code) + '/versions'; }
  function renderJobs(result) {
    var form = '<form class="fleet-ops-form" data-form="job">' + field('name', '任务名称', formDraft.name, 'text', 'required maxlength="120"') + field('scheduledAt', '执行时间（留空立即排队）', formDraft.scheduledAt, 'datetime-local') + check('allRunning', '所有运行站点', formDraft.allRunning) + '<label class="field"><span>或指定站点（每行一个）</span><textarea name="siteCodes">' + esc(formDraft.siteCodes) + '</textarea></label>' + field('canaryCount', '金丝雀站点数', formDraft.canaryCount, 'number', 'min="1" max="20" required') + field('batchSize', '后续批次大小', formDraft.batchSize, 'number', 'min="1" max="50" required') + '<label class="field full"><span>配置补丁 JSON</span><textarea name="content" data-json required placeholder="例如：{ &quot;appearance&quot;: { &quot;motionLevel&quot;: &quot;low&quot; } }">' + esc(formDraft.content) + '</textarea></label><p class="fleet-ops-note full">可配置 appearance、content、homePopup、banners、announcements、activitySettings、serviceSettings。只合并指定字段；列表字段为整段替换。独立推广链接、客服、账号与域名禁止覆盖。</p><div class="full"><button class="button primary" type="submit" data-mutation>生成持久预览</button></div></form>';
    var preview = draft ? panel('待确认预览', '<p>范围 ' + num(draft.targetCount) + ' 站，先验证 ' + num(draft.canaryCount) + ' 站，再每批 ' + num(draft.batchSize) + ' 站。有效至 ' + esc(date(draft.expiresAt)) + '。</p>' + json(draft.content) + '<p class="fleet-ops-note">' + esc(draft.acknowledgement) + '</p>' + button('start', '核对并开始', draft.id, ' data-mutation')) : '';
    return panel('创建配置灰度任务', form) + preview + panel('任务历史', table(['名称', '状态', '范围', '通过 / 失败', '时间', '操作'], result.items.map(function (job) { return row([esc(job.name), esc(job.status), num(job.targetCount), num(job.successCount) + ' / ' + num(job.failedCount), esc(date(job.createdAt)), button('job-detail', '查看', job.id)]); })) + pager(result));
  }
  function renderJob(result) {
    var job = result.operation;
    return panel(job.name, '<p>' + esc(job.status) + ' · 通过 ' + num(job.successCount) + ' / ' + num(job.targetCount) + ' · 异常 ' + num(job.failedCount) + '</p><p class="fleet-ops-note">' + esc(job.error || '') + '</p>' + (job.status === 'DRAFT' ? '<p>核对公共配置及站点范围后确认；预览创建 10 分钟后失效，不会自动执行。</p>' + json(job.patch) : '') + '<div class="fleet-ops-toolbar">' + button('job-back', '返回任务列表') + (job.status === 'DRAFT' ? button('start', '核对并开始', job.id, ' data-mutation') : '') + (['PENDING', 'RUNNING'].includes(job.status) ? button('pause', '暂停', job.id, ' data-mutation') : '') + (job.status === 'PAUSED' ? button('resume', '恢复（不跳过失败）', job.id, ' data-mutation') + button('resume-skip', '核对后跳过失败并恢复', job.id, ' data-mutation') : '') + (['DRAFT', 'PENDING', 'RUNNING', 'PAUSED'].includes(job.status) ? button('cancel', '取消后续批次', job.id, ' data-mutation') : '') + '</div>' + table(['顺序', '站点', '状态', '验证时间', '异常', '历史'], result.items.map(function (target) { return row([num(target.sequence + 1), esc(target.website.name) + '<br>' + esc(target.website.code), esc(target.status), esc(date(target.checkedAt)), esc(target.error || '—'), target.beforeVersionId ? button('site-versions', '查看可回滚历史', target.website.code) : '—']); })) + pager(result));
  }
  function renderSettings(value) {
    var names = { monitorEnabled: '启用主机与后端观测', rumEnabled: '启用匿名前端观测', rumSampleRate: '前端采样率（0–0.1）', maxLoadPerCpu: '每核 Load 保护阈值', minFreeMemoryMB: '最少可用内存 MiB', maxApiRssMB: 'API RSS 保护上限 MiB', domainStaleMinutes: '域名探测过期分钟', historyRetentionDays: '配置历史保留天数', observationRetentionDays: '性能记录保留天数', backupEnabled: '启用固定 timer 自动备份', backupHourUtc: '每日备份 UTC 小时', backupRetentionDays: '本地备份保留天数', backupVerifyEnabled: '备份后隔离恢复验证', backupMinFreeGB: '备份最少磁盘余量 GiB', automaticDomainChecksEnabled: '自动域名巡检', automaticContentChecksEnabled: '自动内容巡检', contentSchedulesEnabled: '内容定时上下架' };
    return panel('保护与保留设置', '<p class="fleet-ops-note">只配置已实现的阈值与采样；自动备份需已安装固定命令 timer。留存清理只适用于新增运维记录，不删除业务账本。异常保护不会关闭网站。</p><form class="fleet-ops-form" data-form="settings">' + Object.keys(value).map(function (key) { return typeof value[key] === 'boolean' ? check(key, names[key] || key, value[key]) : field(key, names[key] || key, value[key], 'number', 'step="any" required'); }).join('') + '<div class="full"><button class="button primary" type="submit" data-mutation>保存并生效</button></div></form>');
  }
  root.addEventListener('submit', async function (event) {
    var form = event.target.closest('[data-form]'); if (!form) return; event.preventDefault(); if (busy) return;
    var values = Object.fromEntries(new FormData(form));
    try {
      if (form.dataset.form === 'filter') { query = Object.fromEntries(Object.entries(values).filter(function (pair) { return pair[1] !== ''; })); paging.page = 1; await load(); return; }
      if (form.dataset.form === 'code') { code = String(values.code || '').trim(); paging.page = 1; await load(); return; }
      setBusy(true);
      if (form.dataset.form === 'settings') {
        var saved = {}; Object.keys(settings).forEach(function (key) { saved[key] = typeof settings[key] === 'boolean' ? form.elements[key].checked : Number(form.elements[key].value); });
        settings = await request('/settings', { method: 'PUT', body: saved }); status('保护配置已保存并生效');
      } else if (form.dataset.form === 'job') {
        readDraft(); var patch = JSON.parse(formDraft.content), selection = { allRunning: formDraft.allRunning, siteCodes: formDraft.allRunning ? [] : formDraft.siteCodes.split(/[\s,，]+/).filter(Boolean) };
        draft = await request('/jobs/preview', { method: 'POST', body: { name: formDraft.name, requestKey: crypto.randomUUID(), selection: selection, content: patch, canaryCount: Number(formDraft.canaryCount), batchSize: Number(formDraft.batchSize) } });
        await load(); status('预览已持久保存，确认后才会改变站点');
      }
    } catch (error) { status(error.message || '保存失败，未报告成功', true); }
    finally { setBusy(false); }
  });
  root.addEventListener('click', async function (event) {
    var tab = event.target.closest('[data-tab]');
    if (tab && !busy) { readDraft(); active = tab.dataset.tab; paging.page = 1; query = {}; jobId = ''; main().replaceChildren(); await load(); return; }
    var clicked = event.target.closest('[data-ops]'); if (!clicked || busy || clicked.disabled) return;
    var action = clicked.dataset.ops, id = clicked.dataset.id;
    try {
      if (action === 'prev' || action === 'next') { paging.page += action === 'next' ? 1 : -1; await load(); return; }
      if (action === 'reload') { await load(); return; }
      if (action === 'job-detail' || action === 'job-back') { jobId = action === 'job-detail' ? id : ''; paging.page = 1; await load(); return; }
      if (action === 'site-versions') { code = id; active = 'versions'; paging.page = 1; query = {}; await load(); return; }
      if (action === 'version-detail') { var detail = await request(versionPath() + '/' + id); var old = root.querySelector('[data-version-detail]'); if (old) old.remove(); var section = document.createElement('section'); section.className = 'panel'; section.dataset.versionDetail = 'true'; section.innerHTML = '<h2>修改前配置</h2>' + json(detail.snapshot) + button('close-detail', '关闭'); main().appendChild(section); section.scrollIntoView({ block: 'nearest' }); return; }
      if (action === 'close-detail') { clicked.closest('[data-version-detail]').remove(); return; }
      if (action === 'start' && !confirm('确认将预览配置逐批应用？独立站点数据保持，冲突或验证异常会自动暂停。')) return;
      if (action === 'rollback' && !confirm('恢复修改前的可编辑配置？保留域名、账号和业务数据；当前配置发生变化时会拒绝。')) return;
      if (action === 'cancel' && !confirm('取消后续批次？已经生效的配置不会撤销。')) return;
      if (action === 'resume-skip' && !confirm('确认保留失败记录并跳过这些站点？最终任务会标为部分完成，不会显示全部成功。')) return;
      setBusy(true);
      if (action === 'start') { await request('/jobs/' + id + '/start', { method: 'POST', body: { confirmed: true, ...(!jobId && formDraft.scheduledAt ? { scheduledAt: new Date(formDraft.scheduledAt).toISOString() } : {}) } }); jobId = id; draft = null; }
      else if (action === 'rollback') await request(versionPath() + '/' + id + '/rollback', { method: 'POST', body: { confirmed: true, expectedRevision: revision } });
      else if (['pause', 'resume', 'resume-skip', 'cancel'].includes(action)) await request('/jobs/' + id + '/' + (action === 'resume-skip' ? 'resume' : action), { method: 'POST', body: { confirmed: true, skipFailed: action === 'resume-skip' } });
      await load(); status('操作已由服务器确认');
    } catch (error) { status(error.message || '操作失败', true); }
    finally { setBusy(false); }
  });
  root.querySelector('[role="tablist"]').addEventListener('keydown', function (event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    var nodes = Array.from(root.querySelectorAll('[data-tab]')), current = nodes.indexOf(event.target);
    var next = event.key === 'Home' ? 0 : event.key === 'End' ? nodes.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + nodes.length) % nodes.length;
    event.preventDefault(); nodes[next].focus(); nodes[next].click();
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden) clearTimeout(timer); else if (jobId && active === 'jobs' && !busy) void load(); });
  window.addEventListener('pagehide', function () { clearTimeout(timer); if (controller) controller.abort(); });
  void load();
})();
