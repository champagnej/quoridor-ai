"use strict";

/*
* engine.js: a fast Quoridor rules engine with exactly the rules of game.js.
*
* Why it exists: the original engine copies 2D arrays of objects and replays every
* move from the root for each rollout. This one keeps the whole position in a few
* typed arrays, so copying a position is a handful of memcpy calls and a path check
* is a DFS over 81 small integers.
*
* Board: cell = row * 9 + col, rows 0..8, cols 0..8.
* Move codes (one integer per move):
*   0..80     move the pawn to that cell
*   81..144   horizontal wall at slot s = row * 8 + col  (code 81 + s)
*   145..208  vertical wall at slot s                     (code 145 + s)
* A horizontal wall at (r, c) blocks r<->r+1 for columns c and c+1.
* A vertical wall at (r, c) blocks c<->c+1 for rows r and r+1.
* Pawn 0 moves first. The rules match game.js, including the diagonal jump only
* when a wall or the board edge is behind the other pawn, and the original's
* "a wall must touch two points to be able to block a path" shortcut.
*/
(function (root) {

const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8;
const H0 = 81, V0 = 145, NUM_MOVE_CODES = 209;

const OPEN0 = new Uint8Array(81);
for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
        let b = 0;
        if (r > 0) b |= UP;
        if (r < 8) b |= DOWN;
        if (c > 0) b |= LEFT;
        if (c < 8) b |= RIGHT;
        OPEN0[r * 9 + c] = b;
    }
}

// Scratch buffers shared by every State. Each worker thread has its own copy.
const stack = new Int16Array(96);
const queue = new Int16Array(96);
const seen = new Uint32Array(81);
let stamp = 0;
function nextStamp() {
    stamp++;
    if (stamp === 0xffffffff) {
        seen.fill(0);
        stamp = 1;
    }
    return stamp;
}

class State {
    constructor() {
        this.pos = new Int8Array(2);        // cell of each pawn
        this.goal = new Int8Array(2);       // goal row of each pawn
        this.wallsLeft = new Int8Array(2);
        this.open = new Uint8Array(81);     // UP/DOWN/LEFT/RIGHT bits per cell
        this.hWall = new Uint8Array(64);    // placed walls
        this.vWall = new Uint8Array(64);
        this.hOk = new Uint8Array(64);      // slot free: no overlap or crossing (game.js validNextWalls)
        this.vOk = new Uint8Array(64);
        this.probH = new Uint8Array(64);    // game.js _probableNextWalls (walls near placed walls)
        this.probV = new Uint8Array(64);
        this.turn = 0;
        this.winner = -1;
        this.numWalls = 0;                  // walls on the board
    }

    // Same start as new Game(true): pawn 0 at (8,4) going to row 0.
    static initial() {
        const s = new State();
        s.pos[0] = 8 * 9 + 4; s.goal[0] = 0;
        s.pos[1] = 0 * 9 + 4; s.goal[1] = 8;
        s.wallsLeft[0] = 10; s.wallsLeft[1] = 10;
        s.open.set(OPEN0);
        s.hOk.fill(1); s.vOk.fill(1);
        return s;
    }

    copyFrom(o) {
        this.pos.set(o.pos); this.goal.set(o.goal); this.wallsLeft.set(o.wallsLeft);
        this.open.set(o.open);
        this.hWall.set(o.hWall); this.vWall.set(o.vWall);
        this.hOk.set(o.hOk); this.vOk.set(o.vOk);
        this.probH.set(o.probH); this.probV.set(o.probV);
        this.turn = o.turn; this.winner = o.winner; this.numWalls = o.numWalls;
        return this;
    }

    clone() {
        return new State().copyFrom(this);
    }

