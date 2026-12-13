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
const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8;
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
const WALK_BUDGET = {budget: true}, WALL_TRIES = 3;

// Deterministic 32-bit Zobrist tables for zero-allocation TT hashing.
const Z_P0 = new Uint32Array(1024), Z_P1 = new Uint32Array(1024);
const Z_W0 = new Uint32Array(256), Z_W1 = new Uint32Array(256), Z_TURN = new Uint32Array(4);
{
    let x = 0x9e3779b9;
    const next = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x >>> 0; };
    for (let i = 0; i < 1024; i++) { Z_P0[i] = next(); Z_P1[i] = next(); }
    for (let i = 0; i < 256; i++) { Z_W0[i] = next(); Z_W1[i] = next(); }
    for (let i = 0; i < 4; i++) Z_TURN[i] = next();
}

function fenceHash(id) {
    return Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(id + 1, id + 27);
}

// Mix all 32 bits (fenceHash is always even because odd*odd ^ odd*odd is even).
function mix32(h) {
    return Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
}

// Precomputed per-shape geometry: BigInt slot bits, edge zones, cell zones, conflict zones, fence cell indices.
const SHAPE_DATA = new WeakMap();
function shapeData(shape) {
    let sd = SHAPE_DATA.get(shape);
    if (sd) return sd;
    const {rows, cols, cells, slots, open, anchors, conflicts, edgeFences, delta} = shape;
    const numFences = 2 * slots;
    const bits = new Array(numFences);
    for (let id = 0; id < numFences; id++) bits[id] = 1n << BigInt(id);
    const edgeZone = new Array(cells * 4).fill(0n);
    const cellZone = new Array(cells).fill(0n);
    for (let cell = 0; cell < cells; cell++) {
        let cz = 0n;
        const o = open[cell];
        for (let k = 0; k < 4; k++) {
            if (!(o & (1 << k))) continue;
            const n = cell + delta[k];
            const e = (cell < n ? cell : n) * 4 + (k & 2);
            let z = 0n;
            const f0 = edgeFences[e], f1 = edgeFences[e + 1];
            if (f0 >= 0) z |= bits[f0];
            if (f1 >= 0) z |= bits[f1];
            edgeZone[cell * 4 + k] = z;
            cz |= z;
        }
        cellZone[cell] = cz;
    }
    const conflictZone = new Array(numFences);
    const fenceA = new Int16Array(numFences), fenceB = new Int16Array(numFences);
    const fenceC = new Int16Array(numFences), fenceD = new Int16Array(numFences);
    const fenceFwd = new Uint8Array(numFences), fenceBack = new Uint8Array(numFences);
    for (let id = 0; id < numFences; id++) {
        let z = bits[id];
        const ci = id * 3;
        if (conflicts[ci] >= 0) z |= bits[conflicts[ci]];
        if (conflicts[ci + 1] >= 0) z |= bits[conflicts[ci + 1]];
        if (conflicts[ci + 2] >= 0) z |= bits[conflicts[ci + 2]];
        conflictZone[id] = z;
        const vertical = id >= slots, a = anchors[id];
        const along = vertical ? cols : 1, across = vertical ? 1 : cols;
        fenceA[id] = a;
        fenceB[id] = a + along;
        fenceC[id] = a + across;
        fenceD[id] = a + along + across;
        fenceFwd[id] = vertical ? RIGHT : DOWN;
        fenceBack[id] = vertical ? LEFT : UP;
    }
    sd = {rows, cols, cells, slots, numFences, bits, edgeZone, cellZone, conflictZone,
        conflicts, edgeFences, delta, fenceA, fenceB, fenceC, fenceD, fenceFwd, fenceBack};
    SHAPE_DATA.set(shape, sd);
    return sd;
}

function touching(cols, a, b) {
    const diff = a - b;
    return diff === cols || diff === -cols ||
        (diff === 1 && (a % cols) > 0) || (diff === -1 && (b % cols) > 0);
}

// Zone for a single step between adjacent squares a and b.
function adjZone(sd, a, b) {
    const diff = b - a, cols = sd.cols;
    const k = diff === -cols ? 0 : diff === cols ? 1 : diff === -1 ? 2 : 3;
    return sd.edgeZone[a * 4 + k];
}

// A pawn move from `from` to `to`: its edge, or both edges of a jump over the pawn on `other`. A diagonal jump also
// needs the straight edge behind the other pawn closed, and a closed edge stays closed.
function stepZone(sd, from, to, other) {
    const diff = to - from, cols = sd.cols;
    if (diff === -cols) return sd.edgeZone[from * 4];
    if (diff === cols) return sd.edgeZone[from * 4 + 1];
    if (diff === -1 && (from % cols) > 0) return sd.edgeZone[from * 4 + 2];
    if (diff === 1 && (to % cols) > 0) return sd.edgeZone[from * 4 + 3];
    return adjZone(sd, from, other) | adjZone(sd, other, to);
}

// Fast BFS from goal squares into `dist` (Int16Array of length cells).
function buildDist(open, goals, cols, dist, queue) {
    dist.fill(UNREACHED);
    let tail = 0;
    for (let i = 0; i < goals.length; i++) { const g = goals[i]; dist[g] = 0; queue[tail++] = g; }
    for (let head = 0; head < tail; head++) {
        const cell = queue[head], next = dist[cell] + 1, bits = open[cell];
        if ((bits & UP) && dist[cell - cols] === UNREACHED) { dist[cell - cols] = next; queue[tail++] = cell - cols; }
        if ((bits & DOWN) && dist[cell + cols] === UNREACHED) { dist[cell + cols] = next; queue[tail++] = cell + cols; }
        if ((bits & LEFT) && dist[cell - 1] === UNREACHED) { dist[cell - 1] = next; queue[tail++] = cell - 1; }
        if ((bits & RIGHT) && dist[cell + 1] === UNREACHED) { dist[cell + 1] = next; queue[tail++] = cell + 1; }
    }
    return dist;
}

// One shortest way to the goal for pawn p: while its edges stay open, p is not walled in.
function pathZone(open, pos, map, sd) {
    const {delta, edgeZone} = sd;
    let cell = pos, z = 0n;
    while (map[cell] > 0 && map[cell] < UNREACHED) {
        const bits = open[cell], want = map[cell] - 1;
        let next = -1, dir = 0;
        if ((bits & UP) && map[cell + delta[0]] === want) { next = cell + delta[0]; dir = 0; }
        else if ((bits & DOWN) && map[cell + delta[1]] === want) { next = cell + delta[1]; dir = 1; }
        else if ((bits & LEFT) && map[cell + delta[2]] === want) { next = cell + delta[2]; dir = 2; }
        else if ((bits & RIGHT) && map[cell + delta[3]] === want) { next = cell + delta[3]; dir = 3; }
        if (next < 0) return ALL_ZONE;
        z |= edgeZone[cell * 4 + dir];
        cell = next;
    }
    return z;
}

// Scratch buffers for retrograde raceTable construction (grown on demand).
let rtBuf = null;
function getRaceBuf(n) {
    if (!rtBuf || rtBuf.n < n) {
        rtBuf = {
            n,
            deg: new Uint8Array(n),
            inDeg: new Int32Array(n),
            pStart: new Int32Array(n + 1),
            cursor: new Int32Array(n),
            parents: new Int32Array(n * 4),
            edgeFrom: new Int32Array(n * 4),
            edgeTo: new Int32Array(n * 4),
            qA: new Int32Array(n),
            qB: new Int32Array(n),
        };
    }
    return rtBuf;
}

// Pawn moves from (p0, p1, t) directly on an `open` edge array (no State mutation).
function pawnMovesRaw(open, delta, p0, p1, t, out) {
    const cell = t === 0 ? p0 : p1, other = t === 0 ? p1 : p0, bits = open[cell];
    let count = 0;
    for (let d = 0; d < 4; d++) {
        const bit = 1 << d;
        if (!(bits & bit)) continue;
        const next = cell + delta[d];
        if (next !== other) out[count++] = next;
        else if (open[other] & bit) out[count++] = other + delta[d];
        else {
            const across = d < 2 ? 2 : 0;
            if (open[other] & (1 << across)) out[count++] = other + delta[across];
            if (open[other] & (2 << across)) out[count++] = other + delta[across + 1];
        }
    }
    return count;
}

// Pawn-only race on the current board: for every (pawn 0, pawn 1, side to move), 1 = the mover wins, -1 = it loses,
// 0 = nobody can force it, and the number of plies with best play (the winner hurries, the loser holds out).
// Retrograde BFS backward one ply at a time, so every edge is visited once and the counts are exact.
function raceTable(state, clock = () => {}) {
    const {shape: {cells, delta}, rules: {wins}} = state;
    const open = state.open.slice();
    const n = cells * cells * 2;
    const val = new Int8Array(n), dist = new Uint16Array(n);
    const rb = getRaceBuf(n);
    const {deg, inDeg, pStart, cursor, qA, qB} = rb;
    deg.fill(0, 0, n);
    inDeg.fill(0, 0, n);
    let edgeFrom = rb.edgeFrom, edgeTo = rb.edgeTo, eLen = 0, qLen = 0;
    const buf = new Int16Array(8);
    for (let p0 = 0; p0 < cells; p0++) {
        clock();
        const g0 = (wins[p0] & 1) !== 0;
        for (let p1 = 0; p1 < cells; p1++) {
            if (p0 === p1 || g0 || (wins[p1] & 2) !== 0) {
                const base = (p0 * cells + p1) * 2;
                val[base] = 2; val[base + 1] = 2;
                continue;
            }
            for (let t = 0; t < 2; t++) {
                const i = (p0 * cells + p1) * 2 + t;
                const count = pawnMovesRaw(open, delta, p0, p1, t, buf);
                const gBit = 1 << t;
                let winNow = false;
                for (let k = 0; k < count; k++) {
                    if (wins[buf[k]] & gBit) { winNow = true; break; }
                }
                if (winNow) {
                    val[i] = 1; dist[i] = 1; qA[qLen++] = i;
                    continue;
                }
                deg[i] = count;
                if (eLen + count > edgeFrom.length) {
                    const cap = Math.max(edgeFrom.length * 2, eLen + count);
                    const nf = new Int32Array(cap), nt = new Int32Array(cap);
                    nf.set(edgeFrom.subarray(0, eLen)); nt.set(edgeTo.subarray(0, eLen));
                    edgeFrom = rb.edgeFrom = nf; edgeTo = rb.edgeTo = nt;
                }
                for (let k = 0; k < count; k++) {
                    const to = buf[k];
                    const j = t === 0 ? (to * cells + p1) * 2 + 1 : (p0 * cells + to) * 2;
                    edgeFrom[eLen] = i;
                    edgeTo[eLen++] = j;
                    inDeg[j]++;
                }
            }
        }
    }
    let total = 0;
    for (let i = 0; i < n; i++) { pStart[i] = cursor[i] = total; total += inDeg[i]; }
    pStart[n] = total;
    if (rb.parents.length < total) rb.parents = new Int32Array(total);
    const parents = rb.parents;
    for (let e = 0; e < eLen; e++) {
        const j = edgeTo[e];
        parents[cursor[j]++] = edgeFrom[e];
    }
    let cur = qA, nxt = qB, curLen = qLen;
    for (let ply = 2; curLen > 0; ply++) {
        clock();
        let nxtLen = 0;
        if ((ply & 1) === 0) {
            for (let idx = 0; idx < curLen; idx++) {
                const u = cur[idx];
                for (let k = pStart[u], end = pStart[u + 1]; k < end; k++) {
                    const p = parents[k];
                    if (val[p] !== 0) continue;
                    if (--deg[p] === 0) { val[p] = -1; dist[p] = ply; nxt[nxtLen++] = p; }
                }
            }
        } else {
            for (let idx = 0; idx < curLen; idx++) {
                const u = cur[idx];
                for (let k = pStart[u], end = pStart[u + 1]; k < end; k++) {
                    const p = parents[k];
                    if (val[p] !== 0) continue;
                    val[p] = 1; dist[p] = ply; nxt[nxtLen++] = p;
                }
            }
        }
        const tmp = cur; cur = nxt; nxt = tmp;
        curLen = nxtLen;
    }
    const at = (p0, p1, t) => (p0 * cells + p1) * 2 + t;
    const bestBuf = new Int16Array(8);
    // The move that keeps the count: a goal step, or a step into a loss one ply shorter.
    const best = (p0, p1, t) => {
        const i = (p0 * cells + p1) * 2 + t;
        const count = pawnMovesRaw(open, delta, p0, p1, t, bestBuf);
        const gBit = 1 << t;
        for (let k = 0; k < count; k++) {
            const to = bestBuf[k];
            if (wins[to] & gBit) return to;
            const j = t === 0 ? (to * cells + p1) * 2 + 1 : (p0 * cells + to) * 2;
            if (val[i] === 1 && val[j] === -1 && dist[j] === dist[i] - 1) return to;
        }
        return -1;
    };
    return {val, dist, at, best};
}

