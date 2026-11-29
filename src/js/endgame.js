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
* Sweeps are synchronous, so a state resolved in sweep k is won or lost in exactly
* k of the mover's... plies: the depth is the number of plies to the end with best play.
*/
(function (root) {

const Q = root.QEngine || (typeof require === "function" ? require("./engine.js") : null);

const NS = 81 * 81 * 2;
const MAXC = 6;

// idx = (p0 * 81 + p1) * 2 + turn
function stateIndex(p0, p1, turn) { return (p0 * 81 + p1) * 2 + turn; }

class RaceTable {
    // base: an engine State whose walls are the fixed layout. Pawn positions are ignored.
    constructor(base) {
        const s = base.clone();
        s.winner = -1;
        const val = new Int8Array(NS);       // +1 win, -1 loss for the player to move, 0 unknown/draw
        const depth = new Int16Array(NS);    // plies to the end with best play
        const kids = new Int16Array(NS * MAXC).fill(-1);  // child state indices; -2 = immediate win
        const live = new Uint8Array(NS);     // 1 = real, unresolved position
        const buf = new Int16Array(8);
        const g0 = s.goal[0] * 9, g1 = s.goal[1] * 9;
        for (let p0 = 0; p0 < 81; p0++) {
            const p0Done = p0 >= g0 && p0 < g0 + 9;
            for (let p1 = 0; p1 < 81; p1++) {
                if (p1 === p0) continue;
                const p1Done = p1 >= g1 && p1 < g1 + 9;
                for (let t = 0; t < 2; t++) {
                    const i = stateIndex(p0, p1, t);
                    if (p0Done || p1Done) {
                        // Game already over: the player who just moved won, so the player to move lost.
                        val[i] = -1; depth[i] = 0;
                        continue;
                    }
                    live[i] = 1;
                    s.pos[0] = p0; s.pos[1] = p1; s.turn = t;
                    const n = s.pawnMoves(buf);
                    for (let k = 0; k < n; k++) {
                        const q0 = t === 0 ? buf[k] : p0, q1 = t === 1 ? buf[k] : p1;
                        kids[i * MAXC + k] = stateIndex(q0, q1, t ^ 1);
                    }
                }
            }
        }
        // Synchronous sweeps: sweep k resolves exactly the states with depth k.
        const newVal = new Int8Array(NS);
        for (let sweep = 1; sweep < 400; sweep++) {
            let changed = 0;
            for (let i = 0; i < NS; i++) {
                if (!live[i] || val[i] !== 0) continue;
                let anyLoss = false, allWin = true;
                for (let k = 0; k < MAXC; k++) {
                    const c = kids[i * MAXC + k];
                    if (c < 0) break;
                    const v = val[c];
                    if (v === -1) { anyLoss = true; break; }
                    if (v !== 1) allWin = false;
                }
                if (anyLoss) { newVal[i] = 1; changed++; }
                else if (allWin) { newVal[i] = -1; changed++; }
            }
            if (changed === 0) break;
            for (let i = 0; i < NS; i++) {
                if (newVal[i] !== 0) { val[i] = newVal[i]; depth[i] = sweep; newVal[i] = 0; }
            }
        }
        this.val = val;
        this.depth = depth;
        this.kids = kids;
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
        const buf = new Int16Array(8);
        const n = s.pawnMoves(buf);
        let best = buf[0], bestKey = -Infinity;
        for (let k = 0; k < n; k++) {
            const q0 = t === 0 ? buf[k] : s.pos[0], q1 = t === 1 ? buf[k] : s.pos[1];
            const c = stateIndex(q0, q1, t ^ 1);
            const v = this.val[c], d = this.depth[c];
            // Child value is for the opponent: their loss is our win. Fastest win first.
            // When every move loses against perfect play, race forward (a human may slip)
            // rather than drag the game out by shuffling: rank lost moves by our distance.
            const key = v === -1 ? 1000 - d : v === 0 ? 0 : -1000 - (distMap ? distMap[buf[k]] * 10 : 0) + d / 1000;
            if (key > bestKey) { bestKey = key; best = buf[k]; }
        }
        return best;
    }
}

// Key for a wall layout (which slots hold walls).
function layoutKey(s) {
    let key = "";
    for (let k = 0; k < 64; k++) { if (s.hWall[k]) key += "h" + k; if (s.vWall[k]) key += "v" + k; }
    return key;
}

const api = { RaceTable, layoutKey, stateIndex };
root.QEndgame = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
