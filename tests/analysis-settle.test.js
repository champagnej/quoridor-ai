"use strict";
// His ask (2026-12-04): when the best move is played, the mover's win chance should not go down.
const test = require("node:test"), assert = require("node:assert/strict");
const {settle} = require("../src/js/analysis.js");

const step = (row, col) => [[row, col], null, null];
const at = (humanChance, best, lines = [{moves: [best], humanChance}]) => ({humanChance, bestMove: best, lines});

test("a best move hands its chance back, so it never drops", () => {
    const moves = [{by: "human", move: step(7, 4)}, {by: "bot", move: step(1, 4)}];
    const results = [at(0.7, step(7, 4)), at(0.64, step(1, 4)), at(0.6, step(6, 4))];
    assert.deepEqual(settle(results, moves), [0.6, 0.6, 0.6]);
});

test("a move within two points of the best counts as best", () => {
    const moves = [{by: "human", move: step(7, 3)}];
    const lines = [{moves: [step(7, 4)], humanChance: 0.7}, {moves: [step(7, 3)], humanChance: 0.69}];
    assert.deepEqual(settle([at(0.7, step(7, 4), lines), at(0.62)], moves), [0.62, 0.62]);
});

test("another move keeps the drop where it was played, or lifts the earlier chance if it did better", () => {
    const human = [{by: "human", move: step(7, 3)}];
    assert.deepEqual(settle([at(0.7, step(7, 4)), at(0.4)], human), [0.7, 0.4]);
    assert.deepEqual(settle([at(0.5, step(7, 4)), at(0.8)], human), [0.8, 0.8]);
    const bot = [{by: "bot", move: step(1, 3)}];
    assert.deepEqual(settle([at(0.5, step(1, 4)), at(0.8)], bot), [0.5, 0.8]);
    assert.deepEqual(settle([at(0.5, step(1, 4)), at(0.2)], bot), [0.2, 0.2]);
});

test("a best move with a big swing keeps its own chance, and counts as a search miss", () => {
    const {misses} = require("../src/js/analysis.js");
    // His 7x7 game: every move was the search's pick, and the bot's pick turned 35% into a win for him.
    const moves = [{by: "human", move: step(6, 3)}, {by: "bot", move: step(1, 3)}];
    const results = [at(0.36, step(6, 3)), at(0.35, step(1, 3)), at(0.95, step(5, 3))];
    assert.deepEqual(settle(results, moves), [0.35, 0.35, 0.95]);
    assert.deepEqual(misses(results, moves).map(Math.round), [0, 60]);
});

test("missing results are left alone", () => {
    const moves = [{by: "human", move: step(7, 4)}, {by: "bot", move: step(1, 4)}];
    assert.deepEqual(settle([at(0.7, step(7, 4)), undefined, at(0.5)], moves), [0.7, undefined, 0.5]);
});
