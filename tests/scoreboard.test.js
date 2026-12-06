"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const maps = require("../src/js/maps.js");
const any = require("../src/js/engine-any.js");
const {isLegal} = require("../harness/match.js");
const {loadReferee} = require("../harness/map-start.js");
const {build} = require("../harness/make-scoreboard-set.js");
const {jobsFor, position, play, summarize, resume, sprtLlr, sprtProgress} = require("../harness/scoreboard.js");
const set = require("../harness/scoreboard-maps-v1.json");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

test("the fixed map set covers the featured boards and schedules legal paired openings", () => {
    assert.equal(set.version, 1);
    assert.equal(set.entries.length, 26);
    assert.deepEqual(set.entries.filter(entry => entry.reasons.includes("featured")).map(entry => entry.board.name),
        maps.SAMPLES.map(board => board.name));
    const jobs = jobsFor(set.entries);
    assert.equal(jobs.length, 306);
    assert.equal(new Set(jobs.map(job => job.id)).size, jobs.length);
    for (let i = 0; i < jobs.length; i += 2) {
        const [a, b] = jobs.slice(i, i + 2);
        assert.deepEqual([a.aSeat, b.aSeat], [0, 1]);
        const first = position(Game, a), second = position(Game, b);
        assert.deepEqual(first.moves, second.moves, a.id);
        assert.equal(first.game.winner, null, a.id);
        assert.equal(first.moves.length, a.seed === null ? 0 : 6, a.id);
    }
});

test("the recorded starting seat, fence handicap and head start stay on the same pawn when bots swap", () => {
    const board = maps.clean({size: 7, width: 11, bottom: [6, 9], top: [0, 5]});
    const start = {side: 2, humanFirst: false, fences: {human: 2, bot: 20}, headStart: 3};
    const [a, b] = jobsFor([{id: "odds", board, starts: [start]}]);
    for (const job of [a, b]) {
        const {game} = position(Game, job);
        assert.deepEqual(Array.from(game.board.pawns, pawn => pawn.numberOfLeftWalls), [20, 2]);
        assert.deepEqual(Array.from(game.extraMoves), [0, 3]);
        assert.equal(game.pawnIndexOfTurn, 0);
        assert.equal(game.pawn0.isHumanSide, false);
        assert.equal(game.pawn1.position.col, 5);
        assert.equal(game.pawn0.position.col, 1);
        assert.equal(isLegal(game, [[1, 1], null, null]), true);
        assert.equal(isLegal(game, [null, [0, 9], null]), true);
        assert.equal(isLegal(game, [null, [0, 10], null]), false);
    }
});

test("illegal moves forfeit for the bot occupying the offending seat", () => {
    const bad = {engineFor: () => any, ponderMs: 0, make: () => ({chooseMove: () => 500})};
    const [a, b] = jobsFor([set.entries.find(entry => entry.id === "standard-7")]);
    const rowA = play(Game, [bad, bad], a), rowB = play(Game, [bad, bad], b);
    assert.deepEqual([rowA.winner, rowA.illegal.bot, rowB.winner, rowB.illegal.bot], ["B", "A", "A", "B"]);
    const crash = {...bad, make: () => ({chooseMove() { throw new Error("search failed"); }})};
    const row = play(Game, [crash, bad], a);
    assert.equal(row.winner, "B");
    assert.match(row.illegal.crash, /search failed/);
});

test("map import keeps ordinary and challenge wins with their odds", t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scoreboard-import-"));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    const game = {result: "human", humanFirst: false, fences: {human: 5, bot: 4}, headStart: -2};
    const saves = [
        {...game, id: "game-aaaa"},
        {...game, id: "game-bbbb", botPick: {botChance: 0.9}},
        {...game, id: "game-cccc", headStart: 1},
        {...game, id: "game-dddd", ua: "HeadlessChrome"},
        {...game, id: "game-eeee", resigned: true},
        {...game, id: "game-ffff", result: "bot"},
    ];
    for (const saved of saves) fs.writeFileSync(path.join(dir, saved.id + ".json"), JSON.stringify(saved));
    const plain = build(dir, 2).entries.find(entry => entry.id === "standard-9");
    assert.deepEqual(plain.reasons, ["plain", "human-win"]);
    assert.deepEqual(plain.starts.slice(1), [
        {side: 1, humanFirst: false, fences: {human: 5, bot: 4}, headStart: -2, wins: ["aaaa", "bbbb"]},
        {side: 1, humanFirst: false, fences: {human: 5, bot: 4}, headStart: 1, wins: ["cccc"]},
    ]);
});

