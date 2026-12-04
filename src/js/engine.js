"use strict";

/*
* engine.js: a fast Quoridor rules engine with exactly the rules of game.js.
*
* Why it exists: the original engine copies 2D arrays of objects and replays every
* move from the root for each rollout. This one keeps the board in bitboards and
* 64-bit (two 32-bit) wall masks, so copying a position is a handful of scalar
* copies plus an 81-byte memcpy, wall updates are table-driven bitwise ops, and
* reachability / shortest-path queries run as 3x27-bit parallel bitboard BFS.
*
* Board: cell = row * 9 + col, rows 0..8, cols 0..8.
*   Bitboard layout: 3 x 27-bit integers (3 rows per word):
*     word 0: cells  0..26 (rows 0..2), bits 0..26
*     word 1: cells 27..53 (rows 3..5), bits 0..26
*     word 2: cells 54..80 (rows 6..8), bits 0..26
* Move codes (one integer per move):
*   0..80     move the pawn to that cell
*   81..144   horizontal wall at slot s = row * 8 + col  (code 81 + s)
*   145..208  vertical wall at slot s                     (code 145 + s)
* A horizontal wall at (r, c) blocks r<->r+1 for columns c and c+1.
* A vertical wall at (r, c) blocks c<->c+1 for rows r and r+1.
* Pawn 0 moves first. The rules match game.js, including the diagonal jump only
* when a wall, barrier or the board edge is behind the other pawn, and the original's
* "a wall must touch two points to be able to block a path" shortcut.
*/
(function (root) {

const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8;
const H0 = 81, V0 = 145, NUM_MOVE_CODES = 209;
const HI5 = ~0x7ffffff; // top 5 bits (27..31) pre-set in `v` so `& ~v` masks to 27 bits for free
const EDGE_H_MASK = 0x81818181 | 0; // cols 0 and 7 for 4 rows packed into 32 bits
const COL0 = 0x01010101 | 0, COL7 = 0x80808080 | 0;
const NCOL0 = ~COL0, NCOL7 = ~COL7;
const NCOL01 = 0xfcfcfcfc | 0, NCOL67 = 0x3f3f3f3f;

const CELL_ROW = new Uint8Array(81);
for (let c = 0; c < 81; c++) CELL_ROW[c] = (c / 9) | 0;

const OPEN0 = new Uint8Array(81);
let U_INIT0 = 0, U_INIT1 = 0, U_INIT2 = 0;
let D_INIT0 = 0, D_INIT1 = 0, D_INIT2 = 0;
let L_INIT0 = 0, L_INIT1 = 0, L_INIT2 = 0;
let R_INIT0 = 0, R_INIT1 = 0, R_INIT2 = 0;

for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
        const cell = r * 9 + c;
        let b = 0;
        if (r > 0) b |= UP;
        if (r < 8) b |= DOWN;
        if (c > 0) b |= LEFT;
        if (c < 8) b |= RIGHT;
        OPEN0[cell] = b;
        if (cell < 27) {
            const bit = 1 << cell;
            if (b & UP) U_INIT0 |= bit;
            if (b & DOWN) D_INIT0 |= bit;
            if (b & LEFT) L_INIT0 |= bit;
            if (b & RIGHT) R_INIT0 |= bit;
        } else if (cell < 54) {
            const bit = 1 << (cell - 27);
            if (b & UP) U_INIT1 |= bit;
            if (b & DOWN) D_INIT1 |= bit;
            if (b & LEFT) L_INIT1 |= bit;
            if (b & RIGHT) R_INIT1 |= bit;
        } else {
            const bit = 1 << (cell - 54);
            if (b & UP) U_INIT2 |= bit;
            if (b & DOWN) D_INIT2 |= bit;
            if (b & LEFT) L_INIT2 |= bit;
            if (b & RIGHT) R_INIT2 |= bit;
        }
    }
}

// Per-cell single-bit tables in the 3x27-bit representation.
const CELL_B0 = new Int32Array(81);
const CELL_B1 = new Int32Array(81);
const CELL_B2 = new Int32Array(81);
for (let c = 0; c < 81; c++) {
    if (c < 27) CELL_B0[c] = 1 << c;
    else if (c < 54) CELL_B1[c] = 1 << (c - 27);
    else CELL_B2[c] = 1 << (c - 54);
}

// Per-row 27-bit masks for the usual full-row goals.
const ROW_M0 = new Int32Array(9);
const ROW_M1 = new Int32Array(9);
const ROW_M2 = new Int32Array(9);
for (let r = 0; r < 9; r++) {
    if (r < 3) ROW_M0[r] = 0x1ff << (r * 9);
    else if (r < 6) ROW_M1[r] = 0x1ff << ((r - 3) * 9);
    else ROW_M2[r] = 0x1ff << ((r - 6) * 9);
}

function rowGoal(row) { return [ROW_M0[row], ROW_M1[row], ROW_M2[row]]; }

function squareMask(squares) {
    const mask = [0, 0, 0];
    for (const [r, c] of squares) {
        const cell = r * 9 + c;
        mask[0] |= CELL_B0[cell]; mask[1] |= CELL_B1[cell]; mask[2] |= CELL_B2[cell];
    }
    return mask;
}

function mapRules(topPawn, barriers, goals, custom) {
    const wins = new Uint8Array(81);
    for (let p = 0; p < 2; p++) for (let w = 0; w < 3; w++) {
        let x = goals[p * 3 + w];
        while (x !== 0) { wins[w * 27 + 31 - Math.clz32(x & -x)] |= 1 << p; x &= x - 1; }
    }
    const rows = topPawn === 0 ? [8, 0] : [0, 8];
    return {topPawn, rows, barriers, goals, wins, custom, hasBarriers: Boolean(barriers[0] | barriers[1] | barriers[2]),
        key: [topPawn, ...barriers, ...goals].join(',')};
}

const NO_BARRIERS = [0, 0, 0];
const BOTTOM_FIRST = mapRules(1, NO_BARRIERS, [...rowGoal(0), ...rowGoal(8)], false);
const TOP_FIRST = mapRules(0, NO_BARRIERS, [...rowGoal(8), ...rowGoal(0)], false);

// Precomputed 64-bit wall masks (Lo = slots 0..31, Hi = slots 32..63).
const BIT_LO = new Int32Array(64);
const BIT_HI = new Int32Array(64);
const NBIT_LO = new Int32Array(64);
const NBIT_HI = new Int32Array(64);

// Wall placement masks: clearing open bits, hOk/vOk bits, and setting probH/probV bits.
const H_CLRD0 = new Int32Array(64), H_CLRD1 = new Int32Array(64), H_CLRD2 = new Int32Array(64);
const H_CLRU0 = new Int32Array(64), H_CLRU1 = new Int32Array(64), H_CLRU2 = new Int32Array(64);
const V_CLRR0 = new Int32Array(64), V_CLRR1 = new Int32Array(64), V_CLRR2 = new Int32Array(64);
const V_CLRL0 = new Int32Array(64), V_CLRL1 = new Int32Array(64), V_CLRL2 = new Int32Array(64);

const H_CLROK_LO = new Int32Array(64), H_CLROK_HI = new Int32Array(64);
const V_CLROK_LO = new Int32Array(64), V_CLROK_HI = new Int32Array(64);
const H_PROBH_LO = new Int32Array(64), H_PROBH_HI = new Int32Array(64);
const H_PROBV_LO = new Int32Array(64), H_PROBV_HI = new Int32Array(64);
const V_PROBH_LO = new Int32Array(64), V_PROBH_HI = new Int32Array(64);
const V_PROBV_LO = new Int32Array(64), V_PROBV_HI = new Int32Array(64);

