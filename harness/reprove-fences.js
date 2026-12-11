"use strict";

// Re-proves the "checked" puzzles in src/data/puzzles-fences.json with src/js/prover.js (Prover.unique at every turn the
// solver is asked, the stored defender replies in between). A puzzle it proves is relabelled "proven". One it can't
// prove is removed, so the file holds only proven puzzles.
//   node harness/reprove-fences.js [--file src/data/puzzles-fences.json] [--ms 60000] [--write]
// Without --write it only reports.
const fs = require("node:fs");
const path = require("node:path");
const {parseArgs} = require("node:util");
const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const Tactics = require(path.join(dir, "tactics.js"));
const {Prover} = require(path.join(dir, "prover.js"));
const {Game} = require("./map-start.js").loadReferee(dir);

// True when the solver's move is the only winning move at every asked turn of the stored line.
function proveLine(p, ms) {
    const code = move => Any.fromOriginalMove(move, p.board.rows, p.board.cols);
    const state = Any.State.fromOriginal(Tactics.restore(p, Game));
    const me = state.toMove;
    for (let ply = 0; ply < p.line.length; ply++) {
        if (state.winner !== -1) break;
        const move = code(p.line[ply]);
        if (state.toMove === me && ply < 2 * p.forcedMoves - 1) {
            const proof = new Prover(state, {ms}).unique(7);
            if (!proof || proof.move !== move) return `ply ${ply}: ${proof ? "a different move is the proven one" : "not proven to be the only win (a second winning move, or past the prover's depth or time)"}`;
        }
        state.play(move);
    }
    return state.winner === me ? null : "the line does not end in a win for the solver";
}

if (require.main === module) {
    const {values: args} = parseArgs({options: {
        file: {type: "string", default: path.resolve(__dirname, "../src/data/puzzles-fences.json")},
        ms: {type: "string", default: "60000"}, write: {type: "boolean", default: false}}});
    const puzzles = JSON.parse(fs.readFileSync(args.file, "utf8"));
    const kept = [], removed = [];
    for (const p of puzzles) {
        if (p.verification === "proven") { kept.push(p); continue; }
        const started = Date.now();
        const why = proveLine(p, Number(args.ms));
        console.log(`${p.id} ${p.board.rows}x${p.board.cols}: ${why ? "REMOVE (" + why + ")" : "PROVEN"} ${Date.now() - started} ms`);
        if (why) { removed.push(p.id); continue; }
        p.verification = "proven";
        p.checkBudget = null;
        p.forcedRule = "reproved-unique";
        p.themes = (p.themes ?? []).map(t => t === "checked" ? "proven" : t);
        kept.push(p);
    }
    console.log(`${puzzles.length - kept.length} removed, ${kept.length} kept; removed: ${removed.join(", ") || "none"}`);
    if (args.write) fs.writeFileSync(args.file, "[\n" + kept.map(p => "  " + JSON.stringify(p)).join(",\n") + "\n]\n");
}

module.exports = {proveLine};