// Reusable scratch buffers for stepsFrom / immuneRoute / raceZone.
let immScratch = null;
function getImmScratch(cells, numFences) {
    if (!immScratch || immScratch.cells < cells || immScratch.numFences < numFences) {
        immScratch = {
            cells, numFences,
            approach: new Int16Array(cells),
            queue: new Int16Array(cells),
            cut: new Int16Array(cells),
            route: new Int16Array(cells + 1),
            seenStamp: new Int32Array(numFences),
            lastUpTo: new Int16Array(numFences),
            lastIds: new Int16Array(numFences),
            stamp: 0,
        };
    }
    return immScratch;
}

// BFS steps from one square over open edges (no jumps, no goals) into `d` and `queue`.
function stepsFromInto(open, delta, cells, from, d, queue) {
    d.fill(UNREACHED, 0, cells);
    d[from] = 0;
    queue[0] = from;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
        const cell = queue[head], nextD = d[cell] + 1, bits = open[cell];
        if ((bits & UP) && d[cell + delta[0]] === UNREACHED) { d[cell + delta[0]] = nextD; queue[tail++] = cell + delta[0]; }
        if ((bits & DOWN) && d[cell + delta[1]] === UNREACHED) { d[cell + delta[1]] = nextD; queue[tail++] = cell + delta[1]; }
        if ((bits & LEFT) && d[cell + delta[2]] === UNREACHED) { d[cell + delta[2]] = nextD; queue[tail++] = cell + delta[2]; }
        if ((bits & RIGHT) && d[cell + delta[3]] === UNREACHED) { d[cell + delta[3]] = nextD; queue[tail++] = cell + delta[3]; }
    }
    return tail;
}

// Rule B. Returns {plies, route} when side w has an immune route and is ahead in the count, else null.
// (i) Every free fence slot that blocks an edge of the route, placed now, would leave every route square up to the
//     last edge it blocks with no way to the goal. Fences only close edges, so it stays illegal while it matters.
// (ii) The other pawn can't reach the route square the pawn stands on, or a square next to it, in time. So there is
//      never contact: no jumps for either side and no blocked step.
// Then w needs exactly the route's length, the other side at least its current distance, and ties go to the mover.
function immuneRoute(state, w, mapW = null, distO = -1, approachMap = null) {
    const o = w ^ 1, {open, pos, fences, shape: {cells, cols, delta, edgeFences}} = state;
    const map = mapW || state.distanceMap(w), length = map[pos[w]];
    const theirs = distO >= 0 ? distO : state.dist(o);
    if (!length || length >= UNREACHED || theirs >= UNREACHED) return null;
    const first = state.toMove === w;
    if (first ? length > theirs : length > theirs - 1) return null;
    // While w stands on route square j, the other side has made at most j (w moves first) or j + 1 moves.
    const lag = first ? 0 : 1;
    const sc = getImmScratch(cells, fences.length);
    const {queue, cut, route, seenStamp, lastUpTo, lastIds} = sc;
    if (++sc.stamp === 0x7fffffff) { seenStamp.fill(0); sc.stamp = 1; }
    const stamp = sc.stamp;
    let lastCount = 0;
    route[0] = pos[w];
    // Trace the route and reject on any free fence with a local detour BEFORE paying for the approach BFS.
    for (let j = 0; j < length; j++) {
        const cell = route[j], bits = open[cell], want = map[cell] - 1;
        let next = -1, dir = 0;
        if ((bits & UP) && map[cell + delta[0]] === want) { next = cell + delta[0]; dir = 0; }
        else if ((bits & DOWN) && map[cell + delta[1]] === want) { next = cell + delta[1]; dir = 1; }
        else if ((bits & LEFT) && map[cell + delta[2]] === want) { next = cell + delta[2]; dir = 2; }
        else if ((bits & RIGHT) && map[cell + delta[3]] === want) { next = cell + delta[3]; dir = 3; }
        if (next < 0) return null;
        const edge = (cell < next ? cell : next) * 4 + (dir & 2);
        const f0 = edgeFences[edge], f1 = edgeFences[edge + 1];
        if (f0 >= 0 && !fences[f0]) {
            // A fence with a local detour cannot disconnect any square from w's goal, so cut[route[0]] < UNREACHED.
            if (state.hasLocalDetour(f0)) return null;
            if (seenStamp[f0] !== stamp) { seenStamp[f0] = stamp; lastIds[lastCount++] = f0; }
            lastUpTo[f0] = j;
        }
        if (f1 >= 0 && !fences[f1]) {
            if (state.hasLocalDetour(f1)) return null;
            if (seenStamp[f1] !== stamp) { seenStamp[f1] = stamp; lastIds[lastCount++] = f1; }
            lastUpTo[f1] = j;
        }
        route[j + 1] = next;
    }
    const approach = approachMap || (stepsFromInto(open, delta, cells, pos[o], sc.approach, queue), sc.approach);
    for (let j = 0; j < length; j++) {
        const cell = route[j], lim = j + lag;
        if (approach[cell] <= lim) return null;
        const bits = open[cell];
        if ((bits & UP) && approach[cell + delta[0]] <= lim) return null;
        if ((bits & DOWN) && approach[cell + delta[1]] <= lim) return null;
        if ((bits & LEFT) && approach[cell + delta[2]] <= lim) return null;
        if ((bits & RIGHT) && approach[cell + delta[3]] <= lim) return null;
    }
    const goalsW = state.rules.goals[w];
    for (let li = 0; li < lastCount; li++) {
        const id = lastIds[li], upTo = lastUpTo[id];
        const before = state.closeFence(id);
        buildDist(open, goalsW, cols, cut, queue);
        state.restoreFence(id, before);
        for (let j = 0; j <= upTo; j++) if (cut[route[j]] !== UNREACHED) return null;
    }
    return {plies: first ? 2 * length - 1 : 2 * length, route: Array.from(route.subarray(0, length + 1))};
}

// Reusable zero-allocation Rule D solver per board shape: stamp-cleared board & memo tables, in-place fence undo stack,
// and optional sharing of Prover's DistTable / ApproachTable.
class WalkSolver {
    constructor(shape) {
        this.shape = shape;
        this.sd = shapeData(shape);
        const cells = shape.cells;
        this.cells = cells;
        this.cols = shape.cols;
        this.busy = false;
        this.approachBuf = new Int16Array(cells);
        this.near = new Int16Array(cells);
        this.reachEnd = new Int16Array(cells + 2);
        this.bfsQ = new Int16Array(cells);
        this.distPool = [];
        this.poolIdx = 0;
        this.undoIds = new Int16Array(256);
        this.undoVals = new Int32Array(256);
        this.undoTop = 0;
        // Stamp-cleared open-addressed board table (walkMask -> boardId).
        this.stamp = 0;
        this.bSize = 4096;
        this.bMaskBits = this.bSize - 1;
        this.bStamps = new Int32Array(this.bSize);
        this.bWalkMasks = new Array(this.bSize);
        this.bHashes = new Uint32Array(this.bSize);
        this.bIds = new Int32Array(this.bSize);
        this.boardDW = new Array(this.bSize);
        this.boardDO = new Array(this.bSize);
        this.boardPairs = new Array(this.bSize);
        this.boardCount = 0;
        // Stamp-cleared open-addressed memo table.
        this.mSize = 8192;
        this.mMaskBits = this.mSize - 1;
        this.mStamps = new Int32Array(this.mSize);
        this.mK1 = new Int32Array(this.mSize);
        this.mK2 = new Int32Array(this.mSize);
        this.mRes = new Array(this.mSize);
        this.mCount = 0;
        this.mFallback = null;
        // Per-run fields.
        this.open = null;
        this.fences = null;
        this.approach = null;
        this.nearCount = 0;
        this.maxD = 0;
        this.w = 0;
        this.o = 1;
        this.wBit = 1;
        this.H0 = 0;
        this.goalsW = null;
        this.goalsO = null;
        this.wins = null;
        this.budget = 0;
        this.nodes = 0;
        this.lastRefuter = -1;
        this.distTable = null;
        this.baseMask = 0n;
    }

    tick() {
        if (++this.nodes > this.budget) throw WALK_BUDGET;
    }

    growBoards() {
        const oldSize = this.bSize, stamp = this.stamp;
        const oSt = this.bStamps, oM = this.bWalkMasks, oH = this.bHashes, oId = this.bIds;
        const newSize = oldSize << 1;
        this.bSize = newSize;
        this.bMaskBits = newSize - 1;
        this.bStamps = new Int32Array(newSize);
        this.bWalkMasks = new Array(newSize);
        this.bHashes = new Uint32Array(newSize);
        this.bIds = new Int32Array(newSize);
        const nDW = new Array(newSize), nDO = new Array(newSize), nP = new Array(newSize);
        for (let i = 0; i < this.boardCount; i++) {
            nDW[i] = this.boardDW[i]; nDO[i] = this.boardDO[i]; nP[i] = this.boardPairs[i];
        }
        this.boardDW = nDW; this.boardDO = nDO; this.boardPairs = nP;
        const maskBits = this.bMaskBits;
        for (let i = 0; i < oldSize; i++) {
            if (oSt[i] !== stamp) continue;
            const h = oH[i];
            let idx = h & maskBits;
            while (this.bStamps[idx] === stamp) idx = (idx + 1) & maskBits;
            this.bStamps[idx] = stamp;
            this.bWalkMasks[idx] = oM[i];
            this.bHashes[idx] = h;
            this.bIds[idx] = oId[i];
        }
    }

    growMemo() {
        const oldSize = this.mSize, stamp = this.stamp;
        const oSt = this.mStamps, oK1 = this.mK1, oK2 = this.mK2, oR = this.mRes;
        const newSize = oldSize << 1;
        this.mSize = newSize;
        this.mMaskBits = newSize - 1;
        this.mStamps = new Int32Array(newSize);
        this.mK1 = new Int32Array(newSize);
        this.mK2 = new Int32Array(newSize);
        this.mRes = new Array(newSize);
        const maskBits = this.mMaskBits;
        for (let i = 0; i < oldSize; i++) {
            if (oSt[i] !== stamp) continue;
            const k1 = oK1[i], k2 = oK2[i];
            let idx = (Math.imul(k1, 0x9e3779b1) ^ Math.imul(k2, 0x85ebca6b)) & maskBits;
            while (this.mStamps[idx] === stamp) idx = (idx + 1) & maskBits;
            this.mStamps[idx] = stamp;
            this.mK1[idx] = k1;
            this.mK2[idx] = k2;
            this.mRes[idx] = oR[i];
        }
    }

