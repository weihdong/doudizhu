// server/index.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const { analyzeType, canBeat, TYPES } = require('./pokerRules');

const app = express();
app.use(cors());
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

// 牌堆生成
const SUITS = ['♠', '♥', '♣', '♦'];
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
function createDeck() {
    let deck = [];
    SUITS.forEach(s => RANKS.forEach(r => deck.push({ suit: s, rank: r })));
    deck.push({ suit: 'JOKER', rank: 'Black' }); // 小王
    deck.push({ suit: 'JOKER', rank: 'Red' });   // 大王
    return deck;
}

// 房间状态
const rooms = {};

io.on('connection', (socket) => {
    console.log('Connected:', socket.id);

    // 1. 加入房间
    socket.on('join', ({ name, roomId }) => {
        if (!rooms[roomId]) {
            rooms[roomId] = {
                id: roomId,
                players: [],
                status: 'waiting',
                deck: [],
                landlordCards: [],
                landlordId: null,
                currentTurn: 0,
                lastHand: null // { playerId, type, rank, length, cards }
            };
        }
        const room = rooms[roomId];
        
        if (room.players.length >= 3) return socket.emit('err', '房间已满');
        
        const player = { id: socket.id, name, hand: [] };
        room.players.push(player);
        socket.join(roomId);

        io.to(roomId).emit('roomUpdate', {
            players: room.players.map(p => ({...p, handCount: p.hand.length})),
            status: room.status
        });

        // 满3人自动发牌 (MVP简化：不叫分，随机地主)
        if (room.players.length === 3) {
            startGame(roomId);
        }
    });

    // 2. 出牌
    socket.on('play', ({ roomId, cards }) => {
        const room = rooms[roomId];
        if (!room || room.status !== 'playing') return;

        const player = room.players[room.currentTurn];
        if (socket.id !== player.id) return;

        // A. 不出 (Pass)
        if (cards.length === 0) {
            // 如果你是首出，或者这一轮都是你自己出的牌，你不能不要
            if (!room.lastHand || room.lastHand.playerId === socket.id) {
                return socket.emit('err', '必须出牌');
            }
            // 广播 Pass
            io.to(roomId).emit('playResult', { playerId: socket.id, cards: [], type: 'PASS' });
            nextTurn(roomId);
            return;
        }

        // B. 出牌校验
        // 校验手牌是否存在
        // (省略严格校验，假设前端传来的牌是合法的子集)
        
        // 规则校验
        let currentHandAnalysis = analyzeType(cards);
        
        // 如果当前牌型不合法
        if (currentHandAnalysis.type === TYPES.INVALID) {
            return socket.emit('err', '牌型不合法');
        }

        // 如果不是首出，需要管住上家
        // 注意：如果上家是自己(其他人都要不起)，则lastHand无效，可以随便出
        let effectiveLastHand = (room.lastHand && room.lastHand.playerId !== socket.id) ? room.lastHand : null;

        if (!canBeat(effectiveLastHand, cards)) {
            return socket.emit('err', '你的牌管不上');
        }

        // C. 出牌成功逻辑
        // 1. 扣除手牌
        player.hand = player.hand.filter(h => !cards.some(c => c.suit === h.suit && c.rank === h.rank));
        
        // 2. 更新最后手牌记录
        room.lastHand = {
            playerId: socket.id,
            type: currentHandAnalysis.type,
            rank: currentHandAnalysis.rank,
            length: cards.length,
            cards: cards
        };

        // 3. 广播
        io.to(roomId).emit('playResult', {
            playerId: socket.id,
            cards: cards,
            type: currentHandAnalysis.type,
            remainCount: player.hand.length
        });

        // 4. 胜利判定
        if (player.hand.length === 0) {
            io.to(roomId).emit('gameOver', { winner: player.name, winnerId: player.id });
            room.status = 'waiting';
            room.players = []; // 简单重置：踢出所有人或重置状态
        } else {
            nextTurn(roomId);
        }
    });
});

function startGame(roomId) {
    const room = rooms[roomId];
    room.status = 'playing';
    room.lastHand = null;
    
    // 洗牌
    const deck = createDeck().sort(() => Math.random() - 0.5);
    
    // 发牌 (每人17张，留3张)
    for(let i=0; i<3; i++) {
        room.players[i].hand = deck.slice(i*17, (i+1)*17);
    }
    room.landlordCards = deck.slice(51);

    // 随机地主
    room.currentTurn = Math.floor(Math.random() * 3);
    room.landlordId = room.players[room.currentTurn].id;
    
    // 地主拿底牌
    room.players[room.currentTurn].hand.push(...room.landlordCards);

    // 排序每个人手牌并发送私有数据
    room.players.forEach(p => {
        p.hand.sort((a,b) => {
            const va = require('./pokerRules').parseCards([a])[0].val;
            const vb = require('./pokerRules').parseCards([b])[0].val;
            return vb - va; // 降序
        });
        
        io.to(p.id).emit('gameStart', {
            hand: p.hand,
            landlordId: room.landlordId,
            landlordCards: room.landlordCards,
            turn: room.players[room.currentTurn].id,
            players: room.players.map(pl => ({ id: pl.id, name: pl.name, count: pl.hand.length }))
        });
    });
}

function nextTurn(roomId) {
    const room = rooms[roomId];
    room.currentTurn = (room.currentTurn + 1) % 3;
    io.to(roomId).emit('turnChange', room.players[room.currentTurn].id);
}

server.listen(3001, () => console.log('DDZ Server on 3001'));
