"use strict";

const fs = require("node:fs");
const os = require("node:os");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, workerData, parentPort} = require("node:worker_threads");
const Game = require("../src/js/game-four.js");
const Bot = require("../src/js/four-bot.js");

const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]];

function seeded(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

function play(index, config) {
    const {mode, baseline, seed, iterations, maxPlies, openingPlies = 0, type, weights, baselineWeights} = config;
    const team = mode === "team" || mode === "team-rule";
    const seats = team ? pairs[index % pairs.length] : [index % 4];
    const gameSeed = (seed + index) >>> 0;
    const random = seeded(gameSeed);
    const game = new Game(type);
    const players = game.board.pawns.map(({index: seat}) =>
        seats.includes(seat) ? mode : baseline);
    const moves = [];
    while (!game.winner && game.turn < maxPlies) {
        const seat = game.pawnIndexOfTurn;
        const player = players[seat];
        const options = {iterations, ms: Infinity, random, weights: seats.includes(seat) ? weights : baselineWeights,
            team: player.startsWith("team") ? seats : undefined};
        let move, stats;
        if (game.turn < openingPlies) {
            const walks = game.validNextPositions.flatMap((row, r) =>
                row.flatMap((open, c) => open ? [[[r, c], null, null]] : []));
            move = walks[Math.floor(random() * walks.length)] ?? Bot.rule(game);
        } else if (player === "random") {
            const legal = Bot.legalMoves(game);
            move = legal[Math.floor(random() * legal.length)];
        } else if (player === "rule" || player === "team-rule") {
            move = Bot.rule(game, options);
        } else {
            const result = Bot.search(game, options);
            move = result.move;
            stats = {chances: result.chances, iters: result.iterations};
        }
        if (!move || !game.doMove(move)) {
            throw new Error("Illegal move " + JSON.stringify(move) + " in game " + index +
                " at ply " + game.turn + " out of " + Bot.legalMoves(game).length + " legal moves");
        }
        moves.push({by: "player" + (seat + 1), move, ...(stats && {stats})});
    }
    const winner = game.winner?.index ?? null;
    return {id: [type, mode, baseline, iterations, gameSeed].join("-"), type, source: "four-match",
        seed: gameSeed, iterations, openingPlies, weights, baselineWeights, players, team: seats, moves,
        ...(team && {fourBots: {seats, level: mode === "team" ? "hard" : "easy"}}),
        result: winner === null ? null : "player" + (winner + 1), winner};
}

function wilson(wins, n) {
    const z = 1.95996398454;
    const p = wins / n, correction = z * z / n;
    const center = (p + correction / 2) / (1 + correction);
    const half = z * Math.sqrt(p * (1 - p) / n + correction / (4 * n)) / (1 + correction);
    return [Math.max(0, center - half), Math.min(1, center + half)];
}

function runBatch(config, offset, stride, report) {
    for (let i = offset; i < config.games; i += stride) report(play(i, config));
}

async function main() {
    const {values} = parseArgs({options: Object.fromEntries([
        ["mode", "team"], ["baseline", "rule"], ["games", "402"], ["threads", "1"], ["seed", "4171"],
        ["iterations", "64"], ["max-plies", "240"], ["type", "local-four"], ["weights", "{}"],
        ["baseline-weights", "{}"], ["opening-plies", "0"], ["output", ""]
    ].map(([name, value]) => [name, {type: "string", default: value}]))});
    const integer = (key, min, max = Number.MAX_SAFE_INTEGER) => {
        const value = Number(values[key]);
        if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error("Invalid --" + key);
        return value;
    };
    const config = {mode: values.mode, baseline: values.baseline, type: values.type, games: integer("games", 1),
        iterations: integer("iterations", 1), seed: integer("seed", 0, 2 ** 32 - 1),
        maxPlies: integer("max-plies", 1), openingPlies: integer("opening-plies", 0, 4), weights: JSON.parse(values.weights),
        baselineWeights: JSON.parse(values["baseline-weights"])};
    if (!["team", "team-rule", "mcts", "rule"].includes(config.mode) ||
        !["rule", "mcts", "random"].includes(config.baseline) ||
        !["local-four", "local-hill"].includes(config.type)) throw new Error("Invalid mode, baseline or game type");
    const threads = integer("threads", 1, 3);
    os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
    const {output} = values;
    let wins = 0, draws = 0, completed = 0, plies = 0;
    const bySeats = {};
    const start = performance.now();
    function report(record) {
        const key = record.team.slice().sort().join(",");
        const group = bySeats[key] ??= {games: 0, wins: 0, draws: 0};
        group.games++;
        if (record.winner === null) { draws++; group.draws++; }
        else if (record.team.includes(record.winner)) { wins++; group.wins++; }
        plies += record.moves.length;
        if (output) fs.appendFileSync(output, JSON.stringify(record) + "\n");
        if (++completed % 50 === 0) console.error(completed + "/" + config.games + " games, " + wins + " wins");
    }
    if (threads === 1) runBatch(config, 0, 1, report);
    else await Promise.all(Array.from({length: threads}, (_, offset) => new Promise((resolve, reject) => {
        const worker = new Worker(__filename, {workerData: {config, offset, threads}});
        worker.on("message", report);
        worker.on("error", reject);
        worker.on("exit", code => code ? reject(new Error("Match worker exited with " + code)) : resolve());
    })));
    console.log(JSON.stringify({...config, threads, wins, losses: config.games - wins - draws, draws,
        winRate: wins / config.games, interval95: wilson(wins, config.games), bySeats,
        meanPlies: plies / config.games, seconds: (performance.now() - start) / 1000}, null, 2));
}

if (!isMainThread) {
    const {config, offset, threads} = workerData;
    runBatch(config, offset, threads, record => parentPort.postMessage(record));
} else if (require.main === module) {
    main().catch(error => {
        console.error(error);
        process.exitCode = 1;
    });
}

module.exports = {play, wilson};
