"use strict";

// Puzzles, round 2: proven with src/js/prover.js, then sorted "should see it" or "hard to see" by a quick look.
//   node harness/prove-puzzles.js [--games DIR] [--self-play 600] [--small 0] [--minutes 120] [--ms 3000] [--threads 3]
//                                 [--out src/data/puzzles.json]
// Sources: Jason's saved games (read only), bot self-play from standard 9x9 starts (half with 2-4 fences each, half
// with the full 10), and games on the solved 5x5 map with 2 fences each (--small, played from src/js/solve-map.js's table).
// A position is a puzzle when the side to move has exactly one winning move and every other legal move is proven to
// lose (Prover.unique): proven endgames, "win in N" (his steer, 2026-12-06: "start with solved positions.. maybe
// endgame type"). Each one is sorted by how visible the answer is, as in the chess tracker's mistake_scan.py: "hard
// to see" when the quick bot (200 searches) plays a wrong move or rates the tempting one about as well, "should see
// it" when it plays the key move and rates the tempting one clearly lower. Should-see positions whose answer is a
// plain step along the route, or gets half the prior, are trivia and dropped. Each puzzle stores the candidate pool (key move and the wrong moves the
// quick search liked, with shallow values and proven results), the tempting move's refutation, "win in N", the
// smallest search of 200, 800, 3,200 or 12,800 that plays the key move (difficulty 1-4, 5 when none does), and
// theme tags.
// At most 2 per game, and a game's positions are scanned from the end back.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const Classic = require(path.join(dir, "engine.js"));
const Analysis = require(path.join(dir, "analysis.js"));
const {Prover, movesToWin} = require(path.join(dir, "prover.js"));
const {BestLine, cost} = require(path.join(dir, "best-line.js"));
const {Bot} = require(path.join(dir, "bot.js"));
const {Net} = require(path.join(dir, "neteval.js"));
const {snapshot} = require("./find-puzzles.js");
const {Game} = require("./map-start.js").loadReferee(dir);
globalThis.self = globalThis;
require(path.join(dir, "net-weights.js"));

const LOOKS = [200, 800, 3200, 12800];
const stat = {examined: 0, unique: 0, trivia: 0};
const MAX_COST = 2e8;   // positions the exact solve may take (best-line.js cost)
const PER_GAME = 2, MAX_FENCES = 12, SCAN_BACK = 30, GAP = 0.15;

function seeded(seed) {
    let x = seed >>> 0 || 1;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}

let net = null;
// The shipped bot's view of a position: the 9x9 engine and net on standard boards, the any-size engine elsewhere.
function look(game, iters, seed) {
    const engine = Any.usesGeneric(game) ? Any : Classic;
    if (engine === Classic && !net) net = new Net(globalThis.QNetWeights);
    const state = engine.State.fromOriginal(game);
    const bot = new Bot({maxIters: iters, timeMs: Infinity, openingMoves: 0, reuse: 0, variety: 0, rand: seeded(seed),
        net: engine === Classic ? net : null});
    const code = bot.chooseMove(state);
    const move = code < 0 ? null : JSON.stringify(engine.toOriginalMove(code, game.size, game.width));
    // Per root move: the search's prior, visits and win chance for the mover (the "shallow value").
    const priors = new Map(), values = new Map(), pool = bot.lastSearchPool;
    if (pool && pool.finishedRoot === bot.prevRoot) {
        const root = bot.lastSearchRootId;
        for (let i = pool.nFirst[root], end = i + pool.nLen[root]; i < end; i++) {
            const m = JSON.stringify(engine.toOriginalMove(pool.nMove[i], game.size, game.width));
            priors.set(m, pool.nPrior[i]);
            if (pool.nN[i]) values.set(m, {n: pool.nN[i], value: pool.nW[i] / pool.nN[i]});
        }
    }
    return {move, priors, values};
}

