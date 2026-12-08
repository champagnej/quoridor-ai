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

test("rectangular custom maps preserve blocked edges and every seat's path during fence checks", () => {
    const QMaps = require("../src/js/maps.js");
    const map = QMaps.clean({players: 4, size: 5, width: 7, bottom: [2, 0], left: [1, 0],
        goals: {bottom: [[2, 6]], left: [[0, 0]], right: [[4, 0]]},
        barriers: [[1, 4], [1, 5], [1, 6], [3, 4], [3, 5], [3, 6]],
        fences: [["h", 3, 1]], walls: {bottom: 2, left: 0, top: 3, right: 4}});
    const game = new FourPlayerGame("local-four", {map});
    assert.equal(game.width, 7);
    assert.deepEqual(positions(game), [[2, 0], [1, 0], [0, 3], [2, 6]]);
    assert.deepEqual(game.board.pawns.map(p => p.numberOfLeftWalls), [2, 0, 3, 4]);
    assert.deepEqual(game.mapFences, [["h", 3, 1]]);
    assert.equal(game.board.walls.horizontal[3][1], true);
    assert.deepEqual(destinations(game), [[0, 0], [2, 1], [3, 0]]);

    const before = FourPlayerGame.clone(game);
    assert.equal(game.doMove(vertical(1, 5)), false, "White and Blue both need this opening");
    assert.deepEqual(game.openWays, before.openWays);
    assert.equal(game.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(1, 3), true);
    assert.deepEqual(game.openWays, before.openWays, "a legal fence preview still leaves the barrier closed");
    const strict = new FourPlayerGame("local-four", {map: {...map, barrierFences: false}});
    assert.equal(strict.doMove(horizontal(1, 3)), false);
    assert.match(QMaps.problem({...map, fences: [...map.fences, ["v", 1, 5]]}), /no path/);
});

test("four-player map links preserve geometry and settings, while old maps stay two-player", () => {
    const QMaps = require("../src/js/maps.js");
    const original = QMaps.clean({size: 6, width: 8, barriers: [[0, 0]], fences: [["h", 1, 2]],
        goals: {bottom: Array.from({length: 7}, (_, c) => [0, c + 1])}});
    const four = QMaps.withPlayers(original, 4);
    assert.equal(four.players, 4);
    assert.deepEqual(FourPlayerGame.sides.map(side => four[side]), [[5, 4], [3, 0], [0, 4], [3, 7]]);
    assert.ok(!four.goals.right.some(([r, c]) => r === 0 && c === 0));
    assert.equal(QMaps.problem(four), null);
    const map = QMaps.clean({...four, left: [3, 1], goals: {...four.goals, left: [[4, 7], [3, 7]]},
        walls: {...four.walls, left: 0, right: 100}, barrierFences: false});
    assert.deepEqual(QMaps.fromHash("#map=" + QMaps.encode(map)), map);
    assert.equal(QMaps.findIdentical([map], {...map, goals: {...map.goals, left: [[3, 7], [4, 7]]}}), 0);
    assert.deepEqual(QMaps.rotate(QMaps.rotate(map)), map);
    const resized = QMaps.resize(map, 7, 9);
    assert.deepEqual(resized.left, [3, 1]);
    assert.deepEqual(resized.goals.left, map.goals.left);
    assert.equal(resized.goals.right.length, 6);
    assert.equal(QMaps.decode(QMaps.encode(original)).players, undefined);
    assert.equal(QMaps.withPlayers(map, 2).left, undefined);
});

test("fourModeMap builds Standard, Center and Escape with scaled fence defaults", () => {
    const QMaps = require("../src/js/maps.js");
    assert.equal(QMaps.fourModeMap("standard", 9, 9), null);
    assert.equal(QMaps.fourModeMap("standard", 9, 9, 5), null);
    const std8 = QMaps.fourModeMap("standard", 9, 9, 8);
    assert.equal(std8.players, 4);
    assert.equal(std8.walls.bottom, 8);
    assert.equal(QMaps.defaultWalls(5, 5, 4), 3);
    assert.equal(QMaps.defaultWalls(9, 9, 4), 5);
    assert.equal(QMaps.defaultWalls(13, 13, 4), 8);
    assert.equal(QMaps.defaultWalls(19, 19, 4), 10);

    const std13 = QMaps.fourModeMap("standard", 13, 13);
    assert.equal(std13.walls.left, 8);
    assert.equal(QMaps.problem(std13), null);

    const center = QMaps.fourModeMap("center", 9, 9);
    assert.equal(center.players, 4);
    for (const side of FourPlayerGame.sides) {
        assert.deepEqual(center.goals[side], [[4, 4]]);
        assert.equal(center.walls[side], 5);
    }
    assert.equal(QMaps.problem(center), null);

    const escape = QMaps.fourModeMap("escape", 12, 12);
    assert.equal(escape.players, 4);
    assert.deepEqual(escape.bottom, [6, 6]);
    assert.equal(escape.goals.bottom.length, 44);
    assert.equal(escape.walls.top, 7);
    assert.equal(QMaps.problem(escape), null);
});

