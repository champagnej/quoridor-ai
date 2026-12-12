"use strict";
/*
* A simulated Labs player on the real picker, to count how often similar puzzles land close together.
*
*   node harness/spacing-sim.js [serves=200] [recent=8]
*
* The player has a fixed true rating. Each serve is solved first try with the Elo chance of it, logged the way the page
* logs it, and the next puzzle comes from QTactics.pickPuzzle, with and without the spacing.
*/
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Tactics = require("../src/js/tactics.js");
const Similarity = require("./similarity.js");
const Spacing = require("./build-spacing.js");

const random = seed => () => {   // mulberry32
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// How alike each pair is by three yardsticks. `listed` is what the rule serves by. The other two are not: `named` is the
// puzzle's own idea name, and `strict` is an idea score of 0.6 or more, a stricter reading of the same score.
function yardsticks(puzzles, spacing) {
    const index = new Map(puzzles.map((p, i) => [p.id, i]));
    const items = puzzles.map(p => Similarity.describe(p));
    const idea = new Map();
    const key = (a, b) => a < b ? a * puzzles.length + b : b * puzzles.length + a;
    const score = (a, b) => {
        if (!idea.has(key(a, b))) idea.set(key(a, b), Similarity.compare(items[a], items[b]).idea);
        return idea.get(key(a, b));
    };
    return {
        index,
        listed: (a, b) => !!spacing.near.get(puzzles[a].id)?.has(puzzles[b].id),
        named: (a, b) => !!puzzles[a].idea && puzzles[a].idea === puzzles[b].idea,
        strict: (a, b) => score(a, b) >= 0.6
    };
}

// One run: `serves` puzzles for a player of `skill`. Returns the served ids and how each pick sat.
function run({puzzles, spacing, skill, serves = 200, seed = 1, use = false}) {
    const rng = random(seed + skill);
    const progress = {current: null, results: {}, attempts: []};
    const served = [], gaps = [];
    let current = null;
    for (let i = 0; i < serves; i++) {
        const puzzle = Tactics.pickPuzzle(puzzles, progress, current, rng, use ? spacing : null);
        const ratings = Tactics.replayRatings(progress.attempts, puzzles);
        const against = Tactics.puzzleRating(puzzle);
        gaps.push(Math.abs(against - ratings.player));
        const solved = rng() < 1 / (1 + 10 ** ((against - skill) / 400));
        const time = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString();
        progress.attempts.push({...Tactics.makeAttempt({puzzle: puzzle.id, solved, wrongMoves: solved ? [] : ["x"], time}), pr: against});
        progress.results[puzzle.id] = solved ? "solved" : "seen";
        progress.current = current = puzzle.id;
        served.push(puzzle.id);
    }
    return {served, gaps};
}

// For each serve, whether one of the `within` serves before it was the same puzzle or another of the same idea.
function closeCount(served, within, alike, index, from = 0, to = served.length) {
    let count = 0;
    for (let i = from; i < Math.min(to, served.length); i++) {
        for (let k = Math.max(0, i - within); k < i; k++) {
            const a = index.get(served[i]), b = index.get(served[k]);
            if (a === b || alike(a, b)) { count++; break; }
        }
    }
    return count;
}

function compareRuns({puzzles, spacing, skill, serves = 200, within = Tactics.SPACING.recent, seed = 1}) {
    const measure = yardsticks(puzzles, spacing);
    const row = use => {
        const {served, gaps} = run({puzzles, spacing, skill, serves, seed, use});
        // The spacing acts on the first pass, while untried puzzles are left (one serve each). After that, in review,
        // the plain pick serves misses first among the ten closest. `late` is how many puzzles review goes through.
        const n = puzzles.length;
        const out = {gap: gaps.reduce((a, b) => a + b, 0) / gaps.length, distinct: new Set(served).size,
            late: new Set(served.slice(n)).size, first: {}, review: {}};
        for (const name of ["listed", "named", "strict"]) {
            out[name] = closeCount(served, within, measure[name], measure.index);
            out.first[name] = closeCount(served, within, measure[name], measure.index, 0, n);
            out.review[name] = closeCount(served, within, measure[name], measure.index, n);
        }
        return out;
    };
    return {skill, before: row(false), after: row(true)};
}

module.exports = {run, compareRuns, yardsticks, random};

if (require.main === module) {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* not allowed here */ }
    const [serves = 200, recent = Tactics.SPACING.recent] = process.argv.slice(2).map(Number);
    const puzzles = Spacing.labsPuzzles();
    const spacing = Tactics.spacingFrom(JSON.parse(fs.readFileSync(Spacing.OUT, "utf8")), recent);
    console.log(`${puzzles.length} Labs puzzles, ${serves} serves, same idea counted within ${recent} serves`);
    for (const skill of [1200, 1600, 2000]) {
        const {before, after} = compareRuns({puzzles, spacing, skill, serves, within: recent});
        const f = r => `first pass: listed ${r.first.listed}, named ${r.first.named}, strict ${r.first.strict}; ` +
            `review: listed ${r.review.listed}, named ${r.review.named}, strict ${r.review.strict}; ` +
            `avg rating gap ${r.gap.toFixed(0)}, distinct ${r.distinct}, in review ${r.late}`;
        console.log(`rating ${skill}\n  before: ${f(before)}\n  after:  ${f(after)}`);
    }
}