// Tags from the key move and the proof.
function themes(state, key, result) {
    const tags = [], side = state.toMove, other = side ^ 1;
    if (key >= state.H0) {
        const d = [0, 0];
        state.markPaths();
        state.fenceDistances(key - state.H0, d);
        const added = d[other] - state.dist(other), cost = d[side] - state.dist(side);
        tags.push(added > 0 ? "block" : cost === 0 ? "quiet fence" : "fence");
        if (state.wallsLeft[side] === 1) tags.push("last fence");
    } else {
        const map = state.distanceMap(side), from = state.pos[side], cols = state.shape.cols;
        const far = Math.abs(Math.floor(from / cols) - Math.floor(key / cols)) + Math.abs(from % cols - key % cols);
        tags.push(far > 1 ? "jump" : map[key] < map[from] ? "walk" : "sidestep");
    }
    if (result.rules.includes("A")) tags.push("out of fences");
    if (result.rules.includes("B")) tags.push("safe route");
    if (state.wallsLeft[other] > 0 && key < state.H0) tags.push("ignore the threat");
    return tags;
}

function isWalk(state, move) {
    const side = state.toMove, from = state.pos[side], cols = state.shape.cols, map = state.distanceMap(side);
    return move >= 0 && move < state.H0 && map[move] < map[from] &&
        Math.abs(Math.floor(move / cols) - Math.floor(from / cols)) + Math.abs(move % cols - from % cols) === 1;
}

function examine(game, record, ply, kind, ms) {
    const state = Any.State.fromOriginal(game);
    if (state.extra[0] || state.extra[1] || state.wallsLeft[0] + state.wallsLeft[1] > MAX_FENCES) return null;
    if (state.dist(state.toMove) <= 1) return null;
    stat.examined++;
    // Who wins first, both sides in turn: most positions are lost for the mover or not provable, and that shows fast.
    const v = new Prover(state, {ms: Math.min(ms, 1000)}).verdict(7);
    if (!v || v.winner !== state.toMove) return null;
    // A plain step forward that wins would be the answer if the position is a puzzle at all, and that is trivia, so
    // skip the costly uniqueness proof (real games still go on: the player may have missed it).
    if (kind !== "game" && isWalk(state, v.line[0])) { stat.trivia++; return null; }
    const result = new Prover(state, {ms}).unique(7);
    if (!result || result.plies <= 1) return null;
    stat.unique++;
    const rows = game.size, cols = game.width, orig = code => Any.toOriginalMove(code, rows, cols);
    const key = JSON.stringify(orig(result.move));
    const seed = (ply + 1) * 2654435761 ^ record.id.length * 40503;
    const quick = look(game, LOOKS[0], seed);
    const prior = quick.priors.get(key);
    // The tempting move: the quick search's wrong pick, else the wrong move it rated best (then liked best).
    const losses = new Map(result.losses.map(l => [JSON.stringify(orig(l.move)), l]));
    const shallow = m => quick.values.get(m)?.value ?? null;
    const liked = [...losses.keys()].sort((a, b) => (shallow(b) ?? -1) - (shallow(a) ?? -1) ||
        (quick.priors.get(b) ?? 0) - (quick.priors.get(a) ?? 0));
    const tempting = quick.move !== key && losses.has(quick.move) ? quick.move : liked[0];
    // How visible the answer is (the chess tracker's mistake_scan.py, ported): the quick search against the proof.
    // "should see it": the quick search plays the key move and rates the tempting move clearly below it.
    // "hard to see": the quick search plays a wrong move, or rates the tempting move about as well; only the proof
    // shows it loses. A should-see position whose key move also gets a big prior is trivia, and is dropped.
    // With no search values the bot answered from an exact table (a pawn race), so a right pick there was plain to it.
    const gap = quick.values.size ? (shallow(key) ?? 0) - (shallow(tempting) ?? 0) : Infinity;
    const visibility = quick.move === key && gap > GAP ? "should see it" : "hard to see";
    // Trivia: the quick search sees it and the answer is a plain step along the route, or a move it gives half its
    // prior to. A fence, a sidestep or a jump it finds stays, as a "should see it" puzzle.
    const tags = themes(state, result.move, result);
    // In a real game, a player who missed the only win makes the position worth keeping even if the bot sees it
    // (Lichess picks its puzzles this way).
    const played = kind === "game" ? record.played?.[ply] ?? null : null;
    const missed = played !== null && played !== key;
    if (missed) tags.push("missed in the game");
    if (visibility === "should see it" && !missed && (tags.includes("walk") || prior >= 0.5)) { stat.trivia++; return null; }
    let found = null;
    if (quick.move === key) found = LOOKS[0];
    else for (let k = 1; k < LOOKS.length && !found; k++) if (look(game, LOOKS[k], seed).move === key) found = LOOKS[k];
    const difficulty = found ? LOOKS.indexOf(found) + 1 : LOOKS.length + 1;
    // The shown line, the win length and the refutations come from exact distances (best-line.js): both sides play
    // their strongest move. The prover's own count is only an upper limit, so a position too big to solve is dropped.
    if (cost(state) > MAX_COST) return null;
    const solver = new BestLine({keep: 12000}), exact = solver.value(state);
    const winners = solver.moveValues(state).filter(m => m.result === "win");
    if (winners.length !== 1 || winners[0].move !== result.move) return null;
    const full = solver.line(state);
    const punish = move => {
        const child = state.clone();
        child.play(move);
        return orig(solver.best(child));
    };
    const round = v => v === null || v === undefined ? null : Math.round(v * 1000) / 1000;
    // The candidate pool: the key move and the wrong moves the quick search liked, each with its shallow value and
    // its proven result (a loss carries the reply that refutes it).
    const candidates = [key, tempting, ...liked.filter(m => m !== tempting).slice(0, 3)].filter(Boolean).map(m => ({
        move: JSON.parse(m), shallow: round(shallow(m)), visits: quick.values.get(m)?.n ?? 0, prior: round(quick.priors.get(m)),
        proven: m === key ? "win" : "loss", reply: m === key ? null : punish(losses.get(m).move)}));
    const refutes = candidates.filter(c => c.proven === "loss").map(c => [c.move, c.reply]);
    return {id: `${record.id}:${ply}`, board: {rows, cols, map: record.map?.map?.name ?? null},
        source: {game: record.id, ply, kind}, side: state.toMove === 0 ? "White" : "Black",
        move: orig(result.move), line: full.map(orig), losingMoves: result.losses.length,
        plies: exact.plies, winIn: movesToWin(exact.plies, true), visibility, difficulty, found,
        prior: round(prior), quick: quick.move ? JSON.parse(quick.move) : null,
        values: {key: {shallow: round(shallow(key)), deep: 1}, tempt: {shallow: round(shallow(tempting)), deep: 0}},
        tempt: refutes.length ? {move: refutes[0][0], reply: refutes[0][1]} : null, refutes, candidates,
        themes: tags, position: snapshot(game, record)};
}

