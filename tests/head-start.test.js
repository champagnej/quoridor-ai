"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const Q = require("../src/js/engine.js");
const {Bot} = require("../src/js/bot.js");
const A = require("../src/js/analysis.js");

const storage = new Map();
const ctx = vm.createContext({
    navigator: {userAgent: "test"},
    localStorage: {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)}
});
const src = path.join(__dirname, "..", "src", "js");
for (const file of ["game.js", "ai.js", "maps.js", "recorder.js", "analysis.js", "controller.js"]) {
    vm.runInContext(fs.readFileSync(path.join(src, file), "utf8"), ctx);
}
ctx.self = ctx;
const {Game, GameRecorder, Controller} = vm.runInContext("({Game, GameRecorder, Controller})", ctx);

function squares(game) {
    return [...game.board.pawns].sort((a, b) => Number(b.isHumanSide) - Number(a.isHumanSide))
        .map(({position}) => [position.row, position.col]);
}

test("either side can start ahead, with Light still moving first", () => {
    for (const humanFirst of [true, false]) {
        for (const [headStart, expected] of [[2, [[6, 4], [0, 4]]], [-3, [[8, 4], [3, 4]]]]) {
            const game = new Game(humanFirst, false, null, null, headStart);
            assert.deepEqual(squares(game), expected);
            assert.equal(game.turn, 0);
            assert.equal(game.pawnOfTurn.isHumanPlayer, humanFirst);
            assert.equal(game.engineCompatible, true);
        }
    }
});

test("a head start follows a shortest path around fences, preferring forward and then center", () => {
    const fenced = {bottom: [8, 3], top: [0, 4], fences: [["h", 6, 2]]};
    for (const [steps, pos] of [[1, [7, 3]], [2, [7, 4]], [3, [6, 4]], [4, [5, 4]]]) {
        assert.deepEqual(squares(new Game(true, false, null, fenced, steps))[0], pos);
    }
    const barrier = {size: 7, bottom: [6, 2], top: [0, 3], barriers: [[5, 2]]};
    assert.deepEqual(squares(new Game(true, false, null, barrier, 2))[0], [5, 3]);
});

test("a head start stops before a goal square or the other pawn", () => {
    const goal = {size: 5, bottom: [4, 2], top: [0, 0], goals: {bottom: [[2, 2]], top: [[4, 0]]}};
    const stopped = new Game(true, false, null, goal, 4);
    assert.deepEqual(squares(stopped)[0], [3, 2]);
    assert.equal(stopped.winner, null);
    const occupied = {bottom: [8, 4], top: [6, 4]};
    assert.deepEqual(squares(new Game(true, false, null, occupied, 4)), [[7, 4], [6, 4]]);
});

test("a saved head start survives replay, Continue and undo to the start", () => {
    const map = ctx.QMaps.clean({bottom: [8, 3], top: [0, 4], fences: [["h", 6, 2]]});
    const recorder = new GameRecorder();
    const controller = Object.assign(Object.create(Controller.prototype), {
        recorder, view: {gameLevel: "Expert", render() {}, adjustProgressBar() {}},
        setNewWorker() {}, aiDo() {}, ponder() {}
    });
    controller.startNewGame(true, "expert", null, map, 2, -2);
    const initial = squares(controller.game);
    assert.notDeepEqual(initial, squares(new Game(true, false, null, ctx.QMaps.rotate(map))));
    for (const ply of [0, 1]) {
        assert.equal(controller.game.turn, ply);
        controller.doMove([controller.game.getArrOfValidNextPositionTuples()[0], null, null]);
    }
    const current = squares(controller.game);
    const record = GameRecorder.savedGames()[recorder.rec.id];
    assert.equal(record.headStart, -2);
    const replay = A.replay(record, Game);
    assert.deepEqual(squares(replay[0]), initial);
    assert.deepEqual(squares(replay[2]), current);
    controller.resumeGame(record);
    assert.deepEqual(squares(controller.game), current);
    controller.undo();
    assert.deepEqual(squares(controller.game), initial);
    assert.equal(controller.game.turn, 0);
    assert.equal(GameRecorder.savedGames()[record.id].headStart, -2);
    assert.deepEqual(squares(A.replay({humanFirst: true, moves: []}, Game)[0]), [[8, 4], [0, 4]]);
});

test("head-start odds stay out of ratings and margins", () => {
    const recorder = new GameRecorder();
    recorder.start("expert", true, "Expert", null, null, 1, -3);
    recorder.rate(3);
    assert.equal(recorder.rec.rating, null);
    assert.equal(GameRecorder.describeMargins([{...recorder.rec, result: "bot", margin: 5}]), "");
});

test("a head start keeps engine moves and the opening shortcut in agreement with the referee", () => {
    const moves = new Int32Array(16);
    const bot = new Bot({openingMoves: 3});
    const map = {bottom: [8, 4], top: [0, 4], fences: [["h", 6, 4]]};
    for (const [board, expectedOpening] of [[null, 58], [map, -1]]) {
        const game = new Game(true, false, null, board, 1);
        assert.equal(game.engineCompatible, true);
        assert.equal(Game.supportsMap(board), true);
        const state = Q.State.fromOriginal(game);
        assert.equal(state.pos[0], 67);
        assert.equal(bot.firstMove(state), expectedOpening);
        const legal = Array.from(game.getArrOfValidNextPositionTuples(), ([r, c]) => r * 9 + c);
        assert.deepEqual([...moves.slice(0, state.pawnMoves(moves))].sort(), legal.sort());
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
            assert.equal(state.canPlay(Q.H0 + r * 8 + c), game.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(r, c));
            assert.equal(state.canPlay(Q.V0 + r * 8 + c), game.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(r, c));
        }
    }
});
