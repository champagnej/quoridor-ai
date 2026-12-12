"use strict";
/*
* Middlegame puzzles (his ask, 2026-12-07: "the middlegame ones where the positions are unclear, those are the fun
* ones"). A prover can't settle these, so nothing here is proven. A position is kept only when the engine's move
* holds up every way we can test it. The answers are "the engine's best", never "the only winning move".
*
*   node harness/midgame-puzzles.js --games <dir> --cache <dir>   search (below normal priority, resumable)
*   node harness/midgame-puzzles.js --build                       write src/data/puzzles-middle.json from the results
*   options: --jobs 5 --minutes 90 --self 400 --keep 24
*
* A candidate must pass, in order (see CHECKS):
*   1. Unclear: the mover's win chance is 30-93% and neither side is out of fences.
*   2. Hard enough: searches of 120, 320 and 2,000 each miss the move in at least 2 of 3 tries. His bar is a median
*      solve time of 20+ seconds.
*   3. Stands out: with the same search given to each choice, the move leads the next best by 12+ points at 20k and
*      15+ at 160k searches. The root search picks it at 80k (two seeds) and 320k.
*   4. Harder means more search: if the move only appears at 80k searches or later, every later check doubles its
*      budget and the root must still pick it at 640k. A move that never settles is dropped.
*   5. A second opinion: the engine without its net also ranks it first.
*   6. Both sides, every step: the opponent's reply is searched as deeply as the solver's move. The move must beat
*      every other first move against the opponent's five most likely replies.
*   7. Second move: after the best defense, one move again stands out (10+ points, same at 40k, 80k and 320k).
*   8. Played out: 24 games after the move beat 24 games after the next best move by 20+ points.
*
*   node harness/midgame-puzzles.js --judge <tries.json>   his median solve time on this set, against the 20 s bar
*/
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const {fork, execFile} = require("child_process");
const {parseArgs} = require("util");
const {requireProven} = require("./require-proven.js");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src/js");
const OUT = path.join(ROOT, "results/midgame");
const FILE = path.join(ROOT, "src/data/puzzles-middle.json");
const A = require("../src/js/analysis.js");
const Any = require("../src/js/engine-any.js");
const Fast = require("../src/js/engine.js");
const {Bot} = require("../src/js/bot.js");
const {Net} = require("../src/js/neteval.js");
const {loadReferee} = require("./map-start.js");
const {snapshot} = require("./find-puzzles.js");
const Tactics = require("../src/js/tactics.js");

const CHECKS = {low: 0.30, high: 0.93, gapFirst: 0.12, gapDeep: 0.15, gapSecond: 0.10, gapThird: 0.10,
    playGames: 24, playSearches: 3000, playGap: 0.20, playFloor: 0.5, minFences: 3};

const {values: args} = parseArgs({options: {
    games: {type: "string"}, cache: {type: "string"}, jobs: {type: "string", default: "5"},
    minutes: {type: "string", default: "90"}, self: {type: "string", default: "400"},
    keep: {type: "string", default: "24"}, build: {type: "boolean"}, worker: {type: "boolean"}, judge: {type: "string"}
}});

