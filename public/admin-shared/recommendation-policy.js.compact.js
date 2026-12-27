(function () {
    var exports = {};
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.canonicalRecommendationText = canonicalRecommendationText;
    exports.recommendationComparable = recommendationComparable;
    exports.isGlobalRecommendationName = isGlobalRecommendationName;
    exports.isAllowedRecommendationName = isAllowedRecommendationName;
    exports.findRecommendationBlacklistKeyword = findRecommendationBlacklistKeyword;
    const TRADITIONAL_CHARACTERS = {
        馳: '驰', 貫: '贯', 滿: '满', 雲: '云', 頂: '顶', 傳: '传', 門: '门', 熱: '热',
        國: '国', 際: '际', 體: '体', 娛: '娱', 樂: '乐', 開: '开', 東: '东', 會: '会',
        時: '时', 賽: '赛', 華: '华', 愛: '爱', 遊: '游', 戲: '戏', 蘭: '兰', 魚: '鱼', 無: '无', 領: '领',
        騰: '腾', 號: '号', 億: '亿', 萬: '万', 財: '财', 賞: '赏', 凱: '凯', 極: '极',
    };
    const BLACKLIST_ALIASES = {
        保时捷: ['保时倢', 'porsche', 'baoshijie'],
        奔驰: ['梅赛德斯', 'mercedes', 'benz'],
        大满贯: ['ng满贯'],
        云顶: ['云ding', 'yunding'],
    };
    const SHORT_BRANDS = {
        ng: ['ng娱乐', 'ng体育', 'ng国际', 'ng集团', 'ng28娱乐', 'ng28', 'ng扑克', 'ngpoker', 'ng电子', 'ng视讯', 'ng棋牌', 'ng彩票', 'ng电竞', 'ng新台'],
        c7: ['c7娱乐', 'c7国际', 'c7体育', 'c7电子'],
    };
    const PROMOTION_SUFFIX = /^(?:注册送|注册|首存|送|新台|开业|盛大|已开|开放|开启|筹备|预热|新人|大水|必红|必火|充值|返|反|领|周年|扶持|优惠|周期|推荐|站长|满点|火爆|[0-9])/u;
    const keywordCache = new Map();
    function isBrandSuffix(value) {
        const suffix = value.replace(/^(?:(?:平台|官网|官方|直营)){1,2}/u, '');
        return !suffix || PROMOTION_SUFFIX.test(suffix);
    }
    function codePoint(raw, radix, original) {
        const point = Number.parseInt(raw, radix);
        return Number.isInteger(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : original;
    }
    function canonicalRecommendationText(value) {
        let text = String(value ?? '').replace(/\0/g, '').normalize('NFKC');
        for (let depth = 0; depth < 4; depth += 1) {
            const next = text
                .replace(/&#x([0-9a-f]{1,6});?/giu, (raw, number) => codePoint(number, 16, raw))
                .replace(/&#([0-9]{1,7});?/gu, (raw, number) => codePoint(number, 10, raw))
                .replace(/\\u\{([0-9a-f]{1,6})\}/giu, (raw, number) => codePoint(number, 16, raw))
                .replace(/\\u([0-9a-f]{4})/giu, (raw, number) => codePoint(number, 16, raw))
                .replace(/\\x([0-9a-f]{2})/giu, (raw, number) => codePoint(number, 16, raw))
                .replace(/&(amp|colon|sol|period|commat|num|semi);/giu, (raw, name) => ({ amp: '&', colon: ':', sol: '/', period: '.', commat: '@', num: '#', semi: ';' })[String(name).toLowerCase()] || raw);
            try {
                const decoded = decodeURIComponent(next);
                if (decoded === text) {
                    text = next;
                    break;
                }
                text = decoded;
            }
            catch {
                text = next;
                break;
            }
        }
        return text.normalize('NFKC').replace(/[馳貫滿雲頂傳門熱國際體娛樂開東會時賽華愛遊戲蘭魚無領騰號億萬財賞凱極]/gu, character => TRADITIONAL_CHARACTERS[character]);
    }
    function recommendationComparable(value) {
        return canonicalRecommendationText(value).toLowerCase().replace(/[\p{M}\p{P}\p{S}\p{Z}\p{C}]+/gu, '');
    }
    function compiledKeywords(keywords) {
        const bounded = Array.isArray(keywords) ? keywords.slice(0, 200).map(value => String(value).slice(0, 40)) : [];
        const key = JSON.stringify(bounded), cached = keywordCache.get(key);
        if (cached)
            return cached;
        const result = [...new Set(bounded.map(recommendationComparable).filter(Boolean))];
        if (keywordCache.size >= 64)
            keywordCache.delete(keywordCache.keys().next().value || '');
        keywordCache.set(key, result);
        return result;
    }
    function isGlobalRecommendationName(value) {
        const name = recommendationComparable(value);
        return name === '豪门国际' || name.includes('热播');
    }
    function isAllowedRecommendationName(value, keywords) {
        if (isGlobalRecommendationName(value))
            return true;
        const name = recommendationComparable(value).replace(/^(?:(?:新台|官网|官方|推荐|直营|打的就是)){1,3}/u, '');
        if (!name)
            return false;
        return compiledKeywords(keywords).some(keyword => {
            if (name === keyword)
                return true;
            const short = SHORT_BRANDS[keyword];
            if (short) {
                if (name.startsWith(keyword) && isBrandSuffix(name.slice(keyword.length)))
                    return true;
                return short.some(brand => name.startsWith(brand) && isBrandSuffix(name.slice(brand.length)));
            }
            return name.startsWith(keyword) || (keyword !== 'ng' && name.startsWith('ng' + keyword));
        });
    }
    function findRecommendationBlacklistKeyword(value, keywords) {
        const text = recommendationComparable(value);
        const skeleton = text.replace(/[@4]/g, 'a').replace(/8/g, 'b').replace(/3/g, 'e').replace(/[1!|]/g, 'i').replace(/0/g, 'o').replace(/[5$]/g, 's').replace(/[7+]/g, 't');
        const source = Array.isArray(keywords) ? keywords.slice(0, 200) : [];
        const comparableKeywords = compiledKeywords(source);
        for (const keyword of comparableKeywords) {
            const aliases = [keyword, ...(BLACKLIST_ALIASES[keyword] || [])].map(recommendationComparable);
            if (aliases.some(alias => alias && (text.includes(alias) || alias.length >= 4 && skeleton.includes(alias.replace(/4/g, 'a').replace(/8/g, 'b').replace(/3/g, 'e').replace(/1/g, 'i').replace(/0/g, 'o').replace(/5/g, 's').replace(/7/g, 't'))))) {
                return source.find(original => recommendationComparable(original) === keyword) || keyword;
            }
        }
        return '';
    }
    window.NGRecommendationPolicy = Object.freeze(exports);
})();
