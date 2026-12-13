"use strict";

// The prover's hard benchmark: midgame 9x9 positions where both sides still hold 3 or more fences and the Expert bot
// thinks one side wins (his challenge, 2026-12-07: "make even hard tactics, where the players have even more fences,
// and its even less clear.. still aim to fully solve them though").
//   node harness/hard-bench.js make [--seed 20261208] [--count 50] [--threads 3] [--out harness/data/hard-bench.json]
//   node harness/hard-bench.js run  [--ms 600000] [--threads 3] [--depth 7] [--bench harness/data/hard-bench.json]
//                                   [--only 0,5,7] [--out results/hard-bench-run.json] [--js other/src/js]
// make: Expert vs Expert self-play from the standard start with 10 fences each. Expert is the shipped level's
// settings (src/js/worker.js LEVELS.expert) with a fixed search count instead of a time limit (32,000 searches, its
// floor), and a seeded random source, so the same seed gives the same games. The first 0-12 plies are drawn in
// proportion to the search's visits (Expert alone repeats one game). A position is kept when both sides hold
// 3+ fences, the mover's win estimate is at least 0.85 or at most 0.15, and the exact solvers have not already
// settled it. At most 2 positions per game, at least 6 plies apart, and no position twice.
// run: proves each position with src/js/prover.js (verdict), the given time cap each, 3 worker threads at below-normal
// priority, and prints how many were proven, the median time per proof, and whether the winner matches the bot.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const root = path.resolve(__dirname, "..");
const dir = path.join(root, "src/js");
const Any = require(path.join(dir, "engine-any.js"));
const Classic = require(path.join(dir, "engine.js"));
const Tactics = require(path.join(dir, "tactics.js"));
const {snapshot} = require("./find-puzzles.js");
const {Game} = require("./map-start.js").loadReferee(dir);

const SEARCHES = 32000, MIN_FENCES = 3, SURE = 0.85, PER_GAME = 2, GAP = 6, MAX_PLIES = 160;

function seeded(seed) {
    let x = seed >>> 0 || 1;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}

function below() {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* ignore */ }
}

// One Expert vs Expert game. Returns the kept positions.
function playGame(seed) {
    const {Bot} = require(path.join(dir, "bot.js"));
    const {Net} = require(path.join(dir, "neteval.js"));
    globalThis.self = globalThis;
    require(path.join(dir, "net-weights.js"));
    const LEVELS = vm.compileFunction(fs.readFileSync(path.join(dir, "worker.js"), "utf8") + "\nreturn LEVELS;",
        ["importScripts", "onmessage"])(() => {});
    const net = new Net(globalThis.QNetWeights);
    const rand = seeded(Math.imul(seed, 0x9e3779b1));
    const humanFirst = rand() < 0.5;
    const game = new Game(humanFirst, false, {human: 10, bot: 10}, null);
    const opts = {...LEVELS.expert, timeMs: Infinity, maxIters: SEARCHES, minVisits: 0, maxTimeMs: Infinity,
        earlyStop: 0, ponderMs: 0, rand, net};
    const bots = [new Bot(opts), new Bot(opts)];
    const record = {id: `hard-${seed}`, map: null};
    const openingPlies = Math.floor(rand() * 13);
    const kept = [];
    let last = -GAP;
    for (let ply = 0; ply < MAX_PLIES && game.winner === null; ply++) {
        const state = Classic.State.fromOriginal(game);
        const move = bots[state.toMove].chooseMove(state);
        if (move < 0) break;
        const st = bots[state.toMove].lastStats || {};
        const any = Any.State.fromOriginal(game);
        if (any.wallsLeft[0] >= MIN_FENCES && any.wallsLeft[1] >= MIN_FENCES && !st.solved &&
            (st.winRate >= SURE || st.winRate <= 1 - SURE) && ply - last >= GAP && kept.length < PER_GAME) {
            kept.push({id: `${record.id}:${ply}`, game: record.id, ply, side: any.toMove === 0 ? "White" : "Black",
                botWinner: st.winRate >= SURE ? any.toMove : any.toMove ^ 1, winRate: +st.winRate.toFixed(3),
                walls: [...any.wallsLeft], dist: [any.dist(0), any.dist(1)],
                board: {rows: 9, cols: 9, map: null}, position: snapshot(game, record)});
            last = ply;
        }
        // Opening variety (as in harness/selfplay.js): the first 0-12 plies are drawn in proportion to the search's
        // visit counts, so the games differ. Expert alone plays nearly the same game from every seed.
        let played = move;
        const tree = bots[state.toMove].prevRoot;
        if (ply < openingPlies && tree && tree.children.length > 1) {
            let total = 0;
            for (const c of tree.children) total += c.n;
            let r = rand() * total;
            for (const c of tree.children) { r -= c.n; played = c.move; if (r <= 0) break; }
        }
        if (!game.doMove(Classic.toOriginalMove(played), true)) throw new Error("illegal self-play move");
    }
    return kept;
}

function stateOf(entry) {
    return Any.State.fromOriginal(Tactics.restore(entry, Game));
}

// One prover run per position, in the worker. Returns what it proved and how long it took.
function proveOne(entry, ms, depth, js = dir) {
    const {Prover} = require(path.join(path.resolve(js), "prover.js"));
    const state = stateOf(entry);
    const prover = new Prover(state, {ms});
    const t0 = performance.now();
    const v = prover.verdict(depth);
    const took = performance.now() - t0;
    return {id: entry.id, proven: !!v, winner: v ? v.winner : -1, plies: v ? v.plies : null, rules: v ? v.rules : [],
        ms: Math.round(took), nodes: prover.nodes, used: prover.used, botWinner: entry.botWinner};
}

