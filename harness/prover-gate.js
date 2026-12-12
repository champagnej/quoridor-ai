"use strict";

// The prover's soundness gate (advisor notes, "Proving puzzles past the endgame", main risk).
//   node harness/prover-gate.js [--count 10000] [--threads 3] [--seed 1] [--ms 3000] [--locked] [--depth 7]
//   node harness/prover-gate.js --solved 2000      (one thread: against src/js/solve-map.js on 5x5, 2 fences each)
// Random small positions (5x5 to 7x7, 0-3 fences left each, from an empty board to a nearly full one) are solved by
// plain brute force (harness/advisor/exact.js: every move for both sides, no stop rules) and by src/js/prover.js.
// A disagreement is the prover calling a side the winner when brute force proves the other side wins. Each win the
// prover claims "within N plies" is also checked by round 1's exact depth-bounded search at depth N. Any
// disagreement fails the gate and names the stop rules on the line, so the rule can be turned off.
const os = require("node:os");
const path = require("node:path");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const {Prover} = require(path.join(dir, "prover.js"));
const {Solver, WIN, LOSS} = require("./advisor/exact.js");
const {Proof} = require("./find-puzzles.js");
const {Game} = require("./map-start.js").loadReferee(dir);

function random(seed) {
    let x = seed >>> 0 || 1;
    return () => {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        return (x >>> 0) / 4294967296;
    };
}

const bases = new Map();
function base(rows, cols) {
    const key = rows * 16 + cols;
    if (!bases.has(key)) {
        const mid = Math.floor(cols / 2);
        const map = {size: rows, width: cols, fences: [], barriers: [], bottom: [rows - 1, mid], top: [0, mid],
            goals: {bottom: Array.from({length: cols}, (_, c) => [0, c]), top: Array.from({length: cols}, (_, c) => [rows - 1, c])}};
        bases.set(key, Any.State.fromOriginal(new Game(true, false, {human: 10, bot: 10}, map)));
    }
    return bases.get(key).clone();
}

// One random position. Kinds: 0 a few fences down, 1 more, 2 nearly full (corridors, locked waits), 3 like 0-1 with
// one side out of fences (rule A).
// locked: every position nearly full with up to 6 fences left each, where rule C (the waiting game) applies.
function position(rand, i, locked = false) {
    const kind = locked ? 2 : i % 4, pick = n => Math.floor(rand() * n);
    for (;;) {
        const rows = 5 + pick(3), cols = 5 + pick(3), s = base(rows, cols);
        const target = kind === 0 ? pick(5) : kind === 1 ? 5 + pick(8) : kind === 2 ? 60 : pick(10);
        for (let placed = 0, tries = 0; placed < target && tries < target * 6 + 20; tries++) {
            const move = s.H0 + pick(s.fences.length);
            s.wallsLeft[s.toMove] = 99;
            if (!s.canPlay(move)) continue;
            s.play(move);
            placed++;
        }
        const goal0 = c => s.isGoal(0, c), goal1 = c => s.isGoal(1, c);
        s.pos[0] = pick(s.shape.cells);
        s.pos[1] = pick(s.shape.cells);
        if (s.pos[0] === s.pos[1] || goal0(s.pos[0]) || goal1(s.pos[1])) continue;
        if (s.dist(0) >= 32767 || s.dist(1) >= 32767) continue;
        s.turn = pick(2);
        s.wallsLeft[0] = pick(locked ? 7 : 4);
        s.wallsLeft[1] = pick(locked ? 7 : 4);
        if (kind === 3) s.wallsLeft[pick(2)] = 0;
        s.extra.fill(0);
        s.winner = -1;
        return {state: s, kind};
    }
}

function check(from, to, seed, ms, locked, report, depth = 7) {
    for (let i = from; i < to; i++) {
        const rand = random(Math.imul(seed, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b));
        const {state, kind} = position(rand, i, locked);
        const mover = state.toMove;
        const solver = new Solver(state, 20);
        solver.maxNodes = 4e5;
        let exact;
        try {
            const v = solver.solve(0);
            exact = v === WIN ? mover : v === LOSS ? mover ^ 1 : -1;
        } catch (error) {
            if (!/node limit/.test(error.message)) throw error;
            exact = -2;
        }
        const prover = new Prover(state, {ms});
        const t0 = performance.now();
        const verdict = prover.verdict(depth);
        const proverMs = performance.now() - t0;
        const out = {i, kind, rows: state.shape.rows, cols: state.shape.cols, exact, winner: verdict ? verdict.winner : -1,
            plies: verdict ? verdict.plies : null, rules: verdict ? verdict.rules : [], used: prover.used, proverMs, depth: null};
        // The "within N plies" claim, against an exact two-sided search to that depth.
        if (verdict && Number.isFinite(verdict.plies) && verdict.plies <= 11 && verdict.plies > 0) {
            try {
                const proof = new Proof(state.clone(), performance.now() + 2000);
                const r = proof.solve(proof.stack[0], verdict.plies, 0, 0n);
                const winner = !r ? -1 : r.value > 0 ? mover : mover ^ 1;
                out.depth = winner === verdict.winner ? "ok" : "bad";
            } catch (error) {
                if (typeof error !== "symbol") throw error;
                out.depth = "timeout";
            }
        }
        if ((out.winner >= 0 && exact >= 0 && out.winner !== exact) || out.depth === "bad") {
            out.position = {rows: state.shape.rows, cols: state.shape.cols, pos: [...state.pos], walls: [...state.wallsLeft],
                turn: state.turn, fences: [...state.fences].map((f, id) => f === 2 ? id : -1).filter(id => id >= 0)};
        }
        report(out);
    }
}

