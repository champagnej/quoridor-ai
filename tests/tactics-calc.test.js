"use strict";

// The Labs calculation set (harness/calc-puzzles.js). Uniqueness is proved offline; here every line must be legal
// both ways up, ask two or more moves and end with the solver on its goal.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const Tactics = require("../src/js/tactics.js");
const puzzles = require("../src/data/puzzles-calc.json");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

test("every calculation puzzle asks two or more moves and its line wins", () => {
    assert.ok(puzzles.length >= 1);
    assert.equal(new Set(puzzles.map(p => p.id)).size, puzzles.length);
    for (const puzzle of puzzles) {
        const moves = Tactics.forcedCount(puzzle);
        assert.ok(moves >= 2 && puzzle.line.length >= 2 * moves - 1, puzzle.id);
        assert.deepEqual(puzzle.move, puzzle.line[0]);
        for (const shown of [puzzle, Tactics.orient(puzzle)]) {
            const game = Tactics.restore(shown, Game);
            const solver = game.turn % 2;
            shown.line.forEach((move, ply) => {
                assert.equal(Tactics.checkMove(game, move, move), "correct", `${puzzle.id} ply ${ply}`);
                game.doMove(move, true);
            });
            assert.equal(game.winner?.index, solver, puzzle.id);
        }
    }
});
