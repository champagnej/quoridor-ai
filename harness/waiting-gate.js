"use strict";

// Soundness gate for the waiting-game solver (src/js/waiting.js, solveState), 2026-12-06.
//   node harness/waiting-gate.js [--count 10000] [--threads 3] [--seed 1] [--nodes 400000]
//   node harness/waiting-gate.js --prover --seed 1 --index 462     (one position of night-puzzles2's prover gate)
//   WAITING_JS=<path> node harness/waiting-gate.js ...              (gate another copy of waiting.js, e.g. an old one)
// Random small positions (5x5 to 7x7, nearly full boards, 0-6 fences left each) are kept only when solveState makes a
// claim. Each claim is checked against plain brute force (harness/advisor/exact.js: every move for both sides, with
// the two 12/6 fixes): the side it calls the winner must win, and every fence it lists as winning must win. --count
// is the number of claims checked against a finished brute force (positions where brute force hits its node limit
// are counted but don't count toward it). Any disagreement fails the gate and prints the position.
const os = require("node:os");
const path = require("node:path");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const W = require(process.env.WAITING_JS ? path.resolve(process.env.WAITING_JS) : path.join(dir, "waiting.js"));
const {Solver, WIN, LOSS} = require("./advisor/exact.js");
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

// One random position, the same generator as night-puzzles2's harness/prover-gate.js (so --prover rebuilds its
// positions). Kinds: 0 a few fences down, 1 more, 2 nearly full, 3 like 0-1 with one side out of fences. locked: every
// position is kind 2 with up to 6 fences left each, where the waiting game applies.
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

// Brute force: the winner (0/1), -1 for a repetition hang, -2 for the node limit.
function exact(state, nodes) {
    const solver = new Solver(state, 20);
    solver.maxNodes = nodes;
    try {
        const v = solver.solve(0);
        return v === WIN ? state.toMove : v === LOSS ? state.toMove ^ 1 : -1;
    } catch (error) {
        if (!/node limit/.test(error.message)) throw error;
        return -2;
    }
}

function describe(s) {
    return {rows: s.shape.rows, cols: s.shape.cols, pos: [...s.pos], walls: [...s.wallsLeft], turn: s.turn,
        fences: [...s.fences].map((f, id) => f === 2 ? id : -1).filter(id => id >= 0)};
}

// Rebuild a position printed by describe().
function rebuild(p) {
    const s = base(p.rows, p.cols);
    s.pos[0] = p.pos[0]; s.pos[1] = p.pos[1];
    for (const id of p.fences) {
        s.wallsLeft[s.toMove] = 99;
        if (!s.canPlay(s.H0 + id)) throw new Error("fence " + id + " not playable");
        s.play(s.H0 + id);
    }
    s.turn = p.turn;
    s.wallsLeft[0] = p.walls[0]; s.wallsLeft[1] = p.walls[1];
    s.extra.fill(0);
    s.winner = -1;
    return s;
}

// One claim against brute force: the verdict, and each listed winning move.
function judge(state, r, nodes) {
    const mover = state.toMove, truth = exact(state, nodes);
    const out = {mover, said: r.moverWins ? mover : mover ^ 1, truth, badMoves: [], movesChecked: 0, movesLimit: 0};
    for (const move of r.wins) {
        const c = state.clone();
        c.play(move);
        const t = c.winner !== -1 ? c.winner : exact(c, nodes);
        if (t === -2) out.movesLimit++;
        else {
            out.movesChecked++;
            if (t !== mover) out.badMoves.push(move);
        }
    }
    out.bad = (truth >= 0 && truth !== out.said) || out.badMoves.length > 0;
    return out;
}

function check(from, to, seed, nodes, report) {
    for (let i = from; i < to; i++) {
        const rand = random(Math.imul(seed, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b));
        const {state} = position(rand, i, true);
        const t0 = performance.now();
        const r = W.solveState(state);
        const ms = performance.now() - t0;
        if (!r) { report({i, claim: false, ms}); continue; }
        const j = judge(state, r, nodes);
        report({i, claim: true, ms, ...j, spots: r.spots, position: j.bad ? describe(state) : undefined});
    }
}

async function main() {
    const {values: args} = parseArgs({options: {
        count: {type: "string", default: "10000"}, threads: {type: "string", default: "3"},
        seed: {type: "string", default: "1"}, nodes: {type: "string", default: "400000"},
        prover: {type: "boolean", default: false}, index: {type: "string"}, batch: {type: "string", default: "2000"}
    }});
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const seed = Number(args.seed), nodes = Number(args.nodes);
    if (args.index !== undefined) {
        const i = Number(args.index), rand = random(Math.imul(seed, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b));
        const {state} = position(rand, i, !args.prover);
        const r = W.solveState(state);
        console.log(JSON.stringify(describe(state)));
        console.log("solveState:", r && JSON.stringify({moverWins: r.moverWins, wins: r.wins, g: r.g, spots: r.spots}));
        console.log("brute force winner:", exact(state, 5e6), "mover:", state.toMove);
        if (r) console.log("judge:", JSON.stringify(judge(state, r, 5e6)));
        return;
    }
    const want = Number(args.count), threads = Math.min(3, Math.max(1, Number(args.threads))), batch = Number(args.batch);
    const start = performance.now();
    const stats = {positions: 0, claims: 0, checked: 0, agree: 0, disagree: 0, limit: 0, hang: 0, movesChecked: 0,
        movesBad: 0, movesLimit: 0, moverWins: 0, moverLoses: 0, bySpots: {}, solveMs: 0};
    let next = 0;
    const run = () => new Promise((resolve, reject) => {
        const from = next;
        next += batch;
        const worker = new Worker(__filename, {workerData: {from, to: from + batch, seed, nodes}});
        worker.on("message", r => {
            stats.positions++;
            stats.solveMs += r.ms;
            if (!r.claim) return;
            stats.claims++;
            stats.bySpots[r.spots] = (stats.bySpots[r.spots] || 0) + 1;
            if (r.said === r.mover) stats.moverWins++; else stats.moverLoses++;
            if (r.truth === -2) stats.limit++;
            else if (r.truth === -1) stats.hang++;
            else {
                stats.checked++;
                if (r.truth === r.said) stats.agree++; else stats.disagree++;
            }
            stats.movesChecked += r.movesChecked;
            stats.movesBad += r.badMoves.length;
            stats.movesLimit += r.movesLimit;
            if (r.bad) console.log("BAD", JSON.stringify(r));
        });
        worker.on("error", reject);
        worker.on("exit", code => code ? reject(new Error("worker exit " + code)) : resolve());
    });
    const lane = async () => {
        while (stats.checked < want) {
            await run();
            console.log(`${stats.positions} positions: ${stats.claims} claims, ${stats.checked} checked, ` +
                `${stats.disagree} disagree, ${stats.movesBad} bad moves, ${((performance.now() - start) / 1000).toFixed(0)} s`);
        }
    };
    await Promise.all(Array.from({length: threads}, lane));
    stats.solveMs = Math.round(stats.solveMs);
    stats.seconds = Math.round((performance.now() - start) / 1000);
    console.log(JSON.stringify(stats, null, 1));
    if (stats.disagree || stats.movesBad) {
        console.error("Gate failed.");
        process.exitCode = 1;
    } else console.log("Gate passed: zero disagreements.");
}

if (isMainThread && require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
else if (!isMainThread) check(workerData.from, workerData.to, workerData.seed, workerData.nodes, r => parentPort.postMessage(r));

module.exports = {position, random, rebuild, describe, exact, judge};
