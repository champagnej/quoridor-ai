"use strict";
// The winning line plays the strongest move for both sides (his ask, 2026-12-07).
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Any = require("../src/js/engine-any.js");
const A = require("../src/js/analysis.js");
const T = require("../src/js/tactics.js");
const {BestLine, cost} = require("../src/js/best-line.js");
const {MapSolution} = require("../src/js/solve-map.js");
const QMaps = require("../src/js/maps.js");
const puzzles = require("../src/data/puzzles.json");
const {Game} = require("../harness/map-start.js").loadReferee(path.resolve(__dirname, "../src/js"));

// Labs: 11 public puzzles keep their 1.0.39 lines and hold the fixed tie-break's lines under "labs" (night-bestline).
const byId = id => { const p = puzzles.find(p => p.id === id); return p.labs ? {...p, ...p.labs} : p; };
const stateOf = p => Any.State.fromOriginal(T.restore(p, Game));
const code = (p, move) => Any.fromOriginalMove(move, p.board.rows, p.board.cols);

test("exact distances agree with the solved 5x5 map, fences in hand included", () => {
    const map = QMaps.clean({name: "t", size: 5, width: 5, bottom: [4, 2], top: [0, 2], walls: {bottom: 1, top: 1}});
    const start = Any.State.fromOriginal(new Game(true, false, {human: 1, bot: 1}, map));
    const solved = new MapSolution(start).solve().forStart(start), mine = new BestLine();
    let seed = 7;
    const rand = n => (seed = (seed * 48271) % 2147483647) % n;
    let state = start.clone(), checked = 0;
    for (let i = 0; i < 300; i++) {
        const list = solved.moveValues(state), got = mine.value(state);
        assert.deepEqual({result: got.result, plies: got.plies}, {result: list[0].result, plies: list[0].plies});
        checked++;
        state.play(list[rand(list.length)].move);
        if (state.winner !== -1) state = start.clone();
    }
    assert.equal(checked, 300);
});

// The tie-break was sign-flipped: of two equally fast wins it took the one with the worse path count, here a fence in
// the corner instead of the step toward goal.
test("among equally fast wins the winner takes the best path count", () => {
    const map = QMaps.clean({name: "t", size: 5, width: 5, bottom: [4, 2], top: [0, 2], walls: {bottom: 1, top: 1}});
    const state = Any.State.fromOriginal(new Game(true, false, {human: 1, bot: 1}, map));
    const at = move => Any.fromOriginalMove(move, 5, 5);
    state.play(at([null, [1, 0], null]));
    const solver = new BestLine(), plies = solver.value(state).plies;
    const step = at([[1, 2], null, null]), fence = at([null, [0, 0], null]);
    const values = solver.moveValues(state);
    for (const move of [step, fence]) {
        const m = values.find(v => v.move === move);
        assert.deepEqual([m.result, m.plies], ["win", plies]);
    }
    assert.equal(solver.best(state), step);
    // Without Labs the app keeps the 1.0.39 rule, which took the fence.
    assert.equal(new BestLine({winTie: -1}).best(state), fence);
});

// The four whose old line let the defender fold early or the winner dawdle, and a sample across fence counts.
const CHECKED = ["small-5x5-5477:9", "small-5x5-363:9", "small-5x5-5717:9", "small-5x5-5830:9", "small-5x5-5680:4",
    "small-5x5-6162:4", "selfplay-9x9-6739:58", "selfplay-9x9-6201:48", "selfplay-9x9-6409:44", "selfplay-9x9-6604:22",
    "selfplay-9x9-20155:43", "small-5x5-5662:6"];

test("shipped lines are the strongest play on both sides, with the true win length and refutations", () => {
    for (const id of CHECKED) {
        const p = byId(id), state = stateOf(p), solver = new BestLine();
        assert.ok(cost(state) <= 8e6, id);
        assert.deepEqual(p.line.map(m => code(p, m)), solver.line(state), id);
        assert.equal(p.plies, solver.value(state).plies, id);
        assert.equal(p.winIn, Math.ceil(p.plies / 2), id);
        const wins = solver.moveValues(state).filter(m => m.result === "win");
        assert.deepEqual(wins.map(m => m.move), [code(p, p.move)], id);
        for (const [wrong, reply] of p.refutes) {
            const child = state.clone();
            child.play(code(p, wrong));
            const answer = solver.moveValues(child).find(m => m.move === code(p, reply));
            assert.deepEqual([answer.result, answer.plies], ["win", solver.value(child).plies], id);
            assert.equal(answer.move, solver.best(child), id);
        }
    }
});

