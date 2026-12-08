"use strict";
/*
* Headless match runner: bot A vs bot B, sides swapped every game, in parallel threads.
*
*   node harness/match.js --a "new:timeMs=450" --b "orig:sims=60000" --games 200 --threads 8 --out results/strong.jsonl
*
* The referee is the untouched game.js. A move it rejects loses the game for that bot.
* Every finished game is appended to --out as one JSON line, so a stopped run resumes
* where it left off (same --out, same specs). Runs at below-normal priority.
*/
const os = require("os");
const fs = require("fs");
const path = require("path");
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");

const MAX_PLIES = 400;

function parseArgs(argv) {
    const a = { games: 20, threads: Math.max(1, Math.min(8, os.cpus().length - 2)), out: null, a: null, b: null, quiet: false };
    for (let i = 2; i < argv.length; i++) {
        const k = argv[i].replace(/^--/, "");
        if (k === "quiet") { a.quiet = true; continue; }
        a[k] = argv[++i];
    }
    a.games = Number(a.games); a.threads = Number(a.threads);
    if (!a.a || !a.b) throw new Error("need --a and --b bot specs");
    return a;
}

// Wilson 95% interval for k wins out of n.
function wilson(k, n) {
    if (n === 0) return [0, 1];
    const z = 1.96, p = k / n, d = 1 + z * z / n;
    const mid = (p + z * z / (2 * n)) / d, half = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
    return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

function playGame(index, specA, specB, seed, opening) {
    const { makeBot, original, Q } = require("./bots.js");
    const { Game } = original;
    const bots = [makeBot(specA, seed, opening), makeBot(specB, seed === undefined ? undefined : seed ^ 0x9e3779b9, opening)];
    // Even games: A is pawn 0 (moves first). Odd games: B moves first.
    const seat = index % 2 === 0 ? [0, 1] : [1, 0]; // seat[pawnIndex] = bot index
    const game = new Game(true);
    const times = [[], []], iters = [[], []];
    let illegal = null, plies = 0;
    const moves = []; // engine move codes, for replaying losses
    if (opening) {
        const {ratingOpening} = require("./opening.js");
        const {random} = require("./rated-bots.js");
        for (const code of ratingOpening(Q, game, random(opening.seed))) {
            const move = Q.toOriginalMove(code);
            if (!isLegal(game, move) || !game.doMove(move, true)) throw new Error("Illegal opening move " + code);
            moves.push(code);
        }
        plies = moves.length;
    }
    const openingPlies = plies;
    while (game.winner === null && plies < MAX_PLIES) {
        const pawnIdx = game.pawnIndexOfTurn, b = seat[pawnIdx];
        const t0 = process.hrtime.bigint();
        let move;
        try {
            move = bots[b].choose(game);
        } catch (e) {
            // A crash forfeits the game, so a bot cannot hide bad positions by crashing in them.
            illegal = { bot: b, crash: String(e && e.stack || e).slice(0, 300), plies };
            break;
        }
        times[b].push(Number(process.hrtime.bigint() - t0) / 1e6);
        if (bots[b].stats) iters[b].push(bots[b].stats().iters);
        let ok = false;
        try { ok = isLegal(game, move); } catch (e) { ok = false; }
        if (!ok) { illegal = { bot: b, move, plies }; break; }
        game.doMove(move, true);
        moves.push(move[0] ? move[0][0] * 9 + move[0][1] : move[1] ? 81 + move[1][0] * 8 + move[1][1] : 145 + move[2][0] * 8 + move[2][1]);
        plies++;
    }
    let winnerBot;
    if (illegal) winnerBot = 1 - illegal.bot;
    else if (game.winner === null) winnerBot = -1; // draw by ply cap
    else winnerBot = seat[game.winner.index];
    return {
        index, a: specA, b: specB, aFirst: seat[0] === 0, winner: winnerBot === -1 ? "draw" : winnerBot === 0 ? "A" : "B",
        ...(opening && {openingId: opening.id, openingPlies}),
        plies, illegal, msA: times[0], msB: times[1],
        itersA: iters[0].length ? Math.round(iters[0].reduce((x, y) => x + y, 0) / iters[0].length) : null,
        wallsLeft: [game.board.pawns[0].numberOfLeftWalls, game.board.pawns[1].numberOfLeftWalls],
        moves,
    };
}

const inRange = (x, row, col) => Array.isArray(x) && x.length === 2 &&
    x.every((k, i) => Number.isInteger(k) && k >= 0 && k <= (i === 0 ? row : col));

function isLegal(game, move) {
    if (!Array.isArray(move) || move.length !== 3) return false;
    const [p, h, v] = move;
    if ([p, h, v].filter(Boolean).length !== 1) return false;
    const rows = game.size ?? 9, cols = game.width ?? rows;
    if (p && !inRange(p, rows - 1, cols - 1)) return false;
    if (h && !inRange(h, rows - 2, cols - 2)) return false;
    if (v && !inRange(v, rows - 2, cols - 2)) return false;
    if (p) return game.validNextPositions[p[0]] && game.validNextPositions[p[0]][p[1]] === true;
    if (game.pawnOfTurn.numberOfLeftWalls <= 0) return false;
    if (h) return game.validNextWalls.horizontal[h[0]][h[1]] === true && game.testIfExistPathsToGoalLinesAfterPlaceHorizontalWall(h[0], h[1]);
    if (v) return game.validNextWalls.vertical[v[0]][v[1]] === true && game.testIfExistPathsToGoalLinesAfterPlaceVerticalWall(v[0], v[1]);
    return false;
}

function summarize(rows) {
    const n = rows.length;
    const aw = rows.filter(r => r.winner === "A").length, draws = rows.filter(r => r.winner === "draw").length;
    const score = aw + draws / 2;
    const [lo, hi] = wilson(score, n);
    const aFirst = rows.filter(r => r.aFirst), aSecond = rows.filter(r => !r.aFirst);
    const all = k => rows.flatMap(r => r[k]);
    const mean = xs => xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : NaN;
    const max = xs => xs.reduce((m, x) => (x > m ? x : m), -Infinity);
    const pct = (xs, q) => { const s = [...xs].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
    const msA = all("msA"), msB = all("msB");
    return {
        games: n, aWins: aw, bWins: n - aw - draws, draws,
        aScore: score / n, ci95: [lo, hi],
        aWinsMovingFirst: `${aFirst.filter(r => r.winner === "A").length}/${aFirst.length}`,
        aWinsMovingSecond: `${aSecond.filter(r => r.winner === "A").length}/${aSecond.length}`,
        illegal: rows.filter(r => r.illegal).map(r => ({ index: r.index, ...r.illegal })),
        msPerMoveA: { mean: +mean(msA).toFixed(1), p95: +pct(msA, 0.95).toFixed(1), max: +max(msA).toFixed(1) },
        msPerMoveB: { mean: +mean(msB).toFixed(1), p95: +pct(msB, 0.95).toFixed(1), max: +max(msB).toFixed(1) },
        avgPlies: +mean(rows.map(r => r.plies)).toFixed(1),
    };
}

if (isMainThread && require.main === module) {
    const args = parseArgs(process.argv);
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* not fatal */ }
    let rows = [];
    if (args.out && fs.existsSync(args.out)) {
        rows = fs.readFileSync(args.out, "utf8").split("\n").filter(Boolean).map(JSON.parse)
            .filter(r => r.a === args.a && r.b === args.b && r.index < args.games);
    }
    const done = new Set(rows.map(r => r.index));
    const todo = [];
    for (let i = 0; i < args.games; i++) if (!done.has(i)) todo.push(i);
    if (args.out) fs.mkdirSync(path.dirname(args.out), { recursive: true });
    // Snapshot the bot code so later edits cannot leak into games still to be played.
    const snap = fs.mkdtempSync(path.join(os.tmpdir(), "qbot-"));
    for (const f of ["engine.js", "engine-any.js", "endgame.js", "waiting.js", "exact.js", "bot.js", "neteval.js", "worker.js", "net-weights.js"]) fs.copyFileSync(path.join(__dirname, "..", "src", "js", f), path.join(snap, f));
    process.env.QBOT_DIR = snap;
    const started = Date.now();
    let running = 0;
    const log = (...x) => { if (!args.quiet) console.log(...x); };
    log(`A = ${args.a}\nB = ${args.b}\n${todo.length} games to play (${rows.length} already done), ${args.threads} threads`);
    const finish = () => {
        const sum = summarize(rows);
        console.log(JSON.stringify(sum, null, 2));
        console.log(`wall time ${((Date.now() - started) / 1000).toFixed(0)} s`);
    };
    if (todo.length === 0) { finish(); return; }
    const startWorker = () => {
        if (todo.length === 0) { if (running === 0) finish(); return; }
        const index = todo.shift();
        running++;
        const w = new Worker(__filename, { workerData: { index, a: args.a, b: args.b } });
        w.on("message", row => {
            rows.push(row);
            if (args.out) fs.appendFileSync(args.out, JSON.stringify(row) + "\n");
            const aw = rows.filter(r => r.winner === "A").length;
            log(`game ${row.index}: ${row.winner} (${row.aFirst ? "A first" : "B first"}, ${row.plies} plies)  A ${aw}/${rows.length}`);
        });
        w.on("error", e => {
            // The game itself crashed (not a bot): stop loudly instead of quietly dropping it.
            console.error(`game ${index} crashed in the harness:`, e);
            process.exitCode = 1;
            todo.length = 0;
        });
        w.on("exit", () => { running--; startWorker(); });
    };
    for (let i = 0; i < Math.min(args.threads, todo.length); i++) startWorker();
} else if (!isMainThread && require.main === module) {
    parentPort.postMessage(playGame(workerData.index, workerData.a, workerData.b));
}

module.exports = { wilson, summarize, isLegal, playGame };
