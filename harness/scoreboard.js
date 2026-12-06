"use strict";
// node harness/scoreboard.js --a expert --b expert@v0.17.74 --out results/scoreboard.jsonl
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {execFileSync} = require("node:child_process");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const {isLegal} = require("./match.js");
const {opening} = require("./match-opening.js");
const {loadReferee} = require("./map-start.js");
const {loadWorkerBot} = require("./bots.js");
const {FILES} = require("./bot-versions.js");
const Maps = require("../src/js/maps.js");
const Fast = require("../src/js/engine.js");
const Any = require("../src/js/engine-any.js");

const ROOT = path.join(__dirname, "..");
const JS = path.join(ROOT, "src", "js");
const MAP_SET = path.join(__dirname, "scoreboard-maps-v1.json");
const OPENINGS = [null, 3200, 3201];
const MAX_PLIES = 400;
const PROTOCOL = 1;
const SPRT_NULL = 0.50;
const SPRT_GAIN = 0.53;
const SPRT_ALPHA = 0.05;
const SPRT_BETA = 0.05;
const SPRT_LOWER = Math.log(SPRT_BETA / (1 - SPRT_ALPHA));
const SPRT_UPPER = Math.log((1 - SPRT_BETA) / SPRT_ALPHA);
const digest = data => createHash("sha256").update(data).digest("hex");

function parseArgs(argv) {
    const args = {threads: 3, scale: 50, out: "log/scoreboard.jsonl"};
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === "--sprt") {
            args.sprt = true;
            continue;
        }
        const key = argv[i].slice(2);
        if (!/^--(a|b|out|map|threads|scale)$/.test(argv[i]) || !argv[i + 1] || argv[i + 1].startsWith("--")) {
            throw new Error("Use --a <bot> --b <bot> [--sprt] [--out <jsonl>] [--map <id>] [--threads 1-3] [--scale <number>]");
        }
        args[key] = argv[++i];
    }
    args.threads = Number(args.threads);
    args.scale = Number(args.scale);
    if (!args.a || !args.b) throw new Error("Both --a and --b bot specs are required");
    if (![1, 2, 3].includes(args.threads)) throw new Error("--threads must be 1, 2 or 3");
    if (!Number.isFinite(args.scale) || args.scale <= 0) throw new Error("--scale must be positive");
    return args;
}

function snapshot(spec) {
    const match = /^([a-z0-9]+)(?:@(v\d+\.\d+\.\d+))?(?::([A-Za-z]\w*=[\w.+-]+(?:,[A-Za-z]\w*=[\w.+-]+)*))?$/.exec(spec);
    if (!match) throw new Error("Invalid bot spec: " + spec);
    const [, level, tag, options] = match;
    const git = args => execFileSync("git", ["-c", `safe.directory=${ROOT.replaceAll("\\", "/")}`, ...args], {cwd: ROOT, encoding: "utf8", windowsHide: true});
    const commit = tag ? git(["rev-parse", "--verify", `refs/tags/${tag}^{commit}`]).trim() : null;
    const files = Object.fromEntries(FILES.map(file => [file, (commit ?
        git(["show", `${commit}:src/js/${file}`]) : fs.readFileSync(path.join(JS, file), "utf8")).replaceAll("\r\n", "\n")]));
    return {spec, commit, files, config: level + (options ? ":" + options : ""), hash: digest(JSON.stringify(files))};
}

function jobsFor(entries) {
    return entries.flatMap(({id, board, starts}) => starts.flatMap((start, variant) =>
        OPENINGS.flatMap(seed => [0, 1].map(aSeat => ({
            id: `${id}/${variant}/${seed ?? "start"}/${aSeat}`, map: id, board, start, variant, seed, aSeat,
        })))));
}

function sprtLlr(counts) {
    // Fishtest's expected-score model fits each hypothesis to the five pair
    // buckets. A small pseudocount keeps empty buckets in the support.
    const weights = counts.map(count => count || 0.001);
    function likelihoodPenalty(target) {
        const offsets = weights.map((_, i) => i / 4 - target);
        let lo = -1 / (1 - target), hi = 1 / target;
        // The constrained probabilities are proportional to weight/(1 + x*offset).
        // The root makes their weighted mean equal to the target.
        for (let step = 0; step < 50; step++) {
            const x = (lo + hi) / 2;
            const excess = weights.reduce((sum, weight, i) =>
                sum + weight * offsets[i] / (1 + x * offsets[i]), 0);
            if (excess > 0) lo = x;
            else hi = x;
        }
        const x = (lo + hi) / 2;
        return weights.reduce((sum, weight, i) => sum + weight * Math.log1p(x * offsets[i]), 0);
    }
    return likelihoodPenalty(SPRT_NULL) - likelihoodPenalty(SPRT_GAIN);
}

