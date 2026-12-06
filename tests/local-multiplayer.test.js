"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {summarize} = require("../harness/players.js");

function setup() {
    const storage = new Map();
    const context = vm.createContext({
        navigator: {userAgent: "test"},
        localStorage: {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
            removeItem: key => storage.delete(key)},
        location: {search: ""}, URLSearchParams, TextEncoder, TextDecoder, atob, btoa
    });
    context.self = context;
    for (const file of ["game.js", "game-four.js", "ai.js", "maps.js", "recorder.js", "analysis.js", "controller.js", "pages.js"]) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/js", file), "utf8"), context);
    }
    const {GameRecorder, Controller, QAnalysis, QMaps, labsOn} =
        vm.runInContext("({GameRecorder, Controller, QAnalysis, QMaps, labsOn})", context);
    const worker = {terminated: false, terminate() { this.terminated = true; }};
    const controller = Object.assign(Object.create(Controller.prototype), {
        worker, recorder: new GameRecorder(),
        view: {render() {}, adjustProgressBar() {}, gameAborted() {}, printImpossibleWallMessage() {}},
        setNewWorker() { assert.fail("local play created a bot worker"); }
    });
    return {controller, worker, GameRecorder, QAnalysis, QMaps, labsOn, context, storage};
}
const step = (row, col) => [[row, col], null, null];
const plain = value => JSON.parse(JSON.stringify(value));

test("two humans alternate, can undo and redo the first move, and never start a worker", () => {
    const {controller, worker, GameRecorder} = setup();
    controller.startNewGame(true, null, null, null, 1, 0, {type: "local-two"});
    assert.equal(worker.terminated, true);
    assert.equal(controller.worker, null);
    assert.equal(controller.game.flipEachTurn, false);
    assert.deepEqual(plain(controller.game.board.pawns.map(p => p.isHumanPlayer)), [true, true]);
    controller.doMove(step(7, 4));
    assert.equal(controller.game.pawnIndexOfTurn, 1);
    controller.undo();
    assert.equal(controller.game.pawnIndexOfTurn, 0);
    controller.redo();
    assert.equal(controller.game.pawnIndexOfTurn, 1);
    controller.doMove(step(1, 4));
    controller.resumeAfterAnalysis();
    const record = GameRecorder.savedGames()[controller.recorder.rec.id];
    assert.equal(record.type, "local-two");
    assert.equal(record.bot, null);
    assert.deepEqual(plain(record.moves.map(m => m.by)), ["player1", "player2"]);
    assert.equal(controller.worker, null);
});

test("a local custom rectangular game keeps its odds, head start, goals and flip through finish and replay", async () => {
    const {controller, GameRecorder, QAnalysis, QMaps} = setup();
    const map = QMaps.clean({size: 5, width: 7, bottom: [4, 3], top: [0, 3],
        goals: {bottom: [[2, 3]], top: [[4, 3]]}, barriers: [[1, 4]], fences: [["v", 0, 1]], walls: {bottom: 2, top: 7}});
    controller.startNewGame(true, null, {human: 0, bot: 6}, map, 1, 1, {type: "local-two", flipEachTurn: true});
    assert.deepEqual(plain(controller.game.extraMoves), [1, 0]);
    assert.deepEqual(plain(controller.game.board.pawns.map(p => p.numberOfLeftWalls)), [0, 6]);
    controller.doMove(step(3, 3));
    assert.equal(controller.game.pawnIndexOfTurn, 0);
    controller.doMove(step(2, 3));
    controller.doMove(step(1, 3));
    assert.equal(controller.game.winner.index, 0);
    assert.equal(controller.recorder.rec.result, "player1");
    controller.undo();
    assert.equal(controller.recorder.rec.result, null);
    controller.redo();
    const record = GameRecorder.savedGames()[controller.recorder.rec.id];
    const positions = QAnalysis.replay(record);
    assert.deepEqual(plain(positions.map(p => p.width)), [7, 7, 7]);
    assert.equal(positions[0].board.walls.vertical[0][1], true);
    assert.equal(positions.at(-1).winner.index, 0);
    assert.equal(positions.at(-1).flipEachTurn, true);
    assert.deepEqual(plain(QAnalysis.sideMoves(record, positions).map(m => m.by)), ["human", "human"]);
    const unpacked = await QAnalysis.unpackGame(await QAnalysis.packGame(record));
    assert.deepEqual(plain(unpacked.moves), plain(record.moves));
    assert.equal(unpacked.result, "player1");
    assert.equal(unpacked.type, "local-two");
    assert.equal(unpacked.flipEachTurn, true);
    controller.resumeGame(record);
    assert.equal(controller.game.winner.index, 0);
});

