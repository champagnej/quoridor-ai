"use strict";
/*
 * The numbers for docs/puzzles-small-search.md: the small-search set by board, idea, bot level and length, its
 * strongest puzzles, and the library total.
 *
 *   node harness/small/report-tiny.js [work-dir]     work-dir adds tiny.js's cut and cap counts
 */
const fs = require("node:fs");
const path = require("node:path");
const {lowPriority} = require("./common.js");
const {count, distinct} = require("./census.js");

const file = path.resolve(__dirname, "../../src/data/puzzles-small-search.json");

lowPriority();
const puzzles = require(file);
const table = key => {
    const out = new Map();
    for (const p of puzzles) out.set(key(p), (out.get(key(p)) || 0) + 1);
    return [...out].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
};
const show = list => list.map(([k, n]) => `${k} ${n}`).join(", ");

console.log("puzzles", puzzles.length);
console.log("board:", show(table(p => `${p.board.rows}x${p.board.cols}`)));
console.log("difficulty:", show(table(p => `${p.difficulty} ${p.botLevel}`)));
console.log("asked moves:", show(table(p => p.forcedMoves)));
console.log("fences in hand:", show(table(p => p.position.left.join("-"))));
console.log("first move:", show(table(p => p.move[0] ? "pawn" : "fence")));
console.log("source:", show(table(p => p.source.kind)));
console.log("ideas", table(p => p.idea).length);
for (const [idea, n] of table(p => p.idea)) console.log(`| ${idea} | ${n} |`);
const ratings = puzzles.map(p => p.rating);
console.log("rating", Math.min(...ratings), "to", Math.max(...ratings));
console.log("closest pair score", Math.max(...puzzles.map(p => p.nearest.score)));

// Strongest first: a bot level that misses it, then rating, then how unlike everything else it is.
console.log("strongest:");
for (const p of [...puzzles].sort((a, b) => b.difficulty - a.difficulty || b.rating - a.rating ||
    b.uniqueness - a.uniqueness).slice(0, 12)) {
    console.log(p.id, p.idea, `${p.board.rows}x${p.board.cols}`, "asked", p.forcedMoves, "win in", p.winIn, "losing",
        p.losingMoves, "rating", p.rating, p.botLevel, "uniq", p.uniqueness);
}

const {total, boards, all} = count([file]);
const [same, near] = distinct(all);
console.log("library", total, "by board:", show([...boards].sort((a, b) => b[1] - a[1])));
console.log("library distinct at 0.95:", same, "at 0.65:", near);

if (process.argv[2]) {
    const {byCap, before, total: candidates, cuts, candidateIdeas} =
        JSON.parse(fs.readFileSync(path.join(process.argv[2], "selection.json"), "utf8"));
    console.log("candidates", candidates, "ideas among them", candidateIdeas, "kept before this run", before);
    console.log("added by cap:", JSON.stringify(byCap));
    console.log("cuts:", JSON.stringify(cuts, null, 1));
}
