"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), path = require("node:path");
const Any = require("../src/js/engine-any.js"), {Bot} = require("../src/js/bot.js");
const {loadReferee} = require("../harness/map-start.js");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

function rng(seed) {
    return max => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 * max) | 0;
}

function randomGame(rows, cols, seed, barrierFences) {
    const rand = rng(seed);
    for (;;) {
        const map = {size: rows, width: cols, bottom: [rows - 1, rand(cols)], top: [0, rand(cols)],
            goals: {bottom: [[0, rand(cols)], [1, rand(cols)]], top: [[rows - 1, rand(cols)], [rows - 2, rand(cols)]]},
            walls: {bottom: 100, top: 100}, barrierFences, fences: [], barriers: []};
        for (let i = 0; i < rows / 2; i++) map.barriers.push([1 + rand(rows - 2), rand(cols)]);
        for (let i = 0; i < rows / 5; i++) map.fences.push([rand(2) ? "h" : "v", rand(rows - 1), rand(cols - 1)]);
        try {
            return new Game(seed % 2 === 0, false, null, map, barrierFences ? 3 : -2);
        } catch (error) {
            if (!String(error.message).startsWith("map:")) throw error;
        }
    }
}

test("generic engine agrees with the referee at every ply of seeded games", () => {
    const dimensions = [5, 7, 11, 13, 19].map(size => [size, size]);
    if (new Game(true).width !== undefined) dimensions.push([5, 19], [9, 7], [13, 9], [19, 5]);
    for (const [rows, cols] of dimensions) {
        for (let seed = 1; seed <= 4; seed++) {
            const rand = rng(seed + 1984), game = randomGame(rows, cols, rows * 33 + seed, seed % 2 === 0);
            const state = Any.State.fromOriginal(game);
            const buf = new Int16Array(8), dist = new Float64Array(rows * cols), fenceDists = [0, 0];
            for (let ply = 0; ply < 55; ply++) {
                const context = `${rows}x${cols}, seed ${seed}, ply ${ply}`;
                const imported = Any.State.fromOriginal(Game.clone(game));
                assert.ok(state.samePosition(imported), context);
                for (const p of [0, 1]) {
                    const expected = game.distancesToGoal(game.board.pawns[p]).flat();
                    assert.deepEqual(Array.from(state.distMap(p, dist)), Array.from(expected), context);
                    assert.equal(state.dist(p), expected[state.pos[p]], context);
                }
                if (game.winner !== null) break;
                const pawns = Array.from(buf.subarray(0, state.pawnMoves(buf))).sort((a, b) => a - b);
                const refPawns = Array.from(game.getArrOfValidNextPositionTuples(), ([r, c]) => r * cols + c);
                assert.deepEqual(pawns, refPawns, context);
                const candidates = new Set(state.wallCandidates(false));
                const pruned = new Set(state.wallCandidates(true));
                const op = state.toMove ^ 1, before = state.dist(op);
                const fences = [];
                for (let m = state.H0; m < state.numMoves; m++) {
                    const move = Any.toOriginalMove(m, rows, cols), id = m - state.H0;
                    const legal = candidates.has(id) && state.fenceDistances(id, fenceDists);
                    assert.equal(legal, game.isPossibleNextMove(move), `${context}, fence ${m}`);
                    if (legal) {
                        if (fenceDists[op] > before) assert.ok(pruned.has(id), `${context}, delaying fence ${m}`);
                        fences.push(m);
                    }
                }
                if (!pawns.length && !fences.length) break;
                const t = state.toMove, map = state.distanceMap(t);
                const progress = pawns.filter(m => map[m] < map[state.pos[t]]);
                let choices = progress.length ? progress : pawns;
                if (fences.length && (!pawns.length || rand(4) === 0)) choices = fences;
                const m = choices[rand(choices.length)], move = Any.toOriginalMove(m, rows, cols);
                assert.equal(Any.fromOriginalMove(move, rows, cols), m, context);
                assert.equal(state.canPlay(m), true, context);
                assert.equal(game.doMove(move, true), true, context);
                state.play(m);
                assert.equal(state.winner, game.winner?.index ?? -1, context);
            }
        }
    }
});

test("generic search sees a win on the second move of a head start", () => {
    const map = {size: 5, bottom: [4, 2], top: [0, 0], goals: {bottom: [[2, 2]], top: [[1, 0]]}};
    const game = new Game(true, false, {human: 0, bot: 0}, map, 1);
    const state = Any.State.fromOriginal(game);
    const bot = new Bot({maxIters: 300, timeMs: Infinity, scoreWeight: 0.2, rand: () => 0.5});
    assert.deepEqual(Any.toOriginalMove(bot.chooseMove(state), 5), [[3, 2], null, null]);
    assert.equal(bot.lastStats.winRate, 1);
    assert.equal(bot.lastStats.solved, undefined);
});

test("unpruned search keeps move codes and child counts above 255", () => {
    const state = Any.State.fromOriginal(new Game(true, false, null, {size: 19, bottom: [18, 9], top: [0, 9]}));
    const bot = new Bot({maxIters: 4, timeMs: Infinity, pruneWalls: false});
    const move = bot.chooseMove(state);
    assert.ok(state.canPlay(move));
    assert.equal(bot.prevRoot.children.length, 651);
    assert.equal(bot.prevRoot.children.at(-1).move, state.numMoves - 1);
});
