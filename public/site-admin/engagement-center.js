(function () {
  'use strict';
  var Data = window.NGControlData;
  var Auth = window.NGControlAuth;
  var state = null;
  var site = null;
  var submissions = { items: [], total: 0, pending: 0, loading: true };
  var submissionFilter = 'PENDING';
  var page = null;
  var navButton = null;
  var modal = null;

  function esc(value) { return String(value == null ? '' : value).replace(/[&<>'"]/g, function (char) { return { '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;' }[char]; }); }
  function dateText(value) { if (!value) return '—'; var d = new Date(value); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('zh-CN', { hour12:false }); }
  function inputDate(value) { if (!value) return ''; var d = new Date(value); if (Number.isNaN(d.getTime())) return String(value).slice(0,16); d = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return d.toISOString().slice(0,16); }
  function toast(message) { var el = document.getElementById('toast'); if (!el) return; el.textContent = message; el.classList.add('is-visible'); window.setTimeout(function () { el.classList.remove('is-visible'); }, 2600); }
  function ensureData() {
    state = Data.load();
    var access = Auth && Auth.tenantSession(state);
    if (!access) return false;
    site = access.site;
    site.activitySettings = Object.assign({ enabled:false, title:'活动大厅', subtitle:'提交会员账号参与活动，审核结果将在这里通知', template:'cards' }, site.activitySettings || {});
    if (!Array.isArray(site.activities)) site.activities = [];
    return true;
  }
  async function persist(message) {
    toast('正在保存…');
    try {
      await Data.save(state);
      window.dispatchEvent(new CustomEvent('admin:save-success'));
      toast(message);
      return true;
    } catch (error) {
      toast(error.message || '保存失败');
      window.dispatchEvent(new CustomEvent('admin:save-error', { detail: { message:error.message || '保存失败' } }));
      try { await Data.bootstrapTenant(); ensureData(); render(); } catch (_) {}
      return false;
    }
  }
  async function loadSubmissions() {
    submissions.loading = true; render();
    try {
      var suffix = submissionFilter ? '&status=' + encodeURIComponent(submissionFilter) : '';
      submissions = await Auth.request('tenant', '/api/site-admin/activity-submissions?page=1&pageSize=50' + suffix);
      submissions.loading = false;
    } catch (error) { submissions = { items:[], total:0, pending:0, loading:false, error:error.message || '审核数据读取失败' }; }
    updateBadge(); render();
  }
  function updateBadge() {
    if (!navButton) return;
    var label = navButton.querySelector('.nav-label');
    if (label) label.textContent = '活动中心' + (submissions.pending ? ' (' + submissions.pending + ')' : '');
  }
  function statusMeta(status) { return { PENDING:['warning','待审核'], APPROVED:['active','已通过'], REJECTED:['disabled','已驳回'] }[status] || ['disabled',status || '未知']; }
  function activitySection() {
    var s = site.activitySettings || {}; var rows = site.activities.slice().sort(function (a,b) { return Number(a.sort||0)-Number(b.sort||0); });
    return '<article class="panel form-panel"><form id="engagementActivitySettingsForm"><div class="panel-title" style="margin-bottom:18px"><strong>悬浮活动中心</strong><span>支持卡片列表、紧凑双列和焦点活动三种模板。</span></div><div class="form-grid"><label class="check-field full"><input name="enabled" type="checkbox" ' + (s.enabled === true ? 'checked' : '') + '>在导航站显示活动中心</label><div class="field"><label>入口名称</label><input name="title" maxlength="80" value="' + esc(s.title || '活动大厅') + '"></div><div class="field"><label>活动模板</label><select name="template"><option value="cards" ' + (!s.template || s.template === 'cards' ? 'selected' : '') + '>卡片列表</option><option value="compact" ' + (s.template === 'compact' ? 'selected' : '') + '>紧凑双列</option><option value="spotlight" ' + (s.template === 'spotlight' ? 'selected' : '') + '>焦点活动</option></select></div><div class="field full"><label>入口说明</label><input name="subtitle" maxlength="300" value="' + esc(s.subtitle || '') + '"></div></div><div class="form-actions"><button class="button primary" type="submit">保存活动入口</button></div></form></article><article class="panel"><header class="panel-head"><div class="panel-title"><strong>活动内容</strong><span>充值返利、节日福利等活动均可配置</span></div><button class="button small primary" type="button" data-engagement-action="add-activity">＋ 添加活动</button></header><div class="table-wrap"><table class="data-table engagement-table"><thead><tr><th>活动</th><th>奖励</th><th>有效时间</th><th>排序</th><th>状态</th><th>操作</th></tr></thead><tbody>' + rows.map(function (row) { return '<tr><td><strong>' + esc(row.title || '未命名') + '</strong><br><small>' + esc(row.subtitle || '') + '</small></td><td>' + esc(row.rewardText || '—') + '</td><td>' + (row.startAt || row.endAt ? dateText(row.startAt) + ' 至 ' + dateText(row.endAt) : '长期有效') + '</td><td>' + Number(row.sort || 0) + '</td><td><span class="status ' + (row.enabled !== false ? 'active' : 'disabled') + '">' + (row.enabled !== false ? '报名中' : '已停用') + '</span></td><td><div class="row-actions"><button class="button small soft" type="button" data-engagement-action="edit-activity" data-activity-id="' + esc(row.id) + '">修改</button><button class="button small danger" type="button" data-engagement-action="delete-activity" data-activity-id="' + esc(row.id) + '">删除</button></div></td></tr>'; }).join('') + '</tbody></table></div>' + (rows.length ? '' : '<div class="empty-state"><strong>暂无活动</strong>点击“添加活动”创建第一项活动。</div>') + '</article>';
  }
  function submissionsSection() {
    var rows = Array.isArray(submissions.items) ? submissions.items : [];
    var filters = [['','全部'],['PENDING','待审核 ' + Number(submissions.pending || 0)],['APPROVED','已通过'],['REJECTED','已驳回']].map(function (item) { return '<button class="button small ' + (submissionFilter === item[0] ? 'primary' : 'soft') + '" type="button" data-engagement-action="filter" data-status="' + item[0] + '">' + item[1] + '</button>'; }).join('');
    var body = submissions.loading ? '<div class="empty-state"><strong>正在读取申请</strong>请稍候…</div>' : submissions.error ? '<div class="empty-state"><strong>读取失败</strong>' + esc(submissions.error) + '</div>' : rows.length ? '<div class="table-wrap"><table class="data-table engagement-review-table"><thead><tr><th>会员账号</th><th>选择平台</th><th>活动</th><th>备注</th><th>提交时间</th><th>状态</th><th>审核通知</th><th>操作</th></tr></thead><tbody>' + rows.map(function (row) { var meta=statusMeta(row.status); return '<tr><td><strong>' + esc(row.memberAccount) + '</strong></td><td><strong>' + esc(row.platformName || '历史申请未记录') + '</strong></td><td>' + esc(row.activityTitle || '站内活动') + '</td><td class="engagement-link">' + esc(row.note || '—') + '</td><td>' + dateText(row.createdAt) + '</td><td><span class="status ' + meta[0] + '">' + meta[1] + '</span></td><td class="engagement-link">' + esc(row.reviewRemark || '—') + '</td><td>' + (row.status === 'PENDING' ? '<div class="engagement-review-actions"><button class="button small primary" type="button" data-engagement-action="review" data-status="APPROVED" data-submission-id="' + esc(row.id) + '">通过</button><button class="button small danger" type="button" data-engagement-action="review" data-status="REJECTED" data-submission-id="' + esc(row.id) + '">驳回</button></div>' : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty-state"><strong>暂无申请</strong>当前筛选条件下没有记录。</div>';
    return '<article class="panel"><header class="panel-head"><div class="panel-title"><strong>会员申请审核</strong><span>审核结果会在活动中心发送给申请用户</span></div><div class="tool-actions">' + filters + '<button class="button small soft" type="button" data-engagement-action="reload">刷新</button></div></header>' + body + '</article>';
  }
  function render() {
    if (!page || !site) return;
    page.innerHTML = '<div class="page-tools"><div><h2>活动中心</h2><p>管理悬浮活动入口、普通福利活动、会员申请及审核通知。</p></div><a class="button soft" href="' + esc(Data.tenantPreviewUrl(site, '/home/')) + '" target="_blank" rel="noopener noreferrer">预览导航站</a></div><div class="engagement-summary"><div><strong>' + site.activities.filter(function(x){return x.enabled !== false;}).length + '</strong><span>开放活动</span></div><div><strong>' + Number(site.activities.length || 0) + '</strong><span>活动总数</span></div><div><strong>' + Number(submissions.pending || 0) + '</strong><span>待审核申请</span></div></div><section class="grid-even">' + activitySection() + '</section>' + submissionsSection();
  }
  function openPage() {
    if (!ensureData()) return;
    document.querySelectorAll('.view').forEach(function (el) { el.classList.remove('is-active'); });
    document.querySelectorAll('.nav-item').forEach(function (el) { el.classList.remove('is-active'); });
    page.classList.add('is-active'); navButton.classList.add('is-active');
    var title = document.getElementById('pageTitle'); var subtitle = document.getElementById('pageSubtitle');
    if (title) title.textContent = '活动中心'; if (subtitle) subtitle.textContent = '活动设置、申请审核与通知';
    history.replaceState(null, '', location.pathname + location.search + '#engagement');
    render(); loadSubmissions();
  }
  function activityModal(item) {
    item = item || {};
    modal.dataset.activityId = item.id || '';
    modal.hidden = false;
    modal.querySelector('.engagement-modal-body').innerHTML = '<div class="form-grid"><div class="field"><label>活动名称</label><input name="title" maxlength="160" value="' + esc(item.title || '') + '" required></div><div class="field"><label>奖励说明</label><input name="rewardText" maxlength="160" value="' + esc(item.rewardText || '') + '"></div><div class="field full"><label>简短副标题</label><input name="subtitle" maxlength="300" value="' + esc(item.subtitle || '') + '"></div><div class="field full"><label>活动封面</label><input id="engagementActivityImage" name="image" value="' + esc(item.image || '') + '" placeholder="https://... 或上传图片"><input name="imageSrcset" type="hidden" value="' + esc(item.imageSrcset || '') + '"><input name="imageAvifSrcset" type="hidden" value="' + esc(item.imageAvifSrcset || '') + '"><span class="field-hint">建议 5:2 横图；封面将作为活动列表入口，点击后进入规则详情。</span><label class="button small upload-button">上传活动封面<input id="engagementActivityUpload" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>' + (item.image ? '<div class="engagement-card-preview"><img id="engagementActivityPreview" src="' + esc(item.image) + '" alt="活动封面预览"></div>' : '<div class="engagement-card-preview" id="engagementActivityPreviewWrap"><span>暂未上传封面</span></div>') + '</div><div class="field full"><label>活动详情</label><textarea name="description" rows="4" maxlength="3000">' + esc(item.description || '') + '</textarea></div><div class="field full"><label>活动规则</label><textarea name="rules" rows="6" maxlength="5000">' + esc(item.rules || '') + '</textarea></div><div class="field"><label>开始时间</label><input name="startAt" type="datetime-local" value="' + esc(inputDate(item.startAt)) + '"></div><div class="field"><label>结束时间</label><input name="endAt" type="datetime-local" value="' + esc(inputDate(item.endAt)) + '"></div><div class="field"><label>排序</label><input name="sort" type="number" min="0" value="' + Number(item.sort || site.activities.length + 1) + '"></div><label class="check-field"><input name="enabled" type="checkbox" ' + (item.enabled !== false ? 'checked' : '') + '>开放会员申请</label></div>';
    modal.querySelector('input[name="title"]').focus();
  }
  function closeModal() { if (modal) { modal.hidden = true; modal.querySelector('form').reset(); } }
  async function upload(file, purpose) {
    if (!file || !/^image\/(?:jpeg|png|webp|gif)$/i.test(file.type || '')) throw new Error('只允许上传 JPG、PNG、WebP 或 GIF 图片');
    if (file.size > 20 * 1024 * 1024) throw new Error('图片大小不能超过 20MB');
    var result = await Auth.upload('tenant', file, purpose || 'activity');
    return { path:String(result.path || result.url || ''), srcset:String(result.srcset || ''), avifSrcset:String(result.avifSrcset || '') };
  }
  function mount() {
    var nav = document.querySelector('.side-nav'); var main = document.querySelector('.main-content');
    if (!nav || !main || !ensureData()) return false;
    navButton = document.createElement('button'); navButton.className = 'nav-item'; navButton.type = 'button'; navButton.dataset.engagementView = 'true'; navButton.innerHTML = '<span class="nav-icon">活</span><span class="nav-label">活动中心</span>';
    var contentNav = nav.querySelector('[data-view="content"]'); nav.insertBefore(navButton, contentNav || null);
    page = document.createElement('section'); page.className = 'view'; page.dataset.page = 'engagement'; main.appendChild(page);
    modal = document.createElement('div'); modal.className = 'engagement-modal-backdrop'; modal.hidden = true; modal.innerHTML = '<form class="engagement-modal" id="engagementActivityForm"><header class="engagement-modal-head"><strong>活动设置</strong><button type="button" data-engagement-action="close-modal" aria-label="关闭"></button></header><div class="engagement-modal-body"></div><footer class="engagement-modal-foot"><button class="button" type="button" data-engagement-action="close-modal">取消</button><button class="button primary" type="submit">保存活动</button></footer></form>'; document.body.appendChild(modal);
    updateBadge();
    if (location.hash === '#engagement') openPage(); else loadSubmissions();
    return true;
  }
  document.addEventListener('click', async function (event) {
    if (event.target.closest('[data-engagement-view]')) { openPage(); return; }
    if (event.target.closest('.nav-item[data-view]') && page) page.classList.remove('is-active');
    var action = event.target.closest('[data-engagement-action]'); if (!action) return;
    var kind = action.dataset.engagementAction;
    if (kind === 'add-activity') activityModal(null);
    if (kind === 'edit-activity') activityModal(site.activities.find(function(x){return x.id === action.dataset.activityId;}));
    if (kind === 'close-modal') closeModal();
    if (kind === 'delete-activity') { var item=site.activities.find(function(x){return x.id===action.dataset.activityId;}); if (item && confirm('确定删除“' + item.title + '”吗？')) { site.activities.splice(site.activities.indexOf(item),1); if (await persist('活动已删除')) render(); } }
    if (kind === 'filter') { submissionFilter=String(action.dataset.status||'').toUpperCase(); await loadSubmissions(); }
    if (kind === 'reload') await loadSubmissions();
    if (kind === 'review') { var approved=action.dataset.status==='APPROVED'; var remark=prompt(approved?'填写通过通知':'填写驳回原因', approved?'审核通过，请留意活动到账情况。':'审核未通过，请核对会员账号和活动条件。'); if (remark==null) return; action.disabled=true; try { await Auth.request('tenant','/api/site-admin/activity-submissions/'+encodeURIComponent(action.dataset.submissionId)+'/review',{method:'PATCH',body:JSON.stringify({status:action.dataset.status,remark:remark})}); toast(approved?'已通过并发送通知':'已驳回并发送通知'); await loadSubmissions(); } catch(error){toast(error.message||'审核失败');} finally{action.disabled=false;} }
  });
  document.addEventListener('change', async function (event) {
    var fields = { engagementActivityUpload:['engagementActivityImage','engagementActivityPreview','engagementActivityForm','activity'] };
    var target = fields[event.target.id];
    if (!target || !event.target.files[0]) return;
    event.target.disabled=true;
    try {
      toast('正在优化并上传图片…');
      var result=await upload(event.target.files[0],target[3]);
      var input=document.getElementById(target[0]);
      if(input)input.value=result.path;
      var formNode=target[2] ? document.getElementById(target[2]) : null;
      if(formNode){
        var srcset=formNode.querySelector('[name="imageSrcset"]');
        var avif=formNode.querySelector('[name="imageAvifSrcset"]');
        if(srcset)srcset.value=result.srcset;
        if(avif)avif.value=result.avifSrcset;
      }
      var preview=target[1] ? document.getElementById(target[1]) : null;
      if(preview)preview.src=result.path;
      else if(event.target.id==='engagementActivityUpload'){
        var wrap=document.getElementById('engagementActivityPreviewWrap');
        if(wrap)wrap.outerHTML='<div class="engagement-card-preview"><img id="engagementActivityPreview" src="' + esc(result.path) + '" alt="活动封面预览"></div>';
      }
      toast('图片上传成功，请点击保存');
    } catch(error){toast(error.message||'上传失败');}
    finally{event.target.disabled=false;}
  });
  document.addEventListener('input', function (event) {
    if (event.target.id !== 'engagementActivityImage') return;
    var formNode=event.target.closest('form');
    if (!formNode) return;
    var srcset=formNode.querySelector('[name="imageSrcset"]');
    var avif=formNode.querySelector('[name="imageAvifSrcset"]');
    if(srcset)srcset.value='';
    if(avif)avif.value='';
  });
  document.addEventListener('submit', async function (event) {
    if (!event.target.id || event.target.id.indexOf('engagement') !== 0) return;
    event.preventDefault(); var form=new FormData(event.target);
    if (event.target.id === 'engagementActivitySettingsForm') { site.activitySettings={enabled:form.get('enabled')==='on',title:String(form.get('title')||'活动大厅').trim(),subtitle:String(form.get('subtitle')||'').trim(),template:['cards','compact','spotlight'].includes(String(form.get('template')))?String(form.get('template')):'cards'}; if (await persist('活动入口已同步到导航站')) render(); }
    if (event.target.id === 'engagementActivityForm') { var id=modal.dataset.activityId; var item=site.activities.find(function(x){return x.id===id;}); if(!item){item={id:'activity-'+site.id+'-'+Date.now()};site.activities.push(item);} Object.assign(item,{title:String(form.get('title')||'').trim(),rewardText:String(form.get('rewardText')||'').trim(),subtitle:String(form.get('subtitle')||'').trim(),description:String(form.get('description')||'').trim(),rules:String(form.get('rules')||'').trim(),image:String(form.get('image')||'').trim(),imageSrcset:String(form.get('imageSrcset')||'').trim(),imageAvifSrcset:String(form.get('imageAvifSrcset')||'').trim(),startAt:String(form.get('startAt')||'').trim(),endAt:String(form.get('endAt')||'').trim(),sort:Number(form.get('sort'))||0,enabled:form.get('enabled')==='on'}); if (await persist('活动内容已同步到导航站')) { closeModal(); render(); } }
  });
  var attempts=0; var timer=setInterval(function(){attempts++; if(mount()||attempts>100)clearInterval(timer);},100);
})();
