const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.get("/", (req,res)=>res.sendFile(__dirname+"/index.html"));
app.get("/style.css", (req,res)=>res.sendFile(__dirname+"/style.css"));
app.get("/client.js", (req,res)=>res.sendFile(__dirname+"/client.js"));

const PORT = process.env.PORT || 3000;
const MAX_SEATS = 6, START_STACK = 1000, SMALL_BLIND = 10, BIG_BLIND = 20; const rooms = new Map();
function createAI(name) {
  return {
    id: "AI_" + crypto.randomUUID(),
    name,
    stack: START_STACK,
    bet: 0,
    total: 0,
    cards: [],
    folded: false,
    allIn: false,
    out: false,
    lastAction: "",
    connected: true,
    socket: null,
    isAI: true
  };
}

const SUITS = ["♠", "♥", "♦", "♣"];
const RANKS = ["2","3","4","5","6","7","8","9","10","J","Q","K","A"];
function deck() {
  const d = [];
  for (const s of SUITS) for (let r=2; r<=14; r++) d.push({r, s, code:(r===14?"A":r===13?"K":r===12?"Q":r===11?"J":r===10?"10":String(r))+s});
  for (let i=d.length-1;i>0;i--) { const j=crypto.randomInt(i+1); [d[i],d[j]]=[d[j],d[i]]; }
  return d;
}
function combinations(a, k) {
  const out=[];
  function go(start, cur) { if(cur.length===k){out.push(cur);return;} for(let i=start;i<=a.length-(k-cur.length);i++) go(i+1,[...cur,a[i]]); }
  go(0,[]); return out;
}
function score5(cards) {
  const rs=cards.map(c=>c.r).sort((a,b)=>b-a), counts={};
  rs.forEach(r=>counts[r]=(counts[r]||0)+1);
  const groups=Object.entries(counts).map(([r,n])=>({r:+r,n})).sort((a,b)=>b.n-a.n||b.r-a.r);
  const flush=cards.every(c=>c.s===cards[0].s);
  const uniq=[...new Set(rs)].sort((a,b)=>b-a);
  let straightHigh=0;
  if(uniq.length===5 && uniq[0]-uniq[4]===4) straightHigh=uniq[0];
  if(uniq.join(",")==="14,5,4,3,2") straightHigh=5;
  if(flush && straightHigh) return [8,straightHigh];
  if(groups[0].n===4) return [7,groups[0].r,groups[1].r];
  if(groups[0].n===3 && groups[1].n===2) return [6,groups[0].r,groups[1].r];
  if(flush) return [5,...rs];
  if(straightHigh) return [4,straightHigh];
  if(groups[0].n===3) return [3,groups[0].r,...groups.slice(1).map(x=>x.r).sort((a,b)=>b-a)];
  if(groups[0].n===2 && groups[1].n===2) return [2,Math.max(groups[0].r,groups[1].r),Math.min(groups[0].r,groups[1].r),groups[2].r];
  if(groups[0].n===2) return [1,groups[0].r,...groups.slice(1).map(x=>x.r).sort((a,b)=>b-a)];
  return [0,...rs];
}
function evaluate(cards) {
  let best=null;
  for(const c of combinations(cards,5)) {
    const s=score5(c);
    if(!best || compare(s,best)>0) best=s;
  }
  return best;
}
function compare(a,b) { for(let i=0;i<Math.max(a.length,b.length);i++){const x=a[i]||0,y=b[i]||0;if(x!==y)return x-y;}return 0; }
function handName(s) { return ["Bài cao","Một đôi","Hai đôi","Sám cô","Sảnh","Thùng","Cù lũ","Tứ quý","Thùng phá sảnh"][s[0]]; }

