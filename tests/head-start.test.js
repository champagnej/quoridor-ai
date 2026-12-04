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

test("a head start is extra moves in a row, pawn steps or fences, with Light still moving first", () => {
    for (const humanFirst of [true, false]) {
        for (const headStart of [2, -3]) {
            const game = new Game(humanFirst, false, null, null, headStart);
            assert.deepEqual(squares(game), [[8, 4], [0, 4]]);
            assert.equal(game.pawnOfTurn.isHumanPlayer, humanFirst);
            const mine = game.board.pawns.find(p => p.isHumanPlayer === (headStart > 0));
            if (game.pawnOfTurn !== mine) game.doMove([game.getArrOfValidNextPositionTuples()[0], null, null], true);
            // The side with the head start moves 1 + |headStart| times before the other side moves again.
            for (let k = 0; k <= Math.abs(headStart); k++) {
                assert.equal(game.pawnOfTurn, mine);
                const move = k === 1 ? [null, [3, 0], null] : [game.getArrOfValidNextPositionTuples()[0], null, null];
                assert.equal(game.doMove(move, true), true);
            }
            assert.notEqual(game.pawnOfTurn, mine);
            assert.equal(mine.numberOfLeftWalls, 9);
        }
    }
});

test("extra moves stop once the game is won, and clones keep what is left", () => {
    const map = {size: 5, bottom: [4, 2], top: [0, 0], goals: {bottom: [[2, 2]], top: [[4, 0]]}};
    const game = new Game(true, false, null, map, 4);
    game.doMove([[3, 2], null, null], true);
    const copy = Game.clone(game);
    assert.equal(copy.extraMoves[0], 3);
    game.doMove([[2, 2], null, null], true);
    assert.equal(game.winner, game.pawn0);
    assert.equal(copy.pawnOfTurn, copy.pawn0);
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

test("during extra moves the engine sees the same side to move and the same legal moves as the referee", () => {
    const moves = new Int32Array(16);
    const bot = new Bot({openingMoves: 3});
    const map = {bottom: [8, 4], top: [0, 4], fences: [["h", 6, 4]]};
    for (const board of [null, map]) {
        const game = new Game(true, false, null, board, 1);
        game.doMove([[7, 4], null, null], true);
        assert.equal(game.pawnOfTurn, game.pawn0);
        assert.equal(game.engineCompatible, true);
        assert.equal(Game.supportsMap(board), true);
        const state = Q.State.fromOriginal(game);
        assert.equal(state.pos[0], 67);
        assert.equal(state.turn & 1, 0);
        const legal = Array.from(game.getArrOfValidNextPositionTuples(), ([r, c]) => r * 9 + c);
        assert.deepEqual([...moves.slice(0, state.pawnMoves(moves))].sort(), legal.sort());
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
            assert.equal(state.canPlay(Q.H0 + r * 8 + c), game.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(r, c));
            assert.equal(state.canPlay(Q.V0 + r * 8 + c), game.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(r, c));
        }
    }
});
