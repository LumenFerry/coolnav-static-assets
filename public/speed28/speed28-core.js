(function (scope) {
  'use strict';
  const ROOMS=Object.freeze(['2.0','2.8','3.2']),DEFAULT_ROOM='2.0',ROOM_SET=new Set(ROOMS);
  const RULE_VERSION='speed28-2.0-v1';
  const ROOM_RULE_VERSIONS=Object.freeze({'2.0':RULE_VERSION,'2.8':'speed28-2.8-v1','3.2':'speed28-3.2-v1'});
  const VERSION_ROOMS=new Map(Object.entries(ROOM_RULE_VERSIONS).map(([room,version])=>[version,room]));
  const NUMBER_ODDS_BASE=Object.freeze([488,128,88,58,48,38,28,18,15,15,14,13,12,11,11,12,13,14,15,15,18,28,38,48,58,88,128,488]);
  const BASE_ODDS=Object.freeze({ 大:2, 小:2, 单:2, 双:2, 大单:4.2, 大双:4.6, 小单:4.6, 小双:4.2, 极大:15, 龙:2.85, 虎:2.85, 豹:2.85, 极小:15, 豹子:66, 顺子:15, 对子:3 });
  const MAX_WIN=500000,MAX_NET_WIN=50000,INITIAL_BALANCE = 10000;
  const normalizeRoom=value=>ROOM_SET.has(String(value))?String(value):DEFAULT_ROOM;
  const ruleVersionFor=room=>ROOM_RULE_VERSIONS[normalizeRoom(room)];
  const roomFromRuleVersion=version=>VERSION_ROOMS.get(version)||DEFAULT_ROOM;
  const isKnownRuleVersion=version=>VERSION_ROOMS.has(version);
  const scaleRate=(rate,room)=>Math.round(Number(rate)*(Number(normalizeRoom(room))/2)*100)/100;
  const numberOddsForRoom=room=>Object.freeze(NUMBER_ODDS_BASE.map(rate=>scaleRate(rate,room)));
  const oddsForRoom=room=>Object.freeze(Object.fromEntries(Object.entries(BASE_ODDS).map(([key,rate])=>[key,scaleRate(rate,room)])));
  const specialRateForRoom=room=>scaleRate(1.6,room);
  const NUMBER_ODDS=numberOddsForRoom(DEFAULT_ROOM),ODDS=Object.freeze({...oddsForRoom(DEFAULT_ROOM),...Object.fromEntries(NUMBER_ODDS.map((rate,i)=>[String(i),rate]))});
  const limitFor=key=>['大','小','单','双'].includes(key)?100000:['大单','大双','小单','小双'].includes(key)?30000:['0','27'].includes(key)?1000:['1','26','豹子'].includes(key)?2000:['2','25'].includes(key)?5000:key==='对子'?3000:10000;
  const cents = value => {
    const n = Number(value), scaled = Math.round(n * 100);
    if (!Number.isFinite(n) || !Number.isSafeInteger(scaled)) throw new Error('积分数值无效');
    return scaled;
  };
  function formatResult(numbers,legacy=false) {
    if (!Array.isArray(numbers) || numbers.length !== 3 || numbers.some(n => !Number.isInteger(n) || n < 0 || n > 9)) throw new Error('开奖号码无效');
    const sum = numbers.reduce((a,b) => a+b,0), sorted = [...numbers].sort((a,b) => a-b);
    const size = sum >= 14 ? '大' : '小', parity = sum % 2 ? '单' : '双';
    const relation = legacy?(numbers[0] > numbers[2] ? '龙' : numbers[0] < numbers[2] ? '虎' : '豹'):['龙','虎','豹'][sum%3];
    const straight=sorted[1]===sorted[0]+1&&sorted[2]===sorted[1]+1||(!legacy&&['0,1,9','0,8,9'].includes(sorted.join(',')));
    const shape = new Set(numbers).size === 1 ? '豹子' : new Set(numbers).size === 2 ? '对子' : straight ? '顺子' : '';
    return { numbers:[...numbers], sum, size, parity, relation, shape, combination:size+parity, extreme:sum <= 5 ? '极小' : sum >= 22 ? '极大' : '' };
  }
  function oddsFor(key,room=DEFAULT_ROOM){
    if(Object.hasOwn(BASE_ODDS,key))return scaleRate(BASE_ODDS[key],room);
    if(/^\d+$/.test(String(key))&&Number(key)>=0&&Number(key)<=27)return scaleRate(NUMBER_ODDS_BASE[Number(key)],room);
    return undefined;
  }
  function outcomeSet(result){return new Set([String(result.sum),result.size,result.parity,result.combination,result.relation,result.shape,result.extreme].filter(Boolean));}
  function payoutRate(key,result,room){
    const outcomes=outcomeSet(result);if(!outcomes.has(key))return 0;
    const special=[13,14].includes(result.sum);
    if(special&&['小单','大双'].includes(key))return 1;
    if(special&&['大','小','单','双'].includes(key))return scaleRate(1.6,room);
    return oddsFor(key,room)||0;
  }
  function maxPotential(bets,room=DEFAULT_ROOM){
    const stake=bets.reduce((sum,item)=>sum+Number(item.amount||0),0);let maximum=0;
    for(let a=0;a<10;a++)for(let b=0;b<10;b++)for(let c=0;c<10;c++){
      const result=formatResult([a,b,c]);
      const payout=bets.reduce((sum,item)=>sum+Math.round(cents(item.amount)*payoutRate(item.key,result,room))/100,0);
      if(payout>maximum)maximum=payout;
    }
    return {payout:maximum,net:maximum-stake};
  }
  function validatePotential(bets,room=DEFAULT_ROOM){
    const potential=maxPotential(bets,room);
    if(potential.payout>MAX_WIN||potential.net>MAX_NET_WIN)throw new Error('当前组合最高可能净赢超过 50,000 积分，请减少下注金额');
    return potential;
  }
  function normalizeAccount(raw) {
    let balance;
    try { balance = cents(raw?.balance); } catch { balance = INITIAL_BALANCE * 100; }
    if (raw?.balance == null || balance < 0) balance = INITIAL_BALANCE * 100;
    const history = [];
    for (const item of Array.isArray(raw?.history) ? raw.history : []) {
      try {
        if (!item || typeof item !== 'object' || item.net == null) continue;
        const ruleVersion=isKnownRuleVersion(item.ruleVersion)?item.ruleVersion:'legacy',room=ruleVersion==='legacy'?DEFAULT_ROOM:normalizeRoom(item.room||roomFromRuleVersion(ruleVersion));
        const result = formatResult(item.numbers,ruleVersion==='legacy'), net = cents(item.net)/100;
        history.push({ id:String(item.id || 'legacy-'+history.length).slice(0,100), ruleVersion,room,...result, label:result.shape || result.combination, net, total:Number.isFinite(item.total) ? item.total : null, payout:Number.isFinite(item.payout) ? item.payout : null, time:typeof item.time === 'string' ? item.time.slice(0,64) : '' });
        if (history.length >= 100) break;
      } catch { /* Invalid legacy entries must not prevent valid records from loading. */ }
    }
    return { balance:balance/100, history, revision:Number.isSafeInteger(raw?.revision) ? raw.revision : 0 };
  }
  function snapshot(selections,room=DEFAULT_ROOM) {
    const normalizedRoom=normalizeRoom(room);
    const bets = Array.from(selections, ([key,item]) => {
      const amount = Number(item.amount);
      if (!Object.hasOwn(ODDS,key) || !Number.isSafeInteger(amount) || amount < 1 || amount > limitFor(key)) throw new Error('选择的玩法或积分超出限额');
      return Object.freeze({ key, amount, odds:oddsFor(key,normalizedRoom),room:normalizedRoom,ruleVersion:ruleVersionFor(normalizedRoom) });
    });
    if (!bets.length) throw new Error('请先选择至少一个玩法');
    if (new Set(bets.map(item=>item.key)).size !== bets.length) throw new Error('重复的玩法');
    if(bets.reduce((sum,item)=>sum+item.amount,0)>300000)throw new Error('单期总额不能超过 300,000 积分');
    validatePotential(bets,normalizedRoom);
    return Object.freeze(bets);
  }
  function settle(raw, bets, numbers, id, time, room=DEFAULT_ROOM) {
    const account = normalizeAccount(raw), normalizedRoom=normalizeRoom(room);
    const existing = account.history.find(item => item.id === id && item.room===normalizedRoom);
    if (existing) return { account, record:existing };
    if (typeof id !== 'string' || !id || id.length > 100) throw new Error('回合标识无效');
    const locked = snapshot(bets.map(item => [item.key,item]),normalizedRoom), result = formatResult(numbers), outcomes = outcomeSet(result);
    const total = locked.reduce((sum,item) => sum+item.amount,0);
    if (cents(total) > cents(account.balance)) throw new Error('积分不足，请减少选择');
    const payoutCents = locked.reduce((sum,item) => sum+(outcomes.has(item.key)?Math.round(cents(item.amount)*payoutRate(item.key,result,normalizedRoom)):0),0);
    const balanceCents = cents(account.balance)-cents(total)+payoutCents;
    if (!Number.isSafeInteger(balanceCents) || balanceCents < 0) throw new Error('积分超出安全范围');
    const record = { id,ruleVersion:ruleVersionFor(normalizedRoom),room:normalizedRoom, ...result, label:result.shape || result.combination, total, payout:payoutCents/100, net:(payoutCents-cents(total))/100, time:String(time || '').slice(0,64) };
    return { account:{ balance:balanceCents/100, history:[record,...account.history].slice(0,100), revision:account.revision+1 }, record };
  }
  const api = Object.freeze({ ROOMS,DEFAULT_ROOM,ROOM_RULE_VERSIONS,RULE_VERSION,ODDS,NUMBER_ODDS,NUMBER_ODDS_BASE,limitFor,normalizeRoom,ruleVersionFor,roomFromRuleVersion,isKnownRuleVersion,oddsFor,oddsForRoom,numberOddsForRoom,specialRateForRoom,maxPotential,validatePotential,INITIAL_BALANCE,formatResult,normalizeAccount,snapshot,settle });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else scope.NGSpeed28Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
