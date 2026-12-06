"use strict";

/*
* solve-map.js: solves a small map completely, so every position reachable from its start has a proven result.
*
* The idea follows Grant Slatton's "Solving Quoridor" (2026): on a small board the set of fence layouts is small
* enough to list, and for each layout a table says which squares can still reach each side's goal. A fence is legal
* exactly when both pawns stand on squares that can still reach their goals after it goes down.
*
* Fences never come off the board, so the game splits into layers, one per (fence layout, fences each side has left).
* A fence move always goes to a layer with one more fence. Layers are solved from the fullest layout back to the
* start. Inside one layer only the pawns move, which is a small graph of (pawn 0 square, pawn 1 square, side to
* move) nodes, and it can loop. Each layer is solved by retrograde analysis: a node is a win if some move reaches a
* lost node, and a loss if every move reaches a won node. Nodes never resolved are draws (both sides can avoid
* losing forever, which Slatton found on 8x3 with 3 fences).
*
* Every node stores one byte, its distance to the end with best play (the winner hurries, the loser stalls):
*   0 = draw, 1..127 = the side to move wins in 2b-1 plies, 128..255 = it loses in 2(b-128) plies.
*
* Works in node (require) and in a browser worker (self.QSolveMap, after engine-any.js).
*
* Reach (node, one thread, 2026-12-06; the browser cap is 192 MB of table):
*   5x5, 1 fence each:  489 layouts, under 0.1 MB, 0.1 s. Black (second) wins in 12.
*   5x5, 2 each:        25k layouts, 5 MB, 5-9 s. Black wins in 18.
*   5x5, 3 each:        320k layouts, 143 MB, 90-150 s (about 430 MB peak in node). Black wins in 28.
*   5x6 (5 rows), 2 each: 16 MB, 34 s. 6 rows x 5, 2 each: 16 MB, 33 s, first player wins.
*   3-row strips made with barriers: 7 wide, 4 each: 75 MB, 14 s. 8 wide, 3 each: 64 MB, 38 s, a draw
*   (as Slatton found). 8 wide, 4 each: 364 MB, 109 s (node only, over the browser cap).
*   Out of reach: 5x5 with 4+ fences each (over 335k layouts at 4 each; full size not measured), 7x4 with 3+ each,
*   6x4 with 4+ each, any board with more than 32 open squares or 52 fence spots, and unlimited fences.
*   Agreement with the brute-force search (harness/advisor/exact.js, via harness/solve-map-check.js): zero
*   disagreements on about 1,000 random positions over 5x5 with 0-3 fences and 3-row strips with 0-4.
*/
(function (root) {

const Any = root.QEngineAny || (typeof require === "function" ? require("./engine-any.js") : null);
const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8;
const DEFAULT_CAP = 256 * 1024 * 1024;     // bytes of value tables (node)
const BROWSER_CAP = 192 * 1024 * 1024;     // in the app: a phone tab should stay well under ~0.5 GB
const MAX_DIST = 253;
const FORMAT = 3;     // v2 tables could mark a deadlock as a loss

function decode(b) {
    if (b === 0) return {result: "draw", plies: null};
    if (b < 128) return {result: "win", plies: 2 * b - 1};
    return {result: "loss", plies: 2 * (b - 128)};
}

function popcount(x) {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24);
}

// Everything about the map that the table depends on. Two states with the same frame share a table.
function frameOf(state) {
    const {shape, rules} = state;
    const free = [];
    for (let id = 0; id < state.fences.length; id++) if (state.fences[id] === 0) free.push(id);
    return {shape, rules, open: Uint8Array.from(state.open), free, walls: [state.wallsLeft[0], state.wallsLeft[1]]};
}

class MapSolution {
    // Builds the frame from a root position (normally the map's start). Nothing is solved until solve().
    constructor(state, opts = {}) {
        const canon = MapSolution.canonical(state);
        state = canon.state;
        this.flip = canon.flip;
        this.key = canon.key;
        const f = this.frame = frameOf(state);
        const {shape, rules} = f;
        this.cap = opts.cap ?? DEFAULT_CAP;
        this.maxLayouts = opts.maxLayouts ?? 4e6;
        if (f.free.length > 52) throw new Error(`too many fence spots (${f.free.length}, at most 52)`);
        // Squares a pawn can ever stand on: those connected to a goal square at the root (so the frame alone fixes them).
        const reach = new Uint8Array(shape.cells), queue = [];
        for (const g of rules.goals) for (const c of g) if (!reach[c]) { reach[c] = 1; queue.push(c); }
        for (let i = 0; i < queue.length; i++) {
            const c = queue[i], b = f.open[c];
            for (let d = 0; d < 4; d++) if (b & (1 << d)) {
                const n = c + shape.delta[d];
                if (!reach[n]) { reach[n] = 1; queue.push(n); }
            }
        }
        const cells = [], index = new Int16Array(shape.cells).fill(-1);
        for (let c = 0; c < shape.cells; c++) if (reach[c]) { index[c] = cells.length; cells.push(c); }
        if (cells.length > 32) throw new Error(`too many squares (${cells.length}, at most 32)`);
        this.cells = cells; this.index = index; this.n = cells.length;
        this.N = this.n * this.n * 2;
        // Goal masks over the compact squares.
        this.goalMask = [0, 1].map(p => cells.reduce((m, c, i) => (rules.wins[c] >> p) & 1 ? m | (1 << i) : m, 0) | 0);
        this.slotOf = new Int16Array(state.fences.length).fill(-1);
        f.free.forEach((id, i) => { this.slotOf[id] = i; });
        this.findMirror();
        this.layouts = null;
        this.solved = false;
    }

    // A map that looks the same in a mirror (left to right) needs only one of each mirrored pair of layouts.
    // mirrorSpot[i] is the mirrored free spot, mirrorCell[i] the mirrored square (compact indexes).
    findMirror() {
        const {shape, rules, open, free} = this.frame, {cols, cells, slots, stride} = shape;
        const mc = c => c - 2 * (c % cols) + cols - 1, ms = s => s - 2 * (s % stride) + stride - 1;
        const mf = id => id < slots ? ms(id) : slots + ms(id - slots);
        const flipBits = b => (b & 3) | ((b & 4) << 1) | ((b & 8) >> 1);
        this.mirror = false;
        for (let c = 0; c < cells; c++) if (flipBits(open[c]) !== open[mc(c)] || rules.wins[c] !== rules.wins[mc(c)]) return;
        if (free.some(id => this.slotOf[mf(id)] < 0)) return;
        this.mirrorSpot = Int8Array.from(free, id => this.slotOf[mf(id)]);
        this.mirrorCell = Int8Array.from(this.cells, c => this.index[mc(c)]);
        this.mirror = true;
    }

    mirrorKey(key) {
        let m = 0;
        for (let i = 0; i < this.frame.free.length; i++) if (MapSolution.has(key, i)) m += MapSolution.bit(this.mirrorSpot[i]);
        return m;
    }

    static withoutHeadStart(state) {
        const s = state.clone();
        s.extra[0] = s.extra[1] = 0;
        return s;
    }

    // ---------- fence layouts ----------
    // A layout is a set of free fence spots, kept as a number (spot i is bit i, up to 52 spots).
    static bit(i) { return i < 32 ? (1 << i) >>> 0 : 2 ** i; }
    static has(key, i) { return i < 32 ? ((key % 4294967296) >>> i) & 1 : Math.floor(key / 2 ** i) % 2; }

    // Open-edge bits for a layout (base board plus its fences).
    openFor(key, out) {
        const {open, free, shape} = this.frame;
        out.set(open);
        for (let i = 0; i < free.length; i++) if (MapSolution.has(key, i)) closeInto(out, shape, free[i]);
        return out;
    }

    // Squares (compact mask) from which pawn p can still reach its goal.
    reachMask(open, p) {
        const {shape} = this.frame, cells = this.cells, index = this.index, q = this.q || (this.q = new Int16Array(64));
        let mask = this.goalMask[p], tail = 0;
        for (let i = 0; i < this.n; i++) if ((mask >>> i) & 1) q[tail++] = cells[i];
        for (let head = 0; head < tail; head++) {
            const c = q[head], b = open[c];
            for (let d = 0; d < 4; d++) if (b & (1 << d)) {
                const nb = c + shape.delta[d], j = index[nb];
                if (j >= 0 && !((mask >>> j) & 1)) { mask |= 1 << j; q[tail++] = nb; }
            }
        }
        return mask | 0;
    }

    // Lists every layout the game can reach: no crossing or overlapping fences, both sides keep a path to a goal,
    // and at most (fences of side 0 + fences of side 1) placed. Throws if the tables would pass the memory cap.
    enumerate() {
        const {free, shape, walls} = this.frame, total = walls[0] + walls[1];
        const conflictSpots = free.map(id => {
            const out = [];
            for (let k = id * 3; k < id * 3 + 3; k++) { const o = shape.conflicts[k]; if (o >= 0 && this.slotOf[o] >= 0) out.push(this.slotOf[o]); }
            return out;
        });
        this.conflictSpots = conflictSpots;
        const keys = [0], level = [0], r0 = [], r1 = [], byKey = new Map([[0, 0]]);
        const open = new Uint8Array(shape.cells);
        const addMasks = key => { this.openFor(key, open); r0.push(this.reachMask(open, 0)); r1.push(this.reachMask(open, 1)); };
        addMasks(0);
        let start = 0;
        for (let lv = 0; lv < total; lv++) {
            const end = keys.length;
            for (let k = start; k < end; k++) {
                const key = keys[k];
                for (let i = 0; i < free.length; i++) {
                    if (MapSolution.has(key, i) || conflictSpots[i].some(j => MapSolution.has(key, j))) continue;
                    const next = key + MapSolution.bit(i);
                    if (byKey.has(next)) continue;
                    this.openFor(next, open);
                    const m0 = this.reachMask(open, 0), m1 = this.reachMask(open, 1);
                    // Some pair of squares must still work for both pawns (they also need to differ).
                    if (!m0 || !m1 || (popcount(m0 | m1) < 2)) continue;
                    byKey.set(next, keys.length);
                    keys.push(next); level.push(lv + 1); r0.push(m0); r1.push(m1);
                    if (keys.length > this.maxLayouts) throw new Error(`more than ${this.maxLayouts} fence layouts`);
                }
            }
            start = end;
        }
        // One table per (layout, fences side 0 has placed). Layouts with every fence down are pure pawn races: they
        // are the largest group (about half the bytes on 5x5) and solve in well under a millisecond, so they are not
        // stored but solved when needed (raceTable). On a mirror-symmetric map, a layout whose mirror image has the
        // smaller key reads its mirror's table (twin[k] is that layout, or k itself).
        const offset = new Float64Array(keys.length + 1), aMin = new Uint8Array(keys.length);
        const twin = new Int32Array(keys.length);
        let bytes = 0;
        for (let k = 0; k < keys.length; k++) {
            const lo = Math.max(0, level[k] - walls[1]), hi = Math.min(level[k], walls[0]);
            aMin[k] = lo; offset[k] = bytes; twin[k] = k;
            if (this.mirror) {
                const m = this.mirrorKey(keys[k]);
                if (m < keys[k]) { twin[k] = byKey.get(m); continue; }
            }
            if (level[k] < total) bytes += (hi - lo + 1) * this.N;
        }
        offset[keys.length] = bytes;
        this.layouts = {keys, level: Uint8Array.from(level), r0: Int32Array.from(r0), r1: Int32Array.from(r1), byKey, offset, aMin, twin};
        this.bytes = bytes;
        return {layouts: keys.length, positions: bytes, bytes};
    }

    // Estimated size without solving (the layout count is exact).
    estimate() { return this.layouts ? {layouts: this.layouts.keys.length, bytes: this.bytes} : this.enumerate(); }

    // ---------- solving ----------
    solve(onProgress = null) {
        if (!this.layouts) this.enumerate();
        if (this.bytes > this.cap) throw new Error(`needs ${(this.bytes / 1048576).toFixed(0)} MB, over the ${(this.cap / 1048576).toFixed(0)} MB cap`);
        const L = this.layouts, {keys, level} = L, total = this.frame.walls[0] + this.frame.walls[1];
        this.values = new Uint8Array(this.bytes);
        const order = Array.from(keys.keys()).filter(k => level[k] < total && L.twin[k] === k).sort((a, b) => level[b] - level[a]);
        const t0 = Date.now();
        let done = 0;
        for (const k of order) {
            this.solveLayout(k, this.values, L.offset[k], this.scratch || (this.scratch = this.newScratch()));
            if (onProgress && (++done & 1023) === 0) onProgress(done / order.length, Date.now() - t0);
        }
        this.solved = true;
        this.ms = Date.now() - t0;
        return this;
    }

    newScratch() {
        const N = this.N;
        return {open: new Uint8Array(this.frame.shape.cells), moveStart: new Int32Array(N + 1), moves: new Int32Array(N * 8),
            predStart: new Int32Array(N + 1), preds: new Int32Array(N * 8), predFill: new Int32Array(N),
            cnt: new Int16Array(N), maxWin: new Int16Array(N), bestWin: new Int16Array(N), flags: new Uint8Array(N),
            buckets: Array.from({length: MAX_DIST + 3}, () => [])};
    }

    // The values of a full layout (every fence down), solved on demand and kept in a small cache.
    raceTable(k) {
        const cache = this.races || (this.races = new Map());
        let t = cache.get(k);
        if (t) return t;
        t = new Uint8Array(this.N);
        this.solveLayout(k, t, 0, this.raceScratch || (this.raceScratch = this.newScratch()));
        if (cache.size >= 256) cache.delete(cache.keys().next().value);
        cache.set(k, t);
        return t;
    }

    // Where the values of layout c with side 0 having placed a fences live: [array, start, mirrored]. When mirrored,
    // node (p0, p1, t) of c is node (mirrorCell[p0], mirrorCell[p1], t) of the table.
    tableOf(c, a) {
        const L = this.layouts, m = L.twin[c];
        if (L.level[c] === this.frame.walls[0] + this.frame.walls[1]) return [this.raceTable(m), 0, m !== c];
        return [this.values, L.offset[m] + (a - L.aMin[m]) * this.N, m !== c];
    }

    // Node index of (p0, p1, t), mirrored or not.
    node(p0, p1, t, mirrored) {
        if (mirrored) { p0 = this.mirrorCell[p0]; p1 = this.mirrorCell[p1]; }
        return (p0 * this.n + p1) * 2 + t;
    }

    // Solves every split of fences left for layout k into out (from outBase), given its child layouts are done.
    solveLayout(k, out, outBase, sc) {
        const L = this.layouts, {keys, level} = L, n = this.n, N = this.N, {walls, free} = this.frame;
        const key = keys[k], lv = level[k], m0 = L.r0[k], m1 = L.r1[k];
        const {moveStart, moves, predStart, preds, predFill, cnt, maxWin, bestWin, flags, buckets} = sc;
        // Child layouts (one more fence) for each free spot. Full ones are solved on demand with their own scratch.
        const children = [];
        if (lv < walls[0] + walls[1]) {
            for (let i = 0; i < free.length; i++) {
                if (MapSolution.has(key, i)) continue;
                const c = L.byKey.get(key + MapSolution.bit(i));
                if (c !== undefined && !this.conflictSpots[i].some(j => MapSolution.has(key, j))) children.push(c);
            }
        }
        this.openFor(key, sc.open);
        const edges = this.pawnGraph(sc.open, m0, m1, moveStart, moves);
        predStart.fill(0);
        for (let e = 0; e < edges; e++) predStart[moves[e] + 1]++;
        for (let i = 0; i < N; i++) predStart[i + 1] += predStart[i];
        predFill.set(predStart.subarray(0, N));
        for (let x = 0; x < N; x++) for (let e = moveStart[x]; e < moveStart[x + 1]; e++) preds[predFill[moves[e]]++] = x;
        const lo = L.aMin[k], hi = Math.min(lv, walls[0]);
        for (let a = lo; a <= hi; a++) {
            const left0 = walls[0] - a, left1 = walls[1] - (lv - a);
            const base = outBase + (a - lo) * N;
            // Seed: validity, terminal losses and pawn-move counts.
            for (let x = 0; x < N; x++) {
                flags[x] = moveStart[x + 1] > moveStart[x] ? 1 : this.isTerminal(x, m0, m1) ? 17 : (this.isValid(x, m0, m1) ? 1 : 0);
                cnt[x] = moveStart[x + 1] - moveStart[x]; maxWin[x] = -1; bestWin[x] = 32767;
            }
            // Fence options from the finished child layouts.
            for (const c of children) {
                const cm0 = L.r0[c], cm1 = L.r1[c];
                for (let t = 0; t < 2; t++) {
                    if ((t === 0 ? left0 : left1) <= 0) continue;
                    const [cv, cbase, flip] = this.tableOf(c, a + (t === 0 ? 1 : 0));
                    for (let p0 = 0; p0 < n; p0++) {
                        if (!((cm0 >>> p0) & 1)) continue;
                        for (let p1 = 0; p1 < n; p1++) {
                            if (p1 === p0 || !((cm1 >>> p1) & 1)) continue;
                            const x = (p0 * n + p1) * 2 + t;
                            if (!(flags[x] & 1) || (flags[x] & 16)) continue;
                            const b = cv[cbase + (flip ? this.node(p0, p1, t ^ 1, true) : x ^ 1)];
                            if (b === 0) flags[x] |= 2;
                            else if (b >= 128) { const d = 2 * (b - 128) + 1; if (d < bestWin[x]) bestWin[x] = d; flags[x] |= 4; }
                            else { const d = 2 * b - 1; if (d > maxWin[x]) maxWin[x] = d; }
                        }
                    }
                }
            }
            // Retrograde inside the layer, by increasing distance.
            for (let x = 0; x < N; x++) {
                const f = flags[x];
                if (!(f & 1)) continue;
                if (f & 16) buckets[0].push(x << 1);
                else if (f & 4) buckets[bestWin[x]].push((x << 1) | 1);
                // A loss needs at least one legal action. With no actions this node stays a draw.
                else if (cnt[x] === 0 && maxWin[x] >= 0 && !(f & 2)) buckets[maxWin[x] + 1].push(x << 1);
            }
            for (let d = 0; d < buckets.length; d++) {
                const list = buckets[d];
                for (let i = 0; i < list.length; i++) {
                    const ev = list[i], x = ev >> 1;
                    if (flags[x] & 8) continue;
                    if (d > ((ev & 1) ? MAX_DIST : MAX_DIST + 1)) throw new Error("a game lasts over 253 plies with best play");
                    flags[x] |= 8;
                    if (ev & 1) {
                        out[base + x] = (d + 1) >> 1;
                        for (let e = predStart[x]; e < predStart[x + 1]; e++) {
                            const y = preds[e];
                            if (flags[y] & 8) continue;
                            if (d > maxWin[y]) maxWin[y] = d;
                            if (--cnt[y] === 0 && !(flags[y] & 6)) buckets[maxWin[y] + 1].push(y << 1);
                        }
                    } else {
                        out[base + x] = 128 + (d >> 1);
                        for (let e = predStart[x]; e < predStart[x + 1]; e++) {
                            const y = preds[e];
                            if (!(flags[y] & 8)) buckets[d + 1].push((y << 1) | 1);
                        }
                    }
                }
                list.length = 0;
            }
        }
    }

    // Node x = (p0 * n + p1) * 2 + turn. Valid when the pawns differ, each can reach its goal, and the side to move
    // is not already on its goal. Terminal (a loss now) when the other side stands on its goal.
    isValid(x, m0, m1) {
        const t = x & 1, p1 = (x >> 1) % this.n, p0 = ((x >> 1) - p1) / this.n;
        if (p0 === p1 || !((m0 >>> p0) & 1) || !((m1 >>> p1) & 1)) return false;
        return !((this.goalMask[t] >>> (t === 0 ? p0 : p1)) & 1);
    }
    isTerminal(x, m0, m1) {
        if (!this.isValid(x, m0, m1)) return false;
        const t = x & 1, p1 = (x >> 1) % this.n, p0 = ((x >> 1) - p1) / this.n;
        return ((this.goalMask[t ^ 1] >>> (t === 0 ? p1 : p0)) & 1) === 1;
    }

    // Pawn moves (with jumps) for every valid, non-terminal node of one layout. Returns the edge count.
    pawnGraph(open, m0, m1, moveStart, moves) {
        const n = this.n, cells = this.cells, index = this.index, {delta} = this.frame.shape;
        let e = 0;
        for (let x = 0; x < this.N; x++) {
            moveStart[x] = e;
            if (!this.isValid(x, m0, m1) || this.isTerminal(x, m0, m1)) continue;
            const t = x & 1, p1 = (x >> 1) % n, p0 = ((x >> 1) - p1) / n;
            const cell = cells[t === 0 ? p0 : p1], other = cells[t === 0 ? p1 : p0];
            const push = to => {
                const j = index[to];
                const q0 = t === 0 ? j : p0, q1 = t === 0 ? p1 : j;
                moves[e++] = ((q0 * n + q1) * 2) + (t ^ 1);
            };
            for (let d = 0; d < 4; d++) {
                const bit = 1 << d;
                if (!(open[cell] & bit)) continue;
                const next = cell + delta[d];
                if (next !== other) push(next);
                else if (open[other] & bit) push(other + delta[d]);
                else {
                    const across = d < 2 ? 2 : 0;
                    if (open[other] & (1 << across)) push(other + delta[across]);
                    if (open[other] & (2 << across)) push(other + delta[across + 1]);
                }
            }
        }
        moveStart[this.N] = e;
        return e;
    }

    // ---------- lookups ----------
    // The table is kept for one orientation of the map (see canonical()). These take a position as played, turn
    // it to that orientation, and turn moves back. A solution answers in the orientation of the position it was made
    // from; forStart(start) gives a view for a game that started from the other side.
    forStart(start) {
        const v = Object.create(this);
        v.flip = MapSolution.canonical(start).flip;
        return v;
    }
    view(state) { return this.flip ? MapSolution.rotate(state) : state; }
    unview(move) { return this.flip ? MapSolution.rotateMove(this.frame.shape, move) : move; }

    // Result for the side to move: {result: "win" | "loss" | "draw", plies}, or null if the position is not covered.
    probe(state) { return this._probe(this.view(state)); }

    // Every legal move with its proven result for the player making it, best first: the fastest win, then draws,
    // then the slowest loss. Moves are engine-any codes for the position as given. Null if not covered.
    moveValues(state) {
        const list = this._moveValues(this.view(state));
        if (list) for (const m of list) m.move = this.unview(m.move);
        return list;
    }

    // The best move; among equally good moves, pick(count) chooses which (default the first).
    bestMove(state, pick = null) {
        const list = this.moveValues(state);
        if (!list || !list.length) return null;
        let ties = 1;
        while (ties < list.length && compareResults(list[0], list[ties]) === 0) ties++;
        return list[pick ? pick(ties) : 0];
    }

    // Where a position sits in the table, or null if it is not from this map (other fences, more fences left...).
    locate(state) {
        const {walls} = this.frame, L = this.layouts;
        let key = 0;
        for (let id = 0; id < state.fences.length; id++) {
            const i = this.slotOf[id];
            if (state.fences[id] === 2) {
                if (i < 0) continue;            // already on the board at the root
                key += MapSolution.bit(i);
            }
        }
        const k = L.byKey.get(key);
        if (k === undefined) return null;
        const a = walls[0] - state.wallsLeft[0], b = walls[1] - state.wallsLeft[1];
        if (a < 0 || b < 0 || a + b !== L.level[k] || a < L.aMin[k] || a > Math.min(L.level[k], walls[0])) return null;
        const i0 = this.index[state.pos[0]], i1 = this.index[state.pos[1]];
        if (i0 < 0 || i1 < 0) return null;
        const x = (i0 * this.n + i1) * 2 + state.toMove;
        return {k, a, x, i0, i1};
    }

    // A head start (extra moves in a row) is searched on top of the table.
    _probe(state) {
        if (state.winner !== -1) return {result: state.winner === state.toMove ? "win" : "loss", plies: 0};
        if (state.extra[0] || state.extra[1]) {
            const list = this._moveValues(state);
            if (!list) return null;
            return list.length ? {result: list[0].result, plies: list[0].plies} : {result: "draw", plies: null};
        }
        const at = this.locate(state);
        if (!at) return null;
        const [table, base, flip] = this.tableOf(at.k, at.a);
        return decode(table[base + (flip ? this.node(at.i0, at.i1, at.x & 1, true) : at.x)]);
    }

    _moveValues(state) {
        const out = [], me = state.toMove, buf = new Int16Array(8);
        const n = state.pawnMoves(buf);
        const consider = move => {
            const s = state.clone();
            s.play(move);
            const r = this._probe(s);
            if (!r) return false;
            const plies = r.plies === null ? null : r.plies + 1;
            const result = s.winner !== -1 || s.toMove === me ? r.result
                : r.result === "win" ? "loss" : r.result === "loss" ? "win" : "draw";
            out.push({move, result: s.winner !== -1 ? (s.winner === me ? "win" : "loss") : result, plies});
            return true;
        };
        for (let i = 0; i < n; i++) if (!consider(buf[i])) return null;
        if (state.wallsLeft[me] > 0) {
            for (const id of this.legalFences(state)) if (!consider(state.H0 + id)) return null;
        }
        out.sort(compareResults);
        return out;
    }

    legalFences(state) {
        const out = [];
        for (let id = 0; id < state.fences.length; id++) {
            if (state.fences[id] !== 0) continue;
            const before = state.closeFence(id);
            const m0 = this.reachMask(state.open, 0), m1 = this.reachMask(state.open, 1);
            state.restoreFence(id, before);
            const i0 = this.index[state.pos[0]], i1 = this.index[state.pos[1]];
            if (i0 >= 0 && i1 >= 0 && ((m0 >>> i0) & 1) && ((m1 >>> i1) & 1)) out.push(id);
        }
        return out;
    }

    // ---------- orientation ----------
    // The same map turned half a circle (how it looks from the other side) gets the same table: the solver keeps
    // whichever orientation has the smaller key.
    static rotate(s) {
        const r = new Any.State(), {cells, slots} = s.shape;
        r.setShape(s.shape);
        const wins = new Uint8Array(cells);
        for (let c = 0; c < cells; c++) wins[cells - 1 - c] = s.rules.wins[c];
        const goals = s.rules.goals.map(g => g.map(c => cells - 1 - c).sort((x, y) => x - y));
        r.rules = {...s.rules, goals, wins, key: s.rules.key + ":turned"};
        for (let c = 0; c < cells; c++) {
            const b = s.open[c];
            r.open[cells - 1 - c] = ((b & 1) << 1) | ((b & 2) >> 1) | ((b & 4) << 1) | ((b & 8) >> 1);
        }
        for (let id = 0; id < 2 * slots; id++) r.fences[MapSolution.rotateFence(slots, id)] = s.fences[id];
        r.pos[0] = cells - 1 - s.pos[0]; r.pos[1] = cells - 1 - s.pos[1];
        r.wallsLeft.set(s.wallsLeft); r.extra.set(s.extra);
        r.turn = s.turn; r.winner = s.winner; r.hash = s.hash;
        return r;
    }
    static rotateFence(slots, id) { return id < slots ? slots - 1 - id : 3 * slots - 1 - id; }
    static rotateMove(shape, move) {
        return move < shape.cells ? shape.cells - 1 - move : shape.cells + MapSolution.rotateFence(shape.slots, move - shape.cells);
    }

    // The orientation the table is kept in, and whether that is the turned one.
    static canonical(state) {
        if (state.extra && (state.extra[0] || state.extra[1])) state = MapSolution.withoutHeadStart(state);
        const turned = MapSolution.rotate(state);
        const a = MapSolution.frameKey(frameOf(state)), b = MapSolution.frameKey(frameOf(turned));
        return b < a ? {state: turned, key: b, flip: true} : {state, key: a, flip: false};
    }

    // ---------- storage ----------
    // A plain record (typed arrays, no copies) for IndexedDB: the layout keys and the value bytes.
    toRecord() {
        return {v: FORMAT, key: this.key, layouts: Float64Array.from(this.layouts.keys), values: this.values, ms: this.ms, bytes: this.bytes};
    }

    // Rebuilds a solution from toRecord() for any position of the same map. Layout masks are recomputed (cheap).
    static fromRecord(state, record, opts = {}) {
        const sol = new MapSolution(state, opts);
        if (record.v !== FORMAT || record.key !== sol.key) throw new Error("solution is for another map");
        sol.enumerate();
        const keys = sol.layouts.keys;
        if (record.layouts.length !== keys.length || record.layouts.some((k, i) => k !== keys[i])) throw new Error("layout list differs");
        if (record.values.length !== sol.bytes) throw new Error("table size differs");
        sol.values = record.values;
        sol.ms = record.ms;
        sol.solved = true;
        return sol;
    }

    // A short text that names the map's board, fences and goals, used as the cache key.
    static frameKey(frame) {
        const {shape, rules, open, free, walls} = frame;
        let h = 2166136261;
        for (const b of open) h = Math.imul(h ^ b, 16777619);
        for (const id of free) h = Math.imul(h ^ (id + 7), 16777619);
        return `${shape.rows}x${shape.cols}:${rules.goals[0]}:${rules.goals[1]}:${walls[0]}+${walls[1]}:${(h >>> 0).toString(36)}`;
    }
    // The cache key for a position's map (the same for both orientations and any head start).
    static keyFor(state) { return MapSolution.canonical(state).key; }
}

// ---------- browser cache (IndexedDB) ----------
// "tables" holds each solved map's record, "info" a small summary per map (size, time, and who wins from the
// starts seen so far), so the new-game card can say a map is solved without loading its table.
const Store = {
    db: null,
    open() {
        if (!this.db) this.db = new Promise((resolve, reject) => {
            const req = indexedDB.open("quoridorSolved", 1);
            req.onupgradeneeded = () => { req.result.createObjectStore("tables"); req.result.createObjectStore("info"); };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        return this.db;
    },
    async run(name, mode, fn) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(name, mode), req = fn(tx.objectStore(name));
            tx.oncomplete = () => resolve(req.result);
            tx.onerror = tx.onabort = () => reject(tx.error);
        });
    },
    get(name, key) { return this.run(name, "readonly", store => store.get(key)); },
    put(name, key, value) { return this.run(name, "readwrite", store => store.put(value, key)); },
};

