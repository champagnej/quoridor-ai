"use strict";

// The strongest line for both sides, from exact distances (his ask, 2026-12-07: "make sure the winning line follows
// the strongest line on both sides"). Every position gets who wins and in how many plies with best play. Fences are
// only ever added, so the solve goes layer by layer (one layer = one set of fences and fences left): the pawn moves
// inside a layer are solved backward ply by ply, and each fence move reads a finished layer with one more fence.
//
// The winner takes the fastest win; among equally fast ones the best path count (loser's route minus its own), then a
// step over a fence. The loser never steps away from its goal while another move exists: stalling that
// way looks like giving up (his report, 2026-12-07: "red guy ran backwards when i was clearly winning"). Among the
// rest it holds out longest; among equally long replies it takes the best path
// count (winner's route minus its own, so no step away or wasted fence), then the one with the fewest fastest
// answers, then the fewest winning answers, then a step over a fence. A draw has no line.
//
// The cost grows with the fences left in hand, so callers give a cap (cost() = positions to solve). Above it there is
// no exact answer here and nothing is claimed.
(function (root) {
const NONE = 32767;     // not a position (pawns on one square, or a pawn already home)
const UNREACHED = 32767;

// Positions to solve, from above: every set of the fences still in hand on the free slots.
function cost(state) {
    let free = 0;
    for (let id = 0; id < state.fences.length; id++) if (!state.fences[id]) free++;
    let sets = 1, total = 1;
    for (let k = 1; k <= state.wallsLeft[0] + state.wallsLeft[1] && total < 1e9; k++) {
        sets *= Math.max(0, free - 3 * (k - 1)) / k;    // a fence also rules out about 3 other slots
        total += sets;
    }
    const cells = state.shape.cells;
    return total * cells * cells * 2;
}

class BestLine {
    // keep: how many solved layers to hold before starting over. winTie: 1 = among equally fast wins the winner takes
    // the best path count; -1 = the sign-flipped rule through 1.0.39, which the app keeps without Labs (analysis.js).
    constructor({keep = 20000, winTie = 1} = {}) {
        this.layers = new Map();
        this.keep = keep;
        this.winTie = winTie;
    }

    // The finished table of state's layer: at (p0 * cells + p1) * 2 + mover, +d = the mover wins in d plies,
    // -d = it loses in d, 0 = neither side can force it.
    layer(state) {
        let key = `${state.rules.key}|${state.wallsLeft[0]},${state.wallsLeft[1]}|`;
        key += String.fromCharCode(...state.open) + "|";
        for (let id = 0; id < state.fences.length; id++) if (state.fences[id]) key += String.fromCharCode(id * 4 + state.fences[id]);
        let table = this.layers.get(key);
        if (!table) {
            table = this.solve(state);
            if (this.layers.size >= this.keep) this.layers.clear();
            this.layers.set(key, table);
        }
        return table;
    }

    solve(state) {
        const s = state.clone();
        s.extra.fill(0);
        s.winner = -1;
        const cells = s.shape.cells, n = cells * cells * 2;
        const table = new Int16Array(n);
        // What the fence moves give each position: the fastest win, the slowest loss, and whether one of them draws.
        const win = new Int16Array(n).fill(NONE), loss = new Int16Array(n), drawn = new Uint8Array(n);
        const moves = new Uint8Array(n);
        let deepest = 0;
        for (let side = 0; side < 2; side++) {
            if (s.wallsLeft[side] <= 0) continue;
            for (let id = 0; id < s.fences.length; id++) {
                if (s.fences[id]) continue;
                const c = state.clone();
                c.extra.fill(0);
                c.winner = -1;
                c.turn = side;
                c.play(s.H0 + id);
                // A fence is legal only while both pawns keep a way to their goal.
                const m0 = c.buildDistanceMap(0), m1 = c.buildDistanceMap(1);
                const next = this.layer(c);
                for (let p0 = 0; p0 < cells; p0++) {
                    if (m0[p0] === UNREACHED) continue;
                    for (let p1 = 0; p1 < cells; p1++) {
                        const i = (p0 * cells + p1) * 2 + side, v = next[i ^ 1];
                        if (m1[p1] === UNREACHED || v === NONE) continue;
                        moves[i] = 1;
                        if (v < 0) { if (1 - v < win[i]) win[i] = 1 - v; }
                        else if (v > 0) { if (v + 1 > loss[i]) loss[i] = v + 1; }
                        else drawn[i] = 1;
                    }
                }
            }
        }
        const start = new Int32Array(n + 1), buf = new Int16Array(8);
        let kids = new Int32Array(n * 3), len = 0;
        for (let p0 = 0; p0 < cells; p0++) {
            for (let p1 = 0; p1 < cells; p1++) for (let t = 0; t < 2; t++) {
                const i = (p0 * cells + p1) * 2 + t;
                start[i] = len;
                if (p0 === p1 || s.isGoal(0, p0) || s.isGoal(1, p1)) { table[i] = NONE; continue; }
                s.pos[0] = p0; s.pos[1] = p1; s.turn = t;
                const count = s.pawnMoves(buf);
                for (let k = 0; k < count; k++) {
                    const to = buf[k];
                    moves[i] = 1;
                    if (s.isGoal(t, to)) { win[i] = 1; continue; }
                    if (len === kids.length) { const more = new Int32Array(len * 2); more.set(kids); kids = more; }
                    kids[len++] = t === 0 ? (to * cells + p1) * 2 + 1 : (p0 * cells + to) * 2;
                }
                if (win[i] !== NONE && win[i] > deepest) deepest = win[i];
                if (loss[i] > deepest) deepest = loss[i];
            }
        }
        start[n] = len;
        // Wins take an odd number of plies and losses an even one, so one sweep per ply reads finished values.
        for (let ply = 1, quiet = 0; quiet < 2 || ply <= deepest; ply++) {
            let changed = false;
            for (let i = 0; i < n; i++) {
                if (table[i] || !moves[i]) continue;
                const a = start[i], b = start[i + 1];
                if (ply % 2) {
                    let found = win[i] === ply;
                    // At ply 1 only a goal step wins: a child still at 0 is unsolved, not a loss in 0 plies.
                    for (let k = a; ply > 1 && k < b && !found; k++) found = table[kids[k]] === 1 - ply;
                    if (found) { table[i] = ply; changed = true; }
                } else {
                    if (win[i] !== NONE || drawn[i] || loss[i] > ply) continue;
                    let all = true;
                    for (let k = a; k < b && all; k++) {
                        const v = table[kids[k]];
                        all = v > 0 && v < ply;
                    }
                    if (all) { table[i] = -ply; changed = true; }
                }
            }
            quiet = changed ? 0 : quiet + 1;
        }
        return table;
    }

    // {result: "win" | "loss" | "draw", plies} for the side to move.
    value(state) {
        if (state.winner !== -1) return {result: state.winner === state.toMove ? "win" : "loss", plies: 0};
        const v = this.layer(state)[(state.pos[0] * state.shape.cells + state.pos[1]) * 2 + state.toMove];
        return v > 0 ? {result: "win", plies: v} : v < 0 ? {result: "loss", plies: -v} : {result: "draw", plies: null};
    }

    // Every legal move with its result for the side that makes it.
    moveValues(state) {
        const out = [], buf = new Int16Array(8), me = state.toMove;
        const consider = (move, c) => {
            const v = this.value(c);
            const result = c.winner !== -1 ? (c.winner === me ? "win" : "loss")
                : v.result === "win" ? "loss" : v.result === "loss" ? "win" : "draw";
            out.push({move, result, plies: v.plies === null ? null : v.plies + 1, state: c});
        };
        const count = state.pawnMoves(buf);
        for (let k = 0; k < count; k++) {
            const c = state.clone();
            c.play(buf[k]);
            consider(buf[k], c);
        }
        if (state.wallsLeft[me] > 0) {
            for (let id = 0; id < state.fences.length; id++) {
                if (state.fences[id]) continue;
                const c = state.clone();
                c.play(state.H0 + id);
                if (c.buildDistanceMap(0)[c.pos[0]] === UNREACHED || c.buildDistanceMap(1)[c.pos[1]] === UNREACHED) continue;
                consider(state.H0 + id, c);
            }
        }
        return out;
    }

    // The strongest move: the fastest win, or the best defence of a loss. null in a draw or a finished game.
    best(state, list = null) {
        if (state.winner !== -1) return null;
        const {result, plies} = this.value(state);
        if (result === "draw") return null;
        const me = state.toMove, other = me ^ 1;
        const all = list ?? this.moveValues(state);
        let pool = all.filter(m => m.result === result), longest = plies;
        if (result === "loss") {
            const here = state.dist(me), onward = pool.filter(m => m.state.winner !== -1 || m.state.dist(me) <= here);
            if (onward.length) pool = onward;
            longest = Math.max(...pool.map(m => m.plies));
        }
        const tied = pool.filter(m => m.plies === longest);
        const margin = m => m.state.dist(other) - m.state.dist(me);
        const step = m => Number(m.move < state.H0);
        let rank;
        if (result === "win") rank = m => [this.winTie * margin(m), step(m)];
        else rank = m => {
            const wins = m.state.winner === -1 ? this.moveValues(m.state).filter(r => r.result === "win") : [];
            const fastest = wins.filter(r => r.plies === longest - 1).length;
            return [margin(m), -fastest, -wins.length, step(m)];
        };
        let best = null, score = null;
        const most = result === "loss" ? Math.max(...tied.map(margin)) : null;
        for (const m of most === null ? tied : tied.filter(m => margin(m) === most)) {
            const r = tied.length > 1 ? rank(m) : [];
            const at = score ? r.findIndex((x, i) => x !== score[i]) : -1;
            if (!best || (at >= 0 && r[at] > score[at])) { best = m; score = r; }
        }
        return best && best.move;
    }

    // Both sides' strongest moves from state to the end of the game (up to max plies).
    line(state, max = 400) {
        const s = state.clone(), out = [];
        while (s.winner === -1 && out.length < max) {
            const move = this.best(s);
            if (move === null) break;
            out.push(move);
            s.play(move);
        }
        return out;
    }
}

const api = {BestLine, cost};
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.QBestLine = api;
})(typeof self !== "undefined" ? self : globalThis);