function selfPlayGame(seed, deadline) {
    const rand = seeded(seed * 0x9e3779b1);
    // Half the games use the full 10 fences each, so late positions still have a fence fight in them.
    const full = seed % 2 === 1;
    const fences = full ? {human: 10, bot: 10} : {human: 2 + Math.floor(rand() * 3), bot: 2 + Math.floor(rand() * 3)};
    const record = {id: `selfplay-9x9-${seed}`, humanFirst: rand() < 0.5, fences, map: null, moves: []};
    const game = new Game(record.humanFirst, false, fences, null);
    const state = Any.State.fromOriginal(game);
    const bots = [0, 1].map(() => new Bot({maxIters: 150 + Math.floor(rand() * 250), timeMs: Infinity, rand, reuse: 0, variety: 1}));
    const positions = [Game.clone(game)];
    for (let ply = 0; ply < 120 && game.winner === null && performance.now() < deadline; ply++) {
        // A few random opening steps so the games differ.
        let move = -1;
        if (ply < 4 && rand() < 0.5) {
            const buf = new Int16Array(8), n = state.pawnMoves(buf);
            move = buf[Math.floor(rand() * n)];
        } else move = bots[state.toMove].chooseMove(state);
        if (move < 0) break;
        const original = Any.toOriginalMove(move, game.size, game.width);
        if (!game.doMove(original, true)) throw new Error("illegal self-play move");
        state.play(move);
        record.moves.push({move: original});
        positions.push(Game.clone(game));
    }
    return game.winner === null ? null : {record, positions};
}

