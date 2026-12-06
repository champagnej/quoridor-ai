"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const {LEVEL_IDS, levelSpec} = require("./rated-bots.js");
const {playGame} = require("./match.js");
const {measure, gameGroups, fit} = require("./ratings-fit.js");
const {printRatings, printCaps} = require("./ratings-report.js");

const levels = Object.keys(LEVEL_IDS);
const pairs = levels.flatMap((a, i) => levels.slice(i + 1).map((b, j) => ({
    a: levelSpec(a), b: levelSpec(b), adjacent: j === 0,
})));
const capGrid = {
    Novice: [1, 8, 24, 60, 120],
    Good: [500, 1000, 2000, 4000, 7000, 14000],
    Strong: [1000, 4000, 8000, 16000, 32000],
};
const defaultFile = mode => path.join(__dirname, mode === "tune" ? "ratings-caps.jsonl" : "ratings-games.jsonl");
const jobKey = ({a, b, index}) => JSON.stringify([a, b, index]);

// A round adds four games per adjacent pair and two per held-out pair.
function roundJobs(round) {
    return [0, 1, 2, 3].flatMap(seat => pairs.flatMap(({a, b, adjacent}) => {
        const games = adjacent ? 4 : 2;
        return seat < games ? [{a, b, index: round * games + seat}] : [];
    }));
}

function tuneJobs(candidates, games) {
    const specs = candidates.map(([level, cap]) => levelSpec(level, cap));
    const jobs = [];
    for (let index = 0; index < games; index++) {
        for (const a of specs) jobs.push({a, b: levelSpec("Average"), index});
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
    const hash = createHash("sha256").update("standard-9x9-10/no-ponder/seed-v1");
    for (const [name, bytes] of sources) hash.update(name).update(bytes);
    for (const name of ["rated-bots.js", "bots.js", "match.js", "load-original.js",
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
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
    }
    if (failure) throw failure;
}

function parseArgs(args) {
    const opts = {mode: "play", threads: Math.min(3, os.availableParallelism()), rounds: Infinity,
        games: 20, candidates: []};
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
        case "--candidate": {
            const [level, n, extra] = value.split(":");
            const cap = Number(n);
            if (!Object.hasOwn(capGrid, level) || !Number.isSafeInteger(cap) || cap < 1 || extra !== undefined) {
                throw new Error("Expected --candidate Novice:CAP, Good:CAP or Strong:CAP");
            }
            opts.candidates.push([level, cap]);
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
    opts.file ??= defaultFile(opts.mode.startsWith("tune") ? "tune" : "play");
    if (!opts.candidates.length) {
        opts.candidates = Object.entries(capGrid).flatMap(([level, caps]) => caps.map(cap => [level, cap]));
    }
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
        const model = matching ? fit(gameGroups([...baseline.values()].filter(row => !row.illegal))) : null;
        printCaps([...rows.values()], model?.firstMoveAdvantage ?? null);
        return;
    }
    const {rows, tail} = readRows(opts.file);
    const source = snapshot();
    try {
        if ([...rows.values()].some(row => row.study !== source.study || row.illegal)) {
            throw new Error("The log contains a different bot snapshot or a forfeit. Start a separate log with --out.");
        }
        fs.mkdirSync(path.dirname(opts.file), {recursive: true});
        repairTail(opts.file, tail);
        console.log(`${opts.mode}: ${rows.size} resumed, ${opts.threads} threads, priority ${os.getPriority()}, ${opts.file}`);
        const run = jobs => runBatch(jobs.filter(job => !rows.has(jobKey(job))), opts, source, rows);
        if (opts.mode === "tune") {
            const candidates = [...new Map(opts.candidates.map(candidate => [candidate.join(":"), candidate])).values()];
            await run(tuneJobs(candidates, opts.games));
        } else {
            let round = 0;
            while (round < opts.rounds && roundJobs(round).every(job => rows.has(jobKey(job)))) round++;
            if (!measure([...rows.values()]).precision) {
                for (; round < opts.rounds && !opts.stopped; round++) {
                    await run(roundJobs(round));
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
    const {a, b, index} = workerData;
    const seed = createHash("sha256").update(jobKey(workerData)).digest().readInt32LE();
    parentPort.postMessage(playGame(index, a, b, seed));
} else if (require.main === module) {
    main().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = {pairs, jobKey, roundJobs, tuneJobs, readRows, parseArgs};