test("draws earn half a point and a map with many odds variants still gets one vote", () => {
    const rows = [...Array.from({length: 20}, () => ({map: "common", winner: "A"})),
        {map: "rare", winner: "B"}, {map: "rare", winner: "draw"}];
    const summary = summarize(rows);
    assert.equal(summary.aScore, 0.625);
    assert.deepEqual(summary.interval, [0.25, 1]);
    assert.deepEqual([summary.aWins, summary.bWins, summary.draws], [20, 1, 1]);
    assert.deepEqual(summarize(rows.slice(0, 20)).interval, [0, 1]);
});

test("JSONL resume retains finished games and repairs a partial last write", t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scoreboard-test-"));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    const file = path.join(dir, "results.jsonl"), header = {type: "scoreboard", scale: 50};
    const jobs = jobsFor([set.entries[0]]);
    assert.equal(resume(file, header, jobs).size, 0);
    const {id, map, variant, seed, aSeat} = jobs[0];
    const row = {id, map, variant, seed, aSeat, winner: "A"};
    fs.appendFileSync(file, JSON.stringify(row) + '\n{"id":"partial');
    assert.deepEqual(Array.from(resume(file, header, jobs).values()), [row]);
    assert.ok(fs.readFileSync(file, "utf8").endsWith(JSON.stringify(row) + "\n"));
    assert.throws(() => resume(file, {...header, scale: 40}, jobs), /different scoreboard run/);
    fs.appendFileSync(file, JSON.stringify(row) + "\n");
    assert.throws(() => resume(file, header, jobs), /duplicate game/);
});

test("SPRT fits both score hypotheses to the five pair outcomes", () => {
    assert.ok(Math.abs(sprtLlr([4, 10, 20, 10, 4]) - (-0.3177082644)) < 1e-9);
    assert.ok(sprtLlr([4, 10, 20, 10, 20]) > 0);
    assert.ok(sprtLlr([20, 10, 20, 10, 4]) < 0);
});

const sprtJobs = jobsFor(set.entries);
const sprtPairs = sprtJobs.filter(job => job.aSeat === 0).map((job, i) => [job, sprtJobs[2 * i + 1]]);

test("SPRT uses the contiguous prefix of complete seat swaps and scores draws as half a win", () => {
    const rows = new Map();
    const outcomes = [["B", "B"], ["B", "draw"], ["B", "A"], ["draw", "draw"], ["draw", "A"], ["A", "A"]];
    for (let i = outcomes.length - 1; i >= 0; i--) {
        for (const seat of [1, 0]) rows.set(sprtPairs[i][seat].id, {winner: outcomes[i][seat]});
    }
    const missing = sprtPairs[1][1].id;
    rows.delete(missing);
    assert.deepEqual(sprtProgress(sprtPairs, rows), {games: 2, llr: sprtLlr([1, 0, 0, 0, 0]), decision: null});
    rows.set(missing, {winner: "draw"});
    assert.deepEqual(sprtProgress(sprtPairs, rows), {games: 12, llr: sprtLlr([1, 1, 2, 1, 1]), decision: null});
});

test("SPRT stops at the first upper or lower crossing even with later games saved", () => {
    const bound = Math.log(19);
    for (const [winner, stop, decision] of [["A", 51, "H1"], ["B", 48, "H0"]]) {
        const rows = new Map(sprtJobs.map((job, i) =>
            [job.id, {winner: i < 2 * stop ? winner : (winner === "A" ? "B" : "A")}]));
        const before = sprtProgress(sprtPairs.slice(0, stop - 1), rows);
        const after = sprtProgress(sprtPairs, rows);
        assert.equal(before.decision, null);
        assert.ok(Math.abs(before.llr) < bound);
        assert.equal(after.games, 2 * stop);
        assert.equal(after.decision, decision);
        assert.ok(decision === "H1" ? after.llr >= bound : after.llr <= -bound);
    }
});