const lowPriority = pid => {
    try { os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* run as is */ }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function seeded(seed) {
    let s = (Math.imul(seed, 0x9e3779b1) | 1) >>> 0;
    return () => {
        s ^= s << 13; s >>>= 0;
        s ^= s >>> 17;
        s ^= s << 5; s >>>= 0;
        return s / 4294967296;
    };
}

// ---- Search ----

let referee, weights;
function load() {
    referee = loadReferee(SRC).Game;
    const self = {};
    vm.runInNewContext(fs.readFileSync(path.join(SRC, "net-weights.js"), "utf8"), {self});
    weights = self.QNetWeights;
}

const copy = game => referee.clone(game);
function after(game, ...moves) {
    const next = copy(game);
    for (const move of moves) if (!next.doMove(move, true)) throw new Error("Illegal move in line");
    return next;
}

let nets;
// One fresh search. chance = the mover's. lines = the moves the search looked at most.
function search(game, searches, seed, {plain = false, lines = 8} = {}) {
    if (game.winner !== null) return {move: null, chance: 0, lines: [], over: true};
    const generic = Any.usesGeneric(game), Q = generic ? Any : Fast;
    if (!generic) nets ??= new Net(weights);
    const bot = new Bot({net: generic || plain ? null : nets, maxIters: searches, timeMs: Infinity, openingMoves: 0,
        reuse: 0, rand: seeded(seed)});
    const state = Q.State.fromOriginal(game);
    const code = bot.chooseMove(state);
    const original = c => Q.toOriginalMove(c, game.size, game.width);
    return {move: code < 0 ? null : original(code), chance: bot.lastStats.winRate, solved: !!bot.lastStats.solved,
        lines: lines ? bot.topLines(lines, 1).map(l => original(l.moves[0])) : []};
}

// The mover's chance after playing `move`, from the same fresh search for every choice.
function value(game, move, searches, seed, plain = false) {
    const next = after(game, move);
    if (next.winner !== null) return 1;
    const result = search(next, searches, seed, {plain, lines: 0});
    // An extra move keeps the turn.
    return next.pawnOfTurn.index === game.pawnOfTurn.index ? result.chance : 1 - result.chance;
}

function rank(game, moves, searches, seed, plain = false) {
    return moves.map((move, i) => ({move, chance: value(game, move, searches, seed + i, plain)}))
        .sort((a, b) => b.chance - a.chance);
}

function union(...lists) {
    const out = [];
    for (const move of lists.flat()) if (move && !out.some(m => same(m, move))) out.push(move);
    return out;
}

const finds = (game, key, searches, seeds) => seeds.filter(seed => same(search(game, searches, seed, {lines: 0}).move, key)).length;

// A later solver move stands out the same way the first one does.
function standout(game, gap, scale = 1) {
    const mid = search(game, 40000 * scale, 51);
    if (!mid.move || mid.solved || mid.chance < 0.4) return null;
    const alts = union(mid.lines).filter(m => !same(m, mid.move)).slice(0, 5);
    if (!alts.length) return null;
    const first = rank(game, [mid.move, ...alts], 40000 * scale, 61);
    if (!same(first[0].move, mid.move) || first[0].chance - first[1].chance < gap) return null;
    if (!same(search(game, 80000 * scale, 52, {lines: 0}).move, mid.move)) return null;
    const deep = search(game, 320000 * scale, 53);
    if (!same(deep.move, mid.move)) return null;
    const again = rank(game, union([mid.move], alts.slice(0, 3), deep.lines).slice(0, 6), 80000 * scale, 71);
    if (!same(again[0].move, mid.move) || again[0].chance - again[1].chance < gap) return null;
    return {move: mid.move, chance: again[0].chance, gap: again[0].chance - again[1].chance};
}

// The opponent's side, searched as deeply as the solver's: its most stubborn reply among the five it looks at most.
function bestDefense(game, scale = 1) {
    const root = search(game, 320000 * scale, 81, {lines: 5});
    if (!root.move || root.solved) return null;
    const replies = union([root.move], root.lines).slice(0, 5).map((move, i) => {
        const next = after(game, move);
        return {move, chance: next.winner !== null ? 0 : search(next, 80000 * scale, 91 + i, {lines: 0}).chance};
    });
    // Keep the engine's own reply unless another is clearly tougher.
    const tough = replies.reduce((a, b) => b.chance < a.chance - 0.02 ? b : a, replies[0]);
    return {move: tough.move, floor: Math.min(...replies.map(r => r.chance))};
}

function playOut(game, move, solver, games) {
    let wins = 0;
    for (let g = 0; g < games; g++) {
        const play = after(game, move);
        for (let ply = 0; ply < 200 && play.winner === null; ply++) {
            const next = search(play, CHECKS.playSearches, 1000 + g * 211 + ply, {lines: 0}).move;
            if (!next || !play.doMove(next, true)) break;
        }
        // An unfinished game counts as half.
        wins += play.winner === null ? 0.5 : play.winner.index === solver ? 1 : 0;
    }
    return wins / games;
}

function check(game) {
    const drop = why => ({drop: why});
    const first = search(game, 20000, 11);
    if (!first.move || first.solved) return drop("solved");
    if (first.chance < CHECKS.low || first.chance > CHECKS.high) return drop("decided");
    // The key comes from a deeper search, so moves that 20k doesn't see yet can still be puzzles.
    const mid = search(game, 80000, 12);
    const key = mid.move;
    if (!key || mid.solved) return drop("solved");
    // Easy moves are the most common reason to drop, so test that first.
    if ([[120, [1, 2, 3]], [320, [4, 5, 6]], [2000, [8, 9, 10]]].some(([n, seeds]) => finds(game, key, n, seeds) >= 2))
        return drop("easy");
    // Where the move appears sets how far the later checks go.
    const late = !same(first.move, key), scale = late ? 2 : 1;
    const quick = [search(game, 2000, 7, {lines: 3}), search(game, 320, 4, {lines: 0})];
    const alts = union(mid.lines.slice(0, 4), first.lines, quick[0].lines, [quick[0].move, quick[1].move]).filter(m => !same(m, key)).slice(0, 7);
    if (!alts.length) return drop("forced");
    const r1 = rank(game, [key, ...alts], 20000 * (late ? 4 : 1), 101);
    if (!same(r1[0].move, key) || r1[0].chance - r1[1].chance < CHECKS.gapFirst || r1[0].chance < 0.45) return drop("no standout");
    for (const [searches, seed] of [[80000 * scale, 21], [80000 * scale, 22]]) {
        if (!same(search(game, searches, seed, {lines: 0}).move, key)) return drop("unstable");
    }
    const deep = search(game, 320000, 31);
    if (!same(deep.move, key)) return drop("unstable");
    if (late && !same(search(game, 640000, 32, {lines: 0}).move, key)) return drop("never settles");
    const r2 = rank(game, union([key], [r1[1].move, r1[2]?.move, r1[3]?.move], deep.lines).slice(0, 8), 160000 * scale, 201);
    const gap = r2[0].chance - r2[1].chance;
    if (!same(r2[0].move, key) || gap < CHECKS.gapDeep) return drop("gap closed");
    const runnerUp = r2[1];
    if (!Any.usesGeneric(game)) {
        const plain = rank(game, r2.slice(0, 4).map(r => r.move), 80000, 301, true);
        if (!same(plain[0].move, key)) return drop("second opinion");
    }
    const next = after(game, key);
    if (next.winner !== null || next.pawnOfTurn.index === game.pawnOfTurn.index) return drop("no reply");
    const reply = bestDefense(next, scale);
    if (!reply || reply.floor < runnerUp.chance + 0.10) return drop("defense holds");
    const second = after(next, reply.move);
    if (second.winner !== null) return drop("over");
    const move2 = standout(second, CHECKS.gapSecond, scale);
    if (!move2) return drop("no second move");
    const solver = game.pawnOfTurn.index;
    const played = playOut(game, key, solver, CHECKS.playGames);
    if (played < CHECKS.playFloor) return drop("playout low");
    const other = playOut(game, runnerUp.move, solver, CHECKS.playGames);
    if (played - other < CHECKS.playGap) return drop("playout gap");
    const line = [key, reply.move, move2.move];
    // A third move only when it passes the same test.
    const afterTwo = after(second, move2.move);
    if (afterTwo.winner === null && afterTwo.pawnOfTurn.index !== solver) {
        const reply2 = bestDefense(afterTwo, scale);
        if (reply2) {
            line.push(reply2.move);
            const third = after(afterTwo, reply2.move);
            const move3 = third.winner === null ? standout(third, CHECKS.gapThird, scale) : null;
            if (move3 && !move3.move[0]) {
                line.push(move3.move);
                const end = after(third, move3.move);
                if (end.winner === null) {
                    const last = search(end, 80000, 401, {lines: 0}).move;
                    if (last) line.push(last);
                }
            }
        }
    }
    // The smallest budget that finds the first move in at least 2 of 3 tries: the difficulty, and the starting rating.
    const found = [7000, 20000, 80000].find(n => finds(game, key, n, [501, 502, 503]) >= 2) ?? 320000;
    return {line, found, chance: r2[0].chance, gap, runnerUp: runnerUp.move, runnerUpChance: runnerUp.chance,
        floor: reply.floor, gap2: move2.gap, chance2: move2.chance, playKey: played, playOther: other};
}

// ---- Candidates ----

function candidateFrom(game, record, ply, kind, priority) {
    if (game.winner !== null || game.board.pawns.length !== 2 || game.size < 9 || game.width < 9) return null;
    if (game.board.pawns.some(p => p.numberOfLeftWalls < CHECKS.minFences)) return null;
    if (game.extraMoves.some(Boolean)) return null;
    return {id: `mid-${record.id}:${ply}`, record, ply, kind, priority};
}

// His saved games (read only). With the game-review cache, positions that were still open come first.
function fromHisGames(dir, cache) {
    const out = [];
    if (!dir || !fs.existsSync(dir)) return out;
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort()) {
        const record = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
        if (!record.id || /HeadlessChrome/.test(record.ua ?? "") || !record.moves?.length) continue;
        if (record.type && record.type !== "bot") continue;
        let positions;
        try { positions = A.replay(record, referee); } catch { continue; }
        const seen = cache && path.join(cache, record.id + ".json");
        const review = seen && fs.existsSync(seen) ? JSON.parse(fs.readFileSync(seen, "utf8")) : null;
        for (let ply = 4; ply < positions.length; ply++) {
            const game = positions[ply], deep = review?.deep?.[ply];
            let priority = 2;
            if (deep) {
                const mover = game.winner === null && game.pawnOfTurn.isHumanSide ? deep.c : 1 - deep.c;
                if (deep.solved || mover < CHECKS.low || mover > CHECKS.high) continue;
                // Someone missed the move here: the best a quick look had differs, or the game's move lost a lot.
                priority = deep.loss >= 15 ? 0 : 1;
            }
            const c = candidateFrom(game, record, ply, "his game", priority);
            if (c) out.push(c);
        }
    }
    return out;
}

