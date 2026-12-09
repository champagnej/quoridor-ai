"use strict";

const {LEVELS, ANCHOR, ANCHOR_RATING, TARGETS, checkRatings, scoreCaps} = require("./ratings-fit.js");
const {readLevelSpec} = require("./rated-bots.js");

const number = value => value === null ? "n/a" : value === Infinity ? "+inf" : value === -Infinity ? "-inf" : value.toFixed(1);
const pct = value => value === null ? "n/a" : (100 * value).toFixed(1) + "%";
const interval = (bounds, format = number) => bounds ? bounds.map(format).join(" to ") : "n/a";
const status = pass => pass ? "PASS" : "FAIL";

function printRatings(rows, write = console.log) {
    const report = checkRatings(rows);
    const {model, result, precision, pairs, buckets, stability, halfCounts} = report;
    write(`Round robin: ${report.usable.length} games on ${report.usable.length / 2} opening pairs, ${report.pending} unpaired games and ${report.forfeits} forfeits excluded.`);
    write(`95% bootstrap intervals, +/-40 Elo: ${status(precision)}.`);
    if (result) write(`${result.failed}/${result.repeats} bootstrap fits had no finite solution.`);
    else write("Full fit has no finite solution (missing or separated results).");
    for (const level of LEVELS) {
        const point = model?.ratings[level] ?? (level === ANCHOR ? ANCHOR_RATING : null);
        const bounds = result?.intervals[level] ?? (level === ANCHOR ? [ANCHOR_RATING, ANCHOR_RATING] : null);
        write(`  ${level}: ${number(point)} [${interval(bounds)}]`);
    }
    write(`  First-move bonus: ${number(model?.firstMoveAdvantage ?? null)} [${interval(result?.intervals.firstMoveAdvantage)}]`);
    write("Observed pairs (score for the first named level):");
    for (const {a, b, n, wins, draws, openings, distinct, actual, ci} of pairs) {
        write(`  ${a} / ${b}: ${n} games, ${distinct} distinct openings across ${openings} pairs, ${wins}W/${draws}D/${n - wins - draws}L, ${pct(actual)} [${interval(ci, pct)}]`);
    }
    const heldOut = pairs.filter(pair => !pair.isAdjacent);
    const one = heldOut.every(pair => pair.pass);
    write(`Check 1, held-out pairs: ${status(one)}.`);
    for (const {a, b, n, expected, actual, ci, pass} of heldOut) {
        const delta = expected === null ? "n/a" : (100 * Math.abs(expected - actual)).toFixed(1) + " pp";
        write(`  ${a} / ${b}: n=${n}, predicted ${pct(expected)}, observed ${pct(actual)}, difference ${delta}, opening-based 95% [${interval(ci, pct)}]: ${status(pass)}`);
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
    const {trials, recommend, pending, forfeits} = scoreCaps(rows, firstMoveAdvantage ?? 0);
    write(`Adjacent cap trials: ${trials.reduce((sum, x) => sum + x.n, 0)} paired games, ${pending} unpaired games and ${forfeits} forfeits excluded.`);
    write(`Expert anchor: ${ANCHOR_RATING}. First-move term: ${firstMoveAdvantage === null ? "0 for this interim estimate" : number(firstMoveAdvantage)}.`);
    for (const [level, target] of Object.entries(TARGETS)) {
        const best = recommend.get(level);
        const choice = best?.candidate ? `cap ${best.cap} (${best.confirmed ? "conditional interval within target" : "point estimate"})` :
            `no measured cap within 50${best ? `, closest cap ${best.cap}` : ""}`;
        write(`  ${level} target ${target}: ${choice}.`);
        for (const trial of trials.filter(trial => trial.level === level)) {
            const {cap, opponent, n, openings, scored, rating, ci, gap, gapCI, meanIters} = trial;
            const above = readLevelSpec(opponent);
            write(`    ${cap} vs ${above.level} ${above.cap ?? "live"}: ${scored}/${n} on ${openings} openings, ${number(rating)} Elo [${interval(ci)}], gap ${number(gap)} [${interval(gapCI)}], ${number(meanIters)} mean searches/move`);
        }
    }
}

module.exports = {printRatings, printCaps};
