"use strict";
/*
 * Picks and proves the small-board set (src/data/puzzles-small-search.json) out of Solver.cs candidates.
 *
 *   node harness/small/tiny.js select work-dir candidates.jsonl [...]
 *   node harness/small/tiny.js write work-dir
 *   EXTRAS=old-cap-extras.jsonl ... select     also fills limits 3 and 5 with an earlier run's extras first
 *
 * A puzzle is kept when it is proven (build.js prove: one winning move at each asked turn, best-line.js replies, a
 * tempting move only a fence punishes), is no copy of a served puzzle or of a kept one, and its idea (ideas-tiny.js)
 * has room. Puzzles a bot misses are taken first, then the ones every bot finds. The set already in the JSON file is
 * never dropped: a later run only adds to it. select also counts what limits of 3 and 5 per idea would add.
 * Every proof and bot check is cached in work-dir/cache.jsonl, so a rerun is cheap.
 */
const fs = require("node:fs");
const path = require("node:path");
const {Worker, isMainThread, parentPort} = require("node:worker_threads");
const C = require("./common.js");
const {prove, botSolves, firstMoveMiss, NEAR} = require("./build.js");
const {ideaOf} = require("./ideas-tiny.js");
const {canonical} = require("./layouts.js");
const {positionKey, solverKey} = require("../redo-hard.js");
const Similarity = require("../similarity.js");
const {served} = require("./census.js");

const root = path.resolve(__dirname, "../..");
const OUT = path.join(root, "src/data/puzzles-small-search.json");
const CAPS = [2, 3, 5];
const WORKERS = 3;
const LEVEL_NAMES = ["Novice", "Average", "Good", "Strong", "Expert"];
// Two positions on one board this close (fences changed, pawn squares moved, hands changed) are one edited puzzle.
const EDIT = 2;

const jsonl = file => fs.existsSync(file)
    ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
const readJson = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];

// The board from the solver's side, and its left-right mirror.
function views(puzzle) {
    const {board, position} = C.Tactics.orient(puzzle), me = position.turn % 2;
    return [false, true].map(mirror => ({
        size: `${board.rows}x${board.cols}`,
        rows: board.rows,
        cols: board.cols,
        mine: [position.bottom[0], mirror ? board.cols - 1 - position.bottom[1] : position.bottom[1]],
        theirs: [position.top[0], mirror ? board.cols - 1 - position.top[1] : position.top[1]],
        hand: [position.left[me], position.left[1 - me]],
        fences: new Set([...position.fixed, ...position.fences]
            .map(([t, r, c]) => `${t}${r},${mirror ? board.cols - 2 - c : c}`))
    }));
}

const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

function editDistance(a, b) {
    let diff = 0;
    for (const f of a.fences) if (!b.fences.has(f)) diff++;
    for (const f of b.fences) if (!a.fences.has(f)) diff++;
    return diff + far(a.mine, b.mine) + far(a.theirs, b.theirs) + far(a.hand, b.hand);
}

// A position set into a bigger board (shifted, and mirrored by the caller): changes inside that window.
function embedDistance(small, big) {
    if (small.size === big.size || small.rows > big.rows || small.cols > big.cols) return Infinity;
    const fences = [...small.fences].map(f => [f[0], ...f.slice(1).split(",").map(Number)]);
    let best = Infinity;
    for (let dr = 0; dr <= big.rows - small.rows; dr++) {
        for (let dc = 0; dc <= big.cols - small.cols; dc++) {
            const moved = new Set(fences.map(([t, r, c]) => `${t}${r + dr},${c + dc}`));
            let diff = 0, inside = 0;
            for (const f of big.fences) {
                const [r, c] = f.slice(1).split(",").map(Number);
                if (r < dr || r > dr + small.rows - 2 || c < dc || c > dc + small.cols - 2) continue;
                inside++;
                if (!moved.has(f)) diff++;
            }
            diff += moved.size - (inside - diff);
            const at = ([r, c]) => [r + dr, c + dc];
            diff += far(at(small.mine), big.mine) + far(at(small.theirs), big.theirs) + far(small.hand, big.hand);
            best = Math.min(best, diff);
        }
    }
    return best;
}

