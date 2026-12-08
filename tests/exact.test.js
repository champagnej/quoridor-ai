"use strict";
// The exact search behind the waiting game's verdicts (src/js/exact.js). The analysis shows its answers as proven, so
// each must hold against plain brute force (harness/advisor/exact.js), and a search cut short must claim nothing.
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const A = require("../src/js/analysis.js");
const Any = require("../src/js/engine-any.js");
const E = require("../src/js/exact.js");
const {checkExact} = require("../harness/waiting-gate.js");
const {Game} = require("../harness/map-start.js").loadReferee(path.join(__dirname, "../src/js"));

test("exact.js agrees with brute force, winner and winning moves, on random positions", () => {
    const results = [];
    checkExact(0, 36, 5, 400000, r => results.push(r));
    const bad = results.filter(r => r.bad);
    assert.deepStrictEqual(bad, []);
    assert.ok(results.filter(r => r.sets === "same").length >= 30, "too few checked");
    assert.ok(results.some(r => r.heap), "no position used the pockets' heap");
});

test("a search cut short by its node or time cap claims nothing", () => {
    const record = require("../harness/map-set/positions/11x5-lost-early.json");
    const state = Any.State.fromOriginal(A.replay(record, Game)[33]);
    assert.strictEqual(E.solve(state, {maxNodes: 2000}), null);
    assert.strictEqual(E.solve(state, {timeMs: 1}), null);
});

test("his 11x5 game at ply 38: the pockets become one heap, and hc2 and vc3 are the wins", () => {
    const record = require("../harness/map-set/positions/11x5-lost-early.json");
    const positions = A.replay(record, Game), size = positions[0].size;
    const state = Any.State.fromOriginal(positions[38]);
    assert.ok(new E.Solver(state, {maxNodes: 10}).split, "no pockets found");
    const r = E.solve(state, {maxNodes: 400000});
    assert.ok(r.moverWins && r.complete);
    assert.deepStrictEqual(r.wins.map(code => A.notation(Any.toOriginalMove(code, size, positions[38].width), size)).sort(), ["hc2", "vc3"]);
    // The same without the pockets' heap, fence by fence.
    const plain = E.solve(state, {maxNodes: 2000000, split: false});
    assert.deepStrictEqual(plain.wins.sort(), r.wins.sort());
});
