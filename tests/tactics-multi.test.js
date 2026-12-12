"use strict";

// The Labs multi-move set (harness/exact9). Uniqueness is proved offline (harness/exact9/verify.js, minutes per
// puzzle); here every stored line must be legal, long enough, and end on the solver's goal. Puzzles where the
// defender holds no fence use two solver fences; where it holds one, they carry the fence trap that makes it matter.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const Tactics = require("../src/js/tactics.js");
const puzzles = require("../src/data/puzzles-multi.json");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

test("every multi-move puzzle asks 3 to 5 moves and its line wins", () => {
    assert.ok(puzzles.length >= 5);
    assert.equal(new Set(puzzles.map(p => p.id)).size, puzzles.length);
    assert.equal(new Set(puzzles.map(p => JSON.stringify(p.position.fences))).size, puzzles.length);
    for (const puzzle of puzzles) {
        const moves = Tactics.forcedCount(puzzle);
        assert.ok(moves >= 3 && moves <= 5, puzzle.id);
        const asked = puzzle.line.slice(0, 2 * moves - 1).filter((_, ply) => ply % 2 === 0);
        if (!puzzle.opponentFences) assert.ok(asked.filter(move => !move[0]).length >= 2, puzzle.id);
        assert.deepEqual(puzzle.move, puzzle.line[0]);
        const {fences, left} = puzzle.position;
        assert.ok(fences.length + left[0] + left[1] <= 20, puzzle.id + " uses more than 20 fences");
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

test("where the defender holds a fence, so does the solver, and a stored fence punishes a tempting move", () => {
    const opposed = puzzles.filter(p => p.position.left[0] && p.position.left[1]);
    assert.ok(opposed.length >= 5);
    const ideas = new Map();
    for (const puzzle of opposed) {
        const {trap, position} = puzzle, side = puzzle.side === "White" ? 0 : 1;
        assert.equal(puzzle.fencesHeld, position.left[side], puzzle.id);
        assert.equal(puzzle.opponentFences, position.left[1 - side], puzzle.id);
        assert.ok(puzzle.thoughtMoves >= 2 && puzzle.idea, puzzle.id);
        ideas.set(puzzle.ideaKind, (ideas.get(puzzle.ideaKind) || 0) + 1);
        assert.ok(trap && !trap.reply[0], puzzle.id + " has no fence reply");
        // The page shows the trap on the turned board when the solver is Black, so check it there too.
        for (const shown of [puzzle, Tactics.orient(puzzle)]) {
            const game = Tactics.restore(shown, Game);
            for (const move of shown.line.slice(0, 2 * (trap.turn - 1))) game.doMove(move, true);
            assert.notDeepEqual(shown.trap.move, shown.line[2 * (trap.turn - 1)], puzzle.id);
            assert.ok(game.doMove(shown.trap.move, true), puzzle.id + " trap move");
            assert.ok(game.doMove(shown.trap.reply, true), puzzle.id + " trap fence");
        }
    }
    for (const [idea, count] of ideas) assert.ok(count <= 3, `${count} puzzles with the idea "${idea}"`);
});
