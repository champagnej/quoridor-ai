"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), vm = require("vm");

class Worker {
    constructor(url) { this.url = url; }
    postMessage(message) { this.last = message; }
    terminate() { this.terminated = true; }
}

const storage = new Map();
const ctx = vm.createContext({Worker, navigator: {userAgent: "test"},
    localStorage: {getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v)}});
ctx.self = ctx;
for (const file of ["game", "ai", "maps", "analysis", "recorder", "controller", "view"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/js", file + ".js"), "utf8"), ctx);
}
const {Controller, GameRecorder, View} = vm.runInContext("({Controller, GameRecorder, View})", ctx);

function start() {
    const c = Object.assign(Object.create(Controller.prototype), {
        worker: null, recorder: new GameRecorder(),
        view: {labs: true, gameLevel: "Novice", levelOptions: {novice: ["Novice", 2500], expert: ["Expert", "expert"]},
            render() {}, adjustProgressBar() {}}
    });
    c.startNewGame(true, 2500);
    return c;
}
const saved = c => JSON.parse(storage.get("quoridorGames"))[c.recorder.rec.id];
const reply = (worker, row) => worker.onmessage({data: {move: [[row, 4], null, null], stats: {winRate: 0.75, iters: 100}}});

test("level changes replace a pending search, ignore its reply and disqualify the game from ratings", () => {
    const c = start();
    c.doMove([[7, 4], null, null]);
    const old = c.worker;
    c.changeBot("expert");
    assert.ok(old.terminated);
    assert.equal(c.worker.last.numOfMCTSSimulations, "expert");
    reply(old, 1);
    assert.equal(c.gameHistory.length, 2);
    reply(c.worker, 1);
    assert.equal(c.chances[2], 0.25);
    c.recorder.rate(3);
    const r = saved(c);
    assert.equal(r.rating, null);
    assert.equal(r.level, "2500");
    assert.deepEqual(r.switches, [{ply: 1, level: "expert", levelName: "Expert", side: 1}]);
    assert.equal(GameRecorder.canOpen(r, false), false);
});

test("switching keeps the board and fences, reverses estimates and survives resume, undo and redo", () => {
    const c = start();
    c.doMove([null, [3, 0], null]);
    reply(c.worker, 1);
    const board = () => JSON.stringify(c.game.board, (k, v) => k === "isHumanPlayer" ? undefined : v);
    const before = board(), moves = saved(c).moves;
    c.changeBot("expert");
    c.changeBot("expert", true);
    assert.equal(board(), before);
    assert.equal(c.game.pawn0.isHumanPlayer, false);
    assert.equal(c.game.pawn1.isHumanPlayer, true);
    assert.equal(c.aiThinking, true);
    assert.equal(c.worker.last.numOfMCTSSimulations, "expert");
    assert.equal(c.chances[2], 0.75);
    const r = saved(c);
    assert.deepEqual(r.moves, moves);
    assert.deepEqual(r.switches[1], {ply: 2, level: "expert", levelName: "Expert", side: 2});
    assert.equal(r.humanFirst, true);
    c.resumeGame(r);
    assert.equal(board(), before);
    assert.ok(View.switchedSides(c.game));
    assert.equal(c.worker.last.numOfMCTSSimulations, "expert");
    assert.equal(c.view.gameLevel, "Expert");
    reply(c.worker, 7);
    c.resumeGame(saved(c));
    assert.equal(c.chances[2], 0.75);
    assert.equal(c.chances[3], 0.25);
    c.undo();
    assert.equal(c.gameHistory.length, 2);
    assert.equal(c.game.pawnOfTurn, c.game.pawn1);
    assert.ok(c.game.pawn1.isHumanPlayer);
    c.redo();
    assert.equal(c.gameHistory.length, 4);
    assert.ok(c.game.pawn1.isHumanPlayer);
});

test("taking over while the bot thinks cancels its move, including before the first ply", () => {
    const c = start();
    for (const t = Date.now(); Date.now() === t;);  // two games started in one millisecond tie for "newest"
    c.startNewGame(false, 2500);
    const old = c.worker;
    c.changeBot(2500, true);
    reply(old, 1);
    GameRecorder.closeStale(true);
    assert.ok(!saved(c).aborted);
    c.resumeGame(saved(c));
    assert.equal(c.gameHistory.length, 1);
    assert.equal(c.aiThinking, false);
    assert.ok(c.game.pawnOfTurn.isHumanPlayer);
});

test("old games resume unchanged and the picker is restricted to bot games", () => {
    const c = start();
    c.doMove([[7, 4], null, null]);
    reply(c.worker, 1);
    const r = saved(c);
    c.view.labs = false;
    c.resumeGame(r);
    c.changeBot("expert", true);
    assert.equal(c.numOfMCTSSimulations, 2500);
    assert.equal(c.chances[2], 0.25);
    assert.ok(c.game.pawn0.isHumanPlayer);
    assert.equal(saved(c).switches, undefined);
    c.view.labs = true;
    c.online = {};
    assert.equal(c.canChangeBot(), false);
    c.online = null;
    c.startNewGame(true, null, null, null, 1, 0, {type: "local-two"});
    assert.equal(c.canChangeBot(), false);
});

test("the result counts side flips, not level-only changes", () => {
    const sideFlips = rec => {  // mirrors View.sideFlips, which needs the DOM to load
        const src = fs.readFileSync(path.join(__dirname, "../src/js/view.js"), "utf8");
        const body = src.slice(src.indexOf("static sideFlips(rec) {"), src.indexOf("static switchedSides(game)"));
        return new Function("rec", body.slice(body.indexOf("{") + 1, body.lastIndexOf("}")))(rec);
    };
    assert.equal(sideFlips({humanFirst: true}), 0);
    assert.equal(sideFlips({humanFirst: true, switches: [{side: 1}, {side: 2}, {side: 2}, {side: 1}]}), 2);
    assert.equal(sideFlips({humanFirst: false, switches: [{side: 1}, {side: 2}]}), 2);
    assert.equal(sideFlips({humanFirst: false, switches: [{side: 2}]}), 0);
});
