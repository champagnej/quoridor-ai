"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {levelSpec} = require("../harness/rated-bots.js");
const {LEVELS, bootstrap, checkRatings, fit, gameGroups, scoreCaps} = require("../harness/ratings-fit.js");
const {checkShift} = require("../harness/ratings-check.js");
const {jobKey, roundJobs, readRows, parseArgs} = require("../harness/ratings.js");

const game = (a, b, index, winner) => ({a: levelSpec(a), b: levelSpec(b), index,
    aFirst: index % 2 === 0, winner, study: "test"});

function wellCalibratedGames() {
    const ratings = [980, 1200, 1360, 1530, 1660], firstBonus = 45;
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
    assert.equal(model.ratings.Average, 1200);
    assert.ok(Math.abs(model.ratings.Novice - 980) < 3);
    assert.ok(Math.abs(model.ratings.Expert - 1660) < 3);
    assert.ok(Math.abs(model.firstMoveAdvantage - 45) < 3);
    assert.deepEqual(result.intervals.Average, [1200, 1200]);
    assert.ok(result.intervals.Novice[0] < 980 && result.intervals.Novice[1] > 980);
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

test("reject missing and separated fits and keep their bootstrap uncertainty unbounded", () => {
    assert.equal(fit(gameGroups([])), null);
    const rows = wellCalibratedGames().map(row => row.winner === "B" ? row : {...row, winner: "B"});
    assert.equal(fit(gameGroups(rows)), null);
    assert.equal(checkRatings(rows, 10).precision, false);
    const groups = gameGroups(wellCalibratedGames());
    const allOneWay = groups.map(group => ({...group, wins: 0, draws: 0}));
    const {failed, intervals} = bootstrap(allOneWay, 10);
    assert.equal(failed, 10);
    assert.deepEqual(intervals.Expert, [-Infinity, Infinity]);
});

test("cap trials estimate the rating against Average and keep one-sided bounds for sweeps", () => {
    const rows = Array.from({length: 32}, (_, index) =>
        ({...game("Strong", "Average", index, index === 0 ? "B" : "A"), a: levelSpec("Strong", 1400)}));
    const [trial] = scoreCaps(rows, 24);
    assert.equal(trial.n, 32);
    assert.equal(trial.first, 16);
    assert.ok(Math.abs(trial.rating - 1800) < 10);
    assert.equal(trial.candidate, true);
    assert.equal(trial.confirmed, false);
    const [sweep] = scoreCaps(rows.map(row => ({...row, winner: "A"})));
    assert.equal(sweep.rating, Infinity);
    assert.equal(sweep.ci[1], Infinity);
});

test("schedule every pair with alternating seats and twice as many adjacent games", () => {
    const jobs = [...roundJobs(0), ...roundJobs(1)];
    assert.equal(new Set(jobs.map(jobKey)).size, 56);
    const forPair = (a, b) => jobs.filter(job => job.a === levelSpec(a) && job.b === levelSpec(b));
    assert.deepEqual(forPair("Novice", "Average").map(job => job.index), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(forPair("Novice", "Good").map(job => job.index), [0, 1, 2, 3]);
    assert.throws(() => parseArgs(["--threads", "4"]), /1 to 3/);
    assert.throws(() => parseArgs(["tune", "--games-per-cap", "3"]), /positive even number/);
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
});

test("ship gate fails only the levels that shifted more than 60 Elo", () => {
    const baseline = {Novice: 800, Average: 1200, Good: 1500, Strong: 1800, Expert: 2000};
    const result = checkShift(baseline, {...baseline, Novice: 860, Good: 1439, Strong: 1861});
    assert.deepEqual(result.filter(row => !row.pass).map(row => row.level), ["Good", "Strong"]);
});