    getBoard(walkMask, walkHash) {
        const stamp = this.stamp, maskBits = this.bMaskBits;
        const mh = mix32(walkHash);
        let idx = mh & maskBits;
        while (this.bStamps[idx] === stamp) {
            if (this.bWalkMasks[idx] === walkMask) return this.bIds[idx];
            idx = (idx + 1) & maskBits;
        }
        if (this.boardCount >= ((this.bSize * 3) >> 2)) {
            this.growBoards();
            idx = mh & this.bMaskBits;
            while (this.bStamps[idx] === stamp) idx = (idx + 1) & this.bMaskBits;
        }
        const id = this.boardCount++;
        this.bStamps[idx] = stamp;
        this.bWalkMasks[idx] = walkMask;
        this.bHashes[idx] = mh;
        this.bIds[idx] = id;
        if (this.distTable) {
            const pair = this.distTable.getPair(walkHash, this.baseMask | walkMask);
            this.boardPairs[id] = pair;
            this.boardDW[id] = this.w === 0 ? pair.m0 : pair.m1;
            this.boardDO[id] = this.o === 0 ? pair.m0 : pair.m1;
        } else {
            this.boardPairs[id] = null;
            this.boardDW[id] = null;
            this.boardDO[id] = null;
        }
        return id;
    }

    getDW(boardId) {
        let d = this.boardDW[boardId];
        if (d) return d;
        this.tick();
        const pair = this.boardPairs[boardId];
        if (pair) {
            d = buildDist(this.open, this.goalsW, this.cols, new Int16Array(this.cells), this.bfsQ);
            if (this.w === 0) pair.m0 = d; else pair.m1 = d;
        } else {
            let arr = this.distPool[this.poolIdx];
            if (!arr) arr = this.distPool[this.poolIdx] = new Int16Array(this.cells);
            this.poolIdx++;
            d = buildDist(this.open, this.goalsW, this.cols, arr, this.bfsQ);
        }
        this.boardDW[boardId] = d;
        return d;
    }

    getDO(boardId) {
        let d = this.boardDO[boardId];
        if (d) return d;
        this.tick();
        const pair = this.boardPairs[boardId];
        if (pair) {
            d = buildDist(this.open, this.goalsO, this.cols, new Int16Array(this.cells), this.bfsQ);
            if (this.o === 0) pair.m0 = d; else pair.m1 = d;
        } else {
            let arr = this.distPool[this.poolIdx];
            if (!arr) arr = this.distPool[this.poolIdx] = new Int16Array(this.cells);
            this.poolIdx++;
            d = buildDist(this.open, this.goalsO, this.cols, arr, this.bfsQ);
        }
        this.boardDO[boardId] = d;
        return d;
    }

    memoFind(boardId, q, m, c, ko, kw, isW) {
        if (boardId >= 65536 || q >= 1024 || m >= 128 || c >= 128 || ko >= 128 || kw >= 128) {
            if (!this.mFallback) return undefined;
            const k = `${boardId}|${q}|${m}|${c}|${ko}|${kw}|${isW}`;
            return this.mFallback.has(k) ? this.mFallback.get(k) : undefined;
        }
        const k1 = boardId | (q << 16) | (isW << 26);
        const k2 = m | (c << 7) | (ko << 14) | (kw << 21);
        const stamp = this.stamp, maskBits = this.mMaskBits;
        let idx = (Math.imul(k1, 0x9e3779b1) ^ Math.imul(k2, 0x85ebca6b)) & maskBits;
        while (this.mStamps[idx] === stamp) {
            if (this.mK1[idx] === k1 && this.mK2[idx] === k2) return this.mRes[idx];
            idx = (idx + 1) & maskBits;
        }
        return undefined;
    }

    memoStore(boardId, q, m, c, ko, kw, isW, val) {
        if (boardId >= 65536 || q >= 1024 || m >= 128 || c >= 128 || ko >= 128 || kw >= 128) {
            (this.mFallback ??= new Map()).set(`${boardId}|${q}|${m}|${c}|${ko}|${kw}|${isW}`, val);
            return;
        }
        if (this.mCount >= ((this.mSize * 3) >> 2)) this.growMemo();
        const k1 = boardId | (q << 16) | (isW << 26);
        const k2 = m | (c << 7) | (ko << 14) | (kw << 21);
        const stamp = this.stamp, maskBits = this.mMaskBits;
        let idx = (Math.imul(k1, 0x9e3779b1) ^ Math.imul(k2, 0x85ebca6b)) & maskBits;
        while (this.mStamps[idx] === stamp) {
            if (this.mK1[idx] === k1 && this.mK2[idx] === k2) { this.mRes[idx] = val; return; }
            idx = (idx + 1) & maskBits;
        }
        this.mStamps[idx] = stamp;
        this.mK1[idx] = k1;
        this.mK2[idx] = k2;
        this.mRes[idx] = val;
        this.mCount++;
    }

    place(id) {
        const {open, fences, sd} = this;
        const {fenceA, fenceB, fenceC, fenceD, fenceFwd, fenceBack, conflicts} = sd;
        const a = fenceA[id], b = fenceB[id], c = fenceC[id], d = fenceD[id];
        const fwd = fenceFwd[id], back = fenceBack[id];
        const before = open[a] | (open[b] << 4) | (open[c] << 8) | (open[d] << 12);
        open[a] &= ~fwd; open[b] &= ~fwd; open[c] &= ~back; open[d] &= ~back;
        fences[id] = 2;
        const ci = id * 3, c0 = conflicts[ci], c1 = conflicts[ci + 1], c2 = conflicts[ci + 2];
        let s0 = 0, s1 = 0, s2 = 0;
        if (c0 >= 0) { s0 = fences[c0]; if (!s0) fences[c0] = 1; }
        if (c1 >= 0) { s1 = fences[c1]; if (!s1) fences[c1] = 1; }
        if (c2 >= 0) { s2 = fences[c2]; if (!s2) fences[c2] = 1; }
        const top = this.undoTop++;
        if (top >= this.undoIds.length) {
            const ni = new Int16Array(top * 2), nv = new Int32Array(top * 2);
            ni.set(this.undoIds); nv.set(this.undoVals);
            this.undoIds = ni; this.undoVals = nv;
        }
        this.undoIds[top] = id;
        this.undoVals[top] = before | (s0 << 16) | (s1 << 18) | (s2 << 20);
    }

    unplace() {
        const top = --this.undoTop;
        const id = this.undoIds[top], undo = this.undoVals[top];
        const {open, fences, sd} = this;
        const {fenceA, fenceB, fenceC, fenceD, conflicts} = sd;
        open[fenceA[id]] = undo & 15;
        open[fenceB[id]] = (undo >> 4) & 15;
        open[fenceC[id]] = (undo >> 8) & 15;
        open[fenceD[id]] = (undo >> 12) & 15;
        fences[id] = 0;
        const ci = id * 3, c0 = conflicts[ci], c1 = conflicts[ci + 1], c2 = conflicts[ci + 2];
        if (c0 >= 0) fences[c0] = (undo >> 16) & 3;
        if (c1 >= 0) fences[c1] = (undo >> 18) & 3;
        if (c2 >= 0) fences[c2] = (undo >> 20) & 3;
    }

    wayZone(d, from) {
        const {open, sd: {delta, edgeZone}} = this;
        let z = 0n;
        for (let cell = from; d[cell] > 0;) {
            const bitsO = open[cell], want = d[cell] - 1;
            let k = 0;
            if ((bitsO & UP) && d[cell + delta[0]] === want) k = 0;
            else if ((bitsO & DOWN) && d[cell + delta[1]] === want) k = 1;
            else if ((bitsO & LEFT) && d[cell + delta[2]] === want) k = 2;
            else k = 3;
            z |= edgeZone[cell * 4 + k];
            cell += delta[k];
        }
        return z;
    }

    // w to move from q: the other pawn has made m moves and needs at least c more; ko and kw fences left.
    step(q, m, c, ko, kw, boardId, walkMask, walkHash) {
        const d = this.boardDW[boardId];
        if (!kw && d[q] > c) return null;
        const cached = this.memoFind(boardId, q, m, c, ko, kw, 1);
        if (cached !== undefined) return cached;
        this.tick();
        const {open, approach, wins, wBit, sd: {delta, edgeZone}} = this;
        let result = null;
        // Sort up to 4 open neighbors by distance to w's goal without array allocation.
        const bitsO = open[q];
        let d0 = -1, d1 = -1, d2 = -1, d3 = -1;
        let v0 = 0, v1 = 0, v2 = 0, v3 = 0, cnt = 0;
        for (let k = 0; k < 4; k++) {
            if (!(bitsO & (1 << k))) continue;
            const val = d[q + delta[k]];
            if (cnt === 0) { d0 = k; v0 = val; }
            else if (cnt === 1) {
                if (val < v0) { d1 = d0; v1 = v0; d0 = k; v0 = val; } else { d1 = k; v1 = val; }
            } else if (cnt === 2) {
                if (val < v0) { d2 = d1; v2 = v1; d1 = d0; v1 = v0; d0 = k; v0 = val; }
                else if (val < v1) { d2 = d1; v2 = v1; d1 = k; v1 = val; }
                else { d2 = k; v2 = val; }
            } else {
                if (val < v0) { d3 = d2; v3 = v2; d2 = d1; v2 = v1; d1 = d0; v1 = v0; d0 = k; v0 = val; }
                else if (val < v1) { d3 = d2; v3 = v2; d2 = d1; v2 = v1; d1 = k; v1 = val; }
                else if (val < v2) { d3 = d2; v3 = v2; d2 = k; v2 = val; }
                else { d3 = k; v3 = val; }
            }
            cnt++;
        }
        for (let idx = 0; idx < cnt; idx++) {
            const dir = idx === 0 ? d0 : idx === 1 ? d1 : idx === 2 ? d2 : d3;
            const n = q + delta[dir];
            if (wins[n] & wBit) { result = {plies: 1, zone: edgeZone[q * 4 + dir], move: n, dir}; break; }
            if (d[n] > c - 1 || c <= 1 || approach[n] - m < 3) continue;
            const r = this.reply(n, m, c, ko, kw, boardId, walkMask, walkHash);
            if (r) { result = {plies: r.plies + 1, zone: r.zone | edgeZone[q * 4 + dir], move: n, dir}; break; }
        }
        if (!result && kw > 0) result = this.block(q, m, c, ko, kw, boardId, walkMask, walkHash);
        this.memoStore(boardId, q, m, c, ko, kw, 1, result);
        return result;
    }

    // w places a fence: the few that raise c the most, by at least 2.
    // Exact witness-path filter: to achieve raised >= max(c + 2, dwCur[q] + 1), a fence must cut at least one
    // edge on a shortest path from every square u in R(m) that currently has dO[u] < need.
    block(q, m, c, ko, kw, boardId, walkMask, walkHash) {
        const {near, reachEnd, fences, sd: {bits, conflictZone, numFences}} = this;
        const reach = m <= this.maxD ? reachEnd[m] : this.nearCount;
        const dwCur = this.boardDW[boardId], dOCur = this.getDO(boardId);
        const need = Math.max(c + 2, dwCur[q] + 1);
        let candZone = -1n;
        for (let i = 0; i < reach; i++) {
            const u = near[i];
            if (dOCur[u] >= UNREACHED) return null;
            if (dOCur[u] < need) {
                const wz = this.wayZone(dOCur, u);
                candZone = candZone === -1n ? wz : (candZone & wz);
                if (candZone === 0n) return null;
            }
        }
        const tries = [];
        const testFence = id => {
            if (fences[id]) return;
            this.place(id);
            const nextMask = walkMask | bits[id], nextHash = (walkHash ^ fenceHash(id)) >>> 0;
            const nextId = this.getBoard(nextMask, nextHash);
            const dO = this.getDO(nextId);
            let low = UNREACHED, out = true;
            for (let i = 0; i < reach; i++) {
                const v = dO[near[i]];
                if (v >= UNREACHED) { out = false; break; }
                if (v < low) low = v;
            }
            if (!out || low < need) { this.unplace(); return; }
            const dw = this.getDW(nextId);
            this.unplace();
            if (dw[q] < UNREACHED && dw[q] <= low - 1) {
                tries.push([id, low, low - c - (dw[q] - dwCur[q])]);
            }
        };
        if (candZone === -1n) {
            for (let id = 0; id < numFences; id++) testFence(id);
        } else {
            for (let z = candZone, base = 0; z > 0n; z >>= 32n, base += 32) {
                let chunk = Number(z & 0xffffffffn) | 0;
                while (chunk !== 0) {
                    const lsb = chunk & -chunk;
                    testFence(base + 31 - Math.clz32(lsb));
                    chunk ^= lsb;
                }
            }
        }
        if (!tries.length) return null;
        tries.sort((x, y) => y[2] - x[2]);
        const lim = tries.length < WALL_TRIES ? tries.length : WALL_TRIES;
        for (let t = 0; t < lim; t++) {
            const id = tries[t][0], raised = tries[t][1];
            this.place(id);
            const nextMask = walkMask | bits[id], nextHash = (walkHash ^ fenceHash(id)) >>> 0;
            const nextId = this.getBoard(nextMask, nextHash);
            const r = this.reply(q, m, raised, ko, kw - 1, nextId, nextMask, nextHash);
            let zone = 0n;
            if (r) {
                zone = r.zone | conflictZone[id] | this.wayZone(this.boardDW[nextId], q);
                const dO = this.boardDO[nextId];
                for (let i = 0; i < reach; i++) zone |= this.wayZone(dO, near[i]);
            }
            this.unplace();
            if (r) return {plies: r.plies + 1, zone, move: this.H0 + id, dir: -1};
        }
        return null;
    }

