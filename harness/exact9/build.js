"use strict";

// Turn exact-solver finds into the Tactics puzzle format: lines rebuilt with the app's strongest-line rules, bot
// grades, an idea name and a starting rating.
//   BEST_LINE=path/to/best-line.js node harness/exact9/build.js out.json candidates.txt results.txt [...]
//   (an existing puzzles .json may stand in for a candidates/results pair: give it as "old.json -")
// src/js/best-line.js (commit 559487f) is the default. The winner takes the fastest win and the loser holds out
// longest with its tie-breaks, so these lines match what the app's analysis shows.
//
// A move "needs thought" when it is a fence, or a pawn move that does not shorten the solver's road. The asked part
// ends on the last such move; at least two are required (MIN_THOUGHT raises that for new puzzles).
//
// RATING, a starting estimate only (nothing here is measured from players):
//   900 + 100 per move that needs thought
//       + 75 per fence in the asked part
//       + 3 per tempting wrong fence on the first move (it lengthens their road and loses), up to 60 of them
//       + 100 if a solver fence adds nothing to their road when placed (quiet)
//       + 80 per bot level that misses it (0 Novice solves it ... 5 not even Expert)
//       - 75 per fence that is simply the biggest block on the board
//   clamped to 1000..2000. Only the last term subtracts, so with the rest equal more moves rate higher.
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
const {BestLine} = require(process.env.BEST_LINE ? path.resolve(process.env.BEST_LINE) : js("best-line.js"));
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

const jumps = (state, move) => move < state.H0 && Math.abs(Math.floor(move / 9) - Math.floor(state.pos[state.toMove] / 9)) +
    Math.abs(move % 9 - state.pos[state.toMove] % 9) !== 1;

// Replay the position with exact values: one winning move at each asked turn, strongest replies, then the rest.
function trace(start) {
    const solver = new BestLine({keep: 60000});
    const state = start.clone(), me = state.toMove, you = me ^ 1, line = [], turns = [];
    if (solver.value(state).result !== "win") return null;
    while (turns.length < 6 && state.winner === -1) {
        const list = solver.moveValues(state), wins = list.filter(m => m.result === "win");
        if (wins.length !== 1) break;
        const {move, state: next} = wins[0], fence = move >= state.H0;
        const own = [state.dist(me), next.dist(me)], opp = [state.dist(you), next.dist(you)];
        turns.push({move, fence, own, opp, thought: fence || own[1] >= own[0],
            greedy: fence && move === greedyBlock(state.clone()),
            tempting: list.filter(m => m.move >= state.H0 && m.result !== "win" && m.state.dist(you) > opp[0]).length,
            wrong: list.length - 1});
        line.push(move);
        state.play(move);
        if (state.winner !== -1) break;
        const reply = solver.best(state);
        line.push(reply);
        state.play(reply);
    }
    let asked = turns.length;
    while (asked && !turns[asked - 1].thought) asked--;
    if (asked < 2 || asked > 5) return null;
    const prefix = line.slice(0, 2 * asked - 1), end = start.clone();
    for (const move of prefix) end.play(move);
    const full = [...prefix, ...solver.line(end)];
    const replay = start.clone();
    // A jump is part of the idea only when it is needed: every winning move at that turn is a jump.
    let jumpAt = 0;
    full.forEach((move, ply) => {
        if (!jumpAt && ply % 2 === 0 && ply / 2 < asked + 2 && jumps(replay, move) &&
            solver.moveValues(replay).every(m => m.result !== "win" || jumps(replay, m.move))) jumpAt = ply / 2 + 1;
        replay.play(move);
    });
    if (replay.winner !== me) return null;
    return {line: full, turns: turns.slice(0, asked), jumpAt};
}

// The idea, named only from facts of the line: what the asked moves are and what each does to the two roads.
function idea(turns, jumpAt) {
    const shape = turns.map(t => t.fence ? "F" : t.thought ? "S" : "w").join("");
    const fences = turns.filter(t => t.fence);
    const added = fences.reduce((sum, t) => sum + t.opp[1] - t.opp[0], 0);
    if (jumpAt) return ["jump", "Set up a jump over their pawn that you cannot win without"];
    if (fences.some(t => t.opp[1] === t.opp[0])) {
        return ["quiet fence", turns[0].fence && turns[0].opp[1] === turns[0].opp[0] ?
            "Quiet fence first: it costs them nothing yet" : "A later fence that adds nothing to their road yet"];
    }
    if (shape[0] === "S") {
        return ["pawn first", turns[0].own[1] > turns[0].own[0] ? "Step back before you fence" : "Sidestep before you fence"];
    }
    if (shape.startsWith("FF")) return ["fences back to back", `Two fences in a row add ${added} to their road`];
    if (shape.includes("S")) {
        return ["fence then sidestep", fences.length > 1 ? "Fence, step aside, then fence again" :
            "Fence, then step aside instead of forward"];
    }
    return ["held fence", "Fence, walk on, and keep the second fence for the right moment"];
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
    if (run("Novice", 2500)) return {tier: "Easy", botLevel: "Novice", difficulty: 1, levels, missed: 0};
    if (run("Average", 7500)) return {tier: "Medium", botLevel: "Average", difficulty: 2, levels, missed: 1};
    const good = run("Good", 20000), strong = run("Strong", 60000), expert = run("Expert", "expert");
    const botLevel = good ? "Good" : strong ? "Strong" : expert ? "Expert" : "Expert+";
    const top = !expert || expertMs > 2000;
    return {tier: top ? "Expert" : "Hard", botLevel, difficulty: top ? 5 : botLevel === "Good" ? 3 : 4, levels,
        expertMoveMs: expertMs, missed: good ? 2 : strong ? 3 : expert ? 4 : 5};
}

