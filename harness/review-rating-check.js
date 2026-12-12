"use strict";

// Check 5. Replays whole held-out games using the same quick analysis as the browser.
const fs = require("node:fs");
const os = require("node:os");
const vm = require("node:vm");
const {createHash} = require("node:crypto");
const Q = require("../src/js/engine.js");
const analysis = require("../src/js/analysis.js");
const {LEVELS, MIN_REVIEW_MOVES, reviewRating} = require("../src/js/ratings.js");
const hash = value => createHash("sha256").update(value).digest();

function sampleOpenings(rows, pairLimit) {
    if (pairLimit === undefined) return rows;
    if (!Number.isSafeInteger(pairLimit) || pairLimit < 1) throw new Error("Invalid reviewPairsPerMatchup");
    const matchups = new Map();
    for (const row of rows) {
        if (typeof row.openingId !== "string") throw new Error("A review opening sample needs paired-opening rows");
        const matchup = JSON.stringify([row.a, row.b].sort());
        if (!matchups.has(matchup)) matchups.set(matchup, new Map());
        const openings = matchups.get(matchup);
        if (!openings.has(row.openingId)) openings.set(row.openingId, []);
        openings.get(row.openingId).push(row);
    }
    return [...matchups.values()].flatMap(openings => [...openings.entries()]
        .map(([id, games]) => ({games, key: hash("sample:" + id)}))
        .sort((a, b) => a.key.compare(b.key)).slice(0, pairLimit).flatMap(({games}) => games));
}

function fitReview(samples) {
    // Isotonic least squares: merge adjacent groups whenever higher accuracy would predict a lower rating.
    const byAccuracy = new Map();
    for (const {accuracy, rating} of samples) {
        const group = byAccuracy.get(accuracy) || {lo: accuracy, hi: accuracy, sum: 0, n: 0};
        group.sum += rating;
        group.n++;
        byAccuracy.set(accuracy, group);
    }
    const blocks = [];
    for (const group of [...byAccuracy.values()].sort((a, b) => a.lo - b.lo)) {
        let right = group;
        while (blocks.length && blocks.at(-1).sum / blocks.at(-1).n > right.sum / right.n) {
            const left = blocks.pop();
            right = {lo: left.lo, hi: right.hi, sum: left.sum + right.sum, n: left.n + right.n};
        }
        blocks.push(right);
    }
    const points = blocks.flatMap(({lo, hi, sum, n}) => lo === hi ? [[lo, sum / n]] : [[lo, sum / n], [hi, sum / n]]);
    if (points.length === 1) return {points: [[0, points[0][1]], [100, points[0][1]]]};
    return {points};
}

function evaluate(review, games, levels) {
    const median = values => {
        values.sort((a, b) => a - b);
        const middle = Math.floor(values.length / 2);
        return values.length ? (values[middle] + values[Math.ceil(values.length / 2) - 1]) / 2 : NaN;
    };
    const errors = [], grouped = [];
    for (const level of levels) {
        const predictions = games.filter(g => g.level === level).map(g => reviewRating(g, review) - g.rating);
        errors.push(...predictions.map(Math.abs));
        for (let i = 0; i + 10 <= predictions.length; i += 10) {
            grouped.push(Math.abs(predictions.slice(i, i + 10).reduce((sum, error) => sum + error, 0) / 10));
        }
        console.log(`${level}: ${predictions.length} held-out sides, median error ${median(predictions.map(Math.abs)).toFixed(1)}.`);
    }
    const one = median(errors), ten = median(grouped);
    return {one, ten, sides: errors.length, groups: grouped.length};
}

