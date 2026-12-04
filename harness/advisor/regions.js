"use strict";
// Classify the free fence slots of a position (advisor scratch, Fable 5.2, 2026-12-04):
// core cells (on some simple path between pawns/goals), live slots (touch an open edge of a core cell),
// legal or not, and the conflict-graph components.
//   node harness/advisor/regions.js <game.json> <ply ...>
const path = require("path");
const A = require("../../src/js/analysis.js");
const Any = require("../../src/js/engine-any.js");
const {Game} = require("../map-start.js").loadReferee(path.join(__dirname, "../../src/js"));

// Core: cells c with a simple path terminal..c..terminal. Tiny graphs, so test by two vertex-disjoint paths.
function core(s) {
    const {cells, cols} = s.shape, open = s.open, delta = [-cols, cols, -1, 1];
    const terms = [...new Set([s.pos[0], s.pos[1], ...s.rules.goals[0], ...s.rules.goals[1]])];
    const inCore = new Uint8Array(cells);
    for (const t of terms) inCore[t] = 1;
    // Two vertex-disjoint paths from c to two different terminals: unit-capacity vertex flow, 2 augmentations.
    for (let c = 0; c < cells; c++) {
        if (inCore[c] || !open[c]) continue;
        const usedIn = new Int16Array(cells).fill(-1), usedOut = new Int16Array(cells).fill(-1); // flow pred/succ per vertex
        let found = 0;
        for (let round = 0; round < 2; round++) {
            // BFS in residual graph over (vertex, side) with side 0 = in, 1 = out.
            const prev = new Int32Array(cells * 2).fill(-2), q = [];
            const push = (v, side, from) => { if (prev[v * 2 + side] === -2) { prev[v * 2 + side] = from; q.push(v * 2 + side); } };
            push(c, 1, -1);
            let end = -1;
            while (q.length && end < 0) {
                const node = q.shift(), v = node >> 1, side = node & 1;
                if (side === 1) {
                    for (let d = 0; d < 4; d++) {
                        if (!(open[v] & (1 << d))) continue;
                        const w = v + delta[d];
                        if (w === c || usedOut[v] === w) continue;      // edge already carries flow
                        if (terms.includes(w)) { if (usedIn[w] < 0) { prev[w * 2] = node; end = w; break; } continue; }
                        push(w, 0, node);
                    }
                    // residual: cancel flow into v (go back from v.out to v.in only if v carries flow)
                    if (v !== c && usedIn[v] >= 0) push(v, 0, node);
                } else {
                    if (usedIn[v] < 0) push(v, 1, node);               // free vertex: pass through
                    else push(usedIn[v], 1, node);                     // cancel the flow edge pred -> v
                }
            }
            if (end < 0) break;
            // Walk back and flip flow.
            let node = end * 2;
            while (prev[node] !== -1) {
                const from = prev[node], v = node >> 1, u = from >> 1;
                if ((node & 1) === 0 && (from & 1) === 1 && u !== v) { usedIn[v] = u; usedOut[u] = v; }           // forward edge u.out -> v.in
                else if ((node & 1) === 1 && (from & 1) === 0 && u !== v) { usedOut[v] = -1; usedIn[u] = -1; }    // cancelled v -> u
                node = from;
            }
            found++;
        }
        if (found === 2) inCore[c] = 1;
    }
    return inCore;
}
module.exports = {core};
if (require.main === module) {
    const record = require(path.resolve(process.argv[2])), positions = A.replay(record, Game);
    const rows = positions[0].size, cols = positions[0].width;
    for (const ply of process.argv.slice(3).map(Number)) {
        const s = Any.State.fromOriginal(positions[ply]);
        const {slots, anchors, conflicts} = s.shape, K = core(s);
        const cellName = c => "abcdefghij"[c % cols] + (rows - Math.floor(c / cols));
        const name = id => A.notation(Any.toOriginalMove(s.H0 + id, rows, cols), rows);
        console.log(`\nply ${ply}: core = ${[...K].map((v, c) => v ? cellName(c) : "").filter(Boolean).join(" ")}`);
        const free = [], info = {};
        for (let id = 0; id < 2 * slots; id++) {
            if (s.fences[id]) continue;
            const v = id >= slots, a = anchors[id], along = v ? cols : 1, across = v ? 1 : cols, bit = v ? 8 : 2;
            let live = false;
            for (const x of [a, a + along]) if ((s.open[x] & bit) && (K[x] || K[x + across])) live = true;
            s.markPaths();
            const legal = s.fenceDistances(id, [0, 0]);
            const before = s.closeFence(id);
            const d = [s.buildDistanceMap(0)[s.pos[0]], s.buildDistanceMap(1)[s.pos[1]]];
            s.restoreFence(id, before);
            free.push(id); info[id] = {live, legal, d};
        }
        const d0 = [s.dist(0), s.dist(1)];
        const tag = id => name(id) + (info[id].live ? (info[id].legal ? (info[id].d[0] !== d0[0] || info[id].d[1] !== d0[1] ? `!L(${info[id].d})` : "L") : "x") : "");
        // components
        const comp = new Map(); const parent = id => { while (comp.get(id) !== id) id = comp.get(id); return id; };
        for (const id of free) comp.set(id, id);
        for (const id of free) for (let i = id * 3; i < id * 3 + 3; i++) { const o = conflicts[i]; if (o >= 0 && comp.has(o)) comp.set(parent(o), parent(id)); }
        const groups = {};
        for (const id of free) (groups[parent(id)] ||= []).push(id);
        for (const g of Object.values(groups)) console.log(`  ${g.some(id => info[id].live) ? "coupled" : "dead   "} (${g.length}): ${g.map(tag).join(" ")}`);
    }
}
