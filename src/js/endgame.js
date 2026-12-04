"use strict";

/*
* endgame.js: exact solver for positions where neither player has walls left.
*
* With no walls left the board never changes, so the game is just the two pawns
* moving (jumps included). That is 81 * 81 * 2 states, small enough to solve
* completely by retrograde analysis: a state is a win for the player to move if some
* move reaches the goal or leads to a state that is lost for the opponent, and a
* loss if every move leads to a state won by the opponent. States never resolved
* are draws (both sides can avoid losing forever), which basically never happens.
*
* Layer-by-layer retrograde BFS resolves states synchronously: wave k resolves
* exactly the states with depth k (plies to the end with best play). Instead of
* materializing a reverse-edge graph, predecessors are generated on the fly from
* `open` (95% of states have non-adjacent pawns, so predecessors are simply the
* open neighbors of the landing cell).
*/
(function (root) {

const Q = root.QEngine || (typeof require === "function" ? require("./engine.js") : null);
const { UP, DOWN, LEFT, RIGHT } = Q;

const NS = 81 * 81 * 2;

// Popcount of a 4-bit open-edge nibble (0..15).
const POP4 = new Uint8Array([0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4]);

// Reusable scratch buffers for RaceTable construction (one copy per worker thread).
const outDeg = new Uint8Array(NS);
const queueA = new Int16Array(NS);
const queueB = new Int16Array(NS);
const moveBuf = new Int16Array(8);
const predBuf = new Int8Array(8);

// idx = (p0 * 81 + p1) * 2 + turn
function stateIndex(p0, p1, turn) { return (p0 * 81 + p1) * 2 + turn; }

// Writes all cells `src` from which a pawn can legally move to `dest` in one move
// when the opponent occupies `op`. Returns how many predecessor cells were written.
function pawnPredecessors(open, dest, op, out) {
    const od = open[dest];
    let n = 0;
    if (od & UP) {
        const a = dest - 9;
        if (a !== op) out[n++] = a;
        else {
            const oa = open[a];
            if (oa & UP) out[n++] = a - 9; // straight jump down over op
            // diagonal jumps into dest (which is DOWN of op): mover came from LEFT or RIGHT of op when opposite is blocked
            if ((oa & LEFT) && !(oa & RIGHT)) out[n++] = a - 1;
            if ((oa & RIGHT) && !(oa & LEFT)) out[n++] = a + 1;
        }
    }
    if (od & DOWN) {
        const a = dest + 9;
        if (a !== op) out[n++] = a;
        else {
            const oa = open[a];
            if (oa & DOWN) out[n++] = a + 9; // straight jump up over op
            if ((oa & LEFT) && !(oa & RIGHT)) out[n++] = a - 1;
            if ((oa & RIGHT) && !(oa & LEFT)) out[n++] = a + 1;
        }
    }
    if (od & LEFT) {
        const a = dest - 1;
        if (a !== op) out[n++] = a;
        else {
            const oa = open[a];
            if (oa & LEFT) out[n++] = a - 1; // straight jump right over op
            // diagonal jumps into dest (RIGHT of op): mover came from UP or DOWN of op when opposite is blocked
            if ((oa & UP) && !(oa & DOWN)) out[n++] = a - 9;
            if ((oa & DOWN) && !(oa & UP)) out[n++] = a + 9;
        }
    }
    if (od & RIGHT) {
        const a = dest + 1;
        if (a !== op) out[n++] = a;
        else {
            const oa = open[a];
            if (oa & RIGHT) out[n++] = a + 1; // straight jump left over op
            if ((oa & UP) && !(oa & DOWN)) out[n++] = a - 9;
            if ((oa & DOWN) && !(oa & UP)) out[n++] = a + 9;
        }
    }
    return n;
}

// Counts legal pawn moves from `me` when opponent is at `op` (used only for adjacent pairs).
function countAdjMoves(open, me, op) {
    const o = open[me];
    let n = POP4[o] - 1; // the direction toward `op` is replaced by jump moves
    const oa = open[op];
    const diff = op - me;
    if (diff === -9) {
        n += (oa & UP) ? 1 : (((oa & LEFT) ? 1 : 0) + ((oa & RIGHT) ? 1 : 0));
    } else if (diff === 9) {
        n += (oa & DOWN) ? 1 : (((oa & LEFT) ? 1 : 0) + ((oa & RIGHT) ? 1 : 0));
    } else if (diff === -1) {
        n += (oa & LEFT) ? 1 : (((oa & UP) ? 1 : 0) + ((oa & DOWN) ? 1 : 0));
    } else {
        n += (oa & RIGHT) ? 1 : (((oa & UP) ? 1 : 0) + ((oa & DOWN) ? 1 : 0));
    }
    return n;
}

class RaceTable {
    // base: an engine State whose walls are the fixed layout. Pawn positions are ignored.
    constructor(base) {
        const val = new Int8Array(NS);       // +1 win, -1 loss for the player to move, 0 unknown/draw
        const depth = new Int16Array(NS);    // plies to the end with best play
        const open = base.open;
        const blocked = new Uint8Array(81), done0 = new Uint8Array(81), done1 = new Uint8Array(81);
        for (let c = 0; c < 81; c++) {
            blocked[c] = base.isBarrier(c);
            done0[c] = base.isGoal(0, c); done1[c] = base.isGoal(1, c);
        }

        // 1. Initialize outDeg for all states using the fast non-adjacent degree POP4[open[cell]],
        //    and push terminal states (p0Done || p1Done) onto the wave-0 queue.
        let curQ = queueA, nextQ = queueB;
        let curLen = 0, nextLen = 0;

        for (let p0 = 0; p0 < 81; p0++) {
            if (blocked[p0]) continue;
            const d0 = POP4[open[p0]];
            let idx = p0 * 162;
            if (done0[p0]) {
                for (let p1 = 0; p1 < 81; p1++, idx += 2) {
                    if (p1 === p0 || blocked[p1]) continue;
                    val[idx] = -1; curQ[curLen++] = idx;
                    val[idx + 1] = -1; curQ[curLen++] = idx + 1;
                }
            } else {
                for (let p1 = 0; p1 < 81; p1++, idx += 2) {
                    if (p1 === p0 || blocked[p1]) continue;
                    if (done1[p1]) {
                        val[idx] = -1; curQ[curLen++] = idx;
                        val[idx + 1] = -1; curQ[curLen++] = idx + 1;
                    } else {
                        outDeg[idx] = d0;
                        outDeg[idx + 1] = POP4[open[p1]];
                    }
                }
            }
        }

        // 2. Patch exact outDeg for the ~250 open-adjacent pairs (p0, p1) where jumps apply.
        for (let p0 = 0; p0 < 81; p0++) {
            if (done0[p0]) continue;
            const o0 = open[p0];
            if (o0 & UP) {
                const p1 = p0 - 9;
                if (!done1[p1]) {
                    const idx = (p0 * 81 + p1) * 2;
                    outDeg[idx] = countAdjMoves(open, p0, p1);
                    outDeg[idx + 1] = countAdjMoves(open, p1, p0);
                }
            }
            if (o0 & DOWN) {
                const p1 = p0 + 9;
                if (!done1[p1]) {
                    const idx = (p0 * 81 + p1) * 2;
                    outDeg[idx] = countAdjMoves(open, p0, p1);
                    outDeg[idx + 1] = countAdjMoves(open, p1, p0);
                }
            }
            if (o0 & LEFT) {
                const p1 = p0 - 1;
                if (!done1[p1]) {
                    const idx = (p0 * 81 + p1) * 2;
                    outDeg[idx] = countAdjMoves(open, p0, p1);
                    outDeg[idx + 1] = countAdjMoves(open, p1, p0);
                }
            }
            if (o0 & RIGHT) {
                const p1 = p0 + 1;
                if (!done1[p1]) {
                    const idx = (p0 * 81 + p1) * 2;
                    outDeg[idx] = countAdjMoves(open, p0, p1);
                    outDeg[idx + 1] = countAdjMoves(open, p1, p0);
                }
            }
        }

        // A custom map can leave a player stuck with neither pawn on a goal.
        // Leave that position unresolved, as the referee does.
        if (!base.rules.custom) {
            // A boxed-in pocket on a row-goal board is unreachable in play.
            for (let i = 0; i < NS; i++) {
                if (val[i] === 0 && outDeg[i] === 0) {
                    const pair = i >> 1;
                    const p0 = (pair / 81) | 0;
                    if (p0 !== pair - p0 * 81) {
                        val[i] = -1; depth[i] = 1; nextQ[nextLen++] = i;
                    }
                }
            }
        }

        // 3. Synchronous layer-by-layer retrograde BFS: wave `sweep` resolves all states at exact depth `sweep`.
        const maxSweep = base.rules.custom ? NS : 400;
        for (let sweep = 1; sweep < maxSweep && curLen > 0; sweep++) {
            for (let q = 0; q < curLen; q++) {
                const c = curQ[q];
                const nt = c & 1;
                const pair = c >> 1;
                const p0 = (pair / 81) | 0;
                const p1 = pair - p0 * 81;
                const isLoss = val[c] === -1;

                if (nt === 1) {
                    // Pawn 0 just moved to p0; opponent pawn 1 stayed at p1. Predecessors have turn = 0.
                    const np = pawnPredecessors(open, p0, p1, predBuf);
                    const p1Off = p1 * 2;
                    if (isLoss) {
                        for (let k = 0; k < np; k++) {
                            const p = predBuf[k] * 162 + p1Off;
                            if (val[p] === 0) { val[p] = 1; depth[p] = sweep; nextQ[nextLen++] = p; }
                        }
                    } else {
                        for (let k = 0; k < np; k++) {
                            const p = predBuf[k] * 162 + p1Off;
                            if (val[p] === 0 && --outDeg[p] === 0) { val[p] = -1; depth[p] = sweep; nextQ[nextLen++] = p; }
                        }
                    }
                } else {
                    // Pawn 1 just moved to p1; opponent pawn 0 stayed at p0. Predecessors have turn = 1.
                    const np = pawnPredecessors(open, p1, p0, predBuf);
                    const p0Base = p0 * 162 + 1;
                    if (isLoss) {
                        for (let k = 0; k < np; k++) {
                            const p = p0Base + predBuf[k] * 2;
                            if (val[p] === 0) { val[p] = 1; depth[p] = sweep; nextQ[nextLen++] = p; }
                        }
                    } else {
                        for (let k = 0; k < np; k++) {
                            const p = p0Base + predBuf[k] * 2;
                            if (val[p] === 0 && --outDeg[p] === 0) { val[p] = -1; depth[p] = sweep; nextQ[nextLen++] = p; }
                        }
                    }
                }
            }
            const tmp = curQ; curQ = nextQ; nextQ = tmp;
            curLen = nextLen; nextLen = 0;
        }

        this.val = val;
        this.depth = depth;
    }

    // Value in [0,1] for the player to move in state s (1 = forced win, 0 = forced loss).
    valueToMove(s) {
        const v = this.val[stateIndex(s.pos[0], s.pos[1], s.turn & 1)];
        return v === 1 ? 1 : v === -1 ? 0 : 0.5;
    }

    // Best pawn move for the player to move: fastest win, else a draw, else the slowest loss.
    bestMove(s) {
        const t = s.turn & 1;
        const distMap = s.distMap(t, new Int8Array(81));
        const n = s.pawnMoves(moveBuf);
        let best = -1, bestKey = -Infinity;
        for (let k = 0; k < n; k++) {
            const q0 = t === 0 ? moveBuf[k] : s.pos[0], q1 = t === 1 ? moveBuf[k] : s.pos[1];
            const c = stateIndex(q0, q1, t ^ 1);
            const v = this.val[c], d = this.depth[c];
            // Child value is for the opponent: their loss is our win. Fastest win first.
            // When every move loses against perfect play, race forward (a human may slip)
            // rather than drag the game out by shuffling: rank lost moves by our distance.
            const key = v === -1 ? NS - d : v === 0 ? 0 : -1000 - (distMap ? distMap[moveBuf[k]] * 10 : 0) + d / 1000;
            if (key > bestKey) { bestKey = key; best = moveBuf[k]; }
        }
        return best;
    }
}

// Key for the goals, barriers and placed fences.
function layoutKey(s) {
    return `${s.hWallLo},${s.hWallHi},${s.vWallLo},${s.vWallHi},${s.rules.key}`;
}

const api = { RaceTable, layoutKey, stateIndex };
root.QEndgame = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
