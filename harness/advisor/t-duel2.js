// Two option sets of the test build (t-hist.js) against each other, same searches a move, from saved starts, both seats.
//   A='{"parry":1,"histK":4}' B='{}' node harness/advisor/t-duel2.js <searches> <id:ply> [<id:ply> ...]
// B='{}' is the shipped Expert (the patches do nothing when their options are off). Runs below normal priority.
const os = require("os");
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
const L = require("./t-lib.js"), {Bot} = require("./t-hist.js");
const EXPERT = {timeMs: Infinity, reuse: 0, openingMoves: 3, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, earlyStop: 1};
const rng = seed => { let x = seed | 0 || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; }; };
const optsA = JSON.parse(process.env.A || "{}"), optsB = JSON.parse(process.env.B || "{}");
const [iters, ...starts] = process.argv.slice(2);
let aWins = 0, games = 0, tA = 0, tB = 0, nA = 0, nB = 0;
for (const [k, start] of starts.entries()) for (const aSeat of [0, 1]) {
    const [id, ply] = start.split(":"), g = L.loadId(id), s = L.B.state(g.positions[+ply]);
    const bots = [];
    bots[aSeat] = new Bot(Object.assign({}, EXPERT, optsA, {maxIters: +iters, rand: rng(1000 + k * 2 + aSeat)}));
    bots[1 - aSeat] = new Bot(Object.assign({}, EXPERT, optsB, {maxIters: +iters, rand: rng(5000 + k * 2 + aSeat)}));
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
console.log(`A won ${aWins} of ${games}; ms a move: A ${(tA / nA).toFixed(0)}, B ${(tB / nB).toFixed(0)}`);
