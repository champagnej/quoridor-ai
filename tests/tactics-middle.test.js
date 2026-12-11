"use strict";

// The middlegame set (harness/midgame-puzzles.js). It is empty since 12/11: its two puzzles were engine picks, not proven,
// and Labs Tactics does not load it until it holds proven puzzles. Any puzzle added must be legal both ways up, ask two
// or more moves, keep fences in both hands, and be proven (tests/puzzles-proven.test.js holds every set to that).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const Tactics = require("../src/js/tactics.js");
const puzzles = require("../src/data/puzzles-middle.json");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

test("every middlegame puzzle is a legal multi-move line with fences on both sides", () => {
    assert.equal(new Set(puzzles.map(p => p.id)).size, puzzles.length);
    for (const puzzle of puzzles) {
        const moves = Tactics.forcedCount(puzzle);
        assert.ok(moves >= 2, puzzle.id);
        assert.ok(puzzle.line.length >= 2 * moves - 1, puzzle.id);
        assert.ok(!puzzle.engine && puzzle.verification === "proven", puzzle.id);
        assert.ok(puzzle.board.rows >= 9 && puzzle.board.cols >= 9, puzzle.id);
        assert.ok(puzzle.position.left.every(n => n >= 3), puzzle.id);
        assert.deepEqual(puzzle.move, puzzle.line[0]);
        assert.equal(Tactics.puzzleRating(puzzle), puzzle.rating);
        for (const shown of [puzzle, Tactics.orient(puzzle)]) {
            const game = Tactics.restore(shown, Game);
            shown.line.forEach((move, ply) => {
                assert.equal(Tactics.checkMove(game, move, move), "correct", `${puzzle.id} ply ${ply}`);
                game.doMove(move, true);
            });
        }
    }
});

test("Labs Tactics does not load the empty middlegame set, and a link to a removed middlegame puzzle is just not found", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "../src/js/tactics-page.js"), "utf8");
    if (puzzles.length === 0) assert.ok(!/loadLabs\(\)[\s\S]*?\["[^\]]*"middle"/.test(source));
    const removed = ["mid-2026-12-04T01-56-53-128Z-qg9w:10", "mid-self-22:21"];
    for (const id of removed) assert.ok(!puzzles.some(p => p.id === id), id);
});
