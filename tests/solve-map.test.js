"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), path = require("node:path");
const Any = require("../src/js/engine-any.js");
const QMaps = require("../src/js/maps.js");
const fs = require("node:fs"), vm = require("node:vm");
const solve = require("../src/js/solve-map.js");
const {MapSolution} = solve;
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

test("the solve worker reads and remembers a new starting position from an existing table", async t => {
    const root = start(small), table = smallSolution ??= new MapSolution(root).solve();
    const memory = new Map();
    t.mock.method(solve.Store, "get", async (store, key) => structuredClone(memory.get(store + ":" + key)));
    t.mock.method(solve.Store, "put", async (store, key, value) => memory.set(store + ":" + key, structuredClone(value)));
    await solve.saveSolution(table);
    await solve.noteStart(table, root);
    const game = new Game(true, false, {human: 1, bot: 1}, QMaps.clean(small), 1);
    const ahead = Any.State.fromOriginal(game), expected = table.probe(ahead);
    assert.equal((await solve.solvedInfo(ahead)).result, null);

    let reply;
    const context = vm.createContext({QEngineAny: Any, QSolveMap: solve, onmessage: null,
        importScripts() {}, postMessage: data => { reply = data; }});
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../src/js/solve-worker.js"), "utf8"), context);
    await context.onmessage({data: {game, check: true}});
    assert.equal(reply.solved, true);
    assert.deepEqual(reply.result, expected);
    assert.deepEqual((await solve.solvedInfo(ahead)).result, expected);
});

test("a changed setup clears the selected Perfect level and the card labels plies", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../src/js/solve-card.js"), "utf8");
    const el = {textContent: ""};
    const context = vm.createContext({document: {getElementById: () => el}});
    const Card = vm.runInContext(src + "\nSolveCard", context);
    const view = {mapEditor: {map: small}, fences: {human: 1, bot: 1}, headStart: 0,
        levelId: "perfect_level", selectLevel(id) { this.levelId = id; }, renderLevel() {}};
    const card = new Card(view);
    card.startGame = () => ({});
    card.ask = () => {};
    card.sig = JSON.stringify([small, view.fences, view.headStart]);
    card.solved = true;
    view.fences = {human: 0, bot: 0};
    card.refresh();
    assert.equal(card.solved, false);
    assert.equal(view.levelId, "expert_level");
    assert.equal(Card.verdict({result: "loss", plies: 12}, 0), "Black wins in 12 plies with perfect play");
    assert.equal(Card.verdict({result: "win", plies: 1}, 0), "White wins in 1 ply with perfect play");
});
