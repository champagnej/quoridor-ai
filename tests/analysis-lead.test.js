"use strict";
// The lead in moves (his idea, 2026-12-04: give the side that is behind free moves until it is about even).
const test = require("node:test"), assert = require("node:assert/strict"), path = require("node:path");
const A = require("../src/js/analysis.js"), {loadReferee} = require("../harness/map-start.js");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));
const record = require("../harness/map-set/positions/9-barriers-lost-by-3.json");

test("his 9x9 barriers game at ply 44 reads 3 moves behind, as he lost by 3", () => {
    const positions = A.replay(record, Game);
    assert.equal(Math.round(A.lead(positions[44]).lead), -3);
});

test("the lead has no answer once the game is over", () => {
    const positions = A.replay(record, Game);
    assert.equal(A.lead(positions.at(-1)), null);
});
