"use strict";
/*
 * Counts every puzzle the app serves today (tactics-page.js loadLabs and loadPublic) by set and board size, and how
 * many of them are distinct by harness/similarity.js. Extra files (not served yet) are counted on top.
 *
 *   node harness/small/census.js [extra.json ...]
 *
 * "Distinct" is counted greedily: a puzzle is new when it scores under the line against every puzzle counted before it.
 * Two lines: 0.95 (similarity.js calls that one puzzle) and 0.65 (the near-copy line the small-board miners use).
 */
const fs = require("node:fs");
const path = require("node:path");
const Similarity = require("../similarity.js");
const {lowPriority} = require("./common.js");

const root = path.resolve(__dirname, "../..");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));

// The set names, read from the app's own loaders so this can't drift from what is served.
function servedSets() {
    const source = fs.readFileSync(path.join(root, "src/js/tactics-page.js"), "utf8");
    const list = name => new RegExp(`async ${name}\\(\\)[\\s\\S]*?\\[((?:"[\\w-]+",?\\s*)+)\\]\\.map`).exec(source)[1];
    const names = text => [...text.matchAll(/"([\w-]+)"/g)].map(m => m[1]);
    return [...new Set([...names(list("loadLabs")).map(n => `puzzles-${n}`), ...names(list("loadPublic"))])];
}

function served() {
    const seen = new Map();
    for (const set of servedSets()) {
        for (const p of read(path.join(root, "src/data", `${set}.json`))) if (!seen.has(p.id)) seen.set(p.id, {...p, set});
    }
    return [...seen.values()];
}

// How many puzzles score under `line` against every earlier counted one.
function distinct(puzzles, lines = [Similarity.SAME, 0.65]) {
    const items = puzzles.map(Similarity.describe);
    return lines.map(line => {
        const kept = [];
        for (const item of items) if (kept.every(other => Similarity.compare(item, other).score < line)) kept.push(item);
        return kept.length;
    });
}

function count(extraFiles = []) {
    const all = served();
    for (const file of extraFiles) {
        const set = path.basename(file, ".json");
        for (const p of read(file)) if (!all.some(q => q.id === p.id)) all.push({...p, set: `${set} (new, not served)`});
    }
    const sets = new Map(), boards = new Map();
    for (const p of all) {
        const size = `${p.board.rows}x${p.board.cols}`;
        if (!sets.has(p.set)) sets.set(p.set, new Map());
        sets.get(p.set).set(size, (sets.get(p.set).get(size) || 0) + 1);
        boards.set(size, (boards.get(size) || 0) + 1);
    }
    return {total: all.length, sets, boards, all};
}

if (require.main === module) {
    lowPriority();
    const extra = process.argv.slice(2);
    const {total, sets, boards, all} = count(extra);
    const show = map => [...map].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ");
    for (const [set, sizes] of sets) console.log(`${set}: ${[...sizes.values()].reduce((a, b) => a + b)} (${show(sizes)})`);
    console.log(`all: ${total} (${show(boards)})`);
    const [same, near] = distinct(all);
    console.log(`distinct at 0.95: ${same}; at 0.65: ${near}`);
    const ideas = new Set(all.filter(p => p.idea).map(p => p.idea));
    console.log(`puzzles with an idea name: ${all.filter(p => p.idea).length}, names: ${ideas.size}`);
}

module.exports = {servedSets, served, distinct, count};
