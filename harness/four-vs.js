"use strict";

// New four-player bot against an older version of itself, with a sequential probability ratio test.
// The old bot is read from git (default: the 1.0.38 bot at d45e7cf) so both run in one process.
//   node harness/four-vs.js --mode ffa  --ms 250 --threads 3 --seed 70001
//   node harness/four-vs.js --mode team --ms 250 --threads 3 --seed 80001
// ffa: one new bot against three old bots, seat rotated each game, every bot plays alone.
// team: two new bots as a team against two old bots as a team, rotated over the six seat pairs.
// The SPRT is binomial on wins. H0 is elo0 and H1 is elo1 over the even-strength win rate, which is 1/4 in ffa
// (Plackett-Luce: p = s / (s + 3), s = 10^(elo/400)) and 1/2 in team play. Unfinished games count as losses.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, workerData, parentPort} = require("node:worker_threads");

const root = path.resolve(__dirname, "..");
const Game = require(path.join(root, "src/js/game-four.js"));
const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]];

function seeded(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

function loadBaseline(ref) {
    const file = path.join(os.tmpdir(), "four-bot-" + ref.replace(/[^\w.-]/g, "_") + ".js");
    if (!fs.existsSync(file)) {
        const text = execFileSync("git", ["show", ref + ":src/js/four-bot.js"], {cwd: root, encoding: "utf8"});
        fs.writeFileSync(file, text.replace('require("./game-four.js")',
            "require(" + JSON.stringify(path.join(root, "src/js/game-four.js")) + ")"));
    }
    return file;
}

// A frozen copy of the working bot, so edits during a long run don't change the bot mid-match.
function snapshot(file) {
    const text = fs.readFileSync(file, "utf8");
    const copy = path.join(os.tmpdir(), "four-bot-snap-" + process.pid + "-" + Date.now() + ".js");
    fs.writeFileSync(copy, text.replace('require("./game-four.js")',
        "require(" + JSON.stringify(path.join(root, "src/js/game-four.js")) + ")"));
    return copy;
}

// A 2v2 team map like Jason's planned 2v2 Challenge (2026-12-08): White + Black start on the bottom row and race to
// the top row, Green + Blue start on the top row and race to the bottom row. Teammates share a start side and a goal
// side, and the teams alternate in turn order. With --map teams, only these two real teams are played.
const teamMap = {name: "Teams 9x9", players: 4, size: 9, width: 9, bottom: [8, 2], top: [8, 6], left: [0, 6], right: [0, 2],
    goals: {bottom: Array.from({length: 9}, (_, c) => [0, c]), top: Array.from({length: 9}, (_, c) => [0, c]),
        left: Array.from({length: 9}, (_, c) => [8, c]), right: Array.from({length: 9}, (_, c) => [8, c])},
    walls: {bottom: 5, left: 5, top: 5, right: 5}};

function mapFor(name) {
    if (!name || name === "standard") return null;
    if (name === "teams") return teamMap;
    const QMaps = require(path.join(root, "src/js/maps.js"));
    return name === "escape" ? QMaps.fourModeMap("escape", 12, 12, 7) : QMaps.fourModeMap(name, 9, 9, 5);
}

function play(index, config, bots) {
    const {mode, seed, ms, iterations, maxPlies, openingPlies, weights, map} = config;
    const seatPairs = map === "teams" ? [[0, 2], [1, 3]] : pairs;
    const fresh = mode === "ffa" ? [index % 4] : seatPairs[index % seatPairs.length];
    const old = [0, 1, 2, 3].filter(seat => !fresh.includes(seat));
    const random = seeded((seed + index) >>> 0);
    const game = new Game("local-four", {map: mapFor(map)});
    const time = {fresh: [], old: []};
    while (!game.winner && !game.draw && game.turn < maxPlies) {
        const seat = game.pawnIndexOfTurn, isNew = fresh.includes(seat);
        let move;
        if (game.turn < openingPlies) {
            const walks = game.validNextPositions.flatMap((row, r) =>
                row.flatMap((open, c) => open ? [[[r, c], null, null]] : []));
            move = walks[Math.floor(random() * walks.length)];
        }
        if (!move) {
            const team = mode === "team" ? (isNew ? fresh : old) : undefined;
            const start = performance.now();
            move = (isNew ? bots.fresh : bots.old).search(game, {ms, iterations, random, team,
                weights: isNew ? weights : undefined}).move;
            (isNew ? time.fresh : time.old).push(performance.now() - start);
        }
        if (!move || !game.doMove(move)) throw new Error("Illegal move " + JSON.stringify(move) + " in game " + index);
    }
    const winner = game.winner?.index ?? null;
    return {index, fresh, winner, win: winner !== null && fresh.includes(winner), plies: game.turn, time};
}

function wilson(wins, n) {
    const z = 1.95996398454;
    const p = wins / n, correction = z * z / n;
    const center = (p + correction / 2) / (1 + correction);
    const half = z * Math.sqrt(p * (1 - p) / n + correction / (4 * n)) / (1 + correction);
    return [Math.max(0, center - half), Math.min(1, center + half)];
}

const winRate = (elo, mode) => {
    const s = 10 ** (elo / 400);
    return mode === "ffa" ? s / (s + 3) : s / (s + 1);
};

function sprt({elo0, elo1, alpha, beta, mode}) {
    const p0 = winRate(elo0, mode), p1 = winRate(elo1, mode);
    return {p0, p1, win: Math.log(p1 / p0), loss: Math.log((1 - p1) / (1 - p0)),
        lower: Math.log(beta / (1 - alpha)), upper: Math.log((1 - beta) / alpha)};
}

const stats = list => {
    if (!list.length) return null;
    const sorted = list.slice().sort((a, b) => a - b);
    return {moves: list.length, mean: +(list.reduce((a, b) => a + b, 0) / list.length).toFixed(1),
        p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1), max: +sorted.at(-1).toFixed(1)};
};

