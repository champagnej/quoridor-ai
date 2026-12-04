"use strict";
const test = require("node:test");
const assert = require("node:assert");
const A = require("../src/js/analysis.js");

// His words, 2026-12-04: "a blunder means another move played is significantly better". A move that keeps the
// search's own chance is fine even if the game is lost later.
test("a move is judged against the best move at the same ply", () => {
    const h = (x, y) => [[x, y], null, null];
    const results = [
        {humanChance: 0.5, bestMove: h(0, 0), lines: [{moves: [h(0, 0)], humanChance: 0.5}, {moves: [h(0, 1)], humanChance: 0.49}]},
        {humanChance: 0.49, bestMove: h(1, 0), lines: [{moves: [h(1, 0)], humanChance: 0.49}]},
        {humanChance: 0.1, bestMove: h(2, 0), lines: []},
    ];
    const moves = [{by: "human", move: h(0, 1)}, {by: "bot", move: h(1, 1)}];
    const lost = A.losses(results, moves);
    assert.ok(Math.abs(lost[0] - 1) < 1e-9, "his move gave away 1 point");
    assert.strictEqual(A.lossMark(lost[0]), "");
    assert.ok(Math.abs(lost[1] + 0) < 1e-9 || lost[1] === 0, "the bot gained, so it lost nothing");
    assert.strictEqual(A.report([0.5, 0.49, 0.1], moves, lost).human.marks["??"], 0);
});
