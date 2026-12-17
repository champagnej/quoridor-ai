"use strict";
/*
* Ladder check: does each level beat the one below it? Seeded paired openings, neighbor levels only.
*
*   node harness/ladder-check.js [--pairs 2500:7500,7500:20000,20000:60000,60000:expert] [--openings 60]
*       [--scale 1] [--threads 3] [--seed 5000] [--out log/ladder-check.jsonl]
*
* Each opening (6 seeded plies, harness/match-opening.js) is played twice with the seats swapped, so a pair of games
* shares one opening. Openings that repeat an earlier one are skipped. The score is the HIGHER level's. The 95%
* interval is a bootstrap that resamples whole opening pairs, so the two games of a pair stay together.
* It plays the levels in src/js/worker.js through harness/scoreboard.js (same referee, same worker loader), on the
* standard board. --scale divides every time limit (1 = laptop speed; the level caps in searches decide Novice to Good).
* A stopped run resumes from --out. Runs at below-normal priority; threads are capped at 3.
* Verdict per pair: IN ORDER (interval above 50%), OUT OF ORDER (interval below 50%), UNCLEAR (interval spans 50%).
*/
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {Worker} = require("node:worker_threads");
const {loadWorkerBot} = require("./bots.js");
const {opening} = require("./match-opening.js");
const {loadReferee} = require("./map-start.js");
const {FILES} = require("./bot-versions.js");
const Fast = require("../src/js/engine.js");

const JS = path.join(__dirname, "..", "src", "js");
const NAMES = {2500: "Novice", 7500: "Average", 10000: "Steady", 12000: "Solid", 15000: "Sharp", 20000: "Good", 60000: "Strong", expert: "Expert"};
// --fences 100 plays with unlimited fences for both sides (how one laptop player played every game, 12/15-12/16).
let START = {humanFirst: true, fences: null, headStart: 0, side: 1};

function parseArgs(argv) {
    const a = {pairs: "2500:7500,7500:20000,20000:60000,60000:expert", openings: 60, scale: 1, threads: 3, seed: 5000, fences: 10, out: "log/ladder-check.jsonl"};
    for (let i = 0; i < argv.length; i += 2) {
        const k = argv[i].replace(/^--/, "");
        if (!(k in a) || argv[i + 1] === undefined) throw new Error("Unknown or incomplete option: " + argv[i]);
        a[k] = argv[i + 1];
    }
    for (const k of ["openings", "scale", "threads", "seed", "fences"]) a[k] = Number(a[k]);
    a.threads = Math.max(1, Math.min(3, a.threads));
    a.pairs = a.pairs.split(",").map(p => p.split(":"));
    for (const [lo, hi] of a.pairs) if (!NAMES[lo] || !NAMES[hi]) throw new Error("Unknown level in " + lo + ":" + hi);
    return a;
}

// Seeds whose six-ply opening is new, so every pair of games differs.
function pickOpenings(count, first) {
    const seen = new Set(), seeds = [];
    const base = loadReferee(JS).Game;
    for (let seed = first; seeds.length < count && seed < first + count * 20; seed++) {
        const key = opening(Fast.State.fromOriginal(new base(true)), Fast, seed).moves.join(",");
        if (seen.has(key)) continue;
        seen.add(key);
        seeds.push(seed);
    }
    return seeds;
}

// Bootstrap over opening pairs. Each pair scores 0, 0.5, 1 ... as the mean of its two games for the higher level.
function summarize(pairScores, boot = 10000) {
    const n = pairScores.length, mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length;
    let state = 193;
    const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
    const means = [];
    for (let b = 0; b < boot; b++) {
        let s = 0;
        for (let i = 0; i < n; i++) s += pairScores[Math.floor(rand() * n)];
        means.push(s / n);
    }
    means.sort((x, y) => x - y);
    return {score: mean(pairScores), lo: means[Math.floor(boot * 0.025)], hi: means[Math.floor(boot * 0.975) - 1]};
}

