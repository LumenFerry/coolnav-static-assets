(() => {
  'use strict';
  const base='/api/public/trial-activity',clientId=crypto.randomUUID();
  let desired=null,timer=0,session=null,sequence=Date.now()*1000,chain=Promise.resolve();
  function token(){try{return localStorage.getItem('ng_member_token')||'';}catch{return '';}}
  function send(scope,action){
    if(!scope)return;const order=++sequence,auth=token();
    chain=chain.catch(()=>{}).then(async()=>{
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000),headers=auth?{Authorization:'Bearer '+auth}:{};
      try{
        if(!session||session.auth!==auth){const res=await fetch(base+'/session',{cache:'no-store',credentials:'same-origin',headers,signal:controller.signal});if(!res.ok)throw Error('session');session={...await res.json(),auth};}
        const res=await fetch(base+'/presence',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{...headers,'Content-Type':'application/json','X-Trial-CSRF':session.csrfToken},body:JSON.stringify({...scope,clientId,action,sequence:order}),keepalive:true,signal:controller.signal});
        if(!res.ok){session=null;throw Error('presence');}
      }finally{clearTimeout(timeout);}
    }).catch(()=>{});
  }
  function heartbeat(){if(desired&&!document.hidden)send(desired,'join');}
  function start(game,room){
    if(desired?.game===game&&desired?.room===room)return;
    if(desired)send(desired,'leave');desired={game,room};clearInterval(timer);heartbeat();timer=setInterval(heartbeat,20000);
  }
  function stop(){if(desired)send(desired,'leave');desired=null;clearInterval(timer);timer=0;}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)send(desired,'leave');else heartbeat();});
  window.addEventListener('ng-member-change',()=>{session=null;heartbeat();});
  window.addEventListener('pagehide',()=>{send(desired,'leave');clearInterval(timer);timer=0;});
  window.addEventListener('pageshow',event=>{if(event.persisted&&desired){heartbeat();timer=setInterval(heartbeat,20000);}});
  window.NGTrialPresence=Object.freeze({start,stop});
})();
