// Expert with fence pruning off (A) against the shipped Expert (B), same searches a move, from saved starts, both seats.
//   node duel.js <iters> <id:ply> [<id:ply> ...]
const path = require("path"), os = require("os");
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
const L = require("./t-lib.js");
const {Bot} = require("../../src/js/bot.js");
const EXPERT = {timeMs: Infinity, reuse: 0, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, earlyStop: 1};
const rng = seed => { let x = seed | 0 || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; }; };
const [iters, ...starts] = process.argv.slice(2);
let aWins = 0, games = 0, tA = 0, tB = 0, nA = 0, nB = 0;
for (const [k, start] of starts.entries()) for (const aSeat of [0, 1]) {
    const [id, ply] = start.split(":"), g = L.loadId(id), s = L.B.state(g.positions[+ply]);
    const bots = [];
    bots[aSeat] = new Bot(Object.assign({}, EXPERT, {maxIters: +iters, rand: rng(1000 + k * 2 + aSeat), pruneWalls: false}));
    bots[1 - aSeat] = new Bot(Object.assign({}, EXPERT, {maxIters: +iters, rand: rng(5000 + k * 2 + aSeat)}));
    let plies = 0;
    while (s.winner === -1 && plies++ < 500) {
        const t0 = Date.now(), who = s.toMove, m = bots[who].chooseMove(s.clone());
        if (who === aSeat) { tA += Date.now() - t0; nA++; } else { tB += Date.now() - t0; nB++; }
        s.play(m);
    }
    const lead = s.dist(1 - aSeat) - s.dist(aSeat), won = s.winner === aSeat;
    aWins += won; games++;
    console.log(`${start} A as pawn ${aSeat}${aSeat === g.bot ? " (bot's seat)" : " (his seat)"}: ${won ? "WON" : "lost"} by ${Math.abs(lead)}, ${plies} plies, fences left A ${s.wallsLeft[aSeat]} B ${s.wallsLeft[1 - aSeat]}`);
}
console.log(`no-prune won ${aWins} of ${games}; ms a move: no-prune ${(tA / nA).toFixed(0)}, shipped ${(tB / nB).toFixed(0)}`);
