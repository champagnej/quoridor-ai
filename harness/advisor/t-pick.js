// What Expert picks at a ply of a saved game, with the shipped fence pruning or with every legal fence in the list.
//   node harness/advisor/t-pick.js <game id> <ply> <searches> [moves to report ...]      (PRUNE=0 turns pruning off)
const L = require("./t-lib.js");
const {Bot} = require("../../src/js/bot.js");
const EXPERT = {pruneWalls: process.env.PRUNE !== "0", timeMs: Infinity, reuse: 0, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, earlyStop: 0, openingFull: 0};
class PBot extends Bot {
    preferProgress(info, rootState, choice) { this.rootKids = info.children; return super.preferProgress(info, rootState, choice); }
}
const [id, ply, iters, ...report] = process.argv.slice(2);
const g = L.loadId(id), s = L.B.state(g.positions[+ply]);
let seed = 12345; const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
const bot = new PBot(Object.assign({}, EXPERT, {maxIters: +iters, rand}));
const t0 = Date.now(), m = bot.chooseMove(s.clone()), ms = Date.now() - t0;
const kids = (bot.rootKids || []).filter(k => k.n).map(k => ({n: L.B.name(s, k.move), v: k.n, w: k.w / k.n})).sort((a, b) => b.v - a.v);
const played = g.record.moves[+ply], pn = played ? L.B.A.notation(played.move, g.rows) : "";
console.log(`${id} pos ${ply} ${EXPERT.pruneWalls ? "pruned" : "all fences"}: picks ${L.B.name(s, m)} at ${(bot.lastStats.winRate * 100).toFixed(0)}% (game: ${pn}${played?.stats ? " at " + Math.round(played.stats.winRate * 100) + "%" : ""}); ${ms} ms`);
console.log("   top: " + kids.slice(0, 6).map(k => `${k.n} ${k.v} ${(k.w * 100).toFixed(0)}%`).join(", ") + " | " + [pn, ...report].map(n => { const k = kids.find(k => k.n === n); return k ? `${n} ${k.v} ${(k.w * 100).toFixed(0)}%` : n + " not searched"; }).join(", "));
