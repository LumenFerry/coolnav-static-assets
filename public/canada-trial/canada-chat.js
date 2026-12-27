(function(root,factory){
  const chat=factory(typeof module==='object'&&module.exports?require('./canada-core.js'):root.NGCanadaCore);
  if(typeof module==='object'&&module.exports)module.exports=chat;else root.NGCanadaChat=chat;
})(typeof window==='object'?window:globalThis,function(Core){
  'use strict';
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  const numberFormat=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
  const number=value=>numberFormat.format(value);
  const messageValues=new WeakMap();
  const dateFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const validName=value=>typeof value==='string'&&value.length>0&&value.length<=40&&!/[\u0000-\u001f\u007f]/.test(value);
  const validAvatar=value=>/^\/api\/public\/members\/p1_[A-Za-z0-9_-]{40,100}\/avatar\?v=\d+$/.test(String(value||''));
  const validHandle=value=>/^p1_[A-Za-z0-9_-]{40,100}$/.test(String(value||''));
  const validFrameAsset=value=>/^(?:\/api\/public\/identity\/frames\/[a-z][a-z0-9_-]{1,39}\?v=\d+|\/identity-assets\/frames\/[a-z0-9-]+\.(?:webp|avif))$/.test(String(value||''));
  function messageTime(document,at){
    if(!Number.isFinite(Date.parse(at)))return null;
    const time=document.createElement('time');time.dateTime=at;time.textContent=dateFormat.format(new Date(at));return time;
  }
  function messages(items,localBets,draws,viewer,events=[],options={}){
    const targetRoom=Core.ROOMS.includes(options.room)?options.room:'';
    if(!targetRoom)return [];
    const local=Array.isArray(localBets)?localBets.filter(bet=>bet.room===targetRoom):[],ownBatches=new Set(local.map(b=>String(b.id).split(':')[0]));
    const viewerIdentity=viewer&&typeof viewer==='object'?viewer:null,displayName=viewerIdentity?.nickname||String(viewer||'');
    const byIssue=new Map((draws||[]).map(d=>Core.normalizeDraw(d)).filter(Boolean).map(d=>[d.issue,d]));
    const output=[],seen=new Set();
    for(const row of (Array.isArray(items)?items:[]).slice(0,90)){
      const robot=row?.isBot===true&&row.identity?.robot===true&&/^bot:v1:[\d_]+:[1-9]\d{0,23}:\d{1,4}$/.test(row.id);
      if(row?.game_id!=='canada28'||row.room_id!==targetRoom||row.issue_no!==row.roundId||!robot&&(!/^\d+$/.test(row.id)||row.isBot||row.source==='robot'||row.identity?.robot)||!validName(row.displayName)||!/^\d{1,24}$/.test(row.roundId)||!Array.isArray(row.selections))continue;
      if(uuid.test(row.requestId)&&ownBatches.has(row.requestId))continue;
      const mine=!robot&&(Boolean(viewerIdentity?.handle&&row.identity?.handle===viewerIdentity.handle)||Boolean(displayName&&row.displayName===displayName));
      row.selections.slice(0,44).forEach(b=>{
        const key='shared:'+row.id+':'+b?.selection;
        if(seen.has(key)||!Core.selections.has(b?.selection)||!Number.isSafeInteger(b.amount)||b.amount<1||b.amount>100000)return;
        seen.add(key);
        const rowRoom=b?.room;
        if(rowRoom!==targetRoom||b.room_id!==targetRoom||b.issue_no!==row.roundId)return;
        const draw=byIssue.get(row.roundId),known=Boolean(b?.ruleVersion&&Core.isKnownRuleVersion(b.ruleVersion));
        const status=['won','lost'].includes(b.status)?b.status:'pending',label=b.isRefund?'特殊局 · 退回本金':status==='won'?'命中':status==='lost'?'未命中':draw?'结算中':'待开奖';
        // A shared activity is not a remote wallet ledger. A partial message
        // window cannot establish the credited amount after a round payout cap.
        output.push({key,mine,isBot:robot,name:mine?'我':row.displayName,avatar:mine?'我':row.displayName.slice(-2),identity:row.identity||(mine?viewerIdentity:null),issue:row.roundId,room:rowRoom,selection:b.selection,amount:b.amount,odds:known?Core.oddsFor(b.selection,b.ruleVersion):null,result:draw?draw.balls.join('+')+'='+draw.sum:'',status,label,at:row.createdAt});
      });
    }
    for(const bet of local){
      const key='local:'+bet.id;if(seen.has(key)||targetRoom&&Core.normalizeRoom(bet.room)!==targetRoom)continue;seen.add(key);
      output.push({key,mine:true,name:'我',avatar:'我',identity:viewerIdentity,issue:bet.issue,room:Core.normalizeRoom(bet.room),selection:bet.selection,amount:bet.amount,odds:bet.odds,result:bet.result||'',status:bet.status,label:bet.isRefund?'特殊局 · 退回本金':bet.status==='won'?'命中 +'+number(bet.payout):bet.status==='lost'?'未命中':'待开奖',at:bet.placedAt});
    }
    for(const event of events.slice(-36)){
      if(!event||event.game_id!=='canada28'||event.room_id!==targetRoom||event.issue_no!==event.issue||event.bill&&(event.bill.room_id!==targetRoom||event.bill.game_id!=='canada28'||event.bill.issue_no!==event.issue)||!/^\d{1,24}:(?:open|warning|countdown|closed|summary|drawing|result)$/.test(event.id)||typeof event.text!=='string'||event.text.length>3000||!Number.isFinite(Date.parse(event.createdAt)))continue;
      const key='system:'+event.id;if(seen.has(key))continue;seen.add(key);
      output.push({key,system:true,room:targetRoom,type:event.id.split(':')[1],issue:event.id.split(':')[0],name:'加拿大28机器人',avatar:'28',text:event.text,at:event.createdAt,draw:event.draw,bill:event.bill});
    }
    const concealedIssue=String(options.concealedIssue||'');
    if(concealedIssue){
      for(const message of output){
        if(message.issue!==concealedIssue)continue;
        if(message.system&&message.type==='result'){
          // The server's plain-text fallback also contains the numbers.
          message.draw=null;message.text='结果已隐藏，刮开咪牌后查看。';message.concealed=true;
        }else if(!message.system){
          message.result='';message.status='pending';message.label='咪牌中 · 待揭晓';
        }
      }
    }
    return output.sort((a,b)=>(Date.parse(a.at)||0)-(Date.parse(b.at)||0)||a.key.localeCompare(b.key));
  }
  function profileLink(document,identity,className,text){
    if(!identity||!validHandle(identity.handle))return null;
    const link=document.createElement('a');link.className='ng-identity '+className;link.href=document.defaultView?.NGIdentity?.href?.(identity.handle)||('/member-profile/?p='+encodeURIComponent(identity.handle));link.dataset.ngProfileHandle=identity.handle;link.setAttribute('aria-haspopup','dialog');link.textContent=text;return link;
  }
  function memberIdentity(document,identity,className){
    if(!identity||!validHandle(identity.handle))return null;
    const renderer=document.defaultView?.NGIdentity;
    if(!renderer?.render)return null;
    const template=document.createElement('template');
    template.innerHTML=renderer.render(identity,{className});
    return template.content.firstElementChild||null;
  }
  function memberAvatar(document,message){
    const identity=message.identity;
    if(!identity||!validHandle(identity.handle))return null;
    const renderer=document.defaultView?.NGIdentity;
    if(renderer?.render){
      const template=document.createElement('template');
      template.innerHTML=renderer.render(identity,{avatarOnly:true,className:'ct-bet-avatar-link'});
      const rendered=template.content.firstElementChild;
      if(rendered)return rendered;
    }
    const link=profileLink(document,identity,'ct-bet-avatar-link','');if(!link)return null;
    const frame=document.createElement('span');frame.className='ng-identity-frame';
    const avatar=document.createElement('span');avatar.className='ng-identity-avatar';avatar.dataset.ngLayer='avatar';
    if(validAvatar(identity.avatarUrl)){const image=document.createElement('img');image.src=identity.avatarUrl;image.alt='';image.loading='eager';image.decoding='async';avatar.append(image);}else avatar.textContent=identity.avatarInitial||message.avatar;
    const art=document.createElement('span');art.className='ng-identity-frame-art';art.dataset.ngLayer='frame';art.setAttribute('aria-hidden','true');
    const asset=identity.frameStyle?.assetUrl;if(validFrameAsset(asset)){art.classList.add('has-art');const picture=document.createElement('picture');picture.className='ng-identity-frame-picture';const image=document.createElement('img');image.src=asset;image.alt='';image.loading='eager';image.decoding='async';picture.append(image);art.append(picture);}
    frame.append(avatar,art);link.append(frame);link.setAttribute('aria-label','查看 '+String(identity.nickname||message.name)+' 的公开资料');return link;
  }
  function memberNameIdentity(document,message){
    const identity=message.identity;
    if(!identity||!validHandle(identity.handle))return null;
    const rendered=memberIdentity(document,identity,'ct-bet-name-identity');
    if(rendered){
      rendered.querySelector('.ng-identity-frame')?.remove();
      return rendered;
    }
    return profileLink(document,identity,'ct-bet-name',identity.nickname||message.name);
  }
  function element(document,message,options={}){
    if(message.system){
      if(!['summary','result'].includes(message.type)){
        const notice=document.createElement('article');notice.className='ct-chat-notice';notice.dataset.messageKey=message.key;notice.textContent=message.text;return notice;
      }
      const item=document.createElement('article');item.className='ct-message ct-system-message';item.dataset.messageKey=message.key;
      const avatar=document.createElement('span');avatar.className='ct-message-avatar';avatar.setAttribute('aria-hidden','true');
      const avatarImage=document.createElement('img');avatarImage.src='/canada-trial/assets/draw-bot-avatar-v1.webp';avatarImage.alt='';avatarImage.decoding='async';avatar.append(avatarImage);
      const body=document.createElement('div');body.className='ct-message-body';
      const name=document.createElement('span');name.className='ct-message-name';name.textContent=message.name;
      const time=messageTime(document,message.at);if(time)name.append(time);
      const card=document.createElement('div');card.className='ct-chat-card'+(message.type==='summary'?' ct-bill-card':'');
      const title=document.createElement('strong');title.className='ct-chat-card-title'+(message.type==='summary'?' ct-bill-card-title':'');title.textContent='第 '+message.issue+' 期'+(message.type==='summary'?'玩家投注账单':'开奖结果');
      const content=document.createElement('div');content.className='ct-chat-card-content'+(message.type==='summary'?' ct-bill-card-content':'');card.append(title,content);
      if(message.type==='result'){
        const draw=Core.normalizeDraw({issue:message.issue,...message.draw});
        if(message.concealed){content.classList.add('is-concealed');content.textContent=message.text;}
        else if(draw){const result=document.createElement('div');result.className='ct-chat-draw';draw.balls.forEach((n,i)=>{if(i)result.append(document.createTextNode(' + '));const ball=document.createElement('b');ball.textContent=n;result.append(ball);});result.append(document.createTextNode(' = '));const sum=document.createElement('b');sum.className='ct-chat-sum';sum.textContent=draw.sum;result.append(sum);const tag=document.createElement('strong');tag.textContent=draw.combination;result.append(tag);content.append(result);}else content.textContent=message.text;
      }else{
        const list=document.createElement('div'),foot=document.createElement('small'),controls=document.createElement('div');
        list.className='ct-bill-player-list';controls.className='ct-chat-bill-controls';
        const prev=document.createElement('button'),next=document.createElement('button'),status=document.createElement('span');prev.type=next.type='button';prev.textContent='上一页';next.textContent='下一页';status.setAttribute('role','status');controls.append(prev,status,next);content.append(list,foot,controls);
        let current=message.bill,busy=false;
        const openDetail=(player)=>{
          const selections=(Array.isArray(player?.selections)?player.selections:[]).filter(item=>Core.selections.has(item?.selection)&&Number.isSafeInteger(item?.amount)&&item.amount>0).slice(0,44);
          const overlay=document.createElement('div');overlay.className='ct-bill-detail-modal';overlay.setAttribute('role','presentation');
          const backdrop=document.createElement('button');backdrop.type='button';backdrop.className='ct-bill-detail-backdrop';backdrop.setAttribute('aria-label','关闭下注详情');
          const panel=document.createElement('section');panel.className='ct-bill-detail-card';panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','ctBillDetailTitle');
          const header=document.createElement('header');header.className='ct-bill-detail-head';
          const heading=document.createElement('h2');heading.id='ctBillDetailTitle';heading.textContent=String(player?.name||'玩家')+'下注详情';
          const total=document.createElement('strong');total.textContent=number(selections.reduce((sum,item)=>sum+item.amount,0))+'积分';header.append(heading,total);
          const detailList=document.createElement('div');detailList.className='ct-bill-detail-list';
          if(selections.length){for(const item of selections){const row=document.createElement('div');row.className='ct-bill-detail-row';const label=document.createElement('span');label.className='ct-bill-detail-label';label.textContent=item.selection;const amount=document.createElement('strong');amount.className='ct-bill-detail-amount';amount.textContent=number(item.amount);row.append(label,amount);detailList.append(row);}}
          else {const empty=document.createElement('p');empty.className='ct-bill-detail-empty';empty.textContent='暂无下注明细';detailList.append(empty);}
          const footer=document.createElement('footer');const close=document.createElement('button');close.type='button';close.className='ct-bill-detail-close';close.textContent='我知道了';footer.append(close);
          const dismiss=()=>{overlay.remove();document.body.classList.remove('ct-bill-detail-open');};
          backdrop.addEventListener('click',dismiss);close.addEventListener('click',dismiss);panel.append(header,detailList,footer);overlay.append(backdrop,panel);document.body.append(overlay);document.body.classList.add('ct-bill-detail-open');close.focus({preventScroll:true});
        };
        const paint=bill=>{
          if(bill?.game_id!=='canada28'||bill.room_id!==message.room||bill.issue_no!==message.issue){list.replaceChildren();foot.textContent='账单所属房间不匹配';return;}
          list.replaceChildren();
          for(const player of (Array.isArray(bill?.players)?bill.players:[]).slice(0,20)){
            if(!validName(player.name)||!Array.isArray(player.selections))continue;
            const selections=player.selections.filter(s=>Core.selections.has(s.selection)&&Number.isSafeInteger(s.amount)&&s.amount>0).slice(0,44);
            if(!selections.length)continue;
            const line=document.createElement('button');line.type='button';line.className='ct-bill-player';line.setAttribute('aria-label',player.name+'下注详情');
            const label=document.createElement('span');label.textContent=player.name;
            const chevron=document.createElement('span');chevron.className='ct-bill-player-chevron';chevron.setAttribute('aria-hidden','true');line.append(label,chevron);line.addEventListener('click',()=>openDetail({...player,selections}));list.append(line);
          }
          if(!list.childNodes.length)list.textContent='本期暂无已同步的下注。';
          foot.textContent=Number(bill?.participants||0)+' 人 · '+Number(bill?.messages||0)+' 笔 · 合计 '+number(Number(bill?.total||0))+' 积分';
          prev.hidden=!(bill?.offset>0);next.hidden=!bill?.hasMore;controls.hidden=prev.hidden&&next.hidden;status.textContent='第 '+(Math.floor((bill?.offset||0)/20)+1)+' 页';
        };
        const page=async offset=>{
          if(busy||!options.loadBill)return;busy=true;prev.disabled=next.disabled=true;status.textContent='加载中…';
          try{current=await options.loadBill(message.issue,offset);paint(current);}catch{status.textContent='加载失败，请重试';}finally{busy=false;prev.disabled=next.disabled=false;}
        };
        prev.addEventListener('click',()=>page(Math.max(0,(current?.offset||0)-20)));next.addEventListener('click',()=>page((current?.offset||0)+20));paint(current);
      }
      body.append(name,card);item.append(avatar,body);return item;
    }
    const item=document.createElement('article');item.className='ct-bet-item'+(message.mine?' is-mine':'');item.dataset.messageKey=message.key;
    const syncedAvatar=memberAvatar(document,message),syncedName=memberNameIdentity(document,message);
    if(syncedAvatar||syncedName)item.classList.add('has-member-identity');
    const avatar=syncedAvatar||document.createElement('span');if(!avatar.classList.contains('ct-bet-avatar-link')){avatar.className='ct-bet-avatar';avatar.textContent=message.avatar;avatar.setAttribute('aria-hidden','true');}
    const body=document.createElement('div');body.className='ct-bet-body';
    const header=document.createElement('div');header.className='ct-bet-header';
    const name=syncedName||document.createElement('span');if(!name.classList.contains('ct-bet-name')&&!name.classList.contains('ct-bet-name-identity'))name.className='ct-bet-name';if(!name.textContent)name.textContent=message.name;
    const time=messageTime(document,message.at);header.append(name);if(time)header.append(time);
    
    const main=document.createElement('span');main.className='ct-bet-main';
    const title=document.createElement('strong');title.textContent=message.selection+':'+number(message.amount);
    const meta=document.createElement('span');meta.textContent='第 '+message.issue+' 期'+(message.room?' · '+message.room+'倍场':'')+(message.odds!==null?' · '+message.odds+' 倍':'')+(message.result?' · '+message.result:'');
    main.append(title,meta);
    const result=document.createElement('span');result.className='ct-bet-result'+(message.status==='won'?' is-win':message.status==='lost'?' is-lost':'');result.textContent=message.label;
    body.append(header,main,result);item.append(avatar,body);return item;
  }
  // Retain connected nodes: moving every message through a fragment replays
  // animations, invalidates layout and can interrupt an open bill or keyboard focus.
  function reconcile(host,rows,options={}){
    const old=new Map([...host.children].map(node=>[node.dataset.messageKey,node]));
    const keys=new Set(rows.map(row=>row.key));
    for(const [key,node] of old)if(!keys.has(key))node.remove();
    let cursor=host.firstElementChild;
    for(const row of rows){
      const value=JSON.stringify(row),prior=old.get(row.key);
      let node=prior;
      if(!prior||messageValues.get(prior)!==value){
        node=element(host.ownerDocument,row,options);messageValues.set(node,value);
        if(prior?.isConnected){if(cursor===prior)cursor=node;prior.replaceWith(node);}
        else if(options.animate!==false)node.classList.add('ct-message-enter');
      }
      if(node!==cursor)host.insertBefore(node,cursor);
      cursor=node.nextElementSibling;
    }
  }
  return Object.freeze({messages,element,reconcile});
});