// A game on a small solved map (src/js/solve-map.js): mostly best moves, some random ones, so its late positions are
// realistic and varied. The prover still proves every puzzle from it; the table only plays the game.
let small = null;
function smallGame(seed, deadline) {
    const {MapSolution} = require(path.join(dir, "solve-map.js"));
    const QMaps = require(path.join(dir, "maps.js"));
    const map = QMaps.clean({name: "5 × 5, 2 fences", size: 5, width: 5, bottom: [4, 2], top: [0, 2], walls: {bottom: 2, top: 2}});
    const rand = seeded(seed * 0x85ebca6b);
    const humanFirst = rand() < 0.5;
    const game = new Game(humanFirst, false, {human: 2, bot: 2}, humanFirst ? map : QMaps.rotate(map));
    const state = Any.State.fromOriginal(game);
    if (!small) small = new MapSolution(state).solve();
    const sol = small.forStart(state);
    const record = {id: `small-5x5-${seed}`, humanFirst, fences: {human: 2, bot: 2}, map: {map}, moves: [], candidates: new Set()};
    const positions = [Game.clone(game)];
    for (let ply = 0; ply < 80 && game.winner === null && Date.now() < deadline; ply++) {
        const list = sol.moveValues(state);
        if (!list || !list.length) return null;
        // The table already knows the one-move positions: exactly one winning move, and not a plain step forward.
        const wins = list.filter(m => m.result === "win");
        if (wins.length === 1 && list.length > 1) {
            const m = wins[0].move, map = state.distanceMap(state.toMove), from = state.pos[state.toMove], cols = state.shape.cols;
            const step = m < state.H0 && map[m] < map[from] &&
                Math.abs(Math.floor(m / cols) - Math.floor(from / cols)) + Math.abs(m % cols - from % cols) === 1;
            if (!step) record.candidates.add(ply);
        }
        const move = (rand() < 0.75 ? sol.bestMove(state, n => Math.floor(rand() * n)) : list[Math.floor(rand() * list.length)]).move;
        const original = Any.toOriginalMove(move, game.size, game.width);
        if (!game.doMove(original, true)) throw new Error("illegal small-map move");
        state.play(move);
        record.moves.push({move: original});
        positions.push(Game.clone(game));
    }
    return game.winner === null ? null : {record, positions};
}

function work({files, gamesDir, seeds, smallSeeds, ms, deadline}, report) {
    const scan = (record, positions, kind) => {
        let kept = 0;
        for (let back = 1; back <= (record.candidates ? positions.length : SCAN_BACK) && kept < PER_GAME; back++) {
            const ply = positions.length - 1 - back;
            if (ply < 0 || Date.now() > deadline) break;
            if (record.candidates && !record.candidates.has(ply)) continue;
            const game = positions[ply];
            if (game.winner !== null || game.board.pawns.length !== 2) continue;
            const puzzle = examine(game, record, ply, kind, ms);
            if (puzzle) { kept++; report({puzzle}); }
        }
        report({done: kind, stat: {...stat}});
        stat.examined = stat.unique = stat.trivia = 0;
    };
    for (const file of files) {
        if (Date.now() > deadline) break;
        let record;
        try { record = JSON.parse(fs.readFileSync(path.join(gamesDir, file), "utf8")); } catch { continue; }
        if (!record.id || /HeadlessChrome/.test(record.ua ?? "") || !record.moves?.length) continue;
        if (record.type && !["bot", "local-two"].includes(record.type)) continue;
        let positions;
        try { positions = Analysis.replay(record, Game); } catch { continue; }
        record.played = Analysis.sideMoves(record, positions).map(m => JSON.stringify(m.move));
        scan(record, positions, "game");
    }
    // Self-play and small-map games take turns, so a time limit leaves some of each.
    for (let i = 0; i < Math.max(seeds.length, smallSeeds.length) && Date.now() < deadline; i++) {
        const g = i < seeds.length ? selfPlayGame(seeds[i], deadline) : null;
        if (g) scan(g.record, g.positions, "selfplay");
        const h = i < smallSeeds.length && Date.now() < deadline ? smallGame(smallSeeds[i], deadline) : null;
        if (h) scan(h.record, h.positions, "small");
    }
}

