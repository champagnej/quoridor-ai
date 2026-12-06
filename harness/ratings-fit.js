"use strict";

const {LEVEL_IDS, levelName, readLevelSpec, levelSpec, random} = require("./rated-bots.js");
const {wilson} = require("./match.js");
const LEVELS = Object.keys(LEVEL_IDS);
const ANCHOR = "Expert";
const ANCHOR_RATING = 2100;
const SCALE = 400 / Math.log(10);
const TARGETS = {Strong: 1800, Good: 1500, Average: 1200, Novice: 900};
const fittedNames = [...LEVELS.filter(level => level !== ANCHOR), "firstMoveAdvantage"];
const winChance = gap => 1 / (1 + Math.exp(-gap / SCALE));
const score = row => ({A: 1, B: 0, draw: 0.5})[row.winner];
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const openingLine = row => row.moves.slice(0, row.openingPlies).join(",");

function openingPairs(rows) {
    const pairs = new Map();
    for (const row of rows) {
        if (typeof row.openingId !== "string") throw new Error("Missing rated opening ID");
        const key = JSON.stringify([row.a, row.b, row.openingId]);
        if (!pairs.has(key)) pairs.set(key, []);
        pairs.get(key).push(row);
    }
    const complete = [];
    for (const games of pairs.values()) {
        if (games.length === 1) continue;
        games.sort((a, b) => a.index - b.index);
        const [first, second] = games;
        if (games.length !== 2 || !first.aFirst || second.aFirst || second.index !== first.index + 1 ||
            openingLine(first) !== openingLine(second)) {
            throw new Error("Mismatched rated opening pair: " + first.openingId);
        }
        complete.push(games);
    }
    return complete.sort(([a], [b]) => a.a.localeCompare(b.a) || a.b.localeCompare(b.b) || a.index - b.index);
}

function gameGroups(rows) {
    const groups = new Map();
    for (const row of rows) {
        const a = levelName(row.a), b = levelName(row.b);
        if (!a || !b || LEVELS.indexOf(a) >= LEVELS.indexOf(b)) throw new Error("Unexpected round robin pair");
        const key = [a, b, row.aFirst].join("/");
        if (!groups.has(key)) {
            const x = fittedNames.map(name => name === a ? 1 : name === b ? -1 : 0);
            x[x.length - 1] = row.aFirst ? 1 : -1;
            groups.set(key, {a, b, aFirst: row.aFirst, x, games: []});
        }
        groups.get(key).games.push(row);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, group]) => {
        group.games.sort((a, b) => a.index - b.index);
        const n = group.games.length, wins = group.games.filter(row => row.winner === "A").length;
        const draws = group.games.filter(row => row.winner === "draw").length;
        return {...group, n, wins, draws, scored: wins + draws / 2};
    });
}

function solve(matrix, rhs) {
    const m = matrix.map((row, i) => [...row, rhs[i]]);
    const n = m.length;
    for (let col = 0; col < n; col++) {
        let pivot = col;
        for (let i = col + 1; i < n; i++) {
            if (Math.abs(m[i][col]) > Math.abs(m[pivot][col])) pivot = i;
        }
        if (Math.abs(m[pivot][col]) < 1e-10) return null;
        [m[pivot], m[col]] = [m[col], m[pivot]];
        const divisor = m[col][col];
        for (let j = col; j <= n; j++) m[col][j] /= divisor;
        for (let i = 0; i < n; i++) {
            if (i === col) continue;
            const factor = m[i][col];
            for (let j = col; j <= n; j++) m[i][j] -= factor * m[col][j];
        }
    }
    return m.map(row => row[n]);
}

