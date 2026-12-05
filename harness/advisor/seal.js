// How close is a side to sealing its route (no single fence can lengthen it)? Greedy count of its own fences.
//   node harness/advisor/seal.js <game file> <ply index>[,more] [bot move names to try at that ply...]
const B = require("./big.js");
const [file, plies, ...tries] = process.argv.slice(2);
const g = B.load(require("path").resolve(file));
function bestVs(s, p) {
    let b = 0; const d0 = s.dist(p);
    for (let id = 0; id < s.fences.length; id++) { const m = s.H0 + id; if (!s.canPlay(m)) continue; const t = s.clone(); t.play(m); b = Math.max(b, t.dist(p) - d0); }
    return b;
}
// Greedy: side p places fences (keeping its own route length) to drive bestVs(p) to 0. Returns fences used (cap 4).
function sealCount(s0, p) {
    let s = s0.clone();
    for (let k = 0; k <= 4; k++) {
        const now = bestVs(s, p);
        if (now === 0) return k;
        if (k === 4) return 5;
        let pick = null, pickBest = now;
        const d = s.dist(p);
        for (let id = 0; id < s.fences.length; id++) {
            const m = s.H0 + id, t = s.clone();
            t.turn = p === (t.turn & 1) ? t.turn : t.turn; // place as if it were p's fence
            if (!t.canPlay(m)) continue;
            t.play(m);
            if (t.dist(p) > d) continue;
            const b = bestVs(t, p);
            if (b < pickBest) { pickBest = b; pick = t; }
        }
        if (!pick) return 5;
        s = pick;
    }
}
for (const ply of plies.split(",").map(Number)) {
    const s = B.state(g.positions[ply]);
    console.log(`pos ${ply}: his seal count ${sealCount(s, g.human)}, bot seal count ${sealCount(s, g.bot)}`);
    for (const t of tries) { const u = s.clone(); u.play(B.parse(u, t)); console.log(`  after bot ${t}: his seal count ${sealCount(u, g.human)}, his route ${u.dist(g.human)}, best fence vs him +${bestVs(u, g.human)}`); }
}
