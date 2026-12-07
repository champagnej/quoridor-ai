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
    const edgeFences = new Int16Array(4 * cells).fill(-1);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const cell = r * cols + c;
        open[cell] = (r > 0 ? UP : 0) | (r < rows - 1 ? DOWN : 0) |
            (c > 0 ? LEFT : 0) | (c < cols - 1 ? RIGHT : 0);
        const edge = cell * 4, slot = r * stride + c;
        if (r < rows - 1) {
            if (c < cols - 1) edgeFences[edge] = slot;
            if (c > 0) edgeFences[edge + 1] = slot - 1;
        }
        if (c < cols - 1) {
            if (r < rows - 1) edgeFences[edge + 2] = slots + slot;
            if (r > 0) edgeFences[edge + 3] = slots + slot - stride;
        }
        if (r === rows - 1 || c === cols - 1) continue;
        const h = r * stride + c, v = slots + h;
        anchors[h] = anchors[v] = r * cols + c;
        conflicts.set([v, c > 0 ? h - 1 : -1, c < stride - 1 ? h + 1 : -1], h * 3);
        conflicts.set([h, r > 0 ? v - stride : -1, r < rows - 2 ? v + stride : -1], v * 3);
    }
    const info = {rows, cols, cells, stride, slots, open, anchors, conflicts, edgeFences, delta: [-cols, cols, -1, 1]};
    shapes.set(key, info);
    return info;
}

