(() => {
  'use strict';
  const normalize=window.NGCanadaCore.normalizeAccount;
  let opening=null,room=null,generation=0;
  function auth(){try{return localStorage.getItem('ng_member_token')||'';}catch{return '';}}
  function accountKey(){try{const payload=JSON.parse(atob(auth().split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));return String(payload.sub||'anonymous');}catch{return 'anonymous';}}
  function key(){if(!room)throw Error('房间尚未选择');return 'canada28:'+room+':'+accountKey();}
  function open(){
    if(opening)return opening;
    opening=new Promise((resolve,reject)=>{
      if(!window.indexedDB)return reject(Error('请允许网站存储后重试'));
      const request=indexedDB.open('ng-canada-room-cache-v3',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('rooms');
      request.onerror=()=>reject(Error('无法打开房间缓存'));request.onblocked=()=>reject(Error('请关闭旧页面后重试'));
      request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};
    }).catch(error=>{opening=null;throw error;});return opening;
  }
  async function update(change){
    const scopedKey=key(),expectedRoom=room,version=generation,credential=auth(),db=await open();
    const current=()=>version===generation&&credential===auth()&&scopedKey===key();
    if(!current())throw Error('房间或账户已变化');
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('rooms','readwrite'),store=tx.objectStore('rooms'),request=store.get(scopedKey);let value,error;
      request.onsuccess=()=>{try{
        if(!current())throw Error('房间或账户已变化');
        const old=normalize(request.result?.game_id==='canada28'&&request.result?.room_id===expectedRoom?request.result.account:null);
        value=normalize(change?change(old):old);value.bets=value.bets.filter(bet=>bet.room===expectedRoom);
        if(change)store.put({game_id:'canada28',room_id:expectedRoom,account:value},scopedKey);
      }catch(failure){error=failure;tx.abort();}};
      tx.oncomplete=()=>{if(!current())return reject(Error('房间或账户已变化'));if(change){try{localStorage.setItem('ng-canada-room-pulse:v3',JSON.stringify({key:scopedKey,at:Date.now()}));}catch{}}resolve(value);};
      tx.onabort=tx.onerror=()=>reject(error||Error('房间缓存保存失败'));
    });
  }
  function setRoom(next){if(!window.NGCanadaCore.ROOMS.includes(next))throw Error('倍场无效');generation++;room=next;}
  window.NGCanadaStore=Object.freeze({setRoom,key,read:()=>update(),update,syncBalance:balance=>update(account=>({...account,balance:Number(balance),updatedAt:new Date().toISOString()}))});
})();
