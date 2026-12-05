"use strict";
// Position links (his ask, 2026-12-05: "can you link the positions so i can get to them easily?").
const test = require("node:test"), assert = require("node:assert/strict");
const A = require("../src/js/analysis.js");

test("a link gives the game code and the ply", () => {
    assert.deepEqual(A.parseLink("#game=9qmm&ply=8"), {code: "9qmm", ply: 8});
    assert.deepEqual(A.parseLink("#game=9QMM"), {code: "9qmm", ply: 0});
    assert.deepEqual(A.parseLink("#game=9qmm&ply=-3"), {code: "9qmm", ply: 0});
    assert.equal(A.parseLink("#map=abc"), null);
    assert.equal(A.parseLink("#beat"), null);
    assert.equal(A.parseLink("#game="), null);
    assert.equal(A.parseLink(""), null);
});

test("a game is found by its code or its whole id", () => {
    const games = {
        "2026-12-01T16-50-35-712Z-jwxy": {id: "2026-12-01T16-50-35-712Z-jwxy"},
        "2026-12-02T10-00-00-000Z-9qmm": {id: "2026-12-02T10-00-00-000Z-9qmm"},
    };
    assert.equal(A.findGame(games, "9qmm").id, "2026-12-02T10-00-00-000Z-9qmm");
    assert.equal(A.findGame(games, "2026-12-01T16-50-35-712Z-jwxy").id, "2026-12-01T16-50-35-712Z-jwxy");
    assert.equal(A.findGame(games, "zzzz"), null);
    assert.equal(A.linkCode(games["2026-12-01T16-50-35-712Z-jwxy"]), "jwxy");
});
