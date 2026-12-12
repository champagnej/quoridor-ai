"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Game = require("../src/js/game-four.js");
const Bot = require("../src/js/four-bot.js");
const Analysis = require("../src/js/analysis.js");
const {play, wilson} = require("../harness/four-match.js");

const step = (r, c) => [[r, c], null, null];
const horizontal = (r, c) => [null, [r, c], null];
const vertical = (r, c) => [null, null, [r, c]];
const pass = [null, null, null];
function put(game, positions) {
    game.turn = 0;
    positions.forEach(([row, col], seat) => { game.board.pawns[seat].position = {row, col}; });
}

test("the individual rule blocks a leader from second place, but saves its last fence", () => {
    const game = new Game();
    assert.deepEqual(Bot.rule(game), step(7, 4), "turn order makes White the initial leader");
    assert.ok(game.doMove(vertical(1, 5)));
    put(game, [[4, 4], [3, 5], [1, 4], [4, 7]]);
    assert.deepEqual(Bot.rule(game), vertical(3, 5));
    game.pawnOfTurn.numberOfLeftWalls = 1;
    assert.deepEqual(Bot.rule(game), step(3, 4));

    const urgent = new Game();
    assert.ok(urgent.doMove(vertical(1, 7)));
    put(urgent, [[4, 4], [3, 7], [1, 4], [4, 6]]);
    urgent.pawnOfTurn.numberOfLeftWalls = 1;
    assert.deepEqual(Bot.rule(urgent), vertical(3, 7));
});

test("both team bots can spend tempo on a human rival to improve their partner's chances", () => {
    const game = new Game();
    const team = [0, 1];
    assert.ok(game.doMove(horizontal(7, 2)));
    put(game, [[8, 4], [4, 4], [7, 4], [4, 7]]);
    game.pawnOfTurn.numberOfLeftWalls = 1;
    assert.deepEqual(Bot.rule(game), step(6, 4));
    assert.deepEqual(Bot.rule(game, {team}), horizontal(7, 4));
    assert.deepEqual(Bot.rule(game, {team: [0, 2]}), step(6, 4), "the leading partner can jump on their turn");

    const before = Game.clone(game);
    const result = Bot.search(game, {team, iterations: 128, ms: Infinity, random: () => 0.5});
    assert.deepEqual(result.move, horizontal(7, 4));
    assert.equal(result.iterations, 128);
    assert.ok(result.chances[1] > result.chances[0]);
    assert.ok(Math.abs(result.chances.reduce((sum, chance) => sum + chance, 0) - 1) < 1e-9);
    assert.deepEqual(game, before);
});

test("rule and search take an immediate center win and return exact terminal chances", () => {
    const hill = new Game("local-hill");
    put(hill, [[4, 3], [4, 8], [0, 4], [3, 4]]);
    assert.deepEqual(Bot.rule(hill, {team: [0, 1]}), step(4, 4));
    const result = Bot.search(hill, {team: [0, 1]});
    assert.deepEqual(result, {move: step(4, 4), chances: [1, 0, 0, 0], iterations: 0});
    assert.ok(hill.doMove(result.move));
    assert.deepEqual(Bot.search(hill).chances, [1, 0, 0, 0]);
    assert.equal(Bot.rule(hill), null);
});

test("a pawn blocked by other pawns has to play a fence if it has one, or pass", () => {
    const game = new Game();
    assert.ok(game.doMove(vertical(7, 0)));
    put(game, [[8, 0], [7, 0], [6, 0], [7, 1]]);
    assert.equal(game.validNextPositions.flat().some(Boolean), false);
    assert.equal(game.mustPass, false);
    assert.equal(game.doMove(pass), false);
    const withFence = Game.clone(game);
    assert.ok(withFence.doMove(Bot.rule(withFence)));

    game.pawnOfTurn.numberOfLeftWalls = 0;
    assert.equal(game.mustPass, true);
    assert.deepEqual(Bot.legalMoves(game), [pass]);
    assert.deepEqual(Bot.search(game, {iterations: 16}).move, pass);
    assert.ok(game.doMove(pass));
    assert.equal(game.pawnIndexOfTurn, 1);
    assert.equal(Analysis.notation(pass), "Pass");
});

test("seeded match records rotate through every pair and replay with the app referee", () => {
    const config = {mode: "team", baseline: "mcts", seed: 3601, iterations: 16, maxPlies: 125, type: "local-hill"};
    const seen = [];
    for (let i = 0; i < 6; i++) {
        const record = play(i, config);
        const replay = Analysis.replay(record);
        assert.equal(replay.at(-1).winner?.index ?? null, record.winner);
        assert.equal(replay.length, record.moves.length + 1);
        assert.ok(record.moves.every(({by}, turn) => by === "player" + (turn % 4 + 1)));
        seen.push(record.team.slice().sort().join(","));
    }
    assert.equal(new Set(seen).size, 6);
    assert.deepEqual(play(2, config), play(2, config));
    const [low, high] = wilson(200, 400);
    assert.ok(low > 0.45 && high < 0.55 && low < 0.5 && high > 0.5);
});

