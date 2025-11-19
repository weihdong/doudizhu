// server/index.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const { analyzeType, canBeat, TYPES } = require('./pokerRules');

const app = express();
app.use(cors()); // Express层面的跨域

const server = http.createServer(app);

// --- 关键修复：CORS 配置 ---
const io = new Server(server, {
    cors: {
        // 允许的前端域名列表
        origin: [
            "https://doudizhu.085410.xyz", // 你的自定义域名
            "http://localhost:5173",       // 本地开发
            "https://doudizhu-game.vercel.app" // Vercel 默认域名(如果有)
        ],
        methods: ["GET", "POST"],
        credentials: true
    }
});

// --- 游戏数据 ---
const SUITS = ['♠', '♥', '♣', '♦'];
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const rooms = {};

// 创建一副新牌
function createDeck() {
    let deck = [];
    SUITS.forEach(s => RANKS.forEach(r => deck.push({ suit: s, rank: r })));
    deck.push({ suit: 'JOKER', rank: 'Black' });
    deck.push({ suit: 'JOKER', rank: 'Red' });
    return deck;
}

// --- Socket 逻辑 ---
io.on('connection', (socket) => {
    console.log('Connected:', socket.id);

    // 1. 加入房间
    socket.on('join', ({ name, roomId }) => {
        // 初始化房间
        if (!rooms[roomId]) {
            rooms[roomId] = {
                id: roomId,
                players: [],
                status: 'waiting',
                currentTurn: 0,
                lastHand: null
            };
        }
        const room = rooms[roomId];
        
        // 房间已满
        if (room.players.length >= 3) {
             // 如果是断线重连的玩家(简化逻辑: 暂时不支持重连，满3人就报错)
             return socket.emit('err', '房间已满');
        }
        
        // 加入玩家
        room.players.push({ id: socket.id, name, hand: [] });
        socket.join(roomId);

        // 广播房间信息
        io.to(roomId).emit('roomUpdate', { 
            players: room.players.map(p => ({ id: p.id, name: p.name, count: p.hand.length })), 
            status: room.status 
        });

        // 满3人自动发牌
        if (room.players.length === 3) {
            startGame(roomId);
        }
    });

    // 2. 出牌
    socket.on('play', ({ roomId, cards }) => {
        const room = rooms[roomId];
        if (!room || room.status !== 'playing') return;

        // 验证是不是轮到该玩家
        const player = room.players[room.currentTurn];
        if (socket.id !== player.id) return;

        // A. 玩家选择“不要/过” (cards为空)
        if (!cards || cards.length === 0) {
            // 如果你是首出，或者上一轮最大的是你自己，你不能不要
            if (!room.lastHand || room.lastHand.playerId === socket.id) {
                return socket.emit('err', '必须出牌，不能不要');
            }
            
            // 广播过牌
            io.to(roomId).emit('playResult', { playerId: socket.id, cards: [], type: 'PASS' });
            nextTurn(roomId);
            return;
        }

        // B. 玩家出牌
        // 1. 校验牌型
        let currentHandAnalysis = analyzeType(cards);
        if (currentHandAnalysis.type === TYPES.INVALID) {
            return socket.emit('err', '牌型不合法');
        }

        // 2. 校验管牌 (如果不是首出，且上家不是自己)
        let effectiveLastHand = (room.lastHand && room.lastHand.playerId !== socket.id) ? room.lastHand : null;
        if (!canBeat(effectiveLastHand, cards)) {
            return socket.emit('err', '你的牌管不上');
        }

        // C. 出牌成功
        // 1. 从手牌移除
        // 简单匹配：rank和suit都相同则移除
        player.hand = player.hand.filter(h => !cards.some(c => c.suit === h.suit && c.rank === h.rank));
        
        // 2. 更新桌面上最大牌
        room.lastHand = {
            playerId: socket.id,
            type: currentHandAnalysis.type,
            rank: currentHandAnalysis.rank,
            length: cards.length
        };

        // 3. 广播出牌结果
        io.to(roomId).emit('playResult', { 
            playerId: socket.id, 
            cards: cards, 
            remainCount: player.hand.length 
        });

        // 4. 判定胜利
        if (player.hand.length === 0) {
            io.to(roomId).emit('gameOver', { winner: player.name });
            room.status = 'waiting';
            room.players = []; // 游戏结束清空房间，简单粗暴
            room.lastHand = null;
        } else {
            nextTurn(roomId);
        }
    });

    socket.on('disconnect', () => {
        console.log('Disconnect:', socket.id);
        // 实际项目中需要处理玩家掉线逻辑，这里省略
    });
});

// --- 游戏流程控制 ---

function startGame(roomId) {
    const room = rooms[roomId];
    room.status = 'playing';
    room.lastHand = null; // 清空桌面牌
    
    // 洗牌
    const deck = createDeck().sort(() => Math.random() - 0.5);
    
    // 发牌 (每人17张)
    for(let i=0; i<3; i++) {
        room.players[i].hand = deck.slice(i*17, (i+1)*17);
    }
    const landlordCards = deck.slice(51); // 最后3张

    // 随机地主
    room.currentTurn = Math.floor(Math.random() * 3);
    const landlordPlayer = room.players[room.currentTurn];
    const landlordId = landlordPlayer.id;
    
    // 地主拿底牌
    landlordPlayer.hand.push(...landlordCards);

    // 给每个人发送游戏开始信号 (手牌要私密发送)
    room.players.forEach(p => {
        // 手牌排序 (为了前端好显示)
        p.hand.sort((a,b) => {
            const va = require('./pokerRules').analyzeType([a]).rank || 0; // 这里简单借用rule里的解析
            const vb = require('./pokerRules').analyzeType([b]).rank || 0;
            // 由于 analyzeType 对单张返回的是 val，这里复用一下逻辑，或者直接复制 parser
            // 简单起见，这里重新写个简单排序值
            const getVal = (card) => {
                const map = {'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,'10':10,'J':11,'Q':12,'K':13,'A':14,'2':15,'Black':16,'Red':17};
                return map[card.rank];
            };
            return getVal(b) - getVal(a);
        });

        io.to(p.id).emit('gameStart', {
            hand: p.hand,
            landlordId: landlordId,
            landlordCards: landlordCards,
            turn: landlordId, // 地主先出
            players: room.players.map(pl => ({ id: pl.id, name: pl.name, count: pl.hand.length }))
        });
    });
}

function nextTurn(roomId) {
    const room = rooms[roomId];
    room.currentTurn = (room.currentTurn + 1) % 3;
    io.to(roomId).emit('turnChange', room.players[room.currentTurn].id);
}

// --- 关键修复：监听 Render 提供的动态端口 ---
const PORT = process.env.PORT || 3001;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`DouDizhu Server running on port ${PORT}`);
});