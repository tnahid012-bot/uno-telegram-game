const tg = window.Telegram?.WebApp;
if (tg) { tg.ready(); tg.expand(); }
const socket = io({ auth: { initData: tg?.initData || "" } });
const $ = id => document.getElementById(id);
let roomCode = null, myId = null, latest = null, pendingCard = null;
function show(id) { ["home","lobby","table"].forEach(x => $(x).classList.toggle("hidden", x !== id)); }
function notice(msg) { $("notice").textContent = msg; $("notice").classList.remove("hidden"); setTimeout(()=>$("notice").classList.add("hidden"),3500); }
function nameValue() { return $("playerName").value.trim() || tg?.initDataUnsafe?.user?.first_name || "لاعب"; }
function cardMarkup(card, clickable=false) {
  const color = card.color;
  const cls = color === "wild" ? "wild" : color;
  const value = card.value;
  return `<div class="card ${cls}" ${clickable ? `data-card="${card.id}"` : ""}><span class="corner">${value}</span><span class="value">${value}</span></div>`;
}
$("createBtn").onclick = () => socket.emit("room:create", {name:nameValue()});
$("joinBtn").onclick = () => socket.emit("room:join", {code:$("roomCode").value, name:nameValue()});
$("startBtn").onclick = () => socket.emit("game:start");
$("drawBtn").onclick = () => socket.emit("game:draw");
$("unoBtn").onclick = () => socket.emit("game:uno");
$("copyBtn").onclick = async () => { try { await navigator.clipboard.writeText(roomCode); notice("تم نسخ رمز الغرفة"); } catch { notice("رمز الغرفة: "+roomCode); } };
socket.on("connect", () => { myId = socket.id; });
socket.on("room:created", code => { roomCode=code; $("roomCodeLabel").textContent=code; show("lobby"); });
socket.on("game:error", notice);
socket.on("room:update", ({state,me}) => {
  latest = state;
  roomCode = state.code;
  if (state.status === "waiting") {
    show("lobby"); $("roomCodeLabel").textContent=state.code;
    $("lobbyPlayers").innerHTML=state.players.map(p=>`<div class="player">${escapeHtml(p.name)}</div>`).join("");
    $("startBtn").disabled = !state.canStart;
  } else {
    show("table");
    $("players").innerHTML=state.players.map(p=>`<div class="player ${p.isCurrent?"current":""}">${escapeHtml(p.name)} · ${p.count} ورقة${p.isCurrent?" ◀":""}</div>`).join("");
    $("direction").textContent=state.direction===1?"↻":"↺";
    $("discard").innerHTML=state.topCard ? cardMarkup(state.topCard) : "";
    const colors={red:"أحمر",yellow:"أصفر",green:"أخضر",blue:"أزرق"};
    $("activeColor").textContent="اللون الحالي: "+(colors[state.activeColor]||"");
    const current=state.players.find(p=>p.isCurrent);
    $("turnMessage").textContent=state.status==="finished" ? `🏆 الفائز: ${state.winner}` : (current?.id===me?.id ? "دورك الآن!" : `الدور على ${current?.name||"لاعب آخر"}`);
    $("timerMessage").textContent = state.pendingDraw > 0 ? `تراكم السحب: ${state.pendingDraw} ورقة` : "لديك 20 ثانية للعب";
    $("hand").innerHTML=(me?.hand||[]).map(c=>cardMarkup(c,true)).join("");
    $("hand").querySelectorAll("[data-card]").forEach(el=>el.onclick=()=>chooseCard(el.dataset.card));
    $("unoBtn").disabled = !(me?.hand?.length===1 && state.unoPending===me.id);
    $("drawBtn").disabled = current?.id !== me?.id;
    if (state.status==="finished") notice("انتهت اللعبة! الفائز: "+state.winner);
  }
});
function chooseCard(cardId) {
  const card=latest && document.querySelector(`[data-card="${cardId}"]`);
  const handCard = card;
  const value = handCard?.querySelector(".value")?.textContent || "";
  if (value==="تغيير اللون" || value==="+4") {
    pendingCard=cardId; $("colorPicker").classList.remove("hidden");
  } else socket.emit("game:play",{cardId});
}
$("colorPicker").querySelectorAll("button").forEach(b=>b.onclick=()=>{
  socket.emit("game:play",{cardId:pendingCard,chosenColor:b.dataset.color});
  pendingCard=null; $("colorPicker").classList.add("hidden");
});
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}

setInterval(() => {
  if (!latest?.turnDeadline || latest.status !== "playing") return;
  const seconds = Math.max(0, Math.ceil((latest.turnDeadline - Date.now()) / 1000));
  const el = $("timerMessage");
  if (el && latest.pendingDraw > 0) el.textContent = `تراكم السحب: ${latest.pendingDraw} ورقة · ${seconds} ثانية`;
  else if (el) el.textContent = `الوقت المتبقي: ${seconds} ثانية`;
}, 250);
