"use strict";
// The small-board hard set (5x5 to 7x7). Not loaded by the app yet. These hold it to the Tactics rules.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../harness/small/common.js");
const {assertProven, assertPlayable} = require("../harness/small/assert-proven.js");
const {cost} = require("../src/js/best-line.js");
const {compare} = require("../harness/small/check-fast-line.js");
const {NEAR, livePuzzles} = require("../harness/small/build.js");
const {positionKey, solverKey} = require("../harness/redo-hard.js");
const Similarity = require("../harness/similarity.js");
const puzzles = require("../src/data/puzzles-small-hard.json");

// Proving all of them takes minutes, so this proves the cheapest (about 20 s) and tests/slow/ proves every one.
const QUICK = 25e6;      // best-line.js cost(): positions in the tables

test("small hard puzzles: the fast table builder gives the app's best-line.js answers", () => {
    assert.equal(compare(27).checked, 27);
});

test("small hard puzzles: the quick ones are proven, and every stored line is playable", () => {
    let proven = 0;
    for (const p of puzzles) {
        assertPlayable(p);
        if (cost(C.Any.State.fromOriginal(C.Tactics.restore(p, C.Game))) > QUICK) continue;
        assertProven(p);
        proven++;
    }
    assert.ok(proven >= 8, `only ${proven} quick puzzles`);
});

test("small hard puzzles: 5x5 to 7x7, both sides hold a fence, two or more moves, at most 2 per idea", () => {
    const ideas = new Map(), ids = new Set();
    for (const p of puzzles) {
        const {rows, cols} = p.board, {fences, fixed, left} = p.position;
        assert.ok([rows, cols].every(n => n >= 5 && n <= 7), p.id);
        assert.ok(left.every(n => n >= 1), p.id);
        assert.ok(fences.length + fixed.length + left[0] + left[1] <= 20, p.id);
        assert.ok(p.forcedMoves >= 2, p.id);
        assert.ok(p.idea && p.rating >= 100 && p.difficulty >= 1 && p.uniqueness > 0, p.id);
        assert.ok(["Novice", "Average", "Good"].some(level => p.firstMove[level] <= 2),
            `${p.id}: the Good bot or a weaker one misses the first move`);
        ideas.set(p.idea, (ideas.get(p.idea) || 0) + 1);
        assert.ok(ideas.get(p.idea) <= 2, `${p.id}: third "${p.idea}"`);
        assert.ok(!ids.has(p.id), p.id);
        ids.add(p.id);
    }
    // Two puzzles from one self-play game would share most of their fences and look alike.
    const games = puzzles.map(p => p.source.game.split("-")[1]);
    assert.equal(new Set(games).size, games.length);
});

test("small hard puzzles: no copy of a live puzzle or of each other", () => {
    const live = livePuzzles();
    const positions = new Set(live.map(positionKey));
    const keys = new Set(live.filter(p => p.forcedMoves > 1).map(solverKey));
    const items = live.map(Similarity.describe);
    for (const p of puzzles) {
        assert.ok(!positions.has(positionKey(p)), `${p.id}: position`);
        assert.ok(!keys.has(solverKey(p)), `${p.id}: asked moves`);
        positions.add(positionKey(p));
        keys.add(solverKey(p));
        const item = Similarity.describe(p);
        for (const other of items) {
            const {score} = Similarity.compare(item, other);
            assert.ok(score < NEAR, `${p.id} is like ${other.id}: ${score.toFixed(2)}`);
        }
        items.push(item);
    }
});
