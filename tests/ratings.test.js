"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {INITIAL, LEVELS, update, ratedGame, playerRating, reviewRating} = require("../src/js/ratings.js");
const {fitStrength, matchSetup} = require("../harness/player-rating-check.js");
const {fitReview, sampleOpenings} = require("../harness/review-rating-check.js");
const measured = require("../src/data/rating-calibration.json");

const calibration = {levels: {Average: 1200, Good: 1500}, firstMoveAdvantage: 40};
const record = {id: "a", type: "bot", levelName: "Average", humanFirst: true, result: "human"};

test("Glicko-2 reproduces Glickman's worked example and grows RD in an empty period", () => {
    const player = {rating: 1500, rd: 200, volatility: 0.06};
    const next = update(player, [
        {rating: 1400, rd: 30, score: 1}, {rating: 1550, rd: 100, score: 0}, {rating: 1700, rd: 300, score: 0},
    ]);
    assert.ok(Math.abs(next.rating - 1464.06) < 0.02);
    assert.ok(Math.abs(next.rd - 151.52) < 0.01);
    assert.ok(Math.abs(next.volatility - 0.059996) < 0.000001);
    const idle = update(player, []);
    assert.equal(idle.rating, player.rating);
    assert.equal(idle.volatility, player.volatility);
    assert.ok(idle.rd > player.rd);
});

test("a first-player win gains less than a second-player win against the same level", () => {
    const white = playerRating({a: record}, calibration);
    const black = playerRating({a: {...record, humanFirst: false}}, calibration);
    assert.ok(black.rating > white.rating && white.rating > INITIAL.rating);
    assert.ok(white.rd < INITIAL.rd);
    assert.equal(white.label, Math.round(white.rating) + "?");
    assert.ok(white.interval[0] < white.rating && white.interval[1] > white.rating);
});

test("rated games include resignations and old numeric level IDs", () => {
    const legacy = {result: "bot", level: "7500", humanFirst: false, fences: {human: 10, bot: 10}};
    assert.deepEqual(ratedGame(legacy, calibration), {rating: 1240, rd: 0, score: 0});
    assert.equal(ratedGame({...record, resigned: true, result: null}, calibration).score, 0);
    assert.equal(ratedGame({...record, botResigned: true, result: null}, calibration).score, 1);
    assert.equal(ratedGame({...record, humanFirst: undefined}, calibration).rating, 1200);
});

test("saved games at all eight live levels use the measured baseline and first-move term", () => {
    const legacyIds = ["2500", "7500", "10000", "12000", "15000", "20000", "60000", "expert"];
    const baseline = [1577.1, 1704.0, 1780.0, 1864.0, 1900.0, 1931.9, 1960.1, 2100.0];
    const history = {};
    for (const [i, levelName] of LEVELS.entries()) {
        const white = {...record, id: `white-${i}`, levelName};
        const black = {...record, id: `black-${i}`, levelName: undefined, level: legacyIds[i], humanFirst: false};
        assert.equal(ratedGame(white, measured).rating, baseline[i] - 17.9);
        assert.equal(ratedGame(black, measured).rating, baseline[i] + 17.9);
        history[white.id] = white;
        history[black.id] = black;
    }
    assert.equal(playerRating(history, measured).games, 16);
});

test("unfinished, aborted, undone, nonstandard, imported, online and unknown-level games are excluded", () => {
    for (const invalid of [{result: null}, {aborted: true}, {undos: 1}, {redos: 1}, {branches: [{}]}, {trash: [{}]},
        {map: {}}, {headStart: 1}, {fences: {human: 10, bot: 8}}, {width: 7}, {height: 7}, {size: 7},
        {shared: true}, {type: "local-two"}, {online: {}}, {levelName: "Perfect"}]) {
        assert.equal(ratedGame({...record, ...invalid}, calibration), null, JSON.stringify(invalid));
    }
    assert.equal(ratedGame({...record, levelName: "Expert"}, calibration), null);
});

