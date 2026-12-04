"use strict";
/*
* Fingerprint of the search WITH the learned net, as Expert runs it (bench/speed.js runs without the net).
* Fixed positions, fixed search counts and a seeded random source, so a pure speed refactor must print the
* same fingerprint. Also prints searches per second (run with node --jitless to stand in for a phone
* without a JIT).
*
*   node bench/net-fingerprint.js            (or: node --jitless bench/net-fingerprint.js)
*   node bench/net-fingerprint.js path/to/bot.js   compare another copy of bot.js
*   Set QBOT_DIR to compare a snapshot of the whole engine.
*/
const path = require("path");
globalThis.self = globalThis;
const dir = process.env.QBOT_DIR || path.join(__dirname, "..", "src", "js");
const Q = require(path.join(dir, "engine.js"));
require(path.join(dir, "endgame.js"));  // sets QEndgame, so a copy of bot.js elsewhere can find it
const B = require(process.argv[2] ? path.resolve(process.argv[2]) : path.join(dir, "bot.js"));
const N = require(path.join(dir, "neteval.js"));
require(path.join(dir, "net-weights.js"));

function rng(seed) { return () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296); }
function position(i) {
    const r = rng(500 + i), s = Q.State.initial(), buf = new Int32Array(8);
    for (let k = 0; k < 4 + 2 * i; k++) {
        if (r() < 0.55) { const n = s.pawnMoves(buf); s.play(buf[(r() * n) | 0]); }
        else { for (;;) { const m = Q.H0 + ((r() * 128) | 0); if (s.canPlay(m)) { s.play(m); break; } } }
        if (s.winner !== -1) break;
    }
    return s;
}

let h = 0x811c9dc5, iters = 0, ms = 0;
const mix = x => { h = Math.imul(h ^ (x & 0xffff), 16777619) >>> 0; h = Math.imul(h ^ (x >>> 16), 16777619) >>> 0; };
for (let i = 0; i < 6; i++) {
    const s = position(i);
    if (s.winner !== -1) continue;
    const bot = new B.Bot({net: new N.Net(self.QNetWeights), maxIters: 3000, timeMs: 1e9, rand: rng(42 + i)});
    const t0 = performance.now();
    const m = bot.chooseMove(s.clone());
    ms += performance.now() - t0;
    iters += bot.lastStats.iters;
    mix(m);
    const pool = bot.pool, root = bot.prevRootId;
    if (pool && root >= 0) for (let j = pool.nFirst[root], e = j + pool.nLen[root]; j < e; j++) { mix(pool.nMove[j]); mix(pool.nN[j]); }
}
console.log(JSON.stringify({fingerprint: h.toString(16).padStart(8, "0"), iters, ms: Math.round(ms), itersPerSec: Math.round(iters / ms * 1000)}));
