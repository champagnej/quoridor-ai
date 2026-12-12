"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {levelSpec, random} = require("../harness/rated-bots.js");
const {LEVELS, bootstrap, checkRatings, fit, gameGroups, scoreCaps, openingPairs, splitHalves} = require("../harness/ratings-fit.js");
const {checkShift} = require("../harness/ratings-check.js");
const {jobKey, roundJobs, tuneJobs, readRows, parseArgs} = require("../harness/ratings.js");

const {ratingOpening} = require("../harness/opening.js");
const {isLegal, playGame} = require("../harness/match.js");
const {Q, original} = require("../harness/bots.js");

const game = (a, b, index, winner) => ({a: levelSpec(a), b: levelSpec(b), index,
    aFirst: index % 2 === 0, winner, study: "test",
    openingId: [a, b, Math.floor(index / 2)].join("/"), openingPlies: 4, moves: [65, 13, 105, 152]});

function wellCalibratedGames() {
    const ratings = [1420, 1640, 1800, 1970, 2100], firstBonus = 45;
    return LEVELS.flatMap((a, i) => LEVELS.slice(i + 1).flatMap((b, j) => [0, 1].flatMap(seat => {
        const edge = ratings[i] - ratings[i + j + 1] + (seat === 0 ? firstBonus : -firstBonus);
        const n = 1000, p = 1 / (1 + 10 ** (-edge / 400));
        const wins = Math.round(n * p) - 1;
        return Array.from({length: n}, (_, k) => game(a, b, 2 * k + seat,
            k < wins ? "A" : k < wins + 2 ? "draw" : "B"));
    })));
}

test("recover an anchored Elo scale and the first-move term, with reproducible bootstrap intervals", () => {
    const rows = wellCalibratedGames();
    const report = checkRatings(rows, 200);
    const {model, result} = report;
    assert.equal(model.ratings.Expert, 2100);
    assert.ok(Math.abs(model.ratings.Novice - 1420) < 3);
    assert.ok(Math.abs(model.ratings.Average - 1640) < 3);
    assert.ok(Math.abs(model.firstMoveAdvantage - 45) < 3);
    assert.deepEqual(result.intervals.Expert, [2100, 2100]);
    assert.ok(result.intervals.Novice[0] < 1420 && result.intervals.Novice[1] > 1420);
    assert.equal(result.failed, 0);
    assert.equal(report.precision, true);
    assert.deepEqual(result, bootstrap(gameGroups(rows.reverse()), 200));
});

test("use adjacent pairs for predictions and score draws as half a win", () => {
    const rows = wellCalibratedGames();
    const base = checkRatings(rows, 10);
    assert.equal(base.pairs.filter(pair => !pair.isAdjacent).length, 6);
    assert.ok(base.pairs.filter(pair => !pair.isAdjacent).every(pair => pair.pass));
    assert.ok(base.buckets.filter(bucket => bucket.n).every(bucket => bucket.pass));
    assert.ok(base.stability.every(level => level.pass));
    const changed = rows.map(row => row.a === levelSpec("Novice") && row.b === levelSpec("Good")
        ? {...row, winner: "draw"} : row);
    const shifted = checkRatings(changed, 10);
    assert.deepEqual(shifted.adjacentModel, base.adjacentModel);
    const heldOut = shifted.pairs.find(pair => pair.a === "Novice" && pair.b === "Good");
    assert.equal(heldOut.actual, 0.5);
    assert.equal(heldOut.pass, false);
});

test("bootstrap preserves the dependence of two games on the same opening", () => {
    const rows = wellCalibratedGames();
    const isNovice = row => row.a === levelSpec("Novice");
    const outcomes = flipSecond => rows.map(row => {
        if (!isNovice(row)) return row;
        const win = Math.floor(row.index / 2) % 2 === 0;
        return {...row, winner: win !== (flipSecond && !row.aFirst) ? "A" : "B"};
    });
    const together = gameGroups(outcomes(false));
    const opposite = gameGroups(outcomes(true));
    assert.deepEqual(fit(together), fit(opposite));
    const width = groups => {
        const [lo, hi] = bootstrap(groups, 250).intervals.Novice;
        return hi - lo;
    };
    assert.ok(width(together) > 2 * width(opposite));
});

