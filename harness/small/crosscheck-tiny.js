"use strict";
/*
 * A second opinion on the small-board set from an independent prover: every asked turn of every puzzle goes to a
 * prover.js (its own search and rules, no tables shared with best-line.js). "unknown" is a time or depth limit, never
 * a refutation. A "wrong" row would mean the two disagree about the only winning move.
 *
 *   node harness/small/crosscheck-tiny.js [path/to/prover.js] [ms per turn] [puzzles.json]
 *
 * The first run (2026-12-12) used the prover of branch night-prover (commit b9ec0db), copied to a temp folder.
 */
const path = require("node:path");
const C = require("./common.js");

const root = path.resolve(__dirname, "../..");
const [proverFile = path.join(root, "src/js/prover.js"), ms = "5000",
    file = path.join(root, "src/data/puzzles-small-search.json")] = process.argv.slice(2);
const {Prover, SCHEDULE} = require(path.resolve(proverFile));
// prover.js stops at 7 plies; these wins run longer, so this run hands the same search deeper steps (as redo-hard.js).
const DEPTH = 41;
for (let d = 9; d <= DEPTH; d += 2) SCHEDULE.push([d, 3], [d, 8], [d, Infinity]);

C.lowPriority();
const puzzles = require(path.resolve(file));
const code = (p, move) => C.Any.fromOriginalMove(move, p.board.rows, p.board.cols);
let confirmed = 0, unknown = 0, wrong = 0, whole = 0;
for (const p of puzzles) {
    const at = C.Any.State.fromOriginal(C.Tactics.restore(p, C.Game));
    let all = true;
    for (let ply = 0; ply < 2 * p.forcedMoves - 1; ply++) {
        const move = code(p, p.line[ply]);
        if (ply % 2 === 0) {
            const proof = new Prover(at.clone(), {ms: +ms}).unique(DEPTH);
            if (!proof) { unknown++; all = false; }
            else if (proof.move === move) confirmed++;
            else { wrong++; all = false; console.log("WRONG", p.id, "ply", ply); }
        }
        at.play(move);
    }
    if (all) whole++;
}
console.log(`asked turns: ${confirmed} confirmed, ${unknown} unknown, ${wrong} wrong; ` +
    `puzzles fully confirmed: ${whole} of ${puzzles.length}`);
if (wrong) process.exitCode = 1;
