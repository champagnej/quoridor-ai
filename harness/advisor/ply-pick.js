// The live Expert's pick at one ply of a saved game: node harness/advisor/ply-pick.js <game file> <ply index> <ms> [seeds]
const B = require("./big.js"), {Bot} = require("../../src/js/bot.js"), P = require("./players19.js");
const [file, ply, ms, seeds = "3"] = process.argv.slice(2);
const g = B.load(require("path").resolve(file));
for (let k = 0; k < Number(seeds); k++) {
    const s = B.state(g.positions[Number(ply)]);
    const bot = new Bot({timeMs: Number(ms), maxIters: Infinity, reuse: 0, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, earlyStop: 1, rand: P.rng(11 + k)});
    const before = s.dist(1 - s.toMove), m = bot.chooseMove(s.clone());
    const t = s.clone(); t.play(m);
    console.log(`seed ${k}: ${B.name(s, m)} (${Math.round(100 * bot.lastStats.winRate)}%), his route +${t.dist(1 - s.toMove) - before}`);
}
