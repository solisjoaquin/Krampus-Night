// Simulación de balance con jugadores al azar (piso pesimista: los humanos deducen mejor). Uso: node sim.mjs
import { Game } from "./netlify/server/game.mjs";
const pick = a => a[Math.floor(Math.random() * a.length)];
function play(n) {
  const g = new Game(Array.from({ length: n }, (_, i) => ({ id: "p" + i, name: "P" + i }))); g.beginRound();
  for (let k = 0; g.phase !== "ended" && k < 500; k++) {
    if (g.phase === "choose") { g.choosers().forEach(x => g.setChoice(x.id, Math.floor(Math.random() * g.houses.length))); g.by("ayudante") && g.setFreeze(g.by("ayudante").id, 0); g.resolveChoices(); }
    else if (g.phase === "cruce") { const gp = g.by("krampus"), s = g.by("santa");
      g.accuse(gp.id, pick(g.players.filter(y => y !== gp && !y.duende && y.role !== "ayudante")).id);
      if (g.cruce.st === undefined) g.accuse(s.id, pick(g.players.filter(y => y !== s && !y.duende)).id);
      g.resolveCruce(); }
    else if (g.phase === "vote") { g.voters().forEach(x => g.vote(x.id, pick(g.players.filter(y => y !== x)).id)); g.resolveVote(); }
    else if (g.phase === "duel") { g.duelPick(g.by("santa").id, "cpt"[Math.floor(Math.random() * 3)]); g.duelPick(g.by("krampus").id, "cpt"[Math.floor(Math.random() * 3)]); g.resolveDuel(); }
    else if (g.phase === "results") g.advance();
  }
  return g;
}
for (let n = 4; n <= 10; n++) {
  const N = 3000, r = {}; let rounds = 0;
  for (let i = 0; i < N; i++) { const g = play(n); r[g.reason] = (r[g.reason] || 0) + 1; rounds += g.round; }
  console.log(`${n} jugadores · ronda media ${(rounds / N).toFixed(1)}`, Object.entries(r).map(([k, v]) => `${k} ${(100 * v / N).toFixed(0)}%`).join(" | "));
}