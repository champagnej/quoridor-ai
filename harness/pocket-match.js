"use strict";
/*
* Match the current any-size bot (src/js/bot.js + src/js/engine-any.js) against a baseline copy on the
* three Escape-style unlimited-fence maps in results/mistakes/ (plus optional extra maps, e.g. 11x11).
*
*   node harness/pocket-match.js --base <dir> [--games 40] [--searches 16000] [--time 0]
*       [--threads 3] [--extra harness/map-set/any/11-standard.json] [--maps g1l0,kti6,s75t]
*       [--speed]
*
* --base may be a repo root (containing src/js/bot.js) or a directory directly holding bot.js and engine-any.js.
* Uses at most 3 worker threads at below-normal priority.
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

// Load a Bot + EngineAny pair from `dir`, sharing engine.js / endgame.js / waiting.js from the repo.
function loadBotPair(dir) {
    const cache = new Map();
    const customRequire = spec => {
        if (spec === "./engine-any.js") {
            const p = path.join(dir, "engine-any.js");
            return loadFile(fs.existsSync(p) ? p : path.join(REPO_JS, "engine-any.js"));
        }
        if (spec.startsWith("./")) {
            return require(path.join(REPO_JS, spec));
        }
        return require(spec);
    };
    const loadFile = file => {
        if (cache.has(file)) return cache.get(file);
        const mod = { exports: {} };
        const fn = vm.compileFunction(fs.readFileSync(file, "utf8"), ["exports", "require", "module", "__filename", "__dirname"], { filename: file });
        fn(mod.exports, customRequire, mod, file, path.dirname(file));
        cache.set(file, mod.exports);
        return mod.exports;
    };
    const Any = loadFile(fs.existsSync(path.join(dir, "engine-any.js")) ? path.join(dir, "engine-any.js") : path.join(REPO_JS, "engine-any.js"));
    const { Bot } = loadFile(path.join(dir, "bot.js"));
    return { Bot, Any };
}

function makeRng(seed) {
    let s = (seed | 0) || 1;
    return () => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return (s >>> 0) / 4294967296;
    };
}

function loadMapSpec(spec) {
    const abs = path.isAbsolute(spec) ? spec : path.join(ROOT, spec);
    const data = JSON.parse(fs.readFileSync(abs, "utf8"));
    if (data.map && data.map.map) {
        const Maps = require(path.join(REPO_JS, "maps.js"));
        const m = data.map.side === 2 ? Maps.rotate(data.map.map) : data.map.map;
        return { label: path.basename(abs, ".json") + " (" + m.name + ")", map: m };
    }
    return { label: path.basename(abs, ".json") + " (" + (data.name || "map") + ")", map: data };
}

function playOneGame(newPair, oldPair, Game, map, opts) {
    const { newSide, seed0, seed1, searches, timeMs, maxPlies = 300, newExtra = {}, oldExtra = {} } = opts;
    const game = new Game(true, false, null, map);
    const rows = game.size, cols = game.width ?? rows;
    const states = [newPair.Any.State.fromOriginal(game), oldPair.Any.State.fromOriginal(game)];
    const mkOpts = (seed, extra) => ({
        maxIters: timeMs > 0 ? Infinity : searches,
        timeMs: timeMs > 0 ? timeMs : Infinity,
        openingMoves: 0,
        reuse: 1,
        variety: 1,
        scoreWeight: 0.2,
        scoreScale: 4,
        waitingPlay: 1,
        rand: makeRng(seed),
        ...extra,
    });
    const bots = newSide === 0
        ? [new newPair.Bot(mkOpts(seed0, newExtra)), new oldPair.Bot(mkOpts(seed1, oldExtra))]
        : [new oldPair.Bot(mkOpts(seed0, oldExtra)), new newPair.Bot(mkOpts(seed1, newExtra))];
    const anys = newSide === 0 ? [newPair.Any, oldPair.Any] : [oldPair.Any, newPair.Any];

    let plies = 0;
    let illegal = false;
    while (game.winner === null && plies < maxPlies) {
        const side = game.turn & 1;
        const st = states[side === newSide ? 0 : 1];
        const moveCode = bots[side].chooseMove(st.clone());
        const orig = anys[side].toOriginalMove(moveCode, rows, cols);
        if (!game.doMove(orig, true)) { illegal = true; break; }
        states[0].play(newPair.Any.fromOriginalMove(orig, rows, cols));
        states[1].play(oldPair.Any.fromOriginalMove(orig, rows, cols));
        plies++;
    }
    if (illegal || game.winner === null) {
        return { winner: -1, newWon: false, draw: !illegal, illegal, margin: 0, plies, newSide };
    }
    const winner = game.winner.index;
    const loser = winner ^ 1;
    const loserSteps = states[0].dist(loser);
    const newWon = winner === newSide;
    return {
        winner,
        newWon,
        draw: false,
        illegal: false,
        margin: newWon ? loserSteps : -loserSteps,
        plies,
        newSide,
    };
}

if (!isMainThread) {
    const { newDir, oldDir, jobs } = workerData;
    const { loadReferee } = require(path.join(ROOT, "harness", "map-start.js"));
    const { Game } = loadReferee(REPO_JS);
    const newPair = loadBotPair(newDir);
    const oldPair = loadBotPair(oldDir);
    for (const job of jobs) {
        const res = playOneGame(newPair, oldPair, Game, job.map, job);
        parentPort.postMessage({ mapIdx: job.mapIdx, gameIdx: job.gameIdx, ...res });
    }
    process.exit(0);
}

function measureSpeedInterleaved(oldDir, newDir, map, runs = 6, searches = 16000, oldExtra = {}, newExtra = {}) {
    const { execFileSync } = require("node:child_process");
    const runOnce = (dir, extra, seed) => {
        const out = execFileSync(process.execPath, [
            __filename, "--speed-one", dir, String(searches), String(seed), JSON.stringify(extra), map,
        ], { encoding: "utf8" });
        return Number(out.trim());
    };
    const oldRates = [], newRates = [];
    for (let k = 1; k <= runs; k++) {
        const seed = k * 97 + 1;
        if (k & 1) {
            const o = runOnce(oldDir, oldExtra, seed);
            const n = runOnce(newDir, newExtra, seed);
            oldRates.push(o); newRates.push(n);
        } else {
            const n = runOnce(newDir, newExtra, seed);
            const o = runOnce(oldDir, oldExtra, seed);
            oldRates.push(o); newRates.push(n);
        }
    }
    const mean = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
    return { oldRate: mean(oldRates), newRate: mean(newRates), oldRates, newRates };
}

async function main() {
    const args = process.argv.slice(2);
    if (args[0] === "--speed-one") {
        const dir = resolveBotDir(args[1]);
        const searches = Number(args[2]);
        const seed = Number(args[3]);
        const extra = JSON.parse(args[4] || "{}");
        const { loadReferee } = require(path.join(ROOT, "harness", "map-start.js"));
        const { Game } = loadReferee(REPO_JS);
        const pair = dir === REPO_JS
            ? { Bot: require(path.join(REPO_JS, "bot.js")).Bot, Any: require(path.join(REPO_JS, "engine-any.js")) }
            : loadBotPair(dir);
        const kti6 = loadMapSpec(args[5] || path.join("results", "mistakes", "kti6.json")).map;
        const s0 = pair.Any.State.fromOriginal(new Game(true, false, null, kti6));
        // Warm up JIT once, then time the measured search.
        const warm = new pair.Bot({ maxIters: 4000, timeMs: Infinity, openingMoves: 0, reuse: 0, variety: 1, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, rand: makeRng(seed + 1), ...extra });
        warm.chooseMove(s0.clone());
        const bot = new pair.Bot({ maxIters: searches, timeMs: Infinity, openingMoves: 0, reuse: 0, variety: 1, scoreWeight: 0.2, scoreScale: 4, waitingPlay: 1, rand: makeRng(seed), ...extra });
        bot.chooseMove(s0.clone());
        console.log(Math.round(1000 * bot.lastStats.iters / bot.lastStats.ms));
        return;
    }
    const arg = (name, fb) => args.includes(name) ? args[args.indexOf(name) + 1] : fb;
    const has = name => args.includes(name);

    const baseArg = arg("--base", null);
    if (!baseArg) {
        console.error("Usage: node harness/pocket-match.js --base <dir> [--games 40] [--searches 16000] [--time 0] [--threads 3] [--extra <map.json>] [--speed]");
        process.exit(2);
    }
    const oldDir = resolveBotDir(baseArg);
    const newDir = resolveBotDir(arg("--new", REPO_JS));
    const oldExtra = JSON.parse(arg("--old-opts", "{}"));
    const newExtra = JSON.parse(arg("--new-opts", "{}"));
    const gamesPerMap = Number(arg("--games", 40));
    const searches = Number(arg("--searches", 16000));
    const timeMs = Number(arg("--time", 0));
    const threads = Math.max(1, Math.min(3, Number(arg("--threads", 3))));
    const seedBase = Number(arg("--seed-base", 0));  // fresh seeds for a rerun (0 = the original seeds)

    const mapFiles = has("--maps")
        ? arg("--maps", "").split(",").filter(Boolean).map(s => fs.existsSync(s) ? s : path.join("results", "mistakes", s.endsWith(".json") ? s : s + ".json"))
        : [
            path.join("results", "mistakes", "g1l0.json"),
            path.join("results", "mistakes", "kti6.json"),
            path.join("results", "mistakes", "s75t.json"),
        ];
    const extraFiles = [];
    for (let i = 0; i < args.length; i++) {
        if (args[i] === "--extra" && args[i + 1]) extraFiles.push(args[i + 1]);
    }
    const specs = [...mapFiles, ...extraFiles].map(loadMapSpec);

    if (has("--speed")) {
        const speedMap = arg("--speed-map", path.join("results", "mistakes", "kti6.json"));
        const { oldRate, newRate } = measureSpeedInterleaved(oldDir, newDir, speedMap, 6, searches, oldExtra, newExtra);
        const delta = ((newRate - oldRate) / oldRate * 100).toFixed(1);
        console.log(`${path.basename(speedMap)} start speed: baseline ${oldRate} iters/s, new ${newRate} iters/s (${delta >= 0 ? "+" : ""}${delta}%)`);
        if (gamesPerMap === 0) return;
    }

    const jobs = [];
    for (let m = 0; m < specs.length; m++) {
        for (let g = 0; g < gamesPerMap; g++) {
            const pairIdx = g >> 1;
            const newSide = g & 1;
            jobs.push({
                mapIdx: m,
                gameIdx: g,
                map: specs[m].map,
                newSide,
                seed0: (m + 1) * 100003 + pairIdx * 1009 + 17 + newSide * 7 + seedBase * 7919,
                seed1: (m + 1) * 200003 + pairIdx * 1013 + 31 + newSide * 11 + seedBase * 6151,
                searches,
                timeMs,
                newExtra,
                oldExtra,
            });
        }
    }

    const buckets = Array.from({ length: threads }, () => []);
    for (let i = 0; i < jobs.length; i++) buckets[i % threads].push(jobs[i]);

    const t0 = Date.now();
    const results = specs.map(() => []);
    let done = 0;

    await Promise.all(buckets.filter(b => b.length).map(bucket => new Promise((resolve, reject) => {
        const w = new Worker(__filename, { workerData: { newDir, oldDir, jobs: bucket } });
        w.on("message", msg => {
            results[msg.mapIdx].push(msg);
            done++;
            if (done % 10 === 0 || done === jobs.length) {
                const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
                process.stdout.write(`\rProgress: ${done}/${jobs.length} games (${elapsed}s)   `);
            }
        });
        w.on("error", reject);
        w.on("exit", code => code === 0 ? resolve() : reject(new Error("Worker exited " + code)));
    })));
    process.stdout.write("\n");
    // --out <file>: every game, for pair-level tests such as the SPRT in scoreboard.js.
    if (has("--out")) fs.writeFileSync(arg("--out"), JSON.stringify(results.map((games, m) =>
        ({map: specs[m].label, games: games.sort((a, b) => a.gameIdx - b.gameIdx)}))) + "\n");

    const summarize = rows => {
        const n = rows.length;
        const wins = rows.filter(r => r.newWon).length;
        const draws = rows.filter(r => r.draw).length;
        const illegal = rows.filter(r => r.illegal).length;
        const losses = n - wins - draws - illegal;
        const avgMargin = n ? rows.reduce((a, r) => a + r.margin, 0) / n : 0;
        const avgPlies = n ? rows.reduce((a, r) => a + r.plies, 0) / n : 0;
        const first = rows.filter(r => r.newSide === 0);
        const second = rows.filter(r => r.newSide === 1);
        const w1 = first.filter(r => r.newWon).length;
        const w2 = second.filter(r => r.newWon).length;
        return { n, wins, losses, draws, illegal, pct: n ? (100 * wins / n) : 0, avgMargin, avgPlies, w1, n1: first.length, w2, n2: second.length };
    };

    const primaryRows = [];
    for (let m = 0; m < specs.length; m++) {
        const s = summarize(results[m]);
        const isExtra = m >= mapFiles.length;
        if (!isExtra) primaryRows.push(...results[m]);
        const tag = isExtra ? "[extra] " : "";
        console.log(
            `${tag}${specs[m].label.padEnd(32)} ${String(s.wins).padStart(2)}/${s.n} (${s.pct.toFixed(1).padStart(5)}%) ` +
            `[1st ${s.w1}/${s.n1}, 2nd ${s.w2}/${s.n2}] avgMargin=${s.avgMargin >= 0 ? "+" : ""}${s.avgMargin.toFixed(2)} ` +
            `avgPlies=${s.avgPlies.toFixed(1)} draws=${s.draws} illegal=${s.illegal}`
        );
    }
    if (primaryRows.length) {
        const all = summarize(primaryRows);
        // SPRT over color-swapped pairs, the same test as harness/scoreboard.js (pair score 0.50 vs 0.53, bounds +-2.94).
        const {sprtLlr} = require(path.join(ROOT, "harness", "scoreboard.js"));
        const counts = [0, 0, 0, 0, 0];
        for (let m = 0; m < mapFiles.length; m++) {
            const byIdx = new Map(results[m].map(r => [r.gameIdx, r]));
            for (let g = 0; g + 1 < gamesPerMap; g += 2) {
                const a = byIdx.get(g), b = byIdx.get(g + 1);
                if (!a || !b) continue;
                const pts = r => r.newWon ? 2 : r.draw ? 1 : 0;
                counts[pts(a) + pts(b)]++;
            }
        }
        const z = 1.96, n = all.n, ph = all.wins / n, d = 1 + z * z / n, c = (ph + z * z / (2 * n)) / d;
        const h = z * Math.sqrt(ph * (1 - ph) / n + z * z / (4 * n * n)) / d;
        console.log(`95% interval ${(100 * (c - h)).toFixed(1)}-${(100 * (c + h)).toFixed(1)}% | pairs ${counts.join("/")} | SPRT LLR ${sprtLlr(counts).toFixed(2)} (pass >= 2.94, fail <= -2.94)`);
        console.log(
            `OVERALL (primary maps)           ${String(all.wins).padStart(2)}/${all.n} (${all.pct.toFixed(1).padStart(5)}%) ` +
            `[1st ${all.w1}/${all.n1}, 2nd ${all.w2}/${all.n2}] avgMargin=${all.avgMargin >= 0 ? "+" : ""}${all.avgMargin.toFixed(2)} ` +
            `draws=${all.draws} illegal=${all.illegal}`
        );
    }
}

main().catch(err => { console.error(err); process.exit(1); });