test("two bot teams finish legal games on rectangular and maximum-size custom boards", () => {
    const QMaps = require("../src/js/maps.js");
    const maps = [
        {size: 5, width: 8, barriers: [[2, 3], [3, 3]], fences: [["h", 1, 5]], barrierFences: false,
            goals: {bottom: [[1, 4]], right: [[3, 1]]}},
        {size: 19, barriers: [[9, 9], [14, 9], [4, 10]], fences: [["v", 11, 9]],
            bottom: [16, 8], left: [10, 7], top: [2, 10], right: [9, 12],
            goals: {bottom: [[11, 8]], left: [[9, 11]], top: [[7, 10]], right: [[10, 8]]}}
    ];
    for (const layout of maps) {
        const map = QMaps.clean({...layout, players: 4, walls: {bottom: 2, left: 2, top: 2, right: 2}});
        const game = new Game("local-four", {map});
        for (let ply = 0; ply < 80 && !game.winner; ply++) {
            const team = game.pawnIndexOfTurn % 2 === 0 ? [0, 2] : [1, 3];
            const {move, chances} = Bot.search(game, {team, iterations: 8, ms: Infinity, random: () => 0.5});
            assert.ok(chances.every(p => Number.isFinite(p) && p >= 0));
            assert.ok(Math.abs(chances.reduce((a, b) => a + b, 0) - 1) < 1e-9);
            assert.ok(game.doMove(move), `illegal move at ply ${ply}: ${JSON.stringify(move)}`);
            assert.ok(game.board.pawns.every(pawn => game._hasPath(pawn)));
        }
        assert.ok(game.winner, `no winner on ${game.width} by ${game.size}`);
    }
});

test("bot teams finish legal smoke games on Standard, Center and Escape at their default sizes", () => {
    const QMaps = require("../src/js/maps.js");
    const modes = [
        ["standard", 9, 9, 5],
        ["center", 9, 9, 5],
        ["escape", 12, 12, 7],
    ];
    for (const [mode, w, h, walls] of modes) {
        const map = QMaps.fourModeMap(mode, w, h, walls);
        const game = new Game("local-four", {map});
        const moves = [];
        let seed = 1000 + w * 31;
        const random = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 2 ** 32;
        };
        for (let ply = 0; ply < 300 && !game.winner && !game.draw; ply++) {
            const seat = game.pawnIndexOfTurn;
            const team = seat % 2 === 0 ? [0, 2] : [1, 3];
            const {move, chances} = Bot.search(game, {team, iterations: 8, ms: Infinity, random});
            assert.ok(chances.every(p => Number.isFinite(p) && p >= 0), `${mode} ply ${ply} invalid chances`);
            assert.ok(Math.abs(chances.reduce((a, b) => a + b, 0) - 1) < 1e-9);
            assert.ok(game.doMove(move), `${mode} illegal move at ply ${ply}: ${JSON.stringify(move)}`);
            assert.ok(game.board.pawns.every(pawn => game._hasPath(pawn)), `${mode} ply ${ply} trapped pawn`);
            moves.push({by: "player" + (seat + 1), move});
        }
        assert.ok(game.winner, `${mode} ${w}x${h} should finish with a winner`);
        const replay = Analysis.replay({type: "local-four", map: map ? {map, side: 1} : null, moves});
        assert.equal(replay.at(-1).winner?.index, game.winner.index);
    }
});

test("the leaf value counts unused fences, so a seat that spends one for nothing loses value", () => {
    const game = new Game();
    put(game, [[5, 4], [4, 3], [3, 4], [4, 5]]);
    const before = Bot.estimate(game);
    assert.ok(Math.abs(before.reduce((a, b) => a + b, 0) - 1) < 1e-9);
    game.board.pawns[2].numberOfLeftWalls = 0;
    const after = Bot.estimate(game);
    assert.ok(after[2] < before[2], "Black's chance drops with no fences left");
    for (const seat of [0, 1, 3]) assert.ok(after[seat] > before[seat]);
});

test("team bots keep their fence and step on in two positions where the 1.0.38 bot threw one away", () => {
    // From harness/four-mistakes.js. With old bots playing on in every seat, the old fence won 0/30 replays
    // in both positions, and the step won 14/30 and 9/30.
    const parse = text => {
        const col = text.charCodeAt(text.length - 2) - 97, row = 9 - Number(text.at(-1));
        return text.length === 2 ? step(row, col) : text[0] === "h" ? horizontal(row, col) : vertical(row, col);
    };
    const positions = [
        {line: "d1 a6 f9 h5 d2 va5 hd3 h4 hf3 b6 f8 vb6 c2 vg4 hc5 ha7 hh3 hg5 hb3 vd5 va3 vd7 he4 i4 vd9 b5 f7",
            team: [2, 3], iterations: 512, oldMove: "vf6", newMove: "i5"},
        {line: "e2 a4 f9 i6 he2 vf6 hd3 ve3 hg2 vd7 vc2 va5 vf8 a5 ve5 ha6",
            team: [0, 1], iterations: 1300, oldMove: "va9", newMove: "d2"},
    ];
    for (const {line, team, iterations, newMove} of positions) {
        const game = new Game();
        for (const move of line.split(" ")) {
            assert.equal(Analysis.notation(parse(move)), move);
            assert.ok(game.doMove(parse(move)), move);
        }
        let seed = 7;
        const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
        const {move} = Bot.search(game, {team, iterations, ms: Infinity, random});
        assert.equal(Analysis.notation(move), newMove);
    }
});
