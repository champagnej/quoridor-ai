"use strict";
/*
* fence-potential.js: what each side's fences in hand could still add to the other's path, for every position
* in a self-play file (harness/selfplay.js records). An experiment for the evaluator (2026-12-01, after Jason won
* by 7: he split the board into lanes and saved 4 fences that added 12 steps to Expert's path, which the net
* could not see).
*
*   node harness/fence-potential.js <in.bin> <out.bin>
*
* For each record, from the side to move's view, writes 4 bytes:
*   [0] my best single fence: steps it adds to the opponent's path (0 if I have no fences)
*   [1] greedy, with up to 3 of my fences: total steps added
*   [2], [3] the same for the opponent's fences against me
* Greedy and with the pawns standing still, so it is a cheap estimate, not a search. Only fences that cut the
* target's current shortest path can lengthen it, so those are the only ones tried.
*/
globalThis.self = globalThis;
const fs = require("fs"), path = require("path");
const dir = path.join(__dirname, "..", "src", "js");
const Q = require(path.join(dir, "engine.js"));
require(path.join(dir, "endgame.js"));

const N = require(path.join(dir, "neteval.js"));
const RAW = 294, REC = 296;
const fromRaw = N.fromRaw;
const out2 = new Int32Array(2);
// The same code the bot runs at play time (neteval.js fencePotential), so training and play agree.
function potential(s, who, maxFences) { N.fencePotential(s, who, maxFences, out2); return [out2[0], out2[1]]; }

module.exports = { fromRaw, potential };

if (require.main === module) {
    const [inp, out] = process.argv.slice(2);
    const b = fs.readFileSync(inp);
    const n = Math.floor(b.length / REC);
    const res = new Uint8Array(n * 4);
    const t0 = Date.now();
    for (let i = 0; i < n; i++) {
        const raw = b.subarray(i * REC, i * REC + RAW);
        const s = fromRaw(raw);
        const [a1, a3] = potential(s, 0, 3), [b1, b3] = potential(s, 1, 3);
        res[i * 4] = Math.min(a1, 255); res[i * 4 + 1] = Math.min(a3, 255);
        res[i * 4 + 2] = Math.min(b1, 255); res[i * 4 + 3] = Math.min(b3, 255);
        if (i % 50000 === 0 && i) console.error(i + "/" + n, ((Date.now() - t0) / i).toFixed(3) + " ms each");
    }
    fs.writeFileSync(out, res);
    console.error("done", n, "positions in", ((Date.now() - t0) / 1000).toFixed(1) + " s");
}