function sprtProgress(pairs, rows) {
    const counts = [0, 0, 0, 0, 0];
    const points = {B: 0, draw: 1, A: 2};
    let games = 0, llr = 0, decision = null;
    for (const [first, second] of pairs) {
        const a = rows.get(first.id), b = rows.get(second.id);
        if (!a || !b) break;
        counts[points[a.winner] + points[b.winner]]++;
        games += 2;
        llr = sprtLlr(counts);
        if (llr <= SPRT_LOWER) decision = "H0";
        if (llr >= SPRT_UPPER) decision = "H1";
        if (decision) break;
    }
    return {games, llr, decision};
}

function position(Game, {board, start, seed}) {
    const map = start.side === 2 ? Maps.rotate(board) : board;
    const game = new Game(start.humanFirst, false, start.fences, map, start.headStart);
    if (seed === null) return {game, moves: []};
    const engine = start.headStart || Any.usesGeneric(game) ? Any : Fast;
    const {moves} = opening(engine.State.fromOriginal(game), engine, seed);
    const trail = moves.map(move => engine.toOriginalMove(move, game.size, game.width));
    for (const move of trail) {
        if (!isLegal(game, move) || !game.doMove(move)) throw new Error("Referee rejected a seeded opening");
    }
    return {game, moves: trail};
}

function play(Game, players, job) {
    const begin = performance.now();
    const {game, moves} = position(Game, job);
    const initialPlies = moves.length;
    const playersByPawn = job.aSeat === 0 ? players : [players[1], players[0]];
    const engines = playersByPawn.map(player => player.engineFor(game));
    const bots = playersByPawn.map((player, seat) => player.make(engines[seat]));
    const label = pawn => pawn === job.aSeat ? "A" : "B";
    const row = {id: job.id, map: job.map, variant: job.variant, seed: job.seed, aSeat: job.aSeat};
    const result = (winner, extra) => ({
        ...row, winner, plies: moves.length, elapsedMs: Math.round(performance.now() - begin), ...extra,
    });
    const forfeit = (seat, diagnostic) => result(label(seat ^ 1), {illegal: {bot: label(seat), ...diagnostic, moves}});
    while (!game.winner && moves.length - initialPlies < MAX_PLIES) {
        const seat = game.pawnIndexOfTurn;
        const engine = engines[seat];
        const bot = bots[seat];
        const state = engine.State.fromOriginal(game);
        let code;
        try { code = bot.chooseMove(state); }
        catch (error) { return forfeit(seat, {crash: String(error)}); }
        const move = Number.isInteger(code) && code >= 0 ? engine.toOriginalMove(code, game.size, game.width) : null;
        if (!isLegal(game, move)) {
            if (code === -1) {
                const state = Any.State.fromOriginal(game);
                const legal = state.pawnMoves(new Int32Array(8)) ||
                    Array.from({length: state.numMoves - state.H0}, (_, i) => state.H0 + i).some(m => state.canPlay(m));
                if (!legal) return result("draw", {draw: "no-legal-move"});
            }
            return forfeit(seat, {code, move});
        }
        if (!game.doMove(move)) throw new Error("Referee accepted a move without applying it");
        moves.push(move);
        const budget = playersByPawn[seat].ponderMs;
        if (budget > 0 && !game.winner && seat !== game.pawnIndexOfTurn) {
            const next = engine.State.fromOriginal(game);
            try {
                if (bot.ponderStart(next)) {
                    const deadline = performance.now() + budget;
                    let left;
                    while ((left = deadline - performance.now()) > 0 && bot.ponderStep(Math.min(5, left)) > 0) {}
                }
            } catch (error) { return forfeit(seat, {crash: String(error)}); }
        }
    }
    return game.winner ? result(label(game.winner.index)) : result("draw", {draw: "ply-cap"});
}