// Standard-board games between two mid-strength bots that now and then play a hasty move, so ideas go begging.
function selfPlayRecord(seed) {
    const rand = seeded(seed);
    const record = {id: `self-${seed}`, humanFirst: true, moves: []};
    const game = new referee(true, false);
    for (let ply = 0; ply < 44 && game.winner === null; ply++) {
        const hasty = rand() < (ply < 8 ? 0.35 : 0.18);
        const move = search(game, hasty ? 60 : 2500, seed * 97 + ply, {lines: 0}).move;
        if (!move || !game.doMove(move, true)) break;
        record.moves.push({move});
    }
    return record;
}

function puzzleFrom(c, result) {
    const positions = A.replay(c.record, referee), game = positions[c.ply];
    // The line alternates solver and opponent; a trailing reply is shown but not asked.
    const forced = Math.ceil(result.line.length / 2);
    const rating = {7000: 1700, 20000: 1900, 80000: 2100, 320000: 2300}[result.found] + 100 * (forced - 2);
    const round = n => Math.round(n * 100) / 100;
    return {id: c.id, board: {rows: game.size, cols: game.width, map: c.record.map?.map?.name ?? null},
        source: {game: c.record.id, ply: c.ply, kind: c.kind},
        side: game.pawnOfTurn.index === 0 ? "White" : "Black", move: result.line[0], line: result.line,
        forcedMoves: forced, engine: true, verification: "engine search", tier: "Middlegame", rating,
        checks: {chance: round(result.chance), gap: round(result.gap), runnerUp: A.notation(result.runnerUp, game.size),
            runnerUpChance: round(result.runnerUpChance), vsBestDefense: round(result.floor), gap2: round(result.gap2),
            playedOut: round(result.playKey), playedOutRunnerUp: round(result.playOther), foundBy: result.found},
        position: snapshot(game, c.record)};
}

