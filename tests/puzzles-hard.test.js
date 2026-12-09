"use strict";
// The hard set loads in Labs Tactics. These checks hold it to the live rules.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Any = require("../src/js/engine-any.js");
const T = require("../src/js/tactics.js");
const {BestLine} = require("../src/js/best-line.js");
const {positionKey, solverKey} = require("../harness/redo-hard.js");
// A "labs" line is the fixed winner tie-break's (night-bestline). Without Labs the app keeps the line outside it.
const puzzles = require("../src/data/puzzles-hard.json").map(p => p.labs ? {...p, ...p.labs} : p);
const {Game} = require("../harness/map-start.js").loadReferee(path.resolve(__dirname, "../src/js"));

test("hard puzzles: unique winning moves, best-defense replies, a full winning line", () => {
    for (const p of puzzles) {
        const game = T.restore(p, Game), state = Any.State.fromOriginal(game);
        const me = state.toMove, solver = new BestLine();
        const codes = p.line.map(m => Any.fromOriginalMove(m, p.board.rows, p.board.cols));
        assert.ok(p.forcedMoves >= 2 && p.idea, p.id);
        assert.deepEqual(p.line[0], p.move, p.id);
        assert.equal(solver.value(state).plies, p.plies, p.id);
        codes.forEach((code, ply) => {
            assert.equal(state.winner, -1, p.id);
            if (state.toMove === me && ply < 2 * p.forcedMoves - 1) {
                const wins = solver.moveValues(state).filter(m => m.result === "win");
                assert.deepEqual(wins.map(m => m.move), [code], `${p.id} ply ${ply}`);
            } else {
                assert.equal(solver.best(state), code, `${p.id} ply ${ply}`);
            }
            state.play(code);
        });
        assert.equal(state.winner, me, p.id);
    }
});

test("hard puzzles: at most 20 fences, no position shared with a live puzzle or another hard one", () => {
    const seen = new Set();
    for (const name of ["puzzles", "puzzles-multi", "puzzles-calc", "puzzles-middle"]) {
        for (const p of require(`../src/data/${name}.json`)) seen.add(positionKey(p));
    }
    for (const p of puzzles) {
        const {fences, fixed, left} = p.position;
        assert.ok(fences.length + fixed.length + left[0] + left[1] <= 20, p.id);
        const key = positionKey(p);
        assert.ok(!seen.has(key), p.id);
        seen.add(key);
    }
});

test("hard puzzles: none starts at a position another one already passes through", () => {
    const at = (p, game) => positionKey({...p, position: {...p.position, turn: game.turn,
        bottom: pawn(game, true), top: pawn(game, false), left: game.board.pawns.map(x => x.numberOfLeftWalls),
        fences: [...p.position.fences, ...placed(p, game)]}});
    const pawn = (game, human) => {
        const {row, col} = game.board.pawns.find(x => x.isHumanSide === human).position;
        return [row, col];
    };
    const placed = (p, game) => p.line.slice(0, game.turn - p.position.turn).filter(m => !m[0])
        .map(([, h, v]) => h ? ["h", ...h] : ["v", ...v]);
    const starts = new Map(puzzles.map(p => [positionKey(p), p.id]));
    for (const p of puzzles) {
        const game = T.restore(p, Game);
        for (let ply = 0; ply < 2 * p.forcedMoves - 1; ply++) {
            game.doMove(p.line[ply], true);
            if (ply % 2) assert.ok(!starts.has(at(p, game)), `${starts.get(at(p, game))} is inside ${p.id}`);
        }
    }
});

test("hard puzzles: both sides hold a fence, and no two ask for the same moves, here or in a live set", () => {
    const seen = new Map();
    for (const name of ["puzzles-multi", "puzzles-calc", "puzzles-middle"]) {
        for (const p of require(`../src/data/${name}.json`)) if (p.forcedMoves > 1) seen.set(solverKey(p), p.id);
    }
    for (const p of puzzles) {
        assert.ok(p.position.left.every(n => n > 0), p.id);
        const key = solverKey(p);
        assert.ok(!seen.has(key), `${p.id} repeats ${seen.get(key)}`);
        seen.set(key, p.id);
    }
});

test("hard puzzles: no two end on the same key move from the same squares", () => {
    const seen = new Map();
    for (const p of puzzles.map(T.orient)) {
        const {position: pos} = p, asked = 2 * p.forcedMoves - 1, pawns = [pos.bottom, pos.top];
        let side = (pos.turn % 2 === 0) === !!pos.humanFirst ? 0 : 1;
        for (const [step] of p.line.slice(0, asked - 1)) {
            if (step) pawns[side] = step;
            side = 1 - side;
        }
        const key = JSON.stringify([p.board, pawns, p.line.slice(asked - 1)]);
        assert.ok(!seen.has(key), `${p.id} ends like ${seen.get(key)}`);
        seen.set(key, p.id);
    }
});
