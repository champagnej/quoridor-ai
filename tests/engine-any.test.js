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

function fenceGains(game) {
    const before = game.board.pawns.map(pawn => game.distancesToGoal(pawn)[pawn.position.row][pawn.position.col]);
    const gains = [[], []];
    const size = game.size, width = game.width;
    for (const kind of [1, 2]) for (let r = 0; r < size - 1; r++) for (let c = 0; c < width - 1; c++) {
        const move = [null, null, null];
        move[kind] = [r, c];
        const trial = Game.clone(game);
        if (!trial.doMove(move, true)) continue;
        for (const [i, pawn] of trial.board.pawns.entries()) {
            const gain = trial.distancesToGoal(pawn)[pawn.position.row][pawn.position.col] - before[i];
            if (gain > 0) gains[i].push(gain);
        }
    }
    return gains;
}

test("a sealed corridor beats an exposed route of equal length when fences are plentiful", () => {
    const map = {size: 5, bottom: [4, 0], top: [0, 3], goals: {bottom: [[0, 0]], top: [[4, 3]]},
        barriers: Array.from({length: 5}, (_, r) => [r, 1])};
    const game = new Game(true, false, {human: 100, bot: 100}, map);
    const state = Any.State.fromOriginal(game);
    assert.equal(state.dist(0), state.dist(1));
    assert.equal(game.isPossibleNextMove([null, [2, 0], null]), false);
    const gains = fenceGains(game);
    assert.equal(gains[0].length, 0);
    assert.deepEqual(state.attackability()[0], {count: 0, steps: 0, biggest: 0});
    assert.equal(state.attackability()[1].count, gains[1].length);

    const bot = new Bot({rolloutPlies: 0});
    const high = bot.evaluate(state, false, 0);
    assert.ok(high > 0.95);
    state.wallsLeft.set([40, 40]);
    assert.ok(bot.evaluate(state, false, 0) < high);
    // His fences cannot touch a sealed corridor, so even two of ours count. More fences, bigger edge.
    state.wallsLeft.set([2, 2]);
    const few = bot.evaluate(state, false, 0);
    assert.ok(few > 0.6 && few < high);
});

test("the fence that finishes his tunnel costs more than it gains", () => {
    const record = require("../harness/map-set/positions/2026-12-04T05-28-25-263Z-nf06--21ce7ce2.json");
    const {replay} = require("../src/js/analysis.js");
    const ply = 25, game = replay(record, Game)[ply], before = Any.State.fromOriginal(game);
    const fenced = before.clone(), stepped = before.clone();
    fenced.play(Any.fromOriginalMove(record.moves[ply].move, 19));
    stepped.play(Any.fromOriginalMove([[0, 8], null, null], 19));
    assert.equal(fenced.dist(0), before.dist(0) + 2);
    assert.equal(fenced.attackability()[0].count, 0);
    const bot = new Bot({rolloutPlies: 0});
    assert.ok(bot.evaluate(fenced, false, 1) < bot.evaluate(stepped, false, 1));
});

test("8 steps behind is not a win just because his route can still be cut", () => {
    // His 13x13 "Control the center" game, unlimited fences. By ply 6 the bot's route was 14 steps and his was 6,
    // and the shipped Expert read 92%.
    const record = require("../harness/map-set/positions/2026-12-04T22-51-59-820Z-omn2--b4ed7ad4.json");
    const {replay} = require("../src/js/analysis.js");
    const state = Any.State.fromOriginal(replay(record, Game)[6]);
    assert.deepEqual([state.dist(0), state.dist(1)], [14, 6]);
    assert.deepEqual([...state.wallsLeft], [12 * 12 - 3, 12 * 12 - 3]);
    assert.ok(new Bot({rolloutPlies: 0}).evaluate(state, false, 0) < 0.2);
});

test("an exposed path can have two shortest detours cut at different distances", () => {
    const map = {size: 5, bottom: [4, 2], top: [0, 0], goals: {bottom: [[0, 3]], top: [[4, 0]]}};
    const game = new Game(true, false, {human: 100, bot: 100}, map);
    const expected = fenceGains(game)[0];
    assert.ok(expected.length > 0);
    assert.ok(Any.State.fromOriginal(game).attackability()[0].count > 0);
});

test("attack counts and summed detours are bounded by brute-force single-fence gains", () => {
    for (const [rows, cols] of [[5, 5], [5, 7], [7, 5]]) {
        for (let seed = 1; seed <= 12; seed++) {
            const game = randomGame(rows, cols, 419 + seed, seed % 2 === 0);
            const rand = rng(256 + seed);
            for (let ply = 0; ply < 12 && game.winner === null; ply++) {
                const state = Any.State.fromOriginal(game);
                if (ply % 3 === 0) {
                    const gains = fenceGains(game);
                    for (const [p, {count, steps}] of state.attackability().entries()) {
                        const context = `${rows}x${cols}, seed ${seed}, ply ${ply}, pawn ${p}`;
                        assert.ok(count >= 0 && count <= gains[p].length, context);
                        assert.ok(steps >= 0 && steps <= gains[p].reduce((a, b) => a + b, 0), context);
                        assert.equal(count === 0, gains[p].length === 0, context);
                        assert.equal(count === 0, steps === 0, context);
                    }
                }
                const pawns = [...game.getArrOfValidNextPositionTuples()].map(pawn => [pawn, null, null]);
                const walls = state.wallCandidates(false).map(id => Any.toOriginalMove(state.H0 + id, rows, cols))
                    .filter(move => game.isPossibleNextMove(move));
                const choices = walls.length && (rand(3) !== 0 || !pawns.length) ? walls : pawns;
                if (!choices.length) break;
                assert.ok(game.doMove(choices[rand(choices.length)], true));
            }
        }
    }
});