function rate(turns, missed) {
    const fences = turns.filter(t => t.fence);
    const raw = 900 + 100 * turns.filter(t => t.thought).length + 75 * fences.length +
        3 * Math.min(turns[0].tempting, 60) + (fences.some(t => t.opp[1] === t.opp[0]) ? 100 : 0) + 80 * missed -
        75 * fences.filter(t => t.greedy).length;
    return Math.round(Math.max(1000, Math.min(2000, raw)) / 5) * 5;
}

// One finished puzzle from a position, or the reason it is not one.
function make(base, minThought) {
    const p = base.position;
    if (p.fences.length + p.left[0] + p.left[1] > 20) return "more than 20 fences";
    const found = trace(Any.State.fromOriginal(Tactics.restore(base, Game)));
    if (!found) return "no single winning move for two turns against the strongest reply";
    const {line, turns, jumpAt} = found, thought = turns.filter(t => t.thought).length;
    if (thought < minThought) return `only ${thought} moves need thought`;
    if (turns[0].greedy) return "starts with the obvious block";
    const moves = line.map(code => Any.toOriginalMove(code, 9, 9));
    const [ideaKind, ideaName] = idea(turns, jumpAt), white = base.side === "White";
    const puzzle = {id: base.id, board: base.board, source: base.source, side: base.side, move: moves[0], line: moves,
        forcedMoves: turns.length, thoughtMoves: thought, fencesInSolution: turns.filter(t => t.fence).length,
        fencesHeld: p.left[white ? 0 : 1], opponentFences: p.left[white ? 1 : 0], temptingFences: turns[0].tempting,
        losingMoves: turns[0].wrong, plies: moves.length, winIn: Math.ceil(moves.length / 2), verification: "proven",
        idea: ideaName, ideaKind, position: p};
    const {missed, ...graded} = grade(puzzle);
    return Object.assign(puzzle, graded, {rating: rate(turns, missed)});
}

if (require.main === module) {
    const [out, ...files] = process.argv.slice(2);
    const minThought = +(process.env.MIN_THOUGHT || 2), deadline = Date.now() + 1000 * +(process.env.SECONDS || 3000);
    const puzzles = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : [];
    // A duplicate to the player: nearly the same fence layout, or the same asked moves.
    const asked = p => JSON.stringify(p.line.slice(0, 2 * p.forcedMoves - 1));
    const alike = (a, b) => {
        const mine = new Set(a.position.fences.map(String));
        const both = b.position.fences.filter(f => mine.has(String(f))).length;
        return both / (mine.size + b.position.fences.length - both) > 0.8;
    };
    const read = file => fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
    const bases = [];
    for (let f = 0; f < files.length; f += 2) {
        if (files[f + 1] === "-") { bases.push(...JSON.parse(fs.readFileSync(files[f], "utf8"))); continue; }
        const candidates = new Map(read(files[f]).map(line => [line.split(" ")[0], line.split(" ")]));
        for (const row of read(files[f + 1])) {
            const [gameId, status, , , , , , p0, p1, turn, w0, w1] = row.split(" ");
            if (status !== "ok" || w1 === undefined) continue;
            const c = [...candidates.get(gameId)];
            [c[1], c[2], c[3], c[4], c[5]] = [p0, p1, turn, w0, w1];
            bases.push({id: `x9-${gameId}-${w0}${w1}`, board: {rows: 9, cols: 9, map: null},
                source: {game: gameId.split(":")[0], ply: +gameId.split(":")[1], kind: "self-play board", pawnsAndFencesSet: true},
                side: turn === "0" ? "White" : "Black", position: position(c)});
        }
    }
    for (const base of bases) {
        if (Date.now() > deadline) break;
        if (puzzles.some(p => alike(p, base))) continue;
        const puzzle = make(base, minThought);
        if (typeof puzzle === "string") { console.log(base.id, "dropped:", puzzle); continue; }
        if (puzzles.some(p => asked(p) === asked(puzzle))) continue;
        puzzles.push(puzzle);
        fs.writeFileSync(out, "[\n" + puzzles.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");
        console.log(puzzle.id, puzzle.thoughtMoves, puzzle.fencesInSolution, puzzle.ideaKind, puzzle.rating);
    }
}

module.exports = {make, rate, idea, trace};
