// The app's Expert routine: move at ply P-2, ponder on his turn, then pick at ply P (reusing the tree).
//   node harness/advisor/ponder-pick.js <game file> <ply index> <ponder searches> [seeds]
const B = require("./big.js"), {Bot} = require("../../src/js/bot.js"), P = require("./players19.js");
const [file, ply, ponder, seeds = "4", mode = "played"] = process.argv.slice(2);
// mode "undo": no earlier search in this tree, like after he undoes back to his turn.
const g = B.load(require("path").resolve(file)), i = Number(ply);
const EXTRA = JSON.parse(process.env.OPTS || "{}");
const EXPERT = {timeMs: 900, coldTimeMs: 1500, earlyStop: 1, minVisits: 32000, maxTimeMs: 5000, marginPlay: 1, waitingPlay: 1, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4};
for (let k = 0; k < Number(seeds); k++) {
    const bot = new Bot(Object.assign({}, EXPERT, {rand: P.rng(31 + k)}, EXTRA));
    // Its own earlier move, as played in the game, then his reply.
    const s0 = B.state(g.positions[i - 2]);
    if (mode !== "undo") bot.chooseMove(s0.clone());
    const s1 = B.state(g.positions[i - 1]);
    // Make its last move the one played in the game, so pondering continues that tree like the app does.
    const A = require("../../src/js/analysis.js");
    bot.lastMove = B.parse(s0, A.notation(g.record.moves[i - 2].move, s0.shape.rows));
    let done = 0;
    if (Number(ponder) > 0 && bot.ponderStart(s1.clone())) while (done < Number(ponder)) { const n = bot.ponderStep(40); if (!n) break; done += n; }
    const s = B.state(g.positions[i]), m = bot.chooseMove(s.clone());
    const pool = bot.pool, r = bot.prevRootId, kids = [];
    if (pool && r >= 0) for (let c = pool.nFirst[r], e = c + pool.nLen[r]; c < e; c++) kids.push({m: pool.nMove[c], n: pool.nN[c], w: pool.nW[c] / pool.nN[c], mean: pool.nMean?.[c], prior: pool.nPrior?.[c], flag: pool.nFlags[c], stamp: pool.score?.stamp[c], kids: pool.nLen[c], first: pool.nFirst[c]});
    kids.sort((a, b) => b.n - a.n);
    console.log(`seed ${k}: ${B.name(s, m)} (${Math.round(100 * bot.lastStats.winRate)}%), pondered ${done}, reused ${bot.lastStats.reusedVisits}, searched ${bot.lastStats.iters} in ${Math.round(bot.lastStats.ms)} ms; top ${kids.slice(0, 3).map(x => `${B.name(s, x.m)} ${x.n} ${Math.round(100 * x.w)}% mean ${x.mean?.toFixed(3)} prior ${x.prior?.toFixed(4)} flag ${x.flag} stamp ${x.stamp} kids ${x.kids}@${x.first}`).join(", ")} epoch ${pool.score?.epoch}`);
}
