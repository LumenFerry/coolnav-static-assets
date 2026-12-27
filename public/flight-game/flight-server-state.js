(() => {
  'use strict';
  const validAmount=n=>Number.isFinite(Number(n))&&Number(n)>=1&&Number(n)<=10000&&Math.abs(Number(n)*100-Math.round(Number(n)*100))<1e-7;
  async function create(){
    const credential=window.NGMemberGame.token(),state={balance:0,history:[],multipliers:[],panels:[0,1].map(()=>({amount:1,mode:'manual',auto:false,autoCash:false,cashAt:1.1,bet:null})),round:null,lastSettledRoundId:null,summary:{}};
    const events=[],seen=new Set(),busy=[false,false],intents=[null,null];let dirty=false,offset=0,lastSync=0,lastVersion=0,loading=null,first=true,autoRound=[null,null];
    function active(){if(credential!==window.NGMemberGame.token()){state.panels.forEach(p=>p.auto=false);throw Error('登录账户已变化，请刷新页面');}}
    function accept(data){
      active();if(data.game_id!=='flight'||data.room_id!=='default'||data.serverNow<lastVersion)return;
      lastVersion=data.serverNow;offset=data.serverNow-Date.now();lastSync=Date.now();
      const oldPhase=state.round?.phase;state.round=data.round;state.balance=data.balance;state.summary=data.summary;
      state.multipliers=data.draws.map(d=>d.crashAt);state.lastSettledRoundId=data.draws[0]?.id||null;
      state.history=data.history.filter(o=>o.status!=='PENDING').map(o=>({id:o.id,type:o.status==='CASHED'?'cashout':o.status==='CANCELLED'?'refund':'crash',amount:o.amount,multiplier:o.multiplier,net:Math.round((o.payout-o.amount)*100)/100,roundId:o.issue,index:o.panel,time:o.time}));
      for(const row of state.history){if(!first&&!seen.has(row.id))events.push({type:row.type==='refund'?'cancelled':row.type,index:row.index,multiplier:row.multiplier,payout:Math.round((row.amount+row.net)*100)/100});seen.add(row.id);}
      state.panels.forEach((p,index)=>{const o=data.pending.find(o=>o.panel===index);p.bet=o?{id:o.id,amount:o.amount,roundId:o.issue,status:o.issue===state.round.id&&state.round.phase==='flying'?'active':'queued',cashAt:o.cashAt}:null;});
      if(!first&&oldPhase!==state.round.phase&&state.round.phase==='flying')events.push({type:'takeoff'});
      first=false;dirty=true;
    }
    async function refresh(){active();if(!loading)loading=window.NGMemberGame.serverState('flight','default').then(accept).finally(()=>loading=null);await loading;return state;}
    async function action(index,_at,intent){
      active();if(busy[index])return 'pending';if(Date.now()-lastSync>3000)throw Error('正在同步服务器，请稍后重试');
      const p=state.panels[index];busy[index]=true;
      try{
        if(p.bet){const bet=p.bet;if(intent==='queued')return 'finished';const mode=bet.status==='active'?'cashout':'cancel';if(mode==='cancel')p.auto=false;
          const result=await window.NGMemberGame.flightAction({game:'flight',room:'default',issue:bet.roundId,orderId:bet.id,action:mode});
          await refresh();return result.order.status==='CASHED'?'cashout':result.order.status==='CANCELLED'?'cancel':'finished';
        }
        if(intent!=='queued')return 'finished';
        if(!intents[index])intents[index]={game:'flight',room:'default',issue:state.round.id,requestId:crypto.randomUUID(),panel:index,amount:p.amount,cashAt:p.autoCash?p.cashAt:null};
        const result=await window.NGMemberGame.flightBet(intents[index]);intents[index]=null;
        if(!result.duplicate)events.push({type:'reserved',index,amount:result.order.amount,roundId:result.order.issue});
        await refresh();return 'queued';
      }catch(error){if(error.retryable===false)intents[index]=null;p.auto=false;throw error;}
      finally{busy[index]=false;dirty=true;}
    }
    function unlocked(index){active();const p=state.panels[index];if(p.bet||busy[index])throw Error('已有订单，不能修改');return p;}
    const api={state,refresh,action,
      get dirty(){return dirty;},saved(){dirty=false;},snapshot(){return '';},
      isBusy(index){return busy[index]||Date.now()-lastSync>3000;},
      times(){return {flight:state.round.startsAt-offset,crash:(state.round.endsAt||Date.now()+offset)-offset};},
      multiplier(at){const r=state.round;return r.phase==='waiting'?1:r.phase==='crashed'?r.crashAt:Math.floor(Math.exp(Math.max(0,Math.min(at, lastSync+1500)+offset-r.startsAt)/6100)*100)/100;},
      advance(){/* Only the next authenticated snapshot can change phase or settle an order. */},
      setBalance(value){active();if(Number.isFinite(value))state.balance=value;dirty=true;},
      setAmount(i,value){if(!validAmount(value))throw Error('请输入 1–10,000 的金额，最多两位小数');unlocked(i).amount=Number(value);dirty=true;},
      setCash(i,enabled,value){const n=Number(value);if(!Number.isFinite(n)||n<1.01||n>80||Math.abs(n*100-Math.round(n*100))>1e-7)throw Error('自动兑现为 1.01–80.00');const p=unlocked(i);p.autoCash=!!enabled;p.cashAt=n;dirty=true;},
      setMode(i,mode){state.panels[i].mode=mode==='auto'?'auto':'manual';dirty=true;},
      async setAuto(i,enabled){active();const p=state.panels[i];p.auto=!!enabled;dirty=true;if(enabled){autoRound[i]=state.round.id;if(!p.bet)await action(i,Date.now(),'queued');}else if(p.bet?.status==='queued')await action(i,Date.now(),'cancel');},
      pauseAuto(){state.panels.forEach(p=>p.auto=false);dirty=true;},
      async poll(){await refresh();if(!document.hidden)for(let i=0;i<2;i++){const p=state.panels[i];if(p.auto&&!p.bet&&!busy[i]&&state.round.phase==='waiting'&&autoRound[i]!==state.round.id){autoRound[i]=state.round.id;await action(i,Date.now(),'queued');}}},
      drain(){return events.splice(0);},
    };
    await refresh();return api;
  }
  window.NGFlightServerState=Object.freeze({create,validAmount});
})();