function fit(groups) {
    const size = fittedNames.length;
    const softplus = x => Math.max(0, x) + Math.log1p(Math.exp(-Math.abs(x)));
    const loss = theta => groups.reduce((sum, {x, n, scored}) => {
        const logOdds = dot(x, theta);
        return sum + scored * softplus(-logOdds) + (n - scored) * softplus(logOdds);
    }, 0);
    let theta = Array(size).fill(0);
    for (let iter = 0; iter < 80; iter++) {
        const gradient = Array(size).fill(0);
        const info = Array.from({length: size}, () => Array(size).fill(0));
        for (const {x, n, scored} of groups) {
            const odds = dot(x, theta);
            const e = Math.exp(-Math.abs(odds));
            const weight = n * e / (1 + e) ** 2;
            const residual = (scored * Math.exp(-Math.max(odds, 0)) -
                (n - scored) * Math.exp(Math.min(odds, 0))) / (1 + e);
            for (let i = 0; i < size; i++) {
                gradient[i] += x[i] * residual;
                for (let j = 0; j < size; j++) info[i][j] += x[i] * x[j] * weight;
            }
        }
        const step = solve(info, gradient);
        if (!step) return null;
        if (Math.max(...step.map(Math.abs)) < 1e-7) {
            const values = Object.fromEntries(fittedNames.map((name, i) => [name, theta[i] * SCALE]));
            const {firstMoveAdvantage, ...offsets} = values;
            const ratings = Object.fromEntries(LEVELS.map(level => [level, ANCHOR_RATING + (offsets[level] ?? 0)]));
            return {ratings, firstMoveAdvantage};
        }
        const before = loss(theta);
        let accepted = false;
        for (let fraction = 1; fraction >= 1 / 1024; fraction /= 2) {
            const next = theta.map((x, i) => x + fraction * step[i]);
            if (loss(next) <= before + 1e-12) {
                theta = next;
                accepted = true;
                break;
            }
        }
        if (!accepted) return null;
    }
    return null;
}

function bootstrap(groups, repeats = 2000, seed = 52203) {
    const rng = random(seed);
    const results = Object.fromEntries([...LEVELS, "firstMoveAdvantage"].map(level => [level, []]));
    let failed = 0;
    const groupIndices = new Map(groups.map(({a, b, aFirst}, i) => [JSON.stringify([a, b, aFirst]), i]));
    const strata = new Map();
    for (const [first, second] of openingPairs(groups.flatMap(group => group.games))) {
        const a = levelName(first.a), b = levelName(first.b);
        const key = JSON.stringify([a, b]);
        if (!strata.has(key)) strata.set(key, {
            firstIndex: groupIndices.get(JSON.stringify([a, b, true])),
            secondIndex: groupIndices.get(JSON.stringify([a, b, false])),
            scores: [],
        });
        strata.get(key).scores.push([score(first), score(second)]);
    }
    for (let rep = 0; rep < repeats; rep++) {
        const sample = groups.map(group => ({...group, scored: 0}));
        for (const {firstIndex, secondIndex, scores} of strata.values()) {
            for (let i = 0; i < scores.length; i++) {
                const [first, second] = scores[Math.floor(rng() * scores.length)];
                sample[firstIndex].scored += first;
                sample[secondIndex].scored += second;
            }
        }
        const model = fit(sample);
        if (!model) { failed++; continue; }
        for (const key of LEVELS) results[key].push(model.ratings[key]);
        results.firstMoveAdvantage.push(model.firstMoveAdvantage);
    }
    const lo = Math.floor(0.025 * repeats), hi = Math.ceil(0.975 * repeats) - 1;
    const intervals = Object.fromEntries(Object.entries(results).map(([key, values]) => {
        if (key === ANCHOR) return [key, [ANCHOR_RATING, ANCHOR_RATING]];
        // Put failed fits at the adverse end of each tail.
        values.sort((a, b) => a - b);
        return [key, [values[lo - failed] ?? -Infinity, values[hi] ?? Infinity]];
    }));
    return {intervals, failed, repeats};
}

const predict = (model, a, b, aFirst) => winChance(model.ratings[a] - model.ratings[b] +
    (aFirst ? 1 : -1) * model.firstMoveAdvantage);
const meanScore = rows => rows.reduce((sum, row) => sum + score(row), 0);
const adjacent = (a, b) => LEVELS.indexOf(b) === LEVELS.indexOf(a) + 1;

