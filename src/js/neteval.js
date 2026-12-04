"use strict";

/*
* neteval.js: a small learned evaluation for Quoridor (the same idea as NNUE in chess engines).
*
* encode(s) turns a position into a fixed byte vector, always from the side to move's view
* (the board is flipped so the mover heads for row 0). The SAME encoder writes the training
* data (harness/selfplay.js) and feeds the network at play time, so they cannot disagree.
*
* Raw layout (Uint8Array, RAW_LEN bytes):
*   [0] my pawn cell   [1] opponent pawn cell   [2] my walls left   [3] opponent walls left
*   [4..67] horizontal wall bits   [68..131] vertical wall bits
*   [132..212] my distance to goal from every cell   [213..293] opponent's, same
* Network input (NET_IN floats): one-hot my pawn (81), one-hot opponent pawn (81), wall bits (128),
*   my distances / 16 (81), opponent distances / 16 (81), my walls / 10, opponent walls / 10,
*   then the race itself: my distance / 16, opponent distance / 16, their difference / 8, and that
*   difference one-hot over -8..8 (17). The race is a product of pawn cell and distance map, which a
*   small net cannot form on its own (first try, 2026-11-29: 1 win in 24 at equal search without it).
* Network: NET_IN -> H1 ReLU -> H2 ReLU -> 1 logit; value = sigmoid = P(side to move wins).
*/
(function (root) {

const Q = root.QEngine || (typeof require === "function" ? require("./engine.js") : null);

const RAW_LEN = 294;
const NET_IN = 81 + 81 + 128 + 81 + 81 + 2 + 3 + 17;  // 474
const RACE = 454;
const OFF_H = 4, OFF_V = 68, OFF_D0 = 132, OFF_D1 = 213;

// Flip map for the side that starts at the top: cell (r, c) -> (8 - r, c); wall slot (r, c) -> (7 - r, c).
const FLIP_CELL = new Uint8Array(81), FLIP_SLOT = new Uint8Array(64);
for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) FLIP_CELL[r * 9 + c] = (8 - r) * 9 + c;
for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) FLIP_SLOT[r * 8 + c] = (7 - r) * 8 + c;

const mapA = new Int8Array(81), mapB = new Int8Array(81);

function encode(s, out) {
    out = out || new Uint8Array(RAW_LEN);
    const t = s.turn & 1, o = t ^ 1;
    const flip = t === s.rules.topPawn;
    const cell = flip ? (x => FLIP_CELL[x]) : (x => x);
    const slot = flip ? (x => FLIP_SLOT[x]) : (x => x);
    out[0] = cell(s.pos[t]); out[1] = cell(s.pos[o]);
    // Odds games can start with up to 20 fences or unlimited (100). The net never trained past 10, so it sees at most 10.
    out[2] = Math.min(s.wallsLeft[t], 10); out[3] = Math.min(s.wallsLeft[o], 10);
    const hw = s.hWall, vw = s.vWall;
    for (let k = 0; k < 64; k++) { out[OFF_H + slot(k)] = hw[k] ? 1 : 0; out[OFF_V + slot(k)] = vw[k] ? 1 : 0; }
    s.distMap(t, mapA); s.distMap(o, mapB);
    for (let x = 0; x < 81; x++) {
        const y = cell(x);
        out[OFF_D0 + y] = Math.min(mapA[x], 99);
        out[OFF_D1 + y] = Math.min(mapB[x], 99);
    }
    return out;
}

// Expand a raw vector to the network input (used by the self-test; play uses the sparse path).
function expand(raw, out) {
    out = out || new Float32Array(NET_IN);
    out.fill(0);
    out[raw[0]] = 1; out[81 + raw[1]] = 1;
    for (let k = 0; k < 128; k++) out[162 + k] = raw[OFF_H + k];
    for (let x = 0; x < 81; x++) { out[290 + x] = raw[OFF_D0 + x] / 16; out[371 + x] = raw[OFF_D1 + x] / 16; }
    out[452] = raw[2] / 10; out[453] = raw[3] / 10;
    const dm = raw[OFF_D0 + raw[0]], dop = raw[OFF_D1 + raw[1]], diff = dop - dm;
    out[RACE] = dm / 16; out[RACE + 1] = dop / 16; out[RACE + 2] = diff / 8;
    out[RACE + 3 + Math.max(-8, Math.min(8, diff)) + 8] = 1;
    return out;
}