    // Build from an original game.js Game (or its structured clone from postMessage).
    static fromOriginal(game) {
        const s = new State();
        for (let i = 0; i < 2; i++) {
            const p = game.board.pawns[i];
            s.pos[i] = p.position.row * 9 + p.position.col;
            s.goal[i] = p.goalRow;
            s.wallsLeft[i] = p.numberOfLeftWalls;
        }
        for (let r = 0; r < 9; r++) {
            for (let c = 0; c < 9; c++) {
                let b = 0;
                if (r > 0 && game.openWays.upDown[r - 1][c]) b |= UP;
                if (r < 8 && game.openWays.upDown[r][c]) b |= DOWN;
                if (c > 0 && game.openWays.leftRight[r][c - 1]) b |= LEFT;
                if (c < 8 && game.openWays.leftRight[r][c]) b |= RIGHT;
                s.open[r * 9 + c] = b;
            }
        }
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const k = r * 8 + c;
                s.hWall[k] = game.board.walls.horizontal[r][c] ? 1 : 0;
                s.vWall[k] = game.board.walls.vertical[r][c] ? 1 : 0;
                s.hOk[k] = game.validNextWalls.horizontal[r][c] ? 1 : 0;
                s.vOk[k] = game.validNextWalls.vertical[r][c] ? 1 : 0;
                s.probH[k] = game._probableNextWalls.horizontal[r][c] ? 1 : 0;
                s.probV[k] = game._probableNextWalls.vertical[r][c] ? 1 : 0;
                s.numWalls += s.hWall[k] + s.vWall[k];
            }
        }
        s.turn = game._turn;
        s.winner = game.winner === null ? -1 : game.winner.index;
        return s;
    }

    get toMove() { return this.turn & 1; }

    // ---------- pawn moves ----------

    // Writes legal pawn destination cells into out, returns how many.
    pawnMoves(out) {
        const t = this.turn & 1, me = this.pos[t], op = this.pos[t ^ 1], open = this.open;
        const o = open[me];
        let n = 0;
        if (o & UP) {
            const a = me - 9;
            if (a !== op) out[n++] = a;
            else { const oa = open[a]; if (oa & UP) out[n++] = a - 9; else { if (oa & LEFT) out[n++] = a - 1; if (oa & RIGHT) out[n++] = a + 1; } }
        }
        if (o & DOWN) {
            const a = me + 9;
            if (a !== op) out[n++] = a;
            else { const oa = open[a]; if (oa & DOWN) out[n++] = a + 9; else { if (oa & LEFT) out[n++] = a - 1; if (oa & RIGHT) out[n++] = a + 1; } }
        }
        if (o & LEFT) {
            const a = me - 1;
            if (a !== op) out[n++] = a;
            else { const oa = open[a]; if (oa & LEFT) out[n++] = a - 1; else { if (oa & UP) out[n++] = a - 9; if (oa & DOWN) out[n++] = a + 9; } }
        }
        if (o & RIGHT) {
            const a = me + 1;
            if (a !== op) out[n++] = a;
            else { const oa = open[a]; if (oa & RIGHT) out[n++] = a + 1; else { if (oa & UP) out[n++] = a - 9; if (oa & DOWN) out[n++] = a + 9; } }
        }
        return n;
    }

    // ---------- paths ----------

    // Does pawn p have any path to its goal row? (Pawns are ignored, as in game.js.)
    canReach(p) {
        const goalLo = this.goal[p] * 9, goalHi = goalLo + 8;
        const start = this.pos[p];
        if (start >= goalLo && start <= goalHi) return true;
        const st = nextStamp(), open = this.open;
        let sp = 0;
        stack[sp++] = start;
        seen[start] = st;
        // Push the direction toward the goal last so it is popped first.
        const towardDown = this.goal[p] === 8;
        while (sp > 0) {
            const c = stack[--sp];
            const o = open[c];
            if (o & LEFT) { const d = c - 1; if (seen[d] !== st) { seen[d] = st; stack[sp++] = d; } }
            if (o & RIGHT) { const d = c + 1; if (seen[d] !== st) { seen[d] = st; stack[sp++] = d; } }
            if (towardDown) {
                if (o & UP) { const d = c - 9; if (seen[d] !== st) { seen[d] = st; stack[sp++] = d; } }
                if (o & DOWN) { const d = c + 9; if (seen[d] !== st) { if (d >= goalLo) return true; seen[d] = st; stack[sp++] = d; } }
            } else {
                if (o & DOWN) { const d = c + 9; if (seen[d] !== st) { seen[d] = st; stack[sp++] = d; } }
                if (o & UP) { const d = c - 9; if (seen[d] !== st) { if (d <= goalHi) return true; seen[d] = st; stack[sp++] = d; } }
            }
        }
        return false;
    }

    // Shortest distance from pawn p to its goal row (99 if cut off). Pawns ignored.
    dist(p) {
        const goalLo = this.goal[p] * 9, goalHi = goalLo + 8;
        const start = this.pos[p];
        if (start >= goalLo && start <= goalHi) return 0;
        const st = nextStamp(), open = this.open;
        // BFS by layers using the queue; dist tracked by layer boundaries.
        let head = 0, tail = 0;
        queue[tail++] = start;
        seen[start] = st;
        let layerEnd = tail, d = 0;
        while (head < tail) {
            const c = queue[head++];
            const o = open[c];
            if (o & UP) { const x = c - 9; if (seen[x] !== st) { if (x >= goalLo && x <= goalHi) return d + 1; seen[x] = st; queue[tail++] = x; } }
            if (o & DOWN) { const x = c + 9; if (seen[x] !== st) { if (x >= goalLo && x <= goalHi) return d + 1; seen[x] = st; queue[tail++] = x; } }
            if (o & LEFT) { const x = c - 1; if (seen[x] !== st) { seen[x] = st; queue[tail++] = x; } }
            if (o & RIGHT) { const x = c + 1; if (seen[x] !== st) { seen[x] = st; queue[tail++] = x; } }
            if (head === layerEnd) { d++; layerEnd = tail; }
        }
        return 99;
    }

    // Distance to pawn p's goal row from every cell, written into out (Int8Array(81)); 99 = cut off.
    distMap(p, out) {
        out.fill(99);
        const open = this.open, g = this.goal[p] * 9;
        let head = 0, tail = 0;
        for (let c = g; c < g + 9; c++) { out[c] = 0; queue[tail++] = c; }
        while (head < tail) {
            const c = queue[head++];
            const o = open[c], nd = out[c] + 1;
            if ((o & UP) && out[c - 9] === 99) { out[c - 9] = nd; queue[tail++] = c - 9; }
            if ((o & DOWN) && out[c + 9] === 99) { out[c + 9] = nd; queue[tail++] = c + 9; }
            if ((o & LEFT) && out[c - 1] === 99) { out[c - 1] = nd; queue[tail++] = c - 1; }
            if ((o & RIGHT) && out[c + 1] === 99) { out[c + 1] = nd; queue[tail++] = c + 1; }
        }
        return out;
    }

    // ---------- walls ----------

    // Port of game.js testIfConnectedOnTwoPointsForHorizontalWall.
    hTouchesTwo(r, c) {
        const H = this.hWall, V = this.vWall;
        const left = c === 0 || (c >= 1 && (V[r * 8 + c - 1] || (r >= 1 && V[(r - 1) * 8 + c - 1]) || (r <= 6 && V[(r + 1) * 8 + c - 1]) || (c >= 2 && H[r * 8 + c - 2])));
        const right = c === 7 || (c <= 6 && (V[r * 8 + c + 1] || (r >= 1 && V[(r - 1) * 8 + c + 1]) || (r <= 6 && V[(r + 1) * 8 + c + 1]) || (c <= 5 && H[r * 8 + c + 2])));
        const middle = (r >= 1 && V[(r - 1) * 8 + c]) || (r <= 6 && V[(r + 1) * 8 + c]);
        return !!((left && right) || (right && middle) || (middle && left));
    }

    // Port of game.js testIfConnectedOnTwoPointsForVerticalWall.
    vTouchesTwo(r, c) {
        const H = this.hWall, V = this.vWall;
        const top = r === 0 || (r >= 1 && (H[(r - 1) * 8 + c] || (c >= 1 && H[(r - 1) * 8 + c - 1]) || (c <= 6 && H[(r - 1) * 8 + c + 1]) || (r >= 2 && V[(r - 2) * 8 + c])));
        const bottom = r === 7 || (r <= 6 && (H[(r + 1) * 8 + c] || (c >= 1 && H[(r + 1) * 8 + c - 1]) || (c <= 6 && H[(r + 1) * 8 + c + 1]) || (r <= 5 && V[(r + 2) * 8 + c])));
        const middle = (c >= 1 && H[r * 8 + c - 1]) || (c <= 6 && H[r * 8 + c + 1]);
        return !!((top && bottom) || (bottom && middle) || (middle && top));
    }

    // Legal = free slot and both pawns keep a path. Walls-left is checked by the caller.
    canPlaceH(s) {
        if (!this.hOk[s]) return false;
        const r = s >> 3, c = s & 7;
        if (!this.hTouchesTwo(r, c)) return true;
        const open = this.open, a = r * 9 + c;
        open[a] &= ~DOWN; open[a + 1] &= ~DOWN; open[a + 9] &= ~UP; open[a + 10] &= ~UP;
        const ok = this.canReach(0) && this.canReach(1);
        open[a] |= DOWN; open[a + 1] |= DOWN; open[a + 9] |= UP; open[a + 10] |= UP;
        return ok;
    }

    canPlaceV(s) {
        if (!this.vOk[s]) return false;
        const r = s >> 3, c = s & 7;
        if (!this.vTouchesTwo(r, c)) return true;
        const open = this.open, a = r * 9 + c;
        open[a] &= ~RIGHT; open[a + 1] &= ~LEFT; open[a + 9] &= ~RIGHT; open[a + 10] &= ~LEFT;
        const ok = this.canReach(0) && this.canReach(1);
        open[a] |= RIGHT; open[a + 1] |= LEFT; open[a + 9] |= RIGHT; open[a + 10] |= LEFT;
        return ok;
    }

    canPlay(m) {
        if (m < H0) {
            const buf = State._buf;
            const n = this.pawnMoves(buf);
            for (let i = 0; i < n; i++) if (buf[i] === m) return true;
            return false;
        }
        if (this.wallsLeft[this.turn & 1] <= 0) return false;
        return m < V0 ? this.canPlaceH(m - H0) : this.canPlaceV(m - V0);
    }

    // ---------- making moves (no legality check; use canPlay first) ----------

    play(m) {
        if (m < H0) this.movePawn(m);
        else if (m < V0) this.placeH(m - H0);
        else this.placeV(m - V0);
    }

    movePawn(cell) {
        const t = this.turn & 1;
        this.pos[t] = cell;
        if (((cell / 9) | 0) === this.goal[t]) this.winner = t;
        this.turn++;
    }

    placeH(s) {
        const r = s >> 3, c = s & 7, open = this.open, a = r * 9 + c;
        open[a] &= ~DOWN; open[a + 1] &= ~DOWN; open[a + 9] &= ~UP; open[a + 10] &= ~UP;
        this.hWall[s] = 1;
        this.hOk[s] = 0; this.vOk[s] = 0;
        if (c > 0) this.hOk[s - 1] = 0;
        if (c < 7) this.hOk[s + 1] = 0;
        // game.js adjustProbableValidNextWallForAfterPlaceHorizontalWall
        const PH = this.probH, PV = this.probV;
        if (r >= 1) PV[(r - 1) * 8 + c] = 1;
        if (r <= 6) PV[(r + 1) * 8 + c] = 1;
        if (c >= 1) {
            PV[r * 8 + c - 1] = 1;
            if (r >= 1) PV[(r - 1) * 8 + c - 1] = 1;
            if (r <= 6) PV[(r + 1) * 8 + c - 1] = 1;
            if (c >= 2) {
                PH[r * 8 + c - 2] = 1; PV[r * 8 + c - 2] = 1;
                if (c >= 3) PH[r * 8 + c - 3] = 1;
            }
        }
        if (c <= 6) {
            PV[r * 8 + c + 1] = 1;
            if (r >= 1) PV[(r - 1) * 8 + c + 1] = 1;
            if (r <= 6) PV[(r + 1) * 8 + c + 1] = 1;
            if (c <= 5) {
                PH[r * 8 + c + 2] = 1; PV[r * 8 + c + 2] = 1;
                if (c <= 4) PH[r * 8 + c + 3] = 1;
            }
        }
        this.wallsLeft[this.turn & 1]--;
        this.numWalls++;
        this.turn++;
    }

    placeV(s) {
        const r = s >> 3, c = s & 7, open = this.open, a = r * 9 + c;
        open[a] &= ~RIGHT; open[a + 1] &= ~LEFT; open[a + 9] &= ~RIGHT; open[a + 10] &= ~LEFT;
        this.vWall[s] = 1;
        this.hOk[s] = 0; this.vOk[s] = 0;
        if (r > 0) this.vOk[s - 8] = 0;
        if (r < 7) this.vOk[s + 8] = 0;
        // game.js adjustProbableValidNextWallForAfterPlaceVerticalWall
        const PH = this.probH, PV = this.probV;
        if (c >= 1) PH[r * 8 + c - 1] = 1;
        if (c <= 6) PH[r * 8 + c + 1] = 1;
        if (r >= 1) {
            PH[(r - 1) * 8 + c] = 1;
            if (c >= 1) PH[(r - 1) * 8 + c - 1] = 1;
            if (c <= 6) PH[(r - 1) * 8 + c + 1] = 1;
            if (r >= 2) {
                PV[(r - 2) * 8 + c] = 1; PH[(r - 2) * 8 + c] = 1;
                if (r >= 3) PV[(r - 3) * 8 + c] = 1;
            }
        }
        if (r <= 6) {
            PH[(r + 1) * 8 + c] = 1;
            if (c >= 1) PH[(r + 1) * 8 + c - 1] = 1;
            if (c <= 6) PH[(r + 1) * 8 + c + 1] = 1;
            if (r <= 5) {
                PV[(r + 2) * 8 + c] = 1; PH[(r + 2) * 8 + c] = 1;
                if (r <= 4) PV[(r + 3) * 8 + c] = 1;
            }
        }
        this.wallsLeft[this.turn & 1]--;
        this.numWalls++;
        this.turn++;
    }

    // ---------- the original's "probable next walls" (game.js probableValidNextWalls) ----------

    // Writes wall move codes (free slots only, NOT path-checked) into out, returns count.
    probableWalls(out) {
        const ph = State._ph, pv = State._pv;
        ph.set(this.probH); pv.set(this.probV);
        if (this.turn >= 6) {
            for (let i = 0; i < 8; i++) { ph[i * 8] = 1; ph[i * 8 + 7] = 1; }
        }
        const t = this.turn & 1;
        if (this.turn >= 3) besidePawn(this.pos[t ^ 1], ph, pv);
        if (this.turn >= 6 || this.numWalls > 0) besidePawn(this.pos[t], ph, pv);
        let n = 0;
        for (let k = 0; k < 64; k++) if (ph[k] && this.hOk[k]) out[n++] = H0 + k;
        for (let k = 0; k < 64; k++) if (pv[k] && this.vOk[k]) out[n++] = V0 + k;
        return n;
    }
}
State._buf = new Int16Array(8);
State._ph = new Uint8Array(64);
State._pv = new Uint8Array(64);

