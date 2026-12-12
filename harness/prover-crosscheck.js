"use strict";

// A consistency check for proofs too big for brute force (the hard benchmark). A proof that w wins position S is a
// strategy, so after w's proven move every reply of the other side must still be a w win. For each proven position:
// w's proven move, then every legal reply (level 1), and for the first few replies w's next proven move and the first
// few replies again (level 2). At each reached position the prover tries to prove the OTHER side wins. Any such proof
// is a contradiction: one of the two proofs is wrong. It also counts how often w is proven again (not a soundness
// check, an unknown is fine), and plays every root proof out with playOut.
//   node harness/prover-crosscheck.js [--only 7,21,34] [--ms 1500] [--depth 15] [--threads 3] [--wide 6] [--rootMs 60000]
const os = require("node:os");
const path = require("node:path");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const root = path.resolve(__dirname, "..");
const dir = path.join(root, "src/js");
const {Prover, playOut, orderedMoves, describe} = require(path.join(dir, "prover.js"));
const Any = require(path.join(dir, "engine-any.js"));
const Tactics = require(path.join(dir, "tactics.js"));
const {Game} = require("./map-start.js").loadReferee(dir);
// As hard-bench.js stateOf (not required from there: its worker branch would run inside these workers).
const stateOf = entry => Any.State.fromOriginal(Tactics.restore(entry, Game));

function below() {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* ignore */ }
}

// Proof that side w wins s within the schedule up to depth, or null (time out counts as null).
function prove(s, w, ms, depth) {
    const p = new Prover(s, {ms});
    try { return p.proveFrom(s, w, 0n, 0, depth); } catch (error) { if (error && error.limit) return null; throw error; }
}

// One reached position: does the prover call the other side the winner (bad), and is w proven again?
function probe(job) {
    const s = stateOf(job.entry);
    for (const m of job.moves) s.play(m);
    const w = job.w, o = w ^ 1;
    if (s.winner !== -1) return {...job.tag, winner: s.winner, bad: s.winner === o, again: s.winner === w};
    const other = prove(s, o, job.ms, job.depth);
    const mine = other ? null : prove(s, w, job.ms, job.depth);
    return {...job.tag, bad: !!other, again: !!mine, otherLine: other ? describe(other).line : null,
        next: mine && s.toMove === w && mine.move >= 0 ? mine.move : -1};
}

function pool(jobs, threads, onResult) {
    let next = 0;
    return Promise.all(Array.from({length: Math.min(threads, jobs.length)}, () => new Promise((resolve, reject) => {
        const worker = new Worker(__filename);
        const feed = () => next < jobs.length ? worker.postMessage(jobs[next++]) : worker.terminate().then(resolve);
        worker.on("message", r => { onResult(r); feed(); });
        worker.on("error", reject);
        feed();
    })));
}

async function main() {
    below();
    const {values: args} = parseArgs({options: {
        bench: {type: "string", default: "harness/data/hard-bench.json"}, only: {type: "string"},
        ms: {type: "string", default: "1500"}, depth: {type: "string", default: "15"},
        threads: {type: "string", default: "3"}, wide: {type: "string", default: "6"}, rootMs: {type: "string", default: "60000"},
    }});
    const bench = require(path.resolve(args.bench));
    const ms = Number(args.ms), depth = Number(args.depth), threads = Math.min(3, Number(args.threads)), wide = Number(args.wide);
    const indices = args.only ? args.only.split(",").map(Number) : bench.positions.map((_, i) => i);
    const stats = {roots: 0, playOutOk: 0, playOutFail: 0, level1: 0, level2: 0, contradictions: 0, provenAgain: 0};
    const bad = [];
    for (const index of indices) {
        const entry = bench.positions[index], s = stateOf(entry);
        const v = new Prover(s, {ms: Number(args.rootMs)}).verdict(depth);
        if (!v) { console.log(`${index}: not proven at the root in ${args.rootMs} ms, skipped`); continue; }
        stats.roots++;
        const w = v.winner;
        const played = playOut(s, w, v);
        if (played) stats.playOutOk++; else { stats.playOutFail++; bad.push({index, playOut: false}); }
        // w's proven move first, when w is to move.
        const start = s.toMove === w ? [v.line[0]] : [];
        const at = s.clone();
        for (const m of start) at.play(m);
        const replies = orderedMoves(at);
        const jobs = replies.map((d, k) => ({entry, w, ms, depth, moves: [...start, d], tag: {index, level: 1, k, d}}));
        const level1 = [];
        await pool(jobs, threads, r => { level1.push(r); });
        stats.level1 += level1.length;
        // Level 2: for the first `wide` replies (best-looking first), w's proven move and the first `wide` replies to it.
        const jobs2 = [];
        for (const r of level1.filter(r => r.k < wide && r.next >= 0)) {
            const a = at.clone();
            a.play(r.d);
            a.play(r.next);
            if (a.winner !== -1) continue;
            for (const d2 of orderedMoves(a).slice(0, wide)) {
                jobs2.push({entry, w, ms, depth, moves: [...start, r.d, r.next, d2], tag: {index, level: 2, d: r.d, d2}});
            }
        }
        const level2 = [];
        await pool(jobs2, threads, r => { level2.push(r); });
        stats.level2 += level2.length;
        for (const r of [...level1, ...level2]) {
            if (r.bad) { stats.contradictions++; bad.push(r); console.log("CONTRADICTION", JSON.stringify(r)); }
            if (r.again) stats.provenAgain++;
        }
        console.log(`${index}: winner ${w}, playOut ${played ? "ok" : "FAILED"}, level 1 ${level1.length} ` +
            `(${level1.filter(r => r.again).length} proven again), level 2 ${level2.length} ` +
            `(${level2.filter(r => r.again).length} proven again), contradictions ${[...level1, ...level2].filter(r => r.bad).length}`);
    }
    console.log(JSON.stringify(stats));
    if (stats.contradictions || stats.playOutFail) process.exitCode = 1;
}

if (isMainThread && require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
else if (!isMainThread) {
    below();
    parentPort.on("message", job => parentPort.postMessage(probe(job)));
}
