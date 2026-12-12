"use strict";
/*
* Sparring partner that plays the pocket plan on purpose (his Escape wins, docs/sealing-territory.md problem 18):
* first wall in its own short way out so no fence can lengthen it, then spend fences lengthening the bot's route,
* and walk only when no fence adds a step. It plays a bot from --bot (a repo root or a folder with bot.js and
* engine-any.js) on the maps in results/mistakes/, both seats, and prints the bot's wins with a 95% interval.
*
*   node harness/pocket-spar.js --bot <dir> [--games 20] [--searches 16000] [--maps g1l0,kti6,s75t] [--threads 3]
*
* The plan is a script, not a search: a human who knows the pocket idea, without the bot's tactics. Each fence it
* weighs is tried on a copy of the position with the repo's engine-any.js (regionSize = the squares it could still be
* forced through). At most 3 worker threads, below-normal priority.
*/
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { Worker, isMainThread, parentPort, workerData } = require("node:worker_threads");

try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}

const ROOT = path.resolve(__dirname, "..");
const REPO_JS = path.join(ROOT, "src", "js");

function resolveBotDir(dir) {
    const abs = path.resolve(dir);
    if (fs.existsSync(path.join(abs, "bot.js"))) return abs;
    const sub = path.join(abs, "src", "js");
    if (fs.existsSync(path.join(sub, "bot.js"))) return sub;
    throw new Error("Could not find bot.js in " + abs);
}

// A Bot + engine-any pair from `dir`; other modules come from the repo.
function loadBotPair(dir) {
    const cache = new Map();
    const pick = name => fs.existsSync(path.join(dir, name)) ? path.join(dir, name) : path.join(REPO_JS, name);
    const loadFile = file => {
        if (cache.has(file)) return cache.get(file);
        const mod = { exports: {} };
        const req = spec => spec === "./engine-any.js" ? loadFile(pick("engine-any.js"))
            : spec.startsWith("./") ? require(path.join(REPO_JS, spec)) : require(spec);
        const fn = vm.compileFunction(fs.readFileSync(file, "utf8"), ["exports", "require", "module", "__filename", "__dirname"], { filename: file });
        fn(mod.exports, req, mod, file, path.dirname(file));
        cache.set(file, mod.exports);
        return mod.exports;
    };
    return { Any: loadFile(pick("engine-any.js")), Bot: loadFile(path.join(dir, "bot.js")).Bot };
}