// Who wins from this start (pawn squares, head start, side to move), in the table's orientation.
function startKey(s) { return `${s.pos[0]},${s.pos[1]},${s.extra[0]},${s.extra[1]},${s.toMove}`; }

// Chrome refuses IndexedDB values over about 127 MB, so the value bytes go in chunks of 32 MB under "<key>#<i>".
const CHUNK = 32 * 1024 * 1024;

async function loadSolution(state, opts = {}) {
    const key = MapSolution.keyFor(state), head = await Store.get("tables", key);
    if (!head || head.v !== FORMAT) return null;
    const values = new Uint8Array(head.bytes);
    for (let i = 0; i * CHUNK < head.bytes; i++) {
        const part = await Store.get("tables", key + "#" + i);
        if (!part) return null;
        values.set(part, i * CHUNK);
    }
    return MapSolution.fromRecord(state, {...head, values}, opts);
}

async function saveSolution(sol) {
    const {values, ...head} = sol.toRecord();
    for (let i = 0; i * CHUNK < values.length; i++) {
        await Store.put("tables", sol.key + "#" + i, values.slice(i * CHUNK, (i + 1) * CHUNK));
    }
    await Store.put("tables", sol.key, head);
    let info = await Store.get("info", sol.key);
    if (!info || info.v !== FORMAT) info = {v: FORMAT, key: sol.key, bytes: sol.bytes, ms: sol.ms, layouts: sol.layouts.keys.length, starts: {}};
    await Store.put("info", sol.key, info);
    return info;
}