// ---- Workers and pool ----

function work() {
    lowPriority(0);
    load();
    process.on("message", job => {
        if (job.stop) process.exit(0);
        const t0 = Date.now();
        try {
            if (job.self !== undefined) {
                const record = selfPlayRecord(job.self), positions = A.replay(record, referee), out = [];
                // Every third position from the middle of the game, so one game doesn't fill the set.
                for (let ply = 8 + job.self % 3; ply < positions.length; ply += 3) {
                    const c = candidateFrom(positions[ply], record, ply, "bot self-play", 1);
                    if (c) out.push(c);
                }
                process.send({candidates: out});
                return;
            }
            const c = job.candidate, positions = A.replay(c.record, referee);
            const result = check(positions[c.ply]);
            process.send({id: c.id, ms: Date.now() - t0, drop: result.drop,
                puzzle: result.drop ? undefined : puzzleFrom(c, result)});
        } catch (error) {
            process.send({id: job.candidate?.id, drop: "error: " + error.message});
        }
    });
    process.send({ready: true});
}

const rowsOf = file => fs.existsSync(file)
    ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];

// Commit memory and CPU must have room before another position starts (his PC nearly froze once).
let room = true;
function watchRoom() {
    if (process.platform !== "win32") return;
    const script = "$o=Get-CimInstance Win32_OperatingSystem; [int](100*(1-$o.FreeVirtualMemory/$o.TotalVirtualMemorySize)); " +
        "[int]((Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average)";
    const read = () => execFile("powershell", ["-NoProfile", "-Command", script], (error, stdout) => {
        const [commit, cpu] = String(stdout).trim().split(/\s+/).map(Number);
        const was = room;
        // Our own workers add about 5% of CPU each.
        room = !error && commit < 80 && cpu < 60;
        if (was !== room) console.log(`${room ? "resume" : "pause"}: commit ${commit}%, cpu ${cpu}%`);
    });
    read();
    setInterval(read, 30000).unref();
}

