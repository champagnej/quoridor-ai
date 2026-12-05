"use strict";
// The pick rule (0.17.54): a root move with half the leader's visits or more that reads 5+ points higher is played.
const test = require("node:test");
const assert = require("node:assert/strict");
const {robustChoice} = require("../src/js/bot.js");

// rows: [visits, win rate] per root child, leader first.
const pick = rows => robustChoice(rows.map(r => r[0]), rows.map(r => r[0] * r[1]), 0, rows.length, 0, 0.05, 0.5);

test("pick rule takes the best qualifying move whatever the child order (Astra, 12/5)", () => {
    assert.equal(pick([[1000, 0.5], [600, 0.56], [600, 0.60]]), 2);
    assert.equal(pick([[1000, 0.5], [600, 0.60], [600, 0.56]]), 1);
});

test("pick rule keeps the leader without a clearly better, well-explored move", () => {
    assert.equal(pick([[1000, 0.5], [400, 0.9], [600, 0.53]]), 0);  // too few visits, or not 5 points better
    assert.equal(pick([[1000, 0.5]]), 0);
});

test("pick rule plays ha14 at g15 ply 37 (hf10 27,105 visits at 50.9%, ha14 24,885 at 63.5%)", () => {
    assert.equal(pick([[27105, 0.509], [24885, 0.635]]), 1);
});
