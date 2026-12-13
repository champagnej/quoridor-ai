"use strict";
/*
 * Fence layouts for the 5x5, 6x5 and 5x6 boards, as input lines for Solver.cs. layouts.js covers 5x5 to 7x7 from bot
 * self-play only and at most 3 fences a hand. These boards are small enough to solve far more layouts, so half are
 * self-play layouts (layouts.js's way) and half are random legal ones, and the hands go up to 4 where that is cheap.
 *
 *   node harness/small/layouts-tiny.js out.txt [lines] [seed] [skip.done ...]
 *   SIZES=6x6,7x7 node harness/small/layouts-tiny.js ...     other boards, in equal shares
 *
 * "id rows cols whiteFences blackFences f,f,f". Mirrored and turned-round layouts count as one. The Solver scans
 * every pawn placement and both sides to move, so the pawns are not part of a line. A skip file is a mine.js .done
 * list: its layouts are not written again.
 */
const fs = require("node:fs");
const path = require("node:path");
const C = require("./common.js");
const {canonical, freeSlots} = require("./layouts.js");
const {Bot} = require(path.resolve(__dirname, "../../src/js/bot.js"));

const SIZES = process.env.SIZES ? process.env.SIZES.split(",").map(s => s.split("x").map(Number))
    : [[5, 5], [6, 5], [5, 6]];
const SHARE = process.env.SIZES ? SIZES.map(() => 1) : [2, 1, 1];
// Solve time grows with the number of layouts under the root, about 1 ms each on this PC. Lines above this are skipped.
// Bigger boards cost more per layout, so they stop sooner and more frames get tried.
const CAP = Number(process.env.CAP || (process.env.SIZES ? 6000 : 12000));

function seeded(seed) {
    let x = (seed >>> 0) || 1;
    return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}

// About how many fence sets the solve walks: each fence down also rules out about 2.5 other free slots.
function cost(free, k) {
    let sets = 1, total = 1;
    for (let i = 1; i <= k; i++) {
        sets *= Math.max(0, free - 2.5 * (i - 1)) / i;
        total += sets;
    }
    return total;
}

const HANDS = {8: [[4, 4]], 7: [[4, 3]], 6: [[3, 3], [3, 3], [4, 2]], 5: [[3, 2], [3, 2], [4, 1]], 4: [[2, 2], [2, 2], [3, 1]],
    3: [[2, 1]]};

// The most fences in hand this layout can be solved with, and one split of them; sometimes one fewer for variety.
function handsFor(free, rand) {
    let k = 8;
    while (k > 3 && cost(free, k) > CAP) k--;
    if (cost(free, k) > CAP * 2) return null;
    if (k > 4 && rand() < 0.2) k--;
    const list = HANDS[k];
    return list[Math.floor(rand() * list.length)];
}

function randomLayout(rows, cols, rand) {
    const slots = (rows - 1) * (cols - 1), taken = new Set(), used = new Set(), fences = [];
    // A 5x5 takes 3 to 11 fences. A 6x6 or 7x7 has far more slots, and needs more down before its solve is cheap.
    const want = Math.max(rows, cols) <= 5 || !process.env.SIZES ? 3 + Math.floor(rand() * 9)
        : (rows * cols >= 49 ? 8 : 5) + Math.floor(rand() * 9);
    for (let tries = 0; tries < 200 && fences.length < want; tries++) {
        const id = Math.floor(rand() * 2 * slots), v = id >= slots, s = id % slots;
        const r = Math.floor(s / (cols - 1)), c = s % (cols - 1);
        if (used.has(id)) continue;
        fences.push(id);
        taken.add(id);
        for (const x of [id, v ? s : slots + s,
            ...(!v ? [c > 0 ? id - 1 : -1, c < cols - 2 ? id + 1 : -1] : [r > 0 ? id - (cols - 1) : -1, r < rows - 2 ? id + cols - 1 : -1])]) {
            if (x >= 0) used.add(x);
        }
    }
    return fences.sort((a, b) => a - b);
}

function selfPlay(rows, cols, walls, seed) {
    const rand = seeded(seed);
    const mid = Math.floor(cols / 2) - (cols % 2 ? 0 : Math.floor(rand() * 2));
    const goals = row => Array.from({length: cols}, (_, col) => [row, col]);
    const map = {size: rows, width: cols, bottom: [rows - 1, mid], top: [0, cols - 1 - mid], barriers: [], fences: [],
        goals: {bottom: goals(0), top: goals(rows - 1)}, walls: {bottom: walls, top: walls}};
    const state = C.Any.State.fromOriginal(new C.Game(true, false, {human: walls, bot: walls}, map));
    const bot = new Bot({maxIters: 200, timeMs: 1000, rand});
    const randomness = 0.15 + 0.35 * rand();
    const fences = [], moves = new Int16Array(8), seen = [];
    for (let ply = 0; ply < 60 && state.winner === -1; ply++) {
        let move = -1;
        if (rand() < randomness) {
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
            if (fences.length >= 3) seen.push(fences.slice().sort((a, b) => a - b));
        }
    }
    return seen;
}

if (require.main === module) {
    C.lowPriority();
    const [out, want = "20000", seed = "1", ...skips] = process.argv.slice(2);
    const rand = seeded(+seed * 7919 + 31), done = new Set();
    const key = (rows, cols, fences) => `${rows}x${cols}:${canonical(fences, rows, cols)}`;
    for (const file of skips) {
        for (const line of fs.readFileSync(file, "utf8").split("\n").filter(Boolean)) {
            const [, rows, cols, , , list = ""] = line.split(" ");
            done.add(key(+rows, +cols, list ? list.split(",").map(Number) : []));
        }
    }
    const turns = SHARE.flatMap((n, i) => Array(n).fill(SIZES[i]));
    let written = 0, batch = [];
    const flush = () => {
        // Shuffled, so a run that stops early has tried every size and both sources.
        for (let i = batch.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [batch[i], batch[j]] = [batch[j], batch[i]];
        }
        if (batch.length) fs.appendFileSync(out, batch.join("\n") + "\n");
        batch = [];
    };
    fs.writeFileSync(out, "");
    const add = (id, rows, cols, fences) => {
        const k = key(rows, cols, fences), free = freeSlots(fences, rows, cols);
        if (done.has(k) || free < 5) return;
        const hands = handsFor(free, rand);
        if (!hands || fences.length + hands[0] + hands[1] > 20) return;
        done.add(k);
        batch.push(`${id} ${rows} ${cols} ${hands[0]} ${hands[1]} ${fences.join(",")}`);
        written++;
    };
    for (let g = 0, misses = 0; written < +want && misses < 20000; g++) {
        const [rows, cols] = turns[g % turns.length];
        const before = written, number = +seed * 100000 + g + 1;
        if (Math.floor(g / turns.length) % 2) {
            add(`rn${rows}x${cols}-${number}-0`, rows, cols, randomLayout(rows, cols, rand));
        } else {
            const big = process.env.SIZES ? (rows * cols >= 49 ? 2 : 1) : 0;
            const found = selfPlay(rows, cols, 3 + big + Math.floor(rand() * 4), number);
            for (let i = 0; i < 2 && found.length; i++) {
                const at = Math.floor(rand() * found.length);
                add(`sp${rows}x${cols}-${number}-${at}`, rows, cols, found.splice(at, 1)[0]);
            }
        }
        misses = written === before ? misses + 1 : 0;
        if (batch.length >= (process.env.SIZES ? 60 : 500)) flush();
    }
    flush();
    console.log("lines", written);
}

module.exports = {handsFor, cost};