// Two-point contact masks for hTouchesTwo / vTouchesTwo.
const HL_H_LO = new Int32Array(64), HL_H_HI = new Int32Array(64);
const HL_V_LO = new Int32Array(64), HL_V_HI = new Int32Array(64);
const HR_H_LO = new Int32Array(64), HR_H_HI = new Int32Array(64);
const HR_V_LO = new Int32Array(64), HR_V_HI = new Int32Array(64);
const HM_V_LO = new Int32Array(64), HM_V_HI = new Int32Array(64);
const HL_EDGE = new Uint8Array(64), HR_EDGE = new Uint8Array(64);

const VT_H_LO = new Int32Array(64), VT_H_HI = new Int32Array(64);
const VT_V_LO = new Int32Array(64), VT_V_HI = new Int32Array(64);
const VB_H_LO = new Int32Array(64), VB_H_HI = new Int32Array(64);
const VB_V_LO = new Int32Array(64), VB_V_HI = new Int32Array(64);
const VM_H_LO = new Int32Array(64), VM_H_HI = new Int32Array(64);
const VT_EDGE = new Uint8Array(64), VB_EDGE = new Uint8Array(64);

// Precomputed besidePawn masks per cell (0..80).
const BESIDE_H_LO = new Int32Array(81), BESIDE_H_HI = new Int32Array(81);
const BESIDE_V_LO = new Int32Array(81), BESIDE_V_HI = new Int32Array(81);

// Walls that cut the edge between cell x and x+9 (DOWN) or x and x+1 (RIGHT).
const EDGE_DOWN_H_LO = new Int32Array(81), EDGE_DOWN_H_HI = new Int32Array(81);
const EDGE_RIGHT_V_LO = new Int32Array(81), EDGE_RIGHT_V_HI = new Int32Array(81);

function setMask64(loArr, hiArr, idx, slot) {
    if (slot < 32) loArr[idx] |= (1 << slot);
    else hiArr[idx] |= (1 << (slot - 32));
}

for (let s = 0; s < 64; s++) {
    if (s < 32) { BIT_LO[s] = 1 << s; BIT_HI[s] = 0; }
    else { BIT_LO[s] = 0; BIT_HI[s] = 1 << (s - 32); }
    NBIT_LO[s] = ~BIT_LO[s];
    NBIT_HI[s] = ~BIT_HI[s];
}

for (let s = 0; s < 64; s++) {
    const r = s >> 3, c = s & 7;

    // Bitboard edge clear masks
    const a = r * 9 + c;
    H_CLRD0[s] = ~(CELL_B0[a] | CELL_B0[a + 1]);
    H_CLRD1[s] = ~(CELL_B1[a] | CELL_B1[a + 1]);
    H_CLRD2[s] = ~(CELL_B2[a] | CELL_B2[a + 1]);
    H_CLRU0[s] = ~(CELL_B0[a + 9] | CELL_B0[a + 10]);
    H_CLRU1[s] = ~(CELL_B1[a + 9] | CELL_B1[a + 10]);
    H_CLRU2[s] = ~(CELL_B2[a + 9] | CELL_B2[a + 10]);

    V_CLRR0[s] = ~(CELL_B0[a] | CELL_B0[a + 9]);
    V_CLRR1[s] = ~(CELL_B1[a] | CELL_B1[a + 9]);
    V_CLRR2[s] = ~(CELL_B2[a] | CELL_B2[a + 9]);
    V_CLRL0[s] = ~(CELL_B0[a + 1] | CELL_B0[a + 10]);
    V_CLRL1[s] = ~(CELL_B1[a + 1] | CELL_B1[a + 10]);
    V_CLRL2[s] = ~(CELL_B2[a + 1] | CELL_B2[a + 10]);

    // hOk / vOk clear masks
    let hClrLo = BIT_LO[s], hClrHi = BIT_HI[s];
    if (c > 0) { hClrLo |= BIT_LO[s - 1]; hClrHi |= BIT_HI[s - 1]; }
    if (c < 7) { hClrLo |= BIT_LO[s + 1]; hClrHi |= BIT_HI[s + 1]; }
    H_CLROK_LO[s] = ~hClrLo; H_CLROK_HI[s] = ~hClrHi;

    let vClrLo = BIT_LO[s], vClrHi = BIT_HI[s];
    if (r > 0) { vClrLo |= BIT_LO[s - 8]; vClrHi |= BIT_HI[s - 8]; }
    if (r < 7) { vClrLo |= BIT_LO[s + 8]; vClrHi |= BIT_HI[s + 8]; }
    V_CLROK_LO[s] = ~vClrLo; V_CLROK_HI[s] = ~vClrHi;

    // placeH probH / probV masks (exact match to game.js adjustProbableValidNextWallForAfterPlaceHorizontalWall)
    if (r >= 1) setMask64(H_PROBV_LO, H_PROBV_HI, s, (r - 1) * 8 + c);
    if (r <= 6) setMask64(H_PROBV_LO, H_PROBV_HI, s, (r + 1) * 8 + c);
    if (c >= 1) {
        setMask64(H_PROBV_LO, H_PROBV_HI, s, r * 8 + c - 1);
        if (r >= 1) setMask64(H_PROBV_LO, H_PROBV_HI, s, (r - 1) * 8 + c - 1);
        if (r <= 6) setMask64(H_PROBV_LO, H_PROBV_HI, s, (r + 1) * 8 + c - 1);
        if (c >= 2) {
            setMask64(H_PROBH_LO, H_PROBH_HI, s, r * 8 + c - 2);
            setMask64(H_PROBV_LO, H_PROBV_HI, s, r * 8 + c - 2);
            if (c >= 3) setMask64(H_PROBH_LO, H_PROBH_HI, s, r * 8 + c - 3);
        }
    }
    if (c <= 6) {
        setMask64(H_PROBV_LO, H_PROBV_HI, s, r * 8 + c + 1);
        if (r >= 1) setMask64(H_PROBV_LO, H_PROBV_HI, s, (r - 1) * 8 + c + 1);
        if (r <= 6) setMask64(H_PROBV_LO, H_PROBV_HI, s, (r + 1) * 8 + c + 1);
        if (c <= 5) {
            setMask64(H_PROBH_LO, H_PROBH_HI, s, r * 8 + c + 2);
            setMask64(H_PROBV_LO, H_PROBV_HI, s, r * 8 + c + 2);
            if (c <= 4) setMask64(H_PROBH_LO, H_PROBH_HI, s, r * 8 + c + 3);
        }
    }

    // placeV probH / probV masks (exact match to game.js adjustProbableValidNextWallForAfterPlaceVerticalWall)
    if (c >= 1) setMask64(V_PROBH_LO, V_PROBH_HI, s, r * 8 + c - 1);
    if (c <= 6) setMask64(V_PROBH_LO, V_PROBH_HI, s, r * 8 + c + 1);
    if (r >= 1) {
        setMask64(V_PROBH_LO, V_PROBH_HI, s, (r - 1) * 8 + c);
        if (c >= 1) setMask64(V_PROBH_LO, V_PROBH_HI, s, (r - 1) * 8 + c - 1);
        if (c <= 6) setMask64(V_PROBH_LO, V_PROBH_HI, s, (r - 1) * 8 + c + 1);
        if (r >= 2) {
            setMask64(V_PROBV_LO, V_PROBV_HI, s, (r - 2) * 8 + c);
            setMask64(V_PROBH_LO, V_PROBH_HI, s, (r - 2) * 8 + c);
            if (r >= 3) setMask64(V_PROBV_LO, V_PROBV_HI, s, (r - 3) * 8 + c);
        }
    }
    if (r <= 6) {
        setMask64(V_PROBH_LO, V_PROBH_HI, s, (r + 1) * 8 + c);
        if (c >= 1) setMask64(V_PROBH_LO, V_PROBH_HI, s, (r + 1) * 8 + c - 1);
        if (c <= 6) setMask64(V_PROBH_LO, V_PROBH_HI, s, (r + 1) * 8 + c + 1);
        if (r <= 5) {
            setMask64(V_PROBV_LO, V_PROBV_HI, s, (r + 2) * 8 + c);
            setMask64(V_PROBH_LO, V_PROBH_HI, s, (r + 2) * 8 + c);
            if (r <= 4) setMask64(V_PROBV_LO, V_PROBV_HI, s, (r + 3) * 8 + c);
        }
    }

    // hTouchesTwo masks
    if (c === 0) HL_EDGE[s] = 1;
    else {
        setMask64(HL_V_LO, HL_V_HI, s, r * 8 + c - 1);
        if (r >= 1) setMask64(HL_V_LO, HL_V_HI, s, (r - 1) * 8 + c - 1);
        if (r <= 6) setMask64(HL_V_LO, HL_V_HI, s, (r + 1) * 8 + c - 1);
        if (c >= 2) setMask64(HL_H_LO, HL_H_HI, s, r * 8 + c - 2);
    }
    if (c === 7) HR_EDGE[s] = 1;
    else {
        setMask64(HR_V_LO, HR_V_HI, s, r * 8 + c + 1);
        if (r >= 1) setMask64(HR_V_LO, HR_V_HI, s, (r - 1) * 8 + c + 1);
        if (r <= 6) setMask64(HR_V_LO, HR_V_HI, s, (r + 1) * 8 + c + 1);
        if (c <= 5) setMask64(HR_H_LO, HR_H_HI, s, r * 8 + c + 2);
    }
    if (r >= 1) setMask64(HM_V_LO, HM_V_HI, s, (r - 1) * 8 + c);
    if (r <= 6) setMask64(HM_V_LO, HM_V_HI, s, (r + 1) * 8 + c);

    // vTouchesTwo masks
    if (r === 0) VT_EDGE[s] = 1;
    else {
        setMask64(VT_H_LO, VT_H_HI, s, (r - 1) * 8 + c);
        if (c >= 1) setMask64(VT_H_LO, VT_H_HI, s, (r - 1) * 8 + c - 1);
        if (c <= 6) setMask64(VT_H_LO, VT_H_HI, s, (r - 1) * 8 + c + 1);
        if (r >= 2) setMask64(VT_V_LO, VT_V_HI, s, (r - 2) * 8 + c);
    }
    if (r === 7) VB_EDGE[s] = 1;
    else {
        setMask64(VB_H_LO, VB_H_HI, s, (r + 1) * 8 + c);
        if (c >= 1) setMask64(VB_H_LO, VB_H_HI, s, (r + 1) * 8 + c - 1);
        if (c <= 6) setMask64(VB_H_LO, VB_H_HI, s, (r + 1) * 8 + c + 1);
        if (r <= 5) setMask64(VB_V_LO, VB_V_HI, s, (r + 2) * 8 + c);
    }
    if (c >= 1) setMask64(VM_H_LO, VM_H_HI, s, r * 8 + c - 1);
    if (c <= 6) setMask64(VM_H_LO, VM_H_HI, s, r * 8 + c + 1);
}

