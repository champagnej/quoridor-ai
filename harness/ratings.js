"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const {LEVEL_IDS, levelSpec, levelName} = require("./rated-bots.js");
const {playGame} = require("./match.js");
const {measure, gameGroups, fit, openingPairs} = require("./ratings-fit.js");
const {printRatings, printCaps} = require("./ratings-report.js");

const levels = Object.keys(LEVEL_IDS);
function ladderPairs(caps = {}) {
    return levels.flatMap((a, i) => levels.slice(i + 1).map((b, j) => ({
        a: levelSpec(a, caps[a]), b: levelSpec(b, caps[b]), adjacent: j === 0,
    })));
}
function openingId(a, b, index, series) {
    return [series, levelName(a), levelName(b), Math.floor(index / 2)].join("/");
}
const pairs = ladderPairs();
const defaultFile = mode => path.join(__dirname, mode === "tune" ? "ratings-caps.jsonl" : "ratings-games.jsonl");
const jobKey = ({a, b, index}) => JSON.stringify([a, b, index]);

// A round adds four games per adjacent pair and two per held-out pair.
function roundJobs(round, caps = {}) {
    const series = Object.keys(caps).length ? "refit" : "baseline";
    return [0, 1, 2, 3].flatMap(seat => ladderPairs(caps).flatMap(({a, b, adjacent}) => {
        const games = adjacent ? 4 : 2;
        const index = round * games + seat;
        return seat < games ? [{a, b, index, openingId: openingId(a, b, index, series)}] : [];
    }));
}

function tuneJobs(candidates, games, opponentCap) {
    const jobs = [];
    for (let index = 0; index < games; index++) {
        for (const [level, cap] of candidates) {
            const a = levelSpec(level, cap);
            const b = levelSpec(levels[levels.indexOf(level) + 1], opponentCap);
            jobs.push({a, b, index, openingId: openingId(a, b, index, "trial")});
        }
    }
    return jobs;
}

function readRows(file) {
    if (!fs.existsSync(file)) return {rows: new Map(), tail: null};
    const bytes = fs.readFileSync(file);
    const lines = bytes.toString("utf8").split("\n");
    const tail = lines.pop();
    const rows = new Map();
    const add = row => {
        if (typeof row.a !== "string" || typeof row.b !== "string" ||
            !Number.isSafeInteger(row.index) || row.index < 0 || row.aFirst !== (row.index % 2 === 0) ||
            typeof row.openingId !== "string" || ![4, 6, 8].includes(row.openingPlies) ||
            !Array.isArray(row.moves) || row.moves.length < row.openingPlies ||
            !["A", "B", "draw"].includes(row.winner) || typeof row.study !== "string") {
            throw new Error("Invalid ratings result in " + file);
        }
        const key = jobKey(row);
        if (rows.has(key)) throw new Error("Duplicate ratings result: " + key);
        rows.set(key, row);
    };
    for (const line of lines) add(JSON.parse(line));
    if (tail) {
        let row;
        try { row = JSON.parse(tail); }
        catch { return {rows, tail: bytes.lastIndexOf(10) + 1}; }
        add(row);
        return {rows, tail: "\n"};
    }
    return {rows, tail: null};
}

function repairTail(file, tail) {
    if (tail === "\n") fs.appendFileSync(file, "\n");
    else if (tail !== null) fs.truncateSync(file, tail);
}

function sameStudy(rows) {
    const studies = new Set([...rows.values()].map(row => row.study));
    if (studies.size > 1) throw new Error("The log mixes bot snapshots.");
    return studies.values().next().value;
}

