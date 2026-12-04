"use strict";

(function (root) {
const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8;
const UNREACHED = 32767;
const shapes = new Map();
const layouts = new Array(2048);

function shape(rows, cols) {
    const key = rows * 32 + cols;
    if (shapes.has(key)) return shapes.get(key);
    const cells = rows * cols, stride = cols - 1, slots = (rows - 1) * stride;
    const open = new Uint8Array(cells);
    const anchors = new Int16Array(2 * slots);
    const conflicts = new Int16Array(2 * slots * 3).fill(-1);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        open[r * cols + c] = (r > 0 ? UP : 0) | (r < rows - 1 ? DOWN : 0) |
            (c > 0 ? LEFT : 0) | (c < cols - 1 ? RIGHT : 0);
        if (r === rows - 1 || c === cols - 1) continue;
        const h = r * stride + c, v = slots + h;
        anchors[h] = anchors[v] = r * cols + c;
        conflicts.set([v, c > 0 ? h - 1 : -1, c < stride - 1 ? h + 1 : -1], h * 3);
        conflicts.set([h, r > 0 ? v - stride : -1, r < rows - 2 ? v + stride : -1], v * 3);
    }
    const info = {rows, cols, cells, stride, slots, open, anchors, conflicts, delta: [-cols, cols, -1, 1]};
    shapes.set(key, info);
    return info;
}

// Use dimensions, since older saved or worker positions may carry the old compatibility flag.
function usesGeneric(game) {
    const rows = game.size ?? 9;
    return rows !== 9 || (game.width ?? rows) !== 9;
}

function toOriginalMove(move, rows, cols = rows) {
    const cells = rows * cols, slots = (rows - 1) * (cols - 1);
    if (move < cells) return [[Math.floor(move / cols), move % cols], null, null];
    const vertical = move >= cells + slots;
    const slot = move - cells - (vertical ? slots : 0);
    const anchor = [Math.floor(slot / (cols - 1)), slot % (cols - 1)];
    return vertical ? [null, null, anchor] : [null, anchor, null];
}

function fromOriginalMove([pawn, horizontal, vertical], rows, cols = rows) {
    if (pawn) return pawn[0] * cols + pawn[1];
    const [r, c] = horizontal || vertical;
    return rows * cols + (vertical ? (rows - 1) * (cols - 1) : 0) + r * (cols - 1) + c;
}

class State {
    constructor() {
        this.generic = true;
        this.pos = new Int16Array(2);
        this.wallsLeft = new Int16Array(2);
        this.extra = new Uint8Array(2);
        this.turn = 0;
        this.winner = -1;
        this.hash = 0;
        this.layout = null;
    }

    static fromOriginal(game) {
        const s = new State(), rows = game.size, cols = game.width ?? rows;
        s.setShape(shape(rows, cols));
        const {cells, slots, stride} = s.shape;
        const goals = [], wins = new Uint8Array(cells);
        for (const [i, pawn] of game.board.pawns.entries()) {
            s.pos[i] = pawn.position.row * cols + pawn.position.col;
            s.wallsLeft[i] = pawn.numberOfLeftWalls;
            goals[i] = pawn.goals ? pawn.goals.map(([r, c]) => r * cols + c).sort((a, b) => a - b)
                : Array.from({length: cols}, (_, c) => pawn.goalRow * cols + c);
            for (const cell of goals[i]) wins[cell] |= 1 << i;
        }
        s.rules = {goals, wins, key: `${rows}x${cols}:${goals[0]}:${goals[1]}`};
        s.turn = game.turn ?? game._turn;
        s.winner = game.winner?.index ?? -1;
        s.extra.set(game.extraMoves ?? [0, 0]);
        s.open.set(s.shape.open);
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            const cell = r * cols + c;
            if (r < rows - 1 && !game.openWays.upDown[r][c]) {
                s.open[cell] &= ~DOWN;
                s.open[cell + cols] &= ~UP;
            }
            if (c < cols - 1 && !game.openWays.leftRight[r][c]) {
                s.open[cell] &= ~RIGHT;
                s.open[cell + 1] &= ~LEFT;
            }
            if (r === rows - 1 || c === cols - 1) continue;
            const slot = r * stride + c;
            for (const [offset, side] of [[0, "horizontal"], [slots, "vertical"]]) {
                const id = offset + slot;
                s.fences[id] = game.board.walls[side][r][c] ? 2 : Number(!game.validNextWalls[side][r][c]);
                if (s.fences[id] === 2) s.hash ^= fenceHash(id);
            }
        }
        return s;
    }

    setShape(info) {
        if (this.shape === info) return;
        this.shape = info;
        this.H0 = info.cells;
        this.V0 = info.cells + info.slots;
        this.numMoves = this.V0 + info.slots;
        this.open = new Uint8Array(info.cells);
        this.fences = new Uint8Array(2 * info.slots);
        this.queue = new Int16Array(info.cells);
        this.seen = new Uint16Array(info.cells);
        this.stamp = 0;
        this.cut = new Uint8Array(this.fences.length);
        this.nearPath = new Uint8Array(this.shape.cells);
        this.candidates = [];
    }

    copyFrom(other) {
        this.setShape(other.shape);
        this.rules = other.rules;
        this.pos.set(other.pos);
        this.wallsLeft.set(other.wallsLeft);
        this.extra.set(other.extra);
        this.turn = other.turn;
        this.winner = other.winner;
        this.open.set(other.open);
        this.fences.set(other.fences);
        this.hash = other.hash;
        this.layout = other.layout;
    }

    clone() {
        const copy = new State();
        copy.copyFrom(this);
        return copy;
    }

    samePosition(other) {
        return this.turn === other.turn && this.winner === other.winner && this.rules.key === other.rules.key &&
            this.pos.every((p, i) => p === other.pos[i] && this.extra[i] === other.extra[i] && this.wallsLeft[i] === other.wallsLeft[i]) &&
            this.hash === other.hash && this.fences.every((f, i) => f === other.fences[i]) &&
            this.open.every((bits, i) => bits === other.open[i]);
    }

    get toMove() { return this.turn & 1; }

    isGoal(p, cell) { return (this.rules.wins[cell] & (1 << p)) !== 0; }

    pawnMoves(out) {
        const p = this.toMove, cell = this.pos[p], other = this.pos[p ^ 1];
        const {open} = this, {delta} = this.shape;
        let count = 0;
        for (let d = 0; d < 4; d++) {
            const bit = 1 << d;
            if (!(open[cell] & bit)) continue;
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

    nextTurn() {
        const p = this.toMove;
        if (this.winner === -1 && this.extra[p] > 0) {
            this.extra[p]--;
            this.turn += 2;
        } else this.turn++;
    }

    movePawn(cell) {
        const p = this.toMove;
        this.pos[p] = cell;
        if (this.isGoal(p, cell)) this.winner = p;
        this.nextTurn();
    }

    play(move) {
        if (move < this.H0) { this.movePawn(move); return; }
        const id = move - this.H0, {conflicts} = this.shape;
        this.closeFence(id);
        this.fences[id] = 2;
        for (let i = id * 3; i < id * 3 + 3; i++) {
            if (conflicts[i] >= 0) this.fences[conflicts[i]] = 1;
        }
        this.hash ^= fenceHash(id);
        this.layout = null;
        this.wallsLeft[this.toMove]--;
        this.nextTurn();
    }

    closeFence(id) {
        const {cols, slots, anchors} = this.shape, a = anchors[id];
        const vertical = id >= slots;
        const along = vertical ? cols : 1, across = vertical ? 1 : cols;
        const b = a + along, c = a + across, d = b + across;
        const open = this.open;
        const before = open[a] | (open[b] << 4) | (open[c] << 8) | (open[d] << 12);
        const forward = vertical ? RIGHT : DOWN, back = vertical ? LEFT : UP;
        open[a] &= ~forward; open[b] &= ~forward; open[c] &= ~back; open[d] &= ~back;
        return before;
    }

    restoreFence(id, before) {
        const {cols, slots, anchors} = this.shape, a = anchors[id];
        const vertical = id >= slots;
        const along = vertical ? cols : 1, across = vertical ? 1 : cols;
        this.open[a] = before & 15;
        this.open[a + along] = (before >> 4) & 15;
        this.open[a + across] = (before >> 8) & 15;
        this.open[a + along + across] = before >> 12;
    }

    distanceMap(p) {
        let layout = this.layout;
        if (!layout) {
            const i = (this.hash ^ Math.imul(this.shape.cells, 0x85ebca6b)) & (layouts.length - 1);
            layout = layouts[i];
            // Verify the edges too, since barriers and fences can share an edge.
            if (!layout || layout.hash !== this.hash || layout.rules !== this.rules.key ||
                !this.open.every((bits, j) => bits === layout.open[j])) {
                layout = {hash: this.hash, rules: this.rules.key, open: this.open.slice(), maps: [null, null]};
                layouts[i] = layout;
            }
            this.layout = layout;
        }
        return layout.maps[p] ?? (layout.maps[p] = this.buildDistanceMap(p));
    }

    buildDistanceMap(p) {
        const {queue, open} = this, {cols, cells} = this.shape;
        const dist = new Int16Array(cells).fill(UNREACHED);
        let tail = 0;
        for (const cell of this.rules.goals[p]) { dist[cell] = 0; queue[tail++] = cell; }
        for (let head = 0; head < tail; head++) {
            const cell = queue[head], next = dist[cell] + 1, bits = open[cell];
            if ((bits & UP) && dist[cell - cols] === UNREACHED) { dist[cell - cols] = next; queue[tail++] = cell - cols; }
            if ((bits & DOWN) && dist[cell + cols] === UNREACHED) { dist[cell + cols] = next; queue[tail++] = cell + cols; }
            if ((bits & LEFT) && dist[cell - 1] === UNREACHED) { dist[cell - 1] = next; queue[tail++] = cell - 1; }
            if ((bits & RIGHT) && dist[cell + 1] === UNREACHED) { dist[cell + 1] = next; queue[tail++] = cell + 1; }
        }
        return dist;
    }

    distMap(p, out) {
        const map = this.distanceMap(p);
        for (let i = 0; i < map.length; i++) out[i] = map[i] === UNREACHED ? Infinity : map[i];
        return out;
    }

    dist(p) { return this.distanceMap(p)[this.pos[p]]; }

    // If the old shortest path was cut, look for another before searching the whole board.
    distanceWithClosedFence(p, map) {
        const {open, queue, seen} = this, {delta} = this.shape;
        const start = this.pos[p], wanted = map[start], goalBit = 1 << p;
        const {wins} = this.rules;
        if (wanted === 0) return 0;
        for (let shortest of [true, false]) {
            if (++this.stamp === 65536) { seen.fill(0); this.stamp = 1; }
            const stamp = this.stamp;
            seen[start] = stamp;
            queue[0] = start;
            let tail = 1, end = 1, steps = 1;
            for (let head = 0; head < tail; head++) {
                const cell = queue[head], bits = open[cell];
                for (let d = 0; d < 4; d++) {
                    const next = cell + delta[d];
                    if (!(bits & (1 << d)) || seen[next] === stamp || (shortest && map[next] !== map[cell] - 1)) continue;
                    if (wins[next] & goalBit) return steps;
                    seen[next] = stamp;
                    queue[tail++] = next;
                }
                if (head + 1 === end) { end = tail; steps++; }
            }
        }
        return UNREACHED;
    }

    // Each shortest path is a witness. A fence missing it leaves that distance unchanged.
    markPath(p, bit, markNearby) {
        const {cols, rows, slots, stride, delta} = this.shape, map = this.distanceMap(p);
        let a = this.pos[p];
        if (markNearby) this.nearPath[a] = 1;
        while (map[a] > 0 && map[a] !== UNREACHED) {
            const bits = this.open[a];
            for (let d = 0; d < 4; d++) {
                const b = a + delta[d];
                if (!(bits & (1 << d)) || map[b] !== map[a] - 1) continue;
                const cell = Math.min(a, b), r = Math.floor(cell / cols), c = cell % cols;
                const h = r * stride + c;
                if (d < 2) {
                    if (c < cols - 1) this.cut[h] |= bit;
                    if (c > 0) this.cut[h - 1] |= bit;
                } else {
                    if (r < rows - 1) this.cut[h + slots] |= bit;
                    if (r > 0) this.cut[h + slots - stride] |= bit;
                }
                a = b;
                if (markNearby) this.nearPath[a] = 1;
                break;
            }
        }
    }

    markPaths(markNearby = false) {
        this.cut.fill(0);
        if (markNearby) this.nearPath.fill(0);
        this.markPath(0, 1, markNearby);
        this.markPath(1, 2, markNearby);
    }

    fenceDistances(id, distances) {
        const map0 = this.distanceMap(0), map1 = this.distanceMap(1), cut = this.cut[id];
        distances[0] = map0[this.pos[0]]; distances[1] = map1[this.pos[1]];
        if (cut === 0) return true;
        const before = this.closeFence(id);
        if (cut & 1) distances[0] = this.distanceWithClosedFence(0, map0);
        if (cut & 2) distances[1] = this.distanceWithClosedFence(1, map1);
        this.restoreFence(id, before);
        return distances[0] !== UNREACHED && distances[1] !== UNREACHED;
    }

    canPlay(move) {
        if (!Number.isInteger(move) || move < 0 || move >= this.numMoves || this.winner !== -1) return false;
        if (move < this.H0) {
            const pawns = new Int16Array(8);
            const count = this.pawnMoves(pawns);
            return pawns.subarray(0, count).includes(move);
        }
        const id = move - this.H0;
        if (this.wallsLeft[this.toMove] <= 0 || this.fences[id]) return false;
        this.markPaths();
        return this.fenceDistances(id, [0, 0]);
    }

    // Keep fences touching either path, fences around the pawns, and a few quiet setups.
    wallCandidates(prune) {
        const {cols, anchors} = this.shape, {candidates, nearPath} = this;
        candidates.length = 0;
        this.markPaths(prune);
        const mine = this.pos[this.toMove], other = this.pos[this.toMove ^ 1];
        const mr = Math.floor(mine / cols), mc = mine % cols;
        const or = Math.floor(other / cols), oc = other % cols;
        for (let i = 0; i < this.fences.length; i++) {
            if (this.fences[i]) continue;
            const a = anchors[i];
            if (prune && !(nearPath[a] | nearPath[a + 1] | nearPath[a + cols] | nearPath[a + cols + 1])) {
                const r = Math.floor(a / cols), c = a % cols;
                if (Math.abs(r - mr) + Math.abs(c - mc) > 2 && Math.abs(r - or) + Math.abs(c - oc) > 3 &&
                    (fenceHash(i) >>> 0) % 83 !== 0) continue;
            }
            candidates.push(i);
        }
        return candidates;
    }
}

function fenceHash(id) {
    return Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(id + 1, id + 27);
}

const api = {State, usesGeneric, toOriginalMove, fromOriginalMove};
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.QEngineAny = api;
})(typeof self !== "undefined" ? self : globalThis);