    // Test one defender fence slot `id` inside `reply`. Returns proof, true (skip/illegal), or null (refuted).
    tryReplySlot(id, q, m, c, ko, kw, walkMask, walkHash) {
        if (this.fences[id]) return true;
        this.place(id);
        const nextMask = walkMask | this.sd.bits[id], nextHash = (walkHash ^ fenceHash(id)) >>> 0;
        const nextId = this.getBoard(nextMask, nextHash);
        const d = this.getDW(nextId);
        let r;
        if (d[q] >= UNREACHED) r = true;
        else if (!kw && d[q] > c) r = null;
        else r = this.step(q, m, c, ko - 1, kw, nextId, nextMask, nextHash);
        this.unplace();
        return r;
    }

    // The other side to move, w on q.
    reply(q, m, c, ko, kw, boardId, walkMask, walkHash) {
        if (c <= 1 || this.approach[q] - (m + 1) < 2) return null;
        if (!kw && this.boardDW[boardId][q] > c - 1) return null;
        const cached = this.memoFind(boardId, q, m, c, ko, kw, 0);
        if (cached !== undefined) return cached;
        this.tick();
        const pass = this.step(q, m + 1, c - 1, ko, kw, boardId, walkMask, walkHash);
        if (!pass) { this.memoStore(boardId, q, m, c, ko, kw, 0, null); return null; }
        let plies = pass.plies + 1, zone = pass.zone, failed = false;
        if (ko > 0 && pass.zone > 0n) {
            const {bits, edgeFences} = this.sd;
            let p0 = -1, p1 = -1, p2 = -1;
            // Fail-fast order: try the last refuting fence, then the 1-2 slots blocking w's next step in `pass`.
            if (this.lastRefuter >= 0 && (pass.zone & bits[this.lastRefuter]) !== 0n) {
                p0 = this.lastRefuter;
                const r = this.tryReplySlot(p0, q, m, c, ko, kw, walkMask, walkHash);
                if (!r) { this.lastRefuter = p0; failed = true; }
                else if (r !== true) { if (r.plies + 1 > plies) plies = r.plies + 1; zone |= r.zone; }
            }
            if (!failed && pass.dir >= 0) {
                const n = pass.move, e = (q < n ? q : n) * 4 + (pass.dir & 2);
                const f0 = edgeFences[e], f1 = edgeFences[e + 1];
                if (f0 >= 0 && f0 !== p0) {
                    p1 = f0;
                    const r = this.tryReplySlot(f0, q, m, c, ko, kw, walkMask, walkHash);
                    if (!r) { this.lastRefuter = f0; failed = true; }
                    else if (r !== true) { if (r.plies + 1 > plies) plies = r.plies + 1; zone |= r.zone; }
                }
                if (!failed && f1 >= 0 && f1 !== p0 && f1 !== p1) {
                    p2 = f1;
                    const r = this.tryReplySlot(f1, q, m, c, ko, kw, walkMask, walkHash);
                    if (!r) { this.lastRefuter = f1; failed = true; }
                    else if (r !== true) { if (r.plies + 1 > plies) plies = r.plies + 1; zone |= r.zone; }
                }
            }
            if (!failed) {
                for (let z = pass.zone, base = 0; z > 0n && !failed; z >>= 32n, base += 32) {
                    let chunk = Number(z & 0xffffffffn) | 0;
                    while (chunk !== 0) {
                        const lsb = chunk & -chunk;
                        const id = base + 31 - Math.clz32(lsb);
                        chunk ^= lsb;
                        if (id === p0 || id === p1 || id === p2) continue;
                        const r = this.tryReplySlot(id, q, m, c, ko, kw, walkMask, walkHash);
                        if (!r) { this.lastRefuter = id; failed = true; break; }
                        if (r !== true) { if (r.plies + 1 > plies) plies = r.plies + 1; zone |= r.zone; }
                    }
                }
            }
        }
        const result = failed ? null : {plies, zone, move: -1, dir: -1};
        this.memoStore(boardId, q, m, c, ko, kw, 0, result);
        return result;
    }

    run(state, w, budget, blocks, mapW0, mapO0, ctx) {
        const o = w ^ 1;
        if (state.extra[0] || state.extra[1] || state.winner !== -1) return null;
        const q0 = state.pos[w], po0 = state.pos[o], first = state.toMove === w, kw0 = blocks ? state.wallsLeft[w] : 0;
        const dW0 = mapW0 || state.distanceMap(w), dO0 = mapO0 || state.distanceMap(o);
        const start = dW0[q0], c0 = dO0[po0];
        if (c0 >= UNREACHED || start >= UNREACHED) return null;
        if (!kw0) {
            if (first ? start > c0 : start > c0 - 1) return null;
            if (c0 <= 1 && !(first && start === 1)) return null;
        }
        const {cols, cells, delta} = this.shape;
        // Fast O(1) check for approach[q0] === 1 (pawns orthogonally adjacent with an open edge).
        const diff0 = q0 - po0, openPo = state.open[po0];
        if ((diff0 === -cols && (openPo & UP)) || (diff0 === cols && (openPo & DOWN)) ||
            (diff0 === -1 && (openPo & LEFT)) || (diff0 === 1 && (openPo & RIGHT))) return null;
        let approach;
        if (!kw0 && ctx && ctx.approachTable) {
            approach = ctx.approach ?? ctx.approachTable.get(
                state.hash, ctx.baseMask, po0, state.open, delta, cells, this.bfsQ);
            if (approach[q0] < (first ? 2 : 3)) return null;
        } else {
            const nearCount = stepsFromInto(state.open, delta, cells, po0, this.approachBuf, this.near);
            approach = this.approachBuf;
            if (approach[q0] < (first ? 2 : 3)) return null;
            if (kw0 > 0) {
                let rIdx = 0;
                const maxD = approach[this.near[nearCount - 1]];
                for (let m = 0; m <= maxD; m++) {
                    while (rIdx < nearCount && approach[this.near[rIdx]] <= m) rIdx++;
                    this.reachEnd[m] = rIdx;
                }
                this.nearCount = nearCount;
                this.maxD = maxD;
            }
        }
        // Quick-fail for attacker with no fences and start > 1: must have at least one legal step with d[n] <= c0-1 and approach[n] >= 3.
        if (first && !kw0 && start > 1) {
            const bitsO = state.open[q0];
            let ok = false;
            if ((bitsO & UP) && dW0[q0 + delta[0]] <= c0 - 1 && approach[q0 + delta[0]] >= 3) ok = true;
            else if ((bitsO & DOWN) && dW0[q0 + delta[1]] <= c0 - 1 && approach[q0 + delta[1]] >= 3) ok = true;
            else if ((bitsO & LEFT) && dW0[q0 + delta[2]] <= c0 - 1 && approach[q0 + delta[2]] >= 3) ok = true;
            else if ((bitsO & RIGHT) && dW0[q0 + delta[3]] <= c0 - 1 && approach[q0 + delta[3]] >= 3) ok = true;
            if (!ok) return null;
        }
        this.busy = true;
        try {
            if (++this.stamp === 0x7fffffff) {
                this.bStamps.fill(0);
                this.mStamps.fill(0);
                this.stamp = 1;
            }
            this.open = state.open;
            this.fences = state.fences;
            this.approach = approach;
            this.w = w;
            this.o = o;
            this.wBit = 1 << w;
            this.H0 = state.H0;
            this.goalsW = state.rules.goals[w];
            this.goalsO = state.rules.goals[o];
            this.wins = state.rules.wins;
            this.budget = budget;
            this.nodes = 0;
            this.lastRefuter = -1;
            this.boardCount = 0;
            this.mCount = 0;
            this.poolIdx = 0;
            this.undoTop = 0;
            this.mFallback = null;
            this.distTable = ctx ? ctx.distTable : null;
            this.baseMask = ctx ? ctx.baseMask : 0n;
            const rootHash = state.hash >>> 0;
            const rootId = this.getBoard(0n, rootHash);
            this.boardDW[rootId] = dW0;
            this.boardDO[rootId] = dO0;
            const k0 = state.wallsLeft[o];
            return first ? this.step(q0, 0, c0, k0, kw0, rootId, 0n, rootHash)
                : this.reply(q0, 0, c0, k0, kw0, rootId, 0n, rootHash);
        } catch (error) {
            if (error !== WALK_BUDGET) throw error;
            return null;
        } finally {
            while (this.undoTop > 0) this.unplace();
            this.busy = false;
        }
    }
}

const WALK_WS = new WeakMap();
function acquireWalkSolver(shape) {
    let ws = WALK_WS.get(shape);
    if (!ws || ws.busy) {
        ws = new WalkSolver(shape);
        if (!WALK_WS.has(shape)) WALK_WS.set(shape, ws);
    }
    return ws;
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
function walkProof(state, w, budget = 2000, blocks = true, mapW0 = null, mapO0 = null, ctx = null) {
    return acquireWalkSolver(state.shape).run(state, w, budget, blocks, mapW0, mapO0, ctx);
}

// Reusable scratch for raceZone (zero State clone, zero Set allocation).
let rzScratch = null;
function getRZScratch(n) {
    if (!rzScratch || rzScratch.seen.length < n) {
        rzScratch = {seen: new Int32Array(n), todo: new Int32Array(Math.min(n * 3, 60000)), stamp: 0};
    }
    return rzScratch;
}

// Rule A's zone: every edge w steps on while it follows the race table against every reply, and every edge around
// both pawns wherever they touch (jumps depend on those). Fences elsewhere leave the race and its strategy unchanged.
function raceZone(t, state, w, sd, limit = 20000) {
    const {open, shape: {cells, cols, delta}, rules: {wins}} = state;
    const n = cells * cells * 2;
    const rz = getRZScratch(n);
    if (++rz.stamp === 0x7fffffff) { rz.seen.fill(0); rz.stamp = 1; }
    const {seen, todo} = rz, stamp = rz.stamp;
    const buf = new Int16Array(8);
    let top = 0, visited = 0, z = 0n;
    todo[top++] = state.pos[0]; todo[top++] = state.pos[1]; todo[top++] = state.toMove;
    while (top > 0) {
        const turn = todo[--top], p1 = todo[--top], p0 = todo[--top];
        const i = (p0 * cells + p1) * 2 + turn;
        if (seen[i] === stamp) continue;
        if (visited >= limit) return ALL_ZONE;
        seen[i] = stamp;
        visited++;
        if (touching(cols, p0, p1)) z |= sd.cellZone[p0] | sd.cellZone[p1];
        if (turn === w) {
            const to = t.best(p0, p1, turn);
            if (to < 0) return ALL_ZONE;
            z |= stepZone(sd, w === 0 ? p0 : p1, to, w === 0 ? p1 : p0);
            if (!(wins[to] & (1 << w))) {
                if (top + 3 > todo.length) return ALL_ZONE;
                todo[top++] = w === 0 ? to : p0;
                todo[top++] = w === 0 ? p1 : to;
                todo[top++] = turn ^ 1;
            }
            continue;
        }
        const count = pawnMovesRaw(open, delta, p0, p1, turn, buf);
        const oBit = 1 << turn;
        for (let k = 0; k < count; k++) {
            const to = buf[k];
            if (wins[to] & oBit) return ALL_ZONE;
            if (top + 3 > todo.length) return ALL_ZONE;
            todo[top++] = turn === 0 ? to : p0;
            todo[top++] = turn === 0 ? p1 : to;
            todo[top++] = turn ^ 1;
        }
    }
    return z;
}

// Mark all free fence slots touching ANY shortest path of pawn `p` with `stamp` in `cutAll`.
function markAllPathsStamp(open, pos, map, sd, cutAll, seen, queue, stamp) {
    const {delta, edgeFences} = sd;
    const start = pos, total = map[start];
    if (total === 0 || total >= UNREACHED) return;
    seen[start] = stamp;
    queue[0] = start;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
        const a = queue[head], bits = open[a], want = map[a] - 1;
        if (want < 0) continue;
        for (let d = 0; d < 4; d++) {
            if (!(bits & (1 << d))) continue;
            const b = a + delta[d];
            if (map[b] !== want) continue;
            if (seen[b] !== stamp) { seen[b] = stamp; queue[tail++] = b; }
            const edge = (a < b ? a : b) * 4 + (d & 2);
            const f0 = edgeFences[edge], f1 = edgeFences[edge + 1];
            if (f0 >= 0) cutAll[f0] = stamp;
            if (f1 >= 0) cutAll[f1] = stamp;
        }
    }
}

