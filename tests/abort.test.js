"use strict";
// Abort and no stale games (his asks, 2026-12-05: "if i accidentally start a match then want to leave, i should have
// the option", "no game should be in progress currently").
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), vm = require("vm");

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
const {GameRecorder, Controller} = vm.runInContext("({GameRecorder, Controller})", ctx);

function controllerWithGame() {
    storage.clear();
    let aborted = false;
    const controller = Object.assign(Object.create(Controller.prototype), {
        recorder: new GameRecorder(), worker: null,
        view: {gameLevel: "Expert", render() {}, adjustProgressBar() {}, gameAborted() { aborted = true; }},
        setNewWorker() {}, aiDo() {}, ponder() {}
    });
    controller.startNewGame(true, "expert");
    return {controller, wasAborted: () => aborted};
}


test("abort works until your third move and leaves no win or loss", () => {
    const {controller, wasAborted} = controllerWithGame();
    assert.equal(controller.canAbort(), true);
    for (let i = 0; i < Controller.ABORT_BEFORE - 1; i++) controller.recorder.move("human", [[7, 4], null, null]);
    assert.equal(controller.canAbort(), true);
    controller.recorder.move("bot", [[1, 4], null, null]);
    const id = controller.recorder.rec.id;
    controller.abort();
    assert.ok(wasAborted());
    assert.equal(controller.game, null);
    const record = GameRecorder.savedGames()[id];
    assert.equal(record.aborted, true);
    assert.equal(record.result, null);
    assert.ok(!record.resigned);
});

test("no abort from your third move on", () => {
    const {controller} = controllerWithGame();
    for (let i = 0; i < Controller.ABORT_BEFORE; i++) controller.recorder.move("human", [[7, 4], null, null]);
    assert.equal(controller.canAbort(), false);
    controller.abort();
    assert.notEqual(controller.game, null);
});

test("only the newest game can stay unfinished, and only with moves", () => {
    storage.clear();
    const game = (started, extra) => Object.assign({id: started + "-abcd", started, moves: [{by: "human"}], result: null}, extra);
    const all = {
        a: game("2026-12-04T01:00:00Z"),
        b: game("2026-12-04T02:00:00Z", {result: "human"}),
        c: game("2026-12-04T03:00:00Z", {moves: []}),
        d: game("2026-12-04T04:00:00Z", {result: "bot", resigned: true}),
        e: game("2026-12-05T01:00:00Z"),
    };
    storage.set("quoridorGames", JSON.stringify(all));
    assert.equal(GameRecorder.closeStale(), 2);
    const after = GameRecorder.savedGames();
    assert.equal(after.a.aborted, true);
    assert.equal(after.a.result, null);
    assert.equal(after.c.aborted, true);
    assert.ok(!after.b.aborted && !after.d.aborted && !after.e.aborted);
    // A newest game with no moves is not resumed, so it is closed too.
    after.e.moves = [];
    storage.set("quoridorGames", JSON.stringify(after));
    assert.equal(GameRecorder.closeStale(), 1);
    assert.equal(GameRecorder.savedGames().e.aborted, true);
});

test("switching Labs preserves the most recent Perfect game for Continue", () => {
    storage.clear();
    const make = (id, level) => ({id, started: id, level, moves: [{by: "human"}], result: null});
    const old = make("2026-12-04", "perfect");
    const perfect = make("2026-12-05", "perfect");
    const ordinary = make("2026-12-06", "expert");
    storage.set("quoridorGames", JSON.stringify({old, perfect, ordinary}));
    assert.equal(GameRecorder.closeStale(false), 0);
    assert.equal(GameRecorder.canOpen(perfect, false), false);
    assert.equal(GameRecorder.canOpen(perfect, true), true);
    assert.equal(GameRecorder.closeStale(true), 1);
    const after = GameRecorder.savedGames();
    assert.equal(after.old.aborted, true);
    assert.deepEqual(JSON.parse(JSON.stringify(after.perfect)), perfect);
    assert.equal(after.ordinary.aborted, undefined);
});