function pool(jobs, threads, data, onResult) {
    let next = 0;
    return Promise.all(Array.from({length: Math.min(threads, jobs.length)}, () => new Promise((resolve, reject) => {
        const worker = new Worker(__filename, {workerData: data});
        const feed = () => {
            if (next >= jobs.length) { worker.terminate().then(resolve); return; }
            worker.postMessage(jobs[next++]);
        };
        worker.on("message", result => { onResult(result); feed(); });
        worker.on("error", reject);
        feed();
    })));
}

async function make(args) {
    const seed = Number(args.seed), count = Number(args.count), threads = Math.min(3, Number(args.threads));
    const positions = [];
    // Game g uses seed + g. Games are handed out in order and results kept in game order, so a rerun matches.
    const byGame = new Map();
    let g = 0, done = 0;
    const enough = () => {
        const seen = new Set();
        for (let k = 0; byGame.has(k); k++) for (const p of byGame.get(k)) seen.add(JSON.stringify([p.position.bottom, p.position.top, p.position.fences, p.position.left, p.position.turn & 1]));
        return seen.size >= count;
    };
    await new Promise((resolve, reject) => {
        let live = 0;
        const start = () => {
            if (enough()) { if (!live) resolve(); return; }
            const k = g++;
            live++;
            const worker = new Worker(__filename, {workerData: {mode: "make", seed: seed + k}});
            worker.on("message", kept => {
                byGame.set(k, kept);
                done++;
                console.log(`game ${k} (seed ${seed + k}): ${kept.length} kept`);
            });
            worker.on("error", reject);
            worker.on("exit", () => { live--; start(); });
        };
        for (let t = 0; t < threads; t++) start();
    });
    // Distinct positions only (pawns, fences, fences in hand and turn), counted in game order.
    const seen = new Set(), keyOf = p => JSON.stringify([p.position.bottom, p.position.top, p.position.fences, p.position.left, p.position.turn & 1]);
    for (let k = 0; byGame.has(k) && positions.length < count; k++) {
        for (const p of byGame.get(k)) if (!seen.has(keyOf(p))) { seen.add(keyOf(p)); positions.push(p); }
    }
    positions.length = Math.min(positions.length, count);
    const out = {made: new Date().toISOString().slice(0, 10), seed, games: g, searches: SEARCHES,
        rule: `Expert vs Expert self-play on 9x9 (10 fences each); kept when both sides hold ${MIN_FENCES}+ fences and ` +
            `the mover's win estimate is >= ${SURE} or <= ${(1 - SURE).toFixed(2)}; at most ${PER_GAME} per game`,
        positions};
    fs.mkdirSync(path.dirname(path.resolve(args.out)), {recursive: true});
    fs.writeFileSync(args.out, JSON.stringify(out, null, 1) + "\n");
    console.log(`${positions.length} positions from ${done} games -> ${args.out}`);
}

async function run(args) {
    const bench = JSON.parse(fs.readFileSync(args.bench, "utf8"));
    const ms = Number(args.ms), depth = Number(args.depth), threads = Math.min(3, Number(args.threads));
    let jobs = bench.positions.map((p, i) => ({...p, index: i}));
    if (args.only) {
        const keep = new Set(args.only.split(",").map(Number));
        jobs = jobs.filter(j => keep.has(j.index));
    }
    const results = [];
    const t0 = performance.now();
    await pool(jobs, threads, {mode: "run", ms, depth, js: args.js}, r => {
        results.push(r);
        console.log(`${r.index} ${r.id}: ${r.proven ? `proven, winner ${r.winner} (bot ${r.botWinner}), ${r.plies} plies, ` +
            `rules ${r.rules.join("") || "-"}` : "unknown"}, ${(r.ms / 1000).toFixed(1)} s, ${r.nodes} nodes`);
    });
    results.sort((a, b) => a.index - b.index);
    const proven = results.filter(r => r.proven), times = proven.map(r => r.ms).sort((a, b) => a - b);
    const median = times.length ? times[(times.length - 1) >> 1] : null;
    const summary = {positions: results.length, proven: proven.length, medianMs: median, capMs: ms, depth,
        againstBot: proven.filter(r => r.winner !== r.botWinner).length, seconds: Math.round((performance.now() - t0) / 1000)};
    console.log(JSON.stringify(summary));
    if (args.out) {
        fs.mkdirSync(path.dirname(path.resolve(args.out)), {recursive: true});
        fs.writeFileSync(args.out, JSON.stringify({summary, results}, null, 1) + "\n");
    }
}

if (isMainThread && require.main === module) {
    below();
    const {values: args, positionals} = parseArgs({allowPositionals: true, options: {
        seed: {type: "string", default: "20261208"}, count: {type: "string", default: "50"},
        threads: {type: "string", default: "3"}, out: {type: "string"}, bench: {type: "string", default: "harness/data/hard-bench.json"},
        ms: {type: "string", default: "600000"}, depth: {type: "string", default: "7"}, only: {type: "string"},
        js: {type: "string"},
    }});
    const mode = positionals[0];
    if (mode === "make") make({...args, out: args.out ?? "harness/data/hard-bench.json"}).catch(e => { console.error(e); process.exitCode = 1; });
    else if (mode === "run") run(args).catch(e => { console.error(e); process.exitCode = 1; });
    else console.error("usage: node harness/hard-bench.js make|run [options]");
} else if (!isMainThread) {
    below();
    if (workerData.mode === "make") parentPort.postMessage(playGame(workerData.seed));
    else parentPort.on("message", entry => parentPort.postMessage({...proveOne(entry, workerData.ms, workerData.depth, workerData.js), index: entry.index}));
}

module.exports = {stateOf, seeded};
