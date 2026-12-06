"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), path = require("node:path");
const Any = require("../src/js/engine-any.js");
const QMaps = require("../src/js/maps.js");
const {MapSolution} = require("../src/js/solve-map.js");
const {Solver, WIN} = require("../harness/advisor/exact.js");
const {Game} = require("../harness/map-start.js").loadReferee(path.resolve(__dirname, "../src/js"));

function rng(seed) { return max => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 * max) | 0; }

// The start of a game on this map as the app makes it: side 2 plays the map turned around.
function start(map, humanFirst = true, headStart = 0) {
    const m = humanFirst ? QMaps.clean(map) : QMaps.rotate(map);
    return Any.State.fromOriginal(new Game(humanFirst, false, {human: m.walls.bottom, bot: m.walls.top}, m, headStart));
}

// Random positions from random games, each checked against the brute-force search.
function agreeWithExact(sol, root, count, seed) {
    const rand = rng(seed);
    let checked = 0;
    for (let g = 0; checked < count && g < count * 10; g++) {
        const s = root.clone();
        for (let i = rand(14); i > 0 && s.winner === -1; i--) {
            const moves = sol.moveValues(s);
            s.play(moves[rand(moves.length)].move);
        }
        if (s.winner !== -1 || s.extra[0] || s.extra[1]) continue;
        const exact = new Solver(s, 21);
        exact.maxNodes = 3e5;
        let v;
        try { v = exact.solve(0); } catch (e) { continue; }
        if (v === 0) continue;
        assert.equal(sol.probe(s).result, v === WIN ? "win" : "loss", `game ${g}`);
        const best = sol.bestMove(s), here = sol.probe(s);
        assert.deepEqual([best.result, best.plies], [here.result, here.plies], `best move keeps the result, game ${g}`);
        checked++;
    }
    assert.ok(checked >= count / 2, `only ${checked} positions checked`);
}

const small = {size: 5, width: 5, bottom: [4, 2], top: [0, 2], walls: {bottom: 1, top: 1}};
const odd = {size: 5, width: 6, bottom: [4, 1], top: [0, 4], walls: {bottom: 1, top: 2},
    barriers: [[2, 0], [2, 5], [1, 3]], goals: {bottom: [[0, 0], [0, 1], [0, 2]], top: [[4, 3], [4, 4], [4, 5]]}};

// Build each table once, even when several tests query different starts or round-trip it.
let smallSolution, oddSolution;

test("5x5 with one fence each: the second player wins (Slatton's table) and every checked position agrees with exact.js", () => {
    const root = start(small), sol = smallSolution ??= new MapSolution(root).solve();
    assert.deepEqual(sol.probe(root), {result: "loss", plies: 12});
    agreeWithExact(sol, root, 30, 5);
});

test("an odd map: both sides share one table, and it agrees with exact.js from either side", () => {
    const a = start(odd, true), b = start(odd, false);
    assert.equal(MapSolution.keyFor(a), MapSolution.keyFor(b));
    const sol = oddSolution ??= new MapSolution(a).solve();
    agreeWithExact(sol, a, 10, 9);
    // The turned map's start is the same game seen from the other side.
    const other = sol.forStart(b);
    assert.deepEqual(other.probe(b), sol.probe(a));
    agreeWithExact(other, b, 10, 13);
});

test("a saved table reads back the same", () => {
    const sol = oddSolution ??= new MapSolution(start(odd)).solve();
    const record = structuredClone(sol.toRecord());
    const back = MapSolution.fromRecord(start(odd, false), record);
    assert.deepEqual(back.values, sol.values);
    assert.deepEqual(back.probe(start(odd, false)), sol.forStart(start(odd, false)).probe(start(odd, false)));
    assert.throws(() => MapSolution.fromRecord(start(small), record), /another map/);
    assert.throws(() => MapSolution.fromRecord(start(odd), {...record, v: 2}), /another map/);
});

test("a head start is searched on top of the table", () => {
    const sol = smallSolution ??= new MapSolution(start(small)).solve();
    const ahead = start(small, true, 1);
    assert.equal(ahead.extra[0] + ahead.extra[1], 1);
    const r = sol.probe(ahead), best = sol.moveValues(ahead)[0];
    assert.deepEqual(r, {result: best.result, plies: best.plies});
    // Two moves in a row on 5x5 with one fence each turns the second player's win around.
    assert.equal(r.result, "win");
});

test("the size estimate refuses maps over the memory cap before solving", () => {
    const big = new MapSolution(start({...small, walls: {bottom: 3, top: 3}}), {cap: 64 * 1048576});
    assert.ok(big.estimate().bytes > 64 * 1048576);
    assert.throws(() => big.solve(), /over the 64 MB cap/);
});

test("a legal nonterminal deadlock is a draw, including with a head start", () => {
    const barriers = Array.from({length: 25}, (_, i) => [Math.floor(i / 5), i % 5])
        .filter(([r, c]) => r !== 2 || (c !== 2 && c !== 3));
    const map = QMaps.clean({size: 5, bottom: [2, 2], top: [2, 3], barriers,
        goals: {bottom: [[2, 3]], top: [[2, 2]]}, walls: {bottom: 0, top: 0}});
    const referee = new Game(true, false, null, map);
    assert.equal(referee.winner, null);
    const root = Any.State.fromOriginal(referee), solution = new MapSolution(root).solve();
    assert.equal(root.winner, -1);
    assert.deepEqual(solution.moveValues(root), []);
    assert.deepEqual(solution.probe(root), {result: "draw", plies: null});
    assert.deepEqual(solution.probe(start(map, true, 1)), {result: "draw", plies: null});
});
