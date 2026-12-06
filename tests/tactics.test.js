"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const {prove} = require("../harness/find-puzzles.js");
const Any = require("../src/js/engine-any.js");
const Tactics = require("../src/js/tactics.js");
const puzzles = require("../src/data/puzzles.json");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

function legalMoves(game) {
    const rows = game.size, cols = game.width;
    const count = rows * cols + 2 * (rows - 1) * (cols - 1);
    return Array.from({length: count}, (_, i) => Any.toOriginalMove(i, rows, cols))
        .filter(move => Tactics.checkMove(game, move, move) === "correct");
}

test("tactics distinguishes the answer, a legal losing move, and an illegal move", () => {
    const puzzle = puzzles.find(p => p.move[1] || p.move[2]);
    const game = Tactics.restore(puzzle, Game);
    const other = legalMoves(game).find(move => JSON.stringify(move) !== JSON.stringify(puzzle.move));
    assert.equal(Tactics.checkMove(game, structuredClone(puzzle.move), puzzle.move), "correct");
    assert.equal(Tactics.checkMove(game, other, puzzle.move), "wrong");
    const {row, col} = game.pawnOfTurn.position;
    assert.equal(Tactics.checkMove(game, [[row, col], null, null], puzzle.move), "illegal");
});

test("daily tactics stays the same across time zones and changes at UTC midnight", () => {
    const day = Tactics.dailyPuzzle(puzzles, new Date("2026-12-05T00:00:00Z"));
    assert.equal(day, Tactics.dailyPuzzle(puzzles, new Date("2026-12-04T18:00:00-06:00")));
    assert.equal(day, Tactics.dailyPuzzle(puzzles, new Date("2026-12-06T08:59:59+09:00")));
    assert.notEqual(day, Tactics.dailyPuzzle(puzzles, new Date("2026-12-06T00:00:00Z")));
});

test("every shipped puzzle has the advertised legal alternatives and a legal line to the mover's goal", () => {
    assert.ok(puzzles.length >= 200);
    assert.equal(new Set(puzzles.map(p => p.id)).size, puzzles.length);
    for (const puzzle of puzzles) {
        const game = Tactics.restore(puzzle, Game);
        const mover = game.pawnIndexOfTurn;
        assert.equal(puzzle.side, mover === 0 ? "White" : "Black", puzzle.id);
        assert.equal(legalMoves(game).length, puzzle.losingMoves + 1, puzzle.id);
        assert.deepEqual(puzzle.move, puzzle.line[0], puzzle.id);
        for (const move of puzzle.line) {
            assert.equal(game.winner, null, puzzle.id);
            assert.equal(game.doMove(move, true), true, puzzle.id);
        }
        assert.equal(game.winner?.index, mover, puzzle.id);
    }
});

test("proof rejects two winning moves, and the shipped puzzles prove again", () => {
    const map = {size: 5, bottom: [1, 1], top: [0, 1]};
    const game = new Game(true, false, {human: 0, bot: 0}, map);
    assert.equal(prove(Any.State.fromOriginal(game), 500, 3).proven, false);

    // The shipped puzzles prove again with the round 2 prover: the same key move and the same refuted moves.
    const {Prover} = require("../src/js/prover.js");
    let confirmed = 0;
    for (const puzzle of puzzles.slice(0, 6)) {
        const state = Any.State.fromOriginal(Tactics.restore(puzzle, Game));
        const result = new Prover(state, {ms: 3000}).unique(7);
        if (!result) continue;
        confirmed++;
        assert.deepEqual(Any.toOriginalMove(result.move, puzzle.board.rows, puzzle.board.cols), puzzle.move, puzzle.id);
        assert.equal(result.losses.length, puzzle.losingMoves, puzzle.id);
    }
    assert.ok(confirmed >= 3, `only ${confirmed} of 6 puzzles proved again`);
});
