// Replays a saved game's position at other fence counts: what Expert (fixed searches) picks at a ply when each side
// holds N more or fewer fences than in the game.  node fence-sweep.js <id> <ply> <searches> <N,N,...>
const L = require("./t-lib.js");
const {Bot} = require("../../src/js/bot.js");
const [id, ply, iters, list] = process.argv.slice(2);
const g = L.loadId(id), base = g.record.fences.bot;
for (const n of list.split(",").map(Number)) {
    const s = L.B.state(g.positions[+ply]);
    for (let p = 0; p < 2; p++) s.wallsLeft[p] = Math.max(0, s.wallsLeft[p] + n - base);
    let seed = 12345; const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    const bot = new Bot({maxIters: +iters, timeMs: Infinity, reuse: 0, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, earlyStop: 0, openingFull: 0, rand});
    const m = bot.chooseMove(s.clone());
    console.log(`${id} ply ${ply} at ${n} fences (left ${s.wallsLeft[0]}/${s.wallsLeft[1]}): ${L.B.name(s, m)} at ${(bot.lastStats.winRate * 100).toFixed(0)}%`);
}
