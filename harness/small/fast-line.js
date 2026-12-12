"use strict";
/*
 * src/js/best-line.js with a faster table builder, for small far-row boards with a few fences left in hand.
 * Only layer() is replaced. The values, the move list, the defense rule and the line are the app's own code.
 * With its default cache of 20,000 layers best-line.js takes minutes for 4 fences in hand on 6x6, because it keeps
 * starting over. This takes seconds, and its tables are half the size.
 *
 * One instance serves one puzzle: every state it sees must come from the first one by pawn moves and added fences.
 * harness/small/check-fast-line.js compares it with plain best-line.js, entry by entry.
 */
const path = require("node:path");
const {BestLine} = require(path.resolve(__dirname, "../../src/js/best-line.js"));

const NONE = 127;       // not a position: shared square, a pawn already home, or walled in

class FastLine extends BestLine {
    frame(state) {
        const {rows, cols, cells, conflicts, slots, anchors} = state.shape;
        const root = {rows, cols, cells, conflicts, anchors, slots, open: Uint8Array.from(state.open),
            fences: Uint8Array.from(state.fences), placed: 0};
        for (let id = 0; id < root.fences.length; id++) if (root.fences[id] === 2) root.placed++;
        root.goal = [0, 1].map(p => Uint8Array.from({length: cells}, (_, c) => state.isGoal(p, c) ? 1 : 0));
        this.root = root;
        this.tables = new Map();
        const n = cells * cells * 2;
        this.winF = new Int16Array(n);
        this.lossF = new Int16Array(n);
        this.count = new Int16Array(n);
        this.maxChild = new Int16Array(n);
        this.drawF = new Uint8Array(n);
        this.hasMove = new Uint8Array(n);
        this.queue = new Int16Array(cells);
        return root;
    }

    layer(state) {
        const root = this.root || this.frame(state);
        const added = [];
        for (let id = 0; id < state.fences.length; id++) {
            if (state.fences[id] === 2 && root.fences[id] !== 2) added.push(id);
        }
        return this.table(added, state.wallsLeft[0], state.wallsLeft[1]).val;
    }

