"use strict";
// The waiting game as Node Kayles (advisor scratch, Fable 5.2, 2026-12-04).
// Vertices = free fence slots that are legal now. Edges = slots that cross or overlap. A move takes a vertex and
// deletes its neighbours. Grundy value 0 = the side to move runs out of harmless fences first.
// Valid only while the pawns stand still and no legal fence changes either route's length.
//   node harness/advisor/kayles.js <game.json> <fromPly> <toPly>
const path = require("path");
const A = require("../../src/js/analysis.js");
const Any = require("../../src/js/engine-any.js");
const {Game} = require("../map-start.js").loadReferee(path.join(__dirname, "../../src/js"));

function graph(s) {
    const {conflicts} = s.shape, n = s.fences.length, ids = [], index = new Int16Array(n).fill(-1);
    const d0 = [s.dist(0), s.dist(1)], changes = [];
    s.markPaths();
    for (let id = 0; id < n; id++) {
        if (s.fences[id]) continue;
        const d = [0, 0];
        if (!s.fenceDistances(id, d)) continue;                 // would wall a pawn in: never playable while pawns wait
        if (d[0] !== d0[0] || d[1] !== d0[1]) changes.push(id);  // not a waiting move
        index[id] = ids.length; ids.push(id);
    }
    const adj = ids.map(id => { const out = []; for (let i = id * 3; i < id * 3 + 3; i++) { const o = conflicts[i]; if (o >= 0 && index[o] >= 0) out.push(index[o]); } return out; });
    return {ids, adj, changes};
}
// Grundy value of the induced graph on a vertex set, as a Set-free bit pair. n <= 52.
function solver(adj) {
    const n = adj.length, memo = new Map();
    const P = 2 ** 26;
    const has = (lo, hi, v) => v < 26 ? (lo >> v) & 1 : (hi >> (v - 26)) & 1;
    function component(lo, hi, start) {          // returns [clo, chi]
        let clo = 0, chi = 0; const stack = [start];
        if (start < 26) clo |= 1 << start; else chi |= 1 << (start - 26);
        while (stack.length) {
            const v = stack.pop();
            for (const w of adj[v]) {
                if (!has(lo, hi, w) || has(clo, chi, w)) continue;
                if (w < 26) clo |= 1 << w; else chi |= 1 << (w - 26);
                stack.push(w);
            }
        }
        return [clo, chi];
    }
    function total(lo, hi) {                      // xor over components
        let g = 0;
        while (lo || hi) {
            const start = lo ? 31 - Math.clz32(lo & -lo) : 26 + 31 - Math.clz32(hi & -hi);
            const [clo, chi] = component(lo, hi, start);
            g ^= connected(clo, chi);
            lo &= ~clo; hi &= ~chi;
        }
        return g;
    }
    function connected(lo, hi) {
        const key = hi * P + lo;
        const known = memo.get(key);
        if (known !== undefined) return known;
        let seen = 0;
        for (let v = 0; v < n; v++) {
            if (!has(lo, hi, v)) continue;
            let nlo = lo, nhi = hi;
            if (v < 26) nlo &= ~(1 << v); else nhi &= ~(1 << (v - 26));
            for (const w of adj[v]) if (w < 26) nlo &= ~(1 << w); else nhi &= ~(1 << (w - 26));
            seen |= 1 << total(nlo, nhi);
        }
        let g = 0; while (seen & (1 << g)) g++;
        memo.set(key, g);
        return g;
    }
    const all = () => [n >= 26 ? P - 1 : (1 << n) - 1, n > 26 ? (1 << (n - 26)) - 1 : 0];
    const after = (lo, hi, v) => {
        if (v < 26) lo &= ~(1 << v); else hi &= ~(1 << (v - 26));
        for (const w of adj[v]) if (w < 26) lo &= ~(1 << w); else hi &= ~(1 << (w - 26));
        return total(lo, hi);
    };
    return {total, after, all, memo};
}
function waiting(s) {
    const g = graph(s), k = solver(g.adj), [lo, hi] = k.all();
    const value = k.total(lo, hi);
    const moves = g.ids.map((id, v) => ({id, value: k.after(lo, hi, v)}));
    return {value, moves, n: g.ids.length, changes: g.changes, positions: k.memo.size};
}
module.exports = {graph, solver, waiting};
if (require.main === module) {
    const [file, from, to = from] = process.argv.slice(2);
    const record = require(path.resolve(file)), positions = A.replay(record, Game);
    const rows = positions[0].size, cols = positions[0].width;
    for (let ply = +from; ply <= +to; ply++) {
        const s = Any.State.fromOriginal(positions[ply]);
        if (s.winner !== -1) break;
        const t0 = Date.now(), w = waiting(s);
        const name = id => A.notation(Any.toOriginalMove(s.H0 + id, rows, cols), rows);
        const mover = positions[ply].pawnOfTurn.isHumanPlayer ? "he " : "bot";
        const played = record.moves[ply] ? A.notation(record.moves[ply].move, rows) : "-";
        const wins = w.moves.filter(m => m.value === 0).map(m => name(m.id));
        console.log(`ply ${ply}: ${mover} to move, ${w.n} waiting fences, Grundy ${w.value} => ${w.value ? "WINS the wait" : "LOSES the wait"}; played ${played}; ` +
            `winning fences (${wins.length}): ${wins.join(" ") || "none"}` + (w.changes.length ? `; route-changing: ${w.changes.map(name).join(" ")}` : "") +
            ` [${w.positions} subgraphs, ${Date.now() - t0} ms]`);
    }
}
