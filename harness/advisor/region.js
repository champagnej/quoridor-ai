"use strict";
// Fast version of his forced-walk idea (2026-12-05): "in an open region that number can approach the region's size,
// in a sealed corridor it's just the corridor's length". A pawn can only be forced through squares that lie on some
// simple path (no square twice) from it to its goal: the other side can never force it into a dead-end pocket.
// Those squares are exactly the vertices of one biconnected block: add a goal node T joined to every goal square and
// an extra edge pawn-T; the squares on a simple pawn-goal path are the block of that extra edge (Tarjan). O(cells).
// region(s, p) = how many squares p could ever be forced through (an upper bound on the forced walk).
function region(s, p) {
    const {cols, cells} = s.shape, open = s.open, T = cells, start = s.pos[p];
    if (s.isGoal(p, start)) return 0;
    const isGoal = new Uint8Array(cells);
    for (let c = 0; c < cells; c++) if (s.isGoal(p, c)) isGoal[c] = 1;
    const n = cells + 1;
    // Neighbors of v as a list (grid edges from the open bits, goal edges to T, the extra edge start-T).
    const delta = [-cols, cols, -1, 1];
    const nbrs = v => {
        const out = [];
        if (v === T) { for (let c = 0; c < cells; c++) if (isGoal[c]) out.push(c); out.push(start); return out; }
        for (let k = 0; k < 4; k++) if (open[v] & (1 << k)) out.push(v + delta[k]);
        if (isGoal[v]) out.push(T);
        if (v === start) out.push(T);
        return out;
    };
    const disc = new Int32Array(n).fill(-1), low = new Int32Array(n);
    const estack = [];  // edges [u, v]
    let time = 0, answer = 0;
    // Iterative DFS from T, so the extra edge (T, start) is a tree or back edge we can recognise.
    const stack = [[T, -1, nbrs(T), 0]];
    disc[T] = low[T] = time++;
    while (stack.length) {
        const top = stack[stack.length - 1];
        const [u, parent, list] = top;
        if (top[3] < list.length) {
            const v = list[top[3]++];
            if (disc[v] === -1) {
                estack.push([u, v]);
                disc[v] = low[v] = time++;
                stack.push([v, u, nbrs(v), 0]);
            } else if (v !== parent && disc[v] < disc[u]) {
                estack.push([u, v]);
                low[u] = Math.min(low[u], disc[v]);
            }
        } else {
            stack.pop();
            if (stack.length) {
                const w = stack[stack.length - 1][0];
                low[w] = Math.min(low[w], low[u]);
                if (low[u] >= disc[w]) {
                    // Pop one block. Does it hold the extra edge (T, start)?
                    const verts = new Set();
                    let hasExtra = false, e;
                    do {
                        e = estack.pop();
                        verts.add(e[0]); verts.add(e[1]);
                        if ((e[0] === T && e[1] === start) || (e[1] === T && e[0] === start)) hasExtra = true;
                    } while (!(e[0] === w && e[1] === u));
                    if (hasExtra) answer = verts.size - 1;  // minus T
                }
            }
        }
    }
    return answer;
}
module.exports = {region};

if (require.main === module) {
    // Compare with the slow forced walk across his games: node harness/advisor/region.js <ids>
    const L = require("./t-lib.js"), {B} = L, {forced} = require("./forced-lib.js");
    for (const id of process.argv[2].split(",")) {
        const g = L.loadId(id), him = g.human, bot = g.bot;
        console.log(`== ${id}`);
        for (let i = 0; i < g.positions.length; i++) {
            const s = B.state(g.positions[i]);
            if (s.winner !== -1) break;
            const t0 = process.hrtime.bigint();
            const rh = region(s, him), rb = region(s, bot);
            const us = Number(process.hrtime.bigint() - t0) / 2000;
            if (i % 2 === 0 || i < 14) {
                const fh = forced(s, him), fb = forced(s, bot);
                console.log(`${String(i).padStart(3)} him route ${s.dist(him)} region ${rh} forced ${fh.walk} | bot route ${s.dist(bot)} region ${rb} forced ${fb.walk} | ${us.toFixed(0)} us each`);
            }
        }
    }
}