test("reject missing and separated fits and keep their bootstrap uncertainty unbounded", () => {
    assert.equal(fit(gameGroups([])), null);
    const rows = wellCalibratedGames().map(row => row.winner === "B" ? row : {...row, winner: "B"});
    assert.equal(fit(gameGroups(rows)), null);
    assert.equal(checkRatings(rows, 10).precision, false);
    const {failed, intervals} = bootstrap(gameGroups(rows), 10);
    assert.equal(failed, 10);
    assert.deepEqual(intervals.Novice, [-Infinity, Infinity]);
});

test("cap trials estimate the ladder top down and keep one-sided bounds for sweeps", () => {
    const rows = Array.from({length: 32}, (_, index) => ({
        ...game("Strong", "Expert", index, index < 5 ? "A" : "B"), a: levelSpec("Strong", 1400),
    }));
    const good = rows.map(({index, winner}) => ({
        ...game("Good", "Strong", index, winner), a: levelSpec("Good", 500), b: levelSpec("Strong", 1400),
    }));
    const {trials: [trial, next], recommend} = scoreCaps([...rows, ...good], 24);
    assert.equal(trial.n, 32);
    assert.equal(trial.openings, 16);
    assert.ok(Math.abs(trial.rating - 1800) < 12);
    assert.equal(trial.candidate, true);
    assert.equal(trial.confirmed, false);
    assert.equal(recommend.get("Good"), next);
    assert.ok(Math.abs(next.rating - 1500) < 24);
    const {trials: [sweep]} = scoreCaps(rows.slice(0, 12).map(row => ({...row, winner: "A"})));
    assert.equal(sweep.rating, Infinity);
    assert.ok(Number.isFinite(sweep.ci[0]));
    assert.equal(sweep.ci[1], Infinity);
});

test("cap trial intervals reflect correlation within the paired openings", () => {
    const rows = Array.from({length: 40}, (_, index) => ({
        ...game("Strong", "Expert", index, "B"), a: levelSpec("Strong", 1400),
    }));
    const spread = rows.map(row => ({...row, winner: row.index < 20 ? "A" : "B"}));
    const close = rows.map(row => ({...row, winner: row.index === 1 ||
        (row.index % 2 === 0 && row.index !== 38) ? "A" : "B"}));
    const [wide, narrow] = [spread, close].map(rows => scoreCaps(rows).trials[0]);
    assert.equal(wide.rating, narrow.rating);
    assert.ok(wide.ci[0] < narrow.ci[0] && wide.ci[1] > narrow.ci[1]);
});

