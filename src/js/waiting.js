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

// Where the waiting game's model can be trusted (soundness gate, 2026-12-06). The race table plays the pawns on
// today's board and the fences as Kayles on today's spots, at every pair of pawn squares, but placing waiting fences
// changes the board: a spot can close a side of a pawn's square (his 11x5 game is full of pockets the pawns could step
// into), a pawn in a pocket makes the spot at its mouth illegal, one spot can rule out another by walling a pawn in
// (the calibration run, 2026-12-04, his 11x5 map seed 14: fence 13 ruled out fence 15, and the side called the winner
// lost), and a pawn step past a slot that walls it in makes that slot legal behind it, a new waiting move
// (night-puzzles2's prover gate, seed 1, positions 462 and 590: with no fence legal, the side to move was called
// lost, and a pawn step won). So a win is only claimed for one side, W, on a table that gives W only what it surely
// has and the other side everything it might have:
//   - W's pawn moves are the ones that exist whatever spots go down; the other side's are every one that might.
//   - W may wait (place a spot) only where both pawns still reach their goals with every spot closed at once ("firm"):
//     then every spot stays legal, since closing fences only cuts ways, and the crossings are the only joins.
//   - A fence that raises g can be undone by W's next fence on a firm square, so the fences stay a Nim heap of size g.
//     Where W can't undo it (not firm), or where some slot that is not a spot is legal (not "quiet"), the other side's
//     fence leads to the star layer: W must then win by pawn moves alone, on a board with every free slot closed,
//     while the other side may pass whenever it likes.
function trust(s, ids) {
    const {cells, cols} = s.shape, today = s.open, queue = new Int16Array(cells);
    // Squares from which p reaches its goals on a board, or (from >= 0) the squares reached from there.
    const reach = (open, p, from = -1) => {
        const seen = new Uint8Array(cells);
        let tail = 0;
        if (from >= 0) { seen[from] = 1; queue[tail++] = from; }
        else for (let c = 0; c < cells; c++) if (s.isGoal(p, c)) { seen[c] = 1; queue[tail++] = c; }
        for (let head = 0; head < tail; head++) {
            const c = queue[head], b = open[c];
            if ((b & 1) && !seen[c - cols]) { seen[c - cols] = 1; queue[tail++] = c - cols; }
            if ((b & 2) && !seen[c + cols]) { seen[c + cols] = 1; queue[tail++] = c + cols; }
            if ((b & 4) && !seen[c - 1]) { seen[c - 1] = 1; queue[tail++] = c - 1; }
            if ((b & 8) && !seen[c + 1]) { seen[c + 1] = 1; queue[tail++] = c + 1; }
        }
        return seen;
    };
    const c = s.clone(), spot = new Uint8Array(s.fences.length);
    for (const id of ids) { spot[id] = 1; c.closeFence(id); }
    const low = c.open.slice();                      // every spot closed
    const ok0 = reach(low, 0), ok1 = reach(low, 1);
    for (let id = 0; id < s.fences.length; id++) if (!s.fences[id]) c.closeFence(id);
    const lowest = c.open.slice();                   // every free slot closed
    c.open.set(today);
    // The squares each pawn can ever stand on: its region of today's board (fences only cut it smaller).
    const area0 = reach(today, 0, s.pos[0]), area1 = reach(today, 1, s.pos[1]);
    const firm = new Uint8Array(cells * cells), quiet = new Uint8Array(cells * cells).fill(1);
    for (let p0 = 0; p0 < cells; p0++) if (ok0[p0]) for (let p1 = 0; p1 < cells; p1++) if (ok1[p1]) firm[p0 * cells + p1] = 1;
    // A free slot that is not a spot is legal wherever both pawns still reach their goals with it closed. Closing more
    // fences only cuts ways, so a slot that walls a pawn in today still does after any waiting fences.
    for (let id = 0; id < s.fences.length; id++) {
        if (s.fences[id] || spot[id]) continue;
        const before = c.closeFence(id);
        const r0 = reach(c.open, 0), r1 = reach(c.open, 1);
        c.restoreFence(id, before);
        for (let p0 = 0; p0 < cells; p0++) if (r0[p0] && area0[p0]) for (let p1 = 0; p1 < cells; p1++) if (r1[p1] && area1[p1]) quiet[p0 * cells + p1] = 0;
    }
    return {low, lowest, area0, area1, firm, quiet};
}