function newRoom(code) { return {code, players:[], started:false, phase:"waiting", board:[], pot:0, currentBet:0, minRaise:BIG_BLIND, turn:0, dealer:-1, deck:[], handNo:0, message:"Đang chờ người chơi..." }; }
function getRoom(code) { if(!rooms.has(code)) rooms.set(code,newRoom(code)); return rooms.get(code); }
function active(p) { return p && !p.folded && !p.out; }
function nextIndex(room, from, predicate=active) {
  for(let n=1;n<=room.players.length;n++){const i=(from+n)%room.players.length;if(predicate(room.players[i]))return i;}
  return -1;
}
function alive(room) { return room.players.filter(active); }
function resetHand(room) {
  room.handNo++; room.deck=deck(); room.board=[]; room.pot=0; room.currentBet=0; room.minRaise=BIG_BLIND;
  room.players.forEach(p=>{p.cards=[];p.folded=false;p.allIn=false;p.bet=0;p.total=0;p.lastAction="";p.out=p.stack<=0;});
  const eligible=room.players.map((p,i)=>p.out?-1:i).filter(i=>i>=0);
  if(eligible.length<2){room.started=false;room.phase="waiting";return;}
  if(room.dealer<0 || room.players[room.dealer]?.out) room.dealer=eligible[0];
  else room.dealer=nextIndex(room,room.dealer,p=>p&&!p.out);
  room.players.forEach(p=>{if(!p.out)p.cards=[room.deck.pop(),room.deck.pop()];});
  const sb=nextIndex(room,room.dealer,p=>p&&!p.out), bb=nextIndex(room,sb,p=>p&&!p.out);
  post(room,sb,SMALL_BLIND); post(room,bb,BIG_BLIND);
  room.currentBet=Math.max(...room.players.map(p=>p.bet));
  room.phase="preflop";
  room.turn=nextIndex(room,bb,p=>active(p)&&!p.allIn);
  room.message=`Ván ${room.handNo} bắt đầu`;
  if(room.turn<0) advance(room);
}
function post(room,i,amount){const p=room.players[i];if(!p)return;const n=Math.min(amount,p.stack);p.stack-=n;p.bet+=n;p.total+=n;room.pot+=n;if(p.stack===0)p.allIn=true;}
function bettingComplete(room) {
  const canAct=room.players.filter(p=>active(p)&&!p.allIn);
  return canAct.length<=1 || canAct.every(p=>p.bet===room.currentBet && p.lastAction);
}
function advance(room) {
  if(alive(room).length<=1){awardUncontested(room);return;}
  const canAct=room.players.filter(p=>active(p)&&!p.allIn);
  if(canAct.length<=1 || room.phase==="river") { runoutOrShowdown(room);return; }
  if(room.phase==="preflop"){room.phase="flop";room.board.push(room.deck.pop(),room.deck.pop(),room.deck.pop());}
  else if(room.phase==="flop"){room.phase="turn";room.board.push(room.deck.pop());}
  else if(room.phase==="turn"){room.phase="river";room.board.push(room.deck.pop());}
  else {runoutOrShowdown(room);return;}
  room.players.forEach(p=>{p.bet=0;p.lastAction="";});
  room.currentBet=0;room.minRaise=BIG_BLIND;
  room.turn=nextIndex(room,room.dealer,p=>active(p)&&!p.allIn);
  if(room.turn<0) runoutOrShowdown(room);
}
function runoutOrShowdown(room) {
  while(room.board.length<5) room.board.push(room.deck.pop());
  showdown(room);
}
function awardUncontested(room) {
  const winner=alive(room)[0]; if(winner){winner.stack+=room.pot;winner.lastAction="Thắng không cần showdown";}
  room.message=`${winner?.name||"Người chơi"} thắng pot ${room.pot} chip`;
  room.pot=0;room.phase="result";room.turn=-1;
  setTimeout(()=>nextHand(room),3500);
}
function showdown(room) {
  const contenders=alive(room);
  if(!contenders.length){room.phase="result";return;}
  // Side pots are split by each distinct contribution level.
  const levels=[...new Set(room.players.map(p=>p.total).filter(x=>x>0))].sort((a,b)=>a-b);
  let previous=0, payouts={};
  for(const level of levels){
    const contributors=room.players.filter(p=>p.total>=level);
    const amount=(level-previous)*contributors.length; previous=level;
    const eligible=contenders.filter(p=>p.total>=level);
    if(!eligible.length) continue;
    const ranked=eligible.map(p=>({p,s:evaluate([...p.cards,...room.board])})).sort((a,b)=>compare(b.s,a.s));
    const winners=ranked.filter(x=>compare(x.s,ranked[0].s)===0).map(x=>x.p);
    winners.forEach(p=>payouts[p.id]=(payouts[p.id]||0)+Math.floor(amount/winners.length));
    let odd=amount%winners.length; for(const p of winners){if(odd-->0)payouts[p.id]++;}
    winners.forEach(p=>p.lastAction=handName(ranked[0].s));
  }
  Object.entries(payouts).forEach(([id,n])=>{const p=room.players.find(x=>x.id===id);if(p)p.stack+=n;});
  const summary=contenders.map(p=>({name:p.name, hand:handName(evaluate([...p.cards,...room.board])), win:payouts[p.id]||0})).sort((a,b)=>b.win-a.win);
  room.message="Kết quả: "+summary.map(x=>`${x.name}: ${x.hand}${x.win?` (+${x.win})`:""}`).join(" • ");
  room.pot=0;room.phase="result";room.turn=-1;
  setTimeout(()=>nextHand(room),5000);
}
function nextHand(room) {
  room.players=room.players.filter(p=>p.connected || p.stack>0);
  if(room.players.filter(p=>p.stack>0).length<2){room.started=false;room.phase="waiting";room.message="Cần ít nhất 2 người còn chip để chơi tiếp.";broadcast(room);return;}
  resetHand(room);broadcast(room);
}
function act(room,p,action,amount=0) {
  if(room.phase==="waiting"||room.phase==="result"||room.players[room.turn]!==p||!active(p)||p.allIn) return;
  const toCall=Math.max(0,room.currentBet-p.bet);
  if(action==="fold"){p.folded=true;p.lastAction="Fold";}
  else if(action==="check"){if(toCall>0)return;p.lastAction="Check";}
  else if(action==="call"){if(toCall===0)return;post(room,room.players.indexOf(p),toCall);p.lastAction=p.allIn?"All-in":"Call";}
  else if(action==="raise"||action==="allin"){
    const target=action==="allin"?p.stack+p.bet:Math.max(room.currentBet+room.minRaise,Number(amount)||0);
    const put=Math.min(p.stack,Math.max(0,target-p.bet));
    if(put<=toCall || (action==="raise" && target<room.currentBet+room.minRaise && p.stack>toCall)) return;
    const old=room.currentBet;post(room,room.players.indexOf(p),put);
    if(p.bet>old){const raise=p.bet-old;if(raise>=room.minRaise)room.minRaise=raise;room.currentBet=p.bet;}
    p.lastAction=p.allIn?"All-in":"Raise";
    room.players.forEach(q=>{if(q!==p&&active(q))q.lastAction="";});
  } else return;
  if(alive(room).length===1){awardUncontested(room);return;}
  if(bettingComplete(room)){advance(room);}
  else room.turn=nextIndex(room,room.turn,q=>active(q)&&!q.allIn&&(!q.lastAction||q.bet<room.currentBet));
}

