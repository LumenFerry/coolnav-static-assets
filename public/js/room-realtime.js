(() => {
  'use strict';
  function watch(game,initialRoom,onState){
    let room='',epoch=0,stream=null,timer=0,attempt=0,last=0,signature='',detached=false;
    const valid=next=>game==='flight'?next==='default':game==='speed28'&&['2.0','2.8','3.2'].includes(next);
    function stop(){epoch++;clearTimeout(timer);stream?.close();stream=null;}
    function start(){
      if(stream||document.hidden||detached)return;
      const version=epoch,connection=new EventSource('/api/public/trial-activity/stream?game='+game+'&room='+encodeURIComponent(room));stream=connection;
      connection.addEventListener('room-state',event=>{
        if(version!==epoch||stream!==connection)return;
        try{
          const data=JSON.parse(event.data),state=data.state;
          if(data.game_id!==game||data.room_id!==room||state?.game_id!==game||state.room_id!==room)throw Error('scope');
          if(!Number.isFinite(data.generatedAt)||data.generatedAt<last)return;last=data.generatedAt;attempt=0;
          const key=JSON.stringify([state.round?.id,state.round?.phase,state.summary,state.draws?.[0]?.id]);
          if(key!==signature){signature=key;onState(state);}
        }catch{retry(version);}
      });
      connection.onerror=()=>retry(version);
    }
    function retry(version){if(version!==epoch)return;stop();if(!document.hidden&&!detached)timer=setTimeout(start,Math.min(10000,250*2**Math.min(attempt++,6)));}
    function setRoom(next){if(!valid(next))throw Error('倍场无效');stop();room=next;last=0;signature='';attempt=0;start();}
    document.addEventListener('visibilitychange',()=>document.hidden?stop():start());
    window.addEventListener('online',start);
    window.addEventListener('pagehide',()=>{detached=true;stop();});
    window.addEventListener('pageshow',event=>{if(event.persisted){detached=false;start();}});
    setRoom(initialRoom);return Object.freeze({setRoom,stop,start});
  }
  window.NGRoomRealtime=Object.freeze({watch});
})();
