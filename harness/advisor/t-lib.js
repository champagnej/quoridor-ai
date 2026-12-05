"use strict";
// Shared helpers for the territory checks (Fable 5.2, 2026-12-04): load a game by its 4-letter id, best single block,
// greedy worst case, exact two-fence worst case. Nothing here touches src/.
const path = require("path"), fs = require("fs");
const B = require("./big.js");
const dir = path.join(__dirname, "../../games/remote");
const loadId = id => B.load(path.join(dir, fs.readdirSync(dir).find(f => f.includes(id))));
const UN = 32767;
// Best single legal fence by `opp` against p: most steps added to p, ties to least added to opp.
function bestBlock(s, p) {
    const d = [0, 0], o = p ^ 1, d0 = s.dist(p), o0 = s.dist(o);
    s.markPaths();
    let best = -1, bestD = d0, bestO = 1e9;
    for (let id = 0; id < s.fences.length; id++) {
        if (s.fences[id] || !(s.cut[id] & (1 << p))) continue;
        if (!s.fenceDistances(id, d)) continue;
        if (d[p] > bestD || (d[p] === bestD && d[p] > d0 && d[o] < bestO)) { bestD = d[p]; bestO = d[o]; best = id; }
    }
    return {id: best, dist: bestD, own: best < 0 ? o0 : bestO};
}
function place(s, who, id) { s.turn = (s.turn & ~1) | who; s.wallsLeft[who]++; s.play(s.H0 + id); }
// Greedy worst case of p's route: U[j] after j fences by the other side (pawns frozen). Also the other side's own route.
function greedy(s0, p, k) {
    const s = s0.clone(), U = [s.dist(p)], own = [s.dist(p ^ 1)], ids = [];
    for (let j = 1; j <= k; j++) {
        const b = bestBlock(s, p);
        if (b.id < 0) break;
        place(s, p ^ 1, b.id); ids.push(b.id);
        U.push(s.dist(p)); own.push(s.dist(p ^ 1));
    }
    return {U, own, ids, end: s};
}
// Net: most tempi the other side can gain on p with up to k fences: max_j (U[j]-U[0] - j - own cost).
function net(g, k) {
    let best = 0;
    for (let j = 1; j < g.U.length && j <= k; j++) best = Math.max(best, g.U[j] - g.U[0] - j - (g.own[j] - g.own[0]));
    return best;
}
// Two-fence look: best over all first fences x (any legal) of the best block after x.
function two(s0, p) {
    const d = [0, 0], o = p ^ 1; let best = {dist: s0.dist(p)};
    s0.markPaths();
    const legal = [];
    for (let id = 0; id < s0.fences.length; id++) if (!s0.fences[id] && s0.fenceDistances(id, d)) legal.push([id, d[p], d[o]]);
    for (const [id, dp, dop] of legal) {
        const s = s0.clone(); place(s, o, id);
        const b = bestBlock(s, p);
        if (b.dist > best.dist) best = {dist: b.dist, x: id, y: b.id, afterX: dp};
    }
    return best;
}
const fname = (s, id) => B.name(s, s.H0 + id);
module.exports = {B, loadId, bestBlock, place, greedy, net, two, fname, UN};