// Fence potential (shipped in v0.11.12; built 2026-12-01 after Jason split the board into lanes and saved 4 fences that added
// 12 steps to Expert's path): what each side's fences in hand could still add to the other's path. Greedy, with
// the pawns standing still, so it is a cheap estimate. Only fences that cut one shortest path of the target can
// lengthen it, so only those are tried. harness/fence-potential.js writes the same numbers for training.
const fpWork = Q ? new Q.State() : null;
const fpMap = new Int8Array(81), fpCand = new Int16Array(256);
// flip: walk and list fences as if the board were flipped top to bottom, so ties break the same way in the
// side-to-move view the training data uses (encode flips the board for the top side).
function fpCutters(s, p, flip) {
    s.distMap(p, fpMap);
    let n = 0, c = s.pos[p];
    while (fpMap[c] > 0) {
        const r = (c / 9) | 0, col = c % 9, o = s.open[c], want = fpMap[c] - 1;
        let next = -1;
        const upOk = (o & Q.UP) && r > 0 && fpMap[c - 9] === want, downOk = (o & Q.DOWN) && r < 8 && fpMap[c + 9] === want;
        if (flip ? downOk : upOk) next = flip ? c + 9 : c - 9;
        else if (flip ? upOk : downOk) next = flip ? c - 9 : c + 9;
        else if ((o & Q.LEFT) && col > 0 && fpMap[c - 1] === want) next = c - 1;
        else if ((o & Q.RIGHT) && col < 8 && fpMap[c + 1] === want) next = c + 1;
        if (next < 0) break;
        if (next === c - 9 || next === c + 9) {         // a step between rows: horizontal fences block it
            const rr = Math.min(r, (next / 9) | 0);
            if (col > 0) fpCand[n++] = Q.H0 + rr * 8 + col - 1;
            if (col < 8) fpCand[n++] = Q.H0 + rr * 8 + col;
        } else {                                        // a step between columns: vertical fences block it
            const cc = Math.min(col, next % 9);
            const a = r > 0 ? Q.V0 + (r - 1) * 8 + cc : -1, b = r < 8 ? Q.V0 + r * 8 + cc : -1;
            const first = flip ? b : a, second = flip ? a : b;
            if (first >= 0) fpCand[n++] = first;
            if (second >= 0) fpCand[n++] = second;
        }
        c = next;
    }
    return n;
}

// out2[0]: steps `who`'s best single fence adds to the other pawn's path; out2[1]: greedy total with up to maxF fences.
function fencePotential(s, who, maxF, out2, flip) {
    const op = 1 - who, w = fpWork;
    w.copyFrom(s); w.winner = -1;
    out2[0] = 0; out2[1] = 0;
    const n = Math.min(maxF, w.wallsLeft[who]);
    for (let i = 0; i < n; i++) {
        w.turn = who;
        const nc = fpCutters(w, op, flip);
        const d0 = fpMap[w.pos[op]];
        let best = 0, bm = -1;
        for (let k = 0; k < nc; k++) {
            const m = fpCand[k];
            if (!w.canPlay(m)) continue;
            const g = w.distAfterFence(op, m) - d0;
            if (g > best) { best = g; bm = m; }
        }
        if (bm < 0) break;
        if (i === 0) out2[0] = best;
        out2[1] += best;
        w.play(bm);
    }
    return out2;
}

// The position a raw encoding describes, with the side to move as pawn 0 heading for row 0.
function fromRaw(raw) {
    const s = Q.State.initial();
    for (let k = 0; k < 64; k++) { if (raw[OFF_H + k]) s.placeH(k); if (raw[OFF_V + k]) s.placeV(k); }
    s.pos[0] = raw[0]; s.pos[1] = raw[1];
    s.wallsLeft[0] = raw[2]; s.wallsLeft[1] = raw[3];
    s.turn = 0; s.winner = -1;
    return s;
}

// Extra inputs after the first NET_IN (harness/train-fp.py --feat both): fences left one-hot (11 per side), fence
// potential (4), and the fence race one-hot over -8..9 (18): (their steps + what my fences add) - (mine + theirs).
const EXTRA0 = NET_IN;
const fpA = new Int32Array(2), fpB = new Int32Array(2);

function f32(a) {
    if (typeof a !== "string") return Float32Array.from(a);
    const bin = typeof atob === "function" ? atob(a) : Buffer.from(a, "base64").toString("binary");
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Float32Array(bytes.buffer);  // little-endian, as written by export-web.js
}

