(() => {
  'use strict';
  const root=document.querySelector('[data-ng-hub="stage"]'),shell=window.NGAppShell;
  if(!root||!shell)return;
  // Reuse the first-paint markup on retry so there is only one loading layout.
  const loadingMarkup=root.innerHTML;
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safe=value=>{if(typeof value!=='string'||!value.trim())return '';try{const u=new URL(value,location.origin);return ['http:','https:','tg:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}};
  const aiIcon=(name,label='')=>`<picture class="stage-ai-icon" aria-hidden="${label?'false':'true'}"><img src="/identity-assets/ui/${name}.webp" alt="${escape(label)}" decoding="async"></picture>`;
  // List previews use a bounded server preset. Links and lightbox retain the
  // exact original; only our approved-media endpoint accepts this parameter.
  const photoPreview=value=>{const u=new URL(value,location.origin);if(u.origin===location.origin&&/^\/api\/public\/stage-posts\/[^/]+\/media$/.test(u.pathname))u.searchParams.set('preview','640');return u.href;};
  let site,session,sessionPromise,cursor=null,loading=false;
  const targetParams=new URLSearchParams(location.search),targetPost=targetParams.get('post')||'',targetComment=targetParams.get('comment')||'';
  let targetFocused=false;
  let submissionDialog=null,submissionGatePending=false;
  let submissionOwner='',submissionRequestId='',submissionFiles=[],submissionCover=null,submissionPreviews=[],submissionEpoch=0,submissionAbort=null;
  let myPostsEpoch=0,myPostsAbort=null;
  const bound=new WeakSet();
  const known=new Set(),states=new Map();
  const mediaStates=new Map();
  const posterObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){const video=entry.target;video.poster=video.dataset.poster;posterObserver.unobserve(video);}
  },{rootMargin:'200px'}):null;
  const socialObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){const node=entry.target;socialObserver.unobserve(node);void refresh(node);}
  },{rootMargin:'320px 0px'}):null;
  const requests=new Set(),textObservers=new Map(),socialRequests=new Map();
  let pageActive=true,viewEpoch=0,resumeLoad=false,lastSocialSyncAt=0;
  let lightbox=null,lightboxOrigin=null,lightboxPhotos=[],lightboxIndex=0,scrollStyle='';
  function closePhotos(){if(lightbox?.open)lightbox.close();}
  function showPhoto(index){
    lightboxIndex=Math.max(0,Math.min(index,lightboxPhotos.length-1));
    const link=lightboxPhotos[lightboxIndex],image=lightbox.querySelector('img'),canvas=lightbox.querySelector('.stage-lightbox-image');
    canvas.classList.remove('is-zoomed');canvas.scrollTop=canvas.scrollLeft=0;
    lightbox.querySelector('[data-photo-zoom]').textContent='放大';
    lightbox.querySelector('[data-photo-zoom]').setAttribute('aria-pressed','false');
    lightbox.querySelector('[data-photo-count]').textContent=`图片 ${lightboxIndex+1} / ${lightboxPhotos.length}`;
    lightbox.querySelector('[data-photo-prev]').disabled=lightboxIndex===0;
    lightbox.querySelector('[data-photo-next]').disabled=lightboxIndex===lightboxPhotos.length-1;
    lightbox.querySelector('[data-photo-original]').href=link.href;
    const status=lightbox.querySelector('[role="status"]');status.textContent='正在加载原图…';
    image.onload=()=>{status.textContent='';};image.onerror=()=>{status.textContent='图片加载失败，可打开原图重试。';};
    image.alt=link.querySelector('img').alt;image.src=link.href;
  }
  function openPhotos(origin){
    if(typeof HTMLDialogElement==='undefined'||!HTMLDialogElement.prototype.showModal)return false;
    if(!lightbox){
      lightbox=document.createElement('dialog');lightbox.className='stage-lightbox';lightbox.setAttribute('aria-label','投稿图片预览');
      lightbox.innerHTML='<div class="stage-lightbox-bar"><span data-photo-count></span><button type="button" class="ng-ai-close" data-photo-close aria-label="关闭图片预览"></button></div><div class="stage-lightbox-image"><img alt="" decoding="async"></div><div class="stage-lightbox-tools"><button type="button" data-photo-prev aria-label="上一张图片">上一张</button><button type="button" data-photo-zoom aria-pressed="false">放大</button><button type="button" data-photo-next aria-label="下一张图片">下一张</button><a data-photo-original target="_blank" rel="noopener noreferrer">查看原图</a><span class="stage-lightbox-status" role="status"></span></div>';
      document.body.appendChild(lightbox);
      lightbox.querySelector('[data-photo-close]').addEventListener('click',closePhotos);
      lightbox.querySelector('[data-photo-prev]').addEventListener('click',()=>showPhoto(lightboxIndex-1));
      lightbox.querySelector('[data-photo-next]').addEventListener('click',()=>showPhoto(lightboxIndex+1));
      lightbox.querySelector('[data-photo-zoom]').addEventListener('click',event=>{
        const zoomed=lightbox.querySelector('.stage-lightbox-image').classList.toggle('is-zoomed');
        event.currentTarget.textContent=zoomed?'适应屏幕':'放大';event.currentTarget.setAttribute('aria-pressed',String(zoomed));
      });
      lightbox.addEventListener('keydown',event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();showPhoto(lightboxIndex+(event.key==='ArrowRight'?1:-1));}});
      const canvas=lightbox.querySelector('.stage-lightbox-image');let touch=null;
      canvas.addEventListener('touchstart',event=>{touch=event.touches.length===1&&!canvas.classList.contains('is-zoomed')?{x:event.touches[0].clientX,y:event.touches[0].clientY}:null;},{passive:true});
      canvas.addEventListener('touchend',event=>{if(!touch)return;const end=event.changedTouches[0],dx=end.clientX-touch.x,dy=end.clientY-touch.y;touch=null;if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5)showPhoto(lightboxIndex+(dx<0?1:-1));},{passive:true});
      canvas.addEventListener('touchcancel',()=>{touch=null;},{passive:true});
      lightbox.addEventListener('click',event=>{if(event.target===canvas)closePhotos();});
      lightbox.addEventListener('close',()=>{
        document.documentElement.style.overflow=scrollStyle;
        const image=lightbox.querySelector('img');image.onload=image.onerror=null;image.removeAttribute('src');
        lightboxPhotos=[];if(lightboxOrigin?.isConnected)lightboxOrigin.focus({preventScroll:true});lightboxOrigin=null;
      });
    }
    lightboxPhotos=Array.from(origin.closest('.stage-post').querySelectorAll('.stage-photo'));
    lightboxOrigin=origin;scrollStyle=document.documentElement.style.overflow;
    root.querySelectorAll('video').forEach(video=>video.pause());
    showPhoto(lightboxPhotos.indexOf(origin));lightbox.showModal();document.documentElement.style.overflow='hidden';
    return true;
  }
  window.addEventListener('pagehide',closePhotos);
  const label=value=>{const d=new Date(value||'');return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(d);};
  async function request(url,body,signal,extraHeaders) {
    const externalSignal=signal&&typeof signal.addEventListener==='function'&&typeof signal.removeEventListener==='function'?signal:null;
    if(!pageActive||externalSignal?.aborted)throw new DOMException('页面请求已取消','AbortError');
    const multipart=typeof FormData!=='undefined'&&body instanceof FormData;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),multipart?180000:15000),abort=()=>controller.abort();
    requests.add(controller);
    externalSignal?.addEventListener('abort',abort,{once:true});
    try {
      const memberToken=window.NGMember?.getToken?.()||'';
      const response=await fetch(url,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json',...(memberToken?{Authorization:'Bearer '+memberToken}:{}),...(extraHeaders||{}),...(body?{'X-Stage-CSRF':session?.csrfToken||'',...(multipart?{}:{'Content-Type':'application/json'})}:{})},...(body?{body:multipart?body:JSON.stringify(body)}:{})});
      const data=await response.json().catch(error=>{if(error?.name==='AbortError')throw error;throw new Error('服务器返回格式异常，请重试');});
      if(!data||typeof data!=='object'||(Array.isArray(data)&&url!=='/api/member/stage-posts/mine'))throw new Error('服务器返回格式异常，请重试');
      if(!response.ok){if(response.status===401&&memberToken)window.NGMember?.expireSession?.(memberToken);if(response.status===403)session=null;throw new Error(response.status===401?'登录已失效，请重新登录':typeof data.message==='string'?data.message:'暂时无法完成，请稍后重试');}
      return data;
    }catch(error){if(error.name==='AbortError'&&pageActive&&!externalSignal?.aborted)throw new Error(multipart?'提交结果尚未确认，可查看「我的投稿」或直接重试；同一份稿件不会重复提交。':'请求超时，请重试');throw error;}
    finally{clearTimeout(timer);requests.delete(controller);externalSignal?.removeEventListener('abort',abort);}
  }
  async function ensureSession(){
    if(session)return session;
    if(!sessionPromise){const pending=request('/api/public/stage-social/session').then(data=>{if(!data.csrfToken)throw new Error('互动暂未开放');return session=data;}).finally(()=>{if(sessionPromise===pending)sessionPromise=null;});sessionPromise=pending;}
    return sessionPromise;
  }
  function notice(node,message){node.querySelector('[data-post-status]').textContent=message;}
  function postMediaHtml(item,author) {
    const source=Array.isArray(item.mediaItems)&&item.mediaItems.length?item.mediaItems:item.mediaUrl?[{kind:item.mediaKind,url:item.mediaUrl}]:[];
    // Mixed albums are valid submissions. Skip only a malformed item, never its siblings.
    const entries=source.slice(0,10).filter(entry=>entry&&['photo','video','animation'].includes(entry.kind)&&safe(entry.url));
    const photos=entries.filter(entry=>entry.kind==='photo').length,videos=entries.length-photos;
    const photoCover=safe(entries.find(entry=>entry.kind==='photo')?.url);
    let photoIndex=0;
    const media=entries.map(entry=>{
      const url=safe(entry.url);
      if(entry.kind==='photo')photoIndex++;
      // Older albums have no saved thumbnail; a photo from the same post is a safe fallback.
      const posterPath=`/api/public/stage-posts/${encodeURIComponent(item.id)}/media?index=${source.indexOf(entry)}&poster=1`;
      const poster=entry.posterUrl===posterPath?safe(entry.posterUrl):photoCover;
      const body=['video','animation'].includes(entry.kind)?`<video playsinline preload="none" class="stage-media"${poster?` data-poster="${escape(poster)}"`:''} src="${escape(url)}"></video>`:`<a class="stage-photo" href="${escape(url)}" target="_blank" rel="noopener noreferrer" aria-label="查看完整图片 ${photoIndex} / ${photos}"><img class="stage-media" src="${escape(photoPreview(url))}" alt="${escape(author)}的投稿图片 ${photoIndex} / ${photos}" decoding="async"></a>`;
      const video=['video','animation'].includes(entry.kind);
      return `<div class="stage-media-item${video?' stage-media-item--video':''}">${body}${video?'<span class="stage-video-label" aria-hidden="true">视频</span><button class="stage-video-resume" type="button" data-action="resume-video">播放视频</button><button class="stage-video-collapse" type="button" data-action="collapse-video" aria-label="收起视频，返回相册" hidden>收起</button><div class="stage-video-status" role="status" hidden><span>正在加载视频…</span></div>':''}<div class="stage-media-error" role="status" hidden><span>媒体暂时无法加载</span><button type="button" data-action="retry-media">重新加载</button></div></div>`;
    }).join('');
    const description=videos?`投稿媒体，共 ${photos} 张图片、${videos} 个视频`:`投稿相册，共 ${photos} 张图片`;
    return entries.length>1?`<div class="stage-gallery${videos?' stage-gallery--mixed':''}" data-count="${entries.length}" role="group" aria-label="${description}">${media}</div>`:media;
  }
  function postHtml(item) {
    const date=label(item.publishedAt),author=item.authorName||'投稿人';
    // Accept only this post's same-origin proxy; never request a raw Telegram URL.
    const avatarPath=`/api/public/stage-posts/${encodeURIComponent(item.id)}/avatar`;
    const avatar=item.avatarUrl===avatarPath?avatarPath:'';
    const mediaHtml=postMediaHtml(item,author);
    const authorHtml=item.identity&&window.NGIdentity?window.NGIdentity.render(item.identity):`<div class="stage-avatar" aria-hidden="true"><span class="stage-avatar-fallback">${shell.icons.stage}</span>${avatar?`<img class="stage-avatar-photo" src="${escape(avatar)}" alt="" width="44" height="44" decoding="async" referrerpolicy="no-referrer">`:''}</div><h3 class="stage-author" title="${escape(author)}">${escape(author)}</h3>`;
    return `<article id="post-${escape(item.id)}" class="stage-post${mediaHtml?' stage-post--media':''}" data-post-id="${escape(item.id)}"><div class="stage-post-header">${authorHtml}</div><div class="stage-post-main">${item.content?`<p class="stage-text" id="stage-text-${escape(item.id)}">${escape(item.content)}</p><button class="stage-text-toggle" data-action="expand" aria-expanded="false" aria-controls="stage-text-${escape(item.id)}" hidden>展开全文</button>`:''}${mediaHtml}<div class="stage-meta">${date?`<time datetime="${escape(new Date(item.publishedAt).toISOString())}">${escape(date)}</time>`:''}<div class="stage-actions"><button data-action="like" aria-pressed="false" disabled>${aiIcon('like')}<span>点赞</span></button><button data-action="comment" aria-expanded="false" disabled>${aiIcon('comment')}<span>评论</span></button></div></div><div class="stage-social" aria-busy="true"><p class="stage-social-note">正在获取互动</p></div><form class="stage-comment-form" hidden><p class="stage-replying" data-replying hidden></p><label for="stage-comment-${escape(item.id)}">发表评论 <small>审核后展示 · 禁止广告引流</small></label><textarea id="stage-comment-${escape(item.id)}" maxlength="500" rows="3" placeholder="友善交流，不发布链接、联系方式或推广内容" required></textarea><div class="stage-form-actions"><small data-counter>0 / 500</small><button type="button" data-action="cancel-comment">取消</button><button type="submit">提交审核</button></div></form><p class="stage-post-status" data-post-status role="status"></p></div></article>`;
  }
  const commentName=comment=>comment?.identity?.nickname||comment?.displayName||'会员';
  function commentThreadsHtml(comments,contexts) {
    const ordered=(Array.isArray(comments)?comments:[]).filter(comment=>comment&&/^[a-f0-9-]{36}$/.test(String(comment.id||'')));
    const byId=new Map([...(Array.isArray(contexts)?contexts:[]),...ordered].filter(Boolean).map(comment=>[String(comment.id),comment]));
    const included=new Set(ordered.map(comment=>String(comment.id)));
    for(let changed=true;changed;){changed=false;for(const id of [...included]){const parentId=String(byId.get(id)?.parentId||'');if(parentId&&byId.has(parentId)&&!included.has(parentId)){included.add(parentId);changed=true;}}}
    const rootOf=comment=>{let current=comment;const seen=new Set();while(current?.parentId&&included.has(String(current.parentId))&&!seen.has(String(current.id))){seen.add(String(current.id));current=byId.get(String(current.parentId));}return current;};
    const roots=[],rootIds=new Set();
    for(const comment of ordered){const rootComment=rootOf(comment);if(rootComment&&!rootIds.has(String(rootComment.id))){rootIds.add(String(rootComment.id));roots.push(rootComment);}}
    const children=new Map();
    for(const id of included){const comment=byId.get(id),parentId=String(comment?.parentId||'');if(!comment||!parentId||!included.has(parentId))continue;const list=children.get(parentId)||[];list.push(comment);children.set(parentId,list);}
    for(const list of children.values())list.sort((left,right)=>new Date(left.createdAt||0)-new Date(right.createdAt||0)||String(left.id).localeCompare(String(right.id)));
    const renderComment=(comment,trail=new Set())=>{
      const id=String(comment.id),name=commentName(comment);if(trail.has(id))return '';
      const nextTrail=new Set(trail);nextTrail.add(id);
      const parent=comment.parentId?byId.get(String(comment.parentId)):null;
      const identity=comment.identity&&window.NGIdentity?window.NGIdentity.render(comment.identity,{className:'stage-comment-identity'}):`<strong>${escape(name)}</strong>`;
      const replies=(children.get(id)||[]).map(reply=>renderComment(reply,nextTrail)).join('');
      return `<div class="stage-comment${parent?' stage-comment--reply':''}" id="comment-${escape(id)}" data-comment-id="${escape(id)}" data-comment-name="${escape(name)}"><div class="stage-comment-head">${identity}<button type="button" class="stage-comment-reply" data-action="reply-comment" aria-label="回复 ${escape(name)}">回复</button></div><p class="stage-comment-content">${escape(comment.content)}</p>${replies?`<div class="stage-comment-replies" aria-label="对 ${escape(name)} 的回复">${replies}</div>`:''}</div>`;
    };
    return roots.map(comment=>renderComment(comment)).join('');
  }
  function renderSocial(node,data,append=false,countsOnly=false) {
    const state=states.get(node.dataset.postId)||{};
    state.syncSignature=JSON.stringify(data);
    if(!countsOnly){
      const list=append?[...(state.comments||[]),...(data.comments||[])]:data.comments||[];
      const contexts=append?[...(state.commentContexts||[]),...(data.commentContexts||[])]:data.commentContexts||[];
      state.comments=[...new Map(list.map(c=>[c.id,c])).values()];state.commentContexts=[...new Map(contexts.map(c=>[c.id,c])).values()];state.cursor=data.nextCursor;state.expanded=append;
    }
    state.data=data;state.liked=Boolean(data.liked);states.set(node.dataset.postId,state);
    const like=node.querySelector('[data-action="like"]'),comment=node.querySelector('[data-action="comment"]');
    like.innerHTML=`${aiIcon('like')}<span>${data.liked?'已赞':'点赞'}${data.likeCount?' '+Number(data.likeCount):''}</span>`;like.setAttribute('aria-pressed',String(Boolean(data.liked)));like.disabled=!session;
    comment.innerHTML=`${aiIcon('comment')}<span>评论${data.commentCount?' '+Number(data.commentCount):''}</span>`;comment.disabled=!session;
    const social=node.querySelector('.stage-social');social.removeAttribute('aria-busy');
    const comments=state.expanded?state.comments:state.comments.slice(0,5);
    const more=state.expanded?Boolean(state.cursor):state.comments.length>5||Boolean(state.cursor);
    social.innerHTML=`${data.likeCount?`<p class="stage-likes">${aiIcon('like')}<span>${Number(data.likeCount)} 人赞过</span></p>`:''}${commentThreadsHtml(comments,state.commentContexts)}${more?`<button class="stage-comments-more" data-action="more-comments" aria-expanded="${Boolean(state.expanded)}">${state.expanded?'查看更多评论':`查看全部评论（${Number(data.commentCount)||0}）`}</button>`:''}${state.expanded?'<button class="stage-comments-more" data-action="collapse-comments" aria-expanded="true">收起评论</button>':''}${(data.ownComments||[]).map(c=>`<p class="stage-own-status">你的评论${c.status==='PENDING'?'待审核':'未通过审核'}</p>`).join('')}`;
    social.hidden=!social.textContent.trim();
  }
  function ensureSubmissionDialog(){
    if(submissionDialog)return submissionDialog;
    submissionDialog=document.createElement('dialog');submissionDialog.className='stage-submission-dialog';submissionDialog.setAttribute('aria-labelledby','stageSubmissionTitle');
    submissionDialog.innerHTML='<form method="dialog" class="stage-submission-form"><header class="stage-submission-head"><div><h2 id="stageSubmissionTitle">发布动态</h2><p>提交后会先由机器人审核，通过后展示在全站大舞台。</p></div><button type="button" class="stage-submission-close ng-ai-close" data-submission-close aria-label="关闭投稿窗口"></button></header><div class="stage-submission-body"><section class="stage-submission-identity" data-submission-identity aria-label="当前投稿身份"></section><input name="authorName" type="hidden" /><label class="stage-submission-anonymous"><input type="checkbox" name="anonymous" />匿名投稿</label><label>投稿内容 <span>可选，纯文字至少 20 个字；图文投稿可留空</span><textarea name="content" maxlength="3000" rows="7" placeholder="分享值得推荐的内容，禁止广告、联系方式、引流和刷屏。"></textarea><small data-submission-counter>0 / 3000</small></label><label>图片或视频 <span>最多 10 个文件，支持图文、图加视频；单个 25MB，总计 50MB</span><input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime" multiple /></label><label>视频封面 <span>可选，仅用于视频；不上传时会优先使用同一投稿中的第一张图片</span><input name="cover" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" /></label><p class="stage-submission-files" data-submission-files>未选择媒体文件</p><p class="stage-submission-note">支持纯文字、图文、图加视频、纯视频。媒体会随投稿一起进入机器人审核，审核通过后展示在全站大舞台。</p><p class="stage-submission-status" data-submission-status role="status" aria-live="polite"></p></div><footer class="stage-submission-foot"><button type="button" class="stage-submission-secondary" data-submission-close>取消</button><button type="submit" class="stage-submission-primary">提交审核</button></footer></form>';
    document.body.appendChild(submissionDialog);
    const form=submissionDialog.querySelector('form'),textarea=form.querySelector('textarea'),status=form.querySelector('[data-submission-status]');
    const close=()=>{if(form.dataset.busy==='1'){status.textContent='正在上传并审核，请等待结果，不要关闭窗口。';return;}if(submissionDialog.open)submissionDialog.close();};
    submissionDialog.querySelectorAll('[data-submission-close]').forEach(button=>button.addEventListener('click',close));
    const myPosts = document.createElement('div');myPosts.className='stage-my-posts';myPosts.id='stage-my-posts';myPosts.hidden=true;
    const myPostsBtn = document.createElement('button');myPostsBtn.type='button';myPostsBtn.className='stage-my-posts-toggle';myPostsBtn.textContent='查看我的投稿';
    myPostsBtn.setAttribute('aria-controls',myPosts.id);myPostsBtn.setAttribute('aria-expanded','false');
    myPostsBtn.addEventListener('click',()=>{myPosts.hidden=!myPosts.hidden;myPostsBtn.setAttribute('aria-expanded',String(!myPosts.hidden));if(!myPosts.hidden)loadMyPosts();});
    form.querySelector('.stage-submission-body').append(myPostsBtn,myPosts);
    submissionDialog.addEventListener('click',event=>{if(event.target===submissionDialog)close();});
    submissionDialog.addEventListener('cancel',event=>{if(form.dataset.busy==='1'){event.preventDefault();close();}});
    const mediaInput=form.elements.media,coverInput=form.elements.cover,filesNote=form.querySelector('[data-submission-files]');
    const previews=document.createElement('div');previews.className='stage-submission-previews';previews.setAttribute('aria-label','已选择的媒体');filesNote.after(previews);
    textarea.addEventListener('input',()=>{submissionRequestId='';form.querySelector('[data-submission-counter]').textContent=textarea.value.length+' / 3000';});
    form.elements.anonymous.addEventListener('change',()=>{submissionRequestId='';});
    mediaInput.addEventListener('change',()=>{
      for(const file of mediaInput.files)if(!submissionFiles.some(item=>item.name===file.name&&item.size===file.size&&item.lastModified===file.lastModified&&item.type===file.type))submissionFiles.push(file);
      mediaInput.value='';submissionRequestId='';renderSubmissionFiles();
    });
    coverInput.addEventListener('change',()=>{submissionCover=coverInput.files[0]||null;coverInput.value='';submissionRequestId='';renderSubmissionFiles();});
    previews.addEventListener('click',event=>{const button=event.target.closest('[data-remove-media]');if(!button||form.dataset.busy==='1')return;if(button.dataset.removeMedia==='cover')submissionCover=null;else submissionFiles.splice(Number(button.dataset.removeMedia),1);submissionRequestId='';renderSubmissionFiles();});
    form.querySelector('.stage-submission-note').textContent='关闭窗口后，本页草稿会保留；切换账号或刷新页面会清除。点击文件选择可继续添加，支持逐个移除。审核通过后展示在全站大舞台。';
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(form.dataset.busy==='1')return;
      const content=textarea.value.replace(/\r\n?/g,'\n').trim(),files=[...submissionFiles],cover=submissionCover;
      if(!content&&!files.length){status.textContent='请填写投稿内容或选择图片、视频';return;}
      if(content.length>3000||content.includes('\0')){status.textContent='投稿内容最多 3000 个字符，不能包含空字符';return;}
      if(!files.length&&Array.from(content).length<20){status.textContent='纯文字投稿文案至少需要 20 个字';textarea.focus();return;}
      const validation=submissionFileError();if(validation){status.textContent=validation;return;}
      // 大舞台登录才能发帖：未登录先打开会员登录弹窗，登录成功后继续提交。
      const memberToken=window.NGMember?.getToken?.()||'';
      if(!memberToken){status.textContent='请先登录会员账号后再投稿';window.NGMember?.openAuth?.();return;}
      if(submissionOwner!==submissionIdentity()){resetSubmission();status.textContent='账号已切换，请重新填写投稿';return;}
      const epoch=submissionEpoch,owner=submissionOwner;submissionAbort=new AbortController();
      const current=()=>epoch===submissionEpoch&&owner===submissionIdentity();
      submissionRequestId||=crypto.randomUUID();
      form.dataset.busy='1';form.setAttribute('aria-busy','true');status.textContent='正在上传并审核，请保持页面打开…';form.querySelectorAll('input,textarea,button').forEach(input=>input.disabled=true);
      form.querySelector('[type="submit"]').textContent='正在提交…';
      try{
        await ensureSession();if(!current())return;
        const body=new FormData();body.append('requestId',submissionRequestId);body.append('authorName',form.elements.authorName.value.trim());body.append('anonymous',String(form.elements.anonymous.checked));body.append('content',content);files.forEach(file=>body.append('media',file,file.name));if(cover)body.append('cover',cover,cover.name);
        const headers={Authorization:'Bearer '+memberToken};
        const result=await request('/api/public/stage-posts/submissions',body,submissionAbort.signal,headers);
        if(!current())return;
        resetSubmission();status.textContent=result.message||'投稿已提交，等待审核。';if(window.NGToast)window.NGToast(status.textContent,'success');
        myPosts.hidden=false;myPostsBtn.setAttribute('aria-expanded','true');loadMyPosts();load();
      }catch(error){if(current())status.textContent=error?.message||'提交结果尚未确认，可查看「我的投稿」或重试，同一份稿件不会重复提交。';}
      finally{if(current()){submissionAbort=null;form.dataset.busy='0';form.removeAttribute('aria-busy');form.querySelectorAll('input,textarea,button').forEach(input=>input.disabled=false);form.querySelector('[type="submit"]').textContent='提交审核';}}
    });
    return submissionDialog;
  }
  function submissionIdentity(){return window.NGMember?.getToken?.()?(window.NGMember?.getProfile?.()?.id||window.NGMember.getToken()):'';}
  function submissionFileError(){
    const files=submissionFiles,all=[...files,...(submissionCover?[submissionCover]:[])],videos=files.filter(file=>/^video\//.test(file.type)).length;
    if(files.length>10||videos>1)return '每条投稿最多 10 个媒体、1 个视频，请移除多余文件';
    if(all.some(file=>!file.size||file.size>25*1024*1024))return '每个媒体和封面须大于 0 且不超过 25MB';
    if(all.some(file=>!/^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|quicktime))$/.test(file.type)))return '请选择 JPG、PNG、WebP、GIF、AVIF 图片或 MP4、WebM、MOV 视频';
    if(all.reduce((sum,file)=>sum+file.size,0)>50*1024*1024)return '媒体与封面总大小不能超过 50MB';
    if(submissionCover&&(!videos||!/^image\//.test(submissionCover.type)))return '封面必须是图片，且只能用于视频投稿';
    return '';
  }
  function renderSubmissionFiles(){
    submissionPreviews.forEach(url=>URL.revokeObjectURL(url));submissionPreviews=[];
    if(!submissionDialog)return;
    const all=[...submissionFiles,...(submissionCover?[submissionCover]:[])],error=submissionFileError(),note=submissionDialog.querySelector('[data-submission-files]');
    note.textContent=error||(all.length?`${submissionFiles.length} 个媒体文件 · ${(all.reduce((sum,file)=>sum+file.size,0)/1024/1024).toFixed(1)}MB${submissionCover?' · 已选择封面':''}`:'未选择媒体文件');note.classList.toggle('is-warning',Boolean(error));
    submissionDialog.querySelector('.stage-submission-previews').innerHTML=all.map((file,index)=>{
      const isCover=index===submissionFiles.length;let preview='<span aria-hidden="true">视频</span>';
      if(/^image\//.test(file.type)&&file.size>0&&file.size<=25*1024*1024){const url=URL.createObjectURL(file);submissionPreviews.push(url);preview=`<img src="${escape(url)}" alt="${isCover?'视频封面':'图片预览'}" />`;}
      return `<div class="stage-submission-file">${preview}<span>${isCover?'封面：':''}${escape(file.name)}<small>${(file.size/1024/1024).toFixed(1)}MB</small></span><button type="button" data-remove-media="${isCover?'cover':index}" aria-label="移除${escape(file.name)}">移除</button></div>`;
    }).join('');
  }
  function resetSubmission(){
    submissionEpoch++;submissionAbort?.abort();submissionAbort=null;submissionRequestId='';submissionFiles=[];submissionCover=null;
    if(submissionDialog){const form=submissionDialog.querySelector('form');form.reset();form.dataset.busy='0';form.removeAttribute('aria-busy');form.querySelectorAll('input,textarea,button').forEach(input=>input.disabled=false);form.querySelector('[type="submit"]').textContent='提交审核';form.querySelector('[data-submission-counter]').textContent='0 / 3000';form.querySelector('[data-submission-status]').textContent='';renderSubmissionFiles();}
  }
  async function loadMyPosts(){
    const box=document.getElementById('stage-my-posts');if(!box)return;
    myPostsAbort?.abort();const epoch=++myPostsEpoch,owner=submissionIdentity();myPostsAbort=new AbortController();
    const token=window.NGMember?.getToken?.();if(!token){box.innerHTML='<p class="stage-my-posts-empty">登录后可查看自己的投稿审核状态</p>';return;}
    box.innerHTML='<p class="stage-my-posts-empty" role="status">正在加载投稿记录…</p>';
    try{
      const posts=await request('/api/member/stage-posts/mine',undefined,myPostsAbort.signal,{Authorization:'Bearer '+token});
      if(epoch!==myPostsEpoch||owner!==submissionIdentity())return;
      if(!Array.isArray(posts))throw new Error('投稿记录格式异常');
      if(!posts.length){box.innerHTML='<p class="stage-my-posts-empty">暂无投稿记录</p>';return;}
      box.innerHTML=posts.map(post=>'<div class="stage-my-post"><span class="stage-my-post-status st-'+escape(String(post.status||'').toLowerCase())+'">'+escape(post.statusLabel)+'</span><span class="stage-my-post-body">'+escape(post.content||'（媒体投稿）')+'</span><span class="stage-my-post-meta">'+escape(new Date(post.createdAt).toLocaleString('zh-CN',{hour12:false}))+(post.likeCount?' · 点赞 '+Number(post.likeCount):'')+(post.commentCount?' · 评论 '+Number(post.commentCount):'')+'</span></div>').join('');
    }catch(error){if(epoch===myPostsEpoch&&owner===submissionIdentity())box.innerHTML='<p class="stage-my-posts-empty">'+escape(error?.message||'投稿状态加载失败，请再次点击查看')+'</p>';}
  }
  function openSubmission(){const dialog=ensureSubmissionDialog();const form=dialog.querySelector('form'),profile=window.NGMember?.getProfile?.(),owner=submissionIdentity();if(submissionOwner!==owner){resetSubmission();submissionOwner=owner;}form.elements.authorName.value=profile?.nickname||'';const identityBox=form.querySelector('[data-submission-identity]');identityBox.innerHTML=profile?.identity&&window.NGIdentity?window.NGIdentity.render(profile.identity,{link:false}):`<strong>${escape(profile?.nickname||'登录后同步会员身份')}</strong><span>投稿将使用账号当前头像、头像框和昵称</span>`;if(!dialog.open)dialog.showModal();if(form.dataset.busy!=='1')form.elements.content.focus();}
  async function beginSubmission(kind,siteCode=''){
    if(submissionGatePending)return;
    submissionGatePending=true;
    const setBusy=busy=>root.querySelectorAll('.stage-intro-actions button').forEach(button=>{if(busy){button.setAttribute('aria-disabled','true');button.setAttribute('aria-busy','true');}else{button.removeAttribute('aria-disabled');button.removeAttribute('aria-busy');}});
    setBusy(true);
    try{
      const member=window.NGMember;
      if(typeof member?.getToken!=='function'||typeof member?.requireLogin!=='function')throw new Error('登录功能暂不可用，请稍后重试');
      if(!member.getToken())await member.requireLogin();
      if(!member.getToken())return;
      if(kind==='web'){openSubmission();return;}
      const link=await request(`/api/public/stage-posts/submission-bot-link?site=${encodeURIComponent(String(siteCode||''))}`);
      const target=safe(link?.submissionUrl),parsed=target?new URL(target):null,start=parsed?.searchParams.get('start')||'',queryKeys=parsed?[...parsed.searchParams.keys()]:[];
      if(!parsed||parsed.protocol!=='https:'||parsed.hostname!=='t.me'||parsed.username||parsed.password||parsed.hash||!/^\/[A-Za-z0-9_]{5,32}$/.test(parsed.pathname)||queryKeys.length!==1||queryKeys[0]!=='start'||!/^stage_[a-z0-9-]{1,60}_[A-Za-z0-9_-]{32}$/.test(start))throw new Error('投稿机器人链接暂不可用，请稍后重试');
      window.location.assign(target);
    }catch(error){
      if(error?.message==='请先登录')return;
      const message=error?.message||'投稿入口暂不可用，请稍后重试';
      if(window.NGToast)window.NGToast(message,'error');else window.alert(message);
    }finally{submissionGatePending=false;setBusy(false);}
  }
  function refresh(node,append=false,quiet=false) {
    if(!node||!pageActive)return Promise.resolve();
    if(socialRequests.has(node))return socialRequests.get(node);
    const id=node.dataset.postId,more=append?states.get(id)?.cursor:null;
    const pending=(async()=>{
      const social=node.querySelector('.stage-social');if(!quiet)social.setAttribute('aria-busy','true');
      try{await ensureSession().catch(()=>{});const data=await request(`/api/public/stage-posts/${encodeURIComponent(id)}/social?view=latest${more?'&cursor='+encodeURIComponent(more):''}`);if(!pageActive||!node.isConnected)return;if(quiet&&states.get(id)?.syncSignature===JSON.stringify(data))return;renderSocial(node,data,append);if(!quiet){notice(node,'');if(!session){social.hidden=false;social.insertAdjacentHTML('beforeend','<button data-action="retry-social">重新加载互动</button>');notice(node,'互动暂不可用，可以重新加载互动。');}}}
      catch(error){if(!pageActive||error.name==='AbortError'||!node.isConnected||quiet)return;social.removeAttribute('aria-busy');social.hidden=false;if(!append)social.innerHTML='<p class="stage-social-note">互动暂未加载</p><button data-action="retry-social">重新加载互动</button>';notice(node,error.message);}
      finally{if(!quiet)social.querySelector('[data-action="retry-social"]')?.classList.add('stage-comments-more');if(socialRequests.get(node)===pending)socialRequests.delete(node);}
    })();socialRequests.set(node,pending);return pending;
  }
  function syncVisibleComments(force=false){
    if(!pageActive||document.hidden)return;
    if(!force&&Date.now()-lastSocialSyncAt<15000)return;
    lastSocialSyncAt=Date.now();
    const height=window.innerHeight||document.documentElement.clientHeight||0;
    const visible=[...root.querySelectorAll('.stage-post')].filter(node=>{const rect=node.getBoundingClientRect(),state=states.get(node.dataset.postId);return !state?.expanded&&rect.bottom>-160&&rect.top<height+160;}).slice(0,3);
    visible.forEach(node=>void refresh(node,false,true));
  }
  function retryMedia(media,manual=false) {
    const state=mediaStates.get(media);if(!state||!media.isConnected)return;
    clearTimeout(state.timer);if(manual)state.attempt=0;
    state.failed=true;state.error.hidden=false;state.error.querySelector('span').textContent='正在重新加载媒体…';state.error.querySelector('button').disabled=true;
    const url=new URL(state.src,location.origin);url.searchParams.set('_ng_media_retry',Date.now()+'-'+(++state.serial));
    if(media.tagName==='IMG')media.loading='eager';
    else{state.resumeTime=media.currentTime||state.resumeTime||0;state.released=false;state.resume.hidden=true;media.controls=true;}
    media.src=url.href;
    if(media.tagName==='VIDEO'){media.preload='metadata';media.load();if(state.wantPlay)media.play().catch(()=>{state.wantPlay=false;});}
  }
  function releaseVideo(media,restore=true) {
    const state=mediaStates.get(media);if(!state)return;
    state.resumeTime=media.currentTime||state.resumeTime||0;state.wantPlay=false;state.released=true;
    clearTimeout(state.timer);clearTimeout(state.waitTimer);if(state.status)state.status.hidden=true;
    media.pause();media.removeAttribute('src');media.load();media.preload='none';media.controls=false;
    const tile=media.closest('.stage-media-item');tile.classList.remove('is-expanded');tile.querySelector('[data-action="collapse-video"]').hidden=true;
    // WebKit may reload a previously played source despite preload=none.
    // Keep it detached until a real play gesture, including page-cache return.
    state.resume.hidden=!restore;state.resume.textContent=state.resumeTime>0?'继续播放':'播放视频';
  }
  function expandVideo(media) {
    const tile=media.closest('.stage-media-item');tile.classList.add('is-expanded');
    tile.querySelector('[data-action="collapse-video"]').hidden=false;media.controls=true;
  }
  function bindMedia(media) {
    if(mediaStates.has(media))return;
    const state={src:media.getAttribute('src'),error:media.closest('.stage-media-item').querySelector('.stage-media-error'),status:media.closest('.stage-media-item').querySelector('.stage-video-status'),resume:media.closest('.stage-media-item').querySelector('.stage-video-resume'),attempt:0,serial:0,timer:null,waitTimer:null,failed:false,released:false,wantPlay:false,resumeTime:0};mediaStates.set(media,state);
    const ready=()=>{clearTimeout(state.timer);state.failed=false;(media.closest('a')||media).hidden=false;state.error.hidden=true;state.error.querySelector('button').disabled=false;};
    const failed=()=>{
      if(!media.isConnected||!pageActive||state.released)return;clearTimeout(state.timer);clearTimeout(state.waitTimer);if(state.status)state.status.hidden=true;if(state.resume)state.resume.hidden=true;state.failed=true;(media.closest('a')||media).hidden=true;state.error.hidden=false;
      if(state.attempt<2){state.attempt++;state.error.querySelector('span').textContent='媒体加载失败，正在重试…';state.error.querySelector('button').disabled=true;state.timer=setTimeout(()=>retryMedia(media),800*state.attempt);}
      else{state.error.querySelector('span').textContent='媒体暂时无法加载，请重试。';state.error.querySelector('button').disabled=false;}
    };
    media.addEventListener('error',failed);media.addEventListener(media.tagName==='IMG'?'load':'loadedmetadata',ready);
    if(media.tagName==='IMG'&&media.complete){if(media.naturalWidth)ready();else failed();}
    if(media.tagName==='VIDEO'){
      if(media.dataset.poster){if(posterObserver)posterObserver.observe(media);else media.poster=media.dataset.poster;}
      const buffering=()=>{
        if(!state.wantPlay||state.released||!pageActive)return;
        state.status.hidden=false;state.status.querySelector('span').textContent='正在加载视频…';
        clearTimeout(state.waitTimer);state.waitTimer=setTimeout(()=>{if(!state.wantPlay||state.released)return;state.status.querySelector('span').textContent='网络较慢，正在缓冲…';state.error.hidden=false;state.error.querySelector('span').textContent='可以等待缓冲，或重新加载';state.error.querySelector('button').disabled=false;},12000);
      };
      media.addEventListener('play',()=>{state.wantPlay=true;state.released=false;state.resume.hidden=true;expandVideo(media);root.querySelectorAll('video').forEach(other=>{if(other!==media&&other.getAttribute('src')&&(other.readyState>0||other.networkState===2||mediaStates.get(other)?.wantPlay))releaseVideo(other);});if(media.readyState<3)buffering();});
      media.addEventListener('loadedmetadata',()=>{if(media.videoWidth>0&&media.videoHeight>0)media.style.setProperty('--stage-video-ratio',`${media.videoWidth}/${media.videoHeight}`);if(state.resumeTime>0&&Number.isFinite(media.duration)){media.currentTime=Math.min(state.resumeTime,Math.max(0,media.duration-.1));state.resumeTime=0;}});
      media.addEventListener('waiting',buffering);media.addEventListener('seeking',buffering);
      media.addEventListener('playing',()=>{clearTimeout(state.waitTimer);state.status.hidden=true;state.attempt=0;ready();});
      media.addEventListener('pause',()=>{state.wantPlay=false;clearTimeout(state.waitTimer);state.status.hidden=true;});
      media.addEventListener('ended',()=>{state.wantPlay=false;state.resumeTime=0;});
    }
  }
  function bindPosts() {
    root.querySelectorAll('.stage-avatar-photo').forEach(photo=>{
      if(bound.has(photo))return;bound.add(photo);
      const update=()=>{
        const avatar=photo.closest('.stage-avatar');if(!avatar)return;
        const ready=photo.complete&&photo.naturalWidth>0;avatar.classList.toggle('has-photo',ready);
        // A 204 response means this author has no public profile photo. Keep
        // the themed fallback, not a failed image layered over it.
        if(photo.complete&&!photo.naturalWidth)photo.remove();
      };
      photo.addEventListener('load',update);photo.addEventListener('error',update);update();
    });
    root.querySelectorAll('.stage-text').forEach(text=>{
      if(bound.has(text))return;bound.add(text);
      const update=()=>{const style=getComputedStyle(text),lines=parseFloat(style.getPropertyValue('--stage-preview-lines'))||6;text.nextElementSibling.hidden=text.scrollHeight<=parseFloat(style.lineHeight)*lines+1;};
      const observer=new ResizeObserver(update);textObservers.set(text,observer);observer.observe(text);requestAnimationFrame(update);
    });
    root.querySelectorAll('.stage-media').forEach(bindMedia);
    root.querySelectorAll('.stage-post:has(.stage-social[aria-busy="true"])').forEach(node=>{
      if(socialObserver)socialObserver.observe(node);
      else{const rect=node.getBoundingClientRect(),height=window.innerHeight||document.documentElement.clientHeight||0;if(rect.bottom>-160&&rect.top<height+160)void refresh(node);}
    });
  }
  async function load(append=false) {
    if(loading||!pageActive)return;loading=true;const epoch=++viewEpoch;
    const more=root.querySelector('[data-more-posts]');if(more)more.disabled=true;
    if(!append){posterObserver?.disconnect();root.querySelectorAll('video').forEach(video=>releaseVideo(video,false));textObservers.forEach(observer=>observer.disconnect());textObservers.clear();mediaStates.forEach(state=>{clearTimeout(state.timer);clearTimeout(state.waitTimer);});mediaStates.clear();root.setAttribute('aria-busy','true');root.innerHTML=loadingMarkup;known.clear();states.clear();}
    try {
      site=await shell.getSite();
      if(!pageActive||epoch!==viewEpoch)return;
      const data=await request(`/api/public/stage-posts?site=${encodeURIComponent(site.id||'')}&limit=12${append&&cursor?'&cursor='+encodeURIComponent(cursor):''}`);
      if(!pageActive||epoch!==viewEpoch)return;
      if(!Array.isArray(data.items))throw new Error('动态数据格式异常，请重试');
      if(!append){
        const webButton=data.webSubmissionEnabled?'<button type="button" data-action="open-submission" data-requires-login="true" aria-label="登录后发起网站投稿" title="登录后发起网站投稿">网站投稿</button>':'';
        const botButton=data.botSubmissionEnabled?`<button type="button" data-action="open-bot-submission" data-submission-site="${escape(site.id||'')}" data-requires-login="true" aria-label="登录后发起机器人投稿" title="登录后发起机器人投稿">机器人投稿</button>`:'';
        const submissionButtons=webButton+botButton;
        root.innerHTML=`<div class="stage-intro"><div><p>投稿与评论审核后展示 · 禁止广告与刷屏</p></div><div class="stage-intro-actions">${submissionButtons}</div></div><div class="stage-feed"></div><button data-more-posts hidden>查看更多动态</button>`;
      }
      const items=(Array.isArray(data.items)?data.items:[]).filter(item=>item&&/^[a-zA-Z0-9_-]{10,40}$/.test(item.id)&&!known.has(item.id));
      for(const item of items){known.add(item.id);root.querySelector('.stage-feed').insertAdjacentHTML('beforeend',postHtml(item));}
      cursor=data.nextCursor||null;
      const button=root.querySelector('[data-more-posts]');button.hidden=!cursor;button.disabled=false;button.textContent='查看更多动态';
      if(!known.size)root.querySelector('.stage-feed').innerHTML='<p class="stage-empty">还没有动态，期待你的第一份分享。</p>';
      bindPosts();
    }catch(error){if(!pageActive||epoch!==viewEpoch||error.name==='AbortError')return;if(append){const button=root.querySelector('[data-more-posts]');button.disabled=false;button.textContent='加载失败，点击重试';}else root.innerHTML=`<div class="stage-empty"><p>${escape(error.message)}</p><button data-retry>重新加载</button></div>`;}
    finally{if(epoch===viewEpoch){loading=false;root.removeAttribute('aria-busy');}}
  }
  root.addEventListener('click',async event=>{
    const photo=event.target.closest('.stage-photo');
    if(photo&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){if(openPhotos(photo))event.preventDefault();return;}
    const button=event.target.closest('button');if(!button||button.disabled)return;
    if(button.hasAttribute('data-retry'))return load();if(button.hasAttribute('data-more-posts'))return load(true);
    if(button.dataset.action==='open-submission')return beginSubmission('web');
    if(button.dataset.action==='open-bot-submission')return beginSubmission('bot',button.dataset.submissionSite);
    const node=button.closest('[data-post-id]');if(!node)return;const action=button.dataset.action,id=node.dataset.postId;
    if(action==='resume-video'){const media=button.closest('.stage-media-item').querySelector('video'),state=mediaStates.get(media);state.released=false;state.wantPlay=true;media.hidden=false;expandVideo(media);button.hidden=true;media.preload='metadata';media.src=state.src;media.play().catch(()=>{state.wantPlay=false;if(!state.failed)button.hidden=false;});return;}
    if(action==='collapse-video'){const tile=button.closest('.stage-media-item'),media=tile.querySelector('video');releaseVideo(media);mediaStates.get(media).resume.focus({preventScroll:true});tile.scrollIntoView({block:'nearest',behavior:'instant'});return;}
    if(action==='retry-media')return retryMedia(button.closest('.stage-media-item').querySelector('.stage-media'),true);
    if(action==='expand'){const text=node.querySelector('.stage-text'),expanded=button.getAttribute('aria-expanded')!=='true';text.classList.toggle('is-expanded',expanded);button.textContent=expanded?'收起全文':'展开全文';button.setAttribute('aria-expanded',String(expanded));return;}
    if(action==='cancel-reply'){const form=node.querySelector('form'),replying=form.querySelector('[data-replying]');delete form.dataset.parentId;replying.replaceChildren();replying.hidden=true;form.querySelector('textarea').focus();return;}
    if(action==='comment'||action==='cancel-comment'){const form=node.querySelector('form'),open=action==='comment'&&form.hidden;form.hidden=!open;if(!open){const replying=form.querySelector('[data-replying]');delete form.dataset.parentId;replying.replaceChildren();replying.hidden=true;}node.querySelector('[data-action="comment"]').setAttribute('aria-expanded',String(open));if(open)form.querySelector('textarea').focus();return;}
    if(action==='reply-comment'){const form=node.querySelector('form'),commentNode=button.closest('[data-comment-id]'),name=commentNode.dataset.commentName||'该用户',replying=form.querySelector('[data-replying]');form.dataset.parentId=commentNode.dataset.commentId;replying.innerHTML=`<span class="stage-replying-text"><strong>回复 ${escape(name)}</strong></span><button type="button" data-action="cancel-reply" aria-label="取消回复 ${escape(name)}">取消回复</button>`;replying.hidden=false;form.hidden=false;node.querySelector('[data-action="comment"]').setAttribute('aria-expanded','true');form.querySelector('textarea').focus();return;}
    if(action==='collapse-comments'){const state=states.get(id);state.expanded=false;renderSocial(node,state.data,false,true);return;}
    if(action==='more-comments'){const state=states.get(id);if(!state.expanded&&state.comments.length>5){state.expanded=true;renderSocial(node,state.data,false,true);return;}}
    button.disabled=true;
    try {
      if(action==='more-comments'||action==='retry-social'){await refresh(node,action==='more-comments');return;}
      if(action==='like'){await ensureSession();const data=await request(`/api/public/stage-posts/${id}/like`,{liked:!states.get(id)?.liked});if(pageActive&&node.isConnected)renderSocial(node,data,false,true);notice(node,'');}
    }catch(error){if(pageActive&&error.name!=='AbortError')notice(node,error.message);}
    finally{button.disabled=false;}
  });
  root.addEventListener('input',event=>{if(event.target.matches('textarea')){const form=event.target.closest('form');form.querySelector('[data-counter]').textContent=event.target.value.length+' / 500';delete form.dataset.requestId;}});
  root.addEventListener('submit',async event=>{
    if(!event.target.matches('.stage-comment-form'))return;event.preventDefault();const form=event.target,node=form.closest('article'),button=form.querySelector('[type="submit"]');if(button.disabled)return;
    if(window.NGMember&&!window.NGMember.getToken()){notice(node,'请先登录会员账号后再评论。');window.NGMember.openAuth();return;}
    const content=form.querySelector('textarea').value.trim();if(!content)return;
    const requestId=form.dataset.requestId||(form.dataset.requestId=crypto.randomUUID());button.disabled=true;form.querySelector('textarea').disabled=true;
    try{await ensureSession();const result=await request(`/api/public/stage-posts/${node.dataset.postId}/comments`,{content,requestId,parentId:form.dataset.parentId||''});form.reset();delete form.dataset.requestId;delete form.dataset.parentId;const replying=form.querySelector('[data-replying]');replying.replaceChildren();replying.hidden=true;form.hidden=true;node.querySelector('[data-action="comment"]').setAttribute('aria-expanded','false');notice(node,result.status==='APPROVED'?'AI 审核通过，评论已发布。':'评论已提交，将由人工复核。');await refresh(node);}
    catch(error){if(pageActive&&error.name!=='AbortError')notice(node,error.message);}finally{button.disabled=false;form.querySelector('textarea').disabled=false;}
  });
  const memberChanged=()=>{session=null;sessionPromise=null;if(submissionOwner!==submissionIdentity()){resetSubmission();submissionOwner='';myPostsEpoch++;myPostsAbort?.abort();if(submissionDialog){submissionDialog.querySelector('#stage-my-posts').replaceChildren();if(submissionDialog.open)submissionDialog.close();}}syncVisibleComments(true);};
  window.addEventListener('ng-member-change',memberChanged);
  window.addEventListener('storage',event=>{if(event.key==='ng_member_token'||event.key==='ng_member_profile')memberChanged();});
  window.addEventListener('beforeunload',event=>{if(submissionDialog&&(submissionDialog.querySelector('form').dataset.busy==='1'||submissionDialog.querySelector('textarea').value.trim()||submissionFiles.length||submissionCover)){event.preventDefault();event.returnValue='';}});
  window.addEventListener('pagehide',()=>{pageActive=false;posterObserver?.disconnect();socialObserver?.disconnect();resumeLoad=loading;loading=false;viewEpoch++;requests.forEach(controller=>controller.abort());requests.clear();sessionPromise=null;socialRequests.clear();textObservers.forEach(observer=>observer.disconnect());root.querySelectorAll('video').forEach(video=>releaseVideo(video,false));mediaStates.forEach(state=>{clearTimeout(state.timer);clearTimeout(state.waitTimer);if(state.failed){state.error.querySelector('span').textContent='媒体暂时无法加载，请重试。';state.error.querySelector('button').disabled=false;}});});
  window.addEventListener('pageshow',event=>{if(!event.persisted)return;pageActive=true;if(resumeLoad){resumeLoad=false;load();return;}mediaStates.forEach((state,media)=>{if(media.tagName==='VIDEO'){if(state.released)state.resume.hidden=false;if(media.dataset.poster&&!media.poster)posterObserver?.observe(media);}});textObservers.forEach((observer,text)=>{if(text.isConnected)observer.observe(text);});bindPosts();syncVisibleComments(true);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)root.querySelectorAll('video').forEach(video=>{if(video!==document.pictureInPictureElement&&video.webkitPresentationMode!=='picture-in-picture')releaseVideo(video);});else syncVisibleComments();});
  async function focusMessageTarget(){
    if(targetFocused||!/^[a-zA-Z0-9_-]{10,40}$/.test(targetPost))return;
    for(let attempt=0;attempt<10&&!known.has(targetPost)&&cursor;attempt++)await load(true);
    const node=root.querySelector(`[data-post-id="${CSS.escape(targetPost)}"]`);if(!node)return;
    if(targetComment&&/^[a-f0-9-]{36}$/.test(targetComment)){
      for(let attempt=0;attempt<8&&!node.querySelector(`#comment-${CSS.escape(targetComment)}`);attempt++){const state=states.get(targetPost);if(!state?.cursor)break;await refresh(node,true);}
    }
    const target=targetComment?node.querySelector(`#comment-${CSS.escape(targetComment)}`):node;
    (target||node).classList.add('is-message-target');(target||node).scrollIntoView({block:'center',behavior:'smooth'});targetFocused=true;
    setTimeout(()=>{if((target||node).isConnected)(target||node).classList.remove('is-message-target');},4000);
  }
  function stageHeroText(value,fallback,max=160){const text=String(value??'').replace(/[\u0000-\u001f\u007f<>]/g,'').replace(/\s+/g,' ').trim();return Array.from(text).slice(0,max).join('')||fallback;}
  function renderStageHero(member){
    const slot=root.querySelector('[data-stage-hero]');
    if(!slot)return;
    const authenticated=Boolean(window.NGMember?.getToken?.());
    const identity=member?.identity&&typeof member.identity==='object'?member.identity:null;
    const nickname=authenticated?stageHeroText(member?.nickname||identity?.nickname,'会员',40):'登录后展示你的昵称';
    const signature=authenticated?stageHeroText(member?.signature||identity?.signature,'还没有填写个性签名。'): '登录后即可展示你的个性签名';
    let avatar='';
    try{avatar=identity&&window.NGIdentity?.frameHtml?window.NGIdentity.frameHtml(identity):'';}catch{avatar='';}
    const initial=escape(Array.from(nickname)[0]||'会');
    slot.innerHTML=`<article class="stage-hero" aria-label="我的大舞台名片"><div class="stage-hero__art stage-hero__art--day" aria-hidden="true"></div><div class="stage-hero__art stage-hero__art--night" aria-hidden="true"></div><div class="stage-hero__veil" aria-hidden="true"></div><div class="stage-hero__copy"><span class="stage-hero__eyebrow">大舞台</span><strong>分享你的精彩</strong><p>${authenticated?'你的头像与签名将展示在舞台名片上':'登录后展示自己的头像与个性签名'}</p></div><div class="stage-hero__profile${authenticated?'':' is-guest'}"><div class="stage-hero__avatar">${avatar||`<span class="stage-hero__avatar-fallback" aria-hidden="true">${initial}</span>`}</div><div class="stage-hero__profile-copy"><strong>${escape(nickname)}</strong><p>${escape(signature)}</p></div></div></article>`;
  }
  function ensureStageHero(member){
    let slot=root.querySelector('[data-stage-hero]');
    if(!slot){
      slot=document.createElement('div');slot.className='stage-hero-slot';slot.dataset.stageHero='';
      const anchor=root.querySelector('.stage-intro,.stage-empty,.stage-feed');
      if(anchor)root.insertBefore(slot,anchor);else root.prepend(slot);
    }
    renderStageHero(member??window.NGMember?.getProfile?.()??null);
  }
  const stageHeroObserver=typeof MutationObserver==='function'?new MutationObserver(()=>ensureStageHero(window.NGMember?.getProfile?.()||null)):null;
  stageHeroObserver?.observe(root,{childList:true});
  ensureStageHero(window.NGMember?.getProfile?.()||null);
  window.addEventListener('ng-member-change',event=>ensureStageHero(event.detail||window.NGMember?.getProfile?.()||null));
  void window.NGMember?.fetchProfile?.().then(profile=>{if(pageActive)ensureStageHero(profile);}).catch(()=>{});
  load().then(focusMessageTarget);
})();
