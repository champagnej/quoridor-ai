"use strict";
// Solves a small map with solve-map.js, reports time and memory, then checks the table against the brute-force
// search in advisor/exact.js on random positions from random games. Any disagreement is printed and fails.
//   node harness/solve-map-check.js <rows> <cols> <fences> [positions] [seed] [map.json]
// With a map file, rows/cols/fences are ignored (use 0 0 0).
const path = require("path"), fs = require("fs");
const Any = require("../src/js/engine-any.js");
const {MapSolution} = require("../src/js/solve-map.js");
const {Solver, WIN, LOSS} = require("./advisor/exact.js");
const {Game} = require("./map-start.js").loadReferee(path.join(__dirname, "../src/js"));

function rng(seed) { return max => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 * max) | 0; }

function run(map, count, seed, cap) {
    const start = Any.State.fromOriginal(new Game(true, false, null, map, 0));
    const t0 = Date.now(), heap0 = process.memoryUsage().arrayBuffers;
    const sol = new MapSolution(start, {cap});
    const est = sol.enumerate();
    sol.solve();
    const ms = Date.now() - t0, mb = (process.memoryUsage().arrayBuffers - heap0) / 1048576;
    const root = sol.probe(start);
    console.log(`${map.size}x${map.width} fences ${map.walls.bottom}/${map.walls.top}: ${est.layouts} layouts, ` +
        `${(est.bytes / 1048576).toFixed(1)} MB table, ${(ms / 1000).toFixed(1)} s, ~${mb.toFixed(0)} MB buffers; ` +
        `first mover ${root.result}${root.plies !== null ? " in " + root.plies : ""}`);
    const rand = rng(seed);
    let checked = 0, unknown = 0, bad = 0, draws = 0;
    for (let g = 0; checked + unknown < count && g < count * 20; g++) {
        const s = start.clone();
        const plies = rand(16);
        for (let i = 0; i < plies && s.winner === -1; i++) {
            const moves = sol.moveValues(s);
            if (!moves.length) break;
            s.play(moves[rand(moves.length)].move);
        }
        if (s.winner !== -1) continue;
        const mine = sol.probe(s);
        const ex = new Solver(s, 22);
        ex.maxNodes = +(process.env.EXACT_NODES || 3e6);     // exact.js work per position; positions past it are skipped
        let v;
        try { v = ex.solve(0); } catch (e) { unknown++; continue; }
        if (v === 0) { unknown++; if (mine.result === "draw") draws++; continue; }
        const want = v === WIN ? "win" : "loss";
        if (mine.result !== want) { bad++; console.log(`DISAGREE game ${g}: table ${mine.result}, exact ${want}`); }
        // The table's best move must keep the result.
        const best = sol.bestMove(s);
        if (best.result !== mine.result || best.plies !== mine.plies) { bad++; console.log(`best move mismatch game ${g}`); }
        checked++;
        if (process.env.VERBOSE) console.log(`  position ${checked}: ${mine.result}${mine.plies !== null ? " in " + mine.plies : ""}, agrees`);
    }
    console.log(`  checked ${checked} positions against exact.js: ${bad} disagreements; ${unknown} unresolved by exact (${draws} table draws)`);
    return bad;
}

if (require.main === module) {
    try { require("os").setPriority(require("os").constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* best effort */ }
    const [rows, cols, fences, count = 200, seed = 7, file] = process.argv.slice(2);
    const map = file ? JSON.parse(fs.readFileSync(file, "utf8"))
        : {size: +rows, width: +cols, bottom: [+rows - 1, (+cols) >> 1], top: [0, (+cols) >> 1], walls: {bottom: +fences, top: +fences}};
    process.exitCode = run(map, +count, +seed, 1024 * 1048576) ? 1 : 0;
}
module.exports = {run};
