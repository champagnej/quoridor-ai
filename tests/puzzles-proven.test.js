"use strict";

// Only fully proven puzzles are kept (night-briefs/RULES.md, Tactics, 12/11). This holds every set the Tactics page can
// serve, Labs and public, and every other puzzle file in src/data, to that rule.
//   - Multi-move sets carry verification "proven" and no engine flag.
//   - The one-move set (puzzles.json) has no verification field. It is built by harness/prove-puzzles.js, which keeps a
//     position only when src/js/prover.js proves the key move wins and every other legal move loses (Prover.unique,
//     an exact search, no engine pick). Every entry stores that proof's numbers: losingMoves (all other legal moves)
//     and winIn. The test below checks they are there, since it can't re-run the minutes-long proof.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {unprovenReason} = require("../harness/require-proven.js");

const dataDir = path.resolve(__dirname, "../src/data");
const ONE_MOVE = "puzzles";

// The sets tactics-page.js loads, read from its loadLabs and loadPublic.
function servedSets() {
    const source = fs.readFileSync(path.resolve(__dirname, "../src/js/tactics-page.js"), "utf8");
    const labs = /async loadLabs\(\)[\s\S]*?\[((?:"[\w-]+",?\s*)+)\]\.map/.exec(source);
    const pub = /async loadPublic\(\)[\s\S]*?\[((?:"[\w-]+",?\s*)+)\]\.map/.exec(source);
    assert.ok(labs && pub, "loadLabs and loadPublic still list their sets as string arrays");
    const names = text => [...text.matchAll(/"([\w-]+)"/g)].map(m => m[1]);
    return [...names(labs[1]).map(n => `puzzles-${n}`), ...names(pub[1])];
}

function assertProvenSet(name) {
    const puzzles = JSON.parse(fs.readFileSync(path.join(dataDir, `${name}.json`), "utf8"));
    for (const p of puzzles) {
        if (name === ONE_MOVE) {
            assert.equal(p.verification, undefined, p.id);
            assert.ok(!p.engine, p.id);
            assert.ok(p.losingMoves >= 1 && p.winIn >= 1 && p.plies >= 1, `${p.id} has no stored proof numbers`);
        } else {
            assert.equal(unprovenReason(p), null, `${name}: ${p.id}`);
        }
    }
    return puzzles.length;
}

test("every puzzle in every set the Tactics page serves is proven", () => {
    const sets = servedSets();
    assert.ok(sets.includes(ONE_MOVE) && sets.includes("puzzles-multi") && sets.includes("puzzles-calc"), sets.join());
    let total = 0;
    for (const name of new Set(sets)) total += assertProvenSet(name);
    assert.ok(total > 300, `only ${total} puzzles checked`);
});

test("every other puzzle file in src/data is proven too, so wiring one in later cannot add an unproven puzzle", () => {
    const files = fs.readdirSync(dataDir).filter(f => /^puzzles.*\.json$/.test(f)).map(f => f.replace(/\.json$/, ""));
    // puzzles-round1.json is the older one-move set (no verification field, not served by any page).
    for (const name of files.filter(f => f !== "puzzles-round1")) assertProvenSet(name);
});

test("the unproven check rejects an engine pick and a checked pick", () => {
    assert.equal(unprovenReason({verification: "proven"}), null);
    assert.ok(unprovenReason({verification: "engine search", engine: true}));
    assert.ok(unprovenReason({verification: "checked"}));
    assert.ok(unprovenReason({verification: "proven", engine: true}));
    assert.ok(unprovenReason({}));
});
