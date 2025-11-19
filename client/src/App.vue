<template>
  <div class="container">
    <div v-if="!isPlaying" class="login">
      <h1>硬核斗地主</h1>
      <input v-model="name" placeholder="昵称">
      <input v-model="roomId" placeholder="房间号">
      <button @click="join">加入游戏</button>
    </div>

    <div v-else class="table">
      <div class="header">
        <div>房间: {{ roomId }}</div>
        <div class="landlord-cards" v-if="landlordCards.length">
          底牌: <span v-for="c in landlordCards" :key="c.rank+c.suit" class="mini-card">{{ c.suit }}{{ c.rank }}</span>
        </div>
      </div>

      <div class="player top">
        <div class="avatar" :class="{active: currentTurn === getNextPlayer(1).id}">
          {{ getNextPlayer(1).name }} 
          <span v-if="getNextPlayer(1).id === landlordId">(地主)</span>
          <div class="count">剩余: {{ getNextPlayer(1).count }}</div>
        </div>
        <div class="played-cards">
          <div v-for="c in lastPlayed[getNextPlayer(1).id]" class="card small">{{ c.suit }}{{ c.rank }}</div>
        </div>
      </div>

      <div class="player right">
        <div class="avatar" :class="{active: currentTurn === getNextPlayer(2).id}">
          {{ getNextPlayer(2).name }}
          <span v-if="getNextPlayer(2).id === landlordId">(地主)</span>
          <div class="count">剩余: {{ getNextPlayer(2).count }}</div>
        </div>
         <div class="played-cards">
          <div v-for="c in lastPlayed[getNextPlayer(2).id]" class="card small">{{ c.suit }}{{ c.rank }}</div>
        </div>
      </div>

      <div class="my-area">
        <div class="status" v-if="lastPlayed[myId]">
           <span v-if="lastPlayed[myId].length === 0">不要</span>
           <span v-else>我出牌了</span>
        </div>

        <div class="controls" v-if="currentTurn === myId">
          <button @click="playCards" class="btn-play">出牌</button>
          <button @click="pass" class="btn-pass">不要</button>
        </div>

        <div class="hand">
          <div 
            v-for="(c, i) in myHand" 
            :key="i" 
            class="card" 
            :class="{ selected: selected.includes(c), ['suit-'+getSuitType(c.suit)]: true }"
            @click="toggle(c)"
          >
            <div class="rank">{{ c.rank }}</div>
            <div class="suit">{{ c.suit }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import io from 'socket.io-client';

const socket = io(import.meta.env.VITE_SERVER_URL || 'http://localhost:3001');

const name = ref('');
const roomId = ref('888');
const isPlaying = ref(false);
const myId = ref('');
const myHand = ref([]);
const selected = ref([]);
const players = ref([]); // [{id, name, count}]
const landlordId = ref('');
const landlordCards = ref([]);
const currentTurn = ref('');
const lastPlayed = ref({}); // { playerId: [Cards] }

socket.on('connect', () => { myId.value = socket.id; });

socket.on('roomUpdate', (data) => {
  players.value = data.players;
});

socket.on('gameStart', (data) => {
  isPlaying.value = true;
  myHand.value = data.hand;
  landlordId.value = data.landlordId;
  landlordCards.value = data.landlordCards;
  currentTurn.value = data.turn;
  players.value = data.players;
  lastPlayed.value = {};
});

socket.on('turnChange', (id) => currentTurn.value = id);

socket.on('playResult', (data) => {
  // 更新某人打出的牌用于展示
  lastPlayed.value[data.playerId] = data.cards;
  
  // 更新此人手牌数量
  const p = players.value.find(p => p.id === data.playerId);
  if(p) p.count = data.remainCount;

  // 如果是我出的，从手牌移除
  if (data.playerId === myId.value && data.cards.length > 0) {
    myHand.value = myHand.value.filter(h => !data.cards.some(c => c.rank===h.rank && c.suit===h.suit));
    selected.value = [];
  }
});

socket.on('err', (msg) => alert(msg));
socket.on('gameOver', (data) => { alert(data.winner + ' 赢了!'); window.location.reload(); });

// 逻辑
const join = () => socket.emit('join', { name: name.value, roomId: roomId.value });

const toggle = (card) => {
  const idx = selected.value.indexOf(card);
  if (idx > -1) selected.value.splice(idx, 1);
  else selected.value.push(card);
};

const playCards = () => socket.emit('play', { roomId: roomId.value, cards: selected.value });
const pass = () => socket.emit('play', { roomId: roomId.value, cards: [] });

// 辅助：计算相对位置的玩家 (1=下家, 2=上家)
const getNextPlayer = (offset) => {
  if (players.value.length < 3) return { name: '等待中...' };
  const myIdx = players.value.findIndex(p => p.id === myId.value);
  const targetIdx = (myIdx + offset) % 3;
  return players.value[targetIdx];
};

const getSuitType = (suit) => {
  if (suit === '♥' || suit === '♦' || suit === 'Red') return 'red';
  return 'black';
};
</script>

<style lang="scss">
body { background: #2d6b46; color: white; font-family: sans-serif; margin: 0; overflow: hidden; }
.login { display: flex; flex-direction: column; align-items: center; margin-top: 100px; gap: 10px; 
  input, button { padding: 10px; font-size: 16px; }
}
.table { position: relative; height: 100vh; width: 100vw; }
.header { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); text-align: center; }
.mini-card { background: #eee; color: #333; padding: 2px 5px; margin: 0 2px; border-radius: 3px; }

.player { position: absolute; display: flex; flex-direction: column; align-items: center; }
.player.top { top: 50px; left: 20px; }
.player.right { top: 50px; right: 20px; }
.avatar { background: rgba(0,0,0,0.3); padding: 10px; border-radius: 8px; border: 2px solid transparent; 
  &.active { border-color: gold; background: rgba(255, 215, 0, 0.2); }
}

.played-cards { min-height: 60px; margin-top: 10px; display: flex; gap: 5px; }

.my-area { position: absolute; bottom: 20px; width: 100%; display: flex; flex-direction: column; align-items: center; }
.controls { margin-bottom: 20px; display: flex; gap: 20px; }
.btn-play { background: #ff9800; border: none; padding: 10px 30px; color: white; font-weight: bold; cursor: pointer; border-radius: 20px; }
.btn-pass { background: #9e9e9e; border: none; padding: 10px 30px; color: white; border-radius: 20px; cursor: pointer;}

.hand { display: flex; justify-content: center; align-items: flex-end; height: 140px; }
.card {
  width: 80px; height: 120px; background: white; border-radius: 5px; color: #333;
  position: relative; margin-left: -40px; box-shadow: -2px 0 5px rgba(0,0,0,0.2);
  cursor: pointer; transition: transform 0.2s; display: flex; flex-direction: column; padding: 5px;
  user-select: none;
  
  &:first-child { margin-left: 0; }
  &:hover { transform: translateY(-10px); }
  &.selected { transform: translateY(-20px); background: #e3f2fd; border: 2px solid #2196f3;}
  &.small { width: 40px; height: 60px; font-size: 12px; margin-left: 0; }
  
  &.suit-red { color: #d32f2f; }
  &.suit-black { color: #212121; }
  
  .rank { font-size: 20px; font-weight: bold; }
  .suit { font-size: 24px; }
}
</style>