async function main() {
    const {values} = parseArgs({options: Object.fromEntries([
        ["mode", "ffa"], ["games", "3000"], ["threads", "3"], ["seed", "70001"], ["ms", ""], ["iterations", ""],
        ["max-plies", "400"], ["bot", "src/js/four-bot.js"], ["opening-plies", "4"], ["baseline-ref", "d45e7cf"], ["weights", "{}"],
        ["elo0", "0"], ["elo1", "20"], ["alpha", "0.05"], ["beta", "0.05"], ["no-sprt", ""], ["map", "standard"],
        ["output", ""]
    ].map(([name, value]) => [name, {type: "string", default: value}]))});
    const config = {mode: values.mode, games: Number(values.games), seed: Number(values.seed) >>> 0,
        ms: values.ms ? Number(values.ms) : Infinity, iterations: values.iterations ? Number(values.iterations) : Infinity,
        maxPlies: Number(values["max-plies"]), openingPlies: Number(values["opening-plies"]),
        weights: JSON.parse(values.weights), map: values.map, baselineRef: values["baseline-ref"]};
    if (!["ffa", "team"].includes(config.mode)) throw new Error("--mode is ffa or team");
    if (config.ms === Infinity && config.iterations === Infinity) throw new Error("Give --ms or --iterations");
    const threads = Math.min(3, Math.max(1, Number(values.threads)));
    const test = sprt({elo0: Number(values.elo0), elo1: Number(values.elo1), alpha: Number(values.alpha),
        beta: Number(values.beta), mode: config.mode});
    const useSprt = !values["no-sprt"];
    os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
    const baseline = loadBaseline(config.baselineRef);
    const fresh = snapshot(path.resolve(root, values.bot));
    let wins = 0, done = 0, unfinished = 0, llr = 0, verdict = null, plies = 0;
    const bySeat = {}, time = {fresh: [], old: []};
    const start = performance.now();
    const workers = [];
    await new Promise((resolve, reject) => {
        let live = threads;
        for (let offset = 0; offset < threads; offset++) {
            const worker = new Worker(__filename, {workerData: {config, offset, threads, baseline, fresh}});
            workers.push(worker);
            worker.on("message", record => {
                if (verdict) return;
                done++;
                plies += record.plies;
                if (record.winner === null) unfinished++;
                if (record.win) wins++;
                llr += record.win ? test.win : test.loss;
                const key = record.fresh.join(",");
                const group = bySeat[key] ??= {games: 0, wins: 0};
                group.games++;
                if (record.win) group.wins++;
                time.fresh.push(...record.time.fresh);
                time.old.push(...record.time.old);
                if (values.output) fs.appendFileSync(values.output, JSON.stringify(record) + "\n");
                if (done % 25 === 0) console.error(done + " games, " + wins + " wins, LLR " + llr.toFixed(2));
                if (useSprt && (llr >= test.upper || llr <= test.lower)) verdict = llr >= test.upper ? "H1" : "H0";
                if (verdict || done >= config.games) {
                    verdict ??= "none";
                    workers.forEach(w => w.terminate());
                    resolve();
                }
            });
            worker.on("error", reject);
            worker.on("exit", () => { if (--live === 0) resolve(); });
        }
    });
    console.log(JSON.stringify({...config, threads, games: done, wins, winRate: wins / done,
        interval95: wilson(wins, done), unfinished,
        sprt: useSprt ? {elo0: Number(values.elo0), elo1: Number(values.elo1), p0: test.p0, p1: test.p1,
            llr: +llr.toFixed(3), bounds: [+test.lower.toFixed(3), +test.upper.toFixed(3)], verdict} : null,
        bySeat, meanPlies: plies / done, moveMs: {fresh: stats(time.fresh), old: stats(time.old)},
        seconds: Math.round((performance.now() - start) / 1000)}, null, 2));
    fs.rmSync(fresh, {force: true});
}

if (!isMainThread && require.main === module) {
    const {config, offset, threads, baseline, fresh} = workerData;
    const bots = {fresh: require(fresh), old: require(baseline)};
    for (let i = offset; i < config.games; i += threads) parentPort.postMessage(play(i, config, bots));
} else if (require.main === module) {
    main().catch(error => {
        console.error(error);
        process.exitCode = 1;
    });
}

module.exports = {play, wilson, sprt, winRate, loadBaseline, seeded, pairs};