// The second ground truth: src/js/solve-map.js solves a whole small map, every position with its exact result and
// length. Random positions from random play on 5x5 with 2 fences each: the prover's winner must match, its "within N
// plies" must be at least the exact length, and a puzzle it calls unique must have exactly one winning move.
function solvedCheck(count, seed, ms) {
    const {MapSolution} = require(path.join(dir, "solve-map.js"));
    const QMaps = require(path.join(dir, "maps.js"));
    const map = QMaps.clean({size: 5, width: 5, bottom: [4, 2], top: [0, 2], walls: {bottom: 2, top: 2}});
    const root = Any.State.fromOriginal(new Game(true, false, {human: 2, bot: 2}, map));
    const sol = new MapSolution(root).solve();
    const rand = random(seed);
    const stats = {positions: 0, proven: 0, agree: 0, disagree: 0, longer: 0, shorter: 0, unique: 0, uniqueOk: 0, uniqueBad: 0};
    for (let g = 0; stats.positions < count && g < count * 20; g++) {
        const s = root.clone();
        for (let i = Math.floor(rand() * 18); i > 0 && s.winner === -1; i--) {
            const moves = sol.moveValues(s);
            s.play(moves[Math.floor(rand() * moves.length)].move);
        }
        if (s.winner !== -1) continue;
        const truth = sol.probe(s);
        if (!truth || truth.result === "draw") continue;
        stats.positions++;
        const winner = truth.result === "win" ? s.toMove : s.toMove ^ 1;
        const v = new Prover(s, {ms}).verdict(7);
        if (v) {
            stats.proven++;
            if (v.winner !== winner) { stats.disagree++; console.log("BAD solved", g, JSON.stringify(v)); }
            else {
                stats.agree++;
                if (v.plies < truth.plies) { stats.shorter++; console.log("BAD plies", g, v.plies, truth.plies); }
                else if (v.plies > truth.plies) stats.longer++;
            }
        }
        if (winner === s.toMove) {
            const u = new Prover(s, {ms}).unique(7);
            if (u) {
                stats.unique++;
                const wins = sol.moveValues(s).filter(m => m.result === "win").map(m => m.move);
                if (wins.length === 1 && wins[0] === u.move) stats.uniqueOk++;
                else { stats.uniqueBad++; console.log("BAD unique", g, wins, u.move); }
            }
        }
    }
    console.log(JSON.stringify(stats));
    if (stats.disagree || stats.shorter || stats.uniqueBad) process.exitCode = 1;
}

async function main() {
    const {values: args} = parseArgs({options: {
        count: {type: "string", default: "10000"}, threads: {type: "string", default: "3"},
        seed: {type: "string", default: "1"}, ms: {type: "string", default: "3000"}, locked: {type: "boolean", default: false},
        solved: {type: "string"}, depth: {type: "string", default: "7"}
    }});
    if (args.solved) {
        os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
        solvedCheck(Number(args.solved), Number(args.seed), Math.min(Number(args.ms), 1000));
        return;
    }
    const count = Number(args.count), threads = Math.min(3, Math.max(1, Number(args.threads)));
    const seed = Number(args.seed), ms = Number(args.ms);
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const start = performance.now();
    const stats = {positions: 0, exactSolved: 0, exactLimit: 0, exactCycle: 0, proven: 0, checked: 0, agree: 0,
        disagree: 0, unverifiable: 0, depthOk: 0, depthBad: 0, depthTimeout: 0, byRule: {A: 0, B: 0, C: 0, D: 0},
        provenByKind: [0, 0, 0, 0], byKind: [0, 0, 0, 0], provenMs: 0};
    const bad = [];
    const report = r => {
        if (r.position) console.log("BAD", JSON.stringify(r));
        stats.positions++;
        stats.byKind[r.kind]++;
        if (r.exact >= 0) stats.exactSolved++;
        else if (r.exact === -2) stats.exactLimit++;
        else stats.exactCycle++;
        if (r.winner >= 0) {
            stats.proven++;
            stats.provenByKind[r.kind]++;
            for (const rule of r.rules) stats.byRule[rule]++;
            if (r.exact >= 0) {
                stats.checked++;
                if (r.exact === r.winner) stats.agree++;
                else { stats.disagree++; bad.push(r); }
            } else stats.unverifiable++;
        }
        if (r.depth === "ok") stats.depthOk++;
        else if (r.depth === "bad") { stats.depthBad++; bad.push(r); }
        else if (r.depth === "timeout") stats.depthTimeout++;
        if (stats.positions % 500 === 0) {
            console.log(`${stats.positions}/${count}: proven ${stats.proven}, checked ${stats.checked}, disagree ${stats.disagree}, ` +
                `depth bad ${stats.depthBad}, ${((performance.now() - start) / 1000).toFixed(0)} s`);
        }
    };
    const per = Math.ceil(count / threads);
    await Promise.all(Array.from({length: threads}, (_, t) => new Promise((resolve, reject) => {
        const worker = new Worker(__filename, {workerData: {from: t * per, to: Math.min(count, (t + 1) * per), seed, ms, locked: args.locked, depth: Number(args.depth)}});
        worker.on("message", report);
        worker.on("error", reject);
        worker.on("exit", code => code ? reject(new Error("worker exit " + code)) : resolve());
    })));
    stats.seconds = Math.round((performance.now() - start) / 1000);
    console.log(JSON.stringify(stats, null, 1));
    if (stats.disagree || stats.depthBad) {
        console.error("Gate failed: turn off the rules named above.");
        process.exitCode = 1;
    } else console.log("Gate passed: zero disagreements.");
}

if (isMainThread && require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
else if (!isMainThread) check(workerData.from, workerData.to, workerData.seed, workerData.ms, workerData.locked, r => parentPort.postMessage(r), workerData.depth);

module.exports = {position, random};