const layoutKey = view => `${view.size}:${[...view.fences].sort().join("")}`;

// Two asked lines that share 4 or more moves and differ at most in the shorter one's last move (Opus check, 12/12).
function sameButLast(a, b) {
    let same = 0;
    while (same < a.length && a[same] === b[same]) same++;
    return same >= 4 && same >= Math.min(a.length, b.length) - 1;
}

// What a new puzzle must not repeat.
class Seen {
    constructor(servedSet, kept) {
        this.positions = new Set();
        this.keys = new Set();
        this.lines = [];           // asked moves, to catch a line that differs only in its last move
        this.items = [];
        this.views = [];
        this.layouts = new Set();      // of the new set only: one puzzle per fence layout
        for (const p of servedSet) this.add(p, false);
        for (const p of kept) this.add(p, true);
    }

    add(p, mine) {
        this.positions.add(positionKey(p));
        if (p.forcedMoves > 1) this.keys.add(solverKey(p));
        if (p.forcedMoves > 1) this.lines.push(solverKey(p).split(" "));
        this.items.push(Similarity.describe(p));
        const [view, mirrored] = views(p);
        this.views.push(view);
        if (mine) this.layouts.add(layoutKey(view)).add(layoutKey(mirrored));
    }

    // Why p is a copy, or null.
    copy(p) {
        if (this.positions.has(positionKey(p))) return "same position (or its mirror)";
        if (p.forcedMoves > 1 && this.keys.has(solverKey(p))) return "same asked moves, shifted or mirrored";
        if (p.forcedMoves > 1 && this.lines.some(other => sameButLast(solverKey(p).split(" "), other)))
            return "same asked moves but the last";
        const both = views(p);
        if (this.layouts.has(layoutKey(both[0]))) return "same fence layout as a new puzzle";
        const edited = this.views.some(other => other.size === both[0].size &&
            both.some(view => editDistance(view, other) <= EDIT));
        if (edited) return "an edited position";
        const embedded = this.views.some(other => both.some(view =>
            Math.min(embedDistance(view, other), embedDistance(other, view)) <= EDIT));
        if (embedded) return "a position from another board size, shifted or edited";
        const item = Similarity.describe(p);
        return this.items.some(other => Similarity.compare(item, other).score >= NEAR)
            ? "near-copy by similarity (0.65 or more)" : null;
    }
}

// Proof and first-move bot check for one candidate. Runs in a worker thread.
function examine(candidate) {
    const id = C.toPuzzle(candidate).id;
    try {
        const result = prove(candidate);
        if (result.drop) return {id, drop: result.drop};
        const puzzle = result.puzzle;
        if (candidate.frame.startsWith("rn")) puzzle.source.kind = "random board";
        return {id, puzzle, idea: ideaOf(puzzle), miss: firstMoveMiss(puzzle), sig: candidate.sig};
    } catch (error) {
        // A table too big for the thread's memory loses that one candidate.
        if (error instanceof RangeError) return {id, drop: "too big to prove"};
        throw error;
    }
}

function pool(size) {
    const workers = Array.from({length: size}, () => new Worker(__filename, {resourceLimits: {maxOldGenerationSizeMb: 1536}}));
    return {
        run(jobs, each = () => {}) {
            let next = 0;
            const out = new Array(jobs.length);
            return Promise.all(workers.map(worker => new Promise((resolve, reject) => {
                const feed = () => {
                    if (next >= jobs.length) return resolve();
                    const at = next++;
                    worker.once("message", message => { out[at] = message; each(message); feed(); });
                    worker.postMessage(jobs[at]);
                };
                worker.removeAllListeners("error");
                worker.on("error", reject);
                feed();
            }))).then(() => out);
        },
        close: () => Promise.all(workers.map(w => w.terminate()))
    };
}