for (let cell = 0; cell < 81; cell++) {
    const row = (cell / 9) | 0, col = cell % 9;
    // besidePawn masks
    if (row >= 1) {
        if (col >= 1) {
            setMask64(BESIDE_H_LO, BESIDE_H_HI, cell, (row - 1) * 8 + col - 1);
            setMask64(BESIDE_V_LO, BESIDE_V_HI, cell, (row - 1) * 8 + col - 1);
            if (col >= 2) setMask64(BESIDE_H_LO, BESIDE_H_HI, cell, (row - 1) * 8 + col - 2);
        }
        if (col <= 7) {
            setMask64(BESIDE_H_LO, BESIDE_H_HI, cell, (row - 1) * 8 + col);
            setMask64(BESIDE_V_LO, BESIDE_V_HI, cell, (row - 1) * 8 + col);
            if (col <= 6) setMask64(BESIDE_H_LO, BESIDE_H_HI, cell, (row - 1) * 8 + col + 1);
        }
        if (row >= 2) {
            if (col >= 1) setMask64(BESIDE_V_LO, BESIDE_V_HI, cell, (row - 2) * 8 + col - 1);
            if (col <= 7) setMask64(BESIDE_V_LO, BESIDE_V_HI, cell, (row - 2) * 8 + col);
        }
    }
    if (row <= 7) {
        if (col >= 1) {
            setMask64(BESIDE_H_LO, BESIDE_H_HI, cell, row * 8 + col - 1);
            setMask64(BESIDE_V_LO, BESIDE_V_HI, cell, row * 8 + col - 1);
            if (col >= 2) setMask64(BESIDE_H_LO, BESIDE_H_HI, cell, row * 8 + col - 2);
        }
        if (col <= 7) {
            setMask64(BESIDE_H_LO, BESIDE_H_HI, cell, row * 8 + col);
            setMask64(BESIDE_V_LO, BESIDE_V_HI, cell, row * 8 + col);
            if (col <= 6) setMask64(BESIDE_H_LO, BESIDE_H_HI, cell, row * 8 + col + 1);
        }
        if (row <= 6) {
            if (col >= 1) setMask64(BESIDE_V_LO, BESIDE_V_HI, cell, (row + 1) * 8 + col - 1);
            if (col <= 7) setMask64(BESIDE_V_LO, BESIDE_V_HI, cell, (row + 1) * 8 + col);
        }
    }
    // Edge-to-cutting-walls masks
    if (row < 8) {
        if (col < 8) setMask64(EDGE_DOWN_H_LO, EDGE_DOWN_H_HI, cell, row * 8 + col);
        if (col > 0) setMask64(EDGE_DOWN_H_LO, EDGE_DOWN_H_HI, cell, row * 8 + col - 1);
    }
    if (col < 8) {
        if (row < 8) setMask64(EDGE_RIGHT_V_LO, EDGE_RIGHT_V_HI, cell, row * 8 + col);
        if (row > 0) setMask64(EDGE_RIGHT_V_LO, EDGE_RIGHT_V_HI, cell, (row - 1) * 8 + col);
    }
}

function unpackMask64(lo, hi) {
    const out = new Uint8Array(64);
    let x = lo;
    while (x !== 0) { const b = 31 - Math.clz32(x & -x); out[b] = 1; x &= x - 1; }
    x = hi;
    while (x !== 0) { const b = 31 - Math.clz32(x & -x); out[32 + b] = 1; x &= x - 1; }
    return out;
}

