"use strict";
/*
 * Fence layouts from bot self-play on 5x5 to 7x7 boards, as input lines for Solver.cs.
 *
 *   node harness/small/layouts.js out-prefix [games] [parts] [seed]
 *
 * Writes out-prefix.0.txt ... (one per solver process): "id rows cols whiteFences blackFences f,f,f".
 * The bot plays at a low search count with some random moves, so the layouts vary. Mirrored and turned-round layouts
 * count as one. Hands are chosen per layout so that the exact solve stays cheap.
 */
const fs = require("node:fs");
const path = require("node:path");
const C = require("./common.js");
const dir = path.resolve(__dirname, "../../src/js");
const {Bot} = require(path.join(dir, "bot.js"));

const SIZES = [[5, 5], [6, 6], [7, 7], [5, 6], [6, 5], [6, 7], [7, 6], [5, 7], [7, 5]];
// Games per size, as a share: the three square boards he named come first.
const SHARE = [3, 4, 4, 1, 1, 1, 1, 1, 1];

function seeded(seed) {
    let x = (seed >>> 0) || 1;
    return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}

// Fence id under a left-right mirror and a top-bottom flip.
function turned(id, rows, cols, mirror, flip) {
    const stride = cols - 1, slots = (rows - 1) * stride, v = id >= slots, s = id % slots;
    let r = Math.floor(s / stride), c = s % stride;
    if (mirror) c = stride - 1 - c;
    if (flip) r = rows - 2 - r;
    return (v ? slots : 0) + r * stride + c;
}

function canonical(fences, rows, cols) {
    const views = [[false, false], [true, false], [false, true], [true, true]].map(([m, f]) =>
        fences.map(id => turned(id, rows, cols, m, f)).sort((a, b) => a - b).join(","));
    return views.sort()[0];
}

// Fence slots still free once these are down.
function freeSlots(fences, rows, cols) {
    const stride = cols - 1, slots = (rows - 1) * stride, used = new Set();
    for (const id of fences) {
        const v = id >= slots, s = id % slots, r = Math.floor(s / stride), c = s % stride;
        used.add(id);
        used.add(v ? s : slots + s);
        if (!v) { if (c > 0) used.add(id - 1); if (c < stride - 1) used.add(id + 1); }
        else { if (r > 0) used.add(id - stride); if (r < rows - 2) used.add(id + stride); }
    }
    return 2 * slots - used.size;
}

// Which hands this layout is solved with. [White, Black]; both sides to move are scanned, so 2-1 covers 1-2.
function handsFor(free, rand) {
    const out = [];
    if (free <= 24) out.push(rand() < 0.5 ? [3, 3] : [3, 2]);
    else if (free <= 28) out.push([3, 2]);
    if (free <= 42) out.push([2, 2]);
    if (free <= 56) out.push(rand() < 0.8 ? [2, 1] : [3, 1]);
    if (free <= 56 && rand() < 0.25) out.push([1, 1]);
    return out;
}

function playGame(rows, cols, walls, seed, take) {
    const rand = seeded(seed);
    const mid = Math.floor(cols / 2) - (cols % 2 ? 0 : Math.floor(rand() * 2));
    const goals = row => Array.from({length: cols}, (_, col) => [row, col]);
    const map = {size: rows, width: cols, bottom: [rows - 1, mid], top: [0, cols - 1 - mid], barriers: [], fences: [],
        goals: {bottom: goals(0), top: goals(rows - 1)}, walls: {bottom: walls, top: walls}};
    const game = new C.Game(true, false, {human: walls, bot: walls}, map);
    const state = C.Any.State.fromOriginal(game);
    const bot = new Bot({maxIters: 250, timeMs: 1000, rand});
    const randomness = 0.1 + 0.25 * rand();
    const fences = [], moves = new Int16Array(8);
    for (let ply = 0; ply < 60 && state.winner === -1; ply++) {
        let move = -1;
        if (rand() < randomness) {
            // A random move: a fence near the pawns more often than not, else a step.
            if (state.wallsLeft[state.toMove] > 0 && rand() < 0.65) {
                for (let tries = 0; tries < 30 && move < 0; tries++) {
                    const id = Math.floor(rand() * state.fences.length);
                    if (state.canPlay(state.H0 + id)) move = state.H0 + id;
                }
            }
            if (move < 0) {
                const n = state.pawnMoves(moves);
                if (n) move = moves[Math.floor(rand() * n)];
            }
        }
        if (move < 0) move = bot.chooseMove(state);
        if (move < 0) break;
        state.play(move);
        if (move >= state.H0) {
            fences.push(move - state.H0);
            take(fences.slice().sort((a, b) => a - b), ply);
        }
    }
}

if (require.main === module) {
    C.lowPriority();
    const [prefix, games = "3000", parts = "3", first = "1"] = process.argv.slice(2);
    const rand = seeded(+first * 7919 + 17), seen = new Set(), lines = [];
    const total = SHARE.reduce((a, b) => a + b);
    const out = Array.from({length: +parts}, (_, i) => `${prefix}.${i}.txt`);
    for (const file of out) fs.writeFileSync(file, "");
    let next = 0;
    for (let g = 0; g < +games; g++) {
        let pick = g % total, size = 0;
        while (pick >= SHARE[size]) pick -= SHARE[size++];
        const [rows, cols] = SIZES[size];
        const cells = rows * cols;
        const walls = 3 + Math.floor(rand() * (cells >= 42 ? 7 : cells >= 30 ? 5 : 4));
        const seed = +first * 100000 + g + 1;
        const found = [];
        playGame(rows, cols, walls, seed, (fences, ply) => {
            const key = `${rows}x${cols}:${canonical(fences, rows, cols)}`;
            if (seen.has(key)) return;
            const free = freeSlots(fences, rows, cols);
            if (free > 56 || free < 6 || fences.length < 2) return;
            seen.add(key);
            found.push({fences, ply, free});
        });
        // At most three layouts a game, spread over it, so one game does not flood the set.
        const picks = new Set();
        for (let i = 0; i < 3 && found.length; i++) picks.add(found[Math.floor(rand() * found.length)]);
        for (const {fences, ply, free} of picks) {
            for (const [a, b] of handsFor(free, rand)) {
                if (fences.length + a + b > 20) continue;
                lines.push(`sp${rows}x${cols}-${seed}-${ply} ${rows} ${cols} ${a} ${b} ${fences.join(",")}`);
            }
        }
        while (lines.length) fs.appendFileSync(out[next++ % out.length], lines.shift() + "\n");
        if (g % 500 === 499) console.log("games", g + 1, "lines", next);
    }
    console.log("done: lines", next, "layouts", seen.size);
}

module.exports = {canonical, freeSlots};