async function pool() {
    lowPriority(0);
    load();
    fs.mkdirSync(OUT, {recursive: true});
    const results = path.join(OUT, "checked.jsonl"), keep = Number(args.keep);
    const done = new Set(rowsOf(results).map(r => r.id));
    let found = rowsOf(results).filter(r => r.puzzle).length;
    const his = fromHisGames(args.games, args.cache);
    const shuffle = seeded(7);
    his.forEach(c => c.order = c.priority + shuffle());
    his.sort((a, b) => a.order - b.order);
    const mine = [], perGame = new Map();
    for (const row of rowsOf(results)) if (row.puzzle) perGame.set(row.puzzle.source.game, (perGame.get(row.puzzle.source.game) || 0) + 1);
    console.log(`${his.length} positions from his games, ${done.size} already checked, ${found} kept`);
    let nextSelf = 1, turn = 0, checked = 0;
    const deadline = Date.now() + Number(args.minutes) * 60000, selfGames = Number(args.self);
    const usable = c => !done.has(c.id) && !perGame.has(c.record.id);
    const takeHis = () => { while (his.length) { const c = his.shift(); if (usable(c)) return c; } };
    const takeSelf = () => { while (mine.length) { const c = mine.shift(); if (usable(c)) return c; } };
    function nextJob() {
        if (Date.now() > deadline || found >= keep) return {stop: true};
        const preferHis = turn++ % 2 === 0;
        let c = preferHis ? takeHis() || takeSelf() : takeSelf();
        if (!c && nextSelf <= selfGames) return {self: nextSelf++};
        c ||= takeHis();
        if (!c) return {stop: true};
        done.add(c.id);
        return {candidate: c};
    }
    watchRoom();
    await Promise.all(Array.from({length: Math.min(6, Number(args.jobs))}, () => new Promise(resolve => {
        const child = fork(__filename, ["--worker"]);
        lowPriority(child.pid);
        const send = () => {
            if (!room && Date.now() < deadline) return setTimeout(send, 15000);
            child.send(nextJob());
        };
        child.on("message", message => {
            if (message.candidates) mine.push(...message.candidates);
            else if (!message.ready) {
                const source = message.puzzle?.source.game;
                // One puzzle per game keeps the set varied.
                if (source && perGame.has(source)) message = {...message, puzzle: undefined, drop: "same game"};
                if (message.puzzle) { perGame.set(source, 1); found++; }
                checked++;
                fs.appendFileSync(results, JSON.stringify(message) + "\n");
                if (message.puzzle || checked % 50 === 0 || String(message.drop).startsWith("error"))
                    console.log(`${new Date().toTimeString().slice(0, 8)} checked ${checked}, kept ${found}` +
                        (message.puzzle ? ` (+ ${message.id.slice(-12)})` : "") +
                        (String(message.drop).startsWith("error") ? ` ${message.drop}` : ""));
            }
            send();
        });
        child.on("exit", resolve);
    })));
    const why = {};
    for (const row of rowsOf(results)) why[row.drop || "kept"] = (why[row.drop || "kept"] || 0) + 1;
    console.log("done", JSON.stringify(why));
}