// Port of game.js Game.setWallsBesidePawn.
function besidePawn(cell, H, V) {
    const row = (cell / 9) | 0, col = cell % 9;
    if (row >= 1) {
        if (col >= 1) {
            H[(row - 1) * 8 + col - 1] = 1; V[(row - 1) * 8 + col - 1] = 1;
            if (col >= 2) H[(row - 1) * 8 + col - 2] = 1;
        }
        if (col <= 7) {
            H[(row - 1) * 8 + col] = 1; V[(row - 1) * 8 + col] = 1;
            if (col <= 6) H[(row - 1) * 8 + col + 1] = 1;
        }
        if (row >= 2) {
            if (col >= 1) V[(row - 2) * 8 + col - 1] = 1;
            if (col <= 7) V[(row - 2) * 8 + col] = 1;
        }
    }
    if (row <= 7) {
        if (col >= 1) {
            H[row * 8 + col - 1] = 1; V[row * 8 + col - 1] = 1;
            if (col >= 2) H[row * 8 + col - 2] = 1;
        }
        if (col <= 7) {
            H[row * 8 + col] = 1; V[row * 8 + col] = 1;
            if (col <= 6) H[row * 8 + col + 1] = 1;
        }
        if (row <= 6) {
            if (col >= 1) V[(row + 1) * 8 + col - 1] = 1;
            if (col <= 7) V[(row + 1) * 8 + col] = 1;
        }
    }
}

// Move code <-> game.js move format ([[r,c],null,null] etc).
function toOriginalMove(m) {
    if (m < H0) return [[(m / 9) | 0, m % 9], null, null];
    if (m < V0) { const s = m - H0; return [null, [s >> 3, s & 7], null]; }
    const s = m - V0;
    return [null, null, [s >> 3, s & 7]];
}

function fromOriginalMove(move) {
    if (move[0]) return move[0][0] * 9 + move[0][1];
    if (move[1]) return H0 + move[1][0] * 8 + move[1][1];
    return V0 + move[2][0] * 8 + move[2][1];
}

const api = { State, UP, DOWN, LEFT, RIGHT, H0, V0, NUM_MOVE_CODES, besidePawn, toOriginalMove, fromOriginalMove };
root.QEngine = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