// Pawn moves from cell with the other pawn on other. sure: only moves that exist on every board between low and high
// (high has every side open that low has); otherwise every move that exists on some such board. Same rules as
// pawnMoves: a step, a straight jump, or the side jumps when the straight one is blocked.
function steps(delta, cell, other, low, high, sure, out) {
    let n = 0;
    for (let d = 0; d < 4; d++) {
        const bit = 1 << d, across = d < 2 ? 2 : 0;
        if (!((sure ? low : high)[cell] & bit)) continue;
        const next = cell + delta[d];
        if (next !== other) { out[n++] = next; continue; }
        if (sure) {
            if (low[other] & bit) out[n++] = other + delta[d];
            else if (!(high[other] & bit)) {
                if (low[other] & (1 << across)) out[n++] = other + delta[across];
                if (low[other] & (2 << across)) out[n++] = other + delta[across + 1];
            }
        } else {
            if (high[other] & bit) out[n++] = other + delta[d];
            if (!(low[other] & bit)) {
                if (high[other] & (1 << across)) out[n++] = other + delta[across];
                if (high[other] & (2 << across)) out[n++] = other + delta[across + 1];
            }
        }
    }
    return n;
}

// The pawn race with g, solved for W: state (pawn 0, pawn 1, side to move, g), with g = top + 1 the star layer above.
// A waiting fence moves g to any smaller value. Filled by sweeping until nothing changes. 1 = W to move and W wins;
// -1 = the other side to move and it loses to W; 0 = not shown (never a win or a loss for the other side).
function raceTable(s, top, w, model) {
    const {cells, delta} = s.shape, star = top + 1, G = top + 2, o = w ^ 1, high = s.open;
    const {low, lowest, area0, area1, firm, quiet} = model;
    const val = new Int8Array(cells * cells * 2 * G);
    const at = (p0, p1, t, g) => ((p0 * cells + p1) * 2 + t) * G + g;
    const main = new Int16Array(8), bare = new Int16Array(8);
    const canPass = s.wallsLeft[o] > 0;  // with no fences now, the other side never has a waiting move
    for (let changed = true; changed;) {
        changed = false;
        for (let p0 = 0; p0 < cells; p0++) for (let p1 = 0; p1 < cells; p1++) {
            const pair = p0 * cells + p1;
            if (!area0[p0] || !area1[p1] || p0 === p1 || s.isGoal(0, p0) || s.isGoal(1, p1)) continue;
            for (let t = 0; t < 2; t++) {
                const me = t === 0 ? p0 : p1, other = t === 0 ? p1 : p0, mine = t === w;
                const n = steps(delta, me, other, low, high, mine, main), m = steps(delta, me, other, lowest, high, mine, bare);
                const next = (to, g) => val[t === 0 ? at(to, p1, 1, g) : at(p0, to, 0, g)];
                let goalMain = false, goalBare = false;
                for (let k = 0; k < n; k++) if (s.isGoal(t, main[k])) goalMain = true;
                for (let k = 0; k < m; k++) if (s.isGoal(t, bare[k])) goalBare = true;
                for (let g = 0; g < G; g++) {
                    const i = at(p0, p1, t, g);
                    if (val[i]) continue;
                    const buf = g === star ? bare : main, count = g === star ? m : n;
                    if (g === star ? goalBare : goalMain) {
                        if (mine) { val[i] = 1; changed = true; }
                        continue;  // the other side walks in: never a loss
                    }
                    if (mine) {
                        let win = false;
                        for (let k = 0; k < count && !win; k++) win = next(buf[k], g) === -1;
                        if (g !== star && firm[pair]) for (let h = 0; h < g && !win; h++) win = val[at(p0, p1, o, h)] === -1;
                        if (win) { val[i] = 1; changed = true; }
                    } else {
                        const fences = g === star ? canPass : g > 0 || (canPass && (!firm[pair] || !quiet[pair]));
                        if (!count && !fences) continue;  // stuck: the rules don't say, so never a loss
                        let lost = true;
                        for (let k = 0; k < count && lost; k++) lost = next(buf[k], g) === 1;
                        if (g === star) { if (canPass) lost = lost && val[at(p0, p1, w, star)] === 1; }
                        else {
                            for (let h = 0; h < g && lost; h++) lost = val[at(p0, p1, w, h)] === 1;
                            if (canPass && (!firm[pair] || !quiet[pair])) lost = lost && val[at(p0, p1, w, star)] === 1;
                        }
                        if (lost) { val[i] = -1; changed = true; }
                    }
                }
            }
        }
    }
    return {val, at};
}