class Net {
    // w: {h1, h2, W1 (NET_IN*h1, row-major by input), b1, W2 (h1*h2, row-major by input), b2, W3 (h2), b3}
    // Arrays may be plain number lists (train.py JSON) or base64 float32 strings (net-weights.js).
    constructor(w) {
        this.h1 = w.h1; this.h2 = w.h2;
        this.feat = w.feat === "both" ? "both" : null;  // extra fence inputs (fences left, fence potential), since v0.11.12
        this.W1 = f32(w.W1); this.b1 = f32(w.b1);
        this.W2 = f32(w.W2); this.b2 = f32(w.b2);
        this.W3 = f32(w.W3); this.b3 = w.b3;
        // Fold the /16 and /10 input scaling into the weights.
        for (let i = 290; i < 452; i++) for (let j = 0; j < this.h1; j++) this.W1[i * this.h1 + j] /= 16;
        for (let i = 452; i < 454; i++) for (let j = 0; j < this.h1; j++) this.W1[i * this.h1 + j] /= 10;
        for (let j = 0; j < this.h1; j++) { this.W1[RACE * this.h1 + j] /= 16; this.W1[(RACE + 1) * this.h1 + j] /= 16; this.W1[(RACE + 2) * this.h1 + j] /= 8; }
        this.a1 = new Float32Array(this.h1); this.a2 = new Float32Array(this.h2);
        this.raw = new Uint8Array(RAW_LEN);
        // With no fences, my distance from cell y is its row and the opponent's is 8 - row. Fold that
        // baseline into the bias, so the fast path only adds rows for cells the fences push farther away.
        this.b1base = Float32Array.from(this.b1);
        for (let y = 0; y < 81; y++) {
            const r = (y / 9) | 0;
            for (let j = 0; j < this.h1; j++) this.b1base[j] += r * this.W1[(290 + y) * this.h1 + j] + (8 - r) * this.W1[(371 + y) * this.h1 + j];
        }
    }

    // P(side to move wins) for a raw encoding: one-hot and wall rows are summed, distances are dense.
    valueRaw(raw) {
        const h1 = this.h1, W1 = this.W1, a1 = this.a1;
        a1.set(this.b1);
        const addRow = (i, x) => { const base = i * h1; for (let j = 0; j < h1; j++) a1[j] += x * W1[base + j]; };
        addRow(raw[0], 1); addRow(81 + raw[1], 1);
        for (let k = 0; k < 128; k++) if (raw[OFF_H + k]) addRow(162 + k, 1);
        for (let x = 0; x < 81; x++) { addRow(290 + x, raw[OFF_D0 + x]); addRow(371 + x, raw[OFF_D1 + x]); }
        addRow(452, raw[2]); addRow(453, raw[3]);
        const dm = raw[OFF_D0 + raw[0]], dop = raw[OFF_D1 + raw[1]];
        this.addRace(a1, dm, dop);
        if (this.feat) this.addExtra(a1, fromRaw(raw), 0, 1, dm, dop);
        const h2 = this.h2, W2 = this.W2, a2 = this.a2;
        a2.set(this.b2);
        for (let i = 0; i < h1; i++) {
            const v = a1[i];
            if (v <= 0) continue;
            const base = i * h2;
            for (let j = 0; j < h2; j++) a2[j] += v * W2[base + j];
        }
        let z = this.b3;
        for (let j = 0; j < h2; j++) if (a2[j] > 0) z += a2[j] * this.W3[j];
        return 1 / (1 + Math.exp(-z));
    }