test("schedule every pair with alternating seats and twice as many adjacent games", () => {
    const jobs = [...roundJobs(0), ...roundJobs(1)];
    assert.equal(new Set(jobs.map(jobKey)).size, 56);
    const forPair = (a, b) => jobs.filter(job => job.a === levelSpec(a) && job.b === levelSpec(b));
    assert.deepEqual(forPair("Novice", "Average").map(job => job.index), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(forPair("Novice", "Good").map(job => job.index), [0, 1, 2, 3]);
    const pair = forPair("Novice", "Average");
    assert.equal(pair[0].openingId, pair[1].openingId);
    assert.notEqual(pair[0].openingId, pair[2].openingId);
    assert.notEqual(pair[0].openingId, roundJobs(0, {Novice: 69})[0].openingId);
    const trials = tuneJobs([["Novice", 68], ["Novice", 69]], 4, 100);
    assert.equal(trials[0].openingId, trials[1].openingId);
    assert.equal(trials[0].b, levelSpec("Average", 100));
    assert.throws(() => parseArgs(["--threads", "4"]), /1 to 3/);
    assert.throws(() => parseArgs(["tune", "--games-per-cap", "3"]), /positive even number/);
});

test("rated opening samples are reproducible, varied and checked by the referee", () => {
    const starts = new Set();
    for (let seed = 0; seed < 100; seed++) {
        const game = new original.Game(true);
        const moves = ratingOpening(Q, game, random(seed));
        assert.ok([4, 6, 8].includes(moves.length));
        for (const code of moves) {
            const move = Q.toOriginalMove(code);
            assert.ok(isLegal(game, move));
            assert.ok(game.doMove(move, true));
        }
        const state = Q.State.fromOriginal(game);
        assert.equal(state.toMove, 0);
        const paths = [state.dist(0), state.dist(1)];
        assert.ok(paths.every(n => Math.abs(n - 8) <= 2));
        assert.ok(Math.abs(paths[0] - paths[1]) <= 2);
        assert.ok([...state.wallsLeft].every(n => n < 10));
        starts.add(moves.join(","));
    }
    assert.equal(starts.size, 100);
    const opening = {id: "test", seed: 304};
    const games = [0, 1].map(index => playGame(index, levelSpec("Novice", 1), levelSpec("Average", 1), index, opening));
    assert.ok(games.every(row => row.openingId === opening.id && !row.illegal));
    assert.notEqual(games[0].aFirst, games[1].aFirst);
    assert.deepEqual(...games.map(row => row.moves.slice(0, row.openingPlies)));
});

test("resume out-of-order results and distinguish a torn tail from a complete final game", t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ratings-test-"));
    const file = path.join(dir, "games.jsonl");
    t.after(() => { fs.unlinkSync(file); fs.rmdirSync(dir); });
    const a = JSON.stringify(game("Novice", "Average", 3, "B"));
    const b = JSON.stringify(game("Novice", "Average", 0, "A"));
    fs.writeFileSync(file, Buffer.concat([Buffer.from(a + "\n"), Buffer.from([0x7b, 0xe2])]));
    const torn = readRows(file);
    assert.equal(torn.rows.size, 1);
    assert.equal(torn.tail, Buffer.byteLength(a + "\n"));
    fs.writeFileSync(file, a + "\n" + b);
    const complete = readRows(file);
    assert.deepEqual([...complete.rows.values()].map(row => row.index), [3, 0]);
    assert.equal(complete.tail, "\n");
    fs.writeFileSync(file, a + "\n" + a + "\n");
    assert.throws(() => readRows(file), /Duplicate/);
    const legacy = JSON.parse(a);
    delete legacy.openingId;
    fs.writeFileSync(file, JSON.stringify(legacy) + "\n");
    assert.throws(() => readRows(file), /Invalid ratings result/);
});

test("fit and split halves keep complete openings together", () => {
    const rows = [0, 1, 2, 3, 4].map(index => game("Novice", "Average", index, "A"));
    assert.deepEqual(openingPairs(rows).map(pair => pair.map(row => row.index)), [[0, 1], [2, 3]]);
    const {groups, pending, pairs} = checkRatings(rows, 10);
    assert.equal(pending, 1);
    assert.equal(pairs[0].openings, 2);
    assert.equal(pairs[0].distinct, 1);
    assert.deepEqual(splitHalves(groups).map(half => half.length), [2, 2]);
    for (const half of splitHalves(groups)) assert.equal(half[0].openingId, half[1].openingId);
    rows[1].moves = [65, 13, 105, 153];
    assert.throws(() => openingPairs(rows), /Mismatched rated opening pair/);
});

test("ship gate fails only the levels that shifted more than 60 Elo", () => {
    const baseline = {Novice: 800, Average: 1200, Good: 1500, Strong: 1800, Expert: 2000};
    const result = checkShift(baseline, {...baseline, Novice: 860, Good: 1439, Strong: 1861});
    assert.deepEqual(result.filter(row => !row.pass).map(row => row.level), ["Good", "Strong"]);
});
