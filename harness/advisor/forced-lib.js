"use strict";
// His forced-walk idea (2026-12-05): how far can pawn p be forced to walk if the other side keeps fencing until no
// fence adds a step? Each step takes the better of the best single fence or the best pair (first fence on p's route,
// then the best single block after it), so zigzags count. Pawns stay put. Greedy, so a lower bound.
//   walk: p's route at the end. net: best over the way of (steps added - fences spent), the race value with tempo.
const L = require("./t-lib.js");
function bestPair(s, p) {
    const d = [0, 0], o = p ^ 1, d0 = s.dist(p);
    s.markPaths();
    const firsts = [];
    for (let id = 0; id < s.fences.length; id++) {
        if (s.fences[id] || !(s.cut[id] & (1 << p)) || !s.fenceDistances(id, d)) continue;
        firsts.push(id);
    }
    let best = null;
    for (const x of firsts) {
        const t = s.clone(); L.place(t, o, x);
        const b = L.bestBlock(t, p);
        const gain = (b.id < 0 ? t.dist(p) : b.dist) - d0;
        if (!best || gain > best.gain) best = {gain, ids: b.id < 0 ? [x] : [x, b.id]};
    }
    return best;
}
function forced(s0, p, cap = 40) {
    const s = s0.clone(), o = p ^ 1, U = [s.dist(p)], used = [];
    let spent = 0, net = 0;
    const budget = Math.min(cap, s.wallsLeft[o]);
    while (spent < budget) {
        const one = L.bestBlock(s, p), g1 = one.id < 0 ? 0 : one.dist - s.dist(p);
        let ids = one.id < 0 ? [] : [one.id], gain = g1;
        if (spent + 2 <= budget) {
            const two = bestPair(s, p);
            if (two && two.ids.length === 2 && two.gain / 2 > g1) { ids = two.ids; gain = two.gain; }
        }
        if (gain <= 0) break;
        for (const id of ids) { used.push(L.fname(s, id)); L.place(s, o, id); }
        spent += ids.length;
        U.push(s.dist(p));
        net = Math.max(net, U.at(-1) - U[0] - spent);
    }
    return {route: U[0], walk: U.at(-1), net, spent, used, end: s};
}
module.exports = {forced, bestPair};