// His favorite puzzle so far (small-5x5-5847:5) has a key fence that also lengthens your own path, so it looks wrong
// and has to be calculated. Those lead the set and start 100 higher.
function looksWrong(puzzle) {
    const game = Tactics.restore(puzzle, referee);
    if (puzzle.move[0]) return false;
    const solver = game.pawnOfTurn.index, steps = g => Any.State.fromOriginal(g).dist(solver);
    return steps(after(game, puzzle.move)) > steps(game);
}

function build() {
    load();
    const puzzles = rowsOf(path.join(OUT, "checked.jsonl")).filter(r => r.puzzle).map(r => r.puzzle);
    for (const p of puzzles) {
        p.looksWrong = looksWrong(p);
        if (p.looksWrong) p.rating += 100;
    }
    puzzles.sort((a, b) => b.looksWrong - a.looksWrong || a.rating - b.rating || b.checks.gap - a.checks.gap);
    requireProven(puzzles, "midgame-puzzles.js --build");
    fs.writeFileSync(FILE, "[\n" + puzzles.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");
    console.log(`${puzzles.length} puzzles written to ${path.relative(ROOT, FILE)}`);
    for (const p of puzzles) console.log(p.id.slice(-14), p.source.kind, `${p.board.cols}x${p.board.rows}`,
        p.board.map || "standard", p.forcedMoves, p.rating, p.looksWrong ? "looks-wrong" : "", JSON.stringify(p.checks), "left", p.position.left.join("/"),
        p.line.map(m => A.notation(m, p.board.rows)).join(" "));
}

// His bar (2026-12-07): "Maybe 20 second median time". Reads a tries export or a backup, first tries only.
function judge(file) {
    const attempts = JSON.parse(fs.readFileSync(file, "utf8")).attempts ?? [], seen = new Set();
    const mine = attempts.filter(a => /^(mid|calc)-/.test(a.puzzle) && !seen.has(a.puzzle) && seen.add(a.puzzle));
    const times = mine.filter(a => a.solved).map(a => a.ms / 1000).sort((a, b) => a - b);
    const median = times.length ? (times[(times.length - 1) >> 1] + times[times.length >> 1]) / 2 : 0;
    console.log(`${mine.length} new-set puzzles tried, ${mine.filter(a => a.firstTry).length} solved first try, ` +
        `median solve time ${median.toFixed(1)} s (bar 20 s: ${median >= 20 ? "met" : "too easy"})`);
}

if (args.worker) work();
else if (args.judge) judge(args.judge);
else if (args.build) build();
else pool();
