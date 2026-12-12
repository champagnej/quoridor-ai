"use strict";
/*
* Builds src/data/puzzle-spacing.json: which Labs puzzles are too alike to serve close together.
*
* A pair is listed when its idea score (harness/similarity.js: key moves, motif tags, line shape, tempo margin) is at
* least THRESHOLD, or when both carry the same named idea. The phone never computes this; it reads the pairs.
* Rerun after the Labs puzzle files change:  node harness/build-spacing.js
* (tests/spacing.test.js fails when the file no longer matches the files.)
*
* File format: {"threshold", "ids": [puzzle ids], "pairs": [a, b, a, b, ...]} with a, b positions in ids.
*/
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Similarity = require("./similarity.js");

const DATA = path.resolve(__dirname, "../src/data");
const OUT = path.join(DATA, "puzzle-spacing.json");
// His calibration (docs/puzzle-similarity.md): 0.95 and up is one puzzle. The nearest neighbours of his favourites,
// which share the first move or 3-4 motifs, sit at an idea score of 0.50-0.54. Pairs that differ in kind of first
// move and share only 2 motifs sit at 0.33 and under. 0.50 is the lowest score that still reads as the same idea.
const THRESHOLD = 0.5;

// The sets the Labs page serves (loadLabs in src/js/tactics-page.js; a test holds the two lists equal).
const LABS_SETS = ["calc", "hard", "small-hard", "multi"];

// What the Labs page serves, in the order it loads them (a labs override replaces the fields it names).
function labsPuzzles() {
    const seen = new Set(), out = [];
    for (const set of LABS_SETS) {
        for (const p of JSON.parse(fs.readFileSync(path.join(DATA, `puzzles-${set}.json`), "utf8"))) {
            const puzzle = p.labs ? {...p, ...p.labs} : p;
            if (!seen.has(puzzle.id)) { seen.add(puzzle.id); out.push(puzzle); }
        }
    }
    return out;
}

// `rows` limits the work to those positions in `puzzles` (every pair that has one of them), for the freshness test.
function build(puzzles, {rows = null, threshold = THRESHOLD} = {}) {
    const items = puzzles.map(p => Similarity.describe(p));
    const pairs = [];
    for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
            if (rows && !rows.includes(i) && !rows.includes(j)) continue;
            const sameName = puzzles[i].idea && puzzles[i].idea === puzzles[j].idea;
            if (sameName || Similarity.compare(items[i], items[j]).idea >= threshold) pairs.push(i, j);
        }
    }
    return {threshold, ids: puzzles.map(p => p.id), pairs};
}

module.exports = {THRESHOLD, LABS_SETS, labsPuzzles, build, OUT};

if (require.main === module) {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* not allowed here */ }
    const data = build(labsPuzzles());
    // Lines of 20 pairs keep the file small and the diffs readable.
    const lines = [];
    for (let i = 0; i < data.pairs.length; i += 40) lines.push(data.pairs.slice(i, i + 40).join(","));
    fs.writeFileSync(OUT, `{"threshold":${data.threshold},\n"ids":${JSON.stringify(data.ids)},\n"pairs":[\n${lines.join(",\n")}\n]}\n`);
    console.log(`${data.ids.length} puzzles, ${data.pairs.length / 2} similar pairs -> ${path.relative(process.cwd(), OUT)}`);
}