    // Fast path for search. The fences and both distance maps
    // depend only on the fence layout and who is to move, not on where the pawns stand, so that part
    // of the first layer is cached per layout (the NNUE trick). A leaf then costs four row adds plus
    // the small layers, and a new layout only adds rows for the fences and the cells they detour.
    value(s, distances) {
        const h1 = this.h1, W1 = this.W1, a1 = this.a1;
        if (!this.cache) {
            this.cacheAcc = new Float32Array(CACHE_SIZE * h1);
            this.cacheKey = new Int32Array(CACHE_SIZE * 5);
            this.cacheUsed = new Uint8Array(CACHE_SIZE);
            this.maps = new Int8Array(CACHE_SIZE * 162);
            this.cache = true;
        }
        const rules = s.rules;
        if (this.rules !== rules) {
            if (this.rules?.key !== rules.key) this.cacheUsed.fill(0);
            this.rules = rules;
        }
        const t = s.turn & 1, o = t ^ 1, flip = t === rules.topPawn;
        const hl = s.hWallLo | 0, hh = s.hWallHi | 0, vl = s.vWallLo | 0, vh = s.vWallHi | 0;
        let h = Math.imul(hl ^ 0x27d4eb2d, 0x9e3779b1) ^ Math.imul(hh ^ (vl << 7 | vl >>> 25), 0x85ebca6b) ^ Math.imul(vh + t, 0xc2b2ae35);
        h = (h ^ (h >>> 15)) & (CACHE_SIZE - 1);
        const k5 = h * 5, off = h * h1;
        const ck = this.cacheKey;
        if (!(this.cacheUsed[h] && ck[k5] === hl && ck[k5 + 1] === hh && ck[k5 + 2] === vl && ck[k5 + 3] === vh && ck[k5 + 4] === t)) {
            this.cacheUsed[h] = 1; ck[k5] = hl; ck[k5 + 1] = hh; ck[k5 + 2] = vl; ck[k5 + 3] = vh; ck[k5 + 4] = t;
            const acc = this.cacheAcc;
            for (let j = 0; j < h1; j++) acc[off + j] = this.b1base[j];
            const addRow = (i, x) => { const base = i * h1; for (let j = 0; j < h1; j++) acc[off + j] += x * W1[base + j]; };
            const bits = (x, base, first) => {
                while (x !== 0) { const b = 31 - Math.clz32(x & -x); const k = first + b; addRow(base + (flip ? FLIP_SLOT[k] : k), 1); x &= x - 1; }
            };
            bits(hl, 162, 0); bits(hh, 162, 32); bits(vl, 226, 0); bits(vh, 226, 32);
            s.distMap(t, mapA); s.distMap(o, mapB);
            this.maps.set(mapA, h * 162); this.maps.set(mapB, h * 162 + 81);
            for (let x = 0; x < 81; x++) {
                const y = flip ? FLIP_CELL[x] : x;
                const r = (y / 9) | 0;
                const da = (mapA[x] < 99 ? mapA[x] : 99) - r, db = (mapB[x] < 99 ? mapB[x] : 99) - (8 - r);
                if (da) addRow(290 + y, da);
                if (db) addRow(371 + y, db);
            }
        }
        const p0 = 0 + (flip ? FLIP_CELL[s.pos[t]] : s.pos[t]), p1 = 81 + (flip ? FLIP_CELL[s.pos[o]] : s.pos[o]);
        const r0 = p0 * h1, r1 = p1 * h1, r2 = 452 * h1, r3 = 453 * h1, w0 = Math.min(s.wallsLeft[t], 10), w1 = Math.min(s.wallsLeft[o], 10);
        const acc = this.cacheAcc;
        for (let j = 0; j < h1; j++) a1[j] = acc[off + j] + W1[r0 + j] + W1[r1 + j] + w0 * W1[r2 + j] + w1 * W1[r3 + j];
        const mapOff = h * 162;  // this layout's distance maps, stored on the miss
        const dm = this.maps[mapOff + s.pos[t]], dop = this.maps[mapOff + 81 + s.pos[o]];
        if (distances) { distances[0] = dm; distances[1] = dop; }
        this.addRace(a1, dm, dop);
        if (this.feat) this.addExtra(a1, s, t, o, dm, dop);
        return this.head();
    }

    addRace(a1, dm, dop) {
        const h1 = this.h1, W1 = this.W1, diff = dop - dm;
        const r0 = RACE * h1, r1 = r0 + h1, r2 = r1 + h1, r3 = (RACE + 3 + Math.max(-8, Math.min(8, diff)) + 8) * h1;
        for (let j = 0; j < h1; j++) a1[j] += dm * W1[r0 + j] + dop * W1[r1 + j] + diff * W1[r2 + j] + W1[r3 + j];
    }

    addExtra(a1, s, t, o, dm, dop) {
        const h1 = this.h1, W1 = this.W1, b = EXTRA0;
        const add = (i, x) => { const base = i * h1; for (let j = 0; j < h1; j++) a1[j] += x * W1[base + j]; };
        add(b + Math.min(s.wallsLeft[t], 10), 1); add(b + 11 + Math.min(s.wallsLeft[o], 10), 1);
        const flip = t === s.rules.topPawn;
        fencePotential(s, t, 3, fpA, flip); fencePotential(s, o, 3, fpB, flip);
        add(b + 22, fpA[0] / 8); add(b + 23, fpA[1] / 16); add(b + 24, fpB[0] / 8); add(b + 25, fpB[1] / 16);
        const race = (dop + fpA[1]) - (dm + fpB[1]);
        add(b + 26 + Math.max(-8, Math.min(9, race)) + 8, 1);
    }

    // Layers 2 and 3 from the first-layer sums in a1.
    head() {
        const h1 = this.h1, a1 = this.a1, h2 = this.h2, W2 = this.W2, a2 = this.a2;
        a2.set(this.b2);
        for (let i = 0; i < h1; i++) {
            const v = a1[i];
            if (v <= 0) continue;
            const base = i * h2;
            for (let j = 0; j < h2; j++) a2[j] += v * W2[base + j];
        }
        let z = this.b3;
        for (let j = 0; j < h2; j++) if (a2[j] > 0) z += a2[j] * this.W3[j];
        return 1 / (1 + Math.exp(-z));
    }
}

let CACHE_SIZE = 4096;

const api = { encode, expand, Net, RAW_LEN, NET_IN, fencePotential, fromRaw, setCacheSize(n) { CACHE_SIZE = n; } };
root.QNet = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
