// Servidor WebSocket de Krampus Night para Netlify Server.
// Las salas viven en memoria de la instancia (suficiente para el MVP, ver README).
import { upgradeWebSocket, getWebSockets, onShutdown } from "@netlify/server";
import { Game, MIN_PLAYERS, MAX_PLAYERS, TIMES } from "./game.mjs";

const rooms = new Map();
const send = (ws, m) => { try { ws.send(JSON.stringify(m)); } catch {} };
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, n);
const uid = () => crypto.randomUUID().slice(0, 8);
const newCode = () => {
  const L = "ABCDEFGHJKLMNPQRSTUVWXYZ"; let c;
  do c = Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join(""); while (rooms.has(c));
  return c;
};
const online = (room, id) => !!room.players.find(p => p.id === id)?.ws;

function push(room) {
  const g = room.game;
  for (const p of room.players) {
    if (!p.ws) continue;
    send(p.ws, { t: "state", code: room.code, me: p.id, host: p.host, min: MIN_PLAYERS, chat: room.chat.slice(-30),
      players: room.players.map(q => ({ id: q.id, name: q.name, on: !!q.ws, host: q.host })),
      left: g?.deadline ? Math.max(0, g.deadline - Date.now()) : 0,
      game: g && g.p(p.id) ? g.view(p.id) : null });
  }
}
// Arranca el temporizador de la fase actual (en pausa si no hay nadie conectado).
function enter(room) {
  clearTimeout(room.timer); room.timer = null;
  const g = room.game, s = g && TIMES[g.phase];
  if (s && room.players.some(p => p.ws)) { g.deadline = Date.now() + s * 1000; room.timer = setTimeout(() => fire(room), s * 1000); }
  else if (g) g.deadline = 0;
  push(room);
}
function fire(room) {
  const g = room.game; if (!g) return;
  if (g.phase === "intro") g.beginRound();
  else if (g.phase === "choose") g.resolveChoices();
  else if (g.phase === "cruce") g.resolveCruce();
  else if (g.phase === "vote") g.resolveVote();
  else if (g.phase === "duel") g.resolveDuel();
  else if (g.phase === "results") g.advance();
  enter(room);
}
// Si todos los conectados ya decidieron, se resuelve sin esperar el temporizador.
function check(room) {
  const g = room.game;
  const pend = g.phase === "intro" ? g.players.map(x => x.id).filter(id => !g.ready[id])
    : g.phase === "choose" ? g.choosers().map(x => x.id).filter(id => g.choices[id] == null)
    : g.phase === "cruce" ? g.waitingCruce()
    : g.phase === "vote" ? g.voters().filter(x => g.votes[x.id] == null).map(x => x.id)
    : g.phase === "duel" ? g.waitingDuel() : null;
  if (pend && !pend.some(id => online(room, id))) fire(room); else push(room);
}
function attach(room, p, ws, ctx, isNew) {
  if (isNew) room.players.push(p);
  if (p.ws && p.ws !== ws) { try { p.ws.close(1000, "replaced"); } catch {} }
  p.ws = ws; ctx.room = room; ctx.pid = p.id; room.seen = Date.now();
  if (room.game && !room.timer) enter(room); else push(room);
}

function onMsg(ws, ctx, m) {
  if (m.t === "ping") return send(ws, { t: "pong" });
  const tok = clean(m.token, 64);
  if (m.t === "create") {
    if (tok.length < 8) return;
    const room = { code: newCode(), players: [], game: null, timer: null, chat: [], seen: Date.now() };
    rooms.set(room.code, room);
    return attach(room, { id: uid(), name: clean(m.name, 14) || "Player", token: tok, host: true, ws: null }, ws, ctx, true);
  }
  if (m.t === "join" || m.t === "resume") {
    const room = rooms.get(clean(m.code, 4).toUpperCase());
    if (!room) return send(ws, { t: "error", key: "roomNotFound", fatal: m.t === "resume" });
    let p = room.players.find(q => q.token === tok), isNew = false;
    if (!p) {
      if (m.t === "resume") return send(ws, { t: "error", key: "resumeFail", fatal: true });
      if (room.game) return send(ws, { t: "error", key: "started" });
      if (room.players.length >= MAX_PLAYERS) return send(ws, { t: "error", key: "full" });
      p = { id: uid(), name: clean(m.name, 14) || "Player", token: tok, host: false, ws: null }; isNew = true;
    }
    return attach(room, p, ws, ctx, isNew);
  }
  const room = ctx.room; if (!room) return;
  room.seen = Date.now();
  const g = room.game, pid = ctx.pid, me = room.players.find(p => p.id === pid);
  switch (m.t) {
    case "start":
      if (me.host && !g && room.players.length >= MIN_PLAYERS) {
        room.game = new Game(room.players.map(p => ({ id: p.id, name: p.name })));
        room.game.intro(); enter(room);
      } break;
    case "ready": if (g?.setReady(pid)) check(room); break;
    case "choose": if (g?.setChoice(pid, m.house)) check(room); break;
    case "freeze": if (g?.setFreeze(pid, m.house ?? null)) check(room); break;
    case "accuse": if (g?.accuse(pid, m.target ?? null)) check(room); break;
    case "duel": if (g?.duelPick(pid, m.move)) check(room); break;
    case "vote": if (g?.vote(pid, m.target)) check(room); break;
    case "chat": {
      const text = clean(m.text, 140);
      if (text) { room.chat.push({ name: me.name, text }); if (room.chat.length > 50) room.chat.shift(); push(room); }
      break;
    }
    case "rematch":
      if (me.host && g?.phase === "ended") { clearTimeout(room.timer); room.timer = null; room.game = null; push(room); }
      break;
  }
}
function onClose(ws, ctx) {
  const room = ctx.room; if (!room) return;
  const p = room.players.find(q => q.id === ctx.pid);
  if (!p || p.ws !== ws) return;
  p.ws = null; room.seen = Date.now(); push(room);
  if (!room.game) setTimeout(() => { // en el lobby, quien no vuelve en 20 s sale
    if (p.ws || room.game) return;
    room.players = room.players.filter(q => q !== p);
    if (!room.players.length) { rooms.delete(room.code); return; }
    if (!room.players.some(q => q.host)) room.players[0].host = true;
    push(room);
  }, 20000);
}
setInterval(() => { for (const [c, r] of rooms) if (Date.now() - r.seen > 3600e3 && !r.players.some(p => p.ws)) rooms.delete(c); }, 600e3);
onShutdown(() => { for (const s of getWebSockets()) s.close(1012, "Server restarting"); });

export default async (req) => {
  const url = new URL(req.url);
  if (url.pathname === "/ws" && req.headers.get("upgrade") === "websocket") {
    const { socket, response } = upgradeWebSocket(req), ctx = {};
    socket.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      try { onMsg(socket, ctx, m); } catch (err) { console.error(err); send(socket, { t: "error", key: "internal" }); }
    };
    socket.onclose = () => onClose(socket, ctx);
    return response;
  }
  if (url.pathname === "/api/health") return Response.json({ ok: true, rooms: rooms.size });
  return new Response("Not found", { status: 404 });
};