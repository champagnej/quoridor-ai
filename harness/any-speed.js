"use strict";
// node harness/any-speed.js
const os = require("node:os"), path = require("node:path");
const Any = require("../src/js/engine-any.js"), {Bot} = require("../src/js/bot.js");
const {loadReferee} = require("./map-start.js");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));
os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);

function rng(seed) {
    return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function position(size, seed) {
    const mid = size >> 1, rand = rng(seed);
    const state = Any.State.fromOriginal(new Game(true, false, null, {size, bottom: [size - 1, mid], top: [0, mid]}));
    const pawns = new Int16Array(8);
    for (let i = 0; i < 10; i++) {
        let code = state.H0 + Math.floor(rand() * (state.numMoves - state.H0));
        if (i % 2 === 0 || !state.canPlay(code)) code = pawns[Math.floor(rand() * state.pawnMoves(pawns))];
        state.play(code);
    }
    return state;
}

function speed(state, pruneWalls, seed) {
    const bot = new Bot({maxIters: 3000, timeMs: Infinity, reuse: 0, scoreWeight: 0.2, pruneWalls, rand: rng(seed)});
    bot.chooseMove(state);
    return 1000 * bot.lastStats.iters / bot.lastStats.ms;
}

function interval(samples) {
    const rand = rng(781), boot = [], n = samples.length;
    for (let k = 0; k < 5000; k++) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += samples[Math.floor(rand() * n)];
        boot.push(sum / n);
    }
    boot.sort((a, b) => a - b);
    return [Math.round(boot[125]), Math.round(boot[4875])];
}

for (const size of [9, 13, 15, 19]) {
    const modes = size === 9 ? [true] : [true, false];
    const rates = modes.map(() => []);
    for (let i = 0; i < 16; i++) {
        const s = position(size, 3200 + i);
        for (const k of (i % 2 ? modes.keys() : [...modes.keys()].reverse())) {
            const rate = speed(s, modes[k], i + 1);
            if (i >= 4) rates[k].push(rate);
        }
    }
    for (const [k, samples] of rates.entries()) {
        console.log(JSON.stringify({size, pruneWalls: size > 9 && modes[k], samples: samples.length,
            itersPerSec: Math.round(samples.reduce((a, b) => a + b, 0) / samples.length), interval95: interval(samples)}));
    }
}
