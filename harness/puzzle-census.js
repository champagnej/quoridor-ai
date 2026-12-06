"use strict";

// The census from the advisor notes ("Proving puzzles past the endgame", first experiment).
//   node harness/puzzle-census.js [--games DIR] [--count 300] [--ms 5000] [--threads 3] [--out docs/puzzle-census.md]
// Samples positions from saved games, spread over fences left (both sides together) and board size, and asks two
// provers who wins each one under the same time cap:
//   before: round 1's exact depth-bounded search (harness/find-puzzles.js Proof, both sides try every move, depth 1-13)
//   after:  src/js/prover.js (one-sided search, stop rules A, B and C, win in 1-7 plies of search)
// The saved games are only read.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const Analysis = require(path.join(dir, "analysis.js"));
const {Prover} = require(path.join(dir, "prover.js"));
const {Proof} = require("./find-puzzles.js");
const {Game} = require("./map-start.js").loadReferee(dir);

const BUCKETS = [[0, 2], [3, 4], [5, 8], [9, 14], [15, Infinity]];
const bucketOf = left => BUCKETS.findIndex(([lo, hi]) => left >= lo && left <= hi);
const sizeOf = s => s.shape.rows === 9 && s.shape.cols === 9 ? "9x9" : s.shape.cells < 81 ? "smaller" : "larger";

function before(state, ms) {
    const deadline = performance.now() + ms, proof = new Proof(state.clone(), deadline);
    try {
        for (let depth = 1; depth <= 13; depth++) {
            const r = proof.solve(proof.stack[0], depth, 0, 0n);
            if (r) return r.value > 0 ? state.toMove : state.toMove ^ 1;
        }
    } catch (error) {
        if (typeof error !== "symbol") throw error;
    }
    return -1;
}

function after(state, ms) {
    const prover = new Prover(state, {ms});
    const v = prover.verdict(7);
    let unique = null;
    // A one-move position: the mover wins, and every other move is proven to lose.
    if (v && v.winner === state.toMove) unique = !!new Prover(state, {ms}).unique(7);
    return {winner: v ? v.winner : -1, plies: v ? v.plies : null, rules: v ? v.rules : [], unique, nodes: prover.nodes};
}

function sample(gamesDir, count) {
    const files = fs.readdirSync(gamesDir).filter(f => f.endsWith(".json")).sort();
    const pools = BUCKETS.map(() => new Map());
    for (const file of files) {
        let record;
        try { record = JSON.parse(fs.readFileSync(path.join(gamesDir, file), "utf8")); } catch { continue; }
        if (!record.id || /HeadlessChrome/.test(record.ua ?? "") || !record.moves?.length) continue;
        if (record.type && !["bot", "local-two"].includes(record.type)) continue;
        let positions;
        try { positions = Analysis.replay(record, Game); } catch { continue; }
        positions.forEach((game, ply) => {
            if (game.winner !== null || game.board.pawns.length !== 2) return;
            const s = Any.State.fromOriginal(game);
            if (s.extra[0] || s.extra[1]) return;
            const b = bucketOf(s.wallsLeft[0] + s.wallsLeft[1]), size = sizeOf(s);
            if (!pools[b].has(size)) pools[b].set(size, []);
            pools[b].get(size).push({game: record.id, file, ply, size, bucket: b});
        });
    }
    // Even shares per bucket, round-robin over sizes inside it, games spread by a fixed shuffle.
    let seed = 12345;
    const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const chosen = [];
    for (const pool of pools) {
        const lists = [...pool.values()].map(list => {
            for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
            return list;
        });
        const want = Math.round(count / BUCKETS.length);
        for (let k = 0, taken = 0; taken < want && lists.some(l => l.length > k); k++) {
            for (const list of lists) if (list[k] && taken < want) { chosen.push(list[k]); taken++; }
        }
    }
    return chosen;
}

function work(items, gamesDir, ms, report) {
    const cache = new Map();
    for (const item of items) {
        if (!cache.has(item.game)) {
            cache.clear();
            cache.set(item.game, Analysis.replay(JSON.parse(fs.readFileSync(path.join(gamesDir, item.file), "utf8")), Game));
        }
        const state = Any.State.fromOriginal(cache.get(item.game)[item.ply]);
        const t0 = performance.now();
        const old = before(state, ms), t1 = performance.now();
        const now = after(state, ms), t2 = performance.now();
        report({...item, before: old, beforeMs: t1 - t0, after: now.winner, afterMs: t2 - t1, plies: now.plies,
            rules: now.rules, unique: now.unique, left: state.wallsLeft[0] + state.wallsLeft[1]});
    }
}