// Records who wins from a start, for the card. Returns the result.
async function noteStart(sol, state) {
    const r = sol.probe(state), info = await Store.get("info", sol.key);
    if (info && r) {
        info.starts[startKey(sol.view(state))] = r;
        await Store.put("info", sol.key, info);
    }
    return r;
}

// The card's view of a start: {solved: info, result} or null. Never loads the table.
async function solvedInfo(state) {
    const canon = MapSolution.canonical(state), info = await Store.get("info", canon.key);
    if (!info || info.v !== FORMAT) return null;
    const s = canon.flip ? MapSolution.rotate(state) : state;
    return {info, result: info.starts[startKey(s)] || null};
}

function compareResults(a, b) {
    const rank = r => r.result === "win" ? 0 : r.result === "draw" ? 1 : 2;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.result === "win") return a.plies - b.plies;
    if (a.result === "loss") return b.plies - a.plies;
    return 0;
}

function closeInto(open, shape, id) {
    const {cols, slots, anchors} = shape, a = anchors[id];
    const vertical = id >= slots;
    const along = vertical ? cols : 1, across = vertical ? 1 : cols;
    const b = a + along, c = a + across, d = b + across;
    const forward = vertical ? RIGHT : DOWN, back = vertical ? LEFT : UP;
    open[a] &= ~forward; open[b] &= ~forward; open[c] &= ~back; open[d] &= ~back;
}

const api = {MapSolution, decode, compareResults, DEFAULT_CAP, BROWSER_CAP, Store, loadSolution, saveSolution, noteStart, solvedInfo};
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.QSolveMap = api;
})(typeof self !== "undefined" ? self : globalThis);