function openingScoreInterval(pairs) {
    const scores = pairs.map(pair => meanScore(pair) / 2);
    const n = scores.length;
    // Identical observed scores cannot give a useful percentile interval.
    if (scores.every(value => value === scores[0])) {
        const [lo, hi] = wilson(scores[0] * n, n);
        return [scores[0] === 0 ? 0 : lo, scores[0] === 1 ? 1 : hi];
    }
    const rng = random(60553);
    const samples = Array.from({length: 2000}, () => {
        let total = 0;
        for (let i = 0; i < n; i++) total += scores[Math.floor(rng() * n)];
        return total / n;
    }).sort((a, b) => a - b);
    const tail = Math.floor(0.025 * samples.length);
    return [samples[tail], samples[samples.length - 1 - tail]];
}

function pairStats(groups, adjacentModel) {
    return LEVELS.flatMap((a, i) => LEVELS.slice(i + 1).map(b => {
        const matches = groups.filter(group => group.a === a && group.b === b);
        const n = matches.reduce((sum, group) => sum + group.n, 0);
        const scored = matches.reduce((sum, group) => sum + group.scored, 0);
        const actual = n ? scored / n : null;
        const openings = n / 2;
        const distinct = new Set(matches.find(group => group.aFirst)?.games.map(openingLine)).size;
        const ci = openings ? openingScoreInterval(openingPairs(matches.flatMap(group => group.games))) : null;
        const isAdjacent = adjacent(a, b);
        const expected = n && adjacentModel && !isAdjacent
            ? matches.reduce((sum, group) => sum + group.n * predict(adjacentModel, a, b, group.aFirst), 0) / n : null;
        const pass = expected !== null && (Math.abs(expected - actual) <= 0.05 ||
            (ci[0] <= expected && expected <= ci[1]));
        const wins = matches.reduce((sum, group) => sum + group.wins, 0);
        const draws = matches.reduce((sum, group) => sum + group.draws, 0);
        const first = matches.find(group => group.aFirst)?.n ?? 0;
        return {a, b, n, openings, distinct, wins, draws, first, actual, ci, isAdjacent, expected, pass};
    }));
}

function calibration(groups, model) {
    const buckets = Array.from({length: 5}, (_, i) => ({
        lo: (5 + i) / 10, hi: (6 + i) / 10, n: 0, scored: 0, predicted: 0,
    }));
    for (const {a, b, aFirst, n, scored} of model ? groups : []) {
        const p = predict(model, a, b, aFirst);
        const favorite = Math.max(p, 1 - p);
        const bucket = buckets.find((bucket, i) => favorite < bucket.hi || i === 4);
        bucket.n += n;
        bucket.scored += p >= 0.5 ? scored : n - scored;
        bucket.predicted += favorite * n;
    }
    return buckets.map(bucket => {
        const {n, lo, hi} = bucket;
        const observed = n ? bucket.scored / n : null;
        return {...bucket, expected: n ? bucket.predicted / n : null, observed,
            pass: n > 0 && lo <= observed && observed <= hi};
    });
}

function splitHalves(groups, seed = 59707) {
    const rng = random(seed);
    const halves = [[], []];
    let side = 0;
    const strata = new Map();
    for (const pair of openingPairs(groups.flatMap(group => group.games))) {
        const key = JSON.stringify([pair[0].a, pair[0].b]);
        if (!strata.has(key)) strata.set(key, []);
        strata.get(key).push(pair);
    }
    for (const pairs of strata.values()) {
        for (let i = pairs.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
        }
        for (const pair of pairs) { halves[side].push(...pair); side = 1 - side; }
    }
    return halves;
}

function measure(rows, repeats) {
    const clean = rows.filter(row => !row.illegal);
    const usable = openingPairs(clean).flat();
    const groups = gameGroups(usable);
    const model = fit(groups);
    const result = model ? bootstrap(groups, repeats) : null;
    const bothColors = groups.length === 20 && groups.every(group => group.n >= 2);
    const precision = bothColors && !!result && LEVELS.every(level => {
        const [lo, hi] = result.intervals[level], point = model.ratings[level];
        return point - lo <= 40 && hi - point <= 40;
    });
    return {usable, pending: clean.length - usable.length, forfeits: rows.length - clean.length, groups, model, result, precision};
}