async function main() {
    const {values: args} = parseArgs({options: {
        games: {type: "string", default: path.resolve(__dirname, "../../quoridor-walk/games/remote")},
        "self-play": {type: "string", default: "600"}, "first-seed": {type: "string", default: "1"}, small: {type: "string", default: "0"}, minutes: {type: "string", default: "120"},
        ms: {type: "string", default: "3000"}, threads: {type: "string", default: "3"},
        out: {type: "string", default: path.resolve(__dirname, "../src/data/puzzles.json")}
    }});
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const threads = Math.min(3, Math.max(1, Number(args.threads)));
    const deadline = Date.now() + Number(args.minutes) * 60000;
    const files = fs.readdirSync(args.games).filter(f => f.endsWith(".json")).sort();
    const first = Number(args["first-seed"]);
    const seeds = Array.from({length: Number(args["self-play"])}, (_, i) => i + first);
    const smallSeeds = Array.from({length: Number(args.small)}, (_, i) => i + first);
    const puzzles = [], done = {game: 0, selfplay: 0, small: 0}, stats = {examined: 0, unique: 0, trivia: 0};
    const partial = args.out + ".partial.jsonl";
    fs.writeFileSync(partial, "");
    await Promise.all(Array.from({length: threads}, (_, t) => new Promise((resolve, reject) => {
        const worker = new Worker(__filename, {workerData: {files: files.filter((_, i) => i % threads === t),
            gamesDir: args.games, seeds: seeds.filter((_, i) => i % threads === t),
            smallSeeds: smallSeeds.filter((_, i) => i % threads === t), ms: Number(args.ms), deadline}});
        worker.on("message", m => {
            if (m.puzzle) { puzzles.push(m.puzzle); fs.appendFileSync(partial, JSON.stringify(m.puzzle) + "\n"); }
            else {
                done[m.done]++;
                for (const k in stats) stats[k] += m.stat[k];
                if ((done.game + done.selfplay + done.small) % 20 === 0) {
                    console.log(`games ${done.game}, self-play ${done.selfplay}, small ${done.small}: ${puzzles.length} puzzles ` +
                        `(${puzzles.filter(p => p.source.kind === "game").length} from real games); positions examined ` +
                        `${stats.examined}, proven one-move ${stats.unique}, trivia ${stats.trivia}`);
                }
            }
        });
        worker.on("error", reject);
        worker.on("exit", code => code ? reject(new Error("worker exit " + code)) : resolve());
    })));
    // A fixed shuffle, so the daily puzzle moves between sources and boards.
    const rand = seeded(20261206);
    for (let i = puzzles.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [puzzles[i], puzzles[j]] = [puzzles[j], puzzles[i]]; }
    fs.writeFileSync(args.out, "[\n" + puzzles.map(p => "  " + JSON.stringify(p)).join(",\n") + "\n]\n");
    const std = puzzles.filter(p => p.board.rows === 9 && p.board.cols === 9 && !p.board.map).length;
    const byDiff = [1, 2, 3, 4, 5].map(d => puzzles.filter(p => p.difficulty === d).length);
    const hard = puzzles.filter(p => p.visibility === "hard to see").length;
    console.log(`Visibility: ${hard} hard to see, ${puzzles.length - hard} should see it.`);
    console.log(`Wrote ${puzzles.length} puzzles: ${std} standard 9x9, ${puzzles.filter(p => p.source.kind === "game").length} ` +
        `from real games. Difficulty 1-5: ${byDiff.join(", ")}. Scanned ${done.game} games and ${done.selfplay} self-play games.`);
}

if (isMainThread && require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
else if (!isMainThread) work(workerData, m => parentPort.postMessage(m));