function popcnt32(x) {
    x = (x - ((x >>> 1) & 0x55555555)) | 0;
    x = ((x & 0x33333333) + ((x >>> 2) & 0x33333333)) | 0;
    return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

// Scratch buffers shared by every State. Each worker thread has its own copy.
const stack = new Int16Array(96);
const parentCell = new Int8Array(81);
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
        this.rules = BOTTOM_FIRST;          // shared by positions on the same map
        this.wallsLeft = new Int8Array(2);
        this.open = new Uint8Array(81);     // UP/DOWN/LEFT/RIGHT bits per cell
        // 3x27-bit directional edge bitboards mirroring `open`.
        this.u0 = 0; this.u1 = 0; this.u2 = 0;
        this.d0 = 0; this.d1 = 0; this.d2 = 0;
        this.l0 = 0; this.l1 = 0; this.l2 = 0;
        this.r0 = 0; this.r1 = 0; this.r2 = 0;
        // 64-bit wall bitmasks (Lo = slots 0..31, Hi = slots 32..63).
        this.hWallLo = 0; this.hWallHi = 0;
        this.vWallLo = 0; this.vWallHi = 0;
        this.hOkLo = 0;   this.hOkHi = 0;
        this.vOkLo = 0;   this.vOkHi = 0;
        this.probHLo = 0; this.probHHi = 0;
        this.probVLo = 0; this.probVHi = 0;
        this.turn = 0;
        this.winner = -1;
        this.numWalls = 0;                  // walls on the board
    }

    // Compatibility getters for tests and external callers expecting 64-byte Uint8Arrays.
    get hWall() { return unpackMask64(this.hWallLo, this.hWallHi); }
    get vWall() { return unpackMask64(this.vWallLo, this.vWallHi); }
    get hOk()   { return unpackMask64(this.hOkLo, this.hOkHi); }
    get vOk()   { return unpackMask64(this.vOkLo, this.vOkHi); }
    get probH() { return unpackMask64(this.probHLo, this.probHHi); }
    get probV() { return unpackMask64(this.probVLo, this.probVHi); }
    get goal() { return this.rules.rows; }  // default row for each side

    // Same start as new Game(true): pawn 0 at (8,4) going to row 0.
    static initial() {
        const s = new State();
        s.pos[0] = 8 * 9 + 4;
        s.pos[1] = 0 * 9 + 4;
        s.wallsLeft[0] = 10; s.wallsLeft[1] = 10;
        s.open.set(OPEN0);
        s.u0 = U_INIT0; s.u1 = U_INIT1; s.u2 = U_INIT2;
        s.d0 = D_INIT0; s.d1 = D_INIT1; s.d2 = D_INIT2;
        s.l0 = L_INIT0; s.l1 = L_INIT1; s.l2 = L_INIT2;
        s.r0 = R_INIT0; s.r1 = R_INIT1; s.r2 = R_INIT2;
        s.hOkLo = -1; s.hOkHi = -1;
        s.vOkLo = -1; s.vOkHi = -1;
        return s;
    }

    copyFrom(o) {
        this.pos[0] = o.pos[0]; this.pos[1] = o.pos[1];
        this.rules = o.rules;
        this.wallsLeft[0] = o.wallsLeft[0]; this.wallsLeft[1] = o.wallsLeft[1];
        this.open.set(o.open);
        this.u0 = o.u0; this.u1 = o.u1; this.u2 = o.u2;
        this.d0 = o.d0; this.d1 = o.d1; this.d2 = o.d2;
        this.l0 = o.l0; this.l1 = o.l1; this.l2 = o.l2;
        this.r0 = o.r0; this.r1 = o.r1; this.r2 = o.r2;
        this.hWallLo = o.hWallLo; this.hWallHi = o.hWallHi;
        this.vWallLo = o.vWallLo; this.vWallHi = o.vWallHi;
        this.hOkLo = o.hOkLo; this.hOkHi = o.hOkHi;
        this.vOkLo = o.vOkLo; this.vOkHi = o.vOkHi;
        this.probHLo = o.probHLo; this.probHHi = o.probHHi;
        this.probVLo = o.probVLo; this.probVHi = o.probVHi;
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
            s.wallsLeft[i] = p.numberOfLeftWalls;
        }
        // The referee already closed the edges into barriers, including jump landings.
        const pawns = game.board.pawns;
        const topPawn = pawns[0].isHumanSide ? 1 : 0;
        if (game.barriers?.length || pawns[0].goals || pawns[1].goals) {
            const goals = pawns.map(p => p.goals ? squareMask(p.goals) : rowGoal(p.goalRow));
            s.rules = mapRules(topPawn, squareMask(game.barriers || []), goals.flat(), true);
        } else if (topPawn === 0) {
            s.rules = TOP_FIRST;
        }
        let u0 = 0, u1 = 0, u2 = 0, d0 = 0, d1 = 0, d2 = 0;
        let l0 = 0, l1 = 0, l2 = 0, r0 = 0, r1 = 0, r2 = 0;
        for (let r = 0; r < 9; r++) {
            for (let c = 0; c < 9; c++) {
                const cell = r * 9 + c;
                let b = 0;
                if (r > 0 && game.openWays.upDown[r - 1][c]) b |= UP;
                if (r < 8 && game.openWays.upDown[r][c]) b |= DOWN;
                if (c > 0 && game.openWays.leftRight[r][c - 1]) b |= LEFT;
                if (c < 8 && game.openWays.leftRight[r][c]) b |= RIGHT;
                s.open[cell] = b;
                if (cell < 27) {
                    const bit = 1 << cell;
                    if (b & UP) u0 |= bit;
                    if (b & DOWN) d0 |= bit;
                    if (b & LEFT) l0 |= bit;
                    if (b & RIGHT) r0 |= bit;
                } else if (cell < 54) {
                    const bit = 1 << (cell - 27);
                    if (b & UP) u1 |= bit;
                    if (b & DOWN) d1 |= bit;
                    if (b & LEFT) l1 |= bit;
                    if (b & RIGHT) r1 |= bit;
                } else {
                    const bit = 1 << (cell - 54);
                    if (b & UP) u2 |= bit;
                    if (b & DOWN) d2 |= bit;
                    if (b & LEFT) l2 |= bit;
                    if (b & RIGHT) r2 |= bit;
                }
            }
        }
        s.u0 = u0; s.u1 = u1; s.u2 = u2;
        s.d0 = d0; s.d1 = d1; s.d2 = d2;
        s.l0 = l0; s.l1 = l1; s.l2 = l2;
        s.r0 = r0; s.r1 = r1; s.r2 = r2;
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const k = r * 8 + c;
                const lo = BIT_LO[k], hi = BIT_HI[k];
                if (game.board.walls.horizontal[r][c]) { s.hWallLo |= lo; s.hWallHi |= hi; s.numWalls++; }
                if (game.board.walls.vertical[r][c]) { s.vWallLo |= lo; s.vWallHi |= hi; s.numWalls++; }
                // These slots already exclude fences touching barriers, as well as overlaps and crosses.
                if (game.validNextWalls.horizontal[r][c]) { s.hOkLo |= lo; s.hOkHi |= hi; }
                if (game.validNextWalls.vertical[r][c]) { s.vOkLo |= lo; s.vOkHi |= hi; }
                if (game._probableNextWalls.horizontal[r][c]) { s.probHLo |= lo; s.probHHi |= hi; }
                if (game._probableNextWalls.vertical[r][c]) { s.probVLo |= lo; s.probVHi |= hi; }
            }
        }
        s.turn = game._turn;
        s.winner = game.winner === null ? -1 : game.winner.index;
        return s;
    }

    get toMove() { return this.turn & 1; }

    isGoal(p, cell) {
        return (this.rules.wins[cell] & (1 << p)) !== 0;
    }

    isBarrier(cell) {
        const b = this.rules.barriers;
        return ((CELL_B0[cell] & b[0]) | (CELL_B1[cell] & b[1]) | (CELL_B2[cell] & b[2])) !== 0;
    }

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

    // ---------- paths (3x27-bit parallel bitboard BFS) ----------

    // Does pawn p have a path to any of its goals? (Pawns are ignored, as in game.js.)
    canReach(p) {
        const g = p * 3, masks = this.rules.goals;
        const gm0 = masks[g], gm1 = masks[g + 1], gm2 = masks[g + 2];
        const start = this.pos[p];
        let f0 = CELL_B0[start], f1 = CELL_B1[start], f2 = CELL_B2[start];
        if ((f0 & gm0) | (f1 & gm1) | (f2 & gm2)) return true;
        let v0 = f0 | HI5, v1 = f1 | HI5, v2 = f2 | HI5;
        const u0 = this.u0, u1 = this.u1, u2 = this.u2;
        const d0 = this.d0, d1 = this.d1, d2 = this.d2;
        const l0 = this.l0, l1 = this.l1, l2 = this.l2;
        const r0 = this.r0, r1 = this.r1, r2 = this.r2;
        while (true) {
            const fd0 = f0 & d0, fd1 = f1 & d1, fu1 = f1 & u1, fu2 = f2 & u2;
            const n0 = (((f0 & r0) << 1) | ((f0 & l0) >>> 1) | (fd0 << 9) | ((f0 & u0) >>> 9) | (fu1 << 18)) & ~v0;
            const n1 = (((f1 & r1) << 1) | ((f1 & l1) >>> 1) | (fd1 << 9) | (fd0 >>> 18) | (fu1 >>> 9) | (fu2 << 18)) & ~v1;
            const n2 = (((f2 & r2) << 1) | ((f2 & l2) >>> 1) | ((f2 & d2) << 9) | (fd1 >>> 18) | (fu2 >>> 9)) & ~v2;
            if ((n0 & gm0) | (n1 & gm1) | (n2 & gm2)) return true;
            if ((n0 | n1 | n2) === 0) return false;
            v0 |= n0; v1 |= n1; v2 |= n2;
            f0 = n0; f1 = n1; f2 = n2;
        }
    }

    // Shortest distance from pawn p to a goal (99 if cut off). Pawns ignored.
    dist(p) {
        const start = this.pos[p];
        if (this.numWalls === 0 && !this.rules.custom) {
            const g = this.rules.rows[p], r = CELL_ROW[start];
            return r >= g ? r - g : g - r;
        }
        const g = p * 3, masks = this.rules.goals;
        const gm0 = masks[g], gm1 = masks[g + 1], gm2 = masks[g + 2];
        let f0 = CELL_B0[start], f1 = CELL_B1[start], f2 = CELL_B2[start];
        if ((f0 & gm0) | (f1 & gm1) | (f2 & gm2)) return 0;
        let v0 = f0 | HI5, v1 = f1 | HI5, v2 = f2 | HI5;
        const u0 = this.u0, u1 = this.u1, u2 = this.u2;
        const d0 = this.d0, d1 = this.d1, d2 = this.d2;
        const l0 = this.l0, l1 = this.l1, l2 = this.l2;
        const r0 = this.r0, r1 = this.r1, r2 = this.r2;
        let dist = 0;
        while (true) {
            dist++;
            const fd0 = f0 & d0, fd1 = f1 & d1, fu1 = f1 & u1, fu2 = f2 & u2;
            const n0 = (((f0 & r0) << 1) | ((f0 & l0) >>> 1) | (fd0 << 9) | ((f0 & u0) >>> 9) | (fu1 << 18)) & ~v0;
            const n1 = (((f1 & r1) << 1) | ((f1 & l1) >>> 1) | (fd1 << 9) | (fd0 >>> 18) | (fu1 >>> 9) | (fu2 << 18)) & ~v1;
            const n2 = (((f2 & r2) << 1) | ((f2 & l2) >>> 1) | ((f2 & d2) << 9) | (fd1 >>> 18) | (fu2 >>> 9)) & ~v2;
            if ((n0 & gm0) | (n1 & gm1) | (n2 & gm2)) return dist;
            if ((n0 | n1 | n2) === 0) return 99;
            v0 |= n0; v1 |= n1; v2 |= n2;
            f0 = n0; f1 = n1; f2 = n2;
        }
    }

    // Distance to the nearest goal of pawn p from every cell, written into out (Int8Array(81)); 99 = cut off.
    distMap(p, out) {
        return this.distMapAt(p, out, 0);
    }

    // Same as distMap, writing into out[offset .. offset + 80] (for flat cache buffers).
    distMapAt(p, out, offset) {
        out.fill(99, offset, offset + 81);
        const g = p * 3, masks = this.rules.goals;
        let f0 = masks[g], f1 = masks[g + 1], f2 = masks[g + 2];
        if (this.rules.custom) {
            for (let w = 0; w < 3; w++) {
                let x = masks[g + w];
                while (x !== 0) { out[offset + w * 27 + 31 - Math.clz32(x & -x)] = 0; x &= x - 1; }
            }
        } else {
            const gStart = offset + this.rules.rows[p] * 9;
            out.fill(0, gStart, gStart + 9);
        }
        let v0 = f0 | HI5, v1 = f1 | HI5, v2 = f2 | HI5;
        const u0 = this.u0, u1 = this.u1, u2 = this.u2;
        const d0 = this.d0, d1 = this.d1, d2 = this.d2;
        const l0 = this.l0, l1 = this.l1, l2 = this.l2;
        const r0 = this.r0, r1 = this.r1, r2 = this.r2;
        const off1 = offset + 27, off2 = offset + 54;
        let dist = 0;
        while (true) {
            dist++;
            const fd0 = f0 & d0, fd1 = f1 & d1, fu1 = f1 & u1, fu2 = f2 & u2;
            const n0 = (((f0 & r0) << 1) | ((f0 & l0) >>> 1) | (fd0 << 9) | ((f0 & u0) >>> 9) | (fu1 << 18)) & ~v0;
            const n1 = (((f1 & r1) << 1) | ((f1 & l1) >>> 1) | (fd1 << 9) | (fd0 >>> 18) | (fu1 >>> 9) | (fu2 << 18)) & ~v1;
            const n2 = (((f2 & r2) << 1) | ((f2 & l2) >>> 1) | ((f2 & d2) << 9) | (fd1 >>> 18) | (fu2 >>> 9)) & ~v2;
            if ((n0 | n1 | n2) === 0) break;
            v0 |= n0; v1 |= n1; v2 |= n2;
            let x = n0;
            while (x !== 0) { const b = 31 - Math.clz32(x & -x); out[offset + b] = dist; x &= x - 1; }
            x = n1;
            while (x !== 0) { const b = 31 - Math.clz32(x & -x); out[off1 + b] = dist; x &= x - 1; }
            x = n2;
            while (x !== 0) { const b = 31 - Math.clz32(x & -x); out[off2 + b] = dist; x &= x - 1; }
            f0 = n0; f1 = n1; f2 = n2;
        }
        return out;
    }

    // Targeted bitboard BFS from pawn p's goals to compute distances ONLY for the n cells in `cells`.
    // mode:
    //   0 = exact distances for all n cells (for backward pickPawn)
    //   1 = stop at first layer hitting any cell (for expand / firstMove; no prefix ties matter)
    //   2 = prefix-preserving toward=true pickPawn: stops immediately at first hit layer whenever
    //       the earliest hit index <= 1 (since index 0 alone cannot tie with itself); otherwise
    //       restricts the remaining BFS to only cells 0..firstIdx-1 so RNG tie calls match exactly.
    cellDists(p, cells, n, outDist, mode) {
        if (this.numWalls === 0 && !this.rules.custom) {
            const g = this.rules.rows[p];
            let minD = 99;
            for (let i = 0; i < n; i++) {
                const r = CELL_ROW[cells[i]];
                const d = r >= g ? r - g : g - r;
                outDist[i] = d;
                if (d < minD) minD = d;
            }
            return minD;
        }
        let t0 = 0, t1 = 0, t2 = 0;
        for (let i = 0; i < n; i++) {
            const c = cells[i];
            outDist[i] = 99;
            if (c < 27) t0 |= 1 << c;
            else if (c < 54) t1 |= 1 << (c - 27);
            else t2 |= 1 << (c - 54);
        }
        const g = p * 3, masks = this.rules.goals;
        let f0 = masks[g], f1 = masks[g + 1], f2 = masks[g + 2];
        let h0 = f0 & t0, h1 = f1 & t1, h2 = f2 & t2;
        let limit = n;
        let firstHitFound = false;
        if (h0 | h1 | h2) {
            let firstIdx = n;
            for (let i = 0; i < n; i++) {
                const c = cells[i];
                const hit = c < 27 ? (h0 & (1 << c)) : c < 54 ? (h1 & (1 << (c - 27))) : (h2 & (1 << (c - 54)));
                if (hit) { outDist[i] = 0; if (i < firstIdx) firstIdx = i; }
            }
            if (mode === 1) return 0;
            if (mode === 2) {
                if (firstIdx <= 1) return 0;
                firstHitFound = true;
                limit = firstIdx;
                t0 = 0; t1 = 0; t2 = 0;
                for (let i = 0; i < firstIdx; i++) {
                    const c = cells[i];
                    if (c < 27) t0 |= 1 << c;
                    else if (c < 54) t1 |= 1 << (c - 27);
                    else t2 |= 1 << (c - 54);
                }
            } else {
                t0 &= ~h0; t1 &= ~h1; t2 &= ~h2;
                if ((t0 | t1 | t2) === 0) return 0;
            }
        }
        let v0 = f0 | HI5, v1 = f1 | HI5, v2 = f2 | HI5;
        const u0 = this.u0, u1 = this.u1, u2 = this.u2;
        const d0 = this.d0, d1 = this.d1, d2 = this.d2;
        const l0 = this.l0, l1 = this.l1, l2 = this.l2;
        const r0 = this.r0, r1 = this.r1, r2 = this.r2;
        let dist = 0;
        while (true) {
            dist++;
            const fd0 = f0 & d0, fd1 = f1 & d1, fu1 = f1 & u1, fu2 = f2 & u2;
            const n0 = (((f0 & r0) << 1) | ((f0 & l0) >>> 1) | (fd0 << 9) | ((f0 & u0) >>> 9) | (fu1 << 18)) & ~v0;
            const n1 = (((f1 & r1) << 1) | ((f1 & l1) >>> 1) | (fd1 << 9) | (fd0 >>> 18) | (fu1 >>> 9) | (fu2 << 18)) & ~v1;
            const n2 = (((f2 & r2) << 1) | ((f2 & l2) >>> 1) | ((f2 & d2) << 9) | (fd1 >>> 18) | (fu2 >>> 9)) & ~v2;
            h0 = n0 & t0; h1 = n1 & t1; h2 = n2 & t2;
            if (h0 | h1 | h2) {
                let firstIdx = limit;
                for (let i = 0; i < limit; i++) {
                    const c = cells[i];
                    const hit = c < 27 ? (h0 & (1 << c)) : c < 54 ? (h1 & (1 << (c - 27))) : (h2 & (1 << (c - 54)));
                    if (hit) { outDist[i] = dist; if (i < firstIdx) firstIdx = i; }
                }
                if (mode === 1) return dist;
                if (mode === 2 && !firstHitFound) {
                    if (firstIdx <= 1) return dist;
                    firstHitFound = true;
                    limit = firstIdx;
                    t0 = 0; t1 = 0; t2 = 0;
                    for (let i = 0; i < firstIdx; i++) {
                        const c = cells[i];
                        if (c < 27) t0 |= 1 << c;
                        else if (c < 54) t1 |= 1 << (c - 27);
                        else t2 |= 1 << (c - 54);
                    }
                } else {
                    t0 &= ~h0; t1 &= ~h1; t2 &= ~h2;
                    if ((t0 | t1 | t2) === 0) return dist;
                }
            }
            if ((n0 | n1 | n2) === 0) return dist;
            v0 |= n0; v1 |= n1; v2 |= n2;
            f0 = n0; f1 = n1; f2 = n2;
        }
    }

    // Finds one valid path for pawn p to a goal and writes 64-bit masks of walls
    // that cut any edge of that path into out4: [cutHLo, cutHHi, cutVLo, cutVHi].
    // Any wall outside this mask cannot disconnect pawn p.
    pathCutMasks(p, out4) {
        const start = this.pos[p], wins = this.rules.wins, pawnBit = 1 << p;
        if (wins[start] & pawnBit) {
            out4[0] = 0; out4[1] = 0; out4[2] = 0; out4[3] = 0;
            return;
        }
        const st = nextStamp(), open = this.open;
        let sp = 0;
        stack[sp++] = start;
        seen[start] = st;
        parentCell[start] = -1;
        const towardDown = p === this.rules.topPawn;
        let goalCell = -1;
        while (sp > 0) {
            const c = stack[--sp];
            if (wins[c] & pawnBit) { goalCell = c; break; }
            const o = open[c];
            if (o & LEFT) { const d = c - 1; if (seen[d] !== st) { seen[d] = st; parentCell[d] = c; stack[sp++] = d; } }
            if (o & RIGHT) { const d = c + 1; if (seen[d] !== st) { seen[d] = st; parentCell[d] = c; stack[sp++] = d; } }
            if (towardDown) {
                if (o & UP) { const d = c - 9; if (seen[d] !== st) { seen[d] = st; parentCell[d] = c; stack[sp++] = d; } }
                if (o & DOWN) { const d = c + 9; if (seen[d] !== st) { seen[d] = st; parentCell[d] = c; stack[sp++] = d; } }
            } else {
                if (o & DOWN) { const d = c + 9; if (seen[d] !== st) { seen[d] = st; parentCell[d] = c; stack[sp++] = d; } }
                if (o & UP) { const d = c - 9; if (seen[d] !== st) { seen[d] = st; parentCell[d] = c; stack[sp++] = d; } }
            }
        }
        let chLo = 0, chHi = 0, cvLo = 0, cvHi = 0;
        let cur = goalCell;
        while (cur !== -1 && cur !== start) {
            const prev = parentCell[cur];
            const diff = cur - prev;
            if (diff === 9) { chLo |= EDGE_DOWN_H_LO[prev]; chHi |= EDGE_DOWN_H_HI[prev]; }
            else if (diff === -9) { chLo |= EDGE_DOWN_H_LO[cur]; chHi |= EDGE_DOWN_H_HI[cur]; }
            else if (diff === 1) { cvLo |= EDGE_RIGHT_V_LO[prev]; cvHi |= EDGE_RIGHT_V_HI[prev]; }
            else { cvLo |= EDGE_RIGHT_V_LO[cur]; cvHi |= EDGE_RIGHT_V_HI[cur]; }
            cur = prev;
        }
        out4[0] = chLo; out4[1] = chHi; out4[2] = cvLo; out4[3] = cvHi;
    }

    // ---------- walls ----------

    // Port of game.js testIfConnectedOnTwoPointsForHorizontalWall.
    hTouchesTwoSlot(s) {
        if (this.rules.hasBarriers) return true;
        const hl = this.hWallLo, hh = this.hWallHi, vl = this.vWallLo, vh = this.vWallHi;
        const left = HL_EDGE[s] !== 0 || ((hl & HL_H_LO[s]) | (hh & HL_H_HI[s]) | (vl & HL_V_LO[s]) | (vh & HL_V_HI[s])) !== 0;
        const right = HR_EDGE[s] !== 0 || ((hl & HR_H_LO[s]) | (hh & HR_H_HI[s]) | (vl & HR_V_LO[s]) | (vh & HR_V_HI[s])) !== 0;
        if (left && right) return true;
        if (!left && !right) return false;
        return ((vl & HM_V_LO[s]) | (vh & HM_V_HI[s])) !== 0;
    }

    // Port of game.js testIfConnectedOnTwoPointsForVerticalWall.
    vTouchesTwoSlot(s) {
        if (this.rules.hasBarriers) return true;
        const hl = this.hWallLo, hh = this.hWallHi, vl = this.vWallLo, vh = this.vWallHi;
        const top = VT_EDGE[s] !== 0 || ((hl & VT_H_LO[s]) | (hh & VT_H_HI[s]) | (vl & VT_V_LO[s]) | (vh & VT_V_HI[s])) !== 0;
        const bottom = VB_EDGE[s] !== 0 || ((hl & VB_H_LO[s]) | (hh & VB_H_HI[s]) | (vl & VB_V_LO[s]) | (vh & VB_V_HI[s])) !== 0;
        if (top && bottom) return true;
        if (!top && !bottom) return false;
        return ((hl & VM_H_LO[s]) | (hh & VM_H_HI[s])) !== 0;
    }

    hTouchesTwo(r, c) { return this.hTouchesTwoSlot(r * 8 + c); }
    vTouchesTwo(r, c) { return this.vTouchesTwoSlot(r * 8 + c); }

    // Computes 64-bit masks [hTwoLo, hTwoHi, vTwoLo, vTwoHi] of ALL wall slots touching >= 2 points
    // simultaneously using parallel bitwise shifts over the 8x8 wall grids.
    touchesTwoMasks(out4) {
        // Barriers can close a path without the fence touching two fences or edges.
        if (this.rules.hasBarriers) { out4.fill(-1); return; }
        if (this.numWalls === 0) {
            out4[0] = 0; out4[1] = 0; out4[2] = 0; out4[3] = 0;
            return;
        }
        const hLo = this.hWallLo, hHi = this.hWallHi;
        const vLo = this.vWallLo, vHi = this.vWallHi;

        // Horizontal walls: left (c=0, V[r-1..r+1, c-1], H[r, c-2]), right (c=7, V[r-1..r+1, c+1], H[r, c+2]), mid (V[r-1,c] | V[r+1,c]).
        const vUpLo = (vLo >>> 8) | ((vHi & 0xff) << 24);
        const vUpHi = vHi >>> 8;
        const vDnLo = vLo << 8;
        const vDnHi = (vHi << 8) | (vLo >>> 24);
        const midHLo = vUpLo | vDnLo, midHHi = vUpHi | vDnHi;
        const v3Lo = vLo | midHLo, v3Hi = vHi | midHHi;
        const leftLo = COL0 | ((v3Lo & NCOL7) << 1) | ((hLo & NCOL67) << 2);
        const leftHi = COL0 | ((v3Hi & NCOL7) << 1) | ((hHi & NCOL67) << 2);
        const rightLo = COL7 | ((v3Lo & NCOL0) >>> 1) | ((hLo & NCOL01) >>> 2);
        const rightHi = COL7 | ((v3Hi & NCOL0) >>> 1) | ((hHi & NCOL01) >>> 2);
        out4[0] = (leftLo & rightLo) | (midHLo & (leftLo | rightLo));
        out4[1] = (leftHi & rightHi) | (midHHi & (leftHi | rightHi));

        // Vertical walls: top (r=0, H[r-1, c-1..c+1], V[r-2, c]), bot (r=7, H[r+1, c-1..c+1], V[r+2, c]), mid (H[r,c-1] | H[r,c+1]).
        const midVLo = ((hLo & NCOL7) << 1) | ((hLo & NCOL0) >>> 1);
        const midVHi = ((hHi & NCOL7) << 1) | ((hHi & NCOL0) >>> 1);
        const h3Lo = hLo | midVLo, h3Hi = hHi | midVHi;
        const topLo = 0xff | (h3Lo << 8) | (vLo << 16);
        const topHi = (h3Hi << 8) | (h3Lo >>> 24) | (vHi << 16) | (vLo >>> 16);
        const botLo = (h3Lo >>> 8) | ((h3Hi & 0xff) << 24) | (vLo >>> 16) | ((vHi & 0xffff) << 16);
        const botHi = (0xff000000 | 0) | (h3Hi >>> 8) | (vHi >>> 16);
        out4[2] = (topLo & botLo) | (midVLo & (topLo | botLo));
        out4[3] = (topHi & botHi) | (midVHi & (topHi | botHi));
    }

    // Legal = free slot and both pawns keep a path. Walls-left is checked by the caller.
    canPlaceH(s) {
        if (((this.hOkLo & BIT_LO[s]) | (this.hOkHi & BIT_HI[s])) === 0) return false;
        if (!this.hTouchesTwoSlot(s)) return true;
        const od0 = this.d0, od1 = this.d1, od2 = this.d2;
        const ou0 = this.u0, ou1 = this.u1, ou2 = this.u2;
        this.d0 = od0 & H_CLRD0[s]; this.d1 = od1 & H_CLRD1[s]; this.d2 = od2 & H_CLRD2[s];
        this.u0 = ou0 & H_CLRU0[s]; this.u1 = ou1 & H_CLRU1[s]; this.u2 = ou2 & H_CLRU2[s];
        const ok = this.canReach(0) && this.canReach(1);
        this.d0 = od0; this.d1 = od1; this.d2 = od2;
        this.u0 = ou0; this.u1 = ou1; this.u2 = ou2;
        return ok;
    }

    canPlaceV(s) {
        if (((this.vOkLo & BIT_LO[s]) | (this.vOkHi & BIT_HI[s])) === 0) return false;
        if (!this.vTouchesTwoSlot(s)) return true;
        const or0 = this.r0, or1 = this.r1, or2 = this.r2;
        const ol0 = this.l0, ol1 = this.l1, ol2 = this.l2;
        this.r0 = or0 & V_CLRR0[s]; this.r1 = or1 & V_CLRR1[s]; this.r2 = or2 & V_CLRR2[s];
        this.l0 = ol0 & V_CLRL0[s]; this.l1 = ol1 & V_CLRL1[s]; this.l2 = ol2 & V_CLRL2[s];
        const ok = this.canReach(0) && this.canReach(1);
        this.r0 = or0; this.r1 = or1; this.r2 = or2;
        this.l0 = ol0; this.l1 = ol1; this.l2 = ol2;
        return ok;
    }

    // Path check for an already-known-free wall slot, only running canReach(0)/(1) when check0/check1 is true.
    canPlaceHChecked(s, check0, check1) {
        const od0 = this.d0, od1 = this.d1, od2 = this.d2;
        const ou0 = this.u0, ou1 = this.u1, ou2 = this.u2;
        this.d0 = od0 & H_CLRD0[s]; this.d1 = od1 & H_CLRD1[s]; this.d2 = od2 & H_CLRD2[s];
        this.u0 = ou0 & H_CLRU0[s]; this.u1 = ou1 & H_CLRU1[s]; this.u2 = ou2 & H_CLRU2[s];
        const ok = (!check0 || this.canReach(0)) && (!check1 || this.canReach(1));
        this.d0 = od0; this.d1 = od1; this.d2 = od2;
        this.u0 = ou0; this.u1 = ou1; this.u2 = ou2;
        return ok;
    }

    canPlaceVChecked(s, check0, check1) {
        const or0 = this.r0, or1 = this.r1, or2 = this.r2;
        const ol0 = this.l0, ol1 = this.l1, ol2 = this.l2;
        this.r0 = or0 & V_CLRR0[s]; this.r1 = or1 & V_CLRR1[s]; this.r2 = or2 & V_CLRR2[s];
        this.l0 = ol0 & V_CLRL0[s]; this.l1 = ol1 & V_CLRL1[s]; this.l2 = ol2 & V_CLRL2[s];
        const ok = (!check0 || this.canReach(0)) && (!check1 || this.canReach(1));
        this.r0 = or0; this.r1 = or1; this.r2 = or2;
        this.l0 = ol0; this.l1 = ol1; this.l2 = ol2;
        return ok;
    }

    // Distance after a legal fence. Only the path bitboards are needed for this probe.
    distAfterFence(p, move) {
        this.numWalls++;
        let d;
        if (move < V0) {
            const s = move - H0;
            const od0 = this.d0, od1 = this.d1, od2 = this.d2;
            const ou0 = this.u0, ou1 = this.u1, ou2 = this.u2;
            this.d0 &= H_CLRD0[s]; this.d1 &= H_CLRD1[s]; this.d2 &= H_CLRD2[s];
            this.u0 &= H_CLRU0[s]; this.u1 &= H_CLRU1[s]; this.u2 &= H_CLRU2[s];
            d = this.dist(p);
            this.d0 = od0; this.d1 = od1; this.d2 = od2;
            this.u0 = ou0; this.u1 = ou1; this.u2 = ou2;
        } else {
            const s = move - V0;
            const or0 = this.r0, or1 = this.r1, or2 = this.r2;
            const ol0 = this.l0, ol1 = this.l1, ol2 = this.l2;
            this.r0 &= V_CLRR0[s]; this.r1 &= V_CLRR1[s]; this.r2 &= V_CLRR2[s];
            this.l0 &= V_CLRL0[s]; this.l1 &= V_CLRL1[s]; this.l2 &= V_CLRL2[s];
            d = this.dist(p);
            this.r0 = or0; this.r1 = or1; this.r2 = or2;
            this.l0 = ol0; this.l1 = ol1; this.l2 = ol2;
        }
        this.numWalls--;
        return d;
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
        if (this.rules.wins[cell] & (1 << t)) this.winner = t;
        this.turn++;
    }

    placeH(s) {
        const r = s >> 3, c = s & 7, open = this.open, a = r * 9 + c;
        open[a] &= ~DOWN; open[a + 1] &= ~DOWN; open[a + 9] &= ~UP; open[a + 10] &= ~UP;
        this.d0 &= H_CLRD0[s]; this.d1 &= H_CLRD1[s]; this.d2 &= H_CLRD2[s];
        this.u0 &= H_CLRU0[s]; this.u1 &= H_CLRU1[s]; this.u2 &= H_CLRU2[s];
        this.hWallLo |= BIT_LO[s]; this.hWallHi |= BIT_HI[s];
        this.hOkLo &= H_CLROK_LO[s]; this.hOkHi &= H_CLROK_HI[s];
        this.vOkLo &= NBIT_LO[s]; this.vOkHi &= NBIT_HI[s];
        this.probHLo |= H_PROBH_LO[s]; this.probHHi |= H_PROBH_HI[s];
        this.probVLo |= H_PROBV_LO[s]; this.probVHi |= H_PROBV_HI[s];
        this.wallsLeft[this.turn & 1]--;
        this.numWalls++;
        this.turn++;
    }

    placeV(s) {
        const r = s >> 3, c = s & 7, open = this.open, a = r * 9 + c;
        open[a] &= ~RIGHT; open[a + 1] &= ~LEFT; open[a + 9] &= ~RIGHT; open[a + 10] &= ~LEFT;
        this.r0 &= V_CLRR0[s]; this.r1 &= V_CLRR1[s]; this.r2 &= V_CLRR2[s];
        this.l0 &= V_CLRL0[s]; this.l1 &= V_CLRL1[s]; this.l2 &= V_CLRL2[s];
        this.vWallLo |= BIT_LO[s]; this.vWallHi |= BIT_HI[s];
        this.hOkLo &= NBIT_LO[s]; this.hOkHi &= NBIT_HI[s];
        this.vOkLo &= V_CLROK_LO[s]; this.vOkHi &= V_CLROK_HI[s];
        this.probHLo |= V_PROBH_LO[s]; this.probHHi |= V_PROBH_HI[s];
        this.probVLo |= V_PROBV_LO[s]; this.probVHi |= V_PROBV_HI[s];
        this.wallsLeft[this.turn & 1]--;
        this.numWalls++;
        this.turn++;
    }

    // ---------- the original's "probable next walls" (game.js probableValidNextWalls) ----------

    // Computes the 4 free-slot bitmasks [phLo, phHi, pvLo, pvHi] into out4 (Int32Array(4)).
    probableWallMasks(out4) {
        let phLo = this.probHLo, phHi = this.probHHi;
        let pvLo = this.probVLo, pvHi = this.probVHi;
        const turn = this.turn;
        if (turn >= 6) {
            phLo |= EDGE_H_MASK;
            phHi |= EDGE_H_MASK;
        }
        const t = turn & 1;
        if (turn >= 3) {
            const op = this.pos[t ^ 1];
            phLo |= BESIDE_H_LO[op]; phHi |= BESIDE_H_HI[op];
            pvLo |= BESIDE_V_LO[op]; pvHi |= BESIDE_V_HI[op];
        }
        if (turn >= 6 || this.numWalls > 0) {
            const me = this.pos[t];
            phLo |= BESIDE_H_LO[me]; phHi |= BESIDE_H_HI[me];
            pvLo |= BESIDE_V_LO[me]; pvHi |= BESIDE_V_HI[me];
        }
        out4[0] = phLo & this.hOkLo;
        out4[1] = phHi & this.hOkHi;
        out4[2] = pvLo & this.vOkLo;
        out4[3] = pvHi & this.vOkHi;
    }

    // Writes wall move codes (free slots only, NOT path-checked) into out, returns count.
    probableWalls(out) {
        const m4 = State._m4;
        this.probableWallMasks(m4);
        let n = 0;
        let x = m4[0];
        while (x !== 0) { const b = 31 - Math.clz32(x & -x); out[n++] = H0 + b; x &= x - 1; }
        x = m4[1];
        while (x !== 0) { const b = 31 - Math.clz32(x & -x); out[n++] = H0 + 32 + b; x &= x - 1; }
        x = m4[2];
        while (x !== 0) { const b = 31 - Math.clz32(x & -x); out[n++] = V0 + b; x &= x - 1; }
        x = m4[3];
        while (x !== 0) { const b = 31 - Math.clz32(x & -x); out[n++] = V0 + 32 + b; x &= x - 1; }
        return n;
    }
}
State._buf = new Int16Array(8);
State._m4 = new Int32Array(4);

