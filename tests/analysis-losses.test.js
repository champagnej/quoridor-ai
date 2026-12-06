"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const A = require("../src/js/analysis.js");
const {loadReferee} = require("../harness/map-start.js");
const src = path.resolve(__dirname, "../src/js");
const {Game} = loadReferee(src);
const context = {self: {}};
vm.runInNewContext(fs.readFileSync(path.join(src, "net-weights.js"), "utf8"), context);
const {QNetWeights} = context.self;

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

test("a lightly searched played line uses the full search after the move for either player", () => {
    const best = [[0, 0], null, null], move = [[0, 1], null, null];
    for (const [by, root, line, next] of [["human", 0.63, 0.41, 0.54], ["bot", 0.37, 0.59, 0.46]]) {
        const before = {bestMove: best, humanChance: root, lines: [{moves: [move], share: 0.028, humanChance: line}]};
        const moves = [{by, move}];
        assert.equal(A.lossMark(A.losses([before, {humanChance: next}], moves)[0]), "");
        assert.equal(A.losses([before], moves)[0], undefined);
        assert.equal(A.losses([before, {humanChance: next, solved: true}], moves)[0], undefined);
        assert.equal(A.losses([before], [{by, move: best}])[0], 0);
    }
});

test("missing an immediate win still counts as a blunder", () => {
    const map = require("../src/js/maps.js").clean({bottom: [1, 4], top: [7, 4]});
    const moves = [{by: "human", move: [[1, 3], null, null]}];
    const positions = A.replay({humanFirst: true, map: {map}, moves}, Game);
    const results = [];
    A.analyze(positions, 200, QNetWeights, r => { results[r.ply] = r; }, true, moves);
    assert.equal(A.lossMark(A.losses(results, moves)[0]), "??");
});

test("Kevin game: the deep pass clears ply 34, withholds ply 36 and keeps the blunder at ply 38", () => {
    const prefix = "p14 p74 p24 p64 p34 h34 p33 h32 p34 v24 v54 p54 h43 v04 v74 h53 h41 h51 p33 v21 "
        + "p32 h22 p33 p53 p34 p52 p24 p51 p14 p50 p13 p40 p12 p30 h00 v02 p11 p31";
    const moves = prefix.split(" ").map(([kind, row, col], i) => {
        const move = [null, null, null];
        move["phv".indexOf(kind)] = [Number(row), Number(col)];
        return {by: i % 2 ? "human" : "bot", move};
    });
    const start = 33;
    const positions = A.replay({humanFirst: false, moves}, Game).slice(start);
    const played = moves.slice(start), results = [];
    A.analyze(positions, A.DEEP_SEARCHES, QNetWeights, r => { results[r.ply] = r; }, true, played);
    const losses = A.losses(results, played);
    assert.ok(losses[0] < 10, "ply 34 keeps its chance when both moves get a full search");
    assert.equal(losses[2], undefined, "ply 36 needs a better-supported reply before grading");
    assert.equal(A.lossMark(losses[4]), "??");
});
