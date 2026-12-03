"use strict";
// Odds games (0.12.0): a game can start with 0-20 fences per side, or unlimited (100). The evaluator never
// trained past 10, so it must see any count above 10 as 10, on both its plain and cached paths.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const Q = require("../src/js/engine.js");
const N = require("../src/js/neteval.js");

const src = path.join(__dirname, "..", "src", "js");
const { Game } = vm.runInNewContext(fs.readFileSync(path.join(src, "game.js"), "utf8") + "\n;({Game});", {});
global.self = global;
require(path.join(src, "net-weights.js"));

test("a new game starts with the chosen fences, on the human's and the bot's side", () => {
    for (const humanFirst of [true, false]) {
        const g = new Game(humanFirst, false, {human: 100, bot: 3});
        const human = g.board.pawns.find(p => p.isHumanPlayer), bot = g.board.pawns.find(p => !p.isHumanPlayer);
        assert.equal(human.numberOfLeftWalls, 100);
        assert.equal(bot.numberOfLeftWalls, 3);
        const s = Q.State.fromOriginal(g);
        assert.equal(s.wallsLeft[human.index], 100);
        assert.equal(s.wallsLeft[bot.index], 3);
    }
    const plain = new Game(true);
    assert.equal(plain.board.pawns[0].numberOfLeftWalls, 10);
    assert.equal(plain.board.pawns[1].numberOfLeftWalls, 10);
});

test("the evaluator sees more than 10 fences as 10, on both paths", () => {
    const net = new N.Net(global.QNetWeights), plain = new N.Net(global.QNetWeights);
    const s = Q.State.initial();
    const buf = new Int32Array(8);
    s.pawnMoves(buf); s.play(buf[0]);  // one pawn step, so the position is not the start
    s.wallsLeft[0] = 10; s.wallsLeft[1] = 10;
    const ten = net.value(s);
    s.wallsLeft[0] = 100; s.wallsLeft[1] = 20;
    assert.ok(Math.abs(net.value(s) - ten) < 1e-6);
    assert.ok(Math.abs(plain.valueRaw(N.encode(s)) - ten) < 1e-5);
    assert.equal(N.encode(s)[2], 10);
});
