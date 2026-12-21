const COLORS = ["red", "yellow", "green", "blue"];
const COLOR_NAMES = { red: "أحمر", yellow: "أصفر", green: "أخضر", blue: "أزرق" };

function makeDeck() {
  const deck = [];
  let id = 1;
  for (const color of COLORS) {
    deck.push({ id: String(id++), color, value: "0", type: "number" });
    for (let n = 1; n <= 9; n++) {
      for (let copy = 0; copy < 2; copy++) deck.push({ id: String(id++), color, value: String(n), type: "number" });
    }
    for (const type of ["skip", "reverse", "draw2"]) {
      for (let copy = 0; copy < 2; copy++) {
        const value = type === "skip" ? "تخطي" : type === "reverse" ? "عكس" : "+2";
        deck.push({ id: String(id++), color, value, type });
      }
    }
  }
  for (let copy = 0; copy < 4; copy++) {
    deck.push({ id: String(id++), color: "wild", value: "تغيير اللون", type: "wild" });
    deck.push({ id: String(id++), color: "wild", value: "+4", type: "wild4" });
  }
  return deck;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function createRoom(host) {
  let code;
  do { code = Math.random().toString(36).slice(2, 6).toUpperCase(); } while (!code);
  return { code, players: [{ ...host, hand: [], missedTurns: 0 }], status: "waiting", deck: [], discard: [], current: 0, direction: 1, activeColor: null, winner: null, unoPending: null, pendingDraw: 0, pendingDrawType: null, turnDeadline: null };
}
function joinRoom(room, player) {
  if (room.status !== "waiting") throw new Error("اللعبة بدأت بالفعل.");
  if (room.players.length >= 4) throw new Error("الغرفة مكتملة. الحد الأقصى 4 لاعبين.");
  if (room.players.some(p => p.id === player.id)) throw new Error("أنت موجود في الغرفة بالفعل.");
  room.players.push({ ...player, hand: [], missedTurns: 0 });
}
function nextIndex(room, steps = 1) {
  return (room.current + room.direction * steps + room.players.length * 10) % room.players.length;
}
function startGame(room) {
  if (room.players.length < 2) throw new Error("تحتاج اللعبة إلى لاعبين على الأقل.");
  if (room.status !== "waiting") throw new Error("اللعبة بدأت بالفعل.");
  room.deck = shuffle(makeDeck());
  room.players.forEach(p => { p.hand = room.deck.splice(0, 8); p.missedTurns = 0; });
  let first = room.deck.shift();
  while (first.type === "wild4" || first.type === "wild") {
    room.deck.push(first);
    first = room.deck.shift();
  }
  room.discard = [first];
  room.activeColor = first.color;
  room.current = 0;
  room.direction = 1;
  room.pendingDraw = 0;
  room.pendingDrawType = null;
  room.status = "playing";
  room.turnDeadline = Date.now() + 20000;
  if (first.type === "skip") room.current = nextIndex(room);
  if (first.type === "draw2") {
    room.players[room.current].hand.push(room.deck.shift(), room.deck.shift());
    room.current = nextIndex(room);
  }
}
function refill(room) {
  if (room.deck.length) return;
  if (room.discard.length <= 1) return;
  const top = room.discard.pop();
  room.deck = shuffle(room.discard);
  room.discard = [top];
}
function takeCards(room, count) {
  const cards = [];
  for (let i = 0; i < count; i++) {
    refill(room);
    if (!room.deck.length) break;
    cards.push(room.deck.shift());
  }
  return cards;
}
function canPlay(card, top, activeColor, room) {
  if (room.pendingDraw > 0) {
    // During a draw chain, only another draw card of the same type may be stacked.
    return card.type === room.pendingDrawType &&
      (card.color === activeColor || card.type === room.pendingDrawType);
  }
  return card.color === "wild" || card.color === activeColor || card.value === top.value;
}
function advanceTurn(room, steps = 1) {
  room.current = nextIndex(room, steps);
  room.turnDeadline = Date.now() + 20000;
}
function playCard(room, playerId, cardId, chosenColor) {
  if (room.status !== "playing") throw new Error("اللعبة لم تبدأ.");
  const player = room.players[room.current];
  if (player.id !== playerId) throw new Error("ليس دورك الآن.");
  const index = player.hand.findIndex(c => c.id === String(cardId));
  if (index < 0) throw new Error("هذه الورقة ليست في يدك.");
  const card = player.hand[index];
  const top = room.discard[room.discard.length - 1];
  if (!canPlay(card, top, room.activeColor, room)) throw new Error("لا يمكنك لعب هذه الورقة الآن.");
  if ((card.type === "wild" || card.type === "wild4") && !COLORS.includes(chosenColor)) throw new Error("اختر لوناً للمتابعة.");
  player.hand.splice(index, 1);
  player.missedTurns = 0;
  room.discard.push(card);
  room.activeColor = card.color === "wild" ? chosenColor : card.color;
  room.unoPending = player.hand.length === 1 ? player.id : null;
  if (player.hand.length === 0) {
    room.status = "finished";
    room.winner = player.name;
    room.turnDeadline = null;
    return;
  }

  if (card.type === "draw2" || card.type === "wild4") {
    room.pendingDraw += card.type === "draw2" ? 2 : 4;
    room.pendingDrawType = card.type;
    advanceTurn(room);
  } else if (room.pendingDraw > 0) {
    // A matching draw card was stacked; the accumulated penalty moves onward.
    advanceTurn(room);
  } else if (card.type === "reverse") {
    room.direction *= -1;
    // In a two-player game, reverse acts like skip.
    advanceTurn(room, room.players.length === 2 ? 2 : 1);
  } else if (card.type === "skip") {
    advanceTurn(room, 2);
  } else {
    advanceTurn(room);
  }
}
function drawCard(room, playerId) {
  if (room.status !== "playing") throw new Error("اللعبة لم تبدأ.");
  const player = room.players[room.current];
  if (player.id !== playerId) throw new Error("ليس دورك الآن.");
  const amount = room.pendingDraw > 0 ? room.pendingDraw : 1;
  player.hand.push(...takeCards(room, amount));
  player.missedTurns = 0;
  room.pendingDraw = 0;
  room.pendingDrawType = null;
  room.unoPending = null;
  advanceTurn(room);
}
function handleTurnTimeout(room) {
  if (room.status !== "playing" || !room.turnDeadline || Date.now() < room.turnDeadline) return false;
  const player = room.players[room.current];
  if (!player) return false;
  const amount = room.pendingDraw > 0 ? room.pendingDraw : 1;
  player.hand.push(...takeCards(room, amount));
  room.pendingDraw = 0;
  room.pendingDrawType = null;
  room.unoPending = null;
  player.missedTurns = (player.missedTurns || 0) + 1;

  if (player.missedTurns >= 3) {
    room.players.splice(room.current, 1);
    if (room.players.length <= 1) {
      room.status = "finished";
      room.winner = room.players[0]?.name || null;
      room.turnDeadline = null;
      return true;
    }
    room.current = room.current % room.players.length;
  } else {
    room.current = nextIndex(room);
  }
  room.turnDeadline = Date.now() + 20000;
  return true;
}
function callUno(room, playerId) {
  if (room.status !== "playing") throw new Error("اللعبة لم تبدأ.");
  const player = room.players.find(p => p.id === playerId);
  if (!player || player.hand.length !== 1 || room.unoPending !== playerId) throw new Error("يمكنك إعلان UNO عندما يتبقى معك كرت واحد بعد لعب ورقة.");
  room.unoPending = null;
}
function getPublicState(room) {
  return {
    code: room.code, status: room.status,
    players: room.players.map((p, i) => ({ id: p.id, name: p.name, count: p.hand.length, isCurrent: i === room.current })),
    topCard: room.discard.at(-1) || null,
    activeColor: room.activeColor, direction: room.direction,
    winner: room.winner, unoPending: room.unoPending, pendingDraw: room.pendingDraw,
    turnDeadline: room.turnDeadline,
    canStart: room.status === "waiting" && room.players.length >= 2
  };
}
function getPlayerState(room, playerId) {
  const p = room.players.find(x => x.id === playerId);
  return p ? { id: p.id, hand: p.hand } : null;
}
module.exports = { createRoom, joinRoom, startGame, playCard, drawCard, callUno, handleTurnTimeout, getPublicState, getPlayerState };
