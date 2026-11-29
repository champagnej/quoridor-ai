"use strict";
/*
* Speed benchmark for the new bot. Runs a fixed number of search iterations with a
* seeded random generator on fixed positions, and prints:
*   - total milliseconds (lower is better)
*   - a fingerprint of every root child's visits and value. A pure speedup must keep
*     the fingerprint identical: same search, same decisions, just faster.
*
*   node bench/speed.js [repeats=3]
*/
const path = require("path");
const dir = process.env.QBOT_DIR || path.join(__dirname, "..", "src", "js");
const Q = require(path.join(dir, "engine.js"));
const { Bot } = require(path.join(dir, "bot.js"));

function mulberry32(a) {
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Fixed positions: opening, early middlegame, crowded middlegame, late game.
const LINES = [
    [67, 13],
    [67, 13, 58, 22, 49, 31],
    [67, 13, 58, 22, 150, 118, 121, 160, 49, 31],
    [150, 118, 121, 160, 170, 90, 146, 193, 131, 199, 208, 184, 67, 13, 58, 22, 49, 31],
    [150, 118, 121, 160, 170, 90, 146, 193, 131, 199, 208, 184, 183, 99, 164, 136, 67, 13, 58, 22],
];
const ITERS = 20000;

function runOnce() {
    let ms = 0, fp = 2166136261 >>> 0;
    const mix = x => { fp ^= x >>> 0; fp = Math.imul(fp, 16777619) >>> 0; };
    for (let i = 0; i < LINES.length; i++) {
        const s = Q.State.initial();
        for (const m of LINES[i]) { if (!s.canPlay(m)) throw new Error(`bad line ${i} move ${m}`); s.play(m); }
        const bot = new Bot({ maxIters: ITERS, timeMs: Infinity, rand: mulberry32(1000 + i), reuse: 0 });
        const t0 = process.hrtime.bigint();
        const move = bot.chooseMove(s);
        ms += Number(process.hrtime.bigint() - t0) / 1e6;
        mix(move);
        // fingerprint the root statistics through prevRoot
        for (const ch of bot.prevRoot.children) { mix(ch.move); mix(ch.n); mix(Math.round(ch.w * 1e6)); }
    }
    return { ms, fp: fp.toString(16) };
}

const repeats = Number(process.argv[2] || 3);
runOnce(); // warm up the JIT
const runs = [];
for (let r = 0; r < repeats; r++) runs.push(runOnce());
const fps = new Set(runs.map(r => r.fp));
if (fps.size !== 1) throw new Error("fingerprint changed between runs: search is not deterministic");
const best = Math.min(...runs.map(r => r.ms));
console.log(JSON.stringify({ fingerprint: runs[0].fp, bestMs: +best.toFixed(1), runsMs: runs.map(r => +r.ms.toFixed(1)), itersPerSec: Math.round(LINES.length * ITERS / best * 1000) }));