function summarize(rows) {
    const byMap = new Map();
    for (const row of rows) {
        if (!byMap.has(row.map)) byMap.set(row.map, {map: row.map, A: 0, B: 0, draw: 0});
        byMap.get(row.map)[row.winner]++;
    }
    const maps = Array.from(byMap.values()).map(m => ({...m, score: (m.A + m.draw / 2) / (m.A + m.B + m.draw)}))
        .sort((a, b) => a.map.localeCompare(b.map));
    const aScore = maps.reduce((sum, m) => sum + m.score, 0) / maps.length;
    // Resample whole boards so the seats, openings and odds on one board stay together.
    let seed = 193;
    const samples = Array.from({length: 10000}, () => maps.reduce(sum => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return sum + maps[Math.floor(seed / 4294967296 * maps.length)].score;
    }, 0) / maps.length).sort((a, b) => a - b);
    const interval = maps.length < 2 ? [0, 1] : [samples[249], samples[9749]];
    return {maps, aScore, interval, aWins: rows.filter(r => r.winner === "A").length,
        bWins: rows.filter(r => r.winner === "B").length, draws: rows.filter(r => r.winner === "draw").length,
        illegal: rows.filter(r => r.illegal).length};
}

function resume(file, header, jobs) {
    const rows = new Map();
    const allowed = new Map(jobs.map(job => [job.id, job]));
    if (!fs.existsSync(file)) fs.writeFileSync(file, "", {flag: "wx"});
    const data = fs.readFileSync(file, "utf8");
    const lines = data.split("\n");
    const tail = lines.pop();
    if (tail) {
        try {
            JSON.parse(tail);
            fs.appendFileSync(file, "\n");
            lines.push(tail);
        } catch (error) {
            if (!(error instanceof SyntaxError)) throw error;
            // A hard stop can leave a partial final write.
            fs.truncateSync(file, Buffer.byteLength(data) - Buffer.byteLength(tail));
        }
    }
    if (!lines.length) fs.appendFileSync(file, JSON.stringify(header) + "\n");
    else if (JSON.stringify(JSON.parse(lines.shift())) !== JSON.stringify(header)) {
        throw new Error("Output belongs to a different scoreboard run. Use another --out file.");
    }
    for (const line of lines) {
        const row = JSON.parse(line);
        const job = allowed.get(row.id);
        if (!job || !["A", "B", "draw"].includes(row.winner) ||
            ["map", "variant", "seed", "aSeat"].some(key => job[key] !== row[key]) || rows.has(row.id)) {
            throw new Error("Invalid or duplicate game in " + file + ": " + row.id);
        }
        rows.set(row.id, row);
    }
    return rows;
}

function acquire(file) {
    const lock = file + ".lock";
    try { fs.writeFileSync(lock, String(process.pid), {flag: "wx"}); }
    catch (error) {
        if (error.code !== "EEXIST") throw error;
        const pid = Number(fs.readFileSync(lock, "utf8"));
        if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("Unreadable run lock: " + lock);
        try { process.kill(pid, 0); }
        catch (probe) {
            if (probe.code !== "ESRCH") throw probe;
            fs.unlinkSync(lock);
            fs.writeFileSync(lock, String(process.pid), {flag: "wx"});
            return () => fs.unlinkSync(lock);
        }
        throw new Error(`Scoreboard output is in use by PID ${pid}: ${file}`);
    }
    return () => fs.unlinkSync(lock);
}

