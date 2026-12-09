"use strict";

const os = require("node:os");
const {readRows} = require("./ratings.js");
const {LEVELS, measure} = require("./ratings-fit.js");

const MAX_SHIFT = 60;

function checkShift(baseline, current) {
    return LEVELS.map(level => {
        const before = baseline[level], after = current[level];
        const shift = after - before;
        return {level, before, after, shift, pass: Math.abs(shift) <= MAX_SHIFT};
    });
}

function loadScale(file) {
    const rows = [...readRows(file).rows.values()];
    if (new Set(rows.map(row => row.study)).size > 1 || rows.some(row => row.illegal)) {
        throw new Error(`${file} mixes bot snapshots or contains forfeits.`);
    }
    const {model, precision} = measure(rows);
    if (!precision) throw new Error(`${file}: ${rows.length} games, +/-40 Elo precision FAIL.`);
    return model.ratings;
}

if (require.main === module) {
    try {
        const [, , baseline, current] = process.argv;
        if (!baseline || !current) throw new Error("Usage: node harness/ratings-check.js <baseline.jsonl> <current.jsonl>");
        os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
        const result = checkShift(loadScale(baseline), loadScale(current));
        for (const {level, before, after, shift, pass} of result) {
            console.log(`${level}: ${before.toFixed(1)} -> ${after.toFixed(1)}, change ${shift.toFixed(1)} Elo: ${pass ? "PASS" : "FAIL"} (limit ${MAX_SHIFT}).`);
        }
        if (result.some(row => !row.pass)) process.exitCode = 1;
    } catch (error) {
        console.error("Rating drift check FAIL. " + error.message);
        process.exitCode = 1;
    }
}

module.exports = {checkShift};