// A 9x9 line the flipped tie-break had changed. Too big for the sample above, so only its line is checked.
test("a shipped 9x9 line takes the winner's best path count", () => {
    const p = byId("selfplay-9x9-5964:22");
    assert.deepEqual(p.line.map(m => code(p, m)), new BestLine({keep: 12000}).line(stateOf(p)));
});

test("every shipped puzzle's win length matches its line", () => {
    for (const p of puzzles) {
        // The shown line is shorter than the forced length when the loser could only stall by walking backwards.
        assert.ok(p.line.length <= p.plies, p.id);
        assert.equal(p.winIn, Math.ceil(p.plies / 2), p.id);
        for (const c of p.candidates) {
            if (c.proven === "loss") assert.ok(p.refutes.some(r => JSON.stringify(r) === JSON.stringify([c.move, c.reply])), p.id);
        }
    }
});

// After the key move the old Analysis showed a defence that lost sooner than it had to (h6, d4 and g4 here).
test("Analysis shows the strongest onward defence in a lost position and plays the whole line best", () => {
    globalThis.self ??= globalThis;
    require("../src/js/net-weights.js");
    for (const id of ["selfplay-9x9-6409:44", "selfplay-9x9-6604:22", "selfplay-9x9-6739:58"]) {
        const p = byId(id);
        const record = {type: "tactics", humanFirst: p.position.humanFirst,
            puzzle: {board: p.board, position: p.position}, moves: [{move: p.line[0]}]};
        const game = A.replay(record, Game)[1];
        let result;
        A.analyze([game], 200, globalThis.QNetWeights, r => { result = r; });
        const state = Any.State.fromOriginal(game), solver = new BestLine();
        assert.equal(result.solved, true, id);
        assert.equal(result.winRate, 0, id);
        assert.deepEqual(result.lines[0].moves.map(m => code(p, m)), solver.line(state, 6), id);
        assert.deepEqual(result.bestMove, result.lines[0].moves[0], id);
        const first = solver.moveValues(state).find(m => m.move === code(p, result.bestMove));
        assert.ok(first.state.dist(state.toMove) <= state.dist(state.toMove), id);
    }
});

// Labs only (night-labsall): without Labs the analysis worker keeps the 1.0.39 tie-break, so it still shows the fence.
test("Analysis takes the fixed winner tie-break only with Labs on", () => {
    globalThis.self ??= globalThis;
    require("../src/js/net-weights.js");
    // Standard 9x9 with 1 fence each, after White's corner fence: two equally fast wins, a step and a fence.
    const record = {humanFirst: true, fences: {human: 1, bot: 1}, moves: [{move: [null, [1, 0], null]}]};
    const best = labs => {
        A.setLabs(labs);
        let result;
        A.analyze([A.replay(record, Game)[1]], 200, globalThis.QNetWeights, r => { result = r; });
        return result.bestMove;
    };
    const game = A.replay(record, Game)[1], state = Any.State.fromOriginal(game);
    const exact = winTie => Any.toOriginalMove(new BestLine({winTie}).best(state), game.size, game.width);
    try {
        assert.notDeepEqual(exact(-1), exact(1));
        assert.deepEqual(best(false), exact(-1));
        assert.deepEqual(best(true), exact(1));
    } finally {
        A.setLabs(true);
    }
});

test("proofs give an exact count when solvable and mark the prover's count as an upper limit", () => {
    const p = byId("selfplay-9x9-6409:44");
    const reports = [];
    A.proveLate([T.restore(p, Game)], r => reports.push(r));
    assert.equal(reports[0].moves, p.winIn);
    assert.equal(reports[0].atMost, false);
});

// His report, 2026-12-07: "red guy ran backwards when i was clearly winning like it just gave up".
test("after the asked moves, no shown line walks the losing side away from its goal", () => {
    for (const p of [...puzzles, ...require("../src/data/puzzles-multi.json"), ...require("../src/data/puzzles-calc.json")]) {
        const game = T.restore(p, Game), asked = 2 * T.forcedCount(p) - 1;
        p.line.forEach((move, ply) => {
            const side = game.turn % 2, before = Any.State.fromOriginal(game).dist(side);
            game.doMove(move, true);
            if (ply >= asked && ply % 2) assert.ok(Any.State.fromOriginal(game).dist(side) <= before, `${p.id} ply ${ply + 1}`);
        });
    }
});
