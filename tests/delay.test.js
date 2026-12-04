"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Q = require("../src/js/engine.js");
const Any = require("../src/js/engine-any.js");
const { Bot } = require("../src/js/bot.js");
const { Net } = require("../src/js/neteval.js");
const { replay } = require("../src/js/analysis.js");
const { loadReferee, startingGame } = require("../harness/map-start.js");
const record = require("../harness/map-set/positions/19-center-no-fences.json");

globalThis.self = globalThis;
require("../src/js/net-weights.js");
const dir = path.resolve(__dirname, "../src/js");
const { Game } = loadReferee(dir);

function seededBot(state, opts) {
    let seed = 20261203;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    return new Bot({ scoreWeight: 0.2, maxIters: 4800, timeMs: Infinity, openingMoves: 0,
        rand, net: state.generic ? null : new Net(self.QNetWeights), ...opts });
}

function assertDelayFence(bot, state, steps) {
    const opponent = state.toMove ^ 1;
    const before = state.dist(opponent), move = bot.chooseMove(state);
    assert.equal(bot.lastStats.delaying, true);
    assert.ok(move >= (state.H0 ?? Q.H0) && state.canPlay(move));
    const next = state.clone();
    next.play(move);
    assert.equal(next.dist(opponent), before + steps);
}

test("Expert fences off the 19x19 center goal with one step left, even after pondering", () => {
    const positions = replay(record, Game).map(game => Any.State.fromOriginal(game));
    const state = positions.at(-2);
    assert.equal(state.dist(state.toMove ^ 1), 1);
    assertDelayFence(seededBot(state), state, 2);

    const bot = seededBot(state, { ponderMaxIters: 512 });
    assert.equal(bot.chooseMove(positions.at(-4)), Any.fromOriginalMove(record.moves.at(-3).move, 19));
    assert.ok(bot.ponderStart(positions.at(-3)));
    assert.ok(bot.ponderStep(Infinity) > 0);
    assertDelayFence(bot, state, 2);
    assert.ok(bot.lastStats.reusedVisits > 0);
    assert.equal(bot.pool.score.wallW, 0);
});

test("Expert spends a fence in a losing 9x9 race when it adds a step", () => {
    const state = Q.State.initial();
    state.turn = 20;
    state.pos.set([31, 67]);
    state.wallsLeft.set([5, 100]);
    assert.equal(seededBot(state, { delayBelow: 0 }).chooseMove(state), 22);
    assertDelayFence(seededBot(state), state, 1);
});

test("large fence reserves adjust the reported odds without changing the search values", () => {
    const state = Any.State.fromOriginal(replay(record, Game)[1]);
    const credit = count => {
        state.wallsLeft[state.toMove ^ 1] = count;
        const bot = seededBot(state, { delayBelow: 0 });
        bot.chooseMove(state);
        const { winRate, rawWinRate } = bot.lastStats;
        return Math.log(rawWinRate / (1 - rawWinRate)) - Math.log(winRate / (1 - winRate));
    };
    const twenty = credit(20), sixty = credit(60), hundred = credit(100);
    assert.ok(Math.abs(twenty) < 1e-12);
    assert.ok(sixty > hundred - sixty && hundred > sixty);
});

test("Expert keeps its seeded choices and win estimates in close games", () => {
    const standard = Q.State.initial();
    for (const move of [67, 13, 58, 22, 49, 31]) standard.play(move);
    const map = require("../harness/map-set/any/11-standard.json");
    const generic = Any.State.fromOriginal(startingGame(dir, map, 1, Game));
    for (const [state, move, chance] of [[standard, 124, 0.5521], [generic, 104, 0.5915]]) {
        const bot = seededBot(state);
        assert.equal(bot.chooseMove(state), move);
        assert.equal(bot.lastStats.delaying, false);
        assert.ok(Math.abs(bot.lastStats.winRate - chance) < 0.0001);
    }
});
