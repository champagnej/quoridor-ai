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
    for (const file of ["game.js", "game-four.js", "ai.js", "maps.js", "recorder.js", "analysis.js",
        "analysis-board.js", "controller.js", "pages.js"]) {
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

test("four-seat maps back up in their own record, apart from the maps older versions read", () => {
    const {context, GameRecorder, QMaps, storage} = setup();
    const two = {id: "two", map: plain(QMaps.clean({name: "Two"}))};
    const four = {id: "four", map: plain(QMaps.clean({name: "Four", players: 4})), private: true};
    storage.set("quoridorMaps", JSON.stringify({saved: [two]}));
    storage.set("quoridorMapsFour", JSON.stringify({saved: [four]}));
    storage.set("quoridorMapsGone", JSON.stringify(["old"]));
    storage.set("quoridorDevice", "dev12345");
    const sent = [];
    context.fetch = (_, {body}) => { sent.push(JSON.parse(body)); return Promise.resolve({ok: true}); };
    storage.set("quoridorGuest", "b".repeat(20));
    const recorder = Object.assign(Object.create(GameRecorder.prototype), {upload: true, base: "api/"});
    recorder.backupMaps();
    assert.deepEqual(sent.map(({id, maps, mapsFour, gone}) => ({id, maps, mapsFour, gone})), [
        {id: "maps-backup-dev12345", maps: [two], mapsFour: undefined, gone: ["old"]},
        {id: "maps-backup-four-dev12345", maps: undefined, mapsFour: [four], gone: undefined}
    ]);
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

test("a saved custom map sets the player count and survives a game link and Continue", async () => {
    const {controller, GameRecorder, QAnalysis, QMaps} = setup();
    const map = QMaps.clean({name: "Short crossing", players: 4, size: 5, width: 7,
        bottom: [4, 1], left: [2, 0], right: [2, 6], goals: {bottom: [[3, 1]]},
        barriers: [[1, 1]], fences: [["v", 0, 3]], walls: {bottom: 0, left: 1, top: 2, right: 3}});
    controller.startNewGame(true, null, null, map);
    assert.equal(controller.game.type, "local-four");
    assert.equal(controller.game.board.pawns.length, 4);
    controller.doMove(step(3, 1));
    const record = controller.recorder.rec;
    assert.equal(record.result, "player1");
    assert.equal(GameRecorder.canOpen(record, false), false);
    assert.equal(GameRecorder.canOpen(record, true), true);
    const unwrapped = await QAnalysis.unpackGame(await QAnalysis.packGame(record));
    assert.deepEqual(plain(unwrapped.map.map), plain(map));
    assert.equal(QAnalysis.boardLabel(unwrapped).fences, "0 / 1 / 2 / 3 fences");
    controller.resumeGame(unwrapped);
    assert.equal(controller.game.width, 7);
    assert.equal(controller.game.winner.index, 0);
    assert.equal(controller.game.board.walls.vertical[0][3], true);
});

test("a complete round of forced passes saves a draw and stops taking turns", () => {
    const {controller, QAnalysis, QMaps, context} = setup();
    const map = QMaps.clean({players: 4, size: 5, bottom: [2, 2], left: [2, 1], top: [1, 1], right: [1, 2],
        walls: {bottom: 0, left: 0, top: 0, right: 0},
        goals: {bottom: [[1, 1]], left: [[1, 2]], top: [[2, 2]], right: [[2, 1]]},
        barriers: [[0, 1], [0, 2], [1, 0], [1, 3], [2, 0], [2, 3], [3, 1], [3, 2]]});
    controller.startNewGame(true, null, null, map);
    assert.equal(controller.game.turn, 4);
    assert.equal(controller.game.draw, true);
    assert.equal(controller.recorder.rec.result, "draw");
    assert.equal(controller.game.doMove([null, null, null]), false);
    assert.equal(QAnalysis.replay(controller.recorder.rec).at(-1).draw, true);

    const createElement = tag => ({
        tag, children: [],
        append(...children) { this.children.push(...children); },
        appendChild(child) { this.append(child); },
        replaceChildren() { this.children = []; },
        setAttribute() {},
        getAttribute() { return ""; }
    });
    const list = createElement("div");
    context.document = {getElementById: () => list, createElement};
    vm.runInContext('Object.assign(Object.create(AnalysisBoard.prototype), {view: {labs: true}}).showSavedGames()', context);
    assert.equal(list.children.length, 1);
    assert.equal(list.children[0].tag, "button", "a draw has no Continue button");
    assert.match(list.children[0].children[0].textContent, /Draw$/);
});
