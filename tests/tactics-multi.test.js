"use strict";

// The Labs multi-move set (harness/exact9). Uniqueness is proved offline (harness/exact9/verify.js, minutes per
// puzzle); here every stored line must be legal, long enough, use two fences, and end on the solver's goal.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const Tactics = require("../src/js/tactics.js");
const puzzles = require("../src/data/puzzles-multi.json");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

test("every multi-move puzzle asks 3 to 5 moves, three needing thought, with two fences, and its line wins", () => {
    assert.ok(puzzles.length >= 5);
    assert.equal(new Set(puzzles.map(p => p.id)).size, puzzles.length);
    assert.equal(new Set(puzzles.map(p => JSON.stringify(p.position.fences))).size, puzzles.length);
    for (const puzzle of puzzles) {
        const moves = Tactics.forcedCount(puzzle);
        assert.ok(moves >= 3 && moves <= 5, puzzle.id);
        const asked = puzzle.line.slice(0, 2 * moves - 1).filter((_, ply) => ply % 2 === 0);
        assert.ok(asked.filter(move => !move[0]).length >= 2, puzzle.id);
        assert.deepEqual(puzzle.move, puzzle.line[0]);
        assert.ok(puzzle.thoughtMoves >= 3 && puzzle.thoughtMoves <= moves, puzzle.id);
        assert.ok(puzzle.idea && puzzle.ideaKind, puzzle.id);
        assert.ok(puzzle.rating >= 1000 && puzzle.rating <= 2000, puzzle.id);
        const {position} = puzzle;
        assert.ok(position.fences.length + position.left[0] + position.left[1] <= 20, puzzle.id);
        for (const shown of [puzzle, Tactics.orient(puzzle)]) {
            const game = Tactics.restore(shown, Game);
            const solver = game.turn % 2;
            shown.line.forEach((move, ply) => {
                assert.equal(Tactics.checkMove(game, move, move), "correct", `${puzzle.id} ply ${ply}`);
                assert.equal(Tactics.isSolvedAt(shown, ply + 1), ply + 1 >= 2 * moves - 1);
                game.doMove(move, true);
            });
            assert.equal(game.winner?.index, solver, puzzle.id);
        }
    }
});
