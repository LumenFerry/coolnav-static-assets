(() => {
  'use strict';
  let room=window.NGSpeed28Core.normalizeRoom(new URLSearchParams(location.search).get('room'));
  let sequence=0,revision=0,epoch=0,credential='',account={balance:0,history:[],draws:[],revision:0},pending=null;
  function sameRows(a,b){return a.length===b.length&&a.every((row,index)=>JSON.stringify(row)===JSON.stringify(b[index]));}
  function scope(){const token=window.NGMemberGame.token();if(token!==credential){credential=token;epoch++;account={balance:0,history:[],draws:[],revision:++revision};pending=null;}return {epoch,room};}
  function current(s){scope();return s.epoch===epoch&&s.room===room;}
  const api={
    setRoom(next){room=window.NGSpeed28Core.normalizeRoom(next);epoch++;pending=null;account={balance:account.balance,history:[],draws:[],revision:++revision};},
    async read(){const s=scope(),serial=++sequence,data=await window.NGMemberGame.serverState('speed28',s.room);if(!current(s))throw Error('倍场或账户已变化');if(serial!==sequence)return account;
      const history=data.history.map(o=>o.detail.record),draws=data.draws;
      const sameHistory=sameRows(history,account.history),sameDraws=sameRows(draws,account.draws);
      if(data.balance===account.balance&&sameHistory&&sameDraws)return account;
      account={balance:data.balance,history:sameHistory?account.history:history,draws:sameDraws?account.draws:draws,revision:++revision};return account;},
    async syncBalance(balance){scope();const value=Number(balance);if(value===account.balance)return account;account={...account,balance:value,revision:++revision};return account;},
    async draw(bets,id,next=room){sequence++;const s=scope();if(next!==s.room)throw Error('倍场已变化');const selections=bets.map(({key,amount})=>({key,amount}));const fingerprint=JSON.stringify(selections);
      // A transport retry reuses the receipt ID, never rerolling a committed draw.
      if(pending&&pending.fingerprint!==fingerprint)throw Error('上一期结果待确认，请刷新记录后重试');
      if(!pending)pending={fingerprint,payload:{game:'speed28',room:s.room,requestId:id,ruleVersion:window.NGSpeed28Core.ruleVersionFor(s.room),selections}};
      try{const data=await window.NGMemberGame.speedDraw(pending.payload);if(!current(s))throw Error('倍场或账户已变化');pending=null;account={...account,balance:data.balance,history:[data.record,...account.history.filter(r=>r.id!==data.record.id)].slice(0,100),revision:++revision};return {account,record:data.record};}
      catch(error){if(error.retryable===false)pending=null;throw error;}
    },
  };
  window.NGSpeed28Store=Object.freeze(api);
})();
