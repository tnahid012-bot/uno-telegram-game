require("dotenv").config();
const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");
const {
  createRoom, joinRoom, startGame, playCard, drawCard, callUno,
  getPublicState, getPlayerState, handleTurnTimeout
} = require("./uno-game");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;
const rooms = new Map();
const socketPlayers = new Map();

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true }));

function verifyTelegramInitData(initData) {
  const token = process.env.BOT_TOKEN;
  if (!token || !initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const calculated = crypto.createHmac("sha256", secret).update(dataCheckString).digest("hex");
  const a = Buffer.from(calculated, "hex");
  const b = Buffer.from(hash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Date.now() / 1000 - authDate > 86400) return null;
  try {
    return JSON.parse(params.get("user") || "{}");
  } catch {
    return null;
  }
}

function getIdentity(socket, suppliedName) {
  const initData = socket.handshake.auth?.initData || "";
  const telegramUser = verifyTelegramInitData(initData);
  if (telegramUser?.id) {
    const name = [telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(" ");
    return { id: `tg_${telegramUser.id}`, name: name || "لاعب تيليجرام" };
  }
  if (process.env.ALLOW_DEV_LOGIN === "true") {
    const name = String(suppliedName || "لاعب").trim().slice(0, 20) || "لاعب";
    return { id: `dev_${socket.id}`, name };
  }
  return null;
}

function sendRoom(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) return;
  for (const player of room.players) {
    const sockId = socketPlayers.get(player.id);
    if (sockId) {
      io.to(sockId).emit("room:update", {
        state: getPublicState(room),
        me: getPlayerState(room, player.id)
      });
    }
  }
}

function fail(socket, message) {
  socket.emit("game:error", message);
}

io.on("connection", (socket) => {
  socket.on("room:create", ({ name } = {}) => {
    const identity = getIdentity(socket, name);
    if (!identity) return fail(socket, "تعذر التحقق من حساب تيليجرام. افتح اللعبة من البوت.");
    const room = createRoom(identity);
    rooms.set(room.code, room);
    socketPlayers.set(identity.id, socket.id);
    socket.join(room.code);
    socket.emit("room:created", room.code);
    sendRoom(room.code);
  });

  socket.on("room:join", ({ code, name } = {}) => {
    const identity = getIdentity(socket, name);
    if (!identity) return fail(socket, "تعذر التحقق من حساب تيليجرام. افتح اللعبة من البوت.");
    const normalized = String(code || "").trim().toUpperCase();
    const room = rooms.get(normalized);
    if (!room) return fail(socket, "الغرفة غير موجودة.");
    try {
      joinRoom(room, identity);
      socketPlayers.set(identity.id, socket.id);
      socket.join(normalized);
      sendRoom(normalized);
    } catch (e) { fail(socket, e.message); }
  });

  socket.on("game:start", () => {
    const room = [...rooms.values()].find(r => r.players.some(p => socketPlayers.get(p.id) === socket.id));
    if (!room) return fail(socket, "انضم إلى غرفة أولاً.");
    try { startGame(room); sendRoom(room.code); }
    catch (e) { fail(socket, e.message); }
  });

  socket.on("game:play", ({ cardId, chosenColor } = {}) => {
    const room = [...rooms.values()].find(r => r.players.some(p => socketPlayers.get(p.id) === socket.id));
    const player = room?.players.find(p => socketPlayers.get(p.id) === socket.id);
    if (!room || !player) return fail(socket, "لم يتم العثور على غرفتك.");
    try { playCard(room, player.id, cardId, chosenColor); sendRoom(room.code); }
    catch (e) { fail(socket, e.message); }
  });

  socket.on("game:draw", () => {
    const room = [...rooms.values()].find(r => r.players.some(p => socketPlayers.get(p.id) === socket.id));
    const player = room?.players.find(p => socketPlayers.get(p.id) === socket.id);
    if (!room || !player) return fail(socket, "لم يتم العثور على غرفتك.");
    try { drawCard(room, player.id); sendRoom(room.code); }
    catch (e) { fail(socket, e.message); }
  });

  socket.on("game:uno", () => {
    const room = [...rooms.values()].find(r => r.players.some(p => socketPlayers.get(p.id) === socket.id));
    const player = room?.players.find(p => socketPlayers.get(p.id) === socket.id);
    if (!room || !player) return fail(socket, "لم يتم العثور على غرفتك.");
    try { callUno(room, player.id); sendRoom(room.code); }
    catch (e) { fail(socket, e.message); }
  });

  socket.on("disconnect", () => {
    for (const [playerId, sockId] of socketPlayers.entries()) {
      if (sockId === socket.id) socketPlayers.delete(playerId);
    }
  });
});

setInterval(() => {
  for (const room of rooms.values()) {
    if (handleTurnTimeout(room)) sendRoom(room.code);
  }
}, 500);

server.listen(PORT, () => console.log(`UNO server running on ${PORT}`));
