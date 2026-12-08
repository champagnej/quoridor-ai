"use strict";

// The Labs middlegame set (harness/midgame-puzzles.js). The search checks run offline and take minutes a puzzle;
// here every stored line must be legal both ways up, ask two or more moves, and keep fences in both hands.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const Tactics = require("../src/js/tactics.js");
const puzzles = require("../src/data/puzzles-middle.json");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

test("every middlegame puzzle is a legal multi-move line with fences on both sides", () => {
    assert.ok(puzzles.length >= 1);
    assert.equal(new Set(puzzles.map(p => p.id)).size, puzzles.length);
    for (const puzzle of puzzles) {
        const moves = Tactics.forcedCount(puzzle);
        assert.ok(moves >= 2, puzzle.id);
        assert.ok(puzzle.line.length >= 2 * moves - 1, puzzle.id);
        assert.ok(puzzle.engine && puzzle.verification === "engine search", puzzle.id);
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
