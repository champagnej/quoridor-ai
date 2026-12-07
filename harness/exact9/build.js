"use strict";

// Turn the exact solver's output into the Tactics puzzle format and grade each puzzle with the app's bot levels.
//   node harness/exact9/build.js out.json candidates.txt results.txt [candidates.txt results.txt ...]
// Reruns keep the puzzles already in out.json and only grade new ones.
// Tier: Easy (Novice solves 3 of 5), Medium (Average does), Expert (Expert fails 3 of 5 or takes over 2 s), else Hard.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "../..");
const js = file => path.join(root, "src/js", file);
const Any = require(js("engine-any.js"));
const Classic = require(js("engine.js"));
const Tactics = require(js("tactics.js"));
const {Bot} = require(js("bot.js"));
const {Net} = require(js("neteval.js"));
const {Game} = require(path.join(root, "harness/map-start.js")).loadReferee(path.join(root, "src/js"));
globalThis.self = globalThis;
require(js("net-weights.js"));
const net = new Net(globalThis.QNetWeights);
const LEVELS = vm.compileFunction(fs.readFileSync(js("worker.js"), "utf8") + "\nreturn LEVELS;",
    ["importScripts", "onmessage"])(() => {});
const sameMove = (a, b) => JSON.stringify(a) === JSON.stringify(b);
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* ignore */ }

function position(fields) {
    const [id, p0, p1, side, w0, w1, , , fences = ""] = fields;
    const cell = n => [Math.floor(n / 9), n % 9];
    const goals = row => Array.from({length: 9}, (_, col) => [row, col]);
    const ply = +id.split(":")[1];
    return {bottom: cell(+p0), top: cell(+p1), goals: {bottom: goals(0), top: goals(8)}, barriers: [], fixed: [],
        fences: fences.split(",").filter(Boolean).map(Number).map(f =>
            [f < 64 ? "h" : "v", Math.floor(f % 64 / 8), f % 8]),
        barrierFences: true, turn: (ply & 1) === +side ? ply : ply + 1, extra: [0, 0], left: [+w0, +w1], humanFirst: true};
}

// The fence a "block their shortest path" habit would play: the biggest detour for them, then the cheapest for me.
function greedyBlock(state) {
    const side = state.toMove, other = side ^ 1, mine = state.dist(side), theirs = state.dist(other);
    if (!state.wallsLeft[side]) return -1;
    state.markPaths();
    const d = [0, 0], pawn = state.pos[other];
    let best = -1, key = [0, -Infinity, -Infinity];
    for (let id = 0; id < state.fences.length; id++) {
        if (state.fences[id] || !state.fenceDistances(id, d) || d[other] <= theirs) continue;
        const near = -(Math.abs(Math.floor(id % 64 / 8) - Math.floor(pawn / 9)) + Math.abs(id % 8 - pawn % 9));
        const next = [d[other] - theirs, d[other] - theirs - (d[side] - mine), near];
        const at = next.findIndex((v, i) => v !== key[i]);
        if (at >= 0 && next[at] > key[at]) { best = state.H0 + id; key = next; }
    }
    return best;
}

function grade(puzzle) {
    let seed = 0;
    for (const c of puzzle.id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    const rng = s => () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    const levels = {};
    let expertMs = 0;
    const run = (name, key) => {
        let solved = 0;
        const slowest = [];
        for (let trial = 1; trial <= 5; trial++) {
            const game = Tactics.restore(puzzle, Game);
            const bot = new Bot({...LEVELS[key], openingMoves: 0, rand: rng((seed ^ Math.imul(trial, 0x9e3779b1)) || 1), net});
            let ok = true, worst = 0;
            for (let turn = 0; ok && turn < puzzle.forcedMoves; turn++) {
                const state = Classic.State.fromOriginal(game);
                const started = performance.now(), code = bot.chooseMove(state);
                worst = Math.max(worst, performance.now() - started);
                const move = code < 0 ? null : Classic.toOriginalMove(code, 9, 9);
                ok = sameMove(move, puzzle.line[2 * turn]);
                if (ok) {
                    game.doMove(move, true);
                    if (game.winner === null && puzzle.line[2 * turn + 1]) game.doMove(puzzle.line[2 * turn + 1], true);
                }
            }
            slowest.push(worst);
            if (ok) solved++;
        }
        levels[name] = solved;
        if (name === "Expert") expertMs = Math.round(slowest.sort((a, b) => a - b)[2]);
        return solved >= 3;
    };
    if (run("Novice", 2500)) return {tier: "Easy", botLevel: "Novice", difficulty: 1, levels};
    if (run("Average", 7500)) return {tier: "Medium", botLevel: "Average", difficulty: 2, levels};
    const good = run("Good", 20000), strong = run("Strong", 60000), expert = run("Expert", "expert");
    const botLevel = good ? "Good" : strong ? "Strong" : expert ? "Expert" : "Expert+";
    const top = !expert || expertMs > 2000;
    return {tier: top ? "Expert" : "Hard", botLevel, difficulty: top ? 5 : botLevel === "Good" ? 3 : 4, levels,
        expertMoveMs: expertMs};
}

const [out, ...files] = process.argv.slice(2);
const puzzles = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : [];
const boardKey = p => JSON.stringify([p.position.fences]);
const boards = new Set(puzzles.map(boardKey)), dropped = {greedyBlock: 0, sameBoard: 0, overTwenty: 0};
for (let f = 0; f < files.length; f += 2) {
    const read = file => fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
    const candidates = new Map(read(files[f]).map(line => [line.split(" ")[0], line.split(" ")]));
    for (const row of read(files[f + 1])) {
        const [gameId, status, forced, fencesUsed, losing, line, , p0, p1, turn, w0, w1] = row.split(" ");
        if (status !== "ok") continue;
        // The solver reports which pawn squares and side it used on the game's board.
        const c = [...candidates.get(gameId)], side = +turn;
        [c[1], c[2], c[3], c[4], c[5]] = [p0, p1, turn, w0, w1];
        const id = `x9-${gameId}-${c[4]}${c[5]}`;
        const moves = line.split(",").map(code => Any.toOriginalMove(+code, 9, 9));
        const puzzle = {id, board: {rows: 9, cols: 9, map: null},
            source: {game: gameId.split(":")[0], ply: +gameId.split(":")[1], kind: "self-play board", pawnsAndFencesSet: true},
            side: side === 0 ? "White" : "Black", move: moves[0], line: moves, forcedMoves: +forced,
            fencesInSolution: +fencesUsed, losingMoves: +losing, plies: moves.length, winIn: Math.ceil(moves.length / 2),
            verification: "proven", position: position(c)};
        // A real game has 20 fences, on the board and in hand together.
        if (puzzle.position.fences.length + +w0 + +w1 > 20) { dropped.overTwenty++; continue; }
        if (boards.has(boardKey(puzzle))) { dropped.sameBoard++; continue; }
        const state = Any.State.fromOriginal(Tactics.restore(puzzle, Game));
        if (+line.split(",")[0] === greedyBlock(state)) { dropped.greedyBlock++; continue; }
        boards.add(boardKey(puzzle));
        puzzles.push(Object.assign(puzzle, grade(puzzle)));
        fs.writeFileSync(out, "[\n" + puzzles.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");
    }
}
const count = field => puzzles.reduce((all, p) => (all[p[field]] = (all[p[field]] || 0) + 1, all), {});
console.log(JSON.stringify({puzzles: puzzles.length, tiers: count("tier"), moves: count("forcedMoves"),
    fences: count("fencesInSolution"), dropped}));