async function runWorkers(data, batches, threads, onRow, stopAfterBatch) {
    if (!batches.length) return;
    const workers = [];
    try {
        const workerCount = Math.min(threads, Math.max(...batches.map(batch => batch.length)));
        for (let i = 0; i < workerCount; i++) workers.push(new Worker(__filename, {workerData: data}));
        await new Promise((resolve, reject) => {
            const idle = workers.slice();
            let batch = 0, next = 0, failed = false;
            function fail(error) {
                failed = true;
                reject(error);
            }
            function dispatch() {
                if (failed) return;
                if (next === batches[batch].length && idle.length === workers.length) {
                    if (stopAfterBatch?.() || ++batch === batches.length) {
                        resolve();
                        return;
                    }
                    next = 0;
                }
                while (idle.length && next < batches[batch].length) {
                    idle.pop().postMessage(batches[batch][next++]);
                }
            }
            for (const worker of workers) {
                worker.on("error", fail);
                worker.on("exit", code => fail(new Error("Scoreboard worker stopped: " + code)));
                worker.on("message", row => {
                    if (failed) return;
                    try {
                        onRow(row);
                        idle.push(worker);
                        dispatch();
                    } catch (error) { fail(error); }
                });
            }
            dispatch();
        });
    } finally {
        await Promise.all(workers.map(worker => worker.terminate()));
    }
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const set = JSON.parse(fs.readFileSync(MAP_SET, "utf8"));
    const entries = args.map ? set.entries.filter(entry => entry.id === args.map) : set.entries;
    if (!entries.length) throw new Error("Unknown map: " + args.map);
    const jobs = jobsFor(entries);
    const bots = [args.a, args.b].map(snapshot);
    const header = {type: "scoreboard", protocol: PROTOCOL, mapSet: set.version, mapHash: digest(JSON.stringify(set)),
        refereeHash: digest(fs.readFileSync(path.join(JS, "game.js"), "utf8").replaceAll("\r\n", "\n")),
        map: args.map ?? null, scale: args.scale, openings: OPENINGS,
        bots: bots.map(({spec, commit, hash}) => ({spec, commit, hash}))};
    fs.mkdirSync(path.dirname(path.resolve(args.out)), {recursive: true});
    const release = acquire(args.out);
    const stop = () => process.exit(130);
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    process.once("exit", release);
    const begin = performance.now();
    try {
        const rows = resume(args.out, header, jobs);
        const alreadyDone = rows.size;
        const missing = batch => batch.filter(job => !rows.has(job.id));
        const pairs = args.sprt ? jobs.filter(job => job.aSeat === 0).map((job, i) => [job, jobs[2 * i + 1]]) : [];
        const threads = args.sprt ? Math.min(args.threads, 2) : args.threads;
        let progress = args.sprt ? sprtProgress(pairs, rows) : null;
        const batches = (args.sprt ? pairs : [jobs]).map(missing).filter(batch => batch.length);
        console.log(`A ${args.a} vs B ${args.b} | ${jobs.length} games on ${entries.length} maps | ${alreadyDone} already done | up to ${threads} threads`);
        const onRow = row => {
            fs.appendFileSync(args.out, JSON.stringify(row) + "\n");
            rows.set(row.id, row);
            if (rows.size % 10 === 0 || row.illegal) console.log(`${rows.size}/${jobs.length} games | ${row.id} ${row.winner}${row.illegal ? " by illegal move" : ""}`);
        };
        if (!progress?.decision) {
            await runWorkers({bots, scale: args.scale}, batches, threads, onRow, args.sprt ? () => {
                progress = sprtProgress(pairs, rows);
                return progress.decision !== null;
            } : null);
        }
        const reportRows = args.sprt ? jobs.slice(0, progress.games).map(job => rows.get(job.id)) : Array.from(rows.values());
        const {maps, aScore, interval, aWins, bWins, draws, illegal} = summarize(reportRows);
        const percent = score => (score * 100).toFixed(1) + "%";
        for (const m of maps) console.log(`${m.map}: A ${m.A}, B ${m.B}, draws ${m.draw}, A score ${percent(m.score)}`);
        console.log(`Total: A ${aWins}, B ${bWins}, draws ${draws}, illegal ${illegal}`);
        console.log(`A score ${percent(aScore)} | rough 95% interval ${interval.map(percent).join("–")} | ${Math.round((performance.now() - begin) / 1000)} s`);
        if (args.sprt) {
            const decision = progress.decision === "H1" ? "H1 accepted (53% score)" :
                progress.decision === "H0" ? "H0 accepted (50% score)" : "inconclusive at suite limit";
            const score = percent((aWins + draws / 2) / progress.games);
            console.log(`SPRT: ${progress.games}/${jobs.length} games evaluated (${rows.size - alreadyDone} newly played) | A pair score ${score} | LLR ${progress.llr.toFixed(3)} | ${decision}`);
        } else {
            console.log("Verdict: " + (illegal ? "Illegal moves recorded, inspect the JSONL." :
                interval[0] > 0.5 ? "A leads on this suite." : interval[1] < 0.5 ? "B leads on this suite." : "No clear lead on this suite."));
        }
        if (illegal) process.exitCode = 1;
    } finally {
        process.removeListener("exit", release);
        release();
    }
}

if (!isMainThread) {
    const {Game} = loadReferee(JS);
    const players = workerData.bots.map(({files, config}) => loadWorkerBot(file => files[file], config, workerData.scale));
    parentPort.on("message", job => parentPort.postMessage(play(Game, players, job)));
} else if (require.main === module) {
    main().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

module.exports = {jobsFor, position, play, summarize, resume, sprtLlr, sprtProgress};
