"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const FourPlayerGame = require("../src/js/game-four.js");

const step = (row, col) => [[row, col], null, null];
const horizontal = (row, col) => [null, [row, col], null];
const vertical = (row, col) => [null, null, [row, col]];
const positions = game => game.board.pawns.map(p => [p.position.row, p.position.col]);
const put = (game, squares) => game.board.pawns.forEach((pawn, i) => {
    const [row, col] = squares[i];
    pawn.position = {row, col};
});
const destinations = game => game.validNextPositions.flatMap((row, r) => row.flatMap((ok, c) => ok ? [[r, c]] : []));

test("four players start at the edge centers with five fences and move clockwise", () => {
    const game = new FourPlayerGame();
    assert.deepEqual(positions(game), [[8, 4], [4, 0], [0, 4], [4, 8]]);
    assert.deepEqual(game.board.pawns.map(p => p.numberOfLeftWalls), [5, 5, 5, 5]);
    assert.deepEqual(destinations(game), [[7, 4], [8, 3], [8, 5]]);
    assert.equal(game.doMove(step(6, 4)), false);
    for (const [i, move] of [step(7, 4), step(4, 1), step(1, 4), step(4, 7)].entries()) {
        assert.equal(game.pawnIndexOfTurn, i);
        assert.equal(game.doMove(move), true);
    }
    assert.equal(game.pawnIndexOfTurn, 0);
});

test("a pawn jumps one neighbor straight, or steps diagonally when the landing is blocked", () => {
    const game = new FourPlayerGame();
    put(game, [[4, 4], [3, 4], [4, 5], [0, 4]]);
    assert.deepEqual(destinations(game), [[2, 4], [4, 3], [4, 6], [5, 4]]);
    put(game, [[4, 4], [3, 4], [2, 4], [3, 5]]);
    assert.deepEqual(destinations(game), [[3, 3], [4, 3], [4, 5], [5, 4]]);
    assert.equal(game.doMove(step(1, 4)), false);
    assert.equal(game.doMove(step(3, 5)), false);
    assert.equal(game.doMove(step(3, 3)), true);
});

test("a fence or the board edge behind an adjacent pawn allows a side-step only through an open edge", () => {
    const game = new FourPlayerGame();
    assert.equal(game.doMove(horizontal(2, 4)), true);
    assert.equal(game.doMove(vertical(2, 3)), true);
    game.turn = 0;
    put(game, [[4, 4], [3, 4], [0, 4], [3, 3]]);
    assert.deepEqual(destinations(game), [[3, 5], [4, 3], [4, 5], [5, 4]]);
    put(game, [[1, 4], [0, 4], [8, 4], [0, 5]]);
    assert.equal(game.validNextPositions[0][3], true);
    assert.equal(game.validNextPositions[0][5], false);
});

test("a fence cannot trap a different player even when both row goals and the other side goal remain reachable", () => {
    const game = new FourPlayerGame();
    assert.equal(game.doMove(horizontal(3, 7)), true);
    assert.equal(game.doMove(horizontal(4, 7)), true);
    const before = FourPlayerGame.clone(game);
    assert.equal(game.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(4, 6), false);
    assert.equal(game.doMove(vertical(4, 6)), false);
    assert.deepEqual(game.board, before.board);
    assert.deepEqual(game.openWays, before.openWays);
    assert.equal(game.turn, before.turn);
    assert.equal(game.doMove(vertical(4, 5)), true);
});

test("crossing, overlapping and sixth fences are illegal, and clones keep independent state", () => {
    const game = new FourPlayerGame();
    assert.equal(game.doMove(horizontal(0, 0)), true);
    assert.equal(game.doMove(horizontal(0, 1)), false);
    assert.equal(game.doMove(vertical(0, 0)), false);
    const first = FourPlayerGame.clone(game);
    for (let count = 1; count < 20; count++) {
        const move = Array.from({length: 64}, (_, n) => [Math.floor(n / 8), n % 8])
            .find(([r, c]) => game.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(r, c));
        assert.ok(move);
        assert.equal(game.doMove(horizontal(...move)), true);
    }
    assert.deepEqual(game.board.pawns.map(p => p.numberOfLeftWalls), [0, 0, 0, 0]);
    assert.equal(game.doMove(vertical(6, 7)), false);
    assert.deepEqual(first.board.pawns.map(p => p.numberOfLeftWalls), [4, 5, 5, 5]);
    assert.equal(first.board.walls.horizontal.flat().filter(Boolean).length, 1);
});

test("any pawn wins immediately on its opposite edge, and King of the Hill uses the center", () => {
    const targets = [[[1, 2], [0, 2]], [[3, 7], [3, 8]], [[7, 2], [8, 2]], [[3, 1], [3, 0]]];
    for (const [i, [from, to]] of targets.entries()) {
        const game = new FourPlayerGame();
        game.turn = i;
        game.pawnOfTurn.position = {row: from[0], col: from[1]};
        assert.equal(game.doMove(step(...to)), true);
        assert.equal(game.winner.index, i);
        assert.equal(game.doMove(horizontal(6, 6)), false);
        const clone = FourPlayerGame.clone(game);
        assert.equal(clone.winner, clone.board.pawns[i]);
    }
    const hill = new FourPlayerGame("local-hill");
    hill.pawnOfTurn.position = {row: 1, col: 2};
    assert.equal(hill.doMove(step(0, 2)), true);
    assert.equal(hill.winner, null);
    hill.pawnOfTurn.position = {row: 4, col: 3};
    assert.equal(hill.doMove(step(4, 4)), true);
    assert.equal(hill.winner.index, 1);
});
