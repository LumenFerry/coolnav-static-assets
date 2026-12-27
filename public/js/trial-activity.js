(() => {
  'use strict';
  function create(game,host,onMessages,initialRoom){
    if(!host||game!=='canada28')throw Error('房间动态容器无效');
    const base='/api/public/trial-activity',controllers=new Set();
    let room='',epoch=0,stream=null,session=null,starting=-1,detached=false,retryTimer=0,attempt=0,signature='';
    let lastIssue='',lastGenerated=0,closeIssue='',closeMono=Infinity,gateReady=false;
    const seen=new Set(),closed=new Set();
    let wire=null;
    host.classList.add('ng-trial-feed');host.hidden=true;
    const header=document.createElement('header'),status=document.createElement('span'),retry=document.createElement('button');
    status.setAttribute('role','status');retry.type='button';retry.textContent='重试同步';header.append(status,retry);host.append(header);
    function token(){try{return localStorage.getItem('ng_member_token')||'';}catch{return '';}}
    function validScope(data,expected=room){return data?.game_id===game&&data?.room_id===expected;}
    function render(data,version){
      if(version!==epoch||!validScope(data))return false;
      if(data.kind==='delta'){
        if(!wire||data.baseRevision!==wire.revision)return false;
        const merge=(old,updates,ids,max)=>{if(!Array.isArray(updates)||!Array.isArray(ids)||ids.length>max)throw Error('Invalid room delta');const map=new Map(old.map(row=>[row.id,row]));for(const row of updates)map.set(row.id,row);return ids.map(id=>map.get(id));};
        data={...wire,...data,state:{...wire.state,...data.state},items:merge(wire.items,data.items,data.itemIds,50),robotItems:merge(wire.robotItems||[],data.robotItems,data.robotIds,40),events:merge(wire.events,data.events,data.eventIds,36)};
        if([...data.items,...data.robotItems,...data.events].some(row=>!row))return false;
      }
      if(!/^[1-9]\d{0,23}$/.test(data.issue_no)||!validScope(data.state)||data.state.issue_no!==data.issue_no)return false;
      if(lastIssue&&(BigInt(data.issue_no)<BigInt(lastIssue)||data.generatedAt&&data.generatedAt<lastGenerated))return true;
      const robotItems=Array.isArray(data.robotItems)?data.robotItems:[];
      if(robotItems.length>40||robotItems.some(row=>!validScope(row)||row.issue_no!==row.roundId||!row.isBot||!row.identity?.robot||!/^bot:v1:[\d_]+:[1-9]\d{0,23}:\d{1,4}$/.test(row.id)||row.selections?.some(pick=>pick.room_id!==room||pick.issue_no!==row.issue_no)))return false;
      const serverNow=Date.parse(data.state.serverNow),cutoff=Number(data.closeAt)||Date.parse(data.state.nextDrawAt)-30000;
      if(!Number.isFinite(serverNow)||!Number.isFinite(cutoff))return false;
      if(lastIssue&&lastIssue!==data.issue_no)closed.add(lastIssue);
      const remaining=cutoff-serverNow-100;
      closeMono=closeIssue===data.issue_no?Math.min(closeMono,performance.now()+remaining):performance.now()+remaining;closeIssue=data.issue_no;
      if(data.state.status!=='OPEN'||performance.now()>=closeMono)closed.add(data.issue_no);
      const allow=row=>!gateReady||seen.has(row.id)||row.issue_no===data.issue_no&&!closed.has(row.issue_no);
      if(data.presence&&(!validScope(data.presence)||!Number.isSafeInteger(data.presence.count)||data.presence.count<0))return false;
      if(!Array.isArray(data.items)||!Array.isArray(data.events)||data.items.some(row=>!validScope(row)||row.issue_no!==row.roundId||row.selections?.some(pick=>pick.room_id!==room||pick.issue_no!==row.issue_no))||data.events.some(event=>!validScope(event)||event.issue_no!==event.issue||event.bill&&!validScope(event.bill)))return false;
      const items=[...data.items.slice(0,50).filter(row=>/^\d+$/.test(row.id)&&!row.isBot&&row.source!=='robot'&&!row.identity?.robot),...robotItems].filter(row=>allow(row)&&typeof row.displayName==='string'&&row.displayName.length<=40&&Array.isArray(row.selections)),events=data.events.slice(-36),viewer=session?.identity||session?.displayName||'';
      for(const row of items)seen.add(row.id);while(seen.size>12000)seen.delete(seen.values().next().value);while(closed.size>32)closed.delete(closed.values().next().value);
      gateReady=true;lastIssue=data.issue_no;lastGenerated=Number(data.generatedAt)||lastGenerated;
      wire=data;
      const next=JSON.stringify([viewer,items,events,data.state,data.presence]);if(next!==signature){signature=next;onMessages?.(items,viewer,events,data);}
      return true;
    }
    async function request(url,version=epoch){
      const controller=new AbortController();controllers.add(controller);const timeout=setTimeout(()=>controller.abort(),6000),auth=token();
      try{
        const response=await fetch(url,{cache:'no-store',credentials:'same-origin',headers:auth?{Authorization:'Bearer '+auth}:{},signal:controller.signal});
        if(response.status===401&&auth)window.NGMember?.expireSession?.(auth);
        if(!response.ok)throw Error('房间同步失败');
        const data=await response.json();if(version!==epoch||auth!==token())throw Error('房间已切换');return data;
      }finally{clearTimeout(timeout);controllers.delete(controller);}
    }
    const query=()=>'?game='+game+'&room='+encodeURIComponent(room)+'&wire=2';
    function stop(){epoch++;starting=-1;clearTimeout(retryTimer);stream?.close();stream=null;controllers.forEach(controller=>controller.abort());}
    function reconnect(version){
      if(version!==epoch)return;stream?.close();stream=null;
      if(detached||document.hidden)return;status.textContent='房间同步中断，正在重连…';host.hidden=false;
      clearTimeout(retryTimer);retryTimer=setTimeout(start,Math.min(30000,1000*2**Math.min(attempt++,5)));
    }
    async function start(){
      if(!room||starting===epoch||stream||detached||document.hidden)return;
      const version=epoch;starting=version;clearTimeout(retryTimer);
      let sawActivity=false;
      try{
        if(!session)session=await request(base+'/session',version);
        const initial=await request(base+query(),version);if(!render(initial,version))throw Error('房间数据不匹配');
        if(version!==epoch||detached||document.hidden)return;
        const connection=new EventSource(base+'/stream'+query());stream=connection;
        connection.addEventListener('activity',event=>{if(version!==epoch||stream!==connection)return;try{if(!render(JSON.parse(event.data),version))throw Error('scope');host.hidden=true;attempt=0;sawActivity=true;}catch{reconnect(version);}});
        connection.onerror=()=>{
          if(version!==epoch||stream!==connection)return;
          // 服务端短连接 SSE 正常结束后静默重连，不显示「房间同步中断」
          if(sawActivity){sawActivity=false;stream?.close();stream=null;clearTimeout(retryTimer);retryTimer=setTimeout(start,3500);return;}
          reconnect(version);
        };
        host.hidden=true;
      }catch{reconnect(version);}finally{if(starting===version)starting=-1;}
    }
    function setRoom(next){
      if(!window.NGCanadaCore.ROOMS.includes(next))throw Error('倍场无效');
      stop();room=next;session=null;signature='';attempt=0;onMessages?.([],'',[],null);
      lastIssue='';lastGenerated=0;closeIssue='';closeMono=Infinity;gateReady=false;wire=null;seen.clear();closed.clear();
    }
    function reconnectIdentity(){stop();session=null;signature='';onMessages?.([],'',[],null);if(!detached&&!document.hidden)void start();}
    async function refresh(){if(stream)return;const version=epoch;try{render(await request(base+query(),version),version);}catch{if(version===epoch)reconnect(version);}}
    async function loadBill(issue,offset=0){
      if(!/^[1-9]\d{0,23}$/.test(String(issue))||!Number.isSafeInteger(offset)||offset<0)throw Error('账单参数无效');
      const version=epoch,expected=room,data=await request(base+'/bill'+query()+'&issue='+encodeURIComponent(issue)+'&offset='+offset,version);
      if(version!==epoch||!validScope(data,expected)||data.issue_no!==String(issue))throw Error('账单所属房间已变化');return data;
    }
    retry.addEventListener('click',()=>{attempt=0;stop();void start();});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else void start();});
    window.addEventListener('online',()=>{attempt=0;void start();});
    window.addEventListener('ng-member-change',reconnectIdentity);
    window.addEventListener('storage',event=>{if(event.key==='ng_member_token'||event.key==='ng_member_profile')reconnectIdentity();});
    window.addEventListener('pagehide',()=>{detached=true;stop();});
    window.addEventListener('pageshow',event=>{if(event.persisted){detached=false;void start();}});
    // Legacy client messages are not replayed into authoritative room totals.
    try{for(const key of Object.keys(localStorage))if(key.startsWith('ng-trial-feed:v1:'))localStorage.removeItem(key);}catch{}
    if(!window.NGCanadaCore.ROOMS.includes(initialRoom))throw Error('倍场无效');room=initialRoom;
    return Object.freeze({start,setRoom,stop,refresh,loadBill,publish:refresh});
  }
  window.NGTrialActivity=Object.freeze({create});
})();