function makeRng(seed) {
    let s = (seed | 0) || 1;
    return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

// The pocket plan for side t in State s (repo engine-any). Returns a move code.
function pocketMove(s, rand) {
    const t = s.toMove, o = t ^ 1, H0 = s.H0;
    const myDist = s.dist(t), opDist = s.dist(o);
    const walk = () => {
        const buf = new Int16Array(8), n = s.pawnMoves(buf), map = s.distanceMap(t);
        let best = -1, bd = Infinity;
        for (let i = 0; i < n; i++) {
            const c = buf[i], d = s.isGoal(t, c) ? -1 : map[c];
            if (d < bd || (d === bd && rand() < 0.5)) { bd = d; best = c; }
        }
        return best;
    };
    if (myDist <= 1 || s.wallsLeft[t] <= 0) return walk();
    // My tube: the route to my goal that takes the fewest fences to wall in (State.tubeCost, walls weigh 3 steps).
    // Sealed means no fence can lengthen it any more.
    const sealed = st => Math.max(0, st.regionSize(t) - 1 - st.dist(t)) === 0;
    const tubeLeft = st => { const tb = st.tubeCost(t, 3); return tb ? tb.fences * 3 + tb.steps : Infinity; };
    const isSealed = sealed(s), myTube = isSealed ? 0 : tubeLeft(s);
    const tmp = s.clone();
    let seal = null, sealScore = Infinity, hit = null, hitGain = 0;
    s.markPaths();
    for (let id = 0; id < s.fences.length; id++) {
        if (s.fences[id] || !s.fenceDistances(id, [0, 0])) continue;
        tmp.copyFrom(s);
        tmp.play(H0 + id);
        const d0 = tmp.dist(t), d1 = tmp.dist(o), noise = 0.01 * rand();
        // Sealing: close a side of my tube (cheapest wall-in left), at little cost to my own route.
        if (!isSealed) {
            const after = sealed(tmp) ? 0 : tubeLeft(tmp);
            const score = after + 2 * (d0 - myDist) - 0.5 * (d1 - opDist) + noise;
            if (after < myTube && score < sealScore) { sealScore = score; seal = id; }
        }
        // Attacking: lengthen the other route without lengthening mine.
        if (d0 === myDist && (isSealed || sealed(tmp) || tubeLeft(tmp) <= myTube)) {
            const gain = d1 - opDist + noise;
            if (gain > hitGain) { hitGain = gain; hit = id; }
        }
    }
    // Hold the other side back while it is not behind, seal my tube when I am ahead, then fence while a fence adds a
    // step, else walk.
    if (hit !== null && hitGain >= 1 && (isSealed || opDist <= myDist)) return H0 + hit;
    if (seal !== null) return H0 + seal;
    if (hit !== null && hitGain >= 1) return H0 + hit;
    return walk();
}

function playOne(pair, Spar, Game, map, job) {
    const game = new Game(true, false, null, map);
    const rows = game.size, cols = game.width ?? rows;
    const botState = pair.Any.State.fromOriginal(game), sparState = Spar.State.fromOriginal(game);
    const bot = new pair.Bot({ maxIters: job.searches, timeMs: Infinity, openingMoves: 0, reuse: 1, variety: 1,
        scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, rand: makeRng(job.botSeed) });
    const rand = makeRng(job.sparSeed);
    let plies = 0;
    while (game.winner === null && plies < 400) {
        const side = game.turn & 1;
        const orig = side === job.botSide
            ? pair.Any.toOriginalMove(bot.chooseMove(botState.clone()), rows, cols)
            : Spar.toOriginalMove(pocketMove(sparState, rand), rows, cols);
        if (!game.doMove(orig, true)) return { illegal: true, side, plies };
        botState.play(pair.Any.fromOriginalMove(orig, rows, cols));
        sparState.play(Spar.fromOriginalMove(orig, rows, cols));
        plies++;
    }
    if (game.winner === null) return { draw: true, plies };
    const w = game.winner.index;
    return { botWon: w === job.botSide, margin: (w === job.botSide ? 1 : -1) * sparState.dist(w ^ 1), plies };
}

if (!isMainThread) {
    const { botDir, jobs } = workerData;
    const { loadReferee } = require(path.join(ROOT, "harness", "map-start.js"));
    const { Game } = loadReferee(REPO_JS);
    const pair = loadBotPair(botDir);
    const Spar = require(path.join(REPO_JS, "engine-any.js"));
    for (const job of jobs) parentPort.postMessage({ ...job, map: undefined, ...playOne(pair, Spar, Game, job.map, job) });
    process.exit(0);
}

// Wilson 95% interval for k wins in n games.
function wilson(k, n) {
    if (!n) return [0, 0];
    const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    return [c - h, c + h];
}

async function main() {
    const args = process.argv.slice(2);
    const arg = (name, fb) => args.includes(name) ? args[args.indexOf(name) + 1] : fb;
    const botDir = resolveBotDir(arg("--bot", REPO_JS));
    const games = Number(arg("--games", 20)), searches = Number(arg("--searches", 16000));
    const threads = Math.max(1, Math.min(3, Number(arg("--threads", 3))));
    const names = arg("--maps", "g1l0,kti6,s75t").split(",").filter(Boolean);
    const maps = names.map(n => JSON.parse(fs.readFileSync(path.join(ROOT, "results", "mistakes", n + ".json"), "utf8")).map.map);
    const jobs = [];
    names.forEach((n, m) => { for (let g = 0; g < games; g++) jobs.push({ m, g, map: maps[m], botSide: g & 1, searches,
        botSeed: 7919 * (m + 1) + 104729 * g + 3, sparSeed: 31337 * (m + 1) + 2711 * g + 5 }); });
    const buckets = Array.from({ length: threads }, () => []);
    jobs.forEach((j, i) => buckets[i % threads].push(j));
    const res = names.map(() => []);
    const verbose = args.includes("--verbose");
    await Promise.all(buckets.filter(b => b.length).map(b => new Promise((ok, bad) => {
        const w = new Worker(__filename, { workerData: { botDir, jobs: b } });
        w.on("message", r => { res[r.m].push(r); if (verbose) console.log(names[r.m], r.g, r.botWon ? "bot" : "spar", r.margin, r.plies + " plies"); });
        w.on("error", bad);
        w.on("exit", c => c === 0 ? ok() : bad(new Error("worker exit " + c)));
    })));
    let K = 0, N = 0;
    names.forEach((n, m) => {
        const rows = res[m], k = rows.filter(r => r.botWon).length, [lo, hi] = wilson(k, rows.length);
        const margin = rows.reduce((a, r) => a + (r.margin || 0), 0) / rows.length;
        const bad = rows.filter(r => r.illegal || r.draw).length;
        K += k; N += rows.length;
        console.log(`${n} bot won ${k}/${rows.length} (${(100 * k / rows.length).toFixed(0)}%, 95% ${(100 * lo).toFixed(0)}-${(100 * hi).toFixed(0)}%) avg margin ${margin >= 0 ? "+" : ""}${margin.toFixed(1)}${bad ? ` illegal/draw ${bad}` : ""}`);
    });
    const [lo, hi] = wilson(K, N);
    console.log(`ALL bot won ${K}/${N} (${(100 * K / N).toFixed(0)}%, 95% ${(100 * lo).toFixed(0)}-${(100 * hi).toFixed(0)}%)`);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { pocketMove };
