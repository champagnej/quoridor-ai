"use strict";

const {LEVELS, TARGETS, checkRatings, scoreCaps} = require("./ratings-fit.js");

const number = value => value === null ? "n/a" : value === Infinity ? "+inf" : value === -Infinity ? "-inf" : value.toFixed(1);
const pct = value => value === null ? "n/a" : (100 * value).toFixed(1) + "%";
const interval = (bounds, format = number) => bounds ? bounds.map(format).join(" to ") : "n/a";
const status = pass => pass ? "PASS" : "FAIL";

function printRatings(rows, write = console.log) {
    const report = checkRatings(rows);
    const {model, result, precision, pairs, buckets, stability, halfCounts} = report;
    write(`Round robin: ${report.usable.length} games, ${rows.length - report.usable.length} forfeits excluded.`);
    write(`95% bootstrap intervals, +/-40 Elo: ${status(precision)}.`);
    if (result) write(`${result.failed}/${result.repeats} bootstrap fits had no finite solution.`);
    else write("Full fit has no finite solution (missing or separated results).");
    for (const level of LEVELS) {
        const point = model?.ratings[level] ?? (level === "Average" ? 1200 : null);
        const bounds = result?.intervals[level] ?? (level === "Average" ? [1200, 1200] : null);
        write(`  ${level}: ${number(point)} [${interval(bounds)}]`);
    }
    write(`  First-move bonus: ${number(model?.firstMoveAdvantage ?? null)} [${interval(result?.intervals.firstMoveAdvantage)}]`);
    write("Observed pairs (score for the first named level):");
    for (const {a, b, n, wins, draws, first, actual, ci} of pairs) {
        write(`  ${a} / ${b}: ${n} games (${first} first), ${wins}W/${draws}D/${n - wins - draws}L, ${pct(actual)} [${interval(ci, pct)}]`);
    }
    const heldOut = pairs.filter(pair => !pair.isAdjacent);
    const one = heldOut.every(pair => pair.pass);
    write(`Check 1, held-out pairs: ${status(one)}.`);
    for (const {a, b, n, expected, actual, ci, pass} of heldOut) {
        const delta = expected === null ? "n/a" : (100 * Math.abs(expected - actual)).toFixed(1) + " pp";
        write(`  ${a} / ${b}: n=${n}, predicted ${pct(expected)}, observed ${pct(actual)}, difference ${delta}, Wilson 95% [${interval(ci, pct)}]: ${status(pass)}`);
    }
    const populated = buckets.filter(bucket => bucket.n > 0);
    const two = populated.length > 0 && populated.every(bucket => bucket.pass);
    write(`Check 2, calibration: ${status(two)} (${populated.length}/${buckets.length} buckets populated).`);
    for (const {lo, hi, n, expected, observed, pass} of buckets) {
        write(`  ${pct(lo)} to ${pct(hi)}: n=${n}, predicted ${pct(expected)}, observed ${pct(observed)}: ${n ? status(pass) : "N/A"}`);
    }
    const three = stability.every(level => level.pass);
    write(`Check 3, split halves: ${status(three)} (${halfCounts.join(" and ")} games).`);
    for (const {level, a, b, gap, pass} of stability) {
        write(`  ${level}: ${number(a)} / ${number(b)}, gap ${number(gap)}: ${status(pass)}`);
    }
    return {pass: one && two && three, precision};
}

function printCaps(rows, firstMoveAdvantage, write = console.log) {
    const samples = scoreCaps(rows, firstMoveAdvantage ?? 0);
    write(`Cap trials vs Average 1200: ${samples.reduce((sum, x) => sum + x.n, 0)} games. First-move term: ${firstMoveAdvantage === null ? "0 for this interim estimate" : number(firstMoveAdvantage)}.`);
    for (const [level, target] of Object.entries(TARGETS)) {
        const trials = samples.filter(trial => trial.level === level);
        const ranked = trials.filter(trial => trial.candidate).sort((a, b) =>
            Number(b.confirmed) - Number(a.confirmed) || Math.abs(a.rating - target) - Math.abs(b.rating - target) || b.n - a.n);
        const best = ranked[0];
        write(`  ${level} target ${target}: ${best ? `cap ${best.cap} (${best.confirmed ? "confirmed" : "point estimate"})` : "no measured cap within 50"}.`);
        for (const {cap, n, first, scored, rating, ci, meanIters} of trials) {
            write(`    ${cap}: ${scored}/${n} (${first} first), ${number(rating)} Elo [${interval(ci)}], ${number(meanIters)} mean searches/move`);
        }
    }
}

module.exports = {printRatings, printCaps};
