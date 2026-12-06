"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {theme} = require("../harness/mistake-split.js");

// The theme rules of docs/mistake-split.md, in order: waiting game, race, opening, sealing, fence fight.
test("a mistake gets the first theme rule that fits", () => {
    const p = (fences, locked = false) => ({fences, locked, dist: [4, 4]});
    assert.equal(theme(p([3, 2], true), 2), "waiting game");
    assert.equal(theme(p([0, 4]), 2), "race");
    assert.equal(theme(p([4, 0]), 10), "race");
    assert.equal(theme(p([10, 10]), 5), "opening");
    assert.equal(theme(p([100, 99]), 6), "sealing");
    assert.equal(theme(p([11, 10]), 6), "fence fight");
    assert.equal(theme(p([5, 7]), 20), "fence fight");
});