async function main() {
    const {values: args} = parseArgs({options: {
        games: {type: "string", default: path.resolve(__dirname, "../../quoridor-walk/games/remote")},
        count: {type: "string", default: "300"}, ms: {type: "string", default: "5000"},
        threads: {type: "string", default: "3"}, out: {type: "string", default: path.resolve(__dirname, "../docs/puzzle-census.md")}
    }});
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const ms = Number(args.ms), threads = Math.min(3, Math.max(1, Number(args.threads)));
    const items = sample(args.games, Number(args.count));
    // Keep each game's positions on one thread so it is replayed once.
    items.sort((a, b) => a.game < b.game ? -1 : a.game > b.game ? 1 : a.ply - b.ply);
    console.log(`Sampled ${items.length} positions.`);
    const results = [];
    const parts = Array.from({length: threads}, () => []);
    const games = [...new Set(items.map(i => i.game))];
    games.forEach((g, k) => parts[k % threads].push(...items.filter(i => i.game === g)));
    await Promise.all(parts.map(part => new Promise((resolve, reject) => {
        const worker = new Worker(__filename, {workerData: {items: part, games: args.games, ms}});
        worker.on("message", r => { results.push(r); if (results.length % 25 === 0) console.log(`${results.length}/${items.length}`); });
        worker.on("error", reject);
        worker.on("exit", code => code ? reject(new Error("worker exit " + code)) : resolve());
    })));
    const pct = (n, d) => d ? Math.round(100 * n / d) + "%" : "-";
    const rows = [];
    const line = (label, list) => {
        const b = list.filter(r => r.before >= 0).length, a = list.filter(r => r.after >= 0).length;
        const u = list.filter(r => r.unique).length;
        const ms = list.filter(r => r.after >= 0).reduce((t, r) => t + r.afterMs, 0) / Math.max(1, a);
        rows.push(`| ${label} | ${list.length} | ${b} (${pct(b, list.length)}) | ${a} (${pct(a, list.length)}) | ${u} | ${(ms / 1000).toFixed(2)} |`);
    };
    for (let k = 0; k < BUCKETS.length; k++) {
        const [lo, hi] = BUCKETS[k];
        const name = hi === Infinity ? `${lo}+` : `${lo}-${hi}`;
        for (const size of ["smaller", "9x9", "larger"]) {
            const list = results.filter(r => r.bucket === k && r.size === size);
            if (list.length) line(`${name} fences, ${size}`, list);
        }
        line(`**${name} fences, all**`, results.filter(r => r.bucket === k));
    }
    line("**All**", results);
    const disagree = results.filter(r => r.before >= 0 && r.after >= 0 && r.before !== r.after).length;
    const ruleCount = rule => results.filter(r => r.rules.includes(rule)).length;
    const text = `# Puzzle census (${new Date().toISOString().slice(0, 10)})

${results.length} positions from Jason's saved games (\`quoridor-walk/games/remote\`, two-player only), spread evenly
over fences left (both sides together) and, inside each bucket, over board size ("smaller" is under 81 squares,
"larger" over). Each position got ${ms / 1000} s per prover on one thread. Made by \`node harness/puzzle-census.js\`.

- **Before**: round 1's exact search (both sides try every move, depth 1 to 13 plies).
- **After**: \`src/js/prover.js\` (the winner tries its best 3, then 8, then all moves; the loser tries all; stop
  rules A, B and C end lines early; 1 to 7 plies of search).
- **One move**: the side to move wins, and every other legal move is proven to lose (a puzzle candidate).

| Bucket | Positions | Proven before | Proven after | One move | s per proof after |
|---|---|---|---|---|---|
${rows.join("\n")}

Before and after disagreed on ${disagree} positions where both found a proof (must be 0).
Proofs that used each stop rule on the main line: A (out of fences) ${ruleCount("A")}, B (immune route) ${ruleCount("B")},
C (waiting game) ${ruleCount("C")}.
`;
    fs.writeFileSync(args.out, text);
    console.log(text);
}

if (isMainThread && require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
else if (!isMainThread) work(workerData.items, workerData.games, workerData.ms, r => parentPort.postMessage(r));
