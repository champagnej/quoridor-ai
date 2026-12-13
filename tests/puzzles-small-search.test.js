"use strict";
// The mined small-board set, served in Labs Tactics only. These hold every puzzle in it to the Tactics rules in RULES.md.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../harness/small/common.js");
const {assertProven, assertPlayable} = require("../harness/small/assert-proven.js");
const {NEAR} = require("../harness/small/build.js");
const {ideaOf} = require("../harness/small/ideas-tiny.js");
const {views, editDistance, embedDistance} = require("../harness/small/tiny.js");
const {served} = require("../harness/small/census.js");
const {unprovenReason} = require("../harness/require-proven.js");
const {positionKey, solverKey} = require("../harness/redo-hard.js");
const Similarity = require("../harness/similarity.js");
const {cost} = require("../src/js/best-line.js");
const puzzles = require("../src/data/puzzles-small-search.json");

// Proving all of them takes many minutes, so this proves the cheapest and tests/slow/ proves every one.
const QUICK = 1e6;      // best-line.js cost(): positions in the tables

test("small search puzzles: the quick ones are proven, and every stored line is playable", () => {
    let proven = 0;
    for (const p of puzzles) {
        assert.equal(unprovenReason(p), null, p.id);
        assertPlayable(p);
        if (cost(C.Any.State.fromOriginal(C.Tactics.restore(p, C.Game))) > QUICK) continue;
        assertProven(p, {winTie: 1});
        proven++;
    }
    assert.ok(proven >= 20, `only ${proven} quick puzzles`);
});

test("small search puzzles: small boards, both sides hold a fence, two or more moves, at most 2 per named idea", () => {
    const ideas = new Map(), ids = new Set();
    for (const p of puzzles) {
        const {rows, cols} = p.board, {fences, fixed, left} = p.position;
        assert.ok([rows, cols].every(n => n >= 5 && n <= 7), p.id);
        assert.ok(left.every(n => n >= 1), p.id);
        assert.ok(fences.length + fixed.length + left[0] + left[1] <= 20, p.id);
        assert.ok(p.forcedMoves >= 2, p.id);
        assert.ok(p.rating >= 100 && p.difficulty >= 1 && p.uniqueness > 0, p.id);
        assert.equal(p.idea, ideaOf(p), p.id);
        ideas.set(p.idea, (ideas.get(p.idea) || 0) + 1);
        assert.ok(ideas.get(p.idea) <= 2, `${p.id}: third "${p.idea}"`);
        assert.ok(!ids.has(p.id), p.id);
        ids.add(p.id);
    }
});

test("small search puzzles: no copy of a served puzzle or of each other", () => {
    const ids = new Set(puzzles.map(p => p.id));
    // Once this set is wired into the app, served() lists it too.
    const live = served().filter(p => !ids.has(p.id));
    const positions = new Set(live.map(positionKey));
    const keys = new Set(live.filter(p => p.forcedMoves > 1).map(solverKey));
    const items = live.map(Similarity.describe);
    const boards = live.map(p => views(p)[0]);
    const layouts = new Set();
    // Opus check (12/12): the same asked moves but the last, on any board, is an edited copy too.
    const lines = live.filter(p => p.forcedMoves > 1).map(p => ({id: p.id, moves: solverKey(p).split(" ")}));
    for (const p of puzzles) {
        assert.ok(!positions.has(positionKey(p)), `${p.id}: position`);
        assert.ok(!keys.has(solverKey(p)), `${p.id}: asked moves`);
        const moves = solverKey(p).split(" ");
        for (const other of lines) {
            let same = 0;
            while (same < moves.length && moves[same] === other.moves[same]) same++;
            assert.ok(same < 4 || same < Math.min(moves.length, other.moves.length) - 1, `${p.id}: ${other.id}'s asked moves but the last`);
        }
        lines.push({id: p.id, moves});
        positions.add(positionKey(p));
        keys.add(solverKey(p));

        const both = views(p), layout = view => `${view.size}:${[...view.fences].sort().join("")}`;
        assert.ok(!layouts.has(layout(both[0])), `${p.id}: fence layout used twice`);
        layouts.add(layout(both[0])).add(layout(both[1]));
        for (const other of boards) {
            assert.ok(both.every(view => embedDistance(view, other) > 2 && embedDistance(other, view) > 2),
                `${p.id}: a position from another board size`);
            if (other.size !== both[0].size) continue;
            assert.ok(both.every(view => editDistance(view, other) > 2), `${p.id}: an edited position`);
        }
        boards.push(both[0]);

        const item = Similarity.describe(p);
        for (const other of items) {
            const {score} = Similarity.compare(item, other);
            assert.ok(score < NEAR, `${p.id} is like ${other.id}: ${score.toFixed(2)}`);
        }
        items.push(item);
    }
});
