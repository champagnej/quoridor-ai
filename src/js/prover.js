"use strict";

// Proving who wins a position (Fable 5.2's design, docs/advisor-notes.md, "Proving puzzles past the endgame", part 1).
//
// A proof that side W wins needs W to answer every reply, but W may pick any one of its moves. So W tries only its
// best few moves (3, then 8, then all), and the other side tries every legal move. The search goes N plies deep
// (N = 1, 3, 5, 7, and up to 15 when asked) and sound stop rules end lines early:
//   A. The other side has no fences: a pawn-only race table for the current board decides it. W's own fences are
//      extra options it can leave unused, so a table win is a real win. With both sides at zero the table is exact.
//   B. Immune route: a shortest route for W that no fence can ever cut (every fence that would block it walls W in,
//      so it is illegal) and that the other pawn can't come next to in time. W walks it, and wins if it is ahead.
//   C. The waiting game: waiting.js solves locked positions (no fence changes either route). OFF: the soundness gate
//      found it wrong (2026-12-06). With no legal fence now, a pawn step can make an old fence slot legal again, so
//      the locked waiting game it assumes can come apart. Seed 1 of the gate, positions 462 and 590.
//   D. The walk race (2026-12-08, his challenge for harder tactics with more fences in hand): w walks, and blocks now
//      and then, against every fence the other side can place, with the other pawn reduced to a count of the moves it
//      still needs. Soundness argument at walkProof.
// Relevance zones (2026-12-08): every proof carries the set of fence slots it depends on. When it is the other side's
// turn and it holds fences, the search first proves w wins if that side passed. A fence outside that proof's zone is
// answered by the same proof, so only the fences inside it are searched (argument at walkProof and in seek). That
// keeps the other side's width small, so the schedule can go past 7 plies for callers that ask for it.
// There are two answers: a proof, or null (unknown). A null is never a loss. Nothing is called proven unless every
// reply of the losing side was answered. harness/prover-gate.js checks all of it against brute force.
(function (root) {
const node = typeof module !== "undefined" && module.exports;
const Waiting = node ? require("./waiting.js") : root.QWaiting;
const UNREACHED = 32767;
const LIMIT = {limit: true};
const FINISH = Object.freeze({plies: 0, move: -1, next: null, zone: 0n});
// A zone is a BigInt set of fence slots (bit id): the slots that would close an edge the proof relies on. ALL means
// the proof may rely on anything (no fence can be skipped because of it).
const ALL_ZONE = -1n;
// (depth in plies, winner's width). Cheap narrow searches first, full width last.
// Past 7 plies (callers that ask for it): narrow and deep before full width, since the relevance zones keep the other
// side's width small and rule D ends long lines. Callers that stop at 7 plies see the same order as before.
const SCHEDULE = [[1, Infinity], [3, 3], [3, 8], [3, Infinity], [5, 3], [5, 8], [7, 3], [5, Infinity], [7, 8],
    [9, 3], [11, 3], [13, 3], [15, 3], [7, Infinity], [9, 8], [11, 8], [9, Infinity], [13, 8]];
const ALL_RULES = Object.freeze({A: true, B: true, C: false, D: true});

// Pawn-only race on the current board: for every (pawn 0, pawn 1, side to move), 1 = the mover wins, -1 = it loses,
// 0 = nobody can force it, and the number of plies with best play (the winner hurries, the loser holds out).
// Filled backward one ply at a time, so the counts are exact.
function raceTable(state, clock = () => {}) {
    const s = state.clone();
    s.extra.fill(0);
    s.winner = -1;
    const cells = s.shape.cells, n = cells * cells * 2;
    const val = new Int8Array(n), dist = new Uint16Array(n), start = new Int32Array(n + 1);
    let kids = new Int32Array(n * 3), len = 0;
    const buf = new Int16Array(8);
    for (let p0 = 0; p0 < cells; p0++) {
        clock();
        for (let p1 = 0; p1 < cells; p1++) for (let t = 0; t < 2; t++) {
            const i = (p0 * cells + p1) * 2 + t;
            start[i] = len;
            if (p0 === p1 || s.isGoal(0, p0) || s.isGoal(1, p1)) { val[i] = 2; continue; }
            s.pos[0] = p0; s.pos[1] = p1; s.turn = t;
            const count = s.pawnMoves(buf);
            for (let k = 0; k < count; k++) {
                const to = buf[k];
                if (s.isGoal(t, to)) { val[i] = 1; dist[i] = 1; continue; }
                if (len === kids.length) { const more = new Int32Array(len * 2); more.set(kids); kids = more; }
                kids[len++] = t === 0 ? (to * cells + p1) * 2 + 1 : (p0 * cells + to) * 2;
            }
        }
    }
    start[n] = len;
    // Odd plies add only wins and even plies only losses, so one sweep per ply reads finished values.
    for (let ply = 2, quiet = 0; quiet < 2; ply++) {
        clock();
        let changed = false;
        const lossLayer = ply % 2 === 0;
        for (let i = 0; i < n; i++) {
            if (val[i]) continue;
            const a = start[i], b = start[i + 1];
            if (a === b) continue;
            if (lossLayer) {
                let all = true;
                for (let k = a; k < b && all; k++) if (val[kids[k]] !== 1) all = false;
                if (all) { val[i] = -1; dist[i] = ply; changed = true; }
            } else {
                for (let k = a; k < b; k++) if (val[kids[k]] === -1) { val[i] = 1; dist[i] = ply; changed = true; break; }
            }
        }
        quiet = changed ? 0 : quiet + 1;
    }
    const at = (p0, p1, t) => (p0 * cells + p1) * 2 + t;
    // The move that keeps the count: a goal step, or a step into a loss one ply shorter.
    const best = (p0, p1, t) => {
        const i = at(p0, p1, t);
        s.pos[0] = p0; s.pos[1] = p1; s.turn = t;
        const count = s.pawnMoves(buf);
        for (let k = 0; k < count; k++) {
            const to = buf[k];
            if (s.isGoal(t, to)) return to;
            const j = t === 0 ? at(to, p1, 1) : at(p0, to, 0);
            if (val[i] === 1 && val[j] === -1 && dist[j] === dist[i] - 1) return to;
        }
        return -1;
    };
    return {val, dist, at, best};
}

// BFS steps from one square over open edges (no jumps, no goals).
function stepsFrom(state, from) {
    const {open, shape: {cells, delta}} = state;
    const d = new Int16Array(cells).fill(UNREACHED), queue = new Int16Array(cells);
    d[from] = 0;
    queue[0] = from;
    for (let head = 0, tail = 1; head < tail; head++) {
        const cell = queue[head];
        for (let k = 0; k < 4; k++) {
            if (!(open[cell] & (1 << k))) continue;
            const next = cell + delta[k];
            if (d[next] !== UNREACHED) continue;
            d[next] = d[cell] + 1;
            queue[tail++] = next;
        }
    }
    return d;
}

// Rule B. Returns {plies, route} when side w has an immune route and is ahead in the count, else null.
// (i) Every free fence slot that blocks an edge of the route, placed now, would leave every route square up to the
//     last edge it blocks with no way to the goal. Fences only close edges, so it stays illegal while it matters.
// (ii) The other pawn can't reach the route square the pawn stands on, or a square next to it, in time. So there is
//      never contact: no jumps for either side and no blocked step.
// Then w needs exactly the route's length, the other side at least its current distance, and ties go to the mover.
function immuneRoute(state, w) {
    const o = w ^ 1, {open, pos, fences, shape: {delta, edgeFences}} = state;
    const map = state.distanceMap(w), length = map[pos[w]], theirs = state.dist(o);
    if (!length || length >= UNREACHED || theirs >= UNREACHED) return null;
    const first = state.toMove === w;
    if (first ? length > theirs : length > theirs - 1) return null;
    // While w stands on route square j, the other side has made at most j (w moves first) or j + 1 moves.
    const lag = first ? 0 : 1, approach = stepsFrom(state, pos[o]);
    const route = [pos[w]], last = new Map();
    for (let j = 0; j < length; j++) {
        const cell = route[j];
        if (approach[cell] <= j + lag) return null;
        let next = -1;
        for (let k = 0; k < 4; k++) {
            if (!(open[cell] & (1 << k))) continue;
            const n = cell + delta[k];
            if (approach[n] <= j + lag) return null;
            if (next < 0 && map[n] === map[cell] - 1) {
                next = n;
                const edge = Math.min(cell, n) * 4 + (k & 2);
                for (let e = edge; e < edge + 2; e++) {
                    const id = edgeFences[e];
                    if (id >= 0 && !fences[id]) last.set(id, j);
                }
            }
        }
        if (next < 0) return null;
        route.push(next);
    }
    for (const [id, upTo] of last) {
        const before = state.closeFence(id);
        const cut = state.buildDistanceMap(w);
        state.restoreFence(id, before);
        for (let j = 0; j <= upTo; j++) if (cut[route[j]] !== UNREACHED) return null;
    }
    return {plies: first ? 2 * length - 1 : 2 * length, route};
}

// Rule D. The walk race: w wins by walking, and blocking now and then, whatever fences the other side places.
// Returns {plies, move, zone} (move is w's first move when w is to move, zone the fence slots the proof depends on)
// or null.
//
// The model. The other pawn is replaced by a count c: it needs at least c more pawn moves. At the start c0 = its
// distance now. Every pawn move takes at most one off (fences only add steps, and with no contact there are no jumps).
// Its turns are "pass" (a pawn move: m + 1, c - 1) or a fence (any free slot that leaves w a way to its goal; the real
// game also needs its own way out, so the model allows more fences, never fewer). w steps, or places a fence.
// Where the other pawn is. After m pawn moves it stands on a square at most m steps from where it started (on today's
// board; fences only lengthen walks): the set R(m). So after w's fence, it still needs at least the smallest distance
// to its goal from any square of R(m), and c rises to that if it is higher. w's fence must leave w a way out and
// every square of R(m) a way out, so it is legal wherever the pawn really is.
// No contact. If w's square is at least m + 2 steps from the other pawn's start, the pawns are never next to each
// other: no jumps, and neither blocks the other's step. Every node checks it, so the model is the real game with the
// other pawn's square forgotten. w wins the model when it reaches its goal before c reaches 0.
// Relevance zones (as in Hex solvers). At the other side's turn, first prove the pass. Its proof uses some edges: the
// edges w walks, and for w's fences the slot, the slots that cross or overlap it, and a way out for w and for every
// square of R(m). The zone is the set of fence slots that would close or take one of them. A fence outside that zone
// is answered by playing the pass proof unchanged: the proof's edges stay open and its fences stay legal, the other
// side has one fence fewer and one pawn move fewer (so c is higher, R(m) smaller, the no-contact check easier), and
// every fence it may place later was also allowed in the proof (more fences on the board only remove slots and ways
// out). Only fences inside the zone get their own proof, and the node's zone is the union of all of them. Every
// claim is checked against brute force by harness/prover-gate.js.
// w's fences: only the best few (WALL_TRIES) that raise c by at least 2 (a fence costs w a move) are tried. Any
// subset of w's moves is sound, since a proof only needs one winning move for w.
const WALK_BUDGET = {budget: true}, WALL_TRIES = 3;
// One BigInt bit per fence slot, made once per board size.
const BITS = new Map();
function slotBits(n) {
    let bits = BITS.get(n);
    if (!bits) { bits = Array.from({length: n}, (_, id) => 1n << BigInt(id)); BITS.set(n, bits); }
    return bits;
}
// The slots in a zone, lowest first.
function zoneSlots(zone) {
    const text = zone.toString(2), out = [];
    for (let i = text.length - 1, id = 0; i >= 0; i--, id++) if (text.charCodeAt(i) === 49) out.push(id);
    return out;
}
// blocks: whether w may place fences (costly: each try measures every free slot).
function walkProof(state, w, budget = 2000, blocks = true) {
    const o = w ^ 1;
    if (state.extra[0] || state.extra[1] || state.winner !== -1) return null;
    const c0 = state.dist(o), q0 = state.pos[w], first = state.toMove === w, kw0 = blocks ? state.wallsLeft[w] : 0;
    const start = state.distanceMap(w)[q0];
    if (c0 >= UNREACHED || start >= UNREACHED) return null;
    if (!kw0 && (first ? start > c0 : start > c0 - 1)) return null;
    const approach = stepsFrom(state, state.pos[o]);
    if (approach[q0] < 2) return null;
    const b = state.clone(), {delta, edgeFences, conflicts, cells} = b.shape, k0 = state.wallsLeft[o];
    const bits = slotBits(b.fences.length), bit = id => bits[id];
    // Squares by distance from the other pawn's start: R(m) is a prefix.
    const near = Array.from({length: cells}, (_, i) => i).filter(i => approach[i] < UNREACHED)
        .sort((x, y) => approach[x] - approach[y]);
    const maps = new Map(), theirs = new Map(), memo = new Map();
    maps.set(0n, state.distanceMap(w));
    let nodes = 0;
    const tick = () => { if (++nodes > budget) throw WALK_BUDGET; };
    const edgeZone = (cell, k) => {
        const e = Math.min(cell, cell + delta[k]) * 4 + (k & 2);
        let z = 0n;
        for (let x = e; x < e + 2; x++) if (edgeFences[x] >= 0) z |= bit(edgeFences[x]);
        return z;
    };
    const place = id => {
        const before = b.closeFence(id), saved = [b.fences[id]];
        b.fences[id] = 2;
        for (let i = id * 3; i < id * 3 + 3; i++) {
            const f = conflicts[i];
            saved.push(f >= 0 ? b.fences[f] : 0);
            if (f >= 0 && !b.fences[f]) b.fences[f] = 1;
        }
        return {before, saved};
    };
    const unplace = (id, {before, saved}) => {
        b.restoreFence(id, before);
        b.fences[id] = saved[0];
        for (let i = 0; i < 3; i++) if (conflicts[id * 3 + i] >= 0) b.fences[conflicts[id * 3 + i]] = saved[i + 1];
    };
    // Distance maps for the board as it is now (the caller has placed exactly the fences in mask).
    const mapOf = (cache, p, mask) => {
        let d = cache.get(mask);
        if (!d) { tick(); d = b.buildDistanceMap(p); cache.set(mask, d); }
        return d;
    };
    // The way out from square `from` along the falling distances: the edges a later fence must not close.
    const wayZone = (d, from) => {
        let z = 0n;
        for (let cell = from; d[cell] > 0;) {
            let k = 0;
            while (k < 4 && !((b.open[cell] & (1 << k)) && d[cell + delta[k]] === d[cell] - 1)) k++;
            z |= edgeZone(cell, k);
            cell += delta[k];
        }
        return z;
    };
    // w to move from q: the other pawn has made m moves and needs at least c more; ko and kw fences left.
    function step(q, m, c, ko, kw, mask) {
        const d = maps.get(mask);
        const key = `${q}|${m}|${c}|${ko}|${kw}|w|${mask}`;
        if (memo.has(key)) return memo.get(key);
        tick();
        let result = null;
        const order = [0, 1, 2, 3].filter(k => b.open[q] & (1 << k)).sort((x, y) => d[q + delta[x]] - d[q + delta[y]]);
        for (const dir of order) {
            const n = q + delta[dir];
            if (state.isGoal(w, n)) { result = {plies: 1, zone: edgeZone(q, dir), move: n}; break; }
            if (d[n] > c - 1 || approach[n] - m < 2) continue;
            const r = reply(n, m, c, ko, kw, mask);
            if (r) { result = {plies: r.plies + 1, zone: r.zone | edgeZone(q, dir), move: n}; break; }
        }
        if (!result && kw > 0) result = block(q, m, c, ko, kw, mask);
        memo.set(key, result);
        return result;
    }
    // w places a fence: the few that raise c the most, by at least 2.
    function block(q, m, c, ko, kw, mask) {
        let reach = near.length;
        while (reach > 0 && approach[near[reach - 1]] > m) reach--;
        const tries = [];
        for (let id = 0; id < b.fences.length; id++) {
            if (b.fences[id]) continue;
            const undo = place(id), next = mask | bit(id);
            const dw = mapOf(maps, w, next), dO = mapOf(theirs, o, next);
            let low = UNREACHED;
            for (let i = 0; i < reach; i++) low = Math.min(low, dO[near[i]]);
            let out = dw[q] < UNREACHED;
            for (let i = 0; i < reach && out; i++) if (dO[near[i]] >= UNREACHED) out = false;
            unplace(id, undo);
            const raised = Math.max(c, low);
            if (out && raised - c >= 2 && dw[q] <= raised - 1) tries.push([id, raised, raised - c - (dw[q] - maps.get(mask)[q])]);
        }
        tries.sort((x, y) => y[2] - x[2]);
        for (const [id, raised] of tries.slice(0, WALL_TRIES)) {
            const undo = place(id), next = mask | bit(id);
            const r = reply(q, m, raised, ko, kw - 1, next);
            let zone = 0n;
            if (r) {
                zone = r.zone | bit(id) | wayZone(maps.get(next), q);
                for (let i = id * 3; i < id * 3 + 3; i++) if (conflicts[i] >= 0) zone |= bit(conflicts[i]);
                const dO = theirs.get(next);
                for (let i = 0; i < reach; i++) zone |= wayZone(dO, near[i]);
            }
            unplace(id, undo);
            if (r) return {plies: r.plies + 1, zone, move: b.H0 + id};
        }
        return null;
    }
    // The other side to move, w on q.
    function reply(q, m, c, ko, kw, mask) {
        if (c <= 1 || approach[q] - (m + 1) < 2) return null;
        if (!kw && maps.get(mask)[q] > c - 1) return null;
        const key = `${q}|${m}|${c}|${ko}|${kw}|o|${mask}`;
        if (memo.has(key)) return memo.get(key);
        tick();
        const pass = step(q, m + 1, c - 1, ko, kw, mask);
        let result = pass && {plies: pass.plies + 1, zone: pass.zone, move: -1};
        if (result && ko > 0) {
            for (const id of zoneSlots(pass.zone)) {
                if (!result) break;
                if (b.fences[id]) continue;
                const undo = place(id), next = mask | bit(id);
                const d = mapOf(maps, w, next);
                const r = d[q] >= UNREACHED ? "illegal" : step(q, m, c, ko - 1, kw, next);
                unplace(id, undo);
                if (r === "illegal") continue;
                if (!r) result = null;
                else result = {plies: Math.max(result.plies, r.plies + 1), zone: result.zone | r.zone, move: -1};
            }
        }
        memo.set(key, result);
        return result;
    }
    try {
        return first ? step(q0, 0, c0, k0, kw0, 0n) : reply(q0, 0, c0, k0, kw0, 0n);
    } catch (error) {
        if (error !== WALK_BUDGET) throw error;
        return null;
    }
}

// Zone helpers. The slots that close the edge between neighbouring squares a and b.
function edgeZone(shape, a, b, bits) {
    const {cols, edgeFences} = shape, diff = b - a;
    const k = diff === -cols ? 0 : diff === cols ? 1 : diff === -1 ? 2 : 3, e = Math.min(a, b) * 4 + (k & 2);
    let z = 0n;
    for (let x = e; x < e + 2; x++) if (edgeFences[x] >= 0) z |= bits[edgeFences[x]];
    return z;
}

function touching(shape, a, b) {
    const diff = Math.abs(a - b);
    return diff === shape.cols || (diff === 1 && Math.floor(a / shape.cols) === Math.floor(b / shape.cols));
}

// Every edge around a square.
function cellZone(shape, cell, bits) {
    const {cols, cells} = shape;
    let z = 0n;
    if (cell >= cols) z |= edgeZone(shape, cell, cell - cols, bits);
    if (cell + cols < cells) z |= edgeZone(shape, cell, cell + cols, bits);
    if (cell % cols > 0) z |= edgeZone(shape, cell, cell - 1, bits);
    if (cell % cols < cols - 1) z |= edgeZone(shape, cell, cell + 1, bits);
    return z;
}

// A pawn move from `from` to `to`: its edge, or both edges of a jump over the pawn on `other`. A diagonal jump also
// needs the straight edge behind the other pawn closed, and a closed edge stays closed.
function stepZone(shape, from, to, other, bits) {
    if (touching(shape, from, to)) return edgeZone(shape, from, to, bits);
    return edgeZone(shape, from, other, bits) | edgeZone(shape, other, to, bits);
}

// One shortest way to the goal for pawn p: while its edges stay open, p is not walled in.
function pathZone(state, p, bits) {
    const map = state.distanceMap(p), {open, shape: {delta}} = state;
    let cell = state.pos[p], z = 0n;
    while (map[cell] > 0 && map[cell] < UNREACHED) {
        let next = -1;
        for (let k = 0; k < 4 && next < 0; k++) {
            if ((open[cell] & (1 << k)) && map[cell + delta[k]] === map[cell] - 1) next = cell + delta[k];
        }
        if (next < 0) return ALL_ZONE;
        z |= edgeZone(state.shape, cell, next, bits);
        cell = next;
    }
    return z;
}

// Rule A's zone: every edge w steps on while it follows the race table against every reply, and every edge around
// both pawns wherever they touch (jumps depend on those). Fences elsewhere leave the race and its strategy unchanged.
function raceZone(t, state, w, bits, limit = 20000) {
    const s = state.clone(), {shape} = s, buf = new Int16Array(8), seen = new Set();
    s.extra.fill(0);
    s.winner = -1;
    const todo = [state.pos[0], state.pos[1], state.toMove];
    let z = 0n;
    while (todo.length) {
        const turn = todo.pop(), p1 = todo.pop(), p0 = todo.pop(), i = t.at(p0, p1, turn);
        if (seen.has(i)) continue;
        if (seen.size >= limit) return ALL_ZONE;
        seen.add(i);
        s.pos[0] = p0; s.pos[1] = p1; s.turn = turn;
        if (touching(shape, p0, p1)) z |= cellZone(shape, p0, bits) | cellZone(shape, p1, bits);
        if (turn === w) {
            const to = t.best(p0, p1, turn);
            if (to < 0) return ALL_ZONE;
            z |= stepZone(shape, s.pos[w], to, s.pos[w ^ 1], bits);
            if (!s.isGoal(w, to)) todo.push(w === 0 ? to : p0, w === 0 ? p1 : to, turn ^ 1);
            continue;
        }
        const count = s.pawnMoves(buf);
        for (let k = 0; k < count; k++) {
            if (s.isGoal(turn, buf[k])) return ALL_ZONE;
            todo.push(turn === 0 ? buf[k] : p0, turn === 0 ? p1 : buf[k], turn ^ 1);
        }
    }
    return z;
}

// Every legal move for the side to move, best first by a quick count: steps gained by pawn moves, and for fences
// the other side's added steps minus 1.5 times our own.
function orderedMoves(state, killer = -1, preferred = null) {
    const side = state.toMove, other = side ^ 1;
    const mine = state.distanceMap(side), here = mine[state.pos[side]], theirs = state.dist(other);
    const buf = new Int16Array(8), count = state.pawnMoves(buf), scored = [];
    for (let i = 0; i < count; i++) scored.push([buf[i], 2 * (here - mine[buf[i]]) + 0.5]);
    if (state.wallsLeft[side] > 0) {
        state.markPaths();
        const d = [0, 0];
        for (let id = 0; id < state.fences.length; id++) {
            if (state.fences[id] || !state.fenceDistances(id, d)) continue;
            scored.push([state.H0 + id, 2 * (d[other] - theirs) - 3 * (d[side] - here)]);
        }
    }
    for (const entry of scored) {
        if (entry[0] === killer) entry[1] += 1000;
        const rank = preferred ? preferred.indexOf(entry[0]) : -1;
        if (rank >= 0) entry[1] += 2000 - rank;
    }
    return scored.sort((a, b) => b[1] - a[1]).map(entry => entry[0]);
}

class Prover {
    // ms: time cap for the whole call. rules: which stop rules may end a line. preferred: root moves to try first.
    // zones: skip the other side's fences that a null-move proof already answers (relevance zones, see rule D).
    constructor(state, {ms = 1000, rules = ALL_RULES, preferred = null, walkBudget = 2000, zones = true,
        now = () => performance.now()} = {}) {
        this.root = state.clone();
        this.now = now;
        this.deadline = now() + ms;
        this.rules = rules;
        this.preferred = preferred;
        this.nodes = 0;
        this.used = {A: 0, B: 0, C: 0, D: 0};
        this.walkBudget = walkBudget;
        this.zones = zones;
        this.nulls = 0;
        this.skipped = 0;
        this.killers = [];
        this.stack = [];
        this.pawnBufs = [];
        this.table = new Map();
        this.races = new Map();
        this.walks = new Map();
        this.fenceBits = slotBits(state.fences.length);
    }

    clock() {
        if (this.now() >= this.deadline) throw LIMIT;
    }

    // What w's move needs to stay legal and do the same thing: a step's edges, or for a fence its own slot and the
    // slots that cross or overlap it, and one way to the goal for each pawn once it is down (so it never walls anyone
    // in). c is the position after the move.
    moveZone(state, c, move) {
        const bits = this.fenceBits, side = state.toMove;
        if (move < state.H0) return stepZone(state.shape, state.pos[side], move, state.pos[side ^ 1], bits);
        const id = move - state.H0, {conflicts} = state.shape;
        let z = bits[id];
        for (let i = id * 3; i < id * 3 + 3; i++) if (conflicts[i] >= 0) z |= bits[conflicts[i]];
        return z | pathZone(c, 0, bits) | pathZone(c, 1, bits);
    }

    child(state, move, ply) {
        const c = this.stack[ply] ??= state.clone();
        c.copyFrom(state);
        c.play(move);
        return c;
    }

    race(state, mask) {
        let table = this.races.get(mask);
        if (!table) {
            table = raceTable(state, () => this.clock());
            if (this.races.size >= (state.shape.cells > 121 ? 8 : 64)) this.races.clear();
            this.races.set(mask, table);
        }
        return table;
    }

    // The stop rules. Returns a proof, false (w can't win here), or null (no rule applies).
    stop(state, w, mask, ply = 0) {
        const {pos, wallsLeft, toMove} = state, o = w ^ 1, attack = toMove === w;
        if (this.rules.A && wallsLeft[o] === 0) {
            const t = this.race(state, mask), i = t.at(pos[0], pos[1], toMove), v = t.val[i];
            if (v === (attack ? 1 : -1)) {
                this.used.A++;
                return {plies: t.dist[i], move: attack ? t.best(pos[0], pos[1], toMove) : -1, next: null, rule: "A",
                    zone: this.zones ? raceZone(t, state, w, this.fenceBits) : ALL_ZONE};
            }
            if (wallsLeft[w] === 0) return false;
        }
        if (this.rules.B) {
            const r = immuneRoute(state, w);
            if (r) {
                this.used.B++;
                let zone = 0n;
                for (let j = 0; j + 1 < r.route.length; j++) zone |= edgeZone(state.shape, r.route[j], r.route[j + 1], this.fenceBits);
                return {plies: r.plies, move: attack ? r.route[1] : -1, next: null, rule: "B", route: r.route, zone};
            }
        }
        if (this.rules.D && (wallsLeft[o] > 0 || (ply === 0 && wallsLeft[w] > 0))) {
            // Near the root a walk proof saves the most search, so it gets a bigger budget there, and at the root w may
            // also block (on the hard benchmark blocking deeper proved nothing more at 7x the time). Answers are kept, so
            // each deeper pass of the schedule doesn't redo them (the fences placed since the root confirm the key).
            const near = ply === 0, budget = ply <= 2 ? this.walkBudget * 20 : this.walkBudget;
            const key = `${state.hash}|${pos[0]}|${pos[1]}|${toMove}|${wallsLeft[0]}|${wallsLeft[1]}|${w}`;
            const kept = this.walks.get(key);
            let r = null;
            if (kept && kept.mask === mask && (kept.r || kept.budget >= budget)) r = kept.r;
            else {
                r = walkProof(state, w, budget, near);
                if (this.walks.size > 200000) this.walks.clear();
                this.walks.set(key, {mask, r, budget});
            }
            if (r) {
                this.used.D++;
                return {plies: r.plies, move: attack ? r.move : -1, next: null, rule: "D", zone: r.zone};
            }
        }
        if (this.rules.C && wallsLeft[0] > 0 && wallsLeft[1] > 0) {
            let free = 0;
            for (let id = 0; id < state.fences.length; id++) if (!state.fences[id]) free++;
            if (free <= Math.min(wallsLeft[0], wallsLeft[1]) + 12) {
                const r = Waiting.solveState(state);
                if (r) {
                    if (r.moverWins !== attack) return false;
                    if (!attack || r.wins.length) {
                        this.used.C++;
                        return {plies: Infinity, move: attack ? r.wins[0] : -1, next: null, rule: "C", zone: ALL_ZONE};
                    }
                }
            }
        }
        return null;
    }

    // A proof that w wins from state within `depth` plies of search (stop rules may end lines past it), or null.
    seek(state, w, depth, width, ply, mask) {
        if (state.winner !== -1) return state.winner === w ? FINISH : null;
        if ((++this.nodes & 63) === 0) this.clock();
        const side = state.toMove, attack = side === w;
        const pawns = this.pawnBufs[ply] ??= new Int16Array(8), count = state.pawnMoves(pawns);
        for (let i = 0; i < count; i++) {
            if (state.isGoal(side, pawns[i])) {
                return attack ? {plies: 1, move: pawns[i], next: FINISH,
                    zone: stepZone(state.shape, state.pos[side], pawns[i], state.pos[side ^ 1], this.fenceBits)} : null;
            }
        }
        const {pos, wallsLeft, extra} = state;
        // The engine's fence hash picks the entry; the exact set of fences placed since the root confirms it.
        const key = `${state.hash}|${pos[0]}|${pos[1]}|${side}|${wallsLeft[0]}|${wallsLeft[1]}|${extra[0]}|${extra[1]}|${w}`;
        const entry = this.table.get(key);
        if (entry && entry.mask === mask) {
            if (entry.proof) return entry.proof;
            if (entry.depth >= depth && entry.width >= width) return null;
        }
        let proof = null, settled = false;
        if (!extra[0] && !extra[1]) {
            const r = this.stop(state, w, mask, ply);
            if (r === false) settled = true;
            else if (r) proof = r;
        }
        if (!proof && !settled && depth > 1) {
            const moves = orderedMoves(state, this.killers[ply] ?? -1, ply === 0 && attack ? this.preferred : null);
            const tries = attack ? moves.slice(0, width) : moves, bits = this.fenceBits, H0 = state.H0;
            // The other side's turn: first the null move (it passes, w moves again), then only the fences inside that
            // proof's zone. Why a fence F outside it is answered by the null-move proof P: after F the position is the
            // one P starts from, plus F, with one fence fewer for the other side. By induction over P, w's moves stay
            // legal and do the same thing, because every edge they use is in the zone (a step's edges; both edges of
            // a jump, and a diagonal jump's closed edge stays closed; a fence's own slot, the slots crossing or
            // overlapping it, and a way out for each pawn once it is down). The other side's moves are a subset of
            // the moves P answers: more fences only close edges and take slots, and wherever the pawns touch, every
            // edge around both is in the zone, so jumps are the same. Fences it places later go to the proof P gave
            // for them, or to P's own null-move proofs by the same argument. The stop rules' zones: A the race
            // table's whole strategy (raceZone), B the route, D its own zone, C everything.
            let template = null, zone = 0n;
            if (!attack && this.zones && wallsLeft[side] > 0 && !extra[0] && !extra[1]) {
                const c = this.stack[ply + 1] ??= state.clone();
                c.copyFrom(state);
                c.turn++;
                template = this.seek(c, w, depth - 1, width, ply + 1, mask);
                if (template) {
                    this.nulls++;
                    zone = template.zone;
                    if (touching(state.shape, pos[0], pos[1])) {
                        zone |= cellZone(state.shape, pos[0], bits) | cellZone(state.shape, pos[1], bits);
                    }
                }
            }
            for (const move of tries) {
                if (template && move >= H0 && !(template.zone & bits[move - H0])) { this.skipped++; continue; }
                const c = this.child(state, move, ply + 1);
                const next = this.seek(c, w, depth - 1, width, ply + 1, move >= H0 ? mask | bits[move - H0] : mask);
                if (attack) {
                    if (!next) continue;
                    proof = {plies: next.plies + 1, move, next, zone: next.zone | this.moveZone(state, c, move)};
                    this.killers[ply] = move;
                    break;
                }
                if (!next) { proof = null; zone = 0n; this.killers[ply] = move; break; }
                zone |= next.zone;
                if (!proof || next.plies + 1 > proof.plies) proof = {plies: next.plies + 1, move, next};
            }
            if (!attack && proof) {
                // The proof's line is the longest explicit defence; plies also covers the fences the null move answers.
                proof.zone = zone | (touching(state.shape, pos[0], pos[1]) ?
                    cellZone(state.shape, pos[0], bits) | cellZone(state.shape, pos[1], bits) : 0n);
                if (template && template.plies + 1 > proof.plies) proof.plies = template.plies + 1;
                if (extra[0] || extra[1]) proof.zone = ALL_ZONE;
            }
            // A side with no legal move is stuck. The rules don't say who wins then, so it is never a proof.
            if (!tries.length) proof = null;
        }
        if (this.table.size > 300000) this.table.clear();
        this.table.set(key, {mask, proof, depth: settled ? Infinity : depth, width: settled ? Infinity : width});
        return proof;
    }

    // Iterative search for a proof that w wins from state, within maxDepth search plies.
    proveFrom(state, w, mask = 0n, ply = 0, maxDepth = 7) {
        const mover = state.toMove === w || state.extra[0] || state.extra[1];
        for (const [d, width] of SCHEDULE) {
            if (d > maxDepth) continue;
            const proof = this.seek(state, w, mover ? d : d + 1, width, ply, mask);
            if (proof) return proof;
        }
        return null;
    }

    // Who wins from the root, if it can be proven in time: {winner, plies, line, rules} or null.
    verdict(maxDepth = 7) {
        const s = this.root;
        if (s.winner !== -1) return {winner: s.winner, plies: 0, line: [], rules: []};
        try {
            for (const [d, width] of SCHEDULE) {
                if (d > maxDepth) continue;
                for (const w of [s.toMove, s.toMove ^ 1]) {
                    const proof = this.seek(s, w, w === s.toMove ? d : d + 1, width, 0, 0n);
                    if (proof) return {winner: w, ...describe(proof)};
                }
            }
        } catch (error) {
            if (error !== LIMIT) throw error;
        }
        return null;
    }

    // A puzzle: the side to move has exactly one winning move, and every other legal move is proven to lose.
    // Returns {move, plies, line, rules, losses: [{move, reply, plies, rule}]}, or null when that isn't proven in time.
    unique(maxDepth = 7) {
        const s = this.root, side = s.toMove;
        try {
            if (s.winner !== -1 || s.extra[0] || s.extra[1]) return null;
            const win = this.proveFrom(s, side, 0n, 0, maxDepth);
            if (!win || win.move < 0) return null;
            const moves = orderedMoves(s);
            if (moves.length < 2 || !moves.includes(win.move)) return null;
            const losses = [];
            for (const move of moves) {
                if (move === win.move) continue;
                const c = s.clone();
                c.play(move);
                if (c.winner === side) return null;
                const mask = move >= s.H0 ? this.fenceBits[move - s.H0] : 0n;
                // Prove it loses, and at each step also look for it winning too: a second winning move ends the
                // puzzle at once, instead of using up the time trying to prove a winning move loses.
                let loss = null;
                for (const [d, width] of SCHEDULE) {
                    if (d > maxDepth) continue;
                    loss = this.seek(c, side ^ 1, d, width, 1, mask);
                    if (loss) break;
                    if (this.seek(c, side, d + 1, width, 1, mask)) return null;
                }
                if (!loss) return null;
                losses.push({move, reply: loss.move, plies: loss.plies, rule: loss.rule ?? null});
            }
            return {move: win.move, ...describe(win), losses};
        } catch (error) {
            if (error !== LIMIT) throw error;
            return null;
        }
    }
}

// The main line (the winner's moves and the longest defence) up to where a stop rule ended it. Rules lists every
// stop rule on that line; route is rule B's walk when it ended the line.
function describe(proof) {
    const line = [], rules = [];
    let route = null;
    for (let step = proof; step && step.plies; step = step.next) {
        if (step.rule && !rules.includes(step.rule)) rules.push(step.rule);
        if (step.route) route = step.route;
        if (step.move < 0) break;
        line.push(step.move);
    }
    return {plies: proof.plies, line, rules, route};
}

// The whole game from the root to w's win, following a proof's line and then the stop rule that ended it: the race
// table for rule A (the loser holds out longest), the immune route for rule B (the loser makes its best-looking
// move), the walk race for rule D (the loser makes its best-looking move). Returns the moves, or null if the play-out doesn't end in w's win (it always should; this is a check).
function playOut(rootState, w, {line, route}, maxPlies = 600) {
    const s = rootState.clone(), out = [];
    const play = move => { s.play(move); out.push(move); };
    for (const move of line) {
        if (s.winner !== -1) return null;
        play(move);
    }
    let table = null, buf = new Int16Array(8);
    while (s.winner === -1 && out.length < maxPlies) {
        const attack = s.toMove === w;
        if (!table && !route && s.wallsLeft[w ^ 1] === 0) table = raceTable(s);
        if (table) {
            const {pos} = s, t = s.toMove;
            if (attack) {
                const move = table.best(pos[0], pos[1], t);
                if (move < 0) return null;
                play(move);
            } else {
                let best = -1, most = -1;
                const count = s.pawnMoves(buf);
                for (let k = 0; k < count; k++) {
                    const to = buf[k], j = t === 0 ? table.at(to, pos[1], 1) : table.at(pos[0], to, 0);
                    if (table.val[j] === 1 && table.dist[j] > most) { most = table.dist[j]; best = to; }
                }
                if (best < 0) return null;
                play(best);
            }
        } else if (route) {
            if (attack) {
                const at = route.indexOf(s.pos[w]);
                if (at < 0 || at + 1 >= route.length) return null;
                play(route[at + 1]);
            } else {
                const moves = orderedMoves(s);
                if (!moves.length) return null;
                play(moves[0]);
            }
        } else if (attack) {
            // Rule D: walk, re-proving the walk race each turn (the proof is a strategy, so it holds at every step).
            const r = walkProof(s, w, 200000);
            if (!r) return null;
            play(r.move);
        } else {
            const moves = orderedMoves(s);
            if (!moves.length) return null;
            play(moves[0]);
        }
    }
    return s.winner === w ? out : null;
}

// Wins counted in the winner's own moves, like "mate in 2": a win in 3 plies with the winner to move is 2 moves.
function movesToWin(plies, winnerToMove) {
    if (!Number.isFinite(plies)) return null;
    return winnerToMove ? Math.ceil(plies / 2) : Math.floor(plies / 2);
}

const api = {Prover, playOut, raceTable, immuneRoute, walkProof, orderedMoves, describe, movesToWin, SCHEDULE, ALL_RULES};
if (node) module.exports = api;
else root.QProver = api;
})(typeof self !== "undefined" ? self : globalThis);