async function select(work, files) {
    const cacheFile = path.join(work, "cache.jsonl");
    const cache = new Map(jsonl(cacheFile).map(row => [row.id, row]));
    const before = readJson(OUT);
    const servedSet = served();
    const seen = new Seen(servedSet, before);
    const cuts = new Map(), cut = (why, n = 1) => cuts.set(why, (cuts.get(why) || 0) + n);
    const counts = new Map();
    for (const p of before) counts.set(p.idea, (counts.get(p.idea) || 0) + 1);

    // Candidates by idea, hardest first (Solver.cs's score: long, many losing moves, a key move that looks wrong).
    const buckets = new Map();
    let total = 0;
    const taken = new Set(before.map(p => p.id));
    for (const c of files.flatMap(jsonl)) {
        total++;
        const draft = {...C.toPuzzle(c), forcedMoves: c.counted};
        if (taken.has(draft.id)) continue;
        taken.add(draft.id);
        const idea = ideaOf(draft);
        if (!buckets.has(idea)) buckets.set(idea, []);
        buckets.get(idea).push({c, draft, idea});
    }
    for (const list of buckets.values()) list.sort((a, b) => b.c.score - a.c.score || a.draft.id.localeCompare(b.draft.id));
    console.log("candidates", total, "ideas among them", buckets.size);

    const workers = pool(WORKERS);
    const chosen = [], byCap = {}, dead = new Set();
    const examineAll = async entries => {
        const jobs = entries.filter(e => !cache.has(e.draft.id));
        // Saved as each one finishes, so a run that is stopped loses only what is in flight.
        await workers.run(jobs.map(e => e.c), row => {
            cache.set(row.id, row);
            fs.appendFileSync(cacheFile, JSON.stringify(row) + "\n");
        });
    };

    // An earlier run's extras hold their places under limits 3 and 5 (never in the file), so the counts add up.
    const extras = process.env.EXTRAS ? jsonl(process.env.EXTRAS) : [];
    const earlier = {};
    for (const cap of CAPS) {
        earlier[cap] = 0;
        for (const x of extras) {
            if (cap === CAPS[0] || x.cap > cap || (counts.get(x.idea) || 0) >= cap || seen.copy(x.puzzle)) continue;
            if (taken.has("held " + x.puzzle.id)) continue;
            taken.add("held " + x.puzzle.id);
            seen.add(x.puzzle, true);
            counts.set(x.idea, (counts.get(x.idea) || 0) + 1);
            earlier[cap]++;
        }
        if (cap !== CAPS[0]) earlier[cap] += earlier[CAPS[CAPS.indexOf(cap) - 1]] || 0;
        for (const gated of [true, false]) {
            const at = new Map([...buckets.keys()].map(idea => [idea, 0]));
            for (let round = 0; ; round++) {
                // Rare ideas go first, so a common one does not use up a layout a rare one needs.
                const open = [...buckets.keys()].filter(idea => (counts.get(idea) || 0) < cap)
                    .sort((a, b) => buckets.get(a).length - buckets.get(b).length || a.localeCompare(b));
                const batch = [];
                for (const idea of open) {
                    const list = buckets.get(idea);
                    let i = at.get(idea);
                    for (; i < list.length; i++) {
                        const entry = list[i], id = entry.draft.id;
                        if (dead.has(id)) continue;
                        const row = cache.get(id);
                        if (gated && row && !row.drop && !row.miss) continue;      // for the second pass
                        const why = seen.copy(entry.draft);
                        if (why) { dead.add(id); cut(why); continue; }
                        break;
                    }
                    at.set(idea, i + 1);
                    if (i < list.length) batch.push(list[i]);
                }
                if (!batch.length) break;
                await examineAll(batch);
                for (const entry of batch) {
                    const row = cache.get(entry.draft.id);
                    if (row.drop) { dead.add(row.id); cut("failed the proof: " + row.drop); continue; }
                    if (gated && !row.miss) continue;
                    if ((counts.get(row.idea) || 0) >= cap) continue;
                    const why = seen.copy(row.puzzle);
                    if (why) { dead.add(row.id); cut(why); continue; }
                    seen.add(row.puzzle, true);
                    counts.set(row.idea, (counts.get(row.idea) || 0) + 1);
                    dead.add(row.id);
                    chosen.push({id: row.id, cap, miss: row.miss});
                }
                if (round % 10 === 9) console.log(`cap ${cap} ${gated ? "hard" : "all"} round ${round + 1}: ${chosen.length} chosen`);
            }
            console.log(`cap ${cap} ${gated ? "bot-missed" : "all"} pass done: ${chosen.length} chosen`);
        }
        byCap[cap] = chosen.length;
        console.log("cap", cap, "earlier extras held", earlier[cap]);
        fs.writeFileSync(path.join(work, "selection.json"), JSON.stringify({before: before.length, total, byCap, earlier, chosen,
            cuts: Object.fromEntries(cuts), candidateIdeas: buckets.size}, null, 1));
        console.log("cap", cap, "adds", chosen.length, "to", before.length, "kept before");
    }
    await workers.close();
    console.log("cuts", JSON.stringify(Object.fromEntries(cuts)));
}

