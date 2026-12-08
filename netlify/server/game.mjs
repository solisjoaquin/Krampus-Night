// Motor de reglas v2 de Krampus Night. Puro (sin red ni timers) para poder simularlo.
export const MIN_PLAYERS = 4, MAX_PLAYERS = 10, CAP = 3;
// jugadores: [casas, límite de rondas]  (4 = modo prueba)
const TABLE = { 4: [4, 8], 5: [5, 8], 6: [6, 8], 7: [6, 9], 8: [7, 9], 9: [8, 9], 10: [8, 8] };
export const TIMES = { choose: 25, cruce: 15, results: 12, vote: 45, duel: 10, intro: 45 };

const shuffle = (a, rnd) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export class Game {
  constructor(list, rnd = Math.random) {
    this.rnd = rnd;
    const n = list.length, [nh, limit] = TABLE[n];
    const roles = ["santa", "krampus", ...(n >= 7 ? ["ayudante"] : [])];
    while (roles.length < n) roles.push("reno");
    const rs = shuffle(roles, rnd);
    this.players = list.map((p, i) => ({ id: p.id, name: p.name, role: rs[i], duende: false, out: false, since: null, sleep: 0, last: null }));
    this.houses = Array.from({ length: nh }, () => ({ n: 0, blocked: false, huellas: null, ruido: null }));
    Object.assign(this, { limit, round: 0, phase: "idle", choices: {}, freeze: null, lastFreeze: -9, accLeft: 3,
      voteDone: false, votes: {}, cruce: null, log: [], notes: {}, winner: null, reason: "", deadline: 0 });
  }
  p(id) { return this.players.find(x => x.id === id); }
  by(role) { return this.players.find(x => x.role === role); }
  say(k, p = {}) { this.log.push({ r: this.round, k, p }); if (this.log.length > 40) this.log.shift(); }
  note(id, k, p = {}) { (this.notes[id] ||= []).push({ k, p }); }
  get open() { return this.houses.filter(h => !h.blocked).length; }
  // Un duende manda regalo una ronda por medio, contando desde la ronda en que cayó:
  // cae en la ronda R, no juega R+1, regala en R+2, no juega R+3, regala en R+4...
  canGift(x) { const d = this.round - x.since; return d >= 2 && d % 2 === 0; }
  // quién debe elegir casa esta ronda
  choosers() { return this.players.filter(x => !x.out && (x.duende ? this.canGift(x) : x.sleep === 0)); }
  voters() { return this.players.filter(x => !x.out); }

  intro() { this.phase = "intro"; this.ready = {}; }
  setReady(id) { if (this.phase !== "intro" || !this.p(id)) return false; this.ready[id] = true; return true; }
  beginRound() { this.round++; this.phase = "choose"; this.choices = {}; this.freeze = null; this.cruce = null; this.notes = {}; }
  setChoice(id, h) {
    const x = this.p(id);
    if (this.phase !== "choose" || !x || !this.choosers().includes(x) || !Number.isInteger(h) || h < 0 || h >= this.houses.length) return false;
    this.choices[id] = h; return true;
  }
  setFreeze(id, h) {
    const x = this.p(id);
    if (this.phase !== "choose" || x?.role !== "ayudante" || x.sleep || this.round - this.lastFreeze < 2) return false;
    if (h === null) { this.freeze = null; return true; }
    if (!Number.isInteger(h) || h < 0 || h >= this.houses.length) return false;
    this.freeze = h; return true;
  }
  resolveChoices() {
    const r = this.round, H = this.houses;
    for (const x of this.choosers()) {
      if (this.choices[x.id] == null) {
        const open = H.map((_, i) => i).filter(i => !H[i].blocked), pool = open.length ? open : H.map((_, i) => i);
        this.choices[x.id] = x.last != null && !H[x.last].blocked ? x.last : pool[Math.floor(this.rnd() * pool.length)];
      }
      x.last = this.choices[x.id];
    }
    const hp = this.by("ayudante"); let fz = null;
    if (hp && hp.sleep === 0 && this.freeze != null && r - this.lastFreeze >= 2) { fz = this.freeze; this.lastFreeze = r; }
    const gifts = shuffle(this.choosers().filter(x => x.duende || x.role === "santa" || x.role === "reno").map(x => this.choices[x.id]), this.rnd);
    for (const h of gifts) { const c = H[h]; if (h === fz || c.blocked) continue; if (++c.n >= CAP) c.blocked = true; }
    const gp = this.by("krampus"); let set = [];
    if (gp.sleep === 0) {
      const gh = this.choices[gp.id], c = H[gh];
      if (!c.blocked && c.n > 0) { c.n--; c.huellas = r; }
      // un duende que mandó su regalo a la casa del Krampus queda fuera de la partida (no cuenta como cruce)
      for (const x of this.players) if (x.duende && !x.out && this.choices[x.id] === gh) { x.out = true; this.note(x.id, "elfCaught", { h: gh + 1 }); this.say("elfOut", { name: x.name }); }
      set = this.players.filter(x => x !== gp && !x.duende && x.sleep === 0 && x.role !== "ayudante" && this.choices[x.id] === gh);
    }
    this.players.forEach(x => { if (x.sleep > 0) x.sleep--; });
    if (!set.length) return this.endRound();
    // Duelo: si el cruce no tiene incógnita (al Krampus solo le queda Santa como blanco, y Santa
    // solo puede acusar al Krampus o ya no tiene acusaciones), se resuelve con un minijuego.
    const sa = this.by("santa");
    const gT = this.players.filter(y => y !== gp && !y.duende && y.role !== "ayudante").length;
    const sT = this.players.filter(y => y !== sa && !y.duende).length;
    if (set.includes(sa) && gT === 1 && (sT === 1 || this.accLeft < 1)) {
      this.duel = { picks: {}, hist: [], s: 0, g: 0, flip: this.rnd() < 0.5 };
      this.note(gp.id, "cross1"); this.note(sa.id, "krampusHere"); this.phase = "duel"; return;
    }
    this.cruce = { h: this.choices[gp.id], set: set.map(x => x.id), gt: undefined, st: undefined };
    if (!set.includes(this.by("santa")) || this.accLeft < 1) this.cruce.st = null;
    this.note(gp.id, set.length === 1 ? "cross1" : "crossN", { n: set.length });
    set.forEach(x => this.note(x.id, "krampusHere"));
    this.phase = "cruce";
  }
  accuse(id, t) {
    const c = this.cruce, x = this.p(id), y = t == null ? null : this.p(t);
    if (this.phase !== "cruce" || !x || (t != null && !y) || (y && (y === x || y.duende))) return false;
    if (x.role === "krampus" && c.gt === undefined) { if (y?.role === "ayudante") return false; c.gt = y ? y.id : null; return true; }
    if (x.role === "santa" && c.st === undefined) { c.st = y ? y.id : null; return true; }
    return false;
  }
  waitingCruce() { const c = this.cruce; return [c.gt === undefined && this.by("krampus").id, c.st === undefined && this.by("santa").id].filter(Boolean); }
  resolveCruce() {
    const { h, set, gt, st } = this.cruce, s = this.by("santa"); let nw = false, gw = false;
    if (st) { if (this.p(st).role === "krampus") nw = true; else { this.accLeft--; this.note(s.id, "accFail", { n: this.accLeft }); } }
    if (gt) {
      const t = this.p(gt);
      if (!set.includes(t.id)) { this.houses[h].ruido = this.round; this.say("noise", { h: h + 1 }); }
      else if (t.role === "reno") { t.duende = true; t.since = this.round; this.say("elf", { name: t.name, r: this.round + 2 }); }
      else if (t.role === "santa") gw = true;
    }
    this.cruce = null;
    if (nw) this.end("navidad", "r_santa"); // si ambos aciertan, gana Navidad
    else if (gw) this.end("krampus", "r_krampus");
    else this.endRound();
  }
  // Duelo al mejor de 3: Carbón rompe Tijeras, Tijeras cortan Papel de regalo, Papel envuelve Carbón.
  duelPick(id, mv) {
    const x = this.p(id);
    if (this.phase !== "duel" || !x || (x.role !== "santa" && x.role !== "krampus") || typeof mv !== "string" || !/^[cpt]$/.test(mv)) return false;
    this.duel.picks[id] = mv; return true;
  }
  waitingDuel() { return [this.by("santa").id, this.by("krampus").id].filter(id => this.duel.picks[id] == null); }
  resolveDuel() {
    const d = this.duel, s = this.by("santa").id, g = this.by("krampus").id, rnd = () => "cpt"[Math.floor(this.rnd() * 3)];
    const ms = d.picks[s] ?? rnd(), mg = d.picks[g] ?? rnd(), beats = { c: "t", t: "p", p: "c" };
    const w = ms === mg ? null : beats[ms] === mg ? "s" : "g";
    d.picks = {}; d.hist.push({ s: ms, g: mg, w });
    if (w === "s") d.s++; if (w === "g") d.g++;
    const santaWins = d.s >= 2 ? true : d.g >= 2 ? false : d.hist.length >= 7 ? this.rnd() < 0.5 : null;
    if (santaWins === true) this.end("navidad", "r_duel_santa");
    else if (santaWins === false) this.end("krampus", "r_duel_krampus");
  }
  end(w, why) { this.winner = w; this.reason = why; this.phase = "ended"; }
  endRound() {
    if (this.houses.every(h => h.blocked)) return this.end("navidad", "r_all");
    if (this.round >= this.limit) return this.end("krampus", "r_dawn");
    if (this.open <= 1 && !this.voteDone) { this.phase = "vote"; this.votes = {}; return; }
    this.phase = "results";
  }
  advance() { this.beginRound(); }
  vote(id, t) { const x = this.p(id), y = this.p(t); if (this.phase !== "vote" || !x || !y || x.out || y.out || t === id) return false; this.votes[id] = t; return true; }
  resolveVote() {
    const c = {}; Object.values(this.votes).forEach(t => (c[t] = (c[t] || 0) + 1));
    const top = Math.max(0, ...Object.values(c)), w = Object.keys(c).filter(k => c[k] === top);
    this.voteDone = true;
    if (w.length === 1) {
      const t = this.p(w[0]);
      if (t.role === "krampus") return this.end("navidad", "r_vote");
      t.sleep = 1; this.say("voteSleep", { name: t.name });
    } else this.say("voteTie");
    this.phase = "results";
  }
  view(id) {
    const x = this.p(id), c = this.cruce, o = this.phase === "ended";
    const mate = x.role === "krampus" ? this.by("ayudante") : x.role === "ayudante" ? this.by("krampus") : null;
    let cr = null;
    if (c) {
      if (x.role === "krampus") { const tg = this.players.filter(y => y !== x && !y.duende && y.role !== "ayudante").map(y => y.id); cr = { kind: "krampus", n: c.set.length, all: c.set.length === tg.length, done: c.gt !== undefined, targets: tg }; }
      else if (x.role === "santa" && c.set.includes(id) && this.accLeft > 0) cr = { kind: "santa", done: c.st !== undefined, targets: this.players.filter(y => y !== x && !y.duende).map(y => y.id) };
      else if (c.set.includes(id)) cr = { kind: "info" };
    }
    let du = null;
    if (this.duel && (this.phase === "duel" || (this.phase === "ended" && this.duel.hist.length))) {
      const d = this.duel, me = x.role === "santa" ? "s" : x.role === "krampus" ? "g" : null, op = me === "s" ? "g" : "s";
      du = me ? { me: true, picked: d.picks[id] != null, mine: d[me], theirs: d[op], hist: d.hist.map(e => ({ a: e[me], b: e[op], r: e.w === null ? "tie" : e.w === me ? "win" : "lose" })) } : {
        // Espectadores: ven jugadas y marcador en vivo, pero anónimos (Duelista A/B al azar), para no revelar quién es quién.
        me: false, ...(() => { const A = d.flip ? "g" : "s", B = A === "s" ? "g" : "s";
          return { a: d[A], b: d[B], hist: d.hist.map(e => ({ a: e[A], b: e[B], r: e.w === null ? "tie" : e.w === A ? "a" : "b" })) }; })() };
    }
    return { phase: this.phase, round: this.round, limit: this.limit, houses: this.houses, log: this.log.slice(-15), winner: this.winner, reason: this.reason,
      cruce: cr, duel: du,
      players: this.players.map(y => ({ id: y.id, name: y.name, duende: y.duende, out: y.out, sleep: y.sleep > 0, role: o ? y.role : undefined })),
      you: { id, role: x.role, ready: !!this.ready?.[id], duende: x.duende, out: x.out, sleep: x.sleep > 0, acc: x.role === "santa" ? this.accLeft : undefined, mate: mate?.id,
        gift: x.duende ? this.canGift(x) : null, next: x.duende ? x.since + 2 * Math.max(1, Math.ceil((this.round - x.since) / 2)) : null,
        choice: this.choices[id], voted: this.votes[id], notes: this.notes[id] || [],
        canFreeze: x.role === "ayudante" && this.round - this.lastFreeze >= 2, freeze: x.role === "ayudante" ? this.freeze : undefined } };
  }
}