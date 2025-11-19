// server/pokerRules.js
const _ = require('lodash');

// 牌值映射：3-13, A=14, 2=15, 小王=16, 大王=17
const VALUE_MAP = {
    '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10,
    'J': 11, 'Q': 12, 'K': 13, 'A': 14, '2': 15, 'Black': 16, 'Red': 17
};

// 牌型枚举
const TYPES = {
    SINGLE: 'single', // 单张
    PAIR: 'pair',     // 对子
    TRIPLE: 'triple', // 三张
    TRIPLE_WITH_ONE: 'triple_one', // 三带一
    TRIPLE_WITH_PAIR: 'triple_pair', // 三带二
    STRAIGHT: 'straight', // 顺子 (5张起)
    BOMB: 'bomb',     // 炸弹
    ROCKET: 'rocket', // 王炸
    INVALID: 'invalid' // 不合法
};

// 辅助：将前端传来的牌转换为数值数组并排序
function parseCards(cards) {
    return cards.map(c => ({ ...c, val: VALUE_MAP[c.rank] })).sort((a, b) => a.val - b.val);
}

// 核心：判断牌型和主值
function analyzeType(cards) {
    const len = cards.length;
    if (len === 0) return { type: TYPES.INVALID };

    const sorted = parseCards(cards);
    const values = sorted.map(c => c.val);
    
    // 统计每个点数出现的次数
    const counts = _.countBy(values);
    const uniqueVals = Object.keys(counts).map(Number).sort((a, b) => a - b);
    
    // 1. 王炸
    if (len === 2 && values[0] === 16 && values[1] === 17) return { type: TYPES.ROCKET, rank: 100 };
    
    // 2. 炸弹
    if (len === 4 && uniqueVals.length === 1) return { type: TYPES.BOMB, rank: values[0] };

    // 3. 单张
    if (len === 1) return { type: TYPES.SINGLE, rank: values[0] };

    // 4. 对子
    if (len === 2 && uniqueVals.length === 1) return { type: TYPES.PAIR, rank: values[0] };

    // 5. 三张 (通常不单出，但逻辑上存在)
    if (len === 3 && uniqueVals.length === 1) return { type: TYPES.TRIPLE, rank: values[0] };

    // 6. 三带一
    if (len === 4) {
        // 必须是 3+1
        const threeVal = uniqueVals.find(v => counts[v] === 3);
        if (threeVal) return { type: TYPES.TRIPLE_WITH_ONE, rank: threeVal };
    }

    // 7. 三带二
    if (len === 5) {
        // 必须是 3+2
        const threeVal = uniqueVals.find(v => counts[v] === 3);
        const twoVal = uniqueVals.find(v => counts[v] === 2);
        if (threeVal && twoVal) return { type: TYPES.TRIPLE_WITH_PAIR, rank: threeVal };
    }

    // 8. 顺子 (5张起，必须连续，且不能包含2和王)
    if (len >= 5 && uniqueVals.length === len) {
        const max = values[len - 1];
        const min = values[0];
        // 不能有2(15)及以上
        if (max < 15 && (max - min === len - 1)) {
            return { type: TYPES.STRAIGHT, rank: min }; // 顺子按最小那张比大小
        }
    }

    return { type: TYPES.INVALID };
}

// 核心：能否管上
// lastHand: { type, rank, length } (上一手牌的分析结果)
// newCards: Array (当前出的牌)
function canBeat(lastHand, newCards) {
    // 如果没人出牌(新一轮)，只要牌型合法就行
    const newAnalysis = analyzeType(newCards);
    if (newAnalysis.type === TYPES.INVALID) return false;
    if (!lastHand) return true;

    // 1. 王炸最大
    if (newAnalysis.type === TYPES.ROCKET) return true;
    if (lastHand.type === TYPES.ROCKET) return false;

    // 2. 炸弹管普通牌
    if (newAnalysis.type === TYPES.BOMB && lastHand.type !== TYPES.BOMB) return true;

    // 3. 同牌型比较
    if (newAnalysis.type === lastHand.type) {
        // 顺子需要张数相同
        if (newAnalysis.type === TYPES.STRAIGHT && newCards.length !== lastHand.length) return false;
        
        // 比大小
        return newAnalysis.rank > lastHand.rank;
    }

    return false;
}

module.exports = { analyzeType, canBeat, TYPES };