// Keep source stable for all workers in this invocation and reject changes on resume.
function snapshot() {
    const root = path.join(__dirname, "..");
    const sources = [
        "engine.js", "engine-any.js", "endgame.js", "waiting.js",
        "bot.js", "neteval.js", "net-weights.js", "worker.js",
    ].map(name => [name, fs.readFileSync(path.join(root, "src", "js", name))]);
    const hash = createHash("sha256").update("standard-9x9-10/no-ponder/paired-opening-v1");
    for (const [name, bytes] of sources) hash.update(name).update(bytes);
    for (const name of ["rated-bots.js", "bots.js", "match.js", "opening.js", "load-original.js",
        "../bench/original/game.js", "../bench/original/ai.js"]) {
        hash.update(name).update(fs.readFileSync(path.join(__dirname, name)));
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quoridor-ratings-"));
    const files = sources.map(([name]) => path.join(dir, name));
    const clean = () => {
        for (const file of files) if (fs.existsSync(file)) fs.unlinkSync(file);
        fs.rmdirSync(dir);
    };
    try { sources.forEach(([, bytes], i) => fs.writeFileSync(files[i], bytes)); }
    catch (error) { clean(); throw error; }
    return {dir, study: hash.digest("hex"), clean};
}

async function runBatch(jobs, opts, source, rows) {
    const active = new Set();
    let next = 0;
    let failure;
    const stop = () => {
        opts.stopped = true;
        for (const worker of active) void worker.terminate();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    const stopFile = process.env.QR_RATINGS_STOP_FILE;
    const stopPoll = stopFile && setInterval(() => {
        if (fs.existsSync(stopFile)) stop();
    }, 500);
    if (stopFile && fs.existsSync(stopFile)) stop();
    const work = async () => {
        while (!opts.stopped && next < jobs.length) {
            const job = jobs[next++];
            const row = await new Promise((resolve, reject) => {
                const worker = new Worker(__filename, {
                    env: {...process.env, QBOT_DIR: source.dir}, workerData: job,
                });
                active.add(worker);
                let result;
                worker.once("message", row => { result = row; });
                worker.once("error", reject);
                worker.once("exit", code => {
                    active.delete(worker);
                    if (result) resolve(result);
                    else if (opts.stopped) resolve(null);
                    else reject(new Error(`Game ${jobKey(job)} exited with code ${code}`));
                });
            });
            if (!row) return;
            row.study = source.study;
            fs.appendFileSync(opts.file, JSON.stringify(row) + "\n");
            rows.set(jobKey(row), row);
            if (row.illegal) throw new Error(`Game ${jobKey(row)} forfeited: ${JSON.stringify(row.illegal)}`);
            console.log(`${rows.size} saved | ${row.a} / ${row.b} #${row.index} ${row.winner}, ${row.plies} plies`);
        }
    };
    try {
        await Promise.all(Array.from({length: Math.min(opts.threads, jobs.length)}, () => work().catch(error => {
            failure ??= error;
            stop();
        })));
    } finally {
        if (stopPoll) clearInterval(stopPoll);
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
    }
    if (failure) throw failure;
}

function parseArgs(args) {
    const opts = {mode: "play", threads: Math.min(3, os.availableParallelism()), rounds: Infinity,
        games: 20, candidates: [], caps: Object.create(null)};
    if (["play", "report", "tune", "tune-report"].includes(args[0])) opts.mode = args.shift();
    for (let i = 0; i < args.length; i += 2) {
        const value = args[i + 1];
        if (value === undefined) throw new Error("Missing value for " + args[i]);
        switch (args[i]) {
        case "--out": opts.file = path.resolve(value); break;
        case "--baseline": opts.baseline = path.resolve(value); break;
        case "--threads": opts.threads = Number(value); break;
        case "--rounds": opts.rounds = Number(value); break;
        case "--games-per-cap": opts.games = Number(value); break;
        case "--opponent-cap":
            opts.opponentCap = Number(value);
            if (!Number.isSafeInteger(opts.opponentCap) || opts.opponentCap < 1) throw new Error("Invalid opponent cap");
            break;
        case "--cap":
        case "--candidate": {
            const [level, n, extra] = value.split(":");
            const cap = Number(n);
            if ((!Object.hasOwn(LEVEL_IDS, level) || level === "Expert") || !Number.isSafeInteger(cap) || cap < 1 || extra !== undefined) {
                throw new Error("Expected a non-Expert Level:CAP");
            }
            if (args[i] === "--cap") opts.caps[level] = cap;
            else opts.candidates.push([level, cap]);
            break;
        }
        default: throw new Error("Unknown option " + args[i]);
        }
    }
    if (!Number.isInteger(opts.threads) || opts.threads < 1 || opts.threads > 3) throw new Error("Use 1 to 3 threads");
    if (opts.rounds !== Infinity && (!Number.isSafeInteger(opts.rounds) || opts.rounds < 1)) {
        throw new Error("Rounds must be a positive integer");
    }
    if (!Number.isSafeInteger(opts.games) || opts.games < 2 || opts.games % 2 !== 0) {
        throw new Error("Use a positive even number of games per cap");
    }
    if (Object.keys(opts.caps).length && (opts.mode !== "play" || !opts.file || opts.file === defaultFile("play"))) {
        throw new Error("Use --cap with play and a separate --out path");
    }
    if ((opts.candidates.length || opts.opponentCap !== undefined) && opts.mode !== "tune") {
        throw new Error("Use --candidate and --opponent-cap with tune");
    }
    if (opts.mode === "tune" && !opts.candidates.length) throw new Error("Supply at least one --candidate Level:CAP");
    if (opts.opponentCap !== undefined && new Set(opts.candidates.map(([level]) => level)).size !== 1) {
        throw new Error("Use --opponent-cap with one candidate level");
    }
    if (opts.opponentCap !== undefined && opts.candidates[0][0] === "Strong") {
        throw new Error("Expert is always uncapped");
    }
    opts.file ??= defaultFile(opts.mode.startsWith("tune") ? "tune" : "play");
    return opts;
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    if (opts.mode === "report") {
        const {rows} = readRows(opts.file);
        sameStudy(rows);
        const {pass, precision} = printRatings([...rows.values()]);
        if (!pass || !precision) process.exitCode = 1;
        return;
    }
    if (opts.mode === "tune-report") {
        const baseline = readRows(opts.baseline ?? defaultFile("play")).rows;
        const {rows} = readRows(opts.file);
        const matching = sameStudy(rows) === sameStudy(baseline);
        const model = matching ? fit(gameGroups(openingPairs([...baseline.values()].filter(row => !row.illegal)).flat())) : null;
        printCaps([...rows.values()], model?.firstMoveAdvantage ?? null);
        return;
    }
    const {rows, tail} = readRows(opts.file);
    const source = snapshot();
    try {
        if ([...rows.values()].some(row => row.study !== source.study || row.illegal)) {
            throw new Error("The log contains a different bot snapshot or a forfeit. Start a separate log with --out.");
        }
        if (opts.mode === "play") {
            const expectedPairs = ladderPairs(opts.caps);
            const series = Object.keys(opts.caps).length ? "refit" : "baseline";
            if ([...rows.values()].some(row => !expectedPairs.some(({a, b}) => a === row.a && b === row.b) ||
                row.openingId !== openingId(row.a, row.b, row.index, series))) {
                throw new Error("Resume with the same round robin caps.");
            }
        }
        fs.mkdirSync(path.dirname(opts.file), {recursive: true});
        repairTail(opts.file, tail);
        console.log(`${opts.mode}: ${rows.size} resumed, ${opts.threads} threads, priority ${os.getPriority()}, ${opts.file}`);
        const run = jobs => runBatch(jobs.filter(job => !rows.has(jobKey(job))), opts, source, rows);
        if (opts.mode === "tune") {
            const candidates = [...new Map(opts.candidates.map(candidate => [candidate.join(":"), candidate])).values()];
            await run(tuneJobs(candidates, opts.games, opts.opponentCap));
        } else {
            let round = 0;
            while (round < opts.rounds && roundJobs(round, opts.caps).every(job => rows.has(jobKey(job)))) round++;
            if (!measure([...rows.values()]).precision) {
                for (; round < opts.rounds && !opts.stopped; round++) {
                    await run(roundJobs(round, opts.caps));
                    if (measure([...rows.values()]).precision) break;
                    if (!opts.stopped) console.log(`Round ${round + 1}: the +/-40 Elo precision check has not passed.`);
                }
            }
            printRatings([...rows.values()]);
        }
    } finally {
        source.clean();
    }
}

if (!isMainThread && require.main === module) {
    const {a, b, index, openingId} = workerData;
    const seed = createHash("sha256").update(jobKey(workerData)).digest().readInt32LE();
    const openingSeed = createHash("sha256").update(openingId).digest().readInt32LE();
    parentPort.postMessage(playGame(index, a, b, seed, {id: openingId, seed: openingSeed}));
} else if (require.main === module) {
    main().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = {pairs, jobKey, roundJobs, tuneJobs, readRows, parseArgs};
