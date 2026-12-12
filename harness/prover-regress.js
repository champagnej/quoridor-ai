"use strict";

// Every live proven puzzle, proved again: a prover change must never change an answer.
//   node harness/prover-regress.js [--ms 3000] [--threads 3] [--js src/js] [--out results/regress.json]
//   node harness/prover-regress.js --compare old.json new.json
// For each puzzle in every served set (FILES below): Prover.unique(7) on the puzzle
// position. A run fails when the prover proves a key move other than the stored answer. --compare fails when a puzzle
// the old run proved is not proved the same way (same key move, same refuted moves) by the new run.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const root = path.resolve(__dirname, "..");
const dir = path.join(root, "src/js");
const Any = require(path.join(dir, "engine-any.js"));
const Tactics = require(path.join(dir, "tactics.js"));
const {Game} = require("./map-start.js").loadReferee(dir);
// Every served puzzle set (puzzles-middle.json is empty and puzzles-round1.json is not served).
const FILES = ["puzzles.json", "puzzles-multi.json", "puzzles-calc.json", "puzzles-fences.json", "puzzles-hard.json",
    "puzzles-small-hard.json"];

function check(puzzle, ms, js) {
    const {Prover} = require(path.join(path.resolve(js), "prover.js"));
    const state = Any.State.fromOriginal(Tactics.restore(puzzle, Game));
    const {rows, cols} = puzzle.board;
    const t0 = performance.now();
    const r = new Prover(state, {ms}).unique(7);
    const took = Math.round(performance.now() - t0);
    const move = r ? Any.toOriginalMove(r.move, rows, cols) : null;
    return {id: puzzle.id, proven: !!r, move, losses: r ? r.losses.map(l => l.move).sort((a, b) => a - b) : null, ms: took,
        agrees: r ? JSON.stringify(move) === JSON.stringify(puzzle.move) : null};
}

async function run(args) {
    const ms = Number(args.ms), threads = Math.min(3, Number(args.threads)), js = args.js ?? dir;
    const jobs = [];
    for (const file of FILES) for (const p of require(path.join(root, "src/data", file))) jobs.push({...p, file});
    const results = [];
    let next = 0;
    const t0 = performance.now();
    await Promise.all(Array.from({length: threads}, () => new Promise((resolve, reject) => {
        const worker = new Worker(__filename, {workerData: {ms, js}});
        const feed = () => next < jobs.length ? worker.postMessage(jobs[next++]) : worker.terminate().then(resolve);
        worker.on("message", r => {
            results.push(r);
            if (r.agrees === false) console.log("WRONG ANSWER", r.file, r.id, JSON.stringify(r.move));
            feed();
        });
        worker.on("error", reject);
        feed();
    })));
    results.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const byFile = {};
    for (const r of results) {
        const f = byFile[r.file] ??= {puzzles: 0, proven: 0, wrong: 0};
        f.puzzles++;
        if (r.proven) f.proven++;
        if (r.agrees === false) f.wrong++;
    }
    const summary = {ms, byFile, wrong: results.filter(r => r.agrees === false).length,
        seconds: Math.round((performance.now() - t0) / 1000)};
    console.log(JSON.stringify(summary));
    if (args.out) fs.writeFileSync(args.out, JSON.stringify({summary, results}, null, 1) + "\n");
    if (summary.wrong) process.exitCode = 1;
}

function compare(oldFile, newFile) {
    const before = JSON.parse(fs.readFileSync(oldFile, "utf8")).results, after = new Map();
    for (const r of JSON.parse(fs.readFileSync(newFile, "utf8")).results) after.set(r.id, r);
    let same = 0, lost = 0, changed = 0, gained = 0;
    for (const a of before) {
        const b = after.get(a.id);
        if (!a.proven) { if (b?.proven) gained++; continue; }
        if (!b?.proven) { lost++; console.log("NOT PROVED AGAIN", a.id); continue; }
        if (JSON.stringify(a.move) !== JSON.stringify(b.move) || JSON.stringify(a.losses) !== JSON.stringify(b.losses)) {
            changed++;
            console.log("CHANGED", a.id, JSON.stringify(a.move), JSON.stringify(b.move));
        } else same++;
    }
    console.log(JSON.stringify({provedBefore: same + lost + changed, same, lost, changed, gained}));
    if (lost || changed) process.exitCode = 1;
}

if (isMainThread && require.main === module) {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* ignore */ }
    const {values: args, positionals} = parseArgs({allowPositionals: true, options: {
        ms: {type: "string", default: "3000"}, threads: {type: "string", default: "3"}, js: {type: "string"},
        out: {type: "string"}, compare: {type: "boolean", default: false},
    }});
    if (args.compare) compare(positionals[0], positionals[1]);
    else run(args).catch(error => { console.error(error); process.exitCode = 1; });
} else if (!isMainThread) {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* ignore */ }
    parentPort.on("message", p => parentPort.postMessage({...check(p, workerData.ms, workerData.js), file: p.file}));
}
