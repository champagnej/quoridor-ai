// The app's Expert routine: move at ply P-2, ponder on his turn, then pick at ply P (reusing the tree).
//   node harness/advisor/ponder-pick.js <game file> <ply index> <ponder searches> [seeds]
const B = require("./big.js"), {Bot} = require("../../src/js/bot.js"), P = require("./players19.js");
const [file, ply, ponder, seeds = "4"] = process.argv.slice(2);
const g = B.load(require("path").resolve(file)), i = Number(ply);
const EXPERT = {timeMs: 900, coldTimeMs: 1500, earlyStop: 1, minVisits: 32000, maxTimeMs: 5000, marginPlay: 1, waitingPlay: 1, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4};
for (let k = 0; k < Number(seeds); k++) {
    const bot = new Bot(Object.assign({}, EXPERT, {rand: P.rng(31 + k)}));
    // Its own earlier move, as played in the game, then his reply.
    const s0 = B.state(g.positions[i - 2]);
    bot.chooseMove(s0.clone());
    const s1 = B.state(g.positions[i - 1]);
    bot.lastMove = (() => { const r = g.record.moves[i - 2]; for (const m of s0.legalMoves ? s0.legalMoves() : []) { const t = s0.clone(); t.play(m); } return bot.lastMove; })();
    let done = 0;
    if (Number(ponder) > 0 && bot.ponderStart(s1.clone())) while (done < Number(ponder)) { const n = bot.ponderStep(40); if (!n) break; done += n; }
    const s = B.state(g.positions[i]), m = bot.chooseMove(s.clone());
    console.log(`seed ${k}: ${B.name(s, m)} (${Math.round(100 * bot.lastStats.winRate)}%), pondered ${done}, reused ${bot.lastStats.reused}`);
}