test("switching the number of seats preserves White and Black's edits", () => {
    const QMaps = require("../src/js/maps.js");
    const two = QMaps.clean({size: 9, width: 11, bottom: [4, 0], top: [4, 10],
        goals: {bottom: [[1, 2]], top: [[6, 7], [8, 5]]}, walls: {bottom: 3, top: 0},
        barriers: [[3, 0]], fences: [["h", 1, 5]]});
    const four = QMaps.withPlayers(two, 4);
    assert.ok(four.left[1] === 0 && four.left[0] !== 4, "Green gets a free square on its home edge");
    assert.ok(four.right[1] === 10 && four.right[0] !== 4, "Blue gets a free square on its home edge");
    assert.equal(four.walls.left, QMaps.defaultWalls(9, 11, 4));
    assert.equal(four.goals.right.length, 8, "Blue's default goals skip barriers");
    assert.equal(QMaps.problem(four), null);
    assert.deepEqual(QMaps.withPlayers(four, 2), two);
});

test("an unlimited four-player seat can place a 101st legal fence", () => {
    const QMaps = require("../src/js/maps.js");
    const game = new FourPlayerGame("local-four", {map: QMaps.fourModeMap("standard", 19, 19, 100)});
    for (let i = 0; i < 101; i++) {
        const offset = i % 2;
        assert.equal(game.doMove(horizontal(Math.floor(i / 8), 2 * (i % 8))), true, "fence " + (i + 1));
        assert.equal(game.doMove(step(9, 1 - offset)), true);
        assert.equal(game.doMove(step(0, 10 - offset)), true);
        assert.equal(game.doMove(step(9, 17 + offset)), true);
    }
    assert.equal(game.pawnOfTurn.numberOfLeftWalls, 100);
});

test("batch fence targets match individual checks across turns, barriers and blocked paths", () => {
    const QMaps = require("../src/js/maps.js");
    const map = QMaps.clean({players: 4, size: 5, width: 7, bottom: [2, 0], left: [1, 0],
        goals: {bottom: [[2, 6]], left: [[0, 0]], right: [[4, 0]]},
        barriers: [[1, 4], [1, 5], [1, 6], [3, 4], [3, 5], [3, 6]],
        fences: [["h", 3, 1]], walls: {bottom: 2, left: 0, top: 3, right: 4}});
    const game = new FourPlayerGame("local-four", {map});
    for (let turn = 0; turn < 12 && !game.winner; turn++) {
        const before = FourPlayerGame.clone(game).openWays;
        const expected = {
            horizontal: game.validNextWalls.horizontal.map((row, r) =>
                row.map((_, c) => game.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(r, c))),
            vertical: game.validNextWalls.vertical.map((row, r) =>
                row.map((_, c) => game.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(r, c)))
        };
        assert.deepEqual(game.legalFenceTargets, expected);
        assert.deepEqual(game.openWays, before);
        const fence = expected.horizontal.flat().lastIndexOf(true);
        const [target] = destinations(game);
        assert.equal(game.doMove(fence >= 0 && turn % 2 === 0
            ? horizontal(Math.floor(fence / 6), fence % 6)
            : target ? step(...target) : [null, null, null]), true);
    }
});

test("the opening of a 19x19 board validates every fence with far fewer path searches", () => {
    const QMaps = require("../src/js/maps.js");
    const game = new FourPlayerGame("local-four", {map: QMaps.fourModeMap("standard", 19)});
    const hasPath = game._hasPath.bind(game);
    let searches = 0;
    game._hasPath = (...args) => { searches++; return hasPath(...args); };
    const {horizontal, vertical} = game.legalFenceTargets;
    assert.equal([...horizontal.flat(), ...vertical.flat()].filter(Boolean).length, 648);
    assert.ok(searches < 200, "path searches: " + searches);
});
