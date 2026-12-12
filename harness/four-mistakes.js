"use strict";

// Find positions where the old four-player bot made a clearly bad move, and show what the new bot plays there.
//   node harness/four-mistakes.js --mode team --games 9 --seed 90001 --threads 3
// 1. The old bot plays itself (at its in-app budget of about 1300 searches per move).
// 2. At each old-bot move, the new bot searches the same position. Where they differ, the new bot scores the
//    position after each move for the mover's side, and the biggest gaps become candidates.
// 3. Each candidate is replayed from both moves with OLD bots in every seat, so the verdict doesn't rely on the
//    new bot's own judgment. A move is "clearly bad" when the old bot's own continuation wins much less after it.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, workerData, parentPort} = require("node:worker_threads");

const root = path.resolve(__dirname, "..");
const Game = require(path.join(root, "src/js/game-four.js"));
const Analysis = require(path.join(root, "src/js/analysis.js"));
const {loadBaseline, seeded, pairs} = require("./four-vs.js");

const names = ["White", "Green", "Black", "Blue"];

function sideOf(seat, mode, index) {
    if (mode === "ffa") return [seat];
    const team = pairs[index % pairs.length];
    return team.includes(seat) ? team : [0, 1, 2, 3].filter(s => !team.includes(s));
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function sideValue(bot, game, side, iterations, random) {
    if (game.winner) return Number(side.includes(game.winner.index));
    const turn = game.pawnIndexOfTurn;
    const mode = side.length > 1 ? "team" : "ffa";
    const team = mode === "team" ? (side.includes(turn) ? side : [0, 1, 2, 3].filter(s => !side.includes(s))) : undefined;
    const {chances} = bot.search(game, {iterations, ms: Infinity, random, team});
    return side.reduce((sum, seat) => sum + chances[seat], 0);
}

function scan(index, config, bots) {
    const {mode, seed, oldIters, judgeIters, openingPlies} = config;
    const random = seeded((seed + index) >>> 0);
    const game = new Game("local-four");
    const moves = [], found = [];
    while (!game.winner && !game.draw && game.turn < 300) {
        const seat = game.pawnIndexOfTurn, side = sideOf(seat, mode, index);
        const team = mode === "team" ? side : undefined;
        let move;
        if (game.turn < openingPlies) {
            const walks = game.validNextPositions.flatMap((row, r) =>
                row.flatMap((open, c) => open ? [[[r, c], null, null]] : []));
            move = walks[Math.floor(random() * walks.length)];
        } else {
            move = bots.old.search(game, {iterations: oldIters, ms: Infinity, random, team}).move;
            const fresh = bots.fresh.search(game, {iterations: judgeIters, ms: Infinity, random, team}).move;
            if (!same(move, fresh)) {
                const value = m => {
                    const next = Game.clone(game);
                    next.doMove(m);
                    return sideValue(bots.fresh, next, side, judgeIters, random);
                };
                found.push({index, ply: game.turn, seat, side, old: move, fresh, gap: value(fresh) - value(move),
                    moves: moves.slice()});
            }
        }
        if (!game.doMove(move)) throw new Error("illegal move in game " + index);
        moves.push(move);
    }
    return found;
}

function replayFrom(candidate, which, k, config, bots) {
    const game = new Game("local-four");
    for (const m of candidate.moves) game.doMove(m);
    game.doMove(candidate[which]);
    const random = seeded((config.seed * 7 + candidate.index * 1009 + candidate.ply * 31 + k) >>> 0);
    const {side} = candidate;
    while (!game.winner && !game.draw && game.turn < 300) {
        const seat = game.pawnIndexOfTurn;
        const team = side.length > 1 ? (side.includes(seat) ? side : [0, 1, 2, 3].filter(s => !side.includes(s)))
            : undefined;
        game.doMove(bots.old.search(game, {iterations: config.playIters, ms: Infinity, random, team}).move);
    }
    return Number(!!game.winner && side.includes(game.winner.index));
}

function picture(candidate) {
    const game = new Game("local-four");
    for (const m of candidate.moves) game.doMove(m);
    const rows = [];
    for (let r = 0; r < 9; r++) {
        let line = "";
        for (let c = 0; c < 9; c++) {
            const pawn = game.board.pawns.find(p => p.position.row === r && p.position.col === c);
            line += pawn ? "WGKB"[pawn.index] : ".";
            line += c < 8 && (game.board.walls.vertical[r]?.[c] || game.board.walls.vertical[r - 1]?.[c]) ? "|" : " ";
        }
        rows.push((9 - r) + " " + line);
        if (r < 8) {
            let under = "  ";
            for (let c = 0; c < 9; c++) {
                const h = game.board.walls.horizontal[r]?.[c] || game.board.walls.horizontal[r]?.[c - 1];
                under += (h ? "-" : " ") + " ";
            }
            rows.push(under);
        }
    }
    rows.push("  a b c d e f g h i");
    const walls = game.board.pawns.map(p => names[p.index] + " " + p.numberOfLeftWalls).join(", ");
    return {board: rows.join("\n"), fencesLeft: walls,
        line: candidate.moves.map(m => Analysis.notation(m)).join(" ")};
}

async function main() {
    const {values} = parseArgs({options: Object.fromEntries([
        ["mode", "team"], ["games", "9"], ["threads", "3"], ["seed", "90001"], ["old-iters", "1300"],
        ["judge-iters", "1500"], ["play-iters", "300"], ["playouts", "30"], ["top", "6"], ["opening-plies", "4"],
        ["baseline-ref", "d45e7cf"], ["output", ""]
    ].map(([name, value]) => [name, {type: "string", default: value}]))});
    const config = {mode: values.mode, seed: Number(values.seed), oldIters: Number(values["old-iters"]),
        judgeIters: Number(values["judge-iters"]), playIters: Number(values["play-iters"]),
        openingPlies: Number(values["opening-plies"]), baseline: loadBaseline(values["baseline-ref"])};
    const threads = Math.min(3, Number(values.threads));
    os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
    const run = jobs => new Promise((resolve, reject) => {
        const results = [];
        let next = 0, live = 0;
        const start = () => {
            if (next >= jobs.length) { if (live === 0) resolve(results); return; }
            const id = next++;
            live++;
            const worker = new Worker(__filename, {workerData: {config, job: jobs[id]}});
            worker.on("message", value => { results[id] = value; });
            worker.on("error", reject);
            worker.on("exit", () => { live--; start(); });
        };
        for (let i = 0; i < threads; i++) start();
    });
    const games = Array.from({length: Number(values.games)}, (_, i) => ({kind: "scan", index: i}));
    const found = (await run(games)).flat().sort((a, b) => b.gap - a.gap);
    console.error(found.length + " differing moves; top gaps " + found.slice(0, 10).map(f => f.gap.toFixed(2)).join(" "));
    const top = found.slice(0, Number(values.top));
    const k = Number(values.playouts);
    const jobs = top.flatMap((candidate, c) => ["old", "fresh"].map(which => ({kind: "replay", candidate, which, k, c})));
    const wins = await run(jobs);
    const report = top.map((candidate, c) => {
        const oldWins = wins[2 * c], freshWins = wins[2 * c + 1];
        return {game: candidate.index, ply: candidate.ply, mover: names[candidate.seat],
            side: candidate.side.map(s => names[s]).join(" + "),
            oldMove: Analysis.notation(candidate.old), newMove: Analysis.notation(candidate.fresh),
            newBotGap: +candidate.gap.toFixed(3),
            oldBotPlayouts: {afterOldMove: oldWins + "/" + k, afterNewMove: freshWins + "/" + k},
            ...picture(candidate)};
    });
    const text = JSON.stringify({config: {...config, baseline: values["baseline-ref"]}, report}, null, 2);
    if (values.output) fs.writeFileSync(values.output, text);
    console.log(text);
}

if (!isMainThread) {
    const {config, job} = workerData;
    const bots = {fresh: require(path.join(root, "src/js/four-bot.js")), old: require(config.baseline)};
    if (job.kind === "scan") parentPort.postMessage(scan(job.index, config, bots));
    else {
        let wins = 0;
        for (let i = 0; i < job.k; i++) wins += replayFrom(job.candidate, job.which, i, config, bots);
        parentPort.postMessage(wins);
    }
} else if (require.main === module) {
    main().catch(error => {
        console.error(error);
        process.exitCode = 1;
    });
}