// The weakest bot level that plays the whole asked line, above the strongest one that missed the first move.
function grade(puzzle) {
    const firstMove = {}, levels = {};
    for (const level of ["Novice", "Average", "Good"]) firstMove[level] = botSolves(puzzle, level, 1);
    const missed = Math.max(-1, ...["Novice", "Average", "Good"].map((level, i) => firstMove[level] <= 2 ? i : -1));
    let botLevel = "Expert+";
    for (const level of LEVEL_NAMES.slice(missed + 1)) {
        levels[level] = botSolves(puzzle, level, puzzle.forcedMoves);
        if (levels[level] >= 3) { botLevel = level; break; }
    }
    const difficulty = {Novice: 1, Average: 2, Good: 3, Strong: 4, Expert: 4, "Expert+": 5}[botLevel];
    const tier = ["", "Easy", "Medium", "Hard", "Hard", "Expert"][difficulty];
    return {tier, botLevel, difficulty, levels, firstMove};
}

// A guess, on the scale of tactics.js puzzleRating: longer asked lines and stronger bots missing it.
function ratingGuess(puzzle, difficulty, sig) {
    return Math.round((750 + 110 * Math.min(puzzle.forcedMoves, 6) + 170 * (difficulty - 1) + (puzzle.move[0] ? 0 : 40) +
        (/^[BAQ]/.test(sig) ? 80 : 0)) / 10) * 10;
}

async function write(work) {
    const cache = new Map(jsonl(path.join(work, "cache.jsonl")).map(row => [row.id, row]));
    const selection = JSON.parse(fs.readFileSync(path.join(work, "selection.json"), "utf8"));
    const before = readJson(OUT);
    const rows = selection.chosen.filter(x => x.cap === CAPS[0]).map(x => cache.get(x.id));
    const workers = pool(WORKERS);
    const graded = await workers.run(rows.map(row => ({grade: row.puzzle})));
    await workers.close();
    const added = rows.map((row, i) => {
        const g = graded[i];
        return {...row.puzzle, ...g, rating: ratingGuess(row.puzzle, g.difficulty, row.sig), idea: row.idea};
    });
    const out = [...before, ...added];
    // Uniqueness against everything served and the rest of this set (harness/similarity.js).
    const {byId} = Similarity.analyse([...served().filter(p => !out.some(q => q.id === p.id)), ...out]);
    for (const p of out) {
        const row = byId.get(p.id);
        p.uniqueness = +row.uniqueness.toFixed(2);
        p.nearest = {id: row.near[0].id, score: +row.near[0].score.toFixed(2)};
    }
    out.sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id));
    fs.writeFileSync(OUT, "[\n" + out.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");
    console.log("wrote", out.length, "of them new", added.length);
}

if (!isMainThread) {
    parentPort.on("message", job => parentPort.postMessage(job.grade ? grade(job.grade) : examine(job)));
} else if (require.main === module) {
    C.lowPriority();
    const [command, work, ...files] = process.argv.slice(2);
    if (command === "select") select(work, files);
    else if (command === "write") write(work);
    else console.log("usage: tiny.js select|write ...");
}

module.exports = {Seen, views, editDistance, embedDistance, grade, ratingGuess};