// Mark one witness shortest path for each pawn in state.cut (matches engine-any.js markPaths).
function markCutPaths(state, map0, map1) {
    const {open, cut, pos, shape: {cols, rows, slots, stride, delta}} = state;
    cut.fill(0);
    for (let p = 0; p < 2; p++) {
        const map = p === 0 ? map0 : map1, bit = 1 << p;
        let a = pos[p];
        while (map[a] > 0 && map[a] < UNREACHED) {
            const bits = open[a], want = map[a] - 1;
            let moved = false;
            for (let d = 0; d < 4; d++) {
                const b = a + delta[d];
                if (!(bits & (1 << d)) || map[b] !== want) continue;
                const cell = a < b ? a : b, r = (cell / cols) | 0, c = cell - r * cols, h = r * stride + c;
                if (d < 2) {
                    if (c < cols - 1) cut[h] |= bit;
                    if (c > 0) cut[h - 1] |= bit;
                } else {
                    if (r < rows - 1) cut[h + slots] |= bit;
                    if (r > 0) cut[h + slots - stride] |= bit;
                }
                a = b;
                moved = true;
                break;
            }
            if (!moved) break;
        }
    }
}

// Every legal move for the side to move, best first by a quick count: steps gained by pawn moves, and for fences
// the other side's added steps minus 1.5 times our own.
function orderedMoves(state, killer = -1, preferred = null) {
    const side = state.toMove, other = side ^ 1;
    const map0 = state.distanceMap(0), map1 = state.distanceMap(1);
    const mine = side === 0 ? map0 : map1, theirsMap = side === 0 ? map1 : map0;
    const here = mine[state.pos[side]], theirs = theirsMap[state.pos[other]];
    const buf = new Int16Array(8), count = state.pawnMoves(buf), scored = [];
    for (let i = 0; i < count; i++) scored.push([buf[i], 2 * (here - mine[buf[i]]) + 0.5]);
    if (state.wallsLeft[side] > 0) {
        markCutPaths(state, map0, map1);
        const {fences, cut, H0} = state;
        for (let id = 0; id < fences.length; id++) {
            if (fences[id]) continue;
            const c = cut[id];
            if (c === 0) { scored.push([H0 + id, 0]); continue; }
            const before = state.closeFence(id);
            const d0 = (c & 1) ? state.distanceWithClosedFence(0, map0) : map0[state.pos[0]];
            const d1 = (c & 2) ? state.distanceWithClosedFence(1, map1) : map1[state.pos[1]];
            state.restoreFence(id, before);
            if (d0 === UNREACHED || d1 === UNREACHED) continue;
            const dm = side === 0 ? d0 : d1, dt = side === 0 ? d1 : d0;
            scored.push([H0 + id, 2 * (dt - theirs) - 3 * (dm - here)]);
        }
    }
    for (const entry of scored) {
        if (entry[0] === killer) entry[1] += 1000;
        const rank = preferred ? preferred.indexOf(entry[0]) : -1;
        if (rank >= 0) entry[1] += 2000 - rank;
    }
    return scored.sort((a, b) => b[1] - a[1]).map(entry => entry[0]);
}

// Growable 2-way set-associative transposition table (zero string keys, never wipes all entries at capacity).
const TT_MAX_BUCKETS = 262144; // 524,288 entries max
class TransTable {
    constructor(buckets = 1024) {
        this.alloc(buckets);
        this.count = 0;
        this.evictFlip = 0;
    }

    alloc(buckets) {
        const size = buckets << 1;
        this.buckets = buckets;
        this.bucketMask = buckets - 1;
        this.hashes = new Uint32Array(size);
        this.sigLo = new Int32Array(size);
        this.sigHi = new Int32Array(size);
        this.masks = new Array(size);
        this.proofs = new Array(size);
        this.failInf = new Int32Array(size);
        this.failD = new Int16Array(size);
        this.failW = new Int16Array(size);
        this.refuter = new Int16Array(size).fill(-1);
    }

    grow() {
        const oldSize = this.buckets << 1;
        const oH = this.hashes, oLo = this.sigLo, oHi = this.sigHi, oM = this.masks, oP = this.proofs;
        const oFI = this.failInf, oFD = this.failD, oFW = this.failW, oR = this.refuter;
        this.alloc(this.buckets << 1);
        this.count = 0;
        for (let i = 0; i < oldSize; i++) {
            const m = oM[i];
            if (m === undefined) continue;
            const h = oH[i], base = (h & this.bucketMask) << 1;
            const slot = this.masks[base] === undefined ? base : (this.masks[base + 1] === undefined ? base + 1 : base);
            if (this.masks[slot] === undefined) this.count++;
            this.hashes[slot] = h; this.sigLo[slot] = oLo[i]; this.sigHi[slot] = oHi[i];
            this.masks[slot] = m; this.proofs[slot] = oP[i];
            this.failInf[slot] = oFI[i]; this.failD[slot] = oFD[i]; this.failW[slot] = oFW[i]; this.refuter[slot] = oR[i];
        }
    }

    // Returns slot index >= 0 if exact key is present, else -1.
    find(h, sLo, sHi, mask) {
        const base = (h & this.bucketMask) << 1;
        if (this.masks[base] === mask && this.sigLo[base] === sLo && this.sigHi[base] === sHi) return base;
        const b1 = base + 1;
        if (this.masks[b1] === mask && this.sigLo[b1] === sLo && this.sigHi[b1] === sHi) return b1;
        return -1;
    }

    store(h, sLo, sHi, mask, proof, depth, effWidth, refuter) {
        let base = (h & this.bucketMask) << 1, slot = -1;
        if (this.masks[base] === mask && this.sigLo[base] === sLo && this.sigHi[base] === sHi) slot = base;
        else if (this.masks[base + 1] === mask && this.sigLo[base + 1] === sLo && this.sigHi[base + 1] === sHi) slot = base + 1;
        if (slot >= 0) {
            if (proof) this.proofs[slot] = proof;
            else if (!this.proofs[slot]) {
                if (effWidth === Infinity) {
                    if (depth > this.failInf[slot]) this.failInf[slot] = depth;
                } else if (depth > this.failD[slot] || (depth === this.failD[slot] && effWidth > this.failW[slot])) {
                    this.failD[slot] = depth; this.failW[slot] = effWidth;
                }
                if (refuter >= 0) this.refuter[slot] = refuter;
            }
            return;
        }
        if (this.buckets < TT_MAX_BUCKETS && this.count > (this.buckets * 7 >> 2)) {
            this.grow();
            base = (h & this.bucketMask) << 1;
        }
        if (this.masks[base] === undefined) { slot = base; this.count++; }
        else if (this.masks[base + 1] === undefined) { slot = base + 1; this.count++; }
        else {
            // Prefer keeping proven entries over failures, and deeper failures over shallower ones.
            const p0 = this.proofs[base] !== null, p1 = this.proofs[base + 1] !== null;
            if (p0 !== p1) slot = p0 ? base + 1 : base;
            else {
                const d0 = Math.max(this.failInf[base], this.failD[base]);
                const d1 = Math.max(this.failInf[base + 1], this.failD[base + 1]);
                slot = d0 !== d1 ? (d0 < d1 ? base : base + 1) : (base + ((this.evictFlip ^= 1)));
            }
        }
        this.hashes[slot] = h; this.sigLo[slot] = sLo; this.sigHi[slot] = sHi;
        this.masks[slot] = mask; this.proofs[slot] = proof;
        this.failInf[slot] = (!proof && effWidth === Infinity) ? depth : 0;
        this.failD[slot] = (!proof && effWidth !== Infinity) ? depth : 0;
        this.failW[slot] = (!proof && effWidth !== Infinity) ? effWidth : 0;
        this.refuter[slot] = refuter;
    }
}

// Growable 2-way cache for Rule D (walkProof) results.
const WALK_MAX_BUCKETS = 131072; // 262,144 entries max
class WalkTable {
    constructor(buckets = 512) {
        this.alloc(buckets);
        this.count = 0;
        this.evictFlip = 0;
    }

    alloc(buckets) {
        const size = buckets << 1;
        this.buckets = buckets;
        this.bucketMask = buckets - 1;
        this.hashes = new Uint32Array(size);
        this.sigLo = new Int32Array(size);
        this.sigHi = new Int32Array(size);
        this.masks = new Array(size);
        this.results = new Array(size);
        this.budgets = new Int32Array(size);
    }

    grow() {
        const oldSize = this.buckets << 1;
        const oH = this.hashes, oLo = this.sigLo, oHi = this.sigHi, oM = this.masks, oR = this.results, oB = this.budgets;
        this.alloc(this.buckets << 1);
        this.count = 0;
        for (let i = 0; i < oldSize; i++) {
            const m = oM[i];
            if (m === undefined) continue;
            const h = oH[i], base = (h & this.bucketMask) << 1;
            const slot = this.masks[base] === undefined ? base : (this.masks[base + 1] === undefined ? base + 1 : base);
            if (this.masks[slot] === undefined) this.count++;
            this.hashes[slot] = h; this.sigLo[slot] = oLo[i]; this.sigHi[slot] = oHi[i];
            this.masks[slot] = m; this.results[slot] = oR[i]; this.budgets[slot] = oB[i];
        }
    }

    find(h, sLo, sHi, mask) {
        const base = (h & this.bucketMask) << 1;
        if (this.masks[base] === mask && this.sigLo[base] === sLo && this.sigHi[base] === sHi) return base;
        const b1 = base + 1;
        if (this.masks[b1] === mask && this.sigLo[b1] === sLo && this.sigHi[b1] === sHi) return b1;
        return -1;
    }

    store(h, sLo, sHi, mask, r, budget) {
        let base = (h & this.bucketMask) << 1, slot = -1;
        if (this.masks[base] === mask && this.sigLo[base] === sLo && this.sigHi[base] === sHi) slot = base;
        else if (this.masks[base + 1] === mask && this.sigLo[base + 1] === sLo && this.sigHi[base + 1] === sHi) slot = base + 1;
        if (slot < 0) {
            if (this.buckets < WALK_MAX_BUCKETS && this.count > (this.buckets * 7 >> 2)) {
                this.grow();
                base = (h & this.bucketMask) << 1;
            }
            if (this.masks[base] === undefined) { slot = base; this.count++; }
            else if (this.masks[base + 1] === undefined) { slot = base + 1; this.count++; }
            else {
                const p0 = this.results[base] !== null, p1 = this.results[base + 1] !== null;
                slot = p0 !== p1 ? (p0 ? base + 1 : base) : (base + ((this.evictFlip ^= 1)));
            }
        }
        this.hashes[slot] = h; this.sigLo[slot] = sLo; this.sigHi[slot] = sHi;
        this.masks[slot] = mask; this.results[slot] = r; this.budgets[slot] = budget;
    }
}

