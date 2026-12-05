// Upper bound of a side's route: its length after the other side spends up to k fences greedily against it.
//   node harness/advisor/bound.js <game file> <ply index>[,...] [k] [moves to try at the first ply...]
const B = require("./big.js");
const [file, plies, kArg = "3", ...tries] = process.argv.slice(2);
const g = B.load(require("path").resolve(file)), K = Number(kArg);
function upper(s0, p, k) {
    const opp = 1 - p;
    let s = s0.clone();
    for (let j = 0; j < k; j++) {
        s.turn = (s.turn & ~1) | opp;
        if (s.wallsLeft[opp] <= 0) break;
        let best = null, bestD = s.dist(p);
        for (let id = 0; id < s.fences.length; id++) {
            const m = s.H0 + id;
            if (s.fences[id] || !s.canPlay(m)) continue;
            const u = s.clone(); u.play(m);
            const d = u.dist(p);
            if (d > bestD) { bestD = d; best = u; }
        }
        if (!best) break;
        s = best;
    }
    return s.dist(p);
}
const show = (s, label) => console.log(`${label}: his route ${s.dist(g.human)} (upper ${upper(s, g.human, K)}), bot route ${s.dist(g.bot)} (upper ${upper(s, g.bot, K)})`);
const list = plies.split(",").map(Number);
for (const ply of list) show(B.state(g.positions[ply]), `pos ${ply}`);
for (const t of tries) { const s = B.state(g.positions[list[0]]); s.play(B.parse(s, t)); show(s, `  pos ${list[0]} + ${t}`); }
module.exports = {upper};
