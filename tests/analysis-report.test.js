"use strict";
// Accuracy per side from the settled chances (his ask, 2026-12-04).
const test = require("node:test"), assert = require("node:assert/strict");
const A = require("../src/js/analysis.js");

test("a best move costs nothing and a 40-point drop is a blunder for whoever played it", () => {
    const moves = [{by: "human"}, {by: "bot"}, {by: "human"}, {by: "bot"}];
    // Your chance: you keep 60, the bot hands you 40 more, you drop 40, the bot keeps it.
    const sides = A.report([0.6, 0.6, 1.0, 0.6, 0.6], moves);
    assert.equal(sides.human.moves, 2);
    assert.equal(sides.human.marks["??"], 1);
    assert.equal(sides.bot.marks["??"], 1);
    assert.equal(Math.round(sides.human.lost), 40);
    assert.equal(sides.human.worst.ply, 3);
    assert.equal(sides.bot.worst.ply, 2);
    assert.ok(sides.human.accuracy > 50 && sides.human.accuracy < 60);
});

test("moves without a chance yet are left out", () => {
    const sides = A.report([0.5, undefined, 0.5], [{by: "human"}, {by: "bot"}]);
    assert.equal(sides.human.moves + sides.bot.moves, 0);
});