function estimateEquity(room, p, simulations = 400) {
  const known = [
    ...p.cards,
    ...room.board
  ];

  const used = new Set(
    known.map(c => c.code)
  );

  const remaining = deck().filter(
    c => !used.has(c.code)
  );

  const opponents = room.players.filter(
  q => q !== p && active(q)
).length;

  if (opponents === 0) return 1;

  let wins = 0;
  let ties = 0;

  for (let i = 0; i < simulations; i++) {
    const pool = [...remaining];

    for (let j = pool.length - 1; j > 0; j--) {
      const k = crypto.randomInt(j + 1);
      [pool[j], pool[k]] = [pool[k], pool[j]];
    }

    const board = [...room.board];

    while (board.length < 5) {
      board.push(pool.pop());
    }

    const myScore = evaluate([
      ...p.cards,
      ...board
    ]);

    let beaten = false;
    let tied = false;

    for (let j = 0; j < opponents; j++) {
      const cards = [
        pool.pop(),
        pool.pop()
      ];

      const score = evaluate([
        ...cards,
        ...board
      ]);

      const result = compare(myScore, score);

      if (result < 0) {
        beaten = true;
        break;
      }

      if (result === 0) tied = true;
    }

    if (!beaten) {
      if (tied) ties++;
      else wins++;
    }
  }

  return (wins + ties * 0.5) / simulations;
}
 
