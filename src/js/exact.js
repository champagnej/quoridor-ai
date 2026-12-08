"use strict";

// Exact win/loss search for small boards, under a node and time cap (2026-12-06). The fallback when the waiting-game
// tables (waiting.js) prove nothing on a locked position, like the middle of his 11x5 game. Ported from the advisor's
// harness/advisor/exact.js (Fable 5.2, with the 12/6 fixes): depth-first over every legal move of both sides (pawn
// moves with jumps, every legal fence), with a table of proven positions. A position repeated on the current line is
// "unknown" and never stored, so every stored win or loss is a real proof. A search that hits its cap claims nothing.
//
// Two additions make it fast, and each keeps every claim exact:
// - Race tables. Before the search, each side W gets a table over (pawn 0, pawn 1, side to move) of the races W wins
//   by pawn moves alone, whatever fences the other side places. W only gets moves along ways that stay open: a way no
//   free slot covers, or one whose every covering slot would wall a pawn in from where it stands. Such a slot can't be
//   placed now, and it can't have been placed earlier, since the pawn could not have stepped past it. The other side
//   gets every pawn move that could exist on any board left, and may pass. A table win holds in every position below
//   the root, so the search stops there.
// - Pockets as one Nim heap (see pockets() below): the waiting fences in dead-end pockets are Node Kayles apart from
//   the rest of the game, so the search plays them as one heap of their Grundy value instead of fence by fence.
// harness/waiting-gate.js --exact checks this module against plain exact.js on thousands of positions.
(function (root) {
const node = typeof module !== "undefined" && module.exports;
const W = node ? require("./waiting.js") : root.QWaiting;

const WIN = 1, LOSS = 2, BUSY = 3;          // for the side to move
class Limit extends Error {}

class Solver {
    constructor(state, {maxNodes = 2e6, timeMs = Infinity, tables = true, order = true, split = true} = {}) {
        const s = this.s = state.clone();
        const {cells} = s.shape;
        this.n = s.fences.length;
        if (this.n > 80 || cells > 64) throw new RangeError("board too big for this key");
        this.blocked = new Uint8Array(this.n);          // 0 = free; counts placed + conflicts
        let free = 0;
        for (let i = 0; i < this.n; i++) if (s.fences[i]) this.blocked[i] = 100; else free++;
        // Fences left above the free slots can never run out, so the key caps them there (same game either way).
        this.cap = free;
        this.key = new Uint32Array(3);                  // fences placed since the root (80 bits) + pawns + turn
        this.goal = [s.rules.goals[0], s.rules.goals[1]];
        this.walls = [s.wallsLeft[0], s.wallsLeft[1]];
        this.turn = s.toMove;
        let bits = 12;
        while (bits < 22 && (1 << bits) < 2 * maxNodes) bits++;
        this.mask = (1 << bits) - 1;
        this.k0 = new Uint32Array(1 << bits); this.k1 = new Uint32Array(1 << bits); this.k2 = new Uint32Array(1 << bits);
        this.val = new Uint8Array(1 << bits);
        this.kw = new Uint32Array(1 << bits);           // fences left (capped) and the pockets' heap
        this.nodes = 0;
        // The table never fills: each node takes at most one slot.
        this.maxNodes = Math.min(maxNodes, (this.mask + 1) * 0.7);
        this.deadline = Number.isFinite(timeMs) ? Date.now() + timeMs : Infinity;
        this.dist = new Int16Array(cells);
        this.queue = new Int16Array(cells);
        this.seen = new Uint8Array(cells);
        this.from = new Int16Array(cells); this.down = new Uint8Array(cells); this.right = new Uint8Array(cells);
        this.moveBufs = [];
        this.best = -1;
        this.root0 = s.pos[0]; this.root1 = s.pos[1]; this.order = order && !!W;
        const stuck = tables ? stuckMaps(s, this.blocked) : null;
        this.race = tables ? [raceTable(s, 0, this.blocked, stuck), raceTable(s, 1, this.blocked, stuck)] : null;
        this.cells = cells;
        this.h = 0; this.sortTooBig = Infinity;
        this.split = tables && split ? pockets(s, this.blocked) : null;
        if (this.split && (this.walls[0] < free || this.walls[1] < free)) this.split = null;
        if (this.split) {
            const {ids, low} = this.split;
            for (const id of ids) this.blocked[id] = 100;  // played only as the heap from here on
            this.h = this.split.k.value();
            this.sl = s.clone();
            this.sl.open.set(low);
        }
    }
    walled() { return Math.min(this.walls[0], this.cap) | Math.min(this.walls[1], this.cap) << 7 | this.h << 14; }
    slot() {
        const k = this.key, p = this.s.pos;
        const k2 = (k[2] & 0xffff) | (p[0] << 16) | (p[1] << 22) | (this.turn << 28);
        // The fences left and the heap go into the hash too: many positions differ only there.
        const kw = this.walled();
        let h = Math.imul(k[0] ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(k[1] + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(k2 ^ 0x165667b1, 0x27d4eb2f);
        h ^= h >>> 15; h = Math.imul(h ^ kw, 0x2c1b3c6d); h ^= h >>> 13; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 16;
        let i = h & this.mask;
        // Stored keys are offset by one in k2's top bit so an empty slot (all zero) never matches.
        const tag = (k2 | 0x80000000) >>> 0;
        while (this.k2[i] !== 0) {
            if (this.k2[i] === tag && this.k0[i] === k[0] && this.k1[i] === k[1] && this.kw[i] === kw) {
                if (this.val[i]) return i;
                break;          // left unknown last time (a repeat on that line): search it again in the same slot
            }
            i = (i + 1) & this.mask;
        }
        this.tag = tag;
        return ~i;
    }
    bfs(p) {    // distance to p's goal from every cell
        const {open} = this.s, {cols} = this.s.shape, dist = this.dist, q = this.queue;
        dist.fill(-1);
        let tail = 0;
        for (const g of this.goal[p]) { dist[g] = 0; q[tail++] = g; }
        for (let head = 0; head < tail; head++) {
            const c = q[head], d = dist[c] + 1, b = open[c];
            if ((b & 1) && dist[c - cols] < 0) { dist[c - cols] = d; q[tail++] = c - cols; }
            if ((b & 2) && dist[c + cols] < 0) { dist[c + cols] = d; q[tail++] = c + cols; }
            if ((b & 4) && dist[c - 1] < 0) { dist[c - 1] = d; q[tail++] = c - 1; }
            if ((b & 8) && dist[c + 1] < 0) { dist[c + 1] = d; q[tail++] = c + 1; }
        }
        return dist;
    }
    reaches(p, open = this.s.open) {    // can p still reach its goal
        const {pos, rules} = this.s, {cols} = this.s.shape, q = this.queue, seen = this.seen, bit = 1 << p;
        seen.fill(0);
        let tail = 1; q[0] = pos[p]; seen[pos[p]] = 1;
        for (let head = 0; head < tail; head++) {
            const c = q[head], b = open[c];
            if (rules.wins[c] & bit) return true;
            if ((b & 1) && !seen[c - cols]) { seen[c - cols] = 1; q[tail++] = c - cols; }
            if ((b & 2) && !seen[c + cols]) { seen[c + cols] = 1; q[tail++] = c + cols; }
            if ((b & 4) && !seen[c - 1]) { seen[c - 1] = 1; q[tail++] = c - 1; }
            if ((b & 8) && !seen[c + 1]) { seen[c + 1] = 1; q[tail++] = c + 1; }
        }
        return false;
    }
    // Mark one route of pawn p to its goal on open: down[c] / right[c] = 1 for the way below / right of square c.
    // Returns false when there is none.
    route(p, open, down, right) {
        const {pos, rules} = this.s, {cols} = this.s.shape, q = this.queue, from = this.from, bit = 1 << p;
        from.fill(-1);
        let tail = 1, end = -1;
        q[0] = pos[p]; from[pos[p]] = pos[p];
        for (let head = 0; head < tail && end < 0; head++) {
            const c = q[head], b = open[c];
            if (rules.wins[c] & bit) { end = c; break; }
            if ((b & 1) && from[c - cols] < 0) { from[c - cols] = c; q[tail++] = c - cols; }
            if ((b & 2) && from[c + cols] < 0) { from[c + cols] = c; q[tail++] = c + cols; }
            if ((b & 4) && from[c - 1] < 0) { from[c - 1] = c; q[tail++] = c - 1; }
            if ((b & 8) && from[c + 1] < 0) { from[c + 1] = c; q[tail++] = c + 1; }
        }
        if (end < 0) return false;
        for (let c = end; c !== pos[p]; c = from[c]) {
            const b = from[c], lo = Math.min(b, c);
            if (Math.abs(b - c) === 1) right[lo] = 1; else down[lo] = 1;
        }
        return true;
    }
    // Legal fences for the side to move on board (a State: this.s, or this.sl with the pocket fences down), skipping
    // the slots marked in skip. Returns count; ids in out. A slot that cuts neither pawn's route (one each) is legal
    // without a search, since that route stays.
    fenceMoves(out, board = this.s, skip = null) {
        if (this.walls[this.turn] <= 0) return 0;
        const {anchors, slots, cols} = this.s.shape, down = this.down, right = this.right;
        down.fill(0); right.fill(0);
        if (!this.route(0, board.open, down, right) || !this.route(1, board.open, down, right)) return 0;
        let count = 0;
        for (let id = 0; id < this.n; id++) {
            if (this.blocked[id] || (skip && skip[id])) continue;
            const a = anchors[id];
            if (id < slots ? down[a] || down[a + 1] : right[a] || right[a + cols]) {
                const before = board.closeFence(id);
                const ok = this.reaches(0, board.open) && this.reaches(1, board.open);
                board.restoreFence(id, before);
                if (!ok) continue;
            }
            out[count++] = id;
        }
        return count;
    }
    place(id, delta) {
        const {conflicts} = this.s.shape;
        this.blocked[id] += delta;
        for (let i = id * 3; i < id * 3 + 3; i++) if (conflicts[i] >= 0) this.blocked[conflicts[i]] += delta;
        this.key[id >> 5] ^= 1 << (id & 31);
        this.walls[this.turn] -= delta;
    }
    store(i, v) {
        this.k0[i] = this.key[0]; this.k1[i] = this.key[1]; this.k2[i] = this.tag; this.kw[i] = this.walled();
        this.val[i] = v;
    }
    // Value for the side to move: WIN, LOSS, or 0 when it hangs on a repeated position.
    solve(depth) {
        const at = this.slot();
        if (at >= 0) { const v = this.val[at]; return v === BUSY ? 0 : v; }
        if (++this.nodes > this.maxNodes) throw new Limit("node limit");
        if ((this.nodes & 4095) === 0 && Date.now() > this.deadline) throw new Limit("time limit");
        const s = this.s, me = this.turn, pos = s.pos, mine = pos[me], split = this.split;
        const buf = this.moveBufs[depth] || (this.moveBufs[depth] = {pawn: new Int16Array(8), sure: new Uint8Array(8), fence: new Int16Array(this.n)});
        s.turn = me;
        // With pockets split off, a pawn move whose way a pocket fence could close is only "maybe" there: it is never
        // the winning move, but it still has to be answered. At the root nothing is in the pockets yet.
        const pawns = split && depth ? this.pawnMoves(me, buf.pawn, buf.sure) : s.pawnMoves(buf.pawn);
        if (!(split && depth)) buf.sure.fill(1);
        let unknown = false, result = LOSS;
        for (let i = 0; i < pawns; i++) {
            if (!(s.rules.wins[buf.pawn[i]] & (1 << me))) continue;
            if (buf.sure[i]) { this.store(~at, WIN); if (!depth) this.best = buf.pawn[i]; return WIN; }
            unknown = true;
        }
        if (this.race && depth) {
            const r = ((pos[0] * this.cells + pos[1]) << 1) | me;
            if (this.race[me][r] === 1) { this.store(~at, WIN); return WIN; }
            if (this.race[me ^ 1][r] === -1) { this.store(~at, LOSS); return LOSS; }
        }
        // Mark this position as on the current line.
        const here = ~at;
        this.store(here, BUSY);
        const dm = this.bfs(me).slice();
        const myDist = dm[mine];
        const tryPawn = forwardOnly => {
            for (let i = 0; i < pawns; i++) {
                const to = buf.pawn[i];
                if ((dm[to] < myDist) !== forwardOnly) continue;
                pos[me] = to; this.turn = me ^ 1;
                let v;
                v = split && split.zone[to] ? this.leaf() : this.solve(depth + 1);
                pos[me] = mine; this.turn = me;
                if (v === LOSS && buf.sure[i]) { if (!depth) this.best = to; return true; }
                if (v !== WIN) unknown = true;
            }
            return false;
        };
        const atRoot = pos[0] === this.root0 && pos[1] === this.root1;
        const tryFences = () => {
            const count = this.fenceMoves(buf.fence);
            if (this.order && atRoot) this.sortByWait(buf.fence, count);
            for (let i = 0; i < count; i++) {
                const id = buf.fence[i];
                const before = this.close(id);
                this.place(id, 1); this.turn = me ^ 1;
                const v = this.solve(depth + 1);
                this.turn = me; this.place(id, -1);
                this.reopen(id, before);
                if (v === LOSS) { if (!depth) this.best = s.H0 + id; return true; }
                if (v === 0) unknown = true;
            }
            return false;
        };
        // The pockets' fences as one Nim heap: a move takes it to any smaller size (Sprague-Grundy).
        const tryHeap = () => {
            if (!split || this.walls[me] <= 0) return false;
            const h = this.h;
            for (let to = 0; to < h; to++) {
                this.h = to; this.walls[me]--; this.turn = me ^ 1;
                const v = this.solve(depth + 1);
                this.turn = me; this.walls[me]++; this.h = h;
                if (v === LOSS) { if (!depth) this.best = -1 - to; return true; }
                if (v === 0) unknown = true;
            }
            return false;
        };
        const waitFirst = this.order && atRoot;
        if (waitFirst ? tryHeap() || tryFences() || tryPawn(true) || tryPawn(false)
            : tryPawn(true) || tryHeap() || tryFences() || tryPawn(false)) result = WIN;
        else if (unknown) result = 0;
        // The slot is still this position's (the table only grows, and linear probing keeps earlier slots in place).
        // Unknown is kept as 0, never as a value. So is the root's value when pockets are split off: it used its real
        // pawn moves, which hold only there.
        this.val[here] = split && !depth ? 0 : result;
        return result;
    }
    // A pawn just stepped into a pocket (pos set, other side to move): the heap no longer stands for that pocket, and
    // its fences' state is not known, so only the race tables answer (they hold whatever is in it). Value for the side
    // to move, like solve.
    leaf() {
        const me = this.turn, r = ((this.s.pos[0] * this.cells + this.s.pos[1]) << 1) | me;
        return this.race[me][r] === 1 ? WIN : this.race[me ^ 1][r] === -1 ? LOSS : 0;
    }
    // Close a fence on the board, and on the low board when pockets are split off.
    close(id) {
        const before = this.s.closeFence(id);
        return this.split ? (this.sl.closeFence(id) << 16 | before) >>> 0 : before;
    }
    reopen(id, before) {
        this.s.restoreFence(id, before & 0xffff);
        if (this.split) this.sl.restoreFence(id, before >>> 16);
    }
    // Pawn moves for side me on any board between low (every pocket fence down) and high (none), each marked sure
    // (on every such board) or not. Same rules as State.pawnMoves.
    pawnMoves(me, out, sure) {
        const high = this.s.open, low = this.sl.open, {delta} = this.s.shape, cell = this.s.pos[me], other = this.s.pos[me ^ 1];
        let k = 0;
        for (let d = 0; d < 4; d++) {
            const bit = 1 << d;
            if (!(high[cell] & bit)) continue;
            const step = (low[cell] & bit) !== 0, next = cell + delta[d];
            if (next !== other) { sure[k] = +step; out[k++] = next; continue; }
            const across = d < 2 ? 2 : 0;
            if (high[other] & bit) { sure[k] = +(step && (low[other] & bit) !== 0); out[k++] = other + delta[d]; }
            if (!(low[other] & bit)) {
                const straightShut = !(high[other] & bit);
                for (const side of [1 << across, 2 << across]) {
                    if (!(high[other] & side)) continue;
                    sure[k] = +(step && straightShut && (low[other] & side) !== 0);
                    out[k++] = other + delta[side === 1 << across ? across : across + 1];
                }
            }
        }
        return k;
    }
    // Fences that leave the waiting game at Grundy 0 first (waiting.js's Node Kayles). Only an order: same answers.
    sortByWait(ids, count) {
        const {conflicts} = this.s.shape, index = this.index || (this.index = new Int16Array(this.n));
        index.fill(-1);
        for (let i = 0; i < count; i++) index[ids[i]] = i;
        const adj = [];
        for (let i = 0; i < count; i++) {
            const out = [];
            for (let j = ids[i] * 3; j < ids[i] * 3 + 3; j++) { const o = conflicts[j]; if (o >= 0 && index[o] >= 0) out.push(index[o]); }
            adj.push(out);
        }
        if (count >= this.sortTooBig) return;
        let k;
        try {
            k = W.kayles(adj, 2000);
            const scored = [];
            for (let i = 0; i < count; i++) scored.push([k.after(i), ids[i]]);
            scored.sort((a, b) => a[0] - b[0]);
            for (let i = 0; i < count; i++) ids[i] = scored[i][1];
        } catch (e) {
            if (!(e instanceof RangeError)) throw e;
            this.sortTooBig = count;
        }
    }
    // Each root move's value for the mover: WIN if it wins, LOSS if it loses, 0 if not proven. A move is an engine
    // move code (a pawn move from the root's real moves, or a legal fence).
    moveValue(move) {
        const s = this.s, me = this.turn, H0 = s.H0, split = this.split;
        let v;
        if (move < H0) {
            if (s.rules.wins[move] & (1 << me)) return WIN;
            const from = s.pos[me];
            s.pos[me] = move; this.turn = me ^ 1;
            try {
                v = split && split.zone[move] ? this.leaf() : this.solve(1);
            } finally { s.pos[me] = from; this.turn = me; }
        } else if (split && split.index[move - H0] >= 0) {
            // A pocket fence: the heap becomes the pockets' value after it.
            const h = this.h;
            this.h = split.k.after(split.index[move - H0]); this.walls[me]--; this.turn = me ^ 1;
            try { v = this.solve(1); } finally { this.turn = me; this.walls[me]++; this.h = h; }
        } else {
            const id = move - H0, before = this.close(id);
            this.place(id, 1); this.turn = me ^ 1;
            try { v = this.solve(1); } finally { this.turn = me; this.place(id, -1); this.reopen(id, before); }
        }
        return v === LOSS ? WIN : v === WIN ? LOSS : 0;
    }
    // The root's best move as an engine move code (a heap move becomes a pocket fence that leaves that value).
    bestMove() {
        if (this.best >= 0) return this.best;
        const to = -1 - this.best, {ids, k} = this.split;
        for (let v = 0; v < ids.length; v++) if (k.after(v) === to) return this.s.H0 + ids[v];
        return -1;
    }
    // Every legal move at the root, as engine move codes: real pawn moves, then fences (pocket fences included).
    rootMoves() {
        const s = this.s, buf = new Int16Array(8), fences = new Int16Array(this.n);
        s.turn = this.turn;
        const pawns = s.pawnMoves(buf), count = this.fenceMoves(fences);
        const out = [...buf.subarray(0, pawns), ...Array.from(fences.subarray(0, count), id => s.H0 + id)];
        if (this.split && this.walls[this.turn] > 0) for (const id of this.split.ids) out.push(s.H0 + id);
        return out;
    }
}

// stuck[p].get(id)[x] = 1 when closing free slot id walls pawn p in while it stands on x. Found on today's board, so it
// holds on every board after it too (fences only cut ways): such a slot can't be placed while p stands there.
function stuckMaps(s, blocked) {
    const {cells, cols} = s.shape, n = s.fences.length, c = s.clone(), queue = new Int16Array(cells);
    const stuck = [new Map(), new Map()];
    for (let id = 0; id < n; id++) {
        if (blocked[id]) continue;
        const before = c.closeFence(id), open = c.open;
        for (let p = 0; p < 2; p++) {
            const out = new Uint8Array(cells).fill(1);
            let tail = 0;
            for (let x = 0; x < cells; x++) if (s.isGoal(p, x)) { out[x] = 0; queue[tail++] = x; }
            for (let head = 0; head < tail; head++) {
                const x = queue[head], b = open[x];
                if ((b & 1) && out[x - cols]) { out[x - cols] = 0; queue[tail++] = x - cols; }
                if ((b & 2) && out[x + cols]) { out[x + cols] = 0; queue[tail++] = x + cols; }
                if ((b & 4) && out[x - 1]) { out[x - 1] = 0; queue[tail++] = x - 1; }
                if ((b & 8) && out[x + 1]) { out[x + 1] = 0; queue[tail++] = x + 1; }
            }
            stuck[p].set(id, out);
        }
        c.restoreFence(id, before);
    }
    return stuck;
}

// The race table for side w (see the top). val[((p0 * cells + p1) << 1) | t]: 1 = w to move and w wins by pawn moves
// alone; -1 = the other side to move and it loses to that; 0 = not shown. blocked: slots that can never be placed.
function raceTable(s, w, blocked, stuck) {
    const {cells, cols, delta, edgeFences} = s.shape, high = s.open, n = s.fences.length;
    const c = s.clone(), queue = new Int16Array(cells);
    for (let id = 0; id < n; id++) if (!blocked[id]) c.closeFence(id);
    const low = c.open.slice();
    const reach = (open, from) => {      // squares joined to `from`
        const seen = new Uint8Array(cells);
        let tail = 1;
        seen[from] = 1; queue[0] = from;
        for (let head = 0; head < tail; head++) {
            const x = queue[head], b = open[x];
            if ((b & 1) && !seen[x - cols]) { seen[x - cols] = 1; queue[tail++] = x - cols; }
            if ((b & 2) && !seen[x + cols]) { seen[x + cols] = 1; queue[tail++] = x + cols; }
            if ((b & 4) && !seen[x - 1]) { seen[x - 1] = 1; queue[tail++] = x - 1; }
            if ((b & 8) && !seen[x + 1]) { seen[x + 1] = 1; queue[tail++] = x + 1; }
        }
        return seen;
    };
    // The slots covering the way out of x in direction d (UP, DOWN, LEFT, RIGHT = 0..3).
    const covers = (x, d) => d === 1 ? [edgeFences[4 * x], edgeFences[4 * x + 1]] : d === 0 ? [edgeFences[4 * (x - cols)], edgeFences[4 * (x - cols) + 1]]
        : d === 3 ? [edgeFences[4 * x + 2], edgeFences[4 * x + 3]] : [edgeFences[4 * (x - 1) + 2], edgeFences[4 * (x - 1) + 3]];
    // Is the way out of x in direction d open on every board from here, with the pawns on p0 and p1?
    const sure = (x, d, p0, p1) => {
        const bit = 1 << d;
        if (!(high[x] & bit)) return false;
        if (low[x] & bit) return true;
        for (const id of covers(x, d)) {
            if (id < 0 || blocked[id]) continue;
            if (!stuck[0].get(id)[p0] && !stuck[1].get(id)[p1]) return false;
        }
        return true;
    };
    const area0 = reach(high, s.pos[0]), area1 = reach(high, s.pos[1]);
    const val = new Int8Array(cells * cells * 2);
    const sureMoves = (me, other, p0, p1, out) => {
        let k = 0;
        for (let d = 0; d < 4; d++) {
            if (!sure(me, d, p0, p1)) continue;
            const next = me + delta[d];
            if (next !== other) { out[k++] = next; continue; }
            const bit = 1 << d, across = d < 2 ? 2 : 0;
            if (sure(other, d, p0, p1)) out[k++] = other + delta[d];
            else if (!(high[other] & bit)) {
                if (sure(other, across, p0, p1)) out[k++] = other + delta[across];
                if (sure(other, across + 1, p0, p1)) out[k++] = other + delta[across + 1];
            }
        }
        return k;
    };
    const mightMoves = (me, other, out) => {
        let k = 0;
        for (let d = 0; d < 4; d++) {
            const bit = 1 << d, across = d < 2 ? 2 : 0;
            if (!(high[me] & bit)) continue;
            const next = me + delta[d];
            if (next !== other) { out[k++] = next; continue; }
            if (high[other] & bit) out[k++] = other + delta[d];
            if (!(low[other] & bit)) {
                if (high[other] & (1 << across)) out[k++] = other + delta[across];
                if (high[other] & (2 << across)) out[k++] = other + delta[across + 1];
            }
        }
        return k;
    };
    const buf = new Int16Array(8);
    for (let changed = true; changed;) {
        changed = false;
        for (let p0 = 0; p0 < cells; p0++) {
            if (!area0[p0] || s.isGoal(0, p0)) continue;
            for (let p1 = 0; p1 < cells; p1++) {
                if (!area1[p1] || p0 === p1 || s.isGoal(1, p1)) continue;
                for (let t = 0; t < 2; t++) {
                    const i = ((p0 * cells + p1) << 1) | t;
                    if (val[i]) continue;
                    const me = t === 0 ? p0 : p1, other = t === 0 ? p1 : p0;
                    const next = to => val[(t === 0 ? (to * cells + p1) << 1 | 1 : (p0 * cells + to) << 1)];
                    if (t === w) {
                        const k = sureMoves(me, other, p0, p1, buf);
                        for (let j = 0; j < k; j++) {
                            if (s.isGoal(t, buf[j]) || next(buf[j]) === -1) { val[i] = 1; changed = true; break; }
                        }
                    } else {
                        const k = mightMoves(me, other, buf);
                        if (!k) continue;          // no pawn move: the rules don't say, so never a loss
                        let lost = val[i ^ 1] === 1; // a pass (any fence) leaves w to move on the same squares
                        for (let j = 0; j < k && lost; j++) lost = !s.isGoal(t, buf[j]) && next(buf[j]) === 1;
                        if (lost) { val[i] = -1; changed = true; }
                    }
                }
            }
        }
    }
    return val;
}

// Pockets: regions with no goal square and no pawn, joined to the rest of the board by
// one square (their mouth) or not at all. A pawn outside them never needs their squares: a route that goes in must
// come back out through the mouth. So a free slot whose open ways all touch a pocket square (or that closes no open
// way) never changes a pawn move outside the pockets, never walls a pawn in, and stays legal whatever else is
// played, as long as it doesn't cross a slot outside this set. Those slots are Node Kayles on their own, a sum
// apart from the rest, so the search plays them as one Nim heap of their Grundy value (Sprague-Grundy: the winner
// copies its heap moves with real fences, and undoes any fence of the other side that raises the value). A pawn
// stepping into a pocket ends that, so the search leaves such lines to the race tables. Needs enough fences on both
// sides that they never run out (checked by the caller). Returns {ids, index, k, zone, low}, or null.
function pockets(s, blocked) {
    if (!W) return null;
    const {cells, cols, anchors, conflicts, slots} = s.shape, open = s.open, n = s.fences.length;
    const special = new Uint8Array(cells);
    for (let x = 0; x < cells; x++) if (s.rules.wins[x]) special[x] = 1;
    special[s.pos[0]] = special[s.pos[1]] = 1;
    const zone = new Uint8Array(cells), seen = new Int16Array(cells), queue = new Int16Array(cells), delta = [-cols, cols, -1, 1];
    for (let m = -1; m < cells; m++) {          // m = -1: regions joined to nothing
        seen.fill(0);
        if (m >= 0) seen[m] = 1;
        for (let start = 0; start < cells; start++) {
            if (seen[start]) continue;
            let tail = 1, found = special[start];
            queue[0] = start; seen[start] = 1;
            for (let head = 0; head < tail; head++) {
                const x = queue[head];
                for (let d = 0; d < 4; d++) {
                    if (!(open[x] & (1 << d)) || seen[x + delta[d]]) continue;
                    seen[x + delta[d]] = 1; queue[tail++] = x + delta[d]; found |= special[x + delta[d]];
                }
            }
            if (!found) for (let i = 0; i < tail; i++) zone[queue[i]] = 1;
        }
    }
    // Candidates: every open way the slot closes touches a pocket square.
    const inSet = new Uint8Array(n);
    for (let id = 0; id < n; id++) {
        if (blocked[id]) continue;
        const a = anchors[id], vertical = id >= slots, along = vertical ? cols : 1, across = vertical ? 1 : cols;
        const bit = vertical ? 8 : 2;
        let ok = true;
        for (const u of [a, a + along]) if ((open[u] & bit) && !zone[u] && !zone[u + across]) ok = false;
        inSet[id] = +ok;
    }
    // A free slot outside the set that crosses one in it drops that one, until none does.
    for (let changed = true; changed;) {
        changed = false;
        for (let id = 0; id < n; id++) {
            if (!inSet[id]) continue;
            for (let i = id * 3; i < id * 3 + 3; i++) {
                const o = conflicts[i];
                if (o >= 0 && !blocked[o] && !inSet[o]) { inSet[id] = 0; changed = true; break; }
            }
        }
    }
    const ids = [], index = new Int16Array(n).fill(-1);
    for (let id = 0; id < n; id++) if (inSet[id]) { index[id] = ids.length; ids.push(id); }
    if (!ids.length) return null;
    // A pawn may walk into a pocket none of these slots touch: nothing there depends on them. So the zone the search
    // leaves to the race tables is only the pockets (joined squares of the zone) that one of the slots touches.
    const group = new Int16Array(cells).fill(-1), touched = [];
    let groups = 0;
    for (let start = 0; start < cells; start++) {
        if (!zone[start] || group[start] >= 0) continue;
        let tail = 1;
        queue[0] = start; group[start] = groups;
        for (let head = 0; head < tail; head++) {
            const x = queue[head];
            for (let d = 0; d < 4; d++) {
                const y = x + delta[d];
                if (!(open[x] & (1 << d)) || !zone[y] || group[y] >= 0) continue;
                group[y] = groups; queue[tail++] = y;
            }
        }
        touched.push(0);
        groups++;
    }
    for (const id of ids) {
        const a = anchors[id], vertical = id >= slots, along = vertical ? cols : 1, across = vertical ? 1 : cols;
        const bit = vertical ? 8 : 2;
        for (const u of [a, a + along]) {
            if (!(open[u] & bit)) continue;
            for (const x of [u, u + across]) if (zone[x]) touched[group[x]] = 1;
        }
    }
    for (let x = 0; x < cells; x++) if (zone[x] && !touched[group[x]]) zone[x] = 0;
    const adj = ids.map(id => {
        const out = [];
        for (let i = id * 3; i < id * 3 + 3; i++) if (conflicts[i] >= 0 && index[conflicts[i]] >= 0) out.push(index[conflicts[i]]);
        return out;
    });
    let k;
    try {
        k = W.kayles(adj);
        k.value();
    } catch (e) {
        if (e instanceof RangeError) return null;
        throw e;
    }
    const c = s.clone();
    for (const id of ids) c.closeFence(id);
    return {ids, index, k, zone, low: c.open.slice()};
}

// The exact result for the side to move, or null when the search hits its cap (or the board is too big for it).
// Returns whether the mover wins, the engine move codes that win (all of them, or the first with first: true), and
// the nodes searched. limits: {maxNodes, timeMs, first, tables, split}.
function solve(state, limits = {}) {
    if (state.winner !== -1 || state.extra[0] || state.extra[1]) return null;
    const t0 = Date.now();
    let solver;
    try {
        solver = new Solver(state, limits);
    } catch (e) {
        if (e instanceof RangeError) return null;
        throw e;
    }
    let v;
    try {
        v = solver.solve(0);
    } catch (e) {
        if (e instanceof Limit) return null;
        throw e;
    }
    if (!v) return null;
    const wins = [];
    let complete = true;
    if (v === WIN) {
        if (limits.first) wins.push(solver.bestMove());
        else {
            // Every winning move, each proven on its own. A move the split search leaves unproven (its pockets'
            // heap can't follow a pawn into a pocket) gets a fresh search without the split, on what is left of the
            // cap. A cap keeps the moves proven so far, and complete says whether the list may miss some.
            const open = [];
            try {
                for (const move of solver.rootMoves()) {
                    const v = solver.moveValue(move);
                    if (v === WIN) wins.push(move);
                    else if (!v) open.push(move);
                }
            } catch (e) {
                if (!(e instanceof Limit)) throw e;
                complete = false;
            }
            const maxNodes = limits.maxNodes ?? 2e6, timeMs = limits.timeMs ?? Infinity;
            let used = solver.nodes;
            for (const move of complete ? open : []) {
                const child = state.clone();
                child.play(move);
                const r = child.winner !== -1 ? {moverWins: false, nodes: 0}
                    : maxNodes - used > 1000 ? solve(child, {maxNodes: maxNodes - used, timeMs: timeMs - (Date.now() - t0), first: true, split: false}) : null;
                if (!r) { complete = false; continue; }
                used += r.nodes;
                if (!r.moverWins) wins.push(move);
            }
            if (complete && open.length) wins.sort((a, b) => a - b);
            if (!wins.length) wins.push(solver.bestMove());
        }
    }
    return {moverWins: v === WIN, wins, complete, nodes: solver.nodes, ms: Date.now() - t0};
}

const api = {Solver, solve, raceTable, pockets, stuckMaps, WIN, LOSS};
if (node) module.exports = api;
else root.QExact = api;
})(typeof self !== "undefined" ? self : globalThis);