test("four-player games save and replay their own moves and never enter the bot player stats", () => {
    const {controller, GameRecorder, QAnalysis} = setup();
    controller.startNewGame(true, null, null, null, 1, 0, {type: "local-hill"});
    for (const move of [step(7, 4), step(4, 1), step(1, 4), step(4, 7)]) controller.doMove(move);
    const record = GameRecorder.savedGames()[controller.recorder.rec.id];
    assert.deepEqual(plain(record.moves.map(m => m.by)), ["player1", "player2", "player3", "player4"]);
    controller.resumeGame(record);
    assert.equal(controller.game.pawnIndexOfTurn, 0);
    assert.equal(controller.game.engineCompatible, false);
    assert.equal(QAnalysis.replay(record).at(-1).type, "local-hill");
    assert.deepEqual(summarize([record]), []);
});

test("Labs follows the query and keeps its setting on subsequent loads", () => {
    const {context, labsOn, storage} = setup();
    assert.equal(labsOn(), false);
    context.location.search = "?labs=1";
    assert.equal(labsOn(), true);
    assert.equal(storage.get("quoridorLabs"), "1");
    context.location.search = "?from=test";
    assert.equal(labsOn(), true);
    context.location.search = "?labs=0";
    assert.equal(labsOn(), false);
    assert.equal(storage.has("quoridorLabs"), false);
});

test("the four-player bot worker hands off to its partner, saves settings, and survives undo and resume", async () => {
    const {controller, QAnalysis} = setup();
    controller.view.labs = true;
    controller.setNewWorker = function () {
        this.worker?.terminate();
        this.worker = {turns: [], terminated: false, terminate() { this.terminated = true; },
            postMessage({game}) { this.turns.push(game.turn); }};
        this.aiThinking = false;
    };
    controller.startNewGame(true, null, null, null, 1, 0, {type: "local-hill",
        fourBots: {seats: [1, 2], level: "hard"}});
    assert.deepEqual(plain(controller.game.board.pawns.map(p => p.isHumanPlayer)), [true, false, false, true]);
    assert.deepEqual(controller.worker.turns, []);
    controller.doMove(step(7, 4));
    assert.deepEqual(controller.worker.turns, [1]);
    controller.aiThinking = false;
    controller.doMove(step(4, 1), {teamChance: 0.55, iters: 32});
    assert.deepEqual(controller.worker.turns, [1, 2]);

    const record = plain(controller.recorder.rec);
    const worker = controller.worker;
    controller.undo();
    assert.equal(worker.terminated, true);
    assert.equal(controller.game.turn, 0);
    controller.redo();
    assert.equal(controller.game.turn, 2);
    assert.deepEqual(controller.worker.turns, [2]);

    controller.resumeGame(record);
    assert.deepEqual(controller.worker.turns, [2]);
    assert.equal(controller.chances[2], 0.55);
    assert.deepEqual(plain(controller.game.fourBots), {seats: [1, 2], level: "hard"});
    const link = await QAnalysis.unpackGame(await QAnalysis.packGame(record));
    assert.deepEqual(plain(link.fourBots), record.fourBots);
    assert.equal(QAnalysis.replay(link).at(-1).pawnOfTurn.isHumanPlayer, false);
    const pass = {by: "player3", move: [null, null, null]};
    record.moves.push(pass);
    const withPass = await QAnalysis.unpackGame(await QAnalysis.packGame(record));
    assert.deepEqual(plain(withPass.moves.at(-1)), pass);
});
