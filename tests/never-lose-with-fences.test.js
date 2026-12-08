"use strict";
// His rule (2026-12-03): "if the bot loses and never places a fence, and has a fence to place... then that is failure
// of the bot", "because that should never happen". The one exception he agreed to: no legal fence could ever have
// made the winner's path longer. The runner plays him as a pawn that only walks its shortest path.
const test = require("node:test"), assert = require("node:assert/strict"), path = require("node:path");
const Q = require("../src/js/engine.js"), Any = require("../src/js/engine-any.js"), {Bot} = require("../src/js/bot.js");
const M = require("../src/js/maps.js"), {loadReferee} = require("../harness/map-start.js");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

function mulberry32(a) {
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function runnerStep(game) {
    const pawn = game.pawnOfTurn, dist = game.distancesToGoal(pawn);
    const steps = game.getArrOfValidNextPositionTuples();
    steps.sort((a, b) => dist[a[0]][a[1]] - dist[b[0]][b[1]] || a[1] - b[1]);
    return [steps[0], null, null];
}

// Could any legal fence make the runner's path longer right now?
function fenceCouldDelay(game) {
    const runner = game.pawnOfNotTurn, {row, col} = runner.position;
    const before = game.distancesToGoal(runner)[row][col];
    for (const [kind, slots] of [[1, game.validNextWalls.horizontal], [2, game.validNextWalls.vertical]]) {
        for (let r = 0; r < slots.length; r++) for (let c = 0; c < slots[r].length; c++) {
            if (!slots[r][c]) continue;
            const g = Game.clone(game), move = [null, null, null];
            move[kind] = [r, c];
            if (!g.doMove(move, true)) continue;
            if (g.distancesToGoal(g.board.pawns[runner.index])[row][col] > before) return true;
        }
    }
    return false;
}

function play({map = null, fences, headStart = 0, seed, maxIters = 4000}) {
    const game = new Game(true, false, fences, map && M.clean(map), headStart);
    const engine = Any.usesGeneric(game) ? Any : Q;
    // Expert's score settings at a test-sized search; one bot for the whole game, like the worker.
    const bot = new Bot({maxIters, timeMs: Infinity, marginPlay: 1, scoreWeight: 0.2, scoreScale: 4,
        openingMoves: 0, rand: mulberry32(seed)});
    let placed = 0, couldDelay = false;
    for (let ply = 0; ply < 400 && game.winner === null; ply++) {
        if (game.pawnOfTurn.isHumanPlayer) { assert.ok(game.doMove(runnerStep(game), true)); continue; }
        if (!couldDelay && game.pawnOfTurn.numberOfLeftWalls > 0 && fenceCouldDelay(game)) couldDelay = true;
        const code = bot.chooseMove(engine.State.fromOriginal(game));
        const move = engine.toOriginalMove(code, game.size, game.width);
        assert.ok(game.doMove(move, true), "bot move must be legal: " + JSON.stringify(move));
        if (move[1] || move[2]) placed++;
    }
    assert.notEqual(game.winner, null, "the game must finish");
    return {botLost: game.winner.isHumanPlayer, placed, couldDelay};
}

const cases = [
    ["his 19x19 center map, unlimited fences vs 10", {seed: 1, maxIters: 768, fences: {human: 100, bot: 10},
        map: {size: 19, goals: {bottom: [[9, 9]], top: [[9, 9]]}, bottom: [18, 9], top: [0, 9]}}],
    ["9x9 with a 2-move head start, unlimited fences vs 5", {seed: 2, fences: {human: 100, bot: 5}, headStart: 2}],
    ["5x5, runner first, unlimited fences vs 3", {seed: 3, fences: {human: 100, bot: 3}, map: {size: 5}}],
    ["7x7, runner first, unlimited fences vs 5", {seed: 4, fences: {human: 100, bot: 5}, map: {size: 7}}],
];

for (const [name, setup] of cases) {
    test("the bot never loses with unused fences that could have slowed the winner: " + name, () => {
        const {botLost, placed, couldDelay} = play(setup);
        assert.ok(!(botLost && placed === 0 && couldDelay),
            "the bot lost without placing one of its fences, though a fence could have lengthened the winner's path");
    });
}

// His game on 0.17.0: both walked straight to the shared center goal. With him one step away, Expert stepped too
// and lost, though a fence would have made him walk around. Here it must fence.
test("one step from losing on his 19x19 center map, the bot fences instead of stepping", () => {
    const map = M.clean({size: 19, goals: {bottom: [[9, 9]], top: [[9, 9]]}, bottom: [18, 9], top: [0, 9]});
    const game = new Game(true, false, {human: 100, bot: 10}, map);
    for (let i = 1; i <= 8; i++) {
        assert.ok(game.doMove([[18 - i, 9], null, null], true));
        if (i < 8) assert.ok(game.doMove([[i, 9], null, null], true));
    }
    const {row, col} = game.pawnOfNotTurn.position;
    assert.equal(game.distancesToGoal(game.pawnOfNotTurn)[row][col], 1);
    const bot = new Bot({maxIters: 4096, timeMs: Infinity, marginPlay: 1, scoreWeight: 0.2, scoreScale: 4,
        openingMoves: 0, rand: mulberry32(7)});
    const move = Any.toOriginalMove(bot.chooseMove(Any.State.fromOriginal(game)), 19, 19);
    assert.ok(move[1] || move[2], "expected a fence, got " + JSON.stringify(move));
    assert.ok(game.doMove(move, true), "the fence must be legal");
    assert.ok(game.distancesToGoal(game.pawnOfTurn)[row][col] > 1, "the fence must prevent the immediate win");
});