// Use dimensions, since older saved or worker positions may carry the old compatibility flag.
function usesGeneric(game) {
    const rows = game.size ?? 9;
    if (rows !== 9 || (game.width ?? rows) !== 9) return true;
    // 9x9 with its own goal squares, like Control the center: the learned 9x9 net only knows far-row goals and
    // fenced its own back row there, so these maps use the any-size bot (his ask, 2026-12-04).
    return !!game.board?.pawns?.some(pawn => pawn.goals);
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
        const goals = [], detour = [], wins = new Uint8Array(cells);
        const color = cell => (cell % cols + Math.floor(cell / cols)) & 1;
        for (const [i, pawn] of game.board.pawns.entries()) {
            s.pos[i] = pawn.position.row * cols + pawn.position.col;
            s.wallsLeft[i] = pawn.numberOfLeftWalls;
            goals[i] = pawn.goals ? pawn.goals.map(([r, c]) => r * cols + c).sort((a, b) => a - b)
                : Array.from({length: cols}, (_, c) => pawn.goalRow * cols + c);
            detour[i] = goals[i].every(cell => color(cell) === color(goals[i][0])) ? 2 : 1;
            for (const cell of goals[i]) wins[cell] |= 1 << i;
        }
        s.rules = {goals, detour, wins, hasBarriers: game.barriers?.length > 0, key: `${rows}x${cols}:${goals[0]}:${goals[1]}`};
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
        this.pathQueue = new Int16Array(info.cells);
        this.pathSeen = new Uint8Array(info.cells);
        this.attackFences = new Uint8Array(this.fences.length);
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
                layout = {hash: this.hash, rules: this.rules.key, open: this.open.slice(), maps: [null, null], attack: null};
                layouts[i] = layout;
            }
            this.layout = layout;
        }
        return layout.maps[p] ?? (layout.maps[p] = this.buildDistanceMap(p));
    }

    buildDistanceMap(p, into = null) {
        const {queue, open} = this, {cols, cells} = this.shape;
        const dist = into ? into.fill(UNREACHED) : new Int16Array(cells).fill(UNREACHED);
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
    distanceWithClosedFence(p, map, alreadyCut = false) {
        const {open, queue, seen} = this, {delta} = this.shape;
        const start = this.pos[p], wanted = map[start], goalBit = 1 << p;
        const {wins} = this.rules;
        if (wanted === 0) return 0;
        for (let shortest = !alreadyCut; ; shortest = false) {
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
            if (!shortest) return UNREACHED;
        }
    }

    // If both edges can go around the end of the fence, neither pawn can be cut off.
    hasLocalDetour(id) {
        const {cols, slots, anchors} = this.shape, {open} = this;
        const vertical = id >= slots, a = anchors[id];
        const along = vertical ? cols : 1, across = vertical ? 1 : cols;
        const back = vertical ? UP : LEFT, forward = vertical ? DOWN : RIGHT;
        const crossing = vertical ? RIGHT : DOWN, b = a + along, c = a + across, d = b + across;
        const before = (open[a] & open[c] & back) && (open[a - along] & crossing);
        const after = (open[b] & open[d] & forward) && (open[b + along] & crossing);
        const between = open[a] & open[c] & forward;
        return (!(open[a] & crossing) || before || (between && after)) &&
            (!(open[b] & crossing) || after || (between && before));
    }

    attackGain(p, id, map, otherMap, minimum) {
        if (minimum && this.hasLocalDetour(id)) return minimum;
        const before = this.closeFence(id);
        const dist = this.distanceWithClosedFence(p, map, minimum > 0);
        const other = p ^ 1;
        const gain = dist - map[this.pos[p]];
        const legal = gain > 0 && dist !== UNREACHED &&
            (!(this.cut[id] & (1 << other)) || this.distanceWithClosedFence(other, otherMap) !== UNREACHED);
        this.restoreFence(id, before);
        return legal ? gain : 0;
    }

    // A fence that cuts every shortest route must hit both witnesses. Try the untested
    // fences where they overlap before deciding that no legal fence can add a step.
    missedAttack(p, map, otherMap) {
        const {delta, edgeFences} = this.shape, {open, fences, cut, attackFences: tried} = this;
        let a = this.pos[p];
        while (map[a] > 0) {
            const bits = open[a];
            for (let d = 3; d >= 0; d--) {
                const b = a + delta[d];
                if (!(bits & (1 << d)) || map[b] !== map[a] - 1) continue;
                const edge = Math.min(a, b) * 4 + (d & 2);
                for (let i = edge; i < edge + 2; i++) {
                    const id = edgeFences[i];
                    if (id < 0 || fences[id] || tried[id] || !(cut[id] & (1 << p))) continue;
                    tried[id] = 1;
                    const gain = this.attackGain(p, id, map, otherMap, 0);
                    if (gain > 0) return gain;
                }
                a = b;
                break;
            }
        }
        return 0;
    }

    // Every shortest path crosses each distance band. One fence can cut the band only
    // if it covers all its edges. Count each legal fence once and keep the best gain per band.
    // Cuts across bands can be missed. If none were found, check before calling the path sealed.
    pathAttack(p, map, otherMap, withSetups) {
        const {delta, edgeFences} = this.shape, {open, fences, pathQueue: queue, pathSeen: seen, attackFences: tried} = this;
        const start = this.pos[p];
        if (map[start] === 0 || map[start] === UNREACHED) return {count: 0, steps: 0, biggest: 0};
        const minimum = this.rules.detour[p];
        seen.fill(0);
        tried.fill(0);
        seen[start] = 1;
        queue[0] = start;
        let head = 0, tail = 1, count = 0, steps = 0, biggest = 0, setups = 0, openBands = 0, fence = -1;
        for (let level = map[start] - 1; level >= 0; level--) {
            let edges = 0, first = -1, second = -1, canSetUp = withSetups;
            const end = tail;
            while (head < end) {
                const a = queue[head++], bits = open[a];
                for (let d = 0; d < 4; d++) {
                    const b = a + delta[d];
                    if (!(bits & (1 << d)) || map[b] !== level) continue;
                    if (++edges <= 2 || canSetUp) {
                        const edge = Math.min(a, b) * 4 + (d & 2);
                        if (edges === 1) first = edge;
                        else if (edges === 2) second = edge;
                        if (canSetUp) {
                            const left = edgeFences[edge], right = edgeFences[edge + 1];
                            canSetUp = (left >= 0 && !fences[left] && this.hasLocalDetour(left)) ||
                                (right >= 0 && !fences[right] && this.hasLocalDetour(right));
                        }
                    }
                    if (!seen[b]) { seen[b] = 1; queue[tail++] = b; }
                }
            }
            // Quiet fences can work together across an open band. Give them less credit
            // the more edges there are to cover, and only count bands with room to go around.
            if (canSetUp) openBands++;
            if (canSetUp && edges > 2) setups += 2 / edges;
            if (edges > 2) continue;
            let best = 0;
            for (let i = first; i < first + 2; i++) {
                const id = edgeFences[i];
                if (id < 0 || fences[id] || tried[id]) continue;
                if (second >= 0 && id !== edgeFences[second] && id !== edgeFences[second + 1]) continue;
                tried[id] = 1;
                const gain = this.attackGain(p, id, map, otherMap, minimum);
                if (gain > 0) count++;
                if (gain > best) { best = gain; if (best > biggest) fence = id; }
            }
            steps += best;
            biggest = Math.max(biggest, best);
            if (canSetUp && edges === 2 && best === 0) setups++;
        }
        if (!count) {
            const gain = this.missedAttack(p, map, otherMap);
            if (gain > 0) { count = 1; steps = gain; biggest = gain; }
        }
        return withSetups ? {count, steps, biggest, fence, setups, openness: openBands / map[start]} : {count, steps, biggest};
    }

    attackability(withSetups = false) {
        const map0 = this.distanceMap(0), map1 = this.distanceMap(1);
        const layout = this.layout;
        // Same edges can have different fence slots on maps that allow fences beside barriers.
        const hasBarriers = this.rules.hasBarriers;
        if (!layout.attack || !!layout.attack.fences !== hasBarriers ||
            (hasBarriers && !this.fences.every((fence, i) => fence === layout.attack.fences[i]))) {
            layout.attack = {fences: hasBarriers ? this.fences.slice() : null, positions: new Array(8)};
        }
        const key = this.pos[0] * this.shape.cells + this.pos[1];
        const slot = ((this.pos[0] + this.pos[1] * 3) & 3) + (withSetups ? 4 : 0);
        const positions = layout.attack.positions;
        if (positions[slot]?.key !== key) {
            this.markPaths();
            positions[slot] = {key, paths: [
                this.pathAttack(0, map0, map1, withSetups), this.pathAttack(1, map1, map0, withSetups)]};
        }
        return positions[slot].paths;
    }

    // Marks (bit 1 << p in out) every fence slot that blocks an edge of ANY shortest route of pawn p, not just the
    // one witness path. His lesson (2026-12-04, 11x11 game 4cid): with three ways into the goal, a fence that closes
    // one of them is a key move even though the route's length stays the same.
    markAllPaths(p, out, map = this.distanceMap(p)) {
        const {cols, rows, slots, stride, delta, cells} = this.shape;
        const start = this.pos[p], total = map[start];
        if (total === UNREACHED || total === 0) return;
        const from = this.fromBuf || (this.fromBuf = new Int16Array(cells)), queue = this.queueBuf || (this.queueBuf = new Int32Array(cells));
        from.fill(-1);
        from[start] = 0;
        let head = 0, tail = 0;
        queue[tail++] = start;
        while (head < tail) {
            const a = queue[head++], bits = this.open[a];
            // Only cells on some shortest route matter: from start + to goal = total.
            if (from[a] + map[a] !== total) continue;
            for (let d = 0; d < 4; d++) {
                if (!(bits & (1 << d))) continue;
                const c2 = a + delta[d];
                if (map[c2] !== map[a] - 1) continue;
                if (from[c2] < 0) { from[c2] = from[a] + 1; queue[tail++] = c2; }
                const cell = Math.min(a, c2), r = Math.floor(cell / cols), c = cell % cols;
                const h = r * stride + c, bit = 1 << p;
                if (d < 2) {
                    if (c < cols - 1) out[h] |= bit;
                    if (c > 0) out[h - 1] |= bit;
                } else {
                    if (r < rows - 1) out[h + slots] |= bit;
                    if (r > 0) out[h + slots - stride] |= bit;
                }
            }
        }
    }

    // Marks every fence slot on any shortest route pawn p would take once fence `id` is closed: its backup route.
    // His lesson (2026-12-04, 11x11 game 4cid): hj7 cut the bot's backup route, so ve7 then took it from 11 to 25.
    markBackupPaths(p, id, out) {
        const before = this.closeFence(id);
        const map = this.buildDistanceMap(p);
        if (map[this.pos[p]] !== UNREACHED) this.markAllPaths(p, out, map);
        this.restoreFence(id, before);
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

    // Fable 5.2's keep-list (2026-12-04): mark the squares on both pawns' routes once each given block is down, so
    // the pruned list also keeps fences beside the route a side falls back on. His hf5 (8ol8) and hj7 (4cid) sit
    // there. They change no route now, so the plain list dropped them and the search could not see them at all.
    // His forced-walk idea (2026-12-05): "in an open region that number can approach the region's size, in a sealed
    // corridor it's just the corridor's length". Pawn p can only be forced through squares on some simple path (no
    // square twice) to its goal; the other side can never force it into a dead-end pocket. Those squares are one
    // biconnected block: join every goal square to an extra node T, add an edge pawn-T, and count the block holding
    // that edge (Tarjan, iterative). Returns that count, an upper bound on how far p can be forced to walk. O(cells).
    // With `out` (a Uint8Array of cells), also marks the block's squares in it.
    // Contract all goal squares of pawn p into a single sink T, and link start to T through a dummy node X
    // (T - X - start). A non-goal square lies on a simple path from start to some goal (without passing through
    // another goal) iff it lies in the biconnected block containing both (T, X) and (X, start). Contracting goals
    // prevents multi-goal maps (like Escape or far-row goals) from routing out through a goal square and back into
    // the board, while remaining identical on single-goal maps. Returns non-goal squares in that block + 1 (for
    // the goal), or 0 if unreachable. With `out`, marks those non-goal squares and any goal adjacent to them.
    regionSize(p, out = null) {
        const {cols, cells, delta} = this.shape, open = this.open, start = this.pos[p], wins = this.rules.wins, bit = 1 << p;
        if (out) out.fill(0);
        if (wins[start] & bit) return 0;
        const goals = this.rules.goals[p], T = cells, X = cells + 1, n = cells + 2;
        let b = this.regionBufs;
        if (!b || b.n !== n) {
            b = this.regionBufs = {n, disc: new Int32Array(n), low: new Int32Array(n), sNode: new Int32Array(n),
                sPar: new Int32Array(n), sIt: new Int32Array(n), eu: new Int32Array(4 * n + 16), ev: new Int32Array(4 * n + 16),
                mark: new Int32Array(n), hasT: new Int32Array(cells), tAdj: new Int32Array(cells), stamp: 0, tStamp: 0};
        }
        const {disc, low, sNode, sPar, sIt, eu, ev, mark, hasT, tAdj} = b;
        const tStamp = ++b.tStamp;
        let tLen = 0;
        for (let i = 0; i < goals.length; i++) {
            const g = goals[i], o = open[g];
            for (let k = 0; k < 4; k++) {
                if (!(o & (1 << k))) continue;
                const v = g + delta[k];
                if (!(wins[v] & bit) && hasT[v] !== tStamp) { hasT[v] = tStamp; tAdj[tLen++] = v; }
            }
        }
        if (tLen === 0) return 0;
        disc.fill(-1);
        // Neighbor k of v, or -1 when that slot is empty; -2 past the end.
        const nb = (v, k) => {
            if (v === X) return k === 0 ? T : k === 1 ? start : -2;
            if (v === T) return k < tLen ? tAdj[k] : k === tLen ? X : -2;
            if (k < 4) {
                if (!(open[v] & (1 << k))) return -1;
                const w = v + delta[k];
                return (wins[w] & bit) ? -1 : w;
            }
            if (k === 4) return hasT[v] === tStamp ? T : -1;
            if (k === 5) return v === start ? X : -1;
            return -2;
        };
        let time = 0, top = 0, et = 0;
        disc[T] = low[T] = time++;
        sNode[0] = T; sPar[0] = -1; sIt[0] = 0;
        while (top >= 0) {
            const u = sNode[top], v = nb(u, sIt[top]++);
            if (v === -1) continue;
            if (v !== -2) {
                if (disc[v] === -1) {
                    eu[et] = u; ev[et++] = v;
                    disc[v] = low[v] = time++;
                    top++; sNode[top] = v; sPar[top] = u; sIt[top] = 0;
                } else if (v !== sPar[top] && disc[v] < disc[u]) {
                    eu[et] = u; ev[et++] = v;
                    if (disc[v] < low[u]) low[u] = disc[v];
                }
                continue;
            }
            top--;
            if (top < 0) break;
            const w = sNode[top];
            if (low[u] < low[w]) low[w] = low[u];
            if (low[u] >= disc[w]) {
                const stamp = ++b.stamp, top0 = et;
                let count = 0, hasTX = false, hasXS = false, x, y;
                do {
                    x = eu[--et]; y = ev[et];
                    if (mark[x] !== stamp) { mark[x] = stamp; if (x < cells) count++; }
                    if (mark[y] !== stamp) { mark[y] = stamp; if (y < cells) count++; }
                    if ((x === T && y === X) || (y === T && x === X)) hasTX = true;
                    else if ((x === X && y === start) || (y === X && x === start)) hasXS = true;
                } while (!(x === w && y === u));
                if (hasTX && hasXS) {
                    if (out) {
                        for (let i = et; i < top0; i++) {
                            const a = eu[i], c = ev[i];
                            if (a < cells) out[a] = 1;
                            if (c < cells) out[c] = 1;
                        }
                        for (let i = 0; i < goals.length; i++) {
                            const g = goals[i], o = open[g];
                            for (let k = 0; k < 4; k++) {
                                if (!(o & (1 << k))) continue;
                                const nbCell = g + delta[k];
                                if (!(wins[nbCell] & bit) && out[nbCell]) { out[g] = 1; break; }
                            }
                        }
                    }
                    return count + 1;
                }
            }
        }
        return 0;
    }

    // Seal cost (2026-12-05): regionSize only changes when the LAST piece of a seal lands, so a barrier built in pieces
    // (his he7, vf6, hc7, ha7 in 9qmm: seal cost 7, 5, 4, 2) scores nothing until it is done. Corridor S_k = squares
    // within k extra steps of a shortest route; fences to close it ~ ceil(open edges leaving S_k / 2). Returns the
    // cheapest over k = 0, 2, 4, 6.
    // minCut > 0 (0.17.63, big boards): a corridor only counts if it leaves out at least that share of the region. In
    // his 19x19 game o6fm the k = 6 corridor was the bot's whole half (185 squares, region 181) with one open edge, so
    // its seal cost read 1 from move 45 to 52 while nothing was sealed. If no corridor qualifies, the k = 0 cost.
    sealCost(p, minCut = 0) {
        const {cols, cells} = this.shape, open = this.open;
        let b = this.sealBufs;
        if (!b || b.cells !== cells) b = this.sealBufs = {cells, toGoal: new Int16Array(cells), from: new Int16Array(cells), q: new Int32Array(cells)};
        const {toGoal, from, q} = b;
        this.buildDistanceMap(p, toGoal);
        from.fill(32767);
        let h = 0, t = 0;
        from[this.pos[p]] = 0; q[t++] = this.pos[p];
        while (h < t) {
            const v = q[h++], d = from[v] + 1, o = open[v];
            if ((o & 1) && from[v - cols] === 32767) { from[v - cols] = d; q[t++] = v - cols; }
            if ((o & 2) && from[v + cols] === 32767) { from[v + cols] = d; q[t++] = v + cols; }
            if ((o & 4) && from[v - 1] === 32767) { from[v - 1] = d; q[t++] = v - 1; }
            if ((o & 8) && from[v + 1] === 32767) { from[v + 1] = d; q[t++] = v + 1; }
        }
        const route = toGoal[this.pos[p]];
        if (route === 0 || route === 32767) return 0;
        let best = Infinity, first = Infinity;
        const maxSize = minCut > 0 ? (1 - minCut) * this.regionSize(p) : Infinity;
        for (let k = 0; k <= 6; k += 2) {
            const lim = route + k;
            let edges = 0, size = 0;
            for (let v = 0; v < cells; v++) {
                if (from[v] + toGoal[v] > lim) continue;
                size++;
                const o = open[v];
                if ((o & 1) && from[v - cols] + toGoal[v - cols] > lim) edges++;
                if ((o & 2) && from[v + cols] + toGoal[v + cols] > lim) edges++;
                if ((o & 4) && from[v - 1] + toGoal[v - 1] > lim) edges++;
                if ((o & 8) && from[v + 1] + toGoal[v + 1] > lim) edges++;
            }
            if (k === 0) first = (edges + 1) >> 1;
            if (size <= maxSize) best = Math.min(best, (edges + 1) >> 1);
        }
        return best === Infinity ? first : best;
    }

    // His seal race (2026-12-05, 19x19 center games mfme and 4sz9: "literally every move 17-33 were mistakes"). The
    // fewest fences p needs to wall its own route off, so no fence can lengthen it: a tube. Each square on the route
    // needs its open side edges walled (all but the way in and the way out), about 2 edges a fence. A longer route
    // along walls and the board edge can need fewer (his 4sz9 tube: route 19 -> 43, sealed with 6.5 fences left).
    // Cost = steps + lambda x edges, so with lambda 3 walls count first. Dial's buckets over (square, way in): edge
    // costs are 1, 4, 7 or 10. Returns {fences, steps, edges}, or null when no goal is reachable. With `out`, marks the
    // tube's squares (out[v] = 1).
    tubeCost(p, lambda = 3, out = null, sideFences = null, pathFences = null) {
        const {cols, cells, delta, edgeFences} = this.shape, open = this.open, N = cells * 5;
        let L = this.tubeBuf;
        if (!L || L.N !== N) {
            L = this.tubeBuf = {N, cost: new Int32Array(N), edges: new Int16Array(N), steps: new Int16Array(N), from: new Int32Array(N),
                done: new Uint8Array(N), buckets: Array.from({length: 3 * lambda + 2}, () => new Int32Array(N)), lens: new Int32Array(3 * lambda + 2)};
        }
        const {cost, edges, steps, from, done, buckets, lens} = L, B = buckets.length;
        if (B < 3 * lambda + 2) throw new RangeError("tubeCost: lambda changed");
        cost.fill(0x3fffffff); done.fill(0); lens.fill(0);
        const start = this.pos[p], k0 = start * 5 + 4;
        cost[k0] = 0; edges[k0] = 0; steps[k0] = 0; from[k0] = -1;
        buckets[0][lens[0]++] = k0;
        let at = 0, pending = 1, found = -1;
        while (pending > 0) {
            const b = at % B;
            if (lens[b] === 0) { at++; continue; }
            const k = buckets[b][--lens[b]];
            pending--;
            if (done[k] || cost[k] !== at) continue;
            done[k] = 1;
            const u = (k / 5) | 0, din = k - u * 5;
            if (this.isGoal(p, u)) { found = k; break; }
            const bits = open[u], back = din === 4 ? 0 : 1 << (din ^ 1);   // directions pair as 0/1 (up/down), 2/3 (left/right)
            for (let d = 0; d < 4; d++) {
                if (!(bits & (1 << d))) continue;
                const v = u + delta[d];
                // Walls this square needs: its open edges other than the way in and the way out.
                let w = 0, rest = bits & ~(1 << d) & ~back;
                while (rest) { rest &= rest - 1; w++; }
                const kv = v * 5 + d, cv = at + 1 + lambda * w;
                if (cv < cost[kv]) {
                    cost[kv] = cv; edges[kv] = edges[k] + w; steps[kv] = steps[k] + 1; from[kv] = k;
                    const bv = cv % B;
                    buckets[bv][lens[bv]++] = kv;
                    pending++;
                }
            }
        }
        if (found < 0) return null;
        if (out || sideFences || pathFences) {
            let dout = -1;
            for (let k = found; k >= 0; k = from[k]) {
                const u = (k / 5) | 0, din = k - u * 5;
                if (out) out[u] = 1;
                if (dout >= 0 && (sideFences || pathFences)) {
                    if (pathFences) {
                        const v = u + delta[dout], edge = Math.min(u, v) * 4 + (dout & 2);
                        const f0 = edgeFences[edge], f1 = edgeFences[edge + 1];
                        if (f0 >= 0) pathFences[f0] = 1;
                        if (f1 >= 0) pathFences[f1] = 1;
                    }
                    if (sideFences) {
                        const back = din === 4 ? 0 : 1 << (din ^ 1);
                        const rest = open[u] & ~(1 << dout) & ~back;
                        for (let d = 0; d < 4; d++) {
                            if (!(rest & (1 << d))) continue;
                            const v = u + delta[d], edge = Math.min(u, v) * 4 + (d & 2);
                            const f0 = edgeFences[edge], f1 = edgeFences[edge + 1];
                            if (f0 >= 0) sideFences[f0]++;
                            if (f1 >= 0) sideFences[f1]++;
                        }
                    }
                }
                dout = din;
            }
        }
        return {fences: edges[found] / 2, steps: steps[found], edges: edges[found]};
    }

    // The box (Fable 5.2, 2026-12-05, his 19x19 game o6fm: "it didn't try to box itself in too much"). The squares A
    // of p's region that p's own fences should wall off: off p's route, each worth `rate` of exposure removed, while
    // each open edge between A and the rest of the region costs `price` to close (a fence closes two). The best A is
    // one min-cut (project selection, Dinic). Route: the shortest one with the fewest open side edges. At o6fm move 90
    // the bot's box was 100 squares behind 18 edges (8 fences, region 173 -> 73 at route 67, with him at 89). It lost
    // by 8 instead. Integer rate and price. Returns null, or {size, n, cell, bit, inA}: edge i leaves A from cell[i]
    // through side bit[i] (1 up, 2 down, 4 left, 8 right), and inA marks A.
    boxCut(p, rate, price) {
        const {cols, cells} = this.shape, open = this.open, start = this.pos[p];
        let b = this.boxBufs;
        if (!b || b.cells !== cells) {
            const m = 6 * cells + 8;
            b = this.boxBufs = {cells, inR: new Uint8Array(cells), toGoal: new Int16Array(cells), from: new Int16Array(cells),
                q: new Int32Array(cells + 2), cost: new Int32Array(cells), prev: new Int32Array(cells), fixed: new Uint8Array(cells),
                head: new Int32Array(cells + 2), it: new Int32Array(cells + 2), level: new Int32Array(cells + 2),
                to: new Int32Array(m), nxt: new Int32Array(m), cap: new Int32Array(m)};
        }
        const {inR, toGoal, from, q, cost, prev, fixed, head, it, level, to, nxt, cap} = b;
        if (this.regionSize(p, inR) === 0) return null;
        this.buildDistanceMap(p, toGoal);
        const route = toGoal[start];
        if (route === 0 || route === UNREACHED) return null;
        const step = (v, k) => k === 0 ? v - cols : k === 1 ? v + cols : k === 2 ? v - 1 : v + 1;
        from.fill(UNREACHED);
        let h = 0, t = 0;
        from[start] = 0; q[t++] = start;
        while (h < t) {
            const v = q[h++];
            for (let k = 0; k < 4; k++) if (open[v] & (1 << k)) { const w = step(v, k); if (from[w] === UNREACHED) { from[w] = from[v] + 1; q[t++] = w; } }
        }
        // Cheapest shortest route to wall along: fewest open edges into the region, summed over its squares.
        let best = 0x3fffffff, last = -1;
        for (let i = 0; i < t; i++) {
            const v = q[i];
            if (from[v] + toGoal[v] !== route || toGoal[v] === 0) continue;
            let base = 0, deg = 0;
            prev[v] = -1;
            for (let k = 0; k < 4; k++) {
                if (!(open[v] & (1 << k))) continue;
                const u = step(v, k);
                if (inR[u]) deg++;
                if (v !== start && from[u] === from[v] - 1 && from[u] + toGoal[u] === route && (prev[v] === -1 || cost[u] < base)) { base = cost[u]; prev[v] = u; }
            }
            cost[v] = base + deg;
            if (toGoal[v] === 1 && cost[v] < best) { best = cost[v]; last = v; }
        }
        fixed.fill(0);
        for (let v = last; v !== -1; v = prev[v]) fixed[v] = 1;
        for (const g of this.rules.goals[p]) fixed[g] = 1;
        // Min-cut: source -> each free region square (rate), fixed squares -> sink, open region edges both ways (price).
        const S = cells, T = cells + 1;
        head.fill(-1);
        let e = 0;
        const arc = (a, c, ca, cb) => { to[e] = c; cap[e] = ca; nxt[e] = head[a]; head[a] = e++; to[e] = a; cap[e] = cb; nxt[e] = head[c]; head[c] = e++; };
        for (let v = 0; v < cells; v++) {
            if (!inR[v]) continue;
            if (fixed[v]) arc(v, T, 0x3fffffff, 0); else arc(S, v, rate, 0);
            if ((open[v] & 2) && inR[v + cols]) arc(v, v + cols, price, price);
            if ((open[v] & 8) && inR[v + 1]) arc(v, v + 1, price, price);
        }
        const bfs = () => {
            level.fill(-1);
            let qh = 0, qt = 0;
            level[S] = 0; q[qt++] = S;
            while (qh < qt) { const u = q[qh++]; for (let a = head[u]; a !== -1; a = nxt[a]) if (cap[a] > 0 && level[to[a]] < 0) { level[to[a]] = level[u] + 1; q[qt++] = to[a]; } }
            return level[T] >= 0;
        };
        const dfs = (u, f) => {
            if (u === T) return f;
            for (; it[u] !== -1; it[u] = nxt[it[u]]) {
                const a = it[u], v = to[a];
                if (cap[a] > 0 && level[v] === level[u] + 1) {
                    const d = dfs(v, Math.min(f, cap[a]));
                    if (d > 0) { cap[a] -= d; cap[a ^ 1] += d; return d; }
                }
            }
            return 0;
        };
        while (bfs()) { it.set(head); while (dfs(S, 0x3fffffff) > 0); }
        bfs();
        const inA = new Uint8Array(cells);
        let size = 0;
        for (let v = 0; v < cells; v++) if (inR[v] && !fixed[v] && level[v] >= 0) { inA[v] = 1; size++; }
        if (size === 0) return null;
        const cell = [], bit = [];
        for (let v = 0; v < cells; v++) {
            if (!inA[v]) continue;
            for (let k = 0; k < 4; k++) if (open[v] & (1 << k)) { const w = step(v, k); if (inR[w] && !inA[w]) { cell.push(v); bit.push(1 << k); } }
        }
        return {size, n: cell.length, cell: Int32Array.from(cell), bit: Uint8Array.from(bit), inA};
    }

    markBlockRoutes(blocks) {
        const {delta} = this.shape;
        const near = this.blockNear || (this.blockNear = new Uint8Array(this.shape.cells));
        near.fill(0);
        let any = false;
        for (const id of blocks) {
            if (id < 0 || this.fences[id]) continue;
            any = true;
            const before = this.closeFence(id);
            for (let q = 0; q < 2; q++) {
                const map = this.buildDistanceMap(q);
                let a = this.pos[q];
                near[a] = 1;
                while (map[a] > 0 && map[a] !== UNREACHED) {
                    let moved = false;
                    for (let d = 0; d < 4 && !moved; d++) {
                        const b = a + delta[d];
                        if ((this.open[a] & (1 << d)) && map[b] === map[a] - 1) { a = b; near[a] = 1; moved = true; }
                    }
                    if (!moved) break;
                }
            }
            this.restoreFence(id, before);
        }
        return any ? near : null;
    }

    // Keep fences touching either path, fences around the pawns, and a few quiet setups (and, when given, fences
    // beside the routes marked by markBlockRoutes).
    wallCandidates(prune, keep = null) {
        const {cols, anchors} = this.shape, {candidates, nearPath} = this;
        candidates.length = 0;
        this.markPaths(prune);
        const mine = this.pos[this.toMove], other = this.pos[this.toMove ^ 1];
        const mr = Math.floor(mine / cols), mc = mine % cols;
        const or = Math.floor(other / cols), oc = other % cols;
        for (let i = 0; i < this.fences.length; i++) {
            if (this.fences[i]) continue;
            const a = anchors[i];
            if (prune && !(nearPath[a] | nearPath[a + 1] | nearPath[a + cols] | nearPath[a + cols + 1]) &&
                !(keep && (keep[a] | keep[a + 1] | keep[a + cols] | keep[a + cols + 1]))) {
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
