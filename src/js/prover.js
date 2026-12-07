"use strict";

// Proving who wins a position (Fable 5.2's design, docs/advisor-notes.md, "Proving puzzles past the endgame", part 1).
//
// A proof that side W wins needs W to answer every reply, but W may pick any one of its moves. So W tries only its
// best few moves (3, then 8, then all), and the other side tries every legal move. The search goes N plies deep
// (N = 1, 3, 5, 7) and three sound stop rules end lines early:
//   A. The other side has no fences: a pawn-only race table for the current board decides it. W's own fences are
//      extra options it can leave unused, so a table win is a real win. With both sides at zero the table is exact.
//   B. Immune route: a shortest route for W that no fence can ever cut (every fence that would block it walls W in,
//      so it is illegal) and that the other pawn can't come next to in time. W walks it, and wins if it is ahead.
//   C. The waiting game: waiting.js solves locked positions (no fence changes either route). OFF: the soundness gate
//      found it wrong (2026-12-06). With no legal fence now, a pawn step can make an old fence slot legal again, so
//      the locked waiting game it assumes can come apart. Seed 1 of the gate, positions 462 and 590.
// There are two answers: a proof, or null (unknown). A null is never a loss. Nothing is called proven unless every
// reply of the losing side was answered. harness/prover-gate.js checks all of it against brute force.
(function (root) {
const node = typeof module !== "undefined" && module.exports;
const Waiting = node ? require("./waiting.js") : root.QWaiting;
const UNREACHED = 32767;
const LIMIT = {limit: true};
const FINISH = Object.freeze({plies: 0, move: -1, next: null});
// (depth in plies, winner's width). Cheap narrow searches first, full width last.
const SCHEDULE = [[1, Infinity], [3, 3], [3, 8], [3, Infinity], [5, 3], [5, 8], [7, 3], [5, Infinity], [7, 8], [7, Infinity]];
const ALL_RULES = Object.freeze({A: true, B: true, C: false});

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

// Tie-break among losing defender moves: slowest loss first, then most lengthening the winner's shortest path,
// then most shortening the defender's own shortest path (so a losing pawn steps toward its goal, never away,
// unless a different move loses slower or lengthens the winner's route).
function betterDefense(plies, opDist, myDist, best) {
    if (!best) return true;
    if (plies !== best.plies) return plies > best.plies;
    if (opDist !== best.opDist) return opDist > best.opDist;
    return myDist < best.myDist;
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
    constructor(state, {ms = 1000, rules = ALL_RULES, preferred = null, now = () => performance.now()} = {}) {
        this.root = state.clone();
        this.now = now;
        this.deadline = now() + ms;
        this.rules = rules;
        this.preferred = preferred;
        this.nodes = 0;
        this.used = {A: 0, B: 0, C: 0};
        this.killers = [];
        this.stack = [];
        this.pawnBufs = [];
        this.table = new Map();
        this.races = new Map();
        this.fenceBits = Array.from(state.fences, (_, id) => 1n << BigInt(id));
    }

    clock() {
        if (this.now() >= this.deadline) throw LIMIT;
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
    stop(state, w, mask) {
        const {pos, wallsLeft, toMove} = state, o = w ^ 1, attack = toMove === w;
        if (this.rules.A && wallsLeft[o] === 0) {
            const t = this.race(state, mask), i = t.at(pos[0], pos[1], toMove), v = t.val[i];
            if (v === (attack ? 1 : -1)) {
                this.used.A++;
                return {plies: t.dist[i], move: attack ? t.best(pos[0], pos[1], toMove) : -1, next: null, rule: "A"};
            }
            if (wallsLeft[w] === 0) return false;
        }
        if (this.rules.B) {
            const r = immuneRoute(state, w);
            if (r) {
                this.used.B++;
                return {plies: r.plies, move: attack ? r.route[1] : -1, next: null, rule: "B", route: r.route};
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
                        return {plies: Infinity, move: attack ? r.wins[0] : -1, next: null, rule: "C"};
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
            if (state.isGoal(side, pawns[i])) return attack ? {plies: 1, move: pawns[i], next: FINISH} : null;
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
            const r = this.stop(state, w, mask);
            if (r === false) settled = true;
            else if (r) proof = r;
        }
        if (!proof && !settled && depth > 1) {
            const moves = orderedMoves(state, this.killers[ply] ?? -1, ply === 0 && attack ? this.preferred : null);
            const tries = attack ? moves.slice(0, width) : moves;
            let bestDef = null;
            for (const move of tries) {
                const c = this.child(state, move, ply + 1);
                const next = this.seek(c, w, depth - 1, width, ply + 1,
                    move >= state.H0 ? mask | this.fenceBits[move - state.H0] : mask);
                if (attack) {
                    if (!next) continue;
                    proof = {plies: next.plies + 1, move, next};
                    this.killers[ply] = move;
                    break;
                }
                if (!next) { proof = null; this.killers[ply] = move; break; }
                const plies = next.plies + 1;
                if (!bestDef || plies >= bestDef.plies) {
                    const opDist = c.dist(w), myDist = c.dist(side);
                    if (betterDefense(plies, opDist, myDist, bestDef)) {
                        bestDef = {plies, opDist, myDist};
                        proof = {plies, move, next};
                    }
                }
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
// move). Returns the moves, or null if the play-out doesn't end in w's win (it always should; this is a check).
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
                let best = -1, bestDef = null;
                const count = s.pawnMoves(buf), oppDist = s.dist(w), myMap = s.distanceMap(t);
                for (let k = 0; k < count; k++) {
                    const to = buf[k], j = t === 0 ? table.at(to, pos[1], 1) : table.at(pos[0], to, 0);
                    if (table.val[j] !== 1) continue;
                    const plies = table.dist[j], myDist = myMap[to];
                    if (betterDefense(plies, oppDist, myDist, bestDef)) {
                        bestDef = {plies, opDist: oppDist, myDist};
                        best = to;
                    }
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
                let best = moves[0], bestDef = null;
                const t = s.toMove, c = s.clone();
                for (const move of moves) {
                    c.copyFrom(s);
                    c.play(move);
                    const opDist = c.dist(w), myDist = c.dist(t);
                    if (betterDefense(0, opDist, myDist, bestDef)) {
                        bestDef = {plies: 0, opDist, myDist};
                        best = move;
                    }
                }
                play(best);
            }
        } else return null;
    }
    return s.winner === w ? out : null;
}

// Wins counted in the winner's own moves, like "mate in 2": a win in 3 plies with the winner to move is 2 moves.
function movesToWin(plies, winnerToMove) {
    if (!Number.isFinite(plies)) return null;
    return winnerToMove ? Math.ceil(plies / 2) : Math.floor(plies / 2);
}

const api = {Prover, playOut, raceTable, immuneRoute, orderedMoves, betterDefense, describe, movesToWin, SCHEDULE, ALL_RULES};
if (node) module.exports = api;
else root.QProver = api;
})(typeof self !== "undefined" ? self : globalThis);
