"use strict";
const test = require("node:test");
const assert = require("node:assert");
const A = require("../src/js/analysis.js");

// His rules for the moves-ahead label next to the win chance (2026-12-04): "even should only show if the win chance
// is roughly 50%", "if it's 100% it should be like 1+ move(s) ahead", "if win % is above 50%, it should never show
// 1+ move(s) behind", "if win % is above 75%, it should not show 'you're even'".
const leads = [-12, -5, -2, -1, -0.4, 0, 0.4, 1, 2, 5, 12];
const chances = [0, 0.05, 0.25, 0.39, 0.45, 0.5, 0.55, 0.61, 0.75, 0.9, 1];

test("above 50% never says behind, below 50% never says ahead", () => {
    for (const lead of leads) for (const chance of chances) {
        const text = A.leadWords(lead, chance, true);
        if (chance > 0.5) assert.ok(!text.includes("behind"), `${lead} at ${chance}: ${text}`);
        if (chance < 0.5) assert.ok(!text.includes("ahead"), `${lead} at ${chance}: ${text}`);
    }
});

test("even only near 50%, never above 75% or below 25%", () => {
    for (const lead of leads) for (const chance of chances) {
        const text = A.leadWords(lead, chance, true);
        if (chance > 0.6 || chance < 0.4) assert.notStrictEqual(text, "You're even", `${lead} at ${chance}`);
    }
});

test("a sure win is at least 1+ moves ahead, and the count is kept when the two agree", () => {
    assert.strictEqual(A.leadWords(0, 1, true), "You're 1+ moves ahead");
    assert.strictEqual(A.leadWords(-3, 1, true), "You're 1+ moves ahead");
    assert.strictEqual(A.leadWords(0, 0, true), "You're 1+ moves behind");
    assert.strictEqual(A.leadWords(3, 0.9, true), "You're 3 moves ahead");
    assert.strictEqual(A.leadWords(1, 0.8, true), "You're 1 move ahead");
    assert.strictEqual(A.leadWords(-2, 0.2), "2 moves behind");
    assert.strictEqual(A.leadWords(0, 0.5), "even");
});