    // added: fence ids put down since the root, ascending. w0, w1: fences each side still holds.
    table(added, w0, w1) {
        const key = String.fromCharCode(w0, w1, ...added);
        let entry = this.tables.get(key);
        if (entry) return entry;
        const {rows, cols, cells, slots, anchors, conflicts, goal} = this.root;
        const open = Uint8Array.from(this.root.open), taken = Uint8Array.from(this.root.fences);
        for (const id of added) {
            const v = id >= slots, a = anchors[id], along = v ? cols : 1, across = v ? 1 : cols;
            const forward = v ? 8 : 2, back = v ? 4 : 1;
            open[a] &= ~forward; open[a + along] &= ~forward;
            open[a + across] &= ~back; open[a + along + across] &= ~back;
            taken[id] = 2;
            for (let i = id * 3; i < id * 3 + 3; i++) if (conflicts[i] >= 0 && !taken[conflicts[i]]) taken[conflicts[i]] = 1;
        }
        const delta = [-cols, cols, -1, 1];
        const reach = goal.map(g => this.reach(g, open, delta));

        // Fence moves first: they read layouts one fence deeper.
        const children = [];
        if (w0 > 0 || w1 > 0) {
            for (let id = 0; id < taken.length; id++) {
                if (taken[id]) continue;
                const next = added.concat(id).sort((a, b) => a - b);
                if (w0 > 0) children.push({side: 0, entry: this.table(next, w0 - 1, w1)});
                if (w1 > 0) children.push({side: 1, entry: this.table(next, w0, w1 - 1)});
            }
        }

        const n = cells * cells * 2, val = new Int8Array(n);
        const {winF, lossF, count, maxChild, drawF, hasMove} = this;
        winF.fill(999); lossF.fill(0); count.fill(0); maxChild.fill(0); drawF.fill(0); hasMove.fill(0);
        for (let p0 = 0; p0 < cells; p0++) {
            for (let p1 = 0; p1 < cells; p1++) {
                if (p0 === p1 || goal[0][p0] || goal[1][p1] || !reach[0][p0] || !reach[1][p1]) {
                    const i = (p0 * cells + p1) * 2;
                    val[i] = NONE; val[i + 1] = NONE;
                }
            }
        }
        for (const {side, entry: child} of children) {
            const next = child.val, [r0, r1] = child.reach;
            for (let p0 = 0; p0 < cells; p0++) {
                if (!r0[p0]) continue;
                for (let p1 = 0, i = p0 * cells * 2 + side; p1 < cells; p1++, i += 2) {
                    if (!r1[p1] || val[i] === NONE) continue;
                    const v = next[i ^ 1];
                    if (v === NONE) continue;
                    hasMove[i] = 1;
                    if (v < 0) { if (1 - v < winF[i]) winF[i] = 1 - v; }
                    else if (v > 0) { if (v + 1 > lossF[i]) lossF[i] = v + 1; }
                    else drawF[i] = 1;
                }
            }
        }

        // Neighbors of each square, and every pawn move for pawns side by side.
        const nb = new Int8Array(cells * 4), deg = new Uint8Array(cells);
        for (let c = 0; c < cells; c++) {
            for (let d = 0; d < 4; d++) if (open[c] & (1 << d)) nb[c * 4 + deg[c]++] = c + delta[d];
        }
        const buf = new Int8Array(8);
        const pawnMoves = (from, other) => {
            let k = 0;
            for (let d = 0; d < 4; d++) {
                const bit = 1 << d;
                if (!(open[from] & bit)) continue;
                const to = from + delta[d];
                if (to !== other) buf[k++] = to;
                else if (open[other] & bit) buf[k++] = other + delta[d];
                else {
                    const across = d < 2 ? 2 : 0;
                    if (open[other] & (1 << across)) buf[k++] = other + delta[across];
                    if (open[other] & (2 << across)) buf[k++] = other + delta[across + 1];
                }
            }
            return k;
        };
        const buckets = [];
        const push = (ply, i) => (buckets[ply] || (buckets[ply] = [])).push(i);
        for (let t = 0; t < 2; t++) {
            for (let me = 0; me < cells; me++) {
                let plain = 0, home = false;
                for (let x = 0; x < deg[me]; x++) {
                    if (goal[t][nb[me * 4 + x]]) home = true;
                    else plain++;
                }
                for (let other = 0; other < cells; other++) {
                    const i = t === 0 ? (me * cells + other) * 2 : (other * cells + me) * 2 + 1;
                    if (val[i] === NONE) continue;
                    let beside = false;
                    for (let x = 0; x < deg[me]; x++) if (nb[me * 4 + x] === other) beside = true;
                    if (!beside) {
                        count[i] = plain;
                        if (home) winF[i] = 1;
                        if (deg[me]) hasMove[i] = 1;
                        continue;
                    }
                    const moves = pawnMoves(me, other);
                    for (let m = 0; m < moves; m++) {
                        if (goal[t][buf[m]]) winF[i] = 1;
                        else count[i]++;
                    }
                    if (moves) hasMove[i] = 1;
                }
            }
        }
        for (let i = 0; i < n; i++) {
            if (val[i] === NONE) continue;
            if (winF[i] !== 999) push(winF[i], i);
            else if (!count[i] && hasMove[i] && !drawF[i]) push(lossF[i], i);
        }

        // A position with a pawn move into one just solved at this ply.
        const link = (j, childWins, ply) => {
            if (val[j]) return;
            if (!childWins) { push(ply + 1, j); return; }
            count[j]--;
            if (ply + 1 > maxChild[j]) maxChild[j] = ply + 1;
            if (!count[j] && winF[j] === 999 && !drawF[j]) push(Math.max(maxChild[j], lossF[j]), j);
        };
        for (let ply = 1; ply < buckets.length; ply++) {
            const now = buckets[ply];
            if (!now) continue;
            if (ply > 125) throw new RangeError("distance over 125 plies");
            const win = ply % 2 === 1;
            for (let q = 0; q < now.length; q++) {
                const i = now[q];
                if (val[i]) continue;
                val[i] = win ? ply : -ply;
                const s = 1 - (i & 1);                          // who moved into this position
                const pair = i >> 1, p1 = pair % cells, p0 = (pair - p1) / cells;
                const moved = s === 0 ? p0 : p1, still = s === 0 ? p1 : p0;
                let beside = false;
                for (let x = 0; x < deg[still]; x++) if (nb[still * 4 + x] === moved) beside = true;
                for (let x = 0; x < deg[moved]; x++) {
                    const me = nb[moved * 4 + x];
                    if (me !== still) link(s === 0 ? (me * cells + p1) * 2 : (p0 * cells + me) * 2 + 1, win, ply);
                }
                if (!beside) continue;
                for (let x = 0; x < deg[still]; x++) {          // jumps over the other pawn that land here
                    const me = nb[still * 4 + x];
                    if (me === moved) continue;
                    const moves = pawnMoves(me, still);
                    for (let m = 0; m < moves; m++) {
                        if (buf[m] !== moved) continue;
                        link(s === 0 ? (me * cells + p1) * 2 : (p0 * cells + me) * 2 + 1, win, ply);
                        break;
                    }
                }
            }
        }
        entry = {val, reach};
        this.tables.set(key, entry);
        return entry;
    }

    // Squares that still have a way to the goal.
    reach(goal, open, delta) {
        const seen = new Uint8Array(goal), queue = this.queue;
        let tail = 0;
        for (let c = 0; c < goal.length; c++) if (goal[c]) queue[tail++] = c;
        for (let head = 0; head < tail; head++) {
            const c = queue[head];
            for (let d = 0; d < 4; d++) {
                if (!(open[c] & (1 << d))) continue;
                const next = c + delta[d];
                if (!seen[next]) { seen[next] = 1; queue[tail++] = next; }
            }
        }
        return seen;
    }
}

module.exports = {FastLine, NONE};
