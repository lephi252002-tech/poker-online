const socket=io("https://poker-online-65cx.onrender.com");let myId=null,state=null;
const $=id=>document.getElementById(id);
function toast(t){const e=$("toast");e.textContent=t;e.classList.add("show");setTimeout(()=>e.classList.remove("show"),2600)}
$("join").onclick=()=>{socket.emit("join",{name:$("name").value,code:$("room").value});};
socket.on("joined",x=>{myId=x.id;$("lobby").classList.add("hidden");$("table").classList.remove("hidden");$("tableCode").textContent=x.code;});
socket.on("errorMessage",toast);socket.on("connect_error",()=>toast("Không kết nối được máy chủ."));
socket.on("state",s=>{state=s;render();});
function card(code,back=false){const el=document.createElement("div");el.className="card"+(back?" back":"");if(back){el.textContent="♠";return el;}const suit=code.slice(-1);el.textContent=code; if(suit==="♥"||suit==="♦")el.classList.add("red");return el;}
function render(){
 if(!state)return;$("pot").textContent=state.pot.toLocaleString("vi-VN");$("handNo").textContent=state.handNo;$("status").textContent=state.message;
 $("board").replaceChildren(...state.board.map(c=>card(c)));while($("board").children.length<5)$("board").append(card("",true));
 const me=state.players.find(p=>p.id===myId);if(me){$("myStack").textContent=me.stack.toLocaleString("vi-VN")+" CHIP";$("myCards").replaceChildren(...(me.cards||[]).map(c=>card(c)));while($("myCards").children.length<2)$("myCards").append(card("",true));}
 const positions=[[50,5],[88,26],[82,82],[50,96],[18,82],[12,26]];
 $("seats").replaceChildren(...state.players.map((p,i)=>{const d=document.createElement("div");d.className="seat"+(p.id===myId?" me":"")+(p.folded?" folded":"")+(state.turn===p.id?" turn":"");d.style.left=positions[i][0]+"%";d.style.top=positions[i][1]+"%";const av=document.createElement("div");av.className="avatar";av.textContent=p.name.slice(0,1).toUpperCase();const nm=document.createElement("div");nm.className="nm";nm.textContent=p.name+(p.id===myId?" (Mày)":"");const ch=document.createElement("div");ch.className="chips";ch.textContent=p.stack.toLocaleString("vi-VN")+" · cược "+p.bet;d.append(av,nm,ch);if(p.id!==myId&&p.cards){const cs=document.createElement("div");cs.className="seat-cards";p.cards.forEach(c=>cs.append(card(c)));d.append(cs);}else if(p.id!==myId&&!p.folded&&state.phase!=="waiting"){const cs=document.createElement("div");cs.className="seat-cards";cs.append(card("",true),card("",true));d.append(cs);}return d;}));
 const turn=state.turn===myId;const toCall=Math.max(0,state.currentBet-(me?.bet||0));
 $("call").textContent=toCall?"CALL "+toCall:"CALL";$("check").textContent=toCall?"":"CHECK";
 ["fold","call","check","raise","allin"].forEach(id=>$(id).disabled=!turn);
 $("call").disabled=!turn||toCall===0;$("check").disabled=!turn||toCall>0;
 $("raiseAmount").min=state.currentBet+state.minRaise;$("raiseAmount").placeholder="Tối thiểu "+(state.currentBet+state.minRaise);
}
function send(action,amount){socket.emit("action",{action,amount});}
$("fold").onclick=()=>send("fold");$("call").onclick=()=>send("call");$("check").onclick=()=>send("check");$("raise").onclick=()=>send("raise",Number($("raiseAmount").value));$("allin").onclick=()=>send("allin");
