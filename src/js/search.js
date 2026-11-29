"use strict";

// Selective deterministic alpha-beta. Every pawn move is searched; walls are
// screened by their measured effect on BOTH shortest paths, before beam pruning.
(function (root) {
const Q = root.QEngine || require("./engine.js");
const E = root.QEndgame || require("./endgame.js");
const { State, H0, V0, BIT_LO, BIT_HI } = Q;
const WIN = 1000000, INF = 2000000, ABORT = {};
const now = () => typeof performance !== "undefined" ? performance.now() : Date.now();

function key(s) {
    return `${s.hWallLo},${s.hWallHi},${s.vWallLo},${s.vWallHi},${s.pos[0]},${s.pos[1]},${s.wallsLeft[0]},${s.wallsLeft[1]},${s.turn & 1},${s.goal[0]},${s.goal[1]}`;
}
function layout(s) { return E.layoutKey(s) + "," + s.goal[0] + "," + s.goal[1]; }
function mateStep(v) { return Math.abs(v) > WIN / 2 ? v - Math.sign(v) : v; }

class Search {
    constructor(options = {}) {
        this.options = options;
        this.tt = new Map();
        this.races = new Map();
        this.lastStats = {};
        this.buf = new Int16Array(8);
        this.scratch = new State();
    }

    // Also works for a hypothetical player to move; turn is restored immediately.
    winningMove(s, p = s.turn & 1) {
        const old = s.turn;
        s.turn = p;
        const n = s.pawnMoves(this.buf);
        let move = -1;
        for (let i = 0; i < n; i++) {
            if (((this.buf[i] / 9) | 0) === s.goal[p]) { move = this.buf[i]; break; }
        }
        s.turn = old;
        return move;
    }

    stop() {
        if (this.nodes >= this.nodeLimit || now() >= this.deadline) throw ABORT;
    }

    race(s, required = false) {
        const k = layout(s);
        let table = this.races.get(k);
        if (!table) {
            if (!required && this.solvesLeft <= 0) return null;
            this.solvesLeft--;
            table = new E.RaceTable(s);
            if (this.races.size >= 32) this.races.delete(this.races.keys().next().value);
            this.races.set(k, table);
        }
        return table;
    }

    evaluate(s) {
        const t = s.turn & 1, op = t ^ 1;
        const d = [s.dist(0), s.dist(1)];
        // Account for a legal jump or forced sidestep in the next pawn move.
        // Ignoring occupied cells in BFS alone misses immediate jump tactics.
        if (Math.abs(s.pos[0] - s.pos[1]) <= 18) {
            const old = s.turn;
            for (let p = 0; p < 2; p++) {
                s.turn = p;
                const n = s.pawnMoves(this.buf);
                let best = 99;
                for (let i = 0; i < n; i++) {
                    const pos = s.pos[p];
                    s.pos[p] = this.buf[i];
                    best = Math.min(best, 1 + s.dist(p));
                    s.pos[p] = pos;
                }
                d[p] = best;
            }
            s.turn = old;
        }
        const reserve = p => {
            // A wall is a consumable tempo; retain a substantial value for the
            // last few walls, but discount reserves too large to use in this race.
            const usable = Math.min(s.wallsLeft[p], Math.max(2, d[p ^ 1] + 1));
            return 48 * usable + 24 * Math.sqrt(usable);
        };
        const center = p => Math.abs((s.pos[p] % 9) - 4);
        return Math.round(100 * (d[op] - d[t]) + reserve(t) - reserve(op)
            + 2 * (center(op) - center(t)) + 8);
    }

    generate(s, depth, preferred = -1) {
        const t = s.turn & 1, op = t ^ 1;
        const dMe = s.dist(t), dOp = s.dist(op);
        const threat = this.winningMove(s, op) >= 0;
        const pawn = [], walls = [];
        const n = s.pawnMoves(this.buf), pawnCodes = Array.from(this.buf.subarray(0, n));
        const child = this.scratch;
        for (const move of pawnCodes) {
            child.copyFrom(s); child.play(move);
            const unsafe = child.winner < 0 && this.winningMove(child) >= 0;
            const gain = dMe - child.dist(t);
            pawn.push({ move, score: child.winner === t ? INF : (unsafe ? -WIN : 0)
                + gain * 100 + (4 - Math.abs(move % 9 - 4)) * 2 });
        }
        if (s.wallsLeft[t] > 0) {
            for (let move = H0; move < 209; move++) {
                if ((move & 15) === 0) this.stop();
                const h = move < V0, slot = move - (h ? H0 : V0);
                if (!(((h ? s.hOkLo : s.vOkLo) & BIT_LO[slot]) |
                      ((h ? s.hOkHi : s.vOkHi) & BIT_HI[slot]))) continue;
                // Distances also prove wall legality, avoiding a separate path BFS.
                child.copyFrom(s); child.play(move);
                const own = child.dist(t), opp = child.dist(op);
                if (own >= 99 || opp >= 99) continue;
                const hurt = own - dMe, delay = opp - dOp;
                const unsafe = threat && this.winningMove(child) >= 0;
                // Include non-detouring walls as a small strategic reserve in the
                // beam: they can prepare a corridor or prevent a counter-wall.
                const row = slot >> 3, col = slot & 7;
                const near = Math.abs(row - ((s.pos[op] / 9) | 0)) + Math.abs(col - s.pos[op] % 9);
                const contact = h ? s.hTouchesTwoSlot(slot) : s.vTouchesTwoSlot(slot);
                let score = 105 * delay - 115 * hurt - 62 + (contact ? 9 : 0) - near;
                if (threat) score += unsafe ? -WIN : WIN;
                if (delay > 0 || threat || move === preferred || (contact && hurt === 0)) {
                    walls.push({ move, score });
                }
                this.wallProbes++;
            }
        }
        walls.sort((a, b) => b.score - a.score || a.move - b.move);
        const width = this.options.wallWidth || (depth >= 4 ? 8 : 6);
        // At the root permit wider strategic choices. Every safe wall evasion is
        // retained in check, regardless of its static rank or the normal beam.
        const cap = this.ply === 0 ? Math.max(16, width) : width;
        const selected = walls.filter((m, i) => i < cap || m.move === preferred || (threat && m.score > WIN / 2));
        const moves = pawn.concat(selected);
        for (const m of moves) if (m.move === preferred) m.score += 4 * INF;
        moves.sort((a, b) => b.score - a.score || a.move - b.move);
        return moves.map(m => m.move);
    }

    negamax(s, depth, alpha, beta, ply, extension = 2) {
        this.stop(); this.nodes++;
        const t = s.turn & 1;
        if (s.winner >= 0) return s.winner === t ? WIN : -WIN;
        const win = this.winningMove(s);
        if (win >= 0) return WIN - 1;
        if (s.wallsLeft[0] === 0 && s.wallsLeft[1] === 0) {
            const table = this.race(s);
            if (table) {
                const i = E.stateIndex(s.pos[0], s.pos[1], t);
                return table.val[i] * (WIN - table.depth[i]);
            }
        }
        const check = this.winningMove(s, t ^ 1) >= 0;
        if (depth <= 0) {
            if (!check || extension <= 0) return this.evaluate(s);
            depth = 1; extension--;
        }
        const k = key(s), oldAlpha = alpha;
        let entry = this.tt.get(k);
        if (entry && entry.depth >= depth && entry.extension >= extension) {
            this.ttHits++;
            if (entry.bound === 0) return entry.value;
            if (entry.bound === 1) alpha = Math.max(alpha, entry.value);
            else beta = Math.min(beta, entry.value);
            if (alpha >= beta) return entry.value;
        }
        this.ply = ply;
        // Reuse ordering and expensive wall screening across completed iterations.
        const moves = entry && entry.moves ? entry.moves.slice() : this.generate(s, depth, entry ? entry.move : -1);
        if (entry && entry.move >= 0) {
            const idx = moves.indexOf(entry.move);
            if (idx > 0) { moves.splice(idx, 1); moves.unshift(entry.move); }
        }
        let best = -INF, bestMove = moves[0];
        const child = new State();
        for (let i = 0; i < moves.length; i++) {
            child.copyFrom(s); child.play(moves[i]);
            let score;
            // Late quiet walls get a reduced search followed by a full re-search
            // whenever they can improve alpha. Pawn moves are never reduced.
            if (!check && depth >= 4 && i >= 5 && moves[i] >= H0) {
                score = mateStep(-this.negamax(child, depth - 2, -beta, -alpha, ply + 1, extension));
                if (score > alpha) score = mateStep(-this.negamax(child, depth - 1, -beta, -alpha, ply + 1, extension));
            } else score = mateStep(-this.negamax(child, depth - 1, -beta, -alpha, ply + 1, extension));
            if (score > best) { best = score; bestMove = moves[i]; }
            alpha = Math.max(alpha, best);
            if (alpha >= beta) { this.cutoffs++; break; }
        }
        // Store only fully searched nodes. ABORT unwinds before reaching here.
        if (this.tt.size >= 60000) this.tt.clear();
        this.tt.set(k, { depth, extension, value: best, move: bestMove, moves,
            bound: best <= oldAlpha ? -1 : best >= beta ? 1 : 0 });
        return best;
    }

    chooseMove(state, { maxIters = 20000, timeMs = 1000 } = {}) {
        const started = now(), s = state.clone();
        this.solvesLeft = 4;
        this.nodes = 0; this.wallProbes = 0; this.ttHits = 0; this.cutoffs = 0;
        this.nodeLimit = Math.max(1, Math.floor(maxIters));
        this.deadline = started + Math.max(1, timeMs);
        // TT values depend on the selective beam and root width; keep each call
        // independent while retaining only the exact wall-free layout tables.
        this.tt.clear();
        const t = s.turn & 1;
        let move = -1, value = 0, completedDepth = 0, exact = false;
        if (s.winner < 0) {
            move = this.winningMove(s);
            if (move >= 0) { value = WIN - 1; exact = true; }
            else if (s.wallsLeft[0] === 0 && s.wallsLeft[1] === 0) {
                const table = this.race(s, true); move = table.bestMove(s);
                const i = E.stateIndex(s.pos[0], s.pos[1], t);
                value = table.val[i] * (WIN - table.depth[i]); exact = true;
            } else {
                // Finish one deterministic root screening even on a tiny budget,
                // so timeout fallback still blocks a one-move goal or jump.
                const savedDeadline = this.deadline, savedLimit = this.nodeLimit;
                this.deadline = Infinity; this.nodeLimit = Infinity; this.ply = 0;
                const rootMoves = this.generate(s, 1);
                this.deadline = savedDeadline; this.nodeLimit = savedLimit;
                move = rootMoves[0];
                this.tt.set(key(s), { depth: -1, extension: 0, move, moves: rootMoves });
                for (let depth = 1; depth <= 32; depth++) {
                    try {
                        const result = this.negamax(s, depth, -INF, INF, 0);
                        const entry = this.tt.get(key(s));
                        if (entry) move = entry.move;
                        value = result; completedDepth = depth;
                        // A mate in the selected tree is useful for stopping,
                        // but only the full no-wall solver proves exact play.
                        if (Math.abs(value) > WIN / 2) break;
                    } catch (error) { if (error !== ABORT) throw error; break; }
                }
            }
        }
        this.lastStats = { nodes: this.nodes, iters: this.nodes, depth: completedDepth,
            value, exact, selective: !exact, elapsedMs: now() - started, wallProbes: this.wallProbes,
            ttHits: this.ttHits, cutoffs: this.cutoffs, move };
        return move;
    }
}
const api = { Search };
root.QSearch = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