function verdict({lo, hi}) { return lo > 0.5 ? "IN ORDER" : hi < 0.5 ? "OUT OF ORDER" : "UNCLEAR"; }

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.fences !== 10) START = {...START, fences: {human: args.fences, bot: args.fences}};
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* not fatal */ }
    const files = Object.fromEntries(FILES.map(f => [f, fs.readFileSync(path.join(JS, f), "utf8").replaceAll("\r\n", "\n")]));
    const seeds = pickOpenings(args.openings, args.seed);
    fs.mkdirSync(path.dirname(path.resolve(args.out)), {recursive: true});
    const done = new Map();
    if (fs.existsSync(args.out)) for (const line of fs.readFileSync(args.out, "utf8").split("\n").filter(Boolean)) {
        try { const r = JSON.parse(line); if (r.scale === args.scale) done.set(r.id, r); } catch (e) { /* partial last line */ }
    }
    const jobs = [];
    for (const [lo, hi] of args.pairs) for (const seed of seeds) for (const aSeat of [0, 1]) {
        const id = `${lo}:${hi}/${seed}/${aSeat}`;   // A = the higher level
        if (!done.has(id)) jobs.push({id, map: lo + ":" + hi, board: null, start: START, variant: 0, seed, aSeat});
    }
    console.log(`${jobs.length} games to play, ${done.size} done, ${seeds.length} openings per pair, ${args.threads} threads, scale ${args.scale}`);
    // One worker per level pair would load two bots each; scoreboard.js workers hold a fixed pair, so group by pair.
    for (const [lo, hi] of args.pairs) {
        const todo = jobs.filter(j => j.map === lo + ":" + hi);
        if (!todo.length) continue;
        const bots = [hi, lo].map(level => ({files, config: level}));   // bot 0 = A = higher level
        const workers = Array.from({length: Math.min(args.threads, todo.length)}, () => new Worker(path.join(__dirname, "scoreboard.js"), {workerData: {bots, scale: args.scale}}));
        await new Promise((resolve, reject) => {
            let next = 0, active = workers.length;
            const feed = w => { if (next < todo.length) w.postMessage(todo[next++]); else if (--active === 0) resolve(); };
            for (const w of workers) {
                w.on("error", reject);
                w.on("message", row => {
                    const r = {...row, scale: args.scale};
                    fs.appendFileSync(args.out, JSON.stringify(r) + "\n");
                    done.set(r.id, r);
                    if (done.size % 10 === 0) console.log(`${done.size} games done (${lo}:${hi} ${r.id.split("/")[1]} ${r.winner})`);
                    feed(w);
                });
                feed(w);
            }
        });
        await Promise.all(workers.map(w => w.terminate()));
    }
    // Report
    const rows = [], bad = [], unclear = [];
    for (const [lo, hi] of args.pairs) {
        const games = [...done.values()].filter(r => r.map === lo + ":" + hi && seeds.includes(r.seed));
        const bySeed = new Map();
        for (const g of games) {
            const s = g.winner === "A" ? 1 : g.winner === "draw" ? 0.5 : 0;
            bySeed.set(g.seed, [...(bySeed.get(g.seed) || []), s]);
        }
        const pairScores = [...bySeed.values()].filter(v => v.length === 2).map(v => (v[0] + v[1]) / 2);
        if (!pairScores.length) continue;
        const sum = summarize(pairScores), v = verdict(sum);
        const aw = games.filter(g => g.winner === "A").length, draws = games.filter(g => g.winner === "draw").length;
        const name = `${NAMES[hi]} v ${NAMES[lo]}`;
        rows.push(`| ${name} | ${games.length} | ${pairScores.length} | ${aw}-${games.length - aw - draws}${draws ? `-${draws}` : ""} | ${(sum.score * 100).toFixed(1)}% | ${(sum.lo * 100).toFixed(1)}-${(sum.hi * 100).toFixed(1)}% | ${v} |`);
        if (v === "OUT OF ORDER") bad.push(`${NAMES[lo]}/${NAMES[hi]}`);
        if (v === "UNCLEAR") unclear.push(`${NAMES[lo]}/${NAMES[hi]}`);
    }
    console.log("\n| Pair (higher v lower) | Games | Opening pairs | W-L(-D) | Higher level's score | 95% interval | Verdict |\n|---|---|---|---|---|---|---|");
    console.log(rows.join("\n"));
    console.log(`\nVerdict: ${bad.length ? "out of order: " + bad.join(", ") : "no pair is out of order"}${unclear.length ? "; interval spans 50% for " + unclear.join(", ") : ""}.`);
    console.log(bad.length ? `LADDER OUT OF ORDER ${bad.join(" ")}` : unclear.length ? "LADDER OK (unclear: " + unclear.join(" ") + ")" : "LADDER OK");
}

if (require.main === module) main().catch(e => { console.error(e.stack); process.exitCode = 1; });
module.exports = {summarize, verdict, pickOpenings};
