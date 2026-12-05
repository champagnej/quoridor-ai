"use strict";
// Seal cost (2026-12-05): the region measure only changes when the LAST piece of a seal lands, so a barrier built in
// pieces (his he7, vf6, hc7, ha7 in 9qmm) scores nothing until it is done. Seal cost moves with every piece:
// corridor S_k = squares within k extra steps of a shortest route (d_from_pawn + d_to_goal <= route + k); its open
// boundary = open edges from S_k to squares outside it; fences needed to close it ~ ceil(boundary / 2). Seal cost =
// the cheapest over k in {0, 2, 4, 6}, with the corridor size, so a cheap seal of a small corridor shows up.
//   node harness/advisor/sealcost.js <ids>
const L = require("./t-lib.js"), {B} = L;
function sealCost(s, p, ks = [0, 2, 4, 6]) {
    const {cols, cells} = s.shape, open = s.open, delta = [-cols, cols, -1, 1];
    const toGoal = s.buildDistanceMap(p, new Int16Array(cells));
    // Distance from the pawn: BFS.
    const from = new Int16Array(cells).fill(32767), q = new Int32Array(cells);
    let h = 0, t = 0;
    from[s.pos[p]] = 0; q[t++] = s.pos[p];
    while (h < t) { const v = q[h++]; for (let k = 0; k < 4; k++) if (open[v] & (1 << k)) { const w = v + delta[k]; if (from[w] === 32767) { from[w] = from[v] + 1; q[t++] = w; } } }
    const route = toGoal[s.pos[p]];
    let best = null;
    for (const k of ks) {
        let size = 0, edges = 0;
        for (let v = 0; v < cells; v++) {
            if (from[v] + toGoal[v] > route + k) continue;
            size++;
            for (let d = 0; d < 4; d++) if (open[v] & (1 << d)) { const w = v + delta[d]; if (from[w] + toGoal[w] > route + k) edges++; }
        }
        const fences = Math.ceil(edges / 2);
        if (!best || fences < best.fences || (fences === best.fences && size < best.size)) best = {k, size, edges, fences};
    }
    return best;
}
module.exports = {sealCost};
if (require.main === module) {
    const {region} = require("./region.js");
    for (const id of process.argv[2].split(",")) {
        const g = L.loadId(id), him = g.human, bot = g.bot;
        console.log(`== ${id} (him pawn ${him})`);
        for (let i = 1; i < Math.min(g.positions.length, 26); i++) {
            const a = B.state(g.positions[i - 1]), s = B.state(g.positions[i]);
            if (s.winner !== -1) break;
            const mover = a.toMove, who = mover === him ? "him" : "bot";
            const move = a.pos[mover] !== s.pos[mover] ? B.name(a, s.pos[mover]) : B.name(a, a.H0 + s.fences.findIndex((x, k) => x === 2 && a.fences[k] !== 2));
            const sh = sealCost(s, him), sb = sealCost(s, bot);
            console.log(`${String(i).padStart(3)} ${who} ${move.padEnd(5)} him: seal cost ${sh.fences} (corridor ${sh.size}, k ${sh.k}) region ${region(s, him)} | bot: seal cost ${sb.fences} (corridor ${sb.size}, k ${sb.k}) region ${region(s, bot)}`);
        }
    }
}
