"use strict";

// Check 4. See docs/rating-r3.md for the manifest and how to resume a run.
const fs = require("node:fs");
const os = require("node:os");
const {createHash} = require("node:crypto");
const {INITIAL, LEVELS, update} = require("../src/js/ratings.js");
const {playGame, wilson} = require("./match.js");

const chance = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));
const opponent = (calibration, level, first) => calibration.levels[level] + (first ? -1 : 1) * calibration.firstMoveAdvantage;

function matchSetup(phase, spec, level, index) {
    const fitting = phase === "fit";
    const id = JSON.stringify(["r3", phase, spec, fitting ? level : null, fitting ? Math.floor(index / 2) : index]);
    const hash = createHash("sha256").update(id).digest();
    // Fit each opening from both seats. In trials alternate seats within and across runs.
    const seat = (index + (fitting ? 0 : Math.floor(index / 20))) % 2;
    return {seat, seed: hash.readInt32LE(4 + 4 * seat), opening: {id, seed: hash.readInt32LE(0)}};
}

function fitStrength(games) {
    if (!games.some(game => game.score > 0) || !games.some(game => game.score < 1)) {
        throw new Error("Mystery strength is unbounded. Play more games or choose a closer bracket.");
    }
    let lo = Math.min(...games.map(g => g.rating)) - 4000, hi = Math.max(...games.map(g => g.rating)) + 4000;
    while (hi - lo > 0.001) {
        const mid = (lo + hi) / 2;
        const residual = games.reduce((sum, g) => sum + g.score - chance(mid, g.rating), 0);
        if (residual > 0) lo = mid;
        else hi = mid;
    }
    return (lo + hi) / 2;
}

function run(calibration, manifest, play) {
    const {levels, mysteries, fitGames = 100, runs = 100} = manifest;
    if (!Array.isArray(mysteries) || mysteries.length < 2 ||
        !mysteries.every(m => typeof m.spec === "string" && Array.isArray(m.between) && m.between.length === 2 &&
            LEVELS.indexOf(m.between[0]) >= 0 && LEVELS.indexOf(m.between[1]) === LEVELS.indexOf(m.between[0]) + 1) ||
        new Set(mysteries.map(m => m.spec)).size !== mysteries.length ||
        mysteries.some(m => Object.values(levels || {}).includes(m.spec)) ||
        !Number.isSafeInteger(fitGames) || fitGames < 2 || fitGames % 2 || !Number.isSafeInteger(runs) || runs < 1) {
        throw new Error("Supply at least two distinct mystery specs with adjacent brackets, even fitGames, and positive runs.");
    }
    const fitted = mysteries.map(({spec, between}) => {
        const data = between.flatMap(level => Array.from({length: fitGames}, (_, index) => play("fit", spec, level, index)));
        const truth = fitStrength(data);
        if (truth <= calibration.levels[between[0]] || truth >= calibration.levels[between[1]]) {
            throw new Error(`${spec} measured ${truth.toFixed(1)} outside its declared bracket.`);
        }
        const error = data.reduce((sum, g) => {
            const p = chance(truth, g.rating);
            return sum + p * (1 - p);
        }, 0);
        const fitHalfWidth = 1.96 * (400 / Math.log(10)) / Math.sqrt(error);
        console.log(`${spec}: independently measured ${truth.toFixed(1)} ±${fitHalfWidth.toFixed(1)} from ${data.length} games.`);
        return {spec, truth};
    });
    let close = 0, covered = 0, total = 0;
    for (const {spec, truth} of fitted) {
        let near = 0, contains = 0;
        for (let i = 0; i < runs; i++) {
            let player = INITIAL, rung = LEVELS.indexOf("Average");
            for (let game = 0; game < 20; game++) {
                const result = play("trial", spec, LEVELS[rung], i * 20 + game);
                player = update(player, [result]);
                if (result.score === 1) rung = Math.min(LEVELS.length - 1, rung + 1);
                if (result.score === 0) rung = Math.max(0, rung - 1);
            }
            near += Math.abs(player.rating - truth) <= 100;
            contains += Math.abs(player.rating - truth) <= 1.96 * player.rd;
            if ((i + 1) % 5 === 0) console.log(`${spec}: ${i + 1}/${runs} trials finished.`);
        }
        console.log(`${spec}: within 100 after 20 games: ${near}/${runs}. Covered: ${contains}/${runs}.`);
        close += near;
        covered += contains;
        total += runs;
    }
    const [lo, hi] = wilson(covered, total);
    const nearPass = close / total >= 0.90, coveragePass = lo <= 0.95 && hi >= 0.95;
    const percent = n => (100 * n).toFixed(1) + "%";
    console.log(`Check 4 accuracy: ${percent(close / total)} within 100 (${close}/${total}); ${nearPass ? "PASS" : "FAIL"} (≥90%).`);
    console.log(`Check 4 coverage: ${percent(covered / total)} (${covered}/${total}, Wilson 95% CI ${percent(lo)}–${percent(hi)}); ` +
        `${coveragePass ? "PASS" : "FAIL"} (consistent with 95%).`);
    return nearPass && coveragePass;
}

function main() {
    const [, , manifestFile, resultsFile, scaleFile] = process.argv;
    if (!manifestFile || !resultsFile) throw new Error("Usage: node harness/player-rating-check.js <manifest.json> <results.jsonl> [calibration.json]");
    const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
    const calibration = scaleFile ? JSON.parse(fs.readFileSync(scaleFile, "utf8")) : require("../src/data/rating-calibration.json");
    if (!Number.isFinite(calibration.firstMoveAdvantage) ||
        !LEVELS.every(level => Number.isFinite(calibration.levels?.[level]) && typeof manifest.levels?.[level] === "string")) {
        throw new Error("R1 must supply all 5 measured bot ratings and the first-move term. The manifest must supply their 5 match specs.");
    }
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const saved = new Map();
    if (fs.existsSync(resultsFile)) {
        for (const line of fs.readFileSync(resultsFile, "utf8").split(/\r?\n/).filter(Boolean)) {
            const row = JSON.parse(line);
            saved.set(row.key, row.score);
        }
    }
    const play = (phase, spec, level, index) => {
        const other = manifest.levels[level], key = JSON.stringify(["paired-openings", phase, spec, level, other, index]);
        let score = saved.get(key);
        const {seat, seed, opening} = matchSetup(phase, spec, level, index);
        if (score === undefined) {
            const result = playGame(seat, spec, other, seed, opening);
            if (result.illegal) throw new Error(`${key}: ${JSON.stringify(result.illegal)}`);
            score = {A: 1, B: 0, draw: 0.5}[result.winner];
            fs.appendFileSync(resultsFile, JSON.stringify({key, score}) + "\n");
        }
        return {rating: opponent(calibration, level, seat === 0), rd: 0, score};
    };
    if (!run(calibration, manifest, play)) process.exitCode = 1;
}

if (require.main === module) {
    try { main(); }
    catch (error) { console.error("Check 4: FAIL — " + error.message); process.exitCode = 1; }
}

module.exports = {fitStrength, matchSetup};
