(function (root, factory) { if (typeof module === 'object' && module.exports)
    module.exports = factory();
else
    root.NGCanadaRules = factory(); })(typeof window === 'object' ? window : globalThis, function () {
    'use strict';
    const VERSION = 'canada-room-rules-20260927';
    const ROOMS = ['1.8', '1.88', '2.0', '2.8', '3.2'];
    const BASIC = ['大', '小', '单', '双'], COMBINATIONS = ['大单', '小双', '大双', '小单'];
    const RELATIONS = ['龙', '虎', '豹'];
    const NUMBERS = [488, 128, 88, 58, 48, 38, 28, 18, 15, 15, 14, 13, 12, 11, 11, 12, 13, 14, 15, 15, 18, 28, 38, 48, 58, 88, 128, 488];
    const NUMBER_LIMITS = [1000, 2000, 5000, ...Array(22).fill(10000), 5000, 2000, 1000];
    const COMMON = { 极大: 15, 极小: 15, 对子: 3, 顺子: 15, 豹子: 66, 龙: 2.85, 虎: 2.85, 豹: 2.85 };
    const DEFINITIONS = {
        '1.8': { basic: 2, lowCombination: 4.25, highCombination: 4.65, total: 200000, basicLimit: 100000, combinationLimit: 30000, extremeLimit: 10000, relationLimit: 30000, shapeLimits: { 对子: 30000, 顺子: 10000, 豹子: 2000 }, rebate: null },
        '1.88': { basic: 2, lowCombination: 4.25, highCombination: 4.65, total: 200000, basicLimit: 100000, combinationLimit: 30000, extremeLimit: 10000, relationLimit: 60000, shapeLimits: { 对子: 30000, 顺子: 10000, 豹子: 2000 }, rebate: null },
        '2.0': { basic: 2, lowCombination: 4.2, highCombination: 4.6, total: 300000, basicLimit: 100000, combinationLimit: 30000, extremeLimit: 10000, relationLimit: 30000, shapeLimits: { 对子: 30000, 顺子: 10000, 豹子: 2000 }, rebate: null },
        '2.8': { basic: 2.8, lowCombination: 6, highCombination: 6, total: 200000, basicLimit: 100000, combinationLimit: 30000, extremeLimit: 10000, relationLimit: 30000, shapeLimits: { 对子: 10000, 顺子: 5000, 豹子: 2000 }, rebate: null },
        '3.2': { basic: 3.2, lowCombination: 6.5, highCombination: 7, total: 300000, basicLimit: 50000, combinationLimit: 10000, extremeLimit: 5000, relationLimit: 30000, shapeLimits: { 对子: 10000, 顺子: 5000, 豹子: 2000 }, rebate: null },
    };
    const CAP_CENTS = 1000000 * 100;
    function freeze(value) { if (value && typeof value === 'object') {
        Object.values(value).forEach(freeze);
        Object.freeze(value);
    } return value; }
    freeze(DEFINITIONS);
    freeze(NUMBERS);
    freeze(NUMBER_LIMITS);
    freeze(ROOMS);
    class PolicyRequiredError extends Error {
        constructor(policy) { super('规则尚待确认：' + policy); this.code = 'POLICY_REQUIRED'; this.policy = policy; }
    }
    function required(policy) { throw new PolicyRequiredError(policy); }
    function definition(room) { if (!Object.hasOwn(DEFINITIONS, room))
        throw Error('未知倍场'); return DEFINITIONS[room]; }
    function selectionKey(value) {
        const text = String(value);
        if (text === '和')
            return '豹';
        if (/^\d{1,2}$/.test(text) && Number(text) <= 27)
            return String(Number(text));
        if (BASIC.includes(text) || COMBINATIONS.includes(text) || Object.hasOwn(COMMON, text))
            return text;
        throw Error('未知玩法');
    }
    function normalizeOrders(requests) {
        if (!Array.isArray(requests) || !requests.length || requests.length > 1000)
            throw Error('下注记录为空或过多');
        return requests.map(item => {
            if (!item || !Number.isSafeInteger(item.amount) || item.amount < 1 || item.amount > 300000)
                throw Error('下注额必须是有效正整数');
            return { selection: selectionKey(item.selection), amount: item.amount };
        });
    }
    function totalsFor(requests) { return requests.reduce((s, item) => { s.total += item.amount; s.bySelection[item.selection] = (s.bySelection[item.selection] || 0) + item.amount; if (BASIC.includes(item.selection))
        s.basic += item.amount; if (COMBINATIONS.includes(item.selection))
        s.combinations += item.amount; return s; }, { total: 0, basic: 0, combinations: 0, bySelection: Object.create(null) }); }
    function fixedOdds(room, selection) {
        const r = definition(room), s = selectionKey(selection);
        if (/^\d+$/.test(s))
            return NUMBERS[Number(s)];
        if (BASIC.includes(s))
            return r.basic;
        if (['大单', '小双'].includes(s))
            return r.lowCombination;
        if (['大双', '小单'].includes(s))
            return r.highCombination;
        return COMMON[s];
    }
    function limitFor(room, selection, policies = {}) {
        const r = definition(room), s = selectionKey(selection);
        if (/^\d+$/.test(s)) {
            return NUMBER_LIMITS[Number(s)];
        }
        if (BASIC.includes(s))
            return r.basicLimit;
        if (COMBINATIONS.includes(s))
            return r.combinationLimit;
        if (RELATIONS.includes(s))
            return r.relationLimit;
        if (['极大', '极小'].includes(s))
            return r.extremeLimit;
        const shapes = r.shapeLimits || policies.shapeLimits20;
        if (!shapes || !Number.isInteger(shapes[s]) || shapes[s] < 1)
            required('2.0场' + s + '上限');
        return shapes[s];
    }
    function validateOrders(room, requests, policies = {}) {
        const r = definition(room), orders = normalizeOrders(requests), totals = totalsFor(orders);
        if (totals.total > r.total)
            throw Error('超过同用户同倍场同期总注上限 ' + r.total);
        for (const [selection, amount] of Object.entries(totals.bySelection))
            if (amount > limitFor(room, selection, policies))
                throw Error('超过' + selection + '累计限额');
        return { orders, totals };
    }
    function classify(balls) {
        if (!Array.isArray(balls) || balls.length !== 3 || balls.some(n => !Number.isInteger(n) || n < 0 || n > 9))
            throw Error('开奖号码必须是三个0–9整数');
        const numbers = [...balls], sum = numbers.reduce((a, b) => a + b, 0), sorted = [...numbers].sort((a, b) => a - b), unique = new Set(numbers).size;
        const straight = unique === 3 && (sorted[1] === sorted[0] + 1 && sorted[2] === sorted[1] + 1 || ['0,1,9', '0,8,9'].includes(sorted.join(',')));
        const size = sum < 14 ? '小' : '大', parity = sum % 2 ? '单' : '双', shape = unique === 1 ? '豹子' : unique === 2 ? '对子' : straight ? '顺子' : '杂六';
        return { balls: numbers, sum, size, parity, combination: size + parity, shape, extreme: sum <= 5 ? '极小' : sum >= 22 ? '极大' : '', relation: RELATIONS[sum % 3], hasZeroOrNine: numbers.includes(0) || numbers.includes(9) };
    }
    function payoutRate(room, selection, draw, totals, _policies = {}) {
        const s = selectionKey(selection), won = [String(draw.sum), draw.size, draw.parity, draw.combination, draw.shape, draw.extreme, draw.relation].includes(s);
        if (!won)
            return { rate: 0, reason: '未命中', refund: false };
        const special = draw.sum === 13 || draw.sum === 14, basic = BASIC.includes(s), combo = COMBINATIONS.includes(s);
        let rate = fixedOdds(room, s), reason = '常规赔率', refund = false;
        const back = why => ({ rate: 1, reason: why, refund: true });
        if (['1.8', '1.88', '2.0'].includes(room) && special) {
            if (combo)
                return back('13/14命中组合回本');
            if (basic) {
                if (room === '1.8')
                    rate = 1.8;
                else if (room === '2.0')
                    rate = 1.6;
                else
                    rate = totals.total > 50000 ? 1.8 : 1.88;
                reason = '13/14特殊赔率';
            }
        }
        if (room === '2.8' && (basic || combo)) {
            if (special || ['对子', '顺子', '豹子'].includes(draw.shape))
                return back('13/14或特殊形态命中回本');
            const threshold = basic ? 50000 : 30000;
            if ((basic ? totals.basic : totals.combinations) >= threshold) {
                rate = basic ? 2.7 : 5.9;
                reason = '同类累计下注达到降赔门槛';
            }
        }
        if (room === '3.2') {
            if ((basic || combo) && draw.hasZeroOrNine)
                return back('三球含0或9，命中单项/组合回本');
            if ((basic || combo || s === '对子') && special)
                return back('13/14命中单项/组合/对子回本');
        }
        return { rate, reason, refund };
    }
    function quotePeriod(room, requests, balls, policies = {}) {
        const { orders, totals } = validateOrders(room, requests, policies), draw = classify(balls);
        const lines = orders.map(item => {
            const result = payoutRate(room, item.selection, draw, totals, policies), units = Math.round(result.rate * 100);
            const payoutCents = item.amount * units;
            if (!Number.isSafeInteger(payoutCents))
                throw Error('返还金额超出安全范围');
            return { ...item, ...result, payoutCents };
        });
        const grossCents = lines.reduce((sum, line) => sum + line.payoutCents, 0), paidCents = Math.min(grossCents, CAP_CENTS);
        return { version: VERSION, room, draw, totals, lines, grossCents, paidCents, capDeductionCents: grossCents - paidCents, netCents: paidCents - totals.total * 100 };
    }
    function rebateStatus(room) { definition(room); return { enabled: false, status: 'no-rebate' }; }
    return Object.freeze({ VERSION, ROOMS, NUMBERS, NUMBER_LIMITS, DEFINITIONS, CAP_CENTS, PolicyRequiredError, fixedOdds, limitFor, validateOrders, classify, payoutRate, quotePeriod, rebateStatus });
});
