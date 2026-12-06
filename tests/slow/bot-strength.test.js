"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../../src/js/engine.js");
const { Bot } = require("../../src/js/bot.js");

test("a winning bot steps toward the goal across repeated timed searches", () => {
    // Jason's 11/28 game. The original bot sometimes stepped sideways here.
    for (let i = 0; i < 8; i++) {
        const state = Q.State.initial();
        state.pos.set([2 * 9 + 4, 1 * 9 + 1]);
        state.wallsLeft.set([0, 3]);
        state.turn = 40;
        const move = new Bot({ timeMs: 150 }).chooseMove(state);
        const distances = state.distMap(0, new Int8Array(81));
        assert.ok(move < Q.H0 && distances[move] < distances[state.pos[0]],
            `trial ${i}: move ${move} does not step toward the goal`);
    }
});