function checkRatings(rows, repeats) {
    const measured = measure(rows, repeats);
    const {groups, model} = measured;
    const adjacentModel = fit(groups.filter(({a, b}) => adjacent(a, b)));
    const pairs = pairStats(groups, adjacentModel);
    const buckets = calibration(groups, model);
    const halves = splitHalves(groups);
    const [left, right] = halves.map(rows => fit(gameGroups(rows)));
    const stability = LEVELS.map(level => {
        const a = left?.ratings[level] ?? null, b = right?.ratings[level] ?? null;
        const gap = a === null || b === null ? null : Math.abs(a - b);
        return {level, a, b, gap, pass: gap !== null && gap <= 40};
    });
    return {...measured, pairs, buckets, stability, halfCounts: halves.map(rows => rows.length), adjacentModel};
}

function invertScore(p, advantage) {
    if (p <= 0) return -Infinity;
    if (p >= 1) return Infinity;
    let lo = -10000, hi = 10000;
    for (let i = 0; i < 55; i++) {
        const mid = (lo + hi) / 2;
        const expected = (winChance(mid + advantage) + winChance(mid - advantage)) / 2;
        if (expected < p) lo = mid;
        else hi = mid;
    }
    return (lo + hi) / 2;
}

function scoreCaps(rows, advantage = 0) {
    const samples = new Map();
    const clean = rows.filter(row => !row.illegal);
    const complete = openingPairs(clean);
    for (const pair of complete) {
        const [row] = pair;
        const {level, cap} = readLevelSpec(row.a);
        const above = LEVELS[LEVELS.indexOf(level) + 1];
        if (cap === undefined || !above || levelName(row.b) !== above ||
            (above === ANCHOR && row.b !== levelSpec(ANCHOR))) throw new Error("Unexpected cap trial");
        const key = JSON.stringify([row.a, row.b]);
        if (!samples.has(key)) samples.set(key, {level, cap, spec: row.a, opponent: row.b, pairs: []});
        samples.get(key).pairs.push(pair);
    }
    const estimates = new Map([[levelSpec(ANCHOR), ANCHOR_RATING]]);
    const trials = [];
    const recommend = new Map();
    let reference = levelSpec(ANCHOR);
    for (const [level, target] of Object.entries(TARGETS)) {
        const levelTrials = [...samples.values()].filter(trial => trial.level === level).map(({pairs, ...trial}) => {
            const games = pairs.flat();
            const n = games.length, scored = meanScore(games), openings = n / 2;
            const gap = invertScore(scored / n, advantage);
            const opponentRating = estimates.get(trial.opponent);
            const rating = opponentRating === undefined ? null : opponentRating + gap;
            const gapCI = openingScoreInterval(pairs).map(p => invertScore(p, advantage));
            const ci = rating === null ? null : gapCI.map(gap => opponentRating + gap);
            const tested = openings >= 2 && rating !== null;
            const candidate = tested && Math.abs(rating - target) <= 50;
            const confirmed = candidate && ci[0] >= target - 50 && ci[1] <= target + 50;
            const meanIters = games.reduce((sum, row) => sum + (row.itersA ?? 0), 0) / n;
            return {...trial, n, openings, scored, gap, gapCI, rating, ci, target, candidate, confirmed, meanIters};
        });
        const ranked = levelTrials.filter(trial => trial.opponent === reference && Number.isFinite(trial.rating) &&
            trial.openings >= 2).sort((a, b) => Number(b.confirmed) - Number(a.confirmed) ||
                Math.abs(a.rating - target) - Math.abs(b.rating - target) || b.n - a.n || a.cap - b.cap);
        const best = ranked[0];
        if (best) recommend.set(level, best);
        reference = best?.spec;
        // A cap tested against more than one upper cap inherits the chosen reference when available.
        for (const trial of levelTrials.filter(trial => Number.isFinite(trial.rating)).sort((a, b) => a.n - b.n)) {
            estimates.set(trial.spec, trial.rating);
        }
        if (best) estimates.set(best.spec, best.rating);
        trials.push(...levelTrials.sort((a, b) => a.cap - b.cap || a.opponent.localeCompare(b.opponent)));
    }
    return {trials, recommend, pending: clean.length - 2 * complete.length, forfeits: rows.length - clean.length};
}

module.exports = {LEVELS, ANCHOR, ANCHOR_RATING, TARGETS, predict, gameGroups, fit, bootstrap,
    checkRatings, measure, scoreCaps, openingPairs, splitHalves};