// Port of game.js Game.setWallsBesidePawn (for Uint8Array callers).
function besidePawn(cell, H, V) {
    let x = BESIDE_H_LO[cell];
    while (x !== 0) { const b = 31 - Math.clz32(x & -x); H[b] = 1; x &= x - 1; }
    x = BESIDE_H_HI[cell];
    while (x !== 0) { const b = 31 - Math.clz32(x & -x); H[32 + b] = 1; x &= x - 1; }
    x = BESIDE_V_LO[cell];
    while (x !== 0) { const b = 31 - Math.clz32(x & -x); V[b] = 1; x &= x - 1; }
    x = BESIDE_V_HI[cell];
    while (x !== 0) { const b = 31 - Math.clz32(x & -x); V[32 + b] = 1; x &= x - 1; }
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

const api = {
    State, UP, DOWN, LEFT, RIGHT, H0, V0, NUM_MOVE_CODES,
    besidePawn, toOriginalMove, fromOriginalMove,
    popcnt32, BIT_LO, BIT_HI, BESIDE_H_LO, BESIDE_H_HI, BESIDE_V_LO, BESIDE_V_HI,
    EDGE_DOWN_H_LO, EDGE_DOWN_H_HI, EDGE_RIGHT_V_LO, EDGE_RIGHT_V_HI,
};
root.QEngine = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