function chooseAIAction(room, p) {
  const toCall = Math.max(0, room.currentBet - p.bet);
  const equity = estimateEquity(room, p, 400);
  const potOdds = toCall / Math.max(1, room.pot + toCall);

  const stack = p.stack;
  const pot = room.pot;

  const position = room.players.indexOf(p);
  const opponents = room.players.filter(
    q => q !== p && active(q) && !q.allIn
  );

  const pressure = opponents.filter(
    q => q.lastAction === "Raise" ||
         q.lastAction === "All-in"
  ).length;

  const random = Math.random();

  // Điều chỉnh độ mạnh theo số đối thủ
  const adjustedEquity = equity / Math.sqrt(
    Math.max(1, opponents.length)
  );

  // Không có ai cược: cân nhắc check hoặc bet
  if (toCall === 0) {
    if (adjustedEquity > 0.72 && stack > room.minRaise) {
      const amount = Math.min(
        stack + p.bet,
        room.currentBet + Math.max(room.minRaise, Math.floor(pot * 0.65))
      );

      return { action: "raise", amount };
    }

    // Bluff có chọn lọc
    if (
      room.board.length >= 3 &&
      adjustedEquity > 0.35 &&
      adjustedEquity < 0.55 &&
      random < 0.16 &&
      stack > room.minRaise
    ) {
      return {
        action: "raise",
        amount: room.currentBet + room.minRaise
      };
    }

    return { action: "check" };
  }

  // Bài yếu, cược lớn: ưu tiên bỏ
  if (
    adjustedEquity < potOdds + 0.08 &&
    pressure > 0
  ) {
    return { action: "fold" };
  }

  // Bài rất mạnh: tăng cược hoặc all-in
  if (
    equity > 0.88 &&
    stack <= toCall * 2
  ) {
    return { action: "allin" };
  }

  if (
    adjustedEquity > potOdds + 0.28 &&
    stack > toCall + room.minRaise &&
    random < 0.65
  ) {
    const amount = Math.min(
      stack + p.bet,
      room.currentBet + Math.max(
        room.minRaise,
        Math.floor(pot * 0.7)
      )
    );

    return { action: "raise", amount };
  }

  // Bài trung bình: cân nhắc theo pot odds
  if (equity >= potOdds + 0.05) {
    return { action: "call" };
  }

  // Semi-bluff hoặc bỏ bài
  if (
    room.board.length >= 3 &&
    equity > 0.28 &&
    random < 0.12 &&
    stack > toCall
  ) {
    return { action: "call" };
  }

  return { action: "fold" };
}
function scheduleAI(room) {
  if (room.aiTimer) return;

  const p = room.players[room.turn];

  if (!p || !p.isAI || room.phase === "waiting" || room.phase === "result") {
    return;
  }

  room.aiTimer = setTimeout(() => {
    room.aiTimer = null;

    if (room.players[room.turn] !== p || !active(p)) return;

    const move = chooseAIAction(room, p);
    act(room, p, move.action, move.amount);
    broadcast(room);
    scheduleAI(room);
  }, 1000 + Math.random() * 1200);
}
 function snapshot(room,viewer) {
  return {code:room.code,phase:room.phase,board:room.board.map(c=>c.code),pot:room.pot,currentBet:room.currentBet,minRaise:room.minRaise,turn:room.players[room.turn]?.id||null,dealer:room.players[room.dealer]?.id||null,message:room.message,handNo:room.handNo,
   players:room.players.map(p=>({id:p.id,name:p.name,stack:p.stack,bet:p.bet,folded:p.folded,allIn:p.allIn,out:p.out,lastAction:p.lastAction,cards:p.id===viewer.id?p.cards.map(c=>c.code):(room.phase==="result"&&!p.folded?p.cards.map(c=>c.code):null),connected:p.connected}))};
} 
function broadcast(room){
  room.players.forEach(p=>{
    if(p.socket) p.socket.emit("state",snapshot(room,p));
  });
  scheduleAI(room);
}

function addAIPlayers(room) {
  if (room.started) return;

  const target = 4;

  while (room.players.length < target) {
    const number = room.players.filter(p => p.isAI).length + 1;
    room.players.push(createAI("Poker AI " + number));
  }

  if (room.players.length >= 2) {
    room.started = true;
    resetHand(room);
    room.message = "Đã thêm AI. Bắt đầu ván Poker!";
  }

  broadcast(room);
} io.on("connection",socket=>{
  socket.on("join",({code,name})=>{
    code=String(code||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,8)||"TABLE1";
    name=String(name||"Player").trim().slice(0,16)||"Player";
    const room=getRoom(code);
    let p=room.players.find(x=>x.id===socket.id);
    if(!p){
    if(room.players.length>=MAX_SEATS){
  socket.emit("errorMessage","Bàn đã đủ 6 người.");
  return;
} 
      p={id:socket.id,name,stack:START_STACK,bet:0,total:0,cards:[],folded:false,allIn:false,out: room.started && room.phase !== "waiting" && room.phase !== "result",lastAction:"",connected:true,socket};
      room.players.push(p);
    } else {p.socket=socket;p.connected=true;}
    socket.join(code);socket.data.room=code;
    socket.emit("joined",{code,id:p.id});
   room.message=`${name} đã vào bàn`;

if (room.players.length >= 2 && !room.started) {
  clearTimeout(room.autoAiTimer);
  room.autoAiTimer = null;
  room.started = true;
  resetHand(room);
} else if (room.players.length === 1 && !room.started) {
  clearTimeout(room.autoAiTimer);
  room.autoAiTimer = setTimeout(() => {
    if (!room.started && room.players.filter(p => !p.isAI).length === 1) {
      addAIPlayers(room);
    }
  }, 15000);
}

broadcast(room); 
  });
  socket.on("action",({action,amount})=>{const room=rooms.get(socket.data.room);if(!room)return;const p=room.players.find(x=>x.id===socket.id);if(!p)return;act(room,p,action,amount);broadcast(room);});
  socket.on("disconnect",()=>{const room=rooms.get(socket.data.room);if(!room)return;const p=room.players.find(x=>x.id===socket.id);if(p){p.connected=false;p.socket=null;if(room.phase!=="waiting"&&active(p)){p.folded=true;if(room.players[room.turn]===p)room.turn=nextIndex(room,room.turn,q=>active(q)&&!q.allIn);if(alive(room).length===1)awardUncontested(room);}broadcast(room);}});
});
server.listen(PORT,()=>console.log(`Poker server running on http://localhost:${PORT}`));
