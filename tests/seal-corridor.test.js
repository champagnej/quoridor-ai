"use strict";
// His 13x13 win (dkn8, 2026-12-05, unlimited fences): the bot read 100% from ply 13 on and kept walking, while he fenced
// its route from 18 to 36 and then sealed his own side. At ply 17 one fence (ve13) seals the bot's corridor: what his
// fences can still add to its walk drops from 55 steps to 12 (forced-walk race: behind 6 -> ahead 47). The bot stepped to
// h13 instead. His words: "i'm almost positive ve13 is the best move in that position", "even at ply 19, it should've
// played ve13". Ply 17 is positions[16] (bot to move); at ply 19 the bot is on h13, so vg13 seals the same corridor.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Any = require("../src/js/engine-any.js");
const { Bot } = require("../src/js/bot.js");
const { replay } = require("../src/js/analysis.js");
const { loadReferee } = require("../harness/map-start.js");
const record = require("../harness/map-set/positions/13-center-dkn8-he-won.json");
globalThis.self = globalThis;
const { Game } = loadReferee(path.resolve(__dirname, "../src/js"));

function seededBot(opts) {
    let seed = 20261205;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    return new Bot({ scoreWeight: 0.2, maxIters: 8000, timeMs: Infinity, openingMoves: 0, rand, ...opts });
}

const positions = replay(record, Game).map(game => Any.State.fromOriginal(game));

for (const ply of [16, 18]) {
    test(`his 13x13 win (dkn8): at ply ${ply + 1} the bot seals its corridor instead of walking`, () => {
        const state = positions[ply];
        assert.equal(state.toMove, 0);
        assert.equal(state.regionSize(0), 165);  // the bot's side is still wide open
        const move = seededBot().chooseMove(state.clone());
        assert.ok(move >= state.H0, "a fence, not a step");
        const next = state.clone();
        next.play(move);
        assert.ok(next.regionSize(0) <= 60, `region after the move: ${next.regionSize(0)} (ve13 leaves 51)`);
    });
}

test("dkn8 ply 17 still walks with the old progress rule (the test catches the bug)", () => {
    const state = positions[16];
    const move = seededBot({ balanceProgress: 0 }).chooseMove(state.clone());
    assert.ok(move < state.H0, "0.17.57 stepped to h13 here");
});