function main() {
    const [, , gamesFile, manifestFile, scaleFile] = process.argv;
    if (!gamesFile || !manifestFile) {
        throw new Error("Usage: node harness/review-rating-check.js <games.jsonl> <manifest.json> [calibration.json]");
    }
    const calibration = scaleFile ? JSON.parse(fs.readFileSync(scaleFile, "utf8")) : require("../src/data/rating-calibration.json");
    const {levels, reviewPairsPerMatchup} = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
    if (!LEVELS.every(level => Number.isFinite(calibration.levels?.[level]) && typeof levels?.[level] === "string") ||
        new Set(Object.values(levels)).size !== LEVELS.length) {
        throw new Error("R1 must supply all 5 measured bot ratings and the manifest must supply their 5 distinct match specs.");
    }
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const name = new Map(LEVELS.map(level => [levels[level], level]));
    const source = file => fs.readFileSync(require.resolve("../src/js/" + file), "utf8");
    const Game = vm.compileFunction(source("game.js") + "\n" + source("ai.js") + "\nreturn Game;")();
    const self = {};
    vm.runInNewContext(source("net-weights.js"), {self});
    const train = [], hold = [], seen = new Set();
    const rows = fs.readFileSync(gamesFile, "utf8").split(/\r?\n/).filter(Boolean).map(JSON.parse)
        .filter(row => name.has(row.a) && name.has(row.b));
    const games = sampleOpenings(rows, reviewPairsPerMatchup);
    const holdoutCutoff = reviewPairsPerMatchup === undefined ? 64 : 128;
    console.log(`Selected ${games.length} of ${rows.length} match rows for quick analysis.`);
    let total = 0, skippedMoves = 0;
    for (const row of games) {
        if (row.illegal || !["A", "B"].includes(row.winner) ||
            typeof row.aFirst !== "boolean" || !Array.isArray(row.moves)) continue;
        const firstPly = row.openingPlies ?? 0;
        if (!Number.isInteger(firstPly) || firstPly < 0 || firstPly > row.moves.length ||
            !row.moves.every(code => Number.isInteger(code) && code >= 0 && code < Q.NUM_MOVE_CODES)) {
            throw new Error("Invalid standard move code or opening length");
        }
        // Deduplicate lines of play and keep both seats of an opening in the same partition.
        const id = hash(JSON.stringify(row.moves)).toString("hex");
        if (seen.has(id)) continue;
        seen.add(id);
        total++;
        if (total % 25 === 0) console.log(`${total} unique games reached.`);
        if (row.moves.length - firstPly < 2 * MIN_REVIEW_MOVES) { skippedMoves += 2; continue; }
        // match.js always records coordinates from White's side, even when B plays White.
        const record = {humanFirst: true, moves: row.moves.map((code, i) => ({
            move: Q.toOriginalMove(code), by: i % 2 === 0 ? "human" : "bot",
        }))};
        const positions = analysis.replay(record, Game);
        const winner = positions.at(-1).winner;
        if (!winner || (winner.index === 0) !== ((row.winner === "A") === row.aFirst)) {
            throw new Error("Match row contradicts the replayed winner");
        }
        const results = [];
        // The harness chose the opening, so only the bot's own moves count toward accuracy.
        analysis.analyze(positions, analysis.QUICK_SEARCHES, self.QNetWeights, result => { results[result.ply] = result; }, false, null, firstPly);
        const sides = analysis.report([], record.moves, analysis.losses(results, record.moves));
        const key = hash(row.openingId ?? id);
        // Use a separate hash byte to order and mix opponents before forming ten-game batches.
        const set = key[0] < holdoutCutoff ? hold : train;
        for (const [by, spec] of [["human", row.aFirst ? row.a : row.b], ["bot", row.aFirst ? row.b : row.a]]) {
            if (sides[by].moves < MIN_REVIEW_MOVES) { skippedMoves++; continue; }
            const level = name.get(spec);
            set.push({...sides[by], level, rating: calibration.levels[level], order: key.readUInt32BE(1)});
        }
    }
    console.log(`${total} unique completed games, ${train.length} training sides, ${hold.length} held-out sides, ${skippedMoves} sides with too few scored moves.`);
    if (!LEVELS.every(level => train.some(g => g.level === level) && hold.filter(g => g.level === level).length >= 10)) {
        throw new Error("Need training samples and at least 10 held-out sides per level.");
    }
    const review = fitReview(train);
    const {one, ten, sides, groups} = evaluate(review, hold.sort((a, b) => a.order - b.order), LEVELS);
    console.log(`Check 5 single-game median error: ${one.toFixed(1)} points (${sides} sides); ${one < 150 ? "PASS" : "FAIL"} (<150).`);
    console.log(`Check 5 ten-game median error: ${ten.toFixed(1)} points (${groups} groups); ${ten < 75 ? "PASS" : "FAIL"} (<75).`);
    if (one < 150 && ten < 75) console.log("Passing review calibration: " + JSON.stringify(review));
    else process.exitCode = 1;
}

if (require.main === module) {
    try { main(); }
    catch (error) { console.error("Check 5: FAIL — " + error.message); process.exitCode = 1; }
}

module.exports = {fitReview, evaluate, sampleOpenings};