test("history replays in start order and finishing the live record replaces its saved copy", () => {
    const later = {...record, id: "b", result: "bot", started: "2026-12-06", updated: "2026-12-06"};
    const early = {...record, started: "2026-12-05", updated: "2026-12-07"};
    const blank = playerRating({}, calibration);
    assert.equal(blank.label, "1200?");
    assert.equal(blank.change, null);
    const expected = update(update(INITIAL, [ratedGame(early, calibration)]), [ratedGame(later, calibration)]);
    const saved = playerRating({b: later, a: early}, calibration);
    assert.equal(saved.rating, expected.rating);
    const live = playerRating({b: later, a: {...early, result: null}}, calibration, early);
    assert.equal(live.rating, expected.rating);
    assert.equal(live.games, 2);
    assert.equal(live.change, Math.round(live.rating) - Math.round(playerRating({b: later}, calibration).rating));
    const undone = playerRating({a: early}, calibration, {...early, result: null, undos: 1});
    assert.equal(undone.rating, INITIAL.rating);
    assert.equal(undone.change, null);
    const many = Object.fromEntries(Array.from({length: 40}, (_, i) => [i, {...record, result: i % 2 ? "human" : "bot"}]));
    assert.equal(playerRating(many, calibration).provisional, false);
});

test("playerRating handles non-string started timestamps when sorting saved games", () => {
    const a = {...record, id: "a", started: 1700000000000};
    const b = {...record, id: "b", started: "2026-12-06T00:00:00.000Z", result: "bot"};
    for (const records of [{a, b}, {b, a}, {a, c: {...b, id: "c", started: 1700000000500}}]) {
        const rated = playerRating(records, calibration);
        assert.equal(rated.games, 2);
        assert.ok(Number.isFinite(rated.rating));
    }
});

test("review rating interpolates measured points and needs enough moves", () => {
    const review = {points: [[50, 800], [75, 1300], [95, 1800]]};
    assert.equal(reviewRating({moves: 10, accuracy: 85}, review), 1550);
    assert.equal(reviewRating({moves: 10, accuracy: 99}, review), 1800);
    assert.equal(reviewRating({moves: 10, accuracy: 0}, review), 800);
    assert.equal(reviewRating({moves: 7, accuracy: 95}, review), null);
    assert.equal(reviewRating({moves: 10, accuracy: 95}, null), null);
});

test("the mystery strength fit uses the independently measured opponents", () => {
    assert.ok(Math.abs(fitStrength([{rating: 1100, score: 1}, {rating: 1300, score: 0}]) - 1200) < 0.001);
    assert.throws(() => fitStrength([{rating: 1100, score: 1}]), /unbounded/);
});

test("mystery fits swap seats on the same opening and trials use independent openings", () => {
    const first = matchSetup("fit", "mystery", "Average", 0);
    const second = matchSetup("fit", "mystery", "Average", 1);
    assert.deepEqual(first.opening, second.opening);
    assert.notEqual(first.seed, second.seed);
    assert.deepEqual([first.seat, second.seat], [0, 1]);
    const trial = matchSetup("trial", "mystery", "Average", 0);
    assert.notEqual(first.opening.id, trial.opening.id);
    assert.deepEqual(trial, matchSetup("trial", "mystery", "Good", 0));
    assert.equal(matchSetup("trial", "mystery", "Average", 20).seat, 1);
});

test("review calibration averages conflicting neighboring accuracy scores", () => {
    const review = fitReview([{accuracy: 60, rating: 1200}, {accuracy: 70, rating: 800}, {accuracy: 90, rating: 1600}]);
    assert.deepEqual(review.points, [[60, 1000], [70, 1000], [90, 1600]]);
    assert.equal(reviewRating({moves: 10, accuracy: 80}, review), 1300);
});

test("review opening sampling keeps both seats and is independent of row order", () => {
    const pair = (a, b, openingId) => [true, false].map(aFirst => ({a, b, openingId, aFirst}));
    const rows = [...pair("A", "B", "one"), ...pair("A", "B", "two"), ...pair("B", "C", "three")];
    const sample = sampleOpenings(rows, 1);
    assert.equal(sample.length, 4);
    assert.equal(sample[0].openingId, sample[1].openingId);
    assert.equal(sample[2].openingId, "three");
    assert.deepEqual(new Set(sampleOpenings(rows.toReversed(), 1)), new Set(sample));
});
