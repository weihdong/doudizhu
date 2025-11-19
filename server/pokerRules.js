// server/pokerRules.js
const _ = require('lodash');

// 牌值映射
const VALUE_MAP = {
    '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, 
    'J': 11, 'Q': 12, 'K': 13, 'A': 14, '2': 15, 'Black': 16, 'Red': 17
};

// 牌型枚举
const TYPES = {
    SINGLE: 'single',         // 单张
    PAIR: 'pair',             // 对子
    TRIPLE: 'triple',         // 三张
    TRIPLE_WITH_ONE: 'triple_one', // 三带一
    TRIPLE_WITH_PAIR: 'triple_pair', // 三带二
    STRAIGHT: 'straight',     // 顺子
    BOMB: 'bomb',             // 炸弹
    ROCKET: 'rocket',         // 王炸
    INVALID: 'invalid'        // 不合法
};

function parseCards(cards) {
    return cards.map(c => ({ ...c, val: VALUE_MAP[c.rank] })).sort((a, b) => a.val - b.val);
}

// 分析牌型
function analyzeType(cards) {
    const len = cards.length;
    if (len === 0) return { type: TYPES.INVALID };

    const sorted = parseCards(cards);
    const values = sorted.map(c => c.val);
    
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

    // 5. 三张
    if (len === 3 && uniqueVals.length === 1) return { type: TYPES.TRIPLE, rank: values[0] };

    // 6. 三带一 (4张)
    if (len === 4) {
        const threeVal = uniqueVals.find(v => counts[v] === 3);
        if (threeVal) return { type: TYPES.TRIPLE_WITH_ONE, rank: threeVal };
    }

    // 7. 三带二 (5张)
    if (len === 5) {
        const threeVal = uniqueVals.find(v => counts[v] === 3);
        const twoVal = uniqueVals.find(v => counts[v] === 2);
        if (threeVal && twoVal) return { type: TYPES.TRIPLE_WITH_PAIR, rank: threeVal };
    }

    // 8. 顺子 (5张起，不能含2和王)
    if (len >= 5 && uniqueVals.length === len) {
        const max = values[len - 1];
        const min = values[0];
        if (max < 15 && (max - min === len - 1)) {
            return { type: TYPES.STRAIGHT, rank: min };
        }
    }

    return { type: TYPES.INVALID };
}

// 比牌逻辑
function canBeat(lastHand, newCards) {
    const newAnalysis = analyzeType(newCards);
    if (newAnalysis.type === TYPES.INVALID) return false;
    
    // 没人出过或者自己出的，只要合法就行
    if (!lastHand) return true;

    // 1. 王炸无敌
    if (newAnalysis.type === TYPES.ROCKET) return true;
    if (lastHand.type === TYPES.ROCKET) return false;

    // 2. 炸弹管普通
    if (newAnalysis.type === TYPES.BOMB && lastHand.type !== TYPES.BOMB) return true;

    // 3. 同类型比较
    if (newAnalysis.type === lastHand.type) {
        if (newAnalysis.type === TYPES.STRAIGHT && newCards.length !== lastHand.length) return false;
        return newAnalysis.rank > lastHand.rank;
    }

    return false;
}

module.exports = { analyzeType, canBeat, TYPES };