// The exact result of a locked position, or null when it is not locked: some legal fence still changes a route,
// or a side has fewer fences than waiting spots (then the wait is not Kayles; not built yet). Big boards are left
// out too: the table is swept whole, which is quick on his 11x5 map but not on 19x19 (Fable: fill it backward
// like endgame.js for those). Returns whether the side to move wins and the engine move codes that win. A result is
// only returned when one of the two one-sided tables above proves it (harness/waiting-gate.js checks every claim
// against brute force), so many locked positions, his 11x5 game's among them, get null here (solveDeep below then tries
// an exact search).
const TABLE_LIMIT = 4e6;
function solveState(s) {
    if (s.winner !== -1 || s.extra[0] || s.extra[1]) return null;  // the table assumes the sides take turns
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
    if (cells * cells * 2 * (top + 2) > TABLE_LIMIT) return null;
    const t = s.toMove, model = trust(s, shape.ids), g = w.value, {pos} = s;
    const mine = raceTable(s, top, t, model), theirs = raceTable(s, top, t ^ 1, model);
    const win = mine.val[mine.at(pos[0], pos[1], t, g)] === 1 ? 1 : theirs.val[theirs.at(pos[0], pos[1], t, g)] === -1 ? -1 : 0;
    if (!win) return null;
    // Only a standoff counts: neither side can gain by stepping, so the fences decide (a narrowing kept from before the
    // tables above were made sound; a pawn race is left to the search, as before).
    const stepWins = side => {
        const {val, at} = side === t ? mine : theirs, c = s.clone(), b = new Int16Array(8), out = [];
        c.turn = side;
        const n = c.pawnMoves(b);
        for (let k = 0; k < n; k++) {
            const to = b[k];
            if (c.isGoal(side, to) || val[side === 0 ? at(to, pos[1], 1, g) : at(pos[0], to, 0, g)] === -1) out.push(to);
        }
        return out;
    };
    if (stepWins(t).length || stepWins(t ^ 1).length) return null;
    const wins = [];
    // Each fence is judged by its real child: a fence can raise g as well as lower it.
    if (win === 1) for (const m of w.moves) if (mine.val[mine.at(pos[0], pos[1], t ^ 1, m.value)] === -1) wins.push(s.H0 + m.id);
    return {moverWins: win === 1, wins, g, spots: w.spots};
}

// No legal fence changes either route (and the sides take turns): the fences left are waiting moves.
function isLocked(s) {
    return s.winner === -1 && !s.extra[0] && !s.extra[1] && !graph(s).changes.length;
}

// solveState, and when its tables prove nothing on a locked position, an exact search under a cap (exact.js: every
// move of both sides, with the pockets' waiting fences as one Nim heap). Its claims are exact, and a search that hits
// its cap claims nothing (null). limits: {maxNodes, timeMs, first} (first: only the first winning move is listed).
// Without limits it is solveState.
function solveDeep(s, limits) {
    const r = solveState(s);
    const E = node ? require("./exact.js") : root.QExact;
    if (r || !limits || !E || !isLocked(s)) return r;
    const e = E.solve(s, limits);
    return e && {moverWins: e.moverWins, wins: e.wins, searched: e.nodes, complete: e.complete};
}

// The same for a game in the page's format, with the winning moves in that format.
function solveLocked(game, limits) {
    const r = solveDeep(Any.State.fromOriginal(game), limits);
    return r && {...r, wins: r.wins.map(code => Any.toOriginalMove(code, game.size, game.width))};
}

const api = {graph, kayles, waitingValue, trust, raceTable, solveState, isLocked, solveDeep, solveLocked};
if (node) module.exports = api;
else root.QWaiting = api;
})(typeof self !== "undefined" ? self : globalThis);
