"use strict";
// Exact win/loss solver for a saved game's late positions (advisor scratch, Fable 5.2, 2026-12-04).
// Depth-first search over every legal move (pawn moves with jumps, and every legal fence), with a table of proven
// positions. A position repeated on the current line is scored "unknown" and never stored, so every stored
// win or loss is a real proof. Rules come from engine-any.js (pawnMoves, closeFence) so they match the bot's.
//   node harness/advisor/exact.js <game.json> <fromPly> [toPly] [maxNodes]
// Walks from fromPly down to toPly and prints who wins each position with best play.
const path = require("path");
const A = require("../../src/js/analysis.js");
const Any = require("../../src/js/engine-any.js");
const {Game} = require("../map-start.js").loadReferee(path.join(__dirname, "../../src/js"));

const WIN = 1, LOSS = 2, BUSY = 3;          // for the side to move
class Solver {
    constructor(state, bits = 24) {
        const s = this.s = state.clone();
        const {rows, cols, cells, slots, conflicts} = s.shape;
        this.n = 2 * slots;
        if (this.n > 80 || cells > 64) throw new Error("board too big for this key");
        this.blocked = new Uint8Array(this.n);          // 0 = free; counts placed + conflicts
        for (let i = 0; i < this.n; i++) if (s.fences[i]) this.blocked[i] = 100;
        this.key = new Uint32Array(3);                  // fences placed since the root (80 bits) + pawns + turn
        this.goal = [s.rules.goals[0], s.rules.goals[1]];
        this.walls = [s.wallsLeft[0], s.wallsLeft[1]];
        this.turn = s.toMove;
        this.mask = (1 << bits) - 1;
        this.k0 = new Uint32Array(1 << bits); this.k1 = new Uint32Array(1 << bits); this.k2 = new Uint32Array(1 << bits);
        this.val = new Uint8Array(1 << bits);
        this.kw = new Uint16Array(1 << bits);           // fences left (two positions with the same fences can differ here)
        this.used = 0; this.nodes = 0; this.maxNodes = Infinity;
        this.dist = [new Int16Array(cells), new Int16Array(cells)];
        this.queue = new Int16Array(cells);
        this.seen = new Uint8Array(cells);
        this.moveBufs = [];
        this.best = -1;
        this.root0 = s.pos[0]; this.root1 = s.pos[1]; this.order = false;
    }
    slot() {
        const k = this.key, p = this.s.pos;
        const k2 = (k[2] & 0xffff) | (p[0] << 16) | (p[1] << 22) | (this.turn << 28);
        let h = Math.imul(k[0] ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(k[1] + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(k2 ^ 0x165667b1, 0x27d4eb2f);
        h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13;
        let i = h & this.mask;
        // Stored keys are offset by one in k2's top bit so an empty slot (all zero) never matches.
        const tag = (k2 | 0x80000000) >>> 0;
        while (this.k2[i] !== 0) {
            if (this.k2[i] === tag && this.k0[i] === k[0] && this.k1[i] === k[1] && this.kw[i] === (this.walls[0] | (this.walls[1] << 8))) return i;
            i = (i + 1) & this.mask;
        }
        this.tag = tag;
        return ~i;
    }
    bfs(p) {    // distance to p's goal from every cell
        const {open} = this.s, {cols} = this.s.shape, dist = this.dist[p], q = this.queue;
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
    }
    reaches(p) {    // can p still reach its goal
        const {open, pos, rules} = this.s, {cols} = this.s.shape, q = this.queue, seen = this.seen, bit = 1 << p;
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
    // Legal fences for the side to move. Returns count; ids in out.
    fenceMoves(out) {
        const s = this.s;
        if (this.walls[this.turn] <= 0) return 0;
        let count = 0;
        for (let id = 0; id < this.n; id++) {
            if (this.blocked[id]) continue;
            const before = s.closeFence(id);
            const ok = this.reaches(0) && this.reaches(1);
            s.restoreFence(id, before);
            if (ok) out[count++] = id;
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
    // Value for the side to move: WIN, LOSS, or 0 when it hangs on a repeated position.
    solve(depth) {
        const at = this.slot();
        if (at >= 0) { const v = this.val[at]; return v === BUSY ? 0 : v; }
        if (++this.nodes > this.maxNodes) throw new Error("node limit");
        const s = this.s, me = this.turn, pos = s.pos, mine = pos[me];
        const buf = this.moveBufs[depth] || (this.moveBufs[depth] = {pawn: new Int16Array(8), fence: new Int16Array(this.n)});
        s.turn = me;
        const pawns = s.pawnMoves(buf.pawn);
        for (let i = 0; i < pawns; i++) if (s.rules.wins[buf.pawn[i]] & (1 << me)) { this.store(~at, WIN); if (!depth) this.best = buf.pawn[i]; return WIN; }
        // Mark this position as on the current line.
        const here = ~at;
        this.k0[here] = this.key[0]; this.k1[here] = this.key[1]; this.k2[here] = this.tag; this.val[here] = BUSY; this.used++;
        this.kw[here] = this.walls[0] | (this.walls[1] << 8);
        const k0 = this.key[0], k1 = this.key[1], tag = this.tag;
        // Order: pawn steps toward the goal first when ahead in the race, else fences first.
        this.bfs(me);
        // A copy: the searches below rerun bfs(me) into this.dist[me], and a clobbered map made the two pawn passes
        // skip some moves, so a position could be called lost without trying them all (found 2026-12-06 by solve-map.js).
        const dm = this.dist[me].slice();
        const myDist = dm[mine];
        let unknown = false, result = LOSS;
        const tryPawn = forwardOnly => {
            for (let i = 0; i < pawns; i++) {
                const to = buf.pawn[i];
                if ((dm[to] < myDist) !== forwardOnly) continue;
                pos[me] = to; this.turn = me ^ 1;
                const v = this.solve(depth + 1);
                pos[me] = mine; this.turn = me;
                if (v === LOSS) { if (!depth) this.best = to; return true; }
                if (v === 0) unknown = true;
            }
            return false;
        };
        const tryFences = () => {
            const count = this.fenceMoves(buf.fence);
            if (this.order && pos[0] === this.root0 && pos[1] === this.root1) this.sortByWait(buf.fence, count);
            for (let i = 0; i < count; i++) {
                const id = buf.fence[i];
                const before = s.closeFence(id);
                this.place(id, 1); this.turn = me ^ 1;
                const v = this.solve(depth + 1);
                this.turn = me; this.place(id, -1);
                s.restoreFence(id, before);
                if (v === LOSS) { if (!depth) this.best = s.H0 + id; return true; }
                if (v === 0) unknown = true;
            }
            return false;
        };
        const waitFirst = this.order && pos[0] === this.root0 && pos[1] === this.root1;
        if (waitFirst ? tryFences() || tryPawn(true) || tryPawn(false) : tryPawn(true) || tryFences() || tryPawn(false)) result = WIN;
        else if (unknown) result = 0;
        // Find this position's slot again (the table only grows, and linear probing keeps earlier slots in place).
        if (result === 0) { this.val[here] = 0; this.k2[here] = 1; /* tombstone: taken but matches nothing */ }
        else this.val[here] = result;
        return result;
    }
    // Put the fences that leave the waiting game at Grundy 0 first (see kayles.js).
    sortByWait(ids, count) {
        const {conflicts} = this.s.shape, index = this.index || (this.index = new Int16Array(this.n));
        index.fill(-1);
        for (let i = 0; i < count; i++) index[ids[i]] = i;
        const adj = [];
        for (let i = 0; i < count; i++) { const out = []; for (let j = ids[i] * 3; j < ids[i] * 3 + 3; j++) { const o = conflicts[j]; if (o >= 0 && index[o] >= 0) out.push(index[o]); } adj.push(out); }
        const k = require("./kayles.js").solver(adj), [lo, hi] = k.all();
        const scored = [];
        for (let i = 0; i < count; i++) scored.push([k.after(lo, hi, i), ids[i]]);
        scored.sort((a, b) => a[0] - b[0]);
        for (let i = 0; i < count; i++) ids[i] = scored[i][1];
    }
    store(i, v) { this.k0[i] = this.key[0]; this.k1[i] = this.key[1]; this.k2[i] = this.tag; this.kw[i] = this.walls[0] | (this.walls[1] << 8); this.val[i] = v; this.used++; }
}

if (require.main === module) {
    // order = 1 tries the fences that win the waiting game first (same answers, far fewer nodes).
    const [file, from, to = from, maxNodes = 5e7, order = 0, bits = 24] = process.argv.slice(2);
    const record = require(path.resolve(file)), positions = A.replay(record, Game);
    const rows = positions[0].size, cols = positions[0].width;
    const name = code => A.notation(Any.toOriginalMove(code, rows, cols), rows);
    for (let ply = +from; ply >= +to; ply--) {
        const state = Any.State.fromOriginal(positions[ply]);
        if (state.winner !== -1) { console.log(`ply ${ply}: over`); continue; }
        const solver = new Solver(state, +bits); solver.maxNodes = +maxNodes; solver.order = !!+order;
        const t0 = Date.now();
        let v;
        try { v = solver.solve(0); } catch (e) { console.log(`ply ${ply}: ${e.message} after ${solver.nodes} nodes, ${((Date.now() - t0) / 1000).toFixed(1)}s`); break; }
        const mover = positions[ply].pawnOfTurn.isHumanPlayer ? "he" : "bot";
        const played = record.moves[ply] ? A.notation(record.moves[ply].move, rows) : "-";
        console.log(`ply ${ply}: ${mover} to move ${v === WIN ? "WINS" : v === LOSS ? "LOSES" : "unknown"}` +
            `${v === WIN ? " with " + name(solver.best) : ""} (played ${played}); ${solver.nodes} nodes, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }
}
module.exports = {Solver, WIN, LOSS};
