"use strict";

/*
* bot.js: the new Quoridor bot. Monte Carlo tree search on the fast engine (engine.js).
*
* Differences from the original ai.js:
* 1. Speed: positions live in typed arrays, and each iteration copies the root once
*    instead of cloning 2D object arrays and replaying the line from the root.
* 2. Truncated rollouts: instead of playing every rollout to the end of the game,
*    play a few plies with the original rollout policy, then score the position by
*    the shortest-path race (distance difference, whose turn it is, walls left).
* 3. A time budget instead of a fixed rollout count.
* It keeps the original's move-generation heuristics ("probable" walls, and only
* shortest-path pawn moves plus path-blocking walls once the opponent is out of walls).
*/
(function (root) {

const Q = root.QEngine || (typeof require === "function" ? require("./engine.js") : null);
const E = root.QEndgame || (typeof require === "function" ? require("./endgame.js") : null);
const { State, H0, V0 } = Q;

const DEFAULTS = {
    timeMs: 450,          // search time per move
    maxIters: Infinity,   // or a fixed iteration count (for deterministic tests)
    c: 0.2,               // UCT constant inside the sqrt, as in the original
    rolloutPlies: 6,      // plies of the original rollout policy before scoring
    evalScale: 0.55,      // logistic slope on the race margin (in steps)
    wallWeight: 0.6,      // steps one spare wall is worth
    tempo: 0.5,           // the player to move is half a step ahead
    raceScale: 2.5,       // slope once nobody has walls (the race is nearly decided)
    wallSet: "orig",      // "orig" = probable walls; "union" = probable + path-blocking walls
    progressMargin: 0.05, // take a forward step if it scores within this of the top choice
    reuse: 1,             // keep the searched subtree between moves (1 = on)
    maxNewSolves: 3,      // exact no-walls endgame solves allowed per move (each about 10-30 ms)
};

class Node {
    constructor(move, parent) {
        this.move = move;
        this.parent = parent;
        this.children = null;
        this.n = 0;
        this.w = 0;       // value for the player who made this move
        this.terminal = false;
        this.exact = -1;  // exact value for the player who made this move (endgame solver), -1 = none
    }
}

function sameArr(a, b) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

function sameState(a, b) {
    return a.turn === b.turn && sameArr(a.pos, b.pos) && sameArr(a.goal, b.goal) && sameArr(a.wallsLeft, b.wallsLeft)
        && sameArr(a.hWall, b.hWall) && sameArr(a.vWall, b.vWall);
}

const now = (typeof performance !== "undefined" && performance.now) ? () => performance.now() : () => Date.now();

class Bot {
    constructor(opts = {}) {
        this.o = Object.assign({}, DEFAULTS, opts);
        this.rand = this.o.rand || Math.random;
        this.s = new State();
        this.buf = new Int16Array(160);
        this.pawnBuf = new Int16Array(8);
        this.map0 = new Int8Array(81);
        this.map1 = new Int8Array(81);
        this.fromMap = new Int8Array(81);
        this.queue = new Int16Array(96);
        this.markH = new Uint8Array(64);
        this.markV = new Uint8Array(64);
        this.lastStats = null;
        this.raceCache = new Map();   // wall layout -> RaceTable (no-walls endgames)
        this.newSolvesLeft = 0;
    }

    // Exact table for a no-walls position, or null if the solve budget for this move is spent.
    raceTable(s) {
        const key = E.layoutKey(s);
        let tab = this.raceCache.get(key);
        if (tab) return tab;
        if (this.newSolvesLeft <= 0) return null;
        this.newSolvesLeft--;
        tab = new E.RaceTable(s);
        if (this.raceCache.size >= 16) this.raceCache.delete(this.raceCache.keys().next().value);
        this.raceCache.set(key, tab);
        return tab;
    }

    // Takes an engine State, returns a move code.
    chooseMove(rootState) {
        const t0 = now();
        const o = this.o;

        // Original heuristic: first move of each pawn goes straight forward if that is a shortest step.
        if (rootState.turn < 2) {
            const m = this.firstMove(rootState);
            if (m >= 0) { this.prevRoot = null; this.lastStats = { iters: 0, ms: now() - t0, winRate: 0.5 }; return m; }
        }

        if (rootState.winner !== -1) throw new Error("chooseMove called on a finished game");
        this.newSolvesLeft = o.maxNewSolves;

        // No walls left on either side: play the exact endgame move.
        if (rootState.wallsLeft[0] === 0 && rootState.wallsLeft[1] === 0) {
            const tab = this.raceTable(rootState);
            if (tab) {
                const m = tab.bestMove(rootState);
                this.prevRoot = null;
                this.lastStats = { iters: 0, ms: now() - t0, winRate: tab.valueToMove(rootState), solved: true };
                return m;
            }
        }

        const reused = o.reuse ? this.reuseRoot(rootState) : null;
        const root = reused || new Node(-1, null);
        const s = this.s;
        let iters = 0;
        const deadline = t0 + o.timeMs;
        while (iters < o.maxIters || root.children === null) {
            if ((iters & 31) === 0 && iters > 0 && root.children !== null && now() >= deadline) break;
            iters++;
            s.copyFrom(rootState);
            let node = root;
            // Selection
            while (node.children !== null && !node.terminal && node.exact < 0) {
                node = this.selectChild(node);
                s.play(node.move);
            }
            let value;
            if (node.terminal) {
                value = 1; // only the player who just moved can have won
            } else if (node.exact >= 0) {
                value = node.exact;
            } else if (node.n === 0 && node !== root) {
                value = this.leafValue(node, s);
            } else {
                // Expansion
                this.expand(node, s);
                const child = node.children[(this.rand() * node.children.length) | 0];
                s.play(child.move);
                node = child;
                value = this.leafValue(node, s);
            }
            // Backpropagation
            while (node !== null) {
                node.n++;
                node.w += value;
                value = 1 - value;
                node = node.parent;
            }
            if (root.children !== null && root.children.length === 1) break;
        }

        // Most visits wins; ties go to the higher mean value.
        let best = root.children[0];
        for (const ch of root.children) {
            if (ch.n > best.n || (ch.n === best.n && ch.n > 0 && ch.w / ch.n > best.w / best.n)) best = ch;
        }
        best = this.preferProgress(root, rootState, best);
        this.lastStats = { iters, ms: now() - t0, winRate: best.n ? best.w / best.n : 0.5, reusedVisits: reused ? reused.n - iters : 0 };
        this.prevRoot = root;
        this.prevState = rootState.clone();
        this.lastMove = best.move;
        return best.move;
    }

    // When the search is nearly indifferent, step toward the goal instead of sideways or back.
    // Without this, a bot that is clearly winning (every move scores ~0.9) or clearly losing
    // wanders back and forth, and a human catches up (Jason's game, 2026-11-28).
    preferProgress(root, rootState, best) {
        if (best.move >= H0) return best; // a wall: leave it
        const t = rootState.turn & 1;
        const map = rootState.distMap(t, this.map0);
        const here = map[rootState.pos[t]];
        if (map[best.move] < here) return best; // already a step forward
        const mean = x => (x.n ? x.w / x.n : 0);
        let fwd = null;
        for (const ch of root.children) {
            if (ch.move < H0 && map[ch.move] < here && (!fwd || ch.n > fwd.n)) fwd = ch;
        }
        if (!fwd) return best;
        const losing = mean(best) < 0.1; // original heuristic: when lost, keep racing
        if (losing || mean(fwd) >= mean(best) - this.o.progressMargin) return fwd;
        return best;
    }

    // If rootState is the position after our last move plus one opponent move, return the
    // matching grandchild of the last search tree (detached), else null.
    reuseRoot(rootState) {
        const prev = this.prevRoot;
        if (!prev || !prev.children || !this.prevState) return null;
        const mine = prev.children.find(c => c.move === this.lastMove);
        if (!mine || !mine.children) return null;
        const tmp = (this.tmp = this.tmp || new State());
        tmp.copyFrom(this.prevState);
        tmp.play(mine.move);
        if (tmp.winner !== -1 || tmp.turn + 1 !== rootState.turn) return null;
        const op = tmp.turn & 1;
        let x = -1;
        if (tmp.pos[op] !== rootState.pos[op]) x = rootState.pos[op];
        else {
            for (let k = 0; k < 64 && x < 0; k++) {
                if (tmp.hWall[k] !== rootState.hWall[k]) x = H0 + k;
                else if (tmp.vWall[k] !== rootState.vWall[k]) x = V0 + k;
            }
        }
        const g = mine.children.find(c => c.move === x);
        if (!g || g.terminal || g.exact >= 0) return null;
        tmp.play(x);
        if (!sameState(tmp, rootState)) return null;
        g.parent = null;
        g.move = -1;
        return g;
    }

    // First value of a freshly reached node: a win, an exact endgame value, or the evaluation.
    leafValue(node, s) {
        if (s.winner !== -1) { node.terminal = true; return 1; }
        if (s.wallsLeft[0] === 0 && s.wallsLeft[1] === 0) {
            const tab = this.raceTable(s);
            if (tab) { node.exact = 1 - tab.valueToMove(s); return node.exact; }
        }
        return this.evaluate(s);
    }

    firstMove(st) {
        const t = st.turn & 1;
        st.distMap(t, this.map0);
        const n = st.pawnMoves(this.pawnBuf);
        const fwd = st.pos[t] + (st.goal[t] === 0 ? -9 : 9);
        let bestD = 99;
        for (let i = 0; i < n; i++) bestD = Math.min(bestD, this.map0[this.pawnBuf[i]]);
        for (let i = 0; i < n; i++) if (this.pawnBuf[i] === fwd && this.map0[fwd] === bestD) return fwd;
        return -1;
    }

    selectChild(node) {
        const logN = Math.log(node.n), c = this.o.c, ch = node.children;
        let best = null, bestU = -Infinity, ties = 0;
        for (let i = 0; i < ch.length; i++) {
            const x = ch[i];
            let u;
            if (x.n === 0) u = Infinity;
            else u = x.w / x.n + Math.sqrt(c * logN / x.n);
            if (u > bestU) { bestU = u; best = x; ties = 1; }
            else if (u === bestU) { ties++; if (this.rand() * ties < 1) best = x; }
        }
        return best;
    }

    expand(node, s) {
        const t = s.turn & 1, op = t ^ 1;
        const children = [];
        const pb = this.pawnBuf;
        const np = s.pawnMoves(pb);
        const myMap = s.distMap(t, this.map0);
        // A pawn move that wins now is the only move worth considering.
        for (let i = 0; i < np; i++) {
            if (myMap[pb[i]] === 0) { node.children = [new Node(pb[i], node)]; return; }
        }
        if (s.wallsLeft[op] > 0 || s.wallsLeft[t] === 0) {
            // All pawn moves. (With no walls on either side, pruning to shortest steps can
            // throw away the only winning move, so keep them all; the solver usually decides first.)
            for (let i = 0; i < np; i++) children.push(new Node(pb[i], node));
        } else {
            // Original heuristic: opponent has no walls, so only shortest-path pawn moves.
            let bestD = 99;
            for (let i = 0; i < np; i++) if (myMap[pb[i]] < bestD) bestD = myMap[pb[i]];
            for (let i = 0; i < np; i++) if (myMap[pb[i]] === bestD) children.push(new Node(pb[i], node));
        }
        if (s.wallsLeft[t] > 0) {
            const mh = this.markH, mv = this.markV;
            mh.fill(0); mv.fill(0);
            if (s.wallsLeft[op] > 0 || this.o.wallSet === "union") {
                const n = s.probableWalls(this.buf);
                for (let i = 0; i < n; i++) {
                    const m = this.buf[i];
                    if (m < V0) mh[m - H0] = 1; else mv[m - V0] = 1;
                }
            }
            if (s.wallsLeft[op] === 0 || this.o.wallSet === "union") {
                this.markPathBlockingWalls(s, op, mh, mv);
            }
            for (let k = 0; k < 64; k++) if (mh[k] && s.canPlaceH(k)) children.push(new Node(H0 + k, node));
            for (let k = 0; k < 64; k++) if (mv[k] && s.canPlaceV(k)) children.push(new Node(V0 + k, node));
        }
        node.children = children;
    }

    // Marks walls that cut an edge on some shortest path of pawn p, plus walls beside p
    // (the original's getValidNextWallsDisturbPathOf). Only free slots are marked.
    markPathBlockingWalls(s, p, mh, mv) {
        const goalMap = s.distMap(p, this.map1);
        const from = this.distFrom(s, s.pos[p], this.fromMap);
        const D = goalMap[s.pos[p]];
        const open = s.open;
        for (let x = 0; x < 81; x++) {
            if (from[x] + goalMap[x] !== D) continue;
            const r = (x / 9) | 0, c = x % 9, o = open[x], fx = from[x] + 1;
            if ((o & Q.DOWN) && fx + goalMap[x + 9] === D) { if (c < 8) mh[r * 8 + c] = 1; if (c > 0) mh[r * 8 + c - 1] = 1; }
            if ((o & Q.UP) && fx + goalMap[x - 9] === D) { if (c < 8) mh[(r - 1) * 8 + c] = 1; if (c > 0) mh[(r - 1) * 8 + c - 1] = 1; }
            if ((o & Q.RIGHT) && fx + goalMap[x + 1] === D) { if (r < 8) mv[r * 8 + c] = 1; if (r > 0) mv[(r - 1) * 8 + c] = 1; }
            if ((o & Q.LEFT) && fx + goalMap[x - 1] === D) { if (r < 8) mv[r * 8 + c - 1] = 1; if (r > 0) mv[(r - 1) * 8 + c - 1] = 1; }
        }
        Q.besidePawn(s.pos[p], mh, mv);
        for (let k = 0; k < 64; k++) { if (!s.hOk[k]) mh[k] = 0; if (!s.vOk[k]) mv[k] = 0; }
    }

    distFrom(s, start, out) {
        out.fill(99);
        const open = s.open, q = this.queue;
        let head = 0, tail = 0;
        out[start] = 0; q[tail++] = start;
        while (head < tail) {
            const c = q[head++], o = open[c], nd = out[c] + 1;
            if ((o & Q.UP) && out[c - 9] === 99) { out[c - 9] = nd; q[tail++] = c - 9; }
            if ((o & Q.DOWN) && out[c + 9] === 99) { out[c + 9] = nd; q[tail++] = c + 9; }
            if ((o & Q.LEFT) && out[c - 1] === 99) { out[c - 1] = nd; q[tail++] = c - 1; }
            if ((o & Q.RIGHT) && out[c + 1] === 99) { out[c + 1] = nd; q[tail++] = c + 1; }
        }
        return out;
    }

    // Value in [0, 1] for the player who just moved (the one not to move in s).
    // s is scratch and gets changed.
    evaluate(s) {
        const o = this.o;
        const mover = (s.turn & 1) ^ 1;
        const m0 = this.map0, m1 = this.map1;
        s.distMap(0, m0); s.distMap(1, m1);
        let flag = false;
        for (let ply = 0; ply < o.rolloutPlies; ply++) {
            const t = s.turn & 1;
            const map = t === 0 ? m0 : m1;
            const r = this.rand();
            if (r < 0.7) {
                flag = false;
                s.movePawn(this.pickPawn(s, map, true));
            } else if (!flag && s.wallsLeft[t] > 0) {
                const m = this.pickProbableWall(s);
                if (m >= 0) { s.play(m); s.distMap(0, m0); s.distMap(1, m1); }
                else { flag = true; ply--; } // no wall found: this ply still has to be played
            } else {
                flag = false;
                s.movePawn(this.pickPawn(s, map, false));
            }
            if (s.winner !== -1) return s.winner === mover ? 1 : 0;
        }
        const t = s.turn & 1;
        const dMe = (t === 0 ? m0 : m1)[s.pos[t]], dOp = (t === 0 ? m1 : m0)[s.pos[t ^ 1]];
        let v;
        if (s.wallsLeft[0] === 0 && s.wallsLeft[1] === 0) {
            v = 1 / (1 + Math.exp(-o.raceScale * (dOp - dMe + o.tempo)));
        } else {
            const x = dOp - dMe + o.tempo + o.wallWeight * (s.wallsLeft[t] - s.wallsLeft[t ^ 1]);
            v = 1 / (1 + Math.exp(-o.evalScale * x));
        }
        return t === mover ? v : 1 - v;
    }

    // Random legal pawn move among the closest (toward=true) or farthest (backward step) cells.
    pickPawn(s, map, toward) {
        const pb = this.pawnBuf, n = s.pawnMoves(pb);
        let best = toward ? 99 : -1, cnt = 0, pick = pb[0];
        for (let i = 0; i < n; i++) {
            const d = map[pb[i]];
            if (toward ? d < best : d > best) { best = d; cnt = 1; pick = pb[i]; }
            else if (d === best) { cnt++; if (this.rand() * cnt < 1) pick = pb[i]; }
        }
        return pick;
    }

    // Random legal wall from the original's probable set, or -1.
    pickProbableWall(s) {
        const buf = this.buf;
        let n = s.probableWalls(buf);
        while (n > 0) {
            const i = (this.rand() * n) | 0, m = buf[i];
            if (m < V0 ? s.canPlaceH(m - H0) : s.canPlaceV(m - V0)) return m;
            buf[i] = buf[--n];
        }
        return -1;
    }
}

const api = { Bot, DEFAULTS };
root.QBot = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
