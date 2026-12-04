"use strict";

// The waiting game (his 11x5 game, 2026-12-04: "it relies on the concept of zugzwang.. i'm curious at the exact
// moment i lost it"). Ported from the advisor's harness/advisor/kayles.js and nimrace.js (Fable 5.2, notes in
// docs/advisor-notes.md).
//
// When no legal fence can change either route's length, the fences left to place are pure waiting moves, and a
// pawn step into the standoff loses. The waiting fences form Node Kayles: each free legal fence is a dot, fences
// that cross or overlap are joined, and placing one removes it and its neighbours. Its Grundy value g says who runs
// out first (0 = the side to move). The pawn race table with g added then solves the whole position exactly.
(function (root) {
const node = typeof module !== "undefined" && module.exports;
const Any = node ? require("./engine-any.js") : root.QEngineAny;

// The free legal fences, which of them change a route, and the joins between them.
function graph(s) {
    const {conflicts} = s.shape, n = s.fences.length, ids = [], index = new Int16Array(n).fill(-1);
    const d0 = [s.dist(0), s.dist(1)], changes = [];
    s.markPaths();
    for (let id = 0; id < n; id++) {
        if (s.fences[id]) continue;
        const d = [0, 0];
        if (!s.fenceDistances(id, d)) continue;  // would wall a pawn in: never playable while the pawns wait
        if (d[0] !== d0[0] || d[1] !== d0[1]) changes.push(id);
        index[id] = ids.length;
        ids.push(id);
    }
    const adj = ids.map(id => {
        const out = [];
        for (let i = id * 3; i < id * 3 + 3; i++) if (conflicts[i] >= 0 && index[conflicts[i]] >= 0) out.push(index[conflicts[i]]);
        return out;
    });
    return {ids, adj, changes};
}

// Grundy values of Node Kayles on the graph. Sets of dots are BigInt masks, and each connected group is solved on
// its own (the total is the XOR of the groups), so the memo stays small on a Quoridor board.
// Early in a game one big group can be too slow to solve, so the search gives up past `budget` group positions.
const KAYLES_BUDGET = 20000;
function kayles(adj, budget = KAYLES_BUDGET) {
    const n = adj.length, memo = new Map(), bit = adj.map((_, v) => 1n << BigInt(v));
    const closed = adj.map((out, v) => out.reduce((m, w) => m | bit[w], bit[v]));
    const group = (set, start) => {
        let seen = bit[start];
        const stack = [start];
        while (stack.length) {
            for (const w of adj[stack.pop()]) {
                if (!(set & bit[w]) || seen & bit[w]) continue;
                seen |= bit[w];
                stack.push(w);
            }
        }
        return seen;
    };
    const lowest = set => {
        let v = 0;
        while (!(set & bit[v])) v++;
        return v;
    };
    function connected(set) {
        const known = memo.get(set);
        if (known !== undefined) return known;
        if (memo.size >= budget) throw new RangeError("waiting game too big");
        const seen = new Set();
        for (let v = 0; v < n; v++) if (set & bit[v]) seen.add(total(set & ~closed[v]));
        let g = 0;
        while (seen.has(g)) g++;
        memo.set(set, g);
        return g;
    }
    function total(set) {
        let g = 0;
        while (set) {
            const part = group(set, lowest(set));
            g ^= connected(part);
            set &= ~part;
        }
        return g;
    }
    const all = (1n << BigInt(n)) - 1n;
    return {value: () => total(all), after: v => total(all & ~closed[v])};
}

// Who wins the waiting game alone, and each fence's value after it.
function waitingValue(s, g = graph(s)) {
    const k = kayles(g.adj);
    return {value: k.value(), moves: g.ids.map((id, v) => ({id, value: k.after(v)})), spots: g.ids.length,
        changes: g.changes.length};
}

// The pawn race with g: state (pawn 0, pawn 1, side to move, g); a waiting fence moves g to any smaller value.
// Solved for every state by sweeping until nothing changes. +1 = the side to move wins, -1 = it loses.
function raceTable(s0, top) {
    const s = s0.clone(), cells = s.shape.cells, G = top + 1;
    const val = new Int8Array(cells * cells * 2 * G);
    const at = (p0, p1, t, g) => ((p0 * cells + p1) * 2 + t) * G + g;
    const buf = new Int16Array(8);
    for (let changed = true; changed;) {
        changed = false;
        for (let p0 = 0; p0 < cells; p0++) for (let p1 = 0; p1 < cells; p1++) {
            if (p0 === p1 || !s.open[p0] || !s.open[p1] || s.isGoal(0, p0) || s.isGoal(1, p1)) continue;
            for (let t = 0; t < 2; t++) {
                s.pos[0] = p0;
                s.pos[1] = p1;
                s.turn = t;
                const n = s.pawnMoves(buf);
                for (let g = 0; g < G; g++) {
                    const i = at(p0, p1, t, g);
                    if (val[i]) continue;
                    let win = false, open = false;
                    for (let k = 0; k < n && !win; k++) {
                        const to = buf[k];
                        if (s.isGoal(t, to)) { win = true; break; }
                        const v = val[t === 0 ? at(to, p1, 1, g) : at(p0, to, 0, g)];
                        if (v === -1) win = true;
                        else if (v === 0) open = true;
                    }
                    for (let h = 0; h < g && !win; h++) {
                        const v = val[at(p0, p1, t ^ 1, h)];
                        if (v === -1) win = true;
                        else if (v === 0) open = true;
                    }
                    if (win) { val[i] = 1; changed = true; }
                    else if (!open) { val[i] = -1; changed = true; }
                }
            }
        }
    }
    return {val, at};
}

// The exact result of a locked position, or null when it is not locked: some legal fence still changes a route,
// or a side has fewer fences than waiting spots (then the wait is not Kayles; not built yet). Big boards are left
// out too: the table is swept whole, which is quick on his 11x5 map but not on 19x19 (Fable: fill it backward
// like endgame.js for those). Returns whether the side to move wins and the engine move codes that win.
const TABLE_LIMIT = 4e6;
function solveState(s) {
    if (s.winner !== -1) return null;
    // Check that it is locked before solving the wait: the Kayles search is only cheap once the spots split into
    // small groups, which is what a locked position looks like.
    const shape = graph(s);
    if (shape.changes.length || s.wallsLeft[0] < shape.ids.length || s.wallsLeft[1] < shape.ids.length) return null;
    let w;
    try {
        w = waitingValue(s, shape);
    } catch (e) {
        if (e instanceof RangeError) return null;
        throw e;
    }
    const top = Math.max(w.value, ...w.moves.map(m => m.value)), cells = s.shape.cells;
    if (cells * cells * 2 * (top + 1) > TABLE_LIMIT) return null;
    const {val, at} = raceTable(s, top), t = s.toMove;
    const win = val[at(s.pos[0], s.pos[1], t, w.value)];
    if (!win) return null;
    // Only a standoff counts: neither side can gain by stepping, so the fences decide. While the pawns still race,
    // the table holds the fences still, but a pawn step changes which fences are legal and can open a fence that
    // lengthens a route (a test game from his ply 30 lost that way), so those positions are left to the search.
    const steps = side => {
        const c = s.clone(), b = new Int16Array(8), out = [];
        c.turn = side;
        const n = c.pawnMoves(b);
        for (let k = 0; k < n; k++) {
            const to = b[k];
            if (c.isGoal(side, to) || val[side === 0 ? at(to, s.pos[1], 1, w.value) : at(s.pos[0], to, 0, w.value)] === -1) out.push(to);
        }
        return out;
    };
    if (steps(t).length || steps(t ^ 1).length) return null;
    const wins = [];
    // Each fence is judged by its real child: a fence can raise g as well as lower it.
    for (const m of w.moves) if (val[at(s.pos[0], s.pos[1], t ^ 1, m.value)] === -1) wins.push(s.H0 + m.id);
    return {moverWins: win === 1, wins, g: w.value, spots: w.spots};
}

// The same for a game in the page's format, with the winning moves in that format.
function solveLocked(game) {
    const r = solveState(Any.State.fromOriginal(game));
    return r && {...r, wins: r.wins.map(code => Any.toOriginalMove(code, game.size, game.width))};
}

const api = {graph, kayles, waitingValue, raceTable, solveState, solveLocked};
if (node) module.exports = api;
else root.QWaiting = api;
})(typeof self !== "undefined" ? self : globalThis);
