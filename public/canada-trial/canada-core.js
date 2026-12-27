(function(root,factory){const core=factory(typeof module==='object'&&module.exports?require('./canada-room-rules.js'):root.NGCanadaRules);if(typeof module==='object'&&module.exports)module.exports=core;else root.NGCanadaCore=core;})(typeof window==='object'?window:globalThis,function(Rules){
  'use strict';
  const ROOMS=Object.freeze(['1.8','1.88','2.0','2.8','3.2']),DEFAULT_ROOM='2.0',ROOM_SET=new Set(ROOMS);
  const RULE_VERSION='canada-2.0-20260927',LEGACY_RULE_VERSION='canada-2.8-v1';
  const OLD_ROOM_RULE_VERSIONS=Object.freeze({'1.8':'canada-1.8-v1','1.88':'canada-1.88-v1','2.0':'canada-2.0-v1','2.8':'canada-2.8-v2','3.2':'canada-3.2-v1'});
  const ROOM_RULE_VERSIONS=Object.freeze(Object.fromEntries(ROOMS.map(room=>[room,'canada-'+room+'-20260927'])));
  const VERSION_ROOMS=new Map([...Object.entries(OLD_ROOM_RULE_VERSIONS),...Object.entries(ROOM_RULE_VERSIONS)].map(([room,version])=>[version,room]));
  const BASE_NUMBER_ODDS=Object.freeze([488,128,88,58,48,38,28,18,15,15,14,13,12,11,11,12,13,14,15,15,18,28,38,48,58,88,128,488]);
  const BASE_ODDS=Object.freeze({大:2,小:2,单:2,双:2,大单:4.2,大双:4.6,小单:4.6,小双:4.2,极大:15,极小:15,龙:2.85,虎:2.85,豹:2.85,和:2.85,对子:3,顺子:15,豹子:66});
  const LEGACY_ODDS=Object.freeze({大:2.8,小:2.8,单:2.8,双:2.8,大单:6,大双:6,小单:6,小双:6,极大:15,极小:15,龙:2.85,虎:2.85,豹:2.85,和:2.85,对子:3,顺子:15,豹子:66});
  const normalizeRoom=value=>ROOM_SET.has(String(value))?String(value):DEFAULT_ROOM;
  const ruleVersionFor=room=>ROOM_RULE_VERSIONS[normalizeRoom(room)];
  const roomFromRuleVersion=version=>version===LEGACY_RULE_VERSION?'2.8':VERSION_ROOMS.get(version)||DEFAULT_ROOM;
  const isKnownRuleVersion=version=>version===LEGACY_RULE_VERSION||VERSION_ROOMS.has(version);
  const scaleRate=(rate,room)=>Math.round(Number(rate)*(Number(normalizeRoom(room))/2)*100)/100;
  const numberOddsForRoom=room=>Object.freeze(BASE_NUMBER_ODDS.map((_,i)=>Rules.fixedOdds(normalizeRoom(room),String(i))));
  const oddsForRoom=room=>Object.freeze(Object.fromEntries(Object.keys(BASE_ODDS).map(key=>[key,Rules.fixedOdds(normalizeRoom(room),key)])));
  const numberOdds=numberOddsForRoom(DEFAULT_ROOM),odds=oddsForRoom(DEFAULT_ROOM),legacyOdds=LEGACY_ODDS;
  const selections=new Set([...Object.keys(BASE_ODDS),...BASE_NUMBER_ODDS.map((_,i)=>String(i))]);
  const standard=new Set(['大','小','单','双','大单','大双','小单','小双']);
  const limitFor=(s,room=DEFAULT_ROOM)=>Rules.limitFor(normalizeRoom(room),s);
  function oddsFor(selection,versionOrRoom=RULE_VERSION){
    const legacy=versionOrRoom===LEGACY_RULE_VERSION;
    const room=ROOM_SET.has(String(versionOrRoom))?String(versionOrRoom):roomFromRuleVersion(versionOrRoom);
    if(ROOM_SET.has(String(versionOrRoom))||versionOrRoom===ruleVersionFor(room))return Rules.fixedOdds(room,selection);
    if(/^\d{1,2}$/.test(selection))return legacy?BASE_NUMBER_ODDS[Number(selection)]:scaleRate(BASE_NUMBER_ODDS[Number(selection)],room);
    return legacy?LEGACY_ODDS[selection]:scaleRate(BASE_ODDS[selection],room);
  }
  const specialRateForRoom=room=>({'1.8':1.8,'1.88':1.88,'2.0':1.6,'2.8':1,'3.2':1})[normalizeRoom(room)];
  const money=n=>{const cents=Math.round(Number(n)*100);if(!Number.isFinite(Number(n))||!Number.isSafeInteger(cents)||cents<0)throw Error('积分数值无效');return cents;};
  function parseCommands(raw){
    const text=String(raw||'').trim();
    if(!text)return [];
    if(text.length>120)return null;
    const parts=text.replace(/\s*([:：])\s*/g,'$1').split(/[\s,，;；|｜]+/).filter(Boolean);
    if(!parts.length||parts.length>44)return null;
    const named=/^(大单|大双|小单|小双|极大|极小|对子|顺子|豹子|大|小|单|双|龙|虎|豹|和)(?:押)?[:：]?(\d{1,6})$/;
    const numeric=/^(\d{1,2})(?:(?:押|点)[:：]?|[:：])(\d{1,6})$/;
    const reversed=/^(\d{1,6})(大单|大双|小单|小双|极大|极小|对子|顺子|豹子|大|小|单|双|龙|虎|豹|和)$/;
    const commands=[];
    for(const part of parts){
      let match=part.match(named),selection,amount;
      if(match){selection=match[1];amount=Number(match[2]);}
      else if((match=part.match(numeric))){selection=String(Number(match[1]));amount=Number(match[2]);}
      else if((match=part.match(reversed))){selection=match[2];amount=Number(match[1]);}
      if(!selections.has(selection)||!Number.isInteger(amount)||amount<1||amount>100000)return null;
      commands.push({selection,amount});
    }
    return commands;
  }
  function normalizeDraw(raw,version=RULE_VERSION){
    if(!raw||!/^\d{1,24}$/.test(String(raw.issue||'')))return null;
    const balls=Array.isArray(raw.balls)?raw.balls:Array.isArray(raw.numbers)?raw.numbers:[];
    if(balls.length!==3||balls.some(n=>n===null||n===''||!Number.isInteger(Number(n))||Number(n)<0||Number(n)>9))return null;
    const values=balls.map(Number),sum=values.reduce((a,b)=>a+b,0),sorted=[...values].sort((a,b)=>a-b),unique=new Set(values).size;
    if(raw.sum!==undefined&&raw.sum!==null&&raw.sum!==''&&Number(raw.sum)!==sum)return null;
    const size=sum>=14?'大':'小',parity=sum%2?'单':'双';
    const straight=sorted[1]-sorted[0]===1&&sorted[2]-sorted[1]===1||(version!==LEGACY_RULE_VERSION&&['0,1,9','0,8,9'].includes(sorted.join(',')));
    const dragonTiger=version===LEGACY_RULE_VERSION?(values[0]>values[2]?'龙':values[0]<values[2]?'虎':'豹'):['龙','虎','豹'][sum%3];
    return {issue:String(raw.issue),balls:values,sum,size,parity,combination:size+parity,extreme:sum<=5?'极小':sum>=22?'极大':'',dragonTiger,shape:unique===1?'豹子':unique===2?'对子':straight?'顺子':'杂六',date:String(raw.date||'').slice(0,32),time:String(raw.time||'').slice(0,32),drawAt:String(raw.drawAt||'').slice(0,40)};
  }
  function payoutRate(selection,draw,room,legacy=false){
    const outcomes=new Set([String(draw.sum),draw.size,draw.parity,draw.combination,draw.extreme,draw.dragonTiger,draw.shape,...(draw.dragonTiger==='豹'?['和']:[])]);
    if(!outcomes.has(selection))return 0;
    const special=[13,14].includes(draw.sum);
    const refund=legacy?standard.has(selection)&&(special||['豹子','对子','顺子'].includes(draw.shape)):special&&['小单','大双'].includes(selection);
    if(refund)return 1;
    if(!legacy&&special&&['大','小','单','双'].includes(selection))return scaleRate(1.6,room);
    return oddsFor(selection,legacy?LEGACY_RULE_VERSION:OLD_ROOM_RULE_VERSIONS[room]);
  }
  function maxPotential(requests,room=DEFAULT_ROOM){
    const normalizedRoom=normalizeRoom(room);
    if(!Array.isArray(requests)||!requests.length)return {payout:0,net:0};
    const stake=requests.reduce((sum,item)=>sum+Number(item.amount||0),0);let maximum=0;
    for(let a=0;a<10;a++)for(let b=0;b<10;b++)for(let c=0;c<10;c++){
      const payout=Rules.quotePeriod(normalizedRoom,requests,[a,b,c]).paidCents/100;
      if(payout>maximum)maximum=payout;
    }
    return {payout:maximum,net:maximum-stake};
  }
  function validatePotential(requests,room=DEFAULT_ROOM){
    return Rules.validateOrders(normalizeRoom(room),requests);
  }
  function normalizeBet(b){
    if(!b||typeof b.id!=='string'||!b.id||b.id.length>100||!/^\d{1,24}$/.test(String(b.issue||''))||!selections.has(b.selection)||!Number.isInteger(b.amount)||b.amount<1||b.amount>100000)return null;
    const ruleVersion=b.ruleVersion||LEGACY_RULE_VERSION;
    if(!isKnownRuleVersion(ruleVersion))throw Error('存在未知规则版本的记录，请勿重置积分并联系客服核对');
    const room=ruleVersion===LEGACY_RULE_VERSION?'2.8':normalizeRoom(b.room||roomFromRuleVersion(ruleVersion));
    if(ruleVersion!==LEGACY_RULE_VERSION&&roomFromRuleVersion(ruleVersion)!==room)throw Error('存在倍场与规则不一致的记录，请联系客服核对');
    const status=['pending','won','lost'].includes(b.status)?b.status:'pending';
    let payout=0;try{payout=status==='won'?money(b.payout||0)/100:0;}catch{return null;}
    return {id:b.id,issue:String(b.issue),selection:b.selection,amount:b.amount,room,ruleVersion,odds:oddsFor(b.selection,ruleVersion),status,payout,isRefund:status==='won'&&Boolean(b.isRefund),placedAt:String(b.placedAt||'').slice(0,40),result:String(b.result||'').slice(0,80)};
  }
  function normalizeAccount(raw){
    let balance=10000;try{if(raw?.balance!==undefined&&raw.balance!==null)balance=money(raw.balance)/100;}catch{}
    const seen=new Set(),bets=(Array.isArray(raw?.bets)?raw.bets:[]).map(normalizeBet).filter(b=>b&&!seen.has(b.id)&&Boolean(seen.add(b.id)));
    const pending=bets.filter(b=>b.status==='pending'),completed=bets.filter(b=>b.status!=='pending').slice(0,120);
    return {balance,bets:[...pending,...completed],updatedAt:String(raw?.updatedAt||'').slice(0,40)};
  }
  function place(raw,requests,issue,batchId,at,room=DEFAULT_ROOM){
    const account=normalizeAccount(raw),normalizedRoom=normalizeRoom(room);
    if(!/^\d{1,24}$/.test(String(issue))||typeof batchId!=='string'||!batchId||batchId.length>80)throw Error('期号或请求标识无效');
    if(!Array.isArray(requests)||!requests.length||requests.length>44||requests.some(r=>!r||!selections.has(r.selection)||!Number.isInteger(r.amount)||r.amount<1||r.amount>100000))throw Error('每项积分需为 1–100,000 的整数');
    const ids=requests.map((_,i)=>batchId+':'+i),existing=account.bets.filter(b=>ids.includes(b.id));
    if(existing.length){if(existing.length===requests.length&&requests.every((r,i)=>existing.some(b=>b.id===ids[i]&&b.issue===String(issue)&&b.selection===r.selection&&b.amount===r.amount&&b.room===normalizedRoom)))return account;throw Error('请求标识已使用');}
    const prior=account.bets.filter(b=>b.issue===String(issue)&&b.room===normalizedRoom),grouped=new Map();
    [...prior,...requests].forEach(r=>grouped.set(r.selection==='和'?'豹':r.selection,(grouped.get(r.selection==='和'?'豹':r.selection)||0)+r.amount));
    if(prior.some(b=>b.ruleVersion!==ruleVersionFor(normalizedRoom)))throw Error('本期已按旧规则录取，请等待下一期使用新规则');
    if(account.bets.filter(b=>b.status==='pending').length+requests.length>1000)throw Error('待开奖记录较多，请等待结算后再试');
    validatePotential([...prior.map(item=>({selection:item.selection,amount:item.amount})),...requests],normalizedRoom);
    const total=requests.reduce((n,r)=>n+money(r.amount),0),balance=money(account.balance);
    if(total>balance)throw Error('积分不足');
    const ruleVersion=ruleVersionFor(normalizedRoom);
    const placed=requests.map((r,i)=>({id:ids[i],issue:String(issue),selection:r.selection,amount:r.amount,room:normalizedRoom,ruleVersion,odds:oddsFor(r.selection,ruleVersion),status:'pending',payout:0,isRefund:false,placedAt:at,result:''}));
    return normalizeAccount({balance:(balance-total)/100,bets:[...placed,...account.bets],updatedAt:at});
  }
  function settle(raw,draws){
    const account=normalizeAccount(raw),byIssue=new Map(draws.map(d=>normalizeDraw(d)).filter(Boolean).map(d=>[d.issue,d]));
    const issuePayout=new Map();account.bets.filter(b=>b.ruleVersion!==LEGACY_RULE_VERSION&&b.status!=='pending').forEach(b=>{const key=b.issue+'|'+b.room;issuePayout.set(key,(issuePayout.get(key)||0)+money(b.payout));});
    let payout=0,stake=0,count=0;const batches=new Map();
    for(const bet of account.bets){
      if(bet.status!=='pending')continue;const rawDraw=byIssue.get(bet.issue);if(!rawDraw)continue;
      const legacy=bet.ruleVersion===LEGACY_RULE_VERSION,draw=legacy?normalizeDraw(rawDraw,LEGACY_RULE_VERSION):rawDraw;
      const modern=bet.ruleVersion===ruleVersionFor(bet.room);
      const quote=modern?Rules.quotePeriod(bet.room,account.bets.filter(b=>b.issue===bet.issue&&b.room===bet.room&&b.ruleVersion===bet.ruleVersion).map(b=>({selection:b.selection,amount:b.amount})),draw.balls):null;
      const quoted=quote?Rules.payoutRate(bet.room,bet.selection,quote.draw,quote.totals):null;
      const rate=quoted?quoted.rate:payoutRate(bet.selection,draw,bet.room,legacy),won=rate>0;
      const special=[13,14].includes(draw.sum),refund=quoted?quoted.refund:won&&(legacy?standard.has(bet.selection)&&(special||['豹子','对子','顺子'].includes(draw.shape)):special&&['小单','大双'].includes(bet.selection));
      let paid=won?Math.round(money(bet.amount)*rate):0;
      if(!legacy){const payoutKey=bet.issue+'|'+bet.room;paid=Math.min(paid,Math.max(0,100000000-(issuePayout.get(payoutKey)||0)));issuePayout.set(payoutKey,(issuePayout.get(payoutKey)||0)+paid);}
      bet.status=won?'won':'lost';bet.isRefund=refund;bet.payout=paid/100;
      bet.result=draw.balls.join('+')+'='+draw.sum;payout+=money(bet.payout);stake+=money(bet.amount);count++;
      const cut=bet.id.lastIndexOf(':'),batchId=cut>0?bet.id.slice(0,cut):bet.id,key=bet.issue+'|'+bet.room+'|'+batchId;
      const batch=batches.get(key)||{issue:bet.issue,room:bet.room,ruleVersion:bet.ruleVersion,batchId,bet:0,win:0};batch.bet+=bet.amount;batch.win+=bet.payout;batches.set(key,batch);
    }
    const balance=money(account.balance)+payout;if(!Number.isSafeInteger(balance))throw Error('积分超出可保存范围');
    account.balance=balance/100;
    return {account:normalizeAccount(account),count,payout:payout/100,net:(payout-stake)/100,batches:[...batches.values()]};
  }
  function editQuickCommand(value,key){
    const text=String(value||'').slice(0,120);
    if(key==='clear')return '';
    if(key==='backspace')return text.slice(0,-1);
    if(key==='space')return text.trimEnd()+(text.trim()?' ':'');
    if(/^\d$/.test(key))return (text+key).slice(0,120);
    const selection=String(key).replace(/^pick:/,'');
    if(!String(key).startsWith('pick:')||!selections.has(selection))return text;
    const prefix=text.trimEnd();
    const next=prefix+(prefix?' ':'')+selection+(/^\d+$/.test(selection)?'点':'');
    return next.length<=120?next:text;
  }
  return Object.freeze({ROOMS,DEFAULT_ROOM,ROOM_RULE_VERSIONS,RULE_VERSION,LEGACY_RULE_VERSION,numberOdds,odds,legacyOdds,selections,normalizeRoom,ruleVersionFor,roomFromRuleVersion,isKnownRuleVersion,numberOddsForRoom,oddsForRoom,oddsFor,specialRateForRoom,limitFor,maxPotential,validatePotential,parseCommands,editQuickCommand,normalizeDraw,normalizeBet,normalizeAccount,place,settle});
});