// Growable 2-way set-associative distance-map cache keyed by (state.hash, mask).
// Each slot holds a stable pair object `{m0, m1}` so callers pass it down pawn moves with zero lookups.
class DistTable {
    constructor(maxBuckets = 32768, initBuckets = 1024) {
        this.maxBuckets = maxBuckets;
        this.alloc(initBuckets);
        this.count = 0;
        this.evictFlip = 0;
    }

    alloc(buckets) {
        const size = buckets << 1;
        this.buckets = buckets;
        this.bucketMask = buckets - 1;
        this.hashes = new Uint32Array(size);
        this.masks = new Array(size);
        this.pairs = new Array(size);
    }

    grow() {
        const oldSize = this.buckets << 1;
        const oH = this.hashes, oM = this.masks, oP = this.pairs;
        this.alloc(this.buckets << 1);
        this.count = 0;
        for (let i = 0; i < oldSize; i++) {
            const m = oM[i];
            if (m === undefined) continue;
            const h = oH[i], base = (h & this.bucketMask) << 1;
            const slot = this.masks[base] === undefined ? base : (this.masks[base + 1] === undefined ? base + 1 : base);
            if (this.masks[slot] === undefined) this.count++;
            this.hashes[slot] = h; this.masks[slot] = m; this.pairs[slot] = oP[i];
        }
    }

    getPair(hash, mask) {
        const h = mix32(hash);
        let base = (h & this.bucketMask) << 1;
        if (this.masks[base] === mask) return this.pairs[base];
        if (this.masks[base + 1] === mask) return this.pairs[base + 1];
        if (this.buckets < this.maxBuckets && this.count > ((this.buckets * 3) >> 1)) {
            this.grow();
            base = (h & this.bucketMask) << 1;
        }
        let slot;
        if (this.masks[base] === undefined) { slot = base; this.count++; }
        else if (this.masks[base + 1] === undefined) { slot = base + 1; this.count++; }
        else slot = base + ((this.evictFlip ^= 1));
        const pair = {m0: null, m1: null};
        this.hashes[slot] = h;
        this.masks[slot] = mask;
        this.pairs[slot] = pair;
        return pair;
    }
}

// Growable 2-way cache for `stepsFromInto(open, delta, cells, po)` keyed by (boardHash, mask, po).
class ApproachTable {
    constructor(maxBuckets = 4096, initBuckets = 256) {
        this.maxBuckets = maxBuckets;
        this.alloc(initBuckets);
        this.count = 0;
        this.evictFlip = 0;
    }

    alloc(buckets) {
        const size = buckets << 1;
        this.buckets = buckets;
        this.bucketMask = buckets - 1;
        this.hashes = new Uint32Array(size);
        this.pos = new Int16Array(size).fill(-1);
        this.masks = new Array(size);
        this.maps = new Array(size);
    }

    grow() {
        const oldSize = this.buckets << 1;
        const oH = this.hashes, oP = this.pos, oM = this.masks, oD = this.maps;
        this.alloc(this.buckets << 1);
        this.count = 0;
        for (let i = 0; i < oldSize; i++) {
            const m = oM[i];
            if (m === undefined) continue;
            const h = oH[i], base = (h & this.bucketMask) << 1;
            const slot = this.masks[base] === undefined ? base : (this.masks[base + 1] === undefined ? base + 1 : base);
            if (this.masks[slot] === undefined) this.count++;
            this.hashes[slot] = h; this.pos[slot] = oP[i]; this.masks[slot] = m; this.maps[slot] = oD[i];
        }
    }

    peek(boardHash, mask, po) {
        const h = mix32(boardHash ^ Z_P0[po & 1023]);
        const base = (h & this.bucketMask) << 1;
        if (this.pos[base] === po && this.masks[base] === mask) return this.maps[base];
        if (this.pos[base + 1] === po && this.masks[base + 1] === mask) return this.maps[base + 1];
        return null;
    }

