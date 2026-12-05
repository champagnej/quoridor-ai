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

test("the Games list names the board and any fences that aren't its own", () => {
    const M = require("../src/js/maps.js");
    assert.deepEqual(A.boardLabel({}), {board: "Standard 9×9", fences: ""});
    assert.deepEqual(A.boardLabel({fences: {human: 100, bot: 100}}), {board: "Standard 9×9", fences: "∞ fences"});
    assert.deepEqual(A.boardLabel({fences: {human: 12, bot: 8}}), {board: "Standard 9×9", fences: "12/8 fences"});
    const center = M.clean({name: "Control the center 9×9", size: 9, width: 9, goals: {bottom: [[4, 4]], top: [[4, 4]]}});
    assert.deepEqual(A.boardLabel({map: {map: center, side: 1}, fences: {human: 10, bot: 10}}), {board: "Center 9×9", fences: ""});
    assert.deepEqual(A.boardLabel({map: {map: center, side: 2}, fences: {human: 25, bot: 25}}), {board: "Center 9×9", fences: "25 fences"});
    const mine = M.clean({name: "Hallway", size: 7, width: 5});
    assert.equal(A.boardLabel({map: {map: mine, side: 1}}).board, "Hallway 5×7");
});
