"use strict";
// Space on a tactic's side line only plays a move the engine is sure of (his ask, 2026-12-07).
const test = require("node:test");
const assert = require("node:assert/strict");
const {sureMove} = require("../src/js/analysis.js");

const move = [[1, 1], null, null];
const live = (extra = {}) => ({result: {bestMove: move}, rounds: 1, same: 1, done: false, ...extra});

test("a solved position plays at once", () => {
    assert.deepEqual(sureMove(live({result: {bestMove: move, solved: true}}), null), move);
    assert.deepEqual(sureMove(null, {bestMove: move, solved: true}), move);
});

test("otherwise the same move needs three rounds in a row", () => {
    assert.equal(sureMove(null, null), null);
    assert.equal(sureMove(null, {bestMove: move}), null);
    assert.equal(sureMove(live(), null), null);
    assert.equal(sureMove(live({rounds: 2, same: 2}), null), null);
    assert.deepEqual(sureMove(live({rounds: 4, same: 3}), null), move);
});

test("a search that stopped early needs all of its rounds to agree", () => {
    assert.equal(sureMove(live({done: true}), null), null, "one round proves nothing");
    assert.deepEqual(sureMove(live({done: true, rounds: 2, same: 2}), null), move);
    assert.equal(sureMove(live({done: true, rounds: 3, same: 2}), null), null, "the pick changed on the way");
    assert.equal(sureMove(live({done: true, failed: true, rounds: 2, same: 2}), null), null);
});