    get(boardHash, mask, po, open, delta, cells, bfsQ) {
        const h = mix32(boardHash ^ Z_P0[po & 1023]);
        let base = (h & this.bucketMask) << 1;
        if (this.pos[base] === po && this.masks[base] === mask) return this.maps[base];
        if (this.pos[base + 1] === po && this.masks[base + 1] === mask) return this.maps[base + 1];
        if (this.buckets < this.maxBuckets && this.count > ((this.buckets * 3) >> 1)) {
            this.grow();
            base = (h & this.bucketMask) << 1;
        }
        let slot;
        if (this.masks[base] === undefined) { slot = base; this.count++; }
        else if (this.masks[base + 1] === undefined) { slot = base + 1; this.count++; }
        else slot = base + ((this.evictFlip ^= 1));
        const d = new Int16Array(cells);
        stepsFromInto(open, delta, cells, po, d, bfsQ);
        this.hashes[slot] = h;
        this.pos[slot] = po;
        this.masks[slot] = mask;
        this.maps[slot] = d;
        return d;
    }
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
        this.killers = new Int16Array(128).fill(-1);
        this.pawnBufs = [];
        this.moveBufs = [];
        this.scoreBufs = [];
        this.tmpBufs = [];
        this.table = new TransTable();
        this.races = new Map();
        this.raceCap = state.shape.cells > 121 ? 16 : 192;
        this.walks = new WalkTable();
        this.sd = shapeData(state.shape);
        this.fenceBits = this.sd.bits;
        this.bfsQ = new Int16Array(state.shape.cells);
        this.cutAllW = new Int32Array(this.sd.numFences);
        this.pathSeen = new Int32Array(state.shape.cells);
        this.pathStamp = 0;
        this.lastRefuter = -1;
        this.distTable = new DistTable(state.shape.cells > 121 ? 4096 : 32768);
        this.rootDist = this.distTable.getPair(this.root.hash, 0n);
        this.rootDist.m0 = state.distanceMap(0).slice();
        this.rootDist.m1 = state.distanceMap(1).slice();
        this.approachTable = new ApproachTable(state.shape.cells > 121 ? 1024 : 16384);
        this.walkCtx = {distTable: this.distTable, approachTable: this.approachTable, baseMask: 0n, approach: null};
    }

    clock() {
        if (this.now() >= this.deadline) throw LIMIT;
    }

    distMapFrom(state, pair, p) {
        let m = p === 0 ? pair.m0 : pair.m1;
        if (!m) {
            m = buildDist(state.open, state.rules.goals[p], state.shape.cols, new Int16Array(state.shape.cells), this.bfsQ);
            if (p === 0) pair.m0 = m; else pair.m1 = m;
        }
        return m;
    }

    race(state, mask) {
        let table = this.races.get(mask);
        if (!table) {
            table = raceTable(state, () => this.clock());
            if (this.races.size >= this.raceCap) this.races.delete(this.races.keys().next().value);
            this.races.set(mask, table);
        }
        return table;
    }

    // Check if a single free fence `id` is legal in `state` (fast O(1) path via hasLocalDetour).
    isFenceLegal(state, id, distPair) {
        if (state.fences[id]) return false;
        if (state.hasLocalDetour(id)) return true;
        const map0 = this.distMapFrom(state, distPair, 0), map1 = this.distMapFrom(state, distPair, 1);
        const before = state.closeFence(id);
        const ok = state.distanceWithClosedFence(0, map0) !== UNREACHED &&
            state.distanceWithClosedFence(1, map1) !== UNREACHED;
        state.restoreFence(id, before);
        return ok;
    }

    // Score and select top-`width` moves for an `attack` node.
    // Keeps pawn moves and gaining fences in exact score order, and tie-breaks score-0 quiet fences by tactical
    // relevance (< 0.5, so never above pawn steps or gaining fences): taken-slot fences conflicting with a fence
    // cutting our shortest paths (+0.25) and wall-extending/gap-closing fences without a local detour (+0.15).
    attackMoves(state, distPair, pawns, pCount, killer, preferred, width, ply) {
        const side = state.toMove, other = side ^ 1, H0 = state.H0, numFences = this.sd.numFences;
        const map0 = this.distMapFrom(state, distPair, 0), map1 = this.distMapFrom(state, distPair, 1);
        const mine = side === 0 ? map0 : map1, theirsMap = side === 0 ? map1 : map0;
        const here = mine[state.pos[side]], theirs = theirsMap[state.pos[other]];
        const maxMoves = 8 + numFences;
        const mBuf = this.moveBufs[ply] ??= new Int16Array(maxMoves);
        const sBuf = this.scoreBufs[ply] ??= new Float32Array(maxMoves);
        let len = 0, zeroAdded = 0;
        const addMove = (mv, sc) => {
            if (mv === killer) sc += 1000;
            if (preferred) {
                const rank = preferred.indexOf(mv);
                if (rank >= 0) sc += 2000 - rank;
            }
            mBuf[len] = mv; sBuf[len++] = sc;
        };
        for (let i = 0; i < pCount; i++) addMove(pawns[i], 2 * (here - mine[pawns[i]]) + 0.5);
        let totalLegal = pCount;
        if (state.wallsLeft[side] > 0) {
            markCutPaths(state, map0, map1);
            if (++this.pathStamp === 0x7fffffff) { this.cutAllW.fill(0); this.pathSeen.fill(0); this.pathStamp = 1; }
            const pStamp = this.pathStamp, cutAllW = this.cutAllW, conflicts = this.sd.conflicts;
            markAllPathsStamp(state.open, state.pos[side], mine, this.sd, cutAllW, this.pathSeen, this.bfsQ, pStamp);
            const {fences, cut} = state;
            const finite = width < numFences;
            const quietBonus = id => {
                let b = 0;
                const ci = id * 3, c0 = conflicts[ci], c1 = conflicts[ci + 1], c2 = conflicts[ci + 2];
                if ((c0 >= 0 && !fences[c0] && cutAllW[c0] === pStamp) ||
                    (c1 >= 0 && !fences[c1] && cutAllW[c1] === pStamp) ||
                    (c2 >= 0 && !fences[c2] && cutAllW[c2] === pStamp)) b += 0.25;
                if (!state.hasLocalDetour(id)) b += 0.15;
                return b;
            };
            for (let id = 0; id < numFences; id++) {
                if (fences[id]) continue;
                const c = cut[id];
                if (c === 0) {
                    totalLegal++;
                    const mv = H0 + id;
                    const qb = quietBonus(id);
                    const special = qb > 0 || mv === killer || (preferred && preferred.indexOf(mv) >= 0);
                    if (!finite || special) addMove(mv, qb);
                    else if (zeroAdded < width) { zeroAdded++; mBuf[len] = mv; sBuf[len++] = 0; }
                    continue;
                }
                const before = state.closeFence(id);
                const d0 = (c & 1) ? state.distanceWithClosedFence(0, map0) : map0[state.pos[0]];
                const d1 = (c & 2) ? state.distanceWithClosedFence(1, map1) : map1[state.pos[1]];
                state.restoreFence(id, before);
                if (d0 === UNREACHED || d1 === UNREACHED) continue;
                totalLegal++;
                const dm = side === 0 ? d0 : d1, dt = side === 0 ? d1 : d0;
                let sc = 2 * (dt - theirs) - 3 * (dm - here);
                if (sc === 0) sc = quietBonus(id);
                addMove(H0 + id, sc);
            }
        }
        const want = len < width ? len : width;
        // Stable partial selection sort for small `width` (3 or 8); stable bucket sort for full width.
        if (want <= 16) {
            for (let i = 0; i < want; i++) {
                let best = i, bestS = sBuf[i];
                for (let j = i + 1; j < len; j++) {
                    if (sBuf[j] > bestS) { bestS = sBuf[j]; best = j; }
                }
                if (best !== i) {
                    const bm = mBuf[best], bs = sBuf[best];
                    for (let j = best; j > i; j--) { mBuf[j] = mBuf[j - 1]; sBuf[j] = sBuf[j - 1]; }
                    mBuf[i] = bm; sBuf[i] = bs;
                }
            }
        } else {
            const tmpM = this.tmpBufs[ply] ??= new Int16Array(maxMoves);
            let gtN = 0, eqN = 0, ltN = 0;
            for (let i = 0; i < len; i++) {
                const s = sBuf[i];
                if (s > 0) gtN++; else if (s === 0) eqN++; else ltN++;
            }
            // Stable insertion sort for >0 and <0 (each tiny), direct copy for ==0.
            let gEnd = 0, ePos = gtN, lStart = gtN + eqN, lEnd = lStart;
            for (let i = 0; i < len; i++) {
                const mv = mBuf[i], s = sBuf[i];
                if (s > 0) {
                    let j = gEnd++;
                    while (j > 0 && sBuf[tmpM[j - 1]] < s) { tmpM[j] = tmpM[j - 1]; j--; }
                    tmpM[j] = i;
                } else if (s === 0) {
                    tmpM[ePos++] = i;
                } else {
                    let j = lEnd++;
                    while (j > lStart && sBuf[tmpM[j - 1]] < s) { tmpM[j] = tmpM[j - 1]; j--; }
                    tmpM[j] = i;
                }
            }
            for (let i = 0; i < len; i++) tmpM[i] = mBuf[tmpM[i]];
            mBuf.set(tmpM.subarray(0, len));
        }
        return {mBuf, count: want, allTried: totalLegal <= width};
    }

    // The stop rules. Returns a proof, false (w can't win here), or null (no rule applies).
    stop(state, w, mask, distPair, ply = 0) {
        const {pos, wallsLeft, toMove, open} = state, o = w ^ 1, attack = toMove === w;
        if (this.rules.A && wallsLeft[o] === 0) {
            const t = this.race(state, mask), i = t.at(pos[0], pos[1], toMove), v = t.val[i];
            if (v === (attack ? 1 : -1)) {
                this.used.A++;
                return {plies: t.dist[i], move: attack ? t.best(pos[0], pos[1], toMove) : -1, next: null, rule: "A",
                    zone: this.zones ? raceZone(t, state, w, this.sd) : ALL_ZONE};
            }
            if (wallsLeft[w] === 0) return false;
        }
        const mapW = this.distMapFrom(state, distPair, w), mapO = this.distMapFrom(state, distPair, o);
        const dW = mapW[pos[w]], dO = mapO[pos[o]];
        let cachedApproach = null;
        if (this.rules.B && dW > 0 && dW < UNREACHED && dO < UNREACHED && (attack ? dW <= dO : dW <= dO - 1)) {
            cachedApproach = this.approachTable.peek(state.hash, mask, pos[o]);
            const r = immuneRoute(state, w, mapW, dO, cachedApproach);
            if (r) {
                this.used.B++;
                let zone = 0n;
                for (let j = 0; j + 1 < r.route.length; j++) zone |= adjZone(this.sd, r.route[j], r.route[j + 1]);
                return {plies: r.plies, move: attack ? r.route[1] : -1, next: null, rule: "B", route: r.route, zone};
            }
        }
        if (this.rules.D && (wallsLeft[o] > 0 || (ply === 0 && wallsLeft[w] > 0))) {
            // Near the root a walk proof saves the most search, so it gets a bigger budget there, and at the root w may
            // also block (on the hard benchmark blocking deeper proved nothing more at 7x the time). Answers are kept, so
            // each deeper pass of the schedule doesn't redo them (the fences placed since the root confirm the key).
            const near = ply === 0;
            const noBlocks = !near || wallsLeft[w] === 0;
            if ((!noBlocks) || (dW < UNREACHED && dO < UNREACHED && (attack ? dW <= dO : dW <= dO - 1) &&
                (dO > 1 || (attack && dW === 1)))) {
                const cols = state.shape.cols, diff = pos[w] - pos[o], openO = open[pos[o]];
                const adj = (diff === -cols && (openO & UP)) || (diff === cols && (openO & DOWN)) ||
                    (diff === -1 && (openO & LEFT)) || (diff === 1 && (openO & RIGHT));
                if (!adj) {
                    const budget = ply <= 2 ? this.walkBudget * 20 : this.walkBudget;
                    const p0 = pos[0], p1 = pos[1], wo = wallsLeft[o], ww = near ? wallsLeft[w] : 0;
                    const sLo = (p0 & 0x3ff) | ((p1 & 0x3ff) << 10) | (toMove << 20) | (w << 21) | ((near ? 1 : 0) << 22);
                    const sHi = (wo & 0xffff) | ((ww & 0xffff) << 16);
                    const h = (state.hash ^ Z_P0[p0 & 1023] ^ Z_P1[p1 & 1023] ^ Z_W0[wo & 255] ^ Z_W1[ww & 255] ^
                        Z_TURN[toMove | (w << 1)] ^ (near ? 0x517cc1b7 : 0)) >>> 0;
                    const idx = this.walks.find(h, sLo, sHi, mask);
                    let r = null;
                    if (idx >= 0 && (this.walks.results[idx] || this.walks.budgets[idx] >= budget)) {
                        r = this.walks.results[idx];
                    } else {
                        const ctx = this.walkCtx;
                        ctx.baseMask = mask;
                        ctx.approach = cachedApproach;
                        r = walkProof(state, w, budget, near, mapW, mapO, ctx);
                        this.walks.store(h, sLo, sHi, mask, r, budget);
                    }
                    if (r) {
                        this.used.D++;
                        return {plies: r.plies, move: attack ? r.move : -1, next: null, rule: "D", zone: r.zone};
                    }
                }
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

    // Play `move` in-place on `state`, call `seek`, and restore `state`.
    // When `needMoveZone` is true and `seek` returns a proof, also returns the move's zone computed on the child state.
    probeChild(state, move, w, depth, width, ply, mask, distPair, needMoveZone) {
        const side = state.toMove, H0 = state.H0;
        const savedTurn = state.turn, savedWinner = state.winner, savedExtra = state.extra[side];
        if (move < H0) {
            const savedPos = state.pos[side], otherPos = state.pos[side ^ 1];
            state.pos[side] = move;
            if (state.isGoal(side, move)) state.winner = side;
            if (state.winner === -1 && state.extra[side] > 0) { state.extra[side]--; state.turn += 2; }
            else state.turn++;
            const next = this.seek(state, w, depth, width, ply, mask, distPair);
            state.pos[side] = savedPos;
            state.winner = savedWinner;
            state.turn = savedTurn;
            state.extra[side] = savedExtra;
            if (!next || !needMoveZone) return next;
            return {plies: next.plies + 1, move, next, zone: next.zone | stepZone(this.sd, savedPos, move, otherPos)};
        }
        const id = move - H0, {conflicts} = this.sd;
        const ci = id * 3, c0 = conflicts[ci], c1 = conflicts[ci + 1], c2 = conflicts[ci + 2];
        const s0 = c0 >= 0 ? state.fences[c0] : 0;
        const s1 = c1 >= 0 ? state.fences[c1] : 0;
        const s2 = c2 >= 0 ? state.fences[c2] : 0;
        const savedHash = state.hash, savedLayout = state.layout;
        const before = state.closeFence(id);
        state.fences[id] = 2;
        if (c0 >= 0) state.fences[c0] = 1;
        if (c1 >= 0) state.fences[c1] = 1;
        if (c2 >= 0) state.fences[c2] = 1;
        state.hash ^= fenceHash(id);
        state.layout = null;
        state.wallsLeft[side]--;
        if (state.extra[side] > 0) { state.extra[side]--; state.turn += 2; }
        else state.turn++;
        const nextMask = mask | this.fenceBits[id];
        const nextPair = this.distTable.getPair(state.hash, nextMask);
        const next = this.seek(state, w, depth, width, ply, nextMask, nextPair);
        let mz = 0n;
        if (next && needMoveZone) {
            const m0 = this.distMapFrom(state, nextPair, 0), m1 = this.distMapFrom(state, nextPair, 1);
            mz = this.sd.conflictZone[id] | pathZone(state.open, state.pos[0], m0, this.sd) |
                pathZone(state.open, state.pos[1], m1, this.sd);
        }
        state.restoreFence(id, before);
        state.fences[id] = 0;
        if (c0 >= 0) state.fences[c0] = s0;
        if (c1 >= 0) state.fences[c1] = s1;
        if (c2 >= 0) state.fences[c2] = s2;
        state.hash = savedHash;
        state.layout = savedLayout;
        state.wallsLeft[side]++;
        state.turn = savedTurn;
        state.extra[side] = savedExtra;
        if (!next || !needMoveZone) return next;
        return {plies: next.plies + 1, move, next, zone: next.zone | mz};
    }

    // A proof that w wins from state within `depth` plies of search (stop rules may end lines past it), or null.
    seek(state, w, depth, width, ply, mask, distPair = null) {
        if (state.winner !== -1) return state.winner === w ? FINISH : null;
        if ((++this.nodes & 63) === 0) this.clock();
        if (!distPair) distPair = this.distTable.getPair(state.hash, mask);
        const side = state.toMove, attack = side === w;
        const {pos, wallsLeft, extra} = state;
        const p0 = pos[0], p1 = pos[1], w0 = wallsLeft[0], w1 = wallsLeft[1], e0 = extra[0], e1 = extra[1];
        const canTT = p0 < 1024 && p1 < 1024 && e0 < 32 && e1 < 32 && w0 < 65536 && w1 < 65536;
        let h = 0, sLo = 0, sHi = 0, ttRefuter = -1;
        if (canTT) {
            sLo = p0 | (p1 << 10) | (side << 20) | (w << 21) | (e0 << 22) | (e1 << 27);
            sHi = w0 | (w1 << 16);
            h = (state.hash ^ Z_P0[p0] ^ Z_P1[p1] ^ Z_W0[w0 & 255] ^ Z_W1[w1 & 255] ^ Z_TURN[side | (w << 1)] ^
                Math.imul(e0 | (e1 << 5), 0x9e3779b1)) >>> 0;
            const slot = this.table.find(h, sLo, sHi, mask);
            if (slot >= 0) {
                const tp = this.table.proofs[slot];
                if (tp) return tp;
                if (this.table.failInf[slot] >= depth ||
                    (this.table.failD[slot] >= depth && this.table.failW[slot] >= width)) {
                    this.lastRefuter = this.table.refuter[slot];
                    return null;
                }
                ttRefuter = this.table.refuter[slot];
            }
        }
        const pawns = this.pawnBufs[ply] ??= new Int16Array(8), count = state.pawnMoves(pawns);
        for (let i = 0; i < count; i++) {
            if (state.isGoal(side, pawns[i])) {
                return attack ? {plies: 1, move: pawns[i], next: FINISH,
                    zone: stepZone(this.sd, pos[side], pawns[i], pos[side ^ 1])} : null;
            }
        }
        let proof = null, settled = false, allTried = false, refutedBy = -1;
        if (!e0 && !e1) {
            const r = this.stop(state, w, mask, distPair, ply);
            if (r === false) settled = true;
            else if (r) proof = r;
        }
        if (!proof && !settled && depth > 1) {
            const kSlot = ((ply & 63) << 1) | w;
            const killer = this.killers[kSlot];
            if (attack) {
                const {mBuf, count: mCount, allTried: at} = this.attackMoves(
                    state, distPair, pawns, count, killer, ply === 0 ? this.preferred : null, width, ply);
                allTried = at;
                const H0 = state.H0, conflicts = this.sd.conflicts;
                let promoted = 0;
                for (let i = 0; i < mCount; i++) {
                    const move = mBuf[i];
                    this.lastRefuter = -1;
                    const res = this.probeChild(state, move, w, depth - 1, width, ply + 1, mask, distPair, true);
                    if (res) {
                        proof = res;
                        this.killers[kSlot] = move;
                        break;
                    }
                    // Refutation-conflict promotion: if the defender refuted `move` with fence `rf`, try any remaining
                    // moves in `mBuf` that conflict with `rf` (taken slots that forbid `rf`) next.
                    const ref = this.lastRefuter;
                    if (promoted < 2 && ref >= H0 && i + 1 < mCount) {
                        const ci = (ref - H0) * 3;
                        let insertAt = i + 1;
                        for (let k = 0; k < 3; k++) {
                            const cf = conflicts[ci + k];
                            if (cf < 0) continue;
                            const target = H0 + cf;
                            for (let j = insertAt; j < mCount; j++) {
                                if (mBuf[j] === target) {
                                    for (let u = j; u > insertAt; u--) mBuf[u] = mBuf[u - 1];
                                    mBuf[insertAt++] = target;
                                    break;
                                }
                            }
                        }
                        if (insertAt > i + 1) promoted++;
                    }
                }
            } else {
                // The other side's turn: first try TT refuter, killer, and pawn moves to fail fast without scoring all
                // fences. Only when all pawn moves lose and fences remain do we run the null-move proof and score
                // fences inside its relevance zone (argument below).
                // Why a fence F outside the null-move proof P's zone is answered by P: after F the position is the one
                // P starts from, plus F, with one fence fewer for the other side. By induction over P, w's moves stay
                // legal and do the same thing, because every edge they use is in the zone (a step's edges; both edges
                // of a jump, and a diagonal jump's closed edge stays closed; a fence's own slot, the slots crossing or
                // overlapping it, and a way out for each pawn once it is down). The other side's moves are a subset of
                // the moves P answers: more fences only close edges and take slots, and wherever the pawns touch, every
                // edge around both is in the zone, so jumps are the same. Fences it places later go to the proof P gave
                // for them, or to P's own null-move proofs by the same argument.
                const H0 = state.H0, numFences = this.sd.numFences;
                let best = null, zone = 0n, triedA = -1, triedB = -1, refuted = false;
                const tryDef = move => {
                    const next = this.probeChild(state, move, w, depth - 1, width, ply + 1, mask, distPair, false);
                    if (!next) {
                        refuted = true;
                        refutedBy = move;
                        this.killers[kSlot] = move;
                        return false;
                    }
                    zone |= next.zone;
                    if (!best || next.plies + 1 > best.plies) best = {plies: next.plies + 1, move, next};
                    return true;
                };
                const isLegalQuick = mv => {
                    if (mv < H0) {
                        for (let i = 0; i < count; i++) if (pawns[i] === mv) return true;
                        return false;
                    }
                    return wallsLeft[side] > 0 && this.isFenceLegal(state, mv - H0, distPair);
                };
                if (ttRefuter >= 0 && isLegalQuick(ttRefuter)) {
                    triedA = ttRefuter;
                    tryDef(ttRefuter);
                }
                if (!refuted && killer >= 0 && killer !== triedA && isLegalQuick(killer)) {
                    triedB = killer;
                    tryDef(killer);
                }
                if (!refuted && count > 0) {
                    const mine = this.distMapFrom(state, distPair, side);
                    // Sort the up-to-5 pawn moves by closest to goal first (same order as orderedMoves).
                    const pOrd = this.moveBufs[ply] ??= new Int16Array(8 + numFences);
                    let pn = 0;
                    for (let i = 0; i < count; i++) {
                        const mv = pawns[i];
                        if (mv === triedA || mv === triedB) continue;
                        let j = pn++;
                        const dm = mine[mv];
                        while (j > 0 && mine[pOrd[j - 1]] > dm) { pOrd[j] = pOrd[j - 1]; j--; }
                        pOrd[j] = mv;
                    }
                    for (let i = 0; i < pn; i++) if (!tryDef(pOrd[i])) break;
                }
                let template = null;
                if (!refuted && wallsLeft[side] > 0) {
                    if (this.zones && !e0 && !e1) {
                        state.turn++;
                        template = this.seek(state, w, depth - 1, width, ply + 1, mask, distPair);
                        state.turn--;
                        if (template) {
                            this.nulls++;
                            zone |= template.zone;
                            if (touching(this.sd.cols, p0, p1)) zone |= this.sd.cellZone[p0] | this.sd.cellZone[p1];
                        }
                    }
                    const map0 = this.distMapFrom(state, distPair, 0), map1 = this.distMapFrom(state, distPair, 1);
                    const mine = side === 0 ? map0 : map1, theirsMap = side === 0 ? map1 : map0;
                    const here = mine[pos[side]], theirs = theirsMap[pos[side ^ 1]];
                    const mBuf = this.moveBufs[ply] ??= new Int16Array(8 + numFences);
                    const sBuf = this.scoreBufs[ply] ??= new Float32Array(8 + numFences);
                    const {fences, cut} = state;
                    let fLen = 0;
                    if (template && template.zone !== ALL_ZONE) {
                        // Only fences inside template.zone need explicit proofs; count skipped free fences.
                        let inZoneFree = 0;
                        const tz = template.zone;
                        if (tz > 0n) {
                            markCutPaths(state, map0, map1);
                            // Prioritize fence slots that directly counter template.move (block w's next step or conflict with w's fence).
                            let boostZone = 0n;
                            const tm = template.move;
                            if (tm >= H0) boostZone = this.sd.conflictZone[tm - H0];
                            else if (tm >= 0) boostZone = stepZone(this.sd, pos[w], tm, pos[side]);
                            for (let z = tz, base = 0; z > 0n; z >>= 32n, base += 32) {
                                let chunk = Number(z & 0xffffffffn) | 0;
                                while (chunk !== 0) {
                                    const lsb = chunk & -chunk;
                                    const id = base + 31 - Math.clz32(lsb);
                                    chunk ^= lsb;
                                    if (fences[id]) continue;
                                    inZoneFree++;
                                    const mv = H0 + id;
                                    if (mv === triedA || mv === triedB) continue;
                                    const c = cut[id];
                                    let sc = 0;
                                    if (c !== 0) {
                                        const before = state.closeFence(id);
                                        const d0 = (c & 1) ? state.distanceWithClosedFence(0, map0) : map0[p0];
                                        const d1 = (c & 2) ? state.distanceWithClosedFence(1, map1) : map1[p1];
                                        state.restoreFence(id, before);
                                        if (d0 === UNREACHED || d1 === UNREACHED) continue;
                                        const dm = side === 0 ? d0 : d1, dt = side === 0 ? d1 : d0;
                                        sc = 2 * (dt - theirs) - 3 * (dm - here);
                                    }
                                    if ((boostZone & this.fenceBits[id]) !== 0n) sc += 50;
                                    // Insertion sort descending by score (zone typically has 5-25 slots).
                                    let j = fLen++;
                                    while (j > 0 && sBuf[j - 1] < sc) { mBuf[j] = mBuf[j - 1]; sBuf[j] = sBuf[j - 1]; j--; }
                                    mBuf[j] = mv; sBuf[j] = sc;
                                }
                            }
                        }
                        let freeCount = 0;
                        for (let id = 0; id < numFences; id++) if (!fences[id]) freeCount++;
                        if (freeCount > inZoneFree) this.skipped += freeCount - inZoneFree;
                        for (let i = 0; i < fLen; i++) if (!tryDef(mBuf[i])) break;
                    } else {
                        markCutPaths(state, map0, map1);
                        // Partition fences without heap arrays: >0 sorted in mBuf[0..gtN), ==0 in tmpBuf[0..eqN), <0 in mBuf[..].
                        const eqBuf = this.tmpBufs[ply] ??= new Int16Array(8 + numFences);
                        let gtN = 0, eqN = 0, ltStart = numFences, ltN = 0;
                        for (let id = 0; id < numFences; id++) {
                            if (fences[id]) continue;
                            const mv = H0 + id;
                            if (mv === triedA || mv === triedB) continue;
                            const c = cut[id];
                            if (c === 0) { eqBuf[eqN++] = mv; continue; }
                            const before = state.closeFence(id);
                            const d0 = (c & 1) ? state.distanceWithClosedFence(0, map0) : map0[p0];
                            const d1 = (c & 2) ? state.distanceWithClosedFence(1, map1) : map1[p1];
                            state.restoreFence(id, before);
                            if (d0 === UNREACHED || d1 === UNREACHED) continue;
                            const dm = side === 0 ? d0 : d1, dt = side === 0 ? d1 : d0;
                            const sc = 2 * (dt - theirs) - 3 * (dm - here);
                            if (sc > 0) {
                                let j = gtN++;
                                while (j > 0 && sBuf[j - 1] < sc) { mBuf[j] = mBuf[j - 1]; sBuf[j] = sBuf[j - 1]; j--; }
                                mBuf[j] = mv; sBuf[j] = sc;
                            } else if (sc === 0) {
                                eqBuf[eqN++] = mv;
                            } else {
                                // Store <0 from the end of mBuf / sBuf downwards (or in eqBuf tail? Store at numFences - 1 - k).
                                let j = ltN++;
                                const base = ltStart - 1;
                                while (j > 0 && sBuf[base - (j - 1)] < sc) {
                                    mBuf[base - j] = mBuf[base - (j - 1)];
                                    sBuf[base - j] = sBuf[base - (j - 1)];
                                    j--;
                                }
                                mBuf[base - j] = mv; sBuf[base - j] = sc;
                            }
                        }
                        for (let i = 0; i < gtN && !refuted; i++) tryDef(mBuf[i]);
                        for (let i = 0; i < eqN && !refuted; i++) tryDef(eqBuf[i]);
                        for (let i = 0; i < ltN && !refuted; i++) tryDef(mBuf[ltStart - 1 - i]);
                    }
                }
                if (!refuted && best) {
                    best.zone = zone | (touching(this.sd.cols, p0, p1) ?
                        this.sd.cellZone[p0] | this.sd.cellZone[p1] : 0n);
                    if (template && template.plies + 1 > best.plies) best.plies = template.plies + 1;
                    if (e0 || e1) best.zone = ALL_ZONE;
                    proof = best;
                }
            }
        }
        if (canTT) {
            const effDepth = settled ? 0x3fffffff : depth;
            const effWidth = (settled || depth <= 1 || (!attack && depth === 2) ||
                (attack && depth === 2 && allTried) || (wallsLeft[w] === 0 && width >= 5)) ? Infinity : width;
            this.table.store(h, sLo, sHi, mask, proof, effDepth, effWidth, refutedBy);
        }
        if (!proof) this.lastRefuter = refutedBy;
        return proof;
    }

    // Iterative search for a proof that w wins from state, within maxDepth search plies.
    proveFrom(state, w, mask = 0n, ply = 0, maxDepth = 7) {
        const work = state.clone();
        const distPair = mask === 0n ? this.rootDist : this.distTable.getPair(work.hash, mask);
        const mover = work.toMove === w || work.extra[0] || work.extra[1];
        for (const [d, width] of SCHEDULE) {
            if (d > maxDepth) continue;
            const proof = this.seek(work, w, mover ? d : d + 1, width, ply, mask, distPair);
            if (proof) return proof;
        }
        return null;
    }

    // Who wins from the root, if it can be proven in time: {winner, plies, line, rules} or null.
    verdict(maxDepth = 7) {
        const s = this.root.clone();
        if (s.winner !== -1) return {winner: s.winner, plies: 0, line: [], rules: []};
        try {
            for (const [d, width] of SCHEDULE) {
                if (d > maxDepth) continue;
                for (const w of [s.toMove, s.toMove ^ 1]) {
                    const proof = this.seek(s, w, w === s.toMove ? d : d + 1, width, 0, 0n, this.rootDist);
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
        const s = this.root.clone(), side = s.toMove;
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
                const distPair = mask === 0n ? this.rootDist : this.distTable.getPair(c.hash, mask);
                // Prove it loses, and at each step also look for it winning too: a second winning move ends the
                // puzzle at once, instead of using up the time trying to prove a winning move loses.
                let loss = null;
                for (const [d, width] of SCHEDULE) {
                    if (d > maxDepth) continue;
                    loss = this.seek(c, side ^ 1, d, width, 1, mask, distPair);
                    if (loss) break;
                    if (this.seek(c, side, d + 1, width, 1, mask, distPair)) return null;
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
